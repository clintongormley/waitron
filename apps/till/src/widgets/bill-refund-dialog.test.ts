import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { slideOf, slidIn } from "@waitron/ui/src/test-helpers.js";
import { deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { formatMoney } from "@waitron/shared";
import {
  blurAll,
  cleanupWidgets,
  measured,
  mountWidget,
  pageAt,
  resetPage,
  segmentedButton,
  segmentedButtons,
  sizeActionsAsTheTill,
  usePhoneFont,
} from "./test-helpers.js";
import { clockTime, currentLocale, setLocale, t } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import { catalanCorrections } from "../i18n/strings/corrections.js";
import { galicianCorrections } from "../i18n/strings/corrections-gl.js";
import { codeMessage } from "../i18n/codes.js";
import "./bill-refund-dialog.js";
import type { TillBillRefundDialog } from "./bill-refund-dialog.js";
import type { AdjustmentReason, BillPaymentView } from "../api/payments-api.js";
import type { RefundAsk } from "../state/bill-payment.js";
import { BAR_PRINTER, devicesWith, noPrinter, roleOf } from "../../test/pay-equipment-fixtures.js";
import type { RefundReceiptOffer } from "./bill-refund-delivery.js";

afterEach(cleanupWidgets);
beforeEach(() => {
  localStorage.clear();
  setLocale("en");
});
afterEach(() => setLocale("en"));

function paymentOf(over: Partial<BillPaymentView> = {}): BillPaymentView {
  return {
    id: "pay-1",
    submissionId: "sub-1",
    kind: "contribution",
    shareOf: null,
    method: "cash",
    entry: null,
    applied: "50.00",
    tip: "0.00",
    tendered: "50.00",
    change: "0.00",
    state: "received",
    createdAt: "2026-09-30T20:00:00.000Z",
    receivedAt: "2026-09-30T20:00:00.000Z",
    refunds: [],
    ...over,
  };
}

const cardWithTip = paymentOf({
  method: "card",
  applied: "40.00",
  tip: "5.00",
  tendered: null,
  change: null,
});

const voidReason = (id: string, name: string, over: Partial<AdjustmentReason> = {}) =>
  ({
    id,
    name,
    kind: "void",
    actions: ["cancel"],
    noteRequired: false,
    maxPercentBp: null,
    maxAmount: null,

    ...over,
  }) as AdjustmentReason;
const reasons = [
  voidReason("twice", "Charged twice"),
  voidReason("much", "Charged too much"),
  voidReason("wrong", "Wrong dish"),
  voidReason("long", "x".repeat(501)),
  voidReason("other", "Other", { noteRequired: true }),
  voidReason("comp", "Birthday", { kind: "comp", actions: ["comp"] }),
];

async function mount(over: Partial<TillBillRefundDialog> = {}) {
  const { el } = await mountWidget<TillBillRefundDialog>("till-bill-refund-dialog", {
    payment: paymentOf(),
    reasons,
    takesCash: (over.payment ?? paymentOf()).method === "cash",
    ...over,
  });
  return el;
}

const root = (el: TillBillRefundDialog) => el.shadowRoot!;
const text = (node: Element | null) => (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const money = (amount: string) => formatMoney(amount, currentLocale());
const field = (el: TillBillRefundDialog, name: string) =>
  root(el).querySelector<
    HTMLElement & {
      label: string;
      error: string;
      required: boolean;
      disabled: boolean;
      value: string;
      updateComplete: Promise<unknown>;
    }
  >(`:is(wt-input, wt-price-input, wt-combobox)[name="${name}"]`);
const actions = (el: TillBillRefundDialog) =>
  root(el).querySelector<HTMLElement & { error: string }>("wt-form-actions")!;
const button = (el: TillBillRefundDialog, selector: string) =>
  root(el).querySelector<HTMLElement & { disabled: boolean }>(selector)!;

async function type(el: TillBillRefundDialog, name: string, value: string): Promise<void> {
  const input = field(el, name)!.shadowRoot!.querySelector("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
}

async function choose(el: TillBillRefundDialog, id: string): Promise<void> {
  field(el, "reason")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: id }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

const PART = "wt-segmented-control[name=part]";
async function pick(el: TillBillRefundDialog, part: "bill" | "tip"): Promise<void> {
  segmentedButton(root(el), PART, part)!.click();
  await el.updateComplete;
}

async function click(el: TillBillRefundDialog, selector: string): Promise<void> {
  button(el, selector).click();
  await el.updateComplete;
}

function capture<T>(el: TillBillRefundDialog, type: string): T[] {
  const seen: T[] = [];
  el.addEventListener(type, (event) => seen.push((event as CustomEvent<T>).detail));
  return seen;
}

it.each(["ca-ES", "ca-ES-valencia"])("shows the refund amount field in %s", async (locale) => {
  setLocale(locale);
  const el = await mount();
  expect(field(el, "amount")?.label).toBe(catalanCorrections["bill_refund.amount"]);
});

it("shows the refund amount field in Galician", async () => {
  setLocale("gl-ES");
  const el = await mount();
  expect(text(button(el, "[data-refund-continue]"))).toBe("Devolve 50,00 €");
  expect(field(el, "amount")?.label).toBe(galicianCorrections["bill_refund.amount"]);
});

it("names a tip payment in the refund summary and picker", async () => {
  const payment = paymentOf({ fromTip: true });
  const el = await mount({ payment });
  expect.soft(root(el).querySelector("[data-refund-payment] dd")?.textContent).toBe("Tip");
  el.overpaid = { excess: "1.00", bill: "Bill 1", payments: [payment] };
  await el.updateComplete;
  expect(
    root(el).querySelector<HTMLElementTagNameMap["wt-answer-row"]>("[data-refund-payment-choice]")
      ?.label,
  ).toBe("Tip");
});

it("resets the overpaid refund when changing payments, and only returns the amount entered", async () => {
  const first = paymentOf({
    id: "first",
    method: "card",
    entry: "reader",
    cardLast4: "0817",
    applied: "40.00",
    tip: "3.00",
    receivedAt: new Date(2026, 8, 30, 20, 5).toISOString(),
  });
  const same = paymentOf({ id: "same", method: "card", entry: "manual", applied: "20.00" });
  const smaller = paymentOf({ id: "smaller", applied: "8.00" });
  const el = await mount({
    payment: first,
    suggested: "10.00",
    takesCash: true,
    overpaid: {
      excess: "10.00",
      bill: "Bill 1",
      payments: [first, same, smaller],
    },
  });
  const requests = capture(el, "bill-refund-continue");
  const pickPayment = (payment: BillPaymentView) => {
    el.payment = payment;
    el.suggested = payment === smaller ? "8.00" : "10.00";
  };
  el.addEventListener("bill-refund-payment", (event) =>
    pickPayment((event as CustomEvent<BillPaymentView>).detail),
  );

  const row = (id: string) =>
    root(el).querySelector<HTMLElementTagNameMap["wt-answer-row"]>(
      `[data-refund-payment-choice="${id}"]`,
    )!;
  expect(row("first").label).toBe("Card ending 0817");
  expect(row("first").description).toBe(`Paid ${money("43.00")} · 20:05`);
  expect(row("first").current).toBe(true);
  expect(row("same").label).toBe("Card");
  expect(row("smaller").label).toBe("Cash");
  expect(
    root(el).querySelector('[data-way="cash"]')!.getBoundingClientRect().width,
  ).toBeGreaterThanOrEqual(20);
  expect(root(el).textContent).not.toContain("Needs a PIN with Give cash refunds permission.");
  expect(button(el, "[data-refund-close]").slot).toBe("cancel");
  expect(field(el, "amount")).not.toBeNull();
  expect(text(root(el).querySelector(".body"))).not.toContain("Reason");
  expect(field(el, "reason")).toBeNull();
  expect(root(el).querySelector("[data-refund-how-much]")).toBeNull();
  await type(el, "amount", "11.00");
  await click(el, '[data-refund-payment-choice="same"]');
  expect(row("same").current).toBe(true);
  expect(row("first").current).toBe(false);
  expect(field(el, "amount")?.value).toBe("10.00");
  await click(el, '[data-refund-payment-choice="smaller"]');
  expect(field(el, "amount")?.value).toBe("8.00");
  await type(el, "amount", "8.01");
  await click(el, "[data-refund-continue]");
  expect(requests).toEqual([]);
  expect(field(el, "amount")?.error).not.toBe("");
  el.refusal = { code: "bill.refund_exceeds_payment", applied: "7.00" };
  await el.updateComplete;
  await type(el, "amount", "7.01");
  await click(el, "[data-refund-continue]");
  expect(requests).toEqual([]);
  await type(el, "amount", "7.00");
  await click(el, "[data-refund-continue]");
  expect(requests).toEqual([
    { appliedAmount: "7.00", tipAmount: "0.00", reason: "Overpaid", overpaid: true },
  ]);
});

it("asks for an ordinary reason without a PIN hint above the excess", async () => {
  const payment = paymentOf();
  const el = await mount({
    payment,
    suggested: "10.00",
    overpaid: { excess: "10.00", bill: "Bill 1", payments: [payment] },
  });
  const requests = capture<RefundAsk>(el, "bill-refund-continue");

  await type(el, "amount", "10.01");
  expect(root(el).querySelector('[slot="heading"]')?.textContent).toBe(t("bill_refund.title"));
  expect(field(el, "reason")).not.toBeNull();
  expect(text(root(el).querySelector(".body"))).not.toContain("Overpaid");
  expect(root(el).querySelector("[data-refund-next]")).toBeNull();
  await click(el, "[data-refund-continue]");
  expect(requests).toEqual([]);
  await choose(el, "much");
  await click(el, "[data-refund-continue]");
  expect(requests).toEqual([
    { appliedAmount: "10.01", tipAmount: "0.00", reason: "Charged too much" },
  ]);
});

it("shows no cash summary when one cash payment can refund the excess", async () => {
  const el = await mount({ suggested: "10.00" });
  expect(root(el).querySelector("[data-refund-continue]")).not.toBeNull();
  expect(root(el).textContent).not.toContain("will be refunded in cash");
  expect(root(el).textContent).not.toContain("The cash drawer opens.");
});

it("requires Cash from before requesting approval and clears a vanished drawer", async () => {
  const drawerApi = {
    refundDrawers: vi
      .fn()
      .mockResolvedValueOnce([
        { id: "bar", name: "Bar" },
        { id: "side", name: "Side" },
      ])
      .mockResolvedValueOnce([{ id: "side", name: "Side" }])
      .mockResolvedValue([]),
  };
  const el = await mount({ takesCash: true, drawerApi });
  const asks = capture<RefundAsk>(el, "bill-refund-continue");
  await choose(el, "twice");
  await click(el, "[data-refund-continue]");
  expect(asks).toEqual([]);
  const drawer = () => field(el, "drawer")!;
  expect(drawer()).toMatchObject({ invalid: true, error: "" });
  await vi.waitFor(() => expect(root(el).activeElement).toBe(drawer()));
  expect(button(el, "[data-refund-continue]").disabled).toBe(true);
  drawer().dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
  await el.updateComplete;
  await click(el, "[data-refund-continue]");
  expect(asks).toEqual([
    { appliedAmount: "50.00", tipAmount: "0.00", reason: "Charged twice", drawer: "bar" },
  ]);
  el.refusal = { code: "drawer.assignment_changed" };
  await vi.waitFor(() =>
    expect(
      root(el)
        .querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=drawer]")
        ?.options.map((o) => o.value),
    ).toEqual(["side"]),
  );
  expect(drawer().value).toBe("");
  expect(drawer().error).toBeTruthy();
  await vi.waitFor(() => expect(root(el).activeElement).toBe(drawer()));
  el.refusal = { code: "drawer.assignment_changed" };
  await vi.waitFor(() => expect(actions(el).error).toBe("That drawer is unavailable."));
  expect(field(el, "drawer")).toBeNull();
  expect(asks).toHaveLength(1);
  await click(el, "[data-refund-continue]");
  expect(asks[1]).toEqual({ ...asks[0], drawer: "none" });
  drawerApi.refundDrawers.mockResolvedValue(null);
  el.refusal = { code: "drawer.assignment_changed" };
  await vi.waitFor(() => expect(actions(el).error).toBe("That drawer is unavailable."));
  el.refusal = { code: "network" };
  await vi.waitFor(() => expect(actions(el).error).toBe(t("bill_refund.unconfirmed")));
});

it("keeps card refunds available if the drawer list fails and retries on Cash", async () => {
  const drawerApi = {
    refundDrawers: vi
      .fn()
      .mockRejectedValueOnce(new Error())
      .mockRejectedValueOnce(new Error())
      .mockResolvedValue([{ id: "bar", name: "Bar" }]),
  };
  const el = await mount({ payment: cardWithTip, takesCash: true, drawerApi });
  const asks = capture<RefundAsk>(el, "bill-refund-continue");
  await pick(el, "bill");
  await choose(el, "twice");
  await click(el, "[data-refund-continue]");
  expect(asks).toEqual([]);
  expect(actions(el).error).toBe("Request unsuccessful, please try again.");
  await click(el, '[data-way="pay-1"]');
  await click(el, "[data-refund-continue]");
  expect(asks).toHaveLength(1);
  await click(el, '[data-way="cash"]');
  await click(el, "[data-refund-continue]");
  await vi.waitFor(() => expect(field(el, "drawer")?.label).toBe("Cash from"));
  expect(asks).toHaveLength(1);
});

it("leaves an assigned drawer implicit", async () => {
  const el = await mount({ takesCash: true, drawerApi: { refundDrawers: async () => null } });
  const asks = capture<RefundAsk>(el, "bill-refund-continue");
  await choose(el, "twice");
  expect(field(el, "drawer")).toBeNull();
  await click(el, "[data-refund-continue]");
  expect(asks).toEqual([{ appliedAmount: "50.00", tipAmount: "0.00", reason: "Charged twice" }]);
});

it("shows a pending drawer read on the Cash button", async () => {
  const el = await mount({
    takesCash: true,
    drawerApi: { refundDrawers: () => new Promise(() => {}) },
  });
  await choose(el, "twice");
  expect(root(el).querySelector("wt-button[data-refund-continue]")?.hasAttribute("loading")).toBe(
    true,
  );
});

it("keeps the Cash description blank after switching to card without a drawer", async () => {
  const el = await mount({
    payment: cardWithTip,
    takesCash: true,
    drawerApi: { refundDrawers: async () => [] },
  });
  await click(el, '[data-way="pay-1"]');
  expect(text(root(el).querySelector('[data-way="cash"]'))).not.toContain("From the drawer");
});

it("clears the float refusal on choosing a drawer", async () => {
  const el = await mount({
    takesCash: true,
    drawerApi: { refundDrawers: async () => [{ id: "bar", name: "Bar" }] },
  });
  await choose(el, "twice");
  el.refusal = { code: "waiter_float.refund_at_till" };
  await el.updateComplete;
  expect(actions(el).error).toBeTruthy();
  field(el, "drawer")!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
  await el.updateComplete;
  expect(actions(el).error).toBe("");
});

it("asks nothing for cash when no till uses a drawer, and tells the box so", async () => {
  const el = await mount({
    payment: cardWithTip,
    takesCash: true,
    drawerApi: { refundDrawers: async () => [] },
  });
  const asks = capture<RefundAsk>(el, "bill-refund-continue");
  await pick(el, "tip");
  await choose(el, "twice");
  expect(field(el, "drawer")).toBeNull();
  await click(el, "[data-refund-continue]");
  expect(asks[0]).toMatchObject({ tipAmount: "5.00", cashInstead: true, drawer: "none" });
  await click(el, '[data-way="pay-1"]');
  expect(field(el, "drawer")).toBeNull();
  await click(el, "[data-refund-continue]");
  expect(asks[1]).toEqual({ appliedAmount: "0.00", tipAmount: "5.00", reason: "Charged twice" });
});

it("starts a single card payment on Cash without a PIN hint and asks for cash", async () => {
  const el = await mount({
    payment: { ...cardWithTip, entry: "manual", cardLast4: "4242" },
    takesCash: true,
    suggested: "10.00",
  });
  const choices = () => [...root(el).querySelectorAll("wt-choice-tile")];
  expect(choices().map((row) => [row.label, row.selected])).toEqual([
    ["Cash", true],
    ["Card ending 4242", false],
    ["Outside Waitron", false],
  ]);
  expect(root(el).querySelector("[data-how]")?.getAttribute("aria-label")).toBe("Refund method");
  expect(root(el).querySelector('input[name="refundPayout"]')).toBeNull();
  await pick(el, "bill");
  await type(el, "amount", "5.00");
  expect(choices().map((row) => row.hint)).toEqual(Array(3).fill("up to €5.00"));
  expect(text(button(el, "[data-refund-continue]"))).toBe("Refund €5.00");
  expect(root(el).textContent).not.toContain("will be refunded in cash");
  expect(root(el).textContent).not.toContain("The cash drawer opens.");
  expect(root(el).querySelector("[data-refund-next]")).toBeNull();
  await choose(el, "twice");
  const asks = capture<RefundAsk>(el, "bill-refund-continue");
  await click(el, "[data-refund-continue]");
  expect(asks).toEqual([
    { appliedAmount: "5.00", tipAmount: "0.00", reason: "Charged twice", cashInstead: true },
  ]);
});

it.each([
  ["bill", "40.00", "0.00"],
  ["tip", "0.00", "5.00"],
] as const)("returns the whole %s to the chosen card", async (part, appliedAmount, tipAmount) => {
  const el = await mount({ payment: { ...cardWithTip, entry: "reader" }, takesCash: true });
  const asks = capture<RefundAsk>(el, "bill-refund-continue");
  await click(el, '[data-way="pay-1"]');
  await pick(el, part);
  await choose(el, "twice");
  await click(el, "[data-refund-continue]");
  expect(asks).toEqual([{ appliedAmount, tipAmount, reason: "Charged twice" }]);
});

describe("a booking's payment", () => {
  const booking = paymentOf({
    method: "booking_advance",
    applied: "10.00",
    tendered: null,
    change: null,
    left: "10.00",
    refundable: { applied: "10.00", tip: "0.00" },
  });

  it("sends the source of a booking refund without treating it as a card", async () => {
    const el = await mount({
      payment: booking,
      takesCash: true,
      drawerApi: { refundDrawers: async () => [{ id: "bar", name: "Bar" }] },
    });
    const seen = capture<RefundAsk>(el, "bill-refund-continue");
    await choose(el, "wrong");
    await click(el, '[data-way="cash"]');
    expect(field(el, "drawer")).toMatchObject({ label: "Cash from", value: "bar" });
    const combo = root(el).querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "wt-combobox[name=drawer]",
    )!;
    expect(combo.options.map((o) => o.value)).toEqual(["bar"]);
    await click(el, "[data-refund-continue]");
    expect(seen).toMatchObject([{ appliedAmount: "10.00", drawer: "bar" }]);
    expect(seen[0]).not.toHaveProperty("cashInstead");
  });

  it("is named, with Cash as its first way back", async () => {
    const el = await mount({ payment: booking, takesCash: true });
    expect(text(root(el).querySelector("[data-refund-payment] dd"))).toBe("Booking payment");
    const ways = [
      ...root(el).querySelectorAll<HTMLElementTagNameMap["wt-choice-tile"]>("[data-way]"),
    ];
    expect(ways.map(({ label }) => label)).toEqual(["Cash", "Outside Waitron"]);
    const seen = capture<RefundAsk>(el, "bill-refund-continue");
    await choose(el, "wrong");
    await click(el, '[data-way="cash"]');
    await click(el, "[data-refund-continue]");
    expect(seen).toMatchObject([{ appliedAmount: "10.00", tipAmount: "0.00" }]);
    expect(seen[0]).not.toHaveProperty("cashInstead");
  });

  const ticket = {
    invoiceNumber: "A/7",
    kind: "ticket" as const,
    issuedOn: "2026-09-15",
    total: "10.00",
    vatBreakdown: [],
  };
  const cash = paymentOf({ id: "cash", applied: "2.00", tendered: "2.00" });
  const listed = async (payment: BillPaymentView) => {
    const el = await mount({
      payment,
      takesCash: true,
      overpaid: { excess: "8.00", bill: "bill 1", payments: [payment, cash] },
    });
    return [...root(el).querySelectorAll("wt-answer-row")];
  };

  it.each([
    ["en", "15 Sep 2026"],
    ["es", "15 sep 2026"],
    ["ca-ES", "15 de set. 2026"],
    ["ca-ES-valencia", "15 de set. 2026"],
    ["gl-ES", "15 set. 2026"],
  ])("shows the date on its own receipt, and a guest's its time (%s)", async (locale, date) => {
    setLocale(locale);
    const paid = (amount: string) =>
      t("bill_refund.payment_paid").replace("{amount}", money(amount));
    const time = clockTime(Date.parse(cash.receivedAt!));
    expect((await listed({ ...booking, ticket })).map((row) => row.description)).toEqual([
      `${paid("10.00")} · ${date.replaceAll(" ", "\u00a0")}`,
      `${paid("2.00")} · ${time}`,
    ]);
  });

  it("is listed with its own name and icon, and only the amount where its receipt's date is missing", async () => {
    const [row] = await listed(booking);
    expect([row!.label, row!.paymentIcon, row!.description]).toEqual([
      "Booking payment",
      "calendar",
      "Paid €10.00",
    ]);
  });
});

describe("the overpaid refund's main button names only the amount", () => {
  const card = paymentOf({
    id: "card",
    method: "card",
    applied: "30.00",
    tendered: null,
    change: null,
  });
  const continueText = (el: TillBillRefundDialog) =>
    text(root(el).querySelector("[data-refund-continue]"));
  const overpaid = (payment: BillPaymentView) =>
    mount({
      payment,
      takesCash: true,
      suggested: "9.50",
      overpaid: { excess: "9.50", bill: "Bill 1", payments: [payment] },
    });

  it("caps the refund at the chosen destination and shows the unpaid balance", async () => {
    onTestFinished(resetPage);
    await pageAt(390, 640);
    const cash = paymentOf({ id: "cash-1", applied: "30.00" });
    const reader = { ...card, applied: "17.00", cardLast4: "4242" };
    const el = await mount({
      payment: cash,
      takesCash: true,
      suggested: "20.00",
      overpaid: {
        excess: "20.00",
        bill: "Bill 1",
        payments: [cash, reader],
        destinations: [
          { method: "cash", maximum: "20.00", available: true, reason: null },
          { method: "card", paymentId: reader.id, maximum: "17.00", available: true, reason: null },
        ],
      },
    });
    sizeActionsAsTheTill(el);
    const asks = capture<RefundAsk>(el, "bill-refund-continue");
    el.addEventListener("bill-refund-payment", (event) => {
      el.payment = (event as CustomEvent<BillPaymentView>).detail;
    });
    const choices = () => [...root(el).querySelectorAll("wt-choice-tile")];
    expect(choices().map((row) => [row.label, row.selected, row.hint])).toEqual([
      ["Cash", true, "up to €20.00"],
      ["Card ending 4242", false, "up to €17.00"],
    ]);
    expect(root(el).querySelector("[data-refund-payment-choice]")).toBeNull();
    expect(continueText(el)).toBe("Refund €20.00");
    await click(el, '[data-way="card"]');
    expect(el.payment.id).toBe(reader.id);
    expect(continueText(el)).toBe("Refund €17.00");
    expect(text(root(el).querySelector("[data-left]"))).toBe("€3.00 left to refund.");
    await expect
      .poll(() => root(el).querySelector("[data-refund-continue]")!.getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(window.innerHeight);
    await measured();
    const remainder = root(el).querySelector("[data-left]")!.getBoundingClientRect();
    const button = root(el).querySelector("[data-refund-continue]")!.getBoundingClientRect();
    const rows = root(el).querySelector("wt-step-sheet")!.shadowRoot!.querySelector("[part=rows]")!;
    expect(root(el).querySelector(".body")!.clientHeight).toBeLessThanOrEqual(rows.clientHeight);
    expect(remainder.bottom).toBeLessThan(button.top);
    await click(el, "[data-refund-continue]");
    expect(asks).toEqual([
      { appliedAmount: "17.00", tipAmount: "0.00", reason: "Overpaid", overpaid: true },
    ]);
    el.refusal = { code: "bill.refund_exceeds_payment", applied: "1.00" };
    await el.updateComplete;
    await click(el, '[data-way="cash"]');
    expect(continueText(el)).toBe("Refund €20.00");
    expect(root(el).querySelector("[data-left]")).toBeNull();
    await type(el, "amount", "5.00");
    expect(choices().map((row) => row.hint)).toEqual(["up to €5.00", "up to €5.00"]);
    await click(el, '[data-way="card"]');
    expect(continueText(el)).toBe("Refund €5.00");
  });

  it.each(["cash", "card"])(
    "sends the displayed amount by %s on a card-only bill",
    async (method) => {
      const el = await overpaid(card);
      const asks = capture<RefundAsk>(el, "bill-refund-continue");
      const choices = () => [...root(el).querySelectorAll("wt-choice-tile")];
      expect(choices().map((row) => [row.label, row.selected])).toEqual([
        ["Cash", true],
        ["Card", false],
        ["Outside Waitron", false],
      ]);
      expect(root(el).querySelector('input[name="refundPayout"]')).toBeNull();
      expect(continueText(el)).toBe("Refund €9.50");
      if (method === "card") await click(el, '[data-way="card"]');
      expect(continueText(el)).toBe("Refund €9.50");
      await type(el, "amount", "5.00");
      expect(choices().map((row) => row.hint)).toEqual(Array(3).fill("up to €5.00"));
      expect(continueText(el)).toBe("Refund €5.00");
      await click(el, "[data-refund-continue]");
      expect(asks).toEqual([
        {
          appliedAmount: "5.00",
          tipAmount: "0.00",
          reason: "Overpaid",
          overpaid: true,
          ...(method === "cash" && { cashInstead: true }),
        },
      ]);
    },
  );

  const booking = paymentOf({
    id: "booking",
    method: "booking_advance",
    applied: "20.00",
    refundable: { applied: "20.00", tip: "0.00" },
  });
  const ways = (el: TillBillRefundDialog) =>
    [...root(el).querySelectorAll<HTMLElement & { label?: string }>("[data-way]")].map(
      (way) => way.label ?? text(way),
    );

  it.each([true, false])(
    "offers a booking's money outside Waitron, on a device that takes cash: %s",
    async (takesCash) => {
      const offer = { available: true, reason: null };
      const shares = [
        { paymentId: "booking", amount: "15.00" },
        { paymentId: "second", amount: "5.00" },
      ];
      const el = await mount({
        payment: booking,
        takesCash,
        suggested: "35.00",
        overpaid: {
          excess: "35.00",
          bill: "Bill 1",
          payments: [booking],
          destinations: [
            { ...offer, method: "cash", maximum: "35.00" },
            { ...offer, method: "outside_waitron", maximum: "20.00", shares },
          ],
        },
      });
      const asks = capture<RefundAsk>(el, "bill-refund-continue");
      expect(ways(el)).toEqual([...(takesCash ? ["Cash"] : []), "Outside Waitron"]);
      expect(root(el).querySelector('[data-way] [slot="detail"]')).toBeNull();
      if (takesCash) {
        expect(continueText(el)).toBe("Record €20.00 refunded");
        await click(el, '[data-way="cash"]');
        expect(continueText(el)).toBe("Refund €35.00");
        await click(el, '[data-way="outside_waitron"]');
      } else expect(root(el).querySelector("wt-choice-tile")).toBeNull();
      expect(actions(el).error).toBe("");
      expect(continueText(el)).toBe("Record €20.00 refunded");
      expect(text(root(el).querySelector("[data-left]"))).toBe("€15.00 left to refund.");
      await click(el, "[data-refund-continue]");
      expect(asks).toEqual([
        {
          appliedAmount: "20.00",
          tipAmount: "0.00",
          reason: "Overpaid",
          overpaid: true,
          outside: true,
          split: true,
        },
      ]);
    },
  );

  it("opens on Cash when Cash gives back a guest's money before the booking's", async () => {
    const offer = { available: true, reason: null, maximum: "22.00" };
    const guest = paymentOf({ id: "guest", applied: "2.00", tendered: "2.00" });
    const shares = [
      { paymentId: "guest", amount: "2.00" },
      { paymentId: "booking", amount: "20.00" },
    ];
    const el = await mount({
      payment: booking,
      takesCash: true,
      suggested: "22.00",
      overpaid: {
        excess: "22.00",
        bill: "Bill 1",
        payments: [guest, booking],
        destinations: [
          { ...offer, method: "cash", shares },
          { ...offer, method: "outside_waitron", maximum: "20.00", paymentId: "booking" },
        ],
      },
    });
    expect(continueText(el)).toBe("Refund €22.00");
  });

  it.each([true, false])(
    "offers both ways beside one booking payment, on a device that takes cash: %s",
    async (takesCash) => {
      const el = await mount({
        payment: booking,
        takesCash,
        suggested: "8.00",
        overpaid: { excess: "8.00", bill: "Bill 1", payments: [booking], excessOnly: true },
        drawerApi: { refundDrawers: async () => [{ id: "bar", name: "Bar" }] },
      });
      const asks = capture<RefundAsk>(el, "bill-refund-continue");
      expect(ways(el)).toEqual([...(takesCash ? ["Cash"] : []), "Outside Waitron"]);
      const cashFrom = () => root(el).querySelector("[name=drawer]");
      expect(cashFrom()).toBeNull();
      if (takesCash) {
        await click(el, '[data-way="cash"]');
        await vi.waitFor(() => expect(cashFrom()).not.toBeNull());
        await click(el, '[data-way="outside_waitron"]');
      }
      expect(cashFrom()).toBeNull();
      expect(continueText(el)).toBe("Record €8.00 refunded");
      await click(el, "[data-refund-continue]");
      expect(asks).toEqual([
        {
          appliedAmount: "8.00",
          tipAmount: "0.00",
          reason: "Overpaid",
          overpaid: true,
          outside: true,
        },
      ]);
    },
  );

  const guest = paymentOf({ id: "guest", applied: "5.00" });
  const acme = { ...booking, payer: "Acme SL", applied: "10.00" };
  const share = (paymentId: string, amount: string) => ({ paymentId, amount });
  const offer = (method: "cash" | "card" | "outside_waitron", ...shares: { amount: string }[]) => ({
    method,
    available: true,
    reason: null,
    maximum: shares.reduce((sum, { amount }) => sum + Number(amount), 0).toFixed(2),
    ...(shares.length > 1 ? { shares } : shares[0]),
  });
  const over = (payments: BillPaymentView[], ...destinations: object[]) =>
    ({ payments, destinations }) as never;
  const twoPeople = over(
    [guest, acme],
    offer("cash", share("guest", "5.00"), share("booking", "3.00")),
    offer("outside_waitron", share("booking", "8.00")),
  );
  const bookingsPart = over(
    [acme],
    offer("cash", share("booking", "8.00")),
    offer("outside_waitron", share("booking", "8.00")),
  );
  const cashAndCard = over(
    [guest, card],
    offer("cash", share("card", "3.00"), share("guest", "5.00")),
    offer("card", share("card", "3.00")),
    offer("outside_waitron", share("card", "3.00"), share("guest", "5.00")),
  );
  it.each<[string, string, Partial<TillBillRefundDialog>, string[]]>([
    ["a guest's cash alone", "", { payment: guest }, ["*Cash 5", "Outside Waitron 5"]],
    [
      "two people's money",
      "",
      { payment: guest, overpaid: twoPeople },
      ["*Cash 8 Guests €5.00 · Acme SL €3.00", "Outside Waitron 8 Paid by Acme SL"],
    ],
    [
      "the guest's part of it",
      "4",
      { payment: guest, overpaid: twoPeople },
      ["*Cash 4 Paid by guests", "Outside Waitron 4 Paid by Acme SL"],
    ],
    [
      "what is a booking's once the guests' extra is a tip",
      "3",
      {
        payment: acme,
        takesCash: true,
        overpaid: { ...(bookingsPart as object), onBill: [guest, acme] } as never,
      },
      ["Cash 3 Paid by Acme SL", "*Outside Waitron 3 Paid by Acme SL"],
    ],
    [
      "a card alone with no drawer",
      "",
      { payment: card, takesCash: true, noDrawer: true },
      ["-Cash 30", "This device has no cash drawer assigned.", "*Card 30", "Outside Waitron 30"],
    ],
    [
      "cash and a card with no drawer",
      "",
      { payment: guest, noDrawer: true, overpaid: cashAndCard },
      ["*Cash 5", "Card 3", "Outside Waitron 8"],
    ],
    [
      "a booking's payment alone with no drawer",
      "",
      { payment: acme, takesCash: true, noDrawer: true },
      ["-Cash 20", "This device has no cash drawer assigned.", "*Outside Waitron 20"],
    ],
    [
      "cash and a booking's payment with no drawer",
      "",
      { payment: guest, noDrawer: true, overpaid: twoPeople },
      ["*Cash 5 Paid by guests", "Outside Waitron 8 Paid by Acme SL"],
    ],
    [
      "a booking's payment with no name",
      "",
      {
        payment: guest,
        overpaid: { ...(twoPeople as object), payments: [guest, booking] } as never,
      },
      ["*Cash 8 Guests €5.00 · Booking payment €3.00", "Outside Waitron 8 Booking payment"],
    ],
  ])("offers for %s %s", async (_, typed, props, expected) => {
    const overpaid = props.overpaid && { ...props.overpaid, excess: "8.00", bill: "Bill 1" };
    const el = await mount({ ...props, overpaid, suggested: overpaid ? "8.00" : null });
    if (typed) await type(el, "amount", typed);
    const drawn = [...root(el).querySelectorAll("[data-way], [data-way-reason]")].map((node) => {
      if (node.localName !== "wt-choice-tile") return text(node);
      const way = node as HTMLElementTagNameMap["wt-choice-tile"];
      const mark = way.disabled ? "-" : way.selected ? "*" : "";
      const most = way.hint.replace(/^up to €|\.00$/g, "");
      return `${mark}${way.label} ${most} ${text(way)}`.trim();
    });
    expect(drawn).toEqual(expected);
  });

  it("draws whose money it is at 14 px, and keeps each way's height when chosen", async () => {
    const overpaid = { ...(twoPeople as object), excess: "8.00", bill: "Bill 1" } as never;
    const el = await mount({ payment: guest, overpaid, suggested: "8.00" });
    const outside = button(el, '[data-way="outside_waitron"]');
    const height = outside.getBoundingClientRect().height;
    const line = getComputedStyle(outside.querySelector("[slot=detail]")!);
    const label = getComputedStyle(outside.shadowRoot!.querySelector("[part=label]")!);
    expect([line.fontSize, line.color]).toEqual(["14px", label.color]);
    await click(el, '[data-way="outside_waitron"]');
    expect(outside.getBoundingClientRect().height).toBe(height);
  });

  it("asks nothing for cash that was never counted", async () => {
    const drawerApi = { refundDrawers: async () => [{ id: "bar", name: "Bar" }] };
    const el = await mount({ payment: { ...guest, uncountedCash: true }, drawerApi });
    const asks = capture<RefundAsk>(el, "bill-refund-continue");
    await choose(el, "twice");
    expect(field(el, "drawer")).toBeNull();
    await click(el, "[data-refund-continue]");
    expect(asks).toMatchObject([{ drawer: "none" }]);
  });

  it("keeps the amount alone for a cash payment", async () => {
    expect(continueText(await overpaid(paymentOf({ applied: "30.00", tendered: "30.00" })))).toBe(
      "Refund €9.50",
    );
  });
});

const paidBy = ["booking_advance", "card"] as const;
it.each(paidBy)("opens again on the way an unanswered refund of a %s went", async (method) => {
  const way = method === "card" ? "pay-1" : "cash";
  const inDoubt = { key: '["","pay-1"]', request: {}, unconfirmed: true } as never;
  const el = await mount({ payment: paymentOf({ method }), takesCash: true, inDoubt });
  const tiles = [...root(el).querySelectorAll("wt-choice-tile")];
  expect(tiles.filter(({ selected }) => selected).map(({ dataset }) => dataset.way)).toEqual([way]);
});

it("keeps the note while another way is chosen, and sends it only with Outside Waitron", async () => {
  const el = await mount({ takesCash: true });
  const sent = capture<RefundAsk>(el, "bill-refund-continue");
  const press = async (way: string) => {
    await click(el, `[data-way="${way}"]`);
    await click(el, "[data-refund-continue]");
    return sent.at(-1);
  };
  await choose(el, "twice");
  expect(await press("outside_waitron")).not.toHaveProperty("outsideNote");
  field(el, "outside-note")!.focus();
  await userEvent.keyboard(" 12 ");
  expect(field(el, "amount")!.value).toBe("50.00");
  expect(await press("cash")).not.toHaveProperty("outsideNote");
  expect(field(el, "outside-note")).toBeNull();
  expect(await press("outside_waitron")).toMatchObject({ outside: true, outsideNote: "12" });
  el.payment = { ...el.payment, id: "another" };
  await el.updateComplete;
  await click(el, '[data-way="outside_waitron"]');
  expect(field(el, "outside-note")!.value).toBe("");
});

describe.each(["en", "es"] as const)("A803 refund wording (%s)", (locale) => {
  it("names the refund and its amount on the rendered controls", async () => {
    setLocale(locale);
    const el = await mount();
    const dialog = root(el).querySelector<HTMLElement & { heading: string }>("wt-dialog")!;
    expect(dialog.heading).toBe(locale === "en" ? "Refund a payment" : es["bill_refund.title"]);
    expect(text(button(el, "[data-refund-continue]"))).toBe(
      (locale === "en" ? "Refund {amount}" : es["bill_refund.continue"])
        .replace("{amount}", money("50.00"))
        .replace(/\s+/g, " "),
    );
    expect(field(el, "amount")!.label).toBe(
      locale === "en" ? "Amount to refund" : es["bill_refund.amount"],
    );
  });

  it("names the separate terminal's completed refund", async () => {
    setLocale(locale);
    const el = await mount({
      payment: paymentOf({ method: "card", entry: "manual" }),
      terminal: true,
    });
    expect(text(button(el, "[data-refund-terminal-done]"))).toBe(
      locale === "en" ? "Refunded on the terminal" : es["bill_refund.terminal_done"],
    );
  });
});

describe("till-bill-refund-dialog: how much and why", () => {
  it("gives back the whole part chosen, with the reason chosen", async () => {
    const el = await mount({ payment: cardWithTip });
    const asked = capture<RefundAsk>(el, "bill-refund-continue");

    await pick(el, "bill");
    expect(field(el, "amount")!.value).toBe("40.00");
    await choose(el, "twice");
    expect(text(button(el, "[data-refund-continue]"))).toBe(
      t("bill_refund.continue").replace("{amount}", money("40.00")),
    );
    await click(el, "[data-refund-continue]");

    expect(asked).toEqual([{ appliedAmount: "40.00", tipAmount: "0.00", reason: "Charged twice" }]);
  });

  it.each([
    ["12,5", "bill", "12.50", "0.00"],
    ["40", "bill", "40.00", "0.00"],
    ["0.01", "tip", "0.00", "0.01"],
    ["4.99", "tip", "0.00", "4.99"],
    ["5", "tip", "0.00", "5.00"],
  ] as const)("gives back %s of the %s alone", async (typed, part, appliedAmount, tipAmount) => {
    const el = await mount({ payment: cardWithTip });
    const asked = capture<RefundAsk>(el, "bill-refund-continue");

    await pick(el, part);
    await type(el, "amount", typed);
    await choose(el, "much");
    await click(el, "[data-refund-continue]");

    expect(asked).toEqual([{ appliedAmount, tipAmount, reason: "Charged too much" }]);
  });

  it.each([
    ["6.00 and a 5.00 tip", "10.00", "5.00", "Paid by Card", undefined],
    ["6.00 and no tip", "10.00", "0.00", "Paid by Card Paid €10.00", undefined],
    ["money set aside at day close", "10.00", "0.00", "Paid by Card Paid €15.00", "5.00"],
  ])("shows the payment with %s", async (_, applied, tip, shown, held) => {
    const refunds = [
      {
        createdAt: "2026-09-30T20:10:00Z",
        state: "completed",
        appliedAmount: "4.00",
        tipAmount: "0.00",
      },
    ];
    const el = await mount({ payment: { ...cardWithTip, applied, tip, held, refunds } as never });
    expect(text(root(el).querySelector("[data-refund-payment]"))).toBe(shown);
    expect(segmentedButtons(root(el), PART).map(text)).toEqual(
      tip === "0.00" ? [] : ["Bill €6.00", "Tip €5.00"],
    );
  });

  it("refunds part of a payment with nothing but its tip left, and no more than the tip", async () => {
    const el = await mount({ payment: { ...cardWithTip, applied: "0.00", tip: "2.00" } });
    const asked = capture<RefundAsk>(el, "bill-refund-continue");
    await choose(el, "much");
    expect(field(el, "amount")!.value).toBe("2.00");
    await type(el, "amount", "2.01");
    await click(el, "[data-refund-continue]");
    expect(field(el, "amount")!.error).toBe(
      t("bill_refund.amount_invalid").replace("{amount}", money("2.00")),
    );
    expect(asked).toEqual([]);
    await type(el, "amount", "1.00");
    await click(el, "[data-refund-continue]");
    expect(asked).toEqual([
      { appliedAmount: "0.00", tipAmount: "1.00", reason: "Charged too much" },
    ]);
  });

  it.each([true, false])(
    "never adds a payment's tip to what a bill is overpaid by (destinations %s)",
    async (listed) => {
      const cash = { method: "cash", maximum: "8.00", available: true, reason: null } as const;
      const payment = paymentOf({ applied: "40.00", tip: "5.00" });
      const el = await mount({
        payment,
        takesCash: true,
        suggested: "8.00",
        overpaid: {
          excess: "8.00",
          bill: "Bill 1",
          payments: [payment],
          ...(listed && { destinations: [cash] }),
        },
      });
      const asked = capture<RefundAsk>(el, "bill-refund-continue");
      expect(field(el, "amount")!.value).toBe("8.00");
      await click(el, "[data-refund-continue]");
      expect(asked).toMatchObject([{ appliedAmount: "8.00", tipAmount: "0.00" }]);
      await type(el, "amount", "45.00");
      await click(el, "[data-refund-continue]");
      expect(field(el, "amount")!.error).toBe(
        t("bill_refund.amount_invalid").replace("{amount}", money(listed ? "8.00" : "40.00")),
      );
      expect(asked).toHaveLength(1);
    },
  );

  it("keeps an amount typed over a refreshed excess until part of this refund goes back", async () => {
    const payment = paymentOf({ applied: "40.00" });
    const cash = { method: "cash", maximum: "10.00", available: true, reason: null } as const;
    const overpaid = { excess: "10.00", bill: "Bill 1", payments: [payment], destinations: [cash] };
    const el = await mount({ payment, takesCash: true, suggested: "10.00", overpaid });
    const asked = capture<RefundAsk>(el, "bill-refund-continue");
    const set = (over: Partial<TillBillRefundDialog>) => {
      Object.assign(el, over);
      return el.updateComplete;
    };
    const left = (excess: string) => ({
      suggested: excess,
      overpaid: { ...overpaid, excess, destinations: [{ ...cash, maximum: excess }] },
    });
    const returned = {
      method: "cash",
      state: "completed",
      terminal: false,
      amount: "2.00",
    } as const;
    await type(el, "amount", "9");
    await set(left("8.00"));
    await click(el, "[data-refund-continue]");
    expect(asked).toEqual([]);
    expect(field(el, "amount")).toMatchObject({
      value: "9",
      error: t("bill_refund.amount_invalid").replace("{amount}", money("8.00")),
    });
    await type(el, "amount", "3");
    await set(left("7.00"));
    await click(el, "[data-refund-continue]");
    expect(asked).toMatchObject([{ appliedAmount: "3.00", overpaid: true }]);

    await set({ busy: true, ...left("1.00") });
    await set({ busy: false, previous: returned });
    expect(field(el, "amount")!.value).toBe("1.00");
    await type(el, "amount", "0.50");
    await set({ busy: true, previous: null });
    await set({ busy: false, previous: { ...returned } });
    expect(field(el, "amount")!.value).toBe("0.50");
  });

  it("leaves what a booking's payment can give back as the box sent it", async () => {
    const refundable = { applied: "10.00", tip: "0.00" };
    const payment = paymentOf({ method: "booking_advance", applied: "40.00", refundable });
    const cash = { method: "cash", maximum: "30.00", available: true, reason: null } as const;
    const overpaid = { excess: "30.00", bill: "Bill 1", payments: [payment], destinations: [cash] };
    await mount({ payment, takesCash: true, suggested: "30.00", overpaid });
    expect(refundable).toEqual({ applied: "10.00", tip: "0.00" });
  });

  it("follows a payment another till refunds from, and keeps an amount typed over it", async () => {
    const el = await mount({ payment: cardWithTip });
    const asked = capture<RefundAsk>(el, "bill-refund-continue");
    await pick(el, "bill");
    await choose(el, "much");
    el.payment = { ...cardWithTip, applied: "30.00" };
    await el.updateComplete;
    expect(field(el, "amount")!.value).toBe("30.00");
    expect.soft(root(el).querySelector("[role=status]")?.textContent).toBe("up to €30.00");
    await click(el, "[data-refund-continue]");
    expect(asked).toMatchObject([{ appliedAmount: "30.00", tipAmount: "0.00" }]);

    await type(el, "amount", "25.00");
    el.payment = { ...cardWithTip, applied: "15.00" };
    el.suggested = "10.00";
    await el.updateComplete;
    expect(field(el, "amount")!.value).toBe("25.00");
    expect(root(el).querySelector("[role=status]")?.textContent).toBe(
      t("bill_refund.amount_invalid").replace("{amount}", money("15.00")),
    );
    await click(el, "[data-refund-continue]");
    expect(field(el, "amount")!.error).toBe(
      t("bill_refund.amount_invalid").replace("{amount}", money("15.00")),
    );
    expect(asked).toHaveLength(1);
  });

  it.each([
    ["40.00", "10.00"],
    ["30.00", ""],
  ])("reduces a suggested excess when %s remains", async (applied, offered) => {
    const el = await mount({ suggested: "20.00" });
    el.payment = paymentOf({ applied });
    await el.updateComplete;
    expect(field(el, "amount")!.value).toBe(offered);
  });

  it("says the new most while a typed amount still fits it, and refunds that amount", async () => {
    const el = await mount({ payment: cardWithTip });
    const asked = capture<RefundAsk>(el, "bill-refund-continue");
    await pick(el, "bill");
    await type(el, "amount", "28.00");
    await choose(el, "much");
    el.payment = { ...cardWithTip, applied: "30.00" };
    await el.updateComplete;
    expect(field(el, "amount")!.error).toBe("");
    expect(root(el).querySelector("[role=status]")?.textContent).toBe(
      t("give_back.method_limit").replace("{amount}", money("30.00")),
    );
    await click(el, "[data-refund-continue]");
    expect(asked).toEqual([
      { appliedAmount: "28.00", tipAmount: "0.00", reason: "Charged too much" },
    ]);
  });

  it("counts only what is left after earlier refunds", async () => {
    const el = await mount({
      payment: paymentOf({
        refunds: [
          {
            id: "r-1",
            paymentId: "pay-1",
            submissionId: "s-1",
            appliedAmount: "20.00",
            tipAmount: "0.00",
            reason: "Mal cobrado",
            state: "completed",
            createdAt: "2026-09-30T20:10:00.000Z",
            completedAt: "2026-09-30T20:10:00.000Z",
          },
        ],
      }),
    });

    expect(
      [...root(el).querySelectorAll("[data-refunded]")].map((line) => line.textContent),
    ).toEqual([expect.stringContaining("€20.00 refunded")]);
    expect(field(el, "amount")!.value).toBe("30.00");
  });

  it("marks the missing reason without a sentence and sends nothing", async () => {
    const el = await mount();
    const asked = capture<RefundAsk>(el, "bill-refund-continue");

    expect(field(el, "reason")!.required).toBe(true);
    await click(el, "[data-refund-continue]");

    expect(asked).toEqual([]);
    expect(field(el, "reason")!.error).toBe(EMPTY_REQUIRED);
    expect(actions(el).error).toBe("");
    expect(button(el, "[data-refund-continue]").disabled).toBe(true);
    await choose(el, "long");
    expect(field(el, "reason")!.error).toBe(t("bill_refund.reason_long"));
    await choose(el, "twice");
    expect(field(el, "reason")!.error).toBe("");
    expect(button(el, "[data-refund-continue]").disabled).toBe(false);
  });

  it("draws Refund quiet until a reason is chosen, and keeps it blue while its refund is sent", async () => {
    const el = await mount();
    const refund = () =>
      root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-refund-continue]")!;
    expect(refund().variant).toBe("secondary");
    expect(refund().disabled).toBe(false);
    await click(el, "[data-refund-continue]");
    expect(field(el, "reason")!.error).not.toBe("");
    expect(refund().variant).toBe("secondary");
    await choose(el, "twice");
    expect(refund().variant).toBe("primary");
    el.busy = true;
    await el.updateComplete;
    expect(refund().variant).toBe("primary");
    expect(refund().loading).toBe(true);
  });

  it("draws Refund quiet while the reasons load", async () => {
    const el = await mount({ reasons: null, reasonsLoading: true });
    const refund = () =>
      root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-refund-continue]")!;
    expect(refund().variant).toBe("secondary");
    expect(refund().disabled).toBe(false);
    el.reasons = reasons;
    el.reasonsLoading = false;
    await el.updateComplete;
    await choose(el, "twice");
    expect(refund().variant).toBe("primary");
    el.reasonsLoading = true;
    await el.updateComplete;
    expect(refund().variant).toBe("secondary");
  });

  it("refuses more than the payment took without its tip, or nothing", async () => {
    const el = await mount({ payment: cardWithTip });
    const asked = capture<RefundAsk>(el, "bill-refund-continue");
    await pick(el, "bill");
    await choose(el, "much");
    const limit = t("bill_refund.amount_invalid").replace("{amount}", money("40.00"));

    for (const [typed, error] of [
      ["", EMPTY_REQUIRED],
      ["0", limit],
      ["40.01", limit],
      ["abc", limit],
    ] as const) {
      await type(el, "amount", typed);
      expect(text(button(el, "[data-refund-continue]"))).toBe(t("bill_pay.refund"));
      await click(el, "[data-refund-continue]");
      expect(field(el, "amount")!.error).toBe(error);
      expect(button(el, "[data-refund-continue]").disabled).toBe(true);
    }
    expect(actions(el).error).toBe("");
    expect(asked).toEqual([]);
    await type(el, "amount", "40");
    expect(field(el, "amount")!.error).toBe("");
  });

  it("continues on Enter in the amount or Other's note", async () => {
    const el = await mount();
    const asked = capture<RefundAsk>(el, "bill-refund-continue");
    const enter = (name: string) =>
      field(el, name)!
        .shadowRoot!.querySelector("input")!
        .dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
        );
    await type(el, "amount", "5");
    await choose(el, "other");
    await type(el, "note", "Charged too much");

    enter("amount");
    await el.updateComplete;
    enter("note");
    await el.updateComplete;

    expect(asked).toHaveLength(2);
    expect(asked[0]).toEqual({
      appliedAmount: "5.00",
      tipAmount: "0.00",
      reason: "Charged too much",
    });
  });

  it("offers the Void reasons in a drop-down that starts empty", async () => {
    const el = await mount();
    const asked = capture<RefundAsk>(el, "bill-refund-continue");
    const combo = root(el).querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "wt-combobox[name=reason]",
    )!;

    expect(combo.required).toBe(true);
    expect(combo.value).toBe("");
    expect(combo.placeholder).toBe(t("adjust.reason_required"));
    expect(combo.options.map((option) => option.value)).toEqual([
      "twice",
      "much",
      "wrong",
      "long",
      "other",
    ]);
    expect(root(el).querySelector("wt-input[name=reason]")).toBeNull();
    await click(el, "[data-refund-continue]");
    expect(asked).toEqual([]);
    expect(field(el, "reason")!.error).toBe(EMPTY_REQUIRED);
    expect(button(el, "[data-refund-continue]").disabled).toBe(true);
  });

  it("sends a chosen reason's name", async () => {
    const el = await mount();
    const asked = capture<RefundAsk>(el, "bill-refund-continue");
    await choose(el, "wrong");
    expect(field(el, "note")).toBeNull();
    await click(el, "[data-refund-continue]");
    expect(asked).toEqual([{ appliedAmount: "50.00", tipAmount: "0.00", reason: "Wrong dish" }]);
  });

  it("asks Other's note and sends the typed words", async () => {
    const el = await mount();
    const asked = capture<RefundAsk>(el, "bill-refund-continue");
    await choose(el, "other");
    expect(field(el, "note")!.required).toBe(true);
    expect((field(el, "note") as HTMLElementTagNameMap["wt-input"]).placeholder).toBe(
      t("adjust.note_placeholder"),
    );
    await click(el, "[data-refund-continue]");
    expect(asked).toEqual([]);
    expect(field(el, "note")!.error).toBe(EMPTY_REQUIRED);
    expect(actions(el).error).toBe("");
    await type(el, "note", "r".repeat(501));
    expect(field(el, "note")!.error).toBe(t("bill_refund.reason_long"));
    await type(el, "note", "  Spilled on the coat ");
    expect(field(el, "note")!.error).toBe("");
    await click(el, "[data-refund-continue]");
    expect(asked).toEqual([
      { appliedAmount: "50.00", tipAmount: "0.00", reason: "Spilled on the coat" },
    ]);
  });

  it("empties the note when another reason is chosen", async () => {
    const el = await mount({
      reasons: [...reasons, voidReason("explain", "Explain", { noteRequired: true })],
    });
    await choose(el, "other");
    await type(el, "note", "Spilled on the coat");
    expect(field(el, "note")!.value).toBe("Spilled on the coat");
    await choose(el, "explain");
    expect(field(el, "note")!.value).toBe("");
  });

  it("offers Retry when the reasons could not be read and asks the app to read them again", async () => {
    const el = await mount({ reasons: null, reasonsLoading: true });
    expect(root(el).querySelector("[data-first-read-failed]")).toBeNull();
    el.reasonsFailure = { failed: "adjust.reasons_error" };
    el.reasonsLoading = false;
    await el.updateComplete;
    const retried = vi.fn(async () => {});
    el.retryReasons = retried;
    await click(el, "[data-reasons-retry] [data-first-read-retry]");
    expect(retried).toHaveBeenCalledOnce();

    el.reasonsLoading = true;
    await el.updateComplete;
    expect(field(el, "reason")!.disabled).toBe(true);
    await click(el, "[data-reasons-retry] [data-first-read-retry]");
    expect(retried).toHaveBeenCalledOnce();

    el.reasons = reasons;
    el.reasonsLoading = false;
    await el.updateComplete;
    expect(root(el).querySelector("[data-reasons-retry] [data-first-read-retry]")).toBeNull();
    expect(field(el, "reason")!.value).toBe("");
  });

  it("a keyboard Try again on the failed reasons read hands focus to the window's heading once they load", async () => {
    const el = await mount({ reasons: null, reasonsFailure: { failed: "adjust.reasons_error" } });
    el.retryReasons = async () => {
      await Promise.resolve();
      Object.assign(el, { reasons, reasonsFailure: undefined });
    };
    root(el).querySelector<HTMLElement>("[data-reasons-retry] [data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(field(el, "reason")).not.toBeNull());
    const heading = root(el).querySelector("wt-dialog")!.shadowRoot!.querySelector("h2");
    await vi.waitFor(() => expect(deepActiveElement()).toBe(heading));
  });

  it("says so when the venue has no Void reasons", async () => {
    const el = await mount({ reasons: [reasons[5]!] });
    expect(text(root(el).querySelector(".body .empty-read-message"))).toContain(
      t("adjust.no_reasons"),
    );
  });

  it("closes when its dialog is dismissed", async () => {
    const el = await mount();
    const closed = capture<unknown>(el, "bill-refund-close");
    root(el).querySelector("wt-dialog")!.dispatchEvent(new CustomEvent("wt-close"));
    expect(closed).toHaveLength(1);
  });

  it("closes on Cancel, and not while a request is out", async () => {
    const el = await mount();
    const closed = capture<unknown>(el, "bill-refund-close");
    await click(el, "[data-refund-close]");
    expect(closed).toHaveLength(1);

    el.busy = true;
    await el.updateComplete;
    expect(button(el, "[data-refund-close]").disabled).toBe(true);
    expect(button(el, "[data-refund-continue]").disabled).toBe(true);
  });
});

