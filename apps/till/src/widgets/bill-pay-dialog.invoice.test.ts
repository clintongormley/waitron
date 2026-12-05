import { payDishCheckbox } from "../../test/bill-pay-app.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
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

  it("says the items get a receipt of their own in place of the invoice line when paying for items", async () => {
    const el = await mount({
      ...surface,
      invoiceChoiceOffered: true,
      invoice: office,
      way: "items",
      lines: twoDishes,
      billName: "Bill 1",
    });
    await review(el, 1);
    expect(choice(el)).toBeNull();
    expect(
      el
        .shadowRoot!.querySelector("[data-pay-items-receipt]")
        ?.textContent?.replace(/\s+/g, " ")
        .trim(),
    ).toBe(
      "These dishes move to a bill of their own with its own receipt. The rest stays on Bill 1.",
    );
  });

  it("keeps the receipt language under the items' own-receipt line, as the new bill prints in it", async () => {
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
      const ownReceipt = el.shadowRoot!.querySelector("[data-pay-items-receipt]");
      expect(line.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        ownReceipt!.getBoundingClientRect().bottom,
      );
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

  it("keeps Close as deferred payment off", async () => {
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

  it("keeps today's own-receipt line on any other bill", async () => {
    const { el } = await mountItems({ invoiceChoiceOffered: true, invoice: office }, 1);
    expect(el.shadowRoot!.querySelector("[data-pay-items-receipt]")).not.toBeNull();
    expect(choice(el)!.invoice).toBeNull();
  });
});
