import { describe, expect, it } from "vitest";
import {
  editedFromTyped,
  groupSummaryText,
  isTypedAmount,
  readableQuantity,
  storedFromTyped,
  typedFromStored,
  typedUnit,
  type HardwareUnit,
} from "./index.js";

describe("readableQuantity", () => {
  it.each<[string, HardwareUnit, string, HardwareUnit]>([
    ["0.200", "kg", "200", "g"],
    ["0.999", "kg", "999", "g"],
    ["1.000", "kg", "1", "kg"],
    ["1.005", "kg", "1.005", "kg"],
    ["1.250", "kg", "1.25", "kg"],
    ["1234.500", "kg", "1234.5", "kg"],
    ["0", "kg", "0", "g"],
    ["-0.350", "kg", "-350", "g"],
    ["-0.999", "kg", "-999", "g"],
    ["-1.000", "kg", "-1", "kg"],
    ["200", "g", "200", "g"],
    ["200.000", "g", "200", "g"],
    ["999", "g", "999", "g"],
    ["1000", "g", "1", "kg"],
    ["-1000", "g", "-1", "kg"],
    ["0.950", "l", "950", "ml"],
    ["0.999", "l", "999", "ml"],
    ["1.000", "l", "1", "l"],
    ["999", "ml", "999", "ml"],
    ["1000", "ml", "1", "l"],
    ["1500", "mg", "1500", "mg"],
    ["1500.000", "mg", "1500", "mg"],
  ])("reads %s %s as %s %s", (quantity, unit, readable, readableUnit) => {
    expect(readableQuantity(quantity, unit)).toEqual({ quantity: readable, unit: readableUnit });
  });

  it.each([null, undefined])("leaves an amount with the unit %s as it was given", (unit) => {
    expect(readableQuantity("0.200", unit)).toEqual({ quantity: "0.200", unit: null });
  });
});

describe("typing an amount", () => {
  it.each<[HardwareUnit, HardwareUnit]>([
    ["kg", "g"],
    ["g", "g"],
    ["mg", "mg"],
    ["l", "ml"],
    ["ml", "ml"],
  ])("types an amount stored in %s as %s", (unit, typed) => {
    expect(typedUnit(unit)).toBe(typed);
  });

  it.each<[string, HardwareUnit, string]>([
    ["200", "kg", "0.2"],
    ["1250", "kg", "1.25"],
    ["1000", "kg", "1"],
    ["1", "kg", "0.001"],
    ["0", "kg", "0"],
    ["200", "g", "200"],
    ["1250", "g", "1250"],
    ["1500", "mg", "1500"],
    ["950", "l", "0.95"],
    ["1500", "l", "1.5"],
    ["1500", "ml", "1500"],
  ])("stores %s typed for %s as %s, and opens it again as typed", (typed, unit, stored) => {
    expect(storedFromTyped(typed, unit)).toBe(stored);
    expect(typedFromStored(stored, unit)).toBe(typed);
  });

  it("drops the zeros at the end of a saved or typed amount", () => {
    expect(typedFromStored("1.250", "kg")).toBe("1250");
    expect(typedFromStored("200.000", "g")).toBe("200");
    expect(storedFromTyped("200.0", "g")).toBe("200");
  });

  it.each(["", "2.", "007.5", "nope"])("shows %j, which is no amount, as it is", (stored) => {
    expect(typedFromStored(stored, "kg")).toBe(stored);
  });

  it("reads 0200 as 200", () => {
    expect(isTypedAmount("0200")).toBe(true);
    expect(storedFromTyped("0200", "kg")).toBe("0.2");
    expect(storedFromTyped("0200", "g")).toBe("200");
    expect(storedFromTyped("000", "g")).toBe("0");
  });

  it.each<[string, HardwareUnit | null, string | undefined, string]>([
    ["0200", "kg", undefined, "0.2"],
    ["50", "kg", "0.050", "0.050"],
    ["75", "kg", "0.050", "0.075"],
    ["200", "kg", "", "0.2"],
    ["12.5", "kg", "0.050", ""],
    ["", "kg", "0.050", ""],
    ["1.", null, "1.000", "1."],
  ])("holds %j typed for %s, saved as %j, as %j", (typed, unit, saved, held) => {
    expect(editedFromTyped(typed, unit, saved)).toBe(held);
  });

  it.each([
    ["200", true],
    ["0", false],
    ["000", false],
    ["", false],
    ["12.5", false],
    ["1.250", false],
    ["1,250", false],
    ["-5", false],
  ])("takes %j as a typed amount: %s", (typed, taken) => {
    expect(isTypedAmount(typed)).toBe(taken);
  });
});

it("words a group's dishes: a known unit in grams, a venue's own as saved, a count bare", () => {
  expect(
    groupSummaryText([
      { name: "Fish", quantity: "0.375", unit: "kg", hardwareUnit: "kg" },
      { name: "Fish", quantity: "0.500", unit: "kg" },
      { name: "Hake", quantity: "1.000", unit: "" },
      { name: "Bread", quantity: "2.000", unit: "" },
    ]),
  ).toBe("Fish\u00a0375\u00a0g, Fish\u00a00.5\u00a0kg, Hake, Bread\u00a0×\u00a02");
});
