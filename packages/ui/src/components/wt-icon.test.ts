import { afterEach, expect, it } from "vitest";
import { cleanup, mount } from "../test-helpers.js";
import { MENU_ICONS } from "./wt-icon.js";

afterEach(cleanup);

const ICONS = [
  "kebab",
  "menu-open",
  "menu-edit",
  "menu-rename",
  "menu-copy",
  "menu-default",
  "menu-up",
  "menu-down",
  "menu-move",
  "menu-settings",
  "menu-details",
  "menu-translations",
  "menu-variants",
  "menu-add",
  "menu-invite",
  "menu-resend",
  "menu-contract",
  "menu-reset-login",
  "menu-reset-pin",
  "menu-account",
  "menu-logout",
  "menu-undo",
  "menu-fire",
  "menu-bill",
  "menu-remove",
  "menu-no-show",
  "menu-cancel",
  "menu-disable",
  "menu-delete",
  "menu-print",
  "menu-archive",
  "menu-clear",
  "menu-follow-season",
  "menu-cancel-publication",
  "menu-disconnect",
  "menu-pair",
  "menu-merge",
  "menu-split",
  "menu-discount",
  "menu-finish",
  "menu-cash",
  "menu-drawer",
  "menu-report",
  "menu-clock-in",
  "menu-start-break",
  "menu-end-break",
  "menu-hours",
  "menu-list",
  "menu-map",
  "menu-reset-plan",
  "menu-check",
  "menu-download",
  "menu-equipment-label",
  "menu-nfc-sticker",
];

it("lists every menu icon", () => {
  expect(Object.keys(MENU_ICONS)).toEqual(ICONS);
});

it.each(ICONS)("registers %s", async (name) => {
  const icon = await mount(`<wt-icon name="${name}"></wt-icon>`);
  const path = icon.shadowRoot!.querySelector("svg path");
  expect(path).not.toBeNull();
  expect(path!.getAttribute("d") ?? "").not.toBe("");
});

it.each([
  "search",
  "card",
  "cash",
  "undo",
  "printer",
  "page",
  "card-clock",
  "close",
  "pencil",
  "column-grip",
  "menu-retry",
  "chevron-right",
])("registers the shared %s icon", async (name) => {
  const icon = await mount(`<wt-icon name="${name}"></wt-icon>`);
  expect(icon.shadowRoot!.querySelector("svg path")?.getAttribute("d")).toMatch(/^M/);
});

it.each([
  ["menu-section", "a folder outline, its outside and its inside", 2],
  ["menu-filter", "three bars", 3],
])("draws %s as %s", async (name, _shape, parts) => {
  const icon = await mount(`<wt-icon name="${name}"></wt-icon>`);
  const d = icon.shadowRoot!.querySelector("svg path")?.getAttribute("d") ?? "";
  expect(d.match(/M/g)).toHaveLength(parts);
  expect(d.match(/Z/g)).toHaveLength(parts);
});

