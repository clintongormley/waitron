import { describe, expect, it } from "vitest";
import { balanceOf, cardPaymentOf, paymentOf } from "../../test/bill-pay-app.js";
import type { BillPaymentView, GuestSplit } from "../api/payments-api.js";
import { TableTip } from "../state/agreed-tip.js";
import { ShareGuests } from "./bill-pay-share-guest.js";

const bill = balanceOf({ total: "73.30", outstanding: "73.30" });
const opens = (guests: ShareGuests, on = bill) =>
  guests.share("24.44", { paidCount: 0 }, "3", on).opens;

let paid = 0;
/** A payment for dishes taken from the bill, with `tip` on a card, or in cash with none. */
const dishes = (tip: string | null, state: BillPaymentView["state"] = "received") =>
  tip === null
    ? paymentOf({ id: `items-${++paid}`, state })
    : cardPaymentOf({ id: `items-${++paid}`, tip, state });

/** Guests who agreed 10%, or a typed total's €6.70 tip, on `bill`, and the table's tip they share. */
function agreed(percent: 10 | null): ShareGuests & { table: TableTip } {
  const table = new TableTip();
  const guests = Object.assign(new ShareGuests(() => table), { table });
  table.showing(bill.workingOrderId);
  guests.agree("6.70", percent, []);
  return guests;
}

describe("the language a guest picked on the bill", () => {
  it("is kept through an agreement and while the same bill is shown again, not for another", () => {
    const guests = agreed(10);
    guests.table.picked("en-GB");
    guests.table.picked(null);
    guests.agree("6.70", null, []);
    guests.table.showing(bill.workingOrderId);
    expect(guests.table.language).toBe("en-GB");

    guests.table.showing("wo-9");
    expect(guests.table.language).toBeNull();
  });

  it("follows the rest of the bill to the bill the box left it on after dishes are paid for, with no tip agreed, not to the dishes' bill", () => {
    const table = new TableTip();
    table.showing("wo-4");
    table.picked("en-GB");
    table.itemsPaid("wo-4", dishes("1.77"), "wo-5", "wo-11");
    table.showing("wo-5");
    expect(table.language).toBe("en-GB");
    expect(table.on("wo-5")).toBeNull();
    expect(table.itemsTips).toBe("0");

    table.showing("wo-11");
    expect(table.language).toBeNull();
  });
});

describe("the tip agreed on the whole bill", () => {
  it.each([
    [10, { percent: 10 }],
    [null, { tip: "2.24" }],
  ] as const)("is kept while the same bill is shown again (%s%%)", (percent, part) => {
    const guests = agreed(percent);
    guests.table.showing(bill.workingOrderId);

    expect(opens(guests, { ...bill, revision: 4 })).toEqual(part);
  });

  it("is not kept for another bill, nor once Pay has shown another", () => {
    const guests = agreed(10);
    const other = { ...bill, workingOrderId: "wo-9" };
    expect(opens(guests, other)).toBeNull();
    guests.table.showing(other.workingOrderId);

    expect(opens(guests, other)).toBeNull();
    expect(opens(guests)).toBeNull();
  });

  it("is kept after dishes were paid for, a typed total less the tip taken on them", () => {
    const [percent, total] = [agreed(10), agreed(null)];
    percent.table.itemsPaid("wo-4", dishes("1.77"), "wo-4");
    total.table.itemsPaid("wo-4", dishes("1.62"), "wo-4");
    total.table.itemsPaid("wo-4", dishes(null), "wo-4");

    expect(opens(percent)).toEqual({ percent: 10 });
    expect(opens(total)).toEqual({ tip: "1.70" });
  });

  it("counts the tip of dishes paid for by a card received or still being taken, and no other", () => {
    const guests = agreed(null);
    guests.table.itemsPaid("wo-4", dishes("1.00", "declined"), "wo-4");
    guests.table.itemsPaid("wo-4", dishes("1.00", "failed"), "wo-4");
    guests.table.itemsPaid("wo-4", dishes(null), "wo-4");
    expect(opens(guests)).toEqual({ tip: "2.24" });
    guests.table.itemsPaid("wo-4", dishes("1.00"), "wo-4");
    guests.table.itemsPaid("wo-4", dishes("0.40", "pending"), "wo-4");
    expect(opens(guests)).toEqual({ tip: "1.77" });
  });

  it("goes when the waiter changes the tip on the whole bill, not on a share", () => {
    const guests = agreed(10);
    guests.waiterTip(false);
    expect(opens(guests)).toEqual({ percent: 10 });
    guests.waiterTip(true);
    expect(opens(guests)).toBeNull();
  });

  it("goes when the guest hands the whole bill back with no tip", () => {
    const guests = agreed(10);
    guests.agree(null, null, []);

    expect(opens(guests)).toBeNull();
  });
});

