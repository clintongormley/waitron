import "./errors.js";
import {
  adjustmentLines,
  type Transaction,
  billReopenings,
  workingOrderLines,
  lineServiceCancellations,
  nowIso,
  saleLineDishes,
  ticketItems,
  insertInChunks,
  orderEvents,
} from "@waitron/db";
import { deletePendingDiscounts, readPendingDiscounts } from "@waitron/adjustments";
import { assertQuantityPrecision, MAX_UNIT_PRECISION } from "@waitron/menu";
import {
  decimalToThousandths,
  multiplyDecimal,
  thousandthsToDecimal,
  divideDecimal,
  type Decimal,
  decimal,
  decimalToCents,
  subtractDecimal,
  centsToDecimal,
  AppError,
  stringToThousandths,
  compareDecimal,
  addDecimal,
  perDishExtraPicks,
} from "@waitron/shared";
import { and, eq, or, inArray, isNull, isNotNull, sql } from "drizzle-orm";
import type { AttendanceRecorder } from "./attendance-capture.js";
import { refuseBelowAdvances } from "./bill-advances.js";
import { cancelledBy, type ByDayClose } from "./by-day-close.js";
import { type DishKitchenItem, dishKitchenItems } from "./dish-kitchen.js";
import { hasUngroupedHoldPaper } from "./kitchen-ticket-paper.js";
import {
  readCancelledExtra,
  enqueueCorrectionSlips,
  type CancelledExtra,
  type CorrectionItem,
  type CorrectionSlipKind,
  enqueueExtraCancelled,
} from "./kitchen-ticket-corrections.js";
import { isStarted } from "./kitchen-ticket-state.js";
import { readLineCancellations, serviceQuantities } from "./line-service-state.js";
import {
  type HoldPaper,
  type HeldChange,
  holdPaperFor,
  correctHoldTickets,
} from "./order-group-hold-paper.js";
import { refreshKitchenAllergyClashes } from "./kitchen-allergy.js";
import { type GroupSender, removeEmptiedHeldGroups } from "./order-group-records.js";
import {
  keptExtrasOf,
  type KeptExtra,
  extraQuantityFor,
  grossLineTotal,
} from "./order-line-quantities.js";
import { portionEvents, refuseTooManyPortions, type PortionEvent } from "./order-portions.js";
import { partyOfOrder, bumpPartyRevision, canonicalJson } from "./parties.js";
import { regroupBills, regroupDropAfter, regroupRun, runOfCancel } from "./set-menu-regroup.js";
import type { CancelRun } from "./set-menu-cancel-run.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import type { TradingContext } from "./trading-context.js";
import {
  bumpRevision,
  type EditableParent,
  type EditableLine,
  refusePaymentInFlight,
  bumpRevisionKeepingPayment,
  type EditableOrder,
} from "./working-order-edit-state.js";
import { clampServed } from "./working-order-serving.js";
import type { TicketState } from "./kitchen-ticket-state.js";

/** A line as a cancel takes from it, with its ticket item's kitchen state. */
export interface VoidTarget {
  id: string;
  parentLineId: string | null;
  groupId: string | null;
  quantity: number;
  unitPrecision: number | null;
  unitPriceGross: number;
  ticketItemId: string | null;
  firedAt: string | null;
  stationId: string | null;
  state: TicketState | null;
  firedQuantity: number;
}
function heldChangeOf(
  orderId: string,
  groupId: string | null,
  item: Pick<
    DishKitchenItem,
    "workingOrderLineId" | "stationId" | "requestedAt" | "firedAt" | "holdPaperQueued"
  >,
  quantity: number,
  holdPaper: HoldPaper,
): HeldChange[] {
  const group = groupId === null ? undefined : holdPaper(groupId, item);
  if (group === undefined && (groupId !== null || !hasUngroupedHoldPaper(item))) return [];
  return [
    {
      workingOrderId: orderId,
      workingOrderLineId: item.workingOrderLineId,
      stationId: item.stationId,
      quantity,
      ...(groupId === null ? {} : { groupId, group }),
    },
  ];
}
export interface MenuRegroup {
  last: boolean;
  share?: number;
  first?: boolean;
  /** The run the press belongs to, null for none; absent when no one has looked it up. */
  run?: CancelRun | null;
}
interface RemovalOptions {
  menuRegroup?: MenuRegroup;
  paymentMode?: "fixed-online-allowed";
  /** Lets the bill fall below its payments on account, for a caller with its own refusal. */
  allowBelowAdvances?: boolean;
  /** The caller already queued the kitchen's slips and notices for this removal. */
  kitchenTold?: boolean;
}
/**
 * The caller checks that the bill allows removal. Corrections must precede
 * deletion because notices and slips read the removed rows. Answers, in cents, what working the
 * bill's set menus out again took off its total beyond the removed part's own charge.
 */
