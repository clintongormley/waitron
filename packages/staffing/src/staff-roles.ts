import {
  deviceProfileAdmissionRoles,
  deviceProfiles,
  insertInChunks,
  recordActivity,
  personStaffRoles,
  staffRoles,
} from "@waitron/db";
import { and, asc, eq, inArray, isNull, ne, sql, type SQL } from "drizzle-orm";
import { type Transaction } from "@waitron/db";
import { persons } from "@waitron/identity";
import {
  AppError,
  compareNamedLabels,
  createLabelComparator,
  firstUnusedCalendarColour,
} from "@waitron/shared";
import { CALENDAR_COLOURS } from "@waitron/venue-service/hours-types";
import { shifts, staffingBlocks, staffingDays } from "@waitron/workforce";
import type { CalendarColour, StaffRole, StaffRolesList } from "./staffing-types.js";
import { areaOfRow, listStaffingAreas, staffRoleAreaColumns, staffRoleAreas } from "./paint.js";
import { areaKey, roleWorksIn, type AreaRef } from "./slots.js";
import "./errors.js";

type Actor = { personId: string | null };

export interface StaffRoleInput {
  name: string;
  colour: CalendarColour;
  worksIn?: readonly AreaRef[] | null;
}

const invalid = (field: string) => new AppError("staffing.invalid", { field });
const notFound = (staffRoleId: string) => new AppError("staff_role.not_found", { staffRoleId });

function staffRoleValues(input: StaffRoleInput) {
  const name = input.name.trim();
  if (name === "") throw invalid("name");
  if (!(CALENDAR_COLOURS as readonly string[]).includes(input.colour)) throw invalid("colour");
  return { name, colour: input.colour };
}

export function staffRolesNamed(tx: Transaction, name: string, except: string | null) {
  return tx
    .select({ id: staffRoles.id })
    .from(staffRoles)
    .where(
      and(
        eq(staffRoles.name, name),
        isNull(staffRoles.hiddenAt),
        except === null ? undefined : ne(staffRoles.id, except),
      ),
    );
}

/** Names compare exactly after trimming, as the unique index does. */
async function assertNameFree(tx: Transaction, name: string, except: string | null) {
  const [clash] = await staffRolesNamed(tx, name, except);
  if (clash) throw new AppError("staff_role.name_taken", { name });
}

async function assertStaffRoleExists(tx: Transaction, staffRoleId: string): Promise<void> {
  const [row] = await tx
    .select({ id: staffRoles.id })
    .from(staffRoles)
    .where(and(eq(staffRoles.id, staffRoleId), isNull(staffRoles.hiddenAt)));
  if (row === undefined) throw notFound(staffRoleId);
}

/** Only after the caller has checked or written the row in this transaction. */
async function readStaffRole(tx: Transaction, staffRoleId: string): Promise<StaffRole> {
  return (await readStaffRoles(tx, staffRoleId))[0]!;
}

function staffRoleRows(tx: Transaction, scope: SQL | undefined) {
  return tx
    .select({
      id: staffRoles.id,
      name: staffRoles.name,
      colour: staffRoles.colour,
      ...staffRoleAreaColumns,
    })
    .from(staffRoles)
    .where(scope);
}

function byStaffRole<Row extends { staffRoleId: string }>(
  rows: readonly Row[],
): Map<string, Row[]> {
  const grouped = new Map<string, Row[]>();
  for (const row of rows) {
    const held = grouped.get(row.staffRoleId);
    if (held) held.push(row);
    else grouped.set(row.staffRoleId, [row]);
  }
  return grouped;
}

async function namedStaffRoleRows(tx: Transaction, scope: SQL | undefined) {
  return (await staffRoleRows(tx, scope))
    .sort(compareNamedLabels)
    .map(({ worksInDepartmentIds, worksInStationIds, ...role }) => ({
      ...role,
      worksIn: staffRoleAreas({ worksInDepartmentIds, worksInStationIds }),
    }));
}

