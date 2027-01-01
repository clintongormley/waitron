import { previewHolidays } from "./hours-totals.js";
import type { HolidayBalance } from "./hours-totals-year.js";
import { shiftLocalDate } from "./shift-local-date.js";
import { isDeepStrictEqual } from "node:util";
import { scheduleDecision, withdrawOpenSwaps, type ShiftTiming } from "./shift-swaps.js";
import { absences } from "./schema/absences.js";
import { eq, sql } from "drizzle-orm";
import { newId, nowIso, readVenueClock, type Transaction } from "@waitron/db";
import { AppError, businessDayAt, isCalendarDate } from "@waitron/shared";
import type { AbsenceKind, AbsenceStatus } from "./schema/absences.js";
// Registers this package's error codes, so `new AppError(...)` below type-checks.
import "./errors.js";

export interface CreateAbsenceInput {
  personId: string;
  kind: AbsenceKind;
  /** `YYYY-MM-DD`, inclusive, as is `endsOn`. */
  startsOn: string;
  endsOn: string;
  note: string | null;
}

export interface SetAbsenceStatusInput {
  absenceId: string;
  status: "approved" | "rejected";
  preview?: unknown;
  beforeRemoval?: (id: string) => Promise<void>;
  /** Null when unattributed. */
  decidedByPersonId: string | null;
  declineReason?: string;
}

/**
 * Records a `requested` absence and returns its id. Throws `absence.overlaps` when the range overlaps
 * an absence for the same person that has not been cancelled.
 */
export async function createAbsence(tx: Transaction, input: CreateAbsenceInput): Promise<string> {
  // Refused here, not left to `absences_range_ck`, so the caller gets a coded error rather than a
  // constraint failure. `YYYY-MM-DD` strings order as dates.
  if (input.endsOn < input.startsOn) {
    throw new AppError("absence.invalid", {
      reason: "ends_before_starts",
    });
  }
  const { rows: conflicts } = await tx.execute<{ one: number }>(sql`
    select 1 as one from absences
    where person_id = ${input.personId} and status <> 'cancelled'
      and starts_on <= ${input.endsOn} and ${input.startsOn} <= ends_on
    limit 1`);
  if (conflicts.length > 0) {
    throw new AppError("absence.overlaps", {
      personId: input.personId,
    });
  }
  // `id` and `created_at` by hand: their defaults are drizzle `$defaultFn`s, which raw SQL skips.
  const { rows } = await tx.execute<{ id: string }>(sql`
    insert into absences (id, person_id, absence_kind, starts_on, ends_on, note, created_at)
    values (
      ${newId()}, ${input.personId}, ${input.kind},
      ${input.startsOn}, ${input.endsOn}, ${input.note}, ${nowIso()}
    )
    returning id`);
  return rows[0]!.id;
}

async function affected(tx: Transaction, id: string) {
  const { rows } = await tx.execute<
    ShiftTiming & { id: string; version: string; status: string }
  >(sql`
    select shifts.id, r.id as version, r.status, starts_at as startsAt, ends_at as endsAt,
      starts_offset_minutes as startsOffsetMinutes, ends_offset_minutes as endsOffsetMinutes
    from absences a join shifts on shifts.person_id=a.person_id
    join roster_versions r on r.id=shifts.roster_version_id
    where a.id=${id} and r.status in ('published','draft')
      and ${shiftLocalDate} between a.starts_on and a.ends_on
    order by starts_at, ends_at, starts_offset_minutes, ends_offset_minutes`);
  const now = Date.now();
  const future = rows.filter((r) => Date.parse(r.startsAt) > now);
  const preview: { remove: ShiftTiming[]; keep: ShiftTiming[] } = { remove: [], keep: [] };
  // A draft and its published shift need one line when their hours match.
  const seen = new Set<string>();
  for (const { startsAt, endsAt, startsOffsetMinutes, endsOffsetMinutes, status } of rows) {
    const upcoming = Date.parse(startsAt) > now;
    if (!upcoming && status === "draft") continue;
    const timing = { startsAt, endsAt, startsOffsetMinutes, endsOffsetMinutes };
    const key = JSON.stringify(timing);
    if (seen.has(key)) continue;
    seen.add(key);
    (upcoming ? preview.remove : preview.keep).push(timing);
  }
  return { future, preview };
}