describe("the dishes paid for under the agreed tip", () => {
  it("count their tip no more once the box says the card failed or was declined", () => {
    const guests = agreed(null);
    const late = dishes("1.62", "pending");
    guests.table.itemsPaid("wo-4", late, "wo-4");
    expect(opens(guests)).toEqual({ tip: "1.70" });

    guests.table.seen([{ ...late, state: "failed" }]);
    expect(opens(guests)).toEqual({ tip: "2.24" });
  });

  it("count a tip given back as unpaid again, and payments of other bills not at all", () => {
    const guests = agreed(null);
    const taken = dishes("1.62");
    guests.table.itemsPaid("wo-4", taken, "wo-4");
    guests.table.seen([dishes("3.00")]);
    expect(opens(guests)).toEqual({ tip: "1.70" });

    const refund = { appliedAmount: "0.00", tipAmount: "1.62", state: "completed" };
    guests.table.seen([{ ...taken, refunds: [refund as BillPaymentView["refunds"][number]] }]);
    expect(opens(guests)).toEqual({ tip: "2.24" });
  });

  it("are not counted when the box answers for a bill other than the one agreed on", () => {
    const guests = agreed(null);
    guests.table.itemsPaid("wo-9", dishes("1.62"), "wo-9");

    expect(opens(guests)).toEqual({ tip: "2.24" });
  });

  it("are not counted with nothing agreed", () => {
    const table = new TableTip();
    table.showing("wo-4");
    table.itemsPaid("wo-4", dishes("1.62"), "wo-4");
    table.agree({ kind: "total", tip: "6.70", before: [] });

    expect(table.itemsTips).toBe("0");
  });

  it("leave the agreement in place while Pay shows a bill they were put on, whose payments count", () => {
    const guests = agreed(null);
    guests.table.itemsPaid("wo-4", dishes("1.62", "failed"), "wo-5", "wo-11");
    guests.table.showing("wo-11");
    guests.agree("3.00", null, []);
    guests.waiterTip(true);
    guests.table.paid("wo-11", dishes("1.62"));
    guests.table.itemsPaid("wo-11", dishes("0.40"), "wo-11", "wo-12");
    guests.table.paid("wo-12", dishes("0.10"));
    guests.table.paid("wo-9", dishes("2.00"));
    guests.table.showing("wo-5");

    const rest = { ...bill, workingOrderId: "wo-5" };
    expect(opens(guests, rest)).toEqual({ tip: "1.53" });
    expect(guests.table.on("wo-11")).toBeNull();
    guests.table.showing("wo-9");
    expect(opens(guests, rest)).toBeNull();
  });

  it("carry the agreement to the bill the box reopened a printed one as, and to no other", () => {
    const guests = agreed(null);
    guests.table.itemsPaid("wo-4", dishes("1.62"), "wo-5");
    const reopened = { ...bill, workingOrderId: "wo-5" };
    guests.table.showing(reopened.workingOrderId);

    expect(opens(guests, reopened)).toEqual({ tip: "1.70" });
    expect(opens(guests)).toBeNull();
  });
});

describe("the dishes one guest pays for", () => {
  const items = (guests: ShareGuests, dishes: string | null = "17.70") =>
    guests.items(dishes, { ...bill, outstanding: "73.20" });

  it("are the guest's share, with their part of the agreed tip", () => {
    const none = new TableTip();
    expect(items(agreed(null))).toEqual({ amount: "17.70", items: true, opens: { tip: "1.62" } });
    expect(items(agreed(10))).toEqual({ amount: "17.70", items: true, opens: { percent: 10 } });
    expect(items(new ShareGuests(() => none), null)).toEqual({
      amount: null,
      items: true,
      opens: null,
    });
  });

  it("leave out of a typed total the tips taken on dishes paid for since", () => {
    const guests = agreed(null);
    guests.table.itemsPaid("wo-4", dishes("1.62"), "wo-4");
    guests.table.itemsPaid("wo-4", dishes("0.40"), "wo-4");
    expect(items(guests)?.opens).toEqual({ tip: "1.13" });
  });

  it.each([
    ["the guest agrees again", (guests: ShareGuests) => guests.agree("6.70", null, [])],
    [
      "the agreement is dropped and made again",
      (guests: ShareGuests) => {
        guests.waiterTip(true);
        guests.agree("6.70", null, []);
      },
    ],
    [
      "another bill is shown, then agreed on",
      (guests: ShareGuests & { table: TableTip }) => {
        guests.table.showing("wo-9");
        guests.agree("6.70", null, []);
        guests.table.showing("wo-4");
        guests.agree("6.70", null, []);
      },
    ],
  ])("count those tips afresh once %s", (_, after) => {
    const guests = agreed(null);
    guests.table.itemsPaid("wo-4", dishes("1.62"), "wo-4");
    after(guests);
    expect(items(guests)?.opens).toEqual({ tip: "1.62" });
  });
});

