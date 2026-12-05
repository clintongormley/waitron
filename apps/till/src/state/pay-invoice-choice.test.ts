import { describe, expect, it } from "vitest";
import { payInvoiceChoiceFor, payInvoiceOf, paySavedInvoice } from "./pay-invoice-choice.js";
import { balanceOf, equipmentItem, paymentOf, roleOf } from "../../test/bill-pay-app.js";

const office = equipmentItem("pp-office", "Office", { kind: "a4" });
const upstairs = equipmentItem("pp-up", "Upstairs", { kind: "a4" });
const equipment = { roles: [roleOf("invoice", office, [office, upstairs])] };
const guest = { legalName: "Example Guest" };

describe("Pay's saved full invoice line", () => {
  it("names an A4 printer the device may choose but has not", () => {
    expect(
      payInvoiceOf(
        { ...guest, delivery: { medium: "a4", pagePrinterId: "pp-up" } },
        equipment,
        balanceOf(),
        null,
      )?.delivery,
    ).toEqual({ by: "print", printer: "Upstairs", printerId: "pp-up" });
  });

  it("says where an emailed one goes", () => {
    expect(
      payInvoiceOf(
        { ...guest, delivery: { medium: "email", recipient: "guest@example.test" } },
        null,
        balanceOf(),
        null,
      )?.delivery,
    ).toEqual({ by: "email", address: "guest@example.test" });
  });

  it("shows no delivery for none, or receipt paper with no receipt printer", () => {
    expect(payInvoiceOf(guest, equipment, balanceOf(), null)?.delivery).toBeNull();
    expect(
      payInvoiceOf({ ...guest, delivery: { medium: "receipt" } }, equipment, balanceOf(), null)
        ?.delivery,
    ).toBeNull();
  });

  it("offers Receipt instead beside an advance, but not before the balance is read", () => {
    const advance = paymentOf({ hasTicket: true });
    expect(
      payInvoiceOf(guest, null, balanceOf({ payments: [advance] }), "3000.00")?.receiptAllowed,
    ).toBe(true);
    expect(
      payInvoiceOf(guest, null, balanceOf({ payments: [paymentOf({ state: "pending" })] }), null)
        ?.receiptAllowed,
    ).toBe(true);
    expect(payInvoiceOf(guest, null, null, null)?.receiptAllowed).toBe(false);
    expect(
      payInvoiceOf(guest, null, balanceOf({ total: "3000.00" }), "3000.00")?.receiptAllowed,
    ).toBe(true);
  });

  it("is absent with no full invoice saved", () => {
    expect(payInvoiceOf(null, equipment, balanceOf(), null)).toBeNull();
  });

  describe("saved on another device", () => {
    const bar = equipmentItem("p-bar", "Bar", { kind: "receipt" });
    const counter = equipmentItem("p-counter", "Counter", { kind: "receipt" });
    const elsewhere = {
      ...guest,
      delivery: { medium: "a4", pagePrinterId: "pp-up", deviceId: "phone" },
    } as const;
    const here = (invoice: typeof office | null) => ({
      deviceId: "till",
      roles: [
        roleOf("invoice", invoice, [office, upstairs, bar]),
        roleOf("receipt", counter, [counter]),
      ],
    });

    it.each([
      ["an A4 invoice printer", office, "Office", "pp-office"],
      ["a receipt invoice printer", bar, "Bar", "p-bar"],
      ["no invoice printer, by its receipt printer", null, "Counter", "p-counter"],
    ] as const)("names this device's printer: %s", (_name, invoice, printer, printerId) => {
      expect(payInvoiceOf(elsewhere, here(invoice), balanceOf(), null)?.delivery).toEqual({
        by: "print",
        printer,
        printerId,
      });
    });

    it("names the saved printer when this device saved it", () => {
      expect(
        payInvoiceOf(
          { ...elsewhere, delivery: { ...elsewhere.delivery, deviceId: "till" } },
          here(office),
          balanceOf(),
          null,
        )?.delivery,
      ).toEqual({ by: "print", printer: "Upstairs", printerId: "pp-up" });
    });

    it("names a receipt printer this device saved, and its own receipt printer for one it is not offered", () => {
      const receipt = (printerId: string) => ({
        ...guest,
        delivery: { medium: "receipt", printerId, deviceId: "till" } as const,
      });
      expect(payInvoiceOf(receipt("p-bar"), here(office), balanceOf(), null)?.delivery).toEqual({
        by: "print",
        printer: "Bar",
        printerId: "p-bar",
      });
      expect(payInvoiceOf(receipt("p-gone"), here(office), balanceOf(), null)?.delivery).toEqual({
        by: "print",
        printer: "Counter",
        printerId: "p-counter",
      });
    });

    const savedHere = (printerId: string) => ({
      ...guest,
      delivery: { medium: "receipt", printerId, deviceId: "till" } as const,
    });

    it("names its own receipt printer for a receipt printer this device saved that is listed only for ordinary receipts", () => {
      const side = equipmentItem("p-side", "Side", { kind: "receipt" });
      const equipment = {
        deviceId: "till",
        roles: [roleOf("invoice", office, [office]), roleOf("receipt", counter, [counter, side])],
      };
      expect(payInvoiceOf(savedHere("p-side"), equipment, balanceOf(), null)?.delivery).toEqual({
        by: "print",
        printer: "Counter",
        printerId: "p-counter",
      });
    });

    it("names its own receipt printer for a receipt printer this device saved that is switched off and so no longer listed for its invoices", () => {
      const equipment = {
        deviceId: "till",
        roles: [
          roleOf("invoice", office, [office]),
          { ...roleOf("receipt", counter, [counter]), default: { ...bar, available: false } },
        ],
      };
      expect(payInvoiceOf(savedHere("p-bar"), equipment, balanceOf(), null)?.delivery).toEqual({
        by: "print",
        printer: "Counter",
        printerId: "p-counter",
      });
    });

    it("names its own receipt printer for its own invoice printer, saved here, while that is switched off", () => {
      const equipment = {
        deviceId: "till",
        roles: [
          roleOf("invoice", { ...bar, available: false }, []),
          roleOf("receipt", counter, [counter]),
        ],
      };
      expect(payInvoiceOf(savedHere("p-bar"), equipment, balanceOf(), null)?.delivery).toEqual({
        by: "print",
        printer: "Counter",
        printerId: "p-counter",
      });
    });

    it("names no receipt printer when this device may not print receipts", () => {
      const equipment = {
        deviceId: "till",
        roles: [roleOf("invoice", office, [office, bar]), roleOf("receipt", counter, [counter])],
      };
      const plain = { ...guest, delivery: { medium: "receipt", deviceId: "till" } as const };
      for (const saved of [savedHere("p-bar"), savedHere("p-counter"), plain])
        expect(payInvoiceOf(saved, equipment, balanceOf(), null, false)?.delivery).toBeNull();
      const ownBar = {
        deviceId: "till",
        roles: [roleOf("invoice", bar, []), roleOf("receipt", counter, [counter])],
      };
      expect(payInvoiceOf(elsewhere, ownBar, balanceOf(), null, false)?.delivery).toBeNull();
      expect(payInvoiceOf(elsewhere, here(office), balanceOf(), null, false)?.delivery).toEqual({
        by: "print",
        printer: "Office",
        printerId: "pp-office",
      });
    });

    it("passes on whether this device may print receipts from the facts Pay reads", () => {
      const stored = {
        orderId: "wo-4",
        invoiceType: "F1",
        recipient: {
          taxId: "B12345678",
          legalName: guest.legalName,
          address: "1 Example Street",
          countryCode: "ES",
        },
        invoiceDelivery: { medium: "receipt", printerId: "p-bar", deviceId: "till" },
      } as const;
      const facts = (printsReceipts: boolean) => ({
        fullInvoices: true,
        bills: [],
        partyOpen: false,
        counterOrderId: "wo-4",
        chosen: undefined,
        stored,
        equipment: here(office),
        limit: null,
        printsReceipts,
      });
      const open = {
        surface: "counter",
        billId: "wo-4",
        visit: 1,
        counterPayPanel: true,
        balance: balanceOf(),
      } as const;
      expect(payInvoiceChoiceFor(open, facts(true)).invoice?.delivery).toEqual({
        by: "print",
        printer: "Bar",
        printerId: "p-bar",
      });
      expect(payInvoiceChoiceFor(open, facts(false)).invoice?.delivery).toBeNull();
    });

    it("names a receipt printer this device saved when it is its own receipt or invoice printer", () => {
      const receipt = (printerId: string) => ({
        ...guest,
        delivery: { medium: "receipt", printerId, deviceId: "till" } as const,
      });
      expect(payInvoiceOf(receipt("p-counter"), here(office), balanceOf(), null)?.delivery).toEqual(
        { by: "print", printer: "Counter", printerId: "p-counter" },
      );
      const ownBar = {
        deviceId: "till",
        roles: [roleOf("invoice", bar, []), roleOf("receipt", counter, [counter])],
      };
      expect(payInvoiceOf(receipt("p-bar"), ownBar, balanceOf(), null)?.delivery).toEqual({
        by: "print",
        printer: "Bar",
        printerId: "p-bar",
      });
    });
  });
});

