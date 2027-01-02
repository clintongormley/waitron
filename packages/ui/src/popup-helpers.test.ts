import { afterEach, expect, it, vi } from "vitest";
import {
  cutThroughRow,
  dismissPickerPopup,
  popupAnchorVisible,
  popupIndex,
  popupPlacement,
  positionAnchoredPopup,
  positionTooltip,
  scrollForThreeRows,
  showAnchoredPopup,
  watchPopupAnchor,
} from "./popup-helpers.js";
import { cleanup, mount } from "./test-helpers.js";

afterEach(cleanup);

it.each([
  ["ArrowDown", -1, 3, 0],
  ["ArrowUp", -1, 3, 2],
  ["ArrowDown", 2, 3, 0],
  ["ArrowUp", 0, 3, 2],
  ["ArrowDown", 0, 3, 1],
  ["ArrowUp", 2, 3, 1],
  ["ArrowDown", 9, 3, 0],
  ["ArrowUp", 9, 3, 1],
  ["Home", 2, 3, 0],
  ["End", 0, 3, 2],
  ["ArrowDown", -1, 0, -1],
  ["ArrowUp", -1, 0, -1],
  ["Home", -1, 0, -1],
  ["End", -1, 0, -1],
  ["ArrowDown", 0, 1, 0],
  ["ArrowUp", 0, 1, 0],
  ["Enter", 0, 3, undefined],
  ["Tab", 0, 0, undefined],
] as const)("%s from %i in %i rows chooses %s", (key, current, count, expected) => {
  expect(popupIndex(key, current, count)).toBe(expected);
});

it.each([
  ["below", 100, 140, 600, 400, 140, 252],
  ["above", 300, 340, 150, 400, 150, 292],
  ["above", 100, 140, 600, 400, 140, 252],
  ["above", 210, 250, 600, 400, 8, 202],
  ["above", 50, 90, 80, 400, 90, 302],
  ["below", -100, -60, 80, 400, 8, 384],
  ["above", 460, 504, 80, 400, 312, 384],
] as const)(
  "%s placement at %i–%i for %ipx in %ipx",
  (mode, top, bottom, height, viewport, y, maxHeight) => {
    expect(popupPlacement({ top, bottom }, height, viewport, mode)).toEqual({ top: y, maxHeight });
  },
);

it.each([
  { anchor: { top: 50, bottom: 94, left: 10, right: 54 }, left: 8, top: 98, maxHeight: 294 },
  {
    anchor: { top: 320, bottom: 364, left: 345, right: 389 },
    left: 192,
    top: 116,
    maxHeight: 308,
    bottom: 84,
  },
  { anchor: { top: 30, bottom: 74, left: 250, right: 294 }, left: 114, top: 78, maxHeight: 314 },
])(
  "keeps the gap and clamps the trailing-aligned menu at $anchor",
  ({ anchor, left, top, maxHeight, bottom }) => {
    expect(
      popupPlacement(anchor, 200, 400, "above", {
        gap: 4,
        inline: { anchor, width: 180, viewportWidth: 380, alignRight: true },
      }),
    ).toEqual({ left, top, maxHeight, bottom });
  },
);

it.each([
  { anchor: { top: 40, bottom: 84, left: 10, right: 54 }, height: 100, left: 58, top: 40 },
  { anchor: { top: 240, bottom: 284, left: 280, right: 324 }, height: 100, left: 96, top: 192 },
  { anchor: { top: 240, bottom: 284, left: 65, right: 109 }, height: 350, left: 113, top: 8 },
  { anchor: { top: 40, bottom: 84, left: 140, right: 210 }, height: 100, left: 162, top: 40 },
])("places a side panel within the viewport at $anchor", ({ anchor, height, left, top }) => {
  expect(
    popupPlacement(anchor, height, 300, "right", {
      gap: 4,
      inline: { anchor, width: 180, viewportWidth: 350 },
    }),
  ).toEqual({ left, top, maxHeight: 284 });
});

