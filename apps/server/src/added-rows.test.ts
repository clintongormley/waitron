import { describe, expect, it } from "vitest";
import { lowerAdded } from "./added-rows.js";

describe("lowerAdded", () => {
  it("takes part and then all of an added row's money off it, base with gross", () => {
    const left = { gross: 650, base: 591 };
    lowerAdded(left, { gross: -200, base: -182 });
    expect(left).toEqual({ gross: 450, base: 409 });
    lowerAdded(left, { gross: -450, base: -409 });
    expect(left).toEqual({ gross: 0, base: 0 });
  });

  it("takes nothing for a row of 0.00", () => {
    const left = { gross: 650, base: 591 };
    lowerAdded(left, { gross: 0, base: 0 });
    expect(left).toEqual({ gross: 650, base: 591 });
  });

  it.each([
    ["more than is left", { gross: -651, base: -591 }],
    ["base with no gross", { gross: 0, base: -1 }],
    ["money added", { gross: 1, base: 1 }],
  ])("refuses %s, taking nothing", (_name, by) => {
    const left = { gross: 650, base: 591 };
    expect(() => lowerAdded(left, by)).toThrowError(
      expect.objectContaining({ code: "sale.correction_history_unusable" }) as Error,
    );
    expect(left).toEqual({ gross: 650, base: 591 });
  });
});
