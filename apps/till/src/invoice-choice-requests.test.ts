import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { billOf, resetBillPayDrafts } from "../test/bill-pay-app.js";
import {
  OFFICE,
  SPANISH_CUSTOMER,
  fill,
  openBillInvoice,
  openCounterPay,
  openCounterSaleInvoice,
  openRetrievedCounterInvoice,
  payCash,
  receiptInstead,
  useFullInvoice,
} from "../test/invoice-choice-requests-app.js";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import "./till-app.js";
import { setLocale } from "./i18n/t.js";

// The requests the till sends for a full invoice's choice, each body written out in full. A change
// to an expected body here changes what the server is asked to issue, deliver and file, so the
// pull request making it goes to the owner to land.

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

const options = (over: Record<string, unknown> = {}) => ({
  getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
    invoicePrinter: null,
    emailAvailable: false,
    emailNeedsReceiptContact: false,
    ...over,
  }),
});

const savedBill = (invoiceDelivery: unknown) => ({
  getPartyBills: vi.fn().mockResolvedValue([
    billOf({
      revision: 7,
      invoiceType: "F1",
      recipient: {
        taxId: "12345678Z",
        legalName: "Example Guest",
        address: "1 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
      invoiceDelivery,
    } as Parameters<typeof billOf>[0]),
  ]),
});

describe("a table bill's choice, PUT /api/working-orders/:id/invoice-choice", () => {
  it("receipt paper", async () => {
    const { el, api, form } = await openBillInvoice(options({ invoicePrinter: OFFICE }));
    await fill(form, { ...SPANISH_CUSTOMER, delivery: "receipt" });
    await useFullInvoice(el, form);
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls).toEqual([
      [
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          revision: 0,
          invoiceType: "F1",
          recipient: {
            taxId: "12345678Z",
            legalName: "Example Guest",
            address: "1 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
          delivery: { medium: "receipt" },
        },
      ],
    ]);
  });

  it("the device's A4 invoice printer", async () => {
    const { el, api, form } = await openBillInvoice(options({ invoicePrinter: OFFICE }));
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls).toEqual([
      [
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          revision: 0,
          invoiceType: "F1",
          recipient: {
            taxId: "12345678Z",
            legalName: "Example Guest",
            address: "1 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
          delivery: { medium: "a4", pagePrinterId: "pp-office" },
        },
      ],
    ]);
  });

  it("email", async () => {
    const { el, api, form } = await openBillInvoice(options({ emailAvailable: true }));
    await fill(form, { ...SPANISH_CUSTOMER, delivery: "email" });
    await fill(form, { email: "guest@example.com" });
    await useFullInvoice(el, form);
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls).toEqual([
      [
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          revision: 0,
          invoiceType: "F1",
          recipient: {
            taxId: "12345678Z",
            legalName: "Example Guest",
            address: "1 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
          delivery: { medium: "email", recipient: "guest@example.com" },
        },
      ],
    ]);
  });

  it("no delivery at all, with no A4 printer and no email to offer", async () => {
    const { el, api, form } = await openBillInvoice(options());
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls).toEqual([
      [
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          revision: 0,
          invoiceType: "F1",
          recipient: {
            taxId: "12345678Z",
            legalName: "Example Guest",
            address: "1 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
        },
      ],
    ]);
  });

  it("a saved email kept while email is not offered", async () => {
    const { el, api, form } = await openBillInvoice({
      ...options(),
      ...savedBill({ medium: "email", recipient: "saved@example.com" }),
    });
    await fill(form, { legalName: "Example Guest Ltd" });
    await useFullInvoice(el, form);
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls).toEqual([
      [
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          revision: 7,
          invoiceType: "F1",
          recipient: {
            taxId: "12345678Z",
            legalName: "Example Guest Ltd",
            address: "1 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
          delivery: { medium: "email", recipient: "saved@example.com" },
        },
      ],
    ]);
  });

  it("a saved A4 printer kept while the delivery options cannot be read", async () => {
    const { el, api, form } = await openBillInvoice({
      getInvoiceDeliveryOptions: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      ...savedBill({ medium: "a4", pagePrinterId: "pp-old" }),
    });
    await fill(form, { legalName: "Example Guest Ltd" });
    await useFullInvoice(el, form);
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls).toEqual([
      [
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          revision: 7,
          invoiceType: "F1",
          recipient: {
            taxId: "12345678Z",
            legalName: "Example Guest Ltd",
            address: "1 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
          delivery: { medium: "a4", pagePrinterId: "pp-old" },
        },
      ],
    ]);
  });

  it("a passport, with its issuing country", async () => {
    const { el, api, form } = await openBillInvoice(options());
    await fill(form, {
      identifierType: "passport",
      identifierCountryCode: "FR",
      ...SPANISH_CUSTOMER,
      taxId: "P1234567",
    });
    await useFullInvoice(el, form);
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls).toEqual([
      [
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          revision: 0,
          invoiceType: "F1",
          recipient: {
            taxId: "P1234567",
            identifierType: "passport",
            identifierCountryCode: "FR",
            legalName: "Example Guest",
            address: "1 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
        },
      ],
    ]);
  });

  it("a French address, with no postcode or province", async () => {
    const { el, api, form } = await openBillInvoice(options());
    await fill(form, {
      countryCode: "FR",
      taxId: "12345678Z",
      legalName: "Example Guest",
      address: "2 Rue du Port",
      locality: "Paris",
    });
    await useFullInvoice(el, form);
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls).toEqual([
      [
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          revision: 0,
          invoiceType: "F1",
          recipient: {
            taxId: "12345678Z",
            legalName: "Example Guest",
            address: "2 Rue du Port, Paris",
            countryCode: "FR",
          },
        },
      ],
    ]);
  });

  it("Simplified invoice instead, on a bill saved as a full invoice", async () => {
    const { el, api, form } = await openBillInvoice({
      ...options(),
      ...savedBill({ medium: "receipt" }),
    });
    await receiptInstead(el, form);
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls).toEqual([
      [
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          revision: 7,
          invoiceType: "F2",
          recipient: null,
        },
      ],
    ]);
  });

  it("re-reads the choices after printer_invalid and sends the new A4 printer", async () => {
    const getInvoiceDeliveryOptions = vi
      .fn()
      .mockResolvedValueOnce({
        invoicePrinter: OFFICE,
        emailAvailable: false,
        emailNeedsReceiptContact: false,
      })
      .mockResolvedValue({
        invoicePrinter: { id: "pp-bar", name: "Bar" },
        emailAvailable: false,
        emailNeedsReceiptContact: false,
      });
    const setOrderInvoiceChoice = vi
      .fn()
      .mockRejectedValueOnce({ code: "invoice_delivery.printer_invalid" })
      .mockResolvedValue({ revision: 1 });
    const { el, form } = await openBillInvoice({
      getInvoiceDeliveryOptions,
      setOrderInvoiceChoice,
    });
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    expect(getInvoiceDeliveryOptions.mock.calls.map(([id]) => id)).toEqual(["wo-4", "wo-4"]);
    await useFullInvoice(el, form);
    expect(setOrderInvoiceChoice.mock.calls).toEqual([
      [
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          revision: 0,
          invoiceType: "F1",
          recipient: {
            taxId: "12345678Z",
            legalName: "Example Guest",
            address: "1 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
          delivery: { medium: "a4", pagePrinterId: "pp-office" },
        },
      ],
      [
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          revision: 0,
          invoiceType: "F1",
          recipient: {
            taxId: "12345678Z",
            legalName: "Example Guest",
            address: "1 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
          delivery: { medium: "a4", pagePrinterId: "pp-bar" },
        },
      ],
    ]);
  });
});

