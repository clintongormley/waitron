import "@waitron/dashboard-kit/src/testing/page-language.js";
import { tableDefaultWords } from "@waitron/ui/src/i18n/table-strings.js";
import { cdp, page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { registerIcons } from "@waitron/ui";
import {
  chooseOption,
  expectRowMenusOnScreen,
  rowBlankSpot,
} from "@waitron/ui/src/test-helpers.js";
import { tableNoMatches } from "@waitron/dashboard-kit";
import { cleanupWidgets, paletteFill, combinedFixture, mountWidget } from "./test-helpers.js";
import { MenuStructureTable } from "./menu-structure-table.js";
import { MenuStructureDraft } from "./menu-structure-draft.js";
import type { MenuHome, Product } from "../api/client.js";
import type { CategorySummary } from "../api/catalog-api.js";
import type { MenuStructureNode } from "../api/menu-api.js";
import { DASHBOARD_ICONS } from "../icons.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";

registerIcons(DASHBOARD_ICONS);
function forgetColumnsAndFilters() {
  sessionStorage.removeItem("waitron.menu-structure.table");
  localStorage.removeItem("waitron.menu-structure.table:columns");
  localStorage.removeItem("waitron.menu-structure.table:column-order");
}
beforeEach(forgetColumnsAndFilters);
afterEach(forgetColumnsAndFilters);
afterEach(cleanupWidgets);
beforeEach(async () => {
  await page.viewport(1280, 844);
});

/** The three names read differently (docs/developers/products.md), so a row showing the
 * customer-facing or kitchen name where the staff name belongs fails. */
function product(id: string, name: string, image: string | null = null): Product {
  return {
    id,
    modifiers: [],
    categoryId: null,
    name,
    customerName: { es: `${name} for diners`, en: `${name} for guests` },
    unitId: "unit-each",
    unit: {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: "unit-each",
      name: { es: "Single unit" },
      precision: 0,
      abbreviation: { es: "ud" },
    },
    description: null,
    kitchenName: `${name.toUpperCase()} KITCHEN`,
    dietaryDeclarations: [],
    pricingUnit: "each",
    unitPrice: "2.00",
    takeawayVatRate: "21.00",
    active: true,
    available: true,
    ordering: "public",
    allergens: null,
    diet: { vegan: "unknown", vegetarian: "unknown", contains: [] },
    dietOverride: null,
    image,
    color: null,
    variants: [],
    courseId: null,
  };
}

const products: Product[] = [
  product("p-lager", "Lager"),
  product("p-lemonade", "Lemonade"),
  product("p-burger", "Burger", "burger.webp"),
  product("p-rioja", "Rioja"),
];

const productNode = (memberId: string, productId: string): MenuStructureNode => ({
  memberId,
  ref: { kind: "product", productId },
});

/** A section's customer names read differently from its internal name. */
function drinksNode(memberId: string): MenuStructureNode {
  return {
    memberId,
    ref: { kind: "section", sectionId: "s-drinks" },
    internalName: "Drinks",
    names: { en: "Something to drink", es: "Cold drinks" },
    image: null,
    color: null,
    ownerMenuId: "menu-lunch",
    children: [
      productNode("m-lager", "p-lager"),
      {
        memberId: "m-beer",
        ref: { kind: "section", sectionId: "s-beer" },
        internalName: "Beer",
        names: {},
        image: null,
        color: null,
        ownerMenuId: "menu-lunch",
        children: [productNode("m-lager-2", "p-lager")],
      },
      productNode("m-lemonade", "p-lemonade"),
    ],
  };
}

const favourites = (): MenuStructureNode => ({
  memberId: "m-fav",
  ref: { kind: "section", sectionId: "s-fav" },
  internalName: "Favourites",
  names: {},
  image: null,
  color: null,
  ownerMenuId: "menu-lunch",
  children: [productNode("m-fav-lemonade", "p-lemonade"), drinksNode("m-fav-drinks")],
});

/** Lunch: Burger, Drinks (with Beer inside) and Favourites (which holds Drinks again). */
function lunchNodes(): MenuStructureNode[] {
  return [productNode("m-burger", "p-burger"), drinksNode("m-drinks"), favourites()];
}

/** Wines is another menu, included at Lunch's top level. */
function wines(): MenuStructureNode {
  return {
    memberId: "included-wine",
    ref: { kind: "section", sectionId: "wine-root" },
    internalName: "Wines",
    names: { en: "Wines to share", es: "Sharing wines" },
    image: null,
    color: null,
    includedMenuId: "wine",
    ownerMenuId: "wine",
    folder: { showAsFolder: true, overrides: { names: { en: "The wine cellar" } } },
    children: [
      {
        memberId: "wine-red",
        ref: { kind: "section", sectionId: "red-wines" },
        internalName: "Red wines",
        ownerMenuId: "wine",
        children: [productNode("wine-rioja", "p-rioja")],
      },
      productNode("wine-lager", "p-lager"),
    ],
  };
}

async function mount(props: Partial<MenuStructureTable> = {}) {
  const { el } = await mountWidget<MenuStructureTable>("dashboard-menu-structure-table", {
    nodes: lunchNodes(),
    products,
    menuName: "Lunch Menu",
    ...props,
  });
  await settle(el);
  return el;
}

function burgerWithVariants(): Product {
  const base: Product["variants"][number] = {
    id: "v-regular",
    name: "Regular portion",
    active: true,
    available: true,
    unitPrice: "2.00",
    customerName: null,
    kitchenName: "STANDARD",
    image: null,
    allergensInherited: true,
    ownTakeawayVatRate: false,
    courseId: null,
    effective: {
      unitPrice: "2.00",
      allergens: null,
      takeawayVatRate: "21.00",
      categoryId: null,
      courseId: null,
    },
  };
  return {
    ...product("p-burger", "Burger"),
    variants: [
      base,
      {
        ...base,
        id: "v-large",
        name: "Double portion",
        available: false,
        unitPrice: "3.00",
        kitchenName: "LARGE",
        effective: { ...base.effective, unitPrice: "3.00" },
      },
    ],
  };
}

it("finds a product's variant by its own name", async () => {
  const el = await mount({ products: [burgerWithVariants()], search: "Double portion" });
  expect(shown(el)).toEqual(["m-burger/v-large"]);
  expect(nameOf(el, "m-burger/v-large")).toBe("Double portion");
});

it("filters unavailable variants by their own availability and keeps their product visible", async () => {
  const el = await mount({
    products: [burgerWithVariants()],
    reordering: true,
    productEditHref: (id) => `/menus/menu/menu-lunch/view/structure/edit-product/${id}`,
  });
  expect(notesOf(el, "m-burger")).toEqual(["2 variants · 1 sold out"]);
  const availability = inTable(el, 'wt-combobox[data-filter="available"]')!;
  await chooseOption(availability, "no");
  await settle(el);
  expect(shown(el)).toEqual(["m-burger", "m-burger/v-large"]);
  expect(row(el, "m-burger")!.querySelector('[part~="structure-unavailable"]')).toBeNull();
  const key = "m-burger/v-large";
  expect(row(el, key)!.querySelector('[part~="structure-unavailable"]')?.textContent).toBe(
    t("product.unavailable_badge"),
  );
  expect(menuItems(el, key)).toEqual([`edit-product-${key}`]);
  const link = item(el, `edit-product-${key}`);
  expect(link.getAttribute("href")).toMatch(/\/edit-product\/p-burger$/);
  expect(link.draggable).toBe(true);
});

it("shows only the variant whose price is set on this menu", async () => {
  const burger = burgerWithVariants();
  const lager = products[0]!;
  const nodes = [
    productNode("m-burger", burger.id),
    drinksNode("m-drinks"),
    productNode("m-gone", "p-gone"),
  ];
  const draft = new MenuStructureDraft();
  draft.accept(
    {
      rootSectionId: "root",
      root: { id: "root", internalName: "Lunch", names: {}, image: null, color: null, members: [] },
      nodes,
      includable: [],
      placeableSetMenus: [],
      includedBy: [],
    },
    [],
  );
  draft.setPrice(burger.id, "v-large", "4.00");
  const catalog = [burger, lager];
  const el = await mount({
    nodes,
    products: catalog,
    pricing: { draft, offers: draft.offers(catalog, new Map()), errors: new Map() },
  });

  await el.setExpanded("m-burger", true);
  table(el).chooseFilter("price", ["own"]);
  await settle(el);
  expect(shown(el)).toEqual(["m-burger", "m-burger/v-large"]);
  expect(row(el, "m-burger/v-large")!.querySelector("wt-price-input")?.value).toBe("4.00");
});

it.each([
  ["category", "drinks", ["m-lager", "m-rioja"]],
  ["modifiers", "yes", ["m-lager"]],
  ["modifiers", "no", ["m-burger", "m-burger/v-regular", "m-rioja"]],
  ["variants", "yes", ["m-burger", "m-burger/v-regular"]],
  ["variants", "no", ["m-lager", "m-rioja"]],
] as const)("filters the Structure rows by %s = %s", async (key, value, visible) => {
  const burger = burgerWithVariants();
  burger.variants[1]!.active = false;
  const catalog: Product[] = [
    burger,
    { ...products[0]!, categoryId: "drinks", modifiers: [{ kind: "extras", id: "extras" }] },
    { ...products[3]!, categoryId: "drinks" },
  ];
  const el = await mount({
    nodes: catalog.map(({ id }) => productNode(id.replace("p-", "m-"), id)),
    products: catalog,
    categories: [{ id: "drinks", parentId: null, name: "Drinks", color: null }],
  });

  await el.setExpanded("m-burger", true);
  table(el).chooseFilter(key, [value]);
  await settle(el);
  expect(shown(el)).toEqual(visible);
});

it("leaves a phone row's checkbox in place of its grip when Select is on", async () => {
  await page.viewport(390, 844);
  const el = await mount();
  const body = el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
  const grip = () => body.querySelector<HTMLElement>('[data-test="drag-m-burger"]')!;
  expect(grip().getBoundingClientRect().width).toBeGreaterThan(0);
  el.selecting = true;
  await settle(el);
  expect(body.querySelector('[data-test="select-m-burger"]')).not.toBeNull();
  await vi.waitFor(() => expect(grip()?.getBoundingClientRect().width ?? 0).toBe(0));
});

it("shows the same staged price at an included dish and the other place it appears", async () => {
  const lager = products[0]!;
  const nodes = [productNode("lager", lager.id), wines()];
  const draft = new MenuStructureDraft();
  const structure = (rootSectionId: string, nodes: MenuStructureNode[]) => ({
    rootSectionId,
    nodes,
    includable: [],
    placeableSetMenus: [],
    includedBy: [],
    root: {
      id: rootSectionId,
      internalName: "Wines",
      names: {},
      color: null,
      image: null,
      members: [],
    },
  });
  draft.accept(structure("lunch-root", nodes), []);
  draft.include("wine", structure("wine-root", nodes[1]!.children!), [
    {
      productId: lager.id,
      menuItemId: "lager-price",
      name: lager.name,
      categoryId: null,
      override: null,
      effectivePrice: "2.00",
      available: true,
      variants: [],
      placements: [[]],
      combined: combinedFixture(lager.id, "2.00", [], null, "2.00", {}),
    },
  ]);
  draft.setPrice(lager.id, undefined, "2.25");
  const el = await mount({
    nodes,
    products: [lager],
    selecting: true,
    pricing: {
      draft,
      offers: draft.offers([lager], new Map([["wine", "Wines"]])),
      errors: new Map(),
    },
  });
  await el.setExpanded("included-wine", true);
  const body = el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
  const fields = () => [...body.querySelectorAll("wt-price-input")];
  await vi.waitFor(() => expect(fields().map(({ value }) => value)).toEqual(["2.25", "2.25"]));
  const included = body.querySelector('tr[data-row-key="included-wine/wine-lager"]')!;
  expect(included.querySelector('[part~="drag-grip"]')).toBeNull();
  expect(included.querySelector("wt-row-actions")?.textContent).toContain(t("product.edit"));
  expect(included.textContent).toContain(
    t("menus.price_also_in").replace("{places}", "Lunch Menu"),
  );
});

it.each([false, true])(
  "explains a price clash until the draft supplies a price (variant: %s)",
  async (withVariant) => {
    if (!withVariant) await page.viewport(390, 844);
    const before = currentLocale();
    setLocale("en-GB");
    onTestFinished(() => setLocale(before));
    const dish = withVariant ? burgerWithVariants() : product("p-burger", "Burger");
    const variantId = withVariant ? "v-large" : undefined;
    const nodes = [productNode("m-burger", dish.id), wines()];
    const structure = (rootSectionId: string, nodes: MenuStructureNode[]) => ({
      rootSectionId,
      nodes,
      root: {
        id: rootSectionId,
        internalName: "Menu",
        names: {},
        color: null,
        image: null,
        members: [],
      },
      includable: [],
      placeableSetMenus: [],
      includedBy: [],
    });
    const draft = new MenuStructureDraft();
    draft.accept(structure("lunch-root", nodes), []);
    draft.include("wine", structure("wine-root", [productNode("wine-burger", dish.id)]), [
      {
        productId: dish.id,
        menuItemId: "wine-price",
        name: dish.name,
        categoryId: null,
        override: withVariant ? null : "4.00",
        effectivePrice: "4.00",
        available: true,
        variants: [],
        placements: [[]],
        combined: combinedFixture(
          dish.id,
          "4.00",
          withVariant ? [{ variantId: "v-large", price: "4.00" }] : [],
          withVariant ? null : "4.00",
          "2.00",
          withVariant ? { "v-large": "3.00" } : {},
        ),
      },
    ]);
    const pricing = () => ({
      draft,
      offers: draft.offers([dish], new Map([["wine", "Wines"]])),
      errors: new Map(),
    });
    const el = await mount({ nodes, products: [dish], pricing: pricing() });
    const key = variantId ? `m-burger/${variantId}` : "m-burger";
    const clash = (rowKey: string) => row(el, rowKey)!.querySelector('[part="structure-clash"]');
    if (variantId) {
      expect(clash("m-burger")?.textContent).toBe(
        "Double portion: €3.00 in this menu's sections, €4.00 in Wines.",
      );
      expect(row(el, "m-burger")!.querySelector("wt-price-input")).toBeNull();
      await el.setExpanded("m-burger", true);
    }
    const field = () => row(el, key)!.querySelector("wt-price-input")!;
    const sentence = variantId
      ? "Price set to €3.00 in this menu's sections, €4.00 in Wines."
      : "Price set to €2.00 in this menu's sections, €4.00 in Wines.";
    expect(clash(key)?.textContent).toBe(sentence);
    expect(field().placeholder).toBe("Set a price");
    if (!withVariant) {
      const input = field().shadowRoot!.querySelector("input")!;
      const style = getComputedStyle(input);
      const canvas = document.createElement("canvas").getContext("2d")!;
      const font = getComputedStyle(input, "::placeholder");
      canvas.font = [font.fontWeight, font.fontSize, font.fontFamily].join(" ");
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      const available =
        input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      expect(available).toBeGreaterThanOrEqual(canvas.measureText(input.placeholder).width);
      for (const locale of ["es-ES", "gl-ES", "ca-ES", "ca-ES-valencia"] as const) {
        const prompt = t("menu_prices.clash_placeholder", locale);
        expect(available, prompt).toBeGreaterThanOrEqual(canvas.measureText(prompt).width);
      }
      const name = row(el, key)!.querySelector('[part~="structure-product-name"]')!;
      const range = document.createRange();
      range.selectNodeContents(name);
      expect(range.getClientRects()).toHaveLength(1);
    }
    expect(field().hint).toBe(sentence);

    draft.setPrice(dish.id, variantId, "3.50");
    el.pricing = pricing();
    await settle(el);
    expect(clash(key)).toBeNull();

    draft.setPrice(dish.id, variantId, "");
    el.pricing = pricing();
    await settle(el);
    expect(clash(key)?.textContent).toBe(sentence);
  },
);

function table(el: MenuStructureTable) {
  return el.shadowRoot!.querySelector("wt-data-table")!;
}

function inTable<T extends Element = HTMLElement>(
  el: MenuStructureTable,
  selector: string,
): T | null {
  return table(el).shadowRoot!.querySelector<T>(selector);
}

function all<T extends Element = HTMLElement>(el: MenuStructureTable, selector: string): T[] {
  return [...table(el).shadowRoot!.querySelectorAll<T>(selector)];
}

async function settle(el: MenuStructureTable): Promise<void> {
  for (let round = 0; round < 3; round++) {
    await el.updateComplete;
    await table(el).updateComplete;
  }
}

function row(el: MenuStructureTable, key: string): HTMLElement | null {
  return inTable(el, `tr[data-row-key="${CSS.escape(key)}"]`);
}

/** Every row drawn, as its key, in order: the menu's own row too. */
function drawn(el: MenuStructureTable): string[] {
  return all(el, "tbody tr[data-row-key]").map((tr) => tr.dataset.rowKey!);
}

/** The member rows drawn, as their keys, in order: everything but the menu's own row. */
function shown(el: MenuStructureTable): string[] {
  return drawn(el).filter((key) => key !== "root");
}

function nameOf(el: MenuStructureTable, key: string): string {
  return row(el, key)!.querySelector('[data-test="name"]')!.textContent!.trim();
}

async function toggle(el: MenuStructureTable, key: string): Promise<void> {
  row(el, key)!.querySelector<HTMLButtonElement>(".row-activate")!.click();
  await settle(el);
}

/** The data-test names of what a row's ⋮ holds, in order. */
function menuItems(el: MenuStructureTable, key: string): string[] {
  const menu = inTable(el, `[data-test="actions-${CSS.escape(key)}"]`)!;
  return [...menu.children]
    .filter((child) => child.hasAttribute("data-test"))
    .map((child) => child.getAttribute("data-test")!);
}

function item(el: MenuStructureTable, test: string): HTMLElement {
  return inTable(el, `[data-test="${CSS.escape(test)}"]`)!;
}

/** The notes under a row's name, as their text. */
function notesOf(el: MenuStructureTable, key: string): string[] {
  return [...row(el, key)!.querySelectorAll('[part~="note"]')].map((note) =>
    note.textContent!.trim(),
  );
}

function listen(el: MenuStructureTable, name: string): unknown[] {
  const seen: unknown[] = [];
  el.addEventListener(name, (event) => seen.push((event as CustomEvent).detail));
  return seen;
}

const menuLabel = (name: string) => t("menus.menu_prefix").replace("{name}", name);

it("draws a row for the menu itself first, by its name, then its members a level below, in menu order", async () => {
  const el = await mount();
  expect(drawn(el)).toEqual(["root", "m-burger", "m-drinks", "m-fav"]);
  const root = row(el, "root")!;
  expect(root.getAttribute("aria-level")).toBe("1");
  expect(inTable(el, '[data-test="root-name"]')!.textContent!.trim()).toBe("Lunch Menu");
  expect(root.querySelector(".row-activate")).toBeNull();
  expect(root.querySelector(".tree-toggle")).not.toBeNull();
  for (const key of ["m-burger", "m-drinks", "m-fav"])
    expect(row(el, key)!.getAttribute("aria-level")).toBe("2");
  expect(["m-burger", "m-drinks", "m-fav"].map((key) => nameOf(el, key))).toEqual([
    "Burger",
    "Drinks",
    "Favourites",
  ]);
  // No row reads "Menu: <name>".
  expect(table(el).shadowRoot!.textContent!).not.toContain(menuLabel("Lunch Menu"));
  // A top-level section has its arrow; a product has none.
  for (const key of ["m-drinks", "m-fav"])
    expect(row(el, key)!.getAttribute("aria-expanded"), key).toBe("false");
  expect(row(el, "m-burger")!.hasAttribute("aria-expanded")).toBe(false);
  // Every top-level row's swatch sits in one column.
  const lefts = ["m-burger", "m-drinks", "m-fav"].map(
    (key) =>
      row(el, key)!
        .querySelector(
          '[part~="folder-frame"], [part~="thumb-frame"], [part~="thumb-placeholder"]',
        )!
        .getBoundingClientRect().left,
  );
  for (const left of lefts) expect(left).toBeCloseTo(lefts[0]!, 0);

  el.nodes = [favourites(), productNode("m-burger", "p-burger"), drinksNode("m-drinks")];
  await settle(el);
  expect(shown(el)).toEqual(["m-fav", "m-burger", "m-drinks"]);
});

it("starts with sections closed and opens and closes one by a click on its row, by staff names", async () => {
  const el = await mount();
  expect(row(el, "m-drinks")!.getAttribute("aria-expanded")).toBe("false");
  await toggle(el, "m-drinks");
  expect(shown(el)).toEqual([
    "m-burger",
    "m-drinks",
    "m-drinks/m-lager",
    "m-drinks/m-beer",
    "m-drinks/m-lemonade",
    "m-fav",
  ]);
  expect(
    ["m-drinks/m-lager", "m-drinks/m-beer", "m-drinks/m-lemonade"].map((key) => nameOf(el, key)),
  ).toEqual(["Lager", "Beer", "Lemonade"]);
  expect(row(el, "m-drinks/m-lager")!.getAttribute("aria-level")).toBe("3");
  const text = table(el).shadowRoot!.textContent!;
  for (const wrong of ["Cold drinks", "Something to drink", "for diners", "for guests", "KITCHEN"])
    expect(text).not.toContain(wrong);
  expect(row(el, "m-drinks")!.querySelector(".row-activate")!.getAttribute("aria-label")).toBe(
    t("menus.collapse").replace("{name}", "Drinks"),
  );
  await toggle(el, "m-drinks");
  expect(shown(el)).toEqual(["m-burger", "m-drinks", "m-fav"]);
  expect(row(el, "m-drinks")!.querySelector(".row-activate")!.getAttribute("aria-label")).toBe(
    t("menus.expand").replace("{name}", "Drinks"),
  );
});

it("opens and closes each place a section is shown on its own", async () => {
  const el = await mount();
  await toggle(el, "m-fav");
  await toggle(el, "m-fav/m-fav-drinks");
  expect(shown(el)).toEqual([
    "m-burger",
    "m-drinks",
    "m-fav",
    "m-fav/m-fav-lemonade",
    "m-fav/m-fav-drinks",
    "m-fav/m-fav-drinks/m-lager",
    "m-fav/m-fav-drinks/m-beer",
    "m-fav/m-fav-drinks/m-lemonade",
  ]);
  await toggle(el, "m-drinks");
  await toggle(el, "m-fav/m-fav-drinks");
  expect(shown(el)).toEqual([
    "m-burger",
    "m-drinks",
    "m-drinks/m-lager",
    "m-drinks/m-beer",
    "m-drinks/m-lemonade",
    "m-fav",
    "m-fav/m-fav-lemonade",
    "m-fav/m-fav-drinks",
  ]);
});

/** What the widget draws itself, outside its table: the empty box's adds. */
function own<T extends Element = HTMLElement>(el: MenuStructureTable, test: string): T | null {
  return el.shadowRoot!.querySelector<T>(`[data-test="${CSS.escape(test)}"]`);
}

it("names a new section's add Add section…, in English and Spanish", async () => {
  const before = currentLocale();
  onTestFinished(() => setLocale(before));
  setLocale("en");
  const el = await mount();
  expect(item(el, "new-section-top").textContent!.trim()).toBe("Add section…");
  setLocale("es");
  el.requestUpdate();
  await settle(el);
  expect(item(el, "new-section-top").textContent!.trim()).toBe("Añadir sección…");
});

it("offers the top-level adds in the root row's ⋮ and on each place an owned section is shown, naming that list", async () => {
  const el = await mount();
  const adds = listen(el, "wt-structure-add");
  expect(menuItems(el, "root")).toEqual([
    "new-section-top",
    "include-menu-top",
    "open-add-products-top",
  ]);
  expect(
    ["new-section-top", "include-menu-top", "open-add-products-top"].map((test) =>
      item(el, test).textContent!.trim(),
    ),
  ).toEqual([
    `${t("menus.new_section")}…`,
    `${t("menus.include_menu")}…`,
    `${t("sections.add_products")}…`,
  ]);
  item(el, "new-section-top").click();
  item(el, "include-menu-top").click();
  item(el, "open-add-products-top").click();
  item(el, "open-add-products-m-drinks").click();
  await toggle(el, "m-fav");
  item(el, "new-section-m-fav/m-fav-drinks").click();
  expect(adds).toEqual([
    { action: "new-section", path: [] },
    { action: "include-menu", path: [] },
    { action: "add-products", path: [] },
    { action: "add-products", path: ["m-drinks"] },
    { action: "new-section", path: ["m-fav", "m-fav-drinks"] },
  ]);
  expect(inTable(el, '[data-test="actions-root"]')).not.toBeNull();
});

it("draws no plus in the toolbar; the host's toolbar-end content is all that is there", async () => {
  const el = await mount();
  const done = document.createElement("button");
  done.slot = "toolbar-end";
  done.textContent = "Done";
  el.append(done);
  await settle(el);
  const end = inTable<HTMLSlotElement>(el, 'slot[name="toolbar-end"]')!;
  expect(end.assignedElements({ flatten: true })).toEqual([done]);
  expect(done.getBoundingClientRect().width).toBeGreaterThan(0);
  // The widget's own ⋮s live in its table's rows; it draws none beside the table.
  expect(el.shadowRoot!.querySelector("wt-row-actions")).toBeNull();
});

it("offers Edit and Remove on an owned section and sends product removal for the holding list", async () => {
  const el = await mount();
  const edits = listen(el, "wt-member-edit");
  const deletes = listen(el, "wt-member-delete");
  const removes = listen(el, "wt-member-remove");
  expect(menuItems(el, "m-drinks")).toEqual([
    "new-section-m-drinks",
    "include-menu-m-drinks",
    "open-add-products-m-drinks",
    "edit-m-drinks",
    "delete-m-drinks",
  ]);
  expect(inTable(el, '[data-test="actions-m-drinks"] hr[part~="menu-divider"]')).not.toBeNull();
  expect(item(el, "edit-m-drinks").textContent!.trim()).toBe(t("action.edit_dialog"));
  item(el, "edit-m-drinks").click();
  expect(item(el, "delete-m-drinks").textContent!.trim()).toBe(t("menus.remove_selected_confirm"));
  item(el, "delete-m-drinks").click();
  expect(edits).toEqual([{ sectionId: "s-drinks", path: ["m-drinks"] }]);
  expect(deletes).toEqual([{ sectionId: "s-drinks", path: ["m-drinks"] }]);

  expect(menuItems(el, "m-burger")).toEqual(["edit-product-m-burger", "remove-m-burger"]);
  expect(item(el, "remove-m-burger").textContent!.trim()).toBe(t("menus.remove_selected_confirm"));
  await toggle(el, "m-drinks");
  expect(menuItems(el, "m-drinks/m-lemonade")).toEqual([
    "edit-product-m-drinks/m-lemonade",
    "remove-m-drinks/m-lemonade",
  ]);
  expect(item(el, "remove-m-drinks/m-lemonade").textContent!.trim()).toBe(
    t("menus.remove_selected_confirm"),
  );
  item(el, "remove-m-drinks/m-lemonade").click();
  expect(removes).toEqual([{ path: ["m-drinks"], memberId: "m-lemonade" }]);
});

it("keeps an included menu's contents in place and offers Open, Edit and Remove for the include", async () => {
  const el = await mount({ nodes: [...lunchNodes(), wines()] });
  const removes = listen(el, "wt-member-remove");
  const edits = listen(el, "wt-structure-edit");
  expect(nameOf(el, "included-wine")).toBe(menuLabel("Wines"));
  expect(item(el, "read-only-included-wine")).toBeNull();
  expect(notesOf(el, "included-wine")).toEqual([t("menus.include_as_folder"), "2 products"]);
  expect(menuItems(el, "included-wine")).toEqual([
    "source-included-wine",
    "edit-included-wine",
    "remove-included-wine",
  ]);
  const link = item(el, "source-included-wine");
  expect(link.tagName).toBe("A");
  expect(link.getAttribute("href")).toBe("/menus/menu/wine/view/structure");
  expect(link.textContent!.trim()).toBe(t("menus.open_included").replace("{name}", "Wines"));
  expect(item(el, "edit-included-wine").textContent!.trim()).toBe(t("action.edit_dialog"));
  expect(item(el, "remove-included-wine").textContent!.trim()).toBe(
    t("menus.remove_selected_confirm"),
  );
  item(el, "remove-included-wine").click();
  expect(removes).toEqual([{ path: [], memberId: "included-wine" }]);
  // The included menu's own row is one of Lunch's members, so it can be moved like any other.
  expect(row(el, "included-wine")!.querySelector('[part~="drag-grip"]')).not.toBeNull();

  await toggle(el, "included-wine");
  await toggle(el, "included-wine/wine-red");
  const inside = [
    "included-wine/wine-red",
    "included-wine/wine-red/wine-rioja",
    "included-wine/wine-lager",
  ];
  expect(shown(el).slice(-4)).toEqual(["included-wine", ...inside]);
  for (const key of inside) {
    const tr = row(el, key)!;
    expect(tr.querySelector('[part~="drag-grip"]'), key).toBeNull();
    expect(tr.querySelector('[part~="grip-space"]'), key).not.toBeNull();
    if (key === "included-wine/wine-red") expect(tr.querySelector("wt-row-actions")).toBeNull();
    else expect(menuItems(el, key)).toEqual([`edit-product-${key}`]);
    expect(tr.querySelector('[data-test="name"]')!.getAttribute("part")!.split(" "), key).toContain(
      "read-only",
    );
  }
  await toggle(el, "included-wine/wine-red");
  expect(shown(el)).not.toContain("included-wine/wine-red/wine-rioja");
  // Nothing inside another menu can be the list being edited here.
  expect(edits).toEqual([]);
});

it.each([1280, 390])(
  "shows included product names in regular ink and lays out their notes at %i px",
  async (width) => {
    await page.viewport(width, 844);
    const lager = { ...burgerWithVariants(), id: "p-lager", name: "Lager" };
    const el = await mount({ nodes: [wines()], products: [lager] });
    await toggle(el, "included-wine");
    await toggle(el, "included-wine/wine-lager");
    const dish = row(el, "included-wine/wine-lager")!.querySelector('[data-test="name"]')!;
    const variant = row(el, "included-wine/wine-lager/v-regular")!.querySelector(
      '[data-test="name"]',
    )!;
    expect(getComputedStyle(variant).color).toBe(getComputedStyle(table(el)).color);
    expect(getComputedStyle(dish).color).toBe(getComputedStyle(variant).color);
    await vi.waitFor(() => expect(table(el).hasAttribute("narrow")).toBe(width === 390));
    for (const key of ["included-wine", "included-wine/wine-lager"]) {
      const tr = row(el, key)!;
      const name = tr.querySelector('[data-test="name"]')!.getBoundingClientRect();
      for (const note of tr.querySelectorAll('[part~="note"]')) {
        const words = note.getBoundingClientRect();
        if (width === 390) expect(words.top, key).toBeGreaterThanOrEqual(name.bottom - 1);
        else expect(words.left, key).toBeGreaterThan(name.right);
      }
    }
  },
);

it("offers Remove for a set menu and removes that placement", async () => {
  const el = await mount({
    menus: [{ id: "daily", name: "Daily menu", active: true, kind: "set_menu", setPrice: "14.00" }],
    nodes: [{ memberId: "m-daily", ref: { kind: "set_menu", menuId: "daily" } }],
  });
  const removes = listen(el, "wt-member-remove");
  const remove = item(el, "remove-m-daily");
  expect(remove.textContent!.trim()).toBe(t("menus.remove_selected_confirm"));
  remove.click();
  expect(removes).toEqual([{ path: [], memberId: "m-daily" }]);
});

it("drags Daily’s link inside Wines without opening it", async () => {
  await page.viewport(1024, 600);
  const el = await mount({
    menus: [{ id: "daily", name: "Daily menu", active: true, kind: "set_menu", setPrice: "14.00" }],
    nodes: [
      {
        ...wines(),
        children: [{ memberId: "m-daily", ref: { kind: "set_menu", menuId: "daily" } }],
      },
    ],
    reordering: true,
  });
  await toggle(el, "included-wine");
  const grip = '[part~="drag-grip"]';
  expect(row(el, "included-wine")!.querySelector(grip)).toBeTruthy();
  const daily = row(el, "included-wine/m-daily")!;
  expect(daily.querySelector(grip)).toBeNull();
  const link = daily.querySelector<HTMLAnchorElement>("a.row-activate")!;
  expect(
    [...daily.querySelectorAll<HTMLAnchorElement>("a[href]")].filter((a) => a.tabIndex >= 0),
  ).toEqual([link]);
  const opens = listen(el, "wt-set-menu-open");
  const moves = ["wt-member-move", "wt-member-move-into", "wt-members-drop"].map((name) =>
    listen(el, name),
  );
  let url: string | undefined;
  link.addEventListener("dragstart", (event) => {
    url = event.dataTransfer?.getData("text/uri-list");
  });
  const move = (distance: number) =>
    userEvent.dragAndDrop(link, link, {
      sourcePosition: { x: 8, y: 12 },
      targetPosition: { x: 8 + distance, y: 12 },
    });
  await move(24);
  expect(url).toBe(new URL("/set-menus/menu/daily", location.origin).href);
  expect(opens).toEqual([]);
  expect(moves.flat()).toEqual([]);
  await move(2);
  expect(opens).toEqual([{ menuId: "daily" }]);
});

it("gives a set menu one focusable link and opens it once from the Price cell", async () => {
  const el = await mount({
    menus: [{ id: "daily", name: "Daily menu", active: true, kind: "set_menu", setPrice: "14.00" }],
    nodes: [{ memberId: "m-daily", ref: { kind: "set_menu", menuId: "daily" } }],
    reordering: true,
  });
  const opens = listen(el, "wt-set-menu-open");
  const placement = row(el, "m-daily")!;
  const link = page.getByRole("link", { name: "Open: Daily menu", exact: true });
  expect(
    [...placement.querySelectorAll<HTMLAnchorElement>("a[href]")]
      .filter((anchor) => anchor.tabIndex >= 0)
      .map((anchor) => anchor.getAttribute("href")),
  ).toEqual(["/set-menus/menu/daily"]);
  await expect.element(link).toHaveAttribute("draggable", "false");
  expect(
    page.getByRole("button", { name: "Open: Daily menu", exact: true }).elements(),
  ).toHaveLength(0);
  const grip = placement.querySelector<HTMLButtonElement>('[part~="drag-grip"]')!;
  expect(grip.tabIndex).toBe(0);
  await expect.element(page.getByRole("button", { name: "Actions: Daily menu" })).toBeVisible();

  const price = all(el, 'tr[data-row-key="m-daily"] td').find((cell) =>
    cell.textContent!.includes("14.00"),
  )!;
  const spot = await rowBlankSpot(price);
  expect(spot.button).toBe(link.element());
  const box = price.getBoundingClientRect();
  const frame = window.frameElement!.getBoundingClientRect();
  const scale = frame.width / innerWidth;
  const mouse = cdp();
  const x = frame.left + (box.left + spot.position.x) * scale;
  const y = frame.top + (box.top + spot.position.y) * scale;
  await mouse.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x,
    y,
    button: "left",
    clickCount: 1,
  });
  await mouse.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + 8, y, buttons: 1 });
  await mouse.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: x + 8,
    y,
    button: "left",
    clickCount: 1,
  });
  expect(opens).toEqual([{ menuId: "daily" }]);
});

