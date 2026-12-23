import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { billPayments, workingOrders } from "@waitron/db";
import { SUMUP_PROVIDER } from "@waitron/payments-sumup";
import { insertInitiated, payments } from "@waitron/payments";
import { AppError, addDecimal, decimalToCents } from "@waitron/shared";
import { findSubmission, requireOpenBill } from "./bill-payments.js";
import { refuseBillHoldingMoney } from "./bill-payment-rows.js";
import { fingerprint } from "./parties.js";
import type { Transaction } from "@waitron/db";
import type { Decimal, NodeId } from "@waitron/shared";

type OnlinePayment = {
  workingOrderId: string;
  submissionId: string;
  applied: Decimal;
  tip: Decimal;
  receiptEmail: string;
};

export async function reserveOnlinePayment(
  tx: Transaction,
  nodeId: NodeId,
  request: OnlinePayment,
) {
  const { workingOrderId, submissionId, applied, tip, receiptEmail } = request;
  const print = fingerprint({ applied, tip, receiptEmail });
  const previous = await findSubmission(tx, workingOrderId, submissionId);
  if (previous.payment || previous.refund) {
    const row = previous.payment;
    if (
      !row ||
      row.source !== "customer" ||
      row.workingOrderId !== workingOrderId ||
      row.fingerprint !== print
    )
      throw new AppError("submission.id_reused", { submissionId });
    const [saved] = await tx
      .select({ paymentRef: payments.paymentRef })
      .from(payments)
      .where(eq(payments.billPaymentId, row.id));
    return { paymentRef: saved!.paymentRef, created: false };
  }
  const [order] = await tx
    .select({ source: workingOrders.source })
    .from(workingOrders)
    .where(eq(workingOrders.id, workingOrderId));
  if (order?.source !== "customer")
    throw new AppError("working_order.not_found", { workingOrderId });
  await requireOpenBill(tx, workingOrderId);
  await refuseBillHoldingMoney(tx, [workingOrderId]);
  const origin = { source: "customer", deviceId: null } as const;
  const [hold] = await tx
    .insert(billPayments)
    .values({
      ...origin,
      workingOrderId,
      submissionId,
      fingerprint: print,
      kind: "contribution",
      method: "card",
      applied: decimalToCents(applied),
      tip: decimalToCents(tip),
      receiptEmail,
      state: "pending",
    })
    .returning({ id: billPayments.id });
  const paymentRef = randomUUID();
  await insertInitiated(tx, {
    origin,
    workingOrderId,
    nodeId,
    provider: SUMUP_PROVIDER,
    paymentRef,
    amount: addDecimal(applied, tip),
    billPaymentId: hold!.id,
  });
  return { paymentRef, created: true };
}
