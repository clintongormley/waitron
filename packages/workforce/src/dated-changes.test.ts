import { expect, it } from "vitest";
import { applyFrom, inForce, nextAfter, type Dated } from "./dated-changes.js";

type Terms = Dated & { minutesPerWeek: number };
const first: Terms = { id: "spring", startsOn: "2026-03-01", minutesPerWeek: 1800 };
const last: Terms = { id: "autumn", startsOn: "2026-09-01", minutesPerWeek: 2400 };
const rows = [first, last];

it("changes terms on the start day and only reports a later change as next", () => {
  expect(inForce(rows, "2026-02-28")).toBeUndefined();
  expect(nextAfter(rows, "2026-02-28")).toEqual(first);
  expect(inForce(rows, "2026-08-31")).toEqual(first);
  expect(nextAfter(rows, "2026-08-31")).toEqual(last);
  expect(inForce(rows, "2026-09-01")).toEqual(last);
  expect(nextAfter(rows, "2026-09-01")).toBeUndefined();
  expect(inForce(rows, "2026-09-02")).toEqual(last);
});

it("corrects the existing entry on the same day without losing its id", () => {
  expect(applyFrom(rows, "2026-03-01", { minutesPerWeek: 900 })).toEqual([
    { id: "spring", startsOn: "2026-03-01", minutesPerWeek: 900 },
    last,
  ]);
  expect(first.minutesPerWeek).toBe(1800);
});

it("inserts a change between two dates without overwriting the planned change", () => {
  const changed = applyFrom(rows, "2026-06-01", { minutesPerWeek: 1200 });
  expect(changed).toEqual([
    first,
    { id: null, startsOn: "2026-06-01", minutesPerWeek: 1200 },
    last,
  ]);
  expect(rows).toHaveLength(2);
});
