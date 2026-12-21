import { mediaTestReference } from "@waitron/ui/src/test-helpers.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { formatMoney } from "@waitron/shared";
import { registerIcons, type WtIcon } from "@waitron/ui";
import { DASHBOARD_ICONS } from "../icons.js";
import type { DocumentMember, HomeTile, MenuDocument } from "../api/client.js";
import type { DocumentTile } from "@waitron/shared";
import { currentLocale, setLocale } from "../i18n/t.js";
import {
  cleanupWidgets,
  paletteFill,
  documentProduct,
  documentSection,
  menuDocument,
  mountWidget,
} from "./test-helpers.js";
import { DeviceHomePreview } from "./device-home-preview.js";

registerIcons(DASHBOARD_ICONS);

const KILO = {
  id: "unit-kg",
  staffName: "Staff unit",
  staffAbbreviation: "su",
  name: { en: "kilogram" },
  precision: 3,
  abbreviation: { en: "kg" },
  hardwareUnit: "kg" as const,
};

it.each(
  [
    { width: 360, columns: 3 },
    { width: 390, columns: 3 },
    { width: 792, columns: 6 },
  ].flatMap((size) => [100, 130].map((scale) => ({ ...size, scale }))),
)(
  "fits $columns automatic preview columns at $width px and $scale% text",
  async ({ width, columns, scale }) => {
    const document = lunch(
      [],
      [
        drinks({ names: { es: "Beer on tap and wine" } }),
        documentProduct("mi-lemonade", "p-lemonade"),
        documentProduct("mi-ham", "p-ham"),
      ],
    );
    document.offers["mi-lemonade"]!.name = "Extraordinarilyextralongsinglewordlemonade";
    document.offers["mi-ham"]!.name = "Roast chicken with potatoes and greens";
    const { el, host } = await mount({ document });
    const styles = getComputedStyle(host);
    for (const size of ["sm", "md"]) {
      const token = `--wt-font-size-${size}`;
      host.style.setProperty(token, `calc(${styles.getPropertyValue(token)} * ${scale / 100})`);
    }
    await widen(host, width === 792 ? width : width - 24);
    const grid = root(el).querySelector<HTMLElement>('[data-region="structure"] .grid')!;
    if (width <= 390) {
      const frame = root(el).querySelector(".frame")!.getBoundingClientRect();
      expect(grid.getBoundingClientRect().left - frame.left).toBeCloseTo(5);
    }
    // A word too wide for its tile ends in "…" and never widens the grid past its region.
    expect(grid.getBoundingClientRect().width).toBeLessThanOrEqual(
      grid.parentElement!.getBoundingClientRect().width,
    );
    expect(tracks(grid)).toBe(columns);
    expect(tiles(el, "structure")).toHaveLength(3);
    // The section's short words run past its two lines here, so a clamped name is checked too.
    const label = root(el).querySelector<HTMLElement>(
      '[data-region="structure"] [data-kind="section"] .name',
    )!;
    if (width === 360 || scale === 130)
      expect(label.scrollHeight).toBeGreaterThan(label.clientHeight);
    for (const cell of tiles(el, "structure")) {
      const box = cell.getBoundingClientRect();
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      for (const content of cell.querySelectorAll<HTMLElement>(".name, .price, .kind, wt-icon")) {
        const bounds = content.getBoundingClientRect();
        expect(bounds.left).toBeGreaterThanOrEqual(box.left);
        expect(bounds.right).toBeLessThanOrEqual(box.right);
        if (content.classList.contains("name")) expectNameDrawnInside(content);
        else expect(content.scrollWidth).toBeLessThanOrEqual(content.clientWidth + 1);
      }
    }
  },
);

it("keeps the frame's 8px inline padding in a window wider than 48rem", async () => {
  const { el, host } = await mount();
  const width = window.innerWidth,
    height = window.innerHeight;
  try {
    await page.viewport(1024, 800);
    expect(window.innerWidth).toBe(1024);
    await widen(host, 700);
    const frame = root(el).querySelector(".frame")!.getBoundingClientRect();
    const grid = root(el).querySelector('[data-region="structure"] .grid')!;
    expect(grid.getBoundingClientRect().left - frame.left).toBeCloseTo(9);
  } finally {
    await page.viewport(width, height);
  }
});

function drinks(extra: Partial<Extract<DocumentMember, { kind: "section" }>> = {}): DocumentMember {
  return {
    ...(documentSection("s-drinks", "Drinks", [documentProduct("mi-beer", "p-beer")]) as Extract<
      DocumentMember,
      { kind: "section" }
    >),
    color: "red",
    image: mediaTestReference("drinks.webp"),
    ...extra,
  };
}

const productTile = (productId: string): DocumentTile => ({ kind: "product", productId });
const sectionTile = (sectionId: string): DocumentTile => ({ kind: "section", sectionId });

const SHORTCUTS: DocumentTile[] = [
  productTile("p-lemonade"),
  { kind: "empty" },
  sectionTile("s-drinks"),
];

/**
 * Drinks › Beer, then Lemonade, Ham (by weight), Water and Chips at the top level. Chips is not
 * sold separately. Lemonade has a photo and a colour, Ham a colour alone, Beer and Water neither.
 */
function lunch(
  shortcuts: DocumentTile[] = SHORTCUTS,
  members: DocumentMember[] = [
    drinks(),
    documentProduct("mi-lemonade", "p-lemonade"),
    documentProduct("mi-ham", "p-ham"),
    documentProduct("mi-water", "p-water"),
    documentProduct("mi-chips", "p-chips"),
  ],
): MenuDocument {
  const document = menuDocument(members, {
    "p-beer": "Beer",
    "p-lemonade": "Lemonade",
    "p-ham": "Ham",
    "p-water": "Water",
    "p-chips": "Chips",
  });
  const offer = (id: string) => document.offers[id];
  if (offer("mi-lemonade"))
    Object.assign(offer("mi-lemonade")!, {
      unitPrice: "2.50",
      image: mediaTestReference("lemonade.webp"),
      color: "blue",
    });
  if (offer("mi-ham")) Object.assign(offer("mi-ham")!, { unit: KILO, color: "red" });
  if (offer("mi-chips")) offer("mi-chips")!.ordering = "not_sold_separately";
  return { ...document, home: { ...document.home, shortcuts } };
}

async function mount(
  props: Partial<DeviceHomePreview> = {},
): Promise<{ el: DeviceHomePreview; host: HTMLElement }> {
  return mountWidget<DeviceHomePreview>("dashboard-device-home-preview", {
    document: lunch(),
    ...props,
  });
}

const root = (el: DeviceHomePreview) => el.shadowRoot!;

function regions(el: DeviceHomePreview): string[] {
  return [...root(el).querySelectorAll<HTMLElement>("[data-region]")].map(
    (region) => region.dataset.region!,
  );
}

function tiles(el: DeviceHomePreview, region: string): HTMLElement[] {
  return [
    ...root(el).querySelectorAll<HTMLElement>(`[data-region="${region}"] .tile:not([inert] *)`),
  ];
}

function names(cells: HTMLElement[]): string[] {
  return cells.map((cell) => cell.querySelector(".name")!.textContent!.trim());
}

function tile(el: DeviceHomePreview, region: string, name: string): HTMLElement {
  const found = tiles(el, region).find(
    (cell) => cell.querySelector(".name")!.textContent!.trim() === name,
  );
  if (!found) throw new Error(`no ${region} tile named ${name}`);
  return found;
}

/** The region's accessible name: its own label, or the text of the element labelling it. */
function regionName(el: DeviceHomePreview, region: string): string | null {
  const node = root(el).querySelector<HTMLElement>(`[data-region="${region}"]`)!;
  const labelledBy = node.getAttribute("aria-labelledby");
  if (labelledBy === null) return node.getAttribute("aria-label");
  return root(el).getElementById(labelledBy)?.textContent?.trim() ?? null;
}

const divider = (el: DeviceHomePreview) =>
  root(el).querySelector<HTMLElement>(".divider")?.textContent?.trim() ?? null;

function grids(el: DeviceHomePreview): HTMLElement[] {
  return [...root(el).querySelectorAll<HTMLElement>(".grid")];
}

const frame = (el: DeviceHomePreview) => root(el).querySelector<HTMLElement>(".frame")!;

/** Sets the host's width and waits for the layout to follow. */
async function widen(host: HTMLElement, width: number): Promise<void> {
  host.style.width = `${width}px`;
  await new Promise((resolve) => requestAnimationFrame(resolve));
}

/** How many column tracks a grid lays out. */
function tracks(grid: HTMLElement): number {
  return getComputedStyle(grid).gridTemplateColumns.split(" ").length;
}

/** A region's tiles in the order a person reads them: row by row, left to right. */
function readingOrder(el: DeviceHomePreview, region: string): string[] {
  const placed = tiles(el, region).map((cell) => ({
    name: cell.querySelector(".name")!.textContent!.trim(),
    box: cell.getBoundingClientRect(),
  }));
  placed.sort((a, b) => Math.round(a.box.top - b.box.top) || a.box.left - b.box.left);
  return placed.map(({ name }) => name);
}

async function click(el: DeviceHomePreview, target: HTMLElement): Promise<void> {
  target.click();
  await el.updateComplete;
}

function crumbName(crumb: Element): string {
  return crumb.getAttribute("aria-label") ?? crumb.textContent!.trim();
}

function breadcrumb(el: DeviceHomePreview): string {
  return [...root(el).querySelectorAll("nav.breadcrumb li")]
    .map((item) => crumbName(item.querySelector("wt-button, [aria-current]")!))
    .join(" › ");
}

const home = (el: DeviceHomePreview) =>
  root(el).querySelector<HTMLElement>("nav.breadcrumb wt-button")!;

