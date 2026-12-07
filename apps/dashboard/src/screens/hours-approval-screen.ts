import { subscribeLocalDay } from "@waitron/shared";
import { LitElement, css, html, nothing, type PropertyValues, type ReactiveElement } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { QueryController, type DashboardRequest, type LiveData } from "@waitron/dashboard-kit";
import type {
  AttendanceChange,
  AttendanceCommand,
  AttendanceCommandResult,
  AttendanceDayView,
  AttendanceLookups,
  AttendanceManagerQueue,
  CorrectionItem,
  FinishedAttendanceDay,
} from "@waitron/dashboard-modules";
import { baseStyles, ChangeObserver, pageTitleStyles } from "@waitron/ui";
import { AttendanceApi } from "../api/attendance.js";
import { currentLocale, t } from "../i18n/t.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import "@waitron/dashboard-modules/hours-ui";
import {
  canSettle,
  workerDate,
  type ApprovalDecision,
  type ApprovalEdit,
  type ManagerDay,
} from "@waitron/dashboard-modules/hours-ui";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-button.js";

@customElement("dashboard-hours-approval-screen")
export class HoursApprovalScreen extends LitElement {
  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
    new LocaleChangeController(this);
    const handle = <T>(type: string, handler: (detail: T) => void) =>
      this.addEventListener(type, (event) => {
        event.stopPropagation();
        handler((event as CustomEvent<T>).detail);
      });
    handle("hours-approval-refresh", () => void this.#retryRead());
    handle("hours-approval-retry-response", () => this.#retryCommand());
    handle<{ item: CorrectionItem; action: ApprovalDecision }>(
      "hours-approval-settle",
      ({ item, action }) => void this.#settle(item, action),
    );
    handle<ApprovalEdit>(
      "hours-approval-edit",
      ({ personId, date, item }) => void this.#edit(personId, date, item),
    );
    handle<{ days: FinishedAttendanceDay[] }>(
      "hours-approval-approve-days",
      ({ days }) => void this.#approveDays(days),
    );
  }
  static override styles = [
    baseStyles,
    pageTitleStyles,
    css`
      :host {
        display: block;
        color: var(--wt-color-text);
      }
      h1,
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .screen {
        display: grid;
        gap: var(--wt-space-3);
        grid-template-columns: minmax(0, 1fr);
      }
      .screen[hidden] {
        display: none;
      }
      .selectors {
        display: grid;
        gap: var(--wt-space-3);
        grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--wt-form-max-width)), 1fr));
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
      }
    `,
  ];
  @property({ attribute: false }) request!: DashboardRequest;
  @property({ attribute: false }) liveData?: LiveData;
  @state() private lookups: AttendanceLookups | null = null;
  @state() private queue: AttendanceManagerQueue | null = null;
  @state() private personId = "";
  @state() private date = "";
  @state() private view: AttendanceDayView | null = null;
  @state() private busy = false;
  @state() private readError = "";
  @state() private actionError = "";
  @state() private reasonRefusal = "";
  @state() private editorOpen = false;
  @state() private editorDay: ManagerDay | null = null;
  @state() private uncertain = false;
  @state() private retry = false;
  #api?: AttendanceApi;
  #generation = 0;
  #opening = 0;
  #initialized = false;
  #actionWait?: AbortController;
  #editorReturnFocus?: HTMLElement;
  #pending: AttendanceCommand | null = null;
  readonly #queries = new QueryController(
    this,
    () => this.liveData,
    (error) => {
      this.readError = codeMessage(codeOf(error));
    },
    () => {
      this.readError = "";
    },
  );

