import { expect, it } from "vitest";
import { render } from "lit";
import * as ui from "../index.js";
import type { BillMoneyBalance } from "./balance.js";

const bill: BillMoneyBalance = {
  total: "20.00",
  received: "10.00",
  reserved: "0.00",
  tips: "0.00",
  outstanding: "10.00",
  payments: [],
};
const payment = { state: "received", applied: "10.00", tip: "2.00" };

function show(balance: BillMoneyBalance | null, locale = "en-GB") {
  const root = document.createElement("section");
  render(ui.billPayBalance(balance, locale), root);
  return root;
}

it("shows a dash for an absent amount and still formats a real zero", () => {
  const root = document.createElement("dl");
  render(ui.billTotalPair("Refund", null, "en-GB"), root);
  expect(root.querySelector("dt")?.textContent).toBe("Refund");
  expect(root.querySelector("dd")?.textContent).toBe("—");
  render(ui.billTotalPair("Paid", "0.00", "en-GB"), root);
  expect(root.querySelector("dd")?.textContent).toBe("€0.00");
});

it("shows a loading line until the bill arrives", () => {
  expect(ui.cancelledRefundAmount(null)).toBeUndefined();
  expect(ui.overpaidOf(null)).toBeNull();
  expect(ui.reservedOf(null)).toBeNull();
  expect(ui.reservedOf({ reserved: "0.00" })).toBeNull();
  expect(show(null).querySelector("p.muted[data-pay-balance]")?.textContent).toBe(
    "Reading the bill's payments…",
  );
});

it("shows the balance in order with the outstanding amount last", () => {
  const root = show(bill);
  expect(root.querySelector("dl.balance[data-pay-balance]")?.getAttribute("aria-label")).toBe(
    "This bill",
  );
  expect([...root.querySelectorAll("dt,dd")].map((node) => node.textContent)).toEqual([
    "Total",
    "€20.00",
    "Paid",
    "€10.00",
    "Still to pay",
    "€10.00",
  ]);
  expect(root.querySelector("[data-pay-outstanding][data-last] dd")?.textContent).toBe("€10.00");
});

it("distinguishes the whole extra, ordinary payments, Refund and Keep", () => {
  const over = { ...bill, outstanding: "-5.00", overpaid: "9.00", overpaidInAdvances: "4.00" };
  expect(show(over).querySelector("[data-pay-overpaid] dd")?.textContent).toBe("€9.00");
  expect(ui.overpaidOf(over)).toBe("5.00");
  expect(ui.overpaidOf({ ...over, overpaidInAdvances: "9.00" })).toBeNull();
  const offered = { overpaid: [{ method: "cash" as const, maximum: "7.00", available: true }] };
  expect(ui.refundableOverpaid({ ...over, refundDestinations: offered })).toBe("7.00");
  expect(ui.refundableOverpaid(over)).toBe("5.00");
  expect(ui.keepableOverpaid({ ...over, keepAsTip: "9.00" })).toBe("9.00");
  expect(ui.keepableOverpaid({ ...over, keepAsTip: "0.00" })).toBeNull();
  expect(ui.keepableOverpaid({ overpaid: "5.00" })).toBe("5.00");
  expect(ui.keepableOverpaid(null)).toBeNull();
});

it("counts received money including held money and tips, less completed refunds only", () => {
  const refund = { appliedAmount: "2.00", tipAmount: "0.50" };
  const root = show({
    ...bill,
    tips: "1.50",
    reserved: "4.00",
    alreadyRefunded: "2.00",
    payments: [
      {
        ...payment,
        held: "0.20",
        refunds: [
          { ...refund, state: "completed" },
          { ...refund, state: "pending" },
          { ...refund, state: "failed" },
        ],
      },
      { ...payment, state: "pending", applied: "4.00" },
    ],
  });
  expect([...root.querySelectorAll("dt,dd")].map((node) => node.textContent)).toEqual([
    "Total",
    "€20.00",
    "Discount",
    "−\u2060€2.00",
    "Tip",
    "€1.50",
    "Paid",
    "€12.20",
    "Refunded",
    "−\u2060€2.50",
    "Card refund in progress",
    "−\u2060€2.50",
    "Card payment in progress",
    "€4.00",
    "Still to pay",
    "€10.00",
  ]);
});

