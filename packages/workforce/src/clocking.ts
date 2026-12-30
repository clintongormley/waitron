import { asc, eq, inArray, sql } from "drizzle-orm";
import {
  insertInChunks,
  isUniqueViolation,
  newId,
  nowIso,
  statementChunks,
  type Transaction,
} from "@waitron/db";
import { projectCorrectionItems } from "./attendance-responses.js";
import { attendanceAnswers } from "./schema/attendance-responses.js";
import { effectiveClockEntries } from "./effective-entries.js";
import { entryDate } from "./record-period.js";
import { saveTipAssignments } from "./tip-assignments.js";
import { AppError, type BusinessDayClock } from "@waitron/shared";
import type { Origin } from "@waitron/shared";
import { assertPersonExists } from "./body-ids.js";
import { appendToChain } from "./chain.js";
import {
  requestCorrection,
  approveCorrection,
  decideCorrection,
  authorKindFor,
} from "./corrections.js";
import type {
  CorrectionRequestInput,
  CorrectionApprovalInput,
  CorrectionDecisionInput,
} from "./corrections.js";
export type {
  CorrectionRequestInput,
  CorrectionApprovalInput,
  CorrectionDecisionInput,
} from "./corrections.js";
import { recordAutomaticClose, confirmAutomaticEntry } from "./automatic-entries.js";
import { rosterVersions } from "./schema/roster-versions.js";
import { shiftSwaps } from "./schema/shift-swaps.js";
import { shifts } from "./schema/shifts.js";
import { withdrawOpenSwaps } from "./shift-swaps.js";
import type { AutomaticCloseInput, AutomaticConfirmationInput } from "./automatic-entries.js";
export type { AutomaticCloseInput, AutomaticConfirmationInput } from "./automatic-entries.js";
import {
  readLatestLiveEntry,
  readPeriodEntries,
  readTimeRecord,
  type TimeRecordQuery,
} from "./record-reads.js";
import type { TimeRecord } from "./record-types.js";
import {
  dailyContractedTargetMinutes,
  groupByPerson,
  projectWorkSessions,
  summarisePeriod,
  type OvertimeModel,
  type Period,
  type PeriodSummary,
  type WorkforceEntryKind,
} from "./projection.js";
import {
  validateRoster,
  weekStartOf,
  type PlannedShift,
  type RosterBreach,
} from "./roster-validation.js";
import { comparePlannedVsActual, type PlannedVsActual } from "./planned-vs-actual.js";
import { shiftLocalDate } from "./shift-local-date.js";
import type { WorkTimeRuleset, PaidBreakPolicy } from "./ruleset.js";
// Side-effect: registers this package's codes on the shared AppError registry.
import "./errors.js";

/** `at`/`offsetMinutes` are the trusted event timestamp and its wall offset, supplied by the caller,
 * never read from a clock here. */
export interface ClockEventInput {
  /** The recording node, whose chain the entry is appended to. */
  nodeId: string;
  personId: string;
  at: string;
  offsetMinutes: number;
  /** The device it was captured on, or the job that recorded it (`dashboard` for a manual entry). */
  origin: Origin;
  /** Who recorded it; defaults to the subject (self-service clock-in). */
  recordedByPersonId?: string;
}

export interface WorkSummaryQuery {
  personId: string;
  /** The pay period, as a half-open local-date window `[start, end)`. */
  period: Period;
}

/** Resolved from a `convenio_config` row by `packages/workforce-es`; its defaults live in that
 * table's column defaults, not here. */
export interface WorkSummaryRuleset {
  /** The daily-target denominator when `dailyTargetMinutes` is null. */
  workingDaysPerWeek: number;
  /** Which overtime reading is the headline. Changing it moves only the headline, never the two
   * underlying figures. */
  overtimeModel: OvertimeModel;
  /** When non-null it IS the daily-accrual target; null derives it as the weekly working time ÷
   * `workingDaysPerWeek`. */
  dailyTargetMinutes: number | null;
}

export interface PublishRosterInput {
  /** Must be a `draft`, or `roster.already_published`. */
  versionId: string;
  publishedByPersonId?: string | null;
  /** Resolved by the caller (`packages/workforce-es`); `publishRoster` never reads
   * `convenio_config`. When present, breaches are RETURNED and publishing proceeds regardless (owner
   * decision 2026-08-02); when omitted, none are evaluated. */
  ruleset?: WorkTimeRuleset;
}

