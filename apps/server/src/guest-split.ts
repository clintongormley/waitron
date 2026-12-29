import { and, eq, inArray, or } from "drizzle-orm";
import { serviceCommands, workingOrders, type Transaction } from "@waitron/db";
import { readPaymentsSettings } from "@waitron/payments";
import {
  AppError,
  MAX_GUEST_COUNT,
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
import { payAgainOf } from "./pay-again.js";
import { phonePaymentAvailable, type TablePaymentDeps } from "./table-payment.js";
import type { TillApiDeps } from "./till-api-deps.js";

type ChosenTip = { percent: number } | { amount: string } | null;

export interface SplitPress {
  submissionId: string;
  billId: string;
  /** `paid`: on a change, how many people the phone or till showed as paid for when it was sent. A
   * till's change has no `tip`, and keeps the one the split has. */
  set: { kind: "start" | "change"; people: number; tip?: ChosenTip; paid?: number };
}

interface SavedSplit {
  no: number;
  /** Everyone in the split: those already covered by a payment and those still to pay. */
  total: number;
  tip: ChosenTip;
  /** The payments made before the split started, whose tips are no part of a typed total. */
  before: string[];
}

function object(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function chosenTip(value: unknown): ChosenTip | undefined {
  if (value === null) return null;
  const tip = object(value);
  if (Object.keys(tip).length !== 1) return undefined;
  const { percent, amount } = tip;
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
  const { kind, people, tip, paid } = object(set);
  if (kind !== "start" && kind !== "change") return { field: "set" };
  if (!isValidGuestCount(people) || (kind === "start" && people < 2))
    return { field: "set.people" };
  const chosen = chosenTip(tip);
  if (chosen === undefined) return { field: "set.tip" };
  if (kind === "start") return { submissionId, billId, set: { kind, people, tip: chosen } };
  if (!Number.isInteger(paid) || (paid as number) < 0) return { field: "set.paid" };
  return { submissionId, billId, set: { kind, people, tip: chosen, paid: paid as number } };
}

const isLive = ({ state, readerChoice }: { state: string; readerChoice?: string | null }) =>
  state === "received" || (state === "pending" && readerChoice !== "replace");

/** The bill's saved split, and how many people its live payments cover, in all and since it
 * started. A payment leaving nothing on the bill covers nobody. Unsplit, 0 unless `starting`. */
async function savedSplit(tx: Transaction, { workingOrderId }: BillBalance, starting = false) {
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
  const { held } = latest || starting ? await readHeld(tx, [workingOrderId]) : { held: [] };
  let covered = 0;
  let paidSinceStart = 0;
  for (const { row, netApplied } of held) {
    if (!isLive(row) || compareDecimal(netApplied, ZERO) <= 0) continue;
    const count = row.kind === "share" ? 1 : (people.get(row.submissionId) ?? 0);
    covered += count;
    if (!latest?.before.includes(row.id)) paidSinceStart += count;
  }
  return { latest, covered, paidSinceStart };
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
  const since = payments.filter(({ row }) => isLive(row) && !before.includes(row.id));
  return sumDecimals([ZERO, ...since.map(({ netTip }) => netTip)]);
}

/** The split a guest's phone shows: the people still to pay, and each one's share and suggested tip
 * in turn. Null while the bill has none to show. */
export async function readGuestSplit(tx: Transaction, bill: BillBalance, tipsOffered?: boolean) {
  if (bill.status !== "open" || bill.saleId || bill.cancelled) return null;
  const { latest, covered, paidSinceStart } = await savedSplit(tx, bill);
  if (!latest) return null;
  const left = latest.total - covered;
  if (!isValidGuestCount(left) || decimalToCents(bill.outstanding) < left) return null;
  tipsOffered ??= (await readPaymentsSettings(tx)).doc.tipsEnabled;
  const shares = equalShares(bill.outstanding, left);
  const tip = tipsOffered ? latest.tip : null;
  const tipsPaid = tipsOffered ? await tipsSince(tx, bill.workingOrderId, latest.before) : ZERO;
  let paid = tipsPaid;
  const tips = shares.map((share, index): string => {
    if (!tip) return ZERO;
    if ("percent" in tip) return guestTipAmount(share, tip.percent)!;
    const amount = decimal(tip.amount);
    const part = agreedTipShare(amount, paid, left - index, paidSinceStart + index) ?? ZERO;
    paid = addDecimal(paid, part);
    return part;
  });
  return { left, paid: covered, paidSinceStart, shares, tips, tip, tipsPaid };
}

type GuestSplit = NonNullable<Awaited<ReturnType<typeof readGuestSplit>>>;
type TillBill = BillBalance & {
  split?: GuestSplit;
  payAgain?: Awaited<ReturnType<typeof payAgainOf>>;
};

export async function readTillBalance(
  tx: Transaction,
  id: string,
  options: Parameters<typeof readBillBalance>[2],
): Promise<TillBill> {
  const bill = await readBillBalance(tx, id, options);
  const split = await readGuestSplit(tx, bill);
  return split ? { ...bill, split } : bill;
}

/** The bill and its payments as the till's Pay reads them. */
export async function readTillBill(
  tx: Transaction,
  deps: Pick<TillApiDeps, "bookingPayments" | "customerBookings" | "cfg">,
  id: string,
  now: Date,
): Promise<TillBill> {
  const waiting = { seats: deps.bookingPayments ?? [], now, customers: deps.customerBookings };
  const bill = await readTillBalance(tx, id, { showTimeZone: true, waiting, now });
  const payAgain = await payAgainOf(tx, bill, deps.cfg.nodeId);
  return { ...bill, ...(payAgain && { payAgain }) };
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

/** Starts the bill's split or changes who is still to pay, once for each submission. With no phone's
 * `pass` it is a till changing a split it was shown: a number too high to share is lowered. */
export async function setGuestSplit(
  tx: Transaction,
  { submissionId, billId, set }: SplitPress,
  pass: string | null,
  now: Date,
  tableId: string | undefined,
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
      if (pass !== null && !(await phonePaymentAvailable(tx, payment, tableId)))
        throw refuse("payment.not_offered");
      const bill = await readBillBalance(tx, billId, { now });
      if (bill.status !== "open" || bill.saleId || bill.cancelled)
        throw refuse("bill.closed", { billId });
      await refuseUnansweredCopiedBill(tx, [billId]);
      const active = await readGuestSplit(tx, bill, false);
      const { latest, covered } = await savedSplit(tx, bill, true);
      if (set.kind === "change" && !active) throw refuse("split.none");
      if (set.kind === "start" && active) throw refuse("split.exists");
      // Whoever paid since the phone last looked was one of the people it counted.
      let people = active ? Math.max(1, set.people + set.paid! - covered) : set.people;
      const cents = decimalToCents(bill.outstanding);
      if (pass === null) people = Math.min(people, cents, MAX_GUEST_COUNT);
      if (!isValidGuestCount(people) || people > cents)
        throw new GuestPaymentRefusal(400, "request.invalid", { field: "set.people" });
      const { tip = latest?.tip ?? null } = set;
      if (set.tip && !(await readPaymentsSettings(tx)).doc.tipsEnabled)
        throw refuse("bill.tip_not_allowed");
      const before =
        set.kind === "change"
          ? latest!.before
          : (await tablePayments(tx, billId)).map(({ row }) => row.id);
      return { no: (latest?.no ?? 0) + 1, total: people + covered, tip, before };
    },
  );
}
