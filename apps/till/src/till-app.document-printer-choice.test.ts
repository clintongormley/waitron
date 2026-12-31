import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { TillApi } from "./api/client.js";
import type { InvoiceDeliveryStatus } from "./api/invoice-delivery-api.js";
import type { DeviceEquipment } from "./api/device-session-api.js";
import type { WtCombobox } from "@waitron/ui";
import { TillApp } from "./till-app.js";
import { TillTicketView } from "./screens/till-ticket-view.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import { cleanupWidgets, mountWidget, segmentedButton } from "./widgets/test-helpers.js";
import { codeMessage } from "./i18n/codes.js";
import { setLocale } from "./i18n/t.js";
import {
  emit,
  flush,
  invoiceOf,
  lock,
  resetBillPayDrafts,
  shell,
  stubApi,
  till,
  offers,
} from "../test/bill-pay-app.js";
import { equipmentItem, roleOf } from "../test/pay-equipment-fixtures.js";
import { billOptions, listPage, transactionRow } from "../test/find-bill-fixtures.js";
import { liveReadFixture } from "../test/live-connection.js";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";

const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
const belt = equipmentItem("belt", "Belt", {
  kind: "receipt",
  portable: true,
  heldBy: { deviceId: "other", deviceName: "Patio", personName: null },
});
const equipment = (item = bar): DeviceEquipment => ({
  roles: [roleOf("receipt", item, [bar, belt])],
});
const delivered: InvoiceDeliveryStatus = {
  current: null,
  originalCompleted: true,
  originalPrinterId: null,
  history: [],
  actions: { print: null, retryOriginal: null, receiptInstead: null, email: null },
};

const a4Waiting: InvoiceDeliveryStatus = {
  ...delivered,
  originalCompleted: false,
  current: {
    id: "a4-job",
    medium: "a4",
    designation: "original",
    status: "queued",
    failureCode: null,
    requestedAt: "2026-11-12T12:00:00Z",
    at: null,
    personId: "staff",
    printerHold: null,
    lateSuccess: false,
  },
  actions: { ...delivered.actions, receiptInstead: { deliveryId: "a4-job" } },
};
const ticket = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillTicketView>(
    "till-ticket-view, till-settlement-document-dialog",
  )!;
const part = (el: TillApp, key: string) =>
  ticket(el).shadowRoot!.querySelector<HTMLElement>(`[data-test=${key}]`)!;
const press = async (el: TillApp, key: string) => {
  expect(part(el, key), key).not.toBeNull();
  await userEvent.click(part(el, key));
  await flush(el);
};
/** Print again on a found receipt: open its sheet, make any choices, then press its Print. */
const printAgain = async (el: TillApp, choose: Record<string, string> = {}) => {
  await press(el, "reprint");
  const root = ticket(el).shadowRoot!;
  for (const [name, value] of Object.entries(choose))
    await chooseOption(root.querySelector(`wt-combobox[name=${name}]`)!, value);
  await userEvent.click(root.querySelector<HTMLElement>("[data-print-again]")!);
  await flush(el);
};
const sheetRefusal = (el: TillApp) =>
  ticket(el)
    .shadowRoot!.querySelector(".print-again-content wt-form-actions")!
    .shadowRoot!.querySelector("[data-error]");
beforeEach(() => {
  resetBillPayDrafts();
  setLocale("en-GB");
});
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

async function sold(invoiceType = "F1", overrides: Record<string, unknown> = {}) {
  const api = stubApi({
    listDefaultZoneOffers: vi.fn().mockResolvedValue({
      ...offers,
      context: { ...offers.context },
    }),
    listZoneOffers: vi.fn().mockResolvedValue({
      ...offers,
      context: { ...offers.context },
    }),
    printReceipt: vi.fn().mockResolvedValue(undefined),
    getTill: vi.fn().mockResolvedValue({
      ...till,
      deviceId: "dev-1",
      receiptLanguages: ["en-GB"],
      capabilities: ["take-orders", "take-cash", "print-receipt"],
    }),
    recordSale: vi.fn().mockResolvedValue({ ...invoiceOf("12.00"), invoiceType }),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    getInvoiceDeliveries: vi.fn().mockResolvedValue(null),
    getDeviceEquipment: vi.fn().mockResolvedValue(equipment()),
    ...overrides,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "staff", displayName: "Staff", permissions: [] });
  await flush(el);
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  counter.store.addProduct(
    {
      id: "coffee",
      menuItemId: "coffee",
      name: "Coffee",
      customerName: { en: "Coffee" },
      pricingUnit: "each",
      unitPrice: "12.00",
      category: null,
      allergens: null,
      menuId: "cat-default",
      menuName: "Menu",
    },
    "1",
  );
  const id = counter.store.id;
  emit(counter, "confirm-payment", { method: "cash", amount: "12.00" });
  await flush(el);
  expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull();
  if (invoiceType === "F1") {
    await userEvent.click(
      segmentedButton(ticket(el).shadowRoot!, "[data-settlement-choice]", "receipt")!,
    );
    await flush(el);
  }
  await press(el, "invoice-printer-toggle");
  return { el, api, id };
}

it.each(["F1", "F2"])(
  "%s waits for Receipt's PUT snapshot, without an Invoice offer read, then dispatches its original",
  async (type) => {
    let saved!: (value: DeviceEquipment) => void;
    const setDeviceEquipment = vi.fn<TillApi["setDeviceEquipment"]>(
      () =>
        new Promise((resolve) => {
          saved = resolve;
        }),
    );
    const { el, api, id } = await sold(type, { setDeviceEquipment });
    const reads = vi.mocked(api.getInvoiceDeliveries).mock.calls.length;
    ticket(el)
      .shadowRoot!.querySelector("wt-combobox")!
      .dispatchEvent(
        new CustomEvent("wt-change", {
          detail: { value: "belt" },
          bubbles: true,
          composed: true,
        }),
      );
    await flush(el);
    await userEvent.click(
      ticket(el).shadowRoot!.querySelector<HTMLElement>("[data-equipment-take]")!,
    );
    await flush(el);
    expect(setDeviceEquipment.mock.calls.map(([change]) => change)).toEqual([
      { role: "receipt", selection: { id: "belt" }, via: "list", takeOver: true },
    ]);
    expect(part(el, "print-receipt").hasAttribute("disabled")).toBe(true);
    saved(equipment({ ...belt, heldBy: null }));
    await flush(el);
    expect(part(el, "print-receipt").textContent!.trim()).toBe("Print on Belt");
    expect(part(el, "print-receipt").hasAttribute("disabled")).toBe(false);
    expect(api.getInvoiceDeliveries).toHaveBeenCalledTimes(reads);
    expect(api.printReceipt).not.toHaveBeenCalled();
    await press(el, "print-receipt");
    expect(api.printReceipt).toHaveBeenCalledWith(id);
  },
);

