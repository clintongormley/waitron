import { describe, expect, it } from "vitest";
import { readableQuantity, type HardwareUnit } from "./index.js";

describe("readableQuantity", () => {
  it.each<[string, HardwareUnit, string, HardwareUnit]>([
    ["0.200", "kg", "200", "g"],
    ["0.999", "kg", "999", "g"],
    ["1.000", "kg", "1", "kg"],
    ["1.005", "kg", "1.005", "kg"],
    ["1.250", "kg", "1.25", "kg"],
    ["1234.500", "kg", "1234.5", "kg"],
    ["0", "kg", "0", "g"],
    ["0.001", "kg", "1", "g"],
    ["-0.350", "kg", "-350", "g"],
    ["-0.999", "kg", "-999", "g"],
    ["-1.000", "kg", "-1", "kg"],
    ["-1.250", "kg", "-1.25", "kg"],
    ["200", "g", "200", "g"],
    ["200.000", "g", "200", "g"],
    ["999", "g", "999", "g"],
    ["1000", "g", "1", "kg"],
    ["1250", "g", "1.25", "kg"],
    ["-1000", "g", "-1", "kg"],
    ["0.950", "l", "950", "ml"],
    ["0.999", "l", "999", "ml"],
    ["1.000", "l", "1", "l"],
    ["1.500", "l", "1.5", "l"],
    ["999", "ml", "999", "ml"],
    ["1000", "ml", "1", "l"],
    ["1500", "ml", "1.5", "l"],
    ["1500", "mg", "1500", "mg"],
    ["1500.000", "mg", "1500", "mg"],
  ])("reads %s %s as %s %s", (quantity, unit, readable, readableUnit) => {
    expect(readableQuantity(quantity, unit)).toEqual({ quantity: readable, unit: readableUnit });
  });

  it.each([null, undefined])("leaves an amount with the unit %s as it was given", (unit) => {
    expect(readableQuantity("0.200", unit)).toEqual({ quantity: "0.200", unit: null });
  });
});
