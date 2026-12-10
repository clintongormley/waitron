import { eq } from "drizzle-orm";
import {
  correctionTargetFor,
  latestVersionOf,
  previewCorrectionAmounts,
  type CorrectionPreview,
} from "@waitron/core";
import { sales, workingOrderLines, workingOrders, type Transaction } from "@waitron/db";
import type { FiscalBackend, TrustedClock, TrustedReading } from "@waitron/fiscal";
import { holds, readPersonAuthority } from "@waitron/identity";
import { staffPresentationName } from "@waitron/menu";
import {
  AppError,
  cancelRefundShare,
  centsToDecimal,
  decimal,
  decimalToCents,
  decimalToThousandths,
  thousandthsToDecimal,
  type Decimal,
  type SaleId,
} from "@waitron/shared";
import { readBillEditState, requireBillEditors } from "./bill-editing.js";
import { readHeld, stillOwedOf } from "./bill-payment-rows.js";
import {
  filedSharesOf,
  isFree,
  isLastPaidDish,
  pairFiling,
  readBillFiling,
  shareHoldersIn,
} from "./cancellation-refund-value.js";
import { correctionTargetLines } from "./cancelled-lines.js";
import { AS_ADMITTED } from "./invoice-correction-legs.js";
import { unservedDishes, type UnservedBillDish } from "./meal-end.js";
import type { BillEditExpected } from "./order-drafts.js";
import { fingerprint, readBillsOfParties, requireOpenParty, type FamilyBill } from "./parties.js";
import { billOwes } from "./party-close.js";
import { readIssuedSales } from "./sale-due.js";
import { handedOver, servedOrCharged } from "./served-dishes.js";
import { readInvoiceNumbers } from "./stored-order-lines.js";
import { refuseBillPaymentInFlight } from "./till-sale.js";
import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import "./errors.js";

/** An unserved dish coming off a bill with a receipt. */
export interface DishComingOff extends UnservedBillDish {
  /** What the bill falls by for it, its extras included: a set menu's price is on the menu's first
   * dish. The dishes' amounts sum to the correction's `gross`. */
  amount: Decimal;
  /** It comes off service only: its set menu had a dish served, so the menu stays whole. */
  chargeKept: boolean;
}

export interface ComingOffReceipt {
  /** In line order. */
  dishes: DishComingOff[];
  /** What to file against the receipt, as `previewCorrectionAmounts` takes it: cents by line of the
   * invoice a correction is filed against. Null when nothing is to be filed. */
  correction: { gross: Decimal; lineAmounts: Record<string, number> } | null;
}

