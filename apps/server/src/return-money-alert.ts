import type { Logger } from "./logger.js";
import type { CanonicalValue } from "@waitron/membership";
import { recordIncidentOnce } from "@waitron/core";
import { incidents, tipUsedSql, type Transaction } from "@waitron/db";
import { AppError, jobOrigin } from "@waitron/shared";
import { eq, sql } from "drizzle-orm";
import { readReceiptOrder, tableNames } from "./receipt-order.js";

type Payment = Record<"id" | "orderId" | "method" | "at", string> & {
  cents: number;
  tipCents?: number;
  refundedCents?: number | null;
  receipt?: string | null;
};
type Entry = Payment &
  Awaited<ReturnType<typeof readReceiptOrder>> & { pending?: boolean; refunded: boolean };

export async function returnMoney(tx: Transaction): Promise<Record<string, CanonicalValue>> {
  const events = tx.all<Payment & { pending: number; refunded: number }>(sql`
    with unreturned as (
      select b.*, exists (select 1 from tenders t where t.bill_payment_id = b.id
          and (w.status not in ('open','placed') or
            not exists (select 1 from bill_advances a where a.bill_payment_id = b.id))) as receipted
      from bill_payments b join working_orders w on w.id = b.working_order_id
      where (b.state = 'received' and b.method in ('cash','card'))
         or (b.state = 'pending' and b.method = 'card')
    )
    select b.id as id, b.working_order_id as orderId,
      case when b.receipted then b.held else b.applied + b.held + b.tip end as cents,
      case when b.receipted then 0 else b.tip end as tipCents,
      b.method, coalesce(b.received_at, b.created_at) as at, 0 as refunded, b.state = 'pending' as pending,
      i.code || '/' || s.invoice_number as receipt,
      (select sum(r.applied_amount + r.tip_amount) from refunds r
        where r.sale_id = a.advance_sale_id and r.state = 'completed') as refundedCents
      from unreturned b left join bill_advances a on a.bill_payment_id = b.id
      left join sales s on s.id = a.advance_sale_id left join invoice_series i on i.id = s.series_id
    where (not b.receipted or b.held > 0) and not ${tipUsedSql(sql`b`)}
    union all
    select r.id, b.working_order_id, r.applied_amount + r.tip_amount, r.tip_amount, r.method,
      coalesce(r.completed_at, r.sent_at, r.created_at), 1, r.state = 'pending', null, null
      from refunds r left join tenders t on t.id = r.tender_id
      left join bill_advances a on a.advance_sale_id = r.sale_id
      join unreturned b on b.id = coalesce(r.bill_payment_id, t.bill_payment_id, a.bill_payment_id)
      where not ${tipUsedSql(sql`r`)} and (not b.receipted or ((b.held > 0 or r.kept_tip_amount > 0)
          and r.bill_payment_id = b.id and r.sale_id is null))
        and ((r.state = 'completed' and r.method in ('cash','card','outside_waitron'))
          or (r.state = 'pending' and r.method = 'card'))
    order by at desc, refunded, id`);
  if (!events.length) return {};
  const ids: string[] = [];
  const lines: Entry[] = [];
  let budget = 240 * 1024;
  for (const { id } of events) {
    const bytes = Buffer.byteLength(JSON.stringify(id)) + 1;
    // Leave room for payment details even when the IDs alone would fill the request.
    if (budget - bytes < 16 * 1024) break;
    budget -= bytes;
    ids.push(id);
  }
  for (const event of events.slice(0, ids.length)) {
    const order = await readReceiptOrder(tx, event.orderId);
    if (order.orderLabel === null) {
      const [saved] = tx.all<{ label: string | null }>(sql`
        select ${tableNames} as label from working_orders wo join parties p on p.id = wo.party_id
        left join dining_tables dt on dt.id = wo.delivery_table_id where wo.id = ${event.orderId}`);
      order.orderLabel = saved?.label ?? null;
    }
    const line = {
      ...event,
      ...order,
      pending: Boolean(event.pending),
      refunded: Boolean(event.refunded),
    };
    budget -= Buffer.byteLength(JSON.stringify(line)) + 1;
    if (budget < 0) break;
    lines.push(line);
  }
  return { money: { ids, lines, overflow: ids.length < events.length } };
}

