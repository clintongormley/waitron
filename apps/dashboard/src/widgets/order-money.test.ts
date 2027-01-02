import { billHistoryStyles, EMPTY_REQUIRED } from "@waitron/ui";
import { billMoneyWords } from "@waitron/ui/src/i18n/bill-money-strings.js";
import { adoptStyles, render } from "lit";
import { expect, it, onTestFinished, vi } from "vitest";
import { cardFields, history, orderPayments, refundFields } from "./order-money.js";
import { setLocale } from "../i18n/t.js";
import type { OrderMoney } from "../api/orders-api.js";
import { paidOrder } from "./order-detail-dialog.test-fixture.js";

const first = { method: "card", paymentId: "a", maximum: "8.00", available: true } as const;
const second = { ...first, paymentId: "b", maximum: "1.00" };
const payments = [
  { id: "a", method: "card", cardLast4: "0012", entry: "reader" },
  { id: "b", method: "card", cardLast4: "3456", entry: "manual" },
] as const;
const drawers = [
  { id: "bar", name: "Bar" },
  { id: "side", name: "Side" },
];

it("shows a single covering card as text when only a card is offered", () => {
  setLocale("en");
  const root = document.createElement("div");
  const form = cardFields([first], payments, "5.00", null, false, () => {});
  render(form.body, root);
  expect(root.querySelector("p[data-way]")?.textContent).toBe("Card ending 0012");
  expect(root.querySelector("wt-choice-tile")).toBeNull();
  expect(root.querySelector("wt-price-input")?.value).toBe("5.00");
  expect(
    root
      .querySelector("wt-price-input")!
      .compareDocumentPosition(root.querySelector("[data-way]")!) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(form.remainder).toBe("");
});

it("limits each part to its own card and shows what remains after a partial refund", () => {
  setLocale("en");
  const root = document.createElement("div");
  let draft: { paymentId: string; amount: string } | null = null;
  const draw = () => {
    const form = cardFields(
      [first, second],
      payments,
      "9.00",
      draft,
      false,
      (value) => {
        draft = value;
      },
      true,
    );
    render(form.body, root);
    return form;
  };
  expect(draw().remainder).toBe("€1.00 left to refund.");
  const tiles = root.querySelectorAll("wt-choice-tile");
  expect(tiles).toHaveLength(2);
  expect(tiles[0]).toMatchObject({ selected: true, hint: "up to €8.00" });
  expect(tiles[1]?.textContent?.trim()).toBe("");
  tiles[1]!.click();
  expect(draw()).toMatchObject({ manual: true, remainder: "€8.00 left to refund." });
  expect(root.querySelector("wt-price-input")?.value).toBe("9.00");
  const error = () => root.querySelector("wt-price-input")!.error;
  for (const amount of ["0.", "0.001", "0", ""]) {
    draft = { paymentId: "b", amount };
    expect(draw().valid).toBe(false);
    expect(error()).toBe(amount ? "The amount must be over 0 and up to €9.00." : EMPTY_REQUIRED);
  }
  draft = { paymentId: "b", amount: "1.01" };
  expect(draw()).toMatchObject({ valid: true, appliedAmount: "1.00" });
  draft = { paymentId: "b", amount: "9.01" };
  expect(draw().valid).toBe(false);
  expect(error()).toBe("The amount must be over 0 and up to €9.00.");
  draft = { paymentId: "b", amount: "0,25" };
  expect(draw()).toMatchObject({
    valid: true,
    appliedAmount: "0.25",
    remainder: "€8.75 left to refund.",
  });
  expect(tiles[0]?.hint).toBe("up to €0.25");
});

it("uses the Galician balance wording in both sales labels", async () => {
  const { galicianSales: gl } = await import("../i18n/strings/sales-gl.js");
  const balance = billMoneyWords("gl-ES")["bill_pay.overpaid"];
  expect(gl["sales.overpaid"]).toBe(balance);
  expect(gl["sales.overpaid_title"]).toBe(balance);
});

it.each([
  { name: "reader", cards: [first], amount: "8.00" },
  { name: "separate terminal", cards: [second], amount: "1.00" },
  { name: "two cards", cards: [first, second], amount: "9.00" },
])("starts on Cash for $name and offers the full amount", ({ cards, amount }) => {
  setLocale("en");
  const root = document.createElement("div");
  const cash = {
    method: "cash" as const,
    maximum: amount,
    available: true,
    ...(cards.length === 1
      ? { paymentId: cards[0]!.paymentId }
      : { shares: cards.map(({ paymentId, maximum }) => ({ paymentId, amount: maximum })) }),
  };
  const form = cardFields(
    [cash, ...cards],
    payments,
    amount,
    null,
    false,
    () => {},
    false,
    drawers,
  );
  render(form.body, root);
  expect(root.querySelector('wt-combobox[name="drawer"]')).not.toBeNull();
  expect(root.querySelector("wt-choice-tile")).toMatchObject({ selected: true });
  expect(form).toMatchObject({ appliedAmount: amount, manual: false, remainder: "" });
});

it.each([
  ["the only drawer", drawers.slice(0, 1), "bar"],
  ["no drawer when there are two and none was used here", drawers, ""],
])("starts on %s", (_, some, drawer) => {
  const cash = { method: "cash", paymentId: "a", maximum: "5.00", available: true } as const;
  expect(cardFields([cash], payments, "5.00", null, false, () => {}, false, some)).toMatchObject({
    value: { drawer },
    missingDrawer: !drawer,
  });
});

it.each([
  ["a", "3.00", ""],
  ["b", "3.00", "€2.00 left to refund."],
])(
  "counts what is left of a kept tip from the amount typed (card %s)",
  (paymentId, amount, left) => {
    setLocale("en");
    const draft = { paymentId, amount };
    const form = cardFields(
      [first, second],
      payments,
      "9.00",
      draft,
      false,
      () => {},
      false,
      [],
      true,
    );
    expect(form.remainder).toBe(left);
  },
);

it("names the guests' money when the bill holds a booking's payment", () => {
  setLocale("en");
  const root = document.createElement("div");
  const offers = (["cash", "card", "outside_waitron"] as const).map((method) => ({
    ...first,
    method,
  }));
  const booking = { id: "c", method: "booking_advance", entry: null, payer: "Acme SL" } as const;
  const form = cardFields(offers, [...payments, booking], "5.00", null, false, () => {});
  render(form.body, root);
  expect(
    [...root.querySelectorAll("wt-choice-tile")].map((tile) => tile.textContent?.trim()),
  ).toEqual(["Paid by guests", "Paid by guests", "Paid by guests"]);
});

it.each([
  ["Acme SL", true, /^Booking payment · Acme SL\nBar drawer\n/],
  [undefined, true, /^Booking payment\nBar drawer\n/],
  ["Acme SL", false, /^Bar drawer\n/],
])(
  "says first whose booking's payment went back: %s, a guest paid too: %s",
  (payer, both, words) => {
    setLocale("en");
    const at = "2026-12-28T20:01:00Z";
    const { balance } = paidOrder();
    const drawer = { name: "Bar", opening: "done" };
    const refund = { state: "completed", method: "cash", appliedAmount: "3.00", tipAmount: "0.00" };
    const refunds = [{ ...refund, id: "r", drawer, createdAt: at, completedAt: at }];
    const guest = { ...balance.payments[0]!, method: "cash", refunds };
    const booking = { ...guest, id: "q", method: "booking_advance", payer };
    const root = document.createElement("div");
    render(
      history({
        ...balance,
        payments: both ? [guest, booking] : [booking],
      } as unknown as OrderMoney),
      root,
    );
    const rows = [...root.querySelectorAll("wt-menu-row")]
      .filter((row) => row.label === "Refunded in cash")
      .map((row) => row.description);
    expect(rows.pop()).toMatch(words);
    expect(rows).toEqual(both ? [expect.stringMatching(/^Bar drawer\n/)] : []);
  },
);

it("names a refund of the guest's own tip and still gives its reason", () => {
  setLocale("en");
  const { balance } = paidOrder();
  const at = "2027-01-01T20:01:00Z";
  const refund = {
    id: "r",
    state: "completed",
    reason: "Entry error",
    appliedAmount: "0.00",
    tipAmount: "27.00",
    createdAt: at,
    completedAt: at,
  };
  const payment = { ...balance.payments[0]!, method: "card", tip: "30.00", refunds: [refund] };
  const root = document.createElement("div");
  render(history({ ...balance, payments: [payment] } as unknown as OrderMoney), root);
  const row = [...root.querySelectorAll("wt-menu-row")].at(-1)!;
  expect([row.label, row.value]).toEqual(["Tip refunded to the card", "−€27.00"]);
  expect(row.description).toContain("Reason: Entry error");
});

it("shows the recorded refund once in Orders even when two ways can return the payment", () => {
  setLocale("en");
  const { balance } = paidOrder();
  const paid = balance.payments[0]!;
  const form = refundFields(
    {
      ...balance,
      timeZone: "Europe/Madrid",
      payments: [
        {
          ...paid,
          applied: "35.00",
          held: "5.00",
          tip: "2.00",
          method: "card",
          entry: "reader",
          state: "received",
          refunds: [
            {
              id: "returned",
              state: "completed",
              appliedAmount: "10.00",
              tipAmount: "0.00",
              createdAt: paid.createdAt,
              completedAt: "2025-01-02T20:14:00Z",
            },
          ],
        },
      ],
      refundDestinations: {
        overpaid: [
          { ...first, paymentId: paid.id },
          { ...first, method: "cash", paymentId: paid.id },
        ],
      },
    },
    null,
    false,
    () => {},
    false,
  );
  const root = document.createElement("section");
  render(form.body, root);
  expect(
    root.querySelector("[data-refund-payment]")?.textContent?.replace(/\s+/g, " ").trim(),
  ).toBe("Total €30.00 Paid €40.00 Tip €2.00");
  expect([...root.querySelectorAll("[data-refunded]")].map((line) => line.textContent)).toEqual([
    expect.stringMatching(/€10.00 refunded.*21:14/),
  ]);
});

it("shows a refund's note in both of Orders' lists", () => {
  setLocale("en");
  const { detail, balance } = paidOrder("reader");
  const [payment] = balance.payments;
  const amounts = { appliedAmount: "5.00", applied: "5.00", tipAmount: "0.00", tip: "0.00" };
  const refund = { ...payment, ...amounts, reason: "Broken", note: "TX1", state: "completed" };
  Object.assign(payment!, { refunds: [refund] });
  const root = document.createElement("div");
  render(history(balance as never), root);
  const row = [...root.querySelectorAll("wt-menu-row")].at(-1);
  expect(row?.description).toMatch(/^Reason: Broken\nNote: TX1\n/);
  render(orderPayments({ ...detail, payments: [payment] } as never, String), root);
  expect(root.querySelector("li > div")!.textContent!.trim()).toMatch(/·\s+Broken · Note: TX1$/);
});

it.each([
  [
    "pending",
    {
      lastLookupAt: "2026-10-01T10:00:30Z",
      lastLookupAnswer: "none",
      boxTime: "2026-10-01T10:00:59Z",
    },
    "Waiting for SumUp",
    "",
  ],
  [
    "pending",
    {
      lastLookupAt: "2026-10-01T10:01:00Z",
      lastLookupAnswer: "none",
      boxTime: "2026-10-01T10:01:00Z",
    },
    "Waiting for SumUp",
    "SumUp still does not show the refund.\nLast checked\u00a012:01.",
  ],
  ["completed", {}, "", "Confirmed by SumUp"],
  ["failed", {}, "Not refunded, confirmed by SumUp", ""],
  [
    "failed",
    { countedBy: "Jo", countedAt: "2026-09-30T19:18:00Z" },
    "Counted as not refunded by Jo",
    "It may still go through.",
  ],
  [
    "failed",
    { recordedBy: "Lee", recordedAt: "2026-09-30T19:30:00Z" },
    "Not refunded, recorded by Lee",
    "",
  ],
  ["completed", { recordedBy: "Lee", recordedAt: "2026-09-30T19:30:00Z" }, "", "Recorded by Lee"],
] as const)(
  "distinguishes the SumUp refund outcome in Orders (%s, %j)",
  async (state, decision, message, note) => {
    setLocale("en");
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => void vi.useRealTimers());
    vi.setSystemTime(new Date("2026-10-01T10:00:00Z"));
    const { balance } = paidOrder("reader");
    const refund = {
      id: "refund",
      appliedAmount: "5.00",
      tipAmount: "0.00",
      state,
      ...decision,
      createdAt: "2026-09-30T19:14:00Z",
      completedAt: null,
      provider: "sumup",
      sentAt: new Date().toISOString(),
      reason: "Broken",
      note: "TX1",
    };
    const root = document.createElement("div");
    render(
      history({
        ...balance,
        timeZone: "Europe/Madrid",
        payments: [{ ...balance.payments[0]!, refunds: [refund] }],
      } as OrderMoney),
      root,
    );
    const row = [...root.querySelectorAll("wt-menu-row")].at(-1)!;
    document.body.append(root);
    await row.updateComplete;
    const description = row.shadowRoot!.textContent!;
    if (state === "pending") {
      const host = document.createElement("div");
      document.body.append(host);
      const shadow = host.attachShadow({ mode: "open" });
      adoptStyles(shadow, [billHistoryStyles]);
      root.className = "payments";
      shadow.append(root);
      expect
        .soft(getComputedStyle(root.querySelector("[data-waiting-refund] dd")!).marginInlineStart)
        .toBe("0px");
      host.remove();
      if (!note) expect(description).not.toContain("Last checked");
    }
    root.remove();
    const line = row.querySelector("[data-refund-state]")?.textContent ?? "";
    if (state === "pending")
      expect(root.querySelector("[data-waiting-refund]")?.textContent ?? "").toMatch(
        /Refund waiting for SumUp\s*−\u2060€5\.00/,
      );
    if (message) expect(line).toContain(message);
    else expect(line).toBe("");
    if (note) expect(description).toContain(note);
    if ("recordedBy" in decision) {
      expect(line + description).toContain("21:30");
      expect(description).not.toContain("Confirmed by SumUp");
    }
    expect(description).toContain("Reason: Broken\nNote: TX1");

    const { detail } = paidOrder("reader");
    const payment = {
      ...balance.payments[0],
      refunds: [{ ...refund, by: "Luis", applied: "5.00", tip: "0.00" }],
    };
    render(
      orderPayments({ ...detail, timeZone: "Europe/Madrid", payments: [payment] } as never, String),
      root,
    );
    const lineText = root.querySelector("li > div")!.textContent!;
    expect.soft(lineText).toContain("Yesterday\u00a021:14 · by Luis");
    if ("countedBy" in decision) {
      expect(lineText).toContain("Yesterday\u00a021:18");
      expect(root.querySelector("li > div > div")?.textContent).toBe("It may still go through.");
      expect(lineText.indexOf("Broken")).toBeLessThan(lineText.indexOf("It may still"));
    }
    if (message) expect(lineText).toContain(message);
    if (note && state !== "pending") expect(lineText).toContain(note);
    if ("recordedBy" in decision) expect(lineText).toContain("21:30");
    expect(lineText).toContain("Broken · Note: TX1");
  },
);

it.each([
  ["en", "outside_waitron", "Outside Waitron"],
  ["es", "outside_waitron", "Fuera de Waitron"],
  ["ca-ES", "outside_waitron", "Fora de Waitron"],
  ["ca-ES-valencia", "outside_waitron", "Fora de Waitron"],
  ["gl-ES", "outside_waitron", billMoneyWords("gl-ES")["tender.outside_waitron"]],
  ["eu-ES", "outside_waitron", "Waitronetik kanpo"],
  ["en", "card", "Card"],
  ["en", "cash", "Cash"],
  ["en", "other", "Other"],
  ["es", "other", "Otro"],
])("names in %s a receipt's payment by %s", (locale, method, words) => {
  onTestFinished(() => setLocale("en"));
  setLocale(locale);
  const root = document.createElement("div");
  const tenders = [{ method, amount: "10.00", tip: "0.00" }];
  render(orderPayments({ ...paidOrder().detail, tenders } as never, String), root);
  expect(root.querySelector("li")!.textContent!.trim()).toMatch(new RegExp(`^${words} \\D*10`));
});
