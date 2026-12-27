import { eq, inArray, sql } from "drizzle-orm";
import {
  newId,
  insertInChunks,
  lineServiceCancellations,
  orderGroups,
  sales,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { correctionTargetFor, latestVersionOf, withIssuanceTransaction } from "@waitron/core";
import { dishesOffPrintedBill } from "@waitron/adjustments";
import { AppError, stringToThousandths, type SaleId } from "@waitron/shared";
import type { ClosedZoneConfirmation } from "@waitron/module";
import { refuseDiscountsCutDown } from "./bill-discounts-crystallise.js";
import { readBillEditState } from "./bill-editing.js";
import { readBillExcess } from "./bill-payment-rows.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { billReopenRefusal } from "./bill-reopen-state.js";
import { creditWholeInvoice, type IssuedInvoice } from "./cancel-credit.js";
import { copyAllergyWorkingTicks } from "./kitchen-allergy.js";
import { readSplitOrderLabel } from "./receipt-order.js";
import { dishKitchenItems } from "./dish-kitchen.js";
import { isStarted } from "./kitchen-ticket-state.js";
import {
  enqueueServiceCancellation,
  serviceCancellationFamilies,
  writeServiceCancellations,
} from "./line-service-cancel.js";
import { unservedDishes, type UnservedBillDish } from "./meal-end.js";
import type { BillEditExpected } from "./order-drafts.js";
import { adoptZone, moveBill, type MoveTarget, type OtherPartyRead } from "./move-bill.js";
import { bumpPartyRevision } from "./parties.js";
import { carryBillSetMenuCopies } from "./set-menu-bill.js";
import { carryOrderedPeriods } from "./ordered-periods.js";
import { atListPrice, giveDiscountsAgain, removedLineIds } from "./split-after-print-discounts.js";
import { carryReceivedPayments, refuseSplitMoney } from "./split-after-print-money.js";
import { soldElsewhere } from "./taken-over-correction.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import {
  abandonPlacedOrder,
  lockPlacedOrder,
  recordOrderCancelled,
  type BillRead,
} from "./working-order-counter.js";
import { createOpenOrder } from "./working-order-open.js";
import { handedOver, servedOrCharged } from "./served-dishes.js";
import { readInvoiceNumber } from "./stored-order-lines.js";
import { removeFromLine } from "./working-order-removal.js";
import { type TillSaleDeps } from "./working-order-context.js";
import type { TillSaleResult } from "./till-sale.js";
import "./errors.js";

/** `invoice`: the new bill's receipt, present when its payments covered it exactly, so it was
 * issued and the bill settled. */
export interface SplitAfterPrint {
  billId: string;
  correctiveNumber: string;
  invoice?: TillSaleResult;
}

/** `stopUnserved`: stop the bill's unserved dishes and leave them off the new bill. `mayStop`: the
 * device may stop them (`mayStopDishes`); without it the refusal's `canStop` is false. */
export interface UnservedStop {
  stopUnserved: boolean;
  mayStop: boolean;
}

const KEEP_UNSERVED: UnservedStop = { stopUnserved: false, mayStop: true };

/** A printed bill reopened: its new open bill and its party (null for a Counter order), the
 * corrective filed, and each dish's copy. */
export interface ReopenedBill extends Omit<SplitAfterPrint, "invoice"> {
  party: { id: string; revision: number } | null;
  /** Each dish of the printed bill, by id, to its copy on the new bill. */
  lineCopies: Map<string, string>;
  /** When the printed bill's meal had ended by ({@link mealEndOf}). */
  mealEndedBy: string;
}

/**
 * Credit a table's printed ticket in full and put copies of its dishes on a new open bill of the
 * same party, so each guest's dishes can be moved to their own bill and printed; the copies leave
 * out the dishes `stopUnserved` stops that the kitchen had not started, and those Close without
 * paying took off. A new bill its payments then cover exactly is issued and settled. Refuses in
 * the order the till offers the fix: the bill's state, then its money, then its unserved dishes.
 */
