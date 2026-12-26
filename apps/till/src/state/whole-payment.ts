import { payWholeAfterAnswer } from "./payment-allergy.js";
import type { TableAllergy } from "../screens/table-allergy.js";
import type { FoundBillPayHost } from "./found-bill-pay.js";
import { rememberOtherCardMachine } from "./local-storage.js";
import type { Dining } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { TillSaleResult } from "../api/payments-api.js";
import type { WholePayment } from "./till-app-types.js";

export function sendWholePayment(
  allergy: () => TableAllergy,
  dining: (id: string) => Dining,
  issuer: () => string | undefined,
): FoundBillPayHost["send"] {
  return (api, id, payment, current) =>
    payWholeAfterAnswer(allergy(), id, current, async () => {
      const result = await send(api, id, payment, () => dining(id));
      if (payment.tender.method === "card")
        rememberOtherCardMachine(issuer(), payment.tender.otherCardMachineId);
      return result;
    });
}

/** Sends one payment for a whole bill as it was first pressed; `dining` is read only when the
 * payment kept none and its route takes one. */
function send(
  api: TillApi,
  billId: string,
  payment: WholePayment,
  dining: () => Dining,
): Promise<TillSaleResult> {
  const { tender, expectedEdit, shownInvoice } = payment;
  if (payment.closeZeroOnReader)
    return api.closeZeroBillOnReader(billId, {
      expectedEdit,
      dining: payment.dining ?? dining(),
      shownInvoice,
    });
  if (payment.presented)
    return api.collectOrder(billId, tender, undefined, expectedEdit, shownInvoice);
  return api.recordSale(
    [],
    tender,
    billId,
    undefined,
    undefined,
    undefined,
    undefined,
    expectedEdit,
    payment.dining ?? dining(),
    shownInvoice,
  );
}
