import {
  resolveManagementSession,
  dashboardAddress,
  dashboardAddressMatches,
} from "./management-session.js";
import { and, eq } from "drizzle-orm";
import {
  dashboardSessions,
  nowIso,
  persons,
  webauthnCredentials,
  withFoldedPersonChanges,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";

async function offers(tx: Transaction, personId: string) {
  const [person] = await tx
    .select({ local: persons.passkeyOfferedAt, outside: persons.outsidePasskeyOffers })
    .from(persons)
    .where(eq(persons.id, personId));
  return person;
}

export async function shouldOfferPasskey(
  tx: Transaction,
  input: { personId: string },
): Promise<boolean> {
  const person = await offers(tx, input.personId);
  const address = dashboardAddress();
  if (!person || (address === null ? person.local !== null : person.outside?.includes(address)))
    return false;
  const [credential] = await tx
    .select({ id: webauthnCredentials.id })
    .from(webauthnCredentials)
    .where(
      and(
        dashboardAddressMatches(webauthnCredentials.outsideAddress),
        eq(webauthnCredentials.personId, input.personId),
      ),
    )
    .limit(1);
  return credential === undefined;
}

/**
 * Called when the person settles the offer — adding a passkey or skipping — not when it is shown, so
 * an interrupted offer returns.
 */
export async function markPasskeyOffered(
  tx: Transaction,
  input: { personId: string; sessionRowId?: string },
): Promise<void> {
  const address = dashboardAddress();
  if (input.sessionRowId && address !== null) await clearResetPasskeyOffer(tx, input.sessionRowId);
  const changes =
    address === null
      ? { passkeyOfferedAt: nowIso() }
      : {
          outsidePasskeyOffers: [
            ...new Set([...((await offers(tx, input.personId))?.outside ?? []), address]),
          ],
        };
  await tx
    .update(persons)
    .set(withFoldedPersonChanges(changes))
    .where(eq(persons.id, input.personId));
}

export async function clearResetPasskeyOffer(tx: Transaction, sessionRowId: string) {
  await tx
    .update(dashboardSessions)
    .set({ resetPasskeyOffer: false })
    .where(eq(dashboardSessions.id, sessionRowId));
}

// The login itself proves this offer only. It never opens the confirmation window for other changes.
export async function freshOutsidePasskeyOffer(tx: Transaction, token: string) {
  if (dashboardAddress() === null) return false;
  const session = await resolveManagementSession(tx, token, { touch: false });
  const [row] = await tx
    .select({ createdAt: dashboardSessions.createdAt, reset: dashboardSessions.resetPasskeyOffer })
    .from(dashboardSessions)
    .where(eq(dashboardSessions.id, session.sessionRowId));
  const age = Date.now() - Date.parse(row?.createdAt ?? "");
  if (!(age >= 0 && age < 15 * 60_000)) return false;
  if (row?.reset) return "reset" as const;
  return shouldOfferPasskey(tx, session);
}
