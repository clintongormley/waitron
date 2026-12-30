import {
  draftDishUnits,
  readStaffDishUnits,
  staffUnitColumns,
  type StaffUnit,
} from "./staff-unit-names.js";
import { and, eq, inArray } from "drizzle-orm";
import {
  BILL_CANCELLED_REASON,
  LEFT_WITHOUT_PAYING_REASON,
  lineGross,
  policySnapshotOf,
  recordAdjustment,
  type AdjustmentReason,
} from "@waitron/adjustments";
import {
  previewCorrectionAmounts,
  readCorrectionAdmission,
  type CorrectionPreview,
} from "@waitron/core";
import {
  menuItems,
  orderDrafts,
  printJobs,
  products,
  sales,
  units,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import type { TrustedReading } from "@waitron/fiscal";
import {
  holds,
  persons,
  readPersonAuthority,
  type Override,
  type PinAttempts,
} from "@waitron/identity";
import { staffPresentationName } from "@waitron/menu";
import {
  AppError,
  cancelRefundShare,
  centsToDecimal,
  decimal,
  decimalToCents,
  decimalToThousandths,
  sumDecimals,
  thousandthsToDecimal,
  type Decimal,
  type SaleId,
} from "@waitron/shared";
import { familyAt, familyOf, listValue, readRows, stageOf, type Row } from "./adjustment-rows.js";
import { reasonNameIn, voidTargetOf } from "./adjustments-apply.js";
import { approverOf } from "./approver-pin.js";
import { crystalliseBillDiscounts } from "./bill-discounts-crystallise.js";
import { readBillEditState, requireBillEditors } from "./bill-editing.js";
import { readHeld, stillOwedOf, stillOwedOnIssuedBill, tipsHeld } from "./bill-payment-rows.js";
import { latestHeldAcceptance } from "./bill-payment-settlement.js";
import { cancelPermission, readOrderInvoice } from "./cancel-credit.js";
import {
  filedFamilyOf,
  pairFiling,
  readBillFiling,
  readStored,
  type BillFiling,
} from "./cancellation-refund-value.js";
import { refuseWhileAdvanceCorrectionOpen } from "./bill-advances.js";
import { isCancelled } from "./cancelled-bill.js";
import { correctionTargetLines } from "./cancelled-lines.js";
import { cancelBill } from "./close-without-paying-cancel.js";
import { fileDishesOff, unprintedReceipt } from "./close-without-paying-filing.js";
import {
  dishesStaying,
  readCounterBill,
  refuseOtherKindOfRevision,
  refuseStaleRevision,
  type ClosingBill,
} from "./close-without-paying-counter.js";
import { readShownCorrectiveDelivery, type CorrectiveDelivery } from "./corrective-delivery.js";
import { dishKitchenItems, type DishKitchenItem } from "./dish-kitchen.js";
import { AS_ADMITTED } from "./invoice-correction-legs.js";
import type { InvoiceCorrectionDeps } from "./invoice-corrections.js";
import { readOrderInvoiceChoice } from "./invoice-selection.js";
import { pinnedAt } from "./issue-moment.js";
import { withoutMadeHere } from "./kitchen-ticket-corrections.js";
import { isStarted } from "./kitchen-ticket-state.js";
import { unservedDishes, type UnservedBillDish } from "./meal-end.js";
import { discardBillDraft, readDraftRound, type BillEditExpected } from "./order-drafts.js";
import {
  bumpPartyRevision,
  fingerprint,
  partyRevision,
  readBillsOfParties,
  requireOpenParty,
  runServiceCommand,
} from "./parties.js";
import { correctiveReceiptPrints, type CorrectionReceiptPrint } from "./partial-corrective.js";
import { leftUnservedByDayClose } from "./left-by-day-close.js";
import { owesBeforeSettlement } from "./party-close.js";
import { readOriginalReceiptPrint } from "./receipt-print.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { removedUnshared } from "./removed-unshared.js";
import { readIssuedSales } from "./sale-due.js";
import { handedOver, servedOrCharged, type ServedBillDish } from "./served-dishes.js";
import { invoicedCustomer } from "./split-after-print.js";
import { leaveSettledUnpaid, settledCloseMoney } from "./settled-departure.js";
import { readInvoiceNumbers, storedOrderTotal } from "./stored-order-lines.js";
import { refuseBillPaymentInFlight } from "./till-sale.js";
import { requireEconomicWrite } from "./trading-admission.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import {
  issueOwing,
  leaveUnpaid,
  type RecordedDeparture,
  type UnpaidDepartureDeps,
} from "./unpaid-departure.js";
import { takeUnservedDishesOff, type DishTakenOff } from "./unserved-dishes-off.js";
import { refusePendingItemsPayment } from "./working-order-edit-state.js";
import { holdCancellations } from "./working-order-removal.js";
import "./errors.js";

/** An unserved dish coming off a bill. */
export interface DishComingOff extends UnservedBillDish {
  /** What the bill falls by for it, its extras included: a set menu's price is on the menu's first
   * dish. */
  amount: Decimal;
  /** It comes off service only: its set menu had a dish served, so the menu stays whole. */
  chargeKept: boolean;
  /** On a bill with a receipt, the set menu whose own price is in `amount`. */
  menuLineId: string | null;
}

