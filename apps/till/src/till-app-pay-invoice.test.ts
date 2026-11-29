import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  BAR_PRINTER,
  balanceOf,
  billOf,
  cash,
  dialog,
  discardUnsavedLeave,
  emit,
  equipmentItem,
  flush,
  inDialog,
  invoiceOf,
  openDialog,
  openTable,
  press,
  readyBillCharge,
  resetBillPayDrafts,
  roleOf,
  shell,
  showBillFooter,
  stubApi,
  takeBillPaymentFromDialog,
  tableOrder,
  takenOf,
  text,
  type,
  paymentOf,
  till,
} from "../test/bill-pay-app.js";
import {
  OFFICE,
  SPANISH_CUSTOMER,
  fill,
  openCounterPay,
  openPayInvoice,
  openTablePay,
  payInvoiceLine,
  payReceiptInstead,
  retrievedCounterOrder,
  useFullInvoice,
} from "../test/invoice-choice-requests-app.js";
import { invoiceBack, invoiceScreen } from "../test/invoice-screen.js";
import { billOptions, billRow, listPage } from "../test/find-bill-fixtures.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { refusalText } from "./widgets/pay-refusal.js";
import { TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import { setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillApp } from "./till-app.js";
import type { PartyBill } from "./api/floor-api.js";
import "./till-app.js";

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

const officeItem = equipmentItem(OFFICE.id, OFFICE.name, { kind: "a4" });
const equipment = {
  getDeviceEquipment: vi.fn().mockResolvedValue({
    roles: [
      roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
      roleOf("invoice", officeItem, [officeItem]),
    ],
  }),
};
const options = {
  getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
    invoicePrinter: OFFICE,
    emailAvailable: false,
    emailNeedsReceiptContact: false,
  }),
};
const recipient = {
  taxId: "12345678Z",
  legalName: "Example Guest",
  address: "1 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};
const fullBill = (over: Partial<PartyBill> = {}) =>
  billOf({
    revision: 8,
    invoiceType: "F1",
    recipient,
    invoiceDelivery: { medium: "a4", pagePrinterId: OFFICE.id },
    ...over,
  } as Partial<PartyBill>);

/** The party's bills read `before` until the bill's choice is saved, and `after` from then on. */
function billsUntilSaved(before: PartyBill, after: PartyBill) {
  let saved = false;
  return {
    getPartyBills: vi.fn(async () => [saved ? after : before]),
    setOrderInvoiceChoice: vi.fn(async () => {
      saved = true;
      return { revision: after.revision };
    }),
  };
}

/** The line's two parts, "Full invoice · <name>" and how it is sent, joined by " / ". */
function lineText(el: TillApp): string {
  const root = payInvoiceLine(el)?.shadowRoot;
  const delivery = text(root?.querySelector("[data-pay-invoice-delivery]"));
  const whole = text(root?.querySelector("[data-pay-invoice-text]"));
  return delivery === "" ? whole : `${whole.slice(0, -delivery.length).trim()} / ${delivery}`;
}

/** The invoice a payment's request names as the one Pay showed. */
const shownIn = (call: readonly unknown[]) => (call[1] as { shownInvoice?: unknown }).shownInvoice;

function focusedOn(host: Element): boolean {
  for (let at = document.activeElement; at !== null; at = at.shadowRoot?.activeElement ?? null)
    if (at === host) return true;
  return false;
}

function counterPayApi() {
  return {
    ...equipment,
    ...options,
    previewBillPayment: vi.fn().mockResolvedValue(cash("30.00", "0.00")),
    takeBillPayment: vi.fn(async () =>
      takenOf(
        { applied: "30.00", tendered: "30.00", change: "0.00" },
        { workingOrderId: "wo-1", status: "settled", total: "30.00", received: "30.00" },
      ),
    ),
  };
}

describe("Pay's Full invoice instead on the Counter", () => {
  it("saves the full invoice before the payment, and shows its line", async () => {
    const { el, api } = await retrievedCounterOrder(null, counterPayApi());
    await openCounterPay(el);
    await vi.waitFor(() => expect(payInvoiceLine(el)?.hidden).toBe(false));
    expect(payInvoiceLine(el)!.invoice).toBeNull();

    const screen = await openPayInvoice(el);
    expect(screen.backLabel).toBe(t("bill_pay.title"));
    await fill(screen, { ...SPANISH_CUSTOMER, delivery: "a4" });
    const quotes = vi.mocked(api.previewBillPayment).mock.calls.length;
    await useFullInvoice(el, screen);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());

    expect(api.setOrderInvoiceChoice).toHaveBeenCalledOnce();
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls[0]![1]).toMatchObject({
      invoiceType: "F1",
    });
    await vi.waitFor(() =>
      expect(lineText(el)).toBe("Full invoice · Example Guest / Printed on Office"),
    );
    await vi.waitFor(() =>
      expect(vi.mocked(api.previewBillPayment).mock.calls.length).toBeGreaterThan(quotes),
    );

    await type(el, "tendered", "30");
    await press(el, "[data-pay-continue]");
    await press(el, "[data-pay-confirm]");
    await vi.waitFor(() => expect(api.takeBillPayment).toHaveBeenCalledOnce());
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(api.takeBillPayment).mock.invocationCallOrder[0]!,
    );
    expect(api.setOrderInvoiceChoice).toHaveBeenCalledOnce();
    expect(shownIn(vi.mocked(api.takeBillPayment).mock.calls[0]!)).toEqual({ taxId: "12345678Z" });
  });

  it("keeps a refused save on the screen and Pay on a receipt", async () => {
    const { el, api } = await retrievedCounterOrder(null, {
      ...counterPayApi(),
      setOrderInvoiceChoice: vi.fn().mockRejectedValue({ code: "invoice.choice_locked" }),
    });
    await openCounterPay(el);
    const screen = await openPayInvoice(el);
    await fill(screen, SPANISH_CUSTOMER);
    await useFullInvoice(el, screen);

    expect(api.setOrderInvoiceChoice).toHaveBeenCalledOnce();
    expect(invoiceScreen(el)).not.toBeNull();
    expect(screen.refusal).toBe(codeMessage("invoice.choice_locked"));
    expect(payInvoiceLine(el)!.invoice).toBeNull();
  });

  it("Receipt instead, then Cash, pays with a receipt", async () => {
    const { el, api } = await retrievedCounterOrder(null, counterPayApi());
    await openCounterPay(el);
    const screen = await openPayInvoice(el);
    await fill(screen, SPANISH_CUSTOMER);
    await useFullInvoice(el, screen);
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    vi.mocked(api.setOrderInvoiceChoice).mockResolvedValue({ revision: 2 });

    await payReceiptInstead(el);
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).toBeNull());
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.lastCall![1]).toMatchObject({
      invoiceType: "F2",
      recipient: null,
    });

    await type(el, "tendered", "30");
    await press(el, "[data-pay-continue]");
    await press(el, "[data-pay-confirm]");
    await vi.waitFor(() => expect(api.takeBillPayment).toHaveBeenCalledOnce());
    expect(api.setOrderInvoiceChoice).toHaveBeenCalledTimes(2);
  });
});

