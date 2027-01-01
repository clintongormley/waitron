import { deleteTargetName, type DeleteImpactRefusal, formatUpcomingDay } from "@waitron/shared";
import type { DeleteDialogCopy } from "@waitron/ui";
import { codeOf, currentLocale } from "@waitron/dashboard-kit";
import { format } from "./hours-view.js";
import { t } from "./strings.js";
const itemKeys = {
  staff_roles: ["venue.delete_item_staff_roles", "venue.delete_item_staff_roles_one"],
  tables: ["venue.delete_item_tables", "venue.delete_item_tables_one"],
  saved_tables: ["venue.delete_item_saved_tables", "venue.delete_item_saved_tables_one"],
  zones: ["venue.delete_item_zones", "venue.delete_item_zones_one"],
  today_joins: ["venue.delete_item_today_joins", "venue.delete_item_today_joins_one"],
  reset_targets: ["venue.delete_item_reset_targets", "venue.delete_item_reset_targets_one"],
  routing_rules: ["venue.delete_item_routing_rules", "venue.delete_item_routing_rules_one"],
  zone_menus: ["venue.delete_item_zone_menus"],
  routing_periods: ["venue.delete_item_routing_periods", "venue.delete_item_routing_periods_one"],
  profile_zones: ["venue.delete_item_profile_zones", "venue.delete_item_profile_zones_one"],
  profile_starting_zones: [
    "venue.delete_item_profile_starting_zones",
    "venue.delete_item_profile_starting_zones_one",
  ],
  screen_zones: ["venue.delete_item_screen_zones", "venue.delete_item_screen_zones_one"],
  floor_plan_sets: ["venue.delete_item_floor_plan_sets", "venue.delete_item_floor_plan_sets_one"],
  transfer_desks: ["venue.delete_item_transfer_desks", "venue.delete_item_transfer_desks_one"],
  transfer_routes: ["venue.delete_item_transfer_routes", "venue.delete_item_transfer_routes_one"],
  default_department: ["venue.delete_item_default_department"],
  collection_off: ["venue.delete_item_collection_off"],
  counter_default: ["venue.delete_item_counter_default"],
} as const;
const namedItems = new Set(["profile_starting_zones", "transfer_desks"]);
const refusalKeys = {
  "zone.collection_waiting": [
    "venue.collection_waiting",
    "venue.collection_waiting_one",
    "venue.collection_waiting_unnamed",
  ],
  "department.booked": [
    "venue.delete_refusal_department_booked",
    "venue.delete_refusal_department_booked",
    "venue.delete_refusal_department_booked_unnamed",
  ],
  "department.last_active": "venue.delete_refusal_department_last_active",
  "zone.table_in_use": [
    "venue.delete_refusal_zone_table_in_use",
    "venue.delete_refusal_zone_table_in_use",
    "venue.delete_refusal_zone_table_in_use_unnamed",
  ],
  "table.delivery_in_progress": [
    "venue.delete_refusal_table_delivery_in_progress",
    "venue.delete_refusal_table_delivery_in_progress_one",
    "venue.delete_refusal_table_delivery_in_progress_unnamed",
  ],
  "table.booked": [
    "venue.delete_refusal_table_booked",
    "venue.delete_refusal_table_booked_one",
    "venue.delete_refusal_table_booked_unnamed",
  ],
  "zone.order_in_progress": "venue.delete_refusal_zone_order_in_progress",
  "department.order_in_progress": "venue.delete_refusal_department_order_in_progress",
  "zone.transfer_pending": "venue.delete_refusal_zone_transfer_pending",
  "department.transfer_pending": "venue.delete_refusal_department_transfer_pending",
  "zone.profile_in_use": [
    "venue.delete_refusal_zone_profile_in_use",
    "venue.delete_refusal_zone_profile_in_use_one",
    "venue.delete_refusal_zone_profile_in_use_unnamed",
  ],
  "department.profile_in_use": [
    "venue.delete_refusal_department_profile_in_use",
    "venue.delete_refusal_department_profile_in_use_one",
    "venue.delete_refusal_department_profile_in_use_unnamed",
  ],
} as const;
export function namedDeleteCopy(heading: string): DeleteDialogCopy {
  return {
    heading,
    nameInHeading: true,
    refusals: "",
    ends: "",
    removes: "",
    irreversible: t("venue.delete_irreversible"),
    cancel: t("venue.cancel"),
    confirm: t("venue.delete"),
    retry: t("venue.delete_retry"),
    loading: t("venue.delete_loading"),
    item: () => "",
    refusal: () => "",
  };
}

