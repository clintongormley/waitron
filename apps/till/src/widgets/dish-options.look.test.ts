import { afterEach, beforeEach, expect, it } from "vitest";
import { sirloin } from "../../test/dish-options.js";
import { setLocale } from "../i18n/t.js";
import type { TillModifierPicker } from "./modifier-picker.js";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "./test-helpers.js";
import "./modifier-picker.js";

beforeEach(async () => {
  setLocale("en");
  await pageAt(390, 844);
});
afterEach(async () => {
  cleanupWidgets();
  await resetPage();
});

async function mount() {
  const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product: sirloin,
  });
  await el.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return el;
}

const box = (element: Element) => element.getBoundingClientRect();
const button = (tile: Element) => tile.shadowRoot!.querySelector("button")!;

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
