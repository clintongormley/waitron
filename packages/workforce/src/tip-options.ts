import { AppError } from "@waitron/shared";
import { departments, type Transaction } from "@waitron/db";
import { persons } from "@waitron/identity";
import { asc, eq } from "drizzle-orm";
import { timeEntries } from "./schema/time-entries.js";

export async function tipOptions(tx: Transaction) {
  const [clockIn] = await tx
    .select({ id: timeEntries.id })
    .from(timeEntries)
    .where(eq(timeEntries.entryKind, "in"))
    .limit(1);
  if (!clockIn) return null;
  const people = await tx
    .select({ id: persons.id, displayName: persons.displayName })
    .from(persons)
    .where(eq(persons.status, "active"))
    .orderBy(asc(persons.displayName), asc(persons.id));
  const active = await tx
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(eq(departments.active, true))
    .orderBy(asc(departments.name), asc(departments.id));
  return { people, departments: active };
}

export async function activeTipPersonIds(tx: Transaction, departmentId: string) {
  const options = await tipOptions(tx);
  if (!options?.departments.some(({ id }) => id === departmentId))
    throw new AppError("management.request_invalid", { field: "departmentId" });
  return options.people.map(({ id }) => id);
}
