import { expect, it } from "vitest";
import { effectiveDefaultLabelId } from "./option-default.js";

const labels = [
  { id: "rare", available: true },
  { id: "medium", available: true },
  { id: "well", available: false },
];

it.each([null, "well", "removed"])("leaves the choice blank for %s", (named) => {
  expect(effectiveDefaultLabelId(labels, named)).toBeNull();
});

it("selects only the named available answer", () => {
  expect(effectiveDefaultLabelId(labels, "medium")).toBe("medium");
});
