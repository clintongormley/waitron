import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cheese, offeredExtra, sauce, sirloin } from "../../test/dish-options.js";
import type { TillProduct } from "../api/menu-api.js";
import { setLocale } from "../i18n/t.js";
import type { TillModifierPicker } from "./modifier-picker.js";
import {
  cleanupWidgets,
  loadPhoneFont,
  mountWidget,
  pageAt,
  PHONE_FONT,
  placeGlyphsFractionally,
  resetPage,
  textRects,
} from "./test-helpers.js";
import "./modifier-picker.js";

beforeEach(async () => {
  setLocale("en");
  await pageAt(390, 844);
});
afterEach(async () => {
  cleanupWidgets();
  await resetPage();
});

async function mount(product: TillProduct = sirloin) {
  const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", { product });
  await el.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return el;
}

const box = (element: Element) => element.getBoundingClientRect();
const button = (tile: Element) => tile.shadowRoot!.querySelector("button")!;
const part = (tile: Element, name: string) =>
  tile.shadowRoot!.querySelector<HTMLElement>(`[part="${name}"]`)!;

/** The distinct lines a stretch of `node`'s text is drawn on: a word cut in two spans two. */
function linesOf(node: Text, start: number, end: number): number {
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  return new Set(
    [...range.getClientRects()]
      .filter((rect) => rect.width > 0)
      .map((rect) => Math.round(rect.top)),
  ).size;
}

/** The panel at the phone's width in the phone's font, glyphs placed as macOS places them, so a
 * fit measured here holds on CI's Linux runner and on a phone. */
async function mountOnPhone(product: TillProduct = sirloin) {
  const face = await loadPhoneFont();
  const el = await mount(product);
  el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
  placeGlyphsFractionally(el.shadowRoot!);
  for (const tile of el.shadowRoot!.querySelectorAll("wt-choice-tile"))
    placeGlyphsFractionally(tile.shadowRoot!);
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(getComputedStyle(el).fontFamily).toBe(PHONE_FONT);
  return { el, face };
}

/** Measured at the frame's 390 px (f 1), against the frame's numbers. */
it("draws two 56-tall tiles across with an 8 px gap, inside 12 px side padding", async () => {
  const el = await mount();
  const tiles = el.shadowRoot!.querySelector(
    '[role="group"][aria-label^="Doneness"] .choice-tiles',
  )!;
  const [rare, medium] = [...tiles.querySelectorAll("wt-choice-tile")].map((tile) =>
    box(button(tile)),
  );
  expect(rare!.height).toBeCloseTo(56, 0);
  expect(medium!.height).toBeCloseTo(56, 0);
  expect(medium!.top).toBeCloseTo(rare!.top, 0);
  expect(medium!.left - rare!.right).toBeCloseTo(8, 0);
  expect(rare!.left - box(tiles).left).toBeCloseTo(12, 0);
  expect(box(tiles).right - medium!.right).toBeCloseTo(12, 0);
});

it("heads a group with its name at 18 px in the bold weight and its rule at 12 px muted at the end", async () => {
  const el = await mount();
  const heading = el.shadowRoot!.querySelector(".choice-heading")!;
  const name = heading.querySelector(".choice-heading-name")!;
  const rule = heading.querySelector(".choice-heading-rule")!;
  expect(getComputedStyle(name).fontSize).toBe("18px");
  expect(getComputedStyle(name).fontWeight).toBe(
    getComputedStyle(el).getPropertyValue("--wt-font-weight-bold").trim(),
  );
  expect(getComputedStyle(rule).fontSize).toBe("12px");
  expect(getComputedStyle(rule).color).not.toBe(getComputedStyle(name).color);
  expect(box(heading).right - box(rule).right).toBeCloseTo(16, 0);
});

it("draws the kitchen note as a dashed field 52 tall", async () => {
  const el = await mount();
  const note = el.shadowRoot!.querySelector<HTMLElement>('wt-input[data-test="line-note"]')!;
  const framed = [...note.shadowRoot!.querySelectorAll<HTMLElement>("*")].find(
    (part) => getComputedStyle(part).borderTopStyle === "dashed",
  );
  expect(framed).toBeDefined();
  expect(box(framed!).height).toBeCloseTo(52, 0);
  expect(box(framed!).width).toBeCloseTo(390 - 2 * 12, 0);
});

it("puts the portion stepper at the foot's start and lets Add fill the rest", async () => {
  const el = await mount();
  const foot = el.shadowRoot!.querySelector(".dish-options-foot")!;
  const stepper = box(foot.querySelector("wt-stepper")!);
  const add = box(foot.querySelector(".confirm")!);
  const bar = box(foot.shadowRoot!.querySelector('[part="footer"]') ?? foot);
  expect(stepper.width).toBeGreaterThan(0);
  expect(stepper.top).toBeLessThan(add.bottom);
  expect(stepper.bottom).toBeGreaterThan(add.top);
  expect(add.left).toBeGreaterThan(stepper.right);
  const gap = add.left - stepper.right;
  expect(gap).toBeLessThanOrEqual(16);
  expect(stepper.left - bar.left).toBeCloseTo(bar.right - add.right, 0);
  expect(add.width).toBeGreaterThan(390 / 2);
});

