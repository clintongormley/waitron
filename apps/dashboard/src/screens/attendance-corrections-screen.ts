import { EMPTY_REQUIRED, FormFeedback } from "@waitron/ui";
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
import { formatRecentMinute, isCalendarDate, subscribeLocalDay } from "@waitron/shared";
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
} from "@waitron/dashboard-modules";
import {
  baseStyles,
  ChangeObserver,
  draftScopeFor,
  pageTitleStyles,
  periodStepper,
  periodStepperStyles,
  periodTitlePlaceholder,
  saveActionState,
  submitOnEnter,
  type DraftScope,
} from "@waitron/ui";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import "@waitron/ui/src/components/wt-card.js";
import { AttendanceExportApi } from "../api/attendance-export.js";
import "../widgets/attendance-export-dialog.js";
import { HoursApi } from "../api/hours.js";
import "../widgets/hours-record.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { AttendanceApi } from "../api/attendance.js";
import {
  attendanceDisputeStyles,
  renderDisputeComparison,
} from "./attendance-dispute-comparison.js";
import { attendanceCorrectionsStyles } from "./attendance-corrections-screen.styles.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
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
  hoursDayAddress,
  hoursTimesEditor,
  leftToBrowser,
} from "../navigation.js";
import { wallClock } from "../date-utils.js";
import {
  hoursDate,
  periodLabel,
  periodLabelCandidates,
  periodStep,
  requestedPeriodLabel,
} from "../hours-format.js";
import {
  attendanceStatus as statusLabel,
  managerAttendanceHistory,
} from "../widgets/attendance-history.js";
import "@waitron/dashboard-modules/hours-ui";
import {
  canEdit,
  canSettle,
  firstName,
  personName,
  settleCommand,
  type ApprovalDecision,
} from "@waitron/dashboard-modules/hours-ui";
import "@waitron/ui/src/components/wt-number-stepper.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-button.js";

const validCloseGrace = (value: string) => /^(?:[0-9]|10)$/.test(value);

