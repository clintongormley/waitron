import { describe, expect, it } from "vitest";
import type { AdjustmentReason, CompRequest } from "@waitron/adjustments";
import { decimal } from "@waitron/shared";
import { overLimit } from "./adjustment-limits.js";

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

describe("how far a discount goes past the limit its approval names", () => {
  it("measures the reason's limit by what the reason already has off the bill and the discount", () => {
    const over = overLimit(reason, request({ standingOnBill: decimal("5.00") }), {
      by: "limit",
      permission: "adjustment.approve",
      limit: { kind: "reason", amount: reason.maxAmount, percentBp: reason.maxPercentBp },
    });
    expect(over).toBe("25.00");
  });

  it("measures the bill's limit by everything off the bill and the discount", () => {
    const over = overLimit(
      reason,
      request({ billComped: decimal("10.00"), billLimit: { maxAmount: decimal("40.00") } }),
      {
        by: "limit",
        permission: "adjustment.approve",
        limit: { kind: "bill", amount: decimal("40.00"), percentBp: null },
      },
    );
    expect(over).toBe("20.00");
  });

  it("answers null when the reason's amount is not passed, so only a dish's floor can be", () => {
    const approval = {
      by: "limit",
      permission: "adjustment.approve",
      limit: { kind: "reason", amount: null, percentBp: 2000 },
    } as const;
    expect(overLimit(reason, request({ reduction: decimal("10.00") }), approval)).toBeNull();
    expect(overLimit({ ...reason, maxAmount: null }, request({}), approval)).toBeNull();
  });
});
