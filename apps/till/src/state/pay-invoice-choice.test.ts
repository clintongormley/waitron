import { describe, expect, it } from "vitest";
import { payInvoiceOf, storedAsReceipt } from "./pay-invoice-choice.js";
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
});

it("drops the customer and delivery from a stored choice set to a receipt", () => {
  expect(
    storedAsReceipt({
      orderId: "wo-1",
      invoiceType: "F1" as "F1" | "F2",
      recipient: { legalName: "Example Guest" },
      invoiceDelivery: { medium: "receipt" },
      invoiced: true,
    }),
  ).toEqual({ orderId: "wo-1", invoiceType: "F2", invoiced: true });
});
