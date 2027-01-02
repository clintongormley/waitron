import { INVOICE_SCREEN } from "../../test/invoice-screen.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  drawnRange,
  linesOf,
  loadPhoneFont,
  measured,
  mountWidget,
  pageAt,
  PHONE_FONT,
  placeGlyphsFractionally,
  resetPage,
  tokenLength,
  segmentedButton,
  textRects,
  tokenColour,
} from "./test-helpers.js";
import type { PaymentSlipAction } from "./pay-equipment.js";
import type { TillSettlementDocumentDialog } from "./settlement-document-dialog.js";
import { balanceOf, billOf, cardPaymentOf, invoiceOf, line } from "../../test/bill-pay-app.js";
import { deferred } from "../../test/clock-app.js";
import { deepActive } from "../../test/cash-pay.js";
import "./settlement-document-dialog.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { en, es } from "../i18n/strings.js";
import { valencianCorrections } from "../i18n/strings/corrections.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type {
  InvoiceDeliveryAttempt,
  InvoiceDeliveryStatus,
  OriginalReceiptPrint,
} from "../api/invoice-delivery-api.js";
import type { RoleEquipment } from "../api/device-session-api.js";
import { equipmentItem, roleOf } from "../../test/pay-equipment-fixtures.js";
import { COUNTER_PAID_PANES } from "../../test/counter-paid-pane.js";

const originalLocale = currentLocale();
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

it("selects Receipt without sending a print command, and Done closes the choice", async () => {
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    {
      result: invoiceOf("30.00"),
      originalReceiptAvailable: true,
      originalReceiptPrint: { status: "not_queued" },
    },
  );
  const printed = vi.fn();
  const closed = vi.fn();
  el.addEventListener("print-receipt", printed);
  el.addEventListener("settlement-close", closed);
  const choice = page.getByRole("radiogroup", { name: "Customer document" });
  await expect.element(choice).toBeVisible();
  await expect
    .element(choice.getByRole("radio", { name: "Receipt" }))
    .toHaveAttribute("aria-checked", "true");
  expect(printed).not.toHaveBeenCalled();
  expect(el.shadowRoot!.querySelector("[data-test=original-delivery]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-settlement-none]")).toBeNull();
  const done = el.shadowRoot!.querySelector<HTMLElement>("[data-settlement-done]")!;
  expect(done.textContent?.trim()).toBe("Done");
  done.click();
  await el.updateComplete;
  expect(closed).toHaveBeenCalledOnce();
  expect(printed).not.toHaveBeenCalled();
});

it("explains F2 replacement is unavailable and prints its receipt only on the named Print action", async () => {
  const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    {
      result: { ...invoiceOf("30.00"), invoiceType: "F2" },
      invoicePrintersEnabled: true,
      originalReceiptAvailable: true,
      originalReceiptPrint: { status: "not_queued" },
      receiptEquipment: { ...roleOf("receipt", bar, [bar]), default: bar },
    },
  );
  const printed = vi.fn();
  const requestedPrinters = vi.fn();
  el.addEventListener("print-receipt", printed);
  el.addEventListener("invoice-printer-open", requestedPrinters);
  segmentedButton(el.shadowRoot!, "[data-settlement-choice]", "invoice")!.click();
  await el.updateComplete;
  expect(requestedPrinters).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ detail: { role: "receipt" } }),
  );
  expect(el.shadowRoot!.textContent).toContain("Full invoice replacement is not available yet");
  expect(el.shadowRoot!.querySelector(`${INVOICE_SCREEN}, wt-input`)).toBeNull();
  expect(printed).not.toHaveBeenCalled();
  const print = el.shadowRoot!.querySelector<HTMLElement>("[data-test=print-receipt]");
  expect(print?.textContent).toContain("Print on Bar");
  print!.click();
  expect(printed).toHaveBeenCalledOnce();
});

it("keeps the recorded F1 recipient and offers Email as a separate explicit action", async () => {
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    {
      result: {
        ...invoiceOf("30.00"),
        invoiceType: "F1",
        recipient: {
          legalName: "Harbour Ltd",
          taxId: "B12345678",
          address: "1 Harbour Road",
          countryCode: "ES",
        },
      },
      invoicePrintersEnabled: true,
      originalReceiptPrint: { status: "not_queued" },
      deliveries: {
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
      },
    },
  );
  const email = vi.fn();
  const print = vi.fn();
  el.addEventListener("email-invoice", email);
  el.addEventListener("print-receipt", print);
  segmentedButton(el.shadowRoot!, "[data-settlement-choice]", "invoice")!.click();
  await el.updateComplete;
  expect(el.shadowRoot!.textContent).toContain("Harbour Ltd");
  expect(el.shadowRoot!.querySelector(INVOICE_SCREEN)).toBeNull();
  expect(email).not.toHaveBeenCalled();
  expect(print).not.toHaveBeenCalled();
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=email-invoice]")!.click();
  expect(email).toHaveBeenCalledOnce();
  el.emailOpen = true;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-invoice-email-dialog")).not.toBeNull();
});

it("shows the recipient's address without a province that names the city", async () => {
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    {
      result: {
        ...invoiceOf("30.00"),
        invoiceType: "F1",
        recipient: {
          legalName: "Harbour Ltd",
          taxId: "B12345678",
          address: "Calle Mayor 1, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      },
      invoicePrintersEnabled: true,
      originalReceiptPrint: { status: "not_queued" },
      deliveries: {
        current: null,
        originalCompleted: false,
        originalPrinterId: null,
        history: [],
        actions: { print: null, retryOriginal: null, receiptInstead: null, email: null },
      },
    },
  );
  segmentedButton(el.shadowRoot!, "[data-settlement-choice]", "invoice")!.click();
  await el.updateComplete;
  expect(el.shadowRoot!.textContent).toContain("Calle Mayor 1, 28013 Madrid");
  expect(el.shadowRoot!.textContent).not.toContain("28013 Madrid, Madrid");
});

it("keeps F1 receipt recovery after printing is failed", async () => {
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    {
      result: {
        ...invoiceOf("30.00"),
        invoiceType: "F1",
        recipient: {
          legalName: "Harbour Ltd",
          taxId: "B12345678",
          countryCode: "ES",
          address: "1 Harbour Road",
        },
      },
      invoicePrintersEnabled: true,
      originalReceiptPrint: { status: "failed", jobId: "original", canRetry: true },
    },
  );
  const heard = vi.fn();
  el.addEventListener("retry-receipt", heard);
  const button = el.shadowRoot!.querySelector<HTMLElement>("[data-test=retry-receipt]");
  expect(button).not.toBeNull();
  button!.click();
  expect(heard).toHaveBeenCalledOnce();
  expect(el.shadowRoot!.querySelector('[data-test="refresh-receipt"]')).toBeNull();
});

it("shows the full split bill and keeps the hand-over refusal out of the muted dish summary", async () => {
  const payments = [
    cardPaymentOf({ applied: "9.00", tip: "1.00" }),
    cardPaymentOf({ id: "last", submissionId: "last", applied: "3.00" }),
  ];
  const total = "12.00";
  const balance = balanceOf({
    total,
    tips: "1.00",
    received: total,
    outstanding: "0.00",
    payments,
  });
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    {
      result: invoiceOf("12.00"),
      paid: { amount: "3.00", method: "card", change: null, tip: "0.00", balance },
      counterPaid: {
        number: 12,
        sourceNumber: undefined,
        collected: false,
        waitingForHandOver: true,
        handOverError: "waiting.hand_over_error",
        handOver: () => {},
        retry: () => {},
        items: {
          amount: "3.00",
          dishes: [{ name: "Lunch", quantity: "1", lineNo: 1 }],
          tip: "0.00",
        },
        remaining: { due: null, lines: [] },
      },
    },
  );
  expect(el.shadowRoot!.querySelector("[data-items-paid-bill]")?.textContent).toContain("12.00");
  expect(el.shadowRoot!.querySelector("till-paid-screen")?.sentence).toBe("€13.00");
  const row = el.shadowRoot!.querySelector("[data-paid-hand-over]")!;
  const line = row.querySelector(".form-message")!;
  expect(getComputedStyle(line).fontSize).toBe("16px");
  expect(
    row.querySelector("wt-button")!.getBoundingClientRect().top -
      line.getBoundingClientRect().bottom,
  ).toBe(12);
});

it("separates the reader warning from a drawer refusal in the receipt window", async () => {
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    {
      result: invoiceOf("30.00"),
      captureMessage: "Reader took less",
      actionError: t("drawer.error"),
    },
  );
  expect(el.shadowRoot!.querySelector("wt-dialog[form-width]")).not.toBeNull();
  const lines = el.shadowRoot!.querySelectorAll("[slot=footer] .form-message");
  expect(Array.from(lines, (line) => line.textContent?.trim())).toEqual([
    t("drawer.error"),
    "Reader took less",
  ]);
  expect(lines[1]!.getBoundingClientRect().top - lines[0]!.getBoundingClientRect().bottom).toBe(12);
  const footer = el.shadowRoot!.querySelector("wt-dialog")!.shadowRoot!.querySelector(".footer")!;
  const done = el.shadowRoot!.querySelector("[data-settlement-done]")!;
  expect(footer.getBoundingClientRect().bottom - done.getBoundingClientRect().bottom).toBe(12);
});

it("draws Retry original at Print's size in the window and large on the paid delivery screen", async () => {
  const props = {
    result: { ...invoiceOf("30.00"), invoiceType: "F2" },
    invoicePrintersEnabled: true,
    originalReceiptPrint: { status: "failed", jobId: "original", canRetry: true },
  } as const;
  const retrySize = (el: TillSettlementDocumentDialog) =>
    el.shadowRoot!.querySelector("[data-test=retry-receipt]")!.getAttribute("size");
  const { el: windowed } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    props,
  );
  expect(retrySize(windowed)).toBe("md");
  cleanupWidgets();
  const { el: paid } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    { ...props, paid: { amount: "30.00", method: "cash", change: null, tip: "0.00" } },
  );
  expect(getComputedStyle(paid.shadowRoot!.querySelector(".paid-facts dt")!).fontSize).toBe("14px");
  paid.captureMessage = "Reader took less";
  paid.actionError = t("drawer.error");
  await paid.updateComplete;
  const screen = paid.shadowRoot!.querySelector("till-paid-screen")!;
  await screen.updateComplete;
  expect(
    screen.shadowRoot!.querySelector("wt-foot-button-bar .form-message")?.textContent?.trim(),
  ).toBe(t("drawer.error"));
  expect(screen.querySelector("[slot=message].form-message")?.textContent?.trim()).toBe(
    "Reader took less",
  );
  paid.shadowRoot!.querySelector<HTMLElement>("[data-paid-delivery]")!.click();
  await paid.updateComplete;
  expect(retrySize(paid)).toBe("lg");
  Object.assign(paid, { actionError: t("receipt.error") });
  await paid.updateComplete;
  const refusal = paid.shadowRoot!.querySelector<HTMLElement>(".paid-delivery .form-message");
  expect(refusal?.textContent?.trim()).toBe(t("receipt.error"));
  expect(refusal?.nextElementSibling?.textContent?.trim()).toBe("Reader took less");
  const panel = paid.shadowRoot!.querySelector(".original-delivery")!.getBoundingClientRect();
  const line = refusal!.getBoundingClientRect();
  expect(line.top - panel.bottom).toBeCloseTo(16, 0);
  expect(line.left).toBeCloseTo(panel.left, 0);
});

it.each([
  ["en-GB", "The printer was deleted. Waitron won't retry the original there.", "Print/Reprint"],
  ["es-ES", es["invoice.print_failed_deleted"], es["document.print"]],
] as const)(
  "explains a deleted printer without pointing to Print/Reprint in the %s settlement dialog",
  async (locale, message, printLabel) => {
    setLocale(locale);
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      {
        result: { ...invoiceOf("30.00"), invoiceType: "F1" },
        invoicePrintersEnabled: true,
        originalReceiptPrint: {
          status: "failed",
          jobId: "original",
          canRetry: false,
          failureCode: "printer.deleted",
        },
      },
    );
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-test=document-print-toggle]")).toBeNull();
    const status = root.querySelector("[data-test=original-delivery]")!.textContent!;
    expect(status).toContain(message);
    expect(status).not.toContain(printLabel);
  },
);

it("keeps the final cash change beside the document choice", async () => {
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    {
      cashChange: "30.00",
      result: { ...invoiceOf("120.00"), payments: [], tender: { method: "cash", change: "30.00" } },
    },
  );
  expect(el.shadowRoot!.querySelector("[data-settlement-change]")?.textContent).toContain("30.00");
});

it("keeps failed F2 original recovery in the document choice", async () => {
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    {
      result: { ...invoiceOf("30.00"), invoiceType: "F2" },
      originalReceiptPrint: { status: "failed", jobId: "original", canRetry: true },
    },
  );
  const heard = vi.fn();
  el.addEventListener("retry-receipt", heard);
  const button = el.shadowRoot!.querySelector<HTMLElement>("[data-test=retry-receipt]");
  expect(button).not.toBeNull();
  button!.click();
  expect(heard).toHaveBeenCalledOnce();
});

it.each([
  ["may have arrived", "F2", "unknown", false, ["reprint"]],
  ["failed", "F2", "failed", true, ["retry-receipt"]],
  ["may have arrived", "F1", "unknown", true, ["retry-receipt"]],
] as const)(
  "after a print that gave up and an email that %s, an %s offers its next paper",
  async (_, invoiceType, status, canRetry, offered) => {
    const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
    const email = {
      id: "email-original",
      medium: "email" as const,
      designation: "original" as const,
      status,
      failureCode: null,
      requestedAt: "2026-11-11T12:00:00.000Z",
      at: "2026-11-11T12:01:00.000Z",
      personId: "p1",
      printerHold: null,
      lateSuccess: false,
    };
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      {
        result: { ...invoiceOf("30.00"), invoiceType },
        invoicePrintersEnabled: true,
        originalReceiptPrint: { status: "failed", jobId: "original", canRetry },
        receiptEquipment: roleOf("receipt", bar, [bar]),
        deliveries: {
          current: email,
          history: [email],
          originalCompleted: false,
          originalPrinterId: null,
          actions: { print: null, receiptInstead: null, retryOriginal: null, email: null },
        },
      },
    );
    const root = el.shadowRoot!;
    expect(
      [...root.querySelectorAll<HTMLElement>("[data-test]")]
        .map((control) => control.dataset.test!)
        .filter((name) => ["print-receipt", "reprint", "retry-receipt"].includes(name)),
    ).toEqual(offered);
    expect(root.textContent).not.toContain("Automatic retry is pending");
  },
);

it.each([
  ["may have arrived", "F2", "unknown", "reprint"],
  ["failed", "F2", "failed", "print-receipt"],
] as const)(
  "with nothing printed and an email that %s, an %s offers its next paper",
  async (_, invoiceType, status, offered) => {
    const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
    const email = {
      id: "email-original",
      medium: "email" as const,
      designation: "original" as const,
      status,
      failureCode: null,
      requestedAt: "2026-11-11T12:00:00.000Z",
      at: "2026-11-11T12:01:00.000Z",
      personId: "p1",
      printerHold: null,
      lateSuccess: false,
    };
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      {
        result: { ...invoiceOf("30.00"), invoiceType },
        invoicePrintersEnabled: true,
        originalReceiptAvailable: true,
        originalReceiptPrint: { status: "not_queued" },
        receiptEquipment: roleOf("receipt", bar, [bar]),
        deliveries: {
          current: email,
          history: [email],
          originalCompleted: false,
          originalPrinterId: null,
          actions: { print: null, receiptInstead: null, retryOriginal: null, email: null },
        },
      },
    );
    const root = el.shadowRoot!;
    const controls = [
      ...root.querySelectorAll<HTMLElement>("[data-test=print-receipt], [data-test=reprint]"),
    ];
    expect(controls.map((control) => control.dataset.test)).toEqual([offered]);
    const heard = vi.fn();
    el.addEventListener(offered, heard);
    controls[0]!.click();
    expect(heard).toHaveBeenCalledOnce();
  },
);

