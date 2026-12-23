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
  readOfferedExtraItemIds,
  staffPresentationName,
} from "@waitron/menu";
import { AppError, normaliseUuid, compareStationNames } from "@waitron/shared";
import { liveDocumentsByZone, resolveZoneContext } from "./operations.js";
import {
  cellKey,
  changeReach,
  chooseMaker,
  chooseUncategorisedMaker,
  chooseExtraMaker,
  chooseExtraMakerBeside,
  closedSendsTo,
  selectRoutingCell,
  stationStatus,
  targetKey,
  type ChangeReach,
  type MakerChoice,
  type ProductFacts,
  type RouteTarget,
  type RoutingRules,
  type RoutingMoment,
} from "./routing.js";
import { venueLocalMoment, type VenueLocalMoment } from "./hours-clock.js";
import type {
  CellAddress,
  PeriodLine,
  RoutingCell,
  RoutingChange,
  RoutingModel,
  RoutingMove,
  ProductItemsRoutingPreview,
} from "./routing-types.js";
import {
  inPeriodOrder,
  periodProductIds,
  readPeriods,
  readRoutingPeriods,
} from "./routing-periods.js";
import { resolveDepartmentService } from "./menu-timetable.js";
import { groupStationDeleteRoutes } from "./station-delete-routing.js";
import "./errors.js";
import type {
  ExtraMakerOutcome,
  LastOrderService,
  MakerOutcome,
  MakerResolver,
  StationTodayState,
} from "@waitron/module";
export type { RoutingChange, RoutingModel, RoutingMove } from "./routing-types.js";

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
    .orderBy(asc(floorZones.displayOrder), asc(floorZones.name), asc(floorZones.id));
}

/** Refuses an address or target no ordinary write may store; returns the canonical spelling. */
async function validateRoutingCell(
  tx: Transaction,
  address: CellAddress,
  target: RouteTarget | null,
): Promise<{ address: CellAddress; target: RouteTarget | null; departmentId: string | null }> {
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
  return {
    address: { row: canonicalRow, zoneId },
    target: target === null ? null : await activeTarget(tx, target),
    departmentId,
  };
}

async function activeTarget(tx: Transaction, target: RouteTarget): Promise<RouteTarget> {
  return target.kind === "station" ? activeStationTarget(tx, target.stationId) : target;
}