export async function splitAfterPrint(
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  id: string,
  operator: { personId: string; sessionId: string },
  stop = KEEP_UNSERVED,
): Promise<SplitAfterPrint> {
  return withIssuanceTransaction(deps.db, async (tx) => {
    const reopened = await reopenToSplitIn(tx, deps, cfg, id, operator, { stop });
    return reopenedAnswer(tx, deps, cfg, reopened, operator.personId);
  });
}

/** How a bill is reopened: `read` is the bill as the caller has read it in this transaction, when
 * it has; `placeNamed`, that the request names a table or the counter for the reopened bill. */
export interface ReopenOptions {
  read?: BillRead;
  stop?: UnservedStop;
  placeNamed?: boolean;
}

/** Reopen bill's refusals, which write nothing; answers the bill's party and ticket, and the
 * unserved dishes `stopUnserved` lets through. */
export async function refuseReopen(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "admission" | "backend">,
  cfg: DeviceRequestConfig,
  id: string,
  { read, stop = KEEP_UNSERVED, placeNamed = false }: ReopenOptions = {},
): Promise<{ partyId: string | null; invoice: IssuedInvoice; unserved: UnservedBillDish[] }> {
  const placed = await lockPlacedOrder(tx, deps, cfg, id, read);
  const refused = await refuseSplitBill(tx, id, placed.partyId, placed.invoice, placeNamed);
  await refuseSplitMoney(tx, id);
  // Where another box's receipt for the bill stands, dishes not marked served here do not stop it.
  const covered = placeNamed && tx.get(sql`select 1 where ${soldElsewhere(id)}`) !== undefined;
  return { ...refused, unserved: covered ? [] : await refuseUnservedDishes(tx, id, stop) };
}

/**
 * {@link splitAfterPrint} inside the caller's issuance transaction. The new bill, open, names the
 * printed one in `reopened_from` and holds copies of its dishes, so `authorizeReopenedCredit` files
 * the whole credit for the session's person without `sale.rectify`.
 */
export async function reopenToSplitIn(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  id: string,
  operator: { personId: string; sessionId: string },
  options: ReopenOptions = {},
): Promise<ReopenedBill> {
  const { partyId, invoice, unserved } = await refuseReopen(tx, deps, cfg, id, options);
  const closedOff = await dishesOffPrintedBill(tx, id);
  const opened = await openSplitBill(tx, cfg, id, partyId, invoice.id, closedOff);
  const started = await stopHeldDishes(tx, cfg, id, unserved);
  const correctiveId = await creditWholeInvoice(
    tx,
    deps,
    cfg,
    invoice,
    { reopenedBillId: opened.billId, tillSessionId: operator.sessionId },
    { reason: "other", personId: operator.personId },
  );
  await abandonPlacedOrder(tx, cfg, id);
  await carryReceivedPayments(tx, id, opened.billId);
  await takeOffCopies(tx, cfg, opened, unserved, started, closedOff, operator.personId);
  // An amount off cut down to what is left would give back money for dishes served; a discount
  // whose set menu is gone only puts its dishes back at full price.
  if (unserved.length > 0 && (await readBillExcess(tx, opened.billId)).excess !== undefined)
    await refuseDiscountsCutDown(tx, opened.billId);
  const party =
    partyId === null ? null : { id: partyId, revision: (await bumpPartyRevision(tx, partyId))! };
  await recordOrderCancelled(
    tx,
    deps,
    cfg,
    id,
    operator.personId,
    `Bill split after printing${opened.billNumber === null ? "" : ` to bill ${opened.billNumber}`}${unserved.length > 0 ? "; dishes not served were stopped" : ""}`,
  );
  return {
    billId: opened.billId,
    correctiveNumber: await readInvoiceNumber(tx, correctiveId),
    party,
    lineCopies: opened.lineCopies,
    mealEndedBy: await mealEndOf(tx, invoice.id),
  };
}

/** When the meal of the bill that issued `saleId` ended: the sale's operation date when it has one,
 * otherwise the moment it was issued. */