export interface CreateRosterVersionInput {
  /** Any day (YYYY-MM-DD) of the week; normalized to that week's Monday, so any two days of one week
   * open the same draft. */
  period: string;
}

/** Dates as 'YYYY-MM-DD' strings, `published_at` as a UTC ISO instant. */
export interface RosterVersionRow {
  id: string;
  periodStart: string;
  periodEnd: string;
  status: "draft" | "published" | "superseded";
  publishedAt: string | null;
  publishedByPersonId: string | null;
}

export interface ShiftRow {
  id: string;
  personId: string;
  startsAt: string;
  startsOffsetMinutes: number;
  endsAt: string;
  endsOffsetMinutes: number;
  rosterVersionId: string;
}

/** The week's roster snapshot for the authoring grid — the current draft (or, if none, the published
 * version) and its attached shifts, or `{ version: null, shifts: [] }` for an unrostered week. */
export interface RosterSnapshot {
  version: RosterVersionRow | null;
  shifts: ShiftRow[];
}

export interface AddShiftInput {
  versionId: string;
  personId: string;
  startsAt: string;
  startsOffsetMinutes: number;
  endsAt: string;
  endsOffsetMinutes: number;
}

/** Only the supplied fields change. */
export interface UpdateShiftInput {
  shiftId: string;
  personId?: string;
  startsAt?: string;
  startsOffsetMinutes?: number;
  endsAt?: string;
  endsOffsetMinutes?: number;
}

type ShiftState = "out" | "working" | "on_break";

type LiveEntryKind = "in" | "out" | "break_start" | "break_end";

const MS_PER_DAY = 86_400_000;

const STATE_AFTER: Record<LiveEntryKind, ShiftState> = {
  in: "working",
  break_end: "working",
  break_start: "on_break",
  out: "out",
};

/**
 * Every clock method refuses an illegal transition (`attendance.*`) BEFORE appending: `out →in→
 * working →break_start→ on_break →break_end→ working →out→ out`. Nothing can land between the state
 * read and the append because one write transaction runs on the venue file at a time
 * (`assertExtraListForWrite`, `packages/menu/src/extras.ts`).
 */
export class WorkforceBackend {
  async clockIn(
    tx: Transaction,
    input: ClockEventInput & { clock?: BusinessDayClock; tipDepartment?: string | null },
  ): Promise<void> {
    const state = await this.currentState(tx, input.personId);
    if (state !== "out") throw this.alreadyOpen(input);
    const { id } = await this.append(tx, input, "in");
    if (input.clock) await saveTipAssignments(tx, id, input, input.clock);
  }

  async clockOut(tx: Transaction, input: ClockEventInput): Promise<void> {
    const state = await this.currentState(tx, input.personId);
    if (state !== "working") throw this.noOpenEntry(input);
    await this.append(tx, input, "out");
  }

  async breakStart(tx: Transaction, input: ClockEventInput): Promise<void> {
    const state = await this.currentState(tx, input.personId);
    if (state === "on_break") throw this.alreadyOpen(input);
    if (state !== "working") throw this.noOpenEntry(input);
    await this.append(tx, input, "break_start");
  }

  async breakEnd(tx: Transaction, input: ClockEventInput): Promise<void> {
    const state = await this.currentState(tx, input.personId);
    if (state !== "on_break") throw this.noOpenEntry(input);
    await this.append(tx, input, "break_end");
  }

  /**
   * Returns BOTH overtime models plus the per-day breakdown; `ruleset.overtimeModel` picks the
   * headline. Which model binds for an employment is a collective-agreement decision, not made here.
   */
  async workSummary(
    tx: Transaction,
    query: WorkSummaryQuery,
    ruleset: WorkSummaryRuleset,
  ): Promise<PeriodSummary> {
    const { workingDaysPerWeek, overtimeModel, dailyTargetMinutes } = ruleset;
    const contractedPerWeek = await this.contractedMinutesPerWeek(tx, query.personId);
    const entries = await readPeriodEntries(tx, query);
    const sessions = projectWorkSessions(entries);
    const periodDays = (Date.parse(query.period.end) - Date.parse(query.period.start)) / MS_PER_DAY;
    return summarisePeriod(
      sessions,
      query.period,
      {
        periodMinutes: Math.round((contractedPerWeek * periodDays) / 7),
        dailyTargetMinutes:
          dailyTargetMinutes ?? dailyContractedTargetMinutes(contractedPerWeek, workingDaysPerWeek),
      },
      overtimeModel,
    );
  }