it("keeps the tip row when a received tip has been returned", () => {
  expect(
    show({ ...bill, payments: [payment] }).querySelector("[data-pay-tip-total] dd")?.textContent,
  ).toBe("€0.00");
  expect(
    show({ ...bill, keeps: [{ amount: "1.00", at: "2026-01-03", by: "Alex" }] }).querySelector(
      "[data-pay-tip-total] dd",
    )?.textContent,
  ).toBe("€0.00");
  expect(
    show({ ...bill, payments: [{ ...payment, state: "pending" }] }).querySelector(
      "[data-pay-tip-total]",
    ),
  ).toBeNull();
});

it("does not show a zero or negative amount owing or an empty tip", () => {
  for (const outstanding of ["0.00", "-0.01"]) {
    const root = show({
      ...bill,
      outstanding,
      overpaid: "0.00",
      payments: [{ ...payment, tip: "0.00" }],
    });
    expect(root.querySelector("[data-last], [data-pay-tip-total]")).toBeNull();
    expect(root.querySelector("[data-pay-received] dd")?.textContent).toBe("€10.00");
  }
});

it("shows the excess instead of a negative amount owing", () => {
  const root = show({ ...bill, outstanding: "-1.00", overpaid: "1.00" });
  expect(root.querySelector("[data-pay-overpaid] dt")?.textContent).toBe("Overpaid");
  expect(root.querySelector("[data-pay-overpaid][data-last] dd")?.textContent).toBe("€1.00");
  expect(root.querySelector("[data-pay-outstanding]")).toBeNull();
});

it("returns all received money including tips on cancellation", () => {
  const root = show({ ...bill, cancelled: true, tips: "2.00", overpaid: "1.00" });
  expect(root.querySelector("[data-pay-overpaid] dd")?.textContent).toBe("€12.00");
  expect(root.querySelector("[data-pay-tip-total], [data-pay-outstanding]")).toBeNull();
});

it("shows a net tip even without individual payment rows", () => {
  expect(
    show({ ...bill, tips: "1.25" }).querySelector("[data-pay-tip-total] dd")?.textContent,
  ).toBe("€1.25");
});

it("labels the amount owed to a guest in the guest's words", () => {
  const root = document.createElement("section");
  render(ui.billPayBalance({ ...bill, overpaid: "19.00" }, "en-GB", "To be returned"), root);
  expect(root.querySelector("[data-pay-overpaid] dt")?.textContent).toBe("To be returned");
});

it("shows the whole payment and one balance after a phone sell-out", () => {
  const booking = { ...payment, tip: "0.00" };
  const phone = { ...booking, applied: "20.00" };
  const food = { ...bill, total: "24.00", outstanding: "-6.00" };
  const root = show({ ...food, received: "30.00", overpaid: "6.00", payments: [booking, phone] });
  expect.soft(root.querySelector("[data-pay-received] dd")?.textContent).toBe("€30.00");
  expect(root.querySelector("[data-pay-overpaid] dd")?.textContent).toBe("€6.00");
  expect(root.querySelector("[data-pay-outstanding]")).toBeNull();
});

