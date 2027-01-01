import type {
  AttendanceCommandPayload,
  AttendancePrompt,
  OwnAttendanceCommand,
} from "@waitron/workforce/attendance-contract";
import { html, nothing, type LitElement } from "lit";
import type { TillClockState } from "../api/attendance-api.js";
import type {
  AttendanceChange,
  AttendanceDayView,
  HoursSelection,
  TillApi,
} from "../api/client.js";
import type { StaffMember } from "../api/device-session-api.js";
import type { TillLiveConnection } from "../api/live-connection.js";
import { NO_BOX_ANSWERING, type ServerRouter } from "../api/server-router.js";
import { codeMessage } from "../i18n/codes.js";
import { clockedOutNotice } from "../widgets/page-notices.js";
import { currentLocale, t } from "../i18n/t.js";
import { AttendanceController, type AttendanceSnapshot } from "../state/attendance.js";
import {
  breakPromptCanClose,
  ClockAccess,
  clockActionUnavailable,
  clockMessage,
  matchesClockIntent,
  readCheckTimes,
  type ClockIntent,
} from "../state/clock-sign-in.js";
import {
  ClockingController,
  IDLE_CLOCK,
  type ClockingSnapshot,
  type TillClockAction,
} from "../state/clocking.js";
import { signInClockAction, type SignInClockAction } from "@waitron/workforce/attendance-contract";
import { HoursController, type HoursSnapshot } from "../state/hours.js";
import { SignInTillUse } from "../state/sign-in-till-use.js";
import type { Drill } from "../state/till-app-types.js";
import "../widgets/attendance-correction-dialog.js";
import "../widgets/till-attendance-day-dialog.js";
import { attendanceConnectionRefusal } from "../widgets/server-connection-notice.js";
import { renderClockOutSheet } from "../widgets/till-clock-out-sheet.js";
import "@waitron/workforce/attendance-questions";
import {
  fixMyHoursDayToRead,
  fixMyHoursOpening,
  type FixMyHoursOpening,
} from "@waitron/workforce/attendance-correction-dialog";
import { questionDay, questionListeners } from "./own-time-questions.js";
import { renderClockInScreen } from "./till-clock-in-screen.js";
import "./till-hours-screen.js";
import "../widgets/till-hours-balance.js";

const settled = (reads: (Promise<void> | undefined)[]) => Promise.allSettled(reads).then(() => {});

interface AttendanceEditor {
  kind: "request" | "disagree";
  changes: AttendanceChange[];
  day?: AttendanceDayView;
  missingKinds?: AttendancePrompt["missingKinds"];
  tillUse?: FixMyHoursOpening["tillUse"];
  rotaShift?: FixMyHoursOpening["rotaShift"];
  questionId: string | null;
  itemId: string | null;
  timeZone: string;
  revision: string;
}

interface TillOwnTimeCallbacks {
  api(): TillApi;
  operatorSession(): number;
  signIn(): number;
  operatorPersonId(): string;
  operatorName(): string;
  live(): TillLiveConnection | undefined;
  drill(): Drill | undefined;
  hoursAllowed(): boolean;
  router(): ServerRouter | undefined;
  staff(): StaffMember[];
  clockPage(): SignInClockAction | false;
  setClockPage(page: SignInClockAction | false): void;
  setAttendancePage(page: boolean): void;
  logout(): Promise<void>;
  openHours(): void;
  popDrill(): void;
  closeDrill(): void;
  requestLeave(proceed: () => void | Promise<void>): void;
  loadFloorAfterClockPrompt(): Promise<boolean> | undefined;
}

