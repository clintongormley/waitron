import { describe, expect, it } from "vitest";
import * as shared from "./index.js";
import { perDishExtraPicks, perDishOptionQuantity } from "./quantity.js";

describe("perDishOptionQuantity", () => {
  it("recovers the per-dish count from a combined child quantity", () => {
    // combined 6 = dish 3 × per-option 2 → 2 per dish
    expect(perDishOptionQuantity("6", "3")).toBe(2);
  });

  it("returns 1 for a plain modifier on a multi-quantity dish", () => {
    // combined 3 = dish 3 × per-option 1 → 1 per dish
    expect(perDishOptionQuantity("3", "3")).toBe(1);
  });

  it("returns the per-option count on a single dish", () => {
    // combined 2 = dish 1 × per-option 2 → 2 per dish
    expect(perDishOptionQuantity("2", "1")).toBe(2);
  });

  it("returns 1 for degenerate inputs rather than NaN/Infinity", () => {
    expect(perDishOptionQuantity("2", "0")).toBe(1);
    expect(perDishOptionQuantity("x", "3")).toBe(1);
  });
});

describe("perDishExtraPicks", () => {
  it("divides an extra's stored quantity by its dish quantity", () => {
    expect(perDishExtraPicks("6", "3", "1")).toBe(2);
  });

  it("counts an extra whose price covers several units once per price", () => {
    // stored 12 = dish 3 × 2 picks × 2 units a price
    expect(perDishExtraPicks("12", "3", "2")).toBe(2);
  });

  it("rounds to a whole pick", () => {
    expect(perDishExtraPicks("5", "3", "1")).toBe(2);
  });
});

it("joins a formatted quantity and its name through the public formatter", () => {
  expect(shared).toHaveProperty("formatQuantityName", expect.any(Function));
  expect(shared.formatQuantityName("2", "Croquette")).toBe("2 × Croquette");
  expect(shared.formatQuantityName("1 000", "Croquettes")).toBe("1 000 × Croquettes");
  expect(shared.formatQuantityName("0,35", "Fish", "kg")).toBe("0,35 kg Fish");
});

it("leads a name with its amount, in the unit where there is one, through the public formatter", () => {
  expect(shared).toHaveProperty("quantityLead", expect.any(Function));
  expect(shared.quantityLead("2")).toBe("2 × ");
  expect(shared.quantityLead("-1", null)).toBe("-1 × ");
  expect(shared.quantityLead("0,35", "kg")).toBe("0,35 kg ");
  expect(shared.quantityLead("-0,35", "kg")).toBe("-0,35 kg ");
  expect(shared.quantityLead("")).toBe("");
  expect(shared.quantityLead("", "kg")).toBe("");
});

it("keeps the amount with the last word of the dish and omits only a single count or no amount", () => {
  const label = shared.formatNameWithQuantity;
  expect(label("2", "Green salad")).toBe("Green salad\u00a0×\u00a02");
  expect(label("1", "Salad")).toBe("Salad");
  expect(label("", "Salad")).toBe("Salad");
  expect(label("1", "Fish", "kg")).toBe("Fish\u00a01\u00a0kg");
  expect(label("0,5", "Fish", "kg")).toBe("Fish\u00a00,5\u00a0kg");
  expect(label("-1", "Salad")).toBe("Salad\u00a0×\u00a0-1");
});

it("shows a single count when asked to, and still nothing for no amount", () => {
  const label = shared.formatNameWithQuantity;
  expect(label("1", "Tortilla", "", true)).toBe("Tortilla\u00a0×\u00a01");
  expect(label("", "Tortilla", "", true)).toBe("Tortilla");
});

it("limits guest cuts to five kilograms without limiting liquid measures", () => {
  expect(shared.guestQuantityLimit("kg")).toBe(5);
  expect(shared.guestQuantityLimit("g")).toBe(5000);
  expect(shared.guestQuantityLimit("mg")).toBe(5000000);
  expect(shared.guestQuantityLimit("l")).toBe(Infinity);
  expect(shared.guestQuantityLimit("ml")).toBe(Infinity);
  expect(shared.guestQuantityLimit(null)).toBe(Infinity);
});
