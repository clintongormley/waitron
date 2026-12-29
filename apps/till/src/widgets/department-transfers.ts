import { departmentTransferStyles } from "./department-transfer-styles.js";
import { transferChoices } from "./transfer-choices.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { READ_LIMIT_MS } from "../api/till-request.js";
import type { AllergyPatch } from "@waitron/module";
import { type AllergyConfirmDetail } from "./party-allergy-dialog.js";
import "./party-allergy-dialog.js";
import type { OrderLine } from "../state/working-order.js";
import { dishQuantityText, draftDishText, orderExtraLabel } from "./dish-format.js";
import { lineProductName } from "./product-name.js";
import { optionAnswers } from "./option-snapshot.js";
import { orderLabel } from "./order-label.js";
import { formatRecentMinute, staffPresentationName } from "@waitron/shared";
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  inNumberOrder,
  leaveCoordinatorFor,
  EMPTY_REQUIRED,
  focusFirstInvalid,
  submitOnEnter,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason, WtDialog } from "@waitron/ui";
import type { TillApi } from "../api/client.js";
import type {
  DepartmentTransfer,
  DepartmentTransferDetail,
} from "../api/department-transfers-api.js";
import type { TableState } from "../api/floor-api.js";
import type { ServiceZoneSummary } from "../api/menu-api.js";
import { canRequestTransfer, type TransferSnapshot } from "../state/department-transfer-monitor.js";
import { definitelyRefused } from "../state/write-answer.js";
import { limited, TABLE_REQUEST_LIMIT_MS, asRefusal } from "../state/draft-sync.js";
import { writeWithClosedZone, type LateSendPrompt } from "./late-send-prompts.js";
import { shownName } from "../state/floor-today.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { currentLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { failedTillRead, type FailedReadView } from "../state/first-read.js";
import { firstReadNotice, firstReadNoticeStyles } from "./first-read-notice.js";
import { trackDialog } from "./track-dialog.js";
import { focusAsHeading } from "@waitron/ui/src/heading-focus.js";
import { orderCountStyles, orderCounts } from "./order-counts.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-textarea.js";

const statusKeys = {
  pending: "department_transfer.pending",
  accepted: "department_transfer.accepted",
  declined: "department_transfer.declined",
  withdrawn: "department_transfer.withdrawn",
} as const;

export interface TransferEntry {
  requestId: string;
  zoneId?: string;
}

export function transferLocalCopy(
  copy: { label: string; lines: OrderLine[] },
  dismiss: () => void,
) {
  return html`<wt-dialog
    ${trackDialog()}
    data-transfer-local-copy
    .open=${true}
    .dismissible=${false}
    .heading=${t("department_transfer.local_copy")}
  >
    <p>${t("department_transfer.local_copy_message")}</p>
    <p>${copy.label}</p>
    <ul>
      ${copy.lines.map(
        (line) =>
          html`<li data-local-line>
            ${draftDishText(lineProductName(line.product), line)}
            ${optionAnswers(line.optionSnapshots, { reads: "staff" }).map((answer) => html`<div>${answer}</div>`)}
            ${[...(line.extras ?? []), ...(line.notOfferedExtras ?? [])].map((extra) => html`<div>${orderExtraLabel(line, extra)}</div>`)}
            ${line.note ? html`<div>${line.note}</div>` : nothing}
          </li>`,
      )}
    </ul>
    <wt-form-actions slot="footer"
      ><wt-button data-dismiss-local-copy @click=${dismiss}
        >${t("department_transfer.dismiss_local_copy")}</wt-button
      ></wt-form-actions
    >
  </wt-dialog>`;
}

interface AllergyFailure {
  refusal: string;
  retryOnly?: boolean;
}

