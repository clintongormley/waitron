import { EMPTY_REQUIRED } from "@waitron/ui";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";
import { cardRefusal } from "./state/bill-payment.js";
import { deferred } from "../test/clock-app.js";
import { openTablePay } from "../test/invoice-choice-requests-app.js";
import { pressCashFoot, takeCash } from "../test/cash-pay.js";

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TablePayQuoteRequest } from "./state/table-pay-quote.js";
import {
  discardUnsavedLeave,
  closeBillPay,
  emit,
  shell,
  lock,
  openDialog,
  openTable,
  balanceOf,
  paymentOf,
  cardPaymentOf,
  choosePayMethod,
  choosePayWay,
  splitAmong,
  wholeCard,
  answerOwnReceipt,
  reviewAmount,
  type,
  paidScreen,
  inDialog,
  orderTakingTill,
  press,
  takeBillPaymentFromDialog,
  cash,
  dialog,
  invoiceOf,
  takenOf,
  resetBillPayDrafts,
} from "../test/bill-pay-app.js";
import { BAR_PRINTER, equipmentItem, roleOf } from "../test/pay-equipment-fixtures.js";
import { setLocale } from "./i18n/t.js";
import { cleanupWidgets, mountWidget, segmentedButton } from "./widgets/test-helpers.js";
import "./till-app.js";
import "./widgets/bill-pay-dialog.js";
import type { TillBillPayDialog } from "./widgets/bill-pay-dialog.js";

usePressClock();
beforeEach(async () => {
  setLocale("en");
  await page.viewport(390, 844);
});
afterEach(cleanupWidgets);

async function pay(over: Partial<TillBillPayDialog> = {}) {
  const { el } = await mountWidget<TillBillPayDialog>("till-bill-pay-dialog", {
    equipment: { roles: [] },
    balance: balanceOf(),
    lines: [],
    way: "whole",
    quiet: true,
    tableName: "Table 4",
    takesCash: true,
    cardReader: "simulator",
    invoiceChoiceOffered: true,
    receiptDelivery: { mayPrint: true, emailAvailable: true },
    ...over,
  });
  el.addEventListener("bill-pay-quote", (event) => {
    el.checkedQuote = {
      request: (event as CustomEvent<TablePayQuoteRequest>).detail,
      preview: { ...cash("120.00", "0.00"), charged: "120.00", change: null },
      cash: cash("120.00", "0.00"),
      refusal: null,
      revisions: {},
    };
  });
  el.quoteContext = "table bill";
  await expect.poll(() => el.checkedQuote).not.toBeNull();
  return el.shadowRoot!;
}
const ways = 'wt-segmented-control[name="delivery"]';
const address = (root: ShadowRoot) => root.querySelector('wt-input[name="email"]');
const invoice = (root: ShadowRoot) =>
  root
    .querySelector("till-pay-invoice-line")
    ?.shadowRoot?.querySelector("[data-full-invoice-instead]");

it("starts on Print with no assigned printer and checks Email before opening Cash", async () => {
  const root = await pay();
  expect(segmentedButton(root, ways, "print")?.getAttribute("aria-checked")).toBe("true");
  expect(
    root.querySelector(ways)!.getBoundingClientRect().top -
      root.querySelector(".quiet-pay-ways")!.getBoundingClientRect().bottom,
  ).toBeCloseTo(16, 0);
  expect(address(root)).toBeNull();
  expect(invoice(root)).toBeTruthy();
  await userEvent.click(segmentedButton(root, ways, "email")!);
  const field = address(root)!.shadowRoot!.querySelector("input")!;
  await userEvent.fill(field, "ana");
  await userEvent.click(root.querySelector<HTMLElement>("[data-quiet-pay-cash]")!);
  expect(address(root)?.shadowRoot?.textContent).toContain("Enter an email address");
  await userEvent.fill(field, "ana@example.org");
  await userEvent.click(root.querySelector<HTMLElement>("[data-quiet-pay-cash]")!);
  await expect.poll(() => root.querySelector("[data-cash-pay]")).not.toBeNull();
});

it("asks only for the address where printing is forbidden", async () => {
  const root = await pay({ receiptDelivery: { mayPrint: false, emailAvailable: true } });
  expect(root.querySelector(ways)).toBeNull();
  expect(address(root)?.shadowRoot?.textContent).toContain("Email for the receipt");
  expect(invoice(root)).toBeTruthy();
  expect(
    root.querySelector("till-device-sheet")!.shadowRoot!.querySelector("[data-printer-off]"),
  ).toBeNull();
  expect(address(root)?.hasAttribute("required")).toBe(false);
  await userEvent.click(root.querySelector<HTMLElement>("[data-quiet-pay-cash]")!);
  await expect.poll(() => root.querySelector("[data-cash-pay]")).toBeTruthy();
});

it("says neither way is available and still lets staff take cash", async () => {
  const root = await pay({ receiptDelivery: { mayPrint: true, emailAvailable: false } });
  expect(root.textContent).toContain("The receipt cannot be printed or emailed.");
  expect(invoice(root)).toBeFalsy();
  await userEvent.click(root.querySelector<HTMLElement>("[data-quiet-pay-cash]")!);
  await expect.poll(() => root.querySelector("[data-cash-pay]")).not.toBeNull();
});

it("keeps the assigned printer without asking", async () => {
  const root = await pay({ equipment: { roles: [roleOf("receipt", BAR_PRINTER, [])] } });
  expect(root.querySelector(ways)).toBeNull();
  expect(address(root)).toBeNull();
  expect(invoice(root)).toBeTruthy();
});

