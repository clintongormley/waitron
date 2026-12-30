import { sql } from "drizzle-orm";
import { cameBackSql, correctivesOf, type Transaction } from "@waitron/db";
import type { SaleId } from "@waitron/shared";
import { billFingerprints } from "./copied-bill-fingerprint.js";

/** What closing files when the returned corrections stand. */
export const UNCHANGED = { lines: [], split: [], identities: [], changed: false };

/**
 * What another box's corrections of the invoice's money changed is not read from their lines: a
 * give-back's has none. `any`: the bill's own sale `ownId`, or a later document of it, has such
 * corrections. `elsewhere`: one is of a document before `invoiceId`, or of a payment on account's
 * own receipt by a box that also corrected the bill's, which `deltaCents` counts too: a box that
 * gives back what the bill's receipt took off corrects that receipt as well. `untouched`: no answer
 * is held for a copy of the reopened `billId`, so, as a close refuses a bill still waiting for one,
 * no emergency switch or restore left it open for staff (a planned handover asks nothing); and
 * since it was reopened nobody added, took off or moved a dish, even back to the same total, and it
 * holds no discount given here. A dish added since (its id sorts after the reopening's) and taken
 * off again was on no receipt, so it does not count; one a receipt row links does, whatever this
 * clock said, unless each time it was taken off it was put back exactly. A receipt's own discount,
 * or one replacing it, names its record, and a change to what it takes off shows in the price. A
 * dish no receipt row links counts as added unless it was sent, and last moved, before the switch:
 * one its set menu covers changes no price, so the old box filed nothing for it. What is done here
 * is timed by this box's own clock, so this is weaker if that is set back; a dish sent on the old
 * box carries that box's time.
 * `closedThere`: the box taken over last closed it after the last copy, and nobody has changed it
 * or its advances since, so what that box filed stands. A bill an emergency switch found open never
 * goes by `untouched`: matching its first receipt again does not undo what that box filed. No
 * box corrects a reopened bill's money before closing it, so such a correction proves the close;
 * one by an earlier box proves nothing here, as it may predate the reopening. Read before pricing
 * writes the bill's discounts, which it reads. `dishesClosedThere`: the same, whatever has been
 * corrected of its advances since.
 */
export async function readReturnedCorrections(
  tx: Transaction,
  billId: string,
  invoiceId: SaleId,
  ownId: SaleId,
): Promise<{
  deltaCents: number;
  any: boolean;
  elsewhere: boolean;
  untouched: boolean;
  closedThere: boolean;
  dishesClosedThere: boolean;
}> {
  const { deltaCents, some, before, early, closes, proofs, copied, answered, changed } = tx.get<{
    deltaCents: number;
    some: number;
    before: number;
    early: number;
    closes: number;
    proofs: number;
    copied: string | null;
    answered: number;
    changed: number;
  }>(
    sql`select coalesce(sum(c.total), 0) as deltaCents, count(c.id) as some, count(a.operation_id) as closes,
        count(c.id) filter (where ${correctivesOf(sql`c`, sql`${invoiceId}`)} is not true) as before,
        (select coalesce(sum(o.total), 0) from bill_payments p
          join bill_advances d on d.bill_payment_id = p.id
          join sales o on ${correctivesOf(sql`o`, sql`d.advance_sale_id`)}
          join returned_rows b on b.row_id = o.id
          where p.working_order_id = ${billId}
            and o.node_id in (select t.node_id from sales t
              where ${correctivesOf(sql`t`, sql`${ownId}`)})) as early,
        count(a.operation_id) filter (where not exists (select 1 from bill_payments p
          join bill_advances d on d.bill_payment_id = p.id
          join sales o on ${correctivesOf(sql`o`, sql`d.advance_sale_id`)}
          where p.working_order_id = ${billId} and o.node_id <> c.node_id)) as proofs,
        (select copied_fingerprint from working_orders where id = ${billId}) as copied,
        exists (select 1 from copied_bill_answers where working_order_id = ${billId}) as answered,
        exists (select 1 from working_order_lines l where l.working_order_id = ${billId}
            and l.parent_line_id is null and l.set_menu_role is not 'set_menu'
            and not exists (select 1 from sale_line_dishes s where s.dish_line_id = l.id)
            and max(coalesce(l.sent_at, '9'), coalesce((select max(m.at) from order_events m where m.line_id = l.id
              and m.kind = 'dish.moved'), '')) >= (select activated_at from handover_activations
                order by rowid desc limit 1))
          or exists (select 1 from bill_reopenings r join order_events e
              on e.from_order_id = r.working_order_id and e.at >= r.reopened_at
            where r.working_order_id = ${billId} and r.closed_at is null
              and (e.kind = 'dish.moved' or (e.kind = 'dish.cancelled' and (e.line_id < r.id
                or exists (select 1 from sale_line_dishes s where s.dish_line_id = e.line_id))
                and (select count(*) from order_events x where x.line_id = e.line_id
                    and x.kind = 'dish.cancelled' and x.from_order_id = r.working_order_id
                    and x.at >= r.reopened_at)
                  > (select count(*) from reopening_take_offs t where t.reopening_id = r.id
                    and t.put_back_at is not null
                    and exists (select 1 from json_each(t.before, '$.shown.lineIds') off
                      where off.value = e.line_id)))))
          or exists (select 1 from bill_discounts d where d.reapplies_adjustment_id is null
            and (d.working_order_id = ${billId} or d.line_id in (
              select id from working_order_lines where working_order_id = ${billId}))) as changed
      from sales c left join handover_activations a on a.source_node_id = c.node_id
        and a.rowid = (select max(rowid) from handover_activations)
      where ${correctivesOf(sql`c`, sql`${ownId}`)} and c.vat_breakdown <> '[]'
        and ${cameBackSql(sql`c`)}`,
  )!;
  const same = closes > 0 && copied === (await billFingerprints(tx, [billId])).get(billId);
  return {
    deltaCents: deltaCents + early,
    any: some > 0,
    elsewhere: before > 0 || early !== 0,
    untouched: !answered && !changed,
    closedThere: proofs > 0 && same,
    dishesClosedThere: same,
  };
}
