import { pageToast, pageToastStyles, syncPageToast } from "../widgets/page-toast.js";
import { ApprovalDecline, declineTime } from "./approval-decline.js";
import { ApprovalCards } from "./approval-cards.js";
import {
  dashboardReadError,
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { approvalMessageDate } from "../hours-format.js";
import { formatBusinessDate, isCalendarDate, subscribeLocalDay } from "@waitron/shared";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  panelReadFailure,
  QueryController,
  type DashboardRequest,
  type LiveData,
} from "@waitron/dashboard-kit";
import type {
  AttendanceDayView,
  AttendanceLookups,
  AttendanceManagerQueue,
  CorrectionItem,
  FinishedAttendanceDay,
} from "@waitron/dashboard-modules";
import {
  baseStyles,
  ChangeObserver,
  DialogEntryHistory,
  ListRefusalActions,
  pageTitleStyles,
  UrlStateController,
} from "@waitron/ui";
import { AttendanceApi } from "../api/attendance.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { ManagerDayEditor } from "../state/manager-day-editor.js";
import {
  dayAddressRefusal,
  dayAddressRequest,
  dayReadRefusal,
  ownDayRefusal,
} from "../state/manager-day-address.js";
import {
  clearedDayAddress,
  dashboardPath,
  dayAddressFields,
  hoursDayAddress,
} from "../navigation.js";
import "@waitron/dashboard-modules/hours-ui";
import {
  canSettle,
  currentItem,
  finishedDayCurrent,
  approvalTargets,
  reviewDay,
  reviewManager,
  reviewView,
  firstName,
  hoursText,
  onApprovalEvents,
  personName,
  settleCommand,
  requestedTimes,
  workerDate,
  type ApprovalDecision,
} from "@waitron/dashboard-modules/hours-ui";

type DayAddress = { personId: string | null; date: string | null; requestId: string | null };