it("asks as with no printer when the assigned one is unavailable", async () => {
  const off = { ...BAR_PRINTER, available: false };
  const root = await pay({ equipment: { roles: [roleOf("receipt", off, [])] } });
  expect(root.querySelector(ways)).not.toBeNull();
  expect(address(root)).toBeNull();
  expect(invoice(root)).toBeTruthy();
});

it.each(["sent", "lost", "refused", "print", "final amount"])(
  "uses the receipt choice after Cash before Paid reads delivery, outside the payment (%s)",
  async (answer) => {
    const lost = answer === "lost";
    resetBillPayDrafts();
    const requestEmailDelivery = vi.fn().mockResolvedValue({});
    if (lost) requestEmailDelivery.mockRejectedValueOnce(new TypeError("offline"));
    if (answer === "refused")
      requestEmailDelivery.mockRejectedValueOnce({ code: "invoice_delivery.active" });
    const getReceiptEmailDeliveries = vi.fn().mockResolvedValue({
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
    });
    const takeBillPayment = vi
      .fn()
      .mockResolvedValue(
        takenOf(
          { applied: "120.00", tendered: "120.00", change: "0.00" },
          { status: "settled", received: "120.00" },
          invoiceOf("120.00"),
        ),
      );
    const { el } = await openTablePay({
      getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
      getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
      getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], emailAvailable: true }),
      previewBillPayment: vi.fn(async (_id: string, ask: { amount?: string }) =>
        cash(ask.amount === "119.99" ? "119.99" : "120.00", "0.00"),
      ),
      takeBillPayment,
      requestEmailDelivery,
      getReceiptEmailDeliveries,
    });
    const root = dialog(el)!.shadowRoot!;
    await expect.poll(() => segmentedButton(root, ways, "email")).toBeTruthy();
    if (answer === "final amount") {
      await choosePayWay(el, "contribution");
      await type(el, "amount", "119.99");
      await userEvent.click(
        segmentedButton(root, "[data-amount-receipt] wt-segmented-control", "separate")!,
      );
      await reviewAmount(el);
      await expect.poll(() => segmentedButton(root, ways, "email")).toBeTruthy();
      await userEvent.click(segmentedButton(root, ways, "email")!);
      await userEvent.fill(address(root)!.shadowRoot!.querySelector("input")!, "first@example.org");
      emit(inDialog(el, "[data-quiet-pay] wt-top-bar")!, "wt-back");
      await expect.poll(() => inDialog(el, "[data-amount-continue]")).toBeTruthy();
      await type(el, "amount", "120");
      expect(root.querySelector("[data-amount-receipt] wt-segmented-control")).toBeNull();
      await reviewAmount(el);
      await expect.poll(() => segmentedButton(root, ways, "email")).toBeTruthy();
      expect(address(root)).toBeNull();
    }
    if (answer !== "print") {
      await userEvent.click(segmentedButton(root, ways, "email")!);
      expect(address(root)).toHaveProperty("value", "");
      await userEvent.fill(address(root)!.shadowRoot!.querySelector("input")!, "ana@example.org");
    }
    await takeCash(el, { tendered: "120" });
    await expect.poll(() => getReceiptEmailDeliveries.mock.calls.length).toBeGreaterThan(0);
    expect(JSON.stringify(takeBillPayment.mock.calls)).not.toContain("ana@example.org");
    expect(takeBillPayment).toHaveBeenCalledOnce();
    if (answer === "print") {
      expect(requestEmailDelivery).not.toHaveBeenCalled();
      const paid = el.shadowRoot!.querySelector("till-settlement-document-dialog")!.shadowRoot!;
      const link = () => paid.querySelector<HTMLElement>("[data-paid-delivery]");
      await expect.poll(() => link()?.textContent).toContain("No receipt printer assigned");
      await userEvent.click(link()!);
      expect(paid.querySelector("[data-test=email-invoice]")).toBeTruthy();
      return;
    }
    expect(requestEmailDelivery).toHaveBeenCalledTimes(lost ? 2 : 1);
    expect(requestEmailDelivery.mock.calls[0]).toEqual([
      "wo-4",
      "ana@example.org",
      expect.any(String),
    ]);
    if (lost)
      expect(requestEmailDelivery.mock.calls[1]).toEqual(requestEmailDelivery.mock.calls[0]);
    expect(takeBillPayment).toHaveBeenCalledBefore(requestEmailDelivery);
    expect(requestEmailDelivery).toHaveBeenCalledBefore(getReceiptEmailDeliveries);
    if (answer === "refused") {
      const paid = el.shadowRoot!.querySelector("till-settlement-document-dialog")!.shadowRoot!;
      const delivery = () => paid.querySelector<HTMLElement>("[data-paid-delivery]");
      await expect
        .poll(() => delivery()?.textContent)
        .toContain("This receipt is already waiting for delivery.");
      await userEvent.click(delivery()!);
      await expect
        .poll(() => paid.querySelector("[data-test=delivery-refused]")?.textContent)
        .toContain("This receipt is already waiting for delivery.");
      expect(paid.querySelector("[data-test=email-invoice]")).toBeTruthy();
    }
  },
);

