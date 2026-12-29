import { profileAllows } from "@waitron/layouts";
import {
  deductionLinesOf,
  readCorrectableLines,
  refuseCreditCorrection,
  type CorrectableLine,
} from "@waitron/core";
import { eq } from "drizzle-orm";
import { sales, workingOrders, type Transaction } from "@waitron/db";
import type { FiscalBackend, TrustedReading } from "@waitron/fiscal";
import {
  AppError,
  centsToDecimal,
  compareDecimal,
  decimal,
  decimalToCents,
  sumDecimals,
  type ErrorCode,
  thousandthsToDecimal,
  type Decimal,
  type SaleId,
  saleId as brandSaleId,
} from "@waitron/shared";
import { refusePlainRefundOfAdvance } from "./advance-taken-off.js";
import {
  ownOverpaid,
  readBillBalance,
  refundableOverpaid,
  type BillBalance,
} from "./bill-balance.js";
import type { RefundProviderFor } from "./bill-refunds.js";
import { filedLineUnit, type StaffUnit } from "./staff-unit-names.js";
import { cancelsAndFreeByLine, correctionTargetLines } from "./cancelled-lines.js";
import { advanceExcesses, closedBillMoney } from "./closed-bill-money.js";
import { assertTakesTender, type DeviceBinding } from "./device-session.js";
import {
  earlierPaymentHolding,
  refundIdsOn,
  standingDeductions,
  type PaymentSale,
} from "./correction-payments.js";
import { readInvoiceNumber } from "./stored-order-lines.js";
import { AS_ADMITTED, correctionOpenRefusal, openCorrectionOf } from "./invoice-correction-legs.js";
import {
  readCorrectableNow,
  readInvoiceCorrection,
  recordsNeedChecking,
  type InvoiceCorrectionDeps,
  type InvoiceCorrectionView,
} from "./invoice-corrections.js";
import { printerLookup, resolveDrawerAssignment } from "./receipt-print.js";
import { refuseUntilRefundable } from "./tender-refund-completion.js";
import { isPartPayment } from "./tender-refund-reservation.js";
import type { RefundableTender } from "./tender-refund-types.js";
import { capturesFor, sendsRefunds } from "./tender-refunds.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";

/** The code (and params) the write would answer. Params stay as the refusal carries them: some
 * codes' params hold lists (`give_back.paid_by_advance`'s invoice numbers). */
export interface WaitReason {
  code: ErrorCode;
  params?: Record<string, unknown>;
}

export interface Availability {
  available: boolean;
  reason: WaitReason | null;
}

export type GiveBackPurpose = "dishes" | "goodwill" | "extra";

export interface GiveBackLine extends Availability, Partial<StaffUnit> {
  id: string;
  descriptions: Record<string, string>;
  optionLabels?: string[];
  quantity: string;
  gross: string;
  /** Correct invoice's `left` where it can read the receipt (any refusal: `gross`), less the part
   * of `cancelled.back` no filed corrective paid (where the lines are read; otherwise all of it);
   * never below 0. A cancelled dish's line counts its extras' lines too. On a full invoice
   * `cancelled.owed` is at most `left`. */
  left: string;
  /** The cancels with Refund ticked on this dish, its priced extras included: a cancel's money is
   * owed for the dish and its extras together, so they are one selection. `waiting` is the part
   * of `back` a card refund still waits on the card company for. */
  cancelled: { quantity: string; owed: string; back: string; waiting: string } | null;
  /** The cancels on this dish whose money is not all given back yet: those a give-back of the
   * dish names, and the ones `fromCancel` must equal for the cancels' approval to cover it (D9). */
  cancelIds: string[];
  /** The cancelled dish's line this extra's line is given back with; such a line is never ticked
   * itself, and its `left` is counted on the dish's. */
  partOf: string | null;
  givenFree: boolean;
  /** This dish’s share of filed corrections, excluding cancellation refunds. */
  credited?: string;
  /** Exact amounts to add as portions are picked. */
  portionAmounts?: string[];
}

export interface GiveBackWay {
  /** `"cash"` is every cash payment together, `"outside_waitron"` a booking's payment given back by
   * some means Waitron has no part in; a card is its tender id. */
  way: string;
  last4: string | null;
  manual: boolean;
  moneyLeft: string;
  extraLeft: string;
  tipLeft?: string;
  pending: boolean;
  allowedHere: boolean;
  cashInstead?: Availability;
  reason: WaitReason | null;
}

