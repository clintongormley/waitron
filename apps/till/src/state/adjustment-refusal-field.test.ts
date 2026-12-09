import { describe, expect, it } from "vitest";
import { refusalField } from "./adjustment-refusal-field.js";

describe("refusalField", () => {
  it("names the field each refusal belongs to", () => {
    expect(refusalField("adjustment.note_required", "comp", false)).toBe("note");
    expect(refusalField("adjustment.exceeds_amount", "discount", false)).toBe("value");
    expect(refusalField("adjustment.over_limit", "comp", false)).toBeNull();
    expect(refusalField("adjustment.action_not_allowed", "comp", false)).toBe("reason");
    expect(refusalField("adjustment_reason.not_found", "comp", false)).toBe("reason");
    expect(refusalField("adjustment.weighed_partial", "discount", true)).toBe("quantity");
    expect(refusalField("adjustment.quantity_invalid", "comp", true)).toBe("quantity");
    expect(refusalField("adjustment.quantity_invalid", "comp", false)).toBeNull();
    expect(refusalField("adjustment.exceeds_amount", "comp", false)).toBeNull();
    expect(refusalField("adjustment.no_reduction", "discount", false)).toBe("value");
    expect(refusalField("adjustment.no_reduction", "comp", true)).toBeNull();
    expect(refusalField("adjustment.free_not_allowed", "discount", false)).toBe("value");
    expect(refusalField("adjustment.free_not_allowed", "comp", false)).toBeNull();
    expect(refusalField("bill.received_exceeds_total", "comp", false)).toBeNull();
  });
});