it("reserves the toolbar above a pop-up opened from a point on its trigger", () => {
  const anchor = { top: 72, bottom: 116, left: 80, right: 124 };
  expect(
    popupPlacement(anchor, 250, 300, "above", {
      gap: 4,
      topBoundary: 100,
      point: { x: 44, y: 0 },
      inline: { anchor, width: 140, viewportWidth: 390 },
    }),
  ).toEqual({ left: 124, top: 100, maxHeight: 192 });
});

it.each([
  { left: 2, right: 42, rtl: false, want: 46 },
  { left: -38, right: 2, rtl: false, want: 8 },
  { left: 344, right: 384, rtl: false, want: 220 },
  { left: 386, right: 426, rtl: false, want: 262 },
  { left: 170, right: 210, rtl: true, want: 46 },
])("keeps a side-first panel beside its trigger at $left–$right", ({ left, right, rtl, want }) => {
  const anchor = { top: 30, bottom: 54, left, right };
  expect(
    popupPlacement(anchor, 100, 400, "side", {
      gap: 4,
      inline: { anchor, width: 120, viewportWidth: 390, rtl },
    }),
  ).toEqual({ left: want, top: 30, maxHeight: 384 });
});

it.each([
  ["above", 220, 360, 170, 180, { left: 162, top: 176, maxHeight: 348, bottom: 44 }],
  ["below", 350, 30, 100, 360, { left: 32, top: 58, maxHeight: 334 }],
  ["beside", 120, 30, 100, 360, { left: 144, top: 30, maxHeight: 384 }],
] as const)("places a constrained pop-up %s", (placement, width, top, left, height, expected) => {
  const anchor = { top, bottom: top + 24, left, right: left + 40 };
  expect(
    popupPlacement(anchor, height, 400, placement === "beside" ? "above" : "side", {
      gap: 4,
      trySide: placement === "beside",
      inline: { anchor, width, viewportWidth: 390 },
    }),
  ).toEqual(expected);
});

it("opens from a point part-way down its trigger rather than from the trigger's edge", () => {
  const point = { x: 0, y: 20 };
  expect(popupPlacement({ top: 100, bottom: 140 }, 50, 600, "below", { point })).toEqual({
    top: 120,
    maxHeight: 472,
  });
  expect(popupPlacement({ top: 300, bottom: 340 }, 400, 600, "above", { point })).toEqual({
    top: 8,
    maxHeight: 312,
  });
});

it.each([
  { height: 334, expected: { top: 58, maxHeight: 334, left: 100 } },
  { height: 100, expected: { top: 58, maxHeight: 334, left: 100 } },
  { height: 335, expected: { top: 30, maxHeight: 384, left: 144 } },
])("tries the side only when $height px fits neither above nor below", ({ height, expected }) => {
  const anchor = { top: 30, bottom: 54, left: 100, right: 140 };
  expect(
    popupPlacement(anchor, height, 400, "above", {
      gap: 4,
      trySide: true,
      inline: { anchor, width: 120, viewportWidth: 390 },
    }),
  ).toEqual(expected);
});

it.each([
  { left: 218, right: 258, rtl: false, want: 262 },
  { left: 132, right: 172, rtl: true, want: 8 },
])(
  "a side panel that exactly fits at $want stays on its preferred side",
  ({ left, right, rtl, want }) => {
    const anchor = { top: 30, bottom: 54, left, right };
    expect(
      popupPlacement(anchor, 100, 400, "side", {
        gap: 4,
        inline: { anchor, width: 120, viewportWidth: 390, rtl },
      }),
    ).toEqual({ left: want, top: 30, maxHeight: 384 });
  },
);

it("opens below when the room above is no larger than the room below", () => {
  expect(popupPlacement({ top: 180, bottom: 220 }, 200, 400, "above")).toEqual({
    top: 220,
    maxHeight: 172,
  });
});

it("keeps a tooltip exactly as tall as the room above at the top margin", async () => {
  const root = await mount(`<div>
    <span id="field" style="position:fixed; top:${innerHeight - 100}px; left:100px; width:40px; height:20px"></span>
    <span id="tip" style="position:fixed; width:80px; height:${innerHeight - 108}px"></span>
  </div>`);
  const tip = root.querySelector<HTMLElement>("#tip")!;
  positionTooltip(root.querySelector<HTMLElement>("#field")!, tip, 0);
  expect(tip.style.top).toBe("8px");
});

