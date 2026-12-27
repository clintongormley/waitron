import { and, eq, inArray, or } from "drizzle-orm";
import { serviceCommands, workingOrders, type Transaction } from "@waitron/db";
import { readPaymentsSettings } from "@waitron/payments";
import {
  AppError,
  addDecimal,
  compareDecimal,
  agreedTipShare,
  decimal,
  decimalToCents,
  equalShares,
  guestTipAmount,
  isUuid,
  isValidGuestCount,
  type Decimal,
  parseSuggestedTipRates,
  sumDecimals,
} from "@waitron/shared";
import { MONEY, ZERO } from "./bill-allocation.js";
import { readBillBalance, type BillBalance } from "./bill-balance.js";
import { readHeld } from "./bill-payment-rows.js";
import { refuseUnansweredCopiedBill } from "./copied-bill-mark.js";
import { GuestPaymentRefusal } from "./guest-payment.js";
import { GUEST_SHARE, GUEST_SPLIT } from "./guest-split-kinds.js";
import { isServiceCommandRecorded, runServiceCommand } from "./parties.js";
import { wasReopened } from "./receipt-version.js";
import { phonePaymentAvailable, type TablePaymentDeps } from "./table-payment.js";

type ChosenTip = { percent: number } | { amount: string } | null;

export interface SplitPress {
  submissionId: string;
  billId: string;
  set: { kind: "start"; people: number; tip: ChosenTip } | { kind: "change"; people: number };
}

interface SavedSplit {
  no: number;
  /** Everyone in the split: those already covered by a payment and those still to pay. */
  total: number;
  /** `before`: the payments made before a typed tip was chosen, whose tips are no part of it. */
  tip: { percent: number } | { amount: string; before: string[] } | null;
}

