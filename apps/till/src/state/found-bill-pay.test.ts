import { expect, it } from "vitest";
import type { TillSaleResult } from "../api/payments-api.js";
import { billRow } from "../../test/find-bill-fixtures.js";
import { statedHost } from "../../test/stated-host.js";
import { FoundBillPay, type FoundBillPayHost } from "./found-bill-pay.js";

const cash = { method: "cash", tendered: "60.00" } as const;

function payHost(over: Partial<FoundBillPayHost> = {}, edit = { expectedEdit: null }) {
  const api = {} as never;
  const host = statedHost({
    holdRefusal: () => null,
    observation: () => ({ billId: "wo-52", api, session: 1, ...edit, shownInvoice: null }),
    session: () => 1,
    api: () => api,
    isConnected: () => true,
    unanswered: new Map(),
    collectionBill: () => billRow({ workingOrderId: "wo-52", stillOwed: "52.00" }),
    ...over,
  });
  return { host, pay: new FoundBillPay(host as unknown as FoundBillPayHost) };
}

it.each([
  ["a held bill", payHost({ holdRefusal: () => "sale.error" }), "sale.error"],
  ["a bill whose edit was never read", payHost({}, {} as never), { code: "draft.out_of_date" }],
])("takes no money for %s, and says why on Pay", async (_, { host, pay }, said) => {
  await pay.payFromPay(4, cash);
  expect(host.payRefused).toHaveBeenCalledExactlyOnceWith(4, said);
  expect(host.send).not.toHaveBeenCalled();
  expect(host.unanswered.size).toBe(0);
});

it("reports a payment answered after the till moved on as paid late, showing no receipt", async () => {
  let visit = 1;
  const send = async () => (visit++, { invoiceNumber: "A/1" } as TillSaleResult);
  const { host, pay } = payHost({ visit: () => visit, send });
  await pay.payFromPay(4, cash);
  expect(host.paidLate).toHaveBeenCalledExactlyOnceWith("wo-52");
  expect(host.paid).not.toHaveBeenCalled();
  expect(host.setSubmitting).toHaveBeenLastCalledWith(false);
});
