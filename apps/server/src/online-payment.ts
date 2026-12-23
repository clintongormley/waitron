import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { billPayments, workingOrders } from "@waitron/db";
import { SUMUP_PROVIDER } from "@waitron/payments-sumup";
import { insertInitiated, payments, readPaymentsSettings } from "@waitron/payments";
import { AppError, addDecimal, decimalToCents, isValidEmail } from "@waitron/shared";
import { checkCoveringPayment, findSubmission, requireOpenBill } from "./bill-payments.js";
import { confirmAllocation, invalid, MONEY } from "./bill-allocation.js";
import { fundsOf, readBillFigures, readHeld, refuseBillHoldingMoney } from "./bill-payment-rows.js";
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
  emailAvailable: boolean,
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
  if (!isValidEmail(receiptEmail)) throw invalid("delivery.recipient");
  if (!emailAvailable) throw new AppError("invoice_delivery.email_unavailable", {});
  if (!MONEY.test(applied)) throw invalid("applied");
  if (!MONEY.test(tip)) throw invalid("tip");
  const { held, advances } = await readHeld(tx, [workingOrderId]);
  const figures = await readBillFigures(tx, workingOrderId, advances);
  confirmAllocation(
    fundsOf(workingOrderId, figures.meal, held),
    { kind: "contribution", amount: figures.meal, payment: { method: "card", addedTip: tip } },
    (await readPaymentsSettings(tx)).doc,
    { applied, tip },
  );
  await checkCoveringPayment(tx, workingOrderId, advances, figures);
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
