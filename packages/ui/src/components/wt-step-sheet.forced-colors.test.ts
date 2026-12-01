import { afterEach, beforeEach, expect, test } from "vitest";
import { cleanup, emulateForcedColours, mount } from "../test-helpers.js";
import type { WtStepSheet } from "./wt-step-sheet.js";
import "./wt-step-sheet.js";

beforeEach(() => emulateForcedColours("active"));
afterEach(async () => {
  cleanup();
  await emulateForcedColours(null);
});

test("the sheet's top edge stays visible when forced colours remove its shadow", async () => {
  const el = (await mount(
    '<wt-step-sheet heading="Why?"><button>Entry error</button></wt-step-sheet>',
  )) as WtStepSheet;
  el.open = true;
  await el.updateComplete;
  const edge = getComputedStyle(el.shadowRoot!.querySelector('[part="sheet"]')!);
  expect(edge.boxShadow).toBe("none");
  expect(edge.borderTopStyle).toBe("solid");
  expect(edge.borderTopWidth).toBe("1px");
  expect(edge.borderTopColor).not.toBe(edge.backgroundColor);
});
