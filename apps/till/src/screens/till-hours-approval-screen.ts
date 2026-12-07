import { css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type {
  AttendanceChange,
  AttendanceCommand,
  AttendanceDayView,
  CorrectionItem,
  FinishedAttendanceDay,
} from "@waitron/workforce/attendance-contract";
import {
  HoursApprovalQueue,
  approvalCount,
  canEdit,
  canSettle,
  workerDate,
  type ApprovalDecision,
  type ApprovalEdit,
} from "@waitron/workforce/hours-approval-queue";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import "../widgets/attendance-correction-dialog.js";
import type { ManagerDay } from "@waitron/workforce/attendance-correction-dialog";
import { isNetworkFailure, type TillApi } from "../api/client.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { limited, pause } from "../state/draft-sync.js";

interface DaySelection {
  personId: string;
  date: string;
}
type RequestOptions = { signal: AbortSignal };

@customElement("till-hours-approval-screen")
export class TillHoursApprovalScreen extends HoursApprovalQueue {
  static override styles = [
    ...HoursApprovalQueue.styles,
    css`
      :host {
        block-size: 100%;
      }
      :host(:not([active])) {
        display: none;
      }
    `,
  ];
  @property({ attribute: false }) api!: TillApi;
  @property({ type: Boolean, reflect: true }) active = false;
  @property() backLabel = "";

  @state() private pending: AttendanceCommand | null = null;
  @state() private editor: ManagerDay | null = null;
  @state() private reasonRefusal = "";
  #lifetime = new AbortController();

  constructor() {
    super();
    new LocaleChangeController(this);
    const handle = <T>(type: string, handler: (detail: T) => void) =>
      this.addEventListener(type, (event) => {
        event.stopPropagation();
        handler((event as CustomEvent<T>).detail);
      });
    handle("hours-approval-refresh", () => void this.refresh());
    handle("hours-approval-retry-response", () => this.#retryCommand());
    handle<{ item: CorrectionItem; action: ApprovalDecision }>(
      "hours-approval-settle",
      ({ item, action }) => this.#settle(item, action),
    );
    handle<ApprovalEdit>("hours-approval-edit", ({ item, ...selection }) =>
      this.#editDay(selection, item),
    );
    handle<{ days: FinishedAttendanceDay[] }>("hours-approval-approve-days", ({ days }) =>
      this.#approveDays(days),
    );
  }

  override disconnectedCallback(): void {
    this.#lifetime.abort();
    super.disconnectedCallback();
  }

  override willUpdate(changed: PropertyValues<this>): void {
    this.locale = currentLocale();
    if (changed.has("api") || changed.has("personId")) {
      this.#lifetime.abort();
      this.#lifetime = new AbortController();
      this.queue = this.lookups = this.pending = null;
      this.editor = null;
      this.readError = this.actionError = "";
      this.reading = this.busy = false;
    }
    if (!this.active) this.editor = null;
    this.canRetry = this.pending !== null;
    if (this.active && (changed.has("active") || changed.has("api") || changed.has("personId")))
      void this.refresh();
  }

  override updated(changed: PropertyValues<this>): void {
    if (this.active && changed.has("active"))
      this.renderRoot.querySelector<HTMLElement>("[data-heading]")?.focus();
  }

  #message(error: unknown, read: boolean): string {
    const refusal = error as { code?: string; reason?: unknown } | null;
    const code = refusal?.code;
    if (
      code === "session.required" ||
      code === "session.not_open" ||
      code === "session.person_not_signed_in"
    )
      this.emit("hours-approval-session-ended");
    if (code === "attendance.state_changed" || code === "correction.not_pending")
      return t("hours.approvals_changed");
    if (
      code === "authorization.not_permitted" ||
      code === "device.forbidden_action" ||
      code === "attendance.not_permitted"
    )
      return t("hours.approvals_not_permitted");
    if (!read && this.editor && code === "correction.invalid")
      return t(refusal?.reason === "invalid_group" ? "hours.shift_refused" : "hours.shift_reopen");
    if (code && code !== "attendance.write_failed") return codeMessage(code);
    return t(read ? "hours.approvals_read_failed" : "hours.approvals_write_failed");
  }

  async #call<T>(
    lifetime: AbortSignal,
    operation: (options: RequestOptions) => Promise<T>,
  ): Promise<T> {
    const limit = limited(25_000, lifetime);
    try {
      return await Promise.race([
        operation({ signal: limit.signal }),
        pause(limit.signal).then(() => {
          throw new DOMException("Hours request ended", "AbortError");
        }),
      ]);
    } finally {
      limit.done();
    }
  }

  #name(personId: string): string {
    return (
      this.lookups?.people.find((person) => person.personId === personId)?.displayName ?? personId
    );
  }

  async refresh(): Promise<void> {
    if (!this.isConnected || this.reading) return;
    const lifetime = this.#lifetime.signal;
    this.reading = true;
    this.readError = "";
    try {
      const [queue, lookups] = await this.#call(lifetime, (options) =>
        Promise.all([
          this.api.getAttendanceManagerQueue(options),
          this.api.getAttendanceManagerLookups(options),
        ]),
      );
      if (lifetime.aborted) return;
      if (lookups.viewer.personId !== this.personId)
        throw new TypeError("Hours approvals belong to another operator");
      this.lookups = lookups;
      this.queue = queue;
      this.emit("hours-approval-count", approvalCount(this.personId, lookups, queue));
    } catch (error) {
      if (lifetime.aborted) return;
      this.queue = this.lookups = null;
      this.emit("hours-approval-count", null);
      this.readError = this.#message(error, true);
    } finally {
      if (!lifetime.aborted) this.reading = false;
    }
  }

  async #perform(operation: (lifetime: AbortSignal) => Promise<void>): Promise<void> {
    if (!this.isConnected || !this.active || this.busy || this.reading) return;
    const lifetime = this.#lifetime.signal;
    this.busy = true;
    this.actionError = this.reasonRefusal = "";
    try {
      await operation(lifetime);
    } catch (error) {
      if (lifetime.aborted) return;
      const refusal = error as { code?: string; field?: unknown } | null;
      if (this.editor && refusal?.field === "reason")
        this.reasonRefusal = t("attendance.check_reason");
      else this.actionError = this.#message(error, false);
      if (
        refusal?.code === "attendance.state_changed" ||
        refusal?.code === "correction.not_pending"
      ) {
        this.editor = null;
        await this.refresh();
      }
    } finally {
      if (!lifetime.aborted) this.busy = false;
    }
  }

  async #readDay(
    lifetime: AbortSignal,
    { personId, date }: DaySelection,
  ): Promise<AttendanceDayView> {
    const view = await this.#call(lifetime, (options) =>
      this.api.getAttendanceManagerDay(personId, date, options),
    );
    if (view.personId !== personId || view.date !== date)
      throw new TypeError("Hours belong to another day");
    return view;
  }

  #editDay(selection: DaySelection, item?: CorrectionItem): void {
    if (this.pending || this.editor || selection.personId === this.personId) return;
    void this.#perform(async (lifetime) => {
      const view = await this.#readDay(lifetime, selection);
      if (lifetime.aborted || !this.active) return;
      const current = view.items.find(
        ({ id, status }) => id === item?.id && status === item.status,
      );
      if (item && !current) throw { code: "attendance.state_changed" };
      if (
        !item &&
        view.items.some((row) => canEdit(this.personId, row) || row.status === "waiting-worker")
      ) {
        const { finishedDays } = await this.#call(lifetime, (options) =>
          this.api.getAttendanceManagerQueue(options),
        );
        if (
          !finishedDays.some(
            ({ personId, date }) => personId === view.personId && date === view.date,
          )
        )
          throw { code: "attendance.state_changed" };
      }
      if (lifetime.aborted || !this.active) return;
      this.editor = { view, item: current, name: this.#name(view.personId).split(" ")[0]! };
    });
  }

  #propose(event: CustomEvent<{ changes: AttendanceChange[]; reason: string }>): void {
    event.stopPropagation();
    const editor = this.editor;
    if (!editor || this.pending || editor.view.personId === this.personId) return;
    void this.#perform((lifetime) =>
      this.#send(lifetime, {
        action: "propose",
        commandId: crypto.randomUUID(),
        expectedRevision: editor.view.revision,
        personId: editor.view.personId,
        date: editor.view.date,
        ...(editor.item && { replaces: editor.item.id }),
        changes: event.detail.changes,
        reason: event.detail.reason,
      }),
    );
  }

  #settle(item: CorrectionItem, action: ApprovalDecision): void {
    if (this.pending) return;
    void this.#perform(async (lifetime) => {
      const view = await this.#readDay(lifetime, {
        personId: item.personId,
        date: workerDate(item),
      });
      if (lifetime.aborted || !this.active) return;
      const current = view.items.find(
        (entry) => entry.id === item.id && entry.status === item.status,
      );
      if (!current || !canSettle(this.personId, this.lookups, current, action))
        throw { code: "attendance.state_changed" };
      await this.#send(lifetime, {
        action,
        itemId: item.id,
        commandId: crypto.randomUUID(),
        expectedRevision: view.revision,
      });
    });
  }

  #approveDays(days: FinishedAttendanceDay[]): void {
    if (this.pending) return;
    void this.#perform(async (lifetime) => {
      await this.#call(lifetime, (options) =>
        this.api.approveAttendanceDays(
          days.map(({ personId, date, digest }) => ({ personId, date, digest })),
          options,
        ),
      );
      if (!lifetime.aborted) await this.refresh();
    });
  }

  async #send(lifetime: AbortSignal, command: AttendanceCommand): Promise<void> {
    this.pending = command;
    try {
      const result = await this.#call(lifetime, (options) =>
        this.api.sendAttendanceManagerCommand(command, options),
      );
      if (result.commandId !== command.commandId)
        throw new TypeError("Hours response belongs to another command");
    } catch (error) {
      if (!lifetime.aborted && !isNetworkFailure(error)) this.pending = null;
      throw error;
    }
    if (lifetime.aborted) return;
    this.pending = null;
    this.editor = null;
    await this.refresh();
  }

  #retryCommand = (): void => {
    const command = this.pending;
    if (command) void this.#perform((lifetime) => this.#send(lifetime, command));
  };

  #renderEditor() {
    return this.editor
      ? html`<till-attendance-correction-dialog
          .open=${true}
          .managerDay=${this.editor}
          .timeZone=${this.editor.view.timeZone}
          .busy=${this.busy}
          .blocked=${this.pending !== null}
          .recovery=${this.pending ? "retry" : null}
          .error=${this.actionError}
          .reasonRefusal=${this.reasonRefusal}
          @correction-save=${this.#propose}
          @correction-cancel=${() => {
            this.editor = null;
            this.actionError = "";
          }}
          @retry-attendance-command=${this.#retryCommand}
        ></till-attendance-correction-dialog>`
      : nothing;
  }

  override render() {
    if (!this.active) return nothing;
    return html`<wt-full-screen-panel .bodyLabel=${t("hours.approval")}>
      <section slot="header">
        <wt-top-bar
          .backLabel=${this.backLabel}
          .backDisabled=${this.busy}
          @wt-back=${() => this.emit("hours-approval-close")}
        >
          <span slot="title" tabindex="-1" data-heading>${t("hours.approval")}</span>
        </wt-top-bar>
      </section>
      ${super.render()} ${this.#renderEditor()}
    </wt-full-screen-panel>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-hours-approval-screen": TillHoursApprovalScreen;
  }
}