/** Every query is narrowed to `only` when it is given, so a write's answer reads one staff role. */
async function readStaffRoles(tx: Transaction, only: string | null): Promise<StaffRole[]> {
  const scope = and(
    isNull(staffRoles.hiddenAt),
    only === null ? undefined : eq(staffRoles.id, only),
  );
  const rows = await namedStaffRoleRows(tx, scope);
  const holders = byStaffRole(
    await tx
      .select({ staffRoleId: personStaffRoles.staffRoleId, personId: personStaffRoles.personId })
      .from(personStaffRoles)
      .innerJoin(staffRoles, eq(staffRoles.id, personStaffRoles.staffRoleId))
      .where(scope)
      .orderBy(asc(personStaffRoles.personId)),
  );
  return rows.map((staffRole) => ({
    ...staffRole,
    holderIds: (holders.get(staffRole.id) ?? []).map((h) => h.personId),
  }));
}

export function listStaffRoles(tx: Transaction): Promise<StaffRole[]> {
  return readStaffRoles(tx, null);
}

export async function listStaffRolesWithHolderNames(tx: Transaction): Promise<StaffRolesList> {
  const rows = await namedStaffRoleRows(tx, isNull(staffRoles.hiddenAt));
  const holders = byStaffRole(
    await tx
      .select({
        staffRoleId: personStaffRoles.staffRoleId,
        personId: personStaffRoles.personId,
        name: persons.displayName,
      })
      .from(personStaffRoles)
      .innerJoin(persons, eq(persons.id, personStaffRoles.personId))
      .orderBy(asc(personStaffRoles.personId)),
  );
  const areas = await listStaffingAreas(tx);
  const compare = createLabelComparator();
  const listed = rows.map((staffRole) => {
    const held = holders.get(staffRole.id) ?? [];
    const selected = new Set(staffRole.worksIn?.map(areaKey));
    return {
      ...staffRole,
      holderIds: held.map((h) => h.personId),
      holderNames: held.map((h) => h.name).sort(compare),
      places: areas.filter(({ area }) => selected.has(areaKey(area))),
    };
  });
  return { staffRoles: listed, areas };
}

export async function profilesLeftEmptyBy(
  tx: Transaction,
  staffRoleId: string,
): Promise<{ id: string; name: string }[]> {
  await assertStaffRoleExists(tx, staffRoleId);
  return tx
    .select({ id: deviceProfiles.id, name: deviceProfiles.name })
    .from(deviceProfiles)
    .innerJoin(
      deviceProfileAdmissionRoles,
      eq(deviceProfileAdmissionRoles.deviceProfileId, deviceProfiles.id),
    )
    .innerJoin(staffRoles, eq(staffRoles.id, deviceProfileAdmissionRoles.staffRoleId))
    .where(
      and(
        isNull(deviceProfiles.retiredAt),
        ne(deviceProfiles.formFactor, "kds"),
        isNull(staffRoles.hiddenAt),
      ),
    )
    .groupBy(deviceProfiles.id, deviceProfiles.name)
    .having(sql`count(*) = 1 and min(${staffRoles.id}) = ${staffRoleId}`)
    .orderBy(asc(deviceProfiles.name));
}

export async function createStarterStaffRole(tx: Transaction, name: string): Promise<string> {
  const visible = await tx
    .select({ colour: staffRoles.colour })
    .from(staffRoles)
    .where(isNull(staffRoles.hiddenAt));
  const [row] = await tx
    .insert(staffRoles)
    .values({ name, colour: firstUnusedCalendarColour(visible) })
    .returning({ id: staffRoles.id });
  return row!.id;
}

