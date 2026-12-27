import { describe, expect, it } from "vitest";
import { splitGross } from "@waitron/menu";
import { decimal } from "@waitron/shared";
import { advancesWithin } from "./advances-within.js";
import type { BillAdvances } from "./bill-advances.js";

const BILL = "the bill";
const OTHER = "another bill";

const credit = (saleId: string, amount: string) => {
  const gross = decimal(amount);
  const rate = decimal("10.00");
  return {
    saleId,
    invoiceNumber: saleId,
    issuedAt: "2026-03-01T11:00:00.000Z",
    groups: [{ rate, ...splitGross(gross, rate) }],
    gross,
  };
};

/** The bill's advances, 20.00 then 10.00, and another bill's of 20.00. */
const advances: BillAdvances = {
  credits: new Map([
    [BILL, [credit("first", "20.00"), credit("second", "10.00")]],
    [OTHER, [credit("theirs", "20.00")]],
  ]),
  payments: new Map(),
};

const within = (meal: string) => {
  const cut = advancesWithin(advances, BILL, decimal(meal));
  expect(cut.credits.get(OTHER)).toEqual([credit("theirs", "20.00")]);
  return cut.credits.get(BILL);
};

describe("a bill's advances taking off no more than its meal", () => {
  it("cuts the newest first", () => {
    expect(within("23.00")).toEqual([credit("first", "20.00"), credit("second", "3.00")]);
  });

  it("keeps one cut to 0.00", () => {
    expect(within("16.00")).toEqual([credit("first", "16.00"), credit("second", "0.00")]);
    expect(within("0.00")).toEqual([credit("first", "0.00"), credit("second", "0.00")]);
  });

  it("changes nothing on a meal they do not exceed, keeping a split its corrections moved a cent", () => {
    const filed = {
      ...credit("first", "20.00"),
      groups: [{ rate: decimal("10.00"), base: decimal("18.19"), tax: decimal("1.81") }],
    };
    const cut = advancesWithin(
      { ...advances, credits: new Map([[BILL, [filed]]]) },
      BILL,
      decimal("20.00"),
    );
    expect(cut.credits.get(BILL)).toEqual([filed]);
  });
});
