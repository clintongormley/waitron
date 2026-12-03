import { expect, it } from "vitest";
import { CALENDAR_COLOURS } from "@waitron/shared";
import { calendarColourChoices, CALENDAR_COLOUR_TOKENS } from "./calendar-colour-choices.js";

it("offers every calendar colour in order, painted from its palette fill and named by the label function", () => {
  const choices = calendarColourChoices((colour) => `name of ${colour}`);
  expect(choices.map((choice) => choice.value)).toEqual([...CALENDAR_COLOURS]);
  expect(choices.map((choice) => choice.fill)).toEqual(
    CALENDAR_COLOURS.map((colour) => CALENDAR_COLOUR_TOKENS[colour].fill),
  );
  expect(choices.map((choice) => choice.label)).toEqual(
    CALENDAR_COLOURS.map((colour) => `name of ${colour}`),
  );
  expect(choices.every((choice) => (choice.usedBy ?? []).length === 0)).toBe(true);
});

it("names on each colour the users that have it, in the order given", () => {
  const choices = calendarColourChoices(
    (colour) => colour,
    [
      { name: "Lunch", colour: "red" },
      { name: "Dinner", colour: "blue" },
      { name: "Brunch", colour: "red" },
    ],
  );
  const usedBy = Object.fromEntries(choices.map((choice) => [choice.value, choice.usedBy ?? []]));
  expect(usedBy).toEqual({
    red: ["Lunch", "Brunch"],
    orange: [],
    amber: [],
    yellow: [],
    lime: [],
    green: [],
    teal: [],
    cyan: [],
    sky: [],
    blue: ["Dinner"],
    indigo: [],
    purple: [],
    magenta: [],
    pink: [],
    brown: [],
    grey: [],
  });
});

it("a user whose colour is not in the palette marks nothing", () => {
  const choices = calendarColourChoices((colour) => colour, [{ name: "Odd", colour: "beige" }]);
  expect(choices.every((choice) => (choice.usedBy ?? []).length === 0)).toBe(true);
});
