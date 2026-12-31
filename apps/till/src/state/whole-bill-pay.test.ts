import { expect, it } from "vitest";
import { statedHost } from "../../test/stated-host.js";
import { WholeBillPay } from "./whole-bill-pay.js";

type Parts = ConstructorParameters<typeof WholeBillPay>;
const outOfDate = { code: "draft.out_of_date" };

function till(over: { edit?: null; paused?: boolean; goOn?: boolean } = {}) {
  const actions = statedHost<Parts[0]>({
    api: {},
    operatorSession: 1,
    orderVisit: 1,
    activeTabId: "wo-1",
    capabilities: [],
    partyBills: [{ workingOrderId: "wo-1", status: "placed", outstanding: "42.00" }],
    holdRefusal: () => null,
    payInvoiceFacts: () => ({ bills: [] }),
    errorKey: undefined,
  });
  const shared = statedHost<Parts[1]>({
    collectionBill: () => ({ workingOrderId: "wo-1" }),
    unanswered: new Map(),
    flushDraft: async () => true,
    reader: () => ({ name: "Reader", printsSlip: false }),
  });
  const host = statedHost<Parts[2]>({
    presentedPaying: null,
    handheldMode: false,
    otherCardMachines: [],
    unknownCardOutcome: new Map(),
    billBalance: null,
    paymentsPaused: () => over.paused ?? false,
    goOn: async () => over.goOn ?? true,
    flushNote: async () => true,
    expectedEditFor: () => (over.edit === null ? null : { billId: "wo-1" }),
    counterRefusal: (error: unknown) => error,
  });
  return { actions, shared, host, pay: new WholeBillPay(actions, shared, host) };
}
const cash = new CustomEvent("pay", { detail: { method: "cash", amount: "42.00" } });

it("takes no cash for a bill whose edit was never read, and says the order changed", async () => {
  const { actions, shared, pay } = till({ edit: null });
  await pay.onPayTab(cash);
  expect(shared.send).not.toHaveBeenCalled();
  expect(actions.errorKey).toEqual(outOfDate);
  expect(shared.setSubmitting).toHaveBeenLastCalledWith(false);
});

it("charges no card for such a bill, and says so on Pay", async () => {
  const { shared, host, pay } = till({ edit: null });
  await pay.openPresented("wo-1");
  await pay.presentedTender.pay({ method: "card" });
  expect(shared.payOnReader).not.toHaveBeenCalled();
  expect(host.presentedPaying?.refusal).toEqual(outOfDate);
  expect(shared.setSubmitting).toHaveBeenLastCalledWith(false);
});

it("opens no Pay from Find a bill while payments wait", () => {
  const { host, pay } = till({ paused: true });
  pay.openFoundPay("wo-1");
  expect(host.presentedPaying).toBeNull();
});

it("opens no Pay when staff answer No to going on", async () => {
  const { host, pay } = till({ goOn: false });
  await pay.openPresented("wo-1");
  expect(host.presentedPaying).toBeNull();
});
