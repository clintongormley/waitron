import { describe, expect, it } from "vitest";
import { decimal } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import { stillOwed } from "./bill-state.js";
import { footPayAmount } from "./foot-amounts.js";
import { owesPayment } from "./paid-payment.js";

/** A printed €72.00 bill whose receipt took `advance` of deposits off, as the party bills read
 * sends it. */
function printedWithAdvance(advance: string, owed: string): PartyBill {
  return {
    dining: "eat_in",
    diningChoice: "none",
    discounts: [],
    workingOrderId: "wo-1",
    revision: 3,
    invoiceType: "F2",
    recipient: null,
    partyId: "p1",
    label: null,
    billNumber: 1,
    billName: null,
    status: "placed",
    total: "72.00",
    outstanding: owed,
    hasPayments: true,
    receiptAvailable: true,
    invoiceNumber: "A/2",
    correctives: [],
    amountDue: owed,
    advancesPaid: advance,
  };
}

describe("a printed bill with a €20.00 deposit taken off its receipt", () => {
  const bill = printedWithAdvance("20.00", "52.00");

  it("control: the same bill with its 20.00 paid in part on the table's receipt still owes 52.00", () => {
    expect(stillOwed({ ...bill, amountDue: "72.00", advancesPaid: undefined })).toBe("52.00");
  });

  it("still owes 52.00, not the deposit taken off twice (Record unpaid departure's amount)", () => {
    expect(stillOwed(bill)).toBe("52.00");
  });

  it("Pay, and the bill chip that shows Pay's amount, read 52.00", () => {
    expect(footPayAmount(bill, decimal("72.00"), [])).toBe("52.00");
  });
});

describe("a printed bill with a €50.00 deposit, over half of it, taken off its receipt", () => {
  const bill = printedWithAdvance("50.00", "22.00");

  it("still owes 22.00, not below zero", () => {
    expect(stillOwed(bill)).toBe("22.00");
  });

  it("Pay reads 22.00, and the bill is still one to pay", () => {
    expect(footPayAmount(bill, decimal("72.00"), [])).toBe("22.00");
    expect(owesPayment(bill)).toBe(true);
  });

  it("with €10.00 then paid on its own receipt, still owes 12.00", () => {
    expect(stillOwed({ ...bill, outstanding: "12.00" })).toBe("12.00");
  });
});