it.each(["bill.allocation_changed", "payment_failed", "card_network", "another bill"] as const)(
  "keeps the address only for the same bill after a refusal or switch (%s)",
  async (reason) => {
    const root = await pay();
    const sheet = root.host as TillBillPayDialog;
    await userEvent.click(segmentedButton(root, ways, "email")!);
    await userEvent.fill(address(root)!.shadowRoot!.querySelector("input")!, "ana@example.org");
    if (reason === "another bill") sheet.balance = balanceOf({ workingOrderId: "wo-5" });
    else
      sheet.refusal =
        reason === "payment_failed"
          ? cardRefusal("failed", true)
          : reason === "card_network"
            ? cardRefusal("network_unavailable", false)
            : { code: reason };
    await sheet.updateComplete;
    if (reason !== "another bill") {
      expect(address(root)?.shadowRoot?.querySelector("input")?.value).toBe("ana@example.org");
      return;
    }
    expect(segmentedButton(root, ways, "print")?.getAttribute("aria-checked")).toBe("true");
    await userEvent.click(segmentedButton(root, ways, "email")!);
    expect(address(root)!.shadowRoot!.querySelector("input")!.value).toBe("");
  },
);

it.each(["reader", "Check bill", "Check amount", "Other card machine", "after a decline"])(
  "uses only the successful card payment’s email choice (%s)",
  async (when) => {
    resetBillPayDrafts();
    const reader = equipmentItem("r1", "Bar", { provider: "stripe" });
    const manual = when === "Other card machine";
    const declined = when === "after a decline";
    const payment = cardPaymentOf({ applied: "120.00", entry: manual ? "manual" : "reader" });
    const pending = { ...payment, state: "pending" as const, receivedAt: null };
    const held = takenOf(pending, { reserved: "120.00", outstanding: "0.00", payments: [pending] });
    const ticket = invoiceOf("120.00");
    const paid = takenOf(
      payment,
      {
        status: "settled",
        received: "120.00",
        outstanding: "0.00",
        payments: [payment],
      },
      ticket,
    );
    const getReceiptPrintStatus = vi.fn().mockResolvedValue({ status: "not_queued" });
    const check = when.startsWith("Check");
    let balance = balanceOf();
    const requestEmailDelivery = vi.fn().mockResolvedValue({});
    const takeBillPayment = vi.fn(async () => {
      balance = check ? held.balance : paid.balance;
      return check ? { ...held, outcome: "timeout" } : paid;
    });
    if (declined)
      takeBillPayment.mockResolvedValueOnce({
        ...takenOf({ ...payment, id: "failed-card", state: "failed" }, {}),
        outcome: "declined",
      });
    const checkBillReaderPayment = vi.fn(async () => {
      balance = paid.balance;
      return paid;
    });
    const { el } = await openTablePay({
      getTill: vi.fn().mockResolvedValue({
        ...orderTakingTill,
        capabilities: [
          ...orderTakingTill.capabilities,
          "integrated-card-payment",
          "hand-keyed-card-payment",
        ],
        cardProvider: "stripe_terminal",
        activeReaders: [{ id: reader.id, name: reader.name, provider: "stripe_terminal" }],
        defaultReaderId: reader.id,
      }),
      getBillBalance: vi.fn(async () => balance),
      getFiledTicket: vi.fn().mockResolvedValue(ticket),
      getReceiptPrintStatus,
      getDeviceEquipment: vi
        .fn()
        .mockResolvedValue({ roles: [roleOf("card_terminal", reader, [reader])] }),
      getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], emailAvailable: true }),
      previewBillPayment: vi
        .fn()
        .mockResolvedValue({ ...cash("120.00", "0.00"), charged: "120.00", change: null }),
      takeBillPayment,
      checkBillReaderPayment,
      requestEmailDelivery,
    });
    const root = dialog(el)!.shadowRoot!;
    await expect.poll(() => segmentedButton(root, ways, "email")).toBeTruthy();
    if (when === "Check amount") {
      await choosePayWay(el, "contribution");
      await type(el, "amount", "120");
      await reviewAmount(el);
      await expect.poll(() => segmentedButton(root, ways, "email")).toBeTruthy();
    }
    await userEvent.click(segmentedButton(root, ways, "email")!);
    await userEvent.fill(address(root)!.shadowRoot!.querySelector("input")!, "ana@example.org");
    if (manual) {
      await choosePayMethod(el, "manual");
      await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
    }
    if (declined) {
      await takeBillPaymentFromDialog(el);
      await expect.poll(() => dialog(el)?.refusal?.code).toBe("declined");
      expect(address(root)?.shadowRoot?.querySelector("input")?.value).toBe("ana@example.org");
      await userEvent.click(segmentedButton(root, ways, "print")!);
    }
    await takeBillPaymentFromDialog(el);
    if (check) {
      await expect.poll(() => dialog(el)?.taken?.pending).toBe("120.00");
      expect(requestEmailDelivery).not.toHaveBeenCalled();
      await press(el, "[data-quiet-pay-card]");
    }
    await expect
      .poll(() => el.shadowRoot!.querySelector("till-settlement-document-dialog"))
      .toBeTruthy();
    await expect.poll(() => getReceiptPrintStatus.mock.calls.length).toBeGreaterThan(0);
    expect(takeBillPayment).toHaveBeenCalledTimes(declined ? 2 : 1);
    expect(takeBillPayment).toHaveBeenLastCalledWith(
      "wo-4",
      expect.objectContaining({ entry: payment.entry }),
      expect.anything(),
    );
    if (declined) {
      expect(requestEmailDelivery).not.toHaveBeenCalled();
      return;
    }
    expect(requestEmailDelivery).toHaveBeenCalledOnce();
    expect(requestEmailDelivery).toHaveBeenCalledWith(
      "wo-4",
      "ana@example.org",
      expect.any(String),
    );
    expect(check ? checkBillReaderPayment : takeBillPayment).toHaveBeenCalledBefore(
      requestEmailDelivery,
    );
  },
);