describe("the Counter's choice", () => {
  it("is passed with a walk-up sale (POST /api/sales)", async () => {
    const { el, api, form, id } = await openCounterSaleInvoice(options({ invoicePrinter: OFFICE }));
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    await payCash(el);
    expect(vi.mocked(api.recordSale).mock.calls).toEqual([
      [
        [{ makeAt: null, menuItemId: "offer-meal", quantity: "1" }],
        { method: "cash", amount: "30.00" },
        id,
        undefined,
        {
          invoiceType: "F1",
          recipient: {
            taxId: "12345678Z",
            legalName: "Example Guest",
            address: "1 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
          delivery: { medium: "a4", pagePrinterId: "pp-office" },
        },
        undefined,
        undefined,
        undefined,
        null,
        "eat_in",
        undefined,
        undefined,
      ],
    ]);
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
  });

  it("is saved when Pay opens on a retrieved order", async () => {
    const expectedEdit = { billId: "wo-1", editorVersion: 2, draftId: null, draftRevision: null };
    const { el, api, form } = await openRetrievedCounterInvoice(
      expectedEdit,
      options({ invoicePrinter: OFFICE }),
    );
    await fill(form, { ...SPANISH_CUSTOMER, delivery: "receipt" });
    await useFullInvoice(el, form);
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
    await openCounterPay(el);
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls).toEqual([
      [
        "wo-1",
        {
          revision: 3,
          invoiceType: "F1",
          recipient: {
            taxId: "12345678Z",
            legalName: "Example Guest",
            address: "1 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
          delivery: { medium: "receipt" },
          expectedEdit: { billId: "wo-1", editorVersion: 2, draftId: null, draftRevision: null },
        },
      ],
    ]);
  });
});
