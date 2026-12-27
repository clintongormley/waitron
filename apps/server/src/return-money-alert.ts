import type { Logger } from "./logger.js";
import type { CanonicalValue } from "@waitron/membership";
import { recordIncidentOnce } from "@waitron/core";
import { incidents, type Transaction } from "@waitron/db";
import { AppError, jobOrigin } from "@waitron/shared";
import { eq, sql } from "drizzle-orm";
import { readReceiptOrder } from "./receipt-order.js";

type Payment = Record<"id" | "orderId" | "method" | "at", string> & {
  cents: number;
  receipt?: string | null;
};
type Entry = Payment & Awaited<ReturnType<typeof readReceiptOrder>> & { refunded: boolean };

export async function returnMoney(tx: Transaction): Promise<Record<string, CanonicalValue>> {
  const events = tx.all<Payment & { refunded: number }>(sql`
    with unreturned as (
      select b.* from bill_payments b join working_orders w on w.id = b.working_order_id
      where b.state = 'received' and b.method in ('cash','card')
        and not exists (select 1 from tenders t where t.bill_payment_id = b.id
          and (w.status not in ('open','placed') or
            not exists (select 1 from bill_advances a where a.bill_payment_id = b.id)))
    )
    select b.id as id, b.working_order_id as orderId, b.applied + b.held + b.tip as cents,
      b.method, b.received_at as at, 0 as refunded, i.code || '/' || s.invoice_number as receipt
      from unreturned b left join bill_advances a on a.bill_payment_id = b.id
      left join sales s on s.id = a.advance_sale_id left join invoice_series i on i.id = s.series_id
    union all
    select r.id, b.working_order_id, r.applied_amount + r.tip_amount, r.method, r.completed_at, 1, null
      from refunds r left join tenders t on t.id = r.tender_id
      left join bill_advances a on a.advance_sale_id = r.sale_id
      join unreturned b on b.id = coalesce(r.bill_payment_id, t.bill_payment_id, a.bill_payment_id)
      where r.state = 'completed' and r.method in ('cash','card')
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
    const line = { ...event, ...order, refunded: Boolean(event.refunded) };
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
       or exists(select 1 from refunds where id = j.value and state = 'completed')`);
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
          (line.receipt == null || typeof line.receipt === "string") &&
          typeof line.at === "string" &&
          Number.isFinite(Date.parse(line.at)) &&
          typeof line.refunded === "boolean" &&
          (line.method === "card" || line.method === "cash")
        ))
    ) {
      log("warn", "return-records.invalid-payment", { index: i });
      continue;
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
