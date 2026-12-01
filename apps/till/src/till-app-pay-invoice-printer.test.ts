import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WtCombobox } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { setLocale, t } from "./i18n/t.js";
import type { TillApi } from "./api/client.js";
import type { DeviceEquipment, EquipmentChange } from "./api/device-session-api.js";
import type { InvoiceDeliveryChoice, InvoiceDeliveryOptions } from "./api/invoice-delivery-api.js";
import { invoicePrinterOptions } from "./state/invoice-printer-options.js";
import {
  billOf,
  deviceSheet,
  flush,
  openDeviceSheet,
  openDialog,
  openTable,
  resetBillPayDrafts,
  stubApi,
  text,
  till,
} from "../test/bill-pay-app.js";
import { equipmentItem, roleOf } from "../test/pay-equipment-fixtures.js";
import {
  fill,
  openPayInvoice,
  payInvoiceLine,
  useFullInvoice,
} from "../test/invoice-choice-requests-app.js";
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
  cleanupWidgets();
});

async function openPay(overrides: Record<string, unknown> = {}) {
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({ ...till, fullInvoices: true }),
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
async function openPayWithPortable() {
  installNfc();
  const PORTABLE = equipmentItem(PRINTER_ID, "Portable printer", { kind: "receipt" });
  const opened = await openPay({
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

async function tapPortable(el: TillApp): Promise<void> {
  await vi.waitFor(() => expect(FakeNdefReader.instances.at(-1)?.signal).toBeDefined());
  FakeNdefReader.instances.at(-1)!.read(`waitron-equipment:printer:${PRINTER_ID}`);
  await flush(el, 6);
}

describe("till-app: Pay's Invoice printer row", () => {
  it("shows the full invoice screen's Printer rows, closed on the printer Pay's line names", async () => {
    const { el, api } = await openPay();
    expect(row(el, "receiptPrinterId")).toBeNull();
    await vi.waitFor(() =>
      expect(row(el, "invoicePrinterId")?.options).toEqual(invoicePrinterOptions(OPTIONS, false)),
    );
    expect(row(el, "invoicePrinterId")!.value).toBe("a4");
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

  it("moves this invoice, then this device's invoice printer, and Pay's line names the new printer", async () => {
    const { el, api } = await openPay();
    await vi.waitFor(() => expect(row(el, "invoicePrinterId")?.options.length).toBe(4));
    vi.mocked(api.getPartyBills).mockResolvedValue([
      savedOn({ medium: "a4", pagePrinterId: "pp-back", deviceId: "till-dev" }),
    ]);
    await chooseOption(row(el, "invoicePrinterId")!, "pp-back");
    await flush(el, 6);

    expect(
      vi.mocked(api.setOrderInvoiceChoice).mock.calls.map(([, body]) => body.delivery),
    ).toEqual([{ medium: "a4", pagePrinterId: "pp-back" }]);
    expect(equipmentSent(api)).toEqual([
      { role: "invoice", selection: { id: "pp-back" }, via: "list", takeOver: false },
    ]);
    await vi.waitFor(() =>
      expect(
        text(payInvoiceLine(el)!.shadowRoot!.querySelector("[data-pay-invoice-delivery]")),
      ).toContain("Back office"),
    );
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

    expect(row(el, "invoicePrinterId")!.error).toBe(t("invoice.printer_gone"));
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
    const form = await openPayInvoice(el);
    await fill(form, { delivery: "email" });
    await fill(form, { email: "guest@example.com" });
    vi.mocked(api.getPartyBills).mockResolvedValue([
      savedOn({ medium: "email", recipient: "guest@example.com" }),
    ]);
    await useFullInvoice(el, form);
    expect(
      vi.mocked(api.setOrderInvoiceChoice).mock.calls.map(([, body]) => body.delivery),
    ).toEqual([{ medium: "email", recipient: "guest@example.com" }]);
    await vi.waitFor(() =>
      expect(
        text(payInvoiceLine(el)!.shadowRoot!.querySelector("[data-pay-invoice-delivery]")),
      ).toContain("guest@example.com"),
    );
    vi.mocked(api.setOrderInvoiceChoice).mockClear();
    await tapPortable(el);

    expect(vi.mocked(api.setOrderInvoiceChoice)).not.toHaveBeenCalled();
    expect(equipmentSent(api)).toEqual([
      { kind: "printer", selection: { id: PRINTER_ID }, via: "scan" },
    ]);
  });
});