describe("till-bill-refund-dialog: the server's refusals", () => {
  it("drops the old terminal notice when the bill refund limit changes", async () => {
    let notice: { name: string; amount: string } | null = { name: "Ana", amount: "5.00" };
    const el = await mount({
      billId: "bill",
      noticeApi: { terminalRefund: async () => ({ notice }) },
    });
    await vi.waitFor(() => expect(root(el).textContent).toContain("Ana"));
    notice = null;
    el.refusal = { code: "bill.refund_exceeds_payment", applied: "7.00" };
    await el.updateComplete;
    expect(root(el).querySelector("[data-terminal-notice]")).toBeNull();
  });

  it("shows a refusal above the action in its own words", async () => {
    const el = await mount();
    el.refusal = { code: "bill.refund_in_progress" };
    await el.updateComplete;

    expect(actions(el).error).toBe(codeMessage("bill.refund_in_progress"));
  });

  it("names the ticket a payment on account is given back on", async () => {
    const el = await mount();
    el.refusal = { code: "bill.refund_of_advance", invoiceNumber: "A/12" };
    await el.updateComplete;

    expect(actions(el).error).toBe(
      codeMessage("bill.refund_of_advance", undefined, { invoiceNumber: "A/12" }),
    );
    expect(actions(el).error).toContain("A/12");
  });

  it("puts a refusal of the amount under the amount, and of the reason under the reason", async () => {
    const el = await mount();
    el.refusal = { code: "bill.refund_exceeds_payment" };
    await el.updateComplete;
    expect(field(el, "amount")!.error).toBe(codeMessage("bill.refund_exceeds_payment"));
    expect(actions(el).error).toBe("");

    el.refusal = { code: "management.request_invalid", field: "reason" };
    await el.updateComplete;
    expect(field(el, "reason")!.error).toBe(codeMessage("management.request_invalid"));
    await choose(el, "twice");
    expect(field(el, "reason")!.error).toBe("");
  });

  it("puts a refusal of the reason under the note while Other is chosen, and drops it when another reason is chosen", async () => {
    const el = await mount({
      reasons: [...reasons, voidReason("explain", "Explain", { noteRequired: true })],
    });
    await choose(el, "other");
    await type(el, "note", "Spilled on the coat");
    el.refusal = { code: "management.request_invalid", field: "reason" };
    await el.updateComplete;
    expect(field(el, "note")!.error).toBe(codeMessage("management.request_invalid"));
    expect(field(el, "reason")!.error).toBe("");

    await choose(el, "explain");
    expect(field(el, "note")!.error).not.toBe(codeMessage("management.request_invalid"));
    expect(actions(el).error).not.toContain(codeMessage("management.request_invalid"));
  });

  it("puts a refused amount under the field it opened on, and a refusal naming another field above the action", async () => {
    const el = await mount();
    el.refusal = { code: "bill.refund_exceeds_payment" };
    await el.updateComplete;
    expect(field(el, "amount")!.error).toBe(codeMessage("bill.refund_exceeds_payment"));
    expect(actions(el).error).toBe("");

    el.refusal = { code: "management.request_invalid", field: "tipAmount" };
    await el.updateComplete;
    expect(field(el, "amount")!.error).toBe(codeMessage("management.request_invalid"));
    expect(actions(el).error).toBe("");

    el.refusal = { code: "management.request_invalid", field: "appliedAmount" };
    await el.updateComplete;
    expect(field(el, "amount")!.error).toBe(codeMessage("management.request_invalid"));

    el.refusal = { code: "management.request_invalid", field: "submissionId" };
    await el.updateComplete;
    expect(field(el, "amount")!.error).toBe("");
    expect(actions(el).error).toBe(codeMessage("management.request_invalid"));

    el.terminal = true;
    el.refusal = { code: "bill.refund_exceeds_payment" };
    await el.updateComplete;
    expect(actions(el).error).toBe(codeMessage("bill.refund_exceeds_payment"));
  });

  it("says a refund that got no answer may have succeeded, and who can approve could not be read", async () => {
    const el = await mount();
    el.refusal = { code: "network" };
    await el.updateComplete;
    expect(actions(el).error).toBe(t("bill_refund.unconfirmed"));

    el.refusal = { code: "approvers" };
    await el.updateComplete;
    expect(actions(el).error).toBe(t("bill_refund.approvers_failed"));
  });
});