it.each(["close", "sign out"])("forgets the address on %s", async (action) => {
  resetBillPayDrafts();
  const { el } = await openTablePay({
    getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], emailAvailable: true }),
  });
  const choose = async () => {
    const root = dialog(el)!.shadowRoot!;
    await expect.poll(() => segmentedButton(root, ways, "email")).toBeTruthy();
    await userEvent.click(segmentedButton(root, ways, "email")!);
    return address(root)!.shadowRoot!.querySelector("input")!;
  };
  await userEvent.fill(await choose(), "ana@example.org");
  if (action === "close") await closeBillPay(el);
  else {
    emit(shell(el), "logout");
    await expect.poll(() => lock(el)).toBeTruthy();
    await openTable(el, ["payment.take"], "p2");
  }
  await openDialog(el, "rest");
  expect((await choose()).value).toBe("");
});

it("marks a missing printer and keeps the refusal above both landscape actions", async () => {
  await page.viewport(844, 390);
  const root = await pay({
    capabilities: ["print-receipt"],
    equipment: { roles: [roleOf("receipt", null, [])] },
    refusal: { code: "declined" },
  });
  const bar = root.querySelector("wt-foot-button-bar")!;
  const error = bar
    .querySelector("wt-form-actions")!
    .shadowRoot!.querySelector("[data-error]")!
    .getBoundingClientRect();
  const cash = bar.querySelector("[data-quiet-pay-cash]")!.getBoundingClientRect();
  expect(cash.top - error.bottom).toBeCloseTo(12, 0);
  expect(error.width).toBeGreaterThan(cash.width);
  const icons = root.querySelector("till-device-sheet")!.shadowRoot!;
  const printer = icons.querySelector("[data-printer-off]")!.getBoundingClientRect();
  const reader = icons.querySelector('wt-icon[name="pay-contactless"]')!.getBoundingClientRect();
  expect(printer.left).toBeGreaterThan(reader.right);
  expect(root.querySelector(ways)!.getBoundingClientRect().right).toBeLessThan(
    root.querySelector(".quiet-pay-ways")!.getBoundingClientRect().left,
  );
  await userEvent.click(segmentedButton(root, ways, "email")!);
  await userEvent.click(root.querySelector<HTMLElement>("[data-quiet-pay-cash]")!);
  await expect.poll(() => address(root)?.shadowRoot?.activeElement?.tagName).toBe("INPUT");
  expect(address(root)).toHaveProperty("error", EMPTY_REQUIRED);
});

it("keeps the typed address on an unread balance", async () => {
  const root = await pay();
  await userEvent.click(segmentedButton(root, ways, "email")!);
  await userEvent.fill(address(root)!.shadowRoot!.querySelector("input")!, "ana@example.org");
  const sheet = root.host as TillBillPayDialog;
  sheet.refusal = { code: "unread" };
  await sheet.updateComplete;
  expect(sheet.delivery.recipient).toBe("ana@example.org");
});

it("does not mistake unread equipment for no printer", async () => {
  const root = await pay({ equipment: null, capabilities: ["print-receipt"] });
  expect(root.querySelector(ways)).toBeNull();
  expect(
    root.querySelector("till-device-sheet")!.shadowRoot!.querySelector("[data-printer-off]"),
  ).toBeNull();
});

it.each(["settled balance", "refused Cash"])(
  "shows the receipt choice after %s",
  async (reason) => {
    resetBillPayDrafts();
    let balance = balanceOf();
    const requestEmailDelivery = vi.fn().mockResolvedValue({});
    const getReceiptPrintStatus = vi.fn().mockResolvedValue({ status: "not_queued" });
    const takeBillPayment = vi.fn(async (_id: string, request: { submissionId: string }) => {
      if (reason === "refused Cash") {
        if (takeBillPayment.mock.calls.length === 1)
          throw { code: "storage.disk_full", status: 409 };
        return takenOf(
          { applied: "120.00", tendered: "120.00", change: "0.00" },
          { status: "settled", received: "120.00" },
          invoiceOf("120.00"),
        );
      }
      const payment = paymentOf({
        submissionId: request.submissionId,
        applied: "120.00",
        tendered: "120.00",
      });
      balance = balanceOf({
        payments: [payment],
        received: "120.00",
        outstanding: "0.00",
        status: "settled",
      });
      throw new TypeError("Failed to fetch");
    });
    const { el } = await openTablePay({
      getBillBalance: vi.fn(async () => balance),
      getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("120.00")),
      getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
      getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], emailAvailable: true }),
      previewBillPayment: vi.fn().mockResolvedValue(cash("120.00", "0.00")),
      getReceiptPrintStatus,
      takeBillPayment,
      requestEmailDelivery,
    });
    const root = dialog(el)!.shadowRoot!;
    await expect.poll(() => segmentedButton(root, ways, "email")).toBeTruthy();
    await userEvent.click(segmentedButton(root, ways, "email")!);
    await userEvent.fill(address(root)!.shadowRoot!.querySelector("input")!, "ana@example.org");
    await takeCash(el, { tendered: "120" });
    if (reason === "refused Cash") {
      await expect.poll(() => dialog(el)?.refusal?.code).toBe("storage.disk_full");
      expect(root.querySelector("[data-cash-pay]")).toBeTruthy();
      await pressCashFoot(dialog(el)!);
    }
    await expect
      .poll(() => getReceiptPrintStatus.mock.calls.length, { timeout: 10000 })
      .toBeGreaterThan(0);
    await expect.poll(() => requestEmailDelivery.mock.calls.length).toBe(1);
    expect(requestEmailDelivery).toHaveBeenCalledExactlyOnceWith(
      "wo-4",
      "ana@example.org",
      expect.any(String),
    );
  },
  15000,
);

