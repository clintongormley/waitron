import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { refunds, type Transaction } from "@waitron/db";
import { recordRefund } from "@waitron/payments";
import { AppError, centsToDecimal, saleId } from "@waitron/shared";
import { advancesTakenOff } from "./advance-taken-off.js";
import { billOfAdvance } from "./bill-advances.js";
import { alertLateRefund } from "./counted-refunds.js";
import { linkRefundToCorrection, readCorrectionRow } from "./invoice-correction-legs.js";
import { openReopenedAdvanceCorrection } from "./reopened-advance-correction.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { storedActingConfig } from "./request-config.js";
import { correctionOfLeg } from "./tender-refund-reservation.js";
import type { TenderRefundDeps } from "./tender-refunds.js";

// A refund belongs to one correction. The discarded correction keeps the staff decision.
export async function storeLateDepositRefund(
  tx: Transaction,
  deps: TenderRefundDeps,
  row: typeof refunds.$inferSelect,
  providerRefundRef: string,
  at: Date,
  returnedAt: Date | undefined,
): Promise<typeof refunds.$inferSelect | "ordinary"> {
  const { saleId: sale, requestedBy, authorizedBy } = row;
  const ended = await correctionOfLeg(tx, row.id);
  if (!ended || !sale || !requestedBy || !authorizedBy) return "ordinary";
  if ((await readCorrectionRow(tx, ended)).state !== "discarded") return "ordinary";
  const bill = (await billOfAdvance(tx, sale))?.workingOrderId;
  if (
    !bill ||
    ((await advancesTakenOff(tx, [sale])).has(sale) && !(await isReopenedIn(tx, null, bill)))
  )
    return "ordinary";
  const pending = and(eq(refunds.saleId, sale), eq(refunds.state, "pending"));
  if ((await tx.select().from(refunds).where(pending)).length > 0) return row;
  const now = at.toISOString();
  // Two boxes that both hear of it after a switch must store one refund, not two.
  const hex = createHash("sha256").update(`late:${row.id}`).digest("hex");
  const submissionId = [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `8${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join("-");
  const gross = centsToDecimal(row.appliedAmount);
  let correctionId: string;
  try {
    const { correction } = await openReopenedAdvanceCorrection(
      tx,
      deps,
      storedActingConfig(deps.cfg, row),
      saleId(sale),
      { submissionId, gross, reason: row.reason, kept: true },
      {
        personId: requestedBy,
        authorization: {
          authorizedBy,
          permission: "sale.refund",
          viaOverride: authorizedBy !== requestedBy,
        },
      },
    );
    correctionId = correction.id;
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    if (
      error.code === "invoice_correction.chain_unsound" ||
      error.code === "clock.unusable" ||
      error.code === "invoice_correction.refund_pending"
    )
      return row;
    return "ordinary";
  }
  const [arrived] = await tx
    .insert(refunds)
    .values({
      ...row,
      id: submissionId,
      submissionId,
      fingerprint: `late:${row.id}`,
      state: "completed",
      providerStatus: "completed",
      providerRefundRef,
      createdAt: row.failedAt!,
      completedAt: now,
      failedAt: null,
      attestedBy: null,
      counted: false,
      attestationNote: null,
      sentAt: null,
      sendCount: 0,
      refsBeforeSend: null,
      lastLookupAt: null,
      nextRetryAt: null,
    })
    .returning();
  await recordRefund(tx, {
    ...(returnedAt && { at: returnedAt }),
    provider: row.provider!,
    paymentRef: row.providerPaymentRef!,
    amount: gross,
    authorizedBy,
    providerRefundRef,
  });
  await linkRefundToCorrection(tx, {
    invoiceCorrectionId: correctionId,
    tenderRefundId: arrived!.id,
    requestId: submissionId,
    createdAt: now,
  });
  await alertLateRefund(tx, arrived!, at);
  return arrived!;
}
