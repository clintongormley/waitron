import { addDay } from "@waitron/shared";
import { plannedMinutes, type ShiftWork } from "./contract-hours.js";
import { readBreakRule } from "./pay-periods.js";
import { entryDate } from "./record-period.js";
import { desc, eq, or, sql } from "drizzle-orm";
import { BUSINESS_DAY_SETTINGS, readSettings, type Transaction } from "@waitron/db";
import type { AbsenceKind, AbsenceStatus } from "./schema/absences.js";
import type { rosterVersionStatus } from "./schema/roster-versions.js";
import { shiftSwaps, type ShiftSwapStatus } from "./schema/shift-swaps.js";
import { shiftLocalDate } from "./shift-local-date.js";
import { selectSwapShifts, swapIsPaused, visibleSwaps, type ShiftTiming } from "./shift-swaps.js";

// "A staff member sees only their own rows" is enforced by these `person_id` predicates and by the
// route passing the session's person — never by the database.

export interface ListShiftsForPersonInput {
  personId: string;
  /** `YYYY-MM-DD`, inclusive, compared against each shift's local wall date. */
  from: string;
  /** `YYYY-MM-DD`, exclusive. */
  to: string;
}

export interface PersonShiftRow extends ShiftWork {
  timeZone?: string;
  departmentId?: string;
  stationId?: string;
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
  toPersonId: string | null;
  offers?: PersonSwapRow[];
  myOffer?: PersonSwapRow;
  unchosen?: boolean;
  toShiftId: string | null;
  status: ShiftSwapStatus;
  declineReason?: string;
  createdAt: string;
  otherPersonName: string | null;
  direction: SwapDirection;
  paused: boolean;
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
  previousEndsOn?: string;
  status: AbsenceStatus;
  note: string | null;
  declineReason?: string;
  createdAt: string;
}

export async function listShiftsForPerson(
  tx: Transaction,
  input: ListShiftsForPersonInput,
): Promise<PersonShiftRow[]> {
  const shifts: PersonShiftRow[] = (await publishedShifts(tx, input, input.personId, true)).map(
    ({ shift }) => shift,
  );
  let zone: string | undefined;
  for (const shift of shifts) {
    if (
      shift.startsOffsetMinutes !== shift.endsOffsetMinutes &&
      (shift.setupNote || shift.cleanupNote)
    ) {
      zone ??= (await readSettings(tx, BUSINESS_DAY_SETTINGS)).doc.timeZone;
      shift.timeZone = zone;
    }
  }
  return shifts;
}

/** `listShiftsForPerson`, each with its minutes of work: a break that does not count is left out. */
export async function listOwnShifts(
  tx: Transaction,
  { personId, from, to }: ListShiftsForPersonInput,
): Promise<(PersonShiftRow & { plannedMinutes: number })[]> {
  // One break covers touching shifts, also when the period's edge falls between them.
  const around = await listShiftsForPerson(tx, {
    personId,
    from: addDay(from, -1),
    to: addDay(to, 1),
  });
  const minutes = plannedMinutes(
    around.map(({ id, startsAt, endsAt }) => ({ shiftId: id, personId, startsAt, endsAt })),
    await readBreakRule(tx),
  );
  return around.flatMap((shift) => {
    const date = entryDate({ eventAt: shift.startsAt, offsetMinutes: shift.startsOffsetMinutes });
    return from <= date && date < to ? [{ ...shift, plannedMinutes: minutes.get(shift.id)! }] : [];
  });
}