describe("Pay's Full invoice instead at a table", () => {
  it("saves through the bill's choice, then Charge pays the full invoice at a fresh amount", async () => {
    const bills = billsUntilSaved(billOf(), fullBill());
    const takeBillPayment = vi.fn(async () =>
      takenOf({ applied: "120.00" }, { status: "settled", received: "120.00" }),
    );
    const { el, api } = await openTablePay({
      ...equipment,
      ...options,
      getTill: vi.fn().mockResolvedValue({
        ...till,
        cardProvider: "simulator",
        tipsEnabled: false,
        capabilities: ["print-receipt", "take-cash", "integrated-card-payment"],
        fullInvoices: true,
      }),
      ...bills,
      previewBillPayment: vi.fn().mockResolvedValue({
        kind: "allocated",
        applied: "120.00",
        tip: "0.00",
        charged: "120.00",
        change: null,
      }),
      takeBillPayment,
    });
    await vi.waitFor(() => expect(dialog(el)!.asksGuests).toBe(true));
    const screen = await openPayInvoice(el);
    expect(screen.backLabel).toBe(t("bill_pay.title"));
    await fill(screen, { ...SPANISH_CUSTOMER, delivery: "a4" });
    const quotes = vi.mocked(api.previewBillPayment).mock.calls.length;
    await useFullInvoice(el, screen);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());

    expect(api.setOrderInvoiceChoice).toHaveBeenCalledOnce();
    await vi.waitFor(() =>
      expect(lineText(el)).toBe("Full invoice · Example Guest / Printed on Office"),
    );
    await vi.waitFor(() =>
      expect(vi.mocked(api.previewBillPayment).mock.calls.length).toBeGreaterThan(quotes),
    );
    expect(dialog(el)!.asksGuests).toBe(false);

    await takeBillPaymentFromDialog(el);
    await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledOnce());
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.invocationCallOrder[0]).toBeLessThan(
      takeBillPayment.mock.invocationCallOrder[0]!,
    );
    expect(shownIn(takeBillPayment.mock.calls[0]!)).toEqual({ taxId: recipient.taxId });
  });

  it("names a printed bill's full invoice when it is paid, though Pay draws no invoice line", async () => {
    const takeBillPayment = vi.fn(async () =>
      takenOf({ applied: "120.00", tendered: "120.00", change: "0.00" }, { status: "settled" }),
    );
    const { el } = await openTablePay({
      ...options,
      previewBillPayment: vi.fn().mockResolvedValue(cash("120.00", "0.00")),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([fullBill({ status: "placed", invoiceNumber: "F-7", receiptAvailable: true })]),
      takeBillPayment,
    });
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    expect(payInvoiceLine(el)).toBeNull();
    await type(el, "tendered", "120");
    await press(el, "[data-pay-continue]");
    await press(el, "[data-pay-confirm]");
    await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledOnce());
    expect(shownIn(takeBillPayment.mock.calls[0]!)).toEqual({ taxId: recipient.taxId });
  });

  it("reads a printer the equipment does not list as A4", async () => {
    const { el } = await openTablePay({
      ...options,
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          fullBill({ invoiceDelivery: { medium: "a4", pagePrinterId: "pp-gone" } }),
        ]),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    expect(lineText(el)).toBe("Full invoice · Example Guest / Printed on A4");
  });

  it("names the receipt printer for receipt paper", async () => {
    const { el } = await openTablePay({
      ...equipment,
      ...options,
      getPartyBills: vi
        .fn()
        .mockResolvedValue([fullBill({ invoiceDelivery: { medium: "receipt" } })]),
    });
    await vi.waitFor(() =>
      expect(lineText(el)).toBe(`Full invoice · Example Guest / Printed on ${BAR_PRINTER.name}`),
    );
  });

  it("Receipt instead, then Cash, pays with a receipt", async () => {
    const takeBillPayment = vi.fn(async () =>
      takenOf({ applied: "40.00" }, { received: "40.00", outstanding: "80.00" }),
    );
    const { el, api } = await openTablePay({
      ...options,
      ...billsUntilSaved(fullBill(), billOf({ revision: 9 })),
      takeBillPayment,
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());

    await payReceiptInstead(el);
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).toBeNull());
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls[0]![1]).toMatchObject({
      revision: 8,
      invoiceType: "F2",
      recipient: null,
    });
    await vi.waitFor(() => expect(dialog(el)!.asksGuests).toBe(true));

    await type(el, "tendered", "50");
    await press(el, "[data-pay-continue]");
    await press(el, "[data-pay-confirm]");
    await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledOnce());
  });

  it("Receipt instead on Pay leaves a document still offering its own Receipt instead alone", async () => {
    const switchA4ToReceipt = vi.fn().mockResolvedValue({});
    const transactionReceiptInstead = vi.fn().mockResolvedValue({});
    const { el, api } = await openTablePay({
      ...options,
      ...billsUntilSaved(fullBill(), billOf({ revision: 9 })),
      switchA4ToReceipt,
      transactionReceiptInstead,
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    // An earlier sale's document, its A4 invoice still able to become a receipt.
    Object.assign(el as unknown as Record<string, unknown>, {
      result: { ...invoiceOf("30.00"), invoiceType: "F1" },
      ticketWorkingOrderId: "wo-earlier",
      invoiceDeliveries: {
        current: null,
        originalCompleted: false,
        originalPrinterId: null,
        actions: { retryOriginal: null, print: null, receiptInstead: { deliveryId: "d1" } },
      },
    });

    await payReceiptInstead(el);
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).toBeNull());
    expect(api.setOrderInvoiceChoice).toHaveBeenCalledOnce();
    expect(switchA4ToReceipt).not.toHaveBeenCalled();
    expect(transactionReceiptInstead).not.toHaveBeenCalled();
  });

  it("shows invoice.choice_locked on Pay when Receipt instead is refused", async () => {
    const { el } = await openTablePay({
      ...options,
      getPartyBills: vi.fn().mockResolvedValue([fullBill()]),
      setOrderInvoiceChoice: vi.fn().mockRejectedValue({ code: "invoice.choice_locked" }),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    await payReceiptInstead(el);
    await vi.waitFor(() => expect(dialog(el)!.refusal).toEqual({ code: "invoice.choice_locked" }));
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error)
      .toBe(codeMessage("invoice.choice_locked"));
    expect(payInvoiceLine(el)!.invoice).not.toBeNull();
  });

  it("hides Receipt instead over the simplified-invoice limit", async () => {
    const { el } = await openTablePay({
      ...options,
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, fullInvoices: true, simplifiedInvoiceLimit: "3000.00" }),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([fullBill({ total: "3000.01", outstanding: "3000.01" })]),
      getBillBalance: vi
        .fn()
        .mockResolvedValue(balanceOf({ total: "3000.01", outstanding: "3000.01" })),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    expect(payInvoiceLine(el)!.invoice).toMatchObject({ receiptAllowed: false });
  });

  it("hides the invoice screen's Receipt instead when Change opens it from Pay over the limit", async () => {
    const { el } = await openTablePay({
      ...options,
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, fullInvoices: true, simplifiedInvoiceLimit: "3000.00" }),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([fullBill({ total: "3000.01", outstanding: "3000.01" })]),
      getBillBalance: vi
        .fn()
        .mockResolvedValue(balanceOf({ total: "3000.01", outstanding: "3000.01" })),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    const screen = await openPayInvoice(el);
    expect(screen.shadowRoot!.querySelector("[data-invoice-simplified]")).toBeNull();
  });

  it("offers the invoice screen's Receipt instead when Change opens it from Pay under the limit", async () => {
    const { el } = await openTablePay({
      ...options,
      getPartyBills: vi.fn().mockResolvedValue([fullBill()]),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    const screen = await openPayInvoice(el);
    expect(screen.shadowRoot!.querySelector("[data-invoice-simplified]")).not.toBeNull();
  });

  it("hides Receipt instead once the bill holds a payment", async () => {
    const { el } = await openTablePay({
      ...options,
      getPartyBills: vi.fn().mockResolvedValue([fullBill({ hasPayments: true })]),
      getBillBalance: vi
        .fn()
        .mockResolvedValue(
          balanceOf({ received: "50.00", outstanding: "70.00", payments: [paymentOf()] }),
        ),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    expect(payInvoiceLine(el)!.invoice).toMatchObject({ receiptAllowed: false });
  });

  it("offers Receipt instead at or under the limit with no payment", async () => {
    const { el } = await openTablePay({
      ...options,
      getPartyBills: vi.fn().mockResolvedValue([fullBill()]),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    expect(payInvoiceLine(el)!.invoice).toMatchObject({ receiptAllowed: true });
  });

  it("gives focus back to the link after Back, and to Change after Use full invoice", async () => {
    const { el } = await openTablePay({ ...options, ...billsUntilSaved(billOf(), fullBill()) });
    let screen = await openPayInvoice(el);
    await userEvent.click(invoiceBack(screen));
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    const link = () =>
      payInvoiceLine(el)!.shadowRoot!.querySelector("[data-full-invoice-instead]")!;
    await vi.waitFor(() => expect(focusedOn(link())).toBe(true));

    screen = await openPayInvoice(el);
    await fill(screen, SPANISH_CUSTOMER);
    await useFullInvoice(el, screen);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    const change = () => payInvoiceLine(el)!.shadowRoot!.querySelector("[data-change-invoice]");
    await vi.waitFor(() => expect(change()).not.toBeNull());
    await vi.waitFor(() => expect(focusedOn(change()!)).toBe(true));
  });

  it("keeps the amount to pay on screen in landscape when focus comes back to Change", async () => {
    await page.viewport(844, 390);
    try {
      const { el } = await openTablePay({ ...options, ...billsUntilSaved(billOf(), fullBill()) });
      const screen = await openPayInvoice(el);
      await fill(screen, SPANISH_CUSTOMER);
      await useFullInvoice(el, screen);
      await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
      const change = () => payInvoiceLine(el)!.shadowRoot!.querySelector("[data-change-invoice]");
      await vi.waitFor(() => expect(focusedOn(change()!)).toBe(true));
      await new Promise(requestAnimationFrame);

      const amount = inDialog(el, "[data-quiet-pay-amount]")!.getBoundingClientRect();
      const bar = inDialog(el, "wt-top-bar")!.getBoundingClientRect();
      expect(amount.top).toBeGreaterThanOrEqual(bar.bottom);
      expect(amount.bottom).toBeLessThanOrEqual(window.innerHeight);
      const shown = change()!.getBoundingClientRect();
      expect(shown.top).toBeGreaterThanOrEqual(0);
      expect(shown.bottom).toBeLessThanOrEqual(window.innerHeight);
    } finally {
      await page.viewport(414, 896);
    }
  });

  it("draws no choice with full invoices off", async () => {
    const { el } = await openTablePay({
      getTill: vi.fn().mockResolvedValue({ ...till, fullInvoices: false }),
    });
    await flush(el);
    expect(dialog(el)).not.toBeNull();
    expect(payInvoiceLine(el)).toBeNull();
  });

  it("hides the choice while Pay is busy", async () => {
    const { el } = await openTablePay({
      ...options,
      getPartyBills: vi.fn().mockResolvedValue([fullBill()]),
      setOrderInvoiceChoice: vi.fn(() => new Promise(() => {})),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    expect(payInvoiceLine(el)!.hidden).toBe(false);
    await payReceiptInstead(el);
    expect(dialog(el)!.busy).toBe(true);
    expect(payInvoiceLine(el)!.hidden).toBe(true);
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const charge = (el: TillApp) => inDialog(el, "[data-quiet-pay-card]")!;
const reread = (el: TillApp) => inDialog(el, "[data-pay-invoice-reread]");
const payMessage = (el: TillApp) => inDialog(el, "wt-form-actions")?.error;
const lostReply = () => new TypeError("Failed to fetch");

function cardTill() {
  return {
    getTill: vi.fn().mockResolvedValue({
      ...till,
      cardProvider: "simulator",
      tipsEnabled: false,
      capabilities: ["print-receipt", "take-cash", "integrated-card-payment"],
      fullInvoices: true,
    }),
    previewBillPayment: vi.fn().mockResolvedValue({
      kind: "allocated",
      applied: "120.00",
      tip: "0.00",
      charged: "120.00",
      change: null,
    }),
    takeBillPayment: vi.fn(async () =>
      takenOf({ applied: "120.00" }, { status: "settled", received: "120.00" }),
    ),
  };
}

/** The party's bills read `before` until the choice is saved; each read after that gives the
 * next of `after`, failing for an Error, and the last one once the list runs out. */
function billsAfterSave(
  before: PartyBill,
  after: Array<PartyBill[] | Error | Promise<PartyBill[]>>,
) {
  let saved = false;
  return {
    getPartyBills: vi.fn(async () => {
      if (!saved) return [before];
      const next = after.length > 1 ? after.shift()! : after[0]!;
      if (next instanceof Error) throw next;
      return next;
    }),
    setOrderInvoiceChoice: vi.fn(async () => {
      saved = true;
      return { revision: 9 };
    }),
  };
}

describe("Pay after an invoice write takes no payment until it shows what the box holds", () => {
  it("keeps Charge off until the table's bills are read again after Use full invoice", async () => {
    const read = deferred<PartyBill[]>();
    const { el, api } = await openTablePay({
      ...equipment,
      ...options,
      ...cardTill(),
      ...billsAfterSave(billOf(), [read.promise]),
    });
    await readyBillCharge(el);
    const screen = await openPayInvoice(el);
    await fill(screen, { ...SPANISH_CUSTOMER, delivery: "a4" });
    await useFullInvoice(el, screen);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    await flush(el);

    expect(charge(el).disabled).toBe(true);
    charge(el).click();
    await flush(el);
    expect(api.takeBillPayment).not.toHaveBeenCalled();

    const quotes = vi.mocked(api.previewBillPayment).mock.calls.length;
    read.resolve([fullBill({ revision: 9 })]);
    await vi.waitFor(() =>
      expect(lineText(el)).toBe("Full invoice · Example Guest / Printed on Office"),
    );
    await userEvent.click(await readyBillCharge(el));
    await vi.waitFor(() => expect(api.takeBillPayment).toHaveBeenCalledOnce());
    expect(vi.mocked(api.previewBillPayment).mock.calls.length).toBeGreaterThan(quotes);
  });

  it("keeps Pay's payments off with Try again when the bills cannot be read after the save", async () => {
    const { el, api } = await openTablePay({
      ...equipment,
      ...options,
      ...cardTill(),
      ...billsAfterSave(billOf(), [lostReply(), [fullBill({ revision: 9 })]]),
    });
    await readyBillCharge(el);
    const screen = await openPayInvoice(el);
    await fill(screen, { ...SPANISH_CUSTOMER, delivery: "a4" });
    await useFullInvoice(el, screen);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());

    await expect.poll(() => payMessage(el)).toBe(t("bill_pay.invoice_unread"));
    expect(charge(el).disabled).toBe(true);
    expect(inDialog(el, "[data-quiet-pay-cash]")!.disabled).toBe(true);
    charge(el).click();
    await flush(el);
    expect(api.takeBillPayment).not.toHaveBeenCalled();

    reread(el)!.click();
    await vi.waitFor(() =>
      expect(lineText(el)).toBe("Full invoice · Example Guest / Printed on Office"),
    );
    await userEvent.click(await readyBillCharge(el));
    await vi.waitFor(() => expect(api.takeBillPayment).toHaveBeenCalledOnce());
    expect(reread(el)).toBeNull();
    expect(payMessage(el)).toBe("");
  });

  it("keeps the bill's name in Pay's title when the bills cannot be read after the save", async () => {
    const { el } = await openTablePay({
      ...equipment,
      ...options,
      ...cardTill(),
      ...billsAfterSave(billOf(), [lostReply(), [fullBill({ revision: 9 })]]),
    });
    await readyBillCharge(el);
    const name = dialog(el)!.billName;
    expect(name).not.toBe("");
    const screen = await openPayInvoice(el);
    await fill(screen, { ...SPANISH_CUSTOMER, delivery: "a4" });
    await useFullInvoice(el, screen);

    await expect.poll(() => payMessage(el)).toBe(t("bill_pay.invoice_unread"));
    expect(dialog(el)!.billName).toBe(name);
    expect(inDialog(el, "wt-top-bar")).toHaveProperty("subtitle", name);
  });

  it("shows a reload message when the bills cannot be read after Receipt instead", async () => {
    const { el, api } = await openTablePay({
      ...options,
      ...cardTill(),
      ...billsAfterSave(fullBill(), [lostReply(), [billOf({ revision: 9 })]]),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    await payReceiptInstead(el);

    await expect.poll(() => payMessage(el)).toBe(t("bill_pay.invoice_unread"));
    expect(dialog(el)!.busy).toBe(false);
    expect(charge(el).disabled).toBe(true);

    reread(el)!.click();
    await vi.waitFor(() => expect(reread(el)).toBeNull());
    await userEvent.click(await readyBillCharge(el));
    await vi.waitFor(() => expect(api.takeBillPayment).toHaveBeenCalledOnce());
  });

  it("reads the table's bill again when Receipt instead gets no answer", async () => {
    const { el } = await openTablePay({
      ...options,
      getPartyBills: vi
        .fn()
        .mockResolvedValueOnce([fullBill()])
        .mockResolvedValue([billOf({ revision: 9 })]),
      setOrderInvoiceChoice: vi.fn().mockRejectedValue(lostReply()),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    await payReceiptInstead(el);
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).toBeNull());
    expect(payInvoiceLine(el)!.hidden).toBe(false);
    expect(payMessage(el)).toBe(t("bill_pay.invoice_unanswered"));
  });

  it("reads the Counter order again when Use full invoice gets no answer, and shows what it holds", async () => {
    let attempted = false;
    const { el, api } = await retrievedCounterOrder(null, {
      ...counterPayApi(),
      setOrderInvoiceChoice: vi.fn(async () => {
        attempted = true;
        throw lostReply();
      }),
    });
    const retrieve = vi.mocked(api.retrieveWorkingOrder);
    const stored = retrieve.getMockImplementation()!;
    retrieve.mockImplementation(async (...args) => {
      const order = await stored(...args);
      return attempted
        ? {
            ...order,
            revision: 4,
            invoiceType: "F1",
            recipient,
            invoiceDelivery: { medium: "a4", pagePrinterId: OFFICE.id },
          }
        : order;
    });
    await openCounterPay(el);
    const screen = await openPayInvoice(el);
    await fill(screen, { ...SPANISH_CUSTOMER, delivery: "a4" });
    await useFullInvoice(el, screen);
    await userEvent.click(invoiceBack(invoiceScreen(el)!));
    await discardUnsavedLeave(el);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());

    await vi.waitFor(() =>
      expect(lineText(el)).toBe("Full invoice · Example Guest / Printed on Office"),
    );
  });

  it("opens no invoice screen when Pay closed during its delivery read", async () => {
    const read = deferred<unknown>();
    const { el } = await openTablePay({
      getInvoiceDeliveryOptions: vi.fn(() => read.promise),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)?.hidden).toBe(false));
    payInvoiceLine(el)!
      .shadowRoot!.querySelector<HTMLElement>("[data-full-invoice-instead]")!
      .click();
    await flush(el);
    inDialog(el, "[data-quiet-pay] wt-top-bar")!.dispatchEvent(
      new CustomEvent("wt-back", { bubbles: true, composed: true }),
    );
    await vi.waitFor(() => expect(dialog(el)).toBeNull());

    read.resolve({
      invoicePrinter: OFFICE,
      emailAvailable: false,
      emailNeedsReceiptContact: false,
    });
    await flush(el);
    expect(invoiceScreen(el)).toBeNull();
  });

  it("lets a Counter save from before the till was reconnected leave a newer save's guard alone", async () => {
    const first = deferred<{ revision: number }>();
    const second = deferred<{ revision: number }>();
    const { el, api } = await retrievedCounterOrder(null, {
      ...counterPayApi(),
      setOrderInvoiceChoice: vi
        .fn()
        .mockImplementationOnce(() => first.promise)
        .mockImplementationOnce(() => second.promise),
    });
    await openCounterPay(el);
    const screen = await openPayInvoice(el);
    await fill(screen, SPANISH_CUSTOMER);
    await useFullInvoice(el, screen);
    const host = el.parentElement!;
    el.remove();
    host.appendChild(el);
    await flush(el);
    await useFullInvoice(el, invoiceScreen(el)!);
    expect(api.setOrderInvoiceChoice).toHaveBeenCalledTimes(2);

    first.resolve({ revision: 4 });
    await flush(el);
    await useFullInvoice(el, invoiceScreen(el)!);
    expect(api.setOrderInvoiceChoice).toHaveBeenCalledTimes(2);
  });

  it("keeps a Counter Pay opened again held after a failed read until Try again reads the order", async () => {
    let attempted = false;
    let readFails = true;
    const { el, api } = await retrievedCounterOrder(null, {
      ...counterPayApi(),
      setOrderInvoiceChoice: vi.fn(async () => {
        attempted = true;
        throw lostReply();
      }),
    });
    const retrieve = vi.mocked(api.retrieveWorkingOrder);
    const stored = retrieve.getMockImplementation()!;
    retrieve.mockImplementation(async (...args) => {
      if (attempted && readFails) throw lostReply();
      const order = await stored(...args);
      return attempted
        ? {
            ...order,
            revision: 4,
            invoiceType: "F1",
            recipient,
            invoiceDelivery: { medium: "a4", pagePrinterId: OFFICE.id },
          }
        : order;
    });
    await openCounterPay(el);
    const screen = await openPayInvoice(el);
    await fill(screen, { ...SPANISH_CUSTOMER, delivery: "a4" });
    await useFullInvoice(el, screen);
    await userEvent.click(invoiceBack(invoiceScreen(el)!));
    await discardUnsavedLeave(el);
    await expect.poll(() => payMessage(el)).toBe(t("bill_pay.invoice_unread"));
    inDialog(el, "[data-quiet-pay] wt-top-bar")!.dispatchEvent(
      new CustomEvent("wt-back", { bubbles: true, composed: true }),
    );
    await vi.waitFor(() => expect(dialog(el)).toBeNull());

    await openCounterPay(el);
    await expect.poll(() => payMessage(el)).toBe(t("bill_pay.invoice_unread"));
    expect(inDialog(el, "[data-quiet-pay-cash]")!.disabled).toBe(true);
    expect(payInvoiceLine(el)!.hidden).toBe(true);

    readFails = false;
    reread(el)!.click();
    await vi.waitFor(() =>
      expect(lineText(el)).toBe("Full invoice · Example Guest / Printed on Office"),
    );
    await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")!.disabled).toBe(false);
  });

  it("takes a newer bill read that overtook Pay's read again after Use full invoice", async () => {
    const first = deferred<PartyBill[]>();
    const bills = billsAfterSave(billOf(), [first.promise, [fullBill({ revision: 9 })]]);
    const { el } = await openTablePay({ ...equipment, ...options, ...cardTill(), ...bills });
    await readyBillCharge(el);
    const screen = await openPayInvoice(el);
    await fill(screen, { ...SPANISH_CUSTOMER, delivery: "a4" });
    await useFullInvoice(el, screen);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    const reads = bills.getPartyBills.mock.calls.length;
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(() => expect(bills.getPartyBills.mock.calls.length).toBeGreaterThan(reads));
    await flush(el);

    first.resolve([fullBill({ revision: 9 })]);
    await vi.waitFor(() =>
      expect(lineText(el)).toBe("Full invoice · Example Guest / Printed on Office"),
    );
    await flush(el, 6);
    expect(payMessage(el)).toBe("");
    expect(reread(el)).toBeNull();
  });

  it("ends a read again still unanswered at the request limit with Try again", async () => {
    const save = deferred<{ revision: number }>();
    let saved = false;
    const { el } = await openTablePay({
      ...equipment,
      ...options,
      ...cardTill(),
      getPartyBills: vi.fn(async () => (saved ? new Promise<PartyBill[]>(() => {}) : [billOf()])),
      setOrderInvoiceChoice: vi.fn(() => {
        saved = true;
        return save.promise;
      }),
    });
    await readyBillCharge(el);
    const screen = await openPayInvoice(el);
    await fill(screen, { ...SPANISH_CUSTOMER, delivery: "a4" });
    screen.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      save.resolve({ revision: 9 });
      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1_000);
      await el.updateComplete;
      expect(dialog(el)!.invoiceReread).toBe("reading");

      await vi.advanceTimersByTimeAsync(1_000);
      await el.updateComplete;
      expect(dialog(el)!.invoiceReread).toBe("failed");
    } finally {
      vi.useRealTimers();
    }
    await flush(el);
    expect(payMessage(el)).toBe(t("bill_pay.invoice_unread"));
    expect(reread(el)).not.toBeNull();
  });

  it("reads the bills again when table Pay is opened again after a failed read", async () => {
    let readFails = true;
    const bills = billsAfterSave(billOf(), [[fullBill({ revision: 9 })]]);
    const read = bills.getPartyBills.getMockImplementation()!;
    bills.getPartyBills.mockImplementation(async () => {
      const answer = await read();
      if (readFails && answer[0]!.invoiceType === "F1") throw lostReply();
      return answer;
    });
    const { el, api } = await openTablePay({
      ...equipment,
      ...options,
      ...cardTill(),
      ...bills,
    });
    await readyBillCharge(el);
    const screen = await openPayInvoice(el);
    await fill(screen, { ...SPANISH_CUSTOMER, delivery: "a4" });
    await useFullInvoice(el, screen);
    await expect.poll(() => payMessage(el)).toBe(t("bill_pay.invoice_unread"));
    inDialog(el, "[data-quiet-pay] wt-top-bar")!.dispatchEvent(
      new CustomEvent("wt-back", { bubbles: true, composed: true }),
    );
    await vi.waitFor(() => expect(dialog(el)).toBeNull());

    const reads = bills.getPartyBills.mock.calls.length;
    await openDialog(el, "rest");
    await vi.waitFor(() => expect(bills.getPartyBills.mock.calls.length).toBeGreaterThan(reads));
    await expect.poll(() => payMessage(el)).toBe(t("bill_pay.invoice_unread"));
    expect(charge(el).disabled).toBe(true);
    inDialog(el, "[data-quiet-pay] wt-top-bar")!.dispatchEvent(
      new CustomEvent("wt-back", { bubbles: true, composed: true }),
    );
    await vi.waitFor(() => expect(dialog(el)).toBeNull());

    readFails = false;
    await openDialog(el, "rest");
    await vi.waitFor(() =>
      expect(lineText(el)).toBe("Full invoice · Example Guest / Printed on Office"),
    );
    await userEvent.click(await readyBillCharge(el));
    await vi.waitFor(() => expect(api.takeBillPayment).toHaveBeenCalledOnce());
  });
});

describe("Pay's other layouts on a bill whose invoice choice could not be read again", () => {
  const closePay = async (el: TillApp) => {
    const close = inDialog(el, "[data-pay-close]");
    if (close === null)
      inDialog(el, "[data-quiet-pay] wt-top-bar")!.dispatchEvent(
        new CustomEvent("wt-back", { bubbles: true, composed: true }),
      );
    else close.click();
    await flush(el);
    if (el.shadowRoot!.querySelector("wt-unsaved-changes")?.open) await discardUnsavedLeave(el);
    await vi.waitFor(() => expect(dialog(el)).toBeNull());
  };

  it("a Counter Pay window opened from Find bill keeps Continue off with the reload message, and reads the order", async () => {
    const row = billRow({
      workingOrderId: "wo-1",
      orderNumber: 7,
      total: "30.00",
      paid: "10.00",
      stillOwed: "20.00",
      state: "part-paid",
      orderStatus: "open",
    });
    let attempted = false;
    const reads: Array<"ok" | "fail"> = [];
    const { el, api } = await retrievedCounterOrder(null, {
      ...counterPayApi(),
      setOrderInvoiceChoice: vi.fn(async () => {
        attempted = true;
        throw lostReply();
      }),
      getBillBalance: vi.fn(async () =>
        balanceOf({
          workingOrderId: "wo-1",
          total: "30.00",
          received: "10.00",
          outstanding: "20.00",
          payments: [paymentOf({ applied: "10.00", tendered: "10.00" })],
        }),
      ),
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listInvoiceCorrections: vi.fn().mockResolvedValue([]),
      listBills: vi.fn().mockResolvedValue(listPage([row])),
      getFindBill: vi.fn().mockResolvedValue(row),
    });
    const retrieve = vi.mocked(api.retrieveWorkingOrder);
    const stored = retrieve.getMockImplementation()!;
    retrieve.mockImplementation(async (...args) => {
      if (attempted && (reads.shift() ?? "fail") === "fail") throw lostReply();
      const order = await stored(...args);
      return attempted
        ? {
            ...order,
            revision: 4,
            invoiceType: "F1",
            recipient,
            invoiceDelivery: { medium: "a4", pagePrinterId: OFFICE.id },
          }
        : order;
    });
    await openCounterPay(el);
    const screen = await openPayInvoice(el);
    await fill(screen, { ...SPANISH_CUSTOMER, delivery: "a4" });
    await useFullInvoice(el, screen);
    await userEvent.click(invoiceBack(invoiceScreen(el)!));
    await discardUnsavedLeave(el);
    await expect.poll(() => payMessage(el)).toBe(t("bill_pay.invoice_unread"));
    await closePay(el);

    const findAndOpen = async () => {
      emit(shell(el), "find-bill");
      await flush(el);
      emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
      await flush(el);
      if (el.shadowRoot!.querySelector("wt-unsaved-changes")?.open) await discardUnsavedLeave(el);
      await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    };
    const continueButton = () => inDialog(el, "[data-pay-continue]")!;
    reads.push("ok", "fail");
    await findAndOpen();
    expect(dialog(el)!.quiet).toBe(false);
    await expect.poll(() => reads.length).toBe(0);
    await expect.poll(() => payMessage(el)).toBe(t("bill_pay.invoice_unread"));
    expect(continueButton().disabled).toBe(true);
    const previews = vi.mocked(api.previewBillPayment).mock.calls.length;
    continueButton().click();
    await flush(el);
    expect(api.previewBillPayment).toHaveBeenCalledTimes(previews);

    await closePay(el);
    reads.push("ok", "ok");
    await findAndOpen();
    await expect.poll(() => reads.length).toBe(0);
    await expect.poll(() => continueButton().disabled).toBe(false);
    expect(payMessage(el)).toBe("");
  });

  it("a table Pay window locked on an unconfirmed card payment keeps Check again off with the reload message, and reads the bills", async () => {
    let readFails = true;
    let shownPending = false;
    const bills = billsAfterSave(billOf(), [[fullBill({ revision: 9 })]]);
    const read = bills.getPartyBills.getMockImplementation()!;
    bills.getPartyBills.mockImplementation(async () => {
      const answer = await read();
      if (readFails && answer[0]!.invoiceType === "F1") throw lostReply();
      return answer;
    });
    const card = cardTill();
    card.takeBillPayment.mockRejectedValueOnce({
      code: "bill.received_exceeds_total",
      status: 409,
    });
    const submissionId = () =>
      (card.takeBillPayment.mock.calls[0] as unknown[]).find(
        (arg): arg is { submissionId: string } =>
          typeof (arg as { submissionId?: unknown } | null)?.submissionId === "string",
      )!.submissionId;
    const { el } = await openTablePay({
      ...equipment,
      ...options,
      ...card,
      ...bills,
      getBillBalance: vi.fn(async () =>
        shownPending
          ? balanceOf({
              reserved: "120.00",
              payments: [
                paymentOf({
                  submissionId: submissionId(),
                  method: "card",
                  entry: "reader",
                  applied: "120.00",
                  tendered: null,
                  change: null,
                  state: "pending",
                  receivedAt: null,
                }),
              ],
            })
          : balanceOf(),
      ),
    });
    await userEvent.click(await readyBillCharge(el));
    await vi.waitFor(() => expect(card.takeBillPayment).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
    const screen = await openPayInvoice(el);
    await fill(screen, { ...SPANISH_CUSTOMER, delivery: "a4" });
    await useFullInvoice(el, screen);
    await expect.poll(() => payMessage(el)).toBe(t("bill_pay.invoice_unread"));
    await closePay(el);

    const reopen = async () => {
      await openDialog(el, "rest");
      await vi.waitFor(() => expect(dialog(el)!.confirmationLocked).toBe(true));
    };
    const checkAgain = () => inDialog(el, "[data-pay-confirm]")!;
    shownPending = true;
    const reads = bills.getPartyBills.mock.calls.length;
    await reopen();
    await vi.waitFor(() => expect(bills.getPartyBills.mock.calls.length).toBeGreaterThan(reads));
    await expect.poll(() => payMessage(el)).toBe(t("bill_pay.invoice_unread"));
    expect(text(checkAgain())).toBe(t("bill_pay.recheck"));
    expect(checkAgain().disabled).toBe(true);
    checkAgain().click();
    await flush(el);
    expect(card.takeBillPayment).toHaveBeenCalledOnce();

    emit(dialog(el)!, "bill-pay-close");
    await vi.waitFor(() => expect(dialog(el)).toBeNull());
    readFails = false;
    await reopen();
    await expect.poll(() => checkAgain().disabled).toBe(false);
    expect(payMessage(el)).toBe(t("bill_pay.unconfirmed"));
    await press(el, "[data-pay-confirm]");
    await vi.waitFor(() => expect(card.takeBillPayment).toHaveBeenCalledTimes(2));
    expect(card.takeBillPayment.mock.calls[1]).toEqual(card.takeBillPayment.mock.calls[0]);
  });
});

describe("Pay's invoice hold across a sign-out", () => {
  async function signOutAndBackIn(el: TillApp) {
    emit(shell(el), "logout");
    await flush(el);
    if (el.shadowRoot!.querySelector("wt-unsaved-changes")?.open) await discardUnsavedLeave(el);
    await vi.waitFor(() => expect(dialog(el)).toBeNull());
    await openTable(el, [], "p2");
  }

  function receiptInsteadUntilAnswered() {
    const save = deferred<{ revision: number }>();
    let saved = false;
    return {
      save,
      api: {
        ...options,
        ...cardTill(),
        getPartyBills: vi.fn(async () => [saved ? billOf({ revision: 9 }) : fullBill()]),
        setOrderInvoiceChoice: vi.fn(() => {
          saved = true;
          return save.promise;
        }),
      },
    };
  }

  it("lets a Pay window opened while another window's Receipt instead is unanswered close, with payments off", async () => {
    const { api: stubs } = receiptInsteadUntilAnswered();
    const { el, api } = await openTablePay(stubs);
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    await payReceiptInstead(el);
    expect(dialog(el)!.busy).toBe(true);
    await signOutAndBackIn(el);

    await openDialog(el, "rest");
    expect(dialog(el)!.busy).toBe(false);
    expect(charge(el).disabled).toBe(true);
    charge(el).click();
    await flush(el);
    expect(api.takeBillPayment).not.toHaveBeenCalled();
    inDialog(el, "[data-quiet-pay] wt-top-bar")!.dispatchEvent(
      new CustomEvent("wt-back", { bubbles: true, composed: true }),
    );
    await flush(el);
    if (el.shadowRoot!.querySelector("wt-unsaved-changes")?.open) await discardUnsavedLeave(el);
    await vi.waitFor(() => expect(dialog(el)).toBeNull());
  });

  it("reads the bill when Pay opens after a Receipt instead answered once its window was closed by a sign-out", async () => {
    const { save, api: stubs } = receiptInsteadUntilAnswered();
    const { el, api } = await openTablePay(stubs);
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    await payReceiptInstead(el);
    await signOutAndBackIn(el);
    save.resolve({ revision: 9 });
    await flush(el);

    const reads = vi.mocked(api.getPartyBills).mock.calls.length;
    await openDialog(el, "rest");
    expect(dialog(el)!.busy).toBe(false);
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).toBeNull());
    expect(vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(reads);
    await userEvent.click(await readyBillCharge(el));
    await vi.waitFor(() => expect(api.takeBillPayment).toHaveBeenCalledOnce());
  });
});

describe("The Counter's own payment buttons on an order whose invoice choice could not be read again", () => {
  const counterScreen = (el: TillApp) => el.shadowRoot!.querySelector("till-counter-screen")!;
  const alertText = (el: TillApp) => el.shadowRoot!.querySelector('[role="alert"]')?.textContent;

  it("lets Find bill pay an order no screen shows once the box answers a read of it", async () => {
    let attempted = false;
    const collectOrder = vi.fn().mockRejectedValue({ code: "bill.payments_received", status: 409 });
    const getFindBill = vi.fn(async () => ({
      ...billRow({ workingOrderId: "wo-1", orderStatus: "placed", partyId: null }),
      edit: null,
    }));
    const { el, api } = await retrievedCounterOrder(null, {
      ...counterPayApi(),
      collectOrder,
      getFindBill,
      setOrderInvoiceChoice: vi.fn(async () => {
        attempted = true;
        throw lostReply();
      }),
    });
    const retrieve = vi.mocked(api.retrieveWorkingOrder);
    const stored = retrieve.getMockImplementation()!;
    retrieve.mockImplementation(async (...args) => {
      if (attempted) throw lostReply();
      return stored(...args);
    });
    await openCounterPay(el);
    const screen = await openPayInvoice(el);
    await fill(screen, { ...SPANISH_CUSTOMER, delivery: "a4" });
    await useFullInvoice(el, screen);
    await userEvent.click(invoiceBack(invoiceScreen(el)!));
    await discardUnsavedLeave(el);
    await expect.poll(() => payMessage(el)).toBe(t("bill_pay.invoice_unread"));
    inDialog(el, "[data-quiet-pay] wt-top-bar")!.dispatchEvent(
      new CustomEvent("wt-back", { bubbles: true, composed: true }),
    );
    await vi.waitFor(() => expect(dialog(el)).toBeNull());
    emit(counterScreen(el), "new-sale");
    await flush(el);
    if (el.shadowRoot!.querySelector("wt-unsaved-changes")?.open) await discardUnsavedLeave(el);

    const findBillPay = async () => {
      emit(counterScreen(el), "find-bill-pay", {
        workingOrderId: "wo-1",
        invoiced: false,
        tender: { method: "cash", amount: "30.00" },
      });
      await flush(el);
    };
    await findBillPay();
    expect(collectOrder).not.toHaveBeenCalled();
    expect((el as unknown as { findBillError?: unknown }).findBillError).toBe(
      "sale.invoice_unread",
    );
    await vi.waitFor(() => expect(getFindBill).toHaveBeenCalledWith("wo-1"));
    await flush(el);
    await findBillPay();
    await vi.waitFor(() => expect(collectOrder).toHaveBeenCalledOnce());
  });

  it("takes no card payment, and reads the order again, until the read answers", async () => {
    let attempted = false;
    let readFails = true;
    let gate: Promise<unknown> = Promise.resolve();
    const pay = vi.fn().mockRejectedValue({ code: "bill.payments_received", status: 409 });
    const { el, api } = await retrievedCounterOrder(null, {
      ...counterPayApi(),
      pay,
      setOrderInvoiceChoice: vi.fn(async () => {
        attempted = true;
        throw lostReply();
      }),
    });
    const retrieve = vi.mocked(api.retrieveWorkingOrder);
    const stored = retrieve.getMockImplementation()!;
    retrieve.mockImplementation(async (...args) => {
      await gate;
      if (attempted && readFails) throw lostReply();
      const order = await stored(...args);
      return attempted
        ? {
            ...order,
            revision: 4,
            invoiceType: "F1",
            recipient,
            invoiceDelivery: { medium: "a4", pagePrinterId: OFFICE.id },
          }
        : order;
    });
    await openCounterPay(el);
    const screen = await openPayInvoice(el);
    await fill(screen, { ...SPANISH_CUSTOMER, delivery: "a4" });
    await useFullInvoice(el, screen);
    await userEvent.click(invoiceBack(invoiceScreen(el)!));
    await discardUnsavedLeave(el);
    await expect.poll(() => payMessage(el)).toBe(t("bill_pay.invoice_unread"));
    inDialog(el, "[data-quiet-pay] wt-top-bar")!.dispatchEvent(
      new CustomEvent("wt-back", { bubbles: true, composed: true }),
    );
    await vi.waitFor(() => expect(dialog(el)).toBeNull());

    const reads = retrieve.mock.calls.length;
    const answer = deferred<void>();
    gate = answer.promise;
    emit(counterScreen(el), "collect-card", {});
    await flush(el);
    expect(pay).not.toHaveBeenCalled();
    expect(alertText(el)).toContain(t("sale.invoice_unread"));
    expect(retrieve.mock.calls.length).toBeGreaterThan(reads);
    emit(counterScreen(el), "collect-card", {});
    await flush(el);
    expect(pay).not.toHaveBeenCalled();
    answer.resolve();
    await expect.poll(() => alertText(el)).toContain(t("held.reread_failed"));

    readFails = false;
    emit(counterScreen(el), "collect-card", {});
    await vi.waitFor(() => expect(retrieve.mock.calls.length).toBeGreaterThan(reads + 1));
    await flush(el);
    expect(pay).not.toHaveBeenCalled();

    emit(counterScreen(el), "collect-card", {});
    await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
  });
});

describe("Close as deferred payment on a bill Pay holds", () => {
  it("opens no deferred close while Receipt instead is unanswered, even when asked past the dialog", async () => {
    const save = deferred<{ revision: number }>();
    const { el, api } = await openTablePay({
      ...options,
      getTill: vi.fn().mockResolvedValue({
        ...till,
        fullInvoices: true,
        capabilities: [...till.capabilities, "close-deferred"],
      }),
      readCurrentOrders: vi.fn().mockResolvedValue({
        revision: 3,
        hasGroups: false,
        nextDisplayNumber: 1,
        retainedCourses: [],
        reminder: null,
        groups: [],
        ungrouped: [],
      }),
      closeDeferred: vi.fn(),
      getPartyBills: vi.fn().mockResolvedValue([fullBill()]),
      setOrderInvoiceChoice: vi.fn(() => save.promise),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    await vi.waitFor(() => expect(inDialog(el, "[data-pay-deferred]")?.disabled).toBe(false));
    await payReceiptInstead(el);
    expect(dialog(el)!.busy).toBe(true);

    emit(dialog(el)!, "bill-pay-deferred");
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-deferred-close-dialog")?.open ?? false).toBe(false);
    expect(dialog(el)).not.toBeNull();
    expect(api.closeDeferred).not.toHaveBeenCalled();
  });
});

describe("The table screen's own payments on a bill whose invoice choice could not be read again", () => {
  /** A table Pay whose Use full invoice saves and whose bills cannot be read after it until
   * `reads.fail` is false; Pay is closed again once it says so. */
  async function unreadTableBill(over: Record<string, unknown> = {}) {
    const reads = { fail: true, gate: Promise.resolve() as Promise<unknown> };
    const bills = billsAfterSave(billOf(), [[fullBill({ revision: 9 })]]);
    const read = bills.getPartyBills.getMockImplementation()!;
    bills.getPartyBills.mockImplementation(async () => {
      const answer = await read();
      if (answer[0]!.invoiceType !== "F1") return answer;
      await reads.gate;
      if (reads.fail) throw lostReply();
      return answer;
    });
    const recordSale = vi.fn().mockRejectedValue({ code: "bill.payments_received", status: 409 });
    const { el, api } = await openTablePay({
      ...equipment,
      ...options,
      ...cardTill(),
      ...bills,
      recordSale,
      ...over,
    });
    await readyBillCharge(el);
    const screen = await openPayInvoice(el);
    await fill(screen, { ...SPANISH_CUSTOMER, delivery: "a4" });
    await useFullInvoice(el, screen);
    await expect.poll(() => payMessage(el)).toBe(t("bill_pay.invoice_unread"));
    inDialog(el, "[data-quiet-pay] wt-top-bar")!.dispatchEvent(
      new CustomEvent("wt-back", { bubbles: true, composed: true }),
    );
    await flush(el);
    if (el.shadowRoot!.querySelector("wt-unsaved-changes")?.open) await discardUnsavedLeave(el);
    await vi.waitFor(() => expect(dialog(el)).toBeNull());
    return { el, api, reads, getPartyBills: bills.getPartyBills, recordSale };
  }

  it("takes no whole-bill payment, and reads the bill again, until the read answers", async () => {
    const { el, reads, getPartyBills, recordSale } = await unreadTableBill();
    const payTab = () =>
      emit(tableOrder(el), "pay-tab", { method: "cash", amount: "120.00", guestCount: 4 });
    const before = getPartyBills.mock.calls.length;
    const answer = deferred<void>();
    reads.gate = answer.promise;
    payTab();
    await flush(el);
    expect(recordSale).not.toHaveBeenCalled();
    expect(el.shadowRoot!.textContent).toContain(t("sale.invoice_unread"));
    expect(getPartyBills.mock.calls.length).toBeGreaterThan(before);

    reads.fail = false;
    answer.resolve();
    await vi.waitFor(() => expect(tableOrder(el).bills[0]?.invoiceType).toBe("F1"));
    await flush(el);
    payTab();
    await vi.waitFor(() => expect(recordSale).toHaveBeenCalledOnce());
  });

  it("opens no unpaid departure while Receipt instead is unanswered", async () => {
    const { el } = await openTablePay({
      ...options,
      getPartyBills: vi.fn().mockResolvedValue([fullBill()]),
      setOrderInvoiceChoice: vi.fn(() => new Promise(() => {})),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    await payReceiptInstead(el);
    expect(dialog(el)!.busy).toBe(true);

    emit(tableOrder(el), "record-unpaid-departure", { workingOrderId: "wo-4" });
    await flush(el);
    expect((el as unknown as { departing: unknown }).departing).toBeNull();
    expect(el.shadowRoot!.textContent).toContain(t("sale.invoice_unread"));
  });
});

const CHANGED = { code: "invoice.choice_changed", status: 409, workingOrderId: "wo-4" };
const CHANGED_WORDS = {
  en: "This bill's invoice type has changed, so nothing was taken or printed. Check its invoice type and try again.",
  es: "El tipo de factura de esta cuenta ha cambiado, así que no se ha cobrado ni impreso nada. Revisa su tipo de factura y vuelve a intentarlo.",
} as const;

/** Table 4's bill reads as a full invoice until `refuse` is sent, which another till's Receipt
 * instead has beaten: the box refuses it, and the bill reads as a receipt from then on. */
function turnedIntoReceipt(over: Partial<PartyBill> = {}) {
  let changed = false;
  return {
    getPartyBills: vi.fn(async () => [
      changed ? billOf({ revision: 9, ...over }) : fullBill(over),
    ]),
    refuse: vi.fn(async (..._sent: unknown[]): Promise<unknown> => {
      changed = true;
      throw CHANGED;
    }),
  };
}

const appError = (el: TillApp) => el.shadowRoot!.querySelector(".error")?.textContent ?? "";

describe.each(["en", "es"] as const)(
  "A payment or print the box refuses because the bill's invoice type changed elsewhere (%s)",
  (locale) => {
    beforeEach(() => setLocale(locale));
    afterEach(() => setLocale("en"));
    const words = CHANGED_WORDS[locale];
    const tillIn = (over: Record<string, unknown> = {}) => ({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        fullInvoices: true,
        locale: locale === "es" ? "es-ES" : "en",
        ...over,
      }),
    });

    it("Pay says so and then shows the bill as a receipt", async () => {
      const bills = turnedIntoReceipt();
      const { el } = await openTablePay({
        ...options,
        ...tillIn(),
        previewBillPayment: vi.fn().mockResolvedValue(cash("120.00", "0.00")),
        getPartyBills: bills.getPartyBills,
        takeBillPayment: bills.refuse,
      });
      await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
      await type(el, "tendered", "120");
      await press(el, "[data-pay-continue]");
      await press(el, "[data-pay-confirm]");
      await vi.waitFor(() => expect(bills.refuse).toHaveBeenCalledOnce());
      expect(shownIn(bills.refuse.mock.calls[0]!)).toEqual({ taxId: recipient.taxId });
      await expect.poll(() => payMessage(el)).toBe(words);
      await vi.waitFor(() => expect(dialog(el)!.invoice).toBeNull());
    });

    it("the presented bill's sheet says so and reads the bill again", async () => {
      const bills = turnedIntoReceipt({ status: "placed", receiptAvailable: true });
      const api = stubApi({
        ...tillIn(),
        getPartyBills: bills.getPartyBills,
        collectOrder: bills.refuse,
      });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      const order = await openTable(el);
      await showBillFooter(order);
      order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
      await flush(el);
      const presented = () => el.shadowRoot!.querySelector("till-presented-pay-dialog");
      emit(presented()!, "presented-pay", { method: "cash", tendered: "120.00", guestCount: 4 });
      await vi.waitFor(() => expect(bills.refuse).toHaveBeenCalledOnce());
      expect(bills.refuse.mock.calls[0]![5]).toEqual({ taxId: recipient.taxId });
      await expect.poll(() => refusalText(presented()!.refusal!)).toBe(words);
      await vi.waitFor(() => expect(tableOrder(el).bills[0]?.invoiceType).toBe("F2"));
    });

    it("the table's own whole-bill payment says so, reads the bill again, and then pays a receipt", async () => {
      const bills = turnedIntoReceipt();
      const recordSale = vi.fn<(...sent: unknown[]) => Promise<unknown>>(bills.refuse);
      const api = stubApi({ ...tillIn(), getPartyBills: bills.getPartyBills, recordSale });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      const order = await openTable(el);
      const payTab = () =>
        emit(order, "pay-tab", { method: "cash", amount: "120.00", guestCount: 4 });
      payTab();
      await vi.waitFor(() => expect(recordSale).toHaveBeenCalledOnce());
      expect(recordSale.mock.calls[0]![10]).toEqual({ taxId: recipient.taxId });
      await expect.poll(() => appError(el)).toContain(words);
      await vi.waitFor(() => expect(tableOrder(el).bills[0]?.invoiceType).toBe("F2"));
      recordSale.mockResolvedValue(invoiceOf("120.00"));
      payTab();
      await vi.waitFor(() => expect(recordSale).toHaveBeenCalledTimes(2));
      expect(recordSale.mock.calls[1]![10]).toBeNull();
    });

    it("Find bill says so, reads the bill again, and then pays a receipt", async () => {
      let changed = false;
      const found = (invoice: "F1" | "F2") => ({
        ...billRow({
          workingOrderId: "wo-1",
          orderStatus: "placed",
          partyId: null,
          invoiceNumber: "F-7",
          collectionStatus: "waiting_for_payment",
          stillOwed: "30.00",
          invoiceType: invoice,
          recipient: invoice === "F1" ? recipient : null,
        }),
        edit: null,
      });
      const getFindBill = vi.fn(async () => found(changed ? "F2" : "F1"));
      const collectOrder = vi.fn(async (..._sent: unknown[]): Promise<unknown> => {
        changed = true;
        throw { ...CHANGED, workingOrderId: "wo-1" };
      });
      const api = stubApi({
        ...tillIn(),
        collectOrder,
        getFindBill,
        findBillOptions: vi.fn().mockResolvedValue(billOptions),
        listInvoiceCorrections: vi.fn().mockResolvedValue([]),
        listBills: vi.fn().mockResolvedValue(listPage([found("F1")])),
      });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      await openTable(el);
      emit(shell(el), "find-bill");
      await flush(el);
      emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", {
        row: found("F1"),
      });
      await flush(el);
      const recovery = () => el.shadowRoot!.querySelector("till-find-bill-dialog")!;
      const pay = () =>
        emit(recovery(), "find-bill-pay", {
          workingOrderId: "wo-1",
          invoiced: true,
          tender: { method: "cash", amount: "30.00" },
        });
      pay();
      await vi.waitFor(() => expect(collectOrder).toHaveBeenCalledOnce());
      expect(collectOrder.mock.calls[0]![5]).toEqual({ taxId: recipient.taxId });
      await expect
        .poll(() => recovery().shadowRoot!.querySelector("wt-form-actions")?.error)
        .toBe(words);
      await vi.waitFor(() => expect(getFindBill).toHaveBeenCalledTimes(2));
      collectOrder.mockResolvedValue(invoiceOf("30.00"));
      await flush(el);
      pay();
      await vi.waitFor(() => expect(collectOrder).toHaveBeenCalledTimes(2));
      expect(collectOrder.mock.calls[1]![5]).toBeNull();
    });

    it("Print the bill says so and reads the bill again", async () => {
      const bills = turnedIntoReceipt();
      const api = stubApi({
        ...tillIn({ capabilities: ["print-receipt", "take-cash"] }),
        getPartyBills: bills.getPartyBills,
        endMeal: bills.refuse,
      });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      await openTable(el, ["payment.take"]);
      emit(tableOrder(el), "end-meal", { workingOrderId: "wo-4" });
      await vi.waitFor(() => expect(bills.refuse).toHaveBeenCalledOnce());
      expect(shownIn(bills.refuse.mock.calls[0]!)).toEqual({ taxId: recipient.taxId });
      await expect.poll(() => appError(el)).toContain(words);
      await vi.waitFor(() => expect(tableOrder(el).bills[0]?.invoiceType).toBe("F2"));
    });

    it("an unpaid departure says so and reads the bill again", async () => {
      const bills = turnedIntoReceipt();
      const api = stubApi({
        ...tillIn(),
        getPartyBills: bills.getPartyBills,
        recordUnpaidDeparture: bills.refuse,
      });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      const screen = await openTable(el);
      emit(screen, "record-unpaid-departure", { workingOrderId: "wo-4" });
      await flush(el);
      const editor = el.shadowRoot!.querySelector("till-unpaid-departure-dialog")!;
      const field = editor
        .shadowRoot!.querySelector('wt-input[name="reason"]')!
        .shadowRoot!.querySelector("input")!;
      field.value = "Guests left";
      field.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      await flush(el);
      editor.shadowRoot!.querySelector<HTMLElement>("[data-departure-confirm]")!.click();
      await vi.waitFor(() => expect(bills.refuse).toHaveBeenCalledOnce());
      expect(shownIn(bills.refuse.mock.calls[0]!)).toEqual({ taxId: recipient.taxId });
      await expect
        .poll(() => editor.shadowRoot!.querySelector('[role="alert"][data-error]')?.textContent)
        .toBe(words);
      await vi.waitFor(() => expect(tableOrder(el).bills[0]?.invoiceType).toBe("F2"));
    });
  },
);

describe("A Counter full invoice another till turned back into a receipt", () => {
  it("refuses the first payment, then pays as a receipt", async () => {
    const takeBillPayment = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => {
      throw { ...CHANGED, workingOrderId: "wo-1" };
    });
    const { el, api } = await retrievedCounterOrder(null, { ...counterPayApi(), takeBillPayment });
    await openCounterPay(el);
    const screen = await openPayInvoice(el);
    await fill(screen, { ...SPANISH_CUSTOMER, delivery: "a4" });
    await useFullInvoice(el, screen);
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    const pay = async () => {
      await type(el, "tendered", "30");
      await press(el, "[data-pay-continue]");
      await press(el, "[data-pay-confirm]");
    };
    await pay();
    await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledOnce());
    expect(shownIn(takeBillPayment.mock.calls[0]!)).toEqual({ taxId: "12345678Z" });
    await expect.poll(() => payMessage(el)).toBe(codeMessage("invoice.choice_changed"));
    await vi.waitFor(() => expect(dialog(el)!.invoice).toBeNull());

    takeBillPayment.mockImplementation(counterPayApi().takeBillPayment);
    await pay();
    await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledTimes(2));
    expect(shownIn(takeBillPayment.mock.calls[1]!)).toBeNull();
    expect(api.setOrderInvoiceChoice).toHaveBeenCalledOnce();
  });
});