export async function setAbsenceStatus(
  tx: Transaction,
  input: SetAbsenceStatusInput,
): Promise<void> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    update absences
    set status = ${input.status},
        decided_by_person_id = ${input.decidedByPersonId},
        decline_reason = ${input.status === "rejected" ? (input.declineReason ?? null) : null},
        decided_at = ${nowIso()}
    where id = ${input.absenceId} and status = 'requested'
    returning id`);
  if (rows.length === 0) {
    throw new AppError("absence.not_found", {
      absenceId: input.absenceId,
      ...(await scheduleDecision(tx, "absences", input.absenceId)),
    });
  }
  if (input.status === "rejected") return;
  const { preview, future } = await affected(tx, input.absenceId);
  if (
    !isDeepStrictEqual(
      input.preview === undefined ? { remove: [], keep: [] } : input.preview,
      preview,
    )
  )
    throw new AppError("absence.shifts_changed", {});
  const archives = new Map<string, string>();
  for (const { id, version, status } of future) {
    await input.beforeRemoval?.(id);
    await withdrawOpenSwaps(tx, sql`select ${id}`);
    if (status === "draft") {
      await tx.execute(sql`delete from shifts where id=${id}`);
      continue;
    }
    // Preserve decided swaps without replacing colleagues' published shift ids.
    let archive = archives.get(version);
    if (!archive) {
      archive = newId();
      archives.set(version, archive);
      // Naming a publisher would count the copy as another publication in their export.
      await tx.execute(sql`insert into roster_versions
        (id,period_start,period_end,published_at,status,created_at)
        select ${archive},period_start,period_end,published_at,'superseded',${nowIso()}
        from roster_versions where id=${version}`);
    }
    await tx.execute(sql`update shifts set roster_version_id=${archive} where id=${id}`);
  }
}

export interface PendingAbsenceRow {
  holidayBalances?: HolidayBalance[];
  preview: { remove: ShiftTiming[]; keep: ShiftTiming[] };
  id: string;
  personId: string;
  displayName: string;
  kind: AbsenceKind;
  /** `YYYY-MM-DD`, inclusive. */
  startsOn: string;
  endsOn: string;
  status: AbsenceStatus;
  note: string | null;
  createdAt: string;
}

export async function listPendingAbsences(
  tx: Transaction,
  previewAt?: Date,
): Promise<PendingAbsenceRow[]> {
  const { rows } = await tx.execute<{
    id: string;
    person_id: string;
    display_name: string;
    absence_kind: AbsenceKind;
    starts_on: string;
    ends_on: string;
    status: AbsenceStatus;
    note: string | null;
    created_at: string;
  }>(sql`
    select a.id, a.person_id, p.display_name, a.absence_kind, a.starts_on, a.ends_on, a.status, a.note, a.created_at
    from absences a join persons p on p.id = a.person_id
    where a.status = 'requested'
    order by a.created_at`);
  const pending: PendingAbsenceRow[] = [];
  for (const r of rows) {
    pending.push({
      preview: (await affected(tx, r.id)).preview,
      id: r.id,
      personId: r.person_id,
      displayName: r.display_name,
      kind: r.absence_kind,
      startsOn: r.starts_on,
      endsOn: r.ends_on,
      status: r.status,
      note: r.note,
      createdAt: r.created_at,
    });
  }
  if (!previewAt) return pending;
  const today = businessDayAt(await readVenueClock(tx), previewAt);
  const nextYear = Number(today.slice(0, 4)) + 1;
  // Bound the shared totals read before it chooses the latest month across all requests.
  const requests = pending.filter(({ kind, startsOn, endsOn }) => {
    const last = Number(endsOn.slice(0, 4));
    return kind === "holiday" && last <= nextYear && last <= Number(startsOn.slice(0, 4)) + 1;
  });
  if (requests.length) {
    const balances = await previewHolidays(tx, requests, previewAt, today);
    requests.forEach((row, i) => {
      if (balances[i]!.length) row.holidayBalances = balances[i]!;
    });
  }
  return pending;
}

interface LeaveEdit {
  startsOn: string;
  endsOn: string;
  lastDay: string | null;
  changedByPersonId: string;
  changeId: string;
}

export type LeaveChange = LeaveEdit & { changedAt: string };

export function changeApprovedLeave(
  current: { status: string; startsOn: string; endsOn: string; changes: readonly LeaveChange[] },
  edit: LeaveEdit,
  changedAt: string,
) {
  // A reply may be lost even when another manager has since changed the leave.
  const prior = current.changes.find((change) => change.changeId === edit.changeId);
  if (prior)
    return isDeepStrictEqual(prior, { ...edit, changedAt: prior.changedAt }) ? "retry" : "conflict";
  if (
    current.status !== "approved" ||
    current.startsOn !== edit.startsOn ||
    current.endsOn !== edit.endsOn
  )
    return "conflict";
  const { lastDay } = edit;
  if (
    lastDay !== null &&
    (!isCalendarDate(lastDay) || lastDay < current.startsOn || lastDay >= current.endsOn)
  )
    throw new AppError("absence.invalid", { reason: "invalid_last_day" });
  return {
    status: lastDay === null ? "cancelled" : "approved",
    startsOn: current.startsOn,
    endsOn: lastDay ?? current.endsOn,
    changes: [...current.changes, { ...edit, changedAt }],
  } as const;
}

export async function saveLeaveChange(tx: Transaction, absenceId: string, edit: LeaveEdit) {
  const match = eq(absences.id, absenceId);
  const [current] = await tx.select().from(absences).where(match);
  if (!current) throw new AppError("absence.not_found", { absenceId });
  const result = changeApprovedLeave(current, edit, nowIso());
  if (result === "conflict") throw new AppError("absence.changed", {});
  if (result !== "retry") await tx.update(absences).set(result).where(match);
}
