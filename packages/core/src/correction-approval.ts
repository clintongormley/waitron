import "./errors.js";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import {
  invoiceCorrectionRefunds,
  invoiceCorrections,
  refunds,
  saleLines,
  tenders,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { authorizeApproval, type Authorization } from "@waitron/identity";
import {
  correctionTargetFor,
  correctionTargetsFor,
  earlierCorrectionsOf,
  standsAtCents,
} from "./correction-target.js";
import { AppError, stringToCents, type ErrorParams } from "@waitron/shared";
import type { SaleId } from "@waitron/shared";

/** Reads the invoice_corrections row and refuses `sale.correction_approval_invalid`
 * { invoiceCorrectionId, reason } unless it exists (`not_found`), is open (`not_open`), and either
 * names a sale whose correction target (`correctionTargetFor`) is `correctsSaleId`, the R5's
 * amount, −total, being no more than its gross (`over_amount`), or credits an advance as a
 * back-out does ({@link refuseUnlessBackOutCredit}); then authorizeApproval(authorized_by,
 * "sale.rectify"). Callers pass the corrective's negative total, so −total is the amount
 * credited. */
export async function authorizeCorrectionApproval(
  tx: Transaction,
  /** `correctsSaleId` is already a correction target: a replacement is never itself replaced. */
  args: { invoiceCorrectionId: string; correctsSaleId: SaleId; total: string },
): Promise<Authorization> {
  const { invoiceCorrectionId } = args;
  const [row] = await tx
    .select({
      originalSaleId: invoiceCorrections.originalSaleId,
      gross: invoiceCorrections.gross,
      state: invoiceCorrections.state,
      authorizedBy: invoiceCorrections.authorizedBy,
    })
    .from(invoiceCorrections)
    .where(eq(invoiceCorrections.id, invoiceCorrectionId));
  const refuse = (reason: ApprovalRefusal) =>
    new AppError("sale.correction_approval_invalid", { invoiceCorrectionId, reason });
  if (row === undefined) throw refuse("not_found");
  if (row.state !== "open") throw refuse("not_open");
  const target = await correctionTargetFor(tx, row.originalSaleId as SaleId);
  // At the cent, as recordCorrection stores and files the total.
  const credited = -stringToCents(args.total);
  if (target !== args.correctsSaleId)
    await refuseUnlessBackOutCredit(
      tx,
      invoiceCorrectionId,
      target,
      args.correctsSaleId,
      credited,
      refuse,
    );
  else if (credited > row.gross) throw refuse("over_amount");
  return authorizeApproval(tx, { personId: row.authorizedBy, permission: "sale.rectify" });
}

type ApprovalRefusal = ErrorParams["sale.correction_approval_invalid"]["reason"];

/**
 * Refuses, with `refuse`, unless crediting `credited` cents to the advance `advance` (a correction
 * target) is what backing it out of `target` files: `target` holds a deduction line taking it off
 * (`other_sale`) that no corrective of `target` has reversed (`backed_out`), the correction's
 * completed refunds include one on the payments of an advance `target` takes off
 * (`no_advance_refund`), and `credited` is what the advance stands at, as recordCorrection reads
 * it ({@link standsAtCents}), which is that deduction line's gross (`not_to_zero`). Every advance
 * `target` takes off is credited once any one's payment gave money back (a back-out reverses every
 * deduction line), so the refund may be on another advance's payments.
 */
async function refuseUnlessBackOutCredit(
  tx: Transaction,
  invoiceCorrectionId: string,
  target: SaleId,
  advance: SaleId,
  credited: number,
  refuse: (reason: ApprovalRefusal) => AppError,
): Promise<void> {
  const deductions = await tx
    .select({ id: saleLines.id, advanceId: saleLines.deductsSaleId, gross: saleLines.lineGross })
    .from(saleLines)
    .where(
      and(
        eq(saleLines.saleId, target),
        eq(saleLines.advanceRole, "deduction"),
        isNotNull(saleLines.deductsSaleId),
        isNotNull(saleLines.lineGross),
      ),
    );
  const targets = await correctionTargetsFor(
    tx,
    deductions.map((line) => line.advanceId as SaleId),
  );
  const line = deductions.find((row) => targets.get(row.advanceId as SaleId) === advance);
  if (line === undefined) throw refuse("other_sale");
  if ((await earlierCorrectionsOf(tx, target)).lines.some((row) => row.correctsLineId === line.id))
    throw refuse("backed_out");
  const [fromAdvance] = await tx
    .select({ id: refunds.id })
    .from(invoiceCorrectionRefunds)
    .innerJoin(refunds, eq(refunds.id, invoiceCorrectionRefunds.tenderRefundId))
    .innerJoin(tenders, eq(tenders.id, refunds.tenderId))
    .where(
      and(
        eq(invoiceCorrectionRefunds.invoiceCorrectionId, invoiceCorrectionId),
        eq(refunds.state, "completed"),
        inArray(
          tenders.saleId,
          deductions.map((row) => row.advanceId!),
        ),
      ),
    )
    .limit(1);
  if (fromAdvance === undefined) throw refuse("no_advance_refund");
  const standsAt = await standsAtCents(tx, advance);
  if (credited !== standsAt || standsAt !== -line.gross!) throw refuse("not_to_zero");
}