it("keeps a click in a dish's price field to the field beside a set menu's row", async () => {
  const lager = products[0]!;
  const nodes: MenuStructureNode[] = [
    { memberId: "m-daily", ref: { kind: "set_menu", menuId: "daily" } },
    productNode("m-lager", lager.id),
  ];
  const draft = new MenuStructureDraft();
  draft.accept(
    {
      rootSectionId: "root",
      root: { id: "root", internalName: "Lunch", names: {}, image: null, color: null, members: [] },
      nodes,
      includable: [],
      placeableSetMenus: [],
      includedBy: [],
    },
    [],
  );
  const el = await mount({
    menus: [{ id: "daily", name: "Daily menu", active: true, kind: "set_menu", setPrice: "14.00" }],
    nodes,
    products: [lager],
    pricing: { draft, offers: draft.offers([lager], new Map()), errors: new Map() },
  });
  const opens = listen(el, "wt-set-menu-open");
  const prices = listen(el, "wt-structure-price");
  const field = await vi.waitFor(() => row(el, "m-lager")!.querySelector("wt-price-input")!);
  const input = field.shadowRoot!.querySelector("input")!;
  expect(getComputedStyle(input).fontVariantNumeric).toBe("tabular-nums");
  const box = input.getBoundingClientRect();
  const hit = table(el).shadowRoot!.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  expect(field.contains(hit)).toBe(true);
  await userEvent.click(input);
  await userEvent.keyboard("3");
  await vi.waitFor(() => expect(prices).not.toEqual([]));
  expect(prices.at(-1)).toMatchObject({ productId: lager.id, value: "3" });
  expect(opens).toEqual([]);
});

it("draws an included menu's Open link as the same entry as its Edit and Remove", async () => {
  const el = await mount({ nodes: [...lunchNodes(), wines()] });
  const menu = inTable<HTMLElementTagNameMap["wt-row-actions"]>(
    el,
    '[data-test="actions-included-wine"]',
  )!;
  menu.show();
  const link = item(el, "source-included-wine");
  const look = (entry: Element) => {
    const style = getComputedStyle(entry);
    return {
      border: [style.borderTopWidth, style.borderTopStyle, style.borderTopColor],
      background: style.backgroundColor,
      color: style.color,
      decoration: style.textDecorationLine,
      start: style.justifyContent,
      width: entry.getBoundingClientRect().width,
    };
  };
  for (const test of ["edit-included-wine", "remove-included-wine"]) {
    const button = item(el, test).shadowRoot!.querySelector("button")!;
    expect(look(link), test).toEqual(look(button));
  }
});

it("opens a saved included-menu placement after a small pointer movement on its Edit link", async () => {
  const href = "/menus/menu/menu-lunch/view/structure/edit-placement/included-wine";
  const el = await mount({
    nodes: [...lunchNodes(), wines()],
    placementEditHref: (id) => (id === "included-wine" ? href : null),
  });
  const edits = listen(el, "wt-include-edit");
  inTable<HTMLElementTagNameMap["wt-row-actions"]>(
    el,
    '[data-test="actions-included-wine"]',
  )!.show();
  const link = item(el, "edit-included-wine");
  expect(link.getAttribute("href")).toBe(href);
  expect(link.getAttribute("draggable")).toBe("false");

  const { left, top, width, height } = link.getBoundingClientRect();
  const frame = window.frameElement!.getBoundingClientRect();
  const scale = frame.width / innerWidth;
  const x = frame.left + (left + width / 2) * scale;
  const y = frame.top + (top + height / 2) * scale;
  const mouse = cdp();
  await mouse.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x,
    y,
    button: "left",
    clickCount: 1,
  });
  await mouse.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + 7, y, buttons: 1 });
  await mouse.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: x + 7,
    y,
    button: "left",
    clickCount: 1,
  });
  expect(edits).toEqual([{ memberId: "included-wine", path: [] }]);
  expect(row(el, "included-wine")!.getAttribute("aria-expanded")).toBe("false");
  await toggle(el, "included-wine");
  expect(row(el, "included-wine")!.getAttribute("aria-expanded")).toBe("true");
});

it("Edit sends wt-include-edit with the list's path and the member", async () => {
  const nested = lunchNodes().map((node) =>
    node.memberId === "m-drinks" ? { ...node, children: [...node.children!, wines()] } : node,
  );
  const el = await mount({ nodes: [...nested, wines()] });
  const includeEdits = listen(el, "wt-include-edit");
  const otherEdits = [
    listen(el, "wt-member-edit"),
    listen(el, "wt-structure-edit"),
    listen(el, "wt-member-remove"),
  ];
  item(el, "edit-included-wine").click();
  await toggle(el, "m-drinks");
  otherEdits.forEach((seen) => (seen.length = 0));
  item(el, "edit-m-drinks/included-wine").click();
  expect(includeEdits).toEqual([
    { path: [], memberId: "included-wine" },
    { path: ["m-drinks"], memberId: "included-wine" },
  ]);
  expect(otherEdits).toEqual([[], [], []]);

  el.busy = true;
  await settle(el);
  item(el, "edit-included-wine").click();
  expect(includeEdits).toHaveLength(2);
});

it("the row says whether the include is a folder or shown directly", async () => {
  const el = await mount({ nodes: [...lunchNodes(), wines()] });
  const setting = item(el, "folder-setting-included-wine");
  expect(setting.textContent!.trim()).toBe(t("menus.include_as_folder"));
  expect(getComputedStyle(setting, "::after")).toMatchObject({
    content: '" ·"',
    paddingInlineStart: "4px",
  });
  expect(nameOf(el, "included-wine")).toBe(menuLabel("Wines"));

  const cava: MenuStructureNode = {
    memberId: "wine-cava",
    ref: { kind: "section", sectionId: "cava-root" },
    internalName: "Cava",
    includedMenuId: "cava",
    ownerMenuId: "cava",
    folder: { showAsFolder: false, overrides: {} },
    children: [],
  };
  el.nodes = [
    ...lunchNodes(),
    {
      ...wines(),
      folder: { showAsFolder: false, overrides: { names: { en: "The wine cellar" } } },
      children: [...wines().children!, cava],
    },
  ];
  await settle(el);
  expect(item(el, "folder-setting-included-wine").textContent!.trim()).toBe(
    t("menus.include_direct"),
  );
  expect(nameOf(el, "included-wine")).toBe(menuLabel("Wines"));
  expect(item(el, "read-only-included-wine")).toBeNull();
  expect(notesOf(el, "included-wine")).toEqual([t("menus.include_direct"), "2 products"]);
  // An include inside an included menu belongs to that menu's page, so it says nothing here.
  await toggle(el, "included-wine");
  expect(nameOf(el, "included-wine/wine-cava")).toBe(menuLabel("Cava"));
  expect(notesOf(el, "included-wine/wine-cava")).toEqual(["0 products"]);
});

it("opens the way to the current section and marks only its name for assistive technology", async () => {
  const el = await mount({ current: ["m-drinks", "m-beer"] });
  expect(row(el, "m-drinks")!.getAttribute("aria-expanded")).toBe("true");
  expect(row(el, "m-drinks/m-beer")!.getAttribute("aria-expanded")).toBe("true");
  expect(shown(el)).toContain("m-drinks/m-beer/m-lager-2");
  const marked = all(el, '[aria-current="true"]');
  expect(marked).toHaveLength(1);
  expect(marked[0]!.textContent!.trim()).toBe("Beer");
  expect(getComputedStyle(marked[0]!).textDecorationLine).toBe("none");
  expect(Number(getComputedStyle(marked[0]!).fontWeight)).toBe(
    Number(getComputedStyle(row(el, "m-drinks")!.querySelector('[data-test="name"]')!).fontWeight),
  );

  el.current = ["m-fav", "m-fav-drinks"];
  await settle(el);
  expect(row(el, "m-fav")!.getAttribute("aria-expanded")).toBe("true");
  expect(row(el, "m-fav/m-fav-drinks")!.getAttribute("aria-expanded")).toBe("true");
  expect(
    all(el, '[aria-current="true"]').map((name) => name.closest("tr")!.dataset.rowKey),
  ).toEqual(["m-fav/m-fav-drinks"]);

  el.current = [];
  await settle(el);
  // The menu's own top level has no row, so nothing is marked.
  expect(all(el, '[aria-current="true"]')).toEqual([]);
  expect(all(el, '[part~="current"]')).toEqual([]);
});

it("reports opening a section, and closing the current one or one holding it, as the place to edit", async () => {
  const el = await mount({ current: ["m-drinks", "m-beer"] });
  const edits = listen(el, "wt-structure-edit");
  await toggle(el, "m-fav");
  expect(edits).toEqual([{ path: ["m-fav"] }]);
  await toggle(el, "m-fav");
  expect(edits).toHaveLength(1);
  await toggle(el, "m-drinks/m-beer");
  expect(edits).toEqual([{ path: ["m-fav"] }, { path: ["m-drinks"] }]);

  el.current = ["m-drinks", "m-beer"];
  await settle(el);
  edits.length = 0;
  await toggle(el, "m-drinks");
  expect(edits).toEqual([{ path: [] }]);
});

it("reports the top level as the place to edit when the root hides the current section", async () => {
  const el = await mount({ current: ["m-drinks", "m-beer"] });
  const edits = listen(el, "wt-structure-edit");
  expect(inTable(el, ".expand-all")).toBeNull();
  row(el, "root")!.querySelector<HTMLButtonElement>(".tree-toggle")!.click();
  await settle(el);
  expect(shown(el)).toEqual([]);
  expect(edits).toEqual([{ path: [] }]);
});

it("keeps the current section open when a refresh gives it its first member", async () => {
  const starters = (children: MenuStructureNode[]): MenuStructureNode => ({
    memberId: "m-starters",
    ref: { kind: "section", sectionId: "s-starters" },
    internalName: "Starters",
    ownerMenuId: "menu-lunch",
    children,
  });
  const el = await mount({ nodes: [...lunchNodes(), starters([])], current: ["m-starters"] });
  const edits = listen(el, "wt-structure-edit");
  el.nodes = [...lunchNodes(), starters([productNode("m-soup", "p-burger")])];
  await settle(el);
  expect(row(el, "m-starters")!.getAttribute("aria-expanded")).toBe("true");
  expect(shown(el)).toContain("m-starters/m-soup");
  expect(edits).toEqual([]);
});

it("disables every row action and grip while busy, and a click on one sends nothing", async () => {
  const el = await mount({ nodes: [...lunchNodes(), wines()], busy: true });
  await toggle(el, "m-drinks");
  const sent: string[] = [];
  for (const name of [
    "wt-structure-add",
    "wt-member-remove",
    "wt-member-edit",
    "wt-member-delete",
    "wt-include-edit",
  ])
    el.addEventListener(name, () => sent.push(name));
  const buttons = all(el, "wt-row-actions wt-button");
  expect(buttons.length).toBeGreaterThan(10);
  for (const button of buttons) {
    expect((button as HTMLElement & { disabled: boolean }).disabled, button.dataset.test).toBe(
      true,
    );
    button.click();
  }
  const grips = all<HTMLButtonElement>(el, '[part~="drag-grip"]');
  expect(grips.length).toBeGreaterThan(3);
  for (const grip of grips) expect(grip.disabled, grip.dataset.test).toBe(true);
  expect(sent).toEqual([]);

  el.busy = false;
  await settle(el);
  expect(
    all(el, "wt-row-actions wt-button").every(
      (button) => !(button as HTMLElement & { disabled: boolean }).disabled,
    ),
  ).toBe(true);
});

it("marks an included menu's Open link disabled while busy, and cancels a click on it", async () => {
  const el = await mount({ nodes: [...lunchNodes(), wines()], busy: true });
  const link = item(el, "source-included-wine");
  const prevented: boolean[] = [];
  link.addEventListener("click", (event) => {
    prevented.push(event.defaultPrevented);
    event.preventDefault();
  });
  expect(link.getAttribute("aria-disabled")).toBe("true");
  link.click();
  expect(prevented).toEqual([true]);

  el.busy = false;
  await settle(el);
  expect(link.hasAttribute("aria-disabled")).toBe(false);
  link.click();
  expect(prevented).toEqual([true, false]);
});

it("shows an empty menu as the table's empty box, saying so, with the three adds under it", async () => {
  const el = await mount({ nodes: [] });
  const adds = listen(el, "wt-structure-add");
  expect(shown(el)).toEqual([]);
  expect(inTable(el, ".empty .message")!.textContent!.trim()).toBe(t("menus.structure_empty"));
  expect(table(el).shadowRoot!.textContent!).not.toContain(menuLabel("Lunch Menu"));
  // The table draws no rows while empty, so no root ⋮: the adds are in the box instead.
  expect(el.shadowRoot!.querySelector("wt-row-actions")).toBeNull();
  expect(inTable(el, '[data-test="actions-root"]')).toBeNull();
  const tests = ["new-section-empty", "include-menu-empty", "open-add-products-empty"];
  const buttons = tests.map((test) => own(el, test)!);
  for (const button of buttons) {
    expect(button.localName).toBe("wt-button");
    expect(button.closest('[slot="empty-action"]')!.assignedSlot).not.toBeNull();
    expect(button.getBoundingClientRect().width).toBeGreaterThan(0);
  }
  expect(buttons.map((button) => button.textContent!.trim())).toEqual([
    `${t("menus.new_section")}…`,
    `${t("menus.include_menu")}…`,
    `${t("sections.add_products")}…`,
  ]);
  for (const button of buttons) button.click();
  expect(adds).toEqual([
    { action: "new-section", path: [] },
    { action: "include-menu", path: [] },
    { action: "add-products", path: [] },
  ]);

  el.busy = true;
  await settle(el);
  for (const button of buttons) {
    expect((button as HTMLElement & { disabled: boolean }).disabled).toBe(true);
    button.click();
  }
  expect(adds).toHaveLength(3);

  el.busy = false;
  el.nodes = lunchNodes();
  await settle(el);
  for (const test of tests) expect(own(el, test), test).toBeNull();
  expect(inTable(el, '[data-test="actions-root"]')).not.toBeNull();
});

it("disables the root ⋮'s adds while busy, and a click on one sends nothing", async () => {
  const el = await mount({ busy: true });
  const adds = listen(el, "wt-structure-add");
  for (const test of ["new-section-top", "include-menu-top", "open-add-products-top"]) {
    const button = item(el, test) as HTMLElement & { disabled: boolean };
    expect(button.disabled, test).toBe(true);
    button.click();
  }
  expect(adds).toEqual([]);
});

it("focuses a row's menu, or its nearest drawn ancestor's, or the root row's ⋮ for the top level or when none is drawn", async () => {
  const el = await mount({ current: ["m-drinks", "m-beer"] });
  const focused = () => (table(el).shadowRoot!.activeElement as HTMLElement | null)?.dataset.test;
  const focusedOwn = () => (el.shadowRoot!.activeElement as HTMLElement | null)?.dataset.test;
  el.focusRowMenu("m-drinks/m-beer");
  expect(focused()).toBe("actions-m-drinks/m-beer");

  el.nodes = [productNode("m-burger", "p-burger"), { ...drinksNode("m-drinks"), children: [] }];
  await settle(el);
  el.focusRowMenu("m-drinks/m-beer");
  expect(focused()).toBe("actions-m-drinks");
  expect(focusedOwn()).toBe(undefined);

  el.focusRowMenu("m-gone/m-also-gone");
  expect(focused()).toBe("actions-root");
  el.focusRowMenu("m-drinks");
  expect(focused()).toBe("actions-m-drinks");
  el.focusRowMenu("");
  expect(focused()).toBe("actions-root");
  // Before it is drawn there is no menu to focus, and asking is harmless.
  document.createElement("dashboard-menu-structure-table").focusRowMenu("");
});

it("focuses the empty box's first add when the menu is empty", async () => {
  const el = await mount();
  el.nodes = [];
  await settle(el);
  for (const key of ["", "m-drinks/m-beer"]) {
    (document.activeElement as HTMLElement | null)?.blur();
    el.focusRowMenu(key);
    expect((el.shadowRoot!.activeElement as HTMLElement | null)?.dataset.test, key).toBe(
      "new-section-empty",
    );
  }
});

const LONG_MENU_NAME = "Lunch-menu-served-from-Monday-to-Friday-with-cake-and-coffee";

it("keeps every row's menu on a phone's screen", async () => {
  const width = window.innerWidth,
    height = window.innerHeight;
  try {
    await page.viewport(390, 844);
    expect(window.innerWidth).toBe(390);
    const el = await mount({
      nodes: [...lunchNodes(), productNode("m-long", "p-long"), wines()],
      products: [...products, product("p-long", "Weekday-lunch-menu-with-starters-main-and-cakes")],
      current: ["m-drinks"],
      menuName: LONG_MENU_NAME,
    });
    // Nine rows, the menu's own among them, fit in the phone's height, so each menu can be found
    // where it is drawn.
    expect(drawn(el)).toHaveLength(9);
    expectRowMenusOnScreen(table(el), 9, 'wt-row-actions[data-test^="actions-"]', false);
    expect(inTable(el, '[data-test="actions-root"]')).not.toBeNull();
  } finally {
    await page.viewport(width, height);
  }
});

it("names a section it has no name for as no longer available", async () => {
  const el = await mount({
    nodes: [{ memberId: "m-lost", ref: { kind: "section", sectionId: "s-lost" } }],
  });
  expect(nameOf(el, "m-lost")).toBe(t("members.missing"));
  expect(shown(el)).toEqual(["m-lost"]);
});

it("names the menu once, on its own row, and each member by its own name", async () => {
  const el = await mount();
  expect(all(el, '[data-test="root-name"]').map((name) => name.textContent!.trim())).toEqual([
    "Lunch Menu",
  ]);
  expect(all(el, '[data-test="name"]').map((name) => name.textContent!.trim())).toEqual([
    "Burger",
    "Drinks",
    "Favourites",
  ]);
});

/** Every kind of row the tree draws, three levels deep: a product with a photo and ones without,
 * owned sections, an included menu, and a section and products inside it. */
const DEEP_ROWS = [
  "m-burger",
  "m-drinks",
  "m-drinks/m-lager",
  "m-drinks/m-beer",
  "m-drinks/m-beer/m-lager-2",
  "m-drinks/m-lemonade",
  "m-fav",
  "included-wine",
  "included-wine/wine-red",
  "included-wine/wine-red/wine-rioja",
  "included-wine/wine-lager",
];

async function mountDeep(props: Partial<MenuStructureTable> = {}) {
  const el = await mount({ nodes: [...lunchNodes(), wines()], ...props });
  for (const key of ["m-drinks", "m-drinks/m-beer", "included-wine", "included-wine/wine-red"]) {
    table(el).setExpanded(key, true);
    await settle(el);
  }
  expect(shown(el)).toEqual(DEEP_ROWS);
  return el;
}

/** Where the menu's own name text starts. */
function rootNameLeft(el: MenuStructureTable): number {
  const text = document.createRange();
  text.selectNodeContents(inTable(el, '[data-test="root-name"]')!);
  return text.getBoundingClientRect().left;
}

/** Where a row's name text, grip slot and leading slot start, and where their middles are. */
function pieces(el: MenuStructureTable, key: string) {
  const tr = row(el, key)!;
  const box = (rect: DOMRect | undefined) =>
    rect && { left: rect.left, middle: rect.top + rect.height / 2 };
  const text = document.createRange();
  text.selectNodeContents(tr.querySelector('[data-test="name"]')!);
  return {
    level: Number(tr.getAttribute("aria-level")),
    grip: box(
      tr.querySelector('[part~="drag-grip"], [part~="grip-space"]')?.getBoundingClientRect(),
    ),
    media: box(
      tr
        .querySelector('[part~="folder-frame"], [part~="thumb-frame"], [part~="thumb-placeholder"]')
        ?.getBoundingClientRect(),
    ),
    name: box(text.getBoundingClientRect())!,
    stack: box(tr.querySelector('[part~="name-stack"]')!.getBoundingClientRect())!,
  };
}

it.each(
  [1280, 390].flatMap((width) =>
    [true, false].flatMap((reordering) =>
      [null, "sky"].map((menuColor) => ({ width, reordering, menuColor })),
    ),
  ),
)(
  "starts every name one even step further in per level, sections, included menus and products alike ($width px, reordering: $reordering, menu colour: $menuColor)",
  async ({ width, reordering, menuColor }) => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(width, 844);
      const el = await mountDeep({ reordering, menuColor });
      await vi.waitFor(() => expect(table(el).hasAttribute("narrow")).toBe(width === 390));
      const rows = DEEP_ROWS.map((key) => ({ key, ...pieces(el, key) }));
      expect(row(el, "root")!.getAttribute("aria-level")).toBe("1");
      const root = rootNameLeft(el);
      const first = rows[0]!.name.left;
      const step = rows.find(({ level }) => level === 3)!.name.left - first;
      expect(step).toBeCloseTo(width === 390 ? 12 : 18, 0);
      const rootOffset = reordering ? 8 : 0;
      expect(first - root).toBeCloseTo(step + rootOffset, 0);
      for (const { key, level, name } of rows)
        expect(name.left, key).toBeCloseTo(first + (level - 2) * step, 0);
      for (const current of rows) {
        const twin = rows.find(
          (other) => other.level === current.level && other.key !== current.key,
        );
        if (!twin) continue;
        if (reordering) expect(current.grip?.left, current.key).toBeCloseTo(twin.grip!.left, 0);
        else expect(current.grip, current.key).toBeUndefined();
        expect(current.media?.left, current.key).toBeCloseTo(twin.media!.left, 0);
      }
      el.menuColor = menuColor === null ? "sky" : null;
      await settle(el);
      expect(rootNameLeft(el)).toBeCloseTo(root, 0);
    } finally {
      await page.viewport(before.width, before.height);
    }
  },
);

it("puts the menu arrow over the grip column and the section arrow immediately after its grip", async () => {
  const el = await mountDeep();
  const middle = (element: Element) => {
    const rect = element.getBoundingClientRect();
    return rect.left + rect.width / 2;
  };
  const arrow = (key: string) =>
    row(el, key)!.querySelector(":is(.tree-arrow, .tree-toggle) > wt-icon")!;
  const handle = middle(grip(el, "m-drinks"));
  const section = arrow("m-drinks");
  expect(middle(arrow("root"))).toBeCloseTo(handle, -1);
  expect(middle(section) - handle).toBeGreaterThan(15);
  expect(middle(section) - handle).toBeLessThanOrEqual(29);
  const picture = pieces(el, "m-drinks").media!;
  expect(picture.left - section.getBoundingClientRect().right).toBeLessThanOrEqual(14);
});