it("Equipment's Receipt save updates the open document row", async () => {
  const { el } = await sold("F2", {
    setDeviceEquipment: vi.fn().mockResolvedValue(equipment(belt)),
  });
  emit(shell(el), "open-equipment");
  await flush(el);
  const dialog = el.shadowRoot!.querySelector("till-equipment-dialog")!;
  emit(dialog, "equipment-change", {
    role: "receipt",
    selection: { id: "belt" },
    via: "list",
    takeOver: true,
  });
  await flush(el);
  emit(dialog, "close");
  await flush(el);
  expect(part(el, "print-receipt").textContent!.trim()).toBe("Print on Belt");
});

it.each(["saved", "refused"])(
  "an armed Receipt tap over an open document is confirmed only when %s",
  async (outcome) => {
    const { el } = await sold("F2", {
      setDeviceEquipment:
        outcome === "saved"
          ? vi.fn().mockResolvedValue(equipment(belt))
          : vi.fn().mockRejectedValue({ code: "printer.not_found", status: 404 }),
    });
    emit(shell(el), "open-equipment");
    await flush(el);
    const dialog = el.shadowRoot!.querySelector("till-equipment-dialog")!;
    const answered = vi.spyOn(dialog, "answered");
    const change = { role: "receipt", selection: { id: "belt" }, via: "scan", takeOver: false };
    emit(dialog, "equipment-change", change);
    await flush(el);
    await vi.waitFor(() => expect(answered).toHaveBeenCalledTimes(1));
    expect(answered.mock.calls[0]![0]).toBe(change);
    expect(answered.mock.calls[0]![1]).toEqual(
      outcome === "saved" ? equipment(belt) : { error: expect.any(String) },
    );
  },
);

it("a stored Receipt tap is answered though a later choice replaced it", async () => {
  const { el } = await sold("F2", {
    setDeviceEquipment: vi.fn().mockResolvedValue(equipment(belt)),
  });
  emit(shell(el), "open-equipment");
  await flush(el);
  const dialog = el.shadowRoot!.querySelector("till-equipment-dialog")!;
  const answered = vi.spyOn(dialog, "answered");
  const change = { role: "receipt", selection: { id: "belt" }, via: "scan", takeOver: false };
  emit(dialog, "equipment-change", change);
  emit(dialog, "equipment-change", { ...change });
  await vi.waitFor(() => expect(answered).toHaveBeenCalledTimes(2));
  expect(answered.mock.calls.find(([each]) => each === change)![1]).toEqual(equipment(belt));
});

it.each([false, true, "orderless"])(
  "F1 Print the receipt refreshes both statuses and shows its domain refusal, history=%s",
  async (historical) => {
    const refusal = { code: "invoice_delivery.active", status: 409 };
    const { el, api, id } = await sold("F1", {
      getTill: vi.fn().mockResolvedValue({
        ...till,
        deviceId: "dev-1",
        receiptLanguages: ["en-GB", "es-ES"],
        capabilities: ["take-orders", "take-cash", "print-receipt"],
      }),
      getInvoiceDeliveries: vi.fn().mockResolvedValue(delivered),
      reprint: vi.fn().mockRejectedValue(refusal),
      reprintTransaction: vi.fn().mockRejectedValue(refusal),
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
      listBills: vi.fn().mockResolvedValue(listPage([])),
      listTransactions: vi.fn().mockResolvedValue(listPage([])),
      getTransactionDeliveries: vi.fn().mockResolvedValue(delivered),
      getTransactionReceiptPrint: vi.fn().mockResolvedValue({ status: "not_queued" }),
      getTransactionReceipt: vi
        .fn()
        .mockResolvedValue({ ...invoiceOf("12.00"), invoiceType: "F1" }),
    });
    if (historical) {
      emit(ticket(el), "settlement-close");
      await flush(el);
      emit(shell(el), "find-bill");
      await flush(el);
      emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-transaction-open", {
        row: transactionRow({
          saleId: "sale-history",
          workingOrderId: historical === "orderless" ? null : "wo-history",
        }),
      });
      await flush(el);
    }
    const receiptStatus =
      historical === "orderless" ? api.getTransactionReceiptPrint : api.getReceiptPrintStatus;
    const deliveries =
      historical === "orderless" ? api.getTransactionDeliveries : api.getInvoiceDeliveries;
    const receiptReads = vi.mocked(receiptStatus).mock.calls.length;
    const deliveryReads = vi.mocked(deliveries).mock.calls.length;
    if (historical) await printAgain(el, { language: "es-ES" });
    else {
      await press(el, "reprint");
      const language = el.shadowRoot!.querySelector("till-reprint-language-dialog")!;
      expect(language).not.toBeNull();
      emit(language, "reprint-language-confirm", { language: "es-ES" });
      await flush(el);
    }
    if (historical)
      expect(api.reprintTransaction).toHaveBeenCalledWith("sale-history", "es-ES", "bar");
    else expect(api.reprint).toHaveBeenCalledWith(id, "es-ES");
    expect(receiptStatus).toHaveBeenCalledTimes(receiptReads + 1);
    expect(deliveries).toHaveBeenCalledTimes(deliveryReads + 1);
    expect((historical ? sheetRefusal(el) : part(el, "delivery-refused"))!.textContent).toContain(
      "This invoice is already waiting for delivery.",
    );
  },
);

