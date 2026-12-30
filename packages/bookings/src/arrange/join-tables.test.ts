import { expect, it } from "vitest";
import { joins } from "./join-tables.js";
import type { RoomTable } from "./arrange-room.js";
function table(order: number, moveable = true): RoomTable {
  return {
    id: String(order),
    order,
    seats: 4,
    lostPerSide: 1,
    moveable,
    zoneId: "hall",
    beside: { across: [], down: [] },
  };
}
const a = table(1),
  b = table(2),
  c = table(3);
function choices(tables: RoomTable[], party: number) {
  return [...joins(tables, party, () => true)].map((p) => p.tableIds);
}
it("loses two seats per meeting and keeps only necessary tables", () => {
  expect(choices([a, b, c], 8)).toEqual([["1", "2", "3"]]);
  expect(choices([a, b, c], 9)).toEqual([]);
  expect(choices([a, b, c], 6)).toEqual([
    ["1", "2"],
    ["1", "3"],
    ["2", "3"],
  ]);
  expect(choices([a, b, c], 4)).toEqual([]);
});
it("allows only one fixed table", () => {
  expect(choices([table(1, false), b, c], 8)).toHaveLength(1);
  expect(choices([table(1, false), table(2, false), c], 7)).toEqual([]);
  expect(choices([table(1, false), table(2, false), c], 6)).toEqual([
    ["1", "3"],
    ["2", "3"],
  ]);
});
it("keeps joins in one zone and counts the two end seats", () => {
  const small = { ...a, seats: 2, lostPerSide: 0 };
  expect(choices([small, b], 5)).toEqual([["1", "2"]]);
  expect(choices([small, { ...b, zoneId: "garden" }], 5)).toEqual([]);
});
it("favours neighbours over plan order and measures a straight run through the fixed table", () => {
  const middle = { ...b, beside: { across: ["3"], down: ["1"] } };
  const last = { ...c, beside: { across: ["2"], down: [] } };
  expect(choices([a, { ...middle, beside: { across: ["3"], down: [] } }, last], 6)[0]).toEqual([
    "2",
    "3",
  ]);
  const first = { ...a, beside: { across: [], down: ["2"] } };
  expect([...joins([first, middle, last], 8, () => true)][0]?.carried).toBe(1);
  expect([...joins([table(1, false), middle, last], 8, () => true)][0]?.carried).toBe(2);
});
it("does not spend steps on a zone that cannot possibly fit", () => {
  let count = 0;
  expect([
    ...joins([a, b, c], 9, () => {
      count++;
      return true;
    }),
  ]).toEqual([]);
  expect(count).toBe(0);
});
it("takes the tighter join before one earlier on the plan", () => {
  const larger = { ...a, seats: 5 };
  expect(choices([larger, b, c], 6)[0]).toEqual(["2", "3"]);
});
it("counts a short combination when better tables make that size possible", () => {
  const small = { ...a, seats: 2, lostPerSide: 0 };
  let steps = 1;
  expect([...joins([small, b, c], 6, () => steps-- > 0)]).toEqual([]);
  expect(choices([small, b, c], 6)).toEqual([["2", "3"]]);
});
