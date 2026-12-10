import { desc, eq, or, sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import type { AbsenceKind, AbsenceStatus } from "./schema/absences.js";
import type { rosterVersionStatus } from "./schema/roster-versions.js";
import { shiftSwaps, type ShiftSwapStatus } from "./schema/shift-swaps.js";
import { shiftLocalDate } from "./shift-local-date.js";
import { selectSwapShifts, type ShiftTiming } from "./shift-swaps.js";

// "A staff member sees only their own rows" is enforced by these `person_id` predicates and by the
// route passing the session's person — never by the database.

export interface ListShiftsForPersonInput {
  personId: string;
  /** `YYYY-MM-DD`, inclusive, compared against each shift's local wall date. */
  from: string;
  /** `YYYY-MM-DD`, exclusive. */
  to: string;
}

export interface PersonShiftRow {
  id: string;
  startsAt: string;
  startsOffsetMinutes: number;
  endsAt: string;
  endsOffsetMinutes: number;
  description: string | null;
  rosterVersionId: string;
}

export type SwapDirection = "offered_to_me" | "requested_by_me";

export interface PersonSwapRow {
  id: string;
  requestedByPersonId: string;
  fromShiftId: string;
  toPersonId: string;
  toShiftId: string | null;
  status: ShiftSwapStatus;
  createdAt: string;
  direction: SwapDirection;
  fromShift: ShiftTiming | null;
  toShift: ShiftTiming | null;
}

export interface PersonAbsenceRow {
  id: string;
  personId: string;
  kind: AbsenceKind;
  /** `YYYY-MM-DD`, inclusive. */
  startsOn: string;
  endsOn: string;
  status: AbsenceStatus;
  note: string | null;
  createdAt: string;
}

export async function listShiftsForPerson(
  tx: Transaction,
  input: ListShiftsForPersonInput,
): Promise<PersonShiftRow[]> {
  const { rows } = await tx.execute<{
    id: string;
    starts_at: string;
    starts_offset_minutes: number;
    ends_at: string;
    ends_offset_minutes: number;
    roster_version_id: string;
  }>(sql`
    select shifts.id, starts_at, starts_offset_minutes, ends_at,
      ends_offset_minutes, roster_version_id
    from shifts
    join roster_versions rv on rv.id = shifts.roster_version_id and rv.status = 'published'
    where person_id = ${input.personId}
      and ${shiftLocalDate} >= ${input.from}
      and ${shiftLocalDate} < ${input.to}
    order by starts_at`);
  return rows.map((r) => ({
    id: r.id,
    startsAt: r.starts_at,
    startsOffsetMinutes: r.starts_offset_minutes,
    endsAt: r.ends_at,
    endsOffsetMinutes: r.ends_offset_minutes,
    description: null,
    rosterVersionId: r.roster_version_id,
  }));
}

function canShowSwapHours(
  status: (typeof rosterVersionStatus.enumValues)[number] | null,
  decided: boolean,
  stillAssigned: boolean,
): boolean {
  return decided
    ? status === "published" || status === "superseded"
    : status === "published" && stillAssigned;
}

/** A self-swap, which nothing in the database refuses, reports `requested_by_me`. */
export async function listSwapsForPerson(
  tx: Transaction,
  input: { personId: string },
): Promise<PersonSwapRow[]> {
  const rows = await selectSwapShifts(tx)
    .where(
      or(
        eq(shiftSwaps.requestedByPersonId, input.personId),
        eq(shiftSwaps.toPersonId, input.personId),
      ),
    )
    .orderBy(desc(shiftSwaps.createdAt));
  return rows.map((row) => {
    const { swap, fromShift, toShift, fromRosterStatus, toRosterStatus } = row;
    const decided = swap.status === "approved" || swap.status === "rejected";
    return {
      ...swap,
      direction: swap.requestedByPersonId === input.personId ? "requested_by_me" : "offered_to_me",
      fromShift: canShowSwapHours(
        fromRosterStatus,
        decided,
        row.fromShiftPersonId === swap.requestedByPersonId,
      )
        ? fromShift
        : null,
      toShift: canShowSwapHours(toRosterStatus, decided, row.toShiftPersonId === swap.toPersonId)
        ? toShift
        : null,
    };
  });
}

export async function listAbsencesForPerson(
  tx: Transaction,
  input: { personId: string },
): Promise<PersonAbsenceRow[]> {
  const { rows } = await tx.execute<{
    id: string;
    person_id: string;
    absence_kind: AbsenceKind;
    starts_on: string;
    ends_on: string;
    status: AbsenceStatus;
    note: string | null;
    created_at: string;
  }>(sql`
    select id, person_id, absence_kind, starts_on, ends_on, status, note, created_at
    from absences
    where person_id = ${input.personId}
    order by starts_on desc`);
  return rows.map((r) => ({
    id: r.id,
    personId: r.person_id,
    kind: r.absence_kind,
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    status: r.status,
    note: r.note,
    createdAt: r.created_at,
  }));
}
