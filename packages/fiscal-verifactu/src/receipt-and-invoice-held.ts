import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

/**
 * True when AEAT holds the sale `saleId` names: the newest alta version of it, or of a replacement
 * of it, has a submission accepted with or without errors, and neither the sale nor a replacement
 * of it has a cancellation record. A version is newest when no later alta of its sale fixes it.
 */
export function heldByAeat(saleId: SQL): SQL {
  return originalVersion(saleId, false);
}

export function originalVersion(saleId: SQL, includePending: boolean): SQL {
  return sql`exists (
    with own (id) as (
      select ${saleId}
      union all
      select replacement.id from sales replacement
      where replacement.corrects_sale_id = ${saleId} and replacement.replaces_original = 1
    )
    select 1 from verifactu_records version indexed by verifactu_records_sale_idx
    join verifactu_submissions version_envio on version_envio.registro_id = version.id
    where version.tipo_registro = 'alta' and version.sale_id in (select id from own)
      and version_envio.estado in ('aceptado', 'aceptado_con_errores'
        ${includePending ? sql`, 'pendiente', 'enviando'` : sql``})
      and not exists (
        select 1 from verifactu_records fix where fix.corrects_registro_id = version.id
      )
      and not exists (
        select 1 from verifactu_records cancellation indexed by verifactu_records_sale_idx
        where cancellation.tipo_registro = 'anulacion'
          and cancellation.sale_id in (select id from own)
      )
  )`;
}

/**
 * True when `creditSaleId` is the credit of a receipt made a full invoice (`sale_reissues`) and AEAT
 * holds both the receipt it cancels and the full invoice made with it (see `heldByAeat`): replacing the
 * credit while AEAT lacks either would leave AEAT counting the sale zero. The replacement remedy's
 * admission (./record-remedy-corrective.ts) reads this; the Fiscal filing page's offer
 * (./filing-cases.ts) reads `bothHeld` on the reissue row it has joined.
 */
export function receiptAndInvoiceHeld(creditSaleId: string | SQLWrapper): SQL<boolean> {
  const reissue = {
    originalSaleId: sql`reissue.original_sale_id`,
    invoiceSaleId: sql`reissue.invoice_sale_id`,
  };
  return sql<boolean>`exists (
    select 1 from sale_reissues reissue
    where reissue.credit_sale_id = ${creditSaleId} and ${bothHeld(reissue)}
  )`;
}

/** `receiptAndInvoiceHeld` for a `sale_reissues` row the caller has already found. */
export function bothHeld(reissue: { originalSaleId: SQLWrapper; invoiceSaleId: SQLWrapper }): SQL {
  return sql`(${heldByAeat(sql`${reissue.originalSaleId}`)} and ${heldByAeat(sql`${reissue.invoiceSaleId}`)})`;
}
