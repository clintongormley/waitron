import { type SQL, sql, isNull, type SQLWrapper } from "drizzle-orm";
import { sales } from "@waitron/db";

/** `with recursive originals(id)`: `saleId` and every sale it was made from, back through
 * corrections, credits and full invoices (`sale_reissues`). */
export function originalsOf(saleId: string): SQL {
  return sql`with recursive originals(id) as (
      select ${saleId}
      union
      select coalesce(s.corrects_sale_id, s.credits_sale_id, ri.original_sale_id) from ${sales} s
        join originals o on s.id = o.id
        left join sale_reissues ri indexed by sale_reissues_invoice_key on ri.invoice_sale_id = s.id
        where coalesce(s.corrects_sale_id, s.credits_sale_id, ri.original_sale_id) is not null
    )`;
}

export function staffBill(advanceBookingId: SQLWrapper): SQL {
  return isNull(advanceBookingId);
}

// The booking's bill exists for reader recovery. Staff open its invoice by sale ID.
export function bookingAdvanceOrder(orderId: SQL): SQL {
  return sql`${orderId} in (select id from working_orders where advance_booking_id is not null)`;
}

export function listedWithoutOrder(sale: SQL): SQL {
  return sql`(${sale}.working_order_id is null or ${bookingAdvanceOrder(sql`${sale}.working_order_id`)}) and ${originalSale(sale)}`;
}

export function originalSale(sale: SQL): SQL {
  return sql`${sale}.corrects_sale_id is null
    and ${sale}.credits_sale_id is null
    and not exists (select 1 from sale_reissues ri indexed by sale_reissues_invoice_key
      where ri.invoice_sale_id = ${sale}.id)`;
}
