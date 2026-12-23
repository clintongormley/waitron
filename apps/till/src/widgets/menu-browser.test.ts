import { bill as setMenuBill, daily, special, splitSquid } from "../../test/set-menu-widgets.js";
import { endSlideOf, mediaTestReference } from "@waitron/ui/src/test-helpers.js";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  currentContentLanguages,
  setContentLanguages,
  type WtIcon,
  type WtInput,
} from "@waitron/ui";
import { CALENDAR_COLOURS, formatMoney, DEFAULT_HOME_ORDER, setMenuCopyOf } from "@waitron/shared";
import { EACH_UNIT_ID } from "@waitron/menu/src/unit-validation.js";
import type { DocumentMember, DocumentTile } from "@waitron/shared";
import { countText, currentLocale, setLocale } from "../i18n/t.js";
import { WorkingOrderStore } from "../state/working-order.js";
import {
  blurAll,
  clearOf,
  cleanupWidgets,
  expectSlidesAway,
  extraStepButton,
  loadPhoneFont,
  measured,
  mountWidget,
  PHONE_FONT,
  shownLines,
  textRects,
  type Theme,
} from "./test-helpers.js";
import { TillMenuBrowser } from "./menu-browser.js";
import type { OwnSetMenuOffers } from "../state/set-menus.js";
import { burger as tableBurger } from "../screens/till-table-order-screen.test-helpers.js";
import type { ModifierConfirmDetail } from "./modifier-picker.js";
import { sellingValuesOf, type TillProduct, type TillZoneMenu } from "../api/menu-api.js";

const EACH = {
  staffName: "Staff unit",
  staffAbbreviation: "su",
  id: EACH_UNIT_ID,
  name: { es: "each (es)", en: "each" },
  abbreviation: { es: "pc", en: "ea" },
  precision: 0,
  hardwareUnit: null,
};

function product(key: string, name: string, extra: Partial<TillProduct> = {}): TillProduct {
  return {
    id: `p-${key}`,
    productId: `p-${key}`,
    menuItemId: `mi-${key}`,
    menuVersionId: "v1",
    available: true,
    name,
    customerName: { es: `${name} card` },
    kitchenName: `${name} KDS`,
    unit: EACH,
    unitPrice: "1.50",
    category: null,
    allergens: null,
    ...extra,
  };
}

const java = product("java", "Java");
const lemonade = product("lemonade", "Lemonade");
const cola = product("cola", "Cola");
const cask = product("cask", "Cask");
const water = product("water", "Water");
const toast = product("toast", "Toast");
const burger = product("burger", "Burger", { available: false });
const almonds = product("almonds", "Almonds", {
  unitPrice: "10.00",
  unit: {
    staffName: "Staff unit",
    staffAbbreviation: "su",
    id: "unit-kg",
    name: { es: "kg" },
    abbreviation: { es: "kg" },
    precision: 3,
    hardwareUnit: "kg",
  },
});
const wine = product("wine", "Wine", {
  variants: [
    {
      ...sellingValuesOf(java),
      id: "v-glass",
      name: "Glass",
      unitPrice: "3.00",
      available: true,
    },
  ],
});

function member(key: string): DocumentMember {
  return { kind: "product", menuItemId: `mi-${key}`, productId: `p-${key}` };
}

function section(
  id: string,
  internalName: string,
  names: Record<string, string>,
  members: DocumentMember[],
  color: Extract<DocumentMember, { kind: "section" }>["color"] = null,
  image: string | null = null,
): DocumentMember {
  return { kind: "section", sectionId: id, internalName, names, image, color, members };
}

// Every section's internal name and each of its customer names are different texts, so a reader of
// the wrong one fails (D3).
const beer = section("sec-beer", "beer-internal", { en: "Beer (EN)", es: "Beer (ES)" }, [
  member("cask"),
  member("ghost"),
]);
const drinks = section("sec-drinks", "drinks-internal", { en: "Drinks (EN)", es: "Drinks (ES)" }, [
  member("cola"),
  member("lemonade"),
  beer,
]);
const food = section("sec-food", "food-internal", { es: "Comfort meals (ES)" }, [
  member("almonds"),
  member("burger"),
  member("wine"),
  member("ghost"),
]);
const favourites = section(
  "sec-fav",
  "fav-internal",
  { en: "Favourites (EN)", es: "Favourites (ES)" },
  [member("lemonade"), member("java")],
);
// Its one member has no offer, so it holds nothing to order.
const empty = section("sec-empty", "empty-internal", { en: "Empty (EN)" }, [member("ghost")]);
const plain = section("sec-plain", "plain-internal", {}, [member("toast")]);

const productTile = (key: string): DocumentTile => ({ kind: "product", productId: `p-${key}` });
const sectionTile = (id: string): DocumentTile => ({ kind: "section", sectionId: id });

const HOME_TILES: DocumentTile[] = [
  productTile("java"),
  productTile("burger"),
  sectionTile("sec-drinks"),
  productTile("ghost"),
  sectionTile("sec-empty"),
  productTile("water"),
];
const FOUR_TILES: DocumentTile[] = [
  productTile("java"),
  productTile("burger"),
  productTile("cola"),
  productTile("water"),
];
const COUNTER_TILES: DocumentTile[] = [sectionTile("sec-beer"), productTile("almonds")];

function withShortcuts(tiles: DocumentTile[]): Pick<TillZoneMenu, "home"> {
  return {
    home: {
      shortcuts: tiles,
      order: DEFAULT_HOME_ORDER,
    },
  };
}

function lunch(overrides: Partial<TillZoneMenu> = {}): TillZoneMenu {
  return {
    id: "menu-lunch",
    name: "Lunch",
    isDefault: true,
    orderable: true,
    endedPeriodName: null,
    audience: "customer",
    versionId: "v1",
    structure: {
      members: [favourites, drinks, food, empty, plain, member("water"), member("ghost")],
    },
    ...withShortcuts(HOME_TILES),
    ...overrides,
  };
}

const cake = product("cake", "Cake", { available: false });

const PRODUCTS = [java, lemonade, cola, cask, water, toast, burger, almonds, wine, cake];

/** Burger is placed under Food and under a section whose every product is sold out. */
function soldOutMenu(): TillZoneMenu {
  const soldOut = section("sec-soldout", "soldout-internal", { en: "Sold out (EN)" }, [
    member("burger"),
    member("cake"),
  ]);
  return lunch({
    structure: { members: [food, soldOut, member("water")] },
    ...withShortcuts([sectionTile("sec-soldout"), productTile("water")]),
  });
}

type Button = HTMLElement & { disabled: boolean };

async function mount(
  props: Partial<TillMenuBrowser> = {},
): Promise<{ el: TillMenuBrowser; host: HTMLElement; store: WorkingOrderStore }> {
  const store = new WorkingOrderStore();
  const { el, host } = await mountWidget<TillMenuBrowser>("till-menu-browser", {
    menu: lunch(),
    products: PRODUCTS,
    store,
    ...props,
  });
  return { el, host, store };
}

function root(el: TillMenuBrowser): ShadowRoot {
  return el.shadowRoot!;
}

function regions(el: TillMenuBrowser): string[] {
  return [...root(el).querySelectorAll<HTMLElement>("[data-region]")].map(
    (region) => region.dataset.region!,
  );
}

function entries(el: TillMenuBrowser, region: string): Button[] {
  return [...root(el).querySelectorAll<Button>(`[data-region="${region}"] wt-button[data-kind]`)];
}

function names(buttons: Button[]): string[] {
  return buttons.map((button) => button.querySelector(".name")!.textContent!.trim());
}

function entry(el: TillMenuBrowser, region: string, name: string): Button {
  const found = entries(el, region).find(
    (button) => button.querySelector(".name")!.textContent!.trim() === name,
  );
  if (!found) throw new Error(`no ${region} entry named ${name}`);
  return found;
}

async function tap(el: TillMenuBrowser, button: HTMLElement): Promise<void> {
  button.click();
  await el.updateComplete;
}

/** Each step by its name: Home's is its label, since it shows only an icon. */
function breadcrumb(el: TillMenuBrowser): string {
  return [...root(el).querySelectorAll("nav.breadcrumb li")]
    .map((item) => {
      const step = item.querySelector("wt-button, [aria-current]")!;
      return step.getAttribute("aria-label") ?? step.textContent!.trim();
    })
    .join(" › ");
}

/** Sets the host's width and waits for the layout to follow. */
async function widen(host: HTMLElement, width: number): Promise<void> {
  host.style.width = `${width}px`;
  await new Promise((resolve) => requestAnimationFrame(resolve));
}

/** How many column tracks a grid lays out. */
function tracks(grid: HTMLElement): number {
  return getComputedStyle(grid).gridTemplateColumns.split(" ").length;
}

/** A region's entries in the order a person reads them: row by row, left to right. */
function readingOrder(el: TillMenuBrowser, region: string): string[] {
  const placed = entries(el, region).map((button) => ({
    name: button.querySelector(".name")!.textContent!.trim(),
    box: button.getBoundingClientRect(),
  }));
  placed.sort((a, b) => Math.round(a.box.top - b.box.top) || a.box.left - b.box.left);
  return placed.map(({ name }) => name);
}

async function search(el: TillMenuBrowser, text: string): Promise<void> {
  const input = root(el).querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
  input.value = text;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
}

function notice(el: TillMenuBrowser): string | null {
  return (
    root(el)
      .querySelector("wt-banner[variant=floating-dismissible][role='alert']")
      ?.textContent?.trim() ?? null
  );
}

afterEach(() => {
  setLocale("en-GB");
  cleanupWidgets();
});

describe("set-menu folders", () => {
  const dailyMember = { kind: "set_menu", menuId: daily.menuId, name: daily.name } as const;
  const sectionWithSetMenu = section("fixed-price", "Lunch choices", {}, [dailyMember]);
  const menu = lunch({ structure: { members: [sectionWithSetMenu] } });

  it("opens a set menu nested in a section with no ordinary dishes", async () => {
    const { el } = await mount({
      menu,
      setMenuCopies: [{ copy: daily, versionId: "lunch" }],
    });
    await tap(el, entry(el, "structure", "Lunch choices"));
    await tap(el, entry(el, "section", daily.name));
    const folder = root(el).querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "till-set-menu-folder",
    )!;
    await folder.updateComplete;
    expect(folder.shadowRoot!.textContent).toContain("€14.00");
  });

  it.each([
    { placement: "at the top level", members: [dailyMember] },
    { placement: "in a section", members: [sectionWithSetMenu] },
    { placement: "in two places", members: [dailyMember, sectionWithSetMenu] },
  ])("finds a set menu placed $placement by its exact name", async ({ members }) => {
    const { el } = await mount({
      menu: lunch({ structure: { members } }),
      setMenuCopies: [{ copy: daily, versionId: "lunch" }],
    });
    const nested = members[0]?.kind === "section";
    if (nested) await tap(el, entry(el, "structure", "Lunch choices"));
    expect(names(entries(el, nested ? "section" : "structure"))).toContain("Daily menu");

    await search(el, "Daily menu");
    expect(names(entries(el, "results"))).toEqual(["Daily menu"]);
    const result = entry(el, "results", "Daily menu");
    expect(result.dataset.kind).toBe("set_menu");
    expect(result.querySelector(".price")!.textContent).toBe("€14.00");
    await tap(el, result);
    expect(root(el).querySelector("till-set-menu-folder")).toHaveProperty("copy", daily);
  });

  it("keeps a bill's recorded folder while the picker waits for a menu choice", async () => {
    const { el } = await mount({
      setMenuCopies: [{ copy: daily, versionId: "lunch" }],
      setMenuBill,
    });
    el.hasMenuBox = true;
    el.menu = undefined;
    await el.updateComplete;
    expect(root(el).querySelector('slot[name="menu-picker"]')).not.toBeNull();
    await tap(el, entry(el, "structure", "Set menus"));
    await tap(el, entry(el, "section", daily.name));
    const folder = root(el).querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "till-set-menu-folder",
    )!;
    await folder.updateComplete;
    expect(folder.shadowRoot!.textContent).toContain("€14.00");
  });

  it("drafts a whole set-menu dish with the recorded offer and that offer's course", async () => {
    const { el, store } = await mount({
      menu,
      setMenuCopies: [{ copy: daily, versionId: "lunch" }],
      setMenuBill,
    });
    await tap(el, entry(el, "structure", "Lunch choices"));
    await tap(el, entry(el, "section", daily.name));
    const folder = root(el).querySelector("till-set-menu-folder")!;
    await folder.updateComplete;
    await userEvent.click(page.elementLocator(folder).getByRole("button", { name: /Soup/ }));
    expect(store.lines).toMatchObject([
      {
        quantity: "1",
        setMenuId: daily.menuId,
        noMerge: true,
        courseId: "starter",
        product: { menuItemId: "soup", menuVersionId: "lunch" },
      },
    ]);
  });

  it("adds a dish tapped in a folder with no question when no set menu has a place", async () => {
    const { el, store } = await mount({
      menu: lunch({
        structure: { members: [{ kind: "set_menu", menuId: special.menuId, name: special.name }] },
      }),
      setMenuCopies: [daily, special].map((copy) => ({ copy, versionId: "lunch" })),
      setMenuBill: {
        ...setMenuBill,
        dishes: [
          ...setMenuBill.dishes,
          {
            lineId: "sent-sea-bass",
            setMenuLineId: "special-1",
            place: 0,
            productId: "product-sea-bass",
            variantId: null,
            priceCents: 0,
            countsAsCourseId: "main",
            movable: true,
          },
        ],
      },
    });
    await tap(el, entry(el, "structure", special.name));
    const folder = root(el).querySelector("till-set-menu-folder")!;
    await folder.updateComplete;
    await userEvent.click(page.elementLocator(folder).getByRole("button", { name: /Sea bass/ }));
    expect(store.lines).toMatchObject([
      {
        quantity: "1",
        setMenuId: special.menuId,
        product: { menuItemId: "sea-bass", menuVersionId: "lunch", unitPrice: "0.00" },
      },
    ]);
    expect(root(el).querySelector("[data-set-menu-place]")).toBeNull();
  });

  it("ignores a set-menu dish picked while edits are locked, or one that is sold out", async () => {
    const { el, store } = await mount({
      menu: lunch({ structure: { members: [dailyMember] } }),
      setMenuCopies: [{ copy: daily, versionId: "lunch" }],
      setMenuBill: {
        ...setMenuBill,
        setMenus: setMenuBill.setMenus.filter(({ lineId }) => lineId === "daily-1"),
      },
    });
    await tap(el, entry(el, "structure", daily.name));
    const folder = root(el).querySelector("till-set-menu-folder")!;
    const pick = (offer: (typeof daily.offers)[number]) =>
      folder.dispatchEvent(
        new CustomEvent("pick-set-menu-dish", {
          detail: { setMenuId: daily.menuId, versionId: "lunch", offer },
          bubbles: true,
          composed: true,
        }),
      );
    const unlock = store.lockEdits();
    pick(daily.offers[1]!);
    unlock();
    pick(daily.offers[3]!);
    await el.updateComplete;
    expect(store.lines).toEqual([]);
    expect(root(el).querySelector("[data-set-menu-place]")).toBeNull();
    pick(daily.offers[0]!);
    expect(store.lines).toMatchObject([{ product: { menuItemId: "soup" } }]);
  });

  it("goes back from a held set menu to the list of held set menus", async () => {
    const { el } = await mount({
      setMenuCopies: [{ copy: daily, versionId: "lunch" }],
      setMenuBill,
    });
    await tap(el, entry(el, "structure", "Set menus"));
    await tap(el, entry(el, "section", daily.name));
    const back = () => tap(el, root(el).querySelector<HTMLElement>("nav.set-menu-back wt-button")!);
    await back();
    expect(root(el).querySelector("till-set-menu-folder")).toBeNull();
    expect(names(entries(el, "section"))).toEqual([daily.name]);
    await back();
    expect(entries(el, "section")).toEqual([]);
    expect(names(entries(el, "structure"))).toContain("Set menus");
  });

  it("closes an open set menu that the bill no longer offers", async () => {
    const { el } = await mount({
      menu: lunch({ structure: { members: [dailyMember, member("java")] } }),
      setMenuCopies: [daily, special].map((copy) => ({ copy, versionId: "lunch" })),
    });
    await tap(el, entry(el, "structure", daily.name));
    expect(root(el).querySelector("till-set-menu-folder")).not.toBeNull();
    el.setMenuCopies = [{ copy: special, versionId: "lunch" }];
    await el.updateComplete;
    expect(root(el).querySelector("till-set-menu-folder")).toBeNull();
    expect(names(entries(el, "structure"))).toEqual(["Java"]);
  });

  it("closes an open set menu when the till switches to another menu", async () => {
    const { el } = await mount({
      menu: lunch({ structure: { members: [sectionWithSetMenu] } }),
      setMenuCopies: [{ copy: daily, versionId: "lunch" }],
    });
    await tap(el, entry(el, "structure", "Lunch choices"));
    await tap(el, entry(el, "section", daily.name));
    expect(root(el).querySelector("till-set-menu-folder")).not.toBeNull();
    el.menu = lunch({ id: "menu-dinner", structure: { members: [member("java")] } });
    await el.updateComplete;
    expect(root(el).querySelector("till-set-menu-folder")).toBeNull();
    expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
    expect(names(entries(el, "structure"))).toEqual(["Java"]);
  });

  describe("under a menu filter", () => {
    const noMeat = { diets: ["no-meat"], exclude: {} } as const;
    const specialMember = { kind: "set_menu", menuId: special.menuId, name: special.name } as const;
    const meatFree = (copy: typeof special) => ({
      ...copy,
      offers: copy.offers.map((offer) =>
        offer.id === "sea-bass"
          ? { ...offer, dietaryDeclarations: ["vegetarian" as const] }
          : offer,
      ),
    });
    const mountFiltered = (members: DocumentMember[], copy = special) =>
      mount({
        menu: lunch({ structure: { members: [...members, member("java")] } }),
        products: [java],
        unfilteredProducts: PRODUCTS,
        filters: noMeat,
        setMenuCopies: [{ copy, versionId: "lunch" }],
      });
    const greyed = (tile: Button) => [
      tile.hasAttribute("data-filtered"),
      tile.disabled,
      tile.querySelector(".kind")?.textContent?.trim(),
    ];

    it("greys a set menu with a course the filter empties, on home and in search", async () => {
      const { el } = await mountFiltered([specialMember]);
      const tile = entry(el, "structure", special.name);
      expect(greyed(tile)).toEqual([true, true, "Nothing matches the filter"]);
      await tap(el, tile);
      expect(root(el).querySelector("till-set-menu-folder")).toBeNull();

      await search(el, special.name);
      expect(greyed(entry(el, "results", special.name))).toEqual([
        true,
        true,
        "Nothing matches the filter",
      ]);
    });

    it("greys a section holding only set menus the filter rules out", async () => {
      const { el } = await mountFiltered([
        section("fixed-price", "Lunch choices", {}, [specialMember]),
      ]);
      expect(greyed(entry(el, "structure", "Lunch choices"))).toEqual([
        true,
        true,
        "Nothing matches the filter",
      ]);
      el.filters = { diets: [], exclude: {} };
      await el.updateComplete;
      expect(greyed(entry(el, "structure", "Lunch choices"))).toEqual([false, false, undefined]);
    });

    const vegetarian = (copy: typeof daily) => ({
      ...copy,
      offers: copy.offers.map((offer) => ({
        ...offer,
        dietaryDeclarations: ["vegetarian" as const],
      })),
    });
    const mountHeld = (first = daily) =>
      mount({
        products: [java],
        unfilteredProducts: PRODUCTS,
        filters: noMeat,
        setMenuBill,
        setMenuCopies: [first, special].map((copy) => ({ copy, versionId: "lunch" })),
      });

    it("greys the held Set menus folder when every held set menu is ruled out", async () => {
      const { el } = await mountHeld();
      const folder = entry(el, "structure", "Set menus");
      expect(greyed(folder)).toEqual([true, true, "Nothing matches the filter"]);
      await tap(el, folder);
      expect(entries(el, "section")).toEqual([]);
    });

    it("keeps the held folder while one held set menu matches, and greys the other", async () => {
      const { el } = await mountHeld(vegetarian(daily));
      const folder = entry(el, "structure", "Set menus");
      expect(greyed(folder)).toEqual([false, false, undefined]);
      await tap(el, folder);
      expect(entries(el, "section").map(greyed)).toEqual([
        [false, false, undefined],
        [true, true, "Nothing matches the filter"],
      ]);
    });

    it("keeps a set menu whose every course keeps a choice, and greys the ruled-out choice", async () => {
      const { el } = await mountFiltered([specialMember], meatFree(special));
      const tile = entry(el, "structure", special.name);
      expect(greyed(tile)).toEqual([false, false, undefined]);
      await tap(el, tile);
      const folder = root(el).querySelector("till-set-menu-folder")!;
      await folder.updateComplete;
      expect(
        Array.from(folder.shadowRoot!.querySelectorAll<Button>("wt-button"), (button) => [
          button.textContent!.replace(/\s+/g, " ").trim(),
          button.disabled,
        ]),
      ).toEqual([
        ["Sirloin Included · Nothing matches the filter", true],
        ["Sea bass Included", false],
      ]);
    });

    it("greys a set menu whose course's only matching choice is sold out", async () => {
      const allowed = meatFree(special);
      const soldOutMatch = {
        ...allowed,
        offers: allowed.offers.map((offer) =>
          offer.id === "sea-bass" ? { ...offer, available: false } : offer,
        ),
      };
      const { el } = await mountFiltered([specialMember], soldOutMatch);
      expect(greyed(entry(el, "structure", special.name))).toEqual([
        true,
        true,
        "Nothing matches the filter",
      ]);
      el.filters = { diets: [], exclude: {} };
      await el.updateComplete;
      expect(greyed(entry(el, "structure", special.name))).toEqual([false, false, undefined]);
    });

    const mountSplit = (copy: ReturnType<typeof splitSquid>) =>
      mount({
        menu: lunch({
          structure: { members: [{ kind: "set_menu", menuId: copy.menuId, name: copy.name }] },
        }),
        products: [java],
        filters: { diets: [], exclude: { milk: "all" } },
        setMenuCopies: [{ copy, versionId: "lunch" }],
      });

    it("greys a set menu whose course keeps only a dish's size that counts to another course", async () => {
      const copy = splitSquid({ small: { milk: {} }, large: {} });
      const { el } = await mountSplit(copy);
      const tile = entry(el, "structure", copy.name);
      expect(greyed(tile)).toEqual([true, true, "Nothing matches the filter"]);
      await tap(el, tile);
      expect(root(el).querySelector("till-set-menu-folder")).toBeNull();
    });

    it("keeps a set menu whose course keeps a dish's size counting to it", async () => {
      const copy = splitSquid({ small: {}, large: { milk: {} } });
      const { el } = await mountSplit(copy);
      const tile = entry(el, "structure", copy.name);
      expect(greyed(tile)).toEqual([false, false, undefined]);
      await tap(el, tile);
      expect(root(el).querySelector("till-set-menu-folder")).not.toBeNull();
    });

    it("leaves a course with nothing to pick even unfiltered out of the filter's judgement", async () => {
      const dailyMember = { kind: "set_menu", menuId: daily.menuId, name: daily.name } as const;
      expect(daily.offers.filter((offer) => offer.countsAsCourseId === "drink")).toEqual([
        expect.objectContaining({ name: "Water", available: false }),
      ]);
      const { el } = await mountFiltered([dailyMember], vegetarian(daily));
      expect(greyed(entry(el, "structure", daily.name))).toEqual([false, false, undefined]);
    });

    it("finds a section holding only set menus by its name, greyed while the filter rules them out", async () => {
      const { el } = await mountFiltered([
        section("fixed-price", "Lunch choices", {}, [specialMember]),
      ]);
      await search(el, "Lunch choices");
      expect(greyed(entry(el, "results", "Lunch choices"))).toEqual([
        true,
        true,
        "Nothing matches the filter",
      ]);
      el.filters = { diets: [], exclude: {} };
      await el.updateComplete;
      expect(greyed(entry(el, "results", "Lunch choices"))).toEqual([false, false, undefined]);
    });

    it("prices a set-menu dish's picker from only the sizes the filter allows", async () => {
      const base = special.offers[1]!;
      const size = (id: string, price: string, allergens: TillProduct["allergens"]) => ({
        ...base,
        id,
        name: id,
        unitPrice: price,
        allergens,
        menuPrice: null,
        pricingUnit: "each" as const,
      });
      const cava = {
        ...base,
        id: "cava",
        name: "Cava",
        countsAsCourseId: null,
        variants: [size("cava-glass", "2.00", { milk: {} }), size("cava-bottle", "3.00", {})],
        variantCountsAs: { "cava-glass": "main", "cava-bottle": "main" },
      };
      const { el } = await mount({
        menu: lunch({ structure: { members: [specialMember] } }),
        products: [java],
        filters: { diets: [], exclude: { milk: "all" } },
        setMenuCopies: [{ copy: { ...special, offers: [cava] }, versionId: "lunch" }],
      });
      await tap(el, entry(el, "structure", special.name));
      const folder = root(el).querySelector("till-set-menu-folder")!;
      await folder.updateComplete;
      await userEvent.click(page.elementLocator(folder).getByRole("button", { name: /Cava/ }));
      await el.updateComplete;
      const picker = root(el).querySelector("till-modifier-picker")!;
      await picker.updateComplete;
      const topBar = picker.shadowRoot!.querySelector("wt-top-bar")!;
      await topBar.updateComplete;
      expect(topBar.shadowRoot!.querySelector(".subtitle")!.textContent!.trim()).toBe(
        `+${formatMoney("3.00", currentLocale())}`,
      );
    });

    it("Escape on a dish's options beside the order column closes them at once, and they slide away", async () => {
      const base = special.offers[1]!;
      const size = (id: string, price: string) => ({
        ...base,
        id,
        name: id,
        unitPrice: price,
        menuPrice: null,
        pricingUnit: "each" as const,
      });
      const cava = {
        ...base,
        id: "cava",
        name: "Cava",
        countsAsCourseId: null,
        variants: [size("cava-glass", "2.00"), size("cava-bottle", "3.00")],
        variantCountsAs: { "cava-glass": "main", "cava-bottle": "main" },
      };
      const { el } = await mount({
        menu: lunch({ structure: { members: [specialMember] } }),
        products: [java],
        setMenuCopies: [{ copy: { ...special, offers: [cava] }, versionId: "lunch" }],
        readOrderSheetInsets: () => ({ start: 200, end: 0 }),
      });
      el.style.setProperty("--wt-duration-move", "9s");
      await tap(el, entry(el, "structure", special.name));
      const folder = root(el).querySelector("till-set-menu-folder")!;
      await folder.updateComplete;
      await userEvent.click(page.elementLocator(folder).getByRole("button", { name: /Cava/ }));
      await el.updateComplete;
      const picker = root(el).querySelector("till-modifier-picker")!;
      await picker.updateComplete;
      const dialog = picker.shadowRoot!.querySelector("wt-dialog")!;
      await dialog.updateComplete;
      expect(dialog.querySelector("wt-full-screen-panel[rising]")).not.toBeNull();
      await endSlideOf(picker);
      await userEvent.keyboard("{Escape}");
      await vi.waitFor(() => expect(dialog.open).toBe(false));
      await el.updateComplete;
      await expectSlidesAway(picker);
    });

    it("adds nothing for a set-menu dish the filter rules out", async () => {
      const { el, store } = await mountFiltered([specialMember], meatFree(special));
      await tap(el, entry(el, "structure", special.name));
      root(el)
        .querySelector("till-set-menu-folder")!
        .dispatchEvent(
          new CustomEvent("pick-set-menu-dish", {
            detail: { setMenuId: special.menuId, versionId: "lunch", offer: special.offers[0] },
            bubbles: true,
            composed: true,
          }),
        );
      await el.updateComplete;
      expect(store.lines).toEqual([]);
      expect(root(el).querySelector("till-modifier-picker")).toBeNull();
    });
  });

  describe("a correction published while a set-menu dish is being added", () => {
    const declared = (allergens: TillProduct["allergens"], variants = false) => {
      const dish = { ...daily.offers[1]!, allergens: allergens ?? null };
      if (!variants) return dish;
      const offeredModifiers = tableBurger.offeredModifiers!.map((list) =>
        list.kind === "options"
          ? { ...list, publishedDefaultLabelId: list.defaultLabelId }
          : {
              ...list,
              items: list.items.map((item) => ({ ...item, image: null, available: true })),
            },
      );
      const withChoices = { ...dish, offeredModifiers };
      const rare = {
        ...withChoices,
        id: "rare",
        name: "Rare",
        menuPrice: null,
        pricingUnit: "each" as const,
      };
      return { ...withChoices, variants: [rare], variantCountsAs: { rare: "main" } };
    };
    const none = declared({});
    /** Only Daily's recorded version answers, as a till's own offers do. */
    const corrected = (offer = declared({ milk: {} })): OwnSetMenuOffers =>
      vi.fn((line) =>
        line.setMenuId === daily.menuId && line.menuVersionId === "lunch" ? offer : undefined,
      );

    async function mountCorrectedFolder(
      offer = none,
      onBill = false,
      filters: TillMenuBrowser["filters"] = { diets: [], exclude: {} },
      others: (typeof daily.offers)[number][] = [],
    ) {
      const copy = { ...daily, offers: [offer, ...others] };
      const withDaily = { ...setMenuBill, copies: [setMenuCopyOf(copy, "lunch")], dishes: [] };
      withDaily.setMenus = withDaily.setMenus.filter(({ copyId }) => copyId === daily.key);
      const mounted = await mount({
        menu: lunch({ structure: { members: [dailyMember] } }),
        setMenuCopies: [{ copy, versionId: "lunch" }],
        setMenuBill: onBill ? withDaily : { ...withDaily, setMenus: [] },
        ownSetMenuOffer: corrected(offer),
        filters,
      });
      const { el } = mounted;
      const tapDish = async () => {
        await tap(el, entry(el, "structure", daily.name));
        const folder = root(el).querySelector("till-set-menu-folder")!;
        await folder.updateComplete;
        await userEvent.click(page.elementLocator(folder).getByRole("button", { name: /Sirloin/ }));
        await el.updateComplete;
      };
      return { ...mounted, tapDish };
    }

    it("is taken by a dish tapped from a copy drawn before it", async () => {
      const { el, store, tapDish } = await mountCorrectedFolder();
      el.ownSetMenuOffer = corrected();
      await tapDish();
      expect(store.lines).toHaveLength(1);
      expect(store.lines[0]!.product.allergens).toEqual({ milk: {} });
    });

    const noMilk = { diets: [], exclude: { milk: "all" } } as const;
    async function openDaily(el: TillMenuBrowser) {
      await tap(el, entry(el, "structure", daily.name));
      const folder = root(el).querySelector("till-set-menu-folder")!;
      await folder.updateComplete;
      const choices = Array.from(folder.shadowRoot!.querySelectorAll<Button>("wt-button"), (b) => [
        b.textContent!.replace(/\s+/g, " ").trim(),
        b.disabled,
      ]);
      const pick = (offer: (typeof daily.offers)[number]) =>
        folder.dispatchEvent(
          new CustomEvent("pick-set-menu-dish", {
            detail: { setMenuId: daily.menuId, versionId: "lunch", offer },
            bubbles: true,
            composed: true,
          }),
        );
      return { choices, pick };
    }

    it("greys a dish the bill's own copy gives an excluded allergen, and a tap adds nothing", async () => {
      const { el, store } = await mountCorrectedFolder(none, false, noMilk);
      el.ownSetMenuOffer = corrected();
      const { choices, pick } = await openDaily(el);
      expect(choices).toEqual([
        [`Sirloin +${formatMoney("5.00", currentLocale())} · Nothing matches the filter`, true],
      ]);
      pick(none);
      await el.updateComplete;
      expect(store.lines).toEqual([]);
    });

    it("redraws a choice when the same lookup answers with a corrected copy", async () => {
      let own = none;
      const { el } = await mountCorrectedFolder(none, false, noMilk);
      el.ownSetMenuOffer = (line) => (line.setMenuId === daily.menuId ? own : undefined);
      const { choices } = await openDaily(el);
      expect(choices).toEqual([[`Sirloin +${formatMoney("5.00", currentLocale())}`, false]]);
      own = declared({ milk: {} });
      el.requestUpdate();
      await el.updateComplete;
      const folder = root(el).querySelector("till-set-menu-folder")!;
      await folder.updateComplete;
      expect(folder.shadowRoot!.querySelector<Button>("wt-button")!.disabled).toBe(true);
    });

    it("keeps live, and adds, a dish whose excluded allergen the bill's own copy drops", async () => {
      const bass = { ...declared({}), id: "sea-bass", name: "Sea bass" };
      const milky = declared({ milk: {} });
      const { el, store } = await mountCorrectedFolder(milky, false, noMilk, [bass]);
      el.ownSetMenuOffer = corrected(none);
      const { choices, pick } = await openDaily(el);
      expect(choices).toEqual([
        [`Sirloin +${formatMoney("5.00", currentLocale())}`, false],
        [`Sea bass +${formatMoney("5.00", currentLocale())}`, false],
      ]);
      pick(milky);
      await el.updateComplete;
      expect(store.lines).toMatchObject([{ product: { allergens: {} }, setMenuId: daily.menuId }]);
    });

    it("adds a folder dish one at a time, under the folder's price", async () => {
      const { el, store, tapDish } = await mountCorrectedFolder(declared({}, true), true);
      await tapDish();
      const picker = root(el).querySelector("till-modifier-picker")!;
      await picker.updateComplete;
      expect(picker.setMenuDish).toBe(true);
      expect(picker.shadowRoot!.querySelector(".dish-options-foot wt-stepper")).toBeNull();
      expect(picker.shadowRoot!.querySelector("wt-top-bar")!.subtitle).toBe(
        `+${formatMoney("5.00", currentLocale())}`,
      );
      await userEvent.click(picker.shadowRoot!.querySelector(".confirm")!);
      expect(store.lines).toMatchObject([{ quantity: "1", setMenuId: daily.menuId }]);
    });

    it("says no edit was refused when a locked order's folder dish goes to a new round", async () => {
      const { el, store, tapDish } = await mountCorrectedFolder(declared({}, true), true);
      await tapDish();
      const picker = root(el).querySelector("till-modifier-picker")!;
      await picker.updateComplete;
      const openRoundFor = vi.fn();
      el.openRoundFor = openRoundFor;
      const refused = vi.fn();
      el.addEventListener("order-edit-refused", refused);
      store.lockEdits();
      await userEvent.click(picker.shadowRoot!.querySelector(".confirm")!);
      expect(openRoundFor).toHaveBeenCalledOnce();
      expect(refused).not.toHaveBeenCalled();
    });

    it("adds a folder dish with its choices from a corrected offer", async () => {
      const { el, store, tapDish } = await mountCorrectedFolder(declared({}, true), true);
      await tapDish();
      const picker = root(el).querySelector("till-modifier-picker")!;
      await picker.updateComplete;
      picker.shadowRoot!.querySelector<HTMLElement>('wt-choice-tile[id^="variant-"]')!.click();
      el.hasMenuBox = true;
      el.menu = undefined;
      await el.updateComplete;
      el.ownSetMenuOffer = corrected(declared({ milk: {} }, true));
      await el.updateComplete;
      await picker.updateComplete;

      expect(picker.product.variants![0]!.allergens).toEqual({ milk: {} });
      const fields = picker.shadowRoot!;
      await userEvent.click(fields.querySelector("#label-list-cooked-label-rare")!);
      await userEvent.click(extraStepButton(picker, "pick-list-extras-p-bacon"));
      const note = fields
        .querySelector('[data-test="line-note"]')!
        .shadowRoot!.querySelector("textarea, input")!;
      await userEvent.fill(note, "No salt");
      await userEvent.click(fields.querySelector(".confirm")!);
      expect(store.lines).toMatchObject([
        {
          product: { variantId: "rare", allergens: { milk: {} } },
          options: [{ listId: "list-cooked", labelId: "label-rare" }],
          extras: [{ listId: "list-extras", productId: "p-bacon", price: "1.00", quantity: 2 }],
          note: "No salt",
        },
      ]);
    });
  });

  it("hides set menus on a surface without set-menu ordering", async () => {
    const { el } = await mount({ menu });
    expect(names(entries(el, "structure"))).not.toContain("Lunch choices");
    await search(el, "Daily menu");
    expect(entries(el, "results")).toEqual([]);
  });
});