it.each(["browse", "reorder", "select"])(
  "keeps the menu arrow's tap target and keyboard ring inside the table on desktop (%s)",
  async (mode) => {
    const el = await mountDeep({ reordering: mode === "reorder", selecting: mode === "select" });
    const toggle = row(el, "root")!.querySelector<HTMLButtonElement>(".tree-toggle")!;
    await userEvent.tab();
    toggle.focus();
    const style = getComputedStyle(toggle);
    expect(style.outlineStyle).toBe("solid");
    const box = toggle.getBoundingClientRect();
    expect(box.width).toBeGreaterThanOrEqual(44);
    const ringLeft = box.left - parseFloat(style.outlineWidth) - parseFloat(style.outlineOffset);
    const root = table(el).shadowRoot!;
    expect(ringLeft).toBeGreaterThanOrEqual(
      root.querySelector(".scroll")!.getBoundingClientRect().left,
    );
    if (mode === "select") {
      const tick = row(el, "m-drinks")!
        .querySelector("input[type=checkbox]")!
        .getBoundingClientRect();
      const glyph = toggle.querySelector("wt-icon")!.getBoundingClientRect();
      expect(Math.abs(glyph.x + glyph.width / 2 - tick.x - tick.width / 2)).toBeLessThanOrEqual(8);
    }
  },
);

it.each([390, 1280])("shows an owned section count with its name at %i px", async (width) => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  onTestFinished(() => page.viewport(before.width, before.height));
  await page.viewport(width, 844);
  const el = await mountDeep();
  await vi.waitFor(() => expect(table(el).hasAttribute("narrow")).toBe(width === 390));
  const tr = row(el, "m-drinks")!;
  const name = tr.querySelector('[part~="section-name"]')!.getBoundingClientRect();
  const count = tr.querySelector('[part~="note"]')!.getBoundingClientRect();
  if (width === 390) {
    expect(count.top).toBeGreaterThanOrEqual(name.bottom - 1);
    const gripBox = grip(el, "m-drinks").getBoundingClientRect();
    const glyph = tr.querySelector(".tree-arrow > wt-icon")!.getBoundingClientRect();
    const gap = glyph.left + glyph.width / 2 - gripBox.left - gripBox.width / 2;
    expect(gap).toBeGreaterThanOrEqual(21);
    expect(gap).toBeLessThanOrEqual(26);
  } else {
    expect(count.left).toBeGreaterThan(name.right);
    expect(count.top).toBeLessThan(name.bottom);
  }
});

it("puts a real grip on every top-level row, the included menu's too, and starts each name after the arrow and media slots", async () => {
  const el = await mountDeep();
  for (const key of ["m-burger", "m-drinks", "m-fav", "included-wine"]) {
    const tr = row(el, key)!;
    const handle = tr.querySelector('[part~="drag-grip"]')!;
    expect(handle.getBoundingClientRect().width, key).toBeGreaterThan(0);
    const hitBox = handle.getBoundingClientRect();
    const hit = table(el).shadowRoot!.elementFromPoint(
      hitBox.right - 2,
      hitBox.y + hitBox.height / 2,
    );
    expect(handle.contains(hit), key).toBe(true);
    expect(tr.querySelector('[part~="grip-space"]'), key).toBeNull();
    const arrow = tr
      .querySelector(".tree-arrow, .tree-toggle, .tree-spacer")!
      .getBoundingClientRect();
    const { media, name } = pieces(el, key);
    expect(handle.getBoundingClientRect().right, key).toBeLessThanOrEqual(arrow.left);
    expect(arrow.right, key).toBeLessThanOrEqual(media!.left);
    expect(media!.left, key).toBeLessThan(name.left);
  }
});

it.each([true, false])(
  "lines each row's grip, leading slot and name up on one middle (reordering: %s)",
  async (reordering) => {
    const el = await mountDeep({ reordering });
    for (const key of DEEP_ROWS) {
      const { grip, media, stack } = pieces(el, key);
      if (reordering) expect(Math.abs(grip!.middle - media!.middle), key).toBeLessThanOrEqual(1);
      else expect(grip, key).toBeUndefined();
      expect(Math.abs(stack.middle - media!.middle), key).toBeLessThanOrEqual(3);
    }
  },
);

it.each([1280, 390].flatMap((width) => [true, false].map((reordering) => ({ width, reordering }))))(
  "lines a section's picture and name stack up with its arrow ($width px, reordering: $reordering)",
  async ({ width, reordering }) => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(width, 844);
      const el = await mountDeep({ reordering });
      for (const key of ["m-drinks", "m-drinks/m-beer", "m-fav", "included-wine/wine-red"]) {
        const arrow = row(el, key)!
          .querySelector(".tree-arrow, .tree-toggle")!
          .getBoundingClientRect();
        const { media, stack } = pieces(el, key);
        expect(Math.abs(media!.middle - arrow.top - arrow.height / 2), key).toBeLessThanOrEqual(3);
        expect(Math.abs(media!.middle - stack.middle), key).toBeLessThanOrEqual(3);
      }
    } finally {
      await page.viewport(before.width, before.height);
    }
  },
);

it.each(
  [1280, 390].flatMap((width) =>
    (["browsing", "reordering", "selecting"] as const).flatMap((mode) =>
      [null, "sky"].map((menuColor) => ({ width, mode, menuColor })),
    ),
  ),
)(
  "draws the menu's own row no taller than a section's, its name and count level with its ⋮ ($width px, $mode, menu colour: $menuColor)",
  async ({ width, mode, menuColor }) => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(width, 844);
      const el = await mountDeep({
        menuColor,
        reordering: mode === "reordering",
        selecting: mode === "selecting",
      });
      for (let i = 0; i < 3; i += 1) await new Promise(requestAnimationFrame);
      expect(table(el).hasAttribute("narrow")).toBe(width === 390);
      const middle = (rect: DOMRect) => rect.top + rect.height / 2;
      const height = (key: string) => row(el, key)!.getBoundingClientRect().height;
      const name = inTable(el, '[data-test="root-name"]')!.getBoundingClientRect();
      const count = inTable(el, '[data-test="count-root"]')!.getBoundingClientRect();
      const centre = (Math.min(name.top, count.top) + Math.max(name.bottom, count.bottom)) / 2;
      const menu = middle(inTable(el, '[data-test="actions-root"]')!.getBoundingClientRect());
      expect(height("root")).toBeLessThanOrEqual(height("m-drinks") + 1);
      expect(Math.abs(centre - menu)).toBeLessThanOrEqual(2);
      if (mode !== "browsing") {
        const root = row(el, "root")!;
        const arrow = root.querySelector(".tree-toggle > wt-icon")!;
        const glyph = arrow.shadowRoot!.querySelector("path")!.getBoundingClientRect();
        const picture = root.querySelector('[part~="folder-frame"]')!.getBoundingClientRect();
        const gap = picture.left - glyph.right;
        expect(gap).toBeGreaterThanOrEqual(5);
        expect(gap).toBeLessThanOrEqual(12);
      }
    } finally {
      await page.viewport(before.width, before.height);
    }
  },
);

it.each([1280, 390])(
  "puts the Name heading over the menu's own name, the first in the tree, also at phone width, where the tree's arrow slot narrows (%ipx)",
  async (width) => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(width, 844);
      const el = await mountDeep();
      for (let i = 0; i < 3; i += 1) await new Promise(requestAnimationFrame);
      expect(table(el).hasAttribute("narrow")).toBe(width === 390);
      const heading = inTable(el, 'thead [part~="tree-heading"]')!;
      expect(heading.textContent!.trim()).toBe(t("members.name"));
      expect(heading.getBoundingClientRect().left).toBeCloseTo(rootNameLeft(el), 0);
    } finally {
      await page.viewport(before.width, before.height);
    }
  },
);

function grip(el: MenuStructureTable, key: string): HTMLButtonElement {
  return inTable<HTMLButtonElement>(el, `[data-test="drag-${CSS.escape(key)}"]`)!;
}

/** The data-test of what has focus inside the table. */
function focusedInTable(el: MenuStructureTable): string | undefined {
  return (table(el).shadowRoot!.activeElement as HTMLElement | null)?.dataset.test;
}

async function press(
  el: MenuStructureTable,
  key: string,
  which: "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight",
) {
  grip(el, key).focus();
  await userEvent.keyboard(`{${which}}`);
  await settle(el);
}

function announced(el: MenuStructureTable): string {
  return el.shadowRoot!.querySelector('[role="status"]')!.textContent!;
}

const reordered = (item: string, index: number, total: number) =>
  t("action.reordered")
    .replace("{item}", item)
    .replace("{index}", String(index))
    .replace("{total}", String(total));

it("moves a member a place with the arrow keys on its grip, shown at once and announced, keeping focus", async () => {
  const el = await mount();
  const moves = listen(el, "wt-member-move");
  await press(el, "m-burger", "ArrowDown");
  expect(moves).toEqual([{ path: [], memberId: "m-burger", to: 1 }]);
  expect(shown(el)).toEqual(["m-drinks", "m-burger", "m-fav"]);
  expect(focusedInTable(el)).toBe("drag-m-burger");
  expect(announced(el)).toBe(reordered("Burger", 2, 3));

  // The second press works from the order on screen, not the order the host last sent.
  await userEvent.keyboard("{ArrowDown}");
  await settle(el);
  expect(moves.at(-1)).toEqual({ path: [], memberId: "m-burger", to: 2 });
  expect(shown(el)).toEqual(["m-drinks", "m-fav", "m-burger"]);
  expect(focusedInTable(el)).toBe("drag-m-burger");

  await userEvent.keyboard("{ArrowUp}");
  await settle(el);
  expect(moves.at(-1)).toEqual({ path: [], memberId: "m-burger", to: 1 });
  expect(announced(el)).toBe(reordered("Burger", 2, 3));
  await userEvent.keyboard("{ArrowUp}");
  await settle(el);
  expect(moves.at(-1)).toEqual({ path: [], memberId: "m-burger", to: 0 });
  expect(shown(el)).toEqual(["m-burger", "m-drinks", "m-fav"]);
  expect(announced(el)).toBe(reordered("Burger", 1, 3));
  expect(moves).toHaveLength(4);
});

it("sends nothing for ArrowUp on the first member or ArrowDown on the last", async () => {
  const el = await mount();
  const moves = listen(el, "wt-member-move");
  await press(el, "m-burger", "ArrowUp");
  await press(el, "m-fav", "ArrowDown");
  expect(moves).toEqual([]);
  expect(shown(el)).toEqual(["m-burger", "m-drinks", "m-fav"]);
});

it("moves a member within its own section, leaving the top level alone", async () => {
  const el = await mount();
  const moves = listen(el, "wt-member-move");
  await toggle(el, "m-drinks");
  await press(el, "m-drinks/m-lager", "ArrowDown");
  expect(moves).toEqual([{ path: ["m-drinks"], memberId: "m-lager", to: 1 }]);
  expect(shown(el)).toEqual([
    "m-burger",
    "m-drinks",
    "m-drinks/m-beer",
    "m-drinks/m-lager",
    "m-drinks/m-lemonade",
    "m-fav",
  ]);
  expect(focusedInTable(el)).toBe("drag-m-drinks/m-lager");
  expect(announced(el)).toBe(reordered("Lager", 2, 3));
});

it("shows a move in a section everywhere that section is shown", async () => {
  const el = await mount();
  await toggle(el, "m-drinks");
  await press(el, "m-drinks/m-lager", "ArrowDown");
  await toggle(el, "m-fav");
  await toggle(el, "m-fav/m-fav-drinks");
  expect(shown(el).filter((key) => key.startsWith("m-fav/m-fav-drinks/"))).toEqual([
    "m-fav/m-fav-drinks/m-beer",
    "m-fav/m-fav-drinks/m-lager",
    "m-fav/m-fav-drinks/m-lemonade",
  ]);
});

it("carries an open section's members with it when it moves", async () => {
  const el = await mount();
  await toggle(el, "m-drinks");
  await press(el, "m-drinks", "ArrowUp");
  expect(shown(el)).toEqual([
    "m-drinks",
    "m-drinks/m-lager",
    "m-drinks/m-beer",
    "m-drinks/m-lemonade",
    "m-burger",
    "m-fav",
  ]);
  expect(focusedInTable(el)).toBe("drag-m-drinks");
});

it("draws what a new nodes value says, dropping the moves it showed before", async () => {
  const el = await mount();
  await press(el, "m-burger", "ArrowDown");
  expect(shown(el)).toEqual(["m-drinks", "m-burger", "m-fav"]);
  el.nodes = lunchNodes();
  await settle(el);
  expect(shown(el)).toEqual(["m-burger", "m-drinks", "m-fav"]);
});

function keyOn(el: MenuStructureTable, key: string, which: string): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key: which,
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  grip(el, key).dispatchEvent(event);
  return event;
}

it("keeps an arrow on a grip from scrolling the page, even at the end of the list", async () => {
  const el = await mount();
  expect(keyOn(el, "m-burger", "ArrowUp").defaultPrevented).toBe(true);
  expect(keyOn(el, "m-burger", "ArrowDown").defaultPrevented).toBe(true);
  expect(keyOn(el, "m-burger", "Tab").defaultPrevented).toBe(false);
});

it("moves nothing by key while busy", async () => {
  const el = await mount({ busy: true });
  const moves = listen(el, "wt-member-move");
  keyOn(el, "m-burger", "ArrowDown");
  await settle(el);
  expect(moves).toEqual([]);
  expect(shown(el)).toEqual(["m-burger", "m-drinks", "m-fav"]);
});

describe("moving into or out of a section by key", () => {
  const movedInto = (item: string, section: string) =>
    t("action.moved_into").replace("{item}", item).replace("{section}", section);
  const movedOut = (item: string, list: string) =>
    t("action.moved_out").replace("{item}", item).replace("{list}", list);

  /** Lunch after Lemonade left Drinks for the top level, after Drinks. */
  function lemonadeOutNodes(): MenuStructureNode[] {
    const drinks = drinksNode("m-drinks");
    drinks.children = drinks.children!.filter((child) => child.memberId !== "m-lemonade");
    return [
      productNode("m-burger", "p-burger"),
      drinks,
      productNode("m-lemonade", "p-lemonade"),
      favourites(),
    ];
  }

  it("lists all four arrows as the grip's shortcuts", async () => {
    const el = await mount();
    expect(grip(el, "m-burger").getAttribute("aria-keyshortcuts")).toBe(
      "ArrowUp ArrowDown ArrowLeft ArrowRight",
    );
  });

  it("keeps ArrowLeft and ArrowRight on a grip from scrolling the page, even when they move nothing", async () => {
    const el = await mount();
    expect(keyOn(el, "m-burger", "ArrowLeft").defaultPrevented).toBe(true);
    expect(keyOn(el, "m-burger", "ArrowRight").defaultPrevented).toBe(true);
  });

  it("ArrowRight moves a member into the section drawn directly above it, at its end, and announces it", async () => {
    const el = await mount();
    await toggle(el, "m-drinks");
    const moves = listen(el, "wt-member-move");
    const intos = listen(el, "wt-member-move-into");
    await press(el, "m-drinks/m-lemonade", "ArrowRight");
    expect(intos).toEqual([
      { from: ["m-drinks"], memberId: "m-lemonade", to: ["m-drinks", "m-beer"] },
    ]);
    expect(moves).toEqual([]);
    expect(announced(el)).toBe(movedInto("Lemonade", "Beer"));
    // The host answers with the menu read again; nothing moves before that.
    expect(shown(el)).toEqual([
      "m-burger",
      "m-drinks",
      "m-drinks/m-lager",
      "m-drinks/m-beer",
      "m-drinks/m-lemonade",
      "m-fav",
    ]);
  });

  it.each([
    ["the first member, with nothing above it", lunchNodes, "m-burger"],
    ["a product above", lunchNodes, "m-drinks"],
    ["a section above that sits inside the moved section elsewhere", lunchNodes, "m-fav"],
    [
      "an included menu above",
      () => [...lunchNodes(), wines(), productNode("m-rioja", "p-rioja")],
      "m-rioja",
    ],
    [
      "a section above already holding the product",
      () => [drinksNode("m-drinks"), productNode("m-lager-top", "p-lager")],
      "m-lager-top",
    ],
    [
      "a product no longer in the menu",
      () => [drinksNode("m-drinks"), productNode("m-gone", "p-gone")],
      "m-gone",
    ],
  ])("ArrowRight sends and announces nothing with %s", async (_, nodes, key) => {
    const el = await mount({ nodes: nodes() });
    const moves = listen(el, "wt-member-move");
    const intos = listen(el, "wt-member-move-into");
    await press(el, key, "ArrowRight");
    expect(intos).toEqual([]);
    expect(moves).toEqual([]);
    expect(announced(el)).toBe("");
  });

  it("ArrowLeft moves a member out of its section to the place after that section, and announces it", async () => {
    const el = await mount();
    await toggle(el, "m-drinks");
    const moves = listen(el, "wt-member-move");
    const intos = listen(el, "wt-member-move-into");
    await press(el, "m-drinks/m-lemonade", "ArrowLeft");
    expect(intos).toEqual([{ from: ["m-drinks"], memberId: "m-lemonade", to: [], position: 2 }]);
    expect(moves).toEqual([]);
    expect(announced(el)).toBe(movedOut("Lemonade", "Lunch Menu"));
  });

  it("ArrowLeft out of a nested section names that section's list and counts the order on screen", async () => {
    const el = await mount();
    await toggle(el, "m-fav");
    await toggle(el, "m-fav/m-fav-drinks");
    const intos = listen(el, "wt-member-move-into");
    await press(el, "m-fav/m-fav-drinks/m-beer", "ArrowLeft");
    expect(intos).toEqual([
      { from: ["m-fav", "m-fav-drinks"], memberId: "m-beer", to: ["m-fav"], position: 2 },
    ]);
    expect(announced(el)).toBe(movedOut("Beer", "Favourites"));

    // Drinks moves above Burger on screen before the host answers; the place counts that order.
    await toggle(el, "m-drinks");
    await press(el, "m-drinks", "ArrowUp");
    await press(el, "m-drinks/m-lemonade", "ArrowLeft");
    expect(intos.at(-1)).toEqual({
      from: ["m-drinks"],
      memberId: "m-lemonade",
      to: [],
      position: 1,
    });
  });

  it.each([
    ["at the top level", lunchNodes, [], "m-burger"],
    [
      "into a list already holding the product",
      lunchNodes,
      ["m-drinks", "m-drinks/m-beer"],
      "m-drinks/m-beer/m-lager-2",
    ],
    [
      "for a product no longer in the menu",
      () => {
        const drinks = drinksNode("m-drinks");
        drinks.children!.push(productNode("m-gone", "p-gone"));
        return [drinks];
      },
      ["m-drinks"],
      "m-drinks/m-gone",
    ],
  ])("ArrowLeft sends and announces nothing %s", async (_, nodes, open, key) => {
    const el = await mount({ nodes: nodes() });
    for (const section of open) await toggle(el, section);
    const moves = listen(el, "wt-member-move");
    const intos = listen(el, "wt-member-move-into");
    await press(el, key, "ArrowLeft");
    expect(intos).toEqual([]);
    expect(moves).toEqual([]);
    expect(announced(el)).toBe("");
  });

  it("focuses the moved row's grip once the host is no longer busy after the menu is read again", async () => {
    const el = await mount();
    await toggle(el, "m-drinks");
    await press(el, "m-drinks/m-lemonade", "ArrowLeft");
    el.busy = true;
    await settle(el);
    el.nodes = lemonadeOutNodes();
    await settle(el);
    expect(shown(el)).toContain("m-lemonade");
    expect(focusedInTable(el)).not.toBe("drag-m-lemonade");
    el.busy = false;
    await settle(el);
    expect(focusedInTable(el)).toBe("drag-m-lemonade");
  });

  it("waits for the menu read again, not only for the host to stop being busy", async () => {
    const el = await mount();
    await toggle(el, "m-drinks");
    await press(el, "m-drinks/m-lemonade", "ArrowLeft");
    el.busy = true;
    await settle(el);
    el.busy = false;
    await settle(el);
    grip(el, "m-burger").focus();
    el.busy = true;
    await settle(el);
    el.nodes = lemonadeOutNodes();
    el.busy = false;
    await settle(el);
    expect(focusedInTable(el)).toBe("drag-m-lemonade");
  });

  it("focuses the moved row's grip inside the section the host opens for it", async () => {
    const el = await mount();
    await toggle(el, "m-drinks");
    await press(el, "m-drinks/m-lemonade", "ArrowRight");
    el.busy = true;
    await settle(el);
    const drinks = drinksNode("m-drinks");
    const lemonade = drinks.children!.pop()!;
    drinks.children![1]!.children!.push(lemonade);
    el.nodes = [productNode("m-burger", "p-burger"), drinks, favourites()];
    el.current = ["m-drinks", "m-beer"];
    el.busy = false;
    await settle(el);
    expect(focusedInTable(el)).toBe("drag-m-drinks/m-beer/m-lemonade");
  });

  it("focuses the grip where the member was when the menu read again does not move it", async () => {
    const el = await mount();
    await toggle(el, "m-drinks");
    await press(el, "m-drinks/m-lemonade", "ArrowLeft");
    // Focus can leave the grip while the host waits; it comes back all the same.
    grip(el, "m-burger").focus();
    el.busy = true;
    await settle(el);
    el.nodes = lunchNodes();
    el.busy = false;
    await settle(el);
    expect(focusedInTable(el)).toBe("drag-m-drinks/m-lemonade");
  });

  it("leaves a same-list move's focus alone when a later read of the menu arrives", async () => {
    const el = await mount();
    await press(el, "m-burger", "ArrowDown");
    grip(el, "m-fav").focus();
    el.nodes = [drinksNode("m-drinks"), productNode("m-burger", "p-burger"), favourites()];
    await settle(el);
    expect(focusedInTable(el)).toBe("drag-m-fav");
  });
});

