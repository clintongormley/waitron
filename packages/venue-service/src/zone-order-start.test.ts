import { expect, it } from "vitest";
import { effectiveOrderStart } from "./zone-order-start.js";

it.each([
  ["counter", "counter"],
  ["table", "table"],
  [null, "table"],
  [undefined, "table"],
] as const)("resolves zone %s to %s", (zone, expected) => {
  expect(effectiveOrderStart(zone)).toBe(expected);
});
