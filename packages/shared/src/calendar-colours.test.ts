import { expect, it } from "vitest";
import { firstUnusedCalendarColour } from "./calendar-colours.js";

it("suggests colours in the Calendar's automatic order and starts over at blue", () => {
  const order = [
    "blue",
    "green",
    "purple",
    "amber",
    "teal",
    "pink",
    "sky",
    "brown",
    "indigo",
    "lime",
    "magenta",
    "cyan",
    "orange",
    "yellow",
    "red",
    "grey",
  ];
  const used = order.map((colour) => ({ colour }));
  expect(order.map((_, index) => firstUnusedCalendarColour(used.slice(0, index)))).toEqual(order);
  expect(firstUnusedCalendarColour(used)).toBe("blue");
});
