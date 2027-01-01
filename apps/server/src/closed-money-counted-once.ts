import { sql } from "drizzle-orm";
import { cameBackSql, correctivesOf, receivedBeforeTip, type Transaction } from "@waitron/db";
import {
  type AdvanceExcess,
  type ClosedBillMoney,
  advanceExcesses,
  closedBillMoney,
  givenBackSql,
  heldInAdvances,
  undecidedPayments,
  wholeOverpaidSql,
} from "./closed-bill-money.js";
import { billFingerprints } from "./copied-bill-fingerprint.js";
import { groupBy } from "./group-by.js";

/** One line of a box's correction of a bill, its money in cents. */
interface ChangeLine {
  /** Its correction's place in filing order. */
  filed: number;
  /** {@link filedByDifference}. */
  difference: number;
  bill: string;
  node: string;
  gross: number;
  /** The row it takes from, and what that row charged; null on a line that charges a dish. */
  row: string | null;
  face: number | null;
  /** What it charges, or what the row it takes from charged; null when that is not known. */
  product: string | null;
  /** It may charge again a dish the bill already charged. */
  again: number;
  /** Come back from the box a takeover left behind, or filed here since: the latest takeover that
   * found the bill reopened and whose box's corrections of it are back. */
  from: "theirs" | "ours" | null;
  /** Its dish may have been on the bill at that takeover, and no row filed before it charges it. */
  held: number;
  copied: string | null;
}

/** Whether the line `l` of the correction `c` was filed here by the difference
 * (`differenceFromFiled`): it names nothing, and is no set menu's own row. */
export const filedByDifference = sql<number>`(c.restates_sale_id is null
  and l.corrects_line_id is null and l.product_id is null and l.set_menu_role is null
  and not ${cameBackSql(sql`c`)}
  and not exists (select 1 from sale_line_dishes d where d.sale_line_id = l.id))`;

/**
 * What two boxes' corrections certainly took off each of these bills twice, in cents; no entry for
 * a bill with nothing certain. Give-backs are left out. The larger of two readings, each no more
 * than was really taken twice, but for two cases named below:
 *
 * - a row both boxes took off whole cannot come off again. What was charged again for a dish may be
 *   that row's, so it lowers the answer: every charge that came back, as it names no dish, and here
 *   one naming no dish or a dish another row links; but not one of another product that only one box
 *   charged. A dish first charged by a correction here, and not known to be sent after the switch,
 *   may be one both boxes held: what is charged for it here beyond the old box's charges lowers it
 *   too;
 * - on a bill nobody changed here since the copy of a takeover that found it reopened, all filed here
 *   since is in what the box taken over filed after that copy.
 *
 * Anything else both took off, as part of a row each, may be two changes and is not counted.
 *
 * Too much is counted by the first when a dish both held is taken off here and charged by the old
 * box alone, or is sent here only after the switch and taken off by the old box.
 */
export async function takenOffTwice(
  tx: Transaction,
  billIds: readonly string[],
): Promise<Map<string, number>> {
  const twice = new Map<string, number>();
  if (billIds.length === 0 || !tx.get(sql`select 1 from handover_activations`)) return twice;
  const lines = tx.all<ChangeLine>(sql`
    select s.working_order_id as bill, c.node_id as node, l.line_gross as gross,
      l.corrects_line_id as row, r.line_gross as face,
      iif(l.corrects_line_id is null, l.product_id, r.product_id) as product,
      not exists (select 1 from sale_line_dishes d where d.sale_line_id = l.id)
        or exists (select 1 from sale_line_dishes d join sale_line_dishes o on o.dish_line_id = d.dish_line_id
          and o.sale_line_id <> d.sale_line_id where d.sale_line_id = l.id) as again,
      case when ${cameBackSql(sql`c`)} then iif(c.node_id = a.source_node_id, 'theirs', null)
        when c.issued_at > a.activated_at then 'ours' end as "from",
      exists (select 1 from sale_line_dishes d join working_order_lines w on w.id = d.dish_line_id
        where d.sale_line_id = coalesce(r.id, l.id) and coalesce(w.sent_at, '') <= a.activated_at
          and not exists (select 1 from sale_line_dishes o
            join sale_lines ol on ol.id = o.sale_line_id join sales os on os.id = ol.sale_id
            where o.dish_line_id = d.dish_line_id and os.issued_at <= a.activated_at)) as held,
      wo.copied_fingerprint as copied, c.rowid as filed,
      ${filedByDifference} as difference
    from sales s join working_orders wo on wo.id = s.working_order_id
    join sales c on ${correctivesOf(sql`c`, sql`s.id`)}
    join sale_lines l on l.sale_id = c.id
    left join sale_lines r on r.id = l.corrects_line_id
    left join handover_activations a on a.rowid = (select max(h.rowid) from handover_activations h
      join bill_reopenings b on b.working_order_id = wo.id and b.reopened_at <= h.activated_at
        and coalesce(b.closed_at > h.activated_at, 1)
      where exists (select 1 from returned_sale_bills rb
        join sales rs on rs.id = rb.sale_id
        where rb.working_order_id = wo.id and rs.node_id = h.source_node_id))
    where s.working_order_id in (select value from json_each(${JSON.stringify(billIds)}))
      and l.deducts_sale_id is null and not ${givenBackSql(sql`c`)}`);
  const bills = groupBy(lines, ({ bill }) => bill);
  const holds = await billFingerprints(tx, [...bills.keys()]);
  for (const [bill, all] of bills) {
    // Whatever came before a difference is in it, so only what was filed since can count twice.
    const settled = Math.max(0, ...all.filter((line) => line.difference).map(({ filed }) => filed));
    const changes = all.filter(({ filed }) => filed > settled);
    if (changes.length === 0) continue;
    let whole = 0;
    const off = new Set<string | null>();
    for (const taken of groupBy(changes, ({ row }) => row).values()) {
      const { row, face } = taken[0]!;
      if (row === null || face === null || face <= 0) continue;
      const boxes = [...groupBy(taken, ({ node }) => node).values()];
      const extra = Math.max(0, boxes.filter((own) => sum(own) <= -face).length - 1);
      whole += face * extra;
      if (extra > 0) off.add(taken[0]!.product);
    }
    const charged = changes.filter(({ row }) => row === null);
    const unrelated = ({ node, product }: ChangeLine) =>
      product !== null &&
      !off.has(null) &&
      !off.has(product) &&
      charged.every((other) => other.node === node || other.product !== product);
    whole -= sum(charged.filter((line) => line.again && !unrelated(line)));
    const held = changes.filter((line) => line.from === "ours" && line.held);
    for (const [product, ours] of groupBy(held, (line) => line.product)) {
      const theirs = charged.filter((line) => line.from === "theirs" && line.product === product);
      whole -= Math.max(0, sum(ours) - sum(theirs));
    }
    const unchanged =
      changes.some(({ from }) => from === "theirs") && changes[0]!.copied === holds.get(bill);
    const copied = unchanged ? -sum(changes.filter(({ from }) => from === "ours")) : 0;
    if (Math.max(whole, copied) > 0) twice.set(bill, Math.max(whole, copied));
  }
  return twice;
}

