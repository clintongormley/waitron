import { render } from "lit";
import { pendingRows } from "./bill-payments-list.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { formatMoney } from "@waitron/shared";
import { EMPTY_REQUIRED, setHelpMode, type WtButton } from "@waitron/ui";
import {
  cleanupWidgets,
  measured,
  menuOpen,
  expectNoA11yViolations,
  focusThroughTurns,
  loadPhoneFont,
  mountWidget,
  pageAt,
  quantityButton,
  PHONE_FONT,
  resetPage,
  segmentedButton,
  segmentedButtons,
  tokenColour,
} from "./test-helpers.js";
import { es } from "../i18n/strings.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { rememberOtherCardMachine } from "../state/local-storage.js";
import "./bill-pay-dialog.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import type { WtFormActions } from "@waitron/ui";
import { pendingCard, ungroupedItemsBill } from "../../test/bill-pay-fixtures.js";
import {
  guestsStillToPay,
  payDishCheckbox,
  payDishRow,
  payDishStepper,
  splitAmong,
} from "../../test/bill-pay-app.js";
import {
  BAR_PRINTER,
  roleOf,
  SECOND_READER,
  THIRD_READER,
  twoReaderEquipment as equipmentWith,
} from "../../test/pay-equipment-fixtures.js";
import type { PayLine, PayRequest, TillBillPayDialog } from "./bill-pay-dialog.js";
import { readTablePayQuote, type TablePayQuoteRequest } from "../state/table-pay-quote.js";
import { TillApi } from "../api/client.js";
import type {
  AllocationPreview,
  BillBalance,
  BillPaymentView,
  BillRefundView,
} from "../api/payments-api.js";
import { refundNoticeOf } from "../screens/refund-outcome.js";
import type { BillRefunding } from "../state/till-app-types.js";
import { pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";

usePressClock();

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

function balanceOf(over: Partial<BillBalance> = {}): BillBalance {
  return {
    workingOrderId: "wo-4",
    revision: 0,
    status: "open",
    total: "120.00",
    received: "0.00",
    reserved: "0.00",
    outstanding: "120.00",
    tips: "0.00",
    payments: [],
    ...over,
  };
}

const mainDish: PayLine = {
  lineNo: 1,
  lineId: "line-1",
  name: "Paella",
  quantity: "1",
  total: "35.00",
  unitTotal: null,
};
const beers: PayLine = {
  lineNo: 2,
  lineId: "line-2",
  name: "Beer",
  quantity: "3",
  total: "9.00",
  unitTotal: "3.00",
};
const tiramisu: PayLine = {
  lineNo: 3,
  lineId: "line-3",
  name: "Tiramisu",
  quantity: "1",
  total: "6.00",
  unitTotal: null,
};
const lines = [mainDish, beers, tiramisu];

async function mount(over: Partial<TillBillPayDialog> = {}) {
  const { el } = await mountWidget<TillBillPayDialog>("till-bill-pay-dialog", {
    balance: balanceOf(),
    lines,
    way: "items",
    ...over,
  });
  return el;
}

const root = (el: TillBillPayDialog) => el.shadowRoot!;
const text = (node: Element | ShadowRoot | null) =>
  (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const money = (amount: string) => formatMoney(amount, currentLocale());
const SENDS_ELSEWHERE = /Check card payments|dashboard/i;
async function showCardQuote(el: TillBillPayDialog, amount: string): Promise<TablePayQuoteRequest> {
  const reads = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
  el.quoteContext = "table bill";
  await expect.poll(() => reads.length).toBe(1);
  const request = reads[0]!;
  el.checkedQuote = {
    request,
    preview: { kind: "allocated", applied: amount, charged: amount, tip: "0.00", change: null },
    cash: null,
    refusal: null,
    revisions: {},
  };
  await el.updateComplete;
  pastEarlyPress();
  return request;
}

it("starts full-screen Pay and charges the amount checked before the press", async () => {
  await page.viewport(390, 844);
  const el = await mount({
    quiet: true,
    way: "whole",
    tableName: "Table 4",
    cardReader: "simulator",
    fixedReader: { name: t("card.instant_simulator") },
  });
  const amount = root(el).querySelector("[data-quiet-pay-amount]")!;
  expect(text(amount)).toBe(money("120.00"));
  expect(getComputedStyle(amount).fontSize).toBe("42px");
  const panel = root(el).querySelector("[data-quiet-pay]")!.getBoundingClientRect();
  expect([panel.width, panel.height]).toEqual([390, 844]);
  expect(root(el).querySelector('input[name="method"]')).toBeNull();
  const previews = capture<PayRequest>(el, "bill-pay-preview");
  const payments = capture(el, "bill-pay-confirm");
  const request = await showCardQuote(el, "117.00");
  expect(request.asked).toEqual({
    choice: { kind: "whole" },
    pay: { method: "card" },
    card: { entry: "reader" },
  });
  expect(payments).toEqual([]);
  const charge = root(el).querySelector("[data-quiet-pay-card]")!;
  const way = root(el).querySelector('[data-quiet-pay-way="whole"]')!;
  expect
    .soft(getComputedStyle(way.shadowRoot!.querySelector('[part="label"]')!).fontSize)
    .toBe("16px");
  expect(getComputedStyle(charge.shadowRoot!.querySelector("button")!).fontSize).toBe("16px");
  expect(text(charge)).toBe(`Charge ${money("117.00")}`);
  pastEarlyPress();
  await userEvent.click(charge);
  expect(previews).toEqual([]);
  expect(payments).toEqual([]);
  await click(el, "[data-demo-reader-cancel]");
  expect(text(root(el).querySelector("[data-quiet-pay-card]"))).toBe(`Charge ${money("117.00")}`);
  expect(payments).toEqual([]);
  await click(el, "[data-quiet-pay-card]");
  await click(el, "[data-demo-reader-captured]");
  expect(payments).toEqual([{ quote: el.checkedQuote, simulationOutcome: "captured" }]);
});

it.each([
  [390, 844],
  [1024, 768],
])(
  "draws a refusal in full-screen Pay's foot, under its top line, 12 px above Charge, which stays where it was (%ipx)",
  async (width, height) => {
    await page.viewport(width, height);
    onTestFinished(() => page.viewport(414, 896));
    const el = await mount({
      quiet: true,
      way: "whole",
      tableName: "Table 4",
      cardReader: "simulator",
      fixedReader: { name: t("card.instant_simulator") },
    });
    await showCardQuote(el, "120.00");
    const bar = root(el).querySelector("wt-foot-button-bar")!;
    const charge = root(el).querySelector("[data-quiet-pay-card]")!;
    const chargeAt = charge.getBoundingClientRect().top;

    el.refusal = { code: "bill.nothing_outstanding" };
    await el.updateComplete;
    const row = root(el).querySelector<WtFormActions>("wt-form-actions")!;
    const line = (await formMessageOf(row))!;
    expect(text(line)).toBe(codeMessage("bill.nothing_outstanding"));
    const foot = bar.shadowRoot!.querySelector("footer")!.getBoundingClientRect();
    const box = line.getBoundingClientRect();
    expect(box.top, "the line under the foot's top line").toBeGreaterThan(foot.top);
    expect(box.top - foot.top).toBe(11);
    expect(charge.getBoundingClientRect().top - box.bottom).toBe(12);
    expect(charge.getBoundingClientRect().top).toBe(chargeAt);

    el.refusal = null;
    await el.updateComplete;
    expect(await formMessageOf(row)).toBeNull();
    expect(charge.getBoundingClientRect().top).toBe(chargeAt);
  },
);

it("keeps the order inset from opening Pay through the payment result", async () => {
  const el = await mount({ quiet: true, way: "whole", panelInset: 120 });
  const panel = root(el).querySelector("wt-dialog")!;
  expect(panel.fullScreen).toBe(true);
  expect(panel.panelInset).toBe(120);

  await click(el, "[data-quiet-pay-cash]");
  el.taken = { change: "0.00" };
  await el.updateComplete;
  expect(panel.fullScreen).toBe(false);
  expect(root(el).querySelector("[data-pay-taken]")).not.toBeNull();
  expect(panel.panelInset).toBe(120);
});

it("returns from the demo reader if the checked amount changes", async () => {
  const el = await mount({
    quiet: true,
    way: "whole",
    cardReader: "simulator",
    fixedReader: { name: t("card.instant_simulator") },
  });
  const payments = capture(el, "bill-pay-confirm");
  await showCardQuote(el, "117.00");
  await click(el, "[data-quiet-pay-card]");
  expect(root(el).querySelector("[data-demo-reader-captured]")).not.toBeNull();

  const quote = el.checkedQuote!;
  el.checkedQuote = {
    ...quote,
    preview: { ...quote.preview!, applied: "90.00", charged: "90.00" },
  };
  await el.updateComplete;

  expect(root(el).querySelector("[data-demo-reader-captured]")).toBeNull();
  expect(text(root(el).querySelector("[data-quiet-pay-card]"))).toBe(`Charge ${money("90.00")}`);
  expect(payments).toEqual([]);
});

it.each([false, true])("shows the sent card on wide Pay (Counter: %s)", async (counter) => {
  await page.viewport(1280, 800);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount({
    quiet: true,
    counter,
    way: "whole",
    billName: "Bill 1",
    credited: "The original bill was credited.",
    panelInset: 490,
    cardReader: "stripe_terminal",
    equipment: equipmentWith(SECOND_READER),
  });
  const payments = capture(el, "bill-pay-confirm");
  await showCardQuote(el, "117.00");
  await userEvent.click(root(el).querySelector("[data-quiet-pay-card]")!);
  expect(payments).toEqual([{ quote: el.checkedQuote, readerId: "r2" }]);
  el.busy = true;
  el.readerPaymentInFlight = true;
  await el.updateComplete;

  const waiting = root(el).querySelector("till-card-waiting");
  expect(waiting).not.toBeNull();
  await waiting!.updateComplete;
  expect(text(waiting!.shadowRoot!.querySelector("[data-pay-waiting-amount]"))).toBe(
    money("117.00"),
  );
  expect(text(waiting!.shadowRoot!.querySelector("[data-pay-waiting-reader]"))).toBe("Lector 2");
  expect(root(el).querySelector("wt-dialog")).toMatchObject({ fullScreen: true, panelInset: 490 });
  expect(root(el).querySelector("wt-top-bar")).toMatchObject({
    heading: "Whole bill",
    subtitle: "Bill 1",
  });
  expect(text(root(el).querySelector("[data-pay-credited]"))).toBe(
    "The original bill was credited.",
  );
  expect(root(el).querySelector("wt-button, [data-quiet-pay], till-pay-equipment")).toBeNull();
});

it("keeps Remove tip plain under the pointer and outlined on keyboard focus", async () => {
  await page.viewport(390, 844);
  onTestFinished(() => page.viewport(414, 896));
  const el = await mount({
    quiet: true,
    handheld: true,
    way: "whole",
    cardReader: "simulator",
    takesReaderCard: true,
  });
  await click(el, "[data-quiet-pay-tip]");
  await type(el, "cardTip", "12");
  await click(el, "[data-quiet-pay-tip]");

  const remove = root(el)
    .querySelector("[data-quiet-pay-tip]")!
    .shadowRoot!.querySelector("button")!;
  await userEvent.hover(remove);
  await expect.poll(() => remove.matches(":hover")).toBe(true);
  expect.soft(getComputedStyle(remove).borderColor).toBe("rgba(0, 0, 0, 0)");
  expect(getComputedStyle(remove).outlineStyle).toBe("none");

  root(el)
    .querySelector('[data-quiet-pay-way="whole"]')!
    .shadowRoot!.querySelector("button")!
    .focus();
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  expect(remove.matches(":focus-visible")).toBe(true);
  expect(getComputedStyle(remove).outlineStyle).toBe("solid");
});

it("chooses an amount, then opens the existing cash entry before taking the cash", async () => {
  const el = await mount({
    quiet: true,
    way: "whole",
    handheld: true,
    takesCash: true,
    takesReaderCard: true,
    cardReader: "simulator",
  });
  const previews = capture<PayRequest>(el, "bill-pay-preview");
  const taken = capture<{ quote?: { request: TablePayQuoteRequest } }>(el, "bill-pay-confirm");
  await click(el, '[data-quiet-pay-way="contribution"]');
  const input = root(el)
    .querySelector('wt-price-input[name="amount"]')!
    .shadowRoot!.querySelector("input")!;
  input.value = "40";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
  await click(el, "[data-amount-continue]");
  await click(el, "[data-quiet-pay-tip]");
  await type(el, "cardTip", "10");
  expect(text(root(el).querySelector("[data-quiet-pay-amount]"))).toBe(money("50.00"));
  await click(el, "[data-quiet-pay-cash]");
  expect(text(root(el).querySelector("[data-quiet-pay-amount]"))).toBe(money("40.00"));
  expect(root(el).querySelector("[data-quiet-pay-breakdown]")).toBeNull();
  expect(previews).toEqual([]);
  await type(el, "tendered", "50");
  await click(el, "[data-pay-continue]");
  expect(previews).toEqual([]);
  expect(taken.map(({ quote }) => quote?.request.asked)).toEqual([
    { choice: { kind: "contribution", amount: "40" }, pay: { method: "cash", tendered: "50" } },
  ]);
});

it("rounds a three-person share up to the next cent", async () => {
  const el = await mount({
    quiet: true,
    way: "share",
    cardReader: "simulator",
    balance: balanceOf({ total: "100.00", outstanding: "100.00" }),
  });
  await splitAmong(el, 3);
  expect(text(root(el).querySelector("[data-quiet-pay-amount]"))).toBe(money("33.34"));
  expect(text(root(el).querySelector("[data-quiet-pay-card]"))).toBe(`Charge ${money("33.34")}`);
});

it("does not charge when Enter ends editing the amount on opening Pay", async () => {
  const el = await mount({ quiet: true, way: "contribution", cardReader: "simulator" });
  await type(el, "amount", "40");
  const request = await showCardQuote(el, "40.00");
  expect(request.asked.choice).toEqual({ kind: "contribution", amount: "40" });
  const payments = capture(el, "bill-pay-confirm");
  field(el, "amount")!.shadowRoot!.querySelector("input")!.focus();
  await userEvent.keyboard("{Enter}");
  expect(payments).toEqual([]);
});

it("asks again when the bill changed while a payment action was busy", async () => {
  const el = await mount({ quiet: true, way: "whole", cardReader: "simulator" });
  await showCardQuote(el, "120.00");
  const reads = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => void vi.useRealTimers());

  el.busy = true;
  el.quoteContext = "changed bill";
  await el.updateComplete;
  await vi.runOnlyPendingTimersAsync();
  expect(reads).toEqual([]);

  el.busy = false;
  await el.updateComplete;
  await vi.runOnlyPendingTimersAsync();
  expect(reads).toMatchObject([{ context: "changed bill" }]);
});

it("ignores the previous quote while the next contribution is waiting to be checked", async () => {
  const el = await mount({ quiet: true, way: "contribution", cardReader: "simulator" });
  await type(el, "amount", "30");
  await showCardQuote(el, "30.00");
  const previous = el.checkedQuote!;
  el.checkedQuote = null;
  await el.updateComplete;
  const reads = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => void vi.useRealTimers());

  await type(el, "amount", "40");
  el.checkedQuote = previous;
  await el.updateComplete;
  const charge =
    root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-quiet-pay-card]")!;
  expect(charge.disabled).toBe(true);
  expect(text(charge)).toBe(`Charge ${money("40.00")}`);

  await vi.runOnlyPendingTimersAsync();
  expect(reads).toMatchObject([{ asked: { choice: { kind: "contribution", amount: "40" } } }]);
});

