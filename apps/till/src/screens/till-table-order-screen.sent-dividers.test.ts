import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, distance, paintedAt, rgb } from "../widgets/test-helpers.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { beer, flan, inWideShell, showView } from "./till-table-order-screen.test-helpers.js";
import { snoozed } from "./till-table-order-screen.current-orders.test-helpers.js";

beforeEach(() => setLocale("en"));
afterEach(async () => {
  cleanupWidgets();
  await page.viewport(414, 896);
});

/** The order area's sides: the window's on a narrow screen, the order column's inside its
 * dividing border side by side. */
function orderArea(el: HTMLElement, wide: boolean): { left: number; right: number } {
  if (!wide) return { left: 0, right: window.innerWidth };
  const pane = el.shadowRoot!.querySelector<HTMLElement>("[data-draft-pane]")!;
  const box = pane.getBoundingClientRect();
  return { left: box.left + parseFloat(getComputedStyle(pane).borderLeftWidth), right: box.right };
}

it.each([
  // width, height, handheld, the quantity's left edge in a 24 px page padding. The browser window
  // is 720 px tall, so no frame here is scaled to fit it and a screenshot holds each pixel as drawn.
  [390, 720, true, 68],
  [700, 720, false, 76],
  [1024, 720, false, 653],
])(
  "at %i × %i the lines between sent rows run the order area's width, the words unmoved",
  async (width, height, handheld, quantityLeft) => {
    const { el, host } = await inWideShell(width, height, { handheld, currentOrders: snoozed() });
    expect(window.frameElement!.getBoundingClientRect().height, "an unscaled frame").toBe(height);
    await showView(el, "order", { ifShown: true });
    const sent = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
    await sent.updateComplete;
    const dockTop = el
      .shadowRoot!.querySelector<HTMLElement>("[data-order-dock]")!
      .getBoundingClientRect().top;
    const lined = [
      ...sent.shadowRoot!.querySelectorAll<HTMLElement>(".sent-row:not(.sent-portion), .reminder"),
    ].filter((row) => row.getBoundingClientRect().bottom < dockTop);
    expect(lined.filter((row) => row.matches(".sent-row")).length).toBeGreaterThanOrEqual(2);
    expect(lined.some((row) => row.matches(".reminder"))).toBe(true);
    const area = orderArea(el, width === 1024);
    for (const row of lined) {
      const quantity = row.querySelector(".row-qty");
      if (quantity !== null) expect(quantity.getBoundingClientRect().left).toBe(quantityLeft);
      const box = row.getBoundingClientRect();
      const line = rgb(getComputedStyle(row).borderBottomColor);
      const y = Math.ceil(box.bottom) - 1;
      for (const x of [area.left, area.right - 1]) {
        const painted = await paintedAt(host, x, y);
        const above = await paintedAt(host, x, y - 3);
        const where = `${row.className} at x ${x}: ${painted}, above it ${above}`;
        expect(distance(painted, line), where).toBeLessThan(3);
        expect(distance(above, line), where).toBeGreaterThan(10);
      }
    }
  },
);

it("an opened sent row keeps its frame inside the list, its line not drawn to the window's sides", async () => {
  const { el, host } = await inWideShell(390, 720, { handheld: true, currentOrders: snoozed() });
  await showView(el, "order", { ifShown: true });
  const sent = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await sent.updateComplete;
  const closed = sent.shadowRoot!.querySelector<HTMLElement>("li.sent-row:has(> [data-sent-row])")!;
  const before = closed.getBoundingClientRect();
  closed.querySelector<HTMLElement>("[data-sent-row]")!.click();
  await sent.updateComplete;
  const opened = sent.shadowRoot!.querySelector<HTMLElement>(".sent-row[data-open]")!;
  expect(opened).toBe(closed);
  const box = opened.getBoundingClientRect();
  expect(box.left).toBeGreaterThan(before.left);
  expect(box.right).toBeLessThan(before.right);
  const others = sent.shadowRoot!.querySelector<HTMLElement>(".sent-row:not([data-open])")!;
  const line = rgb(getComputedStyle(others).borderBottomColor);
  const frame = rgb(getComputedStyle(opened).borderBottomColor);
  const y = Math.ceil(box.bottom) - 1;
  for (const x of [0, Math.floor(box.left) - 2, Math.ceil(box.right) + 1, window.innerWidth - 1]) {
    const painted = await paintedAt(host, x, y);
    expect(distance(painted, line), `x ${x}: ${painted}`).toBeGreaterThan(10);
    expect(distance(painted, frame), `x ${x}: ${painted}`).toBeGreaterThan(10);
  }
});

