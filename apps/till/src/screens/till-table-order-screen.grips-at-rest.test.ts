import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { expandSentCourse } from "../../test/open-sent-row.js";
import type { WtSelectingHeader } from "@waitron/ui";
import { cleanupWidgets, resizeTestWindow } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { DraftStore } from "../state/draft-sync.js";
import { current, groups, now } from "./till-table-order-screen.current-orders.test-helpers.js";
import { baskets, open, q } from "./till-table-order-screen.drag.test-helpers.js";
import { flan, mount, resized, showView } from "./till-table-order-screen.test-helpers.js";
import type { TillBasket } from "../widgets/basket.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

beforeEach(async () => {
  setLocale("en");
  await page.viewport(1280, 1800);
});
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
  setLocale("en");
});

const header = (el: TillTableOrderScreen) => q(el, "wt-selecting-header") as WtSelectingHeader;
const box = (el: TillTableOrderScreen, index: number) => q(el, `[data-draft-select="${index}"]`);
const grip = (el: TillTableOrderScreen, index: number) => q(el, `[data-draft-grip="${index}"]`);
const drawnBox = (el: TillTableOrderScreen, index: number) =>
  box(el, index).querySelector<HTMLElement>(".draft-select-box")!;
const courseBox = (el: TillTableOrderScreen, group: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-draft-group="${group}"] .draft-course-select`);
const rowOpen = (el: TillTableOrderScreen, index: number) =>
  [...el.shadowRoot!.querySelectorAll<TillBasket>("till-basket")]
    .find((basket) => basket.lineIndexes?.includes(index))!
    .shadowRoot!.querySelector<HTMLElement>(`[data-draft-row="${index}"]`)!;

/** Seen: some part of it is painted inside the window, not clipped to a pixel. */
function seen(element: Element): boolean {
  const rect = element.getBoundingClientRect();
  return rect.width > 2 && rect.height > 2 && getComputedStyle(element).visibility !== "hidden";
}

/** Tabs from the row's own button backwards to the control just before it. */
async function tabTo(el: TillTableOrderScreen, index: number) {
  rowOpen(el, index).focus();
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  await el.updateComplete;
}

it("at rest a new row shows its grip and no box, and its course heading no box", async () => {
  const { el } = await open();
  expect(seen(grip(el, 1))).toBe(true);
  expect(seen(box(el, 1))).toBe(false);
  // Nothing is drawn over the grip: a press at its middle lands on the grip.
  const at = grip(el, 1).getBoundingClientRect();
  const hit = el.shadowRoot!.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2)!;
  expect(grip(el, 1).contains(hit)).toBe(true);
  expect(courseBox(el, "new:1")).toBeNull();
  // The box takes the grip's column: the row keeps no empty column for it.
  const gripRight = grip(el, 1).getBoundingClientRect().right;
  expect(rowOpen(el, 1).getBoundingClientRect().left).toBeCloseTo(gripRight, 0);
});

it("Tab reaches a row's checkbox, drawn 24 px over the grip; Space ticks it and starts selecting", async () => {
  const { el } = await open();
  await tabTo(el, 1);
  expect(el.shadowRoot!.activeElement).toBe(box(el, 1));
  expect(box(el, 1).getAttribute("role")).toBe("checkbox");
  expect(box(el, 1).getAttribute("aria-label")).toMatch(/^Select · Flan/);
  const drawn = drawnBox(el, 1).getBoundingClientRect();
  expect([drawn.width, drawn.height]).toEqual([24, 24]);
  const gripRect = grip(el, 1).getBoundingClientRect();
  expect(drawn.left).toBeGreaterThanOrEqual(gripRect.left - 8);
  expect(drawn.right).toBeLessThanOrEqual(gripRect.right + 8);
  expect(seen(grip(el, 1))).toBe(false);

  await userEvent.keyboard(" ");
  await el.updateComplete;
  await baskets(el);
  expect(header(el).open).toBe(true);
  expect(box(el, 1).getAttribute("aria-checked")).toBe("true");
  expect(el.shadowRoot!.activeElement).toBe(box(el, 1));
});

it("a click from assistive technology on the hidden box ticks it and starts selecting", async () => {
  const { el } = await open();
  box(el, 2).click();
  await el.updateComplete;
  await baskets(el);
  expect(header(el).open).toBe(true);
  expect(box(el, 2).getAttribute("aria-checked")).toBe("true");
  expect(seen(drawnBox(el, 2))).toBe(true);
});

it("a course heading's box shows once selecting starts", async () => {
  const { el } = await open();
  box(el, 1).click();
  await el.updateComplete;
  await baskets(el);
  const course = courseBox(el, "new:1")!;
  expect(seen(course.querySelector(".draft-select-box")!)).toBe(true);
});

it("a focused box hides only its own row's grip, not an earlier row's in the same course", async () => {
  const draft = new DraftStore();
  draft.loadFrom("draft", [
    { product: flan, quantity: "1", place: { kind: "new", slot: 1 } },
    {
      product: { ...flan, id: "pie", name: "Pie" },
      quantity: "1",
      place: { kind: "new", slot: 1 },
    },
  ]);
  const { el } = await mount({ draftStore: draft, currentOrders: current(), groups, now });
  await resizeTestWindow(1280);
  el.style.width = "1280px";
  await resized(el);
  await baskets(el);
  // One course: both grips and boxes share a parent.
  expect(grip(el, 0).parentElement).toBe(grip(el, 1).parentElement);

  await tabTo(el, 1);
  expect(el.shadowRoot!.activeElement).toBe(box(el, 1));
  expect(seen(grip(el, 0))).toBe(true);
  expect(seen(grip(el, 1))).toBe(false);

  rowOpen(el, 1).focus();
  await el.updateComplete;
  expect(seen(grip(el, 0))).toBe(true);
  expect(seen(grip(el, 1))).toBe(true);
});

it.each([390, 1280])(
  "at %i px a focused box's ring stays 2 px clear of the row's quantity, in a 44 px tap square",
  async (width) => {
    await page.viewport(width, 1800);
    const { el } = await open(`${width}px`);
    if (width < 1280) await showView(el, "order");
    await tabTo(el, 1);
    expect(el.shadowRoot!.activeElement).toBe(box(el, 1));
    const drawn = drawnBox(el, 1);
    const style = getComputedStyle(drawn);
    expect(style.outlineStyle).toBe("solid");
    const ringRight =
      drawn.getBoundingClientRect().right +
      Number.parseFloat(style.outlineOffset) +
      Number.parseFloat(style.outlineWidth);
    const quantity = rowOpen(el, 1).querySelector(".row-qty")!.getBoundingClientRect();
    expect(quantity.left - ringRight).toBeGreaterThanOrEqual(2);
    const tap = box(el, 1).getBoundingClientRect();
    expect([tap.width, tap.height].every((side) => side >= 44)).toBe(true);
    // The whole square takes a tap: nothing clips its edges.
    for (const x of [tap.left + 1, tap.right - 1]) {
      const hit = el.shadowRoot!.elementFromPoint(x, tap.top + tap.height / 2)!;
      expect(box(el, 1).contains(hit)).toBe(true);
    }
    expect(drawn.getBoundingClientRect().width).toBe(24);
  },
);

it.each([390, 1280])(
  "at %i px a sent row's quantity and name start where a new row's do, 36 px into the row (frame af 1)",
  async (width) => {
    await page.viewport(width, 1800);
    const { el } = await open(`${width}px`);
    if (width < 1280) await showView(el, "order");
    const sent = q(el, "till-sent-orders").shadowRoot!.querySelector<HTMLElement>(
      "li:not([data-sent-portion]) > [data-sent-dish-sheet] > [data-sent-row]",
    )!;
    await expandSentCourse(
      sent.closest("section[data-sent-section]")!.querySelector("wt-course-heading")!,
    );
    const sentRow = sent.closest("li")!.getBoundingClientRect();
    const newRow = rowOpen(el, 1).closest(".entry")!.getBoundingClientRect();
    expect(sentRow.left).toBeCloseTo(newRow.left, 0);
    const start = (button: HTMLElement, part: string, row: DOMRect) =>
      button.querySelector(part)!.getBoundingClientRect().left - row.left;
    expect(start(sent, ".row-qty", sentRow)).toBeCloseTo(36, 0);
    expect(start(rowOpen(el, 1), ".row-qty", newRow)).toBeCloseTo(36, 0);
    expect(start(sent, ".row-text", sentRow)).toBeCloseTo(
      start(rowOpen(el, 1), ".row-text", newRow),
      0,
    );
  },
);

/** Where a new course's heading words start, from its header's left edge. */
function headingStart(el: TillTableOrderScreen, group: string): number {
  const header = q(el, `[data-draft-group="${group}"] .draft-course-header`);
  const words = header
    .querySelector("wt-course-heading")!
    .shadowRoot!.querySelector("#course")!
    .getBoundingClientRect();
  return words.left - header.getBoundingClientRect().left;
}

it("a course heading's words start 16 px in, with a grip or without", async () => {
  const { el } = await open();
  expect(q(el, '[data-draft-group="join:g3"] [data-draft-course-grip]')).toBeNull();
  expect(headingStart(el, "join:g3")).toBeCloseTo(16, 0);
  expect(q(el, '[data-draft-group="new:1"] [data-draft-course-grip]')).not.toBeNull();
  expect(headingStart(el, "new:1")).toBeCloseTo(16, 0);
});

it("every new course heading's words make room for its box, 52 px in, once selecting starts", async () => {
  const { el } = await open();
  box(el, 1).click();
  await el.updateComplete;
  await baskets(el);
  expect(header(el).open).toBe(true);
  expect(courseBox(el, "new:1")).not.toBeNull();
  for (const group of ["fire", "new:1", "new:2", "join:g3"])
    expect(headingStart(el, group), group).toBeCloseTo(52, 0);
});
