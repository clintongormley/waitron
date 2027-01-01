import { serviceDayContext } from "./service-day-context.js";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import {
  categories,
  departments,
  floorZones,
  kitchenStations,
  menus,
  products,
  readVenueClock,
  routingCellPeriods,
  routingCells,
  type Transaction,
} from "@waitron/db";
import {
  projectProductItems,
  type ProductItemsChange,
  documentOffers,
  documentSetMenuOffers,
  effectiveProductColumns,
  notCustomItem,
  parentJoin,
  parentProducts,
  productWithId,
  readLiveDocuments,
} from "@waitron/menu";
import { compareNamedLabels, AppError, normaliseUuid, compareStationNames } from "@waitron/shared";
import { resolveZoneContext } from "./operations.js";
import {
  cellKey,
  changeReach,
  chooseMaker,
  chooseUncategorisedMaker,
  chooseExtraMaker,
  closedSendsTo,
  stationStatus,
  targetKey,
  type MakerChoice,
  type RouteTarget,
  type RoutingRules,
  type StationRules,
  type RoutingMoment,
} from "./routing.js";
import { venueLocalMoment } from "./hours-clock.js";
import type {
  CellAddress,
  PeriodLine,
  RoutingCell,
  RoutingModel,
  RoutingMove,
  ProductItemsRoutingPreview,
} from "./routing-types.js";
import { periodProductIds, readPeriods, readRoutingPeriods } from "./routing-periods.js";
import { resolveDepartmentService } from "./menu-timetable.js";
import "./errors.js";
import type {
  ExtraMakerOutcome,
  MakerOutcome,
  MakerResolver,
  StationTodayState,
} from "@waitron/module";
export type { RoutingModel, RoutingMove } from "./routing-types.js";

const storedTarget = (target: RouteTarget) => ({
  stationId: target.kind === "station" ? target.stationId : null,
  noPreparation: target.kind === "no_preparation",
});
const readTarget = (row: { stationId: string | null }): RouteTarget =>
  row.stationId === null
    ? { kind: "no_preparation" }
    : { kind: "station", stationId: row.stationId };
const readCell = (row: typeof routingCells.$inferSelect): RoutingCell => ({
  row:
    row.productId !== null
      ? { kind: "product", productId: row.productId }
      : row.categoryId !== null
        ? { kind: "category", categoryId: row.categoryId }
        : row.noCategory
          ? { kind: "no_category" }
          : { kind: "all" },
  zoneId: row.zoneId,
  target: readTarget(row),
});

/** Active zones in the grid's column order. */
function activeZones(tx: Transaction) {
  return tx
    .select({ id: floorZones.id, name: floorZones.name })
    .from(floorZones)
    .where(eq(floorZones.active, true))
    .then((rows) => rows.sort(compareNamedLabels));
}

/** Refuses an address or target no ordinary write may store; returns the canonical spelling. */
async function validateRoutingCell(
  tx: Transaction,
  address: CellAddress,
  target: RouteTarget | null,
  periods?: readonly PeriodLine[],
) {
  const { row } = address;
  if (row.kind === "all" && address.zoneId === null)
    throw new AppError("management.request_invalid", { field: "address" });
  const zoneId = address.zoneId === null ? null : normaliseUuid(address.zoneId, "ZoneId");
  let departmentId: string | null = null;
  if (zoneId !== null) {
    const [zone] = await tx
      .select({ departmentId: floorZones.departmentId })
      .from(floorZones)
      .innerJoin(departments, eq(departments.id, floorZones.departmentId))
      .where(
        and(eq(floorZones.id, zoneId), eq(departments.active, true), eq(floorZones.active, true)),
      );
    if (zone === undefined) throw new AppError("service_zone.not_found", { zoneId });
    departmentId = zone.departmentId;
  }
  let canonicalRow = row;
  if (row.kind === "category") {
    const categoryId = normaliseUuid(row.categoryId, "CategoryId");
    const [category] = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.id, categoryId));
    if (category === undefined)
      throw new AppError("route.subject_not_found", { subject: "category", id: categoryId });
    canonicalRow = { kind: "category", categoryId };
  } else if (row.kind === "product") {
    const productId = normaliseUuid(row.productId, "ProductId");
    const [product] = await tx
      .select({ id: products.id })
      .from(products)
      .where(productWithId(productId, "top-level"));
    if (product === undefined)
      throw new AppError("route.subject_not_found", { subject: "product", id: productId });
    canonicalRow = { kind: "product", productId };
  }
  const cell = { address: { row: canonicalRow, zoneId }, departmentId };
  const base = target === null ? null : canonicalTarget(target);
  const lines = periods?.map(({ periodId, target }) => ({
    periodId,
    target: canonicalTarget(target),
  }));
  await requireActiveStations(tx, [base, ...(lines ?? []).map((line) => line.target)]);
  return {
    ...cell,
    target: base,
    lines: lines === undefined ? undefined : await validatePeriodLines(tx, cell, lines),
  };
}