it("holds both tenders while checking a changed card tip", async () => {
  const el = await mount({
    quiet: true,
    way: "whole",
    cardReader: "simulator",
  });
  await showCardQuote(el, "120.00");
  const checked = el.checkedQuote!;
  el.checkedQuote = { ...checked, cash: checked.preview };
  await el.updateComplete;
  const tender = (method: "card" | "cash") =>
    root(el).querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-quiet-pay-${method}]`);
  expect(tender("card")?.disabled).toBe(false);
  expect(tender("cash")?.disabled).toBe(false);

  await click(el, "[data-quiet-pay-tip]");
  await type(el, "cardTip", "2");

  expect(tender("card")?.disabled).toBe(true);
  expect(tender("cash")?.disabled).toBe(true);
});

it("puts the keypad under a newly opened tip and explains an invalid tip on Pay", async () => {
  const el = await mount({
    quiet: true,
    way: "contribution",
    amount: "20",
    cardReader: "simulator",
  });
  await showCardQuote(el, "20.00");
  expect(button(el, "[data-quiet-pay-card]").disabled).toBe(false);
  await click(el, "[data-quiet-pay-tip]");
  await type(el, "cardTip", "0.001");

  const tip = field(el, "cardTip")!;
  expect.soft(tip.nextElementSibling?.localName).toBe("till-numeric-pad");
  const keyTop = () => tip.nextElementSibling!.getBoundingClientRect().top;
  await expect
    .element(root(el).querySelector<HTMLElement>("[data-quiet-pay]"))
    .toHaveAttribute("data-crowded");
  const before = keyTop();
  expect(tip.error).toBe("");
  expect(button(el, "[data-quiet-pay-card]").disabled).toBe(false);
  await click(el, "[data-quiet-pay-card]");
  expect(tip.error).toBe(t("bill_pay.tip_invalid"));
  expect(actions(el).error).toBe("");
  expect(tip.error).toMatch(/\.$/);
  expect(button(el, "[data-quiet-pay-card]").disabled).toBe(true);
  expect(button(el, "[data-quiet-pay-tip]").disabled).toBe(true);
  expect(button(el, "[data-clear-card-tip]").disabled).toBe(false);
  await measured();
  expect.soft(keyTop()).toBe(before);
  await type(el, "cardTip", "2");
  await measured();
  expect(keyTop()).toBe(before);
});

it("puts a refused tip above Charge when the full-screen tip editor is closed", async () => {
  const el = await mount({
    quiet: true,
    way: "whole",
    cardReader: "stripe_terminal",
    equipment: equipmentWith(SECOND_READER),
  });
  await click(el, "[data-quiet-pay-tip]");
  await type(el, "cardTip", "2");
  await click(el, "[data-quiet-pay-tip]");
  await showCardQuote(el, "122.00");
  const requests = capture(el, "bill-pay-confirm");
  await click(el, "[data-quiet-pay-card]");
  expect(requests).toHaveLength(1);
  el.refusal = { code: "management.request_invalid", field: "addedTip" };
  await el.updateComplete;

  expect(field(el, "cardTip")).toBeNull();
  expect(actions(el).error).toBe(codeMessage("management.request_invalid"));
});

it("keeps Other card machine from opening while the edited contribution is invalid", async () => {
  const el = await mount({ quiet: true, way: "contribution", amount: "20" });
  const otherCard = "[data-quiet-pay-manual]";
  expect(button(el, otherCard).disabled).toBe(false);
  await type(el, "amount", "0");
  expect(button(el, otherCard).disabled).toBe(false);
  await click(el, otherCard);
  expect(field(el, "amount")!.error).toBe(t("amount.invalid"));
  expect(button(el, otherCard).disabled).toBe(true);
  await type(el, "amount", "25");
  expect(button(el, otherCard).disabled).toBe(false);
});

it("takes the tip chosen in Pay to Other card machine and keeps it after a decline", async () => {
  const el = await mount({ quiet: true, way: "whole", handheld: true, takesManualCard: true });
  await click(el, "[data-quiet-pay-tip]");
  await type(el, "cardTip", "10");
  await showCardQuote(el, "130.00");
  el.checkedQuote = {
    ...el.checkedQuote!,
    preview: { ...el.checkedQuote!.preview!, applied: "120.00", tip: "10.00" },
  };
  await el.updateComplete;
  await click(el, "[data-quiet-pay-manual]");
  const amount = () => text(root(el).querySelector("[data-quiet-pay-amount]"));
  expect(amount()).toBe(money("130.00"));
  expect(text(root(el).querySelector('[slot="breakdown"]'))).toContain(money("10.00"));
  expect(field(el, "cardTip")).toBeNull();
  el.refusal = { code: "management.request_invalid", field: "addedTip" };
  await el.updateComplete;
  expect(actions(el).error).toBe(codeMessage("management.request_invalid"));
  el.refusal = null;
  await el.updateComplete;
  await click(el, "[data-other-card-declined]");
  expect(amount()).toBe(money("130.00"));
});

it("rechecks an unread Other card amount without recording a payment", async () => {
  const el = await mount({ quiet: true, way: "whole", handheld: true, takesManualCard: true });
  await showCardQuote(el, "120.00");
  const reads = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
  const confirmed = capture(el, "bill-pay-confirm");
  await click(el, "[data-quiet-pay-manual]");
  el.quoteContext = "updated bill";
  await expect.poll(() => reads.length).toBe(1);
  const request = reads[0]!;
  el.checkedQuote = {
    request,
    preview: null,
    cash: null,
    refusal: { code: "unread" },
    revisions: {},
  };
  await el.updateComplete;
  expect(root(el).querySelector("[data-first-read-retry]")).not.toBeNull();
  expect(button(el, "[data-pay-continue]").disabled).toBe(true);
  expect(button(el, "[data-other-card-declined]").disabled).toBe(false);
  el.retryQuote = vi.fn(async () => {});
  await click(el, "[data-first-read-retry]");
  expect(el.retryQuote).toHaveBeenCalledExactlyOnceWith(request);
  expect(reads).toEqual([request]);
  expect(button(el, "[data-pay-continue]").disabled).toBe(true);
  expect(confirmed).toEqual([]);
});

it("waits for the Other card amount without offering to record it", async () => {
  const el = await mount({ quiet: true, way: "whole", handheld: true, takesManualCard: true });
  await showCardQuote(el, "120.00");
  await click(el, "[data-quiet-pay-manual]");
  const quote = el.checkedQuote;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    el.checkedQuote = null;
    await el.updateComplete;
    const shape = () => root(el).querySelector(".field-loading wt-placeholder");
    expect(shape()).toBeNull();
    await vi.advanceTimersByTimeAsync(300);
    expect(shape()).not.toBeNull();
    await vi.advanceTimersByTimeAsync(4700);
    expect(root(el).querySelector('[data-stage="waiting"]')).not.toBeNull();
    const fields = root(el).querySelector(".other-card-fields")!.getBoundingClientRect();
    const placeholder = shape()!.getBoundingClientRect();
    expect(placeholder.bottom).toBeLessThan(fields.top);
    expect(placeholder.width).toBe(fields.width);
    expect(button(el, "[data-pay-continue]").disabled).toBe(true);
    el.checkedQuote = quote;
    await el.updateComplete;
    expect(shape()).toBeNull();
    expect(root(el).querySelector('[data-stage="waiting"]')).toBeNull();
    expect(text(root(el).querySelector("[data-quiet-pay-amount]"))).toBe(money("120.00"));
  } finally {
    vi.useRealTimers();
  }
});

it("shows the configured machines and goes back without recording a declined charge", async () => {
  const machines = [
    { id: "bar", name: "Bar terminal", paysInto: "other" },
    { id: "terrace", name: "Terrace terminal", paysInto: "connected_account" },
  ] as const;
  const el = await mount({ quiet: true, way: "whole", handheld: true, takesManualCard: true });
  el.otherCardMachines = machines;
  await showCardQuote(el, "120.00");
  const confirmed = capture(el, "bill-pay-confirm");
  await pageAt(390, 844);
  onTestFinished(resetPage);
  await click(el, "[data-quiet-pay-manual]");
  const record = root(el).querySelector<WtButton>("[data-pay-continue]")!;
  const decline = root(el).querySelector<WtButton>("[data-other-card-declined]")!;
  expect(decline.variant).toBe("secondary");
  const recordBox = record.getBoundingClientRect();
  const declineBox = decline.getBoundingClientRect();
  expect([declineBox.width, declineBox.height]).toEqual([recordBox.width, 52]);
  expect(declineBox.top).toBeGreaterThan(recordBox.bottom);
  const picker = root(el).querySelector<HTMLElementTagNameMap["wt-combobox"]>(
    'wt-combobox[name="otherCardMachineId"]',
  );
  pastEarlyPress();
  expect(record.disabled).toBe(false);
  await click(el, "[data-pay-continue]");
  expect(confirmed).toEqual([]);
  expect(picker!.error).toBe(EMPTY_REQUIRED);
  await expect.poll(() => root(el).activeElement).toBe(picker);
  expect(picker?.options.map(({ label }) => label)).toEqual(["Bar terminal", "Terrace terminal"]);
  await userEvent.click(picker!.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
  const popup = picker!.shadowRoot!.querySelector("#panel")!;
  expect(field(el, "externalRef")!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    popup.getBoundingClientRect().bottom,
  );
  await userEvent.keyboard("{Escape}");
  expect(picker!.style.marginBlockEnd).toBe("");
  expect(button(el, "[data-pay-continue]").disabled).toBe(true);
  await type(el, "externalRef", "0123");
  await click(el, "[data-other-card-declined]");
  expect(confirmed).toEqual([]);
  await click(el, "[data-quiet-pay-manual]");
  expect(field(el, "externalRef")?.value).toBe("");
  expect(button(el, "[data-pay-continue]").disabled).toBe(false);
});

it("a refusal that the bill changed after the terminal was charged leaves Other card machine with the message, and forgets the operation number", async () => {
  const el = await mount({ quiet: true, way: "whole", handheld: true, takesManualCard: true });
  await showCardQuote(el, "120.00");
  await click(el, "[data-quiet-pay-manual]");
  await type(el, "externalRef", "op-7");
  el.busy = true;
  await el.updateComplete;
  el.refusal = { code: "bill.allocation_changed", manualCard: true };
  el.busy = false;
  await el.updateComplete;

  expect(root(el).querySelector(".other-card-fields")).toBeNull();
  expect(actions(el).error).toBe(t("tender.owed_changed_manual_card"));
  const manual = button(el, "[data-quiet-pay-manual]");
  await expect.poll(() => manual.shadowRoot!.activeElement?.localName).toBe("button");

  await click(el, "[data-quiet-pay-manual]");
  expect(field(el, "externalRef")?.value).toBe("");
});

it("shows a reader's pick-up notice on Other card machine", async () => {
  const el = await mount({ quiet: true, way: "whole", handheld: true, takesManualCard: true });
  el.otherCardMachines = [{ id: "bar", name: "Bar terminal", paysInto: "other" }];
  await click(el, "[data-quiet-pay-manual]");
  const picked = t("equipment.picked_up").replace("{item}", "Lector 3");
  el.notice = { message: picked, tone: "info" };
  await el.updateComplete;
  expect(root(el).querySelector(".other-card-fields")).not.toBeNull();
  expect(text(root(el).querySelector("[data-pay-notice]"))).toBe(picked);
});

it("keeps the previous short charge above Other card machine's actions", async () => {
  const el = await mount({
    quiet: true,
    way: "whole",
    handheld: true,
    takesManualCard: true,
    balance: balanceOf({ captureWarning: { requestedAmount: "120.00", reportedAmount: "50.00" } }),
  });
  await click(el, "[data-quiet-pay-manual]");
  expect(text(root(el).querySelector(".other-card-actions .form-message"))).toContain(
    money("50.00"),
  );
});

it("links a refusal on Other card machine to the recovery page it names", async () => {
  const el = await mount({ quiet: true, way: "whole", handheld: true, takesManualCard: true });
  await click(el, "[data-quiet-pay-manual]");
  expect(root(el).querySelector("[data-recovery]")).toBeNull();

  el.refusal = { code: "sif.allocation_invalid", recoveryUrl: "/recovery/fiscal-conflict" };
  await el.updateComplete;

  expect(root(el).querySelector(".other-card-fields")).not.toBeNull();
  expect(root(el).querySelector("[data-recovery]")?.getAttribute("href")).toBe(
    "/recovery/fiscal-conflict",
  );
});

it("shows the only card machine with its label above the name and destination", async () => {
  const el = await mount({ quiet: true, way: "whole", handheld: true, takesManualCard: true });
  el.otherCardMachines = [{ id: "bar", name: "Bar terminal", paysInto: "other" }];
  await click(el, "[data-quiet-pay-manual]");
  const fields = root(el).querySelector(".other-card-fields")!;
  expect(fields.querySelector("wt-combobox")).toBeNull();
  const label = fields.querySelector(".other-card-machine > span")!;
  const name = fields.querySelector("strong")!;
  const destination = fields.querySelector(".other-card-machine-value > span")!;
  expect(text(label)).toBe(t("other_card.machine"));
  expect(text(name)).toBe("Bar terminal");
  expect(text(destination)).toBe("bank");
  expect(label.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    name.getBoundingClientRect().top,
  );
  expect(name.getBoundingClientRect().right).toBeLessThanOrEqual(
    destination.getBoundingClientRect().left,
  );
});

it("uses the venue's last machine on entry and requires a new pick if it disappears", async () => {
  const venue = "card-machine-test";
  onTestFinished(() => localStorage.removeItem(`waitron.otherCardMachine.${venue}`));
  const bank = { id: "bar", name: "Bar terminal", paysInto: "other" } as const;
  const terrace = {
    id: "terrace",
    name: "Terrace terminal",
    paysInto: "connected_account",
  } as const;
  const el = await mount({ quiet: true, way: "whole", handheld: true, takesManualCard: true });
  el.otherCardMachines = [bank, terrace];
  el.otherCardMachineVenue = venue;
  await el.updateComplete;
  rememberOtherCardMachine(venue, terrace.id);
  const picker = () => root(el).querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox")!;
  await click(el, "[data-quiet-pay-manual]");
  expect(picker().value).toBe(terrace.id);
  await type(el, "externalRef", "OP-17");
  el.refusal = { code: "management.request_invalid", field: "otherCardMachineId" };
  el.otherCardMachines = [bank];
  await el.updateComplete;
  expect(picker().value).toBe("");
  expect(picker().options.map(({ value }) => value)).toEqual([bank.id]);
  expect(field(el, "externalRef")?.value).toBe("OP-17");
  expect(button(el, "[data-pay-continue]").disabled).toBe(true);
});

it("records against the card machine picked after the box refused the machine", async () => {
  const bank = { id: "bar", name: "Bar terminal", paysInto: "other" } as const;
  const terrace = {
    id: "terrace",
    name: "Terrace terminal",
    paysInto: "connected_account",
  } as const;
  const el = await mount({ quiet: true, way: "whole", handheld: true, takesManualCard: true });
  el.otherCardMachines = [bank, terrace];
  const confirmed = capture(el, "bill-pay-confirm");
  await showCardQuote(el, "120.00");
  await click(el, "[data-quiet-pay-manual]");
  const picker = () => root(el).querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox")!;
  await type(el, "externalRef", "OP-18");
  el.refusal = { code: "management.request_invalid", field: "otherCardMachineId" };
  el.otherCardMachines = [bank, { ...terrace, id: "garden" }];
  await el.updateComplete;
  expect(button(el, "[data-pay-continue]").disabled).toBe(true);

  picker().dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: bank.id }, bubbles: true, composed: true }),
  );
  await el.updateComplete;

  expect(picker().value).toBe(bank.id);
  expect(button(el, "[data-pay-continue]").disabled).toBe(false);
  await click(el, "[data-pay-continue]");
  expect(confirmed).toEqual([
    expect.objectContaining({
      manualCard: { entry: "manual", externalRef: "OP-18", otherCardMachineId: bank.id },
    }),
  ]);
});

it.each([
  { choice: "Part payment", separate: false, receipt: {} },
  { choice: "Separate receipt", separate: true, receipt: { ownReceipt: true } },
])("records $choice on Other card machine", async ({ separate, receipt }) => {
  const el = await mount({
    quiet: true,
    counter: true,
    way: "contribution",
    amount: "30",
    ownReceiptOffered: true,
    takesManualCard: true,
  });
  const confirmed = capture(el, "bill-pay-confirm");
  const receiptBar = "[data-amount-receipt] wt-segmented-control";
  expect(segmentedButton(root(el), receiptBar, "part")?.getAttribute("aria-checked")).toBe("true");
  if (separate) {
    segmentedButton(root(el), receiptBar, "separate")!.click();
    await el.updateComplete;
  }
  await click(el, "[data-amount-continue]");
  await showCardQuote(el, "30.00");
  await click(el, "[data-quiet-pay-manual]");
  expect(button(el, "[data-pay-continue]").disabled).toBe(false);
  await click(el, "[data-pay-continue]");
  expect(confirmed).toEqual([
    {
      quote: el.checkedQuote,
      manualCard: { entry: "manual", externalProvider: "other" },
      ...receipt,
    },
  ]);
});

it("explains why recording waits when a Counter share now needs a receipt choice", async () => {
  const el = await mount({
    quiet: true,
    counter: true,
    way: "whole",
    ownReceiptOffered: true,
    takesManualCard: true,
  });
  await splitAmong(el, 1);
  await showCardQuote(el, "120.00");
  await click(el, "[data-quiet-pay-manual]");
  expect(button(el, "[data-pay-continue]").disabled).toBe(false);
  el.balance = balanceOf({ total: "130.00", outstanding: "130.00" });
  await el.updateComplete;
  expect(button(el, "[data-pay-continue]").disabled).toBe(true);
  expect(
    root(el).querySelector<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions")?.error,
  ).toBe(codeMessage("bill.allocation_changed"));
});

it.each([true, false])(
  "opens separate-machine entry from the main Card button (handheld: %s)",
  async (handheld) => {
    const el = await mount({
      quiet: true,
      way: "whole",
      handheld,
      cardReader: "none",
      takesReaderCard: false,
      takesCash: true,
      takesManualCard: true,
    });
    const card = button(el, "[data-quiet-pay-manual]");
    const cash = button(el, "[data-quiet-pay-cash]");
    expect(text(card)).toBe("Card");
    expect(card.getAttribute("variant")).toBe("primary");
    expect(card.slot).toBe("");
    expect(card.firstElementChild?.matches('wt-icon[name="pay-card"]')).toBe(true);
    expect(card.nextElementSibling).toBe(cash);
    expect(cash.getAttribute("variant")).toBe("secondary");

    el.busy = true;
    await el.updateComplete;
    await expect.poll(() => card.shadowRoot!.querySelector("wt-spinner") !== null).toBe(true);
    expect(card.firstElementChild).toBeNull();
    el.busy = false;
    await el.updateComplete;

    await click(el, "[data-quiet-pay-manual]");
    expect(field(el, "externalRef")).not.toBeNull();
  },
);

it.each([true, false])(
  "fills Cash when it is the only permitted tender (handheld: %s)",
  async (handheld) => {
    const el = await mount({
      quiet: true,
      way: "whole",
      handheld,
      cardReader: "none",
      takesReaderCard: false,
      takesCash: true,
      takesManualCard: false,
    });
    const cash = button(el, "[data-quiet-pay-cash]");
    expect(cash.getAttribute("variant")).toBe("primary");
    expect(cash.parentElement!.querySelectorAll("wt-button:not([slot])")).toHaveLength(1);
  },
);

it("checks the amount again after Remove tip before starting Charge", async () => {
  const el = await mount({
    quiet: true,
    way: "whole",
    cardReader: "simulator",
    fixedReader: { name: t("card.instant_simulator") },
  });
  const previews = capture<PayRequest>(el, "bill-pay-preview");
  const payments = capture(el, "bill-pay-confirm");
  await click(el, "[data-quiet-pay-tip]");
  await type(el, "cardTip", "12");
  expect(text(root(el).querySelector("[data-quiet-pay-amount]"))).toBe(money("132.00"));
  expect(
    text(
      root(el)
        .querySelector('[data-quiet-pay-way="whole"]')!
        .shadowRoot!.querySelector('[part="hint"]'),
    ),
  ).toBe(money("132.00"));
  expect(text(root(el).querySelector("[data-quiet-pay-breakdown] span"))).toContain(money("12.00"));
  await click(el, "[data-quiet-pay-tip]");
  const breakdown = root(el).querySelector("[data-quiet-pay-breakdown]")!;
  const quoteReads = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
  el.quoteContext = "table bill";
  await expect.poll(() => quoteReads.length).toBe(1);
  const withoutTip = {
    kind: "allocated" as const,
    applied: "120.00",
    charged: "120.00",
    tip: "0.00",
    change: null,
  };
  el.checkedQuote = {
    request: quoteReads[0]!,
    preview: { ...withoutTip, tip: "12.00", charged: "132.00" },
    cash: null,
    refusal: null,
    revisions: {},
  };
  await el.updateComplete;
  const charge = button(el, "[data-quiet-pay-card]");
  expect(text(charge)).toBe(`Charge ${money("132.00")}`);
  expect(charge.disabled).toBe(false);
  const lineButton = root(el).querySelector<HTMLElement>("[data-quiet-pay-tip]")!;
  expect(text(lineButton)).toBe("Remove tip");
  expect(lineButton.shadowRoot!.querySelector("button")!.hasAttribute("aria-expanded")).toBe(false);
  expect(root(el).querySelectorAll("[data-clear-card-tip]")).toHaveLength(0);
  await userEvent.click(lineButton);
  await el.updateComplete;
  expect(root(el).activeElement).toBe(lineButton);
  expect(root(el).querySelector('wt-price-input[name="cardTip"]')).toBeNull();
  expect(text(root(el).querySelector("[data-quiet-pay-amount]"))).toBe(money("120.00"));
  expect(text(breakdown)).toBe("Enter tip");
  expect(text(charge)).toBe(`Charge ${money("120.00")}`);
  expect(charge.disabled).toBe(true);
  expect(payments).toEqual([]);
  await expect.poll(() => quoteReads.length).toBe(2);
  const request = quoteReads[1]!;
  expect(request.asked).toEqual({
    choice: { kind: "whole" },
    pay: { method: "card" },
    card: { entry: "reader" },
  });
  const untippedQuote = { ...el.checkedQuote!, request, preview: withoutTip };
  el.checkedQuote = untippedQuote;
  await el.updateComplete;
  pastEarlyPress();
  await userEvent.click(charge);
  await click(el, "[data-demo-reader-captured]");
  expect(previews).toEqual([]);
  expect(payments).toEqual([{ quote: untippedQuote, simulationOutcome: "captured" }]);
});

/** The quiet Pay window choosing one line, quoted by a server whose reader preview refuses with
 * `refused` and whose other preview takes the line for 8.00. */
async function quotedWithReaderRefused(refused: { code: string; invoiceNumber?: string }) {
  const el = await mount({
    quiet: true,
    way: "items",
    cardReader: "simulator",
    balance: balanceOf({ total: "8.00", outstanding: "8.00" }),
  });
  const reads = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
  el.quoteContext = "table bill";
  await pick(el, "line", "1");
  await expect.poll(() => reads.at(-1)?.asked.choice.kind).toBe("items");
  const request = reads.at(-1)!;
  expect(request).toMatchObject({ card: true, cash: true, asked: { card: { entry: "reader" } } });
  const api = new TillApi();
  vi.spyOn(api, "previewItemPayment").mockImplementation(async (_, ask) =>
    ask.entry === "reader"
      ? Promise.reject(refused)
      : { total: "8.00", applied: "8.00", tip: "0.00", change: null, bill: ungroupedItemsBill },
  );
  const edit = {
    billId: "wo-4",
    editorId: null,
    editorName: null,
    editorVersion: 1,
    draftId: null,
    draftRevision: null,
  };
  el.checkedQuote = await readTablePayQuote(api, "wo-4", request, edit, {}, "table");
  await el.updateComplete;
  await click(el, "[data-items-continue]");
  return el;
}

it("keeps Cash for the chosen items when only the card reader's payment is refused", async () => {
  const el = await quotedWithReaderRefused({ code: "adjustment.no_longer_applies" });

  expect(button(el, "[data-quiet-pay-card]").disabled).toBe(true);
  expect(button(el, "[data-quiet-pay-cash]").disabled).toBe(false);
});

it.each([
  ["en", "Charge is not available while a refund on the advance payment A/12 is under way."],
  ["es", "No se puede usar Cobrar mientras siga en curso una devolución del pago a cuenta A/12."],
] as const)(
  "says in %s that only Charge waits for the advance's refund when Cash takes the chosen items",
  async (locale, message) => {
    setLocale(locale);
    try {
      const el = await quotedWithReaderRefused({
        code: "advance.correction_open",
        invoiceNumber: "A/12",
      });

      expect(button(el, "[data-quiet-pay-card]").disabled).toBe(true);
      expect(button(el, "[data-quiet-pay-cash]").disabled).toBe(false);
      expect(actions(el).error).toBe(message);
    } finally {
      setLocale("en");
    }
  },
);

it("says before a card is charged on another machine that an advance's refund stops the whole bill, and records none", async () => {
  const api = new TillApi();
  const refused = { code: "advance.correction_open", invoiceNumber: "A/12" };
  vi.spyOn(api, "previewBillPayment").mockRejectedValue(refused);
  const el = await mount({ quiet: true, way: "whole", handheld: true, takesManualCard: true });
  const reads = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
  el.quoteContext = "table bill";
  await click(el, "[data-quiet-pay-manual]");
  await expect.poll(() => reads.at(-1)?.asked.card?.entry).toBe("manual");
  const edit = {
    billId: "wo-4",
    editorId: null,
    editorName: null,
    editorVersion: 1,
    draftId: null,
    draftRevision: null,
  };

  el.checkedQuote = await readTablePayQuote(api, "wo-4", reads.at(-1)!, edit, {}, "table");
  await el.updateComplete;

  expect(actions(el).error).toBe(
    "This bill cannot be printed, paid or closed while a refund on the advance payment A/12 is under way.",
  );
  expect(button(el, "[data-pay-continue]").disabled).toBe(true);
});

it.each(["en", "es"] as const)("temporary balance explanation in %s", async (locale) => {
  setLocale(locale);
  try {
    const el = await mount({
      refunded: {
        state: "failed",
        amount: "5.00",
        method: "card",
        terminal: false,
        refusalReason: "provider_balance_unavailable",
      },
    });
    await el.updateComplete;
    const message = () => text(root(el).querySelector("[data-pay-refunded]"));
    expect(message()).toBe(
      `${t("bill_refund.failed").replace("{amount}", money("5.00"))} ${t("refund.provider_balance_unavailable")}`.replace(
        /\s+/g,
        " ",
      ),
    );
    el.refunded = { ...el.refunded!, refusalReason: undefined };
    await el.updateComplete;
    expect(message()).toBe(
      t("bill_refund.failed").replace("{amount}", money("5.00")).replace(/\s+/g, " "),
    );
    el.refunded = {
      ...el.refunded!,
      state: "pending",
      refusalReason: "provider_balance_unavailable",
    };
    await el.updateComplete;
    expect(message()).toBe(
      t("bill_refund.pending").replace("{amount}", money("5.00")).replace(/\s+/g, " "),
    );
  } finally {
    setLocale("en");
  }
});
const field = (el: TillBillPayDialog, name: string) =>
  root(el).querySelector<
    HTMLElement & {
      error: string;
      required: boolean;
      updateComplete: Promise<unknown>;
      value: string;
    }
  >(`:is(wt-input, wt-price-input)[name="${name}"]:not([data-cash-pay] *)`);
const actions = (el: TillBillPayDialog) =>
  root(el).querySelector<HTMLElement & { error: string }>("wt-form-actions")!;
const button = (el: TillBillPayDialog, selector: string) =>
  root(el).querySelector<HTMLElement & { disabled: boolean }>(selector)!;
const scope = (el: TillBillPayDialog) => text(root(el).querySelector("[data-pay-scope]"));
const offered = (el: TillBillPayDialog) =>
  [...root(el).querySelectorAll("wt-dish-pick-row")].map(({ quantity, label, amount }) => [
    quantity,
    label,
    amount,
  ]);
const stepCount = (el: TillBillPayDialog, lineNo: number) =>
  text(payDishStepper(el, lineNo).shadowRoot!.querySelector('[aria-live="polite"]'));

async function stepPayDish(el: TillBillPayDialog, lineNo: number, step: -1 | 1 = 1) {
  quantityButton(payDishStepper(el, lineNo), step).click();
  await el.updateComplete;
}

/** Chooses cash on the Cash screen's keypad and answers the box's read of it. */
async function typeCash(el: TillBillPayDialog, value: string): Promise<void> {
  const reads = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
  el.quoteContext ||= "table bill";
  const pad = root(el).querySelector("till-numeric-pad")!.shadowRoot!;
  for (const key of value) {
    pad.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
    await el.updateComplete;
  }
  await expect.poll(() => reads.length).toBeGreaterThan(0);
  el.checkedQuote = {
    request: reads.at(-1)!,
    preview: { kind: "allocated", applied: value, tip: "0.00", charged: null, change: "0.00" },
    cash: null,
    refusal: null,
    revisions: {},
  };
  await el.updateComplete;
}

async function type(el: TillBillPayDialog, name: string, value: string): Promise<void> {
  if (name === "tendered" && field(el, name) === null) return typeCash(el, value);
  const input = field(el, name)!.shadowRoot!.querySelector("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
}

async function click(el: TillBillPayDialog, selector: string): Promise<void> {
  button(el, selector).click();
  await el.updateComplete;
}

async function pick(el: TillBillPayDialog, name: string, value: string): Promise<void> {
  const input =
    name === "line"
      ? payDishCheckbox(el, Number(value))
      : root(el).querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`)!;
  input.click();
  await el.updateComplete;
}

function capture<T>(el: TillBillPayDialog, type: string): T[] {
  const seen: T[] = [];
  el.addEventListener(type, (event) => seen.push((event as CustomEvent<T>).detail));
  return seen;
}

/** Continue, answered as the app answers it: what was asked, and the server's preview of it. */
async function previewed(el: TillBillPayDialog, preview: AllocationPreview): Promise<PayRequest> {
  const asked = capture<PayRequest>(el, "bill-pay-preview");
  await click(el, "[data-pay-continue]");
  el.asked = asked.at(-1)!;
  el.preview = preview;
  await el.updateComplete;
  return asked.at(-1)!;
}

const cashPreview = (applied: string, change: string, tip = "0.00"): AllocationPreview => ({
  kind: "allocated",
  applied,
  tip,
  change,
  charged: null,
});

it.each([false, true])(
  "opens Whole bill at the right of the shared Pay choices (handheld %s)",
  async (handheld) => {
    const el = await mount({
      handheld,
      way: undefined,
      balance: balanceOf({ total: "30.00", outstanding: "30.00" }),
    });
    const ways = [...root(el).querySelectorAll<HTMLInputElement>('input[name="way"]')];
    expect(ways.map((way) => [way.value, way.checked])).toEqual([
      ["contribution", false],
      ["share", false],
      ["items", false],
      ["whole", true],
    ]);
    expect(field(el, "amount")).toBeNull();
    expect(offered(el)).toEqual([]);
    await type(el, "tendered", "40.00");
    const requests = capture<PayRequest>(el, "bill-pay-preview");
    await click(el, "[data-pay-continue]");
    expect(requests).toEqual([
      {
        choice: { kind: "whole" },
        pay: { method: "cash", tendered: "40.00" },
      },
    ]);
  },
);

it("groups twelve portions and keeps only selected members that remain on the bill", async () => {
  const portions = Array.from({ length: 12 }, (_, n) => ({
    ...tiramisu,
    lineNo: n + 1,
    portionKey: "same-dessert",
  }));
  const el = await mount({ lines: portions });
  expect(offered(el)).toHaveLength(1);
  expect(offered(el)[0]).toEqual(["", "Tiramisu\u00a0×\u00a012", money("72.00")]);
  await pick(el, "line", "1");
  expect(stepCount(el, 1)).toBe("1 of 12");
  await stepPayDish(el, 1);
  expect(stepCount(el, 1)).toBe("2 of 12");
  await type(el, "tendered", "20");
  const asked = capture<PayRequest>(el, "bill-pay-preview");
  await click(el, "[data-pay-continue]");
  expect(asked[0]!.choice).toEqual({
    kind: "items",
    picks: [
      { lineNo: 1, lineId: "line-3" },
      { lineNo: 2, lineId: "line-3" },
    ],
  });
  el.lines = portions.slice(1);
  await el.updateComplete;
  expect(offered(el)).toHaveLength(1);
  expect(stepCount(el, 2)).toBe("1 of 11");
  await click(el, "[data-pay-continue]");
  expect(asked[1]!.choice).toEqual({ kind: "items", picks: [{ lineNo: 2, lineId: "line-3" }] });
  expect(field(el, "tendered")!.value).toBe("20");
});

it("caps a selected quantity and drops departed picks on a successful refresh", async () => {
  const el = await mount();
  await pick(el, "line", "1");
  await pick(el, "line", "2");
  await stepPayDish(el, 2);
  await stepPayDish(el, 2);
  await type(el, "tendered", "50");
  el.lines = [{ ...beers, quantity: "2", total: "6.00" }, tiramisu];
  await el.updateComplete;
  expect(stepCount(el, 2)).toBe("2 of 2");
  expect(quantityButton(payDishStepper(el, 2)).disabled).toBe(true);
  const asked = capture<PayRequest>(el, "bill-pay-preview");
  await click(el, "[data-pay-continue]");
  expect(asked[0]!.choice).toEqual({
    kind: "items",
    picks: [{ lineNo: 2, lineId: "line-2" }],
  });
  el.lines = [tiramisu];
  await el.updateComplete;
  expect(button(el, "[data-pay-continue]").disabled).toBe(true);
  expect(field(el, "tendered")!.value).toBe("50");
});

it("confirms matching portions with one counted name", async () => {
  const el = await mount({
    lines: [1, 2, 3].map((lineNo) => ({ ...tiramisu, lineNo, portionKey: "same-dessert" })),
  });
  await pick(el, "line", "1");
  await stepPayDish(el, 1);
  await stepPayDish(el, 1);
  await type(el, "tendered", "20");
  await previewed(el, { ...cashPreview("18.00", "2.00"), total: "18.00" });
  expect(scope(el)).toBe(
    t("bill_pay.scope_items")
      .replace("{items}", "Tiramisu × 3")
      .replace("{amount}", money("18.00")),
  );
});

it.each([null, balanceOf({ outstanding: "0.00", reserved: "120.00" })])(
  "waits for an owing balance before a desktop Whole bill card",
  async (balance) => {
    const el = await mount({ way: undefined, takesCash: false, balance });
    expect(button(el, "[data-pay-continue]").disabled).toBe(true);
  },
);

it.each(["en", "es"])("orients payment with help mode and a guide in %s", async (locale) => {
  setLocale(locale);
  try {
    const el = await mount();
    const tip = root(el).querySelector<HTMLElementTagNameMap["wt-help-tooltip"]>(
      "[data-pay-way] wt-help-tooltip",
    )!;
    expect(tip).not.toBeNull();
    await tip.updateComplete;
    expect(tip.checkVisibility()).toBe(false);
    setHelpMode(true);
    await tip.updateComplete;
    expect(tip.checkVisibility()).toBe(true);
    expect(tip.getAttribute("guide-href")).toBe(`/help/${locale}/table-service#pay-window`);
  } finally {
    setHelpMode(false);
    setLocale("en");
  }
});

describe("till-bill-pay-dialog: the bill's balance", () => {
  it("shows the bill's total, what it has received, what a card in progress holds and what is still to pay", async () => {
    const el = await mount({
      balance: balanceOf({ received: "50.00", reserved: "20.00", outstanding: "50.00" }),
    });

    expect(text(root(el).querySelector("[data-pay-total]"))).toContain(money("120.00"));
    expect(text(root(el).querySelector("[data-pay-received]"))).toContain(money("50.00"));
    expect(text(root(el).querySelector("[data-pay-reserved]"))).toContain(money("20.00"));
    expect(text(root(el).querySelector("[data-pay-outstanding]"))).toContain(money("50.00"));
  });

  it("leaves out the card-in-progress line while no card payment holds anything", async () => {
    const el = await mount({
      balance: balanceOf({ received: "0.00", reserved: "0.00", outstanding: "120.00" }),
    });

    expect(text(root(el).querySelector("[data-pay-total]"))).toContain(money("120.00"));
    expect(root(el).querySelector("[data-pay-reserved]")).toBeNull();
    expect(text(root(el).querySelector("[data-pay-balance]"))).not.toContain(
      t("bill_pay.reserved"),
    );
  });

  it.each([false, true])(
    "the Pay window shows what was paid over the total (quiet %s)",
    async (quiet) => {
      const el = await mount({
        quiet,
        balance: balanceOf({
          total: "10.00",
          received: "15.00",
          outstanding: "-5.00",
          overpaid: "5.00",
        }),
      });

      expect(root(el).querySelector("[data-pay-outstanding]")).toBeNull();
      const over = root(el).querySelector("[data-pay-overpaid]");
      expect(text(over)).toContain(t("bill_pay.overpaid"));
      expect(text(over)).toContain(money("5.00"));
      expect(text(over)).not.toContain("-");
    },
  );

  it("shows the balance again when it is read again", async () => {
    const el = await mount();
    el.balance = balanceOf({ received: "30.00", outstanding: "90.00" });
    await el.updateComplete;

    expect(text(root(el).querySelector("[data-pay-received]"))).toContain(money("30.00"));
    expect(text(root(el).querySelector("[data-pay-outstanding]"))).toContain(money("90.00"));
  });

  it.each([false, true])(
    "shows a slow balance read until the amount arrives (quiet %s)",
    async (quiet) => {
      const el = await mount({ quiet, way: "whole" });
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        el.balance = null;
        await el.updateComplete;
        const shape = () => root(el).querySelector("[data-pay-balance] wt-placeholder");
        expect(shape()).toBeNull();
        await vi.advanceTimersByTimeAsync(300);
        expect(shape()).not.toBeNull();
        const bar = shape()!.getBoundingClientRect();
        const wholeTop = () =>
          root(el).querySelector('[data-quiet-pay-way="whole"]')!.getBoundingClientRect().top;
        const before = quiet ? wholeTop() : null;
        await vi.advanceTimersByTimeAsync(4700);
        expect(root(el).querySelector('[data-pay-balance] [data-stage="waiting"]')).not.toBeNull();
        el.balance = balanceOf();
        await el.updateComplete;
        expect(shape()).toBeNull();
        expect(root(el).querySelector('[data-stage="waiting"]')).toBeNull();
        if (quiet) {
          const amount = root(el)
            .querySelector("wt-amount-block")!
            .shadowRoot!.querySelector('[part="amount"]')!
            .getBoundingClientRect();
          expect.soft(bar.top).toBe(amount.top);
          expect.soft(bar.height).toBe(amount.height);
          expect(wholeTop()).toBe(before);
        }
      } finally {
        vi.useRealTimers();
      }
    },
  );
});

