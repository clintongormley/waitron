import { readStaffDishUnits, staffUnitColumns, type StaffUnit } from "./staff-unit-names.js";
import { and, asc, eq, gt, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { parentJoin, parentProducts, staffPresentationName } from "@waitron/menu";
import {
  kitchenStations,
  lineServiceCancellations,
  orderGroups,
  products,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import {
  BAND_RANK,
  type TimingBand,
  classifyBand,
  type StationThresholds,
  worstBand,
  compareStationNames,
  optionAnswersKey,
  optionSnapshotNames,
  thousandthsToDecimal,
} from "@waitron/shared";
import type { KitchenSignal, OptionSnapshot, ReadyAtStation, TableSignal } from "@waitron/shared";
import { type CurrentOrders, readHeldCounts, onShownBill } from "./order-group-reads.js";
import type { FamilyBill } from "./parties.js";
import { readBillsToCorrect } from "./bill-reopen-state.js";
import type { TableParty } from "./working-order-table-state.js";
import { productSellable } from "./stored-order-lines.js";
import { firedQuantity } from "./kitchen-ticket-state.js";
import { earliestTime } from "./time-order.js";
import { readLineCancellations, serviceQuantities } from "./line-service-state.js";
import { dishReleased, dishesWithHeldExtra } from "./working-order-serving.js";
import { groupBy } from "./group-by.js";

/** A fired or requested line nobody has finished serving, with its station and waiting bands. */
interface KitchenLine {
  dishId: string;
  billId: string;
  stationId: string;
  stationName: string;
  state: string;
  queuedAt: string;
  readyAt: string | null;
  units: number;
  warmAfterMinutes: number;
  overdueAfterMinutes: number;
  forgottenAfterMinutes: number;
  readyWarningAfterMinutes: number;
}

/** The fired or requested kitchen lines of these bills still to serve, excluding made-here items. */
async function readKitchenLines(
  tx: Transaction,
  billIds: readonly string[],
): Promise<KitchenLine[]> {
  if (billIds.length === 0) return [];
  const dish = alias(workingOrderLines, "signal_dish");
  const rows = await tx
    .select({
      dishId: sql<string>`coalesce(${workingOrderLines.parentLineId}, ${workingOrderLines.id})`,
      billId: workingOrderLines.workingOrderId,
      stationId: ticketItems.stationId,
      stationName: kitchenStations.name,
      state: ticketItems.state,
      // D65: a pass-controlled dish ages from when it was asked for, before and after the release.
      queuedAt: sql<string>`case when ${ticketItems.passControlled} then coalesce(${ticketItems.requestedAt}, ${ticketItems.queuedAt}) else ${ticketItems.queuedAt} end`,
      readyAt: ticketItems.readyAt,
      quantity: firedQuantity,
      servedQuantity: workingOrderLines.servedQuantity,
      countAsPortions: workingOrderLines.countAsPortions,
      dishQuantity: dish.quantity,
      dishServedQuantity: dish.servedQuantity,
      dishCancelledQuantity: lineServiceCancellations.quantity,
      dishCountAsPortions: dish.countAsPortions,
      warmAfterMinutes: kitchenStations.warmAfterMinutes,
      overdueAfterMinutes: kitchenStations.overdueAfterMinutes,
      forgottenAfterMinutes: kitchenStations.forgottenAfterMinutes,
      readyWarningAfterMinutes: kitchenStations.readyWarningAfterMinutes,
    })
    .from(ticketItems)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .leftJoin(dish, eq(dish.id, workingOrderLines.parentLineId))
    .leftJoin(lineServiceCancellations, eq(lineServiceCancellations.lineId, dish.id))
    .innerJoin(kitchenStations, eq(kitchenStations.id, ticketItems.stationId))
    .where(
      and(
        inArray(workingOrderLines.workingOrderId, [...billIds]),
        isNull(workingOrderLines.servedAt),
        gt(firedQuantity, workingOrderLines.servedQuantity),
        or(isNotNull(ticketItems.firedAt), isNotNull(ticketItems.requestedAt)),
        eq(ticketItems.madeHere, false),
      ),
    );
  return rows.map(
    ({
      quantity,
      servedQuantity,
      countAsPortions,
      dishQuantity,
      dishServedQuantity,
      dishCancelledQuantity,
      dishCountAsPortions,
      ...line
    }) => {
      const active = (dishQuantity ?? quantity) - (dishCancelledQuantity ?? 0);
      const left = active - (dishServedQuantity ?? servedQuantity);
      return {
        ...line,
        units:
          !(dishCountAsPortions ?? countAsPortions) || active % 1000 !== 0
            ? 1
            : Math.ceil(left / 1000),
      };
    },
  );
}

async function readCollectionDishes(tx: Transaction, lines: readonly KitchenLine[]) {
  const dishIds = [
    ...new Set(lines.filter((line) => line.state === "ready").map((line) => line.dishId)),
  ];
  if (dishIds.length === 0) return new Map<string, CollectionDish>();
  const rows = await tx
    .select({
      id: workingOrderLines.id,
      parentLineId: workingOrderLines.parentLineId,
      name: workingOrderLines.name,
      variantName: workingOrderLines.variantName,
      ...staffUnitColumns,
      optionSnapshots: workingOrderLines.optionSnapshots,
      quantity: workingOrderLines.quantity,
      servedQuantity: workingOrderLines.servedQuantity,
      sentAt: workingOrderLines.sentAt,
      groupState: orderGroups.state,
      ticketItemId: ticketItems.id,
      ticketFiredAt: ticketItems.firedAt,
      ticketRequestedAt: ticketItems.requestedAt,
      ticketMadeHere: ticketItems.madeHere,
      stationId: ticketItems.stationId,
      state: ticketItems.state,
      firedQuantity: ticketItems.quantity,
    })
    .from(workingOrderLines)
    .leftJoin(orderGroups, eq(orderGroups.id, workingOrderLines.groupId))
    .leftJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
    .where(
      or(inArray(workingOrderLines.id, dishIds), inArray(workingOrderLines.parentLineId, dishIds)),
    )
    .orderBy(workingOrderLines.workingOrderId, workingOrderLines.lineNo);
  const cancellations = await readLineCancellations(
    tx,
    rows.map((line) => line.id),
  );
  const units = await readStaffDishUnits(tx, rows);
  const held = dishesWithHeldExtra(rows);
  const grouped = groupBy(
    rows.map((line) => {
      const cancelledQuantity = cancellations.get(line.id) ?? 0;
      const { active, served, remaining } = serviceQuantities(
        line.quantity,
        line.servedQuantity,
        cancelledQuantity,
      );
      return {
        ...line,
        unit: units.get(line.id),
        cancelledQuantity,
        remaining,
        readyQuantity: Math.min(active, line.firedQuantity ?? active) - served,
      };
    }),
    (line) => line.parentLineId ?? line.id,
  );
  return new Map(
    [...grouped].map(([id, components]) => {
      const parent = components.find((line) => line.parentLineId === null)!;
      const preparations = components.filter(
        (line) => line.remaining > 0 && line.ticketItemId !== null && line.ticketMadeHere !== true,
      );
      return [id, { parent, preparations, held: held.has(id) }];
    }),
  );
}

type Collection = NonNullable<ReadyAtStation["collection"]>;
type CollectionItem = NonNullable<Collection["items"]>[number];

interface CollectionPart {
  unit: StaffUnit | undefined;
  stationId: string | null;
  name: string;
  variantName: string | null;
  state: string | null;
  ticketFiredAt: string | null;
  readyQuantity: number;
  remaining: number;
}

interface CollectionDish {
  parent: Parameters<typeof dishReleased>[0] &
    Pick<CollectionPart, "readyQuantity" | "remaining"> & { optionSnapshots: OptionSnapshot[] };
  preparations: CollectionPart[];
  held: boolean;
}

function tableCollectionItems(
  readyDishes: ReadonlyMap<string, Set<string>>,
  details: ReadonlyMap<string, CollectionDish>,
): Map<string, CollectionItem> {
  const items = new Map<string, CollectionItem>();
  for (const lineId of new Set([...readyDishes.values()].flatMap((ids) => [...ids]))) {
    const { parent, preparations, held } = details.get(lineId)!;
    if (
      parent.readyQuantity > 0 &&
      parent.readyQuantity === parent.remaining &&
      dishReleased(parent, held) &&
      preparations.length > 0 &&
      preparations.every(
        (line) =>
          line.state === "ready" &&
          line.ticketFiredAt !== null &&
          line.readyQuantity === line.remaining,
      )
    ) {
      items.set(lineId, { lineId, quantity: thousandthsToDecimal(parent.readyQuantity) });
    }
  }
  return items;
}

function stationCollection(
  stationId: string,
  dishIds: Set<string>,
  details: ReadonlyMap<string, CollectionDish>,
  readyItems: ReadonlyMap<string, CollectionItem>,
  allItems: CollectionItem[],
): Collection {
  const dishTotals = new Map<
    string,
    { name: string; quantity: number; unit: CollectionPart["unit"] }
  >();
  const stationItems: CollectionItem[] = [];
  for (const lineId of dishIds) {
    const item = readyItems.get(lineId);
    if (item !== undefined) stationItems.push(item);
    const { parent, preparations } = details.get(lineId)!;
    const options = optionAnswersKey(parent.optionSnapshots.map(optionSnapshotNames));
    for (const line of preparations) {
      if (line.stationId === stationId && line.state === "ready" && line.readyQuantity > 0) {
        const name = staffPresentationName(line);
        // A ready preparation can still be waiting for another part of its dish.
        const key = JSON.stringify([name, line.unit, options, item !== undefined]);
        const previous = dishTotals.get(key)?.quantity ?? 0;
        dishTotals.set(key, {
          name,
          unit: line.unit,
          quantity: previous + line.readyQuantity,
        });
      }
    }
  }
  const dishes = [...dishTotals.values()].map(({ name, quantity, unit }) => ({
    name,
    ...unit,
    quantity: thousandthsToDecimal(quantity),
  }));
  return { dishes, items: stationItems.length > 0 ? allItems : null, stationItems };
}

// The floor reserves warm for “Food on its way”. Its amber Late starts at the
// station's first warning, even when that comes before the grey interval.
export function floorWaitBand(line: StationThresholds & { queuedAt: string }, nowMs: number) {
  return classifyBand(Date.parse(line.queuedAt), nowMs, {
    warmAfterMinutes: 5,
    overdueAfterMinutes: line.warmAfterMinutes,
    forgottenAfterMinutes: line.forgottenAfterMinutes,
  });
}

export function worstFloorWait<T extends StationThresholds & { queuedAt: string }>(
  lines: readonly T[],
  nowMs: number,
) {
  let timingBand: TimingBand = "fresh";
  let waitingLine: T | undefined;
  for (const line of lines) {
    const band = floorWaitBand(line, nowMs);
    if (
      BAND_RANK[band] > BAND_RANK[timingBand] ||
      (band === timingBand && waitingLine !== undefined && line.queuedAt < waitingLine.queuedAt)
    ) {
      timingBand = band;
      waitingLine = line;
    }
  }
  return { timingBand, waitingLine };
}

export interface CourseLateness {
  workingOrderId: string;
  groupId: string | null;
  courseId: string | null;
  band: "overdue" | "forgotten";
  waitingSince: string;
}

export async function readCourseLateness(tx: Transaction, orders: CurrentOrders, nowMs: number) {
  const groups = [...orders.groups, { id: null, rows: orders.ungrouped }];
  const bills = new Set(groups.flatMap((group) => group.rows.map((row) => row.workingOrderId)));
  const byDish = groupBy(await readKitchenLines(tx, [...bills]), (line) => line.dishId);
  const late: CourseLateness[] = [];
  for (const { id: groupId, rows } of groups) {
    for (const [workingOrderId, dishes] of groupBy(rows, (row) => row.workingOrderId)) {
      for (const [courseId, course] of groupBy(dishes, (row) => row.courseId)) {
        const lines = course.flatMap((row) => byDish.get(row.lineId) ?? []);
        const { timingBand, waitingLine } = worstFloorWait(lines, nowMs);
        if (waitingLine && (timingBand === "overdue" || timingBand === "forgotten")) {
          late.push({
            workingOrderId,
            groupId,
            courseId,
            band: timingBand,
            waitingSince: waitingLine.queuedAt,
          });
        }
      }
    }
  }
  return late;
}

/** `ready` per station and the worst `long_wait` band over the lines, in that order. */
function kitchenSignals(
  lines: readonly KitchenLine[],
  nowMs: number,
  collectionDishes?: ReadonlyMap<string, CollectionDish>,
): KitchenSignal[] {
  const signals: KitchenSignal[] = [];
  const ready = new Map<string, ReadyAtStation>();
  const readyDishes = new Map<string, Set<string>>();
  for (const line of lines) {
    if (line.state !== "ready") continue;
    const station = ready.get(line.stationId) ?? {
      stationId: line.stationId,
      stationName: line.stationName,
      count: 0,
      oldestReadyAt: null,
      readyWarningAfterMinutes: line.readyWarningAfterMinutes,
    };
    const dishes = readyDishes.get(line.stationId) ?? new Set<string>();
    if (!dishes.has(line.dishId)) station.count += line.units;
    dishes.add(line.dishId);
    readyDishes.set(line.stationId, dishes);
    if (line.readyAt !== null) {
      station.oldestReadyAt = earliestTime(
        station.oldestReadyAt === null ? [line.readyAt] : [station.oldestReadyAt, line.readyAt],
      )!;
    }
    ready.set(line.stationId, station);
  }
  if (ready.size > 0) {
    const byStation = [...ready.values()].sort(
      (a, b) =>
        compareStationNames(a.stationName, b.stationName) || a.stationId.localeCompare(b.stationId),
    );
    if (collectionDishes !== undefined) {
      const readyItems = tableCollectionItems(readyDishes, collectionDishes);
      const allItems = [...readyItems.values()];
      for (const station of byStation) {
        const dishIds = readyDishes.get(station.stationId)!;
        station.collection = stationCollection(
          station.stationId,
          dishIds,
          collectionDishes,
          readyItems,
          allItems,
        );
      }
    }
    signals.push({ kind: "ready", byStation });
  }
  const band = worstBand(lines.map((line) => floorWaitBand(line, nowMs)));
  if (band !== "fresh") signals.push({ kind: "long_wait", band });
  return signals;
}

export interface CounterPreparationTiming {
  /** The floor's Late starts at the station's first warning (warmAfterMinutes). */
  overdueAt: number;
  forgottenAt: number;
  forgottenStationName: string;
}

function counterPreparationTiming(
  lines: readonly KitchenLine[],
): CounterPreparationTiming | undefined {
  let timing: CounterPreparationTiming | undefined;
  for (const line of lines) {
    if (line.state === "ready") continue;
    const queuedAt = Date.parse(line.queuedAt);
    if (!Number.isFinite(queuedAt)) continue;
    const forgottenAt = queuedAt + line.forgottenAfterMinutes * 60_000;
    const firstForgotten =
      timing === undefined || forgottenAt < timing.forgottenAt
        ? { forgottenAt, forgottenStationName: line.stationName }
        : { forgottenAt: timing.forgottenAt, forgottenStationName: timing.forgottenStationName };
    timing = {
      overdueAt: Math.min(timing?.overdueAt ?? Infinity, queuedAt + line.warmAfterMinutes * 60_000),
      ...firstForgotten,
    };
  }
  return timing;
}

export async function readCounterPreparationTiming(tx: Transaction, billIds: readonly string[]) {
  const lines = groupBy(await readKitchenLines(tx, billIds), (line) => line.billId);
  return new Map([...lines].map(([id, ownLines]) => [id, counterPreparationTiming(ownLines)]));
}

export async function readBillSignals(
  tx: Transaction,
  billIds: readonly string[],
  nowMs: number,
): Promise<Map<string, KitchenSignal[]>> {
  return (await readBillKitchen(tx, billIds, nowMs, [])).signals;
}

export async function readBillKitchen(
  tx: Transaction,
  billIds: readonly string[],
  nowMs: number,
  counterIds: readonly string[],
) {
  const lines = groupBy(await readKitchenLines(tx, billIds), (line) => line.billId);
  const signals = new Map(billIds.map((id) => [id, kitchenSignals(lines.get(id) ?? [], nowMs)]));
  const preparation = new Map(
    counterIds.map((id) => [id, counterPreparationTiming(lines.get(id) ?? [])]),
  );
  return { signals, preparation };
}

/** What the floor read already knows of a seated party beyond {@link TableParty}. */
export interface SeatedPartyFacts {
  fireDueAt?: string;
  satDownAt?: string;
  allergyJobAt?: string;
  /** Every bill of the party's family, abandoned ones included. */
  bills: readonly FamilyBill[];
  billRequestedAt: string | null;
}

/**
 * Each seated party's signals, keyed by party, in {@link TableSignal}'s order. Bills and dishes are the
 * party's family's, abandoned bills left out, so a paid bill's dish still waiting shows. Every
 * read batches its facts across all parties.
 */
export async function readPartySignals(
  tx: Transaction,
  seated: readonly TableParty[],
  facts: ReadonlyMap<string, SeatedPartyFacts>,
  nowMs: number,
): Promise<Map<string, TableSignal[]>> {
  const partyIds = seated.map((party) => party.id);
  if (partyIds.length === 0) return new Map();
  const billsOf = new Map(
    partyIds.map((id) => [
      id,
      facts.get(id)!.bills.filter((bill) => bill.status !== "abandoned" && !bill.leftUnpaid),
    ]),
  );
  const billIds = [...billsOf.values()].flat().map((bill) => bill.workingOrderId);
  const lines = await readKitchenLines(tx, billIds);
  const kitchen = groupBy(lines, (line) => line.billId);
  const collectionDishes = await readCollectionDishes(tx, lines);
  const unavailableRows = await tx
    .select({
      groupId: orderGroups.id,
      partyId: orderGroups.partyId,
      name: workingOrderLines.name,
      variantName: workingOrderLines.variantName,
    })
    .from(workingOrderLines)
    .innerJoin(orderGroups, eq(orderGroups.id, workingOrderLines.groupId))
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .innerJoin(products, eq(products.id, workingOrderLines.productId))
    .leftJoin(parentProducts, parentJoin)
    .where(
      and(
        inArray(orderGroups.partyId, partyIds),
        eq(orderGroups.state, "held"),
        onShownBill(),
        sql`not ${productSellable}`,
      ),
    )
    .orderBy(
      asc(orderGroups.position),
      asc(orderGroups.createdAt),
      asc(orderGroups.id),
      asc(workingOrders.orderNumber),
      asc(workingOrderLines.lineNo),
    );
  const unavailable = groupBy(unavailableRows, (row) => row.partyId);
  const heldCounts = await readHeldCounts(tx, partyIds);
  const toCorrect = await readBillsToCorrect(tx, billIds);

  const signals = new Map<string, TableSignal[]>();
  for (const party of seated) {
    const own = billsOf.get(party.id)!;
    const list: TableSignal[] = [];
    if (party.unsentDrafts.length > 0) {
      list.push({
        kind: "unsent_draft",
        ownerNames: party.unsentDrafts.map((draft) => draft.ownerName),
      });
    }
    list.push(
      ...kitchenSignals(
        own.flatMap((bill) => kitchen.get(bill.workingOrderId) ?? []),
        nowMs,
        collectionDishes,
      ),
    );
    const heldCount = heldCounts.get(party.id) ?? 0;
    if (heldCount > 0) list.push({ kind: "held", count: heldCount });
    if (party.reminder?.dueAt != null) {
      list.push({
        kind: "release_due",
        groupId: party.reminder.groupId,
        dueAt: party.reminder.dueAt,
      });
    }
    const held = groupBy(unavailable.get(party.id) ?? [], (line) => line.groupId);
    for (const [groupId, lines] of held) {
      list.push({ kind: "held_unavailable", groupId, lineNames: lines.map(staffPresentationName) });
    }
    const { billRequestedAt: requestedAt, satDownAt, allergyJobAt } = facts.get(party.id)!;
    if (requestedAt !== null) list.push({ kind: "bill_requested", requestedAt });
    if (satDownAt !== undefined) list.push({ kind: "sat_down", dueAt: satDownAt });
    if (allergyJobAt !== undefined) list.push({ kind: "allergy", dueAt: allergyJobAt });
    const ownIds = new Set(own.map((bill) => bill.workingOrderId));
    list.push(...toCorrect.filter((signal) => ownIds.has(signal.billId)));
    signals.set(party.id, list);
  }
  return signals;
}

export function tableSignals(
  partySignals: readonly TableSignal[] | undefined,
  needsClearingSince: string | null,
  callingAt: string | null,
): TableSignal[] {
  return [
    ...(partySignals ?? []),
    ...(callingAt === null ? [] : [{ kind: "calling" as const, dueAt: callingAt }]),
    ...(needsClearingSince === null
      ? []
      : [{ kind: "needs_clearing" as const, since: needsClearingSince }]),
  ];
}
