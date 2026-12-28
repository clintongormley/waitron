import { saleAtPlace } from "./find-bill-transactions.js";
import { visibleAtPlace, type Place } from "./find-bill-places.js";
import { sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import { centsToDecimal, stringToCents } from "@waitron/shared";
import { listOpenInvoiceCorrections, listWaitingCardRefunds } from "./invoice-corrections.js";
import type { OrderZoneCondition } from "./zone-access.js";

export async function openRefunds(
  tx: Transaction,
  inZones?: OrderZoneCondition,
  place: Place = {},
) {
  const corrections = await listOpenInvoiceCorrections(tx, inZones);
  const waiting = await listWaitingCardRefunds(tx, inZones);
  const { rows } = await tx.execute<{
    id: string;
    bill: string;
    amount: number;
    at: string;
    number: number;
  }>(sql`
    select r.id, wo.order_number as number, bp.working_order_id as bill, r.applied_amount + r.tip_amount as amount, r.created_at as at
    from refunds r join bill_payments bp on bp.id = r.bill_payment_id
    join working_orders wo on wo.id=bp.working_order_id
    where r.state = 'pending' and r.sale_id is null and ${visibleAtPlace(place, inZones)?.(sql`bp.working_order_id`) ?? sql`1`}
    and not exists(select 1 from invoice_correction_refunds cr join invoice_corrections c on c.id = cr.invoice_correction_id
      where cr.tender_refund_id = r.id and c.state = 'open')`);
  const listed = [
    ...corrections.map((correction) => ({
      transactionId: "correction:" + correction.id,
      issuedAt: correction.openedAt,
      amount: correction.gross,
      correction,
    })),
    ...waiting.map((refund) => ({
      transactionId: "pending:" + refund.id,
      issuedAt: refund.createdAt,
      amount: centsToDecimal(stringToCents(refund.appliedAmount) + stringToCents(refund.tipAmount)),
      refund,
    })),
    ...rows.map((r) => ({
      transactionId: "pending:" + r.id,
      issuedAt: r.at,
      amount: centsToDecimal(r.amount),
      refundBillId: r.bill,
      orderNumber: r.number,
    })),
  ];
  if (!listed.length) return [];
  const ids = JSON.stringify(listed.map((r) => r.transactionId));
  const matches = await tx.execute<{ key: string; id: string | null; name: string | null }>(sql`
    select x.key, p.id, p.display_name as name from (
      select 'correction:' || id as key, requested_by, original_sale_id as sale_id from invoice_corrections where state = 'open'
      union all select 'pending:' || id, requested_by, sale_id from refunds where state = 'pending'
    ) x left join persons p on p.id=x.requested_by where x.key in (select value from json_each(${ids}))
    ${place.zoneId || place.departmentId ? sql`and (x.sale_id is null or ${saleAtPlace(sql`x.sale_id`, place)})` : sql.empty()}`);
  const staff = new Map(
    matches.rows.map(({ key, id, name }) => [
      key,
      id === null || name === null ? undefined : { id, name },
    ]),
  );
  return listed
    .filter((row) => (!place.zoneId && !place.departmentId) || staff.has(row.transactionId))
    .map((row) => ({ ...row, staff: staff.get(row.transactionId) }));
}
