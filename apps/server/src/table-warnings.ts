import { orderEvents, parties, tableInService, type Transaction } from "@waitron/db";
import type { TableSignal } from "@waitron/shared";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { onShownBill } from "./order-group-reads.js";
import { notSetMenuLine } from "./set-menu-bill.js";

type NoOrderWarning = Extract<TableSignal, { kind: "no_order_yet" }>;

export const isOrderArrival = sql<number>`${orderEvents.kind} = 'group.lines_moved'`;
export const placedOrderEvent = or(
  inArray(orderEvents.kind, ["group.submitted", "group.joined"]),
  and(
    eq(orderEvents.kind, "group.lines_moved"),
    sql`json_extract(${orderEvents.detail}, '$.arrived') = 1`,
  ),
)!;

export async function readNoOrderWarnings(
  tx: Transaction,
  tableIds: readonly string[],
  nowMs: number,
): Promise<Map<string, NoOrderWarning>> {
  if (tableIds.length === 0) return new Map();
  const { rows } = await tx.execute<{ party_id: string; due_ms: number }>(sql`
    with recursive candidates(party_id, due_ms) as (
      select distinct parties.id,
        max(
          cast(round(unixepoch(parties.opened_at, 'subsec') * 1000) as integer)
            + departments.no_order_warn_minutes * 60000,
          coalesce(cast(round(unixepoch(parties.no_order_snoozed_until, 'subsec') * 1000) as integer), 0)
        )
      from party_tables
      join parties on parties.id = party_tables.party_id
      join dining_tables on dining_tables.id = party_tables.table_id
      join floor_zones on floor_zones.id = dining_tables.zone_id and floor_zones.active
      join departments on departments.id = floor_zones.department_id
      where party_tables.left_at is null and parties.state = 'open'
        and dining_tables.id in (select value from json_each(${JSON.stringify(tableIds)}))
        and departments.no_order_warn_minutes is not null
        and ${tableInService(sql`dining_tables.id`)}
    ), family(root, id) as (
      select party_id, party_id from candidates where due_ms <= ${nowMs}
      union
      select family.root, parties.id from parties join family on parties.merged_into_party_id = family.id
    )
    select party_id, due_ms from candidates
    where due_ms <= ${nowMs}
      and not exists (
        select 1 from family join order_events on order_events.party_id = family.id
        where family.root = candidates.party_id and ${placedOrderEvent}
          and (not ${isOrderArrival} or exists (
            select 1 from family members
            join working_orders on working_orders.party_id = members.id
            join working_order_lines on working_order_lines.working_order_id = working_orders.id
            where members.root = candidates.party_id and working_order_lines.parent_line_id is null
              and ${onShownBill()} and ${notSetMenuLine()}
          ))
      )
  `);
  return new Map(
    rows.map(({ party_id, due_ms }) => [
      party_id,
      { kind: "no_order_yet", dueAt: new Date(due_ms).toISOString() },
    ]),
  );
}

export async function snoozeNoOrderWarning(
  tx: Transaction,
  tableId: string,
  partyId: string,
  dueAt: string,
  nowMs: number,
): Promise<void> {
  const warning = (await readNoOrderWarnings(tx, [tableId], nowMs)).get(partyId);
  if (warning?.dueAt !== dueAt) return;
  await tx
    .update(parties)
    .set({ noOrderSnoozedUntil: new Date(nowMs + 5 * 60_000).toISOString() })
    .where(eq(parties.id, partyId));
}
