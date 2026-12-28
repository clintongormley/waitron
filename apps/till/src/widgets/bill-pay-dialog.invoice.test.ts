import { EMPTY_REQUIRED } from "@waitron/ui";
import { pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";
import { payDishCheckbox } from "../../test/bill-pay-app.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget, resizeVisibleArea, segmentedButton } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./bill-pay-dialog.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
import type { PayInvoice, TillPayInvoiceLine } from "./pay-invoice-line.js";
import type { BillBalance } from "../api/payments-api.js";
import type { TablePayQuoteRequest } from "../state/table-pay-quote.js";

const balance: BillBalance = {
  workingOrderId: "wo-4",
  revision: 0,
  status: "open",
  total: "120.00",
  received: "0.00",
  reserved: "0.00",
  outstanding: "120.00",
  tips: "0.00",
  payments: [],
};

const office: PayInvoice = {
  name: "Example Trading SL",
  delivery: { by: "print", printer: "Office" },
  receiptAllowed: true,
};

const surfaces = [
  ["at a table", { tableName: "Table 4" }],
  ["on the Counter", { counter: true, openingBack: "Counter" }],
] as const;

usePressClock();
beforeEach(async () => {
  setLocale("en");
  await page.viewport(390, 844);
});
afterEach(cleanupWidgets);

async function mount(over: Partial<TillBillPayDialog>) {
  const { el } = await mountWidget<TillBillPayDialog>("till-bill-pay-dialog", {
    balance,
    lines: [],
    way: "whole",
    quiet: true,
    cardReader: "simulator",
    ...over,
  });
  return el;
}

const choice = (el: TillBillPayDialog) =>
  el.shadowRoot!.querySelector<TillPayInvoiceLine>("till-pay-invoice-line[data-pay-invoice]");

it.each(["visible area", "window"])(
  "keeps the invoice choice above the payment buttons when the %s shortens",
  async (area) => {
    const resizeVisible = area === "visible area" ? resizeVisibleArea() : undefined;
    const resize = resizeVisible ?? ((height: number) => page.viewport(390, height));
    const el = await mount({
      billName: "Bill 1",
      tableName: "Table 4",
      receiptGuests: 3,
      takesManualCard: true,
      invoiceChoiceOffered: true,
    });
    if (resizeVisible) el.parentElement!.removeAttribute("data-wt-theme-root");
    const root = el.shadowRoot!;
    const panel = root.querySelector("wt-full-screen-panel[data-quiet-pay]")!;
    const body = panel.shadowRoot!.querySelector("[part=body]")!;
    const invoice = choice(el)!.shadowRoot!.querySelector("[data-full-invoice-instead]")!;
    const tiles = [...root.querySelectorAll("wt-choice-tile")];
    const actions = ["card", "cash"].map((method) =>
      root.querySelector(`[data-quiet-pay-${method}]`)!,
    );
    const box = (node: Element) => node.getBoundingClientRect();
    const gap = () => box(tiles[1]!).top - box(tiles[0]!).bottom;
    expect(tiles).toHaveLength(4);
    expect(root.querySelector("[data-quiet-pay-tip]")).not.toBeNull();
    const tallGap = gap();
    await resize(650);
    await expect.poll(() => body.scrollHeight - body.clientHeight).toBe(0);
    expect(box(invoice).bottom).toBeLessThanOrEqual(box(body).bottom);
    expect(tiles.map((tile) => box(tile).height)).toEqual([56, 56, 56, 56]);
    expect(actions.map((button) => box(button).height)).toEqual([52, 52]);
    for (const action of actions) expect(box(action).bottom).toBeLessThanOrEqual(650);
    expect(gap()).toBeLessThan(tallGap);
    await resize(844);
    await expect.poll(gap).toBe(tallGap);
  },
);

const twoDishes = [1, 2].map((lineNo) => ({
  lineNo,
  lineId: `line-${lineNo}`,
  name: `Dish ${lineNo}`,
  quantity: "1",
  total: "60.00",
  unitTotal: null,
}));

async function review(el: TillBillPayDialog, ...lineNos: number[]): Promise<TablePayQuoteRequest> {
  const reads: TablePayQuoteRequest[] = [];
  el.addEventListener("bill-pay-quote", (event) => {
    reads.push((event as CustomEvent<TablePayQuoteRequest>).detail);
  });
  el.quoteContext = "items";
  for (const lineNo of lineNos) {
    payDishCheckbox(el, lineNo).click();
    await el.updateComplete;
  }
  await expect.poll(() => reads.length).toBeGreaterThan(0);
  const request = reads.at(-1)!;
  const amount = request.asked.choice.kind === "whole" ? "120.00" : "60.00";
  el.checkedQuote = {
    request,
    preview: { kind: "allocated", applied: amount, charged: amount, tip: "0.00", change: null },
    cash: null,
    refusal: null,
    revisions: {},
  };
  await el.updateComplete;
  await userEvent.click(el.shadowRoot!.querySelector("[data-items-continue]")!);
  await el.updateComplete;
  return request;
}

it.each([true, false])(
  "uses invoice delivery for all dishes and receipt delivery for a subset (all %s)",
  async (all) => {
    const saveInvoice = vi.fn().mockResolvedValue(true);
    const el = await mount({
      way: "items",
      lines: twoDishes,
      tableName: "Table 4",
      invoiceChoiceOffered: true,
      invoice: office,
      equipment: { roles: [] },
      receiptDelivery: { mayPrint: true, emailAvailable: true, saveInvoice },
    });
    await review(el, ...(all ? [1, 2] : [1]));
    if (!all) {
      expect(el.shadowRoot!.querySelector(".invoice-way")).toBeNull();
      expect(
        segmentedButton(el.shadowRoot!, ".receipt-way wt-segmented-control", "email"),
      ).toBeTruthy();
      return;
    }
    const email = segmentedButton(el.shadowRoot!, ".invoice-way wt-segmented-control", "email");
    expect(email).toBeTruthy();
    await userEvent.click(email!);
    const input = choice(el)!
      .querySelector('wt-input[name="email"]')!
      .shadowRoot!.querySelector("input")!;
    pastEarlyPress();
    await userEvent.click(el.shadowRoot!.querySelector("[data-quiet-pay-card]")!);
    expect(choice(el)!.querySelector('wt-input[name="email"]')).toHaveProperty(
      "error",
      EMPTY_REQUIRED,
    );
    await userEvent.fill(input, "guest@example.org");
    pastEarlyPress();
    await userEvent.click(el.shadowRoot!.querySelector("[data-quiet-pay-card]")!);
    expect(saveInvoice).toHaveBeenCalledWith("guest@example.org");
  },
);

it("keeps the usual Pay spacing after reviewing items from a long picker", async () => {
  const lines = Array.from({ length: 14 }, (_, index) => ({
    ...twoDishes[0]!,
    lineNo: index + 1,
    lineId: `line-${index + 1}`,
  }));
  const el = await mount({ way: "items", lines, tableName: "Table 4" });
  const panel = el.shadowRoot!.querySelector("wt-full-screen-panel[data-quiet-pay]")!;
  const body = panel.shadowRoot!.querySelector("[part=body]")!;
  expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  await review(el, 1);
  const amount = el.shadowRoot!.querySelector("wt-amount-block")!;
  expect(getComputedStyle(amount).paddingBlockStart).toBe("14px");
});

describe.each(surfaces)("Pay's invoice choice %s", (_, surface) => {
  it("draws Full invoice instead under the ways to pay with no full invoice set", async () => {
    const el = await mount({ ...surface, invoiceChoiceOffered: true });
    const line = choice(el)!;
    expect(line.hidden).toBe(false);
    expect(line.invoice).toBeNull();
    const link = line.shadowRoot!.querySelector<HTMLElement>("[data-full-invoice-instead]")!;
    expect(link.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      el.shadowRoot!.querySelector("[data-pay-way]")!.getBoundingClientRect().bottom,
    );
    const chosen = vi.fn();
    el.addEventListener("pay-choose-invoice", chosen);
    await userEvent.click(link);
    expect(chosen).toHaveBeenCalledOnce();
  });

  it("draws the saved full invoice's line in the link's place", async () => {
    const el = await mount({ ...surface, invoiceChoiceOffered: true, invoice: office });
    const line = choice(el)!;
    expect(line.invoice).toEqual(office);
    expect(line.shadowRoot!.querySelector("[data-full-invoice-instead]")).toBeNull();
    expect(line.shadowRoot!.querySelector("[data-pay-invoice-line]")).not.toBeNull();
    const receipt = vi.fn();
    el.addEventListener("pay-receipt-instead", receipt);
    await userEvent.click(line.shadowRoot!.querySelector<HTMLElement>("[data-receipt-instead]")!);
    expect(receipt).toHaveBeenCalledOnce();
  });

  it("hides the choice while Pay is busy", async () => {
    const el = await mount({ ...surface, invoiceChoiceOffered: true, invoice: office, busy: true });
    expect(choice(el)!.hidden).toBe(true);
  });

  it.each([{ picks: [1] }, { picks: [1, 2] }])(
    "hides the source bill's invoice choice when the picked items $picks get their own receipt",
    async ({ picks }) => {
      const el = await mount({
        ...surface,
        invoiceChoiceOffered: true,
        invoice: office,
        way: "items",
        lines: [...twoDishes, { ...twoDishes[0]!, lineNo: 3, lineId: "line-3", name: "Dish 3" }],
        billName: "Bill 1",
      });
      await review(el, ...picks);
      expect(choice(el)).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-pay-items-receipt]")).toBeNull();
    },
  );

  it("offers the receipt language for the items' own receipt", async () => {
    for (const invoiceChoiceOffered of [true, false]) {
      const el = await mount({
        ...surface,
        invoiceChoiceOffered,
        receiptLanguage: "ca",
        way: "items",
        lines: twoDishes,
      });
      await review(el, 1);
      const line = choice(el)!;
      await line.updateComplete;
      const language = line.shadowRoot!.querySelector<HTMLElement>("[data-pay-receipt-language]")!;
      expect(language.innerText.replace(/\s+/g, " ").trim()).toBe("Receipt in Catalan · Change");
      expect(line.shadowRoot!.querySelector("[data-full-invoice-instead]")).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-pay-items-receipt]")).toBeNull();
      const asked = vi.fn();
      el.addEventListener("pay-choose-receipt-language", asked);
      await userEvent.click(language.querySelector<HTMLElement>("[data-change-receipt-language]")!);
      expect(asked).toHaveBeenCalledOnce();
      cleanupWidgets();
    }
  });

  it("draws the bill's own invoice line once the items picked are the whole bill", async () => {
    const el = await mount({
      ...surface,
      invoiceChoiceOffered: true,
      invoice: office,
      way: "items",
      lines: twoDishes,
    });
    await review(el, 1, 2);
    expect(el.shadowRoot!.querySelector("[data-pay-items-receipt]")).toBeNull();
    expect(choice(el)!.invoice).toEqual(office);
  });

  it("draws neither with full invoices off", async () => {
    const el = await mount({ ...surface, invoice: office });
    expect(choice(el)).toBeNull();
  });
});

