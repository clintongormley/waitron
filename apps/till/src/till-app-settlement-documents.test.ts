import { receiptLabelsFor } from "@waitron/country-packs";
import { drawn } from "../test/drawn.js";
import { appRefusal, appRefusals } from "../test/order-refusal.js";
import { onTestFinished, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OWED_RECEIPT_WAIT_MS, SIGN_OUT_ANSWER_WAIT_MS, TillApp } from "./till-app.js";
import { cleanupWidgets, mountWidget, segmentedButton } from "./widgets/test-helpers.js";
import { page, userEvent } from "vitest/browser";
import { currentLocale, setLocale } from "./i18n/t.js";
import {
  balanceOf,
  paymentOf,
  emit,
  flush,
  invoiceOf,
  openTable,
  resetBillPayDrafts,
  lock,
  stubApi,
  till,
  shell,
  floor,
  billOf,
  heldTable,
  tableOrder,
  equipmentItem,
  equipmentWith,
  receiptPrinterEquipment,
  roleOf,
  OWED_PRINT,
} from "../test/bill-pay-app.js";

import { deferred } from "../test/clock-app.js";
import { transactionRow } from "../test/find-bill-fixtures.js";
import { heldSummary } from "../test/till-app-shared.js";
import type { TillApi } from "./api/client.js";
import type { PartyBill } from "./api/floor-api.js";
import type { BillBalance } from "./api/payments-api.js";
import type { InvoiceDeliveryStatus } from "./api/invoice-delivery-api.js";
import type { DeviceEquipmentRead } from "./api/device-session-api.js";
import type { TillProduct } from "./api/menu-api.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import { SessionActivity } from "./session-activity.js";
import { diag } from "./diagnostics.js";

const originalLocale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  localStorage.removeItem("waitron.lastOperator.till-dev");
  setLocale(originalLocale);
});

it.each(["New sale", "Back", "open bill", "Tables"])(
  "after a table payment with %s",
  async (exit) => {
    const key = "waitron.orderStart." + JSON.stringify([location.origin, "till-dev"]);
    localStorage.setItem(key, JSON.stringify({ start: exit === "Tables" ? "floor" : "menu" }));
    onTestFinished(() => localStorage.removeItem(key));
    const getPartyBills = vi.fn().mockResolvedValue([billOf()]);
    const recordSale = vi.fn(async () => {
      getPartyBills.mockResolvedValue([
        billOf({ status: "settled", outstanding: "0.00", hasPayments: true }),
        ...(exit === "open bill"
          ? [billOf({ workingOrderId: "other", billNumber: 2, outstanding: "0.00", total: "0.00" })]
          : []),
      ]);
      return {
        ...invoiceOf("120.00"),
        invoiceType: "F2",
        payment: paymentOf({ applied: "120.00", tendered: "120.00" }),
      };
    });
    const api = closingApi({ recordSale, getPartyBills });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await payAtTable(el);
    const paid = documents(el)!.shadowRoot!.querySelector("till-paid-screen")!;
    const main = paid.shadowRoot!.querySelector<HTMLElement>("[data-pay-next]")!;
    if (exit === "open bill" || exit === "Tables") {
      expect(main.textContent?.trim()).toBe("Back to 4");
      return;
    }
    expect(main.textContent?.trim()).toBe("New sale");
    if (exit === "Back") {
      await userEvent.keyboard("{Escape}");
      await flush(el);
      expect(documents(el)).toBeNull();
      expect(tableOrder(el).activeTableId).toBe("t4");
    } else {
      await userEvent.click(main);
      const order = () => el.shadowRoot!.querySelector("till-counter-screen");
      await vi.waitFor(() =>
        expect(order()?.shadowRoot?.querySelector("till-menu-browser")?.checkVisibility()).toBe(
          true,
        ),
      );
      expect(order()!.store.unplaced).toBe(true);
      expect(order()!.store.lines).toHaveLength(0);
    }
    expect(recordSale).toHaveBeenCalledOnce();
    expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-4", OWED_PRINT);
  },
);

