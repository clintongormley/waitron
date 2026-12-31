import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

/**
 * A condition true when the working line `lineId`, or the dish it is an extra of, was taken wholly
 * off its bill after the bill's receipt listed it: the dish is kept in place of deleted (on the
 * receipt, wholly cancelled, charging nothing, in no set menu) and has a `dish.cancelled` event
 * without `quantityBeforeVoid`, which only a whole removal writes. A part cancel writes
 * `quantityBeforeVoid`, and a cancel that keeps the charge writes no event, so a free dish
 * cancelled with its charge kept is not removed although it looks the same in every other table.
 * Putting the dish back on its reopened bill undoes one whole removal, whose event stays.
 *
 * Matched by line id, never by bill: a moved dish keeps its line and its events. The kept-dish
 * conditions repeat `keptCancelled` (`apps/server/src/kept-cancelled-dishes.ts`).
 */
export function removedLine(lineId: SQLWrapper): SQL {
  return sql`exists (select 1
    from working_order_lines removed_line
    join working_order_lines removed_dish
      on removed_dish.id = coalesce(removed_line.parent_line_id, removed_line.id)
    join line_service_cancellations removed_c on removed_c.line_id = removed_dish.id
    where removed_line.id = ${lineId}
      and removed_dish.parent_line_id is null
      and removed_dish.set_menu_role is null
      and removed_dish.line_total = 0
      and removed_c.quantity >= removed_dish.quantity
      and exists (select 1 from sale_line_dishes removed_s
        where removed_s.dish_line_id = removed_dish.id)
      and (select count(*) from order_events removed_e
        where removed_e.line_id = removed_dish.id
          and removed_e.kind = 'dish.cancelled'
          and json_extract(removed_e.detail, '$.quantityBeforeVoid') is null)
        > (select count(*) from reopening_take_offs put_back
          where put_back.put_back_at is not null
            and exists (select 1 from json_each(put_back.before, '$.whole') whole
              where whole.value = removed_dish.id)))`;
}