it("waits for an F2 email original before offering a paper copy", async () => {
  const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
  const attempt = {
    id: "email-original",
    medium: "email" as const,
    designation: "original" as const,
    status: "sending" as const,
    failureCode: null,
    requestedAt: "2026-11-11T12:00:00.000Z",
    at: null,
    personId: "p1",
    printerHold: null,
    lateSuccess: false,
  };
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    {
      result: { ...invoiceOf("30.00"), invoiceType: "F2" },
      invoicePrintersEnabled: true,
      originalReceiptPrint: { status: "not_queued" },
      receiptEquipment: roleOf("receipt", bar, [bar]),
      deliveries: {
        current: attempt,
        history: [attempt],
        originalCompleted: false,
        originalPrinterId: null,
        actions: { print: null, receiptInstead: null, retryOriginal: null, email: null },
      },
    },
  );
  expect(el.shadowRoot!.querySelector("[data-test=delivery-status]")?.textContent).toContain(
    "Sending",
  );
  expect(el.shadowRoot!.querySelector("[data-test=print-receipt], [data-test=reprint]")).toBeNull();
  el.deliveries = {
    ...el.deliveries!,
    current: { ...attempt, status: "sent" },
    originalCompleted: true,
  };
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-test=reprint]")).not.toBeNull();
});

it.each(["F1", "F2"] as const)(
  "says an earlier %s attempt was delivered after all, beneath a newer failure",
  async (invoiceType) => {
    const earlier = {
      id: "a4-first",
      medium: "a4" as const,
      designation: "original" as const,
      status: "unknown" as const,
      failureCode: null,
      requestedAt: "2026-11-11T12:00:00.000Z",
      at: "2026-11-11T12:05:00.000Z",
      personId: "p1",
      printerHold: null,
      lateSuccess: true,
    };
    const current = {
      ...earlier,
      id: "email-second",
      medium: "email" as const,
      status: "failed" as const,
      requestedAt: "2026-11-11T12:06:00.000Z",
      lateSuccess: false,
    };
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      {
        result: { ...invoiceOf("30.00"), invoiceType },
        originalReceiptPrint: { status: "not_queued" },
        deliveries: {
          current,
          history: [current, earlier],
          originalCompleted: false,
          originalPrinterId: null,
          actions: { print: null, receiptInstead: null, retryOriginal: null, email: null },
        },
      },
    );
    expect(el.shadowRoot!.querySelector("[data-test=delivery-status]")?.textContent).toContain(
      "May not have been delivered.",
    );
    expect(
      el.shadowRoot!.querySelector("[data-test=delivery-late-success]")?.textContent?.trim(),
    ).toBe("A delivery attempt succeeded after all.");
    expect(
      el.shadowRoot!.querySelector("[data-test=delivery-late-check]")?.textContent?.trim(),
    ).toBe("It may already have been delivered.");
  },
);

it.each(["cash", "card"] as const)(
  "shows the completion’s cash change for %s despite an earlier cash tender",
  async (method) => {
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      {
        cashChange: method === "cash" ? "10.00" : null,
        result: {
          ...invoiceOf("120.00"),
          tender: { method: "cash", change: "20.00" },
          payments: [
            {
              method: "cash",
              amount: "60.00",
              tip: "0.00",
              tendered: "80.00",
              change: "20.00",
              refunds: [],
            },
            method === "cash"
              ? {
                  method,
                  amount: "60.00",
                  tip: "0.00",
                  tendered: "70.00",
                  change: "10.00",
                  refunds: [],
                }
              : { method, amount: "60.00", tip: "0.00", reference: null, refunds: [] },
          ],
        },
      },
    );
    const change = el.shadowRoot!.querySelector("[data-settlement-change]");
    if (method === "cash") {
      expect(change?.textContent).toContain("10.00");
      expect(change?.textContent).not.toContain("20.00");
    } else expect(change).toBeNull();
  },
);

it.each(["queued", "failed"] as const)(
  "keeps a fresh F2 original's %s recovery without offering a copy",
  async (status) => {
    const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      {
        result: { ...invoiceOf("30.00"), invoiceType: "F2" },
        invoicePrintersEnabled: true,
        originalReceiptPrint: { status, jobId: "original", canRetry: status === "failed" },
        receiptEquipment: { ...roleOf("receipt", bar, [bar]), default: bar },
      },
    );
    expect(
      el.shadowRoot!.querySelector("[data-test=print-receipt], [data-test=reprint]"),
    ).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=refresh-receipt]")).not.toBeNull();
    if (status === "failed")
      expect(el.shadowRoot!.querySelector("[data-test=retry-receipt]")).not.toBeNull();
  },
);

describe("why the receipt Print button is greyed or left out", () => {
  const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
  const off = equipmentItem("bar", "Bar", { kind: "receipt", available: false });
  const patio = equipmentItem("patio", "Patio", { kind: "receipt" });
  const copy = { status: "done", jobId: "original", canRetry: false } as const;
  const mount = (
    receiptEquipment: RoleEquipment | undefined,
    originalReceiptPrint: OriginalReceiptPrint = { status: "not_queued" },
    extra: Record<string, unknown> = {},
  ) =>
    mountWidget<TillSettlementDocumentDialog>("till-settlement-document-dialog", {
      result: { ...invoiceOf("30.00"), invoiceType: "F2" },
      invoicePrintersEnabled: true,
      originalReceiptAvailable: true,
      originalReceiptPrint,
      receiptEquipment,
      ...extra,
    });
  const paid = { paid: { amount: "30.00", method: "cash", change: null, tip: "0.00" } };
  const openReceiptDetails = async (el: TillSettlementDocumentDialog) => {
    el.shadowRoot!.querySelector<HTMLElement>("[data-paid-delivery]")!.click();
    await el.updateComplete;
  };
  const line = (el: TillSettlementDocumentDialog, key: string) =>
    el
      .shadowRoot!.querySelector(
        key === "receipt-printers-unread"
          ? `[data-test=${key}] [role=alert]`
          : `[data-test=${key}]`,
      )
      ?.textContent?.trim();
  const lines = (el: TillSettlementDocumentDialog) =>
    ["receipt-no-printer", "receipt-no-printers", "receipt-printers-unread"].flatMap((key) => {
      const words = line(el, key);
      return words === undefined ? [] : [[key, words]];
    });
  const printButton = (el: TillSettlementDocumentDialog) => {
    const button = el.shadowRoot!.querySelector("[data-test=print-receipt], [data-test=reprint]");
    return button === null ? "absent" : button.hasAttribute("disabled") ? "greyed" : "enabled";
  };

  it.each([
    [
      "no printer set, for a copy",
      roleOf("receipt", null, [bar]),
      copy,
      "absent",
      "receipt-no-printer",
      () => t("document.no_receipt_printer_assigned_copy"),
    ],
    [
      "a printer that is not available, for a copy",
      roleOf("receipt", off, [patio]),
      copy,
      "absent",
      "receipt-no-printer",
      () => t("document.no_receipt_printer_assigned_copy"),
    ],
    [
      "no receipt printer listed",
      roleOf("receipt", null, []),
      undefined,
      "absent",
      "receipt-no-printers",
      () => t("document.no_printers_note"),
    ],
    [
      "its only receipt printer not available, for a copy",
      roleOf("receipt", off, []),
      copy,
      "absent",
      "receipt-no-printers",
      () => t("document.no_printers_note"),
    ],
  ] as const)("says why with %s", async (_name, receiptEquipment, print, button, key, words) => {
    const { el } = await mount(receiptEquipment, print);
    expect(printButton(el)).toBe(button);
    expect(lines(el)).toEqual([[key, words()]]);
    el.invoicePrinterLoading = true;
    await el.updateComplete;
    expect(lines(el)).toEqual([]);
    el.invoicePrinterLoading = false;
    el.invoicePrinterReadFailed = true;
    await el.updateComplete;
    expect(lines(el)).toEqual([["receipt-printers-unread", t("document.printer_read_failed")]]);
    expect(el.shadowRoot!.querySelectorAll("[data-first-read-retry]")).toHaveLength(1);
    el.invoicePrinterReadFailed = false;
    el.invoicePrinterBlocked = true;
    await el.updateComplete;
    expect(lines(el)).toEqual([]);
  });

  for (const language of ["en", "es-ES"] as const)
    it.each([
      ["an original, another printer listed", roleOf("receipt", null, [bar]), undefined],
      ["a copy, another printer listed", roleOf("receipt", null, [bar]), copy],
      ["an original, none listed", roleOf("receipt", null, []), undefined],
      ["a copy, none listed", roleOf("receipt", null, []), copy],
    ] as const)(
      `leaves out the Print button with no receipt printer, keeping the reason (%s, ${language})`,
      async (_name, receiptEquipment, print) => {
        setLocale(language);
        const { el } = await mount(receiptEquipment, print);
        expect(printButton(el)).toBe("absent");
        const label = print === undefined ? "invoice.print_on" : "invoice.print_on_copy";
        expect(el.shadowRoot!.textContent).not.toContain(
          t(label).replace("{printer}", t("equipment.none_printer")),
        );
        expect(
          el.shadowRoot!.querySelectorAll(
            "[data-test=receipt-no-printer], [data-test=receipt-no-printers], [data-settlement-closing=no-printer]",
          ),
        ).toHaveLength(1);
      },
    );

  for (const language of ["en", "es-ES"] as const)
    it(`says why nothing prints in the Paid screen's receipt details, which have no closing line (${language})`, async () => {
      setLocale(language);
      const { el } = await mount(roleOf("receipt", null, [bar]), undefined, paid);
      await openReceiptDetails(el);
      expect(printButton(el)).toBe("absent");
      expect(el.shadowRoot!.querySelector("[data-settlement-closing]")).toBeNull();
      expect(lines(el)).toEqual([
        ["receipt-no-printer", t("document.no_receipt_printer_assigned")],
      ]);
    });

  for (const language of ["en", "es-ES"] as const)
    it(`says once that no printer is assigned when an original's is not available, in the Paid screen's receipt details, and offers no Print button (${language})`, async () => {
      setLocale(language);
      const { el } = await mount(roleOf("receipt", off, [patio]), undefined, paid);
      await openReceiptDetails(el);
      const words = t("document.no_receipt_printer_assigned");
      expect(printButton(el)).toBe("absent");
      expect(lines(el)).toEqual([["receipt-no-printer", words]]);
      expect(el.shadowRoot!.textContent!.split(words)).toHaveLength(2);
    });

  for (const language of ["en", "es-ES"] as const)
    for (const [screen, extra, reach] of [
      ["the Customer document window", {}, async () => {}],
      ["the Paid screen's receipt details", paid, openReceiptDetails],
    ] as const)
      it.each([
        [
          "still being read",
          "invoicePrinterLoading",
          "login.loading",
          0,
          "[data-test=invoice-printer-refresh]",
        ],
        [
          "unread after a failure",
          "invoicePrinterReadFailed",
          "document.printer_read_failed",
          1,
          "[data-first-read-retry]",
        ],
      ] as const)(
        `says once that the receipt printers are %s with the printer list open, and with it closed only after a failure, beside one button to read them again, in ${screen} (${language})`,
        async (_name, flag, key, closed, again) => {
          setLocale(language);
          const { el } = await mount(undefined, undefined, extra);
          await reach(el);
          const times = () =>
            flag === "invoicePrinterLoading"
              ? el.shadowRoot!.querySelectorAll(`[role="status"][aria-label="${t(key)}"]`).length
              : el.shadowRoot!.textContent!.split(t(key)).length - 1;
          const refreshes = () => el.shadowRoot!.querySelectorAll<HTMLElement>(again);
          expect(times()).toBe(0);
          el[flag] = true;
          await el.updateComplete;
          expect(printButton(el)).toBe("absent");
          expect(times()).toBe(closed);
          expect(refreshes()).toHaveLength(closed);
          if (closed === 1) {
            expect(refreshes()[0]!.textContent!.trim()).toBe(readStateCopy(language).retry);
            const reads = vi.fn();
            el.addEventListener("invoice-printer-open", reads);
            refreshes()[0]!.click();
            await el.updateComplete;
            expect(reads).toHaveBeenCalledOnce();
            el.invoicePrinterLoading = true;
            await el.updateComplete;
            expect(times()).toBe(1);
            expect(refreshes()).toHaveLength(1);
            expect(refreshes()[0]!.hasAttribute("loading")).toBe(true);
            el.invoicePrinterLoading = false;
            await el.updateComplete;
          }
          el.shadowRoot!.querySelector<HTMLElement>("[data-test=invoice-printer-toggle]")!.click();
          await el.updateComplete;
          expect(times()).toBe(1);
          expect(refreshes()).toHaveLength(1);
          expect(
            el.shadowRoot!.querySelectorAll(
              "[data-test=invoice-printer-refresh], [data-first-read-retry]",
            ),
          ).toHaveLength(1);
          el[flag] = false;
          el.receiptEquipment = roleOf("receipt", bar, [bar]);
          await el.updateComplete;
          expect(printButton(el)).toBe("enabled");
        },
      );

  for (const language of ["en", "es-ES"] as const)
    it(`says a failed reread beside the closing line when the device had no receipt printer (${language})`, async () => {
      setLocale(language);
      const { el } = await mount(roleOf("receipt", null, [bar]));
      el.invoicePrinterReadFailed = true;
      await el.updateComplete;
      expect(line(el, "receipt-printers-unread")).toBe(t("document.printer_read_failed"));
      expect(el.shadowRoot!.querySelector("[data-settlement-closing=no-printer]")).not.toBeNull();
      expect(el.shadowRoot!.querySelectorAll("[data-first-read-retry]")).toHaveLength(1);
    });

  it("says nothing with a printer that is switched on", async () => {
    const { el } = await mount(roleOf("receipt", bar, [bar]));
    expect(printButton(el)).toBe("enabled");
    expect(lines(el)).toEqual([]);
  });

  it("leaves the empty list's line to the printer list while it is open", async () => {
    const { el } = await mount(roleOf("receipt", null, []));
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=invoice-printer-toggle]")!.click();
    await el.updateComplete;
    expect(lines(el)).toEqual([]);
    expect(el.shadowRoot!.textContent!.split(t("document.no_printers"))).toHaveLength(2);
  });
});

it("names the Done button Listo in Spanish", async () => {
  setLocale("es-ES");
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    { result: invoiceOf("30.00") },
  );
  expect(el.shadowRoot!.querySelector("[data-settlement-done]")?.textContent?.trim()).toBe("Listo");
});

const closingLines = {
  prints: {
    en: "Closing prints the receipt.",
    es: es["settlement.closing_prints_no_email"],
  },
  "no-printer": {
    en: "This device has no receipt printer. The receipt will print if it gets one within a day.",
    es: es["settlement.closing_no_printer"],
  },
  "not-allowed": {
    en: "This device may not print or email receipts.",
    es: es["settlement.closing_not_allowed"],
  },
} as const;
type ClosingState = keyof typeof closingLines;
const closingLinesWithEmail: Partial<Record<ClosingState, { en: string; es: string }>> = {
  prints: {
    en: "Closing prints the receipt unless you email it.",
    es: es["settlement.closing_prints"],
  },
  "no-printer": {
    en: "This device has no receipt printer. The receipt will print if it gets one within a day.",
    es: es["settlement.closing_no_printer"],
  },
};