it("does not use a previous operator's address when a cash answer arrives after sign-out", async () => {
  resetBillPayDrafts();
  const requestEmailDelivery = vi.fn().mockResolvedValue({});
  const printReceipt = vi.fn().mockResolvedValue({});
  const answer = deferred<ReturnType<typeof takenOf>>();
  const takeBillPayment = vi.fn(() => answer.promise);
  const { el } = await openTablePay({
    getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], emailAvailable: true }),
    previewBillPayment: vi.fn().mockResolvedValue(cash("120.00", "0.00")),
    takeBillPayment,
    requestEmailDelivery,
    printReceipt,
  });
  const root = dialog(el)!.shadowRoot!;
  await expect.poll(() => segmentedButton(root, ways, "email")).toBeTruthy();
  await userEvent.click(segmentedButton(root, ways, "email")!);
  await userEvent.fill(address(root)!.shadowRoot!.querySelector("input")!, "ana@example.org");
  const sending = takeCash(el, { tendered: "120" });
  await expect.poll(() => takeBillPayment.mock.calls.length).toBe(1);
  emit(shell(el), "logout");
  await discardUnsavedLeave(el);
  await expect.poll(() => lock(el)).toBeTruthy();
  await openTable(el, ["payment.take"], "p2");
  answer.resolve(
    takenOf(
      { applied: "120.00", tendered: "120.00" },
      { status: "settled", received: "120.00" },
      invoiceOf("120.00"),
    ),
  );
  await sending;
  await expect
    .poll(() => printReceipt.mock.calls.length + requestEmailDelivery.mock.calls.length)
    .toBe(1);
  expect(requestEmailDelivery).not.toHaveBeenCalled();
});

it.each(["failed options read", "office printer"])(
  "keeps Full invoice available (%s)",
  async (reason) => {
    resetBillPayDrafts();
    const options = vi
      .fn()
      .mockResolvedValue({ printers: [{ id: "office", name: "Office" }], emailAvailable: false });
    if (reason === "failed options read") options.mockRejectedValue(new TypeError("offline"));
    const { el } = await openTablePay({
      getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
      getInvoiceDeliveryOptions: options,
    });
    const sheet = dialog(el)!;
    await expect.poll(() => options.mock.calls.length).toBeGreaterThan(0);
    await sheet.updateComplete;
    expect(invoice(sheet.shadowRoot!)).toBeTruthy();
    if (reason === "failed options read")
      expect(sheet.shadowRoot!.querySelector(".receipt-unavailable")).toBeNull();
  },
);

it("skips the receipt options read on a device with an assigned printer", async () => {
  resetBillPayDrafts();
  const getInvoiceDeliveryOptions = vi
    .fn()
    .mockResolvedValue({ printers: [], emailAvailable: true });
  const { el } = await openTablePay({
    getDeviceEquipment: vi
      .fn()
      .mockResolvedValue({ roles: [roleOf("receipt", BAR_PRINTER, [BAR_PRINTER])] }),
    getInvoiceDeliveryOptions,
  });
  await expect.poll(() => dialog(el)?.equipment?.roles[0]?.resolved?.id).toBe(BAR_PRINTER.id);
  expect(getInvoiceDeliveryOptions).not.toHaveBeenCalled();
});

it("keeps Defer beside Other card machine and disables all four after a wrong address", async () => {
  const root = await pay({ takesManualCard: true, deferredOffered: { state: "offered" } });
  const bar = root.querySelector("wt-foot-button-bar")!;
  const defer = bar.querySelector<HTMLElement>("[data-pay-deferred]");
  const manual = bar.querySelector<HTMLElement>("[data-quiet-pay-manual]");
  expect(defer).toBeTruthy();
  expect(defer!.getBoundingClientRect().top).toBeCloseTo(manual!.getBoundingClientRect().top, 0);
  await userEvent.click(segmentedButton(root, ways, "email")!);
  const input = address(root)!.shadowRoot!.querySelector("input")!;
  await userEvent.fill(input, "ana");
  pastEarlyPress();
  await userEvent.click(defer!);
  const buttons = () => [...bar.querySelectorAll("wt-button")].map((b) => b.disabled);
  await expect.poll(buttons).toEqual([true, true, true, true]);
  await userEvent.fill(input, "ana@example.org");
  await expect.poll(buttons).toEqual([false, false, false, false]);
});
it("tries the options read once more after a lost reply", async () => {
  resetBillPayDrafts();
  const options = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValue({ printers: [], emailAvailable: true });
  const { el } = await openTablePay({
    getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
    getInvoiceDeliveryOptions: options,
  });
  await expect.poll(() => segmentedButton(dialog(el)!.shadowRoot!, ways, "email")).toBeTruthy();
  expect(options).toHaveBeenCalledTimes(2);
});

