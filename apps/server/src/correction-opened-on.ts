import { type SQL, sql } from "drizzle-orm";
import { saleReissues, sales } from "@waitron/db";

/**
 * `(select …)` of every sale a correction filed against `invoiceId` can have been opened on
 * (`invoice_corrections.original_sale_id`, the key `invoice_corrections` is indexed by), as
 * `correctionTargetFor` maps each to the invoice it files against: `invoiceId`, the sale it
 * replaced, and the receipt made either of them a full invoice.
 */
export function correctionOpenedOn(invoiceId: string): SQL {
  return sql`(with invoice(id) as (
      select ${invoiceId}
      union all
      select ${sales.correctsSaleId} from ${sales}
        where ${sales.id} = ${invoiceId} and ${sales.replacesOriginal} = 1
    )
    select id from invoice
    union all
    select ${saleReissues.originalSaleId} from ${saleReissues}
      where ${saleReissues.invoiceSaleId} in (select id from invoice))`;
}
