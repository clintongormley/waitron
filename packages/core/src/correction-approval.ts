import "./errors.js";
import { and, eq, inArray, or } from "drizzle-orm";
import { invoiceCorrectionRefunds, invoiceCorrections, refunds, tenders } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { authorizeApproval, type Authorization } from "@waitron/identity";
import {
  correctionTargetFor,
  correctionTargetsFor,
  correctionDeductions,
  standsAtCents,
} from "./correction-target.js";
import { AppError, stringToCents, type ErrorParams } from "@waitron/shared";
import type { SaleId } from "@waitron/shared";

export async function authorizeCorrectionApproval(
  tx: Transaction,
  /** `correctsSaleId` is already a correction target: a replacement is never itself replaced. */
  args: { invoiceCorrectionId: string; correctsSaleId: SaleId; total: string; customer: boolean },
): Promise<Authorization | { authorizedBy: null }> {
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
  if (row.authorizedBy === null) {
    if (args.customer && row.originalSaleId !== args.correctsSaleId) throw refuse("other_sale");
    const [refund] = await tx
      .select({ authorizedBy: refunds.authorizedBy })
      .from(invoiceCorrectionRefunds)
      .innerJoin(refunds, eq(refunds.id, invoiceCorrectionRefunds.tenderRefundId))
      .where(
        and(
          eq(invoiceCorrectionRefunds.invoiceCorrectionId, invoiceCorrectionId),
          eq(refunds.saleId, args.correctsSaleId),
          eq(refunds.source, args.customer ? "customer" : "device"),
          eq(refunds.method, "card"),
          eq(refunds.state, "completed"),
          eq(refunds.appliedAmount, row.gross),
        ),
      )
      .limit(1);
    // sales_customer_correction_insert checks the cancellation and original card at insert.
    if (
      refund &&
      row.originalSaleId === args.correctsSaleId &&
      row.gross === -stringToCents(args.total)
    ) {
      if (args.customer) return { authorizedBy: null };
      if (refund.authorizedBy !== null)
        return authorizeApproval(tx, { personId: refund.authorizedBy, permission: "sale.rectify" });
    }
  }
  if (row.authorizedBy === null || args.customer)
    throw new AppError("authorization.not_permitted", { permission: "sale.rectify" });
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
 * completed refunds include one on the payments of an advance `target` takes off, or the provider
 * returned money on one (`no_advance_refund`), and `credited` is what the advance stands at
 * ({@link standsAtCents}), which is that deduction line's gross (`not_to_zero`). Every advance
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
  const deductions = (await correctionDeductions(tx, target)).filter((row) => row.gross !== null);
  const targets = await correctionTargetsFor(
    tx,
    deductions.map((line) => line.advanceId as SaleId),
  );
  const matches = deductions.filter((row) => targets.get(row.advanceId as SaleId) === advance);
  if (!matches.length) throw refuse("other_sale");
  const line = matches.find((row) => !row.reversed);
  if (!line) throw refuse("backed_out");
  const [fromAdvance] = await tx
    .select({ id: refunds.id })
    .from(refunds)
    .leftJoin(invoiceCorrectionRefunds, eq(refunds.id, invoiceCorrectionRefunds.tenderRefundId))
    .innerJoin(tenders, eq(tenders.id, refunds.tenderId))
    .where(
      and(
        or(
          eq(invoiceCorrectionRefunds.invoiceCorrectionId, invoiceCorrectionId),
          eq(refunds.source, "payment_check"),
        ),
        eq(refunds.state, "completed"),
        inArray(
          tenders.saleId,
          deductions.map((row) => row.advanceId),
        ),
      ),
    )
    .limit(1);
  if (fromAdvance === undefined) throw refuse("no_advance_refund");
  const standsAt = await standsAtCents(tx, advance);
  if (credited !== standsAt || standsAt !== -line.gross!) throw refuse("not_to_zero");
}