it.each([
  [false, "€3.00"],
  [true, "€13.00"],
] as const)(
  "counts a pending tip against the return only on cancellation (cancelled %s)",
  (cancelled, left) => {
    const root = show({
      ...bill,
      cancelled,
      total: cancelled ? "0.00" : "10.00",
      received: "15.00",
      tips: "2.00",
      outstanding: cancelled ? "-15.00" : "-5.00",
      overpaid: cancelled ? "15.00" : "5.00",
      payments: [
        {
          ...payment,
          applied: "2.00",
          refunds: [{ state: "pending", appliedAmount: "2.00", tipAmount: "2.00" }],
        },
        { ...payment, applied: "13.00", tip: "0.00" },
      ],
    });
    expect(root.querySelector("[data-pay-refunding] dd")?.textContent).toBe("−\u2060€4.00");
    expect(root.querySelector("[data-pay-overpaid] dd")?.textContent).toBe(left);
  },
);

it("keeps Items net while separating real refunds from money moved out of a tip", () => {
  const balance: BillMoneyBalance = {
    ...bill,
    total: "40.00",
    received: "40.00",
    outstanding: "0.00",
    payments: [
      {
        state: "received",
        applied: "58.00",
        tip: "2.00",
        refunds: [
          { state: "completed", appliedAmount: "20.00", tipAmount: "0.00" },
          { state: "completed", appliedAmount: "0.00", tipAmount: "2.00", forBill: true },
        ],
      },
      { state: "received", applied: "2.00", tip: "0.00", fromTip: true },
    ],
  };
  expect(ui.paidOnBill(balance)).toBe("40.00");
  const root = show(balance);
  expect(root.querySelector("[data-pay-received] dd")?.textContent).toBe("€60.00");
  expect(root.querySelector("[data-pay-refund-total] dd")?.textContent).toBe("−\u2060€20.00");
});

it.each([
  ["12.00", "€8.00"],
  ["20.00", undefined],
])("leaves a pending card refund of %s out of Overpaid", (amount, left) => {
  const root = show({
    ...bill,
    received: "40.00",
    outstanding: "-20.00",
    overpaid: "20.00",
    payments: [
      {
        state: "received",
        applied: "40.00",
        tip: "0.00",
        refunds: [{ state: "pending", appliedAmount: amount, tipAmount: "0.00" }],
      },
    ],
  });
  expect(root.querySelector("[data-pay-overpaid] dd")?.textContent).toBe(left);
  expect(root.querySelector("[data-pay-refund-total]")).toBeNull();
});

it("still deducts a separately shown refund and lists the other pending and completed amounts", () => {
  const waiting = { state: "pending", appliedAmount: "3.00", tipAmount: "0.50" };
  const balance = {
    ...bill,
    received: "40.00",
    tips: "2.00",
    overpaid: "20.00",
    outstanding: "-20.00",
    payments: [
      {
        ...payment,
        applied: "42.00",
        refunds: [
          waiting,
          { ...waiting, appliedAmount: "4.00" },
          { state: "completed", appliedAmount: "2.00", tipAmount: "0.00" },
        ],
      },
    ],
  };
  const root = document.createElement("section");
  render(ui.billPayBalance(balance, "en-GB", undefined, [waiting]), root);
  expect(root.querySelector("[data-pay-refunding] dd")?.textContent).toBe("−\u2060€4.50");
  expect(root.querySelector("[data-pay-refund-total] dd")?.textContent).toBe("−\u2060€2.00");
  expect(root.querySelector("[data-pay-overpaid] dd")?.textContent).toBe("€13.00");
});

it.each([false, true])(
  "keeps a tip refund in progress separate from the meal excess (cancelled %s)",
  (cancelled) => {
    const root = show({
      ...bill,
      total: "5.00",
      received: "10.00",
      tips: "2.00",
      overpaid: "5.00",
      outstanding: "-5.00",
      cancelled,
      payments: [
        { ...payment, refunds: [{ state: "pending", appliedAmount: "0.00", tipAmount: "2.00" }] },
      ],
    });
    expect(root.querySelector("[data-pay-refunding] dd")?.textContent).toContain("€2.00");
    expect(root.querySelector("[data-pay-overpaid] dd")?.textContent).toBe(
      cancelled ? "€10.00" : "€5.00",
    );
  },
);