describe("till-bill-pay-dialog: paying for items", () => {
  it.each(["whole", "review"])(
    "clears a refused tip from %s before picking dishes",
    async (source) => {
      const el = await mount({
        quiet: true,
        way: source === "whole" ? "whole" : "items",
        cardReader: "simulator",
      });
      if (source === "review") await pick(el, "line", "1");
      await showCardQuote(el, source === "whole" ? "120.00" : "34.00");
      if (source === "review") await click(el, "[data-items-continue]");
      await click(el, "[data-quiet-pay-tip]");
      await type(el, "cardTip", "0.001");
      await click(el, "[data-quiet-pay-card]");
      expect(field(el, "cardTip")!.error).toBe(t("bill_pay.tip_invalid"));
      if (source === "whole") await click(el, '[data-quiet-pay-way="items"]');
      else {
        root(el).querySelector("wt-top-bar")!.dispatchEvent(new CustomEvent("wt-back"));
        await el.updateComplete;
        await pick(el, "line", "1");
      }
      expect(button(el, "[data-items-continue]").disabled).toBe(false);
    },
  );
  it("opens a fresh Items list after leaving an empty choice", async () => {
    const el = await mount({ quiet: true, way: "whole" });
    await click(el, '[data-quiet-pay-way="items"]');
    await click(el, "[data-items-continue]");
    root(el).querySelector("wt-top-bar")!.dispatchEvent(new CustomEvent("wt-back"));
    await el.updateComplete;
    await click(el, '[data-quiet-pay-way="items"]');
    expect(button(el, "[data-items-continue]").disabled).toBe(false);
  });

  it("does not mark a new tip while typing after correcting an empty dish choice", async () => {
    const el = await mount({ quiet: true, cardReader: "simulator" });
    await click(el, "[data-items-continue]");
    await pick(el, "line", "1");
    await showCardQuote(el, "34.00");
    await click(el, "[data-items-continue]");
    await click(el, "[data-quiet-pay-tip]");
    await type(el, "cardTip", "0.001");
    expect(field(el, "cardTip")!.error).toBe("");
  });

  it("reviews the current Items price separately and keeps the picks on Back", async () => {
    const el = await mount({
      quiet: true,
      billName: "Bill 1",
      way: "whole",
      cardReader: "simulator",
    });
    const top = () => root(el).querySelector("wt-top-bar")!;
    const next = () => button(el, "[data-items-continue]");
    await click(el, '[data-quiet-pay-way="items"]');
    expect(top()).toMatchObject({ heading: "Items", backLabel: "Pay" });
    expect(top().subtitle).toContain(money("120.00"));
    expect(root(el).querySelector("[data-quiet-pay-card]")).toBeNull();
    expect(next().disabled).toBe(false);
    const question = root(el).querySelector(".items-question")!;
    const normal = getComputedStyle(question).color;
    await click(el, "[data-items-continue]");
    expect(next().disabled).toBe(true);
    expect(question.querySelector('.required[aria-hidden="true"]')?.textContent).toBe("*");
    expect(getComputedStyle(question).color).toBe(tokenColour(root(el), "--wt-color-danger"));
    const items = root(el).querySelector("[data-pay-lines]")!;
    expect(items.getAttribute("aria-invalid")).toBe("true");
    expect(text(root(el).getElementById(items.getAttribute("aria-describedby")!))).toBe(
      t("form.required"),
    );
    await expect.poll(() => root(el).activeElement).toBe(payDishRow(el, 1));
    const panel = root(el).querySelector("wt-full-screen-panel")!;
    const expectFullWidth = (row: Element) => {
      const bounds = row.getBoundingClientRect();
      const view = panel.getBoundingClientRect();
      expect(bounds.left).toBeCloseTo(view.left);
      expect(bounds.right).toBeCloseTo(view.right);
    };
    expectFullWidth(payDishRow(el, 1)!);

    await pick(el, "line", "1");
    expect(getComputedStyle(question).color).toBe(normal);
    expect(next().disabled).toBe(true);
    const reads = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
    await showCardQuote(el, "34.00");
    expect(text(next())).toContain(money("34.00"));
    await click(el, "[data-items-continue]");
    expect(top()).toMatchObject({ heading: "Pay for 1 dish", backLabel: "Items" });
    expect(root(el).querySelector("wt-dish-pick-row")).toMatchObject({
      label: "Paella",
      displayOnly: true,
    });
    expect(root(el).querySelectorAll("wt-dish-pick-row")).toHaveLength(1);
    expect(button(el, "[data-quiet-pay-card]").disabled).toBe(false);
    const reviewedRow = payDishRow(el, 1)!;
    expectFullWidth(reviewedRow);
    const label = reviewedRow.shadowRoot!.querySelector("#dish-label")!;
    expect(
      label.getBoundingClientRect().left - reviewedRow.getBoundingClientRect().left,
    ).toBeLessThan(24);
    expect(root(el).querySelector("[data-pay-items-receipt]")).toBeNull();

    top().dispatchEvent(new CustomEvent("wt-back"));
    await el.updateComplete;
    expect(payDishCheckbox(el, 1).checked).toBe(true);
    await pick(el, "line", "2");
    await expect.poll(() => reads.length).toBe(2);
    expect(next().disabled).toBe(true);
    expect(text(next())).toContain(money("34.00"));
  });

  it("A1762: the whole bill's review lists and counts a free dish beside the one ticked", async () => {
    const croquette = (lineNo: number, owed?: string): PayLine => ({
      lineNo,
      lineId: `line-${lineNo}`,
      name: "Croquettes",
      quantity: "1",
      total: "3.33",
      unitTotal: null,
      ...(owed === undefined ? {} : { owed }),
    });
    const el = await mount({
      quiet: true,
      cardReader: "simulator",
      lines: [croquette(1, "0.00"), croquette(2)],
    });
    await pick(el, "line", "2");
    await showCardQuote(el, "3.33");
    const next = button(el, "[data-items-continue]");
    expect(text(next)).toContain("Pay for 2 dishes");
    await click(el, "[data-items-continue]");
    expect(root(el).querySelector("[data-items-review] legend .required")).toBeNull();
    expect(
      [
        ...root(el).querySelectorAll<HTMLElementTagNameMap["wt-dish-pick-row"]>(
          "[data-items-review] wt-dish-pick-row",
        ),
      ].map((row) => [row.label, row.amount]),
    ).toEqual([
      ["Croquettes", t("comp.free")],
      ["Croquettes", money("3.33")],
    ]);
  });

  it("can price a new pick after the selected dish leaves the bill during separate-machine entry", async () => {
    const el = await mount({ quiet: true, cardReader: "none", takesManualCard: true });
    await pick(el, "line", "1");
    await showCardQuote(el, "35.00");
    await click(el, "[data-items-continue]");
    await click(el, "[data-quiet-pay-manual]");
    expect(root(el).querySelector("[data-pay-continue]")).not.toBeNull();

    const reads = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
    el.lines = [beers, tiramisu];
    await el.updateComplete;
    await pick(el, "line", "3");
    await expect
      .poll(() => reads.at(-1)?.asked.choice)
      .toEqual({
        kind: "items",
        picks: [{ lineNo: 3, lineId: "line-3" }],
      });
    root(el).querySelector("wt-top-bar")!.dispatchEvent(new CustomEvent("wt-back"));
    await el.updateComplete;
    expect(root(el).querySelectorAll("[data-quiet-pay-way]")).toHaveLength(4);
  });

  it("keeps the box's last amount for the dishes on Cash when the bill moves", async () => {
    const el = await mount({ quiet: true, cardReader: "simulator" });
    await pick(el, "line", "1");
    await pick(el, "line", "3");
    await showCardQuote(el, "41.00");
    await click(el, "[data-items-continue]");
    await click(el, "[data-quiet-pay-cash]");
    const due = () => text(root(el).querySelector("[data-cash-pay] [data-quiet-pay-amount]"));
    expect(due()).toBe("€41.00");
    for (const outstanding of ["95.00", "40.00"]) {
      el.balance = { ...el.balance!, total: outstanding, outstanding };
      el.quoteContext = `bill at ${outstanding}`;
      await el.updateComplete;
      expect(due()).toBe("€41.00");
    }
  });

  it.each([false, true])(
    "returns to Items when a reviewed dish leaves the bill (Cash open: %s)",
    async (cashOpen) => {
      const el = await mount({ quiet: true, cardReader: "simulator" });
      await pick(el, "line", "1");
      await pick(el, "line", "3");
      await showCardQuote(el, "41.00");
      await click(el, "[data-items-continue]");
      if (cashOpen) {
        el.checkedQuote = { ...el.checkedQuote!, cash: el.checkedQuote!.preview };
        await el.updateComplete;
        await click(el, "[data-quiet-pay-cash]");
        expect(root(el).querySelector("[data-cash-pay]")).not.toBeNull();
        el.busy = true;
      }
      el.lines = [beers, tiramisu];
      await el.updateComplete;
      if (cashOpen) {
        expect(root(el).querySelector("[data-cash-pay]")).not.toBeNull();
        el.busy = false;
        await el.updateComplete;
      }
      expect(root(el).querySelector("wt-top-bar")!.heading).toBe(t("bill_pay.way_items"));
      expect(payDishCheckbox(el, 3).checked).toBe(true);
      expect(root(el).querySelector("[data-quiet-pay-card]")).toBeNull();
    },
  );

  it("keeps Enter tip on the checked review and checks a new price before Charge", async () => {
    const el = await mount({ quiet: true, cardReader: "simulator" });
    await pick(el, "line", "1");
    await showCardQuote(el, "35.00");
    await click(el, "[data-items-continue]");
    const tip = () => button(el, "[data-quiet-pay-tip]");
    expect(tip()).not.toBeNull();
    expect(text(tip())).toBe(t("bill_pay.quiet_tip"));
    await click(el, "[data-quiet-pay-tip]");
    const reads = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
    await type(el, "cardTip", "2");
    expect(button(el, "[data-quiet-pay-card]").disabled).toBe(true);
    await expect.poll(() => reads.at(-1)?.asked.pay).toEqual({ method: "card", addedTip: "2" });
    const pending = root(el).querySelector("[data-quiet-pay-amount]");
    expect(text(pending)).toContain(money("35.00"));
    expect(pending).toHaveAttribute("data-muted");
    expect(text(tip())).toBe(t("bill_pay.remove_tip"));
    const checked = el.checkedQuote!;
    el.checkedQuote = {
      ...checked,
      request: reads[0]!,
      preview: { ...checked.preview!, charged: "37.00", tip: "2.00" },
    };
    await el.updateComplete;
    expect(text(button(el, "[data-quiet-pay-card]"))).toBe(`Charge ${money("37.00")}`);
    await click(el, "[data-quiet-pay-tip]");
    expect(button(el, "[data-quiet-pay-card]").disabled).toBe(true);
    await expect.poll(() => reads.at(-1)?.asked.pay).toEqual({ method: "card" });
  });

  it("keeps the previous total hidden when a refused tip quote is edited", async () => {
    const el = await mount({ quiet: true, cardReader: "simulator" });
    await pick(el, "line", "1");
    await showCardQuote(el, "35.00");
    await click(el, "[data-items-continue]");
    await click(el, "[data-quiet-pay-tip]");
    const reads = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
    await type(el, "cardTip", "2");
    await expect.poll(() => reads.at(-1)?.asked.pay).toEqual({ method: "card", addedTip: "2" });
    el.checkedQuote = {
      ...el.checkedQuote!,
      request: reads.at(-1)!,
      preview: null,
      cash: null,
      refusal: { code: "set_menu.moves_with_set_menu", dishName: "Paella" },
    };
    await el.updateComplete;
    const amount = () => text(root(el).querySelector("[data-quiet-pay-amount]"));
    expect(amount()).toBe("");

    await type(el, "cardTip", "3");
    await expect.poll(() => reads.at(-1)?.asked.pay).toEqual({ method: "card", addedTip: "3" });
    expect(amount()).toBe("");
  });

  it.each([true, false])(
    "quotes the separate-machine tip with the picked Items (cash: %s)",
    async (takesCash) => {
      const el = await mount({ quiet: true, handheld: true, takesManualCard: true, takesCash });
      const reads = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
      await pick(el, "line", "1");
      const request = await showCardQuote(el, "35.00");
      expect(request).toMatchObject({ card: !takesCash, cash: takesCash });
      expect(request.asked.choice).toEqual({
        kind: "items",
        picks: [{ lineNo: 1, lineId: "line-1" }],
      });
      await click(el, "[data-items-continue]");
      await click(el, "[data-quiet-pay-tip]");
      await type(el, "cardTip", "2");
      await expect.poll(() => reads.at(-1)?.asked.pay).toEqual({ method: "card", addedTip: "2" });
      el.checkedQuote = {
        ...el.checkedQuote!,
        request: reads.at(-1)!,
        preview: { ...el.checkedQuote!.preview!, charged: "37.00", tip: "2.00" },
      };
      await el.updateComplete;
      await click(el, "[data-quiet-pay-manual]");
      expect(text(root(el).querySelector("[data-quiet-pay-amount]"))).toBe(money("37.00"));
      await click(el, "[data-other-card-declined]");
      expect(payDishRow(el, 1)).not.toBeNull();
    },
  );

  it("keeps the checked amount at the other card machine after all Items are chosen", async () => {
    const el = await mount({
      quiet: true,
      handheld: true,
      takesManualCard: true,
      lines: [mainDish],
    });
    await pick(el, "line", "1");
    const request = await showCardQuote(el, "35.00");
    expect(request.asked.choice).toEqual({ kind: "whole" });
    await click(el, "[data-items-continue]");
    await click(el, "[data-quiet-pay-manual]");
    expect(text(root(el).querySelector("[data-quiet-pay-amount]"))).toBe(money("35.00"));
  });

  it.each([
    [390, 844, 0],
    [1180, 820, 760],
  ])(
    "makes room for dishes on %i × %i Pay and returns to the choices",
    async (width, height, panelInset) => {
      await pageAt(width, height);
      onTestFinished(resetPage);
      const el = await mount({ quiet: true, way: "whole", panelInset });
      const ways = () =>
        Array.from(root(el).querySelectorAll<HTMLElement>("[data-quiet-pay-way]"), (tile) =>
          tile.getAttribute("data-quiet-pay-way"),
        );
      const allWays = ["whole", "share", "items", "contribution"];
      expect(ways()).toEqual(allWays);

      const items = button(el, '[data-quiet-pay-way="items"]');
      items.focus();
      await userEvent.keyboard("{Enter}");
      await el.updateComplete;
      expect(ways()).toEqual([]);
      expect(offered(el)).toHaveLength(3);
      await expect.poll(() => root(el).activeElement?.localName).toBe("wt-top-bar");
      await userEvent.keyboard("{Enter}");
      await el.updateComplete;
      expect(ways()).toEqual(allWays);
      expect(offered(el)).toEqual([]);
      await expect
        .poll(() => root(el).activeElement)
        .toBe(button(el, '[data-quiet-pay-way="items"]'));
    },
  );

  it("offers another way to pay when Items becomes unavailable", async () => {
    const el = await mount({ quiet: true });
    expect(root(el).querySelectorAll("[data-quiet-pay-way]")).toHaveLength(0);

    el.itemsBarred = "bill_pay.items_barred_found";
    await el.updateComplete;
    expect(root(el).querySelectorAll("[data-quiet-pay-way]")).toHaveLength(4);
    expect(button(el, '[data-quiet-pay-way="items"]').disabled).toBe(true);
    await userEvent.click(button(el, '[data-quiet-pay-way="whole"]'));
    await el.updateComplete;
    expect(button(el, '[data-quiet-pay-way="whole"]')).toHaveProperty("selected", true);
  });

  it.each([
    ["en", "0.35"],
    ["es", "0,35"],
  ])("writes a weighed line's quantity with the %s till's decimal mark", async (locale, shown) => {
    setLocale(locale);
    const ham: PayLine = {
      lineNo: 4,
      lineId: "line-4",
      name: "Ham",
      quantity: "0.35",
      total: "7.00",
      unitTotal: null,
    };
    const el = await mount({ lines: [ham] });
    expect(offered(el)).toEqual([["", `Ham\u00a0×\u00a0${shown}`, money("7.00")]]);
    await pick(el, "line", "4");
    expect(scope(el)).toContain(`Ham × ${shown}`);
  });

  it("names the chosen items, with no figure of its own, before anything is asked", async () => {
    const el = await mount();
    await pick(el, "line", "1");
    await pick(el, "line", "2");
    await stepPayDish(el, 2);
    await stepPayDish(el, 2);

    expect(scope(el)).not.toContain(money("44.00"));
    expect(scope(el)).toBe(fill(t("bill_pay.scope_items_unpriced"), { items: "Paella, Beer × 3" }));
  });

  it("A1762: skips a free dish for focus but names it when the whole bill is chosen", async () => {
    const croquette = (lineNo: number, name: string, owed?: string): PayLine => ({
      lineNo,
      lineId: `line-${lineNo}`,
      name,
      quantity: "1",
      total: "3.33",
      unitTotal: null,
      ...(owed === undefined ? {} : { owed }),
    });
    const el = await mount({
      lines: [croquette(1, "Croquettes", "0.00"), croquette(2, "Bravas"), croquette(3, "Olives")],
    });
    await click(el, "[data-pay-continue]");
    const firstTick = root(el).querySelectorAll("wt-dish-pick-row")[1]!.shadowRoot!;
    await expect
      .poll(() => firstTick.activeElement)
      .toBe(firstTick.querySelector('input[type="checkbox"]')!);
    await pick(el, "line", "2");
    expect(scope(el)).toBe(fill(t("bill_pay.scope_items_unpriced"), { items: "Bravas" }));
    await pick(el, "line", "3");
    expect(scope(el)).toBe(
      fill(t("bill_pay.scope_items_unpriced"), { items: "Croquettes, Bravas, Olives" }),
    );
  });

  it("asks for chosen whole lines, and for fewer units of a line by their count", async () => {
    const el = await mount();
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    await pick(el, "line", "1");
    await pick(el, "line", "2");
    await stepPayDish(el, 2);
    await type(el, "tendered", "50");
    await click(el, "[data-pay-continue]");

    expect(scope(el)).not.toContain(money("41.00"));
    expect(scope(el)).toBe(fill(t("bill_pay.scope_items_unpriced"), { items: "Paella, Beer × 2" }));
    expect(asked).toEqual([
      {
        choice: {
          kind: "items",
          picks: [
            { lineNo: 1, lineId: "line-1" },
            { lineNo: 2, lineId: "line-2", units: 2 },
          ],
        },
        pay: { method: "cash", tendered: "50" },
      },
    ]);
  });

  it("tapping a dish name starts with one unit", async () => {
    const el = await mount();
    await userEvent.click(page.getByText(/^Beer\s×\s3$/), { force: true });
    await el.updateComplete;
    await type(el, "tendered", "10");
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    await click(el, "[data-pay-continue]");
    expect(asked[0]!.choice).toEqual({
      kind: "items",
      picks: [{ lineNo: 2, lineId: "line-2", units: 1 }],
    });
  });

  it("does not step units beyond one or beyond the line's quantity", async () => {
    const el = await mount();
    await pick(el, "line", "2");

    expect(stepCount(el, 2)).toBe("1 of 3");
    expect(quantityButton(payDishStepper(el, 2), -1).disabled).toBe(true);
    await stepPayDish(el, 2);
    expect(stepCount(el, 2)).toBe("2 of 3");
    expect(payDishRow(el, 2)!.portionAmount).toBe(money("6.00"));
    await stepPayDish(el, 2);
    expect(stepCount(el, 2)).toBe("3 of 3");
    expect(quantityButton(payDishStepper(el, 2)).disabled).toBe(true);
    await stepPayDish(el, 2, -1);
    await userEvent.click(page.getByText(/^Beer\s×\s3$/), { force: true });
    expect(payDishRow(el, 2)!.querySelector("wt-stepper")).toBeNull();
    expect(payDishCheckbox(el, 2).checked).toBe(false);
  });

  it.each([
    ["en", "Nothing to choose on this bill."],
    ["es", "No hay nada que elegir en esta cuenta."],
  ])("says when the bill has nothing to choose, in %s", async (locale, words) => {
    setLocale(locale);
    const el = await mount({ lines: [] });
    expect(text(root(el).querySelector("[data-items-none]"))).toBe(words);
    const message = root(el).querySelector("[data-items-none] [role=status]");
    expect(text(message)).toBe(words);
    expect(getComputedStyle(message!).textAlign).toBe("center");
  });
});

describe("till-bill-pay-dialog: contributing and splitting equally", () => {
  it("routes the single Pay keypad to the contribution and then to the selected card tip", async () => {
    const el = await mount({ way: "contribution", takesCash: false });
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    const press = async (key: string) => {
      const pads = root(el).querySelectorAll("till-numeric-pad");
      expect(pads).toHaveLength(1);
      const button = pads[0]!.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!;
      await userEvent.click(button);
      await el.updateComplete;
    };

    await press("0");
    expect(button(el, "[data-pay-continue]").disabled).toBe(false);
    await click(el, "[data-pay-continue]");
    expect(asked).toEqual([]);
    expect(button(el, "[data-pay-continue]").disabled).toBe(true);
    await press("backspace");
    await press("4");
    await press("0");
    field(el, "cardTip")!.shadowRoot!.querySelector("input")!.focus();
    await el.updateComplete;
    await press("1");
    await press("0");
    await click(el, "[data-pay-continue]");

    expect(asked).toMatchObject([
      {
        choice: { kind: "contribution", amount: "40" },
        pay: { method: "card", addedTip: "10" },
      },
    ]);
  });

  it("uses the stepped People count in the Counter share request", async () => {
    const el = await mount({ way: "share", counter: true, takesCash: false });
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    const people = root(el).querySelector<HTMLElementTagNameMap["wt-stepper"]>(
      'wt-stepper[name="people"]',
    )!;
    expect(people.value).toBe(0);
    expect(people.max).toBe(999);
    expect(people.shadowRoot!.querySelector("input")).toBeNull();
    await click(el, "[data-pay-continue]");
    expect(asked).toEqual([]);
    expect(people.getAttribute("aria-invalid")).toBe("true");
    expect(getComputedStyle(people.previousElementSibling!).color).toBe(
      tokenColour(root(el), "--wt-color-danger"),
    );
    expect(people.description).toBe(t("form.required"));
    expect(people.nextElementSibling).toBeNull();
    await expect.poll(() => people.shadowRoot!.activeElement).toBe(quantityButton(people, 1));
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}{Tab}");
    expect(people.shadowRoot!.activeElement).toBe(quantityButton(people, 1));
    expect(quantityButton(people, -1).disabled).toBe(true);
    quantityButton(people, 1).click();
    await el.updateComplete;
    expect(people.value).toBe(1);
    expect(quantityButton(people, -1).disabled).toBe(true);
    quantityButton(people, 1).click();
    await el.updateComplete;
    await click(el, "[data-pay-continue]");
    expect(asked[0]?.choice).toEqual({ kind: "share", shareOf: 2 });
  });

  it("asks for a contribution of the amount typed, read with a decimal comma", async () => {
    const el = await mount({ way: "contribution" });
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    await type(el, "amount", "25,50");
    await pick(el, "method", "card");
    await click(el, "[data-pay-continue]");

    expect(scope(el)).toBe(`Paying ${money("25.50")} of the bill`);
    expect(asked).toEqual([
      {
        choice: { kind: "contribution", amount: "25.50" },
        pay: { method: "card" },
        card: { entry: "manual", externalProvider: "other" },
      },
    ]);
  });

  it("starts a contribution at the amount it was opened with", async () => {
    const el = await mount({ way: "contribution", amount: "40.00" });
    expect(field(el, "amount")!.value).toBe("40.00");
  });

  it("clears the previous bill's amount error when opening another bill", async () => {
    const el = await mount({ way: "contribution", amount: "25" });
    await type(el, "amount", "0");
    expect(field(el, "amount")!.error).toBe("");
    await click(el, "[data-pay-continue]");
    expect(field(el, "amount")!.error).toBe(t("amount.invalid"));
    expect(field(el, "amount")!.error).toMatch(/\.$/);

    el.balance = balanceOf({ workingOrderId: "wo-next" });
    el.amount = "";
    await el.updateComplete;
    expect(field(el, "amount")!.error).toBe("");
  });

  it("asks for an equal share among the people still to pay, and shows what they share", async () => {
    const el = await mount({ way: "items" });
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    await pick(el, "way", "share");
    await splitAmong(el, 3);
    await type(el, "tendered", "50");
    await click(el, "[data-pay-continue]");

    expect(scope(el)).toContain(money("120.00"));
    expect(scope(el)).toContain("3");
    expect(asked[0]!.choice).toEqual({ kind: "share", shareOf: 3 });
  });

  it("sends a card's tip and its operation number with a hand-keyed card", async () => {
    const el = await mount({ way: "contribution" });
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    await type(el, "amount", "40");
    await pick(el, "method", "card");
    await type(el, "cardTip", "10");
    await type(el, "externalRef", " 000123 ");
    await click(el, "[data-pay-continue]");

    expect(asked[0]).toEqual({
      choice: { kind: "contribution", amount: "40" },
      pay: { method: "card", addedTip: "10" },
      card: { entry: "manual", externalProvider: "other", externalRef: "000123" },
    });
  });

  it("keeps a card's tip typed on Items when Whole bill is chosen again", async () => {
    const el = await mount({ way: "items" });
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    await pick(el, "method", "card");
    await pick(el, "line", "1");
    await type(el, "cardTip", "10");
    await pick(el, "way", "whole");
    await type(el, "externalRef", "000123");
    await click(el, "[data-pay-continue]");

    expect(asked[0]).toMatchObject({
      choice: { kind: "whole" },
      pay: { method: "card", addedTip: "10" },
    });
  });

  it("drops a card's tip typed on Whole bill when Items is chosen", async () => {
    const el = await mount({ way: "whole" });
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    await pick(el, "method", "card");
    await type(el, "cardTip", "10");
    await pick(el, "way", "items");
    await pick(el, "line", "1");
    await type(el, "externalRef", "000123");
    await click(el, "[data-pay-continue]");

    expect(asked[0]).toMatchObject({ choice: { kind: "items" }, pay: { method: "card" } });
    expect(asked[0]!.pay).not.toHaveProperty("addedTip");
  });
});

describe("till-bill-pay-dialog: on a device that does not take cash", () => {
  it("offers card only, says this device takes no cash, and asks for a card", async () => {
    const el = await mount({ way: "contribution", takesCash: false });
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    const methods = [...root(el).querySelectorAll<HTMLInputElement>('input[name="method"]')];
    expect(methods.map((radio) => [radio.value, radio.checked])).toEqual([["card", true]]);
    expect(text(root(el).querySelector(".cash-at-till"))).toBe(t("tender.cash_at_till"));
    expect(field(el, "tendered")).toBeNull();

    await type(el, "amount", "20");
    await click(el, "[data-pay-continue]");

    expect(asked).toEqual([
      {
        choice: { kind: "contribution", amount: "20" },
        pay: { method: "card" },
        card: { entry: "manual", externalProvider: "other" },
      },
    ]);
  });

  it("offers cash by default, with no line saying the device takes no cash", async () => {
    const el = await mount();
    const methods = [...root(el).querySelectorAll<HTMLInputElement>('input[name="method"]')];
    expect(methods.map((radio) => radio.value)).toEqual(["cash", "card"]);
    expect(root(el).querySelector(".cash-at-till")).toBeNull();
  });
});

describe("till-bill-pay-dialog: its own checks", () => {
  it("marks the required fields", async () => {
    const el = await mount({ way: "contribution" });
    expect(field(el, "amount")!.required).toBe(true);
    expect(field(el, "tendered")!.required).toBe(true);
    await pick(el, "method", "card");
    expect(field(el, "tendered")).toBeNull();
    expect(field(el, "cardTip")!.required).toBe(false);
  });

  it("marks an empty submission without sentences and keeps the action disabled until corrected", async () => {
    const el = await mount({ way: "items" });
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    await click(el, "[data-pay-continue]");

    const items = root(el).querySelector("[data-pay-lines]")!;
    expect(items.getAttribute("aria-invalid")).toBe("true");
    expect(items.querySelector('legend .required[aria-hidden="true"]')?.textContent).toBe("*");
    expect(getComputedStyle(items.querySelector("legend")!).color).toBe(
      tokenColour(root(el), "--wt-color-danger"),
    );
    expect(items.parentElement!.querySelector(".error")).toBeNull();
    expect(text(root(el).getElementById(items.getAttribute("aria-describedby")!))).toBe(
      t("form.required"),
    );
    expect(field(el, "tendered")!.error).toBe(EMPTY_REQUIRED);
    const first = items.querySelector("wt-dish-pick-row:not([disabled])")!;
    await expect
      .poll(() => first.shadowRoot!.activeElement)
      .toBe(first.shadowRoot!.querySelector('input[type="checkbox"]')!);
    const cashBox = field(el, "tendered")!.shadowRoot!.querySelector('[part~="field"]')!;
    expect.soft(getComputedStyle(cashBox).outlineStyle).toBe("none");
    expect(actions(el).error).toBe("");
    expect(button(el, "[data-pay-continue]").disabled).toBe(true);
    expect(asked).toEqual([]);

    await userEvent.click(first.shadowRoot!.querySelector('input[type="checkbox"]')!);
    expect(getComputedStyle(cashBox).outlineStyle).toBe("solid");
    await type(el, "tendered", "35");

    expect(actions(el).error).toBe("");
    expect(button(el, "[data-pay-continue]").disabled).toBe(false);
  });

  it.each([
    ["contribution", "amount", "0", "amount.invalid"],
    ["contribution", "amount", "abc", "amount.invalid"],
  ] as const)("refuses a %s %s of %s on Counter", async (way, name, value, key) => {
    const el = await mount({ way, counter: true });
    await type(el, name, value);
    await type(el, "tendered", "10");
    await click(el, "[data-pay-continue]");

    expect(field(el, name)!.error).toBe(t(key));
  });

  it("refuses a card tip that is not an amount", async () => {
    const el = await mount({ way: "contribution" });
    await type(el, "amount", "10");
    await pick(el, "method", "card");
    await type(el, "cardTip", "x");
    await click(el, "[data-pay-continue]");

    expect(field(el, "cardTip")!.error).toBe(t("bill_pay.tip_invalid"));
  });
});

describe("till-bill-pay-dialog: confirming cash", () => {
  async function toConfirm(el: TillBillPayDialog, preview: AllocationPreview) {
    await pick(el, "line", "1");
    await type(el, "tendered", "50");
    return previewed(el, preview);
  }

  it("shows what the bill takes, the cash handed over and the change before the payment is taken", async () => {
    const el = await mount();
    await toConfirm(el, cashPreview("35.00", "15.00"));

    expect(text(root(el).querySelector("[data-pay-applied]"))).toContain(money("35.00"));
    expect(text(root(el).querySelector("[data-pay-tendered]"))).toContain(money("50.00"));
    expect(text(root(el).querySelector("[data-pay-change]"))).toContain(money("15.00"));
    expect(scope(el)).toContain("Paella");
  });

  it("takes the payment it showed", async () => {
    const el = await mount();
    await toConfirm(el, cashPreview("35.00", "15.00"));
    const confirmed = capture(el, "bill-pay-confirm");

    await click(el, "[data-pay-confirm]");

    expect(confirmed).toHaveLength(1);
  });

  it("goes back to the form with what was entered", async () => {
    const el = await mount();
    await toConfirm(el, cashPreview("35.00", "15.00"));
    const edits = capture(el, "bill-pay-edit");

    await click(el, "[data-pay-back]");
    el.preview = null;
    await el.updateComplete;

    expect(edits).toHaveLength(1);
    expect(field(el, "tendered")!.value).toBe("50");
  });
});

describe("till-bill-pay-dialog: confirming a card", () => {
  it("shows what the bill takes, the tip and what the card is charged before it is taken", async () => {
    const el = await mount({ way: "contribution" });
    await type(el, "amount", "40");
    await pick(el, "method", "card");
    await type(el, "cardTip", "10");
    await previewed(el, {
      kind: "allocated",
      applied: "40.00",
      tip: "10.00",
      change: null,
      charged: "50.00",
    });

    expect(text(root(el).querySelector("[data-pay-applied]"))).toContain(money("40.00"));
    expect(text(root(el).querySelector("[data-pay-tip]"))).toContain(money("10.00"));
    expect(text(root(el).querySelector("[data-pay-charged]"))).toContain(money("50.00"));
    expect(root(el).querySelector("[data-pay-change]")).toBeNull();
  });
});

describe("till-bill-pay-dialog: moving between steps", () => {
  it("drops an item it was paying for when it is unticked, and steps its units back up", async () => {
    const el = await mount();
    await pick(el, "line", "1");
    await pick(el, "line", "2");
    await stepPayDish(el, 2);
    await stepPayDish(el, 2);
    await stepPayDish(el, 2, -1);
    await stepPayDish(el, 2);
    await pick(el, "line", "1");

    expect(scope(el)).toBe(fill(t("bill_pay.scope_items_unpriced"), { items: "Beer × 3" }));
  });

  it("names an item exactly as typed when its name spells the amount's slot", async () => {
    const el = await mount({ lines: [{ ...beers, name: "Beer {amount}" }] });
    await pick(el, "line", "2");
    await stepPayDish(el, 2);
    await stepPayDish(el, 2);
    await type(el, "tendered", "9");
    await previewed(el, { ...cashPreview("9.00", "0.00"), total: "9.00" });

    expect(scope(el)).toBe(`Paying for Beer {amount} × 3: ${money("9.00")}`);
  });

  it("goes back to cash after choosing a card", async () => {
    const el = await mount({ way: "contribution" });
    await pick(el, "method", "card");
    await pick(el, "method", "cash");
    expect(field(el, "tendered")).not.toBeNull();
    expect(field(el, "cardTip")).toBeNull();
  });

  it("asks from the keyboard: Enter in a field presses Continue", async () => {
    const el = await mount({ way: "contribution" });
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    await type(el, "amount", "10");
    await type(el, "tendered", "10");
    field(el, "tendered")!
      .shadowRoot!.querySelector("input")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
    await el.updateComplete;

    expect(asked).toHaveLength(1);
  });

  it("closes when the dialog is dismissed", async () => {
    const el = await mount();
    const closed = capture(el, "bill-pay-close");
    root(el).querySelector("wt-dialog")!.dispatchEvent(new CustomEvent("wt-close"));
    expect(closed).toHaveLength(1);
  });
});

