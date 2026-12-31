import { LitElement, html, nothing, type PropertyValues } from "lit";
import { zoneDateFormatter } from "@waitron/shared";
import { live } from "lit/directives/live.js";
import { customElement, property, state } from "lit/decorators.js";
import {
  currentLocale,
  panelReadFailure,
  readFailure,
  t as tKit,
  type CalendarViewEntry,
  type CalendarViewHost,
  type DashboardModuleContext,
  type DashboardScreenHandle,
} from "@waitron/dashboard-kit";
import {
  baseStyles,
  ListRefusalActions,
  pageTitleStyles,
  decodePathSegment,
  leaveCoordinatorFor,
  UrlStateController,
  navigationGuardFor,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import { RetryFocus } from "./retry-focus.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import "./season-painter.js";
import type { PainterNavigation } from "./season-painter.js";
import "./opening-hours-year.js";
import * as seasonLinks from "./season-edit-address.js";
import { seasonDialogTemplate, type SeasonDialog } from "./season-dialog-template.js";
import "./opening-hours-month.js";
import type { CalendarDayOpen, CalendarDaysOpen } from "./opening-hours-month.js";
import "./opening-hours-week.js";
import { weekInRange, weekMonth } from "./week-rows.js";
import "./calendar-day-box.js";
import { dayBoxActionStyles, dayBoxTemplate } from "./opening-hours-day.js";
import {
  calendarViewPath,
  hoursPath,
  openingHoursPath,
  openingHoursPathFields,
  closeLinkedPainter,
  keepPainterOrigin,
  calendarReturn,
  seasonPainterPath,
  specialDayPainterPath,
} from "./opening-hours-paths.js";
import {
  calendarSpanSwitch,
  dateFromWeek,
  dateInSpan,
  pickedInSpan,
  type CalendarSpan as View,
} from "./calendar-navigation.js";
import { openingHoursScreenStyles } from "./opening-hours-screen-styles.js";
import { CalendarNow, calendarNowStyles } from "./calendar-now.js";
import {
  CalendarSelectMode,
  calendarSelectModeStyles,
  calendarSelectionStyles,
  tickedSpecialDay,
} from "./calendar-selection.js";
import { byStart, lastDayIn, seasonOn } from "../season-rules.js";
import "./season-chips.js";
import "./special-day-painter.js";
import type { OpeningHoursMonth, OpeningHoursYear } from "../opening-hours-calendar.js";
import { HOURS_RANGE_MAX_DAYS, type HolidayFact, type LocalDate } from "../hours-types.js";
import type { SpecialDayDetail } from "../special-days.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import type { OpeningHoursApi } from "./opening-hours-client.js";
import { businessDateToday } from "./business-date.js";
import { daysBetween, isLocalDate, parseCalendarMonth, parseCalendarYear } from "../hours-rules.js";
import { browserToday } from "./hours-view.js";
import { CHANGES_LABELS, t } from "./strings.js";
import { chosenSeasonId } from "./season-choice.js";
import type { PrepStation } from "./routing-client.js";
import {
  activeStationsInOrder,
  monthWeeks,
  composeStations,
  stationShowModel,
  type StationShow,
} from "./station-show.js";
import { MonthWatch, CalendarPaint, type CalendarShow } from "./calendar-show.js";
import type { StationServiceTimes, StationsServiceTimes } from "../station-service-times.js";

const NO_STATIONS: readonly PrepStation[] = [];
/** What a painter address names, as written; `painterTarget` resolves it against the model. */
type PainterAddress = { seasonId: string; departmentId: string; zoneId: string; paint?: string };
type SpecialAddress = {
  departmentId?: string;
  specialDayId: string | null;
  date: LocalDate | null;
  to?: LocalDate | null;
  dates?: readonly LocalDate[];
};
const painterEntryKey = "openingHoursPainter";
const focusLost = () => !document.activeElement || document.activeElement === document.body;
/** The other modules' views the Calendar offers beside Opening hours, as the app worked them out. */
export type CalendarViews = {
  ctx: DashboardModuleContext;
  views: readonly CalendarViewEntry[];
};
/** The module view an address names: its id and the `<key>/<value>` pairs after it. */
type ModuleAddress = { id: string; params: Readonly<Record<string, string>> };

@customElement("dashboard-opening-hours-screen")
export class OpeningHoursScreen extends LitElement {
  static override styles = [
    baseStyles,
    ListRefusalActions.styles,
    pageTitleStyles,
    FirstListRead.styles,
    firstReadNoticeStyles,
    calendarNowStyles,
    calendarSelectionStyles,
    calendarSelectModeStyles,
    dayBoxActionStyles,
    openingHoursScreenStyles,
  ];
  @property({ attribute: false }) api!: OpeningHoursApi;
  @property({ type: Boolean }) readOnly = false;
  @property({ attribute: false }) calendar?: CalendarViews;
  @state() private moduleView?: ModuleAddress;
  private contentKey = "";
  private readonly viewHandles = new Map<string, DashboardScreenHandle>();
  @state() private model?: OpeningHoursModel;
  @state() private departmentId = "";
  @state() private view: View = "year";
  @state() private requestedYear = 0;
  @state() private pickedDate: LocalDate = "";
  @state() private yearModel?: OpeningHoursYear;
  @state() private yearReadError: ReturnType<typeof readFailure> | null = null;
  private yearDetach?: () => void;
  private watchedYear = 0;
  @state() private requestedMonth = "";
  @state() private requestedWeekDate = "";
  @state() private monthModel?: OpeningHoursMonth;
  @state() private monthReadError: ReturnType<typeof readFailure> | null = null;
  private readonly monthWatch = new MonthWatch();
  private readonly now = new CalendarNow(this);
  private readonly selection = new CalendarSelectMode(this);
  @state() private stationId = "";
  private paint = new CalendarPaint(() => this.requestUpdate());
  private get onlineLabel() {
    const painter = this.calendar?.ctx.calendarPainter?.find((p) => p.show);
    return painter ? tKit(painter.labelKey) : undefined;
  }
  @state() private show: CalendarShow = "";
  @state() private stations?: readonly PrepStation[];
  private stationsDetach?: () => void;
  private readonly stationTimesWatch = new MonthWatch();
  @state() private stationTimes?: { key: string; value: StationsServiceTimes };
  @state() private stationReadError: ReturnType<typeof readFailure> | null = null;
  #stationShow?: { inputs: readonly unknown[]; show: StationShow };
  @state() private dayBox?: CalendarDayOpen;
  /** The month read behind the Year's day box, held while that box is open. */
  @state() private boxMonth?: OpeningHoursMonth;
  private readonly boxMonthWatch = new MonthWatch();
  @state() private boxMonthError: ReturnType<typeof readFailure> | null = null;
  private weekFocus?: { date: LocalDate; navigation: number };
  private readonly endWeekFocus = () => {
    this.weekFocus = undefined;
    document.removeEventListener("focusin", this.endWeekFocus, true);
  };
  /** Counts the addresses followed, so a hand-off can tell its own navigation from any other. */
  private navigations = 0;
  private followedHref = "";
  /** The open request the box was last shown for: once that box is hidden, a content change
   *  while its close is on the way must not show it again. */
  private dayBoxPlaced?: CalendarDayOpen;
  private afterDayBox?: () => unknown;
  @state() private readError: ReturnType<typeof readFailure> | null = null;
  readonly #firstRead = new FirstListRead(
    this,
    () => !this.readError && (!this.model || (this.paint.pending && !this.monthReadError)),
    {
      locale: currentLocale,
    },
  );
  @state() private seasonDialog?: SeasonDialog;
  @state() private seasonActionError = "";
  readonly #seasonRefusals = new ListRefusalActions(this, ".title", () => {
    this.seasonActionError = "";
  });
  @state() private failedSelection?: {
    dates: readonly LocalDate[];
    failure: ReturnType<typeof readFailure>;
  };
  private detach?: () => void;
  private generation = {};
  /** Set while the address is the season painter's; the view underneath stays as it was. */
  @state() private painter?: PainterAddress;
  /** Set while the address is the special-day painter's, over the view underneath as above. */
  @state() private special?: SpecialAddress;
  private sentHolidays?: { date: LocalDate; holidays: readonly HolidayFact[] };
  @state() private holidayRead?: { month: string; holidays: readonly HolidayFact[] };
  private readonly holidayWatch = new MonthWatch();
  private baseHref?: string;
  /** The history entry this screen pushed the painter into over `base`: only from that entry
   *  does closing go back, because only there is the entry below known to be the base view. */
  private pushedPainter?: { entry: string; base: string | undefined };
  private readonly url = new UrlStateController(this, () => this.followUrl(), {
    basePath: "",
    primary: "dashboard",
    children: { "opening-hours": openingHoursPathFields },
  });
  private readonly seasonEdit = new seasonLinks.SeasonEditAddress(this.url);
  private readonly editHref = (id: string) => seasonLinks.editSeasonHref(this.baseHref, id);
  private restoreSeasonEdit() {
    if (!this.model || this.moduleView || this.overlaid() || this.seasonDialog) return;
    this.seasonDialog = this.seasonEdit.restore(this.model, this.readOnly, (message) => {
      this.seasonActionError = message;
    });
  }
  private followUrl() {
    const current = new URL(navigationGuardFor(window)?.href ?? location.href);
    if (current.href !== this.followedHref) {
      this.followedHref = current.href;
      this.seasonDialog = undefined;
      if (current.href !== this.baseHref || this.seasonActionError !== seasonLinks.editDenied)
        this.seasonActionError = "";
      this.navigations++;
    }
    if (this.url.read("dashboard") !== "opening-hours") return;
    const view = this.url.read("view");
    if (
      current.searchParams.has("station") &&
      (view === "year" || view === "month" || view === "week" || this.calendarView(view))
    ) {
      this.replaceAddress(this.calendarUrl(current.pathname));
      return;
    }
    const contentPath = this.calendarView(view)
      ? current.pathname
      : seasonLinks.calendarPath(current.pathname);
    if (contentPath !== current.pathname && (view === "season" || view === "special-day")) {
      current.pathname = contentPath;
      this.replaceAddress(current);
      return;
    }
    const contentKey = contentPath + current.search + current.hash;
    if (contentKey === this.contentKey) return this.restoreSeasonEdit();
    this.contentKey = contentKey;
    if (this.calendarView(view)) {
      this.painter = undefined;
      this.special = undefined;
      this.moduleView = { id: view!, params: this.moduleParams() };
      return;
    }
    const month = parseCalendarMonth(this.url.read("month"));
    if (month && (view === "season" || view === "special-day")) {
      this.baseHref = this.hoursUrl({ month }).href;
      this.view = "month";
      this.requestedMonth = month;
      this.departmentId = "";
      this.stationId = "";
      this.show = "";
      this.pushedPainter = undefined;
    }
    const dateBack = this.moduleView?.params.date ?? "";
    if (this.show === "online" && current.href === this.baseHref && isLocalDate(dateBack))
      this.weekFocus = { date: dateBack, navigation: this.navigations };
    this.moduleView = undefined;
    const named = {
      seasonId: this.url.read("season") ?? "",
      departmentId: this.url.read("department") ?? "",
      zoneId: this.url.read("zone") ?? "",
      paint: this.url.read("paint") ?? undefined,
    };
    const date = this.url.read("date") ?? "";
    if (view === "season") {
      this.special = undefined;
      this.painter = named;
      if (this.baseHref === undefined) this.view = "year";
      this.namePainterTarget();
      return;
    }
    if (view === "special-day") {
      const specialDayId = this.url.read("special-day") || null;
      const to = this.url.read("to") ?? "";
      const rawDates = specialDayId === null ? this.url.read("dates") : null;
      const parsed = rawDates === null ? undefined : [...new Set(rawDates.split(","))].sort();
      const dates =
        parsed === undefined
          ? undefined
          : parsed.length <= HOURS_RANGE_MAX_DAYS && parsed.every(isLocalDate)
            ? parsed
            : [];
      this.painter = undefined;
      this.special = {
        departmentId: named.departmentId || undefined,
        specialDayId,
        date: dates !== undefined ? (dates[0] ?? null) : isLocalDate(date) ? date : null,
        dates,
        to:
          dates === undefined &&
          specialDayId === null &&
          isLocalDate(date) &&
          isLocalDate(to) &&
          to > date &&
          daysBetween(date, to) < HOURS_RANGE_MAX_DAYS
            ? to
            : null,
      };
      if (this.url.read("to") !== null && this.special.to === null) {
        this.replaceAddress(this.specialUrl(this.special));
        return;
      }
      if (this.baseHref === undefined) this.view = "year";
      return;
    }
    if (view === "date") {
      void Promise.resolve(
        this.url.write(
          {
            dashboard: "opening-hours",
            view: "month",
            month: isLocalDate(date) ? date.slice(0, 7) : null,
            date: null,
            to: null,
            dates: null,
          },
          true,
        ),
      ).then(() => this.followUrl());
      return;
    }
    current.pathname = contentPath;
    const href = current.href;
    const shown: View | undefined =
      view === "year" || view === "month" || view === "week"
        ? view
        : view === "calendar" || (view === null && !this.namesWeek(new URL(href)))
          ? "year"
          : undefined;
    if (!shown) {
      this.replaceAddress(this.painterUrl(named));
      return;
    }
    this.painter = undefined;
    this.special = undefined;
    this.baseHref = href;
    this.restoreSeasonEdit();
    this.view = shown;
    this.departmentId = named.departmentId;
    this.stationId = this.url.read("station") ?? "";
    const show = this.url.read("show");
    this.show = show === "all" || show === "stations" || show === "online" ? show : "";
    this.pickedDate = isLocalDate(date) ? date : "";
    this.requestedYear = parseCalendarYear(this.url.read("year")) ?? 0;
    this.requestedMonth = month ?? "";
    const week = this.url.read("week");
    this.requestedWeekDate = isLocalDate(week) && weekInRange(week) ? week : "";
  }
  private calendarView(id: string | null) {
    return this.calendar?.views.find(({ view }) => view.id === id);
  }
  /** Every `<key>/<value>` pair of the address but `view`, read from the path itself because the
   *  URL controller reads only the keys it is configured with. */
  private moduleParams() {
    const path = new URL(navigationGuardFor(window)?.href ?? location.href).pathname;
    const parts = path.slice(openingHoursPath.length + 1).split("/");
    const params: Record<string, string> = {};
    for (let i = 0; i + 1 < parts.length; i += 2) {
      if (parts[i] === "view") continue;
      try {
        params[decodePathSegment(parts[i]!)] = decodePathSegment(parts[i + 1]!);
      } catch {
        // A malformed escape leaves that pair out, as the URL controller does with the address.
      }
    }
    return params;
  }
  private moduleToday() {
    if (this.model) return businessDateToday(this.model) || browserToday();
    return this.readError ? browserToday() : "";
  }
  private moduleMonth() {
    return (
      parseCalendarMonth(this.moduleView?.params["month"]) ??
      (this.moduleToday() || browserToday()).slice(0, 7)
    );
  }
  private openCalendarView(view: string, params: Record<string, string>, replace?: boolean) {
    if (!this.isConnected) return;
    if (view === "hours") return this.writeAddress(this.hoursUrl(params), replace);
    if (view === "season" && params["season"])
      return this.writeAddress(
        this.painterUrl({
          seasonId: params["season"],
          departmentId: params["department"] ?? "",
          zoneId: "",
        }),
        replace,
      );
    if (view === "special-day" && params["special-day"])
      return this.writeAddress(
        this.specialUrl({
          specialDayId: params["special-day"],
          departmentId: params.department,
          date: null,
        }),
        replace,
      );
    if (!this.calendarView(view)) return;
    return this.writeAddress(this.calendarUrl(calendarViewPath(view, params)), replace);
  }
  private calendarUrl(pathname: string) {
    const url = new URL(navigationGuardFor(window)?.href ?? location.href);
    url.searchParams.delete("station");
    url.pathname = pathname;
    return url;
  }
  private hoursUrl(params: Readonly<Record<string, string>>) {
    return this.calendarUrl(hoursPath(parseCalendarMonth(params["month"])));
  }
  private chooseCalendarView(id: string) {
    if (this.calendarView(id)?.view.carryMonthOnTab === false) {
      return this.openCalendarView(id, {});
    }
    const month = this.moduleView ? this.moduleView.params["month"] : this.switchMonth();
    return this.openCalendarView(id, month ? { month } : {});
  }
  /** The month the page shows: a phone's Week shows one day, whose month may not be its Monday's. */
  private switchMonth() {
    const month = this.readMonth();
    if (!month || this.view !== "week") return month;
    return this.shadowRoot?.querySelector("opening-hours-week")?.shownMonth ?? month;
  }
  private static readonly ViewHost = class implements CalendarViewHost {
    constructor(
      private readonly screen: OpeningHoursScreen,
      private readonly id: string,
    ) {}
    get month() {
      return this.screen.moduleMonth();
    }
    get today() {
      return this.screen.moduleToday();
    }
    get params() {
      const shown = this.screen.moduleView;
      return shown?.id === this.id ? shown.params : {};
    }
    get canWrite() {
      return this.screen.calendarView(this.id)?.canWrite ?? false;
    }
    readonly pickDepartment = (department: string) => {
      if (!this.screen.isConnected || this.screen.moduleView?.id !== this.id) return;
      this.screen.replaceAddress(
        this.screen.calendarUrl(calendarViewPath(this.id, { ...this.params, department })),
      );
    };
    readonly closePainter = () => this.screen.closePainter();
    readonly otherPainter: CalendarViewHost["otherPainter"] = (kind, id, departmentId) =>
      this.screen.otherPainter(kind, id, departmentId);
    readonly open: CalendarViewHost["open"] = (view, params, options) =>
      this.screen.openCalendarView(view, params, options?.replace);
  };
  private viewHandle({ view }: CalendarViewEntry) {
    let handle = this.viewHandles.get(view.id);
    if (!handle) {
      handle = view.create(this.calendar!.ctx, new OpeningHoursScreen.ViewHost(this, view.id));
      this.viewHandles.set(view.id, handle);
    }
    return handle;
  }
  private calendarHeading() {
    const views = this.calendar?.views.filter(({ view }) => !view.painterOnly) ?? [];
    const heading = html`<h1>${t("nav.calendar")}</h1>`;
    const chosen = this.moduleView?.id ?? "hours";
    return html`<div class="title">
      ${heading}
      ${
        this.moduleView
          ? nothing
          : calendarSpanSwitch(this.view, !this.model || this.overlaid(), (span) => {
              void this.switchSpan(span).finally(() => this.requestUpdate());
            })
      }
      ${
        views.length
          ? html`<wt-segmented-control
              name="calendarView"
              hide-label
              label=${t("nav.calendar")}
              data-test="calendar-switch"
              .value=${live(chosen)}
              .options=${[
                { value: "hours", label: t("opening.title") },
                ...views.map(({ view }) => ({ value: view.id, label: tKit(view.labelKey) })),
              ]}
              @wt-change=${(event: CustomEvent<{ value: string }>) => {
                event.stopPropagation();
                void this.chooseCalendarView(event.detail.value)?.finally(() =>
                  this.requestUpdate(),
                );
              }}
            ></wt-segmented-control>`
          : nothing
      }
    </div>`;
  }
  private switchSpan(span: View) {
    const shown = this.shownWeekDate();
    const week = this.shadowRoot?.querySelector("opening-hours-week");
    const date = shown
      ? dateFromWeek(
          span,
          shown,
          !!week?.narrow,
          this.pickedDate,
          this.requestedWeekDate,
          this.civilToday(),
        )
      : dateInSpan(
          this.view === "year" ? String(this.shownYear()).padStart(4, "0") : this.shownMonth(),
          this.pickedDate,
          this.civilToday(),
        );
    return this.openSpan(span, date);
  }
  private async openSpan(span: View, date: LocalDate, keepPick = true) {
    const before = this.followedHref;
    await this.url.write({
      dashboard: "opening-hours",
      view: span,
      year: span === "year" ? date.slice(0, 4) : null,
      month: span === "week" ? null : date.slice(0, 7),
      week: span === "week" ? date : null,
      date: keepPick ? (pickedInSpan(span, date, this.pickedDate) ?? null) : null,
      ...(span === "year" ? { station: null } : {}),
      to: null,
      dates: null,
    });
    this.followUrl();
    if (before !== this.followedHref) this.dropDayBox();
  }
  private moduleContent(address: ModuleAddress) {
    const entry = this.calendarView(address.id)!;
    return this.viewHandle(entry).render(!entry.canWrite);
  }
  /** Whether an address with no view names a department, zone, season or an old `?station=`, which
   *  opens the season painter rather than the Year (ruling R3). */
  private namesWeek(url: URL) {
    return (
      ["department", "zone", "season"].some((key) => this.url.read(key) !== null) ||
      url.searchParams.has("station")
    );
  }
  override connectedCallback() {
    super.connectedCallback();
    this.detach = this.api.watchOpeningHours(
      (model) => {
        if (this.failedSelection?.failure.unreachable) {
          const { dates, failure } = this.failedSelection;
          this.failedSelection = { dates, failure: { ...failure, unreachable: false } };
        }
        const first = !this.model;
        this.model = model;
        if (first) {
          this.namePainterTarget();
          this.restoreSeasonEdit();
        }
        this.readError = null;
      },
      (error) => {
        this.readError = readFailure(error, t("opening.load_error"), "");
      },
      () => {
        this.readError = null;
      },
    );
  }
  override disconnectedCallback() {
    this.detach?.();
    this.monthWatch.stop();
    this.stationsDetach?.();
    this.stationsDetach = undefined;
    this.stationTimesWatch.stop();
    this.yearDetach?.();
    this.watchedYear = 0;
    this.holidayWatch.stop();
    this.boxMonthWatch.stop();
    this.afterDayBox = undefined;
    this.endWeekFocus();
    this.generation = {};
    super.disconnectedCallback();
  }
  private department() {
    const departments = this.model?.departments ?? [];
    return (
      departments.find((d) => d.id === this.departmentId) ??
      departments.find((d) => d.active) ??
      departments[0]
    );
  }
  protected override updated(changed: PropertyValues) {
    if (
      this.dayBox &&
      (changed.has("dayBox") ||
        changed.has("monthModel") ||
        changed.has("yearModel") ||
        changed.has("boxMonth") ||
        changed.has("boxMonthError") ||
        changed.has("monthReadError") ||
        changed.has("departmentId") ||
        changed.has("stations") ||
        changed.has("stationTimes") ||
        changed.has("stationReadError"))
    )
      void this.placeDayBox();
    if (this.weekFocus) void this.focusPendingWeekDay();
  }
  protected override willUpdate(changed: PropertyValues<this>) {
    if (changed.has("readOnly")) {
      if (this.readOnly && this.seasonDialog) {
        const dialog = this.seasonDialog;
        this.seasonDialog = undefined;
        if ("edit" in dialog && dialog.edit) {
          this.seasonActionError = seasonLinks.editDenied;
          void this.updateComplete.then(() => void this.seasonEdit.close(dialog.edit));
        }
      } else if (!this.readOnly && this.seasonActionError === seasonLinks.editDenied)
        this.seasonActionError = "";
    }
    // A new list without the shown view returns to Opening hours, replacing the address naming it.
    if (changed.has("calendar") && this.moduleView && !this.calendarView(this.moduleView.id)) {
      const { params } = this.moduleView;
      this.moduleView = undefined;
      this.replaceAddress(this.hoursUrl(params));
    }
    this.now.follow(
      this.api,
      this.moduleView || this.overlaid() ? undefined : this.model,
      this.readMonth(),
      this.monthModel,
    );
    if (!this.model) return;
    this.watchYear();
    this.watchMonth();
    this.watchStations();
    this.watchStationTimes();
    this.paint.follow(
      this.shownGroup() === "online" && !this.moduleView ? this.monthModel : undefined,
      this.calendar?.ctx,
      this.model.departments,
    );
    this.watchHolidays();
    this.watchBoxMonth();
  }
  private civilToday() {
    if (!this.model?.clockReadable) return "";
    try {
      const parts = zoneDateFormatter(this.model.businessDayClock.timeZone).formatToParts(
        new Date(),
      );
      const part = (name: string) => parts.find(({ type }) => type === name)!.value;
      return `${part("year").padStart(4, "0")}-${part("month")}-${part("day")}`;
    } catch {
      return "";
    }
  }
  private shownYear() {
    if (this.view !== "year" || !this.model) return 0;
    return this.requestedYear || Number((this.civilToday() || browserToday()).slice(0, 4));
  }
  private async jumpToToday(event: Event) {
    event.stopPropagation();
    const date = this.civilToday() || browserToday();
    const view = this.view;
    if (view !== "year" || this.shownYear() !== Number(date.slice(0, 4)) || this.pickedDate)
      await this.openSpan(view, date, false);
    else this.requestUpdate();
    await this.updateComplete;
    if (view === "year") this.shadowRoot?.querySelector("opening-hours-year")?.scrollToToday(date);
    if (view === "month")
      this.shadowRoot?.querySelector("opening-hours-month")?.scrollToToday(date);
  }
  private watchYear() {
    const year = this.shownYear();
    if (year === this.watchedYear) return;
    this.yearDetach?.();
    this.yearDetach = undefined;
    this.watchedYear = year;
    this.yearReadError = null;
    // The last year stays drawn until the next one arrives, so the pressed ‹ or › keeps focus.
    if (!year) {
      this.yearModel = undefined;
      return;
    }
    const current = () => this.isConnected && this.watchedYear === year;
    this.yearDetach = this.api.watchYear(
      year,
      (model) => {
        if (!current()) return;
        this.yearModel = model;
        this.yearReadError = null;
      },
      (error) => {
        if (!current()) return;
        this.yearReadError = readFailure(error, t("opening.load_error"), "");
        if (this.yearModel?.year !== year) this.yearModel = undefined;
      },
      () => {
        if (current()) this.yearReadError = null;
      },
    );
  }
  private shownMonth() {
    if (!this.model || this.view !== "month") return "";
    if (this.requestedMonth) return this.requestedMonth;
    const today = businessDateToday(this.model);
    return (today || browserToday()).slice(0, 7);
  }
  private shownWeekDate() {
    if (!this.model || this.view !== "week") return "";
    return this.requestedWeekDate || businessDateToday(this.model) || browserToday();
  }
  private readMonth() {
    if (this.view === "week") {
      const date = this.shownWeekDate();
      return date ? weekMonth(date) : "";
    }
    return this.shownMonth();
  }
  private watchMonth() {
    this.monthWatch.follow(this.readMonth(), (month) => {
      this.monthReadError = null;
      if (!month) {
        this.monthModel = undefined;
        return undefined;
      }
      return this.api.watchMonth(
        month,
        (model) => {
          this.monthModel = model;
          this.monthReadError = null;
        },
        (error) => {
          this.monthReadError = readFailure(error, t("opening.load_error"), "");
          if (this.monthModel?.month !== month) this.monthModel = undefined;
        },
        () => {
          this.monthReadError = null;
        },
      );
    });
  }
  private stationsWanted() {
    return (
      !this.moduleView && (this.view === "month" || this.view === "week" || Boolean(this.dayBox))
    );
  }
  private watchStations() {
    if (!this.stationsWanted()) {
      this.stationsDetach?.();
      this.stationsDetach = undefined;
      return;
    }
    if (this.stationsDetach) return;
    this.stationsDetach = this.api.watchStations(
      (stations) => {
        this.stations = activeStationsInOrder(stations);
      },
      () => {
        this.stations ??= [];
      },
      () => {},
    );
  }
  private shownStation() {
    if (this.view === "year" || !this.stationId || !this.stationsWanted()) return undefined;
    return this.stations?.find((station) => station.id === this.stationId);
  }
  /** Whether the address names a station the list, not yet read, may hold. */
  private stationListPending() {
    return this.stationId !== "" && this.stationsWanted() && this.stations === undefined;
  }
  private shownGroup(): CalendarShow {
    if (this.show === "online")
      return this.view !== "year" && this.onlineLabel && !this.stationId ? "online" : "";
    if (
      this.view === "year" ||
      !this.stationsWanted() ||
      this.shownStation() ||
      !this.stations?.length
    )
      return "";
    return this.show;
  }
  private watchStationTimes() {
    const station = this.shownStation();
    const group = this.shownGroup();
    const month = this.boxMonthNeeded() || this.readMonth();
    const target =
      station?.id ||
      (group && group !== "online"
        ? `show:${group}`
        : this.dayBox && this.stations?.length
          ? "box:stations"
          : "");
    const key = target && month ? `${target} ${monthWeeks(month).join(" ")}` : "";
    this.stationTimesWatch.follow(key, () => {
      this.stationReadError = null;
      if (!target) return undefined;
      const [from, to] = monthWeeks(month);
      const current = () => this.stationTimesWatch.month === key;
      const apply = (value: StationsServiceTimes) => {
        if (!current()) return;
        this.stationTimes = { key, value };
        this.stationReadError = null;
      };
      const failed = (error: unknown) => {
        if (current())
          this.stationReadError = readFailure(
            error,
            t(station ? "prep.times.load_error" : "opening.stations_load_error"),
            "",
          );
      };
      const recovered = () => {
        if (current()) this.stationReadError = null;
      };
      return station
        ? this.api.watchStationTimes(
            station.id,
            from,
            to,
            (value) => apply({ [station.id]: value }),
            failed,
            recovered,
          )
        : this.api.watchStationsTimes(from, to, apply, failed, recovered);
    });
  }
  /** What the Month and the Week draw for the shown station: the same object while every one of
   *  `inputs` is unchanged, so a view does not take it for a new station. */
  private stationShow(): StationShow | undefined {
    const station = this.shownStation();
    const group = this.shownGroup();
    if (group === "online") return undefined;
    if (!station && !this.stationListPending() && !group) return undefined;
    const times =
      this.stationTimes?.key === this.stationTimesWatch.month ? this.stationTimes.value : undefined;
    const meta = this.monthModel;
    const inputs = [
      this.stationId,
      group,
      group ? this.stations : undefined,
      station?.id,
      station?.name,
      station?.colour,
      times,
      meta,
      this.readMonth(),
      this.model,
    ];
    const held = this.#stationShow;
    if (held && held.inputs.every((input, index) => input === inputs[index])) return held.show;
    const show: StationShow = station
      ? this.composeStation(station, times?.[station.id], meta)
      : group
        ? composeStations(
            this.showStations(),
            this.model!.departments,
            this.readMonth(),
            group,
            times,
            meta,
          )
        : { id: this.stationId, state: "loading" };
    this.#stationShow = { inputs, show };
    return show;
  }
  private composeStation(
    station: PrepStation,
    times: StationServiceTimes | undefined,
    meta: OpeningHoursMonth | undefined,
  ): StationShow {
    const { id } = station;
    if (!times || meta?.month !== this.readMonth()) return { id, state: "loading" };
    const shown = stationShowModel(meta, times, station);
    return shown ? { id, state: "ready", ...shown } : { id, state: "loading" };
  }
  private boxMonthNeeded() {
    if (this.view !== "year" || this.moduleView || !this.dayBox) return "";
    return this.dayBox.date.slice(0, 7);
  }
  private watchBoxMonth() {
    this.boxMonthWatch.follow(this.boxMonthNeeded(), (month) => {
      this.boxMonth = undefined;
      this.boxMonthError = null;
      if (!month) return undefined;
      return this.api.watchMonth(
        month,
        (model) => {
          this.boxMonth = model;
          this.boxMonthError = null;
        },
        (error) => {
          this.boxMonthError = readFailure(error, t("opening.load_error"), "");
        },
        () => {
          this.boxMonthError = null;
        },
      );
    });
  }
  /** The public holidays this screen already holds for `date`'s month, or none when it holds no
   *  read covering it. */
  private heldHolidays(date: LocalDate): readonly HolidayFact[] | undefined {
    const month = date.slice(0, 7);
    if (this.sentHolidays?.date === date) return this.sentHolidays.holidays;
    if (this.monthModel?.month === month)
      return this.monthModel.days.flatMap((day) => day.holidays);
    if (this.yearModel?.year === Number(date.slice(0, 4)))
      return this.yearModel.days.flatMap((day) => day.holidays);
    if (this.holidayRead?.month === month) return this.holidayRead.holidays;
    return undefined;
  }
  /** A new special day on a date opens pre-filled only if its holidays are known as it opens, so
   *  on an address alone (a reload, Back or Forward) the date's month is read for them. */
  private holidayMonthNeeded() {
    const date = this.special?.specialDayId === null ? this.special.date : null;
    if (!date || this.sentHolidays?.date === date) return "";
    const month = date.slice(0, 7);
    if (this.monthWatch.month === month && !this.monthReadError) return "";
    if (this.watchedYear === Number(date.slice(0, 4)) && !this.yearReadError) return "";
    return month;
  }
  private watchHolidays() {
    this.holidayWatch.follow(this.holidayMonthNeeded(), (month) => {
      if (!month) return undefined;
      const settled = (holidays: readonly HolidayFact[]) => {
        if (this.holidayWatch.month === month) this.holidayRead = { month, holidays };
      };
      return this.api.watchMonth(
        month,
        (model) => settled(model.days.flatMap((day) => day.holidays)),
        // A failed read opens the day unfilled rather than not at all.
        () => {
          if (this.holidayRead?.month !== month) settled([]);
        },
        () => {},
      );
    });
  }
  private readonly areaWrites = {
    saveHolidayArea: (areaKey: string) => this.api.specialDays.saveHolidayArea(areaKey),
    rereadWatches: () => this.api.rereadWithSpecialDays(),
  };
  private async writeAddress(url: URL, replace = false) {
    const generation = this.generation;
    const view = this.view;
    const painter = this.painter;
    const special = this.special;
    const guard = navigationGuardFor(window);
    if (guard) {
      await guard.write(url, replace);
      if (this.isConnected && generation === this.generation) this.followUrl();
      return;
    }
    const proceed = () => {
      if (
        !this.isConnected ||
        generation !== this.generation ||
        this.view !== view ||
        this.painter !== painter ||
        this.special !== special
      )
        return;
      if (replace) history.replaceState(history.state, "", url);
      else history.pushState(history.state, "", url);
      this.followUrl();
    };
    const coordinator = leaveCoordinatorFor(this);
    if (coordinator)
      await coordinator.request({
        scopes: "all",
        reason: "navigation",
        proceed,
      });
    else proceed();
  }
  /** Rewrites the address in place without the leave question: the painter keeps its draft across
   *  a department switch, and a guarded write would offer to discard it. */
  private replaceAddress(url: URL) {
    const guard = navigationGuardFor(window);
    if (guard) {
      if (leaveCoordinatorFor(this)?.isDirty()) guard.rewrite(url);
      else void guard.write(url, true);
      return;
    }
    history.replaceState(history.state, "", url);
    this.followUrl();
  }
  private painterMonth(view: "season" | "special-day") {
    if (this.moduleView) return this.moduleMonth();
    return this.url.read("view") === view ? parseCalendarMonth(this.url.read("month")) : null;
  }
  private painterUrl({ seasonId, departmentId, zoneId, paint }: PainterAddress) {
    const url = new URL(navigationGuardFor(window)?.href ?? location.href);
    url.pathname = seasonPainterPath({
      seasonId,
      departmentId,
      zoneId,
      month: this.painterMonth("season"),
      paint,
    });
    url.searchParams.delete("station");
    return url;
  }
  private withCalendarOrigin(destination: URL) {
    return this.baseHref && !this.overlaid() && !this.moduleView
      ? keepPainterOrigin(destination, new URL(this.baseHref))
      : destination;
  }
  private onlineUrl(kind: "season" | "special-day", id: string, press?: CalendarDayOpen) {
    const painter = this.calendar!.ctx.calendarPainter!.find((p) => p.show)!;
    const { date, departmentId } = press ?? {};
    const path = painter.path({ kind, id, month: this.readMonth(), date, departmentId });
    return this.withCalendarOrigin(this.calendarUrl(path));
  }
  private seasonWeekUrl(seasonId: string) {
    if (this.shownGroup() === "online") return this.onlineUrl("season", seasonId);
    const department = this.department();
    return this.withCalendarOrigin(
      this.painterUrl({
        seasonId,
        departmentId: department?.active ? department.id : "",
        zoneId: "",
      }),
    );
  }
  private readonly weekHref = (seasonId: string) => this.seasonWeekUrl(seasonId).href;
  private async openPainter(seasonId: string) {
    const wasOpen = this.overlaid();
    await this.writeAddress(this.seasonWeekUrl(seasonId));
    this.markPushedPainter(wasOpen);
  }
  private overlaid() {
    return this.painter !== undefined || this.special !== undefined;
  }
  private specialUrl(address: SpecialAddress) {
    return this.calendarUrl(
      specialDayPainterPath({ ...address, month: this.painterMonth("special-day") }),
    );
  }
  private async openSpecialPainter(address: SpecialAddress, holidays: readonly HolidayFact[] = []) {
    if (!this.isConnected || this.readOnly || this.overlaid()) return;
    this.sentHolidays = address.date ? { date: address.date, holidays } : undefined;
    await this.writeAddress(this.withCalendarOrigin(this.specialUrl(address)));
    this.markPushedPainter(false);
  }
  private markPushedPainter(wasOpen: boolean) {
    if (wasOpen || !this.isConnected || !this.overlaid()) return;
    const guard = navigationGuardFor(window);
    let entry: string;
    if (guard) {
      const { epoch, index } = guard.position;
      entry = `${epoch}:${index}`;
    } else {
      entry = crypto.randomUUID();
      history.replaceState(
        { ...Object(history.state), [painterEntryKey]: entry },
        "",
        location.href,
      );
    }
    this.pushedPainter = { entry, base: this.baseHref };
  }
  private atPushedPainter() {
    const pushed = this.pushedPainter;
    if (!pushed || pushed.base !== this.baseHref) return false;
    const guard = navigationGuardFor(window);
    if (!guard) return Object(history.state)[painterEntryKey] === pushed.entry;
    const { epoch, index } = guard.position;
    return `${epoch}:${index}` === pushed.entry;
  }
  private refusePainter(message: string) {
    const destination = calendarReturn(this.baseHref);
    void this.writeAddress(destination, true).then(() => {
      this.seasonActionError = message;
    });
  }
  private painterTarget(model: OpeningHoursModel, named: PainterAddress) {
    const active = model.departments.filter((department) => department.active);
    const department = active.find((candidate) => candidate.id === named.departmentId) ?? active[0];
    return {
      ...named,
      seasonId: chosenSeasonId(model.seasons, model.currentSeasonId, named.seasonId),
      departmentId: department?.id ?? "",
      zoneId: department?.zones.find((zone) => zone.id === named.zoneId)?.id ?? "",
    };
  }
  /** Puts what the painter shows in the address when it names a season, department or zone it
   *  cannot show. Only on arrival: a refresh that removes the shown season is the painter's to tell. */
  private namePainterTarget() {
    const named = this.painter;
    if (!named || !this.model) return;
    const target = this.painterTarget(this.model, named);
    if (named.seasonId && target.seasonId !== named.seasonId) {
      this.painter = undefined;
      this.refusePainter(t("season.not_found"));
      return;
    }
    if (
      target.seasonId !== named.seasonId ||
      target.departmentId !== named.departmentId ||
      target.zoneId !== named.zoneId
    )
      this.replaceAddress(this.painterUrl(target));
  }
  /** A painter the screen has already let go of may still finish an update and announce it. */
  private currentPainter(event: Event) {
    return (
      this.isConnected &&
      this.overlaid() &&
      event.currentTarget ===
        this.shadowRoot?.querySelector(this.painter ? "season-painter" : "special-day-painter")
    );
  }
  private closePainter() {
    const current = new URL(navigationGuardFor(window)?.href ?? location.href);
    const pushed = this.atPushedPainter();
    this.pushedPainter = undefined;
    if (pushed) history.back();
    else if (!closeLinkedPainter(current, (destination) => this.replaceAddress(destination)))
      this.replaceAddress(new URL(this.baseHref ?? hoursPath(), location.href));
  }
  private otherPainter(kind: "season" | "special-day", id: string, departmentId?: string) {
    const painters = this.calendar?.ctx.calendarPainter;
    if (!painters?.length || !id) return;
    return [
      { id: "hours", label: t("opening.title") },
      ...painters.map((alternate) => ({
        id: alternate.id,
        label: tKit(alternate.labelKey),
        open: () => {
          const special = this.shadowRoot?.querySelector("special-day-painter");
          const path = alternate.path({
            kind,
            id,
            departmentId: special?.departmentId || departmentId,
            month: this.painterMonth(kind) ?? this.moduleMonth(),
          });
          const current = new URL(navigationGuardFor(window)?.href ?? location.href);
          const base = current.searchParams.has("back")
            ? current
            : new URL(this.baseHref ?? hoursPath(), current);
          const destination = keepPainterOrigin(new URL(path, current), base);
          if (destination.origin === current.origin) void this.writeAddress(destination, true);
        },
      })),
    ];
  }
  /** The painter is given what the address names, not what that resolves to, so that when a
   *  refresh removes it the painter sees it go and tells (ruling R11). */
  private seasonPainter() {
    const named = this.painter;
    if (!named || !this.model) return nothing;
    return html`<season-painter
      .open=${true}
      .api=${this.api}
      .model=${this.model}
      .seasonId=${named.seasonId}
      .otherView=${this.otherPainter("season", named.seasonId, named.departmentId)}
      .departmentId=${named.departmentId}
      .zoneId=${named.zoneId}
      .initialPeriodId=${named.paint ?? ""}
      .readOnly=${this.readOnly}
      @painter-navigate=${(event: CustomEvent<PainterNavigation>) => {
        event.stopPropagation();
        if (!this.currentPainter(event)) return;
        const { seasonId, departmentId, zoneId } = event.detail;
        this.replaceAddress(this.painterUrl({ seasonId, departmentId, zoneId: zoneId ?? "" }));
      }}
      @painter-close=${(event: Event) => {
        event.stopPropagation();
        if (this.currentPainter(event)) this.closePainter();
      }}
      @season-week-saved=${(event: CustomEvent<{ clean: boolean }>) => {
        event.stopPropagation();
        if (this.currentPainter(event) && event.detail.clean) this.closePainter();
      }}
    ></season-painter>`;
  }
  private specialPainter() {
    const address = this.special;
    if (!address || !this.model) return nothing;
    const { specialDayId, date } = address;
    const held = date ? this.heldHolidays(date) : [];
    // Only a new day's opening depends on them: they decide its pre-filled name.
    if (held === undefined && specialDayId === null) return nothing;
    const holidays = [
      ...(held ?? []),
      ...(this.monthModel?.days.flatMap((day) => day.holidays) ?? []),
      ...(this.yearModel?.days.flatMap((day) => day.holidays) ?? []),
    ];
    return html`<special-day-painter
      .open=${true}
      .api=${this.api}
      .model=${this.model}
      .specialDayId=${specialDayId}
      .departmentId=${address.departmentId ?? ""}
      .otherView=${this.otherPainter("special-day", specialDayId ?? "", address.departmentId)}
      .date=${specialDayId === null ? date : null}
      .lastDate=${specialDayId === null ? (address.to ?? null) : null}
      .initialDates=${specialDayId === null ? (address.dates ?? null) : null}
      .addDate=${specialDayId === null ? null : date}
      .holidays=${holidays}
      .readOnly=${this.readOnly}
      @special-day-unavailable=${(event: CustomEvent<string>) => {
        if (this.currentPainter(event)) this.refusePainter(event.detail);
      }}
      @special-day-saved=${(event: CustomEvent<{ detail: SpecialDayDetail; clean: boolean }>) => {
        event.stopPropagation();
        if (!this.currentPainter(event)) return;
        this.selection.clear();
        if (event.detail.clean) this.closePainter();
        else if (this.special?.specialDayId === null)
          this.replaceAddress(
            this.specialUrl({ specialDayId: event.detail.detail.id, date: null }),
          );
      }}
      @special-day-navigate=${(event: CustomEvent<{ specialDayId: string }>) => {
        event.stopPropagation();
        if (this.currentPainter(event))
          this.replaceAddress(
            this.specialUrl({ specialDayId: event.detail.specialDayId, date: null }),
          );
      }}
      @special-day-deleted=${(event: Event) => {
        // The painter closes itself next, and its painter-close closes the address.
        event.stopPropagation();
      }}
      @painter-close=${(event: Event) => {
        event.stopPropagation();
        if (this.currentPainter(event)) this.closePainter();
      }}
    ></special-day-painter>`;
  }
  private seasonChips() {
    const seasons = byStart(this.model?.seasons ?? []);
    const year =
      this.view === "year"
        ? String(this.shownYear()).padStart(4, "0")
        : this.switchMonth().slice(0, 4);
    return seasons.map((s) => ({ ...s, lastDay: lastDayIn(year, seasons, s.startsOn) }));
  }
  private calendarHeader() {
    const model = this.model!;
    const group = this.shownGroup();
    const department = this.view !== "year" && group === "" ? this.departmentId : "";
    const stationsOnly = group === "stations" || !!this.shownStation();
    const today = this.civilToday();
    return html`<div slot="calendar-header">
        ${this.#seasonRefusals.render(seasonLinks.seasonNotice(this.seasonActionError), t("venue.close_notice"))}
        ${this.now.render(model, department, stationsOnly)}
        <season-chips
          .year=${this.view === "year"}
          .editHref=${this.editHref}
          .weekHref=${this.weekHref}
          .seasons=${this.seasonChips()}
          .currentSeason=${today ? (seasonOn(model.seasons, today)?.id ?? "") : ""}
          .readOnly=${this.readOnly}
          @season-week-open=${this.openSeasonWeek}
          @season-edit=${this.openSeasonDialog}
          @season-delete=${this.openSeasonDialog}
        ></season-chips>
        ${this.selection.hint()}
      </div>
      ${this.readOnly ? nothing : this.selection.toggle(() => this.dropDayBox())}`;
  }
  private openSeasonWeek(event: CustomEvent<{ seasonId: string }>) {
    event.stopPropagation();
    if (!this.isConnected || this.painter) return;
    void this.openPainter(event.detail.seasonId);
  }
  private openSeasonDialog(event: CustomEvent<{ seasonId: string }>) {
    event.stopPropagation();
    const { seasonId } = event.detail;
    if (this.readOnly || this.overlaid() || this.seasonDialog || !this.model) return;
    const season = this.seasonChips().find((entry) => entry.id === seasonId);
    if (seasonId && !season) return;
    if (event.type === "season-delete") {
      if (!season || this.model.seasons.length < 2) return;
      this.seasonDialog = { delete: season };
    } else if (seasonId) void this.seasonEdit.open(seasonId).then(() => this.followUrl());
    else this.seasonDialog = { edit: seasonId };
    this.seasonActionError = "";
  }
  private async closeSeasonDialog(event: Event) {
    event.stopPropagation();
    const dialog = this.seasonDialog;
    if (!dialog) return;
    const deleted = event.type === "season-deleted" || event.type === "season-delete-missing";
    if (event.type === "season-delete-missing")
      this.seasonActionError = (event as CustomEvent<{ message: string }>).detail.message;
    this.seasonDialog = undefined;
    await this.updateComplete;
    if ("edit" in dialog && dialog.edit) await this.seasonEdit.close(dialog.edit);
    if (deleted || event.type === "seasons-saved") this.api.rereadWatches();
    this.shadowRoot!.querySelector("season-chips")?.focusSeason(
      "edit" in dialog ? dialog.edit : deleted ? "" : dialog.delete.id,
    );
  }
  private openTicks = async (dates: readonly LocalDate[]) => {
    const current = () => this.selection.ticks?.dates === dates && !this.moduleView;
    const args = [this.api, dates[0]!, this.monthModel, this.yearModel] as const;
    const id =
      dates.length === 1
        ? await tickedSpecialDay(...args).catch(async (error: unknown) => {
            if (!current()) return;
            this.failedSelection = {
              dates,
              failure: readFailure(error, t("calendar.selection_read_error"), ""),
            };
            await this.updateComplete;
            if (current())
              this.shadowRoot
                ?.querySelector("[data-first-read-failed]")
                ?.scrollIntoView({ block: "nearest" });
          })
        : null;
    const address = { specialDayId: id ?? null, date: null, dates: id ? undefined : dates };
    if (id !== undefined && current()) {
      this.failedSelection = undefined;
      await this.openSpecialPainter(address);
    }
  };
  private openDays(event: CustomEvent<CalendarDaysOpen>) {
    event.stopPropagation();
    const { date, dates } = event.detail;
    const read = this.view === "year" ? this.yearModel : this.monthModel;
    const days = read?.days ?? [];
    const specialDayId =
      dates.length === 1 ? (days.find((day) => day.date === date)?.specialDay?.id ?? null) : null;
    const holidays = days.flatMap((day) => day.holidays);
    const from = dates[0]!;
    const to = dates.at(-1)!;
    const contiguous = daysBetween(from, to) === dates.length - 1;
    const open = () =>
      specialDayId
        ? this.openSpecialPainter({ specialDayId, date: null })
        : this.openSpecialPainter(
            {
              specialDayId: null,
              date: from,
              to: contiguous ? to : null,
              dates: contiguous ? undefined : dates,
            },
            holidays,
          );
    const box = this.shadowRoot?.querySelector("calendar-day-box");
    if (this.dayBox && this.dayBoxPlaced === this.dayBox && box?.shown) {
      this.afterDayBox = open;
      box.hide();
      return;
    }
    this.dayBox = undefined;
    this.dayBoxPlaced = undefined;
    this.afterDayBox = undefined;
    void open();
  }
  private openDayBox(event: CustomEvent<CalendarDayOpen>) {
    event.stopPropagation();
    this.afterDayBox = undefined;
    if (this.shownGroup() === "online") {
      const day = this.monthModel?.days.find((d) => d.date === event.detail.date);
      if (day?.specialDay)
        void this.writeAddress(this.onlineUrl("special-day", day.specialDay.id, event.detail));
      else if (day?.seasonId)
        void this.writeAddress(this.onlineUrl("season", day.seasonId, event.detail));
      return;
    }
    this.pickedDate = event.detail.date;
    void this.url.write(
      {
        date: this.pickedDate,
        year: this.shownYear() ? String(this.shownYear()).padStart(4, "0") : null,
        month: this.view === "year" ? this.requestedMonth || null : this.shownMonth() || null,
        week: this.shownWeekDate() || null,
      },
      true,
    );
    this.followUrl();
    this.dayBox = event.detail;
  }
  private async placeDayBox(layoutChanged = false) {
    const open = this.dayBox;
    const calendar = this.shadowRoot?.querySelector<LitElement>(
      "opening-hours-month, opening-hours-year, opening-hours-week",
    );
    await calendar?.updateComplete;
    await this.shadowRoot?.querySelector("calendar-day-box")?.updateComplete;
    if (!this.isConnected || this.dayBox !== open || !open) return;
    const returnTo = open.returnTo();
    const anchor = open.anchor ?? returnTo;
    const box = this.shadowRoot?.querySelector("calendar-day-box");
    if (!anchor || !returnTo || !box) {
      this.dayBox = undefined;
      return;
    }
    if (this.dayBoxPlaced === open && !box.shown) return;
    // The pointer offset belongs to the cell before it was resized.
    if (layoutChanged) delete open.point;
    box.toolbar = calendar?.shadowRoot?.querySelector("[data-calendar-toolbar]") ?? undefined;
    box.show(anchor, open.point, returnTo, layoutChanged);
    this.dayBoxPlaced = open;
  }
  private dayBoxClosed(event: Event) {
    event.stopPropagation();
    // A close sent while another date's box waits to be shown belongs to the old box.
    if (!this.dayBox || this.dayBox.date !== this.dayBoxPlaced?.date) return;
    this.dayBox = undefined;
    this.dayBoxPlaced = undefined;
    const act = this.afterDayBox;
    this.afterDayBox = undefined;
    if (this.isConnected) act?.();
  }
  private dayBoxTemplate() {
    const open = this.dayBox;
    if (!open || this.moduleView) return nothing;
    const onYear = this.view === "year" && this.yearModel !== undefined;
    return dayBoxTemplate({
      date: open.date,
      year: onYear ? this.yearModel : undefined,
      month: onYear ? this.boxMonth : this.monthModel,
      // Month and Week announce their own read failures.
      monthError: onYear ? this.boxMonthError : null,
      departments: this.model!.departments,
      departmentId: this.departmentId,
      chosen: this.shownStation(),
      group: this.shownGroup(),
      stations: this.stations,
      stationTimes:
        this.stationTimes?.key === this.stationTimesWatch.month
          ? this.stationTimes.value
          : undefined,
      stationError: this.stationReadError,
      retry: () => this.api.rereadWatches(),
      readOnly: this.readOnly,
      close: (event) => this.dayBoxClosed(event),
      hideThen: (run) => {
        this.afterDayBox = run;
        this.shadowRoot?.querySelector("calendar-day-box")?.hide();
      },
      openSpecial: (address, holidays) => this.openSpecialPainter(address, holidays),
      specialHref: (specialDayId) =>
        this.withCalendarOrigin(this.specialUrl({ specialDayId, date: null })).href,
      seasonHref: this.weekHref,
      openSeason: (seasonId) => this.openPainter(seasonId),
      openWeek:
        this.view === "year" || this.view === "month"
          ? () => this.openWeekFromBox(open.date)
          : undefined,
      openPeriods: (href) => this.writeAddress(new URL(href, location.href)),
    });
  }
  /** Focus left on the page by the box's Open this week goes to the date's name in the Week, which
   *  draws its names only once its month read arrives. */
  private openWeekFromBox(date: LocalDate) {
    this.endWeekFocus();
    const pending = { date, navigation: this.navigations + 1 };
    this.weekFocus = pending;
    document.addEventListener("focusin", this.endWeekFocus, true);
    void Promise.resolve(
      this.url.write({
        dashboard: "opening-hours",
        view: "week",
        week: date,
        month: null,
        year: null,
        date: null,
        to: null,
        dates: null,
      }),
    ).then(() => {
      this.followUrl();
      if (this.weekFocus === pending && this.navigations !== pending.navigation)
        this.endWeekFocus();
      else void this.focusPendingWeekDay();
    });
  }
  private async focusPendingWeekDay() {
    const pending = this.weekFocus;
    if (!pending || this.navigations < pending.navigation) return;
    // The view the box sat over still holds focus until the Week replaces it.
    await this.updateComplete;
    if (this.weekFocus !== pending) return;
    if (
      this.navigations !== pending.navigation ||
      !focusLost() ||
      this.view === "year" ||
      this.moduleView ||
      this.overlaid()
    ) {
      this.endWeekFocus();
      return;
    }
    const grid = this.shadowRoot?.querySelector(
      this.view === "week" ? "opening-hours-week" : "opening-hours-month",
    );
    await grid?.updateComplete;
    const name = grid?.shadowRoot?.querySelector<HTMLElement>(
      `[data-test=day-name][data-date="${pending.date}"], td[data-date="${pending.date}"] button.day`,
    );
    if (this.weekFocus !== pending || !name) return;
    this.endWeekFocus();
    if (this.isConnected && focusLost()) name.focus();
  }
  private heldFocus(view: EventTarget | null, selector: string) {
    if (!(view instanceof LitElement) || this.shadowRoot?.activeElement !== view) return null;
    const held = view.shadowRoot?.activeElement;
    return held?.matches(selector) ? held : null;
  }
  private async openMonthFromYear(event: CustomEvent<{ date: LocalDate }>) {
    event.stopPropagation();
    const held = this.heldFocus(event.currentTarget, "[data-test=month-name]");
    await this.openSpan("month", event.detail.date);
    await this.updateComplete;
    if (held && !held.isConnected && this.isConnected && focusLost())
      this.shadowRoot
        ?.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>("[name=calendarSpan]")
        ?.focusOption("month");
  }
  private writeChanges(changes: Record<string, string | null>) {
    void Promise.resolve(this.url.write({ dashboard: "opening-hours", ...changes })).then(() =>
      this.followUrl(),
    );
  }
  private pageNotice() {
    if (this.moduleView) return nothing;
    const page =
      this.readError ??
      (this.view === "year"
        ? this.yearReadError
        : (this.monthReadError ??
          (this.shownGroup() === "online" ? this.paint.failure : null) ??
          (!this.dayBox && (this.shownStation() || this.shownGroup())
            ? this.stationReadError
            : null)));
    const selected =
      this.failedSelection?.dates === this.selection.ticks?.dates
        ? this.failedSelection
        : undefined;
    const now =
      this.shownGroup() === "stations" ||
      this.shownStation() ||
      (this.boxMonthError && this.boxMonthNeeded() === this.now.watchedMonth)
        ? undefined
        : this.now.failure;
    const failure = panelReadFailure(page ?? undefined, selected?.failure, now);
    if (!failure) return nothing;
    const dayFailure = this.boxMonthError ?? this.stationReadError;
    if (this.dayBox && failure.unreachable && dayFailure?.unreachable) return nothing;
    const hours = page ?? now;
    const detail = [hours && !hours.unreachable && hours.message, selected?.failure.message]
      .filter(Boolean)
      .join(" ");
    return firstReadNotice(
      failure.unreachable ? "unreachable" : { failed: detail },
      {
        ...readStateCopy(currentLocale()),
        connectionDetail: detail || undefined,
      },
      () => {
        if (page) this.api.rereadWithSpecialDays();
        else if (now) this.now.retry();
        return selected && this.openTicks(selected.dates);
      },
      true,
    );
  }
  private stationChangePolicy() {
    const station = this.readOnly ? this.shownStation() : undefined;
    if (!station) return nothing;
    return html`<p data-test="station-change-policy">
      ${t("prep.changes_after_sending")}: ${t(CHANGES_LABELS[station.changesAfterSending])}
    </p>`;
  }
  private showStations() {
    return (this.stationsWanted() && this.stations) || NO_STATIONS;
  }
  private stationChanged = (event: CustomEvent<{ stationId: string }>) => {
    event.stopPropagation();
    this.writeChanges({
      station: event.detail.stationId || null,
      show: null,
      department: null,
      zone: null,
    });
  };
  private departmentChanged = (event: CustomEvent<{ departmentId: string }>) => {
    event.stopPropagation();
    this.writeChanges({
      department: event.detail.departmentId || null,
      zone: null,
      station: null,
      show: null,
    });
  };
  private showChanged = (event: CustomEvent<{ show: CalendarShow }>) => {
    event.stopPropagation();
    this.writeChanges({
      show: event.detail.show || null,
      station: null,
      department: null,
      zone: null,
    });
  };
  private month() {
    return html`${this.stationChangePolicy()}
      <opening-hours-month
        .readFailed=${!!(this.monthReadError || this.stationReadError)}
        .model=${this.monthModel}
        .civilToday=${this.overlaid() ? this.civilToday() : this.now.civilToday}
        .mark=${this.now.mark}
        .month=${this.shownMonth()}
        .departmentId=${this.departmentId}
        .departments=${this.model!.departments}
        .stations=${this.showStations()}
        .station=${this.stationShow()}
        .onlineLabel=${this.onlineLabel}
        .painted=${this.paint.result}
        .show=${this.shownGroup()}
        .readOnly=${this.readOnly}
        .selection=${this.readOnly ? undefined : this.selection.ticks}
        @calendar-day-open=${this.openDayBox}
        @calendar-days-open=${this.openDays}
        @month-layout-change=${() => this.placeDayBox(true)}
        @month-today=${this.jumpToToday}
        @month-change=${(event: CustomEvent<{ month: string }>) => {
          event.stopPropagation();
          this.writeChanges({
            view: "month",
            month: event.detail.month,
            to: null,
            dates: null,
          });
        }}
        @month-department-change=${this.departmentChanged}
        @month-station-change=${this.stationChanged}
        @month-show-change=${this.showChanged}
      >
        ${this.calendarHeader()}
      </opening-hours-month>`;
  }
  /** A drawn day box would otherwise be shown again over the view a title link opens. */
  private dropDayBox() {
    const box = this.dayBox;
    this.dayBox = undefined;
    this.dayBoxPlaced = undefined;
    this.afterDayBox = undefined;
    if (box) this.shadowRoot?.querySelector("calendar-day-box")?.hide();
  }
  private week() {
    return html`${this.stationChangePolicy()}
      <opening-hours-week
        .model=${this.monthModel}
        .civilToday=${this.overlaid() ? this.civilToday() : this.now.civilToday}
        .mark=${this.now.mark}
        .date=${this.shownWeekDate()}
        .departmentId=${this.departmentId}
        .departments=${this.model!.departments}
        .stations=${this.showStations()}
        .station=${this.stationShow()}
        .onlineLabel=${this.onlineLabel}
        .painted=${this.paint.result}
        .show=${this.shownGroup()}
        .readOnly=${this.readOnly}
        .selection=${this.readOnly ? undefined : this.selection.ticks}
        @calendar-day-open=${this.openDayBox}
        @week-today=${this.jumpToToday}
        @week-change=${(event: CustomEvent<{ date: string }>) => {
          event.stopPropagation();
          this.writeChanges({ view: "week", week: event.detail.date });
        }}
        @week-department-change=${this.departmentChanged}
        @week-station-change=${this.stationChanged}
        @week-show-change=${this.showChanged}
      >
        ${this.calendarHeader()}
      </opening-hours-week>`;
  }
  constructor() {
    super();
    new RetryFocus(this);
  }
  override render() {
    return html`${this.calendarHeading()}
    ${this.pageNotice()}${
      this.moduleView && (this.model || this.readError)
        ? this.moduleContent(this.moduleView)
        : !this.model
          ? this.readError
            ? nothing
            : this.#firstRead.render("calendar-loading")
          : this.view === "year"
            ? html` <opening-hours-year
                .model=${this.yearModel}
                .year=${this.shownYear()}
                .today=${this.civilToday()}
                .readFailed=${this.yearReadError !== null}
                .areaApi=${this.areaWrites}
                .readOnly=${this.readOnly}
                .selection=${this.readOnly ? undefined : this.selection.ticks}
                @calendar-day-open=${this.openDayBox}
                @calendar-days-open=${this.openDays}
                @year-change=${(event: CustomEvent<{ year: number }>) => {
                  event.stopPropagation();
                  void Promise.resolve(
                    this.url.write({
                      dashboard: "opening-hours",
                      view: "year",
                      year: String(event.detail.year).padStart(4, "0"),
                      month: null,
                    }),
                  ).then(() => this.followUrl());
                }}
                @year-today=${this.jumpToToday}
                @year-month-open=${this.openMonthFromYear}
              >
                ${this.calendarHeader()}
              </opening-hours-year>`
            : this.view === "week"
              ? this.shownWeekDate()
                ? this.week()
                : nothing
              : this.shownMonth()
                ? this.month()
                : nothing
    }
    ${this.model && !this.readError && this.paint.pending && !this.monthReadError ? this.#firstRead.render("calendar-loading") : nothing}
    ${this.readOnly || this.moduleView ? nothing : this.selection.bar(this.openTicks)}
    ${this.dayBoxTemplate()} ${this.seasonPainter()} ${this.specialPainter()}
    ${seasonDialogTemplate(this.seasonDialog, this.model, this.api, this.closeSeasonDialog)}`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-opening-hours-screen": OpeningHoursScreen;
  }
}