export interface ComingOffReceipt {
  /** In line order. */
  dishes: DishComingOff[];
  /** The sum of the dishes' amounts. */
  gross: Decimal;
  /** `gross` as `previewCorrectionAmounts` takes it: cents by line of the invoice a correction is
   * filed against. Null when the receipt's amounts are spread ({@link isSpread}). */
  lineAmounts: Record<string, number> | null;
  /** The bill's lines, in line order, and what of them {@link servedOrCharged} answers. */
  stored: BillFiling["stored"];
  served: ServedBillDish[];
}

/**
 * Whether the receipt files amounts its lines were not charged, because its dishes carry different
 * VAT rates: a set menu's price on its dishes (`shareSetMenus`), or the price paid shared with a dish
 * or an extra given free (`shareFreeItems`). A line in `removed` was taken off the bill, not given
 * free, and does not count.
 */
function isSpread({ stored, filed }: BillFiling, removed: ReadonlySet<string>): boolean {
  if (filed.some((row) => row.setMenuPart !== null)) return true;
  const rates = new Set(filed.filter((row) => row.lineGross !== 0).map((row) => row.vatRate));
  return (
    rates.size > 1 &&
    stored.some(
      (line) => !removed.has(line.id) && line.lineTotal === 0 && (line.listUnitPriceGross ?? 0) > 0,
    )
  );
}

/** What closing the bill without payment takes off its receipt `saleId`, the sale the bill issued. */
export async function comingOffReceipt(
  tx: Transaction,
  billId: string,
  saleId: SaleId,
): Promise<ComingOffReceipt> {
  const unserved = (await handedOver(tx, billId)) ? [] : await unservedDishes(tx, billId);
  const stored = await readStored(tx, billId);
  const served = await servedOrCharged(tx, billId);
  if (unserved.length === 0)
    return { dishes: [], gross: centsToDecimal(0), lineAmounts: {}, stored, served };
  const read = await readBillFiling(tx, billId, saleId, stored);
  // A payment on account taken off has no line on the bill, so it would stop the rest pairing.
  const filing = { ...read, filed: read.filed.filter((row) => row.advanceRole !== "deduction") };
  const pairs = pairFiling(filing);
  const spread = isSpread(filing, await removedUnshared(tx, billId, filing, pairs));
  const lines = new Map(stored.map((line) => [line.id, line]));
  const menuOf = (lineId: string) => {
    const line = lines.get(lineId)!;
    return (line.parentLineId === null ? line : lines.get(line.parentLineId)!).setMenuLineId;
  };
  const staying = new Set(served.map(({ lineId }) => menuOf(lineId)));

  const taken = new Map<string, number>();
  /** The cents `quantity` of the line and its extras come to, noted against their receipt rows. */
  const take = (lineId: string, quantity: string): number => {
    const charges = spread
      ? pairs.familyOf.get(lineId)!.map(({ id, lineTotal }) => ({ rowId: id, sold: lineTotal }))
      : (filedFamilyOf(filing, pairs, lineId) ?? unusable());
    const of = thousandthsToDecimal(lines.get(lineId)!.quantity);
    let total = 0;
    for (const { rowId, sold } of charges) {
      const value = { quantity: of, gross: centsToDecimal(sold) };
      const cents = decimalToCents(cancelRefundShare(value, "0", quantity));
      taken.set(rowId, (taken.get(rowId) ?? 0) + cents);
      total += cents;
    }
    return total;
  };
  const menusOff = new Set<string | null>();
  const dishes = unserved.map((dish) => {
    const menuId = menuOf(dish.lineId);
    const chargeKept = menuId !== null && staying.has(menuId);
    const menuLineId = chargeKept || menusOff.has(menuId) ? null : menuId;
    let cents = chargeKept ? 0 : take(dish.lineId, dish.quantity);
    if (menuLineId !== null) {
      menusOff.add(menuLineId);
      cents += take(menuLineId, thousandthsToDecimal(lines.get(menuLineId)!.quantity));
    }
    return { ...dish, amount: centsToDecimal(cents), chargeKept, menuLineId };
  });
  const gross = centsToDecimal(centsOf(dishes.map(({ amount }) => amount)));
  if (spread) return { dishes, gross, lineAmounts: null, stored, served };
  const { toLine } = await correctionTargetLines(tx, saleId);
  const lineAmounts: Record<string, number> = {};
  for (const [rowId, cents] of taken)
    if (cents !== 0) lineAmounts[toLine(rowId) ?? unusable()] = cents;
  return { dishes, gross, lineAmounts, stored, served };
}

function unusable(): never {
  throw new AppError("sale.correction_history_unusable", {});
}

export interface CloseDish extends Partial<StaffUnit> {
  /** Null for a row the bill does not hold: one closing it makes, or a dish saved on the bill and
   * not sent, which closing it discards. */
  lineId: string | null;
  name: string;
  quantity: string;
  /** Null for a dish saved and not sent: it was never priced on the bill. */
  amount: Decimal | null;
  /** An unserved dish that comes off service only ({@link DishComingOff.chargeKept}). */
  chargeKept: boolean;
}

export interface CloseGroup {
  total: Decimal;
  dishes: CloseDish[];
}

