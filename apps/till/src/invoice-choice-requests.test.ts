import { appRefusal } from "../test/order-refusal.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import type { WtCombobox } from "@waitron/ui";
import {
  balanceOf,
  billOf,
  deviceSheet,
  flush,
  invoiceOf,
  openDeviceSheet,
  orderTakingTill,
  resetBillPayDrafts,
} from "../test/bill-pay-app.js";
import { equipmentItem, roleOf } from "../test/pay-equipment-fixtures.js";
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
  placedFullInvoiceAtNothing,
  receiptInstead,
  retrievedCounterOrder,
  tenderTap,
  useFullInvoice,
} from "../test/invoice-choice-requests-app.js";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import { TillApi } from "./api/client.js";
import type { TillApp } from "./till-app.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import "./till-app.js";
import { setLocale, t } from "./i18n/t.js";
import { usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();

// What the till sends for a full invoice's choice. The screen cases pin the arguments the screens
// pass to the API client; the last block pins the request bodies the client builds for a bill's
// choice and for a payment that carries one. A change to an expected value here changes what the
// server is asked to issue, deliver and file, so the pull request making it goes to the owner to land.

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

const water = {
  ...meal,
  id: "water",
  menuItemId: "offer-water",
  name: "Water",
  unitPrice: "0.00",
};

/** The walk-up as the box reads it back, holding one `dish`. */
const parkedOrder = (id: string, revision: number, dish: typeof meal) => ({
  zoneId: null,
  id,
  orderNumber: 7,
  revision,
  label: null,
  expectedEdit: null,
  kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
  discounts: [],
  lines: [
    {
      workingOrderLineId: "dish-1",
      menuItemId: dish.menuItemId,
      quantity: "1.000",
      product: dish,
    },
  ],
});

/** Takes the basket to 0.00: a free Water in, the Lunch out. */
function nothingToPay(el: TillApp): void {
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  counter.store.addProduct(water, "1");
  counter.store.removeLine(0);
}

const closeButton = (el: TillApp) =>
  el
    .shadowRoot!.querySelector("till-counter-screen")!
    .shadowRoot!.querySelector("till-tender-pay")!
    .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-foot^="close-"]');

/** Presses the first of the buttons that close an order with nothing left to pay. */
async function closeNothing(el: TillApp): Promise<void> {
  await vi.waitFor(() => expect(closeButton(el)?.disabled).toBe(false));
  await tenderTap(el, '[data-foot^="close-"]');
}

const nothingOwed = () =>
  vi.fn(async (id: string) =>
    balanceOf({ workingOrderId: id, total: "0.00", outstanding: "0.00" }),
  );

/** A till that takes `way` alone. */
function takesOnly(way: "cash" | "card"): Record<string, unknown> {
  if (way === "cash") return {};
  return {
    getTill: vi.fn(async () => ({
      ...orderTakingTill,
      fullInvoices: true,
      cardProvider: "simulator",
      capabilities: [
        ...orderTakingTill.capabilities.filter((held) => held !== "take-cash"),
        "integrated-card-payment",
      ],
    })),
  };
}
const closesBy = { cash: { method: "cash" }, card: { method: "card", entry: "reader" } };

const waterAlone = {
  lines: [{ menuItemId: "offer-water", quantity: "1", makeAt: null }],
  dining: "eat_in",
};

/** The one save of the changed basket: its Water alone, over the order as Pay left it, and before
 * the close. */
function expectWaterSavedBeforeClose(api: TillApi, id: string): void {
  const saves = vi.mocked(api.updateWorkingOrder).mock;
  expect(saves.calls).toEqual([[id, { ...waterAlone, revision: 1, expectedEdit: null }]]);
  expect(saves.invocationCallOrder[0]).toBeLessThan(
    vi.mocked(api.closeZeroBill).mock.invocationCallOrder[0]!,
  );
}

