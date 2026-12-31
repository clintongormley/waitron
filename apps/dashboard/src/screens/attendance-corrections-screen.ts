import { pageToast, pageToastStyles, syncPageToast } from "../widgets/page-toast.js";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { dashboardReadError, dashboardReadNoticeStyles } from "../widgets/dashboard-read-notice.js";
import {
  DialogEntryHistory,
  encodePathSegment,
  ListRefusalActions,
  navigationGuardFor,
  UrlStateController,
} from "@waitron/ui";
import {
  calendarDateKey,
  formatDayAndMonth,
  formatClockTime,
  formatAbsoluteDate,
  isCalendarDate,
  subscribeLocalDay,
} from "@waitron/shared";
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  panelReadFailure,
  QueryController,
  type DashboardRequest,
  type LiveData,
} from "@waitron/dashboard-kit";
import type {
  AttendanceExportOptions,
  AttendanceDayView,
  AttendanceLookups,
  CorrectionItem,
  ManagerHours,
  PersonHours,
} from "@waitron/dashboard-modules";
import {
  baseStyles,
  ChangeObserver,
  pageTitleStyles,
  periodStepper,
  periodStepperStyles,
  periodTitlePlaceholder,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import { AttendanceExportApi } from "../api/attendance-export.js";
import "../widgets/attendance-export-dialog.js";
import { HoursApi } from "../api/hours.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { AttendanceApi } from "../api/attendance.js";
import { attendanceCorrectionsStyles } from "./attendance-corrections-screen.styles.js";
import { absenceKindName } from "../i18n/domain.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { ManagerDayEditor } from "../state/manager-day-editor.js";
import {
  managerDayHref,
  clearManagerDay,
  type HoursDay,
  type HoursMessage,
  dayAddressRefusal,
  dayAddressRequest,
  dayReadRefusal,
  ownDayRefusal,
} from "../state/manager-day-address.js";
import {
  clearedDayAddress,
  dashboardPath,
  hoursTimesEditor,
  ownDayAddress,
  leftToBrowser,
} from "../navigation.js";
import {
  approvalMessageDate,
  hoursDate,
  hoursTime,
  hoursZone,
  periodLabel,
  periodLabelCandidates,
  periodStep,
  requestedPeriodLabel,
  wholeMonth,
} from "../hours-format.js";
import { managerDayHistory } from "../widgets/attendance-history.js";
import { firstName, personName, hoursText } from "@waitron/dashboard-modules/hours-ui";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-button.js";

@customElement("dashboard-attendance-corrections-screen")
export class AttendanceCorrectionsScreen extends LitElement {
  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
    new LocaleChangeController(this);
  }
  static override styles = [
    baseStyles,
    pageTitleStyles,
    periodStepperStyles,
    attendanceCorrectionsStyles,
    dashboardReadNoticeStyles,
    ListRefusalActions.styles,
    pageToastStyles,
  ];
  @property({ attribute: false }) request!: DashboardRequest;
  @property({ attribute: false }) liveData?: LiveData;
  @state() private lookups: AttendanceLookups | null = null;
  @state() private personId = "";
  @state() private date = "";
  @state() private hours: ManagerHours | null = null;
  @state() private periodDate = "";
  @state() private periodFrom: ManagerHours["period"] | null = null;
  @state() private hoursReading = false;
  @state() private exportOptions: AttendanceExportOptions | null = null;
  @state() private exportOpen = false;
  @state() private exportError?: { error: unknown };
  #exportRead = 0;
  #hoursApi?: HoursApi;
  @state() private view: AttendanceDayView | null = null;
  @state() private selectedItemId: string | null = null;
  @state() private reading = false;
  @state() private dayError: { error: unknown } | null = null;
  @state() private addressRefusal = "";
  #openedDay?: HoursDay;
  #editedDay?: HoursDay;
  #listPeriod = "";
  readonly #url = new UrlStateController(this, () => this.#restoreAddress(), dashboardPath);
  readonly #editEntry = new DialogEntryHistory(this.#url, "hoursEdit");
  readonly #listRefusals = new ListRefusalActions(this, ".screen", () => {
    this.addressRefusal = "";
    this.#commands.actionError = "";
  });
  readonly #hoursRead = new FirstListRead(this, () => !this.#editor.open && this.#hoursPending());
  readonly #dayRead = new FirstListRead(this, () => !this.#editor.open && this.#dayPending());
  #api?: AttendanceApi;
  #generation = 0;
  #hoursReadId = 0;
  #dayReadId = 0;
  #initialized = false;
  readonly #editor = new ManagerDayEditor(this, {
    api: () => this.#api!,
    generation: () => this.#generation,
    refresh: () => this.#refresh(),
    liveReads: () =>
      Promise.all([this.#queries.settled("hours"), this.#dayQueries.settled("day")]).then(
        () => undefined,
      ),
    focusWaitsFor: async () => {
      const dialog = this.renderRoot.querySelector("workforce-hours-day-dialog");
      await dialog?.updateComplete;
      // A saved request edit has no Edit button to return to.
      if (dialog?.isConnected && !dialog.shadowRoot?.querySelector("[data-edit-day]"))
        dialog.shadowRoot?.querySelector("wt-dialog")?.focusHeading();
    },
    viewerId: () => this.lookups?.viewer.personId,
    view: () => this.view,
    loaded: () => !!this.lookups,
    restart: () => this.#start(),
    saved: (withdraw) =>
      this.#saved(withdraw ? "approvals.withdrawn" : "approvals.change_sent", this.#editedDay),
    closed: () => {
      this.#commands.actionError = "";
      const day = this.#openedDay;
      if (
        !this.isConnected ||
        !day?.editing ||
        this.#url.read("dashboard") !== "hours" ||
        this.#url.read("dayPerson") !== day.personId ||
        this.#url.read("day") !== day.date ||
        this.#url.read("request") !== day.requestId ||
        this.#url.read("hoursEdit") !== hoursTimesEditor
      )
        return;
      if (this.#editEntry.owns(hoursTimesEditor)) void this.#editEntry.close(hoursTimesEditor);
      else this.#clearEditAddress(day);
    },
    reread: async () => {
      await Promise.allSettled([this.#watchLookups(), this.#refresh()]);
      if (this.exportError) await this.#loadExportOptions();
    },
  });
  readonly #commands = this.#editor.commands;
  readonly #queries = new QueryController(
    this,
    () => this.liveData,
    () => undefined,
  );
  readonly #dayQueries = new QueryController(
    this,
    () => this.liveData,
    (error) => {
      const refusal =
        this.#openedDay?.linked && dayReadRefusal(codeOf(error), { keepForRetry: true });
      if (refusal) {
        this.addressRefusal = refusal;
        this.#dropDay();
      } else this.dayError = { error };
    },
    () => (this.dayError = null),
  );

  navigationScopes(destination: URL): readonly object[] {
    const editor = this.renderRoot.querySelector("workforce-attendance-correction-dialog");
    const exporting = this.renderRoot.querySelector("dashboard-attendance-export-dialog");
    const parts = destination.pathname.split("/");
    const person = parts.findIndex((part, i) => i >= 2 && i % 2 === 0 && part === "person");
    const changesWorker =
      person < 0 ? !!this.personId : parts[person + 1] !== encodePathSegment(this.personId);
    return [...(editor ? [editor] : []), ...(changesWorker && exporting ? [exporting] : [])];
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }
  override disconnectedCallback(): void {
    this.#generation++;
    this.#exportRead++;
    this.exportOpen = false;
    this.exportOptions = null;
    this.#initialized = false;
    super.disconnectedCallback();
  }
  override willUpdate(changed: PropertyValues): void {
    if (
      this.isConnected &&
      (!this.#initialized || changed.has("request") || changed.has("liveData"))
    )
      void this.#start();
  }
  async #loadExportOptions(): Promise<void> {
    const read = ++this.#exportRead;
    const generation = this.#generation,
      request = this.request;
    this.exportOpen = false;
    this.exportOptions = null;
    this.exportError = undefined;
    if (!request) return;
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
  async #start(): Promise<void> {
    this.#initialized = true;
    this.#generation++;
    void this.#loadExportOptions();
    this.#commands.reset();
    for (const slot of ["lookups", "hours"]) this.#queries.release(slot);
    this.#forgetDay();
    this.#listRefusals.clear();
    this.hours = null;
    const onHours = this.#url.read("dashboard") === "hours";
    const day = onHours ? this.#url.read("day") : null;
    this.#listPeriod = onHours ? this.#listDate() : "";
    const addressedDate = day ?? this.#listPeriod;
    this.periodDate = isCalendarDate(addressedDate) ? addressedDate : "";
    this.periodFrom = null;
    this.hoursReading = false;
    this.#hoursApi = new HoursApi(this.request, this.liveData);
    this.#api = new AttendanceApi(this.request, this.liveData);
    this.lookups = null;
    this.view = null;
    this.personId = day ? (this.#url.read("dayPerson") ?? "") : "";
    this.#editor.close();
    try {
      await Promise.all([this.#watchLookups(), this.#watchHours()]);
    } catch {
      /* QueryController publishes the read's failure. */
    }
  }
  #watchLookups(): Promise<void> {
    return this.#queries.watch("lookups", this.#api!.lookupsQuery(), (value) => {
      this.lookups = value;
      this.#syncPeople();
    });
  }
  #syncPeople(): void {
    const people = this.hours?.people ?? this.lookups?.people ?? [];
    if (!people.some((person) => person.personId === this.personId)) {
      this.#dropDay();
      if (!this.#editor.open)
        this.personId = this.#url.read("dashboard") === "hours" ? "" : (people[0]?.personId ?? "");
    }
    this.#restoreDay();
  }
  async #watchHours(): Promise<void> {
    const generation = this.#generation;
    const date = this.periodDate;
    const read = ++this.#hoursReadId;
    this.hoursReading = true;
    try {
      await this.#queries.watch(
        "hours",
        this.#hoursApi!.managerQuery({
          kind: "pay-period",
          ...(date ? { date } : {}),
        }),
        (value) => {
          this.hours = value;
          this.periodFrom = value.period;
          this.#syncPeople();
        },
      );
    } finally {
      if (generation === this.#generation && read === this.#hoursReadId) this.hoursReading = false;
    }
  }
  get #periodLocked(): boolean {
    return !this.isConnected || this.#blocked || this.#editor.open || !this.lookups;
  }
  /** The date ‹ or › reads, or null while that step is off. While the current period is unread
   *  (Today's read is pending or failed), `periodFrom` still holds the bounds shown before Today,
   *  so neither arrow has a period to step from. */
  #stepDate(direction: -1 | 1): string | null {
    const from = this.periodFrom;
    if (this.#periodLocked || !from || (!this.hours && this.periodDate === "")) return null;
    if (direction === 1 && this.hours && this.hours.businessDay < from.end) return null;
    const step = periodStep(from, direction);
    if (!this.hours && this.periodDate === step) return null;
    return !this.hours && this.periodDate !== from.start ? from.start : step;
  }
  #period(direction: -1 | 1): void {
    const date = this.#stepDate(direction);
    if (date !== null) this.#choosePeriod(date);
  }
  #currentPeriod(): void {
    if (this.#periodLocked || (this.periodDate === "" && this.hoursReading)) return;
    this.#choosePeriod("");
  }
  #listDate(): string {
    const month = this.#url.read("month");
    const date = this.#url.read("period") ?? (month ? month + "-01" : "");
    return isCalendarDate(date) ? date : "";
  }
  #restoreAddress(): void {
    if (!this.#initialized || this.#url.read("dashboard") !== "hours") return;
    this.requestUpdate();
    const date = this.#listDate();
    const day = this.#url.read("day");
    const period = this.hours?.period;
    if (
      day &&
      isCalendarDate(day) &&
      (!period || day < period.start || day >= period.end) &&
      this.periodDate !== day
    ) {
      this.#editor.close();
      this.#readPeriod(day);
      return;
    }
    if (
      !day &&
      (date !== this.#listPeriod || ((!period || this.#openedDay) && date !== this.periodDate))
    ) {
      this.#listPeriod = date;
      if (!this.#url.read("dayPerson")) this.personId = "";
      this.#editor.close();
      this.#readPeriod(date);
      return;
    }
    this.#restoreDay();
  }
  #choosePeriod(date: string): void {
    if (
      this.#url.read("dashboard") !== "hours" ||
      (date === this.#listPeriod && !this.#url.read("day"))
    ) {
      this.#readPeriod(date);
      return;
    }
    void this.#url.write({
      ...clearedDayAddress,
      dayPerson: this.#url.read("day") ? null : this.#url.read("dayPerson"),
      month: null,
      period: date || null,
    });
  }
  #readPeriod(date: string): void {
    this.periodDate = date;
    this.hours = null;
    this.#listRefusals.clear();
    this.#forgetDay();
    void this.#watchHours().catch(() => undefined);
  }
  #monthlyClose() {
    const close = this.hours?.monthClose;
    if (!close) return nothing;
    const instant = close.closedAt ?? close.scheduledCloseAt;
    if (!instant) return nothing;
    const day = calendarDateKey(instant, close.timeZone);
    const sameYear = day.slice(0, 4) === calendarDateKey(Date.now(), close.timeZone).slice(0, 4);
    const date = sameYear
      ? formatDayAndMonth(day, currentLocale())
      : formatAbsoluteDate(day, currentLocale());
    const time = formatClockTime(instant, close.timeZone);
    const closeTime = fill(
      time.startsWith("01:") ? "hours.close_time_one" : "hours.close_time_other",
      { time },
    );
    return html`<div data-month-close role="group" aria-label=${t("hours.month_close")}>
      <p>
        ${close.closedAt ? html`<wt-icon name="padlock"></wt-icon>` : nothing}
        ${fill(close.closedAt ? "hours.closed_at" : "hours.closes_at", { date, time: closeTime })}
        ${close.canEdit && !close.closedAt ? html`<wt-button variant="ghost" href="/venue-settings/view/venue" aria-label=${t("hours.change_close")}>${t("action.change")}</wt-button>` : nothing}
      </p>
      ${close.holidayCoverageComplete ? nothing : html`<p>${t("hours.close_holiday_coverage")}</p>`}
    </div>`;
  }
  #periodControls() {
    const from = this.periodFrom;
    const title = this.hours
      ? periodLabel(this.hours.period)
      : from && this.periodDate
        ? requestedPeriodLabel(from, this.periodDate)
        : this.#hoursRead.view === "quiet"
          ? nothing
          : periodTitlePlaceholder;
    return html`<div class="actions period" role="group" aria-label=${t("hours.window")}>
        ${periodStepper({
          title: html`<span data-hours-period aria-live="polite">${title}</span>`,
          candidates: periodLabelCandidates(!!from && wholeMonth(from)),
          previousLabel: t("hours.previous"),
          nextLabel: t("hours.next"),
          previousDisabled: this.#stepDate(-1) === null,
          nextDisabled: this.#stepDate(1) === null,
          onStep: (step) => this.#period(step),
          todayLabel: t("hours.today"),
          todayDisabled: this.#periodLocked,
          onToday: () => this.#currentPeriod(),
        })}
      </div>
      ${this.#monthlyClose()}`;
  }
  #hoursRecord(disabled: boolean) {
    const hours = this.hours;
    if (!hours) return nothing;
    return html`<section data-person-hours>
      <workforce-hours-view
        dashboard
        .locale=${currentLocale()}
        .blocked=${disabled}
        .manager=${{
          people: hours.people,
          personId: this.#openedDay?.fromEveryone ? "" : this.personId,
          monthly: wholeMonth(hours.period),
          onlyDifferences: this.#url.read("view") !== "all",
          absenceKindName,
          pendingSickLeave: t("hours.pending_sick_leave"),
          time: (view: PersonHours, at: string, offset: number, date: string) =>
            hoursTime(at, offset, hoursZone(view, date), date),
          href: managerDayHref(this.#url),
        }}
        @hours-filter=${(event: CustomEvent<boolean>) => {
          void this.#url.write({ view: event.detail ? null : "all" });
        }}
        @hours-day=${(event: CustomEvent<{ personId: string; date: string }>) => {
          event.stopPropagation();
          const { personId, date } = event.detail;
          if (!this.isConnected || this.#blocked || this.#editor.open || this.hours !== hours)
            return;
          if (this.personId) void this.#openDay(date);
          else void this.#url.write({ ...clearedDayAddress, dayPerson: personId, day: date });
        }}
      ></workforce-hours-view>
    </section>`;
  }
  #person(id: string): string {
    return personName(id, this.hours?.people, this.lookups?.people);
  }
  get #blocked(): boolean {
    return this.#commands.blocked;
  }
  #select(value: string): void {
    if (this.#url.read("dashboard") === "hours") {
      this.#listRefusals.clear();
      void this.#url.write({ ...clearedDayAddress, dayPerson: value || null });
      return;
    }
    this.personId = value;
    this.#listRefusals.clear();
    this.#dropDay();
  }
  #forgetDay(): void {
    const day = this.#openedDay;
    this.#openedDay = undefined;
    if (day && this.view) void this.#focusRow(day);
    this.#dayQueries.release("day");
    this.view = null;
    this.selectedItemId = null;
    this.reading = false;
    this.dayError = null;
  }
  async #focusRow(day: HoursDay) {
    await this.updateComplete;
    const list = this.renderRoot.querySelector("workforce-hours-view");
    await list?.updateComplete;
    if (this.#openedDay || document.activeElement !== document.body) return;
    list?.shadowRoot
      ?.querySelector<HTMLElement>(
        `[data-target="${CSS.escape(day.personId)}"][data-day="${day.date}"]`,
      )
      ?.focus({ preventScroll: true });
  }
  #dropDay(): void {
    const linked = this.#openedDay?.linked;
    this.#forgetDay();
    if (linked && this.#url.read("dashboard") === "hours") this.#listAddress(null);
  }
  #restoreDay(): void {
    if (this.#url.read("dashboard") !== "hours") return;
    const personId = this.#url.read("dayPerson");
    const date = this.#url.read("day");
    const requestId = this.#url.read("request");
    const editing = this.#url.read("hoursEdit") === hoursTimesEditor;
    if (this.#openedDay?.linked) {
      const day = this.#openedDay;
      if (day.personId === personId && day.date === date) {
        if (day.saved && !editing) return this.#returnToList();
        if (day.requestId !== requestId || day.editing !== editing) {
          this.#editor.close();
          this.#listRefusals.clear();
          day.requestId = requestId;
          day.editing = editing;
          this.selectedItemId = null;
          this.#restoreRequest();
          this.#restoreEdit();
        }
        return;
      }
      this.#editor.close();
      this.#forgetDay();
    }
    if (personId === null && date === null && requestId === null && !editing) {
      this.personId = "";
      return;
    }
    if (!this.lookups || !this.hours) return;
    if (
      personId &&
      date === null &&
      requestId === null &&
      !editing &&
      this.hours.people.some((person) => person.personId === personId)
    ) {
      this.personId = personId;
      return;
    }
    const refusal = dayAddressRefusal(personId, date, this.hours.people);
    if (refusal) {
      this.addressRefusal = refusal;
      this.#listAddress(null);
    } else if (personId && date) {
      this.#editor.close();
      this.#showDay(personId, date, true, requestId, editing);
    }
  }
  async #openDay(date: string): Promise<void> {
    if (!this.personId || !isCalendarDate(date)) return;
    const day = this.#openedDay;
    this.#listRefusals.clear();
    if (this.#url.read("dashboard") !== "hours") {
      this.#showDay(this.personId, date, false);
    } else if (day?.linked && day.date === date && day.requestId === null) {
      await this.#day();
    } else {
      await this.#url.write({
        dayPerson: this.personId,
        day: date,
        request: null,
        hoursEdit: null,
      });
      this.#restoreDay();
    }
  }
  #showDay(
    personId: string,
    date: string,
    linked: boolean,
    requestId: string | null = null,
    editing = false,
  ): void {
    this.#forgetDay();
    this.#listRefusals.clear();
    const fromEveryone = !this.personId;
    this.personId = personId;
    this.date = date;
    this.#openedDay = {
      personId,
      date,
      linked,
      requestId,
      editing,
      fromEveryone,
      periodStart: this.periodFrom?.start,
    };
    void this.#day();
  }
  async #day(): Promise<void> {
    const day = this.#openedDay;
    if (!day) return;
    const generation = this.#generation;
    const { personId, date } = day;
    const firstView = this.view === null;
    const read = ++this.#dayReadId;
    this.reading = true;
    try {
      await this.#dayQueries.watch("day", this.#api!.dayQuery(personId, date), (value) => {
        if (value.personId !== personId || value.date !== date)
          throw new TypeError("Attendance day does not match the selection");
        this.view = value;
      });
    } catch {
      /* QueryController publishes the read's failure. */
    } finally {
      if (generation === this.#generation && read === this.#dayReadId && this.#openedDay === day) {
        this.reading = false;
        this.#restoreRequest();
        if (firstView) this.#restoreEdit();
      }
    }
  }
  #restoreRequest(): void {
    const day = this.#openedDay;
    if (!day || day.requestId === null || !this.view || this.selectedItemId === day.requestId)
      return;
    const result = dayAddressRequest(this.view.items, day.requestId);
    if ("item" in result) {
      this.selectedItemId = result.item.id;
      return;
    }
    day.requestId = null;
    this.addressRefusal = codeMessage(result.refusal);
    this.#clearEditAddress(day);
  }
  #clearEditAddress(day: HoursDay): void {
    day.editing = false;
    const guard = navigationGuardFor(window);
    if (guard) {
      const url = new URL(guard.href);
      url.pathname = managerDayHref(this.#url)(day.personId, day.date, day.requestId);
      guard.rewrite(url);
    } else void this.#url.write({ request: day.requestId, hoursEdit: null }, true);
  }
  #restoreEdit(): void {
    const day = this.#openedDay;
    if (!day?.editing || !this.view || !this.lookups) return;
    if (this.#blocked) {
      this.#clearEditAddress(day);
      return;
    }
    const viewerId = this.lookups.viewer.personId;
    const ownDay = ownDayRefusal(day.personId, viewerId);
    const request = day.requestId
      ? dayAddressRequest(this.view.items, day.requestId, viewerId)
      : undefined;
    if (ownDay || (request && "refusal" in request)) {
      this.addressRefusal = ownDay ?? codeMessage("correction.not_pending");
      this.#clearEditAddress(day);
      return;
    }
    this.#edit(request && "item" in request ? request.item : undefined);
  }
  #editClick(event: MouseEvent): void {
    if (this.#openedDay?.linked && leftToBrowser(event)) return;
    event.preventDefault();
    if (!this.#editor.idle) return;
    if (this.#openedDay?.linked)
      void this.#editEntry.writeStep(hoursTimesEditor, { request: null }, { start: true });
    else this.#edit();
  }
  #edit(item?: CorrectionItem): void {
    if (
      !this.isConnected ||
      this.#blocked ||
      !this.view ||
      this.view.personId === this.lookups?.viewer.personId
    )
      return;
    this.#editedDay = this.#openedDay;
    this.#editor.show(
      {
        view: structuredClone(this.view),
        ...(item && { item: structuredClone(item) }),
        name: firstName(this.#person(this.view.personId)),
      },
      (
        this.renderRoot.querySelector("workforce-hours-day-dialog")?.shadowRoot ?? this.renderRoot
      ).querySelector<HTMLElement>("[data-edit-day]") ?? undefined,
    );
    this.#commands.actionError = this.#commands.reasonRefusal = "";
  }
  async #refresh(): Promise<void> {
    await Promise.allSettled([this.#watchHours(), this.#day()]);
  }
  #hoursDay(view: AttendanceDayView) {
    return this.hours?.people
      .find((person) => person.personId === view.personId)
      ?.hours.days.find((row) => row.date === view.date);
  }
  #approveDay(view: AttendanceDayView): void {
    const { personId, date, approval } = view;
    if (
      this.#periodLocked ||
      this.view !== view ||
      approval?.status !== "pending" ||
      personId === this.lookups?.viewer.personId ||
      this.dayError
    )
      return;
    const generation = this.#generation;
    const opened = this.#openedDay;
    this.#listRefusals.clear();
    void this.#commands.hold(async () => {
      try {
        await this.#api!.approveDays(
          [{ personId, date, digest: approval.digest, openedDay: true }],
          this.#commands.writeOptions,
        );
      } catch (error) {
        if (generation !== this.#generation) return;
        const code = codeOf(error);
        if (opened === this.#openedDay)
          this.#commands.actionError =
            code === "attendance.state_changed"
              ? t("attendance.finished_days_changed")
              : codeMessage(code);
        await this.#refresh();
        return;
      }
      if (generation !== this.#generation) return;
      await this.#commands.reread();
      if (opened === this.#openedDay) this.#saved("approvals.day_approved", opened);
    });
  }
  @state() private message = "";
  override updated() {
    syncPageToast(this.renderRoot.querySelector("wt-toast.page-toast"));
  }
  #saved(key: HoursMessage, day?: HoursDay) {
    if (!day) return;
    this.message = fill(key, {
      name: this.#person(day.personId),
      day: approvalMessageDate(day.date),
    });
    if (day !== this.#openedDay) return;
    if (day.editing && this.#editEntry.owns(hoursTimesEditor)) day.saved = true;
    else this.#returnToList();
  }
  #returnToList() {
    this.#listRefusals.clear();
    const day = this.#openedDay;
    this.#forgetDay();
    if (day?.linked) this.#listAddress(day.fromEveryone ? null : day.personId);
  }
  #listAddress(person: string | null) {
    const period =
      !this.#listDate() && this.periodDate ? this.periodDate : this.#url.read("period");
    this.#listPeriod = period ?? this.#listDate();
    clearManagerDay(this.#url, person, period);
  }
  #dayDialog(
    view: AttendanceDayView,
    readError: ReturnType<typeof panelReadFailure>,
    actions: ReturnType<typeof html>,
  ) {
    const day = this.#hoursDay(view);
    const leave = day?.leave;
    const pendingLeave = leave?.status === "requested";
    const leaveName = leave && absenceKindName(leave.kind);

    return html`<workforce-hours-day-dialog
      dashboard
      open
      .locale=${currentLocale()}
      .error=${this.#commands.uncertain ? t("attendance.uncertain") : (readError?.message ?? "")}
      .actionFailure=${this.#commands.uncertain}
      .canRetry=${this.#commands.retry}
      @retry-attendance-command=${() => this.#commands.retryCommand()}
      .readUnreachable=${readError?.unreachable ?? false}
      .retryRead=${() => this.#retryFailed()}
      .busy=${this.#commands.busy}
      .date=${view.date}
      .view=${view}
      .staff=${this.hours?.people ?? this.lookups?.people}
      .manager=${{
        name: this.#person(view.personId),
        viewerId: this.lookups?.viewer.personId,
        withdraw:
          this.#commands.pending || readError
            ? undefined
            : (item: CorrectionItem) => {
                this.#editedDay = this.#openedDay;
                this.#editor.withdraw(view, item);
              },
        closed: !!this.hours?.monthClose?.closedAt,
        leave: !pendingLeave && leaveName,
        pendingLeave: pendingLeave
          ? html`<article class="waiting manager" data-waiting>
              ${
                leave.kind === "holiday" || leave.kind === "sick_leave"
                  ? t(`hours.pending_${leave.kind}`)
                  : html`<h3>${hoursText(currentLocale(), "hours.pending_request")}</h3>
                      ${leaveName}`
              }
            </article>`
          : undefined,
        dateLabel: hoursDate(view.date, this.#openedDay?.periodStart),
        shifts: day?.comparison?.shifts ?? [],
        refusal:
          (this.#commands.retry && t("attendance.retry_response_message")) ||
          this.addressRefusal ||
          (!this.#editor.open && this.#commands.actionError) ||
          "",
        history:
          view.record.entries.length || view.items.length
            ? html`<wt-disclosure .heading=${t("hours.history")}
                >${managerDayHistory(view, (id) => this.#person(id), this.#openedDay?.periodStart)}</wt-disclosure
              >`
            : undefined,
        actions,
      }}
      @attendance-day-close=${this.#returnToList}
    ></workforce-hours-day-dialog>`;
  }
  async #retryFailed() {
    if (this.#commands.pending) {
      await Promise.all([this.#editor.retryRead(), this.exportError && this.#loadExportOptions()]);
      return;
    }
    await this.#commands.hold(async () => {
      await Promise.allSettled([
        this.#queries.failing("lookups") && this.#watchLookups(),
        this.#queries.failing("hours") && this.#watchHours(),
        this.dayError && this.#day(),
        this.exportError && this.#loadExportOptions(),
      ]);
    });
  }
  #hoursPending(): boolean {
    return (
      (!this.lookups && !this.#queries.failing("lookups") && !this.#queries.failing("hours")) ||
      (this.hours === null && this.hoursReading)
    );
  }

  #dayPending(): boolean {
    return this.reading && (this.view?.date !== this.date || this.view.personId !== this.personId);
  }

  override render() {
    const commands = this.#commands;
    const editor = this.#editor;
    const dayPending = !editor.open && this.#dayPending();
    const dayReadError = panelReadFailure(
      ...[this.#queries.failure("lookups"), this.#queries.failure("hours"), this.dayError].map(
        (failure) =>
          failure
            ? dashboardReadError(failure.error, t("attendance.corrections_load_failed"))
            : undefined,
      ),
    );
    const readError = panelReadFailure(
      dayReadError,
      this.exportError &&
        dashboardReadError(this.exportError.error, t("attendance_export.options_load_failed")),
    );
    const disabled = this.#blocked || editor.open || !this.lookups;
    const ownDay = !!this.view && this.view.personId === this.lookups?.viewer.personId;
    const linkedDay = this.#openedDay?.linked ? this.#openedDay : undefined;
    const editHref =
      linkedDay &&
      managerDayHref(this.#url)(linkedDay.personId, linkedDay.date, undefined, hoursTimesEditor);
    const view = this.view;
    const needsDecision = view?.items.some(
      (item) => item.status === "waiting-manager" || item.status === "disputed",
    );
    const waitingForWorker = view?.items.some((item) => item.status === "waiting-worker");
    const showDialog = !!view && !dayPending && !this.#hoursPending();
    const edit = html`<wt-button
      data-edit-day
      ?data-own-click=${!!editHref}
      variant="secondary"
      .disabled=${disabled}
      .href=${editHref}
      @click=${(event: MouseEvent) => this.#editClick(event)}
      >${t("action.edit")}</wt-button
    >`;
    const screen = html`<div class="screen" ?inert=${editor.open}>
      ${pageToast(!!this.message, this.message, () => {
        this.message = "";
      })}
      <div class="actions heading">
        <h1>${t("hours.tab")}</h1>
        ${
          this.exportOptions?.available && this.exportOptions.canExportAll
            ? html`<wt-button
                data-export
                variant="secondary"
                .disabled=${disabled || !this.hours}
                @click=${() => {
                  if (
                    this.hours &&
                    !disabled &&
                    this.isConnected &&
                    this.exportOptions?.available &&
                    this.exportOptions.canExportAll
                  )
                    this.exportOpen = true;
                }}
                >${t("attendance_export.heading")}</wt-button
              >`
            : nothing
        }
      </div>
      <div class="selectors">
        ${editor.personPicker({
          everyone: true,
          personId: this.#openedDay?.fromEveryone ? "" : this.personId,
          people: this.hours?.people ?? this.lookups?.people,
          disabled,
          select: (_, value) => this.#select(value),
        })}
        ${this.#periodControls()}
      </div>
      ${readError && !showDialog ? html`<div data-read-error>${firstReadNotice(readError.unreachable ? "unreachable" : { failed: readError.message }, readStateCopy(currentLocale()), () => this.#retryFailed(), true, commands.busy)}</div>` : nothing}
      ${!editor.open && this.#hoursPending() ? this.#hoursRead.render("loading", !readError) : nothing}
      ${
        this.lookups && this.hours
          ? html`<div>
              ${this.#listRefusals.render(showDialog ? null : this.addressRefusal, t("action.close"))}
              ${this.#hoursRecord(disabled)}
            </div>`
          : nothing
      }
      ${dayPending ? this.#dayRead.render("day-loading", !readError && !this.#hoursPending()) : nothing}
      ${
        showDialog
          ? this.#dayDialog(
              view,
              dayReadError,
              ownDay
                ? html`<wt-button data-own-hours variant="primary" .href=${ownDayAddress(view.date)}
                    >${t("hours.open_mine")}</wt-button
                  >`
                : needsDecision || this.#hoursDay(view)?.leave?.status === "requested"
                  ? html`<wt-button variant="primary" href="/approvals"
                      >${t("hours.go_to_approvals")}</wt-button
                    >`
                  : html`${edit}${
                      !waitingForWorker && view?.approval?.status === "pending"
                        ? html`<wt-button
                            data-approve-day
                            variant="primary"
                            .disabled=${disabled}
                            @click=${() => this.#approveDay(view)}
                            >${t("attendance.approve")}</wt-button
                          >`
                        : nothing
                    }`,
            )
          : nothing
      }
      ${editor.staleNotice()}
      ${!showDialog && commands.recovery ? html`<p role="status">${t(commands.uncertain ? "attendance.uncertain" : "attendance.retry_response_message")}</p>` : nothing}
      ${!showDialog && !readError && commands.uncertain ? html`<wt-button data-retry-read variant="secondary" .disabled=${commands.busy} @click=${() => void this.#editor.retryRead()}>${t("attendance.retry_read")}</wt-button>` : nothing}
      ${!showDialog && commands.retry ? html`<wt-button data-retry-command variant="primary" .disabled=${commands.busy} @click=${() => commands.retryCommand()}>${t("attendance.retry_response")}</wt-button>` : nothing}
      <dashboard-attendance-export-dialog
        mode="manager"
        .open=${this.exportOpen}
        .request=${this.request}
        .scopeKey=${`${this.#generation}`}
        .period=${this.hours?.period ?? { start: "", end: "" }}
        .people=${this.hours?.people ?? this.lookups?.people ?? []}
        .personId=${this.personId || undefined}
        @export-close=${() => {
          this.exportOpen = false;
        }}
      ></dashboard-attendance-export-dialog>
    </div>`;
    return html`${screen}
    ${editor.dialog(t("hours.tab"), { handleRetries: true, retryRead: () => this.#retryFailed() })}`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-attendance-corrections-screen": AttendanceCorrectionsScreen;
  }
}