export async function mealEndOf(tx: Transaction, saleId: SaleId): Promise<string> {
  const [sale] = await tx
    .select({
      issuedAt: sales.issuedAt,
      offsetMinutes: sales.issuedOffsetMinutes,
      supplyDay: sales.supplyDay,
    })
    .from(sales)
    .where(eq(sales.id, saleId));
  if (sale!.supplyDay === null) return sale!.issuedAt;
  // Noon of that day at the issue's offset: a change of clocks since moves it by an hour at most,
  // still inside the day.
  return new Date(
    Date.parse(`${sale!.supplyDay}T12:00:00.000Z`) - sale!.offsetMinutes * 60_000,
  ).toISOString();
}

/** Where a reopened bill moves to, a table or the counter of a zone, with the party and the bills
 * the till read there. */
export interface ReopenDestination {
  to: MoveTarget;
  read: OtherPartyRead;
  expectedEdits: BillEditExpected[];
  zoneConfirmation?: ClosedZoneConfirmation;
}

/**
 * {@link reopenToSplitIn}, then {@link moveBill} of the new bill to `to`: a free table seats a new
 * party, a seated one takes it in, and the counter takes it as a Counter order. Only a bill
 * `leftUnpaidPartyClosed` admits is taken; any other table's bill is `management.request_invalid`
 * on `to`. The kitchen is not told of the move, through `kitchenBefore: null`: no "moved" slip
 * prints, and the departed party's kitchen note stays with it rather than joining the destination's.
 */
export async function reopenOnto(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  id: string,
  operator: { personId: string; sessionId: string },
  stop: UnservedStop,
  { to, read, expectedEdits, zoneConfirmation }: ReopenDestination,
): Promise<SplitAfterPrint> {
  const reopened = await reopenToSplitIn(tx, deps, cfg, id, operator, { stop, placeNamed: true });
  // A Counter order's copy is at the counter already: only its zone can change.
  if (reopened.party === null && "counter" in to) {
    const { zoneId } = to.counter;
    if (zoneId !== null)
      await adoptZone(tx, cfg, reopened.billId, zoneId, { takesOrders: true, zoneConfirmation });
    return reopenedAnswer(tx, deps, cfg, reopened, operator.personId);
  }
  await moveBill(
    tx,
    cfg,
    reopened.billId,
    to,
    {
      ...read,
      zoneConfirmation,
      operatorId: operator.personId,
      // The till cannot read the edit state of a bill that did not exist when it read.
      expectedEdits: [...expectedEdits, await readBillEditState(tx, reopened.billId)].sort(
        (a, b) => (a.billId < b.billId ? -1 : 1),
      ),
    },
    deps.attendance === undefined ? undefined : { recorder: deps.attendance, clock: deps.clock },
    { kitchenBefore: null },
    { partyId: reopened.party?.id ?? null },
  );
  return reopenedAnswer(tx, deps, cfg, reopened, operator.personId);
}

/** Issues and settles the reopened bill when its payments cover it exactly, and answers it. */
async function reopenedAnswer(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  { billId, correctiveNumber, mealEndedBy }: ReopenedBill,
  personId: string,
): Promise<SplitAfterPrint> {
  const invoice = await issueIfFullyPaid(tx, deps, cfg, billId, personId, {
    moneyMoved: true,
    datedByLatestAcceptance: true,
    mealEndedBy,
  });
  return { billId, correctiveNumber, ...(invoice === null ? {} : { invoice }) };
}

/** The bill's own refusals, ahead of its money's: each says why this bill cannot be reopened. */
async function refuseSplitBill(
  tx: Transaction,
  id: string,
  partyId: string | null,
  invoice: IssuedInvoice | undefined,
  placeNamed: boolean,
): Promise<{ partyId: string | null; invoice: IssuedInvoice }> {
  const place = placeNamed ? "named" : "unnamed";
  const refusal = await billReopenRefusal(tx, id, partyId, invoice?.id, place);
  if (refusal !== undefined) throw refusal;
  return { partyId, invoice: invoice! };
}

