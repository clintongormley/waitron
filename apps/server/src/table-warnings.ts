import { orderEvents, parties, tableInService, type Transaction } from "@waitron/db";
import type { TableSignal } from "@waitron/shared";
import { and, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { onShownBill, readReleaseReminders } from "./order-group-reads.js";
import { notSetMenuLine } from "./set-menu-bill.js";

type TableWarning = Extract<TableSignal, { kind: "no_order_yet" | "quiet_table" }>;

const isOrderArrival = sql<number>`${orderEvents.kind} = 'group.lines_moved'`;
const placedOrderEvent = or(
  inArray(orderEvents.kind, ["group.submitted", "group.joined"]),
  and(
    eq(orderEvents.kind, "group.lines_moved"),
    sql`json_extract(${orderEvents.detail}, '$.arrived') = 1`,
  ),
)!;

export async function readTableWarnings(
  tx: Transaction,
  tableIds: readonly string[],
  nowMs: number,
  fireDeadlines?: ReadonlyMap<string, { fireDueAt?: string }>,
): Promise<Map<string, TableWarning>> {
  const warnings = new Map<string, TableWarning>();
  if (tableIds.length === 0) return warnings;
  const { rows } = await tx.execute<{
    party_id: string;
    no_order_due_ms: number | null;
    quiet_due_ms: number | null;
  }>(sql`
    with recursive requested_parties as (
      select distinct party_id from party_tables
      where left_at is null
        and table_id in (select value from json_each(${JSON.stringify(tableIds)}))
        and ${tableInService(sql`party_tables.table_id`)}
    ), seated as (
      select parties.id, parties.opened_at, parties.no_order_snoozed_until,
        parties.quiet_snoozed_until, min(departments.no_order_warn_minutes) as no_order_warn_minutes,
        case when parties.quiet_settled_at is null then min(departments.quiet_warn_minutes) end as quiet_minutes
      from requested_parties
      join parties on parties.id = requested_parties.party_id
      join party_tables on party_tables.party_id = parties.id
      join dining_tables on dining_tables.id = party_tables.table_id
      join floor_zones on floor_zones.id = dining_tables.zone_id
      join departments on departments.id = floor_zones.department_id
      where party_tables.left_at is null and parties.state = 'open'
        and ${tableInService(sql`dining_tables.id`)}
      group by parties.id
    ), candidates as (
      select *, max(
        ${epochMs(sql`opened_at`)} + no_order_warn_minutes * 60000,
        coalesce(${epochMs(sql`no_order_snoozed_until`)}, 0)
      ) as no_order_due_ms
      from seated
    ), family(root, id) as (
      select id, id from candidates
      where no_order_due_ms <= ${nowMs} or ${epochMs(sql`opened_at`)} + quiet_minutes * 60000 <= ${nowMs}
      union
      select family.root, parties.id from parties join family on parties.merged_into_party_id = family.id
    ), activity as (
      select family.root,
        max(max(parties.opened_at, coalesce(parties.quiet_activity_at, parties.opened_at))) as party_at,
        (select max(order_events.at)
         from family members join order_events on order_events.party_id = members.id
         where members.root = family.root and ${placedOrderEvent}
           and (not ${isOrderArrival} or exists (
             select 1 from family bills
             join working_orders on working_orders.party_id = bills.id
             join working_order_lines on working_order_lines.working_order_id = working_orders.id
             where bills.root = family.root and working_order_lines.parent_line_id is null
               and ${onShownBill()} and ${notSetMenuLine()}
           ))) as placed_at
      from family join parties on parties.id = family.id
      group by family.root
    )
    select candidates.id as party_id,
      case when placed_at is null then no_order_due_ms end as no_order_due_ms,
      case when ${epochMs(sql`candidates.opened_at`)} + quiet_minutes * 60000 <= ${nowMs}
        and (no_order_warn_minutes is null or placed_at is not null) then max(
        ${epochMs(sql`max(
          party_at,
          coalesce(placed_at, party_at),
          coalesce((select max(order_events.at) from family
            join order_events on order_events.party_id = family.id
            where family.root = candidates.id and order_events.kind = 'group.fired'), party_at),
          coalesce((select max(bill_payments.received_at) from family
            join working_orders on working_orders.party_id = family.id
            join bill_payments on bill_payments.working_order_id = working_orders.id
            where family.root = candidates.id and bill_payments.state = 'received'), party_at)
        )`)} + quiet_minutes * 60000,
        coalesce(${epochMs(sql`quiet_snoozed_until`)}, 0)
      ) end as quiet_due_ms
    from candidates join activity on activity.root = candidates.id
  `);
  const quiet = rows.filter(({ quiet_due_ms }) => quiet_due_ms !== null && quiet_due_ms <= nowMs);
  const reminders =
    fireDeadlines === undefined && quiet.length > 0
      ? await readReleaseReminders(
          tx,
          quiet.map(({ party_id }) => party_id),
          { includeNaturalDue: true },
        )
      : undefined;
  for (const { party_id, no_order_due_ms } of rows) {
    if (no_order_due_ms !== null && no_order_due_ms <= nowMs) {
      warnings.set(party_id, {
        kind: "no_order_yet",
        dueAt: new Date(no_order_due_ms).toISOString(),
      });
    }
  }
  for (const { party_id, quiet_due_ms } of quiet) {
    const fireDueAt =
      fireDeadlines?.get(party_id)?.fireDueAt ?? reminders?.get(party_id)?.naturalDueAt;
    if (fireDueAt !== undefined && Date.parse(fireDueAt) <= nowMs) continue;
    warnings.set(party_id, { kind: "quiet_table", dueAt: new Date(quiet_due_ms!).toISOString() });
  }
  return warnings;
}

function epochMs(time: SQL) {
  return sql`cast(round(unixepoch(${time}, 'subsec') * 1000) as integer)`;
}

export async function snoozeTableWarning(
  tx: Transaction,
  tableId: string,
  partyId: string,
  kind: TableWarning["kind"],
  dueAt: string,
  nowMs: number,
): Promise<void> {
  if (!(await isWarningDue(tx, tableId, partyId, kind, dueAt, nowMs))) return;
  const until = new Date(nowMs + 5 * 60_000).toISOString();
  await tx
    .update(parties)
    .set(kind === "no_order_yet" ? { noOrderSnoozedUntil: until } : { quietSnoozedUntil: until })
    .where(eq(parties.id, partyId));
}

export async function checkQuietTable(
  tx: Transaction,
  tableId: string,
  partyId: string,
  dueAt: string,
  nowMs: number,
): Promise<void> {
  if (!(await isWarningDue(tx, tableId, partyId, "quiet_table", dueAt, nowMs))) return;
  await restartQuietCountdown(tx, partyId, nowMs);
}

export async function restartQuietCountdown(
  tx: Transaction,
  partyId: string,
  nowMs: number,
): Promise<void> {
  const at = new Date(nowMs).toISOString();
  await tx
    .update(parties)
    .set({ quietActivityAt: sql`max(coalesce(${parties.quietActivityAt}, ${at}), ${at})` })
    .where(eq(parties.id, partyId));
}

async function isWarningDue(
  tx: Transaction,
  tableId: string,
  partyId: string,
  kind: TableWarning["kind"],
  dueAt: string,
  nowMs: number,
): Promise<boolean> {
  const warning = (await readTableWarnings(tx, [tableId], nowMs)).get(partyId);
  return warning?.kind === kind && warning.dueAt === dueAt;
}
