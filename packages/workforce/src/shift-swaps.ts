import { eq, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { newId, nowIso, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { assertPersonExists } from "./body-ids.js";
import { rosterVersions } from "./schema/roster-versions.js";
import { shiftSwaps, type ShiftSwapStatus } from "./schema/shift-swaps.js";
import { shifts } from "./schema/shifts.js";
// Registers this package's error codes, so `new AppError(...)` below type-checks.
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
  if (!row.fromAvailable || (row.swap.toShiftId !== null && !row.toAvailable)) {
    throw new AppError("swap.shift_unavailable", {});
  }
  await tx.update(shiftSwaps).set({ status: "accepted" }).where(eq(shiftSwaps.id, input.swapId));
}

export interface DecideSwapInput {
  swapId: string;
  decision: "approved" | "rejected";
  /** Null when unattributed. */
  decidedByPersonId: string | null;
}

/** `accepted → approved | rejected`. Who may decide is the route's gate, not this verb's. */
export async function decideSwap(tx: Transaction, input: DecideSwapInput): Promise<void> {
  const { rows: decided } = await tx.execute<{ id: string }>(sql`
    update shift_swaps
    set status = ${input.decision},
        decided_by_person_id = ${input.decidedByPersonId},
        decided_at = ${nowIso()}
    where id = ${input.swapId} and status = 'accepted'
    returning id`);
  if (decided.length > 0) return;
  const { rows } = await tx.execute<{ status: ShiftSwapStatus }>(sql`
    select status from shift_swaps
    where id = ${input.swapId}
    limit 1`);
  if (rows[0] === undefined) {
    throw new AppError("swap.not_found", { swapId: input.swapId });
  }
  throw new AppError("swap.not_decidable", { swapId: input.swapId });
}

export type ShiftTiming = Pick<
  typeof shifts.$inferSelect,
  "startsAt" | "startsOffsetMinutes" | "endsAt" | "endsOffsetMinutes"
>;

export interface PendingSwapRow {
  id: string;
  requestedByPersonId: string;
  fromShiftId: string;
  toPersonId: string;
  toShiftId: string | null;
  status: ShiftSwapStatus;
  createdAt: string;
  fromShift: ShiftTiming;
  toShift: ShiftTiming | null;
}

export function selectSwapShifts(tx: Transaction) {
  const returnShift = alias(shifts, "return_shift");
  const returnRoster = alias(rosterVersions, "return_roster");
  return tx
    .select({
      swap: {
        id: shiftSwaps.id,
        requestedByPersonId: shiftSwaps.requestedByPersonId,
        fromShiftId: shiftSwaps.fromShiftId,
        toPersonId: shiftSwaps.toPersonId,
        toShiftId: shiftSwaps.toShiftId,
        status: shiftSwaps.status,
        createdAt: shiftSwaps.createdAt,
      },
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
      fromAvailable: sql<boolean>`(${availableRoster(rosterVersions)})
        and ${shifts.personId} = ${shiftSwaps.requestedByPersonId}`.mapWith(Boolean),
      toAvailable: sql<boolean>`(${availableRoster(returnRoster)})
        and ${returnShift.personId} = ${shiftSwaps.toPersonId}`.mapWith(Boolean),
    })
    .from(shiftSwaps)
    .innerJoin(shifts, eq(shifts.id, shiftSwaps.fromShiftId))
    .leftJoin(returnShift, eq(returnShift.id, shiftSwaps.toShiftId))
    .innerJoin(rosterVersions, eq(rosterVersions.id, shifts.rosterVersionId))
    .leftJoin(returnRoster, eq(returnRoster.id, returnShift.rosterVersionId));
}

export async function listPendingSwaps(tx: Transaction): Promise<PendingSwapRow[]> {
  const rows = await selectSwapShifts(tx)
    .where(eq(shiftSwaps.status, "accepted"))
    .orderBy(shiftSwaps.createdAt);
  return rows.map(({ swap, fromShift, toShift }) => ({ ...swap, fromShift, toShift }));
}

function availableRoster(roster: {
  status: SQLWrapper;
  periodStart: SQLWrapper;
  periodEnd: SQLWrapper;
}) {
  return sql<boolean>`${roster.status} = 'published' and not exists (
    select 1 from roster_versions as draft
    where draft.period_start = ${roster.periodStart}
      and draft.period_end = ${roster.periodEnd}
      and draft.status = 'draft'
  )`.mapWith(Boolean);
}

async function shiftForSwap(tx: Transaction, shiftId: string) {
  const [row] = await tx
    .select({ personId: shifts.personId, available: availableRoster(rosterVersions) })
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
