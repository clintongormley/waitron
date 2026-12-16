import { expect } from "vitest";
import { drawnLines } from "../src/widgets/test-helpers.js";

/** CI's Linux font and Verdana both have wide digits, so a Mac measures close to what CI does. */
export const WIDE_FONT = '"DejaVu Sans", Verdana';

/** The parts of a screen built on `centeredAmountColumnStyles`. */
export async function amountScreen(el: HTMLElement) {
  const root = el.shadowRoot!;
  const entry = root.querySelector<HTMLElement>(".amount-entry")!;
  const field = entry.querySelector("wt-price-input")!;
  await field.updateComplete;
  const pad = entry.querySelector("till-numeric-pad")!;
  return {
    entry,
    field,
    typed: field.shadowRoot!.querySelector<HTMLInputElement>('[part~="amount"]')!,
    label: entry.querySelector("[data-amount-entry-label]")!,
    words: entry.previousElementSibling!,
    pad,
    keys: [...pad.shadowRoot!.querySelectorAll("[data-key]")],
    column: entry.parentElement!.parentElement!,
    top: root.querySelector("wt-top-bar")!.getBoundingClientRect().bottom,
    footTop: root.querySelector("[slot=footer]")!.getBoundingClientRect().top,
  };
}

/** The amount as drawn: its digits and the sign before or after them. */
function drawnFigure(typed: HTMLInputElement) {
  const sign = typed.closest(".amount-box")!.querySelector('[part="currency"]')!;
  const box = typed.getBoundingClientRect();
  const { paddingLeft, paddingRight } = getComputedStyle(typed);
  const digits = {
    left: box.left + parseFloat(paddingLeft),
    right: box.right - parseFloat(paddingRight),
  };
  const boxes = [digits, sign.getBoundingClientRect()];
  return {
    left: Math.min(...boxes.map((box) => box.left)),
    right: Math.max(...boxes.map((box) => box.right)),
  };
}

/** The label, one big amount centred under it, then `under` in order, then the keypad at the foot. */
export async function expectBigCentredAmount(el: HTMLElement, label: string, under: string[]) {
  const screen = await amountScreen(el);
  expect(screen.field.hasAttribute("data-centered-amount")).toBe(true);
  expect(parseFloat(getComputedStyle(screen.typed).fontSize)).toBeGreaterThanOrEqual(40);
  expect(screen.label.textContent).toBe(label);
  const labelBox = screen.label.getBoundingClientRect();
  const fieldBox = screen.field.getBoundingClientRect();
  const pad = screen.pad.getBoundingClientRect();
  expect(screen.words.getBoundingClientRect().bottom).toBeLessThanOrEqual(labelBox.top + 0.5);
  expect(labelBox.bottom).toBeLessThanOrEqual(fieldBox.top + 0.5);
  const centre = fieldBox.left + fieldBox.width / 2;
  expect(Math.abs(labelBox.left + labelBox.width / 2 - centre)).toBeLessThanOrEqual(1);
  expect(screen.typed.scrollWidth).toBeLessThanOrEqual(screen.typed.clientWidth);
  const figure = drawnFigure(screen.typed);
  expect(figure.right - figure.left).toBeLessThan(fieldBox.width - 50);
  expect(Math.abs((figure.left + figure.right) / 2 - centre)).toBeLessThanOrEqual(1);
  let above = fieldBox;
  for (const selector of under) {
    const box = screen.entry.querySelector(selector)!.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(above.bottom - 0.5);
    above = box;
  }
  expect(pad.top).toBeGreaterThan(above.bottom);
  expect(screen.column.getBoundingClientRect().bottom - pad.bottom).toBeLessThanOrEqual(16);
}

/** On a phone on its side, the label and the whole of `shown` are on screen, clear of the words and
 * of the keypad. All twelve keys are too, or without `allKeys` the last one scrolls into view. */
