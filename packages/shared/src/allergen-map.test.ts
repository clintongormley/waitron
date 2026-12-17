import { describe, expect, it } from "vitest";
import { allergyClashes, canonicalAllergens } from "./allergen-map.js";

describe("A669 clash codes", () => {
  it("intersects codes in stable order without treating different kinds as an exemption", () => {
    const matches = allergyClashes(
      { milk: {}, gluten: { kinds: ["wheat"] }, eggs: {} },
      { gluten: { kinds: ["barley"] }, milk: {}, fish: {} },
    );
    expect(Object.keys(matches)).toEqual(["gluten", "milk"]);
    expect(matches).toEqual({ gluten: { kinds: ["wheat"] }, milk: {} });
  });

  it("does not turn unknown or reviewed-empty nutrition into a clash", () => {
    expect(allergyClashes(null, { milk: {} })).toEqual({});
    expect(allergyClashes({}, { milk: {} })).toEqual({});
    expect(allergyClashes({ milk: {} }, {})).toEqual({});
  });

  it("returns only the allergens shared with each individual list", () => {
    const avoids = { milk: {}, eggs: {}, fish: {} };
    expect(allergyClashes({ milk: {} }, avoids)).toEqual({ milk: {} });
    expect(allergyClashes({ eggs: {} }, avoids)).toEqual({ eggs: {} });
    expect(allergyClashes({ fish: {} }, avoids)).toEqual({ fish: {} });
  });
});

it("orders codes and merges kinds across the dish and its extras", () => {
  const allergens = canonicalAllergens([
    { nuts: { kinds: ["walnuts"] }, milk: {} },
    null,
    { nuts: { kinds: ["almonds", "walnuts"] } },
  ]);
  expect(Object.keys(allergens)).toEqual(["milk", "nuts"]);
  expect(allergens.nuts).toEqual({ kinds: ["almonds", "walnuts"] });
});
