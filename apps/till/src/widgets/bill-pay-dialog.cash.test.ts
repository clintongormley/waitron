import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LitElement, html, nothing } from "lit";
import { formatMoney, formatWholeEuros } from "@waitron/shared";
import {
  cleanupWidgets,
  leaveTipChoice,
  loadPhoneFont,
  mountWidget,
  PHONE_FONT,
  textRects,
} from "./test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import "./bill-pay-dialog.js";
import { cashPay, cashPayStyles } from "./cash-pay.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
import type { TablePayQuoteRequest } from "../state/table-pay-quote.js";
import type { AllocationPreview } from "../api/payments-api.js";
import type { PayRequest } from "./bill-pay-dialog.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const money = (amount: string) => formatMoney(amount, currentLocale());
const text = (node: Element | null | undefined) =>
  (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const root = (el: TillBillPayDialog) => el.shadowRoot!;
const find = <T extends Element = HTMLElement>(el: TillBillPayDialog, selector: string) =>
  root(el).querySelector<T>(selector);
const foot = (el: TillBillPayDialog) =>
  find<HTMLElement & { disabled: boolean }>(el, "[data-pay-continue]")!;
const tile = (el: TillBillPayDialog, label: string) =>
  [
    ...root(el).querySelectorAll<HTMLElement & { selected: boolean; label: string }>(
      "[data-cash-tile]",
    ),
  ].find((each) => each.label === label);
const chosen = (el: TillBillPayDialog) =>
  [
    ...root(el).querySelectorAll<HTMLElement & { selected: boolean; label: string }>(
      "[data-cash-tile]",
    ),
  ]
    .filter((each) => each.selected)
    .map((each) => each.label);
const giveBack = (el: TillBillPayDialog) => text(find(el, "[data-cash-change]"));

function cardFigure(applied: string, tip = "0.00"): AllocationPreview {
  const charged = (Number(applied) + Number(tip)).toFixed(2);
  return { kind: "allocated", applied, tip, charged, change: null };
}
const cashFigure = (applied: string, change: string): AllocationPreview => ({
  kind: "allocated",
  applied,
  tip: "0.00",
  charged: null,
  change,
});

function reads(el: TillBillPayDialog): TablePayQuoteRequest[] {
  const seen: TablePayQuoteRequest[] = [];
  el.addEventListener("bill-pay-quote", (event) =>
    seen.push((event as CustomEvent<TablePayQuoteRequest>).detail),
  );
  return seen;
}

async function answer(
  el: TillBillPayDialog,
  request: TablePayQuoteRequest,
  answered: Partial<{ preview: AllocationPreview | null; cash: AllocationPreview | null }> & {
    refusal?: TillBillPayDialog["refusal"];
  },
) {
  el.checkedQuote = {
    request,
    preview: answered.preview ?? null,
    cash: answered.cash ?? answered.preview ?? null,
    refusal: answered.refusal ?? null,
    revisions: {},
  };
  await el.updateComplete;
}

async function mount(over: Partial<TillBillPayDialog> = {}, theme?: "light" | "dark") {
  const { el } = await mountWidget<TillBillPayDialog>(
    "till-bill-pay-dialog",
    {
      quiet: true,
      quoteContext: "table bill",
      billName: "Bill 1",
      tableName: "Table 4",
      way: "whole",
      cardReader: "simulator",
      balance: {
        workingOrderId: "wo-4",
        status: "open",
        total: "80.52",
        received: "0.00",
        reserved: "0.00",
        outstanding: "80.52",
        tips: "0.00",
        payments: [],
      },
      ...over,
    },
    theme,
  );
  return el;
}

/** Pay with the card's figure in, then Cash. */
async function openCash(el: TillBillPayDialog, seen: TablePayQuoteRequest[], tip = "0.00") {
  await expect.poll(() => seen.length).toBeGreaterThan(0);
  const card = seen.at(-1)!;
  await answer(el, card, { preview: cardFigure("80.52", tip) });
  find(el, "[data-quiet-pay-cash]")!.click();
  await el.updateComplete;
}

async function pressKeys(el: TillBillPayDialog, keys: string[]) {
  const pad = find(el, "till-numeric-pad")!;
  for (const key of keys) {
    pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
    await el.updateComplete;
  }
}

it("opens Cash from Pay at the bill's amount, with nothing chosen", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);

  const bar = find<HTMLElement & { heading: string; subtitle: string; backLabel: string }>(
    el,
    "[data-cash-pay] wt-top-bar",
  )!;
  expect([bar.heading, bar.subtitle, bar.backLabel]).toEqual(["Cash", "Bill 1", "Pay"]);
  expect(text(find(el, "[data-quiet-pay-amount]"))).toBe(money("80.52"));
  expect(
    [...root(el).querySelectorAll<HTMLElement & { label: string }>("[data-cash-tile]")].map(
      (each) => each.label,
    ),
  ).toEqual([t("bill_pay.cash_exact"), "€85", "€90", "€100"]);
  expect(chosen(el)).toEqual([]);
  expect(find(el, "[data-cash-typed]")).toBeNull();
  expect(giveBack(el)).toBe(`${t("bill_pay.change")} –`);
  expect(foot(el).disabled).toBe(true);
  expect(text(foot(el))).toBe(t("bill_pay.take"));
});

it("leaves a tip typed for the card on Pay out of Cash", async () => {
  const el = await mount();
  const seen = reads(el);
  await expect.poll(() => seen.length).toBe(1);
  find(el, "[data-quiet-pay-tip]")!.click();
  await el.updateComplete;
  const tip = find(el, 'wt-input[name="cardTip"]')!.shadowRoot!.querySelector("input")!;
  tip.value = "5";
  tip.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
  await expect.poll(() => seen.length).toBe(2);
  await openCash(el, seen, "5.00");
  expect(text(find(el, "[data-quiet-pay-amount]"))).toBe(money("80.52"));
});

it("asks the box for cash with the amount chosen and shows its change", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  const before = seen.length;

  tile(el, "€90")!.click();
  await expect.poll(() => seen.length).toBe(before + 1);
  const read = seen.at(-1)!;
  expect(read.asked.pay).toEqual({ method: "cash", tendered: "90.00" });
  expect(read.card).toBe(false);
  expect(giveBack(el)).toBe(`${t("bill_pay.change")} –`);
  expect(foot(el).disabled).toBe(true);
  await answer(el, read, { preview: cashFigure("80.52", "9.48") });

  expect(tile(el, "€90")!.selected).toBe(true);
  expect(giveBack(el)).toBe(`${t("bill_pay.change")} ${money("9.48")}`);
  expect(foot(el).disabled).toBe(false);
});

it("types an amount in place of the chosen one and reads it once", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  tile(el, "€90")!.click();
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "90.00" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("80.52", "9.48") });
  const before = seen.length;

  await pressKeys(el, ["1", "0", "0"]);
  expect(text(find(el, "[data-cash-typed]"))).toBe("100");
  expect(tile(el, "€90")!.selected).toBe(false);
  await expect.poll(() => seen.length).toBe(before + 1);
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(seen.length).toBe(before + 1);
  expect(seen.at(-1)!.asked.pay).toEqual({ method: "cash", tendered: "100" });

  tile(el, "€85")!.click();
  await el.updateComplete;
  expect(find(el, "[data-cash-typed]")).toBeNull();
});

it("says the cash is short beside it once, asks above the foot to correct it, and keeps the foot disabled", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await pressKeys(el, ["5", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "50" });
  await answer(el, seen.at(-1)!, {
    cash: cardFigure("80.52"),
    refusal: { code: "management.request_invalid", field: "tendered" },
  });

  expect(text(find(el, "[data-cash-error]"))).toBe(t("bill_pay.tendered_short"));
  expect(find<HTMLElement & { error: string }>(el, "[data-cash-pay] wt-form-actions")!.error).toBe(
    t("form.fix_fields"),
  );
  expect(foot(el).disabled).toBe(true);
});

it("paints the message above the foot button the foot's own colour in the dark", async () => {
  await page.viewport(1024, 768);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount({}, "dark");
  const seen = reads(el);
  await openCash(el, seen);
  await pressKeys(el, ["5", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "50" });
  await answer(el, seen.at(-1)!, {
    cash: cardFigure("80.52"),
    refusal: { code: "management.request_invalid", field: "tendered" },
  });

  const footer = find(el, "[data-cash-pay] [slot=footer]")!;
  const painted = getComputedStyle(find(el, "[data-cash-pay] wt-form-actions")!).backgroundColor;
  expect([getComputedStyle(footer).backgroundColor, "rgba(0, 0, 0, 0)"]).toContain(painted);
});

it("keeps every key whole above the foot on a till while the cash is short", async () => {
  await page.viewport(1024, 768);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await pressKeys(el, ["5", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "50" });
  await answer(el, seen.at(-1)!, {
    cash: cardFigure("80.52"),
    refusal: { code: "management.request_invalid", field: "tendered" },
  });
  await el.updateComplete;

  const footTop = find(el, "[data-cash-pay] [slot=footer]")!.getBoundingClientRect().top;
  const keys = [...find(el, "till-numeric-pad")!.shadowRoot!.querySelectorAll("[data-key]")];
  const lowest = Math.max(...keys.map((key) => key.getBoundingClientRect().bottom));
  expect(lowest).toBeLessThanOrEqual(footTop);
  const message = find(el, "[data-cash-pay] wt-form-actions")!.shadowRoot!.querySelector(
    "[data-error]",
  )!;
  expect(message.getBoundingClientRect().left).toBe(
    find(el, "[data-cash-tile]")!.getBoundingClientRect().left,
  );
});

