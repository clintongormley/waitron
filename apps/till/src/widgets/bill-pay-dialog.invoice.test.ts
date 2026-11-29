import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./bill-pay-dialog.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
import type { PayInvoice, TillPayInvoiceLine } from "./pay-invoice-line.js";
import type { BillBalance } from "../api/payments-api.js";

const balance: BillBalance = {
  workingOrderId: "wo-4",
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
    });
    expect(choice(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-pay-items-receipt]")?.textContent?.trim()).toBe(
      "These items get a receipt of their own.",
    );
  });

  it("draws neither with full invoices off", async () => {
    const el = await mount({ ...surface, invoice: office });
    expect(choice(el)).toBeNull();
  });
});

describe("Pay while the box's invoice choice is read again", () => {
  it("keeps Other card machine off while reading or after a failed read, and offers Try again once it failed", async () => {
    const el = await mount({
      tableName: "Table 4",
      invoiceChoiceOffered: true,
      takesManualCard: true,
    });
    const manual = () =>
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-quiet-pay-manual]")!;
    const again = () => el.shadowRoot!.querySelector<HTMLElement>("[data-pay-invoice-reread]");
    const message = () =>
      el.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error;
    expect(manual().disabled).toBe(false);

    el.invoiceReread = "reading";
    await el.updateComplete;
    expect(manual().disabled).toBe(true);
    expect(choice(el)!.hidden).toBe(true);
    expect(again()).toBeNull();
    expect(message()).toBe("");

    el.invoiceReread = "failed";
    await el.updateComplete;
    expect(manual().disabled).toBe(true);
    expect(message()).toBe(t("bill_pay.invoice_unread"));
    const asked = vi.fn();
    el.addEventListener("bill-pay-invoice-reread", asked);
    again()!.click();
    expect(asked).toHaveBeenCalledOnce();
  });

  for (const locale of ["en", "es"] as const)
    it(`tells staff to press the Try again button drawn under a failed read (${locale})`, async () => {
      setLocale(locale);
      const el = await mount({ tableName: "Table 4", invoiceChoiceOffered: true });
      el.invoiceReread = "failed";
      await el.updateComplete;
      const again = el.shadowRoot!.querySelector<HTMLElement>("[data-pay-invoice-reread]")!;
      const message = el.shadowRoot!.querySelector<HTMLElement & { error: string }>(
        "wt-form-actions",
      )!.error;
      expect(message).toBe(t("bill_pay.invoice_unread"));
      expect(message).toContain(again.textContent!.trim());
    });

  it("keeps the confirm step's Take payment off while the choice is read again and after that read fails", async () => {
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
    for (const reread of ["reading", "failed"] as const) {
      el.invoiceReread = reread;
      await el.updateComplete;
      expect(take().disabled).toBe(true);
    }
  });

  it("keeps Close as deferred payment off while the choice is read again and after that read fails", async () => {
    const el = await mount({
      tableName: "Table 4",
      invoiceChoiceOffered: true,
      deferredOffered: { state: "offered" },
    });
    const deferredClose = () =>
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-pay-deferred]")!;
    expect(deferredClose().disabled).toBe(false);
    for (const reread of ["reading", "failed"] as const) {
      el.invoiceReread = reread;
      await el.updateComplete;
      expect(deferredClose().disabled).toBe(true);
    }
  });
});