/** Sends a pointer event from `target`, placed over `over` (by default the target itself). */
function pointer(
  target: Element,
  type: string,
  over: Element = target,
  init: PointerEventInit = {},
): PointerEvent {
  const box = over.getBoundingClientRect();
  const event = new PointerEvent(type, {
    bubbles: true,
    composed: true,
    cancelable: true,
    pointerId: 1,
    clientX: box.x + 8,
    clientY: box.y + box.height / 2,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}

/** Where a pointer over the row lands: its name. */
function nameAt(el: MenuStructureTable, key: string): HTMLElement {
  return row(el, key)!.querySelector<HTMLElement>('[data-test="name"]')!;
}

/** The rows with `part` on themselves or one of their cells. */
function marked(el: MenuStructureTable, part: string): string[] {
  return [
    ...new Set(all(el, `[part~="${part}"]`).map((mark) => mark.closest("tr")!.dataset.rowKey!)),
  ];
}

function ghost(el: MenuStructureTable): HTMLElement | null {
  return el.shadowRoot!.querySelector<HTMLElement>(".drag-copy");
}

type Band = "top" | "middle" | "bottom";

/** A pointer height inside the row: its top quarter, its middle, or its bottom quarter. */
function at(el: MenuStructureTable, key: string, band: Band): PointerEventInit {
  const box = row(el, key)!.getBoundingClientRect();
  const y = {
    top: box.top + box.height / 8,
    middle: box.top + box.height / 2,
    bottom: box.bottom - box.height / 8,
  }[band];
  return { clientY: y };
}

async function dragOver(
  el: MenuStructureTable,
  from: Element,
  key: string,
  band: Band,
): Promise<void> {
  pointer(from, "pointermove", nameAt(el, key), at(el, key, band));
  await settle(el);
}

/** Every drop mark drawn: the gaps and the row a drop would go into. */
function drops(el: MenuStructureTable) {
  return {
    before: marked(el, "drop-gap-before"),
    after: marked(el, "drop-gap-after"),
    into: marked(el, "drop-target"),
  };
}

const noDrop = { before: [], after: [], into: [] };

describe("with reordering off", () => {
  it.each([1280, 390])(
    "draws no grip or grip space on any row, and puts the Name heading over the menu's own name (%ipx)",
    async (width) => {
      const before = { width: window.innerWidth, height: window.innerHeight };
      try {
        await page.viewport(width, 844);
        const el = await mountDeep({ reordering: false });
        for (let i = 0; i < 3; i += 1) await new Promise(requestAnimationFrame);
        expect(all(el, "tbody tr[data-row-key]").length).toBe(DEEP_ROWS.length + 1);
        expect(all(el, '[part~="drag-grip"], [part~="grip-space"]')).toEqual([]);
        expect(table(el).hasAttribute("narrow")).toBe(width === 390);
        const heading = inTable(el, 'thead [part~="tree-heading"]')!;
        expect(heading.getBoundingClientRect().left).toBeCloseTo(rootNameLeft(el), 0);
      } finally {
        await page.viewport(before.width, before.height);
      }
    },
  );

  it("ends a drag held when the mode turns off, sending no move and leaving no row marked", async () => {
    const el = await mount();
    const moves = listen(el, "wt-member-move");
    const from = grip(el, "m-burger");
    pointer(from, "pointerdown");
    pointer(from, "pointermove", nameAt(el, "m-fav"), at(el, "m-fav", "bottom"));
    await settle(el);
    expect(marked(el, "dragging")).toEqual(["m-burger"]);
    el.reordering = false;
    await settle(el);
    pointer(nameAt(el, "m-fav"), "pointerup");
    await settle(el);
    expect(moves).toEqual([]);
    expect(marked(el, "dragging")).toEqual([]);
    expect(marked(el, "drop-gap-after")).toEqual([]);
    expect(ghost(el)).toBeNull();
  });
});

it("drags a member below a sibling, leaving an empty source box and a drop line, and sends one move on release", async () => {
  const el = await mount();
  await toggle(el, "m-fav");
  const moves = listen(el, "wt-member-move");
  const from = grip(el, "m-burger");
  expect(pointer(from, "pointerdown").defaultPrevented).toBe(true);
  expect(pointer(from, "pointermove", nameAt(el, "m-drinks")).defaultPrevented).toBe(true);
  pointer(from, "pointermove", nameAt(el, "m-fav"));
  await settle(el);
  expect(moves).toEqual([]);
  expect(row(el, "m-burger")!.part.contains("dragging")).toBe(true);
  expect(row(el, "m-burger")!.getAttribute("aria-disabled")).toBe("true");
  expect(ghost(el)!.textContent!.trim()).toBe("Burger");
  expect(getComputedStyle(ghost(el)!.querySelector("strong")!).fontWeight).toBe(
    getComputedStyle(nameAt(el, "m-burger")).fontWeight,
  );
  const source = row(el, "m-burger")!;
  expect(parseFloat(getComputedStyle(ghost(el)!).left)).toBeCloseTo(
    source.getBoundingClientRect().left,
  );
  expect(getComputedStyle(source, "::after").borderTopStyle).toBe("dashed");
  expect(getComputedStyle(source).isolation).toBe("isolate");
  expect(getComputedStyle(source.querySelector('td[data-pinned="end"]')!).opacity).toBe("0");
  expect(marked(el, "drop-gap-after")).toEqual(["m-fav/m-fav-drinks"]);
  expect(marked(el, "drop-gap-before")).toEqual([]);
  const gapCell = row(el, "m-fav/m-fav-drinks")!.querySelector("td")!;
  expect(getComputedStyle(gapCell).borderBottomStyle).toBe("dashed");

  pointer(from, "pointerup", nameAt(el, "m-fav"));
  await settle(el);
  expect(moves).toEqual([{ path: [], memberId: "m-burger", to: 2 }]);
  expect(shown(el)).toEqual([
    "m-drinks",
    "m-fav",
    "m-fav/m-fav-lemonade",
    "m-fav/m-fav-drinks",
    "m-burger",
  ]);
  expect(marked(el, "dragging")).toEqual([]);
  expect(row(el, "m-burger")!.hasAttribute("aria-disabled")).toBe(false);
  expect(marked(el, "drop-gap-after")).toEqual([]);
  expect(ghost(el)).toBeNull();
});

it.each([390, 1280])("matches the dragged section's picture and arrow at %i px", async (width) => {
  await page.viewport(width, 844);
  const drinks = { ...drinksNode("m-drinks"), image: "drinks.png" };
  const el = await mount({ nodes: [drinks, favourites()] });
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  await vi.waitFor(() => expect(table.hasAttribute("narrow")).toBe(width === 390));
  const from = grip(el, "m-drinks");
  const source = row(el, "m-drinks")!;
  pointer(from, "pointerdown");
  pointer(from, "pointermove", nameAt(el, "m-fav"));
  await settle(el);
  const copy = ghost(el)!;
  expect(copy.querySelector("img")!.offsetWidth).toBe(source.querySelector("img")!.offsetWidth);
  const arrow = source.querySelector(".tree-arrow")!;
  const copyArrow = [...copy.querySelectorAll("span")].find(
    (span) => span.textContent?.trim() === arrow.textContent?.trim(),
  )!;
  expect(getComputedStyle(copyArrow).fontSize).toBe(getComputedStyle(arrow).fontSize);
  expect(getComputedStyle(copy.querySelector("strong") ?? copy).fontWeight).toBe(
    getComputedStyle(nameAt(el, "m-drinks")).fontWeight,
  );
  pointer(from, "pointercancel", nameAt(el, "m-fav"));
  await settle(el);
});

it("a Control-click on a grip, a Mac's context-menu click, starts no drag and moves nothing", async () => {
  const el = await mount();
  const moves = listen(el, "wt-member-move");
  const from = grip(el, "m-fav");
  const down = pointer(from, "pointerdown", from, { pointerType: "mouse", ctrlKey: true });
  pointer(from, "pointermove", nameAt(el, "m-burger"));
  await settle(el);
  expect(marked(el, "dragging")).toEqual([]);
  expect(ghost(el)).toBeNull();
  expect(down.defaultPrevented).toBe(false);
  pointer(from, "pointerup", nameAt(el, "m-burger"));
  expect(moves).toEqual([]);
});

it("shows the gap before the sibling when dragging upwards", async () => {
  const el = await mount();
  const moves = listen(el, "wt-member-move");
  const from = grip(el, "m-fav");
  pointer(from, "pointerdown");
  pointer(from, "pointermove", nameAt(el, "m-burger"));
  await settle(el);
  expect(marked(el, "drop-gap-before")).toEqual(["m-burger"]);
  expect(marked(el, "drop-gap-after")).toEqual([]);
  pointer(from, "pointerup", nameAt(el, "m-burger"));
  expect(moves).toEqual([{ path: [], memberId: "m-fav", to: 0 }]);
});

it("offers a gap beside a row outside the dragged member's own list by the pointer's half, and a release there sends one move into that list", async () => {
  const el = await mount();
  await toggle(el, "m-drinks");
  await toggle(el, "m-fav");
  const moves = listen(el, "wt-member-move");
  const intos = listen(el, "wt-member-move-into");
  const from = grip(el, "m-drinks/m-lager");
  pointer(from, "pointerdown");
  pointer(from, "pointermove", nameAt(el, "m-drinks/m-lemonade"));
  await settle(el);
  expect(drops(el)).toEqual({ ...noDrop, after: ["m-drinks/m-lemonade"] });
  const visits: [string, Band, Partial<ReturnType<typeof drops>>][] = [
    ["m-fav/m-fav-lemonade", "top", { before: ["m-fav/m-fav-lemonade"] }],
    ["m-fav/m-fav-lemonade", "bottom", { after: ["m-fav/m-fav-lemonade"] }],
    ["m-burger", "top", { before: ["m-burger"] }],
    ["m-burger", "bottom", { after: ["m-burger"] }],
    ["m-drinks", "top", { before: ["m-drinks"] }],
    ["m-drinks", "bottom", { after: ["m-drinks/m-lemonade"] }],
    ["m-fav", "top", { before: ["m-fav"] }],
    ["m-fav", "bottom", { after: ["m-fav/m-fav-drinks"] }],
  ];
  for (const [key, band, expected] of visits) {
    await dragOver(el, from, key, band);
    expect(drops(el), `${key} ${band}`).toEqual({ ...noDrop, ...expected });
  }
  pointer(from, "pointerup", nameAt(el, "m-fav"), at(el, "m-fav", "bottom"));
  await settle(el);
  expect(moves).toEqual([]);
  expect(intos).toEqual([{ from: ["m-drinks"], memberId: "m-lager", to: [], position: 3 }]);
  expect(shown(el)).toEqual([
    "m-burger",
    "m-drinks",
    "m-drinks/m-lager",
    "m-drinks/m-beer",
    "m-drinks/m-lemonade",
    "m-fav",
    "m-fav/m-fav-lemonade",
    "m-fav/m-fav-drinks",
  ]);
});

describe("dragging into another list", () => {
  it("offers a gap before or after a row inside another open section, and sends its place there", async () => {
    const el = await mount();
    await toggle(el, "m-drinks");
    const moves = listen(el, "wt-member-move");
    const intos = listen(el, "wt-member-move-into");
    const from = grip(el, "m-burger");
    pointer(from, "pointerdown");
    await dragOver(el, from, "m-drinks/m-lemonade", "top");
    expect(drops(el)).toEqual({ ...noDrop, before: ["m-drinks/m-lemonade"] });
    await dragOver(el, from, "m-drinks/m-lemonade", "bottom");
    expect(drops(el)).toEqual({ ...noDrop, after: ["m-drinks/m-lemonade"] });
    // The gap drawn under the row makes it taller; the same pointer still means after it.
    pointer(from, "pointermove", nameAt(el, "m-drinks/m-lemonade"), {
      clientY: at(el, "m-drinks/m-lemonade", "top").clientY! + 30,
    });
    await settle(el);
    expect(drops(el)).toEqual({ ...noDrop, after: ["m-drinks/m-lemonade"] });
    pointer(from, "pointerup", nameAt(el, "m-drinks/m-lemonade"));
    await settle(el);
    expect(moves).toEqual([]);
    expect(intos).toEqual([{ from: [], memberId: "m-burger", to: ["m-drinks"], position: 3 }]);
    expect(shown(el)[0]).toBe("m-burger");
    expect(drops(el)).toEqual(noDrop);

    pointer(from, "pointerdown");
    await dragOver(el, from, "m-drinks/m-lemonade", "top");
    pointer(from, "pointerup", nameAt(el, "m-drinks/m-lemonade"));
    expect(intos.at(-1)).toEqual({ from: [], memberId: "m-burger", to: ["m-drinks"], position: 2 });
    expect(moves).toEqual([]);
  });

  it("puts the gap after an open section's last drawn row, and counts the place in the order on screen", async () => {
    const el = await mount();
    await toggle(el, "m-drinks");
    await toggle(el, "m-drinks/m-beer");
    const intos = listen(el, "wt-member-move-into");
    const from = grip(el, "m-burger");
    pointer(from, "pointerdown");
    await dragOver(el, from, "m-drinks/m-beer", "bottom");
    expect(drops(el)).toEqual({ ...noDrop, after: ["m-drinks/m-beer/m-lager-2"] });
    pointer(from, "pointerup", nameAt(el, "m-drinks/m-beer"));
    expect(intos).toEqual([{ from: [], memberId: "m-burger", to: ["m-drinks"], position: 2 }]);

    // Lager moves below Beer on screen before the host answers; the place counts that order.
    await press(el, "m-drinks/m-lager", "ArrowDown");
    pointer(from, "pointerdown");
    await dragOver(el, from, "m-drinks/m-lager", "top");
    expect(drops(el)).toEqual({ ...noDrop, before: ["m-drinks/m-lager"] });
    pointer(from, "pointerup", nameAt(el, "m-drinks/m-lager"));
    expect(intos.at(-1)).toEqual({ from: [], memberId: "m-burger", to: ["m-drinks"], position: 1 });
  });

  it("moves a product out of a section beside a top-level row, sending the top level as an empty path", async () => {
    const el = await mount();
    await toggle(el, "m-drinks");
    const moves = listen(el, "wt-member-move");
    const intos = listen(el, "wt-member-move-into");
    const from = grip(el, "m-drinks/m-lemonade");
    pointer(from, "pointerdown");
    await dragOver(el, from, "m-burger", "top");
    expect(drops(el)).toEqual({ ...noDrop, before: ["m-burger"] });
    pointer(from, "pointerup", nameAt(el, "m-burger"));
    pointer(from, "pointerdown");
    await dragOver(el, from, "m-burger", "bottom");
    expect(drops(el)).toEqual({ ...noDrop, after: ["m-burger"] });
    pointer(from, "pointerup", nameAt(el, "m-burger"));
    expect(intos).toEqual([
      { from: ["m-drinks"], memberId: "m-lemonade", to: [], position: 0 },
      { from: ["m-drinks"], memberId: "m-lemonade", to: [], position: 1 },
    ]);
    expect(moves).toEqual([]);
  });

  it("tints and rings every cell of the row a drop would go into, the pinned ⋮ cell included", async () => {
    const el = await mount();
    await toggle(el, "m-drinks");
    const from = grip(el, "m-burger");
    pointer(from, "pointerdown");
    await dragOver(el, from, "m-drinks/m-beer", "middle");
    expect(drops(el)).toEqual({ ...noDrop, into: ["m-drinks/m-beer"] });
    const target = row(el, "m-drinks/m-beer")!;
    const other = row(el, "m-fav")!;
    const fills = (row: HTMLElement) =>
      [...row.querySelectorAll("td")].map((cell) => getComputedStyle(cell).backgroundColor);
    expect(new Set(fills(target)).size).toBe(1);
    expect(fills(target).at(-1)).not.toBe(fills(other).at(-1));
    expect(getComputedStyle(target).isolation).toBe("isolate");
    const outline = getComputedStyle(target, "::after");
    expect(outline.borderRightStyle).toBe("dashed");
    expect(Number(outline.zIndex)).toBeGreaterThan(
      Number(getComputedStyle(target.querySelector('td[data-pinned="end"]')!).zIndex),
    );
    pointer(from, "pointercancel", nameAt(el, "m-drinks/m-beer"));
    await settle(el);
    expect(fills(target)).toEqual(fills(other));
    expect(getComputedStyle(target, "::after").content).toBe("none");
  });

  it("marks a closed section in another list over its middle and drops into it at the end, and offers the gap beside it over its quarters", async () => {
    const el = await mount();
    await toggle(el, "m-drinks");
    const moves = listen(el, "wt-member-move");
    const intos = listen(el, "wt-member-move-into");
    const from = grip(el, "m-burger");
    pointer(from, "pointerdown");
    await dragOver(el, from, "m-drinks/m-beer", "middle");
    expect(drops(el)).toEqual({ ...noDrop, into: ["m-drinks/m-beer"] });
    const cells = row(el, "m-drinks/m-beer")!.querySelectorAll("td");
    expect(cells[0]!.part.contains("drop-target")).toBe(true);
    expect([...cells].slice(1).some((cell) => cell.part.contains("drop-target"))).toBe(false);
    pointer(from, "pointerup", nameAt(el, "m-drinks/m-beer"));
    await settle(el);
    expect(intos).toStrictEqual([{ from: [], memberId: "m-burger", to: ["m-drinks", "m-beer"] }]);
    expect(drops(el)).toEqual(noDrop);

    pointer(from, "pointerdown");
    await dragOver(el, from, "m-drinks/m-beer", "top");
    expect(drops(el)).toEqual({ ...noDrop, before: ["m-drinks/m-beer"] });
    await dragOver(el, from, "m-drinks/m-beer", "bottom");
    expect(drops(el)).toEqual({ ...noDrop, after: ["m-drinks/m-beer"] });
    pointer(from, "pointerup", nameAt(el, "m-drinks/m-beer"));
    expect(intos.at(-1)).toEqual({ from: [], memberId: "m-burger", to: ["m-drinks"], position: 2 });
    expect(moves).toEqual([]);
  });

  it("drops into a closed sibling section over its middle, and reorders beside it over its quarters", async () => {
    const el = await mount();
    const moves = listen(el, "wt-member-move");
    const intos = listen(el, "wt-member-move-into");
    const from = grip(el, "m-burger");
    pointer(from, "pointerdown");
    await dragOver(el, from, "m-fav", "middle");
    expect(drops(el)).toEqual({ ...noDrop, into: ["m-fav"] });
    pointer(from, "pointerup", nameAt(el, "m-fav"));
    await settle(el);
    expect(intos).toStrictEqual([{ from: [], memberId: "m-burger", to: ["m-fav"] }]);
    expect(moves).toEqual([]);
    expect(shown(el)).toEqual(["m-burger", "m-drinks", "m-fav"]);

    for (const band of ["top", "bottom"] as const) {
      pointer(from, "pointerdown");
      await dragOver(el, from, "m-fav", band);
      expect(drops(el), band).toEqual({ ...noDrop, after: ["m-fav"] });
      pointer(from, "pointerup", nameAt(el, "m-fav"));
      await settle(el);
      el.nodes = lunchNodes();
      await settle(el);
    }
    expect(moves).toEqual([
      { path: [], memberId: "m-burger", to: 2 },
      { path: [], memberId: "m-burger", to: 2 },
    ]);
    expect(intos).toHaveLength(1);
  });

  it("drops into an empty section, which draws no arrow, over its middle", async () => {
    const empty: MenuStructureNode = {
      memberId: "m-empty",
      ref: { kind: "section", sectionId: "s-empty" },
      internalName: "Specials",
      names: {},
      image: null,
      color: null,
      ownerMenuId: "menu-lunch",
      children: [],
    };
    const el = await mount({ nodes: [...lunchNodes(), empty] });
    await toggle(el, "m-drinks");
    expect(row(el, "m-empty")!.hasAttribute("aria-expanded")).toBe(false);
    const intos = listen(el, "wt-member-move-into");
    const from = grip(el, "m-drinks/m-lager");
    pointer(from, "pointerdown");
    await dragOver(el, from, "m-empty", "middle");
    expect(drops(el)).toEqual({ ...noDrop, into: ["m-empty"] });
    pointer(from, "pointerup", nameAt(el, "m-empty"));
    expect(intos).toStrictEqual([{ from: ["m-drinks"], memberId: "m-lager", to: ["m-empty"] }]);
  });

  it("offers a gap beside an included menu's own row in another list", async () => {
    const el = await mount({ nodes: [...lunchNodes(), wines()] });
    await toggle(el, "m-drinks");
    const intos = listen(el, "wt-member-move-into");
    const from = grip(el, "m-drinks/m-lemonade");
    pointer(from, "pointerdown");
    await dragOver(el, from, "included-wine", "middle");
    expect(drops(el).into).toEqual([]);
    await dragOver(el, from, "included-wine", "top");
    expect(drops(el)).toEqual({ ...noDrop, before: ["included-wine"] });
    await dragOver(el, from, "included-wine", "bottom");
    expect(drops(el)).toEqual({ ...noDrop, after: ["included-wine"] });
    pointer(from, "pointerup", nameAt(el, "included-wine"));
    expect(intos).toEqual([{ from: ["m-drinks"], memberId: "m-lemonade", to: [], position: 4 }]);
  });

  describe("refuses, drawing nothing and sending nothing on release", () => {
    async function refused(
      el: MenuStructureTable,
      dragged: string,
      places: [string, Band][],
    ): Promise<void> {
      const moves = listen(el, "wt-member-move");
      const intos = listen(el, "wt-member-move-into");
      const from = grip(el, dragged);
      for (const [key, band] of places) {
        pointer(from, "pointerdown");
        await dragOver(el, from, key, band);
        expect(marked(el, "dragging"), `${key} ${band}`).toEqual([dragged]);
        expect(drops(el), `${key} ${band}`).toEqual(noDrop);
        pointer(from, "pointerup", nameAt(el, key), at(el, key, band));
        await settle(el);
        // The click a release sends is held back until the next task.
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      expect(moves).toEqual([]);
      expect(intos).toEqual([]);
    }

    it("a section over its own descendants", async () => {
      const el = await mount();
      await toggle(el, "m-drinks");
      await refused(el, "m-drinks", [
        ["m-drinks/m-lager", "top"],
        ["m-drinks/m-lager", "bottom"],
        ["m-drinks/m-beer", "middle"],
        ["m-drinks/m-beer", "bottom"],
      ]);
    });

    it("a section over a list inside it that is drawn somewhere else", async () => {
      const el = await mount();
      await toggle(el, "m-drinks");
      await refused(el, "m-fav", [
        ["m-drinks/m-lager", "top"],
        ["m-drinks/m-lager", "bottom"],
        ["m-drinks/m-beer", "middle"],
        ["m-drinks/m-beer", "top"],
      ]);
    });

    it("a row inside an included menu", async () => {
      const el = await mount({ nodes: [...lunchNodes(), wines()] });
      await toggle(el, "included-wine");
      await refused(el, "m-burger", [
        ["included-wine/wine-lager", "top"],
        ["included-wine/wine-lager", "bottom"],
        ["included-wine/wine-red", "middle"],
        ["included-wine/wine-red", "bottom"],
      ]);
    });

    it("a product over an open or closed list already holding that product", async () => {
      const el = await mount();
      await toggle(el, "m-drinks");
      await toggle(el, "m-fav");
      await refused(el, "m-drinks/m-lemonade", [
        ["m-fav/m-fav-lemonade", "top"],
        ["m-fav/m-fav-lemonade", "bottom"],
      ]);
      await toggle(el, "m-fav");
      await refused(el, "m-drinks/m-lemonade", [["m-fav", "middle"]]);
      // Beer, a closed sibling, already holds Lager.
      await refused(el, "m-drinks/m-lager", [["m-drinks/m-beer", "middle"]]);
    });

    it("a product over the top level already holding that product", async () => {
      const el = await mount({
        nodes: [...lunchNodes(), productNode("m-top-lemonade", "p-lemonade")],
      });
      await toggle(el, "m-drinks");
      await refused(el, "m-drinks/m-lemonade", [
        ["m-burger", "top"],
        ["m-burger", "bottom"],
      ]);
    });

    it("a section over a list already holding that section", async () => {
      const el = await mount();
      await refused(el, "m-drinks", [["m-fav", "middle"]]);
      await toggle(el, "m-fav");
      await refused(el, "m-drinks", [
        ["m-fav/m-fav-lemonade", "top"],
        ["m-fav/m-fav-lemonade", "bottom"],
      ]);
    });

    it("a row of the dragged member's own list drawn in another place", async () => {
      const el = await mount();
      await toggle(el, "m-drinks");
      await toggle(el, "m-fav");
      await toggle(el, "m-fav/m-fav-drinks");
      await refused(el, "m-drinks/m-lager", [
        ["m-fav/m-fav-drinks/m-lemonade", "top"],
        ["m-fav/m-fav-drinks/m-lemonade", "bottom"],
      ]);
    });

    it("a product no longer in the menu, over another list", async () => {
      const el = await mount({ nodes: [productNode("m-gone", "p-gone"), ...lunchNodes()] });
      await toggle(el, "m-drinks");
      await refused(el, "m-gone", [
        ["m-drinks/m-lager", "top"],
        ["m-drinks/m-lager", "bottom"],
        ["m-drinks/m-beer", "middle"],
      ]);
    });
  });

  it("reorders a section beside a closed sibling section that lies inside it elsewhere, never into it", async () => {
    const el = await mount();
    const moves = listen(el, "wt-member-move");
    const intos = listen(el, "wt-member-move-into");
    const from = grip(el, "m-fav");
    pointer(from, "pointerdown");
    await dragOver(el, from, "m-drinks", "middle");
    expect(drops(el)).toEqual({ ...noDrop, before: ["m-drinks"] });
    pointer(from, "pointerup", nameAt(el, "m-drinks"));
    expect(moves).toEqual([{ path: [], memberId: "m-fav", to: 1 }]);
    expect(intos).toEqual([]);
  });

  it("still reorders a product no longer in the menu among its siblings, never into one", async () => {
    const el = await mount({ nodes: [productNode("m-gone", "p-gone"), ...lunchNodes()] });
    const moves = listen(el, "wt-member-move");
    const intos = listen(el, "wt-member-move-into");
    const from = grip(el, "m-gone");
    pointer(from, "pointerdown");
    await dragOver(el, from, "m-fav", "middle");
    expect(drops(el)).toEqual({ ...noDrop, after: ["m-fav"] });
    pointer(from, "pointerup", nameAt(el, "m-fav"));
    expect(moves).toEqual([{ path: [], memberId: "m-gone", to: 3 }]);
    expect(intos).toEqual([]);
  });
});

it("cancels a drag on Escape, sending nothing, and the click that ends it toggles nothing", async () => {
  const el = await mount();
  const moves = listen(el, "wt-member-move");
  const from = grip(el, "m-burger");
  pointer(from, "pointerdown");
  pointer(from, "pointermove", nameAt(el, "m-drinks"), at(el, "m-drinks", "bottom"));
  await settle(el);
  expect(marked(el, "dragging")).toEqual(["m-burger"]);
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", bubbles: true }));
  await settle(el);
  expect(marked(el, "dragging")).toEqual(["m-burger"]);
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
  );
  await settle(el);
  expect(marked(el, "dragging")).toEqual([]);
  expect(marked(el, "drop-gap-after")).toEqual([]);
  expect(ghost(el)).toBeNull();
  // A person lets go of the button a moment after Esc, never within the same task.
  await new Promise((resolve) => setTimeout(resolve, 0));
  pointer(from, "pointerup", nameAt(el, "m-drinks"));
  row(el, "m-drinks")!
    .querySelector(".row-activate")!
    .dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, cancelable: true }));
  await settle(el);
  expect(row(el, "m-drinks")!.getAttribute("aria-expanded")).toBe("false");
  expect(moves).toEqual([]);
});

it("toggles nothing with the click a release sends", async () => {
  const el = await mount();
  const from = grip(el, "m-burger");
  pointer(from, "pointerdown");
  pointer(from, "pointermove", nameAt(el, "m-drinks"));
  pointer(from, "pointerup", nameAt(el, "m-drinks"));
  row(el, "m-drinks")!
    .querySelector(".row-activate")!
    .dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, cancelable: true }));
  await settle(el);
  expect(row(el, "m-drinks")!.getAttribute("aria-expanded")).toBe("false");
  await new Promise((resolve) => setTimeout(resolve, 0));
  await toggle(el, "m-drinks");
  expect(row(el, "m-drinks")!.getAttribute("aria-expanded")).toBe("true");
});

it("sends nothing when the pointer is cancelled", async () => {
  const el = await mount();
  const moves = listen(el, "wt-member-move");
  const from = grip(el, "m-burger");
  pointer(from, "pointerdown");
  pointer(from, "pointermove", nameAt(el, "m-fav"), at(el, "m-fav", "bottom"));
  pointer(from, "pointercancel", nameAt(el, "m-fav"));
  await settle(el);
  expect(moves).toEqual([]);
  expect(marked(el, "dragging")).toEqual([]);
  expect(ghost(el)).toBeNull();
});

it("sends nothing when a drag is released where it started", async () => {
  const el = await mount();
  const moves = listen(el, "wt-member-move");
  const from = grip(el, "m-burger");
  pointer(from, "pointerdown");
  pointer(from, "pointermove", nameAt(el, "m-fav"));
  pointer(from, "pointermove", nameAt(el, "m-burger"));
  await settle(el);
  expect([...marked(el, "drop-gap-after"), ...marked(el, "drop-gap-before")]).toEqual([]);
  pointer(from, "pointerup", nameAt(el, "m-burger"));
  expect(moves).toEqual([]);
});

it("tells a row inside the dragged section by whole member ids, not by a shared prefix", async () => {
  const el = await mount({
    nodes: [
      productNode("m-burger", "p-burger"),
      { ...favourites(), children: [productNode("m-fav-lemonade", "p-lemonade")] },
      drinksNode("m-fav-drinks"),
    ],
  });
  await toggle(el, "m-fav-drinks");
  const moves = listen(el, "wt-member-move");
  const intos = listen(el, "wt-member-move-into");
  const from = grip(el, "m-fav");
  pointer(from, "pointerdown");
  await dragOver(el, from, "m-fav-drinks/m-lager", "bottom");
  expect(drops(el)).toEqual({ ...noDrop, after: ["m-fav-drinks/m-lager"] });
  pointer(from, "pointerup", nameAt(el, "m-fav-drinks/m-lager"));
  expect(intos).toEqual([{ from: [], memberId: "m-fav", to: ["m-fav-drinks"], position: 1 }]);
  expect(moves).toEqual([]);
});

it("draws a grip on every top-level row, and no grip space on any", async () => {
  const el = await mount();
  for (const key of ["m-burger", "m-drinks", "m-fav"]) {
    expect(row(el, key)!.querySelector('[part~="drag-grip"]'), key).not.toBeNull();
    expect(row(el, key)!.querySelector('[part~="grip-space"]'), key).toBeNull();
  }
});

it("starts no drag while busy or from a button other than the main one", async () => {
  const el = await mount({ busy: true });
  const moves = listen(el, "wt-member-move");
  const from = grip(el, "m-burger");
  pointer(from, "pointerdown");
  pointer(from, "pointermove", nameAt(el, "m-fav"), at(el, "m-fav", "bottom"));
  await settle(el);
  expect(marked(el, "dragging")).toEqual([]);
  pointer(from, "pointerup", nameAt(el, "m-fav"));

  el.busy = false;
  await settle(el);
  pointer(from, "pointerdown", from, { button: 2 });
  pointer(from, "pointermove", nameAt(el, "m-fav"), at(el, "m-fav", "bottom"));
  await settle(el);
  expect(marked(el, "dragging")).toEqual([]);
  pointer(from, "pointerup", nameAt(el, "m-fav"));
  expect(moves).toEqual([]);
});

it("sends nothing from a drag released after the tree turned busy", async () => {
  const el = await mount();
  const moves = listen(el, "wt-member-move");
  const from = grip(el, "m-burger");
  pointer(from, "pointerdown");
  pointer(from, "pointermove", nameAt(el, "m-fav"), at(el, "m-fav", "bottom"));
  el.busy = true;
  await settle(el);
  pointer(from, "pointerup", nameAt(el, "m-fav"));
  expect(moves).toEqual([]);
});

it("hands the page's cursor back when removed mid-drag", async () => {
  const el = await mount();
  const from = grip(el, "m-burger");
  pointer(from, "pointerdown");
  pointer(from, "pointermove", nameAt(el, "m-fav"));
  expect(document.body.style.cursor).toBe("grabbing");
  el.remove();
  expect(document.body.style.cursor).not.toBe("grabbing");
});

it("starts no drag for a press that barely moves, and leaves the click after it alone", async () => {
  const el = await mount();
  const from = grip(el, "m-burger");
  const box = from.getBoundingClientRect();
  pointer(from, "pointerdown");
  pointer(from, "pointermove", from, { clientX: box.x + 10, clientY: box.y + box.height / 2 + 2 });
  await settle(el);
  expect(marked(el, "dragging")).toEqual([]);
  expect(ghost(el)).toBeNull();
  pointer(from, "pointerup");
  await toggle(el, "m-drinks");
  expect(row(el, "m-drinks")!.getAttribute("aria-expanded")).toBe("true");
});

it("follows only the pointer that started the drag", async () => {
  const el = await mount();
  const moves = listen(el, "wt-member-move");
  const from = grip(el, "m-burger");
  pointer(from, "pointerdown");
  pointer(from, "pointermove", nameAt(el, "m-fav"), { ...at(el, "m-fav", "bottom"), pointerId: 2 });
  await settle(el);
  expect(marked(el, "dragging")).toEqual([]);
  pointer(from, "pointermove", nameAt(el, "m-fav"), at(el, "m-fav", "bottom"));
  pointer(from, "pointerup", nameAt(el, "m-fav"), { pointerId: 2 });
  await settle(el);
  expect(marked(el, "dragging")).toEqual(["m-burger"]);
  expect(moves).toEqual([]);
  pointer(from, "pointerup", nameAt(el, "m-fav"));
  expect(moves).toEqual([{ path: [], memberId: "m-burger", to: 2 }]);
});

it("keeps the marks on the right rows when a refresh redraws the tree mid-drag", async () => {
  const el = await mount();
  const from = grip(el, "m-burger");
  pointer(from, "pointerdown");
  pointer(from, "pointermove", nameAt(el, "m-fav"), at(el, "m-fav", "bottom"));
  await settle(el);
  el.nodes = [favourites(), productNode("m-burger", "p-burger"), drinksNode("m-drinks")];
  await settle(el);
  expect(marked(el, "dragging")).toEqual(["m-burger"]);
  // Favourites is now above Burger, so the gap is before it.
  expect(marked(el, "drop-gap-before")).toEqual(["m-fav"]);
  expect(marked(el, "drop-gap-after")).toEqual([]);
  pointer(from, "pointercancel");
});

