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
    handle("hours-approval-retry-response", () => this.#commands.retryCommand());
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
    this.#commands.reset();
    for (const slot of ["lookups", "queue", "day"]) this.#queries.release(slot);
    this.#api = new AttendanceApi(this.request, this.liveData);
    this.lookups = this.queue = this.view = this.editorDay = null;
    this.personId = "";
    this.editorOpen = false;
    this.readError = "";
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
    this.#commands.busy = true;
    this.#commands.actionError = this.#commands.reasonRefusal = "";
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
      if (generation === this.#generation) this.#commands.busy = false;
    }
    if (generation !== this.#generation || opening !== this.#opening || !view || !this.isConnected)
      return;
    const opened: AttendanceDayView = view;
    const current = item
      ? opened.items.find(({ id, status }) => id === item.id && status === item.status)
      : undefined;
    if (item && !current) {
      this.#queries.release("day");
      this.#commands.actionError = codeMessage("attendance.state_changed");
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
    const current = view.items.find(({ id, status }) => id === item.id && status === item.status);
    if (
      view.personId !== item.personId ||
      !current ||
      !canSettle(this.lookups.viewer.personId, this.lookups, current, action)
    ) {
      this.#commands.actionError = codeMessage("attendance.state_changed");
      await this.#refresh();
      return;
    }
    await this.#commands.send({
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
    void this.#commands.send({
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
    this.#commands.busy = true;
    this.#commands.actionError = "";
    try {
      await this.#api!.approveDays(
        days.map(({ personId, date, digest }) => ({ personId, date, digest })),
      );
    } catch (error) {
      if (generation !== this.#generation) return;
      const code = codeOf(error);
      this.#commands.actionError =
        code === "attendance.state_changed"
          ? t("attendance.finished_days_changed")
          : codeMessage(code);
    }
    if (generation !== this.#generation) return;
    await this.#refresh();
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
      else await this.#refresh();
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
      ${commands.recovery ? html`<p role="status">${t(commands.uncertain ? "attendance.uncertain" : "attendance.retry_response_message")}</p>` : nothing}
      ${commands.uncertain && !this.readError ? html`<wt-button data-retry-read variant="secondary" .disabled=${commands.busy} @click=${() => void this.#retryRead()}>${t("attendance.retry_read")}</wt-button>` : nothing}
      <workforce-hours-approval-queue
        dashboard
        .locale=${currentLocale()}
        .personId=${this.lookups?.viewer.personId ?? ""}
        .lookups=${this.lookups}
        .queue=${this.lookups ? this.queue : null}
        .reading=${(!this.lookups || !this.queue) && !this.readError}
        .busy=${commands.busy || this.editorOpen || (commands.pending && !commands.retry)}
        .canRetry=${commands.retry}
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
        @retry-attendance=${() => void this.#retryRead()}
        @retry-attendance-command=${() => this.#commands.retryCommand()}
      ></workforce-attendance-correction-dialog>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-hours-approval-screen": HoursApprovalScreen;
  }
}
