import { afterEach, expect, it } from "vitest";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { rememberedColourChoices } from "./calendar-colours.js";

const startingLocale = currentLocale();
afterEach(() => setLocale(startingLocale));

it("remembered choices are the same array for the same users in the same language", () => {
  const choicesFor = rememberedColourChoices((colour) => colour);
  const users = [{ name: "Lunch", colour: "red" }];
  const first = choicesFor(users);
  expect(choicesFor(users)).toBe(first);
  expect(first.find((choice) => choice.value === "red")?.usedBy).toEqual(["Lunch"]);
});

it("remembered choices are built again for a new users array", () => {
  const choicesFor = rememberedColourChoices((colour) => colour);
  const first = choicesFor([{ name: "Lunch", colour: "red" }]);
  const next = choicesFor([{ name: "Dinner", colour: "blue" }]);
  expect(next).not.toBe(first);
  expect(next.find((choice) => choice.value === "blue")?.usedBy).toEqual(["Dinner"]);
  expect(next.find((choice) => choice.value === "red")?.usedBy).toEqual([]);
});

it("remembered choices are built again, with new labels, when the language changes", () => {
  setLocale("en");
  const choicesFor = rememberedColourChoices((colour) => `${currentLocale()} ${colour}`);
  const users = [{ name: "Lunch", colour: "red" }];
  const english = choicesFor(users);
  setLocale("es");
  const spanish = choicesFor(users);
  expect(spanish).not.toBe(english);
  expect(spanish[0]!.label).toBe("es red");
  expect(english[0]!.label).toBe("en red");
});
