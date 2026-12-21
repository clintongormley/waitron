import type { Transaction } from "@waitron/db";
import { type PartyCommandArgs, type Firer, requireGroup } from "./order-group-records.js";
import { checkAndBumpParty } from "./parties.js";
import { passReady, type ReadyCommand } from "./pass-undo.js";
import type { OrderAttendance } from "./working-order-context.js";

export async function bumpGroupReady(
  tx: Transaction,
  partyId: string,
  groupId: string,
  args: PartyCommandArgs & ReadyCommand,
  firer: Firer = { personId: args.operatorId },
  attendance?: OrderAttendance,
): Promise<{ revision: number }> {
  const revision = await passReady(tx, { partyId, groupId }, args, firer, attendance, async () => {
    const next = await checkAndBumpParty(tx, partyId, args.expectedPartyRevision, "open");
    await requireGroup(tx, partyId, groupId);
    return next;
  });
  return { revision: revision! };
}