describe("till-bill-pay-dialog: refusals and answers", () => {
  it.each([
    ["en-GB", "clock_unusable", "bill_pay.charged_clock_unusable"],
    ["es", "clock_unusable", "bill_pay.charged_clock_unusable"],
  ] as const)(
    "keeps a charged bill card on automatic recovery in %s for %s",
    async (locale, reason, key) => {
      setLocale(locale);
      const el = await mount({ refusal: { code: "sale.charged_not_recorded", reason } });
      expect(actions(el).error).toBe(t(key));
      if (locale === "en-GB") {
        expect(actions(el).error).toContain("Card charged");
        expect(actions(el).error).toContain("not recorded until the box's clock is fixed");
        expect(actions(el).error).not.toContain("try this payment again");
      }
    },
  );

  it("keeps a tip refusal visible in the footer if the venue stops offering tips", async () => {
    const el = await mount({ way: "share" });
    await pick(el, "method", "card");
    el.refusal = { code: "management.request_invalid", field: "addedTip" };
    await el.updateComplete;
    const message = codeMessage("management.request_invalid");
    expect(field(el, "cardTip")!.error).toBe(message);
    expect(actions(el).error).toBe("");

    el.tipsEnabled = false;
    await el.updateComplete;
    expect(field(el, "cardTip")).toBeNull();
    expect(actions(el).error).toBe(message);
    expect(button(el, "[data-pay-continue]").disabled).toBe(false);
  });

  it("shows a refusal that names no field above the action, which stays enabled", async () => {
    const el = await mount({ refusal: { code: "bill.nothing_outstanding" } });
    expect(actions(el).error).toBe(codeMessage("bill.nothing_outstanding"));
    expect(button(el, "[data-pay-continue]").disabled).toBe(false);
  });

  it("puts a refusal of the cash handed over under that field until it changes", async () => {
    const el = await mount({
      way: "contribution",
      refusal: { code: "management.request_invalid", field: "tendered" },
    });
    expect(field(el, "tendered")!.error).toBe(t("bill_pay.tendered_short"));
    expect(actions(el).error).toBe("");
    expect(button(el, "[data-pay-continue]").disabled).toBe(false);

    await type(el, "tendered", "60");
    expect(field(el, "tendered")!.error).toBe("");
    expect(actions(el).error).toBe("");
  });

  it.each([
    ["amount", "contribution", "cash", "amount"],
    ["shareOf", "share", "cash", "people"],
    ["addedTip", "contribution", "card", "cardTip"],
  ] as const)(
    "puts a refusal of %s under its field in the refusal's own words",
    async (refused, way, method, name) => {
      const el = await mount({ way });
      if (method === "card") await pick(el, "method", "card");
      el.refusal = { code: "management.request_invalid", field: refused };
      await el.updateComplete;
      const peopleError = root(el).querySelector('[name="people"] + p');
      expect(name === "people" ? text(peopleError) : field(el, name)!.error).toBe(
        codeMessage("management.request_invalid"),
      );
      if (name === "people") expect(getComputedStyle(peopleError!).contain).toBe("inline-size");
    },
  );

  it.each([
    ["a field the form does not show", { field: "lines" }, "cash"],
    ["the cash handed over, on a card", { field: "tendered" }, "card"],
    ["a card tip, with cash chosen", { field: "addedTip" }, "cash"],
  ] as const)("puts a refusal naming %s above the action", async (_case, named, method) => {
    const el = await mount({ way: "contribution" });
    if (method === "card") await pick(el, "method", "card");
    el.refusal = { code: "management.request_invalid", ...named };
    await el.updateComplete;
    expect(actions(el).error).toBe(codeMessage("management.request_invalid"));
  });

  it("says when the bill's payments could not be read again", async () => {
    const el = await mount({ refusal: { code: "unread" } });
    expect(actions(el).error).toBe(t("bill_pay.read_failed"));
  });

  it("says a payment that got no answer may have been taken", async () => {
    const el = await mount({ refusal: { code: "network" } });
    expect(actions(el).error).toBe(t("bill_pay.unconfirmed"));
  });

  it("says the operator may not take payments when refused the payment permission", async () => {
    const el = await mount({
      refusal: { code: "authorization.not_permitted", permission: "payment.take" },
    });
    expect(actions(el).error).toBe(t("take_payment.not_permitted"));
  });

  it("says a refusal of any other permission in that code's own words", async () => {
    const el = await mount({
      refusal: { code: "authorization.not_permitted", permission: "sale.refund" },
    });
    expect(actions(el).error).toBe(codeMessage("authorization.not_permitted"));
  });

  it("reopens the confirmation with the new amounts when the bill changed, saying so", async () => {
    const el = await mount();
    await pick(el, "line", "1");
    await type(el, "tendered", "50");
    await previewed(el, cashPreview("35.00", "15.00"));

    el.preview = cashPreview("30.00", "20.00");
    el.refusal = { code: "bill.allocation_changed" };
    await el.updateComplete;

    expect(text(root(el).querySelector("[data-pay-applied]"))).toContain(money("30.00"));
    expect(text(root(el).querySelector("[data-pay-change]"))).toContain(money("20.00"));
    expect(actions(el).error).toBe(codeMessage("bill.allocation_changed"));
    expect(button(el, "[data-pay-confirm]").disabled).toBe(false);
  });

  it("says a payment was taken and the change to give, and starts the form again", async () => {
    const el = await mount({ way: "contribution" });
    await type(el, "amount", "40");
    await type(el, "tendered", "50");
    el.taken = { change: "10.00" };
    await el.updateComplete;

    expect(text(root(el).querySelector("[data-pay-taken]"))).toBe(
      t("bill_pay.taken_change").replace("{amount}", money("10.00")),
    );
    expect(field(el, "amount")!.value).toBe("");
    expect(field(el, "tendered")!.value).toBe("");
  });

  it("says a payment was taken with no change", async () => {
    const el = await mount();
    el.taken = { change: null };
    await el.updateComplete;
    expect(text(root(el).querySelector("[data-pay-taken]"))).toBe(t("bill_pay.taken"));
  });

  it("closes from its Close button", async () => {
    const el = await mount();
    const closed = capture(el, "bill-pay-close");
    await click(el, "[data-pay-close]");
    await expect.poll(() => closed).toHaveLength(1);
  });
});

describe("till-bill-pay-dialog: a venue that takes no tips", () => {
  it("asks for no tip on a card", async () => {
    const el = await mount({ way: "contribution", tipsEnabled: false });
    await type(el, "amount", "40");
    await pick(el, "method", "card");

    expect(field(el, "cardTip")).toBeNull();
  });

  it("confirms a card by what the bill takes and what the card is charged, with no tip", async () => {
    const el = await mount({ way: "contribution", tipsEnabled: false });
    await type(el, "amount", "30");
    await pick(el, "method", "card");
    await previewed(el, {
      kind: "allocated",
      applied: "30.00",
      tip: "0.00",
      change: null,
      charged: "30.00",
    });

    expect(text(root(el).querySelector("[data-pay-applied]"))).toContain(money("30.00"));
    expect(text(root(el).querySelector("[data-pay-charged]"))).toContain(money("30.00"));
    expect(root(el).querySelector("[data-pay-tip]")).toBeNull();
  });

  it("puts the most a card can be charged under the amount of a contribution that is too large", async () => {
    const el = await mount({ way: "contribution", tipsEnabled: false });
    await type(el, "amount", "50");
    await pick(el, "method", "card");
    el.refusal = { code: "bill.tip_not_allowed", chargeable: "30.00" };
    await el.updateComplete;

    expect(field(el, "amount")!.error).toBe(
      t("bill_pay.chargeable").replace("{amount}", money("30.00")),
    );
    expect(actions(el).error).toBe("");
    expect(button(el, "[data-pay-continue]").disabled).toBe(false);
    await type(el, "amount", "30");
    expect(field(el, "amount")!.error).toBe("");
  });

  it("shows a contribution refusal above the confirmation buttons while its amount field is absent", async () => {
    const el = await mount({ way: "contribution", tipsEnabled: false });
    await type(el, "amount", "40");
    await pick(el, "method", "card");
    await previewed(el, {
      kind: "allocated",
      applied: "40.00",
      tip: "0.00",
      change: null,
      charged: "40.00",
    });
    el.refusal = { code: "bill.tip_not_allowed", chargeable: "30.00" };
    await el.updateComplete;

    expect(field(el, "amount")).toBeNull();
    expect(actions(el).error).toBe(t("bill_pay.chargeable").replace("{amount}", money("30.00")));
  });

  it("says the most a card can be charged above the action when no amount was typed", async () => {
    const el = await mount({ way: "share", tipsEnabled: false });
    await pick(el, "method", "card");
    el.refusal = { code: "bill.tip_not_allowed", chargeable: "30.00" };
    await el.updateComplete;

    expect(actions(el).error).toBe(t("bill_pay.chargeable").replace("{amount}", money("30.00")));
  });
});

describe("till-bill-pay-dialog: a card on the reader", () => {
  const practicePreview: AllocationPreview = {
    kind: "allocated",
    applied: "40.00",
    tip: "0.00",
    change: null,
    charged: "40.00",
  };

  async function card(over: Partial<TillBillPayDialog>) {
    const el = await mount({ way: "contribution", ...over });
    await type(el, "amount", "40");
    await pick(el, "method", "card");
    return el;
  }

  it("sends a card to the device's own reader, with its tip and no operation number", async () => {
    const el = await card({ cardReader: "stripe_terminal" });
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    await type(el, "cardTip", "4");

    expect(field(el, "externalRef")).toBeNull();
    await click(el, "[data-pay-continue]");
    expect(asked).toEqual([
      {
        choice: { kind: "contribution", amount: "40" },
        pay: { method: "card", addedTip: "4" },
        card: { entry: "reader" },
      },
    ]);
  });

  it("previews a practice card contribution before asking for the result", async () => {
    const el = await card({ cardReader: "simulator" });
    const asked = await previewed(el, practicePreview);
    expect(asked.card).toEqual({ entry: "reader" });
    expect(root(el).querySelector("[data-demo-reader-declined]")).toBeNull();
  });

  it("sends No answer at the demo reader with the confirmed contribution", async () => {
    const el = await card({ cardReader: "simulator" });
    const confirmed = capture(el, "bill-pay-confirm");
    await previewed(el, practicePreview);
    await click(el, "[data-pay-confirm]");
    expect(confirmed).toEqual([]);
    await click(el, "[data-demo-reader-attempting]");
    expect(confirmed).toEqual([{ simulationOutcome: "attempting" }]);
  });

  it("says to present the card while the reader is being asked", async () => {
    const el = await card({ cardReader: "stripe_terminal" });
    await previewed(el, {
      kind: "allocated",
      applied: "40.00",
      tip: "0.00",
      change: null,
      charged: "40.00",
    });
    expect(root(el).querySelector("[data-pay-collecting]")).toBeNull();

    el.busy = true;
    await el.updateComplete;

    expect(text(root(el).querySelector("[data-pay-collecting]"))).toBe(t("card.collecting"));
  });

  it.each([
    ["en", "The card was declined."],
    ["es", "La tarjeta se ha rechazado."],
  ])(
    "says a declined card was declined, and nothing more, above the action, in %s",
    async (locale, sentence) => {
      setLocale(locale);
      onTestFinished(() => setLocale("en"));
      const el = await mount({ refusal: { code: "declined" } });
      expect(actions(el).error).toBe(sentence);
    },
  );

  it("keeps a declined item chosen when it comes back to the bill under a new line number", async () => {
    const el = await mount();
    await pick(el, "line", "3");

    el.lines = [mainDish, beers, { ...tiramisu, lineNo: 4 }];
    el.refusal = { code: "declined" };
    await el.updateComplete;

    const box = payDishCheckbox(el, 4);
    expect(box.checked).toBe(true);
    expect(actions(el).error).toBe(t("bill_pay.card_declined"));
  });

  it("says a reader that could not reach the card network took nothing", async () => {
    const el = await mount({ refusal: { code: "card_network" } });
    expect(actions(el).error).toBe(t("bill_pay.card_unreachable"));
  });

  it("says a card still in progress holds its amount on the bill until it finishes", async () => {
    const el = await mount({ taken: { change: null, pending: "40.00" } });
    expect(text(root(el).querySelector("[data-pay-taken]"))).toBe(
      t("bill_pay.card_pending").replace("{amount}", money("40.00")),
    );
  });

  /** Continue and Take payment, answered with a card still in progress, as the app answers it. */
  async function pendingAfter(el: TillBillPayDialog, pending: string): Promise<PayRequest> {
    await pick(el, "method", "card");
    const asked = await previewed(el, {
      kind: "allocated",
      applied: pending,
      tip: "0.00",
      change: null,
      charged: pending,
    });
    el.asked = null;
    el.preview = null;
    el.balance = balanceOf({ beingPaidOn: { billId: "bill-3", billNumber: 3 } });
    el.taken = { change: null, pending };
    await el.updateComplete;
    return asked;
  }

  it.each(["en", "es"] as const)(
    "in %s, says a card still in progress for chosen items holds its amount on a bill of their own",
    async (locale) => {
      setLocale(locale);
      const el = await mount();
      await pick(el, "line", "3");
      expect((await pendingAfter(el, "6.00")).choice.kind).toBe("items");
      expect(text(root(el).querySelector("[data-pay-taken]"))).toBe(
        fill(t("bill_pay.card_pending_items"), { amount: money("6.00") }).replace(/\s+/g, " "),
      );
      expect(t("bill_pay.card_pending_items")).not.toBe(t("bill_pay.card_pending"));
    },
  );

  it("says a card in progress for every item is held on this bill, as the whole bill it pays", async () => {
    const el = await mount({ lines: [tiramisu] });
    await pick(el, "line", "3");
    expect((await pendingAfter(el, "6.00")).choice).toEqual({ kind: "whole" });
    expect(text(root(el).querySelector("[data-pay-taken]"))).toBe(
      t("bill_pay.card_pending").replace("{amount}", money("6.00")),
    );
  });
});

describe("till-bill-pay-dialog: a card already in progress", () => {
  const holding = balanceOf({
    reserved: "20.00",
    outstanding: "100.00",
    payments: [pendingCard],
  });

  it("keeps the online payment in the short list beside an unanswered reader", () => {
    const list = document.createElement("section");
    const online = {
      ...pendingCard,
      id: "phone",
      submissionId: "online",
      entry: "online",
    } as const;
    render(
      pendingRows({
        balance: balanceOf({ payments: [pendingCard, online] }),
        busy: false,
        checkPending: vi.fn(),
      }),
      list,
    );
    expect(text(list.querySelector('[data-payment="phone"]'))).toContain("Being paid online");
    expect(list.querySelectorAll("[data-check-pending]")).toHaveLength(1);
  });

  it("shows a pending online payment without a reader check", async () => {
    const el = await mount({
      paymentsOnly: true,
      checkPending: vi.fn(),
      balance: balanceOf({
        total: "20.00",
        outstanding: "0.00",
        reserved: "20.00",
        payments: [{ ...pendingCard, entry: "online" }],
      }),
    });
    const row = root(el).querySelector(`[data-payment="${pendingCard.id}"]`);
    expect(text(row)).toContain("Being paid online");
    expect(row?.querySelector("[data-check-pending]")).toBeNull();
  });

  it("shows a saved stop on reopening payments without offering it again", async () => {
    const el = await mount({
      paymentsOnly: true,
      cancelOnline: vi.fn(),
      balance: balanceOf({ payments: [{ ...pendingCard, entry: "online", stopRequested: true }] }),
    });
    expect(text(root(el).querySelector("[data-refund-state]"))).toBe(t("bill_pay.stop_requested"));
    expect(root(el).querySelector("[data-cancel-online]")).toBeNull();
  });

  async function chosen(method: "cash" | "card", over: Partial<TillBillPayDialog> = {}) {
    const el = await mount({ way: "contribution", balance: holding, ...over });
    await type(el, "amount", "40");
    await pick(el, "method", method);
    if (method === "cash") await type(el, "tendered", "40");
    return el;
  }
  const ask = (el: TillBillPayDialog) => root(el).querySelector("[data-pay-card-ask]");

  for (const cardReader of ["stripe_terminal", "none"] as const) {
    it(`asks before another card, sending nothing, with cardReader ${cardReader}`, async () => {
      const el = await chosen("card", { cardReader });
      const asked = capture<PayRequest>(el, "bill-pay-preview");
      await click(el, "[data-pay-continue]");

      expect(asked).toEqual([]);
      expect(text(ask(el))).toContain(t("bill_pay.card_in_progress_ask"));
      expect(button(el, "[data-pay-continue]").disabled).toBe(true);
      await click(el, "[data-pay-continue]");
      expect(asked).toEqual([]);
    });
  }

  it("takes another card when asked to, once", async () => {
    const el = await chosen("card", { cardReader: "stripe_terminal" });
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    await click(el, "[data-pay-continue]");
    await click(el, "[data-pay-card-ask-take]");

    expect(asked).toEqual([
      {
        choice: { kind: "contribution", amount: "40" },
        pay: { method: "card" },
        card: { entry: "reader" },
      },
    ]);
    expect(ask(el)).toBeNull();
  });

  it("goes back to the form without sending anything", async () => {
    const el = await chosen("card");
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    await click(el, "[data-pay-continue]");
    await click(el, "[data-pay-card-ask-back]");

    expect(ask(el)).toBeNull();
    expect(asked).toEqual([]);
    expect(button(el, "[data-pay-continue]").disabled).toBe(false);
  });

  it("does not press Continue from the keyboard while it asks", async () => {
    const el = await chosen("card");
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    await click(el, "[data-pay-continue]");
    const enter = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    field(el, "amount")!.shadowRoot!.querySelector("input")!.dispatchEvent(enter);
    await el.updateComplete;

    expect(enter.defaultPrevented).toBe(false);
    expect(asked).toEqual([]);
    expect(ask(el)).not.toBeNull();
  });

  it.each([
    [false, "[data-pay-continue]"],
    [true, "[data-quiet-pay-card]"],
  ])("returns keyboard focus after the second-card question (quiet %s)", async (quiet, start) => {
    const el = await mount({
      quiet,
      way: "contribution",
      balance: holding,
      cardReader: "stripe_terminal",
      equipment: equipmentWith(SECOND_READER),
    });
    await type(el, "amount", "40");
    if (quiet) await showCardQuote(el, "40.00");
    else await pick(el, "method", "card");
    await click(el, start);
    await expect.poll(() => root(el).activeElement).toBe(button(el, "[data-pay-card-ask-take]"));

    await click(el, "[data-pay-card-ask-back]");
    await expect.poll(() => root(el).activeElement).toBe(button(el, start));
  });

  it("stops asking once the form is changed", async () => {
    const el = await chosen("card");
    await click(el, "[data-pay-continue]");
    await pick(el, "method", "cash");

    expect(ask(el)).toBeNull();
  });

  it("asks nothing before cash", async () => {
    const el = await chosen("cash");
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    await click(el, "[data-pay-continue]");

    expect(asked).toHaveLength(1);
    expect(ask(el)).toBeNull();
  });

  it("asks nothing before a card when no card is in progress", async () => {
    const el = await chosen("card", {
      balance: balanceOf({ payments: [{ ...pendingCard, state: "received" }] }),
    });
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    await click(el, "[data-pay-continue]");

    expect(asked).toHaveLength(1);
    expect(ask(el)).toBeNull();
  });

  it("asks nothing before a card when the payment in progress is cash", async () => {
    const el = await chosen("card", {
      balance: balanceOf({ payments: [{ ...pendingCard, method: "cash", entry: null }] }),
    });
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    await click(el, "[data-pay-continue]");

    expect(asked).toHaveLength(1);
  });
});

