import { currentLocale } from "@waitron/dashboard-kit";
import type { DashboardRequest, LiveData } from "@waitron/dashboard-kit";
import { SEASON_DAYS_MAX_DATES, type LocalDate } from "../hours-types.js";
import type { OpeningHoursMonth, OpeningHoursYear, SeasonDays } from "../opening-hours-calendar.js";
import type {
  LastOrderChoice,
  LastOrderDraftMenus,
  MenuPeriodInput,
  MenuWeekDay,
  OpeningHoursModel,
} from "../menu-timetable-types.js";
import type { PeriodFloorPlans } from "../floor-plan-set-types.js";
import type { PaintedIn, PeriodDeleteImpact } from "../period-delete.js";
import type { Season, SeasonChange } from "../season-rules.js";
import type { ClosedRange } from "../service-day.js";
import { QUERY_DEPENDENCIES } from "./live-queries.js";
import { SpecialDaysApi } from "./special-days-client.js";
import { ModelWatches } from "./model-watch.js";
import type { PrepStation } from "./routing-client.js";

import type { StationServiceTimes } from "../station-service-times.js";

/** The departments whose painted hours deleting a season would lose. */
export interface SeasonDeleteImpact {
  departments: { id: string; name: string }[];
}

export type PaintedInRow = { periodId: string } & PaintedIn;
export type { PeriodDeleteImpact };

const BASE = "/management-api/venue-service";
const at = (id: string) => encodeURIComponent(id);