async function refuseUnservedDishes(
  tx: Transaction,
  id: string,
  { stopUnserved, mayStop }: UnservedStop,
): Promise<UnservedBillDish[]> {
  const dishes = await unservedDishes(tx, id);
  if (dishes.length === 0) return dishes;
  // The guest already took the food on a bill that was handed over.
  const canStop =
    mayStop && (await servedOrCharged(tx, id)).length > 0 && !(await handedOver(tx, id));
  if (!stopUnserved || !canStop)
    throw new AppError("bill.unserved_dishes", { workingOrderId: id, dishes, canStop });
  return dishes;
}

/**
 * Stops each unfired kitchen item of the unserved dishes, a dish's or an extra's, as a cancel of a
 * sent dish does; abandoning the bill voids every fired quantity still unserved, so each item is
 * corrected once. Answers each dish the kitchen had started, with its extras the kitchen had not.
 */
async function stopHeldDishes(
  tx: Transaction,
  cfg: DeviceRequestConfig,
  billId: string,
  unserved: readonly UnservedBillDish[],
): Promise<Map<string, string[]>> {
  const work = await dishKitchenItems(
    tx,
    unserved.map(({ lineId }) => lineId),
  );
  const unfired = new Map(
    [...work].map(([lineId, items]) => [lineId, items.filter((item) => item.firedAt === null)]),
  );
  const held = unserved.filter(({ lineId }) => (unfired.get(lineId)?.length ?? 0) > 0);
  if (held.length > 0) {
    const rows = await tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId));
    const rowById = new Map(rows.map((row) => [row.id, row]));
    const taken = held.map(({ lineId, quantity }) => ({
      dish: rowById.get(lineId)!,
      off: stringToThousandths(quantity),
    }));
    const priors = await tx
      .select()
      .from(lineServiceCancellations)
      .where(
        inArray(
          lineServiceCancellations.lineId,
          held.map(({ lineId }) => lineId),
        ),
      );
    const groups = await tx
      .select()
      .from(orderGroups)
      .where(
        inArray(
          orderGroups.id,
          taken.flatMap(({ dish }) => dish.groupId ?? []),
        ),
      );
    const groupById = new Map(groups.map((group) => [group.id, group]));
    await enqueueServiceCancellation(
      tx,
      cfg,
      billId,
      serviceCancellationFamilies(rows, taken, priors),
      unfired,
      undefined,
      { groupOf: (dish) => (dish.groupId === null ? undefined : groupById.get(dish.groupId)) },
    );
  }
  return new Map(
    unserved.flatMap(({ lineId }) => {
      const items = work.get(lineId) ?? [];
      if (!items.some((item) => isStarted(item.state))) return [];
      const unstarted = items.filter((item) => item.extra && !isStarted(item.state));
      return [[lineId, unstarted.map((item) => item.workingOrderLineId)] as const];
    }),
  );
}

/**
 * Takes the stopped quantities off the reopened bill's copies as Take off does on an open bill,
 * except a dish the kitchen had started, whose copy keeps its charge and loses each extra the
 * kitchen made apart from it and had not started. A dish with extras is one portion, served only
 * whole, so a started one is stopped whole and those extras come off whole, as Take off removes one.
 * The dishes Close without paying took off the printed bill (`closedOff`) come off whether started
 * or not.
 */
