import type { t } from "./strings.js";
import { collection } from "./collection.js";
import { encodePathSegment } from "@waitron/ui";
import type { VenueServiceView } from "./client.js";
export type DepartmentTab =
  | "details"
  | "collection"
  | "service"
  | "tables"
  | "phone"
  | "online-booking"
  | "periods"
  | "floor-plans"
  | "receipt"
  | "transfers";
export function offeredDepartmentTabs(
  model: VenueServiceView | undefined,
  departmentId: string,
  receipts = false,
  phone = false,
  guestBooking = false,
): DepartmentTab[] {
  const zones = model?.zones.filter(
    (zone) => zone.departmentId === departmentId && zone.active !== false,
  );
  const tables = zones?.some((zone) => zone.serviceMode === "table_tab");
  const counters = zones?.some((zone) => zone.serviceMode !== "table_tab");
  const transfers = (model?.departments.filter((d) => d.active).length ?? 0) >= 2;
  return [
    "details",
    ...(tables ? (["tables"] as const) : []),
    ...(tables && phone && model?.phoneByDepartment?.[departmentId] ? (["phone"] as const) : []),
    ...(tables && guestBooking ? (["online-booking"] as const) : []),
    ...(counters ? (["service"] as const) : []),
    ...(counters && collection.available ? (["collection"] as const) : []),
    "periods",
    ...(tables ? (["floor-plans"] as const) : []),
    ...(receipts ? (["receipt"] as const) : []),
    ...(transfers ? (["transfers"] as const) : []),
  ];
}

export function departmentPath(departmentId: string, tab: DepartmentTab) {
  return `/venue-operations/department/${encodePathSegment(departmentId)}${tab === "details" ? "" : `/view/${tab}`}`;
}

export const fieldTab = {
  zones: "details",
  phone: "phone",
  name: "details",
  tradingName: "details",
  estimatedMargin: "details",
  operationDescription: "details",
  paidWhen: "service",
  collectionNumber: "service",
  dining: "service",
  diningStartsAs: "service",
  noOrderWarnMinutes: "tables",
  quietWarnMinutes: "tables",
  needsClearing: "tables",
  lateSendNeedsManager: "details",
  transfers: "transfers",
  receivingProfileId: "transfers",
  destinationDepartmentIds: "transfers",
} satisfies Record<string, DepartmentTab>;

export const departmentFields = (
  [
    ["name", "venue.name"],
    ["tradingName", "venue.trading_name"],
    ["estimatedMargin", "venue.estimated_margin"],
    ["operationDescription", "venue.operation_description"],
    ["paidWhen", "venue.counter_paid_when"],
    ["collectionNumber", "venue.print_collection_ticket"],
    ["dining", "venue.dining"],
    ["diningStartsAs", "venue.dining_starts_as"],
    ["lateSendNeedsManager", "venue.late_send_needs_manager"],
    ["noOrderWarnMinutes", "venue.no_order_warn"],
    ["quietWarnMinutes", "venue.quiet_warn"],
    ["needsClearing", "venue.needs_clearing"],
    ["destinationDepartmentIds", "venue.transfer_destinations"],
    ["receivingProfileId", "venue.receiving_profile"],
  ] as const satisfies readonly (readonly [keyof typeof fieldTab, Parameters<typeof t>[0]])[]
).map(([name, labelKey]) => ({
  name,
  labelKey,
  tab: fieldTab[name],
  requiresDescription: name === "operationDescription",
  requiresTakeawayVat: name === "dining" || name === "diningStartsAs",
}));