it("Copy still asks for language, and Cancel leaves the print requests untouched", async () => {
  const { el, api } = await sold("F1", {
    getTill: vi.fn().mockResolvedValue({
      ...till,
      deviceId: "dev-1",
      receiptLanguages: ["en-GB", "es-ES"],
      capabilities: ["take-orders", "take-cash", "print-receipt"],
    }),
    getInvoiceDeliveries: vi.fn().mockResolvedValue(delivered),
  });
  await press(el, "reprint");
  const dialog = el.shadowRoot!.querySelector("till-reprint-language-dialog")!;
  expect(dialog).not.toBeNull();
  emit(dialog, "reprint-language-cancel");
  await flush(el);
  expect(el.shadowRoot!.querySelector("till-reprint-language-dialog")).toBeNull();
  expect(api.reprint).not.toHaveBeenCalled();
  expect(api.printReceipt).not.toHaveBeenCalled();
});

it("Equipment still saves an Invoice preference while the ticket is F2", async () => {
  const setDeviceEquipment = vi.fn().mockResolvedValue(equipment());
  const { el } = await sold("F2", { setDeviceEquipment });
  emit(shell(el), "open-equipment");
  await flush(el);
  const dialog = el.shadowRoot!.querySelector("till-equipment-dialog")!;
  emit(dialog, "equipment-change", { role: "invoice", selection: "default", via: "list" });
  await flush(el);
  expect(setDeviceEquipment.mock.calls.map(([change]) => change)).toEqual([
    { role: "invoice", selection: "default", via: "list" },
  ]);
});

it("Back from a refused Receipt choice lets staff use the saved Invoice printer", async () => {
  const office = equipmentItem("office", "Office", { kind: "a4" });
  const all = { roles: [...equipment().roles, roleOf("invoice", office, [office])] };
  const { el } = await sold("F1", {
    getDeviceEquipment: vi.fn().mockResolvedValue(all),
    setDeviceEquipment: vi.fn().mockRejectedValue({ status: 400, code: "printer.not_found" }),
    getInvoiceDeliveries: vi.fn().mockResolvedValue({
      ...delivered,
      originalCompleted: false,
      actions: {
        ...delivered.actions,
        print: {
          printers: [{ id: "office", name: "Office", kind: "a4" }],
          designation: "original",
        },
      },
    }),
  });
  ticket(el)
    .shadowRoot!.querySelector("wt-combobox")!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "" }, bubbles: true, composed: true }),
    );
  await flush(el);
  expect(part(el, "print-receipt").hasAttribute("disabled")).toBe(true);
  await userEvent.click(
    segmentedButton(ticket(el).shadowRoot!, "[data-settlement-choice]", "invoice")!,
  );
  await flush(el);
  expect(ticket(el).shadowRoot!.querySelector("wt-combobox")!.value).toBe("office");
  expect(part(el, "print-invoice").hasAttribute("disabled")).toBe(false);
});

it("Receipt opens without waiting for a changed Invoice printer's offer", async () => {
  const office = equipmentItem("office", "Office", { kind: "a4" });
  const getInvoiceDeliveries = vi.fn().mockResolvedValue({
    ...delivered,
    originalCompleted: false,
    actions: {
      ...delivered.actions,
      print: {
        printers: [{ id: "earlier", name: "Earlier office", kind: "a4" }],
        designation: "original",
      },
    },
  });
  const { el } = await sold("F1", {
    getInvoiceDeliveries,
    getDeviceEquipment: vi
      .fn()
      .mockResolvedValue({ roles: [...equipment().roles, roleOf("invoice", office, [office])] }),
  });
  expect(part(el, "print-receipt").hasAttribute("disabled")).toBe(false);
  expect(part(el, "print-receipt").textContent!.trim()).toBe("Print on Bar");
  // The window's own read, then the one its Full invoice start makes for the changed printer;
  // choosing Receipt adds none.
  expect(getInvoiceDeliveries).toHaveBeenCalledTimes(2);
});

/** A receipt found from Find a bill: orderless unless `workingOrderId` names its bill. */
async function orderless(
  overrides: Record<string, unknown> = {},
  workingOrderId: string | null = null,
) {
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      deviceId: "dev-1",
      capabilities: ["take-orders", "print-receipt"],
    }),
    findBillOptions: vi.fn().mockResolvedValue(billOptions),
    listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
    listBills: vi.fn().mockResolvedValue(listPage([])),
    listTransactions: vi.fn().mockResolvedValue(listPage([])),
    getTransactionReceipt: vi.fn().mockResolvedValue({ ...invoiceOf("12.00"), invoiceType: "F1" }),
    getTransactionReceiptPrint: vi.fn().mockResolvedValue({ status: "not_queued" }),
    getTransactionDeliveries: vi.fn().mockResolvedValue({ ...delivered, originalCompleted: false }),
    getDeviceEquipment: vi.fn().mockResolvedValue(equipment()),
    getReceiptPrintStatus: vi.fn(),
    getInvoiceDeliveries: vi.fn(),
    printReceipt: vi.fn(),
    printTransactionInvoice: vi.fn().mockResolvedValue({}),
    ...overrides,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "staff", displayName: "Staff", permissions: [] });
  await flush(el);
  emit(shell(el), "find-bill");
  await flush(el);
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-transaction-open", {
    row: transactionRow({ saleId: "sale-history", workingOrderId }),
  });
  await flush(el);
  return { el, api };
}

const patio = equipmentItem("patio", "Patio", { kind: "receipt" });
const noneAssigned = { roles: [roleOf("receipt", null, [bar, patio])] };

