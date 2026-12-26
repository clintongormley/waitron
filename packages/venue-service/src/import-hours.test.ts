import { expect, it } from "vitest";
import { importHours } from "./import-hours.js";

function hours(weekday: number, start = "10:00", end = "00:00") {
  return {
    id: String(weekday),
    department_id: "bar",
    season_id: "summer",
    weekday,
    kind: "period",
    period_id: "service",
    starts_at: start + ":00",
    ends_at: end + ":00",
  };
}

it("keeps Monday closed and Tuesday morning open when the business day starts at noon", () => {
  const week = [2, 3, 4, 5, 6, 0].map((day) => hours(day));
  const rows = importHours({ opening_hours: week }, "04:00", "12:00");
  const day = (weekday: number) =>
    rows.filter((row) => row.weekday === weekday).map((row) => [row.starts_at, row.ends_at]);
  expect(day(1)).toEqual([["10:00:00", "12:00:00"]]);
  expect(day(0)).toEqual([["12:00:00", "00:00:00"]]);
  expect(day(6)).toEqual([
    ["12:00:00", "00:00:00"],
    ["10:00:00", "12:00:00"],
  ]);
  expect(new Set(rows.map((row) => row.id)).size).toBe(12);
});

it("keeps a whole Sunday beside a closed Monday on its named day, including zone closures", () => {
  const block = hours(0, "04:00", "04:00");
  const zone = {
    ...block,
    id: "zone",
    department_id: null,
    zone_id: "terrace",
    kind: "closed",
    period_id: null,
  };
  expect(importHours({ opening_hours: [block, zone] }, "04:00", "06:00")).toEqual(
    [block, zone].map((row) => ({ ...row, starts_at: "06:00:00", ends_at: "06:00:00" })),
  );
});

it("joins Saturday night to Sunday morning across a redundant 04:07 edge", () => {
  const night = hours(6, "22:00", "04:07");
  const morning = hours(0, "04:07", "07:00");
  const tables = { opening_hours: [night, morning] };
  expect(importHours(tables, "04:07", "04:07")).toEqual(tables.opening_hours);
  expect(importHours(tables, "04:07", "06:00")).toEqual([
    { ...morning, starts_at: "06:00:00" },
    { ...night, ends_at: "06:00:00" },
  ]);
});

it("moves early Sunday hours forward when a noon start moves back to four", () => {
  const overnight = hours(6, "23:00", "10:00");
  expect(importHours({ opening_hours: [overnight] }, "12:00", "04:00")).toEqual([
    { ...overnight, id: expect.any(String), weekday: 0, starts_at: "04:00:00" },
    { ...overnight, ends_at: "04:00:00" },
  ]);
});

it("moves dated paint only to its neighbouring date and names a missing destination", () => {
  const row = { ...hours(1), season_id: null, weekday: null, special_day_date_id: "second" };
  const first = { id: "first", date: "2030-12-19" };
  const second = { id: "second", date: "2030-12-20" };
  const tables = { opening_hours: [row], special_day_dates: [second] };
  expect(() => importHours(tables, "04:00", "12:00")).toThrow(
    expect.objectContaining({ code: "setup.import_hours", params: { date: second.date } }),
  );
  expect(importHours({ ...tables, special_day_dates: [first, second] }, "04:00", "12:00")).toEqual([
    { ...row, id: expect.any(String), starts_at: "12:00:00" },
    { ...row, special_day_date_id: "first", ends_at: "12:00:00" },
  ]);
});

it("names an interior edge off the quarter hour or a clash with another period", () => {
  const seasons = [{ id: "summer", name: "Summer" }];
  for (const opening_hours of [
    [hours(1, "04:07", "10:00")],
    [hours(0, "04:07", "04:07"), { ...hours(1, "05:00", "10:00"), period_id: "other" }],
  ])
    expect(() => importHours({ seasons, opening_hours }, "04:07", "06:00")).toThrow(
      expect.objectContaining({
        code: "setup.import_hours",
        params: expect.objectContaining({ seasonName: "Summer", weekday: 0 }),
      }),
    );
});

it("refuses a morning that would use different hours at a season boundary", () => {
  const seasons = [
    { id: "summer", name: "Summer" },
    { id: "winter", name: "Winter" },
  ];
  expect(() => importHours({ seasons, opening_hours: [hours(1)] }, "04:00", "12:00")).toThrow(
    expect.objectContaining({ code: "setup.import_hours" }),
  );
});

it("names a date when its old end becomes a skipped interior time", () => {
  const date = "2026-03-28";
  const row = {
    ...hours(6, "22:00", "02:30"),
    weekday: null,
    season_id: null,
    special_day_date_id: "eve",
  };
  const tables = { opening_hours: [row], special_day_dates: [{ id: "eve", date }] };
  const clock = { timeZone: "Europe/Madrid", createdAt: "2026-03-01T00:00Z" };
  expect(() => importHours(tables, "02:30", "04:00", clock)).toThrow(
    expect.objectContaining({ code: "setup.import_hours", params: { date } }),
  );
});