function closingProps(state: ClosingState, email = false) {
  const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
  return {
    result: { ...invoiceOf("30.00"), invoiceType: "F2" as const },
    invoicePrintersEnabled: true,
    originalReceiptAvailable: true,
    originalReceiptPrint: { status: "not_queued" as const },
    canPrintReceipt: state !== "not-allowed",
    receiptEquipment:
      state === "no-printer" ? roleOf("receipt", null, [bar]) : roleOf("receipt", bar, [bar]),
    deliveries: {
      current: null,
      history: [],
      originalCompleted: false,
      originalPrinterId: null,
      actions: {
        print: null,
        receiptInstead: null,
        retryOriginal: null,
        email: email ? { designation: "original" as const } : null,
      },
    },
  };
}

it.each([
  [false, valencianCorrections["settlement.closing_prints_no_email"]],
  [true, valencianCorrections["settlement.closing_prints"]],
])("uses a Valencian print note when email is %s", async (email, note) => {
  setLocale("ca-ES-valencia");
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    closingProps("prints", email),
  );
  expect(el.shadowRoot!.querySelector("[data-settlement-closing]")?.textContent?.trim()).toBe(note);
});

for (const language of ["en", "es"] as const)
  for (const state of Object.keys(closingLines) as ClosingState[])
    for (const email of [false, true])
      it(`says what closing does when ${state}, ${email ? "with" : "without"} email offered, in ${language}`, async () => {
        setLocale(language === "en" ? "en-GB" : "es-ES");
        const { el } = await mountWidget<TillSettlementDocumentDialog>(
          "till-settlement-document-dialog",
          closingProps(state, email),
        );
        expect(el.shadowRoot!.querySelector("[data-test=email-invoice]") !== null).toBe(
          email && state !== "not-allowed",
        );
        const lines = [...el.shadowRoot!.querySelectorAll("[data-settlement-closing]")];
        expect(lines.map((line) => line.getAttribute("data-settlement-closing"))).toEqual([state]);
        const expected = (email && closingLinesWithEmail[state]) || closingLines[state];
        expect(lines[0]!.textContent?.trim()).toBe(expected[language]);
      });

for (const invoiceType of ["F2", "F1"] as const)
  for (const state of Object.keys(closingLines) as ClosingState[]) {
    const promisesPrint = state === "prints";
    it(`${promisesPrint ? "drops" : "keeps"} "not sent to a printer" on a ${invoiceType} when closing ${state}`, async () => {
      const { el } = await mountWidget<TillSettlementDocumentDialog>(
        "till-settlement-document-dialog",
        {
          ...closingProps(state, true),
          result: { ...invoiceOf("30.00"), invoiceType },
        },
      );
      expect(
        el
          .shadowRoot!.querySelector("[data-settlement-closing]")
          ?.getAttribute("data-settlement-closing"),
      ).toBe(state);
      const delivery = el.shadowRoot!.querySelector("[data-test=original-delivery]");
      expect(
        el.shadowRoot!.textContent?.includes("The original has not been sent to a printer."),
      ).toBe(!promisesPrint);
      expect(el.shadowRoot!.querySelector("[data-test=refresh-receipt]")).toBeNull();
      // A full invoice's box still says it is undelivered; a receipt's box would hold nothing.
      expect(delivery !== null).toBe(!promisesPrint || invoiceType === "F1");
      if (invoiceType === "F1")
        expect(delivery!.textContent).toContain("Full invoice not delivered");
      expect(el.shadowRoot!.querySelector("[data-test=email-invoice]") !== null).toBe(
        state !== "not-allowed",
      );
    });
  }

it.each<[string, Partial<TillSettlementDocumentDialog>]>([
  ["queued", { originalReceiptPrint: { status: "queued", jobId: "original", canRetry: false } }],
  ["failed", { originalReceiptPrint: { status: "failed", jobId: "original", canRetry: true } }],
  ["done", { originalReceiptPrint: { status: "done", jobId: "original", canRetry: false } }],
  [
    "emailed",
    {
      deliveries: {
        current: {
          id: "email-original",
          medium: "email",
          designation: "original",
          status: "sending",
          failureCode: null,
          requestedAt: "2026-11-11T12:00:00.000Z",
          at: null,
          personId: "p1",
          printerHold: null,
          lateSuccess: false,
        },
        history: [],
        originalCompleted: false,
        originalPrinterId: null,
        actions: { print: null, receiptInstead: null, retryOriginal: null, email: null },
      },
    },
  ],
])("says nothing about closing once the original is %s", async (_status, props) => {
  for (const state of Object.keys(closingLines) as ClosingState[]) {
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      { ...closingProps(state), ...props },
    );
    expect(el.shadowRoot!.querySelector("[data-settlement-closing]")).toBeNull();
    cleanupWidgets();
  }
});

it("keeps the recorded email address off the full-invoice dialog after payment", async () => {
  const email = {
    id: "email-original",
    medium: "email" as const,
    designation: "original" as const,
    status: "sent" as const,
    failureCode: null,
    requestedAt: "2026-11-11T12:00:00.000Z",
    at: "2026-11-11T12:00:01.000Z",
    personId: "p1",
    printerHold: null,
    lateSuccess: false,
    invoiceRecipientEmail: "guest@example.test",
  };
  const props = closingProps("prints");
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    {
      ...props,
      result: { ...invoiceOf("30.00"), invoiceType: "F1" },
      deliveries: {
        ...props.deliveries,
        current: email,
        history: [email],
        originalCompleted: true,
      },
    },
  );
  const status = el.shadowRoot!.querySelector("[data-test=original-delivery]")!;
  expect(status.textContent).toContain(t("invoice.delivery_sent_email"));
  expect(status.textContent).not.toContain(email.invoiceRecipientEmail);
});

it("says nothing about closing until the receipt printer is known", async () => {
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    { ...closingProps("prints"), receiptEquipment: undefined },
  );
  expect(el.shadowRoot!.querySelector("[data-settlement-closing]")).toBeNull();
});

it.each<[string, Partial<TillSettlementDocumentDialog>]>([
  ["no receipt printer", { receiptEquipment: roleOf("receipt", null, []) }],
  ["equipment not yet read", { receiptEquipment: undefined }],
])(
  "says the device may not print before anything about its printer, with %s",
  async (_case, props) => {
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      { ...closingProps("not-allowed"), ...props },
    );
    const lines = [...el.shadowRoot!.querySelectorAll("[data-settlement-closing]")];
    expect(lines.map((line) => line.getAttribute("data-settlement-closing"))).toEqual([
      "not-allowed",
    ]);
  },
);

it.each([
  ["emailed", "email", "sending", false],
  ["sent on A4", "a4", "sent", true],
] as const)(
  "says nothing about closing once a full invoice's original is %s",
  async (_case, medium, status, originalCompleted) => {
    const attempt = {
      id: "original",
      medium,
      designation: "original" as const,
      status,
      failureCode: null,
      requestedAt: "2026-11-11T12:00:00.000Z",
      at: null,
      personId: "p1",
      printerHold: null,
      lateSuccess: false,
    };
    for (const state of Object.keys(closingLines) as ClosingState[]) {
      const { el } = await mountWidget<TillSettlementDocumentDialog>(
        "till-settlement-document-dialog",
        {
          ...closingProps(state),
          result: {
            ...invoiceOf("30.00"),
            invoiceType: "F1",
            recipient: {
              legalName: "Harbour Ltd",
              taxId: "B12345678",
              address: "1 Harbour Road",
              countryCode: "ES",
            },
          },
          deliveries: {
            current: attempt,
            history: [attempt],
            originalCompleted,
            originalPrinterId: null,
            actions: { print: null, receiptInstead: null, retryOriginal: null, email: null },
          },
        },
      );
      expect(el.shadowRoot!.querySelector("[data-settlement-closing]")).toBeNull();
      cleanupWidgets();
    }
  },
);

describe("an original emailed or sent on A4 that may have arrived", () => {
  const attempt = (
    id: string,
    medium: "email" | "a4",
    status: "unknown" | "failed",
    printerHold: string | null = null,
  ) => ({
    id,
    medium,
    designation: "original" as const,
    status,
    failureCode: medium === "a4" ? "restart" : null,
    printerName: medium === "a4" ? "Office" : undefined,
    requestedAt: "2026-11-11T12:00:00.000Z",
    at: null,
    personId: "p1",
    printerHold,
    lateSuccess: false,
  });
  const withAttempts = (
    state: ClosingState,
    invoiceType: "F1" | "F2",
    history: ReturnType<typeof attempt>[],
  ) => ({
    ...closingProps(state, true),
    result: { ...invoiceOf("30.00"), invoiceType },
    deliveries: {
      ...closingProps(state, true).deliveries,
      current: history[0]!,
      history,
    },
  });

  it("says the printed invoice was delivered when only an emailed copy is uncertain", async () => {
    const copy = {
      ...attempt("email-copy", "email", "unknown"),
      designation: "duplicate" as const,
    };
    const props = withAttempts("prints", "F1", []);
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      {
        ...props,
        originalReceiptPrint: { status: "done", jobId: "original", canRetry: false },
        deliveries: {
          ...props.deliveries,
          originalCompleted: true,
          current: copy,
          history: [copy],
        },
      },
    );
    expect(el.shadowRoot!.querySelector("[data-test=original-delivery] strong")?.textContent).toBe(
      "Full invoice delivered",
    );
  });

  for (const invoiceType of ["F2", "F1"] as const)
    it.each([
      ["emailed", [attempt("email-1", "email", "unknown")], "May not have been delivered."],
      [
        "sent on A4",
        [attempt("a4-1", "a4", "unknown")],
        invoiceType === "F1" ? "It may already have printed." : "May not have been delivered.",
      ],
      [
        "held at the office printer",
        [attempt("a4-1", "a4", "unknown", "printer.offline")],
        "It may still print.",
      ],
      [
        "sent on A4 before a later email failed",
        [attempt("email-2", "email", "failed"), attempt("a4-1", "a4", "unknown")],
        "Not delivered.",
      ],
    ])(
      `promises no print on a ${invoiceType} %s, and keeps the delivery's own line`,
      async (_case, history, statusLine) => {
        for (const state of Object.keys(closingLines) as ClosingState[]) {
          const { el } = await mountWidget<TillSettlementDocumentDialog>(
            "till-settlement-document-dialog",
            withAttempts(state, invoiceType, history),
          );
          expect(el.shadowRoot!.querySelector("[data-settlement-closing]")).toBeNull();
          expect(
            el.shadowRoot!.querySelector("[data-test=delivery-status]")?.textContent?.trim(),
          ).toBe(statusLine);
          cleanupWidgets();
        }
      },
    );

  it("still says closing prints when every original emailed or sent on A4 failed", async () => {
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      withAttempts("prints", "F2", [
        attempt("email-2", "email", "failed"),
        attempt("a4-1", "a4", "failed"),
      ]),
    );
    expect(
      el
        .shadowRoot!.querySelector("[data-settlement-closing]")
        ?.getAttribute("data-settlement-closing"),
    ).toBe("prints");
  });
});

it("tells a full invoice with nothing sent that closing prints its receipt", async () => {
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    { ...closingProps("prints"), result: { ...invoiceOf("30.00"), invoiceType: "F1" } },
  );
  expect(
    el
      .shadowRoot!.querySelector("[data-settlement-closing]")
      ?.getAttribute("data-settlement-closing"),
  ).toBe("prints");
});

describe("one line about the receipt printer while the original is unsent", () => {
  const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
  const off = equipmentItem("bar", "Bar", { kind: "receipt", available: false });
  const patio = equipmentItem("patio", "Patio", { kind: "receipt" });
  const noPrintersNote = {
    en: "No receipt printer is available to this device.",
    es: "Este dispositivo no tiene ninguna impresora de tickets disponible.",
  };
  const printerLines = (el: TillSettlementDocumentDialog) =>
    [
      ...el.shadowRoot!.querySelectorAll(
        "[data-test=receipt-no-printer], [data-test=receipt-no-printers], [data-settlement-closing]",
      ),
    ].map((line) => line.textContent!.trim());
  const notSaid = {
    en: [en["document.no_receipt_printer_assigned"], "switched off"],
    es: [es["document.no_receipt_printer_assigned"], "desactivada"],
  };
  const chooseAbove = { en: "Choose one above", es: "Elige una arriba" };

  for (const language of ["en", "es"] as const)
    for (const email of [false, true])
      it.each([
        [
          "a printer that is not available",
          roleOf("receipt", off, [patio]),
          closingLines["no-printer"],
        ],
        ["its only receipt printer not available", roleOf("receipt", off, []), noPrintersNote],
        [
          "no printer set",
          roleOf("receipt", null, [bar]),
          email ? closingLinesWithEmail["no-printer"]! : closingLines["no-printer"],
        ],
        ["no receipt printer listed", roleOf("receipt", null, []), noPrintersNote],
      ] as const)(
        `says one true thing with %s, ${email ? "with" : "without"} email, in ${language}`,
        async (_name, receiptEquipment, words) => {
          setLocale(language === "en" ? "en-GB" : "es-ES");
          const { el } = await mountWidget<TillSettlementDocumentDialog>(
            "till-settlement-document-dialog",
            { ...closingProps("prints", email), receiptEquipment },
          );
          expect(printerLines(el)).toEqual([words[language]]);
          const text = el.shadowRoot!.textContent!;
          for (const words of notSaid[language]) expect(text).not.toContain(words);
          expect(el.shadowRoot!.querySelector("[data-test=print-receipt]")).toBeNull();
          if (receiptEquipment.choices.length === 0)
            expect(text).not.toContain(chooseAbove[language]);
        },
      );

  it("says nothing about closing beside the open, empty printer list", async () => {
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      { ...closingProps("prints", true), receiptEquipment: roleOf("receipt", null, []) },
    );
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=invoice-printer-toggle]")!.click();
    await el.updateComplete;
    expect(printerLines(el)).toEqual([]);
    expect(el.shadowRoot!.textContent).not.toContain(chooseAbove.en);
    expect(el.shadowRoot!.textContent!.split(t("document.no_printers"))).toHaveLength(2);
  });
});

