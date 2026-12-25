import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import type { WtChoiceTile } from "@waitron/ui";
import { cheese, offeredExtra, sauce, sirloin } from "../../test/dish-options.js";
import type { LineNutrition } from "../api/kitchen-api.js";
import type { TillProduct } from "../api/menu-api.js";
import { setLocale, t } from "../i18n/t.js";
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

it("uses a small muted capital label for a group and keeps its rule at the end", async () => {
  const el = await mount();
  const heading = el.shadowRoot!.querySelector(".choice-heading")!;
  const name = heading.querySelector(".choice-heading-name")!;
  const rule = heading.querySelector(".choice-heading-rule")!;
  expect(getComputedStyle(name).fontSize).toBe("12px");
  expect(getComputedStyle(name).textTransform).toBe("uppercase");
  expect(getComputedStyle(name).fontWeight).toBe(
    getComputedStyle(el).getPropertyValue("--wt-font-weight-bold").trim(),
  );
  expect(getComputedStyle(rule).fontSize).toBe("12px");
  expect(getComputedStyle(rule).color).toBe(getComputedStyle(name).color);
  expect(getComputedStyle(name).color).not.toBe(getComputedStyle(el).color);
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

/** Round 3's design review of 11a's pictures, measured against f 1 at 390 px. */
describe("the design review's measurements", () => {
  const token = (el: Element, name: string) => getComputedStyle(el).getPropertyValue(name).trim();
  const settle = async (el: TillModifierPicker) => {
    await el.updateComplete;
    await Promise.all(
      [
        ...el.shadowRoot!.querySelectorAll<HTMLElement & { updateComplete?: Promise<unknown> }>(
          "wt-choice-tile",
        ),
      ].map((tile) => tile.updateComplete),
    );
    await new Promise((resolve) => requestAnimationFrame(resolve));
  };
  const rect = (element: Element) => {
    const { left, top, width, height } = box(element);
    return { left, top, width, height };
  };

  it("gives every tile in a row the row's height", async () => {
    const blue = offeredExtra("blue", "Blue cheese and walnut", "2.00", {
      addAllergens: { milk: {}, nuts: {} },
    });
    const el = await mount({
      ...sirloin,
      offeredModifiers: [{ ...sauce, items: [offeredExtra("pepper", "Pepper", "2.00"), blue] }],
    });
    const pepper = button(el.shadowRoot!.querySelector("#pick-sauce-pepper")!);
    const tall = button(el.shadowRoot!.querySelector("#pick-sauce-blue")!);
    expect(box(tall).height).toBeGreaterThan(56);
    expect(box(pepper).height).toBeCloseTo(box(tall).height, 0);
  });

  it.each([
    ["a priced tile with an allergen mark", "#pick-sauce-bearnaise"],
    ["a priced tile", "#pick-sauce-pepper"],
    ["a free tile", "#pick-side-chips"],
    ["an answer", "#label-doneness-rare"],
  ])(
    "picking %s keeps its size and its name, price and allergen mark where they were",
    async (_, id) => {
      const el = await mount();
      const tile = el.shadowRoot!.querySelector(id)!;
      const chip = () => tile.querySelector(".allergen-chip");
      const hint = () => tile.shadowRoot!.querySelector('[part="hint"]');
      const before = {
        tile: rect(button(tile)),
        label: rect(part(tile, "label")),
        hint: hint() && rect(hint()!),
        chip: chip() && rect(chip()!),
      };
      button(tile).click();
      await settle(el);
      expect((tile as HTMLElement & { selected: boolean }).selected).toBe(true);
      expect(part(tile, "check").querySelector("wt-icon")).not.toBeNull();
      expect({
        tile: rect(button(tile)),
        label: rect(part(tile, "label")),
        hint: hint() && rect(hint()!),
        chip: chip() && rect(chip()!),
      }).toEqual(before);
      const check = box(part(tile, "check").querySelector("wt-icon")!);
      for (const other of [part(tile, "label"), hint(), chip()].filter((x) => x !== null)) {
        const drawn = box(other);
        const apart =
          check.right <= drawn.left ||
          check.left >= drawn.right ||
          check.bottom <= drawn.top ||
          check.top >= drawn.bottom;
        expect(apart, other.className || other.getAttribute("part")!).toBe(true);
      }
    },
  );

  it("sets a picked priced tile's check in from its top end corner, clear of the price", async () => {
    const el = await mount();
    const tile = el.shadowRoot!.querySelector("#pick-sauce-pepper")!;
    button(tile).click();
    await settle(el);
    const inset = Number.parseFloat(token(el, "--wt-space-1"));
    expect(inset).toBeGreaterThan(0);
    const frame = box(button(tile));
    const check = box(part(tile, "check"));
    expect(check.top - frame.top).toBeGreaterThanOrEqual(inset);
    expect(frame.right - check.right).toBeGreaterThanOrEqual(inset);
    const price = box(part(tile, "hint"));
    const apart =
      check.right <= price.left ||
      check.left >= price.right ||
      check.bottom <= price.top ||
      check.top >= price.bottom;
    expect(apart).toBe(true);
  });

  it("draws a tile's name in the medium weight, bold once picked, and its price small", async () => {
    const el = await mount();
    const rare = el.shadowRoot!.querySelector("#label-doneness-rare")!;
    const medium = el.shadowRoot!.querySelector("#label-doneness-medium")!;
    expect(getComputedStyle(part(rare, "label")).fontWeight).toBe(
      token(el, "--wt-font-weight-medium"),
    );
    expect(getComputedStyle(part(medium, "label")).fontWeight).toBe(
      token(el, "--wt-font-weight-bold"),
    );
    const pepper = el.shadowRoot!.querySelector("#pick-sauce-pepper")!;
    expect(getComputedStyle(part(pepper, "hint")).fontSize).toBe("12px");
  });

  it("draws a counted row's name and price as a tile's", async () => {
    const el = await mount();
    const row = el.shadowRoot!.querySelector(".counted-choice")!;
    expect(row.classList.contains("chosen")).toBe(false);
    expect(getComputedStyle(row.querySelector(".counted-choice-name")!).fontWeight).toBe(
      token(el, "--wt-font-weight-medium"),
    );
    expect(getComputedStyle(row.querySelector(".counted-choice-hint")!).fontSize).toBe("12px");
  });

  it("leaves 16 px between the last tiles and the note", async () => {
    const el = await mount({ ...sirloin, offeredModifiers: [sauce] });
    const tiles = el.shadowRoot!.querySelectorAll("wt-choice-tile");
    const last = box(tiles[tiles.length - 1]!);
    const note = box(el.shadowRoot!.querySelector('wt-input[data-test="line-note"]')!);
    expect(note.top - last.bottom).toBeCloseTo(16, 0);
  });

  it("draws the foot as f 1 does: 78 tall, 12 px sides, a 44 stepper centred beside a 52 Add, a soft shadow above", async () => {
    const el = await mount();
    const foot = el.shadowRoot!.querySelector(".dish-options-foot")!;
    const bar = foot.shadowRoot!.querySelector('[part="footer"]')!;
    const stepper = box(foot.querySelector("wt-stepper")!.shadowRoot!.querySelector(".stepper")!);
    const add = box(foot.querySelector(".confirm")!);
    expect(box(bar).height).toBeCloseTo(78, 0);
    expect(stepper.left - box(bar).left).toBeCloseTo(12, 0);
    expect(box(bar).right - add.right).toBeCloseTo(12, 0);
    expect(add.height).toBeCloseTo(52, 0);
    expect(stepper.height).toBeCloseTo(44, 0);
    expect(stepper.top + stepper.height / 2).toBeCloseTo(add.top + add.height / 2, 0);
    expect(add.top - box(bar).top).toBeCloseTo(4, 0);
    expect(box(bar).bottom - add.bottom).toBeCloseTo(22, 0);
    expect(getComputedStyle(bar).boxShadow).toMatch(/ 0px -4px 12px 0px$/);
  });

  describe("a weighed size's box", () => {
    async function weighed(name: string, unitPrice: string) {
      const size = { id: "cut", available: true, category: null, allergens: null };
      const plate = { ...size, id: "plate", name: "Plate", unitPrice: "12.00" };
      const variants = [plate, { ...size, name, unitPrice, pricingUnit: "weight" as const }];
      const { el, face } = await mountOnPhone({ ...sirloin, variants });
      onTestFinished(() => void document.fonts.delete(face));
      const tile = el.shadowRoot!.querySelector<WtChoiceTile>("#variant-cut")!;
      const [label, hint] = [part(tile, "label"), part(tile, "hint")];
      const under = () => box(hint).top >= box(label).bottom && box(hint).left === box(label).left;
      return { el, tile, label, hint, under, end: box(button(tile)).right - 15 };
    }

    it.each([
      "Carved at the moment, by weight, with bread and tomatoes",
      "Xxxxxxxx xxxxx xxxxxxxx",
    ])("puts the price under %s, splits no word, and picking moves nothing", async (name) => {
      const { el, tile, label, hint, under } = await weighed(name, "148.00");
      const text = textIn(label);
      for (const word of text.data.matchAll(/\S+/g))
        expect(linesOf(text, word.index, word.index + word[0].length), word[0]).toBe(1);
      expect(under()).toBe(true);
      expect(box(label).top - box(button(tile)).top).toBeGreaterThanOrEqual(4);
      const before = [button(tile), label, hint].map(rect);
      button(tile).click();
      await settle(el);
      expect([button(tile), label, hint].map(rect)).toEqual(before);
      const { left, bottom } = box(part(tile, "check").firstElementChild!);
      expect(textRects(label).every((l) => l.right <= left || l.top >= bottom)).toBe(true);
    });

    it("keeps the price at the end of a 56-tall box while the longest word has room", async () => {
      const { tile, label, hint, end } = await weighed("Cut to order", "48.00");
      expect(box(button(tile)).height).toBeCloseTo(56, 0);
      expect(box(hint).left).toBeGreaterThanOrEqual(box(label).right);
      expect(box(hint).right).toBeCloseTo(end, 0);
      const [price, name] = [textRects(hint)[0]!, box(label)];
      expect(price.top - name.top).toBeCloseTo(name.bottom - price.bottom, 0);
    });

    it("splits only a word wider than the box and wraps only a price wider than it", async () => {
      const { tile, label, hint, under, end } = await weighed("Worcestershirepeppercorn", "48.00");
      expect(textRects(hint)).toHaveLength(1);
      tile.hint = "€48.00/tablespoon of worcestershirepeppercornsauce";
      await tile.updateComplete;
      const lines = [...textRects(label), ...textRects(hint)];
      for (const line of lines) {
        expect(line.right).toBeLessThanOrEqual(end);
        expect(line.left).toBe(box(label).left);
      }
      expect(linesOf(textIn(hint), 0, "€48.00".length)).toBe(1);
      expect(under()).toBe(true);
    });
  });
});

describe("a sent row's read-only panel", () => {
  const readOnly = {
    product: sirloin,
    quantity: "1.000",
    lineDetails: true,
    withNote: true,
    readOnly: true,
    initialSelections: {
      extras: [
        { listId: "cheese", productId: "cheddar", name: "Cheddar", price: "1.00", quantity: 2 },
        { listId: "side", productId: "chips", name: "Chips", price: "0.00", quantity: 1 },
      ],
      options: [{ listId: "doneness", labelId: "medium" }],
      note: "No salt",
    },
    nutrition: { allergens: { milk: {}, eggs: {} }, dietaryDeclarations: [] },
  };
  const headings = (root: ShadowRoot) =>
    [...root.querySelectorAll(".dish-options-body .choice-heading-name")].map((name) =>
      name.textContent!.trim(),
    );

  it("groups a recorded extra from a withdrawn list under its own heading", async () => {
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
      ...readOnly,
      initialSelections: {
        extras: [
          { listId: "withdrawn", productId: "olive", name: "Olive", price: "0.50", quantity: 2 },
        ],
      },
    });
    const groups = [...el.shadowRoot!.querySelectorAll(".recorded-line .recorded-group")];
    expect(groups.map((group) => group.querySelector("dt")!.textContent)).toEqual([
      "Quantity",
      "Extras",
    ]);
    expect(groups[1]?.querySelector("dd")?.textContent).toBe("Olive\u00a0×\u00a02");
  });

  it("heads the quantity, each answered group in the menu's order, the note and Contains, each over its answers as text", async () => {
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", readOnly);
    const root = el.shadowRoot!;
    expect(headings(root)).toEqual(["Quantity", "Doneness", "Side", "Cheese", "Note", "Contains"]);
    expect(
      [...root.querySelectorAll(".recorded-value")].map((value) => value.textContent!.trim()),
    ).toEqual(["1", "Medium", "Chips", "Cheddar\u00a0×\u00a02", "No salt"]);
    expect(root.querySelector("wt-choice-tile")).toBeNull();
    expect(
      [...root.querySelectorAll("[data-line-nutrition] .allergen-chip")].map((chip) =>
        chip.textContent!.trim(),
      ),
    ).toEqual(["Eggs", "Milk"]);
  });

  it("sets its headings where the panel's do, its answers where a tile's name starts, and its first heading 12 px under the top bar", async () => {
    const editable = await mount();
    const tile = editable.shadowRoot!.querySelector("wt-choice-tile")!;
    const tileText = textRects(part(tile, "label"))[0]!.left;
    const panelHeading = box(editable.shadowRoot!.querySelector(".choice-heading-name")!).left;
    cleanupWidgets();
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", readOnly);
    const root = el.shadowRoot!;
    for (const name of root.querySelectorAll(".dish-options-body .choice-heading-name"))
      expect.soft(box(name).left).toBeCloseTo(panelHeading, 0);
    for (const value of root.querySelectorAll(".recorded-value"))
      expect.soft(textRects(value)[0]!.left).toBeCloseTo(tileText, 0);
    const answer = textRects(root.querySelector(".recorded-value")!)[0]!.left;
    expect(box(root.querySelector("[data-line-nutrition] .allergen-chip")!).left).toBeCloseTo(
      answer,
      0,
    );
    const bar = box(root.querySelector("wt-top-bar")!);
    const first = box(root.querySelector(".choice-heading-name")!);
    expect(first.top - bar.bottom).toBeCloseTo(12, 0);
  });
});

