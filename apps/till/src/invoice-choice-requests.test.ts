import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { billOf, emit, flush, invoiceOf, resetBillPayDrafts } from "../test/bill-pay-app.js";
import {
  OFFICE,
  SPANISH_CUSTOMER,
  fill,
  meal,
  openBillInvoice,
  openCounterPay,
  openCounterSaleInvoice,
  openPayInvoice,
  openRetrievedCounterInvoice,
  openTablePay,
  payReceiptInstead,
  receiptInstead,
  retrievedCounterOrder,
  tapCounterPay,
  useFullInvoice,
} from "../test/invoice-choice-requests-app.js";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import { TillApi } from "./api/client.js";
import type { TillApp } from "./till-app.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import "./till-app.js";
import { setLocale } from "./i18n/t.js";

// What the till sends for a full invoice's choice. The screen cases pin the arguments the screens
// pass to the API client; the last block pins the request the client sends for two of them. A change
// to an expected value here changes what the server is asked to issue, deliver and file, so the pull
// request making it goes to the owner to land.

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

const options = (over: Record<string, unknown> = {}) => ({
  getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
    printers: [],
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
    const { el, api, form } = await openBillInvoice(options({ printers: [OFFICE] }));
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
    const { el, api, form } = await openBillInvoice(options({ printers: [OFFICE] }));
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

  it("another A4 printer the device's profile lists", async () => {
    const annex = { id: "pp-annex", name: "Annex", kind: "a4", own: null };
    const { el, api, form } = await openBillInvoice(options({ printers: [annex, OFFICE] }));
    await fill(form, { ...SPANISH_CUSTOMER, delivery: annex.id });
    await useFullInvoice(el, form);
    expect(
      vi.mocked(api.setOrderInvoiceChoice).mock.calls.map(([, body]) => body.delivery),
    ).toEqual([{ medium: "a4", pagePrinterId: "pp-annex" }]);
  });

  it("its own A4 invoice printer after another A4 printer was refused and is no longer listed", async () => {
    const annex = { id: "pp-annex", name: "Annex", kind: "a4", own: null };
    const getInvoiceDeliveryOptions = vi
      .fn()
      .mockResolvedValueOnce({
        printers: [annex, OFFICE],
        emailAvailable: false,
        emailNeedsReceiptContact: false,
      })
      .mockResolvedValue({
        printers: [OFFICE],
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
    await fill(form, { ...SPANISH_CUSTOMER, delivery: annex.id });
    await useFullInvoice(el, form);
    await useFullInvoice(el, form);
    expect(setOrderInvoiceChoice.mock.calls.map(([, body]) => body.delivery)).toEqual([
      { medium: "a4", pagePrinterId: "pp-annex" },
      { medium: "a4", pagePrinterId: "pp-office" },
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

  it("Receipt instead, on a bill saved as a full invoice", async () => {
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
        printers: [OFFICE],
        emailAvailable: false,
        emailNeedsReceiptContact: false,
      })
      .mockResolvedValue({
        printers: [{ id: "pp-bar", name: "Bar", kind: "a4", own: "invoice" }],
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

/** A real tap on the Counter panel's control matching `selector`. */
async function tenderTap(el: TillApp, selector: string): Promise<void> {
  const tender = el
    .shadowRoot!.querySelector("till-counter-screen")!
    .shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  await userEvent.click(tender.shadowRoot!.querySelector<HTMLElement>(selector)!);
  await tender.updateComplete;
}

describe("the Counter's choice", () => {
  it("is saved after the walk-up basket when Pay is tapped", async () => {
    const parkOrder = vi.fn(async (request: { id: string }) => ({
      id: request.id,
      orderNumber: 7,
    }));
    const retrieveWorkingOrder = vi.fn(async (orderId: string) => ({
      zoneId: null,
      id: orderId,
      orderNumber: 7,
      revision: 0,
      label: null,
      expectedEdit: null,
      kitchenNote: {
        scope: { workingOrderId: orderId },
        note: null,
        revision: 0,
        ownerRevision: 0,
      },
      lines: [
        {
          workingOrderLineId: "dish-1",
          menuItemId: "offer-meal",
          quantity: "1.000",
          product: meal,
        },
      ],
    }));
    const { el, api, form, id } = await openCounterSaleInvoice({
      ...options({ printers: [OFFICE] }),
      parkOrder,
      retrieveWorkingOrder,
    });
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
    await tapCounterPay(el);
    await vi.waitFor(() => expect(api.setOrderInvoiceChoice).toHaveBeenCalled());
    expect(parkOrder).toHaveBeenCalledOnce();
    expect(parkOrder.mock.calls[0]![0]).toMatchObject({ id });
    expect(parkOrder.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(api.setOrderInvoiceChoice).mock.invocationCallOrder[0]!,
    );
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls).toEqual([
      [
        id,
        expect.objectContaining({
          invoiceType: "F1",
          recipient: {
            taxId: "12345678Z",
            legalName: "Example Guest",
            address: "1 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
          delivery: { medium: "a4", pagePrinterId: "pp-office" },
        }),
      ],
    ]);
    expect(api.recordSale).not.toHaveBeenCalled();
  });

  it("is dropped once the walk-up basket comes to nothing, so Cash pays with a receipt", async () => {
    const { el, api, form } = await openCounterSaleInvoice({
      recordSale: vi.fn().mockResolvedValue(invoiceOf("0.00")),
    });
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
    counter.store.addProduct({ ...meal, id: "water", name: "Water", unitPrice: "0.00" }, "1");
    counter.store.removeLine(0);
    await tenderTap(el, ".pay");
    await tenderTap(el, ".confirm");

    await vi.waitFor(() => expect(api.recordSale).toHaveBeenCalledOnce());
    expect(vi.mocked(api.recordSale).mock.calls[0]![4]).toBeUndefined();
    expect(vi.mocked(api.recordSale).mock.calls[0]![9]).toBeNull();
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
  });

  it("is dropped once the walk-up basket comes to nothing, so the card reader pays with a receipt", async () => {
    const { el, api, form } = await openCounterSaleInvoice();
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
    counter.store.addProduct({ ...meal, id: "water", name: "Water", unitPrice: "0.00" }, "1");
    counter.store.removeLine(0);
    emit(counter, "collect-card", {});
    await flush(el);

    await vi.waitFor(() => expect(api.pay).toHaveBeenCalledOnce());
    const request = vi.mocked(api.pay).mock.calls[0]![0];
    expect(request).not.toHaveProperty("invoiceType");
    expect(request).not.toHaveProperty("recipient");
    expect(request.shownInvoice).toBeNull();
  });

  it.each(["cash", "card"] as const)(
    "saved by Pay, is put back to a receipt before %s pays a basket that came to nothing",
    async (way) => {
      const parkOrder = vi.fn(async (request: { id: string }) => ({
        id: request.id,
        orderNumber: 7,
      }));
      const retrieveWorkingOrder = vi.fn(async (orderId: string) => ({
        zoneId: null,
        id: orderId,
        orderNumber: 7,
        revision: 0,
        label: null,
        expectedEdit: null,
        kitchenNote: {
          scope: { workingOrderId: orderId },
          note: null,
          revision: 0,
          ownerRevision: 0,
        },
        lines: [
          {
            workingOrderLineId: "dish-1",
            menuItemId: "offer-meal",
            quantity: "1.000",
            product: meal,
          },
        ],
      }));
      const { el, api, form, id } = await openCounterSaleInvoice({
        ...options({ printers: [OFFICE] }),
        parkOrder,
        retrieveWorkingOrder,
        recordSale: vi.fn().mockResolvedValue(invoiceOf("0.00")),
        setOrderInvoiceChoice: vi
          .fn()
          .mockResolvedValueOnce({ revision: 1 })
          .mockResolvedValueOnce({ revision: 2 }),
      });
      await fill(form, SPANISH_CUSTOMER);
      await useFullInvoice(el, form);
      await tapCounterPay(el);
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).not.toBeNull(),
      );
      await userEvent.keyboard("{Escape}");
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull(),
      );
      const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
      counter.store.addProduct({ ...meal, id: "water", name: "Water", unitPrice: "0.00" }, "1");
      counter.store.removeLine(0);
      if (way === "cash") {
        await tenderTap(el, ".pay");
        await tenderTap(el, ".confirm");
      } else {
        emit(counter, "collect-card", {});
        await flush(el);
      }

      const payment = way === "cash" ? vi.mocked(api.recordSale).mock : vi.mocked(api.pay).mock;
      await vi.waitFor(() => expect(payment.calls).toHaveLength(1));
      const choices = vi.mocked(api.setOrderInvoiceChoice).mock;
      expect(choices.calls.map((call) => call[1].invoiceType)).toEqual(["F1", "F2"]);
      expect(choices.calls[1]).toEqual([
        id,
        expect.objectContaining({ revision: 1, recipient: null }),
      ]);
      expect(choices.invocationCallOrder[1]).toBeLessThan(payment.invocationCallOrder[0]!);
      if (way === "cash") {
        const sale = vi.mocked(api.recordSale).mock.calls[0]!;
        expect(sale[4]).toBeUndefined();
        expect(sale[9]).toBeNull();
        expect(sale[11]).toMatchObject({ revision: 2 });
      } else {
        const request = vi.mocked(api.pay).mock.calls[0]![0];
        expect(request).not.toHaveProperty("invoiceType");
        expect(request.shownInvoice).toBeNull();
        expect(request.edit).toMatchObject({ revision: 2 });
      }
    },
  );

  it("is saved when Pay opens on a retrieved order", async () => {
    const expectedEdit = { billId: "wo-1", editorVersion: 2, draftId: null, draftRevision: null };
    const { el, api, form } = await openRetrievedCounterInvoice(
      expectedEdit,
      options({ printers: [OFFICE] }),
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

describe("Pay's invoice choice", () => {
  const expectedEdit = { billId: "wo-1", editorVersion: 2, draftId: null, draftRevision: null };

  it("a table's Use full invoice from Pay", async () => {
    const { el, api } = await openTablePay(options({ printers: [OFFICE] }));
    const form = await openPayInvoice(el);
    await fill(form, { ...SPANISH_CUSTOMER, delivery: "a4" });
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

  it("a table's Receipt instead from Pay", async () => {
    const { el, api } = await openTablePay({
      ...options(),
      ...savedBill({ medium: "receipt" }),
    });
    await payReceiptInstead(el);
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

  it("the Counter's Use full invoice from Pay, saved at once, then Receipt instead", async () => {
    const { el, api } = await retrievedCounterOrder(expectedEdit, options({ printers: [OFFICE] }));
    await openCounterPay(el);
    const form = await openPayInvoice(el);
    await fill(form, { ...SPANISH_CUSTOMER, delivery: "receipt" });
    await useFullInvoice(el, form);
    vi.mocked(api.setOrderInvoiceChoice).mockResolvedValue({ revision: 5 });
    await payReceiptInstead(el);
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
          expectedEdit,
        },
      ],
      ["wo-1", { revision: 4, invoiceType: "F2", recipient: null, expectedEdit }],
    ]);
  });
});

describe("what the API client sends", () => {
  afterEach(() => vi.restoreAllMocks());
  const capturingFetch = (answer: unknown) =>
    vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify(answer), {
          headers: { "content-type": "application/json" },
        }),
    );
  const sent = (fetchStub: ReturnType<typeof capturingFetch>) =>
    fetchStub.mock.calls.map(([url, init]) => ({
      url,
      method: init?.method,
      body: JSON.parse(init?.body as string) as unknown,
    }));

  it("a table bill's choice goes unchanged as the PUT body", async () => {
    const fetchStub = capturingFetch({ revision: 1 });
    await new TillApi("", fetchStub).setOrderInvoiceChoice("wo-4", {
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
      delivery: { medium: "a4", pagePrinterId: "pp-office" },
    });
    expect(sent(fetchStub)).toEqual([
      {
        url: "/api/working-orders/wo-4/invoice-choice",
        method: "PUT",
        body: {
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
          delivery: { medium: "a4", pagePrinterId: "pp-office" },
        },
      },
    ]);
  });

  it("a walk-up sale's choice goes under basket in the payment", async () => {
    vi.spyOn(crypto, "randomUUID").mockReturnValue("00000000-0000-4000-8000-000000000001");
    const fetchStub = capturingFetch({ outcome: "received", invoice: { invoiceNumber: "A/7" } });
    const invoice = {
      invoiceType: "F1" as const,
      recipient: {
        taxId: "12345678Z",
        legalName: "Example Guest",
        address: "1 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
      delivery: { medium: "email" as const, recipient: "guest@example.com" },
    };
    await new TillApi("", fetchStub).recordSale(
      [{ makeAt: null, menuItemId: "offer-meal", quantity: "1" }],
      { method: "cash", amount: "30.00" },
      "wo-1",
      undefined,
      invoice,
      undefined,
      undefined,
      null,
      "eat_in",
      null,
    );
    expect(sent(fetchStub)).toEqual([
      {
        url: "/api/working-orders/wo-1/payments",
        method: "POST",
        body: {
          kind: "share",
          shareOf: 1,
          method: "cash",
          tendered: "30.00",
          expectedEdit: null,
          dining: "eat_in",
          shownInvoice: null,
          submissionId: "00000000-0000-4000-8000-000000000001",
          basket: {
            lines: [{ makeAt: null, menuItemId: "offer-meal", quantity: "1" }],
            invoiceType: "F1",
            recipient: {
              taxId: "12345678Z",
              legalName: "Example Guest",
              address: "1 Main Street, 28013 Madrid, Madrid",
              countryCode: "ES",
            },
            delivery: { medium: "email", recipient: "guest@example.com" },
          },
        },
      },
    ]);
  });
});
