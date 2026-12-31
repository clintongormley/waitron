import { describe, expect, it } from "vitest";
import { decimal } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import type { OrderLine } from "./working-order.js";
import { openBillTotal } from "./bill-total.js";
import {
  afterLeaving,
  footPayAmount,
  stillToPayShows,
  tableStillToPay,
  unsentAdds,
  unsentLines,
  withLeftUnsent,
} from "./foot-amounts.js";
import { owesPayment } from "./paid-payment.js";

function bill(over: Partial<PartyBill>): PartyBill {
  return {
    dining: "eat_in",
    diningChoice: "none",
    discounts: [],
    workingOrderId: "wo-1",
    revision: 7,
    invoiceType: "F2",
    recipient: null,
    partyId: "v1",
    label: null,
    billNumber: 1,
    billName: null,
    status: "open",
    total: "10.00",
    outstanding: "10.00",
    hasPayments: false,
    receiptAvailable: false,
    ...over,
  };
}

const dish = (name: string, unitPrice: string, over: Partial<OrderLine> = {}): OrderLine => ({
  product: { id: name, name, unitPrice, pricingUnit: "each", category: null, allergens: null },
  quantity: "1",
  ...over,
});

const beer = dish("beer", "3.00", {
  quantity: "2",
  extras: [{ listId: "extras", productId: "sauce", name: "Sauce", quantity: 1, price: "0.25" }],
});

describe("Pay's amount in the order foot", () => {
  it("adds an open bill's unsent dishes to what was sent", () => {
    const shown = bill({ total: "8.90", outstanding: "8.90" });
    expect(footPayAmount(shown, decimal("8.90"), [beer])).toBe("15.40");
    expect(footPayAmount(shown, decimal("8.90"), [])).toBe("8.90");
  });

  it("takes the box's figure for an open bill, not the lines' sum", () => {
    const shown = bill({ total: "8.00", outstanding: "8.00", revision: 7 });
    expect(footPayAmount(shown, openBillTotal(decimal("10.00"), shown), [])).toBe("8.00");
  });

  it("counts a bill not yet read from its lines and unsent dishes", () => {
    expect(footPayAmount(undefined, decimal("0"), [beer])).toBe("6.50");
  });

  it("takes an open part-paid bill's outstanding, plus its unsent dishes", () => {
    const shown = bill({ total: "20.00", outstanding: "12.00", hasPayments: true });
    expect(footPayAmount(shown, decimal("20.00"), [beer])).toBe("18.50");
  });

  it("takes a printed part-paid bill's amount still owed", () => {
    const shown = bill({
      status: "placed",
      total: "20.00",
      outstanding: "5.00",
      amountDue: "20.00",
      stillOwed: "5.00",
      hasPayments: true,
    });
    expect(footPayAmount(shown, decimal("20.00"), [])).toBe("5.00");
  });

  it("takes a corrected printed bill's still-owed figure as the box sends it", () => {
    const shown = bill({
      status: "placed",
      total: "20.00",
      outstanding: "20.00",
      amountDue: "14.00",
      stillOwed: "14.00",
    });
    expect(footPayAmount(shown, decimal("20.00"), [])).toBe("14.00");
  });

  it("prices an unsent set-menu dish at its menu's price for the dish when no set-menu bill is drawn", () => {
    const hake = dish("hake", "9.00", { setMenuId: "daily" });
    const shown = bill({ total: "28.00", outstanding: "28.00" });
    expect(footPayAmount(shown, decimal("28.00"), [hake])).toBe("28.00");
    const priced = { ...hake, product: { ...hake.product, productPrices: { hake: "5.00" } } };
    expect(footPayAmount(shown, decimal("28.00"), [priced])).toBe("33.00");
  });

  // One set menu sent at 28.00 and a second, unsent, that the set-menu bill prices at 30.00.
  const second = dish("daily", "0.00", { setMenuId: "daily" });

  it("takes the set-menu bill's figure in place of the saved total and the unsent dishes", () => {
    const shown = bill({ total: "28.00", outstanding: "28.00" });
    expect(footPayAmount(shown, decimal("28.00"), [second], "58.00")).toBe("58.00");
  });

  it("takes the set-menu bill's figure less what an open bill paid in part has received", () => {
    const shown = bill({ total: "28.00", outstanding: "8.00", hasPayments: true });
    expect(footPayAmount(shown, decimal("28.00"), [second], "58.00")).toBe("38.00");
  });

  it("takes the box's quote, its whole-bill 10% counted on the unsent beers, less what is paid", () => {
    // €45.00 sent, 10% off: €40.50; €6.50 of beers added, 10% off the €51.50: €46.35.
    const shown = bill({ total: "40.50", outstanding: "30.50", hasPayments: true });
    expect(footPayAmount(shown, decimal("40.50"), [beer], "46.35")).toBe("36.35");
  });

  it("takes a printed bill's still-owed figure as the box sends it; the set-menu quote adds nothing with no unsent dishes", () => {
    const shown = bill({
      status: "placed",
      total: "28.00",
      outstanding: "18.00",
      amountDue: "28.00",
      stillOwed: "18.00",
      hasPayments: true,
    });
    expect(footPayAmount(shown, decimal("28.00"), [], "28.00")).toBe("18.00");
  });

  /** A printed €72.00 bill whose receipt took a deposit off, which the box sends as owing `owed`. */
  const printedWithAdvance = (owed: string) =>
    bill({
      status: "placed",
      total: "72.00",
      outstanding: owed,
      hasPayments: true,
      receiptAvailable: true,
      invoiceNumber: "A/2",
      correctives: [],
      amountDue: owed,
      stillOwed: owed,
    });

  it("on a printed bill with a €20.00 deposit taken off its receipt, Pay, and the bill chip that shows Pay's amount, read 52.00", () => {
    expect(footPayAmount(printedWithAdvance("52.00"), decimal("72.00"), [])).toBe("52.00");
  });

  it("on a printed bill with a €50.00 deposit, over half of it, taken off its receipt, Pay reads 22.00, and the bill is still one to pay", () => {
    const printed = printedWithAdvance("22.00");
    expect(footPayAmount(printed, decimal("72.00"), [])).toBe("22.00");
    expect(owesPayment(printed)).toBe(true);
  });
});