describe("the tip agreed on a printed bill, reopened as another", () => {
  const reopened = { ...bill, workingOrderId: "wo-5" };

  it.each(["before", "after"])("is kept when handed over %s the new bill is shown", (when) => {
    const { table } = agreed(10);
    const carried = table.on("wo-4");
    const guests = new ShareGuests(() => table);
    if (when === "after") table.showing(reopened.workingOrderId);
    table.reopened(reopened.workingOrderId, carried);
    table.showing(reopened.workingOrderId);
    expect(opens(guests, reopened)).toEqual({ percent: 10 });

    table.showing("wo-9");
    expect(opens(guests, reopened)).toBeNull();
  });

  it("keeps the tips of dishes paid for under that agreement, and none under another", () => {
    const [same, other] = [agreed(null), agreed(null)];
    for (const { table } of [same, other]) table.itemsPaid("wo-4", dishes("1.62"), "wo-4");
    same.table.reopened(reopened.workingOrderId, same.table.on("wo-4"));
    other.table.reopened(reopened.workingOrderId, { kind: "total", tip: "6.70", before: [] });

    expect(opens(same, reopened)).toEqual({ tip: "1.70" });
    expect(opens(other, reopened)).toEqual({ tip: "2.24" });
  });
});

describe("a share handed back with a tip", () => {
  const handedBack = (tip: string | null) => {
    const table = new TableTip();
    const guests = new ShareGuests(() => table);
    guests.ask("share");
    guests.handedBack(tip, null, "24.44");
    return guests;
  };

  it("has another price only once the box names another amount", () => {
    const guests = handedBack("2.44");
    expect(guests.tippedOn).toBe("share");
    for (const same of [undefined, "24.44", "24.440"]) expect(guests.repriced(same)).toBe(false);
    expect(guests.repriced("20.00")).toBe(true);
    expect(guests.repriced("24.45")).toBe(true);
  });

  it("has no price to hold to with no tip, or once the waiter or the next guest takes over", () => {
    expect(handedBack(null).repriced("20.00")).toBe(false);
    const waiter = handedBack("2.44");
    waiter.waiterTip(false);
    const next = handedBack("2.44");
    next.ask("share");
    for (const guests of [waiter, next]) {
      expect(guests.repriced("20.00")).toBe(false);
      expect(guests.tippedOn).toBeNull();
    }
  });

  it("is held to the dishes it was chosen on", () => {
    const table = new TableTip();
    const guests = new ShareGuests(() => table);
    guests.ask("items");
    guests.handedBack("1.77", 10, "17.70");
    expect(guests.tippedOn).toBe("items");
    expect(guests.repriced("15.00")).toBe(true);
  });
});

describe("a bill guests are splitting on their phones", () => {
  const phone = cardPaymentOf({ id: "phone", entry: "online", kind: "share", tip: "2.50" });
  const splitBill = (tip: GuestSplit["tip"], tips: string[]) => ({
    ...bill,
    payments: [phone],
    split: { left: 2, paid: 1, shares: ["24.44", "24.43"], tips, tip },
  });
  /** What the next guest pays as a tip without being asked, null when they are asked. */
  const taken = (guests: ShareGuests, on: ReturnType<typeof splitBill>) => {
    guests.ask("share");
    return guests.takeTableTip(guests.share("24.44", { paidCount: 0 }, "2", on), on);
  };

  it("gives the next guest the box's part of its tip, also after a phone has paid", () => {
    const split = splitBill({ amount: "7.50" }, ["1.25", "1.24"]);
    const untold = new ShareGuests(() => new TableTip());
    expect(opens(untold, split)).toEqual({ tip: "1.25" });
    for (const guests of [untold, agreed(null), agreed(10)])
      expect(taken(guests, split)).toBe("1.25");
  });

  it("gives them the percentage the phones chose, over the one picked on the till", () => {
    expect(taken(agreed(10), splitBill({ percent: 5 }, ["1.22", "1.22"]))).toBe("1.22");
  });

  it("shares out the till's percentage where the phones chose no tip, and asks after a typed one", () => {
    const split = splitBill(null, ["0.00", "0.00"]);
    expect(taken(agreed(10), split)).toBe("2.44");
    expect(taken(agreed(null), split)).toBeNull();
  });

  it("asks nobody again until the box's part for them changes", () => {
    const guests = new ShareGuests(() => new TableTip());
    const split = splitBill({ amount: "7.50" }, ["1.25", "1.24"]);
    const share = (on: typeof split) => (amount: string) =>
      guests.share(amount, { paidCount: 0 }, "2", on);
    taken(guests, split);
    expect(guests.outdated({ applied: "24.44" }, share(split), split)).toBeNull();
    const paid = splitBill({ amount: "7.50" }, ["1.20", "1.20"]);
    expect(guests.outdated({ applied: "24.44" }, share(paid), paid)).toBe("turn");
  });
});
