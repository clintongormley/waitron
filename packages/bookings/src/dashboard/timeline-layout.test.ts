import { expect, it } from "vitest";
import type { Booking } from "./client.js";
import { timelineLayout, openingPeriod } from "./timeline-layout.js";

const at = (time: string) => "2026-08-20T" + time + ":00.000Z";
const dinner = { name: "Dinner", startsAt: at("18:00"), endsAt: at("22:00") };
const zones = [
  {
    id: "room",
    name: "Dining room",
    tables: [
      { ids: ["a"], name: "Window", seats: 2 },
      { ids: ["b", "c"], name: "Long table", seats: 6 },
      { ids: ["d"], name: "Corner", seats: 4 },
    ],
  },
  { id: "garden", name: "Garden", tables: [{ ids: ["e"], name: "Outside", seats: null }] },
];

function stay(ids: string[], start = "18:30", end = "20:30"): Booking {
  return {
    id: ids.join("-") + start,
    contactName: "Jo",
    bookingDate: "2026-08-20",
    bookingTime: start,
    arrivesAt: at(start),
    untilAt: at(end),
    tables: ids.map((id) => ({ id, name: id })),
    status: "booked",
    partySize: 5,
    contactPhone: null,
    notes: null,
    tabId: null,
    payments: [],
  };
}

it("spans adjacent rows in plan order and counts a permanent unit only once", () => {
  const party = stay(["c", "a", "b"]);
  const { rows, blocks } = timelineLayout(dinner, zones, [party]);
  expect(rows.map((row) => row.table?.name)).toEqual(["Window", "Long table", "Corner", "Outside"]);
  expect(blocks).toHaveLength(1);
  expect(blocks[0]).toMatchObject({ booking: party, row: 0, span: 2 });
});

it.each([
  ["a", "d"],
  ["d", "e"],
])("repeats the guest across a gap or zone boundary from %s to %s", (a, b) => {
  const party = stay([a, b]);
  const { blocks } = timelineLayout(dinner, zones, [party]);
  expect(blocks.map((block) => [block.row, block.span, block.booking.contactName])).toEqual(
    a === "a"
      ? [
          [0, 1, "Jo"],
          [2, 1, "Jo"],
        ]
      : [
          [2, 1, "Jo"],
          [3, 1, "Jo"],
        ],
  );
});

it("clips each edge, omits stays outside and shares a lane at an exact handover", () => {
  const { blocks, rows } = timelineLayout(dinner, zones, [
    stay(["a"], "20:00", "23:00"),
    stay(["a"], "17:00", "20:00"),
    stay(["a"], "16:00", "18:00"),
    stay(["a"], "22:00", "23:00"),
  ]);
  expect(blocks.map((b) => [b.start, b.end, b.lane, b.clash])).toEqual([
    [0, 120, 0, false],
    [120, 240, 0, false],
  ]);
  expect(rows[0]?.lanes).toBe(1);
});

it("makes room for both parties and marks only the overlapping stays", () => {
  const seated = stay(["a"], "18:00", "19:00");
  seated.status = "seated";
  const { rows, blocks } = timelineLayout(dinner, zones, [
    stay(["a"]),
    seated,
    stay(["a"], "21:00", "22:00"),
  ]);
  expect(rows.map((r) => r.lanes)).toEqual([2, 1, 1, 1]);
  expect(blocks.map((b) => [b.lane, b.clash])).toEqual([
    [0, true],
    [1, true],
    [0, false],
  ]);
});

it("places unassigned parties above the room without calling them double bookings", () => {
  const { rows, blocks } = timelineLayout(dinner, zones, [
    stay([]),
    stay([], "19:00"),
    stay(["a"], "19:30"),
  ]);
  expect(rows[0]).toMatchObject({ table: null, lanes: 2 });
  expect(blocks.map((b) => [b.row, b.clash])).toEqual([
    [0, false],
    [0, false],
    [1, false],
  ]);
});

it("counts a waiting booking whose only table was removed as unassigned", () => {
  const waiting = { ...stay([]), tables: [{ id: null, name: "Old" }] };
  expect(timelineLayout(dinner, zones, [waiting]).rows[0]).toMatchObject({ table: null });
  const seated = { ...waiting, status: "seated" as const };
  expect(timelineLayout(dinner, zones, [seated]).rows[0]).toMatchObject({ table: { name: "Old" } });
});

it("keeps the saved name above the zones when a table is missing from this plan", () => {
  const { rows, blocks } = timelineLayout(dinner, zones, [stay(["gone"]), stay(["a"])]);
  expect(rows[0]).toMatchObject({ zone: null, table: { name: "gone" } });
  expect(blocks.map((b) => b.row)).toEqual([0, 1]);
});

it("shows a separate block on every table when only part of the party is adjacent", () => {
  const { blocks } = timelineLayout(dinner, zones, [stay(["a", "b", "e"])]);
  expect(blocks.map((b) => [b.row, b.span])).toEqual([
    [0, 1],
    [1, 1],
    [3, 1],
  ]);
});

it("keeps a second party visible on one of two joined tables", () => {
  const { blocks } = timelineLayout(dinner, zones, [
    stay(["a", "b"]),
    stay(["c"], "19:00", "21:00"),
  ]);
  expect(blocks.map((b) => [b.row, b.span, b.lane, b.clash])).toEqual([
    [0, 1, 0, false],
    [1, 1, 0, true],
    [1, 1, 1, true],
  ]);
});

it("opens the current service, then the next in a gap, and the last after closing", () => {
  const lunch = { name: "Lunch", startsAt: at("12:00"), endsAt: at("15:00") };
  const periods = [dinner, lunch];
  expect(openingPeriod(periods, Date.parse(at("11:00")))).toBe(lunch);
  expect(openingPeriod(periods, Date.parse(at("14:59")))).toBe(lunch);
  expect(openingPeriod(periods, Date.parse(at("15:00")))).toBe(dinner);
  expect(openingPeriod(periods, Date.parse(at("23:00")))).toBe(dinner);
  expect(openingPeriod([], Date.parse(at("12:00")))).toBeUndefined();
});