describe("till-menu-browser", () => {
  it("registers as a custom element", () => {
    expect(customElements.get("till-menu-browser")).toBe(TillMenuBrowser);
  });

  it("renders nothing until it is given a menu", async () => {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillMenuBrowser>("till-menu-browser", {
      products: PRODUCTS,
      store,
    });
    expect(root(el).children).toHaveLength(0);
    el.menu = lunch();
    await el.updateComplete;
    expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
  });

  it("says no edit was refused when a locked order's dish goes to a new round", async () => {
    const openRoundFor = vi.fn();
    const { el, store } = await mount({ openRoundFor });
    const refused = vi.fn();
    el.addEventListener("order-edit-refused", refused);
    store.lockEdits();
    await tap(el, entry(el, "structure", "Water"));
    expect(openRoundFor).toHaveBeenCalledOnce();
    expect(refused).not.toHaveBeenCalled();
  });

  describe("layout", () => {
    it("puts the search first, then the shortcut grid, then the full structure", async () => {
      const { el } = await mount();
      expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
      expect(root(el).querySelector('[data-region="search"] wt-input')).not.toBeNull();
    });

    describe("the head: search, then the path", () => {
      /** Opens Drinks in a short scroller, so its path is in the head, then scrolls the tiles. */
      async function scrolled(pinned: boolean) {
        const { el, host } = await mount();
        el.toggleAttribute("pinned-head", pinned);
        Object.assign(host.style, { width: "390px", height: "100px", overflow: "auto" });
        await tap(el, entry(el, "structure", "Drinks (EN)"));
        await measured();
        const head = root(el).querySelector<HTMLElement>("[data-menu-head]")!;
        expect(head.querySelector('[data-region="search"]')).not.toBeNull();
        expect(head.querySelector("nav.breadcrumb")).not.toBeNull();
        host.scrollTop = 0;
        expect(host.scrollHeight - host.clientHeight).toBeGreaterThan(60);
        host.scrollTop = 60;
        await measured();
        return { el, host, head };
      }

      it.each([
        ["en-GB", "Search the menu"],
        ["es-ES", "Buscar en la carta"],
      ])("searches from an outlined field with a magnifier, saying %s's %s", async (lang, text) => {
        setLocale(lang);
        const { el } = await mount();
        const field = root(el).querySelector<WtInput>(
          '[data-menu-head] [data-region="search"] wt-input',
        )!;
        await field.updateComplete;
        expect(field.variant).toBe("outlined");
        const icon = field.shadowRoot!.querySelector<WtIcon>('wt-icon[name="menu-search"]')!;
        await icon.updateComplete;
        const tillMagnifier = document.createElement("wt-icon");
        tillMagnifier.name = "search";
        const comparison = el.appendChild(tillMagnifier);
        await comparison.updateComplete;
        const path = (element: typeof icon) =>
          element.shadowRoot!.querySelector("path")!.getAttribute("d");
        expect(path(icon)).toBe(path(tillMagnifier));
        comparison.remove();
        expect(icon.getBoundingClientRect().width).toBeGreaterThan(0);
        const input = field.shadowRoot!.querySelector("input")!;
        expect(input.placeholder).toBe(text);
        expect(field.shadowRoot!.querySelector(".field")!.getBoundingClientRect().height).toBe(44);
      });

      it("stays at the top of the scroller with the page colour behind it while the tiles scroll, when pinned", async () => {
        const { el, host, head } = await scrolled(true);
        expect(el.pinnedHead).toBe(true);
        expect(host.scrollTop).toBe(60);
        expect(
          Math.abs(head.getBoundingClientRect().top - host.getBoundingClientRect().top),
        ).toBeLessThanOrEqual(1);
        const probe = document.createElement("span");
        probe.style.backgroundColor = "var(--wt-color-bg)";
        host.append(probe);
        expect(getComputedStyle(head).backgroundColor).toBe(
          getComputedStyle(probe).backgroundColor,
        );
        probe.remove();
      });

      it("scrolls away with the tiles when not pinned", async () => {
        const { el, host, head } = await scrolled(false);
        expect(el.pinnedHead).toBe(false);
        expect(host.scrollTop).toBe(60);
        expect(head.getBoundingClientRect().top).toBeLessThan(
          host.getBoundingClientRect().top - 50,
        );
      });
    });

    it("shows the menu's shortcuts, in their order", async () => {
      const { el } = await mount({ menu: lunch(withShortcuts(COUNTER_TILES)) });
      expect(names(entries(el, "shortcuts"))).toEqual(["Beer (EN)", "Almonds"]);
    });

    it("accepts an empty shortcut while keeping the neighboring actions usable", async () => {
      const { el } = await mount({
        menu: lunch({
          ...withShortcuts([productTile("water"), { kind: "empty" }, sectionTile("sec-drinks")]),
        }),
      });
      expect(names(entries(el, "shortcuts"))).toEqual(["Water", "Drinks (EN)"]);
      expect(names(entries(el, "structure"))).toContain("Water");
    });

    it.each([
      ["explicit empty", { kind: "empty" }],
      ["missing offer", productTile("ghost")],
      ["not sold separately", productTile("cola")],
      ["section with nothing orderable", sectionTile("sec-empty")],
      ["missing section", sectionTile("sec-gone")],
    ] as const)("keeps a blank, untappable home cell for %s", async (_reason, tile) => {
      const { el, store } = await mount({
        menu: lunch({
          ...withShortcuts([productTile("java"), tile, productTile("water")]),
        }),
        products: PRODUCTS.map((each) =>
          each === cola ? { ...each, ordering: "not_sold_separately" } : each,
        ),
      });
      const cells = [
        ...root(el).querySelectorAll<HTMLElement>('[data-region="shortcuts"] .grid > *'),
      ];
      expect(cells.map((cell) => cell.localName)).toEqual(["wt-button", "span", "wt-button"]);
      const blank = cells[1]!;
      expect(blank.getAttribute("aria-hidden")).toBe("true");
      expect(blank.tabIndex).toBe(-1);
      expect(blank.querySelector("button, wt-button")).toBeNull();
      blank.click();
      await el.updateComplete;
      expect(store.lines).toEqual([]);
      expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
      expect(names(entries(el, "structure"))).toEqual([
        "Favourites (EN)",
        "Drinks (EN)",
        "Comfort meals (ES)",
        "plain-internal",
        "Water",
      ]);
      await tap(el, cells[2]!);
      expect(store.lines).toEqual([{ product: water, quantity: "1" }]);
    });

    it.each([3, 6])("sizes a blank cell like a tile at %i columns", async (columns) => {
      const { el, host } = await mount();
      await widen(host, columns === 3 ? 390 : 792);
      const cells = [
        ...root(el).querySelectorAll<HTMLElement>('[data-region="shortcuts"] .grid > *'),
      ];
      expect(cells).toHaveLength(6);
      expect(cells[3]!.localName).toBe("span");
      expect(cells[4]!.localName).toBe("span");
      const tile = cells[0]!.getBoundingClientRect();
      const blank = cells[3]!.getBoundingClientRect();
      expect(blank.width).toBeCloseTo(tile.width, 0);
      expect(blank.height).toBeGreaterThanOrEqual(66);
      expect(cells[5]!.getBoundingClientRect().left).toBeGreaterThan(blank.left);
    });

    it("sizes blank cells from the tile's tap target token", async () => {
      const { el, host } = await mount({
        menu: lunch({
          ...withShortcuts([productTile("java"), { kind: "empty" }]),
        }),
      });
      host.style.setProperty("--wt-tap-min", "60px");
      const blank = root(el).querySelector<HTMLElement>('[data-region="shortcuts"] .slot')!;
      // The tap target plus --wt-space-6, left at its 32 px.
      expect(getComputedStyle(blank).minHeight).toBe(`${60 + 32}px`);
    });

    it("shows no shortcut block, no divider, and still the structure, for a menu with no shortcuts", async () => {
      const { el } = await mount({ menu: lunch(withShortcuts([])) });
      expect(regions(el)).toEqual(["search", "structure"]);
      expect(root(el).querySelector(".divider")).toBeNull();
      expect(names(entries(el, "structure"))).toContain("Water");
    });

    it("shows a variant price range on a product tile", async () => {
      const glass = wine.variants![0]!;
      const product = {
        ...wine,
        variants: [glass, { ...glass, id: "v-bottle", name: "Bottle", unitPrice: "9.00" }],
      };
      const { el } = await mount({ products: [product] });
      await tap(el, entry(el, "structure", "Comfort meals (ES)"));
      const price = entry(el, "section", "Wine").querySelector(".price")!.textContent;
      expect(price).toBe(
        `${formatMoney("3.00", currentLocale())}–${formatMoney("9.00", currentLocale())}`,
      );
    });

    it("lists the menu's top level in the structure, sections and products in order", async () => {
      const { el } = await mount();
      expect(names(entries(el, "structure"))).toEqual([
        "Favourites (EN)",
        "Drinks (EN)",
        "Comfort meals (ES)",
        "plain-internal",
        "Water",
      ]);
      expect(entries(el, "structure").map((button) => button.dataset.kind)).toEqual([
        "section",
        "section",
        "section",
        "section",
        "product",
      ]);
    });

    it("distinguishes a section from a product by its folder and accessible name", async () => {
      const { el } = await mount();
      const sectionEntry = entry(el, "shortcuts", "Drinks (EN)");
      const productEntry = entry(el, "shortcuts", "Java");
      const icon = sectionEntry.querySelector("wt-icon")!;
      expect(icon.getAttribute("name")).toBe("menu-section");
      await (icon as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
      expect(icon.shadowRoot!.querySelector("svg path")).not.toBeNull();
      await expect
        .element(page.elementLocator(sectionEntry.shadowRoot!.querySelector("button")!))
        .toHaveAccessibleName("Drinks (EN) Section");
      expect(
        sectionEntry.querySelector(".section-kind")!.getBoundingClientRect().width,
      ).toBeLessThanOrEqual(1);
      expect(productEntry.querySelector("wt-icon")).toBeNull();
      expect(productEntry.querySelector(".kind")).toBeNull();
      expect(productEntry.querySelector(".price")!.textContent).toBe(
        `${formatMoney("1.50", currentLocale())}`,
      );
    });

    it("ends a word longer than the tile in a whole “…” inside the tile, on one line, rather than breaking it or letting it spill out", async () => {
      const long = product("long", "Supercalifragilisticexpialidocious");
      const { el, host } = await mount({
        menu: lunch({ structure: { members: [member("long")] } }),
        products: [long],
      });
      await widen(host, 390);
      const tile = entry(
        el,
        "structure",
        "Supercalifragilisticexpialidocious",
      ).getBoundingClientRect();
      const name = entries(el, "structure")[0]!.querySelector<HTMLElement>(".name")!;
      const own = name.getBoundingClientRect();
      expect(textRects(name)).toHaveLength(2);
      const lines = shownLines(name);
      expect(lines).toHaveLength(1);
      expect(lines[0]!.cut).toBe(true);
      expect(getComputedStyle(name).textOverflow).toBe("ellipsis");
      expect(lines[0]!.text.left).toBeGreaterThanOrEqual(own.left);
      expect(lines[0]!.right).toBeLessThanOrEqual(own.right);
      expect(own.left).toBeGreaterThanOrEqual(tile.left);
      expect(own.right).toBeLessThanOrEqual(tile.right);
    });

    it("shows fewer columns where a tile would be too narrow, in the same order", async () => {
      const { el, host } = await mount();
      await widen(host, 1280);
      const wide = readingOrder(el, "structure");
      const shortcuts = readingOrder(el, "shortcuts");
      await widen(host, 300);
      const grid = root(el).querySelector<HTMLElement>('[data-region="structure"] .grid')!;

      expect(tracks(grid)).toBe(2);
      expect(readingOrder(el, "structure")).toEqual(wide);
      expect(readingOrder(el, "shortcuts")).toEqual(shortcuts);
      expect(wide).toEqual(names(entries(el, "structure")));
    });

    it("wraps a tile's label only between words, the section icon keeping its size", async () => {
      const long = section("sec-long", "long", { en: "Main course dishes" }, [member("java")]);
      const short = section("sec-short", "short", { en: "Bar" }, [member("cola")]);
      const desserts = section("sec-desserts", "desserts", { en: "Desserts" }, [member("water")]);
      const { el, host } = await mount({
        menu: lunch({
          structure: { members: [long, short, desserts, member("lemonade")] },
          ...withShortcuts([]),
        }),
      });
      await widen(host, 390);
      for (const tile of entries(el, "structure")) {
        const text = [...tile.querySelector(".name")!.childNodes].find(
          (node): node is Text => node instanceof Text && node.data.trim() !== "",
        )!;
        for (const match of text.data.matchAll(/\S+/g)) {
          const word = document.createRange();
          word.setStart(text, match.index);
          word.setEnd(text, match.index + match[0].length);
          expect(word.getClientRects(), `"${match[0]}" split`).toHaveLength(1);
        }
      }
      const icon = (name: string) =>
        entry(el, "structure", name).querySelector("wt-icon")!.getBoundingClientRect();
      expect(icon("Main course dishes").width).toBe(icon("Bar").width);
      expect(icon("Main course dishes").height).toBe(icon("Bar").height);
    });

    it("shows a product's staff name, never its customer or kitchen name, on a tile and a search result", async () => {
      const { el } = await mount();
      const coffeeName = (button: Button) => button.querySelector(".name")!.textContent!.trim();
      expect(coffeeName(entries(el, "shortcuts")[0]!)).toBe("Java");
      await search(el, "jav");
      expect(entries(el, "results").map(coffeeName)).toEqual(["Java"]);
      expect(root(el).querySelector('[data-region="results"]')!.textContent).not.toMatch(
        /card|KDS/,
      );
    });
  });

  describe("the Device Home Page's display", () => {
    /** The region's accessible name: its own label, or the text of the element labelling it. */
    function regionName(el: TillMenuBrowser, region: string): string | null {
      const node = root(el).querySelector<HTMLElement>(`[data-region="${region}"]`)!;
      const labelledBy = node.getAttribute("aria-labelledby");
      if (labelledBy === null) return node.getAttribute("aria-label");
      return root(el).getElementById(labelledBy)?.textContent?.trim() ?? null;
    }

    const divider = (el: TillMenuBrowser) =>
      root(el).querySelector<HTMLElement>("h2.divider")?.textContent?.trim() ?? null;

    it("draws the blocks in the till's order: Device Home Page first, with the divider naming the full menu", async () => {
      const { el } = await mount();
      expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
      const shortcuts = root(el).querySelector('[data-region="shortcuts"]')!;
      expect(shortcuts.querySelector("h2")).toBeNull();
      expect(shortcuts.getAttribute("aria-label")).toBe("Shortcuts");
      const structure = root(el).querySelector('[data-region="structure"]')!;
      expect(structure.querySelector("h2.divider")!.textContent!.trim()).toBe("Full menu");
      expect(regionName(el, "structure")).toBe("Full menu");
    });

    it("swaps the whole blocks for Menu first, keeping each block's own order", async () => {
      const homeFirst = await mount();
      const shortcutNames = names(entries(homeFirst.el, "shortcuts"));
      const structureNames = names(entries(homeFirst.el, "structure"));
      const menu = lunch();
      menu.home = { ...menu.home, order: "menu_first" };
      const { el } = await mount({ menu });
      expect(regions(el)).toEqual(["search", "structure", "shortcuts"]);
      expect(divider(el)).toBe("Shortcuts");
      expect(regionName(el, "shortcuts")).toBe("Shortcuts");
      expect(regionName(el, "structure")).toBe("Full menu");
      expect(root(el).querySelector('[data-region="structure"] h2')).toBeNull();
      expect(names(entries(el, "shortcuts"))).toEqual(shortcutNames);
      expect(names(entries(el, "structure"))).toEqual(structureNames);
    });

    it("returns from a section opened under Menu first to the arranged home", async () => {
      const menu = lunch();
      menu.home = { ...menu.home, order: "menu_first" };
      const { el } = await mount({ menu });
      await tap(el, entry(el, "structure", "Drinks (EN)"));
      expect(regions(el)).toEqual(["search", "section"]);
      await tap(el, root(el).querySelector<HTMLElement>("nav.breadcrumb wt-button")!);
      expect(regions(el)).toEqual(["search", "structure", "shortcuts"]);
      expect(divider(el)).toBe("Shortcuts");
    });

    it("draws no shortcut block and no divider when every shortcut is missing", async () => {
      const { el } = await mount({
        menu: lunch(
          withShortcuts([{ kind: "empty" }, productTile("ghost"), sectionTile("sec-gone")]),
        ),
      });
      expect(regions(el)).toEqual(["search", "structure"]);
      expect(root(el).querySelector(".divider")).toBeNull();
      expect(regionName(el, "structure")).toBe("Full menu");
      expect(names(entries(el, "structure"))).toContain("Water");
    });

    describe("tile colours", () => {
      const photo = product("photo", "Photo", {
        image: mediaTestReference("cafe.webp"),
        color: "red",
      });
      const blue = product("blue", "Blue", { image: null, color: "blue" });
      const bare = product("bare", "Bare");
      const pictured = section(
        "sec-pictured",
        "pictured-internal",
        { en: "Pictured (EN)" },
        [member("photo")],
        null,
        mediaTestReference("drinks.webp"),
      );
      const tiled = lunch({
        structure: { members: [member("photo"), member("blue"), member("bare"), pictured] },
        ...withShortcuts([]),
      });

      it("uses colour and the folder for tiles with photos", async () => {
        const { el } = await mount({
          menu: tiled,
          products: [{ ...photo, allergens: { milk: {} } }, blue, bare],
        });
        const dish = entry(el, "structure", "Photo");
        expect(dish.querySelector("img")).toBeNull();
        expect(dish.hasAttribute("data-painted")).toBe(true);
        const section = entry(el, "structure", "Pictured (EN)");
        expect(section.querySelector("img")).toBeNull();
        expect(section.hasAttribute("data-painted")).toBe(false);
        expect(section.querySelector('wt-icon[name="menu-section"]')).not.toBeNull();
      });

      it("draws an uncoloured product with its name and price", async () => {
        const { el } = await mount({
          menu: tiled,
          products: [photo, blue, bare],
        });
        const tile = entry(el, "structure", "Bare");
        expect(tile.hasAttribute("data-painted")).toBe(false);
        expect(tile.hasAttribute("style")).toBe(false);
        expect(tile.querySelector(".name")!.textContent!.trim()).toBe("Bare");
        expect(tile.querySelector(".price")!.textContent).toBe(
          `${formatMoney("1.50", currentLocale())}`,
        );
      });

      it("paints the same dish in search results and in its section", async () => {
        const { el } = await mount({
          menu: tiled,
          products: [photo, blue, bare],
        });
        await search(el, "photo");
        expect(entry(el, "results", "Photo").hasAttribute("data-painted")).toBe(true);
        await search(el, "");
        await tap(el, entry(el, "structure", "Pictured (EN)"));
        expect(entry(el, "section", "Photo").hasAttribute("data-painted")).toBe(true);
      });
    });

    it("opens a shortcut to an included menu's section behind the breadcrumb", async () => {
      const included: DocumentMember = {
        kind: "section",
        sectionId: "sec-bar-root",
        includedMenu: { id: "menu-bar", name: "Bar" },
        internalName: "bar-internal",
        names: { en: "Bar (EN)" },
        image: null,
        color: null,
        members: [member("cask"), member("cola")],
      };
      const { el } = await mount({
        menu: lunch({
          structure: { members: [favourites, included] },
          ...withShortcuts([sectionTile("sec-bar-root")]),
        }),
      });
      await tap(el, entry(el, "shortcuts", "Bar (EN)"));
      expect(breadcrumb(el)).toBe("Home › Bar (EN)");
      expect(names(entries(el, "section"))).toEqual(["Cask", "Cola"]);
      await tap(el, root(el).querySelector<HTMLElement>("nav.breadcrumb wt-button")!);
      expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
    });
  });

  describe("a product tile's price", () => {
    it("reads per unit, the weighed product's per kilo", async () => {
      const { el } = await mount({ menu: lunch(withShortcuts(COUNTER_TILES)) });
      expect(entry(el, "shortcuts", "Almonds").querySelector(".price")!.textContent).toBe(
        `${formatMoney("10.00", currentLocale())}/kg`,
      );
    });

    it("follows a change of the venue's content languages in its unit, and never in the staff name", async () => {
      // The bread carries a customer name in both configured languages; the tile still shows the
      // staff name, while its unit abbreviation is per-language content and re-resolves.
      setLocale("es-ES");
      setContentLanguages({ defaultLanguage: "fr", languages: ["fr", "en"] });
      try {
        const bread = product("roll", "Roll", {
          customerName: { fr: "Baguette", en: "Bread" },
          unit: {
            staffName: "Staff unit",
            staffAbbreviation: "su",
            id: "unit-piece",
            name: { fr: "piece (fr)", en: "each" },
            abbreviation: { fr: "pc", en: "ea" },
            precision: 0,
            hardwareUnit: null,
          },
        });
        const { el } = await mount({
          menu: lunch({ structure: { members: [member("roll")] } }),
          products: [bread],
        });
        const tile = () => entry(el, "structure", "Roll");
        expect(tile().querySelector(".price")!.textContent).toContain("/pc");
        setContentLanguages({ defaultLanguage: "en", languages: ["en", "fr"] });
        await el.updateComplete;
        expect(tile().querySelector(".price")!.textContent).toContain("/ea");
        expect(tile().querySelector(".name")!.textContent).toBe("Roll");
      } finally {
        setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
      }
    });
  });

  describe("a product tile's name language", () => {
    const original = currentContentLanguages();
    afterEach(() => setContentLanguages(original));

    it("a product button's name carries the venue's default content language and is never hyphenated", async () => {
      setContentLanguages({ defaultLanguage: "es", languages: ["es"] });
      const { el } = await mount({ menu: lunch(withShortcuts(COUNTER_TILES)) });
      const productName = root(el).querySelector<HTMLElement>(
        '[data-region="shortcuts"] wt-button[data-kind="product"] .name',
      )!;
      expect(productName.getAttribute("lang")).toBe("es");
      expect(getComputedStyle(productName).hyphens).toBe("manual");
      expect(getComputedStyle(productName).overflowWrap).toBe("normal");
      expect(getComputedStyle(productName).wordBreak).toBe("normal");
      const sectionName = root(el).querySelector<HTMLElement>(
        '[data-region="shortcuts"] wt-button[data-kind="section"] .name',
      )!;
      expect(sectionName.hasAttribute("lang")).toBe(false);
      expect(getComputedStyle(sectionName).hyphens).toBe("manual");
    });

    it("the name's language follows a change of the content languages", async () => {
      setContentLanguages({ defaultLanguage: "es", languages: ["es"] });
      const { el } = await mount({ menu: lunch(withShortcuts(COUNTER_TILES)) });
      setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
      await el.updateComplete;
      expect(
        root(el)
          .querySelector('[data-region="shortcuts"] wt-button[data-kind="product"] .name')!
          .getAttribute("lang"),
      ).toBe("en");
    });
  });

  describe("sections", () => {
    it("shows the ordinary tiles when the menu also holds a set menu", async () => {
      const set = {
        kind: "set_menu",
        menuId: "daily",
        name: "Daily menu",
      } satisfies DocumentMember;
      const { el } = await mount({
        menu: lunch({ structure: { members: [member("water"), set, drinks] } }),
      });
      expect(names(entries(el, "structure"))).toEqual(["Water", "Drinks (EN)"]);
      await tap(el, entry(el, "structure", "Drinks (EN)"));
      expect(names(entries(el, "section"))).toEqual(["Cola", "Lemonade", "Cask"]);
    });

    it("opens a section tile's section, with a breadcrumb back home", async () => {
      const { el } = await mount();
      await tap(el, entry(el, "shortcuts", "Drinks (EN)"));
      expect(regions(el)).toEqual(["search", "section"]);
      expect(breadcrumb(el)).toBe("Home › Drinks (EN)");
      expect(names(entries(el, "section"))).toEqual(["Cola", "Lemonade", "Cask"]);

      await search(el, "beer");
      await tap(el, entry(el, "results", "Beer (EN)"));
      expect(breadcrumb(el)).toBe("Home › Drinks (EN) › Beer (EN)");
      expect(names(entries(el, "section"))).toEqual(["Cask"]);

      const crumbs = [...root(el).querySelectorAll<HTMLElement>("nav.breadcrumb wt-button")];
      await tap(el, crumbs[1]!);
      expect(breadcrumb(el)).toBe("Home › Drinks (EN)");

      await tap(el, root(el).querySelector<HTMLElement>("nav.breadcrumb wt-button")!);
      expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
    });

    it("marks the section being shown as the current place in the breadcrumb", async () => {
      const { el } = await mount();
      await tap(el, entry(el, "structure", "Drinks (EN)"));
      const current = root(el).querySelector("nav.breadcrumb [aria-current]")!;
      expect(current.textContent!.trim()).toBe("Drinks (EN)");
      expect(current.tagName).not.toBe("WT-BUTTON");
    });

    it("brings the breadcrumb into view when a section is opened from lower down", async () => {
      const { el, host } = await mount();
      Object.assign(host.style, { width: "200px", height: "160px", overflow: "auto" });
      const tile = entry(el, "structure", "Drinks (EN)");
      tile.scrollIntoView({ block: "end" });
      expect(host.scrollTop).toBeGreaterThan(0);

      await tap(el, tile);
      await measured();

      const view = host.getBoundingClientRect();
      const crumb = root(el).querySelector("nav.breadcrumb")!.getBoundingClientRect();
      expect(crumb.top).toBeGreaterThanOrEqual(view.top);
      expect(crumb.bottom).toBeLessThanOrEqual(view.bottom);
    });

    it("leaves the page where it is when opening a parent with the breadcrumb already in view", async () => {
      const { el, host } = await mount();
      Object.assign(host.style, { width: "200px", height: "160px", overflow: "auto" });
      await search(el, "beer");
      await tap(el, entry(el, "results", "Beer (EN)"));
      await measured();
      const crumb = () => root(el).querySelector("nav.breadcrumb")!.getBoundingClientRect();
      host.scrollTop = 0;
      const below = crumb().top - host.getBoundingClientRect().top;
      expect(below).toBeGreaterThan(0);
      host.scrollTop = below / 2;
      const scrolled = host.scrollTop;
      expect(scrolled).toBeGreaterThan(0);
      const view = host.getBoundingClientRect();
      expect(crumb().top).toBeGreaterThanOrEqual(view.top);
      expect(crumb().bottom).toBeLessThanOrEqual(view.bottom);

      await tap(el, root(el).querySelectorAll<HTMLElement>("nav.breadcrumb wt-button")[1]!);
      await measured();

      expect(breadcrumb(el)).toBe("Home › Drinks (EN)");
      expect(host.scrollTop).toBe(scrolled);
    });

    it("does not scroll on a later update: not after a search, nor after a detached tile re-opens the section already shown", async () => {
      const { el, host } = await mount();
      Object.assign(host.style, { width: "200px", height: "160px", overflow: "auto" });
      const drinks = entry(el, "structure", "Drinks (EN)");
      await tap(el, drinks);
      await measured();
      const away = () => {
        host.scrollTop = host.scrollHeight;
        expect(host.scrollTop).toBeGreaterThan(0);
        return host.scrollTop;
      };

      let scrolled = away();
      await tap(el, drinks);
      el.products = [...el.products];
      await el.updateComplete;
      await measured();
      expect(host.scrollTop).toBe(scrolled);

      await search(el, "cola");
      await search(el, "");
      await measured();
      expect(breadcrumb(el)).toBe("Home › Drinks (EN)");
      scrolled = away();
      el.products = [...el.products];
      await el.updateComplete;
      await measured();
      expect(host.scrollTop).toBe(scrolled);
    });

    it("opens a nested section a tile names directly", async () => {
      const { el } = await mount({ menu: lunch(withShortcuts(COUNTER_TILES)) });
      await tap(el, entry(el, "shortcuts", "Beer (EN)"));
      expect(breadcrumb(el)).toBe("Home › Beer (EN)");
      expect(names(entries(el, "section"))).toEqual(["Cask"]);
    });

    it("opens a section from the full structure", async () => {
      const { el } = await mount();
      await tap(el, entry(el, "structure", "Comfort meals (ES)"));
      expect(breadcrumb(el)).toBe("Home › Comfort meals (ES)");
      expect(names(entries(el, "section"))).toEqual(["Almonds", "Burger", "Wine"]);
    });
  });

  describe("section names (D3)", () => {
    it("shows the name in the till's language, then the venue's default language, then the internal name", async () => {
      const { el } = await mount();
      // Content languages are es (default) and en; the till speaks English.
      expect(names(entries(el, "structure")).slice(0, 4)).toEqual([
        "Favourites (EN)",
        "Drinks (EN)",
        "Comfort meals (ES)",
        "plain-internal",
      ]);
    });

    it("follows a switch of the till's language", async () => {
      const { el } = await mount();
      setLocale("es-ES");
      await el.updateComplete;
      expect(names(entries(el, "structure")).slice(0, 4)).toEqual([
        "Favourites (ES)",
        "Drinks (ES)",
        "Comfort meals (ES)",
        "plain-internal",
      ]);
      const button = entry(el, "structure", "Drinks (ES)").shadowRoot!.querySelector("button")!;
      await expect.element(page.elementLocator(button)).toHaveAccessibleName("Drinks (ES) Sección");
      await tap(el, entry(el, "structure", "Drinks (ES)"));
      expect(breadcrumb(el)).toBe("Inicio › Drinks (ES)");
    });
  });

  describe("search", () => {
    it("covers the whole menu whatever section is open, listing a product under two sections once", async () => {
      const { el } = await mount();
      await tap(el, entry(el, "structure", "Comfort meals (ES)"));
      await search(el, "lemon");
      expect(regions(el)).toEqual(["search", "results"]);
      expect(names(entries(el, "results"))).toEqual(["Lemonade"]);

      await search(el, "a");
      expect(names(entries(el, "results"))).toEqual([
        "Almonds",
        "Java",
        "Cask",
        "Water",
        "Favourites (EN)",
        "Toast",
        "plain-internal",
        "Cola",
        "Lemonade",
        "Comfort meals (ES)",
        "Wine",
        "Burger",
      ]);

      await search(el, "");
      expect(regions(el)).toEqual(["search", "section"]);
      expect(breadcrumb(el)).toBe("Home › Comfort meals (ES)");
    });

    it("matches whatever the case and accents", async () => {
      // Its customer name holds no "puree", so only the staff name can match.
      const puree = product("puree", "Potato purée", { customerName: { en: "Mash", es: "Mash" } });
      const { el } = await mount({
        menu: lunch({ structure: { members: [member("puree"), member("water")] } }),
        products: [puree, water],
      });
      await search(el, "PUREE");
      expect(names(entries(el, "results"))).toEqual(["Potato purée"]);
    });

    it("matches a name holding every word typed", async () => {
      const { el } = await mount();
      await search(el, "lemonade lem");
      expect(names(entries(el, "results"))).toEqual(["Lemonade"]);
      await search(el, "lemonade col");
      expect(names(entries(el, "results"))).toEqual([]);
    });

    it("folds the product names once for a menu's offers, and only the query at each keystroke", async () => {
      const { el } = await mount();
      await search(el, "c");
      const normalize = vi.spyOn(String.prototype, "normalize");
      try {
        await search(el, "co");
        await search(el, "col");
        expect(normalize).toHaveBeenCalledTimes(2);
        expect(names(entries(el, "results"))).toEqual(["Cola"]);
        normalize.mockClear();
        el.products = PRODUCTS.filter((each) => each !== cola);
        await el.updateComplete;
        // The query, then the eight products the menu's structure reaches among the new offers.
        expect(normalize).toHaveBeenCalledTimes(9);
        expect(entries(el, "results")).toEqual([]);
      } finally {
        normalize.mockRestore();
      }
    });

    describe("a product's customer name", () => {
      const original = currentContentLanguages();
      afterEach(() => setContentLanguages(original));
      // The special's staff and customer names share no word, so a match on it proves which name was read.
      const special = product("special", "Special seven", {
        customerName: { en: "Cod fritters", es: "Cod beignets with crème fraîche" },
      });
      const coddledEgg = product("coddled-egg", "Coddled egg");
      const mountSpecial = () => {
        setContentLanguages({ defaultLanguage: "es", languages: ["es", "en"] });
        return mount({
          menu: lunch({ structure: { members: [member("special"), member("coddled-egg")] } }),
          products: [special, coddledEgg],
        });
      };

      it("finds a product by its customer name in the till's language, showing its staff name", async () => {
        const { el } = await mountSpecial();
        await search(el, "fritters");
        expect(names(entries(el, "results"))).toEqual(["Special seven"]);
        await search(el, "creme");
        expect(entries(el, "results")).toEqual([]);
        setLocale("es-ES");
        await search(el, "creme");
        expect(names(entries(el, "results"))).toEqual(["Special seven"]);
        await search(el, "fritters");
        expect(entries(el, "results")).toEqual([]);
      });

      it("lists staff-name matches first, and a product matching both names once", async () => {
        const { el } = await mountSpecial();
        // The special's whole-word customer match would outrank the coddled egg's staff-name prefix,
        // and the coddled egg's customer name ("Coddled egg card") matches too.
        await search(el, "cod");
        expect(names(entries(el, "results"))).toEqual(["Coddled egg", "Special seven"]);
      });

      it("falls back to the content default when the till's language has no customer name", async () => {
        const { el } = await mountSpecial();
        await search(el, "card");
        expect(names(entries(el, "results"))).toEqual(["Coddled egg"]);
      });
    });

    it("says so when nothing matches", async () => {
      const { el } = await mount();
      await search(el, "zzz");
      expect(entries(el, "results")).toEqual([]);
      expect(root(el).querySelector('[data-region="results"]')!.textContent).toContain(
        "No products match",
      );
    });

    it("finds nothing when only punctuation is typed", async () => {
      const { el } = await mount();
      await search(el, "&");
      expect(regions(el)).toEqual(["search", "results"]);
      expect(entries(el, "results")).toEqual([]);
      expect(root(el).querySelector('[data-region="results"]')!.textContent).toContain(
        "No products match",
      );
    });
  });

  describe("search across the served menus", () => {
    /** `key`'s offer on another menu: its own offer, published version and menu. */
    const offerOn = (
      menu: "drinks" | "brunch",
      key: string,
      name: string,
      extra: Partial<TillProduct> = {},
    ): TillProduct =>
      product(key, name, {
        menuItemId: `mi-${menu}-${key}`,
        menuVersionId: `v-${menu}`,
        menuId: `menu-${menu}`,
        ...extra,
      });
    const memberOn = (menu: "drinks" | "brunch", key: string): DocumentMember => ({
      kind: "product",
      menuItemId: `mi-${menu}-${key}`,
      productId: `p-${key}`,
    });

    // The same product as Lunch's Cola, offered by Drinks at its own price.
    const colaOnDrinks = offerOn("drinks", "cola", "Cola", { unitPrice: "2.20" });
    const coldBrew = offerOn("drinks", "cold-brew", "Cold brew", {
      variants: [
        {
          ...sellingValuesOf(java),
          id: "v-cold-brew-large",
          name: "Large",
          unitPrice: "2.80",
          available: true,
        },
      ],
    });
    const coconut = offerOn("drinks", "coconut", "Coconut water", { available: false });
    const cordial = offerOn("drinks", "cordial", "Cordial", { ordering: "not_sold_separately" });
    const DRINKS_PRODUCTS = [colaOnDrinks, coldBrew, coconut, cordial];

    const pancakes = offerOn("brunch", "pancakes", "Pancakes");
    const porridge = offerOn("brunch", "porridge", "Porridge");
    const BRUNCH_PRODUCTS = [pancakes, porridge];

    const SERVED = [...PRODUCTS, ...DRINKS_PRODUCTS, ...BRUNCH_PRODUCTS];

    function drinksMenu(): TillZoneMenu {
      return {
        id: "menu-drinks",
        name: "Drinks",
        isDefault: false,
        orderable: true,
        endedPeriodName: null,
        audience: "customer",
        versionId: "v-drinks",
        structure: {
          members: [
            section("sec-soft", "soft-internal", { en: "Soft (EN)" }, [
              memberOn("drinks", "cola"),
              memberOn("drinks", "coconut"),
              memberOn("drinks", "cordial"),
            ]),
            memberOn("drinks", "cold-brew"),
          ],
        },
        ...withShortcuts([]),
      };
    }

    function brunchMenu(): TillZoneMenu {
      return {
        id: "menu-brunch",
        name: "Brunch",
        isDefault: false,
        orderable: true,
        endedPeriodName: null,
        audience: "customer",
        versionId: "v-brunch",
        structure: { members: [memberOn("brunch", "pancakes"), memberOn("brunch", "porridge")] },
        ...withShortcuts([]),
      };
    }

    function served(props: Partial<TillMenuBrowser> = {}) {
      return mount({
        menus: [lunch(), drinksMenu(), brunchMenu()],
        servedProducts: SERVED,
        ...props,
      });
    }

    interface Group {
      menu: string;
      heading: string;
      names: string[];
      empty: string | null;
    }

    function groupSections(el: TillMenuBrowser): HTMLElement[] {
      return [
        ...root(el).querySelectorAll<HTMLElement>('[data-region="results"] section[data-menu]'),
      ];
    }

    function groups(el: TillMenuBrowser): Group[] {
      return groupSections(el).map((group) => ({
        menu: group.dataset.menu!,
        heading: group.querySelector("h3")!.textContent!.trim(),
        names: names([...group.querySelectorAll<Button>("wt-button[data-kind]")]),
        empty: group.querySelector('[role="status"]')?.textContent?.trim() ?? null,
      }));
    }

    function groupEntry(el: TillMenuBrowser, menu: string, name: string): Button {
      const group = groupSections(el).find((each) => each.dataset.menu === menu);
      const found = [...(group?.querySelectorAll<Button>("wt-button[data-kind]") ?? [])].find(
        (button) => button.querySelector(".name")!.textContent!.trim() === name,
      );
      if (!found) throw new Error(`no ${menu} result named ${name}`);
      return found;
    }

    const resultsStatus = (el: TillMenuBrowser) =>
      root(el).querySelector('[data-region="results"] [role="status"]');

    function searchResultsGap(el: TillMenuBrowser) {
      const field = root(el).querySelector('[data-region="search"]')!;
      const results = root(el).querySelector('[data-region="results"]')!;
      return results.getBoundingClientRect().top - field.getBoundingClientRect().bottom;
    }

    it("search never offers retained ended or future menus", async () => {
      const drinks = { ...drinksMenu(), orderable: false };
      const brunch = { ...brunchMenu(), orderable: false };
      const { el } = await served({ menus: [lunch(), drinks, brunch] });
      await search(el, "pancake");
      expect(names(entries(el, "results"))).toEqual([]);
      await search(el, "co");
      expect(names(entries(el, "results"))).toEqual(["Cola", "Comfort meals (ES)"]);
      expect(groupSections(el)).toHaveLength(0);
    });

    it("lists the shown menu's matches first, then each other served menu's, labelled by menu", async () => {
      const { el } = await served();
      await search(el, "co");
      expect(groups(el)).toEqual([
        {
          menu: "menu-lunch",
          heading: "Lunch (this menu)",
          names: ["Cola", "Comfort meals (ES)"],
          empty: null,
        },
        {
          menu: "menu-drinks",
          heading: "Drinks",
          names: ["Cold brew", "Coconut water"],
          empty: null,
        },
      ]);
      expect(root(el).querySelector('[data-region="results"] h2')!.textContent!.trim()).toBe(
        "Search results",
      );
    });

    it("keeps the zone's order and draws no group for a menu without a match", async () => {
      const { el } = await served();
      await search(el, "pancake");
      expect(groups(el)).toEqual([
        {
          menu: "menu-lunch",
          heading: "Lunch (this menu)",
          names: [],
          empty: "No products match in this menu",
        },
        { menu: "menu-brunch", heading: "Brunch", names: ["Pancakes"], empty: null },
      ]);
    });

    it.each([
      { setup: "without a scale", weighs: false },
      { setup: "with a scale", weighs: true },
    ])("says no menu has a match $setup", async ({ weighs }) => {
      const { el } = await served({ weighs });
      await search(el, "zzz");
      expect(groups(el)).toEqual([]);
      expect(entries(el, "results")).toEqual([]);
      const status = resultsStatus(el)!;
      expect(status.textContent).toBe("No products match in any menu");
      expect(getComputedStyle(status).textAlign).toBe("center");
      expect(searchResultsGap(el)).toBeCloseTo(0);

      await search(el, "co");
      expect(searchResultsGap(el)).toBeCloseTo(16);
    });

    it("draws one menu's results as before", async () => {
      const { el } = await served({ menus: [lunch()] });
      await search(el, "co");
      expect(groupSections(el)).toEqual([]);
      expect(names(entries(el, "results"))).toEqual(["Cola", "Comfort meals (ES)"]);
      expect(root(el).querySelector('[data-region="results"] h2')!.textContent!.trim()).toBe(
        "Search results",
      );
      await search(el, "zzz");
      expect(resultsStatus(el)?.textContent).toBe("No products match");
      expect(searchResultsGap(el)).toBeCloseTo(0);
      expect(root(el).querySelector('[data-region="results"]')!.textContent).not.toContain("menu");
    });

    it("searches only the menus it is served", async () => {
      const { el } = await served({ menus: [lunch(), drinksMenu()] });
      await search(el, "pancake");
      expect(names(entries(el, "results"))).toEqual([]);
      el.menus = [lunch(), drinksMenu(), brunchMenu()];
      await el.updateComplete;
      expect(names(entries(el, "results"))).toEqual(["Pancakes"]);
    });

    it("sells a staff dish the main menu offers only as an extra", async () => {
      const staff = { ...drinksMenu(), audience: "staff" as const };
      const main = { ...cola, menuId: "menu-lunch", ordering: "not_sold_separately" as const };
      const { el } = await served({
        menu: staff,
        menus: [staff, lunch()],
        products: DRINKS_PRODUCTS,
        servedProducts: [...DRINKS_PRODUCTS, main],
      });
      await tap(el, entry(el, "structure", "Soft (EN)"));
      expect(entry(el, "section", "Cola").querySelector(".price")!.textContent).toBe(
        formatMoney("2.20", currentLocale()),
      );
      await search(el, "cola");
      await tap(el, entry(el, "results", "Cola"));
      expect(el.store.lines[0]!.product).toMatchObject({
        menuItemId: "mi-drinks-cola",
        unitPrice: "2.20",
      });
    });

    it("shows and adds the main offer from a remembered staff menu, including a new publication", async () => {
      const staff = { ...drinksMenu(), audience: "staff" as const };
      const main = { ...cola, menuId: "menu-lunch" };
      const { el, store } = await served({
        menu: staff,
        menus: [staff, lunch()],
        products: DRINKS_PRODUCTS,
        servedProducts: [...DRINKS_PRODUCTS, main],
      });
      await tap(el, entry(el, "structure", "Soft (EN)"));
      const tile = () => entry(el, "section", "Cola");
      expect(tile().querySelector(".price")!.textContent).toBe(
        formatMoney("1.50", currentLocale()),
      );
      el.servedProducts = [...DRINKS_PRODUCTS, { ...main, menuVersionId: "v2", unitPrice: "1.80" }];
      await el.updateComplete;
      expect(tile().querySelector(".price")!.textContent).toBe(
        formatMoney("1.80", currentLocale()),
      );
      await tap(el, tile());
      expect(store.lines).toMatchObject([
        { product: { menuItemId: "mi-cola", menuVersionId: "v2", unitPrice: "1.80" } },
      ]);
    });

    it.each([
      ["plain", true],
      ["plain", false],
      ["sized", true],
      ["sized", false],
    ] as const)(
      "search keeps the main %s offer when only one menu has sizes (staff open %s)",
      async (form, staffOpen) => {
        const staff = { ...drinksMenu(), audience: "staff" as const };
        const menu = lunch({ structure: { members: [member("cold-brew")] } });
        const main = product("cold-brew", "Cold brew", {
          menuId: menu.id,
          ...(form === "sized"
            ? { variants: [{ ...coldBrew.variants![0]!, unitPrice: "3.50" }] }
            : {}),
        });
        const other =
          form === "plain"
            ? coldBrew
            : offerOn("drinks", "cold-brew", "Cold brew", { unitPrice: "2.00" });
        const { el, store } = await served({
          menu: staffOpen ? staff : menu,
          menus: [staff, menu],
          products: staffOpen ? [other] : [main],
          servedProducts: [other, main],
        });
        await search(el, "cold brew");
        expect(names(entries(el, "results"))).toEqual(["Cold brew"]);
        const tile = entry(el, "results", "Cold brew");
        expect(tile.querySelector(".price")!.textContent).toContain(
          formatMoney(form === "plain" ? "1.50" : "3.50", currentLocale()),
        );
        await tap(el, tile);
        if (form === "plain") expect(store.lines[0]?.product.menuItemId).toBe("mi-cold-brew");
        else
          expect(
            root(el).querySelector("till-modifier-picker")!.product.variants![0]!.unitPrice,
          ).toBe("3.50");
      },
    );

    it.each([
      ["Large", 0, "mi-cold-brew", "v1", "3.50"],
      ["Large via information", 0, "mi-cold-brew", "v1", "3.50"],
      ["Small via search information", 1, "mi-drinks-cold-brew", "v-drinks", "2.00"],
      ["Small", 1, "mi-drinks-cold-brew", "v-drinks", "2.00"],
      ["Small via search", 1, "mi-drinks-cold-brew", "v-drinks", "2.00"],
    ] as const)(
      "prices %s by size when only Large is on the main menu",
      async (label, choice, menuItemId, menuVersionId, unitPrice) => {
        const staff = { ...drinksMenu(), audience: "staff" as const };
        const large = { ...coldBrew.variants![0]!, allergens: {} };
        const small = { ...large, id: "small", name: "Small", unitPrice: "2.00" };
        const both = { ...coldBrew, variants: [large, small] };
        const main = product("cold-brew", "Cold brew", {
          menuId: "menu-lunch",
          variants: [{ ...large, unitPrice: "3.50", allergens: { milk: {} } }],
        });
        const menu = lunch({ structure: { members: [member("cold-brew")] } });
        const searching = label.includes("search");
        const { el, store } = await served({
          menu: searching ? menu : staff,
          menus: [staff, menu],
          products: searching ? [main] : [both],
          servedProducts: [both, main],
        });
        if (searching) {
          await search(el, "cold brew");
          expect(names(entries(el, "results"))).toEqual(["Cold brew"]);
        }
        const tile = entry(el, searching ? "results" : "structure", "Cold brew");
        expect(tile.querySelector(".price")!.textContent).toBe(
          `${formatMoney("2.00", currentLocale())}–${formatMoney("3.50", currentLocale())}`,
        );
        if (label.includes("information")) {
          tile.dispatchEvent(
            new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true }),
          );
          await el.updateComplete;
          const info = root(el).querySelector("till-product-info")!;
          await info.updateComplete;
          await userEvent.click(info.shadowRoot!.querySelector("[data-add]")!);
          await el.updateComplete;
        } else await tap(el, tile);
        const picker = root(el).querySelector("till-modifier-picker")!;
        await picker.updateComplete;
        expect
          .soft(picker.product.variants!.map((size) => size.allergens))
          .toEqual([{ milk: {} }, {}]);
        if (label === "Small") {
          el.servedProducts = [
            both,
            { ...main, variants: [{ ...main.variants![0]!, allergens: { fish: {} } }] },
          ];
          await el.updateComplete;
          await picker.updateComplete;
          expect(picker.product.variants!.map((size) => size.allergens)).toEqual([
            { fish: {} },
            {},
          ]);
        }
        const fields = picker.shadowRoot!;
        fields.querySelectorAll<HTMLElement>('wt-choice-tile[id^="variant-"]')[choice]!.click();
        await picker.updateComplete;
        await userEvent.click(fields.querySelector(".confirm")!);
        expect(store.lines[0]!.product.allergens).toEqual(choice === 0 ? { milk: {} } : {});
        expect(store.lines).toMatchObject([{ product: { menuItemId, menuVersionId, unitPrice } }]);
      },
    );

    it("keeps Lunch prices on a late staff tile, in search and in the basket during Dinner", async () => {
      const ended = {
        endedPeriodName: "Lunch",
        periodName: "Lunch",
        pricingMenuId: "menu-lunch",
      };
      const staff = { ...drinksMenu(), ...ended, audience: "staff" as const };
      const main = { ...lunch(), ...ended, isDefault: false };
      const dinner = { ...brunchMenu(), isDefault: true };
      const { el, store } = await served({
        menu: staff,
        menus: [dinner, staff, main],
        products: DRINKS_PRODUCTS,
        servedProducts: [
          ...DRINKS_PRODUCTS,
          { ...cola, menuId: main.id },
          offerOn("brunch", "cola", "Cola", { unitPrice: "4.00" }),
        ],
      });
      await tap(el, entry(el, "structure", "Soft (EN)"));
      const price = formatMoney("1.50", currentLocale());
      expect(entry(el, "section", "Cola").querySelector(".price")!.textContent).toBe(price);
      await search(el, "cola");
      const hit = groupEntry(el, staff.id, "Cola");
      expect(hit.querySelector(".price")!.textContent).toBe(price);
      await tap(el, hit);
      expect(store.lines).toMatchObject([
        { product: { menuItemId: "mi-cola", menuVersionId: "v1", unitPrice: "1.50" } },
      ]);
    });

    it("keeps a filtered main dish off the staff tiles", async () => {
      const staff = { ...drinksMenu(), audience: "staff" as const };
      const main = { ...cola, menuId: "menu-lunch", allergens: { milk: {} } };
      const { el } = await served({
        menu: staff,
        menus: [staff, lunch()],
        products: DRINKS_PRODUCTS,
        servedProducts: DRINKS_PRODUCTS,
        unfilteredServedProducts: [...DRINKS_PRODUCTS, main],
        filters: { diets: [], exclude: { milk: "all" } },
      });
      await tap(el, entry(el, "structure", "Soft (EN)"));
      expect(names(entries(el, "section"))).toEqual(["Coconut water"]);
    });

    it.each(["menu-lunch", "menu-drinks"])(
      "search from %s shows one dish and adds the main offer",
      async (open) => {
        const staff = { ...drinksMenu(), audience: "staff" as const };
        const main = lunch();
        const products = PRODUCTS.map((row) => ({ ...row, menuId: main.id }));
        const { el, store } = await served({
          menu: open === main.id ? main : staff,
          products: open === main.id ? products : DRINKS_PRODUCTS,
          menus: [main, staff],
          servedProducts: [...products, ...DRINKS_PRODUCTS],
        });
        await search(el, "cola");
        expect(groups(el).map((group) => [group.menu, group.names])).toEqual([[open, ["Cola"]]]);
        const hit = groupEntry(el, open, "Cola");
        expect(hit.querySelector(".price")!.textContent).toBe(formatMoney("1.50", currentLocale()));
        await tap(el, hit);
        expect(store.lines).toMatchObject([
          { product: { menuItemId: "mi-cola", menuVersionId: "v1", unitPrice: "1.50" } },
        ]);
      },
    );

    it("opens another menu's product with that menu's choices", async () => {
      const { el, store } = await served();
      await search(el, "cold brew");
      await tap(el, groupEntry(el, "menu-drinks", "Cold brew"));
      const picker = root(el).querySelector("till-modifier-picker")!;
      expect(picker.product).toBe(coldBrew);
      const detail: ModifierConfirmDetail = { product: coldBrew, note: "short" };
      picker.dispatchEvent(new CustomEvent("wt-modifier-confirm", { detail }));
      await el.updateComplete;
      expect(store.lines).toEqual([{ product: coldBrew, quantity: "1", note: "short" }]);
    });

    it("says a locked order refused a dish's options added after a new round became possible", async () => {
      const { el, store } = await served();
      await search(el, "cold brew");
      await tap(el, groupEntry(el, "menu-drinks", "Cold brew"));
      const picker = root(el).querySelector("till-modifier-picker")!;
      const openRoundFor = vi.fn();
      el.openRoundFor = openRoundFor;
      const refused = vi.fn();
      el.addEventListener("order-edit-refused", refused);
      store.lockEdits();
      const detail: ModifierConfirmDetail = { product: coldBrew, note: "short" };
      picker.dispatchEvent(new CustomEvent("wt-modifier-confirm", { detail }));
      await el.updateComplete;
      expect(store.lines).toEqual([]);
      expect(openRoundFor).not.toHaveBeenCalled();
      expect(refused).toHaveBeenCalledOnce();
    });

    it("keeps a sold-out product greyed in its group and leaves out one not sold separately", async () => {
      const { el, store } = await served();
      await search(el, "co");
      const drinksGroup = groups(el).find((group) => group.menu === "menu-drinks")!;
      expect(drinksGroup.names).not.toContain("Cordial");
      const soldOut = groupEntry(el, "menu-drinks", "Coconut water");
      expect(soldOut.hasAttribute("data-sold-out")).toBe(true);
      expect(soldOut.querySelector(".sold-out")!.textContent!.trim()).toBe("Sold out");
      await tap(el, soldOut);
      expect(store.lines).toEqual([]);
    });

    it("follows a change of served menus or products", async () => {
      const { el } = await served();
      await search(el, "o");
      expect(groups(el).map((group) => group.menu)).toEqual([
        "menu-lunch",
        "menu-drinks",
        "menu-brunch",
      ]);
      expect(groupEntry(el, "menu-brunch", "Porridge").disabled).toBe(false);

      el.menus = [lunch(), brunchMenu()];
      await el.updateComplete;
      expect(groups(el).map((group) => group.menu)).toEqual(["menu-lunch", "menu-brunch"]);

      el.servedProducts = SERVED.map((each) =>
        each === porridge ? { ...each, available: false } : each,
      );
      await el.updateComplete;
      expect(groupEntry(el, "menu-brunch", "Porridge").hasAttribute("data-sold-out")).toBe(true);
    });

    it("puts the newly selected menu first", async () => {
      const { el } = await served();
      await search(el, "co");
      el.menu = drinksMenu();
      el.products = DRINKS_PRODUCTS;
      await el.updateComplete;
      expect(groups(el).map(({ menu, heading }) => ({ menu, heading }))).toEqual([
        { menu: "menu-drinks", heading: "Drinks (this menu)" },
        { menu: "menu-lunch", heading: "Lunch" },
      ]);
    });

    it("groups the results while a section is open, and goes back to it when cleared", async () => {
      const { el } = await served();
      await tap(el, entry(el, "structure", "Comfort meals (ES)"));
      await search(el, "co");
      expect(regions(el)).toEqual(["search", "results"]);
      expect(groups(el).map((group) => group.menu)).toEqual(["menu-lunch", "menu-drinks"]);
      await search(el, "");
      expect(regions(el)).toEqual(["search", "section"]);
      expect(breadcrumb(el)).toBe("Home › Comfort meals (ES)");
    });

    describe.each(["light", "dark"] as const)("between the groups (%s theme)", (theme) => {
      async function servedIn(menus: TillZoneMenu[]) {
        const { el, host } = await mountWidget<TillMenuBrowser>(
          "till-menu-browser",
          {
            menu: lunch(),
            products: PRODUCTS,
            store: new WorkingOrderStore(),
            menus,
            servedProducts: SERVED,
          },
          theme,
        );
        await widen(host, 600);
        return { el, host };
      }

      /** The colour `--wt-color-border` resolves to where the results are drawn. */
      function borderToken(el: TillMenuBrowser): string {
        const probe = document.createElement("span");
        probe.style.color = "var(--wt-color-border)";
        root(el).querySelector('[data-region="results"]')!.appendChild(probe);
        const colour = getComputedStyle(probe).color;
        probe.remove();
        return colour;
      }

      const lineAbove = (group: HTMLElement) => {
        const style = getComputedStyle(group);
        return { width: style.borderTopWidth, colour: style.borderTopColor };
      };

      it("draws a thin line in the border colour between consecutive menu groups, and none outside them", async () => {
        const { el } = await servedIn([lunch(), drinksMenu(), brunchMenu()]);
        await search(el, "o");
        const sections = groupSections(el);
        expect(sections.map((group) => group.dataset.menu)).toEqual([
          "menu-lunch",
          "menu-drinks",
          "menu-brunch",
        ]);
        const line = { width: "1px", colour: borderToken(el) };
        expect(lineAbove(sections[0]!).width).toBe("0px");
        expect(lineAbove(sections[1]!)).toEqual(line);
        expect(lineAbove(sections[2]!)).toEqual(line);
        for (const group of sections) expect(getComputedStyle(group).borderBottomWidth).toBe("0px");
        expect(root(el).querySelectorAll('[data-region="results"] hr')).toHaveLength(0);

        // The line lies below the group above's last tile and above the next group's heading.
        for (const [above, below] of [
          [sections[0]!, sections[1]!],
          [sections[1]!, sections[2]!],
        ] as const) {
          const lastTile = [...above.querySelectorAll<HTMLElement>("wt-button[data-kind]")].at(-1)!;
          const lineTop = below.getBoundingClientRect().top;
          expect(lastTile.getBoundingClientRect().bottom).toBeLessThan(lineTop);
          expect(lineTop).toBeLessThan(below.querySelector("h3")!.getBoundingClientRect().top);
        }
      });

      it("draws no line for a device served one menu", async () => {
        const { el } = await servedIn([lunch()]);
        await search(el, "co");
        expect(groupSections(el)).toEqual([]);
        const results = root(el).querySelector<HTMLElement>('[data-region="results"]')!;
        const lines = [results, ...results.querySelectorAll<HTMLElement>("section, hr")].filter(
          (node) => node.localName === "hr" || getComputedStyle(node).borderTopWidth !== "0px",
        );
        expect(lines).toEqual([]);
      });

      it.each([
        ["en-GB", "Search results"],
        ["es-ES", "Resultados de la búsqueda"],
      ] as const)(
        "in %s, names the results region for screen readers without drawing its heading, so the first group's heading is at the top",
        async (locale, name) => {
          setLocale(locale);
          const { el } = await servedIn([lunch(), drinksMenu()]);
          await search(el, "co");
          const results = root(el).querySelector<HTMLElement>('[data-region="results"]')!;
          const heading = root(el).getElementById(results.getAttribute("aria-labelledby")!)!;
          expect(heading.localName).toBe("h2");
          expect(heading.textContent!.trim()).toBe(name);
          expect(
            await page.getByRole("heading", { name, level: 2, exact: true }).elements(),
          ).toEqual([heading]);
          const box = heading.getBoundingClientRect();
          expect(box.width).toBeLessThanOrEqual(1);
          expect(box.height).toBeLessThanOrEqual(1);
          expect(getComputedStyle(heading).overflow).toBe("hidden");
          const firstHeading = groupSections(el)[0]!.querySelector("h3")!;
          expect(
            Math.abs(
              firstHeading.getBoundingClientRect().top - results.getBoundingClientRect().top,
            ),
          ).toBeLessThan(1);
        },
      );
    });
  });

  describe("ordering", () => {
    it("a product tile rings up one of that product", async () => {
      const { el, store } = await mount();
      await tap(el, entry(el, "shortcuts", "Java"));
      expect(store.lines).toEqual([{ product: java, quantity: "1" }]);
    });

    it("a weighed product asks for its quantity without touching the basket", async () => {
      const { el, store } = await mount({ menu: lunch(withShortcuts(COUNTER_TILES)) });
      const selected: unknown[] = [];
      store.on("product-selected", (picked) => selected.push(picked));
      await tap(el, entry(el, "shortcuts", "Almonds"));
      expect(selected).toEqual([almonds]);
      expect(store.lines).toEqual([]);
    });

    it("has no weight entry of its own unless asked to weigh", async () => {
      const { el } = await mount({ menu: lunch(withShortcuts(COUNTER_TILES)) });
      await tap(el, entry(el, "shortcuts", "Almonds"));
      expect(root(el).querySelector("till-tender-pay")).toBeNull();
    });

    it("asked to weigh, takes a weighed product's quantity itself and adds it", async () => {
      const { el, store } = await mount({
        menu: lunch(withShortcuts(COUNTER_TILES)),
        weighs: true,
      });
      await tap(el, entry(el, "shortcuts", "Almonds"));
      const weigh = root(el).querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
        "till-tender-pay",
      )!;
      await weigh.updateComplete;
      weigh
        .shadowRoot!.querySelector("till-numeric-pad")!
        .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "0.5" } }));
      await weigh.updateComplete;
      weigh.shadowRoot!.querySelector<HTMLElement>("wt-button.add")!.click();
      expect(store.lines).toEqual([{ product: almonds, quantity: "0.5" }]);
    });

    it("uses the full width for a weighed dish's action", async () => {
      const { el } = await mount({
        menu: lunch(withShortcuts(COUNTER_TILES)),
        weighs: true,
      });
      await tap(el, entry(el, "shortcuts", "Almonds"));
      const weigh = root(el).querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
        "till-tender-pay",
      )!;
      await weigh.updateComplete;
      const add = weigh.shadowRoot!.querySelector<HTMLElement>("wt-button.add")!;
      expect(weigh.getBoundingClientRect().right - add.getBoundingClientRect().right).toBeLessThan(
        2,
      );
    });

    it("a fractional custom unit asks for its quantity without touching the basket", async () => {
      const portion = product("portion", "Serving", {
        unit: {
          staffName: "Staff unit",
          staffAbbreviation: "su",
          id: "custom-portion",
          name: { en: "portion" },
          abbreviation: { en: "pt" },
          precision: 2,
          hardwareUnit: null,
        },
      });
      const { el, store } = await mount({
        menu: lunch({ structure: { members: [member("portion")] } }),
        products: [portion],
      });
      const selected: unknown[] = [];
      store.on("product-selected", (picked) => selected.push(picked));
      await tap(el, entry(el, "structure", "Serving"));
      expect(selected).toEqual([portion]);
      expect(store.lines).toEqual([]);
    });

    it("does not take a unit merely named kg for a weighed one", async () => {
      const namedKg = product("named-kg", "Cheese", {
        unit: {
          staffName: "Staff unit",
          staffAbbreviation: "su",
          id: "custom-kg",
          name: { en: "kg" },
          abbreviation: { en: "kg" },
          precision: 0,
          hardwareUnit: null,
        },
      });
      const { el, store } = await mount({
        menu: lunch({ structure: { members: [member("named-kg")] } }),
        products: [namedKg],
      });
      const selected: unknown[] = [];
      store.on("product-selected", (picked) => selected.push(picked));
      await tap(el, entry(el, "structure", "Cheese"));
      expect(selected).toEqual([]);
      expect(store.lines).toEqual([{ product: namedKg, quantity: "1" }]);
    });

    it("a product with variants opens the modifier picker, which adds the choice and closes", async () => {
      const { el, store } = await mount();
      await tap(el, entry(el, "structure", "Comfort meals (ES)"));
      await tap(el, entry(el, "section", "Wine"));
      const picker = root(el).querySelector("till-modifier-picker")!;
      expect(picker.product).toBe(wine);
      const detail: ModifierConfirmDetail = { product: wine, note: "no ice" };
      picker.dispatchEvent(new CustomEvent("wt-modifier-confirm", { detail }));
      await el.updateComplete;
      expect(store.lines).toEqual([{ product: wine, quantity: "1", note: "no ice" }]);
      expect(root(el).querySelector("till-modifier-picker")).toBeNull();
    });

    it("adds two Sirloins with their default as one line of 2", async () => {
      const sirloin = product("sirloin", "Sirloin", {
        unitPrice: "20.00",
        offeredModifiers: [
          {
            kind: "options",
            id: "doneness",
            name: "Doneness",
            customerName: {},
            kitchenName: "Doneness KDS",
            defaultLabelId: "medium",
            labels: [
              { id: "rare", name: "Rare", customerName: {}, kitchenName: "Rare", available: true },
              {
                id: "medium",
                name: "Medium",
                customerName: {},
                kitchenName: "Medium",
                available: true,
              },
            ],
          },
        ],
      });
      const { el, store } = await mount({
        menu: lunch({ structure: { members: [member("sirloin")] } }),
        products: [sirloin],
      });
      await tap(el, entry(el, "structure", "Sirloin"));
      const picker = root(el).querySelector("till-modifier-picker")!;
      await picker.updateComplete;
      await userEvent.click(
        picker
          .shadowRoot!.querySelector(".dish-options-foot wt-stepper")!
          .shadowRoot!.querySelector<HTMLElement>('button[data-step="1"]')!,
      );
      await userEvent.click(picker.shadowRoot!.querySelector(".confirm")!);
      expect(store.lines).toMatchObject([
        { quantity: "2", options: [{ listId: "doneness", labelId: "medium" }] },
      ]);
      expect(root(el).querySelector("till-modifier-picker")).toBeNull();
    });

    it("cancelling the modifier picker adds nothing", async () => {
      const { el, store } = await mount();
      await search(el, "wine");
      await tap(el, entry(el, "results", "Wine"));
      root(el)
        .querySelector("till-modifier-picker")!
        .dispatchEvent(new CustomEvent("wt-modifier-cancel"));
      await el.updateComplete;
      expect(root(el).querySelector("till-modifier-picker")).toBeNull();
      expect(store.lines).toEqual([]);
    });

    it("a search result and a product in the structure ring up as a tile does", async () => {
      const { el, store } = await mount();
      await search(el, "cola");
      await tap(el, entry(el, "results", "Cola"));
      await search(el, "");
      await tap(el, entry(el, "structure", "Water"));
      expect(store.lines).toEqual([
        { product: cola, quantity: "1" },
        { product: water, quantity: "1" },
      ]);
    });
  });

  describe("tile colours", () => {
    const blue = product("blue", "Blue", { color: "blue" });
    const pink = product("pink", "Pink", { color: "pink" });
    const blueGone = product("bluegone", "Blue gone", { color: "blue", available: false });
    const pinkGone = product("pinkgone", "Pink gone", { color: "pink", available: false });
    const unset = product("unset", "Unset", { color: null });
    const bare = product("bare", "Bare");
    const junk = product("junk", "Junk", { color: "#256bb1" as never });
    const plainGone = product("plaingone", "Plain gone", { available: false });
    const inside = product("inside", "Inside");
    const red = section("sec-red", "red-internal", { en: "Red (EN)" }, [member("inside")], "red");
    const painted = [blue, pink, blueGone, pinkGone, unset, bare, junk, plainGone, inside];

    async function mountPainted(
      theme: Theme,
      store = new WorkingOrderStore(),
    ): Promise<TillMenuBrowser> {
      const { el } = await mountWidget<TillMenuBrowser>(
        "till-menu-browser",
        {
          menu: lunch({
            structure: {
              members: [
                ...[
                  "blue",
                  "pink",
                  "bluegone",
                  "pinkgone",
                  "unset",
                  "bare",
                  "junk",
                  "plaingone",
                ].map(member),
                red,
              ],
            },
            ...withShortcuts([]),
          }),
          products: painted,
          store,
        },
        theme,
      );
      return el;
    }

    const inner = (tile: Button): HTMLButtonElement => tile.shadowRoot!.querySelector("button")!;
    const background = (tile: Button): string => getComputedStyle(inner(tile)).backgroundColor;
    const ink = (tile: Button, label: string): string =>
      getComputedStyle(tile.querySelector(label)!).color;
    const opacity = (tile: Button): number => Number(getComputedStyle(inner(tile)).opacity);

    /** The computed value of `property: value` on an element beside the widget, so a neutral tile is
     * compared with the theme's own tokens rather than with another tile. */
    function token(
      el: TillMenuBrowser,
      property: "color" | "background-color" | "border-color" | "width",
      value: string,
    ) {
      const probe = document.createElement("span");
      probe.style.setProperty(property, value);
      el.parentElement!.appendChild(probe);
      const computed = getComputedStyle(probe).getPropertyValue(property);
      probe.remove();
      return computed;
    }

    type Rgba = [number, number, number, number];

    function rgba(computed: string): Rgba {
      expect(computed).toMatch(/^rgba?\(/);
      const [r, g, b, a = 1] = computed.match(/[\d.]+/g)!.map(Number);
      return [r!, g!, b!, a];
    }

    /** `top` laid over the opaque `under`, at `top`'s own alpha unless `alpha` is given. */
    function over(top: Rgba, under: Rgba, alpha = top[3]): Rgba {
      const mix = (i: number) => top[i]! * alpha + under[i]! * (1 - alpha);
      return [mix(0), mix(1), mix(2), 1];
    }

    function contrast(a: Rgba, b: Rgba): number {
      const luminance = ([r, g, b]: Rgba) => {
        const [lr, lg, lb] = [r, g, b].map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * lr! + 0.7152 * lg! + 0.0722 * lb!;
      };
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi! + 0.05) / (lo! + 0.05);
    }

    /** The contrast a label is SEEN at: its colour on the tile's fill, the whole button then faded
     * by its opacity onto the page behind the widget. axe does not check a disabled control. */
    function seenContrast(el: TillMenuBrowser, tile: Button, label: string): number {
      const page = rgba(getComputedStyle(el.parentElement!).backgroundColor);
      const fade = opacity(tile) * Number(getComputedStyle(tile).opacity);
      const fill = over(rgba(background(tile)), page);
      const text = over(rgba(ink(tile, label)), fill);
      return contrast(over(text, page, fade), over(fill, page, fade));
    }

    type Shadow = {
      color: string;
      x: number;
      y: number;
      blur: number;
      spread: number;
      inset: boolean;
    };

    /** The inner button's box shadows, top first: on a sold-out painted tile, the stripe and then
     * the edge line drawn beneath it. */
    function shadows(tile: Button): Shadow[] {
      const value = getComputedStyle(inner(tile)).boxShadow;
      if (value === "none") return [];
      return value.split(/,(?![^(]*\))/).map((shadow) => {
        const color = shadow.match(/rgba?\([^)]*\)/)![0];
        const lengths = shadow
          .replace(color, "")
          .match(/-?[\d.]+px/g)!
          .map(parseFloat);
        expect(lengths).toHaveLength(4);
        const [x, y, blur, spread] = lengths;
        return {
          color,
          x: x!,
          y: y!,
          blur: blur!,
          spread: spread!,
          inset: shadow.includes("inset"),
        };
      });
    }

    /** Drawn inside the tile as a solid band from its left edge, `x` wide. */
    const flat = (shadow?: Shadow): shadow is Shadow =>
      !!shadow &&
      shadow.inset &&
      shadow.x > 0 &&
      shadow.y === 0 &&
      shadow.blur === 0 &&
      shadow.spread === 0;

    const stripe = (tile: Button) => {
      const [band, edge] = shadows(tile);
      return { color: band?.color, band, edge };
    };

    const SOLD_OUT = ["Blue gone", "Pink gone", "Plain gone"];

    describe.each(["light", "dark"] as const)("%s theme", (theme) => {
      it("paints a tile with the theme's colour and text, and keeps the fill in its sold-out stripe", async () => {
        const el = await mountPainted(theme);
        for (const [name, colour] of [
          ["Blue", "blue"],
          ["Pink", "pink"],
        ]) {
          const tile = entry(el, "structure", name!);
          const fill = token(el, "background-color", `var(--wt-color-palette-${colour})`);
          const text = token(el, "color", `var(--wt-color-on-palette-${colour})`);
          expect(background(tile)).toBe(fill);
          expect(ink(tile, ".name")).toBe(text);
          expect(ink(tile, ".price")).toBe(text);
          expect(stripe(entry(el, "structure", `${name} gone`)).color).toBe(fill);
        }
      });

      it("draws every sold-out tile on the sunken surface, never its colour or an available tile's surface", async () => {
        const el = await mountPainted(theme);
        const sunken = token(el, "background-color", "var(--wt-color-surface-sunken)");
        const surface = token(el, "background-color", "var(--wt-color-surface)");
        expect(sunken).not.toBe(surface);
        if (theme === "light")
          expect(sunken).toBe(token(el, "background-color", "var(--wt-color-border)"));
        for (const name of SOLD_OUT) expect(background(entry(el, "structure", name))).toBe(sunken);
      });

      it("keeps a sold-out painted tile's colour as a stripe one --wt-space-1 wide, and gives a plain one none", async () => {
        const el = await mountPainted(theme);
        const space1 = parseFloat(token(el, "width", "var(--wt-space-1)"));
        expect(space1).toBe(4);
        for (const name of ["Blue gone", "Pink gone"]) {
          const { band } = stripe(entry(el, "structure", name));
          expect(band, name).toMatchObject({ x: space1, y: 0, blur: 0, spread: 0, inset: true });
        }
        expect(shadows(entry(el, "structure", "Plain gone"))).toEqual([]);
      });

      it("centres a striped sold-out tile's labels on the tile, as on a plain one", async () => {
        const el = await mountPainted(theme);
        const centre = (box: DOMRect) => box.left + box.width / 2;
        const offsets = SOLD_OUT.flatMap((name) => {
          const tile = entry(el, "structure", name);
          const middle = centre(inner(tile).getBoundingClientRect());
          return [".label", ".name"].map((part) => ({
            part: `${name} ${part}`,
            off: Math.abs(centre(tile.querySelector(part)!.getBoundingClientRect()) - middle),
          }));
        });
        expect(offsets.filter(({ off }) => off > 1)).toEqual([]);
      });

      it("keeps every palette colour's stripe at 3:1 on a sold-out tile, or edged by a line that is", async () => {
        const gone = CALENDAR_COLOURS.map((color, i) =>
          product(`gone${i}`, `Gone ${color}`, { color, available: false }),
        );
        const { el } = await mountWidget<TillMenuBrowser>(
          "till-menu-browser",
          {
            menu: lunch({
              structure: { members: gone.map((_, i) => member(`gone${i}`)) },
              ...withShortcuts([]),
            }),
            products: gone,
            store: new WorkingOrderStore(),
          },
          theme,
        );
        const page = rgba(getComputedStyle(el.parentElement!).backgroundColor);
        const unseen = CALENDAR_COLOURS.flatMap((color) => {
          const tile = entry(el, "structure", `Gone ${color}`);
          const fill = over(rgba(background(tile)), page);
          const { band: drawn, edge } = stripe(tile);
          if (!flat(drawn)) return [color];
          const band = over(rgba(drawn.color), fill);
          if (contrast(band, fill) >= 3) return [];
          if (!flat(edge)) return [color];
          const line = over(rgba(edge.color), fill);
          const shown = edge.x - drawn.x;
          return shown >= 1 && contrast(line, fill) >= 3 && contrast(line, band) >= 3
            ? []
            : [color];
        });
        expect(unseen).toEqual([]);
      });

      if (theme === "dark")
        it("sinks a sold-out tile to the page's own level in the dark theme, edged apart from it", async () => {
          const el = await mountPainted(theme);
          const black: Rgba = [0, 0, 0, 1];
          const page = rgba(token(el, "background-color", "var(--wt-color-bg)"));
          for (const name of SOLD_OUT) {
            const tile = entry(el, "structure", name);
            // Contrast against black rises with lightness, so this reads "no lighter than".
            expect(contrast(rgba(background(tile)), black)).toBeLessThanOrEqual(
              contrast(page, black),
            );
            expect(getComputedStyle(inner(tile)).borderTopColor).not.toBe(background(tile));
          }
        });

      it("reads a sold-out tile's name, price and Sold out at 4.5:1 or more where it is seen", async () => {
        const el = await mountPainted(theme);
        const readings = SOLD_OUT.flatMap((name) =>
          [".name", ".price", ".sold-out"].map((label) => ({
            label: `${name} ${label}`,
            seen: seenContrast(el, entry(el, "structure", name), label),
          })),
        );
        expect(readings.filter(({ seen }) => seen < 4.5)).toEqual([]);
      });

      it("never paints a coloured section's tile, folder or filter notice in its colour", async () => {
        const el = await mountPainted(theme);
        const surface = token(el, "background-color", "var(--wt-color-surface)");
        const body = token(el, "color", "var(--wt-color-text)");
        const muted = token(el, "color", "var(--wt-color-text-muted)");
        const tile = entry(el, "structure", "Red (EN)");
        expect(background(tile)).toBe(surface);
        expect(background(tile)).toBe(background(entry(el, "structure", "Bare")));
        expect(tile.hasAttribute("style")).toBe(false);
        expect(ink(tile, ".name")).toBe(body);
        const icon = tile.querySelector("wt-icon")!.shadowRoot!.querySelector("svg")!;
        expect(getComputedStyle(icon).fill).toBe(muted);
        el.products = painted.filter((product) => product !== inside);
        el.unfilteredProducts = painted;
        await el.updateComplete;
        const filtered = entry(el, "structure", "Red (EN)");
        expect(filtered.querySelector(".kind")!.textContent).toBe("Nothing matches the filter");
        expect(ink(filtered, ".kind")).toBe(muted);
        expect(muted).not.toBe(body);
      });

      it("draws a null, a missing and a malformed colour neutral", async () => {
        const el = await mountPainted(theme);
        const surface = token(el, "background-color", "var(--wt-color-surface)");
        const muted = token(el, "color", "var(--wt-color-text-muted)");
        const body = token(el, "color", "var(--wt-color-text)");
        const tiles = ["Unset", "Bare", "Junk"].map((name) => entry(el, "structure", name));
        for (const tile of tiles) {
          expect(background(tile)).toBe(surface);
          expect(background(tile)).toBe(background(tiles[1]!));
          expect(ink(tile, ".name")).toBe(body);
          expect(ink(tile, ".price")).toBe(muted);
          expect(tile.hasAttribute("style")).toBe(false);
        }
        expect(muted).not.toBe(body);
      });

      it("does not paint an uncoloured product inside a coloured section", async () => {
        const el = await mountPainted(theme);
        const surface = token(el, "background-color", "var(--wt-color-surface)");
        await tap(el, entry(el, "structure", "Red (EN)"));
        const tile = entry(el, "section", "Inside");
        expect(background(tile)).toBe(surface);
        expect(tile.hasAttribute("style")).toBe(false);
      });

      // wt-button has no pressed style of its own, so there is none here to keep.
      it("keeps hovered plain and painted tiles opaque", async () => {
        const el = await mountPainted(theme);
        await userEvent.hover(entry(el, "structure", "Bare"));
        await expect.poll(() => inner(entry(el, "structure", "Bare")).matches(":hover")).toBe(true);
        const neutral = opacity(entry(el, "structure", "Bare"));
        const blue = entry(el, "structure", "Blue");
        const border = getComputedStyle(inner(blue)).borderTopColor;
        await userEvent.hover(blue);
        await expect.poll(() => inner(blue).matches(":hover")).toBe(true);
        const blueHovered = opacity(blue);
        expect(getComputedStyle(inner(blue)).borderTopColor).toBe(ink(blue, ".name"));
        expect(getComputedStyle(inner(blue)).borderTopColor).not.toBe(border);
        expect(neutral).toBe(1);
        expect(blueHovered).toBe(neutral);
        expect(opacity(entry(el, "structure", "Bare"))).toBe(1);
        await userEvent.unhover(inner(blue));
        await expect.poll(() => inner(blue).matches(":hover")).toBe(false);
        expect(getComputedStyle(inner(blue)).borderTopColor).toBe(border);
      });

      it("keeps a sold-out painted tile's border when hovered", async () => {
        const el = await mountPainted(theme);
        const tile = entry(el, "structure", "Blue gone");
        await userEvent.hover(tile);
        await expect.poll(() => inner(tile).matches(":hover")).toBe(true);
        expect(getComputedStyle(inner(tile)).borderTopColor).toBe(
          token(el, "border-color", "var(--wt-color-border)"),
        );
      });

      it("draws a sold-out tile, painted or not, unfaded and available for information, saying Sold out in the body colour", async () => {
        const store = new WorkingOrderStore();
        const el = await mountPainted(theme, store);
        const body = token(el, "color", "var(--wt-color-text)");
        for (const name of SOLD_OUT) {
          const tile = entry(el, "structure", name);
          expect(opacity(tile)).toBe(1);
          expect(tile.hasAttribute("data-sold-out")).toBe(true);
          expect(tile.querySelector(".sold-out")!.textContent!.trim()).toBe("Sold out");
          expect(ink(tile, ".sold-out")).toBe(body);
          await tap(el, tile);
        }
        expect(store.lines).toEqual([]);
      });

      it("says Agotado on a sold-out painted tile in Spanish", async () => {
        setLocale("es-ES");
        const el = await mountPainted(theme);
        for (const name of ["Blue gone", "Pink gone"])
          expect(entry(el, "structure", name).querySelector(".sold-out")!.textContent!.trim()).toBe(
            "Agotado",
          );
      });
    });
  });

  describe("an unavailable product keeps its place, greyed (D12)", () => {
    it("in the home grid: a grid of four with the second unavailable keeps it second, and a tap opens information without adding it", async () => {
      const { el, store } = await mount({ menu: lunch(withShortcuts(FOUR_TILES)) });
      const tiles = entries(el, "shortcuts");
      expect(names(tiles)).toEqual(["Java", "Burger", "Cola", "Water"]);
      expect(tiles.map((tile) => tile.hasAttribute("data-sold-out"))).toEqual([
        false,
        true,
        false,
        false,
      ]);
      await tap(el, tiles[1]!);
      expect(root(el).querySelector("till-product-info")).not.toBeNull();
      expect(store.lines).toEqual([]);
      expect(root(el).querySelector("till-modifier-picker")).toBeNull();
    });

    it("in search: a sold-out product placed under two sections is listed once, greyed", async () => {
      const { el } = await mount({ menu: soldOutMenu() });
      await search(el, "burger");
      const results = entries(el, "results");
      expect(names(results)).toEqual(["Burger"]);
      expect(results[0]!.hasAttribute("data-sold-out")).toBe(true);
    });

    it("in its section: greyed, in order", async () => {
      const { el } = await mount();
      await tap(el, entry(el, "structure", "Comfort meals (ES)"));
      const shown = entries(el, "section");
      expect(names(shown)).toEqual(["Almonds", "Burger", "Wine"]);
      expect(shown.map((button) => button.hasAttribute("data-sold-out"))).toEqual([
        false,
        true,
        false,
      ]);
    });

    it("keeps a section whose products are all sold out, in place, with its products greyed", async () => {
      const { el } = await mount({ menu: soldOutMenu() });
      expect(names(entries(el, "shortcuts"))).toEqual(["Sold out (EN)", "Water"]);
      expect(names(entries(el, "structure"))).toEqual([
        "Comfort meals (ES)",
        "Sold out (EN)",
        "Water",
      ]);
      await tap(el, entry(el, "structure", "Sold out (EN)"));
      const shown = entries(el, "section");
      expect(names(shown)).toEqual(["Burger", "Cake"]);
      expect(shown.map((button) => button.hasAttribute("data-sold-out"))).toEqual([true, true]);
    });

    it("keeps a product with only some variants sold out orderable, beside one with all sold out, greyed", async () => {
      const variant = (id: string, available: boolean) => ({
        ...sellingValuesOf(java),
        id,
        name: id,
        unitPrice: "4.50",
        available,
      });
      const mixed = product("red-wine", "Red wine", {
        variants: [variant("125", false), variant("175", true)],
      });
      const allGone = product("cava", "Cava", { variants: [variant("glass", false)] });
      const { el, store } = await mount({
        menu: lunch({
          structure: { members: [member("java"), member("red-wine"), member("cava")] },
        }),
        products: [java, mixed, allGone],
      });
      const shown = entries(el, "structure");
      expect(names(shown)).toEqual(["Java", "Red wine", "Cava"]);
      expect(shown.map((button) => button.hasAttribute("data-sold-out"))).toEqual([
        false,
        false,
        true,
      ]);
      await tap(el, entry(el, "structure", "Red wine"));
      expect(root(el).querySelector("till-modifier-picker")!.product).toBe(mixed);
      expect(store.lines).toEqual([]);
    });

    it("says Sold out on a sold-out product in the home grid, a section and search", async () => {
      const { el } = await mount({ menu: lunch(withShortcuts(FOUR_TILES)) });
      const soldOut = (button: Button) => button.querySelector(".sold-out")?.textContent?.trim();
      expect(entries(el, "shortcuts").map(soldOut)).toEqual([
        undefined,
        "Sold out",
        undefined,
        undefined,
      ]);
      await tap(el, entry(el, "structure", "Comfort meals (ES)"));
      expect(entries(el, "section").map(soldOut)).toEqual([undefined, "Sold out", undefined]);
      await search(el, "burger");
      expect(entries(el, "results").map(soldOut)).toEqual(["Sold out"]);
    });

    it("says it in the till's language", async () => {
      setLocale("es-ES");
      const { el } = await mount({ menu: lunch(withShortcuts(FOUR_TILES)) });
      expect(entry(el, "shortcuts", "Burger").querySelector(".sold-out")!.textContent!.trim()).toBe(
        "Agotado",
      );
    });

    it("greys a product whose variants are all unavailable", async () => {
      const soldOutWine = {
        ...wine,
        variants: wine.variants!.map((variant) => ({ ...variant, available: false })),
      };
      const { el } = await mount({
        products: PRODUCTS.map((each) => (each === wine ? soldOutWine : each)),
      });
      await tap(el, entry(el, "structure", "Comfort meals (ES)"));
      expect(entry(el, "section", "Wine").hasAttribute("data-sold-out")).toBe(true);
    });
  });

  describe("a product the menu does not offer (D5)", () => {
    it("is left out of the structure, its section and search, while home cells stay in place", async () => {
      const { el } = await mount({ products: PRODUCTS.filter((each) => each !== cola) });
      expect(names(entries(el, "shortcuts"))).toEqual(["Java", "Burger", "Drinks (EN)", "Water"]);
      expect(root(el).querySelectorAll('[data-region="shortcuts"] .grid > *')).toHaveLength(6);
      expect(names(entries(el, "structure"))).not.toContain("Empty (EN)");
      await tap(el, entry(el, "structure", "Drinks (EN)"));
      expect(names(entries(el, "section"))).toEqual(["Lemonade", "Cask"]);
      await search(el, "beer");
      await tap(el, entry(el, "results", "Beer (EN)"));
      expect(names(entries(el, "section"))).toEqual(["Cask"]);
      await search(el, "col");
      expect(entries(el, "results")).toEqual([]);
    });

    it("keeps a blank tile for a product in the structure that has no offer", async () => {
      const { el } = await mount({
        menu: lunch(withShortcuts(FOUR_TILES)),
        products: PRODUCTS.filter((each) => each !== cola),
      });
      expect(names(entries(el, "shortcuts"))).toEqual(["Java", "Burger", "Water"]);
      expect(root(el).querySelectorAll('[data-region="shortcuts"] .grid > *')).toHaveLength(4);
    });
  });

  describe("who may order a product on its own", () => {
    const withOrdering = (
      ordering: NonNullable<TillProduct["ordering"]>,
      ...keys: string[]
    ): TillProduct[] =>
      PRODUCTS.map((each) =>
        keys.includes(each.id.slice(2)) ? { ...each, ordering } : { ...each, ordering: "public" },
      );

    it("leaves a product not sold separately out of the structure, its section and search while keeping home cells", async () => {
      const { el } = await mount({
        products: withOrdering("not_sold_separately", "cola", "cask", "java"),
      });
      expect(names(entries(el, "shortcuts"))).toEqual(["Burger", "Drinks (EN)", "Water"]);
      expect(root(el).querySelectorAll('[data-region="shortcuts"] .grid > *')).toHaveLength(6);
      await tap(el, entry(el, "structure", "Drinks (EN)"));
      expect(names(entries(el, "section"))).toEqual(["Lemonade"]);
      await search(el, "a");
      expect(names(entries(el, "results"))).toEqual([
        "Almonds",
        "Water",
        "Favourites (EN)",
        "Toast",
        "plain-internal",
        "Lemonade",
        "Comfort meals (ES)",
        "Wine",
        "Burger",
      ]);
    });

    it("shows a staff-only product as it shows a public one, and rings it up", async () => {
      // Staff only is for guest ordering, which does not exist yet, so every screen today is staff's.
      const { el, store } = await mount({
        menu: lunch(withShortcuts(FOUR_TILES)),
        products: withOrdering("staff_only", "cola"),
      });
      expect(names(entries(el, "shortcuts"))).toEqual(["Java", "Burger", "Cola", "Water"]);
      await search(el, "col");
      expect(names(entries(el, "results"))).toEqual(["Cola"]);
      await tap(el, entry(el, "results", "Cola"));
      expect(store.lines.map((line) => line.product.name)).toEqual(["Cola"]);
    });

    it("still offers a product not sold separately as an extra on a dish that lists it", async () => {
      const extra = {
        presentation: {
          name: "Cola",
          customerName: null,
          kitchenName: null,
          variantName: null,
          variantCustomerName: null,
          variantKitchenName: null,
        },
        portion: "1",
        unit: {
          staffName: "Staff unit",
          staffAbbreviation: "su",
          name: { en: "Each", es: "Each (es)", ca: "Each (ca)", eu: "Each (eu)", gl: "Each (gl)" },
          hardwareUnit: null,
          id: "00000000-0000-0000-0000-000000000001",
          abbreviation: { en: "ea", es: "pc", ca: "u", eu: "u", gl: "u" },
          precision: 0,
        },
        productId: "p-cola",
        name: "Cola",
        customerName: null,
        kitchenName: null,
        price: "1.00",
        maxQuantity: 1,
        preselected: false,
        addAllergens: null,
        suitableFor: [],
      };
      const toastWithExtras = {
        ...toast,
        offeredModifiers: [
          {
            kind: "extras" as const,
            id: "list-drinks",
            name: "Drinks",
            customerName: null,
            kitchenName: null,
            minPicks: 0,
            maxPicks: 1,
            items: [extra],
          },
        ],
      };
      const { el } = await mount({
        products: [
          ...withOrdering("not_sold_separately", "cola").filter((each) => each.id !== toast.id),
          toastWithExtras,
        ],
      });
      await search(el, "col");
      expect(entries(el, "results")).toEqual([]);
      await search(el, "toast");
      await tap(el, entry(el, "results", "Toast"));
      const picker = root(el).querySelector("till-modifier-picker")!;
      await picker.updateComplete;
      const tiles = [
        ...picker.shadowRoot!.querySelectorAll<HTMLElement & { label: string }>("wt-choice-tile"),
      ];
      expect(
        [picker.shadowRoot!.textContent, ...tiles.map((tile) => tile.label)].join(" "),
      ).toContain("Cola");
    });
  });

  describe("a section a diet filter empties keeps its place, greyed (A297)", () => {
    // Favourites holds Lemonade and Java; the filter hides both. Drinks follows it.
    const filtered = PRODUCTS.filter((each) => each !== lemonade && each !== java);

    function box(button: Button): { x: number; y: number } {
      const { x, y } = button.getBoundingClientRect();
      return { x, y };
    }

    it("stays at its structure position, disabled and saying nothing matches, the next tile not moving", async () => {
      const { el, host } = await mount({ products: PRODUCTS });
      await widen(host, 800);
      const unfilteredDrinks = box(entry(el, "structure", "Drinks (EN)"));

      el.products = filtered;
      el.unfilteredProducts = PRODUCTS;
      await el.updateComplete;
      await widen(host, 800);

      expect(names(entries(el, "structure"))).toEqual([
        "Favourites (EN)",
        "Drinks (EN)",
        "Comfort meals (ES)",
        "plain-internal",
        "Water",
      ]);
      const favouritesTile = entry(el, "structure", "Favourites (EN)");
      expect(favouritesTile.dataset.kind).toBe("section");
      expect(favouritesTile.disabled).toBe(true);
      expect(favouritesTile.hasAttribute("data-filtered")).toBe(true);
      expect(favouritesTile.hasAttribute("data-sold-out")).toBe(false);
      expect(favouritesTile.querySelector(".kind")!.textContent!.trim()).toBe(
        "Nothing matches the filter",
      );
      expect(box(entry(el, "structure", "Drinks (EN)"))).toEqual(unfilteredDrinks);
      expect(entry(el, "structure", "Drinks (EN)").hasAttribute("data-filtered")).toBe(false);
      expect(entry(el, "structure", "Drinks (EN)").disabled).toBe(false);
    });

    it("does not open when tapped", async () => {
      const { el } = await mount({ products: filtered, unfilteredProducts: PRODUCTS });
      await tap(el, entry(el, "structure", "Favourites (EN)"));
      expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
      expect(breadcrumb(el)).toBe("");
      expect(notice(el)).toBeNull();
    });

    it("says it in the till's language", async () => {
      setLocale("es-ES");
      const { el } = await mount({ products: filtered, unfilteredProducts: PRODUCTS });
      expect(
        entry(el, "structure", "Favourites (ES)").querySelector(".kind")!.textContent!.trim(),
      ).toBe("Nada coincide con el filtro");
    });

    it("is greyed where the filter hid what the inactive products left", async () => {
      const { el } = await mount({
        products: filtered,
        unfilteredProducts: PRODUCTS.filter((each) => each !== java),
      });
      expect(entry(el, "structure", "Favourites (EN)").hasAttribute("data-filtered")).toBe(true);
    });

    it("leaves out a section whose products are all inactive, the next tile moving up, as before", async () => {
      const { el, host } = await mount({ products: PRODUCTS });
      await widen(host, 800);
      const firstPlace = box(entry(el, "structure", "Favourites (EN)"));

      el.products = filtered;
      el.unfilteredProducts = filtered;
      await el.updateComplete;
      await widen(host, 800);

      expect(names(entries(el, "structure"))).toEqual([
        "Drinks (EN)",
        "Comfort meals (ES)",
        "plain-internal",
        "Water",
      ]);
      expect(box(entry(el, "structure", "Drinks (EN)"))).toEqual(firstPlace);
      expect(root(el).querySelector("[data-filtered]")).toBeNull();
    });

    it("leaves out a section whose products are all not sold separately, as before", async () => {
      const extrasOnly = PRODUCTS.map((each) =>
        each === lemonade || each === java
          ? { ...each, ordering: "not_sold_separately" as const }
          : each,
      );
      const { el } = await mount({ products: extrasOnly, unfilteredProducts: extrasOnly });
      expect(names(entries(el, "structure"))).not.toContain("Favourites (EN)");
      expect(root(el).querySelector("[data-filtered]")).toBeNull();
    });

    it("keeps a section whose products are all sold out as before: not greyed, and it opens", async () => {
      // The section itself is pinned without a filter in "keeps a section whose products are all
      // sold out, in place, with its products greyed".
      const { el } = await mount({
        menu: soldOutMenu(),
        products: PRODUCTS,
        unfilteredProducts: PRODUCTS,
      });
      const soldOut = entry(el, "structure", "Sold out (EN)");
      expect(soldOut.disabled).toBe(false);
      expect(soldOut.hasAttribute("data-filtered")).toBe(false);
      await tap(el, soldOut);
      expect(breadcrumb(el)).toBe("Home › Sold out (EN)");
    });

    it("draws a shortcut to such a section as the greyed tile, not a blank", async () => {
      const { el } = await mount({
        menu: lunch(withShortcuts([sectionTile("sec-fav"), productTile("water")])),
        products: filtered,
        unfilteredProducts: PRODUCTS,
      });
      expect(names(entries(el, "shortcuts"))).toEqual(["Favourites (EN)", "Water"]);
      expect(root(el).querySelectorAll('[data-region="shortcuts"] .slot')).toHaveLength(0);
      const shortcut = entry(el, "shortcuts", "Favourites (EN)");
      expect(shortcut.disabled).toBe(true);
      expect(shortcut.hasAttribute("data-filtered")).toBe(true);
    });

    it("greys a nested section the filter empties, in its place inside the open section", async () => {
      const { el } = await mount({
        products: PRODUCTS.filter((each) => each !== cask),
        unfilteredProducts: PRODUCTS,
      });
      await tap(el, entry(el, "structure", "Drinks (EN)"));
      const shown = entries(el, "section");
      expect(names(shown)).toEqual(["Cola", "Lemonade", "Beer (EN)"]);
      expect(shown.map((button) => button.hasAttribute("data-filtered"))).toEqual([
        false,
        false,
        true,
      ]);
      await tap(el, entry(el, "section", "Beer (EN)"));
      expect(breadcrumb(el)).toBe("Home › Drinks (EN)");
    });

    it("still names the missing section when the filter empties the section that is open", async () => {
      const { el } = await mount({ menu: lunch(withShortcuts(COUNTER_TILES)) });
      await tap(el, entry(el, "shortcuts", "Beer (EN)"));
      el.products = PRODUCTS.filter((each) => each !== cask);
      el.unfilteredProducts = PRODUCTS;
      await el.updateComplete;
      expect(notice(el)).toBe("This menu section is no longer available.");
      expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
    });

    it("still hides a product the filter rejects", async () => {
      const { el } = await mount({
        products: PRODUCTS.filter((each) => each !== water),
        unfilteredProducts: PRODUCTS,
      });
      expect(names(entries(el, "structure"))).not.toContain("Water");
    });
  });

  describe("an included menu shown directly", () => {
    type SectionNode = Extract<DocumentMember, { kind: "section" }>;
    const directly = (node: DocumentMember): DocumentMember => ({
      ...(node as SectionNode),
      direct: true,
    });
    /** Drinks included twice: at the top level as a folder named "Bar (EN)", and inside Food under
     * the included menu's own name. */
    const bar: DocumentMember = {
      ...(drinks as SectionNode),
      includedMenu: { id: "menu-drinks", name: "Drinks staff" },
      names: { en: "Bar (EN)", es: "Bar (ES)" },
      fixed: { names: { en: "Bar (EN)", es: "Bar (ES)" } },
    };
    const foodWithDrinks = section("sec-food", "food-internal", { es: "Comfort meals (ES)" }, [
      member("almonds"),
      drinks,
    ]);
    const twice = (top: DocumentMember, tiles: DocumentTile[] = []) =>
      lunch({ structure: { members: [top, foodWithDrinks] }, ...withShortcuts(tiles) });

    it("shows its sections and products on the home page, with no extra level", async () => {
      const { el } = await mount({
        menu: lunch({
          structure: {
            members: [
              favourites,
              directly(drinks),
              food,
              empty,
              plain,
              member("water"),
              member("ghost"),
            ],
          },
        }),
      });
      expect(names(entries(el, "structure"))).toEqual([
        "Favourites (EN)",
        "Cola",
        "Lemonade",
        "Beer (EN)",
        "Comfort meals (ES)",
        "plain-internal",
        "Water",
      ]);
    });

    it("opens one of its sections with a breadcrumb that skips the included menu", async () => {
      const { el } = await mount({
        menu: lunch({ structure: { members: [favourites, directly(drinks), food] } }),
      });
      await tap(el, entry(el, "structure", "Beer (EN)"));
      expect(breadcrumb(el)).toBe("Home › Beer (EN)");
      expect(names(entries(el, "section"))).toEqual(["Cask"]);
      expect(notice(el)).toBeNull();
    });

    it("inside a section, a direct include's members stand in its place", async () => {
      const { el } = await mount({
        menu: lunch({
          structure: {
            members: [
              section("sec-food", "food-internal", { es: "Comfort meals (ES)" }, [
                member("almonds"),
                directly(drinks),
                member("wine"),
              ]),
            ],
          },
        }),
      });
      await tap(el, entry(el, "structure", "Comfort meals (ES)"));
      expect(names(entries(el, "section"))).toEqual([
        "Almonds",
        "Cola",
        "Lemonade",
        "Cask",
        "Wine",
      ]);
      await search(el, "beer");
      await tap(el, entry(el, "results", "Beer (EN)"));
      expect(breadcrumb(el)).toBe("Home › Comfort meals (ES) › Beer (EN)");
      expect(names(entries(el, "section"))).toEqual(["Cask"]);
      await tap(el, [...root(el).querySelectorAll<HTMLElement>("nav.breadcrumb wt-button")][1]!);
      expect(breadcrumb(el)).toBe("Home › Comfort meals (ES)");
    });

    it("a shortcut to the included menu still opens it as a folder", async () => {
      const { el } = await mount({
        menu: lunch({
          structure: { members: [favourites, directly(drinks), food] },
          ...withShortcuts([sectionTile("sec-drinks")]),
        }),
      });
      await tap(el, entry(el, "shortcuts", "Drinks (EN)"));
      expect(breadcrumb(el)).toBe("Home › Drinks (EN)");
      expect(names(entries(el, "section"))).toEqual(["Cola", "Lemonade", "Cask"]);
      await tap(el, root(el).querySelector<HTMLElement>("[data-section-jump]")!);
      expect(root(el).activeElement?.textContent).toBe("Beer (EN)");
      expect(breadcrumb(el)).toBe("Home › Drinks (EN)");
    });

    it("never paints a folder in its override colour", async () => {
      const folder: DocumentMember = {
        ...(bar as SectionNode),
        color: "blue",
        fixed: { color: "blue" },
      };
      const { el } = await mount({ menu: lunch({ structure: { members: [folder] } }) });
      const tile = entry(el, "structure", "Bar (EN)");
      const resolved = (property: "backgroundColor" | "color", value: string) => {
        const probe = document.createElement("span");
        probe.style[property] = value;
        el.parentElement!.appendChild(probe);
        const read = getComputedStyle(probe)[property];
        probe.remove();
        return read;
      };
      expect(tile.hasAttribute("data-painted")).toBe(false);
      expect(tile.hasAttribute("style")).toBe(false);
      expect(getComputedStyle(tile.shadowRoot!.querySelector("button")!).backgroundColor).toBe(
        resolved("backgroundColor", "var(--wt-color-surface)"),
      );
      expect(getComputedStyle(tile.querySelector(".name")!).color).toBe(
        resolved("color", "var(--wt-color-text)"),
      );
    });

    it("the same included menu in two lists draws each copy with its own name", async () => {
      const { el } = await mount({ menu: twice(bar) });
      expect(names(entries(el, "structure"))).toEqual(["Bar (EN)", "Comfort meals (ES)"]);
      await tap(el, entry(el, "structure", "Bar (EN)"));
      expect(breadcrumb(el)).toBe("Home › Bar (EN)");
      expect(names(entries(el, "section"))).toEqual(["Cola", "Lemonade", "Cask"]);
      await tap(el, root(el).querySelector<HTMLElement>("nav.breadcrumb wt-button")!);
      await tap(el, entry(el, "structure", "Comfort meals (ES)"));
      expect(names(entries(el, "section"))).toEqual(["Almonds", "Cola", "Lemonade", "Cask"]);
      expect(
        [...root(el).querySelectorAll("[data-section-jump]")].map((link) =>
          link.textContent?.trim(),
        ),
      ).toEqual(["Drinks (EN)", "Beer (EN)"]);
      await search(el, "drinks");
      await tap(el, entry(el, "results", "Drinks (EN)"));
      expect(breadcrumb(el)).toBe("Home › Comfort meals (ES) › Drinks (EN)");

      const shownDirectly = await mount({ menu: twice(directly(bar)) });
      expect(names(entries(shownDirectly.el, "structure"))).toEqual([
        "Cola",
        "Lemonade",
        "Beer (EN)",
        "Comfort meals (ES)",
      ]);
      await tap(shownDirectly.el, entry(shownDirectly.el, "structure", "Comfort meals (ES)"));
      expect(names(entries(shownDirectly.el, "section"))).toEqual([
        "Almonds",
        "Cola",
        "Lemonade",
        "Cask",
      ]);
      expect(root(shownDirectly.el).querySelector("[data-section-jump]")!.textContent?.trim()).toBe(
        "Drinks (EN)",
      );
    });

    it("keeps an open folder open when a new menu shows it directly", async () => {
      const { el } = await mount({ menu: twice(bar) });
      await tap(el, entry(el, "structure", "Comfort meals (ES)"));
      await search(el, "drinks");
      await tap(el, entry(el, "results", "Drinks (EN)"));
      el.menu = lunch({
        structure: {
          members: [
            bar,
            section("sec-food", "food-internal", { es: "Comfort meals (ES)" }, [
              member("almonds"),
              directly(drinks),
            ]),
          ],
        },
      });
      await el.updateComplete;
      expect(notice(el)).toBeNull();
      expect(breadcrumb(el)).toBe("Home › Comfort meals (ES) › Drinks (EN)");
    });

    describe("two direct includes each holding one menu as a folder of its own name", () => {
      const named = (en: string): DocumentMember => ({ ...(drinks as SectionNode), names: { en } });
      const sides = (second = "Second bar") =>
        lunch({
          structure: {
            members: [
              directly(section("sec-left", "left-internal", { en: "Left" }, [named("First bar")])),
              directly(section("sec-right", "right-internal", { en: "Right" }, [named(second)])),
            ],
          },
        });

      it("opens the folder tapped, not the first copy drawn", async () => {
        const { el } = await mount({ menu: sides() });
        expect(names(entries(el, "structure"))).toEqual(["First bar", "Second bar"]);
        await tap(el, entry(el, "structure", "Second bar"));
        expect(breadcrumb(el)).toBe("Home › Second bar");
        await search(el, "beer");
        const copies = entries(el, "results");
        expect(names(copies)).toEqual(["Beer (EN)", "Beer (EN)"]);
        await tap(el, copies[1]!);
        expect(breadcrumb(el)).toBe("Home › Second bar › Beer (EN)");
        await tap(el, [...root(el).querySelectorAll<HTMLElement>("nav.breadcrumb wt-button")][1]!);
        expect(breadcrumb(el)).toBe("Home › Second bar");
        await tap(el, root(el).querySelector<HTMLElement>("nav.breadcrumb wt-button")!);
        await tap(el, entry(el, "structure", "First bar"));
        expect(breadcrumb(el)).toBe("Home › First bar");
      });

      it("keeps the copy open when a new menu still draws it", async () => {
        const { el } = await mount({ menu: sides() });
        await tap(el, entry(el, "structure", "Second bar"));
        el.menu = sides("Second bar, renamed");
        await el.updateComplete;
        expect(notice(el)).toBeNull();
        expect(breadcrumb(el)).toBe("Home › Second bar, renamed");
      });

      it("names the missing section when a new menu no longer draws the copy that was open", async () => {
        const { el } = await mount({ menu: sides() });
        await tap(el, entry(el, "structure", "Second bar"));
        el.menu = lunch({
          structure: {
            members: [
              directly(section("sec-left", "left-internal", { en: "Left" }, [named("First bar")])),
            ],
          },
        });
        await el.updateComplete;
        expect(notice(el)).toBe("This menu section is no longer available.");
        expect(names(entries(el, "structure"))).toEqual(["First bar"]);
      });
    });

    it("a shortcut to a menu included twice opens the top-level copy, and is drawn from it", async () => {
      // The two copies differ by name: "Bar (EN)" at the top level, "Drinks (EN)" inside Food.
      const renamedBar: DocumentMember = {
        ...(bar as SectionNode),
        fixed: { names: { en: "Bar (EN)" } },
      };
      const shortcut = [sectionTile("sec-drinks")];
      const { el } = await mount({ menu: twice(renamedBar, shortcut) });
      await tap(el, entry(el, "structure", "Comfort meals (ES)"));
      expect(names(entries(el, "section"))).toEqual(["Almonds", "Cola", "Lemonade", "Cask"]);
      expect(
        [...root(el).querySelectorAll("[data-section-jump]")].map((link) =>
          link.textContent?.trim(),
        ),
      ).toEqual(["Drinks (EN)", "Beer (EN)"]);
      await tap(el, root(el).querySelector<HTMLElement>("nav.breadcrumb wt-button")!);
      expect(names(entries(el, "shortcuts"))).toEqual(["Bar (EN)"]);
      const tile = entry(el, "shortcuts", "Bar (EN)");
      await tap(el, tile);
      expect(breadcrumb(el)).toBe("Home › Bar (EN)");

      // Greyed by a diet filter, it is still drawn from the copy it would open.
      const filtered = await mount({
        menu: twice(renamedBar, shortcut),
        products: PRODUCTS.filter((each) => each !== cola && each !== lemonade && each !== cask),
        unfilteredProducts: PRODUCTS,
      });
      expect(names(entries(filtered.el, "shortcuts"))).toEqual(["Bar (EN)"]);
      const greyed = entry(filtered.el, "shortcuts", "Bar (EN)");
      expect(greyed.hasAttribute("data-filtered")).toBe(true);

      // Shown directly, the top level holds no copy, so the shortcut opens the copy indexed last.
      const shownDirectly = await mount({
        menu: twice(directly(bar), [sectionTile("sec-drinks")]),
      });
      expect(names(entries(shownDirectly.el, "shortcuts"))).toEqual(["Drinks (EN)"]);
      await tap(shownDirectly.el, entry(shownDirectly.el, "shortcuts", "Drinks (EN)"));
      expect(breadcrumb(shownDirectly.el)).toBe("Home › Drinks (EN)");
    });
  });

  describe("an open section the menu no longer holds (menus spec §9)", () => {
    it("names the missing section and returns home when a new menu drops the open section", async () => {
      const { el } = await mount();
      await tap(el, entry(el, "structure", "Drinks (EN)"));
      el.menu = lunch({ structure: { members: [favourites, food] } });
      await el.updateComplete;
      expect(notice(el)).toBe("This menu section is no longer available.");
      expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
      expect(names(entries(el, "structure"))).toEqual(["Favourites (EN)", "Comfort meals (ES)"]);
    });

    it("goes home with no notice when the till switches to another menu, and again on the way back", async () => {
      const { el } = await mount();
      await tap(el, entry(el, "structure", "Drinks (EN)"));
      el.menu = lunch({ id: "menu-dinner", structure: { members: [favourites, food] } });
      await el.updateComplete;
      expect(notice(el)).toBeNull();
      expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
      el.menu = lunch();
      await el.updateComplete;
      expect(notice(el)).toBeNull();
      expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
      expect(names(entries(el, "structure"))).toContain("Drinks (EN)");
    });

    it("names the missing section when the open section's parent no longer holds it", async () => {
      const { el } = await mount();
      await tap(el, entry(el, "structure", "Drinks (EN)"));
      await search(el, "beer");
      await tap(el, entry(el, "results", "Beer (EN)"));
      el.menu = lunch({
        structure: {
          members: [
            section("sec-drinks", "drinks-internal", { en: "Drinks (EN)" }, [member("cola")]),
            beer,
          ],
        },
      });
      await el.updateComplete;
      expect(notice(el)).toBe("This menu section is no longer available.");
      expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
    });

    it("names the missing section when an ancestor in the breadcrumb is gone, though the section is still elsewhere", async () => {
      const { el } = await mount();
      await tap(el, entry(el, "structure", "Drinks (EN)"));
      await search(el, "beer");
      await tap(el, entry(el, "results", "Beer (EN)"));
      el.menu = lunch({ structure: { members: [food, beer] } });
      await el.updateComplete;
      expect(notice(el)).toBe("This menu section is no longer available.");
      expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
    });

    it("names the missing section when new products leave the open section with nothing to order", async () => {
      const { el } = await mount({ menu: lunch(withShortcuts(COUNTER_TILES)) });
      await tap(el, entry(el, "shortcuts", "Beer (EN)"));
      el.products = PRODUCTS.filter((each) => each !== cask);
      await el.updateComplete;
      expect(notice(el)).toBe("This menu section is no longer available.");
      expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
    });

    it("stays where it is, with no notice, when a new menu still holds the open section", async () => {
      const { el } = await mount();
      await tap(el, entry(el, "structure", "Drinks (EN)"));
      await search(el, "beer");
      await tap(el, entry(el, "results", "Beer (EN)"));
      el.menu = lunch({ versionId: "v2", structure: { members: [drinks] } });
      await el.updateComplete;
      expect(notice(el)).toBeNull();
      expect(breadcrumb(el)).toBe("Home › Drinks (EN) › Beer (EN)");
    });

    it("blanks a shortcut whose target a new menu lacks, with no notice", async () => {
      const { el } = await mount();
      el.menu = lunch({ structure: { members: [favourites, food, member("water")] } });
      await el.updateComplete;
      expect(names(entries(el, "shortcuts"))).toEqual(["Java", "Burger", "Water"]);
      expect(
        [...root(el).querySelectorAll('[data-region="shortcuts"] .grid > *')].map(
          (cell) => cell.localName,
        ),
      ).toEqual(["wt-button", "wt-button", "span", "span", "span", "wt-button"]);
      expect(notice(el)).toBeNull();
    });

    it("says it in the till's language, and clears it on the next step", async () => {
      setLocale("es-ES");
      const { el } = await mount();
      await tap(el, entry(el, "structure", "Drinks (ES)"));
      el.menu = lunch({ structure: { members: [favourites, member("water")] } });
      await el.updateComplete;
      expect(notice(el)).toBe("Esta sección de la carta ya no está disponible.");
      await tap(el, entry(el, "structure", "Favourites (ES)"));
      expect(notice(el)).toBeNull();
    });

    it("clears it when a product is picked or a search is typed", async () => {
      const { el, store } = await mount();
      const dropDrinks = async () => {
        await tap(el, entry(el, "structure", "Drinks (EN)"));
        el.menu = lunch({ structure: { members: [favourites, member("water")] } });
        await el.updateComplete;
        expect(notice(el)).toBe("This menu section is no longer available.");
      };
      await dropDrinks();
      await tap(el, entry(el, "structure", "Water"));
      expect(notice(el)).toBeNull();
      expect(store.lines).toEqual([{ product: water, quantity: "1" }]);
      el.menu = lunch();
      await el.updateComplete;
      await dropDrinks();
      await search(el, "c");
      expect(notice(el)).toBeNull();
    });
  });
});