export interface GiveBackView {
  lines: GiveBackLine[];
  ways: GiveBackWay[];
  /** Every way's `extraLeft` together, a closed bill's overpayment counted once though several
   * ways can each give it back. */
  extraPaid: string;
  /** Refund through the bill. Its total already includes any receipt overpayment. */
  billExtra?: {
    pending: boolean;
    workingOrderId: string;
    held: Decimal;
    /** A payment with its own receipt holds some of `overpaid`. */
    inAdvances: boolean;
    overpaid: Decimal;
    destinations: NonNullable<BillBalance["refundDestinations"]>["overpaid"];
  };
  underWay: InvoiceCorrectionView | null;
  /** The refunds this read counts; a press sends them back as `refundsSeen`. */
  refundIds: string[];
  choices: Record<GiveBackPurpose, Availability>;
  refundDestinations: Record<
    GiveBackPurpose,
    (Availability & { way: string; maximum: string; tipLeft?: string })[]
  >;
}

export interface GiveBackDeps {
  backend: FiscalBackend;
  admission: TradingAdmission;
  /** As the refund write looks a card's provider up; absent, no card reader refund can be sent. */
  refundProviderFor?: RefundProviderFor;
  /** Whether this box can send invoice email now; absent, it cannot. */
  invoiceEmailAvailable?: InvoiceCorrectionDeps["invoiceEmailAvailable"];
}

export interface GiveBackWaits {
  /** Stops every choice (cases 4–7). */
  all: WaitReason | null;
  /** Stops money that needs a corrective (cases 1 and 2; on a full invoice, also records that need
   * checking); null while `all` holds. */
  correction: WaitReason | null;
  /** Stops all payment money: a part payment's ticket Correct invoice cannot take, whose plain
   * refund the write refuses (cases 9 and 10); null while `all` holds. */
  money: WaitReason | null;
}

const ZERO = decimal("0.00");
const positive = (value: Decimal) => compareDecimal(value, ZERO) > 0;

export function reasonOf(error: AppError): WaitReason {
  return { code: error.code, params: { ...error.params } };
}

async function waitOf(check: () => Promise<unknown>): Promise<WaitReason | null> {
  try {
    await check();
    return null;
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return reasonOf(error);
  }
}

/** What makes a give-back on `saleId` wait now, from the checks the write runs, in its order;
 * `openCorrectionId` and `correctionWaiting` are what `openCorrectionOf` and
 * `readCorrectableNow` answered, `correctable` its correctable cents and `tenderId` a payment
 * still holding money. */
export async function giveBackWaits(
  tx: Transaction,
  deps: GiveBackDeps,
  cfg: DeviceRequestConfig,
  reading: TrustedReading,
  saleId: SaleId,
  read: {
    openCorrectionId: string | undefined;
    correctionWaiting: AppError | null;
    correctable: number;
    tenderId: string | undefined;
    /** `recordsNeedChecking`'s answer, read once however often it is asked. */
    recordsUnchecked: () => Promise<boolean>;
  },
): Promise<GiveBackWaits> {
  const all = await waitOf(async () => {
    await requireEconomicWrite(tx, cfg, deps.admission);
    if (read.openCorrectionId !== undefined)
      throw correctionOpenRefusal(saleId, read.openCorrectionId);
    await refuseUntilRefundable(tx, deps.backend, cfg.nodeId, reading);
  });
  if (all !== null) return { all, correction: null, money: null };
  const { tenderId } = read;
  const money =
    read.correctionWaiting === null &&
    tenderId !== undefined &&
    (await isPartPayment(tx, saleId)) &&
    (read.correctable === 0 || (await read.recordsUnchecked()))
      ? await waitOf(() => refusePlainRefundOfAdvance(tx, saleId, { tenderId }))
      : null;
  return {
    all,
    correction: read.correctionWaiting === null ? null : reasonOf(read.correctionWaiting),
    money,
  };
}

type WayMoney = Pick<GiveBackWay, "moneyLeft" | "extraLeft" | "pending" | "reason">;

/** Whether any payment money can go back now: only a way with no `reason` gives it; with none,
 * the reason of the first way still holding money, or none where no money is left at all. */
export function moneyAvailability(ways: readonly WayMoney[]): Availability {
  const usable = ways.filter((way) => way.reason === null);
  if (positive(sumDecimals(usable.map((way) => decimal(way.moneyLeft)))))
    return { available: true, reason: null };
  const held = ways.find((way) => way.reason !== null && positive(decimal(way.moneyLeft)));
  return { available: false, reason: held?.reason ?? null };
}

/** Whether `line` can be ticked now: never while no payment money can go back
 * ({@link moneyAvailability}), and while a corrective waits only for what its cancel still owes;
 * on a full invoice nothing on a line is open while a corrective waits. */
export function lineAvailability(
  line: Pick<GiveBackLine, "left" | "cancelled">,
  waits: GiveBackWaits,
  money: Availability,
  fullInvoice: boolean,
): Availability {
  if (waits.all !== null) return { available: false, reason: waits.all };
  if (!money.available) return money;
  if (waits.money !== null) return { available: false, reason: waits.money };
  const open =
    waits.correction === null ? line.left : fullInvoice ? "0.00" : (line.cancelled?.owed ?? "0.00");
  if (positive(decimal(open))) return { available: true, reason: null };
  return { available: false, reason: waits.correction };
}

