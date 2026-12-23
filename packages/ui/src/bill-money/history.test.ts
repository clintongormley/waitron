import { expect, it } from "vitest";
import { html, render } from "lit";
import * as ui from "../index.js";
import type { WtMenuRow } from "../components/wt-menu-row.js";

const start = "2025-01-02T10:00:00Z";
const later = "2025-01-02T12:00:00Z";
const refund = {
  id: "return",
  state: "completed",
  createdAt: start,
  completedAt: later,
  appliedAmount: "2.00",
  tipAmount: "0.50",
  by: "Pat",
} as const;
const card = {
  method: "card",
  state: "received",
  applied: "10.00",
  tip: "3.00",
  keptTip: "2.00",
  createdAt: start,
  receivedAt: null,
  by: "Lee",
  cardLast4: "1234",
  refunds: [refund],
} as const;
const keeps = [{ at: "2025-01-02T11:00:00Z", by: "Sam", amount: "2.00" }];

function rows(result: unknown) {
  const root = document.createElement("section");
  render(result, root);
  return [...root.querySelectorAll<WtMenuRow>("wt-menu-row[data-history]")];
}

it("orders the receipt, tip and completed refund by their effective times without till controls", () => {
  const list = rows(
    ui.paymentHistory(
      { payments: [{ ...card, state: "pending", refunds: [] }, card], keeps },
      "en-GB",
      "Europe/Madrid",
    ),
  );
  expect(
    list.map((row) => [row.label, row.value, row.querySelector("wt-icon")?.getAttribute("name")]),
  ).toEqual([
    ["Card ending 1234", "€13.00", "card"],
    ["€2.00 kept as tip", "", "check"],
    ["Refunded to card 1234", "−€2.50", "undo"],
  ]);
  expect(list[0].description).toContain("Includes €1.00 tip\n");
  for (const [i, suffix] of ["11:00 · by Lee", "12:00 · by Sam", "13:00 · by Pat"].entries()) {
    expect(list[i].description.endsWith(suffix)).toBe(true);
    expect(list[i].closest("li")).toBeNull();
    expect(list[i].querySelector("[slot=state]")).toBeNull();
  }
});

it.each([
  ["cash", undefined, "Refunded in cash", "Tip refunded in cash", "Refund of €2.50 in cash"],
  [
    "card",
    undefined,
    "Refunded to the card",
    "Tip refunded to the card",
    "Refund of €2.50 to the card",
  ],
  [
    "card",
    "1234",
    "Refunded to card 1234",
    "Tip refunded to card 1234",
    "Refund of €2.50 to card 1234",
  ],
] as const)(
  "distinguishes returned tips from unresolved refunds to %s %s",
  (method, cardLast4, label, tip, waiting) => {
    const refunds = [
      refund,
      { ...refund, appliedAmount: "0.00", keptTipAmount: "0.50" },
      { ...refund, state: "pending" as const, completedAt: null },
      { ...refund, state: "failed" as const, completedAt: null },
    ];
    const list = rows(
      ui.paymentHistory({ payments: [{ ...card, method, cardLast4, refunds }] }, "en-GB", "UTC"),
    );
    expect(
      list
        .slice(1)
        .map((row) => [row.label, row.value, row.querySelector("[slot=state]")?.textContent]),
    ).toEqual([
      [waiting, "", "Waiting for the card provider"],
      [waiting, "", "Did not go through"],
      [label, "−€2.50", undefined],
      [tip, "−€0.50", undefined],
    ]);
    expect(list.slice(1).map((row) => row.querySelector("wt-icon")?.getAttribute("name"))).toEqual([
      "clock",
      "undo",
      "undo",
      "undo",
    ]);
  },
);

it("uses the actual cash payout and shows a booking payment at receipt time", () => {
  const list = rows(
    ui.paymentHistory(
      {
        payments: [
          { ...card, refunds: [{ ...refund, method: "cash" }] },
          {
            ...card,
            method: "booking_advance",
            cardLast4: undefined,
            receivedAt: later,
            tip: "2.00",
            refunds: [],
          },
        ],
        keeps,
      },
      "en-GB",
      "UTC",
    ),
  );
  expect(list.map((row) => row.label)).toEqual([
    "Card ending 1234",
    "€2.00 kept as tip",
    "Booking payment",
    "Refunded in cash",
  ]);
  expect(list[2].description).not.toContain("Includes");
  expect(list[2].querySelector("wt-icon")?.getAttribute("name")).toBe("calendar");
});

it("lets Pay wrap each original payment and refund while retaining their state", () => {
  const payments = (["pending", "declined", "failed", "received"] as const).map((state, i) => ({
    ...card,
    state,
    refunds: i === 3 ? [refund] : [],
  }));
  const list = rows(
    ui.paymentHistory({ payments, keeps }, "en-GB", "UTC", {
      payment: (p, n, row) => html`<li id=${p.state + n}>${row}</li>`,
      refund: (p, r, row) => html`<li id=${p.state + r.id}>${row}</li>`,
    }),
  );
  expect(list.map((row) => row.closest("li")?.id)).toEqual([
    "pending1",
    "declined2",
    "failed3",
    "received4",
    "",
    "receivedreturn",
  ]);
  expect(
    list
      .slice(0, 3)
      .map((row) => [row.label, row.value, row.querySelector("[slot=state]")?.textContent]),
  ).toEqual(
    ["Waiting for the card provider", "Declined", "Failed"].map((word) => [
      "Card ending 1234 · €13.00",
      "",
      word,
    ]),
  );
});

it("shows a mixed return as a refund even when it includes a kept tip", () => {
  const cash = {
    ...card,
    method: "cash",
    cardLast4: undefined,
    keptTip: undefined,
    by: undefined,
    refunds: [
      { ...refund, keptTipAmount: "0.50" },
      { ...refund, appliedAmount: "0.00", keptTipAmount: "0.20" },
    ],
  } as const;
  const list = rows(ui.paymentHistory({ payments: [cash] }, "en-GB", "America/New_York"));
  expect(list.map((row) => [row.label, row.value])).toEqual([
    ["Cash", "€13.00"],
    ["Refunded in cash", "−€2.50"],
    ["Refunded in cash", "−€0.50"],
  ]);
  expect(list[0].description).toMatch(/^Includes €3\.00 tip\n.*05:00$/);
  expect(list[0].querySelector("wt-icon")?.getAttribute("name")).toBe("cash");
});

it("leaves a pending card’s status to Pay when staff can count it or already have", () => {
  const pending = { ...card, state: "pending", refunds: [] } as const;
  const list = rows(
    ui.paymentHistory(
      {
        payments: [
          { ...pending, canChoose: true },
          { ...pending, readerChoice: "count-paid" },
        ],
      },
      "en-GB",
      "UTC",
      {
        payment: (_p, _n, row) => row,
        refund: (_p, _r, row) => row,
      },
    ),
  );
  expect(list).toHaveLength(2);
  for (const row of list) {
    expect(row.querySelector("wt-icon")?.getAttribute("name")).toBe("clock");
    expect(row.querySelector("[slot=state]")).toBeNull();
    expect(row.description).not.toContain("Includes");
  }
});
