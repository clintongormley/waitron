import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
} from "vitest";
import { page, userEvent } from "vitest/browser";
import { cardPaymentOf } from "../../test/bill-pay-app.js";
import { LitElement, nothing } from "lit";
import { formatMoney } from "@waitron/shared";
import {
  cleanupWidgets,
  loadPhoneFont,
  mountWidget,
  PHONE_FONT,
  segmentedButton,
  segmentedButtons,
  textRects,
} from "./test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import "./bill-pay-dialog.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { EMPTY_REQUIRED, type WtFormActions } from "@waitron/ui";
import { AmountFeedback } from "./till-amount-entry.js";
import { cashPay, cashPayStyles } from "./cash-pay.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
import type { TablePayQuoteRequest } from "../state/table-pay-quote.js";
import type { AllocationPreview } from "../api/payments-api.js";
import type { PayRequest } from "./bill-pay-dialog.js";
import { refusalText, type PayRefusal } from "./pay-refusal.js";
import { refusalOf } from "../state/bill-payment.js";
import {
  cashFootButtonTops,
  deepActive,
  expectCashRoomGivenUp,
  pressCashFoot,
  pressCashKeys,
} from "../../test/cash-pay.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const money = (amount: string) => formatMoney(amount, currentLocale());
const text = (node: Element | null | undefined) =>
  (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const root = (el: TillBillPayDialog) => el.shadowRoot!;
const find = <T extends Element = HTMLElement>(el: TillBillPayDialog, selector: string) =>
  root(el).querySelector<T>(selector);
const cashField = (el: TillBillPayDialog) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-price-input"]>(
    'wt-price-input[name="tendered"]',
  )!;
function expectCashError(el: TillBillPayDialog) {
  const field = cashField(el);
  const input = field.shadowRoot!.querySelector("input")!;
  expect(input.getAttribute("aria-invalid")).toBe("true");
  const descriptions = (input.getAttribute("aria-describedby") ?? "").split(/\s+/);
  expect(
    descriptions.map((id) => field.shadowRoot!.getElementById(id)?.textContent?.trim()),
  ).toContain(t("bill_pay.tendered_short"));
}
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
        revision: 0,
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

async function openAmount(el: TillBillPayDialog) {
  find(el, '[data-quiet-pay-way="contribution"]')!.click();
  await el.updateComplete;
  expect(text(find(el, "[data-amount-pay]"))).toContain("How much is this guest paying?");
}

it("shows the amount field as the typing target without outlining the whole keypad", async () => {
  const el = await mount();
  await openAmount(el);
  const keypad = find(el, "till-numeric-pad")!;
  const keys = keypad.shadowRoot!.querySelector<HTMLElement>("[part=pad]")!;
  keypad.focus();
  await userEvent.keyboard("12");
  await el.updateComplete;
  expect(find(el, 'wt-price-input[name="amount"]')).toHaveProperty("value", "12");
  expect(keys.matches(":focus-visible")).toBe(true);
  expect(getComputedStyle(keys).outlineStyle).toBe("none");
});

it.each([false, true])(
  "carries the Table amount's receipt choice into cash payment (%s)",
  async (own) => {
    const el = await mount({ ownReceiptOffered: true, tipsEnabled: true });
    const seen = reads(el);
    const taken = confirms(el);
    await openAmount(el);
    const receipt = find<HTMLElementTagNameMap["wt-segmented-control"]>(
      el,
      "[data-amount-receipt] wt-segmented-control",
    )!;
    expect(receipt.value).toBe("part");
    await pressCashKeys(el, ["2", "0", ".", "2", "5"]);
    expect(receipt.label).toBe("Receipt for this amount");
    expect(
      segmentedButtons(el.shadowRoot!, "[data-amount-receipt] wt-segmented-control").map(
        (button) => [button.value, button.textContent!.trim(), button.getAttribute("aria-checked")],
      ),
    ).toEqual([
      ["part", "Part payment", "true"],
      ["separate", "Separate receipt", "false"],
    ]);
    expect(text(find(el, "[data-amount-receipt]"))).toBe("");
    expect(text(find(el, "[data-amount-remainder]"))).toBe(
      `Still to pay after this ${money("60.27")}`,
    );
    if (own) {
      segmentedButton(
        el.shadowRoot!,
        "[data-amount-receipt] wt-segmented-control",
        "separate",
      )!.click();
      await el.updateComplete;
      expect(receipt.value).toBe("separate");
    }
    find(el, "[data-amount-continue]")!.click();
    await expect
      .poll(() => seen.at(-1)?.asked.choice)
      .toEqual({ kind: "contribution", amount: "20.25" });
    await answer(el, seen.at(-1)!, { preview: cardFigure("20.25") });
    const review = "[data-pay-own-receipt] wt-segmented-control";
    expect(find(el, review)).toHaveProperty("value", own ? "separate" : "part");
    segmentedButton(el.shadowRoot!, review, own ? "part" : "separate")!.click();
    await el.updateComplete;
    expect(find(el, review)).toHaveProperty("value", own ? "part" : "separate");
    segmentedButton(el.shadowRoot!, review, own ? "separate" : "part")!.click();
    await el.updateComplete;
    expect(text(find(el, "[data-quiet-pay-tip]"))).toBe("Enter tip");
    find(el, "[data-quiet-pay-tip]")!.click();
    await el.updateComplete;
    const tip = find(el, 'wt-price-input[name="cardTip"]')!.shadowRoot!.querySelector("input")!;
    tip.value = "5";
    tip.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "card", addedTip: "5" });
    await answer(el, seen.at(-1)!, { preview: cardFigure("20.25", "5.00") });
    find(el, "[data-quiet-pay-cash]")!.click();
    await el.updateComplete;
    await pressCashKeys(el, ["5", "0"]);
    await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "50" });
    await answer(el, seen.at(-1)!, { preview: cashFigure("20.25", "29.75") });
    expect(giveBack(el)).toContain(money("29.75"));
    foot(el).click();
    await el.updateComplete;
    expect(taken).toEqual([{ quote: el.checkedQuote, ...(own ? { ownReceipt: true } : {}) }]);
  },
);

it("puts a Table amount back on the bill's receipt when Part payment is chosen again", async () => {
  const el = await mount({ ownReceiptOffered: true });
  const seen = reads(el);
  const taken = confirms(el);
  await openAmount(el);
  await pressCashKeys(el, ["2", "0"]);
  const control = "[data-amount-receipt] wt-segmented-control";
  segmentedButton(el.shadowRoot!, control, "separate")!.click();
  await el.updateComplete;
  segmentedButton(el.shadowRoot!, control, "part")!.click();
  await el.updateComplete;
  expect(find<HTMLElementTagNameMap["wt-segmented-control"]>(el, control)!.value).toBe("part");
  find(el, "[data-amount-continue]")!.click();
  await expect
    .poll(() => seen.at(-1)?.asked.choice)
    .toEqual({ kind: "contribution", amount: "20" });
  await answer(el, seen.at(-1)!, { preview: cardFigure("20.00") });
  find(el, "[data-quiet-pay-cash]")!.click();
  await el.updateComplete;
  await pressCashKeys(el, ["2", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "20" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("20.00", "0.00") });
  foot(el).click();
  await el.updateComplete;
  expect(taken).toEqual([{ quote: el.checkedQuote }]);
});

it("keeps the Table amount above the balance and drops the ineligible receipt without shifting the keypad", async () => {
  const el = await mount({ ownReceiptOffered: true, tipsEnabled: true });
  const seen = reads(el);
  const taken = confirms(el);
  await openAmount(el);
  await pressCashKeys(el, ["9"]);
  const receiptChoice = () =>
    find<HTMLElementTagNameMap["wt-segmented-control"]>(
      el,
      "[data-amount-receipt] wt-segmented-control",
    );
  segmentedButton(
    el.shadowRoot!,
    "[data-amount-receipt] wt-segmented-control",
    "separate",
  )!.click();
  await el.updateComplete;
  expect(receiptChoice()!.value).toBe("separate");
  const padTop = find(el, "till-numeric-pad")!.getBoundingClientRect().top;
  await pressCashKeys(el, ["0"]);
  expect(text(find(el, "[data-amount-remainder]"))).toBe(
    `Still to pay after this ${money("0.00")}`,
  );
  expect(receiptChoice()).toBeNull();
  expect(find(el, "till-numeric-pad")!.getBoundingClientRect().top).toBeCloseTo(padTop, 0);
  find(el, "[data-amount-continue]")!.click();
  await expect
    .poll(() => seen.at(-1)?.asked.choice)
    .toEqual({ kind: "contribution", amount: "90" });
  await openCash(el, seen, "9.48");
  await pressCashKeys(el, ["9", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "90" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("80.52", "9.48") });
  foot(el).click();
  await el.updateComplete;
  expect(taken).toEqual([{ quote: el.checkedQuote }]);
});