async function staffRoleScope(
  tx: Transaction,
  worksIn: readonly AreaRef[] | null,
  role?: StaffRole,
) {
  if (worksIn === null) return { worksInDepartmentIds: null, worksInStationIds: null };
  if (worksIn.length === 0) throw new AppError("staff_role.places_required", {});
  const areas = await listStaffingAreas(tx);
  const known = new Set(areas.map(({ area }) => areaKey(area)));
  if (worksIn.some((area) => !known.has(areaKey(area)))) throw invalid("worksIn");
  if (role !== undefined) {
    const painted = await tx
      .selectDistinct({
        departmentId: staffingDays.departmentId,
        stationId: staffingDays.stationId,
      })
      .from(staffingBlocks)
      .innerJoin(staffingDays, eq(staffingDays.id, staffingBlocks.dayId))
      .where(eq(staffingBlocks.staffRoleId, role.id));
    const excluded = new Set(
      painted
        .map(areaOfRow)
        .filter((area) => !roleWorksIn(worksIn, area))
        .map(areaKey),
    );
    const places = areas
      .filter(({ area }) => excluded.has(areaKey(area)))
      .map(({ name, area }) => ({ areaLabel: name, kind: area.kind }));
    if (places.length > 0)
      throw new AppError("staff_role.areas_in_use", { role: role.name, places });
  }
  return {
    worksInDepartmentIds: [
      ...new Set(worksIn.filter((area) => area.kind === "department").map(({ id }) => id)),
    ],
    worksInStationIds: [
      ...new Set(worksIn.filter((area) => area.kind === "station").map(({ id }) => id)),
    ],
  };
}

export async function createStaffRole(
  tx: Transaction,
  input: StaffRoleInput,
  actor: Actor,
): Promise<StaffRole> {
  const values = staffRoleValues(input);
  await assertNameFree(tx, values.name, null);
  const scope = await staffRoleScope(tx, input.worksIn ?? null);
  const [row] = await tx
    .insert(staffRoles)
    .values({ ...values, ...scope })
    .returning({ id: staffRoles.id });
  await recordActivity(tx, {
    kind: "job_role.created",
    subjectId: row!.id,
    personId: actor.personId,
    data: { name: values.name },
  });
  return readStaffRole(tx, row!.id);
}

export async function updateStaffRole(
  tx: Transaction,
  staffRoleId: string,
  input: StaffRoleInput,
  actor: Actor,
): Promise<StaffRole> {
  const values = staffRoleValues(input);
  await assertStaffRoleExists(tx, staffRoleId);
  await assertNameFree(tx, values.name, staffRoleId);
  const previous = await readStaffRole(tx, staffRoleId);
  const scope =
    input.worksIn === undefined ? {} : await staffRoleScope(tx, input.worksIn, previous);
  await tx
    .update(staffRoles)
    .set({ ...values, ...scope })
    .where(eq(staffRoles.id, staffRoleId));
  if (previous.name !== values.name)
    await recordActivity(tx, {
      kind: "job_role.renamed",
      subjectId: staffRoleId,
      personId: actor.personId,
      data: { from: previous.name, to: values.name },
    });
  return readStaffRole(tx, staffRoleId);
}

/** Replaces who holds the role. Nothing references a `person_staff_roles` row, so delete-then-insert is safe. */
export async function setStaffRoleHolders(
  tx: Transaction,
  staffRoleId: string,
  personIds: readonly string[],
  actor: Actor,
): Promise<StaffRole> {
  await assertStaffRoleExists(tx, staffRoleId);
  const unique = [...new Set(personIds)];
  if (unique.length > 0) {
    const found = await tx
      .select({ id: persons.id })
      .from(persons)
      .where(inArray(persons.id, unique));
    if (found.length !== unique.length) throw invalid("personIds");
  }
  const previous = await readStaffRole(tx, staffRoleId);
  for (const personId of previous.holderIds) {
    if (!unique.includes(personId))
      await recordActivity(tx, {
        kind: "job_role.member_removed",
        subjectId: personId,
        personId: actor.personId,
        data: { staffRoleId, name: previous.name },
      });
  }
  for (const personId of unique) {
    if (!previous.holderIds.includes(personId))
      await recordActivity(tx, {
        kind: "job_role.member_added",
        subjectId: personId,
        personId: actor.personId,
        data: { staffRoleId, name: previous.name },
      });
  }
  if (
    previous.holderIds.length !== unique.length ||
    unique.some((id) => !previous.holderIds.includes(id))
  ) {
    await tx.delete(personStaffRoles).where(eq(personStaffRoles.staffRoleId, staffRoleId));
    await insertInChunks(
      tx,
      personStaffRoles,
      unique.map((personId) => ({ personId, staffRoleId })),
    );
  }
  return readStaffRole(tx, staffRoleId);
}