export async function removeFromLine(
  tx: Transaction,
  cfg: TradingContext,
  tabId: string,
  target: VoidTarget,
  removed: number | null,
  sender: GroupSender | undefined,
  attendance?: { recorder: AttendanceRecorder; at: string },
  preparationStarted = false,
  slipKind: CorrectionSlipKind = "VOID",
  { allowBelowAdvances, kitchenTold, paymentMode, menuRegroup }: RemovalOptions = {},
): Promise<number> {
  const operatorId = typeof sender === "object" ? undefined : sender;
  const recalled = slipKind === "RECALLED" ? { recalled: true as const } : {};
  const wasStarted = preparationStarted || isStarted(target.state);
  const extra =
    target.parentLineId === null ? null : await readCancelledExtra(tx, target.id, cfg.locale);
  const dishId = target.parentLineId ?? target.id;
  const work = (await dishKitchenItems(tx, [dishId])).get(dishId) ?? [];
  const childItems = target.parentLineId === null ? work.filter((item) => item.extra) : [];
  const removedQuantity = (item: (typeof childItems)[number]) =>
    removed === null
      ? item.firedQuantity
      : decimalToThousandths(
          multiplyDecimal(
            thousandthsToDecimal(removed),
            divideDecimal(
              thousandthsToDecimal(item.lineQuantity),
              thousandthsToDecimal(target.quantity),
              3,
            ),
          ),
        );
  const voided =
    target.firedAt !== null
      ? [
          {
            workingOrderLineId: target.id,
            stationId: target.stationId!,
            // A whole void takes away everything the station was asked for.
            quantity: removed ?? target.firedQuantity,
            wasStarted,
          },
        ]
      : [];
  voided.push(
    ...childItems
      .filter((item) => item.firedAt !== null)
      .map((item) => ({
        workingOrderLineId: item.workingOrderLineId,
        stationId: item.stationId,
        quantity: removedQuantity(item),
        wasStarted: preparationStarted || isStarted(item.state),
      })),
  );
  if (!kitchenTold) {
    // Before `deleteDishes`: the notice and the slip re-read the line.
    await enqueueCorrectionSlips(tx, cfg, tabId, voided, slipKind);
    const holdPaper = await holdPaperFor(tx, target.groupId === null ? [] : [target.groupId]);
    const own = work.find((item) => item.workingOrderLineId === target.id);
    await correctHoldTickets(
      tx,
      cfg,
      [
        ...(own === undefined
          ? []
          : heldChangeOf(tabId, target.groupId, own, removed ?? target.firedQuantity, holdPaper)),
        ...childItems.flatMap((item) =>
          heldChangeOf(tabId, target.groupId, item, removedQuantity(item), holdPaper),
        ),
      ],
      { kind: "HOLD CANCELLED" },
    );
  }
  await bumpRevision(tx, [tabId], paymentMode);
  const regroupAfterRemoval = await recordRemoval(
    tx,
    tabId,
    operatorId ?? null,
    new Map([
      [
        target.id,
        {
          voidedQuantity: removed ?? target.quantity,
          ...(removed !== null && { quantityBeforeVoid: target.quantity }),
          ...recalled,
        },
      ],
    ]),
    menuRegroup,
  );
  if (removed === null) {
    if (target.parentLineId === null) {
      await deleteDishes(tx, tabId, [{ id: target.id, started: wasStarted }], operatorId);
    } else await tx.delete(workingOrderLines).where(familyOf(tabId, [target.id]));
    if (extra !== null) {
      await tellKitchenOfCancelledExtra(tx, cfg, tabId, extra);
      await refreshKitchenAllergyClashes(tx, cfg, tabId, [dishId]);
    }
    const regrouped = await regroupAfterRemoval();
    if (!allowBelowAdvances && menuRegroup?.last !== false)
      await refuseBelowAdvances(
        tx,
        tabId,
        () => storedOrderTotal(tx, tabId),
        slipKind === "VOID" ? "adjustment" : undefined,
      );
    await partyAfterEdit(
      tx,
      tabId,
      target.groupId === null ? [] : [target.groupId],
      sender,
      attendance,
    );
    return regrouped;
  }
  const children = await readExtras(tx, target.id);
  await reduceLine(tx, target, removed, keptExtrasOf(children, target.quantity));
  const regrouped = await regroupAfterRemoval();
  if (!allowBelowAdvances && menuRegroup?.last !== false)
    await refuseBelowAdvances(
      tx,
      tabId,
      () => storedOrderTotal(tx, tabId),
      slipKind === "VOID" ? "adjustment" : undefined,
    );
  await partyAfterEdit(tx, tabId, [], operatorId, attendance);
  return regrouped;
}
// A dish with its extras in one statement: the dish alone would be refused by the
// self-referencing foreign key.
function familyOf(tabId: string, ids: readonly string[]) {
  return and(
    eq(workingOrderLines.workingOrderId, tabId),
    or(inArray(workingOrderLines.id, [...ids]), inArray(workingOrderLines.parentLineId, [...ids])),
  );
}
/**
 * Deletes the bill's `dishes` with their extras, except a dish a filed sale row stands for (a
 * reopened bill's), whose deletion `sale_line_dishes` refuses: that dish and its extras stay, the
 * dish wholly cancelled, both charging nothing, their kitchen items and held discounts gone as a
 * deletion would take them. `started` marks a dish the kitchen had started.
 */