function canonicalTarget(target: RouteTarget): RouteTarget {
  return target.kind === "station"
    ? { kind: "station", stationId: normaliseUuid(target.stationId, "StationId") }
    : target;
}

async function requireActiveStations(tx: Transaction, targets: (RouteTarget | null)[]) {
  const stationIds = targets.flatMap((target) =>
    target?.kind === "station" ? [target.stationId] : [],
  );
  if (stationIds.length > 0) {
    const active = new Set(
      (
        await tx
          .select({ id: kitchenStations.id })
          .from(kitchenStations)
          .where(and(inArray(kitchenStations.id, stationIds), eq(kitchenStations.active, true)))
      ).map((row) => row.id),
    );
    const inactive = stationIds.find((stationId) => !active.has(stationId));
    if (inactive !== undefined)
      throw new AppError("route.station_inactive", { stationId: inactive });
  }
}

type StoredLine = PeriodLine & { departmentId: string };

/** The cell's stored period lines, by period id. */
async function storedLines(
  tx: Transaction,
  address: CellAddress,
): Promise<Map<string, RouteTarget>> {
  const rows = await tx
    .select({ periodId: routingCellPeriods.periodId, stationId: routingCellPeriods.stationId })
    .from(routingCellPeriods)
    .innerJoin(routingCells, eq(routingCells.id, routingCellPeriods.cellId))
    .where(cellAt(address));
  return new Map(rows.map((row) => [row.periodId, readTarget(row)]));
}

/**
 * The menu check passes over a line the cell
 * already stores with the same target: a later menu change does not invalidate a saved line.
 */
async function validatePeriodLines(
  tx: Transaction,
  cell: { address: CellAddress; departmentId: string | null },
  lines: readonly PeriodLine[],
): Promise<StoredLine[]> {
  const invalid = (periodId: string, reason: "other_department" | "repeated" | "not_offered") =>
    new AppError("route.period_invalid", { periodId, reason });
  const seen = new Set<string>();
  const canonical = lines.map((line) => {
    const periodId = normaliseUuid(line.periodId, "PeriodId");
    if (seen.has(periodId)) throw invalid(periodId, "repeated");
    seen.add(periodId);
    return { periodId, target: line.target };
  });
  const periods = new Map((await readPeriods(tx, [...seen])).map((row) => [row.id, row]));
  const valid: StoredLine[] = [];
  for (const line of canonical) {
    const period = periods.get(line.periodId);
    if (period === undefined)
      throw new AppError("route.subject_not_found", { subject: "period", id: line.periodId });
    if (cell.departmentId !== null && period.departmentId !== cell.departmentId)
      throw invalid(line.periodId, "other_department");
    valid.push({
      periodId: line.periodId,
      departmentId: period.departmentId,
      target: line.target,
    });
  }
  const stored = await storedLines(tx, cell.address);
  const unchecked = valid.filter(
    (line) => targetKey(stored.get(line.periodId) ?? null) !== targetKey(line.target),
  );
  if (unchecked.length === 0) return valid;
  const rowProducts = await readRowProductIds(tx, cell.address);
  const offered = await periodProductIds(
    tx,
    unchecked.map((line) => periods.get(line.periodId)!),
  );
  for (const line of unchecked)
    if (!offered.get(line.periodId)!.some((productId) => rowProducts.has(productId)))
      throw invalid(line.periodId, "not_offered");
  return valid;
}

async function readRowProductIds(tx: Transaction, address: CellAddress): Promise<Set<string>> {
  const { row } = address;
  const folders =
    row.kind === "category"
      ? await tx.select({ id: categories.id, parentId: categories.parentId }).from(categories)
      : [];
  return rowProductIds(
    new Map(folders.map((folder) => [folder.id, folder.parentId])),
    address,
    await activeProducts(tx, row.kind === "product" ? row.productId : undefined),
  );
}

