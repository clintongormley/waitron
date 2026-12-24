import type { Context } from "hono";
import type { Database, Transaction } from "@waitron/db";
import { authorize } from "@waitron/identity";
import { readRawJsonBody } from "@waitron/server-kit";
import { compareDecimal, decimal } from "@waitron/shared";
import { MONEY, ZERO } from "./bill-allocation.js";
import type { BillPaymentRequest } from "./bill-payment-types.js";
import { assertTakesTender, type DeviceBinding } from "./device-session.js";
import "./errors.js";

/** Whether a payment request asks to close a bill by paying 0.00, read before the route's checks:
 * a body the route will refuse answers false. */
export async function asksToClose(c: Context): Promise<boolean> {
  const body = await readRawJsonBody<{ kind?: unknown; amount?: unknown }>(c).catch(() => null);
  return (
    body?.kind === "contribution" &&
    typeof body.amount === "string" &&
    MONEY.test(body.amount) &&
    compareDecimal(decimal(body.amount), ZERO) === 0
  );
}

/** Refuses a device whose profile does not take the request's kind of payment. */
export function assertTakesRequest(device: DeviceBinding, request: BillPaymentRequest): void {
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