export async function deleteDishes(
  tx: Transaction,
  tabId: string,
  dishes: readonly { id: string; started: boolean }[],
  operatorId: string | ByDayClose | undefined,
): Promise<void> {
  const filed = new Set(
    (
      await tx
        .selectDistinct({ id: saleLineDishes.dishLineId })
        .from(saleLineDishes)
        .where(
          inArray(
            saleLineDishes.dishLineId,
            dishes.map(({ id }) => id),
          ),
        )
    ).map(({ id }) => id),
  );
  // Out of its set menu, so grouping leaves the kept dish alone and prices the menu without it.
  if (filed.size > 0)
    await tx
      .update(workingOrderLines)
      .set({ setMenuRole: null, setMenuLineId: null, setMenuPlace: null })
      .where(
        and(inArray(workingOrderLines.id, [...filed]), isNotNull(workingOrderLines.setMenuRole)),
      );
  const gone = dishes.flatMap(({ id }) => (filed.has(id) ? [] : [id]));
  if (gone.length > 0) await tx.delete(workingOrderLines).where(familyOf(tabId, gone));
  if (filed.size === 0) return;
  if (operatorId === undefined)
    throw new Error("deleteDishes: keeping a filed dish needs an operator");
  const kept = await tx
    .select({
      id: workingOrderLines.id,
      parentLineId: workingOrderLines.parentLineId,
      quantity: workingOrderLines.quantity,
    })
    .from(workingOrderLines)
    .where(familyOf(tabId, [...filed]));
  const keptIds = kept.map(({ id }) => id);
  const isKept = new Set(keptIds);
  await tx
    .update(workingOrderLines)
    .set({
      // The menu price its receipt's money off was taken from, which that record's readers show.
      listUnitPriceGross: sql`case when exists (select 1 from ${adjustmentLines} as taken
          where taken.line_id = ${workingOrderLines.id})
        then coalesce(${workingOrderLines.listUnitPriceGross}, ${workingOrderLines.unitPriceGross})
        else ${workingOrderLines.listUnitPriceGross} end`,
      unitPriceGross: 0,
      lineTotal: 0,
      servedQuantity: 0,
      lastServedAt: null,
      servedAt: null,
    })
    .where(inArray(workingOrderLines.id, keptIds));
  await tx.delete(ticketItems).where(inArray(ticketItems.workingOrderLineId, keptIds));
  await deletePendingDiscounts(
    tx,
    (await readPendingDiscounts(tx, [tabId])).flatMap(({ id, lineId }) =>
      lineId !== null && isKept.has(lineId) ? [id] : [],
    ),
  );
  const started = new Map(dishes.map((dish) => [dish.id, dish.started]));
  const cancelledAt = nowIso();
  for (const { id, parentLineId, quantity } of kept) {
    if (parentLineId !== null) continue;
    const by = cancelledBy(operatorId);
    const values = { quantity, cancelledAt, wasStarted: started.get(id)!, ...by };
    await tx
      .insert(lineServiceCancellations)
      .values({ lineId: id, ...values })
      .onConflictDoUpdate({ target: lineServiceCancellations.lineId, set: values });
  }
}
function readExtras(tx: Transaction, dishId: string) {
  return tx
    .select({
      id: workingOrderLines.id,
      quantity: workingOrderLines.quantity,
      priceQuantity: workingOrderLines.priceQuantity,
      unitPriceGross: workingOrderLines.unitPriceGross,
    })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.parentLineId, dishId));
}
/**
 * {@link removeFromLine} for several whole dish portions of one till row at once, each with its
 * extras (plan D32): the kitchen is told in one correction, as for one grouped line of them, unless
 * `kitchenTold`.
 */
