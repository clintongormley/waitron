import { sql, type SQL } from "drizzle-orm";
import { tableNames } from "./overpaid-bills.js";

/** A table the list copies words from, one line for each of its rows that has any. */
export interface SearchSource {
  readonly table: string;
  /** The table's rows with what is joined to them, when that is more than the table. */
  readonly from?: SQL;
  /** What `from` calls the table. */
  readonly row?: string;
  /** The column holding the id a line stands for. */
  readonly id: string;
  /** What a change to the table calls that id, when not by the table's own name. */
  readonly namedAs?: string;
  /** Read over one row of the table, each a text or null. */
  readonly words: readonly SQL[];
  /** Other tables a line copies words from, each with the ids of the lines the rows `ids` touch. */
  readonly touchedBy?: readonly { readonly table: string; readonly lines: (ids: SQL) => SQL }[];
  /** Another such table, too costly to follow back: each line keeps the id of the row it copied. */
  readonly copies?: { readonly table: string; readonly id: SQL };
  /** The orders the lines `ids` belong to. */
  readonly orders: (ids: SQL) => SQL;
}

/** The names a list of bills shows. No index leads from a table to the orders delivered to it. */
const ORDERS: SearchSource = {
  table: "working_orders",
  from: sql`working_orders wo left join parties p on p.id = wo.party_id
    left join dining_tables dt on dt.id = wo.delivery_table_id`,
  row: "wo",
  id: "id",
  words: [sql`wo.label`, sql`wo.bill_name`, sql`p.name`, tableNames],
  touchedBy: [
    {
      table: "parties",
      lines: (ids) => sql`select id from working_orders where party_id in ${ids}`,
    },
    {
      table: "dining_tables",
      lines: (ids) => sql`select wo.id from party_tables pt
        join working_orders wo on wo.party_id = pt.party_id where pt.table_id in ${ids}`,
    },
  ],
  copies: { table: "dining_tables", id: sql`wo.delivery_table_id` },
  orders: (ids) => sql`select value from ${ids}`,
};

const ONLINE_GUESTS: SearchSource = {
  table: "collection_schedule",
  id: "order_id",
  namedAs: "working_orders",
  words: [sql`name`, sql`email`],
  orders: (ids) => sql`select value from ${ids}`,
};

export const SEARCH_SOURCES: readonly SearchSource[] = [ONLINE_GUESTS, ORDERS];