describe("Pay's Full invoice instead on the Counter", () => {
  const facts = {
    fullInvoices: true,
    printsReceipts: true,
    bills: [],
    partyOpen: false,
    counterOrderId: "wo-1",
    chosen: undefined,
    stored: undefined,
    equipment: null,
    limit: null,
  };
  const open = (total: string | null) => ({
    surface: "counter" as const,
    billId: "wo-1",
    visit: 1,
    counterPayPanel: true,
    balance: total === null ? null : balanceOf({ workingOrderId: "wo-1", total }),
  });

  it("is offered on a bill above 0.00, and not on one that comes to nothing", () => {
    expect(payInvoiceChoiceFor(open("0.01"), facts).offered).toBe(true);
    expect(payInvoiceChoiceFor(open("0.00"), facts).offered).toBe(false);
  });

  it("is offered before the bill's balance is read", () => {
    expect(payInvoiceChoiceFor(open(null), facts).offered).toBe(true);
  });

  it("hands over the bill's saved full invoice where Pay opens without the Counter's panel", () => {
    const stored = {
      orderId: "wo-1",
      invoiceType: "F1" as const,
      recipient: {
        taxId: "B12345678",
        legalName: "Acme SL",
        address: "1 Main Street",
        countryCode: "ES",
      },
      invoiceDelivery: { medium: "email" as const, recipient: "acme@example.es" },
    };
    const opened = { ...open("30.00"), counterPayPanel: false };
    expect(payInvoiceChoiceFor(opened, { ...facts, stored })).toEqual({
      offered: false,
      invoice: null,
    });
    expect(paySavedInvoice(opened, { ...facts, stored })).toEqual({
      name: "Acme SL",
      delivery: { by: "email", address: "acme@example.es" },
      receiptAllowed: true,
    });
    expect(paySavedInvoice(opened, facts)).toBeNull();
  });

  it("leaves a full invoice saved on a bill at 0.00 on show, with Receipt instead", () => {
    const stored = {
      orderId: "wo-1",
      invoiceType: "F1" as const,
      recipient: {
        taxId: "12345678Z",
        legalName: "Example Guest",
        address: "1 Main Street",
        countryCode: "ES",
      },
    };
    for (const total of ["30.00", "0.00"])
      expect(payInvoiceChoiceFor(open(total), { ...facts, stored })).toEqual({
        offered: true,
        invoice: { name: "Example Guest", delivery: null, receiptAllowed: true },
      });
  });
});

