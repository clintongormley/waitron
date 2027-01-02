import { sql, type SQL } from "drizzle-orm";
import { billAdvances, billPayments, originalsOf, returnedSaleBills, sales } from "@waitron/db";

/** The `RefExterna` a record is sent with: its own id and, after a `/`, its bill's id without the
 * time it starts with, as AEAT takes 60 characters. */
export function referenceOf(recordId: string, billId: string | null): string {
  return billId === null ? recordId : `${recordId}/${billId.slice(15)}`;
}

/** The record id in a reference AEAT returned; none in one given twice, which is read as a list. */
export function recordIn(reference: unknown): string | undefined {
  return typeof reference === "string" ? reference.split("/")[0] : undefined;
}

/** The bill of the sale `saleId` or of the one it was made from; null when none has one. An advance's
 * receipt takes the bill its payment is on now, which a split can change after the receipt is sent. */
export function billOfSale(saleId: SQL): SQL<string | null> {
  return sql`(${originalsOf(saleId)}
    select coalesce(${sales.workingOrderId}, ${returnedSaleBills.workingOrderId},
        ${billPayments.workingOrderId}) as bill
      from originals join ${sales} on ${sales.id} = originals.id
      left join ${returnedSaleBills} on ${returnedSaleBills.saleId} = ${sales.id}
      left join ${billAdvances} on ${billAdvances.advanceSaleId} = ${sales.id}
      left join ${billPayments} on ${billPayments.id} = ${billAdvances.billPaymentId}
      where bill is not null limit 1)`;
}
