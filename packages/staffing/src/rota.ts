import {
  contractedWeekMinutes,
  contractParts,
  plannedMinutes,
  shiftWorkFits,
} from "@waitron/workforce/contract-hours";
import { recordActivity, staffRoles } from "@waitron/db";
import { and, asc, eq, gte, lte, inArray, or, isNull, isNotNull } from "drizzle-orm";
import { readVenueClock, type Transaction } from "@waitron/db";
import { persons } from "@waitron/identity";
import { AppError, compareNamedLabels, cutoverForBusinessDay } from "@waitron/shared";
import {
  addDays,
  isLocalDate,
  localTimeOccurrences,
  offsetMinutes,
  serviceMinuteInstant,
  readDayPlan,
  readSeasons,
  readPlannedServiceGuides,
} from "@waitron/venue-service";
import { WorkforceBackend, absences, readWorkRules, shifts, shiftSwaps } from "@waitron/workforce";
import {
  idsOf,
  listStaffingAreas,
  namedGuides,
  resolveStaffing,
  staffRoleAreaColumns,
  staffRoleAreas,
} from "./paint.js";
import { parseArea } from "./paint-rules.js";
import { mondayOf, readRotaRows } from "./rota-data.js";
import {
  areaKey,
  blockSpan,
  matchAreaDay,
  wall,
  placeShift,
  slotsForDay,
  shiftWork,
  type AreaRef,
} from "./slots.js";
import { listStaffRoles } from "./staff-roles.js";
import type { OmittedShift, RotaWeek, RotaShiftInput, RotaShiftPatch } from "./staffing-types.js";
import "./errors.js";

