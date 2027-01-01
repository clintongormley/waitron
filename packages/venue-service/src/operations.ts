import { moveTableTypes } from "./move-table-types.js";
import { seedTableTypes } from "./provisioning-table-types.js";
import { waitingCollections } from "./department-collections.js";
import { clearZoneMenus } from "./service-delete-settings.js";
import { offeredKey } from "@waitron/menu/src/placement-offer.js";
import { createHash } from "node:crypto";
import type { OrderStart } from "./zone-order-start.js";
export { effectiveTableOrdering } from "./operations-service-zones.js";
import { activeServiceZones, applyCounterService } from "./operations-service-zones.js";
import { rangeSpanInDay } from "./service-day.js";
import { stopInstant } from "./last-orders.js";
import { closedOrderForDay } from "./closed-order-menus.js";
import { readServiceDay, serviceDayOf } from "./day-resolver.js";
import { specialDayReadiness } from "./special-days.js";
import type { LocalDate } from "./hours-types.js";
import { closedZoneIdsIn, zoneClosureDays } from "./zone-closed-times.js";
import { setDepartmentTransferSettings } from "./department-transfers.js";
import { withdrawPendingDepartmentTransfers } from "./department-transfer-lifecycle.js";
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql, type SQL } from "drizzle-orm";
import {
  categories,
  openingHours,
  menus,
  departments,
  floorZones,
  menuPeriods,
  refusalOn,
  routingCellPeriods,
  routingCells,
  UNIQUE_VIOLATION,
  kitchenStations,
  lineServiceCancellations,
  parties,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import {
  applyLiveFields,
  assertLiveVersions,
  documentOffers,
  documentSetMenuOffers,
  isEachUnit,
  readLiveDocuments,
  readLiveState,
  NO_LIVE_FIELDS,
  units,
  type MenuDocument,
} from "@waitron/menu";
import type {
  LastOrderService,
  LateSendMark,
  LineContextColumns,
  LineContextInput,
  OrderServiceContext,
  PreparedServiceDay,
  ClosedOrderOptions,
  ServiceMode,
  ZoneMenuState,
  ZoneOffers,
  ZoneSelling,
  ZoneSetMenus,
} from "@waitron/module";
import { compareNamedLabels, AppError, type HardwareUnit } from "@waitron/shared";
import {
  publishedOffers,
  servedSetMenus,
  zoneSetMenuCopies,
  type ServiceZoneOffers,
} from "./zone-offers.js";
import {
  servedDefault,
  collectionPeriods,
  departmentDay,
  departmentServiceDay,
  periodMainMenus,
  serviceRuns,
  serviceForDay,
  placeOpenPeriod,
  resolveDepartmentService,
} from "./menu-timetable.js";
import { readStarterStaffLanguage } from "./starter-language.js";
import { profilesBlockedByZoneChange, readProfileZones } from "./profile-access.js";
import "./errors.js";
import { readDefaultMenuId } from "@waitron/menu";

export interface Department {
  id: string;
  name: string;
  tradingName: string;
  active: boolean;
}

export async function listDepartments(
  tx: Transaction,
): Promise<(Department & { isDefault: boolean })[]> {
  const rows = await tx
    .select({
      id: departments.id,
      isDefault: departments.isDefault,
      name: departments.name,
      tradingName: departments.tradingName,
      active: departments.active,
    })
    .from(departments)
    .where(eq(departments.active, true))
    .orderBy(desc(departments.isDefault), asc(departments.name), asc(departments.id));
  return rows;
}

/** Pads an `HH:MM` wall-clock time to the one stored spelling, `HH:MM:SS`; it checks length alone. */
export function storedTime(value: string): string {
  return value.length === 5 ? `${value}:00` : value;
}

/** A stored `HH:MM:SS` time as the `HH:MM` the wire carries. */
export function wireTime(value: string): string {
  return value.slice(0, 5);
}

export async function listServiceZones(
  tx: Transaction,
  options: { withActiveFlag?: boolean; withPhone?: boolean } = {},
) {
  const rows = await activeServiceZones(tx);
  return rows.map(
    ({
      approveEveryOrder,
      phonePayment,
      orderDeviceIds,
      orderingOverride,
      zoneOrderStart,
      zonePaidWhen,
      departmentPaidWhen,
      tablePayFirst,
      active,
      id,
      name,
      departmentId,
      departmentName,
    }) => {
      const paidWhen = zonePaidWhen ?? departmentPaidWhen ?? "prepay";
      const serviceMode: ServiceMode = zoneOrderStart !== "counter" ? "table_tab" : paidWhen;
      return {
        id,
        name,
        departmentId,
        departmentName,
        ...(options.withPhone
          ? { approveEveryOrder, orderDeviceIds, phonePayment, tableOrdering: orderingOverride }
          : {}),
        ...(options.withActiveFlag ? { active } : {}),
        serviceMode,
        ...(serviceMode === "table_tab" && tablePayFirst ? { tablePayFirst } : {}),
      };
    },
  );
}

export async function assertDepartment(tx: Transaction, departmentId: string) {
  const [row] = await tx
    .select({ id: departments.id })
    .from(departments)
    .where(and(eq(departments.id, departmentId), eq(departments.active, true)));
  if (row === undefined) throw new AppError("department.not_found", { departmentId });
}

async function requireDepartmentName(tx: Transaction, name: string, ownId?: string): Promise<void> {
  const [other] = await tx
    .select({ id: departments.id })
    .from(departments)
    .where(
      and(
        eq(departments.name, name),
        eq(departments.active, true),
        ownId === undefined ? undefined : ne(departments.id, ownId),
      ),
    );
  if (other === undefined) return;
  throw new AppError("department.name_taken", { name });
}

export async function createDepartment(
  tx: Transaction,
  input: {
    name: string;
    tradingName?: string;
  },
): Promise<Department> {
  await requireDepartmentName(tx, input.name);
  const [row] = await tx
    .insert(departments)
    .values({
      name: input.name,
      tradingName: input.tradingName ?? input.name,
    })
    .returning({
      id: departments.id,
      name: departments.name,
      tradingName: departments.tradingName,
      active: departments.active,
    });
  const staffLanguage = await readStarterStaffLanguage(tx);
  await seedTableTypes(tx, row!.id, staffLanguage);
  const menuId = await readDefaultMenuId(tx);
  if (menuId !== null) await placeOpenPeriod(tx, row!.id, menuId, staffLanguage);
  return row!;
}

export async function updateDepartment(
  tx: Transaction,
  departmentId: string,
  input: {
    name?: string;
    tradingName?: string;
    needsClearing?: boolean;
    lateSendNeedsManager?: boolean;
    estimatedMarginBp?: number | null;
  },
): Promise<void> {
  await assertDepartment(tx, departmentId);
  if (input.name !== undefined) await requireDepartmentName(tx, input.name, departmentId);
  if (
    input.name !== undefined ||
    input.tradingName !== undefined ||
    input.needsClearing !== undefined ||
    input.lateSendNeedsManager !== undefined ||
    input.estimatedMarginBp !== undefined
  )
    await tx
      .update(departments)
      .set({
        ...(input.name === undefined ? {} : { name: input.name }),
        ...(input.tradingName === undefined ? {} : { tradingName: input.tradingName }),
        ...(input.needsClearing === undefined ? {} : { needsClearing: input.needsClearing }),
        ...(input.lateSendNeedsManager === undefined
          ? {}
          : { lateSendNeedsManager: input.lateSendNeedsManager }),
        ...(input.estimatedMarginBp === undefined
          ? {}
          : { estimatedMarginBp: input.estimatedMarginBp }),
      })
      .where(eq(departments.id, departmentId));
}

export type VenueReadinessIssue =
  | { code: "venue.default_station_missing" }
  | { code: "venue.department_missing" }
  | { code: "zone.department_missing"; zoneId: string; zoneName: string }
  | { code: "department.no_periods"; departmentId: string; departmentName: string }
  | { code: "zone.menu_unpublished"; zoneId: string; zoneName: string }
  | {
      code: "zone.menu_empty";
      zoneId: string;
      zoneName: string;
      menuId: string;
      menuName: string;
    }
  | {
      code: "special_day.date_shared";
      date: LocalDate;
      specialDayId: string;
      specialDayName: string;
      otherSpecialDayId: string;
      otherSpecialDayName: string;
    };

/** Describe configuration that prevents an active zone from accepting new orders, and, for the
 *  current and next year, each special-day date that falls where another special day applies. */
export async function listVenueReadiness(
  tx: Transaction,
  at: Date = new Date(),
): Promise<VenueReadinessIssue[]> {
  const [defaultStation] = await tx
    .select({ id: kitchenStations.id })
    .from(kitchenStations)
    .where(and(eq(kitchenStations.isDefault, true), eq(kitchenStations.active, true)))
    .limit(1);
  const clashes = await specialDayReadiness(tx, at);
  const issues: VenueReadinessIssue[] = [
    ...(defaultStation === undefined ? [{ code: "venue.default_station_missing" as const }] : []),
    ...clashes.map((clash) => ({
      code: "special_day.date_shared" as const,
      ...clash,
    })),
  ];
  const activeDepartments = await tx
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(eq(departments.active, true))
    .orderBy(asc(departments.name), asc(departments.id));
  if (activeDepartments.length === 0) return [...issues, { code: "venue.department_missing" }];
  const placed = await tx
    .selectDistinct({ departmentId: openingHours.departmentId })
    .from(openingHours)
    .where(
      and(
        inArray(
          openingHours.departmentId,
          activeDepartments.map((department) => department.id),
        ),
        isNotNull(openingHours.seasonId),
        isNotNull(openingHours.periodId),
      ),
    );
  const placedDepartments = new Set(placed.map((row) => row.departmentId));
  for (const department of activeDepartments) {
    if (!placedDepartments.has(department.id))
      issues.push({
        code: "department.no_periods",
        departmentId: department.id,
        departmentName: department.name,
      });
  }

  const zones = await tx
    .select({
      id: floorZones.id,
      name: floorZones.name,
      departmentId: floorZones.departmentId,
      departmentActive: departments.active,
    })
    .from(floorZones)
    .leftJoin(departments, eq(departments.id, floorZones.departmentId))
    .where(eq(floorZones.active, true))
    .then((rows) => rows.sort(compareNamedLabels));

  issues.push(
    ...zones.flatMap((zone): VenueReadinessIssue[] => {
      if (zone.departmentActive !== true) {
        return [{ code: "zone.department_missing", zoneId: zone.id, zoneName: zone.name }];
      }
      return [];
    }),
  );
  const ready = zones.filter((zone) => zone.departmentActive === true);
  if (ready.length === 0) return issues;
  const liveByZone = await liveDocumentsByZone(tx);
  for (const zone of ready) {
    const published = liveByZone.get(zone.id) ?? [];
    if (published.length === 0) {
      issues.push({ code: "zone.menu_unpublished", zoneId: zone.id, zoneName: zone.name });
      continue;
    }
    for (const { menuId, document } of published) {
      if (documentOffers(document).length === 0) {
        issues.push({
          code: "zone.menu_empty",
          zoneId: zone.id,
          zoneName: zone.name,
          menuId,
          menuName: document.menuName,
        });
      }
    }
  }
  return issues;
}

export async function configureZone(
  tx: Transaction,
  input: {
    zoneId: string;
    departmentId: string;
    orderStart?: OrderStart;
  },
  phonePaymentAvailable?: (tx: Transaction) => Promise<boolean>,
  moveZoneBookings?: import("@waitron/module").CoreServices["moveZoneBookings"],
): Promise<void> {
  const [zone] = await tx
    .select({ id: floorZones.id, departmentId: floorZones.departmentId })
    .from(floorZones)
    .where(and(eq(floorZones.id, input.zoneId), eq(floorZones.active, true)));
  if (zone === undefined) throw new AppError("service_zone.not_found", { zoneId: input.zoneId });
  const [department] = await tx
    .select({ id: departments.id, active: departments.active })
    .from(departments)
    .where(and(eq(departments.id, input.departmentId), eq(departments.active, true)));
  if (department === undefined) {
    throw new AppError("department.not_found", { departmentId: input.departmentId });
  }
  if (zone.departmentId !== input.departmentId) {
    const [blocked] = await profilesBlockedByZoneChange(tx, [zone.id], {
      movingToDepartmentId: input.departmentId,
    });
    if (blocked !== undefined)
      throw new AppError("zone.profile_in_use", { zoneId: zone.id, profileId: blocked.id });
    await clearZoneMenus(tx, [zone.id]);
    await moveTableTypes(tx, zone.id, input.departmentId);
    await moveZoneBookings?.(tx, zone.id, input.departmentId);
  }
  await tx
    .update(floorZones)
    .set({
      departmentId: input.departmentId,
      ...(input.orderStart === undefined ? {} : { orderStart: input.orderStart }),
    })
    .where(and(eq(floorZones.id, input.zoneId), eq(floorZones.active, true)));
  if (zone.departmentId !== input.departmentId || input.orderStart !== undefined)
    await applyCounterService(
      tx,
      eq(floorZones.id, input.zoneId),
      input.orderStart === undefined ? "departmentId" : "orderStart",
    );
  if (zone.departmentId !== input.departmentId)
    await checkTableOrdering(tx, zone.id, phonePaymentAvailable, true);
  // A zone cell may name only its department's periods.
  await tx
    .delete(routingCellPeriods)
    .where(
      and(
        inArray(
          routingCellPeriods.periodId,
          tx
            .select({ id: menuPeriods.id })
            .from(menuPeriods)
            .where(ne(menuPeriods.departmentId, input.departmentId)),
        ),
        inArray(
          routingCellPeriods.cellId,
          tx
            .select({ id: routingCells.id })
            .from(routingCells)
            .where(eq(routingCells.zoneId, input.zoneId)),
        ),
      ),
    );
}

export async function createServiceZone(
  tx: Transaction,
  input: {
    name: string;
    departmentId: string;
    orderStart?: OrderStart;
  },
): Promise<{ id: string }> {
  const [department] = await tx
    .select({ id: departments.id })
    .from(departments)
    .where(and(eq(departments.id, input.departmentId), eq(departments.active, true)));
  if (department === undefined)
    throw new AppError("department.not_found", { departmentId: input.departmentId });
  let zoneId: string;
  try {
    const [zone] = await tx
      .insert(floorZones)
      .values({
        name: input.name,
        departmentId: input.departmentId,
        orderStart: input.orderStart ?? "table",
      })
      .returning({ id: floorZones.id });
    zoneId = zone!.id;
  } catch (error) {
    if (
      refusalOn(error, UNIQUE_VIOLATION, {
        table: "floor_zones",
        columns: ["name"],
      })
    ) {
      throw new AppError("zone.name_taken", { name: input.name });
    }
    throw error;
  }
  return { id: zoneId };
}

export async function resolveZoneContext(
  tx: Transaction,
  zoneId: string,
): Promise<OrderServiceContext & { departmentName: string }> {
  const [row] = await tx
    .select({
      zoneId: floorZones.id,
      departmentId: departments.id,
      departmentName: departments.name,
      tablePayFirst: floorZones.tablePayFirst,
      zoneOrderStart: floorZones.orderStart,
      zonePaidWhen: floorZones.paidWhen,
      departmentPaidWhen: departments.paidWhen,
    })
    .from(floorZones)
    .innerJoin(departments, eq(departments.id, floorZones.departmentId))
    .where(
      and(eq(floorZones.id, zoneId), eq(departments.active, true), eq(floorZones.active, true)),
    );
  if (row === undefined) throw new AppError("service_zone.not_found", { zoneId });
  const table = row.zoneOrderStart !== "counter";
  return {
    zoneId: row.zoneId,
    departmentId: row.departmentId,
    departmentName: row.departmentName,
    serviceMode: table ? "table_tab" : (row.zonePaidWhen ?? row.departmentPaidWhen ?? "prepay"),
    tablePayFirst: table && row.tablePayFirst,
  };
}

type DepartmentSalePolicyRow = typeof departments.$inferSelect;

export interface EffectiveSalePolicy {
  orderStart: "table" | "counter";
  zoneId: string;
  departmentId: string;
  departmentName: string;
  tradingName: string;
  paidWhen: DepartmentSalePolicyRow["paidWhen"];
  collectionNumber: DepartmentSalePolicyRow["collectionNumber"];
  printTradingName: boolean;
  dining: DepartmentSalePolicyRow["dining"];
  diningStartsAs: DepartmentSalePolicyRow["diningStartsAs"];
}

export async function resolveSalePolicy(
  tx: Transaction,
  zoneId: string,
): Promise<EffectiveSalePolicy> {
  const [row] = await tx
    .select({
      zoneId: floorZones.id,
      departmentId: departments.id,
      departmentName: departments.name,
      tradingName: departments.tradingName,
      departmentPaidWhen: departments.paidWhen,
      departmentCollectionNumber: departments.collectionNumber,
      printTradingName: departments.printTradingName,
      dining: departments.dining,
      diningStartsAs: departments.diningStartsAs,
      zoneOrderStart: floorZones.orderStart,
      zonePaidWhen: floorZones.paidWhen,
      zoneCollectionNumber: floorZones.collectionNumber,
    })
    .from(floorZones)
    .innerJoin(departments, eq(departments.id, floorZones.departmentId))
    .where(and(eq(floorZones.id, zoneId), eq(departments.active, true)));
  if (row === undefined) throw new AppError("service_zone.not_found", { zoneId });
  return {
    zoneId: row.zoneId,
    departmentId: row.departmentId,
    departmentName: row.departmentName,
    tradingName: row.tradingName,
    orderStart: row.zoneOrderStart ?? "table",
    paidWhen: row.zonePaidWhen ?? row.departmentPaidWhen,
    collectionNumber: row.zoneCollectionNumber ?? row.departmentCollectionNumber,
    printTradingName: row.printTradingName,
    dining: row.dining,
    diningStartsAs: row.diningStartsAs,
  };
}

export async function saleReceiptHeader(tx: Transaction, zoneId: string | null) {
  const policy = zoneId === null ? null : await resolveSalePolicy(tx, zoneId);
  return {
    departmentId: policy?.departmentId ?? null,
    tradingName: policy?.tradingName ?? "",
    printsTradingName: policy?.printTradingName ?? false,
  };
}

type DepartmentPolicyField = Pick<
  DepartmentSalePolicyRow,
  "paidWhen" | "collectionNumber" | "printTradingName" | "dining" | "diningStartsAs"
>;
type ZonePolicyField = Pick<typeof floorZones.$inferSelect, "paidWhen" | "collectionNumber"> & {
  orderStart: OrderStart;
};

export async function listSalePolicies(tx: Transaction) {
  const activeDepartments = await listDepartments(tx);
  const activeZones = await listServiceZones(tx);
  const departmentIds = new Set(activeDepartments.map((department) => department.id));
  const zoneIds = new Set(activeZones.map((zone) => zone.id));
  const departmentRows = await tx
    .select({
      departmentId: departments.id,
      paidWhen: departments.paidWhen,
      collectionNumber: departments.collectionNumber,
      printTradingName: departments.printTradingName,
      dining: departments.dining,
      diningStartsAs: departments.diningStartsAs,
    })
    .from(departments)
    .where(inArray(departments.id, [...departmentIds]));
  const zoneRows = await tx
    .select({
      zoneId: floorZones.id,
      orderStart: floorZones.orderStart,
      paidWhen: floorZones.paidWhen,
      collectionNumber: floorZones.collectionNumber,
      tablePayFirst: floorZones.tablePayFirst,
    })
    .from(floorZones)
    .where(and(eq(floorZones.active, true), inArray(floorZones.id, [...zoneIds])));
  const departmentsById = new Map(departmentRows.map((row) => [row.departmentId, row]));
  const zonesById = new Map(zoneRows.map((row) => [row.zoneId, row]));
  return {
    departments: departmentRows,
    zones: activeZones.map((zone) => {
      const raw = zonesById.get(zone.id) ?? {
        zoneId: zone.id,
        orderStart: null,
        paidWhen: null,
        collectionNumber: null,
        tablePayFirst: false,
      };
      const inherited = departmentsById.get(zone.departmentId);
      const orderStart = raw.orderStart ?? "table";
      return {
        ...raw,
        effective: {
          orderStart,
          tablePayFirst: orderStart === "table" && raw.tablePayFirst,
          paidWhen: raw.paidWhen ?? inherited?.paidWhen ?? "prepay",
          collectionNumber: raw.collectionNumber ?? inherited?.collectionNumber ?? "none",
          printTradingName: inherited?.printTradingName ?? false,
        },
      };
    }),
  };
}

export async function setDepartmentSalePolicyField<K extends keyof DepartmentPolicyField>(
  tx: Transaction,
  departmentId: string,
  field: K,
  value: DepartmentPolicyField[K],
): Promise<void> {
  await assertDepartment(tx, departmentId);
  await tx
    .update(departments)
    .set({ [field]: value })
    .where(eq(departments.id, departmentId));
}

export async function setZoneSalePolicyOverride<K extends keyof ZonePolicyField>(
  tx: Transaction,
  zoneId: string,
  field: K,
  value: ZonePolicyField[K],
): Promise<void> {
  const zone = (await listServiceZones(tx)).find((row) => row.id === zoneId);
  if (!zone) throw new AppError("service_zone.not_found", { zoneId });
  if (field === "orderStart" && value === "table" && zone.serviceMode !== "table_tab") {
    const waiting = await waitingCollections(tx, [zoneId], new Date(), "table");
    if (waiting.length)
      throw new AppError("zone.collection_waiting", {
        zoneId,
        zoneName: zone.name,
        count: waiting.length,
        displayName: waiting.flatMap((row) => row.targets.map((target) => target.name)).join(", "),
      });
  }
  await tx
    .update(floorZones)
    .set({ [field]: value })
    .where(and(eq(floorZones.id, zoneId), eq(floorZones.active, true)));
  if (field === "orderStart" && value !== "table")
    await applyCounterService(tx, eq(floorZones.id, zoneId), "orderStart");
}

export interface DepartmentEditInput
  extends
    Pick<DepartmentPolicyField, "paidWhen" | "collectionNumber">,
    Partial<Pick<DepartmentPolicyField, "dining" | "diningStartsAs">> {
  name: string;
  tradingName: string;
  transfers?: { receivingProfileId: string | null; destinationDepartmentIds: string[] };
  needsClearing?: boolean;
  lateSendNeedsManager?: boolean;
  estimatedMarginBp?: number | null;
  noOrderWarnMinutes?: number | null;
  quietWarnMinutes?: number | null;
  orderDeviceIds?: string[];
  phoneOrders?: boolean;
  phonePayment?: boolean;
  approveEveryOrder?: boolean;
  approvalDishes?: number;
  approvalCents?: number;
}

export async function saveDepartmentEditSettings(
  tx: Transaction,
  departmentId: string,
  input: DepartmentEditInput,
) {
  await updateDepartment(tx, departmentId, {
    name: input.name,
    tradingName: input.tradingName,
    ...(input.needsClearing === undefined ? {} : { needsClearing: input.needsClearing }),
    ...(input.lateSendNeedsManager === undefined
      ? {}
      : { lateSendNeedsManager: input.lateSendNeedsManager }),
    ...(input.estimatedMarginBp === undefined
      ? {}
      : { estimatedMarginBp: input.estimatedMarginBp }),
  });
  const [before] = await tx
    .select({
      orders: departments.phoneOrders,
      payment: departments.phonePayment,
      tills: departments.orderDeviceIds,
    })
    .from(departments)
    .where(eq(departments.id, departmentId));
  const settings = {
    phoneOrders: input.phoneOrders,
    orderDeviceIds: input.orderDeviceIds,
    phonePayment: input.phonePayment,
    noOrderWarnMinutes: input.noOrderWarnMinutes,
    quietWarnMinutes: input.quietWarnMinutes,
    approveEveryOrder: input.approveEveryOrder,
    approvalDishes: input.approvalDishes,
    approvalCents: input.approvalCents,
    paidWhen: input.paidWhen,
    collectionNumber: input.collectionNumber,
    ...(input.dining === undefined ? {} : { dining: input.dining }),
    ...(input.diningStartsAs === undefined ? {} : { diningStartsAs: input.diningStartsAs }),
  };
  await tx.update(departments).set(settings).where(eq(departments.id, departmentId));
  if (input.transfers !== undefined)
    await setDepartmentTransferSettings(tx, departmentId, input.transfers);
  return {
    addedTills: input.orderDeviceIds?.filter((id) => !before!.tills?.includes(id)),
    enabling: input.phoneOrders === true && !before!.orders,
    paymentChanged: input.phonePayment !== undefined && input.phonePayment !== before!.payment,
  };
}

export type ZoneServiceSettingsInput = ZonePolicyField & { tablePayFirst?: boolean };

export type ZoneEditInput = ZoneServiceSettingsInput & {
  name: string;
  orderDeviceIds?: string[] | null;
  phonePayment?: boolean | null;
  approveEveryOrder?: boolean | null;
  tableOrdering?: "on" | "off" | null;
};

interface DepartmentPhoneChange {
  enabling: boolean;
  paymentChanged: boolean;
}

export async function saveZoneSettings(
  tx: Transaction,
  zoneId: string,
  input: ZoneEditInput,
  phonePaymentAvailable?: (tx: Transaction) => Promise<boolean>,
  change?: DepartmentPhoneChange,
): Promise<void> {
  const previous = (await listServiceZones(tx, { withPhone: true })).find(
    (zone) => zone.id === zoneId,
  );
  if (!previous) throw new AppError("service_zone.not_found", { zoneId });
  try {
    await tx
      .update(floorZones)
      .set({
        name: input.name,
        orderDeviceIds: input.orderDeviceIds,
        phonePayment: input.phonePayment,
        approveEveryOrder: input.approveEveryOrder,
        tableOrdering: input.tableOrdering,
      })
      .where(and(eq(floorZones.id, zoneId), eq(floorZones.active, true)));
  } catch (error) {
    if (
      refusalOn(error, UNIQUE_VIOLATION, {
        table: "floor_zones",
        columns: ["name"],
      })
    )
      throw new AppError("zone.name_taken", { name: input.name });
    throw error;
  }
  const unchanged =
    change &&
    previous.serviceMode === "table_tab" &&
    input.orderStart === "table" &&
    !change.enabling &&
    !change.paymentChanged &&
    (input.tableOrdering === undefined || input.tableOrdering === previous.tableOrdering) &&
    (input.phonePayment === undefined || input.phonePayment === previous.phonePayment) &&
    (input.tablePayFirst === undefined || input.tablePayFirst === !!previous.tablePayFirst);
  await saveZoneServiceSettings(
    tx,
    zoneId,
    unchanged
      ? {
          orderStart: input.orderStart,
          paidWhen: input.paidWhen,
          collectionNumber: input.collectionNumber,
        }
      : input,
    phonePaymentAvailable,
    change,
  );
}

export async function saveZoneServiceSettings(
  tx: Transaction,
  zoneId: string,
  input: ZoneServiceSettingsInput,
  phonePaymentAvailable?: (tx: Transaction) => Promise<boolean>,
  change?: DepartmentPhoneChange,
): Promise<void> {
  await setZoneSalePolicyOverride(tx, zoneId, "orderStart", input.orderStart);
  await setZoneSalePolicyOverride(tx, zoneId, "paidWhen", input.paidWhen);
  await setZoneSalePolicyOverride(tx, zoneId, "collectionNumber", input.collectionNumber);
  if (input.tablePayFirst === undefined) {
    if (
      change?.enabling ||
      change?.paymentChanged ||
      ("tableOrdering" in input && input.tableOrdering !== undefined) ||
      ("phonePayment" in input && input.phonePayment !== undefined)
    )
      await checkTableOrdering(tx, zoneId, phonePaymentAvailable, change?.enabling);
    return;
  }
  if (!input.tablePayFirst) await assertNoTablesWaitingForPayment(tx, zoneId);
  if (input.tablePayFirst && (await resolveZoneContext(tx, zoneId)).serviceMode !== "table_tab")
    throw new AppError("management.request_invalid", { field: "tablePayFirst" });
  await tx
    .update(floorZones)
    .set({ tablePayFirst: input.tablePayFirst })
    .where(eq(floorZones.id, zoneId));
  if (input.tablePayFirst)
    await checkTableOrdering(tx, zoneId, phonePaymentAvailable, change?.enabling);
}

export async function checkTableOrdering(
  tx: Transaction,
  zoneId: string,
  available?: (tx: Transaction) => Promise<boolean>,
  enabling = false,
) {
  const [zone] = await activeServiceZones(tx, eq(floorZones.id, zoneId));
  if (!zone?.tablePayFirst || zone.tableOrdering !== "on") return;
  if ((zone.phonePayment ?? zone.departmentPayment) && (await available?.(tx))) return;
  if (enabling && zone.orderingOverride === null) {
    await tx.update(floorZones).set({ tableOrdering: "off" }).where(eq(floorZones.id, zoneId));
    return;
  }
  throw new AppError("management.request_invalid", {
    field: "tablePayFirst",
    reason: "tableOrdering",
    zoneId,
  });
}

async function assertNoTablesWaitingForPayment(tx: Transaction, zoneId: string): Promise<void> {
  const [waiting] = await tx
    .select({ tableNames: parties.tableNames, orderNumber: workingOrders.orderNumber })
    .from(workingOrders)
    .innerJoin(floorZones, eq(floorZones.id, workingOrders.zoneId))
    .innerJoin(workingOrderLines, eq(workingOrderLines.workingOrderId, workingOrders.id))
    .leftJoin(parties, eq(parties.id, workingOrders.partyId))
    .leftJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
    .leftJoin(lineServiceCancellations, eq(lineServiceCancellations.lineId, workingOrderLines.id))
    .where(
      and(
        eq(workingOrders.zoneId, zoneId),
        eq(floorZones.tablePayFirst, true),
        eq(workingOrders.serviceMode, "table_tab"),
        inArray(workingOrders.status, ["open", "placed"]),
        isNull(workingOrderLines.parentLineId),
        isNull(workingOrderLines.groupId),
        isNull(workingOrderLines.sentAt),
        isNull(ticketItems.id),
        sql`${workingOrderLines.quantity} > coalesce(${lineServiceCancellations.quantity}, 0)`,
      ),
    )
    .orderBy(workingOrders.orderNumber)
    .limit(1);
  if (waiting !== undefined)
    throw new AppError("zone.table_payment_waiting", {
      tableName: waiting.tableNames?.join(" / ") || null,
      orderNumber: waiting.orderNumber,
    });
}

async function zoneMenuIdsByZone(tx: Transaction): Promise<Map<string, string[]>> {
  const byZone = new Map<string, string[]>();
  for (const row of await zonePeriodMembership(tx)) {
    const menus = byZone.get(row.zoneId);
    if (menus === undefined) byZone.set(row.zoneId, [row.menuId]);
    else if (!menus.includes(row.menuId)) menus.push(row.menuId);
  }
  return byZone;
}

export async function liveDocumentsByZone(
  tx: Transaction,
): Promise<Map<string, { menuId: string; document: MenuDocument }[]>> {
  const menusOf = await zoneMenuIdsByZone(tx);
  const live = await readLiveDocuments(tx, [...new Set([...menusOf.values()].flat())]);
  return new Map(
    [...menusOf].map(([zoneId, menuIds]) => [
      zoneId,
      menuIds.flatMap((menuId) => {
        const version = live.get(menuId);
        return version === undefined ? [] : [{ menuId, document: version.document }];
      }),
    ]),
  );
}

async function zonePeriodMembership(tx: Transaction, zoneId?: string) {
  const periods = await tx
    .select({
      zoneId: floorZones.id,
      zoneStart: floorZones.orderStart,
      menuId: menuPeriods.menuId,
      zoneMenus: menuPeriods.zoneMenus,
      staffMenuIds: menuPeriods.staffMenuIds,
      periodId: menuPeriods.id,
    })
    .from(menuPeriods)
    .innerJoin(floorZones, eq(floorZones.departmentId, menuPeriods.departmentId))
    .innerJoin(departments, eq(departments.id, menuPeriods.departmentId))
    .where(
      and(
        zoneId === undefined ? undefined : eq(floorZones.id, zoneId),
        eq(floorZones.active, true),
      ),
    )
    .orderBy(asc(menuPeriods.name), asc(menuPeriods.id));
  const customer = periods.flatMap((period) => {
    const { zoneId, periodId, zoneStart } = period;
    const counter = zoneStart === "counter";
    return periodMainMenus(period, { zoneId, counter }).map((menuId) => ({
      zoneId,
      periodId,
      menuId,
      audience: "customer" as const,
    }));
  });
  const staff = periods.flatMap(({ zoneId, periodId, staffMenuIds }) =>
    staffMenuIds.map((menuId) => ({ zoneId, periodId, menuId, audience: "staff" as const })),
  );
  const rows = [...customer, ...staff];
  const ids = [...new Set(rows.map((row) => row.menuId))];
  const active = new Set(
    (
      await tx
        .select({ id: menus.id })
        .from(menus)
        .where(and(eq(menus.active, true), inArray(menus.id, ids)))
    ).map((row) => row.id),
  );
  return rows.filter((row) => active.has(row.menuId));
}

async function zoneMenuIds(tx: Transaction, zoneId: string): Promise<string[]> {
  return [...new Set((await zonePeriodMembership(tx, zoneId)).map((row) => row.menuId))];
}

/**
 * The zone's active, published menus, in the zone's order, each with its live version and
 * document, once every `asserted` version is the live version of one of the zone's active menus
 * (`menu.version_changed`).
 */
async function zoneLiveDocuments(
  tx: Transaction,
  zoneId: string,
  asserted: readonly { menuId: string; versionId: string }[] = [],
  menuIds?: readonly string[],
): Promise<{ menuId: string; versionId: string; document: MenuDocument }[]> {
  const ids = menuIds ?? (await zoneMenuIds(tx, zoneId));
  const live = await assertLiveVersions(tx, ids, asserted);
  return ids.flatMap((menuId) => {
    const version = live.get(menuId);
    return version === undefined ? [] : [{ menuId, ...version }];
  });
}

export type { ServiceZoneOffers } from "./zone-offers.js";
export { mainMenuOffers, offeredKey } from "@waitron/menu/src/placement-offer.js";

export async function listZoneOffers(
  tx: Transaction,
  zoneId: string,
  options: {
    asserted?: readonly { menuId: string; versionId: string }[];
    menuItemIds?: readonly string[];
    includeProductMatches?: boolean;
    at?: Date;
    withDefault?: false;
    closedOrders?: ClosedOrderOptions;
  } = {},
): Promise<ServiceZoneOffers> {
  const context = await resolveZoneContext(tx, zoneId);
  const membership = await zonePeriodMembership(tx, zoneId);
  const published = await zoneLiveDocuments(tx, zoneId, options.asserted, [
    ...new Set(membership.map((row) => row.menuId)),
  ]);
  const at = options.at ?? new Date();
  const state =
    options.withDefault === false
      ? null
      : await zoneServiceState(
          tx,
          zoneId,
          context.departmentId,
          at,
          context.serviceMode === "table_tab" ? "table" : "counter",
          options.closedOrders,
          published,
        );
  const requested = options.menuItemIds === undefined ? undefined : new Set(options.menuItemIds);
  if (requested && options.includeProductMatches) {
    const entries = published.flatMap(({ document }) => documentOffers(document));
    const products = new Set(
      entries.filter((entry) => requested.has(entry.id)).map((entry) => entry.productId),
    );
    for (const entry of entries) if (products.has(entry.productId)) requested.add(entry.id);
  }
  return publishedOffers(tx, published, state, membership, requested);
}

export async function collectionDay(tx: Transaction, zoneId: string, at: Date) {
  const { departmentId } = await resolveZoneContext(tx, zoneId);
  const prepared = await readServiceDay(tx, at);
  const { moment, clock, plan } = prepared;
  const day = await departmentDay(tx, departmentId, moment ?? null, clock, plan);
  const choices = new Map(collectionPeriods(day).map(({ id, menuId }) => [id, menuId]));
  const runs = serviceRuns(day.ranges).flatMap(({ periodId, startsAt, endsAt }) => {
    const menuId = choices.get(periodId);
    return menuId === undefined ? [] : [{ periodId, startsAt, endsAt, menuId }];
  });
  const ids = [...new Set(runs.map((run) => run.menuId))];
  const menus = await zoneLiveDocuments(tx, zoneId, [], ids);
  const published = new Set(menus.map((menu) => menu.menuId));
  const closures = await zoneClosureDays(tx, [zoneId], at, prepared);
  const closed = closures.zones.get(zoneId)?.ranges ?? [];
  const service = serviceForDay(departmentId, at, clock, moment ?? null, day).lastOrders;
  return {
    service: service && {
      ...service,
      // Even a period without an online menu keeps the kitchen open for the next one.
      runs: service.runs.map((run) => {
        const id = choices.get(run.periodId);
        return { ...run, menuIds: id && published.has(id) ? [id] : [] };
      }),
    },
    endAt: closures.dayContext?.endAt,
    businessDay: moment?.businessDay ?? null,
    periods: runs.filter((run) => published.has(run.menuId)),
    menus,
    closed,
  };
}

export async function collectionOffers(tx: Transaction, zoneId: string, at: Date) {
  const { departmentId } = await resolveZoneContext(tx, zoneId);
  const state = await zoneServiceState(tx, zoneId, departmentId, at, "collection");
  const { service } = state;
  const published = await zoneLiveDocuments(tx, zoneId, [], service.orderableMenuIds);
  const offers = await publishedOffers(tx, published, state);
  return { service, offers };
}

/** {@link listZoneOffers}' set menus, without serving the zone's other offers; a zone whose menus
 *  hold no set menu answers no selling versions either, without reading its timetable. A
 *  `ZoneSelling` supplies the zone's menu ids and the orderable ones, so neither the zone's menu
 *  list nor its timetable is read. */
export async function listZoneSetMenus(
  tx: Transaction,
  zoneId: string,
  when: Date | ZoneSelling = new Date(),
): Promise<ZoneSetMenus> {
  const timed = when instanceof Date;
  const published = await zoneLiveDocuments(tx, zoneId, [], timed ? undefined : when.menuIds);
  if (!published.some(({ document }) => Object.keys(document.setMenus ?? {}).length > 0))
    return { setMenus: [], sellingVersionIds: [] };
  const orderableMenuIds = timed
    ? await orderableMenuIdsAt(tx, zoneId, when)
    : when.orderableMenuIds;
  const isOrderable = (menuId: string) => orderableMenuIds.includes(menuId);
  const copies = zoneSetMenuCopies(published, isOrderable);
  const { setMenuOffers } = await applyLiveFields(tx, [], undefined, [...copies.values()]);
  return {
    setMenus: servedSetMenus(copies, setMenuOffers),
    sellingVersionIds: published
      .filter(({ menuId }) => isOrderable(menuId))
      .map(({ versionId }) => versionId),
  };
}

async function orderableMenuIdsAt(tx: Transaction, zoneId: string, at: Date) {
  const { departmentId, serviceMode } = await resolveZoneContext(tx, zoneId);
  const service = await resolveDepartmentService(tx, departmentId, at, {
    ...(await readServiceDay(tx, at)),
    zone: { zoneId, counter: serviceMode !== "table_tab" },
  });
  return service.orderableMenuIds;
}

/**
 * The {@link offeredKey} of each item that the live version of some listed menu of the zone
 * offers on its own: a product as an offer, a variant as one its product's offer lists. An offer
 * marked not sold separately adds neither, and a listed menu that is not one of the zone's is left
 * out.
 */
export async function productsOfferedIn(
  tx: Transaction,
  zoneId: string,
  menuIds: readonly string[],
  items: readonly { productId: string; variantId: string | null }[],
  options?: { includeSetMenus: true },
): Promise<ReadonlySet<string>> {
  if (menuIds.length === 0 || items.length === 0) return new Set();
  const zoneMenus = new Set(await zoneMenuIds(tx, zoneId));
  const live = await zoneLiveDocuments(
    tx,
    zoneId,
    [],
    menuIds.filter((menuId) => zoneMenus.has(menuId)),
  );
  const offered = new Set<string>();
  for (const { document } of live) {
    const offers = [
      ...documentOffers(document).filter(({ ordering }) => ordering !== "not_sold_separately"),
      ...(options?.includeSetMenus === true ? documentSetMenuOffers(document) : []),
    ];
    for (const offer of offers) {
      offered.add(offeredKey(offer.productId, null));
      for (const variant of offer.variants) offered.add(offeredKey(offer.productId, variant.id));
    }
  }
  return new Set(
    items
      .map((item) => offeredKey(item.productId, item.variantId))
      .filter((key) => offered.has(key)),
  );
}

export async function menuState(
  tx: Transaction,
  zoneId: string,
  at: Date = new Date(),
  closedOrders?: ClosedOrderOptions,
): Promise<ZoneMenuState> {
  const [zone] = await tx
    .select({
      departmentId: floorZones.departmentId,
      zoneStart: floorZones.orderStart,
    })
    .from(floorZones)
    .innerJoin(departments, eq(departments.id, floorZones.departmentId))
    .where(and(eq(floorZones.id, zoneId), eq(floorZones.active, true)));
  if (zone?.departmentId == null)
    return {
      service: {
        open: false,
        zoneOpen: true,
        periodName: null,
        periodOccurrenceKey: null,
        nextPeriod: null,
        keepOpen: null,
        closedZoneName: null,
      },
      defaultMenuId: null,
      menus: [],
      unavailable: { products: [], optionLabels: [] },
      liveFields: NO_LIVE_FIELDS,
      lastOrdersRevision: await lastOrdersRevision(tx, undefined),
    };
  const published = await zoneLiveDocuments(tx, zoneId);
  const { service, zoneOpen, closedZoneName, closedOrder } = await zoneServiceState(
    tx,
    zoneId,
    zone.departmentId,
    at,
    zone.zoneStart ?? "table",
    closedOrders,
    published,
  );
  const ended = new Map(service.endedMenus.map((menu) => [menu.menuId, menu]));
  const live = await readLiveState(
    tx,
    published.map((menu) => menu.document),
    true,
  );
  return {
    service: {
      open: service.open,
      zoneOpen,
      periodName: service.periodName,
      periodOccurrenceKey: service.periodOccurrenceKey,
      nextPeriod: service.nextPeriod,
      keepOpen: service.keepOpen,
      closedZoneName,
      ...(closedOrder && { closedOrder }),
    },
    defaultMenuId: servedDefault(
      service,
      published.map((menu) => menu.menuId),
    ),
    menus: published.map(({ menuId, versionId }) => ({
      menuId,
      versionId,
      orderable: service.orderableMenuIds.includes(menuId),
      endedPeriodName: ended.get(menuId)?.periodName ?? null,
      pricingMenuId:
        ended.get(menuId)?.sourceMenuIds[0] ??
        (service?.orderableMenuIds.includes(menuId)
          ? (service.customerMenuId ?? undefined)
          : undefined),
    })),
    ...live,
    lastOrdersRevision: await lastOrdersRevision(tx, service.lastOrders),
  };
}

/**
 * Today's runs and their stop instants, and with them what decides each dish's station: the
 * Routes, the category tree, and the stations' names, whether they are active or the default, and
 * today's closures. A product moved to another category is not counted.
 */
async function lastOrdersRevision(
  tx: Transaction,
  service: LastOrderService | undefined,
): Promise<string> {
  const runs = service?.runs ?? [];
  // A stop in the hour the clocks repeat has a second instant once they go back.
  const stops = runs.map((run) =>
    [null, ...run.offsets].map((route) => stopInstant(service!, run, route)),
  );
  const hash = createHash("sha256").update(JSON.stringify([runs, stops]));
  if (runs.length === 0) return hash.digest("hex");
  // One statement: every open till asks for this at each menu-state poll.
  const { rows } = await tx.execute<{ routing: string }>(sql`
    select json_array(
      (select json_group_array(json_array(id, category_id, product_id, zone_id, station_id,
         no_preparation, no_category) order by id) from ${routingCells}),
      (select json_group_array(json_array(cell_id, period_id, station_id, no_preparation)
         order by cell_id, period_id) from ${routingCellPeriods}),
      (select json_group_array(json_array(id, parent_id) order by id) from ${categories}),
      (select json_group_array(json_array(id, name, active, is_default, closed_on_day,
         closed_sends_to_station_id) order by id) from ${kitchenStations})
    ) as routing
  `);
  return hash.update(rows[0]!.routing).digest("hex");
}

/**
 * A new order's zone: the one named, else the profile's starting zone when the profile has a
 * department, else the venue's counter default. A named zone is not checked against the profile
 * here.
 */
export async function resolveNewOrderZone(
  tx: Transaction,
  input: { zoneId?: string | null; profileId?: string | null },
): Promise<{
  zoneId: string;
  departmentId: string;
  departmentName: string;
  serviceMode: ServiceMode;
}> {
  if (input.zoneId !== undefined && input.zoneId !== null) {
    return resolveZoneContext(tx, input.zoneId);
  }
  if (input.profileId !== undefined && input.profileId !== null) {
    const zones = await readProfileZones(tx, input.profileId);
    if (zones.departmentId !== null) {
      if (zones.startingZoneId === null) {
        throw new AppError("device_profile.no_service_zone", { profileId: input.profileId });
      }
      return resolveZoneContext(tx, zones.startingZoneId);
    }
  }
  const [policy] = await tx
    .select({ zoneId: floorZones.id })
    .from(floorZones)
    .where(and(eq(floorZones.isCounterDefault, true), eq(floorZones.active, true)));
  if (policy === undefined) throw new AppError("service_zone.default_missing", {});
  return resolveZoneContext(tx, policy.zoneId);
}

/** Snapshot the zone's current department and payment flow when a new order opens. */
export async function recordOrderServiceContext(
  tx: Transaction,
  workingOrderId: string,
  zoneId: string,
): Promise<void> {
  const {
    zoneId: resolvedZoneId,
    departmentId,
    serviceMode,
  } = await resolveZoneContext(tx, zoneId);
  await tx
    .update(workingOrders)
    .set({ zoneId: resolvedZoneId, departmentId, serviceMode })
    .where(eq(workingOrders.id, workingOrderId));
}

/** Adopt a new zone's current department and service mode while retaining existing line snapshots. */
export async function retargetOrderServiceContext(
  tx: Transaction,
  workingOrderId: string,
  zoneId: string,
): Promise<void> {
  const context = await resolveZoneContext(tx, zoneId);
  const previous = await getOrderServiceContext(tx, workingOrderId);
  if (previous.departmentId !== context.departmentId) {
    await withdrawPendingDepartmentTransfers(tx, [workingOrderId]);
  }
  const updated = await tx
    .update(workingOrders)
    .set({
      zoneId: context.zoneId,
      departmentId: context.departmentId,
      serviceMode: context.serviceMode,
    })
    .where(eq(workingOrders.id, workingOrderId))
    .returning({ workingOrderId: workingOrders.id });
  if (updated.length === 0) {
    throw new AppError("order.service_context_missing", { workingOrderId });
  }
}

export async function getOrderServiceContext(
  tx: Transaction,
  workingOrderId: string,
): Promise<OrderServiceContext> {
  const row = await findOrderServiceContext(tx, workingOrderId);
  if (row === null) throw new AppError("order.service_context_missing", { workingOrderId });
  return row;
}

export async function findOrderServiceContext(
  tx: Transaction,
  workingOrderId: string,
): Promise<OrderServiceContext | null> {
  const [row] = await tx
    .select({
      zoneId: workingOrders.zoneId,
      departmentId: workingOrders.departmentId,
      serviceMode: workingOrders.serviceMode,
      tablePayFirst: floorZones.tablePayFirst,
    })
    .from(workingOrders)
    .leftJoin(floorZones, eq(floorZones.id, workingOrders.zoneId))
    .where(eq(workingOrders.id, workingOrderId));
  if (row?.zoneId == null || row.departmentId === null || row.serviceMode === null) return null;
  return {
    zoneId: row.zoneId,
    departmentId: row.departmentId,
    serviceMode: row.serviceMode as ServiceMode,
    tablePayFirst: row.serviceMode === "table_tab" && row.tablePayFirst === true,
  };
}

/** `orderId` must be table-qualified so a base-table query correlates to its outer order. */
export function orderZoneIdSql(orderId: SQL): SQL {
  return sql`(select wz.zone_id from working_orders wz
    where wz.id = ${orderId})`;
}

/**
 * A WHERE condition that holds for an order whose recorded zone is one of `zoneIds`, or that has no
 * recorded zone. `orderId` is the outer query's order id, table-qualified.
 */
export function orderInZones(orderId: SQL, zoneIds: readonly string[]): SQL {
  const outside =
    zoneIds.length === 0
      ? sql``
      : sql` and wz.zone_id not in (${sql.join(
          zoneIds.map((zoneId) => sql`${zoneId}`),
          sql`, `,
        )})`;
  return sql`not exists (select 1 from working_orders wz
    where wz.id = ${orderId} and wz.zone_id is not null${outside})`;
}

/** Each named order's stored service mode, read at once; an order with no context is absent. */
export async function findOrderServiceModes(
  tx: Transaction,
  workingOrderIds: readonly string[],
): Promise<ReadonlyMap<string, ServiceMode>> {
  if (workingOrderIds.length === 0) return new Map();
  const rows = await tx
    .select({
      workingOrderId: workingOrders.id,
      serviceMode: workingOrders.serviceMode,
    })
    .from(workingOrders)
    .where(inArray(workingOrders.id, [...workingOrderIds]));
  return new Map(
    rows.flatMap(({ workingOrderId, serviceMode }) =>
      serviceMode === null ? [] : [[workingOrderId, serviceMode as ServiceMode]],
    ),
  );
}

/** Each named order's recorded service zone in one read; an order with no context is absent. */
export async function findOrderServiceZones(
  tx: Transaction,
  workingOrderIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (workingOrderIds.length === 0) return new Map();
  const rows = await tx
    .select({
      workingOrderId: workingOrders.id,
      zoneId: workingOrders.zoneId,
    })
    .from(workingOrders)
    .where(inArray(workingOrders.id, [...workingOrderIds]));
  return new Map(
    rows.flatMap(({ workingOrderId, zoneId }) =>
      zoneId === null ? [] : [[workingOrderId, zoneId]],
    ),
  );
}

export async function listWorkingLineContexts(
  tx: Transaction,
  workingOrderId: string,
  lineIds?: readonly string[],
): Promise<
  {
    workingOrderLineId: string;
    menuItemId: string;
    menuId: string;
    menuVersionId: string | null;
    menuName: string;
    departmentId: string;
    categoryName: string;
    unitId: string;
    unitName: Record<string, string>;
    unitPrecision: number;
    hardwareUnit: HardwareUnit | null;
  }[]
> {
  const rows = await tx
    .select({
      workingOrderLineId: workingOrderLines.id,
      menuItemId: workingOrderLines.menuItemId,
      menuId: workingOrderLines.menuId,
      menuVersionId: workingOrderLines.menuVersionId,
      menuName: workingOrderLines.menuName,
      departmentId: workingOrderLines.offerDepartmentId,
      categoryName: workingOrderLines.offerCategoryName,
      unitId: workingOrderLines.unitId,
      unitName: workingOrderLines.offerUnitName,
      unitPrecision: workingOrderLines.offerUnitPrecision,
      hardwareUnit: workingOrderLines.hardwareUnit,
    })
    .from(workingOrderLines)
    .where(
      and(
        eq(workingOrderLines.workingOrderId, workingOrderId),
        isNotNull(workingOrderLines.menuItemId),
        lineIds === undefined ? undefined : inArray(workingOrderLines.id, [...lineIds]),
      ),
    );
  // The context CHECK pairs the required offer fields with menu_item_id.
  return rows.map((row) => ({
    ...row,
    menuItemId: row.menuItemId!,
    menuId: row.menuId!,
    menuName: row.menuName!,
    departmentId: row.departmentId!,
    categoryName: row.categoryName!,
    unitId: row.unitId!,
    unitName: row.unitName!,
    unitPrecision: row.unitPrecision!,
    hardwareUnit: row.hardwareUnit,
  }));
}

/** Which of `lineIds` were sold in Each when their context was recorded. */
export async function readLinesSoldInEach(
  tx: Transaction,
  lineIds: readonly string[],
): Promise<Set<string>> {
  if (lineIds.length === 0) return new Set();
  const rows = await tx
    .select({
      workingOrderLineId: workingOrderLines.id,
      soldInEach: workingOrderLines.soldInEach,
    })
    .from(workingOrderLines)
    .where(
      inArray(workingOrderLines.id, sql`(select value from json_each(${JSON.stringify(lineIds)}))`),
    );
  return new Set(rows.filter((row) => row.soldInEach).map((row) => row.workingOrderLineId));
}

/**
 * The period name of each of `lineIds` whose context records a late send, and whether someone
 * agreed to it (`agreed` is false where the send asked nobody); unmarked lines are absent.
 */
export async function readLateSendMarks(
  tx: Transaction,
  lineIds: readonly string[],
): Promise<ReadonlyMap<string, LateSendMark>> {
  if (lineIds.length === 0) return new Map();
  const rows = await tx
    .select({
      workingOrderLineId: workingOrderLines.id,
      latePeriodName: workingOrderLines.latePeriodName,
      lateConfirmedBy: workingOrderLines.lateConfirmedBy,
    })
    .from(workingOrderLines)
    .where(
      and(inArray(workingOrderLines.id, [...lineIds]), isNotNull(workingOrderLines.latePeriodName)),
    );
  return new Map(
    rows.map((row) => [
      row.workingOrderLineId,
      { periodName: row.latePeriodName!, agreed: row.lateConfirmedBy !== null },
    ]),
  );
}

/**
 * Mark each line as sent after its period: `confirmedBy` is the person who agreed to send it, or
 * null where the send asked nobody.
 */
export async function recordLateSendMarks(
  tx: Transaction,
  marks: readonly (NonNullable<LineContextInput["late"]> & { lineId: string })[],
): Promise<void> {
  for (const mark of marks) {
    await tx
      .update(workingOrderLines)
      .set({
        latePeriodId: mark.periodId,
        lateStationId: mark.stationId ?? null,
        latePeriodName: mark.periodName,
        lateConfirmedBy: mark.confirmedBy,
      })
      .where(and(eq(workingOrderLines.id, mark.lineId), isNotNull(workingOrderLines.menuItemId)));
  }
}

export async function readSentLineNutrition(
  tx: Transaction,
  lineIds: readonly string[],
): Promise<
  ReadonlyMap<string, NonNullable<(typeof workingOrderLines.$inferSelect)["sentNutrition"]>>
> {
  if (lineIds.length === 0) return new Map();
  const rows = await tx
    .select({
      id: workingOrderLines.id,
      nutrition: workingOrderLines.sentNutrition,
    })
    .from(workingOrderLines)
    .where(inArray(workingOrderLines.id, [...lineIds]));
  return new Map(rows.flatMap((row) => (row.nutrition === null ? [] : [[row.id, row.nutrition]])));
}

export async function recordSentLineNutrition(
  tx: Transaction,
  rows: readonly {
    lineId: string;
    nutrition: NonNullable<(typeof workingOrderLines.$inferSelect)["sentNutrition"]>;
  }[],
): Promise<void> {
  for (const row of rows) {
    await tx
      .update(workingOrderLines)
      .set({ sentNutrition: row.nutrition })
      .where(and(eq(workingOrderLines.id, row.lineId), isNotNull(workingOrderLines.menuItemId)));
  }
}

export async function lineContextColumns(
  tx: Transaction,
  workingOrderId: string,
  lines: readonly LineContextInput[],
  offers: ZoneOffers,
): Promise<ReadonlyMap<string, LineContextColumns>> {
  if (lines.length === 0) return new Map();
  const context = await getOrderServiceContext(tx, workingOrderId);
  const [department] = await tx
    .select({ name: departments.name })
    .from(departments)
    .where(eq(departments.id, context.departmentId));
  if (department === undefined) {
    throw new AppError("department.not_found", { departmentId: context.departmentId });
  }
  const byMenuItem = new Map(offers.offers.map((offer) => [offer.id, offer]));
  const offerOf = (line: LineContextInput) =>
    line.setMenuOffer?.offer ?? byMenuItem.get(line.menuItemId);
  const unitIds = [
    ...new Set(
      lines
        .map((line) => line.unit?.id ?? offerOf(line)?.unit.id)
        .filter((id): id is string => id !== undefined),
    ),
  ];
  const unitRows =
    unitIds.length === 0
      ? []
      : await tx
          .select({ id: units.id, seedKey: units.seedKey })
          .from(units)
          .where(inArray(units.id, unitIds));
  const seedKeyById = new Map(unitRows.map((unit) => [unit.id, unit.seedKey]));
  const versions = new Map(offers.menus.map((menu) => [menu.id, menu.versionId]));
  const versionOf = (menuId: string): string => {
    const versionId = versions.get(menuId);
    if (versionId === undefined)
      throw new Error(`the offers name no live version of menu ${menuId}`);
    return versionId;
  };
  const contextual = lines.filter((line) => line.custom !== true);
  return new Map(
    contextual.map((line) => {
      const offer = offerOf(line);
      if (offer === undefined) {
        throw new AppError("service_zone.offer_not_allowed", {
          zoneId: context.zoneId,
          menuItemId: line.menuItemId,
        });
      }
      const unitId = line.unit?.id ?? offer.unit.id;
      const sold = offer.variants.find((variant) => variant.id === line.variantId) ?? offer;
      return [
        line.workingOrderLineId,
        {
          menuItemId: offer.id,
          menuId: offer.menuId,
          menuVersionId: line.setMenuOffer?.versionId ?? versionOf(offer.menuId),
          menuName: offer.menuName,
          offerDepartmentId: context.departmentId,
          departmentName: department.name,
          offerCategoryName: sold.category ?? "Uncategorised",
          unitId,
          offerUnitName: line.unit?.name ?? offer.unit.name,
          offerUnitPrecision: line.unit?.precision ?? offer.unit.precision,
          soldInEach: isEachUnit({
            id: unitId,
            seedKey: seedKeyById.get(unitId) ?? null,
          }),
          hardwareUnit: line.unit === undefined ? offer.unit.hardwareUnit : line.unit.hardwareUnit,
          latePeriodId: line.late?.periodId ?? null,
          lateStationId: line.late?.stationId ?? null,
          latePeriodName: line.late?.periodName ?? null,
          lateConfirmedBy: line.late?.confirmedBy ?? null,
        },
      ];
    }),
  );
}

/** Copy an order's frozen service policy to a newly-created split/check order. */
export async function copyOrderServiceContext(
  tx: Transaction,
  fromWorkingOrderId: string,
  toWorkingOrderId: string,
): Promise<void> {
  const context = await findOrderServiceContext(tx, fromWorkingOrderId);
  if (context === null) return;
  await tx.update(workingOrders).set(context).where(eq(workingOrders.id, toWorkingOrderId));
}

export async function readZoneClosingStates(
  tx: Transaction,
  zoneIds: readonly string[],
  at: Date,
  prepared?: PreparedServiceDay,
): Promise<Map<string, { closed: boolean; closesAt: string | null }>> {
  if (zoneIds.length === 0) return new Map();
  const days = await zoneClosureDays(tx, zoneIds, at, serviceDayOf(prepared));
  const closed = closedZoneIdsIn(days);
  const { moment, dayContext } = days;
  return new Map(
    zoneIds.map((zoneId) => {
      const closure =
        moment === null || dayContext === null
          ? undefined
          : days.zones
              .get(zoneId)
              ?.ranges.find((range) => rangeSpanInDay(range, dayContext).end > moment.minute);
      return [zoneId, { closed: closed.has(zoneId), closesAt: closure?.startsAt ?? null }];
    }),
  );
}

/** The department's service and the zone's own closure state at `at`, sharing one clock and
 *  one day plan between them. */
async function zoneServiceState(
  tx: Transaction,
  zoneId: string,
  departmentId: string,
  at: Date,
  mode: OrderStart | "collection",
  closedOrders?: ClosedOrderOptions,
  published: readonly { menuId: string }[] = [],
) {
  const prepared = await readServiceDay(tx, at);
  await assertDepartment(tx, departmentId);
  const zone = { zoneId, counter: mode === "counter" };
  const today = await departmentServiceDay(tx, departmentId, at, {
    ...prepared,
    ...(mode === "collection" ? { collection: true } : { zone }),
  });
  const zoneDay = await zoneClosureDays(tx, [zoneId], at, prepared);
  const zoneOpen = !closedZoneIdsIn(zoneDay).has(zoneId);
  const state = {
    service: today.service,
    zoneOpen,
    closedZoneName: zoneOpen ? null : zoneDay.zones.get(zoneId)!.name,
  };
  if (!closedOrders || !published.length || !zoneOpen || today.service.open)
    return { ...state, closedOrder: undefined };
  const run = await closedOrderForDay(tx, at, zone, today, closedOrders.previous);
  const ids = new Set(published.map((menu) => menu.menuId));
  const menuIds = run?.menuIds.filter((id) => ids.has(id));
  const closedOrder =
    run && menuIds?.length
      ? { occurrenceKey: run.occurrenceKey, mainMenuId: run.menuIds[0]!, menuIds }
      : undefined;
  return { ...state, closedOrder };
}
