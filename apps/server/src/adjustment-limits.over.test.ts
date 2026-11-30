import { describe, expect, it } from "vitest";
import type { AdjustmentReason, CompRequest } from "@waitron/adjustments";
import { decimal } from "@waitron/shared";
import { overReasonAmount } from "./adjustment-limits.js";

const reason: AdjustmentReason = {
  id: "reason",
  name: "Guest complaint",
  names: {},
  kind: "comp",
  actions: ["discount_percent"],
  maxPercentBp: 2000,
  maxAmount: decimal("30.00"),
  noteRequired: false,
  position: 0,
};

const request = (more: Partial<CompRequest>): CompRequest => ({
  action: "discount_percent",
  reduction: decimal("50.00"),
  actorPermissions: new Set(),
  note: null,
  takesAll: false,
  standingOnBill: decimal("0.00"),
  dishes: [],
  billComped: decimal("0.00"),
  billLimit: { maxAmount: null },
  ...more,
});

describe("how far a discount takes its reason past the reason's amount", () => {
  it("measures the reason's limit by what the reason already has off the bill and the discount", () => {
    expect(overReasonAmount(reason, request({ standingOnBill: decimal("5.00") }))).toBe("25.00");
  });

  it("ignores everything else off the bill, which the bill's own limit measures", () => {
    const req = request({
      reduction: decimal("10.00"),
      billComped: decimal("60.00"),
      billLimit: { maxAmount: decimal("40.00") },
    });
    expect(overReasonAmount(reason, req)).toBeNull();
  });

  it("answers null when the reason's amount is not passed, so only a dish's floor can be", () => {
    expect(overReasonAmount(reason, request({ reduction: decimal("10.00") }))).toBeNull();
    expect(overReasonAmount({ ...reason, maxAmount: null }, request({}))).toBeNull();
  });
});