describe("till-bill-refund-dialog: a card keyed on a separate terminal", () => {
  it("says before it continues that a keyed card is given back on its terminal next, without a PIN hint for a reader", async () => {
    const keyed = await mount({ payment: { ...cardWithTip, entry: "manual" } });
    expect(text(root(keyed).querySelector("[data-refund-next]"))).toBe(
      t("bill_refund.terminal_next"),
    );
    const read = await mount({ payment: { ...cardWithTip, entry: "reader" } });
    expect(root(read).querySelector("[data-refund-next]")).toBeNull();
  });

  it("says to give it back on the terminal first, then confirms it with the same amounts", async () => {
    const terminalRefund = vi.fn(async () => ({ notice: null }));
    const el = await mount({ payment: cardWithTip, billId: "bill", noticeApi: { terminalRefund } });
    const asked = capture<RefundAsk>(el, "bill-refund-continue");
    await pick(el, "bill");
    await type(el, "amount", "10");
    await choose(el, "much");
    await click(el, "[data-refund-continue]");

    el.terminal = true;
    await el.updateComplete;

    expect(text(root(el).querySelector("[data-refund-terminal]"))).toBe(
      t("bill_refund.terminal").replace("{amount}", money("10.00")),
    );
    expect(root(el).querySelector("[data-refund-terminal]")!.getAttribute("role")).toBeNull();
    expect(field(el, "reason")).toBeNull();
    expect(root(el).querySelector("[data-refund-continue]")).toBeNull();
    await click(el, "[data-refund-terminal-done]");

    expect(asked).toEqual([
      { appliedAmount: "10.00", tipAmount: "0.00", reason: "Charged too much" },
      {
        appliedAmount: "10.00",
        tipAmount: "0.00",
        reason: "Charged too much",
        manualConfirmed: true,
      },
    ]);
    expect(text(button(el, "[data-refund-terminal-done]"))).toBe(t("bill_refund.terminal_done"));
    expect(terminalRefund).toHaveBeenCalledWith("bill", "10.00", false);
    el.remove();
    expect(terminalRefund).toHaveBeenCalledWith("bill", null, false);
  });
});