it("places an open pop-up by its whole content, the page gap and its trigger's direction", async () => {
  const root = await mount(`<div>
    <button id="trigger" dir="rtl" style="position:fixed; top:${innerHeight - 150}px; left:120px; width:40px; height:20px"></button>
    <div popover style="--wt-space-1: 6px; inset:auto; margin:0; padding:0; border:0; width:100px; max-height:60px; overflow:auto"><div style="height:200px"></div></div>
  </div>`);
  const popup = root.querySelector<HTMLElement>("[popover]")!;
  const trigger = root.querySelector<HTMLElement>("#trigger")!;
  positionAnchoredPopup(popup, trigger, "side");
  expect(popup.style.top).toBe("auto");
  popup.showPopover();
  positionAnchoredPopup(popup, trigger, "side");
  expect([popup.style.top, popup.style.left, popup.style.maxHeight]).toEqual([
    `${innerHeight - 208}px`,
    "14px",
    `${innerHeight - 16}px`,
  ]);
});

const triggerInScroller = `<div style="position:fixed; top:0; left:0; width:300px; height:200px; overflow:auto">
  <button id="trigger" style="position:absolute; top:50px; left:20px; width:40px; height:20px"></button>
  <div style="height:1000px"></div>
  <div popover style="--wt-space-1: 4px; inset:auto; margin:0; width:100px; height:50px"></div>
</div>`;

it("shows an anchored pop-up, follows its trigger on resize and closes when the trigger scrolls away", async () => {
  const scroller = await mount(triggerInScroller);
  const popup = scroller.querySelector<HTMLElement>("[popover]")!;
  const trigger = scroller.querySelector<HTMLElement>("#trigger")!;
  const stop = showAnchoredPopup(popup, trigger, "above");
  expect(popup.matches(":popover-open")).toBe(true);
  expect([popup.style.top, popup.style.left]).toEqual(["74px", "20px"]);
  trigger.style.top = "100px";
  dispatchEvent(new Event("resize"));
  await vi.waitFor(() => expect(popup.style.top).toBe("124px"));
  scroller.scrollTop = 400;
  await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(false));
  stop();
});

it("repositions an anchored pop-up once per frame however many resizes arrive", async () => {
  const scroller = await mount(triggerInScroller);
  const options = vi.fn(() => ({}));
  const stop = showAnchoredPopup(
    scroller.querySelector<HTMLElement>("[popover]")!,
    scroller.querySelector<HTMLElement>("#trigger")!,
    "above",
    options,
  );
  expect(options).toHaveBeenCalledTimes(1);
  for (let i = 0; i < 3; i++) dispatchEvent(new Event("resize"));
  await new Promise(requestAnimationFrame);
  expect(options).toHaveBeenCalledTimes(2);
  stop();
});

it("repositions once per page scroll, on resize only when asked, and not at all once stopped", async () => {
  const anchor = await mount(`<button style="width:40px; height:20px"></button>`);
  const reposition = vi.fn();
  const dismiss = vi.fn();
  const pageScroll = () => document.dispatchEvent(new Event("scroll", { bubbles: true }));
  const stopScrollOnly = watchPopupAnchor(anchor, reposition, dismiss);
  pageScroll();
  expect(reposition).toHaveBeenCalledTimes(1);
  dispatchEvent(new Event("resize"));
  expect(reposition).toHaveBeenCalledTimes(1);
  stopScrollOnly();
  const stop = watchPopupAnchor(anchor, reposition, dismiss, { resize: true });
  dispatchEvent(new Event("resize"));
  expect(reposition).toHaveBeenCalledTimes(2);
  stop();
  dispatchEvent(new Event("resize"));
  pageScroll();
  expect(reposition).toHaveBeenCalledTimes(2);
  expect(dismiss).not.toHaveBeenCalled();
});

