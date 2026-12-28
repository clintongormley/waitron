import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import {
  billOf,
  emit,
  flush,
  heldTable,
  invoiceOf,
  openTable,
  resetBillPayDrafts,
  shell,
  stubApi,
  till,
} from "../test/bill-pay-app.js";
import { billRow, transactionRow } from "../test/find-bill-fixtures.js";
import { ACME, changeView, confirmButton, fill } from "../test/customer-change-screen.js";
import { invoiceMessage } from "../test/invoice-screen.js";
import { setLocale } from "./i18n/t.js";
import { equipmentItem, roleOf } from "../test/pay-equipment-fixtures.js";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";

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
      emailFailure: "email.test_timeout",
    },
  },
};

/**
 * The box's read of a document whose `sent` attempt failed. `emails` is whether this box can email
 * it now: only then does the box offer the failed email again, or a new one.
 */
const failedRead = (sent: { medium: string }, emails: boolean) => ({
  current: sent,
  originalCompleted: false,
  originalPrinterId: null,
  actions: {
    retryOriginal:
      sent.medium !== "email" ? { medium: sent.medium } : emails ? { medium: "email" } : null,
    print: null,
    receiptInstead: null,
    email: emails ? { designation: "original" } : null,
  },
  history: [sent],
});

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

const bar = equipmentItem("bar", "Bar", { kind: "receipt" });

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
    expect(tile()!.hasAttribute("chevron")).toBe(true);
    tile()!.click();
    await flush(el);
    const screen = el.shadowRoot!.querySelector("till-customer-change-screen")!;
    expect(screen).not.toBeNull();
    expect(screen.change.saleId).toBe("invoice-7");
    expect(screen.backLabel).toBe("FF-0007");
  });

  it("says another till changed the invoice first, and after Back opens with that till's customer", async () => {
    const { el, tile, readCustomerChange } = await openInvoice([
      ...till.capabilities,
      "take-orders",
    ]);
    const changeCustomer = vi.fn().mockRejectedValue({ code: "bill.changed", status: 409 });
    Object.assign(el.api, { changeCustomer });
    const screen = () => el.shadowRoot!.querySelector("till-customer-change-screen")!;
    const press = async () => {
      await vi.waitFor(() => expect(tile()).not.toBeNull());
      tile()!.click();
      await flush(el);
      await screen().updateComplete;
      await fill(screen(), "legalName", "Third Catering SL");
      confirmButton(screen()).click();
    };
    await press();
    await vi.waitFor(() =>
      expect(invoiceMessage(screen())).toBe("Someone else changed this bill."),
    );
    const customer = { ...ACME, legalName: "Other SL" };
    readCustomerChange.mockResolvedValue(changeView({ customer, latestNumber: "FF-0008" }));

    emit(screen(), "customer-change-cancel");

    await vi.waitFor(() => expect((tile() as { hint?: string } | null)?.hint).toBe("Other SL"));
    await press();
    await vi.waitFor(() => expect(changeCustomer).toHaveBeenCalledTimes(2));
    expect(changeCustomer.mock.calls.map(([, sent]) => sent.latestNumber)).toEqual([
      "R/1",
      "FF-0008",
    ]);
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

  describe("on a reopened bill, where the new customer waits", () => {
    /** Leaves someone waiting on wo-4, which the box then reads as `row`. */
    async function changed(row: () => Promise<unknown>, api: Record<string, unknown> = {}) {
      const opened = await openInvoice([...till.capabilities, "take-orders"]);
      await vi.waitFor(() => expect(opened.tile()).not.toBeNull());
      opened.tile()!.click();
      await flush(opened.el);
      Object.assign(opened.el.api, { getFindBill: vi.fn(row), ...api });
      opened.el
        .shadowRoot!.querySelector("till-customer-change-screen")!
        .dispatchEvent(new CustomEvent("customer-change-done", { detail: { kind: "waiting" } }));
      return opened;
    }
    it("opens that bill at its table", async () => {
      const reopened = { orderStatus: "open", state: "part-paid", partyId: "v1" } as const;
      const { el } = await changed(async () => billRow({ workingOrderId: "wo-4", ...reopened }), {
        getTablesState: vi.fn().mockResolvedValue([heldTable({ openingBillId: "wo-1" })]),
        getPartyBills: vi.fn().mockResolvedValue({
          bills: [billOf({ workingOrderId: "wo-1" }), billOf({ billNumber: 2, reopened: true })],
        }),
      });
      const order = () => el.shadowRoot!.querySelector("till-table-order-screen");
      await vi.waitFor(() => expect(order()?.hasAttribute("hidden")).toBe(false));
      await vi.waitFor(() =>
        expect((el as unknown as { activeTabId?: string }).activeTabId).toBe("wo-4"),
      );
      expect(el.shadowRoot!.querySelector("till-ticket-view")).toBeNull();
    });

    it("stays on the ticket when the bill cannot be read, its offer read again", async () => {
      const { ticket, readCustomerChange } = await changed(() =>
        Promise.reject(new TypeError("Failed to fetch")),
      );
      await vi.waitFor(() => expect(readCustomerChange).toHaveBeenCalledTimes(2));
      expect(ticket().saleId).toBe("invoice-7");
    });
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
      expect(line()).toBe("Updated invoice R/2 for Acme Catering SL has been issued."),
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
      emailFailure: "email.test_timeout",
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
        "The email could not be sent: the mail server did not answer in time.",
      ),
    );
    expect(factsLine(el)).toBe("Updated invoice R/2 for Acme Catering SL has been issued.");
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
      getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [roleOf("receipt", bar, [bar])] }),
    });
    await vi.waitFor(() => expect(tile()).not.toBeNull());
    tile()!.click();
    await flush(el);
    el.shadowRoot!.querySelector("till-customer-change-screen")!.dispatchEvent(
      new CustomEvent("customer-change-done", { detail: failedDetails }),
    );
    await vi.waitFor(() => expect(endLine(el)).toContain("could not be sent"));
    const root = () => ticket().shadowRoot!;
    const printAgainOn = async (printerId: string) => {
      await vi.waitFor(() => expect(root().querySelector("[data-test=reprint]")).not.toBeNull());
      await userEvent.click(root().querySelector<HTMLElement>("[data-test=reprint]")!);
      await flush(el);
      await chooseOption(root().querySelector("wt-combobox[name=printerId]")!, printerId);
      await userEvent.click(root().querySelector<HTMLElement>("[data-print-again]")!);
      await flush(el);
    };
    await printAgainOn("office");
    await vi.waitFor(() => expect(printTransactionInvoice).toHaveBeenCalled());
    expect(
      printTransactionInvoice.mock.calls.map(([saleId, printerId]) => [saleId, printerId]),
    ).toEqual([["invoice-7", "office"]]);
    await printAgainOn("bar");
    await vi.waitFor(() => expect(reprintTransaction).toHaveBeenCalled());
    expect(
      reprintTransaction.mock.calls.map(([saleId, , printerId]) => [saleId, printerId]),
    ).toEqual([["invoice-7", "bar"]]);
  });

  /**
   * Files `detail` from the screen opened over FF-0007, on a box that can email unless `emails` is
   * false; the ticket and its end line's controls.
   */
  async function filed(
    detail: { kind: string; corrective: { saleId: string; sent: { medium: string } } },
    api: Record<string, unknown> = {},
    emails = true,
  ) {
    const { el, tile, ticket } = await openInvoice([...till.capabilities, "take-orders"]);
    const getTransactionDeliveries = vi.fn((saleId: string) =>
      Promise.resolve(
        saleId === detail.corrective.saleId
          ? failedRead(detail.corrective.sent, emails)
          : printedDeliveries,
      ),
    );
    Object.assign(el.api, { getTransactionDeliveries, ...api });
    await vi.waitFor(() => expect(tile()).not.toBeNull());
    tile()!.click();
    await flush(el);
    el.shadowRoot!.querySelector("till-customer-change-screen")!.dispatchEvent(
      new CustomEvent("customer-change-done", { detail }),
    );
    await vi.waitFor(() => expect(endLine(el)).toContain("could not be sent"));
    const control = (name: string) =>
      ticket().shadowRoot!.querySelector<HTMLElement>(`[data-end-line-${name}]`);
    return { el, ticket, control, getTransactionDeliveries };
  }

  it("Corrected details keep bill delivery and separate corrective retry", async () => {
    const getInvoiceDeliveries = vi.fn().mockResolvedValue(printedDeliveries);
    const { control, getTransactionDeliveries } = await filed(failedDetails, {
      getTransactionReceipt: vi.fn().mockResolvedValue({
        ...invoiceOf("120.00"),
        invoiceNumber: "FF-0007",
        invoiceType: "F1",
        workingOrderId: "wo-4",
      }),
      getInvoiceDeliveries,
    });
    await vi.waitFor(() =>
      expect(control("send-again")?.textContent?.trim()).toBe("Send R/2 again"),
    );
    expect(getTransactionDeliveries).toHaveBeenCalledWith("corrective-2");
    expect(getInvoiceDeliveries).toHaveBeenCalledWith("wo-4");
  });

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
    await vi.waitFor(() =>
      expect(control("send-again")?.textContent?.trim()).toBe("Send R/2 again"),
    );

    control("send-again")!.click();

    await vi.waitFor(() =>
      expect(endLine(el)).toBe(
        "Updated invoice R/2 for Acme Catering SL is being emailed to billing@acme.test.",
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
      expect(endLine(el)).toBe("Updated invoice R/2 for Acme Catering SL is printing."),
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

  it("offers no email for a corrective that could not be sent when the box cannot email it, only Print", async () => {
    const { el, ticket, control, getTransactionDeliveries } = await filed(failedDetails, {}, false);
    await vi.waitFor(() => expect(control("print")?.textContent?.trim()).toBe("Print R/2"));
    expect(control("send-again")).toBeNull();
    await vi.waitFor(() => expect(getTransactionDeliveries).toHaveBeenCalledWith("corrective-2"));
    await vi.waitFor(() => expect(getTransactionDeliveries).toHaveBeenCalledWith("invoice-7"));
    await flush(el);

    expect(control("send-again")).toBeNull();
    expect(control("print")).not.toBeNull();
    const panel = ticket().shadowRoot!;
    expect(panel.querySelector('[data-test="email-invoice"]')).toBeNull();
    expect(panel.querySelector('[data-test="email-again"]')).toBeNull();
  });

  it("drops Send again and keeps Print under the box's refusal when the box cannot email the corrective", async () => {
    let refuse!: (error: unknown) => void;
    const retryTransactionEmail = vi.fn(() => new Promise((_resolve, reject) => (refuse = reject)));
    const { el, ticket, control } = await filed(failedDetails, { retryTransactionEmail });
    await vi.waitFor(() => expect(control("send-again")).not.toBeNull());

    control("send-again")!.click();
    await vi.waitFor(() => expect(control("print")!.hasAttribute("disabled")).toBe(true));
    expect(control("send-again")!.hasAttribute("disabled")).toBe(true);
    control("send-again")!.click();
    refuse({ code: "invoice_delivery.email_unavailable" });

    await vi.waitFor(() =>
      expect(redLines(el)).toEqual(["This invoice can't be emailed from this box."]),
    );
    expect(factsLine(el)).toBe("Updated invoice R/2 for Acme Catering SL has been issued.");
    expect(control("send-again")).toBeNull();
    const red = ticket().shadowRoot!.querySelector(".form-message")!;
    expect(red.compareDocumentPosition(control("print")!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(retryTransactionEmail).toHaveBeenCalledOnce();
    expect(control("print")!.hasAttribute("disabled")).toBe(false);
    await vi.waitFor(() =>
      expect(ticket().shadowRoot!.activeElement?.hasAttribute("data-full-invoice-line")).toBe(true),
    );
  });

  /**
   * Files a move whose new invoice FF-0008 could not be emailed and does not open, on a box that
   * can email unless `emails` is false; the box offers FF-0008 on the Bar printer.
   */
  async function movedUnopened(emails: boolean, api: Record<string, unknown> = {}) {
    const failedEmail = { ...failedDetails.corrective.sent, id: "delivery-8" };
    const getTransactionReceipt = vi.fn((saleId: string) =>
      saleId === "invoice-8"
        ? Promise.reject(new TypeError("Failed to fetch"))
        : Promise.resolve({ ...invoiceOf("120.00"), invoiceNumber: "FF-0007", invoiceType: "F1" }),
    );
    const read = failedRead(failedEmail, emails);
    const bar = {
      printers: [{ id: "bar", name: "Bar", kind: "receipt" }],
      designation: "original",
    };
    const getTransactionDeliveries = vi.fn((saleId: string) =>
      Promise.resolve(
        saleId === "invoice-8"
          ? { ...read, actions: { ...read.actions, print: bar } }
          : printedDeliveries,
      ),
    );
    const { el, tile, ticket } = await openInvoice(
      [...till.capabilities, "take-orders"],
      getTransactionReceipt,
    );
    Object.assign(el.api, { getTransactionDeliveries, ...api });
    await vi.waitFor(() => expect(tile()).not.toBeNull());
    tile()!.click();
    await flush(el);
    el.shadowRoot!.querySelector("till-customer-change-screen")!.dispatchEvent(
      new CustomEvent("customer-change-done", {
        detail: { ...moved, invoice: { ...moved.invoice, sent: failedEmail } },
      }),
    );
    const control = (name: string) =>
      ticket().shadowRoot!.querySelector<HTMLElement>(`[data-end-line-${name}]`);
    await vi.waitFor(() => expect(control("print")?.textContent?.trim()).toBe("Print FF-0008"));
    return { el, control, failedEmail };
  }

  it("prints a moved invoice that could not be sent and did not open through Find a bill's print to the printer the box offers, offering no email on a box that cannot email", async () => {
    const reprintTransaction = vi.fn();
    const { el, control, failedEmail } = await movedUnopened(false, { reprintTransaction });
    const printTransactionInvoice = vi.fn().mockResolvedValue({
      ...failedEmail,
      id: "delivery-9",
      medium: "receipt",
      status: "queued",
      printerHold: null,
    });
    Object.assign(el.api, { printTransactionInvoice });
    expect(control("send-again")).toBeNull();

    control("print")!.click();

    await vi.waitFor(() =>
      expect(endLine(el)).toBe(
        "Invoice FF-0008 for Other SL is printing. Invoice R/2 cancels R/1.",
      ),
    );
    expect(printTransactionInvoice).toHaveBeenCalledExactlyOnceWith(
      "invoice-8",
      "bar",
      expect.stringMatching(/^[0-9a-f-]{36}$/),
    );
    expect(reprintTransaction).not.toHaveBeenCalled();
  });

  it("offers a moved invoice that could not be sent and did not open again by email where the box can email it", async () => {
    const { control } = await movedUnopened(true);
    expect(control("send-again")?.textContent?.trim()).toBe("Send FF-0008 again");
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

  it("keeps Send again, and hands focus back to it, when a press goes unanswered", async () => {
    let refuse!: (error: unknown) => void;
    const retryTransactionEmail = vi.fn(() => new Promise((_resolve, reject) => (refuse = reject)));
    const { el, ticket, control } = await filed(failedDetails, { retryTransactionEmail });
    await vi.waitFor(() => expect(control("send-again")).not.toBeNull());

    await userEvent.click(page.elementLocator(control("send-again")!));
    await vi.waitFor(() => expect(control("send-again")!.hasAttribute("disabled")).toBe(true));
    refuse(new TypeError("Failed to fetch"));

    await vi.waitFor(() =>
      expect(redLines(el)).toEqual(["Request unsuccessful, please try again."]),
    );
    await vi.waitFor(() => expect(ticket().shadowRoot!.activeElement).toBe(control("send-again")));
    expect(control("send-again")!.hasAttribute("disabled")).toBe(false);
    expect(control("print")).not.toBeNull();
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
        "Invoice FF-0008 for Other SL has been issued. Invoice R/2 cancels R/1.",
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
        "The email could not be sent: the mail server did not answer in time.",
      ]),
    );
    expect(factsLine(el)).toBe(
      "Invoice FF-0008 for Other SL has been issued. Invoice R/2 cancels R/1.",
    );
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
        "Invoice FF-0008 for Other SL has been issued. Invoice R/2 cancels R/1.",
      ),
    );
    expect(ticket()?.saleId).toBe("invoice-7");
    await vi.waitFor(() => expect(tile()).toBeNull());
    expect(readCustomerChange).toHaveBeenCalledTimes(2);
  });
  const queuedEmail = {
    id: "delivery-1",
    medium: "email",
    designation: "original",
    status: "queued",
    invoiceRecipientEmail: "billing@acme.test",
  };

  it("draws a moved invoice's refused email from the ticket's own later read of it", async () => {
    const receipt = vi.fn((saleId: string) =>
      Promise.resolve({
        ...invoiceOf("120.00"),
        invoiceNumber: saleId === "invoice-8" ? "FF-0008" : "FF-0007",
        invoiceType: "F1",
      }),
    );
    const { el, tile, ticket } = await openInvoice([...till.capabilities, "take-orders"], receipt);
    const refused = { ...queuedEmail, status: "failed", emailFailure: "mail.address_refused" };
    let invoice8: ReturnType<typeof failedRead> = {
      ...failedRead(queuedEmail, true),
      actions: { ...failedRead(queuedEmail, true).actions, retryOriginal: null },
    };
    const getTransactionDeliveries = vi.fn((saleId: string) =>
      Promise.resolve(saleId === "invoice-8" ? invoice8 : printedDeliveries),
    );
    Object.assign(el.api, { getTransactionDeliveries });
    await vi.waitFor(() => expect(tile()).not.toBeNull());
    tile()!.click();
    await flush(el);
    el.shadowRoot!.querySelector("till-customer-change-screen")!.dispatchEvent(
      new CustomEvent("customer-change-done", {
        detail: { ...moved, invoice: { ...moved.invoice, sent: queuedEmail } },
      }),
    );
    await vi.waitFor(() => expect(ticket()?.saleId).toBe("invoice-8"));
    await vi.waitFor(() => expect(getTransactionDeliveries).toHaveBeenCalledWith("invoice-8"));
    await vi.waitFor(() => expect(factsLine(el) ?? endLine(el)).toMatch(/is being emailed/));
    invoice8 = failedRead(refused, true);
    ticket().dispatchEvent(new CustomEvent("refresh-receipt", { bubbles: true, composed: true }));
    await vi.waitFor(() =>
      expect(redLines(el)).toEqual([
        "The email could not be sent: the mail server refused the address billing@acme.test.",
      ]),
    );
  });

  it("leaves no read of a corrective being emailed waiting once the till leaves the page", async () => {
    const { el, tile } = await openInvoice([...till.capabilities, "take-orders"]);
    const getTransactionDeliveries = vi.fn().mockResolvedValue(printedDeliveries);
    Object.assign(el.api, { getTransactionDeliveries });
    await vi.waitFor(() => expect(tile()).not.toBeNull());
    tile()!.click();
    await flush(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      el.shadowRoot!.querySelector("till-customer-change-screen")!.dispatchEvent(
        new CustomEvent("customer-change-done", {
          detail: {
            kind: "details",
            corrective: { ...failedDetails.corrective, sent: queuedEmail },
          },
        }),
      );
      await vi.waitFor(() => expect(factsLine(el) ?? endLine(el)).toMatch(/is being emailed/));
      // Only the line's next read is timed with the fake clock installed after the app started.
      expect(vi.getTimerCount()).toBe(1);
      el.remove();
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(20_000);
    } finally {
      vi.useRealTimers();
    }
    expect(getTransactionDeliveries).not.toHaveBeenCalledWith("corrective-2");
  });
});