it("a bill's found receipt offers its original no other receipt printer when the device has none assigned", async () => {
  const { el, api } = await orderless(
    {
      getTransactionReceipt: vi
        .fn()
        .mockResolvedValue({ ...invoiceOf("12.00"), invoiceType: "F2", locale: "en-GB" }),
      getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
      getReceiptEmailDeliveries: vi.fn().mockResolvedValue(null),
      previewFullInvoice: vi.fn().mockReturnValue(new Promise(() => {})),
      getDeviceEquipment: vi.fn().mockResolvedValue(noneAssigned),
    },
    "wo-history",
  );
  await press(el, "reprint");
  const sheet = ticket(el).shadowRoot!;
  expect(sheet.querySelector("wt-combobox[name=printerId]")).toBeNull();
  expect(sheet.querySelector("[data-print-again]")!.hasAttribute("disabled")).toBe(true);
  expect(
    sheet.querySelector(".print-again-content [data-test=receipt-no-printer]")!.textContent!.trim(),
  ).toBe("No receipt printer is assigned to this device.");
  expect(api.printReceipt).not.toHaveBeenCalled();
});

it("an orderless R1's original, with no receipt printer assigned, prints on the printer chosen by the reprint route", async () => {
  const { el, api } = await orderless({
    getTransactionReceipt: vi.fn().mockResolvedValue({ ...invoiceOf("12.00"), invoiceType: "R1" }),
    getDeviceEquipment: vi.fn().mockResolvedValue(noneAssigned),
    reprintTransaction: vi.fn().mockResolvedValue(undefined),
  });
  await press(el, "reprint");
  const sheet = ticket(el).shadowRoot!;
  expect(sheet.querySelector(".print-again-content [data-test]")).toBeNull();
  await chooseOption(sheet.querySelector<WtCombobox>("wt-combobox[name=printerId]")!, "patio");
  await userEvent.click(sheet.querySelector<HTMLElement>("[data-print-again]")!);
  await flush(el);
  expect(api.reprintTransaction).toHaveBeenCalledExactlyOnceWith(
    "sale-history",
    undefined,
    "patio",
  );
  expect(api.printReceipt).not.toHaveBeenCalled();
});

it.each(["receipt", "a4"] as const)(
  "orderless Print again prints the full invoice on its own %s printer; no receipt before its original",
  async (kind) => {
    const chosen = equipmentItem("invoice", "Invoice desk", { kind });
    const all = { roles: [...equipment().roles, roleOf("invoice", chosen, [chosen])] };
    const state = {
      ...delivered,
      originalCompleted: false,
      actions: {
        ...delivered.actions,
        print: {
          printers: [{ id: chosen.id, name: chosen.name, kind }],
          designation: "original" as const,
        },
      },
    };
    const { el, api } = await orderless({
      getDeviceEquipment: vi.fn().mockResolvedValue(all),
      setDeviceEquipment: vi.fn(),
      getTransactionDeliveries: vi.fn().mockResolvedValue(state),
    });
    emit(ticket(el), "print-receipt");
    await flush(el);
    expect(api.printReceipt).not.toHaveBeenCalled();
    await press(el, "reprint");
    const printer = ticket(el).shadowRoot!.querySelector<WtCombobox>(
      "wt-combobox[name=printerId]",
    )!;
    expect(printer.options.map((option) => [option.label, option.trailing])).toEqual([
      ["Invoice desk", kind === "a4" ? "A4" : "receipt paper"],
    ]);
    await userEvent.click(ticket(el).shadowRoot!.querySelector<HTMLElement>("[data-print-again]")!);
    await flush(el);
    expect(api.printTransactionInvoice).toHaveBeenCalledExactlyOnceWith(
      "sale-history",
      "invoice",
      expect.any(String),
    );
    expect(api.setDeviceEquipment).not.toHaveBeenCalled();
    expect(api.getReceiptPrintStatus).not.toHaveBeenCalled();
    expect(api.getInvoiceDeliveries).not.toHaveBeenCalled();
  },
);

it.each(["en-GB", "es-ES"])(
  "orderless recovery names its retained retry and fallback printer in %s",
  async (locale) => {
    const getTransactionDeliveries = vi.fn().mockResolvedValue({
      ...delivered,
      originalCompleted: false,
      current: { ...a4Waiting.current!, id: "receipt-job", medium: "receipt", status: "failed" },
    });
    const { el, api } = await orderless({
      getTransactionReceiptPrint: vi.fn().mockResolvedValue({
        status: "failed",
        jobId: "job",
        canRetry: true,
        printerId: "old",
        printerName: "Retained belt",
      }),
      getTransactionDeliveries,
      retryTransactionReceipt: vi.fn().mockResolvedValue({ jobId: "retry" }),
      transactionReceiptInstead: vi.fn().mockResolvedValue({}),
    });
    setLocale(locale);
    await flush(el);
    expect(part(el, "retry-receipt").textContent).toContain("Retained belt");
    const top = ticket(el).shadowRoot!.querySelector("wt-top-bar")!;
    const message = el.shadowRoot!.querySelector(".page-notice .form-message")!;
    expect(getComputedStyle(message.querySelector("span")!).textWrap).toBe("wrap");
    expect(message.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      top.getBoundingClientRect().bottom,
    );
    const bar = ticket(el).shadowRoot!.querySelector("wt-foot-button-bar")!;
    expect(message.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      bar.getBoundingClientRect().top,
    );
    await document.fonts.ready;
    const action = bar.querySelector(":scope > :not(slot)")!;
    expect(message.getBoundingClientRect().left).toBeCloseTo(
      action.getBoundingClientRect().left,
      0,
    );
    const reads = vi.mocked(api.getTransactionReceiptPrint).mock.calls.length;
    await press(el, "retry-receipt");
    expect(api.retryTransactionReceipt).toHaveBeenCalledWith("sale-history");
    expect(api.getTransactionReceiptPrint).toHaveBeenCalledTimes(reads + 1);
    getTransactionDeliveries.mockResolvedValue(a4Waiting);
    expect(part(el, "refresh-receipt")).not.toBeNull();
    emit(ticket(el), "refresh-receipt");
    await flush(el);
    expect(part(el, "receipt-instead").textContent).toContain("Retained belt");
    await press(el, "receipt-instead");
    expect(api.transactionReceiptInstead).toHaveBeenCalledWith(
      "sale-history",
      "a4-job",
      expect.any(String),
    );
    expect(api.getTransactionReceiptPrint).toHaveBeenCalledTimes(reads + 3);
    expect(api.getTransactionDeliveries).toHaveBeenCalledTimes(reads + 3);
  },
);