it("keeps every key, the tip choices and the tip amount above the foot on a till with cash typed and a tip from it", async () => {
  await page.viewport(1024, 768);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await pressKeys(el, ["1", "0", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "100" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("80.52", "19.48") });
  leaveTipChoice(root(el), "part")!.click();
  await el.updateComplete;
  find(el, 'wt-input[name="tipAmount"]')!.shadowRoot!.querySelector("input")!.focus();
  await el.updateComplete;
  const aboveFoot = () => {
    const footTop = find(el, "[data-cash-pay] [slot=footer]")!.getBoundingClientRect().top;
    const keys = [...find(el, "till-numeric-pad")!.shadowRoot!.querySelectorAll("[data-key]")];
    return [
      Math.max(...keys.map((key) => key.getBoundingClientRect().bottom)),
      find(el, "[data-leave-tip]")!.getBoundingClientRect().bottom,
      find(el, 'wt-input[name="tipAmount"]')!.getBoundingClientRect().bottom,
    ].every((bottom) => bottom <= footTop);
  };

  await pressKeys(el, ["5"]);
  await expect
    .poll(() => seen.at(-1)?.asked.pay)
    .toEqual({ method: "cash", tendered: "100", addedTip: "5" });
  await answer(el, seen.at(-1)!, { preview: tipped("80.52", "5.00", "14.48") });
  expect(text(find(el, "[data-cash-typed]"))).toBe("100");
  expect(aboveFoot()).toBe(true);

  // A tip above the change: its error under the field and the message above the foot.
  await pressKeys(el, ["backspace", "2", "0"]);
  expect(find<HTMLElement & { error: string }>(el, "[data-cash-pay] wt-form-actions")!.error).toBe(
    t("form.fix_fields"),
  );
  await el.updateComplete;
  expect(aboveFoot()).toBe(true);
});

it("keeps the change whole above the foot on a phone on its side", async () => {
  await page.viewport(844, 390);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  const changeAboveFoot = () => {
    const footTop = find(el, "[data-cash-pay] [slot=footer]")!.getBoundingClientRect().top;
    return find(el, "[data-cash-change]")!.getBoundingClientRect().bottom <= footTop;
  };

  tile(el, "€90")!.click();
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "90.00" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("80.52", "9.48") });
  expect(giveBack(el)).toBe(`${t("bill_pay.change")} ${money("9.48")}`);
  expect(changeAboveFoot()).toBe(true);

  await pressKeys(el, ["1", "0", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "100" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("80.52", "19.48") });
  expect(find(el, "[data-cash-typed]")).not.toBeNull();
  expect(giveBack(el)).toBe(`${t("bill_pay.change")} ${money("19.48")}`);
  expect(changeAboveFoot()).toBe(true);
});

it("keeps the change whole above the foot on a phone on its side while it says the bill changed under a typed amount", async () => {
  await page.viewport(844, 390);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount({ tipsEnabled: false });
  const seen = reads(el);
  await openCash(el, seen);
  await pressKeys(el, ["9", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "90" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("80.52", "9.48") });

  const changed = cashFigure("85.00", "5.00");
  el.checkedQuote = { ...el.checkedQuote!, preview: changed, cash: changed };
  el.refusal = { code: "bill.allocation_changed" };
  await el.updateComplete;

  expect(find(el, "[data-cash-typed]")).not.toBeNull();
  expect(
    find<HTMLElement & { error: string }>(el, "[data-cash-pay] wt-form-actions")!.error,
  ).not.toBe("");
  const footTop = find(el, "[data-cash-pay] [slot=footer]")!.getBoundingClientRect().top;
  expect(find(el, "[data-cash-change]")!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    footTop,
  );
});

it("shows the new amount to pay when the bill grew under the chosen cash", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  tile(el, "€90")!.click();
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "90.00" });
  await answer(el, seen.at(-1)!, {
    cash: cardFigure("95.00"),
    refusal: { code: "management.request_invalid", field: "tendered" },
  });

  expect(text(find(el, "[data-quiet-pay-amount]"))).toBe(money("95.00"));
  expect(text(find(el, "[data-cash-error]"))).toBe(t("bill_pay.tendered_short"));
  expect(foot(el).disabled).toBe(true);
});

it("reads the chosen cash before the bill's balance has answered", async () => {
  const el = await mount({ balance: null, way: "contribution", amount: "40" });
  const seen = reads(el);
  find(el, "[data-quiet-pay-cash]")!.click();
  await el.updateComplete;
  await pressKeys(el, ["5", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "50" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("40.00", "10.00") });

  expect(giveBack(el)).toBe(`${t("bill_pay.change")} ${money("10.00")}`);
  expect(foot(el).disabled).toBe(false);
});

it("asks nothing of the box for cash once the bill owes nothing", async () => {
  const el = await mount({
    balance: {
      workingOrderId: "wo-4",
      status: "open",
      total: "80.52",
      received: "80.52",
      reserved: "0.00",
      outstanding: "0.00",
      tips: "0.00",
      payments: [],
    },
    way: "contribution",
    amount: "40",
  });
  const seen = reads(el);
  find(el, "[data-quiet-pay-cash]")!.click();
  await el.updateComplete;
  await pressKeys(el, ["5", "0"]);
  await new Promise((resolve) => setTimeout(resolve, 300));

  expect(seen).toEqual([]);
  expect(foot(el).disabled).toBe(true);
});

it("goes back to Pay with the way to pay kept", async () => {
  const el = await mount();
  const seen = reads(el);
  find(el, '[data-quiet-pay-way="contribution"]')!.click();
  await el.updateComplete;
  const amount = find(el, 'wt-input[name="amount"]')!.shadowRoot!.querySelector("input")!;
  amount.value = "40";
  amount.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
  await expect
    .poll(() => seen.at(-1)?.asked.choice)
    .toEqual({ kind: "contribution", amount: "40" });
  find(el, "[data-quiet-pay-cash]")!.click();
  await el.updateComplete;
  expect(find(el, "[data-cash-pay]")).not.toBeNull();

  find(el, "[data-cash-pay] wt-top-bar")!.dispatchEvent(
    new CustomEvent("wt-back", { bubbles: true, composed: true }),
  );
  await el.updateComplete;
  expect(find(el, "[data-cash-pay]")).toBeNull();
  expect(
    find<HTMLElement & { selected: boolean }>(el, '[data-quiet-pay-way="contribution"]')!.selected,
  ).toBe(true);
  expect(find<HTMLElement & { value: string }>(el, 'wt-input[name="amount"]')!.value).toBe("40");
});

it("types from a till's keyboard into the amount", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await userEvent.keyboard("12{Backspace}3.5");
  await el.updateComplete;
  expect(text(find(el, "[data-cash-typed]"))).toBe("13.5");
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "13.5" });
});

it("puts the keypad beside the figures on a phone on its side", async () => {
  await page.viewport(844, 390);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  const box = (selector: string) => find(el, selector)!.getBoundingClientRect();
  expect(box("till-numeric-pad").left).toBeGreaterThanOrEqual(box(".cash-change").right);
  expect(box("till-numeric-pad").top).toBeLessThan(box(".cash-change").bottom);
  expect(box("[data-cash-pay] [slot=footer]").width).toBe(844);
});

it("shows the cash chosen as typed once no tile offers it, and a key then starts afresh", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  tile(el, t("bill_pay.cash_exact"))!.click();
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "80.52" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("75.00", "5.52") });

  expect(text(find(el, "[data-quiet-pay-amount]"))).toBe(money("75.00"));
  expect(tile(el, t("bill_pay.cash_exact"))!.selected).toBe(false);
  expect(chosen(el)).toEqual([]);
  expect(text(find(el, "[data-cash-typed]"))).toBe("80.52");
  expect(giveBack(el)).toBe(`${t("bill_pay.change")} ${money("5.52")}`);
  expect(foot(el).disabled).toBe(false);

  await pressKeys(el, ["9"]);
  expect(text(find(el, "[data-cash-typed]"))).toBe("9");
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "9" });
});

it("opens Cash with nothing chosen after cash was chosen for another way to pay", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  tile(el, t("bill_pay.cash_exact"))!.click();
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "80.52" });
  find(el, "[data-cash-pay] wt-top-bar")!.dispatchEvent(
    new CustomEvent("wt-back", { bubbles: true, composed: true }),
  );
  await el.updateComplete;
  find(el, '[data-quiet-pay-way="contribution"]')!.click();
  await el.updateComplete;
  const amount = find(el, 'wt-input[name="amount"]')!.shadowRoot!.querySelector("input")!;
  amount.value = "40";
  amount.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
  await expect
    .poll(() => seen.at(-1)?.asked)
    .toEqual({
      choice: { kind: "contribution", amount: "40" },
      pay: { method: "card" },
      card: expect.anything(),
    });
  await answer(el, seen.at(-1)!, { preview: cardFigure("40.00") });
  const before = seen.length;

  find(el, "[data-quiet-pay-cash]")!.click();
  await el.updateComplete;
  await new Promise((resolve) => setTimeout(resolve, 300));

  expect(seen.slice(before)).toEqual([]);
  expect(chosen(el)).toEqual([]);
  expect(find(el, "[data-cash-typed]")).toBeNull();
  expect(giveBack(el)).toBe(`${t("bill_pay.change")} –`);
  expect(foot(el).disabled).toBe(true);
});

