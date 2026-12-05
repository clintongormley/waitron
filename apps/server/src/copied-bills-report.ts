import { sql, type SQL } from "drizzle-orm";
import { formatInvoiceNumber } from "@waitron/core";
import { correctivesOf, type Transaction } from "@waitron/db";
import { decimal, sumDecimals, toScale, type Decimal } from "@waitron/shared";
import { readPendingOff } from "./bill-discounts-off-sql.js";
import { listOrders, readCorrectiveNumbers, type OrderStatus } from "./orders-list.js";

export type CopiedBillEnding = "not_answered" | "sold_on_old_box" | "paid_on_old_box" | OrderStatus;

export interface CopiedBillRow {
  billId: string;
  openedAt: string;
  markedBy: "emergency_switch" | "restore";
  orderNumber: number | null;
  label: string | null;
  tables: string[];
  counter: boolean;
  total: Decimal;
  ending: CopiedBillEnding;
  /** The latest answer to "Has this table paid?"; `by` is null for the box's own close. */
  answer: {
    kind: "normal" | "paid_on_old_box" | "sold_on_old_box";
    by: string | null;
    at: string;
    typedNumber: string | null;
  } | null;
  /** This box's invoices for the bill, each with its corrections: the bill's own when this box
   * issued it and no answer names it as the old box's receipt, then those of bills split off or
   * reopened from it here. */
  invoices: { number: string; correctives: string[] }[];
  oldInvoice: {
    number: string | null;
    source: "returned" | "printed" | "typed";
    /** Null for a typed number. */
    paid: boolean | null;
    correctives: string[];
  } | null;
  twoInvoices: { vatOld: Decimal } | null;
}

interface Facts extends Record<string, unknown> {
  id: string;
  status: string;
  marked: number;
  switched: number;
  answer: "normal" | "paid_on_old_box" | "sold_on_old_box" | null;
  by: string | null;
  answered_at: string | null;
  typed: string | null;
  own_id: string | null;
  own_node: string | null;
  own_paid: number;
  printed_id: string | null;
  printed_code: string | null;
  printed_number: number | null;
  printed_paid: number | null;
  returned_id: string | null;
  returned_code: string | null;
  returned_number: number | null;
  returned_paid: number | null;
  returned_vat: string | null;
}

interface Reached extends Record<string, unknown> {
  root: string;
  sale_id: string;
  code: string;
  number: number;
}

type OldInvoice = Omit<NonNullable<CopiedBillRow["oldInvoice"]>, "correctives"> & {
  saleId: string | null;
};

/** Settled, its total plus its correctives' totals above zero, and with no deferred-payment tender
 * (Waitron records no money arriving for one later). */
const PAID = (saleId: SQL) =>
  sql`(exists (select 1 from sale_settlements st where st.sale_id = ${saleId})
    and (select own.total from sales own where own.id = ${saleId})
      + coalesce((select sum(c.total) from sales c where ${correctivesOf(sql`c`, saleId)}), 0) > 0
    and not exists (select 1 from tenders t where t.sale_id = ${saleId} and t.method = 'deferred'))`;

/** Every bill an emergency switch or a restore left for staff: those still marked, and those
 * answered, which clears the mark only for "Not paid". Newest opened first. */
