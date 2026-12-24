import { persons } from "@waitron/identity";
import { takesExtras } from "@waitron/menu/src/unit-extras.js";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  lineServiceCancellations,
  orderDraftLines,
  orderDrafts,
  orderGroups,
  products,
  ticketItems,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { parentJoin, parentProducts, menuItems, unitOwnerJoin, units } from "@waitron/menu";
import { isStarted } from "./kitchen-ticket-state.js";
import { initiatedAt } from "./kitchen-phase.js";
import { notSetMenuLine } from "./set-menu-bill.js";
import { earliestTime, latestTime } from "./time-order.js";

export interface OrderStateCounts {
  ordered: number;
  unsent: number;
  held: number;
  waiting: number;
  ready: number;
}

interface KitchenPart {
  ticket: {
    madeHere: boolean;
    requestedAt: string | null;
    firedAt: string | null;
    state: string;
  } | null;
}

export interface CountedLine extends KitchenPart {
  quantity: number;
  cancelled: number;
  servedQuantity: number;
  servedAt: string | null;
  countAsPortions: boolean;
  sentAt: string | null;
  groupState: string | null;
}

const ZERO: OrderStateCounts = { ordered: 0, unsent: 0, held: 0, waiting: 0, ready: 0 };

/**
 * One dish's counts. A dish sold by the unit (`takesExtras`'s rule: no hardware unit, no decimal
 * places, not a measure) counts its whole quantity; any other dish, or a fractional quantity,
 * counts as one; ordinary extras count nothing. The units left to serve take the first state that matches:
 * not sent, held (an extra's kitchen part neither requested nor fired, or, unless the dish is made
 * here, its own such part or a held group), waiting, ready. A handed-over order has nothing left to serve.
 */
export function dishCounts(
  dish: CountedLine,
  extras: readonly KitchenPart[],
  collected: boolean,
): OrderStateCounts {
  const active = Math.max(0, dish.quantity - dish.cancelled);
  if (active === 0) return { ...ZERO };
  const served =
    dish.servedAt !== null ? active : Math.min(Math.max(0, dish.servedQuantity), active);
  const left = collected ? 0 : active - served;
  const asOne = !dish.countAsPortions || active % 1000 !== 0;
  const ordered = asOne ? 1 : active / 1000;
  const counts = { ...ZERO, ordered };
  if (left === 0) return counts;
  const leftUnits = asOne ? 1 : Math.ceil(left / 1000);
  const parts = [dish, ...extras];
  if (dish.ticket === null && dish.groupState === null && dish.sentAt === null)
    counts.unsent = leftUnits;
  else if (
    extras.some((extra) => extra.ticket !== null && initiatedAt(extra.ticket) === null) ||
    (dish.ticket?.madeHere !== true &&
      (dish.groupState === "held" || (dish.ticket !== null && initiatedAt(dish.ticket) === null)))
  )
    counts.held = leftUnits;
  else if (
    parts.some(
      ({ ticket }) =>
        ticket !== null &&
        !ticket.madeHere &&
        initiatedAt(ticket) !== null &&
        (ticket.state === "queued" || ticket.state === "preparing"),
    )
  )
    counts.waiting = leftUnits;
  else counts.ready = leftUnits;
  return counts;
}

function add(into: OrderStateCounts, counts: OrderStateCounts): void {
  into.ordered += counts.ordered;
  into.unsent += counts.unsent;
  into.held += counts.held;
  into.waiting += counts.waiting;
  into.ready += counts.ready;
}

export async function readOrderStateCounts(
  tx: Transaction,
  orderIds: readonly string[],
): Promise<Map<string, OrderStateCounts>> {
  const progress = await readOrderProgress(tx, orderIds);
  return new Map([...progress].map(([id, { counts }]) => [id, counts]));
}

interface OrderProgress {
  started: boolean;
  unsentLineIds: string[];
  counts: OrderStateCounts;
  sentAt: string | null;
  readyAt: string | null;
}

