import { LeaveApi } from "@waitron/workforce/dashboard";
import type { weekCost } from "@waitron/workforce";
import type { LimitValues } from "@waitron/workforce/person-limits";
import type { PlannedShift, RosterBreach } from "@waitron/workforce/roster-validation";
import type { WorkRulesData } from "@waitron/workforce/work-rules";
import type { QueryController } from "@waitron/dashboard-kit";
import type { AreaRef } from "../slots.js";
import type {
  RotaWeek,
  OmittedShift,
  RotaShiftInput,
  RotaShiftPatch,
  CalendarColour,
  ListedStaffRole,
  SeasonStaffing,
  SeasonStaffingEdit,
  SpecialDayStaffing,
  SpecialDayStaffingEdit,
  StaffingArea,
  StaffingMonth,
  StaffRole,
  StaffRolesList,
} from "../staffing-types.js";
import { QUERY_DEPENDENCIES } from "./live-queries.js";

export type StaffingYear = Awaited<ReturnType<typeof import("../year.js").readStaffingYear>>;

export type {
  AreaRef,
  CalendarColour,
  ListedStaffRole,
  SeasonStaffing,
  SeasonStaffingEdit,
  SpecialDayStaffing,
  SpecialDayStaffingEdit,
  StaffingArea,
  StaffingMonth,
  StaffRole,
};

export interface StaffRoleInput {
  name: string;
  colour: CalendarColour;
  worksIn: StaffRole["worksIn"];
}

/** The part of `GET /management-api/staff`'s answer the staff-role dialog shows. */
export interface StaffPerson {
  personId: string;
  displayName: string;
  status: "pending" | "active" | "suspended";
}

const BASE = "/management-api/staffing/staff-roles";
const path = (staffRoleId: string) => `${BASE}/${encodeURIComponent(staffRoleId)}`;
const seasonPath = (seasonId: string) =>
  `/management-api/staffing/seasons/${encodeURIComponent(seasonId)}`;
const specialDayPath = (specialDayId: string) =>
  `/management-api/staffing/special-days/${encodeURIComponent(specialDayId)}`;

export interface RotaWarnings {
  today: string;
  around: PlannedShift[];
  clock: import("@waitron/shared").BusinessDayClock;
  breaches: RosterBreach[];
  rules: WorkRulesData;
}

export class StaffingApi extends LeaveApi {
  addWeekRule(personId: string, limit: LimitValues) {
    return this.request(
      `/management-api/contracts/${encodeURIComponent(personId)}/limits`,
      "POST",
      limit,
    );
  }

  watchStaffRoles(
    queries: QueryController,
    apply: (list: StaffRolesList) => void | Promise<void>,
    query?: "staff-roles",
  ): Promise<void>;
  watchStaffRoles(
    queries: QueryController,
    apply: (roles: StaffRole[]) => void | Promise<void>,
    query: "painter-staff-roles",
  ): Promise<void>;
  watchStaffRoles(
    queries: QueryController,
    ...[apply, query]:
      | [apply: (list: StaffRolesList) => void | Promise<void>, query?: "staff-roles"]
      | [apply: (roles: StaffRole[]) => void | Promise<void>, query: "painter-staff-roles"]
  ): Promise<void> {
    const name = query ?? "staff-roles";
    const subscription = {
      key: `staffing:${name}`,
      dependencies: QUERY_DEPENDENCIES[name].map((type) => ({ type })),
    };
    if (query === "painter-staff-roles")
      return queries.watch(
        "staff-roles",
        {
          ...subscription,
          read: async () =>
            (
              await this.request<{ staffRoles: StaffRole[] }>(
                `${BASE}?holderNames=false`,
                "GET",
                undefined,
                { passive: true },
              )
            ).staffRoles,
        },
        apply,
      );
    return queries.watch(
      "staff-roles",
      {
        ...subscription,
        read: () => this.request<StaffRolesList>(BASE, "GET", undefined, { passive: true }),
      },
      apply,
    );
  }

  watchYear(
    queries: QueryController,
    year: number,
    apply: (read: StaffingYear) => void | Promise<void>,
  ): Promise<void> {
    return queries.watch(
      "staffing-year",
      {
        key: `staffing:year:${year}`,
        dependencies: QUERY_DEPENDENCIES["staffing-year"].map((type) => ({ type })),
        read: () =>
          this.request<StaffingYear>(
            `/management-api/staffing/year?year=${year}`,
            "GET",
            undefined,
            { passive: true },
          ),
      },
      apply,
    );
  }

  /** Keeps `apply` fed with `month` (YYYY-MM); resolves after the first read. */
  watchMonth(
    queries: QueryController,
    month: string,
    apply: (read: StaffingMonth) => void | Promise<void>,
  ): Promise<void> {
    return queries.watch(
      "staffing-month",
      {
        key: `staffing:month:${month}`,
        dependencies: QUERY_DEPENDENCIES["staffing-month"].map((type) => ({ type })),
        read: () =>
          this.request<StaffingMonth>(
            `/management-api/staffing/month?month=${encodeURIComponent(month)}`,
            "GET",
            undefined,
            { passive: true },
          ),
      },
      apply,
    );
  }