  /** Planned = the currently-PUBLISHED roster version's shifts; actual = the projected work sessions. */
  async getPlannedVsActual(
    tx: Transaction,
    query: { period: Period },
    policy: PaidBreakPolicy | null = null,
  ): Promise<PlannedVsActual[]> {
    const plannedShifts = await this.plannedShiftsInPeriod(tx, query.period);
    const entries = await readPeriodEntries(tx, query);
    const sessions = projectWorkSessions(entries, policy).filter(
      (s) => s.workDate >= query.period.start && s.workDate < query.period.end,
    );
    const rows = comparePlannedVsActual(plannedShifts, sessions);
    const missed = groupByPerson(rows.filter((row) => row.noShow));
    if (!missed.size) return rows;
    for (const entry of effectiveClockEntries(entries)) {
      if (entry.entryKind !== "in") continue;
      const date = entryDate(entry);
      const row = missed.get(entry.personId)?.find((candidate) => candidate.workDate === date);
      if (row) row.noShow = false;
    }
    const leave = await tx.execute<{ person_id: string; starts_on: string; ends_on: string }>(sql`
      select person_id, starts_on, ends_on from absences
      where status = 'approved' and starts_on < ${query.period.end} and ends_on >= ${query.period.start}`);
    for (const absence of leave.rows) {
      for (const row of missed.get(absence.person_id) ?? []) {
        if (row.workDate >= absence.starts_on && row.workDate <= absence.ends_on)
          row.noShow = false;
      }
    }
    const requested = new Set(
      entries.filter((e) => e.correctionStatus === "requested").map((e) => e.personId),
    );
    const people = [...missed.keys()].filter((id) => requested.has(id));
    if (!people.length) return rows;

    const commands = groupByPerson(
      await tx.select().from(attendanceAnswers).where(inArray(attendanceAnswers.personId, people)),
    );
    const byPerson = groupByPerson(entries);
    for (const id of people) {
      const items = projectCorrectionItems(byPerson.get(id)!, commands.get(id) ?? []);
      for (const item of items) {
        if (!["waiting-manager", "waiting-worker", "disputed"].includes(item.status)) continue;
        const first = item.changes[0]!;
        const date =
          item.date ?? entryDate({ eventAt: first.at, offsetMinutes: first.offsetMinutes });
        const row = missed.get(id)!.find((candidate) => candidate.workDate === date);
        if (row) row.noShow = false;
      }
    }
    return rows;
  }

  /** Published-only is an owner decision (2026-08-15): a shift on a draft or superseded version, or
   * on none, must not manufacture phantom no-shows. */
  private async plannedShiftsInPeriod(tx: Transaction, period: Period): Promise<PlannedShift[]> {
    const { rows } = await tx.execute<{
      id: string;
      person_id: string;
      starts_at: string;
      starts_offset_minutes: number;
      ends_at: string;
      ends_offset_minutes: number;
    }>(sql`
      select shifts.id, shifts.person_id, shifts.starts_at, shifts.starts_offset_minutes,
        shifts.ends_at, shifts.ends_offset_minutes
      from shifts
      join roster_versions rv
        on rv.id = shifts.roster_version_id and rv.status = 'published'
      where ${shiftLocalDate} >= ${period.start}
        and ${shiftLocalDate} < ${period.end}`);
    return rows.map((r) => ({
      shiftId: r.id,
      personId: r.person_id,
      startsAt: r.starts_at,
      startsOffsetMinutes: r.starts_offset_minutes,
      endsAt: r.ends_at,
      endsOffsetMinutes: r.ends_offset_minutes,
    }));
  }

