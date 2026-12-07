import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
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
import { changeView } from "../test/customer-change-screen.js";
import { setLocale } from "./i18n/t.js";

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

/** Opens the full invoice FF-0007 from Find a bill, its latest version being the corrective R/1. */
async function openInvoice(capabilities: string[]) {
  const readCustomerChange = vi.fn().mockResolvedValue(changeView({ latestNumber: "R/1" }));
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({ ...till, capabilities }),
    getTransactionReceipt: vi
      .fn()
      .mockResolvedValue({ ...invoiceOf("120.00"), invoiceNumber: "FF-0007", invoiceType: "F1" }),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    getRefundableTenders: vi.fn().mockResolvedValue([]),
    readCustomerChange,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  emit(shell(el), "find-bill");
  await flush(el);
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-transaction-open", {
    row: transactionRow({ saleId: "invoice-7", workingOrderId: "wo-4" }),
  });
  await flush(el);
  const ticket = () => el.shadowRoot!.querySelector("till-ticket-view")!;
  await vi.waitFor(() => expect(ticket()?.saleId).toBe("invoice-7"));
  const tile = () =>
    ticket()
      .shadowRoot!.querySelector("till-receipt-customer-change")
      ?.shadowRoot?.querySelector<HTMLElement>("[data-customer-change]") ?? null;
  return { el, tile, readCustomerChange };
}

describe("Change customer from Find a bill", () => {
  it("offers it on a past full invoice and opens the screen, Back naming the ticket", async () => {
    const { el, tile, readCustomerChange } = await openInvoice([
      ...till.capabilities,
      "take-orders",
    ]);
    await vi.waitFor(() => expect(tile()).not.toBeNull());
    expect(readCustomerChange).toHaveBeenCalledWith("invoice-7");
    tile()!.click();
    await flush(el);
    const screen = el.shadowRoot!.querySelector("till-customer-change-screen")!;
    expect(screen).not.toBeNull();
    expect(screen.change.saleId).toBe("invoice-7");
    expect(screen.backLabel).toBe("FF-0007");
  });

  it("offers nothing on a till that does not take orders", async () => {
    const { el, tile, readCustomerChange } = await openInvoice([...till.capabilities]);
    await flush(el);
    expect(tile()).toBeNull();
    expect(readCustomerChange).not.toHaveBeenCalled();
  });

  it("shows the end line on the invoice it opens again once the change is filed", async () => {
    const { el, tile } = await openInvoice([...till.capabilities, "take-orders"]);
    await vi.waitFor(() => expect(tile()).not.toBeNull());
    tile()!.click();
    await flush(el);
    el.shadowRoot!.querySelector("till-customer-change-screen")!.dispatchEvent(
      new CustomEvent("customer-change-done", {
        detail: {
          kind: "details",
          corrective: { number: "R/2", customer: "Acme Catering SL", sent: null },
        },
      }),
    );
    const line = () =>
      el
        .shadowRoot!.querySelector("till-ticket-view")
        ?.shadowRoot!.querySelector("[data-full-invoice-line]")
        ?.textContent?.trim();
    await vi.waitFor(() =>
      expect(line()).toBe("Corrective invoice R/2 for Acme Catering SL has been issued."),
    );
  });
});
