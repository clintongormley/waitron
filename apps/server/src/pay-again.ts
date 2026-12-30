import { sql } from "drizzle-orm";
import { correctivesOf, type Transaction } from "@waitron/db";
import { compareDecimal } from "@waitron/shared";
import type { BillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { recipientOf, type BillCustomerRow } from "./find-bill-bills.js";

/** Counts a card with no answer yet as still owed. */
export const closedAndOwing = (bill: BillBalance): boolean =>
  bill.status === "settled" && compareDecimal(bill.received, bill.total) < 0;

/** For a finished bill that owes, once the payment check has found a refund on it or on its deposit:
 * the edit state its payment names (null for a bill at no table) and the invoice. Undefined for any
 * other bill, and while its table is open, or when its receipt has been corrected, its online order
 * cancelled, or another box issued it. */
export async function payAgainOf(tx: Transaction, bill: BillBalance, nodeId: string) {
  if (!closedAndOwing(bill) || bill.saleId === undefined) return undefined;
  const found = tx.get<{ party_id: string | null } & BillCustomerRow>(sql`select w.party_id,
      w.invoice_type, w.recipient_tax_id, w.recipient_legal_name, w.recipient_identifier_type,
      w.recipient_identifier_country_code
    from sales s join working_orders w on w.id = s.working_order_id
      left join parties t on t.id = w.party_id
    where s.id = ${bill.saleId} and s.node_id = ${nodeId}
      and (t.id is null or t.closed_at is not null)
      and (exists (select 1 from refunds r
        where (r.source = 'payment_check' or (r.state = 'completed' and r.failed_at is not null))
          and (r.sale_id = s.id or r.sale_id in (select a.advance_sale_id from bill_advances a
            join bill_payments p on p.id = a.bill_payment_id where p.working_order_id = w.id)))
        or exists (select 1 from bill_payments p join refunds r on r.bill_payment_id = p.id
          where p.working_order_id = w.id and r.state = 'completed' and r.failed_at is not null))
      and not exists (select 1 from sales c where ${correctivesOf(sql`c`, sql`s.id`)})
      and not exists (select 1 from collection_schedule o
        where o.order_id = w.id and o.cancelled_at is not null)`);
  if (found === undefined) return undefined;
  return {
    edit: found.party_id === null ? null : await readBillEditState(tx, bill.workingOrderId),
    invoice: { invoiceType: found.invoice_type, recipient: recipientOf(found) },
  };
}