/** Of `active`, the products a row covers, variants by their parent's id. */
function rowProductIds(
  parentOf: ReadonlyMap<string, string | null>,
  address: CellAddress,
  active: readonly { id: string; routedId: string; categoryId: string | null }[],
): Set<string> {
  const reach = changeReach(parentOf, address);
  const covered = new Set<string>();
  for (const product of active) {
    const facts = rowFacts(product);
    if (reach.covers(facts)) covered.add(facts.routedProductId);
  }
  return covered;
}

/**
 * Every active product, or only `routedId`'s own row and its variants'; never a hidden one behind a
 * custom item.
 */
function activeProducts(tx: Transaction, routedId?: string) {
  return tx
    .select({
      id: products.id,
      name: products.name,
      routedId: sql<string>`coalesce(${products.parentId}, ${products.id})`,
      categoryId: effectiveProductColumns.categoryId,
    })
    .from(products)
    .leftJoin(parentProducts, parentJoin)
    .where(
      and(
        eq(products.active, true),
        notCustomItem,
        routedId === undefined
          ? undefined
          : or(eq(products.id, routedId), eq(products.parentId, routedId)),
      ),
    );
}

function cellAt({ row, zoneId }: CellAddress) {
  return and(
    row.kind === "category"
      ? eq(routingCells.categoryId, row.categoryId)
      : isNull(routingCells.categoryId),
    row.kind === "product"
      ? eq(routingCells.productId, row.productId)
      : isNull(routingCells.productId),
    eq(routingCells.noCategory, row.kind === "no_category"),
    zoneId === null ? isNull(routingCells.zoneId) : eq(routingCells.zoneId, zoneId),
  );
}

/** `periods` replaces the cell's period lines; omitted, the stored lines stay. */
export async function setRoutingCell(
  tx: Transaction,
  address: CellAddress,
  target: RouteTarget,
  periods?: readonly PeriodLine[],
): Promise<void> {
  const valid = await validateRoutingCell(tx, address, target, periods);
  const lines = valid.lines?.filter(
    (line) => line.target.kind !== "station" || targetKey(line.target) !== targetKey(valid.target!),
  );
  const stored = storedTarget(valid.target!);
  const [updated] = await tx
    .update(routingCells)
    .set(stored)
    .where(cellAt(valid.address))
    .returning({ id: routingCells.id });
  const { row, zoneId } = valid.address;
  const cellId =
    updated?.id ??
    (
      await tx
        .insert(routingCells)
        .values({
          categoryId: row.kind === "category" ? row.categoryId : null,
          productId: row.kind === "product" ? row.productId : null,
          noCategory: row.kind === "no_category",
          zoneId,
          ...stored,
        })
        .returning({ id: routingCells.id })
    )[0]!.id;
  if (lines === undefined) return;
  // Nothing outside the table points at a line, so the set is replaced whole.
  await tx.delete(routingCellPeriods).where(eq(routingCellPeriods.cellId, cellId));
  if (lines.length > 0)
    await tx.insert(routingCellPeriods).values(
      lines.map((line) => ({
        cellId,
        periodId: line.periodId,
        ...storedTarget(line.target),
      })),
    );
}

export async function clearRoutingCell(tx: Transaction, address: CellAddress): Promise<void> {
  const valid = await validateRoutingCell(tx, address, null);
  await tx.delete(routingCells).where(cellAt(valid.address));
}

type VenueClock = Awaited<ReturnType<typeof readVenueClock>>;

/** The venue's clock, read once, and its wall-clock moment at `at`, or null when unreadable. */
async function clockAt(tx: Transaction, at: Date) {
  const clock: VenueClock = await readVenueClock(tx);
  return { clock, moment: venueLocalMoment(at, clock) };
}

