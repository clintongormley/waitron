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
