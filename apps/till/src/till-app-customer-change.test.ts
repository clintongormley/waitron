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
async function openInvoice(
  capabilities: string[],
  getTransactionReceipt = vi
    .fn()
    .mockResolvedValue({ ...invoiceOf("120.00"), invoiceNumber: "FF-0007", invoiceType: "F1" }),
) {
  const readCustomerChange = vi.fn().mockResolvedValue(changeView({ latestNumber: "R/1" }));
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({ ...till, capabilities }),
    getTransactionReceipt,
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
  return { el, tile, ticket, readCustomerChange };
}

const moved = {
  kind: "reissued",
  corrective: { number: "R/2", customer: "Acme SL", sent: null },
  invoice: { saleId: "invoice-8", number: "FF-0008", customer: "Other SL", sent: null },
};

const endLine = (el: TillApp) =>
  el
    .shadowRoot!.querySelector("till-ticket-view")
    ?.shadowRoot!.querySelector("[data-full-invoice-line]")
    ?.textContent?.trim();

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
    const ticket = el.shadowRoot!.querySelector("till-ticket-view")!;
    await vi.waitFor(() =>
      expect(ticket.shadowRoot!.activeElement?.hasAttribute("data-full-invoice-line")).toBe(true),
    );
  });

  it("draws a send that failed as the red refusal line, which takes focus", async () => {
    const { el, tile } = await openInvoice([...till.capabilities, "take-orders"]);
    await vi.waitFor(() => expect(tile()).not.toBeNull());
    tile()!.click();
    await flush(el);
    const failed = {
      id: "delivery-1",
      medium: "email",
      designation: "original",
      status: "failed",
      invoiceRecipientEmail: "billing@acme.test",
    };
    el.shadowRoot!.querySelector("till-customer-change-screen")!.dispatchEvent(
      new CustomEvent("customer-change-done", {
        detail: {
          kind: "details",
          corrective: { number: "R/2", customer: "Acme Catering SL", sent: failed },
        },
      }),
    );
    const ticket = () => el.shadowRoot!.querySelector("till-ticket-view")!;
    await vi.waitFor(() =>
      expect(endLine(el)).toBe(
        "Corrective invoice R/2 for Acme Catering SL has been issued but could not be sent.",
      ),
    );
    const line = ticket().shadowRoot!.querySelector("[data-full-invoice-line]")!;
    expect(line.classList.contains("full-invoice-line")).toBe(false);
    const message = line.querySelector(".form-message")!;
    expect(message.getAttribute("role")).toBe("alert");
    const danger = document.createElement("span");
    danger.style.color = "var(--wt-color-danger)";
    ticket().shadowRoot!.append(danger);
    expect(getComputedStyle(message).color).toBe(getComputedStyle(danger).color);
    danger.remove();
    await vi.waitFor(() => expect(ticket().shadowRoot!.activeElement).toBe(line));
  });

  it("opens the new invoice after a move, with the end line on it", async () => {
    const receipt = vi.fn((saleId: string) =>
      Promise.resolve({
        ...invoiceOf("120.00"),
        invoiceNumber: saleId === "invoice-8" ? "FF-0008" : "FF-0007",
        invoiceType: "F1",
      }),
    );
    const { el, tile, ticket } = await openInvoice([...till.capabilities, "take-orders"], receipt);
    await vi.waitFor(() => expect(tile()).not.toBeNull());
    tile()!.click();
    await flush(el);
    el.shadowRoot!.querySelector("till-customer-change-screen")!.dispatchEvent(
      new CustomEvent("customer-change-done", { detail: moved }),
    );
    await vi.waitFor(() => expect(ticket()?.saleId).toBe("invoice-8"));
    await vi.waitFor(() =>
      expect(endLine(el)).toBe(
        "Invoice FF-0008 for Other SL has been issued. Corrective invoice R/2 cancels R/1.",
      ),
    );
    const line = el
      .shadowRoot!.querySelector("till-ticket-view")!
      .shadowRoot!.querySelector("[data-full-invoice-line]")!;
    const unbroken = [...line.querySelectorAll("*")]
      .filter((part) => getComputedStyle(part).whiteSpace === "nowrap")
      .map((part) => part.textContent);
    expect(unbroken).toEqual(["FF-0008", "R/2", "R/1"]);
  });

  it("puts the end line over the old ticket when the new invoice cannot be read, and reads its offer again", async () => {
    const receipt = vi.fn((saleId: string) =>
      saleId === "invoice-8"
        ? Promise.reject(new TypeError("Failed to fetch"))
        : Promise.resolve({ ...invoiceOf("120.00"), invoiceNumber: "FF-0007", invoiceType: "F1" }),
    );
    const { el, tile, ticket, readCustomerChange } = await openInvoice(
      [...till.capabilities, "take-orders"],
      receipt,
    );
    await vi.waitFor(() => expect(tile()).not.toBeNull());
    readCustomerChange.mockResolvedValue(changeView({ latestNumber: "R/2", offered: false }));
    tile()!.click();
    await flush(el);
    el.shadowRoot!.querySelector("till-customer-change-screen")!.dispatchEvent(
      new CustomEvent("customer-change-done", { detail: moved }),
    );
    await vi.waitFor(() => expect(receipt).toHaveBeenCalledWith("invoice-8", expect.anything()));
    await vi.waitFor(() =>
      expect(endLine(el)).toBe(
        "Invoice FF-0008 for Other SL has been issued. Corrective invoice R/2 cancels R/1.",
      ),
    );
    expect(ticket()?.saleId).toBe("invoice-7");
    await vi.waitFor(() => expect(tile()).toBeNull());
    expect(readCustomerChange).toHaveBeenCalledTimes(2);
  });
});