export async function expectAmountInView(
  el: HTMLElement,
  shown: string,
  { allKeys }: { allKeys: boolean },
) {
  const { typed, label, words, pad, keys, top, footTop } = await amountScreen(el);
  const labelBox = label.getBoundingClientRect();
  const figure = typed.getBoundingClientRect();
  expect(labelBox.top).toBeGreaterThanOrEqual(top - 0.5);
  expect(labelBox.bottom).toBeLessThanOrEqual(figure.top + 0.5);
  expect(figure.top).toBeGreaterThanOrEqual(top - 0.5);
  expect(figure.bottom).toBeLessThanOrEqual(footTop + 0.5);
  expect(typed.value).toBe(shown);
  expect(typed.scrollWidth).toBeLessThanOrEqual(typed.clientWidth);
  const wordsBox = words.getBoundingClientRect();
  expect(
    wordsBox.bottom <= labelBox.top + 0.5 || wordsBox.right <= labelBox.left + 0.5,
    "the words are clear of the amount",
  ).toBe(true);
  expect(words.scrollWidth).toBeLessThanOrEqual(words.clientWidth);
  expect(drawnFigure(typed).right).toBeLessThanOrEqual(pad.getBoundingClientRect().left);
  expect(keys).toHaveLength(12);
  if (!allKeys) {
    keys[11]!.scrollIntoView({ block: "end" });
    const last = keys[11]!.getBoundingClientRect();
    expect(last.top).toBeGreaterThanOrEqual(top - 0.5);
    expect(last.bottom).toBeLessThanOrEqual(footTop + 0.5);
    return;
  }
  const boxes = keys.map((key) => key.getBoundingClientRect());
  expect(Math.min(...boxes.map((box) => box.top))).toBeGreaterThanOrEqual(top - 0.5);
  expect(Math.max(...boxes.map((box) => box.bottom))).toBeLessThanOrEqual(footTop + 0.5);
}

/** On a phone on its side whose content is taller than its room: scrolled to the end, the last keypad
 * row stops `space-2` above the foot, and with `figure` the amount is in view with all twelve keys. */
export async function expectRoomUnderKeys(el: HTMLElement, { figure }: { figure: boolean }) {
  const { typed, keys, top, footTop } = await amountScreen(el);
  const screen = el.shadowRoot!.querySelector("wt-full-screen-panel")!;
  const body = screen.shadowRoot!.querySelector('[part~="body"]')!;
  expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  body.scrollTop = body.scrollHeight;
  const boxes = keys.map((key) => key.getBoundingClientRect());
  expect(footTop - Math.max(...boxes.map((box) => box.bottom))).toBeGreaterThanOrEqual(7.5);
  if (!figure) return;
  expect(typed.getBoundingClientRect().top).toBeGreaterThanOrEqual(top - 0.5);
  expect(Math.min(...boxes.map((box) => box.top))).toBeGreaterThanOrEqual(top - 0.5);
}

/** No choice tile breaks inside a word, or between an amount and its sign. */
export function expectNoBrokenTileWords(el: HTMLElement) {
  const tiles = [...el.shadowRoot!.querySelectorAll("wt-choice-tile")];
  expect(tiles.length).toBeGreaterThan(0);
  for (const tile of tiles) {
    const label = tile.shadowRoot!.querySelector('[part="label"]')!;
    const words = label
      .textContent!.trim()
      .split(/[ \n]+/)
      .map((word) => word.replace(/\s/g, ""));
    const lines = drawnLines(label);
    const broken = words.filter((word) => !lines.some((line) => line.includes(word)));
    expect(broken, lines.join(" / ")).toEqual([]);
  }
}

/** The field and each of `under` are as wide as the keypad, in its centred column. */
export async function expectOneKeypadColumn(el: HTMLElement, under: string[]) {
  const { entry, field, pad } = await amountScreen(el);
  const column = pad.getBoundingClientRect();
  expect(column.width).toBeGreaterThan(0);
  expect(column.width).toBeLessThan(500);
  expect(Math.abs(column.left + column.width / 2 - window.innerWidth / 2)).toBeLessThanOrEqual(1);
  for (const part of [field, ...under.map((selector) => entry.querySelector(selector)!)]) {
    const box = part.getBoundingClientRect();
    expect(Math.abs(box.left - column.left)).toBeLessThan(1);
    expect(Math.abs(box.width - column.width)).toBeLessThan(1);
  }
}

/** The amount as a person reads it, sign included, and the colour an empty one's digits are in. */
export async function shownAmount(el: HTMLElement) {
  const { field, typed } = await amountScreen(el);
  const box = field.shadowRoot!.querySelector(".amount-box")!;
  const sign = box.querySelector('[part="currency"]')!.textContent!.trim();
  const digits = typed.value || typed.placeholder;
  return {
    text: box.classList.contains("after") ? `${digits}${sign}` : `${sign}${digits}`,
    colour: getComputedStyle(typed, typed.value ? undefined : "::placeholder").color,
  };
}
