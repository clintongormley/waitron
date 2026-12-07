import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import {
  coffee,
  defaultMenu,
  emit,
  fixtureOffers,
  flush,
  mountApp,
  resetDraftServer,
  shell,
  till,
  toCounter,
} from "../test/till-app-fixture.js";
import { asPage } from "../test/drill-edge-layout.js";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";

/** Enough dishes that the Counter's menu and a basket holding them all scroll. */
const dishes = Array.from({ length: 80 }, (_, index) => ({
  ...coffee,
  id: `dish-${index}`,
  menuItemId: `menu-item-dish-${index}`,
  name: `Dish ${index}`,
}));

/** Lit's render and two frames, so the basket has finished bringing its newest line into view. */
async function settled(el: TillApp): Promise<void> {
  await flush(el);
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
}

async function counterTill(width: number, height: number): Promise<TillApp> {
  await page.viewport(width, height);
  const { el, host } = await mountApp({
    smallScreen: width < 640,
    getTill: vi.fn().mockResolvedValue({ ...till, onboardingIntent: undefined }),
    listDefaultZoneOffers: vi
      .fn()
      .mockResolvedValue(fixtureOffers({ menus: [defaultMenu], products: dishes })),
  });
  asPage(host, el);
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull());
  const counter = await toCounter(el);
  for (const dish of dishes.slice(0, 40)) counter.store.addProduct(dish, "1");
  await settled(el);
  return el;
}

const counterScreen = (el: TillApp) => el.shadowRoot!.querySelector("till-counter-screen")!;
/** The Counter's lists that scroll at this size: the basket always, the menu beside it on a till. */
const scrollers = (el: TillApp) =>
  [
    ...counterScreen(el).shadowRoot!.querySelectorAll<HTMLElement>(".menu-cell, .basket-cell"),
  ].filter((cell) => cell.scrollHeight > cell.clientHeight + 300);
const findBill = (el: TillApp) => el.shadowRoot!.querySelector("till-find-bill-screen");
const sides = (box: Element) => {
  const { left, right } = box.getBoundingClientRect();
  return { left, right };
};

describe("the Counter behind Find a bill keeps its place and gets its sides back on Back", () => {
  const oldWidth = innerWidth,
    oldHeight = innerHeight;
  beforeEach(resetDraftServer);
  afterEach(async () => {
    cleanupWidgets();
    await page.viewport(oldWidth, oldHeight);
  });

  it.each([
    [390, 844],
    [1280, 800],
  ])("at %i × %i", async (width, height) => {
    const el = await counterTill(width, height);
    await vi.waitFor(() => expect(scrollers(el).length).toBe(width < 640 ? 1 : 2));
    expect(shell(el)!.getAttribute("data-order-edge")).toBe("counter");
    const before = sides(counterScreen(el));
    const lists = scrollers(el);
    for (const list of lists) list.scrollTop = 300;
    await settled(el);
    expect(
      lists.map((list) => list.scrollTop),
      "before Find a bill",
    ).toEqual(lists.map(() => 300));

    emit(shell(el)!, "find-bill");
    await flush(el);
    await vi.waitFor(() => expect(findBill(el)?.hasAttribute("hidden")).toBe(false));
    expect(shell(el)!.getAttribute("data-order-edge")).toBe("drill");

    emit(findBill(el)!.shadowRoot!.querySelector("wt-top-bar")!, "wt-back");
    await flush(el);
    await vi.waitFor(() => expect(shell(el)!.getAttribute("data-order-edge")).toBe("counter"));
    await settled(el);

    expect(
      scrollers(el).map((list) => list.scrollTop),
      "the lists' scroll positions",
    ).toEqual(lists.map(() => 300));
    expect(scrollers(el), "the same scrolling lists").toEqual(lists);
    expect(sides(counterScreen(el)), "the Counter's sides").toEqual(before);
  });
});
