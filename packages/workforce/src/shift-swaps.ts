import { eq, sql } from "drizzle-orm";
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
  const fromShiftOwner = await shiftOwner(tx, input.fromShiftId);
  if (fromShiftOwner === undefined) {
    throw new AppError("shift.not_found", { shiftId: input.fromShiftId });
  }
  if (fromShiftOwner !== input.requestedByPersonId) {
    throw new AppError("swap.not_permitted", {
      personId: input.requestedByPersonId,
    });
  }
  await assertPersonExists(tx, input.toPersonId, "toPersonId");
  if (input.toShiftId !== null) {
    const toShiftOwner = await shiftOwner(tx, input.toShiftId);
    if (toShiftOwner === undefined) {
      throw new AppError("shift.not_found", { shiftId: input.toShiftId });
    }
    if (toShiftOwner !== input.toPersonId) {
      throw new AppError("swap.return_shift_not_owned", {
        shiftId: input.toShiftId,
        personId: input.toPersonId,
      });
    }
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
  const { rows } = await tx.execute<{ to_person_id: string }>(sql`
    select to_person_id from shift_swaps
    where id = ${input.swapId}
    limit 1`);
  const swap = rows[0];
  if (swap === undefined) {
    throw new AppError("swap.not_found", { swapId: input.swapId });
  }
  if (swap.to_person_id !== input.acceptingPersonId) {
    throw new AppError("swap.not_permitted", {
      personId: input.acceptingPersonId,
    });
  }
  const { rows: accepted } = await tx.execute<{ id: string }>(sql`
    update shift_swaps set status = 'accepted'
    where id = ${input.swapId} and status = 'requested'
    returning id`);
  if (accepted.length === 0) {
    throw new AppError("swap.not_acceptable", { swapId: input.swapId });
  }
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
      fromShiftPersonId: shifts.personId,
      toShiftPersonId: returnShift.personId,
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

async function shiftOwner(tx: Transaction, shiftId: string): Promise<string | undefined> {
  const { rows } = await tx.execute<{ person_id: string }>(sql`
    select person_id from shifts
    where id = ${shiftId}
    limit 1`);
  return rows[0]?.person_id;
}