@customElement("dashboard-hours-approval-screen")
export class HoursApprovalScreen extends LitElement {
  #retrySettlement?: () => Promise<void>;
  readonly #decline = new ApprovalDecline(this);
  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
    new LocaleChangeController(this);
    onApprovalEvents(this, {
      retryRead: () => void this.#retryEditor(),
      retryCommand: () =>
        this.#retrySettlement ? void this.#retrySettlement() : this.#commands.retryCommand(),
      settle: (item, action) => {
        if (this.#blocked || !this.lookups) return;
        const send = (reason?: string) =>
          this.#decide("hours-" + item.id, action, () => this.#settle(item, action, reason));
        if (action !== "decline") return void send();
        const name = personName(item.personId, this.lookups.people);
        this.#decline.ask(
          "hours-" + item.id,
          fill("approvals.decline_request", { name }),
          declineTime(formatBusinessDate(workerDate(item), currentLocale()), requestedTimes(item)),
          fill("approvals.reason", { name: firstName(name) }),
          send,
        );
      },
      edit: ({ personId, date, item }) =>
        void this.#edit(personId, date, item ? "request" : "finished", item),
      approveDays: (days) =>
        void this.#decide("day-" + days.at(-1)!.personId + "-" + days.at(-1)!.date, "all", () =>
          this.#approveDays(days),
        ),
    });
  }
  static override styles = [
    baseStyles,
    pageTitleStyles,
    pageToastStyles,
    ListRefusalActions.styles,
    dashboardReadNoticeStyles,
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
      a {
        color: var(--wt-color-primary-text);
      }
      .screen {
        display: grid;
        gap: var(--wt-space-5);
        grid-template-columns: minmax(0, 1fr);
        max-inline-size: 760px;
      }
      .screen > .first-read-notice {
        margin-block: calc(-1 * var(--wt-space-2));
      }
      [data-read-error] {
        margin-block-start: calc(-1 * var(--wt-space-2));
      }
      .screen[hidden] {
        display: none;
      }
      .chooser {
        display: flex;
        flex-wrap: wrap;
        align-items: end;
        gap: var(--wt-space-3);
      }
      .chooser > p {
        margin: 0;
        /* Puts the link's text where the float-label fields centre their value: between their
           top padding and their bottom padding. */
        --value-top: calc(var(--wt-space-3) + var(--wt-font-size-sm));
        padding-block-end: calc(
          (var(--wt-field-height) - var(--value-top) + var(--wt-space-2) - 1lh) / 2
        );
      }
      .selectors {
        display: contents;
      }
      .selectors > * {
        flex: 1 1 calc(var(--wt-tap-min) * 5);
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
  @state() private review?: FinishedAttendanceDay & { refusal?: string };
  @state() private view: AttendanceDayView | null = null;
  @state() private failedEdit?: { error: unknown; retry: () => Promise<void> };
  #finishedRefusal = false;
  @state() private hoursWarning = "";
  @state() private addressRefusal = "";
  readonly #listRefusals = new ListRefusalActions(this, "workforce-hours-approval-queue", () => {
    this.#schedule?.dismissWarning();
    this.hoursWarning = "";
    this.addressRefusal = "";
    this.#finishedRefusal = false;
    this.failedEdit = undefined;
    this.#commands.actionError = "";
  });
  readonly #scheduleWarnings = new ListRefusalActions(this, "workforce-hours-approval-queue", () =>
    this.#schedule?.dismissWarning(),
  );
  #api?: AttendanceApi;
  #generation = 0;
  #opening = 0;
  #initialized = false;
  #linkedDay?: DayAddress & { personId: string };
  readonly #url = new UrlStateController(this, () => void this.#restoreDay(), dashboardPath);
  readonly #dayEntry = new DialogEntryHistory(this.#url, "dayPerson");
  #pendingMessage = "";
  #dayWords(personId: string, date: string) {
    return {
      name: personName(personId, this.lookups!.people),
      day: approvalMessageDate(date),
    };
  }
  readonly #editor = new ManagerDayEditor(this, {
    api: () => this.#api!,
    generation: () => this.#generation,
    refresh: () => this.#refresh(),
    liveReads: () => this.#queries.settled("queue"),
    viewerId: () => this.lookups?.viewer.personId,
    view: () => this.view,
    loaded: () => !!this.lookups,
    restart: () => this.#start(),
    reread: () => this.#commands.hold(() => this.#watchAll()),
    // The queue re-enables the opener only in its own next render, and the opener after that.
    focusWaitsFor: () =>
      this.renderRoot.querySelector("workforce-hours-approval-queue")?.updateComplete,
    saved: () => {
      this.#retrySettlement = undefined;
      this.#decline.resolved();
      this.message = this.#pendingMessage;
    },
    closed: () => this.#closeDay(),
  });
  #reviewOpener?: HTMLElement;
  #closeDay() {
    this.review = undefined;
    this.#dayQueries.release("day");
    const day = this.#linkedDay;
    this.#linkedDay = undefined;
    if (day && this.#atDay(day)) void this.#dayEntry.close(day.personId, dayAddressFields);
  }
  readonly #commands = this.#editor.commands;
  readonly #queries = new QueryController(
    this,
    () => this.liveData,
    () => undefined,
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
    this.#linkedDay = undefined;
    super.disconnectedCallback();
  }
  override willUpdate(changed: PropertyValues): void {
    if (
      this.isConnected &&
      (!this.#initialized || changed.has("request") || changed.has("liveData"))
    )
      void this.#start();
  }
  async #start(): Promise<void> {
    this.#initialized = true;
    this.#generation++;
    this.#retrySettlement = undefined;
    this.#commands.reset();
    this.#listRefusals.clear();
    for (const slot of ["lookups", "queue"]) this.#queries.release(slot);
    this.#dayQueries.release("day");
    this.#api = new AttendanceApi(this.request, this.liveData);
    this.lookups = this.queue = this.view = null;
    this.#linkedDay = undefined;
    this.review = undefined;
    this.#editor.reset();
    this.personId = "";
    await this.#watchAll();
  }
  async #watchAll(): Promise<void> {
    await Promise.allSettled([this.#watchLookups(), this.#watchQueue()]);
  }
  #watchLookups() {
    return this.#queries.watch("lookups", this.#api!.lookupsQuery(), (value) => {
      const first = !this.lookups;
      this.lookups = value;
      if (!value.people.some((person) => person.personId === this.personId)) this.personId = "";
      if (first && this.queue) void this.#restoreDay();
    });
  }
  #retryEditor(): Promise<void> {
    this.#listRefusals.clear();
    return this.#editor.retryRead();
  }
  readonly #cards = new ApprovalCards();
  #lastRefusal: Element | null = null;
  @state() private deciding?: { id: string; action: ApprovalDecision | "all" };

  @state() private message = "";
  override updated() {
    syncPageToast(this.renderRoot.querySelector("wt-toast.page-toast"));
    const schedule = this.#schedule;
    if (schedule) schedule.hoursBusy = this.#commands.busy || this.#editor.open;
    const queue = this.renderRoot.querySelector("workforce-hours-approval-queue")!;
    if (schedule) schedule.hoursLoading = queue.reading && !queue.queue;
    void queue.updateComplete.then(() => {
      const refusal = queue.querySelector(".list-refusal > wt-banner");
      if (refusal !== this.#lastRefusal) {
        this.#lastRefusal = refusal;
        refusal?.scrollIntoView({ block: "nearest" });
      }
      if (this.isConnected)
        this.#cards.sync(
          this.shadowRoot!,
          schedule?.shadowRoot ?? null,
          queue.shadowRoot,
          schedule?.deciding?.id ?? this.deciding?.id,
        );
    });
  }

  get #schedule() {
    return this.querySelector("dashboard-approvals-screen");
  }

  async #retryFailed() {
    const edit = this.failedEdit;
    if (this.#commands.pending) return this.#retryEditor();
    await this.#commands.hold(async () => {
      await Promise.allSettled([
        this.#schedule?.retryUnreachable(),
        this.#queries.failing("lookups") && this.#watchLookups(),
        this.#queries.failing("queue") && this.#watchQueue(),
      ]);
    });
    if (edit && this.failedEdit === edit) await edit.retry();
  }
  #watchQueue(): Promise<void> {
    return this.#queries.watch("queue", this.#api!.queueQuery(), (value) => {
      const first = !this.queue;
      this.queue = value;
      if (first && this.lookups) void this.#restoreDay();
    });
  }
  get #blocked(): boolean {
    return this.#commands.blocked || !!this.#schedule?.deciding;
  }
  #opener(): HTMLElement | undefined {
    const active = this.shadowRoot?.activeElement as HTMLElement | null | undefined;
    return (
      active?.localName === "workforce-hours-approval-queue"
        ? active.shadowRoot?.activeElement
        : active
    ) as HTMLElement | undefined;
  }
  #atDay({ personId, date, requestId }: DayAddress): boolean {
    return (
      this.isConnected &&
      this.#url.read("dashboard") === "approvals" &&
      this.#url.read("dayPerson") === personId &&
      this.#url.read("day") === date &&
      this.#url.read("request") === requestId
    );
  }
  #clearDay(day: DayAddress): void {
    if (this.#atDay(day)) void this.#url.write(clearedDayAddress, true);
  }
  #refuseAddress(day: DayAddress, message: string): void {
    this.#commands.actionError = "";
    this.addressRefusal = message;
    this.#clearDay(day);
  }
  async #restoreDay(): Promise<void> {
    if (!this.lookups || this.#url.read("dashboard") !== "approvals") return;
    const personId = this.#url.read("dayPerson");
    const date = this.#url.read("day");
    const requestId = this.#url.read("request");
    const day = { personId, date, requestId };
    if (this.#linkedDay) {
      if (this.#atDay(this.#linkedDay)) return;
      this.#linkedDay = undefined;
      if (this.review) this.#closeDay();
      this.#editor.close();
      await this.updateComplete;
      if (!this.#atDay(day) || !this.lookups) return;
    }
    if (personId === null && date === null && requestId === null) return;
    const ownDay = ownDayRefusal(personId, this.lookups.viewer.personId);
    if (this.#blocked || this.#editor.open) {
      this.#clearDay(day);
    } else if (
      ownDay &&
      (requestId !== null ||
        !personId ||
        !date ||
        !reviewDay(this.queue, this.lookups, personId, date))
    ) {
      this.#refuseAddress(day, ownDay);
    } else {
      const refusal = dayAddressRefusal(personId, date, this.lookups.people);
      if (refusal) this.#refuseAddress(day, refusal);
      else if (personId && date) await this.#edit(personId, date, "address", undefined, requestId);
    }
  }
  async #edit(
    personId: string,
    date: string,
    source: "picker" | "finished" | "address" | "retry-address" | "request",
    item?: CorrectionItem,
    requestId = item?.id ?? null,
  ): Promise<void> {
    const review =
      requestId === null &&
      source !== "picker" &&
      reviewDay(this.queue, this.lookups, personId, date);
    if (
      !this.isConnected ||
      this.#blocked ||
      this.#editor.open ||
      !this.lookups ||
      (!review && personId === this.lookups.viewer.personId) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date)
    )
      return;
    const finished = source === "finished" || !!review;
    const generation = this.#generation;
    const opening = ++this.#opening;
    const opener = this.#opener();
    this.#listRefusals.clear();
    this.#commands.busy = true;
    this.#commands.actionError = this.#commands.reasonRefusal = "";
    const viewerId = this.lookups.viewer.personId;
    let view: AttendanceDayView | null = null;
    let failedEdit: typeof this.failedEdit;
    const retry = () =>
      this.#edit(personId, date, source === "address" ? "retry-address" : source, item, requestId);
    let refusal: string | null = null;
    try {
      await this.#dayQueries.watch("day", this.#api!.dayQuery(personId, date), (value) => {
        if (value.personId !== personId || value.date !== date)
          throw new TypeError("Attendance day does not match the selection");
        this.view = view = value;
      });
      const loaded = view as AttendanceDayView | null;
      if (
        loaded &&
        finished &&
        generation === this.#generation &&
        !(await finishedDayCurrent(viewerId, loaded, () => this.#api!.background.queue()))
      )
        refusal = "attendance.state_changed";
    } catch (error) {
      refusal = codeOf(error);
      if (!dayReadRefusal(refusal, { keepForRetry: true })) failedEdit = { error, retry };
    }
    const read = view as AttendanceDayView | null;
    if (generation === this.#generation) this.#commands.busy = false;
    if (generation !== this.#generation || opening !== this.#opening || !this.isConnected) return;
    const day = { personId, date, requestId };
    if (source === "address" && !this.#atDay(day)) {
      this.#dayQueries.release("day");
      return;
    }
    let current = item
      ? read?.items.find(({ id, status }) => id === item.id && status === item.status)
      : undefined;
    if (
      read &&
      review &&
      (read.approval?.status !== "pending" || read.approval.digest !== review.digest)
    )
      refusal = "attendance.state_changed";
    if (read && item && !current) refusal = "attendance.state_changed";
    if (read && (source === "address" || source === "retry-address") && requestId !== null) {
      const result = dayAddressRequest(read.items, requestId, viewerId);
      if ("refusal" in result) refusal = result.refusal;
      else current = result.item;
    }
    if (refusal !== null) {
      this.#dayQueries.release("day");
      if (failedEdit) {
        if (source === "address") this.#clearDay(day);
        this.failedEdit = failedEdit;
        return;
      }
      if (source === "address") this.#refuseAddress(day, dayReadRefusal(refusal)!);
      else if (source === "retry-address") this.addressRefusal = codeMessage(refusal);
      else {
        this.#finishedRefusal = finished;
        this.#commands.actionError = codeMessage(refusal);
      }
      if (finished) await this.#refresh();
      return;
    }
    if (!read) return;
    if (source === "address") this.#linkedDay = day;
    this.message = "";
    this.#pendingMessage = fill("approvals.change_sent", this.#dayWords(personId, date));
    if (review) {
      this.review = review;
      this.#reviewOpener = opener;
    } else
      this.#editor.show(
        {
          view: structuredClone(read),
          ...(current && { item: structuredClone(current) }),
          name: firstName(personName(personId, this.lookups.people)),
        },
        opener,
      );
    if (source !== "address" && this.#atDay({ personId: null, date: null, requestId: null })) {
      this.#linkedDay = day;
      await this.#dayEntry.writeStep(personId, { day: date, request: requestId }, { start: true });
      if (this.#linkedDay === day && !this.#atDay(day)) this.#linkedDay = undefined;
    }
  }
  async #decide(id: string, action: ApprovalDecision | "all", send: () => Promise<void>) {
    if (this.#blocked) return;
    this.message = "";
    this.deciding = { id, action };
    try {
      await send();
    } finally {
      this.deciding = undefined;
    }
  }

  async #settle(item: CorrectionItem, action: ApprovalDecision, reason?: string): Promise<void> {
    if (!this.isConnected || this.#blocked || this.#editor.open || !this.lookups) return;
    const generation = this.#generation;
    this.#listRefusals.clear();
    this.#commands.busy = true;
    this.#commands.actionError = "";
    let view: AttendanceDayView;
    try {
      view = await this.#api!.background.day(item.personId, workerDate(item));
    } catch (error) {
      if (generation === this.#generation) {
        const message = codeMessage(codeOf(error));
        if (!this.#decline.refuse(message)) this.#commands.actionError = message;
        this.#commands.busy = false;
      }
      return;
    }
    if (generation !== this.#generation) return;
    this.#commands.busy = false;
    const current = currentItem(view, item);
    if (!current || !canSettle(this.lookups.viewer.personId, this.lookups, current, action)) {
      await this.#changedRequest(view, item, action, "attendance.state_changed");
      return;
    }
    this.#pendingMessage = fill(
      action === "keep"
        ? current.comparison!.clocked.times.length
          ? "approvals.hours_kept"
          : "approvals.hours_none"
        : action === "approve"
          ? "approvals.hours_approved"
          : "approvals.hours_declined",
      this.#dayWords(item.personId, workerDate(item)),
    );
    const command = settleCommand(view, current, action);
    if (command.action === "decline" && reason) command.reason = reason;
    const submit = async (retry = false): Promise<void> => {
      const refusal = await this.#commands.send(command, retry);
      if (generation !== this.#generation) return;
      this.#retrySettlement = this.#commands.pending
        ? async () => {
            if (!this.#commands.retry || this.#commands.busy) return;
            this.deciding = { id: "hours-" + item.id, action };
            try {
              await submit(true);
            } finally {
              this.deciding = undefined;
            }
          }
        : undefined;
      if (!refusal) return;
      if (refusal !== "attendance.state_changed" && refusal !== "correction.not_pending") {
        if (this.#decline.refuse(codeMessage(refusal))) this.#commands.actionError = "";
        return;
      }
      this.#commands.busy = true;
      this.#commands.actionError = "";
      try {
        const fresh = await this.#api!.background.day(item.personId, workerDate(item)).catch(
          () => null,
        );
        if (generation === this.#generation)
          await this.#changedRequest(fresh, item, action, refusal);
      } finally {
        if (generation === this.#generation) this.#commands.busy = false;
      }
    };
    await submit();
  }

  async #changedRequest(
    view: AttendanceDayView | null,
    item: CorrectionItem,
    action: ApprovalDecision,
    refusal: string,
  ) {
    const generation = this.#generation;
    this.#decline.resolved();
    const result =
      view?.personId === item.personId && view.date === workerDate(item)
        ? view.items.find((row) => row.id === item.id && row.personId === item.personId)
        : undefined;
    if (
      !result?.decidedBy ||
      !["approved", "declined", "settled", "kept"].includes(result.status)
    ) {
      this.#commands.actionError = view
        ? fill("approvals.hours_changed", this.#dayWords(item.personId, workerDate(item)))
        : codeMessage(refusal);
      await this.#refresh();
      return;
    }
    const approved = result.status !== "declined";
    const words = this.#dayWords(item.personId, workerDate(item));
    const manager = result.decidedBy;
    const message =
      result.status === "kept"
        ? words.name +
          ", " +
          words.day +
          " · " +
          hoursText(
            currentLocale(),
            result.noHours ? "attendance.counted_none" : "attendance.kept_by",
            { manager },
          )
        : fill(approved ? "approvals.hours_already_approved" : "approvals.hours_already_declined", {
            manager,
            ...words,
          });
    const wanted = item.comparison?.worker?.times;
    const actual = result.decidedTimes;
    const same =
      result.status === "kept" || action === "keep"
        ? result.status === "kept" && action === "keep"
        : result.status === "settled"
          ? wanted &&
            actual &&
            wanted.length === actual.length &&
            wanted.every(
              ({ kind, at, offsetMinutes }, i) =>
                kind === actual[i]!.kind &&
                at === actual[i]!.at &&
                offsetMinutes === actual[i]!.offsetMinutes,
            )
          : approved === (action === "approve");
    this.#commands.actionError = "";
    if (this.queue)
      this.queue = { ...this.queue, items: this.queue.items.filter((row) => row.id !== item.id) };
    if (same) this.message = message;
    else this.hoursWarning = message;
    await this.#refresh();
    if (!same && generation === this.#generation) {
      await this.updateComplete;
      const queue = this.renderRoot.querySelector("workforce-hours-approval-queue");
      await queue?.updateComplete;
      (
        queue?.shadowRoot?.querySelector<HTMLElement>("#asked") ??
        this.renderRoot.querySelector("h1")
      )?.focus();
    }
  }
  async #refresh(): Promise<void> {
    await this.#watchQueue().catch(() => undefined);
  }
  async #approveDays(days: FinishedAttendanceDay[], openedDay = false): Promise<void> {
    if (
      !this.isConnected ||
      this.#blocked ||
      this.#editor.open ||
      this.#queries.failing("lookups") ||
      this.#queries.failing("queue")
    )
      return;
    const generation = this.#generation;
    const api = this.#api!;
    this.#listRefusals.clear();
    this.#commands.busy = true;
    this.#commands.actionError = "";
    const message =
      days.length === 1
        ? fill("approvals.day_approved", this.#dayWords(days[0]!.personId, days[0]!.date))
        : fill("approvals.days_approved", { n: String(days.length) });
    let approved = false;
    let changed = false;
    try {
      await api.approveDays(approvalTargets(days, openedDay), this.#commands.writeOptions);
      approved = true;
    } catch (error) {
      if (generation !== this.#generation) return;
      const code = codeOf(error);
      changed = code === "attendance.state_changed";
      const refusal =
        paramsOf(error)?.reason === "individual_review"
          ? hoursText(currentLocale(), "hours.individual_review")
          : code === "attendance.state_changed"
            ? t("attendance.finished_days_changed")
            : codeMessage(code);
      if (openedDay && !changed && this.review) this.review = { ...this.review, refusal };
      else {
        this.#finishedRefusal = true;
        this.#commands.actionError = refusal;
      }
    }
    if (generation !== this.#generation) return;
    if (openedDay && (approved || changed)) this.#closeDay();
    if (approved) this.message = message;
    await (approved ? this.#commands.reread() : this.#refresh());
    if (generation === this.#generation) this.#commands.busy = false;
    if (openedDay && changed && generation === this.#generation) {
      await this.updateComplete;
      if (this.#reviewOpener?.isConnected) this.#reviewOpener.focus();
      else this.renderRoot.querySelector("h1")?.focus();
    }
  }
  #renderReview() {
    const day = this.review;
    if (!day || !this.view || !this.lookups) return nothing;
    const view = reviewView(this.view, day);
    return html`<workforce-hours-day-dialog
      dashboard
      open
      .view=${view}
      .date=${view.date}
      .locale=${currentLocale()}
      .staff=${this.lookups.people}
      .busy=${this.#commands.busy}
      .manager=${reviewManager(
        currentLocale(),
        this.lookups,
        view,
        this.#blocked || this.#queries.failing("lookups") || this.#queries.failing("queue"),
        () => {
          this.review = undefined;
          this.#editor.show(
            {
              view: structuredClone(view),
              name: firstName(personName(view.personId, this.lookups!.people)),
            },
            this.#reviewOpener,
          );
        },
        () =>
          void this.#decide("day-" + day.personId + "-" + day.date, "approve", () =>
            this.#approveDays([day], true),
          ),
        day,
        false,
        day.refusal ?? "",
        this.#commands.busy,
      )}
      @attendance-day-close=${this.#closeDay}
    ></workforce-hours-day-dialog>`;
  }
  override render() {
    const commands = this.#commands;
    const editor = this.#editor;
    const disabled = this.#blocked || editor.open || !this.lookups;
    const schedule = this.#schedule;
    const pageWarning = schedule?.pageWarning;
    const outage = schedule?.unreachable[0];
    const hoursFailure = panelReadFailure(
      ...["lookups", "queue"].map((slot) => {
        const failure = this.#queries.failure(slot);
        return failure && dashboardReadError(failure.error, t("attendance.approvals_load_failed"));
      }),
    );
    const failed = panelReadFailure(
      outage && dashboardReadError(outage.error, t("approvals.load_failed")),
      hoursFailure,
    );
    const screen = html`<div class="screen" ?hidden=${editor.open}>
      <h1 tabindex="-1">${t("nav.approvals")}</h1>
      ${editor.staleNotice()}
      ${failed || !this.failedEdit ? nothing : dashboardReadNotice(this.failedEdit.error, this.failedEdit.retry, t("attendance.corrections_load_failed"), disabled)}
      ${outage && !hoursFailure ? dashboardReadNotice(outage.error, () => this.#retryFailed(), t("approvals.load_failed"), commands.busy) : nothing}
      <workforce-hours-approval-queue
        ?data-read-error=${!!hoursFailure}
        dashboard
        .finishedDayHref=${({ personId, date }: FinishedAttendanceDay) => hoursDayAddress("approvals", personId, date)}
        .requestEditHref=${(item: CorrectionItem, date: string) => hoursDayAddress("approvals", item.personId, date, item.id)}
        .locale=${currentLocale()}
        .personId=${this.lookups?.viewer.personId ?? ""}
        .lookups=${this.lookups}
        .queue=${this.lookups ? this.queue : null}
        .refusalTarget=${this.addressRefusal || pageWarning ? "page" : this.#finishedRefusal ? "finished" : "hours"}
        .incompatibleTimes=${t("attendance.sequence_blocked")}
        .dashboardHours=${t("hours.tab")}
        .dashboardEmpty=${!failed && !this.failedEdit && (!schedule || schedule.empty) ? t("approvals.empty") : ""}
        .reading=${(!this.lookups || !this.queue) && !hoursFailure}
        .busy=${(commands.busy && !this.deciding) || editor.open}
        .decision=${this.deciding}
        .recovery=${commands.recovery}
        .retryRead=${() => this.#retryFailed()}
        .readError=${hoursFailure ? failed!.message : ""}
        .readUnreachable=${!!hoursFailure && failed!.unreachable}
      >
        <slot
          slot="schedule"
          @schedule-saved=${(event: CustomEvent<string>) => {
            this.message = event.detail;
          }}
          @schedule-read=${() => this.requestUpdate()}
          @slotchange=${() => this.requestUpdate()}
        ></slot>
        ${(pageWarning ? this.#scheduleWarnings : this.#listRefusals).render(pageWarning || this.hoursWarning || this.addressRefusal || commands.actionError, t("action.close"), "row-refusal", true, this.hoursWarning || pageWarning ? "warning" : "error")}
      </workforce-hours-approval-queue>
      <div class="chooser">
        ${editor.picker({
          personId: this.personId,
          date: this.date,
          people: this.lookups?.people,
          disabled,
          openDayHref:
            this.personId && isCalendarDate(this.date)
              ? hoursDayAddress("approvals", this.personId, this.date)
              : undefined,
          ownChoice: !!this.personId && this.personId === this.lookups?.viewer.personId,
          select: (field, value) => {
            this.#listRefusals.clear();
            this[field] = value;
            this.#opening++;
          },
          openDay: () => void this.#edit(this.personId, this.date, "picker"),
        })}
      </div>
    </div>`;
    return html`${screen} ${this.#renderReview()} ${this.#decline.render()}
    ${pageToast(!!this.message, this.message, () => {
      this.message = "";
    })}
    ${editor.dialog(t("nav.approvals"), { retryRead: () => this.#retryEditor() })}`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-hours-approval-screen": HoursApprovalScreen;
  }
}