  timeRecord(
    tx: Transaction,
    query: TimeRecordQuery,
    policy: PaidBreakPolicy | null = null,
  ): Promise<TimeRecord> {
    return readTimeRecord(tx, query, policy);
  }
  requestCorrection(tx: Transaction, input: CorrectionRequestInput): Promise<string> {
    return requestCorrection(tx, input);
  }
  approveCorrection(tx: Transaction, input: CorrectionApprovalInput): Promise<string> {
    return approveCorrection(tx, input);
  }
  proposeCorrection(tx: Transaction, input: CorrectionRequestInput): Promise<string> {
    return requestCorrection(tx, input, true);
  }
  acceptCorrection(tx: Transaction, input: CorrectionDecisionInput): Promise<string> {
    return decideCorrection(tx, input, "accept");
  }
  disagreeCorrection(tx: Transaction, input: CorrectionDecisionInput): Promise<string> {
    return decideCorrection(tx, input, "disagree");
  }
  declineCorrection(tx: Transaction, input: CorrectionDecisionInput): Promise<string> {
    return decideCorrection(tx, input, "decline");
  }
  recordAutomaticClose(tx: Transaction, input: AutomaticCloseInput): Promise<string> {
    return recordAutomaticClose(tx, input);
  }
  confirmAutomaticEntry(tx: Transaction, input: AutomaticConfirmationInput): Promise<string> {
    return confirmAutomaticEntry(tx, input);
  }

  /**
   * Throws `roster.draft_exists` when a draft for this week already exists: no unique index covers
   * drafts, so this check-then-insert is the guard.
   */
  async createRosterVersion(tx: Transaction, input: CreateRosterVersionInput): Promise<string> {
    const period = weekStartOf(input.period);
    const existing = await tx.execute<{ id: string }>(sql`
      select id from roster_versions
      where period_start = ${period} and status = 'draft'
      limit 1`);
    if (existing.rows.length > 0) throw new AppError("roster.draft_exists", {});
    // `id` and `created_at` by hand: their `$defaultFn`s run for a builder insert, not for raw SQL.
    const { rows } = await tx.execute<{ id: string }>(sql`
      insert into roster_versions (id, period_start, period_end, created_at)
      values (${newId()}, ${period}, date(${period}, '+6 days'), ${nowIso()})
      returning id`);
    return rows[0]!.id;
  }

  async copyPublishedToDraft(
    tx: Transaction,
    input: { versionId: string },
  ): Promise<{
    versionId: string;
    shiftIds: Map<string, string>;
    openSwaps: { swapId: string; fromShiftId: string }[];
  }> {
    const source = await this.getRosterVersion(tx, input);
    if (source.status !== "published") {
      throw new AppError("roster.not_published", { rosterVersionId: source.id });
    }
    const { rows: drafts } = await tx.execute<{ id: string }>(sql`
      select id from roster_versions where period_start=${source.periodStart}
        and period_end=${source.periodEnd} and status='draft' limit 1`);
    if (drafts.length > 0) throw new AppError("roster.draft_exists", {});
    const versionId = newId();
    await tx.execute(sql`insert into roster_versions (id, period_start, period_end, created_at)
      values (${versionId}, ${source.periodStart}, ${source.periodEnd}, ${nowIso()})`);
    const originals = await tx
      .select()
      .from(shifts)
      .where(eq(shifts.rosterVersionId, source.id))
      .orderBy(asc(shifts.startsAt));
    const copies = originals.map((shift) => ({
      ...shift,
      id: newId(),
      rosterVersionId: versionId,
    }));
    await insertInChunks(tx, shifts, copies);
    const shiftIds = new Map(originals.map((shift, i) => [shift.id, copies[i]!.id]));
    const { rows: swaps } = await tx.execute<{
      id: string;
      from_shift_id: string;
      to_shift_id: string | null;
    }>(sql`
      select id, from_shift_id, to_shift_id from shift_swaps where status in ('requested', 'accepted')
        and (from_shift_id in (select id from shifts where roster_version_id = ${source.id})
          or to_shift_id in (select id from shifts where roster_version_id = ${source.id}))
        order by id`);
    const moved = swaps.map((swap) => ({
      id: swap.id,
      fromShiftId: shiftIds.get(swap.from_shift_id) ?? swap.from_shift_id,
      toShiftId:
        swap.to_shift_id === null ? null : (shiftIds.get(swap.to_shift_id) ?? swap.to_shift_id),
    }));
    for (const chunk of statementChunks(shiftSwaps, moved)) {
      const values = sql.join(
        chunk.map((swap) => sql`(${swap.id}, ${swap.fromShiftId}, ${swap.toShiftId})`),
        sql`, `,
      );
      await tx.execute(sql`with moved(id, from_shift_id, to_shift_id) as (values ${values})
        update shift_swaps set from_shift_id = moved.from_shift_id, to_shift_id = moved.to_shift_id
        from moved where shift_swaps.id = moved.id`);
    }
    const openSwaps = moved.map((swap) => ({ swapId: swap.id, fromShiftId: swap.fromShiftId }));
    return { versionId, shiftIds, openSwaps };
  }

