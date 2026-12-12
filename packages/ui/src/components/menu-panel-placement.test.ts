import { afterEach, expect, test } from "vitest";
import { cleanup, mount } from "../test-helpers.js";
import {
  forgetMenuPanel,
  menuPanelBeside,
  placeMenuPanel,
  rememberMenuPanel,
  type MenuPanelFrom,
  type MenuPanelPlace,
} from "./menu-panel-placement.js";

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
    showOver(height: number, from?: MenuPanelFrom) {
      panel.style.height = `${height}px`;
      return placeMenuPanel(
        layer,
        panel,
        trigger,
        "start",
        () => height,
        from,
        "above",
        false,
        undefined,
        undefined,
        true,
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
  { y: 250, height: 200, side: "above", top: 54, bottom: 238 },
  { y: 200, height: 150, side: "top", top: 54, bottom: 204 },
] as const)(
  "places a $height px panel for an opener at $y $side, as it does when opening over its trigger",
  async ({ y, height, ...expected }) => {
    const { panel, show } = await placement(y);
    expectPlacement(panel, show(height), expected);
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
  { line: "1px", triggerLeft: 100, clip: "inset(-100vh -124px -100vh -48px)" },
  { line: "1px", triggerLeft: 280, clip: "inset(-100vh 0px -100vh -172px)" },
  { line: "0px", triggerLeft: 100, clip: "" },
])(
  "stops the shadow at both ends of a column that opens with a $line line, for an opener at $triggerLeft",
  async ({ line, triggerLeft, clip }) => {
    const { panel, show } = await placement(140, triggerLeft);
    panel.parentElement!.style.setProperty("--wt-step-sheet-veil-line", line);
    show(40);
    expect(panel.style.clipPath).toBe(clip);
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

test.each([
  { y: 90, height: 130, cap: 148, expected: { side: "over", top: 90, bottom: 220 } },
  { y: 90, height: 184, cap: 148, expected: { side: "over", top: 90, bottom: 238 } },
  { y: 90, height: 300, cap: 148, expected: { side: "over", top: 90, bottom: 238 } },
  { y: 140, height: 78, cap: 78, expected: { side: "above", top: 54, bottom: 132 } },
  { y: 90, height: 120, cap: 148, expected: { side: "over", top: 90, bottom: 210 } },
  { y: 40, height: 130, cap: 184, expected: { side: "over", top: 54, bottom: 184 } },
  { y: 250, height: 200, cap: 184, expected: { side: "above", top: 54, bottom: 238 } },
  { y: 200, height: 150, cap: 184, expected: { side: "top", top: 54, bottom: 204 } },
] as const)(
  "opening over its trigger, places a $height px panel $expected.side for an opener at $y",
  async ({ y, height, cap, expected }) => {
    const { panel, showOver } = await placement(y);
    expectPlacement(panel, showOver(height), expected);
    expect(panel.style.maxHeight).toBe(`${cap}px`);
  },
);

test.each([
  { height: 160, expected: { side: "over", top: 90, bottom: 238 } },
  { height: 300, expected: { side: "over", top: 90, bottom: 238 } },
  { height: 100, expected: { side: "kept-top", top: 90, bottom: 190 } },
] as const)(
  "opening over its trigger, keeps a panel resized to $height px at the trigger's top",
  async ({ height, expected }) => {
    const { panel, showOver } = await placement(90);
    const place = showOver(130)!;
    expectPlacement(panel, showOver(height, { place, same: true }), expected);
  },
);

/** A 1000 × 600 window-sized layer whose order column starts at 600, with a row 360 px wide from
 * `rowLeft` (620 by default) at `rowTop`, `rowHeight` tall, its ⋮ 40 px square 10 px above its
 * bottom at `openerLeft` (930 by default), a 300 px panel and a floor at 560. */
async function rowPlacement(rowTop: number, rowHeight = 100, rowLeft = 620, openerLeft = 930) {
  const layer = await mount(`<div style="position: fixed; top: 0; left: 0;
    box-sizing: border-box; width: 1000px; height: 600px; padding: 0 0 0 600px;
    --wt-space-2: 8px">
    <section style="position: fixed; top: ${rowTop}px; left: ${rowLeft}px; width: 360px;
      height: ${rowHeight}px"></section>
    <button style="position: fixed; top: ${rowTop + rowHeight - 50}px; left: ${openerLeft}px;
      width: 40px; height: 40px; padding: 0; border: 0; min-width: 0; min-height: 0"></button>
    <div style="width: 300px"></div>
  </div>`);
  const row = layer.querySelector("section")!;
  const trigger = layer.querySelector("button")!;
  const panel = layer.querySelector("div")!;
  return {
    row,
    panel,
    show(height: number, from?: MenuPanelFrom) {
      panel.style.height = `${height}px`;
      return placeMenuPanel(
        layer,
        panel,
        trigger,
        "end",
        () => height,
        from,
        "above",
        false,
        560,
        row.getBoundingClientRect(),
      );
    },
  };
}

/** The panel is clear of the row, above or below it or beside it, and above the floor's gap. */
function expectClear(panel: HTMLElement, row: HTMLElement) {
  const box = panel.getBoundingClientRect();
  const clear = row.getBoundingClientRect();
  const apart =
    box.bottom <= clear.top - 8 || box.top >= clear.bottom + 8 || box.right <= clear.left - 8;
  expect(apart, JSON.stringify({ box, clear })).toBe(true);
  expect(box.bottom).toBeLessThanOrEqual(552);
}

test.each([
  { rowTop: 100, height: 200, side: "beside", top: 100, bottom: 300, left: 312 },
  { rowTop: 400, height: 200, side: "beside", top: 352, bottom: 552, left: 312 },
  { rowTop: 200, height: 320, side: "beside", top: 200, bottom: 520, left: 312 },
  { rowTop: 200, height: 400, side: "beside", top: 152, bottom: 552, left: 312 },
] as const)(
  "puts a $height px panel $side a row at $rowTop, never over it",
  async ({ rowTop, height, left, ...expected }) => {
    const { row, panel, show } = await rowPlacement(rowTop);
    expectPlacement(panel, show(height), expected);
    expect(panel.getBoundingClientRect().left).toBe(left);
    expectClear(panel, row);
  },
);

test.each([
  { height: 200, side: "beside", top: 352, bottom: 552, left: 312 },
  { height: 550, side: "beside", top: 8, bottom: 552, left: 312 },
] as const)(
  "ends a $height px panel above the floor's gap, $side a row starting below the floor",
  async ({ height, left, ...expected }) => {
    const { row, panel, show } = await rowPlacement(575, 40);
    expectPlacement(panel, show(height), expected);
    expect(panel.getBoundingClientRect().left).toBe(left);
    expectClear(panel, row);
  },
);

test("opens every step of a middle row beside it, so nothing moves between steps", async () => {
  const { row, panel, show } = await rowPlacement(100);
  const menu = show(150);
  expectPlacement(panel, menu, { side: "beside", top: 100, bottom: 250 });
  expect(panel.getBoundingClientRect().left).toBe(312);
  expectClear(panel, row);
  expectPlacement(panel, show(400, { place: menu!, same: false }), {
    side: "beside",
    top: 100,
    bottom: 500,
  });
  expect(panel.getBoundingClientRect().left).toBe(312);
  expectClear(panel, row);
});

test.each([
  { rowTop: 230, side: "above", top: 22, bottom: 222 },
  { rowTop: 100, side: "below", top: 208, bottom: 408 },
] as const)(
  "puts a panel $side a row at $rowTop with no room beside it where it fits",
  async ({ rowTop, ...expected }) => {
    const { row, panel, show } = await rowPlacement(rowTop, 100, 100);
    expectPlacement(panel, show(200), expected);
    expect(panel.getBoundingClientRect().left).toBe(670);
    expectClear(panel, row);
  },
);

test("places it as without the row when there is no room beside, above or below it", async () => {
  const { panel, show } = await rowPlacement(200, 100, 100);
  expectPlacement(panel, show(320), { side: "bottom", top: 232, bottom: 552 });
});

test.each([
  {
    name: "a step after a menu beside the row keeps its top",
    rowTop: 200,
    from: { side: "beside", top: 200, bottom: 520 },
    same: false,
    height: 300,
    expected: { side: "beside", top: 200, bottom: 500 },
  },
  {
    name: "a panel beside the row that grows past the floor moves up only as far as it must",
    rowTop: 200,
    from: { side: "beside", top: 200, bottom: 520 },
    same: true,
    height: 473,
    expected: { side: "beside", top: 79, bottom: 552 },
  },
  {
    name: "a panel beside the row that shrinks keeps its top",
    rowTop: 200,
    from: { side: "beside", top: 152, bottom: 552 },
    same: true,
    height: 200,
    expected: { side: "beside", top: 152, bottom: 352 },
  },
  {
    name: "a step after a menu below the row stays below it while it fits",
    rowTop: 100,
    from: { side: "below", top: 208, bottom: 408 },
    same: false,
    height: 300,
    expected: { side: "below", top: 208, bottom: 508 },
  },
  {
    name: "a panel below the row that grows past the floor moves beside it",
    rowTop: 100,
    from: { side: "below", top: 208, bottom: 508 },
    same: true,
    height: 400,
    expected: { side: "beside", top: 100, bottom: 500 },
  },
  {
    name: "a panel above the row that grows past the window's top moves beside it",
    rowTop: 400,
    from: { side: "above", top: 192, bottom: 392 },
    same: true,
    height: 473,
    expected: { side: "beside", top: 79, bottom: 552 },
  },
  {
    name: "a step after a menu held over the trigger is placed fresh, clear of the row",
    rowTop: 400,
    from: { side: "kept-top", top: 100, bottom: 400 },
    same: false,
    height: 200,
    expected: { side: "beside", top: 352, bottom: 552 },
  },
] as const)("$name", async ({ rowTop, from, same, height, expected }) => {
  const { row, panel, show } = await rowPlacement(rowTop);
  expectPlacement(panel, show(height, { place: from, same }), expected);
  expectClear(panel, row);
});

test.each([
  { height: 100, top: 146 },
  { height: 300, top: 54 },
])(
  "docks a $height px panel to the bar's edge, no taller than the layer's room",
  async ({ height, top }) => {
    const { panel, trigger } = await placement();
    panel.style.height = `${height}px`;
    const layer = panel.parentElement!;
    const place = placeMenuPanel(
      layer,
      panel,
      trigger,
      "start",
      () => height,
      undefined,
      "above",
      true,
    );
    expectPlacement(panel, place, { side: "kept-bottom", top, bottom: 246 });
    expect(panel.style.maxHeight).toBe("192px");
  },
);

test("puts a panel exactly as tall as the room above its opener above it, though it fits below", async () => {
  const { panel, show } = await placement(130);
  expectPlacement(panel, show(68), { side: "above", top: 54, bottom: 122 });
});

test("a resized panel held at the top of the room keeps its top rather than jump below its opener", async () => {
  const { panel, show } = await placement(90);
  const place = { side: "kept-top", top: 54, bottom: 104 } as const;
  expectPlacement(panel, show(80, "start", { place, same: true }), {
    side: "kept-top",
    top: 54,
    bottom: 134,
  });
});

test.each([
  { rowTop: 100, rowLeft: 100, height: 344, side: "below", top: 208, bottom: 552 },
  { rowTop: 230, rowLeft: 100, height: 214, side: "above", top: 8, bottom: 222 },
  { rowTop: 100, rowLeft: 316, height: 200, side: "beside", top: 100, bottom: 300 },
] as const)(
  "a $height px panel with exactly the room $side a row at $rowTop, $rowLeft goes there",
  async ({ rowTop, rowLeft, height, ...expected }) => {
    const { row, panel, show } = await rowPlacement(rowTop, 100, rowLeft, rowLeft + 310);
    expectPlacement(panel, show(height), expected);
    expectClear(panel, row);
  },
);

test("a panel with no room beside its row and just too tall for the room above or below it is placed as without the row: above its opener, over the row", async () => {
  const { row, panel, show } = await rowPlacement(230, 100, 100, 410);
  expectPlacement(panel, show(220), { side: "above", top: 52, bottom: 272 });
  expect(panel.getBoundingClientRect().bottom).toBeGreaterThan(row.getBoundingClientRect().top);
});

test.each([
  {
    name: "a panel beside a row with no room beside it any more goes below before above",
    from: "beside",
    row: [250, 60, 100],
    expected: { side: "below", top: 318, bottom: 518 },
  },
  {
    name: "a panel beside a row with room only above it goes above",
    from: "beside",
    row: [300, 100, 100],
    expected: { side: "above", top: 92, bottom: 292 },
  },
  {
    name: "a panel above a row stays above while it fits there, though it fits beside",
    from: "above",
    row: [300, 100, 620],
    expected: { side: "above", top: 92, bottom: 292 },
  },
  {
    name: "a panel above a row with room only below it goes below",
    from: "above",
    row: [100, 100, 100],
    expected: { side: "below", top: 208, bottom: 408 },
  },
  {
    name: "a panel below a row with room only above it goes above",
    from: "below",
    row: [300, 100, 100],
    expected: { side: "above", top: 92, bottom: 292 },
  },
] as const)("$name", async ({ from, row: [rowTop, rowHeight, rowLeft], expected }) => {
  const { row, panel, show } = await rowPlacement(rowTop, rowHeight, rowLeft, rowLeft + 310);
  const place = { side: from, top: 100, bottom: 300 } as const;
  expectPlacement(panel, show(200, { place, same: true }), expected);
  expectClear(panel, row);
  if (expected.side === "above") expect(panel.style.maxHeight).toBe(`${expected.bottom - 8}px`);
});

test("a panel against a row is offered to another panel only while it is open, until forgotten", () => {
  const row = document.createElement("div");
  const rowMenu = document.createElement("div");
  const sheet = document.createElement("div");
  const place = { side: "beside", top: 100, bottom: 300 } as const;
  expect(menuPanelBeside(row, sheet, false)).toBeUndefined();
  let open = true;
  rememberMenuPanel(row, rowMenu, place, () => open);
  expect(menuPanelBeside(row, sheet, true)).toBe(place);
  expect(menuPanelBeside(row, rowMenu, false), "never its own").toBeUndefined();
  open = false;
  expect(menuPanelBeside(row, sheet, true)).toBeUndefined();
  expect(menuPanelBeside(row, sheet, false)).toBe(place);
  rememberMenuPanel(row, sheet, place, () => true);
  forgetMenuPanel(row, sheet);
  expect(menuPanelBeside(row, rowMenu, false)).toBeUndefined();
});
