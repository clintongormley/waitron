import type { Context } from "hono";
import type { Database, Transaction } from "@waitron/db";
import { authorize } from "@waitron/identity";
import { readRawJsonBody } from "@waitron/server-kit";
import { AppError, compareDecimal, decimal } from "@waitron/shared";
import { invalid, MONEY, ZERO } from "./bill-allocation.js";
import type { BillBalance } from "./bill-balance.js";
import type { BillPaymentRequest } from "./bill-payment-types.js";
import { assertTakesTender, type DeviceBinding } from "./device-session.js";
import { refuseBillPaymentInFlight } from "./till-sale.js";
import { assertStillSignedIn } from "./till-session.js";
import "./errors.js";

/** Whether a payment request's kind and amount ask to close a bill by paying 0.00. Its other fields
 * are not checked here. */
async function asksToClose(c: Context): Promise<boolean> {
  const body = await readRawJsonBody<{ kind?: unknown; amount?: unknown }>(c).catch(() => null);
  return (
    body?.kind === "contribution" &&
    typeof body.amount === "string" &&
    MONEY.test(body.amount) &&
    compareDecimal(decimal(body.amount), ZERO) === 0
  );
}

/** Whether a payment request asks to close a bill by paying 0.00. For any other, `session`, checked
 * before the body was read, must still be open and its person hold `payment.take`: one reading of
 * the database, taking no write turn. */
export async function closesOrMayPay(
  db: Database,
  c: Context,
  session: { deviceId: string; sessionId: string; personId: string },
): Promise<boolean> {
  if (await asksToClose(c)) return true;
  await db.withReadTransaction(async (view) => {
    await assertStillSignedIn(view, session);
    await authorize(view, { sessionId: session.sessionId, permission: "payment.take" });
  });
  return false;
}

/** Refuses a device whose profile does not take the request's kind of payment. */
export function assertTakesRequest(
  device: DeviceBinding,
  request: Pick<BillPaymentRequest, "method" | "entry">,
): void {
  const card = request.entry === "reader" ? "reader-card" : "hand-keyed-card";
  assertTakesTender(device, request.method === "cash" ? "cash" : card);
}

/** What taking the request's payment asks of the person and the device. */
export async function requirePaymentTaker(
  db: Database | Transaction,
  session: { sessionId: string; device: DeviceBinding },
  request: BillPaymentRequest,
): Promise<void> {
  await authorize(db, { sessionId: session.sessionId, permission: "payment.take" });
  assertTakesRequest(session.device, request);
}

/** Refuses a close whose request names a revision other than the order's, or, for a Counter order,
 * none. A table bill's may name none, as the till's close of a first bill does. */
export function requireSeenRevision(
  workingOrderId: string,
  order: { partyId: string | null; revision: number },
  seen: number | undefined,
): void {
  if (seen === undefined && order.partyId !== null) return;
  if (seen === undefined) throw invalid("revision");
  if (seen !== order.revision)
    throw new AppError("working_order.out_of_date", { workingOrderId, revision: order.revision });
}

/** Refuses a close at 0.00 of a bill not yet settled whose total is not 0.00 with something left to
 * pay or to give back, or of one with a card or refund under way; and of a request that applies
 * money or adds a tip. */
export async function requireNothingToPay(
  tx: Transaction,
  workingOrderId: string,
  req: BillPaymentRequest,
  balance: BillBalance,
): Promise<void> {
  if (balance.status === "open" || balance.status === "placed")
    await refuseBillPaymentInFlight(tx, workingOrderId, balance.status);
  if (
    balance.status !== "settled" &&
    compareDecimal(balance.total, ZERO) !== 0 &&
    compareDecimal(balance.outstanding, ZERO) !== 0
  )
    throw invalid("amount");
  if (compareDecimal(decimal(req.applied), ZERO) !== 0) throw invalid("applied");
  if (
    compareDecimal(decimal(req.tip), ZERO) !== 0 ||
    compareDecimal(decimal(req.addedTip ?? ZERO), ZERO) !== 0
  ) {
    throw new AppError("bill.tip_not_allowed", { workingOrderId, chargeable: ZERO });
  }
}