  override disconnectedCallback(): void {
    this.#generation++;
    this.#actionWait?.abort();
    this.#initialized = false;
    this.#pending = null;
    this.editorOpen = false;
    this.busy = false;
    super.disconnectedCallback();
  }
  override willUpdate(changed: PropertyValues): void {
    if (
      this.isConnected &&
      (!this.#initialized || changed.has("request") || changed.has("liveData"))
    )
      void this.#start();
  }
  override updated(changed: PropertyValues): void {
    if (changed.has("editorOpen") && !this.editorOpen) {
      this.#queries.release("day");
      const opener = this.#editorReturnFocus;
      this.#editorReturnFocus = undefined;
      // The queue re-enables the opener only in its own next render, and the opener after that.
      const queue = this.renderRoot.querySelector("workforce-hours-approval-queue");
      void Promise.resolve(queue?.updateComplete)
        .then(() => (opener as Partial<ReactiveElement> | undefined)?.updateComplete)
        .then(() => {
          if (!this.editorOpen) opener?.focus();
        });
    }
  }
  async #start(): Promise<void> {
    this.#initialized = true;
    this.#generation++;
    this.#actionWait?.abort();
    for (const slot of ["lookups", "queue", "day"]) this.#queries.release(slot);
    this.#api = new AttendanceApi(this.request, this.liveData);
    this.lookups = this.queue = this.view = this.editorDay = null;
    this.personId = "";
    this.editorOpen = false;
    this.#pending = null;
    this.uncertain = this.retry = this.busy = false;
    this.readError = this.actionError = this.reasonRefusal = "";
    try {
      await Promise.all([
        this.#queries.watch("lookups", this.#api.lookupsQuery(), (value) => {
          this.lookups = value;
          if (!value.people.some((person) => person.personId === this.personId))
            this.personId = value.people[0]?.personId ?? "";
        }),
        this.#watchQueue(),
      ]);
    } catch {
      /* QueryController publishes the read's failure. */
    }
  }
  #watchQueue(): Promise<void> {
    return this.#queries.watch("queue", this.#api!.queueQuery(), (value) => {
      this.queue = value;
    });
  }
  #person(id: string): string {
    return this.lookups?.people.find((person) => person.personId === id)?.displayName ?? id;
  }
  get #blocked(): boolean {
    return this.busy || this.#pending !== null;
  }
  get #staleEditor(): boolean {
    return this.editorOpen && this.editorDay?.view.revision !== this.view?.revision;
  }
  #select(event: CustomEvent<{ value: string }>, field: "personId" | "date"): void {
    event.stopPropagation();
    if (this.#blocked || this.editorOpen || !this.isConnected) return;
    this[field] = event.detail.value;
    this.#opening++;
  }
  #opener(): HTMLElement | undefined {
    const active = this.shadowRoot?.activeElement as HTMLElement | null | undefined;
    return (
      active?.localName === "workforce-hours-approval-queue"
        ? active.shadowRoot?.activeElement
        : active
    ) as HTMLElement | undefined;
  }
  /** Watches the chosen day, so a change while its editor is open marks the editor stale. */
  async #edit(personId: string, date: string, item?: CorrectionItem): Promise<void> {
    if (
      !this.isConnected ||
      this.#blocked ||
      this.editorOpen ||
      !this.lookups ||
      personId === this.lookups.viewer.personId ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date)
    )
      return;
    const generation = this.#generation;
    const opening = ++this.#opening;
    const opener = this.#opener();
    this.busy = true;
    this.actionError = this.reasonRefusal = "";
    let view: AttendanceDayView | null = null;
    try {
      await this.#queries.watch("day", this.#api!.dayQuery(personId, date), (value) => {
        if (value.personId !== personId || value.date !== date)
          throw new TypeError("Attendance day does not match the selection");
        this.view = view = value;
      });
    } catch {
      /* QueryController publishes the read's failure. */
    } finally {
      if (generation === this.#generation) this.busy = false;
    }
    if (generation !== this.#generation || opening !== this.#opening || !view || !this.isConnected)
      return;
    const opened: AttendanceDayView = view;
    const current = item
      ? opened.items.find(({ id, status }) => id === item.id && status === item.status)
      : undefined;
    if (item && !current) {
      this.#queries.release("day");
      this.actionError = codeMessage("attendance.state_changed");
      return;
    }
    this.#editorReturnFocus = opener;
    this.editorDay = {
      view: structuredClone(opened),
      ...(current && { item: structuredClone(current) }),
      name: this.#person(personId).split(" ")[0]!,
    };
    this.editorOpen = true;
  }
  async #settle(item: CorrectionItem, action: ApprovalDecision): Promise<void> {
    if (!this.isConnected || this.#blocked || this.editorOpen || !this.lookups) return;
    const generation = this.#generation;
    this.busy = true;
    this.actionError = "";
    let view: AttendanceDayView;
    try {
      view = await this.#api!.background.day(item.personId, workerDate(item));
    } catch (error) {
      if (generation === this.#generation) {
        this.actionError = codeMessage(codeOf(error));
        this.busy = false;
      }
      return;
    }
    if (generation !== this.#generation) return;
    this.busy = false;
    const current = view.items.find(({ id, status }) => id === item.id && status === item.status);
    if (
      view.personId !== item.personId ||
      !current ||
      !canSettle(this.lookups.viewer.personId, this.lookups, current, action)
    ) {
      this.actionError = codeMessage("attendance.state_changed");
      await this.#refresh();
      return;
    }
    await this.#send({
      commandId: crypto.randomUUID(),
      expectedRevision: view.revision,
      action,
      itemId: item.id,
    });
  }
  #propose(event: CustomEvent<{ changes: AttendanceChange[]; reason: string }>): void {
    event.stopPropagation();
    if (
      !this.isConnected ||
      !this.editorOpen ||
      !this.editorDay ||
      this.#blocked ||
      this.#staleEditor ||
      this.editorDay.view.personId === this.lookups?.viewer.personId
    )
      return;
    const { view, item } = this.editorDay;
    void this.#send({
      action: "propose",
      commandId: crypto.randomUUID(),
      expectedRevision: view.revision,
      personId: view.personId,
      date: view.date,
      ...(item && { replaces: item.id }),
      changes: event.detail.changes,
      reason: event.detail.reason,
    });
  }
  async #refresh(): Promise<void> {
    await this.#watchQueue().catch(() => undefined);
  }
  async #approveDays(days: FinishedAttendanceDay[]): Promise<void> {
    if (!this.isConnected || this.#blocked || this.editorOpen || this.readError) return;
    const generation = this.#generation;
    this.busy = true;
    this.actionError = "";
    try {
      await this.#api!.approveDays(
        days.map(({ personId, date, digest }) => ({ personId, date, digest })),
      );
    } catch (error) {
      if (generation !== this.#generation) return;
      const code = codeOf(error);
      this.actionError =
        code === "attendance.state_changed"
          ? t("attendance.finished_days_changed")
          : codeMessage(code);
    }
    if (generation !== this.#generation) return;
    await this.#refresh();
    if (generation === this.#generation) this.busy = false;
  }
  async #saved(result: AttendanceCommandResult, command: AttendanceCommand): Promise<void> {
    if (result.commandId !== command.commandId)
      throw new TypeError("Attendance result belongs to another command");
    this.#pending = null;
    this.uncertain = this.retry = this.editorOpen = false;
    this.actionError = this.reasonRefusal = "";
    await this.updateComplete;
    await this.#refresh();
  }
  async #awaitCommand(
    operation: Promise<AttendanceCommandResult>,
  ): Promise<AttendanceCommandResult> {
    const controller = new AbortController();
    this.#actionWait = controller;
    const timeout = setTimeout(() => controller.abort(), 25_000);
    let onAbort!: () => void;
    const stopped = new Promise<never>((_resolve, reject) => {
      onAbort = () => reject({ code: "connection.timed_out" });
      controller.signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
      return await Promise.race([operation, stopped]);
    } finally {
      clearTimeout(timeout);
      controller.signal.removeEventListener("abort", onAbort);
      if (this.#actionWait === controller) this.#actionWait = undefined;
    }
  }
  async #send(command: AttendanceCommand, retry = false): Promise<void> {
    if (!this.isConnected || this.busy || (this.#pending !== null && !retry)) return;
    const generation = this.#generation;
    this.busy = true;
    this.actionError = this.reasonRefusal = "";
    this.retry = false;
    try {
      const result = await this.#awaitCommand(this.#api!.send(command));
      if (generation !== this.#generation) return;
      await this.#saved(result, command);
    } catch (error) {
      if (generation !== this.#generation) return;
      const code = codeOf(error);
      const status = (error as { status?: unknown } | null)?.status;
      if (!(typeof status === "number" && status >= 400 && status < 500)) {
        this.#pending = command;
        this.uncertain = true;
        await this.#recover(command);
      } else {
        this.#pending = null;
        this.uncertain = false;
        const params = (error as { params?: { field?: string } }).params;
        if (params?.field === "reason" && this.editorOpen)
          this.reasonRefusal = t("attendance.check_reason");
        else this.actionError = codeMessage(code);
      }
    } finally {
      if (generation === this.#generation) this.busy = false;
    }
  }
  async #recover(command: AttendanceCommand): Promise<void> {
    const generation = this.#generation;
    try {
      const result = await this.#api!.background.command(command.commandId);
      if (generation !== this.#generation) return;
      if (result) await this.#saved(result, command);
      else {
        this.uncertain = false;
        this.retry = true;
        await this.#refresh();
      }
    } catch {
      if (generation === this.#generation) {
        this.uncertain = true;
        this.retry = false;
      }
    }
  }
  async #retryRead(): Promise<void> {
    if (!this.isConnected || this.busy) return;
    if (!this.lookups) {
      await this.#start();
      return;
    }
    const generation = this.#generation;
    this.busy = true;
    try {
      if (this.#pending) await this.#recover(this.#pending);
      else await this.#refresh();
    } finally {
      if (generation === this.#generation) this.busy = false;
    }
  }
  #retryCommand(): void {
    if (this.retry && this.#pending) void this.#send(this.#pending, true);
  }
  override render() {
    const disabled = this.#blocked || this.editorOpen || !this.lookups;
    const ownChoice = !!this.personId && this.personId === this.lookups?.viewer.personId;
    const screen = html`<div class="screen" ?hidden=${this.editorOpen}>
      <h1>${t("attendance.queue_heading")}</h1>
      <div class="selectors">
        <wt-combobox
          name="attendancePerson"
          .label=${t("attendance.worker")}
          .value=${this.personId}
          .options=${this.lookups?.people.map((person) => ({ value: person.personId, label: person.displayName })) ?? []}
          .disabled=${disabled}
          @wt-change=${(event: CustomEvent<{ value: string }>) => this.#select(event, "personId")}
        ></wt-combobox>
        <wt-input
          name="attendanceDay"
          type="date"
          .label=${t("attendance.date")}
          .value=${this.date}
          .disabled=${disabled}
          @wt-change=${(event: CustomEvent<{ value: string }>) => this.#select(event, "date")}
        ></wt-input>
      </div>
      ${
        ownChoice
          ? html`<p><a data-own-hours href="/my-hours">${t("attendance.self_change")}</a></p>`
          : html`<div class="actions">
              <wt-button
                data-open-day
                variant=${this.personId && this.date ? "primary" : "secondary"}
                .disabled=${disabled || !this.personId || !this.date}
                @click=${() => {
                  if (!disabled) void this.#edit(this.personId, this.date);
                }}
                >${t("attendance.open_day")}</wt-button
              >
            </div>`
      }
      ${this.#staleEditor ? html`<p role="status">${t("attendance.stale")}</p>` : nothing}
      ${this.uncertain || this.retry ? html`<p role="status">${t(this.uncertain ? "attendance.uncertain" : "attendance.retry_response_message")}</p>` : nothing}
      ${this.uncertain && !this.readError ? html`<wt-button data-retry-read variant="secondary" .disabled=${this.busy} @click=${() => void this.#retryRead()}>${t("attendance.retry_read")}</wt-button>` : nothing}
      <workforce-hours-approval-queue
        dashboard
        .locale=${currentLocale()}
        .personId=${this.lookups?.viewer.personId ?? ""}
        .lookups=${this.lookups}
        .queue=${this.lookups ? this.queue : null}
        .reading=${(!this.lookups || !this.queue) && !this.readError}
        .busy=${this.busy || this.editorOpen || (this.#pending !== null && !this.retry)}
        .canRetry=${this.retry}
        .readError=${this.readError}
        .actionError=${this.actionError}
      ></workforce-hours-approval-queue>
    </div>`;
    return html`${screen}
      <workforce-attendance-correction-dialog
        dashboard
        .locale=${currentLocale()}
        .managerDay=${this.editorDay ?? undefined}
        .backLabel=${t("attendance.queue_heading")}
        .open=${this.editorOpen}
        .timeZone=${this.editorDay?.view.timeZone ?? "UTC"}
        .busy=${this.busy}
        .blocked=${this.#pending !== null || this.#staleEditor}
        .recovery=${this.uncertain ? "uncertain" : this.retry ? "retry" : null}
        .reasonRefusal=${this.reasonRefusal}
        .error=${this.actionError || (this.#staleEditor ? t("attendance.stale") : "")}
        @correction-save=${this.#propose}
        @correction-cancel=${() => {
          this.editorOpen = false;
        }}
        @retry-attendance=${() => void this.#retryRead()}
        @retry-attendance-command=${() => this.#retryCommand()}
      ></workforce-attendance-correction-dialog>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-hours-approval-screen": HoursApprovalScreen;
  }
}