export async function removePortions(
  tx: Transaction,
  cfg: TradingContext,
  tabId: string,
  targets: readonly VoidTarget[],
  operatorId: string | ByDayClose | undefined,
  attendance?: { recorder: AttendanceRecorder; at: string },
  preparationStarted = false,
  slipKind: CorrectionSlipKind = "VOID",
  { allowBelowAdvances, kitchenTold, paymentMode, menuRegroup }: RemovalOptions = {},
): Promise<number> {
  const recalled = slipKind === "RECALLED" ? { recalled: true as const } : {};
  const ids = targets.map(({ id }) => id);
  const work = await dishKitchenItems(tx, ids);
  const childrenOf = (target: VoidTarget) =>
    (work.get(target.id) ?? []).filter((item) => item.extra);
  const voided = targets.flatMap((target) => [
    ...(target.firedAt !== null
      ? [
          {
            workingOrderLineId: target.id,
            stationId: target.stationId!,
            quantity: target.firedQuantity,
            wasStarted: preparationStarted || isStarted(target.state),
          },
        ]
      : []),
    ...childrenOf(target)
      .filter((item) => item.firedAt !== null)
      .map((item) => ({
        workingOrderLineId: item.workingOrderLineId,
        stationId: item.stationId,
        quantity: item.firedQuantity,
        wasStarted: preparationStarted || isStarted(item.state),
      })),
  ]);
  const groupIds = [...new Set(targets.flatMap(({ groupId }) => groupId ?? []))];
  if (!kitchenTold) {
    // Before `deleteDishes`: the notice and the slip re-read the lines.
    await enqueueCorrectionSlips(tx, cfg, tabId, voided, slipKind);
    await correctHoldTickets(tx, cfg, await holdCancellations(tx, tabId, targets, work), {
      kind: "HOLD CANCELLED",
    });
  }
  await bumpRevision(tx, [tabId], paymentMode);
  const regroupAfterRemoval = await recordRemoval(
    tx,
    tabId,
    typeof operatorId === "string" ? operatorId : null,
    new Map(targets.map(({ id, quantity }) => [id, { voidedQuantity: quantity, ...recalled }])),
    menuRegroup,
  );
  await deleteDishes(
    tx,
    tabId,
    targets.map(({ id, state }) => ({ id, started: preparationStarted || isStarted(state) })),
    operatorId,
  );
  const regrouped = await regroupAfterRemoval();
  if (!allowBelowAdvances && menuRegroup?.last !== false)
    await refuseBelowAdvances(
      tx,
      tabId,
      () => storedOrderTotal(tx, tabId),
      slipKind === "VOID" ? "adjustment" : undefined,
    );
  await partyAfterEdit(tx, tabId, groupIds, operatorId, attendance);
  return regrouped;
}
/** What {@link removePortions} of `targets`, whose kitchen work is `work`, corrects on HOLD paper. */
export async function holdCancellations(
  tx: Transaction,
  tabId: string,
  targets: readonly VoidTarget[],
  work: ReadonlyMap<string, readonly DishKitchenItem[]>,
): Promise<HeldChange[]> {
  const holdPaper = await holdPaperFor(
    tx,
    targets.flatMap(({ groupId }) => groupId ?? []),
  );
  return targets.flatMap((target) =>
    (work.get(target.id) ?? []).flatMap((item) =>
      heldChangeOf(
        tabId,
        target.groupId,
        item,
        item.extra ? item.firedQuantity : target.firedQuantity,
        holdPaper,
      ),
    ),
  );
}
// A later dish can lower the refund. No share can spend more than the final drop.
export function runningShares(drops: number[]) {
  let total = 0;
  return drops.map((drop) => {
    const next = Math.max(total, Math.min(drop, drops.at(-1)!));
    const share = next - total;
    total = next;
    return share;
  });
}

// D24 records each reason's part of the drop before bill discounts. Price each
// prefix in bill order without letting a trial dissolve a discounted menu.
export async function cancellationShares(
  tx: Transaction,
  billId: string,
  groups: { id: string; quantity: number }[][],
) {
  const ids = groups.flat().map((d) => d.id);
  if (groups.length < 2 || !(await regroupTogether(tx, billId, ids))) return;
  const rows = await tx
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId));
  const deleted = new Set<string>();
  const resized = new Map<string, ResizedLine>();
  const drops: number[] = [];
  const run = await runOfCancel(tx, billId);
  for (const group of groups) {
    for (const { id, quantity } of group) {
      const row = rows.find((r) => r.id === id)!;
      if (quantity === row.quantity) deleted.add(id);
      else if (quantity > 0) {
        for (const part of await resizedDish(tx, row, quantity)) resized.set(part.id, part);
      }
    }
    let removed = 0;
    for (const row of rows) {
      if (deleted.has(row.parentLineId ?? row.id)) removed += row.lineTotal;
      else removed += row.lineTotal - (resized.get(row.id)?.lineTotal ?? row.lineTotal);
    }
    drops.push(removed + (await regroupDropAfter(tx, billId, { deleted, resized }, run)));
  }
  const last = groups.length - 1;
  return runningShares(drops).map((share, i) => ({
    share,
    first: i === 0,
    last: i === last,
    run,
  }));
}

