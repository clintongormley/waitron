import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TillProduct } from "../api/menu-api.js";
import { DraftStore } from "../state/draft-sync.js";
import type { TillBasket } from "../widgets/basket.js";
import type { TillProductInfo } from "../widgets/product-info.js";
import "../widgets/product-info.js";
import { cleanupWidgets, mountWidget, resizeTestWindow } from "../widgets/test-helpers.js";
import { allergenLabel } from "@waitron/shared";
import { en, es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import { beer, flan, mount, resized } from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

beforeEach(async () => {
  setLocale("en");
  await page.viewport(1280, 1800);
});
afterEach(() => {
  setLocale("en");
  cleanupWidgets();
});

const tortilla: TillProduct = {
  ...beer,
  id: "tortilla",
  menuItemId: "offer-tortilla",
  name: "Tortilla",
  customerName: { en: "Spanish omelette for guests" },
  description: { en: "Potato and onion omelette" },
  allergens: { eggs: {}, gluten: { kinds: ["wheat"] } },
  dietaryDeclarations: ["vegetarian"],
};
const unreviewed: TillProduct = { ...flan, allergens: null };
const noneDeclared: TillProduct = { ...flan, id: "bread", name: "Bread", allergens: {} };

async function open(products: TillProduct[]) {
  const draft = new DraftStore();
  draft.loadFrom(
    "draft",
    products.map((product) => ({ product, quantity: "1", place: { kind: "fire" as const } })),
  );
  const { el } = await mount({ draftStore: draft });
  await resizeTestWindow(1280);
  el.style.width = "1280px";
  await resized(el);
  await settled(el);
  return el;
}

async function settled(el: TillTableOrderScreen) {
  await el.updateComplete;
  for (const basket of el.shadowRoot!.querySelectorAll<TillBasket>("till-basket"))
    await basket.updateComplete;
}

const opened = (el: TillTableOrderScreen, index: number) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-draft-open="${index}"]`);
const info = (el: TillTableOrderScreen, index: number) =>
  opened(el, index)?.querySelector<HTMLElement>("[data-draft-open-info]") ?? null;
const text = (element: Element | null) => element?.textContent?.replace(/\s+/g, " ").trim() ?? "";

async function tapRow(el: TillTableOrderScreen, index: number) {
  const basket = [...el.shadowRoot!.querySelectorAll<TillBasket>("till-basket")].find((each) =>
    each.lineIndexes?.includes(index),
  )!;
  await userEvent.click(
    basket.shadowRoot!.querySelector<HTMLElement>(`[data-draft-row="${index}"]`)!,
  );
  await settled(el);
}

it("an opened dish shows its description, allergens by name and diet labels above its controls", async () => {
  const el = await open([tortilla]);
  await tapRow(el, 0);
  const facts = info(el, 0)!;
  expect(text(facts.querySelector("[data-description]"))).toBe("Potato and onion omelette");
  const rowFontSize = getComputedStyle(facts).fontSize;
  expect(getComputedStyle(facts.querySelector("[data-description]")!).fontSize).toBe(rowFontSize);
  const muted = document.createElement("span");
  muted.style.color = "var(--wt-color-text-muted)";
  facts.append(muted);
  expect(getComputedStyle(facts.querySelector("[data-description]")!).color).toBe(
    getComputedStyle(muted).color,
  );
  muted.remove();
  const toggle = page.elementLocator(facts).getByRole("button", {
    name: /Cereals containing gluten.*Eggs.*Vegetarian.*No meat.*No fish/,
  });
  expect(toggle.query()).not.toBeNull();
  await toggle.click();
  const disclosed = page.elementLocator(facts);
  await expect.element(disclosed.getByRole("heading", { name: "Contains" })).toBeVisible();
  expect(
    disclosed
      .getByRole("listitem")
      .all()
      .map((row) => text(row.element())),
  ).toEqual(["Cereals containing gluten (Wheat)", "Eggs", "Vegetarian", "No meat", "No fish"]);
  expect(getComputedStyle(disclosed.getByRole("listitem").first().element()).fontSize).toBe(
    rowFontSize,
  );
  expect(info(el, 0)).toBe(facts);
  // The information reads as the dish's, before the stepper, Options and Note.
  const options = opened(el, 0)!.querySelector("[data-draft-open-options]")!;
  expect(facts.compareDocumentPosition(options) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(facts.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    options.getBoundingClientRect().top,
  );
  // No (i), availability switch or Add to order in the box, and no guest-facing name.
  const box = opened(el, 0)!;
  expect(box.querySelector("[data-availability]")).toBeNull();
  expect(box.querySelector("[data-add]")).toBeNull();
  expect(box.querySelector("[data-info]")).toBeNull();
  expect(text(box)).not.toContain("Spanish omelette for guests");
  expect(text(box)).not.toContain("Sold out");
  expect(text(box)).not.toContain("Add to order");
});

it("the information window, showing one dish on its own, heads its allergens Contains", async () => {
  const { el } = await mountWidget<TillProductInfo>("till-product-info", { product: tortilla });
  const panel = page.elementLocator(el);
  await panel.getByRole("button", { name: /Cereals containing gluten.*Eggs/ }).click();
  await expect.element(panel.getByRole("heading", { name: "Contains" })).toBeVisible();
  setLocale("es");
  el.requestUpdate();
  await el.updateComplete;
  await expect
    .element(panel.getByRole("heading", { name: es["allergens.contains"] }))
    .toBeVisible();
});

it("an opened dish whose allergens are not yet reviewed says so, with no empty description", async () => {
  const el = await open([unreviewed]);
  await tapRow(el, 0);
  const facts = info(el, 0)!;
  await expect
    .element(page.elementLocator(facts).getByText("Allergens not yet reviewed"))
    .toBeVisible();
  expect(
    facts.querySelector("wt-dish-facts")?.shadowRoot?.querySelector("wt-disclosure"),
  ).toBeNull();
  expect(facts.querySelector("[data-description]")).toBeNull();
});

it("an opened dish with no allergens declared says so", async () => {
  const el = await open([noneDeclared]);
  await tapRow(el, 0);
  const facts = info(el, 0)!;
  await expect.element(page.elementLocator(facts).getByText("No declared allergens")).toBeVisible();
  expect(text(facts)).not.toContain("Allergens not yet reviewed");
  expect(getComputedStyle(facts.querySelector('[slot="nutrition-status"]')!).fontSize).toBe(
    getComputedStyle(facts).fontSize,
  );
  expect(
    facts.querySelector("wt-dish-facts")?.shadowRoot?.querySelector("wt-disclosure"),
  ).toBeNull();
});

it("a closed row shows none of the dish's information", async () => {
  const el = await open([tortilla, flan]);
  await tapRow(el, 1);
  expect(info(el, 1)).not.toBeNull();
  expect(info(el, 0)).toBeNull();
  expect(el.shadowRoot!.querySelectorAll("[data-draft-open-info]")).toHaveLength(1);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => info(el, 1)).toBeNull();
});

it("shows the dish's information in Spanish", async () => {
  setLocale("es");
  const el = await open([tortilla, unreviewed]);
  await tapRow(el, 0);
  const facts = info(el, 0)!;
  const spanish = (key: keyof typeof en) => {
    expect(es[key]).not.toBe(en[key]);
    return es[key];
  };
  const allergens = [
    allergenLabel("gluten", { kinds: ["wheat"] }, "es"),
    allergenLabel("eggs", {}, "es"),
  ];
  expect(allergens).not.toEqual([
    allergenLabel("gluten", { kinds: ["wheat"] }, "en"),
    allergenLabel("eggs", {}, "en"),
  ]);
  const names = [
    ...allergens,
    spanish("diet.vegetarian"),
    spanish("diet.filter.no_meat"),
    spanish("diet.filter.no_fish"),
  ];
  const disclosed = page.elementLocator(facts);
  await disclosed.getByRole("button", { name: names.join(" ") }).click();
  await expect
    .element(
      disclosed.getByRole("heading", {
        name: spanish("allergens.contains"),
      }),
    )
    .toBeVisible();
  expect(
    disclosed
      .getByRole("listitem")
      .all()
      .map((row) => text(row.element())),
  ).toEqual(names);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => info(el, 0)).toBeNull();
  await tapRow(el, 1);
  expect(text(info(el, 1))).toContain(spanish("product_info.not_reviewed"));
});