/** Whether each choice can be used now, from the lines and ways already worked out. */
export function choiceAvailability(
  lines: readonly Availability[],
  ways: readonly WayMoney[],
  waits: GiveBackWaits,
): Record<GiveBackPurpose, Availability> {
  if (waits.all !== null) {
    const closed = { available: false, reason: waits.all };
    return { dishes: closed, goodwill: closed, extra: closed };
  }
  const money = moneyAvailability(ways);
  const waiting = waits.money ?? waits.correction;
  const dishes = lines.some((line) => line.available)
    ? { available: true, reason: null }
    : money.available
      ? { available: false, reason: waiting }
      : money;
  const goodwill = !money.available
    ? money
    : waiting !== null
      ? { available: false, reason: waiting }
      : { available: true, reason: null };
  const withExtra = ways.filter((way) => positive(decimal(way.extraLeft)));
  const extra = withExtra.some((way) => way.reason === null)
    ? { available: true, reason: null }
    : { available: false, reason: withExtra[0]?.reason ?? null };
  return { dishes, goodwill, extra };
}

/** Whether a payment's money goes back on the cash way: a guest's cash, and a booking's payment,
 * however the booking paid. */
export const onCashWay = (payment: { method: string }) => payment.method !== "card";

export const OUTSIDE_WAITRON = "outside_waitron";

/** Whether `way` is a card's tender id: any other way involves no card reader. */
export const isCardWay = (way: string) => way !== "cash" && way !== OUTSIDE_WAITRON;

export function tenderKind(tender: RefundableTender) {
  return onCashWay(tender) ? "cash" : tender.manual ? "hand-keyed-card" : "reader-card";
}

/** The refusal the preview answers for giving back `tender` on `device`, or null where it takes it. */
function refusedHere(
  device: DeviceBinding | null,
  kind: ReturnType<typeof tenderKind>,
): WaitReason | null {
  try {
    assertTakesTender(device, kind);
    return null;
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return reasonOf(error);
  }
}

/** The reader-card tenders of `refundable` whose capture's provider cannot send a refund (case 8),
 * as the refund write finds the capture and asks the provider. */
async function readersThatCannotRefund(
  tx: Transaction,
  deps: GiveBackDeps,
  refundable: readonly PaymentTender[],
): Promise<Set<string>> {
  const refused = new Set<string>();
  const readers = refundable.filter((row) => row.method === "card" && !row.manual);
  const captures = new Map<string, Awaited<ReturnType<typeof capturesFor>>>();
  for (const { saleId } of readers)
    if (!captures.has(saleId))
      captures.set(
        saleId,
        await capturesFor(
          tx,
          saleId,
          readers.filter((row) => row.saleId === saleId).map((row) => row.tenderId),
        ),
      );
  for (const reader of readers) {
    const capture = captures.get(reader.saleId)!.get(reader.tenderId);
    const provider =
      capture === undefined ? undefined : await deps.refundProviderFor?.(capture.provider);
    if (capture === undefined || !sendsRefunds(provider, capture.provider))
      refused.add(reader.tenderId);
  }
  return refused;
}

export type PaymentTender = RefundableTender & { saleId: string };

/** The reason a refund on each advance's payments of `paying` waits ({@link earlierPaymentHolding}),
 * by the advance's sale id, from `tenders`, the payments of `paying`; an advance missing holds
 * nothing back. */
export async function heldAdvanceSales(
  tx: Transaction,
  paying: readonly PaymentSale[],
  tenders: readonly PaymentTender[],
): Promise<Map<string, WaitReason>> {
  const held = new Map<string, WaitReason>();
  if (paying.every((sale) => sale.advance === undefined)) return held;
  const moneyLeft = (saleId: string) =>
    tenders
      .filter((tender) => tender.saleId === saleId)
      .reduce((total, tender) => total + decimalToCents(decimal(tender.appliedRemaining)), 0);
  for (const [at, sale] of paying.entries()) {
    if (sale.advance === undefined) continue;
    const holding = await earlierPaymentHolding(tx, paying, at, moneyLeft);
    if (holding === null) continue;
    held.set(
      sale.saleId,
      holding.invoiceNumber === undefined
        ? { code: "invoice_correction.own_money_left", params: { money: holding.money } }
        : { code: "invoice_correction.advance_money_left", params: holding },
    );
  }
  return held;
}

/** Whether `reason` holds a way back only for the order its payments are taken in, the money
 * still counting towards what can be given back. */
export function waitsForEarlierPayments(reason: WaitReason | null): boolean {
  return (
    reason?.code === "invoice_correction.own_money_left" ||
    reason?.code === "invoice_correction.advance_money_left"
  );
}