describe.each(["en", "es"] as const)(
  "till-bill-refund-dialog: money just taken on this bill (%s)",
  (locale) => {
    const keyed = paymentOf({ method: "card", entry: "manual", tendered: null, change: null });
    const words = (key: keyof typeof es) => (locale === "en" ? t(key) : es[key]);

    const holds = { card: false, cash: false };
    it("says no PIN is needed when the person holds the right the refund needs", async () => {
      setLocale(locale);
      const el = await mount({ payment: keyed, needsApproval: holds });
      await type(el, "amount", "15");
      expect(text(root(el).querySelector("[data-refund-next]"))).toBe(
        words("bill_refund.terminal_next_no_pin"),
      );
      el.terminal = true;
      await el.updateComplete;
      expect(text(root(el).querySelector("[data-refund-terminal]"))).toBe(
        words("bill_refund.terminal_no_pin")
          .replace("{amount}", money("15.00"))
          .replace(/\s+/g, " "),
      );

      const cash = await mount({ needsApproval: holds });
      expect(root(cash).querySelector("[data-refund-next]")).toBeNull();
    });

    const lacks = { card: true, cash: true };
    it("says a manager approves when the person lacks it", async () => {
      setLocale(locale);
      const el = await mount({ payment: keyed, needsApproval: lacks });
      expect(text(root(el).querySelector("[data-refund-next]"))).toBe(
        words("bill_refund.terminal_next"),
      );
      el.terminal = true;
      await el.updateComplete;
      expect(text(root(el).querySelector("[data-refund-terminal]"))).toBe(
        words("bill_refund.terminal").replace("{amount}", money("50.00")).replace(/\s+/g, " "),
      );

      const cash = await mount({ needsApproval: lacks });
      expect(root(cash).querySelector("[data-refund-next]")).toBeNull();
    });
  },
);

