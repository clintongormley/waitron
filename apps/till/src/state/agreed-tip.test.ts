import { describe, expect, it } from "vitest";
import { addDecimal, decimal, sumDecimals } from "@waitron/shared";
import type { BillPaymentView, GuestSplit } from "../api/payments-api.js";
import {
  TableTip,
  agreedItemsTip,
  agreedShareTip,
  paidByPhoneSince,
  splitTip,
  type AgreedTip,
} from "./agreed-tip.js";

type Paid = Pick<BillPaymentView, "state" | "tip"> & Partial<BillPaymentView>;

let next = 0;
const payment = (over: Paid): BillPaymentView => ({
  id: `p${++next}`,
  submissionId: `s${next}`,
  kind: "share",
  shareOf: 3,
  method: "card",
  entry: "reader",
  applied: "24.44",
  tendered: null,
  change: null,
  createdAt: "2026-12-09T20:00:00.000Z",
  receivedAt: null,
  refunds: [],
  ...over,
});
const received = (tip: string, over: Partial<BillPaymentView> = {}) =>
  payment({ state: "received", tip, ...over });
const refund = (tipAmount: string, state = "completed", appliedAmount = "0.00") =>
  ({ appliedAmount, tipAmount, state }) as BillPaymentView["refunds"][number];

const typed = { kind: "total", tip: "6.70", before: [] as string[] } satisfies AgreedTip;
const part = (agreed: AgreedTip | null, payments: BillPaymentView[], guestsLeft: number) =>
  agreedShareTip(agreed, { share: "24.44", payments, guestsLeft, itemsTips: "0.00" });

/** Each guest in turn pays the part their screen opens with. */
function inTurn(agreed: AgreedTip, guests: number, before: BillPaymentView[] = []): string[] {
  const payments = [...before];
  const parts: string[] = [];
  for (let left = guests; left > 0; left--) {
    const opens = part(agreed, payments, left);
    const tip = opens !== null && "tip" in opens ? opens.tip : "0.00";
    parts.push(tip);
    payments.push(received(tip));
  }
  return parts;
}

describe("a typed total's tip", () => {
  it("is divided like the bill, the first guest carrying the extra cent", () => {
    expect(inTurn(typed, 3)).toEqual(["2.24", "2.23", "2.23"]);
  });

  it("is divided again over the guests left when their number changes after one has paid", () => {
    const parts = inTurn(typed, 3, [received("2.24")]);
    expect(parts).toEqual(["1.49", "1.49", "1.48"]);
    expect(addDecimal(sumDecimals(parts.map(decimal)), decimal("2.24"))).toBe("6.70");
  });

  it.each([1, 2, 3, 4, 7, 11])("sums to the agreed tip over %i guests", (guests) => {
    expect(sumDecimals(inTurn(typed, guests).map(decimal))).toBe("6.70");
  });

  it("never gives the last guest more than their equal part when the others left less", () => {
    expect(part(typed, [received("1.00"), received("0.00")], 1)).toEqual({ tip: "2.23" });
  });

  it("counts a refunded tip as unpaid again", () => {
    const givenBack = received("2.24", { refunds: [refund("2.24")] });
    expect(part(typed, [received("4.00"), givenBack], 1)).toEqual({ tip: "2.23" });
  });

  it("counts only what is kept of a tip partly given back, and not a refund still going through", () => {
    const tip = received("2.23", { refunds: [refund("1.00"), refund("1.23", "pending")] });
    expect(part(typed, [received("4.00"), tip], 1)).toEqual({ tip: "1.47" });
  });

  it("counts among those who have paid only shares not given back whole", () => {
    const refunds = [refund("0.00", "completed", "24.44")];
    expect(part(typed, [received("0.00", { refunds })], 2)).toEqual({ tip: "3.35" });
    expect(part(typed, [received("0.00", { kind: "contribution" })], 2)).toEqual({ tip: "3.35" });
    expect(part(typed, [received("0.00")], 2)).toEqual({ tip: "2.23" });
  });

  it("counts a card still being taken, once it is received as before, and never one not charged", () => {
    const card = payment({ state: "pending", tip: "2.24" });
    expect(part(typed, [card], 2)).toEqual({ tip: "2.23" });
    expect(part(typed, [{ ...card, state: "received" }], 2)).toEqual({ tip: "2.23" });
    for (const state of ["declined", "failed"] as const)
      expect(part(typed, [{ ...card, state }], 3)).toEqual({ tip: "2.24" });
  });

  describe("agreed on a bill that already held tips", () => {
    const before = [received("4.00"), payment({ state: "pending", tip: "1.00" })];
    const agreed: AgreedTip = { kind: "total", tip: "6.70", before: before.map(({ id }) => id) };

    it("does not count them, a card then still being taken included", () => {
      expect(inTurn(agreed, 3, before)).toEqual(["2.24", "2.23", "2.23"]);
      const taken = before.map((each) => ({ ...each, state: "received" as const }));
      expect(inTurn(agreed, 3, taken)).toEqual(["2.24", "2.23", "2.23"]);
    });

    it("shares out the same when one of them is given back or not charged after a guest has paid", () => {
      const paid = received("2.24");
      const [first, second] = before as [BillPaymentView, BillPaymentView];
      const givenBack = [{ ...first, refunds: [refund("4.00")] }, second, paid];
      expect(part(agreed, givenBack, 2)).toEqual({ tip: "2.23" });
      const notCharged = [first, { ...second, state: "declined" as const }, paid];
      expect(part(agreed, notCharged, 2)).toEqual({ tip: "2.23" });
    });
  });

  it("leaves out the tips taken on dishes paid for since, which leave on bills of their own", () => {
    const on = { share: "24.44", payments: [], guestsLeft: 3 };
    expect(agreedShareTip(typed, { ...on, itemsTips: "1.62" })).toEqual({ tip: "1.70" });
    expect(agreedShareTip(typed, { ...on, itemsTips: "6.70" })).toBeNull();
  });

  it("leaves no part once it is all paid, more than it is paid, or no guest is left", () => {
    expect(part(typed, [received("6.70")], 2)).toBeNull();
    expect(part(typed, [received("10.00")], 2)).toBeNull();
    expect(part(typed, [], 0)).toBeNull();
  });
});