it("keeps the card from charging a Table amount until the added tip is checked", async () => {
  const el = await mount({ tipsEnabled: true, fixedReader: { name: "Reader 1" } });
  const seen = reads(el);
  const taken = confirms(el);
  await openAmount(el);
  await pressCashKeys(el, ["2", "0"]);
  find(el, "[data-amount-continue]")!.click();
  await expect
    .poll(() => seen.at(-1)?.asked.choice)
    .toEqual({ kind: "contribution", amount: "20" });
  await answer(el, seen.at(-1)!, { preview: cardFigure("20.00") });
  find(el, "[data-quiet-pay-tip]")!.click();
  await el.updateComplete;
  const tip = find(el, 'wt-price-input[name="cardTip"]')!.shadowRoot!.querySelector("input")!;
  tip.value = "5";
  tip.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
  const charge = find<HTMLElementTagNameMap["wt-button"]>(el, "[data-quiet-pay-card]")!;
  expect(charge.disabled).toBe(true);
  charge.click();
  expect(taken).toEqual([]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "card", addedTip: "5" });
  await answer(el, seen.at(-1)!, { preview: cardFigure("20.00", "5.00") });
  expect(text(charge)).toContain(money("25.00"));
  charge.click();
  await el.updateComplete;
  expect(taken).toEqual([]);
  find(el, "[data-demo-reader-captured]")!.click();
  await el.updateComplete;
  expect(taken).toEqual([{ quote: el.checkedQuote, simulationOutcome: "captured" }]);
});

it("keeps the Table amount fixed on Other card machine until staff go back", async () => {
  const el = await mount({ handheld: true, takesReaderCard: true, takesManualCard: true });
  const seen = reads(el);
  await openAmount(el);
  await pressCashKeys(el, ["2", "0"]);
  find(el, "[data-amount-continue]")!.click();
  await expect
    .poll(() => seen.at(-1)?.asked.choice)
    .toEqual({ kind: "contribution", amount: "20" });
  await answer(el, seen.at(-1)!, { preview: cardFigure("20.00") });
  find(el, "[data-quiet-pay-manual]")!.click();
  await el.updateComplete;
  expect(text(find(el, "[data-quiet-pay-amount]"))).toBe(money("20.00"));
  expect(find(el, '[name="amount"]')).toBeNull();
  expect(find(el, '[name="externalRef"]')).not.toBeNull();
  el.refusal = { code: "bill.tip_not_allowed", chargeable: "15.00" };
  await el.updateComplete;
  expect(find<HTMLElementTagNameMap["wt-form-actions"]>(el, "wt-form-actions")?.error).toBe(
    t("bill_pay.chargeable").replace("{amount}", money("15.00")),
  );
});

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
  expect(cashField(el).value).toBe("");
  expect(giveBack(el)).toBe(`${t("bill_pay.change")} –`);
  expect(foot(el).disabled).toBe(false);
  expect(text(foot(el))).toBe(t("bill_pay.take"));
  foot(el).click();
  await el.updateComplete;
  expect(cashField(el).error).toBe(EMPTY_REQUIRED);
  expect(text(find(el, "[data-cash-status]"))).toBe("");
  await expect.poll(deepActive).toBe(cashField(el).shadowRoot!.querySelector("input"));
  expect(foot(el).disabled).toBe(true);
});

it("keeps a failed Cash press separate from Pay and the next Cash visit", async () => {
  const el = await mount({ tipsEnabled: true, fixedReader: { name: "Reader 1" } });
  await openCash(el, reads(el));
  await pressCashFoot(el);
  expect(foot(el).disabled).toBe(true);
  el.leavePayChild("cash");
  await el.updateComplete;
  find(el, "[data-quiet-pay-tip]")!.click();
  await el.updateComplete;
  const field = find<HTMLElementTagNameMap["wt-price-input"]>(
    el,
    'wt-price-input[name="cardTip"]',
  )!;
  const tip = field.shadowRoot!.querySelector("input")!;
  tip.value = "1.234";
  tip.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
  expect(field.error).toBe("");
  const card = find<HTMLElementTagNameMap["wt-button"]>(el, "[data-quiet-pay-card]")!;
  expect(card.disabled).toBe(false);
  card.click();
  await el.updateComplete;
  expect(card.disabled).toBe(true);
  find(el, "[data-quiet-pay-cash]")!.click();
  await el.updateComplete;
  expect(foot(el).disabled).toBe(false);
  expect(cashField(el).error).toBe("");
});

it("leaves a tip typed for the card on Pay out of Cash", async () => {
  const el = await mount();
  const seen = reads(el);
  await expect.poll(() => seen.length).toBe(1);
  find(el, "[data-quiet-pay-tip]")!.click();
  await el.updateComplete;
  const tip = find(el, 'wt-price-input[name="cardTip"]')!.shadowRoot!.querySelector("input")!;
  tip.value = "5";
  tip.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
  await expect.poll(() => seen.length).toBe(2);
  await openCash(el, seen, "5.00");
  expect(text(find(el, "[data-quiet-pay-amount]"))).toBe(money("80.52"));
});

/** The bill's balance as another till leaves it, with the new quote context the app gives it. */
async function billMoves(el: TillBillPayDialog, outstanding: string) {
  el.balance = { ...el.balance!, total: outstanding, outstanding };
  el.quoteContext = `table bill at ${outstanding}`;
  await el.updateComplete;
}
const due = (el: TillBillPayDialog) => text(find(el, "[data-quiet-pay-amount]"));
const tiles = (el: TillBillPayDialog) =>
  [...root(el).querySelectorAll<HTMLElement & { label: string }>("[data-cash-tile]")].map(
    (each) => each.label,
  );

it("Cash follows the whole bill up and down with nothing typed, its tiles too", async () => {
  const el = await mount();
  await openCash(el, reads(el));

  await billMoves(el, "85.52");
  expect(due(el)).toBe(money("85.52"));
  expect(tiles(el)).toEqual([t("bill_pay.cash_exact"), "€90", "€100", "€150"]);
  await billMoves(el, "75.52");
  expect(due(el)).toBe(money("75.52"));
  tile(el, t("bill_pay.cash_exact"))!.click();
  await el.updateComplete;
  expect(chosen(el)).toEqual([t("bill_pay.cash_exact")]);
});

it("Cash follows a share of the bill up and down with nothing typed", async () => {
  const el = await mount({ receiptGuests: 2 });
  const seen = reads(el);
  find(el, '[data-quiet-pay-way="share"]')!.click();
  await el.updateComplete;
  const split = find<LitElement>(el, "till-split-equally")!;
  await split.updateComplete;
  split.shadowRoot!.querySelector<HTMLElement>("wt-button[data-split-start]")!.click();
  await expect.poll(() => seen.at(-1)?.asked.choice).toEqual({ kind: "share", shareOf: 2 });
  await answer(el, seen.at(-1)!, { preview: cardFigure("40.26") });
  find(el, "[data-quiet-pay-cash]")!.click();
  await el.updateComplete;
  expect(due(el)).toBe(money("40.26"));

  await billMoves(el, "90.00");
  expect(due(el)).toBe(money("45.00"));
  await billMoves(el, "60.00");
  expect(due(el)).toBe(money("30.00"));
});

it("Cash keeps an amount within the bill, and lowers it to what is still owed", async () => {
  const el = await mount({ way: "contribution", amount: "40" });
  const seen = reads(el);
  await expect.poll(() => seen.length).toBeGreaterThan(0);
  await answer(el, seen.at(-1)!, { preview: cardFigure("40.00") });
  find(el, "[data-quiet-pay-cash]")!.click();
  await el.updateComplete;

  await billMoves(el, "85.52");
  expect(due(el)).toBe(money("40.00"));
  await billMoves(el, "30.00");
  expect(due(el)).toBe(money("30.00"));
  await billMoves(el, "35.00");
  expect(due(el)).toBe(money("35.00"));
});

it("Cash keeps the cash typed when the bill moves, until the box's own figure answers", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await pressCashKeys(el, ["9", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "90" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("80.52", "9.48") });

  await billMoves(el, "85.52");
  expect(due(el)).toBe(money("85.52"));
  expect(cashField(el).value).toBe("90");
  expect(foot(el).disabled).toBe(true);
  await expect.poll(() => seen.at(-1)?.context).toBe("table bill at 85.52");
  await answer(el, seen.at(-1)!, { preview: cashFigure("85.50", "4.50") });
  expect(due(el)).toBe(money("85.50"));
  expect(giveBack(el)).toBe(`${t("bill_pay.change")} ${money("4.50")}`);
});