describe("a tile's number in the New order (A797-10 D7)", () => {
  let phoneFont: FontFace;
  beforeAll(async () => {
    phoneFont = await loadPhoneFont();
  });
  afterAll(() => {
    document.fonts.delete(phoneFont);
  });
  const beerDish = product("beer", "Beer", { id: "beer", productId: "p-beer" });
  const inOrderMenu = (overrides: Partial<TillZoneMenu> = {}) =>
    lunch({
      structure: { members: [member("beer"), member("cola"), member("water")] },
      ...withShortcuts([productTile("beer"), productTile("cola")]),
      ...overrides,
    });
  const badge = (tile: Button) => tile.querySelector<HTMLElement>("[data-in-order-count]");
  /** After the next paint, by when a counted name has the room its badge's drawn width asks for. */
  const nextPaint = () =>
    new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
  /** The number the badge draws, read from its own rendering once it has drawn. */
  const shown = async (tile: Button) => {
    const count = badge(tile) as (HTMLElement & { updateComplete: Promise<boolean> }) | null;
    await count!.updateComplete;
    return count!.shadowRoot!.textContent!.trim();
  };

  it("a tile shows the number it is given, and none for 0 or no map", async () => {
    const { el } = await mount({
      menu: inOrderMenu(),
      products: [beerDish, cola, water],
      inOrder: new Map([["beer", 2]]),
    });
    const tile = entry(el, "structure", "Beer");
    expect(tile.hasAttribute("data-in-order")).toBe(true);
    expect(await shown(tile)).toBe("2");
    expect(badge(tile)!.getAttribute("aria-hidden")).toBe("true");
    expect(tile.querySelector(".name")!.textContent).toBe("Beer");
    const unsent = (n: number) =>
      countText(n, "order_counts.unsent", "order_counts.unsent_one").replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&",
      );
    const named = (n: number) =>
      page.getByRole("button", { name: new RegExp(`^Beer\\b.*, ${unsent(n)}$`) }).elements();
    expect(named(2)).toEqual(
      [
        ...entries(el, "shortcuts").filter(
          (each) => each.querySelector(".name")!.textContent === "Beer",
        ),
        tile,
      ].map((each) => each.shadowRoot!.querySelector("button")),
    );
    for (const other of ["Cola", "Water"]) expect(badge(entry(el, "structure", other))).toBeNull();

    el.inOrder = new Map([["beer", 1]]);
    await el.updateComplete;
    expect(await shown(tile)).toBe("1");
    expect(named(1)).toHaveLength(2);

    el.inOrder = new Map([["beer", 0]]);
    await el.updateComplete;
    expect(badge(tile)).toBeNull();
    expect(tile.hasAttribute("data-in-order")).toBe(false);
    expect(page.getByRole("button", { name: /unsent/ }).elements()).toHaveLength(0);

    el.inOrder = undefined;
    await el.updateComplete;
    expect(badge(tile)).toBeNull();
    expect(page.getByRole("button", { name: /unsent/ }).elements()).toHaveLength(0);
  });

  it("a search result and a shortcut of the same dish show the same number", async () => {
    const { el } = await mount({
      menu: inOrderMenu(),
      products: [beerDish, cola, water],
      inOrder: new Map([["beer", 3]]),
    });
    expect(await shown(entry(el, "shortcuts", "Beer"))).toBe("3");
    await search(el, "beer");
    expect(await shown(entry(el, "results", "Beer"))).toBe("3");
  });

  it("the order count badge sits 6 px outside the tile's top and end corner, clear of its name and inside the grid", async () => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(390, 844);
    try {
      const allergens = { milk: {} } as TillProduct["allergens"];
      const painted = product("painted", "Grilled octopus with smoked paprika", {
        color: "blue",
        allergens,
      });
      const plainDish = product("plain", "Mediterranean vegetables", { allergens });
      // Each dish in a grid of its own, so no taller neighbour stretches its tile and centres the
      // name away from the corner.
      for (const dish of [painted, plainDish]) {
        const { el } = await mount({
          menu: lunch({ structure: { members: [member(dish.id.slice(2))] }, ...withShortcuts([]) }),
          products: [dish],
          inOrder: new Map([[dish.id, 12]]),
        });
        await nextPaint();
        const tile = entry(el, "structure", dish.name);
        const box = badge(tile)!.getBoundingClientRect();
        const outer = tile.getBoundingClientRect();
        const grid = tile.closest(".grid")!.getBoundingClientRect();
        expect(box.width).toBeGreaterThan(0);
        expect(box.top).toBeCloseTo(outer.top - 6, 1);
        expect(box.right).toBeCloseTo(outer.right + 6, 1);
        expect(box.top).toBeGreaterThanOrEqual(grid.top);
        expect(box.right).toBeLessThanOrEqual(grid.right);
        for (const line of shownLines(tile.querySelector(".name")!))
          expect(clearOf(line, box), dish.name).toBe(true);
        cleanupWidgets();
      }
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });
  it("adding a dish leaves its tile and its row the same height, on a neutral and a painted tile", async () => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(390, 844);
    try {
      const plain = product("plain", "Grilled octopus with smoked paprika");
      const painted = product("blue", "Mediterranean vegetables", {
        image: null,
        color: "blue",
      });
      const neighbour = product("water", "Water");
      for (const dish of [plain, painted]) {
        const { el } = await mount({
          menu: lunch({
            structure: { members: [member(dish.id.slice(2)), member("water")] },
            ...withShortcuts([]),
          }),
          products: [dish, neighbour],
          inOrder: new Map(),
        });
        const tile = entry(el, "structure", dish.name);
        const grid = tile.closest(".grid")!;
        const heights = () => [
          tile.getBoundingClientRect().height,
          grid.getBoundingClientRect().height,
        ];
        const before = heights();
        el.inOrder = new Map([[dish.id, 1]]);
        await el.updateComplete;
        expect(badge(tile), dish.name).not.toBeNull();
        expect(heights(), dish.name).toEqual(before);
        cleanupWidgets();
      }
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });
  it("a colour tile's name keeps clear of its number: its first line narrowed only while counted and centred in what is left, later lines centred, at most two lines, its tile no taller", async () => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(390, 844);
    try {
      const painted = [
        product("croq", "Croquettes", { image: null, color: "blue" }),
        product("garlic", "Garlic toast", { image: null, color: "blue" }),
        product("toast", "Tomato toast", { image: null, color: "blue" }),
        product("chips", "Chips", { image: null, color: "blue" }),
        // Two full lines, so the words reach the corner the number sits in.
        product("octopus", "Grilled octopus with smoked paprika", {
          image: null,
          color: "blue",
        }),
      ];
      const layout = async (inOrder?: Map<string, number>) => {
        const { el, host } = await mount({
          menu: lunch({
            structure: { members: painted.map((dish) => member(dish.id.slice(2))) },
            ...withShortcuts([]),
          }),
          products: painted,
          inOrder,
        });
        host.style.setProperty("--wt-font-family", PHONE_FONT);
        await nextPaint();
        expect(getComputedStyle(el).fontFamily).toBe(PHONE_FONT);
        const read = () =>
          painted.map((dish) => {
            const tile = entry(el, "structure", dish.name);
            const name = tile.querySelector<HTMLElement>(".name")!;
            const own = name.getBoundingClientRect();
            // The words' own box, not the name's, which carries any room kept beside them.
            const words = document.createRange();
            words.selectNodeContents(name);
            const box = words.getBoundingClientRect();
            const outer = tile.getBoundingClientRect();
            // Lines past the second are laid out but hidden; the cut line has a second box.
            const shown = [...words.getClientRects()].filter(
              (line) => line.width > 0 && line.top < own.bottom,
            );
            const top = Math.min(...shown.map((line) => line.top));
            const first = shown.filter((line) => Math.abs(line.top - top) < 1);
            const later = shown.filter((line) => Math.abs(line.top - top) >= 1);
            const look = getComputedStyle(name);
            // The room the first line is centred in: the name's, less the count's room beside it.
            const firstRoomCentre =
              (own.left +
                parseFloat(look.paddingLeft) +
                own.right -
                parseFloat(look.paddingRight) -
                (parseFloat(getComputedStyle(name, "::before").width) || 0)) /
              2;
            return {
              name: dish.name,
              width: Math.round(box.width),
              lines: new Set(shown.map((line) => Math.round(line.top))).size,
              fromCentre: Math.round((box.left + box.right - outer.left - outer.right) / 2) + 0,
              height: outer.height,
              // How far the words keep from the tile's two sides.
              clearStart: box.left - outer.left,
              clearEnd: outer.right - box.right,
              inside: box.left >= own.left && box.right <= own.right,
              firstClearEnd: outer.right - Math.max(...first.map((line) => line.right)),
              firstOffCentre:
                (Math.min(...first.map((line) => line.left)) +
                  Math.max(...first.map((line) => line.right))) /
                  2 -
                firstRoomCentre,
              laterFromCentre: later.map(
                (line) => (line.left + line.right - outer.left - outer.right) / 2,
              ),
              cut: name.scrollHeight > name.clientHeight,
              clearOfNumber: badge(tile)
                ? shownLines(name).every((line) =>
                    clearOf(
                      line,
                      badge(tile)!.getBoundingClientRect(),
                      parseFloat(look.getPropertyValue("--count-ring")),
                    ),
                  )
                : null,
            };
          });
        return { el, read };
      };
      const uncounted = (await layout()).read();
      cleanupWidgets();
      for (const dish of uncounted) {
        expect(dish.inside, `${dish.name} inside its tile`).toBe(true);
        expect(Math.abs(dish.clearStart - dish.clearEnd), dish.name).toBeLessThan(1);
        expect(dish.lines, dish.name).toBe(
          dish.name.startsWith("Grilled") || dish.name === "Tomato toast" ? 2 : 1,
        );
        expect(dish.clearOfNumber, dish.name).toBeNull();
      }

      const { el, read } = await layout(new Map());
      expect(read()).toEqual(uncounted);
      el.inOrder = new Map(painted.map((dish) => [dish.id, 1]));
      await el.updateComplete;
      await nextPaint();
      const counted = read();
      const shownTile = entry(el, "structure", painted[0]!.name).getBoundingClientRect();
      const reach =
        shownTile.right -
        badge(entry(el, "structure", painted[0]!.name))!.getBoundingClientRect().left;
      expect(reach).toBeGreaterThan(0);
      for (const [index, dish] of counted.entries()) {
        const before = uncounted[index]!;
        if (dish.name === "Croquettes" || dish.name === "Chips") {
          expect(dish.lines, dish.name).toBe(1);
          expect(dish.fromCentre, dish.name).toBe(0);
        } else
          expect(
            dish.firstClearEnd,
            `${dish.name}'s first line clear of the number's reach`,
          ).toBeGreaterThanOrEqual(reach);
        // Off the tile's centre by half the count's room: centred in the room the count leaves.
        expect(Math.abs(dish.firstOffCentre), dish.name).toBeLessThan(1);
        if (!dish.cut)
          for (const offset of dish.laterFromCentre)
            expect(Math.abs(offset), dish.name).toBeLessThan(1);
        expect(dish.inside, `${dish.name} inside its tile`).toBe(true);
        expect(dish.width, dish.name).toBeLessThanOrEqual(before.width);
        expect(dish.lines, dish.name).toBeLessThanOrEqual(2);
        expect(dish.height, dish.name).toBe(before.height);
        expect(dish.clearOfNumber, `${dish.name} clear of its number`).toBe(true);
      }
      // Garlic toast fits on one line until the count appears.
      expect(counted.find((dish) => dish.name === "Garlic toast")!.lines).toBe(2);
      expect(counted.find((dish) => dish.name === "Tomato toast")!.lines).toBe(2);

      el.inOrder = new Map();
      await el.updateComplete;
      expect(read()).toEqual(uncounted);
      cleanupWidgets();
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });
});