export type CloseRight = "sale.void" | "sale.rectify";
export type CloseRefusal =
  "bill.served_dishes_paid" | "bill.receipt_not_reducible" | "bill.payments_received";

/** What the Close without paying window shows. */
export interface CloseWithoutPayingView {
  /** `cancel` when nothing on the bill counts as served. */
  ending: "unpaid" | "cancel";
  /** `printedAt`: when its original receipt printed, null until it has. */
  receipt: { number: string; issuedAt: string; printedAt: string | null } | null;
  /** A set menu that stays has its whole price, supplements and extras on its own row. */
  served: CloseGroup;
  /** `cancelSlip`: a kitchen station has some of it, so the close sends its cancel slip. */
  sent: CloseGroup & { cancelSlip: boolean };
  /** `cancelSlip`: some of it is on HOLD paper, so the close sends a Hold Cancelled slip. */
  held: CloseGroup & { cancelSlip: boolean };
  /** What each payment has kept, tips aside; on a closed bill, its part of `paid` (a deferred payment has no row). */
  payments: { method: string; amount: Decimal }[];
  paid: Decimal;
  /** The tips the received payments still hold. */
  tips: Decimal;
  /** Served less paid: below zero when more was paid than the served dishes cost. */
  unpaid: Decimal;
  correctedReceiptPrints: boolean;
  /** The rights closing needs that the person lacks. */
  needs: CloseRight[];
  refusal: { code: CloseRefusal } | null;
  /** Changes when anything above but `needs`, the line ids and `printedAt` does, or the invoice's
   * customer, or, with no receipt yet, the receipt's language. */
  shown: string;
}

export type PreparedClose = {
  view: CloseWithoutPayingView;
  /** Null for a bill with no table. */
  partyId: string | null;
  /** The party's revision before any dish came off, which moves it; the bill's own with no party. */
  revision: number;
  /** The bill's own revision, read before any dish came off. */
  billRevision: number;
  bill: ClosingBill;
  reading: TrustedReading;
  /** Every right closing needs; a cancel needs exactly one. */
  rights: CloseRight[];
} & (CloseOnReceipt | CloseWithNoReceipt);

export interface CloseOnReceipt {
  saleId: SaleId;
  coming: ComingOffReceipt;
  cancelled: CancelledDish[];
  /** The corrective to file, null when none is, and the way a full invoice's goes, which must be read
   * before filing: a filed corrective changes the way the next one would go. */
  corrective: { preview: CorrectionPreview; delivery: CorrectiveDelivery | null } | null;
}

/** The unserved dishes are already off an open bill, and its discounts written when one was served;
 * a placed one keeps them. */
interface CloseWithNoReceipt {
  saleId: null;
  dishes: (CancelledDish & DishTakenOff)[];
}

/** One kind of bill's part of {@link prepareCloseWithoutPaying}. */
interface Worked<Close> {
  close: Close;
  figures: Omit<CloseWithoutPayingView, "payments" | "paid" | "tips" | "needs" | "shown">;
  customer: object | null;
  rights: CloseRight[];
}

/** What the bill's payments have kept, payments on account included, and the tips they still
 * hold. */
async function readPaid(tx: Transaction, billId: string) {
  const money = await readHeld(tx, [billId]);
  const kept = money.held.filter(
    ({ row, netApplied }) => row.state === "received" && decimalToCents(netApplied) > 0,
  );
  const onAccount = kept.some(({ row }) => money.advances.payments.has(row.id));
  return {
    money,
    kept: kept.map(({ row, netApplied }) => ({ method: row.method, amount: netApplied })),
    onAccount,
    paid: centsOf(kept.map(({ netApplied }) => netApplied)),
    tips: centsOf(tipsHeld(money.held)),
  };
}

type Paid = Awaited<ReturnType<typeof readPaid>> & { settledOwed?: number };

/**
 * The figures of closing the bill `billId` without payment, and the checks the read and the close
 * share after the caller's `requireEconomicWrite`. On an open bill with no receipt it takes the
 * unserved dishes off to find them, so a read undoes its transaction. `sent` is what a close was sent
 * with, the bill's edit state as the till holds it among it; a read leaves it out.
 */