type Entry = AttendanceDayView["record"]["entries"][number]["entry"];
type HoursDay = {
  personId: string;
  date: string;
  linked: boolean;
  requestId: string | null;
  editing: boolean;
};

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
    attendanceDisputeStyles,
    attendanceCorrectionsStyles,
    dashboardReadNoticeStyles,
    emptyReadMessageStyles,
    ListRefusalActions.styles,
  ];
  @property({ attribute: false }) request!: DashboardRequest;
  @property({ attribute: false }) liveData?: LiveData;
  @state() private lookups: AttendanceLookups | null = null;
  @state() private personId = "";
  @state() private date = "";
  @state() private hours: ManagerHours | null = null;
  @state() private closeGraceDraft: string | null = null;
  @state() private closeGraceError = "";
  @state() private savingCloseGrace = false;
  readonly #graceFeedback = new FormFeedback(this);
  #closeGraceScope?: DraftScope<string>;
  @state() private periodDate = "";
  @state() private periodFrom: ManagerHours["period"] | null = null;
  @state() private hoursReading = false;
  @state() private exportOptions: AttendanceExportOptions | null = null;
  @state() private exportOpen = false;
  @state() private exportError?: { error: unknown };
  #exportRead = 0;
  #hoursApi?: HoursApi;
  @state() private queue: CorrectionItem[] = [];
  @state() private view: AttendanceDayView | null = null;
  @state() private selectedItemId: string | null = null;
  @state() private reading = false;
  @state() private dayError: { error: unknown } | null = null;
  @state() private addressRefusal = "";
  #openedDay?: HoursDay;
  #scrollToDay = false;
  readonly #url = new UrlStateController(this, () => this.#restoreDay(), dashboardPath);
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
    viewerId: () => this.lookups?.viewer.personId,
    view: () => this.view,
    loaded: () => !!this.lookups,
    restart: () => this.#start(),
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
    const changesWorker =
      destination.pathname !== "/hours" &&
      !destination.pathname.startsWith(`/hours/person/${encodePathSegment(this.personId)}/day/`);
    return [...(editor ? [editor] : []), ...(changesWorker && exporting ? [exporting] : [])];
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }
  override disconnectedCallback(): void {
    this.#generation++;
    this.#exportRead++;
    this.#resetCloseGrace();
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
    this.#resetCloseGrace();
    void this.#loadExportOptions();
    this.#commands.reset();
    for (const slot of ["lookups", "hours"]) this.#queries.release(slot);
    this.#forgetDay();
    this.#listRefusals.clear();
    this.hours = null;
    const addressedDate = this.#url.read("dashboard") === "hours" ? this.#url.read("day") : null;
    this.periodDate = addressedDate && isCalendarDate(addressedDate) ? addressedDate : "";
    this.#scrollToDay = !!this.periodDate;
    this.periodFrom = null;
    this.hoursReading = false;
    this.#hoursApi = new HoursApi(this.request, this.liveData);
    this.#api = new AttendanceApi(this.request, this.liveData);
    this.lookups = null;
    this.view = null;
    this.queue = [];
    this.personId = "";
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
      if (!this.#editor.open) this.personId = people[0]?.personId ?? "";
    }
    this.#restoreDay();
  }
  get #personHours() {
    return this.hours?.people.find((person) => person.personId === this.personId)?.hours;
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
          this.queue = value.people.flatMap((person) => person.hours.pending.items);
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
    const step = periodStep(from, direction);
    if (!this.hours && this.periodDate === step) return null;
    return !this.hours && this.periodDate !== from.start ? from.start : step;
  }
  #period(direction: -1 | 1): void {
    const date = this.#stepDate(direction);
    if (date !== null) this.#readPeriod(date);
  }
  #currentPeriod(): void {
    if (this.#periodLocked || (this.periodDate === "" && this.hoursReading)) return;
    this.#readPeriod("");
  }
  #readPeriod(date: string): void {
    this.periodDate = date;
    this.hours = null;
    this.queue = [];
    this.#listRefusals.clear();
    this.#dropDay();
    void this.#watchHours().catch(() => undefined);
  }
  #resetCloseGrace(): void {
    this.#graceFeedback.reset();
    this.#closeGraceScope?.dispose();
    this.#closeGraceScope = undefined;
    this.closeGraceDraft = null;
    this.closeGraceError = "";
    this.savingCloseGrace = false;
  }
  #editCloseGrace(value: string, saved: number): void {
    if (this.closeGraceDraft === null) {
      this.#closeGraceScope?.dispose();
      const initial = String(saved);
      this.#closeGraceScope = draftScopeFor(this, {
        id: this,
        current: () => this.closeGraceDraft ?? initial,
        snapshot: (draft) => draft,
        equal: (a, b) => a === b,
        restore: () => {
          this.#graceFeedback.reset();
          this.closeGraceDraft = null;
          this.closeGraceError = "";
        },
      }).scope;
    }
    this.#graceFeedback.editNumber("days");
    this.closeGraceDraft = value;
    this.closeGraceError = "";
    this.#closeGraceScope?.changed();
  }
  async #saveCloseGrace(): Promise<void> {
    const draft = this.closeGraceDraft;
    const hours = this.hours;
    if (
      !hours?.monthClose?.canEdit ||
      this.#blocked ||
      this.#editor.open ||
      this.savingCloseGrace ||
      draft === null ||
      saveActionState(this.#closeGraceScope).unchanged
    )
      return;
    this.#graceFeedback.press();
    if (!validCloseGrace(draft)) {
      await this.#graceFeedback.focus(this.renderRoot.querySelector(".close-grace")!);
      return;
    }
    const api = this.#hoursApi!;
    const generation = this.#generation;
    const graceDays = Number(draft);
    this.savingCloseGrace = true;
    this.closeGraceError = "";
    try {
      await api.saveCloseGraceDays(graceDays);
    } catch (error) {
      if (generation === this.#generation) {
        this.closeGraceError = codeMessage(codeOf(error));
        this.savingCloseGrace = false;
      }
      return;
    }
    if (generation !== this.#generation) return;
    this.#closeGraceScope?.commit(draft);
    if (this.hours?.monthClose)
      this.hours = { ...this.hours, monthClose: { ...this.hours.monthClose, graceDays } };
    this.#resetCloseGrace();
    await this.#watchHours().catch(() => undefined);
  }
  #monthlyClose(disabled: boolean) {
    const close = this.hours?.monthClose;
    if (!close) return nothing;
    const instant = close.closedAt ?? close.scheduledCloseAt;
    if (instant === null && close.holidayCoverageComplete && !close.canEdit) return nothing;
    const at =
      instant && formatRecentMinute(instant, currentLocale(), { timeZone: close.timeZone });
    const grace = this.closeGraceDraft ?? String(close.graceDays);
    const check = grace ? this.#graceFeedback.checksNumber("days") : this.#graceFeedback.attempted;
    const invalid = check && !validCloseGrace(grace);
    const error = !invalid ? "" : grace ? t("hours.close_grace_invalid") : EMPTY_REQUIRED;
    const action = saveActionState(this.#closeGraceScope);
    return html`<section data-month-close aria-label=${t("hours.month_close")}>
      ${at ? html`<p>${fill(close.closedAt ? "hours.closed_at" : "hours.closes_at", { at })}</p>` : nothing}
      ${close.holidayCoverageComplete ? nothing : html`<p>${t("hours.close_holiday_coverage")}</p>`}
      ${
        !close.canEdit
          ? nothing
          : html`<div
              class="close-grace"
              @keydown=${(event: KeyboardEvent) =>
                submitOnEnter(
                  event,
                  this.renderRoot.querySelector<HTMLElement>("[data-save-close-grace]"),
                )}
            >
              <wt-number-stepper
                name="closeGraceDays"
                min="0"
                max="10"
                unit=${t("hours.close_grace_unit")}
                .decreaseLabel=${(label: string) => fill("action.decrease", { label })}
                .increaseLabel=${(label: string) => fill("action.increase", { label })}
                required
                .label=${t("hours.close_grace")}
                .value=${grace}
                @focusout=${() => this.#graceFeedback.leaveNumber("days")}
                .error=${error}
                .disabled=${disabled || this.savingCloseGrace}
                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                  event.stopPropagation();
                  this.#editCloseGrace(event.detail.value, close.graceDays);
                }}
              ></wt-number-stepper>
              <wt-form-actions .error=${this.closeGraceError}>
                <wt-button
                  data-save-close-grace
                  variant=${action.variant}
                  .disabled=${disabled || this.savingCloseGrace || action.unchanged || !!error}
                  .loading=${this.savingCloseGrace}
                  @click=${() => void this.#saveCloseGrace()}
                  >${t("action.save")}</wt-button
                >
              </wt-form-actions>
            </div>`
      }
    </section>`;
  }
  #periodControls(disabled: boolean) {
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
          candidates: periodLabelCandidates(),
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
      ${this.#monthlyClose(disabled)}
      <div class="actions">
        ${
          this.exportOptions?.available && this.exportOptions.canExportAll
            ? html`<wt-button
                data-export
                variant=${this.hours && !disabled ? "primary" : "secondary"}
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
        <wt-button
          data-hours-refresh
          variant="secondary"
          .disabled=${this.#commands.busy}
          @click=${() => void this.#editor.retryRead()}
          >${t("hours.refresh")}</wt-button
        >
      </div>`;
  }
  #hoursRecord(disabled: boolean) {
    const hours = this.#personHours;
    return html`${
      hours
        ? html`<section data-person-hours>
            <h2>${this.#person(this.personId)}</h2>
            <dashboard-hours-record
              .view=${hours}
              manager
              .dayActionLabel=${t("attendance.open_day")}
              .dayHref=${(date: string) => hoursDayAddress("hours", this.personId, date)}
              .blocked=${disabled}
              @hours-day=${(event: CustomEvent<{ date: string }>) => {
                event.stopPropagation();
                if (
                  !this.isConnected ||
                  this.#blocked ||
                  this.#editor.open ||
                  this.#personHours !== hours
                )
                  return;
                void this.#openDay(event.detail.date);
              }}
            ></dashboard-hours-record>
          </section>`
        : this.hours
          ? html`<wt-card>${emptyReadMessage(t("attendance.no_times"))}</wt-card>`
          : nothing
    }`;
  }
  #person(id: string): string {
    return personName(id, this.hours?.people, this.lookups?.people);
  }
  get #selected(): CorrectionItem | undefined {
    return this.view?.items.find((item) => item.id === this.selectedItemId);
  }
  get #blocked(): boolean {
    return this.#commands.blocked;
  }
  #select(field: "personId" | "date", value: string): void {
    this[field] = value;
    this.#listRefusals.clear();
    this.#dropDay();
  }
  #forgetDay(): void {
    this.#openedDay = undefined;
    this.#dayQueries.release("day");
    this.view = null;
    this.selectedItemId = null;
    this.reading = false;
    this.dayError = null;
  }
  #clearAddress(): void {
    this.#scrollToDay = false;
    const guard = navigationGuardFor(window);
    if (!guard) {
      void this.#url.write(clearedDayAddress, true);
      return;
    }
    const url = new URL(guard.href);
    url.pathname = "/hours";
    guard.rewrite(url);
  }
  #dropDay(): void {
    const linked = this.#openedDay?.linked;
    this.#forgetDay();
    if (linked && this.#url.read("dashboard") === "hours") this.#clearAddress();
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
        if (day.requestId !== requestId || day.editing !== editing) {
          this.#editor.close();
          this.#listRefusals.clear();
          day.requestId = requestId;
          day.editing = editing;
          this.selectedItemId = null;
          this.#restoreRequest();
          this.#restoreEdit();
          void this.#scrollIfRequested(day);
        }
        return;
      }
      this.#editor.close();
      this.#forgetDay();
    }
    if (
      (personId === null && date === null && requestId === null && !editing) ||
      !this.lookups ||
      !this.hours
    )
      return;
    const refusal = dayAddressRefusal(personId, date, this.hours.people);
    if (refusal) {
      this.addressRefusal = refusal;
      this.#clearAddress();
    } else if (personId && date) {
      this.#editor.close();
      this.#showDay(personId, date, true, requestId, editing);
    }
  }
  async #openDay(date: string): Promise<void> {
    if (!this.personId || !isCalendarDate(date)) return;
    const day = this.#openedDay;
    this.#scrollToDay = true;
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
    this.personId = personId;
    this.date = date;
    this.#openedDay = { personId, date, linked, requestId, editing };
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
        await this.#scrollIfRequested(day);
      }
    }
  }
  async #scrollIfRequested(day: HoursDay): Promise<void> {
    if (!this.#scrollToDay || !this.view) return;
    this.#scrollToDay = false;
    await this.updateComplete;
    if (this.#openedDay === day)
      this.renderRoot.querySelector("[data-day]")?.scrollIntoView({ block: "start" });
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
      url.pathname = hoursDayAddress("hours", day.personId, day.date, day.requestId);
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
  #details(event: MouseEvent, item: CorrectionItem, date: string): void {
    if (leftToBrowser(event)) return;
    event.preventDefault();
    if (this.#blocked || this.#editor.open || !this.isConnected) return;
    if (this.#url.read("dashboard") === "hours") {
      this.#listRefusals.clear();
      void this.#url.write({
        dayPerson: item.personId,
        day: date,
        request: item.id,
        hoursEdit: null,
      });
    } else {
      this.#dropDay();
      this.#showDay(item.personId, date, false);
      this.selectedItemId = item.id;
    }
  }
  #editClick(event: MouseEvent, item?: CorrectionItem): void {
    if (this.#openedDay?.linked && leftToBrowser(event)) return;
    event.preventDefault();
    if (!this.#editor.idle) return;
    if (this.#openedDay?.linked)
      void this.#editEntry.writeStep(
        hoursTimesEditor,
        { request: item?.id ?? null },
        { start: true },
      );
    else this.#edit(item);
  }
  #edit(item?: CorrectionItem): void {
    if (
      !this.isConnected ||
      this.#blocked ||
      !this.view ||
      this.view.personId === this.lookups?.viewer.personId
    )
      return;
    this.#editor.show(
      {
        view: structuredClone(this.view),
        ...(item && { item: structuredClone(item) }),
        name: firstName(this.#person(this.view.personId)),
      },
      this.renderRoot.querySelector<HTMLElement>("[data-edit-day]") ?? undefined,
    );
    this.#commands.actionError = this.#commands.reasonRefusal = "";
  }
  #canSettle(item: CorrectionItem, action: ApprovalDecision): boolean {
    return canSettle(this.lookups?.viewer.personId ?? "", this.lookups, item, action);
  }
  #settle(action: ApprovalDecision): void {
    const item = this.#selected;
    if (
      !this.isConnected ||
      !this.view ||
      this.#blocked ||
      this.#editor.open ||
      !item ||
      !this.#canSettle(item, action)
    )
      return;
    void this.#commands.send(settleCommand(this.view, item, action));
  }
  async #refresh(): Promise<void> {
    await Promise.allSettled([this.#watchHours(), this.#day()]);
  }
  #history(entry: Entry, view: AttendanceDayView) {
    const byId = new Map<string, Entry>(
      [
        ...view.record.entries.map(({ entry }) => entry),
        ...view.items.flatMap(({ history }) => history),
      ].map((entry) => [entry.entryId, entry]),
    );
    let corrected = entry;
    while (!corrected.extension?.missingEntryKind && corrected.correctsEntryId) {
      const next = byId.get(corrected.correctsEntryId);
      if (!next) break;
      corrected = next;
    }
    return managerAttendanceHistory(
      entry,
      (id) => this.#person(id),
      view.timeZone,
      this.periodFrom?.start,
      corrected.extension?.missingEntryKind ?? corrected.entryKind,
    );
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
    const selected = this.#selected;
    const editor = this.#editor;
    const dayPending = !editor.open && this.#dayPending();
    const readError = panelReadFailure(
      ...[this.#queries.failure("lookups"), this.#queries.failure("hours"), this.dayError].map(
        (failure) =>
          failure
            ? dashboardReadError(failure.error, t("attendance.corrections_load_failed"))
            : undefined,
      ),
      this.exportError &&
        dashboardReadError(this.exportError.error, t("attendance_export.options_load_failed")),
    );
    const disabled = this.#blocked || editor.open || !this.lookups;
    const ownDay = this.view?.personId === this.lookups?.viewer.personId;
    const editItem =
      selected && canEdit(this.lookups?.viewer.personId ?? "", selected) ? selected : undefined;
    const linkedDay = this.#openedDay?.linked ? this.#openedDay : undefined;
    const editHref =
      linkedDay &&
      hoursDayAddress("hours", linkedDay.personId, linkedDay.date, editItem?.id, hoursTimesEditor);
    const screen = html`<div class="screen" ?hidden=${editor.open}>
      <h1>${t("hours.tab")}</h1>
      ${this.#periodControls(disabled)}
      ${editor.picker({
        personId: this.personId,
        date: this.date,
        people: this.hours?.people ?? this.lookups?.people,
        disabled,
        openDayHref:
          this.personId && isCalendarDate(this.date)
            ? hoursDayAddress("hours", this.personId, this.date)
            : undefined,
        select: (field, value) => this.#select(field, value),
        openDay: () => void this.#openDay(this.date),
      })}
      ${readError ? html`<div data-read-error>${firstReadNotice(readError.unreachable ? "unreachable" : { failed: readError.message }, readStateCopy(currentLocale()), () => this.#retryFailed(), true, commands.busy)}</div>` : nothing}
      ${!editor.open && this.#hoursPending() ? this.#hoursRead.render("loading", !readError) : nothing}
      ${
        this.lookups && this.hours
          ? html`<div>
              ${this.#listRefusals.render(this.addressRefusal, t("action.close"))}
              ${this.#hoursRecord(disabled)}
            </div>`
          : nothing
      }
      ${(["waiting-manager", "waiting-worker", "disputed"] as const).map((status) => {
        const items = this.lookups ? this.queue.filter((item) => item.status === status) : [];
        if (!items.length) return nothing;
        const heading = statusLabel(status);
        return html`<section aria-label=${heading}>
          <h2>${heading}</h2>
          ${items.map((item) => {
            const change = item.changes[0]!;
            const date = item.date ?? wallClock(change.at, change.offsetMinutes).date;
            return html`<article>
              <p>
                <strong>${this.#person(item.personId)}</strong> ·
                ${hoursDate(date, this.periodFrom?.start)}
              </p>
              <p>${item.reason}</p>
              ${item.status === "disputed" ? renderDisputeComparison(item, date) : nothing}
              <wt-button
                data-detail
                data-own-click
                .href=${hoursDayAddress("hours", item.personId, date, item.id)}
                .disabled=${disabled}
                variant="secondary"
                @click=${(event: MouseEvent) => this.#details(event, item, date)}
                >${t("attendance.details")}</wt-button
              >
            </article>`;
          })}
        </section>`;
      })}
      ${dayPending ? this.#dayRead.render("day-loading", !readError && !this.#hoursPending()) : nothing}
      ${
        this.view && !dayPending
          ? html`<section data-day>
              <h2>
                ${this.#person(this.view.personId)} ·
                ${hoursDate(this.view.date, this.periodFrom?.start)}
              </h2>
              ${this.#listRefusals.render(editor.open ? null : commands.actionError, t("action.close"))}
              ${this.view.record.entries.length === 0 ? emptyReadMessage(t("attendance.no_times")) : nothing}
              <ul>
                ${this.view.record.entries.map((projected) => html`${this.#history(projected.entry, this.view!)}${projected.effective && projected.author.kind === "automatic" ? html`<li>${t("attendance.automatic_counted")}</li>` : nothing}${projected.confirmedByWorker ? html`<li>${t("attendance.confirmed_by_worker")}</li>` : nothing}${projected.selfApproved ? html`<li>${t("attendance.self_approved")}</li>` : nothing}`)}
              </ul>
              ${this.view.items.map(
                (item) =>
                  html`<article>
                    <p>${statusLabel(item.status)}</p>
                    <p>${item.reason}</p>
                    <ul>
                      ${item.history.map((entry) => this.#history(entry, this.view!))}
                    </ul>
                  </article>`,
              )}
              ${selected?.status === "waiting-manager" && !selected.readyToApply ? html`<p>${t("attendance.sequence_blocked")}</p>` : nothing}
              ${selected || !ownDay ? html`<div class="actions">${selected && this.#canSettle(selected, "approve") ? html`<wt-button data-approve variant="primary" .disabled=${disabled} @click=${() => this.#settle("approve")}>${t(selected.status === "disputed" ? "attendance.take_worker_time" : "attendance.approve")}</wt-button>` : nothing}${ownDay ? nothing : html`<wt-button data-edit-day ?data-own-click=${!!editHref} variant="secondary" .disabled=${disabled} .href=${editHref} @click=${(event: MouseEvent) => this.#editClick(event, editItem)}>${t("action.edit")}</wt-button>`}${selected && this.#canSettle(selected, "decline") ? html`<wt-button data-decline variant="danger" .disabled=${disabled} @click=${() => this.#settle("decline")}>${t("attendance.decline")}</wt-button>` : nothing}</div>` : nothing}
              ${ownDay ? html`<p><a data-own-hours href="/my-hours">${t("attendance.self_change")}</a></p>` : nothing}
            </section>`
          : nothing
      }
      ${editor.staleNotice()}
      ${commands.recovery ? html`<p role="status">${t(commands.uncertain ? "attendance.uncertain" : "attendance.retry_response_message")}</p>` : nothing}
      ${!readError && commands.uncertain ? html`<wt-button data-retry-read variant="secondary" .disabled=${commands.busy} @click=${() => void this.#editor.retryRead()}>${t("attendance.retry_read")}</wt-button>` : nothing}
      ${commands.retry ? html`<wt-button data-retry-command variant="primary" .disabled=${commands.busy} @click=${() => commands.retryCommand()}>${t("attendance.retry_response")}</wt-button>` : nothing}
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
    return html`${screen} ${editor.dialog(t("hours.tab"), { handleRetries: true })}`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-attendance-corrections-screen": AttendanceCorrectionsScreen;
  }
}
