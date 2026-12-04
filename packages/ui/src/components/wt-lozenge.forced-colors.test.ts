import { afterEach, beforeEach, expect, test } from "vitest";
import { cleanup, elementPixels, emulateForcedColours, mount } from "../test-helpers.js";
import "./wt-lozenge.js";

beforeEach(() => emulateForcedColours("active"));
afterEach(async () => {
  cleanup();
  await emulateForcedColours(null);
});

const TONES = ["neutral", "current", "success", "warning", "danger"] as const;
const badge = (tone: string, plain = false) =>
  `<div style="padding: 8px${plain ? "; --wt-lozenge-plain: true" : ""}"><wt-lozenge tone="${tone}">Unavailable</wt-lozenge></div>`;
const chipOf = (box: Element) =>
  box.querySelector("wt-lozenge")!.shadowRoot!.querySelector<HTMLElement>("span")!;

test.each(TONES)("the %s badge keeps a drawn edge under forced colours", async (tone) => {
  const box = await mount(badge(tone));
  const drawn = chipOf(box).getBoundingClientRect();
  const at = await elementPixels(box);
  const x = drawn.left + drawn.width / 2;
  const edge = at(x, drawn.top + 0.5);
  expect(edge).not.toEqual(at(x, drawn.top - 2));
  expect(edge).not.toEqual(at(x, drawn.top + 2.5));
});

test.each(TONES)("the %s badge is the same size with the theme on or off", async (tone) => {
  const forced = chipOf(await mount(badge(tone))).getBoundingClientRect();
  cleanup();
  await emulateForcedColours("none");
  const plain = chipOf(await mount(badge(tone))).getBoundingClientRect();
  expect([forced.width, forced.height]).toEqual([plain.width, plain.height]);
});

test.each(TONES)("a plain %s badge draws no edge under forced colours", async (tone) => {
  const drawn = getComputedStyle(chipOf(await mount(badge(tone, true))));
  expect(drawn.borderTopStyle).toBe("none");
  expect([drawn.paddingTop, drawn.paddingLeft]).toEqual(["0px", "0px"]);
});