it("shows what the bill holds reserved for cards in progress", async () => {
  const el = await mount({
    balance: {
      workingOrderId: "wo-4",
      status: "open",
      total: "80.52",
      received: "0.00",
      reserved: "20.00",
      outstanding: "60.52",
      tips: "0.00",
      payments: [],
    },
  });
  const seen = reads(el);
  await openCash(el, seen);

  expect(text(find(el, "[data-cash-pay] [data-pay-reserved]"))).toBe(
    `${t("bill_pay.reserved")} · ${money("20.00")}`,
  );
});

it("warns on a handheld, as Pay does, of the card still in progress", async () => {
  const el = await mount({
    handheld: true,
    takesReaderCard: true,
    takesCash: true,
    cardReader: "stripe_terminal",
  });
  el.taken = { change: null, paymentId: "p1", pending: "20.00" };
  el.balance = { ...el.balance!, reserved: "20.00", outstanding: "60.52" };
  await el.updateComplete;
  find(el, "[data-pay-next]")!.click();
  await el.updateComplete;
  expect(find(el, "[data-quiet-pay] [data-pay-uncertain]")).not.toBeNull();
  const seen = reads(el);
  await openCash(el, seen);

  expect(find(el, "[data-cash-pay] [data-pay-uncertain]")).not.toBeNull();
});

it("ties what it says about the cash to the amount typed, or to the tiles", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await pressKeys(el, ["5", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "50" });
  const short = {
    cash: cardFigure("80.52"),
    refusal: { code: "management.request_invalid", field: "tendered" } as const,
  };
  await answer(el, seen.at(-1)!, short);
  const typed = find(el, "[data-cash-typed]")!;
  expect(find(el, "[data-cash-error]")!.id).toBe("cash-error");
  expect([typed.getAttribute("aria-invalid"), typed.getAttribute("aria-describedby")]).toEqual([
    "true",
    "cash-error",
  ]);
  expect(find(el, ".cash-tiles")!.hasAttribute("aria-invalid")).toBe(false);

  // The press's own check finds a tile short when the bill grew after the screen read it; the tile
  // stays chosen while the screen reads that cash again.
  tile(el, "€85")!.click();
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "85.00" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("80.52", "4.48") });
  const asked = seen.length;
  foot(el).click();
  el.busy = true;
  await el.updateComplete;
  el.busy = false;
  el.refusal = short.refusal;
  await el.updateComplete;
  await expect.poll(() => seen.length).toBe(asked + 1);
  expect(seen.at(-1)!.asked.pay).toEqual({ method: "cash", tendered: "85.00" });
  const tiles = find(el, ".cash-tiles")!;
  expect(chosen(el)).toEqual(["€85"]);
  expect(find(el, "[data-cash-typed]")).toBeNull();
  expect([tiles.getAttribute("aria-invalid"), tiles.getAttribute("aria-describedby")]).toEqual([
    "true",
    "cash-error",
  ]);

  await answer(el, seen.at(-1)!, { cash: cardFigure("90.00"), refusal: short.refusal });
  const moved = find(el, "[data-cash-typed]")!;
  expect([moved.getAttribute("aria-invalid"), moved.getAttribute("aria-describedby")]).toEqual([
    "true",
    "cash-error",
  ]);
  expect(find(el, ".cash-tiles")!.hasAttribute("aria-invalid")).toBe(false);
  expect(find(el, ".cash-tiles")!.hasAttribute("aria-describedby")).toBe(false);

  tile(el, t("bill_pay.cash_exact"))!.click();
  await el.updateComplete;
  expect(chosen(el)).toEqual([t("bill_pay.cash_exact")]);
  expect(find(el, "[data-cash-error]")).toBeNull();
  expect(find(el, ".cash-tiles")!.hasAttribute("aria-invalid")).toBe(false);
});

class CashPayAlone extends LitElement {
  static override styles = [cashPayStyles];
  override render() {
    const none = () => {};
    return cashPay({
      billName: "Bill 1",
      due: "80.52",
      tendered: "",
      typed: false,
      change: null,
      error: "",
      bottom: "Something went wrong",
      recovery: nothing,
      notices: html``,
      busy: false,
      ready: false,
      back: none,
      choose: none,
      type: none,
      proceed: none,
    });
  }
}
customElements.define("cash-pay-alone", CashPayAlone);

it("draws its foot from its own styles, outside Pay", async () => {
  const { el } = await mountWidget<CashPayAlone>("cash-pay-alone", {});
  const footer = el.shadowRoot!.querySelector<HTMLElement>("[data-cash-pay] [slot=footer]")!;

  expect(getComputedStyle(footer).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  expect(getComputedStyle(footer.querySelector("wt-form-actions")!).paddingInlineStart).not.toBe(
    "0px",
  );
});

/** Edges of the tiles, the change, the typed field and the keypad's keys, as frame ah 3 draws them. */
async function cashColumn(el: TillBillPayDialog) {
  const seen = reads(el);
  await openCash(el, seen);
  await pressKeys(el, ["1", "0", "0"]);
  const box = (node: Element) => node.getBoundingClientRect();
  const tiles = [...root(el).querySelectorAll("[data-cash-tile]")].map(box);
  const keys = [...find(el, "till-numeric-pad")!.shadowRoot!.querySelectorAll("[data-key]")].map(
    box,
  );
  const edges = (boxes: DOMRect[]) => ({
    left: Math.min(...boxes.map((each) => each.left)),
    right: Math.max(...boxes.map((each) => each.right)),
  });
  const typed = box(find(el, "[data-cash-typed]")!);
  const amount = box(find(el, "wt-amount-block")!);
  return {
    tiles: edges(tiles),
    change: edges([box(find(el, "[data-cash-change]")!)]),
    typed: edges([typed]),
    typedBesideAmount: typed.left >= amount.right && typed.bottom <= amount.bottom,
    keys: edges(keys),
    keyWidth: keys[0]!.width,
  };
}

it("lines the keypad's keys and the typed amount up with the tiles on a phone", async () => {
  await page.viewport(390, 844);
  onTestFinished(() => page.viewport(414, 896));
  const column = await cashColumn(await mount({ tipsEnabled: false }));

  expect(column.tiles).toEqual({ left: 12, right: 378 });
  expect(column.change).toEqual(column.tiles);
  expect(column.typed).toEqual(column.tiles);
  expect(column.typedBesideAmount).toBe(false);
  expect(column.keys).toEqual(column.tiles);
  expect(column.keyWidth).toBe(118);
});

it("puts the typed amount beside the amount to pay, ending with the tiles, with tips on", async () => {
  await page.viewport(390, 844);
  onTestFinished(() => page.viewport(414, 896));
  const column = await cashColumn(await mount({ tipsEnabled: true }));

  expect(column.tiles).toEqual({ left: 12, right: 378 });
  expect(column.typedBesideAmount).toBe(true);
  expect(column.typed.right).toBe(column.tiles.right);
  expect(column.keys).toEqual(column.tiles);
});

it("keeps the cash column a phone's width in the middle of a till's screen", async () => {
  await page.viewport(1024, 768);
  onTestFinished(() => page.viewport(414, 896));
  const column = await cashColumn(await mount({ tipsEnabled: false }));

  expect(column.tiles).toEqual({ left: 329, right: 695 });
  expect(column.change).toEqual(column.tiles);
  expect(column.typed).toEqual(column.tiles);
  expect(column.keys).toEqual(column.tiles);
});

it("draws the tiles, the change and the foot button as frame ah 3 does", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  tile(el, "€90")!.click();
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "90.00" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("80.52", "9.48") });
  const part = (host: Element, name: string) =>
    host.shadowRoot!.querySelector(`[part~="${name}"]`)!;

  for (const each of root(el).querySelectorAll("[data-cash-tile]")) {
    expect(getComputedStyle(part(each, "button")).borderRadius).toBe("10px");
  }
  const change = find(el, "[data-cash-change]")!;
  expect(change.getBoundingClientRect().height).toBeCloseTo(59.1, 1);
  expect(getComputedStyle(change.querySelector("strong")!).fontWeight).toBe("700");
  const label = part(foot(el), "button");
  expect(getComputedStyle(label).fontSize).toBe("16px");
});

type Confirmed = { quote?: unknown; ownReceipt?: true };
function confirms(el: TillBillPayDialog): Confirmed[] {
  const seen: Confirmed[] = [];
  el.addEventListener("bill-pay-confirm", (event) =>
    seen.push((event as CustomEvent<Confirmed>).detail),
  );
  return seen;
}

function previews(el: TillBillPayDialog): PayRequest[] {
  const seen: PayRequest[] = [];
  el.addEventListener("bill-pay-preview", (event) =>
    seen.push((event as CustomEvent<PayRequest>).detail),
  );
  return seen;
}

/** Cash with `tendered` chosen from its tile and the box's figure for it in. */
async function chooseCash(
  el: TillBillPayDialog,
  seen: TablePayQuoteRequest[],
  label: string,
  figure: AllocationPreview,
) {
  const before = seen.length;
  tile(el, label)!.click();
  await expect.poll(() => seen.length).toBe(before + 1);
  await answer(el, seen.at(-1)!, { preview: figure });
}

it("says on the foot what was taken and the change, or that there is none", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  expect(text(foot(el))).toBe(t("bill_pay.take"));

  await chooseCash(el, seen, "€90", cashFigure("80.52", "9.48"));
  expect(text(foot(el))).toBe(`Took ${money("90.00")} · give ${money("9.48")}`);

  await chooseCash(el, seen, t("bill_pay.cash_exact"), cashFigure("80.52", "0.00"));
  expect(text(foot(el))).toBe(`Took ${money("80.52")} · no change`);
});

