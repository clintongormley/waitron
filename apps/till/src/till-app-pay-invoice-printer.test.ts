import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WtCombobox } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { userEvent } from "vitest/browser";
import { backFromCash, cashScreen } from "../test/cash-pay.js";
import { cleanupWidgets, mountWidget, segmentedButton } from "./widgets/test-helpers.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { setLocale, t } from "./i18n/t.js";
import type { TillApi } from "./api/client.js";
import type { DeviceEquipment, EquipmentChange } from "./api/device-session-api.js";
import type { InvoiceDeliveryChoice, InvoiceDeliveryOptions } from "./api/invoice-delivery-api.js";
import { invoicePrinterOptions } from "./state/invoice-printer-options.js";
import { TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import {
  billOf,
  deviceSheet,
  dialog,
  emit,
  flush,
  openDeviceSheet,
  openDialog,
  openTable,
  resetBillPayDrafts,
  stubApi,
  text,
  orderTakingTill,
  till,
} from "../test/bill-pay-app.js";
import { equipmentItem, roleOf } from "../test/pay-equipment-fixtures.js";
import { payInvoiceLine } from "../test/invoice-choice-requests-app.js";
import { FakeNdefReader, installNfc, PRINTER_ID } from "../test/equipment-nfc.js";

const OFFICE = equipmentItem("pp-office", "Office", { kind: "a4" });
const BACK = equipmentItem("pp-back", "Back office", { kind: "a4" });
const BAR = equipmentItem("p1", "Bar", { kind: "receipt" });
const TERRACE = equipmentItem("p2", "Terrace", { kind: "receipt" });
const EQUIPMENT: DeviceEquipment = {
  deviceId: "till-dev",
  roles: [
    roleOf("receipt", BAR, [BAR, TERRACE]),
    roleOf("invoice", OFFICE, [OFFICE, BACK, TERRACE]),
  ],
};
const OPTIONS: InvoiceDeliveryOptions = {
  deviceId: "till-dev",
  printers: [
    { id: "pp-office", name: "Office", kind: "a4", own: "invoice" },
    { id: "pp-back", name: "Back office", kind: "a4", own: null },
    { id: "p1", name: "Bar", kind: "receipt", own: "receipt" },
    { id: "p2", name: "Terrace", kind: "receipt", own: null },
  ],
  emailAvailable: true,
  emailNeedsReceiptContact: false,
};
const RECIPIENT = {
  taxId: "12345678Z",
  legalName: "Example Guest",
  address: "1 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};
const savedOn = (invoiceDelivery: InvoiceDeliveryChoice) =>
  billOf({ revision: 7, invoiceType: "F1", recipient: RECIPIENT, invoiceDelivery } as Parameters<
    typeof billOf
  >[0]);
const ON_OFFICE = savedOn({ medium: "a4", pagePrinterId: "pp-office", deviceId: "till-dev" });

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  cleanupWidgets();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

async function openPay(overrides: Record<string, unknown> = {}) {
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({ ...orderTakingTill, fullInvoices: true }),
    getDeviceEquipment: vi.fn().mockResolvedValue(EQUIPMENT),
    setDeviceEquipment: vi.fn().mockResolvedValue(EQUIPMENT),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue(OPTIONS),
    getPartyBills: vi.fn().mockResolvedValue([ON_OFFICE]),
    setOrderInvoiceChoice: vi.fn().mockResolvedValue({ revision: 8 }),
    ...overrides,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openDialog(el, "rest");
  await openDeviceSheet(el);
  await flush(el);
  return { el, api };
}

const row = (el: TillApp, name: string) =>
  deviceSheet(el)!.shadowRoot!.querySelector<WtCombobox>(`wt-combobox[name="${name}"]`);
const equipmentSent = (api: TillApi) =>
  vi.mocked(api.setDeviceEquipment).mock.calls.map(([change]) => change as EquipmentChange);

/** Pay's device sheet open over a printed full invoice, with a portable printer whose NFC
 * sticker can be tapped listed both as a receipt printer and on the Invoice printer row. */
async function openPayWithPortable(overrides: Record<string, unknown> = {}) {
  installNfc();
  const PORTABLE = equipmentItem(PRINTER_ID, "Portable printer", { kind: "receipt" });
  const opened = await openPay({
    ...overrides,
    getDeviceEquipment: vi.fn().mockResolvedValue({
      ...EQUIPMENT,
      roles: [roleOf("receipt", BAR, [BAR, PORTABLE]), EQUIPMENT.roles[1]!],
    }),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
      ...OPTIONS,
      printers: [
        ...OPTIONS.printers,
        { id: PRINTER_ID, name: "Portable printer", kind: "receipt", own: null },
      ],
    }),
  });
  await vi.waitFor(() => expect(row(opened.el, "invoicePrinterId")?.options.length).toBe(5));
  return opened;
}