it("orderless handover targets the sale and ignores its answer after Back and reopening", async () => {
  let confirm!: (value: unknown) => void;
  const done = { status: "done", jobId: "original", canRetry: false };
  const { el, api } = await orderless({
    getTransactionReceiptPrint: vi.fn().mockResolvedValue(done),
    getTransactionDeliveries: vi.fn().mockResolvedValue(delivered),
    confirmTransactionReceiptHandover: vi.fn(
      () =>
        new Promise((resolve) => {
          confirm = resolve;
        }),
    ),
  });
  await press(el, "confirm-handover");
  expect(api.confirmTransactionReceiptHandover).toHaveBeenCalledWith("sale-history");
  emit(ticket(el), "back-to-find-bill");
  await expect.poll(() => ticket(el)).toBeNull();
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-transaction-open", {
    row: transactionRow({ saleId: "sale-new", workingOrderId: null }),
  });
  await flush(el);
  confirm({ ...done, handover: { personId: "old", confirmedAt: "2026-11-12T12:00:00Z" } });
  await flush(el);
  expect(part(el, "confirm-handover")).not.toBeNull();
  expect(api.printReceipt).not.toHaveBeenCalled();
  expect(api.printTransactionInvoice).not.toHaveBeenCalled();
});

it("an orderless F2 retains the immediate Print the receipt and never reads Invoice delivery status", async () => {
  const { el, api } = await orderless({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      deviceId: "dev-1",
      receiptLanguages: ["en-GB"],
      capabilities: ["take-orders", "print-receipt"],
    }),
    getTransactionReceipt: vi
      .fn()
      .mockResolvedValue({ ...invoiceOf("12.00"), invoiceType: "F2", locale: "en-GB" }),
    reprintTransaction: vi.fn().mockResolvedValue(undefined),
    previewFullInvoice: vi.fn().mockReturnValue(new Promise(() => {})),
  });
  expect(part(el, "document-print-toggle")).toBeNull();
  await printAgain(el);
  expect(api.reprintTransaction).toHaveBeenCalledWith("sale-history", undefined, "bar");
  expect(api.getTransactionDeliveries).not.toHaveBeenCalled();
  expect(api.getTransactionReceiptPrint).not.toHaveBeenCalled();
});

it("an orderless F2's Print again names this device's receipt printer", async () => {
  const { el } = await orderless({
    getTransactionReceipt: vi
      .fn()
      .mockResolvedValue({ ...invoiceOf("12.00"), invoiceType: "F2", locale: "en-GB" }),
    previewFullInvoice: vi.fn().mockReturnValue(new Promise(() => {})),
  });
  const row = part(el, "reprint") as HTMLElement & { updateComplete: Promise<unknown> };
  expect(row.tagName).toBe("WT-CHOICE-TILE");
  await row.updateComplete;
  expect(row.shadowRoot!.querySelector('[part="hint"]')?.textContent).toBe("Bar");
});

it.each(["F1", "R1"])(
  "an orderless %s names the saved Receipt destination when no receipt original exists",
  async (invoiceType) => {
    const { el } = await orderless({
      getTransactionReceipt: vi.fn().mockResolvedValue({ ...invoiceOf("12.00"), invoiceType }),
      getTransactionDeliveries: vi.fn().mockResolvedValue(a4Waiting),
    });
    expect(part(el, "receipt-instead").textContent).toContain("Bar");
  },
);

const r1 = { ...invoiceOf("12.00"), invoiceType: "R1" };
const emailOffer = { ...delivered.actions, email: { designation: "original" as const } };
const failedEmail = {
  ...a4Waiting.current!,
  id: "mail-1",
  medium: "email" as const,
  status: "failed" as const,
};
const correctiveOrderless = (overrides: Record<string, unknown> = {}) =>
  orderless({ getTransactionReceipt: vi.fn().mockResolvedValue(r1), ...overrides });
const emailForm = (el: TillApp) => ticket(el).shadowRoot!.querySelector("wt-invoice-email-dialog");

it("an orderless R1 from Find a bill reads both of its transaction statuses and shows its delivery block", async () => {
  const { el, api } = await correctiveOrderless();
  expect(api.getTransactionDeliveries).toHaveBeenCalledWith("sale-history");
  expect(api.getTransactionReceiptPrint).toHaveBeenCalledWith("sale-history");
  expect(part(el, "original-delivery")).not.toBeNull();
  expect(api.getInvoiceDeliveries).not.toHaveBeenCalled();
  expect(api.getReceiptPrintStatus).not.toHaveBeenCalled();
});

it("an orderless R1's Send by email sends the address to the sale under a new key and reads both statuses again", async () => {
  const { el, api } = await correctiveOrderless({
    getTransactionDeliveries: vi
      .fn()
      .mockResolvedValue({ ...delivered, originalCompleted: false, actions: emailOffer }),
    emailTransactionInvoice: vi.fn().mockResolvedValue({}),
  });
  const reads = vi.mocked(api.getTransactionDeliveries).mock.calls.length;
  const prints = vi.mocked(api.getTransactionReceiptPrint).mock.calls.length;
  await press(el, "email-invoice");
  expect(emailForm(el)).not.toBeNull();
  emit(emailForm(el)!, "invoice-email-send", { recipient: "ana@example.com" });
  await flush(el);
  expect(api.emailTransactionInvoice).toHaveBeenCalledExactlyOnceWith(
    "sale-history",
    "ana@example.com",
    expect.stringMatching(/^[0-9a-f-]{36}$/),
  );
  expect(emailForm(el)).toBeNull();
  expect(api.getTransactionDeliveries).toHaveBeenCalledTimes(reads + 1);
  expect(api.getTransactionReceiptPrint).toHaveBeenCalledTimes(prints + 1);
});

