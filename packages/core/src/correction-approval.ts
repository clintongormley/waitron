import "./errors.js";
import { and, eq, isNotNull } from "drizzle-orm";
import { invoiceCorrections, saleLines } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { authorizeApproval, type Authorization } from "@waitron/identity";
import { correctionTargetFor } from "./correction-target.js";
import { AppError, stringToCents } from "@waitron/shared";
import type { SaleId } from "@waitron/shared";

/** Reads the invoice_corrections row and refuses `sale.correction_approval_invalid`
 * { invoiceCorrectionId, reason } unless it exists (`not_found`), is open (`not_open`), names a
 * sale whose correction target (`correctionTargetFor`) is `correctsSaleId` or holds a deduction
 * line taking off an advance whose correction target is `correctsSaleId` (`other_sale`), and the
 * R5's amount, −total, is no more than its gross, or than that deduction line's gross for an
 * advance (`over_amount`); then authorizeApproval(authorized_by, "sale.rectify"). Callers pass the
 * corrective's negative total, so −total is the amount credited. */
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
  const refuse = (reason: "not_found" | "not_open" | "other_sale" | "over_amount") =>
    new AppError("sale.correction_approval_invalid", { invoiceCorrectionId, reason });
  if (row === undefined) throw refuse("not_found");
  if (row.state !== "open") throw refuse("not_open");
  const target = await correctionTargetFor(tx, row.originalSaleId as SaleId);
  const most =
    target === args.correctsSaleId ? row.gross : await deductionOf(tx, target, args.correctsSaleId);
  if (most === null) throw refuse("other_sale");
  // At the cent, as recordCorrection stores and files the total.
  if (-stringToCents(args.total) > most) throw refuse("over_amount");
  return authorizeApproval(tx, { personId: row.authorizedBy, permission: "sale.rectify" });
}

/** The gross, in cents, of the deduction line of `saleId` taking off an advance whose correction
 * target is `advanceTarget`; null when it has none. A back-out credits each such advance to zero
 * under the approval of the correction that backs it out. */
async function deductionOf(
  tx: Transaction,
  saleId: SaleId,
  advanceTarget: SaleId,
): Promise<number | null> {
  const lines = await tx
    .select({ advanceId: saleLines.deductsSaleId, gross: saleLines.lineGross })
    .from(saleLines)
    .where(
      and(
        eq(saleLines.saleId, saleId),
        eq(saleLines.advanceRole, "deduction"),
        isNotNull(saleLines.deductsSaleId),
      ),
    );
  for (const line of lines)
    if ((await correctionTargetFor(tx, line.advanceId as SaleId)) === advanceTarget)
      return -(line.gross ?? 0);
  return null;
}
