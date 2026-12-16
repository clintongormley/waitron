import { afterEach, describe, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import "./close-without-paying-screen.js";
import type { TillCloseWithoutPaying } from "./close-without-paying-screen.js";
import type { CloseDish, CloseWithoutPayingView } from "../api/client.js";

afterEach(cleanupWidgets);

const dish = (name: string, amount: string | null, over: Partial<CloseDish> = {}): CloseDish => ({
  lineId: `line-${name}`,
  name,
  quantity: "1.000",
  amount,
  chargeKept: false,
  ...over,
});

const unpaid: CloseWithoutPayingView = {
  ending: "unpaid",
  receipt: null,
  served: { total: "24.50", dishes: [dish("Steak", "22.00"), dish("Beer", "2.50")] },
  sent: {
    total: "18.00",
    dishes: [dish("Croquettes", "9.50"), dish("Mixed salad", "8.50")],
    cancelSlip: true,
  },
  held: { total: "6.00", dishes: [dish("Flan", null, { lineId: null })], cancelSlip: false },
  payments: [],
  paid: "0.00",
  tips: "0.00",
  unpaid: "24.50",
  correctedReceiptPrints: false,
  needs: [],
  refusal: null,
  shown: "shown-1",
};
const paidWithReceipt: CloseWithoutPayingView = {
  ...unpaid,
  receipt: {
    number: "S/412",
    issuedAt: "2026-12-09T20:06:00.000Z",
    printedAt: "2026-12-09T20:46:00.000Z",
  },
  payments: [{ method: "card", amount: "20.00" }],
  paid: "20.00",
  unpaid: "4.50",
  correctedReceiptPrints: true,
};
const cancel: CloseWithoutPayingView = {
  ...unpaid,
  ending: "cancel",
  served: { total: "0.00", dishes: [] },
  unpaid: "0.00",
};
const cancelRefund: CloseWithoutPayingView = {
  ...cancel,
  payments: [{ method: "card", amount: "20.00" }],
  paid: "20.00",
  unpaid: "-20.00",
};
const overpaid: CloseWithoutPayingView = {
  ...paidWithReceipt,
  receipt: null,
  paid: "30.00",
  unpaid: "-5.50",
  correctedReceiptPrints: false,
  refusal: { code: "bill.served_dishes_paid" },
};

const states: [string, Partial<TillCloseWithoutPaying>][] = [
  ["unpaid", { view: unpaid }],
  ["unpaid with payments and a corrected receipt", { view: paidWithReceipt }],
  ["cancel", { view: cancel }],
  ["cancel with a refund", { view: cancelRefund }],
  ["refused by the box", { view: overpaid }],
  ["a request refused", { view: unpaid, refusal: "server.internal" }],
  ["changed elsewhere", { view: unpaid, changed: true }],
  [
    "changed elsewhere, its served and sent rows and Unpaid tinted",
    {
      view: unpaid,
      changed: true,
      replaced: {
        ...unpaid,
        served: { total: "0.00", dishes: [] },
        sent: { ...unpaid.sent, dishes: [] },
        unpaid: "0.00",
      },
    },
  ],
];

describe.each(["light", "dark"] as const)("till-close-without-paying a11y (%s theme)", (theme) => {
  it.each(states)("%s has no violations", async (_, props) => {
    const { host } = await mountWidget<TillCloseWithoutPaying>(
      "till-close-without-paying",
      { backLabel: "Bill 1", billName: "Bill 1", ...props },
      theme,
    );
    await expectNoA11yViolations(host);
  });
});
