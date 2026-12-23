import { expect, it } from "vitest";
import { choiceRuleText } from "./choice-rule.js";
import { guestMenuWords } from "./i18n/guest-menu.js";

const { text } = guestMenuWords("en", "en");
const word = (key: string) => text[key]!;

it("requires one choice when no limits are supplied", () => {
  expect(choiceRuleText(word)).toBe("Choose one");
});

it.each([
  [0, null, "Optional"],
  [0, 1, "Choose up to one"],
  [0, 3, "Choose up to 3"],
  [1, 1, "Choose one"],
  [2, 2, "Choose 2"],
  [2, null, "Choose at least 2"],
  [1, 3, "Choose 1 to 3"],
  [2, 4, "Choose 2 to 4"],
])("describes a minimum of %s and a maximum of %s", (min, max, expected) => {
  expect(choiceRuleText(word, min, max)).toBe(expected);
});