it("reads Continue on the foot after a refused read, as a press then asks the box for the window", async () => {
  const el = await mount({ tipsEnabled: false });
  const seen = reads(el);
  const taken = confirms(el);
  const checks = previews(el);
  await openCash(el, seen);
  tile(el, "€90")!.click();
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "90.00" });
  await answer(el, seen.at(-1)!, { refusal: { code: "server.internal" } });

  expect(giveBack(el)).toBe(`${t("bill_pay.change")} –`);
  expect(foot(el).disabled).toBe(false);
  expect(text(foot(el))).toBe(t("bill_pay.continue"));
  foot(el).click();
  await el.updateComplete;
  expect(taken).toEqual([]);
  expect(checks.map((each) => each.pay)).toEqual([{ method: "cash", tendered: "90.00" }]);
});

it("takes the cash on one press, keeping the Cash screen up while the box checks and takes it", async () => {
  const el = await mount({ tipsEnabled: false });
  const seen = reads(el);
  const checks = previews(el);
  const taken = confirms(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€90", cashFigure("80.52", "9.48"));
  const quote = el.checkedQuote;

  foot(el).click();
  await el.updateComplete;
  expect(taken).toEqual([{ quote }]);
  expect(checks).toEqual([]);

  // As the app does: busy while it checks, then the check's answer while it takes.
  el.busy = true;
  await el.updateComplete;
  el.asked = quote!.request.asked;
  el.preview = cashFigure("80.52", "9.48");
  await el.updateComplete;
  expect(find(el, "[data-cash-pay]")).not.toBeNull();
  expect(find(el, "[data-pay-confirm]")).toBeNull();
  expect(foot(el).disabled).toBe(true);
});

it("shows the box's new figures on the Cash screen when the bill changed, and takes them on the next press", async () => {
  const el = await mount({ tipsEnabled: false });
  const seen = reads(el);
  const taken = confirms(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€90", cashFigure("80.52", "9.48"));
  foot(el).click();
  el.busy = true;
  await el.updateComplete;

  // As the app answers a check or a take with other figures: the quote's figure replaced, the
  // refusal named, nothing taken.
  const changed = cashFigure("85.00", "5.00");
  el.checkedQuote = { ...el.checkedQuote!, preview: changed, cash: changed };
  el.refusal = { code: "bill.allocation_changed" };
  el.busy = false;
  await el.updateComplete;

  expect(find(el, "[data-cash-pay]")).not.toBeNull();
  expect(text(find(el, "[data-quiet-pay-amount]"))).toBe(money("85.00"));
  expect(giveBack(el)).toBe(`${t("bill_pay.change")} ${money("5.00")}`);
  // There is no confirmation to give again: the next step is the foot.
  expect(find<HTMLElement & { error: string }>(el, "[data-cash-pay] wt-form-actions")!.error).toBe(
    "The bill changed. Check the new amounts",
  );
  expect(text(foot(el))).toBe(`Took ${money("90.00")} · give ${money("5.00")}`);
  foot(el).click();
  await el.updateComplete;
  expect(taken).toHaveLength(2);
  expect(taken[1]!.quote).toBe(el.checkedQuote);
});

it("takes on Enter only once the foot is enabled, and once for a held Enter", async () => {
  const el = await mount({ tipsEnabled: false });
  const seen = reads(el);
  const taken = confirms(el);
  await openCash(el, seen);
  await userEvent.keyboard("90{Enter}");
  await el.updateComplete;
  expect(taken).toEqual([]);

  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "90" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("80.52", "9.48") });
  await userEvent.keyboard("{Enter>3/}");
  await el.updateComplete;
  await new Promise((resolve) => setTimeout(resolve, 100));

  expect(taken).toEqual([{ quote: el.checkedQuote }]);
});