async function readStationsToday(tx: Transaction, businessDay: string | null) {
  const stations = await tx
    .select({
      id: kitchenStations.id,
      name: kitchenStations.name,
      active: kitchenStations.active,
      isDefault: kitchenStations.isDefault,
      colour: kitchenStations.colour,
      closedOnDay: kitchenStations.closedOnDay,
      closedSendsToStationId: kitchenStations.closedSendsToStationId,
    })
    .from(kitchenStations)
    .orderBy(asc(kitchenStations.name), asc(kitchenStations.id));
  stations.sort((a, b) => compareStationNames(a.name, b.name) || a.id.localeCompare(b.id));
  const timing = new Map(
    stations.map((station) => [
      station.id,
      {
        today:
          businessDay !== null && station.closedOnDay === businessDay ? ("closed" as const) : null,
        todaySendsTo:
          businessDay !== null && station.closedOnDay === businessDay
            ? station.closedSendsToStationId
            : null,
      },
    ]),
  );
  return {
    stations,
    stationRules: {
      activeStationIds: new Set(stations.filter((row) => row.active).map((row) => row.id)),
      defaultStationId: stations.find((row) => row.active && row.isDefault)?.id ?? null,
      timing,
    },
  };
}

async function snapshot(tx: Transaction, businessDay: string | null = null) {
  const cellRows = await tx.select().from(routingCells).orderBy(asc(routingCells.id));
  const periodRows = await tx
    .select({
      id: routingCellPeriods.id,
      cellId: routingCellPeriods.cellId,
      periodId: routingCellPeriods.periodId,
      stationId: routingCellPeriods.stationId,
    })
    .from(routingCellPeriods);
  const folders = await tx
    .select({ id: categories.id, name: categories.name, parentId: categories.parentId })
    .from(categories)

    .orderBy(asc(categories.name), asc(categories.id));
  const { stations, stationRules } = await readStationsToday(tx, businessDay);
  const cells = cellRows.map(readCell);
  const keyOfCell = new Map(cellRows.map((row, index) => [row.id, cellKey(cells[index]!)]));
  const cellPeriods = new Map<string, Map<string, RouteTarget>>();
  for (const row of periodRows) {
    const key = keyOfCell.get(row.cellId)!;
    const lines = cellPeriods.get(key) ?? new Map<string, RouteTarget>();
    lines.set(row.periodId, readTarget(row));
    cellPeriods.set(key, lines);
  }
  const rules: RoutingRules = {
    cells: Object.freeze(cells),
    parentOf: new Map(folders.map((row) => [row.id, row.parentId])),
    ...stationRules,
    cellPeriods,
  };
  return { rules, folders, stations };
}

export async function loadRoutingRules(
  tx: Transaction,
  businessDay: string | null,
): Promise<RoutingRules> {
  return (await snapshot(tx, businessDay)).rules;
}

export async function previewProductItemsRouting(
  tx: Transaction,
  change: ProductItemsChange,
): Promise<ProductItemsRoutingPreview> {
  const projected = await projectProductItems(tx, change);
  const { rules, stations } = await snapshot(tx);
  const after: RoutingRules = {
    ...rules,
    parentOf: new Map(projected.categories.map(({ id, parentId }) => [id, parentId])),
  };
  return usualRoutingMoves(tx, rules, after, stations, projected.categoryOf);
}

async function usualRoutingMoves(
  tx: Transaction,
  before: RoutingRules,
  after: RoutingRules,
  stations: readonly { id: string; name: string }[],
  categoryOf?: ReadonlyMap<string, string | null>,
): Promise<ProductItemsRoutingPreview> {
  const zones = await activeZones(tx);
  const zoneList = zones.length ? zones : [{ id: null, name: null }];
  const moves: RoutingMove[] = [];
  for (const product of await activeProducts(tx)) {
    if (product.id !== product.routedId) continue;
    const facts = rowFacts(product);
    const next = categoryOf ? { ...facts, categoryId: categoryOf.get(product.id) ?? null } : facts;
    for (const zone of zoneList) {
      const { route: from } = chooseMaker(before, facts, zone.id, null);
      const { route: to, noReplacement } = chooseMaker(after, next, zone.id, null);
      if (sameRoute(from, to)) continue;
      moves.push({
        productId: product.id,
        productName: product.name,
        zoneId: zone.id,
        zoneName: zone.name,
        from,
        to,
        toNoReplacement: noReplacement,
      });
    }
  }
  return {
    moves,
    zoneCount: zones.length,
    stations: stations.map(({ id, name }) => ({ id, name })),
  };
}

export async function readStationDeleteRouting(tx: Transaction, stationId: string) {
  const { rules, stations } = await snapshot(tx);
  const after: RoutingRules = {
    ...rules,
    activeStationIds: new Set([...rules.activeStationIds].filter((id) => id !== stationId)),
    cells: rules.cells.filter(
      ({ target }) => target.kind !== "station" || target.stationId !== stationId,
    ),
  };
  return usualRoutingMoves(tx, rules, after, stations);
}