it("offers no gap while the pointer is over no row", async () => {
  const el = await mount();
  const moves = listen(el, "wt-member-move");
  const from = grip(el, "m-burger");
  pointer(from, "pointerdown");
  pointer(from, "pointermove", nameAt(el, "m-fav"), at(el, "m-fav", "bottom"));
  await settle(el);
  expect(marked(el, "drop-gap-after")).toEqual(["m-fav"]);
  const below = table(el).getBoundingClientRect().bottom + 40;
  expect(below).toBeLessThan(window.innerHeight);
  pointer(from, "pointermove", from, { clientY: below });
  await settle(el);
  expect(marked(el, "drop-gap-after")).toEqual([]);
  expect(marked(el, "dragging")).toEqual(["m-burger"]);
  pointer(from, "pointerup", from, { clientY: below });
  expect(moves).toEqual([]);
});

it("sends nothing for a drag whose member a refresh removed", async () => {
  const el = await mount();
  const moves = listen(el, "wt-member-move");
  const from = grip(el, "m-burger");
  pointer(from, "pointerdown");
  pointer(from, "pointermove", nameAt(el, "m-fav"), at(el, "m-fav", "bottom"));
  await settle(el);
  el.nodes = [drinksNode("m-drinks"), favourites()];
  await settle(el);
  expect(marked(el, "drop-gap-after")).toEqual([]);
  // Burger's grip has left the page, so the pointer's events now come from the row under it.
  expect(from.isConnected).toBe(false);
  pointer(nameAt(el, "m-fav"), "pointermove");
  await settle(el);
  expect([...marked(el, "drop-gap-after"), ...marked(el, "drop-gap-before")]).toEqual([]);
  pointer(nameAt(el, "m-fav"), "pointerup");
  expect(moves).toEqual([]);
});

it("sends nothing when released straight after a refresh removed the dragged member", async () => {
  const el = await mount();
  const moves = listen(el, "wt-member-move");
  const from = grip(el, "m-burger");
  pointer(from, "pointerdown");
  pointer(from, "pointermove", nameAt(el, "m-fav"), at(el, "m-fav", "bottom"));
  await settle(el);
  el.nodes = [drinksNode("m-drinks"), favourites()];
  await settle(el);
  pointer(nameAt(el, "m-fav"), "pointerup");
  expect(moves).toEqual([]);
});

it("starts no drag, and throws nothing, when a refresh removes a pressed member before it moves", async () => {
  const el = await mount();
  const moves = listen(el, "wt-member-move");
  const errors: string[] = [];
  const onError = (event: ErrorEvent) => {
    errors.push(event.message);
    event.preventDefault();
  };
  window.addEventListener("error", onError);
  try {
    pointer(grip(el, "m-burger"), "pointerdown");
    el.nodes = [drinksNode("m-drinks"), favourites()];
    await settle(el);
    pointer(nameAt(el, "m-fav"), "pointermove");
    await settle(el);
    expect(errors).toEqual([]);
    expect(document.body.style.cursor).not.toBe("grabbing");
    expect(ghost(el)).toBeNull();
    expect(marked(el, "dragging")).toEqual([]);
    pointer(nameAt(el, "m-fav"), "pointerup");
    expect(moves).toEqual([]);
  } finally {
    window.removeEventListener("error", onError);
  }
});

it("sends nothing when released after a refresh removed the sibling it would have moved beside", async () => {
  const el = await mount();
  const moves = listen(el, "wt-member-move");
  pointer(grip(el, "m-burger"), "pointerdown");
  pointer(grip(el, "m-burger"), "pointermove", nameAt(el, "m-fav"), at(el, "m-fav", "bottom"));
  await settle(el);
  expect(marked(el, "drop-gap-after")).toEqual(["m-fav"]);
  el.nodes = [productNode("m-burger", "p-burger"), drinksNode("m-drinks")];
  await settle(el);
  pointer(grip(el, "m-burger"), "pointerup", nameAt(el, "m-drinks"));
  await settle(el);
  expect(moves).toEqual([]);
  expect(document.body.style.cursor).not.toBe("grabbing");
  expect(shown(el)).toEqual(["m-burger", "m-drinks"]);
});

function popupOpen(el: MenuStructureTable, key: string): boolean {
  return inTable(el, `[data-test="actions-${CSS.escape(key)}"]`)!
    .shadowRoot!.querySelector("[popover]")!
    .matches(":popover-open");
}

async function openMenu(el: MenuStructureTable, key: string): Promise<void> {
  inTable<HTMLElementTagNameMap["wt-row-actions"]>(
    el,
    `[data-test="actions-${CSS.escape(key)}"]`,
  )!.show();
  await settle(el);
  expect(popupOpen(el, key), key).toBe(true);
}

it("closes a row's menu after an action is chosen, and the choice opens or closes no row", async () => {
  const el = await mount({ nodes: [...lunchNodes(), wines()] });
  await toggle(el, "m-drinks");
  const removes = listen(el, "wt-member-remove");
  const adds = listen(el, "wt-structure-add");

  await openMenu(el, "m-drinks/m-lemonade");
  item(el, "remove-m-drinks/m-lemonade").click();
  await settle(el);
  expect(popupOpen(el, "m-drinks/m-lemonade")).toBe(false);

  await openMenu(el, "included-wine");
  item(el, "remove-included-wine").click();
  await settle(el);
  expect(popupOpen(el, "included-wine")).toBe(false);
  expect(removes).toEqual([
    { path: ["m-drinks"], memberId: "m-lemonade" },
    { path: [], memberId: "included-wine" },
  ]);

  await openMenu(el, "m-drinks");
  item(el, "new-section-m-drinks").click();
  await settle(el);
  expect(popupOpen(el, "m-drinks")).toBe(false);
  expect(adds).toEqual([{ action: "new-section", path: ["m-drinks"] }]);
  expect(row(el, "m-drinks")!.getAttribute("aria-expanded")).toBe("true");
  expect(row(el, "included-wine")!.getAttribute("aria-expanded")).toBe("false");
});

describe("colour swatches", () => {
  const categories: CategorySummary[] = [
    { id: "c-drinks", name: "Drinks", parentId: null, color: "blue" },
    { id: "c-soft", name: "Soft drinks", parentId: "c-drinks", color: null },
  ];
  /** Lager has its own colour, Lemonade takes its category's parent's, and Burger has none. */
  const coloured: Product[] = [
    { ...product("p-lager", "Lager"), color: "red", categoryId: "c-soft" },
    { ...product("p-lemonade", "Lemonade"), categoryId: "c-soft" },
    product("p-burger", "Burger", "burger.webp"),
    product("p-rioja", "Rioja"),
  ];
  const paintedLunch = (): MenuStructureNode[] =>
    lunchNodes().map((node) =>
      node.memberId === "m-drinks" ? { ...node, color: "orange" } : node,
    );

  async function mountColoured(props: Partial<MenuStructureTable> = {}) {
    const el = await mount({ products: coloured, categories, nodes: paintedLunch(), ...props });
    el.style.setProperty("--wt-color-palette-orange", "rgb(170, 51, 0)");
    el.style.setProperty("--wt-color-palette-magenta", "rgb(122, 31, 61)");
    el.style.setProperty("--wt-color-palette-amber", "rgb(192, 160, 0)");
    return el;
  }
  const swatchOf = (el: MenuStructureTable, key: string) =>
    row(el, key)!.querySelector<HTMLElement>(`[data-test="color-${CSS.escape(key)}"]`)!;
  const chipOf = (el: MenuStructureTable, key: string) =>
    swatchOf(el, key).querySelector<HTMLElement>('[part~="color-swatch"]')!;
  function sentEvents(el: MenuStructureTable): unknown[] {
    const sent: unknown[] = [];
    for (const name of [
      "wt-product-color",
      "wt-member-edit",
      "wt-structure-edit",
      "wt-member-move",
    ])
      el.addEventListener(name, (event) => sent.push([name, (event as CustomEvent).detail]));
    return sent;
  }

  it("paints a product's own colour, else its category's, else draws it outlined", async () => {
    const el = await mountColoured();
    await toggle(el, "m-drinks");
    expect(getComputedStyle(chipOf(el, "m-drinks/m-lager")).backgroundColor).toBe(
      paletteFill(el.shadowRoot!, "red"),
    );
    expect(getComputedStyle(chipOf(el, "m-drinks/m-lemonade")).backgroundColor).toBe(
      paletteFill(el.shadowRoot!, "blue"),
    );
    expect(chipOf(el, "m-burger").part.contains("color-swatch")).toBe(true);
    expect(chipOf(el, "m-burger").part.contains("empty")).toBe(true);
    expect(getComputedStyle(chipOf(el, "m-burger")).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(chipOf(el, "m-burger")).borderTopWidth).toBe("1px");

    el.categories = [{ ...categories[0]!, color: "green" }, categories[1]!];
    await settle(el);
    expect(getComputedStyle(chipOf(el, "m-drinks/m-lemonade")).backgroundColor).toBe(
      paletteFill(el.shadowRoot!, "green"),
    );
  });

  it("paints the venue default on a product with nothing coloured above it, never on a missing product", async () => {
    const el = await mountColoured({ defaultColor: "grey" });
    await toggle(el, "m-drinks");
    // Burger has a photo, so its colour paints the ring around it.
    expect(chipOf(el, "m-burger").part.contains("empty")).toBe(false);
    expect(getComputedStyle(chipOf(el, "m-burger")).borderTopColor).toBe(
      paletteFill(el.shadowRoot!, "grey"),
    );
    expect(getComputedStyle(chipOf(el, "m-drinks/m-lemonade")).backgroundColor).toBe(
      paletteFill(el.shadowRoot!, "blue"),
    );

    el.products = coloured.filter((item) => item.id !== "p-burger");
    await settle(el);
    expect(chipOf(el, "m-burger").part.contains("empty")).toBe(true);
    expect(chipOf(el, "m-burger").hasAttribute("style")).toBe(false);
  });

  it("the swatch shows the folder's fixed colour while it is a folder", async () => {
    const ownColour: MenuStructureNode = { ...wines(), color: "magenta" };
    const fixed = (showAsFolder: boolean): MenuStructureNode => ({
      ...ownColour,
      folder: { showAsFolder, overrides: { color: "amber" } },
    });
    const el = await mountColoured({ nodes: [...paintedLunch(), fixed(true)] });
    expect(getComputedStyle(chipOf(el, "included-wine")).backgroundColor).toBe("rgb(192, 160, 0)");

    el.nodes = [...paintedLunch(), fixed(false)];
    await settle(el);
    expect(getComputedStyle(chipOf(el, "included-wine")).backgroundColor).toBe("rgb(122, 31, 61)");

    el.nodes = [...paintedLunch(), ownColour];
    await settle(el);
    expect(getComputedStyle(chipOf(el, "included-wine")).backgroundColor).toBe("rgb(122, 31, 61)");
  });

  it("keeps a malformed colour out of a product or section style attribute", async () => {
    const malformed = "#256bb1;position:fixed;inset:0";
    const el = await mountColoured({
      products: coloured.map((item) =>
        item.id === "p-burger" ? { ...item, color: malformed as never } : item,
      ),
      nodes: lunchNodes().map((node) =>
        node.memberId === "m-drinks" ? { ...node, color: malformed as never } : node,
      ),
    });
    for (const key of ["m-burger", "m-drinks"]) {
      const chip = chipOf(el, key);
      expect(getComputedStyle(chip).position, key).toBe("static");
      expect(getComputedStyle(chip).backgroundColor, key).toBe(
        key === "m-burger" ? "rgba(0, 0, 0, 0)" : "rgb(237, 245, 248)",
      );
      expect(chip.hasAttribute("style"), key).toBe(false);
      expect(chip.part.contains("color-swatch"), key).toBe(true);
      expect(chip.part.contains("empty"), key).toBe(true);
    }
  });

  it("draws product and section media before their names", async () => {
    const el = await mountColoured();
    const nameOf = (key: string) =>
      row(el, key)!.querySelector('[part~="name-stack"]')!.getBoundingClientRect();
    expect(swatchOf(el, "m-burger").getBoundingClientRect().right).toBeLessThanOrEqual(
      nameOf("m-burger").left,
    );
    expect(swatchOf(el, "m-drinks").getBoundingClientRect().right).toBeLessThanOrEqual(
      nameOf("m-drinks").left,
    );
  });

  it.each(
    [1280, 390].flatMap((width) => [true, false].map((reordering) => ({ width, reordering }))),
  )(
    "shows a folder or menu placeholder before each section or included menu name ($width px, reordering: $reordering)",
    async ({ width, reordering }) => {
      const before = { width: window.innerWidth, height: window.innerHeight };
      try {
        await page.viewport(width, 844);
        const red = { ...wines() };
        red.children = red.children!.map((child) =>
          child.memberId === "wine-red" ? { ...child, color: "magenta" } : child,
        );
        const el = await mountColoured({ reordering, nodes: [...paintedLunch(), red] });
        await toggle(el, "included-wine");
        for (const [key, part, icon] of [
          ["m-drinks", "swatch-button", "folder-outline"],
          ["included-wine", "swatch-box", "section-menu"],
          ["included-wine/wine-red", "swatch-box", "folder-outline"],
        ] as const) {
          const swatch = swatchOf(el, key);
          expect(swatch.getAttribute("part"), key).toBe(part);
          expect(
            swatch.querySelector('[part~="media-placeholder-icon"]')?.getAttribute("name"),
            key,
          ).toBe(icon);
          expect(swatch.closest('[part~="folder-frame"]'), key).not.toBeNull();
          const name = row(el, key)!.querySelector('[part~="name-stack"]')!.getBoundingClientRect();
          expect(swatch.getBoundingClientRect().right, key).toBeLessThanOrEqual(name.left);
        }
        if (width === 1280) {
          const nameLeft = (key: string) => {
            const text = document.createRange();
            text.selectNodeContents(row(el, key)!.querySelector('[data-test="name"]')!);
            return text.getBoundingClientRect().left;
          };
          expect(nameLeft("m-drinks")).toBeCloseTo(nameLeft("m-burger"), 0);
        }
      } finally {
        await page.viewport(before.width, before.height);
      }
    },
  );

  /** Records whether the widget's own handlers cancelled each click on `link`, then cancels it so
   * the test page never navigates. Registered after render, so it runs after the widget's handler. */
  function clicksOn(link: HTMLElement): boolean[] {
    const prevented: boolean[] = [];
    link.addEventListener("click", (event) => {
      prevented.push(event.defaultPrevented);
      event.preventDefault();
    });
    return prevented;
  }

  it("makes a product's swatch a link to its Edit at the photo, toggling no row and starting no drag", async () => {
    const el = await mountColoured();
    await toggle(el, "m-drinks");
    const sent = sentEvents(el);
    const swatch = swatchOf(el, "m-drinks/m-lemonade");
    expect(swatch.tagName).toBe("A");
    expect(swatch.getAttribute("href")).toBe("/products/product/p-lemonade?field=image");
    expect(swatch.getAttribute("aria-label")).toBe(
      t("product.edit_named").replace("{name}", "Lemonade"),
    );
    expect(swatch.querySelector("wt-row-actions, button")).toBeNull();
    const reachedRow: Event[] = [];
    row(el, "m-drinks/m-lemonade")!.addEventListener("click", (event) => reachedRow.push(event));
    const prevented = clicksOn(swatch);
    await userEvent.click(swatch);
    await settle(el);
    expect(prevented).toEqual([false]);
    expect(reachedRow).toEqual([]);
    expect(sent).toEqual([]);
    expect(row(el, "m-drinks")!.getAttribute("aria-expanded")).toBe("true");

    pointer(swatch, "pointerdown");
    pointer(swatch, "pointermove", nameAt(el, "m-fav"));
    pointer(swatch, "pointerup", nameAt(el, "m-fav"));
    await settle(el);
    expect(ghost(el)).toBeNull();
    expect(sent).toEqual([]);
  });

  it("paints a section's own colour, and its swatch asks for the section's Edit without opening or closing it", async () => {
    const el = await mountColoured();
    const sent = sentEvents(el);
    expect(getComputedStyle(chipOf(el, "m-drinks")).backgroundColor).toBe("rgb(170, 51, 0)");
    expect(chipOf(el, "m-fav").part.contains("empty")).toBe(true);
    expect(chipOf(el, "m-fav").querySelector('wt-icon[name="folder-outline"]')).not.toBeNull();
    const swatch = swatchOf(el, "m-drinks");
    expect(swatch.tagName).toBe("BUTTON");
    expect(swatch.getAttribute("aria-label")).toBe(
      t("folders.edit_color").replace("{name}", "Drinks"),
    );
    const edits = listen(el, "wt-member-edit");
    item(el, "edit-m-drinks").click();
    expect(edits).toEqual([{ sectionId: "s-drinks", path: ["m-drinks"] }]);
    sent.length = 0;

    await userEvent.click(swatch);
    await settle(el);
    expect(row(el, "m-drinks")!.getAttribute("aria-expanded")).toBe("false");
    expect(sent).toEqual([
      ["wt-member-edit", { sectionId: "s-drinks", path: ["m-drinks"], swatch: true }],
    ]);
    await toggle(el, "m-drinks");
    sent.length = 0;
    await userEvent.click(swatchOf(el, "m-drinks"));
    await settle(el);
    expect(row(el, "m-drinks")!.getAttribute("aria-expanded")).toBe("true");
    expect(sent).toEqual([
      ["wt-member-edit", { sectionId: "s-drinks", path: ["m-drinks"], swatch: true }],
    ]);
  });

  it("keeps a saved section's swatch and Edit as links while the row still toggles", async () => {
    const href = "/menus/menu/menu-lunch/view/structure/edit-section/s-drinks";
    const el = await mountColoured({
      reordering: true,
      sectionEditHref: (id) => (id === "s-drinks" ? href : null),
    });
    const swatch = swatchOf(el, "m-drinks");
    const edit = item(el, "edit-m-drinks");
    for (const link of [swatch, edit]) {
      expect(link.tagName).toBe("A");
      expect(link.getAttribute("href")).toBe(href);
      expect(link.getAttribute("draggable")).toBe("false");
    }
    const edits = listen(el, "wt-member-edit");
    const { left, top, width, height } = swatch.getBoundingClientRect();
    const frame = window.frameElement!.getBoundingClientRect();
    const scale = frame.width / innerWidth;
    const x = frame.left + (left + width / 2) * scale;
    const y = frame.top + (top + height / 2) * scale;
    const mouse = cdp();
    await mouse.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x,
      y,
      button: "left",
      clickCount: 1,
    });
    await mouse.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + 7, y, buttons: 1 });
    await mouse.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: x + 7,
      y,
      button: "left",
      clickCount: 1,
    });
    expect(edits).toEqual([{ sectionId: "s-drinks", path: ["m-drinks"], swatch: true }]);
    expect(row(el, "m-drinks")!.getAttribute("aria-expanded")).toBe("false");
    await toggle(el, "m-drinks");
    expect(row(el, "m-drinks")!.getAttribute("aria-expanded")).toBe("true");
    expect(row(el, "m-drinks")!.querySelector('[part~="drag-grip"]')).not.toBeNull();

    el.busy = true;
    await settle(el);
    for (const link of [swatchOf(el, "m-drinks"), item(el, "edit-m-drinks")]) {
      expect(link.getAttribute("aria-disabled")).toBe("true");
      const prevented = clicksOn(link);
      link.click();
      expect(prevented).toEqual([true]);
      const middle = new MouseEvent("auxclick", {
        button: 1,
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      link.dispatchEvent(middle);
      expect(middle.defaultPrevented).toBe(true);
    }
    expect(edits).toHaveLength(1);
  });

  it("draws the swatches inside an included menu as colour alone, not as buttons", async () => {
    const red = { ...wines() };
    red.children = red.children!.map((child) =>
      child.memberId === "wine-red" ? { ...child, color: "magenta" } : child,
    );
    const el = await mountColoured({
      nodes: [...paintedLunch(), red],
      products: coloured.map((each) =>
        each.id === "p-rioja" ? { ...each, color: "purple" } : each,
      ),
    });
    await toggle(el, "included-wine");
    await toggle(el, "included-wine/wine-red");
    const sent = sentEvents(el);
    for (const [key, colour] of [
      ["included-wine", "rgb(237, 245, 248)"],
      ["included-wine/wine-red", "rgb(122, 31, 61)"],
      ["included-wine/wine-red/wine-rioja", paletteFill(el.shadowRoot!, "purple")],
    ] as const) {
      const swatch = swatchOf(el, key);
      expect(swatch.tagName, key).not.toBe("BUTTON");
      expect(swatch.tagName, key).not.toBe("A");
      expect(swatch.querySelector("button, a"), key).toBeNull();
      expect(getComputedStyle(chipOf(el, key)).backgroundColor, key).toBe(colour);
      swatch.click();
    }
    await settle(el);
    expect(sent).toEqual([]);
  });

  it("draws a product it has no record of as an outlined box, not a button", async () => {
    const el = await mountColoured({
      nodes: [productNode("m-gone", "p-gone"), ...paintedLunch()],
    });
    const sent = sentEvents(el);
    const swatch = swatchOf(el, "m-gone");
    expect(swatch.tagName).not.toBe("BUTTON");
    expect(swatch.tagName).not.toBe("A");
    expect(swatch.querySelector("button, a")).toBeNull();
    expect(chipOf(el, "m-gone").part.contains("color-swatch")).toBe(true);
    expect(chipOf(el, "m-gone").part.contains("empty")).toBe(true);
    swatch.click();
    expect(sent).toEqual([]);
  });

  it("disables the swatches while busy, and a click on one sends nothing", async () => {
    const el = await mountColoured({ busy: true });
    const sent = sentEvents(el);
    const section = swatchOf(el, "m-drinks") as HTMLButtonElement;
    expect(section.disabled).toBe(true);
    section.click();
    const product = swatchOf(el, "m-burger");
    expect(product.tagName).toBe("A");
    expect(product.getAttribute("aria-disabled")).toBe("true");
    const prevented = clicksOn(product);
    product.click();
    expect(prevented).toEqual([true]);
    expect(sent).toEqual([]);
  });

  it("dims a busy product swatch the way it dims a busy section swatch", async () => {
    const el = await mountColoured({ busy: true });
    const section = getComputedStyle(swatchOf(el, "m-drinks"));
    const product = getComputedStyle(swatchOf(el, "m-burger"));
    expect(Number(section.opacity)).toBeLessThan(1);
    expect(product.opacity).toBe(section.opacity);
    expect(product.cursor).toBe("default");
    el.busy = false;
    await settle(el);
    expect(getComputedStyle(swatchOf(el, "m-burger")).opacity).toBe("1");
    expect(getComputedStyle(swatchOf(el, "m-burger")).cursor).toBe("pointer");
  });
});

describe("without the Device Home Page", () => {
  /** What the table used to draw as its first row: a host still handing it over is ignored. */
  const handedHome: MenuHome = {
    homeSectionId: "s-home",
    shortcuts: [
      {
        memberId: "t-burger",
        position: 0,
        ref: { kind: "product", productId: "p-burger" },
        missingName: null,
        name: "Burger",
        reachable: true,
      },
    ],
    order: "home_first",
  };

  it("draws the menu's members as the top-level rows, even when a home is handed to it", async () => {
    const el = await mount();
    Object.assign(el, { home: handedHome });
    await settle(el);
    expect(drawn(el)).toEqual(["root", "m-burger", "m-drinks", "m-fav"]);
    for (const key of ["m-burger", "m-drinks", "m-fav"])
      expect(row(el, key)!.getAttribute("aria-level"), key).toBe("2");
  });

  it("offers no shortcut add on any row", async () => {
    const el = await mount();
    Object.assign(el, { home: handedHome });
    await settle(el);
    await toggle(el, "m-drinks");
    await toggle(el, "m-fav");
    const adds = all(el, '[data-test*="shortcut"]').map((node) => node.dataset.test);
    expect(adds).toEqual([]);
  });
});

it.each([1280, 440, 390])(
  "shows equal, visible section placeholders and product photos at %i px",
  async (width) => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(width, 844);
      const el = await mount({ reordering: false });
      el.style.width = `${width}px`;
      await vi.waitFor(() => expect(table(el).hasAttribute("narrow")).toBe(width <= 440));
      const section = row(el, "m-drinks")!.querySelector('[part~="thumb-placeholder"]')!;
      const photo = row(el, "m-burger")!.querySelector('[part~="thumb-frame"]')!;
      const placeholderBox = section.getBoundingClientRect();
      const photoBox = photo.getBoundingClientRect();
      const expected = width <= 440 ? 30 : 36;
      expect(Math.abs(placeholderBox.width - expected)).toBeLessThanOrEqual(4);
      expect(placeholderBox.height).toBe(placeholderBox.width);
      expect(photoBox.width).toBe(placeholderBox.width);
      expect(photoBox.height).toBe(placeholderBox.height);
    } finally {
      await page.viewport(before.width, before.height);
    }
  },
);

it.each([390, 1280])(
  "aligns Structure grips in the first column at every depth at %s px",
  async (width) => {
    await page.viewport(width, 844);
    const el = await mountDeep();
    const grips = all<HTMLElement>(el, '[part~="drag-grip"]');
    expect(grips.length).toBeGreaterThan(3);
    for (const grip of grips) {
      expect(grip.getBoundingClientRect().left).toBeCloseTo(
        grips[0]!.getBoundingClientRect().left,
        0,
      );
      expect(grip.closest("td")).toBe(grip.closest("tr")!.querySelector("td"));
    }
  },
);

it("shows menu and section photos in Structure and follows the included folder's image setting", async () => {
  const sectionImage = "a".repeat(64) + ".webp";
  const menuImage = "b".repeat(64) + ".webp";
  const folderImage = "c".repeat(64) + ".webp";
  const rootImage = "d".repeat(64) + ".webp";
  const nativeFetch = window.fetch.bind(window);
  const fetch = vi.spyOn(window, "fetch").mockImplementation(async (input, options) => {
    const url = new URL(String(input), location.origin);
    if (url.pathname !== "/media/presentations") return nativeFetch(input, options);
    const references = url.searchParams.get("references")!.split(",");
    return Response.json({
      images: Object.fromEntries(
        references.map((image) => [
          image,
          {
            id: image,
            revision: 1,
            source: `/media/${image}`,
            square: `/media/square/${image}`,
            till: `/media/till/${image}`,
            display: `/media/display/${image}`,
          },
        ]),
      ),
    });
  });
  onTestFinished(() => {
    fetch.mockRestore();
  });
  const section: MenuStructureNode = {
    ...drinksNode("m-drinks"),
    image: sectionImage,
    color: "orange",
  };
  const included: MenuStructureNode = { ...wines(), image: menuImage, color: "magenta" };
  const el = await mount({
    nodes: [section, included],
    menuImage: rootImage,
    menuColor: "teal",
  });
  el.style.setProperty("--wt-color-palette-teal", "rgb(170, 187, 204)");
  el.style.setProperty("--wt-color-palette-orange", "rgb(170, 51, 0)");
  el.style.setProperty("--wt-color-palette-magenta", "rgb(122, 31, 61)");
  const photoOf = (key: string) => row(el, key)!.querySelector<HTMLImageElement>("img");

  await expect.poll(() => photoOf("root")?.getAttribute("src")).toBe(`/media/square/${rootImage}`);
  const rootFrame = photoOf("root")!.closest('[part~="thumb-frame"]')!;
  expect(getComputedStyle(rootFrame).borderTopColor).toBe("rgb(170, 187, 204)");
  expect(photoOf("root")!.closest("button, a")).toBeNull();

  await expect
    .poll(() => photoOf("m-drinks")?.getAttribute("src"))
    .toBe(`/media/square/${sectionImage}`);
  await expect
    .poll(() => photoOf("included-wine")?.getAttribute("src"))
    .toBe(`/media/square/${menuImage}`);
  const sectionPhoto = photoOf("m-drinks")!;
  expect(sectionPhoto.alt).toBe("");
  expect(sectionPhoto.getBoundingClientRect().width).toBeGreaterThan(0);
  expect(sectionPhoto.closest("button")?.getAttribute("aria-label")).toBe("Edit Drinks");
  const frame = sectionPhoto.closest('[part~="thumb-frame"]')!;
  expect(getComputedStyle(frame).borderTopColor).toBe("rgb(170, 51, 0)");
  const edits = listen(el, "wt-member-edit");
  await userEvent.click(sectionPhoto);
  expect(edits).toEqual([{ sectionId: "s-drinks", path: ["m-drinks"], swatch: true }]);
  expect(photoOf("included-wine")!.closest("button")).toBeNull();

  el.nodes = [
    section,
    { ...included, folder: { showAsFolder: true, overrides: { image: folderImage } } },
  ];
  await settle(el);
  await expect
    .poll(() => photoOf("included-wine")?.getAttribute("src"))
    .toBe(`/media/square/${folderImage}`);

  el.nodes = [section, { ...included, folder: { showAsFolder: true, overrides: { image: null } } }];
  await settle(el);
  expect(photoOf("included-wine")).toBeNull();
  const swatch = row(el, "included-wine")!.querySelector('[part~="color-swatch"]')!;
  expect(getComputedStyle(swatch).backgroundColor).toBe("rgb(122, 31, 61)");
});