export function serviceDeleteCopy(kind: "zone" | "department", name: string): DeleteDialogCopy {
  return {
    heading: format(
      kind === "zone" ? "venue.delete_zone_heading" : "venue.delete_department_heading",
      {
        name,
      },
    ),
    nameInHeading: true,
    refusals: t("venue.delete_refusals"),
    ends: t("venue.delete_ends"),
    removes: t("venue.delete_removes"),
    irreversible: t("venue.delete_irreversible"),
    cancel: t("venue.cancel"),
    confirm: t("venue.delete"),
    retry: t("venue.delete_retry"),
    loading: t("venue.delete_loading"),
    item(item) {
      const names = item.targets
        .map((target) => deleteTargetName(target, t("venue.delete_mark_deleted")))
        .join(", ");
      if (item.key === "counter_default" && !names) return t("venue.delete_counter_empty");
      if (item.key === "default_department" && !names) return t("venue.delete_default_empty");
      const keys = itemKeys[item.key as keyof typeof itemKeys];
      if (!keys) return t("venue.delete_action_error");
      const [many, one = many] = keys;
      const single = namedItems.has(item.key) ? item.targets.length === 1 : item.count === 1;
      const line = format(single ? one : many, { count: String(item.count), names });
      return ["tables", "saved_tables", "zones", "today_joins", "reset_targets"].includes(
        item.key,
      ) && names
        ? `${line} ${names}`
        : line;
    },
    refusal(item: DeleteImpactRefusal) {
      const code =
        kind === "department" && item.code === "zone.order_in_progress"
          ? "department.order_in_progress"
          : item.code;
      const keys = refusalKeys[code as keyof typeof refusalKeys];
      if (!keys) return t("venue.delete_action_error");
      const [many, one, unnamed] = typeof keys === "string" ? [keys, keys, keys] : keys;
      const savedOrders =
        item.code === "zone.collection_waiting" && typeof item.params.displayName === "string";
      const shown = savedOrders ? item.params.count : item.targets.length;
      const booking = isBooking(item);
      const names = (booking ? item.targets.slice(0, 4) : item.targets)
        .map((target) => {
          if (!target.booking) return target.name;
          const { date, time } = target.booking;
          const when = (formatUpcomingDay(date, currentLocale()) + " " + time).replaceAll(
            " ",
            "\u00a0",
          );
          return target.name + " · " + when;
        })
        .join(", ");
      return format(shown === 0 ? unnamed : shown === 1 ? one : many, {
        tableName: String(item.params.tableName ?? ""),
        zone: String(item.params.zoneName ?? ""),
        names: savedOrders
          ? String(item.params.displayName)
          : booking && item.targets.length > 4
            ? format("prep.delete_more_names", { names, count: String(item.targets.length - 4) })
            : names,
      });
    },
  };
}
export function distinctRefusals(
  kind: "zone" | "department",
  refusals: readonly DeleteImpactRefusal[],
): DeleteImpactRefusal[] {
  const { refusal } = serviceDeleteCopy(kind, "");
  const seen = new Set<string>();
  return refusals.filter((item) => {
    const key = JSON.stringify([refusal(item), ...item.targets.map(({ id }) => id)]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
export function serviceDeleteError(kind: "zone" | "department", error: unknown): string {
  const code = codeOf(error);
  if (!(code in refusalKeys)) return t("venue.delete_action_error");
  return serviceDeleteCopy(kind, "").refusal({
    code,
    params: (error as { params?: Record<string, string | number> }).params ?? {},
    targets: [],
  });
}

function isBooking(row: DeleteImpactRefusal) {
  return row.code === "table.booked" || row.code === "department.booked";
}

export function bookingRefusals(rows: DeleteImpactRefusal[], department: boolean) {
  const bookings = rows.filter(isBooking);
  if (!bookings.length) return rows;
  const targets = [
    ...new Map(
      bookings.flatMap((row) => row.targets).map((target) => [target.id, target]),
    ).values(),
  ];
  targets.sort(
    (a, b) =>
      (a.booking?.date ?? "").localeCompare(b.booking?.date ?? "") ||
      (a.booking?.time ?? "").localeCompare(b.booking?.time ?? "") ||
      a.id.localeCompare(b.id),
  );
  if (!targets.length) return rows;
  const others = rows.filter((row) => !isBooking(row));
  if (department) return [...others, { code: "department.booked", params: {}, targets }];
  return [
    ...others,
    ...targets.map((target) => ({ code: "table.booked", params: {}, targets: [target] })),
  ];
}