describe("Spanish pricing-unit labels", () => {
  it.each([
    { unit: { ...EACH, id: "unit-piece" }, suffix: "/pc" },
    {
      unit: { ...EACH, id: "unit-serving", name: { en: "Serving" }, abbreviation: { en: "ea" } },
      suffix: "/ea",
    },
    { unit: undefined, suffix: "" },
  ])("shows a localised price with suffix '$suffix'", async ({ unit, suffix }) => {
    setLocale("es-ES");
    setContentLanguages({ defaultLanguage: "en", languages: ["es", "en"] });
    const dish = product("java", "Java", { unit, pricingUnit: "each" });
    const { el } = await mount({
      menu: lunch({ structure: { members: [member("java")] } }),
      products: [dish],
    });
    const price = entry(el, "structure", "Java").querySelector(".price")!.textContent;
    expect(price).toBe(`1,50\u00a0€${suffix}`);
    expect(price).not.toMatch(/[0-9a-f]{8}-[0-9a-f-]{27}/i);
  });
});

describe("A461 current-menu mixed search", () => {
  const coffee = section("coffee", "internal-coffee", { en: "Coffee", es: "Coffee (es)" }, [
    member("espresso"),
    member("iced"),
    member("ice"),
    member("ginger"),
  ]);
  const offered = [
    product("iced", "Iced coffee"),
    product("cake", "Coffee cake"),
    product("espresso", "Espresso"),
    product("ice", "Add ice"),
    product("ginger", "Ginger tea"),
  ];
  const current = (members: DocumentMember[] = [member("cake"), coffee]) =>
    lunch({ structure: { members }, ...withShortcuts([]) });

  it("A461 till ranks products and sections together without pulling in section contents", async () => {
    const { el } = await mount({ menu: current(), products: offered });
    await search(el, "coffee");
    expect(names(entries(el, "results"))).toEqual(["Coffee", "Coffee cake", "Iced coffee"]);
    expect(entries(el, "results").map((tile) => tile.dataset.kind)).toEqual([
      "section",
      "product",
      "product",
    ]);
    el.menu = current([
      section("iced-section", "internal", { en: "Iced coffee" }, [member("espresso")]),
      member("exact"),
    ]);
    el.products = [...offered, product("exact", "Coffee")];
    await el.updateComplete;
    expect(names(entries(el, "results"))).toEqual(["Coffee", "Iced coffee"]);
    expect(entries(el, "results").map((tile) => tile.dataset.kind)).toEqual(["product", "section"]);
  });

  it.each([true, false])(
    "A461 equal section/product ranks keep document order, section first %s",
    async (sectionFirst) => {
      const same = section("same", "internal", { en: "Coffee" }, [member("espresso")]);
      const members = sectionFirst ? [same, member("exact")] : [member("exact"), same];
      const { el } = await mount({
        menu: current(members),
        products: [...offered, product("exact", "Coffee")],
      });
      await search(el, "coffee");
      expect(entries(el, "results").map((tile) => tile.dataset.kind)).toEqual(
        sectionFirst ? ["section", "product"] : ["product", "section"],
      );
    },
  );

  it("A461 till section matching follows the displayed label and content-language changes", async () => {
    setContentLanguages({ defaultLanguage: "en", languages: ["en", "es", "fr"] });
    try {
      const translated = section(
        "translated",
        "Private coffee",
        { en: "Coffee", es: "Café crème", fr: "Café crème (fr)" },
        [member("espresso")],
      );
      const { el } = await mount({ menu: current([translated]), products: offered });
      await search(el, "creme");
      expect(entries(el, "results")).toEqual([]);
      setLocale("es-ES");
      await el.updateComplete;
      expect(names(entries(el, "results"))).toEqual(["Café crème"]);
      setContentLanguages({ defaultLanguage: "fr", languages: ["fr"] });
      await el.updateComplete;
      expect(names(entries(el, "results"))).toEqual(["Café crème (fr)"]);
      await search(el, "private");
      expect(entries(el, "results")).toEqual([]);
      // Spanish is not a content language now, so the espresso's Spanish-only customer name is not searched.
      await search(el, "espresso card");
      expect(entries(el, "results")).toEqual([]);
      await search(el, "espresso KDS");
      expect(entries(el, "results")).toEqual([]);
    } finally {
      setContentLanguages({ defaultLanguage: "en", languages: ["es", "en"] });
    }
  });

  it("A461 till preserves whole-word, punctuation and blank query behavior", async () => {
    const { el } = await mount({
      menu: current([section("ginger", "internal", { en: "Ginger" }, [member("ginger")])]),
      products: offered,
    });
    const before = names(entries(el, "structure"));
    await search(el, "gin");
    expect(names(entries(el, "results"))).toEqual(["Ginger", "Ginger tea"]);
    await search(el, "gin ");
    expect(entries(el, "results")).toEqual([]);
    await search(el, "&");
    expect(entries(el, "results")).toEqual([]);
    await search(el, "   ");
    expect(names(entries(el, "structure"))).toEqual(before);
  });

  it("A461 till search keeps diet-empty sections disabled and omits unoffered sections", async () => {
    const extraOnly = section("extras", "internal", { en: "Coffee extras" }, [member("extra")]);
    const absent = section("absent", "internal", { en: "Coffee absent" }, [member("missing")]);
    const soldOut = section("sold", "internal", { en: "Coffee sold" }, [member("sold")]);
    const all = [
      ...offered,
      product("extra", "Coffee extra", { ordering: "not_sold_separately" }),
      product("sold", "Coffee sold out", { available: false }),
    ];
    const { el, store } = await mount({
      menu: current([coffee, extraOnly, absent, soldOut]),
      products: all.filter((p) => !offered.includes(p)),
      unfilteredProducts: all,
    });
    const selected = vi.fn();
    el.addEventListener("menu-selected", selected);
    await search(el, "coffee");
    expect(names(entries(el, "results"))).toEqual(["Coffee", "Coffee sold", "Coffee sold out"]);
    const tile = entry(el, "results", "Coffee");
    expect(tile.disabled).toBe(true);
    const native = tile.shadowRoot!.querySelector("button")!;
    expect(native.disabled).toBe(true);
    native.click();
    await el.updateComplete;
    expect(root(el).querySelector("wt-input")!.shadowRoot!.querySelector("input")!.value).toBe(
      "coffee",
    );
    expect(selected).not.toHaveBeenCalled();
    expect(store.lines).toEqual([]);
    expect(entry(el, "results", "Coffee sold").disabled).toBe(false);
    expect(entry(el, "results", "Coffee sold out").hasAttribute("data-sold-out")).toBe(true);
  });

  it("A461 section taps open nested and repeated visible copies without changing the basket", async () => {
    const first = section("copy", "internal", { en: "Coffee first" }, [member("espresso")]);
    const second = section("copy", "internal", { en: "Coffee second" }, [member("cake")]);
    const direct = {
      ...section("hidden", "internal", { en: "Coffee invisible" }, [first, second]),
      direct: true,
    } as DocumentMember;
    const nested = section("parent", "internal", { en: "Drinks" }, [
      section("nested", "internal", { en: "Coffee nested" }, [member("iced")]),
    ]);
    const { el, store } = await mount({
      menu: current([direct, nested, member("cake")]),
      products: offered,
    });
    store.addProduct(offered[0]!, "1");
    const basket = [...store.lines];
    await search(el, "coffee");
    expect(names(entries(el, "results"))).toEqual([
      "Coffee cake",
      "Coffee first",
      "Coffee second",
      "Coffee nested",
      "Iced coffee",
    ]);
    await tap(el, entry(el, "results", "Coffee second"));
    expect(root(el).querySelector("wt-input")!.shadowRoot!.querySelector("input")!.value).toBe("");
    expect(breadcrumb(el)).toBe("Home › Coffee second");
    expect(names(entries(el, "section"))).toEqual(["Coffee cake"]);
    expect(store.lines).toEqual(basket);
    await search(el, "coffee");
    await tap(el, entry(el, "results", "Coffee nested"));
    expect(breadcrumb(el)).toBe("Home › Drinks › Coffee nested");
    expect(names(entries(el, "section"))).toEqual(["Iced coffee"]);
    expect(store.lines).toEqual(basket);
    await search(el, "coffee");
    expect(names(entries(el, "results")).filter((n) => n === "Coffee cake")).toHaveLength(1);
  });
});