describe("a payment by phone since the table's tip was agreed", () => {
  const phone = received("1.00", { kind: "contribution", entry: "online" });
  const less = (back: string) => ({ ...phone, refunds: [refund("1.00", "completed", back)] });

  it("is found after a typed total, received, still being taken or partly given back", () => {
    expect(paidByPhoneSince(typed, [received("1.00"), phone])).toBe(true);
    expect(paidByPhoneSince(typed, [{ ...phone, state: "pending" }])).toBe(true);
    expect(paidByPhoneSince(typed, [less("24.43")])).toBe(true);
  });

  it("is not one made before, one not charged, one at the reader or one given back whole", () => {
    expect(paidByPhoneSince({ ...typed, before: [phone.id] }, [phone])).toBe(false);
    expect(paidByPhoneSince(typed, [{ ...phone, state: "failed" }, received("1.00")])).toBe(false);
    expect(paidByPhoneSince(typed, [less("24.44")])).toBe(false);
  });

  it("does not matter to a percentage, or where nothing was agreed", () => {
    expect(paidByPhoneSince({ kind: "percent", percent: 10 }, [phone])).toBe(false);
    expect(paidByPhoneSince(null, [phone])).toBe(false);
  });
});

describe("an agreed percentage", () => {
  const agreed: AgreedTip = { kind: "percent", percent: 10 };
  const on = (share: string | null) =>
    agreedShareTip(agreed, {
      share,
      payments: [received("50.00")],
      guestsLeft: 2,
      itemsTips: "0.00",
    });

  it("is the same percentage of each share, whatever tips are already paid", () => {
    expect(on("24.44")).toEqual({ percent: 10 });
  });

  it("stays while the share is not known", () => {
    expect(on(null)).toEqual({ percent: 10 });
  });

  it("is no part where it comes to €0.00", () => {
    expect(on("0.04")).toBeNull();
    expect(on("0.05")).toEqual({ percent: 10 });
  });
});

describe("the tip of a split guests started on their phones", () => {
  const on = (tip: GuestSplit["tip"], tips: string[], amount: string | null = "25.00") =>
    splitTip({ left: 2, paid: 1, shares: ["25.00", "25.00"], tips, tip }, amount);

  it("is the box's part for the next guest where the total was typed", () => {
    expect(on({ amount: "10.01" }, ["2.51", "2.50"])).toEqual({ tip: "2.51" });
    expect(on({ amount: "10.01" }, ["2.51", "2.50"], null)).toEqual({ tip: "2.51" });
  });

  it("is the percentage they chose, unless it comes to no tip on the share", () => {
    expect(on({ percent: 10 }, ["2.50", "2.50"])).toEqual({ percent: 10 });
    expect(on({ percent: 10 }, ["2.50", "2.50"], null)).toEqual({ percent: 10 });
    expect(on({ percent: 10 }, ["0.00", "0.00"], "0.04")).toBeNull();
  });

  it("is none where the typed total is all paid, or they chose no tip", () => {
    expect(on({ amount: "10.00" }, ["0.00", "0.00"])).toBeNull();
    expect(on(null, ["0.00", "0.00"])).toBeNull();
  });
});

it("gives no part when nothing was agreed", () => {
  expect(part(null, [], 3)).toBeNull();
});