describe("Contains in the panel", () => {
  const opened = (nutrition: LineNutrition) => ({
    product: { ...sirloin, offeredModifiers: [sauce] },
    quantity: "1",
    lineDetails: true,
    withNote: true,
    initialSelections: {},
    nutrition,
  });

  it("heads Contains as a group is headed, at the groups' inset, over the allergens as one line of the tiles' pills", async () => {
    const { el } = await mountWidget<TillModifierPicker>(
      "till-modifier-picker",
      opened({ allergens: { milk: {}, eggs: {}, fish: {} }, dietaryDeclarations: [] }),
    );
    const root = el.shadowRoot!;
    const group = box(root.querySelector(".choice-heading-name")!).left;
    const contains = root.querySelector("[data-line-nutrition] .choice-heading-name")!;
    expect(contains.textContent!.trim()).toBe("Contains");
    expect(box(contains).left).toBeCloseTo(group, 0);
    const chips = [...root.querySelectorAll("[data-line-nutrition] .allergen-chip")];
    expect(chips).toHaveLength(3);
    expect(new Set(chips.map((chip) => Math.round(box(chip).top))).size).toBe(1);
    const tileChip = root.querySelector("wt-choice-tile .allergen-chip")!;
    expect(getComputedStyle(chips[0]!).borderRadius).toBe(getComputedStyle(tileChip).borderRadius);
    expect(box(chips[0]!).height).toBeCloseTo(box(tileChip).height, 0);
    expect(box(chips[0]!).left).toBeCloseTo(group, 0);
  });

  it("in a sent row's read-only panel, sets the not-reviewed line where the answers above it start", async () => {
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
      ...opened({ allergens: null, dietaryDeclarations: [] }),
      readOnly: true,
    });
    const root = el.shadowRoot!;
    const line = [...root.querySelectorAll("[data-line-nutrition] p")].find(
      (p) => p.textContent!.trim() === "Allergens not yet reviewed",
    )!;
    expect(textRects(line)[0]!.left).toBeCloseTo(
      textRects(root.querySelector(".recorded-value")!)[0]!.left,
      0,
    );
  });

  it("drops the heading for a dish whose allergens are not reviewed, saying so on its own line at the groups' inset", async () => {
    const { el } = await mountWidget<TillModifierPicker>(
      "till-modifier-picker",
      opened({ allergens: null, dietaryDeclarations: [] }),
    );
    const root = el.shadowRoot!;
    const section = root.querySelector("[data-line-nutrition]")!;
    expect(section.textContent).not.toContain("Contains");
    const line = [...section.querySelectorAll("p")].find(
      (p) => p.textContent!.trim() === "Allergens not yet reviewed",
    )!;
    expect(line).toBeDefined();
    expect(textRects(line)[0]!.left).toBeCloseTo(
      box(root.querySelector(".choice-heading-name")!).left,
      0,
    );
  });
});