async function zoneDepartments(tx: Transaction): Promise<Map<string, string>> {
  const rows = await tx
    .select({ zoneId: floorZones.id, departmentId: floorZones.departmentId })
    .from(floorZones)
    .where(eq(floorZones.active, true));
  return new Map(rows.map((row) => [row.zoneId, row.departmentId]));
}

const rowFacts = (product: { id: string; routedId: string; categoryId: string | null }) => ({
  productId: storedUuid(product.id),
  routedProductId: storedUuid(product.routedId),
  categoryId: product.categoryId,
});

const sameRoute = (a: RouteTarget | null, b: RouteTarget | null) => targetKey(a) === targetKey(b);

/** Canonical database spelling, also used to group caller spellings of one product. */
function storedUuid(id: string): string {
  return normaliseUuid(id, "ProductId");
}

/**
 * `runningPeriod` answers a department's running period at `at`; it is asked at most once per
 * department, the first time a dish in one of its zones is routed, and never when no cell has
 * period lines.
 */
export async function routingAt(
  tx: Transaction,
  at: Date,
  { runningPeriod }: { runningPeriod?: (departmentId: string) => Promise<string | null> } = {},
): Promise<MakerResolver> {
  const { clock, moment } = await clockAt(tx, at);
  const services = new Map<string, ReturnType<typeof resolveDepartmentService>>();
  const serviceFor = (departmentId: string) => {
    let service = services.get(departmentId);
    if (!service) {
      service = resolveDepartmentService(tx, departmentId, at, { clock, zone: "all" });
      services.set(departmentId, service);
    }
    return service;
  };
  const snapshotted = await snapshot(tx, moment?.businessDay ?? null);
  const { stations } = snapshotted;
  const zoneDepartment = new Map<string, string>();
  const periods = new Map<string, string | null>();
  const rules: RoutingRules = { ...snapshotted.rules, zoneDepartment };
  const routedMoment: RoutingMoment | null = moment === null ? null : { ...moment, periods };
  const anyPeriodLines = (rules.cellPeriods?.size ?? 0) > 0;
  let agreementDepartments: ReadonlyMap<string, string> | undefined;
  const enterZone = async (zoneId: string | null, hasAgreement: boolean) => {
    if (zoneId === null) return;
    const { departmentId } = await resolveZoneContext(tx, zoneId);
    zoneDepartment.set(zoneId, departmentId);
    if (routedMoment === null || !anyPeriodLines) return;
    if (!periods.has(departmentId))
      periods.set(
        departmentId,
        runningPeriod
          ? await runningPeriod(departmentId)
          : (await serviceFor(departmentId)).periodId,
      );
    if (hasAgreement && agreementDepartments === undefined)
      agreementDepartments = new Map(
        (await readPeriods(tx)).map(({ id, departmentId }) => [id, departmentId]),
      );
  };
  const momentFor = (zoneId: string | null, periodId: Parameters<MakerResolver["makers"]>[2]) => {
    if (routedMoment === null || zoneId === null || periodId == null) return routedMoment;
    const departmentId = zoneDepartment.get(zoneId);
    if (typeof periodId === "object")
      return periodId.otherTimeIn === departmentId
        ? { ...routedMoment, periods: new Map() }
        : routedMoment;
    if (departmentId === undefined || agreementDepartments?.get(periodId) !== departmentId)
      return routedMoment;
    return { ...routedMoment, periods: new Map([[departmentId, periodId]]) };
  };
  let stationNames: ReadonlyMap<string, StationTodayState> | undefined;
  let activeDepartments: Set<string> | undefined;
  const productFacts = async (productIds: readonly string[]) => {
    const spellingByUuid = new Map<string, string>();
    for (const id of productIds) {
      const uuid = storedUuid(id);
      if (!spellingByUuid.has(uuid)) spellingByUuid.set(uuid, id);
    }
    const rows = await tx
      .select({
        id: products.id,
        routedId: sql<string>`coalesce(${products.parentId}, ${products.id})`,
        categoryId: effectiveProductColumns.categoryId,
      })
      .from(products)
      .leftJoin(parentProducts, parentJoin)
      .where(inArray(products.id, [...spellingByUuid.keys()]));
    const byId = new Map(rows.map((row) => [storedUuid(row.id), row]));
    const facts = new Map<
      string,
      { productId: string; routedProductId: string; categoryId: string | null }
    >();
    for (const [uuid, id] of spellingByUuid) {
      const product = byId.get(uuid);
      if (product === undefined)
        throw new AppError("route.subject_not_found", { subject: "product", id });
      facts.set(uuid, {
        productId: uuid,
        routedProductId: storedUuid(product.routedId),
        categoryId: product.categoryId,
      });
    }
    return { spellingByUuid, facts };
  };
  return {
    at,
    serviceFor,
    async lastOrdersFor(departmentId) {
      if (moment === null) return undefined;
      activeDepartments ??= new Set(
        (
          await tx
            .select({ id: departments.id })
            .from(departments)
            .where(eq(departments.active, true))
        ).map(({ id }) => id),
      );
      if (!activeDepartments.has(departmentId)) return undefined;
      return (await serviceFor(departmentId)).lastOrders;
    },
    async productsSoldIn(menuIds) {
      const sold = new Set<string>();
      const active =
        menuIds.length === 0
          ? []
          : (
              await tx
                .select({ id: menus.id })
                .from(menus)
                .where(and(inArray(menus.id, [...menuIds]), eq(menus.active, true)))
            ).map(({ id }) => id);
      for (const { document } of (await readLiveDocuments(tx, active)).values()) {
        const offers = [
          ...documentOffers(document).filter(({ ordering }) => ordering !== "not_sold_separately"),
          ...documentSetMenuOffers(document),
        ];
        for (const offer of offers) {
          sold.add(offer.productId);
          for (const { id } of offer.variants) sold.add(id);
        }
      }
      return sold;
    },
    async stations() {
      return (stationNames ??= stationMap(stations, rules, moment));
    },
    async makers(zoneId, productIds, periodId) {
      const outcomes = new Map<string, MakerOutcome>();
      if (productIds.length === 0) return outcomes;
      await enterZone(zoneId, typeof periodId === "string");
      const { spellingByUuid, facts } = await productFacts(productIds);
      const selectedMoment = momentFor(zoneId, periodId);
      for (const [uuid, id] of spellingByUuid)
        outcomes.set(id, outcomeOf(chooseMaker(rules, facts.get(uuid)!, zoneId, selectedMoment)));
      return outcomes;
    },
    async uncategorisedMaker(zoneId) {
      await enterZone(zoneId, false);
      return outcomeOf(chooseUncategorisedMaker(rules, zoneId, momentFor(zoneId, null)));
    },
    async extraMakers(zoneId, extras) {
      const outcomes = new Map<string, ExtraMakerOutcome>();
      if (extras.length === 0) return outcomes;
      await enterZone(
        zoneId,
        extras.some((extra) => extra.periodId != null),
      );
      const { facts } = await productFacts(extras.map((extra) => extra.productId));
      for (const extra of extras) {
        const choice = chooseExtraMaker(
          rules,
          facts.get(storedUuid(extra.productId))!,
          zoneId,
          momentFor(zoneId, extra.periodId),
          extra.dishStationId,
        );
        outcomes.set(extra.key, choice.outcome);
      }
      return outcomes;
    },
  };
}

