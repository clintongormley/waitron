import "./errors.js";
import { AppError } from "@waitron/shared";
import { and, eq, isNotNull, isNull, or } from "drizzle-orm";
import { persons, personRoles, roles, webauthnCredentials, type Transaction } from "@waitron/db";
import type { PersonAuthority } from "./authority.js";

export function actorCovers(actor: PersonAuthority, target: PersonAuthority): boolean {
  return (
    (actor.admin || !target.admin) &&
    [...target.permissions].every((permission) => actor.permissions.has(permission))
  );
}

export function assertActorCovers(actor: PersonAuthority, target: PersonAuthority): void {
  if (!actorCovers(actor, target))
    throw new AppError("person.holds_more", { personId: target.personId });
}

const dashboardEnrollment = and(
  eq(persons.status, "active"),
  or(
    isNotNull(persons.passwordHash),
    isNotNull(persons.googleSubject),
    and(isNotNull(webauthnCredentials.id), isNull(webauthnCredentials.outsideAddress)),
  ),
);

export async function hasDashboardEnrollment(tx: Transaction, personId: string): Promise<boolean> {
  const [person] = await tx
    .select({ id: persons.id })
    .from(persons)
    .leftJoin(webauthnCredentials, eq(webauthnCredentials.personId, persons.id))
    .where(and(eq(persons.id, personId), dashboardEnrollment))
    .limit(1);
  return person !== undefined;
}

export async function assertUsableAdminRemains(tx: Transaction): Promise<void> {
  const [admin] = await tx
    .select({ id: persons.id })
    .from(persons)
    .innerJoin(personRoles, eq(personRoles.personId, persons.id))
    .innerJoin(roles, eq(roles.id, personRoles.roleId))
    .leftJoin(webauthnCredentials, eq(webauthnCredentials.personId, persons.id))
    .where(and(eq(roles.builtInKey, "admin"), dashboardEnrollment))
    .limit(1);
  if (admin === undefined) throw new AppError("person.last_admin", {});
}
