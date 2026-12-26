import { signInChallenges, type Transaction } from "@waitron/db";
import { and, desc, eq, gt, inArray, isNotNull, lte, ne, or, sql, type SQL } from "drizzle-orm";

export type SignInChallengeKind = typeof signInChallenges.$inferSelect.kind;
export const TOTP_ENROLLMENT_TTL_MS = 15 * 60 * 1000;
const LONGEST_OTHER_LIFETIME_MS = 10 * 60 * 1000;

/** Expired, or stamped more than 15 minutes ahead for an authenticator setup, or 10 for any other kind, as after a backward clock step. */
export function lapsedSignInChallenge(now: Date): SQL {
  const { expiresAt, kind } = signInChallenges;
  const ahead = (ms: number) => new Date(now.getTime() + ms).toISOString();
  return or(
    lte(expiresAt, now.toISOString()),
    gt(expiresAt, ahead(TOTP_ENROLLMENT_TTL_MS)),
    and(ne(kind, "totp_enrolment"), gt(expiresAt, ahead(LONGEST_OTHER_LIFETIME_MS))),
  )!;
}

export async function insertSignInChallenge(
  tx: Transaction,
  row: {
    kind: SignInChallengeKind;
    personId: string | null;
    lifetimeMs: number;
    now?: Date;
    outsideAddress?: string | null;
    challenge?: string;
    stateHash?: string;
    nonce?: string;
    verifier?: string;
    encryptedSecret?: string;
  },
): Promise<string> {
  const { now = new Date(), lifetimeMs, ...values } = row;
  await tx.delete(signInChallenges).where(lapsedSignInChallenge(now));
  const [inserted] = await tx
    .insert(signInChallenges)
    .values({
      ...values,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + lifetimeMs).toISOString(),
    })
    .returning({ id: signInChallenges.id });
  if (row.kind === "passkey_login" && row.outsideAddress != null) {
    // Insertion order also separates requests that arrived in the same millisecond.
    const { id, kind, outsideAddress } = signInChallenges;
    const displaced = tx
      .select({ id })
      .from(signInChallenges)
      .where(and(eq(kind, "passkey_login"), isNotNull(outsideAddress)))
      .orderBy(desc(sql`rowid`))
      .limit(1)
      .offset(100);
    await tx.delete(signInChallenges).where(inArray(id, displaced));
  }
  return inserted!.id;
}
