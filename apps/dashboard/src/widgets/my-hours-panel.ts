import { ListRefusalActions } from "@waitron/ui/src/list-refusal-actions.js";
import { dashboardReadError, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  panelReadFailure,
  QueryController,
  type DashboardRequest,
  type LiveData,
} from "@waitron/dashboard-kit";
import { formatBusinessDate, isCalendarDate, subscribeLocalDay } from "@waitron/shared";
import type {
  AttendanceExportOptions,
  AttendanceChange,
  AttendanceDayView,
  AttendanceInbox,
  HoursSelection,
  OwnAttendanceCommand,
  PersonHours,
} from "@waitron/dashboard-modules";
import {
  baseStyles,
  ChangeObserver,
  DialogEntryHistory,
  navigationGuardFor,
  pageTitleStyles,
  UrlStateController,
} from "@waitron/ui";
import { ItemAddress } from "@waitron/ui/src/item-address.js";
import {
  fixMyHoursDayToRead,
  fixMyHoursOpening,
  hoursText,
  type AskedRotaShift,
  type TillUse,
} from "@waitron/dashboard-modules/hours-ui";
import "@waitron/ui/src/components/wt-banner.js";
import "@waitron/ui/src/components/wt-dialog.js";
import { StaffApi, type MyShift } from "../api/staff-api.js";
import { dashboardQuery } from "../api/live-queries.js";
import { AttendanceExportApi } from "../api/attendance-export.js";
import "./attendance-export-dialog.js";
import { ownBalanceMonth, ownHoursSelection } from "./hours-balance.js";
import { FirstListRead } from "./first-list-read.js";
import { HoursApi } from "../api/hours.js";
import { OwnAttendanceApi } from "../api/own-attendance.js";
import { AttendanceCommands, type AttendanceCommandApi } from "../state/attendance-commands.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import {
  dashboardPath,
  hoursTimesEditor,
  ownDayAddress,
  ownQuestionAddress,
} from "../navigation.js";
import "@waitron/ui/src/components/wt-button.js";
const RECEIPT_TIME_LIMIT_MS = 25_000;
const nothingFollowed = {
  day: null as string | null,
  question: null as string | null,
  editing: false,
  leaving: false,
};

/** Without live data, so My hours reads its inbox and hours again after every write. */
function ownCommandApi(own: OwnAttendanceApi): AttendanceCommandApi<OwnAttendanceCommand> {
  return {
    send: (command, options) => own.send(command, options),
    background: {
      command: (commandId, options) =>
        own.command(commandId, { ...options, timeLimitMs: RECEIPT_TIME_LIMIT_MS }),
    },
  };
}

