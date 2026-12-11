import { describe, expect, it } from "vitest";
import { balanceOf } from "../../test/bill-pay-app.js";
import { ShareGuests } from "./bill-pay-share-guest.js";

const bill = balanceOf({ total: "73.30", outstanding: "73.30" });
const opens = (guests: ShareGuests) => guests.share("24.44", { paidCount: 0 }, "3", bill).opens;

/** Guests who agreed 10%, or a typed total's €6.70 tip, on `bill`. */
function agreed(percent: 10 | null): ShareGuests {
  const guests = new ShareGuests();
  guests.showing(bill);
  guests.agree("6.70", percent, []);
  return guests;
}

describe("the tip agreed on the whole bill", () => {
  it.each([
    [10, { percent: 10 }],
    [null, { tip: "2.24" }],
  ] as const)("is kept while the same bill is read again (%s%%)", (percent, part) => {
    const guests = agreed(percent);
    guests.showing(null);
    guests.showing({ ...bill, revision: 4 });

    expect(opens(guests)).toEqual(part);
  });

  it("is not kept for another bill, even one read after a gap", () => {
    const guests = agreed(10);
    guests.showing(null);
    guests.showing({ ...bill, workingOrderId: "wo-9" });

    expect(opens(guests)).toBeNull();
  });

  it("is kept after dishes were paid for as a percentage, not as a typed total", () => {
    const [percent, total] = [agreed(10), agreed(null)];
    percent.itemsPaid();
    total.itemsPaid();

    expect(opens(percent)).toEqual({ percent: 10 });
    expect(opens(total)).toBeNull();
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

describe("the tip agreed on a printed bill, reopened as another", () => {
  const { agreed: carried } = agreed(10);

  it.each(["before", "after"])(
    "is kept when handed over %s the new bill's balance is read",
    (when) => {
      const guests = new ShareGuests();
      const reopened = { ...bill, workingOrderId: "wo-5" };
      if (when === "after") guests.showing(reopened);
      guests.agreed = carried;
      guests.showing(null);
      guests.showing(reopened);
      expect(opens(guests)).toEqual({ percent: 10 });

      guests.showing({ ...bill, workingOrderId: "wo-9" });
      expect(opens(guests)).toBeNull();
    },
  );
});

describe("a share handed back with a tip", () => {
  const handedBack = (tip: string | null) => {
    const guests = new ShareGuests();
    guests.ask();
    guests.handedBack(tip, "24.44");
    return guests;
  };

  it("has another price only once the box names another amount", () => {
    const guests = handedBack("2.44");
    expect(guests.tipped).toBe(true);
    for (const same of [undefined, "24.44", "24.440"]) expect(guests.repriced(same)).toBe(false);
    expect(guests.repriced("20.00")).toBe(true);
    expect(guests.repriced("24.45")).toBe(true);
  });

  it("has no price to hold to with no tip, or once the waiter or the next guest takes over", () => {
    expect(handedBack(null).repriced("20.00")).toBe(false);
    const waiter = handedBack("2.44");
    waiter.waiterTip(false);
    const next = handedBack("2.44");
    next.ask();
    for (const guests of [waiter, next]) {
      expect(guests.repriced("20.00")).toBe(false);
      expect(guests.tipped).toBe(false);
    }
  });
});