it("draws no line asking to correct the fields above the foot; the quantity field says what failed", async () => {
  const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product: { ...sirloin, offeredModifiers: [sauce] },
    quantity: "1.5",
    lineDetails: true,
    withNote: true,
    initialSelections: {},
  });
  el.shadowRoot!.querySelector('[name="quantity"]')!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "0" } }),
  );
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
  await el.updateComplete;
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { error: string }>('[name="quantity"]')!.error,
  ).toBe(t("line.quantity_invalid"));
  expect(el.shadowRoot!.querySelector(".form-message")).toBeNull();
});

it("starts the text under the note where the headings' text starts, and keeps boxed fields at the note's edge", async () => {
  const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product: { ...sirloin, offeredModifiers: [sauce] },
    quantity: "1.5",
    lineDetails: true,
    withNote: true,
    retainedExtras: [
      { listId: "gone", productId: "bacon", name: "Bacon", price: "1.00", quantity: 1 },
    ],
    initialSelections: {
      extras: [{ listId: "old", productId: "olive", name: "Olive", price: "0.50", quantity: 1 }],
    },
  });
  const root = el.shadowRoot!;
  const heading = box(root.querySelector(".choice-heading-name")!).left;
  const note = box(root.querySelector('[data-test="line-note"]')!).left;
  expect(heading - note).toBeGreaterThan(0);
  const refusal = root.querySelector(".dish-options-details .refusal")!;
  const kept = root.querySelector(".dish-options-details .retained-extras dt")!;
  expect(textRects(refusal)[0]!.left).toBeCloseTo(heading, 0);
  expect(textRects(kept)[0]!.left).toBeCloseTo(heading, 0);
  for (const field of root.querySelectorAll('[name="quantity"], [name="course"]'))
    expect(box(field).left).toBeCloseTo(note, 0);
});

it("aligns a draft's labels, choices, note, refusal and Remove with the dish heading", async () => {
  const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product: { ...sirloin, offeredModifiers: [sauce] },
    lineDetails: true,
    withNote: true,
    removeDraft: { disabled: false, run: () => {} },
    initialSelections: {
      extras: [{ listId: "old", productId: "olive", name: "Olive", price: "0.50", quantity: 1 }],
    },
  });
  const root = el.shadowRoot!;
  const left = box(root.querySelector("wt-dish-facts")!).left;
  expect(left - box(root.querySelector("wt-full-screen-panel")!).left).toBeCloseTo(21, 0);
  const labels = [...root.querySelectorAll(".choice-heading-name")];
  expect(labels.map((label) => label.textContent)).toEqual(["Sauce", "Note"]);
  for (const selector of ["wt-choice-tile", ".dish-options-note", "[data-remove-draft]"])
    expect(box(root.querySelector(selector)!).left).toBeCloseTo(left, 0);
  for (const label of labels) expect(box(label).left).toBeCloseTo(left, 0);
  expect(textRects(root.querySelector(".refusal")!)[0]!.left).toBeCloseTo(left, 0);
});
