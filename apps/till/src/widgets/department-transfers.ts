import { transferOrderName } from "../screens/counter-transfer-menu.js";
import {
  askSheet,
  departmentTransferList,
  REMINDER_MS,
  transferSummary,
  withdrawalSheet,
  transferMessage,
  type TransferEntry,
} from "./department-transfer-list.js";
import { departmentTransferStyles } from "./department-transfer-styles.js";
import { headingBack } from "@waitron/ui/src/components/dialog-heading-back.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { READ_LIMIT_MS } from "../api/till-request.js";
import type { AllergyPatch } from "@waitron/module";
import { type AllergyConfirmDetail } from "./party-allergy-dialog.js";
import "./party-allergy-dialog.js";
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  formMessage,
  formMessageStyles,
  leaveCoordinatorFor,
  EMPTY_REQUIRED,
  focusFirstInvalid,
  submitOnEnter,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import { isNetworkFailure, type TillApi } from "../api/client.js";
import type {
  DepartmentTransfer,
  DepartmentTransferDetail,
} from "../api/department-transfers-api.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import type { ServiceZoneSummary } from "../api/menu-api.js";
import { canRequestTransfer, type TransferSnapshot } from "../state/department-transfer-monitor.js";
import { definitelyRefused, withinLimit } from "../state/write-answer.js";
import { limited, TABLE_REQUEST_LIMIT_MS, asRefusal } from "../state/draft-sync.js";
import { writeWithClosedZone, type LateSendPrompt } from "./late-send-prompts.js";
import {
  acceptanceMessage,
  retryConfirmation,
  transferOutcome,
  transferDestinations,
  transferDishes,
  transferSubtitle,
} from "./department-transfer-destination.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { failedTillRead, type FailedReadView } from "../state/first-read.js";
import { firstReadNotice, firstReadNoticeStyles } from "./first-read-notice.js";
import { trackDialog } from "./track-dialog.js";
import { focusAsHeading } from "@waitron/ui/src/heading-focus.js";
import { orderCountStyles } from "./order-counts.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-textarea.js";

export { transferLocalCopy } from "./department-transfer-notice.js";

interface AllergyFailure {
  refusal: string;
  retryOnly?: boolean;
}

async function bounded<T>(send: (signal: AbortSignal) => Promise<T>) {
  const result = await withinLimit(send, TABLE_REQUEST_LIMIT_MS);
  if (result === undefined) throw new DOMException("Transfer timed out", "AbortError");
  return result;
}