export async function prepareCloseWithoutPaying(
  tx: Transaction,
  deps: CloseDeps,
  cfg: DeviceRequestConfig,
  billId: string,
  operatorId: string,
  sent?: Pick<
    CloseWithoutPayingRequest,
    "expectedEdits" | "expectedPartyRevision" | "expectedRevision"
  >,
): Promise<PreparedClose> {
  const reading = deps.clock.now();
  await deps.backend.refuseUntilRecordable(tx, reading);
  const [order] = await tx
    .select({ partyId: workingOrders.partyId, billRevision: workingOrders.revision })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  if (order === undefined) throw new AppError("tab.not_open", { tabId: billId });
  const { partyId, billRevision } = order;
  if (sent !== undefined) refuseOtherKindOfRevision(billId, { partyId, billRevision }, sent);
  if (await isReopenedIn(tx, partyId, billId))
    throw new AppError("bill.reopened", { workingOrderId: billId });
  const bills =
    partyId === null
      ? [await readCounterBill(tx, billId)]
      : (await readBillsOfParties(tx, [partyId])).get(partyId)!;
  const bill = bills.find((row) => row.workingOrderId === billId)!;
  // A bill the day close left unpaid can still be cancelled, its table freed or not.
  const byDayClose = await leftUnservedByDayClose(tx, billId, cfg.nodeId);
  const owing = byDayClose ? { ...bill, leftUnpaid: false } : bill;
  const settled = partyId === null ? undefined : await settledCloseMoney(tx, bill);
  const owes = settled !== undefined || (await owesBeforeSettlement(tx, billId, owing));
  if (!owes || (await isCancelled(tx, billId)))
    throw new AppError("bill.nothing_outstanding", { workingOrderId: billId });
  if (partyId !== null && !byDayClose) await requireOpenParty(tx, partyId);
  const revision = partyId === null ? billRevision : await partyRevision(tx, partyId);
  if (bill.fromCopy) throw new AppError("copied_bill.unanswered", { workingOrderId: billId });
  await requireBillEditors(
    tx,
    [billId],
    operatorId,
    sent?.expectedEdits.filter((edit) => edit.billId === billId) ?? [
      await readBillEditState(tx, billId),
    ],
  );
  await refuseBillPaymentInFlight(tx, billId, bill.status);
  const issued = (await readIssuedSales(tx, [billId])).get(billId);
  // Closed first, the bill could not take the correction, which would then never file.
  if (issued !== undefined) await refuseWhileAdvanceCorrectionOpen(tx, billId);
  const money = { ...(await readPaid(tx, billId)), ...settled };
  // A cancel opened from Find a bill does not go on to a refund.
  if (byDayClose && money.paid + money.tips > 0)
    throw new AppError("bill.payments_received", { workingOrderId: billId });
  // Taking unserved dishes off can remove their rows before the preview is assembled.
  const labels = sent
    ? new Map<string, StaffUnit>()
    : await readStaffDishUnits(
        tx,
        await tx
          .select({ id: workingOrderLines.id, ...staffUnitColumns })
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, billId)),
      );
  const saved = await savedDishes(tx, billId);
  const { close, customer, rights, ...worked } =
    issued === undefined
      ? await workOutWithNoReceipt(tx, cfg, bill, operatorId, money)
      : await workOutOnReceipt(tx, deps, cfg, billId, issued, money);
  const { held, receipt } = worked.figures;
  const figures = {
    ...worked.figures,
    held: { ...held, dishes: [...held.dishes, ...saved] },
    payments: money.kept,
    paid: centsToDecimal(money.paid),
    tips: centsToDecimal(money.tips),
  } satisfies Omit<CloseWithoutPayingView, "needs" | "shown">;
  const authority = await readPersonAuthority(tx, operatorId);
  for (const group of [figures.served, figures.sent, figures.held]) {
    for (const dish of group.dishes) {
      if (dish.lineId) Object.assign(dish, labels.get(dish.lineId));
    }
  }
  const unnamed = <Group extends CloseGroup>(group: Group) => ({
    ...group,
    dishes: group.dishes.map((dish) => {
      const row = { ...dish, lineId: null };
      delete row.unitName;
      delete row.hardwareUnit;
      return row;
    }),
  });
  return {
    view: {
      ...figures,
      needs: rights.filter((right) => !holds(authority, right)),
      shown: fingerprint({
        ...figures,
        receipt: receipt && { number: receipt.number, issuedAt: receipt.issuedAt },
        served: unnamed(figures.served),
        sent: unnamed(figures.sent),
        held: unnamed(figures.held),
        customer,
      }),
    },
    partyId,
    revision,
    billRevision,
    bill,
    reading,
    rights,
    ...close,
  };
}

