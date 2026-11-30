import { afterEach, beforeEach, expect, test } from "vitest";
import { cleanup, elementPixels, emulateForcedColours, mount } from "../test-helpers.js";
import "./wt-course-heading.js";

beforeEach(() => emulateForcedColours("active"));
afterEach(async () => {
  cleanup();
  await emulateForcedColours(null);
});

const MARKS = [
  ["sent", "Sent"],
  ["now", "sends now"],
  ["held", "held · fire later"],
] as const;
const heading = (mark: string, label: string) =>
  `<wt-course-heading mark="${mark}" mark-label="${label}">Drinks</wt-course-heading>`;
const pill = (el: Element) => el.shadowRoot!.querySelector<HTMLElement>('[part="mark"]')!;

test.each(MARKS)("the %s mark keeps a drawn edge under forced colours", async (mark, label) => {
  const el = await mount(heading(mark, label));
  const box = pill(el).getBoundingClientRect();
  const at = await elementPixels(el);
  const x = box.left + box.width / 2;
  const edge = at(x, box.top + 0.5);
  expect(edge).not.toEqual(at(x, box.top - 2));
  expect(edge).not.toEqual(at(x, box.top + 2.5));
});

test.each(MARKS)("the %s mark is the same size with the theme on or off", async (mark, label) => {
  const forced = pill(await mount(heading(mark, label))).getBoundingClientRect();
  cleanup();
  await emulateForcedColours("none");
  const plain = pill(await mount(heading(mark, label))).getBoundingClientRect();
  expect([forced.width, forced.height]).toEqual([plain.width, plain.height]);
});