describe("the Counter's choice", () => {
  it("is saved after the walk-up basket when Pay is tapped", async () => {
    const { el, api, form, id } = await openCounterSaleInvoice(options({ printers: [OFFICE] }));
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
    await openCounterPay(el);
    const parked = vi.mocked(api.parkOrder).mock;
    expect(parked.calls).toHaveLength(1);
    expect(parked.calls[0]![0]).toMatchObject({ id });
    expect(parked.invocationCallOrder[0]).toBeLessThan(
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

  it.each(["cash", "card"] as const)(
    "is dropped once the walk-up basket comes to nothing, so a %s till closes it with a receipt",
    async (way) => {
      const { el, api, form, id } = await openCounterSaleInvoice({
        ...takesOnly(way),
        closeZeroBill: vi.fn().mockResolvedValue(invoiceOf("0.00")),
        getBillBalance: nothingOwed(),
      });
      await fill(form, SPANISH_CUSTOMER);
      await useFullInvoice(el, form);
      nothingToPay(el);
      await closeNothing(el);

      await vi.waitFor(() => expect(api.closeZeroBill).toHaveBeenCalledOnce());
      expect(vi.mocked(api.closeZeroBill).mock.calls[0]).toEqual([
        id,
        {
          ...closesBy[way],
          sent: false,
          revision: 0,
          expectedEdit: null,
          dining: "eat_in",
          shownInvoice: null,
        },
      ]);
      expect(vi.mocked(api.parkOrder).mock.calls).toEqual([[{ id, ...waterAlone }]]);
      expect(vi.mocked(api.parkOrder).mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(api.closeZeroBill).mock.invocationCallOrder[0]!,
      );
      expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
    },
  );

  it.each(["cash", "card"] as const)(
    "saved by Pay, is put back to a receipt before a %s till closes a basket that came to nothing",
    async (way) => {
      const { el, api, form, id } = await openCounterSaleInvoice({
        ...options({ printers: [OFFICE] }),
        ...takesOnly(way),
        closeZeroBill: vi.fn().mockResolvedValue(invoiceOf("0.00")),
        updateWorkingOrder: vi.fn().mockResolvedValue({ revision: 2 }),
        retrieveWorkingOrder: vi
          .fn()
          .mockImplementationOnce(async (orderId: string) => parkedOrder(orderId, 0, meal))
          .mockImplementation(async (orderId: string) => parkedOrder(orderId, 2, water)),
        setOrderInvoiceChoice: vi
          .fn()
          .mockResolvedValueOnce({ revision: 1 })
          .mockResolvedValueOnce({ revision: 3 }),
      });
      await fill(form, SPANISH_CUSTOMER);
      await useFullInvoice(el, form);
      await openCounterPay(el);
      await userEvent.keyboard("{Escape}");
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull(),
      );
      nothingToPay(el);
      vi.mocked(api.getBillBalance).mockImplementation(nothingOwed());
      await closeNothing(el);

      const closing = vi.mocked(api.closeZeroBill).mock;
      await vi.waitFor(() => expect(closing.calls).toHaveLength(1));
      const choices = vi.mocked(api.setOrderInvoiceChoice).mock;
      expect(choices.calls.map((call) => call[1].invoiceType)).toEqual(["F1", "F2"]);
      expect(choices.calls[1]).toEqual([
        id,
        expect.objectContaining({ revision: 2, recipient: null }),
      ]);
      expect(choices.invocationCallOrder[1]).toBeLessThan(closing.invocationCallOrder[0]!);
      expect(closing.calls[0]).toEqual([
        id,
        {
          ...closesBy[way],
          sent: false,
          revision: 3,
          expectedEdit: null,
          dining: "eat_in",
          shownInvoice: null,
        },
      ]);
      expectWaterSavedBeforeClose(api, id);
    },
  );

  describe("put back to a receipt when the box's answer is lost or refused", () => {
    /** The box as Pay leaves it: the walk-up parked holding the Lunch, its F1 saved at revision 1.
     * The first switch to a receipt is then refused, or its answer lost: saved, saved with the read
     * that follows failing, not saved, or saved and then changed on another device. */
    async function savedThenSwitched(
      second: "refused" | "lost" | "unread" | "unsaved" | "changed",
    ) {
      const box = { revision: 0, invoiceType: undefined as string | undefined };
      let dish = meal;
      let lose = second !== "refused";
      let unread = second === "unread";
      const opened = await openCounterSaleInvoice({
        retrieveWorkingOrder: vi.fn(async (orderId: string) => {
          if (unread && box.invoiceType === "F2") {
            unread = false;
            throw new TypeError("Failed to fetch");
          }
          return { ...parkedOrder(orderId, box.revision, dish), ...box };
        }),
        closeZeroBill: vi.fn().mockResolvedValue(invoiceOf("0.00")),
        updateWorkingOrder: vi.fn(async () => {
          dish = water;
          return { revision: (box.revision += 1) };
        }),
        setOrderInvoiceChoice: vi.fn(
          async (_id: string, choice: { revision: number; invoiceType: string }) => {
            if (choice.revision !== box.revision)
              throw { code: "working_order.out_of_date", status: 409 };
            if (choice.invoiceType === "F2" && second === "refused")
              throw { code: "invoice.choice_locked", status: 409 };
            if (choice.invoiceType === "F2" && lose) {
              lose = false;
              if (second !== "unsaved")
                Object.assign(box, { revision: box.revision + 1, invoiceType: "F2" });
              if (second === "changed") {
                box.revision += 1;
                dish = meal;
              }
              throw new TypeError("Failed to fetch");
            }
            Object.assign(box, { revision: box.revision + 1, invoiceType: choice.invoiceType });
            return { revision: box.revision };
          },
        ),
      });
      const { el, form } = opened;
      await fill(form, SPANISH_CUSTOMER);
      await useFullInvoice(el, form);
      await openCounterPay(el);
      await userEvent.keyboard("{Escape}");
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull(),
      );
      nothingToPay(el);
      vi.mocked(opened.api.getBillBalance).mockImplementation(nothingOwed());
      return opened;
    }

    const basketNames = (el: TillApp) =>
      el
        .shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!
        .store.lines.map((row) => row.product.name);

    it.each([
      ["saved", "lost", 2, 1],
      ["saved, then could not be read", "unread", 3, 2],
      ["did not save", "unsaved", 3, 1],
    ] as const)(
      "closes nothing on a lost answer the box %s, keeps the edited basket, and closes at a later press",
      async (_saved, second, switches, unpaidTaps) => {
        const { el, api, id } = await savedThenSwitched(second);
        for (let tap = 1; tap <= unpaidTaps; tap++) {
          await closeNothing(el);
          await vi.waitFor(() => expect(api.setOrderInvoiceChoice).toHaveBeenCalledTimes(1 + tap));
          await vi.waitFor(() => expect(closeButton(el)?.disabled).toBe(false));
          expect(appRefusal(el)?.textContent).toContain(t("sale.error"));
        }
        expect(api.closeZeroBill).not.toHaveBeenCalled();
        expect(api.recordSale).not.toHaveBeenCalled();
        expect(basketNames(el)).toEqual(["Water"]);

        await closeNothing(el);
        await vi.waitFor(() => expect(api.closeZeroBill).toHaveBeenCalledOnce());
        expect(api.setOrderInvoiceChoice).toHaveBeenCalledTimes(switches);
        expect(vi.mocked(api.closeZeroBill).mock.calls[0]).toEqual([
          id,
          {
            method: "cash",
            sent: false,
            revision: 3,
            expectedEdit: null,
            dining: "eat_in",
            shownInvoice: null,
          },
        ]);
        expectWaterSavedBeforeClose(api, id);
      },
    );

    it("reloads the order when another device changed it meanwhile, and says so", async () => {
      const { el, api } = await savedThenSwitched("changed");
      await closeNothing(el);

      await vi.waitFor(() =>
        expect(appRefusal(el)?.textContent).toContain(t("held.changed_elsewhere")),
      );
      expect(api.closeZeroBill).not.toHaveBeenCalled();
      expect(api.recordSale).not.toHaveBeenCalled();
      expect(basketNames(el)).toEqual(["Lunch"]);
    });

    it("closes nothing when the box refuses it", async () => {
      const { el, api } = await savedThenSwitched("refused");
      await closeNothing(el);

      await vi.waitFor(() => expect(appRefusal(el)?.textContent).toContain(t("sale.error")));
      expect(api.closeZeroBill).not.toHaveBeenCalled();
      expect(api.recordSale).not.toHaveBeenCalled();
      expect(basketNames(el)).toEqual(["Water"]);
    });
  });

  it("saved on an order sent without payment, is kept when it is closed at nothing", async () => {
    const { el, api } = await placedFullInvoiceAtNothing({
      closeZeroBill: vi.fn().mockResolvedValue(invoiceOf("0.00")),
      getBillBalance: nothingOwed(),
    });
    await closeNothing(el);

    await vi.waitFor(() => expect(api.closeZeroBill).toHaveBeenCalledOnce());
    expect(vi.mocked(api.closeZeroBill).mock.calls[0]).toEqual([
      "wo-2",
      {
        method: "cash",
        sent: true,
        revision: 3,
        expectedEdit: null,
        dining: "eat_in",
        shownInvoice: { taxId: "12345678Z" },
      },
    ]);
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
  });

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

  const back = { id: "pp-back", name: "Back office", kind: "a4" as const, own: null };
  const terrace = { id: "p2", name: "Terrace", kind: "receipt" as const, own: null };
  const office = equipmentItem("pp-office", "Office", { kind: "a4" });
  const equipment = {
    deviceId: "till-dev",
    roles: [
      roleOf("receipt", equipmentItem("p1", "Bar", { kind: "receipt" }), []),
      roleOf("invoice", office, [office]),
    ],
  };
  const onEquipment = () => ({
    ...options({ printers: [OFFICE, back, terrace] }),
    getDeviceEquipment: vi.fn().mockResolvedValue(equipment),
    setDeviceEquipment: vi.fn().mockResolvedValue(equipment),
  });
  /** Picks each Printer row in turn in Pay's device sheet. */
  async function pickInvoicePrinters(el: TillApp, values: string[]): Promise<void> {
    await openDeviceSheet(el);
    const row = () =>
      deviceSheet(el)!.shadowRoot!.querySelector<WtCombobox>(
        'wt-combobox[name="invoicePrinterId"]',
      )!;
    await vi.waitFor(() => expect(row()?.options.length).toBe(4));
    for (const value of values) {
      await chooseOption(row(), value);
      await flush(el, 6);
    }
  }

  it("a table's Invoice printer row on Pay's device sheet, an A4 printer then a receipt printer", async () => {
    const { el, api } = await openTablePay({
      ...onEquipment(),
      ...savedBill({ medium: "a4", pagePrinterId: "pp-office", deviceId: "till-dev" }),
    });
    await pickInvoicePrinters(el, ["pp-back", "p2"]);
    const body = (delivery: unknown) => [
      "wo-4",
      {
        expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        revision: 7,
        invoiceType: "F1",
        recipient: {
          taxId: "12345678Z",
          legalName: "Example Guest",
          address: "1 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
        delivery,
      },
      { signal: expect.any(AbortSignal) },
    ];
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls).toEqual([
      body({ medium: "a4", pagePrinterId: "pp-back" }),
      body({ medium: "receipt", printerId: "p2" }),
    ]);
  });

  it("the Counter's Invoice printer row on Pay's device sheet, after Use full invoice from Pay", async () => {
    const { el, api } = await retrievedCounterOrder(expectedEdit, onEquipment());
    await openCounterPay(el);
    const form = await openPayInvoice(el);
    await fill(form, { ...SPANISH_CUSTOMER, delivery: "a4" });
    await useFullInvoice(el, form);
    vi.mocked(api.setOrderInvoiceChoice).mockResolvedValue({ revision: 5 });
    await pickInvoicePrinters(el, ["p2"]);
    const recipient = {
      taxId: "12345678Z",
      legalName: "Example Guest",
      address: "1 Main Street, 28013 Madrid, Madrid",
      countryCode: "ES",
    };
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls).toEqual([
      [
        "wo-1",
        {
          revision: 3,
          invoiceType: "F1",
          recipient,
          delivery: { medium: "a4", pagePrinterId: "pp-office" },
          expectedEdit,
        },
      ],
      [
        "wo-1",
        {
          revision: 4,
          invoiceType: "F1",
          recipient,
          delivery: { medium: "receipt", printerId: "p2" },
          expectedEdit,
        },
        { signal: expect.any(AbortSignal) },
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

  it("a payment's choice goes under basket", async () => {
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