describe("A461 served-menu section search", () => {
  const espresso = product("espresso", "Espresso", { menuId: "other", unitPrice: "7.00" });
  const cake = product("cake", "Coffee cake", { menuId: "other" });
  const current = lunch({ structure: { members: [member("java")] }, ...withShortcuts([]) });
  const first = section("copy", "internal", { en: "Coffee first" }, [member("espresso")]);
  const second = section("copy", "internal", { en: "Coffee second" }, [
    { kind: "set_menu", menuId: "daily", name: "Daily menu" },
    member("cake"),
  ]);
  const other = {
    ...current,
    id: "other",
    name: "Other",
    isDefault: false,
    structure: {
      members: [
        {
          ...section("hidden", "internal", { en: "Coffee hidden" }, [first, second]),
          direct: true,
        } as DocumentMember,
        section("parent", "internal", { en: "Drinks" }, [
          section("nested", "internal", { en: "Coffee nested" }, [member("espresso")]),
        ]),
      ],
    },
  };
  const setup = (props: Partial<TillMenuBrowser> = {}) =>
    mount({
      menu: current,
      products: [java],
      menus: [current, other],
      servedProducts: [java, espresso, cake],
      ...props,
    });

  it("A461 other menus show their own mixed ranked results and own offers", async () => {
    const { el, store } = await setup();
    await search(el, "coffee");
    const groups = [...root(el).querySelectorAll<HTMLElement>("section[data-menu]")];
    expect(groups.map((g) => g.dataset.menu)).toEqual([current.id, other.id]);
    expect(names(entries(el, "results"))).toEqual([
      "Coffee cake",
      "Coffee first",
      "Coffee second",
      "Coffee nested",
    ]);
    await search(el, "espresso");
    await tap(el, entry(el, "results", "Espresso"));
    expect(store.lines[0]!.product.menuItemId).toBe(espresso.menuItemId);
    expect(store.lines[0]!.product.unitPrice).toBe("7.00");
    el.menus = [current, { ...other, orderable: false }];
    await el.updateComplete;
    expect(entries(el, "results")).toEqual([]);
  });

  it("A461 another menu with only a diet-disabled section still appears", async () => {
    const { el, store } = await setup({
      servedProducts: [java],
      unfilteredServedProducts: [java, espresso, cake],
    } as Partial<TillMenuBrowser>);
    const selected = vi.fn();
    el.addEventListener("menu-selected", selected);
    await search(el, "coffee");
    expect(names(entries(el, "results"))).toEqual([
      "Coffee first",
      "Coffee second",
      "Coffee nested",
    ]);
    const tile = entry(el, "results", "Coffee second");
    expect(tile.shadowRoot!.querySelector("button")!.disabled).toBe(true);
    tile.shadowRoot!.querySelector("button")!.click();
    await el.updateComplete;
    expect(selected).not.toHaveBeenCalled();
    expect(store.lines).toEqual([]);
    expect(root(el).querySelector("wt-input")!.shadowRoot!.querySelector("input")!.value).toBe(
      "coffee",
    );
  });

  it.each(["Coffee second", "Coffee nested"])(
    "A461 other-menu section tap waits for its owner and opens %s",
    async (label) => {
      const { el, store } = await setup();
      store.addProduct(java, "1");
      const basket = [...store.lines];
      const events: CustomEvent<{ id: string }>[] = [];
      el.addEventListener("menu-selected", (event) =>
        events.push(event as CustomEvent<{ id: string }>),
      );
      await search(el, "coffee");
      await tap(el, entry(el, "results", label));
      expect(events).toHaveLength(1);
      expect(events[0]!.detail).toEqual({ id: "other" });
      expect(events[0]!.bubbles).toBe(true);
      expect(events[0]!.composed).toBe(true);
      expect(el.menu).toBe(current);
      expect(notice(el)).toBeNull();
      expect(root(el).querySelector("wt-input")!.shadowRoot!.querySelector("input")!.value).toBe(
        "",
      );
      el.menu = other;
      el.products = [espresso, cake];
      await el.updateComplete;
      expect(breadcrumb(el)).toBe(
        label === "Coffee second" ? "Home › Coffee second" : "Home › Drinks › Coffee nested",
      );
      expect(names(entries(el, "section"))).toEqual(
        label === "Coffee second" ? ["Coffee cake"] : ["Espresso"],
      );
      expect(store.lines).toEqual(basket);
      el.menu = current;
      el.products = [java];
      await el.updateComplete;
      el.menu = other;
      el.products = [espresso, cake];
      await el.updateComplete;
      expect(root(el).querySelector('[data-region="section"]')).toBeNull();
    },
  );

  it("A461 a pending copy cancels when its own offers disappear while another copy remains", async () => {
    const { el } = await setup();
    await search(el, "coffee");
    await tap(el, entry(el, "results", "Coffee second"));
    el.servedProducts = [java, espresso];
    await el.updateComplete;
    el.servedProducts = [java, espresso, cake];
    el.menu = other;
    el.products = [espresso, cake];
    await el.updateComplete;
    expect(root(el).querySelector('[data-region="section"]')).toBeNull();
  });

  it("A461 a pending section refuses a target that becomes unorderable as its input arrives", async () => {
    const { el } = await setup();
    await search(el, "coffee");
    await tap(el, entry(el, "results", "Coffee second"));
    const ended = { ...other, orderable: false };
    el.menus = [current, ended];
    el.menu = ended;
    el.products = [espresso, cake];
    await el.updateComplete;
    expect(root(el).querySelector('[data-region="section"]')).toBeNull();
  });

  it.each(["removed", "ended", "path-lost", "unrelated"])(
    "A461 a pending section cancels when %s",
    async (change) => {
      const { el, store } = await setup();
      await search(el, "coffee");
      await tap(el, entry(el, "results", "Coffee second"));
      if (change === "removed") el.menus = [current];
      if (change === "ended") el.menus = [current, { ...other, orderable: false }];
      if (change === "path-lost")
        el.menus = [current, { ...other, structure: { members: [member("espresso")] } }];
      if (change === "unrelated") el.menu = { ...current, id: "unrelated" };
      await el.updateComplete;
      el.menus = [current, other];
      el.menu = other;
      el.products = [espresso, cake];
      await el.updateComplete;
      expect(root(el).querySelector('[data-region="section"]')).toBeNull();
      expect(store.lines).toEqual([]);
    },
  );
});