async function search(el: DeviceHomePreview, text: string): Promise<void> {
  const field = root(el).querySelector('[data-region="search"] wt-input')!;
  const input = field.shadowRoot!.querySelector("input")!;
  input.value = text;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
}

const image = (cell: HTMLElement) => cell.querySelector<HTMLImageElement>("img");

/** The colour a tile paints: a product tile's own background, a section button's inner button's. */
function fillOf(cell: HTMLElement): string {
  const painted = cell.localName === "wt-button" ? cell.shadowRoot!.querySelector("button")! : cell;
  return getComputedStyle(painted).backgroundColor;
}

beforeEach(() => setLocale("en"));

afterEach(() => {
  setLocale("es-ES");
  cleanupWidgets();
});

describe("dashboard-device-home-preview", () => {
  it("registers as a custom element", () => {
    expect(customElements.get("dashboard-device-home-preview")).toBe(DeviceHomePreview);
  });

  it("draws nothing without a document", async () => {
    const { el } = await mount({ document: null });
    expect(regions(el)).toEqual([]);
  });

  it("draws search, then shortcuts and the full menu, divided", async () => {
    const { el } = await mount();
    expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
    expect(root(el).querySelector('[data-region="shortcuts"] h2')).toBeNull();
    expect(regionName(el, "shortcuts")).toBe("Shortcuts");
    expect(divider(el)).toBe("Full menu");
    expect(regionName(el, "structure")).toBe("Full menu");
  });

  it("swaps the whole blocks for Menu first, keeping each block's own order", async () => {
    const homeFirst = await mount();
    const shortcutNames = names(tiles(homeFirst.el, "shortcuts"));
    const structureNames = names(tiles(homeFirst.el, "structure"));
    expect(shortcutNames).toEqual(["Lemonade", "Drinks for diners"]);
    expect(structureNames).toEqual(["Drinks for diners", "Lemonade", "Ham", "Water"]);
    const { el } = await mount({
      document: { ...lunch(), home: { ...lunch().home, order: "menu_first" } },
    });
    expect(regions(el)).toEqual(["search", "structure", "shortcuts"]);
    expect(divider(el)).toBe("Shortcuts");
    expect(regionName(el, "shortcuts")).toBe("Shortcuts");
    expect(regionName(el, "structure")).toBe("Full menu");
    expect(root(el).querySelector('[data-region="structure"] h2')).toBeNull();
    expect(names(tiles(el, "shortcuts"))).toEqual(shortcutNames);
    expect(names(tiles(el, "structure"))).toEqual(structureNames);
  });

  describe("draws no divider when either block is empty", () => {
    it("draws no shortcut block and no divider when every shortcut is missing", async () => {
      const { el } = await mount({
        document: lunch([{ kind: "empty" }, productTile("p-ghost"), sectionTile("s-gone")]),
      });
      expect(regions(el)).toEqual(["search", "structure"]);
      expect(root(el).querySelector(".divider")).toBeNull();
      expect(root(el).querySelector(".slot")).toBeNull();
      expect(regionName(el, "structure")).toBe("Full menu");
      expect(names(tiles(el, "structure"))).toContain("Water");
    });

    it("draws neither block nor a divider for a menu with nothing to show", async () => {
      const { el } = await mount({ document: lunch([], []) });
      expect(regions(el)).toEqual(["search"]);
      expect(root(el).querySelector(".divider")).toBeNull();
    });
  });

  it("caps the preview at the counter menu width and keeps the tile order as it shrinks", async () => {
    const { el, host } = await mount();
    await widen(host, 1600);
    const frameBox = frame(el).getBoundingClientRect();
    const gridBox = grids(el)[0]!.getBoundingClientRect();
    const inset = parseFloat(getComputedStyle(frame(el)).getPropertyValue("--wt-space-4"));
    expect(frameBox.width).toBe(792);
    expect(gridBox.left - frameBox.left).toBe(1 + inset);
    expect(frameBox.right - gridBox.right).toBe(1 + inset);
    expect(tracks(grids(el)[0]!)).toBe(6);
    const order = readingOrder(el, "structure");
    await widen(host, 150);
    expect(tracks(grids(el)[0]!)).toBe(1);
    expect(readingOrder(el, "structure")).toEqual(order);
    expect(order).toEqual(names(tiles(el, "structure")));
  });

  it("shows a product's staff name and a unit only when the price needs one", async () => {
    const { el } = await mount();
    const lemonade = tile(el, "structure", "Lemonade");
    expect(lemonade.querySelector(".price")!.textContent!.trim()).toBe(
      formatMoney("2.50", currentLocale()),
    );
    expect(tile(el, "structure", "Ham").querySelector(".price")!.textContent!.trim()).toBe(
      `${formatMoney("3.00", currentLocale())}/kg`,
    );
  });

  it("shows the range of the variants' menu prices", async () => {
    const document = lunch();
    const offer = document.offers["mi-lemonade"]!;
    offer.variants = ["3.00", "5.00"].map((unitPrice, index) => ({
      ...offer,
      id: `size-${index}`,
      name: `Size ${index}`,
      unitPrice,
      menuPrice: unitPrice,
      pricingUnit: "each",
    }));
    const { el } = await mount({ document });
    expect(tile(el, "structure", "Lemonade").querySelector(".price")!.textContent).toBe(
      `${formatMoney("3.00", currentLocale())}–${formatMoney("5.00", currentLocale())}`,
    );
  });

  it("names the unit by its staff abbreviation when translated abbreviations are empty", async () => {
    const document = lunch();
    document.offers["mi-water"]!.unit = {
      ...document.offers["mi-water"]!.unit,
      id: "unit-serving",
      abbreviation: {},
    };
    const { el } = await mount({ document });
    expect(tile(el, "structure", "Water").querySelector(".price")!.textContent!.trim()).toBe(
      `${formatMoney("3.00", currentLocale())}/su`,
    );
  });

  describe("fills tiles as the device does", () => {
    it("paints the product's frozen colour and never a coloured section's tile, as the till draws it", async () => {
      const { el } = await mount();
      const lemonade = tile(el, "structure", "Lemonade");
      expect(image(lemonade)).toBeNull();
      expect(lemonade.hasAttribute("data-painted")).toBe(true);
      expect(fillOf(lemonade)).toBe(paletteFill(el.shadowRoot!, "blue"));
      for (const region of ["shortcuts", "structure"]) {
        const section = tile(el, region, "Drinks for diners");
        expect(section.hasAttribute("data-painted"), region).toBe(false);
        expect(section.hasAttribute("style"), region).toBe(false);
        const probe = document.createElement("span");
        probe.style.backgroundColor = "var(--wt-color-surface)";
        probe.style.color = "var(--wt-color-border)";
        section.parentElement!.appendChild(probe);
        const look = getComputedStyle(section.shadowRoot!.querySelector("button")!);
        expect(look.backgroundColor, region).toBe(getComputedStyle(probe).backgroundColor);
        expect(look.borderTopColor, region).toBe(getComputedStyle(probe).color);
        probe.remove();
      }
      const section = tile(el, "structure", "Drinks for diners");
      expect(image(section)).toBeNull();
      expect(section.querySelector('wt-icon[name="menu-section"]')).not.toBeNull();
      expect(
        section.querySelector(".section-kind")!.getBoundingClientRect().width,
      ).toBeLessThanOrEqual(1);
      await expect
        .element(page.elementLocator(section.shadowRoot!.querySelector("button")!))
        .toHaveAccessibleName("Drinks for diners Section");
      const water = tile(el, "structure", "Water");
      expect(water.hasAttribute("data-painted")).toBe(false);
    });

    it("uses colour and the folder even with photos", async () => {
      const { el } = await mount({ document: lunch() });
      const lemonade = tile(el, "structure", "Lemonade");
      expect(image(lemonade)).toBeNull();
      expect(fillOf(lemonade)).toBe(paletteFill(el.shadowRoot!, "blue"));
      const section = tile(el, "structure", "Drinks for diners");
      expect(image(section)).toBeNull();
      expect(section.querySelector('wt-icon[name="menu-section"]')).not.toBeNull();
    });

    it("draws an uncoloured product with its name and price", async () => {
      const { el } = await mount({ document: lunch() });
      const water = tile(el, "structure", "Water");
      expect(image(water)).toBeNull();
      expect(water.hasAttribute("data-painted")).toBe(false);
      expect(water.hasAttribute("style")).toBe(false);
      expect(water.querySelector(".name")!.textContent!.trim()).toBe("Water");
      expect(water.querySelector(".price")!.textContent!.trim()).toBe(
        formatMoney("3.00", currentLocale()),
      );
    });
  });

  it("opens a section behind a breadcrumb and goes back home; a product does nothing", async () => {
    const { el } = await mount();
    const lemonade = tile(el, "structure", "Lemonade");
    expect(lemonade.localName).not.toBe("wt-button");
    expect(lemonade.querySelector("button, wt-button")).toBeNull();
    await click(el, lemonade);
    expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);

    const section = tile(el, "structure", "Drinks for diners");
    expect(section.localName).toBe("wt-button");
    await click(el, section);
    expect(regions(el)).toEqual(["search", "section"]);
    expect(breadcrumb(el)).toBe("Home › Drinks for diners");
    expect(names(tiles(el, "section"))).toEqual(["Beer"]);
    await click(el, home(el));
    expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
  });

  it("returns from a section opened under Menu first to the arranged home", async () => {
    const { el } = await mount({
      document: { ...lunch(), home: { ...lunch().home, order: "menu_first" } },
    });
    await click(el, tile(el, "structure", "Drinks for diners"));
    await click(el, home(el));
    expect(regions(el)).toEqual(["search", "structure", "shortcuts"]);
    expect(divider(el)).toBe("Shortcuts");
  });

  it("names a section by its internal name when its customer name reads empty", async () => {
    const { el } = await mount({ document: lunch(SHORTCUTS, [drinks({ names: {} })]) });
    expect(names(tiles(el, "structure"))).toEqual(["Drinks"]);
  });

  it.each([
    ["en", "Search results"],
    ["es-ES", "Resultados de la búsqueda"],
  ] as const)(
    "in %s, names the results region for screen readers without drawing its heading, so the results start at the top",
    async (locale, name) => {
      setLocale(locale);
      const { el } = await mount();
      await search(el, "a");
      const results = root(el).querySelector<HTMLElement>('[data-region="results"]')!;
      const heading = root(el).getElementById(results.getAttribute("aria-labelledby")!)!;
      expect(heading.localName).toBe("h2");
      expect(heading.textContent!.trim()).toBe(name);
      expect(await page.getByRole("heading", { name, level: 2, exact: true }).elements()).toEqual([
        heading,
      ]);
      const box = heading.getBoundingClientRect();
      expect(box.width).toBeLessThanOrEqual(1);
      expect(box.height).toBeLessThanOrEqual(1);
      expect(getComputedStyle(heading).overflow).toBe("hidden");
      const grid = results.querySelector<HTMLElement>(".grid")!;
      expect(
        Math.abs(grid.getBoundingClientRect().top - results.getBoundingClientRect().top),
      ).toBeLessThan(1);
    },
  );

  it("centres a no-match sentence below the search field", async () => {
    const { el } = await mount();
    await search(el, "chips");
    const range = document.createRange();
    range.selectNodeContents(root(el).querySelector('[data-region="results"] [role="status"]')!);
    const sentence = range.getBoundingClientRect();
    const field = root(el)
      .querySelector('[data-region="search"] wt-input')!
      .getBoundingClientRect();
    const frame = root(el).querySelector(".frame")!.getBoundingClientRect();
    const above = sentence.top - field.bottom;
    const below = frame.bottom - sentence.bottom;
    expect(Math.abs(above - below)).toBeLessThan(2);
  });

  it("searches this menu's products only", async () => {
    const { el } = await mount();
    await search(el, "LÉMO");
    expect(regions(el)).toEqual(["search", "results"]);
    expect(regionName(el, "results")).toBe("Search results");
    expect(names(tiles(el, "results"))).toEqual(["Lemonade"]);

    await search(el, "chips");
    expect(tiles(el, "results")).toEqual([]);
    expect(
      root(el).querySelector('[data-region="results"] [role="status"]')?.textContent?.trim(),
    ).toBe("No products match");
    await search(el, "");
    expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
    expect(root(el).querySelector('[data-region="search"] wt-input')!.getAttribute("name")).toBe(
      "home-preview-search",
    );
    for (const region of ["shortcuts", "structure"])
      expect(names(tiles(el, region))).not.toContain("Chips");
  });

  it("finds a product whose name holds every word typed", async () => {
    const { el } = await mount();
    await search(el, "lemonade lem");
    expect(names(tiles(el, "results"))).toEqual(["Lemonade"]);
    await search(el, "lemonade ham");
    expect(tiles(el, "results")).toEqual([]);
  });

  it("lists the closest matches first: the earlier match, then the shorter name", async () => {
    const { el } = await mount();
    await search(el, "a");
    expect(names(tiles(el, "results"))).toEqual(["Ham", "Water", "Lemonade"]);
  });

  it("keeps an empty slot's place", async () => {
    const { el } = await mount();
    const cells = [
      ...root(el).querySelector('[data-region="shortcuts"] .grid')!.children,
    ] as HTMLElement[];
    expect(cells).toHaveLength(3);
    expect(cells[1]!.classList.contains("slot")).toBe(true);
    expect(cells[1]!.getAttribute("aria-hidden")).toBe("true");
    expect(cells[1]!.querySelector(".name")).toBeNull();
  });

  it("opens an included menu's section from its shortcut", async () => {
    const { el } = await mount({
      document: lunch(SHORTCUTS, [
        drinks({ includedMenu: { id: "menu-bar", name: "Bar" } }),
        documentProduct("mi-lemonade", "p-lemonade"),
      ]),
    });
    await click(el, tile(el, "shortcuts", "Drinks for diners"));
    expect(breadcrumb(el)).toBe("Home › Drinks for diners");
    expect(names(tiles(el, "section"))).toEqual(["Beer"]);
    await click(el, home(el));
    expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
  });

  it("speaks the dashboard's language, calling the menu a carta in Spanish", async () => {
    setLocale("es-ES");
    const { el } = await mount();
    expect(divider(el)).toBe("Carta completa");
    expect(regionName(el, "shortcuts")).toBe("Accesos directos");
    await click(el, tile(el, "structure", "Drinks for diners"));
    expect(breadcrumb(el)).toBe("Inicio › Drinks for diners");
  });

  it("goes home when a new document no longer holds the open section", async () => {
    const { el } = await mount();
    await click(el, tile(el, "structure", "Drinks for diners"));
    el.document = lunch(SHORTCUTS, [documentProduct("mi-lemonade", "p-lemonade")]);
    await el.updateComplete;
    expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
  });

  it("stays home when the document that dropped the open section is replaced by one holding it again", async () => {
    const original = lunch();
    const { el } = await mount({ document: original });
    await click(el, tile(el, "structure", "Drinks for diners"));
    el.document = lunch(SHORTCUTS, [documentProduct("mi-lemonade", "p-lemonade")]);
    await el.updateComplete;
    el.document = original;
    await el.updateComplete;
    expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
  });

  describe("a section inside a section", () => {
    const beer = () => documentSection("s-beer", "Beer", [documentProduct("mi-beer", "p-beer")]);
    const water = () =>
      documentSection("s-water", "Water", [documentProduct("mi-water", "p-water")]);
    const lemonade = () => documentProduct("mi-lemonade", "p-lemonade");

    /** Drinks holds the Beer and Water sections; Lemonade sits beside it. */
    const nested = () =>
      lunch(SHORTCUTS, [documentSection("s-drinks", "Drinks", [beer(), water()]), lemonade()]);

    /** Opens Drinks, then Beer inside it. */
    async function openBeer(el: DeviceHomePreview): Promise<void> {
      await click(el, tile(el, "structure", "Drinks for diners"));
      await click(el, tile(el, "section", "Beer for diners"));
      expect(breadcrumb(el)).toBe("Home › Drinks for diners › Beer for diners");
      expect(names(tiles(el, "section"))).toEqual(["Beer"]);
    }

    it("opens it behind a breadcrumb naming each level, and goes back to the outer section from it", async () => {
      const { el } = await mount({ document: nested() });
      await openBeer(el);
      const crumbs = [...root(el).querySelectorAll<HTMLElement>("nav.breadcrumb li wt-button")];
      expect(crumbs.map(crumbName)).toEqual(["Home", "Drinks for diners"]);
      await click(el, crumbs[1]!);
      expect(regions(el)).toEqual(["search", "section"]);
      expect(breadcrumb(el)).toBe("Home › Drinks for diners");
      expect(names(tiles(el, "section"))).toEqual(["Beer for diners", "Water for diners"]);
    });

    it("draws the till's Home icon in the nested section trail", async () => {
      const { el } = await mount({ document: nested() });
      await openBeer(el);
      const button = home(el);
      expect(button.getAttribute("icon")).toBe("home");
      expect(button.textContent!.trim()).toBe("");
      const namedHome = page.getByRole("button", { name: "Home", exact: true });
      await namedHome.click();
      expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
    });

    it("keeps the till's 32 px gap from the section name to its first tile", async () => {
      const { el } = await mount({ document: nested() });
      await openBeer(el);
      const current = root(el).querySelector('[aria-current="location"]')!;
      expect(current.textContent!.trim()).toBe("Beer for diners");
      const words = current.getBoundingClientRect();
      const first = tile(el, "section", "Beer").getBoundingClientRect();
      expect(Math.round(first.top - (words.top + words.height / 2))).toBe(32);
    });

    it.each([
      ["en", "Search the menu", "Clear search"],
      ["es-ES", "Buscar en la carta", "Borrar búsqueda"],
    ] as const)(
      "draws outlined menu search in %s and clears back to the folder",
      async (locale, hint, clear) => {
        setLocale(locale);
        const { el } = await mount({ document: nested() });
        await click(el, tile(el, "structure", "Drinks for diners"));
        await click(el, tile(el, "section", "Beer for diners"));
        const field = root(el).querySelector('[data-region="search"] wt-input')!;
        expect(field.getAttribute("variant")).toBe("outlined");
        const icon = field.shadowRoot!.querySelector<WtIcon>('wt-icon[name="menu-search"]')!;
        await icon.updateComplete;
        const path = icon.shadowRoot!.querySelector("path")!.getAttribute("d");
        expect(path).toMatch(/^M/);
        expect(path).not.toBe(DASHBOARD_ICONS.search);
        expect(field.shadowRoot!.querySelector("input")!.placeholder).toBe(hint);
        await search(el, "lemon");
        expect(names(tiles(el, "results"))).toEqual(["Lemonade"]);
        const clearButton = page.getByRole("button", { name: clear });
        const clearRoot = clearButton.element().getRootNode() as ShadowRoot;
        const mark = clearRoot.host.querySelector<WtIcon>("wt-icon")!;
        await mark.updateComplete;
        expect(mark.shadowRoot!.querySelector("path")!.getBoundingClientRect().width).toBeCloseTo(
          14,
          0,
        );
        await clearButton.click();
        expect(root(el).querySelector('[aria-current="location"]')!.textContent!.trim()).toBe(
          "Beer for diners",
        );
        expect(names(tiles(el, "section"))).toEqual(["Beer"]);
      },
    );

    it("goes home when a new document moves the open section out from under the one it was opened in", async () => {
      const { el } = await mount({ document: nested() });
      await openBeer(el);
      el.document = lunch(SHORTCUTS, [
        documentSection("s-drinks", "Drinks", [water()]),
        beer(),
        lemonade(),
      ]);
      await el.updateComplete;
      expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
    });

    it("goes home when a new document leaves the open section with nothing the device shows", async () => {
      const { el } = await mount({ document: nested() });
      await openBeer(el);
      // Chips is not sold separately, so Beer holds nothing a device would show.
      el.document = lunch(SHORTCUTS, [
        documentSection("s-drinks", "Drinks", [
          documentSection("s-beer", "Beer", [documentProduct("mi-chips", "p-chips")]),
          water(),
        ]),
        lemonade(),
      ]);
      await el.updateComplete;
      expect(regions(el)).toEqual(["search", "shortcuts", "structure"]);
    });
  });

  describe("an included menu shown directly", () => {
    type SectionNode = Extract<DocumentMember, { kind: "section" }>;
    const beer = () => documentSection("s-beer", "Beer", [documentProduct("mi-beer", "p-beer")]);
    const lemonade = () => documentProduct("mi-lemonade", "p-lemonade");
    const ham = () => documentProduct("mi-ham", "p-ham");
    /** The included Drinks menu: Beer's section, then Water. */
    const included = (extra: Partial<SectionNode> = {}): DocumentMember => ({
      ...(documentSection("s-drinks", "Drinks", [
        beer(),
        documentProduct("mi-water", "p-water"),
      ]) as SectionNode),
      includedMenu: { id: "menu-drinks", name: "Drinks staff" },
      ...extra,
    });
    const direct = () => included({ direct: true });
    /** Drinks at the top level as a folder named "Bar", and inside Food under its own name. */
    const bar = (extra: Partial<SectionNode> = {}) =>
      included({
        names: { es: "Counter bar for diners" },
        fixed: { names: { es: "Counter bar for diners" } },
        ...extra,
      });
    const twice = (top: DocumentMember, shortcuts: DocumentTile[] = []) =>
      lunch(shortcuts, [top, documentSection("s-food", "Food", [ham(), included()])]);

    it("shows its sections and products on the home page in its place", async () => {
      const { el } = await mount({ document: lunch([], [lemonade(), direct(), ham()]) });
      expect(names(tiles(el, "structure"))).toEqual([
        "Lemonade",
        "Beer for diners",
        "Water",
        "Ham",
      ]);
    });

    it("opens one of its sections with a breadcrumb that skips the included menu", async () => {
      const { el } = await mount({ document: lunch([], [lemonade(), direct()]) });
      await click(el, tile(el, "structure", "Beer for diners"));
      expect(breadcrumb(el)).toBe("Home › Beer for diners");
      expect(names(tiles(el, "section"))).toEqual(["Beer"]);
    });

    it("inside a section, shows its members in its place", async () => {
      const { el } = await mount({
        document: lunch([], [documentSection("s-food", "Food", [ham(), direct()])]),
      });
      await click(el, tile(el, "structure", "Food for diners"));
      expect(names(tiles(el, "section"))).toEqual(["Ham", "Beer for diners", "Water"]);
      await click(el, tile(el, "section", "Beer for diners"));
      expect(breadcrumb(el)).toBe("Home › Food for diners › Beer for diners");
    });

    it("a shortcut to the included menu still opens it as a folder", async () => {
      const { el } = await mount({
        document: lunch([sectionTile("s-drinks")], [lemonade(), direct()]),
      });
      await click(el, tile(el, "shortcuts", "Drinks for diners"));
      expect(breadcrumb(el)).toBe("Home › Drinks for diners");
      expect(names(tiles(el, "section"))).toEqual(["Beer for diners", "Water"]);
    });

    it("draws each copy of a menu included in two lists with its own name", async () => {
      const { el } = await mount({ document: twice(bar()) });
      expect(names(tiles(el, "structure"))).toEqual(["Counter bar for diners", "Food for diners"]);
      await click(el, tile(el, "structure", "Counter bar for diners"));
      expect(breadcrumb(el)).toBe("Home › Counter bar for diners");
      await click(el, home(el));
      await click(el, tile(el, "structure", "Food for diners"));
      expect(names(tiles(el, "section"))).toEqual(["Ham", "Drinks for diners"]);

      const shownDirectly = await mount({ document: twice(bar({ direct: true })) });
      expect(names(tiles(shownDirectly.el, "structure"))).toEqual([
        "Beer for diners",
        "Water",
        "Food for diners",
      ]);
      await click(shownDirectly.el, tile(shownDirectly.el, "structure", "Food for diners"));
      expect(names(tiles(shownDirectly.el, "section"))).toEqual(["Ham", "Drinks for diners"]);
    });

    it("keeps an open folder open when a new document shows it directly", async () => {
      const { el } = await mount({ document: twice(bar()) });
      await click(el, tile(el, "structure", "Food for diners"));
      await click(el, tile(el, "section", "Drinks for diners"));
      el.document = lunch(
        [],
        [bar(), documentSection("s-food", "Food", [ham(), included({ direct: true })])],
      );
      await el.updateComplete;
      expect(breadcrumb(el)).toBe("Home › Food for diners › Drinks for diners");
    });

    describe("two direct includes each holding one menu as a folder of its own name", () => {
      const named = (es: string) => included({ names: { es }, fixed: { names: { es } } });
      const shownDirectly = (id: string, name: string, folder: DocumentMember): DocumentMember => ({
        ...(documentSection(id, name, [folder]) as SectionNode),
        direct: true,
      });
      const sides = (second = "Second bar") =>
        lunch(
          [],
          [
            shownDirectly("s-left", "Left", named("First bar")),
            shownDirectly("s-right", "Right", named(second)),
          ],
        );

      it("opens the folder clicked, not the first copy drawn", async () => {
        const { el } = await mount({ document: sides() });
        expect(names(tiles(el, "structure"))).toEqual(["First bar", "Second bar"]);
        await click(el, tile(el, "structure", "Second bar"));
        expect(breadcrumb(el)).toBe("Home › Second bar");
        await click(el, tile(el, "section", "Beer for diners"));
        expect(breadcrumb(el)).toBe("Home › Second bar › Beer for diners");
        await click(
          el,
          [...root(el).querySelectorAll<HTMLElement>("nav.breadcrumb li wt-button")][1]!,
        );
        expect(breadcrumb(el)).toBe("Home › Second bar");
        await click(el, home(el));
        await click(el, tile(el, "structure", "First bar"));
        expect(breadcrumb(el)).toBe("Home › First bar");
      });

      it("keeps the copy open when a new document still draws it", async () => {
        const { el } = await mount({ document: sides() });
        await click(el, tile(el, "structure", "Second bar"));
        el.document = sides("Second bar, renamed");
        await el.updateComplete;
        expect(breadcrumb(el)).toBe("Home › Second bar, renamed");
      });
    });

    it("opens the top-level copy from a shortcut to a menu included twice, drawn from that copy", async () => {
      // The two copies differ by name: "Counter bar for diners" at the top level, the included
      // menu's own "Drinks for diners" inside Food.
      const shortcut = [sectionTile("s-drinks")];
      const { el } = await mount({ document: twice(bar(), shortcut) });
      await click(el, tile(el, "structure", "Food for diners"));
      expect(names(tiles(el, "section"))).toContain("Drinks for diners");
      expect(names(tiles(el, "section"))).not.toContain("Counter bar for diners");
      await click(el, home(el));
      expect(names(tiles(el, "shortcuts"))).toEqual(["Counter bar for diners"]);
      await click(el, tile(el, "shortcuts", "Counter bar for diners"));
      expect(breadcrumb(el)).toBe("Home › Counter bar for diners");

      // Shown directly, the top level holds no copy: the shortcut opens, and names, Food's.
      const shownDirectly = await mount({
        document: twice(bar({ direct: true }), shortcut),
      });
      expect(names(tiles(shownDirectly.el, "shortcuts"))).toEqual(["Drinks for diners"]);
      await click(shownDirectly.el, tile(shownDirectly.el, "shortcuts", "Drinks for diners"));
      expect(breadcrumb(shownDirectly.el)).toBe("Home › Drinks for diners");
    });
  });

  it("lets no event from its search reach the page around it", async () => {
    const { el, host } = await mount();
    const heard: string[] = [];
    for (const type of ["wt-change", "wt-input", "input", "change"])
      host.addEventListener(type, () => heard.push(type));
    await search(el, "lemo");
    expect(names(tiles(el, "results"))).toEqual(["Lemonade"]);
    expect(heard).toEqual([]);
  });
});

