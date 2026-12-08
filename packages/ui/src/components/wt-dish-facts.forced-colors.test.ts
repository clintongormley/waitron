import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { cleanup, emulateForcedColours, mount } from "../test-helpers.js";
import "./wt-dish-facts.js";

beforeEach(() => emulateForcedColours("active"));
afterEach(async () => {
  cleanup();
  await emulateForcedColours(null);
});

test("the nutrition chip has a visible edge in forced colours", async () => {
  const el = (await mount(
    '<wt-dish-facts heading="Croquettes">Ham</wt-dish-facts>',
  )) as HTMLElementTagNameMap["wt-dish-facts"];
  el.nutrition = {
    allergens: { milk: {} },
    diets: ["no_fish"],
    locale: "en",
    contains: "Contains",
    dietary: "Dietary",
  };
  await el.updateComplete;
  const chip = page.getByRole("img", { name: "Milk" }).element().parentElement!;
  const drawn = getComputedStyle(chip);
  expect([drawn.borderTopStyle, drawn.borderTopWidth]).toEqual(["solid", "1px"]);
  expect(drawn.borderTopColor).not.toBe(drawn.backgroundColor);
});

test("each pill keeps an edge, at its usual size, when forced colours remove its fill", async () => {
  const el = await mount(
    '<wt-dish-facts heading="Croquettes">Ham<span slot="pills">Gluten</span></wt-dish-facts>',
  );
  const pill = el.querySelector('[slot="pills"]')!;
  const drawn = getComputedStyle(pill);
  expect(drawn.borderTopStyle).toBe("solid");
  expect(drawn.borderTopWidth).toBe("1px");
  expect(drawn.borderTopColor).not.toBe(drawn.backgroundColor);
  expect([drawn.paddingTop, drawn.paddingLeft]).toEqual(["2px", "9px"]);
});