it("keeps the cursor in the address when turning the phone", async () => {
  const root = await pay();
  await userEvent.click(segmentedButton(root, ways, "email")!);
  await userEvent.fill(address(root)!.shadowRoot!.querySelector("input")!, "ana");
  await page.viewport(844, 390);
  await expect
    .poll(() => root.querySelector(ways)!.getBoundingClientRect().right)
    .toBeLessThan(430);
  expect(address(root)?.shadowRoot?.activeElement?.tagName).toBe("INPUT");
});
it("keeps the other card button focused when Defer becomes available", async () => {
  const root = await pay({ takesManualCard: true });
  const button = root.querySelector<HTMLElement>("[data-quiet-pay-manual]")!;
  button.focus();
  expect(root.activeElement).toBe(button);
  const sheet = root.host as TillBillPayDialog;
  sheet.deferredOffered = { state: "offered" };
  await sheet.updateComplete;
  expect(root.activeElement).toBe(button);
});

it("keeps the sideways links on one line and the bar still when Email opens", async () => {
  await page.viewport(844, 390);
  const root = await pay({ takesManualCard: true, deferredOffered: { state: "offered" } });
  const top = () => root.querySelector(ways)!.getBoundingClientRect().top;
  const before = top();
  await userEvent.click(segmentedButton(root, ways, "email")!);
  expect.soft(top()).toBeCloseTo(before, 0);
  for (const button of root.querySelectorAll(".pay-links wt-button")) {
    const range = document.createRange();
    range.selectNodeContents(button);
    expect.soft(range.getClientRects().length).toBe(1);
  }
});

it("saves the invoice before Defer and keeps the invoice bar off An amount", async () => {
  const saveInvoice = vi.fn().mockResolvedValue(true);
  const root = await pay({
    deferredOffered: { state: "offered" },
    receiptDelivery: { mayPrint: true, emailAvailable: true, saveInvoice },
    invoice: { name: "Acme", receiptAllowed: true, delivery: { by: "print", printer: "Office" } },
  });
  const payDialog = root.host as TillBillPayDialog;
  const defer = vi.fn();
  payDialog.addEventListener("bill-pay-deferred", defer);
  await userEvent.click(segmentedButton(root, ways, "email")!);
  await userEvent.fill(address(root)!.shadowRoot!.querySelector("input")!, "guest@example.org");
  pastEarlyPress();
  await userEvent.click(root.querySelector<HTMLElement>("[data-pay-deferred]")!);
  await vi.waitFor(() => expect(defer).toHaveBeenCalledOnce());
  expect(saveInvoice).toHaveBeenCalledWith("guest@example.org");
  expect(saveInvoice).toHaveBeenCalledBefore(defer);
  payDialog.way = "contribution";
  await payDialog.updateComplete;
  expect(root.querySelector(".invoice-way")).toBeNull();
});

it("saves the bill invoice address before Cash when An amount covers the balance", async () => {
  const saving = deferred<boolean>();
  const saveInvoice = vi.fn(() => saving.promise);
  const root = await pay({
    way: "contribution",
    amount: "120.00",
    receiptDelivery: { mayPrint: true, emailAvailable: true, saveInvoice },
    invoice: { name: "Acme", receiptAllowed: true, delivery: { by: "print", printer: "Office" } },
  });
  const email = segmentedButton(root, ".invoice-way wt-segmented-control", "email");
  expect(email).toBeTruthy();
  await userEvent.click(email!);
  await userEvent.fill(address(root)!.shadowRoot!.querySelector("input")!, "guest@example.org");
  await userEvent.click(root.querySelector<HTMLElement>("[data-quiet-pay-cash]")!);
  expect(saveInvoice).toHaveBeenCalledWith("guest@example.org");
  expect(root.querySelector("[data-cash-pay]")).toBeNull();
  saving.resolve(true);
  await expect.poll(() => root.querySelector("[data-cash-pay]")).not.toBeNull();
});

it("does not describe an assigned printer as missing when this till may not print", async () => {
  const root = await pay({
    equipment: { roles: [roleOf("receipt", BAR_PRINTER, [BAR_PRINTER])] },
    receiptDelivery: { mayPrint: false, emailAvailable: true, invoicePrinter: false },
    invoice: { name: "Acme", receiptAllowed: true, delivery: { by: "print", printer: null } },
  });
  expect(root.querySelector(".invoice-way")).not.toBeNull();
  expect(root.querySelector(".receipt-unavailable")).toBeNull();
});

it("allows Cash without saving an empty invoice address on an email-only device", async () => {
  const saveInvoice = vi.fn();
  const root = await pay({
    receiptDelivery: { mayPrint: false, emailAvailable: true, invoicePrinter: false, saveInvoice },
    invoice: { name: "Acme", receiptAllowed: true, delivery: { by: "print", printer: null } },
  });
  expect(root.querySelector(ways)).toBeNull();
  expect(address(root)?.hasAttribute("required")).toBe(false);
  await userEvent.click(root.querySelector<HTMLElement>("[data-quiet-pay-cash]")!);
  await expect.poll(() => root.querySelector("[data-cash-pay]")).toBeTruthy();
  expect(saveInvoice).not.toHaveBeenCalled();
});