async function takeOffCopies(
  tx: Transaction,
  cfg: DeviceRequestConfig,
  opened: { billId: string; lineCopies: Map<string, string> },
  unserved: readonly UnservedBillDish[],
  started: ReadonlyMap<string, readonly string[]>,
  closedOff: ReadonlyMap<string, number>,
  operatorId: string,
): Promise<void> {
  const takeOff = async (lineId: string, quantity: number | null) => {
    const [copy] = await tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.id, opened.lineCopies.get(lineId)!));
    await removeFromLine(
      tx,
      cfg,
      opened.billId,
      {
        ...copy!,
        ticketItemId: null,
        firedAt: null,
        stationId: null,
        state: null,
        firedQuantity: 0,
      },
      quantity === copy!.quantity ? null : quantity,
      operatorId,
    );
  };
  const stopped = unserved.filter(({ lineId }) => !started.has(lineId));
  for (const extraId of [...started.values()].flat()) await takeOff(extraId, null);
  if (started.size > 0) {
    const rows = await tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, opened.billId));
    const rowById = new Map(rows.map((row) => [row.id, row]));
    const kept = unserved
      .filter(({ lineId }) => started.has(lineId))
      .map(({ lineId, quantity }) => ({
        dish: rowById.get(opened.lineCopies.get(lineId)!)!,
        off: stringToThousandths(quantity),
      }));
    const priors = await tx
      .select()
      .from(lineServiceCancellations)
      .where(
        inArray(
          lineServiceCancellations.lineId,
          kept.map(({ dish }) => dish.id),
        ),
      );
    await writeServiceCancellations(
      tx,
      serviceCancellationFamilies(rows, kept, priors),
      operatorId,
      true,
    );
  }
  for (const { lineId, quantity } of stopped) await takeOff(lineId, stringToThousandths(quantity));
  for (const [lineId, quantity] of closedOff) await takeOff(lineId, quantity);
}

/**
 * The customer the printed invoice `invoiceId`'s corrections are filed for, as its latest version
 * names them in the bill's `recipient*` columns; null when it names none. `saleId` is the invoice
 * corrected.
 */
export async function invoicedCustomer(
  tx: Transaction,
  invoiceId: SaleId,
): Promise<{ saleId: SaleId; recipient: Partial<typeof workingOrders.$inferInsert> | null }> {
  const saleId = await correctionTargetFor(tx, invoiceId);
  const [sale] = await tx
    .select({
      recipientTaxId: sales.counterpartyTaxId,
      recipientLegalName: sales.counterpartyLegalName,
      recipientAddress: sales.counterpartyAddress,
      recipientCountryCode: sales.counterpartyCountryCode,
      recipientIdentifierType: sales.counterpartyIdentifierType,
      recipientIdentifierCountryCode: sales.counterpartyIdentifierCountryCode,
    })
    .from(sales)
    .where(eq(sales.id, await latestVersionOf(tx, saleId)));
  return { saleId, recipient: sale!.recipientTaxId === null ? null : sale! };
}

/**
 * A new open bill of the party, made as Move dishes makes one, holding copies of the bill's dishes;
 * a full invoice for the printed invoice's customer, staged as the printed bill was, when it names
 * one.
 */
async function openSplitBill(
  tx: Transaction,
  cfg: DeviceRequestConfig,
  fromBillId: string,
  partyId: string | null,
  invoiceId: SaleId,
  closedOff: ReadonlyMap<string, number>,
): Promise<{ billId: string; billNumber: number | null; lineCopies: Map<string, string> }> {
  const [from] = await tx
    .select({
      receiptLocale: workingOrders.receiptLocale,
      invoiceDelivery: workingOrders.invoiceDelivery,
    })
    .from(workingOrders)
    .where(eq(workingOrders.id, fromBillId));
  const billId = newId();
  const { billNumber } = await createOpenOrder(
    tx,
    cfg,
    billId,
    [],
    await readSplitOrderLabel(tx, fromBillId),
    {
      partyId,
      existingService: true,
      copyServiceContextFrom: fromBillId,
      ...(from!.receiptLocale === null ? {} : { receiptLocale: from!.receiptLocale }),
    },
  );
  const { recipient } = await invoicedCustomer(tx, invoiceId);
  await tx
    .update(workingOrders)
    .set({
      reopenedFrom: fromBillId,
      ...(recipient === null
        ? {}
        : { invoiceType: "F1", ...recipient, invoiceDelivery: from!.invoiceDelivery }),
    })
    .where(eq(workingOrders.id, billId));
  const lineCopies = await copyBillDishes(tx, fromBillId, billId, closedOff);
  return { billId, billNumber, lineCopies };
}