function outcomeOf(choice: MakerChoice): MakerOutcome {
  return choice.route !== null
    ? { kind: "made", route: choice.route }
    : choice.noReplacement
      ? { kind: "no_replacement", stationId: choice.fallbacks[0]!.stationId }
      : { kind: "no_station" };
}

export async function resolveMakers(
  tx: Transaction,
  zoneId: string | null,
  productIds: readonly string[],
  at: Date,
): Promise<ReadonlyMap<string, MakerOutcome>> {
  if (productIds.length === 0) return new Map();
  return (await routingAt(tx, at)).makers(zoneId, productIds);
}

export async function resolveExtraMakers(
  tx: Transaction,
  zoneId: string | null,
  extras: readonly { key: string; productId: string; dishStationId: string | null }[],
  at: Date,
): Promise<ReadonlyMap<string, ExtraMakerOutcome>> {
  if (extras.length === 0) return new Map();
  return (await routingAt(tx, at)).extraMakers(zoneId, extras);
}

function stationTodayState(
  rules: StationRules,
  stationId: string,
  moment: RoutingMoment | null,
): Pick<StationTodayState, "open" | "sendsTo" | "why"> {
  const status = stationStatus(rules, stationId, moment);
  return {
    open: status.open,
    sendsTo: status.open ? null : closedSendsTo(rules, stationId, moment),
    why: status.why,
  };
}