it("asks a newly needed own-receipt question in the window and takes nothing until it is answered", async () => {
  const el = await mount({
    way: "contribution",
    amount: "80.52",
    ownReceiptOffered: true,
    tipsEnabled: false,
  });
  const seen = reads(el);
  const taken = confirms(el);
  const checks = previews(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€90", cashFigure("80.52", "9.48"));
  // A dish added since Pay: the cash now pays part of the bill.
  el.balance = { ...el.balance!, total: "95.00", outstanding: "95.00" };
  await el.updateComplete;

  foot(el).click();
  await el.updateComplete;
  expect(taken).toEqual([]);
  expect(checks.map((each) => each.pay)).toEqual([{ method: "cash", tendered: "90.00" }]);
  el.asked = checks[0]!;
  el.preview = cashFigure("80.52", "9.48");
  await el.updateComplete;

  expect(find(el, "[data-pay-own-receipt]")).not.toBeNull();
  const take = find<HTMLElement & { disabled: boolean }>(el, "[data-pay-confirm]")!;
  expect(take.disabled).toBe(true);
  take.click();
  await el.updateComplete;
  expect(taken).toEqual([]);
});

const tipped = (applied: string, tip: string, change: string): AllocationPreview => ({
  ...cashFigure(applied, change),
  tip,
});

/** Cash's tip row: picks `mode`, or types `amount` into An amount's field. */
async function leaveTip(el: TillBillPayDialog, mode: "none" | "all" | "part", amount?: string) {
  leaveTipChoice(root(el), mode)!.click();
  await el.updateComplete;
  if (amount === undefined) return;
  const input = find(el, 'wt-input[name="tipAmount"]')!.shadowRoot!.querySelector("input")!;
  input.value = amount;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
}

it("offers today's three tip choices under the change on the Cash screen, with tips on and change left", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  expect(find(el, "[data-leave-tip]")).toBeNull();

  await chooseCash(el, seen, "€100", cashFigure("80.52", "19.48"));

  const row = find<HTMLElementTagNameMap["wt-segmented-control"]>(
    el,
    "[data-cash-pay] [data-leave-tip]",
  )!;
  await row.updateComplete;
  expect(text(row.shadowRoot!.querySelector('[part="label"]'))).toBe(t("bill_pay.leave_tip"));
  const choices = row.shadowRoot!.querySelectorAll('button[role="radio"]');
  expect(
    row.options.map((each, index) => [
      each.value,
      choices[index]!.getAttribute("aria-checked") === "true",
      text(choices[index]),
    ]),
  ).toEqual([
    ["none", true, t("bill_pay.tip_none")],
    ["all", false, t("bill_pay.tip_all")],
    ["part", false, t("bill_pay.tip_part")],
  ]);
  expect(find(el, "[data-cash-change]")!.compareDocumentPosition(row)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
  expect(find(el, "[data-cash-pay] [data-quiet-pay-breakdown]")).toBeNull();
});

it("takes all of the change as a tip on one press, with the box's figures for it", async () => {
  const el = await mount();
  const seen = reads(el);
  const taken = confirms(el);
  const checks = previews(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€100", cashFigure("80.52", "19.48"));

  await leaveTip(el, "all");
  await expect
    .poll(() => seen.at(-1)?.asked.pay)
    .toEqual({ method: "cash", tendered: "100.00", addedTip: "19.48" });
  await answer(el, seen.at(-1)!, { preview: tipped("80.52", "19.48", "0.00") });

  expect(text(find(el, "[data-quiet-pay-amount]"))).toBe(money("100.00"));
  expect(text(find(el, "[data-cash-pay] [data-quiet-pay-breakdown]"))).toBe(
    `Bill ${money("80.52")} + tip ${money("19.48")}`,
  );
  // The Cash screen has no Enter tip or Edit tip: the choices under the change set the tip.
  expect(find(el, "[data-cash-pay] [data-quiet-pay-tip]")).toBeNull();
  expect(giveBack(el)).toBe(`${t("bill_pay.change")} ${money("0.00")}`);
  expect(text(foot(el))).toBe(`Took ${money("100.00")} · no change`);
  // The tiles stay those of the bill's amount.
  expect(chosen(el)).toEqual(["€100"]);
  foot(el).click();
  await el.updateComplete;
  expect(taken).toEqual([{ quote: el.checkedQuote }]);
  expect(el.checkedQuote!.request.asked.pay).toEqual({
    method: "cash",
    tendered: "100.00",
    addedTip: "19.48",
  });
  expect(checks).toEqual([]);
});

it("gives back the rest of the change when an amount of it is left as a tip, and all of it again for Nothing", async () => {
  const el = await mount();
  const seen = reads(el);
  const taken = confirms(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€100", cashFigure("80.52", "19.48"));

  await leaveTip(el, "part", "5");
  await expect
    .poll(() => seen.at(-1)?.asked.pay)
    .toEqual({ method: "cash", tendered: "100.00", addedTip: "5" });
  await answer(el, seen.at(-1)!, { preview: tipped("80.52", "5.00", "14.48") });

  expect(text(find(el, "[data-cash-pay] [data-quiet-pay-breakdown]"))).toBe(
    `Bill ${money("80.52")} + tip ${money("5.00")}`,
  );
  expect(giveBack(el)).toBe(`${t("bill_pay.change")} ${money("14.48")}`);
  expect(text(foot(el))).toBe(`Took ${money("100.00")} · give ${money("14.48")}`);

  await leaveTip(el, "none");
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "100.00" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("80.52", "19.48") });
  expect(text(foot(el))).toBe(`Took ${money("100.00")} · give ${money("19.48")}`);
  foot(el).click();
  await el.updateComplete;
  expect(taken).toEqual([{ quote: el.checkedQuote }]);
});

it("refuses a tip above the change beside its field, and holds the payment until it is fixed", async () => {
  const el = await mount();
  const seen = reads(el);
  const taken = confirms(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€100", cashFigure("80.52", "19.48"));

  // An amount not yet typed holds the payment without a message.
  await leaveTip(el, "part");
  expect(find<HTMLElement & { error: string }>(el, 'wt-input[name="tipAmount"]')!.error).toBe("");
  expect(foot(el).disabled).toBe(true);
  await leaveTip(el, "part", "20");

  expect(find<HTMLElement & { error: string }>(el, 'wt-input[name="tipAmount"]')!.error).toBe(
    t("bill_pay.tip_amount_invalid").replace("{amount}", money("19.48")),
  );
  expect(find<HTMLElement & { error: string }>(el, "[data-cash-pay] wt-form-actions")!.error).toBe(
    t("form.fix_fields"),
  );
  expect(foot(el).disabled).toBe(true);
  foot(el).click();
  await el.updateComplete;
  expect(taken).toEqual([]);
  expect(seen.some((each) => "addedTip" in each.asked.pay)).toBe(false);
});

/** The tip field's error, its input and the row they sit in, after a tip above €19.48 of change. */
async function tipTooHigh(el: TillBillPayDialog) {
  const seen = reads(el);
  await openCash(el, seen);
  await chooseCash(
    el,
    seen,
    formatWholeEuros("100", currentLocale()),
    cashFigure("80.52", "19.48"),
  );
  await leaveTip(el, "part", "20");
  const field = find<HTMLElement & { updateComplete: Promise<boolean> }>(
    el,
    'wt-input[name="tipAmount"]',
  )!;
  await field.updateComplete;
  return {
    error: field.shadowRoot!.querySelector<HTMLElement>("[data-error]")!,
    input: field.shadowRoot!.querySelector("input")!,
    choices: find(el, "[data-leave-tip]")!,
    footTop: () => find(el, "[data-cash-pay] [slot=footer]")!.getBoundingClientRect().top,
  };
}

for (const locale of ["en", "es"] as const) {
  it(`shows a tip above the change's error on one line across the tip row on a phone on its side, as the field's description (${locale})`, async () => {
    await page.viewport(844, 390);
    onTestFinished(() => page.viewport(414, 896));
    setLocale(locale);
    const el = await mount();
    const { error, input, choices, footTop } = await tipTooHigh(el);

    expect(input.getAttribute("aria-describedby")!.split(" ")).toContain(error.id);
    const box = error.getBoundingClientRect();
    expect(Math.abs(box.left - choices.getBoundingClientRect().left)).toBeLessThan(1);
    expect(box.right).toBeGreaterThanOrEqual(input.getBoundingClientRect().right - 1);
    expect(box.height).toBeLessThan(2 * parseFloat(getComputedStyle(error).fontSize));
    await expect
      .poll(() => error.getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(footTop() + 1);
  });
}

it("stretches the tip choices to equal thirds of the column, but keeps them to their words beside the field on a phone on its side", async () => {
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€100", cashFigure("80.52", "19.48"));
  const control = find(el, "[data-leave-tip]")!;
  const widths = () =>
    [...control.shadowRoot!.querySelectorAll('button[role="radio"]')].map(
      (each) => each.getBoundingClientRect().width,
    );

  expect(new Set(widths()).size).toBe(1);
  expect(control.getBoundingClientRect().width).toBe(
    find(el, "[data-cash-change]")!.getBoundingClientRect().width,
  );

  await page.viewport(844, 390);
  await expect.poll(() => control.hasAttribute("equal-width")).toBe(false);
  expect(new Set(widths()).size).toBe(3);

  await page.viewport(414, 896);
  await expect.poll(() => control.hasAttribute("equal-width")).toBe(true);
});

/** The Cash screen's figures column, the panel's scrolling body, the keypad's top and the header's
 * bottom, to see what a reveal scrolled. */
function cashScroll(el: TillBillPayDialog) {
  return {
    column: find(el, ".cash-pay-figures")!,
    body: find(el, "[data-cash-pay]")!.shadowRoot!.querySelector<HTMLElement>('[part="body"]')!,
    keypadTop: () => find(el, "till-numeric-pad")!.getBoundingClientRect().top,
    headerBottom: () => find(el, "[data-cash-pay] wt-top-bar")!.getBoundingClientRect().bottom,
  };
}

/** Every element under `node` that can scroll, through open shadow roots, with how far it is
 * scrolled. */
function scrollers(node: ParentNode): [HTMLElement, number][] {
  const found: [HTMLElement, number][] = [];
  for (const each of node.querySelectorAll<HTMLElement>("*")) {
    if (each.scrollHeight > each.clientHeight) found.push([each, each.scrollTop]);
    if (each.shadowRoot) found.push(...scrollers(each.shadowRoot));
  }
  return found;
}

/** The nearest element `node` scrolls in, through slots and shadow roots. */
function scrollerOf(node: Element): HTMLElement {
  for (let at: Element | null = node; at !== null;) {
    const up: Element | null =
      at.assignedSlot ?? at.parentElement ?? ((at.getRootNode() as ShadowRoot).host || null);
    if (up instanceof HTMLElement && up.scrollHeight > up.clientHeight) return up;
    at = up;
  }
  throw new Error("nothing scrolls");
}

const scrollTops = (node: ParentNode) =>
  scrollers(node).map(([each, top]) => [`${each.localName}.${each.className}`, top]);

/** Long enough for a scroll queued behind the field's render to have run. */
async function settled(el: TillBillPayDialog) {
  await find<HTMLElement & { updateComplete: Promise<boolean> }>(el, 'wt-input[name="tipAmount"]')
    ?.updateComplete;
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
}

it("scrolls the figures alone to bring the tip row and its error above the foot on a phone on its side too short for both, and the keypad stays put", async () => {
  await page.viewport(844, 330);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€100", cashFigure("80.52", "19.48"));
  await leaveTip(el, "part");
  await settled(el);
  const { column, body, keypadTop, headerBottom } = cashScroll(el);
  const [keypad, bodyTop, withField] = [keypadTop(), body.scrollTop, column.scrollTop];

  await leaveTip(el, "part", "20");
  const field = find(el, 'wt-input[name="tipAmount"]')!;
  const error = () => field.shadowRoot!.querySelector("[data-error]")!.getBoundingClientRect();
  const footTop = () => find(el, "[data-cash-pay] [slot=footer]")!.getBoundingClientRect().top;

  await expect.poll(() => column.scrollTop).toBeGreaterThan(withField);
  // Within a pixel: the scroll lands on whole pixels while the foot's top need not.
  expect(error().bottom).toBeLessThanOrEqual(footTop() + 1);
  expect(find(el, "[data-leave-tip]")!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    headerBottom(),
  );
  expect([keypadTop(), body.scrollTop]).toEqual([keypad, bodyTop]);
});

it("brings a tip error already showing above the foot when the phone turns on its side", async () => {
  await page.viewport(390, 844);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount();
  const { error, choices, footTop } = await tipTooHigh(el);
  const { column, body, headerBottom } = cashScroll(el);

  await page.viewport(844, 330);
  await expect.poll(() => column.scrollTop).toBeGreaterThan(0);
  expect(error.getBoundingClientRect().bottom).toBeLessThanOrEqual(footTop() + 1);
  expect(choices.getBoundingClientRect().top).toBeGreaterThanOrEqual(headerBottom());
  expect(body.scrollTop).toBe(0);
});

it("brings the tip amount field already showing above the foot when the phone turns on its side", async () => {
  await page.viewport(390, 844);
  onTestFinished(() => page.viewport(414, 896));
  const face = await loadPhoneFont();
  onTestFinished(() => void document.fonts.delete(face));
  const el = await mount();
  el.style.setProperty("--wt-font-family", PHONE_FONT);
  const seen = reads(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€100", cashFigure("80.52", "19.48"));
  await leaveTip(el, "part");
  await settled(el);
  const field = find(el, 'wt-input[name="tipAmount"]')!.shadowRoot!.querySelector(
    '[part="field"]',
  )!;
  const footTop = () => find(el, "[data-cash-pay] [slot=footer]")!.getBoundingClientRect().top;
  const { body } = cashScroll(el);

  await page.viewport(667, 375);
  await expect.poll(() => field.getBoundingClientRect().bottom).toBeLessThanOrEqual(footTop() + 1);
  expect(body.scrollTop).toBe(0);
});

for (const locale of ["en", "es"] as const)
  it(`keeps the tip error above the foot on a 667 by 375 phone on its side once the screen renders again (${locale})`, async () => {
    await page.viewport(667, 375);
    onTestFinished(() => page.viewport(414, 896));
    const face = await loadPhoneFont();
    onTestFinished(() => void document.fonts.delete(face));
    setLocale(locale);
    const el = await mount();
    el.style.setProperty("--wt-font-family", PHONE_FONT);
    const { error, footTop } = await tipTooHigh(el);
    const { column } = cashScroll(el);
    await expect.poll(() => column.scrollTop).toBeGreaterThan(0);

    // Every render of the screen hands the choices their options again, and they measure their
    // labels again. The browser's scroll anchoring can put back some of what that measuring moves,
    // depending on the font; off, only what the screen does counts.
    column.style.overflowAnchor = "none";
    el.requestUpdate();
    await el.updateComplete;

    expect(error.getBoundingClientRect().bottom).toBeLessThanOrEqual(footTop() + 1);
  });

for (const [width, height] of [
  [667, 375],
  [568, 320],
] as const)
  for (const locale of ["en", "es"] as const)
    it(`brings the tip amount field above the foot when An amount is chosen on a phone on its side at ${width} by ${height}, and the keypad stays put (${locale})`, async () => {
      await page.viewport(width, height);
      onTestFinished(() => page.viewport(414, 896));
      const face = await loadPhoneFont();
      onTestFinished(() => void document.fonts.delete(face));
      setLocale(locale);
      const el = await mount();
      el.style.setProperty("--wt-font-family", PHONE_FONT);
      const seen = reads(el);
      await openCash(el, seen);
      await chooseCash(
        el,
        seen,
        formatWholeEuros("100", currentLocale()),
        cashFigure("80.52", "19.48"),
      );
      const { column, keypadTop, headerBottom } = cashScroll(el);
      const keypad = keypadTop();
      const footTop = () => find(el, "[data-cash-pay] [slot=footer]")!.getBoundingClientRect().top;

      await leaveTip(el, "part");
      const field = find(el, 'wt-input[name="tipAmount"]')!;
      const box = () =>
        field.shadowRoot!.querySelector('[part="field"]')!.getBoundingClientRect().bottom;

      await expect.poll(box).toBeLessThanOrEqual(footTop() + 1);
      expect(column.scrollTop).toBeGreaterThan(0);
      expect(find(el, "[data-leave-tip]")!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        headerBottom(),
      );
      expect(keypadTop()).toBe(keypad);
    });

/** A 667 by 375 phone on its side with €100 chosen and a tip of 5 typed, the box not yet answered
 * for it, and the tip amount field above the foot. */
async function tipOfFiveSideways(locale: "en" | "es") {
  await page.viewport(667, 375);
  onTestFinished(() => page.viewport(414, 896));
  const face = await loadPhoneFont();
  onTestFinished(() => void document.fonts.delete(face));
  setLocale(locale);
  const el = await mount();
  el.style.setProperty("--wt-font-family", PHONE_FONT);
  const seen = reads(el);
  await openCash(el, seen);
  await chooseCash(
    el,
    seen,
    formatWholeEuros("100", currentLocale()),
    cashFigure("80.52", "19.48"),
  );
  await leaveTip(el, "part", "5");
  await expect
    .poll(() => seen.at(-1)?.asked.pay)
    .toEqual({ method: "cash", tendered: "100.00", addedTip: "5" });
  const field = find(el, 'wt-input[name="tipAmount"]')!.shadowRoot!.querySelector(
    '[part="field"]',
  )!;
  const footTop = () => find(el, "[data-cash-pay] [slot=footer]")!.getBoundingClientRect().top;
  const inView = () => field.getBoundingClientRect().bottom <= footTop() + 1;
  await expect.poll(inView).toBe(true);
  return { el, seen, inView, column: cashScroll(el).column };
}

/** Two frames: long enough for a scroll event and a resize observation to have been delivered. */
const frames = async () => {
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
};

for (const locale of ["en", "es"] as const) {
  it(`keeps the tip amount field above the foot on a 667 by 375 phone on its side once the box's answer adds the tip under To pay (${locale})`, async () => {
    const { el, seen, inView } = await tipOfFiveSideways(locale);

    await answer(el, seen.at(-1)!, { preview: tipped("80.52", "5.00", "14.48") });
    expect(find(el, "[data-cash-pay] [data-quiet-pay-breakdown]")).not.toBeNull();

    await expect.poll(inView).toBe(true);
  });

  it(`leaves the figures where the waiter scrolled them, above the tip amount field, when the box's answer adds the tip under To pay on a phone on its side (${locale})`, async () => {
    const { el, seen, inView, column } = await tipOfFiveSideways(locale);
    column.scrollTop = 0;
    await frames();
    expect(inView(), "scrolled up, the field is under the foot").toBe(false);

    await answer(el, seen.at(-1)!, { preview: tipped("80.52", "5.00", "14.48") });
    expect(find(el, "[data-cash-pay] [data-quiet-pay-breakdown]")).not.toBeNull();
    await frames();

    expect(column.scrollTop).toBe(0);
  });

  it(`keeps the tip amount field above the foot when a phone on its side gets shorter, and lets the waiter scroll after (${locale})`, async () => {
    const { inView, column } = await tipOfFiveSideways(locale);

    await page.viewport(667, 340);
    await expect.poll(() => innerHeight).toBe(340);
    await expect.poll(inView).toBe(true);

    column.scrollTop = 0;
    await frames();
    await frames();
    expect(column.scrollTop).toBe(0);
  });

  it(`keeps the tip amount field above the foot when a phone on its side gets shorter after a taller screen showed the field the waiter had scrolled away (${locale})`, async () => {
    const { inView, column } = await tipOfFiveSideways(locale);
    column.scrollTop = 0;
    await frames();
    expect(inView(), "scrolled up, the field is under the foot").toBe(false);

    await page.viewport(667, 470);
    await expect.poll(() => innerHeight).toBe(470);
    await expect.poll(inView).toBe(true);

    await page.viewport(667, 375);
    await expect.poll(() => innerHeight).toBe(375);
    await expect.poll(inView).toBe(true);
  });

  it(`keeps the tip amount field above the foot, and leaves the waiter's scroll alone, once the Pay window is put back on the page on a phone on its side (${locale})`, async () => {
    const { el, seen, inView, column } = await tipOfFiveSideways(locale);
    const parent = el.parentNode!;
    el.remove();
    parent.append(el);
    await el.updateComplete;

    await page.viewport(667, 340);
    await expect.poll(() => innerHeight).toBe(340);
    await expect.poll(inView).toBe(true);

    column.scrollTop = 0;
    await frames();
    expect(inView(), "scrolled up, the field is under the foot").toBe(false);
    await answer(el, seen.at(-1)!, { preview: tipped("80.52", "5.00", "14.48") });
    expect(find(el, "[data-cash-pay] [data-quiet-pay-breakdown]")).not.toBeNull();
    await frames();
    expect(column.scrollTop).toBe(0);
  });

  it(`keeps the tip amount field above the foot when the box's answer adds the tip under To pay before the column's scroll from bringing the field back has been reported, on a phone on its side (${locale})`, async () => {
    const { el, seen, inView, column } = await tipOfFiveSideways(locale);
    // Everything up to the answer runs in microtasks, so no frame can deliver the scroll event
    // early; only the read's own timer would leave the task, so it is run by hand.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    const parent = el.parentNode!;
    el.remove();
    parent.append(el);
    await el.updateComplete;
    await find<HTMLElement & { updateComplete: Promise<unknown> }>(
      el,
      'wt-input[name="tipAmount"]',
    )!.updateComplete;
    expect(column.scrollTop, "the field was brought back, by a scroll").toBeGreaterThan(0);
    const asked = seen.length;
    vi.advanceTimersByTime(0);
    vi.useRealTimers();
    expect(seen.length).toBe(asked + 1);

    await answer(el, seen.at(-1)!, { preview: tipped("80.52", "5.00", "14.48") });
    expect(find(el, "[data-cash-pay] [data-quiet-pay-breakdown]")).not.toBeNull();
    expect(inView(), "the new line pushed the field under the foot").toBe(false);

    await expect.poll(inView).toBe(true);
  });
}

it("scrolls nothing for a tip error on an upright phone", async () => {
  await page.viewport(390, 500);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€100", cashFigure("80.52", "19.48"));
  await leaveTip(el, "part");
  await settled(el);
  const before = scrollTops(root(el));
  const { body } = cashScroll(el);
  // The error would be out of sight under the foot, so a reveal would have something to scroll.
  expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);

  await leaveTip(el, "part", "20");
  await settled(el);
  expect(find<HTMLElement & { error: string }>(el, 'wt-input[name="tipAmount"]')!.error).not.toBe(
    "",
  );
  expect(scrollTops(root(el))).toEqual(before);
});

it("keeps the tip choices in equal thirds on a phone on its side in the window opened after the Cash screen's read failed", async () => {
  await page.viewport(844, 390);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount();
  const seen = reads(el);
  const checks = previews(el);
  await openCash(el, seen);
  tile(el, "€100")!.click();
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "100.00" });
  await answer(el, seen.at(-1)!, { refusal: { code: "server.internal" } });
  foot(el).click();
  await el.updateComplete;
  el.asked = checks[0]!;
  el.preview = cashFigure("80.52", "19.48");
  await el.updateComplete;
  expect(find(el, "[data-pay-confirm]")).not.toBeNull();

  expect(find(el, "[data-leave-tip]")!.hasAttribute("equal-width")).toBe(true);
});

it("scrolls nothing for a tip error in the window opened after the Cash screen's read failed", async () => {
  await page.viewport(390, 500);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount();
  const seen = reads(el);
  const checks = previews(el);
  await openCash(el, seen);
  tile(el, "€100")!.click();
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "100.00" });
  await answer(el, seen.at(-1)!, { refusal: { code: "server.internal" } });
  foot(el).click();
  await el.updateComplete;
  el.asked = checks[0]!;
  el.preview = cashFigure("80.52", "19.48");
  await el.updateComplete;
  // The window shows the tip's error once Take is pressed, and focuses its field then.
  await leaveTip(el, "part");
  find(el, "[data-pay-confirm]")!.click();
  await settled(el);
  const tipError = () =>
    find<HTMLElement & { error: string }>(el, 'wt-input[name="tipAmount"]')!.error;
  expect(tipError()).not.toBe("");
  await leaveTip(el, "part", "5");
  await settled(el);
  expect(tipError()).toBe("");
  // The browser's own scroll anchoring moves the window as the error grows the row; off, only a
  // scroll the screen makes counts. The field ends at the window's bottom edge, so its error
  // appears out of sight.
  for (const [scroller] of scrollers(root(el))) scroller.style.overflowAnchor = "none";
  const field = find(el, 'wt-input[name="tipAmount"]')!;
  const scroller = scrollerOf(field);
  scroller.scrollTop +=
    field.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom;
  await new Promise(requestAnimationFrame);
  const before = scrollTops(root(el));

  await leaveTip(el, "part", "20");
  await settled(el);
  expect(tipError()).not.toBe("");
  expect(scrollTops(root(el))).toEqual(before);
});

