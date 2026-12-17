import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import {
  beer,
  flan,
  mount,
  resized,
  showView,
  store,
} from "./till-table-order-screen.test-helpers.js";

let viewport = { width: 0, height: 0 };
beforeEach(async () => {
  viewport = { width: window.innerWidth, height: window.innerHeight };
  setLocale("en");
  await page.viewport(1280, 800);
});
afterEach(async () => {
  cleanupWidgets();
  setLocale("en");
  await page.viewport(viewport.width, viewport.height);
});

async function withDishes(over: Partial<TillTableOrderScreen> = {}) {
  const mounted = await mount(over);
  store(mounted.el).addProduct(beer, "2");
  store(mounted.el).addProduct(flan, "1");
  await mounted.el.updateComplete;
  await resized(mounted.el);
  await showView(mounted.el, "order", { ifShown: true });
  return mounted.el;
}

const q = (el: TillTableOrderScreen, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector)!;

it.each([
  [390, "en"],
  [1280, "es"],
] as const)(
  "at %i px, the New order heading names the draft and is visible above its first course (%s)",
  async (width, lang) => {
    await page.viewport(width, 800);
    setLocale(lang);
    const el = await withDishes();
    const pane = q(el, "[data-draft-pane]");
    const title = q(el, "#draft-title");
    expect(pane.getAttribute("aria-labelledby")).toBe("draft-title");
    // Spanish words are read from the string tables (the English-only rule).
    const heading = lang === "en" ? "New order" : t("table.draft_title");
    if (lang === "es") expect(heading).not.toBe("New order");
    expect(title.textContent!.trim()).toBe(heading);
    const drawn = title.getBoundingClientRect();
    expect(drawn.width).toBeGreaterThan(1);
    expect(drawn.height).toBeGreaterThanOrEqual(48);
    const text = document.createRange();
    text.selectNodeContents(title);
    const letters = text.getBoundingClientRect();
    expect(letters.top - drawn.top).toBeCloseTo(drawn.bottom - letters.bottom, 0);
    el.style.setProperty("--wt-color-surface", "rgb(4, 5, 6)");
    const style = getComputedStyle(title);
    const dock = q(el, "[data-order-dock]");
    const edge =
      dock.getBoundingClientRect().left + parseFloat(getComputedStyle(dock).borderInlineStartWidth);
    expect(drawn.left + parseFloat(style.paddingInlineStart) - edge).toBeCloseTo(20, 0);
    expect(style.backgroundColor).toBe("rgb(4, 5, 6)");
    expect(getComputedStyle(q(el, "[data-draft-sections]")).borderTopWidth).toBe("0px");
    title.focus();
    expect(el.shadowRoot!.activeElement).toBe(title);
    const course = q(el, "[data-draft-group] [data-draft-group-name]").getBoundingClientRect();
    expect(course.top).toBeGreaterThanOrEqual(drawn.bottom);
  },
);

it("keeps a name and a focus target for an empty order without drawing a heading", async () => {
  const { el } = await mount();
  await resized(el);
  const title = q(el, "#draft-title");
  const basket = q(el, "[data-round-controls] till-basket");
  expect(title.getBoundingClientRect().height).toBeLessThanOrEqual(1);
  expect(q(el, "[data-draft-pane]").getAttribute("aria-labelledby")).toBe(title.id);
  expect(title.textContent?.trim()).toBe("New order");
  expect(basket.shadowRoot!.textContent).toContain("Basket is empty");
  title.focus();
  expect(el.shadowRoot!.activeElement).toBe(title);
});

it("with nothing sent, the sent-orders holder draws nothing and takes no gap", async () => {
  const el = await withDishes();
  const holder = q(el, "[data-sent-orders]");
  expect(getComputedStyle(holder).display).toBe("none");
  expect(holder.getBoundingClientRect().height).toBe(0);
});

it("a pay-first table keeps its Not sent heading drawn", async () => {
  const el = await withDishes({ tablePayFirst: true });
  const title = q(el, "#draft-title");
  expect(title.textContent!.trim()).toBe("New · Not sent");
  expect(title.checkVisibility()).toBe(true);
  expect(title.getBoundingClientRect().width).toBeGreaterThan(1);
  expect(title.getBoundingClientRect().height).toBeGreaterThan(1);
});

it.each([390, 1280])(
  "at %i px a pay-first row draws its box 8 px in, in the grip's 36 px column, with the border colour and no empty column before the dish",
  async (width) => {
    await page.viewport(width, 800);
    const el = await withDishes({ tablePayFirst: true });
    const button = q(el, '[data-draft-select="0"]');
    const row = button.assignedSlot!.closest(".entry")!.getBoundingClientRect();
    const drawn = button.querySelector(".draft-select-box")!;
    expect(drawn.getBoundingClientRect().left - row.left).toBeCloseTo(8, 0);
    const basket = button.assignedSlot!.getRootNode() as ShadowRoot;
    const quantity = basket
      .querySelector('[data-draft-row="0"] .row-name')!
      .getBoundingClientRect();
    expect(quantity.left - row.left).toBeCloseTo(36, 0);
    const probe = document.createElement("div");
    probe.style.color = "var(--wt-color-border)";
    el.shadowRoot!.append(probe);
    expect(getComputedStyle(drawn).borderTopColor).toBe(getComputedStyle(probe).color);
    probe.remove();
    // Its tap area stays a full tap wide, out over the row's side margin, short of the dish.
    const tap = button.getBoundingClientRect();
    expect(tap.width).toBeGreaterThanOrEqual(44);
    expect(tap.right).toBeLessThanOrEqual(quantity.left + 0.5);
    for (const x of [tap.left + 1, tap.right - 1]) {
      const hit = el.shadowRoot!.elementFromPoint(x, tap.top + tap.height / 2)!;
      expect(button.contains(hit)).toBe(true);
    }
  },
);
