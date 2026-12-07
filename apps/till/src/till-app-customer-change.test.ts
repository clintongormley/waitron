import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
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
import { ACME, changeView } from "../test/customer-change-screen.js";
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

const failedDetails = {
  kind: "details",
  corrective: {
    saleId: "corrective-2",
    number: "R/2",
    customer: "Acme Catering SL",
    sent: {
      id: "delivery-1",
      medium: "email",
      designation: "original",
      status: "failed",
      invoiceRecipientEmail: "billing@acme.test",
    },
  },
};

/** The ticket's own invoice, printed: Print again offers a copy of it on the office printer. */
const printedDeliveries = {
  current: null,
  originalCompleted: true,
  originalPrinterId: "office",
  actions: {
    retryOriginal: null,
    print: { printers: [{ id: "office", name: "Office", kind: "a4" }], designation: "duplicate" },
    receiptInstead: null,
    email: null,
  },
  history: [],
};

const endLine = (el: TillApp) =>
  el
    .shadowRoot!.querySelector("till-ticket-view")
    ?.shadowRoot!.querySelector("[data-full-invoice-line]")
    ?.textContent?.trim();

/** The ticket's red refusal lines, by their words. */
const redLines = (el: TillApp) =>
  [
    ...el
      .shadowRoot!.querySelector("till-ticket-view")!
      .shadowRoot!.querySelectorAll(".form-message"),
  ].map((line) => line.textContent?.trim());

