import "@waitron/shared";
import type { BusinessDayClockConflict } from "@waitron/module";
import type { Dining } from "@waitron/shared";

/**
 * A station the late dishes ask, with the latest instant it stopped for one of them by its own last
 * orders; `stationId` null groups dishes no station makes, under their period's name. `stoppedAt` is
 * null when no dish of the group stopped by the station's own last orders of a period that ran
 * today. A send of stored dishes names the stored lines each station asks, as two lines of one dish
 * can ask different stations.
 */
interface LateSendStation {
  stationId: string | null;
  name: string;
  stoppedAt: string | null;
  menuItemIds: string[];
  workingOrderLineIds?: string[];
}

declare module "@waitron/shared" {
  interface ErrorParams {
    "ticket_item.not_found": { ticketItemId: string };
    "device.not_found": { deviceId: string };
    "device.unauthorized": Record<string, never>;
    "device_zones.invalid": {
      field: "profileId" | "snapshot" | "selectedZoneIds" | "startingZoneId";
    };
    "device_zones.changed": Record<string, never>;
    "allergy.unanswered": { partyId: string };
    "allergy.invalid": { field: string };
    "allergy.out_of_date": { revision: number };
    "kitchen_note.invalid": { field: "note" | "scope" | "revision" };
    "kitchen_note.too_long": { length: number; limit: number };
    "kitchen_note.out_of_date": { revision: number };
    "hours.clock_change_conflict": {
      dayCutover: string;
      startsAt: string;
      timeZone: string;
      conflicts: BusinessDayClockConflict[];
      conflictCount: number;
      unlistedCount: number;
    };
    "hours.clock_changed": Record<string, never>;
    "venue.business_day_hours_conflict": {
      conflicts: BusinessDayClockConflict[];
      conflictCount: number;
      unlistedCount: number;
    };
    "department.name_taken": { name: string };
    "department_transfer.settings_invalid": {
      field: "receivingProfileId" | "destinationDepartmentIds";
    };
    "department_transfer.not_allowed": Record<string, never>;
    "department_transfer.desk_unavailable": { departmentId: string };
    "department_transfer.pending": { tabId: string };
    "department_transfer.not_found": { requestId: string };
    "department_transfer.not_pending": {
      requestId: string;
      outcome?: "accepted" | "declined" | "withdrawn";
      tableLabel?: string;
    };
    "department_transfer.tab_unavailable": { tabId: string };
    "department_transfer.structure_unsupported": { tabId: string };
    "department_transfer.table_required": { field: "tableId" };
    "department_transfer.destination_invalid": { field: "zoneId" | "tableId" };
    "working_order.out_of_date": { workingOrderId: string; revision: number };
    "order.dining_fixed": { dining: Dining };
    "order.payment_in_flight": { workingOrderId: string };
    "bill.refund_in_progress": { workingOrderId: string };
    "department.not_found": { departmentId: string };
    "department.booked": { departmentId: string };
    "department.last_active": { departmentId: string };
    "zone.collection_waiting": {
      zoneId: string;
      zoneName: string;
      displayName?: string;
      count?: number;
    };
    "zone.order_in_progress":
      { zoneId: string; workingOrderId: string } | { zoneId: string; submissionId: string };
    "zone.transfer_pending": { zoneId: string; requestId: string };
    "zone.profile_in_use": { zoneId: string; profileId: string };
    "department.order_in_progress": { departmentId: string; workingOrderId: string };
    "department.transfer_pending": { departmentId: string; requestId: string };
    "department.profile_in_use": { departmentId: string; profileId: string };
    "zone.counter_has_tables": { field: "orderStart" | "departmentId"; zoneName: string };
    "zone.table_payment_waiting": { tableName: string | null; orderNumber: number };
    "zone.table_in_use": { zoneId: string; tableId: string; tableName: string };
    /**
     * An import's refusal adds the zone's switched-off department, the routing row it refused, and
     * each name the export holds.
     */
    "service_zone.not_found": {
      zoneId: string;
      zoneName?: string;
      departmentId?: string;
      departmentName?: string;
      row?: "category" | "product" | "no_category" | "all";
      name?: string;
    };
    "menu_period.not_found": { periodId: string };
    "menu_period.delete_replacement": { periodId: string };
    "menu_period.not_running": { departmentId: string; menuId: string };
    "menu_period.last_orders": { menuItemId: string };
    /**
     * New dishes, or stored ones being sent, whose period ended earlier today, sent with no
     * confirmation covering them; a send of stored dishes names their lines.
     */
    "menu_period.ended": {
      departmentId: string;
      menus: { menuId: string; periodName: string }[];
      menuItemIds: string[];
      needsManager: boolean;
      workingOrderLineIds?: string[];
      stations: LateSendStation[];
      /** The venue's, which the till shows a station's `stoppedAt` in. */
      timeZone: string;
    };
    "menu_period.invalid": {
      field:
        | "zoneMenus"
        | "staffMenuIds"
        | "colour"
        | "replacementPeriodId"
        | "floorPlanSetId"
        | "lastOrders";
    };
    /** Another of the department's named periods already has `name`, as trimmed. */
    "menu_period.name_taken": { departmentId: string; name: string };
    /** Another of the department's floor plan sets already has `name`. */
    "floor_plan_set.name_taken": { departmentId: string; name: string };
    /** No floor plan set with this id among the venue's active departments' sets. */
    "floor_plan_set.not_found": { setId: string };
    /** A floor plan set request names something the set cannot take; `field` names it. */
    "floor_plan_set.invalid": { field: string };
    /** A department's default set cannot be deleted; another set is made the default first. */
    "floor_plan_set.is_default": { setId: string };
    "menu_timetable.invalid": {
      field: string;
      reason?: "overlap" | "clock_skips" | "empty" | "order" | "step";
    };
    "zone.name_taken": { name: string };
    "service_zone.default_missing": Record<string, never>;
    "service_zone.offer_not_allowed": {
      zoneId: string;
      menuItemId: string;
      reason?: "missing" | "ambiguous" | "allergens" | "extra" | "set_menu" | "unavailable";
      extraId?: string;
    };
    "service_zone.mode_incompatible": {
      zoneId: string;
      expected: string;
      actual: string;
    };
    "service_zone.join_mismatch": { orderZoneId: string; tableZoneId: string };
    "service_zone.closed": {
      zoneId: string;
      closedZoneName: string;
      closesAt: string;
      lateSend?: {
        departmentId: string;
        menus: { menuId: string; closedMenuPeriodName: string }[];
        menuItemIds: string[];
        needsManager: boolean;
        stations: LateSendStation[];
        timeZone: string;
      };
    };
    /** The device's active profile may not work in this zone. Names only the zone tried. */
    "service_zone.not_allowed": { zoneId: string };
    "route.subject_not_found": { subject: string; id: string };
    "route.station_inactive": { stationId: string };
    "route.period_invalid": {
      periodId: string;
      reason: "other_department" | "repeated" | "not_offered";
    };
    "station.destination_invalid": {
      stationId: string;
      sendsToStationId: string;
      reason: "self" | "unknown" | "inactive" | "closed";
    };
    "time_zone.unreadable": Record<string, never>;
    "device_profile.access_invalid": {
      field:
        | "profileId"
        | "departmentId"
        | "allowedZoneIds"
        | "startingZoneId"
        | "kitchenScreens"
        | "stationScreenStations"
        | "passScreenStations"
        | "passScreenZones"
        | "passMonitorStations"
        | "passMonitorZones";
      reason:
        | "not_found"
        | "unavailable"
        | "outside_department"
        | "outside_allowed"
        | "empty"
        | "required"
        | "department_required"
        | "shared_display"
        | "one_only"
        | "not_for_screen";
    };
    /** A device was given a station its profile does not offer. */
    "station.not_allowed": { stationId: string; screen: "station" | "pass" | "pass_monitor" };
    "kitchen_screen.not_allowed": { screen: "station" | "pass" | "pass_monitor" };
    /** null: an order in no zone. */
    "kitchen_screen.zone_not_allowed": { zoneId: string | null };
    /** `screen` names the kind whose list is refused; absent for `field: "screens"`. */
    "kitchen_screen.invalid": {
      field: "screens" | "stationIds" | "zoneIds";
      reason: "empty" | "not_found" | "not_for_screen" | "one_only";
      screen?: "station" | "pass" | "pass_monitor";
    };
    /** The profile has a department but none of its zones can be used now, so it cannot order. */
    "device_profile.no_service_zone": { profileId: string };
    // `route.dish_not_sent` is declared in apps/server's errors.ts, which raises it.
    "order.service_context_missing": { workingOrderId: string };
    "kitchen_notice.not_found": { noticeId: string };
    "kitchen_notice.invalid": {
      field:
        | "direction"
        | "cancelledExtra"
        | "reroutedTo"
        | "fromNumber"
        | "orderNoteChange"
        | "noteEvent"
        | "allergyBlock";
    };
    /** `field` is the request path of the refused value, such as `days.2.cell.periods.0.opensAt`. */
    "hours.invalid": { field: string };
    "season.not_found": { seasonId: string };
    /** `field` is the request path of the refused value, such as `save.2.startsOn`, or `delete`
     *  (`last`). */
    "season.invalid": { field: string; reason?: "taken" | "last" };
    "special_day.invalid": {
      field: string;
      date?: string;
      reason?: "empty" | "order" | "step" | "overlap" | "clock_skips";
      departmentId?: string;
      zoneId?: string;
    };
    "special_day.not_found": { specialDayId: string };
    /** Another special day already holds `date` (the first day the two would share). */
    "special_day.date_taken": { date: string; name: string; specialDayId: string };
    "zone_closed_time.invalid": {
      field: string;
      reason?: "empty" | "order" | "step" | "overlap";
      zoneId?: string;
      weekday?: number;
    };
    "station.always_open": { stationId: string };
    "holiday.invalid": { field: string };
    "setup.import_hours": {
      date?: string;
      repeats?: boolean;
      weekday?: number;
      seasonName?: string;
    };
    /** A configuration import's hours or holiday row holds a value a save would refuse; `field` is
     * the table or `<table>.<column>`. */
    "setup.request_invalid": { field: string };
    // `working_order.not_found` and `station.not_found` are declared in @waitron/db's errors.ts.
  }
}