for (const [width, height] of [
  [667, 375],
  [568, 320],
] as const)
  for (const locale of ["en", "es"] as const)
    it(`keeps the tip amount field and its label inside the figures column on a phone on its side at ${width} by ${height} (${locale})`, async () => {
      await page.viewport(width, height);
      onTestFinished(() => page.viewport(414, 896));
      const face = await loadPhoneFont();
      onTestFinished(() => void document.fonts.delete(face));
      setLocale(locale);
      const el = await mount();
      el.style.setProperty("--wt-font-family", PHONE_FONT);
      const seen = reads(el);
      await openCash(el, seen);
      await chooseCash(
        el,
        seen,
        formatWholeEuros("100", currentLocale()),
        cashFigure("80.52", "19.48"),
      );
      const field = find(el, 'wt-input[name="tipAmount"]');
      expect(field).toBeNull();
      await leaveTip(el, "part");
      const tip = find<HTMLElement & { updateComplete: Promise<boolean> }>(
        el,
        'wt-input[name="tipAmount"]',
      )!;
      const inside = async () => {
        await tip.updateComplete;
        const column = find(el, ".cash-pay-figures")!.getBoundingClientRect();
        const box = tip.shadowRoot!.querySelector('[part="field"]')!.getBoundingClientRect();
        const input = tip.shadowRoot!.querySelector("input")!.getBoundingClientRect();
        const label = textRects(tip.shadowRoot!.querySelector(".field-label-text")!);
        return {
          field: box.left >= column.left && box.right <= column.right,
          input: input.left >= box.left && input.right <= box.right,
          label: label.length === 1 && label[0]!.left >= box.left && label[0]!.right <= box.right,
        };
      };
      const all = { field: true, input: true, label: true };

      expect(await inside()).toEqual(all);
      await leaveTip(el, "part", "20");
      expect(await inside()).toEqual(all);
      const error = tip.shadowRoot!.querySelector("[data-error]")!;
      const footTop = () => find(el, "[data-cash-pay] [slot=footer]")!.getBoundingClientRect().top;
      await expect
        .poll(() => error.getBoundingClientRect().bottom)
        .toBeLessThanOrEqual(footTop() + 1);
    });

