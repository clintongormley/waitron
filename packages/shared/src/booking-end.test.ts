import { expect, it } from "vitest";
import { keepsSetEnd } from "./index.js";

it.each([
  ["21:00", "23:30", "22:15", true],
  ["21:00", "23:30", "23:30", false],
  ["21:00", "23:30", "00:45", false],
  ["22:00", "00:30", "22:30", true],
  ["22:00", "00:30", "00:15", true],
  ["00:45", "02:00", "21:00", true],
  ["23:00", "06:00", "23:30", true],
  ["05:00", "07:00", "08:00", false],
  ["05:00", "07:00", "05:00", true],
])("an arrival at %s with a set end of %s, moved to %s, keeps it: %s", (from, until, time, kept) =>
  expect(keepsSetEnd({ from, until }, time, "06:00")).toBe(kept),
);