async function activeStationTarget(tx: Transaction, id: string) {
  const stationId = normaliseUuid(id, "StationId");
  const [station] = await tx
    .select({ id: kitchenStations.id })
    .from(kitchenStations)
    .where(and(eq(kitchenStations.id, stationId), eq(kitchenStations.active, true)));
  if (station === undefined) throw new AppError("route.station_inactive", { stationId });
  return { kind: "station" as const, stationId };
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
 * Refuses a line no cell at this address may store. The menu check passes over a line the cell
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
      target:
        line.target.kind === "station"
          ? { kind: "station", stationId: normaliseUuid(line.target.stationId, "StationId") }
          : line.target,
    });
  }
  const stationIds = valid.flatMap(({ target }) =>
    target.kind === "station" ? [target.stationId] : [],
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
      parentName: parentProducts.name,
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
  const valid = await validateRoutingCell(tx, address, target);
  const lines =
    periods === undefined
      ? undefined
      : (await validatePeriodLines(tx, valid, periods)).filter(
          (line) =>
            line.target.kind !== "station" || targetKey(line.target) !== targetKey(valid.target!),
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

interface SnapshotScope {
  businessDay: string | null;
}

const UNTIMED: SnapshotScope = { businessDay: null };

function scopeAt(moment: VenueLocalMoment | null): SnapshotScope {
  return { businessDay: moment?.businessDay ?? null };
}

async function snapshot(tx: Transaction, scope: SnapshotScope = UNTIMED) {
  const businessDay = scope.businessDay;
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
    activeStationIds: new Set(stations.filter((row) => row.active).map((row) => row.id)),
    defaultStationId: stations.find((row) => row.active && row.isDefault)?.id ?? null,
    timing,
    cellPeriods,
  };
  return { rules, folders, stations, keyOfCell, periodRows };
}

export async function loadRoutingRules(
  tx: Transaction,
  businessDay: string | null,
): Promise<RoutingRules> {
  return (await snapshot(tx, { businessDay })).rules;
}

export async function previewRoutingChange(
  tx: Transaction,
  change: RoutingChange,
): Promise<RoutingMove[]> {
  const { rules } = await snapshot(tx);
  if (change.kind === "default") {
    const { stationId } = await activeStationTarget(tx, change.target.stationId);
    return compareRoutingChange(
      tx,
      rules,
      { ...rules, defaultStationId: stationId },
      await activeProducts(tx),
      changeReach(rules.parentOf, change.address),
    );
  }
  const valid = await validateRoutingCell(tx, change.address, change.target);
  const { address, target } = valid;
  const lines =
    change.periods === undefined ? undefined : await validatePeriodLines(tx, valid, change.periods);
  const key = cellKey(address);
  const cells = rules.cells.filter((cell) => cellKey(cell) !== key);
  if (target !== null) cells.push({ ...address, target });
  const cellPeriods = new Map(rules.cellPeriods);
  if (target === null || lines?.length === 0) cellPeriods.delete(key);
  else if (lines !== undefined)
    cellPeriods.set(key, new Map(lines.map((line) => [line.periodId, line.target])));
  const after: RoutingRules = { ...rules, cells: Object.freeze(cells), cellPeriods };
  return compareRoutingChange(
    tx,
    rules,
    after,
    await activeProducts(tx),
    changeReach(rules.parentOf, address),
  );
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
  const moves = await compareRoutingChange(
    tx,
    rules,
    after,
    await activeProducts(tx),
    { reachesZone: () => true, covers: () => true },
    (row) => ({ ...rowFacts(row), categoryId: projected.categoryOf.get(row.routedId) ?? null }),
  );
  const periods = await readPeriods(tx, [
    ...new Set(moves.flatMap((move) => move.periodIds ?? [])),
  ]);
  return {
    moves,
    stations: stations.map(({ id, name }) => ({ id, name })),
    periods: periods.map(({ id, name, departmentName }) => ({ id, name, departmentName })),
  };
}

export async function previewStationRoutingRemoval(
  tx: Transaction,
  stationId: string,
  cellIds: ReadonlySet<string>,
  periodIds: ReadonlySet<string>,
) {
  const { rules, folders, stations, keyOfCell, periodRows } = await snapshot(tx);
  const removedCells = new Set([...cellIds].map((id) => keyOfCell.get(id)));
  const cellPeriods = new Map<string, Map<string, RouteTarget>>();
  for (const row of periodRows) {
    if (periodIds.has(row.id)) continue;
    const key = keyOfCell.get(row.cellId)!;
    const lines = cellPeriods.get(key) ?? new Map();
    lines.set(row.periodId, readTarget(row));
    cellPeriods.set(key, lines);
  }
  const after: RoutingRules = {
    ...rules,
    activeStationIds: new Set([...rules.activeStationIds].filter((id) => id !== stationId)),
    cells: Object.freeze(rules.cells.filter((cell) => !removedCells.has(cellKey(cell)))),
    cellPeriods,
  };
  const products = await activeProducts(tx);
  const moves = await compareRoutingChange(tx, rules, after, products, {
    reachesZone: () => true,
    covers: () => true,
  });
  const periods = await readPeriods(tx, [
    ...new Set(moves.flatMap((move) => move.periodIds ?? [])),
  ]);
  const zoneRows = await activeZones(tx);
  const byId = new Map(products.map((product) => [product.id, product]));
  const byPeriod = new Map(periods.map((period) => [period.id, during(after, period.id)]));
  return groupStationDeleteRoutes({
    stationId,
    moves,
    products,
    folders,
    stations,
    periods,
    zones: zoneRows,
    source: (move, periodId) => {
      const state = byPeriod.get(periodId ?? "") ?? after;
      const dish = chooseMaker(
        state,
        rowFacts(byId.get(move.dish?.productId ?? move.productId)!),
        move.zoneId,
        null,
      );
      const extra =
        move.dish &&
        chooseExtraMakerBeside(state, dish, rowFacts(byId.get(move.productId)!), move.zoneId, null);
      const choice = extra?.outcome.kind === "made" ? extra : dish;
      const disabled = choice.fallbacks[0]?.stationId;
      return disabled === undefined ? choice.decidedBy : { kind: "disabled", stationId: disabled };
    },
  });
}

async function compareRoutingChange(
  tx: Transaction,
  rules: RoutingRules,
  after: RoutingRules,
  productsToCheck: readonly PreviewProduct[],
  reach: ChangeReach,
  afterFacts: (row: PreviewProduct) => ProductFacts = rowFacts,
): Promise<RoutingMove[]> {
  const zones = await activeZones(tx);
  const zoneList = (zones.length ? zones : [{ id: null, name: null }]).filter((zone) =>
    reach.reachesZone(zone.id),
  );
  const offers = await readExtraOffers(tx, productsToCheck, zoneList);
  const compare = (
    before: RoutingRules,
    after: RoutingRules,
    inZones: readonly { id: string | null; name: string | null }[],
  ): Omit<RoutingMove, "periodIds">[] => {
    const moves: Omit<RoutingMove, "periodIds">[] = [];
    const dishChoices = new Map<string, { before: MakerChoice; after: MakerChoice }>();
    for (const product of productsToCheck) {
      const facts = rowFacts(product);
      if (!reach.covers(facts)) continue;
      for (const zone of inZones) {
        const previous = chooseMaker(before, facts, zone.id, null);
        const from = previous.route;
        const next = chooseMaker(after, afterFacts(product), zone.id, null);
        const to = next.route;
        dishChoices.set(choiceKey(product.id, zone.id), { before: previous, after: next });
        if (!sameRoute(from, to) || previous.noReplacement !== next.noReplacement)
          moves.push({
            productId: product.id,
            productName: product.name,
            zoneId: zone.id,
            zoneName: zone.name,
            from,
            to,
            toNoReplacement: next.noReplacement,
            ...(product.parentName === null
              ? {}
              : { variantOf: { productId: product.routedId, productName: product.parentName } }),
          });
      }
    }
    moves.push(
      ...extraMoves(
        { before, after },
        productsToCheck,
        offers,
        inZones,
        reach,
        dishChoices,
        afterFacts,
      ),
    );
    return moves;
  };
  const moves: RoutingMove[] = compare(rules, after, zoneList).map((move) => ({
    ...move,
    periodIds: null,
  }));
  const timedPeriods = await periodsDeciding(
    tx,
    [rules, after],
    {
      productsToCheck,
      offers,
      zoneList,
      reach,
    },
    afterFacts,
  );
  const sameKey = (move: Omit<RoutingMove, "periodIds">) =>
    JSON.stringify([
      move.productId,
      move.dish?.productId ?? null,
      move.zoneId,
      targetKey(move.from),
      targetKey(move.to),
      move.toNoReplacement,
    ]);
  const allDay = new Set(moves.map(sameKey));
  const timed = new Map<string, RoutingMove>();
  for (const { id: periodId, inZones } of timedPeriods)
    for (const move of compare(during(rules, periodId), during(after, periodId), inZones)) {
      const same = sameKey(move);
      if (allDay.has(same)) continue;
      const merged = timed.get(same);
      if (merged === undefined) timed.set(same, { ...move, periodIds: [periodId] });
      else merged.periodIds!.push(periodId);
    }
  moves.push(...timed.values());
  return moves.sort(
    (a, b) =>
      a.productName.localeCompare(b.productName) ||
      (a.dish?.productName ?? "").localeCompare(b.dish?.productName ?? "") ||
      (a.zoneName ?? "").localeCompare(b.zoneName ?? "") ||
      a.productId.localeCompare(b.productId) ||
      (a.dish?.productId ?? "").localeCompare(b.dish?.productId ?? "") ||
      (a.periodIds?.join() ?? "").localeCompare(b.periodIds?.join() ?? ""),
  );
}

/**
 * The periods whose line, in either state, is on the cell that decides a product the preview
 * compares, in a zone of the period's department; each with those zones, in the routing model's
 * period order. A dish the change reaches brings its offered extras, and an extra it reaches its
 * dishes, as `extraMoves` compares them.
 */
async function periodsDeciding(
  tx: Transaction,
  states: readonly RoutingRules[],
  {
    productsToCheck,
    offers,
    zoneList,
    reach,
  }: {
    productsToCheck: readonly PreviewProduct[];
    offers: ExtraOffers;
    zoneList: readonly { id: string | null; name: string | null }[];
    reach: ChangeReach;
  },
  afterFacts: (row: PreviewProduct) => ProductFacts = rowFacts,
): Promise<{ id: string; inZones: { id: string | null; name: string | null }[] }[]> {
  if (!states.some((state) => state.cellPeriods !== undefined && state.cellPeriods.size > 0))
    return [];
  const byId = new Map(productsToCheck.map((product) => [storedUuid(product.id), product]));
  const compared = new Map<string, ProductFacts>();
  for (const dish of productsToCheck) {
    const dishFacts = rowFacts(dish);
    const dishInReach = reach.covers(dishFacts);
    if (dishInReach) compared.set(dishFacts.productId, dishFacts);
    for (const extraId of offers.get(dishFacts.productId)?.keys() ?? []) {
      const extra = byId.get(extraId);
      if (extra === undefined) continue;
      const facts = rowFacts(extra);
      if (!dishInReach && !reach.covers(facts)) continue;
      compared.set(dishFacts.productId, dishFacts);
      compared.set(facts.productId, facts);
    }
  }
  const periods = await readPeriods(tx);
  const departmentOf = new Map(periods.map((period) => [period.id, period.departmentId]));
  const zoneDepartment = await zoneDepartments(tx);
  const named = new Set<string>();
  for (const zone of zoneList) {
    const departmentId = zone.id === null ? undefined : zoneDepartment.get(zone.id);
    if (departmentId === undefined) continue;
    for (const facts of compared.values())
      for (const [index, state] of states.entries()) {
        const inState = index === 0 ? facts : afterFacts(byId.get(facts.productId)!);
        const { decidedBy } = selectRoutingCell(
          state,
          { kind: "product", productId: inState.routedProductId },
          zone.id,
          inState.categoryId,
        );
        if (decidedBy?.kind !== "cell") continue;
        for (const periodId of state.cellPeriods?.get(cellKey(decidedBy.address))?.keys() ?? [])
          if (departmentOf.get(periodId) === departmentId) named.add(periodId);
      }
  }
  if (named.size === 0) return [];
  const { clock, moment } = await clockAt(tx, new Date());
  const dayCutover =
    moment === null ? clock.dayCutover : serviceDayContext(clock, moment.businessDay).dayCutover;
  const ordered = await inPeriodOrder(
    tx,
    periods.filter((period) => named.has(period.id)),
    dayCutover,
  );
  return ordered.map((period) => ({
    id: period.id,
    inZones: zoneList.filter(
      (zone) => zone.id !== null && zoneDepartment.get(zone.id) === period.departmentId,
    ),
  }));
}

/**
 * The rules as they stand while `periodId` runs, for zones of its department alone: each cell's
 * line for it replaces the cell's own target.
 */
function during(rules: RoutingRules, periodId: string): RoutingRules {
  const cells = rules.cells.map((cell) => {
    const line = rules.cellPeriods?.get(cellKey(cell))?.get(periodId);
    return line === undefined ? cell : { ...cell, target: line };
  });
  return { ...rules, cells: Object.freeze(cells), cellPeriods: undefined };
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

const choiceKey = (productId: string, zoneId: string | null) =>
  `${storedUuid(productId)}\u0000${zoneId ?? ""}`;

type PreviewProduct = {
  id: string;
  name: string;
  parentName: string | null;
  routedId: string;
  categoryId: string | null;
};
/** By dish, then extra: the zones the extra is offered in with the dish. */
type ExtraOffers = Map<string, Map<string, Set<string | null>>>;

/**
 * A dish offers an extra when the live menu attaches it, in every zone, or when a published
 * menu a zone serves offers it with the dish, in that zone: an order sells from the published
 * menu, and a menu edit is asked about before it is published.
 */
async function readExtraOffers(
  tx: Transaction,
  dishes: readonly PreviewProduct[],
  zones: readonly { id: string | null }[],
): Promise<ExtraOffers> {
  const extrasByDish = new Map<string, Map<string, Set<string | null>>>();
  const offer = (dishId: string, extraId: string, zoneIds: readonly (string | null)[]) => {
    const dish = storedUuid(dishId);
    const extra = storedUuid(extraId);
    let extras = extrasByDish.get(dish);
    if (extras === undefined) extrasByDish.set(dish, (extras = new Map()));
    let inZones = extras.get(extra);
    if (inZones === undefined) extras.set(extra, (inZones = new Set()));
    for (const zoneId of zoneIds) inZones.add(zoneId);
  };
  const everyZone = zones.map((zone) => zone.id);
  // A variant's own attachments are never offered: a menu section refuses a variant as a member
  // (`menu_section.membership_invalid`) and `listAvailableProducts` lists top-level products alone.
  const live = await readOfferedExtraItemIds(
    tx,
    dishes.flatMap((dish) =>
      dish.parentName === null ? [{ productId: dish.id, menuItemId: null }] : [],
    ),
  );
  for (const [dishId, itemIds] of live)
    for (const itemId of itemIds) offer(dishId, itemId, everyZone);
  // A variant is never an offer of its own, and routes exactly as its parent, the offer's product.
  for (const [zoneId, menus] of await liveDocumentsByZone(tx))
    for (const served of menus.flatMap(({ document }) => [
      ...documentOffers(document),
      ...documentSetMenuOffers(document),
    ]))
      for (const modifier of served.offeredModifiers)
        if (modifier.kind === "extras")
          for (const item of modifier.items) offer(served.productId, item.productId, [zoneId]);
  return extrasByDish;
}

/**
 * Where each offered extra is made before and after a change. An extra that follows its dish in
 * both states is left out, since the dish's own move already says where it goes.
 */
function extraMoves(
  rules: { before: RoutingRules; after: RoutingRules },
  dishes: readonly PreviewProduct[],
  extrasByDish: ExtraOffers,
  zones: readonly { id: string | null; name: string | null }[],
  reach: ChangeReach,
  dishChoices: Map<string, { before: MakerChoice; after: MakerChoice }>,
  afterFacts: (row: PreviewProduct) => ProductFacts = rowFacts,
): Omit<RoutingMove, "periodIds">[] {
  // Every Active product is a dish here, so an Inactive extra, which cannot be picked whatever a
  // published menu still lists, is not found.
  const active = new Map(dishes.map((dish) => [storedUuid(dish.id), dish]));
  const placeIn = (
    rules: RoutingRules,
    dishChoice: MakerChoice,
    extra: ProductFacts,
    zoneId: string | null,
  ): { follows: boolean; target: RouteTarget | null; noReplacement: boolean } => {
    const made = chooseExtraMakerBeside(rules, dishChoice, extra, zoneId, null)?.outcome;
    return made?.kind === "made"
      ? {
          follows: false,
          target: { kind: "station", stationId: made.stationId },
          noReplacement: false,
        }
      : { follows: true, target: dishChoice.route, noReplacement: dishChoice.noReplacement };
  };
  const moves: Omit<RoutingMove, "periodIds">[] = [];
  // A dish the change cannot reach keeps its choice, so it is worked out once, for both states.
  const choiceBeside = (dish: ProductFacts, zoneId: string | null) => {
    const key = choiceKey(dish.productId, zoneId);
    let choice = dishChoices.get(key);
    if (choice === undefined) {
      const unchanged = chooseMaker(rules.before, dish, zoneId, null);
      dishChoices.set(key, (choice = { before: unchanged, after: unchanged }));
    }
    return choice;
  };
  for (const dish of dishes) {
    const dishFacts = rowFacts(dish);
    const dishInReach = reach.covers(dishFacts);
    for (const [extraId, inZones] of extrasByDish.get(dishFacts.productId) ?? []) {
      const extra = active.get(extraId);
      if (extra === undefined) continue;
      const facts = rowFacts(extra);
      if (!dishInReach && !reach.covers(facts)) continue;
      for (const zone of zones) {
        if (!inZones.has(zone.id)) continue;
        const dishChoice = choiceBeside(dishFacts, zone.id);
        const from = placeIn(rules.before, dishChoice.before, facts, zone.id);
        const to = placeIn(rules.after, dishChoice.after, afterFacts(extra), zone.id);
        if ((from.follows && to.follows) || sameRoute(from.target, to.target)) continue;
        moves.push({
          productId: extra.id,
          productName: staffName(extra),
          zoneId: zone.id,
          zoneName: zone.name,
          from: from.target,
          to: to.target,
          toNoReplacement: to.noReplacement,
          dish: { productId: dish.id, productName: staffName(dish) },
        });
      }
    }
  }
  return moves;
}

const staffName = (row: { name: string; parentName: string | null }) =>
  row.parentName === null
    ? row.name
    : staffPresentationName({ name: row.parentName, variantName: row.name });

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
  {
    runningPeriod = async (departmentId: string) =>
      (await resolveDepartmentService(tx, departmentId, at)).periodId,
  }: { runningPeriod?: (departmentId: string) => Promise<string | null> } = {},
): Promise<MakerResolver> {
  const { clock, moment } = await clockAt(tx, at);
  const snapshotted = await snapshot(tx, scopeAt(moment));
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
    if (!periods.has(departmentId)) periods.set(departmentId, await runningPeriod(departmentId));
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
  const lastOrders = new Map<string, LastOrderService | undefined>();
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
    async lastOrdersFor(departmentId, zoneId) {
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
      const key = `${departmentId}:${zoneId ?? ""}`;
      if (!lastOrders.has(key)) {
        const context = zoneId === undefined ? undefined : await resolveZoneContext(tx, zoneId);
        const zone =
          context?.departmentId === departmentId
            ? { zoneId: context.zoneId, counter: context.serviceMode !== "table_tab" }
            : undefined;
        const service = await resolveDepartmentService(tx, departmentId, at, { clock, zone });
        lastOrders.set(key, service.lastOrders);
      }
      return lastOrders.get(key);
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
      return (stationNames ??= new Map(
        stations.map((station) => [
          station.id,
          {
            name: station.name,
            isDefault: station.isDefault,
            active: station.active,
            ...stationTodayState(rules, station.id, moment),
          },
        ]),
      ));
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
  rules: RoutingRules,
  stationId: string,
  moment: RoutingMoment | null,
): Pick<StationTodayState, "open" | "byHand" | "sendsTo" | "why"> {
  const status = stationStatus(rules, stationId, moment);
  return {
    open: status.open,
    byHand: rules.timing.get(stationId)?.today ?? null,
    sendsTo: status.open ? null : closedSendsTo(rules, stationId, moment),
    why: status.why,
  };
}

export async function stationStates(
  tx: Transaction,
  at: Date,
): Promise<ReadonlyMap<string, StationTodayState>> {
  const { moment } = await clockAt(tx, at);
  const { rules, stations } = await snapshot(tx, scopeAt(moment));
  return new Map(
    stations
      .filter((station) => station.active)
      .map((station) => [
        station.id,
        {
          ...stationTodayState(rules, station.id, moment),
          isDefault: station.isDefault,
          active: station.active,
          name: station.name,
        },
      ]),
  );
}

export async function routingModel(
  tx: Transaction,
  at: Date,
  options: { periods?: boolean } = {},
): Promise<RoutingModel> {
  const { clock, moment } = await clockAt(tx, at);
  const { rules, folders, stations } = await snapshot(tx, scopeAt(moment));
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
  const periods = options.periods === false ? [] : await readRoutingPeriods(tx, cutover);
  const periodOrder = new Map(periods.map((period, index) => [period.id, index]));
  const periodProducts = new Map(periods.map((period) => [period.id, period.productIds]));
  const active =
    options.periods !== false && (rules.cellPeriods?.size ?? 0) > 0 ? await activeProducts(tx) : [];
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
        const lines = options.periods === false ? undefined : rules.cellPeriods?.get(cellKey(cell));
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