/** What closing the bill without payment takes off its receipt `saleId`, the sale the bill issued. */
export async function comingOffReceipt(
  tx: Transaction,
  billId: string,
  saleId: SaleId,
): Promise<ComingOffReceipt> {
  const unserved = (await handedOver(tx, billId)) ? [] : await unservedDishes(tx, billId);
  if (unserved.length === 0) return { dishes: [], correction: null };
  const read = await readBillFiling(tx, billId, saleId);
  // A payment on account taken off has no line on the bill, so it would stop the rest pairing.
  const filing = { ...read, filed: read.filed.filter((row) => row.advanceRole !== "deduction") };
  const pairs = pairFiling(filing);
  const lines = new Map(filing.stored.map((line) => [line.id, line]));
  const menuOf = (lineId: string) => {
    const line = lines.get(lineId)!;
    return (line.parentLineId === null ? line : lines.get(line.parentLineId)!).setMenuLineId;
  };
  const staying = new Set((await servedOrCharged(tx, billId)).map(({ lineId }) => menuOf(lineId)));

  const dishes = unserved.map((dish) => {
    const menuId = menuOf(dish.lineId);
    return { ...dish, menuId, amount: 0, chargeKept: menuId !== null && staying.has(menuId) };
  });
  const leaving = dishes.filter((dish) => !dish.chargeKept);
  const off = new Map(
    leaving.map((dish) => [dish.lineId, decimalToThousandths(decimal(dish.quantity))]),
  );
  for (const { menuId } of leaving)
    if (menuId !== null) off.set(menuId, lines.get(menuId)!.quantity);
  const { paid } = await shareHoldersIn(tx, filing);
  // A dish cancelled earlier with its charge kept is still charged, so it is not counted as gone.
  const everything = isLastPaidDish(
    paid.map(({ line }) => ({ line, cancelled: 0 })),
    off,
  );
  const charged = (lineId: string) => everything || !isFree(lines.get(lineId)!);

  const taken = new Map<string, number>();
  const take = (dish: { amount: number }, rowId: string, cents: number) => {
    taken.set(rowId, (taken.get(rowId) ?? 0) + cents);
    dish.amount += cents;
  };
  const sharesOf = (lineId: string) => filedSharesOf(filing, pairs, lineId) ?? unusable();
  const firstOfMenu = new Map<string, (typeof dishes)[number]>();
  for (const dish of leaving) {
    const { lineId, menuId } = dish;
    if (menuId !== null && charged(menuId) && !firstOfMenu.has(menuId)) {
      firstOfMenu.set(menuId, dish);
      for (const { rowId, gross } of sharesOf(menuId)) take(dish, rowId, gross);
    }
    const first = menuId === null ? undefined : firstOfMenu.get(menuId);
    const { quantity } = lines.get(lineId)!;
    const before = thousandthsToDecimal(quantity - off.get(lineId)!);
    for (const { rowId, gross, setMenuPart } of sharesOf(lineId)) {
      if (first !== undefined) take(first, rowId, setMenuPart);
      if (!charged(lineId)) continue;
      const sold = {
        quantity: thousandthsToDecimal(quantity),
        gross: centsToDecimal(gross - setMenuPart),
      };
      take(dish, rowId, decimalToCents(cancelRefundShare(sold, before, dish.quantity)));
    }
  }
  if (everything) {
    // A free dish that was served may hold part of the price: it goes with the paid dishes.
    const paidIds = new Set(paid.map(({ line }) => line.id));
    const first = leaving.find(
      ({ lineId, menuId }) => paidIds.has(lineId) || (menuId !== null && paidIds.has(menuId)),
    )!;
    for (const row of filing.filed)
      take(first, row.id, (row.lineGross ?? unusable()) - (taken.get(row.id) ?? 0));
  }

  const { toLine } = await correctionTargetLines(tx, saleId);
  const lineAmounts: Record<string, number> = {};
  let total = 0;
  for (const [rowId, cents] of taken) {
    if (cents === 0) continue;
    lineAmounts[toLine(rowId) ?? unusable()] = cents;
    total += cents;
  }
  return {
    dishes: dishes.map(({ lineId, dishName, quantity, released, amount, chargeKept }) => ({
      lineId,
      dishName,
      quantity,
      released,
      amount: centsToDecimal(amount),
      chargeKept,
    })),
    correction: total === 0 ? null : { gross: centsToDecimal(total), lineAmounts },
  };
}

function unusable(): never {
  throw new AppError("sale.correction_history_unusable", {});
}

export interface CloseDish {
  lineId: string;
  name: string;
  quantity: string;
  amount: Decimal;
  /** An unserved dish that comes off service only ({@link DishComingOff.chargeKept}). */
  chargeKept: boolean;
}

export interface CloseGroup {
  total: Decimal;
  dishes: CloseDish[];
}

export type CloseRight = "sale.void" | "sale.rectify";
export type CloseRefusal = "bill.served_dishes_paid" | "bill.advance_on_receipt";