describe("Structure product media", () => {
  it("distinguishes product and set menu placeholders from one another", async () => {
    const el = await mount({
      menus: [
        { id: "daily", name: "Daily menu", active: true, kind: "set_menu", setPrice: "14.00" },
      ],
      nodes: [
        productNode("m-lager", "p-lager"),
        { memberId: "m-daily", ref: { kind: "set_menu", menuId: "daily" } },
      ],
    });
    const icon = (key: string) =>
      row(el, key)!.querySelector('[part~="media-placeholder-icon"]')?.getAttribute("name");

    expect(icon("m-daily")).toBe("prep-station");
    expect(icon("m-lager")).toBe("cutlery");
    expect(notesOf(el, "m-daily")).toEqual([t("menus.set_menu_kind")]);
  });

  it("uses a leading inherited photo ring and links to the product editor's photo field", async () => {
    const el = await mount({
      products: [{ ...products[2]!, categoryId: "c1" }],
      categories: [{ id: "c1", parentId: null, name: "Food", color: "blue" }],
    });
    const media = row(el, "m-burger")!.querySelector<HTMLAnchorElement>(
      '[data-test="color-m-burger"]',
    );
    expect(media).not.toBeNull();
    expect(media!.tagName).toBe("A");
    const frame = media!.querySelector<HTMLElement>('[data-test="thumb"]')!;
    expect(getComputedStyle(frame).borderTopColor).toBe(paletteFill(el.shadowRoot!, "blue"));
    expect(parseFloat(getComputedStyle(frame).borderTopWidth)).toBeGreaterThan(1);
    expect(media!.getAttribute("href")).toBe("/products/product/p-burger?field=image");
    media!.focus();
    expect(table(el).shadowRoot!.activeElement).toBe(media);
  });
});

describe("a product row's availability and Edit product", () => {
  const flagged: Product[] = products.map((item) =>
    item.id === "p-lemonade" ? { ...item, available: false } : item,
  );
  const badge = (el: MenuStructureTable, key: string) =>
    row(el, key)!.querySelector('[part~="structure-unavailable"]');

  it("shows the Sold out badge by the product's own flag and counts unavailable dishes in closed sections", async () => {
    const el = await mount({ products: flagged });
    expect(notesOf(el, "m-drinks")).toEqual(["2 products · 1 sold out"]);
    await toggle(el, "m-drinks");
    expect(badge(el, "m-drinks/m-lemonade")?.textContent).toBe(t("product.unavailable_badge"));
    for (const key of ["m-burger", "m-drinks/m-lager", "m-drinks", "m-drinks/m-beer"])
      expect(badge(el, key), key).toBeNull();
  });

  it("draws the Sold out badge with a danger-coloured outline", async () => {
    const el = await mount({ products: flagged });
    el.style.setProperty("--wt-color-danger", "rgb(91, 30, 30)");
    await toggle(el, "m-drinks");
    const style = getComputedStyle(badge(el, "m-drinks/m-lemonade")!);
    expect(style.color).toBe("rgb(91, 30, 30)");
    expect(style.borderTopColor).toBe("rgb(91, 30, 30)");
    expect(style.borderTopWidth).toBe("1px");
  });

  it("shows Sold out and only Edit product for an included menu's unavailable dish", async () => {
    const el = await mount({
      nodes: [...lunchNodes(), wines()],
      reordering: true,
      editProductsInPlace: true,
      productEditHref: (id) => `/menus/menu/menu-lunch/view/structure/edit-product/${id}`,
      products: products.map((item) =>
        item.id === "p-lager" ? { ...item, available: false } : item,
      ),
    });
    expect(notesOf(el, "included-wine")).toEqual(["Shown as a folder", "2 products · 1 sold out"]);
    await toggle(el, "included-wine");
    const key = "included-wine/wine-lager";
    expect(badge(el, key)?.textContent).toBe(t("product.unavailable_badge"));
    expect(menuItems(el, key)).toEqual([`edit-product-${key}`]);
    const edits = listen(el, "wt-edit-product");
    inTable<HTMLElementTagNameMap["wt-row-actions"]>(el, `[data-test="actions-${key}"]`)!.show();
    const link = item(el, `edit-product-${key}`);
    expect(link.getAttribute("href")).toMatch(/\/edit-product\/p-lager$/);
    expect(link.draggable).toBe(true);
    await userEvent.dragAndDrop(link, link, {
      sourcePosition: { x: 8, y: 12 },
      targetPosition: { x: 10, y: 12 },
    });
    expect(edits).toEqual([{ productId: "p-lager", path: ["included-wine", "wine-lager"] }]);
  });

  it("shows no availability badge for a product the list does not hold", async () => {
    const el = await mount({ nodes: [productNode("m-ghost", "p-ghost")] });
    expect(badge(el, "m-ghost")).toBeNull();
  });

  it("offers Edit product first in a product row's ⋮, and opens that product by click", async () => {
    const el = await mount();
    expect(menuItems(el, "m-burger")).toEqual(["edit-product-m-burger", "remove-m-burger"]);
    const link = item(el, "edit-product-m-burger");
    expect(link.tagName).toBe("A");
    expect(link.textContent!.trim()).toBe(t("product.edit"));
    expect(link.getAttribute("href")).toBe("/products/product/p-burger");
    await toggle(el, "m-drinks");
    expect(menuItems(el, "m-drinks/m-lemonade")).toEqual([
      "edit-product-m-drinks/m-lemonade",
      "remove-m-drinks/m-lemonade",
    ]);
    expect(item(el, "edit-product-m-drinks/m-lemonade").getAttribute("href")).toBe(
      "/products/product/p-lemonade",
    );

    const heard = vi.fn();
    el.addEventListener("wt-edit-product", (event) => heard((event as CustomEvent).detail));
    const plain = new MouseEvent("click", {
      bubbles: true,
      composed: true,
      cancelable: true,
      button: 0,
    });
    link.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(true);
    expect(heard).toHaveBeenCalledExactlyOnceWith({ productId: "p-burger", path: ["m-burger"] });
    // Stop the browser following it inside the test page.
    link.addEventListener("click", (event) => event.preventDefault(), { once: true });
    link.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        composed: true,
        cancelable: true,
        button: 0,
        metaKey: true,
      }),
    );
    expect(heard).toHaveBeenCalledOnce();
  });

  it("opens a product row's Edit product by keyboard", async () => {
    const el = await mount();
    const heard = vi.fn();
    el.addEventListener("wt-edit-product", (event) => heard((event as CustomEvent).detail));
    const menu = inTable(el, '[data-test="actions-m-burger"]')!;
    menu.shadowRoot!.querySelector<HTMLButtonElement>("button")!.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(popupOpen(el, "m-burger")).toBe(true));
    await userEvent.keyboard("{Tab}");
    expect(item(el, "edit-product-m-burger").matches(":focus")).toBe(true);
    await userEvent.keyboard("{Enter}");
    expect(heard).toHaveBeenCalledExactlyOnceWith({ productId: "p-burger", path: ["m-burger"] });
  });

  it("opens a Structure product link after a small pointer movement", async () => {
    const destination = "/menus/menu/menu-lunch/view/structure/edit-product/p-burger";
    const el = await mount({ editProductsInPlace: true, productEditHref: () => destination });
    const edits = listen(el, "wt-edit-product");
    inTable<HTMLElementTagNameMap["wt-row-actions"]>(el, '[data-test="actions-m-burger"]')!.show();
    const link = item(el, "edit-product-m-burger");
    expect(link.getAttribute("href")).toBe(destination);
    expect(link.draggable).toBe(false);
    const { left, top, width, height } = link.getBoundingClientRect();
    const frame = window.frameElement!.getBoundingClientRect();
    const scale = frame.width / innerWidth;
    const x = frame.left + (left + width / 2) * scale;
    const y = frame.top + (top + height / 2) * scale;
    const mouse = cdp();
    await mouse.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x,
      y,
      button: "left",
      clickCount: 1,
    });
    await mouse.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + 7, y, buttons: 1 });
    await mouse.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: x + 7,
      y,
      button: "left",
      clickCount: 1,
    });
    expect(edits).toEqual([{ productId: "p-burger", path: ["m-burger"] }]);
  });

  it("offers no Edit product for a product the list does not hold, and keeps it while busy", async () => {
    const el = await mount({
      nodes: [productNode("m-ghost", "p-ghost"), productNode("m-burger", "p-burger")],
      busy: true,
    });
    expect(menuItems(el, "m-ghost")).toEqual(["remove-m-ghost"]);
    const heard = vi.fn();
    el.addEventListener("wt-edit-product", (event) => heard((event as CustomEvent).detail));
    const plain = new MouseEvent("click", { bubbles: true, composed: true, cancelable: true });
    item(el, "edit-product-m-burger").dispatchEvent(plain);
    expect(heard).toHaveBeenCalledExactlyOnceWith({ productId: "p-burger", path: ["m-burger"] });
  });
});

async function edgeMenu(up = false, fits = false) {
  const el = await mount({
    nodes: Array.from({ length: fits ? 1 : 35 }, (_, i) => productNode(`edge-${i}`, "p-burger")),
    reordering: true,
  });
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;top:100px;left:40px;width:800px;height:300px;overflow:auto";
  el.parentElement!.append(box);
  box.append(el);
  await settle(el);
  const key = up ? "edge-30" : "edge-0";
  const from = grip(el, key);
  if (up) box.scrollTop = from.getBoundingClientRect().top - box.getBoundingClientRect().top - 100;
  const bounds = box.getBoundingClientRect();
  const x = nameAt(el, key).getBoundingClientRect().left + 12;
  const y = up ? bounds.top + 8 : bounds.bottom - 8;
  const send = (type: string, at = y) => pointer(from, type, from, { clientX: x, clientY: at });
  const pending = new Set<number>();
  const request = window.requestAnimationFrame.bind(window);
  const cancel = window.cancelAnimationFrame.bind(window);
  const requested = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    const id = request((time) => {
      pending.delete(id);
      callback(time);
    });
    pending.add(id);
    return id;
  });
  const cancelled = vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
    pending.delete(id);
    cancel(id);
  });
  const restoreFrames = () => {
    requested.mockRestore();
    cancelled.mockRestore();
  };
  const initial = box.scrollTop;
  send("pointerdown", from.getBoundingClientRect().top + 8);
  send("pointermove");
  return {
    el,
    box,
    bounds,
    send,
    initial,
    pending,
    restoreFrames,
    moves: listen(el, "wt-member-move"),
  };
}

it.each([false, true])(
  "edge scroll moves a stationary menu drag to a newly revealed sibling (up: %s)",
  async (up) => {
    const { el, box, send, initial, moves, pending, restoreFrames } = await edgeMenu(up);
    try {
      for (let frame = 0; frame < 40; frame++) await new Promise(requestAnimationFrame);
      expect(up ? initial - box.scrollTop : box.scrollTop).toBeGreaterThan(350);

      await expect
        .poll(
          () =>
            Number(
              all<HTMLElement>(el, '[part~="drop-gap-after"], [part~="drop-gap-before"]')[0]
                ?.closest("tr")
                ?.dataset.rowKey?.slice(5),
            ),
          { timeout: 4000 },
        )
        [up ? "toBeLessThan" : "toBeGreaterThan"](up ? 27 : 4);
      const target = all<HTMLElement>(
        el,
        '[part~="drop-gap-after"], [part~="drop-gap-before"]',
      )[0].closest("tr")!.dataset.rowKey!;
      expect(pending.size).toBe(1);
      send("pointerup");
      expect(pending.size).toBe(0);
      expect(moves).toEqual([
        { path: [], memberId: up ? "edge-30" : "edge-0", to: Number(target.slice(5)) },
      ]);
      await settle(el);
      await new Promise(requestAnimationFrame);
      const ended = box.scrollTop;
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
      expect(box.scrollTop).toBe(ended);
    } finally {
      send("pointercancel");
      document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1 }));
      await new Promise(requestAnimationFrame);
      restoreFrames();
    }
  },
  15000,
);

it.each(["leave", "cancel", "Escape", "disconnect", "fits"])(
  "edge scroll menu drag stops on %s",
  async (end) => {
    const { el, box, bounds, send, moves, pending, restoreFrames } = await edgeMenu(
      false,
      end === "fits",
    );
    try {
      if (end === "fits") {
        expect(box.scrollHeight).toBeLessThanOrEqual(box.clientHeight);
        expect(pending.size).toBe(0);
      } else {
        await expect.poll(() => box.scrollTop, { timeout: 4000 }).toBeGreaterThan(100);
        expect(pending.size).toBe(1);
      }
      if (end === "leave") send("pointermove", bounds.top + bounds.height / 2);
      else if (end === "cancel") send("pointercancel");
      else if (end === "Escape")
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      else if (end === "disconnect") el.remove();
      expect(pending.size).toBe(0);
      await settle(el);
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
      const ended = box.scrollTop;
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
      expect(box.scrollTop).toBe(ended);
      expect(moves).toEqual([]);
    } finally {
      send("pointercancel");
      document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1 }));
      await new Promise(requestAnimationFrame);
      restoreFrames();
    }
  },
);

it("marks the held menu source even when the first move stays over that source", async () => {
  const el = await mount({ reordering: true });
  const from = grip(el, "m-burger");
  pointer(from, "pointerdown");
  const box = from.getBoundingClientRect();
  pointer(from, "pointermove", from, { clientX: box.left + 20 });
  try {
    expect(row(el, "m-burger")!.part.contains("dragging")).toBe(true);
  } finally {
    pointer(from, "pointercancel");
  }
});

it.each([300, 301.5])(
  "releases on the final menu sibling after edge scrolling stops (%s px)",
  async (height) => {
    const { el, box, send, moves, pending, restoreFrames } = await edgeMenu();
    try {
      box.style.height = `${height}px`;
      box.scrollTop = box.scrollHeight - box.clientHeight - 150;
      send("pointermove");
      await expect.poll(() => pending.size, { timeout: 4000 }).toBe(0);
      expect(box.scrollTop).toBe(box.scrollHeight - box.clientHeight);
      expect(marked(el, "drop-gap-after")).toEqual(["edge-34"]);
      send("pointerup");
      expect(moves).toEqual([{ path: [], memberId: "edge-0", to: 34 }]);
      expect(pending.size).toBe(0);
    } finally {
      send("pointercancel");
      restoreFrames();
    }
  },
);

it("releases on the menu sibling under the pointer after leaving the edge", async () => {
  const { el, box, bounds, send, moves, pending, restoreFrames } = await edgeMenu();
  try {
    await expect.poll(() => box.scrollTop, { timeout: 4000 }).toBeGreaterThan(100);
    const target = nameAt(el, "edge-12");
    box.scrollTop += target.getBoundingClientRect().top - bounds.top - 120;
    const targetBox = target.getBoundingClientRect();
    send("pointermove", targetBox.top + targetBox.height / 2);
    expect(pending.size).toBe(0);
    expect(marked(el, "drop-gap-after")).toEqual(["edge-12"]);
    send("pointerup");
    expect(moves).toEqual([{ path: [], memberId: "edge-0", to: 12 }]);
    expect(pending.size).toBe(0);
  } finally {
    send("pointercancel");
    restoreFrames();
  }
});

describe("A461 Structure search", () => {
  it("A461 Structure flattens own matches and names each placement", async () => {
    const coffee: MenuStructureNode = {
      memberId: "m-coffee",
      ref: { kind: "section", sectionId: "s-coffee" },
      internalName: "Coffee",
      names: { en: "Customer coffee" },
      ownerMenuId: "menu-lunch",
      children: [productNode("m-iced", "iced"), productNode("m-ice", "ice")],
    };
    const el = await mount({
      selecting: true,
      products: [
        product("iced", "Iced coffee"),
        product("cake", "Coffee cake"),
        product("ice", "Add ice"),
      ],
      nodes: [
        { ...drinksNode("m-drinks"), children: [coffee] },
        { ...favourites(), internalName: "Desserts", children: [productNode("m-cake", "cake")] },
      ],
      search: "coffee",
    });
    expect(drawn(el)).toEqual(["m-drinks/m-coffee", "m-fav/m-cake", "m-drinks/m-coffee/m-iced"]);
    expect(all(el, "tr[data-row-key]").map((row) => row.getAttribute("aria-level"))).toEqual([
      "1",
      "1",
      "1",
    ]);
    expect(all(el, '[part~="search-path"]').map((span) => span.textContent)).toEqual([
      "Drinks",
      "Desserts",
      "Drinks › Coffee",
    ]);
    expect(row(el, "m-drinks/m-coffee")!.getAttribute("aria-expanded")).toBe("false");
    await toggle(el, "m-drinks/m-coffee");
    expect(drawn(el)).toEqual([
      "m-drinks/m-coffee",
      "m-drinks/m-coffee/m-iced",
      "m-drinks/m-coffee/m-ice",
      "m-fav/m-cake",
      "m-drinks/m-coffee/m-iced",
    ]);
    expect(all(el, 'tr[data-row-key="m-drinks/m-coffee/m-iced"]')).toHaveLength(2);
    expect(row(el, "m-drinks/m-coffee/m-iced")!.getAttribute("aria-level")).toBe("2");

    el.nodes = [
      { ...drinksNode("m-drinks"), children: [coffee] },
      { ...favourites(), internalName: "Desserts", children: [{ ...coffee, memberId: "copy" }] },
    ];
    el.search = "iced";
    await settle(el);
    expect(drawn(el)).toEqual(["m-drinks/m-coffee/m-iced", "m-fav/copy/m-iced"]);
    expect(all(el, '[part~="search-path"]').map((span) => span.textContent)).toEqual([
      "Drinks › Coffee",
      "Desserts › Coffee",
    ]);
  });

  it("A461 Structure read-only included results have their own path", async () => {
    const el = await mount({ nodes: [wines()], selecting: true, search: "rioja" });
    expect(drawn(el)).toEqual(["included-wine/wine-red/wine-rioja"]);
    const found = row(el, "included-wine/wine-red/wine-rioja")!;
    expect(found.querySelector('[part~="search-path"]')!.textContent).toBe(
      `${menuLabel("Wines")} › Red wines`,
    );
    expect(found.querySelector('[part~="read-only"]')).not.toBeNull();
    expect(found.querySelector('td.select input[type="checkbox"]')).toBeNull();
    expect(menuItems(el, "included-wine/wine-red/wine-rioja")).toEqual([
      "edit-product-included-wine/wine-red/wine-rioja",
    ]);
  });

  it("A461 Structure search expansion does not replace current path", async () => {
    const current = ["m-drinks", "m-beer"];
    const el = await mount({ current });
    const changes = listen(el, "wt-structure-edit");
    el.search = "drinks";
    await settle(el);
    expect(row(el, "m-drinks")!.getAttribute("aria-expanded")).toBe("false");
    await toggle(el, "m-drinks");
    await toggle(el, "m-drinks");
    el.search = "beer";
    await settle(el);
    await toggle(el, "m-drinks/m-beer");
    await toggle(el, "m-drinks/m-beer");
    expect(changes).toEqual([]);
    expect(el.current).toEqual(current);
    el.search = "";
    await settle(el);
    expect(drawn(el)).toEqual([
      "root",
      "m-burger",
      "m-drinks",
      "m-drinks/m-lager",
      "m-drinks/m-beer",
      "m-drinks/m-lemonade",
      "m-fav",
    ]);
    expect(table(el).isExpanded("m-drinks")).toBe(true);
    expect(table(el).isExpanded("m-drinks/m-beer")).toBe(false);
    expect(changes).toEqual([{ path: ["m-drinks"] }]);
  });

  it("A461 Structure availability narrows flat matches and expanded contents", async () => {
    const el = await mount({
      selecting: true,
      products: products.map((p) => (p.id === "p-lemonade" ? { ...p, available: false } : p)),
      search: "drinks",
    });
    const choice = inTable(el, 'wt-combobox[data-filter="available"]')!;
    await chooseOption(choice, "yes");
    await settle(el);
    expect(drawn(el)).toEqual([]);
    el.search = "lager";
    await settle(el);
    expect(drawn(el)).toEqual([
      "m-drinks/m-lager",
      "m-drinks/m-beer/m-lager-2",
      "m-fav/m-fav-drinks/m-lager",
      "m-fav/m-fav-drinks/m-beer/m-lager-2",
    ]);
    expect(all(el, "tr[data-row-key]").every((row) => row.getAttribute("aria-level") === "1")).toBe(
      true,
    );
    expect(all(el, 'td.select input[type="checkbox"]')).toHaveLength(4);
  });
});

describe("search and the Available filter", () => {
  async function search(el: MenuStructureTable, term: string): Promise<void> {
    el.search = term;
    await settle(el);
  }

  async function chooseAvailable(el: MenuStructureTable, value: string): Promise<void> {
    const select = inTable(el, 'wt-combobox[data-filter="available"]')!;
    await chooseOption(select, value);
    await settle(el);
  }

  it("keeps its rows and columns through a typed search, and builds them again when the language changes", async () => {
    const before = currentLocale();
    onTestFinished(() => setLocale(before));
    setLocale("en");
    const el = await mount({ nodes: [...lunchNodes(), wines()] });
    const held = table(el);
    const { rows, columns, rowKey, rowParent } = held;
    const englishName = menuLabel("Wines");
    expect(nameOf(el, "included-wine")).toBe(englishName);
    await search(el, "lem");
    expect(held.rows).toBe(rows);
    expect(held.columns).toBe(columns);
    expect(held.rowKey).toBe(rowKey);
    expect(held.rowParent).toBe(rowParent);
    await search(el, "");
    setLocale("es");
    el.requestUpdate();
    await settle(el);
    expect(held.rows).not.toBe(rows);
    expect(held.columns).not.toBe(columns);
    expect(menuLabel("Wines")).not.toBe(englishName);
    expect(nameOf(el, "included-wine")).toBe(menuLabel("Wines"));
    expect(all(el, "thead th").map((th) => th.textContent!.trim())).toContain(t("members.name"));
  });

  it("builds its columns again when anything a cell reads changes", async () => {
    const el = await mount();
    const changes: [string, () => void][] = [
      ["busy", () => (el.busy = true)],
      ["current", () => (el.current = ["m-drinks"])],
      ["products", () => (el.products = [...products])],
      ["categories", () => (el.categories = [])],
      ["defaultColor", () => (el.defaultColor = "indigo")],
      ["nodes", () => (el.nodes = lunchNodes())],
    ];
    for (const [name, change] of changes) {
      const columns = table(el).columns;
      change();
      await settle(el);
      expect(table(el).columns, name).not.toBe(columns);
    }
  });

  it("finds a product inside a closed section by its staff name, showing its path", async () => {
    const el = await mount();
    expect(shown(el)).toEqual(["m-burger", "m-drinks", "m-fav"]);
    await search(el, "lemonade");
    expect(shown(el)).toEqual([
      "m-drinks/m-lemonade",
      "m-fav/m-fav-lemonade",
      "m-fav/m-fav-drinks/m-lemonade",
    ]);
    expect(all(el, '[part~="search-path"]').map((span) => span.textContent)).toEqual([
      "Drinks",
      "Favourites",
      "Favourites › Drinks",
    ]);
    expect(all(el, "tr[data-row-key]").map((row) => row.getAttribute("aria-level"))).toEqual([
      "1",
      "1",
      "1",
    ]);
    // The staff name, never the customer-facing or kitchen one.
    await search(el, "for guests");
    expect(shown(el)).toEqual([]);
    await search(el, "KITCHEN");
    expect(shown(el)).toEqual([]);
    await search(el, "");
    expect(shown(el)).toEqual(["m-burger", "m-drinks", "m-fav"]);
  });

  it("finds a section and an included menu by the name the row shows", async () => {
    const el = await mount({ nodes: [...lunchNodes(), wines()] });
    await search(el, "beer");
    expect(shown(el)).toEqual(["m-drinks/m-beer", "m-fav/m-fav-drinks/m-beer"]);
    expect(all(el, "tr[data-row-key]").map((row) => row.getAttribute("aria-expanded"))).toEqual([
      "false",
      "false",
    ]);
    await search(el, menuLabel("Wines"));
    expect(shown(el)).toEqual(["included-wine"]);
  });

  it("lists the closest matches first across flat results, and finishes a word on a trailing space", async () => {
    const gins = [
      product("p-ginger", "Ginger Ale"),
      product("p-pink", "Pink Gin"),
      product("p-gt", "Gin & Tónic"),
    ];
    const el = await mount({
      products: gins,
      nodes: [
        productNode("m-ginger", "p-ginger"),
        {
          memberId: "m-bar",
          ref: { kind: "section", sectionId: "s-bar" },
          internalName: "Gin",
          names: {},
          image: null,
          color: null,
          ownerMenuId: "menu-lunch",
          children: [productNode("m-bar-ginger", "p-ginger"), productNode("m-bar-pink", "p-pink")],
        },
        productNode("m-gt", "p-gt"),
      ],
    });
    await search(el, "gin");
    expect(shown(el)).toEqual([
      "m-bar",
      "m-gt",
      "m-bar/m-bar-pink",
      "m-ginger",
      "m-bar/m-bar-ginger",
    ]);
    await search(el, "tonic gin");
    expect(shown(el)).toEqual(["m-gt"]);
    await search(el, "gin ");
    expect(shown(el)).toEqual(["m-bar", "m-gt", "m-bar/m-bar-pink"]);
    await toggle(el, "m-bar");
    expect(shown(el)).toEqual([
      "m-bar",
      "m-bar/m-bar-ginger",
      "m-bar/m-bar-pink",
      "m-gt",
      "m-bar/m-bar-pink",
    ]);
  });

  it("says nothing matches when the search finds no row", async () => {
    const el = await mount();
    await search(el, "zzz");
    expect(shown(el)).toEqual([]);
    expect(
      table(el).shadowRoot!.querySelector('p.message[role="status"]')!.textContent!.trim(),
    ).toBe(tableNoMatches());
  });

  it("filters Available to Yes or No; sections and included menus stay only on the way to a match", async () => {
    const lemonade = { ...product("p-lemonade", "Lemonade"), available: false };
    const el = await mount({
      nodes: [...lunchNodes(), wines()],
      products: products.map((each) => (each.id === "p-lemonade" ? lemonade : each)),
    });
    const filter = table(el).columns.find((column) => column.key === "available")!.filter!;
    expect(filter.label).toBe(t("editor.available"));
    expect(filter.allLabel).toBe(t("product.filter_any"));
    expect(filter.options).toEqual([
      { value: "yes", label: t("menus.available_yes") },
      { value: "no", label: t("menus.available_no") },
    ]);

    await chooseAvailable(el, "no");
    expect(shown(el)).toEqual([
      "m-drinks",
      "m-drinks/m-lemonade",
      "m-fav",
      "m-fav/m-fav-lemonade",
      "m-fav/m-fav-drinks",
      "m-fav/m-fav-drinks/m-lemonade",
    ]);

    await chooseAvailable(el, "yes");
    expect(shown(el)).not.toContain("m-drinks/m-lemonade");
    expect(shown(el)).toContain("m-burger");
    expect(shown(el)).toContain("included-wine/wine-lager");
    expect(shown(el)).toContain("included-wine/wine-red/wine-rioja");
  });

  it("answers no option for a section, an included menu or a product it has no record of", async () => {
    const el = await mount({
      nodes: [...lunchNodes(), wines(), productNode("m-gone", "p-gone")],
    });
    await chooseAvailable(el, "yes");
    expect(shown(el)).not.toContain("m-gone");
    await chooseAvailable(el, "no");
    expect(shown(el)).toEqual([]);
  });

  it("shows translated filter controls", async () => {
    const el = await mount();
    const tree = table(el);
    const root = tree.shadowRoot!;
    expect(root.querySelector(".filters-trigger")!.getAttribute("aria-label")).toBe(
      tableDefaultWords(currentLocale()).filters,
    );
    expect(root.querySelector(".filters-clear-all")!.textContent!.trim()).toBe(
      tableDefaultWords(currentLocale()).filtersClearAll,
    );
    expect(root.querySelector(".filters-close")!.textContent!.trim()).toBe(
      tableDefaultWords(currentLocale()).filtersClose,
    );
    expect(tree.filterSearchPlaceholder).toBe(t("categories.combobox_search"));
    expect(tree.filterNoResultsLabel).toBe(t("categories.combobox_no_results"));
  });

  it("forwards a slotted search box into the table's toolbar", async () => {
    const el = await mount();
    const box = document.createElement("input");
    box.slot = "toolbar-search";
    el.append(box);
    await settle(el);
    expect(box.assignedSlot?.name).toBe("toolbar-search");
    expect(box.assignedSlot!.assignedSlot?.name).toBe("toolbar-search");
    expect(box.getBoundingClientRect().width).toBeGreaterThan(0);
  });

  it("draws reorder grips during search and removes them when reordering is off", async () => {
    const el = await mount();
    await search(el, "u");
    expect(shown(el)).toEqual(["m-burger", "m-fav"]);
    expect(all(el, '[part~="drag-grip"]').map((each) => each.dataset.test)).toEqual([
      "drag-m-burger",
      "drag-m-fav",
    ]);
    expect(all(el, '[part~="grip-space"]')).toEqual([]);
    const nameLefts = () => shown(el).map((key) => nameAt(el, key).getBoundingClientRect().left);
    const searchingLefts = nameLefts();
    el.reordering = false;
    await settle(el);
    expect(shown(el)).toEqual(["m-burger", "m-fav"]);
    expect(all(el, '[part~="drag-grip"]')).toEqual([]);
    for (const [index, left] of nameLefts().entries())
      expect(left).toBeLessThan(searchingLefts[index]!);
    el.reordering = true;
    await settle(el);
    await search(el, "");
    expect(all(el, '[part~="drag-grip"]').map((each) => each.dataset.test)).toEqual([
      "drag-m-burger",
      "drag-m-drinks",
      "drag-m-fav",
    ]);
  });

  it("keeps the reorder grips drawn while a search of only spaces is typed", async () => {
    const el = await mount();
    await search(el, "   ");
    expect(all(el, '[part~="drag-grip"]').map((each) => each.dataset.test)).toEqual([
      "drag-m-burger",
      "drag-m-drinks",
      "drag-m-fav",
    ]);
  });

  it("ends a drag held when a search of only punctuation is typed, sending no move once it is cleared", async () => {
    const el = await mount();
    const moves = listen(el, "wt-member-move");
    const from = grip(el, "m-burger");
    pointer(from, "pointerdown");
    pointer(from, "pointermove", nameAt(el, "m-fav"), at(el, "m-fav", "bottom"));
    await settle(el);
    expect(marked(el, "dragging")).toEqual(["m-burger"]);
    await search(el, "&");
    await search(el, "");
    pointer(nameAt(el, "m-fav"), "pointermove", nameAt(el, "m-fav"), at(el, "m-fav", "bottom"));
    pointer(nameAt(el, "m-fav"), "pointerup");
    await settle(el);
    expect(moves).toEqual([]);
    expect(marked(el, "dragging")).toEqual([]);
    expect(marked(el, "drop-gap-after")).toEqual([]);
    expect(ghost(el)).toBeNull();
  });

  it("sends the full list's index when the Available filter hides a sibling before the shown ones", async () => {
    const lemonade = { ...product("p-lemonade", "Lemonade"), available: false };
    const el = await mount({
      products: products.map((each) => (each.id === "p-lemonade" ? lemonade : each)),
    });
    const moves = listen(el, "wt-member-move");
    // Drinks and Favourites hold the unavailable Lemonade; Burger, first in the list, is hidden.
    await chooseAvailable(el, "no");
    expect(shown(el).filter((key) => !key.includes("/"))).toEqual(["m-drinks", "m-fav"]);
    await press(el, "m-fav", "ArrowUp");
    expect(moves).toEqual([{ path: [], memberId: "m-fav", to: 1 }]);
  });
});

