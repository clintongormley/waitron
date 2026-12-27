import { and, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import { webauthnCredentials, persons, listActivePersonsWithPermission } from "@waitron/identity";

const hasAuthenticator = sql<boolean>`${persons.totpSecret} is not null`.mapWith(Boolean);

export async function readEmergencyPeople(tx: Transaction) {
  const admitted = await listActivePersonsWithPermission(tx, "node.manage");
  const people = await tx
    .select({
      personId: persons.id,
      hasAuthenticator,
    })
    .from(persons)
    .where(
      inArray(
        persons.id,
        admitted.map((p) => p.personId),
      ),
    );
  const presence = new Map(people.map((p) => [p.personId, p.hasAuthenticator]));
  return admitted.map((p) => ({ ...p, hasAuthenticator: presence.get(p.personId) === true }));
}

export async function readOutsideDashboardPeople(tx: Transaction, actor: string) {
  const localKeys = tx
    .select({ personId: webauthnCredentials.personId })
    .from(webauthnCredentials)
    .where(isNull(webauthnCredentials.outsideAddress));
  const people = await tx
    .select({ id: persons.id, name: persons.displayName, hasAuthenticator })
    .from(persons)
    .where(
      and(
        eq(persons.status, "active"),
        or(
          eq(persons.id, actor),
          and(isNotNull(persons.email), isNotNull(persons.passwordHash)),
          inArray(persons.id, localKeys),
        ),
      ),
    )
    .orderBy(persons.displayName);
  return {
    hasAuthenticator: people.some((p) => p.id === actor && p.hasAuthenticator),
    withoutAuthenticator: people
      .filter((p) => p.id !== actor && !p.hasAuthenticator)
      .map((p) => p.name),
  };
}
