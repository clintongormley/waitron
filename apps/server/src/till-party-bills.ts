import type { Transaction } from "@waitron/db";
import { withUnsentAmounts } from "./bill-unsent-amounts.js";
import { bookingPaymentWaitsAtParty } from "./booking-advance-waiting.js";
import type { Logger } from "./logger.js";
import { readPartyBills, type PartyBill } from "./parties.js";
import {
  readPartyBillReopen,
  withClosedBillOwing,
  withReopenedMoney,
  type PartyBillReopen,
} from "./party-bill-reopen.js";
import type { TillApiDeps } from "./till-api-deps.js";
import type { TradingContext } from "./trading-context.js";

/** {@link readPartyBills} as `GET /api/parties/:id/bills` answers it: with each bill's unsent
 * amount, whether a booking's payment waits at the party, each bill's reopening, and what a
 * settled bill still owes. */
export async function readTillPartyBills(
  tx: Transaction,
  deps: Pick<TillApiDeps, "bookingPayments" | "clock">,
  cfg: TradingContext,
  log: Logger,
  partyId: string,
): Promise<(PartyBill & PartyBillReopen)[]> {
  const read = await readPartyBills(tx, partyId, log);
  const offered = (bill: { status: string }) => bill.status === "open" || bill.status === "placed";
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
  const priced = await withClosedBillOwing(
    tx,
    await withReopenedMoney(tx, await withUnsentAmounts(tx, cfg, log, partyId, read), reopened),
  );
  return priced.map((bill) => ({
    ...(waits && offered(bill) ? { ...bill, bookingPaymentWaiting: true as const } : bill),
    ...reopen.get(bill.workingOrderId)!,
  }));
}