it.each(
  [390, 1280].flatMap((width) =>
    (["en-GB", "es-ES"] as const).flatMap((locale) =>
      (["light", "dark"] as const).map((theme) => ({ width, locale, theme })),
    ),
  ),
)("A461 visual till mixed results $width $locale $theme", async ({ width, locale, theme }) => {
  const before = currentLocale();
  setLocale(locale);
  setContentLanguages({
    defaultLanguage: locale.startsWith("es") ? "es" : "en",
    languages: ["en", "es"],
  });
  await page.viewport(width, 844);
  expect(window.innerWidth).toBe(width);
  try {
    const mixed = section("coffee", "internal", { en: "Coffee", es: "Java (es)" }, [
      member("iced"),
    ]);
    const disabled = section(
      "coffee-disabled",
      "internal disabled",
      {
        en: "Coffee long disabled section " + "Unbroken".repeat(8),
        es: "Java long disabled (es) " + "NoSpacesHere".repeat(8),
      },
      [member("filtered")],
    );
    const icedName = locale.startsWith("es") ? "Iced java (es)" : "Iced coffee";
    const cakeName = locale.startsWith("es") ? "Java cake (es)" : "Coffee cake";
    const offers = [product("iced", icedName), product("filtered", "Filtered dish")];
    const { el, host, store } = await mount({
      menu: lunch({
        structure: { members: [mixed, disabled, member("cake")] },
        ...withShortcuts([]),
      }),
      products: [offers[0]!, product("cake", cakeName)],
      unfilteredProducts: [...offers, product("cake", cakeName)],
    });
    host.setAttribute("data-theme", theme);
    host.style.width = `${width === 1280 ? 780 : width}px`;
    if (width === 1280) host.style.maxWidth = "780px";
    const capture = async (state: string) => {
      await el.updateComplete;
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      await page.screenshot({
        element: el,
        path: `__screenshots__/a461-task9/till-${locale}-${theme}-${width}-${state}.png`,
      });
    };
    await search(el, locale.startsWith("es") ? "java" : "coffee");
    expect(entries(el, "results").filter((tile) => tile.dataset.kind === "section")).toHaveLength(
      2,
    );
    const disabledTile = entries(el, "results").find((tile) => tile.disabled)!;
    expect(disabledTile).toBeDefined();
    await (disabledTile as HTMLElementTagNameMap["wt-button"]).updateComplete;
    expect(disabledTile.shadowRoot!.querySelector<HTMLButtonElement>("button")!.disabled).toBe(
      true,
    );
    await Promise.all(
      entries(el, "results").map(
        (tile) => (tile as HTMLElementTagNameMap["wt-button"]).updateComplete,
      ),
    );
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    if (width === 390)
      for (const tile of entries(el, "results")) {
        const rect = tile.getBoundingClientRect();
        expect(rect.right).toBeLessThanOrEqual(width + 1);
      }
    await capture("mixed-disabled");
    const enabled = entries(el, "results").find(
      (tile) => tile.dataset.kind === "section" && !tile.disabled,
    )!;
    await tap(el, enabled);
    expect(names(entries(el, "section"))).toContain(icedName);
    expect(store.lines).toHaveLength(0);
    await capture("opened");
    await search(el, "zz-no-match");
    expect(entries(el, "results")).toHaveLength(0);
    await capture("no-match");
    await search(el, "");
    await capture("restored");
  } finally {
    setLocale(before);
    await page.viewport(1280, 844);
  }
});