// A menu can lose its discount if we rebuild it before the last cancellation.
export async function regroupTogether(tx: Transaction, billId: string, ids: string[]) {
  if (ids.length < 2) return false;
  const paid = await paidMenuRows(tx, billId, ids);
  if (paid.length) return paid.some((row) => row.role !== null);
  const discounts = await readPendingDiscounts(tx, [billId]);
  return discounts.some((discount) => discount.setMenuLineId !== null);
}

// Payment folds discounts into stored prices. Regrouping an untouched menu would
// restore its catalogue price. Read membership before deleteDishes clears it.
async function paidMenuRows(tx: Transaction, tabId: string, ids: string[]) {
  return tx
    .select({ role: workingOrderLines.setMenuRole })
    .from(billReopenings)
    .innerJoin(
      workingOrderLines,
      eq(workingOrderLines.workingOrderId, billReopenings.workingOrderId),
    )
    .where(
      and(
        eq(billReopenings.workingOrderId, tabId),
        isNull(billReopenings.closedAt),
        eq(billReopenings.statusBefore, "settled"),
        inArray(workingOrderLines.id, ids),
      ),
    );
}

async function preservesPaidMenus(tx: Transaction, tabId: string, ids: string[]) {
  const rows = await paidMenuRows(tx, tabId, ids);
  return rows.length === ids.length && rows.every((row) => row.role === null);
}

/**
 * Asked before a removal's first line write. The answer, called after the last and before the total
 * checks read the bill, works its set menus out again, records the removal, and answers, in cents,
 * by how much the sort lowered the bill's total (D24).
 */
async function recordRemoval(
  tx: Transaction,
  tabId: string,
  actorId: string | null,
  voidedQuantities: Extract<PortionEvent, { kind: "dish.cancelled" }>["voidedQuantities"] & object,
  menuRegroup: MenuRegroup | undefined,
): Promise<() => Promise<number>> {
  const ids = [...voidedQuantities.keys()];
  const events = await portionEvents(tx, ids, {
    kind: "dish.cancelled",
    fromOrderId: tabId,
    actorId,
    voidedQuantities,
  });
  const known = menuRegroup?.run;
  const run = known === undefined ? await runOfCancel(tx, tabId) : known;
  const keep = menuRegroup ? !menuRegroup.last : await preservesPaidMenus(tx, tabId, ids);
  return async () => {
    const before = keep ? 0 : await linesTotal(tx, tabId);
    // Later cancels of the press are handed the run too, so only the last has to record it.
    if (run !== null && !(keep && known)) {
      const kept = await regroupRun(tx, tabId, run, keep);
      const last = events.at(-1);
      if (last) Object.assign(last.detail, { run: kept });
    } else if (!keep) await regroupBills(tx, [tabId]);
    // A row whose portions differ by now is cancelled one by one, each told it is the last: the
    // next then carries on from this one's event.
    if (!keep) delete menuRegroup?.run;
    await insertInChunks(tx, orderEvents, events);
    return keep ? 0 : before - (await linesTotal(tx, tabId));
  };
}
async function linesTotal(tx: Transaction, tabId: string): Promise<number> {
  const [row] = await tx
    .select({ cents: sql<number>`coalesce(sum(${workingOrderLines.lineTotal}), 0)` })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, tabId));
  return Number(row!.cents);
}
/**
 * Once an extra is off its dish, tell a kitchen that has the dish which extra to take off: a fired
 * dish, or an unfired one on HOLD paper ({@link holdPaperFor}, asked with the dish's item). Any
 * other dish, or one going to no station, tells it nothing.
 */
async function tellKitchenOfCancelledExtra(
  tx: Transaction,
  cfg: TradingContext,
  tabId: string,
  extra: CancelledExtra,
): Promise<void> {
  const { item } = extra;
  if (item === null || item.stationId === null) return;
  const correction: CorrectionItem = {
    workingOrderLineId: extra.dishLineId,
    stationId: item.stationId,
    quantity: item.firedQuantity,
    wasStarted: isStarted(item.state),
  };
  if (item.firedAt !== null) {
    await enqueueExtraCancelled(tx, cfg, tabId, correction, extra);
    return;
  }
  if (extra.dishGroupId === null) {
    if (hasUngroupedHoldPaper(item))
      await enqueueExtraCancelled(tx, cfg, tabId, { ...correction, ungroupedHold: true }, extra);
    return;
  }
  const group = (await holdPaperFor(tx, [extra.dishGroupId]))(extra.dishGroupId, item);
  if (group === undefined) return;
  await enqueueExtraCancelled(
    tx,
    cfg,
    tabId,
    { ...correction, group, holdGroupId: extra.dishGroupId },
    extra,
  );
}
/**
 * After a line edit or void on a bill of a party, which carries no party revision of its own (D19):
 * remove each of `leftGroups` it left held and empty, and move the party's revision on. A bill of no
 * party is left as it was.
 */