export async function publishedShifts(
  tx: Transaction,
  input: { from: string; to: string },
  personId: string | null,
  includeWork = false,
) {
  const { rows } = await tx.execute<{
    person_id: string;
    department_id: string | null;
    station_id: string | null;
    id: string;
    starts_at: string;
    starts_offset_minutes: number;
    ends_at: string;
    ends_offset_minutes: number;
    setup_minutes?: number;
    setup_note?: string | null;
    cleanup_minutes?: number;
    cleanup_note?: string | null;
    roster_version_id: string;
  }>(sql`
    select shifts.id, person_id, department_id, station_id, starts_at, starts_offset_minutes, ends_at,
      ends_offset_minutes, roster_version_id
      ${includeWork ? sql`, setup_minutes, setup_note, cleanup_minutes, cleanup_note` : sql``}
    from shifts
    join roster_versions rv on rv.id = shifts.roster_version_id and rv.status = 'published'
    where ${personId === null ? sql`1` : sql`person_id = ${personId}`}
      and ${shiftLocalDate} >= ${input.from}
      and ${shiftLocalDate} < ${input.to}
    order by starts_at`);
  return rows.map((r) => ({
    personId: r.person_id,
    shift: {
      ...(r.department_id === null ? {} : { departmentId: r.department_id }),
      ...(r.station_id === null ? {} : { stationId: r.station_id }),
      ...(r.setup_minutes &&
        r.setup_note && { setupMinutes: r.setup_minutes, setupNote: r.setup_note }),
      ...(r.cleanup_minutes &&
        r.cleanup_note && { cleanupMinutes: r.cleanup_minutes, cleanupNote: r.cleanup_note }),
      id: r.id,
      startsAt: r.starts_at,
      startsOffsetMinutes: r.starts_offset_minutes,
      endsAt: r.ends_at,
      endsOffsetMinutes: r.ends_offset_minutes,
      description: null,
      rosterVersionId: r.roster_version_id,
    },
  }));
}

function canShowSwapHours(
  status: (typeof rosterVersionStatus.enumValues)[number] | null,
  decided: boolean,
  hasPublishedHours: boolean,
): boolean {
  return decided ? status === "published" || status === "superseded" : hasPublishedHours;
}

/** A self-swap, which nothing in the database refuses, reports `requested_by_me`. */
export async function listSwapsForPerson(
  tx: Transaction,
  input: { personId: string },
): Promise<PersonSwapRow[]> {
  const rows = await selectSwapShifts(tx, input.personId)
    .where(
      or(
        eq(shiftSwaps.requestedByPersonId, input.personId),
        eq(shiftSwaps.toPersonId, input.personId),
        sql`${shiftSwaps.toPersonId} is null and exists
          (select 1 from persons where id = ${input.personId} and status = 'active')`,
      ),
    )
    .orderBy(desc(shiftSwaps.createdAt), desc(shiftSwaps.id));
  const result: PersonSwapRow[] = [];
  const replies = new Map<string, PersonSwapRow[]>();
  for (const row of visibleSwaps(rows)) {
    const { swap, fromShift, toShift, fromRosterStatus, toRosterStatus } = row;
    const decided = swap.status === "approved" || swap.status === "rejected";
    const item: PersonSwapRow = {
      ...swap,
      otherPersonName: row.otherPersonName,
      ...(row.declineReason && { declineReason: row.declineReason }),
      direction: swap.requestedByPersonId === input.personId ? "requested_by_me" : "offered_to_me",
      paused: !decided && swapIsPaused(row),
      fromShift: canShowSwapHours(fromRosterStatus, decided, row.fromHasPublishedHours)
        ? fromShift
        : null,
      toShift: canShowSwapHours(toRosterStatus, decided, row.toHasPublishedHours) ? toShift : null,
    };
    if (row.requestId && !decided) {
      const offers = replies.get(row.requestId) ?? [];
      offers.push(item);
      replies.set(row.requestId, offers);
    } else if (row.requestId) {
      if (swap.toPersonId === input.personId) result.push({ ...item, unchosen: true });
    } else result.push(item);
  }
  for (const item of result) {
    if (item.toPersonId !== null) continue;
    const offers = replies.get(item.id) ?? [];
    if (item.direction === "requested_by_me") item.offers = offers.reverse();
    else if (offers[0]) item.myOffer = offers[0];
  }
  return result;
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
    previous_end: string | null;
    status: AbsenceStatus;
    note: string | null;
    decline_reason: string | null;
    created_at: string;
  }>(sql`
    select id, person_id, absence_kind, starts_on, ends_on, status, note, decline_reason, created_at,
      case when status = 'approved' then json_extract(changes, '$[#-1].endsOn') end as previous_end
    from absences
    where person_id = ${input.personId}
    order by starts_on desc`);
  return rows.map((r) => ({
    id: r.id,
    personId: r.person_id,
    kind: r.absence_kind,
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    ...(r.previous_end && { previousEndsOn: r.previous_end }),
    status: r.status,
    note: r.note,
    ...(r.decline_reason && { declineReason: r.decline_reason }),
    createdAt: r.created_at,
  }));
}