for (const [width, height] of [
  [667, 375],
  [568, 320],
] as const)
  for (const locale of ["en", "es"] as const)
    for (const tipsEnabled of [true, false])
      it(`keeps each cash tile's words on one line with tips ${tipsEnabled ? "on" : "off"}, picked or not, on a phone on its side at ${width} by ${height} (${locale})`, async () => {
        await page.viewport(width, height);
        onTestFinished(() => page.viewport(414, 896));
        const face = await loadPhoneFont();
        onTestFinished(() => void document.fonts.delete(face));
        setLocale(locale);
        const el = await mount({ tipsEnabled });
        el.style.setProperty("--wt-font-family", PHONE_FONT);
        const seen = reads(el);
        await openCash(el, seen);
        const lines = async () => {
          const tiles = [
            ...root(el).querySelectorAll<HTMLElement & { updateComplete: Promise<boolean> }>(
              "[data-cash-tile]",
            ),
          ];
          await Promise.all(tiles.map((each) => each.updateComplete));
          return tiles.map((each) => {
            const label = each.shadowRoot!.querySelector('[part="label"]')!;
            return new Set(textRects(label).map((rect) => Math.round(rect.top))).size;
          });
        };

        expect(await lines()).toEqual([1, 1, 1, 1]);
        await chooseCash(el, seen, t("bill_pay.cash_exact"), cashFigure("80.52", "0.00"));
        expect(chosen(el)).toEqual([t("bill_pay.cash_exact")]);
        expect(await lines()).toEqual([1, 1, 1, 1]);
      });

it("reads the cash again without the tip when the box finds the tip more than is left over", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€100", cashFigure("80.52", "19.48"));
  await leaveTip(el, "all");
  await expect
    .poll(() => seen.at(-1)?.asked.pay)
    .toEqual({ method: "cash", tendered: "100.00", addedTip: "19.48" });

  // A dish added since: the box reads the amount to pay again without the cash.
  const before = seen.length;
  await answer(el, seen.at(-1)!, {
    cash: cardFigure("85.00"),
    refusal: { code: "management.request_invalid", field: "addedTip" },
  });
  await expect.poll(() => seen.length).toBe(before + 1);
  expect(seen.at(-1)!.asked.pay).toEqual({ method: "cash", tendered: "100.00" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("85.00", "15.00") });
  await expect
    .poll(() => seen.at(-1)?.asked.pay)
    .toEqual({ method: "cash", tendered: "100.00", addedTip: "15.00" });
});

it("offers no tip from the change with tips off", async () => {
  const el = await mount({ tipsEnabled: false });
  const seen = reads(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€100", cashFigure("80.52", "19.48"));

  expect(find(el, "[data-leave-tip]")).toBeNull();
  expect(text(foot(el))).toBe(`Took ${money("100.00")} · give ${money("19.48")}`);
});

it("offers no tip from exact cash with tips on, and takes it on one press", async () => {
  const el = await mount();
  const seen = reads(el);
  const taken = confirms(el);
  await openCash(el, seen);
  await chooseCash(el, seen, t("bill_pay.cash_exact"), cashFigure("80.52", "0.00"));

  expect(find(el, "[data-leave-tip]")).toBeNull();
  foot(el).click();
  await el.updateComplete;
  expect(taken).toEqual([{ quote: el.checkedQuote }]);
});

const tipField = (el: TillBillPayDialog) =>
  find<HTMLElement & { error: string; value: string }>(el, 'wt-input[name="tipAmount"]');

it("drops the tip's limit from the cash before when other cash is chosen, so an unanswered read leaves the press free", async () => {
  const el = await mount();
  const seen = reads(el);
  const checks = previews(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€100", cashFigure("80.52", "19.48"));
  await leaveTip(el, "part", "20");
  expect(tipField(el)!.error).not.toBe("");
  expect(foot(el).disabled).toBe(true);

  await pressKeys(el, ["1", "5", "0"]);
  // While the box reads the new cash, the choices stay without the old limit.
  expect(find(el, "[data-leave-tip]")).not.toBeNull();
  expect(tipField(el)!.error).toBe("");
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "150" });
  await answer(el, seen.at(-1)!, { refusal: { code: "server.internal" } });

  expect(find(el, "[data-leave-tip]")).toBeNull();
  expect(foot(el).disabled).toBe(false);
  expect(text(foot(el))).toBe(t("bill_pay.continue"));
  foot(el).click();
  await el.updateComplete;
  expect(checks.map((each) => each.pay)).toEqual([{ method: "cash", tendered: "150" }]);
});

it("takes the tip choices and their error away when the box finds the new cash short", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€100", cashFigure("80.52", "19.48"));
  await leaveTip(el, "part", "20");

  await pressKeys(el, ["5", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "50" });
  await answer(el, seen.at(-1)!, {
    cash: cardFigure("80.52"),
    refusal: { code: "management.request_invalid", field: "tendered" },
  });

  expect(find(el, "[data-leave-tip]")).toBeNull();
  expect(tipField(el)).toBeNull();
  expect(text(find(el, "[data-cash-error]"))).toBe(t("bill_pay.tendered_short"));
});

it("leaves all of the change of the new cash as the tip when other cash is chosen", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€100", cashFigure("80.52", "19.48"));
  await leaveTip(el, "all");
  await expect
    .poll(() => seen.at(-1)?.asked.pay)
    .toEqual({ method: "cash", tendered: "100.00", addedTip: "19.48" });
  await answer(el, seen.at(-1)!, { preview: tipped("80.52", "19.48", "0.00") });

  const before = seen.length;
  await chooseCash(el, seen, "€90", cashFigure("80.52", "9.48"));
  // The new cash is read first without a tip, then with all of its change.
  expect(seen[before]!.asked.pay).toEqual({ method: "cash", tendered: "90.00" });
  await expect
    .poll(() => seen.at(-1)?.asked.pay)
    .toEqual({ method: "cash", tendered: "90.00", addedTip: "9.48" });
});

