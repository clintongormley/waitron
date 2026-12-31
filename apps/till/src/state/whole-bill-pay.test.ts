import { expect, it } from "vitest";
import type { PartyBill } from "../api/floor-api.js";
import { statedHost } from "../../test/stated-host.js";
import { WholeBillPay } from "./whole-bill-pay.js";

type Parts = ConstructorParameters<typeof WholeBillPay>;
const outOfDate = { code: "draft.out_of_date" };

function till(over: { edit?: null; paused?: boolean; goOn?: boolean } = {}) {
  const actions = statedHost({
    ...{ api: {}, operatorSession: 1, orderVisit: 1, activeTabId: "wo-1", capabilities: [] },
    partyBills: [{ workingOrderId: "wo-1", status: "placed", outstanding: "42.00" } as PartyBill],
    holdRefusal: () => null,
    payInvoiceFacts: () => ({ bills: [] }),
    errorKey: undefined as unknown,
  });
  const shared = statedHost({
    collectionBill: () => ({ workingOrderId: "wo-1" }),
    unanswered: new Map(),
    flushDraft: async () => true,
    reader: () => ({ name: "Reader", printsSlip: false }),
  });
  const host = statedHost({
    ...{ presentedPaying: null as { refusal: unknown } | null, handheldMode: false },
    ...{ otherCardMachines: [], unknownCardOutcome: new Map(), billBalance: null },
    paymentsPaused: () => over.paused ?? false,
    goOn: async () => over.goOn ?? true,
    flushNote: async () => true,
    expectedEditFor: () => (over.edit === null ? null : { billId: "wo-1" }),
    counterRefusal: (error: unknown) => error,
  });
  const parts = [actions, shared, host] as unknown as Parts;
  return { actions, shared, host, pay: new WholeBillPay(...parts) };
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

it("opens no Pay while payments wait, or when staff answer No to going on", async () => {
  const waiting = till({ paused: true });
  waiting.pay.openFoundPay("wo-1");
  expect(waiting.host.presentedPaying).toBeNull();
  const no = till({ goOn: false });
  await no.pay.openPresented("wo-1");
  expect(no.host.presentedPaying).toBeNull();
});
