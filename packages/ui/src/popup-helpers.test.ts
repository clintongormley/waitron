import { expect, it } from "vitest";
import { popupIndex, popupPlacement } from "./popup-helpers.js";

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