  timeOff(week: string) {
    return this.request<(import("./rota-time-off.js").Balance & { personId: string })[]>(
      `/management-api/roster/time-off?week=${encodeURIComponent(week)}`,
      "GET",
      undefined,
      { passive: true },
    )
      .then((rows) => new Map(rows.map((row) => [row.personId, row])))
      .catch(() => undefined);
  }
  readRota(week: string, options?: { passive: true }): Promise<RotaWeek> {
    return this.request(
      `/management-api/staffing/rota?week=${encodeURIComponent(week)}`,
      "GET",
      undefined,
      options,
    );
  }
  watchRota(
    queries: QueryController,
    week: string,
    apply: (read: RotaWeek) => void,
  ): Promise<void> {
    return queries.watch(
      "rota",
      {
        key: `staffing:rota:${week}`,
        dependencies: QUERY_DEPENDENCIES.rota.map((type) => ({ type })),
        read: () => this.readRota(week, { passive: true }),
      },
      apply,
    );
  }
  watchRotaCost(
    queries: QueryController,
    week: string,
    area: string | null,
    apply: (read: ReturnType<typeof weekCost>) => void,
  ): Promise<void> {
    const params = new URLSearchParams({ period: week });
    if (area !== null) params.set("area", area);
    return queries.watch(
      "rota-cost",
      {
        key: `staffing:rota-cost:${params.toString()}`,
        dependencies: QUERY_DEPENDENCIES["rota-cost"].map((type) => ({ type })),
        read: () =>
          this.request<ReturnType<typeof weekCost>>(
            `/management-api/roster/cost?${params.toString()}`,
            "GET",
            undefined,
            { passive: true },
          ),
      },
      apply,
    );
  }
  watchRotaWarnings(
    queries: QueryController,
    week: string,
    apply: (read: RotaWarnings) => void,
  ): Promise<void> {
    return queries.watch(
      "rota-warnings",
      {
        key: `staffing:rota-warnings:${week}`,
        dependencies: QUERY_DEPENDENCIES["rota-warnings"].map((type) => ({ type })),
        read: () =>
          this.request<RotaWarnings>(
            `/management-api/roster/breaches?period=${encodeURIComponent(week)}`,
            "GET",
            undefined,
            { passive: true },
          ),
      },
      apply,
    );
  }
  copyPreviousWeek(week: string): Promise<{ leftOut: OmittedShift[] }> {
    return this.request("/management-api/staffing/rota/copy-previous-week", "POST", { week });
  }
  changeRotaWeek(
    week: string,
  ): Promise<{ versionId: string; openSwaps: { swapId: string; fromShiftId: string }[] }> {
    return this.request("/management-api/staffing/rota/change-week", "POST", { week });
  }
  publishRota(versionId: string): Promise<{ breaches: RosterBreach[] }> {
    return this.request(`/management-api/roster/${encodeURIComponent(versionId)}/publish`, "POST");
  }
  addRotaShift(input: RotaShiftInput): Promise<{ shiftId: string }> {
    return this.request("/management-api/staffing/rota/shifts", "POST", input);
  }
  updateRotaShift(shiftId: string, revision: string, patch: RotaShiftPatch): Promise<void> {
    return this.request(
      `/management-api/staffing/rota/shifts/${encodeURIComponent(shiftId)}`,
      "PATCH",
      { ...patch, revision },
    );
  }
  removeRotaShift(shiftId: string, revision: string): Promise<void> {
    return this.request(
      `/management-api/staffing/rota/shifts/${encodeURIComponent(shiftId)}?revision=${encodeURIComponent(revision)}`,
      "DELETE",
    );
  }

  readSeason(seasonId: string, month: string): Promise<SeasonStaffing> {
    return this.request(
      `${seasonPath(seasonId)}?month=${encodeURIComponent(month)}`,
      "GET",
      undefined,
      { passive: true },
    );
  }

  /** Replaces only the (area, weekday) pairs `edits` names. */
  saveSeason(seasonId: string, edits: readonly SeasonStaffingEdit[], month: string): Promise<void> {
    return this.request(`${seasonPath(seasonId)}?month=${encodeURIComponent(month)}`, "PUT", {
      edits,
    });
  }

  readSpecialDay(specialDayId: string, date?: string): Promise<SpecialDayStaffing> {
    return this.request(
      specialDayPath(specialDayId) + (date ? "?date=" + encodeURIComponent(date) : ""),
      "GET",
      undefined,
      { passive: true },
    );
  }

  /** Replaces only the (area, date) pairs `edits` names; `blocks: null` follows the season. */
  saveSpecialDay(specialDayId: string, edits: readonly SpecialDayStaffingEdit[]): Promise<void> {
    return this.request(specialDayPath(specialDayId), "PUT", { edits });
  }

  createStaffRole(input: StaffRoleInput): Promise<StaffRole> {
    return this.request(BASE, "POST", input);
  }

  updateStaffRole(staffRoleId: string, input: StaffRoleInput): Promise<StaffRole> {
    return this.request(path(staffRoleId), "PUT", input);
  }

  setHolders(staffRoleId: string, personIds: readonly string[]): Promise<StaffRole> {
    return this.request(`${path(staffRoleId)}/holders`, "PUT", { personIds });
  }

  async listAreas(): Promise<StaffingArea[]> {
    return (
      await this.request<{ areas: StaffingArea[] }>(
        "/management-api/staffing/areas",
        "GET",
        undefined,
        { passive: true },
      )
    ).areas;
  }

  async profilesLeftEmptyBy(staffRoleId: string): Promise<{ id: string; name: string }[]> {
    return (
      await this.request<{ profiles: { id: string; name: string }[] }>(
        `${path(staffRoleId)}/empty-devices`,
        "GET",
        undefined,
        { passive: true },
      )
    ).profiles;
  }

  deleteStaffRole(
    staffRoleId: string,
  ): Promise<{ outcome: "deleted" | "hidden"; removedFrom: number }> {
    return this.request(path(staffRoleId), "DELETE");
  }

  /** The route is gated by `person.manage`, not by `schedule.manage`. */
  async listPeople(): Promise<StaffPerson[]> {
    const people = await this.request<StaffPerson[]>("/management-api/staff", "GET");
    return people.map(({ personId, displayName, status }) => ({ personId, displayName, status }));
  }
}