it("ticks from padding beside the menu grip and leaves selection alone during a grip drag", async () => {
  const el = await mount({ selecting: true, reordering: true });
  const changes = listen(el, "wt-selection-change");
  const grip = item(el, "drag-m-burger");
  const cell = grip.closest("td")!;
  const { left, top } = cell.getBoundingClientRect();
  const position = { x: 3, y: 3 };
  expect(table(el).shadowRoot!.elementFromPoint(left + position.x, top + position.y)).toBe(cell);
  await userEvent.click(cell, { position });
  expect(changes).toEqual([{ selected: ["m-burger"] }]);
  await userEvent.click(grip);
  expect(changes).toEqual([{ selected: ["m-burger"] }]);
  pointer(grip, "pointerdown", grip, { pointerType: "mouse" });
  pointer(grip, "pointerup", cell, { pointerType: "mouse" });
  pointer(cell, "click", cell, { detail: 1, pointerType: "mouse" });
  expect(changes).toEqual([{ selected: ["m-burger"] }]);
  pointer(grip, "pointerdown");
  try {
    await dragOver(el, grip, "m-drinks", "middle");
    expect(marked(el, "dragging")).toEqual(["m-burger"]);
    expect(changes).toEqual([{ selected: ["m-burger"] }]);
  } finally {
    pointer(grip, "pointercancel");
  }
  await userEvent.click(cell, { position });
  expect(changes).toHaveLength(2);
});

describe("Select mode while a search or filter hides rows", () => {
  const boxKeys = (el: MenuStructureTable) =>
    all<HTMLInputElement>(el, 'input[type="checkbox"][data-test^="select-"]')
      .map((box) => box.dataset.test!)
      .filter((test) => test !== "select-all")
      .map((test) => test.slice("select-".length));

  async function selectAll(el: MenuStructureTable): Promise<unknown[]> {
    const changes = listen(el, "wt-selection-change");
    item(el, "select-all").click();
    await settle(el);
    return changes;
  }

  it("gives a section kept only on the way to a match no box, so select all ticks only the matches", async () => {
    const el = await mount({ selecting: true, search: "Lemonade" });
    expect(boxKeys(el)).toEqual([
      "m-drinks/m-lemonade",
      "m-fav/m-fav-lemonade",
      "m-fav/m-fav-drinks/m-lemonade",
    ]);
    expect(await selectAll(el)).toEqual([
      {
        selected: ["m-drinks/m-lemonade", "m-fav/m-fav-lemonade"],
      },
    ]);
  });

  it("names the rows the search and filter leave a box on, closed sections' rows included", async () => {
    const lemonade = { ...product("p-lemonade", "Lemonade"), available: false };
    const el = await mount({
      selecting: true,
      nodes: [...lunchNodes(), wines()],
      products: products.map((each) => (each.id === "p-lemonade" ? lemonade : each)),
    });
    expect(shown(el)).not.toContain("m-drinks/m-lager");
    expect([...el.shownSelectableKeys()]).toEqual([
      "m-burger",
      "m-drinks",
      "m-drinks/m-lager",
      "m-drinks/m-beer",
      "m-drinks/m-beer/m-lager-2",
      "m-drinks/m-lemonade",
      "m-fav",
      "m-fav/m-fav-lemonade",
      "m-fav/m-fav-drinks",
      "m-fav/m-fav-drinks/m-lager",
      "m-fav/m-fav-drinks/m-beer",
      "m-fav/m-fav-drinks/m-beer/m-lager-2",
      "m-fav/m-fav-drinks/m-lemonade",
      "included-wine",
    ]);
    el.search = "Lemonade";
    await settle(el);
    expect([...el.shownSelectableKeys()]).toEqual([
      "m-drinks/m-lemonade",
      "m-fav/m-fav-lemonade",
      "m-fav/m-fav-drinks/m-lemonade",
    ]);
    el.search = "";
    await settle(el);
    await chooseOption(inTable(el, 'wt-combobox[data-filter="available"]')!, "yes");
    await settle(el);
    expect([...el.shownSelectableKeys()]).toEqual([
      "m-burger",
      "m-drinks/m-lager",
      "m-drinks/m-beer/m-lager-2",
      "m-fav/m-fav-drinks/m-lager",
      "m-fav/m-fav-drinks/m-beer/m-lager-2",
    ]);
  });

  it("keeps a box on a section whose own name matches", async () => {
    const el = await mount({ selecting: true, search: "drinks" });
    expect(boxKeys(el)).toContain("m-drinks");
    expect(boxKeys(el)).toContain("m-fav/m-fav-drinks");
    expect(boxKeys(el)).not.toContain("m-fav");
    el.search = "";
    await settle(el);
    expect(boxKeys(el)).toEqual(["m-burger", "m-drinks", "m-fav"]);
  });

  it("gives a box to a section only when its own name matches by the table's rule", async () => {
    const stuff: MenuStructureNode = {
      memberId: "m-stuff",
      ref: { kind: "section", sectionId: "s-stuff" },
      internalName: "Drinkstuff",
      names: {},
      image: null,
      color: null,
      ownerMenuId: "menu-lunch",
      children: [drinksNode("m-stuff-drinks")],
    };
    const el = await mount({ selecting: true, nodes: [drinksNode("m-drinks"), stuff] });
    el.search = "drinks ";
    await settle(el);
    expect(shown(el)).toEqual(["m-drinks", "m-stuff/m-stuff-drinks"]);
    expect(boxKeys(el)).toEqual(["m-drinks", "m-stuff/m-stuff-drinks"]);
    el.search = "beer";
    await settle(el);
    expect(boxKeys(el)).toEqual(["m-drinks/m-beer", "m-stuff/m-stuff-drinks/m-beer"]);
    el.search = "&";
    await settle(el);
    expect(boxKeys(el)).toEqual([]);
    expect([...el.shownSelectableKeys()]).toEqual([]);
  });

  it("keeps sections out of selection when the Available filter was restored", async () => {
    sessionStorage.setItem(
      "waitron.menu-structure.table",
      JSON.stringify({ filters: { available: "no" } }),
    );
    const el = await mount({
      selecting: true,
      nodes: [...lunchNodes(), wines()],
      products: products.map((each) =>
        each.id === "p-lemonade" ? { ...each, available: false } : each,
      ),
    });
    expect(table(el).filterValues("available")).toEqual(["no"]);
    const availableOnly = [
      "m-drinks/m-lemonade",
      "m-fav/m-fav-lemonade",
      "m-fav/m-fav-drinks/m-lemonade",
    ];
    expect(boxKeys(el)).toEqual(availableOnly);
    expect([...el.shownSelectableKeys()]).toEqual(availableOnly);
    await chooseOption(inTable(el, 'wt-combobox[data-filter="available"]')!, "");
    await settle(el);
    expect(boxKeys(el)).toEqual(["m-burger", "m-drinks", "m-fav", "included-wine"]);
  });

  it("gives no section or included menu a box while the Available filter is on", async () => {
    const lemonade = { ...product("p-lemonade", "Lemonade"), available: false };
    const el = await mount({
      selecting: true,
      nodes: [...lunchNodes(), wines()],
      products: products.map((each) => (each.id === "p-lemonade" ? lemonade : each)),
    });
    await chooseOption(inTable(el, 'wt-combobox[data-filter="available"]')!, "no");
    await settle(el);
    expect(boxKeys(el)).toEqual([
      "m-drinks/m-lemonade",
      "m-fav/m-fav-lemonade",
      "m-fav/m-fav-drinks/m-lemonade",
    ]);
    await chooseOption(inTable(el, 'wt-combobox[data-filter="available"]')!, "");
    await settle(el);
    expect(boxKeys(el)).toEqual(["m-burger", "m-drinks", "m-fav", "included-wine"]);
  });
});

describe("Select mode", () => {
  const boxes = (el: MenuStructureTable) =>
    all<HTMLInputElement>(el, 'input[type="checkbox"][data-test^="select-"]').filter(
      (box) => box.dataset.test !== "select-all",
    );

  it("draws no row box until selecting, then one on every row the menu owns, labelled by its name", async () => {
    const el = await mount({ nodes: [...lunchNodes(), wines()] });
    await toggle(el, "m-drinks");
    await toggle(el, "included-wine");
    expect(boxes(el)).toEqual([]);

    el.selecting = true;
    await settle(el);
    expect(boxes(el).map((box) => box.dataset.test)).toEqual([
      "select-m-burger",
      "select-m-drinks",
      "select-m-drinks/m-lager",
      "select-m-drinks/m-beer",
      "select-m-drinks/m-lemonade",
      "select-m-fav",
      "select-included-wine",
    ]);
    const inList = (name: string, list: string) =>
      t("menus.selection_label").replace("{name}", name).replace("{list}", list);
    expect(item(el, "select-m-drinks/m-lager").getAttribute("aria-label")).toBe(
      inList("Lager", "Drinks"),
    );
    expect(item(el, "select-m-burger").getAttribute("aria-label")).toBe(
      inList("Burger", "Lunch Menu"),
    );
    expect(item(el, "select-included-wine").getAttribute("aria-label")).toBe(
      inList(menuLabel("Wines"), "Lunch Menu"),
    );
    // Rows inside an included menu are edited only from that menu's own page.
    expect(shown(el)).toContain("included-wine/wine-lager");
    expect(inTable(el, '[data-test="select-included-wine/wine-lager"]')).toBeNull();
    expect(inTable(el, '[data-test="select-included-wine/wine-red"]')).toBeNull();
  });

  it("ticks the rows it is given and reports a person's tick once, from itself", async () => {
    const el = await mount({ selecting: true, selected: ["m-burger"] });
    expect(
      boxes(el)
        .filter((box) => box.checked)
        .map((box) => box.dataset.test),
    ).toEqual(["select-m-burger"]);
    const changes: { target: EventTarget | null; detail: unknown }[] = [];
    el.addEventListener("wt-selection-change", (event) =>
      changes.push({ target: event.target, detail: (event as CustomEvent).detail }),
    );
    item(el, "select-m-fav").click();
    await settle(el);
    expect(changes).toEqual([{ target: el, detail: { selected: ["m-burger", "m-fav"] } }]);
  });

  it("names the select-all box in the screen's language", async () => {
    const before = currentLocale();
    setLocale("es");
    onTestFinished(() => setLocale(before));
    const el = await mount({ selecting: true });
    expect(item(el, "select-all").getAttribute("aria-label")).toBe(
      "Seleccionar todos los elementos",
    );
  });

  it("forwards a slotted selection bar into the table's toolbar-bottom slot", async () => {
    const el = await mount({ selecting: true });
    const bar = document.createElement("div");
    bar.slot = "toolbar-bottom";
    bar.textContent = "bar";
    el.append(bar);
    await settle(el);
    expect(bar.assignedSlot?.name).toBe("toolbar-bottom");
    expect(bar.assignedSlot!.assignedSlot?.name).toBe("toolbar-bottom");
    expect(bar.getBoundingClientRect().width).toBeGreaterThan(0);
  });
});

describe("the menu's own row", () => {
  const TOP_ADDS = ["new-section-top", "include-menu-top", "open-add-products-top"];

  it("holds exactly the three top-level adds in its ⋮, each sending the top level's path", async () => {
    const el = await mount();
    const adds = listen(el, "wt-structure-add");
    const menu = inTable(el, '[data-test="actions-root"]')!;
    expect(menu.localName).toBe("wt-row-actions");
    expect(menu.closest("tr")!.dataset.rowKey).toBe("root");
    expect(menu.getAttribute("label")).toBe(`${t("members.actions")}: Lunch Menu`);
    expect(menuItems(el, "root")).toEqual(TOP_ADDS);
    const buttons = TOP_ADDS.map((test) =>
      menu.querySelector<HTMLElement>(`[data-test="${test}"]`)!,
    );
    expect(buttons.map((button) => button.textContent!.trim())).toEqual([
      `${t("menus.new_section")}…`,
      `${t("menus.include_menu")}…`,
      `${t("sections.add_products")}…`,
    ]);
    for (const button of buttons) button.click();
    expect(adds).toEqual([
      { action: "new-section", path: [] },
      { action: "include-menu", path: [] },
      { action: "add-products", path: [] },
    ]);
  });

  it("closes by key and reopens only its own level", async () => {
    const el = await mount();
    expect(inTable(el, ".expand-all")).toBeNull();
    expect(row(el, "root")!.getAttribute("aria-expanded")).toBe("true");
    await toggle(el, "m-drinks");
    await toggle(el, "m-drinks/m-beer");
    await el.setExpanded("root", false);
    await settle(el);
    expect(drawn(el)).toEqual(["root"]);
    await el.setExpanded("root", true);
    await settle(el);
    expect(drawn(el)).toEqual(["root", "m-burger", "m-drinks", "m-fav"]);
    expect(table(el).isExpanded("m-drinks")).toBe(false);
    expect(table(el).isExpanded("m-drinks/m-beer")).toBe(false);
  });

  it("takes no box in Select mode, so Select all ticks members only", async () => {
    const el = await mount({ selecting: true });
    expect(row(el, "root")).not.toBeNull();
    expect(inTable(el, '[data-test="select-root"]')).toBeNull();
    expect(inTable(el, '[data-test="select-m-burger"]')).not.toBeNull();
    expect(el.shownSelectableKeys().has("root")).toBe(false);
    expect(el.shownSelectableKeys().has("m-burger")).toBe(true);
    const changes = listen(el, "wt-selection-change");
    item(el, "select-all").click();
    await settle(el);
    const [{ selected }] = changes as [{ selected: string[] }];
    expect(selected).toContain("m-burger");
    expect(selected).not.toContain("root");
  });

  it("answers no search and no Available option, staying out of search and above filtered tree matches", async () => {
    const el = await mount({ search: "Lemonade" });
    expect(drawn(el)).toEqual([
      "m-drinks/m-lemonade",
      "m-fav/m-fav-lemonade",
      "m-fav/m-fav-drinks/m-lemonade",
    ]);
    const noMatches = () =>
      table(el).shadowRoot!.querySelector('p.message[role="status"]')?.textContent!.trim();
    for (const term of ["zzz", "Lunch Menu"]) {
      el.search = term;
      await settle(el);
      expect(drawn(el), term).toEqual([]);
      expect(noMatches(), term).toBe(tableNoMatches());
    }
    el.search = "";
    await settle(el);
    // Every product is available.
    const select = inTable(el, 'wt-combobox[data-filter="available"]')!;
    await chooseOption(select, "yes");
    await settle(el);
    expect(drawn(el)[0]).toBe("root");
    expect(drawn(el)).toContain("m-burger");
    await chooseOption(select, "no");
    await settle(el);
    expect(drawn(el)).toEqual([]);
    expect(noMatches()).toBe(tableNoMatches());
  });

  it("has no grip and takes no drop, so a release over it moves nothing", async () => {
    const el = await mount();
    const root = row(el, "root")!;
    expect(root.querySelector('[part~="grip-space"]')).not.toBeNull();
    expect(inTable(el, '[data-test="drag-root"]')).toBeNull();
    const moves = listen(el, "wt-member-move");
    const intos = listen(el, "wt-member-move-into");
    const from = grip(el, "m-burger");
    pointer(from, "pointerdown");
    for (const band of ["top", "middle", "bottom"] as const) {
      pointer(from, "pointermove", root, at(el, "root", band));
      await settle(el);
      expect(marked(el, "dragging"), band).toEqual(["m-burger"]);
      expect(drops(el), band).toEqual(noDrop);
    }
    pointer(from, "pointerup", root, at(el, "root", "middle"));
    await settle(el);
    expect(moves).toEqual([]);
    expect(intos).toEqual([]);

    // The same drag released over another top-level row's top quarter does move.
    pointer(from, "pointerdown");
    await dragOver(el, from, "m-drinks", "top");
    pointer(from, "pointerup", nameAt(el, "m-drinks"), at(el, "m-drinks", "top"));
    await settle(el);
    expect(moves).toEqual([{ path: [], memberId: "m-burger", to: 1 }]);
    expect(intos).toEqual([]);
  });

  it("is no section to move out to: ArrowLeft on a top-level grip sends and announces nothing", async () => {
    const el = await mount();
    expect(row(el, "m-burger")!.getAttribute("aria-level")).toBe("2");
    const moves = listen(el, "wt-member-move");
    const intos = listen(el, "wt-member-move-into");
    await press(el, "m-burger", "ArrowLeft");
    expect(moves).toEqual([]);
    expect(intos).toEqual([]);
    expect(announced(el)).toBe("");
    // ArrowLeft inside a section does move out.
    await toggle(el, "m-drinks");
    await press(el, "m-drinks/m-lemonade", "ArrowLeft");
    expect(intos).toEqual([{ from: ["m-drinks"], memberId: "m-lemonade", to: [], position: 2 }]);
  });

  it("is never marked current, at the top level or with a section current", async () => {
    const el = await mount();
    const name = () => inTable(el, '[data-test="root-name"]')!;
    const marks = () => all(el, '[aria-current], [part~="current"]');
    expect(name().hasAttribute("aria-current")).toBe(false);
    expect(name().part.contains("current")).toBe(false);
    expect(marks()).toEqual([]);
    el.current = ["m-drinks"];
    await settle(el);
    expect(name().hasAttribute("aria-current")).toBe(false);
    expect(name().part.contains("current")).toBe(false);
    expect(marks().map((mark) => mark.closest("tr")!.dataset.rowKey)).toEqual(["m-drinks"]);
  });

  it("draws a long menu name whole inside its own cell on a phone, keeping its ⋮ on screen", async () => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(390, 844);
      expect(LONG_MENU_NAME).toHaveLength(60);
      expect(LONG_MENU_NAME).not.toContain(" ");
      const el = await mount({ menuName: LONG_MENU_NAME });
      const name = inTable(el, '[data-test="root-name"]')!;
      expect(name.textContent!.trim()).toBe(LONG_MENU_NAME);
      const text = document.createRange();
      text.selectNodeContents(name);
      const cell = name.closest("td")!.getBoundingClientRect();
      expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(cell.right + 0.5);
      const menu = inTable(el, '[data-test="actions-root"]')!;
      const trigger = menu.shadowRoot!.querySelector("button")!;
      const button = trigger.getBoundingClientRect();
      expect(button.width).toBeGreaterThan(0);
      expect(button.left).toBeGreaterThanOrEqual(0);
      expect(button.right).toBeLessThanOrEqual(window.innerWidth);
      const hit = menu.shadowRoot!.elementFromPoint(
        button.x + button.width / 2,
        button.y + button.height / 2,
      );
      expect(hit !== null && trigger.contains(hit), "the root's ⋮ is covered").toBe(true);
    } finally {
      await page.viewport(before.width, before.height);
    }
  });

  it("keeps a forced unwrapped menu name and its counts inside the table's scroll box on a phone", async () => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(390, 844);
      const el = await mount({ menuName: LONG_MENU_NAME });
      inTable(el, '[data-test="root-name"]')!.parentElement!.style.cssText =
        "white-space: nowrap; display: inline-block";
      await vi.waitFor(() => expect(table(el).hasAttribute("narrow")).toBe(true));
      const name = document.createRange();
      name.selectNodeContents(inTable(el, '[data-test="root-name"]')!);
      expect(name.getBoundingClientRect().right).toBeGreaterThan(window.innerWidth);
      const count = inTable(el, '[data-test="count-root"]')!;
      const scroll = table(el).shadowRoot!.querySelector(".scroll")!;
      expect(scroll.contains(count)).toBe(true);
      expect(scroll.scrollWidth).toBeGreaterThan(scroll.clientWidth);
      expect(document.scrollingElement!.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    } finally {
      await page.viewport(before.width, before.height);
    }
  });

  const section = (
    memberId: string,
    sectionId: string,
    children: MenuStructureNode[],
    includedMenuId?: string,
  ): MenuStructureNode => ({
    memberId,
    ref: { kind: "section", sectionId },
    internalName: sectionId,
    ownerMenuId: includedMenuId ?? "menu-lunch",
    ...(includedMenuId ? { includedMenuId } : {}),
    children,
  });

  // Lunch with Wines: Drinks is shown twice, and Lager is listed inside Drinks, Beer and Wines.
  it.each([
    {
      menu: "Lunch with Wines included",
      nodes: () => [...lunchNodes(), wines()],
      en: "4 sections, 4 products",
      es: "4 secciones, 4 productos",
    },
    {
      menu: "one section holding one product",
      nodes: () => [section("m-only", "s-only", [productNode("m-only-burger", "p-burger")])],
      en: "1 section, 1 product",
      es: "1 sección, 1 producto",
    },
    {
      menu: "products only",
      nodes: () => [
        productNode("m-burger", "p-burger"),
        productNode("m-lager", "p-lager"),
        productNode("m-lemonade", "p-lemonade"),
      ],
      en: "3 products",
      es: "3 productos",
    },
    {
      menu: "one empty section",
      nodes: () => [section("m-empty", "s-empty", [])],
      en: "1 section",
      es: "1 sección",
    },
    {
      menu: "only an include of an empty menu",
      nodes: () => [section("included-empty", "empty-root", [], "empty")],
      en: "0 products",
      es: "0 productos",
    },
  ])(
    "counts each section and product once, after the menu's name: $menu",
    async ({ nodes, en, es }) => {
      const before = currentLocale();
      onTestFinished(() => setLocale(before));
      setLocale("en");
      const el = await mount({ nodes: nodes() });
      const count = () => inTable(el, '[data-test="count-root"]')!;
      expect(count().textContent!.trim()).toBe(en);
      expect(count().part.contains("count")).toBe(true);
      const name = inTable(el, '[data-test="root-name"]')!.getBoundingClientRect();
      const counted = count().getBoundingClientRect();
      expect(counted.left).toBeGreaterThan(name.right);
      expect(counted.top).toBeLessThan(name.bottom);
      expect(counted.bottom).toBeGreaterThan(name.top);
      setLocale("es");
      el.requestUpdate();
      await settle(el);
      expect(count().textContent!.trim()).toBe(es);
    },
  );

  it.each([390, 1280])(
    "shows the menu counts below its name on a phone and beside it on desktop (%i px)",
    async (width) => {
      const before = { width: window.innerWidth, height: window.innerHeight };
      try {
        await page.viewport(width, 844);
        const el = await mount();
        await vi.waitFor(() => expect(table(el).hasAttribute("narrow")).toBe(width === 390));
        const count = inTable(el, '[data-test="count-root"]')!;
        expect(row(el, "root")!.textContent).toContain(count.textContent!.trim());
        expect(count.textContent!.trim()).not.toBe("");
        const name = inTable(el, '[data-test="root-name"]')!.getBoundingClientRect();
        const bounds = count.getBoundingClientRect();
        expect(bounds.width).toBeGreaterThan(1);
        if (width === 390) {
          expect(bounds.top).toBeGreaterThanOrEqual(name.bottom - 1);
        } else {
          expect(bounds.left).toBeGreaterThan(name.right);
          expect(bounds.top).toBeLessThan(name.bottom);
        }
      } finally {
        await page.viewport(before.width, before.height);
      }
    },
  );

  it("paints the menu's book placeholder with its own colour and keeps the same name alignment without a colour", async () => {
    const el = await mount({ menuColor: "teal" });
    el.style.setProperty("--wt-color-palette-teal", "rgb(170, 187, 204)");
    const frame = row(el, "root")!.querySelector('[part~="folder-frame"]')!;
    expect(frame.querySelector("button, a")).toBeNull();
    const chip = frame.querySelector<HTMLElement>('[part~="thumb-placeholder"]')!;
    expect(chip.getAttribute("aria-hidden")).toBe("true");
    expect(chip.querySelector('wt-icon[name="section-menu"]')).not.toBeNull();
    expect(getComputedStyle(chip).backgroundColor).toBe("rgb(170, 187, 204)");
    const coloured = rootNameLeft(el);
    el.menuColor = null;
    await settle(el);
    const uncoloured = row(el, "root")!.querySelector(
      '[part~="folder-frame"] [part~="thumb-placeholder"]',
    )!;
    expect(uncoloured.querySelector('wt-icon[name="section-menu"]')).not.toBeNull();
    expect(uncoloured.hasAttribute("style")).toBe(false);
    expect(rootNameLeft(el)).toBeCloseTo(coloured, 0);
  });
});

