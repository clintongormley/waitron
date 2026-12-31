import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TillApp } from "./till-app.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import {
  emit,
  flush,
  invoiceOf,
  openTable,
  resetBillPayDrafts,
  shell,
  stubApi,
  till,
} from "../test/bill-pay-app.js";
import { transactionRow } from "../test/find-bill-fixtures.js";

const originalLocale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const cash = {
  tenderId: "11111111-1111-4111-8111-111111111111",
  method: "cash",
  last4: null,
  appliedRemaining: "30.00",
  tipRemaining: "0.00",
  pendingRefundId: null,
  manual: false,
};

const takesOrders = [...till.capabilities, "take-orders" as const];

async function openReceipt(
  previewFullInvoice: ReturnType<typeof vi.fn>,
  capabilities: typeof till.capabilities = takesOrders,
  receipt: object = { ...invoiceOf("120.00"), invoiceType: "F2" },
  workingOrderId: string | null = "wo-4",
) {
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({ ...till, capabilities }),
    getTransactionReceipt: vi.fn().mockResolvedValue(receipt),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    getRefundableTenders: vi.fn().mockResolvedValue([cash]),
    previewFullInvoice,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  emit(shell(el), "find-bill");
  await flush(el);
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-transaction-open", {
    row: transactionRow({ saleId: "receipt-1", workingOrderId }),
  });
  await flush(el);
  const ticket = el.shadowRoot!.querySelector("till-ticket-view")!;
  const offer = () => ticket.shadowRoot!.querySelector("till-receipt-full-invoice");
  return { api, el, ticket, offer };
}

it("opens the full invoice a past receipt became, with no working order", async () => {
  const previewFullInvoice = vi.fn().mockRejectedValue({
    code: "sale.reissue_not_admitted",
    reason: "already_reissued",
    invoiceSaleId: "invoice-9",
    status: 409,
  });
  const { api, el, offer } = await openReceipt(previewFullInvoice);
  await vi.waitFor(() =>
    expect(offer()!.shadowRoot!.querySelector("[data-full-invoice-show]")).not.toBeNull(),
  );
  expect(api.getReceiptPrintStatus).toHaveBeenCalledExactlyOnceWith("wo-4");
  offer()!.shadowRoot!.querySelector<HTMLElement>("[data-full-invoice-show]")!.click();
  await flush(el);
  await vi.waitFor(() =>
    expect(api.getTransactionReceipt).toHaveBeenLastCalledWith("invoice-9", expect.anything()),
  );
  await flush(el);
  expect(el.shadowRoot!.querySelector("till-ticket-view")!.saleId).toBe("invoice-9");
  expect(api.getReceiptPrintStatus).toHaveBeenCalledOnce();
});

it("asks nothing where this device or person may not take orders", async () => {
  const previewFullInvoice = vi.fn();
  const { el, ticket, offer } = await openReceipt(previewFullInvoice, till.capabilities);
  await flush(el);
  await ticket.updateComplete;
  expect(previewFullInvoice).not.toHaveBeenCalled();
  expect(offer()?.shadowRoot!.querySelector("wt-button") ?? null).toBeNull();
});

it("reads the preview again after Refund closes", async () => {
  const previewFullInvoice = vi.fn().mockResolvedValue({
    number: "F/0012",
    total: "120.00",
    lines: [],
    operationDay: "2026-10-15",
  });
  const { el, ticket } = await openReceipt(previewFullInvoice);
  await vi.waitFor(() => expect(previewFullInvoice).toHaveBeenCalledWith("receipt-1"));
  await vi.waitFor(() =>
    expect(ticket.shadowRoot!.querySelector("[data-give-back]")).not.toBeNull(),
  );
  ticket.shadowRoot!.querySelector<HTMLElement>("[data-give-back]")!.click();
  await flush(el);
  const giving = el.shadowRoot!.querySelector("till-give-back-dialog")!;
  expect(previewFullInvoice).toHaveBeenCalledOnce();
  emit(giving, "give-back-close");
  await flush(el);
  expect(previewFullInvoice).toHaveBeenCalledTimes(2);
});

it.each([
  ["a corrected receipt", { invoiceType: "R5", billId: "wo-4" }],
  ["a first receipt opened without its bill", { invoiceType: "F2", workingOrderId: "wo-4" }],
])("offers the delivery choices of its bill when pressed on %s", async (_name, over) => {
  const previewFullInvoice = vi.fn().mockResolvedValue({
    number: "A/1",
    total: "8.00",
    lines: [],
    operationDay: "2026-10-15",
  });
  const receipt = { ...invoiceOf("8.00"), ...over };
  const { api, el, offer } = await openReceipt(previewFullInvoice, takesOrders, receipt, null);
  const make = () => offer()?.shadowRoot!.querySelector<HTMLElement>("[data-full-invoice-make]");
  await vi.waitFor(() => expect(make()).toBeTruthy());
  expect(api.getInvoiceDeliveryOptions).not.toHaveBeenCalled();
  make()!.click();
  await flush(el);
  expect(api.getInvoiceDeliveryOptions).toHaveBeenCalledExactlyOnceWith("wo-4", expect.anything());
});