@customElement("till-department-transfers")
export class TillDepartmentTransfers extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
  }

  static override styles = [
    baseStyles,
    FirstListRead.styles,
    orderCountStyles,
    ...firstReadNoticeStyles,
    departmentTransferStyles,
  ];

  @property({ attribute: false }) api!: TillApi;
  @property({ attribute: false }) showLateSendPrompt?: (prompt: LateSendPrompt) => void;
  @property({ attribute: false }) snapshot!: TransferSnapshot;
  @property({ attribute: false }) serviceZones: ServiceZoneSummary[] = [];
  @property({ type: Boolean }) open = false;
  @property({ attribute: false }) entry?: TransferEntry;
  @property({ attribute: false }) currentTabId?: string;
  @property() currentTabLabel = "";
  @state() private selected?: string;
  @state() private detail?: DepartmentTransferDetail;
  @state() private loading = false;
  readonly #detailRead = new FirstListRead(this, () => this.open && this.loading && !this.failure, {
    locale: currentLocale,
  });
  @state() private failure?: FailedReadView;
  #read?: AbortController;
  #retryFocus?: string;
  @state() private action?: "accept" | "decline" | "request";
  @state() private destinationDepartmentId = "";
  @state() private requested?: DepartmentTransfer;
  @state() private destinations: { id: string; name: string }[] = [];
  @state() private zoneId = "";
  #pickupRefused = false;
  @state() private tableId = "";
  @state() private reason = "";
  @state() private tables: TableState[] = [];
  @state() private attempted = false;
  @state() private busy = false;
  @state() private fieldRefusal?: { field: string; message: string };
  @state() private actionError = "";
  #scope?: DraftScope<string[]>;
  #leave?: LeaveCoordinator;
  #write?: object;
  #saving = false;
  #tableRead?: AbortController;
  @state() private choicesFailure?: FailedReadView;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (this.#saving) return false;
    return (
      !this.#leave ||
      (await this.#leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded"
    );
  };

  #draft(): string[] {
    return [this.zoneId, this.tableId, this.reason.trim(), this.destinationDepartmentId];
  }

  @state() private allergy?: Partial<AllergyFailure> & {
    view: Awaited<ReturnType<TillApi["previewTransferAllergy"]>>;
    key: string;
    busy: boolean;
    answer: (patch: AllergyPatch | null) => void;
  };

  #resetAction(): void {
    this.allergy?.answer(null);
    this.allergy = undefined;
    this.#tableRead?.abort();
    this.#tableRead = undefined;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    this.#write = undefined;
    this.#saving = false;
    this.action = undefined;
    this.zoneId = "";
    this.destinationDepartmentId = "";
    this.destinations = [];
    this.#pickupRefused = false;
    this.tableId = "";
    this.reason = "";
    this.tables = [];
    this.attempted = false;
    this.busy = false;
    this.fieldRefusal = undefined;
    this.actionError = "";
    this.choicesFailure = undefined;
  }

  #senderRows(): DepartmentTransfer[] {
    const rows = this.snapshot.sent;
    return this.requested && !rows.some((row) => row.id === this.requested!.id)
      ? [this.requested, ...rows]
      : rows;
  }

  #canRequest(): boolean {
    return canRequestTransfer(this.currentTabId, this.#senderRows());
  }

  #begin(action: "accept" | "decline" | "request"): void {
    if (
      !this.isConnected ||
      this.busy ||
      !this.open ||
      (action === "request" ? !this.#canRequest() : !this.detail)
    )
      return;
    if (action === "request") this.#clearDetail();
    this.#resetAction();
    this.action = action;
    if (action === "accept" && this.entry && this.entry.requestId === this.selected) {
      this.zoneId = this.entry.zoneId ?? "";
      if (!this.#validZone()) this.zoneId = "";
    }
    this.#leave = leaveCoordinatorFor(this);
    this.#scope = this.#leave?.register<string[]>({
      id: this,
      current: () => this.#draft(),
      snapshot: (value) => [...value],
      equal: (a, b) => a.every((value, index) => value === b[index]),
      restore: (value) => {
        [this.zoneId, this.tableId, this.reason, this.destinationDepartmentId] = value as [
          string,
          string,
          string,
          string,
        ];
      },
    });
    this.#scope?.commit(this.#draft());
    if (action !== "decline") void this.#loadChoices();
    if (action === "accept" && this.detail?.tab.status === "settled")
      requestAnimationFrame(() => requestAnimationFrame(() => this.#showActions()));
  }

  #showActions() {
    this.renderRoot
      .querySelector("[data-transfer-actions]")
      ?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }

  async #loadChoices(): Promise<void> {
    if (!this.isConnected || (this.action !== "accept" && this.action !== "request") || this.busy)
      return;
    const identity = {};
    this.#write = identity;
    this.busy = true;
    const read = new AbortController();
    this.#tableRead = read;
    const limit = limited(READ_LIMIT_MS, read.signal);
    let cancel = (): void => {};
    const cancelled = new Promise<never>((_, reject) => {
      cancel = () => reject(new DOMException("Transfer choices cancelled", "AbortError"));
      limit.signal.addEventListener("abort", cancel, { once: true });
    });
    try {
      const choices = await Promise.race([
        this.action === "request"
          ? this.api.listDepartmentTransferDestinations({ signal: limit.signal })
          : this.api.getTablesState({ signal: limit.signal }),
        cancelled,
      ]);
      if (this.#write === identity) {
        if (Array.isArray(choices)) this.tables = choices;
        else this.destinations = choices.destinations;
        this.choicesFailure = undefined;
      }
    } catch (error) {
      if (this.#write === identity)
        this.choicesFailure = failedTillRead(
          error,
          this.action === "request"
            ? "department_transfer.destinations_read_failed"
            : "floor.read_failed",
        );
    } finally {
      limit.signal.removeEventListener("abort", cancel);
      limit.done();
      if (this.#write === identity) this.busy = false;
    }
  }

  #message(error: unknown): string {
    if (
      error === null ||
      typeof error !== "object" ||
      !("code" in error) ||
      typeof error.code !== "string"
    )
      return codeMessage("server.internal");
    return codeMessage(error.code, undefined, {
      field: "field" in error ? error.field : undefined,
    });
  }

  #validZone(): boolean {
    return this.serviceZones.some(
      (zone) =>
        zone.id === this.zoneId &&
        zone.departmentId === this.detail?.request.destinationDepartmentId,
    );
  }

  #invalid(): boolean {
    return this.action === "request"
      ? !this.destinations.some((row) => row.id === this.destinationDepartmentId)
      : this.action === "accept"
        ? !this.#validZone() || !this.#validTable()
        : !this.reason.trim();
  }

  #tableRequired(): boolean {
    if (this.#pickupRefused) return true;
    return (
      this.detail?.tab.status === "settled" &&
      !this.serviceZones.some(
        (zone) =>
          zone.departmentId === this.detail!.request.destinationDepartmentId &&
          zone.serviceMode !== "table_tab",
      )
    );
  }

  #validTable(): boolean {
    if (!this.tableId) return !this.#tableRequired();
    return this.tables.some((table) => table.id === this.tableId && table.zoneId === this.zoneId);
  }

  #change(
    field: "zoneId" | "tableId" | "reason" | "destinationDepartmentId",
    event: CustomEvent<{ value: string }>,
  ): void {
    event.stopPropagation();
    if (!this.isConnected || !this.action || this.busy) return;
    this[field] = event.detail.value;
    if (field === "zoneId") this.tableId = "";
    if (this.fieldRefusal?.field === field) this.fieldRefusal = undefined;
    this.#scope?.changed();
  }

  async #save(): Promise<void> {
    if (
      !this.isConnected ||
      this.busy ||
      !this.action ||
      !this.open ||
      (this.action === "request" ? !this.#canRequest() : !this.detail)
    )
      return;
    this.attempted = true;
    this.fieldRefusal = undefined;
    this.actionError = "";
    if (this.#invalid()) {
      await this.updateComplete;
      await focusFirstInvalid(this.shadowRoot!);
      return;
    }
    const identity = {};
    this.#write = identity;
    this.busy = true;
    const detail = this.detail!;
    const tabId = this.currentTabId;
    this.#saving = true;
    try {
      let requestId: string;
      if (this.action === "request") {
        const request = await this.api.requestDepartmentTransfer(
          tabId!,
          this.destinationDepartmentId,
        );
        requestId = request.id;
        if (this.#write === identity) this.requested = request;
      } else {
        requestId = detail.request.id;
        if (this.action === "accept") {
          const api = this.api;
          const choice = {
            revision: detail.tab.revision,
            zoneId: this.zoneId,
            tableId: this.tableId || null,
          };
          const current = () => this.#write === identity && this.open && this.api === api;
          const bounded = <T>(send: (signal: AbortSignal) => Promise<T>) => {
            const limit = limited(TABLE_REQUEST_LIMIT_MS);
            return send(limit.signal).finally(limit.done);
          };
          const preview = (table: string) =>
            bounded((signal) => api.previewTransferAllergy(requestId, table, { signal }));
          let view = choice.tableId ? await preview(choice.tableId) : undefined;
          let key = crypto.randomUUID();
          let failure: AllergyFailure | undefined;
          const prompt = this.showLateSendPrompt;
          const confirmation = {};
          while (current()) {
            let move = {};
            if (view) {
              const question = { view, key, busy: false, ...failure };
              const allergy =
                !failure && view.snapshot?.answer === "none"
                  ? { ticks: [] }
                  : await new Promise<AllergyPatch | null>((answer) => {
                      this.allergy = { ...question, answer };
                    });
              if (!current() || !allergy) return;
              move = {
                allergy,
                otherPartyId: view.partyId,
                expectedOtherPartyRevision: view.expectedOtherPartyRevision,
              };
            }
            const write = (closedZoneId?: string) => {
              const body = { ...choice, ...move, closedZoneId };
              return bounded((signal) => api.acceptDepartmentTransfer(requestId, body, { signal }));
            };
            try {
              const result = prompt
                ? await writeWithClosedZone(write, prompt, current, confirmation)
                : await write();
              if (result === undefined) return;
              break;
            } catch (error) {
              if (!current() || !this.allergy || !choice.tableId) throw error;
              const code = asRefusal(error)?.refused;
              if (!definitelyRefused(error))
                failure = { refusal: t("table.error"), retryOnly: true };
              else if (code === "allergy.invalid") {
                failure = { refusal: codeMessage(code) };
              } else if (code === "party.out_of_date" || code === "allergy.out_of_date") {
                view = await preview(choice.tableId);
                if (!current()) return;
                const dialog = this.shadowRoot!.querySelector("till-party-allergy-dialog");
                if (view.partyId === this.allergy.view.partyId) dialog?.reviewLatest(key, view);
                else key = crypto.randomUUID();
                failure = { refusal: t("allergy.stale") };
              } else throw error;
            }
          }
          if (!current()) return;
          if (this.allergy)
            await this.shadowRoot!.querySelector("till-party-allergy-dialog")?.closeSaved(
              this.allergy.key,
            );
        } else await this.api.declineDepartmentTransfer(detail.request.id, this.reason.trim());
      }
      if (this.#write !== identity) return;
      this.#scope?.commit(this.#draft());
      this.#clearDetail();
      this.#emit("transfer-changed", { requestId });
    } catch (error) {
      if (this.#write !== identity) return;
      const message = this.#message(error);
      const field =
        this.action === "request" &&
        error !== null &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "department_transfer.desk_unavailable" &&
        "departmentId" in error &&
        error.departmentId === this.destinationDepartmentId
          ? "destinationDepartmentId"
          : error !== null && typeof error === "object" && "field" in error
            ? error.field
            : undefined;
      if (
        typeof field === "string" &&
        (this.action === "request"
          ? field === "destinationDepartmentId"
          : this.action === "accept"
            ? ["zoneId", "tableId"].includes(field)
            : field === "reason")
      ) {
        if (
          field === "tableId" &&
          asRefusal(error)?.refused === "department_transfer.table_required"
        )
          this.#pickupRefused = true;
        const refusal = { field, message };
        this.fieldRefusal = refusal;
        void this.updateComplete.then(async () => {
          await focusFirstInvalid(this.renderRoot);
          if (field === "tableId") {
            // The new message can make the buttons sticky. Let the row measure its bottom gap first.
            await new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            );
            if (this.fieldRefusal !== refusal) return;
            this.#showActions();
          }
        });
      } else this.actionError = message;
    } finally {
      if (this.#write === identity) {
        this.allergy = undefined;
        this.busy = false;
        this.#saving = false;
      }
    }
  }

  async #cancelAction(): Promise<void> {
    if (await this.#beforeClose("cancel")) this.#resetAction();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    const retry = this.shadowRoot?.activeElement;
    this.#retryFocus = retry?.hasAttribute("data-first-read-retry")
      ? retry.closest(".fields")
        ? ".fields [name]"
        : retry.closest("section")
          ? "[data-current-tab]"
          : "wt-dialog > h3"
      : undefined;
    if (changed.has("api")) this.requested = undefined;
    if (
      changed.has("api") ||
      (this.action === "request" && (changed.has("currentTabId") || !this.#canRequest())) ||
      (changed.has("open") && !this.open) ||
      (this.selected !== undefined && this.snapshot.receivingAllowed !== true)
    ) {
      this.#clearDetail();
    } else if (
      this.selected !== undefined &&
      (!this.#saving || this.allergy?.busy === false) &&
      !this.snapshot.incoming.some((row) => row.id === this.selected)
    ) {
      this.#clearDetail();
      this.actionError = codeMessage("department_transfer.not_pending");
    }
    const entry = this.entry;
    if (
      this.open &&
      entry !== undefined &&
      (changed.has("entry") || changed.has("open")) &&
      this.snapshot?.receivingAllowed === true &&
      this.snapshot.incoming.some(({ id }) => id === entry.requestId)
    )
      void this.#view(entry.requestId);
  }

  protected override updated(): void {
    const target = this.#retryFocus;
    this.#retryFocus = undefined;
    if (target === undefined || this.shadowRoot!.activeElement !== null) return;
    const element =
      this.renderRoot.querySelector<HTMLElement>(target) ??
      this.renderRoot.querySelector<HTMLElement>("[data-first-read-retry]");
    // A field this render enabled enables its inner control only in its own next update.
    void Promise.resolve((element as Partial<LitElement> | null)?.updateComplete).then(() => {
      if (element instanceof HTMLHeadingElement) focusAsHeading(element);
      else element?.focus();
    });
  }

  override disconnectedCallback(): void {
    this.requested = undefined;
    this.#clearDetail();
    super.disconnectedCallback();
  }

  #listUnreachable(): boolean {
    return (
      this.snapshot.error !== undefined &&
      failedTillRead(this.snapshot.error, "department_transfer.read_failed") === "box-unreachable"
    );
  }

  #retryList(): Promise<unknown> | undefined {
    this.#emit("refresh-transfers");
    if (!this.#listUnreachable()) return undefined;
    const reads = [
      this.failure === "box-unreachable" && this.selected !== undefined
        ? this.#view(this.selected)
        : undefined,
      this.choicesFailure === "box-unreachable" ? this.#loadChoices() : undefined,
    ].filter((read) => read !== undefined);
    return reads.length === 0 ? undefined : Promise.all(reads);
  }

  #emit(type: string, detail?: { requestId: string }): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #clearDetail(): void {
    this.#resetAction();
    this.#read?.abort();
    this.#read = undefined;
    this.selected = undefined;
    this.detail = undefined;
    this.loading = false;
    this.failure = undefined;
  }

  #close(): void {
    void this.shadowRoot!.querySelector<WtDialog>("wt-dialog")?.requestClose("navigation");
  }

  async #view(requestId: string): Promise<void> {
    if (this.action && !(await this.#beforeClose("navigation"))) return;
    if (!this.isConnected || !this.open) return;
    const failure = requestId === this.selected ? this.failure : undefined;
    this.#clearDetail();
    this.selected = requestId;
    this.failure = failure;
    this.loading = true;
    const read = new AbortController();
    this.#read = read;
    const limit = limited(READ_LIMIT_MS, read.signal);
    let cancel = (): void => {};
    const cancelled = new Promise<never>((_, reject) => {
      cancel = () => reject(new DOMException("Transfer read cancelled", "AbortError"));
      limit.signal.addEventListener("abort", cancel, { once: true });
    });
    try {
      const detail = await Promise.race([
        this.api.getDepartmentTransfer(requestId, { signal: limit.signal }),
        cancelled,
      ]);
      if (this.#read === read) {
        this.detail = detail;
        this.failure = undefined;
      }
    } catch (error) {
      if (this.#read === read)
        this.failure = failedTillRead(error, "department_transfer.tab_read_failed");
    } finally {
      limit.signal.removeEventListener("abort", cancel);
      limit.done();
      if (this.#read === read) this.loading = false;
    }
  }

  async #withdraw(row: DepartmentTransfer): Promise<void> {
    if (
      !this.isConnected ||
      !this.open ||
      this.busy ||
      this.action ||
      !this.#senderRows().some((current) => current.id === row.id && current.status === "pending")
    )
      return;
    const identity = {};
    this.#write = identity;
    this.busy = true;
    this.#saving = true;
    this.actionError = "";
    try {
      const result = await this.api.withdrawDepartmentTransfer(row.id);
      if (this.#write === identity && this.requested?.id === row.id) this.requested = result;
      if (this.#write === identity) this.#emit("transfer-changed", { requestId: row.id });
    } catch (error) {
      if (this.#write === identity) this.actionError = this.#message(error);
    } finally {
      if (this.#write === identity) {
        this.busy = false;
        this.#saving = false;
      }
    }
  }

  #summary(row: DepartmentTransfer, incoming: boolean) {
    const label =
      row.summary === undefined
        ? null
        : orderLabel({
            label: row.summary.tabLabel,
            tableLabel: row.summary.tableLabel,
            counter: row.summary.counter,
          });
    return html`<div class="description">
      <p>${incoming ? t("department_transfer.incoming_notice") : t(statusKeys[row.status])}</p>
      ${
        row.summary === undefined
          ? nothing
          : html`<p>
                ${t("department_transfer.tab").replace("{number}", String(row.summary.orderNumber))}${label === null ? "" : ` — ${label}`}
              </p>
              ${row.counts === undefined ? nothing : orderCounts(row.counts)}
              <p>${row.summary.sourceDepartmentName} → ${row.summary.destinationDepartmentName}</p>`
      }
      <time datetime=${row.createdAt}>${formatRecentMinute(row.createdAt, currentLocale())}</time>
      ${row.reason === null ? nothing : html`<p>${row.reason}</p>`}
    </div>`;
  }

  #currentTab() {
    if (this.selected === undefined) return nothing;
    const detail = this.detail;
    const summary = detail?.request.summary;
    const label =
      detail === undefined
        ? null
        : orderLabel({
            label: summary === undefined ? detail.tab.label : summary.tabLabel,
            tableLabel: summary?.tableLabel,
            counter: summary?.counter,
          });
    return html`<section>
      ${this.loading && !this.failure ? html`<div role="status" aria-label=${t("login.loading")}>${this.#detailRead.render()}</div>` : nothing}
      ${
        this.failure && !(this.failure === "box-unreachable" && this.#listUnreachable())
          ? firstReadNotice(this.failure, () => this.#view(this.selected!), true, this.loading)
          : nothing
      }
      ${
        detail === undefined
          ? nothing
          : html`
              <h3 data-current-tab>
                ${t("department_transfer.tab").replace("{number}", String(detail.tab.orderNumber))}${label === null ? "" : ` — ${label}`}
              </h3>
              <h3>${t("department_transfer.lines")}</h3>
              <ul data-current-lines>
                ${detail.lines.map((line) => html`<li><div class="description">${dishQuantityText(staffPresentationName(line), line.quantity, line)}${line.note === null ? nothing : html`<p>${line.note}</p>`}</div></li>`)}
              </ul>
              <h3>${t("department_transfer.work")}</h3>
              <ul data-current-work>
                ${detail.outstandingWork.map(
                  (work) =>
                    html`<li>
                      <div class="description">
                        ${(() => {
                          const line = detail.lines.find((line) => line.id === work.lineId);
                          return line === undefined
                            ? t("department_transfer.unrecorded_item")
                            : staffPresentationName(line);
                        })()}
                        · ${work.stationName ?? t("department_transfer.unrecorded_station")} ·
                        ${work.firedAt === null ? t(work.requestedAt !== null ? "pass.waiting_for_pass" : "pass.column.held") : t(`station.state.${work.state}`)}${work.note === null ? nothing : html`<p>${work.note}</p>`}
                      </div>
                    </li>`,
                )}
              </ul>
              ${detail.outstandingWork.length === 0 ? emptyReadMessage(t("department_transfer.no_work")) : nothing}
            `
      }
      ${detail === undefined ? nothing : this.action ? this.#actionForm() : transferChoices((action) => this.#begin(action))}
      ${
        this.action || this.failure
          ? nothing
          : html`<wt-button
              data-refresh-detail
              variant="secondary"
              ?disabled=${this.loading}
              @click=${() => void this.#view(this.selected!)}
              >${t("department_transfer.refresh")}</wt-button
            >`
      }
    </section>`;
  }

  #actionForm() {
    const refusal = (field: string) =>
      this.fieldRefusal?.field === field ? this.fieldRefusal.message : "";
    const zoneError =
      this.attempted && !this.#validZone()
        ? this.zoneId === ""
          ? EMPTY_REQUIRED
          : t("department_transfer.choose_zone")
        : refusal("zoneId");
    const paid = this.detail?.tab.status === "settled";
    const required = this.#tableRequired();
    const noTable = t("department_transfer.no_table");
    const label = paid ? `${noTable}: ${t("tab.counter")}` : noTable;
    const tableError =
      this.attempted && !this.#validTable()
        ? this.tableId
          ? t("department_transfer.choose_table")
          : refusal("tableId") || EMPTY_REQUIRED
        : refusal("tableId");
    const reasonError = this.attempted && !this.reason.trim() ? EMPTY_REQUIRED : refusal("reason");
    const destinationError =
      this.attempted && this.action === "request" && this.#invalid()
        ? this.destinationDepartmentId === ""
          ? EMPTY_REQUIRED
          : t("department_transfer.choose_department")
        : refusal("destinationDepartmentId");
    return html`<div
      class="fields"
      @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-save-transfer]"))}
    >
      ${
        this.action === "request"
          ? html`<p>${this.currentTabLabel || t("department_transfer.current_tab")}</p>
              <p>${t("department_transfer.source_responsible")}</p>
              <wt-combobox
                name="destinationDepartmentId"
                required
                search="never"
                .label=${t("department_transfer.department")}
                .value=${this.destinationDepartmentId}
                .options=${this.destinations.map((row) => ({ value: row.id, label: row.name }))}
                .error=${destinationError}
                ?disabled=${this.busy}
                @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("destinationDepartmentId", event)}
              ></wt-combobox>`
          : this.action === "accept"
            ? html`<wt-combobox
                  name="zoneId"
                  required
                  search="never"
                  .label=${t("department_transfer.zone")}
                  .value=${this.zoneId}
                  .options=${this.serviceZones.filter((zone) => zone.departmentId === this.detail!.request.destinationDepartmentId).map((zone) => ({ value: zone.id, label: zone.name }))}
                  .error=${zoneError}
                  ?disabled=${this.busy}
                  @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("zoneId", event)}
                ></wt-combobox>
                <wt-combobox
                  name="tableId"
                  ?required=${required}
                  ?show-empty-option=${paid && !required}
                  search="never"
                  .label=${required ? t("department_transfer.destination_table") : t("department_transfer.table")}
                  .value=${this.tableId}
                  .options=${[
                    ...(required ? [] : [{ value: "", label }]),
                    ...this.tables
                      .filter((table) => table.zoneId === this.zoneId)
                      .sort((a, b) => inNumberOrder(shownName(a), shownName(b)))
                      .map((table) => ({ value: table.id, label: shownName(table) })),
                  ]}
                  .error=${tableError}
                  ?disabled=${this.busy || !this.#validZone()}
                  @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("tableId", event)}
                ></wt-combobox>`
            : html`<wt-textarea
                name="reason"
                required
                .label=${t("department_transfer.reason")}
                .value=${this.reason}
                .error=${reasonError}
                ?disabled=${this.busy}
                @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("reason", event)}
              ></wt-textarea>`
      }
      ${
        this.choicesFailure &&
        !(this.choicesFailure === "box-unreachable" && this.#listUnreachable())
          ? firstReadNotice(this.choicesFailure, () => this.#loadChoices(), true, this.busy)
          : nothing
      }
      <wt-form-actions data-transfer-actions .error=${this.actionError}>
        <wt-button
          slot="cancel"
          data-cancel-transfer
          variant="secondary"
          ?disabled=${this.#saving}
          @click=${() => void this.#cancelAction()}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          data-save-transfer
          ?disabled=${
            this.busy ||
            (this.action === "request" && this.choicesFailure !== undefined) ||
            (this.attempted && this.#invalid())
          }
          @click=${() => void this.#save()}
          >${t("department_transfer.save")}</wt-button
        >
      </wt-form-actions>
    </div>`;
  }

  override render() {
    const snapshot = this.snapshot;
    if (snapshot === undefined) return nothing;
    const dialog = this.allergy;
    const fromJob = this.entry !== undefined && this.entry.requestId === this.selected;
    return html`
      ${
        dialog
          ? html`<till-party-allergy-dialog
              .refusal=${dialog.refusal ?? ""}
              .retryOnly=${dialog.retryOnly ?? false}
              .busy=${dialog.busy}
              .view=${dialog.view}
              .scopeKey=${dialog.key}
              .draftParent=${this}
              @allergy-confirm=${(e: CustomEvent<AllergyConfirmDetail>) => {
                e.stopPropagation();
                if (this.allergy !== dialog || dialog.busy || e.detail.scopeKey !== dialog.key)
                  return;
                this.allergy = { ...dialog, busy: true };
                dialog.answer(e.detail.patch);
              }}
              @allergy-cancel=${() => {
                if (!dialog.busy) dialog.answer(null);
              }}
            ></till-party-allergy-dialog>`
          : nothing
      }
      ${
        snapshot.notifications.length === 0
          ? nothing
          : html`<section class="notices" aria-label=${t("department_transfer.notifications")}>
              <ul aria-live="polite">
                ${snapshot.notifications.map(
                  (row) =>
                    html`<li data-notification=${row.id}>
                      ${this.#summary(
                        row,
                        snapshot.incoming.some((incoming) => incoming.id === row.id),
                      )}<wt-button
                        data-dismiss
                        variant="secondary"
                        @click=${() => this.#emit("dismiss-transfer", { requestId: row.id })}
                        >${t("department_transfer.dismiss")}</wt-button
                      >
                    </li>`,
                )}
              </ul>
            </section>`
      }
      ${
        this.open
          ? html`<wt-dialog
              ${trackDialog()}
              .open=${true}
              .beforeClose=${this.#beforeClose}
              .heading=${t("department_transfer.title")}
              @wt-close=${(event: Event) => {
                event.stopPropagation();
                this.#clearDetail();
                this.#emit("close-transfers");
              }}
            >
              ${
                snapshot.error === undefined
                  ? nothing
                  : firstReadNotice(
                      failedTillRead(snapshot.error, "department_transfer.read_failed"),
                      () => this.#retryList(),
                      true,
                    )
              }
              ${fromJob ? this.#currentTab() : nothing}
              ${
                snapshot.receivingAllowed !== true
                  ? nothing
                  : html`<h3>${t("department_transfer.incoming")}</h3>
                      <ul>
                        ${snapshot.incoming.map((row) => html`<li data-incoming=${row.id}>${this.#summary(row, true)}<wt-button data-view variant="secondary" @click=${() => void this.#view(row.id)}>${t("department_transfer.view")}</wt-button></li>`)}
                      </ul>
                      ${snapshot.incoming.length === 0 ? emptyReadMessage(t("department_transfer.empty")) : nothing}`
              }
              ${fromJob ? nothing : this.#currentTab()}
              ${
                this.action === "request"
                  ? this.#actionForm()
                  : this.action === undefined && this.#canRequest()
                    ? html`<p>${this.currentTabLabel || t("department_transfer.current_tab")}</p>
                        <wt-button
                          data-request-transfer
                          ?disabled=${this.busy}
                          @click=${() => this.#begin("request")}
                          >${t("department_transfer.request")}</wt-button
                        >`
                    : nothing
              }
              <h3>${t("department_transfer.sent")}</h3>
              <ul>
                ${this.#senderRows().map((row) => html`<li data-sent=${row.id}>${this.#summary(row, false)}${row.status === "pending" ? html`<wt-button data-withdraw-transfer variant="secondary" ?disabled=${this.busy || this.action !== undefined} @click=${() => void this.#withdraw(row)}>${t("department_transfer.withdraw")}</wt-button>` : nothing}</li>`)}
              </ul>
              ${this.#senderRows().length === 0 ? emptyReadMessage(t("department_transfer.no_sent")) : nothing}
              <wt-form-actions
                slot="footer"
                .error=${this.action === undefined ? this.actionError : ""}
                ><wt-button
                  slot="cancel"
                  data-close-transfers
                  variant="secondary"
                  @click=${() => this.#close()}
                  >${t("department_transfer.close")}</wt-button
                ></wt-form-actions
              >
            </wt-dialog>`
          : nothing
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-department-transfers": TillDepartmentTransfers;
  }
}