const sum = (lines: readonly { gross: number }[]) =>
  lines.reduce((cents, { gross }) => cents + gross, 0);

/** The most each of these closed bills can be overpaid in all, in cents, once what two boxes took
 * off it is counted once ({@link takenOffTwice}); no entry for a bill nothing limits. */
export async function mostOverpaid(
  tx: Transaction,
  billIds: readonly string[],
): Promise<Map<string, number>> {
  const twice = await takenOffTwice(tx, billIds);
  const most = new Map<string, number>();
  for (const [bill, cents] of twice) {
    const whole = tx.get<{ cents: number }>(sql`
      select ${wholeOverpaidSql(sql`s.id`, sql`s.working_order_id`)} as cents
      from sales s where s.working_order_id = ${bill}`)!;
    most.set(bill, Math.max(0, whole.cents - cents));
  }
  return most;
}

/** What a bill's payments other than its advances still hold, tips aside, in cents. */
const heldByOwn = (tx: Transaction, billId: string) =>
  tx.get<{ cents: number }>(sql`
    select coalesce(sum(${receivedBeforeTip(sql`p`)}
      - coalesce((select sum(r.applied_amount) from refunds r
          where r.bill_payment_id = p.id and +r.state = 'completed'), 0)
      - coalesce((select sum(r.applied_amount) from tenders t join refunds r on r.sale_id = t.sale_id
          and r.tender_id = t.id where t.bill_payment_id = p.id and +r.state = 'completed'), 0)), 0) as cents
    from bill_payments p where p.working_order_id = ${billId} and p.state = 'received'
      and not exists (select 1 from bill_advances a where a.bill_payment_id = p.id)`)!.cents;

/** {@link advanceExcesses}, holding no more in all than what {@link mostOverpaid} leaves once the
 * bill's own payments have given back all they hold. `most` is that figure where
 * {@link closedMoneyCountedOnce} has read it. */
export async function advanceExcessesOnce(
  tx: Transaction,
  billId: string,
  most?: number,
): Promise<AdvanceExcess[]> {
  const excesses = advanceExcesses(tx, billId);
  if (excesses.length === 0) return [];
  const whole = most ?? (await mostOverpaid(tx, [billId])).get(billId) ?? Infinity;
  let left = whole === Infinity ? whole : Math.max(0, whole - heldByOwn(tx, billId));
  return excesses.flatMap((excess) => {
    const over = Math.max(0, excess.held - left);
    left -= excess.held - over;
    const declared = excess.declared - over;
    return declared > 0 ? [{ ...excess, held: excess.held - over, declared }] : [];
  });
}

/** {@link closedBillMoney}, a bill overpaid by no more than {@link mostOverpaid}: `most` in all, and
 * `own` in its own payments, beside its advances'. Both are `Infinity` for a bill nothing limits. */
export async function closedMoneyCountedOnce(
  tx: Transaction,
  billIds: readonly string[],
): Promise<Map<string, ClosedBillMoney & { most: number; own: number }>> {
  const limits = await mostOverpaid(tx, billIds);
  const answers = new Map<string, ClosedBillMoney & { most: number; own: number }>();
  for (const [billId, { kept, owed }] of await closedBillMoney(tx, billIds)) {
    const most = limits.get(billId);
    if (most === undefined) {
      answers.set(billId, { kept, owed, most: Infinity, own: Infinity });
      continue;
    }
    const own = most - heldInAdvances(await advanceExcessesOnce(tx, billId, most));
    const setAside = await undecidedPayments(tx, billId, undefined, own);
    const left = setAside.reduce((cents, move) => cents - move.cents, own);
    answers.set(billId, { kept, owed: Math.max(owed, -left), most, own });
  }
  return answers;
}