/** Each deposit waits until earlier sales are exhausted, even when it holds cash. */
export function receiptCashSources(payments: readonly PaymentTender[]) {
  const sources: PaymentTender[] = [];
  for (const id of new Set(payments.map((row) => row.saleId))) {
    const rows = payments.filter((row) => row.saleId === id);
    sources.push(...rows.filter(onCashWay));
    for (const row of rows.filter((row) => row.method === "card")) {
      if (row.cardOnly) return sources;
      if (row.returned) continue;
      if (row.pendingRefundId !== null) return sources.length ? sources : [row];
      sources.push(row);
    }
    const returned = rows.find((row) => row.returned);
    if (returned) return sources.length ? sources : [returned];
  }
  return sources;
}

/** Each way, and the reason it cannot be used on this device: its own `reason`, else the device's
 * refusal, as the preview checks them in that order. `held` holds a way back by the first of its
 * payments still holding money, which `refundable` lists in the order they are taken. A way's
 * extra is what its payments on `ownSaleId`, the sale an extra's refund is written on, hold in tips
 * and can give back of `overpaid`. */
function waysOf(
  refundable: readonly PaymentTender[],
  ownSaleId: string | undefined,
  device: DeviceBinding | null,
  cannotRefund: ReadonlySet<string>,
  cashRefusal: WaitReason | null,
  held: ReadonlyMap<string, WaitReason>,
  overpaid: number,
  combined = false,
) {
  let cash = combined ? receiptCashSources(refundable) : refundable.filter(onCashWay);
  const noDrawer = cashRefusal?.code === "drawer.no_printer" ? cashRefusal : null;
  if (combined) {
    // The write fills payments in order. Only offer the part before a blocked card.
    const blocked = cash.findIndex(
      (row) => row.method !== "cash" && (noDrawer !== null || row.pendingRefundId !== null),
    );
    if (blocked > 0) cash = cash.slice(0, blocked);
    if (noDrawer !== null && blocked !== 0) cashRefusal = null;
  }
  // Only a booking's payment is stored as `other`.
  const booked = refundable.filter((row) => row.method === "other");
  const groups = [
    ...(cash.length === 0 ? [] : [{ way: "cash", group: cash }]),
    ...(combined || booked.length === 0 ? [] : [{ way: OUTSIDE_WAITRON, group: booked }]),
    ...(combined ? [] : refundable)
      .filter((tender) => tender.method === "card")
      .map((tender) => ({ way: tender.tenderId, group: [tender] })),
  ];
  return groups.map(({ way, group }) => {
    const pending = group.find((tender) => tender.pendingRefundId !== null);
    const first = group[0]!;
    const outside = way === OUTSIDE_WAITRON;
    const refused = combined
      ? cashRefusal
      : outside
        ? null
        : refusedHere(device, tenderKind(first));
    const pendingReason: WaitReason | null =
      pending === undefined
        ? null
        : { code: "tender.refund_in_progress", params: { tenderId: pending.tenderId } };
    const heldReason =
      held.get(
        (group.find((tender) => positive(decimal(tender.appliedRemaining))) ?? first).saleId,
      ) ?? null;
    const reason: WaitReason | null = combined
      ? (pendingReason ?? cashRefusal)
      : (pendingReason ??
        (cannotRefund.has(first.tenderId)
          ? { code: "tender.refund_unavailable", params: { tenderId: first.tenderId } }
          : (heldReason ?? (first.method === "other" && !outside ? noDrawer : null))));
    const cashReason = pendingReason ?? cashRefusal ?? heldReason;
    const own = group.filter((tender) => tender.saleId === ownSaleId);
    const tipLeft = sumDecimals(own.map((tender) => decimal(tender.tipRemaining)));
    const overpaidHere = Math.min(
      overpaid,
      decimalToCents(sumDecimals(own.map((tender) => decimal(tender.appliedRemaining)))),
    );
    const view = {
      way,
      last4: first.last4,
      manual: !combined && first.manual,
      moneyLeft: sumDecimals(group.map((tender) => decimal(tender.appliedRemaining))),
      extraLeft: centsToDecimal(decimalToCents(tipLeft) + overpaidHere),
      ...(positive(tipLeft) && { tipLeft }),
      pending: pending !== undefined,
      allowedHere: refused === null,
      reason,
      ...(!combined && first.method === "card" && !first.cardOnly
        ? { cashInstead: { available: cashReason === null, reason: cashReason } }
        : {}),
    };
    return { way: view, here: reason ?? refused, overpaidHere, group };
  });
}

/** The refusal for Dishes that would be corrected while the receipt's closed bill is `overpaid`
 * cents over what it owes. The window shows it on Dishes unless a line's cancel still owes money, which
 * goes back with no correction, and on goodwill when no way holds all of it or when goodwill's
 * payment of a cancel still owed has no room beside it. */
