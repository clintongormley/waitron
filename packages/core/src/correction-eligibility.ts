import { and, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { sales, taxpayer, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import type { SaleId } from "@waitron/shared";
import "./errors.js";

export function requireSupportedCorrection(counterpartyTaxId: string | null, saleId: SaleId): void {
  if (counterpartyTaxId !== null) {
    throw new AppError("sale.correction_unsupported", { saleId });
  }
}

/** A full invoice's corrective needs an invoice naming a customer. */
export function requireFullInvoiceCorrection(
  counterpartyTaxId: string | null,
  saleId: SaleId,
): void {
  if (counterpartyTaxId === null) {
    throw new AppError("sale.correction_unsupported", { saleId });
  }
}

/**
 * A reason, when present, is "article_80", "other" or "other_if_restated"; a whole credit of a full
 * invoice states one, and "other" and "other_if_restated" are only ever a full invoice's. Typed
 * `unknown` because a request body is not typechecked.
 */
export function requireWholeCreditReason(
  fullInvoice: boolean,
  wholeInvoice: boolean,
  reason: unknown,
  saleId: SaleId,
): void {
  const known = reason === "article_80" || reason === "other" || reason === "other_if_restated";
  if (
    (reason !== undefined && !known) ||
    (fullInvoice && wholeInvoice && reason === undefined) ||
    ((reason === "other" || reason === "other_if_restated") && !fullInvoice)
  ) {
    throw new AppError("sale.correction_unsupported", { saleId });
  }
}

/**
 * A full invoice's corrective is filed against a full invoice or its replacement, never against an
 * earlier correction by differences, which the regime refuses only after a number is taken.
 */
export function requireFullInvoiceOriginal(
  original: { correctsSaleId: string | null; replacesOriginal: boolean },
  saleId: SaleId,
): void {
  if (original.correctsSaleId !== null && !original.replacesOriginal) {
    throw new AppError("sale.correction_unsupported", { saleId });
  }
}

/** A corrective other than a replacement is never corrected again. */
export function refuseCorrectiveTarget(original: {
  correctsSaleId: string | null;
  replacesOriginal: boolean;
}): void {
  if (original.correctsSaleId !== null && !original.replacesOriginal) {
    throw new AppError("sale.correction_not_admitted", { reason: "not_simplified" });
  }
}

/** The business's registered address as it is now, which every full invoice core writes names. */
export async function requireTaxpayerDomicile(tx: Transaction): Promise<string> {
  const [row] = await tx.select({ domicile: taxpayer.taxpayerDomicile }).from(taxpayer);
  if (!row?.domicile?.trim()) throw new AppError("fiscal.taxpayer_domicile_missing", {});
  return row.domicile;
}

/** Whether `saleId` is a credit (`sales.credits_sale_id`), a credit's replacement, or neither. */
async function creditRoleOf(
  tx: Transaction,
  saleId: SaleId,
): Promise<"credit" | "replacement" | null> {
  const replaced = alias(sales, "replaced");
  const [row] = await tx
    .select({ creditsSaleId: sales.creditsSaleId, replacedCredits: replaced.creditsSaleId })
    .from(sales)
    .leftJoin(
      replaced,
      and(eq(replaced.id, sales.correctsSaleId), eq(sales.replacesOriginal, true)),
    )
    .where(eq(sales.id, saleId));
  if (row?.creditsSaleId != null) return "credit";
  return row?.replacedCredits != null ? "replacement" : null;
}

/** A credit, or a credit's replacement, is never corrected: refused
 * `sale.correction_not_admitted` with reason `credit`. */
export async function refuseCreditCorrection(tx: Transaction, saleId: SaleId): Promise<void> {
  if ((await creditRoleOf(tx, saleId)) !== null) {
    throw new AppError("sale.correction_not_admitted", { reason: "credit" });
  }
}

/** A credit may be replaced once; its replacement is not replaced again: refused
 * `sale.correction_not_admitted` with reason `credit`. */
export async function refuseCreditReplacementTarget(
  tx: Transaction,
  saleId: SaleId,
): Promise<void> {
  if ((await creditRoleOf(tx, saleId)) === "replacement") {
    throw new AppError("sale.correction_not_admitted", { reason: "credit" });
  }
}