export async function readCopiedBills(tx: Transaction, nodeId: string): Promise<CopiedBillRow[]> {
  const { rows: listed } = await tx.execute<{ id: string }>(sql`
    select id from working_orders where before_restore = 1
    union select working_order_id from copied_bill_answers`);
  if (listed.length === 0) return [];
  const ids = JSON.stringify(listed.map(({ id }) => id));
  const { rows: orders } = await listOrders(
    tx,
    {
      status: "all",
      dates: "any",
      credited: false,
      scope: "all",
      limit: listed.length,
      orderIn: (id) => sql`${id} in (select value from json_each(${ids}))`,
      includeEmptyBills: true,
    },
    await readPendingOff(tx, { bills: listed.map(({ id }) => id) }),
  );
  // The latest answer is the one with the highest bill revision; the old box's invoice for the
  // bill is its ordinary sale linked to it, a paid one first, then the latest issued.
  const { rows: facts } = await tx.execute<Facts>(sql`
    select wo.id as id, wo.status as status, wo.before_restore as marked, wo.copied_fingerprint is not null as switched,
           a.answer as answer, p.display_name as by, a.answered_at as answered_at,
           a.old_invoice_number as typed,
           os.id as own_id, os.node_id as own_node, ${PAID(sql`os.id`)} as own_paid,
           ps.id as printed_id, psr.code as printed_code, ps.invoice_number as printed_number,
           case when ps.id is null then null else ${PAID(sql`ps.id`)} end as printed_paid,
           rs.id as returned_id, rsr.code as returned_code, rs.invoice_number as returned_number,
           case when rs.id is null then null else ${PAID(sql`rs.id`)} end as returned_paid,
           rs.vat_breakdown as returned_vat
    from working_orders wo
    left join copied_bill_answers a on a.working_order_id = wo.id and a.bill_revision =
      (select max(x.bill_revision) from copied_bill_answers x where x.working_order_id = wo.id)
    left join persons p on p.id = a.person_id
    left join sales os on os.working_order_id = wo.id
    left join sales ps on ps.id = a.sale_id
    left join invoice_series psr on psr.id = ps.series_id
    left join sales rs on rs.id = (select l.sale_id from returned_sale_bills l
      join sales o on o.id = l.sale_id
      where l.working_order_id = wo.id and o.corrects_sale_id is null and o.credits_sale_id is null
      order by ${PAID(sql`o.id`)} desc, o.issued_at desc, o.rowid desc limit 1)
    left join invoice_series rsr on rsr.id = rs.series_id
    where wo.id in (select value from json_each(${ids}))`);
  // Each link through its own index, stopping at a bill that has its own row.
  const { rows: reached } = await tx.execute<Reached>(sql`
    with recursive reached(root, id) as (
      select value, value from json_each(${ids})
      union
      select r.root, w.id from reached r
        join working_orders w indexed by working_orders_items_paid_from_idx on w.items_paid_from = r.id
        where w.id not in (select value from json_each(${ids}))
      union
      select r.root, w.id from reached r
        join working_orders w indexed by working_orders_reopened_from_key on w.reopened_from = r.id
        where w.id not in (select value from json_each(${ids}))
    )
    select r.root as root, s.id as sale_id, sr.code as code, s.invoice_number as number
    from reached r
    join sales s on s.working_order_id = r.id
    join invoice_series sr on sr.id = s.series_id
    where r.id <> r.root and s.node_id = ${nodeId}
      and s.corrects_sale_id is null and s.credits_sale_id is null
    order by s.issued_at, s.rowid`);
  const byBill = new Map(facts.map((row) => [row.id, row]));
  const olds = new Map(
    orders.map((order) => [
      order.id,
      oldInvoiceOf(byBill.get(order.id)!, order.invoiceNumber, nodeId),
    ]),
  );
  const correctives = await readCorrectiveNumbers(tx, [
    ...reached.map((row) => row.sale_id),
    ...[...olds.values()].flatMap((old) => (old?.saleId ? [old.saleId] : [])),
  ]);

  return orders.map((order): CopiedBillRow => {
    const fact = byBill.get(order.id)!;
    const oldBoxReceipt = fact.answer === "paid_on_old_box" || fact.answer === "sold_on_old_box";
    const own =
      order.invoiceNumber === null || oldBoxReceipt || fact.own_node !== nodeId
        ? []
        : [{ number: order.invoiceNumber, correctives: order.correctives }];
    const invoices = [
      ...own,
      ...reached
        .filter((row) => row.root === order.id)
        .map((row) => ({
          number: formatInvoiceNumber(row.code, row.number),
          correctives: correctives.get(row.sale_id) ?? [],
        })),
    ];
    const old = olds.get(order.id)!;
    const oldInvoice = old && {
      number: old.number,
      source: old.source,
      paid: old.paid,
      correctives: (old.saleId !== null && correctives.get(old.saleId)) || [],
    };
    return {
      billId: order.id,
      openedAt: order.at,
      markedBy: fact.switched === 1 ? "emergency_switch" : "restore",
      orderNumber: order.orderNumber,
      label: order.label,
      tables: order.tables,
      counter: order.counter,
      total: order.total,
      ending:
        fact.marked === 1 && (fact.status === "open" || fact.status === "placed")
          ? "not_answered"
          : fact.answer === "sold_on_old_box" || fact.answer === "paid_on_old_box"
            ? fact.answer
            : order.status,
      answer:
        fact.answer === null
          ? null
          : { kind: fact.answer, by: fact.by, at: fact.answered_at!, typedNumber: fact.typed },
      invoices,
      oldInvoice,
      twoInvoices:
        oldInvoice?.source === "returned" && oldInvoice.paid === true && invoices.length > 0
          ? { vatOld: vatOf(fact.returned_vat!) }
          : null,
    };
  });
}

function oldInvoiceOf(fact: Facts, ownNumber: string | null, nodeId: string): OldInvoice | null {
  if (fact.returned_code !== null)
    return {
      saleId: fact.returned_id,
      number: formatInvoiceNumber(fact.returned_code, fact.returned_number!),
      source: "returned",
      paid: fact.returned_paid === 1,
    };
  if (fact.printed_code !== null)
    return {
      saleId: fact.printed_id,
      number: formatInvoiceNumber(fact.printed_code, fact.printed_number!),
      source: "printed",
      paid: fact.printed_paid === 1,
    };
  if (ownNumber !== null && fact.own_node !== nodeId)
    return { saleId: fact.own_id, number: ownNumber, source: "printed", paid: fact.own_paid === 1 };
  if (fact.answer === "paid_on_old_box")
    return { saleId: null, number: fact.typed, source: "typed", paid: null };
  return null;
}

function vatOf(breakdown: string): Decimal {
  const rates = JSON.parse(breakdown) as { tax: string }[];
  return toScale(sumDecimals(rates.map(({ tax }) => decimal(tax))), 2);
}
