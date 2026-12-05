import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { QueryController, type DashboardRequest, type LiveData } from "@waitron/dashboard-kit";
import { calendarDateFormatter, subscribeLocalDay } from "@waitron/shared";
import type {
  AttendanceExportOptions,
  AttendanceChange,
  AttendanceDayView,
  AttendanceInbox,
  HoursSelection,
  OwnAttendanceCommand,
  AttendanceCommandResult,
  PersonHours,
} from "@waitron/dashboard-modules";
import { baseStyles, ChangeObserver, pageTitleStyles } from "@waitron/ui";
import { hoursText } from "@waitron/dashboard-modules/hours-ui";
import "@waitron/ui/src/components/wt-banner.js";
import "@waitron/ui/src/components/wt-dialog.js";
import { StaffApi, type MyShift } from "../api/staff-api.js";
import { dashboardQuery } from "../api/live-queries.js";
import { AttendanceExportApi } from "../api/attendance-export.js";
import "./attendance-export-dialog.js";
import { HoursApi } from "../api/hours.js";
import { OwnAttendanceApi } from "../api/own-attendance.js";
import { currentLocale, t } from "../i18n/t.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import "@waitron/ui/src/components/wt-button.js";
@customElement("dashboard-my-hours-panel")
export class MyHoursPanel extends LitElement {
  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
    new LocaleChangeController(this);
  }
  static override styles = [
    baseStyles,
    pageTitleStyles,
    css`
      :host {
        display: block;
        color: var(--wt-color-text);
      }
      .content {
        display: grid;
        gap: var(--wt-space-3);
        min-width: 0;
      }
      .content {
        max-inline-size: 760px;
      }
      .heading {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
        align-items: center;
        justify-content: space-between;
      }
      p,
      h1 {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .questions-strip {
        border: 1px solid var(--wt-color-border);
        border-inline-start: var(--wt-space-1) solid var(--wt-color-warning);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        overflow-wrap: anywhere;
      }
      .questions-strip::part(bar) {
        padding: var(--wt-space-3) var(--wt-space-4);
      }
      .error {
        color: var(--wt-color-danger);
      }
    `,
  ];
  @property({ attribute: false }) request!: DashboardRequest;
  @property({ attribute: false }) liveData?: LiveData;
  @property() personId = "";
  @property({ type: Boolean }) active = false;
  @state() private inbox: AttendanceInbox | null = null;
  @state() private view: PersonHours | null = null;
  @state() private shifts?: MyShift[];
  #rotaPeriod?: PersonHours["period"];
  @state() private day: AttendanceDayView | null = null;
  @state() private dayDate = "";
  @state() private dayReading = false;
  @state() private dayReadError = "";
  @state() private selection: HoursSelection = { kind: "week" };
  @state() private reading = false;
  @state() private readError = "";
  @state() private actionError = "";
  @state() private reasonRefusal = "";
  @state() private busy = false;
  @state() private uncertain = false;
  @state() private retry = false;
  @state() private questionsOpen = false;
  @state() private editorOpen = false;
  @state() private editorChanges: AttendanceChange[] = [];
  @state() private editorDay?: AttendanceDayView;
  @state() private exportOptions: AttendanceExportOptions | null = null;
  @state() private exportOpen = false;
  @state() private exportError = "";
  #exportRead = 0;
  #hours?: HoursApi;
  #own?: OwnAttendanceApi;
  #generation = 0;
  #initialized = false;
  #pending: OwnAttendanceCommand | null = null;
  #editorRevision = "";
  #editorQuestion: string | null = null;
  #editorItem: string | null = null;
  #wait?: AbortController;
  readonly #readErrors = new Map<string, string>();
  readonly #reads = {
    inbox: this.#readController("inbox"),
    hours: this.#readController("hours"),
    day: this.#readController("day"),
  };
  readonly #rota = new QueryController(
    this,
    () => this.liveData,
    () => {
      this.shifts = undefined;
    },
  );

  #releaseRota(): void {
    this.#rota.release("shifts");
    this.#rotaPeriod = undefined;
    this.shifts = undefined;
  }

  #readController(slot: string): QueryController {
    return new QueryController(
      this,
      () => this.liveData,
      (error) => {
        const message = codeMessage(codeOf(error));
        const status = (error as { status?: number } | null)?.status;
        if (status === 401 || status === 403) this.#clear();
        this.#readErrors.set(slot, message);
        this.#showReadError();
      },
      () => {
        this.#readErrors.delete(slot);
        this.#showReadError();
      },
    );
  }
  #showReadError(): void {
    this.dayReadError = this.#readErrors.get("day") ?? "";
    this.readError =
      [...this.#readErrors].find(([slot]) => !this.dayDate || slot !== "day")?.[1] ?? "";
  }
  #release(slot: "inbox" | "hours" | "day"): void {
    this.#reads[slot].release(slot);
    this.#readErrors.delete(slot);
    this.#showReadError();
  }

  override connectedCallback() {
    super.connectedCallback();
    this.requestUpdate();
  }
  override disconnectedCallback() {
    this.#clear();
    this.#initialized = false;
    super.disconnectedCallback();
  }
  override willUpdate(changed: PropertyValues) {
    if (!this.isConnected) return;
    if (
      !this.#initialized ||
      changed.has("active") ||
      changed.has("personId") ||
      changed.has("request") ||
      changed.has("liveData")
    ) {
      this.#initialized = true;
      this.#clear();
      if (this.active && this.personId && this.request) {
        this.#hours = new HoursApi(this.request, this.liveData);
        this.#own = new OwnAttendanceApi(this.request, this.liveData);
        void this.#refresh();
      }
      void this.#loadExportOptions();
    }
  }
  async #loadExportOptions() {
    const read = ++this.#exportRead;
    const generation = this.#generation,
      request = this.request;
    this.exportOpen = false;
    this.exportOptions = null;
    this.exportError = "";
    if (!this.active || !this.personId || !request) return;
    try {
      const options = await new AttendanceExportApi(request).options();
      if (
        this.isConnected &&
        read === this.#exportRead &&
        generation === this.#generation &&
        request === this.request
      )
        this.exportOptions = options;
    } catch (error) {
      if (this.isConnected && read === this.#exportRead && generation === this.#generation)
        this.exportError = codeMessage(codeOf(error));
    }
  }
  #clear() {
    this.#generation++;
    this.#exportRead++;
    this.exportOptions = null;
    this.exportOpen = false;
    this.exportError = "";
    this.#wait?.abort();
    for (const slot of ["inbox", "hours", "day"] as const) this.#release(slot);
    this.inbox = null;
    this.#releaseRota();
    this.view = null;
    this.day = null;
    this.dayDate = "";
    this.dayReading = false;
    this.dayReadError = "";
    this.selection = { kind: "week" };
    this.reading = false;
    this.questionsOpen = false;
    this.editorOpen = false;
    this.editorChanges = [];
    this.editorDay = undefined;
    this.#pending = null;
    this.busy = false;
    this.uncertain = false;
    this.retry = false;
    this.actionError = "";
    this.reasonRefusal = "";
    this.readError = "";
  }
  get #blocked() {
    return this.busy || this.#pending !== null;
  }
  get #stale() {
    return (
      this.editorOpen &&
      this.#editorRevision !==
        (this.#editorItem || this.#editorQuestion ? this.inbox?.revision : this.day?.revision)
    );
  }
  async #refresh() {
    if (!this.active || !this.#hours) return;
    const generation = this.#generation;
    this.reading = true;
    try {
      await this.#reads.inbox.watch("inbox", this.#hours.ownInboxQuery(), async (value) => {
        if (value.personId !== this.personId)
          throw new TypeError("Attendance inbox owner mismatch");
        this.inbox = value;
        if (!value.prompts.length && !this.#pending) this.questionsOpen = false;
      });
      if (generation === this.#generation) await this.#watchHours();
    } catch {
      /* QueryController owns read failures. */
    } finally {
      if (generation === this.#generation) this.reading = false;
    }
  }
  async #watchHours() {
    const person = this.personId,
      selection = { ...this.selection };
    await this.#reads.hours.watch("hours", this.#hours!.ownQuery(selection), (value) => {
      if (
        value.personId !== person ||
        value.selection.kind !== selection.kind ||
        value.selection.date !== selection.date
      )
        throw new TypeError("Hours owner or selection mismatch");
      this.view = value;
      this.#watchRota(value.period);
    });
  }
  #watchRota(period: PersonHours["period"]): void {
    if (this.#rotaPeriod?.start === period.start && this.#rotaPeriod.end === period.end) return;
    this.#releaseRota();
    this.#rotaPeriod = period;
    const request: DashboardRequest = (url, method, body, options) =>
      this.request(url, method, body, { ...options, passive: true });
    const query = dashboardQuery(new StaffApi(request), "listMyShifts", [period.start, period.end]);
    void this.#rota
      .watch("shifts", query, (value) => {
        if (!Array.isArray(value)) throw new TypeError("Own rota is not a shift list");
        this.shifts = value;
      })
      .catch(() => {
        if (this.#rotaPeriod === period) this.#rotaPeriod = undefined;
      });
  }
  async #select(event: CustomEvent<{ selection: HoursSelection }>) {
    event.stopPropagation();
    if (this.#blocked || this.editorOpen || !this.isConnected || !this.inbox) return;
    this.selection = { ...event.detail.selection };
    this.#releaseRota();
    this.view = null;
    this.day = null;
    this.#release("day");
    const generation = this.#generation,
      selection = this.selection;
    this.reading = true;
    try {
      await this.#watchHours();
    } catch {
      /* QueryController owns read failures. */
    } finally {
      if (generation === this.#generation && selection === this.selection) this.reading = false;
    }
  }
  async #openDay(event: CustomEvent<{ date: string }>) {
    event.stopPropagation();
    if (
      this.#blocked ||
      this.editorOpen ||
      this.reading ||
      !this.view ||
      event.detail.date < this.view.period.start ||
      event.detail.date >= this.view.period.end
    )
      return;
    this.dayDate = event.detail.date;
    await this.#loadChosenDay();
  }
  async #loadChosenDay() {
    if (!this.dayDate || this.dayReading || this.#blocked) return;
    const date = this.dayDate;
    const generation = this.#generation;
    this.dayReading = true;
    try {
      await this.#readDay(date);
    } finally {
      if (generation === this.#generation && this.dayDate === date) this.dayReading = false;
    }
  }
  #closeDay(event: Event) {
    event.stopPropagation();
    this.dayDate = "";
    this.dayReading = false;
    this.day = null;
    this.#release("day");
  }
  async #readDay(date: string): Promise<boolean> {
    const person = this.personId;
    this.day = null;
    try {
      await this.#reads.day.watch("day", this.#own!.dayQuery(date), (value) => {
        if (value.personId !== person || value.date !== date)
          throw new TypeError("Own day mismatch");
        this.day = value;
      });
      return this.day !== null;
    } catch {
      return false;
    }
  }
  #edit(changes: AttendanceChange[], question: string | null = null, item: string | null = null) {
    if (!this.day || this.#blocked || this.editorOpen || !this.active || !this.isConnected) return;
    this.editorDay = this.day;
    this.#editorRevision = question || item ? this.inbox!.revision : this.day.revision;
    this.#editorQuestion = question;
    this.#editorItem = item;
    this.editorChanges = structuredClone(changes);
    this.actionError = "";
    this.reasonRefusal = "";
    this.editorOpen = true;
  }
  async #prompt(promptId: string, action: "confirm" | "edit" | "accept" | "disagree") {
    if (
      this.#blocked ||
      !this.questionsOpen ||
      this.editorOpen ||
      this.reading ||
      !this.isConnected ||
      !this.active
    )
      return;
    const prompt = this.inbox?.prompts.find((p) => p.id === promptId);
    if (!prompt) return;
    if (action === "confirm" && prompt.kind === "automatic-out" && prompt.questionId) {
      void this.#send({
        action: "confirm",
        questionId: prompt.questionId,
        commandId: crypto.randomUUID(),
        expectedRevision: this.inbox!.revision,
      });
      return;
    }
    const item = this.inbox?.items.find((i) => i.id === prompt.itemId);
    const pendingProposal =
      prompt.kind === "proposal" &&
      item?.direction === "manager_proposal" &&
      item.status === "waiting-worker";
    if (action === "accept" && pendingProposal && item.readyToApply) {
      void this.#send({
        action: "accept",
        itemId: item.id,
        commandId: crypto.randomUUID(),
        expectedRevision: this.inbox!.revision,
      });
      return;
    }
    if (!prompt.businessDay || (action !== "edit" && action !== "disagree")) return;
    const generation = this.#generation;
    const inbox = this.inbox;
    await this.#readDay(prompt.businessDay);
    if (
      generation !== this.#generation ||
      !this.questionsOpen ||
      this.inbox !== inbox ||
      !this.day ||
      this.day.date !== prompt.businessDay
    )
      return;
    if (action === "disagree" && pendingProposal) this.#edit([], null, item.id);
    else if (action === "edit" && prompt.kind !== "proposal") {
      const automatic = prompt.history.find((e) => e.entryId === prompt.automaticEntryId);
      this.#edit(
        automatic
          ? [
              {
                target: { entryId: automatic.entryId },
                at: automatic.eventAt,
                offsetMinutes: automatic.offsetMinutes,
              },
            ]
          : prompt.missingKinds.map((missingKind) => ({
              target: { missingKind },
              at: "",
              offsetMinutes: 0,
            })),
        prompt.questionId,
      );
    }
  }
  #save(event: CustomEvent<{ changes: AttendanceChange[]; reason: string }>) {
    event.stopPropagation();
    if (
      !this.editorOpen ||
      this.#blocked ||
      this.#stale ||
      !this.day ||
      !this.active ||
      !this.isConnected
    )
      return;
    const shared = { commandId: crypto.randomUUID(), expectedRevision: this.#editorRevision };
    void this.#send(
      this.#editorItem
        ? { ...shared, action: "disagree", itemId: this.#editorItem, reason: event.detail.reason }
        : {
            ...shared,
            action: "request",
            questionId: this.#editorQuestion,
            ...event.detail,
          },
    );
  }
  async #bounded<T>(operation: Promise<T>): Promise<T> {
    const controller = new AbortController();
    this.#wait = controller;
    const timer = setTimeout(() => controller.abort(), 25000);
    let abort!: () => void;
    const stopped = new Promise<never>((_resolve, reject) => {
      abort = () => reject({ code: "connection.timed_out" });
      controller.signal.addEventListener("abort", abort, { once: true });
    });
    try {
      return await Promise.race([operation, stopped]);
    } finally {
      clearTimeout(timer);
      controller.signal.removeEventListener("abort", abort);
      if (this.#wait === controller) this.#wait = undefined;
    }
  }
  async #saved(result: AttendanceCommandResult, command: OwnAttendanceCommand) {
    if (result.commandId !== command.commandId)
      throw new TypeError("Own result belongs to another command");
    this.#pending = null;
    this.uncertain = false;
    this.retry = false;
    this.editorOpen = false;
    this.actionError = "";
    this.reasonRefusal = "";
    this.#hours?.invalidate();
    await this.updateComplete;
    await this.#refresh();
  }
  async #send(command: OwnAttendanceCommand, retry = false) {
    if (!this.isConnected || !this.active || this.busy || (this.#pending && !retry)) return;
    const generation = this.#generation;
    this.busy = true;
    this.actionError = "";
    this.reasonRefusal = "";
    this.retry = false;
    try {
      const result = await this.#bounded(this.#own!.send(command));
      if (generation !== this.#generation) return;
      await this.#saved(result, command);
    } catch (error) {
      if (generation !== this.#generation) return;
      const status = (error as { status?: number } | null)?.status;
      if (typeof status === "number" && status >= 400 && status < 500) {
        this.#pending = null;
        this.uncertain = false;
        if ((error as { params?: { field?: string } }).params?.field === "reason")
          this.reasonRefusal = t("attendance.check_reason");
        else this.actionError = codeMessage(codeOf(error));
      } else {
        this.#pending = command;
        this.uncertain = true;
        await this.#recover(command);
      }
    } finally {
      if (generation === this.#generation) this.busy = false;
    }
  }
  async #recover(command: OwnAttendanceCommand) {
    const generation = this.#generation;
    try {
      const result = await this.#bounded(this.#own!.command(command.commandId));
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
  async #retryRead() {
    if (this.busy || !this.isConnected || !this.active) return;
    const generation = this.#generation;
    this.busy = true;
    try {
      if (this.#pending) await this.#recover(this.#pending);
      else {
        await this.#refresh();
        if (generation === this.#generation && !this.exportOptions) await this.#loadExportOptions();
      }
    } finally {
      if (generation === this.#generation) this.busy = false;
    }
  }
  #retryCommand() {
    if (this.retry && this.#pending) void this.#send(this.#pending, true);
  }
  #questionStrip(prompts: AttendanceInbox["prompts"]) {
    const locale = currentLocale();
    const first = prompts[0];
    const automatic = prompts.length === 1 && first?.kind === "automatic-out" && first.businessDay;
    const date = automatic
      ? calendarDateFormatter(locale, { weekday: "short", day: "numeric" }).format(
          new Date(automatic),
        )
      : "";
    return html`<wt-banner
      class="questions-strip"
      .actionLabel=${hoursText(locale, "attendance.questions")}
      action-variant="secondary"
      @wt-banner-action=${(event: Event) => {
        event.stopPropagation();
        if (!this.busy && !this.editorOpen) this.questionsOpen = true;
      }}
    >
      <span slot="message">
        <strong
          >${hoursText(locale, prompts.length === 1 ? "attendance.question_count_one" : "attendance.question_count_many", { count: String(prompts.length) })}</strong
        >
        ${date ? html` · ${hoursText(locale, "attendance.question_automatic_out", { date })}` : nothing}
      </span>
    </wt-banner>`;
  }
  #questionDialog() {
    const locale = currentLocale();
    return html`<wt-dialog
      data-questions-dialog
      .heading=${hoursText(locale, "attendance.questions")}
      .open=${this.questionsOpen}
      .dismissible=${!this.busy}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.questionsOpen = false;
        if (!this.dayDate) {
          this.day = null;
          this.#release("day");
        }
        if (!this.inbox?.prompts.length) this.renderRoot.querySelector("h1")?.focus();
      }}
    >
      ${
        this.questionsOpen
          ? html`<workforce-attendance-questions
              in-dialog
              .locale=${locale}
              .inbox=${this.inbox}
              .reading=${this.reading}
              .busy=${this.busy || this.editorOpen}
              .blocked=${this.#pending !== null}
              .error=${this.actionError || (this.uncertain ? t("attendance.uncertain") : this.retry ? t("attendance.retry_response_message") : this.#readErrors.get("inbox") || this.dayReadError)}
              .canRetry=${this.retry}
              .canRetryRead=${this.uncertain || this.#readErrors.has("inbox")}
              @attendance-confirm=${(event: CustomEvent<{ questionId: string }>) => {
                event.stopPropagation();
                const prompt = this.inbox?.prompts.find(
                  (p) => p.questionId === event.detail.questionId,
                );
                if (prompt) void this.#prompt(prompt.id, "confirm");
              }}
              @attendance-edit=${(event: CustomEvent<{ prompt: { id: string } }>) => {
                event.stopPropagation();
                void this.#prompt(event.detail.prompt.id, "edit");
              }}
              @attendance-decide=${(
                event: CustomEvent<{ itemId: string; action: "accept" | "disagree" }>,
              ) => {
                event.stopPropagation();
                const prompt = this.inbox?.prompts.find((p) => p.itemId === event.detail.itemId);
                if (prompt) void this.#prompt(prompt.id, event.detail.action);
              }}
              @retry-attendance=${(event: Event) => {
                event.stopPropagation();
                void this.#retryRead();
              }}
              @retry-attendance-command=${(event: Event) => {
                event.stopPropagation();
                this.#retryCommand();
              }}
            ></workforce-attendance-questions>`
          : nothing
      }
      <wt-button
        slot="footer"
        variant="secondary"
        .disabled=${this.busy}
        @click=${(event: Event) => {
          event.stopPropagation();
          void this.renderRoot
            .querySelector<HTMLElementTagNameMap["wt-dialog"]>("[data-questions-dialog]")
            ?.requestClose("cancel");
        }}
        >${hoursText(locale, "hours.day_close")}</wt-button
      >
    </wt-dialog>`;
  }
  #dayDialog(disabled: boolean) {
    return html`<workforce-hours-day-dialog
      dashboard
      .locale=${currentLocale()}
      .open=${true}
      .date=${this.dayDate}
      .view=${this.day}
      .shifts=${this.shifts}
      .reading=${this.dayReading}
      .busy=${this.busy}
      .error=${this.dayReadError}
      @retry-attendance=${(event: Event) => {
        event.stopPropagation();
        void this.#loadChosenDay();
      }}
      .blocked=${disabled}
      @fix-entry=${() => this.#edit([])}
      @attendance-day-close=${this.#closeDay}
    ></workforce-hours-day-dialog>`;
  }
  override render() {
    if (!this.active) return nothing;
    const disabled = this.#blocked || this.editorOpen;
    const workerDay = this.editorChanges.length || this.#editorItem ? undefined : this.editorDay;
    return html`<div class="content">
      <div class="heading">
        <h1 tabindex="-1">${t("hours.mine")}</h1>
        ${
          this.exportOptions?.available
            ? html`<wt-button
                data-export
                variant="secondary"
                .disabled=${disabled || !this.view}
                @click=${() => {
                  if (
                    this.view &&
                    !disabled &&
                    this.active &&
                    this.isConnected &&
                    this.exportOptions?.available
                  )
                    this.exportOpen = true;
                }}
                >${t("attendance_export.heading")}</wt-button
              >`
            : nothing
        }
      </div>
      ${this.inbox?.prompts.length ? this.#questionStrip(this.inbox.prompts) : nothing}
      ${this.reading ? html`<p role="status">${t("attendance.loading")}</p>` : nothing}
      ${
        this.readError
          ? html` <p class="error" role="alert" data-read-error>${this.readError}</p>
              <wt-button
                data-refresh
                variant="secondary"
                .disabled=${this.busy || this.reading}
                @click=${() => void this.#retryRead()}
                >${t("attendance.retry_read")}</wt-button
              >`
          : nothing
      }
      <workforce-hours-view
        dashboard
        .locale=${currentLocale()}
        .view=${this.view}
        .shifts=${this.shifts}
        .reading=${this.reading}
        .blocked=${disabled || !this.inbox}
        .selectionBlocked=${disabled || !this.inbox}
        @hours-select=${this.#select}
        @hours-day=${this.#openDay}
      ></workforce-hours-view>
      ${this.dayDate ? this.#dayDialog(disabled) : nothing} ${this.#questionDialog()}
      ${this.actionError ? html`<p class="error" role="alert" data-action-error>${this.actionError}</p>` : nothing}
      ${
        this.uncertain
          ? html`<p role="status">${t("attendance.uncertain")}</p>
              <wt-button
                data-retry-read
                variant="secondary"
                .disabled=${this.busy}
                @click=${() => void this.#retryRead()}
                >${t("attendance.retry_read")}</wt-button
              >`
          : nothing
      }
      ${
        this.retry
          ? html`<p role="status">${t("attendance.retry_response_message")}</p>
              <wt-button
                data-retry-command
                variant="primary"
                .disabled=${this.busy}
                @click=${() => this.#retryCommand()}
                >${t("attendance.retry_response")}</wt-button
              >`
          : nothing
      }
      ${this.exportError ? html`<p class="error" role="alert" data-export-error>${this.exportError}</p>` : nothing}
      <dashboard-attendance-export-dialog
        .open=${this.exportOpen}
        .request=${this.request}
        .scopeKey=${`${this.personId}:${this.#generation}`}
        .period=${this.view?.period ?? { start: "", end: "" }}
        @export-close=${() => {
          this.exportOpen = false;
        }}
      ></dashboard-attendance-export-dialog>
      <workforce-attendance-correction-dialog
        dashboard
        .locale=${currentLocale()}
        .workerDay=${workerDay}
        .open=${this.editorOpen}
        .initialChanges=${this.editorChanges}
        .timeZone=${this.editorDay?.timeZone ?? "UTC"}
        .reasonOnly=${this.#editorItem !== null}
        .busy=${this.busy}
        .blocked=${this.#pending !== null || this.#stale}
        .recovery=${this.uncertain ? "uncertain" : this.retry ? "retry" : null}
        .reasonRefusal=${this.reasonRefusal}
        .error=${this.actionError || (this.#stale ? t(workerDay ? "attendance.request_stale" : "attendance.stale") : "")}
        @correction-save=${this.#save}
        @correction-cancel=${() => {
          this.editorOpen = false;
        }}
        @retry-attendance=${() => void this.#retryRead()}
        @retry-attendance-command=${() => this.#retryCommand()}
      ></workforce-attendance-correction-dialog>
    </div>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-my-hours-panel": MyHoursPanel;
  }
}