  /** The week's DRAFT if there is one, else its PUBLISHED version. */
  async getRoster(tx: Transaction, input: { period: string }): Promise<RosterSnapshot> {
    const period = weekStartOf(input.period);
    const { rows } = await tx.execute<RosterVersionDbRow>(sql`
      select id, period_start, period_end, status, published_at, published_by_person_id
      from roster_versions
      where period_start = ${period} and status in ('draft', 'published')
      order by case when status = 'draft' then 0 else 1 end
      limit 1`);
    const row = rows[0];
    if (row === undefined) return { version: null, shifts: [] };
    const version = mapRosterVersion(row);
    return { version, shifts: await this.shiftsForVersion(tx, version.id) };
  }

  /** Throws `roster.not_found`. */
  async getRosterVersion(tx: Transaction, input: { versionId: string }): Promise<RosterVersionRow> {
    const { rows } = await tx.execute<RosterVersionDbRow>(sql`
      select id, period_start, period_end, status, published_at, published_by_person_id
      from roster_versions
      where id = ${input.versionId}
      limit 1`);
    const row = rows[0];
    if (row === undefined) {
      throw new AppError("roster.not_found", {
        rosterVersionId: input.versionId,
      });
    }
    return mapRosterVersion(row);
  }

  private async shiftsForVersion(tx: Transaction, versionId: string): Promise<ShiftRow[]> {
    const { rows } = await tx.execute<ShiftDbRow>(sql`
      select id, person_id, starts_at, starts_offset_minutes, ends_at, ends_offset_minutes,
        roster_version_id
      from shifts
      where roster_version_id = ${versionId}
      order by starts_at`);
    return rows.map(mapShift);
  }

  /**
   * Refuses a malformed interval (`shift.invalid`), a missing version (`roster.not_found`) and a
   * non-draft version (`roster.not_draft`), then an unknown person (`management.request_invalid`).
   */
  async addShift(tx: Transaction, input: AddShiftInput): Promise<string> {
    const { startsAt, endsAt } = shiftInterval(input.startsAt, input.endsAt);
    const status = await this.rosterVersionStatus(tx, input.versionId);
    if (status !== "draft") {
      throw new AppError("roster.not_draft", {
        rosterVersionId: input.versionId,
      });
    }
    await assertPersonExists(tx, input.personId, "personId");
    // `id` and `created_at` by hand: their `$defaultFn`s run for a builder insert, not for raw SQL.
    const { rows } = await tx.execute<{ id: string }>(sql`
      insert into shifts (id, person_id, starts_at, starts_offset_minutes,
        ends_at, ends_offset_minutes, roster_version_id, created_at)
      values (${newId()}, ${input.personId},
        ${startsAt}, ${input.startsOffsetMinutes}, ${endsAt}, ${input.endsOffsetMinutes},
        ${input.versionId}, ${nowIso()})
      returning id`);
    return rows[0]!.id;
  }

  /** Validates the EFFECTIVE interval (patch value ?? current), so a partial edit cannot land a
   * malformed one. Throws `shift.not_found`, `roster.not_draft`, `management.request_invalid` or
   * `shift.invalid`. */
  async updateShift(tx: Transaction, input: UpdateShiftInput): Promise<void> {
    const shift = await this.shiftForWrite(tx, input.shiftId);
    if (input.personId !== undefined) await assertPersonExists(tx, input.personId, "personId");
    const { startsAt, endsAt } = shiftInterval(
      input.startsAt ?? shift.startsAt,
      input.endsAt ?? shift.endsAt,
    );
    const personId = input.personId ?? shift.personId;
    const startsOffsetMinutes = input.startsOffsetMinutes ?? shift.startsOffsetMinutes;
    const endsOffsetMinutes = input.endsOffsetMinutes ?? shift.endsOffsetMinutes;
    await tx.execute(sql`
      update shifts set
        person_id = ${personId},
        starts_at = ${startsAt},
        starts_offset_minutes = ${startsOffsetMinutes},
        ends_at = ${endsAt},
        ends_offset_minutes = ${endsOffsetMinutes}
      where id = ${input.shiftId}`);
    if (
      personId !== shift.personId ||
      Date.parse(startsAt) !== Date.parse(shift.startsAt) ||
      startsOffsetMinutes !== shift.startsOffsetMinutes ||
      Date.parse(endsAt) !== Date.parse(shift.endsAt) ||
      endsOffsetMinutes !== shift.endsOffsetMinutes
    ) {
      await withdrawOpenSwaps(tx, sql`select ${input.shiftId}`);
    }
  }

