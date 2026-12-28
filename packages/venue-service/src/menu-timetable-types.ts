import type { LastOrderService } from "@waitron/module";
import type { NextServicePeriod } from "@waitron/shared";
import type { BusinessDayScheduleStatus } from "./service-day-context.js";
// Browser-safe: types only, no database or server imports.
import type { ClosedRange, ServiceRange } from "./service-day.js";
import type { CalendarColour } from "./hours-types.js";
import type { Season } from "./season-rules.js";
import type { RouteTarget } from "./routing.js";

export type LastOrderAdjustment = RouteTarget & { minutes: number };
export type LastOrderChoice = RouteTarget & { name: string | null };
export interface LastOrderDraftMenus {
  zoneMenus?: readonly ZoneMenu[];
  onlineMenu?: OnlineMenu;
  departmentId: string;
  periodId?: string;
  menuId: string;
  staffMenuIds: readonly string[];
}

export type OnlineMenu = { menuId: string | null } | null;

export type ZoneMenu = { zoneId: string; menuId: string };

export interface MenuPeriodInput {
  zoneMenus?: readonly ZoneMenu[];
  onlineMenu?: OnlineMenu;
  name: string;
  colour?: CalendarColour;
  menuId: string;
  staffMenuIds: readonly string[];
  lastOrders?: readonly LastOrderAdjustment[];
  /** Absent keeps the stored set; null empties the field, so the department's default is used. */
  floorPlanSetId?: string | null;
}

export interface MenuSlot {
  periodId: string;
  startsAt: string;
  endsAt: string;
}

export interface MenuWeekDay {
  weekday: number;
  slots: MenuSlot[];
}

export interface ClosedWeekDay {
  weekday: number;
  ranges: readonly ClosedRange[];
}

export interface DepartmentService {
  departmentId: string;
  open: boolean;
  periodId: string | null;
  periodOccurrenceKey: string | null;
  nextPeriod: NextServicePeriod | null;
  periodName: string | null;
  customerMenuId: string | null;
  orderableMenuIds: readonly string[];
  endedMenus: readonly {
    menuId: string;
    periodId: string;
    periodName: string;
    sourceMenuIds: readonly string[];
  }[];
  lastOrders?: LastOrderService;
  readonly keepOpen: {
    periodId: string;
    periodName: string;
    endsAt: string;
    running: boolean;
  } | null;
}

export interface OpeningHoursModel extends BusinessDayScheduleStatus {
  collectionDepartmentIds?: readonly string[];
  collectionDepartmentId?: string | null;
  timeZone: string;
  clockReadable: boolean;
  dayCutover: string;
  menus: readonly {
    id: string;
    name: string;
    active: boolean;
    /** Null if unscheduled. Omitted when live or the scheduled time cannot be read. */
    firstSale?: { at: string; timeZone: string } | null;
    includes: readonly string[];
  }[];
  /** Ordered by `startsOn`. */
  seasons: readonly Season[];
  /** The season of the business day `at` falls in; null when the clock cannot be read or the venue has no seasons. */
  currentSeasonId: string | null;
  departments: readonly {
    id: string;
    name: string;
    active: boolean;
    runningPeriodId: string | null;
    runningPeriodEndsAt?: string;
    zones: readonly {
      id: string;
      name: string;
      /** One entry per season, in `seasons` order; a season never written is an empty week. */
      seasonWeeks: readonly {
        seasonId: string;
        week: readonly { weekday: number; ranges: readonly ClosedRange[] }[];
      }[];
    }[];
    periods: readonly {
      onlineMenu?: OnlineMenu;
      zoneMenus?: readonly ZoneMenu[];
      id: string;
      name: string;
      colour: CalendarColour;
      menuId: string;
      staffMenuIds: readonly string[];
      lastOrders?: readonly LastOrderAdjustment[];
      /** Null when the field is empty and the department's default set is used. */
      floorPlanSetId: string | null;
    }[];
    /** One entry per season, in `seasons` order; a season never written is an empty week. */
    seasonWeeks: readonly {
      seasonId: string;
      week: readonly { weekday: number; slots: readonly ServiceRange[] }[];
    }[];
  }[];
}