/** The end line's words in the ticket's normal text. */
const factsLine = (el: TillApp) =>
  el
    .shadowRoot!.querySelector("till-ticket-view")
    ?.shadowRoot!.querySelector("[data-full-invoice-facts]")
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

  /** Opens FF-0007, its Change customer row read by sale from `customers`, and files `detail`. */
  async function changedTo(customers: Record<string, string>, detail: unknown) {
    const receipt = vi.fn((saleId: string) =>
      Promise.resolve({
        ...invoiceOf("120.00"),
        invoiceNumber: saleId === "invoice-8" ? "FF-0008" : "FF-0007",
        invoiceType: "F1",
      }),
    );
    const opened = await openInvoice([...till.capabilities, "take-orders"], receipt);
    const named = { "invoice-7": "Acme SL" } as Record<string, string>;
    opened.readCustomerChange.mockImplementation((saleId: string) =>
      Promise.resolve(changeView({ customer: { ...ACME, legalName: named[saleId]! } })),
    );
    const hint = () => (opened.tile() as { hint?: string } | null)?.hint;
    await vi.waitFor(() => expect(hint()).toBe("Acme SL"));
    Object.assign(named, customers);
    opened.tile()!.click();
    await flush(opened.el);
    opened.el
      .shadowRoot!.querySelector("till-customer-change-screen")!
      .dispatchEvent(new CustomEvent("customer-change-done", { detail }));
    return { ...opened, hint };
  }

  it("names on Change customer the corrected customer of the invoice it opens again", async () => {
    const { hint, ticket } = await changedTo(
      { "invoice-7": "Acme Catering SL" },
      {
        kind: "details",
        corrective: { number: "R/2", customer: "Acme Catering SL", sent: null },
      },
    );
    await vi.waitFor(() => expect(hint()).toBe("Acme Catering SL"));
    expect(ticket().saleId).toBe("invoice-7");
  });

  it("names on Change customer the new invoice's own customer after a move", async () => {
    const { hint, ticket } = await changedTo({ "invoice-8": "Other Catering SL" }, moved);
    await vi.waitFor(() => expect(ticket().saleId).toBe("invoice-8"));
    await vi.waitFor(() => expect(hint()).toBe("Other Catering SL"));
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

  it("prints the ticket's own invoice, not the corrective, from Print again after the corrective could not be sent", async () => {
    const reprintTransaction = vi.fn().mockResolvedValue(undefined);
    const printTransactionInvoice = vi.fn().mockResolvedValue({});
    const { el, tile, ticket } = await openInvoice([...till.capabilities, "take-orders"]);
    Object.assign(el.api, {
      reprintTransaction,
      printTransactionInvoice,
      getTransactionReceiptPrint: vi
        .fn()
        .mockResolvedValue({ status: "done", jobId: "job-7", canRetry: false }),
      getTransactionDeliveries: vi.fn().mockResolvedValue(printedDeliveries),
    });
    await vi.waitFor(() => expect(tile()).not.toBeNull());
    tile()!.click();
    await flush(el);
    el.shadowRoot!.querySelector("till-customer-change-screen")!.dispatchEvent(
      new CustomEvent("customer-change-done", { detail: failedDetails }),
    );
    await vi.waitFor(() => expect(endLine(el)).toContain("could not be sent"));
    const control = (test: string) =>
      ticket().shadowRoot!.querySelector<HTMLElement>(`[data-test="${test}"]`);
    const press = async (test: string) => {
      await vi.waitFor(() => expect(control(test)).not.toBeNull());
      control(test)!.click();
      await flush(el);
    };
    await press("document-print-toggle");
    await press("document-invoice");
    await press("print-invoice");
    await vi.waitFor(() => expect(printTransactionInvoice).toHaveBeenCalled());
    expect(printTransactionInvoice.mock.calls.map(([saleId]) => saleId)).toEqual(["invoice-7"]);
    // The Receipt choice's copy button sends the ticket's `reprint`.
    ticket().dispatchEvent(new CustomEvent("reprint", { bubbles: true, composed: true }));
    await vi.waitFor(() => expect(reprintTransaction).toHaveBeenCalled());
    expect(reprintTransaction.mock.calls.map(([saleId]) => saleId)).toEqual(["invoice-7"]);
  });

  /** Files `detail` from the screen opened over FF-0007; the ticket and its end line's controls. */
  async function filed(detail: unknown, api: Record<string, unknown> = {}) {
    const { el, tile, ticket } = await openInvoice([...till.capabilities, "take-orders"]);
    Object.assign(el.api, api);
    await vi.waitFor(() => expect(tile()).not.toBeNull());
    tile()!.click();
    await flush(el);
    el.shadowRoot!.querySelector("till-customer-change-screen")!.dispatchEvent(
      new CustomEvent("customer-change-done", { detail }),
    );
    await vi.waitFor(() => expect(endLine(el)).toContain("could not be sent"));
    const control = (name: string) =>
      ticket().shadowRoot!.querySelector<HTMLElement>(`[data-end-line-${name}]`);
    return { el, ticket, control };
  }

  it("sends the corrective that could not be sent again from beside the end line, through Find a bill's retry", async () => {
    const retryTransactionEmail = vi.fn().mockResolvedValue({
      ...failedDetails.corrective.sent,
      id: "delivery-2",
      status: "queued",
    });
    const reprintTransaction = vi.fn();
    const { el, ticket, control } = await filed(failedDetails, {
      retryTransactionEmail,
      reprintTransaction,
    });
    expect(control("send-again")?.textContent?.trim()).toBe("Send R/2 again");

    control("send-again")!.click();

    await vi.waitFor(() =>
      expect(endLine(el)).toBe(
        "Corrective invoice R/2 for Acme Catering SL is being emailed to billing@acme.test.",
      ),
    );
    expect(retryTransactionEmail).toHaveBeenCalledExactlyOnceWith(
      "corrective-2",
      "delivery-1",
      expect.stringMatching(/^[0-9a-f-]{36}$/),
    );
    expect(reprintTransaction).not.toHaveBeenCalled();
    expect(control("send-again")).toBeNull();
    expect(control("print")).toBeNull();
    await vi.waitFor(() =>
      expect(ticket().shadowRoot!.activeElement?.hasAttribute("data-full-invoice-line")).toBe(true),
    );
  });

  it("prints the corrective that could not be sent from beside the end line, through Find a bill's reprint", async () => {
    const reprintTransaction = vi.fn().mockResolvedValue(undefined);
    const { el, control } = await filed(failedDetails, { reprintTransaction });
    expect(control("print")?.textContent?.trim()).toBe("Print R/2");

    control("print")!.click();

    await vi.waitFor(() =>
      expect(endLine(el)).toBe("Corrective invoice R/2 for Acme Catering SL is printing."),
    );
    expect(reprintTransaction).toHaveBeenCalledExactlyOnceWith("corrective-2");
    expect(control("print")).toBeNull();
  });

  it("offers only to print a corrective whose print could not be sent", async () => {
    const printFailed = {
      ...failedDetails,
      corrective: {
        ...failedDetails.corrective,
        sent: { ...failedDetails.corrective.sent, medium: "a4", printerName: "Office" },
      },
    };
    const { control } = await filed(printFailed);
    await vi.waitFor(() => expect(control("print")).not.toBeNull());
    expect(control("send-again")).toBeNull();
  });

  it("keeps the end line and its controls, and says what failed, when the box refuses to send it again", async () => {
    let refuse!: (error: unknown) => void;
    const retryTransactionEmail = vi.fn(() => new Promise((_resolve, reject) => (refuse = reject)));
    const { el, ticket, control } = await filed(failedDetails, { retryTransactionEmail });

    control("send-again")!.click();
    await vi.waitFor(() => expect(control("print")!.hasAttribute("disabled")).toBe(true));
    expect(control("send-again")!.hasAttribute("disabled")).toBe(true);
    control("send-again")!.click();
    refuse({ code: "invoice_delivery.email_unavailable" });

    await vi.waitFor(() =>
      expect(redLines(el)).toEqual(["This invoice can't be emailed from this box."]),
    );
    expect(factsLine(el)).toBe("Corrective invoice R/2 for Acme Catering SL has been issued.");
    const red = ticket().shadowRoot!.querySelector(".form-message")!;
    expect(red.compareDocumentPosition(control("send-again")!)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(retryTransactionEmail).toHaveBeenCalledOnce();
    expect(control("send-again")!.hasAttribute("disabled")).toBe(false);
  });

  it("prints a moved invoice that could not be sent and did not open through Find a bill's print to the printer the box offers", async () => {
    const failedEmail = { ...failedDetails.corrective.sent, id: "delivery-8" };
    const getTransactionReceipt = vi.fn((saleId: string) =>
      saleId === "invoice-8"
        ? Promise.reject(new TypeError("Failed to fetch"))
        : Promise.resolve({ ...invoiceOf("120.00"), invoiceNumber: "FF-0007", invoiceType: "F1" }),
    );
    const getTransactionDeliveries = vi.fn((saleId: string) =>
      Promise.resolve(
        saleId === "invoice-8"
          ? {
              current: failedEmail,
              originalCompleted: false,
              originalPrinterId: null,
              actions: {
                retryOriginal: null,
                print: {
                  printers: [{ id: "bar", name: "Bar", kind: "receipt" }],
                  designation: "original",
                },
                receiptInstead: null,
                email: null,
              },
              history: [failedEmail],
            }
          : printedDeliveries,
      ),
    );
    const printTransactionInvoice = vi.fn().mockResolvedValue({
      ...failedEmail,
      id: "delivery-9",
      medium: "receipt",
      status: "queued",
      printerHold: null,
    });
    const reprintTransaction = vi.fn();
    const { el, tile, ticket } = await openInvoice(
      [...till.capabilities, "take-orders"],
      getTransactionReceipt,
    );
    Object.assign(el.api, {
      getTransactionDeliveries,
      printTransactionInvoice,
      reprintTransaction,
    });
    await vi.waitFor(() => expect(tile()).not.toBeNull());
    tile()!.click();
    await flush(el);
    el.shadowRoot!.querySelector("till-customer-change-screen")!.dispatchEvent(
      new CustomEvent("customer-change-done", {
        detail: { ...moved, invoice: { ...moved.invoice, sent: failedEmail } },
      }),
    );
    const print = () => ticket().shadowRoot!.querySelector<HTMLElement>("[data-end-line-print]");
    await vi.waitFor(() => expect(print()?.textContent?.trim()).toBe("Print FF-0008"));

    print()!.click();

    await vi.waitFor(() =>
      expect(endLine(el)).toBe(
        "Invoice FF-0008 for Other SL is printing. Corrective invoice R/2 cancels R/1.",
      ),
    );
    expect(printTransactionInvoice).toHaveBeenCalledExactlyOnceWith(
      "invoice-8",
      "bar",
      expect.stringMatching(/^[0-9a-f-]{36}$/),
    );
    expect(reprintTransaction).not.toHaveBeenCalled();
  });

  it("says a refused print of the corrective cannot print the invoice, not a copy, and hands focus back to Print", async () => {
    let refuse!: (error: unknown) => void;
    const reprintTransaction = vi.fn(() => new Promise((_resolve, reject) => (refuse = reject)));
    const { el, ticket, control } = await filed(failedDetails, { reprintTransaction });
    await vi.waitFor(() =>
      expect(ticket().shadowRoot!.activeElement?.hasAttribute("data-full-invoice-line")).toBe(true),
    );

    await userEvent.click(page.elementLocator(control("print")!));
    await vi.waitFor(() => expect(control("print")!.hasAttribute("disabled")).toBe(true));
    refuse({ code: "receipt.no_printer" });

    await vi.waitFor(() =>
      expect(redLines(el)).toEqual([
        "No receipt printer is assigned and switched on for this device to print the invoice on.",
      ]),
    );
    await vi.waitFor(() => expect(ticket().shadowRoot!.activeElement).toBe(control("print")));
  });

  it("hands focus back to Send again once the box refuses to send it again", async () => {
    let refuse!: (error: unknown) => void;
    const retryTransactionEmail = vi.fn(() => new Promise((_resolve, reject) => (refuse = reject)));
    const { el, ticket, control } = await filed(failedDetails, { retryTransactionEmail });

    await userEvent.click(page.elementLocator(control("send-again")!));
    await vi.waitFor(() => expect(control("send-again")!.hasAttribute("disabled")).toBe(true));
    refuse({ code: "invoice_delivery.email_unavailable" });

    await vi.waitFor(() =>
      expect(redLines(el)).toEqual(["This invoice can't be emailed from this box."]),
    );
    await vi.waitFor(() => expect(ticket().shadowRoot!.activeElement).toBe(control("send-again")));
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

  it("keeps the corrective cancelling the old invoice out of the red line when the new invoice could not be sent", async () => {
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
      new CustomEvent("customer-change-done", {
        detail: { ...moved, invoice: { ...moved.invoice, sent: failedDetails.corrective.sent } },
      }),
    );
    await vi.waitFor(() => expect(ticket()?.saleId).toBe("invoice-8"));
    await vi.waitFor(() =>
      expect(redLines(el)).toEqual([
        "Invoice FF-0008 for Other SL has been issued but could not be sent.",
      ]),
    );
    expect(factsLine(el)).toBe("Corrective invoice R/2 cancels R/1.");
    const facts = ticket().shadowRoot!.querySelector("[data-full-invoice-facts]")!;
    expect(
      facts.compareDocumentPosition(ticket().shadowRoot!.querySelector(".form-message")!),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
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