describe("the agreed tip on the dishes one guest pays for", () => {
  const items = (
    agreed: AgreedTip | null,
    over: Partial<Parameters<typeof agreedItemsTip>[1]> = {},
  ) =>
    agreedItemsTip(agreed, {
      dishes: "17.70",
      outstanding: "73.20",
      payments: [],
      itemsTips: "0.00",
      ...over,
    });

  it("gives a typed total's unpaid tip in proportion to the dishes' price, to the nearest cent", () => {
    expect(items(typed)).toEqual({ tip: "1.62" });
  });

  it("gives all that is unpaid when the dishes are all that is left to pay", () => {
    expect(items(typed, { dishes: "35.50", outstanding: "35.50", itemsTips: "3.45" })).toEqual({
      tip: "3.25",
    });
  });

  it("leaves out tips already taken on dishes paid for since, and those on the bill's payments", () => {
    expect(items(typed, { itemsTips: "1.62" })).toEqual({ tip: "1.23" });
    expect(items(typed, { payments: [received("2.24")] })).toEqual({ tip: "1.08" });
  });

  it("counts a tip given back on the bill as unpaid again", () => {
    const paid = received("2.24", { refunds: [refund("2.24")] });
    expect(items(typed, { payments: [paid] })).toEqual({ tip: "1.62" });
  });

  it("parts a run of dishes paid for so that they sum to the agreed tip", () => {
    const run = [
      { dishes: "17.70", outstanding: "73.20" },
      { dishes: "20.00", outstanding: "55.50" },
      { dishes: "35.50", outstanding: "35.50" },
    ];
    const parts: string[] = [];
    for (const { dishes, outstanding } of run) {
      const opens = items(typed, {
        dishes,
        outstanding,
        itemsTips: sumDecimals(parts.map(decimal)),
      });
      parts.push(opens !== null && "tip" in opens ? opens.tip : "0.00");
    }
    expect(parts).toEqual(["1.62", "1.83", "3.25"]);
    expect(sumDecimals(parts.map(decimal))).toBe("6.70");
  });

  it("gives no part of a typed total where the dishes' part of it comes to €0.00", () => {
    const cent: AgreedTip = { kind: "total", tip: "0.01", before: [] };
    expect(items(cent, { dishes: "1.00", outstanding: "100.00" })).toBeNull();
    expect(items(cent, { dishes: "50.00", outstanding: "100.00" })).toEqual({ tip: "0.01" });
    expect(items(typed, { dishes: "0.00", outstanding: "0.00" })).toBeNull();
  });

  it("gives no part of a typed total once it is all paid, or while a price is unknown", () => {
    expect(items(typed, { itemsTips: "6.70" })).toBeNull();
    expect(items(typed, { itemsTips: "5.00", payments: [received("2.00")] })).toBeNull();
    expect(items(typed, { dishes: null })).toBeNull();
    expect(items(typed, { outstanding: null })).toBeNull();
  });

  it("gives an agreed percentage of the dishes' price, unless it comes to no tip on it", () => {
    const percent: AgreedTip = { kind: "percent", percent: 10 };
    expect(items(percent)).toEqual({ percent: 10 });
    expect(items(percent, { dishes: null })).toEqual({ percent: 10 });
    expect(items(percent, { dishes: "0.04" })).toBeNull();
  });

  it("gives no part when nothing was agreed", () => {
    expect(items(null)).toBeNull();
  });
});

describe("a payment the box took on the bill the table agreed a tip on", () => {
  const agreedOn = (billId: string) => {
    const table = new TableTip();
    table.showing(billId);
    table.agree(typed);
    return table;
  };

  it("counts a payment for dishes towards the agreed tip and moves the agreement to the rest", () => {
    const table = agreedOn("wo-4");
    const sourceBalance = { workingOrderId: "wo-5" };
    table.taken("wo-4", true, { payment: received("1.00"), paidOn: "wo-11", sourceBalance });
    expect(table.itemsTips).toBe("1.00");
    expect(table.on("wo-5")).toBe(typed);
    expect(table.on("wo-4")).toBeNull();

    table.taken("wo-11", false, { payment: received("0.50") });
    expect(table.itemsTips).toBe("1.50");
  });

  it("keeps the agreement on the same bill when the box names no other for the rest", () => {
    const table = agreedOn("wo-4");
    table.taken("wo-4", true, { payment: received("1.00") });
    expect(table.itemsTips).toBe("1.00");
    expect(table.on("wo-4")).toBe(typed);
  });

  it("leaves a payment for anything but dishes on the agreed bill out of the dishes' tips", () => {
    const table = agreedOn("wo-4");
    table.taken("wo-4", false, { payment: received("2.00") });
    expect(table.itemsTips).toBe("0");
    expect(table.on("wo-4")).toBe(typed);
  });
});