function scan(el: TillApp, id: string): void {
  deviceSheet(el)!
    .shadowRoot!.querySelector("till-equipment-scanner")!
    .dispatchEvent(
      new CustomEvent("equipment-scanned", {
        detail: { kind: "printer", id },
        bubbles: true,
        composed: true,
      }),
    );
}

async function pressDone(el: TillApp): Promise<void> {
  deviceSheet(el)!.shadowRoot!.querySelector<HTMLElement>("[data-device-sheet-done]")!.click();
  await flush(el);
}

const deliveriesSent = (api: TillApi) =>
  vi.mocked(api.setOrderInvoiceChoice).mock.calls.map(([, body]) => body.delivery);

async function tapPortable(el: TillApp): Promise<void> {
  await vi.waitFor(() => expect(FakeNdefReader.instances.at(-1)?.signal).toBeDefined());
  FakeNdefReader.instances.at(-1)!.read(`waitron-equipment:printer:${PRINTER_ID}`);
  await flush(el, 6);
}

describe("till-app: Pay's Invoice printer row", () => {
  it("keeps the receipt printer but omits the invoice printer on a payments-only till", async () => {
    const { el } = await openPay({
      getTill: vi.fn().mockResolvedValue({ ...till, fullInvoices: true }),
    });
    expect(row(el, "invoicePrinterId")).toBeNull();
    expect(row(el, "receiptPrinterId")).not.toBeNull();
  });

  it("shows the full invoice screen's Printer rows, closed on the printer Pay's line names", async () => {
    const { el, api } = await openPay();
    expect(row(el, "receiptPrinterId")).toBeNull();
    await vi.waitFor(() =>
      expect(row(el, "invoicePrinterId")?.options).toEqual(invoicePrinterOptions(OPTIONS)),
    );
    const field = row(el, "invoicePrinterId")!;
    expect(field.value).toBe("a4");
    field.shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
    await field.updateComplete;
    expect(
      [...field.shadowRoot!.querySelectorAll(".option-description")].map((row) =>
        row.textContent?.trim(),
      ),
    ).toEqual(["This device's invoice printer", "This device's receipt printer"]);
    expect(vi.mocked(api.getInvoiceDeliveryOptions).mock.calls.at(-1)?.[0]).toBe("wo-4");
  });

  it.each([
    ["an emailed full invoice", savedOn({ medium: "email", recipient: "guest@example.com" })],
    ["a receipt", billOf({ revision: 7 })],
  ])("keeps Receipt printer for %s", async (_, bill) => {
    const { el } = await openPay({ getPartyBills: vi.fn().mockResolvedValue([bill]) });
    expect(row(el, "receiptPrinterId")).not.toBeNull();
    expect(row(el, "invoicePrinterId")).toBeNull();
  });

  it("moves the bill to A4 without saving a printer on a profile without receipt printing", async () => {
    const { el, api } = await openPay({
      getTill: vi.fn().mockResolvedValue({
        ...orderTakingTill,
        fullInvoices: true,
        capabilities: ["take-orders", "take-cash"],
      }),
    });
    await vi.waitFor(() => expect(row(el, "invoicePrinterId")?.options.length).toBe(4));
    vi.mocked(api.getPartyBills).mockResolvedValue([
      savedOn({ medium: "a4", pagePrinterId: "pp-back", deviceId: "till-dev" }),
    ]);
    await chooseOption(row(el, "invoicePrinterId")!, "pp-back");
    await flush(el, 6);
    expect(
      vi.mocked(api.setOrderInvoiceChoice).mock.calls.map(([, body]) => body.delivery),
    ).toEqual([{ medium: "a4", pagePrinterId: "pp-back" }]);
    expect(equipmentSent(api)).toEqual([]);
  });

  it("moves this invoice, then this device's invoice printer, and the printer list names the new printer", async () => {
    const saved = deferred<{ revision: number }>();
    const { el, api } = await openPay({
      setOrderInvoiceChoice: vi.fn().mockReturnValue(saved.promise),
    });
    await vi.waitFor(() => expect(row(el, "invoicePrinterId")?.options.length).toBe(4));
    vi.mocked(api.getPartyBills).mockResolvedValue([
      savedOn({ medium: "a4", pagePrinterId: "pp-back", deviceId: "till-dev" }),
    ]);
    await chooseOption(row(el, "invoicePrinterId")!, "pp-back");
    await flush(el, 6);
    expect(api.setOrderInvoiceChoice).toHaveBeenCalledTimes(1);
    expect(equipmentSent(api), "the device waits for the bill's answer").toEqual([]);
    saved.resolve({ revision: 8 });
    await flush(el, 6);

    expect(
      vi.mocked(api.setOrderInvoiceChoice).mock.calls.map(([, body]) => body.delivery),
    ).toEqual([{ medium: "a4", pagePrinterId: "pp-back" }]);
    expect(equipmentSent(api)).toEqual([
      { role: "invoice", selection: { id: "pp-back" }, via: "list", takeOver: false },
    ]);
    await vi.waitFor(() => expect(row(el, "invoicePrinterId")!.value).toBe("pp-back"));
    expect(
      row(el, "invoicePrinterId")!.options.find((option) => option.value === "pp-back")?.label,
    ).toBe("Back office");
    expect(payInvoiceLine(el)!.shadowRoot!.querySelector("[data-pay-invoice-delivery]")).toBeNull();
    expect(row(el, "invoicePrinterId")!.error).toBe("");
  });

  it("shows a printer the box no longer offers under the row, reads the rows again, and leaves the device alone", async () => {
    const { el, api } = await openPay({
      setOrderInvoiceChoice: vi
        .fn()
        .mockRejectedValue({ code: "invoice_delivery.printer_invalid", status: 422 }),
    });
    await vi.waitFor(() => expect(row(el, "invoicePrinterId")?.options.length).toBe(4));
    const reads = vi.mocked(api.getInvoiceDeliveryOptions).mock.calls.length;
    await chooseOption(row(el, "invoicePrinterId")!, "p2");
    await flush(el, 6);

    expect(row(el, "invoicePrinterId")!.error).toBe(t("invoice.delivery_printer_changed"));
    expect(vi.mocked(api.getInvoiceDeliveryOptions).mock.calls.length).toBe(reads + 1);
    expect(equipmentSent(api)).toEqual([]);
  });

  it("says under the row when the device's invoice printer was not changed, after this invoice moved", async () => {
    const { el, api } = await openPay({
      setDeviceEquipment: vi
        .fn()
        .mockRejectedValue({ code: "device.binding_invalid", status: 422 }),
    });
    await vi.waitFor(() => expect(row(el, "invoicePrinterId")?.options.length).toBe(4));
    await chooseOption(row(el, "invoicePrinterId")!, "p2");
    await flush(el, 6);

    expect(
      vi.mocked(api.setOrderInvoiceChoice).mock.calls.map(([, body]) => body.delivery),
    ).toEqual([{ medium: "receipt", printerId: "p2" }]);
    expect(equipmentSent(api)).toEqual([
      { role: "invoice", selection: { id: "p2" }, via: "list", takeOver: false },
    ]);
    await vi.waitFor(() => expect(row(el, "invoicePrinterId")!.error).not.toBe(""));
  });

  it("moves this invoice to a printer whose sticker is scanned, then picks the sticker up", async () => {
    const { el, api } = await openPay();
    await vi.waitFor(() => expect(row(el, "invoicePrinterId")?.options.length).toBe(4));
    deviceSheet(el)!
      .shadowRoot!.querySelector("till-equipment-scanner")!
      .dispatchEvent(
        new CustomEvent("equipment-scanned", {
          detail: { kind: "printer", id: "p2" },
          bubbles: true,
          composed: true,
        }),
      );
    await flush(el, 6);

    expect(
      vi.mocked(api.setOrderInvoiceChoice).mock.calls.map(([, body]) => body.delivery),
    ).toEqual([{ medium: "receipt", printerId: "p2" }]);
    expect(equipmentSent(api)).toEqual([{ kind: "printer", selection: { id: "p2" }, via: "scan" }]);
  });

  it("accepts a sticker for this invoice alone when the profile cannot set a receipt printer", async () => {
    const { el, api } = await openPayWithPortable({
      getTill: vi
        .fn()
        .mockResolvedValue({
          ...orderTakingTill,
          fullInvoices: true,
          capabilities: ["take-orders", "take-cash"],
        }),
    });
    await tapPortable(el);
    expect(deliveriesSent(api)).toEqual([{ medium: "receipt", printerId: PRINTER_ID }]);
    expect(equipmentSent(api)).toEqual([]);
    expect(text(deviceSheet(el)!.shadowRoot!.querySelector(".content"))).not.toContain(
      t("equipment.scan_not_available"),
    );
  });
  it("moves this invoice to a printer whose NFC sticker is tapped, then picks the sticker up", async () => {
    const { el, api } = await openPayWithPortable();
    await tapPortable(el);

    expect(
      vi.mocked(api.setOrderInvoiceChoice).mock.calls.map(([, body]) => body.delivery),
    ).toEqual([{ medium: "receipt", printerId: PRINTER_ID }]);
    expect(equipmentSent(api)).toEqual([
      { kind: "printer", selection: { id: PRINTER_ID }, via: "scan" },
    ]);
  });

  it("only picks a tapped sticker up once Pay's invoice was switched to email", async () => {
    const { el, api } = await openPayWithPortable();
    await pressDone(el);
    const pay = dialog(el)!;
    const root = pay.shadowRoot!;
    await userEvent.click(segmentedButton(root, 'wt-segmented-control[name="delivery"]', "email")!);
    const address = () =>
      root.querySelector('wt-input[name="email"]')?.shadowRoot?.querySelector("input");
    await userEvent.fill(address()!, "guest@example.com");
    vi.mocked(api.getPartyBills).mockResolvedValue([
      savedOn({ medium: "email", recipient: "guest@example.com" }),
    ]);
    const cash = root.querySelector<HTMLElement & { disabled: boolean }>("[data-quiet-pay-cash]")!;
    await vi.waitFor(() => expect(cash.disabled).toBe(false));
    await userEvent.click(cash);
    await vi.waitFor(() => expect(cashScreen(pay)).not.toBeNull());
    await backFromCash(pay);
    expect(
      vi.mocked(api.setOrderInvoiceChoice).mock.calls.map(([, body]) => body.delivery),
    ).toEqual([{ medium: "email", recipient: "guest@example.com" }]);
    await vi.waitFor(() => expect(address()?.value).toBe("guest@example.com"));
    await openDeviceSheet(el);
    expect(row(el, "invoicePrinterId")).toBeNull();
    vi.mocked(api.setOrderInvoiceChoice).mockClear();
    await tapPortable(el);

    expect(vi.mocked(api.setOrderInvoiceChoice)).not.toHaveBeenCalled();
    expect(equipmentSent(api)).toEqual([
      { kind: "printer", selection: { id: PRINTER_ID }, via: "scan" },
    ]);
  });

  it("leaves this invoice alone for an NFC tap after the sheet is closed", async () => {
    const { el, api } = await openPayWithPortable();
    await pressDone(el);
    await tapPortable(el);

    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
    expect(equipmentSent(api)).toEqual([
      { kind: "printer", selection: { id: PRINTER_ID }, via: "scan" },
    ]);
  });

  it("waits for the opened sheet's list before deciding on a scanned sticker", async () => {
    const list = deferred<InvoiceDeliveryOptions>();
    const { el, api } = await openPay({
      getInvoiceDeliveryOptions: vi.fn().mockReturnValue(list.promise),
    });
    scan(el, "p2");
    await flush(el, 6);
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
    expect(equipmentSent(api), "the sticker waits for the list").toEqual([]);
    list.resolve(OPTIONS);
    await flush(el, 6);

    expect(deliveriesSent(api)).toEqual([{ medium: "receipt", printerId: "p2" }]);
    expect(equipmentSent(api)).toEqual([{ kind: "printer", selection: { id: "p2" }, via: "scan" }]);
  });

  describe("two A4 printers with one name", () => {
    const SECOND = equipmentItem("pp-back", "Office", { kind: "a4" });
    const twins = (bill: InvoiceDeliveryChoice) =>
      openPay({
        getDeviceEquipment: vi.fn().mockResolvedValue({
          ...EQUIPMENT,
          roles: [EQUIPMENT.roles[0]!, roleOf("invoice", OFFICE, [OFFICE, SECOND, TERRACE])],
        }),
        getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
          ...OPTIONS,
          printers: OPTIONS.printers.map((printer) =>
            printer.id === "pp-back" ? { ...printer, name: "Office" } : printer,
          ),
        }),
        getPartyBills: vi.fn().mockResolvedValue([savedOn(bill)]),
      });

    it("closes on the printer the bill names, and moves it to the other", async () => {
      const { el, api } = await twins({
        medium: "a4",
        pagePrinterId: "pp-back",
        deviceId: "till-dev",
      });
      await vi.waitFor(() => expect(row(el, "invoicePrinterId")?.options.length).toBe(4));
      expect(row(el, "invoicePrinterId")!.value).toBe("pp-back");
      await chooseOption(row(el, "invoicePrinterId")!, "a4");
      await flush(el, 6);

      expect(deliveriesSent(api)).toEqual([{ medium: "a4", pagePrinterId: "pp-office" }]);
    });
  });

  it("moves this invoice to the device's own A4 invoice printer when its sticker is scanned", async () => {
    const { el, api } = await openPay({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          savedOn({ medium: "a4", pagePrinterId: "pp-back", deviceId: "till-dev" }),
        ]),
    });
    await vi.waitFor(() => expect(row(el, "invoicePrinterId")?.options.length).toBe(4));
    scan(el, "pp-office");
    await flush(el, 6);

    expect(deliveriesSent(api)).toEqual([{ medium: "a4", pagePrinterId: "pp-office" }]);
  });

  it("does not call a printer offered only for invoices unavailable once this invoice moved to it", async () => {
    const { el, api } = await openPay();
    await vi.waitFor(() => expect(row(el, "invoicePrinterId")?.options.length).toBe(4));
    scan(el, "pp-back");
    await flush(el, 6);

    expect(deliveriesSent(api)).toEqual([{ medium: "a4", pagePrinterId: "pp-back" }]);
    expect(equipmentSent(api)).toEqual([]);
    expect(text(deviceSheet(el)!.shadowRoot!.querySelector(".content"))).not.toContain(
      t("equipment.scan_not_available"),
    );
  });

  it("does not call a printer the row offers only for invoices unavailable when the box refused to move this invoice", async () => {
    const { el, api } = await openPay({
      setOrderInvoiceChoice: vi
        .fn()
        .mockRejectedValue({ code: "working_order.out_of_date", status: 409 }),
    });
    await vi.waitFor(() => expect(row(el, "invoicePrinterId")?.options.length).toBe(4));
    scan(el, "pp-back");
    await flush(el, 6);

    expect(row(el, "invoicePrinterId")!.error).not.toBe("");
    expect(equipmentSent(api)).toEqual([]);
    expect(text(deviceSheet(el)!.shadowRoot!.querySelector(".content"))).not.toContain(
      t("equipment.scan_not_available"),
    );
  });

  it("leaves a sticker scanned while a pick is saving to the row's saving note", async () => {
    const saved = deferred<{ revision: number }>();
    const { el, api } = await openPay({
      setOrderInvoiceChoice: vi.fn().mockReturnValue(saved.promise),
    });
    await vi.waitFor(() => expect(row(el, "invoicePrinterId")?.options.length).toBe(4));
    const refreshed = deferred<unknown>();
    vi.mocked(api.getPartyBills).mockReturnValueOnce(refreshed.promise as never);
    await chooseOption(row(el, "invoicePrinterId")!, "p2");
    await flush(el);
    saved.resolve({ revision: 8 });
    await flush(el);
    scan(el, "pp-back");
    await flush(el, 6);

    expect(deliveriesSent(api)).toEqual([{ medium: "receipt", printerId: "p2" }]);
    expect(equipmentSent(api)).toEqual([]);
    const content = text(deviceSheet(el)!.shadowRoot!.querySelector(".content"));
    expect(content).not.toContain(t("equipment.scan_not_available"));
    expect(
      deviceSheet(el)!.shadowRoot!.querySelector('[data-pay-note="invoice"]'),
      "the row says it is still saving while Pay's refresh is out",
    ).not.toBeNull();
    refreshed.resolve([savedOn({ medium: "receipt", printerId: "p2", deviceId: "till-dev" })]);
    await vi.waitFor(() =>
      expect(deviceSheet(el)!.shadowRoot!.querySelector('[data-pay-note="invoice"]')).toBeNull(),
    );
  });

  it("gives up on a bill save that never answers, says so under the row, and lets Pay take payment", async () => {
    const { el, api } = await openPay({
      setOrderInvoiceChoice: vi.fn(
        (_id: string, _body: unknown, options?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) =>
            options?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          ),
      ),
    });
    await vi.waitFor(() => expect(row(el, "invoicePrinterId")?.options.length).toBe(4));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      emit(dialog(el)!, "pay-invoice-printer-pick", { value: "pp-back" });
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      expect(dialog(el)!.equipmentBusy).toBe(true);
      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS);
      for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      await dialog(el)!.updateComplete;
      expect(dialog(el)!.equipmentBusy).toBe(false);
      expect(row(el, "invoicePrinterId")!.error).toBe(t("bill_pay.invoice_unanswered"));
      expect(equipmentSent(api)).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("takes no second pick while the first is saving, and clears the saving note when it ends", async () => {
    const saved = deferred<{ revision: number }>();
    const { el, api } = await openPay({
      setOrderInvoiceChoice: vi.fn().mockReturnValue(saved.promise),
    });
    await vi.waitFor(() => expect(row(el, "invoicePrinterId")?.options.length).toBe(4));
    await chooseOption(row(el, "invoicePrinterId")!, "pp-back");
    await flush(el);
    await chooseOption(row(el, "invoicePrinterId")!, "p2");
    await flush(el);
    expect(deliveriesSent(api)).toEqual([{ medium: "a4", pagePrinterId: "pp-back" }]);
    saved.resolve({ revision: 8 });
    await flush(el, 6);

    expect(deliveriesSent(api)).toHaveLength(1);
    await vi.waitFor(() =>
      expect(deviceSheet(el)!.shadowRoot!.querySelector('[data-pay-note="invoice"]')).toBeNull(),
    );
  });

  it("holds Pay's payment buttons while the bill's save and Pay's refresh are out", async () => {
    const saved = deferred<{ revision: number }>();
    const { el, api } = await openPay({
      setOrderInvoiceChoice: vi.fn().mockReturnValue(saved.promise),
    });
    await vi.waitFor(() => expect(row(el, "invoicePrinterId")?.options.length).toBe(4));
    expect(dialog(el)!.equipmentBusy).toBe(false);
    const refreshed = deferred<unknown>();
    vi.mocked(api.getPartyBills).mockReturnValueOnce(refreshed.promise as never);
    await chooseOption(row(el, "invoicePrinterId")!, "pp-back");
    await flush(el);
    expect(dialog(el)!.equipmentBusy, "while the bill's save is out").toBe(true);
    saved.resolve({ revision: 8 });
    await flush(el);
    expect(dialog(el)!.equipmentBusy, "while Pay's refresh is out").toBe(true);
    refreshed.resolve([savedOn({ medium: "a4", pagePrinterId: "pp-back", deviceId: "till-dev" })]);
    await vi.waitFor(() => expect(dialog(el)!.equipmentBusy).toBe(false));
  });

  it("refreshes Pay after the box refuses the bill's write as out of date, keeping the refusal under the row", async () => {
    const refused = deferred<{ revision: number }>();
    const { el, api } = await openPay({
      setOrderInvoiceChoice: vi
        .fn()
        .mockReturnValueOnce(refused.promise)
        .mockResolvedValue({ revision: 10 }),
    });
    await vi.waitFor(() => expect(row(el, "invoicePrinterId")?.options.length).toBe(4));
    await chooseOption(row(el, "invoicePrinterId")!, "pp-back");
    await flush(el);
    vi.mocked(api.getPartyBills).mockResolvedValue([{ ...ON_OFFICE, revision: 9 }]);
    refused.reject({ code: "working_order.out_of_date", status: 409 });
    await flush(el, 6);
    const refusal = row(el, "invoicePrinterId")!.error;
    expect(refusal).not.toBe("");
    await chooseOption(row(el, "invoicePrinterId")!, "pp-back");
    await flush(el, 6);

    expect(
      vi.mocked(api.setOrderInvoiceChoice).mock.calls.map(([, body]) => body.revision),
      "the retry is sent on the refreshed bill",
    ).toEqual([7, 9]);
  });

  it("keeps the refusal under the row after Pay's refresh", async () => {
    const { el, api } = await openPay({
      setOrderInvoiceChoice: vi
        .fn()
        .mockRejectedValue({ code: "working_order.out_of_date", status: 409 }),
    });
    await vi.waitFor(() => expect(row(el, "invoicePrinterId")?.options.length).toBe(4));
    const reads = vi.mocked(api.getPartyBills).mock.calls.length;
    await chooseOption(row(el, "invoicePrinterId")!, "pp-back");
    await flush(el, 6);

    expect(vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(reads);
    expect(row(el, "invoicePrinterId")!.error).not.toBe("");
  });

  it("keeps the latest list when an earlier read answers last", async () => {
    const first = deferred<InvoiceDeliveryOptions>();
    const { el, api } = await openPay({
      getInvoiceDeliveryOptions: vi.fn().mockReturnValueOnce(first.promise),
    });
    await pressDone(el);
    vi.mocked(api.getInvoiceDeliveryOptions).mockResolvedValue({
      ...OPTIONS,
      printers: OPTIONS.printers.filter((printer) => printer.id !== "p2"),
    });
    await openDeviceSheet(el);
    await vi.waitFor(() => expect(row(el, "invoicePrinterId")?.options.length).toBe(3));
    first.resolve(OPTIONS);
    await flush(el, 6);

    expect(row(el, "invoicePrinterId")!.options.length).toBe(3);
  });
});