export function overpaidFirstReason(overpaid: number): WaitReason {
  return { code: "give_back.overpaid_first", params: { money: centsToDecimal(overpaid) } };
}

function overpaidFirst(
  choices: Record<GiveBackPurpose, Availability>,
  overpaid: number,
  { owes, offered, goodwillBeside }: { owes: boolean; offered: number; goodwillBeside: boolean },
): Record<GiveBackPurpose, Availability> {
  if (overpaid === 0) return choices;
  const refused = { available: false, reason: overpaidFirstReason(overpaid) };
  return {
    ...choices,
    dishes: choices.dishes.available && !owes ? refused : choices.dishes,
    goodwill:
      choices.goodwill.available && (offered < overpaid || !goodwillBeside)
        ? refused
        : choices.goodwill,
  };
}

/** What the receipt `saleId`'s bill, closed, was paid over what it owes, in cents, read by
 * {@link closedBillMoney} as Finish table reads it; 0 for a bill not settled or not overpaid. */
async function closedOverpaidCents(
  tx: Transaction,
  saleId: SaleId,
  includeHeld: boolean,
): Promise<{
  overpaid: number;
  billExtra?: GiveBackView["billExtra"];
}> {
  const [bill] = await tx
    .select({ id: workingOrders.id, status: workingOrders.status, source: sales.source })
    .from(sales)
    .innerJoin(workingOrders, eq(workingOrders.id, sales.workingOrderId))
    .where(eq(sales.id, saleId));
  if (bill?.status !== "settled") return { overpaid: 0 };
  const overpaid = Math.max(0, -((await closedBillMoney(tx, [bill.id])).get(bill.id)?.owed ?? 0));
  if (!includeHeld) return { overpaid };
  const inAdvances = advanceExcesses(tx, bill.id).length > 0;
  if (bill.source !== "business_day_close" && !inAdvances) return { overpaid };
  const balance = await readBillBalance(tx, bill.id, { now: null });
  if (!(balance.dayClosed || inAdvances) || balance.saleId !== saleId) return { overpaid };
  const pending = balance.payments.some((payment) =>
    payment.refunds.some((refund) => refund.state === "pending"),
  );
  return {
    overpaid,
    billExtra: {
      workingOrderId: bill.id,
      held: centsToDecimal(decimalToCents(ownOverpaid(balance)) - overpaid),
      inAdvances,
      overpaid: pending ? balance.overpaid : refundableOverpaid(balance),
      pending,
      destinations: balance.refundDestinations?.overpaid ?? [],
    },
  };
}

/**
 * The cash a press on the cash way gives now, in cents: each sale's cash in `refundable`'s order,
 * up to and including the first sale whose other payments still hold money, since a later sale's
 * cash waits for those (DA7) and a press takes one way. The way's `moneyLeft` still counts it all.
 */
function cashGivenNow(refundable: readonly PaymentTender[]): number {
  let now = 0;
  for (const saleId of new Set(refundable.map((tender) => tender.saleId))) {
    const payments = refundable.filter((tender) => tender.saleId === saleId);
    for (const tender of payments)
      if (onCashWay(tender)) now += decimalToCents(decimal(tender.appliedRemaining));
    if (payments.some((tender) => !onCashWay(tender) && positive(decimal(tender.appliedRemaining))))
      break;
  }
  return now;
}

/**
 * `correctable`'s lines, each left as a press on it can give it back, and the reason of each line
 * an advance still standing paid for in full. The lines are read as a back-out reads them while
 * `paying` holds one (`readCorrectableNow`). A press the invoice's own payments cover backs nothing
 * out (`withBackOut`): the check of its leg on those payments (`checkLegFileable`), and File now's
 * filing with only that money back, read the lines less the advances' shares. So while the own
 * payments hold money, a line whose share is less than they hold shows only that share. Where
 * `correctionPaymentSales` left the standing advances out, `lines` are those shares already.
 */