it("drops a batched reposition when stopped before the next frame", async () => {
  const anchor = await mount(`<button style="width:40px; height:20px"></button>`);
  const reposition = vi.fn();
  const stop = watchPopupAnchor(anchor, reposition, () => {}, { batch: true });
  document.dispatchEvent(new Event("scroll", { bubbles: true }));
  stop();
  await new Promise(requestAnimationFrame);
  expect(reposition).not.toHaveBeenCalled();
});

it("leaves focus where it is when it was outside the closing picker", async () => {
  const root = await mount(`<div><button id="trigger"></button><input><div popover></div></div>`);
  const popup = root.querySelector<HTMLElement>("[popover]")!;
  const input = root.querySelector("input")!;
  popup.showPopover();
  input.focus();
  dismissPickerPopup(popup, root.querySelector<HTMLElement>("#trigger")!);
  expect(popup.matches(":popover-open")).toBe(false);
  expect(document.activeElement).toBe(input);
});

const anchorAt = (top: number, left: number, size = "width:20px; height:20px") =>
  `<button id="anchor" style="position:absolute; top:${top}px; left:${left}px; ${size}; padding:0; border:0"></button>`;

it.each([
  ["hidden", 40, 40, true],
  ["hidden", 100, 40, false],
  ["hidden", -20, 40, false],
  ["hidden", 40, 100, false],
  ["hidden", 40, -20, false],
  ["clip visible", 150, 40, true],
  ["clip visible", 40, 100, false],
  ["visible clip", 40, 150, true],
  ["visible clip", 100, 40, false],
] as const)("overflow %s shows an anchor at %i,%i: %s", async (overflow, top, left, visible) => {
  const root =
    await mount(`<div style="position:fixed; top:100px; left:100px; width:100px; height:100px; border:10px solid; overflow:${overflow}">
    <div style="position:relative">${anchorAt(top, left)}</div>
  </div>`);
  expect(popupAnchorVisible(root.querySelector<HTMLElement>("#anchor")!)).toBe(visible);
});

const outer = `position:fixed; top:100px; left:100px; width:100px; height:100px; overflow:hidden`;
it.each([
  [
    "a display: contents wrapper",
    `<div style="display:contents; overflow:hidden">${anchorAt(0, 0)}</div>`,
    true,
  ],
  [
    "an inline wrapper",
    `<span style="overflow:hidden"><button id="anchor">Go</button></span>`,
    true,
  ],
  [
    "a clipped box around its open pop-up",
    `<div style="${outer}"><div popover style="inset:auto; top:250px; left:250px; margin:0">${anchorAt(0, 0)}</div></div>`,
    true,
  ],
  [
    "an inner clip just below the outer one",
    `<div style="${outer}"><div style="position:absolute; top:100px; left:0; width:100px; height:100px; overflow:hidden">${anchorAt(-60, 10, "width:20px; height:80px")}</div></div>`,
    false,
  ],
  [
    "an inner clip just beside the outer one",
    `<div style="${outer}"><div style="position:absolute; top:0; left:100px; width:100px; height:100px; overflow:hidden">${anchorAt(10, -60, "width:80px; height:20px")}</div></div>`,
    false,
  ],
] as const)("an anchor inside %s is visible: %s", async (_, html, visible) => {
  const root = await mount(`<div style="position:relative">${html}</div>`);
  root.querySelector<HTMLElement>("[popover]")?.showPopover();
  expect(popupAnchorVisible(root.querySelector<HTMLElement>("#anchor")!)).toBe(visible);
});

it("a detached anchor is never visible", () => {
  expect(popupAnchorVisible(document.createElement("button"))).toBe(false);
});