/** Only reads. */
async function workOutOnReceipt(
  tx: Transaction,
  deps: CloseDeps,
  cfg: DeviceRequestConfig,
  billId: string,
  { saleId, amountDue }: { saleId: SaleId; amountDue: Decimal },
  { money, onAccount, paid, settledOwed }: Paid,
): Promise<Worked<CloseOnReceipt>> {
  const coming = await comingOffReceipt(tx, billId, saleId);
  const { gross, lineAmounts } = coming;
  const off = decimalToCents(gross);
  const unpaid = (settledOwed ?? decimalToCents(stillOwedOf(money, billId, amountDue))) - off;
  const served = servedGroup(coming, unpaid + paid);
  const ending = served.dishes.length === 0 ? "cancel" : "unpaid";

  let preview: CorrectionPreview | null = null;
  let refusal: CloseRefusal | null = null;
  const reduces = ending === "unpaid" && off > 0;
  if (reduces && lineAmounts === null) refusal = "bill.receipt_not_reducible";
  if (reduces && lineAmounts !== null)
    try {
      preview = await previewCorrectionAmounts(
        tx,
        deps.backend,
        saleId,
        cfg.nodeId,
        { gross, lineAmounts },
        AS_ADMITTED,
      );
    } catch (error) {
      if (
        !onAccount ||
        !(error instanceof AppError) ||
        error.code !== "sale.correction_amount_invalid"
      )
        throw error;
      refusal = "bill.receipt_not_reducible";
    }
  if (ending === "unpaid" && paid > 0 && unpaid <= 0) refusal = "bill.served_dishes_paid";
  if (ending === "cancel" && onAccount) refusal = "bill.payments_received";
  if (refusal !== null) preview = null;
  const filing =
    ending === "cancel" && refusal === null
      ? await readCorrectionAdmission(tx, deps.backend, saleId, cfg.nodeId)
      : preview;
  const fullInvoice = filing?.fullInvoice === true;
  const delivery = fullInvoice ? await readShownCorrectiveDelivery(tx, deps, cfg, saleId) : null;
  const cancelRight =
    ending === "cancel" ? await cancelPermission(tx, billId, { id: saleId }) : null;
  const filesReceiptCorrective =
    preview !== null || (refusal === null && cancelRight === "sale.rectify");
  const correctedReceiptPrints = fullInvoice
    ? delivery?.medium === "print"
    : filesReceiptCorrective && (await correctiveReceiptPrints(tx, cfg));
  const [receipt] = await tx
    .select({ issuedAt: sales.issuedAt })
    .from(sales)
    .where(eq(sales.id, saleId));
  const rows = coming.dishes.length === 0 ? [] : await readRows(tx, billId);
  const work = await dishKitchenItems(
    tx,
    coming.dishes.map(({ lineId }) => lineId),
  );
  return {
    close: {
      saleId,
      coming,
      cancelled: withRowsAndWork(rows, work, coming.dishes),
      corrective: preview && { preview, delivery },
    },
    figures: {
      ending,
      receipt: {
        number: (await readInvoiceNumbers(tx, [saleId])).get(saleId)!,
        issuedAt: receipt!.issuedAt,
        printedAt: await originalReceiptPrintedAt(tx, saleId),
      },
      served,
      ...comingOffGroups(coming.dishes, await cancelSlips(tx, billId, coming.dishes, rows, work)),
      unpaid: centsToDecimal(unpaid),
      correctedReceiptPrints,
      refusal: refusal && { code: refusal },
    },
    customer: (await invoicedCustomer(tx, saleId)).recipient,
    rights:
      cancelRight !== null
        ? [cancelRight]
        : preview === null
          ? ["sale.void"]
          : ["sale.void", "sale.rectify"],
  };
}

async function originalReceiptPrintedAt(tx: Transaction, saleId: string): Promise<string | null> {
  const original = await readOriginalReceiptPrint(tx, saleId);
  if (original.status !== "done") return null;
  const [job] = await tx
    .select({ deliveredAt: printJobs.deliveredAt })
    .from(printJobs)
    .where(eq(printJobs.id, original.jobId));
  return job!.deliveredAt;
}

/** Takes the unserved dishes off the bill and, when a dish was served, writes its discounts. A
 * placed bill keeps them ({@link dishesStaying}), so only when nothing on it was served. */
async function workOutWithNoReceipt(
  tx: Transaction,
  cfg: DeviceRequestConfig,
  { workingOrderId: billId, status }: ClosingBill,
  operatorId: string,
  { onAccount, paid, tips }: Paid,
): Promise<Worked<CloseWithNoReceipt>> {
  const unserved = (await handedOver(tx, billId)) ? [] : await unservedDishes(tx, billId);
  const stays = status !== "open" && unserved.length > 0;
  if (stays && (await servedOrCharged(tx, billId)).length > 0)
    throw new AppError("working_order.not_open", { workingOrderId: billId });
  const rows = await readRows(tx, billId);
  const before = new Set(rows.map(({ id }) => id));
  const work = await dishKitchenItems(
    tx,
    unserved.map(({ lineId }) => lineId),
  );
  const slips = await cancelSlips(tx, billId, unserved, rows, work);
  const taken = stays
    ? []
    : await takeUnservedDishesOff(tx, cfg, billId, unserved, operatorId, { rows, work });
  const ending = stays || (await servedOrCharged(tx, billId)).length === 0 ? "cancel" : "unpaid";
  const menusCounted = new Set<string>();
  const dishes = stays
    ? dishesStaying(rows, work, unserved)
    : taken.map((dish) => {
        const menuId = dish.family[0]!.setMenuLineId;
        // The report leaves a cancelled bill's lines out of sales, so a set menu's list value
        // counts on its first dish's Cancellations row.
        const first = ending === "cancel" && menuId !== null && !menusCounted.has(menuId);
        if (first) menusCounted.add(menuId);
        const menu = first ? rows.find(({ id }) => id === menuId) : undefined;
        return { ...dish, chargeKept: false, menuLineId: null, menu };
      });
  if (ending === "unpaid") await crystalliseBillDiscounts(tx, cfg, billId, { asked: true });
  // Not the lines' sum: a receipt row of several portions is rounded once.
  const total = stays ? 0 : decimalToCents(await storedOrderTotal(tx, billId));
  const unpaid = total - paid;
  const covered = ending === "unpaid" && paid > 0 && unpaid <= 0;
  const refusesMoney = onAccount || (status === "placed" && paid + tips > 0);
  const left =
    ending === "cancel"
      ? { dishes: [], stored: [], served: [] }
      : {
          dishes: [],
          stored: await readStored(tx, billId),
          served: await servedOrCharged(tx, billId),
        };
  const served = servedGroup(left, total);
  return {
    close: { saleId: null, dishes },
    figures: {
      ending,
      receipt: null,
      served: {
        ...served,
        dishes: served.dishes.map((dish) => ({
          ...dish,
          lineId: before.has(dish.lineId!) ? dish.lineId : null,
        })),
      },
      ...comingOffGroups(dishes, slips),
      unpaid: centsToDecimal(unpaid),
      correctedReceiptPrints: false,
      refusal:
        ending === "cancel" && refusesMoney
          ? { code: "bill.payments_received" }
          : covered
            ? { code: "bill.served_dishes_paid" }
            : null,
    },
    customer: (await readOrderInvoiceChoice(tx, billId))!,
    rights: ["sale.void"],
  };
}

