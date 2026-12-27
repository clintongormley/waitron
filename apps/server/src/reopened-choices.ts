import { and, eq, exists, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { billReopenings, sales, standingDocumentId, type Transaction } from "@waitron/db";
import { latestVersionIdSql } from "./latest-version-sql.js";
import type { InvoiceChoiceRow } from "./working-order-invoice.js";

/**
 * What the invoice of each of `bills` ever reopened now names, as its latest version does, in place
 * of the choice its order stored before it was issued, which filing never updates. The stored
 * delivery stays only while the tax number does. Leaves out a bill never reopened, whose stored
 * choice stands.
 */
export async function readReopenedChoices(
  tx: Transaction,
  bills: readonly (InvoiceChoiceRow & { id: string })[],
): Promise<Map<string, InvoiceChoiceRow>> {
  if (bills.length === 0) return new Map();
  const latest = alias(sales, "latest_version");
  const invoice = sql`coalesce(${standingDocumentId(sql`${sales.id}`, "invoice")}, ${sales.id})`;
  const named = await tx
    .select({
      billId: sales.workingOrderId,
      recipient: {
        recipientTaxId: latest.counterpartyTaxId,
        recipientLegalName: latest.counterpartyLegalName,
        recipientAddress: latest.counterpartyAddress,
        recipientCountryCode: latest.counterpartyCountryCode,
        recipientIdentifierType: latest.counterpartyIdentifierType,
        recipientIdentifierCountryCode: latest.counterpartyIdentifierCountryCode,
      },
    })
    .from(sales)
    .innerJoin(latest, eq(latest.id, latestVersionIdSql(invoice)))
    .where(
      and(
        inArray(
          sales.workingOrderId,
          bills.map(({ id }) => id),
        ),
        exists(
          tx
            .select({ id: billReopenings.id })
            .from(billReopenings)
            .where(eq(billReopenings.workingOrderId, sales.workingOrderId)),
        ),
      ),
    );
  const filed = new Map(named.map(({ billId, recipient }) => [billId, recipient]));
  return new Map(
    bills.flatMap(({ id, recipientTaxId, invoiceDelivery }) => {
      const recipient = filed.get(id);
      if (recipient === undefined) return [];
      return [
        [
          id,
          {
            invoiceType: recipient.recipientTaxId === null ? "F2" : "F1",
            ...recipient,
            invoiceDelivery: recipient.recipientTaxId === recipientTaxId ? invoiceDelivery : null,
          },
        ] as const,
      ];
    }),
  );
}
