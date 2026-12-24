import { expect, it } from "vitest";
import { HARDWARE_UNITS, isBuiltInUnit } from "./hardware-unit.js";

it("takes a unit with any code as built in, and one without a code as the venue's own", () => {
  expect(HARDWARE_UNITS.map((hardwareUnit) => isBuiltInUnit({ hardwareUnit }))).toEqual([
    true,
    true,
    true,
    true,
    true,
  ]);
  expect(isBuiltInUnit({ hardwareUnit: null })).toBe(false);
  expect(isBuiltInUnit({})).toBe(false);
});