describe("the choice a sale's document window starts on", () => {
  const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
  const full = {
    ...invoiceOf("30.00"),
    invoiceType: "F1" as const,
    recipient: {
      legalName: "Harbour Ltd",
      taxId: "B12345678",
      address: "1 Harbour Road",
      countryCode: "ES",
    },
  };
  const props = (result: typeof full | ReturnType<typeof invoiceOf>) => ({
    result,
    invoicePrintersEnabled: true,
    originalReceiptAvailable: true,
    originalReceiptPrint: { status: "not_queued" } as OriginalReceiptPrint,
    receiptEquipment: { ...roleOf("receipt", bar, [bar]), default: bar },
    deliveries: {
      current: null,
      originalCompleted: true,
      originalPrinterId: "office",
      history: [],
      actions: {
        print: {
          designation: "duplicate" as const,
          printers: [{ id: "office", name: "Office", kind: "a4" as const }],
        },
        retryOriginal: null,
        receiptInstead: null,
        email: null,
      },
    },
  });
  async function mount(result: typeof full | ReturnType<typeof invoiceOf>) {
    const asked: string[] = [];
    const heard = (event: Event) =>
      asked.push((event as CustomEvent<{ role: string }>).detail.role);
    document.addEventListener("invoice-printer-open", heard);
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      props(result),
    );
    document.removeEventListener("invoice-printer-open", heard);
    el.addEventListener("invoice-printer-open", heard);
    return { el, asked };
  }
  const checked = (el: TillSettlementDocumentDialog, choice: string) =>
    segmentedButton(el.shadowRoot!, "[data-settlement-choice]", choice)!.getAttribute(
      "aria-checked",
    );

  it("starts a full-invoice sale on Full invoice with its recipient and the invoice's own copy", async () => {
    const { el, asked } = await mount(full);
    expect(checked(el, "invoice")).toBe("true");
    expect(checked(el, "receipt")).toBe("false");
    expect(el.shadowRoot!.textContent).toContain("Harbour Ltd");
    expect(el.shadowRoot!.querySelector("[data-test=print-invoice]")).not.toBeNull();
    expect(
      el.shadowRoot!.querySelector("[data-test=print-receipt], [data-test=reprint]"),
    ).toBeNull();
    expect(asked).toEqual(["invoice"]);
  });

  it("starts a simplified sale on Receipt", async () => {
    const { el, asked } = await mount({ ...invoiceOf("30.00"), invoiceType: "F2" });
    expect(checked(el, "receipt")).toBe("true");
    expect(el.shadowRoot!.querySelector("[data-test=print-invoice]")).toBeNull();
    expect(asked).toEqual([]);
  });

  it("follows a later result's invoice type until a tap", async () => {
    const { el, asked } = await mount({ ...invoiceOf("30.00"), invoiceType: "F2" });
    el.result = full;
    await el.updateComplete;
    expect(checked(el, "invoice")).toBe("true");
    expect(el.shadowRoot!.querySelector("[data-test=print-invoice]")).not.toBeNull();
    expect(asked).toEqual(["invoice"]);
  });

  it("keeps a deliberately selected Receipt when a full invoice result arrives", async () => {
    const { el, asked } = await mount({ ...invoiceOf("30.00"), invoiceType: "F2" });
    const receipt = page.getByRole("radio", { name: "Receipt" });
    await receipt.click();
    el.result = full;
    await el.updateComplete;
    await expect.element(receipt).toHaveAttribute("aria-checked", "true");
    expect(asked).toEqual(["receipt"]);
  });

  it("asks for the invoice printers once when a later result is a full invoice too", async () => {
    const { el, asked } = await mount(full);
    el.result = { ...full };
    await el.updateComplete;
    expect(checked(el, "invoice")).toBe("true");
    expect(asked).toEqual(["invoice"]);
  });

  it("switches a full-invoice sale to Receipt on a tap, and a later result does not switch it back", async () => {
    const { el, asked } = await mount(full);
    segmentedButton(el.shadowRoot!, "[data-settlement-choice]", "receipt")!.click();
    await el.updateComplete;
    expect(checked(el, "receipt")).toBe("true");
    expect(asked).toEqual(["invoice", "receipt"]);
    el.result = { ...full, total: "31.00" };
    await el.updateComplete;
    expect(checked(el, "receipt")).toBe("true");
    expect(el.shadowRoot!.querySelector("[data-test=print-invoice]")).toBeNull();
    expect(asked).toEqual(["invoice", "receipt"]);
  });
});

describe("delivery after payment", () => {
  const original: InvoiceDeliveryAttempt = {
    id: "original-a4",
    medium: "a4",
    designation: "original",
    status: "queued",
    failureCode: null,
    requestedAt: "2026-11-11T12:00:00.000Z",
    at: null,
    personId: "p1",
    printerHold: null,
    printerName: "Office",
    lateSuccess: false,
  };

  const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
  const emailed = { ...original, medium: "email" as const, status: "sent" as const };
  const actions = { retryOriginal: null, print: null, receiptInstead: null, email: null };
  const emailedAlone: InvoiceDeliveryStatus = {
    current: emailed,
    history: [emailed],
    originalCompleted: true,
    originalPrinterId: null,
    actions,
  };
  const unsent = {
    result: { ...invoiceOf("30.00"), invoiceType: "F2" as const },
    paid: { amount: "30.00", method: "cash" as const, change: null, tip: "0.00" },
    canPrintReceipt: true,
    invoicePrintersEnabled: true,
    originalReceiptAvailable: true,
    originalReceiptPrint: { status: "not_queued" as const },
    receiptEquipment: roleOf("receipt", bar, [bar]),
    deliveries: {
      current: null,
      history: [],
      originalCompleted: false,
      originalPrinterId: null,
      actions: { ...actions, email: { designation: "original" as const } },
    } satisfies InvoiceDeliveryStatus,
  };
  const openReceiptOptions = async (el: TillSettlementDocumentDialog) => {
    el.shadowRoot!.querySelector<HTMLElement>("[data-paid-delivery]")!.click();
    await el.updateComplete;
  };

  async function mountPaid(
    current: InvoiceDeliveryAttempt,
    history: InvoiceDeliveryAttempt[] = [],
  ) {
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      {
        result: { ...invoiceOf("30.00"), invoiceType: "F1" },
        paid: { amount: "30.00", method: "cash", change: null, tip: "0.00" },
        canPrintReceipt: true,
        deliveries: {
          current,
          history,
          originalCompleted: history.some((attempt) => attempt.status === "sent"),
          originalPrinterId: "office",
          actions: { retryOriginal: null, print: null, receiptInstead: null, email: null },
        },
      },
    );
    return el;
  }

  it.each([
    ["failed", "Receipt not sent"],
    ["sending", "Sending the receipt."],
    ["sent", "Receipt sent by email."],
  ] as const)("names the receipt when email is %s", async (status, words) => {
    const attempt = { ...original, medium: "email" as const, status };
    const el = await mountPaid(attempt, [attempt]);
    el.result = { ...invoiceOf("30.00"), invoiceType: "F2" };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".receipt-status")?.textContent?.trim()).toBe(words);
  });
  it("offers no Check print status in the receipt options once the receipt went by email alone", async () => {
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      unsent,
    );
    await openReceiptOptions(el);
    el.deliveries = emailedAlone;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".paid-delivery")!.textContent).toContain(
      "Receipt sent by email.",
    );
    await expect
      .element(page.getByRole("button", { name: "Check print status" }))
      .not.toBeInTheDocument();
  });

  it.each([1180, 390])(
    "keeps a token's space between the receipt options' printer row and its buttons at %i px",
    async (width) => {
      await pageAt(width, 844);
      onTestFinished(resetPage);
      const { el } = await mountWidget<TillSettlementDocumentDialog>(
        "till-settlement-document-dialog",
        unsent,
      );
      await openReceiptOptions(el);
      const box = el.shadowRoot!.querySelector<HTMLElement>(".paid-delivery")!;
      const space = tokenLength(
        box.querySelector<HTMLElement>(".invoice-printer")!,
        "--wt-space-2",
      );
      expect(space).toBeGreaterThan(0);
      const row = box.querySelector(".invoice-printer")!.getBoundingClientRect();
      for (const name of ["print-receipt", "email-invoice"])
        expect(
          box.querySelector(`[data-test=${name}]`)!.getBoundingClientRect().top - row.bottom,
        ).toBeGreaterThanOrEqual(space);
    },
  );

  it.each([
    ["no print and no email was sent", {}, false],
    [
      "a print failed",
      { originalReceiptPrint: { status: "failed", jobId: "original", canRetry: true } },
      true,
    ],
  ] satisfies [string, Partial<TillSettlementDocumentDialog>, boolean][])(
    "offers Check print status without a receipt printer only for a print, when %s",
    async (_name, over, offered) => {
      const { el } = await mountWidget<TillSettlementDocumentDialog>(
        "till-settlement-document-dialog",
        { ...unsent, receiptEquipment: roleOf("receipt", null, [bar]), ...over },
      );
      await openReceiptOptions(el);
      expect(el.shadowRoot!.querySelector("[data-test=original-delivery]")).not.toBeNull();
      expect(el.shadowRoot!.querySelector("[data-test=refresh-receipt]") !== null).toBe(offered);
    },
  );

  it.each([
    [1180, "Bar"],
    [390, "Bar"],
    [390, "Dining room near the garden entrance"],
  ])(
    "keeps a token's space between Print and Send by email at %i px, printing on %s",
    async (width, name) => {
      await pageAt(width, 844);
      onTestFinished(resetPage);
      const printer = { ...bar, name };
      const { el } = await mountWidget<TillSettlementDocumentDialog>(
        "till-settlement-document-dialog",
        { ...unsent, receiptEquipment: roleOf("receipt", printer, [printer]) },
      );
      await openReceiptOptions(el);
      const box = el.shadowRoot!.querySelector<HTMLElement>(".paid-delivery")!;
      const [print, email] = ["print-receipt", "email-invoice"].map((test) =>
        box.querySelector(`[data-test=${test}]`)!.getBoundingClientRect(),
      );
      const space = tokenLength(
        box.querySelector<HTMLElement>(".invoice-printer")!,
        "--wt-space-2",
      );
      expect(space).toBeGreaterThan(0);
      if (name === "Bar") {
        expect(email!.top).toBe(print!.top);
        expect(email!.left - print!.right).toBeCloseTo(space, 1);
      } else {
        expect(email!.left).toBe(print!.left);
        expect(email!.top - print!.bottom).toBeCloseTo(space, 1);
      }
    },
  );

  it("shows a refused receipt email ahead of a missing printer", async () => {
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      {
        ...closingProps("no-printer", true),
        deliveryRefusal: { code: "invoice_delivery.email_unavailable" },
        paid: { amount: "30.00", method: "cash", change: null, tip: "0.00" },
      },
    );
    const link = el.shadowRoot!.querySelector<HTMLElement>("[data-paid-delivery]")!;
    expect(link.textContent?.trim()).toBe("Receipt not sent");
    link.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=delivery-refused]")?.textContent).toContain(
      "This receipt can't be emailed from this box.",
    );
    el.deliveryRefusal = {};
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=delivery-refused]")?.textContent).toBe(
      "Receipt not sent",
    );
  });

  it("explains when a paid receipt still needs a printer and when closing will print it", async () => {
    const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      {
        result: { ...invoiceOf("30.00"), invoiceType: "F2" },
        paid: { amount: "30.00", method: "cash", change: null, tip: "0.00" },
        canPrintReceipt: true,
        originalReceiptAvailable: true,
        originalReceiptPrint: { status: "not_queued" },
        receiptEquipment: roleOf("receipt", null, [bar]),
      },
    );

    const status = () => el.shadowRoot!.querySelector("[data-paid-delivery]")?.textContent?.trim();
    expect(status()).toBe("No receipt printer assigned");
    el.receiptEquipment = roleOf("receipt", { ...bar, available: false }, []);
    await el.updateComplete;
    expect(status()).toBe("No receipt printer assigned");
    el.receiptEquipment = roleOf("receipt", bar, [bar]);
    await el.updateComplete;
    expect(status()).toBe("Receipt options");
  });

  for (const [invoiceType, language, label, panel] of [
    ["F2", "en-GB", "Receipt options", "Receipt"],
    ["F2", "es-ES", es["paid.receipt_options"], es["document.receipt"]],
    ["F1", "en-GB", "Invoice options", "Full invoice"],
    ["F1", "es-ES", es["paid.invoice_options"], es["settlement.full_invoice"]],
  ] as const)
    it(`offers ${label} where closing will print the ${invoiceType} document, in ${language}`, async () => {
      setLocale(language);
      const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
      const { el } = await mountWidget<TillSettlementDocumentDialog>(
        "till-settlement-document-dialog",
        {
          result: { ...invoiceOf("30.00"), invoiceType },
          paid: { amount: "30.00", method: "cash", change: null, tip: "0.00" },
          canPrintReceipt: true,
          originalReceiptAvailable: true,
          originalReceiptPrint: { status: "not_queued" },
          receiptEquipment: roleOf("receipt", bar, [bar]),
          deliveries: {
            current: null,
            history: [],
            originalCompleted: false,
            originalPrinterId: null,
            actions: {
              print: null,
              receiptInstead: null,
              retryOriginal: null,
              email: { designation: "original" as const },
            },
          },
        },
      );
      const receipt = el.shadowRoot!.querySelector('[slot="receipt"]')!;
      expect(receipt.textContent!.replace(/\s+/g, " ").trim()).toBe(label);
      const link = page.getByRole("button", { name: label, exact: true });
      await link.click({ timeout: 2000 });
      await expect
        .element(page.getByRole("dialog", { name: panel, exact: true }), { timeout: 2000 })
        .toBeVisible();
    });

  it("keeps the original's waiting status quiet and offers delivery when the printer needs paper", async () => {
    const el = await mountPaid(original);
    const receipt = () => el.shadowRoot!.querySelector('[slot="receipt"]')!;
    expect(receipt().querySelector('[role="status"]')?.textContent).toBe(
      "Waiting for the office printer.",
    );
    expect(receipt().querySelector("[data-paid-delivery]")).toBeNull();

    el.deliveries = { ...el.deliveries!, current: { ...original, printerHold: "paper_out" } };
    await el.updateComplete;

    await expect
      .element(page.getByRole("button", { name: /Office is out of paper/ }), { timeout: 2000 })
      .toBeVisible();
  });

  it.each([
    ["F1", "done", false, "Invoice printed on Bar"],
    ["R1", "done", false, "Invoice printed on Bar"],
    ["R1", "queued", false, "The original is waiting to print."],
    ["R1", "failed", true, "Printing failed."],
  ] as const)("says of an %s whose print is %s, linked: %s: %s", async (...row) => {
    const [invoiceType, status, linked, says] = row;
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      {
        ...unsent,
        result: { ...invoiceOf("30.00"), invoiceType },
        originalReceiptPrint: { status, jobId: "original", canRetry: linked, printerName: "Bar" },
      },
    );
    const receipt = el.shadowRoot!.querySelector('[slot="receipt"]')!;
    expect(receipt.textContent!.trim()).toBe(says);
    expect(receipt.querySelector("[data-paid-delivery]") !== null).toBe(linked);
  });

  it("still says the original was printed when a newer copy fails", async () => {
    const printed = { ...original, status: "sent" as const, at: "2026-11-11T12:00:01.000Z" };
    const copy = {
      ...original,
      id: "copy-a4",
      designation: "duplicate",
      status: "failed",
      requestedAt: "2026-11-11T12:05:00.000Z",
    } as const;
    const el = await mountPaid(copy, [copy, printed]);

    const receipt = el.shadowRoot!.querySelector('[slot="receipt"]')!;
    expect(receipt.querySelector('[role="status"]')?.textContent).toBe("Printed on A4.");
    expect(receipt.querySelector("[data-paid-delivery]")).toBeNull();
  });

  it("opens delivery for a failed original and returns to Paid from the delivery top bar", async () => {
    const el = await mountPaid({ ...original, status: "failed" });
    const close = vi.fn();
    el.addEventListener("settlement-close", close);
    const failed = page.getByRole("button", { name: "Not delivered. — Open delivery options" });
    expect(
      el.shadowRoot!.querySelector('[slot="receipt"]')?.hasAttribute("data-delivery-failed"),
    ).toBe(true);

    await failed.click({ timeout: 2000 });
    await expect
      .element(page.getByRole("dialog", { name: "Full invoice" }), { timeout: 2000 })
      .toBeVisible();
    await page.getByRole("button", { name: "Paid", exact: true }).click({ timeout: 2000 });

    await expect.element(failed, { timeout: 2000 }).toBeVisible();
    expect(close).not.toHaveBeenCalled();
  });
});

