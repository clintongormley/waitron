import { afterEach, describe, expect, it } from "vitest";
import type { PartyBill } from "../api/floor-api.js";
import type { BillRefundView } from "../api/payments-api.js";
import { balanceOf, paymentOf } from "../../test/bill-pay-app.js";
import { setLocale, t } from "../i18n/t.js";
import { equipmentItem, roleOf } from "../../test/pay-equipment-fixtures.js";
import {
  billLabel,
  billLabelInText,
  billName,
  billToShow,
  canCloseRefundedZeroBill,
  emptyOpenBill,
  finishBlocker,
  issuedTableBill,
  leftToPay,
  mayClosePaid,
  paidOpenBill,
  paymentsHoldMoney,
  printBillOffered,
  refundNeed,
  refundNeedsApproval,
  shownBills,
  stillOwed,
  stillToPay,
} from "./bill-state.js";
import { nextPaidBill, owesPayment } from "./paid-payment.js";

afterEach(() => setLocale("en"));

function bill(over: Partial<PartyBill>): PartyBill {
  return {
    dining: "eat_in",
    diningChoice: "none",
    discounts: [],
    workingOrderId: "wo-1",
    revision: 0,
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

describe("A803 bill names", () => {
  it("an unnamed bill reads «{party} · Bill {n}» with its stored number", () => {
    expect(billName("Ana", bill({ billNumber: 3 }))).toBe("Ana · Bill 3");
  });

  it("a named one adds « · {name}»", () => {
    expect(billName("Ana", bill({ billNumber: 2, billName: "Clint" }))).toBe(
      "Ana · Bill 2 · Clint",
    );
  });

  it("an unnumbered bill, a fault in Waitron, reads «{party} · Bill» and never prints null", () => {
    expect(billName("Ana", bill({ billNumber: null }))).toBe("Ana · Bill");
    expect(billName("Ana", bill({ billNumber: null, billName: "Clint" }))).toBe(
      "Ana · Bill · Clint",
    );
    setLocale("es");
    expect(billName("Ana", bill({ billNumber: null }))).not.toContain("null");
    expect(billName("Ana", bill({ billNumber: null }))).not.toContain("{n}");
  });

  it.each([
    ["en", "Bill"],
    ["es", "Cuenta"],
  ])("in %s, a slot's spelling inside a party or bill name is printed as typed", (locale, word) => {
    setLocale(locale);
    expect(billName("Team {name}", bill({ billNumber: 2, billName: "Clint" }))).toBe(
      `Team {name} · ${word} 2 · Clint`,
    );
    expect(billName("Ana", bill({ billNumber: 2, billName: "{party} {n} {name}" }))).toBe(
      `Ana · ${word} 2 · {party} {n} {name}`,
    );
    expect(billName("{n}", bill({ billNumber: null, billName: "{party}" }))).toBe(
      `{n} · ${word} · {party}`,
    );
  });

  it.each([
    "table.bill_of",
    "table.bill_of_named",
    "table.bill_of_unnumbered",
    "table.bill_of_unnumbered_named",
    "floor.unsent_bill_unnumbered",
  ] as const)("%s has its own Spanish words and the same slots as the English", (key) => {
    const slots = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(([slot]) => slot).sort();
    expect(t(key, "es")).not.toBe(t(key, "en"));
    expect(slots(t(key, "es"))).toEqual(slots(t(key, "en")));
  });

  it("shownBills leaves out abandoned bills and sorts the rest by number", () => {
    const shown = shownBills([
      bill({ workingOrderId: "wo-c", billNumber: 3 }),
      bill({ workingOrderId: "wo-gone", billNumber: null, status: "abandoned" }),
      bill({ workingOrderId: "wo-fault", billNumber: null }),
      bill({ workingOrderId: "wo-a", billNumber: 1, status: "settled" }),
      bill({ workingOrderId: "wo-b", billNumber: 2 }),
    ]);
    expect(shown.map((row) => row.workingOrderId)).toEqual(["wo-a", "wo-b", "wo-c", "wo-fault"]);
  });

  it("shownBills breaks a tie of numbers by bill id", () => {
    const shown = shownBills([
      bill({ workingOrderId: "wo-z", billNumber: 2 }),
      bill({ workingOrderId: "wo-y", billNumber: 2 }),
    ]);
    expect(shown.map((row) => row.workingOrderId)).toEqual(["wo-y", "wo-z"]);
  });
});

describe("A803 billLabel", () => {
  it.each([
    ["en", "Bill 2", "Bill 2 · Clint", "Bill", "Bill · Clint"],
    ["es", "Cuenta 2", "Cuenta 2 · Clint", "Cuenta", "Cuenta · Clint"],
  ])(
    "in %s, names a bill by its number, then its name, or by the word alone with no number",
    (locale, numbered, named, unnumbered, unnumberedNamed) => {
      setLocale(locale);
      expect(billLabel(bill({ billNumber: 2 }))).toBe(numbered);
      expect(billLabel(bill({ billNumber: 2, billName: "Clint" }))).toBe(named);
      expect(billLabel(bill({ billNumber: null }))).toBe(unnumbered);
      expect(billLabel(bill({ billNumber: null, billName: "Clint" }))).toBe(unnumberedNamed);
    },
  );
});

describe("billLabelInText", () => {
  it.each([
    ["Cuenta 2 · Clint", "cuenta 2 · Clint"],
    ["Bill · Ana", "bill · Ana"],
    ["", ""],
  ])("lower-cases only the first letter of %j", (label, inText) => {
    expect(billLabelInText(label)).toBe(inText);
  });
});

describe("billToShow", () => {
  const one = bill({
    workingOrderId: "wo-1",
    billNumber: 1,
    status: "settled",
    outstanding: "0.00",
  });
  const two = bill({ workingOrderId: "wo-2", billNumber: 2, status: "placed" });
  const three = bill({ workingOrderId: "wo-3", billNumber: 3 });
  const dropped = bill({ workingOrderId: "wo-0", billNumber: null, status: "abandoned" });
  // Read in an order that is not the number order, so a pick by position would differ.
  const read = [three, dropped, two, one];

  it("keeps the bill on screen while the read still holds it, paid or not", () => {
    expect(billToShow("wo-3", read)).toBe("wo-3");
    expect(billToShow("wo-1", read)).toBe("wo-1");
  });

  it("else takes the lowest-numbered bill still owing, skipping a paid Bill 1", () => {
    expect(billToShow("wo-9", read)).toBe("wo-2");
    expect(billToShow(undefined, read)).toBe("wo-2");
    const owes = { ...three, status: "settled" as const, outstanding: "5.00" };
    expect(billToShow(undefined, [{ ...one, outstanding: "5.00" }, two])).toBe("wo-2");
    expect(billToShow(undefined, [one, owes])).toBe("wo-3");
    expect(billToShow(undefined, [one, { ...owes, deferred: true }])).toBe("wo-1");
  });

  it("else the lowest-numbered shown bill, never an abandoned one", () => {
    const paidTwo = { ...two, status: "settled" as const, outstanding: "0.00" };
    const paidThree = { ...three, status: "settled" as const, outstanding: "0.00" };
    expect(billToShow(undefined, [paidThree, dropped, paidTwo, one])).toBe("wo-1");
    expect(billToShow("wo-0", [paidThree, dropped, paidTwo])).toBe("wo-2");
  });

  it("prefers a live bill to a recorded debt when opening the table", () => {
    expect(billToShow(undefined, [{ ...two, leftUnpaid: true }, three])).toBe("wo-3");
    expect(stillToPay({ ...two, leftUnpaid: true })).toBe(false);
  });

  it("none when no bill is shown", () => {
    expect(billToShow("wo-1", [])).toBeUndefined();
    expect(billToShow("wo-0", [dropped])).toBeUndefined();
  });
});

describe("stillToPay", () => {
  it.each([
    ["an open bill holding money", { status: "open", outstanding: "10.00" }, true],
    ["an open bill with nothing on it", { status: "open", outstanding: "0.00" }, false],
    [
      "an open bill paid more than it comes to",
      { status: "open", outstanding: "0.00", overpaid: "5.00" },
      true,
    ],
    [
      "an open bill over by nothing",
      { status: "open", outstanding: "0.00", overpaid: "0.00" },
      false,
    ],
    [
      "an overpaid bill left unpaid",
      { status: "open", outstanding: "0.00", overpaid: "5.00", leftUnpaid: true },
      false,
    ],
    ["a placed bill", { status: "placed", outstanding: "10.00" }, true],
    [
      "a placed bill answering zero that has its receipt",
      { status: "placed", outstanding: "0.00", invoiceNumber: "A/1" },
      true,
    ],
    ["a placed bill at zero with no receipt", { status: "placed", outstanding: "0.00" }, false],
    ["a settled bill", { status: "settled", outstanding: "0.00" }, false],
    ["a closed bill a refund left owing", { status: "settled", outstanding: "5.00" }, true],
    ["one owing, but deferred", { status: "settled", outstanding: "5.00", deferred: true }, false],
    ["an abandoned bill", { status: "abandoned", outstanding: "10.00" }, false],
  ] as const)("%s: %#", (_, over, expected) => {
    expect(stillToPay(bill(over))).toBe(expected);
  });

  it("reads an open bill's zero by value, whichever way it is written", () => {
    expect(stillToPay(bill({ status: "open", outstanding: "0" }))).toBe(false);
  });
});

describe("printBillOffered", () => {
  const seen = { dishes: 1, paymentUnanswered: false, printsReceipts: true, takesPayment: true };
  const noReceipts = { ...seen, printsReceipts: false };
  const toA4 = { medium: "a4", pagePrinterId: "printer-1" } as const;
  const byEmail = { medium: "email", recipient: "guest@example.test" } as const;

  it.each([
    ["a simplified bill where receipts may not print", {}, noReceipts, false],
    ["a simplified bill staged for A4 there", { invoiceDelivery: toA4 }, noReceipts, false],
    ["a full invoice with no delivery chosen there", { invoiceType: "F1" }, noReceipts, false],
    [
      "a full invoice going on a receipt there",
      { invoiceType: "F1", invoiceDelivery: { medium: "receipt" } },
      noReceipts,
      false,
    ],
    [
      "a full invoice going to A4 there",
      { invoiceType: "F1", invoiceDelivery: toA4 },
      noReceipts,
      true,
    ],
    [
      "a full invoice going by email there",
      { invoiceType: "F1", invoiceDelivery: byEmail },
      noReceipts,
      true,
    ],
    ["an open bill with dishes", {}, seen, true],
    ["a presented bill with no ticket", { status: "placed" }, seen, true],
    ["a bill with dishes all given away", { total: "0.00", outstanding: "0.00" }, seen, true],
    ["a bill with no dishes", { total: "0.00" }, { ...seen, dishes: 0 }, false],
    ["a bill with a ticket", { status: "placed", invoiceNumber: "F-1" }, seen, false],
    ["a bill left unpaid", { status: "placed", leftUnpaid: true }, seen, false],
    ["a settled bill", { status: "settled" }, seen, false],
    ["an abandoned bill", { status: "abandoned" }, seen, false],
    ["a whole payment awaiting its answer", {}, { ...seen, paymentUnanswered: true }, false],
    ["a person who may not take payment", {}, { ...seen, takesPayment: false }, false],
    ["an unread open bill owing money", {}, { ...seen, dishes: undefined }, true],
    [
      "an unread presented bill at 0.00",
      { status: "placed", total: "0.00" },
      { ...seen, dishes: undefined },
      true,
    ],
    ["an unread open bill at 0.00", { total: "0" }, { ...seen, dishes: undefined }, false],
  ] as const)("%s: %#", (_, over, sight, expected) => {
    expect(printBillOffered(bill(over), null, sight)).toBe(expected);
  });

  const reopened = { reopened: true, invoiceNumber: "A/1", receiptAvailable: true };
  it.each<[string, Partial<PartyBill>]>([
    ["that owes", {}],
    ["that is overpaid", { outstanding: "-5.00", overpaid: "5.00", hasPayments: true }],
    ["with nothing to pay or give back", { outstanding: "0.00", hasPayments: true }],
  ])("is not offered on a reopened bill %s", (_, over) => {
    expect(printBillOffered(bill({ ...reopened, ...over }), null, seen)).toBe(false);
  });
});

describe("printBillOffered for a full invoice saved on another device", () => {
  const office = equipmentItem("pp-office", "Office", { kind: "a4" });
  const bar = equipmentItem("p-bar", "Bar", { kind: "receipt" });
  const noReceipts = {
    dishes: 1,
    paymentUnanswered: false,
    printsReceipts: false,
    takesPayment: true,
  };
  const onThisTill = (invoice: typeof office | null) => ({
    deviceId: "till",
    roles: [roleOf("invoice", invoice, [office, bar])],
  });

  it.each([
    ["saved as A4, printed on this till's receipt invoice printer", "a4", bar, false],
    ["saved as A4, with no invoice printer here", "a4", null, false],
    ["saved as receipt paper, printed on this till's A4 invoice printer", "receipt", office, true],
  ] as const)("%s", (_name, medium, invoice, offered) => {
    const invoiceDelivery =
      medium === "a4"
        ? ({ medium, pagePrinterId: "pp-up", deviceId: "phone" } as const)
        : ({ medium, deviceId: "phone" } as const);
    expect(
      printBillOffered(
        bill({ invoiceType: "F1", invoiceDelivery }),
        onThisTill(invoice),
        noReceipts,
      ),
    ).toBe(offered);
  });
});

describe("issuedTableBill", () => {
  const open = { surface: "table", printed: true, billId: "wo-1" } as const;

  it("a printed bill is an issued table bill", () => {
    expect(issuedTableBill(open, [bill({ status: "placed", receiptAvailable: true })])).toBe(true);
  });

  it("a closed bill is not an issued table bill", () => {
    expect(issuedTableBill(open, [bill({ status: "settled", receiptAvailable: true })])).toBe(
      false,
    );
  });

  it("a reopened bill is not an issued table bill", () => {
    expect(issuedTableBill(open, [bill({ reopened: true, receiptAvailable: true })])).toBe(false);
  });
});

describe("stillOwed", () => {
  it("a printed €30 bill holding €5 reads the box's 25.00", () => {
    expect(
      stillOwed(
        bill({
          status: "placed",
          total: "30.00",
          outstanding: "25.00",
          hasPayments: true,
          invoiceNumber: "A/7",
          amountDue: "30.00",
          stillOwed: "25.00",
        }),
      ),
    ).toBe("25.00");
  });

  it("a credited presented bill with nothing received reads the box's figure, 15.58", () => {
    expect(
      stillOwed(
        bill({
          status: "placed",
          total: "18.00",
          outstanding: "18.00",
          invoiceNumber: "A/7",
          correctives: ["R/1"],
          amountDue: "15.58",
          stillOwed: "15.58",
        }),
      ),
    ).toBe("15.58");
  });

  it("a credited presented bill holding a part payment reads the box's figure, 13.00", () => {
    expect(
      stillOwed(
        bill({
          status: "placed",
          total: "23.00",
          outstanding: "18.00",
          hasPayments: true,
          invoiceNumber: "A/7",
          correctives: ["R/1"],
          amountDue: "18.00",
          stillOwed: "13.00",
        }),
      ),
    ).toBe("13.00");
  });

  it("an unprinted bill owes its outstanding", () => {
    expect(stillOwed(bill({ total: "30.00", outstanding: "25.00", hasPayments: true }))).toBe(
      "25.00",
    );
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

  describe("a printed bill with a €20.00 deposit taken off its receipt", () => {
    const printed = printedWithAdvance("52.00");

    it("the same bill paid in part on the table's receipt reads the box's 52.00", () => {
      const paidOnReceipt: PartyBill = { ...printed, amountDue: "72.00" };
      expect(stillOwed(paidOnReceipt)).toBe("52.00");
    });

    it("reads the box's 52.00", () => {
      expect(stillOwed(printed)).toBe("52.00");
    });
  });

  describe("a printed bill with a €50.00 deposit, over half of it, taken off its receipt", () => {
    const printed = printedWithAdvance("22.00");

    it("reads the box's 22.00", () => {
      expect(stillOwed(printed)).toBe("22.00");
    });

    it("with €10.00 then paid on its printed receipt, reads the box's 12.00", () => {
      expect(stillOwed({ ...printed, outstanding: "12.00", stillOwed: "12.00" })).toBe("12.00");
    });
  });

  it("reads the box's still-owed figure as sent, even where the bill's other figures would make another", () => {
    const printed = { ...printedWithAdvance("52.00"), stillOwed: "40.00" };
    expect(stillOwed(printed)).toBe("40.00");
    expect(owesPayment(printed)).toBe(true);
    const over = { ...printedWithAdvance("52.00"), stillOwed: "-1.00" };
    expect(stillOwed(over)).toBe("-1.00");
    expect(owesPayment(over)).toBe(false);
  });

  it("a printed bill the box sends no still-owed figure for, being paid in full, reads its outstanding", () => {
    const settled: PartyBill = {
      ...printedWithAdvance("52.00"),
      status: "settled",
      outstanding: "0.00",
      stillOwed: undefined,
    };
    expect(stillOwed(settled)).toBe("0.00");
  });

  /** A printed €10.00 bill paid €15.00, which the box sends as nothing outstanding, 5.00 over. */
  const overpaidPrinted = (over: Partial<PartyBill>) =>
    bill({
      status: "placed",
      total: "10.00",
      outstanding: "0.00",
      overpaid: "5.00",
      hasPayments: true,
      receiptAvailable: true,
      invoiceNumber: "A/2",
      correctives: [],
      amountDue: "10.00",
      stillOwed: "-5.00",
      ...over,
    });

  it("an overpaid printed bill reads the box's figure, 5.00 below zero, and is not one to pay", () => {
    const printed = overpaidPrinted({});
    expect(stillOwed(printed)).toBe("-5.00");
    expect(owesPayment(printed)).toBe(false);
  });

  it("a printed bill paid a €5.00 deposit and €10.00, then corrected up by 2.20, reads the box's 2.80 below zero and is not one to pay", () => {
    const printed = overpaidPrinted({
      correctives: ["R/1"],
      amountDue: "7.20",
      stillOwed: "-2.80",
    });
    expect(stillOwed(printed)).toBe("-2.80");
    expect(owesPayment(printed)).toBe(false);
  });
});

describe("leftToPay", () => {
  it.each<[string, Partial<PartyBill>, string]>([
    ["its outstanding with no card waiting", {}, "10.00"],
    ["what a waiting card leaves", { reserved: "4.00" }, "6.00"],
    ["unsent dishes less what a card holds", { unsentAmount: "2.50", reserved: "4.00" }, "8.50"],
    ["0.00 when more is waiting than is owed", { reserved: "12.00" }, "0.00"],
    [
      "the box's still-owed figure less what a card holds",
      { status: "placed", stillOwed: "7.00", reserved: "4.00" },
      "3.00",
    ],
  ])("reads %s", (_, over, left) => {
    expect(leftToPay(bill(over))).toBe(left);
  });
});

describe("nextPaidBill", () => {
  const first = bill({ workingOrderId: "wo-1", billNumber: 1 });
  const second = bill({ workingOrderId: "wo-2", billNumber: 2 });
  const third = bill({ workingOrderId: "wo-3", billNumber: 3 });
  const waiting = { ...first, hasPayments: true, reserved: "10.00" };

  it("passes over a bill waiting cards take all of for the next one with an amount to pay", () => {
    expect(nextPaidBill([waiting, second, third], "wo-2")).toBe(third);
  });

  it("offers the first bill while a waiting card leaves some of it to pay", () => {
    const partly = { ...waiting, reserved: "4.00" };
    expect(nextPaidBill([partly, second, third], "wo-2")).toBe(partly);
  });

  it("offers the first owing bill when waiting cards take all of each", () => {
    const both = [waiting, second, { ...third, hasPayments: true, reserved: "10.00" }];
    expect(nextPaidBill(both, "wo-2")).toBe(waiting);
  });
});

describe("finishBlocker", () => {
  const owes = bill({ workingOrderId: "wo-owes" });
  const over = bill({
    workingOrderId: "wo-over",
    total: "10.00",
    outstanding: "0.00",
    overpaid: "5.00",
    hasPayments: true,
  });
  const empty = bill({ workingOrderId: "wo-empty", total: "0.00", outstanding: "0.00" });
  const paid = bill({ workingOrderId: "wo-paid", status: "settled", outstanding: "0.00" });
  const departed = bill({ workingOrderId: "wo-left", leftUnpaid: true });

  it("names a bill owing money, then one paid over its total, then one with nothing to pay", () => {
    expect(finishBlocker([empty, over, owes], undefined)).toBe(owes);
    expect(finishBlocker([empty, over, paid], undefined)).toBe(over);
    expect(finishBlocker([paid, empty, departed], undefined)).toBe(empty);
    expect(finishBlocker([paid, departed], undefined)).toBeUndefined();
  });

  it("prefers a bill other than the one on screen within the same kind", () => {
    const other = bill({ workingOrderId: "wo-other" });
    expect(finishBlocker([owes, other], "wo-owes")).toBe(other);
    expect(finishBlocker([owes, over], "wo-owes")).toBe(owes);
  });

  it("names a bill that owes before an open one with nothing left to pay", () => {
    const covered = bill({ workingOrderId: "wo-covered", outstanding: "0.00", hasPayments: true });
    expect(finishBlocker([covered, owes], "wo-owes")).toBe(owes);
    expect(finishBlocker([covered, over], undefined)).toBe(over);
    expect(finishBlocker([covered], undefined)).toBe(covered);
    const reopened = { ...covered, reopened: true };
    expect(finishBlocker([reopened, over], undefined)).toBe(over);
    const owing = { ...reopened, outstanding: "4.00" };
    expect(finishBlocker([owing, over], undefined)).toBe(owing);
    const waiting = { ...covered, reserved: "10.00" };
    expect(finishBlocker([waiting, over], undefined)).toBe(waiting);
  });

  it("names a closed bill a refund left owing after one paid over its total, unless deferred", () => {
    const closed = { ...paid, outstanding: "5.00" };
    expect(finishBlocker([closed, over], undefined)).toBe(over);
    expect(finishBlocker([empty, closed], undefined)).toBe(closed);
    expect(finishBlocker([{ ...closed, deferred: true }], undefined)).toBeUndefined();
  });

  it("names an exactly paid order sent from a Counter after one paid over its total, until it has its receipt", () => {
    const sent = bill({ workingOrderId: "wo-sent", status: "placed", outstanding: "0.00" });
    expect(finishBlocker([sent, over], undefined)).toBe(over);
    const printed = { ...sent, invoiceNumber: "A/1" };
    expect(finishBlocker([printed, over], undefined)).toBe(printed);
  });
});

describe("paidOpenBill", () => {
  const paid = bill({ outstanding: "0.00", hasPayments: true });
  const sent = { dishes: true, unsent: false };
  const refund = (state: BillRefundView["state"]) =>
    balanceOf({
      workingOrderId: "wo-1",
      total: "10.00",
      outstanding: "0.00",
      payments: [paymentOf({ refunds: [{ state } as BillRefundView] })],
    });

  it("is an open bill with sent dishes and nothing left to pay, given away or paid", () => {
    expect(paidOpenBill(paid, undefined, sent)).toBe(true);
    expect(paidOpenBill(paid, refund("completed"), sent)).toBe(true);
    const free = bill({ total: "0.00", outstanding: "0.00" });
    expect(paidOpenBill(free, undefined, sent)).toBe(true);
    expect(paidOpenBill(free, undefined, { ...sent, dishes: false })).toBe(false);
    expect(paidOpenBill({ ...paid, status: "placed" }, undefined, sent)).toBe(true);
    expect(paidOpenBill({ ...free, status: "placed" }, undefined, sent)).toBe(true);
  });

  it.each<[string, Partial<PartyBill>]>([
    ["owes", { outstanding: "1.00" }],
    ["waits for a card", { reserved: "10.00" }],
    ["is overpaid", { overpaid: "1.00" }],
    ["was reopened and owes", { reopened: true, outstanding: "1.00" }],
    ["was reopened and is overpaid", { reopened: true, overpaid: "1.00" }],
    ["is closed", { status: "settled" }],
    ["is printed", { status: "placed", invoiceNumber: "A/1" }],
    ["was sent from a Counter and owes", { status: "placed", outstanding: "1.00" }],
    ["is cancelled", { cancelled: true }],
    ["holds money with nothing on it to pay for", { total: "0.00", holdsMoney: true }],
  ])("is not a bill that %s", (_, over) => {
    expect(paidOpenBill({ ...paid, ...over }, undefined, sent)).toBe(false);
  });

  it("is a reopened bill with nothing owed, also with every dish cancelled and its money given back", () => {
    const reopened = { ...paid, reopened: true };
    expect(paidOpenBill(reopened, undefined, sent)).toBe(true);
    const emptied = { ...reopened, total: "0.00", hasPayments: false };
    expect(emptyOpenBill(emptied, 0, 0)).toBe(false);
    expect(emptyOpenBill({ ...emptied, reopened: false }, 0, 0)).toBe(true);
  });

  it("is not one whose balance still owes when the bill was listed as paid", () => {
    const owed = balanceOf({ workingOrderId: "wo-1", total: "10.00", outstanding: "5.00" });
    expect(paidOpenBill(paid, owed, sent)).toBe(false);
    expect(paidOpenBill(paid, { ...owed, outstanding: "0.00" }, sent)).toBe(true);
  });

  it("is not one with dishes to send, a refund under way, or a card the balance shows waiting", () => {
    expect(paidOpenBill(paid, undefined, { ...sent, unsent: true })).toBe(false);
    expect(paidOpenBill(paid, refund("pending"), sent)).toBe(false);
    const card = balanceOf({ workingOrderId: "wo-1", outstanding: "0.00", reserved: "10.00" });
    expect(paidOpenBill(paid, card, sent)).toBe(false);
  });
});

describe("a bill of 0.00 whose money was all given back", () => {
  const given = bill({ total: "0.00", outstanding: "0.00", hasPayments: true });
  const refunded = paymentOf({
    applied: "10.00",
    refunds: [{ state: "completed", appliedAmount: "10.00", tipAmount: "0.00" } as BillRefundView],
  });
  const balance = (over: Parameters<typeof balanceOf>[0]) =>
    balanceOf({
      workingOrderId: "wo-1",
      total: "0.00",
      outstanding: "0.00",
      payments: [refunded],
      ...over,
    });

  it.each(["open", "placed"] as const)("may close while %s with no receipt", (status) => {
    const row = { ...given, status };
    for (const read of [null, balance({ status })]) {
      expect(canCloseRefundedZeroBill(row, read)).toBe(true);
      expect(mayClosePaid(row, read)).toBe(true);
    }
  });

  it("may not close once placed with its receipt, as either read says", () => {
    const row = { ...given, status: "placed" as const };
    const issued = { ...row, invoiceNumber: "A/1" };
    const read = balance({ status: "placed", saleId: "sale-1" });
    for (const [one, other] of [
      [issued, null],
      [issued, balance({ status: "placed" })],
      [row, read],
    ] as const) {
      expect(canCloseRefundedZeroBill(one, other)).toBe(false);
      expect(mayClosePaid(one, other)).toBe(false);
    }
  });
});

describe("paymentsHoldMoney", () => {
  const refund = (over: Partial<BillRefundView>): BillRefundView => ({
    id: "refund-1",
    paymentId: "pay-1",
    submissionId: "refund-sub-1",
    appliedAmount: "10.00",
    tipAmount: "0.00",
    reason: "error",
    state: "completed",
    createdAt: "2026-09-30T20:05:00.000Z",
    completedAt: "2026-09-30T20:05:00.000Z",
    ...over,
  });
  const received = (refunds: BillRefundView[], tip = "0.00") =>
    paymentOf({ applied: "10.00", tip, state: "received", refunds });

  it("holds money as the server's close reads it: pending, or received and not all given back", () => {
    const cases: [string, Parameters<typeof paymentsHoldMoney>[0], boolean][] = [
      ["no payment", [], false],
      ["a pending card", [paymentOf({ method: "card", state: "pending" })], true],
      ["a received payment", [received([])], true],
      ["a declined card", [paymentOf({ method: "card", state: "declined" })], false],
      ["a failed card", [paymentOf({ method: "card", state: "failed" })], false],
      ["given back in full", [received([refund({})])], false],
      [
        "given back in full over two refunds, tip included",
        [
          received(
            [
              refund({ appliedAmount: "6.00" }),
              refund({ id: "refund-2", appliedAmount: "4.00", tipAmount: "1.00" }),
            ],
            "1.00",
          ),
        ],
        false,
      ],
      ["given back in part", [received([refund({ appliedAmount: "5.00" })])], true],
      ["its money given back but not its tip", [received([refund({})], "1.00")], true],
      [
        "a refund still pending",
        [received([refund({ state: "pending", completedAt: null })])],
        true,
      ],
      ["a refund that failed", [received([refund({ state: "failed", completedAt: null })])], true],
      [
        "one given back in full beside one still held",
        [received([refund({})]), received([])],
        true,
      ],
    ];
    for (const [name, payments, expected] of cases)
      expect([name, paymentsHoldMoney(payments)]).toEqual([name, expected]);
  });
});

it("requires Give cash refunds only when a same-day cash refund includes the kept tip", () => {
  const payment = paymentOf({
    tip: "2.00",
    refundNeeds: { inCash: "payment.take", tipInCash: "sale.refund" },
  });
  expect(refundNeed(payment, false, true)).toBe("sale.refund");
  expect([false, true].map((outside) => refundNeed(payment, false, false, outside))).toEqual([
    "payment.take",
    "sale.refund",
  ]);
  expect(refundNeedsApproval(payment, false, ["payment.take"], true)).toBe(true);
  expect(refundNeedsApproval(payment, false, ["sale.refund"], true)).toBe(false);
  expect(refundNeedsApproval(payment, false, ["payment.take"], false)).toBe(false);
});