it("in the window after an unanswered read, asks again for all of the change before taking when the bill changed", async () => {
  const el = await mount();
  const seen = reads(el);
  const taken = confirms(el);
  const checks = previews(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€100", cashFigure("80.52", "19.48"));
  await leaveTip(el, "all");
  await expect
    .poll(() => seen.at(-1)?.asked.pay)
    .toEqual({ method: "cash", tendered: "100.00", addedTip: "19.48" });
  await answer(el, seen.at(-1)!, { refusal: { code: "server.internal" } });

  foot(el).click();
  await el.updateComplete;
  expect(checks.map((each) => each.pay)).toEqual([
    { method: "cash", tendered: "100.00", addedTip: "19.48" },
  ]);
  // A dish taken off since: the box's answer gives €5.00 back with the old tip.
  el.asked = checks[0]!;
  el.preview = tipped("75.52", "19.48", "5.00");
  await el.updateComplete;
  expect(leaveTipChoice(root(el), "all")!.getAttribute("aria-checked")).toBe("true");

  find(el, "[data-pay-confirm]")!.click();
  await el.updateComplete;
  expect(taken).toEqual([]);
  expect(checks.at(-1)!.pay).toEqual({ method: "cash", tendered: "100.00", addedTip: "24.48" });

  el.asked = checks.at(-1)!;
  el.preview = tipped("75.52", "24.48", "0.00");
  await el.updateComplete;
  find(el, "[data-pay-confirm]")!.click();
  await el.updateComplete;
  expect(taken).toHaveLength(1);
  expect(checks).toHaveLength(2);
});

const padKey = (el: TillBillPayDialog, key: string) =>
  page.elementLocator(
    find(el, "till-numeric-pad")!.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!,
  );

it("types the keypad into the tip amount while its field is being typed in, and the cash stays as it was", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€100", cashFigure("80.52", "19.48"));
  await leaveTip(el, "part");
  tipField(el)!.shadowRoot!.querySelector("input")!.focus();
  expect(tipField(el)!.shadowRoot!.activeElement?.localName).toBe("input");

  // A tap on a key takes the focus from the field; the keys still type the tip.
  for (const key of ["5", ".", "5"]) await userEvent.click(padKey(el, key));
  await el.updateComplete;
  expect(tipField(el)!.shadowRoot!.activeElement).toBeNull();

  expect(tipField(el)!.value).toBe("5.5");
  expect(find(el, "[data-cash-typed]")).toBeNull();
  expect(chosen(el)).toEqual(["€100"]);
  await expect
    .poll(() => seen.at(-1)?.asked.pay)
    .toEqual({ method: "cash", tendered: "100.00", addedTip: "5.5" });
  const cashRead = seen.flatMap(({ asked }) => (asked.pay.method === "cash" ? [asked.pay] : []));
  expect([...new Set(cashRead.map((pay) => pay.tendered))]).toEqual(["100.00"]);

  // Choosing cash again gives the keypad back to the cash.
  await userEvent.click(page.elementLocator(tile(el, "€90")!));
  await userEvent.click(padKey(el, "9"));
  await el.updateComplete;
  expect(text(find(el, "[data-cash-typed]"))).toBe("9");
});

/** Whether `element` draws the keypad's mark: the active line in the brand colour. */
function keypadMarked(element: Element): boolean {
  const probe = document.createElement("span");
  probe.style.color = "var(--wt-color-primary)";
  element.parentNode!.appendChild(probe);
  const primary = getComputedStyle(probe).color;
  probe.remove();
  const style = getComputedStyle(element);
  return [
    [style.borderTopStyle, style.borderTopColor],
    [style.outlineStyle, style.outlineColor],
  ].some(([line, colour]) => line === "solid" && colour === primary);
}
const tipBox = (el: TillBillPayDialog) =>
  tipField(el)!.shadowRoot!.querySelector('[part="field"]')!;

/** The colour `token` resolves to beside `element`, as `getComputedStyle` writes it. */
function tokenColour(element: Element, token: string): string {
  const probe = document.createElement("span");
  probe.style.color = `var(${token})`;
  element.parentNode!.appendChild(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

/** The colours painted on screen down the middle of `element`'s bottom two CSS pixels, as
 * `rgb(r, g, b)`. The runner scales its page to fit its window, so a CSS pixel need not be one
 * pixel of the picture. */
async function bottomLineColours(element: Element): Promise<string[]> {
  const shot = await page.screenshot({ element, save: false });
  const image = new Image();
  image.src = `data:image/png;base64,${shot}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0);
  const scale = image.height / element.getBoundingClientRect().height;
  const rows = Math.ceil(2 * scale) + 1;
  return Array.from({ length: rows }, (_, row) => {
    const y = image.height - rows + row;
    const [r, g, b] = context.getImageData(Math.floor(image.width / 2), y, 1, 1).data;
    return `rgb(${r}, ${g}, ${b})`;
  });
}

it("marks the field the keypad types into: the tip amount after a tap in it, the cash after a tap on the cash", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await pressKeys(el, ["1", "0", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "100" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("80.52", "19.48") });
  await leaveTip(el, "part");
  expect(keypadMarked(find(el, "[data-cash-typed]")!)).toBe(true);
  expect(keypadMarked(tipBox(el))).toBe(false);

  await userEvent.click(page.elementLocator(tipBox(el)));
  await el.updateComplete;
  expect(keypadMarked(tipBox(el))).toBe(true);
  expect(keypadMarked(find(el, "[data-cash-typed]")!)).toBe(false);

  // A key's tap takes the focus from the field; the mark stays where the keys type.
  await userEvent.click(padKey(el, "5"));
  await el.updateComplete;
  expect(tipField(el)!.value).toBe("5");
  expect(keypadMarked(tipBox(el))).toBe(true);
  expect(keypadMarked(find(el, "[data-cash-typed]")!)).toBe(false);

  // A tip above the change: the mark stays, and leaves the field's red line showing.
  await userEvent.click(padKey(el, "0"));
  await el.updateComplete;
  expect(tipField(el)!.error).not.toBe("");
  expect(keypadMarked(tipBox(el))).toBe(true);
  const rgb = (colour: string) => colour.match(/\d+/g)!.slice(0, 3).map(Number);
  const far = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]!));
  const danger = rgb(tokenColour(tipBox(el), "--wt-color-danger"));
  const primary = rgb(tokenColour(tipBox(el), "--wt-color-primary"));
  expect(
    (await bottomLineColours(tipBox(el)))
      .map(rgb)
      .some((each) => far(each, danger) < far(each, primary)),
  ).toBe(true);
  await userEvent.click(padKey(el, "backspace"));
  await el.updateComplete;
  expect(tipField(el)!.value).toBe("5");

  await userEvent.click(page.elementLocator(find(el, "[data-cash-typed]")!));
  await el.updateComplete;
  expect(keypadMarked(find(el, "[data-cash-typed]")!)).toBe(true);
  expect(keypadMarked(tipBox(el))).toBe(false);

  await userEvent.click(page.elementLocator(tipBox(el)));
  await el.updateComplete;
  expect(keypadMarked(tipBox(el))).toBe(true);
  await userEvent.click(page.elementLocator(tile(el, "€90")!));
  await el.updateComplete;
  expect(keypadMarked(tipBox(el))).toBe(false);
});
it("types a till's keyboard into the tip amount, not the cash, while the field is being typed in", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€100", cashFigure("80.52", "19.48"));
  await leaveTip(el, "part");
  tipField(el)!.shadowRoot!.querySelector("input")!.focus();

  await userEvent.keyboard("1");
  await userEvent.click(padKey(el, "."));
  await userEvent.keyboard("5");
  await el.updateComplete;

  expect(tipField(el)!.value).toBe("1.5");
  expect(find(el, "[data-cash-typed]")).toBeNull();
  await expect
    .poll(() => seen.at(-1)?.asked.pay)
    .toEqual({ method: "cash", tendered: "100.00", addedTip: "1.5" });
});

it("gives the keypad back to the cash once it types cash while the tip choices are away", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€100", cashFigure("80.52", "19.48"));
  await leaveTip(el, "part");
  tipField(el)!.shadowRoot!.querySelector("input")!.focus();
  await userEvent.keyboard("5");
  await expect
    .poll(() => seen.at(-1)?.asked.pay)
    .toEqual({ method: "cash", tendered: "100.00", addedTip: "5" });

  // A dish added since: the box finds the tip more than is left over, and the choices go.
  await answer(el, seen.at(-1)!, {
    cash: cardFigure("95.00"),
    refusal: { code: "management.request_invalid", field: "addedTip" },
  });
  expect(find(el, "[data-leave-tip]")).toBeNull();

  for (const key of ["9", "0"]) await userEvent.click(padKey(el, key));
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "90" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("85.00", "5.00") });
  expect(find(el, "[data-leave-tip]")).not.toBeNull();

  await userEvent.click(padKey(el, "1"));
  await el.updateComplete;
  expect(text(find(el, "[data-cash-typed]"))).toBe("901");
  expect(tipField(el)!.value).toBe("5");
});

it("opens the window with no tip after the tip choices went with the cash before", async () => {
  const el = await mount();
  const seen = reads(el);
  const checks = previews(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€100", cashFigure("80.52", "19.48"));
  await leaveTip(el, "part", "20");

  await pressKeys(el, ["1", "5", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "150" });
  await answer(el, seen.at(-1)!, { refusal: { code: "server.internal" } });
  foot(el).click();
  await el.updateComplete;
  expect(checks.map((each) => each.pay)).toEqual([{ method: "cash", tendered: "150" }]);
  el.asked = checks[0]!;
  el.preview = cashFigure("80.52", "69.48");
  await el.updateComplete;

  expect(leaveTipChoice(root(el), "none")!.getAttribute("aria-checked")).toBe("true");
  expect(tipField(el)).toBeNull();
});
