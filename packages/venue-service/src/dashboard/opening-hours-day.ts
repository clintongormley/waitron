import { conjunctionList, formatTimeRange } from "@waitron/shared";
import { css, html, nothing } from "lit";
import { currentLocale, type readFailure } from "@waitron/dashboard-kit";
import { fitButtonRow, leftToBrowser } from "@waitron/ui";
import type { HolidayFact, LocalDate } from "../hours-types.js";
import { holidayDateName, holidayDateNames, holidayDisplayName } from "../holiday-naming.js";
import type { OpeningHoursMonth, OpeningHoursYear } from "../opening-hours-calendar.js";
import type { ClosedRange } from "../service-day.js";
import type { StationsServiceTimes } from "../station-service-times.js";
import { joinPlacedRanges, placeOnDay, zoneOwnHours, type Placed } from "../zone-own-hours.js";
import type { DayBoxRow } from "./calendar-day-box.js";
import type { CalendarShow } from "./calendar-show.js";
import { formatDayHeading, format, formatLocale, zoneEdgeCaption } from "./hours-view.js";
import { departmentPeriodsPath } from "./department-periods.js";
import type { MonthDepartment } from "./opening-hours-month.js";
import { stationShowModel, type ShowStation } from "./station-show.js";
import { t } from "./strings.js";

export const dayBoxActionStyles = css`
  calendar-day-box a[slot="station-action"] {
    display: inline-block;
    max-inline-size: 100%;
    font-weight: var(--wt-font-weight-bold);
  }
  calendar-day-box a.week-action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    min-block-size: var(--wt-tap-min);
    padding: var(--wt-space-2) var(--wt-space-4);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    color: var(--wt-color-text);
    font-weight: var(--wt-font-weight-bold);
    text-align: center;
    text-decoration: none;
  }
  calendar-day-box a.week-action:hover {
    border-color: var(--wt-color-primary-text);
  }
  calendar-day-box a.week-action[data-primary] {
    background: var(--wt-color-primary);
    color: var(--wt-color-on-primary);
    border-color: transparent;
  }
  calendar-day-box a.week-action[data-primary]:hover {
    background: var(--wt-color-primary-hover);
  }
`;

type Day = OpeningHoursMonth["days"][number];
type DaySource = Pick<Day, "date" | "holidays" | "seasonId"> & {
  specialDay: { name: string } | null;
};

export function daySource(day: DaySource | undefined, season: string | undefined) {
  const special = day?.specialDay?.name;
  const holiday = day && holidayDateName(day.holidays, day.date, "", currentLocale());
  const specialIsHoliday =
    Boolean(special) &&
    day?.holidays.some(
      (fact) =>
        fact.date === day.date &&
        (fact.name === special ||
          fact.englishName === special ||
          holidayDisplayName(fact, "eu") === special ||
          holidayDisplayName(fact, "gl") === special ||
          holidayDisplayName(fact, "ca") === special),
    );
  const name = specialIsHoliday ? "" : (holiday ?? "");
  return {
    name,
    nameKind: name ? ("holiday" as const) : ("" as const),
    line: special ?? (season ? format("day.standard", { season }) : ""),
  };
}

export interface OpeningHoursDay {
  name: string;
  nameKind: "holiday" | "";
  line: string;
  rows: DayBoxRow[];
}

/** Names for the read's ids, from the host's department list; an id the list lacks reads "". */
export interface MonthNames {
  name(id: string): string;
  station(id: string): boolean;
  period(id: string): { name: string; colour?: string };
}

export function monthNames(departments: readonly MonthDepartment[]): MonthNames {
  const named = new Map<string, string>(
    departments.flatMap((d) => [
      [d.id, d.name] as const,
      ...d.zones.map((z) => [z.id, z.name] as const),
    ]),
  );
  const periods = new Map(departments.flatMap((d) => d.periods.map((p) => [p.id, p] as const)));
  return {
    name: (id) => named.get(id) ?? "",
    station: (id) => departments.some((d) => d.id === id && d.station),
    period: (id) => periods.get(id) ?? { name: "" },
  };
}

/** `departmentId` when `day`'s read carries it, else "" for every department. */
export function chosenDepartment(day: Day, departmentId: string): string {
  return day.departments.some((d) => d.departmentId === departmentId) ? departmentId : "";
}

export interface DayNameLine {
  name: string;
  kind: "special" | "holiday" | "";
}

/** A date's names as the Month and the Week write them: its special day's, left out when it is the
 *  holiday's, then its holiday's. */
export function dayNameLines(day: DaySource): DayNameLine[] {
  const holiday = holidayDateName(day.holidays, day.date, "", currentLocale());
  const special = day.specialDay?.name ?? "";
  return [
    ...(special && !holidayDateNames(day.holidays, day.date).includes(special)
      ? [{ name: special, kind: "special" as const }]
      : []),
    ...(holiday ? [{ name: holiday, kind: "holiday" as const }] : []),
  ];
}