it("draws the home icon: walls and roof inked, the door left open", async () => {
  const icon = await mount(`<wt-icon name="home"></wt-icon>`);
  const d = icon.shadowRoot!.querySelector("svg path")?.getAttribute("d") ?? "";
  expect(d).toMatch(/^M/);
  const ink = await inkAt48(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="48" height="48"><path d="${d}"/></svg>`,
  );
  // 16-grid points times 3: the left wall, the roof's peak, the door's middle.
  const alphaAt = (x: number, y: number) =>
    ink[(Math.round(y * 3) * 48 + Math.round(x * 3)) * 4 + 3]!;
  expect(alphaAt(3.3, 10)).toBeGreaterThan(127);
  expect(alphaAt(8, 2.8)).toBeGreaterThan(127);
  expect(alphaAt(8, 12)).toBeLessThan(128);
});

it.each([
  [
    "menu-guests",
    "two people with outlined heads and shoulders",
    [
      [6, 3.2],
      [11.33, 4.2],
      [14, 13],
    ],
    [
      [6, 5.33],
      [11.33, 6],
    ],
  ],
  [
    "close",
    "a cross: its middle and corners inked, the middle of each side empty",
    [
      [8, 8],
      [4, 4],
      [12, 12],
    ],
    [
      [8, 3],
      [3, 8],
    ],
  ],
  [
    "pencil",
    "a pencil from its tip at the bottom left, hollow along its shaft",
    [
      [2.5, 13.5],
      [12.5, 3.5],
    ],
    [
      [6.5, 9.3],
      [13.5, 13.5],
    ],
  ],
  [
    "backspace",
    "a tag pointing left with an × inside: its outline and the ×'s middle inked, the tag's inside empty",
    [
      [9.33, 8.67],
      [13.6, 8],
    ],
    [
      [7, 8],
      [12, 5.5],
    ],
  ],
  [
    "clock",
    "a ring with an hour hand to twelve and a minute hand to four: ring and hands inked, the face between them empty",
    [
      [8, 2.1],
      [2.1, 8],
      [8, 5.5],
      [10, 9.2],
    ],
    [
      [5, 8],
      [11, 5.5],
      [8, 11.5],
    ],
  ],
  [
    "card-clock",
    "a card with a clock over its lower right corner: the card's top edge, its stripe, the clock's ring and both hands inked, the card's inside and the clock's face empty",
    [
      [8, 2.67],
      [5, 5.33],
      [10.67, 7.33],
      [10.67, 9.5],
      [11.67, 10.67],
    ],
    [
      [6, 4],
      [4.5, 8],
      [9.5, 12],
    ],
  ],
] as const)("draws %s as %s", async (name, _shape, inked, empty) => {
  const icon = await mount(`<wt-icon name="${name}"></wt-icon>`);
  const d = icon.shadowRoot!.querySelector("svg path")!.getAttribute("d")!;
  const ink = await inkAt48(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="48" height="48"><path d="${d}"/></svg>`,
  );
  const alphaAt = (x: number, y: number) =>
    ink[(Math.round(y * 3) * 48 + Math.round(x * 3)) * 4 + 3]!;
  for (const [x, y] of inked) expect(alphaAt(x, y), `${x},${y}`).toBeGreaterThan(127);
  for (const [x, y] of empty) expect(alphaAt(x, y), `${x},${y}`).toBeLessThan(128);
});

// The stroke icons in the till redesign's frames (docs/superpowers/specs/2026-11-26-till-handheld-redesign-design.md §12),
// on the 24 grid; each shared icon is a filled-in copy on the 16 grid, compared by its ink at 48px.
const FRAME_DRAWINGS: Record<string, string> = {
  search: `<g stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></g>`,
  card: `<g stroke-width="2"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18"/></g>`,
  cash: `<g stroke-width="2"><rect x="3" y="7" width="18" height="10" rx="2"/><circle cx="12" cy="12" r="2.5"/></g>`,
  undo: `<g stroke-width="2.2"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-2"/></g>`,
  printer: `<g stroke-width="2"><path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/></g>`,
  page: `<g stroke-width="2"><path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4M9 12h6M9 16h6"/></g>`,
  // The till's menu box frame (where it is kept: docs/superpowers/specs/2026-11-27-till-menu-period-dropdown-design.md §4),
  // `.mpick svg` and `.mdrop .mr .ck svg`.
  "dropdown-chevron": `<path stroke-width="2.2" d="M6 9l6 6 6-6"/>`,
  "choice-check": `<path stroke-width="2.6" d="M5 12.5l4.5 4.5L19 7.5"/>`,
  "chevron-up": `<path stroke-width="2.2" d="M6 15l6-6 6 6"/>`,
};

async function inkAt48(svg: string): Promise<Uint8ClampedArray> {
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 48;
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0, 48, 48);
  return context.getImageData(0, 0, 48, 48).data;
}

it.each(Object.keys(FRAME_DRAWINGS))("the shared %s icon is the frame's drawing", async (name) => {
  const icon = await mount(`<wt-icon name="${name}"></wt-icon>`);
  const d = icon.shadowRoot!.querySelector("svg path")!.getAttribute("d")!;
  const ours = await inkAt48(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="48" height="48"><path d="${d}"/></svg>`,
  );
  const frame = await inkAt48(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="black" stroke-linecap="round" stroke-linejoin="round">${FRAME_DRAWINGS[name]}</svg>`,
  );
  let frameInk = 0;
  let mismatched = 0;
  for (let i = 3; i < frame.length; i += 4) {
    if (frame[i]! > 127) frameInk += 1;
    if (frame[i]! > 127 !== ours[i]! > 127) mismatched += 1;
  }
  expect(frameInk).toBeGreaterThan(100);
  expect(mismatched / frameInk).toBeLessThan(0.05);
});