describe("A461 selected pointer drag", () => {
  async function gathered(selected = ["m-drinks/m-lager", "m-burger"]) {
    return mount({
      reordering: false,
      selecting: true,
      selected,
      dragSelection: (key: string) => (selected.includes(key) ? selected : [key]),
    });
  }

  it("A461 drag carries visible ticks while leaving hidden ticks alone", async () => {
    const el = await gathered();
    const batches = listen(el, "wt-members-drop");
    const singles = listen(el, "wt-member-move-into");
    expect(row(el, "m-drinks/m-lager")).toBeNull();
    const from = grip(el, "m-burger");
    expect(from).not.toBeNull();
    pointer(from, "pointerdown");
    await dragOver(el, from, "m-fav", "middle");
    expect(ghost(el)!.textContent).toContain("Burger");
    pointer(from, "pointerup", nameAt(el, "m-fav"));
    expect(batches).toEqual([{ keys: ["m-burger"], to: ["m-fav"] }]);
    expect(singles).toEqual([]);
  });

  it("names the number of visible items in a group copy", async () => {
    const el = await gathered();
    await toggle(el, "m-drinks");
    const from = grip(el, "m-burger");
    pointer(from, "pointerdown");
    await dragOver(el, from, "m-fav", "middle");
    expect(ghost(el)!.textContent!.trim()).toBe(t("folders.drag_count").replace("{count}", "2"));
    pointer(from, "pointercancel", nameAt(el, "m-fav"));
    await settle(el);
  });

  it("A461 drop refuses a target cyclic for a hidden selected section", async () => {
    const el = await gathered(["m-fav", "m-burger"]);
    await toggle(el, "m-drinks");
    const batches = listen(el, "wt-members-drop");
    const from = grip(el, "m-burger");
    expect(from).not.toBeNull();
    pointer(from, "pointerdown");
    await dragOver(el, from, "m-drinks/m-beer", "middle");
    expect(drops(el)).toEqual(noDrop);
    pointer(from, "pointerup", nameAt(el, "m-drinks/m-beer"));
    expect(batches).toEqual([]);
  });

  it("A461 drop rejects a duplicate ref carried by a hidden tick", async () => {
    const el = await gathered(["m-drinks/m-lemonade", "m-burger"]);
    await toggle(el, "m-drinks");
    const batches = listen(el, "wt-members-drop");
    const from = grip(el, "m-burger");
    expect(from).not.toBeNull();
    pointer(from, "pointerdown");
    await dragOver(el, from, "m-fav", "middle");
    expect(drops(el)).toEqual(noDrop);
    pointer(from, "pointerup", nameAt(el, "m-fav"));
    expect(batches).toEqual([]);
  });

  it("A461 drop removes the moving set before the same-list insertion index", async () => {
    const el = await gathered(["m-burger", "m-drinks"]);
    const batches = listen(el, "wt-members-drop");
    const from = grip(el, "m-burger");
    expect(from).not.toBeNull();
    pointer(from, "pointerdown");
    await dragOver(el, from, "m-fav", "bottom");
    pointer(from, "pointerup", nameAt(el, "m-fav"), at(el, "m-fav", "bottom"));
    expect(batches).toEqual([{ keys: ["m-burger", "m-drinks"], to: [], position: 1 }]);
  });

  it.each([
    ["top", 0],
    ["bottom", 1],
  ] as const)(
    "drops selected dishes at the %s of a row in another section",
    async (band, position) => {
      const selected = ["m-drinks/m-lager", "m-burger"];
      const el = await gathered(selected);
      await toggle(el, "m-drinks");
      await toggle(el, "m-fav");
      const batches = listen(el, "wt-members-drop");
      const from = grip(el, "m-burger")!;
      const target = "m-fav/m-fav-lemonade";
      pointer(from, "pointerdown");
      await dragOver(el, from, target, band);
      pointer(from, "pointerup", nameAt(el, target), at(el, target, band));

      expect(batches).toEqual([{ keys: selected, to: ["m-fav"], position }]);
    },
  );

  it("A461 drop sends nothing when a dragged visible key disappears", async () => {
    const el = await gathered();
    await toggle(el, "m-drinks");
    const batches = listen(el, "wt-members-drop");
    const from = grip(el, "m-burger");
    expect(from).not.toBeNull();
    pointer(from, "pointerdown");
    await dragOver(el, from, "m-fav", "middle");
    el.nodes = [productNode("m-burger", "p-burger"), favourites()];
    await settle(el);
    pointer(from, "pointerup", nameAt(el, "m-fav"));
    expect(batches).toEqual([]);
  });

  it("A461 changing the query cancels an in-flight drag while keeping search grips", async () => {
    const el = await gathered();
    const batches = listen(el, "wt-members-drop");
    const from = grip(el, "m-burger");
    expect(from).not.toBeNull();
    pointer(from, "pointerdown");
    await dragOver(el, from, "m-fav", "middle");
    el.search = "Burger";
    await settle(el);
    expect(all(el, '[part~="drag-grip"]')).toHaveLength(1);
    expect(ghost(el)).toBeNull();
    document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1 }));
    expect(batches).toEqual([]);
  });

  it("A461 search drag carries visible ticks in one batch", async () => {
    const el = await gathered();
    el.nodes = [
      productNode("m-burger", "p-burger"),
      { ...favourites(), internalName: "Burger destination" },
      drinksNode("m-drinks"),
    ];
    el.search = "burger";
    await settle(el);
    const batches = listen(el, "wt-members-drop");
    const from = grip(el, "m-burger");
    expect(from).not.toBeNull();
    pointer(from, "pointerdown");
    await dragOver(el, from, "m-fav", "middle");
    pointer(from, "pointerup", nameAt(el, "m-fav"));
    expect(batches).toEqual([{ keys: ["m-burger"], to: ["m-fav"] }]);
    expect(el.selected).toEqual(["m-drinks/m-lager", "m-burger"]);
  });
});

it("A461 drag restores focus to a pressed descendant carried by its selected section", async () => {
  const empty: MenuStructureNode = {
    memberId: "m-empty",
    ref: { kind: "section", sectionId: "s-empty" },
    internalName: "Storage",
    names: {},
    image: null,
    color: null,
    ownerMenuId: "menu-lunch",
    children: [],
  };
  const selected = ["m-drinks", "m-drinks/m-lager"];
  const el = await mount({
    nodes: [...lunchNodes(), empty],
    reordering: false,
    selecting: true,
    selected,
    dragSelection: () => ["m-drinks"],
  });
  await toggle(el, "m-drinks");
  const from = grip(el, "m-drinks/m-lager");
  from.focus();
  pointer(from, "pointerdown");
  await dragOver(el, from, "m-empty", "middle");
  pointer(from, "pointerup", nameAt(el, "m-empty"));
  el.nodes = [
    productNode("m-burger", "p-burger"),
    { ...empty, children: [drinksNode("m-drinks")] },
  ];
  el.current = ["m-empty"];
  await settle(el);
  expect(focusedInTable(el)).toBe("drag-m-empty/m-drinks/m-lager");
});

it("A461 drop rejects a destination hidden by a collapsed branch while dragging", async () => {
  const el = await mount({
    reordering: false,
    selecting: true,
    selected: ["m-burger"],
    dragSelection: () => ["m-burger"],
  });
  await toggle(el, "m-drinks");
  const batches = listen(el, "wt-members-drop");
  const errors: string[] = [];
  const capture = (event: ErrorEvent) => {
    errors.push(event.message);
    event.preventDefault();
  };
  window.addEventListener("error", capture);
  onTestFinished(() => window.removeEventListener("error", capture));
  const from = grip(el, "m-burger");
  pointer(from, "pointerdown");
  await dragOver(el, from, "m-drinks/m-beer", "middle");
  await toggle(el, "m-drinks");
  expect(row(el, "m-drinks/m-beer")).toBeNull();
  pointer(from, "pointerup");
  expect(errors).toEqual([]);
  expect(batches).toEqual([]);
});

it.each([390, 1280])(
  "A461 Structure name and path share a line and wrap before Actions at %i",
  async (width) => {
    await page.viewport(width, 844);
    expect(window.innerWidth).toBe(width);
    const el = await mount({
      selecting: true,
      search: "Lemonade",
      nodes: [
        {
          ...drinksNode("m-drinks"),
          internalName:
            width === 1280
              ? "Drinks"
              : "Long section name ".repeat(8) + "UnbrokenSection".repeat(12),
          children: [productNode("m-lemonade", "p-lemonade")],
        },
      ],
    });
    el.style.width = "100%";
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    const found = row(el, "m-drinks/m-lemonade")!;
    const path = found.querySelector<HTMLElement>('[part~="search-path"]')!;
    const line = found.querySelector<HTMLElement>('[part~="search-name-line"]')!;
    const range = document.createRange();
    range.selectNodeContents(path);
    const rects = [...range.getClientRects()];
    const actions = found.querySelector("td:last-child")!.getBoundingClientRect();
    expect(rects.length).toBeGreaterThan(0);
    for (const rect of rects) expect(rect.right).toBeLessThanOrEqual(actions.left + 1);
    const nameRange = document.createRange();
    nameRange.selectNodeContents(line.querySelector('[part~="name"]')!);
    const name = nameRange.getBoundingClientRect();
    if (width === 1280) expect(Math.abs(rects[0]!.bottom - name.bottom)).toBeLessThanOrEqual(3);
    else {
      expect(rects.length).toBeGreaterThan(1);
      expect(rects.at(-1)!.top).toBeGreaterThan(name.top);
    }
    expect(found.querySelector('td.select input[type="checkbox"]')).not.toBeNull();
    expect(found.querySelector("wt-row-actions")).not.toBeNull();
  },
);

it("A461 Structure path colour font and gap follow host tokens", async () => {
  const el = await mount({ search: "Lemonade" });
  const path = inTable<HTMLElement>(el, '[part~="search-path"]')!;
  const line = inTable<HTMLElement>(el, '[part~="search-name-line"]')!;
  el.style.setProperty("--wt-color-text-muted", "rgb(13, 57, 91)");
  el.style.setProperty("--wt-font-size-sm", "19px");
  el.style.setProperty("--wt-space-2", "17px");
  expect(getComputedStyle(path).color).toBe("rgb(13, 57, 91)");
  expect(getComputedStyle(path).fontSize).toBe("19px");
  expect(getComputedStyle(line).columnGap).toBe("17px");
});

it("A461 Structure wraps new paths after resize and reconnect", async () => {
  const el = await mount({
    search: "Lemonade",
    nodes: [
      {
        ...drinksNode("m-drinks"),
        internalName: "Long section ".repeat(20),
        children: [productNode("m-lemonade", "p-lemonade")],
      },
    ],
  });
  const host = el.parentElement!;
  host.style.width = "1000px";
  const bounded = async () => {
    await settle(el);
    await vi.waitFor(() => {
      const found = row(el, "m-drinks/m-lemonade")!;
      const range = document.createRange();
      range.selectNodeContents(found.querySelector('[part~="search-path"]')!);
      const end = found.querySelector('td[data-pinned="end"]')!.getBoundingClientRect().left;
      for (const rect of range.getClientRects()) expect(rect.right).toBeLessThanOrEqual(end + 1);
    });
  };
  await bounded();
  host.style.width = "370px";
  await bounded();
  el.remove();
  await el.updateComplete;
  host.append(el);
  host.style.width = "700px";
  await bounded();
  el.nodes = [
    {
      ...drinksNode("m-drinks"),
      internalName: "ReplacementUnbrokenPath".repeat(20),
      children: [productNode("m-lemonade", "p-lemonade")],
    },
  ];
  await bounded();
});

it("A461 repeated member paths share one tick and untick from either copy", async () => {
  const el = await mount({ selecting: true, search: "lager" });
  el.addEventListener("wt-selection-change", (event) => {
    el.selected = (event as CustomEvent<{ selected: string[] }>).detail.selected;
  });
  const first = () => item(el, "select-m-drinks/m-lager") as HTMLInputElement;
  const copy = () => item(el, "select-m-fav/m-fav-drinks/m-lager") as HTMLInputElement;
  expect(drawn(el)).toContain("m-drinks/m-lager");
  expect(drawn(el)).toContain("m-fav/m-fav-drinks/m-lager");
  first().click();
  await settle(el);
  expect(first().checked).toBe(true);
  expect(copy().checked).toBe(true);
  expect(el.selected).toEqual(["m-drinks/m-lager"]);
  copy().click();
  await settle(el);
  expect(first().checked).toBe(false);
  expect(copy().checked).toBe(false);
  expect(el.selected).toEqual([]);
  item(el, "select-all").click();
  await settle(el);
  expect(el.selected).toEqual(["m-drinks/m-lager", "m-drinks/m-beer/m-lager-2"]);
  expect(first().checked).toBe(true);
  expect(copy().checked).toBe(true);
});

it("A461 dragging a selected repeated copy carries visible members once", async () => {
  const selected = ["m-drinks/m-lager", "m-burger"];
  const el = await mount({
    selecting: true,
    selected,
    nodes: [
      ...lunchNodes(),
      {
        memberId: "m-empty",
        ref: { kind: "section", sectionId: "s-empty" },
        internalName: "Empty",
        ownerMenuId: "menu-lunch",
        children: [],
      },
    ],
    dragSelection: (key, visible) =>
      selected.includes(key) ? selected.filter((each) => visible.has(each)) : [key],
  });
  await toggle(el, "m-fav");
  await toggle(el, "m-fav/m-fav-drinks");
  const batches = listen(el, "wt-members-drop");
  const from = grip(el, "m-fav/m-fav-drinks/m-lager");
  pointer(from, "pointerdown");
  await dragOver(el, from, "m-empty", "middle");
  pointer(from, "pointerup", nameAt(el, "m-empty"));
  expect(batches).toEqual([{ keys: ["m-fav/m-fav-drinks/m-lager", "m-burger"], to: ["m-empty"] }]);
});

it("A461 reordering repeated parents keeps the existing member tick", async () => {
  const el = await mount({ selecting: true, search: "lager", selected: ["m-drinks/m-lager"] });
  el.nodes = [favourites(), drinksNode("m-drinks")];
  await settle(el);
  const checks = all<HTMLInputElement>(
    el,
    '[data-test="select-m-drinks/m-lager"], [data-test="select-m-fav/m-fav-drinks/m-lager"]',
  );
  expect(checks.map((box) => box.checked)).toEqual([true, true]);
  el.addEventListener("wt-selection-change", (event) => {
    el.selected = (event as CustomEvent<{ selected: string[] }>).detail.selected;
  });
  checks[0]!.click();
  await settle(el);
  expect(el.selected).toEqual([]);
});

it("A461 keeps a shared tick when its first owned path disappears", async () => {
  const el = await mount({ selecting: true, search: "lager", selected: ["m-drinks/m-lager"] });
  expect((item(el, "select-m-fav/m-fav-drinks/m-lager") as HTMLInputElement).checked).toBe(true);
  el.nodes = [favourites()];
  await settle(el);
  const remaining = item(el, "select-m-fav/m-fav-drinks/m-lager") as HTMLInputElement;
  expect(remaining.checked).toBe(true);
  el.addEventListener("wt-selection-change", (event) => {
    el.selected = (event as CustomEvent<{ selected: string[] }>).detail.selected;
  });
  remaining.click();
  await settle(el);
  expect(el.selected).toEqual([]);
});

it.each([
  [0, "middle"],
  [1, "middle"],
  [0, "top"],
  [1, "top"],
] as const)("A461 drops at the hovered section copy %i (%s)", async (copy, band) => {
  const section: MenuStructureNode = {
    memberId: "m-lb",
    ref: { kind: "section", sectionId: "s-lb" },
    internalName: "Lager bar",
    ownerMenuId: "menu-lunch",
    children: [
      {
        memberId: "m-ls",
        ref: { kind: "section", sectionId: "s-ls" },
        internalName: "Lager",
        ownerMenuId: "menu-lunch",
        children: [],
      },
      productNode("m-lem", "p-lemonade"),
    ],
  };
  const el = await mount({ nodes: [section], search: "lager", reordering: true });
  await toggle(el, "m-lb");
  const copies = () => all<HTMLElement>(el, 'tr[data-row-key="m-lb/m-ls"]');
  expect(copies()).toHaveLength(2);
  const from = grip(el, "m-lb/m-lem");
  const sent = listen(el, band === "middle" ? "wt-member-move-into" : "wt-member-move");
  pointer(from, "pointerdown");
  const box = copies()[copy]!.getBoundingClientRect();
  pointer(from, "pointermove", copies()[copy]!.querySelector('[data-test="name"]')!, {
    clientY: box.top + box.height * (band === "middle" ? 0.5 : 0.125),
  });
  await settle(el);
  expect(
    copies().map(
      (row) =>
        row.querySelector(
          band === "middle" ? '[part~="drop-target"]' : '[part~="drop-gap-before"]',
        ) !== null,
    ),
  ).toEqual(copy === 0 ? [true, false] : [false, true]);
  pointer(from, "pointerup", copies()[copy]!.querySelector('[data-test="name"]')!);
  expect(sent).toEqual(
    band === "middle"
      ? [{ from: ["m-lb"], memberId: "m-lem", to: ["m-lb", "m-ls"] }]
      : [{ path: ["m-lb"], memberId: "m-lem", to: 0 }],
  );
});

it("A461 returns arrow-move focus to the indented search copy", async () => {
  const el = await mount({ search: "lager", reordering: true });
  el.nodes = [
    {
      ...drinksNode("m-drinks"),
      internalName: "Lager bar",
      children: [productNode("m-lager", "p-lager"), productNode("m-lemonade", "p-lemonade")],
    },
  ];
  await settle(el);
  await toggle(el, "m-drinks");
  const copies = () => all<HTMLElement>(el, '[data-test="drag-m-drinks/m-lager"]');
  expect(copies()).toHaveLength(2);
  copies()[1]!.focus();
  copies()[1]!.dispatchEvent(
    new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, composed: true }),
  );
  await settle(el);
  expect(table(el).shadowRoot!.activeElement).toBe(copies()[1]);
});

it.each(
  [390, 1280].flatMap((width) =>
    ["en-GB", "es-ES"].flatMap((locale) =>
      ["light", "dark"].map((theme) => [width, locale, theme] as const),
    ),
  ),
)("A462 Structure native select-all aligns at %i px (%s, %s)", async (width, locale, theme) => {
  const before = currentLocale();
  try {
    setLocale(locale);
    await page.viewport(width, 844);
    const el = await mount({ selecting: true, reordering: true });
    el.parentElement!.setAttribute("data-theme", theme);
    const root = table(el).shadowRoot!;

    const header = root.querySelector<HTMLInputElement>("[data-test=select-all]")!;
    expect(header).not.toBeNull();
    const h = header.getBoundingClientRect();
    const boxes = [...root.querySelectorAll<HTMLInputElement>("tbody input[type=checkbox]")];
    expect(boxes.length).toBeGreaterThan(0);
    for (const box of boxes) {
      const b = box.getBoundingClientRect();
      expect(Math.abs(b.left - h.left)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(b.width - h.width)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(b.height - h.height)).toBeLessThanOrEqual(0.5);
      const cell = box.closest("td")!;
      const grip = cell.querySelector<HTMLElement>('[part~="drag-grip"]');
      // A phone-width structure hides the grip while selecting; a wide one puts it beside the box.
      if (grip && width === 390) expect(getComputedStyle(grip).display).toBe("none");
      if (grip && width === 1280)
        expect(b.right).toBeLessThanOrEqual(grip.getBoundingClientRect().left);
      expect(b.right).toBeLessThanOrEqual(cell.nextElementSibling!.getBoundingClientRect().left);
    }

    expect(root.querySelector('[data-test="select-root"]')).toBeNull();
    await page.screenshot({
      path: `__screenshots__/a462-task2/structure-${width}-${locale}-${theme}.png`,
    });
  } finally {
    setLocale(before);
  }
});

it.each(["native", "silent"])(
  "A462 Structure root closes current path once via %s",
  async (method) => {
    const el = await mount({ current: ["m-drinks", "m-beer"] });
    const edits = listen(el, "wt-structure-edit");
    expect(table(el).isExpanded("root")).toBe(true);
    if (method === "native") {
      const chevron = row(el, "root")!.querySelector<HTMLButtonElement>(".tree-toggle");
      expect(chevron).not.toBeNull();
      chevron!.click();
      await settle(el);
    } else {
      await el.setExpanded("root", false);
      await settle(el);
    }
    expect(drawn(el)).toEqual(["root"]);
    expect(edits).toEqual([{ path: [] }]);
    el.current = [];
    await settle(el);
    el.nodes = [...lunchNodes()];
    await settle(el);
    expect(drawn(el)).toEqual(["root"]);
    row(el, "root")!.querySelector<HTMLButtonElement>(".tree-toggle")!.click();
    await settle(el);
    expect(drawn(el)).toEqual(["root", "m-burger", "m-drinks", "m-fav"]);
    el.current = ["m-drinks", "m-beer"];
    await settle(el);
    expect(table(el).isExpanded("root")).toBe(true);
    expect(drawn(el)).toContain("m-drinks/m-beer/m-lager-2");
    expect(table(el).isExpanded("m-fav")).toBe(false);
  },
);

it("A462 Structure search closure reconciles current after clearing", async () => {
  const el = await mount({ current: ["m-drinks", "m-beer"] });
  const edits = listen(el, "wt-structure-edit");
  el.search = "drinks";
  await settle(el);
  await toggle(el, "m-drinks");
  await toggle(el, "m-drinks");
  expect(edits).toEqual([]);
  el.search = "";
  await settle(el);
  expect(table(el).isExpanded("m-drinks")).toBe(false);
  expect(table(el).isExpanded("m-drinks/m-beer")).toBe(false);
  expect(edits).toEqual([{ path: [] }]);
});

it("A462 Structure cascade follows paths and preserves shared ticks", async () => {
  const el = await mount({ selecting: true, selected: ["m-drinks/m-lager"] });
  await toggle(el, "m-drinks");
  await toggle(el, "m-drinks/m-beer");
  await toggle(el, "m-fav");
  await toggle(el, "m-fav/m-fav-drinks");
  await toggle(el, "m-fav/m-fav-drinks/m-beer");
  await toggle(el, "m-drinks");
  expect(table(el).isExpanded("m-drinks/m-beer")).toBe(false);
  expect(table(el).isExpanded("m-fav/m-fav-drinks/m-beer")).toBe(true);
  expect((item(el, "select-m-fav/m-fav-drinks/m-lager") as HTMLInputElement).checked).toBe(true);
  expect(el.selected).toEqual(["m-drinks/m-lager"]);
  await toggle(el, "m-drinks");
  expect(table(el).isExpanded("m-drinks/m-beer")).toBe(false);
  expect((item(el, "select-m-drinks/m-lager") as HTMLInputElement).checked).toBe(true);
});

it("A462 Structure filter permits closing root and resetting current", async () => {
  const el = await mount({ current: ["m-drinks", "m-beer"] });
  const edits = listen(el, "wt-structure-edit");
  await chooseOption(inTable(el, 'wt-combobox[data-filter="available"]')!, "yes");
  await settle(el);
  const chevron = row(el, "root")!.querySelector<HTMLButtonElement>(".tree-toggle");
  expect(chevron).not.toBeNull();
  chevron!.click();
  await settle(el);
  expect(drawn(el)).toEqual(["root"]);
  expect(edits).toEqual([{ path: [] }]);
});

it("A462 Structure explicit current reveals through a closed root without opening another path", async () => {
  const el = await mount();
  await el.setExpanded("root", false);
  await settle(el);
  expect(drawn(el)).toEqual(["root"]);
  el.current = ["m-drinks", "m-beer"];
  await settle(el);
  expect(table(el).isExpanded("root")).toBe(true);
  expect(drawn(el)).toContain("m-drinks/m-beer/m-lager-2");
  expect(table(el).isExpanded("m-fav")).toBe(false);
});

describe("names holding replacement patterns or another placeholder", () => {
  const burger = "Burger $& {index} {total}";
  const lemon = "Lemon $& {section} {list}";
  const drinks = "Drinks $& {list}";
  const lunch = "Lunch $& {name}";

  beforeEach(() => {
    const before = currentLocale();
    setLocale("en");
    onTestFinished(() => setLocale(before));
  });

  function trapNodes(): MenuStructureNode[] {
    const section = drinksNode("m-drinks");
    section.internalName = drinks;
    section.children = section.children!.map((child) =>
      child.memberId === "m-beer" ? { ...child, internalName: "Beer $&" } : child,
    );
    return [productNode("m-burger", "p-burger"), section, { ...wines(), internalName: "Wines $&" }];
  }

  const mountTrap = (props: Partial<MenuStructureTable> = {}) =>
    mount({
      nodes: trapNodes(),
      products: [
        product("p-lager", "Lager"),
        product("p-lemonade", lemon),
        product("p-burger", burger),
        product("p-rioja", "Rioja"),
      ],
      menuName: lunch,
      ...props,
    });

  it("announces a reorder with the name as written", async () => {
    const el = await mountTrap();
    await press(el, "m-burger", "ArrowDown");
    expect(announced(el)).toBe(`${burger} moved to position 2 of 3`);
  });

  it("announces a move into a section with both names as written", async () => {
    const el = await mountTrap();
    await toggle(el, "m-drinks");
    await press(el, "m-drinks/m-lemonade", "ArrowRight");
    expect(announced(el)).toBe(`${lemon} moved into Beer $&`);
  });

  it("announces a move out of a section with both names as written", async () => {
    const el = await mountTrap();
    await toggle(el, "m-drinks");
    await press(el, "m-drinks/m-lemonade", "ArrowLeft");
    expect(announced(el)).toBe(`${lemon} moved out to ${lunch}`);
  });

  it("labels a row's toggle, colour, included menu and row box with the names as written", async () => {
    const el = await mountTrap();
    expect(row(el, "m-drinks")!.querySelector(".row-activate")!.getAttribute("aria-label")).toBe(
      `Show what is in ${drinks}`,
    );
    expect(
      row(el, "m-drinks")!
        .querySelector('[data-test="color-m-drinks"]')!
        .getAttribute("aria-label"),
    ).toBe(`Change the colour of ${drinks}`);
    expect(nameOf(el, "included-wine")).toBe("Menu: Wines $&");
    expect(item(el, "source-included-wine").textContent!.trim()).toBe("Open Wines $&");
    await toggle(el, "m-drinks");
    el.selecting = true;
    await settle(el);
    expect(item(el, "select-m-drinks/m-lemonade").getAttribute("aria-label")).toBe(
      `${lemon}, in ${drinks}`,
    );
  });
});

it("shows only Name, Price and pinned Actions even with an old column preference", async () => {
  localStorage.setItem("waitron.menu-structure.table:columns", '{"price":false,"available":true}');
  const el = await mount({ reordering: false });
  expect(all(el, "thead th").map((heading) => heading.textContent!.trim())).toEqual([
    t("members.name"),
    t("set_menus.price"),
    t("members.actions"),
  ]);
  expect(inTable(el, 'thead th[data-pinned="end"]')?.textContent?.trim()).toBe(
    t("members.actions"),
  );
  expect(inTable(el, ".columns-trigger")).toBeNull();
});

it.each(
  [390, 600, 700, 1280].flatMap((width) => ["en-GB", "es-ES"].map((locale) => ({ width, locale }))),
)(
  "keeps long Structure names and availability readable before Actions ($width px, $locale)",
  async ({ width, locale }) => {
    const before = currentLocale();
    onTestFinished(() => setLocale(before));
    setLocale(locale);
    await page.viewport(width, 844);
    const el = await mount({
      menuName: "Weekday lunch from Monday to Friday with cakes and drinks included ".repeat(
        width === 1280 ? 4 : 1,
      ),
      nodes: [{ ...drinksNode("m-drinks"), internalName: LONG_MENU_NAME }],
      products: products.map((p) => ({
        ...p,
        name: "UnbrokenProductNameThatAManagerMustReadWithoutScrolling",
        available: false,
      })),
      current: ["m-drinks"],
    });
    await vi.waitFor(() => {
      const root = table(el).shadowRoot!;
      const scroll = root.querySelector<HTMLElement>(".scroll")!;
      const pinned = root
        .querySelector('thead th[data-pinned="end"]')!
        .getBoundingClientRect().left;
      const toggle = root.querySelector('tr[data-row-key="root"] .tree-toggle')!;
      const rect = toggle.getBoundingClientRect();
      expect(rect.width).toBeGreaterThanOrEqual(44);
      expect(rect.left).toBeGreaterThanOrEqual(scroll.getBoundingClientRect().left);
      const hit = root.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      expect(toggle.contains(hit)).toBe(true);
      const names = [...root.querySelectorAll('[data-test="name"], [data-test="root-name"]')];
      expect(names.length).toBeGreaterThan(2);
      if (width < 800) {
        for (const name of names) {
          const range = document.createRange();
          range.selectNodeContents(name);
          for (const line of range.getClientRects()) {
            expect(line.right, name.textContent!).toBeLessThanOrEqual(pinned + 1);
            expect(line.width).toBeGreaterThan(0);
          }
        }
        const badges = [...root.querySelectorAll('[part~="structure-unavailable"]')];
        expect(badges.length).toBeGreaterThan(0);
        for (const badge of badges) {
          const bounds = badge.getBoundingClientRect();
          expect(bounds.right, badge.textContent!).toBeLessThanOrEqual(pinned + 1);
          expect(bounds.width).toBeGreaterThan(0);
          const range = document.createRange();
          range.selectNodeContents(badge);
          const lines = [...range.getClientRects()].filter((rect) => rect.width > 0);
          expect(new Set(lines.map((rect) => rect.top)).size, badge.textContent!).toBe(1);
          expect(lines[0]!.right).toBeLessThanOrEqual(bounds.right);
        }
        expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
      } else {
        expect(scroll.scrollWidth).toBeGreaterThan(scroll.clientWidth);
        const range = document.createRange();
        range.selectNodeContents(names[0]!);
        expect(new Set([...range.getClientRects()].map((rect) => rect.top)).size).toBe(1);
      }
    });
    const menu = inTable(el, '[data-test="actions-root"]')!;
    const trigger = menu.shadowRoot!.querySelector("button")!;
    await vi.waitFor(() => {
      const box = trigger.getBoundingClientRect();
      expect(
        trigger.contains(
          menu.shadowRoot!.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
        ),
        JSON.stringify({ x: box.x, y: box.y, width: box.width, height: box.height }),
      ).toBe(true);
    });
  },
);
