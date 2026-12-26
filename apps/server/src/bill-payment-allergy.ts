import { leftUnpaidPartyClosed } from "./bill-reopen-state.js";
import type { Transaction } from "@waitron/db";
import { VENUE_SERVICE } from "./modules.js";
import { assertPartyAllergyAnswered } from "./party-allergy.js";
import { unsentDishLines } from "./working-order-kitchen-fire.js";

export async function assertPaymentAllergyAnswered(
  tx: Transaction,
  orderId: string,
  partyId: string | null,
): Promise<void> {
  if (partyId && (await paymentSendsDishes(tx, orderId, partyId)))
    await assertPartyAllergyAnswered(tx, partyId);
}

export async function paymentSendsDishes(tx: Transaction, orderId: string, partyId: string) {
  return (
    (await VENUE_SERVICE.findOrderContext(tx, orderId))?.tablePayFirst === true &&
    !(await leftUnpaidPartyClosed(tx, orderId, partyId)) &&
    (await unsentDishLines(tx, orderId, "payment")).length > 0
  );
}