it("emails an F2 receipt only after Send and offers paper as a copy afterwards", async () => {
  const status: InvoiceDeliveryStatus = {
    current: null,
    originalCompleted: false,
    originalPrinterId: null,
    history: [],
    actions: {
      print: null,
      retryOriginal: null,
      receiptInstead: null,
      email: { designation: "original" },
    },
  };
  const api = stubApi({
    recordSale: vi.fn().mockResolvedValue({ ...invoiceOf("120.00"), invoiceType: "F2" }),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    getDeviceEquipment: vi.fn().mockResolvedValue(receiptPrinterEquipment()),
    getReceiptEmailDeliveries: vi.fn().mockResolvedValue(status),
    requestEmailDelivery: vi.fn().mockResolvedValue({}),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const order = await openTable(el);
  emit(order, "pay-tab", { method: "cash", amount: "120.00" });
  await flush(el);
  const chooser = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
  const email = chooser.shadowRoot!.querySelector<HTMLElement>("[data-test=email-invoice]");
  expect(email).not.toBeNull();
  email!.click();
  await flush(el);
  const form = chooser.shadowRoot!.querySelector("wt-invoice-email-dialog");
  expect(form).not.toBeNull();
  expect(api.requestEmailDelivery).not.toHaveBeenCalled();
  const input = form!.shadowRoot!.querySelector("wt-input")!;
  emit(input, "wt-change", { value: "guest@example.com" });
  await flush(el);
  vi.mocked(api.getReceiptEmailDeliveries).mockResolvedValue({
    ...status,
    originalCompleted: true,
    actions: { ...status.actions, email: { designation: "duplicate" } },
  });
  form!.shadowRoot!.querySelector<HTMLElement>("wt-form-actions wt-button:not([slot])")!.click();
  await flush(el);
  expect(api.requestEmailDelivery).toHaveBeenCalledExactlyOnceWith(
    "wo-4",
    "guest@example.com",
    expect.any(String),
  );
  expect(chooser.shadowRoot!.querySelector("wt-invoice-email-dialog")).toBeNull();
  expect(chooser.shadowRoot!.querySelector("[data-test=print-receipt]")).toBeNull();
  expect(chooser.shadowRoot!.querySelector("[data-test=reprint]")).not.toBeNull();
});

it.each([
  ["done", "Receipt printed on Bar"],
  ["queued", "Receipt printing"],
  ["failed", "Receipt could not print"],
] as const)(
  "shows the %s original on Paid and offers repair only when needed",
  async (status, wording) => {
    const api = stubApi({
      recordSale: vi.fn().mockResolvedValue({
        ...invoiceOf("120.00"),
        invoiceType: "F2",
        payment: paymentOf({ applied: "120.00", tendered: "120.00" }),
      }),
      getReceiptEmailDeliveries: vi.fn().mockResolvedValue(null),
      getReceiptPrintStatus: vi.fn().mockResolvedValue({
        status,
        jobId: "print-1",
        printerName: "Bar",
        canRetry: status === "failed",
      }),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await payAtTable(el);
    const chooser = documents(el)!;
    expect(chooser.shadowRoot!.querySelector("till-paid-screen")).not.toBeNull();
    expect(chooser.shadowRoot!.querySelector("[data-settlement-choice]")).toBeNull();
    if (status !== "failed") {
      const printed = page.getByText(wording, { exact: true });
      await expect.element(printed).toBeVisible();
      expect(getComputedStyle(printed.element()).fontSize).toBe("14px");
      expect(chooser.shadowRoot!.querySelector("[data-paid-delivery]")).toBeNull();
      expect(getComputedStyle(chooser.shadowRoot!.querySelector(".paid-facts dt")!).fontSize).toBe(
        "14px",
      );
      return;
    }
    const deliveryAction = page.getByRole("button", {
      name: `${wording} — Open delivery options`,
    });
    const nativeButton = await deliveryAction.element();
    expect(getComputedStyle(nativeButton).textDecorationLine).toContain("underline");
    await deliveryAction.click({ timeout: 2000 });
    await flush(el);
    await expect.element(page.getByRole("dialog", { name: "Receipt", exact: true })).toBeVisible();
    const delivery = chooser.shadowRoot!.querySelector("[data-test=original-delivery]");
    expect(delivery).not.toBeNull();
    const retry = delivery!.querySelector("[data-test=retry-receipt]")!;
    const check = delivery!.querySelector("[data-test=refresh-receipt]")!;
    expect(retry.getAttribute("variant")).toBe("primary");
    expect(retry.compareDocumentPosition(check) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(api.printReceipt).not.toHaveBeenCalled();
  },
);

it("Paid prompts for a full invoice’s handover even on a device that cannot print", async () => {
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({ ...till, capabilities: ["take-cash"] }),
    recordSale: vi.fn().mockResolvedValue({
      ...invoiceOf("120.00"),
      invoiceType: "F1",
      payment: paymentOf({ applied: "120.00", tendered: "120.00" }),
    }),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({
      status: "done",
      jobId: "invoice-1",
      printerName: "Bar",
      canRetry: false,
    }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await payAtTable(el);
  await page
    .getByRole("button", { name: "Printing completed. Hand the original to the customer." })
    .click({ timeout: 2000 });
  expect(documents(el)!.shadowRoot!.querySelector("[data-test=confirm-handover]")).not.toBeNull();
});

it("offers documents to the active editor when changing a line settles its bill", async () => {
  const api = stubApi({
    updateOrderLine: vi.fn().mockResolvedValue({
      revision: 1,
      party: { id: "v1", revision: 4 },
      invoice: {
        ...invoiceOf("120.00"),
        tender: { method: "cash", change: "30.00" },
        payments: [
          {
            method: "cash",
            amount: "120.00",
            tip: "0.00",
            tendered: "150.00",
            change: "30.00",
            refunds: [],
          },
        ],
      },
    }),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const order = await openTable(el);
  emit(order, "change-line", {
    lineNo: 1,
    lineName: "Paella",
    patch: { quantity: "1" },
    revision: 0,
  });
  await flush(el);
  expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("till-ticket-view")).toBeNull();
  expect(
    el
      .shadowRoot!.querySelector("till-settlement-document-dialog")!
      .shadowRoot!.querySelector("[data-settlement-change]"),
  ).toBeNull();
});

it.each(["cash", "other card machine"] as const)(
  "offers a slip after %s and ignores a second press while it sends",
  async (method) => {
    const pending = deferred<void>();
    const printPaymentSlip = vi.fn().mockReturnValue(pending.promise);
    const api = stubApi({
      recordSale: vi.fn().mockResolvedValue({ ...invoiceOf("120.00"), slipPaymentId: "payment-1" }),
      printPaymentSlip,
      getDeviceEquipment: vi.fn().mockResolvedValue({
        ...equipmentWith(null),
        roles: [roleOf("payment_slip", equipmentItem("slips", "Slips"), [])],
        notices: [],
      }),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    const order = await openTable(el);
    emit(order, "pay-tab", {
      method: method === "cash" ? "cash" : "card",
      amount: "120.00",
      ...(method === "cash" ? {} : { externalProvider: "other" }),
    });
    await flush(el);

    expect(printPaymentSlip).not.toHaveBeenCalled();
    const chooser = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
    const button = chooser.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-print-payment-slip]",
    );
    expect(button).not.toBeNull();
    button!.click();
    await flush(el);
    expect(button!.loading).toBe(true);
    button!.shadowRoot!.querySelector("button")!.click();
    await flush(el);
    expect(printPaymentSlip).toHaveBeenCalledExactlyOnceWith("wo-4", "payment-1");
    pending.resolve(undefined);
    await flush(el);
  },
);

it("offers documents after the retained whole-payment handler completes", async () => {
  const api = stubApi({
    recordSale: vi.fn().mockResolvedValue(invoiceOf("120.00")),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const order = await openTable(el);
  emit(order, "pay-tab", { method: "cash", amount: "120.00" });
  await flush(el);
  expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("till-ticket-view")).toBeNull();
});

it("reads an unprinted F2 original when it is opened later from Find bill", async () => {
  const api = stubApi({
    getTransactionReceipt: vi.fn().mockResolvedValue({ ...invoiceOf("120.00"), invoiceType: "F2" }),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    getDeviceEquipment: vi.fn().mockResolvedValue(receiptPrinterEquipment()),
    printReceipt: vi.fn().mockResolvedValue(undefined),
    reprintTransaction: vi.fn().mockResolvedValue(undefined),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  emit(shell(el), "find-bill");
  await flush(el);
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-transaction-open", {
    row: transactionRow({ workingOrderId: "wo-4" }),
  });
  await flush(el);
  expect(api.getReceiptPrintStatus).toHaveBeenCalledWith("wo-4");
  const ticket = el.shadowRoot!.querySelector("till-ticket-view")!;
  await ticket.updateComplete;
  ticket.shadowRoot!.querySelector<HTMLElement>("[data-test=reprint]")!.click();
  await flush(el);
  const print = ticket.shadowRoot!.querySelector<HTMLElement>("[data-print-again]")!;
  expect(print.textContent!.trim()).toBe("Print on Barra");
  print.click();
  await flush(el);
  expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-4");
  expect(api.reprintTransaction).not.toHaveBeenCalled();
});

it("opens the receipt email form and retries a failed original from Find bill", async () => {
  const attempt = {
    id: "email-original",
    medium: "email" as const,
    designation: "original" as const,
    status: "failed" as const,
    failureCode: "email.transport_failed",
    requestedAt: "2026-11-11T12:00:00.000Z",
    at: null,
    personId: "p1",
    printerHold: null,
    lateSuccess: false,
  };
  const status: InvoiceDeliveryStatus = {
    current: attempt,
    history: [attempt],
    originalCompleted: false,
    originalPrinterId: null,
    actions: {
      print: null,
      receiptInstead: null,
      retryOriginal: { medium: "email" },
      email: { designation: "original" },
    },
  };
  const api = stubApi({
    getTransactionReceipt: vi.fn().mockResolvedValue({ ...invoiceOf("120.00"), invoiceType: "F2" }),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    getReceiptEmailDeliveries: vi.fn().mockResolvedValue(status),
    retryEmailDelivery: vi.fn().mockResolvedValue({}),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  emit(shell(el), "find-bill");
  await flush(el);
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-transaction-open", {
    row: transactionRow({ workingOrderId: "wo-4" }),
  });
  await flush(el);
  const ticket = el.shadowRoot!.querySelector("till-ticket-view")!;
  ticket.shadowRoot!.querySelector<HTMLElement>("[data-test=email-invoice]")!.click();
  await flush(el);
  expect(ticket.shadowRoot!.querySelector("wt-invoice-email-dialog")).not.toBeNull();
  emit(ticket, "invoice-email-cancel");
  await flush(el);
  ticket.shadowRoot!.querySelector<HTMLElement>("[data-test=email-again]")!.click();
  await flush(el);
  expect(api.retryEmailDelivery).toHaveBeenCalledExactlyOnceWith(
    "wo-4",
    "email-original",
    expect.any(String),
  );
  expect(ticket.shadowRoot!.querySelector("[data-test=print-invoice]")).toBeNull();
  expect(ticket.shadowRoot!.querySelector("[data-test=receipt-instead]")).toBeNull();
});

it("clears another sale's print status before opening an orderless correction", async () => {
  const api = stubApi({
    getTransactionReceipt: vi.fn().mockResolvedValue({ ...invoiceOf("120.00"), invoiceType: "F2" }),
    getReceiptPrintStatus: vi
      .fn()
      .mockResolvedValue({ status: "failed", jobId: "earlier-original", canRetry: true }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  emit(shell(el), "find-bill");
  await flush(el);
  const find = el.shadowRoot!.querySelector("till-find-bill-screen")!;
  emit(find, "find-transaction-open", { row: transactionRow({ workingOrderId: "wo-4" }) });
  await flush(el);
  let ticket = el.shadowRoot!.querySelector("till-ticket-view")!;
  expect(ticket.originalReceiptPrint).toMatchObject({ jobId: "earlier-original" });
  emit(ticket, "back-to-find-bill");
  await expect.poll(() => el.shadowRoot!.querySelector("till-ticket-view")).toBeNull();
  vi.mocked(api.getTransactionReceipt).mockResolvedValue({
    ...invoiceOf("120.00"),
    invoiceType: "F2",
    invoiceNumber: "CORR/1",
  });
  emit(find, "find-transaction-open", {
    row: transactionRow({ saleId: "correction", workingOrderId: null }),
  });
  await flush(el);
  ticket = el.shadowRoot!.querySelector("till-ticket-view")!;
  expect(ticket.originalReceiptPrint).toBeUndefined();
  expect(ticket.shadowRoot!.querySelector("[data-test=reprint]")).not.toBeNull();
  expect(api.getReceiptPrintStatus).toHaveBeenCalledOnce();
});

it.each([
  ["refused retry", { code: "working_order.not_open", status: 409 }],
  ["lost reply", new TypeError("Failed to fetch")],
])("recovers the settled line edit invoice after a %s", async (_reason, failure) => {
  const api = stubApi({
    updateOrderLine: vi.fn().mockRejectedValue(failure),
    getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("120.00")),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const order = await openTable(el);
  vi.mocked(api.getBillBalance).mockResolvedValue(
    balanceOf({ status: "settled", outstanding: "0.00", received: "120.00" }),
  );
  emit(order, "change-line", {
    lineNo: 1,
    lineName: "Dish",
    patch: { quantity: "1" },
    revision: 0,
  });
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull(),
  );
  expect(api.getFiledTicket).toHaveBeenCalledWith("wo-4");
  expect(
    el.shadowRoot!.querySelector("till-settlement-document-dialog")!.result.invoiceNumber,
  ).toBe("F-0007");
});

it("shows the invoice returned by a successful Move dishes", async () => {
  const invoice = { ...invoiceOf("120.00"), invoiceNumber: "F-0042" };
  const api = stubApi({
    getFiledTicket: vi.fn(),
    moveDishes: vi.fn().mockResolvedValue({ billId: "wo-other", invoice }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  emit(await openTable(el), "move-dishes", { lineIds: ["line-1"], toBillId: null });
  await vi.waitFor(() => expect(documents(el)?.result?.invoiceNumber).toBe("F-0042"));
  expect(api.getFiledTicket).not.toHaveBeenCalled();
});

it.each(["party.out_of_date", "bill.paid"])(
  "recovers the source invoice after moving dishes is refused with %s",
  async (code) => {
    const api = stubApi({
      moveDishes: vi.fn().mockRejectedValue({ code, status: 409 }),
      getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("120.00")),
      getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    const order = await openTable(el);
    vi.mocked(api.getBillBalance).mockResolvedValue(
      balanceOf({ status: "settled", outstanding: "0.00", received: "120.00" }),
    );
    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull(),
    );
    expect(api.getFiledTicket).toHaveBeenCalledWith("wo-4");
    expect(
      el.shadowRoot!.querySelector("till-settlement-document-dialog")!.result.invoiceNumber,
    ).toBe("F-0007");
  },
);

it.each(["open", "invoice read fails"])(
  "keeps line-edit refusal recovery when the bill is %s",
  async (state) => {
    const api = stubApi({
      updateOrderLine: vi.fn().mockRejectedValue({ code: "working_order.not_open", status: 409 }),
      getFiledTicket: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    const order = await openTable(el);
    if (state !== "open")
      vi.mocked(api.getBillBalance).mockResolvedValue(
        balanceOf({ status: "settled", outstanding: "0.00", received: "120.00" }),
      );
    emit(order, "change-line", {
      lineNo: 1,
      lineName: "Dish",
      patch: { quantity: "1" },
      revision: 0,
    });
    await vi.waitFor(() => expect(appRefusal(el)).not.toBeNull());
    expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
    if (state === "open") expect(api.getFiledTicket).not.toHaveBeenCalled();
    else expect(api.getFiledTicket).toHaveBeenCalledWith("wo-4");
  },
);

it.each([
  ["prepare", false],
  ["prepare", true],
  ["demo", true],
  ["live", false],
] as const)(
  "shows no practice box on the %s Paid screen for simulator %s",
  async (onboardingIntent, simulatedCardPayment) => {
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        onboardingIntent,
        cardProvider: simulatedCardPayment ? "simulator" : "none",
      }),
      recordSale: vi.fn().mockResolvedValue({
        ...invoiceOf("120.00"),
        simulatedCardPayment: false,
        payment: paymentOf({ applied: "120.00", tendered: "120.00" }),
      }),
      pay: vi.fn().mockResolvedValue({
        outcome: "captured",
        ticket: {
          ...invoiceOf("120.00"),
          simulatedCardPayment,
          payment: paymentOf({
            method: "card",
            entry: "reader",
            applied: "120.00",
            tendered: null,
            change: null,
          }),
          tender: {
            method: "card",
            charged: "120.00",
            tip: "0.00",
            change: "0.00",
            reference: null,
          },
          payments: [
            {
              method: "card",
              amount: "120.00",
              tip: "0.00",
              tendered: null,
              change: null,
              refunds: [],
            },
          ],
        },
      }),
      getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    const order = await openTable(el);
    if (simulatedCardPayment) {
      emit(order, "pay-presented", { workingOrderId: "wo-4" });
      await flush(el);
      emit(el.shadowRoot!.querySelector("till-presented-pay-dialog")!, "presented-pay", {
        method: "card",
      });
    } else emit(order, "pay-tab", { method: "cash", amount: "120.00" });
    await flush(el);
    const dialog = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
    expect(dialog.shadowRoot!.querySelector("till-paid-screen")).not.toBeNull();
    expect(dialog.shadowRoot!.querySelector("[data-test=simulation-notice]")).toBeNull();
    const words = dialog.shadowRoot!.textContent!;
    expect(words).not.toContain(receiptLabelsFor("es-ES").practice);
    expect(words).not.toContain(receiptLabelsFor("es-ES").noRealCharge);
  },
);

const coffee: TillProduct = {
  id: "cafe",
  name: "Coffee",
  pricingUnit: "each",
  unitPrice: "1.50",
  category: null,
  allergens: null,
  menuId: "cat-default",
  menuName: "Carta",
  menuItemId: "mi-cafe",
  menuVersionId: "v1",
};

const documents = (el: TillApp) => el.shadowRoot!.querySelector("till-settlement-document-dialog");

async function payAtCounter(el: TillApp, api: TillApi): Promise<string> {
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
  await flush(el);
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  counter.store.addProduct(coffee, "1");
  await el.updateComplete;
  emit(counter, "confirm-payment", { method: "cash", amount: "5" });
  await flush(el);
  expect(documents(el)).not.toBeNull();
  return vi.mocked(api.recordSale).mock.calls[0]![2] as string;
}

async function payAtTable(el: TillApp): Promise<string> {
  const order = await openTable(el);
  emit(order, "pay-tab", { method: "cash", amount: "120.00" });
  await flush(el);
  expect(documents(el)).not.toBeNull();
  return "wo-4";
}

const closeBy = {
  Done: (el: TillApp) =>
    documents(el)!.shadowRoot!.querySelector<HTMLElement>("[data-settlement-done]")!.click(),
  "the window's close": (el: TillApp) =>
    documents(el)!
      .shadowRoot!.querySelector("wt-dialog")!
      .dispatchEvent(new CustomEvent("wt-close")),
};

function closingApi(overrides: Record<string, unknown> = {}): TillApi {
  return stubApi({
    recordSale: vi.fn().mockResolvedValue(invoiceOf("1.50")),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    printReceipt: vi.fn(() => new Promise<void>(() => {})),
    ...overrides,
  });
}

it.each(["Back to 4", "Escape"])(
  "leaving Paid by %s requests the owed receipt once",
  async (way) => {
    const api = closingApi({
      recordSale: vi.fn().mockResolvedValue({
        ...invoiceOf("120.00"),
        payment: paymentOf({ applied: "120.00", tendered: "120.00" }),
      }),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    const id = await payAtTable(el);
    const closed = new Promise<Event>((resolve) =>
      documents(el)!.addEventListener("settlement-close", resolve, { once: true }),
    );
    if (way === "Escape") await userEvent.keyboard("{Escape}");
    else await page.getByRole("button", { name: way }).click({ timeout: 2000 });
    await closed;
    await flush(el);
    expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith(id, OWED_PRINT);
    expect(documents(el)).toBeNull();
  },
);

const surfaces = [
  ["a counter sale", payAtCounter],
  ["a table bill", (el: TillApp) => payAtTable(el)],
] as const;

describe.each(surfaces)("closing the documents window after %s", (_surface, pay) => {
  it.each(Object.keys(closeBy) as (keyof typeof closeBy)[])(
    "%s asks once for the original if it is still owed and closes without waiting",
    async (way) => {
      const api = closingApi();
      const { el } = await mountWidget<TillApp>("till-app", { api });
      const id = await pay(el, api);
      closeBy[way](el);
      await flush(el);
      expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith(id, OWED_PRINT);
      expect(documents(el)).toBeNull();
    },
  );

  it.each([
    ["unreachable", new TypeError("Failed to fetch"), { errorType: "TypeError" }],
    ["refused", { code: "storage.disk_full", status: 507 }, { code: "storage.disk_full" }],
    ["thrown without a name", "boom", { errorType: "Unknown" }],
  ])(
    "closes, and throws nothing, when the request for the original is %s",
    async (_how, failure, fields) => {
      const api = closingApi({ printReceipt: vi.fn().mockRejectedValue(failure) });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      const id = await pay(el, api);
      const record = vi.spyOn(diag, "record");
      closeBy.Done(el);
      await flush(el);
      expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith(id, OWED_PRINT);
      expect(documents(el)).toBeNull();
      expect(record).toHaveBeenCalledWith("warn", "receipt.owed_request_failed", fields);
      record.mockRestore();
    },
  );

  it("asks for nothing on a device that may not print receipts", async () => {
    const api = closingApi({
      getTill: vi.fn().mockResolvedValue({ ...till, capabilities: ["take-cash"] }),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await pay(el, api);
    closeBy.Done(el);
    await flush(el);
    expect(documents(el)).toBeNull();
    expect(api.printReceipt).not.toHaveBeenCalled();
  });
});

describe("a receipt the box refuses to print as its window closes", () => {
  const refusingApi = (over = {}) =>
    closingApi({
      recordSale: vi.fn().mockResolvedValue({ ...invoiceOf("1.50"), orderLabel: null }),
      printReceipt: vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 }),
      ...over,
    });
  const SAID = "4 · Bill 1: Receipt could not print.";

  it.each([
    ["Back to the table", (el: TillApp) => payAtTable(el), SAID],
    ["Done at the Counter", payAtCounter, "No. 7: Receipt could not print."],
  ])("is said after %s, on the screen that leads to", async (_, pay, words) => {
    const counter = { ...heldSummary, label: null, orderNumber: 7, partyId: null, tableLabel: "4" };
    const sold = () => vi.mocked(api.recordSale).mock.calls.map((call) => call[2] as string);
    const api: TillApi = refusingApi({
      listWorkingOrders: async () => sold().map((id) => ({ ...counter, id })),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await pay(el, api);
    closeBy.Done(el);
    await expect.poll(() => documents(el)).toBeNull();
    await flush(el, 8);
    expect(appRefusals(el).map((line) => line.textContent!.trim())).toEqual([words]);
  });

  it("stays while tables are changed, until its close button ends it", async () => {
    const { el } = await mountWidget<TillApp>("till-app", { api: refusingApi() });
    await payAtTable(el);
    closeBy.Done(el);
    const toFloor = () => emit(shell(el), "screen-select", { screen: "floor" });
    const boxes = () =>
      drawn(el.shadowRoot!, "wt-banner.error").filter((box) => box.checkVisibility());
    toFloor();
    await expect.poll(() => boxes().map((box) => box.textContent!.trim())).toEqual([SAID]);
    emit(floor(el), "open-table", { tableId: "t4", seated: true });
    await expect.poll(() => tableOrder(el)?.checkVisibility()).toBe(true);
    await flush(el, 8);
    toFloor();
    await expect.poll(() => boxes()).toHaveLength(1);
    await page.getByRole("button", { name: "Close message" }).click();
    await expect.poll(() => boxes()).toEqual([]);
    expect(appRefusals(el)).toEqual([]);
  });

  it.each([
    [null, true, SAID],
    ["Ana", true, "Ana · Bill 1: Receipt could not print."],
    ["Ana", false, "4, 6 · Bill 1: Receipt could not print."],
  ])("names a late-settled bill of party %s, still seated: %s", async (name, stays, words) => {
    let seated = true;
    const [tip, bills] = [deferred<BillBalance>(), deferred<PartyBill[]>()];
    const row = { ...heldSummary, id: "wo-4", partyId: "v1", tableLabel: "4, 6", billNumber: 1 };
    const next = {
      ...heldTable({ id: "v2", tableIds: ["t5"] }),
      id: "t5",
      label: "5",
      shortName: "5",
    };
    const over = {
      listWorkingOrders: async () => [row],
      getTablesState: async () => (seated ? [heldTable({ name }), next] : [next]),
      getPartyBills: async (id: string) => (id === "v1" ? [billOf()] : bills.promise),
      keepOverpaidAsTip: () => tip.promise,
    };
    const { el } = await mountWidget<TillApp>("till-app", { api: refusingApi(over) });
    emit(await openTable(el), "keep-as-tip", { overpaid: "1.00" });
    seated = stays;
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el, 8);
    emit(floor(el), "open-table", { tableId: "t5", seated: true });
    await flush(el, 8);
    tip.resolve(balanceOf({ status: "settled" }));
    await flush(el, 8);
    bills.resolve([billOf({ workingOrderId: "wo-5", partyId: "v2" })]);
    const said = () => appRefusals(el).map((line) => line.textContent!.trim());
    await expect.poll(said).toEqual([words]);
  });

  it("is gone for the next person to sign in", async () => {
    const { el } = await mountWidget<TillApp>("till-app", { api: refusingApi() });
    await payAtTable(el);
    closeBy.Done(el);
    await expect.poll(() => appRefusals(el)).toHaveLength(1);
    emit(shell(el), "logout");
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p2", displayName: "Sam", permissions: [] });
    await flush(el, 8);
    expect(appRefusals(el)).toEqual([]);
  });
});

it("sends nothing and keeps the window when staff keep the basket, and sends once they discard it", async () => {
  const api = closingApi();
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const id = await payAtCounter(el, api);
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  counter.store.addProduct(coffee, "1");
  await el.updateComplete;
  closeBy.Done(el);
  await flush(el);
  const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  expect(question.open).toBe(true);
  await question.updateComplete;
  question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await flush(el);
  expect(documents(el)).not.toBeNull();
  expect(api.printReceipt).not.toHaveBeenCalled();

  closeBy.Done(el);
  await flush(el);
  await vi.waitFor(() => expect(question.open).toBe(true));
  await question.updateComplete;
  question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await flush(el);
  expect(documents(el)).toBeNull();
  expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith(id, OWED_PRINT);
});

const signOutBy = {
  "signing out": async (el: TillApp) => {
    emit(shell(el), "logout");
    await flush(el);
  },
  "the idle time passing": async (el: TillApp) => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    try {
      emit(el, "pointerdown");
      await vi.advanceTimersByTimeAsync(300_000);
    } finally {
      vi.useRealTimers();
    }
    await flush(el);
  },
};

const signedInName = (el: TillApp) => (el as unknown as { operatorName: string }).operatorName;

it("keeps an office invoice hold visible on the PIN screen after the document window closes", async () => {
  let notices: NonNullable<DeviceEquipmentRead["notices"]> = [
    {
      owner: "office-invoices",
      key: "back-office:held",
      code: "invoice_delivery.office_print",
      severity: "warning",
      params: { printer: "Back office", reason: "held", hold: "paper_out" },
    },
  ];
  const equipment = vi.fn().mockImplementation(async () => ({ roles: [], readers: [], notices }));
  const api = closingApi({
    getTill: vi.fn().mockResolvedValue({ ...till, inactivityTimeoutSeconds: 300 }),
    getDeviceEquipment: equipment,
    printReceipt: vi.fn().mockResolvedValue(undefined),
  });
  const el = await mountForSignOut(api);
  await payAtCounter(el, api);
  vi.useFakeTimers({
    toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  try {
    emit(el, "pointerdown");
    await vi.advanceTimersByTimeAsync(315_000);
    await el.updateComplete;
    expect(documents(el)).toBeNull();
    const notice = () => lock(el).shadowRoot!.querySelector("[data-office-invoice-notice]");
    expect(notice()?.textContent ?? "").toContain("Back office is out of paper.");

    notices = [];
    await vi.advanceTimersByTimeAsync(15_000);
    await el.updateComplete;
    expect(notice()).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

function samSigningInApi(overrides: Record<string, unknown>): TillApi {
  // The screen remembers the last person to sign in, and would skip the roster.
  localStorage.clear();
  return closingApi({
    listStaff: vi.fn().mockResolvedValue([
      { personId: "p1", displayName: "Ana" },
      { personId: "p2", displayName: "Sam" },
    ]),
    login: vi.fn((personId: string) =>
      Promise.resolve({ personId, permissions: [], locale: null }),
    ),
    ...overrides,
  });
}

async function keyIn(el: TillApp, personId: string, pin: string): Promise<void> {
  const signingIn = lock(el);
  await signingIn.updateComplete;
  signingIn.shadowRoot!.querySelector<HTMLElement>(`[data-person="${personId}"]`)!.click();
  await signingIn.updateComplete;
  emit(signingIn.shadowRoot!.querySelector("till-numeric-pad")!, "wt-change", { value: pin });
  await signingIn.updateComplete;
  signingIn.shadowRoot!.querySelector<HTMLElement>(".submit")!.click();
}

const keyInSam = (el: TillApp) => keyIn(el, "p2", "5555");

async function mountForSignOut(api: TillApi): Promise<TillApp> {
  const { el } = await mountWidget<TillApp>("till-app", {
    api,
    sessionActivity: new SessionActivity(),
  });
  return el;
}

describe.each(Object.keys(signOutBy) as (keyof typeof signOutBy)[])(
  "%s with the documents window",
  (way) => {
    const idle = { ...till, inactivityTimeoutSeconds: 300 };

    it("open asks once for the original if it is still owed, before ending the session", async () => {
      const api = closingApi({
        getTill: vi.fn().mockResolvedValue(idle),
        printReceipt: vi.fn().mockResolvedValue(undefined),
      });
      const el = await mountForSignOut(api);
      await payAtTable(el);
      await signOutBy[way](el);
      expect(lock(el)).not.toBeNull();
      expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-4", OWED_PRINT);
      expect(vi.mocked(api.printReceipt).mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(api.logout).mock.invocationCallOrder[0]!,
      );
    });

    it("open ends the session only once the request for the original has its answer", async () => {
      let answer!: () => void;
      const api = closingApi({
        getTill: vi.fn().mockResolvedValue(idle),
        printReceipt: vi.fn(() => new Promise<void>((resolve) => (answer = resolve))),
      });
      const el = await mountForSignOut(api);
      await payAtTable(el);
      await signOutBy[way](el);
      await flush(el);
      expect(lock(el)).not.toBeNull();
      expect(api.printReceipt).toHaveBeenCalledOnce();
      expect(api.logout).not.toHaveBeenCalled();
      answer();
      await flush(el);
      expect(api.logout).toHaveBeenCalledOnce();
    });

    it("open ends the session after a few seconds when the request for the original has no answer", async () => {
      const api = closingApi({ getTill: vi.fn().mockResolvedValue(idle) });
      const el = await mountForSignOut(api);
      await payAtTable(el);
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
      try {
        if (way === "signing out") emit(shell(el), "logout");
        else {
          emit(el, "pointerdown");
          await vi.advanceTimersByTimeAsync(300_000);
        }
        await vi.advanceTimersByTimeAsync(OWED_RECEIPT_WAIT_MS - 1);
        expect(lock(el)).not.toBeNull();
        expect(api.printReceipt).toHaveBeenCalledOnce();
        expect(api.logout).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
      } finally {
        vi.useRealTimers();
      }
      await flush(el);
      expect(api.logout).toHaveBeenCalledOnce();
    });

    it("open, with the next person signing in during the wait, ends the session before the new one starts", async () => {
      let answerReceipt!: () => void;
      let answerSignOut!: () => void;
      const api = samSigningInApi({
        getTill: vi.fn().mockResolvedValue(idle),
        printReceipt: vi.fn(() => new Promise<void>((resolve) => (answerReceipt = resolve))),
        logout: vi.fn(() => new Promise<void>((resolve) => (answerSignOut = resolve))),
      });
      const el = await mountForSignOut(api);
      await payAtTable(el);
      await signOutBy[way](el);
      await keyInSam(el);
      await flush(el);
      expect(api.login).not.toHaveBeenCalled();
      expect(api.logout).not.toHaveBeenCalled();

      answerReceipt();
      await flush(el);
      expect(api.logout).toHaveBeenCalledOnce();
      expect(api.login).not.toHaveBeenCalled();

      answerSignOut();
      await flush(el);
      expect(api.login).toHaveBeenCalledExactlyOnceWith("p2", "5555");
      expect(api.logout).toHaveBeenCalledOnce();
      await vi.waitFor(() => expect(signedInName(el)).toBe("Sam"));
      expect(api.logout).toHaveBeenCalledOnce();
    });

    it("open, with Cancel pressed while the sign-in waits, sends only the next person's sign-in", async () => {
      let answerReceipt!: () => void;
      const api = samSigningInApi({
        getTill: vi.fn().mockResolvedValue(idle),
        printReceipt: vi.fn(() => new Promise<void>((resolve) => (answerReceipt = resolve))),
      });
      const el = await mountForSignOut(api);
      await payAtTable(el);
      await signOutBy[way](el);
      await keyInSam(el);
      await flush(el);
      lock(el).shadowRoot!.querySelector<HTMLElement>(".cancel")!.click();
      answerReceipt();
      await flush(el);
      expect(api.logout).toHaveBeenCalledOnce();
      expect(api.login).not.toHaveBeenCalled();

      await keyIn(el, "p1", "1111");
      await vi.waitFor(() => expect(signedInName(el)).toBe("Ana"));
      expect(vi.mocked(api.login).mock.calls).toEqual([["p1", "1111"]]);
    });

    it("open lets the next person sign in a few seconds after a sign-out the server does not answer", async () => {
      const api = samSigningInApi({
        getTill: vi.fn().mockResolvedValue(idle),
        printReceipt: vi.fn().mockResolvedValue(undefined),
        logout: vi.fn(() => new Promise<never>(() => {})),
      });
      const el = await mountForSignOut(api);
      await payAtTable(el);
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
      try {
        if (way === "signing out") emit(shell(el), "logout");
        else {
          emit(el, "pointerdown");
          await vi.advanceTimersByTimeAsync(300_000);
        }
        await vi.advanceTimersByTimeAsync(0);
        expect(api.logout).toHaveBeenCalledOnce();
        await keyInSam(el);
        await vi.advanceTimersByTimeAsync(SIGN_OUT_ANSWER_WAIT_MS - 1);
        expect(api.login).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(api.login).toHaveBeenCalledExactlyOnceWith("p2", "5555");
      } finally {
        vi.useRealTimers();
      }
      await vi.waitFor(() => expect(signedInName(el)).toBe("Sam"));
    });

    it("closed, with a sign-out the server does not answer, lets the next person sign in at once", async () => {
      const api = samSigningInApi({
        getTill: vi.fn().mockResolvedValue(idle),
        logout: vi.fn(() => new Promise<never>(() => {})),
      });
      const el = await mountForSignOut(api);
      await openTable(el);
      await signOutBy[way](el);
      expect(api.logout).toHaveBeenCalledOnce();
      await keyInSam(el);
      await flush(el);
      expect(api.login).toHaveBeenCalledExactlyOnceWith("p2", "5555");
      expect(api.printReceipt).not.toHaveBeenCalled();
    });

    it("closed asks for nothing", async () => {
      const api = closingApi({ getTill: vi.fn().mockResolvedValue(idle) });
      const el = await mountForSignOut(api);
      await openTable(el);
      await signOutBy[way](el);
      expect(lock(el)).not.toBeNull();
      expect(api.logout).toHaveBeenCalled();
      expect(api.printReceipt).not.toHaveBeenCalled();
    });

    it("open asks for nothing on a device that may not print receipts", async () => {
      const api = closingApi({
        getTill: vi.fn().mockResolvedValue({ ...idle, capabilities: ["take-cash"] }),
      });
      const el = await mountForSignOut(api);
      await payAtTable(el);
      await signOutBy[way](el);
      expect(lock(el)).not.toBeNull();
      expect(api.logout).toHaveBeenCalled();
      expect(api.printReceipt).not.toHaveBeenCalled();
    });
  },
);

const fullSale = {
  ...invoiceOf("1.50"),
  invoiceType: "F1" as const,
  recipient: {
    legalName: "Harbour Ltd",
    taxId: "B12345678",
    address: "1 Harbour Road",
    countryCode: "ES",
  },
};

async function documentsAfter(sale: ReturnType<typeof invoiceOf>) {
  const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
  const office = equipmentItem("office", "Office", { kind: "a4" });
  const getDeviceEquipment = vi.fn().mockResolvedValue({
    roles: [roleOf("receipt", bar, [bar]), roleOf("invoice", office, [office])],
    readers: [],
  });
  const api = closingApi({ recordSale: vi.fn().mockResolvedValue(sale), getDeviceEquipment });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await payAtCounter(el, api);
  await flush(el);
  const dialog = documents(el)!;
  await dialog.updateComplete;
  return { shown: dialog.shadowRoot!, reads: getDeviceEquipment.mock.calls.length };
}

it("opens a full-invoice counter sale's documents window on Full invoice with the invoice printer", async () => {
  const { shown } = await documentsAfter(fullSale);
  expect(
    segmentedButton(shown, "[data-settlement-choice]", "invoice")!.getAttribute("aria-checked"),
  ).toBe("true");
  expect(shown.textContent).toContain("Harbour Ltd");
  const printer = shown.querySelector("[data-test=invoice-printer-toggle]")!.textContent!;
  expect(printer).toContain("Office");
  expect(printer).not.toContain("Bar");
});

it("reads the device's printers no more often for a full-invoice sale than for a simplified one", async () => {
  const simplified = await documentsAfter({ ...invoiceOf("1.50"), invoiceType: "F2" });
  cleanupWidgets();
  const full = await documentsAfter(fullSale);
  expect(full.reads).toBe(simplified.reads);
});