it("Cash keeps Exact's amount as the cash given when the bill goes up, and says it is short", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await chooseCash(el, seen, t("bill_pay.cash_exact"), cashFigure("80.52", "0.00"));

  await billMoves(el, "85.52");
  expect(due(el)).toBe(money("85.52"));
  expect(chosen(el)).toEqual([]);
  expect(cashField(el).value).toBe("80.52");
  await expect.poll(() => seen.at(-1)?.context).toBe("table bill at 85.52");
  expect(seen.at(-1)!.asked.pay).toEqual({ method: "cash", tendered: "80.52" });
  await answer(el, seen.at(-1)!, {
    cash: cardFigure("85.52"),
    refusal: { code: "management.request_invalid", field: "tendered" },
  });
  await pressCashFoot(el);
  expectCashError(el);
});

it("Cash being taken keeps its amount while the payment itself lowers the bill", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€90", cashFigure("80.52", "9.48"));
  el.busy = true;
  await el.updateComplete;
  await billMoves(el, "0.00");
  expect(due(el)).toBe(money("80.52"));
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

  await pressCashKeys(el, ["1", "0", "0"]);
  expect(cashField(el).value).toBe("100");
  expect(tile(el, "€90")!.selected).toBe(false);
  await expect.poll(() => seen.length).toBe(before + 1);
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(seen.length).toBe(before + 1);
  expect(seen.at(-1)!.asked.pay).toEqual({ method: "cash", tendered: "100" });

  tile(el, "€85")!.click();
  await el.updateComplete;
  expect(cashField(el).value).toBe("");
});

it("says the cash is short once, under the field, with nothing above the foot, and keeps the foot disabled", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await pressCashKeys(el, ["5", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "50" });
  await answer(el, seen.at(-1)!, {
    cash: cardFigure("80.52"),
    refusal: { code: "management.request_invalid", field: "tendered" },
  });
  expect(foot(el).disabled).toBe(false);
  expect(cashField(el).error).toBe("");
  await pressCashFoot(el);

  expect(cashField(el).error).toBe(t("bill_pay.tendered_short"));
  expect(find<HTMLElement & { error: string }>(el, "[data-cash-pay] wt-form-actions")!.error).toBe(
    "",
  );
  expect(foot(el).disabled).toBe(true);
});

it("says above the foot that the bill changed, in Cash's own words", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await pressCashKeys(el, ["9", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "90" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("80.52", "9.48") });
  el.refusal = { code: "bill.allocation_changed" };
  await el.updateComplete;

  expect(find<HTMLElement & { error: string }>(el, "[data-cash-pay] wt-form-actions")!.error).toBe(
    t("bill_pay.cash_bill_changed"),
  );
  expect(cashField(el).error).toBe("");
});

it("says above the foot, in its own words, a refusal about a field Cash does not show", async () => {
  const el = await mount({ way: "contribution", amount: "40" });
  const seen = reads(el);
  await openCash(el, seen);
  await pressCashKeys(el, ["5", "0"]);
  const refusal = { code: "management.request_invalid", field: "amount" } as const;
  el.refusal = refusal;
  await el.updateComplete;

  expect(find<HTMLElement & { error: string }>(el, "[data-cash-pay] wt-form-actions")!.error).toBe(
    refusalText(refusal, { checkTime: false, billPayment: true }),
  );
});

it("paints the message above the foot button the foot's own colour in the dark", async () => {
  await page.viewport(1024, 768);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount({}, "dark");
  const seen = reads(el);
  await openCash(el, seen);
  el.refusal = { code: "bill.allocation_changed" };
  await el.updateComplete;
  expect(
    find<HTMLElement & { error: string }>(el, "[data-cash-pay] wt-form-actions")!.error,
  ).not.toBe("");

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
  await pressCashKeys(el, ["5", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "50" });
  await answer(el, seen.at(-1)!, {
    cash: cardFigure("80.52"),
    refusal: { code: "management.request_invalid", field: "tendered" },
  });
  await el.updateComplete;
  await pressCashFoot(el);

  const footTop = find(el, "[data-cash-pay] [slot=footer]")!.getBoundingClientRect().top;
  const keys = [...find(el, "till-numeric-pad")!.shadowRoot!.querySelectorAll("[data-key]")];
  const lowest = Math.max(...keys.map((key) => key.getBoundingClientRect().bottom));
  expect(lowest).toBeLessThanOrEqual(footTop);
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

  await pressCashKeys(el, ["1", "0", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "100" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("80.52", "19.48") });
  expect(cashField(el).value).not.toBe("");
  expect(giveBack(el)).toBe(`${t("bill_pay.change")} ${money("19.48")}`);
  expect(changeAboveFoot()).toBe(true);
});

it("keeps the change whole above the foot on a phone on its side while it says the bill changed under a typed amount", async () => {
  await page.viewport(844, 390);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount({ tipsEnabled: false });
  const seen = reads(el);
  await openCash(el, seen);
  await pressCashKeys(el, ["9", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "90" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("80.52", "9.48") });

  const changed = cashFigure("85.00", "5.00");
  el.checkedQuote = { ...el.checkedQuote!, preview: changed, cash: changed };
  el.refusal = { code: "bill.allocation_changed" };
  await el.updateComplete;

  expect(cashField(el).value).not.toBe("");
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
  await pressCashFoot(el);
  expect(cashField(el).error).toBe(t("bill_pay.tendered_short"));
  expect(foot(el).disabled).toBe(true);
});

it("reads the chosen cash before the bill's balance has answered", async () => {
  const el = await mount({ balance: null, way: "contribution", amount: "40" });
  const seen = reads(el);
  find(el, "[data-quiet-pay-cash]")!.click();
  await el.updateComplete;
  await pressCashKeys(el, ["5", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "50" });
  await answer(el, seen.at(-1)!, { preview: cashFigure("40.00", "10.00") });

  expect(giveBack(el)).toBe(`${t("bill_pay.change")} ${money("10.00")}`);
  expect(foot(el).disabled).toBe(false);
});

