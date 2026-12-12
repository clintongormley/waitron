import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { cleanup, emulateForcedColours, mount } from "../test-helpers.js";
import type { WtStepSheet } from "./wt-step-sheet.js";
import "./wt-step-sheet.js";

beforeEach(() => emulateForcedColours("active"));
afterEach(async () => {
  cleanup();
  await emulateForcedColours(null);
});

test.each([
  ["", "on its own"],
  ["modal", "in a window"],
])(
  "a sheet's top edge stays visible when forced colours remove its shadow (%s, %s)",
  async (mode) => {
    const el = (await mount(
      `<wt-step-sheet heading="Why?" ${mode}><button>Entry error</button></wt-step-sheet>`,
    )) as WtStepSheet;
    el.open = true;
    await el.updateComplete;
    const edge = getComputedStyle(
      el.shadowRoot!.querySelector("wt-dialog")?.shadowRoot!.querySelector("dialog") ??
        el.shadowRoot!.querySelector('[part="sheet"]')!,
    );
    expect(edge.boxShadow).toBe("none");
    expect(edge.borderTopStyle).toBe("solid");
    expect(edge.borderTopWidth).toBe("1px");
    expect(edge.borderTopColor).not.toBe(edge.backgroundColor);
  },
);

test("a wide panel beside its anchor keeps an edge all round when forced colours remove its shadow", async () => {
  await page.viewport(1280, 900);
  const el = (await mount(
    '<wt-step-sheet heading="Why?"><button>Entry error</button></wt-step-sheet>',
  )) as WtStepSheet;
  const anchor = document.createElement("button");
  anchor.style.cssText = "position: fixed; left: 600px; top: 600px; width: 44px; height: 44px";
  el.after(anchor);
  el.anchor = anchor;
  el.open = true;
  await el.updateComplete;
  expect(el.hasAttribute("data-sheet-panel")).toBe(true);
  const edge = getComputedStyle(el.shadowRoot!.querySelector('[part="sheet"]')!);
  expect(edge.boxShadow).toBe("none");
  for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
    expect(edge[`border${side}Style`]).toBe("solid");
    expect(edge[`border${side}Width`]).toBe("1px");
    expect(edge[`border${side}Color`]).not.toBe(edge.backgroundColor);
  }
});