describe("Pay's Full invoice instead on a printed bill", () => {
  const facts = {
    fullInvoices: true,
    printsReceipts: true,
    bills: [],
    partyOpen: false,
    counterOrderId: "wo-other",
    chosen: undefined,
    stored: undefined,
    equipment: null,
    limit: null,
  };
  const printed = (surface: "table" | "counter", saleId?: string) => ({
    surface,
    billId: "wo-1",
    visit: 1,
    printed: true,
    balance: balanceOf({ workingOrderId: "wo-1", ...(saleId === undefined ? {} : { saleId }) }),
  });

  it("opens the receipt of a found bill left unpaid", () => {
    const found = { ...printed("counter", "s-1"), found: { expectedEdit: null } };
    expect(payInvoiceChoiceFor(found, facts).receiptSaleId).toBe("s-1");
  });

  it("is not offered while the balance names no sale, once its receipt was made a full invoice, nor on a printed full invoice", () => {
    expect(payInvoiceChoiceFor(printed("table"), facts).offered).toBe(false);
    const swapped = {
      ...printed("table", "s-1"),
      balance: balanceOf({ saleId: "s-1", reissued: true }),
    };
    expect(payInvoiceChoiceFor(swapped, facts).offered).toBe(false);
    const invoice = {
      invoiceType: "F1" as const,
      recipient: {
        taxId: "12345678Z",
        legalName: "Acme SL",
        address: "1 Main Street",
        countryCode: "ES",
      },
    };
    const found = { ...printed("counter", "s-1"), found: { expectedEdit: null, invoice } };
    expect(payInvoiceChoiceFor(found, facts).offered).toBe(false);
  });
});