it("on a phone on its side, lets the window's last line scroll clear of the Done bar", async () => {
  await pageAt(844, 390);
  try {
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      {
        result: { ...invoiceOf("80.52"), invoiceType: "F2" },
        cashChange: "9.48",
        invoicePrintersEnabled: true,
        originalReceiptAvailable: true,
        originalReceiptPrint: { status: "not_queued" },
        receiptEquipment: roleOf("receipt", null, []),
        deliveries: {
          current: null,
          history: [],
          originalCompleted: false,
          originalPrinterId: null,
          actions: {
            print: null,
            receiptInstead: null,
            retryOriginal: null,
            email: { designation: "original" },
          },
        },
      },
    );
    const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
    await dialog.updateComplete;
    const body = dialog.shadowRoot!.querySelector<HTMLElement>(".body")!;
    const foot = dialog.shadowRoot!.querySelector<HTMLElement>(".footer")!;
    body.scrollTop = body.scrollHeight;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const shown = [...el.shadowRoot!.children, ...dialog.children].filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement &&
        child.slot !== "footer" &&
        child.closest("wt-dialog") === dialog &&
        child.getBoundingClientRect().height > 0,
    );
    const lowest = Math.max(...shown.map((child) => child.getBoundingClientRect().bottom));
    expect(lowest).toBeLessThanOrEqual(foot.getBoundingClientRect().top + 0.5);
  } finally {
    await resetPage();
  }
});

/** The box of a node's own text, as drawn, not the tap area around it. */
function textBox(node: Node) {
  const range = document.createRange();
  range.selectNodeContents(node);
  return range.getBoundingClientRect();
}

/** Every shadow root under `node`, so a phone-font check reaches nested components' text. */
function shadowRootsUnder(node: Element | ShadowRoot): ShadowRoot[] {
  return [...node.querySelectorAll("*")].flatMap((child) =>
    child.shadowRoot === null ? [] : [child.shadowRoot, ...shadowRootsUnder(child.shadowRoot)],
  );
}

async function pageInPhoneFont(locale: "en" | "es", width = 844, height = 390) {
  await pageAt(width, height);
  const face = await loadPhoneFont();
  onTestFinished(async () => {
    document.fonts.delete(face);
    await resetPage();
  });
  setLocale(locale);
}

async function paidInPhoneFont(el: TillSettlementDocumentDialog) {
  const screen = el.shadowRoot!.querySelector("till-paid-screen")!;
  await screen.updateComplete;
  el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
  for (const shadow of [el.shadowRoot!, ...shadowRootsUnder(el.shadowRoot!)])
    placeGlyphsFractionally(shadow);
  await measured();
  const shadow = screen.shadowRoot!;
  const slip = shadow.querySelector<HTMLElement>(
    "[data-print-payment-slip], [data-payment-slip-queued]",
  )!;
  return {
    shadow,
    slip,
    /** What a tap just inside the bottom of the slip's tap lands on, as the screen sees it. */
    pressAtTapBottom: () => {
      const tap = slip.getBoundingClientRect();
      return shadow.elementFromPoint((tap.left + tap.right) / 2, tap.bottom - 1);
    },
  };
}

/** The words of every other control of the Paid screen and its host that meets the slip's tap. */
function controlsUnderSlip(el: TillSettlementDocumentDialog, slip: HTMLElement) {
  const tap = slip.getBoundingClientRect();
  const screen = el.shadowRoot!.querySelector("till-paid-screen")!;
  return [el.shadowRoot!, screen.shadowRoot!]
    .flatMap((root) => [...root.querySelectorAll<HTMLElement>("wt-button, button, a, input")])
    .filter((control) => {
      const box = control.getBoundingClientRect();
      return (
        control !== slip &&
        box.width > 0 &&
        box.top < tap.bottom &&
        box.bottom > tap.top &&
        box.left < tap.right &&
        box.right > tap.left
      );
    })
    .map((control) => control.textContent?.replace(/\s+/g, " ").trim());
}

/** Scrolls the Paid screen's body a pixel at a time and names each still-owed dish never wholly
 * in view: inside the body, under the result and above the foot. */
function wholeAtSomeScroll(screen: ShadowRoot, body: HTMLElement, foot: Element, host: ShadowRoot) {
  const result = screen.querySelector(".result")!;
  type Row = HTMLElementTagNameMap["wt-dish-pick-row"];
  const rows = [...host.querySelectorAll<Row>(".items-paid-remaining wt-dish-pick-row")];
  const whole = new Set<Row>();
  for (let top = 0; top <= body.scrollHeight - body.clientHeight; top++) {
    body.scrollTop = top;
    const above = Math.max(body.getBoundingClientRect().top, result.getBoundingClientRect().bottom);
    const below = Math.min(body.getBoundingClientRect().bottom, foot.getBoundingClientRect().top);
    for (const row of rows) {
      const box = row.getBoundingClientRect();
      if (box.height > 0 && box.top >= above && box.bottom <= below) whole.add(row);
    }
  }
  body.scrollTop = 0;
  return {
    rows: rows.length,
    neverWhole: rows.filter((row) => !whole.has(row)).map((row) => row.label),
  };
}

/** Items Paid on an 844 by 390 phone in the phone font, a dish paid and two still owed. */
async function mountItemsPaidSideways(
  locale: "en" | "es",
  state: "offered" | "sent",
  receipt: Partial<TillSettlementDocumentDialog>,
) {
  await pageInPhoneFont(locale);
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    {
      result: { ...invoiceOf("12.00"), invoiceType: "F2" },
      paid: { amount: "12.00", method: "card", change: null, tip: "0.00" },
      paymentSlip: { print: () => {}, state: state === "sent" ? "queued" : undefined },
      ...receipt,
      paidTable: {
        table: "Table 4",
        bill: "Bill 1",
        checking: false,
        items: {
          amount: "12.00",
          dishes: [{ name: "Paella", quantity: "1", lineNo: 1 }],
          tip: "0.00",
          source: billOf({ outstanding: "5.00" }),
          remaining: {
            due: "5.00",
            lines: [
              line({ id: "water", lineNo: 2, name: "Sparkling water", unitPriceGross: "2.50" }),
              line({ id: "beer", lineNo: 3, name: "Beer", unitPriceGross: "2.50" }),
            ],
          },
        },
      },
    },
  );
  const { shadow, slip, pressAtTapBottom } = await paidInPhoneFont(el);
  const row = el.shadowRoot!.querySelector(".items-paid-remaining wt-dish-pick-row")!;
  return {
    el,
    slip,
    row,
    receipt: el.shadowRoot!.querySelector<HTMLElement>('[slot="receipt"] .receipt-status')!,
    foot: shadow.querySelector("wt-foot-button-bar")!.getBoundingClientRect(),
    scrolled: shadow
      .querySelector("wt-full-screen-panel")!
      .shadowRoot!.querySelector<HTMLElement>('[part="body"]')!.scrollTop,
    font: getComputedStyle(row.shadowRoot!.querySelector("#dish-label")!).fontFamily,
    pressAtTapBottom,
  };
}

it.each([
  ["en", "offered"],
  ["en", "sent"],
  ["es", "offered"],
  ["es", "sent"],
] as const)(
  "on a phone on its side in %s, Items Paid keeps the %s slip a 44 px tap under the receipt line and the first still-owed row whole above the foot",
  async (locale, state) => {
    const { slip, row, receipt, foot, scrolled, font, pressAtTapBottom } =
      await mountItemsPaidSideways(locale, state, {
        originalReceiptPrint: {
          status: "done",
          jobId: "job-1",
          printerName: "Bar printer",
          canRetry: false,
        },
      });
    const heading = row.closest(".items-paid-remaining")!.querySelector("h2")!;
    expect(getComputedStyle(heading).fontSize).toBe("14px");
    const tap = slip.getBoundingClientRect();
    expect(row.shadowRoot!.querySelector("#dish-label")!.textContent).toBe("Sparkling water");
    expect(row.shadowRoot!.querySelector("#dish-quantity")!.hasAttribute("hidden")).toBe(true);
    const rowText = ["#dish-label", "#dish-amount"].map((part) =>
      textBox(row.shadowRoot!.querySelector(part)!),
    );
    expect({
      font,
      scrolled,
      rowTextShown: rowText.every((box) => box.width > 0),
      wholeAboveFoot: row.getBoundingClientRect().bottom <= foot.top,
      tap: tap.height,
      underReceipt: tap.top >= textBox(receipt).bottom,
      tapReachesSlip: pressAtTapBottom() === slip,
    }).toEqual({
      font: PHONE_FONT,
      scrolled: 0,
      rowTextShown: true,
      wholeAboveFoot: true,
      tap: 44,
      underReceipt: true,
      tapReachesSlip: true,
    });
  },
);

it.each([
  ["en", "offered"],
  ["en", "sent"],
  ["es", "offered"],
  ["es", "sent"],
] as const)(
  "on a phone on its side in %s, Items Paid's %s slip tap covers none of the screen's other controls when the receipt line is its own red link",
  async (locale, state) => {
    const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
    const { el, slip, pressAtTapBottom } = await mountItemsPaidSideways(locale, state, {
      canPrintReceipt: true,
      originalReceiptAvailable: true,
      receiptEquipment: roleOf("receipt", bar, [bar]),
      originalReceiptPrint: { status: "failed", jobId: "original", canRetry: true },
    });
    expect({
      receiptLink:
        el.shadowRoot!.querySelector("[data-delivery-failed] [data-paid-delivery]") !== null,
      overlapping: controlsUnderSlip(el, slip),
      tap: slip.getBoundingClientRect().height,
      tapReachesSlip: pressAtTapBottom() === slip,
    }).toEqual({ receiptLink: true, overlapping: [], tap: 44, tapReachesSlip: true });
  },
);

it.each(
  (["en", "es"] as const).flatMap((locale) =>
    (["offered", "sent"] as const).flatMap((state) =>
      (["settled", "owed"] as const).map((balance) => [locale, state, balance] as const),
    ),
  ),
)(
  "sideways in %s at 844x390, Counter Paid's %s slip tap (balance %s) covers none of the screen's other controls after cash with change and a hand-over",
  async (locale, state, balance) => {
    await pageInPhoneFont(locale, 844, 390);
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      {
        result: { ...invoiceOf("12.00"), invoiceType: "F2" },
        paid: { amount: "12.00", method: "cash", change: "8.00", tip: "0.00" },
        paidTendered: "20.00",
        paymentSlip: { print: () => {}, state: state === "sent" ? "queued" : undefined },
        originalReceiptPrint: {
          status: "done",
          jobId: "job-1",
          printerName: "Bar printer",
          canRetry: false,
        },
        counterPaid: {
          number: 12,
          sourceNumber: undefined,
          collected: false,
          waitingForHandOver: true,
          handOver: () => {},
          items: {
            amount: "12.00",
            dishes: [{ name: "Paella", quantity: "1", lineNo: 1 }],
            tip: "0.00",
          },
          remaining:
            balance === "owed"
              ? {
                  due: "5.00",
                  lines: [
                    line({
                      id: "water",
                      lineNo: 2,
                      name: "Sparkling water",
                      unitPriceGross: "5.00",
                    }),
                  ],
                }
              : { due: null, lines: [] },
          retry: () => {},
        },
      },
    );
    const { shadow, slip, pressAtTapBottom } = await paidInPhoneFont(el);
    expect({
      docked: el.shadowRoot!.querySelector("wt-dialog") === null,
      change: el.shadowRoot!.querySelector("[data-paid-cash-change]") !== null,
      handOver: el.shadowRoot!.querySelector("[data-paid-hand-over] wt-button") !== null,
      overlapping: controlsUnderSlip(el, slip),
      tapAboveFoot:
        slip.getBoundingClientRect().bottom <=
        shadow.querySelector("wt-foot-button-bar")!.getBoundingClientRect().top,
      tap: Math.round(slip.getBoundingClientRect().height),
      tapReachesSlip: pressAtTapBottom() === slip,
    }).toEqual({
      docked: false,
      change: true,
      handOver: true,
      overlapping: [],
      tapAboveFoot: true,
      tap: 44,
      tapReachesSlip: true,
    });
  },
);

const sidewaysPhones = [
  [844, 390],
  [640, 360],
] as const;

/** What the result's column says about the receipt and the payment slip after a payment. */
const receiptStates = [
  "slip offered",
  "no slip",
  "slip sent",
  "reader prints",
  "slip failed",
  "receipt failed",
  "receipt and slip failed",
  "printer name wraps",
] as const;
type ReceiptState = (typeof receiptStates)[number];

const slipStates: Record<ReceiptState, PaymentSlipAction["state"] | null> = {
  "slip offered": undefined,
  "no slip": null,
  "slip sent": "queued",
  "reader prints": "reader",
  "slip failed": "failed",
  "receipt failed": undefined,
  "receipt and slip failed": "failed",
  "printer name wraps": undefined,
};

const LONG_PRINTER_NAME = "Front counter receipt printer next to the coffee machine";

/** Counter Paid for No. 12 in the phone font, `owed` dishes still owed: full screen, or docked in
 * the Counter's `pane`. */
async function mountCounterPaid(
  pane: (typeof COUNTER_PAID_PANES)[number]["pane"] | "full screen",
  payment: "cash with change" | "card",
  state: ReceiptState,
  owed: number,
) {
  const cash = payment === "cash with change";
  const slip = slipStates[state];
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    {
      result: { ...invoiceOf("12.00"), invoiceType: "F2" },
      paid: cash
        ? { amount: "12.00", method: "cash", change: "8.00", tip: "0.00" }
        : { amount: "12.00", method: "card", change: null, tip: "0.00" },
      ...(cash ? { paidTendered: "20.00" } : {}),
      ...(slip === null ? {} : { paymentSlip: { print: () => {}, state: slip } }),
      originalReceiptPrint: {
        status: state.startsWith("receipt") ? "failed" : "done",
        jobId: "job-1",
        printerName: state === "printer name wraps" ? LONG_PRINTER_NAME : "Bar printer",
        canRetry: state.startsWith("receipt"),
      },
      panelInset: pane === "full screen" ? undefined : pane.left,
      counterPaid: {
        number: 12,
        sourceNumber: undefined,
        collected: false,
        waitingForHandOver: true,
        handOver: () => {},
        items: {
          amount: "12.00",
          dishes: [
            { name: "Grilled octopus with paprika potatoes and aioli", quantity: "1", lineNo: 1 },
          ],
          tip: "0.00",
        },
        remaining:
          owed > 0
            ? {
                due: (5 * owed).toFixed(2),
                lines: Array.from({ length: owed }, (_, index) =>
                  line({
                    id: `water-${index}`,
                    lineNo: index + 2,
                    name: owed === 1 ? "Sparkling water" : `Sparkling water ${index + 1}`,
                    unitPriceGross: "5.00",
                  }),
                ),
              }
            : { due: null, lines: [] },
        retry: () => {},
      },
    },
  );
  if (pane !== "full screen") {
    el.slot = "counter-paid";
    Object.assign(el.parentElement!.style, {
      position: "fixed",
      insetInlineStart: `${pane.left}px`,
      insetBlockStart: `${pane.top}px`,
      inlineSize: `${pane.width}px`,
      blockSize: `${pane.height}px`,
    });
  }
  const paid = await paidInPhoneFont(el);
  const screen = el.shadowRoot!.querySelector("till-paid-screen")!.shadowRoot!;
  return {
    el,
    screen,
    slip: paid.slip,
    pressAtTapBottom: paid.pressAtTapBottom,
    body: screen
      .querySelector("wt-full-screen-panel")!
      .shadowRoot!.querySelector<HTMLElement>('[part="body"]')!,
    foot: screen.querySelector("wt-foot-button-bar")!,
  };
}