describe.each(["en", "es-ES"])("the tiles at 390 px in %s", (locale) => {
  beforeEach(() => setLocale(locale));

  it("wraps a tile's name only at its spaces, never inside a word", async () => {
    const { el, face } = await mountOnPhone();
    try {
      const tiles = [...el.shadowRoot!.querySelectorAll("wt-choice-tile")];
      expect(tiles.length).toBeGreaterThan(0);
      for (const tile of tiles) {
        const text = textIn(part(tile, "label"));
        for (const word of text.data.matchAll(/\S+/g))
          expect(linesOf(text, word.index, word.index + word[0].length), word[0]).toBe(1);
      }
    } finally {
      document.fonts.delete(face);
    }
  });

  it("ends an unchosen tile's price at the tile's end padding, drawing a check only on a chosen one", async () => {
    const { el, face } = await mountOnPhone();
    try {
      const priced = [
        ...el.shadowRoot!.querySelectorAll<HTMLElement & { selected: boolean }>("wt-choice-tile"),
      ].filter((tile) => !tile.selected && tile.shadowRoot!.querySelector('[part="hint"]'));
      expect(priced.length).toBeGreaterThan(0);
      for (const tile of priced) {
        const drawn = getComputedStyle(button(tile));
        const inset = parseFloat(drawn.paddingInlineEnd) + parseFloat(drawn.borderInlineEndWidth);
        expect(box(button(tile)).right - box(part(tile, "hint")).right, tile.id).toBeCloseTo(
          inset,
          0,
        );
        expect(textLines(part(tile, "hint")), tile.id).toBe(1);
        expect(getComputedStyle(part(tile, "hint")).whiteSpace, tile.id).toBe("nowrap");
      }
      const chosen = [
        ...el.shadowRoot!.querySelectorAll<HTMLElement & { selected: boolean }>("wt-choice-tile"),
      ].filter((tile) => tile.selected);
      expect(chosen.length).toBeGreaterThan(0);
      for (const tile of chosen) {
        expect(box(part(tile, "check")).width, tile.id).toBeGreaterThan(0);
        expect(part(tile, "check").querySelector("wt-icon"), tile.id).not.toBeNull();
      }
    } finally {
      document.fonts.delete(face);
    }
  });

  it("cuts a word wider than the whole line at the line's end, keeping the price inside the tile", async () => {
    const long = "Worcestershirepeppercornsauce";
    const { el, face } = await mountOnPhone({
      ...sirloin,
      offeredModifiers: [{ ...sauce, items: [offeredExtra("long", long, "1.50")] }],
    });
    try {
      const tile = el.shadowRoot!.querySelector("#pick-sauce-long")!;
      const label = part(tile, "label");
      const tileBox = box(button(tile));
      expect(textLines(label)).toBeGreaterThan(1);
      for (const line of textRects(label)) {
        expect(line.left).toBeGreaterThanOrEqual(tileBox.left);
        expect(line.right).toBeLessThanOrEqual(box(part(tile, "hint")).left);
      }
      expect(box(part(tile, "hint")).right).toBeLessThanOrEqual(tileBox.right);
      expect(textLines(part(tile, "hint"))).toBe(1);
    } finally {
      document.fonts.delete(face);
    }
  });

  it("keeps a counted row's allergen mark on one line, inside the row's padding", async () => {
    const bread = offeredExtra("bread", "Bread", "1.00", {
      maxQuantity: 3,
      addAllergens: { gluten: {} },
    });
    const { el, face } = await mountOnPhone({
      ...sirloin,
      offeredModifiers: [{ ...cheese, items: [bread] }],
    });
    try {
      const row = el.shadowRoot!.querySelector<HTMLElement>(".counted-choice")!;
      const chip = row.querySelector<HTMLElement>(".allergen-chip")!;
      expect(textLines(chip)).toBe(1);
      const drawn = getComputedStyle(chip);
      const lineBox =
        textRects(textIn(chip))[0]!.height +
        parseFloat(drawn.paddingBlockStart) +
        parseFloat(drawn.paddingBlockEnd) +
        parseFloat(drawn.borderBlockStartWidth) +
        parseFloat(drawn.borderBlockEndWidth);
      expect(box(chip).height).toBeCloseTo(lineBox, 0);
      const frame = getComputedStyle(row);
      const rowBox = box(row);
      const inset = (side: "Left" | "Right" | "Top" | "Bottom") =>
        parseFloat(frame.getPropertyValue(`padding-${side.toLowerCase()}`)) +
        parseFloat(frame.getPropertyValue(`border-${side.toLowerCase()}-width`));
      expect(box(chip).left).toBeGreaterThanOrEqual(rowBox.left + inset("Left"));
      expect(box(chip).right).toBeLessThanOrEqual(rowBox.right - inset("Right"));
      expect(box(chip).top).toBeGreaterThanOrEqual(rowBox.top + inset("Top"));
      expect(box(chip).bottom).toBeLessThanOrEqual(rowBox.bottom - inset("Bottom"));
    } finally {
      document.fonts.delete(face);
    }
  });

  it("keeps every two-across tile whose name fits on one line at 56 tall", async () => {
    const { el, face } = await mountOnPhone();
    try {
      const tiles = [...el.shadowRoot!.querySelectorAll("wt-choice-tile")];
      for (const tile of tiles) {
        expect(textLines(part(tile, "label")), tile.id).toBe(1);
        expect(box(button(tile)).height, tile.id).toBeCloseTo(56, 0);
      }
    } finally {
      document.fonts.delete(face);
    }
  });
});

/** The lines the whole of `element`'s text is drawn on. */
function textLines(element: HTMLElement): number {
  const text = textIn(element);
  return linesOf(text, 0, text.data.length);
}

/** The text node an element draws, past the markers Lit leaves around it. */
function textIn(element: HTMLElement): Text {
  const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode() as Text | null;
  expect(text?.data.trim()).toBeTruthy();
  return text!;
}
