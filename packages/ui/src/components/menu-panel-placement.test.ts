import { afterEach, expect, test } from "vitest";
import { cleanup, mount } from "../test-helpers.js";
import { placeMenuPanel, type MenuPanelFrom, type MenuPanelPlace } from "./menu-panel-placement.js";

afterEach(cleanup);

async function placement(triggerTop = 140, triggerLeft = 100) {
  const layer = await mount(`<div style="position: fixed; top: 30px; left: 40px;
    box-sizing: border-box; width: 300px; height: 240px; padding: 16px 20px 24px 12px;
    --wt-space-2: 8px">
    <button style="position: fixed; top: ${triggerTop}px; left: ${triggerLeft}px;
      width: 40px; height: 20px; padding: 0; border: 0; min-width: 0; min-height: 0"></button>
    <div style="width: 96px"></div>
  </div>`);
  const trigger = layer.querySelector("button")!;
  const panel = layer.querySelector("div")!;
  return {
    trigger,
    panel,
    show(height: number, align: "start" | "end" = "start", from?: MenuPanelFrom, floor?: number) {
      panel.style.height = `${height}px`;
      return placeMenuPanel(
        layer,
        panel,
        trigger,
        align,
        () => height,
        from,
        "above",
        false,
        floor,
      );
    },
  };
}

function expectPlacement(
  panel: HTMLElement,
  actual: MenuPanelPlace | undefined,
  expected: MenuPanelPlace,
) {
  expect(actual).toEqual(expected);
  const { top, bottom } = panel.getBoundingClientRect();
  expect(top).toBe(expected.top);
  expect(bottom).toBe(expected.bottom);
}

test.each([
  { y: 140, height: 78, side: "above", top: 54, bottom: 132, cap: 78 },
  { y: 90, height: 120, side: "below", top: 118, bottom: 238, cap: 120 },
  { y: 136, height: 80, side: "top", top: 54, bottom: 134, cap: 184 },
  { y: 90, height: 184, side: "bottom", top: 54, bottom: 238, cap: 184 },
  { y: 90, height: 200, side: "below", top: 118, bottom: 238, cap: 120 },
  { y: 140, height: 200, side: "above", top: 54, bottom: 132, cap: 78 },
] as const)(
  "places a $height px panel $side for an opener at $y",
  async ({ y, height, cap, ...expected }) => {
    const { panel, show } = await placement(y);
    expectPlacement(panel, show(height), expected);
    expect(panel.getBoundingClientRect().left).toBe(100);
    expect(panel.style.maxHeight).toBe(`${cap}px`);
    expect(panel.style.maxInlineSize).toBe("268px");
  },
);

test.each([
  { y: 140, floor: 120, height: 40, side: "above", top: 72, bottom: 112, cap: 58 },
  { y: 90, floor: 200, height: 120, side: "bottom", top: 72, bottom: 192, cap: 120 },
  { y: 90, floor: 200, height: 60, side: "below", top: 118, bottom: 178, cap: 74 },
] as const)(
  "keeps a $height px panel $side for an opener at $y above a floor at $floor",
  async ({ y, floor, height, cap, ...expected }) => {
    const { panel, show } = await placement(y);
    expectPlacement(panel, show(height, "start", undefined, floor), expected);
    expect(panel.style.maxHeight).toBe(`${cap}px`);
  },
);

test.each([
  { triggerLeft: 130, align: "end", left: 74 },
  { triggerLeft: 100, align: "end", left: 52 },
  { triggerLeft: 280, align: "start", left: 224 },
] as const)(
  "aligns the $align edge within the layer for an opener at $triggerLeft",
  async ({ triggerLeft, align, left }) => {
    const { panel, show } = await placement(140, triggerLeft);
    expectPlacement(panel, show(40, align), { side: "above", top: 92, bottom: 132 });
    expect(panel.getBoundingClientRect().left).toBe(left);
  },
);

test.each([
  ["width", "0px"],
  ["height", "0px"],
  ["visibility", "hidden"],
] as const)("clears the panel placement when the opener loses %s", async (property, value) => {
  const { panel, trigger, show } = await placement();
  const place = show(40)!;
  expectPlacement(panel, place, { side: "above", top: 92, bottom: 132 });
  trigger.style[property] = value;
  expect(show(40, "start", { place, same: true })).toBeUndefined();
  expect(panel.hasAttribute("style")).toBe(false);
});

test.each([
  {
    side: "kept-top",
    top: 158,
    bottom: 200,
    height: 80,
    expected: { side: "kept-top", top: 158, bottom: 238 },
  },
  {
    side: "kept-bottom",
    top: 100,
    bottom: 134,
    height: 80,
    expected: { side: "kept-bottom", top: 54, bottom: 134 },
  },
  {
    side: "kept-top",
    top: 159,
    bottom: 200,
    height: 80,
    expected: { side: "kept-bottom", top: 120, bottom: 200 },
  },
  {
    side: "above",
    top: 100,
    bottom: 133,
    height: 80,
    expected: { side: "kept-top", top: 100, bottom: 180 },
  },
  {
    side: "kept-top",
    top: 40,
    bottom: 250,
    height: 80,
    expected: { side: "top", top: 54, bottom: 134 },
  },
  {
    side: "kept-bottom",
    top: 54,
    bottom: 238,
    height: 184,
    expected: { side: "kept-bottom", top: 54, bottom: 238 },
  },
] as const)(
  "puts a replacement panel at $expected.side after $side at $top–$bottom",
  async ({ expected, height, ...place }) => {
    const { panel, show } = await placement();
    expectPlacement(panel, show(height, "start", { place, same: false }), expected);
  },
);

test.each([
  {
    side: "above",
    top: 94,
    bottom: 132,
    height: 78,
    expected: { side: "above", top: 54, bottom: 132 },
  },
  {
    side: "below",
    top: 168,
    bottom: 206,
    height: 70,
    expected: { side: "below", top: 168, bottom: 238 },
  },
  {
    side: "below",
    top: 168,
    bottom: 206,
    height: 71,
    expected: { side: "above", top: 61, bottom: 132 },
  },
  {
    side: "below",
    top: 168,
    bottom: 206,
    height: 200,
    expected: { side: "below", top: 168, bottom: 238 },
  },
  {
    side: "kept-top",
    top: 159,
    bottom: 200,
    height: 80,
    expected: { side: "top", top: 54, bottom: 134 },
  },
  {
    side: "kept-bottom",
    top: 140,
    bottom: 200,
    height: 200,
    expected: { side: "top", top: 54, bottom: 238 },
  },
] as const)(
  "puts a resized panel at $expected.side after $side at height $height",
  async ({ expected, height, ...place }) => {
    const { panel, show } = await placement();
    expectPlacement(panel, show(height, "start", { place, same: true }), expected);
  },
);