export async function partyAfterEdit(
  tx: Transaction,
  orderId: string,
  leftGroups: readonly string[],
  sender: GroupSender | ByDayClose | undefined,
  attendance?: { recorder: AttendanceRecorder; at: string },
): Promise<void> {
  const partyId = await partyOfOrder(tx, orderId);
  if (partyId === null) return;
  await removeEmptiedHeldGroups(tx, partyId, leftGroups, sender, attendance);
  await bumpPartyRevision(tx, partyId);
}
/** Each child's quantity and total follow its dish to `dishQuantity`, at the child's stored gross
 * price. */
export async function rescaleExtras(
  tx: Transaction,
  kept: readonly KeptExtra[],
  dishQuantity: Decimal,
): Promise<void> {
  for (const { id, ...size } of extrasAt(kept, dishQuantity)) {
    await tx.update(workingOrderLines).set(size).where(eq(workingOrderLines.id, id));
  }
}
function extrasAt(kept: readonly KeptExtra[], dishQuantity: Decimal): ResizedLine[] {
  return kept.map(({ child, perDish }) => {
    const priceQuantity = child.priceQuantity ?? decimal("1");
    const quantity = extraQuantityFor(perDish, dishQuantity, priceQuantity);
    return {
      id: child.id,
      quantity: decimalToThousandths(quantity),
      lineTotal: decimalToCents(grossLineTotal(child.unitPriceGross, quantity, priceQuantity)),
    };
  });
}
interface ResizedLine {
  id: string;
  quantity: number;
  lineTotal: number;
}
/** A dish line once `removed` thousandths are taken off it, at its stored gross price. */
function dishLeft(
  target: { id: string; quantity: number; unitPriceGross: number },
  removed: number,
): ResizedLine & { remaining: Decimal } {
  const remaining = subtractDecimal(
    thousandthsToDecimal(target.quantity),
    thousandthsToDecimal(removed),
  );
  return {
    id: target.id,
    remaining,
    quantity: decimalToThousandths(remaining),
    lineTotal: decimalToCents(grossLineTotal(centsToDecimal(target.unitPriceGross), remaining)),
  };
}
async function resizedDish(tx: Transaction, row: Parameters<typeof dishLeft>[0], off: number) {
  const left = dishLeft(row, off);
  const kept = keptExtrasOf(await readExtras(tx, row.id), row.quantity);
  return [left, ...extrasAt(kept, left.remaining)];
}
/**
 * What {@link removeFromLine} would answer for `removed` of one target, or {@link removePortions}
 * for whole targets (`removed` null), leaving the bill as it was: by how much, in cents, working the bill's set menus out again would lower its total beyond the removed part's own charge.
 */
export async function regroupDropOfRemoval(
  tx: Transaction,
  tabId: string,
  targets: readonly { id: string; quantity: number; unitPriceGross: number }[],
  removed: number | null,
): Promise<number> {
  const ids = targets.map(({ id }) => id);
  if (await preservesPaidMenus(tx, tabId, ids)) return 0;
  const run = await runOfCancel(tx, tabId);
  if (removed === null) {
    const deleted = new Set(ids);
    return regroupDropAfter(tx, tabId, { deleted, resized: new Map() }, run);
  }
  const parts = await resizedDish(tx, targets[0]!, removed);
  const resized = new Map(
    parts.map(({ id, quantity, lineTotal }) => [id, { quantity, lineTotal }]),
  );
  return regroupDropAfter(tx, tabId, { deleted: new Set(), resized }, run);
}
/**
 * Take `removed` thousandths off a dish line: its quantity and total at its stored gross price, its
 * extras children's in proportion (they follow their dish), and its ticket item's fired quantity.
 */