it.each([
  // width, height, handheld, the draft quantity's left edge as drawn before the lines ran wider.
  [390, 720, true, 68],
  [370, 720, true, 63.5],
  [350, 720, true, 60],
  [700, 720, false, 76],
  [1024, 720, false, 653],
])(
  "at %i × %i the lines between draft rows run the order area's width, the words unmoved",
  async (width, height, handheld, quantityLeft) => {
    const { el, host } = await inWideShell(width, height, { handheld, currentOrders: snoozed() });
    el.draftStore!.addProduct(beer, "2");
    el.draftStore!.addProduct(flan, "1");
    await el.updateComplete;
    await showView(el, "order", { ifShown: true });
    const basket = el.shadowRoot!.querySelector<HTMLElement>(".draft-section > till-basket")!;
    const drafts = [
      ...basket.shadowRoot!.querySelectorAll<HTMLElement>(".order-lines > .entry.draft-row"),
    ];
    expect(drafts.length).toBeGreaterThanOrEqual(2);
    const area = orderArea(el, width === 1024);
    for (const row of drafts) {
      row.scrollIntoView({ block: "center" });
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
      const quantity = row.querySelector(".row-qty")!;
      expect(quantity.getBoundingClientRect().left).toBe(quantityLeft);
      const box = row.getBoundingClientRect();
      const y = Math.ceil(box.bottom) - 1;
      const line = rgb(getComputedStyle(sentLineColour(el)).borderBottomColor);
      for (const x of [area.left, area.right - 1]) {
        const painted = await paintedAt(host, x, y);
        const above = await paintedAt(host, x, y - 3);
        const where = `draft row at x ${x}: ${painted}, above it ${above}`;
        expect(distance(painted, line), where).toBeLessThan(3);
        expect(distance(above, line), where).toBeGreaterThan(10);
      }
    }
  },
);

/** A closed sent row, whose bottom border is the line colour the draft rows' lines share. */
function sentLineColour(el: HTMLElement): HTMLElement {
  const sent = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  return sent.shadowRoot!.querySelector<HTMLElement>(".sent-row:not([data-open])")!;
}

it.each([
  [390, true],
  [1024, false],
])("at %i px an unfolded dish's line runs the order area's width", async (width, handheld) => {
  const { el, host } = await inWideShell(width, 720, { handheld, currentOrders: snoozed() });
  el.draftStore!.addProduct(beer, "2");
  el.draftStore!.addProduct(flan, "1");
  await el.updateComplete;
  await showView(el, "order", { ifShown: true });
  el.shadowRoot!.querySelector<HTMLElement>('[data-split-draft-line="0"]')!.click();
  await el.updateComplete;
  const family = el.shadowRoot!.querySelector<HTMLElement>(".draft-family-controls")!;
  family.scrollIntoView({ block: "center" });
  await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  const line = rgb(getComputedStyle(family).borderBottomColor);
  const y = Math.ceil(family.getBoundingClientRect().bottom) - 1;
  const area = orderArea(el, !handheld);
  for (const x of [area.left, area.right - 1]) {
    const painted = await paintedAt(host, x, y);
    const above = await paintedAt(host, x, y - 3);
    const where = `x ${x}: ${painted}, above it ${above}`;
    expect(distance(painted, line), where).toBeLessThan(3);
    expect(distance(above, line), where).toBeGreaterThan(10);
  }
});