export function openingHoursDay(
  day: Day,
  seasons: OpeningHoursMonth["seasons"],
  departments: readonly MonthDepartment[],
  departmentId: string,
): OpeningHoursDay {
  const season = seasons.find(({ id }) => id === day.seasonId)?.name;
  const names = monthNames(departments);
  const chosen = chosenDepartment(day, departmentId);
  const rows = day.departments
    .filter((d) => !chosen || d.departmentId === chosen)
    .flatMap((read) => {
      const name = names.name(read.departmentId);
      const rows: DayBoxRow[] = [
        { name, text: openHoursText(read.ranges.map(placeOnDay(day))), strong: true },
      ];
      const matching: string[] = [];
      for (const zone of read.zones) {
        const zoneName = names.name(zone.zoneId);
        const own = zoneOwnHours(read.ranges, zone.closed, day);
        if (own.closed.length) rows.push({ name: zoneName, text: zoneHoursText(own) });
        else if (zoneName) matching.push(zoneName);
      }
      if (matching.length)
        rows[0]!.note = format("day.matching_zones", {
          zones: conjunctionList(matching, formatLocale()),
          department: name,
        });
      return rows;
    });
  return { ...daySource(day, season), rows };
}

function zoneHoursText(own: ReturnType<typeof zoneOwnHours>): string {
  const ranges = joinPlacedRanges(own.ranges);
  return zoneEdgeCaption(ranges, own.closed) ?? openHoursText(ranges);
}

export function dayStationRows(
  month: OpeningHoursMonth,
  day: Day,
  stations: readonly ShowStation[],
  times: StationsServiceTimes | undefined,
  failed: boolean,
): DayBoxRow[] {
  const groups = new Map<string, string[]>();
  let missing = false;
  for (const station of stations) {
    const value = times?.[station.id];
    const planned = value && stationShowModel(month, value, station);
    const row = planned?.model.days.find(({ date }) => date === day.date)?.departments[0];
    if (!row) {
      missing = true;
      continue;
    }
    const text = openHoursText(row.ranges.map(placeOnDay(day)), t("month.no_orders"));
    const names = groups.get(text) ?? [];
    names.push(station.name);
    groups.set(text, names);
  }
  return [
    {
      name: t("nav.prep_stations"),
      strong: true,
      station: true,
      text: "",
      ...(missing && !failed ? { noteLoading: true } : {}),
    },
    ...Array.from(groups, ([text, names]) => ({
      name: names.join(" · "),
      stationNames: names,
      text,
    })),
  ];
}

export function openHoursText(
  ranges: readonly (ClosedRange & Placed)[],
  closed = t("hours.closed"),
): string {
  const joined = joinPlacedRanges(ranges);
  return joined.length
    ? joined.map(({ startsAt, endsAt }) => formatTimeRange(startsAt, endsAt)).join(" · ")
    : closed;
}

interface CalendarDayBoxView {
  date: LocalDate;
  source: ReturnType<typeof daySource>;
  rows: readonly DayBoxRow[];
  loading: boolean;
  failure: ReturnType<typeof readFailure> | null;
  retry: () => void;
  readOnly: boolean;
  close: (event: Event) => void;
  special?: { href: string; name: string; open: () => void };
  season?: { name: string; href: string; open: () => void };
  addSpecial?: () => void;
  openWeek?: () => void;
  periods?: { href: string; open: () => void };
}

export function followDayLink(open: () => void) {
  return (event: MouseEvent) => {
    if (leftToBrowser(event)) return;
    event.preventDefault();
    open();
  };
}

function calendarDayBox(view: CalendarDayBoxView) {
  const { source, special, season, readOnly, addSpecial, openWeek, periods } = view;
  const heading = formatDayHeading(view.date);
  return html`<calendar-day-box
    .heading=${heading}
    .name=${source.name}
    .nameKind=${source.nameKind}
    .line=${source.line}
    .rows=${view.rows}
    .sectioned=${true}
    .loading=${view.loading}
    .failure=${view.failure}
    .retry=${view.retry}
    @calendar-day-box-close=${view.close}
  >
    ${
      periods
        ? html`<a
            slot="station-action"
            data-own-click
            href=${periods.href}
            @click=${followDayLink(periods.open)}
            >${t(readOnly ? "day.view_periods" : "day.edit_periods")}</a
          >`
        : nothing
    }
    <div class="button-row tools" ${fitButtonRow()}>
      ${
        special
          ? html`<wt-button
              variant="primary"
              data-test="special-edit"
              data-own-click
              href=${special.href}
              @click=${followDayLink(special.open)}
              >${format("day.edit_special", { name: special.name })}</wt-button
            >`
          : season
            ? html`<a
                class="week-action button"
                data-test="edit-week"
                data-own-click
                ?data-primary=${!readOnly}
                href=${season.href}
                @click=${followDayLink(season.open)}
                >${format(readOnly ? "day.view_week" : "day.edit_week", { season: season.name })}</a
              >`
            : nothing
      }
      ${
        addSpecial
          ? html`<wt-button variant="secondary" data-test="special-add" @click=${addSpecial}
              >${t("day.make_special")}</wt-button
            >`
          : nothing
      }
      ${
        openWeek
          ? html`<wt-button variant="secondary" data-test="open-week" @click=${openWeek}
              >${t("day.open_week")}</wt-button
            >`
          : nothing
      }
    </div>
  </calendar-day-box>`;
}

