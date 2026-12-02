import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  balanceOf,
  billOf,
  choosePayWay,
  flush,
  inDialog,
  openTable,
  press,
  pressPayDish,
  resetBillPayDrafts,
  stubApi,
  takenOf,
  till,
  type,
} from "../test/bill-pay-app.js";
import {
  SPANISH_CUSTOMER,
  fill,
  payInvoiceLine,
  useFullInvoice,
} from "../test/invoice-choice-requests-app.js";
import { invoiceBack, invoiceScreen } from "../test/invoice-screen.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { setLocale, t } from "./i18n/t.js";
import "./till-app.js";
import type { TillApp } from "./till-app.js";
import type { TillApi } from "./api/client.js";
import type { ItemPaymentResult } from "./api/item-payment-types.js";

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

const customer = {
  taxId: "B12345674",
  legalName: "Example Trading SL",
  address: "Calle Mayor 1, 28001 Madrid",
  countryCode: "ES",
};

/** The printed full invoice wo-4 for Example Trading SL. */
const printedFullInvoice = billOf({
  status: "placed",
  invoiceNumber: "F-1/12",
  invoiceType: "F1",
  recipient: customer,
});

const paid: ItemPaymentResult = {
  billId: "wo-9",
  payment: takenOf(
    { applied: "12.00", tendered: "50.00", change: "38.00" },
    { workingOrderId: "wo-9", status: "settled", total: "12.00", received: "12.00" },
  ),
  sourceBalance: balanceOf({ total: "108.00", outstanding: "108.00" }),
};

async function payForTarta(bills = [printedFullInvoice]) {
  const api: TillApi = stubApi({
    getTill: vi.fn().mockResolvedValue({ ...till, fullInvoices: true }),
    getPartyBills: vi.fn().mockResolvedValue(bills),
    getBillBalance: vi.fn().mockResolvedValue(balanceOf({ status: "placed" })),
    previewItemPayment: vi
      .fn()
      .mockResolvedValue({ total: "12.00", applied: "12.00", tip: "0.00", change: "38.00" }),
    payForItems: vi.fn().mockResolvedValue(paid),
    setOrderInvoiceChoice: vi.fn().mockResolvedValue({ revision: 2 }),
    getReceiptPrintStatus: vi.fn().mockRejectedValue({ code: "network" }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const order = await openTable(el);
  order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);
  await choosePayWay(el, "items");
  await pressPayDish(el, 4);
  return { el, api };
}

const lineText = (el: TillApp) =>
  payInvoiceLine(el)!
    .shadowRoot!.querySelector<HTMLElement>("[data-pay-invoice-text]")!
    .innerText.replace(/\s+/g, " ")
    .trim();

async function payCash(el: TillApp) {
  await type(el, "tendered", "50");
  await press(el, "[data-pay-continue]");
  await press(el, "[data-pay-confirm]");
}

describe("till-app: Pay for items on a printed full invoice", () => {
  it("shows the invoice's customer and, by default, sends no invoice with the preview or the payment", async () => {
    const { el, api } = await payForTarta();
    await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice).toBeTruthy());
    expect(lineText(el)).toMatch(/^Full invoice · Example Trading SL/);
    expect(inDialog(el, "[data-pay-items-receipt]")).toBeNull();
    await payCash(el);
    expect(vi.mocked(api.previewItemPayment).mock.calls.at(-1)![1]).not.toHaveProperty("invoice");
    expect(vi.mocked(api.payForItems).mock.calls[0]![1]).not.toHaveProperty("invoice");
  });

  it("Change opens the full invoice for this payment only: saving sends nothing to the bill, and the payment carries it", async () => {
    const { el, api } = await payForTarta();
    await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice).toBeTruthy());
    const line = payInvoiceLine(el)!;
    line.shadowRoot!.querySelector<HTMLElement>("[data-change-invoice]")!.click();
    await flush(el);
    await vi.waitFor(() => expect(invoiceScreen(el)).not.toBeNull());
    const form = invoiceScreen(el)!;
    await form.updateComplete;
    expect(form.shadowRoot!.querySelector("wt-top-bar")!.backLabel).toBe(t("bill_pay.title"));
    expect(form.shadowRoot!.querySelector("[data-invoice-save]")!.textContent!.trim()).toBe(
      t("bill_pay.items_invoice_save"),
    );
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(lineText(el)).toMatch(/^Full invoice · Example Guest/));

    await payCash(el);
    const invoice = {
      invoiceType: "F1",
      recipient: expect.objectContaining({ taxId: "12345678Z", legalName: "Example Guest" }),
    };
    expect(vi.mocked(api.previewItemPayment).mock.calls.at(-1)![1]).toMatchObject({ invoice });
    expect(vi.mocked(api.payForItems).mock.calls[0]![1]).toMatchObject({ invoice });
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
  });

  it("Receipt instead makes the preview and the payment ask for a receipt", async () => {
    const { el, api } = await payForTarta();
    await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice).toBeTruthy());
    payInvoiceLine(el)!.shadowRoot!.querySelector<HTMLElement>("[data-receipt-instead]")!.click();
    await flush(el);
    await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice).toBeNull());
    expect(
      payInvoiceLine(el)!.shadowRoot!.querySelector("[data-full-invoice-instead]"),
    ).not.toBeNull();
    await payCash(el);
    expect(vi.mocked(api.previewItemPayment).mock.calls.at(-1)![1]).toMatchObject({
      invoice: { invoiceType: "F2" },
    });
    expect(vi.mocked(api.payForItems).mock.calls[0]![1]).toMatchObject({
      invoice: { invoiceType: "F2" },
    });
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
  });

  async function openChange(el: TillApp) {
    await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice).toBeTruthy());
    payInvoiceLine(el)!.shadowRoot!.querySelector<HTMLElement>("[data-change-invoice]")!.click();
    await flush(el);
    await vi.waitFor(() => expect(invoiceScreen(el)).not.toBeNull());
    await invoiceScreen(el)!.updateComplete;
    return invoiceScreen(el)!;
  }

  it("the screen's Receipt instead also asks for a receipt for this payment only", async () => {
    const { el, api } = await payForTarta();
    const form = await openChange(el);
    form.shadowRoot!.querySelector<HTMLElement>("[data-invoice-simplified]")!.click();
    await flush(el);
    expect(invoiceScreen(el)).toBeNull();
    await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice).toBeNull());
    await payCash(el);
    expect(vi.mocked(api.payForItems).mock.calls[0]![1]).toMatchObject({
      invoice: { invoiceType: "F2" },
    });
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
  });

  it("Back leaves the choice as it was and returns to Pay", async () => {
    const { el, api } = await payForTarta();
    const form = await openChange(el);
    invoiceBack(form).click();
    await flush(el);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    expect(lineText(el)).toMatch(/^Full invoice · Example Trading SL/);
    await payCash(el);
    expect(vi.mocked(api.payForItems).mock.calls[0]![1]).not.toHaveProperty("invoice");
  });

  it("shows no such line on a printed receipt", async () => {
    const { el } = await payForTarta([billOf({ status: "placed", invoiceNumber: "A-1/405" })]);
    await flush(el);
    expect(payInvoiceLine(el)?.invoice ?? null).toBeNull();
    expect(
      payInvoiceLine(el)?.shadowRoot!.querySelector("[data-full-invoice-instead]") ?? null,
    ).toBeNull();
  });
});