export async function deleteStaffRole(
  tx: Transaction,
  staffRoleId: string,
  actor: Actor,
): Promise<{ outcome: "deleted" | "hidden"; removedFrom: number }> {
  await assertStaffRoleExists(tx, staffRoleId);
  const [used] = await tx
    .select({ id: shifts.id })
    .from(shifts)
    .where(eq(shifts.staffRoleId, staffRoleId))
    .limit(1);
  const previous = await readStaffRole(tx, staffRoleId);
  await setStaffRoleHolders(tx, staffRoleId, [], actor);
  if (used) {
    await tx
      .delete(deviceProfileAdmissionRoles)
      .where(eq(deviceProfileAdmissionRoles.staffRoleId, staffRoleId));
    await tx.delete(staffingBlocks).where(eq(staffingBlocks.staffRoleId, staffRoleId));
    await tx
      .update(staffRoles)
      .set({ hiddenAt: new Date().toISOString() })
      .where(eq(staffRoles.id, staffRoleId));
  } else {
    await tx.delete(staffRoles).where(eq(staffRoles.id, staffRoleId));
  }
  await recordActivity(tx, {
    kind: used ? "job_role.hidden" : "job_role.deleted",
    subjectId: staffRoleId,
    personId: actor.personId,
    data: { name: previous.name },
  });
  return { outcome: used ? "hidden" : "deleted", removedFrom: previous.holderIds.length };
}

export async function setPersonStaffRoles(
  tx: Transaction,
  input: {
    personId: string;
    staffRoleIds: readonly string[];
    expectedStaffRoleIds: readonly string[];
    actorId: string;
  },
): Promise<string[]> {
  const [person] = await tx
    .select({ id: persons.id })
    .from(persons)
    .where(eq(persons.id, input.personId));
  if (!person) throw new AppError("person.not_found", { personId: input.personId });
  const current = await tx
    .select({ id: staffRoles.id, name: staffRoles.name })
    .from(personStaffRoles)
    .innerJoin(staffRoles, eq(staffRoles.id, personStaffRoles.staffRoleId))
    .where(eq(personStaffRoles.personId, input.personId));
  const ids = [...new Set(input.staffRoleIds)].sort();
  const expected = [...new Set(input.expectedStaffRoleIds)].sort();
  const saved = current.map((r) => r.id).sort();
  if (saved.length !== expected.length || saved.some((id, i) => id !== expected[i]))
    throw new AppError("person.job_roles_changed", {});
  const roles = await listStaffRoles(tx);
  for (const id of ids) if (!roles.some((r) => r.id === id)) throw notFound(id);
  if (saved.length === ids.length && saved.every((id, i) => id === ids[i])) return ids;
  for (const role of current)
    if (!ids.includes(role.id))
      await recordActivity(tx, {
        kind: "job_role.member_removed",
        subjectId: input.personId,
        personId: input.actorId,
        data: { staffRoleId: role.id, name: role.name },
      });
  for (const id of ids)
    if (!saved.includes(id))
      await recordActivity(tx, {
        kind: "job_role.member_added",
        subjectId: input.personId,
        personId: input.actorId,
        data: { staffRoleId: id, name: roles.find((r) => r.id === id)!.name },
      });
  await tx.delete(personStaffRoles).where(eq(personStaffRoles.personId, input.personId));
  await insertInChunks(
    tx,
    personStaffRoles,
    ids.map((staffRoleId) => ({ personId: input.personId, staffRoleId })),
  );
  return ids;
}
