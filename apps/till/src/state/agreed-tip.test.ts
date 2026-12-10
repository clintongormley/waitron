import { describe, expect, it } from "vitest";
import { addDecimal, decimal, sumDecimals } from "@waitron/shared";
import type { BillPaymentView } from "../api/payments-api.js";
import { agreedShareTip, type AgreedTip } from "./agreed-tip.js";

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

const typed: AgreedTip = { kind: "total", tip: "6.70", before: [] };
const part = (agreed: AgreedTip | null, payments: BillPaymentView[], guestsLeft: number) =>
  agreedShareTip(agreed, { share: "24.44", payments, guestsLeft });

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

  it("leaves the last guest what the others' own choices left", () => {
    expect(part(typed, [received("1.00"), received("0.00")], 1)).toEqual({ tip: "5.70" });
  });

  it("counts a refunded tip as unpaid again", () => {
    expect(part(typed, [received("2.24", { refunds: [refund("2.24")] })], 2)).toEqual({
      tip: "3.35",
    });
  });

  it("counts only what is kept of a tip partly given back, and not a refund still going through", () => {
    const tip = received("2.23", { refunds: [refund("1.00"), refund("1.23", "pending")] });
    expect(part(typed, [tip], 1)).toEqual({ tip: "5.47" });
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

  it("leaves no part once it is all paid, more than it is paid, or no guest is left", () => {
    expect(part(typed, [received("6.70")], 2)).toBeNull();
    expect(part(typed, [received("10.00")], 2)).toBeNull();
    expect(part(typed, [], 0)).toBeNull();
  });
});

describe("an agreed percentage", () => {
  const agreed: AgreedTip = { kind: "percent", percent: 10 };
  const on = (share: string | null) =>
    agreedShareTip(agreed, { share, payments: [received("50.00")], guestsLeft: 2 });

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