it("uses the filtered offer for information Add and forwards exclusions to new and weighed choices", async () => {
  const filters = { diets: [], exclude: { milk: "all" as const } };
  const original: TillProduct = {
    ...wine,
    allergens: {},
    variants: [
      { ...wine.variants![0]!, id: "milk", allergens: { milk: {} } },
      { ...wine.variants![0]!, id: "clear", allergens: {} },
    ],
  };
  const filtered = { ...original, variants: [original.variants![1]!] };
  const { el } = await mount({
    menu: lunch({ structure: { members: [member("wine")] }, ...withShortcuts([]) }),
    products: [filtered],
    unfilteredProducts: [original],
    filters,
    weighs: true,
  });
  entry(el, "structure", "Wine").dispatchEvent(
    new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true }),
  );
  await el.updateComplete;
  const info = root(el).querySelector("till-product-info")!;
  info.dispatchEvent(new CustomEvent("add-product", { detail: original, bubbles: true }));
  await el.updateComplete;
  const picker = root(el).querySelector(
    "till-modifier-picker",
  )! as import("./modifier-picker.js").TillModifierPicker;
  await picker.updateComplete;
  expect(picker.product.variants!.map((variant) => variant.id)).toEqual(["clear"]);
  expect(picker.filters).toBe(filters);
  expect(
    (root(el).querySelector("till-tender-pay.weigh")! as import("./tender-pay.js").TillTenderPay)
      .filters,
  ).toBe(filters);
});