describe("dashboard-device-home-preview editing the shortcuts", () => {
  const shortcut = (
    memberId: string,
    ref: HomeTile["ref"],
    name: string,
    extra: Partial<HomeTile> = {},
  ): HomeTile => ({
    memberId,
    position: 0,
    ref,
    missingName: null,
    name,
    reachable: true,
    ...extra,
  });

  const LEMONADE = shortcut(
    "sc-lemonade",
    { kind: "product", productId: "p-lemonade" },
    "Lemonade",
  );
  const DRINKS = shortcut("sc-drinks", { kind: "section", sectionId: "s-drinks" }, "Drinks");
  /** Not among the published document's shortcuts. */
  const HAM = shortcut("sc-ham", { kind: "product", productId: "p-ham" }, "Ham");
  const LIST = [LEMONADE, DRINKS, HAM];

  const cells = (el: DeviceHomePreview) => [
    ...root(el).querySelectorAll<HTMLElement>('[data-region="shortcuts"] .grid > *'),
  ];
  const grip = (el: DeviceHomePreview, memberId: string) =>
    root(el).querySelector<HTMLButtonElement>(`[data-test="grip-${memberId}"]`)!;
  const remove = (el: DeviceHomePreview, memberId: string) =>
    root(el).querySelector<HTMLElement & { disabled: boolean }>(
      `[data-test="remove-${memberId}"]`,
    )!;
  const add = (el: DeviceHomePreview) =>
    root(el).querySelector<HTMLElement & { disabled: boolean }>('[data-test="add-shortcuts"]')!;
  const status = (el: DeviceHomePreview) =>
    root(el).querySelector('[role="status"]')!.textContent!.trim();

  function heard(host: HTMLElement): { type: string; detail: unknown }[] {
    const events: { type: string; detail: unknown }[] = [];
    for (const type of ["wt-shortcut-move", "wt-shortcut-remove", "wt-shortcut-add"])
      host.addEventListener(type, (event) =>
        events.push({ type, detail: (event as CustomEvent).detail }),
      );
    return events;
  }

  /** Presses `key` on the grip, as a person would with it focused; answers whether the key's
   * default action was prevented. */
  async function press(el: DeviceHomePreview, memberId: string, key: string): Promise<boolean> {
    const target = grip(el, memberId);
    target.focus();
    const event = new KeyboardEvent("keydown", {
      key,
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    target.dispatchEvent(event);
    await el.updateComplete;
    return event.defaultPrevented;
  }

  it("draws no grips, menus or add tiles while it is not given shortcuts", async () => {
    const { el } = await mount();
    expect(el.shortcuts).toBeNull();
    expect(root(el).querySelector('[data-test^="grip-"]')).toBeNull();
    expect(root(el).querySelector("wt-row-actions")).toBeNull();
    expect(root(el).querySelector('[data-test^="add-"]')).toBeNull();
    expect(root(el).querySelector('[role="status"]')).toBeNull();
  });

  it("draws the given shortcuts in the given order, one the published document lacks included", async () => {
    const { el } = await mount({ shortcuts: [HAM, DRINKS, LEMONADE] });
    expect(names(tiles(el, "shortcuts"))).toEqual(["Ham", "Drinks for diners", "Lemonade"]);
    expect(root(el).querySelector('[data-region="shortcuts"] .slot')).toBeNull();
    expect(grip(el, "sc-ham").getAttribute("aria-label")).toBe("Reorder: Ham");
    expect(remove(el, "sc-drinks").getAttribute("aria-label")).toBe(
      "Remove shortcut: Drinks for diners",
    );
    expect(names(tiles(el, "structure"))).toEqual([
      "Drinks for diners",
      "Lemonade",
      "Ham",
      "Water",
    ]);
  });

  it("draws a missing shortcut dashed, by its missing name, else its name, with a grip and Remove", async () => {
    const gone = shortcut("sc-gone", { kind: "missing", name: "Soup" }, "Soup", {
      reachable: false,
      missingName: "Old soup",
    });
    const unnamed = shortcut("sc-unnamed", { kind: "section", sectionId: "s-old" }, "Desserts", {
      reachable: false,
    });
    const { el } = await mount({ shortcuts: [gone, unnamed] });
    const [first, second] = tiles(el, "shortcuts");
    expect(first!.dataset.state).toBe("missing");
    expect(first!.querySelector(".name")!.textContent!.trim()).toBe("Missing: Old soup");
    expect(second!.querySelector(".name")!.textContent!.trim()).toBe("Missing: Desserts");
    expect(getComputedStyle(first!).borderTopStyle).toBe("dashed");
    expect(grip(el, "sc-gone")).not.toBeNull();
    expect(remove(el, "sc-gone").getAttribute("aria-label")).toBe(
      "Remove shortcut: Missing: Old soup",
    );
  });

  it("marks a missing shortcut with a warning icon, and a not-shown one with none", async () => {
    const gone = shortcut("sc-gone", { kind: "missing", name: "Soup" }, "Soup", {
      reachable: false,
    });
    const chips = shortcut("sc-chips", { kind: "product", productId: "p-chips" }, "Chips");
    const { el } = await mount({ shortcuts: [gone, chips] });
    const [missing, hidden] = tiles(el, "shortcuts");
    expect(missing!.dataset.state).toBe("missing");
    const icon = missing!.querySelector<HTMLElement>('wt-icon[name="warning"]');
    expect(icon).not.toBeNull();
    const warning = document.createElement("span");
    warning.style.color = "var(--wt-color-warning)";
    missing!.append(warning);
    expect(getComputedStyle(icon!).color).toBe(getComputedStyle(warning).color);
    warning.remove();
    expect(hidden!.dataset.state).toBe("hidden");
    expect(hidden!.querySelector("wt-icon")).toBeNull();
  });

  it.each([
    {
      cause: "a section with nothing to order beneath it",
      ref: { kind: "section", sectionId: "s-empty" } as const,
      members: [documentSection("s-empty", "Empty", [documentProduct("mi-chips", "p-chips")])],
      en: "Not shown: nothing to order in this section",
      es: "No se muestra: no hay nada que pedir en esta sección",
    },
    {
      cause: "a section the menu reaches only through a disabled included menu",
      ref: { kind: "section", sectionId: "s-off" } as const,
      members: [documentProduct("mi-water", "p-water")],
      en: "Not shown: in a disabled included menu",
      es: "No se muestra: en una carta incluida deshabilitada",
    },
    {
      cause: "a product sold only as an extra",
      ref: { kind: "product", productId: "p-chips" } as const,
      members: [documentProduct("mi-chips", "p-chips")],
      en: "Not shown: only sold as an extra",
      es: "No se muestra: solo se vende como extra",
    },
    {
      cause: "a product the menu does not offer",
      ref: { kind: "product", productId: "p-gone" } as const,
      members: [documentProduct("mi-water", "p-water")],
      en: "Not shown: not on sale on this menu",
      es: "No se muestra: no está a la venta en esta carta",
    },
  ])("says why it does not show $cause", async ({ ref, members, en, es }) => {
    const { el } = await mount({
      document: lunch([], members),
      shortcuts: [shortcut("sc-hidden", ref, "Hidden")],
    });
    const [cell] = tiles(el, "shortcuts");
    expect(cell!.dataset.state).toBe("hidden");
    expect(cell!.querySelector(".name")!.textContent!.trim()).toBe("Hidden");
    const reason = cell!.querySelector<HTMLElement>(".kind")!;
    expect(reason.textContent!.trim()).toBe(en);
    const size = getComputedStyle(reason).fontSize;
    reason.style.fontSize = "var(--wt-font-size-sm)";
    expect(size).toBe(getComputedStyle(reason).fontSize);
    reason.style.removeProperty("font-size");
    setLocale("es-ES");
    await el.updateComplete;
    expect(cell!.querySelector(".kind")!.textContent!.trim()).toBe(es);
  });

  it("shows a shortcut again after its product returns to the published preview", async () => {
    const document = lunch([], [documentProduct("mi-water", "p-water")]);
    const { el } = await mount({ document, shortcuts: [LEMONADE] });
    expect(tiles(el, "shortcuts")[0]!.dataset.state).toBe("hidden");
    el.document = {
      ...document,
      root: { ...document.root, members: [documentProduct("included-lemonade", "p-lemonade")] },
      offers: { ...document.offers, "included-lemonade": lunch().offers["mi-lemonade"]! },
    };
    await el.updateComplete;
    expect(tiles(el, "shortcuts")[0]!.dataset.state).toBeUndefined();
    expect(names(tiles(el, "shortcuts"))).toEqual(["Lemonade"]);
  });

  it("removes a shortcut with a bin button named for it, never a ⋮", async () => {
    const { el, host } = await mount({ shortcuts: LIST });
    const events = heard(host);
    const button = remove(el, "sc-lemonade");
    expect(button.localName).toBe("wt-button");
    expect(button.querySelector('wt-icon[name="bin"]')).not.toBeNull();
    expect(button.getAttribute("aria-label")).toBe("Remove shortcut: Lemonade");
    expect(root(el).querySelector("wt-row-actions")).toBeNull();
    await click(el, button);
    expect(events).toEqual([{ type: "wt-shortcut-remove", detail: { memberId: "sc-lemonade" } }]);
    setLocale("es-ES");
    await el.updateComplete;
    expect(button.getAttribute("aria-label")).toBe("Quitar el acceso directo: Lemonade");
  });

  it("greys a shortcut's bin button while a save is out", async () => {
    const { el } = await mount({ shortcuts: LIST, busy: true });
    const button = remove(el, "sc-lemonade");
    expect(button.disabled).toBe(true);
    expect(button.shadowRoot!.querySelector("button")!.disabled).toBe(true);
  });

  it("sends a remove for the tile's member, a missing one included", async () => {
    const gone = shortcut("sc-gone", { kind: "missing", name: "Soup" }, "Soup", {
      reachable: false,
    });
    const { el, host } = await mount({ shortcuts: [LEMONADE, gone] });
    const events = heard(host);
    await click(el, remove(el, "sc-lemonade"));
    await click(el, remove(el, "sc-gone"));
    expect(events).toEqual([
      { type: "wt-shortcut-remove", detail: { memberId: "sc-lemonade" } },
      { type: "wt-shortcut-remove", detail: { memberId: "sc-gone" } },
    ]);
  });

  it("ends the shortcuts with one Add shortcuts tile that works in an empty list", async () => {
    const { el } = await mount({ shortcuts: LIST });
    expect(cells(el).at(-1)).toBe(add(el));
    expect(root(el).querySelectorAll("wt-button.add")).toHaveLength(1);
    expect(add(el).textContent!.trim()).toBe("Add shortcuts");
    setLocale("es-ES");
    await el.updateComplete;
    expect(add(el).textContent!.trim()).toBe("Añadir accesos directos");
    setLocale("en");

    const empty = await mount({ shortcuts: [], document: lunch([], []) });
    expect(regions(empty.el)).toEqual(["search", "shortcuts"]);
    const events = heard(empty.host);
    await click(empty.el, add(empty.el));
    expect(events).toEqual([{ type: "wt-shortcut-add", detail: {} }]);

    const dividing = await mount({ shortcuts: [] });
    expect(regions(dividing.el)).toEqual(["search", "shortcuts", "structure"]);
    expect(divider(dividing.el)).toBe("Full menu");
  });

  it.each(["light", "dark"])("puts grip and Remove at tile corners in %s", async (theme) => {
    const document = lunch();
    document.offers["mi-lemonade"]!.color = "amber";
    const { el, host } = await mount({ document, shortcuts: LIST });
    host.setAttribute("data-theme", theme);
    for (const cell of cells(el).filter((each) => each.classList.contains("shortcut"))) {
      const face = cell.querySelector(".tile")!.getBoundingClientRect();
      const grip = cell.querySelector(".grip")!.getBoundingClientRect();
      const remove = cell.querySelector(".controls wt-button")!.getBoundingClientRect();
      const name = cell.querySelector(".name")!.getBoundingClientRect();
      expect(grip.top).toBeCloseTo(face.top);
      expect(remove.top).toBeCloseTo(face.top);
      expect(grip.left).toBeCloseTo(face.left);
      expect(remove.right).toBeCloseTo(face.right);
      expect(name.top).toBeGreaterThanOrEqual(grip.bottom - 1);
      const tile = cell.querySelector(".tile")!;
      if (tile.hasAttribute("data-painted")) {
        const ink = getComputedStyle(tile.shadowRoot?.querySelector("button") ?? tile).color;
        const gripStyle = getComputedStyle(cell.querySelector(".grip")!);
        const removeStyle = getComputedStyle(
          cell.querySelector("wt-button[variant=ghost]")!.shadowRoot!.querySelector("button")!,
        );
        expect(gripStyle.color).toBe(ink);
        expect(removeStyle.color).toBe(ink);
        for (const icon of cell.querySelectorAll<WtIcon>(".controls wt-icon")) {
          await icon.updateComplete;
          expect.soft(getComputedStyle(icon.shadowRoot!.querySelector("path")!).fill).toBe(ink);
        }
      }
    }
    const editing = getComputedStyle(root(el).querySelector('[data-region="shortcuts"] .grid')!);
    expect(parseFloat(editing.rowGap)).toBeGreaterThan(parseFloat(editing.columnGap));
    const menu = getComputedStyle(root(el).querySelector('[data-region="structure"] .grid')!);
    expect(menu.rowGap).toBe(menu.columnGap);
  });

  it.each([
    { width: 366, shortcuts: [] },
    { width: 366, shortcuts: LIST },
    { width: 792, shortcuts: [] },
  ])("places Full menu directly after an Add row at $width px", async ({ width, shortcuts }) => {
    const { el, host } = await mount({ shortcuts });
    await widen(host, width);

    const lastAdd = add(el).getBoundingClientRect();
    const heading = root(el).querySelector(".divider")!.getBoundingClientRect();
    const sectionGap = parseFloat(getComputedStyle(frame(el)).rowGap);
    expect(heading.top - lastAdd.bottom).toBeCloseTo(sectionGap);
  });

  it("matches taller shortcut tiles in a shared row and puts Full menu after that row", async () => {
    const missing = shortcut("sc-gone", { kind: "missing", name: "Soup" }, "Soup", {
      missingName: "Soup with roasted carrots and winter vegetables from the market",
    });
    const { el, host } = await mount({ shortcuts: [missing] });
    await widen(host, 366);

    const face = tiles(el, "shortcuts")[0]!.getBoundingClientRect();
    const addFace = add(el).getBoundingClientRect();
    const controls = root(el).querySelector(".controls")!.getBoundingClientRect();
    const heading = root(el).querySelector(".divider")!.getBoundingClientRect();
    expect(face.height).toBeGreaterThan(66);
    expect(addFace.bottom).toBeCloseTo(face.bottom);
    expect(controls.bottom).toBeLessThan(face.bottom);
    expect(heading.top - face.bottom).toBeCloseTo(parseFloat(getComputedStyle(frame(el)).rowGap));
  });

  it("draws the Add shortcuts tile in the primary colour, dashed and unfilled, as tall as a shortcut tile", async () => {
    const { el } = await mount({ shortcuts: [LEMONADE, HAM] });
    const token = (name: string) => {
      const probe = document.createElement("span");
      probe.style.color = `var(${name})`;
      root(el).appendChild(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    };
    const primary = token("--wt-color-primary");
    const primaryText = token("--wt-color-primary-text");
    const tile = tiles(el, "shortcuts")[0]!.getBoundingClientRect();
    const button = add(el).shadowRoot!.querySelector("button")!;
    const style = getComputedStyle(button);
    expect(style.color).toBe(primaryText);
    expect(style.borderTopColor).toBe(primary);
    expect(style.borderTopStyle).toBe("dashed");
    expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(add(el).querySelector("wt-icon")!).color).toBe(primary);
    expect(Math.abs(button.getBoundingClientRect().height - tile.height)).toBeLessThan(1);
  });

  it("draws the Add shortcuts tile alone as tall as a menu tile", async () => {
    const { el } = await mount({ shortcuts: [] });
    const menuTile = tile(el, "structure", "Water").getBoundingClientRect().height;
    const button = add(el).shadowRoot!.querySelector("button")!;
    expect(Math.abs(button.getBoundingClientRect().height - menuTile)).toBeLessThan(1);
  });

  it.each([
    ["ArrowRight", "sc-lemonade", 1, ["Drinks for diners", "Lemonade", "Ham"]],
    ["ArrowDown", "sc-lemonade", 1, ["Drinks for diners", "Lemonade", "Ham"]],
    ["ArrowLeft", "sc-ham", 1, ["Lemonade", "Ham", "Drinks for diners"]],
    ["ArrowUp", "sc-ham", 1, ["Lemonade", "Ham", "Drinks for diners"]],
  ] as const)(
    "moves a shortcut one place with %s on its grip, at once, keeping focus and announcing it",
    async (key, memberId, to, order) => {
      const { el, host } = await mount({ shortcuts: LIST });
      const events = heard(host);
      const moved = grip(el, memberId);
      expect(await press(el, memberId, key)).toBe(true);
      expect(events).toEqual([{ type: "wt-shortcut-move", detail: { memberId, to } }]);
      expect(names(tiles(el, "shortcuts"))).toEqual(order);
      expect(grip(el, memberId)).toBe(moved);
      expect(root(el).activeElement).toBe(moved);
      const name = memberId === "sc-ham" ? "Ham" : "Lemonade";
      expect(status(el)).toBe(`${name} moved to position 2 of 3`);
    },
  );

  it("moves nothing past either end", async () => {
    const { el, host } = await mount({ shortcuts: LIST });
    const events = heard(host);
    await press(el, "sc-lemonade", "ArrowLeft");
    await press(el, "sc-lemonade", "ArrowUp");
    await press(el, "sc-ham", "ArrowRight");
    await press(el, "sc-ham", "ArrowDown");
    expect(events).toEqual([]);
    expect(names(tiles(el, "shortcuts"))).toEqual(["Lemonade", "Drinks for diners", "Ham"]);
    expect(status(el)).toBe("");
  });

  it("ignores other keys on a grip", async () => {
    const { el, host } = await mount({ shortcuts: LIST });
    const events = heard(host);
    expect(await press(el, "sc-drinks", "Enter")).toBe(false);
    expect(events).toEqual([]);
  });

  it("keeps its own order across moves until a new list of shortcuts replaces it", async () => {
    const { el } = await mount({ shortcuts: LIST });
    await press(el, "sc-lemonade", "ArrowRight");
    await press(el, "sc-lemonade", "ArrowRight");
    expect(names(tiles(el, "shortcuts"))).toEqual(["Drinks for diners", "Ham", "Lemonade"]);
    el.document = lunch();
    await el.updateComplete;
    expect(names(tiles(el, "shortcuts"))).toEqual(["Drinks for diners", "Ham", "Lemonade"]);
    el.shortcuts = [...LIST];
    await el.updateComplete;
    expect(names(tiles(el, "shortcuts"))).toEqual(["Lemonade", "Drinks for diners", "Ham"]);
  });

  it("while busy, disables grips, Remove buttons and the Add shortcuts tile, and sends nothing", async () => {
    const { el, host } = await mount({ shortcuts: LIST, busy: true });
    const events = heard(host);
    for (const { memberId } of LIST) {
      expect(grip(el, memberId).disabled).toBe(true);
      expect(remove(el, memberId).disabled).toBe(true);
    }
    expect(add(el).disabled).toBe(true);
    await press(el, "sc-lemonade", "ArrowRight");
    await click(el, remove(el, "sc-lemonade"));
    await click(el, add(el));
    expect(events).toEqual([]);
    expect(names(tiles(el, "shortcuts"))).toEqual(["Lemonade", "Drinks for diners", "Ham"]);

    el.busy = false;
    await el.updateComplete;
    expect(grip(el, "sc-lemonade").disabled).toBe(false);
    expect(remove(el, "sc-lemonade").disabled).toBe(false);
    expect(add(el).disabled).toBe(false);
  });

  it("opens a section from its shortcut tile, which holds no other control", async () => {
    const { el } = await mount({ shortcuts: LIST });
    const section = tile(el, "shortcuts", "Drinks for diners");
    expect(section.localName).toBe("wt-button");
    expect(section.querySelector("button, wt-button, wt-row-actions")).toBeNull();
    for (const control of root(el).querySelectorAll("button, wt-button, wt-row-actions"))
      expect(control.parentElement!.closest("button, wt-button")).toBeNull();
    await click(el, section);
    expect(regions(el)).toEqual(["search", "section"]);
    expect(breadcrumb(el)).toBe("Home › Drinks for diners");
  });

  it("keeps shortcut controls within their tiles on a phone", async () => {
    const { el, host } = await mount({ shortcuts: LIST });
    await widen(host, 326);
    const events = heard(host);
    expect(names(tiles(el, "shortcuts"))).toEqual(["Lemonade", "Drinks for diners", "Ham"]);
    expect(add(el)).not.toBeNull();
    await press(el, "sc-drinks", "ArrowRight");
    expect(events).toEqual([
      { type: "wt-shortcut-move", detail: { memberId: "sc-drinks", to: 2 } },
    ]);
    for (const cell of cells(el)) {
      const box = cell.getBoundingClientRect();
      for (const control of cell.querySelectorAll<HTMLElement>(
        'button.grip, [data-test^="remove-"]',
      )) {
        const inner = control.getBoundingClientRect();
        expect(inner.left).toBeGreaterThanOrEqual(box.left);
        expect(inner.right).toBeLessThanOrEqual(box.right + 0.5);
      }
    }
  });

  it("focuses a shortcut's Remove button, or the Add shortcuts tile, when asked", async () => {
    const { el } = await mount({ shortcuts: LIST });
    expect(await el.focusShortcut("sc-drinks")).toBe(true);
    expect(root(el).activeElement).toBe(remove(el, "sc-drinks"));
    expect(await el.focusShortcut("sc-nowhere")).toBe(false);
    expect(await el.focusAdd()).toBe(true);
    expect(root(el).activeElement).toBe(add(el));
  });

  describe("dragging a grip", () => {
    const cellOf = (el: DeviceHomePreview, memberId: string) =>
      root(el).querySelector<HTMLElement>(`.shortcut[data-member-id="${memberId}"]`)!;
    const copyOf = (el: DeviceHomePreview) => root(el).querySelector<HTMLElement>(".drag-copy");
    const gapOf = (el: DeviceHomePreview) =>
      root(el).querySelector<HTMLElement>('[data-drag-gap="tile"]');
    const motionOf = (cell: HTMLElement) => cell.querySelector<HTMLElement>(".shortcut-paint")!;

    function centre(node: Element): { x: number; y: number } {
      const box = node.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    }

    /** Dispatched on the grip, where pointer capture sends a real drag's events. */
    function pointer(
      el: DeviceHomePreview,
      memberId: string,
      type: string,
      at: { x: number; y: number },
    ): void {
      grip(el, memberId).dispatchEvent(
        new PointerEvent(type, {
          pointerId: 7,
          button: 0,
          isPrimary: true,
          clientX: at.x,
          clientY: at.y,
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );
    }

    /** Presses `memberId`'s grip and moves the pointer to the middle of `over`, leaving it held. */
    async function hold(el: DeviceHomePreview, memberId: string, over: Element): Promise<void> {
      pointer(el, memberId, "pointerdown", centre(grip(el, memberId)));
      await el.updateComplete;
      pointer(el, memberId, "pointermove", centre(over));
      await el.updateComplete;
    }

    async function release(el: DeviceHomePreview, memberId: string, over: Element): Promise<void> {
      pointer(el, memberId, "pointerup", centre(over));
      await el.updateComplete;
    }

    afterEach(() => {
      document.body.style.cursor = "";
    });

    it("keeps a touch on the grip from scrolling the page", async () => {
      const { el } = await mount({ shortcuts: LIST });
      expect(getComputedStyle(grip(el, "sc-lemonade")).touchAction).toBe("none");
    });

    it("keeps the fixed cells as targets while the copy and tiles move between rows", async () => {
      const { el, host } = await mount({ shortcuts: LIST });
      await widen(host, 290);
      host.style.setProperty("--wt-duration-move", "0s");
      const events = heard(host);
      const source = cellOf(el, "sc-lemonade");
      const second = cellOf(el, "sc-drinks");
      const third = cellOf(el, "sc-ham");
      const sourceGrip = grip(el, "sc-lemonade");
      sourceGrip.focus();
      document.body.style.cursor = "help";
      const sourceBox = source.getBoundingClientRect();
      const secondBox = second.getBoundingClientRect();
      const thirdBox = third.getBoundingClientRect();
      const addTile = add(el);
      const originalBoxes = [sourceBox, secondBox, thirdBox, addTile.getBoundingClientRect()];
      expect(thirdBox.top).toBeGreaterThan(sourceBox.top);
      expect(Math.abs(thirdBox.height - secondBox.height)).toBeGreaterThan(1);
      await hold(el, "sc-lemonade", third);
      const movedTile = motionOf(third).querySelector(".tile")!.getBoundingClientRect();
      expect(Math.abs(movedTile.height - secondBox.height)).toBeLessThan(1);
      expect(
        [source, second, third, addTile].map((cell) => cell.getBoundingClientRect().toJSON()),
      ).toEqual(originalBoxes.map((box) => box.toJSON()));
      const copy = copyOf(el)!;
      expect(copy).not.toBeNull();
      expect(copy.textContent).toContain("Lemonade");
      expect(copy.inert).toBe(true);
      expect(copy.querySelector("[data-test]")).toBeNull();
      expect(copy.offsetWidth).toBe(source.offsetWidth);
      expect(copy.getBoundingClientRect().top).toBeGreaterThan(centre(third).y);
      expect(Math.abs(centre(copy).x - centre(third).x)).toBeLessThan(1);
      pointer(el, "sc-lemonade", "pointermove", { x: thirdBox.left + 1, y: centre(third).y });
      expect(copy.getBoundingClientRect().left).toBeGreaterThanOrEqual(
        frame(el).getBoundingClientRect().left,
      );
      const gap = gapOf(el)!.getBoundingClientRect();
      expect(Math.abs(gap.top - thirdBox.top)).toBeLessThan(1);
      expect(Math.abs(gap.left - thirdBox.left)).toBeLessThan(1);
      expect(Math.abs(gap.width - thirdBox.width)).toBeLessThan(1);
      expect(Math.abs(gap.height - thirdBox.height)).toBeLessThan(1);
      expect(getComputedStyle(motionOf(source).querySelector(".tile")!).opacity).toBe("0");
      expect(Math.abs(centre(motionOf(third)).x - centre(second).x)).toBeLessThan(1);
      expect(root(el).activeElement).toBe(sourceGrip);
      expect(document.body.style.cursor).toBe("grabbing");
      expect(events).toEqual([]);

      host.style.setProperty("--wt-duration-move", "5s");
      pointer(el, "sc-lemonade", "pointermove", centre(second));
      await el.updateComplete;
      expect(getComputedStyle(motionOf(third)).transitionDuration).toBe("5s");
      await release(el, "sc-lemonade", second);
      expect(events).toEqual([
        { type: "wt-shortcut-move", detail: { memberId: "sc-lemonade", to: 1 } },
      ]);
      expect(readingOrder(el, "shortcuts")).toEqual(["Drinks for diners", "Lemonade", "Ham"]);
      for (const cell of [source, second, third]) {
        expect(centre(motionOf(cell))).toEqual(centre(cell));
      }
      expect(copyOf(el)).toBeNull();
      expect(gapOf(el)).toBeNull();
      expect(source.closest<HTMLElement>(".grid")!.style.gridTemplateRows).toBe("");
      expect(root(el).activeElement).toBe(sourceGrip);
      expect(document.body.style.cursor).toBe("help");
      expect(status(el)).toBe("Lemonade moved to position 2 of 3");
    });

    it("returns the gap to its original place and sends nothing when released between rows", async () => {
      const { el, host } = await mount({ shortcuts: LIST });
      await widen(host, 290);
      host.style.setProperty("--wt-duration-move", "0s");
      const events = heard(host);
      const first = cellOf(el, "sc-lemonade");
      const third = cellOf(el, "sc-ham");
      await hold(el, "sc-lemonade", third);
      const between = {
        x: centre(first).x,
        y: (first.getBoundingClientRect().bottom + third.getBoundingClientRect().top) / 2,
      };
      pointer(el, "sc-lemonade", "pointermove", between);
      await el.updateComplete;
      const gap = gapOf(el)!;
      expect(gap).not.toBeNull();
      expect(centre(gap)).toEqual(centre(first));
      pointer(el, "sc-lemonade", "pointerup", between);
      await el.updateComplete;
      expect(events).toEqual([]);
      expect(copyOf(el)).toBeNull();
    });

    it("moves the last tile to the front, opening the first slot", async () => {
      const { el, host } = await mount({ shortcuts: LIST });
      host.style.setProperty("--wt-duration-move", "0s");
      const events = heard(host);
      const first = cellOf(el, "sc-lemonade");
      await hold(el, "sc-ham", first);
      expect(Math.abs(centre(gapOf(el)!).x - centre(first).x)).toBeLessThan(1);
      expect(Math.abs(centre(gapOf(el)!).y - centre(first).y)).toBeLessThan(1);
      await release(el, "sc-ham", cellOf(el, "sc-lemonade"));
      expect(events).toEqual([{ type: "wt-shortcut-move", detail: { memberId: "sc-ham", to: 0 } }]);
      expect(names(tiles(el, "shortcuts"))).toEqual(["Ham", "Lemonade", "Drinks for diners"]);
    });

    it("sends nothing when released where it started, or pressed without moving", async () => {
      const { el, host } = await mount({ shortcuts: LIST });
      const events = heard(host);
      await hold(el, "sc-drinks", cellOf(el, "sc-ham"));
      await hold(el, "sc-drinks", cellOf(el, "sc-drinks"));
      await release(el, "sc-drinks", cellOf(el, "sc-drinks"));

      pointer(el, "sc-drinks", "pointerdown", centre(grip(el, "sc-drinks")));
      await el.updateComplete;
      expect(document.body.style.cursor).toBe("");
      await release(el, "sc-drinks", grip(el, "sc-drinks"));
      expect(events).toEqual([]);
      expect(names(tiles(el, "shortcuts"))).toEqual(["Lemonade", "Drinks for diners", "Ham"]);
      expect(document.body.style.cursor).toBe("");
    });

    it("cancels on Escape, sending nothing then or on release", async () => {
      const { el, host } = await mount({ shortcuts: LIST });
      const events = heard(host);
      await hold(el, "sc-lemonade", cellOf(el, "sc-ham"));
      const escape = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      grip(el, "sc-lemonade").dispatchEvent(escape);
      await el.updateComplete;
      expect(escape.defaultPrevented).toBe(true);
      expect(copyOf(el)).toBeNull();
      expect(gapOf(el)).toBeNull();
      expect(document.body.style.cursor).toBe("");
      await release(el, "sc-lemonade", cellOf(el, "sc-ham"));
      expect(events).toEqual([]);
      expect(names(tiles(el, "shortcuts"))).toEqual(["Lemonade", "Drinks for diners", "Ham"]);
    });

    it("ends without a move when the pointer is cancelled", async () => {
      const { el, host } = await mount({ shortcuts: LIST });
      const events = heard(host);
      await hold(el, "sc-lemonade", cellOf(el, "sc-ham"));
      pointer(el, "sc-lemonade", "pointercancel", centre(cellOf(el, "sc-ham")));
      await el.updateComplete;
      expect(copyOf(el)).toBeNull();
      expect(gapOf(el)).toBeNull();
      expect(document.body.style.cursor).toBe("");
      await release(el, "sc-lemonade", cellOf(el, "sc-ham"));
      expect(events).toEqual([]);
    });

    it("never targets the Add shortcuts tile or the menu block", async () => {
      const { el, host } = await mount({ shortcuts: LIST });
      const events = heard(host);
      await hold(el, "sc-lemonade", cellOf(el, "sc-ham"));
      await hold(el, "sc-lemonade", add(el));
      await release(el, "sc-lemonade", add(el));

      const water = tile(el, "structure", "Water");
      water.scrollIntoView({ block: "center" });
      await hold(el, "sc-lemonade", water);
      await release(el, "sc-lemonade", water);
      expect(events).toEqual([]);
      expect(names(tiles(el, "shortcuts"))).toEqual(["Lemonade", "Drinks for diners", "Ham"]);
    });

    it("sends nothing when it turns busy, or the dragged shortcut leaves the list, before release", async () => {
      const { el, host } = await mount({ shortcuts: LIST });
      const events = heard(host);
      await hold(el, "sc-lemonade", cellOf(el, "sc-ham"));
      el.busy = true;
      await el.updateComplete;
      await release(el, "sc-lemonade", cellOf(el, "sc-ham"));
      expect(document.body.style.cursor).toBe("");
      el.busy = false;
      await el.updateComplete;

      await hold(el, "sc-lemonade", cellOf(el, "sc-ham"));
      el.shortcuts = [DRINKS, HAM];
      await el.updateComplete;
      await release(el, "sc-ham", cellOf(el, "sc-ham"));
      expect(events).toEqual([]);
      expect(names(tiles(el, "shortcuts"))).toEqual(["Drinks for diners", "Ham"]);
      expect(document.body.style.cursor).toBe("");
    });

    it("hands the page's cursor back when removed mid-drag", async () => {
      const { el } = await mount({ shortcuts: LIST });
      await hold(el, "sc-lemonade", cellOf(el, "sc-ham"));
      expect(document.body.style.cursor).toBe("grabbing");
      el.remove();
      expect(document.body.style.cursor).toBe("");
    });

    /** Thirty shortcuts in a 300 px scrolling box, the first one's grip held near the box's bottom
     * edge. `pending` holds the animation frames asked for and not yet run. */
    async function edgeHome() {
      const many = Array.from({ length: 30 }, (_, i) =>
        shortcut(`sc-${i}`, { kind: "product", productId: "p-lemonade" }, `Tile ${i}`),
      );
      const { el, host } = await mount({ shortcuts: many });
      const box = document.createElement("div");
      box.style.cssText =
        "position:fixed;top:100px;left:40px;width:420px;height:300px;overflow:auto";
      host.append(box);
      box.append(el);
      await el.updateComplete;
      const events = heard(host);
      const bounds = box.getBoundingClientRect();
      const x = centre(grip(el, "sc-0")).x;
      const y = bounds.bottom - 8;
      const send = (type: string, at = y) => pointer(el, "sc-0", type, { x, y: at });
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
      pointer(el, "sc-0", "pointerdown", centre(grip(el, "sc-0")));
      send("pointermove");
      const target = () => root(el).elementFromPoint(x, y)?.closest<HTMLElement>(".shortcut");
      return { el, box, bounds, send, events, pending, restoreFrames, target };
    }

    it("scrolls a box too short for the shortcuts while the drag is held at its edge, and drops on the tile it reveals", async () => {
      const { el, box, send, events, pending, restoreFrames, target } = await edgeHome();
      try {
        await expect.poll(() => box.scrollTop, { timeout: 4000 }).toBeGreaterThan(350);
        await expect
          .poll(() => Number(target()?.dataset.memberId?.slice(3)), { timeout: 4000 })
          .toBeGreaterThan(8);
        const memberId = target()!.dataset.memberId!;
        expect(pending.size).toBe(1);
        send("pointerup");
        expect(pending.size).toBe(0);
        expect(events).toEqual([
          { type: "wt-shortcut-move", detail: { memberId: "sc-0", to: Number(memberId.slice(3)) } },
        ]);
        await el.updateComplete;
        const ended = box.scrollTop;
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
        expect(box.scrollTop).toBe(ended);
      } finally {
        send("pointercancel");
        restoreFrames();
      }
    }, 15000);

    it.each(["leave", "cancel", "Escape", "disconnect"])(
      "stops scrolling at the edge on %s, sending nothing",
      async (end) => {
        const { el, box, bounds, send, events, pending, restoreFrames } = await edgeHome();
        try {
          await expect.poll(() => box.scrollTop, { timeout: 4000 }).toBeGreaterThan(100);
          expect(pending.size).toBe(1);
          if (end === "leave") send("pointermove", bounds.top + bounds.height / 2);
          else if (end === "cancel") send("pointercancel");
          else if (end === "Escape")
            document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          else el.remove();
          expect(pending.size).toBe(0);
          for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
          const ended = box.scrollTop;
          for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
          expect(box.scrollTop).toBe(ended);
          expect(events).toEqual([]);
        } finally {
          send("pointercancel");
          restoreFrames();
        }
      },
      15000,
    );

    it("does not drag while busy", async () => {
      const { el, host } = await mount({ shortcuts: LIST, busy: true });
      const events = heard(host);
      await hold(el, "sc-lemonade", cellOf(el, "sc-ham"));
      expect(copyOf(el)).toBeNull();
      expect(gapOf(el)).toBeNull();
      expect(cellOf(el, "sc-lemonade").hasAttribute("data-dragging")).toBe(false);
      expect(document.body.style.cursor).toBe("");
      await release(el, "sc-lemonade", cellOf(el, "sc-ham"));
      expect(events).toEqual([]);
    });
  });

  it("names a missing shortcut holding a replacement pattern as written", async () => {
    const gone = shortcut("sc-gone", { kind: "missing", name: "Soup" }, "Soup", {
      reachable: false,
      missingName: "Old soup $&",
    });
    const { el } = await mount({ shortcuts: [gone] });
    expect(tiles(el, "shortcuts")[0]!.querySelector(".name")!.textContent!.trim()).toBe(
      "Missing: Old soup $&",
    );
  });

  it("announces a reorder with a name holding a replacement pattern and another placeholder as written", async () => {
    const chips = shortcut(
      "sc-chips",
      { kind: "product", productId: "p-chips" },
      "Chips $& {index} {total}",
    );
    const { el } = await mount({ shortcuts: [LEMONADE, chips] });
    await press(el, "sc-chips", "ArrowLeft");
    expect(status(el)).toBe("Chips $& {index} {total} moved to position 1 of 2");
  });
});

it("keeps the staff unit abbreviation on a menu preview tile with empty customer maps", async () => {
  const document = lunch();
  document.offers["mi-water"]!.unit = {
    ...document.offers["mi-water"]!.unit,
    id: "unit-serving",
    staffName: "Staff serving",
    staffAbbreviation: "ss",
    name: {},
    abbreviation: {},
  };
  const { el } = await mount({ document });
  expect(tile(el, "structure", "Water").querySelector(".price")!.textContent!.trim()).toBe(
    `${formatMoney("3.00", currentLocale())}/ss`,
  );
});

/** Whatever `name` draws stays inside it: an end padding is the room it keeps for a "…", which
 * Chromium counts as overflow, and a word too wide for any line ends in a "…" drawn after the
 * shortened box Chromium gives the cut text. */
function expectNameDrawnInside(name: HTMLElement): void {
  const look = getComputedStyle(name);
  // clientWidth is a whole number of pixels, so a word that fits by under a pixel could be judged too wide.
  const room =
    name.getBoundingClientRect().width -
    parseFloat(look.paddingLeft) -
    parseFloat(look.paddingRight);
  const pen = document.createElement("canvas").getContext("2d")!;
  pen.font = look.font;
  const words = name.textContent!.match(/\S+/g)!;
  if (words.every((word) => pen.measureText(word).width <= room)) {
    expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth + parseFloat(look.paddingRight));
    return;
  }
  const own = name.getBoundingClientRect();
  const text = document.createRange();
  text.selectNodeContents(name);
  const shown = [...text.getClientRects()].filter((box) => box.width > 0 && box.top < own.bottom);
  const drawn = shown.reduce((a, b) => (a.width < b.width ? a : b));
  expect(look.textOverflow).toBe("ellipsis");
  expect(drawn.left).toBeGreaterThanOrEqual(own.left);
  expect(drawn.right + pen.measureText("…").width).toBeLessThanOrEqual(own.right);
}
