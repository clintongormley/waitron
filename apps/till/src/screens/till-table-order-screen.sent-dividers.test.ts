import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, distance, paintedAt, rgb } from "../widgets/test-helpers.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { inWideShell, showView } from "./till-table-order-screen.test-helpers.js";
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
