import { expect, it } from "vitest";
import { overlap, clash } from "./room-clash.js";

const first = { from: 1, until: 3, tableIds: ["a", "b"] };
it("allows a table back at the exact end of a stay", () => {
  expect(overlap(first, { from: 3, until: 4 })).toBe(false);
  expect(overlap(first, { from: 0, until: 1 })).toBe(false);
  expect(overlap(first, { from: 0, until: 4 })).toBe(true);
});
it("checks each real table even when the plan joins it differently", () => {
  expect(clash(first, { from: 2, until: 4, tableIds: ["c", "b"] })).toBe(true);
  expect(clash(first, { ...first, tableIds: ["c"] })).toBe(false);
  expect(clash(first, { ...first, from: 3, until: 5 })).toBe(false);
});