async function pressableLines(
  tx: Transaction,
  deps: GiveBackDeps,
  cfg: DeviceRequestConfig,
  saleId: SaleId,
  correctable: Awaited<ReturnType<typeof readCorrectableNow>>,
): Promise<{ lines: CorrectableLine[] | null; paidFor: ReadonlyMap<string, WaitReason> }> {
  const { lines, paying, tenders } = correctable;
  const none = { lines, paidFor: new Map<string, WaitReason>() };
  if (lines === null) return none;
  const deductions = await deductionLinesOf(tx, saleId);
  if (deductions.length === 0) return none;
  const leftOut = !paying.some((sale) => sale.advance?.standing === true);
  const standing = new Set(
    (await standingDeductions(tx, saleId, deductions)).map((line) => line.advanceId),
  );
  if (standing.size === 0) return none;
  const own = tenders
    .filter((tender) => tender.saleId === paying[0]!.saleId)
    .reduce((total, tender) => total + decimalToCents(decimal(tender.appliedRemaining)), 0);
  if (own === 0 && !leftOut) return none;
  // The lines read the other way: the shares, or, where `lines` are those, the whole.
  const others = new Map(
    (await readCorrectableLines(tx, deps.backend, saleId, cfg.nodeId, AS_ADMITTED, leftOut)).map(
      (line) => [line.id, line.left],
    ),
  );
  const pressable = lines.map((line) => {
    const share = others.get(line.id) ?? line.left;
    return leftOut || decimalToCents(share) >= own ? line : { ...line, left: share };
  });
  const paidFor = new Map<string, WaitReason>();
  const covered = pressable.filter(
    (line, at) =>
      decimalToCents(line.left) === 0 && positive(leftOut ? others.get(line.id)! : lines[at]!.left),
  );
  if (covered.length > 0) {
    const reason = {
      code: "give_back.paid_by_advance" as const,
      params: {
        invoiceNumbers: await Promise.all(
          [...standing].map((id) => readInvoiceNumber(tx, brandSaleId(id))),
        ),
      },
    };
    for (const line of covered) paidFor.set(line.id, reason);
  }
  return { lines: pressable, paidFor };
}

/** The read, with what the routing works from beside it. */
interface GiveBackFacts {
  view: Omit<GiveBackView, "refundIds">;
  /** The sales whose payments the read counts. */
  paying: PaymentSale[];
  waits: GiveBackWaits;
  tenders: PaymentTender[];
  /** What Correct invoice could give back now, in cents, before the records are checked. */
  correctable: number;
  /** What a press on the cash way gives now, in cents ({@link cashGivenNow}). */
  cashNow: number;
  combinedTotal: number;
  /** What the receipt's closed bill was paid over what it owes, in cents ({@link closedOverpaidCents}). */
  overpaid: number;
  /** The receipt's payment money less what Correct invoice could give back now, in cents, before
   * the records are checked. */
  plainRoom: number;
  /** The part of each way's `extraLeft`, in cents, that is the closed bill's overpayment: given
   * back as payment money, with no correction. */
  overpaidOn: ReadonlyMap<string, number>;
  /** Whether the corrective is a full invoice's, which takes the cancels' money too. */
  fullInvoice: boolean;
  /** The cancels on each line whose money is not all given back yet. */
  cancelIds: ReadonlyMap<string, readonly string[]>;
  /** The lines a correction names for each ticked line: a cancelled dish's family, those of its
   * lines Correct invoice still holds money on. */
  namedFor: (lineId: string) => string[];
  lineValues: ReadonlyMap<string, { gross: Decimal; menu: Decimal; quantity: number }>;
  recordsUnchecked: () => Promise<boolean>;
}