export async function readOrderProgress(
  tx: Transaction,
  orderIds: readonly string[],
): Promise<Map<string, OrderProgress>> {
  const result = new Map<string, OrderProgress & { preparingSince: string | null }>(
    orderIds.map((id) => [
      id,
      {
        started: false,
        unsentLineIds: [],
        counts: { ...ZERO },
        sentAt: null,
        readyAt: null,
        preparingSince: null,
      },
    ]),
  );
  if (orderIds.length === 0) return result;
  const lines = await tx
    .select({
      id: workingOrderLines.id,
      orderId: workingOrderLines.workingOrderId,
      parentLineId: workingOrderLines.parentLineId,
      collectedAt: workingOrders.collectedAt,
      quantity: workingOrderLines.quantity,
      cancelled: sql<number>`coalesce(${lineServiceCancellations.quantity}, 0)`,
      servedQuantity: workingOrderLines.servedQuantity,
      servedAt: workingOrderLines.servedAt,
      countAsPortions: workingOrderLines.countAsPortions,
      sentAt: workingOrderLines.sentAt,
      groupState: orderGroups.state,
      ticketId: ticketItems.id,
      madeHere: ticketItems.madeHere,
      requestedAt: ticketItems.requestedAt,
      firedAt: ticketItems.firedAt,
      ticketState: ticketItems.state,
      readyAt: ticketItems.readyAt,
    })
    .from(workingOrderLines)
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .leftJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
    .leftJoin(orderGroups, eq(orderGroups.id, workingOrderLines.groupId))
    .leftJoin(lineServiceCancellations, eq(lineServiceCancellations.lineId, workingOrderLines.id))
    .where(and(inArray(workingOrderLines.workingOrderId, [...orderIds]), notSetMenuLine()));
  const extras = new Map<string, KitchenPart[]>();
  for (const line of lines) {
    const progress = result.get(line.orderId)!;
    if (isStarted(line.ticketState)) progress.started = true;
    const sentAt = line.sentAt ?? initiatedAt(line);
    if (sentAt !== null)
      progress.sentAt = earliestTime(
        progress.sentAt === null ? [sentAt] : [progress.sentAt, sentAt],
      )!;
    if (line.ticketState === "ready" && line.readyAt !== null)
      progress.readyAt = latestTime(
        progress.readyAt === null ? [line.readyAt] : [progress.readyAt, line.readyAt],
      )!;
    if (line.parentLineId === null) continue;
    extras.set(line.parentLineId, [...(extras.get(line.parentLineId) ?? []), kitchenPart(line)]);
  }
  for (const line of lines) {
    if (line.parentLineId !== null) continue;
    const dish: CountedLine = {
      ...kitchenPart(line),
      quantity: line.quantity,
      cancelled: line.cancelled,
      servedQuantity: line.servedQuantity,
      servedAt: line.servedAt,
      countAsPortions: line.countAsPortions,
      sentAt: line.sentAt,
      groupState: line.groupState,
    };
    const parts = extras.get(line.id) ?? [];
    const counts = dishCounts(dish, parts, line.collectedAt !== null);
    const progress = result.get(line.orderId)!;
    add(progress.counts, counts);
    if (counts.unsent > 0) progress.unsentLineIds.push(line.id);
    if (counts.held + counts.waiting === 0) continue;
    const times = [dish, ...parts].flatMap(({ ticket }) => {
      if (ticket === null || ticket.state === "ready") return [];
      const at = initiatedAt(ticket);
      return at === null ? [] : [at];
    });
    const sentAt = earliestTime(times) ?? line.sentAt;
    if (sentAt !== null)
      progress.preparingSince = earliestTime(
        progress.preparingSince === null ? [sentAt] : [progress.preparingSince, sentAt],
      )!;
  }
  for (const line of await draftLines(tx, orderIds))
    add(result.get(line.billId!)!.counts, draftCounts(line));
  // Completed dishes must not age a newer preparation still in progress.
  for (const progress of result.values())
    progress.sentAt = progress.preparingSince ?? progress.sentAt;
  return result;
}

function draftLines(tx: Transaction, orderIds: readonly string[]) {
  return tx
    .select({
      billId: orderDrafts.billId,
      ownerId: orderDrafts.ownerId,
      savedAt: orderDrafts.updatedAt,
      quantity: orderDraftLines.quantity,
      hardwareUnit: units.hardwareUnit,
      precision: units.precision,
      measure: units.measure,
    })
    .from(orderDraftLines)
    .innerJoin(orderDrafts, eq(orderDrafts.id, orderDraftLines.draftId))
    .leftJoin(menuItems, eq(menuItems.id, orderDraftLines.menuItemId))
    .leftJoin(products, eq(products.id, menuItems.productId))
    .leftJoin(parentProducts, parentJoin)
    .leftJoin(units, unitOwnerJoin)
    .where(and(inArray(orderDrafts.billId, [...orderIds]), eq(orderDrafts.state, "open")));
}

function draftCounts(line: Awaited<ReturnType<typeof draftLines>>[number]) {
  const dish: CountedLine = {
    ticket: null,
    quantity: line.quantity,
    cancelled: 0,
    servedQuantity: 0,
    servedAt: null,
    countAsPortions: takesExtras({
      hardwareUnit: line.hardwareUnit,
      precision: line.precision ?? 0,
      measure: line.measure ?? false,
    }),
    sentAt: null,
    groupState: null,
  };
  return dishCounts(dish, [], false);
}

export async function readDraftSummaries(tx: Transaction, billIds: readonly string[]) {
  const draft = draftLines(tx, billIds).as("draft");
  const rows = await tx
    .select({
      billId: draft.billId,
      ownerId: draft.ownerId,
      savedAt: draft.savedAt,
      quantity: draft.quantity,
      hardwareUnit: draft.hardwareUnit,
      precision: draft.precision,
      measure: draft.measure,
      ownerName: persons.displayName,
    })
    .from(draft)
    .leftJoin(persons, eq(persons.id, draft.ownerId));
  const result = new Map<
    string,
    { ownerId: string; ownerName: string; savedAt: string; lineCount: number; dishCount: number }
  >();
  for (const line of rows) {
    const summary = result.get(line.billId!) ?? {
      ownerId: line.ownerId,
      ownerName: line.ownerName ?? "",
      savedAt: line.savedAt,
      lineCount: 0,
      dishCount: 0,
    };
    summary.lineCount++;
    summary.dishCount += draftCounts(line).unsent;
    result.set(line.billId!, summary);
  }
  return result;
}

function kitchenPart(line: {
  ticketId: string | null;
  madeHere: boolean | null;
  requestedAt: string | null;
  firedAt: string | null;
  ticketState: string | null;
}): KitchenPart {
  return {
    ticket:
      line.ticketId === null
        ? null
        : {
            madeHere: line.madeHere === true,
            requestedAt: line.requestedAt,
            firedAt: line.firedAt,
            state: line.ticketState!,
          },
  };
}