describe("which unsent dishes count", () => {
  it("counts this device's draft while no colleague holds one", () => {
    expect(unsentLines([beer], [])).toEqual([beer]);
    expect(unsentLines(null, [])).toEqual([]);
  });

  it("counts a colleague's draft instead of this device's locked copy", () => {
    const hake = dish("hake", "9.00");
    expect(unsentLines([beer], [{ lines: [hake] }, { lines: [beer] }])).toEqual([hake, beer]);
  });
});

describe("Still to pay at this table", () => {
  const first = bill({ workingOrderId: "wo-1", total: "10.00", outstanding: "10.00" });
  const second = bill({
    workingOrderId: "wo-2",
    billNumber: 2,
    total: "5.00",
    outstanding: "5.00",
  });
  const paid = bill({ ...second, status: "settled", outstanding: "0.00" });

  it("adds the shown bill's unsent dishes to what the table's bills still owe", () => {
    const shown = bill({ total: "8.90", outstanding: "8.90" });
    const others = [
      bill({ workingOrderId: "wo-2", billNumber: 2, total: "21.10", outstanding: "21.10" }),
    ];
    const pay = (unsent: OrderLine[]) => footPayAmount(shown, decimal("8.90"), unsent);
    expect(tableStillToPay([shown, ...others], "wo-1", pay([beer]))).toBe("36.50");
    expect(tableStillToPay([shown, ...others], "wo-1", pay([]))).toBe("30.00");
  });

  it("adds what the set-menu bill's figure holds beyond the saved total", () => {
    const shown = bill({ total: "28.00", outstanding: "8.00", hasPayments: true });
    const unsent = [dish("daily", "0.00", { setMenuId: "daily" })];
    const pay = footPayAmount(shown, decimal("28.00"), unsent, "58.00");
    expect(tableStillToPay([shown, second], "wo-1", pay)).toBe("43.00");
  });

  it("counts a corrected bill at what its invoice still owes, as Pay does", () => {
    const corrected = bill({
      status: "placed",
      total: "18.00",
      outstanding: "18.00",
      amountDue: "15.80",
      stillOwed: "15.80",
    });
    const pay = footPayAmount(corrected, decimal("18.00"), []);
    expect(pay).toBe("15.80");
    expect(tableStillToPay([corrected, second], "wo-1", pay)).toBe("20.80");
    expect(tableStillToPay([corrected, second], "wo-2", "5.00")).toBe("20.80");
  });

  it("leaves out bills the floor's figure leaves out: left unpaid, settled or abandoned", () => {
    const left = bill({ ...second, workingOrderId: "wo-3", leftUnpaid: true });
    const gone = bill({ ...second, workingOrderId: "wo-4", status: "abandoned" });
    expect(tableStillToPay([first, paid, left, gone], "wo-1", "10.00")).toBe("10.00");
  });

  it("counts a closed bill a refund left owing, shown or not", () => {
    const refunded = bill({
      ...second,
      workingOrderId: "wo-3",
      status: "settled",
      total: "120.00",
      outstanding: "5.00",
      hasPayments: true,
    });
    expect(tableStillToPay([first, second, refunded], "wo-1", "10.00")).toBe("20.00");
    expect(tableStillToPay([first, second, refunded], "wo-3", "5.00")).toBe("20.00");
    expect(stillToPayShows([first, refunded], "wo-1", "10.00")).toBe(true);
    expect(stillToPayShows([first, refunded], "wo-3", "5.00")).toBe(true);
  });

  it.each<[string, Partial<PartyBill>]>([
    ["closed as a deferred payment", { deferred: true }],
    ["closed and left unpaid", { leftUnpaid: true }],
  ])("leaves out a bill %s", (_, over) => {
    const closed = bill({ ...second, status: "settled", ...over });
    expect(tableStillToPay([first, closed], "wo-1", "10.00")).toBe("10.00");
    expect(tableStillToPay([first, closed], "wo-2", "5.00")).toBe("10.00");
    expect(stillToPayShows([first, closed], "wo-1", "10.00")).toBe(false);
  });

  it("counts a new bill not yet in the bills read by what Pay shows", () => {
    expect(tableStillToPay([first, second], undefined, "6.50")).toBe("21.50");
  });

  it("counts another bill corrected below what it received as owing nothing", () => {
    const over = bill({
      ...second,
      status: "placed",
      total: "20.00",
      outstanding: "5.00",
      amountDue: "10.00",
      stillOwed: "-5.00",
      hasPayments: true,
    });
    expect(tableStillToPay([first, over], "wo-1", "10.00")).toBe("10.00");
    expect(stillToPayShows([first, over], "wo-1", "10.00")).toBe(false);
  });

  it("counts the shown bill corrected below what it received as owing nothing", () => {
    const over = bill({
      workingOrderId: "wo-3",
      billNumber: 3,
      status: "placed",
      total: "20.00",
      outstanding: "5.00",
      amountDue: "10.00",
      stillOwed: "-5.00",
      hasPayments: true,
    });
    const pay = footPayAmount(over, decimal("20.00"), []);
    expect(pay).toBe("-5.00");
    expect(tableStillToPay([first, second, over], "wo-3", pay)).toBe("15.00");
    expect(stillToPayShows([first, second, over], "wo-3", pay)).toBe(true);
    expect(stillToPayShows([first, over], "wo-3", pay)).toBe(false);
  });

  it("leaves out the shown bill when the floor's figure leaves it out", () => {
    const left = bill({ ...first, leftUnpaid: true });
    const settled = bill({ ...first, status: "settled", outstanding: "0.00" });
    for (const shown of [left, settled]) {
      expect(tableStillToPay([shown, second], "wo-1", "10.00")).toBe("5.00");
      expect(stillToPayShows([shown, second], "wo-1", "10.00")).toBe(false);
    }
  });

  it("shows while two of the table's bills still owe money", () => {
    expect(stillToPayShows([first, second], "wo-1", "10.00")).toBe(true);
  });

  it("is hidden while only one bill owes money", () => {
    expect(stillToPayShows([first, paid], "wo-1", "10.00")).toBe(false);
    expect(stillToPayShows([first], "wo-1", "10.00")).toBe(false);
  });

  it("counts the shown bill by its unsent dishes", () => {
    const empty = bill({ workingOrderId: "wo-1", total: "0.00", outstanding: "0.00" });
    expect(stillToPayShows([empty, second], "wo-1", "0.00")).toBe(false);
    expect(stillToPayShows([empty, second], "wo-1", "6.50")).toBe(true);
  });

  it("counts a new bill not yet in the bills read by what Pay shows", () => {
    expect(stillToPayShows([second], undefined, "6.50")).toBe(true);
    expect(stillToPayShows([second], undefined, "0.00")).toBe(false);
  });

  it("leaves out a bill recorded as left unpaid", () => {
    const left = bill({ ...second, leftUnpaid: true });
    expect(stillToPayShows([first, left], "wo-1", "10.00")).toBe(false);
  });

  it("counts what another bill's saved unsent dishes add", () => {
    const unsent = bill({ ...second, unsentAmount: "5.00" });
    expect(tableStillToPay([first, unsent], "wo-1", "10.00")).toBe("20.00");
    const over = bill({ ...second, outstanding: "0.00", overpaid: "2.00", unsentAmount: "5.00" });
    expect(tableStillToPay([first, over], "wo-1", "10.00")).toBe("15.00");
  });

  it("shows for a second bill holding only saved unsent dishes", () => {
    const empty = bill({ ...second, total: "0.00", outstanding: "0.00" });
    expect(stillToPayShows([first, empty], "wo-1", "10.00")).toBe(false);
    expect(stillToPayShows([first, { ...empty, unsentAmount: "5.00" }], "wo-1", "10.00")).toBe(
      true,
    );
  });

  it("keeps the bill left counting what Pay counted for its unsent dishes", () => {
    const adds = unsentAdds(first, decimal("10.00"), [beer], undefined);
    expect(adds).toBe("6.50");
    const bills = withLeftUnsent([first, second], "wo-1", adds);
    expect(bills).toEqual([{ ...first, unsentAmount: "6.50" }, second]);
    expect(tableStillToPay(bills, "wo-2", "5.00")).toBe(
      tableStillToPay([first, second], "wo-1", footPayAmount(first, decimal("10.00"), [beer])),
    );
  });

  it("clears the bill left's figure once Pay counts nothing unsent on it", () => {
    const bills = withLeftUnsent([{ ...first, unsentAmount: "5.00" }, second], "wo-1", "0.00");
    expect(bills[0]!.unsentAmount).toBeUndefined();
    expect(tableStillToPay(bills, "wo-2", "5.00")).toBe("15.00");
  });

  it("answers the same list when the bill left's figure is unchanged or unknown", () => {
    const listed = [{ ...first, unsentAmount: "5.00" }, second];
    expect(withLeftUnsent(listed, "wo-1", "5.00")).toBe(listed);
    expect(withLeftUnsent(listed, "wo-1", undefined)).toBe(listed);
    expect(withLeftUnsent(listed, "wo-9", "3.00")).toBe(listed);
    expect(withLeftUnsent(listed, undefined, "3.00")).toBe(listed);
    const none = [first, second];
    expect(withLeftUnsent(none, "wo-1", "0.00")).toBe(none);
  });

  it("reads the bills again after leaving a bill with unsent dishes, even at an unchanged figure", () => {
    const listed = [{ ...first, unsentAmount: "5.00" }, second];
    expect(afterLeaving(listed, { id: "wo-1", unsent: true }, "5.00")).toEqual({
      bills: listed,
      reread: true,
    });
    expect(afterLeaving(listed, { id: "wo-1", unsent: true }, undefined).reread).toBe(true);
  });

  it("reads the bills again after leaving a bill whose figure changed", () => {
    const left = afterLeaving(
      [{ ...first, unsentAmount: "5.00" }, second],
      { id: "wo-1", unsent: false },
      "0.00",
    );
    expect(left).toEqual({ bills: [first, second], reread: true });
  });

  it("reads nothing after a bill with nothing unsent, at a table of one bill, or with no bill left", () => {
    const listed = [{ ...first, unsentAmount: "5.00" }, second];
    expect(afterLeaving(listed, { id: "wo-1", unsent: false }, undefined)).toEqual({
      bills: listed,
      reread: false,
    });
    expect(afterLeaving([first], { id: "wo-1", unsent: true }, "6.50")).toEqual({
      bills: [{ ...first, unsentAmount: "6.50" }],
      reread: false,
    });
    expect(afterLeaving(listed, undefined, "0.00")).toEqual({ bills: listed, reread: false });
  });
});
