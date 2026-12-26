import type { Transaction } from "@waitron/db";
import { VENUE_SERVICE } from "./modules.js";
import { assertPartyAllergyAnswered } from "./party-allergy.js";
import { unsentDishLines } from "./working-order-kitchen-fire.js";

export async function assertPaymentAllergyAnswered(
  tx: Transaction,
  orderId: string,
  partyId: string | null,
): Promise<void> {
  if (partyId === null || !(await VENUE_SERVICE.findOrderContext(tx, orderId))?.tablePayFirst)
    return;
  if ((await unsentDishLines(tx, orderId, "payment")).length > 0)
    await assertPartyAllergyAnswered(tx, partyId);
}