it.each([true, false])(
  "shows the entire sideways invoice address above the foot (saved %s)",
  async (saved) => {
    setLocale("ca-ES");
    await page.viewport(saved ? 844 : 667, 390);
    const root = await pay({
      takesManualCard: true,
      deferredOffered: { state: "offered" },
      invoice: {
        name: "Acme",
        receiptAllowed: true,
        delivery: saved
          ? { by: "email", address: "ana@example.org" }
          : { by: "print", printer: "Office" },
      },
    });
    if (!saved) await userEvent.click(segmentedButton(root, ways, "email")!);
    for (const way of ["print", "email"]) {
      const label = document.createRange();
      label.selectNodeContents(segmentedButton(root, ways, way)!);
      expect.soft(label.getClientRects().length).toBe(1);
    }
    await expect
      .poll(() => address(root)!.getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(
        root.querySelector(".quiet-pay-footer")!.getBoundingClientRect().top + 1,
      );
  },
);

it("asks nothing for an ordinary payment one cent short of the balance", async () => {
  resetBillPayDrafts();
  const { el } = await openTablePay({
    getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], emailAvailable: true }),
    previewBillPayment: vi.fn().mockResolvedValue(cash("119.99", "0.00")),
  });
  const root = dialog(el)!.shadowRoot!;
  await expect.poll(() => segmentedButton(root, ways, "email")).toBeTruthy();
  await choosePayWay(el, "contribution");
  await type(el, "amount", "119.99");
  await reviewAmount(el);
  await expect.poll(() => root.querySelector("[data-quiet-pay-cash]")).toBeTruthy();
  expect(root.querySelector(".receipt-way")).toBeNull();
  await answerOwnReceipt(el, "yes");
  await expect.poll(() => segmentedButton(root, ways, "email")).toBeTruthy();
  const choice = root
    .querySelector(".quiet-pay-controls > [data-pay-own-receipt]")!
    .getBoundingClientRect();
  const amount = root
    .querySelector(".quiet-pay-content > wt-amount-block")!
    .getBoundingClientRect();
  expect(choice.top - amount.bottom).toBe(4);
});

it("emails the bill receipt only after the last equal share", async () => {
  resetBillPayDrafts();
  const requestEmailDelivery = vi.fn().mockResolvedValue({});
  const share = {
    method: "cash" as const,
    entry: null,
    applied: "60.00",
    tendered: "60.00",
    change: "0.00",
  };
  const takeBillPayment = vi
    .fn()
    .mockResolvedValueOnce(
      takenOf({ ...share, id: "first" }, { received: "60.00", outstanding: "60.00" }),
    )
    .mockResolvedValueOnce(
      takenOf(
        { ...share, id: "last" },
        { status: "settled", received: "120.00", outstanding: "0.00" },
        invoiceOf("120.00"),
      ),
    );
  const { el } = await openTablePay({
    getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], emailAvailable: true }),
    previewBillPayment: vi.fn().mockResolvedValue(cash("60.00", "0.00")),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    takeBillPayment,
    requestEmailDelivery,
  });
  const root = dialog(el)!.shadowRoot!;
  const email = () => segmentedButton(root, ways, "email");
  await expect.poll(email).toBeTruthy();
  await choosePayWay(el, "share");
  await splitAmong(el, 2);
  expect(email()).toBeNull();
  await choosePayMethod(el, "cash");
  await takeCash(el, { tendered: "60" });
  await expect.poll(() => paidScreen(el)?.label).toBe("Guest 1 paid");
  await press(el, "[data-pay-next]");
  await expect.poll(email).toBeTruthy();
  expect(
    root.querySelector(ways)!.getBoundingClientRect().top -
      root.querySelector("wt-share-list")!.getBoundingClientRect().bottom,
  ).toBe(16);
  await userEvent.click(email()!);
  await userEvent.fill(address(root)!.shadowRoot!.querySelector("input")!, "ana@example.org");
  await choosePayMethod(el, "cash");
  await takeCash(el, { tendered: "60" });
  await expect
    .poll(() => requestEmailDelivery.mock.calls)
    .toEqual([["wo-4", "ana@example.org", expect.any(String)]]);
  expect(takeBillPayment).toHaveBeenCalledTimes(2);
  expect(takeBillPayment.mock.invocationCallOrder[1]).toBeLessThan(
    requestEmailDelivery.mock.invocationCallOrder[0]!,
  );
});

it("keeps Guest 1 paid when their separate receipt email fails and clears it for Guest 2", async () => {
  resetBillPayDrafts();
  const payment = paymentOf({
    kind: "share",
    shareOf: 2,
    applied: "60.00",
    tendered: "60.00",
    hasTicket: true,
    saleId: "sale-ana",
  });
  const takeBillPayment = vi
    .fn()
    .mockResolvedValue(
      takenOf(payment, { received: "60.00", outstanding: "60.00", payments: [payment] }),
    );
  const emailTransactionInvoice = vi.fn().mockRejectedValue({ code: "mail.address_refused" });
  const { el } = await openTablePay({
    getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], emailAvailable: true }),
    previewBillPayment: vi.fn().mockResolvedValue(cash("60.00", "0.00")),
    takeBillPayment,
    emailTransactionInvoice,
  });
  const root = dialog(el)!.shadowRoot!;
  const email = () => segmentedButton(root, ways, "email");
  await expect.poll(email).toBeTruthy();
  await choosePayWay(el, "share");
  await splitAmong(el, 2);
  await expect
    .poll(() => inDialog(el, "[data-pay-own-receipt] wt-segmented-control"))
    .not.toBeNull();
  await answerOwnReceipt(el, "yes");
  await userEvent.click(email()!);
  await userEvent.fill(address(root)!.shadowRoot!.querySelector("input")!, "ana@example.org");
  await choosePayMethod(el, "cash");
  await takeCash(el, { tendered: "60" });
  await expect
    .poll(() => paidScreen(el)?.shadowRoot?.querySelector('[role="alert"]')?.textContent?.trim())
    .toBe("Receipt not sent");
  expect(paidScreen(el)?.receiptLine).toBe("");
  expect(paidScreen(el)?.label).toBe("Guest 1 paid");
  expect(emailTransactionInvoice.mock.calls).toEqual([
    ["sale-ana", "ana@example.org", expect.any(String)],
  ]);
  expect(takeBillPayment).toHaveBeenCalledOnce();
  expect(takeBillPayment.mock.calls[0]![1]).toMatchObject({ ownReceipt: true });
  await press(el, "[data-pay-next]");
  await expect.poll(email).toBeTruthy();
  await userEvent.click(email()!);
  expect(address(root)!.shadowRoot!.querySelector("input")!.value).toBe("");
});