it("an orderless R1's Send the email again retries the failed attempt on the sale", async () => {
  const { el, api } = await correctiveOrderless({
    getTransactionDeliveries: vi.fn().mockResolvedValue({
      ...delivered,
      originalCompleted: false,
      current: failedEmail,
      actions: { ...emailOffer, retryOriginal: { medium: "email" } },
    }),
    retryTransactionEmail: vi.fn().mockResolvedValue({}),
  });
  const reads = vi.mocked(api.getTransactionDeliveries).mock.calls.length;
  await press(el, "email-again");
  expect(api.retryTransactionEmail).toHaveBeenCalledExactlyOnceWith(
    "sale-history",
    "mail-1",
    expect.any(String),
  );
  expect(api.getTransactionDeliveries).toHaveBeenCalledTimes(reads + 1);
});

it("an orderless R1's refused email shows the refusal in the delivery block", async () => {
  const { el } = await correctiveOrderless({
    getTransactionDeliveries: vi.fn().mockResolvedValue({
      ...delivered,
      originalCompleted: false,
      current: failedEmail,
      actions: { ...emailOffer, retryOriginal: { medium: "email" } },
    }),
    retryTransactionEmail: vi
      .fn()
      .mockRejectedValue({ code: "invoice_delivery.email_unavailable" }),
  });
  expect(part(el, "delivery-refused")).toBeNull();
  await press(el, "email-again");
  expect(part(el, "delivery-refused").textContent!.trim()).toBe(
    "This invoice can't be emailed from this box.",
  );
});

it("an orderless R1 reads its delivery status again when another till emails or prints it", async () => {
  const stream = liveReadFixture();
  const undelivered = {
    ...delivered,
    originalCompleted: false,
    current: failedEmail,
    actions: { ...emailOffer, retryOriginal: { medium: "email" } },
  };
  const { el, api } = await correctiveOrderless({
    readLiveEvents: stream.read,
    getTransactionDeliveries: vi.fn().mockResolvedValue(undelivered),
  });
  stream.event("ready");
  await flush(el);
  expect(part(el, "email-again")).not.toBeNull();
  const reads = vi.mocked(api.getTransactionDeliveries).mock.calls.length;
  vi.mocked(api.getTransactionDeliveries).mockResolvedValue(delivered);
  stream.event("change", '[{"type":"invoice_deliveries"}]');
  await flush(el);
  expect(api.getTransactionDeliveries).toHaveBeenCalledTimes(reads + 1);
  expect(part(el, "email-again")).toBeNull();
});

it("an orderless R1's Retry original retries the sale's receipt print", async () => {
  const { el, api } = await correctiveOrderless({
    getTransactionReceiptPrint: vi.fn().mockResolvedValue({
      status: "failed",
      jobId: "job",
      canRetry: true,
      printerId: "bar",
      printerName: "Bar",
    }),
    retryTransactionReceipt: vi.fn().mockResolvedValue({ jobId: "retry" }),
  });
  await press(el, "retry-receipt");
  expect(api.retryTransactionReceipt).toHaveBeenCalledExactlyOnceWith("sale-history");
  expect(api.printReceipt).not.toHaveBeenCalled();
});

it.each([
  ["only an A4 printer", true, "a4"],
  ["a receipt printer", false, "receipt"],
] as const)(
  "once a full invoice's receipt print gave up and Print again lists %s, Retry original is drawn: %s",
  async (_, retry, kind) => {
    const offer = { printers: [{ id: "office", name: "Office", kind }], designation: "original" };
    const { el } = await orderless({
      getTransactionReceiptPrint: vi
        .fn()
        .mockResolvedValue({ status: "failed", jobId: "job", canRetry: true, printerName: "Bar" }),
      getTransactionDeliveries: vi.fn().mockResolvedValue({
        ...delivered,
        originalCompleted: false,
        actions: { ...delivered.actions, print: offer },
      }),
    });
    expect(part(el, "retry-receipt") !== null).toBe(retry);
  },
);

const office = equipmentItem("office", "Office", { kind: "receipt" });
const officeAssigned = { roles: [...equipment().roles, roleOf("invoice", office, [office])] };
const gaveUpWithOffer = (printer: { id: string; name: string }) => ({
  getTransactionReceiptPrint: vi
    .fn()
    .mockResolvedValue({ status: "failed", jobId: "job", canRetry: true, printerName: "Bar" }),
  getTransactionDeliveries: vi.fn().mockResolvedValue({
    ...delivered,
    originalCompleted: false,
    actions: {
      ...delivered.actions,
      print: { printers: [{ ...printer, kind: "receipt" }], designation: "original" },
    },
  }),
  reprintTransaction: vi.fn(),
  retryTransactionReceipt: vi.fn(),
});

it("opening Print again draws Retry original once the device's invoice printer has been taken away", async () => {
  const { el, api } = await orderless({
    ...gaveUpWithOffer({ id: "office", name: "Office" }),
    getDeviceEquipment: vi.fn().mockResolvedValue(officeAssigned),
  });
  expect(part(el, "retry-receipt")).toBeNull();
  vi.mocked(api.getDeviceEquipment).mockResolvedValue(equipment());
  vi.mocked(api.getTransactionDeliveries).mockResolvedValue({
    ...delivered,
    originalCompleted: false,
  });
  await press(el, "reprint");
  expect(part(el, "retry-receipt")).not.toBeNull();
  expect(api.printTransactionInvoice).not.toHaveBeenCalled();
  expect(api.reprintTransaction).not.toHaveBeenCalled();
  expect(api.retryTransactionReceipt).not.toHaveBeenCalled();
});

