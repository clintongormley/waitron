import { afterEach, beforeEach, expect, test } from "vitest";
import { cleanup, emulateForcedColours, mount } from "../test-helpers.js";
import "./wt-dish-facts.js";

beforeEach(() => emulateForcedColours("active"));
afterEach(async () => {
  cleanup();
  await emulateForcedColours(null);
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
  expect([drawn.paddingTop, drawn.paddingLeft]).toEqual(["1px", "7px"]);
});
