import { sql, type SQL } from "drizzle-orm";
import type { ModuleSearchSource } from "@waitron/module";
import { tableNames } from "./overpaid-bills.js";

export interface TouchingTable {
  readonly table: string;
  /** The one column copied, never null, when the table also changes in ways that leave it as it was:
   * then a changed row counts only if this did change. */
  readonly column?: string;
  /** The ids of the lines the rows `ids` touch. */
  readonly lines: (ids: SQL) => SQL;
}

/** A table the list copies words from, one line for each of its rows that has any. */
export interface SearchSource {
  readonly table: string;
  /** The table's rows with what is joined to them, when that is more than the table. */
  readonly from?: SQL;
  /** What `from` calls the table. */
  readonly row?: string;
  /** The column holding the id a line stands for. */
  readonly id: string;
  /** Read over one row of the table, each a text or null. */
  readonly words: readonly SQL[];
  /** Phone numbers, read likewise and kept as `searchPhone` writes them. */
  readonly phones?: readonly SQL[];
  /** An amount or a card's digits, as `amountFigure` and `cardFigure` write them, or null. */
  readonly figure?: SQL;
  /** Other tables a line copies words from. */
  readonly touchedBy?: readonly TouchingTable[];
  /** The orders the lines `ids` belong to. */
  readonly orders?: (ids: SQL) => SQL;
  /** The sales they belong to, which lead on to their orders. */
  readonly sales?: (ids: SQL) => SQL;
  /** Those of `ids` kept from whoever may see only `zones`, all in `department`. A row that became
   * an order is not: the order's own zone decides. */
  readonly hidden?: (ids: SQL, zones: SQL, department: string | null) => SQL;
}

const AMOUNT = "amount ";
const CARD = "card ";
/** A whole amount in cents, whatever its sign. */
export const amountFigure = (cents: number) => `${AMOUNT}${Math.abs(cents)}`;
export const cardFigure = (last4: string) => `${CARD}${last4}`;

const same = (ids: SQL) => sql`select value from ${ids}`;

/** The names a list of bills shows, and the name and email an online guest left. */
const ORDERS: SearchSource = {
  table: "working_orders",
  from: sql`working_orders wo left join parties p on p.id = wo.party_id
    left join dining_tables dt on dt.id = wo.delivery_table_id
    left join collection_schedule c on c.order_id = wo.id`,
  row: "wo",
  id: "id",
  words: [sql`wo.label`, sql`wo.bill_name`, sql`p.name`, sql`c.name`, sql`c.email`, tableNames],
  touchedBy: [
    {
      table: "parties",
      lines: (ids) => sql`select id from working_orders where party_id in ${ids}`,
    },
    {
      table: "dining_tables",
      column: "label",
      // No index leads from a table to the orders delivered to it, so this reads every order: once,
      // as `union all` leaves the first half its index.
      lines: (ids) => sql`select wo.id from party_tables pt
          join working_orders wo on wo.party_id = pt.party_id where pt.table_id in ${ids}
        union all select id from working_orders where delivery_table_id in ${ids}`,
    },
  ],
  orders: same,
};

const SALES: SearchSource = {
  table: "sales",
  id: "id",
  words: [sql`counterparty_legal_name`, sql`counterparty_tax_id`],
  figure: sql`${AMOUNT} || abs(total)`,
  sales: same,
};

const EMAILED_DOCUMENTS: SearchSource = {
  table: "invoice_deliveries",
  id: "id",
  words: [sql`recipient`],
  sales: (ids) => sql`select sale_id from invoice_deliveries where id in ${ids}`,
};

/** The email a guest left when paying online. */
const GUEST_PAYMENTS: SearchSource = {
  table: "bill_payments",
  id: "id",
  words: [sql`receipt_email`],
  orders: (ids) => sql`select working_order_id from bill_payments where id in ${ids}`,
};

const TENDERS: SearchSource = {
  table: "tenders",
  id: "id",
  words: [],
  figure: sql`${AMOUNT} || amount`,
  sales: (ids) => sql`select sale_id from tenders where id in ${ids}`,
};

const REFUNDS: SearchSource = {
  table: "refunds",
  id: "id",
  words: [],
  figure: sql`case when state = 'completed' then ${AMOUNT} || (applied_amount + tip_amount) end`,
  orders: (ids) => sql`select bp.working_order_id from refunds r
    join bill_payments bp on bp.id = r.bill_payment_id where r.id in ${ids}`,
  sales: (ids) => sql`select sale_id from refunds where id in ${ids} and sale_id is not null`,
};

/** A part payment's card belongs to the bill the payment is on now, which Reopen bill changes. */
const CARDS: SearchSource = {
  table: "payments",
  id: "id",
  words: [],
  figure: sql`case when state in ('captured', 'refunded', 'partially_refunded')
    then ${CARD} || card_last4 end`,
  orders: (ids) => sql`select case when p.bill_payment_id is not null then bp.working_order_id
      when p.sale_id is null then p.working_order_id end
    from payments p left join bill_payments bp on bp.id = p.bill_payment_id where p.id in ${ids}`,
  sales: (ids) => sql`select sale_id from payments
    where id in ${ids} and bill_payment_id is null and sale_id is not null`,
};

const OWN_SOURCES: readonly SearchSource[] = [
  ORDERS,
  SALES,
  EMAILED_DOCUMENTS,
  GUEST_PAYMENTS,
  TENDERS,
  REFUNDS,
  CARDS,
];

function ofModule({
  table,
  words,
  phones,
  order,
  places,
  department,
  deposits,
}: ModuleSearchSource): SearchSource {
  const name = sql.identifier;
  return {
    table,
    id: "id",
    words: words.map((column) => sql`${name(column)}`),
    phones: phones.map((column) => sql`${name(column)}`),
    orders: (ids) => sql`select ${name(order)} from ${name(table)} where id in ${ids}`,
    sales: (ids) =>
      sql`select ${name(deposits.sale)} from ${name(deposits.table)}
        where ${name(deposits.row)} in ${ids}`,
    // A row at no table has a null zone, which SQLite counts as "not in" an empty set.
    hidden: (ids, zones, ownDepartment) => sql`select m.id from ${name(table)} m
      left join ${name(places.table)} p on p.${name(places.row)} = m.id and p.${name(places.place)} is not null
      left join dining_tables dt on dt.id = p.${name(places.place)}
      where m.id in ${ids} and m.${name(order)} is null
        and ((dt.zone_id is not null and dt.zone_id not in ${zones})
        or (p.${name(places.place)} is null and m.${name(department)} <> ${ownDepartment}))`,
  };
}

/** The server's own tables, and those the modules in use add. */
export const searchSources = (modules: readonly ModuleSearchSource[]): readonly SearchSource[] => [
  ...OWN_SOURCES,
  ...modules.map(ofModule),
];