it.each([
  [
    "keeps Retry original hidden when the failed print was on the printer taken away",
    equipment(),
    { printerWithdrawn: true },
    false,
  ],
  [
    "draws Retry original once the device's invoice printer is switched off",
    {
      roles: [
        ...equipment().roles,
        roleOf("invoice", { ...office, available: false }, [{ ...office, available: false }]),
      ],
    },
    {},
    true,
  ],
] as const)("opening Print again %s", async (_, reread, print, retry) => {
  const { el, api } = await orderless({
    ...gaveUpWithOffer({ id: "office", name: "Office" }),
    getDeviceEquipment: vi.fn().mockResolvedValue(officeAssigned),
  });
  expect(part(el, "retry-receipt")).toBeNull();
  vi.mocked(api.getDeviceEquipment).mockResolvedValue(reread as DeviceEquipment);
  vi.mocked(api.getTransactionReceiptPrint).mockResolvedValue({
    status: "failed",
    jobId: "job",
    canRetry: true,
    printerName: "Bar",
    ...print,
  });
  vi.mocked(api.getTransactionDeliveries).mockResolvedValue({
    ...delivered,
    originalCompleted: false,
  });
  const reads = vi.mocked(api.getTransactionDeliveries).mock.calls.length;
  await press(el, "reprint");
  expect(api.getTransactionDeliveries).toHaveBeenCalledTimes(reads + 1);
  expect(part(el, "retry-receipt") !== null).toBe(retry);
});

it.each([
  ["does not read the deliveries again while the invoice printer is the same", office, 0],
  ["reads the deliveries once when the receipt printer is offered instead", bar, 1],
] as const)("opening Print again %s, and prints on it", async (_, printer, extra) => {
  const { el, api } = await orderless({
    ...gaveUpWithOffer({ id: printer.id, name: printer.name }),
    getDeviceEquipment: vi.fn().mockResolvedValue(extra === 0 ? officeAssigned : equipment()),
  });
  const reads = vi.mocked(api.getTransactionDeliveries).mock.calls.length;
  const equipmentReads = vi.mocked(api.getDeviceEquipment).mock.calls.length;
  await press(el, "reprint");
  await flush(el);
  expect(api.getDeviceEquipment).toHaveBeenCalledTimes(equipmentReads + 1);
  expect(api.getTransactionDeliveries).toHaveBeenCalledTimes(reads + extra);
  expect(part(el, "retry-receipt")).toBeNull();
  await userEvent.click(ticket(el).shadowRoot!.querySelector<HTMLElement>("[data-print-again]")!);
  await flush(el);
  expect(api.printTransactionInvoice).toHaveBeenCalledExactlyOnceWith(
    "sale-history",
    printer.id,
    expect.any(String),
  );
});

it("a bill's full invoice keeps Retry original on a till that could not read which device it is, where Print again is not drawn", async () => {
  const { el } = await orderless(
    {
      getDeviceIdentity: vi.fn().mockRejectedValue(new Error("offline")),
      getReceiptPrintStatus: vi
        .fn()
        .mockResolvedValue({ status: "failed", jobId: "job", canRetry: true, printerName: "Bar" }),
      getInvoiceDeliveries: vi.fn().mockResolvedValue({ ...delivered, originalCompleted: false }),
    },
    "wo-history",
  );
  expect(part(el, "reprint")).toBeNull();
  expect(part(el, "retry-receipt")).not.toBeNull();
});

it("a delivered orderless R1's Reprint prints a copy of the sale and reads both statuses again", async () => {
  const { el, api } = await correctiveOrderless({
    getTransactionReceiptPrint: vi
      .fn()
      .mockResolvedValue({ status: "done", jobId: "original", canRetry: false }),
    getTransactionDeliveries: vi.fn().mockResolvedValue(delivered),
    reprintTransaction: vi.fn().mockResolvedValue(undefined),
  });
  const reads = vi.mocked(api.getTransactionDeliveries).mock.calls.length;
  const prints = vi.mocked(api.getTransactionReceiptPrint).mock.calls.length;
  await printAgain(el);
  expect(api.reprintTransaction).toHaveBeenCalledExactlyOnceWith("sale-history", undefined, "bar");
  expect(api.getTransactionDeliveries).toHaveBeenCalledTimes(reads + 1);
  expect(api.getTransactionReceiptPrint).toHaveBeenCalledTimes(prints + 1);
});

it("a delivered orderless R1's handover is confirmed on the sale", async () => {
  const { el, api } = await correctiveOrderless({
    getTransactionReceiptPrint: vi
      .fn()
      .mockResolvedValue({ status: "done", jobId: "original", canRetry: false }),
    getTransactionDeliveries: vi.fn().mockResolvedValue(delivered),
    confirmTransactionReceiptHandover: vi.fn().mockResolvedValue({
      status: "done",
      jobId: "original",
      canRetry: false,
      handover: { personId: "staff", confirmedAt: "2026-11-12T12:00:00Z" },
    }),
  });
  await press(el, "confirm-handover");
  expect(api.confirmTransactionReceiptHandover).toHaveBeenCalledExactlyOnceWith("sale-history");
});

it.each(["R1", "R4"])(
  "an orderless %s whose original never went out, with no invoice printer or email, prints it on the receipt printer by the reprint route in its own language",
  async (invoiceType) => {
    const { el, api } = await correctiveOrderless({
      getTransactionReceipt: vi.fn().mockResolvedValue({ ...r1, invoiceType }),
      getTill: vi.fn().mockResolvedValue({
        ...till,
        deviceId: "dev-1",
        receiptLanguages: ["en-GB", "es-ES"],
        capabilities: ["take-orders", "print-receipt"],
      }),
      getTransactionDeliveries: vi.fn().mockResolvedValue({
        ...delivered,
        originalCompleted: false,
        current: { ...failedEmail, id: "receipt-1", medium: "receipt" },
      }),
      reprintTransaction: vi.fn().mockResolvedValue(undefined),
    });
    await press(el, "reprint");
    const root = ticket(el).shadowRoot!;
    expect(root.querySelector("[data-print-again]")!.textContent!.trim()).toBe("Print on Bar");
    expect(root.querySelector("wt-combobox[name=language]")).toBeNull();
    const reads = vi.mocked(api.getTransactionDeliveries).mock.calls.length;
    await userEvent.click(root.querySelector<HTMLElement>("[data-print-again]")!);
    await flush(el);
    expect(api.reprintTransaction).toHaveBeenCalledExactlyOnceWith(
      "sale-history",
      undefined,
      "bar",
    );
    expect(api.printReceipt).not.toHaveBeenCalled();
    expect(api.getTransactionDeliveries).toHaveBeenCalledTimes(reads + 1);
  },
);

