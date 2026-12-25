import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { slidIn } from "@waitron/ui/src/test-helpers.js";
import type { TillProduct } from "../api/menu-api.js";
import { WorkingOrderStore } from "../state/working-order.js";
import {
  menuSheetBody,
  mount as mountTableOrder,
} from "../screens/till-table-order-screen.test-helpers.js";
import "../screens/till-counter-screen.js";
import type { TillCounterScreen } from "../screens/till-counter-screen.js";
import {
  cleanupWidgets,
  measured,
  mountWidget,
  pageAt,
  resetPage,
  servedMenus,
  showCounterMenu,
} from "./test-helpers.js";
import type { TillMenuBrowser } from "./menu-browser.js";
import "./till-shell.js";
import type { TillShell } from "./till-shell.js";

afterEach(async () => {
  cleanupWidgets();
  await resetPage();
});

// Both the Home list and the open category must extend past the phone viewport.
const SECTIONS = 45;
const LAST_SECTION_DISHES = 60;
const LAST = `Section ${SECTIONS - 1}`;

const offers = Array.from({ length: SECTIONS }, (_, section) =>
  Array.from({ length: section === SECTIONS - 1 ? LAST_SECTION_DISHES : 1 }, (_, dish) => ({
    id: `mi-${section}-${dish}`,
    menuId: "lunch",
    productId: `p-${section}-${dish}`,
    section: `Section ${section}`,
  })),
).flat();
const products: TillProduct[] = offers.map((offer) => ({
  id: offer.productId,
  productId: offer.productId,
  menuItemId: offer.id,
  menuId: "lunch",
  available: true,
  name: `Dish ${offer.productId}`,
  unitPrice: "2.00",
  category: null,
  allergens: null,
}));
const menus = servedMenus(
  [{ id: "lunch", name: "Lunch", isDefault: true, versionId: "lunch-v1" }],
  offers,
);

const last = menus[0]!.structure.members.at(-1)!;
if (last.kind !== "section") throw new Error("Missing last section");
const dishes = last.members.splice(0);
last.members.push(
  {
    ...last,
    sectionId: "hot",
    names: { en: "Hot" },
    members: [
      ...dishes.slice(0, 24),
      { ...last, sectionId: "tea", names: { en: "Tea" }, members: dishes.slice(24, 48) },
    ],
  },
  { ...last, sectionId: "cold", names: { en: "Cold" }, members: dishes.slice(48) },
);

async function checkJumps(browser: TillMenuBrowser, scroller: Element, columns: number) {
  const root = browser.shadowRoot!;
  const shortcuts = [...root.querySelectorAll<HTMLElement>("[data-section-jump]")];
  const headings = [...root.querySelectorAll<HTMLElement>("[data-region=section] h3")];
  expect(shortcuts.map((button) => button.textContent?.trim())).toEqual(["Hot", "Tea", "Cold"]);
  expect(headings.map((title) => title.textContent?.trim())).toEqual(["Hot", "Tea", "Cold"]);
  expect(
    [...root.querySelectorAll("[data-region=section] .tile .name")].map((tile) => tile.textContent),
  ).toEqual(dishes.map((_, i) => `Dish p-${SECTIONS - 1}-${i}`));
  expect(
    getComputedStyle(root.querySelector("[data-region=section] .grid")!).gridTemplateColumns.split(
      " ",
    ),
  ).toHaveLength(columns);
  expect(shortcuts[0]!.getBoundingClientRect().height).toBe(36);
  expect(getComputedStyle(headings[0]!).fontSize).toBe("13px");
  expect(browser.scrollWidth).toBeLessThanOrEqual(browser.clientWidth);
  const before = scroller.scrollTop;
  await userEvent.click(shortcuts[1]!);
  await measured();
  expect(scroller.scrollTop).toBeGreaterThan(before);
  expect(root.activeElement).toBe(headings[1]);
  const top = headings[1]!.getBoundingClientRect().top;
  expect(top).toBeGreaterThanOrEqual(
    Math.max(
      scroller.getBoundingClientRect().top,
      root.querySelector("[data-menu-head]")!.getBoundingClientRect().bottom,
    ) - 1,
  );
  expect(top).toBeLessThan(scroller.getBoundingClientRect().bottom - 40);
}

function sectionTile(browser: TillMenuBrowser, name: string): HTMLElement {
  return [...browser.shadowRoot!.querySelectorAll<HTMLElement>("wt-button.tile")].find(
    (tile) => tile.querySelector(".name")?.textContent === name,
  )!;
}

/** Opens the last section from its tile, scrolled to the bottom of `scroller`'s view, and returns
 * the breadcrumb's box and the visible part of the scroller once everything has drawn. */
async function openLastSection(
  browser: TillMenuBrowser,
  scroller: Element,
): Promise<{ crumb: DOMRect; view: { top: number; bottom: number } }> {
  await slidIn((scroller.getRootNode() as ShadowRoot).host);
  const tile = sectionTile(browser, LAST);
  tile.scrollIntoView({ block: "end" });
  expect(scroller.scrollTop).toBeGreaterThan(0);
  await userEvent.click(tile);
  await browser.updateComplete;
  await measured();
  const crumb = browser.shadowRoot!.querySelector("nav.breadcrumb")!.getBoundingClientRect();
  const box = scroller.getBoundingClientRect();
  return { crumb, view: { top: Math.max(box.top, 0), bottom: Math.min(box.bottom, innerHeight) } };
}

async function atPhoneWidth(width = 390): Promise<void> {
  await pageAt(width, 700);
  expect(innerWidth).toBe(width);
}

it("on a phone, the counter screen shows the breadcrumb after opening a section from the bottom of a long menu", async () => {
  await atPhoneWidth(360);
  const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
    store: new WorkingOrderStore(),
    menus,
    products,
  });
  await showCounterMenu(el);
  const browser = el.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!;
  await browser.updateComplete;

  const { crumb, view } = await openLastSection(browser, menuSheetBody(el)!);

  expect(crumb.top).toBeGreaterThanOrEqual(view.top);
  expect(crumb.bottom).toBeLessThanOrEqual(view.bottom);
  await checkJumps(browser, menuSheetBody(el)!, 2);
});

it("on a phone, a table's order screen in the shell's drill-in shows the breadcrumb after opening a section from the bottom of a long menu", async () => {
  await atPhoneWidth();
  const { el: screen } = await mountTableOrder({ menus, products });
  const { el: shell } = await mountWidget<TillShell>("till-shell", {
    activeScreen: "floor",
    formFactor: "phone-portrait",
  });
  screen.slot = "drill";
  shell.append(screen);
  await shell.updateComplete;
  await shell.updateComplete;
  const browser = screen.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!;
  await browser.updateComplete;

  const { crumb, view } = await openLastSection(browser, menuSheetBody(screen)!);

  expect(crumb.top).toBeGreaterThanOrEqual(view.top);
  expect(crumb.bottom).toBeLessThanOrEqual(view.bottom);
  await checkJumps(browser, menuSheetBody(screen)!, 3);
});
