import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { TillProduct } from "./api/menu-api.js";
import type { TillApp } from "./till-app.js";
import type { TillMenuBrowser } from "./widgets/menu-browser.js";
import { resized, showView, tickToSelect } from "./screens/till-table-order-screen.test-helpers.js";
import { flush, mountApp, openPartyTable, tableOrder, till } from "../test/party-app-fixture.js";

const dish: TillProduct = {
  id: "flan",
  menuItemId: "flan",
  menuId: "cat-default",
  name: "Flan",
  pricingUnit: "each",
  unitPrice: "5.00",
  category: null,
  allergens: null,
};

/** What a person's pointer would land on there, through every shadow root. */
function deepestAt(x: number, y: number): Element | null {
  let hit = document.elementFromPoint(x, y);
  while (hit?.shadowRoot) {
    const inner = hit.shadowRoot.elementFromPoint(x, y);
    if (inner === null || inner === hit) break;
    hit = inner;
  }
  return hit;
}

/** Lays the app out as index.html does: the page padded by --wt-page-padding on every side. */
async function demoOrder(width: number, height: number): Promise<TillApp> {
  await page.viewport(width, height);
  const { el, host } = await mountApp({
    getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos", onboardingIntent: "demo" }),
    smallScreen: width < 1000,
  });
  const padding = innerWidth <= 640 ? "8px" : "24px";
  Object.assign(host.style, { position: "fixed", inset: "0", boxSizing: "border-box", padding });
  host.style.setProperty("--wt-page-padding", padding);
  el.style.display = "block";
  el.style.height = "100%";
  const order = await openPartyTable(el);
  order
    .shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!
    .store.addProduct(dish, "1");
  await flush(el);
  await resized(order);
  if (!order.wide) {
    await showView(order, "order", { ifShown: true, scripted: true });
    await resized(order);
  }
  return el;
}

/** The strip's word is drawn whole, its band spans the window's top, and the order's bar starts
 * at or below the band's foot. */
function expectStripWhole(el: TillApp, bar: "wt-top-bar" | "wt-selecting-header"): void {
  const strip = el.shadowRoot!.querySelector<HTMLElement>("[data-test=mode-indicator]")!;
  const range = document.createRange();
  range.selectNodeContents(strip);
  const text = range.getBoundingClientRect();
  const x = text.left + text.width / 2;
  for (const y of [text.top + 1, text.bottom - 1]) expect(deepestAt(x, y)).toBe(strip);
  const head = tableOrder(el)!.shadowRoot!.querySelector(bar)!.getBoundingClientRect();
  expect(head.height).toBeGreaterThan(0);
  const band = strip.getBoundingClientRect();
  expect(head.top).toBeGreaterThanOrEqual(band.bottom);
  // A band narrower than the bar beneath it reads as a tab sticking up from the bar.
  expect([band.left, band.top, band.right]).toEqual([0, 0, innerWidth]);
}

describe("in demo mode the Demo strip stays whole above the open table's order", () => {
  const oldWidth = innerWidth,
    oldHeight = innerHeight;
  afterEach(async () => {
    await page.viewport(oldWidth, oldHeight);
  });

  for (const [width, height] of [
    [390, 844],
    [844, 390],
    [1280, 800],
  ] as const)
    it(`at ${width}x${height}, at rest and while selecting`, async () => {
      const el = await demoOrder(width, height);
      expectStripWhole(el, "wt-top-bar");
      await tickToSelect(tableOrder(el)!);
      await flush(el);
      await resized(tableOrder(el)!);
      expectStripWhole(el, "wt-selecting-header");
    });
});
