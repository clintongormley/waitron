import type { TillApp } from "../till-app.js";
import type { ChangeSplit } from "../widgets/split-equally-pay.js";
import type { BillPaymentResults } from "./bill-payment-results.js";
import { refusalOf } from "./bill-payment.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "./draft-sync.js";
import type { BillPaying } from "./table-pay-quote.js";

export const changeSplit =
  (app: TillApp, results: BillPaymentResults, { id, billId }: BillPaying): ChangeSplit =>
  async (people, paid) => {
    const { signal, done } = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const sent = crypto.randomUUID();
      let at = results.nextTick();
      const bill = await app.api.changeGuestSplit(billId, sent, { people, paid }, { signal });
      if (at > results.countChangedAt) at = results.countChangedAt = results.nextTick();
      await results.showBillPayingBalance(id, billId, bill, at);
      await app.updateComplete;
      return bill.split?.left ?? (Number(bill.outstanding) > 0 ? people : null);
    } catch (error) {
      // Its action would name a card reader, which the count does not use.
      return { ...refusalOf(error, false), action: "" };
    } finally {
      done();
    }
  };
