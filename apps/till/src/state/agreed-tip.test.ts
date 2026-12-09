import { describe, expect, it } from "vitest";
import { addDecimal, decimal, sumDecimals } from "@waitron/shared";
import type { BillPaymentView } from "../api/payments-api.js";
import { agreedShareTip, billTips, type AgreedTip } from "./agreed-tip.js";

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
const refund = (tipAmount: string, state: "completed" | "pending" = "completed") =>
  ({ appliedAmount: "0.00", tipAmount, state }) as BillPaymentView["refunds"][number];

const typed: AgreedTip = { kind: "total", tip: "6.70", tipsThen: "0.00" };
const part = (agreed: AgreedTip | null, payments: BillPaymentView[], guestsLeft: number) =>
  agreedShareTip(agreed, { share: "24.44", tipsNow: billTips(payments), guestsLeft });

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

describe("billTips", () => {
  it("is nothing on a bill nobody has paid on", () => {
    expect(billTips([])).toBe("0.00");
  });

  it("adds the tips received and those being taken, and none of a declined or failed card's", () => {
    expect(
      billTips([
        received("2.24"),
        payment({ state: "pending", tip: "2.23" }),
        payment({ state: "declined", tip: "5.00" }),
        payment({ state: "failed", tip: "7.00" }),
      ]),
    ).toBe("4.47");
  });

  it("takes off a tip given back, and not one whose refund has not gone through", () => {
    expect(
      billTips([
        received("2.24", { refunds: [refund("2.24")] }),
        received("2.23", { refunds: [refund("1.00"), refund("1.23", "pending")] }),
      ]),
    ).toBe("1.23");
  });
});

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

  it("leaves the last guest what the others' own choices left", () => {
    expect(part(typed, [received("1.00"), received("0.00")], 1)).toEqual({ tip: "5.70" });
  });

  it("counts a refunded tip as unpaid again", () => {
    expect(part(typed, [received("2.24", { refunds: [refund("2.24")] })], 2)).toEqual({
      tip: "3.35",
    });
  });

  it("counts a card still being taken, and never a declined one", () => {
    expect(part(typed, [payment({ state: "pending", tip: "2.24" })], 2)).toEqual({ tip: "2.23" });
    expect(part(typed, [payment({ state: "declined", tip: "2.24" })], 3)).toEqual({ tip: "2.24" });
  });

  it("does not count tips on the bill before it was agreed", () => {
    const before = [received("4.00")];
    const agreed: AgreedTip = { kind: "total", tip: "6.70", tipsThen: billTips(before) };
    expect(inTurn(agreed, 3, before)).toEqual(["2.24", "2.23", "2.23"]);
  });

  it("never shares out more than was agreed when a tip from before it is given back", () => {
    const agreed: AgreedTip = { kind: "total", tip: "6.70", tipsThen: "4.00" };
    expect(part(agreed, [received("4.00", { refunds: [refund("4.00")] })], 1)).toEqual({
      tip: "6.70",
    });
  });

  it("leaves no part once it is all paid, more than it is paid, or no guest is left", () => {
    expect(part(typed, [received("6.70")], 2)).toBeNull();
    expect(part(typed, [received("10.00")], 2)).toBeNull();
    expect(part(typed, [], 0)).toBeNull();
  });
});

describe("an agreed percentage", () => {
  const agreed: AgreedTip = { kind: "percent", percent: 10 };
  const on = (share: string | null) =>
    agreedShareTip(agreed, { share, tipsNow: "50.00", guestsLeft: 2 });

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

it("gives no part when nothing was agreed", () => {
  expect(part(null, [], 3)).toBeNull();
});