const backend = new WorkforceBackend();
const invalid = (field: string) => new AppError("staffing.invalid", { field });
export function isRotaWeek(value: unknown): value is string {
  return typeof value === "string" && isLocalDate(value) && mondayOf(value) === value;
}
export async function readRotaWeek(tx: Transaction, week: string): Promise<RotaWeek> {
  if (!isRotaWeek(week)) throw invalid("week");
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const clock = await readVenueClock(tx);
  const cutover = (day: string) => cutoverForBusinessDay(clock, day);
  const venueSeasons = await readSeasons(tx);
  const plan = await readDayPlan(tx, days, venueSeasons);
  const areas = await listStaffingAreas(tx);
  const forecast = await readPlannedServiceGuides(tx, idsOf(areas, "station"), {
    kind: "dates",
    dates: days,
    clock,
    plan,
    forStaffing: true,
  });
  const guides = namedGuides(
    areas,
    forecast,
    days.map((day) => [day, day]),
  );
  const weekSeasonIds = new Set(days.map((day) => plan.seasonIdOn.get(day)));
  const paint = await resolveStaffing(tx, days, { plan, areas, cutover: clock.dayCutover });
  const roles = await listStaffRoles(tx);
  const previous = addDays(week, -7);
  const data = await readRotaRows(tx, previous, week, previous);
  const version = data.selected.get(week);
  const placed = (data.byWeek.get(week) ?? []).map((s) => placeShift(s, cutover));
  const usedRoleIds = [...new Set(placed.flatMap((s) => (s.staffRoleId ? [s.staffRoleId] : [])))];
  if (usedRoleIds.length) {
    const hidden = await tx
      .select({
        id: staffRoles.id,
        name: staffRoles.name,
        colour: staffRoles.colour,
        ...staffRoleAreaColumns,
      })
      .from(staffRoles)
      .where(and(isNotNull(staffRoles.hiddenAt), inArray(staffRoles.id, usedRoleIds)));
    roles.push(
      ...hidden.map(({ worksInDepartmentIds, worksInStationIds, ...role }) => ({
        ...role,
        worksIn: staffRoleAreas({ worksInDepartmentIds, worksInStationIds }),
        holderIds: [],
        hidden: true as const,
      })),
    );
    roles.sort(compareNamedLabels);
  }

  const assignedOrActive = await tx
    .select({ personId: persons.id, name: persons.displayName, status: persons.status })
    .from(persons)
    .where(
      or(
        eq(persons.status, "active"),
        inArray(
          persons.id,
          placed.map((s) => s.personId),
        ),
      ),
    )
    .orderBy(asc(persons.displayName), asc(persons.id));
  const people = assignedOrActive
    .filter((p) => p.status === "active")
    .map(({ personId, name }) => ({ personId, name }));
  for (const person of assignedOrActive) {
    if (person.status === "active") continue;
    for (const shift of placed)
      if (shift.personId === person.personId) shift.inactiveName = person.name;
  }
  const rules = await readWorkRules(tx, {
    includeLimits: false,
    personIds: people.map((p) => p.personId),
  });
  const minutes = plannedMinutes(placed, rules.breakRule);
  const period = { start: week, end: addDays(week, 7) };
  const leave = await tx
    .select({
      id: absences.id,
      kind: absences.kind,
      personId: absences.personId,
      startsOn: absences.startsOn,
      endsOn: absences.endsOn,
    })
    .from(absences)
    .where(
      and(
        eq(absences.status, "approved"),
        lte(absences.startsOn, addDays(week, 6)),
        gte(absences.endsOn, week),
      ),
    )
    .orderBy(asc(absences.startsOn), asc(absences.personId));
  const holds = (personId: string, staffRoleId: string) =>
    roles.some((r) => r.id === staffRoleId && r.holderIds.includes(personId));
  return {
    previousWeekHasShifts: data.byWeek.has(previous),
    timeZone: clock.timeZone,
    breakRule: rules.breakRule,
    week,
    version: version
      ? {
          id: version.id,
          status: version.status as "draft" | "published",
          changedSincePublished:
            version.status === "draft" &&
            data.versions.some((v) => v.periodStart === week && v.status === "published"),
        }
      : null,
    seasons: [...weekSeasonIds].flatMap((id) =>
      venueSeasons.filter((season) => season.id === id).map(({ id, name }) => ({ id, name })),
    ),
    days: days.map((businessDay, index) => {
      const special = plan.special.get(businessDay) ?? null;
      // Fill uses the first occurrence of a repeated hour, as times() does.
      const before = new Date(Date.parse(businessDay) - 86_400_000);
      const after = Date.parse(businessDay) + 2 * 86_400_000;
      const minute =
        offsetMinutes(before.getTime(), clock.timeZone) === offsetMinutes(after, clock.timeZone)
          ? undefined
          : (wall: number) =>
              serviceMinuteInstant(
                clock.timeZone,
                businessDay,
                cutover(businessDay),
                wall,
                before,
              ).getTime() / 60_000;
      return {
        businessDay,
        cutover: cutover(businessDay),
        closedAllDay: special?.closedAllDay ?? false,
        hasHours: [...forecast.departmentRanges.values()].some(
          (d) => d.get(businessDay)!.length > 0,
        ),
        seasonId: plan.seasonIdOn.get(businessDay) ?? null,
        specialDay: special && { id: special.specialDayId, name: special.name },
        areas: areas.map(({ area }) => {
          const match = matchAreaDay(
            slotsForDay(
              businessDay,
              area,
              paint.get(businessDay)!.get(areaKey(area)) ?? [],
              cutover(businessDay),
              guides[areaKey(area)]![businessDay]!,
              minute,
            ),
            placed.filter(
              (s) =>
                s.businessDay === businessDay &&
                s.area !== null &&
                areaKey(s.area) === areaKey(area),
            ),
            holds,
          );
          if (special?.closedAllDay) {
            match.closedRoleIds = [...new Set(match.slots.map((s) => s.slot.staffRoleId))];
            match.slots = match.slots.filter((s) => s.status.kind !== "unfilled");
          }
          return { area, match };
        }),
        notInSlot: placed
          .filter(
            (s) =>
              (s.businessDay < week
                ? index === 0
                : s.businessDay > days[6]!
                  ? index === 6
                  : s.businessDay === businessDay) &&
              (s.businessDay < week ||
                s.businessDay > days[6]! ||
                s.area === null ||
                !areas.some((a) => areaKey(a.area) === areaKey(s.area!))),
          )
          .map((s) => ({
            shiftId: s.shiftId,
            outsideWeek: s.businessDay < week || s.businessDay > days[6]!,
          })),
      };
    }),
    shifts: placed,
    openSwaps: placed.length
      ? await tx
          .select({
            swapId: shiftSwaps.id,
            fromShiftId: shiftSwaps.fromShiftId,
            toShiftId: shiftSwaps.toShiftId,
          })
          .from(shiftSwaps)
          .where(
            and(
              inArray(shiftSwaps.status, ["requested", "accepted"]),
              or(
                inArray(
                  shiftSwaps.fromShiftId,
                  placed.map((s) => s.shiftId),
                ),
                inArray(
                  shiftSwaps.toShiftId,
                  placed.map((s) => s.shiftId),
                ),
              ),
            ),
          )
          .orderBy(asc(shiftSwaps.id))
      : [],
    people: people.map((p) => {
      const contractedMinutes = contractedWeekMinutes(contractParts(rules, p.personId, period));
      return {
        ...p,
        staffRoleIds: roles.filter((r) => r.holderIds.includes(p.personId)).map((r) => r.id),
        contractedMinutes,
        ...(contractedMinutes === null && rules.contracts.some((c) => c.personId === p.personId)
          ? { contractOutsideWeek: true as const }
          : {}),
        plannedMinutes: placed
          .filter((s) => s.personId === p.personId)
          .reduce((n, s) => n + minutes.get(s.shiftId)!, 0),
      };
    }),
    absences: leave,
    areas: areas.map((a) => ({ ...a, active: true })),
    staffRoles: roles,
  };
}
async function assignmentTargets(
  tx: Transaction,
  area: AreaRef,
  staffRoleId: string,
  currentStaffRoleId?: string,
) {
  parseArea(area, "area");
  if (!(await listStaffingAreas(tx)).some((a) => areaKey(a.area) === areaKey(area)))
    throw new AppError("staffing_area.not_found", { area: areaKey(area) });
  const [role] = await tx
    .select({ id: staffRoles.id })
    .from(staffRoles)
    .where(
      and(
        eq(staffRoles.id, staffRoleId),
        staffRoleId === currentStaffRoleId ? undefined : isNull(staffRoles.hiddenAt),
      ),
    );
  if (!role) throw new AppError("staff_role.not_found", { staffRoleId });
}
function shiftDate(businessDay: string, cutover: string, time: string, end = false) {
  return time < cutover || (end && time === cutover) ? addDays(businessDay, 1) : businessDay;
}
async function times(tx: Transaction, businessDay: string, startsAt: string, endsAt: string) {
  for (const [field, value] of [
    ["startsAt", startsAt],
    ["endsAt", endsAt],
  ])
    if (typeof value !== "string" || !/^([01]\d|2[0-3]):(00|15|30|45)$/.test(value))
      throw invalid(field!);
  const clock = await readVenueClock(tx);
  const cutover = cutoverForBusinessDay(clock, businessDay);
  const span = blockSpan({ startsAt, endsAt }, cutover);
  if (span.end <= span.start) throw invalid("endsAt");
  const instant = (time: string, field: string, end = false) => {
    const date = shiftDate(businessDay, cutover, time, end);
    const at = localTimeOccurrences(date, time, clock.timeZone)[0];
    if (!at) throw invalid(field);
    return { at: at.toISOString(), offset: offsetMinutes(at.getTime(), clock.timeZone) };
  };
  const start = instant(startsAt, "startsAt"),
    end = instant(endsAt, "endsAt", true);
  if (end.at <= start.at) throw invalid("endsAt");
  return {
    startsAt: start.at,
    startsOffsetMinutes: start.offset,
    endsAt: end.at,
    endsOffsetMinutes: end.offset,
  };
}
function assignment(area: AreaRef, staffRoleId: string) {
  return {
    departmentId: area.kind === "department" ? area.id : null,
    stationId: area.kind === "station" ? area.id : null,
    staffRoleId,
  };
}
export async function addRotaShift(tx: Transaction, input: RotaShiftInput): Promise<string> {
  if (!isRotaWeek(input.week)) throw invalid("week");
  if (
    !isLocalDate(input.businessDay) ||
    input.businessDay < input.week ||
    input.businessDay > addDays(input.week, 6)
  )
    throw invalid("businessDay");
  await assignmentTargets(tx, input.area, input.staffRoleId);
  const interval = await times(tx, input.businessDay, input.startsAt, input.endsAt);
  // Copy can skip a shift on a shorter clock-change night without opening an empty draft.
  if (!shiftWorkFits(interval, input)) throw invalid("endsAt");
  const { version } = await backend.getRoster(tx, { period: input.week });
  if (version && version.status !== "draft")
    throw new AppError("roster.not_draft", { rosterVersionId: version.id });
  const versionId = version?.id ?? (await backend.createRosterVersion(tx, { period: input.week }));
  const shiftId = await backend.addShift(tx, {
    ...interval,
    ...shiftWork(input),
    versionId,
    personId: input.personId,
  });
  await tx
    .update(shifts)
    .set(assignment(input.area, input.staffRoleId))
    .where(eq(shifts.id, shiftId));
  return shiftId;
}
async function writableShift(tx: Transaction, shiftId: string) {
  const [row] = await tx.select().from(shifts).where(eq(shifts.id, shiftId));
  if (!row) throw new AppError("shift.not_found", { shiftId });
  const v = await backend.getRosterVersion(tx, { versionId: row.rosterVersionId });
  if (v.status !== "draft") throw new AppError("roster.not_draft", { rosterVersionId: v.id });
  return row;
}
export async function updateRotaShift(
  tx: Transaction,
  shiftId: string,
  patch: RotaShiftPatch,
): Promise<void> {
  const row = await writableShift(tx, shiftId);
  if (Object.keys(patch).length === 0) return;
  if (patch.area !== undefined || patch.staffRoleId !== undefined) {
    const area =
      patch.area ??
      (row.departmentId
        ? { kind: "department" as const, id: row.departmentId }
        : row.stationId
          ? { kind: "station" as const, id: row.stationId }
          : null);
    const staffRoleId = patch.staffRoleId ?? row.staffRoleId;
    if (!area) throw invalid("area");
    if (!staffRoleId) throw invalid("staffRoleId");
    await assignmentTargets(tx, area, staffRoleId, row.staffRoleId ?? undefined);
    await tx.update(shifts).set(assignment(area, staffRoleId)).where(eq(shifts.id, shiftId));
  }
  const work = shiftWork(patch);
  if (
    Object.keys(work).length ||
    patch.personId !== undefined ||
    patch.startsAt !== undefined ||
    patch.endsAt !== undefined
  ) {
    const clock = await readVenueClock(tx);
    const placed = placeShift(
      {
        ...row,
        setupNote: row.setupNote ?? undefined,
        cleanupNote: row.cleanupNote ?? undefined,
        shiftId,
        area: null,
      },
      (d) => cutoverForBusinessDay(clock, d),
    );
    const interval =
      patch.startsAt !== undefined || patch.endsAt !== undefined
        ? await times(
            tx,
            placed.businessDay,
            patch.startsAt ?? wall(row.startsAt, row.startsOffsetMinutes).time,
            patch.endsAt ?? wall(row.endsAt, row.endsOffsetMinutes).time,
          )
        : {};
    await backend.updateShift(tx, {
      shiftId,
      ...interval,
      ...work,
      ...(patch.personId !== undefined ? { personId: patch.personId } : {}),
    });
  }
}
export async function removeRotaShift(tx: Transaction, shiftId: string): Promise<void> {
  await writableShift(tx, shiftId);
  await backend.removeShift(tx, { shiftId });
}