it("closes dish information when the filtered offer disappears", async () => {
  const { el } = await mount({
    menu: lunch({ structure: { members: [member("wine")] }, ...withShortcuts([]) }),
    products: [wine],
    unfilteredProducts: [wine],
  });
  entry(el, "structure", "Wine").dispatchEvent(
    new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true }),
  );
  await el.updateComplete;
  expect(root(el).querySelector("till-product-info")).not.toBeNull();
  el.products = [];
  await el.updateComplete;
  expect(root(el).querySelector("till-product-info")).toBeNull();
});

describe("typing a weighed dish's weight with a keyboard", () => {
  async function weighHam() {
    const mounted = await mount({ menu: lunch(withShortcuts(COUNTER_TILES)), weighs: true });
    const selected: unknown[] = [];
    mounted.store.on("product-selected", (picked) => selected.push(picked));
    await userEvent.click(entry(mounted.el, "shortcuts", "Almonds"));
    await mounted.el.updateComplete;
    const weigh = root(mounted.el).querySelector<
      HTMLElement & { updateComplete: Promise<unknown> }
    >("till-tender-pay")!;
    await weigh.updateComplete;
    const pad = () =>
      weigh.shadowRoot!.querySelector<HTMLElement & { value: string }>("till-numeric-pad")!;
    return { ...mounted, selected, weigh, pad };
  }

  it("after tapping the tile, Enter adds the typed weight and does not pick the dish again", async () => {
    const { store, selected, weigh } = await weighHam();
    await userEvent.keyboard("0.25");
    await weigh.updateComplete;
    await userEvent.keyboard("{Enter}");
    await weigh.updateComplete;
    expect(store.lines).toEqual([{ product: almonds, quantity: "0.25" }]);
    expect(selected).toEqual([almonds]);
  });

  it("removes an old weight pad when an unrecorded set menu is still on sale", async () => {
    const { el, store } = await weighHam();
    el.setMenuCopies = [{ copy: daily, versionId: "lunch" }];
    el.hasMenuBox = true;
    el.menu = undefined;
    await el.updateComplete;
    await blurAll();
    await userEvent.keyboard("0.25{Enter}");
    expect(store.lines).toEqual([]);
    expect(root(el).querySelector("till-tender-pay")).toBeNull();
  });

  it("clears an old search when the browser waits for a new menu choice", async () => {
    const menu = lunch();
    const { el } = await mount({
      menu,
      hasMenuBox: true,
      setMenuCopies: [{ copy: daily, versionId: "lunch" }],
    });
    await search(el, "zzz");
    expect(root(el).querySelector("[data-region=results]")).not.toBeNull();
    el.menu = undefined;
    await el.updateComplete;
    el.menu = menu;
    await el.updateComplete;
    expect(root(el).querySelector("[data-region=results]")).toBeNull();
    expect(root(el).querySelector("[data-region=structure] .tile")).not.toBeNull();
  });

  it("removes the weight pad when only the menu picker remains", async () => {
    const { el, store } = await weighHam();
    el.hasMenuBox = true;
    el.menu = undefined;
    await el.updateComplete;
    await blurAll();
    await userEvent.keyboard("0.25{Enter}");
    expect(store.lines).toEqual([]);
    expect(root(el).querySelector("till-tender-pay")).toBeNull();
  });

  it("while the order is sending and the menu is inert, typing does not change the weight", async () => {
    const { el, weigh, pad } = await weighHam();
    el.locked = true;
    await el.updateComplete;
    await blurAll();
    await userEvent.keyboard("0.25");
    await weigh.updateComplete;
    expect(pad().value).toBe("");
  });
});

describe("the custom item tile", () => {
  it("is not drawn unless asked for", async () => {
    const { el } = await mount();
    expect(root(el).querySelector('[data-kind="custom_item"]')).toBeNull();
  });

  it("is drawn last on Home, dashed, and a tap asks for the window", async () => {
    const { el, store } = await mount({ customItem: true });
    const tiles = entries(el, "structure");
    const tile = tiles.at(-1)!;
    expect(tile.dataset.kind).toBe("custom_item");
    expect(tile.querySelector(".name")!.textContent!.trim()).toBe("Custom item");
    expect(tile.querySelector('wt-icon[name="plus"]')).not.toBeNull();
    expect(getComputedStyle(tile.shadowRoot!.querySelector("button")!).borderStyle).toBe("dashed");
    const asked: Event[] = [];
    el.parentElement!.addEventListener("custom-item-open", (event) => asked.push(event));
    await tap(el, tile);
    expect(asked).toHaveLength(1);
    expect([asked[0]!.bubbles, asked[0]!.composed]).toEqual([true, true]);
    expect(store.lines).toEqual([]);
  });
});
