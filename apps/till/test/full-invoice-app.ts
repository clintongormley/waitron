import { expect, vi } from "vitest";
import type { TillApp } from "../src/till-app.js";
import "../src/till-app.js";
import { mountWidget } from "../src/widgets/test-helpers.js";
import { emit, flush, invoiceOf, openTable, shell, stubApi, till } from "./bill-pay-app.js";
import { invoiceScreen } from "./invoice-screen.js";
import { transactionRow } from "./find-bill-fixtures.js";

/** Drives the till from Find a bill to Make it a full invoice's details over receipt-1. */

const preview = { number: "T-0007", total: "120.00", lines: [], operationDay: "2026-10-15" };
export const recipient = {
  taxId: "12345678Z",
  legalName: "Example Guest",
  address: "1 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};
export const attempt = (over: Record<string, unknown>) => ({
  id: "delivery-1",
  medium: "receipt",
  designation: "original",
  status: "queued",
  failureCode: null,
  requestedAt: "2026-11-30T10:00:00.000Z",
  at: null,
  personId: "p1",
  printerHold: null,
  lateSuccess: false,
  ...over,
});
export const made = (delivery: unknown) => ({
  invoiceSaleId: "invoice-9",
  invoiceNumber: "FF-0012",
  creditSaleId: "credit-3",
  creditNumber: "T-0008",
  delivery,
});

export async function openDetails(
  options: Record<string, unknown>,
  makeFullInvoice: ReturnType<typeof vi.fn>,
) {
  const receipt = { ...invoiceOf("120.00"), invoiceNumber: "T-0007", invoiceType: "F2" as const };
  const api = stubApi({
    getTill: vi
      .fn()
      .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-orders"] }),
    getTransactionReceipt: vi
      .fn()
      .mockImplementation(async (saleId: string) =>
        saleId === "receipt-1"
          ? receipt
          : { ...invoiceOf("120.00"), invoiceNumber: "FF-0012", invoiceType: "F1" },
      ),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    getRefundableTenders: vi.fn().mockResolvedValue([]),
    previewFullInvoice: vi.fn().mockResolvedValue(preview),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
      printers: [],
      emailAvailable: false,
      emailNeedsReceiptContact: false,
      ...options,
    }),
    makeFullInvoice,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  emit(shell(el), "find-bill");
  await flush(el);
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-transaction-open", {
    row: transactionRow({ saleId: "receipt-1", workingOrderId: "wo-4" }),
  });
  await flush(el);
  const ticket = () => el.shadowRoot!.querySelector("till-ticket-view")!;
  const offer = () => ticket().shadowRoot!.querySelector("till-receipt-full-invoice")!;
  await vi.waitFor(() =>
    expect(offer().shadowRoot!.querySelector("[data-full-invoice-make]")).not.toBeNull(),
  );
  offer().shadowRoot!.querySelector<HTMLElement>("[data-full-invoice-make]")!.click();
  await flush(el);
  await vi.waitFor(() => expect(invoiceScreen(el)).not.toBeNull());
  const form = invoiceScreen(el)!;
  await form.updateComplete;
  return { api, el, form, ticket };
}