  /** Deletes a shift on a DRAFT version. Same guards as `updateShift`. */
  async removeShift(tx: Transaction, input: { shiftId: string }): Promise<void> {
    await this.shiftForWrite(tx, input.shiftId);
    // An open exchange would otherwise become a giveaway when its return shift is deleted.
    await withdrawOpenSwaps(tx, sql`select ${input.shiftId}`);
    await tx.execute(sql`delete from shifts where id = ${input.shiftId}`);
  }

  private async shiftForWrite(tx: Transaction, shiftId: string): Promise<ShiftRow> {
    const { rows } = await tx.execute<ShiftDbRow & { version_status: string }>(sql`
      select s.id, s.person_id, s.starts_at, s.starts_offset_minutes, s.ends_at,
        s.ends_offset_minutes, s.roster_version_id, rv.status as version_status
      from shifts s
      join roster_versions rv on rv.id = s.roster_version_id
      where s.id = ${shiftId}
      limit 1`);
    const row = rows[0];
    if (row === undefined) throw new AppError("shift.not_found", { shiftId });
    if (row.version_status !== "draft") {
      throw new AppError("roster.not_draft", { rosterVersionId: row.roster_version_id });
    }
    return mapShift(row);
  }

  /**
   * Supersedes any incumbent published version for the same exact period FIRST, so it leaves
   * `roster_versions_published_period_uq` before this one enters it; then publishes this version.
   *
   * Throws `roster.not_found`, `roster.already_published` (a version is published once), and
   * `roster.period_already_published` when that unique index fires.
   */
  async publishRoster(tx: Transaction, input: PublishRosterInput): Promise<RosterBreach[]> {
    const status = await this.rosterVersionStatus(tx, input.versionId);
    if (status !== "draft") {
      throw new AppError("roster.already_published", {
        rosterVersionId: input.versionId,
      });
    }
    await this.supersedePriorPublished(tx, input.versionId);
    try {
      await tx.execute(sql`
        update roster_versions
        set status = 'published', published_at = ${nowIso()},
            published_by_person_id = ${input.publishedByPersonId ?? null}
        where id = ${input.versionId}`);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new AppError("roster.period_already_published", {
          rosterVersionId: input.versionId,
        });
      }
      throw error;
    }
    if (input.ruleset === undefined) return [];
    return validateRoster(await this.attachedShifts(tx, input.versionId), input.ruleset);
  }

  private async attachedShifts(tx: Transaction, versionId: string): Promise<PlannedShift[]> {
    const { rows } = await tx.execute<{
      id: string;
      person_id: string;
      starts_at: string;
      starts_offset_minutes: number;
      ends_at: string;
      ends_offset_minutes: number;
    }>(sql`
      select id, person_id, starts_at, starts_offset_minutes, ends_at, ends_offset_minutes
      from shifts
      where roster_version_id = ${versionId}`);
    return rows.map((r) => ({
      shiftId: r.id,
      personId: r.person_id,
      startsAt: r.starts_at,
      startsOffsetMinutes: r.starts_offset_minutes,
      endsAt: r.ends_at,
      endsOffsetMinutes: r.ends_offset_minutes,
    }));
  }

  /** Throws `roster.not_found`. */
  private async rosterVersionStatus(tx: Transaction, versionId: string): Promise<string> {
    const { rows } = await tx.execute<{ status: string }>(sql`
      select status from roster_versions
      where id = ${versionId}
      limit 1`);
    const version = rows[0];
    if (version === undefined) {
      throw new AppError("roster.not_found", { rosterVersionId: versionId });
    }
    return version.status;
  }

  /**
   * Demotes any incumbent `published` version for the SAME exact period as the version
   * about to be published. `roster_versions_published_period_uq` is what guarantees one published
   * version per period, not this.
   */
  private async supersedePriorPublished(tx: Transaction, versionId: string): Promise<void> {
    const { rows } = await tx.execute<{ id: string }>(sql`
      select prior.id
      from roster_versions prior
      join roster_versions target on target.id = ${versionId}
      where prior.period_start = target.period_start
        and prior.period_end = target.period_end
        and prior.status = 'published'
        and prior.id <> ${versionId}`);
    const prior = rows[0];
    if (prior === undefined) return;
    await withdrawOpenSwaps(tx, sql`select id from shifts where roster_version_id = ${prior.id}`);
    await tx
      .update(rosterVersions)
      .set({ status: "superseded" })
      .where(eq(rosterVersions.id, prior.id));
  }

  private async currentState(tx: Transaction, personId: string): Promise<ShiftState> {
    const last = await readLatestLiveEntry(tx, personId);
    return last === undefined ? "out" : STATE_AFTER[last.entryKind as LiveEntryKind];
  }

  private async append(tx: Transaction, input: ClockEventInput, entryKind: WorkforceEntryKind) {
    return appendToChain(
      tx,
      { nodeId: input.nodeId },
      {
        personId: input.personId,
        entryKind,
        eventAt: input.at,
        eventOffsetMinutes: input.offsetMinutes,
        recordedByPersonId: input.recordedByPersonId ?? input.personId,
        origin: input.origin,
        extension: {
          authorKind: await authorKindFor(
            tx,
            input.recordedByPersonId ?? input.personId,
            input.personId,
          ),
          direction: null,
          missingEntryKind: null,
          respondsToEntryId: null,
          payPeriodClosureId: null,
        },
      },
    );
  }

  private async contractedMinutesPerWeek(tx: Transaction, personId: string): Promise<number> {
    const { rows } = await tx.execute<{ contracted: number }>(sql`
      select contracted_minutes_per_week as contracted from employments
      where person_id = ${personId}
      order by start_date desc
      limit 1`);
    const employment = rows[0];
    if (employment === undefined) {
      throw new AppError("employment.not_found", { personId });
    }
    return employment.contracted;
  }

  private alreadyOpen(input: ClockEventInput): AppError {
    return new AppError("attendance.already_open", {
      personId: input.personId,
    });
  }

  private noOpenEntry(input: ClockEventInput): AppError {
    return new AppError("attendance.no_open_entry", {
      personId: input.personId,
    });
  }
}