export async function changeRotaWeek(tx: Transaction, week: string) {
  if (!isRotaWeek(week)) throw invalid("week");
  const { version } = await backend.getRoster(tx, { period: week });
  if (!version) throw invalid("week");
  if (version.status === "draft") throw new AppError("roster.draft_exists", {});
  const copied = await backend.copyPublishedToDraft(tx, { versionId: version.id });
  return { versionId: copied.versionId, openSwaps: copied.openSwaps };
}

export async function copyPreviousWeek(tx: Transaction, week: string, actorId: string) {
  const target = await readRotaWeek(tx, week);
  if (target.version?.status === "published" || target.version?.changedSincePublished)
    throw new AppError("roster.not_draft", { rosterVersionId: target.version.id });
  if (target.shifts.length) throw new AppError("roster.week_not_empty", {});
  const leftOut: OmittedShift[] = [];
  if (!target.previousWeekHasShifts) return { leftOut };
  const previous = addDays(week, -7);
  const source = (await readRotaRows(tx, previous, previous, previous)).byWeek.get(previous)!;
  const clock = await readVenueClock(tx);
  const accounts = await tx
    .select({ id: persons.id, name: persons.displayName, status: persons.status })
    .from(persons)
    .where(
      inArray(
        persons.id,
        source.map((s) => s.personId),
      ),
    );
  let count = 0;
  for (const shift of source) {
    const person = accounts.find((p) => p.id === shift.personId)!;
    const { businessDay } = placeShift(shift, (d) => cutoverForBusinessDay(clock, d));
    if (businessDay < previous || businessDay >= week) continue;
    const start = wall(shift.startsAt, shift.startsOffsetMinutes);
    const end = wall(shift.endsAt, shift.endsOffsetMinutes);
    const calendar = addDays(start.date, 7);
    const date =
      start.time < cutoverForBusinessDay(clock, calendar) ? addDays(calendar, -1) : calendar;
    const day = target.days.find((d) => d.businessDay === date);
    if (day?.closedAllDay) continue;
    const omit = (reason: OmittedShift["reason"], startsOn = date, endsOn = date) => {
      leftOut.push({ personId: person.id, name: person.name, reason, startsOn, endsOn });
    };
    if (!day) {
      omit("hours", addDays(businessDay, 7), addDays(businessDay, 7));
      continue;
    }
    const { area, staffRoleId } = shift;
    const match = area && day.areas.find((a) => areaKey(a.area) === areaKey(area));
    if (match && !day.specialDay && !day.hasHours && !match.match.slots.length) continue;
    if (person.status !== "active") {
      omit(person.status === "pending" ? "pending" : "disabled");
      continue;
    }
    const leave = target.absences.find(
      (a) => a.personId === person.id && a.startsOn <= date && a.endsOn >= date,
    );
    if (leave) {
      omit(
        "leave",
        leave.startsOn < week ? week : leave.startsOn,
        leave.endsOn > target.days[6]!.businessDay ? target.days[6]!.businessDay : leave.endsOn,
      );
      continue;
    }
    if (!area || !match || !staffRoleId || !target.staffRoles.some((r) => r.id === staffRoleId)) {
      omit("removed");
      continue;
    }
    if (
      shiftDate(date, day.cutover, start.time) !== calendar ||
      shiftDate(date, day.cutover, end.time, true) !== addDays(end.date, 7)
    ) {
      omit("hours", addDays(businessDay, 7), addDays(businessDay, 7));
      continue;
    }
    try {
      await addRotaShift(tx, {
        week,
        businessDay: date,
        personId: person.id,
        area,
        staffRoleId,
        ...shiftWork(shift),
        startsAt: start.time,
        endsAt: end.time,
      });
      count++;
    } catch (e) {
      if (!(e instanceof AppError && e.code === "staffing.invalid")) throw e;
      omit("hours");
    }
  }
  if (count) {
    const { version } = await backend.getRoster(tx, { period: week });
    await recordActivity(tx, {
      kind: "roster.week_copied",
      subjectId: version!.id,
      personId: actorId,
      data: { week, shifts: count },
    });
  }
  return { leftOut };
}
