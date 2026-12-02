import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  balanceOf,
  billOf,
  choosePayMethod,
  choosePayWay,
  equipmentItem,
  equipmentWith,
  flush,
  inDialog,
  openTable,
  press,
  pressPayDish,
  resetBillPayDrafts,
  stubApi,
  takeBillPaymentFromDialog,
  takenOf,
  tableOrder,
  text,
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
import { fill as fillIn, setLocale, t } from "./i18n/t.js";
import "./till-app.js";
import type { TillApp } from "./till-app.js";
import type { TillApi } from "./api/client.js";
import type { PartyBill } from "./api/floor-api.js";
import type { ItemPaymentResult } from "./api/item-payment-types.js";
import type { CapabilityFlag } from "./layout.js";

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

const customer = {
  taxId: "B12345674",
  legalName: "Example Trading SL",
  address: "Calle Mayor 1, 28001 Madrid, Madrid",
  countryCode: "ES",
};

/** The printed full invoice wo-4 for Example Trading SL. */
const printedFullInvoice = billOf({
  status: "placed",
  invoiceNumber: "F-1/12",
  invoiceType: "F1",
  recipient: customer,
  itemsStartAsFullInvoice: true,
});

const paid: ItemPaymentResult = {
  billId: "wo-9",
  payment: takenOf(
    { applied: "12.00", tendered: "50.00", change: "38.00" },
    { workingOrderId: "wo-9", status: "settled", total: "12.00", received: "12.00" },
  ),
  sourceBalance: balanceOf({ total: "108.00", outstanding: "108.00" }),
};