describe("Pay while the box's invoice choice is read again, which the till shows as busy", () => {
  it("keeps Other card machine off and hides the invoice choice", async () => {
    const el = await mount({
      tableName: "Table 4",
      invoiceChoiceOffered: true,
      takesManualCard: true,
    });
    const manual = () =>
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-quiet-pay-manual]")!;
    expect(manual().disabled).toBe(false);

    el.busy = true;
    await el.updateComplete;
    expect(manual().disabled).toBe(true);
    expect(choice(el)!.hidden).toBe(true);
  });

  it("keeps the confirm step's Take payment off", async () => {
    const el = await mount({ quiet: false, tableName: "Table 4", invoiceChoiceOffered: true });
    const asked: unknown[] = [];
    el.addEventListener("bill-pay-preview", (event) => asked.push((event as CustomEvent).detail));
    el.shadowRoot!.querySelector<HTMLInputElement>('input[name="method"][value="card"]')!.click();
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-pay-continue]")!.click();
    await el.updateComplete;
    el.asked = asked.at(-1) as TillBillPayDialog["asked"];
    el.preview = {
      kind: "allocated",
      applied: "120.00",
      tip: "0.00",
      change: null,
      charged: "120.00",
    };
    await el.updateComplete;
    const take = () =>
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-pay-confirm]")!;
    expect(take().textContent!.trim()).toBe(t("bill_pay.take"));
    expect(take().disabled).toBe(false);
    el.busy = true;
    await el.updateComplete;
    expect(take().disabled).toBe(true);
  });

  it("keeps Defer payment off", async () => {
    const el = await mount({
      tableName: "Table 4",
      invoiceChoiceOffered: true,
      deferredOffered: { state: "offered" },
    });
    const deferredClose = () =>
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-pay-deferred]")!;
    expect(deferredClose().disabled).toBe(false);
    el.busy = true;
    await el.updateComplete;
    expect(deferredClose().disabled).toBe(true);
  });
});

