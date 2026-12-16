import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { TillProduct } from "./api/menu-api.js";
import type { TillApp } from "./till-app.js";
import type { TillMenuBrowser } from "./widgets/menu-browser.js";
import { resized, showView, tickToSelect } from "./screens/till-table-order-screen.test-helpers.js";
import { flush, mountApp, openPartyTable, tableOrder, till } from "../test/party-app-fixture.js";
import { asPage } from "../test/page-layout.js";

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

/** Lays the app out as index.html does: the page padded by --wt-page-padding on every side. */
async function demoOrder(width: number, height: number): Promise<TillApp> {
  await page.viewport(width, height);
  const { el, host } = await mountApp({
    getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos", onboardingIntent: "demo" }),
    smallScreen: width < 1000,
  });
  asPage(host, el);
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

function expectBarAtTop(el: TillApp, bar: "wt-top-bar" | "wt-selecting-header"): void {
  expect(el.shadowRoot!.querySelector("[data-test=mode-indicator]")).toBeNull();
  const head = tableOrder(el)!.shadowRoot!.querySelector(bar)!.getBoundingClientRect();
  expect(head.height).toBeGreaterThan(0);
  expect(head.top).toBe(0);
}

describe("in demo mode the open table uses the whole screen", () => {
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
      expectBarAtTop(el, "wt-top-bar");
      await tickToSelect(tableOrder(el)!);
      await flush(el);
      await resized(tableOrder(el)!);
      expectBarAtTop(el, "wt-selecting-header");
    });
});
