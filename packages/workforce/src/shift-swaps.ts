import { shiftLocalDate } from "./shift-local-date.js";
import { eq, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { newId, nowIso, type Transaction } from "@waitron/db";
import { persons } from "@waitron/identity";
import { AppError } from "@waitron/shared";
import { assertPersonExists } from "./body-ids.js";
import { rosterVersions } from "./schema/roster-versions.js";
import { shiftSwaps, type ShiftSwapStatus } from "./schema/shift-swaps.js";
import { shifts } from "./schema/shifts.js";
// Registers this package's error codes, so `new AppError(...)` below type-checks.
import type { ScheduleDecision } from "./errors.js";
import "./errors.js";

export interface RequestSwapInput {
  requestedByPersonId: string;
  fromShiftId: string;
  toPersonId: string;
  /** Null for a one-sided give-away. */
  toShiftId: string | null;
}

export interface AcceptSwapInput {
  swapId: string;
  acceptingPersonId: string;
}

/**
 * Records a `requested` swap and returns its id. The requester must own `fromShift`
 * (`swap.not_permitted`), and a supplied `toShift` must be `toPerson`'s own
 * (`swap.return_shift_not_owned`).
 */
export async function requestSwap(tx: Transaction, input: RequestSwapInput): Promise<string> {
  const fromShift = await shiftForSwap(tx, input.fromShiftId);
  if (fromShift === undefined) {
    throw new AppError("shift.not_found", { shiftId: input.fromShiftId });
  }
  if (fromShift.personId !== input.requestedByPersonId) {
    throw new AppError("swap.not_permitted", {
      personId: input.requestedByPersonId,
    });
  }
  await assertPersonExists(tx, input.toPersonId, "toPersonId");
  const toShift = input.toShiftId === null ? null : await shiftForSwap(tx, input.toShiftId);
  if (input.toShiftId !== null) {
    if (toShift === undefined) {
      throw new AppError("shift.not_found", { shiftId: input.toShiftId });
    }
    if (toShift?.personId !== input.toPersonId) {
      throw new AppError("swap.return_shift_not_owned", {
        shiftId: input.toShiftId,
        personId: input.toPersonId,
      });
    }
  }
  if (!fromShift.available || (input.toShiftId !== null && !toShift?.available)) {
    throw new AppError("swap.shift_unavailable", {});
  }
  assertFuture(fromShift, toShift);
  await assertRecipients(tx, input);
  // `id` and `created_at` by hand: their defaults are drizzle `$defaultFn`s, which raw SQL skips.
  const { rows } = await tx.execute<{ id: string }>(sql`
    insert into shift_swaps (
      id, requested_by_person_id, from_shift_id, to_person_id, to_shift_id, created_at
    ) values (
      ${newId()}, ${input.requestedByPersonId}, ${input.fromShiftId},
      ${input.toPersonId}, ${input.toShiftId}, ${nowIso()}
    )
    returning id`);
  return rows[0]!.id;
}

/**
 * `requested → accepted`, by the swap's `to_person` only. Identity is checked before state, so a
 * non-recipient never learns the swap's state.
 */
export async function acceptSwap(tx: Transaction, input: AcceptSwapInput): Promise<void> {
  const [row] = await selectSwapShifts(tx).where(eq(shiftSwaps.id, input.swapId)).limit(1);
  if (row === undefined) {
    throw new AppError("swap.not_found", { swapId: input.swapId });
  }
  if (row.swap.toPersonId !== input.acceptingPersonId) {
    throw new AppError("swap.not_permitted", { personId: input.acceptingPersonId });
  }
  if (row.swap.status !== "requested") {
    throw new AppError("swap.not_acceptable", { swapId: input.swapId });
  }
  await assertSwappable(tx, row);
  await tx.update(shiftSwaps).set({ status: "accepted" }).where(eq(shiftSwaps.id, input.swapId));
}

function assertFuture(from: { startsAt: string }, to?: { startsAt: string } | null) {
  if (hasStarted(Date.now(), from, to)) throw new AppError("swap.started", {});
}

function hasStarted(now: number, from: { startsAt: string }, to?: { startsAt: string } | null) {
  return Date.parse(from.startsAt) <= now || (to != null && Date.parse(to.startsAt) <= now);
}

export function visibleSwaps(rows: Awaited<ReturnType<typeof selectSwapShifts>>) {
  const now = Date.now();
  return rows.filter(({ swap, fromShift, toShift }) => {
    const decided = swap.status === "approved" || swap.status === "rejected";
    return decided || !hasStarted(now, fromShift, toShift);
  });
}

async function assertRecipients(
  tx: Transaction,
  swap: Pick<RequestSwapInput, "requestedByPersonId" | "toPersonId" | "toShiftId">,
) {
  const other = swap.toShiftId === null ? null : swap.requestedByPersonId;
  const { rows } = await tx.execute(sql`
    select 1 from persons where id in (${swap.toPersonId}, ${other}) and status = 'suspended'`);
  if (rows.length) throw new AppError("swap.suspended", {});
}

async function assertSwappable(
  tx: Transaction,
  row: Awaited<ReturnType<typeof selectSwapShifts>>[number],
) {
  if (swapIsPaused(row)) throw new AppError("swap.shift_unavailable", {});
  if (
    row.fromAvailability !== "available" ||
    (row.swap.toShiftId !== null && row.toAvailability !== "available")
  ) {
    throw new AppError("swap.not_found", { swapId: row.swap.id });
  }
  assertFuture(row.fromShift, row.toShift);
  await assertRecipients(tx, row.swap);
}

export async function scheduleDecision(
  tx: Transaction,
  table: "shift_swaps" | "absences",
  id: string,
): Promise<ScheduleDecision | undefined> {
  const { rows } = await tx.execute<ScheduleDecision>(sql`
    select p.display_name as displayName, r.status as decision
    from ${sql.identifier(table)} r join persons p on p.id = r.decided_by_person_id
    where r.id = ${id} and r.status in ('approved', 'rejected')`);
  return rows[0];
}

export interface DecideSwapInput {
  swapId: string;
  decision: "approved" | "rejected";
  /** Null when unattributed. */
  decidedByPersonId: string | null;
  declineReason?: string;
}

/** `accepted → approved | rejected`. Who may decide is the route's gate, not this verb's. */
export async function decideSwap(tx: Transaction, input: DecideSwapInput): Promise<void> {
  const [row] = await selectSwapShifts(tx).where(eq(shiftSwaps.id, input.swapId)).limit(1);
  if (row === undefined) {
    throw new AppError("swap.not_found", { swapId: input.swapId });
  }
  if (row.swap.status !== "accepted") {
    throw new AppError("swap.not_decidable", {
      swapId: input.swapId,
      ...(await scheduleDecision(tx, "shift_swaps", input.swapId)),
    });
  }
  if (input.decision === "approved") await assertSwappable(tx, row);
  else if (swapIsPaused(row)) {
    throw new AppError("swap.shift_unavailable", {});
  }
  await tx
    .update(shiftSwaps)
    .set({
      status: input.decision,
      decidedByPersonId: input.decidedByPersonId,
      declineReason: input.decision === "rejected" ? input.declineReason : null,
      decidedAt: nowIso(),
    })
    .where(eq(shiftSwaps.id, input.swapId));
  if (input.decision === "approved") {
    const { fromShiftId, toShiftId, requestedByPersonId, toPersonId } = row.swap;
    const { rows } = await tx.execute(sql`
      select 1 from shifts join absences a on
        (shifts.id=${fromShiftId} and a.person_id=${toPersonId}) or
        (shifts.id=${toShiftId} and a.person_id=${requestedByPersonId})
      where a.status='approved'
        and ${shiftLocalDate} between a.starts_on and a.ends_on
      limit 1`);
    if (rows.length) throw new AppError("swap.on_leave", {});
    await tx.update(shifts).set({ personId: toPersonId }).where(eq(shifts.id, fromShiftId));
    if (toShiftId !== null) {
      await tx
        .update(shifts)
        .set({ personId: requestedByPersonId })
        .where(eq(shifts.id, toShiftId));
    }
    await withdrawOpenSwaps(tx, sql`select ${fromShiftId} union all select ${toShiftId}`);
  }
}

export type ShiftTiming = Pick<
  typeof shifts.$inferSelect,
  "startsAt" | "startsOffsetMinutes" | "endsAt" | "endsOffsetMinutes"
>;

export interface PendingSwapRow {
  requester: string;
  offeredTo: string;
  id: string;
  requestedByPersonId: string;
  fromShiftId: string;
  toPersonId: string;
  toShiftId: string | null;
  status: ShiftSwapStatus;
  createdAt: string;
  fromShift: ShiftTiming;
  toShift: ShiftTiming | null;
  paused: boolean;
}

export function selectSwapShifts(tx: Transaction, viewerId?: string) {
  const requester = alias(persons, "requester");
  const offeredTo = alias(persons, "offered_to");
  const returnShift = alias(shifts, "return_shift");
  const returnRoster = alias(rosterVersions, "return_roster");
  return tx
    .select({
      requester: requester.displayName,
      offeredTo: offeredTo.displayName,
      swap: {
        id: shiftSwaps.id,
        requestedByPersonId: shiftSwaps.requestedByPersonId,
        fromShiftId: shiftSwaps.fromShiftId,
        toPersonId: shiftSwaps.toPersonId,
        toShiftId: shiftSwaps.toShiftId,
        status: shiftSwaps.status,
        createdAt: shiftSwaps.createdAt,
      },
      declineReason: shiftSwaps.declineReason,
      otherPersonName: viewerId
        ? sql<string>`(select display_name from persons
        where id = case when ${shiftSwaps.requestedByPersonId} = ${viewerId}
          then ${shiftSwaps.toPersonId} else ${shiftSwaps.requestedByPersonId} end)`
        : sql<null>`null`,
      fromShift: {
        startsAt: shifts.startsAt,
        startsOffsetMinutes: shifts.startsOffsetMinutes,
        endsAt: shifts.endsAt,
        endsOffsetMinutes: shifts.endsOffsetMinutes,
      },
      toShift: {
        startsAt: returnShift.startsAt,
        startsOffsetMinutes: returnShift.startsOffsetMinutes,
        endsAt: returnShift.endsAt,
        endsOffsetMinutes: returnShift.endsOffsetMinutes,
      },
      fromRosterStatus: rosterVersions.status,
      toRosterStatus: returnRoster.status,
      fromHasPublishedHours: (viewerId
        ? hasPublishedSwapHours(rosterVersions, shifts, shiftSwaps.requestedByPersonId)
        : sql`0`
      ).mapWith(Boolean),
      toHasPublishedHours: (viewerId
        ? hasPublishedSwapHours(returnRoster, returnShift, shiftSwaps.toPersonId)
        : sql`0`
      ).mapWith(Boolean),
      fromAvailability: swapShiftAvailability(
        rosterVersions,
        sql`${shifts.personId} = ${shiftSwaps.requestedByPersonId}`,
      ),
      toAvailability: swapShiftAvailability(
        returnRoster,
        sql`${returnShift.personId} = ${shiftSwaps.toPersonId}`,
      ),
    })
    .from(shiftSwaps)
    .innerJoin(requester, eq(requester.id, shiftSwaps.requestedByPersonId))
    .innerJoin(offeredTo, eq(offeredTo.id, shiftSwaps.toPersonId))
    .innerJoin(shifts, eq(shifts.id, shiftSwaps.fromShiftId))
    .leftJoin(returnShift, eq(returnShift.id, shiftSwaps.toShiftId))
    .innerJoin(rosterVersions, eq(rosterVersions.id, shifts.rosterVersionId))
    .leftJoin(returnRoster, eq(returnRoster.id, returnShift.rosterVersionId));
}

export async function listPendingSwaps(tx: Transaction): Promise<PendingSwapRow[]> {
  const rows = await selectSwapShifts(tx)
    .where(eq(shiftSwaps.status, "accepted"))
    .orderBy(shiftSwaps.createdAt);
  return visibleSwaps(rows).map((row) => ({
    ...row.swap,
    requester: row.requester,
    offeredTo: row.offeredTo,
    fromShift: row.fromShift,
    toShift: row.toShift,
    paused: swapIsPaused(row),
  }));
}

export function swapIsPaused(row: {
  fromAvailability: SwapShiftAvailability;
  toAvailability: SwapShiftAvailability;
}): boolean {
  return row.fromAvailability === "draft" || row.toAvailability === "draft";
}

type SwapShiftAvailability = "available" | "draft" | "unavailable";
type RosterColumns = { status: SQLWrapper; periodStart: SQLWrapper; periodEnd: SQLWrapper };

function hasPublishedSwapHours(
  roster: RosterColumns,
  shift: Record<keyof ShiftTiming | "personId", SQLWrapper>,
  personId: SQLWrapper,
) {
  // Copying a week moves open offers to draft shifts. Only show hours that are also published.
  return sql`case
    when ${shift.personId} is not ${personId} then 0
    when ${roster.status} = 'published' then 1
    when ${roster.status} = 'draft' then exists (
      select 1 from roster_versions as published_roster
      join shifts as published_shift on published_shift.roster_version_id = published_roster.id
      where published_roster.period_start = ${roster.periodStart}
        and published_roster.period_end = ${roster.periodEnd}
        and published_roster.status = 'published'
        and published_shift.person_id = ${personId}
        and published_shift.starts_at = ${shift.startsAt}
        and published_shift.starts_offset_minutes = ${shift.startsOffsetMinutes}
        and published_shift.ends_at = ${shift.endsAt}
        and published_shift.ends_offset_minutes = ${shift.endsOffsetMinutes}
    )
    else 0
  end`;
}

function hasDraftRoster(roster: RosterColumns) {
  return sql`exists (
    select 1 from roster_versions as draft
    where draft.period_start = ${roster.periodStart}
      and draft.period_end = ${roster.periodEnd}
      and draft.status = 'draft'
  )`;
}

function swapShiftAvailability(roster: RosterColumns, owned: SQL) {
  return sql<SwapShiftAvailability>`case
    when ${hasDraftRoster(roster)} then 'draft'
    when ${roster.status} = 'published' and ${owned} then 'available'
    else 'unavailable'
  end`;
}

async function shiftForSwap(tx: Transaction, shiftId: string) {
  const [row] = await tx
    .select({
      startsAt: shifts.startsAt,
      personId: shifts.personId,
      available: sql<boolean>`${rosterVersions.status} = 'published'
        and not ${hasDraftRoster(rosterVersions)}`.mapWith(Boolean),
    })
    .from(shifts)
    .innerJoin(rosterVersions, eq(rosterVersions.id, shifts.rosterVersionId))
    .where(eq(shifts.id, shiftId));
  return row;
}

export async function withdrawOpenSwaps(tx: Transaction, affectedShifts: SQL): Promise<void> {
  await tx.execute(sql`
    with affected_shifts(id) as (${affectedShifts})
    delete from shift_swaps where status in ('requested', 'accepted')
      and (from_shift_id in (select id from affected_shifts)
        or to_shift_id in (select id from affected_shifts))`);
}