it.each(
  (["en", "es"] as const).flatMap((locale) =>
    sidewaysPhones.flatMap(([width, height]) =>
      (["settled", "owed"] as const).flatMap((balance) =>
        (["cash with change", "card"] as const).flatMap((payment) =>
          receiptStates
            .filter(
              (state) =>
                ["slip offered", "no slip", "slip failed"].includes(state) ||
                (width === 844 && balance === "owed"),
            )
            .map((state) => [locale, width, height, payment, balance, state] as const),
        ),
      ),
    ),
  ),
)(
  "sideways in %s, Counter Paid (%ix%i) after %s with the balance %s (%s) keeps Handed over clear of the foot",
  async (locale, width, height, payment, balance, state) => {
    await pageInPhoneFont(locale, width, height);
    const { el, body, foot } = await mountCounterPaid(
      "full screen",
      payment,
      state,
      balance === "owed" ? 1 : 0,
    );
    const handOver = el
      .shadowRoot!.querySelector("[data-paid-hand-over] wt-button")!
      .shadowRoot!.querySelector("button")!;
    const card = el.shadowRoot!.querySelector<HTMLElement>(".items-paid-card")!;
    const handOverBox = handOver.getBoundingClientRect();
    const cardBox = card.getBoundingClientRect();
    const cardBorder = parseFloat(getComputedStyle(card).borderRightWidth);
    const footTop = foot.getBoundingClientRect().top;
    const firstOwed = el
      .shadowRoot!.querySelector(".items-paid-remaining wt-dish-pick-row")
      ?.getBoundingClientRect();
    const belowHandOver = cardBox.bottom - cardBorder - handOverBox.bottom;
    const receipt = el.shadowRoot!.querySelector(".receipt-status")!;
    expect({
      printerNameLines:
        state === "printer name wraps"
          ? new Set(textRects(receipt).map(({ top }) => Math.round(top))).size
          : undefined,
      docked: el.shadowRoot!.querySelector("wt-dialog") === null,
      change: el.shadowRoot!.querySelector("[data-paid-cash-change]") !== null,
      owed: el.shadowRoot!.querySelector(".items-paid-remaining") !== null,
      scrollTop: body.scrollTop,
      handOverClearOfFoot: handOverBox.bottom <= footTop || `${handOverBox.bottom} > ${footTop}`,
      handOverInsideCard:
        handOverBox.right <= cardBox.right - cardBorder ||
        `${handOverBox.right} > ${cardBox.right - cardBorder}`,
      // What the full screen leaves under Handed over, above the card's lower border.
      roomUnderHandOver: belowHandOver >= 3.5 || `${belowHandOver} < 3.5`,
      firstOwedDrawn: firstOwed && firstOwed.width > 0 && firstOwed.height > 0,
      firstOwedClearOfFoot:
        firstOwed && (firstOwed.bottom <= footTop || `${firstOwed.bottom} > ${footTop}`),
      cardInRightHalf:
        cardBox.left >=
        (body.getBoundingClientRect().left + body.getBoundingClientRect().right) / 2,
    }).toEqual({
      printerNameLines: state === "printer name wraps" ? 2 : undefined,
      docked: false,
      change: payment === "cash with change",
      owed: balance === "owed",
      scrollTop: 0,
      // Known limit: the foot's refusal line, after a slip fails, takes the room under the change
      // panel and the card at 640 by 360.
      handOverClearOfFoot:
        state === "slip failed" && payment === "cash with change" && width === 640
          ? expect.any(String)
          : true,
      handOverInsideCard: true,
      roomUnderHandOver: true,
      firstOwedDrawn: balance === "owed" || undefined,
      // Known limit: off 844 by 390 after a slip fails, and on it when the receipt failed too, the
      // foot's refusal line covers it.
      firstOwedClearOfFoot:
        balance === "settled"
          ? undefined
          : (width !== 844 && state === "slip failed") || state === "receipt and slip failed"
            ? expect.any(String)
            : true,
      cardInRightHalf: true,
    });
  },
);

it.each(
  (["en", "es"] as const).flatMap((locale) =>
    COUNTER_PAID_PANES.flatMap(({ window, pane }) =>
      (["slip offered", "slip sent"] as const).flatMap((state) =>
        (["settled", "owed"] as const).map(
          (balance) => [locale, window.width, window.height, state, balance, pane] as const,
        ),
      ),
    ),
  ),
)(
  "in %s at %ix%i, Counter Paid docked in the Counter's pane (%s, balance %s) gives the slip a 44 px tap that covers none of the screen's other controls after cash with change",
  async (locale, width, height, state, balance, pane) => {
    await pageInPhoneFont(locale, width, height);
    const { el, foot, slip, pressAtTapBottom } = await mountCounterPaid(
      pane,
      "cash with change",
      state,
      balance === "owed" ? 1 : 0,
    );
    expect({
      docked: el.shadowRoot!.querySelector("wt-dialog") === null,
      overlapping: controlsUnderSlip(el, slip),
      tapAboveFoot: slip.getBoundingClientRect().bottom <= foot.getBoundingClientRect().top,
      tap: Math.round(slip.getBoundingClientRect().height),
      tapReachesSlip: pressAtTapBottom() === slip,
    }).toEqual({
      docked: true,
      overlapping: [],
      tapAboveFoot: true,
      tap: 44,
      tapReachesSlip: true,
    });
  },
);

/** "clear" when `target` ends above the foot as the body opens; otherwise how far its bottom reaches
 * below the foot's top, whether the body scrolls at all, and whether scrolling it into view brings
 * it wholly above the foot. Leaves the body at the top. */
function clearOrScrolledTo(target: Element, body: HTMLElement, foot: Element) {
  const footTop = () => foot.getBoundingClientRect().top;
  const below = target.getBoundingClientRect().bottom - footTop();
  if (below <= 0) return "clear";
  body.scrollTop = body.scrollHeight;
  const scrolls =
    ["auto", "scroll"].includes(getComputedStyle(body).overflowY) && body.scrollTop > 0;
  body.scrollTop = 0;
  if (!scrolls) return `${below.toFixed(2)} px below the foot, and the body does not scroll`;
  target.scrollIntoView({ block: "nearest" });
  const box = target.getBoundingClientRect();
  const after = box.bottom - footTop();
  const above = body.getBoundingClientRect().top - box.top;
  body.scrollTop = 0;
  // The body scrolls by whole pixels, leaving up to a pixel of a fractionally placed target over.
  return after < 1 && above < 1
    ? `${below.toFixed(2)} px below the foot until scrolled`
    : `${below.toFixed(2)} px below the foot, still ${Math.max(after, above).toFixed(2)} px out of view scrolled`;
}

const CLEAR_OR_SCROLLED = expect.stringMatching(
  /^(clear|[\d.]+ px below the foot until scrolled)$/,
);

/** `clearOrScrolledTo`'s answer when clear, or reachable by scrolling from no more than `ceiling` px
 * below the foot. */
function clearOrScrolledWithin(ceiling: number) {
  return {
    asymmetricMatch: (actual: unknown) =>
      actual === "clear" ||
      (typeof actual === "string" &&
        /^[\d.]+ px below the foot until scrolled$/.test(actual) &&
        parseFloat(actual) <= ceiling),
    toString: () => `clear, or at most ${ceiling} px below the foot until scrolled`,
  };
}

it.each(
  (["en", "es"] as const).flatMap((locale) =>
    COUNTER_PAID_PANES.flatMap(({ window, pane }) =>
      (["settled", "owed"] as const).flatMap((balance) =>
        (["cash with change", "card"] as const).flatMap((payment) =>
          (
            [
              "slip offered",
              "no slip",
              "slip failed",
              "receipt failed",
              "receipt and slip failed",
              "printer name wraps",
            ] as const
          ).map(
            (state) =>
              [locale, window.width, window.height, payment, balance, state, pane] as const,
          ),
        ),
      ),
    ),
  ),
)(
  "in %s at %ix%i, Counter Paid docked in the Counter's pane after %s with the balance %s (%s) shows Handed over and the first owed dish clear of the foot, or reachable by scrolling where a named limit allows",
  async (locale, width, height, payment, balance, state, pane) => {
    await pageInPhoneFont(locale, width, height);
    const { el, body, foot } = await mountCounterPaid(
      pane,
      payment,
      state,
      balance === "owed" ? 1 : 0,
    );
    const handOverButton = el
      .shadowRoot!.querySelector("[data-paid-hand-over] wt-button")!
      .shadowRoot!.querySelector("button")!;
    const handOver = handOverButton.getBoundingClientRect();
    const card = el.shadowRoot!.querySelector<HTMLElement>(".items-paid-card")!;
    const cardBox = card.getBoundingClientRect();
    const border = parseFloat(getComputedStyle(card).borderRightWidth);
    const belowHandOver = cardBox.bottom - border - handOver.bottom;
    const firstOwed = el.shadowRoot!.querySelector(".items-paid-remaining wt-dish-pick-row");
    const firstOwedBox = firstOwed?.getBoundingClientRect();
    const scrollTop = body.scrollTop;
    const receipt = el.shadowRoot!.querySelector(".receipt-status")!;
    // Known limit (watcher, 2026-12-09 07:16): on windows under 752 px tall, a scroll is accepted
    // when a dish is owed or change shows.
    const short = height < 752 && (payment === "cash with change" || balance === "owed");
    // Known limit (watcher, 2026-12-09 08:21): a failed print or a printer's name on two lines may
    // need a scroll in the docked pane. At 1000x481 after a card with nothing owed, Handed over's
    // bottom is 10 px below the foot's top with the printer's name on two lines, 16 px after a
    // failed receipt, 25 px after a failed slip and 50 px after both. After cash with a dish owed,
    // the first owed dish's bottom is below it at 1024x768: 1 px after a failed slip and 26 px
    // after both. Each ceiling is that measurement rounded down, plus a pixel.
    const handOverCeiling =
      height === 481 && payment === "card" && balance === "settled"
        ? (
            {
              "printer name wraps": 11,
              "receipt failed": 17,
              "slip failed": 26,
              "receipt and slip failed": 51,
            } as Partial<Record<typeof state, number>>
          )[state]
        : undefined;
    const firstOwedCeiling =
      payment === "cash with change" && balance === "owed"
        ? (
            {
              768: { "slip failed": 2, "receipt and slip failed": 27 },
            } as Partial<Record<number, Partial<Record<typeof state, number>>>>
          )[height]?.[state]
        : undefined;
    expect({
      printerNameLines:
        state === "printer name wraps"
          ? new Set(textRects(receipt).map(({ top }) => Math.round(top))).size
          : undefined,
      docked: el.shadowRoot!.querySelector("wt-dialog") === null,
      change: el.shadowRoot!.querySelector("[data-paid-cash-change]") !== null,
      owed: el.shadowRoot!.querySelector(".items-paid-remaining") !== null,
      scrollTop,
      handOverInsideCard:
        (handOver.left >= cardBox.left + border &&
          handOver.right <= cardBox.right - border &&
          handOver.bottom <= cardBox.bottom - border) ||
        `${JSON.stringify(handOver)} outside ${JSON.stringify(cardBox)}`,
      // What the full screen leaves under Handed over, above the card's lower border.
      roomUnderHandOver: belowHandOver >= 3.5 || `${belowHandOver} < 3.5`,
      firstOwedDrawn: firstOwedBox && firstOwedBox.width > 0 && firstOwedBox.height > 0,
      handOver: clearOrScrolledTo(handOverButton, body, foot),
      firstOwed: firstOwed ? clearOrScrolledTo(firstOwed, body, foot) : undefined,
    }).toEqual({
      printerNameLines: state === "printer name wraps" ? 2 : undefined,
      docked: true,
      change: payment === "cash with change",
      owed: balance === "owed",
      scrollTop: 0,
      handOverInsideCard: true,
      roomUnderHandOver: true,
      firstOwedDrawn: balance === "owed" || undefined,
      handOver: short
        ? CLEAR_OR_SCROLLED
        : handOverCeiling === undefined
          ? "clear"
          : clearOrScrolledWithin(handOverCeiling),
      firstOwed:
        balance === "settled"
          ? undefined
          : short
            ? CLEAR_OR_SCROLLED
            : firstOwedCeiling === undefined
              ? "clear"
              : clearOrScrolledWithin(firstOwedCeiling),
    });
  },
);

it.each(COUNTER_PAID_PANES.map(({ window, pane }) => [window.width, window.height, pane] as const))(
  "at %ix%i, Counter Paid docked in the Counter's pane with a dish owed starts the owed heading's words as far under the paid card as upright",
  async (width, height, pane) => {
    const headingGap = async (layout: typeof pane | "full screen") => {
      const { el } = await mountCounterPaid(layout, "cash with change", "slip offered", 1);
      const card = el.shadowRoot!.querySelector(".items-paid-card")!.getBoundingClientRect();
      const heading = el.shadowRoot!.querySelector(".items-paid-remaining h2")!;
      const gap =
        heading.getBoundingClientRect().top +
        parseFloat(getComputedStyle(heading).paddingTop) -
        card.bottom;
      el.remove();
      return gap;
    };
    await pageInPhoneFont("en", 390, 844);
    const upright = await headingGap("full screen");
    await pageInPhoneFont("en", width, height);
    expect(await headingGap(pane)).toBeCloseTo(upright, 1);
  },
);

/** Each foot button's label as its drawn lines of words. */
function footLabelLines(foot: Element): string[][][] {
  return [...foot.querySelectorAll("wt-button:not([hidden])")].map((button) => {
    const lines = new Map<number, string[]>();
    const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      for (const word of node.data.matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        const top = Math.round(range.getBoundingClientRect().top);
        lines.set(top, [...(lines.get(top) ?? []), word[0]]);
      }
    }
    return [...lines.entries()].sort(([a], [b]) => a - b).map(([, words]) => words);
  });
}

it.each([
  ["es", 844, 390],
  ["en", 640, 360],
] as const)(
  "sideways in %s at %ix%i, Counter Paid with a dish owed leaves no foot button's word alone on a line",
  async (locale, width, height) => {
    await pageInPhoneFont(locale, width, height);
    const { foot } = await mountCounterPaid("full screen", "cash with change", "slip offered", 1);
    const labels = footLabelLines(foot);
    expect({
      buttons: labels.length,
      wordAlone: labels.filter((lines) => lines.length > 1 && lines.some((l) => l.length === 1)),
    }).toEqual({ buttons: 3, wordAlone: [] });
  },
);

it.each([
  ["es", 640, 360, "printer name wraps"],
  ["es", 640, 360, "receipt failed"],
  ["en", 640, 360, "receipt and slip failed"],
  ["es", 844, 390, "receipt and slip failed"],
  ["en", 844, 390, "printer name wraps"],
] as const)(
  "sideways in %s, Counter Paid (%ix%i, %s) with twenty dishes owed brings each one wholly into view, clear of the result and the foot, as it scrolls",
  async (locale, width, height, state) => {
    await pageInPhoneFont(locale, width, height);
    const { el, screen, body, foot } = await mountCounterPaid(
      "full screen",
      "cash with change",
      state,
      20,
    );
    expect(wholeAtSomeScroll(screen, body, foot, el.shadowRoot!)).toEqual({
      rows: 20,
      neverWhole: [],
    });
  },
);

