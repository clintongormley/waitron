import { expect, it } from "vitest";
import { foldForUniqueness } from "./fold-for-uniqueness.js";

it("ignores surrounding spaces when comparing names", () => {
  expect(foldForUniqueness("  Ada  ")).toBe("ada");
});