it("a scroll lock on the page's body or root does not hide an anchor on screen", async () => {
  // As on the till: a body one window tall, scrolled up by the room a drawn keyboard adds below it,
  // so its box ends above an anchor fixed near the window's foot.
  const anchor = await mount(anchorAt(innerHeight - 40, 50).replace("absolute", "fixed"));
  try {
    document.body.style.height = "100dvh";
    document.documentElement.style.paddingBottom = "300px";
    scrollTo(0, 300);
    expect(document.body.getBoundingClientRect().bottom).toBe(innerHeight - 300);
    document.body.style.overflow = "hidden";
    expect(popupAnchorVisible(anchor)).toBe(true);
    document.body.style.overflow = "";
    document.documentElement.style.overflow = "hidden";
    expect(popupAnchorVisible(anchor)).toBe(true);
  } finally {
    document.body.style.overflow = "";
    document.body.style.height = "";
    document.documentElement.style.overflow = "";
    document.documentElement.style.paddingBottom = "";
    scrollTo(0, 0);
  }
});

// A box from 40 px down the window, `boxHeight` tall and scrolled 200 px, shows its 40 px field at
// `fieldTop`, with `after` px of content below the field, so the room above the field less the 8 px
// gap is `fieldTop` − 48 and below it is `boxHeight` − `fieldTop` − 8. The pop-up beside it shows at
// most six 30 px rows, so three rows need 90 px, or the whole list when it is shorter. The box
// scrolls the way that leaves the larger side: down, by up to `fieldTop` − 40 px but no further than
// its content goes, or up, by up to the room below the field less its gap.
it.each([
  [
    "a list scrolled 30 px, with exactly three rows' room above the field",
    200,
    20,
    30,
    216,
    138,
    400,
  ],
  ["a list scrolled 30 px, with two rows' room above the field", 270, 20, 30, 160, 110, 400],
  // Only 30 px of content left to scroll down, against 50 px up to the field's foot.
  ["the same, 80 px from the end of the box's content", 150, 20, 30, 160, 110, 80],
  ["a list 10 px short of three rows' room on both sides of the field", 288, 20, 0, 216, 128, 400],
  ["a two-row list without room for both rows on either side", 250, 2, 0, 140, 90, 400],
  ["a list with no rows and no room on either side", 200, 0, 0, 140, 90, 400],
] as const)(
  "%s: the box scrolls from 200 to %i",
  async (_, expected, rows, listScroll, boxHeight, fieldTop, after) => {
    const root = await mount(`<div>
      <div id="box" style="position:fixed; top:40px; left:0; width:200px; height:${boxHeight}px; overflow:auto">
        <div style="height:${200 + fieldTop - 40}px"></div>
        <button id="field" style="display:block; height:40px"></button>
        <div style="height:${after}px"></div>
      </div>
      <div id="popup" style="position:fixed; top:300px; left:220px; width:100px">
        <div id="list" style="max-height:180px; overflow:auto">${
          rows
            ? '<div role="option" style="height:30px"></div>'.repeat(rows)
            : "<div>No match</div>"
        }</div>
      </div>
    </div>`);
    const box = root.querySelector<HTMLElement>("#box")!;
    const list = root.querySelector<HTMLElement>("#list")!;
    box.scrollTop = 200;
    list.scrollTop = listScroll;
    const field = root.querySelector("#field")!.getBoundingClientRect();
    expect(field.top).toBe(fieldTop);
    // The combobox's own bounds: the box's inside, clipped to the window.
    const top = box.getBoundingClientRect().top + box.clientTop;
    const bounds = { top: Math.max(0, top), bottom: Math.min(innerHeight, top + box.clientHeight) };
    const natural = root.querySelector("#popup")!.getBoundingClientRect();
    scrollForThreeRows(box, list, field, bounds, natural);
    expect(box.scrollTop).toBe(expected);
  },
);

it.each([
  [90, 0, 90],
  [67.5, 0, 67.5],
  [55, 30, 52.5],
])("a list with %spx of room, scrolled %spx, is cut at %spx", async (room, scroll, cut) => {
  const list = await mount(
    `<div style="height:60px; overflow:auto">${'<div role="option" style="height:30px"></div>'.repeat(3)}</div>`,
  );
  list.scrollTop = scroll;
  expect(cutThroughRow(list, room)).toBe(cut);
});

it("cuts through the dish text when the row has padding", async () => {
  const list = await mount(
    '<div style="padding:10px"><div class="dish" style="height:20px"></div></div>',
  );
  expect(cutThroughRow(list, 29, ".dish")).toBe(25);
});
