import { AppError } from "@waitron/shared";
import { parties, type Transaction } from "@waitron/db";
import { eq, sql } from "drizzle-orm";

/**
 * Move the party's revision on without comparing it: for a write that is not a party command of its
 * own and carries no revision (D19), such as a line edit or a void, whose bill's revision guards it.
 * Answers the new revision.
 */
export async function bumpPartyRevision(
  tx: Transaction,
  partyId: string,
): Promise<number | undefined> {
  const [bumped] = await tx
    .update(parties)
    .set({ revision: sql`${parties.revision} + 1` })
    .where(eq(parties.id, partyId))
    .returning({ revision: parties.revision });
  return bumped?.revision;
}

export async function survivingParty(tx: Transaction, partyId: string): Promise<string> {
  const seen = new Set<string>();
  for (;;) {
    if (seen.has(partyId)) throw new AppError("allergy.invalid", { field: "partyId" });
    seen.add(partyId);
    const [party] = await tx.select().from(parties).where(eq(parties.id, partyId));
    if (party === undefined) throw new AppError("allergy.invalid", { field: "partyId" });
    if (party.mergedIntoPartyId === null) return partyId;
    partyId = party.mergedIntoPartyId;
  }
}