it("an orderless R1 whose receipt printer is gone by the time its original is printed says no receipt printer can print the invoice", async () => {
  const { el, api } = await correctiveOrderless({
    getTransactionDeliveries: vi.fn().mockResolvedValue({
      ...delivered,
      originalCompleted: false,
      current: { ...failedEmail, id: "receipt-1", medium: "receipt" },
    }),
    reprintTransaction: vi.fn().mockRejectedValue({ code: "receipt.no_printer", status: 409 }),
  });
  await printAgain(el);
  expect(api.reprintTransaction).toHaveBeenCalledExactlyOnceWith("sale-history", undefined, "bar");
  expect(sheetRefusal(el)!.textContent!.trim()).toBe(
    codeMessage("invoice_delivery.receipt_unavailable"),
  );
});

function fastDeliveryRereads() {
  const setInterval = globalThis.setInterval;
  const timers = vi
    .spyOn(globalThis, "setInterval")
    .mockImplementation((run, delay, ...args) =>
      setInterval(run, delay === 5_000 ? 100 : delay, ...args),
    );
  onTestFinished(() => void timers.mockRestore());
}

it.each(["getTransactionDeliveries", "getTransactionReceiptPrint"] as const)(
  "an orderless R1 whose %s read fails reads again by itself, and keeps reading while undelivered without live updates",
  async (failing) => {
    fastDeliveryRereads();
    const undelivered = {
      ...delivered,
      originalCompleted: false,
      current: failedEmail,
      actions: { ...emailOffer, retryOriginal: { medium: "email" } },
    };
    const reads = {
      getTransactionDeliveries: vi.fn().mockResolvedValue(undelivered),
      getTransactionReceiptPrint: vi.fn().mockResolvedValue({ status: "not_queued" }),
    };
    reads[failing].mockRejectedValueOnce(new Error("read failed"));
    const { el } = await correctiveOrderless(reads);
    await vi.waitFor(() => expect(part(el, "email-again")).not.toBeNull());
    await vi.waitFor(() => expect(part(el, "delivery-read-failed")).toBeNull());
    const count = reads.getTransactionDeliveries.mock.calls.length;
    await vi.waitFor(() =>
      expect(reads.getTransactionDeliveries.mock.calls.length).toBeGreaterThan(count),
    );
  },
);

it("a delivered orderless R1 whose receipt-print read fails after its delivery read reads the print status again by itself", async () => {
  fastDeliveryRereads();
  const getTransactionReceiptPrint = vi
    .fn()
    .mockImplementationOnce(
      () => new Promise((_, reject) => setTimeout(() => reject(new Error("read failed")), 20)),
    )
    .mockResolvedValue({ status: "done", jobId: "original", canRetry: false });
  await correctiveOrderless({
    getTransactionDeliveries: vi.fn().mockResolvedValue(delivered),
    getTransactionReceiptPrint,
  });
  await vi.waitFor(() => expect(getTransactionReceiptPrint).toHaveBeenCalledTimes(2));
});

it.each(["F1", "R1"])(
  "an orderless %s whose receipt printer is gone before Retry original says no receipt printer can print the invoice",
  async (invoiceType) => {
    const { el, api } = await orderless({
      getTransactionReceipt: vi.fn().mockResolvedValue({ ...invoiceOf("12.00"), invoiceType }),
      getTransactionReceiptPrint: vi.fn().mockResolvedValue({
        status: "failed",
        jobId: "job",
        canRetry: true,
        printerId: "bar",
        printerName: "Bar",
      }),
      retryTransactionReceipt: vi
        .fn()
        .mockRejectedValue({ code: "receipt.no_printer", status: 409 }),
    });
    await press(el, "retry-receipt");
    expect(api.retryTransactionReceipt).toHaveBeenCalledExactlyOnceWith("sale-history");
    const banner = el.shadowRoot!.querySelector('[role="alert"]');
    expect(banner?.textContent).toContain(codeMessage("invoice_delivery.receipt_unavailable"));
  },
);

it("an orderless R5 from Find a bill reads no delivery status and keeps its plain Reprint", async () => {
  const { el, api } = await orderless({
    getTransactionReceipt: vi
      .fn()
      .mockResolvedValue({ ...invoiceOf("12.00"), invoiceType: "R5", locale: "en-GB" }),
    previewFullInvoice: vi.fn().mockReturnValue(new Promise(() => {})),
    reprintTransaction: vi.fn().mockResolvedValue(undefined),
  });
  expect(part(el, "original-delivery")).toBeNull();
  expect(part(el, "email-invoice")).toBeNull();
  await printAgain(el);
  expect(api.reprintTransaction).toHaveBeenCalledExactlyOnceWith("sale-history", undefined, "bar");
  expect(api.getTransactionDeliveries).not.toHaveBeenCalled();
  expect(api.getTransactionReceiptPrint).not.toHaveBeenCalled();
});

it("an orderless R5's Reprint refused on an unavailable receipt printer says so", async () => {
  const { el } = await orderless({
    getTransactionReceipt: vi
      .fn()
      .mockResolvedValue({ ...invoiceOf("12.00"), invoiceType: "R5", locale: "en-GB" }),
    previewFullInvoice: vi.fn().mockReturnValue(new Promise(() => {})),
    reprintTransaction: vi
      .fn()
      .mockRejectedValue({ code: "receipt.printer_unavailable", status: 409 }),
  });
  await printAgain(el);
  expect(sheetRefusal(el)!.textContent).toContain(codeMessage("receipt.printer_unavailable"));
});

it("an orderless F1 offers no email, and an email press opens no address form", async () => {
  const { el, api } = await orderless({ emailTransactionInvoice: vi.fn() });
  expect(part(el, "original-delivery")).not.toBeNull();
  expect(part(el, "email-invoice")).toBeNull();
  emit(ticket(el), "email-invoice");
  await flush(el);
  expect(emailForm(el)).toBeNull();
  expect(api.emailTransactionInvoice).not.toHaveBeenCalled();
});