describe("Pay for items on a printed full invoice", () => {
  const dish = (lineNo: number) => ({
    lineNo,
    lineId: `line-${lineNo}`,
    name: `Dish ${lineNo}`,
    quantity: "1",
    total: "60.00",
    unitTotal: null,
  });

  async function mountItems(over: Partial<TillBillPayDialog>, ...lineNos: number[]) {
    const el = await mount({
      tableName: "Table 4",
      way: "items",
      lines: [dish(1), dish(2)],
      receiptLanguage: "ca",
      ...over,
    });
    const { asked } = await review(el, ...lineNos);
    return { el, asked };
  }

  it("shows Full invoice · the customer with Change and Receipt instead in place of the own-receipt line", async () => {
    const { el, asked } = await mountItems({ itemsInvoice: { line: office } }, 1);
    expect(el.shadowRoot!.querySelector("[data-pay-items-receipt]")).toBeNull();
    const line = choice(el)!;
    await line.updateComplete;
    expect(line.invoice).toEqual(office);
    const text = line.shadowRoot!.querySelector<HTMLElement>("[data-pay-invoice-text]")!;
    expect(text.innerText.replace(/\s+/g, " ").trim()).toBe(
      "Full invoice · Example Trading SL Printed on Office",
    );
    expect(
      line.shadowRoot!.querySelector<HTMLElement>("[data-pay-receipt-language]")!.innerText,
    ).toContain("Catalan");

    const changed = vi.fn();
    const receipt = vi.fn();
    const billChoice = vi.fn();
    el.addEventListener("pay-items-choose-invoice", changed);
    el.addEventListener("pay-items-receipt-instead", receipt);
    el.addEventListener("pay-choose-invoice", billChoice);
    el.addEventListener("pay-receipt-instead", billChoice);
    await userEvent.click(line.shadowRoot!.querySelector<HTMLElement>("[data-change-invoice]")!);
    await userEvent.click(line.shadowRoot!.querySelector<HTMLElement>("[data-receipt-instead]")!);
    expect(changed).toHaveBeenCalledOnce();
    expect(receipt).toHaveBeenCalledOnce();
    expect(billChoice).not.toHaveBeenCalled();
    expect(asked.choice).toEqual({
      kind: "items",
      picks: [{ lineNo: 1, lineId: "line-1" }],
    });
  });

  it("after Receipt instead offers Full invoice instead, and the payment asks for a receipt", async () => {
    const { el, asked } = await mountItems(
      { itemsInvoice: { line: null, invoice: { invoiceType: "F2" } } },
      1,
    );
    const line = choice(el)!;
    await line.updateComplete;
    expect(line.invoice).toBeNull();
    const changed = vi.fn();
    el.addEventListener("pay-items-choose-invoice", changed);
    await userEvent.click(
      line.shadowRoot!.querySelector<HTMLElement>("[data-full-invoice-instead]")!,
    );
    expect(changed).toHaveBeenCalledOnce();
    expect(asked.choice).toEqual({
      kind: "items",
      picks: [{ lineNo: 1, lineId: "line-1" }],
      invoice: { invoiceType: "F2" },
    });
  });

  it("draws the bill's own choice once every item is picked, and the payment carries none", async () => {
    const { el, asked } = await mountItems(
      {
        itemsInvoice: { line: null, invoice: { invoiceType: "F2" } },
        invoiceChoiceOffered: false,
      },
      1,
      2,
    );
    expect(choice(el)!.invoice).toBeNull();
    expect(choice(el)!.invoiceOffered).toBe(false);
    expect(asked.choice).toEqual({ kind: "whole" });
  });

  it("offers no invoice choice on a bill whose items default to a receipt", async () => {
    const { el } = await mountItems({ invoiceChoiceOffered: true, invoice: office }, 1);
    expect(el.shadowRoot!.querySelector("[data-pay-items-receipt]")).toBeNull();
    expect(choice(el)!.invoice).toBeNull();
  });
});
describe("A part payer's own receipt", () => {
  const acme: PayInvoice = {
    name: "Acme Travel SL",
    delivery: { by: "email", address: "accounts@acme.example" },
    receiptAllowed: true,
  };
  const acmeInvoice = {
    invoiceType: "F1" as const,
    recipient: {
      legalName: "Acme Travel SL",
      taxId: "B12345678",
      address: "Calle Mayor 1, 46001 Valencia",
      countryCode: "ES",
    },
  };

  async function confirming(over: Partial<TillBillPayDialog> = {}, applied = "30.00") {
    return mount({
      quiet: false,
      way: "contribution",
      ownReceiptOffered: true,
      invoiceChoiceOffered: true,
      asked: {
        choice: { kind: "contribution", amount: applied },
        pay: { method: "cash", tendered: applied },
      },
      preview: { kind: "allocated", applied, tip: "0.00", change: "0.00", charged: null },
      ...over,
    });
  }
  const receiptBar = "[data-pay-own-receipt] wt-segmented-control";
  const answer = async (el: TillBillPayDialog, value: "yes" | "no") => {
    segmentedButton(el.shadowRoot!, receiptBar, value === "yes" ? "separate" : "part")!.click();
    await el.updateComplete;
  };
  const ownLine = (el: TillBillPayDialog) =>
    el.shadowRoot!.querySelector<TillPayInvoiceLine>(
      "[data-pay-own-invoice] till-pay-invoice-line",
    );
  const confirmed = (el: TillBillPayDialog) => {
    const seen: unknown[] = [];
    el.addEventListener("bill-pay-confirm", (event) => seen.push((event as CustomEvent).detail));
    return seen;
  };
  const confirm = async (el: TillBillPayDialog) => {
    el.shadowRoot!.querySelector<HTMLElement>("[data-pay-confirm]")!.click();
    await el.updateComplete;
  };

  /** The usual Pay window on a full-invoice bill, a part payment of `applied` quoted. */
  async function paying(over: Partial<TillBillPayDialog> = {}, applied = "30.00") {
    const el = await mount({
      way: "contribution",
      amount: applied,
      ownReceiptOffered: true,
      invoiceChoiceOffered: true,
      invoice: office,
      savedInvoice: office,
      ownInvoice: { line: office },
      ...over,
    });
    const quoted = { kind: "allocated" as const, applied, tip: "0.00", change: null };
    el.addEventListener("bill-pay-quote", (event) => {
      const request = (event as CustomEvent<TablePayQuoteRequest>).detail;
      el.checkedQuote = {
        request,
        preview: { ...quoted, charged: applied },
        cash: { ...quoted, change: "0.00", charged: null },
        refusal: null,
        revisions: {},
      };
    });
    el.quoteContext = "table bill";
    await expect.poll(() => segmentedButton(el.shadowRoot!, receiptBar, "separate")).not.toBeNull();
    return el;
  }
  /** The one invoice line Pay draws; fails when it draws none or more than one. */
  const onlyLine = (el: TillBillPayDialog) => {
    const drawn = el.shadowRoot!.querySelectorAll<TillPayInvoiceLine>("till-pay-invoice-line");
    expect(drawn).toHaveLength(1);
    return drawn[0];
  };

  it("in the usual Pay window, Yes puts the payer's line in place of the bill's, and No brings the bill's back", async () => {
    const el = await paying({ receiptLanguage: "es" });
    expect(onlyLine(el)).toBe(choice(el));
    await answer(el, "yes");
    expect(onlyLine(el)).toBe(ownLine(el));
    expect(ownLine(el)!.invoice).toEqual(office);
    expect(ownLine(el)!.receiptLanguage).toBe("es");
    await answer(el, "no");
    expect(onlyLine(el)).toBe(choice(el));
    expect(ownLine(el)).toBeNull();
  });

  it("names the payer's separate document on An amount before and after Receipt instead", async () => {
    const el = await mount({
      tableName: "Table 4",
      ownReceiptOffered: true,
      invoiceChoiceOffered: true,
      invoice: office,
      savedInvoice: office,
      ownInvoice: { line: acme, invoice: acmeInvoice },
    });
    const separateButton = () =>
      segmentedButton(el.shadowRoot!, "[data-amount-receipt] wt-segmented-control", "separate")!;
    const quoted = { kind: "allocated" as const, applied: "30.00", tip: "0.00", change: null };
    el.addEventListener("bill-pay-quote", (event) => {
      el.checkedQuote = {
        request: (event as CustomEvent<TablePayQuoteRequest>).detail,
        preview: { ...quoted, charged: "30.00" },
        cash: { ...quoted, change: "0.00", charged: null },
        refusal: null,
        revisions: {},
      };
    });
    el.quoteContext = "table bill";
    el.shadowRoot!.querySelector<HTMLElement>('[data-quiet-pay-way="contribution"]')!.click();
    await el.updateComplete;
    const amount = el
      .shadowRoot!.querySelector('wt-price-input[name="amount"]')!
      .shadowRoot!.querySelector("input")!;
    amount.value = "30.00";
    amount.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
    const receipt = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
      "[data-amount-receipt] wt-segmented-control",
    )!;
    await receipt.updateComplete;
    expect(separateButton().textContent?.trim()).toBe("Separate invoice");
    expect(receipt.value).toBe("part");
    await userEvent.click(separateButton());
    await el.updateComplete;
    expect(receipt.value).toBe("separate");
    el.shadowRoot!.querySelector<HTMLElement>("[data-amount-continue]")!.click();
    await expect.poll(() => ownLine(el)).not.toBeNull();
    const line = ownLine(el)!;
    expect(onlyLine(el)).toBe(line);
    expect(line.invoice).toEqual(acme);
    expect(el.shadowRoot!.querySelector(receiptBar)).toHaveProperty("value", "separate");

    el.addEventListener("pay-own-receipt-instead", () => {
      el.ownInvoice = { line: null, invoice: { invoiceType: "F2" } };
    });
    await line.updateComplete;
    await userEvent.click(line.shadowRoot!.querySelector<HTMLElement>("[data-receipt-instead]")!);
    await expect.poll(() => ownLine(el)?.invoice).toBeNull();
    el.shadowRoot!.querySelector("[data-quiet-pay] wt-top-bar")!.dispatchEvent(
      new CustomEvent("wt-back", { bubbles: true, composed: true }),
    );
    await expect.poll(() => separateButton()?.textContent?.trim()).toBe("Separate receipt");
    expect(separateButton().getAttribute("aria-checked")).toBe("true");
  });

  it("with no payer's line, as on a device that takes no orders, Yes keeps the bill's line and sends no invoice", async () => {
    const usual = await paying({ ownInvoice: null });
    await answer(usual, "yes");
    expect(ownLine(usual)).toBeNull();
    expect(onlyLine(usual)).toBe(choice(usual));
    cleanupWidgets();

    const el = await confirming({ ownInvoice: null });
    const seen = confirmed(el);
    await answer(el, "yes");
    expect(ownLine(el)).toBeNull();
    await expect
      .element(
        page.elementLocator(el).getByRole("radiogroup", { name: t("bill_pay.receipt_for_amount") }),
      )
      .toBeVisible();
    await confirm(el);
    expect(seen).toEqual([{ ownReceipt: true }]);
  });

  it("draws the payer's line inside the question, which names its group", async () => {
    const el = await paying();
    const question = el.shadowRoot!.querySelector("[data-pay-own-receipt]")!;
    expect(segmentedButton(el.shadowRoot!, receiptBar, "part")!.getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(question.querySelector("p")).toBeNull();
    await answer(el, "yes");
    const name = t("bill_pay.receipt_for_amount");
    await expect
      .element(page.elementLocator(el).getByRole("radiogroup", { name, exact: true }))
      .toBeVisible();
    expect(question.contains(ownLine(el))).toBe(true);
  });

  it("offers Receipt instead only while this payment is within the simplified-invoice limit", async () => {
    for (const [applied, offered] of [
      ["3000.00", true],
      ["3000.01", false],
    ] as const) {
      const el = await paying(
        {
          simplifiedLimit: "3000.00",
          balance: { ...balance, total: "5000.00", outstanding: "5000.00" },
          savedInvoice: { ...office, receiptAllowed: false },
        },
        applied,
      );
      await answer(el, "yes");
      const line = ownLine(el)!;
      await line.updateComplete;
      expect(line.shadowRoot!.querySelector("[data-change-invoice]")).not.toBeNull();
      expect(line.shadowRoot!.querySelector("[data-receipt-instead]") !== null).toBe(offered);
      cleanupWidgets();
    }
  });

  it("after Yes on a bill set for a receipt shows Full invoice instead; No shows nothing more", async () => {
    const el = await confirming({ ownInvoice: { line: null } });
    expect(ownLine(el)).toBeNull();
    await answer(el, "yes");
    const line = ownLine(el)!;
    await line.updateComplete;
    expect(line.invoiceOffered).toBe(true);
    expect(line.invoice).toBeNull();
    expect(line.shadowRoot!.querySelector("[data-full-invoice-instead]")).not.toBeNull();
    await answer(el, "no");
    expect(ownLine(el)).toBeNull();
  });

  it("after Yes on a bill set for a full invoice shows Full invoice · its customer with Change and Receipt instead", async () => {
    const el = await confirming({ savedInvoice: office, ownInvoice: { line: office } });
    await answer(el, "yes");
    const line = ownLine(el)!;
    await line.updateComplete;
    const text = line.shadowRoot!.querySelector<HTMLElement>("[data-pay-invoice-text]")!;
    expect(text.innerText.replace(/\s+/g, " ").trim()).toBe(
      "Full invoice · Example Trading SL Printed on Office",
    );
    expect(line.shadowRoot!.querySelector("[data-change-invoice]")).not.toBeNull();
    expect(line.shadowRoot!.querySelector("[data-receipt-instead]")).not.toBeNull();
  });

  it("keeps the confirmation width when Separate receipt shows the payer's invoice", async () => {
    const el = await confirming({ savedInvoice: office, ownInvoice: { line: office } }, "20.00");
    const dialog = el.shadowRoot!.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
    await answer(el, "no");
    const partWidth = dialog.getBoundingClientRect().width;

    await answer(el, "yes");
    const line = ownLine(el)!;
    await line.updateComplete;
    expect(line.invoice).toEqual(office);
    expect(dialog.getBoundingClientRect().width).toBe(partWidth);
  });

  it("shows the payer's own choice once set, not the bill's", async () => {
    const el = await confirming({
      savedInvoice: office,
      ownInvoice: { line: acme, invoice: acmeInvoice },
    });
    await answer(el, "yes");
    const line = ownLine(el)!;
    await line.updateComplete;
    expect(line.invoice).toEqual(acme);
  });

  it("Change and Full invoice instead raise pay-own-choose-invoice, never the bill's own event", async () => {
    const el = await confirming({ savedInvoice: office, ownInvoice: { line: office } });
    const own = vi.fn();
    const billChoice = vi.fn();
    el.addEventListener("pay-own-choose-invoice", own);
    el.addEventListener("pay-choose-invoice", billChoice);
    await answer(el, "yes");
    const line = ownLine(el)!;
    await line.updateComplete;
    await userEvent.click(line.shadowRoot!.querySelector<HTMLElement>("[data-change-invoice]")!);
    expect(own).toHaveBeenCalledOnce();

    el.ownInvoice = { line: null };
    await el.updateComplete;
    await line.updateComplete;
    await userEvent.click(
      line.shadowRoot!.querySelector<HTMLElement>("[data-full-invoice-instead]")!,
    );
    expect(own).toHaveBeenCalledTimes(2);
    expect(billChoice).not.toHaveBeenCalled();
  });

  it("switches the separate document label after the app applies Receipt instead", async () => {
    const el = await confirming({ savedInvoice: office, ownInvoice: { line: office } });
    const own = vi.fn();
    const billReceipt = vi.fn();
    el.addEventListener("pay-own-receipt-instead", own);
    el.addEventListener("pay-receipt-instead", billReceipt);
    const separate = () => segmentedButton(el.shadowRoot!, receiptBar, "separate")!;
    expect(separate().textContent?.trim()).toBe("Separate invoice");
    await answer(el, "yes");
    const line = ownLine(el)!;
    await line.updateComplete;
    await userEvent.click(line.shadowRoot!.querySelector<HTMLElement>("[data-receipt-instead]")!);
    await el.updateComplete;
    expect(own).toHaveBeenCalledOnce();
    expect(billReceipt).not.toHaveBeenCalled();
    expect(el.ownInvoice).toEqual({ line: office });

    el.ownInvoice = { line: null, invoice: { invoiceType: "F2" } };
    await expect.poll(() => separate().textContent?.trim()).toBe("Separate receipt");
    expect(separate().getAttribute("aria-checked")).toBe("true");
    expect(ownLine(el)!.invoice).toBeNull();
  });

  it("sends the payer's choice with Yes, only ownReceipt when the payer keeps the bill's choice, and neither with No", async () => {
    const chosen = await confirming({ ownInvoice: { line: acme, invoice: acmeInvoice } });
    const sentChosen = confirmed(chosen);
    await answer(chosen, "yes");
    await confirm(chosen);
    expect(sentChosen).toEqual([{ ownReceipt: true, invoice: acmeInvoice }]);
    cleanupWidgets();

    const receipt = await confirming({
      ownInvoice: { line: null, invoice: { invoiceType: "F2" } },
    });
    const sentReceipt = confirmed(receipt);
    await answer(receipt, "yes");
    await confirm(receipt);
    expect(sentReceipt).toEqual([{ ownReceipt: true, invoice: { invoiceType: "F2" } }]);
    cleanupWidgets();

    const kept = await confirming({ savedInvoice: office, ownInvoice: { line: office } });
    const sentKept = confirmed(kept);
    await answer(kept, "yes");
    await confirm(kept);
    expect(sentKept).toEqual([{ ownReceipt: true }]);
    cleanupWidgets();

    const declined = await confirming({ ownInvoice: { line: acme, invoice: acmeInvoice } });
    const sentDeclined = confirmed(declined);
    await answer(declined, "no");
    await confirm(declined);
    expect(sentDeclined).toEqual([{}]);
  });

  it("raises pay-own-receipt-cleared when the answer leaves Yes, and keeps what it was given", async () => {
    const el = await confirming({ ownInvoice: { line: acme, invoice: acmeInvoice } });
    const cleared = vi.fn();
    el.addEventListener("pay-own-receipt-cleared", cleared);
    await answer(el, "yes");
    expect(cleared).not.toHaveBeenCalled();
    await answer(el, "no");
    expect(cleared).toHaveBeenCalledOnce();
    expect(el.ownInvoice).toEqual({ line: acme, invoice: acmeInvoice });
  });
});
