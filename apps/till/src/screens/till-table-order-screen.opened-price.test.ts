import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { expandSentCourse } from "../../test/open-sent-row.js";
import { DraftStore } from "../state/draft-sync.js";
import { setLocale } from "../i18n/t.js";
import type { TillBasket } from "../widgets/basket.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import { beer, flan, mount, resized, showView } from "./till-table-order-screen.test-helpers.js";
import { current, now, row } from "./till-table-order-screen.current-orders.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

const viewport = [innerWidth, innerHeight] as const;
beforeEach(() => setLocale("en"));
afterEach(async () => {
  cleanupWidgets();
  await page.viewport(...viewport);
});

const panel = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
const basket = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<TillBasket>("till-basket")!;

async function settled(el: TillTableOrderScreen) {
  await el.updateComplete;
  await basket(el).updateComplete;
  await panel(el).updateComplete;
  await new Promise((resolve) => requestAnimationFrame(resolve));
}

async function onOrder(width: number) {
  await page.viewport(width, 900);
  const draft = new DraftStore();
  draft.loadFrom("draft", [
    { product: beer, quantity: "2", place: { kind: "fire" } },
    { product: flan, quantity: "1", place: { kind: "fire" } },
  ]);
  const { el, host } = await mount({
    currentOrders: current({
      groups: [],
      hasGroups: false,
      reminder: null,
      ungrouped: [
        row("l-0", "Dish 0", "3.000", { lineNo: 1 }),
        row("l-1", "Dish 1", "1.000", { lineNo: 2 }),
      ],
    }),
    groups: [],
    now,
    draftStore: draft,
  });
  host.style.width = "100vw";
  await resized(el);
  await showView(el, "order", { ifShown: true, scripted: true });
  await resized(el);
  await settled(el);
  return el;
}

const priceEnd = (entry: Element) =>
  entry.querySelector(".row-price")!.getBoundingClientRect().right;
const draftEntry = (el: TillTableOrderScreen, index: number) =>
  basket(el).shadowRoot!.querySelector(`[data-draft-row="${index}"]`)!.closest(".entry")!;
const sentEntry = (el: TillTableOrderScreen, n: number) =>
  panel(el).shadowRoot!.querySelector(`[data-sent-row="l-${n}"]`)!.closest("li")!;

it.each([390, 700, 1024])(
  "ends an opened row's price where it ended closed, new or sent, with or without the split control, at %i px",
  async (width) => {
    const el = await onOrder(width);
    const split = (index: number) =>
      el.shadowRoot!.querySelector(`[data-split-draft-line="${index}"]`) !== null;
    expect([split(0), split(1)], "the dish of two has the split control").toEqual([true, false]);
    for (const index of [0, 1]) {
      const closed = priceEnd(draftEntry(el, index));
      await userEvent.click(basket(el).shadowRoot!.querySelector(`[data-draft-row="${index}"]`)!);
      await settled(el);
      expect(draftEntry(el, index).hasAttribute("data-open")).toBe(true);
      const opened = priceEnd(draftEntry(el, index));
      expect(
        Math.abs(opened - closed),
        `new dish ${index}: opened ${opened}, closed ${closed}`,
      ).toBeLessThanOrEqual(1);
      await userEvent.click(basket(el).shadowRoot!.querySelector(`[data-draft-row="${index}"]`)!);
      await settled(el);
    }
    for (const n of [0, 1]) {
      const heading = sentEntry(el, n)
        .closest("section[data-sent-section]")!
        .querySelector("wt-course-heading")!;
      await expandSentCourse(heading);
      const closed = priceEnd(sentEntry(el, n));
      await userEvent.click(panel(el).shadowRoot!.querySelector(`[data-sent-row="l-${n}"]`)!);
      await settled(el);
      expect(sentEntry(el, n).hasAttribute("data-open")).toBe(true);
      const opened = priceEnd(sentEntry(el, n));
      expect(
        Math.abs(opened - closed),
        `sent dish ${n}: opened ${opened}, closed ${closed}`,
      ).toBeLessThanOrEqual(1);
      await userEvent.click(panel(el).shadowRoot!.querySelector(`[data-sent-row="l-${n}"]`)!);
      await settled(el);
    }
  },
);
