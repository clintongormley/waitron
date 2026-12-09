import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { cleanup, loadPhoneFont, mount, PHONE_FONT } from "../test-helpers.js";
import type { FloorMapTable, WtFloorMap } from "./wt-floor-map.js";
import "./wt-floor-map.js";

afterEach(cleanup);

let phoneFont: FontFace;
beforeAll(async () => {
  phoneFont = await loadPhoneFont();
});
afterAll(() => {
  document.fonts.delete(phoneFont);
});

const takeTheOrder: Partial<FloorMapTable> = {
  fill: "seated",
  cue: { icon: "floor-timer", text: "1 min ago" },
  job: { text: "Take the order", time: "1 min ago", compact: "Order", compactTime: "1′" },
};

const square = (id: string, x: number, y: number, size: number, rotation = 0): FloorMapTable => ({
  id,
  label: id,
  placement: { x, y, width: size, height: size, shape: "rect", rotation },
  fill: "free",
  outline: null,
  pulse: null,
  cue: null,
  joinId: null,
  description: "Free",
});

/** Tables `size` squares across, drawn at the most a compact map draws a square: 15 px. */
async function diamondMap(size: number) {
  const host = await mount(
    `<wt-floor-map compact style="width: 760px; height: 1060px"></wt-floor-map>`,
  );
  const map = host as unknown as WtFloorMap;
  map.style.setProperty("--wt-font-family", PHONE_FONT);
  const step = size + 2;
  map.tables = [
    square("D3", 2, 2, size),
    { ...square("D5", 2, 2 + step, size, 45), ...takeTheOrder },
    square("D4", 2 + 2 * step, 2, size),
    square("D7", 2, 2 + 2 * step, size),
  ];
  await map.updateComplete;
  await document.fonts.ready;
  const probe = map.shadowRoot!.querySelector(".name-probe")!;
  expect(getComputedStyle(probe).fontFamily).toBe(PHONE_FONT);
  await vi.waitFor(() =>
    expect(map.shadowRoot!.querySelector('button[data-table-id="D5"] [part="name"]')).toBeTruthy(),
  );
  map.requestUpdate();
  await map.updateComplete;
  return map.shadowRoot!.querySelector<HTMLButtonElement>('button[data-table-id="D5"]')!;
}

/** Each line box of text the caption draws, as the text itself and its rectangle on screen. */
function drawnLines(table: HTMLElement) {
  const lines: { text: string; rect: DOMRect; clip: DOMRect }[] = [];
  const walker = document.createTreeWalker(table, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node.textContent?.trim() === "") continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const clip = node.parentElement!.getBoundingClientRect();
    for (const rect of range.getClientRects())
      if (rect.width > 0) lines.push({ text: node.textContent!, rect, clip });
  }
  return lines;
}

// The Dining room's D5 measured 68 px a side on a 390 px phone and 105 px on a 1024 px tablet.
it.each([
  { where: "a phone", size: 4.5, shown: ["D5", "Order 1′"] },
  { where: "a tablet", size: 7, shown: ["D5", "Take the order", "1 min ago"] },
])(
  "draws every caption line of a turned table inside its diamond, uncut, on $where",
  async ({ size, shown }) => {
    await page.viewport(800, 1100);
    const table = await diamondMap(size);
    const shape = table.querySelector('[part="shape"]')!.getBoundingClientRect();
    const centre = { x: shape.left + shape.width / 2, y: shape.top + shape.height / 2 };
    const reach = shape.width / 2;
    const lines = drawnLines(table);
    expect([...new Set(lines.map((line) => line.text))]).toEqual(shown);
    for (const { text, rect, clip } of lines) {
      expect(rect.width, `"${text}" is cut short`).toBeLessThanOrEqual(clip.width + 0.5);
      for (const x of [rect.left, rect.right])
        for (const y of [rect.top, rect.bottom])
          expect(
            Math.abs(x - centre.x) + Math.abs(y - centre.y),
            `"${text}" at (${x - centre.x}, ${y - centre.y}) inside a diamond reaching ${reach}`,
          ).toBeLessThanOrEqual(reach + 0.5);
    }
  },
);
