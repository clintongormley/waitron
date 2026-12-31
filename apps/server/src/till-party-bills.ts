import type { Transaction } from "@waitron/db";
import { keptTipShares } from "./kept-tip-shares.js";
import { centsToDecimal } from "@waitron/shared";
import { money } from "./bill-allocation.js";
import { withUnsentAmounts } from "./bill-unsent-amounts.js";
import { bookingPaymentWaitsAtParty } from "./booking-advance-waiting.js";
import type { Logger } from "./logger.js";
import { readPartyBills, type PartyBill } from "./parties.js";
import {
  readPartyBillReopen,
  withClosedBillMoney,
  withReopenedMoney,
  type PartyBillReopen,
} from "./party-bill-reopen.js";
import { readTakeOffs, type TakenOff } from "./reopening-take-offs.js";
import type { TillApiDeps } from "./till-api-deps.js";
import type { TradingContext } from "./trading-context.js";

type TillPartyBill = PartyBill &
  PartyBillReopen & {
    wholeOverpaid?: string;
    seatedBookingId?: string;
    /** What came off its receipt since it was last reopened, oldest first; absent with nothing. */
    takenOff?: TakenOff[];
  };

/** {@link readPartyBills} as `GET /api/parties/:id/bills` answers it: with each bill's unsent
 * amount, whether a booking's payment waits at the party, each bill's reopening, and what a
 * settled bill still owes or was paid over. */
export async function readTillPartyBills(
  tx: Transaction,
  deps: Pick<TillApiDeps, "customerBookings" | "bookingPayments" | "clock">,
  cfg: TradingContext,
  log: Logger,
  partyId: string,
): Promise<TillPartyBill[]> {
  const read = await readPartyBills(tx, partyId, log);
  const offered = (bill: { status: string }) => bill.status === "open" || bill.status === "placed";
  const seated = new Map(
    (
      await deps.customerBookings?.read(
        tx,
        read.map((b) => b.workingOrderId),
      )
    )
      ?.filter((b) => b.status === "seated")
      .map((b) => [b.tabId, b.id]),
  );
  const waits =
    read.some(offered) &&
    (await bookingPaymentWaitsAtParty(
      tx,
      deps.bookingPayments ?? [],
      partyId,
      deps.clock.now().instant,
    ));
  const reopen = await readPartyBillReopen(
    tx,
    deps.clock,
    read.map((bill) => bill.workingOrderId),
  );
  const reopened = new Set(
    [...reopen].filter(([, bill]) => bill.reopened).map(([billId]) => billId),
  );
  const priced = await withClosedBillMoney(
    tx,
    await withReopenedMoney(tx, await withUnsentAmounts(tx, cfg, log, partyId, read), reopened),
  );
  const settled = priced
    .filter((bill) => bill.status === "settled")
    .map((bill) => bill.workingOrderId);
  const kept = new Map<string, string>();
  const remaining = new Map<string, number>();
  for (const share of await keptTipShares(tx, settled)) {
    if (share.remaining) remaining.set(share.id, (remaining.get(share.id) ?? 0) + share.remaining);
  }
  for (const [id, amount] of remaining) kept.set(id, money(centsToDecimal(amount)));
  const takenOff = new Map<string, TakenOff[]>();
  for (const id of reopened) {
    const off = (await readTakeOffs(tx, id)).map(({ shown }) => shown);
    if (off.length > 0) takenOff.set(id, off);
  }
  return priced.map((bill) => ({
    ...(kept.has(bill.workingOrderId) ? { keptTip: kept.get(bill.workingOrderId)! } : {}),
    ...(waits && offered(bill) ? { ...bill, bookingPaymentWaiting: true as const } : bill),
    ...(seated.has(bill.workingOrderId) && { seatedBookingId: seated.get(bill.workingOrderId)! }),
    ...reopen.get(bill.workingOrderId)!,
    ...(takenOff.has(bill.workingOrderId) ? { takenOff: takenOff.get(bill.workingOrderId)! } : {}),
  }));
}