/** What the Close without paying window shows. */
export interface CloseWithoutPayingView {
  /** `cancel` when nothing on the bill counts as served. */
  ending: "unpaid" | "cancel";
  receipt: { number: string; issuedAt: string };
  /** A set menu that stays has its whole price, supplements and extras on its own row. */
  served: CloseGroup;
  sent: CloseGroup;
  held: CloseGroup;
  /** What each payment has kept, tips aside, payments on account included. */
  payments: { method: string; amount: Decimal }[];
  paid: Decimal;
  /** Served less paid: below zero when more was paid than the served dishes cost. */
  unpaid: Decimal;
  correctedReceiptPrints: boolean;
  /** The rights closing needs that the person lacks. */
  needs: CloseRight[];
  refusal: { code: CloseRefusal } | null;
  /** Changes when anything above but `needs` and the line ids does, or the invoice's customer. */
  shown: string;
}

export interface PreparedClose {
  view: CloseWithoutPayingView;
  partyId: string;
  bill: FamilyBill;
  /** The party's bills. */
  bills: FamilyBill[];
  saleId: SaleId;
  reading: TrustedReading;
  coming: ComingOffReceipt;
  /** The corrective to file; null when none is. */
  preview: CorrectionPreview | null;
}

/**
 * Every check and figure of closing the bill `billId` without payment, up to its first write; it
 * only reads. `expectedEdits` is the bill's edit state as the till holds it, left out by a read.
 */