interface DayBoxReads {
  date: LocalDate;
  /** Set while the Year is shown; `month` is then the read behind its box. */
  year?: OpeningHoursYear;
  month?: OpeningHoursMonth;
  monthError: ReturnType<typeof readFailure> | null;
  departments: readonly MonthDepartment[];
  departmentId: string;
  chosen?: ShowStation;
  group: CalendarShow;
  stations?: readonly ShowStation[];
  stationTimes?: StationsServiceTimes;
  stationError: ReturnType<typeof readFailure> | null;
  retry: () => void;
}

function dayBoxContent(reads: DayBoxReads) {
  const { date, year, month: read, monthError: error, chosen, group, stations } = reads;
  const day = read?.days.find((row) => row.date === date);
  if (day && read) {
    const departmentId = year || chosen || group ? "" : reads.departmentId;
    const visibleDay = chosen || group === "stations" ? { ...day, departments: [] } : day;
    const shown = openingHoursDay(visibleDay, read.seasons, reads.departments, departmentId);
    if (stations?.length) {
      shown.rows.push(
        ...dayStationRows(
          read,
          day,
          chosen ? [chosen] : stations,
          reads.stationTimes,
          Boolean(reads.stationError),
        ),
      );
    }
    return {
      shown,
      departmentId: chosenDepartment(day, departmentId),
      loading: false,
      failure: error ?? reads.stationError,
      day,
      seasons: read.seasons,
      holidays: read.days.flatMap((row) => row.holidays),
    };
  }
  if (!year || year.year !== Number(date.slice(0, 4))) return undefined;
  return {
    shown: undefined,
    loading: !error,
    failure: error,
    day: year.days.find((row) => row.date === date),
    seasons: year.seasons,
    holidays: year.days.flatMap((row) => row.holidays),
  };
}

interface DayBoxView extends DayBoxReads {
  readOnly: boolean;
  close: (event: Event) => void;
  /** Hides the box and runs `run` once it has closed. */
  hideThen: (run: () => unknown) => void;
  openSpecial: (
    address: { specialDayId: string | null; date: LocalDate | null; occurrence?: LocalDate },
    holidays?: readonly HolidayFact[],
  ) => unknown;
  specialHref: (address: { specialDayId: string; date: null; occurrence: LocalDate }) => string;
  seasonHref: (seasonId: string) => string;
  openSeason: (seasonId: string) => unknown;
  openWeek?: () => unknown;
  openPeriods: (href: string) => unknown;
}

export function dayBoxTemplate(view: DayBoxView) {
  const content = dayBoxContent(view);
  if (!content) return nothing;
  const { date, readOnly, openSpecial, openWeek } = view;
  const { shown, day, holidays } = content;
  const specialDayId = day?.specialDay?.id ?? null;
  const saved = specialDayId ? { specialDayId, date: null, occurrence: date } : undefined;
  const season = content.seasons.find(({ id }) => id === day?.seasonId);
  const act = (run: () => unknown) => () => view.hideThen(run);
  const href = departmentPeriodsPath(content.departmentId || undefined);
  return calendarDayBox({
    date,
    source: shown ?? daySource(day, season?.name),
    rows: shown?.rows ?? [],
    loading: content.loading,
    failure: content.failure,
    retry: view.retry,
    readOnly,
    close: view.close,
    special:
      !readOnly && saved
        ? {
            name: day!.specialDay!.name,
            href: view.specialHref(saved),
            open: act(() => openSpecial(saved)),
          }
        : undefined,
    season:
      season && (readOnly || !specialDayId)
        ? {
            name: season.name,
            href: view.seasonHref(season.id),
            open: act(() => view.openSeason(season.id)),
          }
        : undefined,
    addSpecial:
      !readOnly && !specialDayId
        ? act(() => openSpecial({ specialDayId: null, date }, holidays))
        : undefined,
    openWeek: openWeek && act(openWeek),
    periods: view.stations?.length ? { href, open: act(() => view.openPeriods(href)) } : undefined,
  });
}
