import { subscribeLocalDay } from "@waitron/shared";
import { LitElement, css, html, nothing, type PropertyValues, type ReactiveElement } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { QueryController, type DashboardRequest, type LiveData } from "@waitron/dashboard-kit";
import type {
  AttendanceChange,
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
import { AttendanceCommands, staleEditor } from "../state/attendance-commands.js";
import "@waitron/dashboard-modules/hours-ui";
import {
  canSettle,
  currentItem,
  finishedDayCurrent,
  firstName,
  onApprovalEvents,
  personName,
  proposalCommand,
  settleCommand,
  workerDate,
  type ApprovalDecision,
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
    onApprovalEvents(this, {
      retryRead: () => void this.#retryRead(),
      retryCommand: () => this.#commands.retryCommand(),
      settle: (item, action) => void this.#settle(item, action),
      edit: ({ personId, date, item }) => void this.#edit(personId, date, item, !item),
      approveDays: (days) => void this.#approveDays(days),
    });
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
  @state() private readError = "";
  @state() private editorOpen = false;
  @state() private editorDay: ManagerDay | null = null;
  #api?: AttendanceApi;
  #generation = 0;
  #opening = 0;
  #initialized = false;
  #editorReturnFocus?: HTMLElement;
  readonly #commands = new AttendanceCommands(this, {
    api: () => this.#api!,
    generation: () => this.#generation,
    editorOpen: () => this.editorOpen,
    closeEditor: () => {
      this.editorOpen = false;
    },
    refresh: () => this.#refresh(),
  });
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
  /** A day read's first failure is its opening's, which #edit reports; a later one leaves the open
   * editor as it is, since the server refuses its save once the person's record has changed. */
  readonly #dayQueries = new QueryController(
    this,
    () => this.liveData,
    () => undefined,
  );

  override disconnectedCallback(): void {
    this.#generation++;
    this.#initialized = false;
    this.editorOpen = false;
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
      this.#dayQueries.release("day");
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
    this.#commands.reset();
    for (const slot of ["lookups", "queue"]) this.#queries.release(slot);
    this.#dayQueries.release("day");
    this.#api = new AttendanceApi(this.request, this.liveData);
    this.lookups = this.queue = this.view = this.editorDay = null;
    this.personId = "";
    this.editorOpen = false;
    this.readError = "";
    await this.#watchAll();
  }
  async #watchAll(): Promise<void> {
    try {
      await Promise.all([
        this.#queries.watch("lookups", this.#api!.lookupsQuery(), (value) => {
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
  get #blocked(): boolean {
    return this.#commands.blocked;
  }
  get #staleEditor(): boolean {
    return staleEditor(this.editorOpen, this.editorDay, this.view);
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
  /**
   * Watches the chosen day, so a change while its editor is open marks the editor stale. A day
   * opened from the finished list is refused once it has a request waiting.
   */
  async #edit(
    personId: string,
    date: string,
    item?: CorrectionItem,
    finished = false,
  ): Promise<void> {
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
    this.#commands.busy = true;
    this.#commands.actionError = this.#commands.reasonRefusal = "";
    const viewerId = this.lookups.viewer.personId;
    let view: AttendanceDayView | null = null;
    let refusal: string | null = null;
    try {
      await this.#dayQueries.watch("day", this.#api!.dayQuery(personId, date), (value) => {
        if (value.personId !== personId || value.date !== date)
          throw new TypeError("Attendance day does not match the selection");
        this.view = view = value;
      });
    } catch (error) {
      refusal = codeOf(error);
    }
    const read = view as AttendanceDayView | null;
    if (read && finished && generation === this.#generation)
      try {
        if (!(await finishedDayCurrent(viewerId, read, () => this.#api!.background.queue())))
          refusal = "attendance.state_changed";
      } catch (error) {
        refusal = codeOf(error);
      }
    if (generation === this.#generation) this.#commands.busy = false;
    if (generation !== this.#generation || opening !== this.#opening || !this.isConnected) return;
    const current = item
      ? read?.items.find(({ id, status }) => id === item.id && status === item.status)
      : undefined;
    if (read && item && !current) refusal = "attendance.state_changed";
    if (refusal !== null) {
      this.#dayQueries.release("day");
      this.#commands.actionError = codeMessage(refusal);
      if (finished) await this.#refresh();
      return;
    }
    if (!read) return;
    this.#editorReturnFocus = opener;
    this.editorDay = {
      view: structuredClone(read),
      ...(current && { item: structuredClone(current) }),
      name: firstName(personName(personId, this.lookups.people)),
    };
    this.editorOpen = true;
  }
  async #settle(item: CorrectionItem, action: ApprovalDecision): Promise<void> {
    if (!this.isConnected || this.#blocked || this.editorOpen || !this.lookups) return;
    const generation = this.#generation;
    this.#commands.busy = true;
    this.#commands.actionError = "";
    let view: AttendanceDayView;
    try {
      view = await this.#api!.background.day(item.personId, workerDate(item));
    } catch (error) {
      if (generation === this.#generation) {
        this.#commands.actionError = codeMessage(codeOf(error));
        this.#commands.busy = false;
      }
      return;
    }
    if (generation !== this.#generation) return;
    this.#commands.busy = false;
    const current = currentItem(view, item);
    if (!current || !canSettle(this.lookups.viewer.personId, this.lookups, current, action)) {
      this.#commands.actionError = codeMessage("attendance.state_changed");
      await this.#refresh();
      return;
    }
    await this.#commands.send(settleCommand(view, current, action));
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
    void this.#commands.send(proposalCommand(view, item, event.detail));
  }
  async #refresh(): Promise<void> {
    await this.#watchQueue().catch(() => undefined);
  }
  async #approveDays(days: FinishedAttendanceDay[]): Promise<void> {
    if (!this.isConnected || this.#blocked || this.editorOpen || this.readError) return;
    const generation = this.#generation;
    const api = this.#api!;
    this.#commands.busy = true;
    this.#commands.actionError = "";
    let approved = false;
    try {
      await api.approveDays(
        days.map(({ personId, date, digest }) => ({ personId, date, digest })),
        this.#commands.writeOptions,
      );
      approved = true;
    } catch (error) {
      if (generation !== this.#generation) return;
      const code = codeOf(error);
      this.#commands.actionError =
        code === "attendance.state_changed"
          ? t("attendance.finished_days_changed")
          : codeMessage(code);
    }
    if (generation !== this.#generation) return;
    // A successful approval has already asked live data, when there is any, to read again.
    if (!approved || !api.liveData) await this.#refresh();
    if (generation === this.#generation) this.#commands.busy = false;
  }
  async #retryRead(): Promise<void> {
    if (!this.isConnected || this.#commands.busy) return;
    if (!this.lookups) {
      await this.#start();
      return;
    }
    const generation = this.#generation;
    this.#commands.busy = true;
    try {
      if (this.#commands.pending) await this.#commands.recover();
      else await this.#watchAll();
    } finally {
      if (generation === this.#generation) this.#commands.busy = false;
    }
  }
  override render() {
    const commands = this.#commands;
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
      <workforce-hours-approval-queue
        dashboard
        .locale=${currentLocale()}
        .personId=${this.lookups?.viewer.personId ?? ""}
        .lookups=${this.lookups}
        .queue=${this.lookups ? this.queue : null}
        .reading=${(!this.lookups || !this.queue) && !this.readError}
        .busy=${commands.busy || this.editorOpen}
        .recovery=${commands.recovery}
        .readError=${this.readError}
        .actionError=${commands.actionError}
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
        .busy=${commands.busy}
        .blocked=${commands.pending || this.#staleEditor}
        .recovery=${commands.recovery}
        .reasonRefusal=${commands.reasonRefusal}
        .error=${commands.actionError || (this.#staleEditor ? t("attendance.stale") : "")}
        @correction-save=${this.#propose}
        @correction-cancel=${() => {
          this.editorOpen = false;
        }}
      ></workforce-attendance-correction-dialog>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-hours-approval-screen": HoursApprovalScreen;
  }
}