const code = "bill.returned_payment_conflict";

export async function warnMissingMoney(tx: Transaction, value: unknown, now: Date, log: Logger) {
  if (!value || typeof value !== "object") return;
  const { ids, lines, overflow } = value as { ids: string[]; lines: Entry[]; overflow: boolean };
  if (!Array.isArray(ids) || !Array.isArray(lines) || typeof overflow !== "boolean") return;
  const known = tx.all<{ id: string }>(sql`
    select value as id from json_each(${JSON.stringify(ids)}) j
    where exists(select 1 from bill_payments where id = j.value and state = 'received')
       or exists(select 1 from refunds where id = j.value and state = 'completed')
       or exists(select 1 from returned_refund_matches where returned_refund_id = j.value)`);
  const seen = new Set(known.map((row) => row.id));
  const history = tx.all<{ id: string; params: string; handled: string | null }>(sql`
    select id, params, acknowledged_at as handled from incidents
    where code = ${code} and sale_id is null`);
  const open = history.find((row) => !row.handled);
  const params: {
    ids: string[];
    lines: (Entry & { held: boolean })[];
    more: number;
    overflow: boolean;
  } = open ? JSON.parse(open.params) : { ids: [], lines: [], more: 0, overflow: false };
  for (const row of history) for (const id of JSON.parse(row.params).ids) seen.add(id);
  const before = params.ids.length;
  for (const [i, id] of ids.entries()) {
    if (seen.has(id)) continue;
    const line = lines[i];
    if (
      typeof id !== "string" ||
      (i < lines.length &&
        !(
          line &&
          line.id === id &&
          typeof line.orderId === "string" &&
          Number.isSafeInteger(line.cents) &&
          line.cents > 0 &&
          Number.isSafeInteger(line.orderNumber) &&
          (line.orderLabel === null || typeof line.orderLabel === "string") &&
          (line.tipCents == null ||
            (Number.isSafeInteger(line.tipCents) &&
              line.tipCents >= 0 &&
              line.tipCents <= line.cents)) &&
          (line.refundedCents == null ||
            (Number.isSafeInteger(line.refundedCents) && line.refundedCents >= 0)) &&
          (line.receipt == null || typeof line.receipt === "string") &&
          typeof line.at === "string" &&
          Number.isFinite(Date.parse(line.at)) &&
          typeof line.refunded === "boolean" &&
          (line.pending === undefined ||
            (typeof line.pending === "boolean" && (!line.pending || line.method === "card"))) &&
          (line.method === "card" ||
            line.method === "cash" ||
            (line.refunded && line.method === "outside_waitron"))
        ))
    ) {
      log("warn", "return-records.invalid-payment", { index: i });
      continue;
    }
    if (line?.pending) {
      const copied = line.refunded
        ? sql`select 1 from refunds where id = ${id}`
        : sql`select 1 from bill_payments where id = ${id}`;
      if (tx.all(copied).length) continue;
    }
    seen.add(id);
    params.ids.push(id);
    if (!line || params.lines.length >= 20) params.more++;
    else {
      const held = tx.all(sql`select 1 from working_orders where id = ${line.orderId}`).length > 0;
      params.lines.push({ ...line, held });
    }
  }
  if (params.ids.length === before) return;
  params.lines.sort((a, b) => a.at.localeCompare(b.at) || Number(a.refunded) - Number(b.refunded));
  params.overflow ||= overflow;
  // Only an unhandled warning can collect further entries from the returning box.
  if (open) await tx.update(incidents).set({ params }).where(eq(incidents.id, open.id));
  else
    await recordIncidentOnce(tx, {
      origin: jobOrigin("handover_return"),
      detectedAt: now,
      severity: "warning",
      error: new AppError(code, params),
    });
}