export async function reduceLine(
  tx: Transaction,
  target: {
    id: string;
    quantity: number;
    unitPriceGross: number;
    ticketItemId: string | null;
    firedQuantity: number;
  },
  removed: number,
  children: readonly KeptExtra[],
): Promise<void> {
  const { remaining, quantity, lineTotal } = dishLeft(target, removed);
  await tx
    .update(workingOrderLines)
    .set({ quantity, lineTotal })
    .where(eq(workingOrderLines.id, target.id));
  await rescaleExtras(tx, children, remaining);
  const ids = [target.id, ...children.map(({ child }) => child.id)];
  const cancellations = await readLineCancellations(tx, ids);
  const cancelled = cancellations.get(target.id) ?? 0;
  if (cancelled > 0 && decimalToThousandths(remaining) === cancelled) {
    const [beforeClamp] = await tx
      .select({
        served: workingOrderLines.servedQuantity,
        servedAt: workingOrderLines.servedAt,
        cancelledAt: lineServiceCancellations.cancelledAt,
      })
      .from(workingOrderLines)
      .innerJoin(
        lineServiceCancellations,
        eq(lineServiceCancellations.lineId, workingOrderLines.id),
      )
      .where(eq(workingOrderLines.id, target.id));
    // With no active food left, the cancellation row retains the service completion time.
    const completedAt =
      beforeClamp!.served < removed
        ? nowIso()
        : (beforeClamp!.servedAt ?? beforeClamp!.cancelledAt);
    if (Date.parse(completedAt) > Date.parse(beforeClamp!.cancelledAt))
      await tx
        .update(lineServiceCancellations)
        .set({ cancelledAt: completedAt })
        .where(eq(lineServiceCancellations.lineId, target.id));
  }
  for (const { child, perDish } of children) {
    const quantity = decimalToThousandths(
      extraQuantityFor(perDish, remaining, child.priceQuantity),
    );
    const active = serviceQuantities(quantity, 0, cancellations.get(child.id) ?? 0).active;
    if (active === 0) {
      await tx.delete(ticketItems).where(eq(ticketItems.workingOrderLineId, child.id));
      continue;
    }
    await tx
      .update(ticketItems)
      .set({ quantity: active })
      .where(eq(ticketItems.workingOrderLineId, child.id));
  }
  await clampServed(tx, ids);
  if (target.ticketItemId !== null) {
    if (target.firedQuantity <= removed)
      await tx.delete(ticketItems).where(eq(ticketItems.id, target.ticketItemId));
    else
      await tx
        .update(ticketItems)
        .set({ quantity: target.firedQuantity - removed })
        .where(eq(ticketItems.id, target.ticketItemId));
  }
}
/**
 * `quantity` of a line as thousandths, else `refused()`: a positive decimal no larger than the line,
 * in the line's unit's decimal places.
 */
export function quantityOfLine(
  quantity: string,
  line: { quantity: number; unitPrecision: number | null },
  refused: () => AppError,
): number {
  let asked: number;
  try {
    assertQuantityPrecision(quantity, line.unitPrecision ?? MAX_UNIT_PRECISION, { positive: true });
    asked = stringToThousandths(quantity);
  } catch {
    throw refused();
  }
  if (asked > line.quantity) throw refused();
  return asked;
}
/** How many portions raising a whole portion of 1 to `requested` adds. */
export function addedPortions(lineId: string, quantity: Decimal, requested: Decimal): number {
  const added = Number(subtractDecimal(requested, quantity));
  if (compareDecimal(quantity, decimal("1")) !== 0 || !Number.isInteger(added))
    throw new Error(`whole portion ${lineId} of ${quantity} cannot rise to ${requested}`);
  refuseTooManyPortions(added);
  return added;
}
/**
 * The HOLD corrections an edit makes to unfired lines on HOLD paper ({@link holdPaperFor}): a
 * removed line is `cancelled`; a line whose quantity alone changes loses (`taken`) or gains
 * (`given`) the difference; any other change takes the line away as it read, at its old quantity,
 * and gives it back as it now reads, at its new one. `taken` and `cancelled` print before the line
 * changes and `given` after, as each slip reads the line as it stands.
 */
export async function planHeldCorrections(
  tx: Transaction,
  orderId: string,
  changes: readonly {
    parent: EditableParent;
    quantity: Decimal;
    modified: boolean;
    kept: { child: EditableLine; perDish: number }[];
    removedChildren: EditableLine[];
  }[],
  removed: readonly EditableParent[],
): Promise<{ cancelled: HeldChange[]; taken: HeldChange[]; given: HeldChange[] }> {
  const held = (parent: EditableParent) =>
    [parent, ...parent.children].some(
      ({ ticket }) =>
        ticket !== null &&
        (parent.groupId === null ? hasUngroupedHoldPaper(ticket) : ticket.firedAt === null),
    );
  const heldChanges = changes.filter(({ parent }) => held(parent));
  const heldRemoved = removed.filter(held);
  const holdPaper = await holdPaperFor(tx, [
    ...heldChanges.flatMap(({ parent }) => parent.groupId ?? []),
    ...heldRemoved.flatMap((parent) => parent.groupId ?? []),
  ]);
  const change = (parent: EditableParent, part: EditableLine, quantity: number): HeldChange[] =>
    quantity <= 0 || part.ticket === null
      ? []
      : heldChangeOf(
          orderId,
          parent.groupId,
          { ...part.ticket, workingOrderLineId: part.id },
          quantity,
          holdPaper,
        );
  const before = (edit: { parent: EditableParent }) => decimalToThousandths(edit.parent.quantity);
  const after = (edit: { quantity: Decimal }) => decimalToThousandths(edit.quantity);
  return {
    cancelled: [
      ...heldRemoved.flatMap((parent) =>
        [parent, ...parent.children].flatMap((part) =>
          change(parent, part, part.ticket?.firedQuantity ?? 0),
        ),
      ),
      ...heldChanges.flatMap(({ parent, removedChildren }) =>
        removedChildren.flatMap((part) => change(parent, part, part.ticket?.firedQuantity ?? 0)),
      ),
    ],
    taken: heldChanges.flatMap((edit) => [
      ...change(
        edit.parent,
        edit.parent,
        edit.modified ? before(edit) : before(edit) - after(edit),
      ),
      ...edit.kept.flatMap(({ child, perDish }) =>
        change(
          edit.parent,
          child,
          edit.modified
            ? (child.ticket?.firedQuantity ?? 0)
            : (child.ticket?.firedQuantity ?? 0) -
                decimalToThousandths(extraQuantityFor(perDish, edit.quantity, child.priceQuantity)),
        ),
      ),
    ]),
    given: heldChanges.flatMap((edit) => [
      ...change(edit.parent, edit.parent, edit.modified ? after(edit) : after(edit) - before(edit)),
      ...edit.kept.flatMap(({ child, perDish }) =>
        change(
          edit.parent,
          child,
          edit.modified
            ? decimalToThousandths(extraQuantityFor(perDish, edit.quantity, child.priceQuantity))
            : decimalToThousandths(extraQuantityFor(perDish, edit.quantity, child.priceQuantity)) -
                (child.ticket?.firedQuantity ?? 0),
        ),
      ),
    ]),
  };
}
/**
 * Count a write on the order's revision only when it changed something, and answer the revision the
 * order is at after it: `copy` is the one {@link requireEditableOrder} matched in this transaction.
 * While card money of the order is unresolved ({@link refusePaymentInFlight}) a write is refused
 * unless `uncharged` says it changed nothing the bill charges, and one that changes nothing is
 * refused too.
 */