function stationMap(
  stations: Awaited<ReturnType<typeof readStationsToday>>["stations"],
  rules: StationRules,
  moment: RoutingMoment | null,
) {
  return new Map(
    stations.map(({ id, name, isDefault, active }) => [
      id,
      { name, isDefault, active, ...stationTodayState(rules, id, moment) },
    ]),
  );
}

export async function stationStates(
  tx: Transaction,
  at: Date,
  { includeDeleted = false }: { includeDeleted?: boolean } = {},
): Promise<ReadonlyMap<string, StationTodayState>> {
  const { moment } = await clockAt(tx, at);
  const { stations, stationRules } = await readStationsToday(tx, moment?.businessDay ?? null);
  return stationMap(
    includeDeleted ? stations : stations.filter((row) => row.active),
    stationRules,
    moment,
  );
}

export async function routingModel(tx: Transaction, at: Date): Promise<RoutingModel> {
  const { clock, moment } = await clockAt(tx, at);
  const { rules, folders, stations } = await snapshot(tx, moment?.businessDay ?? null);
  const context = moment === null ? null : serviceDayContext(clock, moment.businessDay);
  const cutover = context?.dayCutover ?? clock.dayCutover;
  const zoneDepartment = await zoneDepartments(tx);
  const zones = (await activeZones(tx)).map((zone) => ({
    ...zone,
    departmentId: zoneDepartment.get(zone.id) ?? null,
  }));
  const gridProducts = await tx
    .select({ id: products.id, name: products.name, categoryId: products.categoryId })
    .from(products)
    .where(and(eq(products.active, true), isNull(products.parentId), notCustomItem))
    .orderBy(asc(products.name), asc(products.id));
  const shown = new Set(gridProducts.map((product) => product.id));
  const periods = await readRoutingPeriods(tx, cutover);
  const periodOrder = new Map(periods.map((period, index) => [period.id, index]));
  const periodProducts = new Map(periods.map((period) => [period.id, period.productIds]));
  const active = (rules.cellPeriods?.size ?? 0) > 0 ? await activeProducts(tx) : [];
  const productsOfRow = new Map<string, Set<string>>();
  const rowProducts = (cell: CellAddress) => {
    const key = cellKey({ row: cell.row, zoneId: null });
    let found = productsOfRow.get(key);
    if (found === undefined)
      productsOfRow.set(key, (found = rowProductIds(rules.parentOf, cell, active)));
    return found;
  };
  return {
    zones,
    categories: folders,
    products: gridProducts,
    cells: rules.cells
      .filter((cell) => cell.row.kind !== "product" || shown.has(cell.row.productId))
      .map((cell) => {
        const lines = rules.cellPeriods?.get(cellKey(cell));
        if (lines === undefined) return cell;
        const covered = rowProducts(cell);
        return {
          ...cell,
          periods: [...lines]
            .map(([periodId, target]) =>
              (periodProducts.get(periodId) ?? []).some((productId) => covered.has(productId))
                ? { periodId, target }
                : { periodId, target, notOffered: true as const },
            )
            .sort(
              (a, b) =>
                (periodOrder.get(a.periodId) ?? periods.length) -
                (periodOrder.get(b.periodId) ?? periods.length),
            ),
        };
      }),
    periods,
    defaultStationId: rules.defaultStationId,
    stations: stations
      .filter((station) => station.active)
      .map(({ id, name, active, colour }) => ({ id, name, active, colour })),
    stationTimes: stations
      .filter((station) => station.active)
      .map(({ id }) => ({
        stationId: id,
        status: stationStatus(rules, id, moment),
        today: rules.timing.get(id)?.today ?? null,
        closedSendsTo: closedSendsTo(rules, id, moment),
      })),
    todayEnds:
      moment === null || context === null
        ? null
        : (() => {
            const end = venueLocalMoment(new Date(context.endAt), clock)!;
            return { timeOfDay: end.timeOfDay, tomorrow: end.civilDate > moment.civilDate };
          })(),
    clockReadable: moment !== null,
  };
}