export async function readFacts(
  tx: Transaction,
  deps: GiveBackDeps,
  cfg: DeviceRequestConfig,
  reading: TrustedReading,
  saleId: SaleId,
  device: DeviceBinding | null,
  {
    includeDishDetails = false,
    cashInstead = false,
    combined = false,
    eitherPayout = false,
  }: {
    includeDishDetails?: boolean;
    cashInstead?: boolean;
    combined?: boolean;
    eitherPayout?: boolean;
  } = {},
): Promise<GiveBackFacts> {
  await refuseCreditCorrection(tx, saleId);
  const correctable = await readCorrectableNow(tx, deps.backend, cfg, reading, saleId, () => false);
  const openCorrectionId = await openCorrectionOf(tx, saleId);
  let unchecked: Promise<boolean> | undefined;
  const recordsUnchecked = () => (unchecked ??= recordsNeedChecking(tx, deps.backend, cfg.nodeId));
  // A full invoice's money waits for the records rather than going back with no corrective.
  const recordsWait =
    correctable.waiting === null &&
    correctable.fullInvoice &&
    correctable.amounts.correctable > 0 &&
    (await recordsUnchecked());
  const waits = await giveBackWaits(tx, deps, cfg, reading, saleId, {
    recordsUnchecked,
    openCorrectionId,
    correctionWaiting: recordsWait
      ? new AppError("invoice_correction.chain_unsound", { saleId })
      : correctable.waiting,
    correctable: correctable.amounts.correctable,
    tenderId: correctable.tenders.find((row) => positive(decimal(row.appliedRemaining)))?.tenderId,
  });
  let cashRefusal = refusedHere(device, "cash");
  if (
    cashRefusal === null &&
    device !== null &&
    !profileAllows(device, "open-cash-drawer") &&
    correctable.tenders.some((row) => row.method !== "cash") &&
    (await resolveDrawerAssignment(printerLookup(tx, cfg.origin))) === undefined
  )
    cashRefusal = { code: "drawer.no_printer", params: { deviceId: cfg.origin.deviceId } };
  const { overpaid, billExtra } = await closedOverpaidCents(tx, saleId, eitherPayout);
  const plainRoom = correctable.amounts.refundable - correctable.amounts.correctable;
  const overpaidOffered = Math.min(overpaid, Math.max(0, plainRoom));
  const inputs = [
    correctable.paying[0]?.saleId,
    device,
    await readersThatCannotRefund(tx, deps, correctable.tenders),
    cashRefusal,
    await heldAdvanceSales(tx, correctable.paying, correctable.tenders),
    overpaidOffered,
  ] as const;
  let cashInputs = correctable.tenders;
  if (
    (combined || eitherPayout) &&
    correctable.paying.length > 1 &&
    (!correctable.amounts.correctable || (await recordsUnchecked()))
  )
    cashInputs = correctable.tenders.filter((row) => row.saleId === saleId);
  const waysHere = combined
    ? waysOf(cashInputs, ...inputs, true)
    : waysOf(correctable.tenders, ...inputs);
  const ways = waysHere.map(({ way }) =>
    cashInstead && way.cashInstead !== undefined
      ? { ...way, reason: way.cashInstead.reason, manual: false }
      : way,
  );
  // What this device can give back: a way it cannot use counts as held, with the preview's code.
  const usableHere = waysHere.map(({ way, here }) => ({
    ...way,
    reason:
      cashInstead && way.cashInstead !== undefined
        ? way.cashInstead.reason
        : eitherPayout && way.cashInstead?.available
          ? null
          : here,
  }));
  const money = moneyAvailability(usableHere);
  const invoice = await correctionTargetLines(tx, saleId, includeDishDetails);
  const { lines: filed, toLine } = invoice;
  if (filed.length === 0 && waits.correction?.code === "sale.correction_history_unusable")
    waits.correction = { code: "give_back.items_missing", params: {} };
  const { cancelled, cancelIds, members, partOf, free, filedBack, portionAmounts } =
    await cancelsAndFreeByLine(tx, saleId, toLine, {
      filedLegs: correctable.fullInvoice && correctable.lines !== null,
      includePortions: includeDishDetails,
    });
  const pressable = await pressableLines(tx, deps, cfg, saleId, correctable);
  const correctableById = new Map(pressable.lines?.map((line) => [line.id, line]));
  const grossOf = new Map(filed.map((line) => [line.id, line.lineGross ?? 0]));
  const leftOf = (id: string) =>
    decimalToCents(correctableById.get(id)?.left ?? centsToDecimal(grossOf.get(id) ?? 0));
  const familyOf = (id: string) => [...(members.get(id) ?? [id])];
  // A filed corrective's links never exceed what it took off the dish, which `left` already counts.
  const lines = filed.map((line) => {
    const cancel = cancelled.get(line.id);
    const dish = partOf.get(line.id);
    const rest =
      familyOf(line.id).reduce((total, id) => total + leftOf(id), 0) -
      decimalToCents(cancel?.back ?? ZERO) +
      (filedBack.get(line.id) ?? 0);
    const left = dish === undefined ? Math.max(0, rest) : 0;
    const optionLabels = line.optionSnapshots
      ?.map(({ labelName }) => Object.values(labelName)[0] ?? "")
      .filter(Boolean);
    const quantity = thousandthsToDecimal(line.quantity);
    const view = {
      id: line.id,
      descriptions: line.descriptions,
      ...(optionLabels?.length ? { optionLabels } : {}),
      quantity,
      ...filedLineUnit(line, quantity),
      gross: centsToDecimal(line.lineGross ?? 0),
      left: centsToDecimal(left),
      cancelled:
        cancel === undefined
          ? null
          : correctable.fullInvoice
            ? { ...cancel, owed: centsToDecimal(Math.min(decimalToCents(cancel.owed), left)) }
            : cancel,
      cancelIds: [...(cancelIds.get(line.id) ?? [])],
      partOf: dish ?? null,
      givenFree: free.has(line.id),
    };
    const checked =
      dish === undefined
        ? lineAvailability(view, waits, money, correctable.fullInvoice)
        : { available: false, reason: null };
    const availability =
      dish !== undefined || checked.available || checked.reason !== null
        ? checked
        : { available: false, reason: pressable.paidFor.get(line.id) ?? null };
    const amounts = portionAmounts.get(line.id);
    const corrected = correctableById.get(line.id);
    const credited =
      familyOf(line.id).reduce(
        (total, id) => total + decimalToCents(correctableById.get(id)?.credited ?? ZERO),
        0,
      ) - (filedBack.get(line.id) ?? 0);
    return {
      ...view,
      ...availability,
      ...(includeDishDetails && credited > 0 && !view.givenFree
        ? { credited: centsToDecimal(credited) }
        : {}),
      ...(amounts !== undefined &&
      availability.available &&
      cancel === undefined &&
      !view.givenFree &&
      corrected !== undefined
        ? { portionAmounts: amounts }
        : {}),
    };
  });
  const owed = lines.reduce(
    (sum, line) => sum + decimalToCents(decimal(line.cancelled?.owed ?? "0.00")),
    0,
  );
  const owes = owed > 0;
  // Goodwill on a simplified invoice first pays a cancel still owed, plainly: beside the whole
  // overpayment, that is more than the payments hold over what Correct invoice can take (the plan's
  // check on the extra).
  const goodwillBeside = overpaid === 0 || !owes || correctable.fullInvoice || plainRoom > overpaid;
  const payouts = eitherPayout
    ? [...waysOf(cashInputs, ...inputs, true), ...waysHere.filter(({ way }) => way.way !== "cash")]
    : [];
  function destinations(purpose: GiveBackPurpose) {
    return payouts.flatMap(({ way, here, overpaidHere }) => {
      const room = purpose === "extra" ? way.extraLeft : way.moneyLeft;
      if (!positive(decimal(room))) return [];
      const money = [{ ...way, reason: here }];
      const choices = choiceAvailability(lines, money, waits);
      if (!moneyAvailability(money).available) choices.dishes = moneyAvailability(money);
      const state = overpaidFirst(choices, overpaid, {
        owes,
        offered: overpaidHere,
        goodwillBeside,
      })[purpose];
      let maximum = room;
      if (purpose === "goodwill" && overpaid > 0) {
        const left = decimalToCents(decimal(room)) - overpaid;
        if (left <= 0 && state.available) return [];
        maximum = centsToDecimal(Math.max(0, left));
      }
      if (purpose === "dishes" && overpaid > 0)
        maximum = centsToDecimal(Math.min(owed, decimalToCents(decimal(room))));
      return [
        {
          way: way.way,
          maximum,
          ...state,
          ...(purpose === "extra" && way.tipLeft && { tipLeft: way.tipLeft }),
        },
      ];
    });
  }
  return {
    view: {
      lines,
      ways,
      ...(billExtra && { billExtra }),
      refundDestinations: {
        dishes: destinations("dishes"),
        goodwill: destinations("goodwill"),
        extra: destinations("extra"),
      },
      extraPaid: centsToDecimal(
        waysHere.reduce(
          (sum, { way, overpaidHere }) =>
            sum + decimalToCents(decimal(way.extraLeft)) - overpaidHere,
          Math.min(
            overpaidOffered,
            waysHere.reduce((sum, row) => sum + row.overpaidHere, 0),
          ),
        ),
      ),
      underWay:
        openCorrectionId === undefined
          ? null
          : await readInvoiceCorrection(tx, deps.backend, cfg, openCorrectionId),
      choices: overpaidFirst(choiceAvailability(lines, usableHere, waits), overpaid, {
        owes,
        offered: Math.max(0, ...waysHere.map((row) => row.overpaidHere)),
        goodwillBeside,
      }),
    },
    paying: correctable.paying,
    waits,
    tenders: combined ? (waysHere[0]?.group ?? []) : correctable.tenders,
    correctable: correctable.amounts.correctable,
    cashNow: cashGivenNow(correctable.tenders),
    // Without a drawer the card share stays on the correction for a later press.
    combinedTotal: combined
      ? receiptCashSources(cashInputs).reduce(
          (sum, row) => sum + decimalToCents(decimal(row.appliedRemaining)),
          0,
        )
      : 0,
    overpaid,
    plainRoom,
    overpaidOn: new Map(waysHere.map(({ way, overpaidHere }) => [way.way, overpaidHere])),
    fullInvoice: correctable.fullInvoice,
    cancelIds,
    namedFor: (lineId) => familyOf(lineId).filter((id) => leftOf(id) > 0),
    lineValues: new Map(
      filed.map((line) => [
        line.id,
        {
          gross: centsToDecimal(leftOf(line.id)),
          menu: centsToDecimal(line.listGross ?? line.lineGross ?? 0),
          quantity: line.quantity,
        },
      ]),
    ),
    recordsUnchecked,
  };
}

/**
 * What the Give money back window lists for the receipt `saleId`: its lines, the ways money can go
 * back, the give-back under way, and whether each choice can be used now and, when not, why.
 * Writes nothing.
 */
export async function readGiveBack(
  tx: Transaction,
  deps: GiveBackDeps,
  cfg: DeviceRequestConfig,
  reading: TrustedReading,
  saleId: SaleId,
  device: DeviceBinding | null,
): Promise<GiveBackView> {
  const { view, paying } = await readFacts(tx, deps, cfg, reading, saleId, device, {
    includeDishDetails: true,
    eitherPayout: true,
  });
  return { ...view, refundIds: await refundIdsOn(tx, paying) };
}