/**
 * Copies every line of `fromBillId` onto `toBillId`, which holds none, at its list price, except a
 * line taken off the bill (`removedLineIds`), copied as it stands at no charge with no list price, with
 * whether its set menus were proven cheapest, holds the printed bill's comps and discounts on the
 * copies again ({@link giveDiscountsAgain}), but not on a line taken off, and answers each line's copy
 * by the original's id.
 * Kitchen state, print links and sale links stay with the originals. The dishes
 * Close without paying took off (`closedOff`, the quantity of each by line id) are copied too, for
 * the caller to take off, but not their service cancellations.
 */
export async function copyBillDishes(
  tx: Transaction,
  fromBillId: string,
  toBillId: string,
  closedOff: ReadonlyMap<string, number> = new Map(),
): Promise<Map<string, string>> {
  const rows = await tx
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, fromBillId))
    .orderBy(workingOrderLines.lineNo);
  const copyOf = new Map(rows.map((row) => [row.id, newId()]));
  const removed = await removedLineIds(tx, fromBillId);
  // The originals keep their cohorts, and `(cohort_id, cohort_ordinal)` is unique.
  const cohorts = new Map<string, string>();
  const cohortFor = (cohortId: string): string => {
    let copy = cohorts.get(cohortId);
    if (copy === undefined) cohorts.set(cohortId, (copy = newId()));
    return copy;
  };
  const copies = rows.map((row, index) => ({
    ...row,
    id: copyOf.get(row.id)!,
    workingOrderId: toBillId,
    lineNo: index + 1,
    parentLineId: row.parentLineId === null ? null : copyOf.get(row.parentLineId)!,
    setMenuLineId: row.setMenuLineId === null ? null : copyOf.get(row.setMenuLineId)!,
    splitFrom: row.splitFrom === null ? null : (copyOf.get(row.splitFrom) ?? row.splitFrom),
    cohortId: row.cohortId === null ? null : cohortFor(row.cohortId),
    ...atListPrice(row, removed),
  }));
  // A long bill takes several statements, and a row's set menu or dish must already be stored: a set
  // menu's row can come after its dishes.
  const pointedAtFirst = (row: (typeof copies)[number]) =>
    row.setMenuRole === "set_menu" ? 0 : row.parentLineId === null ? 1 : 2;
  await insertInChunks(
    tx,
    workingOrderLines,
    copies.sort((a, b) => pointedAtFirst(a) - pointedAtFirst(b)),
  );
  await carryBillSetMenuCopies(tx, fromBillId, toBillId);
  await carryOrderedPeriods(tx, fromBillId, toBillId);
  await giveDiscountsAgain(tx, fromBillId, toBillId, copyOf, closedOff, removed);
  const [from] = await tx
    .select({ setMenusExact: workingOrders.setMenusExact })
    .from(workingOrders)
    .where(eq(workingOrders.id, fromBillId));
  await tx
    .update(workingOrders)
    .set({ setMenusExact: from!.setMenusExact })
    .where(eq(workingOrders.id, toBillId));
  const cancellations = await tx
    .select({ cancellation: lineServiceCancellations })
    .from(lineServiceCancellations)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, lineServiceCancellations.lineId))
    .where(eq(workingOrderLines.workingOrderId, fromBillId));
  await insertInChunks(
    tx,
    lineServiceCancellations,
    cancellations.flatMap(({ cancellation }) => {
      // The close's are in the same row as the line's earlier ones.
      const quantity = cancellation.quantity - (closedOff.get(cancellation.lineId) ?? 0);
      return quantity === 0
        ? []
        : [{ ...cancellation, quantity, lineId: copyOf.get(cancellation.lineId)! }];
    }),
  );
  await copyAllergyWorkingTicks(
    tx,
    rows
      .filter((row) => row.parentLineId === null)
      .map((row) => ({
        from: row.id,
        to: copyOf.get(row.id)!,
      })),
    "split",
  );
  return copyOf;
}