export class OpeningHoursApi {
  readonly #watches: ModelWatches;
  readonly specialDays: SpecialDaysApi;
  constructor(
    private readonly request: DashboardRequest,
    readonly liveData?: LiveData,
  ) {
    this.#watches = new ModelWatches(liveData);
    this.specialDays = new SpecialDaysApi(request, liveData);
  }
  readOpeningHours(): Promise<OpeningHoursModel> {
    return this.request<OpeningHoursModel>(`${BASE}/opening-hours`, "GET", undefined, {
      passive: true,
    });
  }
  watchOpeningHours(
    apply: (model: OpeningHoursModel) => void,
    failed: (error: unknown) => void,
    recovered: () => void,
  ): () => void {
    return this.#watches.watch(
      "venue-service:opening-hours",
      QUERY_DEPENDENCIES["opening-hours"],
      () => this.readOpeningHours(),
      apply,
      failed,
      recovered,
    );
  }
  /** A period's Floor plan field and column choices. */
  watchPeriodFloorPlans(
    apply: (model: PeriodFloorPlans) => void,
    failed: (error: unknown) => void,
    recovered: () => void,
  ): () => void {
    return this.#watches.watch(
      "venue-service:period-floor-plans",
      QUERY_DEPENDENCIES["period-floor-plans"],
      () =>
        this.request<PeriodFloorPlans>(`${BASE}/floor-plan-sets/period-choices`, "GET", undefined, {
          passive: true,
        }),
      apply,
      failed,
      recovered,
    );
  }
  watchLastOrderChoices(
    draft: LastOrderDraftMenus,
    apply: (choices: LastOrderChoice[]) => void,
    failed: (error: unknown) => void,
  ): () => void {
    const params = new URLSearchParams({ departmentId: draft.departmentId, menuId: draft.menuId });
    if (draft.periodId) params.set("periodId", draft.periodId);
    for (const id of draft.staffMenuIds) params.append("staffMenuId", id);
    return this.#watches.watch(
      `venue-service:last-order-choices:${params}`,
      QUERY_DEPENDENCIES["last-order-choices"],
      () =>
        this.request<LastOrderChoice[]>(
          `${BASE}/menu-periods/last-order-choices?${params}`,
          "GET",
          undefined,
          { passive: true },
        ),
      apply,
      failed,
      () => {},
    );
  }
  watchPaintedIn(
    apply: (rows: PaintedInRow[]) => void,
    failed: (error: unknown) => void,
    recovered: () => void,
  ): () => void {
    return this.#watches.watch(
      "venue-service:menu-periods-painted-in",
      QUERY_DEPENDENCIES["menu-periods-painted-in"],
      () =>
        this.request<PaintedInRow[]>(`${BASE}/menu-periods/painted-in`, "GET", undefined, {
          passive: true,
        }),
      apply,
      failed,
      recovered,
    );
  }
  /** Where one period is painted: a list of that period's row, or none once it is gone. */
  readPaintedIn(periodId: string): Promise<PaintedInRow[]> {
    return this.request(
      `${BASE}/menu-periods/painted-in?periodId=${encodeURIComponent(periodId)}`,
      "GET",
    );
  }
  /** On the special-day calendar's dependencies, so a special-day or holiday-area write re-reads it. */
  watchYear(
    year: number,
    apply: (model: OpeningHoursYear) => void,
    failed: (error: unknown) => void,
    recovered: () => void,
  ): () => void {
    return this.#watches.watch(
      `venue-service:opening-hours-year:${year}`,
      QUERY_DEPENDENCIES["named-days"],
      () =>
        this.request<OpeningHoursYear>(
          `${BASE}/opening-hours/year?${new URLSearchParams({ year: String(year).padStart(4, "0") })}`,
          "GET",
          undefined,
          { passive: true },
        ),
      apply,
      failed,
      recovered,
    );
  }
  readMonth(month: string): Promise<OpeningHoursMonth> {
    return this.request<OpeningHoursMonth>(
      `${BASE}/opening-hours/month?${new URLSearchParams({ month })}`,
      "GET",
      undefined,
      { passive: true },
    );
  }
  /** `month` is `YYYY-MM`; on the year's dependencies and the zones a department serves. */
  watchMonth(
    month: string,
    apply: (model: OpeningHoursMonth) => void,
    failed: (error: unknown) => void,
    recovered: () => void,
  ): () => void {
    return this.#watches.watch(
      `venue-service:opening-hours-month:${month}`,
      QUERY_DEPENDENCIES["opening-hours-month"],
      () => this.readMonth(month),
      apply,
      failed,
      recovered,
    );
  }
  /** Each date's season hours without special-day paint, in `dates`' order, one read per
   *  `SEASON_DAYS_MAX_DATES` dates. */
  async readSeasonDays(dates: readonly LocalDate[]): Promise<SeasonDays> {
    const chunks: LocalDate[][] = [];
    for (let i = 0; i < dates.length; i += SEASON_DAYS_MAX_DATES)
      chunks.push(dates.slice(i, i + SEASON_DAYS_MAX_DATES));
    const reads = await Promise.all(
      chunks.map((chunk) =>
        this.request<SeasonDays>(
          `${BASE}/opening-hours/season-days?${new URLSearchParams({ dates: chunk.join(",") })}`,
          "GET",
          undefined,
          { passive: true },
        ),
      ),
    );
    return { days: reads.flatMap(({ days }) => days) };
  }
  watchStationTimes(
    stationId: string,
    from: string,
    to: string,
    apply: (times: StationServiceTimes) => void,
    failed: (error: unknown) => void,
    recovered: () => void,
  ): () => void {
    const query = new URLSearchParams({ from, to });
    return this.#watches.watch(
      `opening-hours:station:${stationId}:${query}`,
      [
        ...new Set([
          ...QUERY_DEPENDENCIES.routing,
          ...QUERY_DEPENDENCIES["opening-hours"],
          ...QUERY_DEPENDENCIES["opening-hours-month"],
        ]),
      ],
      () =>
        this.request<StationServiceTimes>(
          `${BASE}/stations/${at(stationId)}/service-times?${query}`,
          "GET",
          undefined,
          { passive: true },
        ),
      apply,
      failed,
      recovered,
    );
  }
  watchStationsTimes(
    from: string,
    to: string,
    apply: (times: Record<string, StationServiceTimes>) => void,
    failed: (error: unknown) => void,
    recovered: () => void,
  ): () => void {
    const query = new URLSearchParams({ from, to });
    return this.#watches.watch(
      `opening-hours:stations:${query}`,
      [
        ...new Set([
          ...QUERY_DEPENDENCIES.routing,
          ...QUERY_DEPENDENCIES["opening-hours"],
          ...QUERY_DEPENDENCIES["opening-hours-month"],
          ...QUERY_DEPENDENCIES["prep-stations-list"],
        ]),
      ],
      () =>
        this.request<Record<string, StationServiceTimes>>(
          `${BASE}/stations/service-times?${query}`,
          "GET",
          undefined,
          { passive: true },
        ),
      apply,
      failed,
      recovered,
    );
  }
  watchStations(
    apply: (stations: PrepStation[]) => void,
    failed: (error: unknown) => void,
    recovered: () => void,
  ): () => void {
    return this.#watches.watch(
      "venue-service:prep-stations-list",
      QUERY_DEPENDENCIES["prep-stations-list"],
      () =>
        this.request<PrepStation[]>("/management-api/stations", "GET", undefined, {
          passive: true,
        }),
      apply,
      failed,
      recovered,
    );
  }
  rereadWatches(): number {
    return this.#watches.reread(QUERY_DEPENDENCIES["opening-hours"]);
  }
  readNumberOf(model: object): number | undefined {
    return this.#watches.readNumberOf(model);
  }
  rereadWithSpecialDays(): void {
    this.specialDays.rereadWatches();
    this.rereadWatches();
  }
  createPeriod(departmentId: string, input: MenuPeriodInput): Promise<{ id: string }> {
    return this.request(`${BASE}/departments/${at(departmentId)}/menu-periods`, "POST", input);
  }
  updatePeriod(periodId: string, input: Partial<MenuPeriodInput>): Promise<void> {
    return this.request(`${BASE}/menu-periods/${at(periodId)}`, "PATCH", input);
  }
  /** `passive` for a read nobody asked for, so it keeps no session alive. */
  readPeriodDeleteImpact(
    periodId: string,
    options?: { passive?: boolean },
  ): Promise<PeriodDeleteImpact> {
    return this.request(
      `${BASE}/menu-periods/${at(periodId)}/delete-impact?language=${currentLocale()}`,
      "GET",
      undefined,
      options,
    );
  }
  deletePeriod(
    periodId: string,
    replacementPeriodId: string | null,
    expectedClockRevision: number,
  ): Promise<void> {
    return this.request(`${BASE}/menu-periods/${at(periodId)}/delete`, "POST", {
      replacementPeriodId,
      expectedClockRevision,
    });
  }
  saveSeasonWeeks(
    seasonId: string,
    weeks: {
      departments: readonly { departmentId: string; days: readonly MenuWeekDay[] }[];
      zones: readonly {
        zoneId: string;
        days: readonly { weekday: number; ranges: readonly ClosedRange[] }[];
      }[];
    },
    expectedClockRevision: number,
  ): Promise<void> {
    return this.request(`${BASE}/seasons/${at(seasonId)}/weeks`, "PUT", {
      ...weeks,
      expectedClockRevision,
    });
  }
  saveSeasons(change: SeasonChange, expectedClockRevision: number): Promise<Season[]> {
    return this.request(`${BASE}/seasons`, "PUT", { ...change, expectedClockRevision });
  }
  readSeasonDeleteImpact(id: string): Promise<SeasonDeleteImpact> {
    return this.request(`${BASE}/seasons/${at(id)}/delete-impact`, "GET");
  }
}