function object(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function chosenTip(value: unknown): ChosenTip | undefined {
  if (value === null) return null;
  const { percent, amount } = object(value);
  if (typeof amount === "string" && MONEY.test(amount) && amount.at(-3) === ".")
    return decimalToCents(decimal(amount)) === 0 ? null : { amount };
  if (percent === 0) return null;
  return typeof percent === "number" && parseSuggestedTipRates([String(percent)]).ok
    ? { percent }
    : undefined;
}

/** The request in `body`, or the first field of it that is wrong. */
export function splitPress(body: unknown): SplitPress | { field: string } {
  const { submissionId, billId, set } = object(body);
  if (typeof submissionId !== "string" || !isUuid(submissionId)) return { field: "submissionId" };
  if (typeof billId !== "string" || !billId) return { field: "billId" };
  const { kind, people, tip } = object(set);
  if (kind !== "start" && kind !== "change") return { field: "set" };
  if (!isValidGuestCount(people) || (kind === "start" && people < 2))
    return { field: "set.people" };
  if (kind === "change") return { submissionId, billId, set: { kind, people } };
  const chosen = chosenTip(tip);
  if (chosen === undefined) return { field: "set.tip" };
  return { submissionId, billId, set: { kind, people, tip: chosen } };
}

const isLive = ({ state, readerChoice }: { state: string; readerChoice?: string | null }) =>
  state === "received" || (state === "pending" && readerChoice !== "replace");

/** The bill's saved split, and how many people its live payments cover. */
async function savedSplit(tx: Transaction, { workingOrderId, payments }: BillBalance) {
  const rows = await tx
    .select({
      kind: serviceCommands.kind,
      submissionId: serviceCommands.submissionId,
      result: serviceCommands.result,
    })
    .from(serviceCommands)
    .where(
      and(
        eq(serviceCommands.scopeKind, "bill"),
        eq(serviceCommands.scopeId, workingOrderId),
        inArray(serviceCommands.kind, [GUEST_SPLIT, GUEST_SHARE]),
      ),
    );
  let latest: SavedSplit | undefined;
  const people = new Map<string, number>();
  for (const { kind, submissionId, result } of rows) {
    if (kind === GUEST_SHARE) people.set(submissionId, (result.value as { people: number }).people);
    else {
      const split = result.value as SavedSplit;
      if (!latest || split.no > latest.no) latest = split;
    }
  }
  const covered = payments
    .filter(isLive)
    .reduce((sum, p) => sum + (p.kind === "share" ? 1 : (people.get(p.submissionId) ?? 0)), 0);
  return { latest, covered };
}

/** The payments on the bill and on the bills that dishes paid for from it left on. */
async function tablePayments(tx: Transaction, billId: string) {
  const bills = await tx
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .where(or(eq(workingOrders.id, billId), eq(workingOrders.itemsPaidFrom, billId)));
  const { held } = await readHeld(
    tx,
    bills.map(({ id }) => id),
  );
  return held;
}

async function tipsSince(tx: Transaction, billId: string, before: readonly string[]) {
  const payments = await tablePayments(tx, billId);
  return sumDecimals(
    payments
      .filter(({ row }) => isLive(row) && !before.includes(row.id))
      .map(({ netTip }) => netTip),
  );
}

/** The split a guest's phone shows: the people still to pay, and each one's share and suggested tip
 * in turn. Null while the bill has none to show. */
export async function readGuestSplit(tx: Transaction, bill: BillBalance, tipsOffered: boolean) {
  if (bill.status !== "open" || bill.saleId || bill.cancelled) return null;
  const { latest, covered } = await savedSplit(tx, bill);
  if (!latest) return null;
  const left = latest.total - covered;
  if (!isValidGuestCount(left) || decimalToCents(bill.outstanding) < left) return null;
  const { workingOrderId } = bill;
  const [order] = await tx
    .select({ copied: workingOrders.beforeRestore })
    .from(workingOrders)
    .where(eq(workingOrders.id, workingOrderId));
  if (order!.copied || (await wasReopened(tx, workingOrderId))) return null;
  const shares = equalShares(bill.outstanding, left);
  const tip = tipsOffered ? latest.tip : null;
  let paid = tip && "amount" in tip ? await tipsSince(tx, workingOrderId, tip.before) : ZERO;
  const tips = shares.map((share, index): string => {
    if (!tip) return ZERO;
    if ("percent" in tip) return guestTipAmount(share, tip.percent)!;
    const part = agreedTipShare(decimal(tip.amount), paid, left - index) ?? ZERO;
    paid = addDecimal(paid, part);
    return part;
  });
  return { left, shares, tips };
}

/** Refuses a payment for `people` that the split, as it stands now, cannot take. */
export async function checkGuestShare(
  tx: Transaction,
  billId: string,
  people: number,
  { applied, tip }: { applied: Decimal; tip: Decimal },
  now: Date,
) {
  const bill = await readBillBalance(tx, billId, { now });
  const split = await readGuestSplit(tx, bill, false);
  if (!split) throw new GuestPaymentRefusal(409, "split.none");
  const { left, shares } = split;
  if (people > left) throw new GuestPaymentRefusal(409, "split.too_many", { left });
  const share = sumDecimals(shares.slice(0, people));
  // Less than the share, with no tip, is a guest paying less, even if the share has since grown.
  const over = compareDecimal(applied, share);
  if (over > 0 || (over < 0 && compareDecimal(tip, ZERO) > 0) || compareDecimal(applied, ZERO) <= 0)
    throw new GuestPaymentRefusal(409, "payment.amount_changed", {
      owed: bill.outstanding,
      toBill: share,
    });
}

/** Saves who a payment covers, in the payment's own transaction. */
export async function saveGuestShare(
  tx: Transaction,
  billId: string,
  submissionId: string,
  fingerprint: string,
  people: number,
) {
  if (await isServiceCommandRecorded(tx, { kind: "bill", workingOrderId: billId }, submissionId))
    throw new AppError("submission.id_reused", { submissionId });
  await tx.insert(serviceCommands).values({
    scopeKind: "bill",
    scopeId: billId,
    submissionId,
    kind: GUEST_SHARE,
    fingerprint,
    result: { value: { people } },
  });
}

/** Starts the bill's split or changes who is still to pay, once for each submission. */
export async function setGuestSplit(
  tx: Transaction,
  { submissionId, billId, set }: SplitPress,
  pass: string,
  now: Date,
  payment: TablePaymentDeps | undefined,
) {
  const refuse = (code: string, params = {}) => new GuestPaymentRefusal(409, code, params);
  await runServiceCommand(
    tx,
    { kind: "bill", workingOrderId: billId },
    submissionId,
    GUEST_SPLIT,
    { set, pass },
    async (): Promise<SavedSplit> => {
      if (!(await phonePaymentAvailable(tx, payment))) throw refuse("payment.not_offered");
      const bill = await readBillBalance(tx, billId, { now });
      if (
        bill.status !== "open" ||
        bill.saleId ||
        bill.cancelled ||
        (await wasReopened(tx, billId))
      )
        throw refuse("bill.closed", { billId });
      await refuseUnansweredCopiedBill(tx, [billId]);
      const active = await readGuestSplit(tx, bill, false);
      const { latest, covered } = await savedSplit(tx, bill);
      const next = { no: (latest?.no ?? 0) + 1, total: set.people + covered };
      if (set.kind === "change") {
        if (!active) throw refuse("split.none");
        return { ...next, tip: latest!.tip };
      }
      if (active) throw refuse("split.exists");
      if (set.people > decimalToCents(bill.outstanding))
        throw new GuestPaymentRefusal(400, "request.invalid", { field: "set.people" });
      const { tip } = set;
      if (tip && !(await readPaymentsSettings(tx)).doc.tipsEnabled)
        throw refuse("bill.tip_not_allowed");
      if (!tip || "percent" in tip) return { ...next, tip };
      const before = (await tablePayments(tx, billId)).map(({ row }) => row.id);
      return { ...next, tip: { ...tip, before } };
    },
  );
}