@customElement("till-department-transfers")
export class TillDepartmentTransfers extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
  }

  static override styles = [
    baseStyles,
    formMessageStyles,
    FirstListRead.styles,
    orderCountStyles,
    ...firstReadNoticeStyles,
    departmentTransferStyles,
  ];

  @property({ attribute: false }) api!: TillApi;
  @property({ attribute: false }) showLateSendPrompt?: (prompt: LateSendPrompt) => void;
  @property({ attribute: false }) snapshot!: TransferSnapshot;
  @property({ attribute: false }) floorZones: readonly Pick<FloorZone, "id" | "closed">[] = [];
  @property({ attribute: false }) serviceZones: ServiceZoneSummary[] = [];
  @property({ type: Boolean }) open = false;
  @property({ attribute: false }) jobsVisible = false;
  @property({ attribute: false }) entry?: TransferEntry;
  @property({ attribute: false }) currentTabId?: string;
  @property({ attribute: false })
  orderInsets?: () => import("../screens/table-action-panel-placement.js").OrderSheetInsets;
  @property() currentTabLabel = "";
  @state() private selected?: string;
  @state() private reviewing?: string;
  @state() private detail?: DepartmentTransferDetail;
  @state() private loading = false;
  readonly #detailRead = new FirstListRead(this, () => this.open && this.loading && !this.failure, {
    locale: currentLocale,
  });
  @state() private failure?: FailedReadView;
  readonly #destinationRead = new FirstListRead(
    this,
    () => this.action === "request" && this.busy && !this.#saving,
    { locale: currentLocale },
  );
  #read?: AbortController;
  #retryFocus?: string;
  @state() private action?: "accept" | "decline" | "request";
  @state() private destinationDepartmentId = "";
  @state() private requested?: DepartmentTransfer;
  @state() private destinations: { id: string; name: string }[] = [];
  @state() private destination = "";
  #pickupRefused = false;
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
    return [this.destination, this.reason.trim()];
  }

  @state() private allergy?: Partial<AllergyFailure> & {
    view: Awaited<ReturnType<TillApi["previewTransferAllergy"]>>;
    key: string;
    busy: boolean;
    answer: (patch: AllergyPatch | null) => void;
  };

  #unanswered?: "accept" | "decline";

  #resetAction(): void {
    this.#unanswered = undefined;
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
    this.destination = "";
    this.destinationDepartmentId = "";
    this.destinations = [];
    this.#pickupRefused = false;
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
    return this.requested ? [this.requested, ...rows] : rows;
  }

  #canRequest(): boolean {
    return canRequestTransfer(this.currentTabId, this.#senderRows());
  }

  #begin(action: "accept" | "request"): void {
    if (
      !this.isConnected ||
      this.busy ||
      !this.open ||
      (action === "request" ? !this.#canRequest() : !this.detail)
    )
      return;
    if (action === "request") this.#clearDetail();
    this.action = action;
    if (action === "accept" && this.entry && this.entry.requestId === this.selected) {
      const counter = this.#zones().find(
        (zone) => zone.id === this.entry?.zoneId && zone.serviceMode !== "table_tab",
      );
      if (counter) this.destination = `zone:${counter.id}`;
    }
    if (action === "request") {
      void this.#loadChoices();
      return;
    }
    this.#leave = leaveCoordinatorFor(this);
    this.#scope = this.#leave?.register<string[]>({
      id: this,
      current: () => this.#draft(),
      snapshot: (value) => [...value],
      equal: (a, b) => a.every((value, index) => value === b[index]),
      restore: (value) => {
        [this.destination, this.reason] = value as [string, string];
      },
    });
    this.#scope?.commit(this.#draft());
  }

  #showActions() {
    this.renderRoot
      .querySelector("[data-transfer-actions]")
      ?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }

  async #loadChoices(): Promise<void> {
    if (!this.isConnected || (!this.selected && this.action !== "request") || this.busy) return;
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

  #zones() {
    return this.serviceZones.filter(
      (zone) => zone.departmentId === this.detail?.request.destinationDepartmentId,
    );
  }

  #options() {
    return transferDestinations(
      this.#zones(),
      this.floorZones,
      this.tables,
      this.detail?.tab.status === "settled",
      this.#pickupRefused,
    );
  }

  #chosenDepartment() {
    return this.destinations.find((row) => row.id === this.destinationDepartmentId);
  }

  #invalid(): boolean {
    return this.action === "request"
      ? !this.#chosenDepartment()
      : this.action === "accept"
        ? !this.#options().some((option) => option.value === this.destination && !option.disabled)
        : false;
  }

  #change(field: "destination" | "reason", event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    if (!this.isConnected || !this.action || this.busy) return;
    this[field] = event.detail.value;
    this.fieldRefusal = undefined;
    this.#scope?.changed();
  }

  #writeMessage(error: unknown) {
    if (!definitelyRefused(error)) this.#emit("refresh-transfers");
    return isNetworkFailure(error)
      ? t("deferred_close.unanswered")
      : transferMessage(error, this.destinations);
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
      let sentTo: string | undefined;
      let confirmation: string | undefined;
      if (this.action === "request") {
        sentTo = this.#chosenDepartment()!.name;
        const request = await bounded((signal) =>
          this.api.requestDepartmentTransfer(tabId!, this.destinationDepartmentId, { signal }),
        );
        requestId = request.id;
        if (this.#write === identity) this.requested = request;
      } else {
        requestId = detail.request.id;
        if (this.action === "accept") {
          const api = this.api;
          const table = this.tables.find((row) => row.id === this.destination);
          const choice = {
            revision: detail.tab.revision,
            zoneId: table?.zoneId ?? this.destination.slice("zone:".length),
            tableId: table?.id ?? null,
          };
          const zone = this.#zones().find((row) => row.id === choice.zoneId)!;
          confirmation = acceptanceMessage(detail.tab, zone, table);
          const current = () => this.#write === identity && this.open && this.api === api;
          const preview = (table: string) =>
            bounded((signal) => api.previewTransferAllergy(requestId, table, { signal }));
          let view = choice.tableId ? await preview(choice.tableId) : undefined;
          let key = crypto.randomUUID();
          let failure: AllergyFailure | undefined;
          const prompt = this.showLateSendPrompt;
          const zoneConfirmation = {};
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
                ? await writeWithClosedZone(write, prompt, current, zoneConfirmation)
                : await write();
              if (result === undefined) return;
              break;
            } catch (error) {
              if (!current()) return;
              if (!definitelyRefused(error)) this.#unanswered = "accept";
              if (!this.allergy || !choice.tableId) throw error;
              const code = asRefusal(error)?.refused;
              if (!definitelyRefused(error))
                failure = { refusal: this.#writeMessage(error), retryOnly: true };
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
        } else
          await bounded((signal) =>
            this.api.declineDepartmentTransfer(detail.request.id, this.reason.trim(), { signal }),
          );
      }
      if (this.#write !== identity) return;
      this.#complete(requestId, confirmation, sentTo);
    } catch (error) {
      if (this.#write !== identity) return;
      const response = asRefusal(error);
      const code = response?.refused;
      if (this.action === "decline" && !definitelyRefused(error)) this.#unanswered = "decline";
      if (this.#unanswered === this.action) {
        const table = this.tables.find((row) => row.id === this.destination);
        const message = retryConfirmation(detail, error, this.action, table);
        if (message) return this.#complete(detail.request.id, message);
      }
      if (this.action === "accept" && code === "working_order.out_of_date") {
        this.actionError = t("department_transfer.not_accepted_changed");
        this.attempted = false;
        this.detail = undefined;
        void this.#readDetail(detail.request.id);
        return;
      }
      if (this.action === "request" && definitelyRefused(error)) this.destinationDepartmentId = "";
      const message = this.#writeMessage(error);
      let field = response?.field;
      if (this.action === "accept") {
        if (code === "tab.already_open" || code?.startsWith("table.") || code?.startsWith("party."))
          field = "tableId";
        if (code?.startsWith("service_zone.")) field = "zoneId";
      }
      if (
        (this.action === "accept" && (field === "zoneId" || field === "tableId")) ||
        (this.action === "decline" && field === "reason")
      ) {
        if (field === "tableId" && code === "department_transfer.table_required") {
          this.#pickupRefused = true;
          this.destination = "";
        }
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

  #complete(requestId: string, confirmation?: string, sentTo?: string) {
    this.#scope?.commit(this.#draft());
    this.#clearDetail();
    this.#emit("transfer-changed", {
      requestId,
      sentTo,
      confirmation,
      result: sentTo === undefined ? undefined : this.requested,
    });
    if (
      sentTo === undefined &&
      (this.entry?.requestId === requestId ||
        !this.snapshot.incoming.some((row) => row.id !== requestId))
    )
      this.#emit("close-transfers");
  }

  #switchStep(action: "accept" | "decline") {
    this.action = action;
    this.attempted = false;
    this.fieldRefusal = undefined;
    this.actionError = "";
  }

  async #dismiss(reason: string) {
    if (this.#saving) return;
    const leaveReason = reason === "escape" ? "escape" : "navigation";
    if (this.action === "decline") {
      const destination = this.destination;
      if (this.reason.trim() && !(await this.#beforeClose(leaveReason))) return;
      this.destination = destination;
      this.reason = "";
      this.#switchStep("accept");
      this.#scope?.changed();
    } else if (await this.#beforeClose(leaveReason)) {
      const fromList = this.entry?.requestId !== this.selected;
      this.#clearDetail();
      if (!fromList) this.#emit("close-transfers");
    }
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    const retry = this.shadowRoot?.activeElement;
    this.#retryFocus = retry?.hasAttribute("data-first-read-retry")
      ? retry.closest(".fields")
        ? ".fields [name]"
        : retry.closest("section")
          ? "[data-current-tab]"
          : "wt-step-sheet > h3"
      : undefined;
    if (
      this.open &&
      this.action === "request" &&
      !this.#saving &&
      this.destinationDepartmentId &&
      !changed.has("api") &&
      !changed.has("currentTabId")
    ) {
      const row = this.snapshot.sent.find(
        (row) => row.tabId === this.currentTabId && row.status === "pending",
      );
      if (row?.destinationDepartmentId === this.destinationDepartmentId)
        this.#emit("transfer-changed", {
          requestId: row.id,
          sentTo: this.#chosenDepartment()?.name,
        });
    }
    const id = this.requested?.id;
    if (changed.has("api") || (id && this.snapshot?.sent.some((row) => row.id === id)))
      this.requested = undefined;
    if (
      changed.has("api") ||
      (this.action === "request" &&
        (changed.has("currentTabId") || (!this.#saving && !this.#canRequest()))) ||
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
    if (
      this.reviewing &&
      !this.#saving &&
      !this.#senderRows().some((row) => row.id === this.reviewing && row.status === "pending")
    ) {
      this.reviewing = undefined;
      this.actionError = "";
    }
    if (this.open && this.snapshot && !this.action && this.#canRequest()) this.#begin("request");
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

  #emit(
    type: string,
    detail?: {
      requestId: string;
      sentTo?: string;
      confirmation?: string;
      result?: DepartmentTransfer;
    },
  ): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #clearDetail(): void {
    this.#resetAction();
    this.#read?.abort();
    this.#read = undefined;
    this.reviewing = undefined;
    this.selected = undefined;
    this.detail = undefined;
    this.loading = false;
    this.failure = undefined;
  }

  #source() {
    const row =
      this.detail?.request ?? this.snapshot.incoming.find((row) => row.id === this.selected);
    return (
      row?.summary?.sourceDepartmentName ??
      this.serviceZones.find((zone) => zone.departmentId === row?.sourceDepartmentId)
        ?.departmentName
    );
  }

  async #view(requestId: string): Promise<void> {
    if (this.action === "accept" && !this.detail && this.selected === requestId)
      return this.#readDetail(requestId);
    if (this.action && !(await this.#beforeClose("navigation"))) return;
    if (!this.isConnected || !this.open) return;
    const failure = requestId === this.selected ? this.failure : undefined;
    this.#clearDetail();
    this.selected = requestId;
    this.failure = failure;
    await this.#readDetail(requestId);
  }

  async #readDetail(requestId: string): Promise<void> {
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
      const tables = this.action ? undefined : this.#loadChoices();
      const detail = await Promise.race([
        this.api.getDepartmentTransfer(requestId, { signal: limit.signal }),
        cancelled,
      ]);
      await tables;
      if (this.#read === read) {
        this.detail = detail;
        if (!this.action) this.#begin("accept");
        else if (this.action === "accept" && this.#invalid()) this.destination = "";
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
      const result = await bounded((signal) =>
        this.api.withdrawDepartmentTransfer(row.id, { signal }),
      ).catch((error: unknown) => {
        if (transferOutcome(error, row.id)?.outcome === "withdrawn")
          return { ...row, status: "withdrawn" as const };
        throw error;
      });
      if (this.#write === identity) {
        if (this.requested?.id === row.id) this.requested = result;
        this.#emit("transfer-changed", { requestId: row.id, result });
        this.reviewing = undefined;
        if (this.entry?.reminder) this.#emit("close-transfers");
      }
    } catch (error) {
      if (this.#write === identity) this.actionError = this.#writeMessage(error);
    } finally {
      if (this.#write === identity) {
        this.busy = false;
        this.#saving = false;
      }
    }
  }

  #currentTab() {
    if (this.selected === undefined) return nothing;
    const detail = this.detail;
    const counts = this.snapshot.incoming.find((row) => row.id === this.selected)?.counts;
    return html`<section>
      ${this.loading && !this.failure ? html`<div role="status" aria-label=${t("login.loading")}>${this.#detailRead.render()}</div>` : nothing}
      ${
        this.failure && !(this.failure === "box-unreachable" && this.#listUnreachable())
          ? firstReadNotice(this.failure, () => this.#view(this.selected!), true, this.loading)
          : nothing
      }
      ${
        detail === undefined || this.action === "decline"
          ? nothing
          : html` ${transferDishes(detail, counts)} `
      }
      ${detail === undefined ? nothing : this.#actionForm()}
    </section>`;
  }

  #actionForm() {
    const refusal = (field: string) =>
      this.fieldRefusal?.field === field ? this.fieldRefusal.message : "";
    const destinationError =
      this.fieldRefusal?.message ?? (this.attempted && this.#invalid() ? EMPTY_REQUIRED : "");

    return html`<div
      class="fields"
      @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-save-transfer]"))}
    >
      ${
        this.action === "accept"
          ? html`<wt-combobox
              name="destination"
              .searchPlaceholder=${t("floor.destination_search")}
              .noResultsLabel=${t("form.combobox_no_results")}
              preserve-order
              required
              .label=${t("department_transfer.destination")}
              .value=${this.destination}
              .options=${this.#options()}
              .error=${destinationError}
              ?disabled=${this.busy}
              @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("destination", event)}
            ></wt-combobox>`
          : html`<wt-textarea
              name="reason"
              .label=${fill(t("department_transfer.reason_optional"), { department: this.#source() ?? "" })}
              .value=${this.reason}
              .error=${refusal("reason")}
              ?disabled=${this.busy}
              @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("reason", event)}
            ></wt-textarea>`
      }
      ${
        this.action === "accept" &&
        this.choicesFailure &&
        !(this.choicesFailure === "box-unreachable" && this.#listUnreachable())
          ? firstReadNotice(this.choicesFailure, () => this.#loadChoices(), true, this.busy)
          : nothing
      }
    </div>`;
  }

  #footer() {
    const accepting = this.action === "accept";
    return html`<wt-form-actions slot="footer" data-transfer-actions .error=${this.actionError}>
      ${accepting ? html`<wt-button slot="cancel" data-decline variant="secondary" ?disabled=${this.busy} @click=${() => this.#switchStep("decline")}>${t("department_transfer.decline")}</wt-button>` : nothing}
      <wt-button
        data-save-transfer
        ?loading=${this.#saving && !this.allergy}
        variant="primary"
        ?disabled=${this.busy || (this.attempted && this.#invalid())}
        @click=${() => void this.#save()}
      >
        ${t(accepting ? "department_transfer.accept" : "department_transfer.decline")}
      </wt-button>
    </wt-form-actions>`;
  }

  override render() {
    const snapshot = this.snapshot;
    if (snapshot === undefined) return nothing;
    if (this.open && this.action === "request")
      return askSheet(
        this.currentTabLabel,
        this.orderInsets?.() ?? { start: 0, end: 0 },
        this.destinations,
        this.#saving ? this.destinationDepartmentId : "",
        this.actionError,
        this.choicesFailure
          ? firstReadNotice(this.choicesFailure, () => this.#loadChoices(), true, this.busy)
          : this.busy && !this.#saving
            ? html`<div role="status" aria-label=${t("login.loading")}>
                ${this.#destinationRead.render()}
              </div>`
            : nothing,
        (id) => {
          if (!this.busy) {
            this.destinationDepartmentId = id;
            void this.#save();
          }
        },
        () => {
          if (!this.#saving) this.#emit("close-transfers");
        },
      );
    if (this.open && (this.entry?.reminder || this.reviewing)) {
      const row = this.#senderRows().find(
        (row) => row.id === (this.reviewing ?? this.entry?.requestId) && row.status === "pending",
      );
      return withdrawalSheet(
        this.reviewing && row
          ? { requestId: row.id, overdue: Date.parse(row.createdAt) + REMINDER_MS <= Date.now() }
          : this.entry!,
        row,
        this.busy,
        this.actionError,
        (row) => void this.#withdraw(row),
        () => {
          if (this.busy) return;
          if (!this.reviewing) this.#emit("close-transfers");
          this.reviewing = undefined;
          this.actionError = "";
        },
      );
    }
    const notices = snapshot.notifications.filter(
      (row) => row.status !== "withdrawn" && (!this.jobsVisible || row.status !== "pending"),
    );
    const dialog = this.allergy;
    const list = this.open
      ? html`
          ${
            snapshot.error === undefined
              ? nothing
              : firstReadNotice(
                  failedTillRead(snapshot.error, "department_transfer.read_failed"),
                  () => this.#retryList(),
                  true,
                )
          }
          ${
            this.selected !== undefined
              ? nothing
              : departmentTransferList(snapshot, this.#senderRows(), {
                  view: (id) => void this.#view(id),
                  withdraw: (row) => {
                    this.actionError = "";
                    this.reviewing = row.id;
                  },
                  disabled: this.busy || this.action !== undefined,
                })
          }
        `
      : nothing;
    const source = this.#source();
    const declining = this.action === "decline";
    const back = declining || this.entry?.requestId !== this.selected;
    const listed = transferOrderName(
      snapshot.incoming.find((row) => row.id === this.selected)?.summary,
    );
    const title = declining
      ? t("department_transfer.decline_order")
      : source
        ? fill(t("department_transfer.move_request"), { department: source })
        : t("department_transfer.title");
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
        notices.length === 0
          ? nothing
          : html`<section class="notices" aria-label=${t("department_transfer.notifications")}>
              <ul aria-live="polite">
                ${notices.map(
                  (row) =>
                    html`<li data-notification=${row.id}>
                      ${transferSummary(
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
        !this.open
          ? nothing
          : this.selected === undefined
            ? html`<wt-step-sheet
                ${trackDialog()}
                open
                modal
                form-layout
                focus-sheet
                .ariaLabel=${t("department_transfer.title")}
                close-label=${t("department_transfer.close")}
                @wt-step-sheet-dismiss=${() => this.#emit("close-transfers")}
              >
                <h2 slot="heading">${t("department_transfer.title")}</h2>
                ${list} ${formMessage(this.actionError)}
              </wt-step-sheet>`
            : html`<wt-step-sheet
                ${trackDialog()}
                open
                modal
                form-layout
                focus-sheet
                .ariaLabel=${title}
                .busy=${this.#saving}
                close-label=${back ? "" : t("department_transfer.close")}
                @wt-step-sheet-dismiss=${(event: CustomEvent<{ reason: string }>) => void this.#dismiss(event.detail.reason)}
              >
                <div slot="heading">
                  ${back ? headingBack(t("action.back"), this.#saving, () => void this.#dismiss("navigation")) : nothing}
                  <div>
                    <h2>${title}</h2>
                    ${this.detail ? transferSubtitle(this.detail) : listed ? html`<h3 data-listed-order>${listed}</h3>` : nothing}
                  </div>
                </div>
                ${list} ${this.#currentTab()} ${this.detail ? this.#footer() : nothing}
              </wt-step-sheet>`
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-department-transfers": TillDepartmentTransfers;
  }
}