/**
 * Whether taking the dishes off sends a cancel slip for those sent and a Hold Cancelled slip for
 * those held, from the bill's `rows` and the dishes' `work` before any comes off.
 */
async function cancelSlips(
  tx: Transaction,
  billId: string,
  dishes: readonly UnservedBillDish[],
  rows: readonly Row[],
  work: ReadonlyMap<string, DishKitchenItem[]>,
): Promise<{ sent: boolean; held: boolean }> {
  const sent = dishes
    .filter(({ released }) => released)
    .flatMap(({ lineId }) => work.get(lineId) ?? []);
  const held = dishes
    .filter(({ released }) => !released)
    .map(({ lineId }) => voidTargetOf(rows.find(({ id }) => id === lineId)!));
  return {
    sent: (await withoutMadeHere(tx, sent)).length > 0,
    held: (await holdCancellations(tx, billId, held, work)).length > 0,
  };
}

const comingOffGroups = (
  dishes: readonly DishComingOff[],
  slips: { sent: boolean; held: boolean },
) => ({
  sent: { ...comingOffGroup(dishes.filter(({ released }) => released)), cancelSlip: slips.sent },
  held: { ...comingOffGroup(dishes.filter(({ released }) => !released)), cancelSlip: slips.held },
});

/** The dishes saved on the bill and not sent, which closing it discards without billing. A bill
 * moved to the Counter keeps its saved order under the party it left, so the order names its party. */
async function savedDishes(tx: Transaction, billId: string): Promise<CloseDish[]> {
  const [open] = await tx
    .select({ partyId: orderDrafts.partyId })
    .from(orderDrafts)
    .where(and(eq(orderDrafts.billId, billId), eq(orderDrafts.state, "open")));
  if (open === undefined) return [];
  const draft = await readDraftRound(tx, open.partyId, billId);
  const lines = (draft?.lines ?? []).map(({ pricing }) => pricing);
  return (await nameDraftDishes(tx, lines)).map(({ variantName, ...dish }) => ({
    lineId: null,
    ...dish,
    name: staffPresentationName({ name: dish.name, variantName }),
    amount: null,
    chargeKept: false,
  }));
}

/** What each unsent line is called, with its amount; working out no price, it refuses none. */
export async function nameDraftDishes(
  tx: Transaction,
  lines: readonly { menuItemId: string; variantId?: string | null; quantity: string }[],
) {
  if (lines.length === 0) return [];
  const draftDishUnit = await draftDishUnits(tx);
  const offers = new Map(
    (
      await tx
        .select({ id: menuItems.id, name: products.name, unit: units })
        .from(menuItems)
        .innerJoin(products, eq(products.id, menuItems.productId))
        .leftJoin(units, eq(units.id, products.unitId))
        .where(inArray(menuItems.id, [...new Set(lines.map(({ menuItemId }) => menuItemId))]))
    ).map((row) => [row.id, row]),
  );
  const variantIds = [...new Set(lines.flatMap(({ variantId }) => variantId ?? []))];
  const variants = new Map(
    variantIds.length === 0
      ? []
      : (
          await tx
            .select({ id: products.id, name: products.name })
            .from(products)
            .where(inArray(products.id, variantIds))
        ).map((row) => [row.id, row]),
  );
  return lines.map((line) => ({
    name: offers.get(line.menuItemId)!.name,
    variantName: variants.get(line.variantId ?? "")?.name ?? null,
    ...draftDishUnit(offers.get(line.menuItemId)!.unit),
    quantity: thousandthsToDecimal(decimalToThousandths(decimal(line.quantity))),
  }));
}

const centsOf = (amounts: readonly Decimal[]) =>
  amounts.reduce((sum, amount) => sum + decimalToCents(amount), 0);

const comingOffGroup = (dishes: readonly DishComingOff[]): CloseGroup => ({
  total: centsToDecimal(centsOf(dishes.map(({ amount }) => amount))),
  dishes: dishes.map(({ lineId, dishName, quantity, amount, chargeKept }) => ({
    lineId,
    name: dishName,
    quantity,
    amount,
    chargeKept,
  })),
});