async function payForTarta(
  bills: PartyBill[] | (() => PartyBill[]) = [printedFullInvoice],
  overrides: Record<string, unknown> = {},
) {
  const api: TillApi = stubApi({
    getTill: vi.fn().mockResolvedValue({ ...till, fullInvoices: true }),
    getPartyBills: vi.fn(async () => (typeof bills === "function" ? bills() : bills)),
    getBillBalance: vi.fn().mockResolvedValue(balanceOf({ status: "placed" })),
    previewItemPayment: vi
      .fn()
      .mockResolvedValue({ total: "12.00", applied: "12.00", tip: "0.00", change: "38.00" }),
    payForItems: vi.fn().mockResolvedValue(paid),
    setOrderInvoiceChoice: vi.fn().mockResolvedValue({ revision: 2 }),
    getReceiptPrintStatus: vi.fn().mockRejectedValue({ code: "network" }),
    ...overrides,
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

  it("Full invoice instead after Receipt instead opens the screen on the bill's customer", async () => {
    const { el, api } = await payForTarta();
    await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice).toBeTruthy());
    payInvoiceLine(el)!.shadowRoot!.querySelector<HTMLElement>("[data-receipt-instead]")!.click();
    await flush(el);
    await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice).toBeNull());
    payInvoiceLine(el)!
      .shadowRoot!.querySelector<HTMLElement>("[data-full-invoice-instead]")!
      .click();
    await flush(el);
    await vi.waitFor(() => expect(invoiceScreen(el)).not.toBeNull());
    const form = invoiceScreen(el)!;
    await form.updateComplete;
    const value = (name: string) =>
      form
        .shadowRoot!.querySelector(`[name=${name}]`)!
        .shadowRoot!.querySelector<HTMLInputElement>("input")!.value;
    await vi.waitFor(() => expect(value("legalName")).toBe("Example Trading SL"));
    expect(value("taxId")).toBe("B12345674");
    expect(form.shadowRoot!.querySelector("[data-invoice-simplified]")).toBeNull();

    await useFullInvoice(el, form);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    await vi.waitFor(() => expect(lineText(el)).toMatch(/^Full invoice · Example Trading SL/));
    await payCash(el);
    expect(vi.mocked(api.payForItems).mock.calls[0]![1]).not.toHaveProperty("invoice");
  });

  it("customer details the box refuses for this payment say to press Change", async () => {
    const { el } = await payForTarta([printedFullInvoice], {
      previewItemPayment: vi.fn(async (_bill: string, ask: { invoice?: unknown }) => {
        if (ask.invoice !== undefined) throw { code: "invoice.recipient_invalid" };
        return { total: "12.00", applied: "12.00", tip: "0.00", change: "38.00" };
      }),
    });
    const form = await openChange(el);
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    await type(el, "tendered", "50");
    await press(el, "[data-pay-continue]");
    await vi.waitFor(() =>
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.items_recipient_invalid")),
    );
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

  it("a payment taken leaves no choice behind: the next guest's items get the bill's own invoice again", async () => {
    const { el, api } = await payForTarta();
    await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice).toBeTruthy());
    payInvoiceLine(el)!.shadowRoot!.querySelector<HTMLElement>("[data-receipt-instead]")!.click();
    await flush(el);
    await payCash(el);
    expect(vi.mocked(api.payForItems).mock.calls[0]![1]).toMatchObject({
      invoice: { invoiceType: "F2" },
    });

    await pressPayDish(el, 3);
    await payCash(el);
    expect(vi.mocked(api.previewItemPayment).mock.calls.at(-1)![1]).not.toHaveProperty("invoice");
    expect(vi.mocked(api.payForItems).mock.calls[1]![1]).not.toHaveProperty("invoice");
  });

  /** Receipt instead, then a reader card on the printed full invoice wo-4 answered `outcome`, which
   * moves the window to wo-5, the bill wo-4 was reopened as. */
  async function readerCardOnPrinted(outcome: "timeout" | "declined") {
    const reader = { id: "5b1c3a52-0000-4000-8000-000000000001", name: "Barra" };
    let paid = false;
    const answer: ItemPaymentResult = {
      billId: "wo-9",
      payment: {
        ...takenOf(
          {
            method: "card",
            entry: "reader",
            applied: "12.00",
            tendered: null,
            change: null,
            state: outcome === "timeout" ? "pending" : "failed",
          },
          outcome === "timeout"
            ? { workingOrderId: "wo-9", total: "12.00", reserved: "12.00", outstanding: "0.00" }
            : { workingOrderId: "wo-9", status: "abandoned", outstanding: "0.00" },
        ),
        outcome,
      },
      // The draft fixture serves wo-5, so it stands for the reopened bill.
      sourceBalance: balanceOf({ workingOrderId: "wo-5" }),
    };
    const credited = billOf({
      ...printedFullInvoice,
      billNumber: null,
      status: "abandoned",
      correctives: ["R-1/4"],
      outstanding: "0.00",
    });
    const reopenedBill = billOf({
      workingOrderId: "wo-5",
      billNumber: 2,
      invoiceType: "F1",
      recipient: customer,
      reopenedFrom: "wo-4",
      itemsStartAsFullInvoice: true,
    });
    const opened = await payForTarta(
      () => (paid ? [credited, reopenedBill] : [printedFullInvoice]),
      {
        getTill: vi.fn().mockResolvedValue({
          ...till,
          fullInvoices: true,
          cardProvider: "stripe_terminal",
          capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
          activeReaders: [{ ...reader, provider: "stripe_terminal" }],
          defaultReaderId: reader.id,
        }),
        getDeviceEquipment: vi
          .fn()
          .mockResolvedValue(
            equipmentWith(equipmentItem(reader.id, reader.name, { provider: "stripe" })),
          ),
        previewItemPayment: vi
          .fn()
          .mockResolvedValue({ total: "12.00", applied: "12.00", tip: "0.00", change: null }),
        payForItems: vi.fn(async () => {
          paid = true;
          return answer;
        }),
      },
    );
    const { el, api } = opened;
    await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice).toBeTruthy());
    payInvoiceLine(el)!.shadowRoot!.querySelector<HTMLElement>("[data-receipt-instead]")!.click();
    await flush(el);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    await flush(el, 6);
    expect(vi.mocked(api.payForItems).mock.calls[0]![1]).toMatchObject({
      invoice: { invoiceType: "F2" },
    });
    expect(tableOrder(el).orderId).toBe("wo-5");
    return opened;
  }

  it.each(["timeout", "declined"] as const)(
    "a reader card answered %s, which moves the window to the reopened bill, leaves no choice behind",
    async (outcome) => {
      const { el, api } = await readerCardOnPrinted(outcome);
      await pressPayDish(el, 3);
      await takeBillPaymentFromDialog(el);
      await flush(el, 6);
      expect(vi.mocked(api.previewItemPayment).mock.calls.at(-1)![0]).toBe("wo-5");
      expect(vi.mocked(api.previewItemPayment).mock.calls.at(-1)![1]).not.toHaveProperty("invoice");
      expect(vi.mocked(api.payForItems).mock.calls[1]![1]).not.toHaveProperty("invoice");
    },
  );

  it.each(["en", "es"] as const)(
    "the confirm step says in %s that a corrective invoice cancels the printed full invoice",
    async (locale) => {
      const { el } = await payForTarta();
      await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice).toBeTruthy());
      setLocale(locale);
      await flush(el);
      await type(el, "tendered", "50");
      await press(el, "[data-pay-continue]");
      const warning = fillIn(t("bill_pay.items_own_bill_printed_full"), {
        customer: "Example Trading SL",
      });
      expect(warning).not.toBe(t("bill_pay.items_own_bill_printed"));
      if (locale === "en")
        expect(warning).toBe(
          "This cancels the invoice to Example Trading SL with a corrective invoice and reopens the bill.",
        );
      expect(text(inDialog(el, "[data-pay-own-bill]"))).toBe(warning);
    },
  );

  it("on a bill reopened from a printed receipt and switched to a full invoice, shows that full invoice with Change and Receipt instead, as the box issues it", async () => {
    const switched = billOf({
      workingOrderId: "wo-4",
      invoiceType: "F1",
      recipient: customer,
      reopenedFrom: "wo-1",
      itemsStartAsFullInvoice: true,
    });
    const { el, api } = await payForTarta([switched], {
      getBillBalance: vi.fn().mockResolvedValue(balanceOf({ status: "open" })),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice).toBeTruthy());
    expect(lineText(el)).toMatch(/^Full invoice · Example Trading SL/);
    expect(inDialog(el, "[data-pay-items-receipt]")).toBeNull();
    payInvoiceLine(el)!.shadowRoot!.querySelector<HTMLElement>("[data-receipt-instead]")!.click();
    await flush(el);
    await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice).toBeNull());
    await payCash(el);
    expect(vi.mocked(api.payForItems).mock.calls[0]![1]).toMatchObject({
      invoice: { invoiceType: "F2" },
    });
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
