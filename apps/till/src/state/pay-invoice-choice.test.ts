import { describe, expect, it } from "vitest";
import { payInvoiceOf } from "./pay-invoice-choice.js";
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
    ).toEqual({ by: "print", printer: "Upstairs" });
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
      ["an A4 invoice printer", office, "Office"],
      ["a receipt invoice printer", bar, "Bar"],
      ["no invoice printer, by its receipt printer", null, "Counter"],
    ] as const)("names this device's printer: %s", (_name, invoice, printer) => {
      expect(payInvoiceOf(elsewhere, here(invoice), balanceOf(), null)?.delivery).toEqual({
        by: "print",
        printer,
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
      ).toEqual({ by: "print", printer: "Upstairs" });
    });

    it("names a receipt printer this device saved, and its own receipt printer for one it is not offered", () => {
      const receipt = (printerId: string) => ({
        ...guest,
        delivery: { medium: "receipt", printerId, deviceId: "till" } as const,
      });
      expect(payInvoiceOf(receipt("p-bar"), here(office), balanceOf(), null)?.delivery).toEqual({
        by: "print",
        printer: "Bar",
      });
      expect(payInvoiceOf(receipt("p-gone"), here(office), balanceOf(), null)?.delivery).toEqual({
        by: "print",
        printer: "Counter",
      });
    });

    it.each([
      [
        "switched off",
        [roleOf("invoice", office, [office, { ...bar, available: false }])],
        "p-bar",
      ],
      ["listed only for ordinary receipts", [], "p-side"],
    ] as const)(
      "names its own receipt printer for a receipt printer this device saved that is %s",
      (_why, invoiceRoles, printerId) => {
        const side = equipmentItem("p-side", "Side", { kind: "receipt" });
        const equipment = {
          deviceId: "till",
          roles: [
            ...(invoiceRoles.length > 0 ? invoiceRoles : [roleOf("invoice", office, [office])]),
            roleOf("receipt", counter, [counter, side]),
          ],
        };
        const saved = {
          ...guest,
          delivery: { medium: "receipt", printerId, deviceId: "till" } as const,
        };
        expect(payInvoiceOf(saved, equipment, balanceOf(), null)?.delivery).toEqual({
          by: "print",
          printer: "Counter",
        });
      },
    );

    it("names a receipt printer this device saved when it is its own receipt or invoice printer", () => {
      const receipt = (printerId: string) => ({
        ...guest,
        delivery: { medium: "receipt", printerId, deviceId: "till" } as const,
      });
      expect(payInvoiceOf(receipt("p-counter"), here(office), balanceOf(), null)?.delivery).toEqual(
        { by: "print", printer: "Counter" },
      );
      const ownBar = {
        deviceId: "till",
        roles: [roleOf("invoice", bar, []), roleOf("receipt", counter, [counter])],
      };
      expect(payInvoiceOf(receipt("p-bar"), ownBar, balanceOf(), null)?.delivery).toEqual({
        by: "print",
        printer: "Bar",
      });
    });
  });
});
