import { page } from "vitest/browser";
import { beforeAll, afterAll, vi } from "vitest";
import type { DashboardRequest } from "@waitron/dashboard-kit";
import type { StaffingBlock } from "../slots.js";
import type {
  SeasonStaffing,
  StaffRole,
  SeasonStaffingEdit,
  StaffingGuideRange,
} from "../staffing-types.js";
import { StaffingApi } from "../dashboard/client.js";
import { bar, kitchen, restaurant } from "./staffing-month-fixture.js";

export const STAFF_ROLES: StaffRole[] = [
  { id: "hc", name: "Head chef", colour: "purple", worksIn: null, holderIds: [] },
  { id: "sc", name: "Sous chef", colour: "green", worksIn: null, holderIds: [] },
];
export const headChef: StaffingBlock = {
  staffRoleId: "hc",
  headcount: 1,
  startsAt: "09:00",
  endsAt: "16:30",
};
export const sous: StaffingBlock = {
  staffRoleId: "sc",
  headcount: 2,
  startsAt: "18:00",
  endsAt: "00:00",
};

export const LUNCH_GUIDE: StaffingGuideRange = {
  periodId: "period-lunch",
  periodName: "Lunch",
  periodColour: "blue",
  departmentId: "dep-restaurant",
  departmentName: "Restaurant",
  startsAt: "12:00",
  endsAt: "16:00",
};
export const BAR_GUIDE: StaffingGuideRange = {
  periodId: "period-midday",
  periodName: "Midday",
  periodColour: "green",
  departmentId: "dep-bar",
  departmentName: "Bar",
  startsAt: "13:00",
  endsAt: "18:00",
};

/** Winter: the Restaurant painted on Tuesdays, the Kitchen on Fridays, the Bar not at all. */
export function seasonStaffing(seasonId = "winter"): SeasonStaffing {
  const winter = seasonId === "winter";
  return {
    cutover: "06:00",
    month: "2026-12",
    cutoverChanges: [],
    weekdayCutovers: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((day) => [day, ["06:00"]])),
    seasons: [
      { id: "spring", name: "Spring", startsOn: "03-01", colour: "green" },
      { id: "autumn", name: "Autumn", startsOn: "09-01", colour: "orange" },
      { id: "winter", name: "Winter", startsOn: "12-01", colour: "blue" },
    ],
    areas: [
      { area: restaurant, name: "Restaurant", weekdays: winter ? { 2: [{ ...headChef }] } : {} },
      { area: bar, name: "Bar", weekdays: {} },
      { area: kitchen, name: "Kitchen", weekdays: winter ? { 5: [{ ...sous }] } : {} },
    ],
    guides: {
      "department:dep-restaurant": { 2: [{ ...LUNCH_GUIDE }] },
      "department:dep-bar": { 2: [{ ...BAR_GUIDE }], 3: [{ ...BAR_GUIDE }] },
      "station:st-kitchen": {
        1: [{ ...LUNCH_GUIDE, endsAt: "15:30" }],
        2: [
          { ...LUNCH_GUIDE, endsAt: "15:30" },
          { ...BAR_GUIDE, endsAt: "17:30" },
        ],
        3: [{ ...BAR_GUIDE, endsAt: "17:30" }],
      },
    },
  };
}

export interface SeasonApiOptions {
  read?: (seasonId: string, month: string) => Promise<SeasonStaffing>;
  save?: (seasonId: string, edits: SeasonStaffingEdit[]) => Promise<void>;
  staffRoles?: () => Promise<StaffRole[]>;
}

/** A StaffingApi serving a season's staffing, the staff roles and an empty list of people. */
export function seasonApi(options: SeasonApiOptions = {}) {
  const read =
    options.read ??
    (async (seasonId: string, month: string) => ({ ...seasonStaffing(seasonId), month }));
  const save = options.save ?? (async () => undefined);
  const staffRoles = options.staffRoles ?? (async () => STAFF_ROLES);
  const request = vi.fn(async (path: string, method: string, body?: unknown) => {
    if (path.split("?")[0] === "/management-api/staffing/staff-roles")
      return { staffRoles: await staffRoles() };
    if (path === "/management-api/staff") return [];
    if (path === "/management-api/staffing/areas") return { areas: seasonStaffing("winter").areas };
    const seasonId = decodeURIComponent(
      /\/staffing\/seasons\/(.+)$/.exec(path.split("?")[0]!)![1]!,
    );
    if (method === "GET")
      return read(seasonId, new URL(path, "https://example.test").searchParams.get("month")!);
    return save(seasonId, (body as { edits: SeasonStaffingEdit[] }).edits);
  });
  return { api: new StaffingApi(request as unknown as DashboardRequest), request };
}

export function useStaffingGrid() {
  const size = [innerWidth, innerHeight] as const;
  beforeAll(() => page.viewport(1280, 900));
  afterAll(() => page.viewport(...size));
}