describe("till-bill-pay-dialog: the bill's payments", () => {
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
  const refundOf = (appliedAmount: string, state: "pending" | "completed" | "failed") => ({
    id: `r-${state}`,
    paymentId: "pay-1",
    submissionId: `s-${state}`,
    appliedAmount,
    tipAmount: "0.00",
    reason: "Mal cobrado",
    state,
    createdAt: "2026-09-30T20:10:00.000Z",
    completedAt: null,
  });
  const cashPaid = paymentOf();
  const cardPaid = paymentOf({
    id: "pay-2",
    method: "card",
    applied: "30.00",
    tip: "5.00",
    tendered: null,
    change: null,
  });
  const cardAtReader = paymentOf({
    id: "pay-3",
    method: "card",
    applied: "20.00",
    tendered: null,
    change: null,
    state: "pending",
    receivedAt: null,
  });
  const declined = paymentOf({
    id: "pay-4",
    method: "card",
    applied: "20.00",
    tendered: null,
    change: null,
    state: "declined",
    receivedAt: null,
  });
  it("includes the remaining tip once in the cancelled bill's overpayment", async () => {
    const el = await mount({
      balance: balanceOf({
        cancelled: true,
        total: "0.00",
        received: "6.00",
        tips: "1.00",
        overpaid: "6.00",
        outstanding: "0.00",
        payments: [{ ...cardPaid, applied: "6.00", tip: "1.00" }],
      }),
    });
    expect(root(el).querySelector("[data-pay-tip-total]")).toBeNull();
    for (const selector of ["[data-pay-received]", "[data-pay-overpaid]"]) {
      expect(text(root(el).querySelector(selector))).toContain(money("7.00"));
    }
  });

  const rows = (el: TillBillPayDialog) => [...root(el).querySelectorAll("[data-payment]")];
  const row = (el: TillBillPayDialog, id: string) =>
    root(el).querySelector<HTMLElement>(`[data-payment="${id}"]`)!;

  it("shows earlier goodwill once alongside the resulting overpayment", async () => {
    const el = await mount({
      paymentsOnly: true,
      balance: balanceOf({
        total: "20.00",
        received: "30.00",
        outstanding: "-10.00",
        overpaid: "10.00",
        alreadyRefunded: "10.00",
        payments: [{ ...cardPaid, tip: "0.00", refunds: [refundOf("10.00", "completed")] }],
      }),
    });
    expect(text(root(el).querySelector("[data-pay-balance]"))).toMatch(
      /^Total €20\.00 Discount −\u2060?€10\.00 Paid €30\.00 Refunded −\u2060?€10\.00 Overpaid €10\.00$/,
    );
  });

  it("shows Paid once above View payments and puts Refund below the payment", async () => {
    await page.viewport(390, 844);
    onTestFinished(() => page.viewport(414, 896));
    const el = await mount({ paymentsOnly: true, balance: balanceOf({ payments: [cashPaid] }) });
    expect(root(el).querySelector("[data-already-refunded]")).toBeNull();
    const paid = root(el).querySelectorAll("[data-pay-received]");
    expect([...paid].map((node) => text(node))).toEqual([
      `${t("bill_pay.paid")} ${money("50.00")}`,
    ]);
    const payment = row(el, "pay-1");
    const amount = document.createRange();
    amount.selectNodeContents(
      payment.querySelector("wt-menu-row")!.shadowRoot!.querySelector(".value")!,
    );
    expect(amount.getClientRects()).toHaveLength(1);
    expect(
      payment.querySelector("[data-payment-refund]")!.getBoundingClientRect().top,
    ).toBeGreaterThanOrEqual(payment.querySelector("wt-menu-row")!.getBoundingClientRect().bottom);
  });

  it("orders money by venue time and keeps the original payment numbers and refund links", async () => {
    const el = await mount({
      balance: balanceOf({
        timeZone: "America/New_York",
        payments: [
          paymentOf({
            by: "Ana",
            hasTicket: true,
            givenBack: "4.00",
            left: "50.00",
            tipLeft: "0.00",
            refunds: [
              {
                ...refundOf("4.00", "completed"),
                by: "Pat",
                method: "cash",
                completedAt: "2026-09-30T20:12:00Z",
              },
            ],
          }),
          { ...cardPaid, receivedAt: "2026-09-30T20:15:00Z" },
        ],
        keeps: [{ by: "Sam", at: "2026-09-30T20:11:00Z", amount: "5.00" }],
      }),
    });
    const history = [
      ...root(el).querySelectorAll<HTMLElementTagNameMap["wt-menu-row"]>(
        "[data-pay-payments] wt-menu-row",
      ),
    ];
    expect(history.map((r) => r.value)).toEqual([
      money("50.00"),
      "",
      "−" + money("4.00"),
      money("35.00"),
    ]);
    expect(row(el, "pay-1").querySelector("[data-payment-given-back]")).toBeNull();
    expect(history[0]!.description).toMatch(/16:00.*Ana/);
    expect(history[1]!.description).toMatch(/16:11.*Sam/);
    expect(history[2]!.description).toMatch(/16:12.*Pat/);
    expect(
      history[2]!.closest("li")!.querySelector('[data-payment-refund-ack="r-completed"]'),
    ).not.toBeNull();
    expect(
      history[3]!
        .closest("li")!
        .querySelector('[data-payment-refund="pay-2"]')!
        .getAttribute("aria-label"),
    ).toBe(t("bill_pay.refund_label").replace("{n}", "2").replace("{amount}", money("35.00")));
    expect(text(root(el).querySelector("[data-pay-received]"))).toContain(money("85.00"));
    expect(text(root(el).querySelector("[data-pay-refund-total]"))).toContain(money("-4.00"));
  });

  it("keeps Tip at zero after a full tip refund and identifies only the card destination", async () => {
    const el = await mount({
      balance: balanceOf({
        tips: "0.00",
        payments: [
          {
            ...cardPaid,
            cardLast4: "3721",
            refunds: [
              { ...refundOf("0.00", "completed"), tipAmount: "5.00" },
              { ...refundOf("2.00", "completed"), id: "cash-return", method: "cash" },
            ],
          },
        ],
      }),
    });
    const returns = root(el).querySelectorAll<HTMLElementTagNameMap["wt-menu-row"]>(
      "[data-payment-refunded] wt-menu-row",
    );
    expect.soft(returns[0]!.label).toBe("Refunded to card 3721");
    expect(returns[1]!.label).toBe(t("find_page.history_cash"));
    expect(text(root(el).querySelector("[data-pay-tip-total]"))).toContain(money("0.00"));
    expect(text(root(el).querySelector("[data-pay-received]"))).toContain(money("35.00"));
    expect(text(root(el).querySelector("[data-pay-refund-total]"))).toContain(money("-7.00"));
  });

  it("separates received money including held money and tips from completed and waiting refunds", async () => {
    const el = await mount({
      balance: balanceOf({
        received: "76.00",
        tips: "5.00",
        payments: [
          paymentOf({
            applied: "48.00",
            held: "2.00",
            refunds: [
              refundOf("2.00", "completed"),
              refundOf("3.00", "pending"),
              refundOf("4.00", "failed"),
            ],
          }),
          cardPaid,
          cardAtReader,
          declined,
        ],
      }),
    });
    expect(text(root(el).querySelector("[data-pay-received]"))).toContain(money("85.00"));
    expect(text(root(el).querySelector("[data-pay-refund-total]"))).toContain(money("-2.00"));
    expect(text(root(el).querySelector("[data-pay-balance]"))).toMatch(/Total.*Tip.*Paid/s);
    expect(text(root(el).querySelector("[data-pay-tip-total]"))).toContain(money("5.00"));
  });

  it("lists each payment with how it was paid, what it paid off, its tip and its state", async () => {
    const el = await mount({
      balance: balanceOf({ payments: [cashPaid, cardPaid, cardAtReader, declined] }),
    });

    expect(text(root(el).querySelector("[data-pay-payments] h3"))).toBe(t("bill_pay.payments"));
    expect(rows(el).map((each) => each.getAttribute("data-payment"))).toEqual([
      "pay-1",
      "pay-2",
      "pay-3",
      "pay-4",
    ]);
    const card = row(el, "pay-2");
    const summary = card.querySelector("wt-menu-row")!;
    expect(text(card)).not.toContain(t("tender.card"));
    expect(text(card)).not.toContain(money("5.00"));
    expect(summary.value).toBe(money("35.00"));
    expect(summary.description).toContain(
      t("find_page.includes_tip").replace("{amount}", money("5.00")),
    );
    expect(summary.label).toBe(t("tender.card"));
    expect(summary.description).toMatch(/tip\n/);
    expect(text(card)).not.toContain(t("bill_pay.applied"));
    expect(row(el, "pay-1").querySelector("wt-menu-row")!.label).toContain(t("tender.cash"));
    expect(text(row(el, "pay-1"))).not.toContain(money("50.00"));
    expect(text(row(el, "pay-4"))).toContain(t("bill_pay.state_declined"));
  });

  it("shows a card still at the reader as in progress, with no line sending staff elsewhere", async () => {
    const el = await mount({ balance: balanceOf({ payments: [cardAtReader] }) });

    const said = text(row(el, "pay-3"));
    const pending = row(el, "pay-3").querySelector("wt-menu-row")!;
    expect(pending.label).toBe("Card · " + money("20.00"));
    expect(pending.value).toBe("");
    expect(pending.querySelector("wt-icon")!.getAttribute("name")).toBe("clock");
    expect(said).toContain(t("bill_pay.refund_waiting"));
    expect(said).not.toMatch(SENDS_ELSEWHERE);
    expect(row(el, "pay-3").querySelector("[data-payment-refund]")).toBeNull();
  });

  it.each([
    ["none", "SumUp does not show the refund yet.", "Last checked Yesterday 21:16."],
    ["unreachable", "SumUp cannot be reached.", "Last tried Yesterday 21:16."],
  ] as const)(
    "shows the last SumUp lookup in View payments (%s)",
    async (lastLookupAnswer, reply, when) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      onTestFinished(() => void vi.useRealTimers());
      vi.setSystemTime(new Date("2026-10-01T10:00:00Z"));
      const refund = {
        ...refundOf("8.00", "pending"),
        tipAmount: "0.50",
        provider: "sumup",
        createdAt: "2026-09-30T19:14:00.000Z",
        sentAt: "2026-09-30T19:14:00.000Z",
        lastLookupAt: "2026-09-30T19:16:00.000Z",
        lastLookupAnswer,
      };
      const el = await mount({
        paymentsOnly: true,
        balance: balanceOf({
          timeZone: "Europe/Madrid",
          payments: [{ ...cardPaid, refunds: [refund] }],
        }),
      });
      const row = root(el).querySelector("[data-payment-refunded] wt-menu-row")!;
      const totals = root(el).querySelector("[data-pay-balance]")!;
      expect(text(totals.querySelector("[data-waiting-refund] dt"))).toBe(
        "Refund waiting for SumUp",
      );
      expect(totals.querySelector("[data-waiting-refund] dd")?.textContent).toBe("−\u2060€8.50");
      expect(totals.querySelector("[data-pay-refunding]")).toBeNull();
      expect(text(row)).toBe("Waiting for SumUp");
      expect(text(row.shadowRoot)).toContain(reply);
      expect(text(row.shadowRoot)).toContain(when);
      expect(text(row.shadowRoot)).toContain("21:14");
    },
  );

  it("distinguishes a count from a manager's record and keeps the original refund time", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => void vi.useRealTimers());
    vi.setSystemTime(new Date("2026-09-30T20:00:00Z"));
    const sent = {
      ...refundOf("8.00", "failed"),
      tipAmount: "0.50",
      provider: "sumup",
      by: "Alex",
      createdAt: "2026-09-30T19:14:00.000Z",
      sentAt: "2026-09-30T19:14:00.000Z",
    };
    const recorded = { recordedBy: "Jo", recordedAt: "2026-09-30T19:30:00.000Z" };
    const el = await mount({
      balance: balanceOf({
        timeZone: "Europe/Madrid",
        payments: [
          {
            ...cardPaid,
            refunds: [
              { ...sent, countedBy: "Sam", countedAt: "2026-09-30T19:18:00.000Z" },
              { ...sent, ...recorded, id: "manager-no" },
              {
                ...sent,
                ...recorded,
                id: "manager-yes",
                state: "completed",
                completedAt: recorded.recordedAt,
              },
            ],
          },
        ],
      }),
    });
    const [count, no, yes] = root(el).querySelectorAll<HTMLElementTagNameMap["wt-menu-row"]>(
      "[data-payment-refunded] wt-menu-row",
    );
    expect(text(count!)).toBe("Counted as not refunded by Sam · 21:18");
    expect(count!.label).toContain(money("8.50"));
    expect(text(count!.shadowRoot)).toContain("It may still go through.");
    expect(text(no!)).toBe("Not refunded, recorded by Jo · 21:30");
    expect(text(no!.shadowRoot)).not.toContain("Recorded by Jo");
    expect(yes!.value).toBe("−" + money("8.50"));
    expect(text(yes!.shadowRoot)).toContain("Recorded by Jo · 21:30");
    expect(text(yes!.shadowRoot)).toContain("21:14 · by Alex");
  });

  it.each([
    ["2026-10-01T10:00:00Z", true],
    ["2026-10-07T19:14:00Z", false],
  ] as const)(
    "dates an earlier count and limits its warning to one week at %s",
    async (now, warns) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      onTestFinished(() => void vi.useRealTimers());
      vi.setSystemTime(new Date(now));
      const sentAt = "2026-09-30T19:14:00Z";
      const refund = {
        ...refundOf("8.00", "failed"),
        provider: "sumup",
        createdAt: sentAt,
        sentAt,
        countedBy: "Sam",
        countedAt: "2026-09-30T19:18:00Z",
      };
      const el = await mount({
        balance: balanceOf({
          timeZone: "Europe/Madrid",
          payments: [{ ...cardPaid, refunds: [refund] }],
        }),
      });
      const row = root(el).querySelector("[data-payment-refunded] wt-menu-row")!;
      expect(text(row.shadowRoot).includes("It may still go through.")).toBe(warns);
      if (warns) expect(text(row)).toContain("Yesterday 21:18");
    },
  );

  it("names SumUp on sent refunds but never attributes an unsent failure to it", async () => {
    const sent = {
      provider: "sumup",
      createdAt: "2026-09-30T20:09:00.000Z",
      sentAt: "2026-09-30T20:10:00.000Z",
    };
    const el = await mount({
      balance: balanceOf({
        timeZone: "Europe/Madrid",
        payments: [
          {
            ...cardPaid,
            refunds: [
              { ...refundOf("1.00", "failed"), ...sent, completedAt: "2026-09-30T20:11:00.000Z" },
              {
                ...refundOf("2.00", "completed"),
                ...sent,
                completedAt: "2026-09-30T20:12:00.000Z",
              },
              {
                ...refundOf("3.00", "failed"),
                id: "unsent",
                createdAt: "2026-09-30T20:15:00.000Z",
              },
            ],
          },
        ],
      }),
    });
    const [failed, completed, unsent] = root(el).querySelectorAll(
      "[data-payment-refunded] wt-menu-row",
    );
    expect(text(failed!)).toBe("Not refunded, confirmed by SumUp");
    expect(text(completed!.shadowRoot)).toContain("Confirmed by SumUp");
    expect(text(failed!.shadowRoot)).toContain("22:09");
    expect(text(completed!.shadowRoot)).toContain("22:09");
    expect(text(unsent!)).toBe("Did not go through");
  });

  it("shows each refund of a payment: given back, waiting for the card provider, or failed", async () => {
    const el = await mount({
      balance: balanceOf({
        payments: [
          paymentOf({
            method: "card",
            refunds: [
              { ...refundOf("10.00", "completed"), method: "cash" },
              refundOf("5.00", "failed"),
              refundOf("5.00", "pending"),
            ],
          }),
        ],
      }),
    });

    expect(
      [
        ...root(el).querySelectorAll<HTMLElementTagNameMap["wt-menu-row"]>(
          "[data-payment-refunded] wt-menu-row",
        ),
      ].map((r) => [r.label, r.value]),
    ).toEqual([
      [t("find_page.history_cash"), "−" + money("10.00")],
      ["Refund of €5.00 to the card", ""],
      ["Refund of €5.00 to the card", ""],
    ]);
    const returns = root(el).querySelectorAll("[data-payment-refunded]");
    expect(getComputedStyle(returns[1]!).borderTopWidth).toBe("1px");
    expect(text(returns[1]!.querySelector("wt-menu-row"))).toContain("Did not go through");
    expect(text(returns[2]!.querySelector("wt-menu-row"))).toContain(
      "Waiting for the card provider",
    );
  });

  it("offers Refund on each received payment with money left to give back, and says which it is", async () => {
    const el = await mount({
      balance: balanceOf({
        payments: [
          cashPaid,
          cardPaid,
          cardAtReader,
          declined,
          paymentOf({ id: "pay-5", refunds: [refundOf("50.00", "completed")] }),
        ],
      }),
    });
    const offeredOn = [...root(el).querySelectorAll("[data-payment-refund]")].map((each) =>
      each.getAttribute("data-payment-refund"),
    );
    const asked = capture<{ paymentId: string }>(el, "bill-refund");

    await click(el, '[data-payment-refund="pay-2"]');

    expect(offeredOn).toEqual(["pay-1", "pay-2"]);
    expect(text(button(el, '[data-payment-refund="pay-2"]'))).toBe(t("bill_pay.refund"));
    expect(button(el, '[data-payment-refund="pay-2"]').getAttribute("aria-label")).toBe(
      t("bill_pay.refund_label").replace("{n}", "2").replace("{amount}", money("35.00")),
    );
    expect(asked).toEqual([{ paymentId: "pay-2" }]);
  });

  it("offers no refund once the bill is paid, nor while the dialog is busy", async () => {
    const closed = await mount({ balance: balanceOf({ status: "settled", payments: [cashPaid] }) });
    expect(root(closed).querySelector("[data-payment-refund]")).toBeNull();

    const busy = await mount({ busy: true, balance: balanceOf({ payments: [cashPaid] }) });
    expect(button(busy, '[data-payment-refund="pay-1"]').disabled).toBe(true);
  });

  it("lists nothing on a bill with no payments", async () => {
    const el = await mount();
    expect(root(el).querySelector("[data-pay-payments]")).toBeNull();
  });

  it("says of a refund only that it waits, failed or emailed an address staff had not seen", async () => {
    const el = await mount({ balance: balanceOf({ payments: [cashPaid] }) });
    const said = async (refunded: TillBillPayDialog["refunded"]) => {
      el.refunded = refunded;
      await el.updateComplete;
      return text(root(el).querySelector("[data-pay-refunded]"));
    };
    const with20 = (key: Parameters<typeof t>[0]) => t(key).replace("{amount}", money("20.00"));

    const made = { state: "completed", amount: "20.00", terminal: false } as const;
    expect(await said({ ...made, method: "cash", emailedTo: "anna@example.com" })).toBe(
      "The correction is being emailed to anna@example.com.",
    );
    expect(await said({ ...made, method: "cash" })).toBe("");
    expect(await said({ ...made, method: "outside_waitron" })).toBe("");
    expect(await said({ ...made, method: "card" })).toBe("");
    expect(await said({ ...made, method: "card", terminal: true })).toBe("");
    expect(await said({ state: "pending", amount: "20.00", method: "card", terminal: false })).toBe(
      with20("bill_refund.pending"),
    );
    const waited = { id: "r-1", state: "pending", amount: "20.00", method: "card" } as const;
    expect(await said({ ...waited, terminal: false })).toBe(with20("bill_refund.pending"));
    const at = "2026-09-30T20:10:00.000Z";
    const amounts = { appliedAmount: "20.00", tipAmount: "0.00", createdAt: at, completedAt: at };
    const done = { id: "r-1", state: "completed", ...amounts };
    el.balance = balanceOf({ payments: [{ ...cashPaid, refunds: [done as BillRefundView] }] });
    expect(await said({ ...waited, terminal: false })).toBe("");
    expect(await said({ state: "failed", amount: "20.00", method: "card", terminal: false })).toBe(
      with20("bill_refund.failed"),
    );
    expect(await said(null)).toBe("");
  });

  it("says that SumUp already refunded a failed refund's payment, only when the box says so", async () => {
    const el = await mount({ balance: balanceOf({ payments: [cashPaid] }) });
    const said = async (returned?: string) => {
      const refund = {
        state: "failed",
        appliedAmount: "4.00",
        tipAmount: "0.00",
        returned,
      } as BillRefundView;
      const open = { payment: { method: "card" }, asked: {} } as BillRefunding;
      el.refunded = refundNoticeOf(open, { refund });
      await el.updateComplete;
      return text(root(el).querySelector("[data-pay-refunded]"));
    };
    expect(await said("20.00")).toBe("SumUp shows €20.00 already refunded.");
    expect(await said()).toBe(
      "The card refund of €4.00 did not go through, so nothing was refunded.",
    );
  });
});

