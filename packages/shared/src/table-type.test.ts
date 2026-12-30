import { expect, it } from "vitest";
import { lineSeats } from "./index.js";

const two = { seats: 2, lostPerSide: 0 };
const four = { seats: 4, lostPerSide: 1 };

it("loses seats only on sides that touch", () => {
  expect(lineSeats([])).toBe(0);
  expect(lineSeats([four])).toBe(4);
  expect(lineSeats([four, four])).toBe(6);
  expect(lineSeats([four, four, four])).toBe(8);
  expect(lineSeats([two, four])).toBe(5);
});

it("puts the two tables that gain most at the ends, counting no negative seats", () => {
  const narrow = { seats: 4, lostPerSide: 0 };
  const wide = { seats: 4, lostPerSide: 2 };
  const tiny = { seats: 1, lostPerSide: 3 };
  expect(lineSeats([narrow, wide, narrow])).toBe(10);
  expect(lineSeats([tiny, wide, wide])).toBe(4);
  expect(lineSeats([tiny, tiny, tiny])).toBe(0);
  expect(lineSeats([four, wide, wide])).toBe(6);
});
