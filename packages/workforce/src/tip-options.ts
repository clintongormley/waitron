import { AppError, businessDayAt } from "@waitron/shared";
import { departments, readVenueClock, type Transaction } from "@waitron/db";
import { persons } from "@waitron/identity";
import { and, asc, eq, gte, inArray, or, isNull } from "drizzle-orm";
import { timeEntries } from "./schema/time-entries.js";
import { tipRules, tipMembers } from "./schema/tip-sharing.js";
import {
  changeTipChoice,
  tipChoiceOn,
  endTipMembership,
  type TipChoice,
  type TipHistory,
} from "./tip-periods.js";

export async function hasClockIn(tx: Transaction) {
  const [clockIn] = await tx
    .select({ id: timeEntries.id })
    .from(timeEntries)
    .where(eq(timeEntries.entryKind, "in"))
    .limit(1);
  return !!clockIn;
}

export async function tipOptions(tx: Transaction) {
  if (!(await hasClockIn(tx))) return null;
  const listed = tx
    .select({ id: tipMembers.personId })
    .from(tipMembers)
    .where(isNull(tipMembers.until));
  const rows = await tx
    .select({ id: persons.id, displayName: persons.displayName, status: persons.status })
    .from(persons)
    .where(
      or(
        eq(persons.status, "active"),
        and(eq(persons.status, "pending"), inArray(persons.id, listed)),
      ),
    )
    .orderBy(asc(persons.displayName), asc(persons.id));
  const people = rows.map(({ status, ...person }) =>
    status === "pending" ? { ...person, pending: true } : person,
  );
  const active = await tx
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(eq(departments.active, true))
    .orderBy(asc(departments.name), asc(departments.id));
  return { people, departments: active };
}

export async function activeTipPersonIds(
  tx: Transaction,
  departmentId: string,
  current: readonly string[] = [],
) {
  const options = await tipOptions(tx);
  if (!options?.departments.some(({ id }) => id === departmentId))
    throw new AppError("management.request_invalid", { field: "departmentId" });
  return options.people
    .filter((p) => !("pending" in p) || current.includes(p.id))
    .map(({ id }) => id);
}

export async function readTipHistory(tx: Transaction, departmentId: string): Promise<TipHistory> {
  const rules = await tx.select().from(tipRules).where(eq(tipRules.departmentId, departmentId));
  const members = await tx
    .select()
    .from(tipMembers)
    .where(eq(tipMembers.departmentId, departmentId));
  return { rules, members };
}

async function writeMembers(
  tx: Transaction,
  departmentId: string,
  before: TipHistory,
  after: TipHistory,
) {
  const unchanged = new Set(after.members);
  const existing = new Set(before.members);
  for (const row of before.members) {
    if (!unchanged.has(row))
      await tx
        .delete(tipMembers)
        .where(
          and(
            eq(tipMembers.departmentId, departmentId),
            eq(tipMembers.personId, row.personId),
            eq(tipMembers.from, row.from),
          ),
        );
  }
  for (const row of after.members) {
    if (!existing.has(row)) await tx.insert(tipMembers).values({ ...row, departmentId });
  }
}

export async function saveTipChoice(
  tx: Transaction,
  departmentId: string,
  today: string,
  choice: TipChoice,
) {
  const before = await readTipHistory(tx, departmentId);
  const ids = await activeTipPersonIds(tx, departmentId, tipChoiceOn(before, today)?.personIds);
  const after = changeTipChoice(before, today, choice, ids);
  if (before.rules !== after.rules) {
    await tx
      .delete(tipRules)
      .where(
        and(
          eq(tipRules.departmentId, departmentId),
          after.rules.length === 1 ? undefined : gte(tipRules.from, choice.from),
        ),
      );
    await tx.insert(tipRules).values({ departmentId, from: choice.from, method: choice.method });
  }
  await writeMembers(tx, departmentId, before, after);
}

export async function leaveTipLists(tx: Transaction, personId: string, at = new Date()) {
  const open = await tx
    .select()
    .from(tipMembers)
    .where(and(eq(tipMembers.personId, personId), isNull(tipMembers.until)));
  if (!open.length) return;
  const today = businessDayAt(await readVenueClock(tx), at);
  for (const member of open) {
    const before = { rules: [], members: [member] };
    await writeMembers(tx, member.departmentId, before, endTipMembership(before, today, personId));
  }
}

export async function joinTipLists(
  tx: Transaction,
  personId: string,
  departmentIds: readonly string[],
) {
  const today = businessDayAt(await readVenueClock(tx), new Date());
  const options = await tipOptions(tx);
  for (const departmentId of new Set(departmentIds)) {
    if (
      !options?.departments.some(({ id }) => id === departmentId) ||
      !tipChoiceOn(await readTipHistory(tx, departmentId), today)
    )
      throw new AppError("management.request_invalid", { field: "tipDepartmentIds" });
    await tx.insert(tipMembers).values({ departmentId, personId, from: today });
  }
}
