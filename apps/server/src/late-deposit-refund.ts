import { partSubmissionId } from "./give-back-press.js";
import { advanceOwnGroups } from "./advance-own-groups.js";
import { raiseRefundFound } from "./bill-refund-alerts.js";
import { fileAfterRefund } from "./invoice-correction-alerts.js";
import { requireEconomicWrite } from "./trading-admission.js";
import { attestationColumns, type Attestation } from "./payment-attestation.js";
import { eq, sql } from "drizzle-orm";
import { correctivesOf, refunds, withTransaction, type Transaction } from "@waitron/db";
import { AppError, centsToDecimal, saleId, compareDecimal } from "@waitron/shared";
import { advancesTakenOff } from "./advance-taken-off.js";
import { billOfAdvance } from "./bill-advances.js";
import {
  linkRefundToCorrection,
  readCorrectionRow,
  openCorrectionOf,
} from "./invoice-correction-legs.js";
import { openReopenedAdvanceCorrection } from "./reopened-advance-correction.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { storedActingConfig } from "./request-config.js";
import { correctionOfLeg } from "./tender-refund-reservation.js";
import type { TenderRefundDeps } from "./tender-refunds.js";

export class LateRefundInsertFailed extends Error {
  constructor(
    readonly refund: typeof refunds.$inferSelect,
    readonly bill: string,
    cause: unknown,
  ) {
    super("Could not store the late refund", { cause });
  }
}

// A refund belongs to one correction. The discarded correction keeps the staff decision.
export async function storeLateDepositRefund(
  tx: Transaction,
  row: typeof refunds.$inferSelect,
  providerRefundRef: string | null,
  completedAt: string,
  review?: Attestation,
) {
  const { saleId: sale, requestedBy } = row;
  const ended = await correctionOfLeg(tx, row.id);
  if (!ended || !sale || !requestedBy || !row.authorizedBy) return;
  const discarded = await readCorrectionRow(tx, ended);
  if (discarded.state !== "discarded") return;
  const advance = await billOfAdvance(tx, sale);
  const bill = advance?.workingOrderId;
  const authorizedBy =
    advance?.method === "booking_advance" && !(await isReopenedIn(tx, null, advance.workingOrderId))
      ? (discarded.authorizedBy ?? row.authorizedBy)
      : row.authorizedBy;
  if (
    !bill ||
    ((await advancesTakenOff(tx, [sale])).has(sale) && !(await isReopenedIn(tx, null, bill)))
  )
    return;
  if ((await advanceOwnGroups(tx, [sale])).get(sale)!.gross === "0.00") return;
  // Both boxes can hear of the same return after a switch.
  const id = partSubmissionId(`late:${row.id}`, 1);
  if (review)
    await tx
      .update(refunds)
      .set({ reviewedBy: review.attestedBy, reviewNote: review.note, reviewedAt: completedAt })
      .where(eq(refunds.id, row.id));
  return tx
    .insert(refunds)
    .values({
      id,
      submissionId: id,
      fingerprint: row.fingerprint,
      lateRefundOf: row.id,
      saleId: sale,
      tenderId: row.tenderId,
      appliedAmount: row.appliedAmount,
      source: row.source,
      deviceId: row.deviceId,
      nodeId: row.nodeId,
      reason: row.reason,
      requestedBy,
      authorizedBy,
      method: "card",
      provider: row.provider,
      providerPaymentRef: row.providerPaymentRef,
      state: "completed",
      ...attestationColumns(review),
      providerStatus: review ? null : "completed",
      providerRefundRef: row.providerRefundRef === providerRefundRef ? null : providerRefundRef,
      createdAt: row.failedAt!,
      completedAt,
    })
    .returning()
    .catch((cause: unknown) => {
      throw new LateRefundInsertFailed({ ...row, id, lateRefundOf: row.id }, bill, cause);
    });
}

export const waitingLate = sql`${refunds.lateRefundOf} is not null
  and not exists (select 1 from returned_rows where row_id=${refunds.id}) and not exists
  (select 1 from invoice_correction_refunds l where l.tender_refund_id=${refunds.id})
  and exists (select 1 from sales a where a.id=${refunds.saleId}
    and a.total + coalesce((select sum(c.total) from sales c where ${correctivesOf(sql`c`, sql`a.id`)}),0)>0)`;

export async function fileLate(deps: TenderRefundDeps, row: typeof refunds.$inferSelect) {
  try {
    await fileCorrection(deps, row);
  } catch (error) {
    // Record the alert outside the failed correction transaction so it survives rollback.
    await withTransaction(deps.db, async (tx) => {
      await requireEconomicWrite(tx, deps.cfg, deps.admission);
      const bill = await billOfAdvance(tx, row.saleId!);
      if (bill) await raiseRefundFound(tx, row, bill.workingOrderId, deps.clock.now().instant);
    });
    throw error;
  }
}

async function fileCorrection(deps: TenderRefundDeps, row: typeof refunds.$inferSelect) {
  const cfg = storedActingConfig(deps.cfg, row);
  const id = await withTransaction(deps.db, async (tx) => {
    await requireEconomicWrite(tx, deps.cfg, deps.admission);
    if (await correctionOfLeg(tx, row.id)) return;
    if (row.attestedBy) {
      const first = tx.select().from(refunds).where(eq(refunds.id, row.lateRefundOf!)).get()!;
      if (
        !first.providerRefundRef &&
        tx.get(sql`select 1 from refunds
        where tender_id = ${row.tenderId} and id <> ${row.id} and state = 'completed'
          and method in ('card','outside_waitron')
          and (created_at >= ${first.sentAt} or (completed_at >= ${first.sentAt}
            and (provider_refund_ref is not null or exists (
              select 1 from refunds original where original.id = refunds.late_refund_of
                and original.provider_refund_ref is not null))))
          and applied_amount + tip_amount = ${row.appliedAmount}`)
      ) {
        const bill = await billOfAdvance(tx, row.saleId!);
        if (bill) await raiseRefundFound(tx, row, bill.workingOrderId, deps.clock.now().instant);
        return;
      }
    }
    if (await openCorrectionOf(tx, row.saleId!)) return;
    if ((await advancesTakenOff(tx, [row.saleId!])).has(row.saleId!)) {
      const advance = await billOfAdvance(tx, row.saleId!);
      if (!advance || !(await isReopenedIn(tx, null, advance.workingOrderId))) return;
    }
    const { submissionId, reason } = row;
    const authorizedBy = row.authorizedBy!;
    const personId = row.requestedBy!;
    const left = (await advanceOwnGroups(tx, [row.saleId!])).get(row.saleId!)!.gross;
    if (left === "0.00") return;
    const back = centsToDecimal(row.appliedAmount);
    const gross = compareDecimal(left, back) < 0 ? left : back;
    const now = deps.clock.now().instant;
    try {
      const { correction } = await openReopenedAdvanceCorrection(
        tx,
        deps,
        cfg,
        saleId(row.saleId!),
        { submissionId, gross, reason, kept: true },
        {
          personId,
          authorization: {
            authorizedBy,
            permission: "sale.refund",
            viaOverride: authorizedBy !== personId,
          },
        },
      );
      await linkRefundToCorrection(tx, {
        invoiceCorrectionId: correction.id,
        tenderRefundId: row.id,
        requestId: submissionId,
        createdAt: now.toISOString(),
      });
      return correction.id;
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      const bill = await billOfAdvance(tx, row.saleId!);
      await raiseRefundFound(tx, row, bill!.workingOrderId, now);
    }
  });
  if (id) await fileAfterRefund(deps, cfg, id, row.id);
}
