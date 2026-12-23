import { diag } from "../diagnostics.js";
import { afterEach, expect, it, vi } from "vitest";
import { LitElement } from "lit";
import type { TillApi } from "../api/client.js";
import type { TillSaleResult } from "../api/payments-api.js";
import { codeMessage } from "../i18n/codes.js";
import { deferred } from "../../test/clock-app.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { TillDocumentDelivery, type HistoricalReceipt } from "./till-document-delivery.js";

class DeliveryHost extends LitElement {}
customElements.define("test-print-again-delivery-host", DeliveryHost);
afterEach(cleanupWidgets);

/** An orderless simplified receipt found from Find a bill: its copy goes by the transaction route,
 * outside the delivery section's own checks. */
async function foundReceipt() {
  const { el: host } = await mountWidget<DeliveryHost>("test-print-again-delivery-host", {});
  const screen: { receipt: HistoricalReceipt | null; session: number } = {
    receipt: { kind: "invoice", saleId: "sale-1", workingOrderId: null, returnTo: "find-bill" },
    session: 1,
  };
  const answer = deferred<void>();
  const reprintTransaction = vi.fn(() => answer.promise);
  const callbacks = {
    api: () => ({ reprintTransaction }) as unknown as TillApi,
    operatorSession: () => screen.session,
    result: () => ({ invoiceType: "F2" }) as TillSaleResult,
    orderId: () => undefined,
    historicalReceipt: () => screen.receipt,
  } as unknown as ConstructorParameters<typeof TillDocumentDelivery>[1];
  const delivery = new TillDocumentDelivery(host, callbacks);
  return { host, screen, answer, reprintTransaction, delivery };
}

type Found = Awaited<ReturnType<typeof foundReceipt>>;

const refused = { code: "receipt.printer_unavailable", status: 409 };

it("words a copy's refusal while the same receipt and person are on screen", async () => {
  const { answer, reprintTransaction, delivery } = await foundReceipt();
  const words = delivery.printAgain({ printerId: "bar", whole: false }, false);
  answer.reject(refused);
  expect(await words).toBe(codeMessage("receipt.printer_unavailable"));
  expect(reprintTransaction).toHaveBeenCalledExactlyOnceWith("sale-1", undefined, "bar");
});

it.each([
  [
    "another receipt is opened",
    ({ screen }: Found) => {
      screen.receipt = { ...screen.receipt!, saleId: "sale-2" } as HistoricalReceipt;
    },
  ],
  [
    "another person signs in",
    ({ screen }: Found) => {
      screen.session = 2;
    },
  ],
  ["the screen is gone", ({ host }: Found) => host.remove()],
])("answers nothing for a copy refused after %s", async (_, change) => {
  const found = await foundReceipt();
  const words = found.delivery.printAgain({ printerId: "bar", whole: false }, false);
  change(found);
  found.answer.reject(refused);
  expect(await words).toBeUndefined();
});

/** A ticket open on a corrective invoice, or on a bill whose receipt failed to print. */
async function openTicket(result: Partial<TillSaleResult>, api: Record<string, unknown>) {
  const { el: host } = await mountWidget<DeliveryHost>("test-print-again-delivery-host", {});
  const saved = vi.fn();
  const callbacks = {
    api: () => ({
      getTransactionReceiptPrint: async () => ({ status: "not_queued" }),
      getTransactionDeliveries: async () => null,
      getReceiptPrintStatus: async () => ({ status: "failed", canRetry: true }),
      getReceiptEmailDeliveries: async () => null,
      ...api,
    }),
    operatorSession: () => 1,
    result: () => result,
    orderId: () => "bill-1",
    historicalReceipt: () =>
      result.invoiceType === "F2"
        ? null
        : { kind: "invoice", saleId: "sale-1", workingOrderId: null, returnTo: "find-bill" },
    billRefundAcknowledgment: () => refund.shown,
    setBillRefundAcknowledgment: saved,
    settlementOpen: () => true,
    mayPrintReceipt: () => true,
    live: () => undefined,
    reportError: vi.fn(),
  } as unknown as ConstructorParameters<typeof TillDocumentDelivery>[1];
  const refund = { shown: { refund: { id: "refund-1" }, printQueued: false } as object | null };
  const delivery = new TillDocumentDelivery(host, callbacks);
  delivery.showTicket(false);
  return { delivery, refund, saved };
}

it("prints a corrective invoice's original, and words the refusal as the original's", async () => {
  const reprintTransaction = vi.fn().mockRejectedValue({ code: "receipt.no_printer" });
  const { delivery } = await openTicket({ invoiceType: "R1" }, { reprintTransaction });
  await delivery.onPrintReceipt();
  expect(reprintTransaction).toHaveBeenCalledExactlyOnceWith("sale-1");
  expect(delivery.view.invoiceDeliveryRefusal).toEqual({
    code: "invoice_delivery.receipt_unavailable",
  });
});

it("a failed print status read arriving late marks nothing on the next ticket", async () => {
  const answer = deferred<never>();
  const getReceiptPrintStatus = vi.fn(() => answer.promise);
  const { delivery } = await openTicket({ invoiceType: "F2" }, { getReceiptPrintStatus });
  const read = delivery.refreshReceiptPrint();
  expect(getReceiptPrintStatus).toHaveBeenCalledOnce();
  delivery.showTicket(false);
  answer.reject(refused);
  await read;
  expect(delivery.view.originalReceiptReadFailed).toBe(false);
});

it("a retried receipt answered late leaves the next ticket's print status alone", async () => {
  const answer = deferred<void>();
  const retryReceipt = vi.fn(() => answer.promise);
  const { delivery } = await openTicket({ invoiceType: "F2" }, { retryReceipt });
  await delivery.refreshReceiptPrint();
  const retry = delivery.onPrintReceipt(true);
  expect(retryReceipt).toHaveBeenCalledOnce();
  delivery.showTicket(true);
  await delivery.refreshReceiptPrint();
  answer.resolve();
  await retry;
  expect(delivery.view.originalReceiptPrint?.status).toBe("failed");
  expect(delivery.view.originalReceiptAvailable).toBe(true);
});

it("a refund receipt printed late does not bring its closed window back", async () => {
  const answer = deferred<void>();
  const reprintTenderRefund = vi.fn(() => answer.promise);
  const { delivery, refund, saved } = await openTicket(
    { invoiceType: "F2" },
    { reprintTenderRefund },
  );
  const print = delivery.sendRefundReprint("refund-1");
  expect(reprintTenderRefund).toHaveBeenCalledOnce();
  refund.shown = null;
  answer.resolve();
  await print;
  expect(saved).not.toHaveBeenCalled();
});

it("records a refused email after leaving Pay without recording the address", async () => {
  const failure = { code: "invoice_delivery.email_unavailable" };
  const { delivery } = await openTicket(
    { invoiceType: "F2" },
    { requestEmailDelivery: vi.fn().mockRejectedValue(failure) },
  );
  delivery.payEmail.set("bill-1", "ana@example.org", 1);
  const record = vi.spyOn(diag, "record");
  try {
    await delivery.printOwedReceipt("bill-1");
    expect(record).toHaveBeenCalledWith("warn", "receipt.owed_request_failed", failure);
  } finally {
    record.mockRestore();
  }
});