/** The dishes that stay, at the bill's own prices. */
function servedGroup(
  coming: Pick<ComingOffReceipt, "dishes" | "stored" | "served">,
  total: number,
): CloseGroup {
  const byId = new Map(coming.stored.map((line) => [line.id, line]));
  const off = new Map(coming.dishes.map((dish) => [dish.lineId, decimalToCents(dish.amount)]));
  // A set menu's dishes and their extras are charged on the menu's row.
  const charged = new Map<string, number>();
  for (const line of coming.stored) {
    const dish = line.parentLineId === null ? line : byId.get(line.parentLineId)!;
    const row = dish.setMenuLineId ?? dish.id;
    charged.set(row, (charged.get(row) ?? 0) + line.lineTotal);
  }
  const rows: { lineId: string; name: string; quantity: string; cents: number }[] = [];
  const menus = new Set<string>();
  for (const { lineId, dishName, quantity } of coming.served) {
    const line = byId.get(lineId)!;
    if (line.parentLineId !== null) continue;
    const menuId = line.setMenuLineId;
    if (menuId !== null && !menus.has(menuId)) {
      menus.add(menuId);
      const menu = byId.get(menuId)!;
      rows.push({
        lineId: menuId,
        name: staffPresentationName(menu),
        quantity: thousandthsToDecimal(menu.quantity),
        cents: charged.get(menuId)!,
      });
    }
    const cents = menuId === null ? charged.get(lineId)! - (off.get(lineId) ?? 0) : 0;
    rows.push({ lineId, name: dishName, quantity, cents });
  }
  return {
    total: centsToDecimal(total),
    dishes: rows.map(({ cents, ...row }) => ({
      ...row,
      amount: centsToDecimal(cents),
      chargeKept: false,
    })),
  };
}

export interface CloseWithoutPayingRequest {
  submissionId: string;
  ending: CloseWithoutPayingView["ending"];
  /** {@link CloseWithoutPayingView.shown} as the till read it. */
  shown: string;
  /** Sent for a bill at a table; `expectedRevision`, the bill's own, for one with none. */
  expectedPartyRevision?: number;
  expectedRevision?: number;
  /** The edit state of every bill of the party, or of the bill with none, as {@link leaveUnpaid}
   * takes it. */
  expectedEdits: BillEditExpected[];
  /** The one approver of every right the operator lacks. */
  override?: Override;
}

export type CloseDeps = UnpaidDepartureDeps & Pick<InvoiceCorrectionDeps, "invoiceEmailAvailable">;

/**
 * Closes the bill `billId` without payment, at most once per submission id: takes the dishes not
 * served off it, discards those not sent, and leaves the rest unpaid ({@link leaveUnpaid}; for a table's
 * closed bill {@link leaveSettledUnpaid}, which files nothing). A bill with a receipt files one corrective,
 * only when the dishes coming off are worth more than 0.00; one with none files one receipt, for the
 * dishes left. With nothing served, `cancel` cancels the whole bill instead ({@link cancelBill}).
 * `fallbackLocale` names the reason for an operator with no language of their own. The answer's
 * `state` is the party's, except that a cancel at a table answers `open` also when its table was freed;
 * a bill with no party answers `closed`, even one still waiting for a refund.
 * Its `receiptPrint` is {@link unprintedReceipt}'s, of the receipt or corrective this filed.
 */
