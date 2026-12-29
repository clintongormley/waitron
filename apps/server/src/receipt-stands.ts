import { and, eq, notExists, or, sql, type SQL } from "drizzle-orm";
import { alias, type SQLiteColumn } from "drizzle-orm/sqlite-core";
import { saleReissues, sales, saleVoids, type Transaction } from "@waitron/db";
import type { invoiceDeliveries } from "@waitron/db";
import { originalMayBeOut } from "@waitron/printing";
import { deliversAsFullInvoiceSql } from "./invoice-selection.js";

const reissuedReplacement = alias(sales, "owed_reissued_replacement");
const reissueCredit = alias(sales, "owed_reissue_credit");

/**
 * Neither voided nor made a full invoice, whose customer gets the full invoice instead: a receipt
 * made one, or that receipt's replacement filed before it was, which the full invoice's credit
 * cancelled. A replacement filed afterwards is a document of its own, still owed. A void of the
 * receipt does not count for its replacement. `saleId` names `sales.id` or a column equal to it.
 */
export function neitherVoidedNorReissued(q: Transaction, saleId: SQLiteColumn): SQL {
  return and(
    notExists(
      q
        .select({ one: sql`1` })
        .from(saleVoids)
        .where(eq(saleVoids.saleId, saleId)),
    ),
    notExists(
      q
        .select({ one: sql`1` })
        .from(saleReissues)
        .where(eq(saleReissues.originalSaleId, saleId)),
    ),
    notExists(
      q
        .select({ one: sql`1` })
        .from(reissuedReplacement)
        .innerJoin(
          saleReissues,
          eq(saleReissues.originalSaleId, reissuedReplacement.correctsSaleId),
        )
        .innerJoin(reissueCredit, eq(reissueCredit.id, saleReissues.creditSaleId))
        .where(
          and(
            eq(reissuedReplacement.id, saleId),
            eq(reissuedReplacement.replacesOriginal, true),
            // Filing order, which the box's clock does not reorder.
            sql`${reissuedReplacement}.rowid < ${reissueCredit}.rowid`,
          ),
        ),
    ),
  )!;
}

/**
 * A full invoice, or any other document {@link neitherVoidedNorReissued} keeps. `saleId` names
 * `sales.id` or a column equal to it, and the caller's query has `sales` in its FROM.
 */
export function listableDocument(q: Transaction, saleId: SQLiteColumn): SQL {
  return or(deliversAsFullInvoiceSql(), neitherVoidedNorReissued(q, saleId))!;
}

/** Whether {@link listableDocument} keeps the sale. */
export async function documentStands(tx: Transaction, saleId: string): Promise<boolean> {
  const found = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(and(eq(sales.id, saleId), listableDocument(tx, sales.id)));
  return found.length > 0;
}

type Made = Pick<typeof invoiceDeliveries.$inferSelect, "designation" | "saleId">;
/** Whether an email or office page made now says it is a copy, even one recorded as the original. */
export async function saysCopy(tx: Transaction, { designation, saleId }: Made): Promise<boolean> {
  if (designation === "duplicate" || (await originalMayBeOut(tx, saleId))) return true;
  return !(await documentStands(tx, saleId));
}
