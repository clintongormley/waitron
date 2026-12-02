import { afterEach, beforeEach, expect, test } from "vitest";
import { cleanup, emulateForcedColours, mount } from "../test-helpers.js";
import "./wt-answer-row.js";

beforeEach(() => emulateForcedColours("active"));
afterEach(async () => {
  cleanup();
  await emulateForcedColours(null);
});

test("the line under stays, and the mark keeps an edge at its usual size when its fill is removed", async () => {
  const el = await mount(
    '<wt-answer-row label="Manager special" mark="Manager"></wt-answer-row><wt-answer-row label="Bar"></wt-answer-row>',
  );
  const row = getComputedStyle(el.shadowRoot!.querySelector("button")!);
  expect([row.borderBottomStyle, row.borderBottomWidth]).toEqual(["solid", "1px"]);
  expect(row.borderBottomColor).not.toBe(row.backgroundColor);
  const mark = getComputedStyle(el.shadowRoot!.querySelector('[part~="mark"]')!);
  expect([mark.borderTopStyle, mark.borderTopWidth]).toEqual(["solid", "1px"]);
  expect(mark.borderTopColor).not.toBe(mark.backgroundColor);
  expect([mark.paddingTop, mark.paddingLeft]).toEqual(["1px", "7px"]);
});
