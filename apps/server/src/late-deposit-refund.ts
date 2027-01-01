import { partSubmissionId } from "./give-back-press.js";
import { advanceOwnGroups } from "./advance-own-groups.js";
import { raiseRefundFound } from "./bill-refund-alerts.js";
import { fileAfterRefund } from "./invoice-correction-alerts.js";
import { requireEconomicWrite } from "./trading-admission.js";
import { and, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import {
  billAdvances,
  billPayments,
  billReopenings,
  correctivesOf,
  refunds,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { AppError, centsToDecimal, decimalToCents, saleId } from "@waitron/shared";
import type { InvoiceCorrectionDeps } from "./invoice-corrections.js";
import type { SaleOriginConfig } from "./trading-context.js";
import { advancesTakenOff } from "./advance-taken-off.js";
import { billOfAdvance } from "./bill-advances.js";
import {
  linkRefundToCorrection,
  readCorrectionMoney,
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

// A refund belongs to one correction. The one staff recorded it in keeps their decision.
export async function storeLateDepositRefund(
  tx: Transaction,
  row: typeof refunds.$inferSelect,
  providerRefundRef: string,
  completedAt: string,
) {
  const { saleId: sale, requestedBy } = row;
  const correctionId = await correctionOfLeg(tx, row.id);
  if (!correctionId || !sale || !requestedBy || !row.authorizedBy) return;
  const correction = await readCorrectionRow(tx, correctionId);
  const advance = await billOfAdvance(tx, sale);
  if (!advance) return;
  const bill = advance.workingOrderId;
  const reopened = await isReopenedIn(tx, null, bill);
  if ((correction.state === "open" || correction.state === "closed") && !reopened) return;
  const authorizedBy =
    advance.method === "booking_advance" && !reopened
      ? (correction.authorizedBy ?? row.authorizedBy)
      : row.authorizedBy;
  // Both boxes can hear of the same return after a switch.
  const id = partSubmissionId(`late:${row.id}`, 1);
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
      providerStatus: "completed",
      providerRefundRef: row.providerRefundRef === providerRefundRef ? null : providerRefundRef,
      createdAt: row.failedAt!,
      completedAt,
    })
    .returning()
    .catch((cause: unknown) => {
      throw new LateRefundInsertFailed({ ...row, id, lateRefundOf: row.id }, bill, cause);
    });
}

/** Money back that no correction names yet, on a receipt that still holds some. */
const uncorrected = sql`not exists (select 1 from returned_rows where row_id=${refunds.id}) and not exists
  (select 1 from invoice_correction_refunds l where l.tender_refund_id=${refunds.id})
  and exists (select 1 from sales a where a.id=${refunds.saleId}
    and a.total + coalesce((select sum(c.total) from sales c where ${correctivesOf(sql`c`, sql`a.id`)}),0)>0)`;

export const waitingLate = and(isNotNull(refunds.lateRefundOf), uncorrected);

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
    return correctLate(tx, deps, cfg, row);
  });
  if (id) await fileAfterRefund(deps, cfg, id, row.id);
}

/** Puts the refund `row` toward its deposit's correction where it fits, without filing it, and
 * answers that correction's id. On a closed bill only the alert comes: Close corrects it once the
 * bill is reopened. */
async function correctLate(
  tx: Transaction,
  deps: InvoiceCorrectionDeps,
  cfg: SaleOriginConfig,
  row: typeof refunds.$inferSelect,
): Promise<string | undefined> {
  const sale = row.saleId!;
  const advance = await billOfAdvance(tx, sale);
  if (!advance || (await correctionOfLeg(tx, row.id))) return;
  const bill = advance.workingOrderId;
  const now = deps.clock.now().instant;
  const reopened = await isReopenedIn(tx, null, bill);
  if (!reopened && (await advancesTakenOff(tx, [sale])).has(sale)) {
    await raiseRefundFound(tx, row, bill, now);
    return;
  }
  const open = await openCorrectionOf(tx, sale);
  if (open && !reopened) return;
  const standing = decimalToCents((await advanceOwnGroups(tx, [sale])).get(sale)!.gross);
  const left = standing - (open ? (await readCorrectionMoney(tx, open)).completed : 0);
  const cents = Math.min(row.appliedAmount, left);
  // Another refund's correction takes this one whole or not at all.
  if (cents <= 0 || (open && cents < row.appliedAmount)) return;
  const { submissionId, reason } = row;
  const authorizedBy = row.authorizedBy!;
  const personId = row.requestedBy!;
  try {
    const { correction } = await openReopenedAdvanceCorrection(
      tx,
      deps,
      cfg,
      saleId(sale),
      { submissionId, gross: centsToDecimal(cents), reason, kept: true },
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
    await raiseRefundFound(tx, row, bill, now);
  }
}

/** {@link correctLate} for every refund still waiting on a deposit of `billId`. One found at the card
 * provider, which nobody here gave, is asked for by whoever reopened the bill and authorized by who
 * approved that, if anybody did. */
export async function correctWaitingLate(
  tx: Transaction,
  deps: InvoiceCorrectionDeps,
  cfg: SaleOriginConfig,
  billId: string,
): Promise<void> {
  const late = await tx
    .select({ row: refunds, by: billReopenings.reopenedBy, approver: billReopenings.authorizedBy })
    .from(refunds)
    .innerJoin(billAdvances, eq(billAdvances.advanceSaleId, refunds.saleId))
    .innerJoin(billPayments, eq(billPayments.id, billAdvances.billPaymentId))
    .leftJoin(
      billReopenings,
      and(eq(billReopenings.workingOrderId, billId), isNull(billReopenings.closedAt)),
    )
    .where(
      and(
        eq(billPayments.workingOrderId, billId),
        uncorrected,
        or(
          isNotNull(refunds.lateRefundOf),
          and(eq(refunds.source, "payment_check"), isNotNull(billReopenings.reopenedBy)),
        ),
      ),
    )
    .orderBy(sql`${refunds}.rowid`);
  for (const { row, by, approver } of late)
    await (row.lateRefundOf
      ? correctLate(tx, deps, storedActingConfig(cfg, row), row)
      : correctLate(tx, deps, cfg, { ...row, requestedBy: by, authorizedBy: approver ?? by }));
}
