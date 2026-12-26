import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ungroupedItemsBill } from "../test/bill-pay-fixtures.js";
import { page, userEvent } from "vitest/browser";
import {
  dialog,
  balanceOf,
  billOf,
  choosePayMethod,
  choosePayWay,
  equipmentItem,
  equipmentWith,
  flush,
  inDialog,
  openTable,
  skipGuestBill,
  press,
  payDishRow,
  pressPayDish,
  resetBillPayDrafts,
  reviewItems,
  stubApi,
  takeBillPaymentFromDialog,
  takenOf,
  tableOrder,
  tarta,
  text,
  orderTakingTill,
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
import { cleanupWidgets, mountWidget, segmentedButton } from "./widgets/test-helpers.js";
import { fill as fillIn, setLocale, t } from "./i18n/t.js";
import "./till-app.js";
import type { TillApp } from "./till-app.js";
import type { TillApi } from "./api/client.js";
import type { PartyBill } from "./api/floor-api.js";
import type { ItemPaymentResult } from "./api/item-payment-types.js";
import type { CapabilityFlag } from "./layout.js";
import { usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();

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

/** wo-4 once Pay for items credited it, and wo-5, the bill it was reopened as. */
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

/** A reader card's answer on the items' bill wo-9, the table's bill left as `source`. */
function readerAnswer(outcome: "timeout" | "declined", source: string): ItemPaymentResult {
  return {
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
    sourceBalance: balanceOf({ workingOrderId: source }),
  };
}

/** A till with one reader, whose Pay for items answers `answer()`. */
function readerCard(answer: () => ItemPaymentResult) {
  const reader = { id: "5b1c3a52-0000-4000-8000-000000000001", name: "Barra" };
  return {
    getTill: vi.fn().mockResolvedValue({
      ...till,
      tipsEnabled: false,
      fullInvoices: true,
      cardProvider: "stripe_terminal",
      capabilities: ["print-receipt", "integrated-card-payment", "take-orders"] as CapabilityFlag[],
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
    payForItems: vi.fn(async () => answer()),
  };
}

async function receiptInsteadByCard(el: TillApp) {
  await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice).toBeTruthy());
  payInvoiceLine(el)!.shadowRoot!.querySelector<HTMLElement>("[data-receipt-instead]")!.click();
  await flush(el);
  await choosePayMethod(el, "card");
  await takeBillPaymentFromDialog(el);
  await flush(el, 6);
}

/** Options for Change, read only once `release` is called. */
function heldOptions(options: Record<string, unknown> = { printers: [] }) {
  let release!: () => void;
  const read = new Promise<Record<string, unknown>>((resolve) => {
    release = () => resolve(options);
  });
  return { getInvoiceDeliveryOptions: vi.fn(() => read), release: () => release() };
}

async function pickTarta(
  bills: PartyBill[] | (() => PartyBill[]) = [printedFullInvoice],
  overrides: Record<string, unknown> = {},
) {
  const api: TillApi = stubApi({
    getTill: vi.fn().mockResolvedValue({ ...orderTakingTill, fullInvoices: true }),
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
  await skipGuestBill(el);
  await choosePayWay(el, "items");
  await pressPayDish(el, 4);
  return { el, api };
}

async function payForTarta(...args: Parameters<typeof pickTarta>) {
  const opened = await pickTarta(...args);
  await reviewItems(opened.el);
  return opened;
}

const lineText = (el: TillApp) =>
  payInvoiceLine(el)!
    .shadowRoot!.querySelector<HTMLElement>("[data-pay-invoice-text]")!
    .innerText.replace(/\s+/g, " ")
    .trim();

async function payCash(el: TillApp) {
  await type(el, "tendered", "50");
  await press(el, "[data-pay-continue]");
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

  const paymentsOnlyTill = () =>
    vi.fn().mockResolvedValue({
      ...till,
      fullInvoices: true,
      receiptLanguages: ["es-ES", "ca-ES"],
    });
  const printedForPayment = [{ ...printedFullInvoice, receiptAvailable: true }];

  it("pays chosen dishes on the printed full invoice without offering invoice edits or separately reopening it", async () => {
    const splitAfterPrint = vi.fn();
    const { el, api } = await payForTarta(printedForPayment, {
      getTill: paymentsOnlyTill(),
      splitAfterPrint,
    });
    expect(text(inDialog(el, "[data-pay-own-bill]"))).toBe(
      "This corrects the invoice to Example Trading SL and reopens the bill.",
    );
    const invoice = payInvoiceLine(el);
    expect(invoice).not.toBeNull();
    expect(lineText(el)).toContain("Full invoice · Example Trading SL");
    const warning = inDialog(el, "[data-pay-own-bill]")!;
    const warningText = document.createRange();
    warningText.selectNodeContents(warning);
    const invoiceText = invoice!.shadowRoot!.querySelector("[data-pay-invoice-text]")!;
    const review = inDialog(el, "[data-items-review]")!;
    expect(
      Math.abs(warningText.getBoundingClientRect().left - invoiceText.getBoundingClientRect().left),
    ).toBeLessThanOrEqual(1);
    expect(
      warning.getBoundingClientRect().top - review.getBoundingClientRect().bottom,
    ).toBeGreaterThanOrEqual(8);
    expect(
      invoice!.shadowRoot!.querySelector("[data-change-invoice], [data-receipt-instead]"),
    ).toBeNull();
    await payCash(el);
    expect(api.payForItems).toHaveBeenCalledOnce();
    const [previewBill, preview] = vi.mocked(api.previewItemPayment).mock.calls.at(-1)!;
    const [paidBill, payment] = vi.mocked(api.payForItems).mock.calls[0]!;
    expect([previewBill, paidBill]).toEqual(["wo-4", "wo-4"]);
    expect(preview).not.toHaveProperty("invoice");
    expect(payment).not.toHaveProperty("invoice");
    expect(splitAfterPrint).not.toHaveBeenCalled();
  });

  it("shows the Items quote refusal before a payments-only till can collect money", async () => {
    const { el, api } = await pickTarta(printedForPayment, {
      getTill: paymentsOnlyTill(),
      previewItemPayment: vi.fn().mockRejectedValue({
        code: "bill.unserved_dishes",
        status: 409,
        dishes: [{ lineId: "l-4", dishName: "Tarta", quantity: "1", released: true }],
      }),
    });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error)
      .toBe("This bill cannot be reopened because this dish is not marked served: Tarta.");
    expect(inDialog(el, "[data-items-continue]")?.disabled).toBe(true);
    expect(api.payForItems).not.toHaveBeenCalled();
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
    await press(el, "[data-pay-confirm]");
    expect(vi.mocked(api.previewItemPayment).mock.calls.at(-1)![1]).not.toHaveProperty("invoice");
    expect(vi.mocked(api.payForItems).mock.calls[1]![1]).not.toHaveProperty("invoice");
  });

  /** Receipt instead, then a reader card on the printed full invoice wo-4 answered `outcome`, which
   * moves the window to wo-5, the bill wo-4 was reopened as. */
  async function readerCardOnPrinted(outcome: "timeout" | "declined") {
    let paid = false;
    // The draft fixture serves wo-5, so it stands for the reopened bill.
    const answer = readerAnswer(outcome, "wo-5");
    const opened = await payForTarta(
      () => (paid ? [credited, reopenedBill] : [printedFullInvoice]),
      readerCard(() => {
        paid = true;
        return answer;
      }),
    );
    const { el, api } = opened;
    await receiptInsteadByCard(el);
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
      if (outcome === "timeout") await choosePayWay(el, "items");
      await pressPayDish(el, 3);
      await takeBillPaymentFromDialog(el);
      await flush(el, 6);
      expect(vi.mocked(api.previewItemPayment).mock.calls.at(-1)![0]).toBe("wo-5");
      expect(vi.mocked(api.previewItemPayment).mock.calls.at(-1)![1]).not.toHaveProperty("invoice");
      expect(vi.mocked(api.payForItems).mock.calls[1]![1]).not.toHaveProperty("invoice");
    },
  );

  it.each([
    [
      "en",
      (): string =>
        "The invoice to Example Trading SL is cancelled and the bill reopened. The dishes are on Bill 2.",
    ],
    [
      "es",
      (): string =>
        fillIn(t("table.bill_credited_full"), {
          customer: "Example Trading SL",
          shown: "Cuenta 2",
        }),
    ],
  ] as const)(
    "says in %s that the printed full invoice was cancelled with a corrective invoice",
    async (locale, expected) => {
      const { el } = await readerCardOnPrinted("declined");
      setLocale(locale);
      await flush(el);
      const words = expected();
      const order = tableOrder(el);
      await order.updateComplete;
      expect(text(order.shadowRoot!.querySelector("[data-bill-gone]"))).toBe(words);
      expect(text(inDialog(el, "[data-pay-credited]"))).toBe(words);
    },
  );

  it("a declined reader card on a bill already reopened leaves no choice for the next guest", async () => {
    const reopenedHere = billOf({
      workingOrderId: "wo-4",
      invoiceType: "F1",
      recipient: customer,
      reopenedFrom: "wo-1",
      itemsStartAsFullInvoice: true,
    });
    const { el, api } = await payForTarta([reopenedHere], {
      getBillBalance: vi.fn().mockResolvedValue(balanceOf({ status: "open" })),
      ...readerCard(() => readerAnswer("declined", "wo-4")),
    });
    await receiptInsteadByCard(el);
    expect(vi.mocked(api.payForItems).mock.calls[0]![1]).toMatchObject({
      invoice: { invoiceType: "F2" },
    });
    expect(tableOrder(el).orderId).toBe("wo-4");
    const back = () =>
      inDialog(el, "[data-quiet-pay] wt-top-bar")?.shadowRoot?.querySelector<HTMLElement>(
        '[part="back"] wt-button',
      );
    await expect.poll(back).toBeTruthy();
    back()!.click();
    await expect.poll(() => payDishRow(dialog(el)!, 3)).toBeTruthy();
    await pressPayDish(el, 3);
    await takeBillPaymentFromDialog(el);
    await flush(el, 6);
    expect(vi.mocked(api.previewItemPayment).mock.calls.at(-1)![0]).toBe("wo-4");
    expect(vi.mocked(api.previewItemPayment).mock.calls.at(-1)![1]).not.toHaveProperty("invoice");
    expect(vi.mocked(api.payForItems).mock.calls[1]![1]).not.toHaveProperty("invoice");
  });

  const pressChange = async (el: TillApp) => {
    await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice).toBeTruthy());
    payInvoiceLine(el)!.shadowRoot!.querySelector<HTMLElement>("[data-change-invoice]")!.click();
    await flush(el);
  };

  it("Change's options, read after a payment moved Pay to the reopened bill, open nothing", async () => {
    let paidNow = false;
    const held = heldOptions();
    const { el, api } = await payForTarta(
      () => (paidNow ? [credited, reopenedBill] : [printedFullInvoice]),
      {
        getInvoiceDeliveryOptions: held.getInvoiceDeliveryOptions,
        payForItems: vi.fn(async () => {
          paidNow = true;
          return { ...paid, sourceBalance: balanceOf({ workingOrderId: "wo-5" }) };
        }),
      },
    );
    await pressChange(el);
    expect(vi.mocked(api.getInvoiceDeliveryOptions).mock.calls.at(-1)![0]).toBe("wo-4");
    await payCash(el);
    await flush(el, 6);
    expect(tableOrder(el).orderId).toBe("wo-5");
    held.release();
    await flush(el, 6);
    expect(invoiceScreen(el)).toBeNull();
  });

  it("Change's options, read after a payment on the same bill, open nothing", async () => {
    const held = heldOptions();
    const { el, api } = await payForTarta([printedFullInvoice], {
      getInvoiceDeliveryOptions: held.getInvoiceDeliveryOptions,
    });
    await pressChange(el);
    await payCash(el);
    await flush(el, 6);
    expect(api.payForItems).toHaveBeenCalledOnce();
    expect(tableOrder(el).orderId).toBe("wo-4");
    held.release();
    await flush(el, 6);
    expect(invoiceScreen(el)).toBeNull();
  });

  it("Change's options, read after Receipt instead, open nothing and leave the receipt", async () => {
    const held = heldOptions();
    const { el, api } = await payForTarta([printedFullInvoice], {
      getInvoiceDeliveryOptions: held.getInvoiceDeliveryOptions,
    });
    await pressChange(el);
    payInvoiceLine(el)!.shadowRoot!.querySelector<HTMLElement>("[data-receipt-instead]")!.click();
    await flush(el);
    await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice).toBeNull());
    held.release();
    await flush(el, 6);
    expect(invoiceScreen(el)).toBeNull();
    await payCash(el);
    expect(vi.mocked(api.payForItems).mock.calls[0]![1]).toMatchObject({
      invoice: { invoiceType: "F2" },
    });
  });

  it("changes the inherited email for the selected dishes alone in Pay", async ({
    onTestFinished,
  }) => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(844, 390);
    const { el, api } = await payForTarta(
      [
        billOf({
          ...printedFullInvoice,
          invoiceDelivery: { medium: "email", recipient: "accounts@example.com" },
        }),
      ],
      {
        previewItemPayment: vi.fn().mockResolvedValue({
          total: "12.00",
          applied: "12.00",
          tip: "0.00",
          change: "38.00",
          bill: { ...ungroupedItemsBill, lines: [tarta] },
        }),
        getInvoiceDeliveryOptions: vi
          .fn()
          .mockResolvedValue({ printers: [], emailAvailable: true }),
      },
    );
    const email = () =>
      dialog(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
        "wt-input[name=email]",
      );
    await expect.poll(() => email()?.value, { timeout: 1500 }).toBe("accounts@example.com");
    await flush(el);
    const warning = inDialog(el, "[data-pay-own-bill]");
    expect(text(warning)).toBe(
      "This corrects the invoice to Example Trading SL and reopens the bill.",
    );
    expect(warning!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      inDialog(el, "[data-items-review]")!.getBoundingClientRect().bottom,
    );
    await page.viewport(390, 844);
    await flush(el);
    const review = inDialog(el, "[data-items-review]")!;
    const dish = review
      .querySelector("till-set-menu-bill-view")!
      .shadowRoot!.querySelector("[data-bill-dish] .name")!;
    expect(dish.getBoundingClientRect().left).toBe(
      review.querySelector("legend")!.getBoundingClientRect().left,
    );
    await userEvent.fill(email()!.shadowRoot!.querySelector("input")!, "guest@example.org");
    await payCash(el);
    expect(vi.mocked(api.payForItems).mock.calls[0]![1]).toMatchObject({
      invoice: {
        invoiceType: "F1",
        recipient: customer,
        delivery: { medium: "email", recipient: "guest@example.org" },
      },
    });
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
  });

  it("Change to another customer does not send their invoice to the printed invoice's email", async () => {
    const emailed = billOf({
      ...printedFullInvoice,
      invoiceDelivery: { medium: "email", recipient: "accounts@example.com" },
    });
    const { el, api } = await payForTarta([emailed], {
      getInvoiceDeliveryOptions: vi
        .fn()
        .mockResolvedValue({ printers: [], emailAvailable: true, emailNeedsReceiptContact: false }),
    });
    const root = dialog(el)!.shadowRoot!;
    const email = () =>
      root.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=email]");
    await expect.poll(() => email()?.value).toBe("accounts@example.com");
    const form = await openChange(el);
    expect(form.shadowRoot!.querySelector("wt-invoice-recipient-fields")!.offerSend).toBe(false);
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    expect(email()?.value ?? "").toBe("");
    await userEvent.click(segmentedButton(root, 'wt-segmented-control[name="delivery"]', "email")!);
    await userEvent.fill(email()!.shadowRoot!.querySelector("input")!, "guest@example.org");
    await payCash(el);
    expect(vi.mocked(api.payForItems).mock.calls[0]![1]).toMatchObject({
      invoice: {
        invoiceType: "F1",
        recipient: expect.objectContaining({ taxId: "12345678Z" }),
        delivery: { medium: "email", recipient: "guest@example.org" },
      },
    });
  });

  it.each(["en", "es"] as const)(
    "the Items review and Cash say in %s that a corrective invoice cancels the printed full invoice",
    async (locale) => {
      const { el } = await payForTarta();
      await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice).toBeTruthy());
      setLocale(locale);
      await flush(el);
      const warning = fillIn(t("bill_pay.items_own_bill_printed_full"), {
        customer: "Example Trading SL",
      });
      expect(warning).not.toBe(t("bill_pay.items_own_bill_printed"));
      if (locale === "en")
        expect(warning).toBe(
          "This corrects the invoice to Example Trading SL and reopens the bill.",
        );
      expect(text(inDialog(el, "[data-pay-own-bill]"))).toBe(warning);
      await choosePayMethod(el, "cash");
      await type(el, "tendered", "50");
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