export async function closeWithoutPaying(
  tx: Transaction,
  deps: CloseDeps,
  cfg: DeviceRequestConfig,
  billId: string,
  req: CloseWithoutPayingRequest,
  operator: { personId: string; sessionId: string; attempts: PinAttempts },
  fallbackLocale: string,
): Promise<{
  state: "open" | "closed";
  departures: RecordedDeparture[];
  receiptPrint?: CorrectionReceiptPrint;
}> {
  const { personId: operatorId, sessionId, attempts } = operator;
  const { override, shown, ending } = req;
  return runServiceCommand(
    tx,
    { kind: "bill", workingOrderId: billId },
    req.submissionId,
    "bill.close_without_paying",
    { billId, ending, shown, operatorId, approverId: override?.personId },
    async () => {
      await requireEconomicWrite(tx, cfg, deps.admission);
      const approved = (permission: CloseRight) =>
        approverOf(tx, { sessionId, permission, override }, attempts);
      const cancels = ending === "cancel";
      let approvedBy = cancels ? null : await approved("sale.void");
      const prepared = await prepareCloseWithoutPaying(
        tx,
        deps,
        cfg,
        billId,
        operatorId,
        req,
      ).catch(async (error: unknown) => {
        // A845 counts the PIN even when a payment stops us before we have a bill preview.
        if (
          cancels &&
          error instanceof AppError &&
          (error.code === "order.payment_in_flight" || error.code === "bill.refund_in_progress")
        ) {
          const invoice = await readOrderInvoice(tx, billId);
          if (invoice) await approved(await cancelPermission(tx, billId, invoice));
        }
        throw error;
      });
      const { view, partyId, bill, reading } = prepared;
      if (view.ending !== ending || view.shown !== shown)
        throw new AppError("bill.changed", { workingOrderId: billId });
      if (cancels && prepared.saleId !== null) approvedBy = await approved(prepared.rights[0]!);
      if (view.refusal !== null) throw new AppError(view.refusal.code, { workingOrderId: billId });
      refuseStaleRevision(billId, prepared, req);
      if (cancels) {
        await refusePendingItemsPayment(tx, [billId]);
        if (prepared.saleId === null) approvedBy = await approved(prepared.rights[0]!);
      }
      if (partyId !== null) await bumpPartyRevision(tx, partyId);
      const at = { ...deps, clock: pinnedAt(deps.clock, reading) };
      let filed: SaleId | null = null;
      if (prepared.saleId !== null && prepared.corrective !== null) {
        const { saleId, corrective } = prepared;
        approvedBy = (await approved("sale.rectify")) ?? approvedBy;
        const authz = { sessionId, override };
        filed = await fileDishesOff(tx, at, cfg, saleId, corrective, authz, operatorId);
      }
      const [actor] = await tx
        .select({ locale: persons.locale })
        .from(persons)
        .where(eq(persons.id, operatorId));
      const fixed = cancels ? BILL_CANCELLED_REASON : LEFT_WITHOUT_PAYING_REASON;
      const reason = reasonNameIn(fixed, actor!.locale, fallbackLocale);
      const dishes = prepared.saleId === null ? prepared.dishes : prepared.cancelled;
      await recordCancellations(tx, billId, dishes, fixed, { reason, operatorId, approvedBy });
      if (cancels) {
        await discardBillDraft(tx, billId, operatorId, deps.attendance);
        const authz = { sessionId, override };
        const credit = await cancelBill(tx, at, cfg, prepared, authz, operatorId, reason);
        return {
          state: partyId === null ? "closed" : "open",
          departures: [],
          ...(await unprintedReceipt(tx, cfg, credit)),
        };
      }
      const by = { operatorId, authorizedBy: approvedBy ?? operatorId };
      if (partyId !== null && bill.status === "settled") {
        const expectedPartyRevision = await partyRevision(tx, partyId);
        const asked = { ...req, billId, reason, expectedPartyRevision };
        return leaveSettledUnpaid(tx, deps.backend, cfg, partyId, asked, by, deps.log, deps);
      }
      const { saleId, amountDue: due } =
        prepared.saleId === null
          ? await issueOwing(
              tx,
              deps,
              cfg,
              bill,
              reading,
              operatorId,
              await latestHeldAcceptance(tx, billId),
            )
          : (await readIssuedSales(tx, [billId])).get(billId)!;
      const edit = await discardBillDraft(tx, billId, operatorId, deps.attendance);
      const left = await leaveUnpaid(tx, deps, cfg, {
        bill,
        saleId,
        issuedNow: prepared.saleId === null,
        due,
        owed: await stillOwedOnIssuedBill(tx, billId, due),
        partyId,
        expectedEdits: req.expectedEdits.map((sent) => (sent.billId === billId ? edit : sent)),
        reason,
        ...by,
        activityKey: `close-without-paying:${billId}:${req.submissionId}`,
        stopEveryDish: true,
      });
      // A bill with no receipt before files its first one, and no corrective.
      const receipt = prepared.saleId === null ? saleId : filed;
      return { ...left, ...(await unprintedReceipt(tx, cfg, receipt)) };
    },
  );
}

/** A dish coming off, with what its Cancellations row needs as it stood before. */
type CancelledDish = DishComingOff &
  Pick<DishTakenOff, "family" | "work"> & {
    /** The set menu whose list value its Cancellations row counts. */
    menu?: Row;
  };

/** The dishes of a bill with a receipt, with the bill's `rows` and their `work`. */
function withRowsAndWork(
  rows: readonly Row[],
  work: ReadonlyMap<string, DishKitchenItem[]>,
  dishes: readonly DishComingOff[],
): CancelledDish[] {
  return dishes.map((dish) => ({
    ...dish,
    family: familyOf(
      rows.find(({ id }) => id === dish.lineId)!,
      rows,
    ),
    work: work.get(dish.lineId) ?? [],
    menu: rows.find(({ id }) => id === dish.menuLineId),
  }));
}

/** One Cancellations row per dish coming off, for the reason `fixed`, named `by.reason`. */
async function recordCancellations(
  tx: Transaction,
  billId: string,
  dishes: readonly CancelledDish[],
  fixed: AdjustmentReason,
  by: { reason: string; operatorId: string; approvedBy: string | null },
): Promise<void> {
  for (const { lineId, dishName, quantity, amount, chargeKept, ...dish } of dishes) {
    const { family, work, menu } = dish;
    const line = family[0]!;
    const covered = familyAt(family, decimalToThousandths(decimal(quantity)));
    const charge = chargeKept
      ? sumDecimals(family.map((row) => lineGross(row, covered.get(row.id)!)))
      : amount;
    await recordAdjustment(tx, {
      workingOrderId: billId,
      line: {
        id: lineId,
        name: dishName,
        quantity: thousandthsToDecimal(line.quantity),
        listUnitPriceGross: centsToDecimal(line.list ?? line.unit),
        creditedTo: line.creditedTo,
        stage: stageOf(line),
      },
      quantity,
      reason: {
        id: fixed.id,
        name: by.reason,
        policy: policySnapshotOf(fixed, { maxBillComp: null }),
      },
      action: "cancel",
      percentBp: null,
      beforeAmount: charge,
      afterAmount: chargeKept ? charge : centsToDecimal(0),
      reduction: amount,
      nominalValue: sumDecimals([
        ...family.map((row) => listValue(row, covered.get(row.id)!)),
        ...(menu === undefined ? [] : [listValue(menu, menu.quantity)]),
      ]),
      requestedBy: by.operatorId,
      approvedBy: by.approvedBy,
      note: null,
      chargeKept,
      preparationStarted: work.some((item) => isStarted(item.state)),
    });
  }
}