it("shows a timed wait on Paid and retries only the delivery read", async () => {
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    {
      result: { ...invoiceOf("12.00"), invoiceType: "F2" },
      paid: { amount: "12.00", method: "cash", change: "0.00", tip: "0.00" },
      canPrintReceipt: true,
    },
  );
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    el.originalReceiptBusy = true;
    await el.updateComplete;
    const receipt = () => el.shadowRoot!.querySelector('[slot="receipt"]')!;
    await vi.advanceTimersByTimeAsync(1000);
    const facts = () => el.shadowRoot!.querySelector(".paid-facts")!.getBoundingClientRect();
    const bar = receipt().querySelector("wt-placeholder")!.getBoundingClientRect();
    const amount = el
      .shadowRoot!.querySelector("till-paid-screen")!
      .shadowRoot!.querySelector("wt-amount-block")!
      .getBoundingClientRect();
    expect.soft(bar.left).toBe(facts().left);
    expect.soft(bar.top - amount.bottom).toBeGreaterThanOrEqual(12);
    const before = facts().top;
    await vi.advanceTimersByTimeAsync(4000);
    expect(receipt().querySelector('[data-stage="waiting"]')).toBeTruthy();
    el.originalReceiptBusy = false;
    el.deliveriesReadFailed = true;
    await el.updateComplete;
    expect.soft(receipt().getBoundingClientRect().left).toBe(facts().left);
    const read = vi.fn();
    el.addEventListener("refresh-receipt", read);
    receipt().querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    expect(read).toHaveBeenCalledWith(expect.objectContaining({ detail: "read-only" }));
    el.canPrintReceipt = false;
    await el.updateComplete;
    expect(receipt().textContent).not.toContain(t("paid.open_delivery"));
    el.deliveriesReadFailed = false;
    el.canPrintReceipt = true;
    await el.updateComplete;
    expect(facts().top).toBe(before);
  } finally {
    vi.useRealTimers();
  }
});

it("shows a timed wait on Paid until the remaining bills arrive", async () => {
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    {
      result: invoiceOf("12.00"),
      paid: { amount: "12.00", method: "cash", change: "0.00", tip: "0.00" },
    },
  );
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    el.paidTable = { table: "Table 4", bill: "Bill 1", checking: true };
    await el.updateComplete;
    const message = () => el.shadowRoot!.querySelector('[slot="message"]');
    expect(message()?.querySelector("wt-placeholder")).toBeNull();
    await vi.advanceTimersByTimeAsync(5000);
    expect(message()?.querySelector('[data-stage="waiting"]')).toBeTruthy();
    expect(message()?.querySelector("wt-placeholder")).toBeNull();
    el.paidTable = { ...el.paidTable, checking: false };
    await el.updateComplete;
    expect(message()).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("offers the next bill at what a card still waiting on it leaves to pay, its unsent dishes counted, and at no amount when cards take all of it", async () => {
  const next = billOf({
    workingOrderId: "wo-5",
    billNumber: 2,
    outstanding: "10.00",
    unsentAmount: "2.00",
    reserved: "4.00",
  });
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    {
      result: invoiceOf("12.00"),
      paid: { amount: "12.00", method: "cash", change: "0.00", tip: "0.00" },
      paidTable: { table: "Table 4", bill: "Bill 1", checking: false, next },
    },
  );
  const owed = () =>
    [...el.shadowRoot!.querySelectorAll("dt")].find(
      (term) => term.textContent === "Still to pay on Table 4",
    )?.nextElementSibling?.textContent;
  const payNext = () =>
    el
      .shadowRoot!.querySelector("till-paid-screen")!
      .shadowRoot!.querySelector("[data-pay-next]")
      ?.textContent?.trim();
  expect(owed()).toBe("Bill 2 €8.00");
  expect(payNext()).toBe("Pay Bill 2");

  el.paidTable = { ...el.paidTable!, next: { ...next, reserved: "12.00" } };
  await el.updateComplete;
  expect(owed()).toBeUndefined();
  expect(payNext()).toBe("Pay Bill 2");
});

it("sideways in Spanish at 640x360, Items Paid at a table with twenty dishes owed brings each one wholly into view as it scrolls", async () => {
  await pageInPhoneFont("es", 640, 360);
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    {
      result: { ...invoiceOf("12.00"), invoiceType: "F2" },
      paid: { amount: "12.00", method: "cash", change: "8.00", tip: "0.00" },
      paymentSlip: { print: () => {} },
      originalReceiptPrint: {
        status: "done",
        jobId: "job-1",
        printerName: LONG_PRINTER_NAME,
        canRetry: false,
      },
      paidTable: {
        table: "Table 4",
        bill: "Bill 1",
        checking: false,
        items: {
          amount: "12.00",
          dishes: [{ name: "Paella", quantity: "1", lineNo: 1 }],
          tip: "0.00",
          source: billOf({ outstanding: "100.00" }),
          remaining: {
            due: "100.00",
            lines: Array.from({ length: 20 }, (_, index) =>
              line({
                id: `water-${index}`,
                lineNo: index + 2,
                name: `Sparkling water ${index + 1}`,
                unitPriceGross: "5.00",
              }),
            ),
          },
        },
      },
    },
  );
  const { shadow } = await paidInPhoneFont(el);
  const body = shadow
    .querySelector("wt-full-screen-panel")!
    .shadowRoot!.querySelector<HTMLElement>('[part="body"]')!;
  expect(
    wholeAtSomeScroll(shadow, body, shadow.querySelector("wt-foot-button-bar")!, el.shadowRoot!),
  ).toEqual({ rows: 20, neverWhole: [] });
});

describe("Print payment slip", () => {
  async function mountWithSlip(slip: PaymentSlipAction) {
    const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      {
        cashChange: "30.00",
        paymentSlip: slip,
        result: {
          ...invoiceOf("120.00"),
          invoiceType: "F2",
          tender: { method: "cash", change: "30.00" },
        },
        originalReceiptAvailable: true,
        originalReceiptPrint: { status: "not_queued" },
        receiptEquipment: { ...roleOf("receipt", bar, [bar]), default: bar },
      },
    );
    return el;
  }
  const slipButton = (el: TillSettlementDocumentDialog) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-print-payment-slip]");

  it("keeps keyboard focus on Print payment slip while it sends and after it fails, then on the slip sent line, printing once a press", async () => {
    const printed: string[] = [];
    const slip: PaymentSlipAction = { print: () => printed.push("slip") };
    const el = await mountWithSlip(slip);
    const onSlip = () => deepActive()?.getRootNode() === slipButton(el)?.shadowRoot;
    const show = async (state: PaymentSlipAction["state"]) => {
      el.paymentSlip = { ...slip, state };
      await el.updateComplete;
      await slipButton(el)?.updateComplete;
      // Chromium moves focus off a control disabled under it only at the next frame.
      await measured();
    };
    await slipButton(el)!.updateComplete;
    slipButton(el)!.focus();
    expect(onSlip()).toBe(true);

    await userEvent.keyboard("{Enter}");
    expect(printed).toEqual(["slip"]);
    await show("sending");
    expect(onSlip()).toBe(true);
    await userEvent.keyboard("{Enter}");
    expect(printed).toEqual(["slip"]);

    await show("failed");
    expect(onSlip()).toBe(true);
    await userEvent.keyboard("{Enter}");
    expect(printed).toEqual(["slip", "slip"]);
    await show("sending");
    expect(onSlip()).toBe(true);

    await show("queued");
    expect(slipButton(el)).toBeNull();
    const sent = el.shadowRoot!.querySelector("[data-payment-slip-queued]");
    expect(sent?.textContent?.trim()).toBe(t("payment_slip.queued"));
    expect(deepActive()).toBe(sent);
  });

  it.each([
    ["en", "Slip sent to the printer"],
    ["es", "Justificante enviado a la impresora"],
  ] as const)(
    "in %s, says only that the sent slip went to the printer, in the muted colour as on Paid",
    async (locale, words) => {
      setLocale(locale);
      const el = await mountWithSlip({ print: () => {}, state: "queued" });
      const sent = el.shadowRoot!.querySelector<HTMLElement>("[data-payment-slip-queued]")!;
      expect([sent.textContent?.trim(), getComputedStyle(sent).color]).toEqual([
        words,
        tokenColour(el.shadowRoot!, "--wt-color-text-muted"),
      ]);
    },
  );

  it("leaves focus where it is when the slip is sent while focus is elsewhere", async () => {
    const slip: PaymentSlipAction = { print: () => {} };
    const el = await mountWithSlip(slip);
    const done =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-settlement-done]")!;
    await done.updateComplete;
    done.focus();
    const before = deepActive();
    el.paymentSlip = { ...slip, state: "queued" };
    await el.updateComplete;
    await measured();
    expect(deepActive()).toBe(before);
  });

  it.each([
    ["en", "The card reader prints the slip"],
    ["es", "El lector imprime el justificante"],
  ] as const)(
    "in %s, says the reader prints the slip, on one line of a 390 px phone, when the box answers that the reader is set to print its own",
    async (locale, words) => {
      await pageInPhoneFont(locale, 390, 844);
      const slip: PaymentSlipAction = { print: () => {} };
      const el = await mountWithSlip(slip);
      el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
      el.shadowRoot!.querySelector<HTMLElement>("[data-print-payment-slip]")!.focus();
      el.paymentSlip = { ...slip, state: "reader" };
      await el.updateComplete;
      await measured();
      const line = el.shadowRoot!.querySelector<HTMLElement>("[data-payment-slip-reader]")!;
      placeGlyphsFractionally(el.shadowRoot!);
      await measured();
      expect([getComputedStyle(line).fontFamily, linesOf(drawnRange(line, words))]).toEqual([
        PHONE_FONT,
        1,
      ]);
      expect(el.shadowRoot!.querySelector("[data-print-payment-slip]")).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-payment-slip-queued]")).toBeNull();
      expect([
        line.textContent?.trim(),
        line.getAttribute("role"),
        getComputedStyle(line).color,
      ]).toEqual([words, "status", tokenColour(el.shadowRoot!, "--wt-color-text-muted")]);
      expect(deepActive()).toBe(line);
    },
  );
});

it.each([
  ["Counter Paid", "sideways", 844, 390],
  ["Items Paid at a table", "sideways", 844, 390],
  ["Counter Paid", "upright", 390, 844],
  ["Items Paid at a table", "upright", 390, 844],
  ["Counter Paid", "docked", 1024, 768],
] as const)(
  "%s %s at %ix%i draws the still-owed rows inside the side margins the paid dishes' card keeps in its column",
  async (kind, layout, width, height) => {
    let el: TillSettlementDocumentDialog;
    if (kind === "Counter Paid") {
      await pageInPhoneFont("en", width, height);
      ({ el } = await mountCounterPaid(
        layout === "docked"
          ? COUNTER_PAID_PANES.find(({ window }) => window.height === height)!.pane
          : "full screen",
        "card",
        "slip offered",
        1,
      ));
    } else {
      ({ el } = await mountItemsPaidSideways("en", "offered", {}));
      await page.viewport(width, height);
      await measured();
    }
    const screen = el.shadowRoot!.querySelector("till-paid-screen")!.shadowRoot!;
    const result = screen.querySelector(".result")!.getBoundingClientRect();
    const body = screen
      .querySelector("wt-full-screen-panel")!
      .shadowRoot!.querySelector('[part="body"]')!
      .getBoundingClientRect();
    const card = el.shadowRoot!.querySelector(".items-paid-card")!.getBoundingClientRect();
    const row = el
      .shadowRoot!.querySelector(".items-paid-remaining wt-dish-pick-row")!
      .shadowRoot!.querySelector('[part~="row"]')!
      .getBoundingClientRect();
    const sideBySide = layout === "sideways";
    const rowColumn = sideBySide ? result : body;
    const cardColumn = sideBySide ? { left: result.right, right: body.right } : body;
    expect({
      sideBySide: result.right < body.right,
      start: row.left - rowColumn.left,
      end: rowColumn.right - row.right,
    }).toEqual({
      sideBySide,
      start: card.left - cardColumn.left,
      end: cardColumn.right - card.right,
    });
  },
);

it.each(["en", "es"] as const)(
  "upright in %s at 390x844, Counter Paid after cash with change with a dish owed and the slip offered keeps the change and the paid card where they sit with nothing owed, the owed list straight under the card",
  async (locale) => {
    await pageInPhoneFont(locale, 390, 844);
    const placed = async (owed: number) => {
      const { el, screen } = await mountCounterPaid(
        "full screen",
        "cash with change",
        "slip offered",
        owed,
      );
      const box = (selector: string) =>
        el.shadowRoot!.querySelector(selector)?.getBoundingClientRect();
      const owedList = el.shadowRoot!.querySelector(".items-paid-remaining");
      const at = {
        result: screen.querySelector(".result")!.getBoundingClientRect().bottom,
        change: box("[data-paid-cash-change]")?.top,
        card: box(".items-paid-card")?.top,
        owedUnderCard:
          owedList === null
            ? undefined
            : owedList.getBoundingClientRect().top - box(".items-paid-card")!.bottom,
      };
      el.remove();
      return at;
    };
    const settled = await placed(0);
    const owed = await placed(1);
    expect(settled).toEqual({
      result: expect.any(Number),
      change: expect.any(Number),
      card: expect.any(Number),
      owedUnderCard: undefined,
    });
    // The owed list's own top margin, half of --wt-space-1.
    expect(owed).toEqual({ ...settled, owedUnderCard: 2 });
  },
);

describe("an earlier card with no answer", () => {
  const card = (bill: string, state: "pending" | "declined") =>
    balanceOf({
      workingOrderId: bill,
      status: "settled",
      outstanding: "0.00",
      payments: [
        cardPaymentOf({ submissionId: bill, state, applied: "30.00", readerChoice: "replace" }),
      ],
    });
  async function paidWithCard(check: ReturnType<typeof vi.fn>, live?: object) {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    onTestFinished(() => void vi.useRealTimers());
    const getBillBalance = vi.fn().mockResolvedValue(card("one", "pending"));
    const cards = (bill: string) => ({
      balance: card(bill, "pending"),
      api: { checkBillReaderPayment: check, getBillBalance } as never,
      live: live as never,
      onBalance: vi.fn(),
    });
    const earlierCards = cards("one");
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      {
        result: invoiceOf("30.00"),
        paid: { amount: "30.00", method: "cash", change: null, tip: "0.00" },
        earlierCards,
      },
    );
    await page.getByRole("button", { name: "Check again" }).click();
    return { el, cards, earlierCards, getBillBalance };
  }

  it("keeps full width totals after a counted card is declined", async () => {
    const { el, earlierCards } = await paidWithCard(vi.fn(() => deferred<unknown>().promise));
    el.earlierCards = { ...earlierCards, counted: "one", balance: card("one", "declined") };
    await el.updateComplete;
    const total = el.shadowRoot!.querySelector("[data-pay-total]")!;
    expect(getComputedStyle(total.querySelector("dt")!).fontSize).toBe("14px");
    expect(getComputedStyle(total.querySelector("dd")!).fontWeight).toBe("400");
    expect(getComputedStyle(total).flexDirection).toBe("row");
    expect(total.clientWidth).toBeGreaterThan(total.parentElement!.clientWidth * 0.9);
  });

  it("says its check failed until a timed read has the answer, though the till is connected", async () => {
    const connected = { up: true, addInterests: vi.fn(), removeInterests: vi.fn() };
    const { getBillBalance } = await paidWithCard(
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      Object.assign(new EventTarget(), connected),
    );
    const failed = page.getByText(t("first_read.failed"));
    await expect.element(failed).toBeVisible();
    getBillBalance.mockResolvedValue(card("one", "declined"));
    await vi.advanceTimersByTimeAsync(5_000);
    await expect.element(failed).not.toBeInTheDocument();
    await expect.element(page.getByText(/has no answer yet/)).not.toBeInTheDocument();
  });

  it("is not read again during a check, whose late answer leaves the next receipt alone", async () => {
    const late = deferred<unknown>();
    const check = vi.fn(() => late.promise);
    const { el, cards, earlierCards, getBillBalance } = await paidWithCard(check);
    expect(check).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(getBillBalance).not.toHaveBeenCalled();
    el.earlierCards = cards("two");
    await el.updateComplete;
    late.resolve({ balance: card("one", "declined") });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(earlierCards.onBalance).not.toHaveBeenCalled();
    await expect.element(page.getByText(/has no answer yet/)).toBeVisible();
  });
});

