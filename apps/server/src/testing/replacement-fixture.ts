import { and, eq } from "drizzle-orm";
import { allocateInvoiceNumber, invoiceSeries, sales } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { saleId as brandSaleId, stringToCents } from "@waitron/shared";
import type { SaleId } from "@waitron/shared";

type VatBreakdown = (typeof sales.$inferInsert)["vatBreakdown"];

/**
 * Inserts a corrective of `correctsSaleId` directly, numbered next in its node's corrective
 * series — `full_corrective` when the corrected sale names a customer, else `corrective` — made
 * when the node has none: a replacement repeating the corrected sale's total and
 * customer (with `supplyDay`, the real day of the sale), or, with `total`, an ordinary corrective
 * such as a refund of a replacement; with `restates` as well, a restatement of that sale coming to
 * `restatedTotal`. `vatBreakdown` and `restatedVatBreakdown` default to none.
 */
export async function insertCorrective(
  tx: Transaction,
  correctsSaleId: string,
  change:
    | { replaces: true; supplyDay?: string }
    | {
        total: string;
        restates?: string;
        restatedTotal?: string;
        vatBreakdown?: VatBreakdown;
        restatedVatBreakdown?: VatBreakdown;
      },
): Promise<SaleId> {
  const [corrected] = await tx.select().from(sales).where(eq(sales.id, correctsSaleId));
  const full = corrected!.counterpartyTaxId !== null;
  const purpose = full ? "full_corrective" : "corrective";
  const [found] = await tx
    .select({ id: invoiceSeries.id })
    .from(invoiceSeries)
    .where(and(eq(invoiceSeries.nodeId, corrected!.nodeId), eq(invoiceSeries.purpose, purpose)));
  const series =
    found ??
    (
      await tx
        .insert(invoiceSeries)
        .values({ nodeId: corrected!.nodeId, code: full ? "RF" : "R", purpose })
        .returning({ id: invoiceSeries.id })
    )[0];
  const invoiceNumber = await allocateInvoiceNumber(tx, series!.id);
  const replaces = "replaces" in change;
  const [row] = await tx
    .insert(sales)
    .values({
      source: corrected!.source,
      deviceId: corrected!.deviceId,
      nodeId: corrected!.nodeId,
      seriesId: series!.id,
      invoiceNumber,
      issuedAt: corrected!.issuedAt,
      issuedOffsetMinutes: corrected!.issuedOffsetMinutes,
      total: replaces ? corrected!.total : stringToCents(change.total),
      vatBreakdown: replaces ? corrected!.vatBreakdown : (change.vatBreakdown ?? []),
      locale: corrected!.locale,
      invoiceLocales: corrected!.invoiceLocales,
      fiscalBackend: corrected!.fiscalBackend,
      fiscalState: "recorded",
      correctsSaleId,
      replacesOriginal: replaces,
      correctionReason: replaces ? "other" : "article_80",
      ...(replaces
        ? {
            supplyDay: change.supplyDay ?? null,
            counterpartyTaxId: corrected!.counterpartyTaxId,
            counterpartyLegalName: corrected!.counterpartyLegalName,
            counterpartyCountryCode: corrected!.counterpartyCountryCode,
            counterpartyIdentifierType: corrected!.counterpartyIdentifierType,
            counterpartyIdentifierCountryCode: corrected!.counterpartyIdentifierCountryCode,
            counterpartyAddress: corrected!.counterpartyAddress,
          }
        : {}),
      ...("restates" in change && change.restates !== undefined
        ? {
            restatesSaleId: change.restates,
            restatedTotal: stringToCents(change.restatedTotal!),
            restatedVatBreakdown: change.restatedVatBreakdown ?? [],
          }
        : {}),
    })
    .returning({ id: sales.id });
  return brandSaleId(row!.id);
}