export async function prepareCloseWithoutPaying(
  tx: Transaction,
  deps: { admission: TradingAdmission; backend: FiscalBackend; clock: TrustedClock },
  cfg: DeviceRequestConfig,
  billId: string,
  operatorId: string,
  expectedEdits?: BillEditExpected[],
): Promise<PreparedClose> {
  await requireEconomicWrite(tx, cfg, deps.admission);
  const reading = deps.clock.now();
  await deps.backend.refuseUntilRecordable(tx, reading);
  const [order] = await tx
    .select({ partyId: workingOrders.partyId })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  if (order === undefined) throw new AppError("tab.not_open", { tabId: billId });
  const { partyId } = order;
  if (partyId === null) throw new AppError("bill.not_at_table", { workingOrderId: billId });
  const bills = (await readBillsOfParties(tx, [partyId])).get(partyId)!;
  const bill = bills.find((row) => row.workingOrderId === billId)!;
  if (!billOwes(bill)) throw new AppError("bill.nothing_outstanding", { workingOrderId: billId });
  await requireOpenParty(tx, partyId);
  if (bill.fromCopy) throw new AppError("copied_bill.unanswered", { workingOrderId: billId });
  await requireBillEditors(
    tx,
    [billId],
    operatorId,
    expectedEdits ?? [await readBillEditState(tx, billId)],
  );
  await refuseBillPaymentInFlight(tx, billId, bill.status);
  const issued = (await readIssuedSales(tx, [billId])).get(billId);
  if (issued === undefined) throw new AppError("bill.not_issued", { workingOrderId: billId });
  const { saleId } = issued;

  const coming = await comingOffReceipt(tx, billId, saleId);
  const money = await readHeld(tx, [billId]);
  const kept = money.held.filter(
    ({ row, netApplied }) => row.state === "received" && decimalToCents(netApplied) > 0,
  );
  const onAccount = kept.filter(({ row }) => money.advances.payments.has(row.id));
  const paid = centsOf(kept.map(({ netApplied }) => netApplied));
  const off = coming.correction === null ? 0 : decimalToCents(coming.correction.gross);
  const unpaid = decimalToCents(stillOwedOf(money, billId, issued.amountDue)) - off;

  let preview: CorrectionPreview | null = null;
  let refusal: CloseRefusal | null = null;
  if (coming.correction !== null)
    try {
      preview = await previewCorrectionAmounts(
        tx,
        deps.backend,
        saleId,
        cfg.nodeId,
        coming.correction,
        AS_ADMITTED,
      );
    } catch (error) {
      if (
        onAccount.length === 0 ||
        !(error instanceof AppError) ||
        error.code !== "sale.correction_amount_invalid"
      )
        throw error;
      refusal = "bill.advance_on_receipt";
    }
  const served = await servedGroup(tx, billId, coming, unpaid + paid);
  const ending = served.dishes.length === 0 ? "cancel" : "unpaid";
  if (ending === "unpaid" && paid > 0 && unpaid <= 0) refusal = "bill.served_dishes_paid";
  if (refusal !== null) preview = null;

  const [receipt] = await tx
    .select({ issuedAt: sales.issuedAt })
    .from(sales)
    .where(eq(sales.id, saleId));
  const figures = {
    ending,
    receipt: {
      number: (await readInvoiceNumbers(tx, [saleId])).get(saleId)!,
      issuedAt: receipt!.issuedAt,
    },
    served,
    sent: comingOffGroup(coming.dishes.filter((dish) => dish.released)),
    held: comingOffGroup(coming.dishes.filter((dish) => !dish.released)),
    payments: kept.map(({ row, netApplied }) => ({ method: row.method, amount: netApplied })),
    paid: centsToDecimal(paid),
    unpaid: centsToDecimal(unpaid),
    correctedReceiptPrints: preview !== null,
    refusal: refusal === null ? null : { code: refusal },
  } satisfies Omit<CloseWithoutPayingView, "needs" | "shown">;
  const authority = await readPersonAuthority(tx, operatorId);
  const rights: CloseRight[] = preview === null ? ["sale.void"] : ["sale.void", "sale.rectify"];
  return {
    view: {
      ...figures,
      needs: rights.filter((right) => !holds(authority, right)),
      shown: fingerprint({
        ...figures,
        served: withoutIds(figures.served),
        sent: withoutIds(figures.sent),
        held: withoutIds(figures.held),
        customer: await invoiceCustomer(tx, saleId),
      }),
    },
    partyId,
    bill,
    bills,
    saleId,
    reading,
    coming,
    preview,
  };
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

const withoutIds = ({ total, dishes }: CloseGroup) => ({
  total,
  dishes: dishes.map(({ name, quantity, amount, chargeKept }) => ({
    name,
    quantity,
    amount,
    chargeKept,
  })),
});

/** The dishes that stay, at the bill's own prices. They can sum to less than `total` when a free dish
 * coming off holds part of the price on the receipt ({@link isFree}). */
async function servedGroup(
  tx: Transaction,
  billId: string,
  coming: ComingOffReceipt,
  total: number,
): Promise<CloseGroup> {
  const lines = await tx
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId));
  const byId = new Map(lines.map((line) => [line.id, line]));
  const off = new Map(coming.dishes.map((dish) => [dish.lineId, decimalToCents(dish.amount)]));
  // A set menu's dishes and their extras are charged on the menu's row.
  const charged = new Map<string, number>();
  for (const line of lines) {
    const dish = line.parentLineId === null ? line : byId.get(line.parentLineId)!;
    const row = dish.setMenuLineId ?? dish.id;
    charged.set(row, (charged.get(row) ?? 0) + line.lineTotal);
  }
  const rows: { lineId: string; name: string; quantity: string; cents: number }[] = [];
  const menus = new Set<string>();
  for (const { lineId, dishName, quantity } of await servedOrCharged(tx, billId)) {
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

/** The customer the newest version of the invoice `saleId` names. */
async function invoiceCustomer(tx: Transaction, saleId: SaleId) {
  const [customer] = await tx
    .select({
      taxId: sales.counterpartyTaxId,
      legalName: sales.counterpartyLegalName,
      countryCode: sales.counterpartyCountryCode,
      identifierType: sales.counterpartyIdentifierType,
      identifierCountryCode: sales.counterpartyIdentifierCountryCode,
      address: sales.counterpartyAddress,
    })
    .from(sales)
    .where(eq(sales.id, await latestVersionOf(tx, await correctionTargetFor(tx, saleId))));
  return customer!;
}
