import { paidOnBill } from "./balance.js";
import { historyAttribution } from "./history.js";
import { billMoneyWords, fill } from "../i18n/bill-money-strings.js";
import { afterEach, expect, it } from "vitest";
import { adoptStyles, html, render } from "lit";
import * as ui from "../index.js";
import { cleanup, mount } from "../test-helpers.js";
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

afterEach(cleanup);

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

it("orders a refund shown at request time before a tip kept while it waited", () => {
  const list = rows(
    ui.paymentHistory({ payments: [card], keeps }, "en-GB", "UTC", undefined, true, () => ({
      note: "",
      at: start,
    })),
  );
  expect(list.map((row) => row.label)).toEqual([
    "Card ending 1234",
    "Refunded to card 1234",
    "€2.00 kept as tip",
  ]);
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
            refunds: [
              { ...refund, method: "outside_waitron" },
              {
                ...refund,
                method: "outside_waitron",
                appliedAmount: "0.00",
                keptTipAmount: "0.50",
              },
            ],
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
    "Refunded outside Waitron",
    "Tip refunded outside Waitron",
  ]);
  expect(list[2].description).not.toContain("Includes");
  expect(list[2].querySelector("wt-icon")?.getAttribute("name")).toBe("calendar");
});

it("shows a refund's note only when the caller asks for it", () => {
  const balance = { payments: [{ ...card, refunds: [{ ...refund, note: "Transfer 28 Dec" }] }] };
  const drawn = (refundNote?: (refund: { note?: string }) => string) =>
    rows(ui.paymentHistory(balance, "en-GB", "UTC", undefined, true, refundNote))[1]!.description;
  expect(drawn(({ note }) => `Note: ${note}`)).toMatch(/^Note: Transfer 28 Dec\n/);
  expect(drawn()).not.toContain("Transfer");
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

const plainHost = {
  payment: (_p: unknown, _n: number, row: unknown) => html`${row}`,
  refund: (_p: unknown, _r: unknown, row: unknown) => html`${row}`,
};

/** The words of a row's description as drawn, with the state a slot puts among them left out. */
function descriptionText(row: WtMenuRow) {
  const root = document.createElement("div");
  render(row.description, root);
  return root.textContent;
}

it("lists nothing for a bill with no payments", () => {
  expect(ui.paymentHistory({ payments: [] }, "en-GB", "UTC")).toEqual([]);
});

it("says only when and by whom on a row with no tip and no note", () => {
  const list = rows(
    ui.paymentHistory(
      { payments: [{ ...card, tip: "0.00", keptTip: undefined }], keeps },
      "en-GB",
      "UTC",
    ),
  );
  for (const [row, words] of [
    [list[0]!, /^[^\n]*10:00 · by Lee$/],
    [list[1]!, /^[^\n]*11:00 · by Sam$/],
    [list[2]!, /^[^\n]*12:00 · by Pat$/],
  ] as const) {
    expect(descriptionText(row)).toMatch(words);
  }
});

it("puts the screen's note on its own line above when a refund that failed was made", () => {
  const failed = { ...refund, state: "failed", completedAt: null } as const;
  const draw = (refundNote?: () => string) =>
    descriptionText(
      rows(
        ui.paymentHistory({ payments: [{ ...card, refunds: [failed] }] }, "en-GB", "UTC", {
          ...plainHost,
          refundNote,
        }),
      )[1]!,
    );
  expect(draw(() => "Wrong dish")).toMatch(/^Wrong dish\n[^\n]*10:00 · by Pat$/);
  expect(draw(() => "Wrong dish")).toBe(`Wrong dish\n${draw()}`);
});

it.each([
  ["Acme SL", undefined, "Booking payment · Acme SL\n"],
  [undefined, undefined, "Booking payment\n"],
  ["Acme SL", false, ""],
])("says whose booking's payment went back, for %s and naming payers %s", (payer, names, said) => {
  const booking = { ...card, method: "booking_advance", cardLast4: undefined, payer } as const;
  const draw = (payments: (typeof booking | typeof card)[]) =>
    rows(ui.paymentHistory({ payments }, "en-GB", "UTC", undefined, names))
      .filter((row) => row.label.startsWith("Refunded"))
      .map((row) => row.description.replace(/[^\n]*12:00 · by Pat$/, ""));
  expect(draw([card, booking])).toEqual(["", said]);
  expect(draw([booking])).toEqual([""]);
});

it("words a pending online payment apart from a pending card, in the screen's words when it has them", () => {
  const pending = { ...card, state: "pending", refunds: [] } as const;
  const payments = [
    { ...pending, entry: "online" },
    { ...pending, entry: "manual" },
    { ...pending, entry: "online", state: "declined" as const },
  ];
  const states = (onlineStatus?: () => string) =>
    rows(ui.paymentHistory({ payments }, "en-GB", "UTC", { ...plainHost, onlineStatus })).map(
      (row) => row.querySelector("[slot=state]")?.textContent,
    );
  expect(states()).toEqual(["Being paid online", "Waiting for the card provider", "Declined"]);
  expect(states(() => "Paying on their phone")).toEqual([
    "Paying on their phone",
    "Waiting for the card provider",
    "Declined",
  ]);
});

it("says a cash refund's drawer did not open, and says nothing of one that did", () => {
  const paid = (opening: "failed" | "done") => ({
    ...refund,
    method: "cash" as const,
    drawer: { name: "Bar", opening },
  });
  const list = rows(
    ui.paymentHistory(
      { payments: [{ ...card, refunds: [paid("failed"), paid("done")] }] },
      "en-GB",
      "UTC",
    ),
  );
  expect(list.slice(1).map((row) => row.querySelector("[slot=state]")?.textContent)).toEqual([
    "Drawer didn’t open",
    undefined,
  ]);
});

it.each([
  ["en-GB", "Bar drawer"],
  ["es-ES", fill(billMoneyWords("es-ES")["give_back.drawer"], { printer: "Bar" })],
])("names the drawer a cash payment went in, in %s", (locale, name) => {
  const till = {
    ...card,
    method: "cash" as const,
    cardLast4: undefined,
    tip: "0.00",
    keptTip: "0.00",
    receivedAt: later,
    refunds: [],
    drawer: { name: "Bar" },
  };
  const [row, none] = rows(
    ui.paymentHistory({ payments: [till, { ...till, drawer: undefined }] }, locale, "UTC"),
  );
  const attribution = historyAttribution(later, "Lee", locale, "UTC");
  expect(row!.description).toBe(name + "\n" + attribution);
  expect(none!.description).toBe(attribution);
  expect(row!.querySelector("[slot=state]")).toBeNull();
});

it("says a cash payment's drawer did not open above its name, and says nothing of any other", async () => {
  const paid = (opening?: "waiting" | "failed" | "unknown" | "done") => ({
    ...card,
    method: "cash" as const,
    cardLast4: undefined,
    refunds: [],
    drawer: { name: "Bar", opening },
  });
  const el = await mount("<section></section>");
  el.style.setProperty("--wt-color-warning", "rgb(90, 80, 10)");
  const root = el.attachShadow({ mode: "open" });
  adoptStyles(root, [ui.billHistoryStyles]);
  const payments = [paid("failed"), paid("waiting"), paid("unknown"), paid("done"), paid()];
  render(ui.paymentHistory({ payments }, "en-GB", "UTC"), root);
  const list = [...root.querySelectorAll<WtMenuRow>("wt-menu-row")];
  await Promise.all(list.map((row) => row.updateComplete));
  const states = list.map((row) => row.querySelector("[slot=state]"));
  expect(states.map((state) => state?.textContent)).toEqual([
    "Drawer didn’t open",
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
  expect(getComputedStyle(states[0]!).color).toBe("rgb(90, 80, 10)");
  expect(list[0]!.shadowRoot!.textContent).toMatch(/Includes €1.00 tip\s*Bar drawer/);
});

it("colours a refund that failed as an error, and one waiting or with a shut drawer as a warning", async () => {
  const el = await mount("<section></section>");
  el.style.setProperty("--wt-color-danger", "rgb(120, 10, 20)");
  el.style.setProperty("--wt-color-warning", "rgb(90, 80, 10)");
  const root = el.attachShadow({ mode: "open" });
  adoptStyles(root, [ui.billHistoryStyles]);
  const refunds = [
    { ...refund, state: "failed" as const },
    { ...refund, state: "pending" as const },
    { ...refund, drawer: { name: "Bar", opening: "failed" as const } },
  ];
  render(ui.paymentHistory({ payments: [{ ...card, refunds }] }, "en-GB", "UTC"), root);
  await Promise.all([...root.querySelectorAll("wt-menu-row")].map((row) => row.updateComplete));
  expect(
    [...root.querySelectorAll("[data-refund-state]")].map((state) => getComputedStyle(state).color),
  ).toEqual(["rgb(120, 10, 20)", "rgb(90, 80, 10)", "rgb(90, 80, 10)"]);
});

it.each([true, false])("shows a late card refund once, cash replacement %s", (cash) => {
  const failed = { ...refund, state: "failed" as const, completedAt: null };
  const refunds = [{ ...failed, superseded: true }, refund];
  const payments = [
    { ...card, refunds: cash ? [...refunds, { ...refund, method: "cash" as const }] : refunds },
  ];
  const shown = rows(ui.paymentHistory({ payments }, "en-GB"));
  expect(shown.map((r) => r.label)).toEqual([
    "Card ending 1234",
    "Refunded to card 1234",
    ...(cash ? ["Refunded in cash"] : []),
  ]);
  const sums = {
    total: "13.00",
    received: "13.00",
    tips: "3.00",
    outstanding: "0.00",
    reserved: "0.00",
  };
  expect(paidOnBill({ ...sums, payments })).toBe(cash ? "8.00" : "10.50");
});

it("matches each tip use to its payment for Refund and keeps later cash refunds visible", () => {
  const internal = { ...refund, forBill: true as const, appliedAmount: "0.00" };
  const cash = {
    ...card,
    id: "cash-payment",
    method: "cash" as const,
    cardLast4: undefined,
    fromTip: true as const,
    submissionId: "use",
    tip: "0.00",
    keptTip: "0.00",
    applied: "1.00",
    refunds: [{ ...refund, appliedAmount: "0.25", tipAmount: "0.00" }],
  };
  const balance = {
    payments: [
      { ...card, id: "first", refunds: [internal, { ...internal, id: "again" }] },
      { ...card, id: "second", cardLast4: "5678", refunds: [internal] },
      { ...cash, id: "other", submissionId: "again", applied: "0.50", refunds: [] },
      cash,
    ],
    tipsUsed: [
      { id: "use", at: keeps[0].at, by: "Alex", amount: "1.00" },
      { id: "again", at: "2025-01-02T11:30:00Z", by: "Sam", amount: "0.50" },
    ],
  };
  expect(ui.refundLines(balance.payments, "en-GB", "UTC")).toEqual([
    expect.stringContaining("€0.25"),
  ]);
  const list = rows(
    ui.paymentHistory(balance, "en-GB", "UTC", {
      payment: (payment, _, row) => html`<li data-id=${payment.id}>${row}</li>`,
      refund: (_, __, row) => row,
    }),
  );
  expect(list.map((row) => [row.label, row.value])).toEqual([
    ["Card ending 1234", "€13.00"],
    ["Card ending 5678", "€13.00"],
    ["€1.00 of the tip used for the bill", ""],
    ["€0.50 of the tip used for the bill", ""],
    ["Refunded in cash", "−€0.25"],
  ]);
  expect(list[0].description).toContain("Includes €1.00 tip");
  expect(list[2].description).toContain("11:00 · by Alex");
  expect(list[2].closest("li")?.dataset.id).toBe("cash-payment");
  expect(list[3].closest("li")?.dataset.id).toBe("other");
  const refundOnly = rows(
    ui.paymentHistory(balance, "en-GB", "UTC", { refund: (_, __, row) => row }),
  );
  expect(refundOnly.map((row) => row.label)).toEqual(list.map((row) => row.label));
  expect(rows(ui.paymentHistory(balance, "en-GB", "UTC")).map((row) => row.label)).toEqual(
    list.map((row) => row.label),
  );
});