it("checks an address chosen for a separate receipt at confirmation", async () => {
  await page.viewport(844, 390);
  resetBillPayDrafts();
  const takeBillPayment = vi.fn().mockRejectedValue({ code: "probe.refused", status: 409 });
  const { el } = await openTablePay({
    getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], emailAvailable: true }),
    previewBillPayment: vi.fn(async (_id: string, ask: { method: string }) =>
      ask.method === "cash" ? cash("40.00", "10.00") : wholeCard,
    ),
    takeBillPayment,
  });
  const root = dialog(el)!.shadowRoot!;
  await choosePayWay(el, "share");
  await splitAmong(el, 3);
  await type(el, "tendered", "50");
  await press(el, "[data-pay-continue]");
  await expect.poll(() => inDialog(el, "[data-pay-confirm]")).not.toBeNull();
  expect(inDialog(el, "[data-pay-change]")!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    inDialog(el, "wt-form-actions")!.getBoundingClientRect().top,
  );
  await answerOwnReceipt(el, "yes");
  expect(
    root.querySelector(ways)!.getBoundingClientRect().top -
      root.querySelector('[name="ownReceipt"]')!.getBoundingClientRect().bottom,
  ).toBe(24);
  await userEvent.click(segmentedButton(root, ways, "email")!);
  await userEvent.fill(address(root)!.shadowRoot!.querySelector("input")!, "guest-without-at");
  await press(el, "[data-pay-confirm]");
  expect(address(root)?.shadowRoot?.textContent).toContain("Enter an email address");
  expect(inDialog(el, "[data-pay-confirm]")?.disabled).toBe(true);
  await userEvent.fill(address(root)!.shadowRoot!.querySelector("input")!, "guest@example.org");
  expect(inDialog(el, "[data-pay-confirm]")?.disabled).toBe(false);
  expect(takeBillPayment).not.toHaveBeenCalled();

  const sheet = dialog(el)!;
  const saveInvoice = vi.fn().mockResolvedValue(false);
  sheet.receiptDelivery = { mayPrint: true, emailAvailable: true, saveInvoice };
  sheet.ownInvoice = {
    line: { name: "Acme", receiptAllowed: true, delivery: { by: "print", printer: null } },
  };
  await sheet.updateComplete;
  await userEvent.click(segmentedButton(root, ".invoice-way wt-segmented-control", "email")!);
  await userEvent.fill(address(root)!.shadowRoot!.querySelector("input")!, "ana@example.org");
  await press(el, "[data-pay-confirm]");
  expect(saveInvoice).toHaveBeenCalledWith("ana@example.org", "own");
  expect(takeBillPayment).not.toHaveBeenCalled();
});

async function separateShare() {
  resetBillPayDrafts();
  const { el } = await openTablePay({
    getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], emailAvailable: true }),
    previewBillPayment: vi.fn().mockResolvedValue(cash("40.00", "0.00")),
  });
  const root = dialog(el)!.shadowRoot!;
  await expect.poll(() => segmentedButton(root, ways, "email")).toBeTruthy();
  await choosePayWay(el, "share");
  await splitAmong(el, 3);
  await expect
    .poll(() => inDialog(el, "[data-pay-own-receipt] wt-segmented-control"))
    .not.toBeNull();
  await answerOwnReceipt(el, "yes");
  return root;
}

it("aligns the separate receipt controls below the guests", async () => {
  await page.viewport(1280, 900);
  const root = await separateShare();
  const box = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();
  const receipt = box('[name="ownReceipt"]');
  const delivery = box(ways);
  expect([
    receipt.left - delivery.left,
    receipt.right - delivery.right,
    delivery.top - receipt.bottom,
    receipt.top - box("wt-share-list").bottom,
  ]).toEqual([0, 0, 24, 16]);
});

it("shows the receipt choice beside three guests sideways and reveals the email address", async () => {
  await page.viewport(844, 390);
  const root = await separateShare();
  const email = segmentedButton(root, ways, "email")!;
  const foot = root.querySelector(".quiet-pay-footer")!.getBoundingClientRect().top;
  expect(email.getBoundingClientRect().bottom).toBeLessThanOrEqual(foot);
  expect(email.getBoundingClientRect().right).toBeLessThanOrEqual(
    root.querySelector("wt-share-list")!.getBoundingClientRect().left,
  );
  email.click();
  await expect
    .poll(() => address(root)?.shadowRoot?.querySelector("input")?.getBoundingClientRect().bottom)
    .toBeLessThanOrEqual(foot);
  expect(root.querySelector("wt-share-list")!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    root.querySelector("wt-top-bar")!.getBoundingClientRect().bottom,
  );
});
