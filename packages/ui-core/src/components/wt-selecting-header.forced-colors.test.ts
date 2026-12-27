import { afterEach, beforeEach, expect, test } from "vitest";
import { cleanup, elementPixels, emulateForcedColours, mount } from "../test-helpers.js";
import "./wt-selecting-header.js";

beforeEach(() => emulateForcedColours("active"));
afterEach(async () => {
  cleanup();
  await emulateForcedColours(null);
});

test("the open bar keeps a drawn bottom edge, and its height, under forced colours", async () => {
  const el = await mount('<wt-selecting-header open label="3 selected" cancel-label="Cancel">');
  el.parentElement!.style.padding = "8px";
  const box = el.getBoundingClientRect();
  expect(box.height).toBe(56);
  const at = await elementPixels(el.parentElement!);
  const x = box.left + 4;
  const edge = at(x, box.bottom - 0.5);
  expect(edge).not.toEqual(at(x, box.bottom - 3));
  expect(edge).not.toEqual(at(x, box.bottom + 2));
});
