import { sql, type SQL } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import { foldForSearch } from "@waitron/shared";
import { idSet } from "./find-bill-transactions.js";

/** The most digits a number starting with what was typed may have. */
const MOST_DIGITS = 15;

/** The orders and the sales a typed number names. */
export interface Numbered {
  readonly orders: SQL[];
  readonly sales: SQL[];
}

/** The numbers that start with `typed` and are longer: 1180 to 1189, 11800 to 11899 and so on. */
function longerThan(typed: string): [number, number][] {
  const ranges: [number, number][] = [];
  for (let size = 10, digits = typed.length; digits < MOST_DIGITS; size *= 10, digits++)
    ranges.push([Number(typed) * size, Number(typed) * size + size - 1]);
  return ranges;
}

const rangesOf = (ranges: readonly [number, number][]) =>
  sql`json_each(${JSON.stringify(ranges)}) r`;
const within = (column: SQL) => sql`${column} between r.value ->> 0 and r.value ->> 1`;

const ordersWithin = (ranges: readonly [number, number][]) =>
  sql`select w.id from ${rangesOf(ranges)} cross join working_orders w
    on ${within(sql`w.order_number`)}`;

// The only index over invoice numbers begins with their series.
const salesWithin = (ranges: readonly [number, number][], series: SQL = sql`1`) =>
  sql`select s.id from invoice_series i cross join ${rangesOf(ranges)} cross join sales s
    on s.series_id = i.id and ${within(sql`s.invoice_number`)} where ${series}`;

/** What `typed` names in full, "1187" or "S/1187", and, for a bare number of two digits or more,
 * what only starts with it. */
export function numbered(
  db: Pick<Transaction, "all">,
  typed: string,
): { orders: SQL[]; invoices: SQL[]; startingWith: Numbered } {
  const none = { orders: [], invoices: [], startingWith: { orders: [], sales: [] } };
  const parts = /^(?:(.+)\/)?([1-9]\d*)$/.exec(typed);
  if (parts === null || Number(parts[2]) > Number.MAX_SAFE_INTEGER) return none;
  const [, code, digits] = parts as unknown as [string, string | undefined, string];
  const exact: [number, number][] = [[Number(digits), Number(digits)]];
  if (code !== undefined) {
    const series = db
      .all<{ id: string; code: string }>(sql`select id, code from invoice_series`)
      .filter((row) => foldForSearch(row.code) === foldForSearch(code))
      .map(({ id }) => id);
    const ofSeries = sql`i.id in ${idSet(series)}`;
    return { ...none, invoices: [salesWithin(exact, ofSeries)] };
  }
  const longer = digits.length < 2 ? [] : longerThan(digits);
  return {
    orders: [ordersWithin(exact)],
    invoices: [salesWithin(exact)],
    startingWith: { orders: [ordersWithin(longer)], sales: [salesWithin(longer)] },
  };
}
