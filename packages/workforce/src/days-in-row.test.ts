import { it, expect } from "vitest";
import { addDay } from "@waitron/shared";
import { daysInRow } from "./days-in-row.js";
const day = (i: number) => addDay("2027-01-04", i);
const source = { kind: "profile" as const, name: "Bar" };
function run(start: number, length: number, maxDaysInRow: number | null = 6) {
  const shifts = Array.from({ length }, (_, i) => ({
    businessDay: day(start + i),
    shiftId: String(i),
  }));
  return daysInRow("p", shifts, [day(0), day(7), day(14)], () => ({
    figures: { maxDaysInRow },
    source: () => source,
  }));
}
it("counts a run across draft and published weeks", () => {
  expect(run(3, 6)).toEqual([]);
  expect(run(3, 7)).toEqual([
    {
      kind: "days_in_row",
      personId: "p",
      shiftId: "6",
      businessDay: day(9),
      days: 7,
      mostDays: 6,
      source,
    },
  ]);
  expect(run(0, 10).map((b) => [b.shiftId, b.days])).toEqual([
    ["6", 10],
    ["7", 10],
  ]);
});
it("allows fourteen days and respects off", () => {
  expect(run(0, 14, 14)).toEqual([]);
  expect(run(0, 15, 14)).toMatchObject([{ shiftId: "14" }]);
  expect(run(0, 15, null)).toEqual([]);
});
it("counts a split day once, warns on its first shift and resets after a gap", () => {
  const shifts = [0, 1, 1, 3, 4].map((i, j) => ({ businessDay: day(i), shiftId: String(j) }));
  expect(
    daysInRow("p", shifts, [day(0)], () => ({
      figures: { maxDaysInRow: 1 },
      source: () => source,
    })),
  ).toMatchObject([
    { shiftId: "1", days: 2 },
    { shiftId: "4", days: 2 },
  ]);
});