@customElement("dashboard-my-hours-panel")
export class MyHoursPanel extends LitElement {
  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
    new LocaleChangeController(this);
  }
  static override styles = [
    baseStyles,
    ListRefusalActions.styles,
    pageTitleStyles,
    dashboardReadNoticeStyles,
    css`
      :host {
        display: block;
        color: var(--wt-color-text);
      }
      .content {
        display: grid;
        gap: var(--wt-space-3);
        min-width: 0;
        max-inline-size: 760px;
      }
      .list-refusal {
        position: absolute;
        inset-block-start: calc(100% + var(--wt-space-2));
        inset-inline: 0;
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
  @state() private selection: HoursSelection = { kind: "week" };
  @state() private reading = false;
  readonly #hoursRead = new FirstListRead(this, () => this.active && this.reading && !this.view);
  @state() private questionsOpen = false;
  @state() private editorOpen = false;
  @state() private editorChanges: AttendanceChange[] = [];
  @state() private editorDay?: AttendanceDayView;
  @state() private editorMissing: AttendanceInbox["prompts"][number]["missingKinds"] = [];
  @state() private editorTillUse?: TillUse;
  @state() private editorRotaShift?: AskedRotaShift;
  @state() private exportOptions: AttendanceExportOptions | null = null;
  @state() private exportOpen = false;
  @state() private exportError: { error: unknown } | null = null;
  #exportRead = 0;
  #hours?: HoursApi;
  #own?: OwnAttendanceApi;
  #generation = 0;
  #hoursReadId = 0;
  #initialized = false;
  #editorRevision = "";
  #retryQuestion?: () => Promise<void>;
  #editorQuestion: string | null = null;
  #editorItem: string | null = null;
  @state() private addressRefusal = "";
  readonly #url = new UrlStateController(this, () => this.#followAddress(), dashboardPath);
  readonly #dayAddress = new ItemAddress(this.#url, "my-hours", "day");
  readonly #editEntry = new DialogEntryHistory(this.#url, "hoursEdit");
  readonly #questionEntry = new DialogEntryHistory(this.#url, "question");
  #followed = { ...nothingFollowed };
  #retrying = false;
  readonly #refusals = new ListRefusalActions(this, ".content", () => {
    this.addressRefusal = "";
    this.#commands.actionError = "";
  });
  readonly #commands = new AttendanceCommands<OwnAttendanceCommand>(this, {
    api: () => ownCommandApi(this.#own!),
    generation: () => this.#generation,
    editorOpen: () => this.editorOpen,
    closeEditor: () => this.#closeEditor(),
    refresh: () => this.#refresh(),
    active: () => this.active,
    saved: () => this.#hours?.invalidate(),
  });
  readonly #readErrors = new Map<string, { error: unknown }>();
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
        const status = (error as { status?: number } | null)?.status;
        if (status === 401 || status === 403) this.#clear();
        this.#readErrors.set(slot, { error });
        this.requestUpdate();
      },
      () => {
        this.#readErrors.delete(slot);
        this.requestUpdate();
      },
    );
  }
  #failure() {
    const day = this.#readErrors.get("day");
    const inbox = this.#readErrors.get("inbox");
    const hours = this.#readErrors.get("hours");
    return panelReadFailure(
      day && dashboardReadError(day.error, hoursText(currentLocale(), "hours.day_load_failed")),
      inbox && dashboardReadError(inbox.error, t("attendance.questions_load_failed")),
      hours && dashboardReadError(hours.error, t("attendance.own_hours_load_failed")),
      this.exportError
        ? dashboardReadError(this.exportError.error, t("attendance_export.options_load_failed"))
        : undefined,
    );
  }
  #release(slot: "inbox" | "hours" | "day"): void {
    if (slot === "day") this.#retryQuestion = undefined;
    this.#reads[slot].release(slot);
    this.#readErrors.delete(slot);
    this.requestUpdate();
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
    this.exportError = null;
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
        this.exportError = { error };
    }
  }
  #clear() {
    this.#generation++;
    this.#exportRead++;
    this.exportOptions = null;
    this.exportOpen = false;
    this.exportError = null;
    this.#commands.reset();
    for (const slot of ["inbox", "hours", "day"] as const) this.#release(slot);
    this.inbox = null;
    this.#releaseRota();
    this.view = null;
    this.#dropDay();
    this.#followed = { ...nothingFollowed };
    this.#retrying = false;
    this.addressRefusal = "";
    this.selection = ownHoursSelection(this.#dayAddress.id, this.#url.read("ownTotals"));
    this.reading = false;
    this.questionsOpen = false;
    this.editorChanges = [];
    this.editorDay = undefined;
  }
  get #blocked() {
    return this.#commands.blocked;
  }
  get #stale() {
    return (
      this.editorOpen &&
      this.#editorRevision !==
        (this.#editorItem || this.#editorQuestion ? this.inbox?.revision : this.day?.revision)
    );
  }
  async #refresh(retry = false) {
    if (!this.active || !this.#hours) return;
    const generation = this.#generation;
    const read = ++this.#hoursReadId;
    this.reading = true;
    try {
      if (!retry || !this.inbox || this.#readErrors.has("inbox"))
        await this.#reads.inbox.watch("inbox", this.#hours.ownInboxQuery(), async (value) => {
          if (value.personId !== this.personId)
            throw new TypeError("Attendance inbox owner mismatch");
          this.inbox = value;
          if (!value.prompts.length && !this.#commands.pending) this.questionsOpen = false;
          this.#refuseAnswered();
        });
      if (
        generation === this.#generation &&
        read === this.#hoursReadId &&
        (!retry || !this.view || this.#readErrors.has("hours"))
      )
        await this.#watchHours();
    } catch {
      /* QueryController owns read failures. */
    } finally {
      this.#endHoursRead(generation, read);
    }
  }
  #refuseAnswered(): void {
    const { question, leaving } = this.#followed;
    if (question === null || leaving || this.editorOpen || this.#blocked) return;
    if (this.inbox?.prompts.some(({ questionId }) => questionId === question)) return;
    this.addressRefusal = codeMessage("attendance.not_pending");
    this.questionsOpen = false;
  }
  #endHoursRead(generation: number, read: number): void {
    if (generation !== this.#generation || read !== this.#hoursReadId) return;
    this.reading = false;
    this.#followAddress();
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
    this.#refusals.clear();
    await this.#readPeriod(event.detail.selection);
  }
  async #readPeriod(selection: HoursSelection) {
    this.selection = { ...selection };
    this.#releaseRota();
    this.view = null;
    this.day = null;
    this.#release("day");
    const generation = this.#generation;
    const read = ++this.#hoursReadId;
    this.reading = true;
    try {
      await this.#watchHours();
    } catch {
      /* QueryController owns read failures. */
    } finally {
      this.#endHoursRead(generation, read);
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
    if (this.#dayAddress.onList) {
      await this.#dayAddress.open(event.detail.date);
      return;
    }
    this.#refusals.clear();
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
      if (generation === this.#generation && this.dayDate === date) {
        this.dayReading = false;
        this.#followAddress();
      }
    }
  }
  #dropDay() {
    this.editorOpen = false;
    this.dayDate = "";
    this.dayReading = false;
    this.#dropQuestionDay();
  }
  /** Forgets a day read for a question; a day open in its own window stays. */
  #dropQuestionDay() {
    if (this.dayDate) return;
    this.day = null;
    this.#release("day");
  }
  #closeDay(event: Event) {
    event.stopPropagation();
    const date = this.dayDate;
    this.#dropDay();
    // Closing only the day would leave the edit word of a day that could not be read.
    if (this.#url.read("hoursEdit") !== null) this.#rewriteAddress("/my-hours");
    else void this.#dayAddress.close(date);
  }
  get #linked(): boolean {
    return navigationGuardFor(window) !== undefined;
  }
  /** Changes the address in place, which asks nothing about unsaved work. */
  #rewriteAddress(pathname: string): void {
    const guard = navigationGuardFor(window);
    if (!guard || !this.#dayAddress.onList) return;
    const url = new URL(guard.href);
    url.pathname = pathname;
    guard.rewrite(url);
  }
  /** Runs when the address changes and when this page's own reads end, never on a live update. */
  #followAddress(): void {
    if (!this.#dayAddress.onList) return;
    const day = this.#dayAddress.id;
    const editing = this.#url.read("hoursEdit") === hoursTimesEditor;
    const question = day === null ? this.#url.read("question") : null;
    const { day: closedDay, question: closedQuestion } = this.#followed;
    if (day !== closedDay || question !== closedQuestion) {
      if (this.dayDate || closedQuestion !== null) this.#dropDay();
      this.#commands.actionError = "";
      if (day === null && question === null) {
        if (closedQuestion === null)
          void this.#returnFocus("hours-view", `[data-day="${closedDay}"]`);
        else
          void this.#returnFocus(
            "attendance-questions",
            `[data-prompt="${CSS.escape(closedQuestion)}"] [data-edit]`,
          );
      }
      this.#followed = { ...nothingFollowed };
    } else if (!editing && this.#followed.editing) {
      this.#followed.editing = false;
      this.#commands.actionError = "";
      this.editorOpen = false;
      void this.#returnFocus("hours-day-dialog", "[data-fix-entry]");
    }
    if (this.#retrying || this.reading || !this.inbox || !this.view) return;
    if (question !== null) {
      if (question !== this.#followed.question) this.#showQuestion(question);
    } else if (day === null ? editing : day !== this.#followed.day)
      this.#showDay(day, this.view.period);
    else if (day !== null && editing && !this.#followed.editing) this.#showEditor(day);
  }
  /** Waits for the closed window to leave the page. After a save its opener can still be disabled here. */
  async #returnFocus(piece: string, opener: string): Promise<void> {
    await this.updateComplete;
    await new Promise(requestAnimationFrame);
    const host = this.renderRoot.querySelector(`workforce-${piece}`);
    const target = host?.shadowRoot?.querySelector<HTMLElement>(opener);
    if (target) target.focus();
    else if (piece === "hours-view") this.renderRoot.querySelector("h1")?.focus();
  }
  #showDay(date: string | null, period: PersonHours["period"]): void {
    if (this.#blocked) return this.#rewriteAddress("/my-hours");
    this.#refusals.clear();
    if (date === null || !isCalendarDate(date)) {
      this.addressRefusal = t("attendance.day_address_invalid");
      this.#rewriteAddress("/my-hours");
      return;
    }
    this.#dropDay();
    this.questionsOpen = this.exportOpen = false;
    if (date < period.start || date >= period.end) {
      void this.#readPeriod({ kind: "week", date });
      return;
    }
    this.#followed.day = date;
    this.dayDate = date;
    void this.#loadChosenDay();
  }
  #showQuestion(questionId: string): void {
    if (this.#blocked) return this.#rewriteAddress("/my-hours");
    this.#refusals.clear();
    const prompt = this.inbox!.prompts.find((p) => p.questionId === questionId);
    if (!prompt) {
      this.addressRefusal = codeMessage("attendance.not_pending");
      return this.#rewriteAddress("/my-hours");
    }
    this.#dropDay();
    this.exportOpen = false;
    this.questionsOpen = true;
    this.#followed.question = questionId;
    void this.#prompt(prompt.id, "edit");
  }
  #showEditor(date: string): void {
    if (!this.day) return;
    if (this.#blocked || this.day.items.some(({ status }) => status === "waiting-manager")) {
      this.#rewriteAddress(ownDayAddress(date));
      return;
    }
    this.#followed.editing = true;
    this.#edit([]);
  }
  #fixDay(): void {
    if (!this.#dayAddress.onList) this.#edit([]);
    else if (this.day && !this.#blocked && !this.editorOpen)
      void this.#editEntry.writeStep(hoursTimesEditor, {}, { start: true });
  }
  blocksNavigation(): true | undefined {
    return this.editorOpen && this.#commands.busy ? true : undefined;
  }
  #closeEditor(): void {
    this.editorOpen = false;
    const { day, question, editing } = this.#followed;
    this.#followed.leaving = question !== null;
    if (question !== null) this.#leave(this.#questionEntry, question, "/my-hours");
    else if (editing && day !== null)
      this.#leave(this.#editEntry, hoursTimesEditor, ownDayAddress(day));
  }
  #leave(entry: DialogEntryHistory, id: string, pathname: string): void {
    if (entry.owns(id)) void entry.close(id);
    // Not `close`, which would ask about the draft just saved: the window has yet to drop it.
    else this.#rewriteAddress(pathname);
  }
  async #readDay(date: string): Promise<boolean> {
    const person = this.personId;
    this.day = null;
    try {
      await this.#reads.day.watch("day", this.#own!.dayQuery(date), (value) => {
        if (value.personId !== person || value.date !== date)
          throw new TypeError("Own day mismatch");
        this.day = value;
        if (this.#retryQuestion)
          this.#retryQuestion = async () => {
            await this.#readDay(date);
          };
      });
      return this.day !== null;
    } catch {
      return false;
    }
  }
  #edit(
    changes: AttendanceChange[],
    question: string | null = null,
    item: string | null = null,
    missing: AttendanceInbox["prompts"][number]["missingKinds"] = [],
    tillUse?: TillUse,
    rotaShift?: AskedRotaShift,
  ) {
    const day = item ? undefined : this.day;
    if (day === null || this.#blocked || this.editorOpen || !this.active || !this.isConnected)
      return;
    this.editorDay = day;
    this.editorMissing = missing;
    this.editorTillUse = tillUse;
    this.editorRotaShift = rotaShift;
    this.#editorRevision = question || !day ? this.inbox!.revision : day.revision;
    this.#editorQuestion = question;
    this.#editorItem = item;
    this.editorChanges = structuredClone(changes);
    this.#commands.actionError = this.#commands.reasonRefusal = "";
    this.editorOpen = true;
  }
  #fixQuestion({ id, questionId }: { id: string; questionId: string | null }): void {
    if (
      questionId === null ||
      !this.#dayAddress.onList ||
      this.#url.read("question") === questionId
    )
      void this.#prompt(id, "edit");
    else if (!this.#blocked && !this.editorOpen)
      void this.#questionEntry.push(questionId, [], true);
  }
  async #prompt(
    promptId: string,
    action: "confirm" | "not-working" | "edit" | "accept" | "disagree",
  ): Promise<void> {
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
    if (action !== "edit") this.#dropQuestionDay();
    // The server refuses "I wasn't working" where the card would not offer it, as it does on the till.
    if (
      prompt.questionId &&
      ((action === "confirm" && prompt.kind === "automatic-out") || action === "not-working")
    ) {
      void this.#commands.send({
        action,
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
      void this.#commands.send({
        action: "accept",
        itemId: item.id,
        commandId: crypto.randomUUID(),
        expectedRevision: this.inbox!.revision,
      });
      return;
    }
    if (action === "disagree" && pendingProposal) {
      this.#edit([], null, item.id);
      return;
    }
    if (!prompt.businessDay || action !== "edit") return;
    this.#retryQuestion = () => this.#prompt(promptId, action);
    const generation = this.#generation;
    const inbox = this.inbox;
    const date = fixMyHoursDayToRead(prompt) ?? prompt.businessDay;
    await this.#readDay(date);
    if (generation !== this.#generation || !this.day || this.day.date !== date) return;
    if (this.inbox?.revision !== inbox?.revision) return this.#prompt(promptId, action);
    const opening = fixMyHoursOpening(prompt, this.day);
    if (opening)
      this.#edit(
        opening.initialChanges,
        prompt.questionId,
        null,
        opening.missingKinds,
        opening.tillUse,
        opening.rotaShift,
      );
  }
  #save(event: CustomEvent<{ changes: AttendanceChange[]; reason: string }>) {
    event.stopPropagation();
    if (
      !this.editorOpen ||
      this.#blocked ||
      this.#stale ||
      (!this.day && !this.#editorItem) ||
      !this.active ||
      !this.isConnected
    )
      return;
    const shared = { commandId: crypto.randomUUID(), expectedRevision: this.#editorRevision };
    void this.#commands.send(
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
  async #retryRead() {
    const commands = this.#commands;
    if (commands.busy || !this.isConnected || !this.active) return;
    const generation = this.#generation;
    this.#retrying = true;
    await commands.hold(async () => {
      if (commands.pending) await commands.recover();
      else {
        await Promise.all([
          this.#refresh(true),
          this.dayDate && this.#readErrors.has("day") ? this.#readDay(this.dayDate) : undefined,
        ]);
        if (generation === this.#generation && !this.exportOptions) await this.#loadExportOptions();
      }
    });
    if (generation === this.#generation) {
      this.#retrying = false;
      this.#followAddress();
      this.#refuseAnswered();
    }
    if (generation === this.#generation && this.questionsOpen && this.#readErrors.has("day")) {
      this.dayReading = true;
      try {
        await this.#retryQuestion?.();
      } finally {
        if (generation === this.#generation && !this.dayDate) this.dayReading = false;
      }
    }
  }
  #questionStrip(prompts: AttendanceInbox["prompts"]) {
    const locale = currentLocale();
    const first = prompts[0];
    const automatic = prompts.length === 1 && first?.kind === "automatic-out" && first.businessDay;
    const date = automatic ? formatBusinessDate(automatic, locale) : "";
    return html`<wt-banner
      class="questions-strip"
      .actionLabel=${hoursText(locale, "attendance.questions")}
      action-variant="secondary"
      @wt-banner-action=${(event: Event) => {
        event.stopPropagation();
        this.#refusals.clear();
        this.questionsOpen = true;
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
      .dismissible=${!this.#commands.busy}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#commands.actionError = "";
        this.questionsOpen = false;
        const { question, leaving } = this.#followed;
        if (question !== null && !leaving && !this.editorOpen)
          void this.#questionEntry.close(question);
        this.#dropQuestionDay();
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
              .busy=${this.#commands.busy || this.dayReading || this.editorOpen}
              .blocked=${this.#commands.pending}
              .error=${this.editorOpen ? "" : this.#commands.actionError || (this.#commands.uncertain ? t("attendance.uncertain") : this.#commands.retry ? t("attendance.retry_response_message") : "")}
              .canRetry=${this.#commands.retry}
              .canRetryRead=${this.#commands.uncertain}
              .readError=${this.#commands.pending ? undefined : this.#failure()}
              .retryRead=${() => this.#retryRead()}
              @attendance-confirm=${(event: CustomEvent<{ questionId: string }>) => {
                event.stopPropagation();
                const prompt = this.inbox?.prompts.find(
                  (p) => p.questionId === event.detail.questionId,
                );
                if (prompt) void this.#prompt(prompt.id, "confirm");
              }}
              @attendance-not-working=${(event: CustomEvent<{ questionId: string }>) => {
                event.stopPropagation();
                const prompt = this.inbox?.prompts.find(
                  (p) => p.questionId === event.detail.questionId,
                );
                if (prompt) void this.#prompt(prompt.id, "not-working");
              }}
              .editHref=${this.#linked ? ownQuestionAddress : undefined}
              @attendance-edit=${(
                event: CustomEvent<{ prompt: AttendanceInbox["prompts"][number] }>,
              ) => {
                event.stopPropagation();
                this.#fixQuestion(event.detail.prompt);
              }}
              @attendance-decide=${(
                event: CustomEvent<{ itemId: string; action: "accept" | "disagree" }>,
              ) => {
                event.stopPropagation();
                const prompt = this.inbox?.prompts.find((p) => p.itemId === event.detail.itemId);
                if (prompt) void this.#prompt(prompt.id, event.detail.action);
              }}
              @retry-attendance-command=${(event: Event) => {
                event.stopPropagation();
                this.#commands.retryCommand();
              }}
            ></workforce-attendance-questions>`
          : nothing
      }
      <wt-button
        slot="footer"
        variant="secondary"
        .disabled=${this.#commands.busy}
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
    const failure = this.#failure();
    return html`<workforce-hours-day-dialog
      dashboard
      .locale=${currentLocale()}
      .open=${true}
      .date=${this.dayDate}
      .fixHref=${this.#linked ? ownDayAddress(this.dayDate, hoursTimesEditor) : undefined}
      .view=${this.day}
      .shifts=${this.shifts}
      .reading=${this.dayReading}
      .busy=${this.#commands.busy}
      .error=${failure?.message ?? ""}
      .readUnreachable=${failure?.unreachable ?? false}
      .retryRead=${() => this.#retryRead()}
      .blocked=${disabled}
      @fix-entry=${this.#fixDay}
      @attendance-day-close=${this.#closeDay}
    ></workforce-hours-day-dialog>`;
  }
  override render() {
    if (!this.active) return nothing;
    const disabled = this.#blocked || this.editorOpen;
    const receiptError = this.#commands.receiptReadError;
    const failure = this.#failure();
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
      <workforce-hours-view
        dashboard
        .locale=${currentLocale()}
        .view=${this.view}
        .shifts=${this.shifts}
        .dayHref=${this.#linked ? (date: string) => ownDayAddress(date) : undefined}
        .reading=${this.reading}
        .showPeriodPlaceholder=${this.#hoursRead.view !== "quiet"}
        .blocked=${disabled || !this.inbox}
        .selectionBlocked=${disabled || !this.inbox}
        @hours-select=${this.#select}
        @hours-day=${this.#openDay}
      >
        ${this.#refusals.render(this.addressRefusal || (this.questionsOpen || this.editorOpen ? null : this.#commands.actionError), t("action.close"), "refusal")}
        ${
          failure && !this.dayDate && !this.questionsOpen
            ? html`<div slot="read-error" data-read-error>
                ${firstReadNotice(failure.unreachable ? "unreachable" : { failed: failure.message }, readStateCopy(currentLocale()), () => this.#retryRead(), true, this.#commands.busy || this.reading)}
              </div>`
            : nothing
        }
        ${this.view && this.view.selection.kind !== "pay-period" ? html`<dashboard-hours-balance slot="balance" .pageFailed=${!!failure} .api=${this.#hours} month=${ownBalanceMonth(this.view)}></dashboard-hours-balance>` : nothing}
      </workforce-hours-view>
      ${this.reading && !this.view ? this.#hoursRead.render() : nothing}
      ${this.dayDate ? this.#dayDialog(disabled) : nothing} ${this.#questionDialog()}
      ${
        this.#commands.uncertain
          ? html`<p role="status">${t("attendance.uncertain")}</p>
              ${
                failure
                  ? nothing
                  : html`<wt-button
                      data-retry-read
                      variant="secondary"
                      .disabled=${this.#commands.busy}
                      @click=${() => void this.#retryRead()}
                      >${hoursText(currentLocale(), "attendance.retry_read")}</wt-button
                    >`
              }`
          : nothing
      }
      ${
        this.#commands.retry
          ? html`<p role="status">${t("attendance.retry_response_message")}</p>
              <wt-button
                data-retry-command
                variant="primary"
                .disabled=${this.#commands.busy}
                @click=${() => this.#commands.retryCommand()}
                >${t("attendance.retry_response")}</wt-button
              >`
          : nothing
      }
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
        .missingKinds=${this.editorMissing}
        .tillUse=${this.editorTillUse}
        .rotaShift=${this.editorRotaShift}
        .open=${this.editorOpen}
        .initialChanges=${this.editorChanges}
        .timeZone=${this.editorDay?.timeZone ?? "UTC"}
        .reasonOnly=${this.#editorItem !== null}
        .busy=${this.#commands.busy}
        .blocked=${this.#commands.pending || this.#stale}
        .recovery=${this.#commands.recovery}
        .retryRead=${() => this.#retryRead()}
        .receiptReadError=${receiptError ? dashboardReadError(receiptError.error, t("attendance.receipt_load_failed")) : undefined}
        .reasonRefusal=${this.#commands.reasonRefusal}
        .error=${this.#commands.actionError || (this.#stale ? t(workerDay ? "attendance.request_stale" : "attendance.stale") : "")}
        @correction-save=${this.#save}
        @correction-cancel=${() => {
          this.#commands.actionError = "";
          this.#closeEditor();
        }}
        @retry-attendance-command=${() => this.#commands.retryCommand()}
      ></workforce-attendance-correction-dialog>
    </div>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-my-hours-panel": MyHoursPanel;
  }
}