for (const locale of ["en", "es"]) {
  it(`decimal input amount follows ${locale}`, async () => {
    setLocale(locale);
    const el = await mount();
    const control = field(el, "amount")!;
    await control.updateComplete;
    const native = control.shadowRoot!.querySelector("input")!;
    for (const separator of [".", ","]) {
      await type(el, "amount", `2${separator}80`);
      await control.updateComplete;
      expect(native.value).toBe(locale === "es" ? "2,80" : "2.80");
    }
  });
}

describe("till-bill-refund-dialog: the part amount on the till keypad", () => {
  async function pressPad(el: TillBillRefundDialog, keys: Iterable<string>): Promise<void> {
    for (const key of keys) {
      root(el)
        .querySelector("till-numeric-pad")!
        .shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!
        .click();
      await el.updateComplete;
    }
  }

  it("types the part on the keypad under the field, with the device keyboard shut", async () => {
    const el = await mount({ payment: cardWithTip });
    const asked = capture<RefundAsk>(el, "bill-refund-continue");
    await pick(el, "bill");
    await choose(el, "much");
    await field(el, "amount")!.updateComplete;
    expect(field(el, "amount")!.shadowRoot!.querySelector("input")!.inputMode).toBe("none");
    const pad = root(el).querySelector("till-numeric-pad")!;
    expect(field(el, "amount")!.compareDocumentPosition(pad)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    await pressPad(el, "2.5");
    await click(el, "[data-refund-continue]");
    expect(asked).toEqual([
      { appliedAmount: "2.50", tipAmount: "0.00", reason: "Charged too much" },
    ]);
  });

  it("marks a part over what the payment took on the first press, and refunds nothing", async () => {
    const el = await mount();
    const asked = capture<RefundAsk>(el, "bill-refund-continue");
    await choose(el, "much");
    await pressPad(el, "50.01");
    expect(button(el, "[data-refund-continue]").disabled).toBe(false);
    expect(field(el, "amount")!.error).toBe("");
    button(el, "[data-refund-continue]").click();
    await el.updateComplete;
    await expect.poll(() => root(el).activeElement).toBe(field(el, "amount")!);
    expect(field(el, "amount")!.error).toBe(
      t("bill_refund.amount_invalid").replace("{amount}", money("50.00")),
    );
    expect(button(el, "[data-refund-continue]").disabled).toBe(true);
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(asked).toEqual([]);
  });

  it("opens the part quiet, marks it on pressing after clearing, and refunds nothing", async () => {
    const el = await mount();
    const asked = capture<RefundAsk>(el, "bill-refund-continue");
    await choose(el, "much");
    expect(field(el, "amount")!.error).toBe("");
    await pressPad(el, ["5", "backspace"]);
    expect(field(el, "amount")!.value).toBe("");
    button(el, "[data-refund-continue]").click();
    await el.updateComplete;
    expect(field(el, "amount")!.error).toBe(EMPTY_REQUIRED);
    expect(button(el, "[data-refund-continue]").disabled).toBe(true);
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(asked).toEqual([]);
  });

  it("replaces the overpaid excess it opened on with the first key", async () => {
    const el = await mount({ suggested: "10.00" });
    expect(field(el, "amount")!.value).toBe("10.00");
    await pressPad(el, "5");
    expect(field(el, "amount")!.value).toBe("5");
    await pressPad(el, "0");
    expect(field(el, "amount")!.value).toBe("50");
  });

  it("refunds nothing on a page Enter while the excess it opened on is untouched", async () => {
    const el = await mount({ suggested: "10.00" });
    const asked = capture<RefundAsk>(el, "bill-refund-continue");
    await choose(el, "much");
    expect(button(el, "[data-refund-continue]").disabled).toBe(false);
    await blurAll();
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(asked).toEqual([]);
    await pressPad(el, "4");
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(asked).toEqual([
      { appliedAmount: "4.00", tipAmount: "0.00", reason: "Charged too much" },
    ]);
  });

  it("refunds on the keypad's Enter", async () => {
    const el = await mount();
    const asked = capture<RefundAsk>(el, "bill-refund-continue");
    await choose(el, "much");
    await pressPad(el, "5");
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(asked).toEqual([
      { appliedAmount: "5.00", tipAmount: "0.00", reason: "Charged too much" },
    ]);
  });
});

describe("till-bill-refund-dialog: the part refund window's layout", () => {
  afterEach(resetPage);
  const body = (el: TillBillRefundDialog) =>
    root(el).querySelector<HTMLElement>("wt-dialog > .body")!;
  const follows = (first: Element, second: Element) =>
    (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

  it("puts the reason and the note above the amount, its keypad last, and the buttons in the window's foot", async () => {
    const el = await mount();
    await choose(el, "other");
    const pad = root(el).querySelector("till-numeric-pad")!;
    expect(body(el).querySelector("wt-combobox, wt-price-input, input")).toBe(field(el, "reason"));
    expect(follows(field(el, "reason")!, field(el, "note")!)).toBe(true);
    expect(follows(field(el, "note")!, field(el, "amount")!)).toBe(true);
    expect(follows(field(el, "amount")!, pad)).toBe(true);
    expect(body(el).lastElementChild).toBe(pad);
    expect(actions(el).slot).toBe("footer");
    expect(actions(el).parentElement!.localName).toBe("wt-dialog");
  });

  /** The keypad is fitted a frame after the dialog's contents change size, and redrawn after. */
  async function settled(el: TillBillRefundDialog): Promise<void> {
    for (let step = 0; step < 3; step++) {
      await measured();
      await el.updateComplete;
    }
  }

  it.each([
    { width: 1024, height: 768, panelInset: 604 },
    { width: 390, height: 844, panelInset: 0 },
  ])(
    "keeps the window's content inside it at $width wide, docked at $panelInset",
    async ({ width, height, panelInset }) => {
      await pageAt(width, height);
      const el = await mount({ payment: cardWithTip, panelInset });
      await settled(el);
      const scroller = root(el)
        .querySelector("wt-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("[part=body]")!;
      const room =
        scroller.getBoundingClientRect().right -
        parseFloat(getComputedStyle(scroller).paddingRight);
      expect(body(el).getBoundingClientRect().right).toBeLessThanOrEqual(room + 0.5);
      expect(scroller.scrollWidth).toBeLessThanOrEqual(scroller.clientWidth);
    },
  );

  it("keeps the till's form column width where the window has room for it", async () => {
    await pageAt(1280, 800);
    const el = await mount({ payment: cardWithTip });
    await settled(el);
    const probe = document.createElement("div");
    probe.style.inlineSize = "var(--wt-till-form-column-width)";
    root(el).append(probe);
    const column = probe.getBoundingClientRect().width;
    probe.remove();
    expect(column).toBeGreaterThan(0);
    expect(body(el).getBoundingClientRect().width).toBeCloseTo(column);
  });

  it.each([
    { width: 390, height: 844 },
    { width: 1280, height: 800 },
  ])("opens with the chosen payment visible at $width × $height", async ({ width, height }) => {
    await pageAt(width, height);
    const payment = paymentOf({
      method: "card",
      entry: "reader",
      tendered: null,
      change: null,
      cardLast4: "0817",
    });
    const el = await mount({
      payment,
      takesCash: true,
      suggested: "10.00",
      overpaid: { excess: "10.00", bill: "Bill 1", payments: [payment, paymentOf({ id: "cash" })] },
    });
    await settled(el);
    const scroller = root(el)
      .querySelector("wt-step-sheet")!
      .shadowRoot!.querySelector("[part=rows]")!;
    const chosen = root(el).querySelector("wt-answer-row[current]")!.getBoundingClientRect();
    const visible = scroller.getBoundingClientRect();
    expect(chosen.top).toBeGreaterThanOrEqual(visible.top);
    expect(chosen.bottom).toBeLessThanOrEqual(visible.bottom);
  });

  it("leaves space for the amount error only when it is visible in the overpaid sheet", async () => {
    setLocale("es");
    await pageAt(390, 844);
    const payment = paymentOf({ method: "card", entry: "reader", tendered: null, change: null });
    const el = await mount({
      payment,
      takesCash: true,
      suggested: "10.00",
      overpaid: { excess: "10.00", bill: "Bill 1", payments: [payment] },
    });
    await settled(el);
    const amount = field(el, "amount")!;
    const firstChoice = root(el).querySelector("[data-way]")!;
    const gap = () =>
      firstChoice.getBoundingClientRect().top -
      amount.shadowRoot!.querySelector('[part="field"]')!.getBoundingClientRect().bottom;
    const restingGap = gap();
    expect(restingGap).toBeLessThanOrEqual(24);

    await type(el, "amount", "50.01");
    await click(el, "[data-refund-continue]");
    await settled(el);
    const error = amount.shadowRoot!.querySelector('[part="error"]')!;
    expect(error.textContent).toBe(amount.error);
    expect(error.getBoundingClientRect().height).toBeGreaterThan(0);
    expect(gap()).toBeGreaterThan(restingGap);

    await type(el, "amount", "10.00");
    await settled(el);
    expect(amount.shadowRoot!.querySelector('[part="error"]')).toBeNull();
    expect(gap()).toBeCloseTo(restingGap);
  });

  it.each(["amount", "keypad"] as const)(
    "fits the overpaid keypad when the %s takes focus after a wide resize",
    async (focus) => {
      await pageAt(1024, 1100);
      const payment = paymentOf();
      const payments = [
        payment,
        ...Array.from({ length: 7 }, (_, index) => paymentOf({ id: `other-${index}` })),
      ];
      const el = await mount({
        payment,
        suggested: "10.00",
        overpaid: { excess: "10.00", bill: "Bill 1", payments },
      });
      await settled(el);
      await pageAt(1024, 800);
      await settled(el);
      const pad = root(el).querySelector("till-numeric-pad")!;
      const amount = field(el, "amount")!;
      await amount.updateComplete;
      const target = focus === "amount" ? amount.shadowRoot!.querySelector("input")! : pad;
      target.focus({ preventScroll: true });
      await settled(el);
      const scroller = root(el)
        .querySelector("wt-step-sheet")
        ?.shadowRoot?.querySelector("[part=rows]");
      expect(scroller).toBeDefined();
      expect(scroller!.scrollHeight).toBeGreaterThan(scroller!.clientHeight);
      expect(pad.hasAttribute("compact")).toBe(true);
      expect(pad.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        scroller!.getBoundingClientRect().bottom + 1,
      );
      expect(actions(el).getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
    },
  );

  async function inView(el: TillBillRefundDialog): Promise<void> {
    await settled(el);
    const pad = root(el).querySelector<HTMLElement>("till-numeric-pad")!;
    const scroller = root(el).querySelector("wt-dialog")!.shadowRoot!.querySelector(".body")!;
    const visible = scroller.getBoundingClientRect();
    const heading = scroller.querySelector("h2")!;
    expect(heading.getBoundingClientRect().top).toBeGreaterThanOrEqual(visible.top);
    expect(field(el, "amount")!.getBoundingClientRect().top).toBeGreaterThanOrEqual(visible.top);
    expect(pad.getBoundingClientRect().bottom).toBeLessThanOrEqual(visible.bottom + 0.5);
    expect(actions(el).getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
  }

  it.each([
    { width: 390, height: 844 },
    { width: 1024, height: 768 },
  ])(
    "at $width × $height shows the heading, the field, all four key rows and the buttons together, at rest and with an error",
    async ({ width, height }) => {
      await usePhoneFont();
      await pageAt(width, height);
      const el = await mount();
      await choose(el, "much");
      await inView(el);
      for (const key of "50.01") {
        root(el)
          .querySelector("till-numeric-pad")!
          .shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!
          .click();
        await el.updateComplete;
      }
      await click(el, "[data-refund-continue]");
      expect(field(el, "amount")!.error).not.toBe("");
      await inView(el);
    },
  );

  it("at 390 × 640 brings the keys back into view once a reason is chosen", async () => {
    await pageAt(390, 640);
    const el = await mount({ payment: cardWithTip, takesCash: true });
    const reason = field(el, "reason")!.shadowRoot!;
    await userEvent.click(reason.querySelector<HTMLElement>("[role=combobox], button")!);
    await userEvent.click(reason.querySelectorAll<HTMLElement>("[role=option]")[1]!);
    await settled(el);
    const body = root(el).querySelector("wt-dialog")!.shadowRoot!.querySelector(".body")!;
    const pad = root(el).querySelector("till-numeric-pad")!;
    const bottom = body.getBoundingClientRect().bottom;
    expect(pad.getBoundingClientRect().bottom).toBeLessThanOrEqual(bottom);
    body.scrollTop = 0;
    expect(pad.getBoundingClientRect().bottom).toBeGreaterThan(bottom);
    field(el, "amount")!.focus();
    await settled(el);
    expect(pad.getBoundingClientRect().bottom).toBeLessThanOrEqual(bottom);
  });

  const overpaid = { excess: "8.00", bill: "Bill 1", payments: [cardWithTip] };
  const cash = paymentOf({ id: "cash" });
  const acme = paymentOf({ id: "acme", method: "booking_advance", payer: "Acme SL" });
  const digits = { ...cardWithTip, cardLast4: "3721" };
  const from = (method: "cash" | "card" | "outside_waitron", paymentId: string) => ({
    ...{ method, paymentId, maximum: "8.00", available: true, reason: null },
  });
  const named = {
    ...{ ...overpaid, payments: [cash, acme, digits] },
    destinations: [from("cash", "cash"), from("card", digits.id), from("outside_waitron", "acme")],
  };
  const returned = {
    id: "r",
    paymentId: digits.id,
    submissionId: "s",
    state: "completed" as const,
    appliedAmount: "1.00",
    tipAmount: "0.00",
    reason: "Error",
    createdAt: digits.createdAt,
    completedAt: digits.createdAt,
  };
  it.each([
    [640, 2],
    [844, 2],
    [800, 2],
    [640, 12],
  ])("shows the amount and keys with three ways at %i with %i refunds", async (height, count) => {
    const refunds = Array.from({ length: count }, (_, i) => ({ ...returned, id: String(i) }));
    const refunded = { ...named, payments: [cash, acme, { ...digits, refunds }] };
    await pageAt(height === 800 ? 1280 : 390, height);
    const el = await mount({
      payment: cash,
      takesCash: true,
      drawerApi: { refundDrawers: async () => [{ id: "bar", name: "Bar" }] },
      suggested: "8.00",
      overpaid: refunded,
    });
    sizeActionsAsTheTill(el);
    const sheet = root(el).querySelector("wt-step-sheet")!;
    await slidIn(slideOf(sheet).sheet);
    await expect.poll(() => field(el, "drawer")).not.toBeNull();
    await settled(el);
    await settled(el);
    const view = sheet.shadowRoot!.querySelector("[part=rows]")!.getBoundingClientRect();
    expect(field(el, "amount")!.getBoundingClientRect().top).toBeGreaterThanOrEqual(view.top - 0.5);
    expect(
      root(el).querySelector("till-numeric-pad")!.getBoundingClientRect().bottom,
    ).toBeLessThanOrEqual(view.bottom + 0.5);
    expect(root(el).querySelectorAll('[data-way="pay-1"] [data-refunded]')).toHaveLength(count);
    if (count === 12) {
      const ways = root(el).querySelector<HTMLElement>("[data-how]")!;
      ways.scrollTop = ways.scrollHeight;
      expect(ways.scrollTop).toBeGreaterThan(0);
    }
  });
  it.each([
    [390, 844],
    [1280, 800],
    [390, 640],
  ])("shows whole choices at %i × %i", async (width, height) => {
    await pageAt(width, height);
    setLocale("es-ES");
    const payment = paymentOf({ ...(height === 640 ? cash : digits), refunds: [returned] });
    const el = await mount({ payment, takesCash: true });
    sizeActionsAsTheTill(el);
    await settled(el);
    const ways = button(el, "[data-how]");
    expect(ways.scrollHeight).toBe(ways.clientHeight);
  });
  it("opens on the selected booking method in a scrolling list", async () => {
    await pageAt(390, 640);
    const refunds = Array.from({ length: 8 }, (_, i) => ({ ...returned, id: String(i) }));
    const payments = [acme, { ...digits, refunds }];
    const destinations = [from("cash", acme.id), ...named.destinations.slice(1)];
    const el = await mount({
      payment: acme,
      takesCash: true,
      drawerApi: { refundDrawers: async () => [{ id: "bar", name: "Bar" }] },
      suggested: "8.00",
      overpaid: { ...named, payments, destinations },
    });
    await slidIn(slideOf(root(el).querySelector("wt-step-sheet")!).sheet);
    await settled(el);
    const ways = button(el, "[data-how]");
    const outside = button(el, '[data-way="outside_waitron"]');
    expect(ways.scrollTop).toBeGreaterThan(0);
    expect(outside.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      ways.getBoundingClientRect().bottom + 1,
    );

    ways.scrollTop = 0;
    button(el, '[data-way="cash"]').focus();
    el.requestUpdate();
    await settled(el);
    expect(ways.scrollTop).toBe(0);

    ways.scrollTop = ways.scrollHeight;
    button(el, '[data-way="cash"]').click();
    await expect.poll(() => field(el, "drawer")).not.toBeNull();
    await settled(el);
    const view = ways.getBoundingClientRect();
    for (const part of ['[data-way="cash"]', "[name=drawer]"]) {
      const { top, bottom } = button(el, part).getBoundingClientRect();
      expect(top).toBeGreaterThanOrEqual(view.top - 1);
      expect(bottom).toBeLessThanOrEqual(view.bottom + 1);
    }
  });
  it("keeps a refund choice reachable above the keys sideways", async () => {
    await pageAt(844, 390);
    const el = await mount({ payment: paymentOf({ refunds: [returned] }) });
    await settled(el);
    const ways = root(el).querySelector("[data-how]")!.getBoundingClientRect();
    expect(ways.height).toBeGreaterThanOrEqual(44);
    const list = button(el, "[data-how]");
    expect(list.scrollHeight).toBe(list.clientHeight);
  });
  it("keeps earlier refunds under their own payment in the older picker", async () => {
    const payment = { ...digits, held: "5.00" };
    const el = await mount({
      payment,
      recordedPayments: [cash, { ...digits, refunds: [returned] }],
      overpaid: { ...overpaid, payments: [payment, cash] },
    });
    expect(root(el).querySelector("wt-answer-row")!.description).toContain("Paid €50.00");
    expect(root(el).querySelector("wt-answer-row")!.description).toContain("€1.00 refunded");
    expect(root(el).querySelector("[data-way] [data-refunded]")).toBeNull();
  });
  it.each([
    { window: "a payment's", width: 390, height: 640, most: 10, hidden: ["h2"] },
    { window: "a payment's", width: 390, height: 844, most: 5, hidden: [] },
    { window: "a payment's", width: 1280, height: 800, most: 0, hidden: [] },
    { window: "the bill's", width: 390, height: 640, most: 0, hidden: [], overpaid },
    { window: "the bill's named", width: 390, height: 640, most: 0.5, hidden: [], overpaid: named },
  ])(
    "at $width × $height shows $window amount and keys with three ways and Cash from, moved at most $most px by leaving Cash",
    async ({ width, height, most, hidden, overpaid }) => {
      if (overpaid === named) setLocale("eu-ES");
      await usePhoneFont();
      await pageAt(width, height);
      const drawerApi = { refundDrawers: async () => [{ id: "bar", name: "Bar" }] };
      const shown = { takesCash: true, drawerApi, suggested: overpaid ? "8.00" : null };
      const el = await mount({ payment: cardWithTip, ...shown, overpaid });
      sizeActionsAsTheTill(el);
      const sheet = root(el).querySelector("wt-step-sheet");
      if (sheet) await slidIn(slideOf(sheet).sheet);
      await expect.poll(() => field(el, "drawer")).not.toBeNull();
      const pad = root(el).querySelector("till-numeric-pad")!;
      const dialog = sheet ?? root(el).querySelector("wt-dialog")!;
      const scroller = dialog.shadowRoot!.querySelector("[part=rows], [part=body]")!;
      const parts = [scroller.querySelector("h2"), field(el, "reason"), field(el, "amount"), pad];
      const look = async () => {
        await settled(el);
        await settled(el);
        const view = scroller.getBoundingClientRect();
        const cut = parts.filter((part) => {
          const { top, bottom } = part?.getBoundingClientRect() ?? view;
          return top < view.top - 0.5 || bottom > view.bottom + 0.5;
        });
        return { hidden: cut.map((part) => part!.localName), top: pad.getBoundingClientRect().top };
      };
      const opened = await look();
      expect(opened.hidden).toEqual(hidden);
      pad.shadowRoot!.querySelector<HTMLElement>('[data-key="4"]')!.click();
      expect(await look()).toEqual(opened);
      await click(el, '[data-way="outside_waitron"]');
      expect(Math.abs((await look()).top - opened.top)).toBeLessThanOrEqual(most);
    },
  );

  it.each(["en", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
    "shows the whole title, the amount, the keys and full-size buttons on a 390 × 664 phone in %s",
    async (lang) => {
      setLocale(lang);
      await usePhoneFont();
      await pageAt(390, 664);
      const el = await mount({ payment: cardWithTip, takesCash: true });
      sizeActionsAsTheTill(el);
      await settled(el);
      await settled(el);
      const dialog = root(el).querySelector("wt-dialog")!.shadowRoot!;
      const view = dialog.querySelector("[part=body]")!.getBoundingClientRect();
      const title = dialog.querySelector("h2")!;
      for (const part of [
        title,
        field(el, "amount")!,
        root(el).querySelector("till-numeric-pad")!,
      ]) {
        const { top, bottom } = part.getBoundingClientRect();
        expect.soft(top, part.localName).toBeGreaterThanOrEqual(view.top - 0.5);
        expect.soft(bottom, part.localName).toBeLessThanOrEqual(view.bottom + 0.5);
      }
      expect(button(el, "[data-refund-continue]").getBoundingClientRect().height).toBe(52);
    },
  );

  it("at 1280 × 800 leaves 8 px under the choice of Bill or Tip, and between reason, ways and amount", async () => {
    await pageAt(1280, 800);
    const el = await mount({ payment: cardWithTip, takesCash: true });
    await settled(el);
    const parts =
      "[data-refund-payment], [name=part], [name=reason], wt-choice-tile, wt-price-input";
    const boxes = [...root(el).querySelectorAll(parts)].map((e) => e.getBoundingClientRect());
    expect(boxes.slice(1).map(({ top }, i) => top - boxes[i]!.bottom)).toEqual([4, 8, 8, 8, 8, 8]);
  });

  it("keeps the keys still when a smaller amount leaves some of the excess to refund", async () => {
    await pageAt(390, 844);
    const offer = { method: "cash" as const, maximum: "20.00", available: true, reason: null };
    const over = { excess: "20.00", bill: "Bill 1", payments: [cardWithTip] };
    const overpaid = { ...over, destinations: [{ ...offer, paymentId: cardWithTip.id }] };
    const el = await mount({ payment: cardWithTip, takesCash: true, suggested: "20.00", overpaid });
    const top = () => root(el).querySelector("till-numeric-pad")!.getBoundingClientRect().top;
    await slidIn(slideOf(root(el).querySelector("wt-step-sheet")!).sheet);
    const opened = top();
    await type(el, "amount", "5");
    await settled(el);
    expect(text(root(el).querySelector("[data-left]"))).toBe("€15.00 left to refund.");
    expect(top()).toBe(opened);
  });

  it.each([
    { reason: "much", note: "no" },
    { reason: "other", note: "a required" },
  ])(
    "at 1024 × 768 lines the amount and its keypad up with the reason, and keeps the keys clear of the buttons with an error, with $note note",
    async ({ reason }) => {
      await pageAt(1024, 768);
      const el = await mount();
      await choose(el, reason);
      await settled(el);
      const edges = (element: Element) => {
        const { left, right } = element.getBoundingClientRect();
        return { left: Math.round(left), right: Math.round(right) };
      };
      const pad = root(el).querySelector<HTMLElement>("till-numeric-pad")!;
      const reasonEdges = edges(field(el, "reason")!);
      expect(edges(field(el, "amount")!)).toEqual(reasonEdges);
      expect(edges(pad)).toEqual(reasonEdges);
      expect(field(el, "note") !== null).toBe(reason === "other");
      await type(el, "amount", "50.01");
      await click(el, "[data-refund-continue]");
      expect(field(el, "amount")!.error).not.toBe("");
      await settled(el);
      const scroller = root(el).querySelector("wt-dialog")!.shadowRoot!.querySelector(".body")!;
      const visible = scroller.getBoundingClientRect();
      const below = visible.bottom - pad.getBoundingClientRect().bottom;
      expect(below).toBeGreaterThanOrEqual(
        reason === "other" ? parseFloat(getComputedStyle(scroller).paddingBlockEnd) / 4 - 1 : 4,
      );
      if (reason === "other") return;
      const above = scroller.querySelector("h2")!.getBoundingClientRect().top - visible.top;
      // Scrolling moves in whole pixels.
      expect(Math.abs(below - above)).toBeLessThanOrEqual(1);
    },
  );

  it.each(
    [
      { width: 390, height: 844 },
      { width: 1024, height: 768 },
      { width: 1024, height: 1366 },
    ].flatMap((size) =>
      ["en", "es"].flatMap((locale) => [
        { ...size, locale, payment: paymentOf(), part: undefined, typed: "12.5" },
        { ...size, locale, payment: cardWithTip, part: "bill" as const, typed: "32.5" },
      ]),
    ),
  )(
    "at $width × $height in $locale never resizes or moves a key under the finger while $typed is typed, its error showing and clearing",
    async ({ width, height, locale, payment, part, typed }) => {
      setLocale(locale);
      await pageAt(width, height);
      const el = await mount({ payment });
      if (part) await pick(el, part);
      await choose(el, "much");
      await settled(el);
      const pad = root(el).querySelector<HTMLElement>("till-numeric-pad")!;
      const keys = () =>
        [...pad.shadowRoot!.querySelectorAll<HTMLElement>("[data-key]")].map((key) => {
          const { left, top, width, height } = key.getBoundingClientRect();
          return { key: key.dataset.key, left, top, width, height };
        });
      const atRest = keys();
      const errors: string[] = [];
      for (const key of typed) {
        pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
        if (key === ".") await click(el, "[data-refund-continue]");
        await settled(el);
        errors.push(field(el, "amount")!.error);
        expect(keys(), `after ${key}`).toEqual(atRest);
      }
      // "12." is not yet an amount, so its error shows until the next digit.
      expect(errors.slice(0, 3).map((error) => error !== "")).toEqual([false, false, true]);
      expect(errors[3]).toBe("");
    },
  );

  it.each([
    { width: 1024, height: 768, compact: true },
    { width: 1024, height: 1366, compact: false },
  ])(
    "at $width × $height takes compact keys only where the full ones would not fit (compact: $compact)",
    async ({ width, height, compact }) => {
      await pageAt(width, height);
      const el = await mount();
      await choose(el, "other");
      await settled(el);
      expect(root(el).querySelector("till-numeric-pad")!.hasAttribute("compact")).toBe(compact);
    },
  );

  it("tightens the gap between sections only with compact keys", async () => {
    await pageAt(390, 844);
    const el = await mount();
    await settled(el);
    expect(getComputedStyle(body(el)).rowGap).toBe("12px");
    await pageAt(1024, 1366);
    await settled(el);
    expect(getComputedStyle(body(el)).rowGap).toBe("16px");
  });

  it("tightens a short screen's overpaid sheet only while its reason is fixed", async () => {
    await pageAt(1024, 600);
    const payment = paymentOf();
    const el = await mount({
      payment,
      suggested: "10.00",
      overpaid: { excess: "10.00", bill: "Bill 1", payments: [payment] },
    });
    const gap = () => getComputedStyle(root(el).querySelector(".body")!).rowGap;
    await expect.poll(gap).toBe("4px");
    await type(el, "amount", "10.01");
    await expect.poll(gap).toBe("12px");
  });

  it("measures the keys again from full size when the window grows", async () => {
    await pageAt(1024, 768);
    const el = await mount();
    await choose(el, "other");
    await settled(el);
    const pad = root(el).querySelector("till-numeric-pad")!;
    expect(pad.hasAttribute("compact")).toBe(true);
    await pageAt(1024, 1366);
    await settled(el);
    expect(pad.hasAttribute("compact")).toBe(false);
  });

  it.each([
    { width: 1024, height: 768, expected: 384 },
    { width: 390, height: 844, expected: 0.9 * 390 - 2 * 1 - 2 * 24 },
  ])(
    "keeps the window $expected px wide inside at $width px, at rest and with an error",
    async ({ width, height, expected }) => {
      await pageAt(width, height);
      const el = await mount();
      expect(body(el).getBoundingClientRect().width).toBeCloseTo(expected, 0);
      await type(el, "amount", "50.01");
      await click(el, "[data-refund-continue]");
      expect(field(el, "amount")!.error).not.toBe("");
      expect(body(el).getBoundingClientRect().width).toBeCloseTo(expected, 0);
    },
  );
});

it("omits the PIN hint for a cash refund of a tip and of the meal alone", async () => {
  const el = await mount({
    payment: paymentOf({ applied: "48.00", tip: "2.00" }),
    needsApproval: { card: false, cash: false, tipInCash: true },
  });
  for (const part of ["tip", "bill"] as const) {
    await pick(el, part);
    expect(root(el).querySelector("[data-refund-next]")).toBeNull();
  }
});

const hardware = (el: TillBillRefundDialog) => root(el).querySelector("till-device-sheet");
const hardwareMenu = (el: TillBillRefundDialog) =>
  hardware(el)!.shadowRoot!.querySelector("wt-row-actions")!;
const crossedOut = (el: TillBillRefundDialog) =>
  hardware(el)!.shadowRoot!.querySelector("[data-printer-off]") !== null;

it("shows Pay's device button on a refund of one payment, held while it is sent", async () => {
  const el = await mount({ devices: devicesWith(noPrinter) });
  expect(crossedOut(el)).toBe(true);
  expect(hardware(el)!.disabled).toBe(false);
  el.busy = true;
  await el.updateComplete;
  expect(hardware(el)!.disabled).toBe(true);
});

it("says in the window what a printer's label did while the device sheet is shut", async () => {
  const el = await mount({ devices: devicesWith(noPrinter) });
  for (const tone of ["info", "refusal", "refusal"] as const) {
    el.terminal = el.devices?.notice?.tone === "refusal";
    el.devices = { ...el.devices!, notice: { message: `Label ${tone}`, tone } };
    await el.updateComplete;
    const place = tone === "info" ? ".body" : "wt-form-actions";
    expect(text(root(el).querySelector(`${place} [data-pay-notice]`))).toBe(`Label ${tone}`);
  }
});

describe("the corrected receipt's print or email choice", () => {
  afterEach(resetPage);
  const ways = 'wt-segmented-control[name="delivery"]';
  const printer = { roles: [roleOf("receipt", BAR_PRINTER, [])] };
  const ana = { emailedTo: "ana@example.com" };
  const byEmail = (recipient: string) => ({ medium: "email", recipient });

  async function correcting(
    offer: Partial<RefundReceiptOffer> = {},
    correctionDue: Partial<RefundReceiptOffer["correctionDue"]> = {},
  ) {
    const payment = paymentOf();
    const cash = { method: "cash", maximum: "10.00", available: true, reason: null } as const;
    const payments = [payment, { ...cardWithTip, id: "card" }];
    const destinations = [cash, { ...cash, method: "card", paymentId: "card" } as const];
    const el = await mount({
      payment,
      takesCash: true,
      suggested: "10.00",
      overpaid: { excess: "10.00", bill: "Bill 1", payments, destinations },
      receiptFor: () => ({
        extra: "10.00",
        mayPrint: true,
        emailAvailable: true,
        equipment: { roles: [] },
        correctionDue: { fullInvoice: false, ...correctionDue },
        ...offer,
      }),
      devices: devicesWith(offer.equipment ?? noPrinter),
    });
    return { el, sent: capture<{ receipt?: unknown }>(el, "bill-refund-continue") };
  }
  const inView = (el: TillBillRefundDialog, part: string) => {
    const sheet = root(el).querySelector("wt-step-sheet")!.shadowRoot!;
    const rows = sheet.querySelector("[part=rows]")!.getBoundingClientRect();
    const { top, bottom } = root(el).querySelector(part)!.getBoundingClientRect();
    return top >= rows.top && bottom <= rows.bottom;
  };
  const drawn = (el: TillBillRefundDialog) => ({
    way: ["print", "email"].find(
      (way) => segmentedButton(root(el), ways, way)?.getAttribute("aria-checked") === "true",
    ),
    address: field(el, "email")?.value,
    line: root(el).querySelector(".body .receipt-unavailable")?.textContent.trim(),
  });

  const line = { line: "The receipt cannot be printed or emailed." };
  const invoiceLine = { line: t("customer_change.correction_unsendable", "en") };
  const print = { medium: "print" };
  const toAna = byEmail(ana.emailedTo);
  const [address, noEmail] = [ana.emailedTo, { emailAvailable: false }];
  const barred = { mayPrint: false };
  it.each([
    ["printer, no address", { equipment: printer }, {}, {}, undefined],
    ["printer, known address", { equipment: printer }, ana, { way: "email", address }, toAna],
    ["no printer, no address", {}, {}, { way: "print" }, print],
    ["no printer, known address", {}, ana, { way: "email", address }, toAna],
    ["may not print", barred, {}, { address: "" }, print],
    ["may not print, known address", barred, ana, { address }, toAna],
    ["printer, no email", { equipment: printer, ...noEmail }, ana, {}, undefined],
    ["no printer, no email", noEmail, { ...ana, fullInvoice: true }, invoiceLine, "none"],
    ["may do neither", { ...barred, equipment: printer, ...noEmail }, ana, line, "none"],
  ] as const)("draws and sends what the till can do: %s", async (_, offer, due, shown, receipt) => {
    const { el, sent } = await correcting(offer, due);
    expect(drawn(el)).toEqual(shown);
    await click(el, "[data-refund-continue]");
    expect(sent.map((ask) => ask.receipt)).toEqual([receipt]);
  });

  it.each([
    ["no known address", {}, "eva@example.com", {}, undefined],
    ["a known address", ana, "", { way: "email", address: ana.emailedTo }, byEmail(ana.emailedTo)],
  ])("picking a printer with %s keeps the amount and method", async (_, due, typed, shown, to) => {
    const { el, sent } = await correcting({}, due);
    expect(crossedOut(el)).toBe(true);
    el.addEventListener("bill-refund-payment", (event) => {
      el.payment = (event as CustomEvent<BillPaymentView>).detail;
    });
    await click(el, '[data-way="card"]');
    await type(el, "amount", "10");
    if (typed) {
      segmentedButton(root(el), ways, "email")!.click();
      await el.updateComplete;
      await type(el, "email", typed);
    }
    el.devices = devicesWith(printer);
    const before = el.receiptOffer!;
    el.receiptFor = () => ({ ...before, equipment: printer });
    await el.updateComplete;
    await hardware(el)!.updateComplete;
    expect(crossedOut(el)).toBe(false);
    expect(drawn(el)).toEqual(shown);
    expect(field(el, "amount")?.value).toBe("10");
    expect(root(el).querySelector('[data-way="card"]')).toMatchObject({ selected: true });
    await click(el, "[data-refund-continue]");
    expect(sent.map(({ receipt }) => receipt)).toEqual([to]);
  });

  it("Escape shuts the device sheet alone, keeping what was typed", async () => {
    const { el } = await correcting({}, ana);
    const closes = capture(el, "bill-refund-close");
    await type(el, "amount", "10");
    await type(el, "email", "eva@example.com");
    await userEvent.click(hardwareMenu(el));
    await expect.poll(() => hardwareMenu(el).hasAttribute("data-open")).toBe(true);
    await userEvent.keyboard("5{Escape}");
    await expect.poll(() => hardwareMenu(el).hasAttribute("data-open")).toBe(false);
    expect(closes).toEqual([]);
    expect(root(el).querySelector("wt-step-sheet")!.open).toBe(true);
    expect(field(el, "amount")?.value).toBe("10");
    expect(drawn(el)).toEqual({ way: "email", address: "eva@example.com" });
  });

  it.each([390, 1280])("sets the device button beside Close at %i", async (width) => {
    await pageAt(width, 800);
    const { el } = await correcting();
    const close = root(el).querySelector("wt-step-sheet")!.shadowRoot!;
    const x = close.querySelector(".form-heading wt-icon-button")!;
    const gap = () => x.getBoundingClientRect().left - hardware(el)!.getBoundingClientRect().right;
    await expect.poll(gap).toBeGreaterThan(0);
    expect(gap()).toBeLessThan(24);
  });

  it("asks only while the whole extra is refunded", async () => {
    const { el, sent } = await correcting({}, ana);
    await type(el, "amount", "9.99");
    expect(drawn(el)).toEqual({});
    await click(el, "[data-refund-continue]");
    expect(sent).toEqual([
      { appliedAmount: "9.99", tipAmount: "0.00", reason: "Overpaid", overpaid: true },
    ]);
    await type(el, "amount", "10");
    expect(drawn(el)).toEqual({ way: "email", address: ana.emailedTo });
  });

  it("names a full invoice's correction, never a receipt", async () => {
    const { el } = await correcting({}, { fullInvoice: true });
    expect(text(root(el).querySelector(".body .receipt-heading"))).toBe("Invoice correction");
    expect(segmentedButton(root(el), ways, "print")?.textContent?.trim()).toBe("Print invoice");
    segmentedButton(root(el), ways, "email")!.click();
    await el.updateComplete;
    expect(segmentedButton(root(el), ways, "email")?.textContent?.trim()).toBe("Email invoice");
    expect(field(el, "email")?.label).toBe("Email for the invoice");
  });

  it.each([true, false])("needs an address only beside Print (%s)", async (mayPrint) => {
    const { el, sent } = await correcting({ mayPrint }, ana);
    await type(el, "email", "");
    expect(field(el, "email")?.required).toBe(mayPrint);
    await click(el, "[data-refund-continue]");
    expect(sent.map(({ receipt }) => receipt)).toEqual(mayPrint ? [] : [print]);
    expect(field(el, "email")?.error).toBe(mayPrint ? EMPTY_REQUIRED : "");
  });

  it.each(["en", "es"])("fits amount, address and keys on a short phone in %s", async (lang) => {
    setLocale(lang);
    await usePhoneFont();
    await pageAt(390, 640);
    const { el } = await correcting({}, ana);
    sizeActionsAsTheTill(el);
    const parts = ["wt-price-input", ".receipt-way", "till-numeric-pad"];
    await expect.poll(() => parts.filter((part) => inView(el, part))).toEqual(parts);
  });

  it("marks a wrong address and sends nothing until it is right or Print is chosen", async () => {
    await pageAt(844, 390);
    const reveal = vi.spyOn(Element.prototype, "scrollIntoView");
    const { el, sent } = await correcting({}, ana);
    const reveals = () => reveal.mock.contexts.filter((on) => on === field(el, "email")).length;
    await expect.poll(reveals).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(inView(el, 'wt-input[name="email"]')).toBe(true);
    await type(el, "email", "ana");
    await type(el, "amount", "9");
    await type(el, "amount", "10");
    expect(reveals()).toBe(0);
    expect(field(el, "email")?.error).toBe("");
    await click(el, "[data-refund-continue]");
    expect(sent).toEqual([]);
    expect(field(el, "email")?.error).toBe(t("invoice.email_invalid"));
    await expect
      .poll(() => deepActiveElement())
      .toBe(field(el, "email")!.shadowRoot!.querySelector("input"));
    expect(button(el, "[data-refund-continue]").disabled).toBe(true);
    await type(el, "email", " ana@example.org ");
    expect(field(el, "email")?.error).toBe("");
    await click(el, "[data-refund-continue]");
    await type(el, "email", "ana");
    segmentedButton(root(el), ways, "print")!.click();
    await click(el, "[data-refund-continue]");
    expect(sent.map(({ receipt }) => receipt)).toEqual([byEmail("ana@example.org"), print]);
    reveal.mockClear();
    segmentedButton(root(el), ways, "email")!.click();
    await expect.poll(reveals).toBe(1);
    reveal.mockRestore();
  });
});

it("shows the amount being refunded in Basque", async () => {
  setLocale("eu-ES");
  const el = await mount();
  expect(text(button(el, "[data-refund-continue]"))).toContain("50,00 €");
  expect(field(el, "amount")?.label).toBe(t("bill_refund.amount"));
});