export class TillOwnTime {
  #clocking?: ClockingController;
  #attendance?: AttendanceController;
  #hours?: HoursController;
  #hoursSnapshot: HoursSnapshot | null = null;
  #attendancePersonId = "";
  #attendanceNeedsInitialRead = false;
  #attendanceGate: { tipDepartment: string | null | undefined } | null = null;
  #attendanceGateVersion = 0;
  #attendanceSettling = false;
  #answeringLater = false;
  #attendanceRefreshClock = false;
  #lastAttendanceResultId: string | null = null;
  #attendancePanelVersion = 0;
  /** A Fix my hours day read that failed; Retry read replays it while the worker stays put. */
  #failedFixDayRead: { promptId: string; version: number } | null = null;
  #attendanceDayOpen = false;
  #attendanceDayDate = "";
  #attendanceEditor: AttendanceEditor | null = null;
  #attendanceSnapshot: AttendanceSnapshot | null = null;
  #openQuestionDay = false;
  #questionListeners = questionListeners({
    send: (answer) => void this.#sendAttendance(answer),
    edit: (promptId, disagree) => void this.#editAttendancePrompt(promptId, disagree),
    prompts: () => this.attendanceSnapshot?.inbox?.prompts ?? [],
  });
  #clockNeedsInitialRead = false;
  #clockAccess = new ClockAccess();
  #clockedOut = false;
  #clockSnapshot = IDLE_CLOCK;
  #clockOutOpen = false;
  #clockIntent?: ClockIntent;
  readonly signInTillUse = new SignInTillUse(() => this.callbacks.api());

  constructor(
    private readonly host: LitElement,
    private readonly callbacks: TillOwnTimeCallbacks,
  ) {}

  get clockAccessLost(): boolean {
    return this.#clockAccess.lost;
  }

  clearClockAccessLost(): void {
    this.#clockAccess = new ClockAccess();
  }

  clearClockedOut(): void {
    this.clockedOut = false;
  }

  get clockState(): TillClockState | null {
    return this.clockSnapshot.state;
  }

  get clockAvailable(): boolean {
    return this.#clocking !== undefined && !this.#clockAccess.lost;
  }

  get canClockOut(): boolean {
    return this.clockAvailable && this.clockState !== null && this.clockState.state !== "out";
  }

  async changeDepartment(id: string | null) {
    if (!this.clockState) await this.refreshClock();
    if (this.clockActionBusy) return "server.none_answering";
    if (await this.#clocking?.act("department", id)) return;
    const offline = !this.clockState || this.clockSnapshot.refusal?.code === NO_BOX_ANSWERING;
    this.#clocking?.forgetFailedWrite();
    return offline ? "server.none_answering" : "first_read.failed";
  }

  get clockActionBusy(): boolean {
    return clockActionUnavailable(this.clockSnapshot, this.attendanceSnapshot);
  }

  refreshCheckTimes(): void {
    const snapshot = this.attendanceSnapshot;
    if (
      !this.clockAvailable ||
      this.#attendanceGate !== null ||
      snapshot === null ||
      snapshot.busy ||
      snapshot.reading ||
      snapshot.uncertainCommandId != null ||
      snapshot.retryCommand != null
    )
      return;
    void this.#attendance?.refresh();
  }

  get checkTimesCount(): number {
    return this.attendanceSnapshot?.inbox?.prompts.length ?? 0;
  }

  get hoursBusy(): boolean {
    return this.clockSnapshot.busy || this.attendanceSnapshot?.busy === true;
  }

  get clockBusy(): boolean {
    return this.hoursBusy || this.attendanceSnapshot?.uncertainCommandId != null;
  }

  get clockReadUnreachable(): boolean {
    return this.clockSnapshot.error === "read" && this.clockSnapshot.readUnreachable === true;
  }

  async refreshClock(): Promise<void> {
    await this.#clocking?.refresh();
  }

  private get hoursSnapshot() {
    return this.#hoursSnapshot;
  }

  private set hoursSnapshot(value: HoursSnapshot | null) {
    if (Object.is(this.#hoursSnapshot, value)) return;
    this.#hoursSnapshot = value;
    this.host.requestUpdate();
  }

  private get attendanceDayOpen() {
    return this.#attendanceDayOpen;
  }

  private set attendanceDayOpen(value: boolean) {
    if (Object.is(this.#attendanceDayOpen, value)) return;
    this.#attendanceDayOpen = value;
    this.host.requestUpdate();
  }

  private get attendanceDayDate() {
    return this.#attendanceDayDate;
  }

  private set attendanceDayDate(value: string) {
    if (Object.is(this.#attendanceDayDate, value)) return;
    this.#attendanceDayDate = value;
    this.host.requestUpdate();
  }

  private get attendanceEditor() {
    return this.#attendanceEditor;
  }

  private set attendanceEditor(value: AttendanceEditor | null) {
    if (Object.is(this.#attendanceEditor, value)) return;
    this.#attendanceEditor = value;
    this.host.requestUpdate();
  }

  private get attendanceSnapshot() {
    return this.#attendanceSnapshot;
  }

  private set attendanceSnapshot(value: AttendanceSnapshot | null) {
    if (Object.is(this.#attendanceSnapshot, value)) return;
    this.#attendanceSnapshot = value;
    this.host.requestUpdate();
  }

  private get clockedOut() {
    return this.#clockedOut;
  }

  private set clockedOut(value: boolean) {
    if (Object.is(this.#clockedOut, value)) return;
    this.#clockedOut = value;
    this.host.requestUpdate();
  }

  private get clockSnapshot() {
    return this.#clockSnapshot;
  }

  private set clockSnapshot(value: ClockingSnapshot) {
    if (Object.is(this.#clockSnapshot, value)) return;
    this.#clockSnapshot = value;
    this.host.requestUpdate();
  }

  private get clockOutOpen() {
    return this.#clockOutOpen;
  }

  private set clockOutOpen(value: boolean) {
    if (Object.is(this.#clockOutOpen, value)) return;
    this.#clockOutOpen = value;
    this.host.requestUpdate();
  }

  stopClocking(): void {
    this.#stopAttendance();
    const controller = this.#clocking;
    this.#clocking = undefined;
    this.#clockIntent = undefined;
    this.#clockNeedsInitialRead = false;
    this.signInTillUse.drop();
    this.callbacks.setClockPage(false);
    this.clockOutOpen = false;
    controller?.stop();
    this.clockSnapshot = IDLE_CLOCK;
  }

  startClocking(
    personId: string,
    signIn: number,
    session: number,
    prompt: boolean,
    tillUseDeferred?: boolean,
  ): void {
    const api = this.callbacks.api();
    this.#clockNeedsInitialRead = prompt;
    this.signInTillUse.begin(tillUseDeferred);
    this.callbacks.setClockPage(prompt ? "in" : false);
    const current = () =>
      this.host.isConnected &&
      api === this.callbacks.api() &&
      signIn === this.callbacks.signIn() &&
      session === this.callbacks.operatorSession() &&
      controller === this.#clocking;
    const controller = new ClockingController(
      api,
      (snapshot) => {
        if (!current()) return;
        this.clockSnapshot = snapshot;
        if (snapshot.state?.state === "out") this.clockOutOpen = false;
        const code = snapshot.refusal?.code;
        if (code === "session.required" || code === "session.not_open") {
          void this.callbacks.logout();
          return;
        }
        if (
          code === "device.forbidden_action" ||
          code === "attendance.not_permitted" ||
          code === "device.unauthorized"
        ) {
          this.signInTillUse.release();
          this.#stopAttendance();
          this.#clockAccess.lost = true;
          this.#clocking = undefined;
          this.#clockIntent = undefined;
          this.#clockNeedsInitialRead = false;
          this.callbacks.setClockPage(false);
          controller.stop();
          return;
        }
        if (this.#attendanceNeedsInitialRead && !snapshot.reading && snapshot.state !== null) {
          this.#attendanceNeedsInitialRead = false;
          void this.#attendance?.start(this.#attendancePersonId);
        }
        if (this.#clockNeedsInitialRead && !snapshot.reading && snapshot.state !== null) {
          this.#clockNeedsInitialRead = false;
          this.callbacks.setClockPage(signInClockAction(snapshot.state));
          if (!this.callbacks.clockPage()) void this.#resumeAfterClockPrompt();
        } else if (breakPromptCanClose(this.callbacks.clockPage(), snapshot)) {
          void this.#resumeAfterClockPrompt();
        }
        this.signInTillUse.follow(this.callbacks.clockPage(), snapshot);
        if (
          this.callbacks.drill()?.kind === "hours" &&
          !snapshot.reading &&
          snapshot.state !== null
        )
          void this.startHours();
      },
      (action, state) => {
        if (current()) this.#settleClockAction(action, state);
      },
      this.callbacks.live(),
    );
    this.#clocking = controller;
    void controller.start(personId);
  }

  #stopAttendance(): void {
    this.stopHours();
    const controller = this.#attendance;
    this.#attendance = undefined;
    this.#attendanceNeedsInitialRead = false;
    this.#attendanceGate = null;
    ++this.#attendanceGateVersion;
    this.#attendanceSettling = false;
    this.#attendanceRefreshClock = false;
    this.#lastAttendanceResultId = null;
    this.#openQuestionDay = false;
    this.callbacks.setAttendancePage(false);
    this.attendanceSnapshot = null;
    ++this.#attendancePanelVersion;
    this.attendanceDayOpen = false;
    this.attendanceEditor = null;
    controller?.stop();
  }

  startAttendance(personId: string, signIn: number, session: number): void {
    this.#attendancePersonId = personId;
    this.#attendanceNeedsInitialRead = true;
    this.#attendanceGate = null;
    this.callbacks.setAttendancePage(false);
    const api = this.callbacks.api();
    const current = () =>
      this.host.isConnected &&
      api === this.callbacks.api() &&
      signIn === this.callbacks.signIn() &&
      session === this.callbacks.operatorSession() &&
      controller === this.#attendance;
    const controller = new AttendanceController(api, (snapshot) => {
      if (!current()) return;
      this.attendanceSnapshot = snapshot;
      const refusal = snapshot.actionError ?? snapshot.readError;
      if (refusal?.code === "session.required" || refusal?.code === "session.not_open") {
        void this.callbacks.logout();
        return;
      }
      if (snapshot.result !== null && snapshot.result.commandId !== this.#lastAttendanceResultId) {
        void this.#hours?.refresh();
        this.#lastAttendanceResultId = snapshot.result.commandId;
        this.#attendanceRefreshClock = true;
        void this.#closeAttendanceEditor();
        queueMicrotask(async () => {
          if (!current()) return;
          await controller.refresh();
          if (current() && this.attendanceDayOpen) await controller.readDay(this.attendanceDayDate);
        });
        return;
      }
      const date = this.#openQuestionDay ? questionDay(snapshot) : undefined;
      if (date !== undefined) {
        this.#openQuestionDay = false;
        queueMicrotask(() => {
          if (date && current() && this.callbacks.drill()?.kind === "hours")
            void this.#openAttendanceDay({ date }, false);
        });
      }
      if (
        this.#attendanceGate !== null &&
        !snapshot.reading &&
        !snapshot.busy &&
        snapshot.uncertainCommandId === null &&
        snapshot.inbox !== null &&
        snapshot.inbox.prompts.length === 0
      )
        void this.#settleAttendanceGate();
    });
    this.#attendance = controller;
  }

  stopHours(): void {
    const controller = this.#hours;
    this.#hours = undefined;
    this.hoursSnapshot = null;
    controller?.stop();
  }

  startHours(): Promise<void> {
    if (this.#hours || this.callbacks.drill()?.kind !== "hours" || !this.callbacks.hoursAllowed())
      return Promise.resolve();
    const api = this.callbacks.api(),
      session = this.callbacks.operatorSession(),
      signIn = this.callbacks.signIn();
    const clocking = this.#clocking;
    const current = () =>
      this.host.isConnected &&
      api === this.callbacks.api() &&
      session === this.callbacks.operatorSession() &&
      signIn === this.callbacks.signIn() &&
      controller === this.#hours &&
      clocking === this.#clocking &&
      this.callbacks.drill()?.kind === "hours";
    const controller = new HoursController(api, (snapshot) => {
      if (!current()) return;
      this.hoursSnapshot = snapshot;
      const code = snapshot.readError?.code;
      if (code === "session.required" || code === "session.not_open") {
        void this.callbacks.logout();
        return;
      }
      if (
        code === "device.forbidden_action" ||
        code === "device.unauthorized" ||
        code === "attendance.not_permitted"
      ) {
        this.#clockAccess.lost = true;
        this.#stopAttendance();
        this.#clocking = undefined;
        clocking?.stop();
        this.clockSnapshot = { ...this.clockSnapshot, refusal: { code } };
        this.callbacks.popDrill();
      }
    });
    this.#hours = controller;
    return settled([
      controller.start(this.callbacks.operatorPersonId(), { kind: "week" }),
      this.#attendance?.refresh(),
    ]);
  }

  openHours(): void {
    if (!this.callbacks.hoursAllowed()) return;
    this.callbacks.openHours();
    this.#openQuestionDay = this.#attendance !== undefined;
    if (this.#hours) {
      void this.#hours.refresh();
      void this.#attendance?.refresh();
    } else void this.startHours();
  }

  attendanceMessage(inQuestions = false): string {
    const snapshot = this.attendanceSnapshot;
    if (snapshot?.uncertainCommandId) return t("attendance.uncertain");
    if (snapshot?.retryCommand) return t("attendance.retry_response_message");
    const error = snapshot?.actionError ?? snapshot?.readError ?? snapshot?.dayError;
    if (inQuestions && (error ?? this.clockSnapshot.refusal)?.code === NO_BOX_ANSWERING)
      return attendanceConnectionRefusal(this.callbacks.router(), snapshot?.actionError != null);
    return error ? codeMessage(error.code) : clockMessage(this.clockSnapshot);
  }
  #onRetryAttendanceCommand = (event: Event) => {
    event.stopPropagation();
    void this.#retryAttendanceCommand();
  };
  #retryHours(): Promise<void> {
    if (!this.#hours) return this.startHours();
    return settled([this.#hours.refresh(), this.#attendance?.refresh()]);
  }
  async #retryAttendance(): Promise<void> {
    await this.#attendance?.retryRead();
    const snapshot = this.attendanceSnapshot;
    if (!snapshot?.inbox || snapshot.uncertainCommandId) return;
    if (this.attendanceDayOpen) await this.#attendance?.readDay(this.attendanceDayDate);
    else if (
      this.#failedFixDayRead?.version === this.#attendancePanelVersion &&
      !snapshot.readError
    ) {
      const { promptId } = this.#failedFixDayRead;
      this.#failedFixDayRead = null;
      await this.#editAttendancePrompt(promptId);
    }
  }

  async #sendAttendance(
    payload: AttendanceCommandPayload & { action: OwnAttendanceCommand["action"] },
    revision?: string,
  ): Promise<void> {
    const snapshot = this.attendanceSnapshot;
    if (!this.#attendance || !snapshot?.inbox || snapshot.busy || snapshot.uncertainCommandId)
      return;
    this.#failedFixDayRead = null;
    await this.#attendance.act({
      ...payload,
      commandId: crypto.randomUUID(),
      expectedRevision: revision ?? snapshot.inbox.revision,
    });
  }

  async #retryAttendanceCommand(): Promise<void> {
    const command = this.attendanceSnapshot?.retryCommand;
    if (!command || this.attendanceSnapshot?.busy) return;
    await this.#attendance?.act(command);
  }

  async #openAttendanceDay(scope: { date: string }, readInbox = true): Promise<void> {
    const controller = this.#attendance;
    if (!controller || this.attendanceSnapshot?.busy) return;
    const version = ++this.#attendancePanelVersion;
    this.attendanceDayDate = scope.date;
    this.attendanceDayOpen = true;
    if (readInbox) await controller.refresh();
    if (
      version !== this.#attendancePanelVersion ||
      controller !== this.#attendance ||
      !this.host.isConnected
    )
      return;
    if (!this.attendanceSnapshot?.inbox) return;
    await controller.readDay(this.attendanceDayDate);
  }

  async #closeAttendanceEditor(): Promise<void> {
    const editor = this.attendanceEditor;
    // A day window still drawn busy refuses the focus the closing window hands back.
    await this.host.updateComplete;
    await this.host.renderRoot.querySelector("till-attendance-day-dialog")?.updateComplete;
    if (this.attendanceEditor !== editor) return;
    await this.host.renderRoot.querySelector("till-attendance-correction-dialog")?.closeWindow();
    if (this.attendanceEditor === editor) this.attendanceEditor = null;
  }

  #closeAttendanceDay(): void {
    ++this.#attendancePanelVersion;
    this.attendanceDayOpen = false;
    this.attendanceEditor = null;
  }

  async #editAttendancePrompt(promptId: string, disagree = false): Promise<void> {
    const inbox = this.attendanceSnapshot?.inbox;
    const prompt = inbox?.prompts.find((candidate) => candidate.id === promptId);
    if (
      !prompt ||
      !inbox ||
      this.attendanceSnapshot?.busy ||
      this.attendanceSnapshot?.uncertainCommandId
    )
      return;
    let day: AttendanceDayView | null = null;
    const date = disagree ? null : fixMyHoursDayToRead(prompt);
    if (date !== null) {
      const version = ++this.#attendancePanelVersion;
      day = (await this.#attendance?.readDay(date)) ?? null;
      if (version !== this.#attendancePanelVersion) return;
      if (!day) {
        if (this.attendanceSnapshot?.dayError) this.#failedFixDayRead = { promptId, version };
        return;
      }
    }
    const opening: FixMyHoursOpening | null = disagree
      ? { missingKinds: [], initialChanges: [] }
      : fixMyHoursOpening(prompt, day);
    if (!opening) return;
    ++this.#attendancePanelVersion;
    this.attendanceEditor = {
      kind: disagree ? "disagree" : "request",
      changes: opening.initialChanges,
      day: opening.day,
      missingKinds: opening.missingKinds,
      tillUse: opening.tillUse,
      rotaShift: opening.rotaShift,
      questionId: prompt.questionId,
      itemId: prompt.itemId,
      timeZone: prompt.timeZone,
      revision: inbox.revision,
    };
  }

  #fixAttendanceEntry(event: Event): void {
    event.stopPropagation();
    const day = this.attendanceSnapshot?.day;
    if (
      !day ||
      !this.attendanceDayOpen ||
      this.attendanceSnapshot?.busy ||
      this.attendanceSnapshot?.uncertainCommandId ||
      day.date !== this.attendanceDayDate
    )
      return;
    ++this.#attendancePanelVersion;
    this.attendanceEditor = {
      kind: "request",
      changes: [],
      day,
      questionId: null,
      itemId: null,
      timeZone: day.timeZone,
      revision: day.revision,
    };
  }

  #saveAttendanceCorrection(
    event: CustomEvent<{ changes: AttendanceChange[]; reason: string; date?: string }>,
  ): void {
    event.stopPropagation();
    const editor = this.attendanceEditor;
    if (!editor) return;
    const payload: AttendanceCommandPayload =
      editor.kind === "disagree"
        ? { action: "disagree", itemId: editor.itemId!, reason: event.detail.reason }
        : {
            action: "request",
            questionId: editor.questionId,
            ...event.detail,
          };
    void this.#sendAttendance(payload, editor.revision);
  }

  renderAttendanceEditors() {
    const snapshot = this.attendanceSnapshot;
    const blocked = snapshot?.uncertainCommandId != null || snapshot?.retryCommand != null;
    const recovery = snapshot?.uncertainCommandId
      ? "uncertain"
      : snapshot?.retryCommand
        ? "retry"
        : null;
    return html`
      ${
        this.attendanceDayOpen
          ? html`<till-attendance-day-dialog
              .locale=${currentLocale()}
              .open=${true}
              .view=${snapshot?.day ?? null}
              .date=${this.attendanceDayDate}
              .shifts=${this.hoursSnapshot?.shifts}
              .staff=${this.callbacks.staff()}
              .reading=${snapshot?.dayReading || snapshot?.reading}
              .busy=${snapshot?.busy ?? false}
              .blocked=${blocked}
              .canRetry=${snapshot?.retryCommand != null}
              .error=${this.attendanceMessage()}
              .actionFailure=${this.#attendanceActionFailed()}
              .readUnreachable=${this.#attendanceReadUnreachable()}
              .prompts=${snapshot?.inbox?.prompts ?? []}
              .inboxItems=${snapshot?.inbox?.items ?? []}
              @attendance-edit=${this.#questionListeners.edit}
              @attendance-confirm=${this.#questionListeners.confirm}
              @attendance-not-working=${this.#questionListeners.notWorking}
              @attendance-decide=${this.#questionListeners.decide}
              .retryRead=${() => this.#retryAttendance()}
              @retry-attendance-command=${this.#onRetryAttendanceCommand}
              @fix-entry=${(event: Event) => this.#fixAttendanceEntry(event)}
              @attendance-day-close=${(event: Event) => {
                event.stopPropagation();
                this.#closeAttendanceDay();
              }}
            ></till-attendance-day-dialog>`
          : nothing
      }
      ${
        this.attendanceEditor
          ? html`<till-attendance-correction-dialog
              .open=${true}
              .initialChanges=${this.attendanceEditor.changes}
              .workerDay=${this.attendanceEditor.day}
              .missingKinds=${this.attendanceEditor.missingKinds ?? []}
              .tillUse=${this.attendanceEditor.tillUse}
              .rotaShift=${this.attendanceEditor.rotaShift}
              .timeZone=${this.attendanceEditor.timeZone}
              .reasonOnly=${this.attendanceEditor.kind === "disagree"}
              .busy=${snapshot?.busy ?? false}
              .blocked=${blocked}
              .recovery=${recovery}
              .error=${this.attendanceMessage()}
              .reasonRefusal=${snapshot?.actionError?.params?.field === "reason" ? t("attendance.check_reason") : ""}
              .retryRead=${() => this.#retryAttendance()}
              @retry-attendance-command=${this.#onRetryAttendanceCommand}
              @correction-save=${(event: CustomEvent<{ changes: AttendanceChange[]; reason: string }>) => this.#saveAttendanceCorrection(event)}
              @correction-cancel=${(event: Event) => {
                event.stopPropagation();
                ++this.#attendancePanelVersion;
                this.attendanceEditor = null;
              }}
            ></till-attendance-correction-dialog>`
          : nothing
      }
    `;
  }

  async #settleAttendanceGate(): Promise<void> {
    if (this.#attendanceSettling || this.#attendanceGate === null) return;
    this.#attendanceSettling = true;
    const version = this.#attendanceGateVersion;
    const controller = this.#attendance;
    try {
      if (this.#attendanceRefreshClock) {
        this.#clocking?.forgetFailedWrite();
        await this.#clocking?.refreshAfterSave();
      }
      if (
        version !== this.#attendanceGateVersion ||
        controller !== this.#attendance ||
        !this.host.isConnected
      )
        return;
      const state = this.clockSnapshot.state;
      if (
        state === null ||
        this.clockSnapshot.error !== null ||
        this.clockSnapshot.refusal !== null
      )
        return;
      const { tipDepartment } = this.#attendanceGate;
      this.#attendanceGate = null;
      if (!this.#answeringLater) this.callbacks.setAttendancePage(false);
      this.#attendanceRefreshClock = false;
      this.#clockNeedsInitialRead = false;
      try {
        if (state.state === "out") await this.#performClockAction("in", tipDepartment);
        else await this.#resumeAfterClockPrompt();
      } finally {
        this.callbacks.setAttendancePage(false);
      }
    } finally {
      if (version === this.#attendanceGateVersion) this.#attendanceSettling = false;
    }
  }

  async #cancelAttendance(): Promise<void> {
    if (this.attendanceSnapshot?.busy || this.#attendanceSettling) return;
    ++this.#attendancePanelVersion;
    let failed = false;
    if (
      this.#attendanceGate !== null &&
      !clockActionUnavailable(this.clockSnapshot, this.attendanceSnapshot)
    ) {
      this.#answeringLater = true;
      this.host.requestUpdate();
      try {
        await this.#settleAttendanceGate();
      } finally {
        this.#answeringLater = false;
        this.host.requestUpdate();
      }
      if (this.#attendanceGate === null) return;
      failed = true;
    }
    this.#attendanceGate = null;
    ++this.#attendanceGateVersion;
    this.#attendanceSettling = false;
    this.callbacks.setAttendancePage(false);
    // A clock-in that could not be made leaves its message where Clock in was pressed.
    if (!failed || !this.callbacks.clockPage()) await this.#resumeAfterClockPrompt();
  }

  async onClockAction(
    event: CustomEvent<{ action: TillClockAction; tipDepartment?: string | null }>,
  ): Promise<void> {
    if (!this.#clocking || this.clockActionBusy) return;
    const { action, tipDepartment } = event.detail;
    if (
      action === "in" &&
      this.clockSnapshot.state?.tipDepartments &&
      tipDepartment === undefined
    ) {
      this.callbacks.setClockPage("in");
      return;
    }
    if (action === "out") {
      const state = this.clockSnapshot.state;
      this.clockOutOpen = state !== null && state.state !== "out";
      return;
    }
    if (action === "in" && this.#attendance !== undefined) {
      const read = this.callbacks.clockPage() ? readCheckTimes(this.attendanceSnapshot) : null;
      if (read !== 0) {
        this.#attendanceGate = { tipDepartment };
        this.#attendanceGateVersion++;
        this.#attendanceRefreshClock = true;
        this.callbacks.setAttendancePage(true);
        if (read === null) await this.#attendance.refresh();
        return;
      }
    }
    await this.#performClockAction(action, tipDepartment);
  }

  async #performClockAction(action: TillClockAction, tipDepartment?: string | null): Promise<void> {
    const controller = this.#clocking;
    if (
      controller === undefined ||
      clockActionUnavailable(this.clockSnapshot, this.attendanceSnapshot)
    )
      return;
    if (action === "in") this.signInTillUse.clockingIn();
    this.#clockIntent = {
      action,
      signIn: this.callbacks.signIn(),
      session: this.callbacks.operatorSession(),
      api: this.callbacks.api(),
      continueFromPage: this.callbacks.clockPage() !== false,
    };
    await controller.act(action, tipDepartment);
  }

  #settleClockAction(action: TillClockAction, state: TillClockState | null): void {
    if (action === "in") this.signInTillUse.clockInSettled(state !== null);
    const intent = this.#clockIntent;
    if (
      !matchesClockIntent(
        intent,
        action,
        this.callbacks.signIn(),
        this.callbacks.operatorSession(),
        this.callbacks.api(),
      )
    )
      return;
    this.#clockIntent = undefined;
    if (state === null) return;
    if (action === "in" && intent.continueFromPage) void this.#resumeAfterClockPrompt();
    if (action === "out") {
      this.clockedOut = true;
      void this.callbacks.logout();
    }
  }

  async #resumeAfterClockPrompt(): Promise<void> {
    this.#clockNeedsInitialRead = false;
    this.callbacks.setClockPage(false);
    this.callbacks.setAttendancePage(false);
    const loading = this.callbacks.loadFloorAfterClockPrompt();
    if (loading) await loading;
  }

  async cancelClockIn(skip = false): Promise<void> {
    if (this.clockSnapshot.busy) return;
    if (skip) this.signInTillUse.drop();
    else if (this.callbacks.clockPage() === "in") this.signInTillUse.notNow();
    this.#clockIntent = undefined;
    await this.#resumeAfterClockPrompt();
  }

  renderClockIn(page: SignInClockAction) {
    return renderClockInScreen(
      this.callbacks.signIn(),
      this.callbacks.api(),
      this.callbacks.operatorName(),
      page,
      this.clockSnapshot,
      this.signInTillUse.skippable,
      this,
    );
  }

  renderQuestions(attendanceMessage: string) {
    const readFailure = attendanceMessage && !this.#attendanceActionFailed();
    return html`<workforce-attendance-questions
      .locale=${currentLocale()}
      .canRetryRead=${Boolean(attendanceMessage)}
      .inbox=${this.attendanceSnapshot?.inbox ?? null}
      .busy=${this.attendanceSnapshot?.busy ?? false}
      .blocked=${this.attendanceSnapshot?.uncertainCommandId != null || this.attendanceSnapshot?.retryCommand != null}
      .canRetry=${this.attendanceSnapshot?.retryCommand != null}
      @retry-attendance-command=${this.#onRetryAttendanceCommand}
      .reading=${this.attendanceSnapshot?.reading || this.clockSnapshot.reading}
      .leaving=${this.#answeringLater}
      .error=${readFailure ? "" : attendanceMessage}
      .readError=${readFailure ? { message: attendanceMessage, unreachable: this.attendanceSnapshot?.readError?.unreachable || attendanceMessage === t("server.none_answering") } : undefined}
      @attendance-edit=${this.#questionListeners.edit}
      @attendance-confirm=${this.#questionListeners.confirm}
      @attendance-not-working=${this.#questionListeners.notWorking}
      @attendance-decide=${this.#questionListeners.decide}
      @cancel-attendance=${(event: Event) => {
        event.stopPropagation();
        void this.#cancelAttendance();
      }}
      .retryRead=${() => this.#retryAttendance()}
    ></workforce-attendance-questions>`;
  }

  renderHours(backLabel: string, visitLocale?: string) {
    const attendanceMessage = this.attendanceMessage();
    const hoursError = this.hoursSnapshot?.readError;
    return html`<till-hours-screen
      .visitLocale=${visitLocale}
      slot="drill"
      .view=${this.hoursSnapshot?.view ?? null}
      .shifts=${this.hoursSnapshot?.shifts}
      .firstRead=${this.hoursSnapshot?.firstRead ?? "quiet"}
      .backLabel=${backLabel}
      .reading=${this.hoursSnapshot?.reading || this.attendanceSnapshot?.reading || false}
      .blocked=${this.attendanceSnapshot?.busy === true || this.attendanceSnapshot?.uncertainCommandId != null || this.attendanceSnapshot?.retryCommand != null || !this.attendanceSnapshot?.inbox || this.attendanceSnapshot?.readError != null}
      .canRetry=${this.attendanceSnapshot?.retryCommand != null && !this.attendanceSnapshot?.busy}
      .error=${attendanceMessage || (hoursError ? codeMessage(hoursError.code) : "")}
      .actionFailure=${this.#attendanceActionFailed()}
      .readUnreachable=${attendanceMessage ? this.#attendanceReadUnreachable() : hoursError?.code === NO_BOX_ANSWERING}
      @hours-select=${(event: CustomEvent<{ selection: HoursSelection }>) => {
        event.stopPropagation();
        if (this.attendanceSnapshot?.inbox) void this.#hours?.select(event.detail.selection);
      }}
      .retryRead=${() => this.#retryHours()}
      @hours-day=${(event: CustomEvent<{ date: string }>) => {
        event.stopPropagation();
        this.callbacks.requestLeave(() => this.#openAttendanceDay(event.detail));
      }}
      @hours-retry-response=${(event: Event) => {
        event.stopPropagation();
        void this.#retryAttendanceCommand();
      }}
      @back=${(event: Event) => {
        event.stopPropagation();
        this.callbacks.requestLeave(() => this.callbacks.closeDrill());
      }}
      >${this.hoursSnapshot?.view && !hoursError ? html`<till-hours-balance slot="balance" .setOpen=${(open: boolean) => this.#hours?.setTotalsOpen(open)} .view=${this.hoursSnapshot.view} .locale=${visitLocale ?? currentLocale()}></till-hours-balance>` : nothing}</till-hours-screen
    >`;
  }

  #attendanceActionFailed(): boolean {
    const snapshot = this.attendanceSnapshot;
    return (
      snapshot?.uncertainCommandId != null ||
      snapshot?.retryCommand != null ||
      snapshot?.actionError != null ||
      (snapshot?.readError == null &&
        snapshot?.dayError == null &&
        (this.clockSnapshot.error === "write" || this.clockSnapshot.error === "uncertain"))
    );
  }

  #attendanceReadUnreachable(): boolean {
    const error = this.attendanceSnapshot?.readError ?? this.attendanceSnapshot?.dayError;
    return error ? error.code === NO_BOX_ANSWERING : this.clockReadUnreachable;
  }

  renderClockOut() {
    return renderClockOutSheet(
      this.callbacks.api(),
      this.clockOutOpen && this.#clocking ? this.clockSnapshot.state : null,
      (confirmed) => {
        if (!this.clockOutOpen) return;
        this.clockOutOpen = false;
        if (confirmed && this.clockSnapshot.state?.state !== "out")
          void this.#performClockAction("out");
      },
    );
  }
  accessRefusal = () => this.#clockAccess.refusal(this.clockSnapshot, this.host);
  renderStatus() {
    return this.clockedOut
      ? clockedOutNotice(`${t("clock.recorded_out")} · ${t("clock.logout_failed")}`)
      : nothing;
  }
}