/**
 * Both endpoints as the UTC whole second, `YYYY-MM-DDTHH:MM:SSZ` — the spelling the dashboard
 * sends — because `shifts_interval_ck` and `order by starts_at` compare the stored TEXT.
 */
function shiftInterval(startsAt: string, endsAt: string): { startsAt: string; endsAt: string } {
  const start = wholeSecondUtc(startsAt);
  const end = wholeSecondUtc(endsAt);
  if (start === null || end === null) {
    throw new AppError("shift.invalid", { reason: "unparseable_timestamp" });
  }
  // A year outside 0000–9999 is spelled `+010000-…`, a different width, so it would sort wrongly.
  if (!FOUR_DIGIT_YEAR.test(start) || !FOUR_DIGIT_YEAR.test(end)) {
    throw new AppError("shift.invalid", { reason: "year_out_of_range" });
  }
  if (start >= end) {
    throw new AppError("shift.invalid", { reason: "ends_not_after_starts" });
  }
  return { startsAt: start, endsAt: end };
}

const FOUR_DIGIT_YEAR = /^\d{4}-/;

function wholeSecondUtc(value: string): string | null {
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return null;
  return new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(".000Z", "Z");
}

type RosterVersionDbRow = {
  id: string;
  period_start: string;
  period_end: string;
  status: string;
  published_at: string | null;
  published_by_person_id: string | null;
};

/** A `type`, not an `interface`, so it satisfies `tx.execute`'s `Record<string, unknown>` constraint. */
type ShiftDbRow = {
  id: string;
  person_id: string;
  starts_at: string;
  starts_offset_minutes: number;
  ends_at: string;
  ends_offset_minutes: number;
  roster_version_id: string;
};

function mapRosterVersion(r: RosterVersionDbRow): RosterVersionRow {
  return {
    id: r.id,
    periodStart: r.period_start,
    periodEnd: r.period_end,
    status: r.status as RosterVersionRow["status"],
    publishedAt: r.published_at,
    publishedByPersonId: r.published_by_person_id,
  };
}

function mapShift(r: ShiftDbRow): ShiftRow {
  return {
    id: r.id,
    personId: r.person_id,
    startsAt: r.starts_at,
    startsOffsetMinutes: r.starts_offset_minutes,
    endsAt: r.ends_at,
    endsOffsetMinutes: r.ends_offset_minutes,
    rosterVersionId: r.roster_version_id,
  };
}