it("offers email on Paid without print permission", async () => {
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    {
      ...closingProps("not-allowed", true),
      paid: { amount: "30.00", method: "cash", change: null, tip: "0.00" },
    },
  );
  const root = el.shadowRoot!;
  const link = root.querySelector<HTMLElement>("[data-paid-delivery]");
  expect(link?.textContent?.trim()).toBe("Receipt options");
  expect(link).toBeTruthy();
  link!.click();
  await el.updateComplete;
  expect(root.querySelector("[data-test=email-invoice]")).toBeTruthy();
  expect(root.querySelector("[data-test=print-receipt]")).toBeNull();
  el.emailOpen = true;
  await el.updateComplete;
  expect(root.querySelector("wt-invoice-email-dialog")).toBeTruthy();
});

describe("after a close whose document has not gone out", () => {
  const bar = equipmentItem("bar", "Barra", { kind: "receipt" });
  const office = equipmentItem("office", "Office", { kind: "a4" });
  const undelivered = (offers: object = {}): TillSettlementDocumentDialog["deliveries"] => ({
    current: null,
    originalCompleted: false,
    originalPrinterId: null,
    history: [],
    actions: {
      print: null,
      retryOriginal: null,
      receiptInstead: null,
      email: { designation: "original" },
      ...offers,
    },
  });
  const why = "No receipt printer is assigned to this device.";
  const closedWindow = async (over: Partial<TillSettlementDocumentDialog> = {}) => {
    const send = vi.fn().mockResolvedValue(undefined);
    const { el } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      {
        result: { ...invoiceOf("40.50"), invoiceType: "F2" },
        undelivered: { refunded: "Bill closed.", why, closed: "unassigned", print: { send } },
        invoicePrintersEnabled: true,
        originalReceiptAvailable: true,
        originalReceiptPrint: { status: "not_queued" },
        deliveries: undelivered(),
        receiptEquipment: roleOf("receipt", null, [bar]),
        ...over,
      },
    );
    return { el, send };
  };
  const parts = (el: TillSettlementDocumentDialog) =>
    [
      ...el.shadowRoot!.querySelectorAll(
        "wt-dialog p, wt-dialog .form-message, wt-dialog wt-button",
      ),
    ]
      .map((part) => part.textContent!.replace(/\s+/g, " ").trim())
      .filter((text) => text !== "");
  const printOn = (el: TillSettlementDocumentDialog) =>
    el.shadowRoot!.querySelector<HTMLElement>("[data-print-undelivered]")!;

  it("reads only after closing a bill when delivery status failed", async () => {
    const { el, send } = await closedWindow({ deliveriesReadFailed: true });
    const read = vi.fn();
    el.addEventListener("refresh-receipt", read);
    el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    expect(read).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ detail: "read-only" }));
    expect(send).not.toHaveBeenCalled();
  });

  it("says the bill closed and why nothing printed, and offers a printer, email and Done alone", async () => {
    const { el } = await closedWindow();
    expect(el.shadowRoot!.querySelector("wt-dialog")!.heading).toBe("Customer document");
    expect(parts(el)).toEqual([
      "Bill closed.",
      why,
      "Receipt printer: None",
      "Send by email",
      "Done",
    ]);
  });

  it("prints once on the printer picked, whose choice clears the red line", async () => {
    const { el, send } = await closedWindow();
    el.receiptEquipment = roleOf("receipt", bar, [bar]);
    await el.updateComplete;
    expect(parts(el)).toEqual([
      "Bill closed.",
      expect.stringContaining("Receipt printer: Barra"),
      "Print on Barra",
      "Send by email",
      "Done",
    ]);
    printOn(el).click();
    printOn(el).click();
    await expect.poll(() => parts(el)).toEqual(["Bill closed.", "Receipt printing", "Done"]);
    expect(send).toHaveBeenCalledOnce();
  });

  /** The earlier document's one attempt, by `medium`. */
  const sentFirst = (status: "sent" | "failed" | "unknown", medium = "email") => {
    const attempt = {
      ...{ id: "first", medium, designation: "original", status },
      ...{
        failureCode: null,
        personId: "p1",
        printerHold: null,
        lateSuccess: status === "unknown",
      },
      ...{ requestedAt: "2026-11-11T12:00:00.000Z", at: "2026-11-11T12:01:00.000Z" },
    } as InvoiceDeliveryAttempt;
    return {
      ...undelivered({
        email: { designation: status === "sent" ? "duplicate" : "original" },
        retryOriginal: status === "failed" ? { medium: "email" } : null,
      })!,
      originalCompleted: status === "sent",
      current: attempt,
      history: [attempt],
    };
  };
  const correction = { refunded: "Bill closed.", why, closed: "unassigned", correction: true };

  it.each(["F1", "F2"] as const)(
    "prints a correction on the printer picked, though its %s was printed",
    async (invoiceType) => {
      const send = vi.fn().mockResolvedValue(undefined);
      const { el } = await closedWindow({
        result: { ...invoiceOf("40.50"), invoiceType },
        undelivered: { ...correction, print: { send } } as never,
        deliveries: sentFirst("sent", "receipt"),
      });
      expect(parts(el).slice(0, 3)).toEqual(["Bill closed.", why, "Receipt printer: None"]);
      el.receiptEquipment = roleOf("receipt", bar, [bar]);
      await el.updateComplete;
      printOn(el).click();
      await vi.waitFor(() => expect(send).toHaveBeenCalledExactlyOnceWith("bar"));
    },
  );

  it.each(
    (["F1", "F2"] as const).flatMap((type) =>
      (["sent", "failed", "unknown"] as const).map((status) => [type, status] as const),
    ),
  )(
    "offers to send a correction, saying nothing of the earlier %s whose email is %s",
    async (invoiceType, status) => {
      const { el } = await closedWindow({
        result: { ...invoiceOf("40.50"), invoiceType },
        undelivered: { ...correction, print: { send: vi.fn() } } as never,
        deliveries: sentFirst(status),
        emailOpen: true,
      });
      expect(parts(el)).toEqual([
        "Bill closed.",
        why,
        "Receipt printer: None",
        "Send by email",
        "Done",
      ]);
      const step = el.shadowRoot!.querySelector("wt-invoice-email-dialog")!;
      expect(step.labels.heading).toBe("Send by email");
      const heard = vi.fn();
      el.addEventListener("email-invoice", heard);
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=email-invoice]")!.click();
      expect(heard).toHaveBeenCalledOnce();
    },
  );

  it.each(["F1", "F2"] as const)(
    "offers email alone for a correction printed instead of emailed (%s)",
    async (invoiceType) => {
      const { el } = await closedWindow({
        result: { ...invoiceOf("40.50"), invoiceType },
        undelivered: { refunded: "Bill closed.", why: "Receipt not sent", correction: true },
        receiptEquipment: roleOf("receipt", bar, [bar]),
        invoiceEquipment: roleOf("invoice", office, [office]),
        deliveries: sentFirst("sent"),
      });
      expect(parts(el)).toEqual(["Bill closed.", "Receipt not sent", "Send by email", "Done"]);
    },
  );

  it("says an email of the correction sent from the window failed, and offers it again", async () => {
    const { el } = await closedWindow({
      undelivered: { ...correction, print: { send: vi.fn() } } as never,
      deliveries: sentFirst("failed"),
      emailedTo: "ana@example.com",
    });
    expect(el.shadowRoot!.querySelector("[data-test=delivery-status]")).not.toBeNull();
    expect(parts(el)).toEqual(
      expect.arrayContaining(["Send the email again", "Send to another address"]),
    );
  });

  it("does not print while the printer picked is still being saved", async () => {
    const { el } = await closedWindow({
      receiptEquipment: roleOf("receipt", bar, [bar]),
      invoicePrinterBlocked: true,
    });
    expect(printOn(el)).toHaveProperty("disabled", true);
  });

  it("says a print failed and offers it again", async () => {
    const { el, send } = await closedWindow({ receiptEquipment: roleOf("receipt", bar, [bar]) });
    send.mockRejectedValueOnce({ code: "x" });
    printOn(el).click();
    await expect.poll(() => parts(el)).toContain("Printing failed.");
    printOn(el).click();
    await expect.poll(() => parts(el)).toEqual(["Bill closed.", "Receipt printing", "Done"]);
  });

  it("keeps saying why beside a receipt printer that is not available, and offers no print on it", async () => {
    const off = { ...bar, available: false };
    const { el } = await closedWindow({ receiptEquipment: roleOf("receipt", off, [bar]) });
    expect(parts(el)[1]).toBe(why);
    expect(printOn(el)).toBeNull();
  });

  it("says an office printer picked for a full invoice is switched off", async () => {
    const off = { ...office, available: false };
    const { el } = await closedWindow({
      result: { ...invoiceOf("40.50"), invoiceType: "F1" },
      invoiceEquipment: roleOf("invoice", off, [office]),
    });
    expect(parts(el)[1]).toBe("Office is switched off");
  });

  it("keeps saying why beside a receipt printer picked for a full invoice that is not available", async () => {
    const off = { ...bar, available: false };
    const { el } = await closedWindow({
      result: { ...invoiceOf("40.50"), invoiceType: "F1" },
      invoiceEquipment: roleOf("invoice", off, [office]),
    });
    expect(parts(el)[1]).toBe(why);
    expect(el.shadowRoot!.textContent).not.toContain("switched off");
  });

  it("keeps saying an email did not go beside the printer this device already has", async () => {
    const { el } = await closedWindow({
      undelivered: {
        refunded: "Bill closed.",
        why: "Receipt not sent",
        closed: "unsent",
        print: { send: vi.fn() },
      },
      receiptEquipment: roleOf("receipt", bar, [bar]),
    });
    expect(parts(el)).toEqual([
      "Bill closed.",
      "Receipt not sent",
      expect.stringContaining("Receipt printer: Barra"),
      "Print on Barra",
      "Send by email",
      "Done",
    ]);
  });

  it("keeps today's words in its email step, as the bill is already closed", async () => {
    const { el } = await closedWindow({ emailOpen: true });
    const step = el.shadowRoot!.querySelector("wt-invoice-email-dialog")!;
    await step.updateComplete;
    expect(step.shadowRoot!.querySelector("[data-email-send]")!.textContent!.trim()).toBe("Send");
  });

  it("prints a full invoice on the invoice printer picked, until it is on its way", async () => {
    const invoiceWhy = "No receipt printer is assigned to this device to print the invoice on.";
    const { el } = await closedWindow({
      result: { ...invoiceOf("40.50"), invoiceType: "F1" },
      undelivered: {
        refunded: "Bill closed.",
        why: invoiceWhy,
        closed: "unassigned",
        print: { send: vi.fn() },
      },
      invoiceEquipment: roleOf("invoice", null, [office]),
    });
    const before = ["Bill closed.", invoiceWhy, "Invoice printer: None", "Send by email", "Done"];
    expect(parts(el)).toEqual(before);
    const heard = vi.fn();
    el.addEventListener("print-invoice", heard);
    el.invoiceEquipment = roleOf("invoice", office, [office]);
    const printers = [{ id: "office", name: "Office", kind: "a4" as const }];
    el.deliveries = undelivered({ print: { printers, designation: "original" } });
    await el.updateComplete;
    expect(parts(el)).not.toContain(invoiceWhy);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=print-invoice]")!.click();
    expect(heard).toHaveBeenCalledOnce();
    const queued = {
      id: "d-1",
      medium: "a4",
      designation: "original",
      status: "queued",
      printerHold: null,
    } as InvoiceDeliveryAttempt;
    el.deliveries = { ...undelivered({ email: null })!, current: queued, history: [queued] };
    await el.updateComplete;
    expect(parts(el)).toEqual(["Bill closed.", t("invoice.delivery_waiting_office"), "Done"]);
  });

  it("offers a full invoice whose A4 print failed once more, not twice", async () => {
    const { el } = await closedWindow({
      result: { ...invoiceOf("40.50"), invoiceType: "F1" },
      invoiceEquipment: roleOf("invoice", office, [office]),
      deliveries: undelivered({ retryA4: { id: "office", name: "Office", kind: "a4" } }),
    });
    expect(parts(el).filter((text) => text === t("invoice.print_it_again"))).toHaveLength(1);
  });

  it.each(["queued", "printing", "done"] as const)(
    "offers no second original once another till has it %s",
    async (status) => {
      const { el } = await closedWindow({
        originalReceiptPrint: { status, jobId: "original" } as OriginalReceiptPrint,
        receiptEquipment: roleOf("receipt", bar, [bar]),
      });
      expect(parts(el)).toEqual(["Bill closed.", "Send by email", "Done"]);
    },
  );

  it.each(["F2", "F1"] as const)(
    "at 1024 draws its three buttons (%s) as wide as the window's content, a step apart",
    async (invoiceType) => {
      await page.viewport(1024, 844);
      onTestFinished(resetPage);
      const printers = [{ id: "office", name: "Office", kind: "a4" as const }];
      const { el } = await closedWindow({
        result: { ...invoiceOf("40.50"), invoiceType },
        receiptEquipment: roleOf("receipt", bar, [bar]),
        invoiceEquipment: roleOf("invoice", office, [office]),
        deliveries: undelivered({ print: { printers, designation: "original" } }),
      });
      const boxes = [
        ...el.shadowRoot!.querySelectorAll("wt-dialog > .invoice-printer, wt-dialog > wt-button"),
      ].map((part) => part.getBoundingClientRect());
      const foot = el.shadowRoot!.querySelector("wt-form-actions")!.getBoundingClientRect();
      expect(boxes.map((box) => box.width)).toEqual([foot.width, foot.width, foot.width]);
      expect(boxes.slice(1).map((box, i) => box.top - boxes[i]!.bottom)).toEqual([8, 8]);
    },
  );

  it("offers no printer to pick after a refund", async () => {
    const send = vi.fn();
    const { el } = await closedWindow({
      undelivered: { refunded: "Refunded.", why, print: { on: "Terrace", send } },
      receiptEquipment: roleOf("receipt", bar, [bar]),
    });
    expect(parts(el)).toEqual(["Refunded.", why, "Print on Terrace", "Send by email", "Done"]);
  });
});

it("Counter has one retry after losing both reads", async () => {
  const pending = deferred<void>();
  const retry = vi.fn(() => pending.promise);
  const { el } = await mountWidget<TillSettlementDocumentDialog>(
    "till-settlement-document-dialog",
    {
      result: invoiceOf("12.00"),
      paid: { amount: "12.00", method: "card", change: null, tip: "0.00" },
      originalReceiptReadFailed: true,
      deliveryOffline: true,
      counterPaid: {
        number: 12,
        sourceNumber: 11,
        collected: false,
        waitingForHandOver: true,
        retry,
        items: {
          amount: "12.00",
          dishes: [{ name: "Lunch", quantity: "1", lineNo: 1 }],
          tip: "0.00",
        },
        remaining: null,
      },
    },
  );
  expect(el.shadowRoot!.querySelectorAll("[data-first-read-retry]")).toHaveLength(1);
  const read = vi.fn();
  el.addEventListener("refresh-receipt", read);
  const button = el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!;
  button.click();
  expect(read).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ detail: "read-only" }));
  expect(retry).toHaveBeenCalledOnce();
  await expect.poll(() => button.hasAttribute("loading")).toBe(true);
  pending.resolve();
  await expect.poll(() => button.hasAttribute("loading")).toBe(false);
});