for (const locale of ["en", "es"]) {
  it(`decimal input amount follows ${locale}`, async () => {
    setLocale(locale);
    const el = await mount({ way: "contribution" });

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

describe("till-bill-pay-dialog: on a handheld", () => {
  const handheld = (over: Partial<TillBillPayDialog> = {}) =>
    mount({
      handheld: true,
      way: undefined,
      cardReader: "stripe_terminal",
      takesReaderCard: true,
      takesCash: true,
      takesManualCard: true,
      equipment: equipmentWith(SECOND_READER),
      ...over,
    });
  const radios = (el: TillBillPayDialog, name: string) =>
    [...root(el).querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)].map((radio) => ({
      value: radio.value,
      label: text(radio.closest("label")),
      checked: radio.checked,
      disabled: radio.disabled,
    }));

  it("offers the shared choices in Spanish with Whole bill selected at the top", async () => {
    setLocale("es");
    const el = await handheld({ quiet: true, takesManualCard: false });
    const choices = [...root(el).querySelectorAll<HTMLElement>("[data-quiet-pay-way]")];
    expect(
      choices.map((choice) => [
        choice.dataset.quietPayWay,
        text(choice.shadowRoot!.querySelector('[part="label"]')),
        text(choice.shadowRoot!.querySelector('[part="hint"]')),
        choice.shadowRoot!.querySelector("button")!.getAttribute("aria-pressed") === "true",
      ]),
    ).toEqual([
      ["whole", t("bill_pay.way_whole", "es"), "120,00 €", true],
      ["share", t("bill_pay.way_share", "es"), "", false],
      ["items", t("bill_pay.way_items", "es"), "", false],
      ["contribution", t("bill_pay.way_contribution", "es"), "", false],
    ]);
    expect(text(root(el).querySelector("[data-quiet-pay-card]"))).toBe("Cobrar 120,00 €");
    expect(text(root(el).querySelector("[data-quiet-pay-cash]"))).toBe("Efectivo");
    expect(root(el).querySelector("[data-quiet-pay-manual]")).toBeNull();
  });

  it("titles itself with the table", async () => {
    setLocale("es");
    const el = await handheld({ tableName: "Table 4" });
    expect(root(el).querySelector<HTMLElement & { heading: string }>("wt-dialog")!.heading).toBe(
      "Cobrar · Table 4",
    );
  });

  it.each([
    ["en", "whole", "Pay"],
    ["es", "whole", "Cobrar"],
    ["en", "contribution", "Pay"],
  ] as const)(
    "titles a bill with no table without saying part of it (%s, %s)",
    async (locale, way, heading) => {
      setLocale(locale);
      const el = await handheld({ tableName: "", way });
      expect(root(el).querySelector<HTMLElement & { heading: string }>("wt-dialog")!.heading).toBe(
        heading,
      );
    },
  );

  it("keeps Whole bill, and Continue, disabled until the balance has been read", async () => {
    const el = await handheld({ balance: null });
    const whole = radios(el, "way").find((radio) => radio.value === "whole")!;
    expect(whole).toMatchObject({ value: "whole", checked: true, disabled: true });
    expect(button(el, "[data-pay-continue]").disabled).toBe(true);

    el.balance = balanceOf({ outstanding: "62.40" });
    await el.updateComplete;
    expect(radios(el, "way").find((radio) => radio.value === "whole")!.disabled).toBe(false);
    expect(button(el, "[data-pay-continue]").disabled).toBe(false);
  });

  it("asks the server for the whole current bill on the card reader", async () => {
    const el = await handheld({ balance: balanceOf({ outstanding: "80.00" }) });
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    el.balance = balanceOf({ outstanding: "62.40" });
    await el.updateComplete;
    await click(el, "[data-pay-continue]");

    expect(asked).toEqual([
      {
        choice: { kind: "whole" },
        pay: { method: "card" },
        card: { entry: "reader" },
      },
    ]);
  });

  it("starts on the way it was opened with", async () => {
    const el = await handheld({ way: "share" });
    expect(radios(el, "way").find((radio) => radio.checked)!.value).toBe("share");
  });

  it.each([
    [true, true, true, ["card", "cash", "manual"], "card"],
    [true, true, false, ["card", "cash"], "card"],
    [true, false, true, ["card", "manual"], "card"],
    [true, false, false, ["card"], "card"],
    [false, true, true, ["cash", "manual"], "cash"],
    [false, true, false, ["cash"], "cash"],
    [false, false, true, ["manual"], "manual"],
    [false, false, false, [], null],
  ] as const)(
    "with reader card %s, cash %s and another card machine %s offers %j, chosen %s",
    async (card, cash, manual, offeredMethods, chosen) => {
      const el = await handheld({
        takesReaderCard: card,
        takesCash: cash,
        takesManualCard: manual,
      });
      const methods = radios(el, "method");
      expect(methods.map((radio) => radio.value)).toEqual(offeredMethods);
      expect(methods.find((radio) => radio.checked)?.value ?? null).toBe(chosen);
      const none = root(el).querySelector("[data-pay-no-method]");
      if (chosen === null) {
        expect(text(none)).toBe(t("bill_pay.no_method"));
        expect(button(el, "[data-pay-continue]").disabled).toBe(true);
        const asked = capture<PayRequest>(el, "bill-pay-preview");
        await click(el, "[data-pay-continue]");
        expect(asked).toEqual([]);
      } else {
        expect(none).toBeNull();
        expect(button(el, "[data-pay-continue]").disabled).toBe(false);
      }
    },
  );

  it("offers and chooses a reader card where the profile takes one but no reader is held yet", async () => {
    const el = await handheld({ cardReader: "none", takesCash: false });
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    expect(radios(el, "method").map(({ value, checked }) => [value, checked])).toEqual([
      ["card", true],
      ["manual", false],
    ]);
    expect(field(el, "externalRef")).toBeNull();
    await click(el, "[data-pay-continue]");

    expect(asked).toEqual([
      {
        choice: { kind: "whole" },
        pay: { method: "card" },
        card: { entry: "reader" },
      },
    ]);
  });

  it("keeps Continue disabled on Whole bill while nothing is left to pay", async () => {
    const el = await handheld({ balance: balanceOf({ outstanding: "0.00" }) });
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    expect(button(el, "[data-pay-continue]").disabled).toBe(true);
    await click(el, "[data-pay-continue]");
    expect(asked).toEqual([]);

    await pick(el, "way", "contribution");
    await type(el, "amount", "5");
    expect(button(el, "[data-pay-continue]").disabled).toBe(false);
  });

  it("marks no field for a refused amount on Whole bill, which shows none, and says it at the bottom", async () => {
    const el = await handheld({
      refusal: { code: "management.request_invalid", field: "amount" },
    });
    expect(actions(el).error).toBe(codeMessage("management.request_invalid"));

    await pick(el, "way", "contribution");
    el.refusal = { code: "management.request_invalid", field: "amount" };
    await el.updateComplete;
    expect(field(el, "amount")!.error).not.toBe("");
  });

  it("takes another card machine with its operation number, as a hand-keyed card", async () => {
    const el = await handheld({ sumUpConnected: true });
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    expect(field(el, "externalRef")).toBeNull();
    await pick(el, "method", "manual");
    expect(field(el, "externalRef")).not.toBeNull();
    await type(el, "externalRef", " 000123 ");
    const source = page.elementLocator(el).getByRole("radio", { name: t("tender.outside_sumup") });
    await expect.element(source).toBeChecked();
    await type(el, "externalMachine", " Spare Solo ");
    await click(el, "[data-pay-continue]");

    expect(asked).toEqual([
      {
        choice: { kind: "whole" },
        pay: { method: "card" },
        card: {
          entry: "manual",
          externalRef: "000123",
          externalProvider: "connected_account",
          externalMachine: "Spare Solo",
        },
      },
    ]);
  });

  it("asks before another card machine while a card is in progress on the bill", async () => {
    const el = await handheld({ balance: balanceOf({ payments: [pendingCard] }) });
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    await pick(el, "method", "manual");
    await click(el, "[data-pay-continue]");

    expect(asked).toEqual([]);
    expect(text(root(el).querySelector("[data-pay-card-ask]"))).toContain(
      t("bill_pay.card_in_progress_ask"),
    );
    await click(el, "[data-pay-card-ask-take]");
    expect(asked).toEqual([
      {
        choice: { kind: "whole" },
        pay: { method: "card" },
        card: { entry: "manual", externalProvider: "other" },
      },
    ]);
  });

  it("on a counter till offers four ways and two methods, with no table title", async () => {
    // The two methods are also pinned by "offers cash by default, with no line about taking it at
    // a till" above.
    const el = await mount({ takesManualCard: true, tableName: "Table 4" });
    expect(radios(el, "way").map((radio) => radio.value)).toEqual([
      "contribution",
      "share",
      "items",
      "whole",
    ]);
    expect(radios(el, "method").map((radio) => radio.value)).toEqual(["cash", "card"]);
    expect(root(el).querySelector<HTMLElement & { heading: string }>("wt-dialog")!.heading).toBe(
      t("bill_pay.title"),
    );
  });
});

describe("till-bill-pay-dialog: the reader and printer on a handheld", () => {
  const handheld = (over: Partial<TillBillPayDialog> = {}) =>
    mount({
      handheld: true,
      way: undefined,
      cardReader: "stripe_terminal",
      takesReaderCard: true,
      takesCash: true,
      takesManualCard: true,
      balance: balanceOf({ total: "20.80", outstanding: "20.80" }),
      equipment: equipmentWith(SECOND_READER),
      ...over,
    });
  const row = (el: TillBillPayDialog) =>
    root(el).querySelector<HTMLElement & { open: boolean; updateComplete: Promise<unknown> }>(
      "till-pay-equipment",
    );
  const summary = async (el: TillBillPayDialog) => {
    await row(el)!.updateComplete;
    return text(row(el)!.shadowRoot!.querySelector("[data-pay-equipment-summary]"));
  };
  const cardPreview: AllocationPreview = {
    kind: "allocated",
    applied: "20.80",
    tip: "0.00",
    change: null,
    charged: "20.80",
  };

  it("names Lector 2 and Barra in the closed row, and Take payment names the reader it charges", async () => {
    setLocale("es");
    const el = await handheld();
    const confirmed = capture<Record<string, unknown>>(el, "bill-pay-confirm");

    expect(row(el)!.open).toBe(false);
    expect(await summary(el)).toBe("Lector 2 · ticket en Barra");
    await previewed(el, cardPreview);
    expect(row(el)).not.toBeNull();
    expect(text(button(el, "[data-pay-confirm]"))).toBe(
      `Cobrar ${money("20.80")} en Lector 2`.replace(/\s+/g, " "),
    );

    await click(el, "[data-pay-confirm]");
    expect(confirmed).toEqual([{ readerId: "r2" }]);
  });

  it("charges the reader picked while the confirmation is shown", async () => {
    setLocale("es");
    const el = await handheld();
    const confirmed = capture<Record<string, unknown>>(el, "bill-pay-confirm");
    await previewed(el, cardPreview);

    el.equipment = equipmentWith(THIRD_READER);
    await el.updateComplete;
    expect(text(button(el, "[data-pay-confirm]"))).toBe(
      `Cobrar ${money("20.80")} en Lector 3`.replace(/\s+/g, " "),
    );
    await click(el, "[data-pay-confirm]");
    expect(confirmed).toEqual([{ readerId: "r3" }]);
  });

  it("opens the row and holds Continue while Card has no reader; cash needs none", async () => {
    const el = await handheld({ equipment: equipmentWith(null) });
    const asked = capture<PayRequest>(el, "bill-pay-preview");

    expect(row(el)!.open).toBe(true);
    expect(button(el, "[data-pay-continue]").disabled).toBe(true);
    await click(el, "[data-pay-continue]");
    expect(asked).toEqual([]);

    await pick(el, "method", "cash");
    await type(el, "tendered", "25");
    expect(button(el, "[data-pay-continue]").disabled).toBe(false);
    await pick(el, "method", "manual");
    expect(button(el, "[data-pay-continue]").disabled).toBe(false);
  });

  it("holds Continue on Card until the equipment has been read, without opening the row", async () => {
    const el = await handheld({ equipment: null });
    expect(row(el)!.open).toBe(false);
    expect(button(el, "[data-pay-continue]").disabled).toBe(true);

    el.equipment = equipmentWith(SECOND_READER);
    await el.updateComplete;
    expect(button(el, "[data-pay-continue]").disabled).toBe(false);
  });

  it("holds Continue and Take payment while an equipment change is out, whatever the method", async () => {
    const el = await handheld({ equipmentBusy: true });
    const confirmed = capture<unknown>(el, "bill-pay-confirm");
    expect(button(el, "[data-pay-continue]").disabled).toBe(true);
    await pick(el, "method", "manual");
    expect(button(el, "[data-pay-continue]").disabled).toBe(true);

    el.equipmentBusy = false;
    await el.updateComplete;
    await previewed(el, cardPreview);
    el.equipmentBusy = true;
    await el.updateComplete;
    expect(button(el, "[data-pay-confirm]").disabled).toBe(true);
    await click(el, "[data-pay-confirm]");
    expect(confirmed).toEqual([]);
  });

  it("sends nothing when a change goes out between the drawing and the press", async () => {
    const el = await handheld();
    const asked = capture<PayRequest>(el, "bill-pay-preview");
    const confirmed = capture<unknown>(el, "bill-pay-confirm");
    el.equipmentBusy = true;
    button(el, "[data-pay-continue]").click();
    await el.updateComplete;
    expect(asked).toEqual([]);

    el.equipmentBusy = false;
    await el.updateComplete;
    await previewed(el, cardPreview);
    el.equipment = equipmentWith(null);
    button(el, "[data-pay-confirm]").click();
    await el.updateComplete;
    expect(confirmed).toEqual([]);
  });

  it("opens the row by itself once the reader is lost, and leaves it to the waiter after", async () => {
    const el = await handheld();
    expect(row(el)!.open).toBe(false);
    el.equipment = equipmentWith(null);
    await el.updateComplete;
    expect(row(el)!.open).toBe(true);

    el.equipment = equipmentWith(THIRD_READER);
    await el.updateComplete;
    expect(row(el)!.open).toBe(true);
  });

  it("keeps the row closed while the reader is being picked up by itself, then opens it only if none came", async () => {
    const picked = await handheld({ equipment: equipmentWith(null), autoPicking: true });
    expect(row(picked)!.open).toBe(false);
    picked.equipment = equipmentWith(SECOND_READER);
    picked.autoPicking = false;
    await picked.updateComplete;
    expect(row(picked)!.open).toBe(false);
    picked.remove();

    const refused = await handheld({ equipment: equipmentWith(null), autoPicking: true });
    expect(row(refused)!.open).toBe(false);
    refused.autoPicking = false;
    await refused.updateComplete;
    expect(row(refused)!.open).toBe(true);
  });

  it("opens the row on Cambiar", async () => {
    const el = await handheld();
    await row(el)!.updateComplete;
    row(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay-equipment-change]")!.click();
    await el.updateComplete;
    expect(row(el)!.open).toBe(true);
  });

  it("starts closed again when the dialog is opened again with a ready reader", async () => {
    const first = await handheld({ equipment: equipmentWith(null) });
    expect(row(first)!.open).toBe(true);
    const closed = capture<unknown>(first, "bill-pay-close");
    await click(first, "[data-pay-close]");
    await expect.poll(() => closed.length).toBe(1);
    first.remove();

    const again = await handheld();
    expect(row(again)!.open).toBe(false);
  });

  it("on a practice phone offers instant outcomes without a hardware reader id", async () => {
    const el = await handheld({
      cardReader: "simulator",
      equipment: null,
      fixedReader: { name: t("card.instant_simulator") },
    });
    const confirmed = capture<Record<string, unknown>>(el, "bill-pay-confirm");
    expect(button(el, "[data-pay-continue]").disabled).toBe(false);
    const asked = await previewed(el, cardPreview);
    expect(asked.card).toEqual({ entry: "reader" });
    await click(el, "[data-pay-confirm]");
    await click(el, "[data-demo-reader-declined]");
    expect(confirmed).toStrictEqual([{ simulationOutcome: "declined" }]);

    el.busy = true;
    el.readerPaymentInFlight = true;
    await el.updateComplete;
    expect(root(el).querySelector("till-card-waiting, [data-pay-collecting]")).toBeNull();
    el.busy = false;
    el.readerPaymentInFlight = false;

    el.equipment = equipmentWith(null);
    el.asked = null;
    el.preview = null;
    await el.updateComplete;
    row(el)!.open = true;
    await row(el)!.updateComplete;
    const combobox = row(el)!.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      'wt-combobox[name="cardReaderId"]',
    )!;
    expect(combobox.disabled).toBe(true);
  });

  describe("the row's QR", () => {
    afterEach(() => vi.restoreAllMocks());

    async function scanning() {
      vi.spyOn(navigator.mediaDevices, "getUserMedia").mockReturnValue(new Promise(() => {}));
      const el = await handheld({ canScan: true, way: "contribution" });
      await type(el, "amount", "10");
      await pick(el, "method", "cash");
      await type(el, "tendered", "20");
      await row(el)!.updateComplete;
      row(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay-qr]")!.click();
      await el.updateComplete;
      return el;
    }
    const scanner = (el: TillBillPayDialog) => root(el).querySelector("till-equipment-scanner");
    const radios = (el: TillBillPayDialog, name: string) => [
      ...root(el).querySelectorAll<HTMLInputElement>(`input[name="${name}"]`),
    ];

    it("opens the camera in place of the form, for either kind of sticker", async () => {
      setLocale("es");
      const el = await scanning();

      expect(scanner(el)).not.toBeNull();
      expect(scanner(el)!.getAttribute("kind")).toBe("any");
      expect(text(root(el).querySelector("[data-pay-scan-heading]"))).toBe("Escanear código QR");
      expect(text(button(el, "[data-pay-scan-back]"))).toBe("Volver");
      expect(root(el).querySelector("[data-pay-way]")).toBeNull();
      expect(row(el)).toBeNull();
      expect(root(el).querySelector("[data-pay-continue]")).toBeNull();
    });

    it("Back brings the form back as it was: way, amount and method kept", async () => {
      const el = await scanning();

      await click(el, "[data-pay-scan-back]");

      expect(scanner(el)).toBeNull();
      expect(radios(el, "way").find((radio) => radio.checked)!.value).toBe("contribution");
      expect(field(el, "amount")!.value).toBe("10");
      expect(radios(el, "method").find((radio) => radio.checked)!.value).toBe("cash");
      expect(field(el, "tendered")!.value).toBe("20");
    });

    it("from the confirmation, Back brings the confirmation back", async () => {
      vi.spyOn(navigator.mediaDevices, "getUserMedia").mockReturnValue(new Promise(() => {}));
      const el = await handheld({ canScan: true });
      await previewed(el, cardPreview);
      await row(el)!.updateComplete;
      row(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay-qr]")!.click();
      await el.updateComplete;
      expect(root(el).querySelector("[data-pay-confirm]")).toBeNull();

      await click(el, "[data-pay-scan-back]");

      expect(text(button(el, "[data-pay-confirm]"))).toBe(
        t("bill_pay.take_on_reader")
          .replace("{amount}", () => money("20.80"))
          .replace("{reader}", () => "Lector 2")
          .replace(/\s+/g, " "),
      );
    });

    it("a sticker read sends its kind and id, and the form comes back", async () => {
      const el = await scanning();
      const stickers = capture<unknown>(el, "pay-equipment-sticker");

      scanner(el)!.dispatchEvent(
        new CustomEvent("equipment-scanned", {
          detail: { id: "r3", kind: "reader" },
          bubbles: true,
          composed: true,
        }),
      );
      await el.updateComplete;

      expect(stickers).toEqual([{ kind: "reader", id: "r3" }]);
      expect(scanner(el)).toBeNull();
      expect(radios(el, "way").find((radio) => radio.checked)!.value).toBe("contribution");
      expect(field(el, "amount")!.value).toBe("10");
    });

    it("the scanner's own event stops at the sheet, which sends only the sticker", async () => {
      const el = await scanning();
      const scanned = capture<unknown>(el, "equipment-scanned");

      scanner(el)!.dispatchEvent(
        new CustomEvent("equipment-scanned", {
          detail: { id: "r3", kind: "reader" },
          bubbles: true,
          composed: true,
        }),
      );
      await el.updateComplete;

      expect(scanned).toEqual([]);
    });
  });

  it("shows none of this on a counter till", async () => {
    const el = await mount({ cardReader: "stripe_terminal", equipment: equipmentWith(null) });
    const confirmed = capture<Record<string, unknown>>(el, "bill-pay-confirm");
    expect(row(el)).toBeNull();
    await pick(el, "method", "card");
    await pick(el, "line", "1");
    expect(button(el, "[data-pay-continue]").disabled).toBe(false);
    await previewed(el, cardPreview);
    expect(text(button(el, "[data-pay-confirm]"))).toBe(t("bill_pay.take"));
    await click(el, "[data-pay-confirm]");
    expect(confirmed).toEqual([{}]);
  });
});

describe("till-bill-pay-dialog: the locked confirmation (A796 default 7)", () => {
  const box = (el: TillBillPayDialog) => root(el).querySelector("[data-pay-unanswered]");
  const title = (el: TillBillPayDialog) =>
    text(root(el).querySelector("[data-pay-unanswered-title]"));
  const confirm = (el: TillBillPayDialog) =>
    root(el).querySelector<HTMLElement & { disabled: boolean; loading: boolean }>(
      "[data-pay-confirm]",
    )!;

  async function locked(over: Partial<TillBillPayDialog> = {}) {
    const el = await mount(over);
    await pick(el, "line", "1");
    await type(el, "tendered", "40");
    await previewed(el, cashPreview("35.00", "5.00"));
    el.confirmationLocked = true;
    el.refusal = { code: "network" };
    await el.updateComplete;
    return el;
  }

  it("titles a locked confirmation 'Payment not confirmed' and says the message once, under the form", async () => {
    const el = await locked();

    expect(box(el)!.getAttribute("role")).toBe("status");
    expect(title(el)).toBe(t("bill_pay.unanswered_title"));
    expect(actions(el).error).toBe(t("bill_pay.unconfirmed"));
    expect(text(box(el))).not.toContain(t("bill_pay.unconfirmed"));
  });

  it("keeps the cash words on a locked cash payment checked again", async () => {
    const el = await locked();
    el.refusal = { code: "network", checkedAgain: true };
    await el.updateComplete;

    await expect
      .poll(() =>
        text(root(el).querySelector("wt-dialog")!.shadowRoot!.querySelector("[data-error]")),
      )
      .toBe(`${t("bill_pay.unconfirmed")} ${t("bill_pay.recheck_or_manager")}`);
    expect(actions(el).error).toBe(
      `${t("bill_pay.unconfirmed")} ${t("bill_pay.recheck_or_manager")}`,
    );
    const drawn = (await formMessageOf(actions(el) as unknown as WtFormActions))!;
    expect(drawn.getAttribute("role")).toBe("alert");
    expect(text(drawn)).toBe(`${t("bill_pay.unconfirmed")} ${t("bill_pay.recheck_or_manager")}`);
    expect(drawn.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      confirm(el).getBoundingClientRect().top,
    );
  });

  for (const locale of ["es", "en"] as const) {
    it(`labels the locked resend Check again, and keeps Back disabled (${locale})`, async () => {
      setLocale(locale);
      const el = await locked();

      expect(text(confirm(el))).toBe(t("bill_pay.recheck"));
      if (locale === "es") expect(text(confirm(el))).toBe("Comprobar de nuevo");
      expect(confirm(el).disabled).toBe(false);
      expect(button(el, "[data-pay-back]").disabled).toBe(true);
    });
  }

  it("keeps Check again beside the unanswered Items message on a reader payment", async () => {
    const el = await locked();
    el.asked = { ...el.asked!, pay: { method: "card" }, card: { entry: "reader" } };
    el.refusal = { code: "network", checkedAgain: true };
    await el.updateComplete;
    expect(actions(el).error).toBe(t("card.payment_unconfirmed"));
    expect(text(confirm(el))).toBe(t("bill_pay.recheck"));
  });

  it("titles a payment still out 'Waiting for the server' and holds its button", async () => {
    const el = await locked();
    el.refusal = { code: "sending" };
    el.busy = true;
    await el.updateComplete;

    expect(title(el)).toBe(t("bill_pay.sending_title"));
    expect(actions(el).error).toBe(t("bill_pay.sending"));
    expect(text(box(el))).not.toContain(t("bill_pay.sending"));
    expect(confirm(el).disabled).toBe(true);
    expect(confirm(el).loading).toBe(true);
  });

  it("shows no box and today's label when not locked", async () => {
    const el = await mount();
    expect(box(el)).toBeNull();
    await pick(el, "line", "1");
    await type(el, "tendered", "40");
    await previewed(el, cashPreview("35.00", "5.00"));
    el.refusal = { code: "network" };
    await el.updateComplete;

    expect(box(el)).toBeNull();
    expect(text(confirm(el))).toBe(t("bill_pay.take"));
  });

  it("puts the box at the top of a locked form too", async () => {
    const el = await mount({ confirmationLocked: true, refusal: { code: "network" } });
    expect(title(el)).toBe(t("bill_pay.unanswered_title"));
    expect(actions(el).error).toBe(t("bill_pay.unconfirmed"));
  });

  it("on a handheld, a locked resend names no reader, disables the row, and is not held by the equipment", async () => {
    setLocale("es");
    const el = await mount({
      handheld: true,
      way: undefined,
      cardReader: "stripe_terminal",
      takesReaderCard: true,
      takesCash: true,
      takesManualCard: true,
      balance: balanceOf({ total: "20.80", outstanding: "20.80" }),
      equipment: equipmentWith(SECOND_READER),
    });
    const confirmed = capture<Record<string, unknown>>(el, "bill-pay-confirm");
    await previewed(el, {
      kind: "allocated",
      applied: "20.80",
      tip: "0.00",
      change: null,
      charged: "20.80",
    });
    el.confirmationLocked = true;
    el.refusal = { code: "network" };
    el.equipment = null;
    await el.updateComplete;

    const row = root(el).querySelector<HTMLElement & { disabled: boolean }>("till-pay-equipment")!;
    expect(row.disabled).toBe(true);
    expect(confirm(el).disabled).toBe(false);
    expect(text(confirm(el))).toBe("Comprobar de nuevo");
    await click(el, "[data-pay-confirm]");
    expect(confirmed).toEqual([{}]);

    el.equipment = equipmentWith(SECOND_READER);
    el.equipmentBusy = true;
    await el.updateComplete;
    expect(confirm(el).disabled).toBe(false);
    expect(text(confirm(el))).toBe("Comprobar de nuevo");
    await click(el, "[data-pay-confirm]");
    expect(confirmed).toEqual([{}, {}]);
  });

  it("asks nothing about a card in progress while locked", async () => {
    const el = await mount({
      way: "contribution",
      cardReader: "stripe_terminal",
      balance: balanceOf({ reserved: "20.00", outstanding: "100.00", payments: [pendingCard] }),
    });
    await type(el, "amount", "40");
    await pick(el, "method", "card");
    el.confirmationLocked = true;
    el.refusal = { code: "network" };
    await el.updateComplete;
    const asked = capture<PayRequest>(el, "bill-pay-preview");

    await click(el, "[data-pay-continue]");
    expect(asked).toHaveLength(1);
    expect(root(el).querySelector("[data-pay-card-ask]")).toBeNull();
  });

  it.each(["sending", "not_checked", "payment_failed"] as const)(
    "says the app's %s refusal in its own words",
    async (code) => {
      const el = await mount({ refusal: { code } });
      expect(actions(el).error).toBe(t(`bill_pay.${code}`));
    },
  );
});

describe("till-bill-pay-dialog: the card at the table (A796)", () => {
  const cardPreview: AllocationPreview = {
    kind: "allocated",
    applied: "20.80",
    tip: "0.00",
    change: null,
    charged: "20.80",
  };
  const waiting = (el: TillBillPayDialog) => root(el).querySelector("till-card-waiting");
  const inWaiting = (el: TillBillPayDialog, selector: string) =>
    text(waiting(el)?.shadowRoot?.querySelector(selector) ?? null);
  const since = (time: string) => t("bill_pay.waiting_since").replace("{time}", time);

  afterEach(() => {
    vi.useRealTimers();
  });

  /** A handheld's card confirmation for 20,80 € on Lector 2, Take payment pressed and the send
   * out. */
  async function sent(
    over: Partial<TillBillPayDialog> = {},
    checkMs = 0,
    timerOptions?: Parameters<typeof vi.useFakeTimers>[0],
  ) {
    const el = await mount({
      handheld: true,
      way: undefined,
      cardReader: "stripe_terminal",
      takesReaderCard: true,
      takesCash: true,
      takesManualCard: true,
      balance: balanceOf({ total: "20.80", outstanding: "20.80" }),
      equipment: equipmentWith(SECOND_READER),
      ...over,
    });
    const confirmed = capture<Record<string, unknown>>(el, "bill-pay-confirm");
    await previewed(el, cardPreview);
    vi.useFakeTimers(timerOptions);
    await click(el, "[data-pay-confirm]");
    el.busy = true;
    await vi.advanceTimersByTimeAsync(checkMs);
    el.readerPaymentInFlight = true;
    await el.updateComplete;
    await waiting(el)?.updateComplete;
    return { el, confirmed };
  }

  it("while the card is at the reader, the sheet is one panel: the card, the amount on the reader, and the time waited, with no buttons", async () => {
    const { el } = await sent();

    expect(waiting(el)).not.toBeNull();
    expect(inWaiting(el, "[data-pay-collecting]")).toBe("Tap or insert the card");
    expect(inWaiting(el, "[data-pay-waiting-amount]")).toBe(money("20.80"));
    expect(inWaiting(el, "[data-pay-waiting-reader]")).toBe("Lector 2");
    expect(inWaiting(el, "[data-pay-waiting-since]")).toBe(since("0:00"));
    expect(waiting(el)!.shadowRoot!.textContent).not.toContain("The reader is in charge now");
    expect(root(el).querySelector("wt-button")).toBeNull();
    expect(root(el).querySelector("[data-pay-balance]")).toBeNull();
    expect(root(el).querySelector("till-pay-equipment")).toBeNull();
    expect(
      root(el).querySelector<HTMLElement & { dismissible: boolean }>("wt-dialog")!.dismissible,
    ).toBe(false);
  });

  it("counts each second from the reader send after a delayed price check", async () => {
    const { el } = await sent({}, 12_000);

    expect(inWaiting(el, "[data-pay-waiting-since]")).toBe(since("0:00"));

    await vi.advanceTimersByTimeAsync(12_000);
    await waiting(el)!.updateComplete;
    expect(inWaiting(el, "[data-pay-waiting-since]")).toBe(since("0:12"));
    await vi.advanceTimersByTimeAsync(60_000);
    await waiting(el)!.updateComplete;
    expect(inWaiting(el, "[data-pay-waiting-since]")).toBe(since("1:12"));
  });

  it.each(["refused", "unavailable"] as const)(
    "shows a %s stop on the shared line while waiting for the card",
    async (readerStop) => {
      const { el } = await sent({ readerStop });
      const line = root(el).querySelector("[data-pay-stop-status] .form-message[role=alert]");
      expect(text(line)).toBe(
        t(
          readerStop === "refused"
            ? "bill_pay.stop_refused"
            : "bill_pay.stop_unavailable_at_reader",
        ),
      );
      expect(inWaiting(el, "[data-pay-waiting-amount]")).toBe(money("20.80"));
    },
  );

  it("keeps Cancel payment visible on a phone held sideways", async () => {
    await page.viewport(844, 390);
    onTestFinished(() => {
      setLocale("en");
      return page.viewport(414, 896);
    });
    setLocale("es");
    const { el } = await sent({ readerStop: "ready" });
    const cancel = root(el).querySelector<WtButton>("[data-pay-cancel-reader]")!;
    await cancel.updateComplete;
    expect(cancel.getBoundingClientRect().bottom).toBeLessThanOrEqual(390);
    expect(
      cancel.getBoundingClientRect().top - waiting(el)!.getBoundingClientRect().bottom,
    ).toBeCloseTo(24, 0);
    cancel.click();
    expect(root(el).activeElement).toBe(root(el).querySelector("[data-pay-stop-status]"));
    expect(getComputedStyle(root(el).activeElement!).outlineStyle).toBe("none");
  });

  it("keeps naming the reader the payment was sent to when the phone's reader changes", async () => {
    const { el } = await sent();

    el.equipment = equipmentWith(THIRD_READER);
    await el.updateComplete;
    await waiting(el)!.updateComplete;
    expect(inWaiting(el, "[data-pay-waiting-reader]")).toBe("Lector 2");
  });

  it("stops its clock when the send ends, and when the sheet goes", async () => {
    const readerTimers: Parameters<typeof vi.useFakeTimers>[0] = {
      toFake: ["Date", "setInterval", "clearInterval"],
    };
    const { el } = await sent({}, 0, readerTimers);
    expect(vi.getTimerCount()).toBe(1);

    el.busy = false;
    await el.updateComplete;
    expect(waiting(el)).toBeNull();
    expect(vi.getTimerCount()).toBe(0);

    const again = await sent({}, 0, readerTimers);
    expect(vi.getTimerCount()).toBe(1);
    again.el.remove();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("after a decline, offers Try again and retries on the phone's reader now", async () => {
    const { el, confirmed } = await sent();
    el.equipment = equipmentWith(THIRD_READER);
    el.busy = false;
    el.refusal = { code: "declined" };
    await el.updateComplete;

    expect(waiting(el)).toBeNull();
    expect(actions(el).error).toBe(t("bill_pay.card_declined"));
    expect(text(button(el, "[data-pay-confirm]"))).toBe("Try again");
    await click(el, "[data-pay-confirm]");
    expect(confirmed).toEqual([{ readerId: "r2" }, { readerId: "r3" }]);
  });

  it("shows a tap's notice under the panel while the card is at the reader", async () => {
    const { el } = await sent();
    el.notice = { message: t("equipment.picked_up").replace("{item}", "Lector 3"), tone: "info" };
    await el.updateComplete;

    expect(waiting(el)).not.toBeNull();
    expect(text(root(el).querySelector("[data-pay-notice]"))).toBe(
      t("equipment.picked_up").replace("{item}", "Lector 3"),
    );
  });

  it("a retry after a decline shows the panel again, naming the reader it was sent to", async () => {
    const { el } = await sent();
    el.equipment = equipmentWith(THIRD_READER);
    el.busy = false;
    el.refusal = { code: "declined" };
    await el.updateComplete;

    await click(el, "[data-pay-confirm]");
    el.busy = true;
    el.readerPaymentInFlight = true;
    await el.updateComplete;
    await waiting(el)?.updateComplete;
    expect(inWaiting(el, "[data-pay-waiting-reader]")).toBe("Lector 3");
  });

  it("a send that gets no answer leaves the panel for the locked confirmation, as today", async () => {
    const { el } = await sent();
    el.confirmationLocked = true;
    el.refusal = { code: "sending" };
    await el.updateComplete;

    expect(waiting(el)).toBeNull();
    expect(text(root(el).querySelector("[data-pay-unanswered-title]"))).toBe(
      t("bill_pay.sending_title"),
    );
    expect(button(el, "[data-pay-confirm]").disabled).toBe(true);
  });

  it("a counter till keeps today's muted line and its buttons while the card is at the reader", async () => {
    const el = await mount({ way: "contribution", cardReader: "stripe_terminal" });
    await type(el, "amount", "20.80");
    await pick(el, "method", "card");
    await previewed(el, cardPreview);
    await click(el, "[data-pay-confirm]");
    el.busy = true;
    await el.updateComplete;

    expect(waiting(el)).toBeNull();
    expect(text(root(el).querySelector("[data-pay-collecting]"))).toBe(t("card.collecting"));
    expect(button(el, "[data-pay-confirm]")).not.toBeNull();
    expect(button(el, "[data-pay-back]")).not.toBeNull();

    el.busy = false;
    el.refusal = { code: "declined" };
    await el.updateComplete;
    expect(text(button(el, "[data-pay-confirm]"))).toBe(t("bill_pay.take"));
  });
});

describe("till-bill-pay-dialog: the next guest on a handheld", () => {
  const handheld = (over: Partial<TillBillPayDialog> = {}) =>
    mount({
      handheld: true,
      way: undefined,
      cardReader: "stripe_terminal",
      takesReaderCard: true,
      takesCash: true,
      takesManualCard: true,
      equipment: equipmentWith(SECOND_READER),
      balance: balanceOf({ total: "62.40", outstanding: "62.40" }),
      ...over,
    });
  const card = (applied: string): AllocationPreview => ({
    kind: "allocated",
    applied,
    tip: "0.00",
    change: null,
    charged: applied,
  });
  const next = (el: TillBillPayDialog) => root(el).querySelector<HTMLElement>("[data-pay-next]");
  const nextShare = (n: number, m: number) =>
    t("bill_pay.next_share").replace("{n}", String(n)).replace("{m}", String(m));

  /** A card payment confirmed and answered as the app answers it: the request, then the taken
   * payment with the bill's new balance. */
  async function pay(
    el: TillBillPayDialog,
    outstanding: string,
    taken: TillBillPayDialog["taken"] = { change: null },
  ): Promise<PayRequest> {
    const asked = await previewed(el, card("20.80"));
    const confirmed = capture(el, "bill-pay-confirm");
    await click(el, "[data-pay-confirm]");
    expect(confirmed).toHaveLength(1);
    el.busy = true;
    await el.updateComplete;
    el.busy = false;
    el.asked = null;
    el.preview = null;
    el.balance = balanceOf({ total: "62.40", outstanding });
    el.taken = taken;
    await el.updateComplete;
    return asked;
  }

  async function share(el: TillBillPayDialog, people: string): Promise<void> {
    await pick(el, "way", "share");
    await splitAmong(el, Number(people));
  }

  it("after the first of three shares, shows the payment taken and offers the second of three, with no form", async () => {
    const el = await handheld();
    await share(el, "3");
    await pay(el, "41.60");

    expect(text(next(el))).toBe(nextShare(2, 3));
    expect(text(root(el).querySelector("[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    expect(root(el).querySelector("[data-pay-close]")).not.toBeNull();
    expect(root(el).querySelector("[data-pay-continue]")).toBeNull();
    expect(root(el).querySelector("[data-pay-way]")).toBeNull();
  });

  it("the next guest's form keeps the equal share among one fewer, so its preview is a share among two", async () => {
    const el = await handheld();
    await share(el, "3");
    await pay(el, "41.60");
    await click(el, "[data-pay-next]");

    expect(root(el).querySelector<HTMLInputElement>('input[name="way"]:checked')!.value).toBe(
      "share",
    );
    expect(await guestsStillToPay(el)).toBe(2);
    expect(next(el)).toBeNull();
    const asked = await pay(el, "20.80");
    expect(asked.choice).toEqual({ kind: "share", shareOf: 2 });

    expect(text(next(el))).toBe(nextShare(3, 3));
    await click(el, "[data-pay-next]");
    expect(await guestsStillToPay(el)).toBe(1);
  });

  it("a count the waiter edits by hand starts a new run from that count", async () => {
    const el = await handheld();
    await share(el, "3");
    await pay(el, "41.60");
    await click(el, "[data-pay-next]");
    await splitAmong(el, 4);
    await pay(el, "20.80");

    expect(text(next(el))).toBe(nextShare(2, 4));
    await click(el, "[data-pay-next]");
    expect(await guestsStillToPay(el)).toBe(3);
  });

  it("a change of way starts a new run", async () => {
    const el = await handheld();
    await share(el, "3");
    await pay(el, "41.60");
    await click(el, "[data-pay-next]");
    await pick(el, "way", "contribution");
    await share(el, "2");
    await pay(el, "20.80");

    expect(text(next(el))).toBe(nextShare(2, 2));
  });

  it("a change of way and back, with the count left as shown, starts a new run from that count", async () => {
    const el = await handheld();
    await share(el, "3");
    await pay(el, "41.60");
    await click(el, "[data-pay-next]");
    await pick(el, "way", "contribution");
    await pick(el, "way", "share");
    expect(await guestsStillToPay(el)).toBe(2);
    await pay(el, "20.80");

    expect(text(next(el))).toBe(nextShare(2, 2));
  });

  it("the app's own call to paymentAccepted, made while the last payment is still shown, counts no share", async () => {
    const el = await handheld();
    await share(el, "3");
    await pay(el, "41.60");
    await click(el, "[data-pay-next]");
    await previewed(el, card("20.80"));
    await click(el, "[data-pay-confirm]");
    el.paymentAccepted();
    el.asked = null;
    el.preview = null;
    el.balance = balanceOf({ total: "62.40", outstanding: "20.80" });
    el.taken = { change: null };
    await el.updateComplete;

    expect(text(next(el))).toBe(nextShare(3, 3));
  });

  it("a refund made from the next view ends the run: no next guest, and the next share starts afresh", async () => {
    const el = await handheld();
    await share(el, "3");
    await pay(el, "41.60");
    el.taken = null;
    el.refunded = { state: "completed", amount: "20.80", method: "card", terminal: false };
    el.balance = balanceOf({ total: "62.40", outstanding: "62.40" });
    await el.updateComplete;

    expect(next(el)).toBeNull();
    expect(root(el).querySelector("[data-pay-continue]")).not.toBeNull();
    expect(await guestsStillToPay(el)).toBeNull();
    await splitAmong(el, 3);
    el.refunded = null;
    await pay(el, "41.60");
    expect(text(next(el))).toBe(nextShare(2, 3));
  });

  it("a later read that shows nothing owing ends the next-guest offer", async () => {
    const el = await handheld();
    await share(el, "3");
    await pay(el, "41.60");
    expect(next(el)).not.toBeNull();

    el.balance = balanceOf({ total: "62.40", received: "62.40", outstanding: "0.00" });
    await el.updateComplete;

    expect(next(el)).toBeNull();
    expect(root(el).querySelector("[data-pay-continue]")).not.toBeNull();
  });

  it("keeps the count of the next share on one line", async () => {
    setLocale("es");
    const el = await handheld();
    await share(el, "3");
    await pay(el, "41.60");

    const count = next(el)!.querySelector("[data-pay-next-count]")!;
    expect(text(count)).toBe("(2 de 3)");
    expect(getComputedStyle(count).whiteSpace).toBe("nowrap");
  });

  it("a counter till that takes an equal share keeps today's form, with no next guest", async () => {
    const el = await mount({ way: "share", takesCash: false, cardReader: "stripe_terminal" });
    await splitAmong(el, 3);
    await previewed(el, card("40.00"));
    const confirmed = capture(el, "bill-pay-confirm");
    await click(el, "[data-pay-confirm]");
    expect(confirmed).toHaveLength(1);
    el.busy = true;
    await el.updateComplete;
    el.busy = false;
    el.asked = null;
    el.preview = null;
    el.balance = balanceOf({ received: "40.00", outstanding: "80.00" });
    el.taken = { change: null };
    await el.updateComplete;

    expect(next(el)).toBeNull();
    expect(root(el).querySelector("[data-pay-continue]")).not.toBeNull();
    expect(await guestsStillToPay(el)).toBeNull();
    expect(text(root(el).querySelector("[data-pay-taken]"))).toBe(t("bill_pay.taken"));
  });

  it("after a contribution, offers the next guest and starts again on Contribution with the amount empty", async () => {
    const el = await handheld();
    await pick(el, "way", "contribution");
    await type(el, "amount", "20.80");
    await pay(el, "41.60");

    expect(text(next(el))).toBe(t("bill_pay.next"));
    await click(el, "[data-pay-next]");
    expect(root(el).querySelector<HTMLInputElement>('input[name="way"]:checked')!.value).toBe(
      "contribution",
    );
    expect(field(el, "amount")!.value).toBe("");
  });

  it("names the reader a card was charged on, under the payment taken", async () => {
    setLocale("es");
    const el = await handheld();
    await share(el, "3");
    await pay(el, "41.60", { change: null, reader: "Lector 2", charged: "20.80" });

    expect(text(root(el).querySelector("[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    expect(text(root(el).querySelector("[data-pay-taken-reader]"))).toBe(
      "20,80 € con tarjeta en Lector 2",
    );
  });

  it("says the change to give for cash, with no reader line", async () => {
    const el = await handheld();
    await share(el, "3");
    await pay(el, "41.60", { change: "4.20" });

    expect(text(root(el).querySelector("[data-pay-taken]"))).toBe(
      t("bill_pay.taken_change").replace("{amount}", money("4.20")),
    );
    expect(root(el).querySelector("[data-pay-taken-reader]")).toBeNull();
    expect(text(next(el))).toBe(nextShare(2, 3));
  });

  it("a card still in progress warns not to take that guest's money another way, sends staff nowhere else, and offers the next guest with no count", async () => {
    const el = await handheld();
    await share(el, "3");
    await pay(el, "41.60", { change: null, pending: "20.80" });

    const warning = root(el).querySelector("[data-pay-uncertain]");
    expect(text(warning!.querySelector("[data-pay-uncertain-title]"))).toBe(
      t("bill_pay.uncertain_title"),
    );
    expect(text(root(el).querySelector("[data-pay-taken]"))).toBe(
      t("bill_pay.uncertain").replace("{amount}", money("20.80")),
    );
    expect(text(warning)).not.toMatch(SENDS_ELSEWHERE);
    expect(text(next(el))).toBe(t("bill_pay.next"));
    expect(root(el).querySelector("[data-pay-continue]")).toBeNull();

    await click(el, "[data-pay-next]");
    expect(root(el).querySelector<HTMLInputElement>('input[name="way"]:checked')!.value).toBe(
      "share",
    );
    expect(await guestsStillToPay(el)).toBe(2);
  });

  it("a card in progress that is then received shows it taken, and the count of the next share again", async () => {
    const el = await handheld();
    await share(el, "3");
    await pay(el, "41.60", { change: null, pending: "20.80" });

    el.taken = { change: null, settled: true };
    await el.updateComplete;

    expect(root(el).querySelector("[data-pay-uncertain]")).toBeNull();
    expect(text(root(el).querySelector("[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    expect(text(next(el))).toBe(nextShare(2, 3));
  });

  it.each(["declined", "payment_failed"] as const)(
    "a card in progress that is then %s says so on the form and ends the run of shares",
    async (code) => {
      const el = await handheld();
      await share(el, "3");
      await pay(el, "41.60", { change: null, pending: "20.80" });

      el.taken = null;
      el.balance = balanceOf({ total: "62.40", outstanding: "62.40" });
      el.refusal = { code };
      await el.updateComplete;

      expect(next(el)).toBeNull();
      expect(root(el).querySelector("[data-pay-uncertain]")).toBeNull();
      expect(root(el).querySelector("[data-pay-continue]")).not.toBeNull();
      expect(actions(el).error).toBe(
        t(code === "declined" ? "bill_pay.card_declined" : "bill_pay.payment_failed"),
      );
      expect(await guestsStillToPay(el)).toBeNull();
    },
  );

  it("a counter till keeps today's sentence for a card still in progress, with no warning", async () => {
    const el = await mount({ taken: { change: null, pending: "40.00" } });
    expect(root(el).querySelector("[data-pay-uncertain]")).toBeNull();
    expect(text(root(el).querySelector("[data-pay-taken]"))).toBe(
      t("bill_pay.card_pending").replace("{amount}", money("40.00")),
    );
  });

  it("a handheld whose card is still in progress shows its warning and the card's row in progress, neither sending staff elsewhere", async () => {
    const el = await handheld({
      taken: { change: null, pending: "20.00" },
      balance: balanceOf({
        total: "62.40",
        reserved: "20.00",
        outstanding: "42.40",
        payments: [pendingCard],
      }),
    });

    const warning = root(el).querySelector("[data-pay-uncertain]");
    expect(text(warning?.querySelector("[data-pay-taken]") ?? null)).toBe(
      t("bill_pay.uncertain").replace("{amount}", money("20.00")),
    );
    expect(text(warning)).not.toMatch(SENDS_ELSEWHERE);
    const said = text(root(el).querySelector(`[data-payment="${pendingCard.id}"]`));
    expect(said).toContain(t("bill_pay.refund_waiting"));
    expect(said).not.toMatch(SENDS_ELSEWHERE);
  });

  it("a handheld with no warning of its own shows another card's row in progress, sending staff nowhere else", async () => {
    const el = await handheld({
      balance: balanceOf({
        total: "62.40",
        reserved: "20.00",
        outstanding: "42.40",
        payments: [pendingCard],
      }),
    });

    expect(root(el).querySelector("[data-pay-uncertain]")).toBeNull();
    const said = text(root(el).querySelector(`[data-payment="${pendingCard.id}"]`));
    expect(said).toContain(t("bill_pay.refund_waiting"));
    expect(said).not.toMatch(SENDS_ELSEWHERE);
  });

  it("a counter till shows today's sentence and the card's row in progress, neither sending staff elsewhere", async () => {
    const el = await mount({
      taken: { change: null, pending: "20.00" },
      balance: balanceOf({ reserved: "20.00", outstanding: "100.00", payments: [pendingCard] }),
    });

    expect(text(root(el).querySelector("[data-pay-taken]"))).toBe(
      t("bill_pay.card_pending").replace("{amount}", money("20.00")),
    );
    const said = text(root(el).querySelector(`[data-payment="${pendingCard.id}"]`));
    expect(said).toContain(t("bill_pay.refund_waiting"));
    expect(said).not.toMatch(SENDS_ELSEWHERE);
  });

  it("still shows the payment taken until Take the next is pressed", async () => {
    const el = await handheld();
    await share(el, "3");
    await pay(el, "41.60", { change: null, pending: "20.80" });
    expect(el.showsTaken).toBe(true);

    await click(el, "[data-pay-next]");

    expect(el.showsTaken).toBe(false);
  });

  it("no longer shows the payment taken once its form is changed", async () => {
    const el = await handheld();
    await share(el, "3");
    await pay(el, "0.00", { change: null, pending: "20.80" });
    expect(next(el)).toBeNull();
    expect(el.showsTaken).toBe(true);

    await splitAmong(el, 5);

    expect(el.showsTaken).toBe(false);
  });

  it("a card in progress not charged after the sheet moved on ends the run, clearing the count the form will open on", async () => {
    const el = await handheld();
    await share(el, "3");
    const pending = { change: null, pending: "20.80" };
    await pay(el, "41.60", pending);

    el.cardEnded(pending, false);
    await el.updateComplete;

    expect(next(el)).not.toBeNull();
    await click(el, "[data-pay-next]");
    expect(await guestsStillToPay(el)).toBeNull();
  });

  it("a card in progress not charged leaves the count in a form already open", async () => {
    const el = await handheld();
    await share(el, "3");
    const pending = { change: null, pending: "20.80" };
    await pay(el, "41.60", pending);
    await click(el, "[data-pay-next]");

    el.cardEnded(pending, false);
    await el.updateComplete;

    expect(await guestsStillToPay(el)).toBe(2);
  });

  it("a card not charged while Split equally is open drops its guest from the screen at once", async () => {
    const el = await handheld();
    await share(el, "3");
    const pending = { change: null, pending: "20.80" };
    await pay(el, "41.60", pending);
    await click(el, "[data-pay-next]");
    el.quiet = true;
    await pick(el, "way", "share");
    const split = root(el).querySelector("till-split-equally")!;
    await split.updateComplete;
    expect(split.paid).toEqual([
      {
        amount: "20.80",
        method: "card",
        tip: "0.00",
        state: "card",
        printer: { kind: "ready", id: "p1", name: "Barra" },
      },
    ]);

    el.cardEnded(pending, false);
    await el.updateComplete;

    expect(split.paid).toEqual([]);
  });

  it("a card not charged ends no run that did not count it in progress", async () => {
    const el = await handheld();
    await share(el, "3");
    await pay(el, "41.60");

    el.cardEnded({ change: null, pending: "20.80" }, false);
    await el.updateComplete;

    expect(text(next(el))).toBe(nextShare(2, 3));
  });

  it("a card counted in progress that is not charged ends the run, though a later card was received since", async () => {
    const el = await handheld();
    await share(el, "3");
    const first = { change: null, pending: "20.80" };
    await pay(el, "41.60", first);
    await click(el, "[data-pay-next]");
    await pay(el, "20.80", { change: null, pending: "20.80" });
    el.taken = { change: null, settled: true };
    await el.updateComplete;
    expect(text(next(el))).toBe(nextShare(3, 3));

    el.cardEnded(first, false);
    await el.updateComplete;

    expect(text(next(el))).toBe(t("bill_pay.next"));
    await click(el, "[data-pay-next]");
    expect(await guestsStillToPay(el)).toBeNull();
  });

  it("a card in progress outside a run of shares that is then declined says so on the form", async () => {
    const el = await handheld();
    await pay(el, "41.60", { change: null, pending: "20.80" });
    expect(next(el)).not.toBeNull();

    el.taken = null;
    el.refusal = { code: "declined" };
    await el.updateComplete;

    expect(next(el)).toBeNull();
    expect(actions(el).error).toBe(t("bill_pay.card_declined"));
  });

  it("a card counted in progress and then charged no longer ends the run on a later decline", async () => {
    const el = await handheld();
    await share(el, "3");
    const pending = { change: null, pending: "20.80" };
    await pay(el, "41.60", pending);

    el.cardEnded(pending, true);
    el.refusal = { code: "declined" };
    await el.updateComplete;

    expect(next(el)).not.toBeNull();
  });

  it("the sheet's notice shows beside the next-guest offer too", async () => {
    const el = await handheld();
    await share(el, "3");
    await pay(el, "41.60");
    el.notice = { message: "Something to know", tone: "info" };
    await el.updateComplete;

    expect(next(el)).not.toBeNull();
    expect(text(root(el).querySelector("[data-pay-notice]"))).toBe("Something to know");
  });

  it("a payment that leaves nothing owing offers no next guest", async () => {
    const el = await handheld();
    await share(el, "3");
    await pay(el, "0.00");

    expect(next(el)).toBeNull();
    expect(root(el).querySelector("[data-pay-continue]")).not.toBeNull();
  });

  it("a counter till keeps today's form after a share, with the count empty and no reader line", async () => {
    const el = await mount({ way: "share" });
    await splitAmong(el, 3);
    el.taken = { change: null, reader: "Lector 2", charged: "40.00" };
    await el.updateComplete;

    expect(next(el)).toBeNull();
    expect(root(el).querySelector("[data-pay-continue]")).not.toBeNull();
    expect(await guestsStillToPay(el)).toBeNull();
    expect(root(el).querySelector("[data-pay-taken-reader]")).toBeNull();
    expect(text(root(el).querySelector("[data-pay-taken]"))).toBe(t("bill_pay.taken"));
  });
});

describe("till-bill-pay-dialog: the buttons stay in view at the sheet's foot", () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    await page.viewport(1280, 900);
  });

  const received = (n: number): BillPaymentView => ({
    ...pendingCard,
    id: `pay-${n}`,
    submissionId: `sub-${n}`,
    method: "cash",
    entry: null,
    applied: "5.00",
    tendered: "5.00",
    change: "0.00",
    state: "received",
    receivedAt: pendingCard.createdAt,
  });
  const longBill = () =>
    balanceOf({
      received: "60.00",
      outstanding: "60.00",
      payments: Array.from({ length: 12 }, (_, n) => received(n + 1)),
    });

  /** With the body at its top, `selector` sits inside the dialog's visible box, in a row the
   * dialog shows in its footer, and the body scrolls when `scrolls`. */
  async function expectInView(
    el: TillBillPayDialog,
    selector: string,
    scrolls = true,
  ): Promise<void> {
    const dialog = root(el).querySelector("wt-dialog")!;
    await dialog.updateComplete;
    const native = dialog.shadowRoot!.querySelector("dialog")!;
    const body = dialog.shadowRoot!.querySelector<HTMLElement>(".body")!;
    expect(window.innerWidth).toBe(390);
    if (scrolls) expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    body.scrollTop = 0;
    const target = button(el, selector);
    const box = target.getBoundingClientRect();
    const frame = native.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(frame.top);
    expect(box.bottom).toBeLessThanOrEqual(frame.bottom);
    expect(target.closest("wt-form-actions")!.assignedSlot?.name).toBe("footer");
  }

  it("the form's Continue, under a long bill and a refusal in Spanish", async () => {
    setLocale("es");
    await page.viewport(390, 900);
    const el = await mount({
      balance: longBill(),
      way: "contribution",
      refusal: { code: "bill.unsent_dishes", unsent: { billId: "wo-4" }, billLabel: "Terrace" },
    });

    await expectInView(el, "[data-pay-continue]");
  });

  it("the confirmation's Take, under a long bill", async () => {
    setLocale("es");
    await page.viewport(390, 900);
    const el = await mount({ balance: longBill(), way: "contribution" });
    await type(el, "amount", "10");
    await pick(el, "method", "cash");
    await type(el, "tendered", "20");
    await previewed(el, cashPreview("10.00", "10.00"));

    await expectInView(el, "[data-pay-confirm]");
  });

  it("the next guest's Next, under a long bill on a handheld", async () => {
    setLocale("es");
    await page.viewport(390, 900);
    const el = await mount({
      handheld: true,
      way: undefined,
      takesCash: true,
      balance: longBill(),
    });
    el.taken = { change: null };
    await el.updateComplete;

    await expectInView(el, "[data-pay-next]");
  });

  it("the camera's Back", async () => {
    await page.viewport(390, 900);
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockReturnValue(new Promise(() => {}));
    const el = await mount({
      handheld: true,
      way: undefined,
      canScan: true,
      cardReader: "stripe_terminal",
      takesReaderCard: true,
      takesCash: true,
      equipment: equipmentWith(SECOND_READER),
    });
    const equipmentRow = root(el).querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "till-pay-equipment",
    )!;
    await equipmentRow.updateComplete;
    equipmentRow.shadowRoot!.querySelector<HTMLElement>("[data-pay-qr]")!.click();
    await el.updateComplete;

    await expectInView(el, "[data-pay-scan-back]", false);
  });
});

it.each(
  ["en-GB", "es-ES"].flatMap((locale) =>
    (["light", "dark"] as const).flatMap((theme) =>
      [390, 1280].map((width) => ({ locale, theme, width })),
    ),
  ),
)(
  "shows a recovered capture warning in $locale/$theme at $width px",
  async ({ locale, theme, width }) => {
    await page.viewport(width, 900);
    setLocale(locale);
    try {
      const { el, host } = await mountWidget<TillBillPayDialog>(
        "till-bill-pay-dialog",
        {
          handheld: width === 390,
          balance: {
            workingOrderId: "bill",
            revision: 0,
            status: "open",
            total: "120.00",
            received: "50.00",
            reserved: "0.00",
            outstanding: "70.00",
            tips: "0.00",
            payments: [],
            captureWarning: { requestedAmount: "120.00", reportedAmount: "50.00" },
          },
        },
        theme,
      );
      const warning = el
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector(".footer .form-message[role=alert]");
      expect(warning?.textContent).toContain(formatMoney("120.00", locale));
      expect(warning?.textContent).toContain(formatMoney("50.00", locale));
      await expectNoA11yViolations(host);
    } finally {
      setLocale("en");
      await page.viewport(1280, 900);
    }
  },
);

describe("till-bill-pay-dialog: Defer payment", () => {
  const deferred = (el: TillBillPayDialog) =>
    root(el).querySelector<HTMLElement & { disabled: boolean }>("[data-pay-deferred]");
  const reason = (el: TillBillPayDialog) =>
    text(root(el).querySelector("[data-pay-deferred-reason]"));

  it("offers Defer payment with Whole bill chosen and emits bill-pay-deferred", async () => {
    const el = await mount({ way: "whole", deferredOffered: { state: "offered" } });
    const pressed = capture<unknown>(el, "bill-pay-deferred");

    expect(text(deferred(el))).toBe("Defer payment");
    expect(deferred(el)!.disabled).toBe(false);
    expect(root(el).querySelector("[data-pay-deferred-reason]")).toBeNull();
    await click(el, "[data-pay-deferred]");
    expect(pressed).toEqual([{}]);
  });

  it("names it in Spanish", async () => {
    setLocale("es");
    const el = await mount({ way: "whole", deferredOffered: { state: "offered" } });
    expect(text(deferred(el))).toBe(es["deferred_close.title"]);
  });

  it("offers it on a handheld with no cash or card method", async () => {
    const el = await mount({
      handheld: true,
      way: undefined,
      cardReader: "none",
      takesCash: false,
      takesReaderCard: false,
      takesManualCard: false,
      deferredOffered: { state: "offered" },
    });
    const pressed = capture<unknown>(el, "bill-pay-deferred");
    expect(text(root(el))).toContain(t("bill_pay.no_method"));
    await click(el, "[data-pay-deferred]");
    expect(pressed).toEqual([{}]);
  });

  it("shows it switched off with the reason when a payment is unconfirmed", async () => {
    const el = await mount({
      way: "whole",
      deferredOffered: { state: "off", reason: "deferred_close.payment_unconfirmed" },
    });
    const pressed = capture<unknown>(el, "bill-pay-deferred");

    expect(deferred(el)!.disabled).toBe(true);
    expect(reason(el)).toBe(
      "A payment on this bill could not be confirmed and may have gone through.",
    );
    expect(deferred(el)!.getAttribute("aria-description")).toBe(
      "A payment on this bill could not be confirmed and may have gone through.",
    );
    deferred(el)!.click();
    await el.updateComplete;
    expect(pressed).toEqual([]);
  });

  it("is not shown when it is hidden, or when another way is chosen", async () => {
    const hidden = await mount({ way: "whole", deferredOffered: { state: "hidden" } });
    expect(deferred(hidden)).toBeNull();

    const el = await mount({ way: "whole", deferredOffered: { state: "offered" } });
    for (const way of ["items", "contribution", "share"]) {
      await pick(el, "way", way);
      expect([way, deferred(el)]).toEqual([way, null]);
    }
    await pick(el, "way", "whole");
    expect(deferred(el)).not.toBeNull();
  });
});

it("offers a separate card machine at a counter with a configured reader", async () => {
  const el = await mount({ cardReader: "sumup_cloud", takesManualCard: true, way: "contribution" });
  const manual = root(el).querySelector('input[name="method"][value="manual"]');
  expect(manual).not.toBeNull();
  el.takesManualCard = false;
  await el.updateComplete;
  expect(root(el).querySelector('input[name="method"][value="manual"]')).toBeNull();
  el.takesManualCard = true;
  await el.updateComplete;
  await pick(el, "method", "manual");
  await type(el, "amount", "12");
  const asked = capture<PayRequest>(el, "bill-pay-preview");
  await click(el, "[data-pay-continue]");
  expect(asked).toEqual([
    {
      choice: { kind: "contribution", amount: "12" },
      pay: { method: "card" },
      card: { entry: "manual", externalProvider: "other" },
    },
  ]);
});

it("labels the operation number on a saved manual payment", async () => {
  const el = await mount({
    balance: balanceOf({
      payments: [
        {
          ...pendingCard,
          state: "received",
          entry: "manual",
          externalRef: "OP-73",
          externalProvider: "other",
          externalMachine: "Bank",
        },
      ],
    }),
  });
  expect(text(root(el).querySelector("[data-payment]"))).toContain("Operation number OP-73");
});

describe("till-bill-pay-dialog: the payer's own receipt", () => {
  const PART_WAYS: { way: PayRequest["choice"]["kind"]; choice: PayRequest["choice"] }[] = [
    { way: "contribution", choice: { kind: "contribution", amount: "30.00" } },
    { way: "share", choice: { kind: "share", shareOf: 4 } },
    { way: "items", choice: { kind: "items", picks: [{ lineNo: 1, lineId: "line-1" }] } },
  ];

  async function confirming(
    choice: PayRequest["choice"],
    applied = "30.00",
    over: Partial<TillBillPayDialog> = {},
  ) {
    return mount({
      way: choice.kind,
      ownReceiptOffered: true,
      asked: { choice, pay: { method: "cash", tendered: applied } },
      preview: cashPreview(applied, "0.00"),
      ...over,
    });
  }
  const question = (el: TillBillPayDialog) => root(el).querySelector("[data-pay-own-receipt]");
  const receiptBar = "[data-pay-own-receipt] wt-segmented-control";
  const answers = (el: TillBillPayDialog) => segmentedButtons(root(el), receiptBar);
  const selected = (el: TillBillPayDialog) =>
    answers(el).map((button) => button.getAttribute("aria-checked"));
  async function pickReceipt(el: TillBillPayDialog, value: "part" | "separate") {
    segmentedButton(root(el), receiptBar, value)!.click();
    await el.updateComplete;
  }

  it.each(PART_WAYS)(
    "starts on Part payment for $way and confirms without sending a separate receipt",
    async ({ choice }) => {
      const el = await confirming(choice);
      const confirmed = capture<Record<string, unknown>>(el, "bill-pay-confirm");

      expect(
        answers(el).map((option) => [option.value, option.getAttribute("aria-checked")]),
      ).toEqual([
        ["part", "true"],
        ["separate", "false"],
      ]);
      expect(question(el)!.querySelector("p")).toBeNull();
      expect(button(el, "[data-pay-confirm]").disabled).toBe(false);
      expect(
        root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-pay-confirm]")!.variant,
      ).toBe("primary");
      await click(el, "[data-pay-confirm]");
      expect(confirmed).toEqual([{}]);
    },
  );

  it.each(["busy", "closed"] as const)(
    "rejects a tap when Pay has just become %s",
    async (state) => {
      const el = await confirming({ kind: "contribution", amount: "30.00" });
      const separate = segmentedButton(root(el), receiptBar, "separate")!;
      if (state === "busy") el.busy = true;
      else root(el).querySelector("wt-dialog")!.dispatchEvent(new CustomEvent("wt-close"));

      separate.click();
      await el.updateComplete;
      if (state === "busy") expect(separate.disabled).toBe(true);
      expect(selected(el)).toEqual(["true", "false"]);
      expect(button(el, "[data-pay-confirm]").disabled).toBe(state === "busy");
    },
  );

  it("returns to Part payment after going back from confirmation", async () => {
    const el = await confirming({ kind: "contribution", amount: "30.00" });
    const { asked, preview } = el;
    await pickReceipt(el, "separate");
    await click(el, "[data-pay-back]");
    el.asked = null;
    el.preview = null;
    await el.updateComplete;
    el.asked = asked;
    el.preview = preview;
    await el.updateComplete;

    expect(selected(el)).toEqual(["true", "false"]);
    expect(button(el, "[data-pay-confirm]").disabled).toBe(false);
  });

  it("asks only for the receipt about cash with change, with tips on: no tip from the change, no Tip row", async () => {
    const el = await confirming({ kind: "contribution", amount: "30.00" }, "30.00", {
      tipsEnabled: true,
      asked: {
        choice: { kind: "contribution", amount: "30.00" },
        pay: { method: "cash", tendered: "50.00" },
      },
      preview: cashPreview("30.00", "20.00"),
    });

    expect(question(el)).not.toBeNull();
    expect(text(root(el).querySelector("[data-pay-change]"))).toContain(money("20.00"));
    expect(root(el).querySelector("[data-pay-tip]")).toBeNull();
  });

  it("Separate receipt sends ownReceipt, Part payment sends without it", async () => {
    const el = await confirming({ kind: "contribution", amount: "30.00" }, "30.00", {
      amount: "30.00",
    });
    const confirmed = capture<Record<string, unknown>>(el, "bill-pay-confirm");

    await pickReceipt(el, "separate");
    expect(scope(el)).toBe("Paying part of the bill");
    expect(text(root(el).querySelector("[data-pay-applied]"))).toContain(money("30.00"));
    expect(button(el, "[data-pay-confirm]").disabled).toBe(false);
    expect(
      root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-pay-confirm]")!.variant,
    ).toBe("primary");
    await click(el, "[data-pay-confirm]");
    await pickReceipt(el, "part");
    expect(scope(el)).toBe("Paying part of the bill");
    await click(el, "[data-pay-confirm]");

    expect(confirmed[0]).toMatchObject({ ownReceipt: true });
    expect(confirmed[1]).not.toHaveProperty("ownReceipt");
  });

  it("starts the next payer on Part payment after a separate receipt", async () => {
    const el = await confirming({ kind: "contribution", amount: "30.00" });
    await pickReceipt(el, "separate");

    el.paymentAccepted();
    await el.updateComplete;

    expect(selected(el)).toEqual(["true", "false"]);
  });

  it.each(["separate", "part"] as const)(
    "own receipt %s leaves the slip for after payment",
    async (answer) => {
      const print = vi.fn();
      const el = await mount({
        way: "contribution",
        ownReceiptOffered: true,
        takesCash: false,
        cardReader: "simulator",
        paymentSlip: { print },
        asked: {
          choice: { kind: "contribution", amount: "10.00" },
          pay: { method: "card" },
          card: { entry: "reader" },
        },
        preview: {
          kind: "allocated",
          applied: "10.00",
          tip: "0.00",
          change: null,
          charged: "10.00",
        },
      });
      const confirmed = capture<Record<string, unknown>>(el, "bill-pay-confirm");
      const slip = "[data-print-payment-slip]";

      await pickReceipt(el, answer);
      expect(root(el).querySelector(slip)).toBeNull();
      await click(el, "[data-pay-confirm]");
      await click(el, "[data-demo-reader-captured]");
      expect(confirmed).toEqual([
        { simulationOutcome: "captured", ...(answer === "separate" ? { ownReceipt: true } : {}) },
      ]);
      expect(print).not.toHaveBeenCalled();

      el.paymentAccepted();
      el.asked = null;
      el.preview = null;
      el.taken = { change: null };
      await el.updateComplete;
      await click(el, slip);
      expect(print).toHaveBeenCalledOnce();
    },
  );

  it.each([
    ["en", "Slip sent to the printer"],
    ["es", "Justificante enviado a la impresora"],
  ] as const)(
    "in %s, says only that the taken payment's slip went to the printer, in the muted colour",
    async (locale, words) => {
      setLocale(locale);
      const el = await mount({
        way: "contribution",
        paymentSlip: { print: () => {}, state: "queued" },
        taken: { change: null },
      });
      const sent = root(el).querySelector<HTMLElement>("[data-payment-slip-queued]")!;
      expect([text(sent), getComputedStyle(sent).color]).toEqual([
        words,
        tokenColour(root(el), "--wt-color-text-muted"),
      ]);
    },
  );

  it("never asks on Whole bill", async () => {
    const el = await confirming({ kind: "whole" }, "120.00");
    expect(question(el)).toBeNull();
    expect(button(el, "[data-pay-confirm]").disabled).toBe(false);
  });

  it("never asks when the amount pays the bill off", async () => {
    const el = await confirming({ kind: "contribution", amount: "120.00" }, "120.00");
    const confirmed = capture<Record<string, unknown>>(el, "bill-pay-confirm");

    expect(question(el)).toBeNull();
    await click(el, "[data-pay-confirm]");
    expect(confirmed[0]).not.toHaveProperty("ownReceipt");
  });

  it("never asks when the bill has an invoice", async () => {
    const el = await confirming({ kind: "contribution", amount: "30.00" }, "30.00", {
      ownReceiptOffered: false,
    });
    expect(question(el)).toBeNull();
    expect(button(el, "[data-pay-confirm]").disabled).toBe(false);
  });

  it.each([
    ["en", "Receipt for this amount", ["Part payment", "Separate receipt"]],
    ["es", "Ticket de este importe", ["Pago parcial", "Ticket propio"]],
    ["ca-ES", "Tiquet d’aquest import", ["Pagament parcial", "Tiquet separat"]],
    ["ca-ES-valencia", "Tiquet d’este import", ["Pagament parcial", "Tiquet separat"]],
  ] as const)("labels the receipt choices in %s", async (locale, words, labels) => {
    setLocale(locale);
    const el = await confirming({ kind: "contribution", amount: "30.00" });
    expect(root(el).querySelector(receiptBar)).toHaveProperty("label", words);
    expect(answers(el).map((button) => text(button))).toEqual(labels);
  });

  it.each([
    ["en", "Receipt for this amount", ["Part payment", "Separate invoice"]],
    ["es", "Ticket de este importe", ["Pago parcial", "Factura propia"]],
    ["ca-ES", "Tiquet d’aquest import", ["Pagament parcial", "Factura separada"]],
    ["ca-ES-valencia", "Tiquet d’este import", ["Pagament parcial", "Factura separada"]],
  ] as const)(
    "labels the choice in %s and records the separate document on a bill set for a full invoice",
    async (locale, words, labels) => {
      setLocale(locale);
      const el = await confirming({ kind: "contribution", amount: "30.00" }, "30.00", {
        savedInvoice: {
          name: "Acme SL",
          delivery: { by: "email", address: "acme@example.es" },
          receiptAllowed: true,
        },
      });
      const confirmed = capture<Record<string, unknown>>(el, "bill-pay-confirm");

      expect(root(el).querySelector(receiptBar)).toHaveProperty("label", words);
      expect(answers(el).map((button) => text(button))).toEqual(labels);
      await pickReceipt(el, "separate");
      await click(el, "[data-pay-confirm]");
      expect(confirmed).toEqual([{ ownReceipt: true }]);
    },
  );
});

describe("till-bill-pay-dialog: a payment that has its own ticket", () => {
  const advanceRow = (left: string) =>
    balanceOf({
      received: left,
      outstanding: "90.00",
      payments: [
        {
          ...pendingCard,
          state: "received",
          receivedAt: pendingCard.createdAt,
          applied: "30.00",
          tip: "0.00",
          hasTicket: true,
          saleId: "advance-sale",
          left,
          tipLeft: "0.00",
        },
      ],
    });

  it("offers no Refund once corrections have given all of it back", async () => {
    const el = await mount({ balance: advanceRow("0.00") });

    expect(root(el).querySelector("[data-payment-refund]")).toBeNull();
    expect(text(root(el).querySelector("[data-payment]"))).not.toContain(t("bill_pay.applied"));
  });

  // A €30.00 part payment of which a correction gave €10.00 back.
  const takenOffRow = balanceOf({
    received: "20.00",
    outstanding: "100.00",
    payments: [
      {
        ...pendingCard,
        state: "received",
        receivedAt: pendingCard.createdAt,
        applied: "30.00",
        tip: "0.00",
        hasTicket: true,
        saleId: "advance-sale",
        ticket: {
          invoiceNumber: "A/12",
          kind: "ticket",
          issuedOn: "2026-11-19",
          total: "30.00",
          vatBreakdown: [{ rate: "10.00", base: "27.27", tax: "2.73" }],
        },
        takenOffBy: { saleId: "table-sale", invoiceNumber: "A/45" },
        left: "20.00",
        tipLeft: "0.00",
      },
    ],
  });

  it("names its ticket with its date, year included, its own total and VAT, beside what is left of it on the bill, and the table's ticket that took it off", async () => {
    const el = await mount({ balance: takenOffRow });

    const row = root(el).querySelector("[data-payment]")!;
    expect(text(row.querySelector("[data-payment-ticket]"))).toBe(
      `Receipt A/12, 19 Nov 2026: ${money("30.00")} · VAT 10%: base ${money("27.27")}, VAT ${money("2.73")}`,
    );
    expect(text(row)).not.toContain(t("bill_pay.applied"));
    expect(text(row.querySelector("[data-payment-taken-off]"))).toBe(
      t("bill_pay.taken_off_on").replace("{number}", "A/45"),
    );
  });

  it("words the row in Spanish", async () => {
    setLocale("es");
    try {
      const el = await mount({ balance: takenOffRow });
      expect(text(root(el).querySelector("[data-payment-ticket]"))).toBe(
        `Ticket A/12, 19 nov 2026: ${money("30.00")} · IVA 10 %: base ${money("27.27")}, IVA ${money("2.73")}`.replace(
          /\s+/g,
          " ",
        ),
      );
      expect(text(root(el).querySelector("[data-payment-taken-off]"))).toBe("Descontado en A/45");
    } finally {
      setLocale("en");
    }
  });

  it("names no ticket on a payment that has none", async () => {
    const el = await mount({ balance: advanceRow("30.00") });
    expect(root(el).querySelector("[data-payment-ticket]")).toBeNull();
    expect(root(el).querySelector("[data-payment-taken-off]")).toBeNull();
  });

  const givenBackRow = (givenBack: string) =>
    balanceOf({
      ...takenOffRow,
      payments: [{ ...takenOffRow.payments[0]!, left: "30.00", givenBack }],
    });

  it("shows what a plain refund gave back of it, and offers to refund only the rest", async () => {
    const el = await mount({ balance: givenBackRow("20.00") });

    const row = root(el).querySelector("[data-payment]")!;
    expect(text(row.querySelector("[data-payment-given-back]"))).toBe(
      `Refunded: ${money("20.00")}`,
    );
    expect(row.querySelector("[data-payment-given-back]")!.classList.contains("muted")).toBe(true);
    expect(text(row)).not.toContain(t("bill_pay.applied"));
    expect(row.querySelector("[data-payment-refund]")!.getAttribute("aria-label")).toBe(
      t("bill_pay.refund_label")
        .replace("{n}", "1")
        .replace("{amount}", () => money("10.00")),
    );
  });

  it("says nothing was given back while nothing was, and offers no Refund once all of it was", async () => {
    const none = await mount({ balance: givenBackRow("0.00") });
    expect(root(none).querySelector("[data-payment-given-back]")).toBeNull();
    const all = await mount({ balance: givenBackRow("30.00") });
    expect(text(root(all).querySelector("[data-payment-given-back]"))).toBe(
      `Refunded: ${money("30.00")}`,
    );
    expect(root(all).querySelector("[data-payment-refund]")).toBeNull();
  });

  it("words what was given back in Spanish", async () => {
    setLocale("es");
    try {
      const el = await mount({ balance: givenBackRow("20.00") });
      expect(text(root(el).querySelector("[data-payment-given-back]"))).toBe(
        `Devuelto: ${money("20.00")}`.replace(/\s+/g, " "),
      );
    } finally {
      setLocale("en");
    }
  });

  it("shows, and offers to refund, what a part correction left", async () => {
    const el = await mount({ balance: advanceRow("20.00") });

    expect(text(root(el).querySelector("[data-payment]"))).not.toContain(t("bill_pay.applied"));
    expect(root(el).querySelector("[data-payment-refund]")!.getAttribute("aria-label")).toBe(
      t("bill_pay.refund_label")
        .replace("{n}", "1")
        .replace("{amount}", () => money("20.00")),
    );
  });
});

describe("till-bill-pay-dialog: items paid on a bill of their own", () => {
  const ownBill = (applied: string, total = applied): AllocationPreview => ({
    kind: "allocated",
    applied,
    tip: "0.00",
    change: "0.00",
    charged: null,
    total,
  });
  const itemsAsked: PayRequest = {
    choice: { kind: "items", picks: [{ lineNo: 1, lineId: "line-1" }] },
    pay: { method: "cash", tendered: "35.00" },
  };
  // The chosen lines come to 20.00; the box's preview says 18.00.
  const twentyChosen: PayLine[] = [
    { ...mainDish, total: "12.00" },
    { ...beers, quantity: "1", total: "8.00", unitTotal: null },
    tiramisu,
  ];

  it("shows the preview's figure for the chosen items, and none of its own before it", async () => {
    const el = await mount({ lines: twentyChosen });
    await pick(el, "line", "1");
    await pick(el, "line", "2");
    expect(scope(el)).not.toContain(money("20.00"));
    expect(scope(el)).toBe(fill(t("bill_pay.scope_items_unpriced"), { items: "Paella, Beer" }));

    await type(el, "tendered", "20");
    await previewed(el, ownBill("18.00"));
    expect(scope(el)).toBe(
      fill(t("bill_pay.scope_items"), { items: "Paella, Beer", amount: money("18.00") }),
    );
  });

  it.each([
    [390, 844, 0],
    [1280, 800, 860],
  ])(
    "keeps the Items list in place while the first price arrives at %s px",
    async (width, height, panelInset) => {
      await pageAt(width, height);
      onTestFinished(resetPage);
      const el = await mount({
        quiet: true,
        handheld: width === 390,
        takesReaderCard: true,
        cardReader: "simulator",
        panelInset,
      });
      const items = root(el).querySelector("[data-pay-lines]")!;
      const next = button(el, "[data-items-continue]");
      const geometry = () => [
        next.getBoundingClientRect().height,
        items.getBoundingClientRect().top,
      ];
      const empty = geometry();
      expect(next.disabled).toBe(false);
      await click(el, "[data-items-continue]");
      expect(next.disabled).toBe(true);
      await pick(el, "line", "1");
      expect(geometry()).toEqual(empty);
      expect(text(next)).not.toContain(money("35.00"));
      await showCardQuote(el, "34.00");
      expect(geometry()).toEqual(empty);
      expect(text(next)).toContain(money("34.00"));
      expect(next.disabled).toBe(false);

      await pick(el, "line", "1");
      expect(geometry()).toEqual(empty);
      expect(next.disabled).toBe(true);
      expect(text(next)).not.toContain(money("34.00"));
    },
  );

  it("holds the previous checked Items amount while the box prices another count or refuses it", async () => {
    const el = await mount({ quiet: true, cardReader: "simulator" });
    await pick(el, "line", "2");
    const reads = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
    await showCardQuote(el, "8.50");
    const checked = el.checkedQuote!;
    const next = button(el, "[data-items-continue]");
    const portion = payDishRow(el, 2)!.shadowRoot!.querySelector('[part="portion-amount"]')!;
    const priceColour = getComputedStyle(portion).color;
    expect(text(next)).toContain(money("8.50"));

    await stepPayDish(el, 2, -1);
    await expect.poll(() => reads.length).toBe(2);
    expect(text(next)).toContain(money("8.50"));
    expect(next.disabled).toBe(true);
    expect(getComputedStyle(portion).color).not.toBe(priceColour);
    el.checkedQuote = {
      ...checked,
      request: reads[1]!,
      preview: null,
      refusal: { code: "bill.nothing_outstanding" },
    };
    await el.updateComplete;
    expect(text(next)).toContain(money("8.50"));
    expect(next.disabled).toBe(true);

    await stepPayDish(el, 2, -1);
    await expect.poll(() => reads.length).toBe(3);
    const response = { ...checked.preview!, applied: "2.50", charged: "2.50" };
    el.checkedQuote = { ...checked, request: reads[2]!, preview: response };
    await el.updateComplete;
    expect(text(next)).toContain(money("2.50"));
    expect(next.disabled).toBe(false);
    expect(getComputedStyle(portion).color).toBe(priceColour);
  });

  it.each([
    ["open", "en", ""],
    ["placed", "en", "This corrects the existing receipt and reopens the bill."],
    ["placed", "es", "Esto corrige el ticket y reabre la cuenta."],
  ] as const)(
    "shows the checked Items amount and the receipt warning for a %s bill in %s",
    async (status, locale, warning) => {
      setLocale(locale);
      const el = await mount({
        quiet: true,
        cardReader: "simulator",
        balance: balanceOf({ status }),
      });
      await pick(el, "line", "1");
      await showCardQuote(el, "34.00");
      const checked = el.checkedQuote!;
      el.checkedQuote = { ...checked, preview: { ...checked.preview!, total: "34.00" } };
      await el.updateComplete;
      await click(el, "[data-items-continue]");

      expect(root(el).querySelector("[data-quiet-pay-amount]")?.textContent?.trim()).toBe(
        money("34.00"),
      );
      const notice = root(el).querySelector("[data-pay-own-bill]");
      if (warning) expect(text(notice)).toBe(warning);
      else expect(notice).toBeNull();
    },
  );

  it.each([
    ["placed", "This corrects the existing receipt and reopens the bill."],
    ["open", ""],
  ] as const)(
    "on the Cash screen, for items of a %s bill, shows the receipt warning only once its receipt is printed",
    async (status, warning) => {
      const el = await mount({
        quiet: true,
        cardReader: "simulator",
        balance: balanceOf({ status }),
      });
      await pick(el, "line", "1");
      await showCardQuote(el, "34.00");
      el.checkedQuote = { ...el.checkedQuote!, cash: el.checkedQuote!.preview };
      await el.updateComplete;
      await click(el, "[data-items-continue]");
      await click(el, "[data-quiet-pay-cash]");
      const reads = capture<TablePayQuoteRequest>(el, "bill-pay-quote");
      [...root(el).querySelectorAll<HTMLElement & { label: string }>("[data-cash-tile]")]
        .find((each) => each.label === t("bill_pay.cash_exact"))!
        .click();
      await expect.poll(() => reads.length).toBe(1);
      const figure: AllocationPreview = {
        kind: "allocated",
        applied: "34.00",
        tip: "0.00",
        charged: null,
        change: "0.00",
        total: "34.00",
      };
      el.checkedQuote = {
        request: reads[0]!,
        preview: figure,
        cash: figure,
        refusal: null,
        revisions: {},
      };
      await el.updateComplete;

      const foot = button(el, "[data-cash-pay] [data-pay-continue]");
      expect(foot.disabled).toBe(false);
      const notice = root(el).querySelector("[data-cash-pay] [data-pay-own-bill]");
      if (!warning) return expect(notice).toBeNull();
      expect(text(notice)).toBe(warning);
      // Inside the cash column, from the change panel's leading edge to its trailing one.
      const box = notice!.getBoundingClientRect();
      const change = root(el).querySelector("[data-cash-change]")!.getBoundingClientRect();
      expect([box.left, box.right]).toEqual([change.left, change.right]);
    },
  );

  it("asks no own receipt for items", async () => {
    for (const outstanding of ["35.00", "120.00"]) {
      const el = await mount({
        balance: balanceOf({ outstanding }),
        ownReceiptOffered: true,
        asked: itemsAsked,
        preview: ownBill("35.00"),
      });
      expect(root(el).querySelector("[data-pay-own-receipt]")).toBeNull();
      expect(root(el).querySelector("[data-pay-own-bill]")).toBeNull();
      const confirmed = capture(el, "bill-pay-confirm");
      await click(el, "[data-pay-confirm]");
      expect(confirmed).toEqual([{}]);
      cleanupWidgets();
    }
  });

  it("on a printed bill says only that this corrects the receipt and reopens the bill", async () => {
    const el = await mount({
      balance: balanceOf({ status: "placed", outstanding: "120.00" }),
      asked: itemsAsked,
      preview: ownBill("35.00"),
    });
    expect(text(root(el).querySelector("[data-pay-own-bill]"))).toBe(
      "This corrects the existing receipt and reopens the bill.",
    );
  });

  it("shows no receipt warning on a bill sent with no receipt", async () => {
    for (const locale of ["en", "es"] as const) {
      setLocale(locale);
      onTestFinished(() => setLocale("en"));
      const el = await mount({
        balance: balanceOf({ status: "placed", outstanding: "120.00" }),
        sentWithoutReceipt: true,
        asked: itemsAsked,
        preview: ownBill("35.00"),
      });
      expect(root(el).querySelector("[data-pay-own-bill]")).toBeNull();
      cleanupWidgets();
    }
  });

  it("says in Spanish what paying a printed bill's items does", async () => {
    setLocale("es");
    onTestFinished(() => setLocale("en"));
    const el = await mount({
      balance: balanceOf({ status: "placed", outstanding: "120.00" }),
      asked: itemsAsked,
      preview: ownBill("35.00"),
    });
    expect(text(root(el).querySelector("[data-pay-own-bill]"))).toBe(
      "Esto corrige el ticket y reabre la cuenta.",
    );
  });

  it.each([
    ["en", "This corrects the invoice to Example Trading SL and reopens the bill."],
    ["es", "Esto corrige la factura a Example Trading SL y reabre la cuenta."],
  ] as const)(
    "on a printed full invoice says in %s that a corrective invoice corrects it",
    async (locale, warning) => {
      setLocale(locale);
      onTestFinished(() => setLocale("en"));
      const el = await mount({
        balance: balanceOf({ status: "placed", outstanding: "120.00" }),
        printedCustomer: "Example Trading SL",
        asked: itemsAsked,
        preview: ownBill("35.00"),
      });
      expect(text(root(el).querySelector("[data-pay-own-bill]"))).toBe(warning);
    },
  );

  // The printed bill's sentence is too short for a line that does not wrap to show clearly.
  it.each(["placed", "open"] as const)(
    "on a bill that is %s, the confirm step is no wider than the step that chooses the items",
    async (status) => {
      await page.viewport(1280, 800);
      onTestFinished(() => page.viewport(414, 896));
      const balance = balanceOf({ status, outstanding: "120.00" });
      const width = (el: TillBillPayDialog) =>
        root(el)
          .querySelector("wt-dialog")!
          .shadowRoot!.querySelector("dialog")!
          .getBoundingClientRect().width;
      const choosing = width(await mount({ balance }));
      cleanupWidgets();
      const confirming = width(
        await mount({ balance, asked: itemsAsked, preview: ownBill("35.00") }),
      );

      expect(confirming).toBeLessThanOrEqual(choosing);
    },
  );

  it("after a declined card on a printed bill, the credited line wraps rather than widening the window", async () => {
    await page.viewport(1280, 800);
    onTestFinished(() => page.viewport(414, 896));
    const over = {
      balance: balanceOf({ status: "open", outstanding: "120.00" }),
      refusal: { code: "declined" },
    };
    const width = (el: TillBillPayDialog) =>
      root(el)
        .querySelector("wt-dialog")!
        .shadowRoot!.querySelector("dialog")!
        .getBoundingClientRect().width;
    const plain = width(await mount(over));
    cleanupWidgets();
    const credited = fill(t("table.bill_credited"), {
      shown: "Bill 2 · Company dinner for the visiting architects",
    });
    expect(credited).toBe(
      "Receipt cancelled and the bill reopened. The dishes are on Bill 2 · Company dinner for the visiting architects.",
    );
    const el = await mount({ ...over, credited });
    const line = root(el).querySelector("[data-pay-credited]")!;
    expect(text(line)).toBe(credited);

    expect(width(el)).toBeLessThanOrEqual(plain);
    const below =
      line.nextElementSibling!.getBoundingClientRect().top - line.getBoundingClientRect().bottom;
    expect(below).toBeCloseTo(parseFloat(getComputedStyle(line.parentElement!).rowGap), 1);
  });

  it("shows the preview's total for the chosen items", async () => {
    const el = await mount();
    await pick(el, "line", "1");
    await type(el, "tendered", "40");
    await previewed(el, ownBill("36.00"));
    expect(scope(el)).toBe(
      fill(t("bill_pay.scope_items"), { items: "Paella", amount: money("36.00") }),
    );
  });
});

describe("till-bill-pay-dialog: Pay on a phone", () => {
  const phonePay = (over: Partial<TillBillPayDialog> = {}) =>
    mount({
      quiet: true,
      handheld: true,
      way: "whole",
      tableName: "Table 4",
      cardReader: "stripe_terminal",
      takesReaderCard: true,
      takesCash: true,
      takesManualCard: true,
      invoiceChoiceOffered: true,
      equipment: equipmentWith(SECOND_READER),
      ...over,
    });
  const box = (el: TillBillPayDialog, selector: string) =>
    root(el).querySelector(selector)!.getBoundingClientRect();

  for (const [turned, from, to] of [
    ["upright to sideways", [390, 844], [844, 390]],
    ["sideways to upright", [844, 390], [390, 844]],
  ] as const) {
    for (const [button, method, over] of [
      ["Charge", "card", {}],
      ["Cash", "cash", {}],
      ["Card for the other card machine", "manual", { takesReaderCard: false }],
    ] as const) {
      it(`keeps focus on ${button} when the phone turns ${turned} and back`, async () => {
        await pageAt(from[0], from[1]);
        onTestFinished(resetPage);
        const el = await phonePay(over);
        await showCardQuote(el, "120.00");
        el.checkedQuote = { ...el.checkedQuote!, cash: el.checkedQuote!.preview };
        await el.updateComplete;
        const turns = await focusThroughTurns(el, `data-quiet-pay-${method}`, [to, from]);
        expect(turns).toEqual([true, true, true]);
      });
    }

    for (const [step, mark] of [
      ["the other card machine's charge", "data-quiet-pay-record"],
      ["It was declined", "data-quiet-pay-declined"],
    ] as const) {
      it(`keeps focus on ${step} when the phone turns ${turned} and back`, async () => {
        await pageAt(from[0], from[1]);
        onTestFinished(resetPage);
        const el = await phonePay({ takesReaderCard: false });
        await showCardQuote(el, "120.00");
        await click(el, "[data-quiet-pay-manual]");
        expect(button(el, `[${mark}]`).disabled).toBe(false);
        const turns = await focusThroughTurns(el, mark, [to, from]);
        expect(turns).toEqual([true, true, true]);
      });
    }
  }

  it("puts the other card machine's charge last on its side", async () => {
    const order = (el: TillBillPayDialog) =>
      [...root(el).querySelectorAll(".other-card-actions > wt-button")].map((action) =>
        action.getAttributeNames().find((name) => name.startsWith("data-quiet-pay-"))!,
      );
    await pageAt(390, 844);
    onTestFinished(resetPage);
    const el = await phonePay({ takesReaderCard: false });
    await showCardQuote(el, "120.00");
    await click(el, "[data-quiet-pay-manual]");
    expect(order(el)).toEqual(["data-quiet-pay-record", "data-quiet-pay-declined"]);
    await pageAt(844, 390);
    await expect
      .poll(() => order(el))
      .toEqual(["data-quiet-pay-declined", "data-quiet-pay-record"]);
    const record = box(el, "[data-quiet-pay-record]");
    const declined = box(el, "[data-quiet-pay-declined]");
    expect([record.top, record.left >= declined.right]).toEqual([declined.top, true]);
  });

  it.each([
    [1024, 768, 69],
    [390, 844, 76],
    [844, 390, 46],
  ])(
    "draws the Pay amount and correctly sized keys at %i × %i",
    async (width, height, keyHeight) => {
      await pageAt(width, height);
      onTestFinished(resetPage);
      const el = await mount({ way: "contribution", takesCash: false });
      const amount = field(el, "amount")!.shadowRoot!;
      const label = amount.querySelector(".field-label-text")!;
      expect(parseFloat(getComputedStyle(label).fontSize)).toBeLessThan(24);
      const pad = root(el).querySelector("till-numeric-pad")!;
      await pad.updateComplete;
      const key = pad.shadowRoot!.querySelector<HTMLElement>('[data-key="3"]')!;
      expect(Math.round(key.getBoundingClientRect().height)).toBe(keyHeight);
      await userEvent.click(key);
      await el.updateComplete;
      const input = amount.querySelector("input")!;
      expect(input.value).toBe("3");
      expect(parseFloat(getComputedStyle(input).fontSize)).toBeGreaterThanOrEqual(40);
    },
  );

  it("on its side, puts Charge and Cash in one row and every way to pay in view", async () => {
    await pageAt(390, 844);
    onTestFinished(resetPage);
    const upright = await phonePay();
    expect(box(upright, "[data-quiet-pay-cash]").top).toBeGreaterThanOrEqual(
      box(upright, "[data-quiet-pay-card]").bottom,
    );
    cleanupWidgets();

    await pageAt(667, 390);
    const face = await loadPhoneFont();
    onTestFinished(() => void document.fonts.delete(face));
    const el = await phonePay();
    el.style.setProperty("--wt-font-family", PHONE_FONT);
    await el.updateComplete;
    const [charge, cash, other] = [
      "[data-quiet-pay-card]",
      "[data-quiet-pay-cash]",
      "[data-quiet-pay-manual]",
    ].map((selector) => box(el, selector));
    expect([charge!.top, charge!.left >= cash!.right]).toEqual([cash!.top, true]);
    expect([other!.left >= charge!.right, other!.top < cash!.bottom]).toEqual([true, true]);
    expect(text(root(el).querySelector("[data-quiet-pay-manual]"))).toBe("Other card machine");
    const view = root(el)
      .querySelector("wt-full-screen-panel")!
      .shadowRoot!.querySelector('[part="body"]')!
      .getBoundingClientRect();
    const ways = [...root(el).querySelectorAll("[data-quiet-pay-way]")].map((way) =>
      way.getBoundingClientRect(),
    );
    expect(ways).toHaveLength(4);
    expect(ways.map((way) => way.top >= view.top && way.bottom <= view.bottom)).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });

  it.each([
    [390, 844, 100],
    [667, 390, 100],
    [390, 844, 130],
    [667, 390, 130],
  ])(
    "keeps each way's name on one line in Spanish at %i by %i, text at %i per cent",
    async (width, height, scale) => {
      setLocale("es");
      await pageAt(width, height, scale);
      onTestFinished(resetPage);
      const face = await loadPhoneFont();
      onTestFinished(() => void document.fonts.delete(face));
      const el = await phonePay();
      el.style.setProperty("--wt-font-family", PHONE_FONT);
      await el.updateComplete;
      const ways = [...root(el).querySelectorAll("[data-quiet-pay-way]")];
      const part = (way: Element, name: string) =>
        way.shadowRoot!.querySelector(`[part="${name}"]`)!.getBoundingClientRect();
      const label = (way: Element) => way.shadowRoot!.querySelector('[part="label"]')!;
      expect(
        ways.map(
          (way) =>
            label(way).getBoundingClientRect().height <
            2 * parseFloat(getComputedStyle(label(way)).fontSize),
        ),
      ).toEqual([true, true, true, true]);
      const column = root(el).querySelector(".quiet-pay-controls")!.getBoundingClientRect();
      expect(
        ways.map(
          (way) =>
            part(way, "label").right <= part(way, "button").right &&
            part(way, "button").right <= column.right,
        ),
      ).toEqual([true, true, true, true]);
    },
  );
});

it("shows a sticker refusal in the Pay foot above the tender buttons", async () => {
  await page.viewport(390, 844);
  const el = await mount({ quiet: true, handheld: true, way: "whole" });
  const button = root(el).querySelector("[data-quiet-pay-cash]")!;
  const before = button.getBoundingClientRect().top;
  el.notice = { message: t("equipment.scan_not_available"), tone: "refusal" };
  await el.updateComplete;
  const line = root(el).querySelector("wt-foot-button-bar > .form-message[slot=message]")!;
  expect(text(line)).toBe(t("equipment.scan_not_available"));
  expect(getComputedStyle(line).fontSize).toBe("16px");
  expect(line.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    button.getBoundingClientRect().top,
  );
  expect(button.getBoundingClientRect().top).toBe(before);
});

it.each([
  ["es", 390, 130],
  ["es", 360, 100],
  ["en", 375, 100],
] as const)(
  "wraps a refusal with no word alone on their last line, in %s at %i px, text at %i per cent",
  async (locale, width, scale) => {
    setLocale(locale);
    await pageAt(width, 844, scale);
    onTestFinished(resetPage);
    const face = await loadPhoneFont();
    onTestFinished(() => void document.fonts.delete(face));
    const el = await mount({
      quiet: true,
      handheld: true,
      way: "whole",
      notice: { message: t("equipment.scan_not_available"), tone: "refusal" },
    });
    el.style.setProperty("--wt-font-family", PHONE_FONT);
    await el.updateComplete;
    const notice = root(el).querySelector<HTMLElement>("[data-pay-notice]")!;
    const words = notice;
    const node = [...words.childNodes].find((child) => child.nodeType === Node.TEXT_NODE)!;
    const message = node.textContent!;
    const lineOf = (from: number, to: number) => {
      const word = document.createRange();
      word.setStart(node, from);
      word.setEnd(node, to);
      return word.getBoundingClientRect().top;
    };
    const last = message.lastIndexOf(" ");
    const before = message.lastIndexOf(" ", last - 1);
    expect(lineOf(last + 1, message.length)).toBe(lineOf(before + 1, last));
  },
);

it("hides the old amount to pay only when receipts cover the whole bill during Charge", async () => {
  const el = await mount({
    quiet: true,
    way: "whole",
    busy: true,
    asked: { choice: { kind: "whole" }, pay: { method: "cash", tendered: "2.50" } },
    preview: cashPreview("2.50", "0.00"),
    balance: balanceOf({ total: "2.50", received: "1.00", reserved: "1.50", outstanding: "0.00" }),
  });
  expect(scope(el)).toContain(money("2.50"));
  el.balance = balanceOf({ total: "2.50", received: "2.50", outstanding: "0.00" });
  await el.updateComplete;
  expect(root(el).querySelector("[data-pay-scope]")).toBeNull();
  expect(root(el).querySelector("[data-pay-change]")).not.toBeNull();
});

it("shows just the sticker refusal on opening and confirmation", async () => {
  await page.viewport(1280, 800);
  const notice = {
    message: t("equipment.scan_not_available"),
    tone: "refusal",
  } as const;
  const opening = await mount({ quiet: true, way: "whole", notice });
  expect(text(root(opening).querySelector("[data-pay-notice]"))).toBe(notice.message);
  cleanupWidgets();

  const confirming = await mount({
    quiet: true,
    way: "whole",
    asked: { choice: { kind: "whole" }, pay: { method: "cash", tendered: "150" } },
    preview: cashPreview("120.00", "30.00"),
    notice,
  });
  expect(root(confirming).querySelector("[data-pay-confirm]")).not.toBeNull();
  expect(root(confirming).querySelector("till-device-sheet")).toBeNull();
  expect(
    text(
      root(confirming)
        .querySelector("wt-dialog")!
        .shadowRoot!.querySelector(".footer .form-message"),
    ),
  ).toBe(notice.message);
});

it("keeps Other card machine closed for a contribution while the balance is unknown", async () => {
  const el = await mount({ quiet: true, way: "contribution", amount: "20", balance: null });
  await type(el, "amount", "0");
  expect(button(el, "[data-quiet-pay-manual]").disabled).toBe(true);
});

it("a cash-only till checks the contribution before opening Cash", async () => {
  const el = await mount({
    quiet: true,
    way: "contribution",
    amount: "20",
    takesCash: true,
    takesManualCard: false,
    takesReaderCard: false,
    cardReader: "none",
  });
  await type(el, "amount", "0");
  const cash = button(el, "[data-quiet-pay-cash]");
  expect(cash.disabled).toBe(false);
  await userEvent.click(cash.shadowRoot!.querySelector("button")!);
  expect(field(el, "amount")!.error).toBe(t("amount.invalid"));
  expect(cash.disabled).toBe(true);
});

function payWithPrinters(integrated = true) {
  return mount({
    handheld: true,
    quiet: true,
    counter: true,
    way: "whole",
    takesCash: true,
    takesReaderCard: integrated,
    capabilities: integrated ? ["print-receipt", "integrated-card-payment"] : ["print-receipt"],
    equipment: {
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
        roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER]),
        roleOf("card_terminal", null, []),
      ],
    },
  });
}

it.each([
  [true, true],
  [false, true],
  [true, false],
])(
  "warns that the earlier card may have gone through with local uncertainty %s and a pending card on the bill %s",
  async (local, pending) => {
    const el = await payWithPrinters();
    if (pending)
      el.balance = balanceOf({
        reserved: "40.00",
        outstanding: "80.00",
        payments: [{ ...pendingCard, applied: "40.00" }],
      });
    el.cardUnanswered = local;
    await showCardQuote(el, pending ? "80.00" : "120.00");
    const card = button(el, "[data-quiet-pay-card]");
    await userEvent.click(card);
    expect(actions(el).error).toBe(t("bill_pay.reader_not_shown_unknown"));
    expect(card.getAttribute("aria-description")).toBe(actions(el).error);
  },
);

it("explains Charge without sending a card when only printers are available", async () => {
  const el = await payWithPrinters();
  const paid = capture(el, "bill-pay-confirm");
  await showCardQuote(el, "120.00");
  const card = button(el, "[data-quiet-pay-card]");
  expect(card.disabled).toBe(false);
  expect(card).toHaveProperty("unavailable", true);
  await userEvent.click(card);
  expect(actions(el).error).toBe(t("bill_pay.reader_not_shown"));
  expect(paid).toEqual([]);
  el.equipment = equipmentWith(SECOND_READER);
  await el.updateComplete;
  expect(actions(el).error).toBe("");
});

it.each([false, true])(
  "printers alone leave Cash visible with integrated cards %s",
  async (integrated) => {
    const el = await payWithPrinters(integrated);
    const sheet = root(el).querySelector("till-device-sheet")!;
    await new Promise(requestAnimationFrame);
    expect(menuOpen(sheet.shadowRoot!.querySelector("wt-row-actions")!)).toBe(false);
    expect(button(el, "[data-quiet-pay-cash]").checkVisibility()).toBe(true);
    if (integrated) expect(button(el, "[data-quiet-pay-card]").disabled).toBe(true);
    el.openEquipmentRow();
    await expect
      .poll(() => menuOpen(sheet.shadowRoot!.querySelector("wt-row-actions")!))
      .toBe(true);
  },
);

it("shows a sticker refusal on returning from an unanswered payment with printers alone", async () => {
  const el = await payWithPrinters();
  el.confirmationLocked = true;
  await el.updateComplete;
  el.confirmationLocked = false;
  await el.updateComplete;
  el.notice = { message: t("equipment.scan_not_available"), tone: "refusal" };
  await el.updateComplete;
  expect(text(root(el).querySelector("wt-foot-button-bar > .form-message[slot=message]"))).toBe(
    t("equipment.scan_not_available"),
  );
});

it.each([
  ["cash", true],
  ["manual", true],
  ["cash", false],
] as const)(
  "returning from %s opens devices only for new reader choices (new %s)",
  async (method, fresh) => {
    const el = await payWithPrinters();
    el.takesManualCard = true;
    if (!fresh) {
      el.equipment = equipmentWith(null);
      const devices = root(el).querySelector("till-device-sheet")!;
      const menu = devices.shadowRoot!.querySelector("wt-row-actions")!;
      await expect.poll(() => menuOpen(menu)).toBe(true);
      devices.hide();
      await expect.poll(() => menuOpen(menu)).toBe(false);
    }
    await showCardQuote(el, "120.00");
    el.checkedQuote = { ...el.checkedQuote!, cash: el.checkedQuote!.preview };
    await el.updateComplete;
    await click(el, `[data-quiet-pay-${method}]`);
    const child = method === "cash" ? "[data-cash-pay]" : "[data-other-card-declined]";
    expect(root(el).querySelector(child)).not.toBeNull();
    if (fresh) el.equipment = equipmentWith(null);
    await el.updateComplete;
    root(el).querySelector("wt-top-bar")!.dispatchEvent(new CustomEvent("wt-back"));
    await el.updateComplete;
    const sheet = root(el).querySelector("till-device-sheet")!;
    await new Promise(requestAnimationFrame);
    expect(menuOpen(sheet.shadowRoot!.querySelector("wt-row-actions")!)).toBe(fresh);
  },
);

it.each(["cash", "manual", "window"])(
  "%s warns when the displayed balance failed to refresh",
  async (step) => {
    const el = await mount({
      quiet: step !== "window",
      way: "whole",
      handheld: true,
      takesManualCard: true,
    });
    if (step === "manual") await showCardQuote(el, "120.00");
    if (step !== "window") await click(el, `[data-quiet-pay-${step}]`);
    el.refusal = { code: "unread", balanceRead: true };
    el.retryBalance = async () => {};
    await el.updateComplete;
    expect(actions(el).error).toBe(t("bill_pay.read_failed"));
  },
);