export async function countEdit(
  tx: Transaction,
  orderId: string,
  copy: number,
  changed: boolean,
  uncharged: boolean,
): Promise<number> {
  if (!changed) {
    await refusePaymentInFlight(tx, [orderId]);
    return copy;
  }
  if (uncharged) await bumpRevisionKeepingPayment(tx, [orderId]);
  else await bumpRevision(tx, [orderId]);
  return copy + 1;
}
/**
 * The dishes `lineNos` names as the rest of `first`'s Sent row: each named once, not `first`, a
 * dish line of the order and the same dish as `first`, else `management.request_invalid`.
 */
export function rowPortions(
  order: EditableOrder,
  first: EditableParent,
  lineNos: unknown,
): EditableParent[] {
  const refused = () => new AppError("management.request_invalid", { field: "portionLineNos" });
  if (!Array.isArray(lineNos)) throw refused();
  if (lineNos.length === 0) return [];
  const byLineNo = new Map<number, EditableParent>();
  for (const candidate of order.parents)
    if (!byLineNo.has(candidate.lineNo)) byLineNo.set(candidate.lineNo, candidate);
  let firstKey: string | undefined;
  const seen = new Set<number>([first.lineNo]);
  return lineNos.map((lineNo: unknown) => {
    if (typeof lineNo !== "number" || !Number.isInteger(lineNo) || seen.has(lineNo)) {
      throw refused();
    }
    seen.add(lineNo);
    const dish = byLineNo.get(lineNo);
    if (dish === undefined || sameDishKey(dish) !== (firstKey ??= sameDishKey(first))) {
      throw refused();
    }
    return dish;
  });
}
/**
 * What every dish of one Sent row must share, as the server checks it: product, offer, note, a
 * custom item's name and price before any comp, options answer and extras, by value, so neither
 * key order nor list order tells them apart.
 */
function sameDishKey(dish: EditableParent): string {
  return canonicalJson({
    productId: dish.productId ?? null,
    menuItemId: dish.menuItemId ?? null,
    note: dish.note,
    ...(dish.custom
      ? { name: dish.name, unitPriceGross: dish.listUnitPriceGross ?? dish.unitPriceGross }
      : {}),
    options: dish.optionSnapshots.map(canonicalJson).sort(),
    extras: dish.children
      .map((child) =>
        canonicalJson({
          listId: child.extraListId ?? null,
          productId: child.productId ?? null,
          perDish: perDishExtraPicks(child.quantity, dish.quantity, child.priceQuantity),
        }),
      )
      .sort(),
  });
}
/**
 * How much a row's requested `total` raises it: a whole number not below the dishes' total now,
 * else `management.request_invalid` (`quantity`).
 */
export function rowRise(total: unknown, row: EditableParent[]): Decimal {
  const refused = () => new AppError("management.request_invalid", { field: "quantity" });
  if (typeof total !== "string" || !/^\d+$/.test(total)) throw refused();
  const now = row.reduce((sum, dish) => addDecimal(sum, dish.quantity), decimal("0"));
  const rise = subtractDecimal(decimal(total), now);
  if (compareDecimal(rise, decimal("0")) < 0) throw refused();
  return rise;
}