it("asks nothing of the box for cash once the bill owes nothing", async () => {
  const el = await mount({
    balance: {
      workingOrderId: "wo-4",
      revision: 0,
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
  await pressCashKeys(el, ["5", "0"]);
  await new Promise((resolve) => setTimeout(resolve, 300));

  expect(seen).toEqual([]);
  expect(foot(el).disabled).toBe(true);
});

it("goes back to Pay with the way to pay kept", async () => {
  const el = await mount();
  const seen = reads(el);
  await openAmount(el);
  await pressCashKeys(el, ["4", "0"]);
  find(el, "[data-amount-continue]")!.click();
  await el.updateComplete;
  await expect
    .poll(() => seen.at(-1)?.asked.choice)
    .toEqual({ kind: "contribution", amount: "40" });
  await answer(el, seen.at(-1)!, { preview: cardFigure("40.00") });
  find(el, "[data-quiet-pay-cash]")!.click();
  await el.updateComplete;
  expect(find(el, "[data-cash-pay]")).not.toBeNull();

  find(el, "[data-cash-pay] wt-top-bar")!.dispatchEvent(
    new CustomEvent("wt-back", { bubbles: true, composed: true }),
  );
  await el.updateComplete;
  expect(find(el, "[data-cash-pay]")).toBeNull();
  expect(text(find(el, "[data-quiet-pay-amount]"))).toBe(money("40.00"));
  find(el, "[data-quiet-pay] wt-top-bar")!.dispatchEvent(
    new CustomEvent("wt-back", { bubbles: true, composed: true }),
  );
  await el.updateComplete;
  expect(
    find<HTMLElementTagNameMap["wt-price-input"]>(el, 'wt-price-input[name="amount"]')!.value,
  ).toBe("40");
});

it("types Spanish cash from a till's keyboard without marking an unfinished decimal wrong", async () => {
  setLocale("es-ES");
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await userEvent.keyboard("12{Backspace}3");
  const field = cashField(el);
  const input = field.shadowRoot!.querySelector("input")!;
  input.focus();
  input.setSelectionRange(2, 2);
  await userEvent.keyboard(",");
  await el.updateComplete;
  expect(input.value).toBe("13,");
  expect(field.error).toBe("");
  expect(foot(el).disabled).toBe(false);
  await userEvent.keyboard("5");
  expect(input.value).toBe("13,5");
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

it.each([
  [844, 390],
  [740, 360],
])(
  "draws To pay at frame D's 34 px and the change panel 4 px above and below its words at %i×%i",
  async (width, height) => {
    await page.viewport(width, height);
    onTestFinished(() => page.viewport(414, 896));
    const el = await mount();
    const seen = reads(el);
    await openCash(el, seen);
    const amount = find(el, "[data-cash-pay] wt-amount-block")!.shadowRoot!.querySelector(
      "[part~=amount]",
    )!;
    const change = getComputedStyle(find(el, "[data-cash-change]")!);

    expect(getComputedStyle(amount).fontSize).toBe("34px");
    expect([change.paddingTop, change.paddingBottom]).toEqual(["4px", "4px"]);
  },
);

const keyBoxes = (el: TillBillPayDialog) =>
  [...find(el, "till-numeric-pad")!.shadowRoot!.querySelectorAll("[data-key]")].map((key) =>
    key.getBoundingClientRect(),
  );
const footTop = (el: TillBillPayDialog) =>
  find(el, "[data-cash-pay] [slot=footer]")!.getBoundingClientRect().top;
const lowestKey = (el: TillBillPayDialog) => Math.max(...keyBoxes(el).map((key) => key.bottom));

/** Cash with €100 typed, or €50 the box finds short. */
async function typeCash(el: TillBillPayDialog, short: boolean) {
  const seen = reads(el);
  await openCash(el, seen);
  await pressCashKeys(el, short ? ["5", "0"] : ["1", "0", "0"]);
  await expect
    .poll(() => seen.at(-1)?.asked.pay)
    .toEqual({ method: "cash", tendered: short ? "50" : "100" });
  await answer(
    el,
    seen.at(-1)!,
    short
      ? {
          cash: cardFigure("80.52"),
          refusal: { code: "management.request_invalid", field: "tendered" },
        }
      : { preview: cashFigure("80.52", "19.48") },
  );
  if (short) await pressCashFoot(el);
  if (short) expect(cashField(el).error).toBe(t("bill_pay.tendered_short"));
}

it("puts Cash handed over beside the keypad, level with its top, and every key above the foot, on a phone on its side", async () => {
  await page.viewport(844, 390);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount({ tipsEnabled: false });
  await typeCash(el, false);

  const field = cashField(el).getBoundingClientRect();
  const keys = keyBoxes(el);
  expect(field.right).toBeLessThanOrEqual(Math.min(...keys.map((key) => key.left)));
  expect(Math.abs(field.top - Math.min(...keys.map((key) => key.top)))).toBeLessThanOrEqual(4);
  expect(lowestKey(el)).toBeLessThanOrEqual(footTop(el));
});

it.each([
  [390, 844],
  [1024, 768],
])("draws full-size keys at %i×%i", async (width, height) => {
  await page.viewport(width, height);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount();
  await typeCash(el, false);

  expect(Math.min(...keyBoxes(el).map((key) => key.height))).toBeGreaterThanOrEqual(62);
});

it("draws compact keys on a phone on its side", async () => {
  await page.viewport(844, 390);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount();
  await typeCash(el, false);

  expect(keyBoxes(el).map((key) => key.height)).toEqual(Array(12).fill(46));
});

it.each([
  [1024, 768, false],
  [1024, 768, true],
  [768, 1024, false],
  [768, 1024, true],
  [390, 844, false],
  [390, 844, true],
  [844, 390, false],
  [844, 390, true],
  [390, 667, false],
  [390, 667, true],
  [375, 667, false],
  [375, 667, true],
  [667, 375, false],
  [667, 375, true],
])("keeps every key above the foot at %i×%i (short cash: %s)", async (width, height, short) => {
  await page.viewport(width, height);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount();
  await typeCash(el, short);

  expect(lowestKey(el)).toBeLessThanOrEqual(footTop(el));
});

it.each([false, true])(
  "keeps every key above the foot at 390×844 in Spanish under a card in progress and money held for it (short cash: %s)",
  async (short) => {
    setLocale("es-ES");
    await page.viewport(390, 844);
    onTestFinished(() => page.viewport(414, 896));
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
    await typeCash(el, short);

    expect(find(el, "[data-cash-pay] [data-pay-uncertain]")).not.toBeNull();
    expect(find(el, "[data-cash-pay] [data-pay-reserved]")).not.toBeNull();
    await settled(el);
    expect(lowestKey(el)).toBeLessThanOrEqual(footTop(el));
  },
);

/** Lets Cash fit its keys above the foot, a step a frame, until two frames change nothing. */
async function settled(el: TillBillPayDialog) {
  const layout = () =>
    JSON.stringify([
      find(el, "till-numeric-pad") === null ? null : keyBoxes(el),
      find(el, ".cash-pay")?.hasAttribute("data-crowded"),
    ]);
  let last = "";
  for (let round = 0; round < 12; round += 1) {
    await el.updateComplete;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (layout() === last) return;
    last = layout();
  }
}

/** Counts the times `compact-keys.ts` reads an element's scroll height: Cash measuring its fit. */
function fitMeasurements() {
  const own = Object.getOwnPropertyDescriptor(Element.prototype, "scrollHeight")!;
  const seen = { count: 0 };
  Object.defineProperty(Element.prototype, "scrollHeight", {
    ...own,
    get(this: Element) {
      const root = this.getRootNode();
      if (
        root instanceof ShadowRoot &&
        root.host.matches("[data-cash-pay]") &&
        new Error().stack?.includes("compact-keys")
      )
        seen.count += 1;
      return own.get!.call(this);
    },
  });
  onTestFinished(() => {
    Object.defineProperty(Element.prototype, "scrollHeight", own);
  });
  return seen;
}

it("measures Cash against the foot when a notice shows, never on a key press", async () => {
  const el = await mount();
  await typeCash(el, false);
  await settled(el);
  const measured = fitMeasurements();

  await pressCashKeys(el, ["5", "0"]);
  await settled(el);
  expect(cashField(el).value).toBe("10050");
  expect(measured.count).toBe(0);

  el.balance = { ...el.balance!, reserved: "20.00", outstanding: "60.52" };
  await settled(el);
  expect(find(el, "[data-cash-pay] [data-pay-reserved]")).not.toBeNull();
  expect(measured.count).toBeGreaterThan(0);
});

it("measures nothing once the dialog leaves the page with Cash showing", async () => {
  const el = await mount();
  await typeCash(el, false);
  await settled(el);
  const measured = fitMeasurements();

  el.remove();
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  await new Promise((resolve) => requestAnimationFrame(resolve));

  expect(measured.count).toBe(0);
});

/** The red line in Cash's foot, or in Pay's own foot once Cash has closed. */
const cashLine = (el: TillBillPayDialog) =>
  formMessageOf(find<WtFormActions>(el, "[data-cash-pay] wt-form-actions")!);

it("keeps Cash's foot buttons in place while the box refuses the payment, the keys above the line, and shows the refusal in Pay's foot when Cash closes", async () => {
  setLocale("es-ES");
  await page.viewport(414, 896);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount({ handheld: true });
  el.balance = { ...el.balance!, reserved: "20.00", outstanding: "60.52" };
  await el.updateComplete;
  await typeCash(el, true);
  await settled(el);
  const errors: string[] = [];
  const record = (event: ErrorEvent) => errors.push(event.message);
  addEventListener("error", record);
  onTestFinished(() => removeEventListener("error", record));
  const buttonsAt = cashFootButtonTops(el);
  expect(buttonsAt.length).toBeGreaterThan(0);
  expect(await cashLine(el)).toBeNull();

  const refusal = { code: "clock.unconfirmed" } as const;
  const said = refusalText(refusal, { billPayment: true });
  el.refusal = refusal;
  await settled(el);
  await expect.poll(() => cashLine(el)).not.toBeNull();
  const line = (await cashLine(el))!;
  expect(line.getAttribute("role")).toBe("alert");
  expect(text(line)).toBe(said);
  cashFootButtonTops(el).forEach((top, at) => expect(top).toBeCloseTo(buttonsAt[at]!, 0));
  expect(lowestKey(el)).toBeLessThanOrEqual(line.getBoundingClientRect().top);

  find(el, "[data-cash-pay] wt-top-bar")!.dispatchEvent(
    new CustomEvent("wt-back", { bubbles: true, composed: true }),
  );
  await el.updateComplete;
  expect(find(el, "[data-cash-pay]")).toBeNull();
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(line.isConnected).toBe(false);
  const payLine = await formMessageOf(find<WtFormActions>(el, "wt-form-actions")!);
  expect(text(payLine)).toBe(said);
  expect(errors).toEqual([]);
});

it.each([
  [
    "the screen widens, which takes the steps again from full-size keys",
    390,
    760,
    async () => {
      await page.viewport(400, 760);
    },
  ],
] as const)(
  "measures nothing, and reports no error, when Cash closes between noticing that %s and measuring it",
  async (_change, width, height, change) => {
    setLocale("es-ES");
    await page.viewport(width, height);
    onTestFinished(() => page.viewport(414, 896));
    const el = await mount({ handheld: true });
    el.balance = { ...el.balance!, reserved: "20.00", outstanding: "60.52" };
    await el.updateComplete;
    await typeCash(el, true);
    await settled(el);
    const errors: string[] = [];
    const record = (event: ErrorEvent) => errors.push(event.message);
    addEventListener("error", record);
    onTestFinished(() => removeEventListener("error", record));
    const measured = fitMeasurements();

    // Cash's own observer watches this body too, so it hears of the new size in the same frame.
    const panel = find(el, "[data-cash-pay]")!;
    let deliveries = 0;
    const watch = new ResizeObserver(() => (deliveries += 1));
    watch.observe(panel.shadowRoot!.querySelector("[part=body]")!);
    onTestFinished(() => watch.disconnect());
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(deliveries).toBe(1);
    // A task is not sure to run between two frames, so Cash closes in a frame callback instead: one
    // asked for each frame, during the frame callbacks that come before that frame's resize
    // observations, so it runs ahead of the one Cash asks for when it hears of the new size.
    const closed = new Promise<void>((resolve) => {
      const tick = () => {
        if (deliveries < 2) {
          requestAnimationFrame(tick);
          return;
        }
        watch.disconnect();
        find(el, "[data-cash-pay] wt-top-bar")!.dispatchEvent(
          new CustomEvent("wt-back", { bubbles: true, composed: true }),
        );
        resolve();
      };
      requestAnimationFrame(tick);
    });
    await change();
    await closed;
    await el.updateComplete;
    expect(find(el, "[data-cash-pay]")).toBeNull();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

    expect(measured.count).toBe(0);
    expect(errors).toEqual([]);
  },
);

/** Each key's height, and its top measured from the first key's: the pad's own shape. */
const padShape = (el: TillBillPayDialog) => {
  const keys = keyBoxes(el);
  return keys.map(({ top, height }) => ({ top: top - keys[0]!.top, height }));
};

it("keeps Cash's full-size keys at 390×844 in Spanish while money held for a card shows and when it clears", async () => {
  setLocale("es-ES");
  await page.viewport(390, 844);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount({ handheld: true });
  el.balance = { ...el.balance!, reserved: "20.00", outstanding: "60.52" };
  await el.updateComplete;
  await typeCash(el, false);
  expect(find(el, "[data-cash-pay] [data-pay-reserved]")).not.toBeNull();
  await settled(el);
  const held = padShape(el);
  expect(Math.min(...held.map(({ height }) => height))).toBeGreaterThanOrEqual(62);
  expect(lowestKey(el)).toBeLessThanOrEqual(footTop(el));

  el.balance = { ...el.balance!, reserved: "0.00", outstanding: "80.52" };
  await settled(el);

  expect(find(el, "[data-cash-pay] [data-pay-reserved]")).toBeNull();
  expect(padShape(el)).toEqual(held);
});

it.each([
  [390, 844],
  [768, 1024],
  [1024, 768],
])(
  "has full-size keys at %i×%i, and when the box says the bill changed keeps the foot's buttons in place and every key and the change in reach above the foot",
  async (width, height) => {
    await page.viewport(width, height);
    onTestFinished(() => page.viewport(414, 896));
    const el = await mount();
    await typeCash(el, false);
    const full = padShape(el);
    expect(Math.min(...full.map(({ height }) => height))).toBeGreaterThanOrEqual(62);
    const buttonsAt = cashFootButtonTops(el);

    el.refusal = { code: "bill.allocation_changed" };
    await settled(el);

    expect(
      find<HTMLElement & { error: string }>(el, "[data-cash-pay] wt-form-actions")!.error,
    ).toBe(t("bill_pay.cash_bill_changed"));
    await expectCashRoomGivenUp(el, buttonsAt);
  },
);

it.each([
  [740, 360],
  [390, 844],
])(
  "at %i×%i, keeps the foot's buttons in place and every key and the change in reach above the foot under a refusal with a recovery link",
  async (width, height) => {
    await page.viewport(width, height);
    onTestFinished(() => page.viewport(414, 896));
    const el = await mount();
    await typeCash(el, false);
    await settled(el);
    const buttonsAt = cashFootButtonTops(el);

    el.refusal = refusalOf({
      code: "sif.allocation_invalid",
      reason: "conflict_requires_administrator",
      recoveryUrl: "/recovery/fiscal-conflict",
    });
    await settled(el);

    const link = find(el, "[data-cash-pay] wt-form-actions > a[data-recovery]")!;
    expect(link.checkVisibility()).toBe(true);
    await expectCashRoomGivenUp(el, buttonsAt);
    expect(link.getBoundingClientRect().bottom).toBeLessThanOrEqual(Math.min(...buttonsAt));
  },
);

const topBarBottom = (el: TillBillPayDialog) =>
  find(el, "[data-cash-pay] wt-top-bar")!.getBoundingClientRect().bottom;

/** Scrolls each key into view in turn: it shows whole between the top bar and a foot that stays put. */
async function expectEveryKeyReachable(el: TillBillPayDialog) {
  const keys = [...find(el, "till-numeric-pad")!.shadowRoot!.querySelectorAll("[data-key]")];
  const footBox = () => find(el, "[data-cash-pay] [slot=footer]")!.getBoundingClientRect();
  const footAt = footBox();
  expect(footAt.bottom).toBeLessThanOrEqual(window.innerHeight);
  for (const key of keys) {
    key.scrollIntoView({ block: "nearest" });
    // A scroll position is a whole pixel, so a key can end a fraction of one past the foot's top.
    await expect
      .poll(() => key.getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(footTop(el) + 0.5);
    expect(key.getBoundingClientRect().top).toBeGreaterThanOrEqual(topBarBottom(el) - 0.5);
    expect(footBox().top).toBe(footAt.top);
  }
}

/** Cash with a box refusal above the foot that names no field: one line, or more, as many as the
 * page's font wraps it to. */
async function refuseCash(
  el: TillBillPayDialog,
  short: boolean,
  refusal: PayRefusal,
  lines: "one" | "several",
) {
  await typeCash(el, short);
  el.refusal = refusal;
  await el.updateComplete;
  const message = (await cashLine(el))!;
  expect(message.getAttribute("role")).toBe("alert");
  expect(text(message)).toBe(refusalText(refusal, { billPayment: true }));
  expect(message.checkVisibility()).toBe(true);
  const button = find(el, "[data-cash-pay] [data-pay-continue]")!.getBoundingClientRect();
  expect(message.getBoundingClientRect().left).toBeCloseTo(button.left, 0);
  expect(message.getBoundingClientRect().right).toBeCloseTo(button.right, 0);

  const range = document.createRange();
  range.selectNodeContents(message.querySelector("span")!);
  const count = () => new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size;
  if (lines === "one") await expect.poll(count).toBe(1);
  else await expect.poll(count).toBeGreaterThan(1);
  if (short) expect(cashField(el).error).toBe(t("bill_pay.tendered_short"));
}

const chargedClockRefusal = {
  code: "sale.charged_not_recorded",
  reason: "clock_unconfirmed",
};
const refusals = [
  ["one line", { code: "bill.paid" }, "one"],
  ["more than one line", { code: "card_timeout" }, "several"],
] as const;
const refusalCases = (sizes: [number, number][]) =>
  sizes.flatMap(([width, height]) =>
    refusals.flatMap(([words, refusal, lines]) =>
      [false, true].map((short) => [width, height, words, short, refusal, lines] as const),
    ),
  );

it.each(
  refusalCases([
    [1024, 768],
    [1024, 760],
    [390, 844],
  ]),
)(
  "keeps every key above the foot at %i×%i under a refusal of %s (short cash: %s)",
  async (width, height, _words, short, refusal, lines) => {
    await page.viewport(width, height);
    onTestFinished(() => page.viewport(414, 896));
    const el = await mount();
    await refuseCash(el, short, refusal, lines);
    await settled(el);

    expect(lowestKey(el)).toBeLessThanOrEqual(footTop(el));
  },
);

it.each(
  refusalCases([
    [390, 667],
    [375, 667],
  ]),
)(
  "scrolls every key into view above a foot that stays put at %i×%i under a refusal of %s (short cash: %s)",
  async (width, height, _words, short, refusal, lines) => {
    await page.viewport(width, height);
    onTestFinished(() => page.viewport(414, 896));
    const el = await mount();
    await refuseCash(el, short, refusal, lines);

    await expectEveryKeyReachable(el);
  },
);

it.each([false, true])(
  "scrolls every key into view above a foot that stays put at 568×320 (short cash: %s)",
  async (short) => {
    await page.viewport(568, 320);
    onTestFinished(() => page.viewport(414, 896));
    const el = await mount();
    await typeCash(el, short);

    await expectEveryKeyReachable(el);
  },
);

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
  expect(cashField(el).value).toBe("80.52");
  expect(giveBack(el)).toBe(`${t("bill_pay.change")} ${money("5.52")}`);
  expect(foot(el).disabled).toBe(false);

  await pressCashKeys(el, ["9"]);
  expect(cashField(el).value).toBe("9");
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
  await openAmount(el);
  await pressCashKeys(el, ["4", "0"]);
  find(el, "[data-amount-continue]")!.click();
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
  expect(cashField(el).value).toBe("");
  expect(giveBack(el)).toBe(`${t("bill_pay.change")} –`);
  expect(foot(el).disabled).toBe(false);
});

it("shows what the bill holds reserved for cards in progress", async () => {
  const el = await mount({
    balance: {
      workingOrderId: "wo-4",
      revision: 0,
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

it("marks Cash handed over, never the keypad, while the keys type into it, and nothing once a tile is chosen", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  const field = cashField(el);
  const fieldBox = field.shadowRoot!.querySelector<HTMLElement>("[part=field]")!;
  const label = field.shadowRoot!.querySelector<HTMLElement>(".field-label")!;
  const focusColour = getComputedStyle(fieldBox).getPropertyValue("--wt-color-field-label-focus");
  const marked = () => ({
    active: field.active,
    outline: getComputedStyle(fieldBox).outlineStyle,
    label: getComputedStyle(label).color,
  });
  const teal = { active: true, outline: "solid", label: rgb(focusColour) };
  expect(marked()).toEqual(teal);

  await userEvent.click(fieldBox);
  expect(marked()).toEqual(teal);

  await userEvent.click(tile(el, "€90")!);
  await el.updateComplete;
  expect(marked()).toMatchObject({ active: false, outline: "none" });
  expect(marked().label).not.toBe(teal.label);

  // A till's keyboard puts focus on the keypad itself.
  await userEvent.keyboard("100");
  await el.updateComplete;
  expect(marked()).toEqual(teal);
  const pad = find(el, "till-numeric-pad")!.shadowRoot!.querySelector<HTMLElement>("[part=pad]")!;
  expect(pad.matches(":focus-visible")).toBe(true);
  expect(getComputedStyle(pad).outlineStyle).toBe("none");

  // While the payment is sent the field is disabled, and a disabled field is not marked.
  el.busy = true;
  await el.updateComplete;
  expect(field.disabled).toBe(true);
  expect(marked()).toMatchObject({ active: false, outline: "none" });
  el.busy = false;
  await el.updateComplete;
  expect(marked()).toEqual(teal);
});

/** A colour token's value as the browser computes a colour. */
function rgb(colour: string): string {
  const probe = document.createElement("span");
  probe.style.color = colour;
  document.body.append(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  return computed;
}

it("ties what it says about the cash to the amount typed, or to the tiles", async () => {
  const el = await mount();
  const seen = reads(el);
  await openCash(el, seen);
  await pressCashKeys(el, ["5", "0"]);
  await expect.poll(() => seen.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "50" });
  const short = {
    cash: cardFigure("80.52"),
    refusal: { code: "management.request_invalid", field: "tendered" } as const,
  };
  await answer(el, seen.at(-1)!, short);
  await pressCashFoot(el);
  expectCashError(el);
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
  expect(cashField(el).value).toBe("");
  expect([tiles.getAttribute("aria-invalid"), tiles.getAttribute("aria-describedby")]).toEqual([
    "true",
    "cash-error",
  ]);

  await answer(el, seen.at(-1)!, { cash: cardFigure("90.00"), refusal: short.refusal });
  expectCashError(el);
  expect(find(el, ".cash-tiles")!.hasAttribute("aria-invalid")).toBe(false);
  expect(find(el, ".cash-tiles")!.hasAttribute("aria-describedby")).toBe(false);

  tile(el, t("bill_pay.cash_exact"))!.click();
  await el.updateComplete;
  expect(chosen(el)).toEqual([t("bill_pay.cash_exact")]);
  expect(cashField(el).error).toBe("");
  expect(find(el, "#cash-error")).toBeNull();
  expect(find(el, ".cash-tiles")!.hasAttribute("aria-invalid")).toBe(false);
});

class CashPayAlone extends LitElement {
  static override styles = [cashPayStyles];
  override render() {
    const none = () => {};
    return cashPay({
      feedback: new AmountFeedback(this),
      root: this.renderRoot,
      short: false,
      billName: "Bill 1",
      due: "80.52",
      tendered: "",
      typed: false,
      change: null,
      error: "",
      refusal: "Something went wrong",
      compactKeys: true,
      crowded: false,
      recovery: nothing,
      notices: [],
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
  const line = (await formMessageOf(footer.querySelector("wt-form-actions")!))!;
  const button = footer.querySelector("[data-pay-continue]")!.getBoundingClientRect();
  expect(line.getBoundingClientRect().left).toBeCloseTo(button.left, 0);
  expect(line.getBoundingClientRect().right).toBeCloseTo(button.right, 0);
});

/** Edges of the tiles, the change, the typed field and the keypad's keys, as frame ah 3 draws them. */
async function cashColumn(el: TillBillPayDialog) {
  const seen = reads(el);
  await openCash(el, seen);
  await pressCashKeys(el, ["1", "0", "0"]);
  const box = (node: Element) => node.getBoundingClientRect();
  const tiles = [...root(el).querySelectorAll("[data-cash-tile]")].map(box);
  const keys = [...find(el, "till-numeric-pad")!.shadowRoot!.querySelectorAll("[data-key]")].map(
    box,
  );
  const edges = (boxes: DOMRect[]) => ({
    left: Math.min(...boxes.map((each) => each.left)),
    right: Math.max(...boxes.map((each) => each.right)),
  });
  return {
    tiles: edges(tiles),
    change: edges([box(find(el, "[data-cash-change]")!)]),
    typed: edges([box(cashField(el))]),
    keys: edges(keys),
    keyWidth: keys[0]!.width,
  };
}

it("lines the keypad's keys and the typed amount up with the tiles on a phone", async () => {
  await page.viewport(390, 844);
  onTestFinished(() => page.viewport(414, 896));
  const column = await cashColumn(await mount());

  expect(column.tiles).toEqual({ left: 12, right: 378 });
  expect(column.change).toEqual(column.tiles);
  expect(column.typed).toEqual(column.tiles);
  expect(column.keys).toEqual(column.tiles);
  expect(column.keyWidth).toBe(118);
});

it("keeps the cash column a phone's width in the middle of a till's screen", async () => {
  await page.viewport(1024, 768);
  onTestFinished(() => page.viewport(414, 896));
  const column = await cashColumn(await mount());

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
  expect.soft(getComputedStyle(change).fontSize).toBe("14px");
  expect(getComputedStyle(part(tile(el, "€90")!, "label")).fontSize).toBe("16px");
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
    "The bill changed.",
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

it("offers a newly needed separate receipt in confirmation, starting on Part payment", async () => {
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
  expect(el.shadowRoot!.querySelector("wt-dialog")!.heading).toBe("Pay · Table 4");

  expect(
    segmentedButton(
      el.shadowRoot!,
      "[data-pay-own-receipt] wt-segmented-control",
      "part",
    )!.getAttribute("aria-checked"),
  ).toBe("true");
  const take = find<HTMLElement & { disabled: boolean }>(el, "[data-pay-confirm]")!;
  expect(take.disabled).toBe(false);
  take.click();
  await el.updateComplete;
  expect(taken).toEqual([{}]);
});

it("takes cash with change on one press with tips on, asking about no tip", async () => {
  const el = await mount();
  const seen = reads(el);
  const taken = confirms(el);
  const checks = previews(el);
  await openCash(el, seen);
  await chooseCash(el, seen, "€90", cashFigure("80.52", "9.48"));
  const quote = el.checkedQuote;
  expect(quote!.request.asked.pay).toEqual({ method: "cash", tendered: "90.00" });

  foot(el).click();
  await el.updateComplete;
  expect(taken).toEqual([{ quote }]);
  expect(checks).toEqual([]);
  expect(find(el, "[data-pay-confirm]")).toBeNull();
});

it("takes exact cash on one press with tips on, there being no change to leave", async () => {
  const el = await mount();
  const seen = reads(el);
  const taken = confirms(el);
  await openCash(el, seen);
  await chooseCash(el, seen, t("bill_pay.cash_exact"), cashFigure("80.52", "0.00"));

  foot(el).click();
  await el.updateComplete;
  expect(taken).toEqual([{ quote: el.checkedQuote }]);
});

describe("in a phone's font", () => {
  let phoneFont: FontFace;
  beforeAll(async () => {
    phoneFont = await loadPhoneFont();
  });
  afterAll(() => {
    document.fonts.delete(phoneFont);
  });

  it("turns Cash's keys compact when full-size ones would end under the foot, and keeps them so when the notice clears, until Cash closes", async () => {
    setLocale("es-ES");
    await page.viewport(390, 760);
    onTestFinished(() => page.viewport(414, 896));
    const el = await mount({ handheld: true });
    el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
    el.balance = { ...el.balance!, reserved: "20.00", outstanding: "60.52" };
    await el.updateComplete;
    await typeCash(el, true);
    expect(find(el, "[data-cash-pay] [data-pay-reserved]")).not.toBeNull();
    await expect.poll(() => padShape(el).map(({ height }) => height)).toEqual(Array(12).fill(46));
    await settled(el);
    expect(lowestKey(el)).toBeLessThanOrEqual(footTop(el));
    expect(find(el, ".cash-pay")!.hasAttribute("data-crowded")).toBe(false);
    const compact = padShape(el);

    el.balance = { ...el.balance!, reserved: "0.00", outstanding: "80.52" };
    await settled(el);
    expect(find(el, "[data-cash-pay] [data-pay-reserved]")).toBeNull();
    expect(padShape(el)).toEqual(compact);

    find(el, "[data-cash-pay] wt-top-bar")!.dispatchEvent(
      new CustomEvent("wt-back", { bubbles: true, composed: true }),
    );
    await el.updateComplete;
    expect(find(el, "[data-cash-pay]")).toBeNull();
    find(el, "[data-quiet-pay-cash]")!.click();
    await settled(el);

    expect(Math.min(...keyBoxes(el).map(({ height }) => height))).toBeGreaterThanOrEqual(62);
  });

  it.each([
    [390, 667, false],
    [390, 667, true],
    [375, 667, false],
    [375, 667, true],
  ])(
    "keeps every key above the foot at %i×%i under money held for a card payment in progress (short cash: %s)",
    async (width, height, short) => {
      await page.viewport(width, height);
      onTestFinished(() => page.viewport(414, 896));
      const el = await mount({ handheld: true });
      el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
      el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
      el.balance = { ...el.balance!, reserved: "20.00", outstanding: "60.52" };
      await el.updateComplete;
      await typeCash(el, short);
      expect(find(el, "[data-cash-pay] [data-pay-reserved]")).not.toBeNull();

      await settled(el);
      expect(lowestKey(el)).toBeLessThanOrEqual(footTop(el));
    },
  );

  const sideways360 = [740, 640].flatMap((width) =>
    (["en", "es-ES"] as const).map((locale) => [width, locale] as const),
  );

  it.each(sideways360)(
    "shows the short-cash message and every key above the foot at %i×360 (%s)",
    async (width, locale) => {
      setLocale(locale);
      await page.viewport(width, 360);
      onTestFinished(() => page.viewport(414, 896));
      const el = await mount();
      el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
      await typeCash(el, true);
      await settled(el);

      const message = cashField(el).shadowRoot!.querySelector("[data-error]")!;
      expect(text(message)).toBe(t("bill_pay.tendered_short"));
      expect(message.getBoundingClientRect().bottom).toBeLessThanOrEqual(footTop(el));
      expect(lowestKey(el)).toBeLessThanOrEqual(footTop(el));
    },
  );

  it.each(sideways360)(
    "keeps the foot's buttons in place, and every key and the change in reach above the foot, at %i×360 when the box says the bill changed (%s)",
    async (width, locale) => {
      setLocale(locale);
      await page.viewport(width, 360);
      onTestFinished(() => page.viewport(414, 896));
      const el = await mount();
      el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
      await typeCash(el, false);
      await settled(el);
      const buttonsAt = cashFootButtonTops(el);
      el.refusal = { code: "bill.allocation_changed" };
      await settled(el);

      expect(
        find<HTMLElement & { error: string }>(el, "[data-cash-pay] wt-form-actions")!.error,
      ).toBe(t("bill_pay.cash_bill_changed"));
      await expectCashRoomGivenUp(el, buttonsAt);
    },
  );

  it.each(
    sideways360.flatMap(([width, locale]) =>
      [false, true].map((short) => [width, locale, short] as const),
    ),
  )(
    "shows the clock's long refusal whole above the foot's buttons at %i×360, which stay put, with every key and the change in reach above the foot (%s, short cash: %s)",
    async (width, locale, short) => {
      setLocale(locale);
      await page.viewport(width, 360);
      onTestFinished(() => page.viewport(414, 896));
      const el = await mount();
      el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
      await typeCash(el, short);
      await settled(el);
      const buttonsAt = cashFootButtonTops(el);
      el.refusal = chargedClockRefusal;
      await settled(el);

      const message = (await cashLine(el))!;
      expect(message.getAttribute("role")).toBe("alert");
      expect(text(message)).toBe(refusalText(chargedClockRefusal, { billPayment: true }));
      expect(message.checkVisibility()).toBe(true);
      expect(message.scrollHeight).toBeLessThanOrEqual(message.clientHeight);
      expect(message.getBoundingClientRect().top).toBeGreaterThanOrEqual(topBarBottom(el));
      const buttonTop = Math.min(...cashFootButtonTops(el));
      expect(message.getBoundingClientRect().bottom).toBeLessThanOrEqual(buttonTop);
      await expectCashRoomGivenUp(el, buttonsAt);
      await expectEveryKeyReachable(el);
      if (short) {
        const shortMessage = cashField(el).shadowRoot!.querySelector("[data-error]")!;
        shortMessage.scrollIntoView({ block: "nearest" });
        await expect
          .poll(() => shortMessage.getBoundingClientRect().bottom)
          .toBeLessThanOrEqual(footTop(el) + 0.5);
      }
    },
  );

  it.each(sideways360)(
    "keeps every key above the foot at %i×360 under money held for a card, and scrolls the short-cash message into view above a foot that stays put (%s)",
    async (width, locale) => {
      setLocale(locale);
      await page.viewport(width, 360);
      onTestFinished(() => page.viewport(414, 896));
      const el = await mount({ handheld: true });
      el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
      el.balance = { ...el.balance!, reserved: "20.00", outstanding: "60.52" };
      await el.updateComplete;
      await typeCash(el, true);
      await settled(el);

      expect(find(el, "[data-cash-pay] [data-pay-reserved]")).not.toBeNull();
      expect(lowestKey(el)).toBeLessThanOrEqual(footTop(el));
      const message = cashField(el).shadowRoot!.querySelector("[data-error]")!;
      expect(text(message)).toBe(t("bill_pay.tendered_short"));
      // The notice pushes the field down, so the message starts under the foot.
      expect(message.getBoundingClientRect().bottom).toBeGreaterThan(footTop(el));
      const footAt = footTop(el);
      message.scrollIntoView({ block: "nearest" });
      await expect
        .poll(() => message.getBoundingClientRect().bottom)
        .toBeLessThanOrEqual(footTop(el) + 0.5);
      expect(footTop(el)).toBe(footAt);
    },
  );

  it.each([
    [760, 360],
    [800, 360],
  ])(
    "fits Cash again when a phone at %i×%i turns upright, every key above the foot, in Spanish under money held, short cash and the clock's long refusal",
    async (width, height) => {
      setLocale("es-ES");
      await page.viewport(width, height);
      onTestFinished(() => page.viewport(414, 896));
      const el = await mount({ handheld: true });
      el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
      el.balance = { ...el.balance!, reserved: "20.00", outstanding: "60.52" };
      await el.updateComplete;
      await typeCash(el, true);
      el.refusal = chargedClockRefusal;
      await settled(el);
      expect(find(el, ".cash-pay")!.hasAttribute("data-crowded")).toBe(true);

      await page.viewport(height, width);
      await settled(el);

      expect(lowestKey(el)).toBeLessThanOrEqual(footTop(el));
    },
  );

  it("reports no ResizeObserver loop while Cash fits itself to a phone turning and a till", async () => {
    setLocale("es-ES");
    await page.viewport(414, 896);
    onTestFinished(() => page.viewport(414, 896));
    const el = await mount({ handheld: true });
    el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
    el.balance = { ...el.balance!, reserved: "20.00", outstanding: "60.52" };
    await el.updateComplete;
    await typeCash(el, true);
    el.refusal = chargedClockRefusal;
    const errors: string[] = [];
    const record = (event: ErrorEvent) => errors.push(event.message);
    addEventListener("error", record);
    onTestFinished(() => removeEventListener("error", record));
    for (const [width, height] of [
      [390, 760],
      [760, 360],
      [360, 760],
      [640, 360],
      [390, 667],
      [768, 1024],
      [800, 360],
    ] as const) {
      await page.viewport(width, height);
      await settled(el);
      expect(errors, `${width}×${height}`).toEqual([]);
    }
  });

  it("goes back to full-size keys when the screen grows to fit them", async () => {
    setLocale("es-ES");
    await page.viewport(390, 760);
    onTestFinished(() => page.viewport(414, 896));
    const el = await mount({ handheld: true });
    el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
    el.balance = { ...el.balance!, reserved: "20.00", outstanding: "60.52" };
    await el.updateComplete;
    await typeCash(el, true);
    await settled(el);
    expect(keyBoxes(el).map(({ height }) => height)).toEqual(Array(12).fill(46));

    await page.viewport(768, 1024);
    await settled(el);

    expect(Math.min(...keyBoxes(el).map(({ height }) => height))).toBeGreaterThanOrEqual(62);
    expect(lowestKey(el)).toBeLessThanOrEqual(footTop(el));
  });

  it("takes one step at a time when the screen resizes as Cash redraws: compact keys where they fit, never the tighter figures", async () => {
    setLocale("es-ES");
    await page.viewport(390, 761);
    onTestFinished(() => page.viewport(414, 896));
    const el = await mount({ handheld: true });
    el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
    await typeCash(el, true);
    await settled(el);
    expect(Math.min(...keyBoxes(el).map(({ height }) => height))).toBeGreaterThanOrEqual(62);

    el.balance = { ...el.balance!, reserved: "20.00", outstanding: "60.52" };
    window.dispatchEvent(new Event("resize"));
    await page.viewport(390, 760);
    await settled(el);

    expect(find(el, "[data-cash-pay] [data-pay-reserved]")).not.toBeNull();
    expect(keyBoxes(el).map(({ height }) => height)).toEqual(Array(12).fill(46));
    expect(find(el, ".cash-pay")!.hasAttribute("data-crowded")).toBe(false);
    expect(lowestKey(el)).toBeLessThanOrEqual(footTop(el));
  });

  it.each([["80.52"], ["1234.56"]])(
    "fits each Spanish tile's words on one line, four across at 375 px wide, for a bill of %s",
    async (total) => {
      setLocale("es-ES");
      await page.viewport(375, 667);
      onTestFinished(() => page.viewport(414, 896));
      const el = await mount({
        balance: {
          workingOrderId: "wo-4",
          revision: 0,
          status: "open",
          total,
          received: "0.00",
          reserved: "0.00",
          outstanding: total,
          tips: "0.00",
          payments: [],
        },
      });
      el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
      const seen = reads(el);
      await expect.poll(() => seen.length).toBeGreaterThan(0);
      await answer(el, seen.at(-1)!, { preview: cardFigure(total, "0.00") });
      find(el, "[data-quiet-pay-cash]")!.click();
      await el.updateComplete;
      const tiles = [...root(el).querySelectorAll<HTMLElement>("[data-cash-tile]")];

      expect(tiles).toHaveLength(4);
      expect(new Set(tiles.map((tile) => tile.getBoundingClientRect().top)).size).toBe(1);
      for (const tile of tiles) {
        const label = tile.shadowRoot!.querySelector<HTMLElement>('[part~="label"]')!;
        expect(getComputedStyle(label).fontFamily).toBe(PHONE_FONT);
        const words = document.createRange();
        words.selectNodeContents(label);
        expect([label.textContent, words.getClientRects().length]).toEqual([label.textContent, 1]);
      }
    },
  );

  /** The change panel, and the lines its label takes, as drawn without scrolling. */
  const changeShown = (el: TillBillPayDialog) => {
    const change = find(el, "[data-cash-change]")!;
    const label = change.querySelector("span")!;
    return {
      top: change.getBoundingClientRect().top,
      bottom: change.getBoundingClientRect().bottom,
      labelLines: new Set(textRects(label).map((line) => Math.round(line.top))).size,
    };
  };
  const bodyScrolled = (el: TillBillPayDialog) =>
    find(el, "[data-cash-pay]")!.shadowRoot!.querySelector(".body")!.scrollTop;

  it.each(
    (
      [
        [667, 375],
        [640, 360],
        [568, 320],
      ] as const
    ).flatMap(([width, height]) =>
      ["en", "es-ES"].flatMap((locale) =>
        [false, true].map((changed) => [width, height, locale, changed] as const),
      ),
    ),
  )(
    "shows the whole change, its label on one line, above the foot at %i×%i in %s, without scrolling unless the bill changed, when the foot's buttons stay put and every key and the change are in reach (bill changed: %s)",
    async (width, height, locale, changed) => {
      setLocale(locale);
      await page.viewport(width, height);
      onTestFinished(() => page.viewport(414, 896));
      const el = await mount();
      el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
      await typeCash(el, false);
      await settled(el);
      const buttonsAt = cashFootButtonTops(el);
      if (changed) {
        const figure = cashFigure("85.52", "14.48");
        el.checkedQuote = { ...el.checkedQuote!, preview: figure, cash: figure };
        el.refusal = { code: "bill.allocation_changed" };
        await el.updateComplete;
        expect(
          find<HTMLElement & { error: string }>(el, "[data-cash-pay] wt-form-actions")!.error,
        ).toBe(t("bill_pay.cash_bill_changed"));
      }
      expect(giveBack(el)).toBe(
        `${t("bill_pay.change")} ${money(changed ? "14.48" : "19.48")}`.replace(/\s+/g, " "),
      );
      const label = find(el, "[data-cash-change] span")!;
      expect(getComputedStyle(label).fontFamily).toBe(PHONE_FONT);

      if (changed) {
        await settled(el);
        await expectCashRoomGivenUp(el, buttonsAt);
        expect(changeShown(el).labelLines).toBe(1);
        return;
      }
      expect(bodyScrolled(el)).toBe(0);
      const change = changeShown(el);
      expect(change.top).toBeGreaterThanOrEqual(topBarBottom(el));
      expect(change.bottom).toBeLessThanOrEqual(footTop(el));
      expect(change.labelLines).toBe(1);
      // 568×320 is too short for the keys.
      if (width !== 568) expect(lowestKey(el)).toBeLessThanOrEqual(footTop(el));
    },
  );
});

it.each([
  [390, 844],
  [360, 640],
  [844, 390],
  [1024, 768],
  [1280, 800],
])("keeps the number keys still after a late decline at %i by %i", async (width, height) => {
  await page.viewport(width, height);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount({
    handheld: width !== 1280,
    takesReaderCard: true,
    takesCash: true,
    cardReader: "stripe_terminal",
  });
  const first = { change: null, paymentId: "p1", pending: "20.00" };
  el.taken = first;
  el.balance = { ...el.balance!, reserved: "20.00", outstanding: "60.52" };
  await el.updateComplete;
  if (el.handheld) find(el, "[data-pay-next]")!.click();
  await el.updateComplete;
  await openAmount(el);
  find(el, "till-numeric-pad")!.focus();
  await userEvent.keyboard("12");
  await el.updateComplete;
  expect(find(el, 'wt-price-input[name="amount"]')).toHaveProperty("value", "12");
  const top = () => keyBoxes(el).map((key) => key.top);
  expect(find(el, "[data-pay-uncertain]")).not.toBeNull();
  await new Promise(requestAnimationFrame);
  const before = top();
  const message = t("bill_pay.late_not_charged").replace("{amount}", money("20.00"));
  if (el.handheld) {
    el.taken = null;
    el.notice = { message, tone: "refusal", lateDecline: true };
    el.cardEnded(first, false);
  }
  const declined = cardPaymentOf({
    id: "p1",
    state: "declined",
    applied: "20.00",
    receivedAt: null,
  });
  el.balance = { ...el.balance!, reserved: "0.00", outstanding: "80.52", payments: [declined] };
  await el.updateComplete;
  expect(find(el, "[data-pay-uncertain]")).toBeNull();
  await new Promise(requestAnimationFrame);
  expect(top()).toEqual(before);
  expect(find(el, "till-numeric-pad")!.matches(":focus-within")).toBe(true);
  expect(find(el, 'wt-price-input[name="amount"]')).toHaveProperty("value", "12");
  expect(find(el, ".amount-pay-figures .form-message")?.textContent?.trim()).toBe(message);
  await userEvent.keyboard("3");
  await new Promise(requestAnimationFrame);
  expect(top()).toEqual(before);
  expect(find(el, 'wt-price-input[name="amount"]')).toHaveProperty("value", "123");
});

it("checks a blank contribution on Pay before advancing and clears that check on Back", async () => {
  const el = await mount({ tipsEnabled: true });
  await openAmount(el);
  const pay = find(el, "[data-amount-continue]")!;
  expect(pay).toHaveProperty("disabled", false);
  pay.click();
  await el.updateComplete;
  expect(find(el, 'wt-price-input[name="amount"]')).toHaveProperty("error", EMPTY_REQUIRED);
  expect(pay).toHaveProperty("disabled", true);
  find(el, "[data-amount-pay] wt-top-bar")!.dispatchEvent(
    new CustomEvent("wt-back", { bubbles: true, composed: true }),
  );
  await el.updateComplete;
  find(el, "[data-quiet-pay-tip]")!.click();
  await el.updateComplete;
  const tip = find(el, "[name=cardTip]")!;
  await userEvent.fill(tip.shadowRoot!.querySelector("input")!, "0.001");
  expect(tip).toHaveProperty("error", "");
});

it("keeps an ordinary amount blocked until the meal balance arrives", async () => {
  const el = await mount({ balance: null });
  await openAmount(el);
  await pressCashKeys(el, ["1", "0"]);
  expect(find(el, "[data-amount-continue]")).toHaveProperty("disabled", true);
});
