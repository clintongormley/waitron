// Folder Rename checks the menu link and dismissal.
// itemEditLink tests cover Ctrl-, Cmd- and middle-click.
import { useLocale } from "../testing/locale-setup.js";
import { setContentLanguages } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { cleanupWidgets, paletteFill, mountWidget } from "./test-helpers.js";
import type { WtCombobox } from "@waitron/ui";
import {
  mediaTestReference,
  useMediaPresentations,
  chooseOption,
  chooseOptions,
  expectRowMenusOnScreen,
} from "@waitron/ui/src/test-helpers.js";
import { allergenStateName } from "../i18n/domain.js";
import type { Product } from "../api/client.js";
import type { Course } from "../api/kitchen-api.js";
import type { Unit } from "../api/catalog-api.js";
import type { ListedVariant } from "@waitron/shared";
import { EACH_UNIT_ID } from "@waitron/menu/src/unit-validation.js";
import { ProductList, ROOT_KEY } from "./product-list.js";
import { registerIcons, setHelpMode, type WtHelpTooltip } from "@waitron/ui";
import { DASHBOARD_ICONS } from "../icons.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { es } from "../i18n/strings.js";

useLocale("es-ES");

useMediaPresentations();
registerIcons(DASHBOARD_ICONS);
afterEach(cleanupWidgets);
afterEach(() => setLocale("es"));
// The table remembers its sort and filter choices in sessionStorage under waitron.products.table, so
// a choice one test makes would otherwise be restored into the next one.
beforeEach(async () => {
  await page.viewport(1280, 844);
  sessionStorage.clear();
  localStorage.removeItem("waitron.products.table:columns");
  localStorage.removeItem("waitron.products.table:expanded");
  localStorage.removeItem("waitron.products.table:collapsed");
  localStorage.removeItem("waitron.products.table:column-order");
});

function showColumns(...keys: string[]): void {
  localStorage.setItem(
    "waitron.products.table:columns",
    JSON.stringify(Object.fromEntries(keys.map((key) => [key, true]))),
  );
}

async function tableRoot(el: ProductList): Promise<ShadowRoot> {
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  return table.shadowRoot!;
}

function productRows(root: ShadowRoot): HTMLElement[] {
  return [
    ...root.querySelectorAll<HTMLElement>(
      `tbody tr[data-row-key]:not([data-row-key="${ROOT_KEY}"])`,
    ),
  ];
}

function rowKeys(root: ShadowRoot): string[] {
  return productRows(root).map((row) => row.getAttribute("data-row-key")!);
}

/** The one cell of `rowKey` under the column whose header starts with `header` — found by header text
 * rather than a position, so inserting a column does not silently re-aim an assertion. */
function cellUnder(root: ShadowRoot, rowKey: string, header: string): HTMLElement {
  const index = [...root.querySelectorAll("thead th")].findIndex((cell) =>
    cell.textContent!.trim().startsWith(header),
  );
  expect(index).toBeGreaterThanOrEqual(0);
  const row = root.querySelector(`tr[data-row-key="${rowKey}"]`)!;
  return [...row.querySelectorAll("td")][index]!;
}

const drinks = { id: "d", name: "Drinks", parentId: null, color: null };
const beer = { id: "b", name: "Beer", parentId: "d", color: null };
const food = { id: "f", name: "Food", parentId: null, color: null };

function treeProducts(): Product[] {
  return [
    product({ id: "cola", name: "Cola", categoryId: "d" }),
    product({ id: "ale", name: "Ale", categoryId: "d", active: false }),
    product({ id: "lager", name: "Lager", categoryId: "b" }),
    product({ id: "bread", name: "Bread", categoryId: null }),
  ];
}

async function mountTree(props: Partial<ProductList> = {}) {
  const { el } = await mountWidget<ProductList>("dashboard-product-list", {
    categories: [drinks, beer, food],
    products: treeProducts(),
    ...props,
  });
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  return { el, table, root: await tableRoot(el) };
}

function branchButton(row: Element) {
  return (row
    .querySelector('wt-button[part="phone-row-toggle"]')
    ?.shadowRoot?.querySelector("button") ??
    row.querySelector<HTMLButtonElement>("button.row-activate, .tree-toggle"))!;
}

async function openRow(el: ProductList, key: string): Promise<void> {
  const root = await tableRoot(el);
  branchButton(root.querySelector(`tr[data-row-key="${key}"]`)!).click();
  await el.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
}

const focusedName = (el: ProductList) =>
  el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!.activeElement?.getAttribute("name");

const counted = (categories: number, products: number) =>
  [
    ...(categories
      ? [
          t(categories === 1 ? "folders.count_one" : "folders.count").replace(
            "{count}",
            String(categories),
          ),
        ]
      : []),
    ...(products || !categories
      ? [
          t(products === 1 ? "folders.product_count_one" : "folders.product_count").replace(
            "{count}",
            String(products),
          ),
        ]
      : []),
  ].join(", ");

/** A list is every value ticked in a multi-select filter; a string is a single-choice filter's. */
async function choose(el: ProductList, column: string, value: string | string[]): Promise<void> {
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  const select = table.shadowRoot!.querySelector<HTMLElement>(
    `wt-combobox[data-filter="${column}"]`,
  )!;
  if (typeof value === "string") await chooseOption(select, value);
  else await chooseOptions(select, value);
  await table.updateComplete;
}

/** A Spanish price, which the suite's default language writes with a no-break space before the
 * sign. */
const euros = (amount: string) => `${amount}\u00a0€`;

const bunVariant = {
  id: "small",
  name: "Small",
  customerName: null,
  kitchenName: null,
  image: null,
  unitPrice: "1.00",
  available: true,
  active: true,
  courseId: null,
};

const starters: Course = {
  id: "starters",
  name: "Starters",
  displayOrder: 1,
  active: true,
  heldUntilFired: false,
  fireAnyTime: false,
  warnMinutes: 10,
  productCount: 0,
};
const mains: Course = {
  id: "mains",
  name: "Mains",
  displayOrder: 2,
  active: true,
  heldUntilFired: false,
  fireAnyTime: false,
  warnMinutes: 10,
  productCount: 0,
};

/** The staff name and the customer-facing name deliberately DIFFER, so a test cannot pass by reading
 * whichever one it happened to find. */
function product(
  overrides: Omit<Partial<Product>, "variants"> & {
    variants?: (Omit<ListedVariant, "effective" | "allergensInherited" | "ownTakeawayVatRate"> &
      Partial<Pick<ListedVariant, "effective" | "allergensInherited" | "ownTakeawayVatRate">>)[];
  } = {},
): Product {
  const { variants = [], ...rest } = overrides;
  const base: Omit<Product, "variants"> = {
    id: "prod-1",
    modifiers: [],
    categoryId: "category-1",
    name: "Ham croquettes",
    customerName: { es: "Homemade cured ham croquettes" },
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
    kitchenName: null,
    dietaryDeclarations: [],
    pricingUnit: "each",
    unitPrice: "8.50",
    takeawayVatRate: "10.00",
    active: true,
    available: true,
    ordering: "public",
    allergens: null,
    diet: { vegan: "unknown", vegetarian: "unknown", contains: [] },
    dietOverride: null,
    image: null,
    color: null,
    courseId: null,
    ...rest,
  };
  return {
    ...base,
    variants: variants.map((variant) => ({
      ...variant,
      allergensInherited: variant.allergensInherited ?? true,
      ownTakeawayVatRate: variant.ownTakeawayVatRate ?? false,
      effective: variant.effective ?? {
        allergens: base.allergens,
        unitPrice: variant.unitPrice ?? base.unitPrice,
        takeawayVatRate: base.takeawayVatRate,
        categoryId: base.categoryId,
        courseId: variant.courseId ?? base.courseId,
      },
    })),
  };
}

describe("product-list", () => {
  it("searches names only: a product's and its variants', and a folder's own", async () => {
    const { el, table, root } = await mountTree({
      categories: [
        { id: "bev", name: "Drinks", parentId: null, color: null },
        { id: "mix", name: "Mixers", parentId: "bev", color: null },
      ],
      products: [
        product({
          id: "brew",
          name: "Beer",
          categoryId: "mix",
          unitPrice: "2.50",
          ordering: "not_sold_separately",
          modifiers: [{ kind: "extras", id: "ex-1" }],
          variants: [
            { ...bunVariant, id: "small-pour", name: "Glass", unitPrice: null },
            { ...bunVariant, id: "large-pour", name: "Jug", unitPrice: null },
          ],
        }),
        product({ id: "water", name: "Artesian water", categoryId: null }),
      ],
      extraLists: [{ id: "ex-1", name: "Tapas" }],
    });
    const searchFor = async (text: string) => {
      el.search = text;
      await el.updateComplete;
      await table.updateComplete;
      return rowKeys(root);
    };
    expect(await searchFor("jug")).toContain("brew");
    expect(await searchFor("beer glass")).toContain("brew");
    const price = cellUnder(root, "brew", t("product.price")).textContent!;
    expect(price).toContain("2,50");
    for (const other of [
      "2,50",
      "2.50",
      euros("2,50"),
      t("product.ordering_not_sold_separately"),
      "Tapas",
      "drinks mixers",
    ]) {
      expect(await searchFor(other), other).toEqual([]);
    }
    expect(await searchFor("drinks")).toEqual(["folder:bev"]);
  });

  it("hands the table the same rows until the products, categories or draft change", async () => {
    const { el, table } = await mountTree({
      products: [...treeProducts(), product({ id: "gone", name: "Anchovies", active: false })],
    });
    const redraw = async (change: () => void | Promise<void>) => {
      const before = table.rows;
      await change();
      await el.updateComplete;
      await table.updateComplete;
      return table.rows === before;
    };
    expect(await redraw(() => void (el.search = "cer"))).toBe(true);
    expect(await redraw(() => void (el.search = "cerv"))).toBe(true);
    expect(await redraw(() => void (el.extraLists = [{ id: "ex-1", name: "Tapas" }]))).toBe(true);
    expect(await redraw(() => void (el.selecting = true))).toBe(true);
    expect(await redraw(() => void (el.products = [...el.products]))).toBe(false);
    expect(await redraw(() => void (el.categories = [...el.categories]))).toBe(false);
    expect(await redraw(() => void (el.nameDraft = { kind: "create", parentId: null }))).toBe(
      false,
    );
    expect((table.rows as readonly { key: string }[]).map(({ key }) => key)).toContain("draft:new");
    expect(await redraw(() => void (el.nameDraft = null))).toBe(false);
    expect((table.rows as readonly { key: string }[]).map(({ key }) => key)).not.toContain("gone");
  });

  it("redraws a cell from a renamed modifier list while the rows stay the same", async () => {
    showColumns("modifiers");
    const { el, table, root } = await mountTree({
      categories: [{ id: "meals", name: "Food", parentId: null, color: null }],
      products: [product({ categoryId: "meals", modifiers: [{ kind: "extras", id: "ex-1" }] })],
      extraLists: [{ id: "ex-1", name: "Sauces" }],
    });
    await openRow(el, "folder:meals");
    const rows = table.rows;
    el.extraLists = [{ id: "ex-1", name: "House sauces" }];
    await el.updateComplete;
    await table.updateComplete;
    expect(table.rows).toBe(rows);
    expect(cellUnder(root, "prod-1", t("editor.modifiers")).textContent!.trim()).toBe(
      "House sauces",
    );
  });

  it("A461 Products shows own matches with inline paths", async () => {
    const { el, table, root } = await mountTree({
      categories: [
        { id: "drinks", name: "Drinks", parentId: null, color: null },
        { id: "coffee", name: "Coffee", parentId: "drinks", color: null },
        { id: "desserts", name: "Desserts", parentId: null, color: null },
      ],
      products: [
        product({ id: "iced", name: "Iced coffee", categoryId: "coffee" }),
        product({ id: "cake", name: "Coffee cake", categoryId: "desserts" }),
        product({
          id: "espresso",
          name: "Espresso",
          categoryId: "coffee",
          customerName: { es: "Customer exclusive" },
          kitchenName: "Kitchen exclusive",
          variants: [{ ...bunVariant, name: "Double shot" }],
        }),
        product({ id: "ice", name: "Add ice", categoryId: "coffee" }),
        product({ id: "ginger", name: "Ginger tea", categoryId: "coffee" }),
      ],
    });
    const search = async (text: string) => {
      el.search = text;
      await el.updateComplete;
      await table.updateComplete;
    };
    await search("coffee");
    expect(rowKeys(root)).toEqual(["folder:coffee", "cake", "iced"]);
    expect(productRows(root).map((row) => row.getAttribute("aria-level"))).toEqual(["1", "1", "1"]);
    expect(
      productRows(root).map((row) => row.querySelector('[part~="search-path"]')?.textContent),
    ).toEqual(["Drinks", "Desserts", "Drinks › Coffee"]);
    expect(productRows(root).every((row) => row.querySelector('[part~="search-name-line"]'))).toBe(
      true,
    );
    expect(
      root.querySelector('tr[data-row-key="folder:coffee"]')!.getAttribute("aria-expanded"),
    ).toBe("false");
    await search("double shot");
    expect(rowKeys(root)).toEqual(["espresso"]);
    await search("drinks");
    expect(rowKeys(root)).toEqual(["folder:drinks"]);
    for (const query of ["Customer exclusive", "Kitchen exclusive", "8.50", "8,50", "&", "gin "]) {
      await search(query);
      expect(rowKeys(root), query).toEqual([]);
    }
  });

  it("A461 Products search expansion leaves category navigation alone", async () => {
    const { el, table, root } = await mountTree({
      categories: [drinks, { id: "coffee", name: "Coffee", parentId: "d", color: null }],
      products: [
        product({ id: "iced", name: "Iced coffee", categoryId: "coffee" }),
        product({ id: "ice", name: "Add ice", categoryId: "coffee" }),
      ],
    });
    await openRow(el, "folder:d");
    const toggles = vi.fn();
    el.addEventListener("category-toggle", toggles);
    el.search = "coffee";
    await el.updateComplete;
    await table.updateComplete;
    expect(
      root.querySelector('tr[data-row-key="folder:coffee"]')!.getAttribute("aria-expanded"),
    ).toBe("false");
    await openRow(el, "folder:coffee");
    expect(rowKeys(root)).toEqual(["folder:coffee", "ice", "iced", "iced"]);
    expect(root.querySelectorAll('tr[data-row-key="iced"]')).toHaveLength(2);
    expect(toggles).not.toHaveBeenCalled();
    el.search = "";
    await el.updateComplete;
    await table.updateComplete;
    expect(rowKeys(root)).toEqual(["folder:d", "folder:coffee", "ice", "iced"]);
    expect(root.querySelector('[part~="search-path"]')).toBeNull();
    await openRow(el, "folder:coffee");
    expect(toggles).toHaveBeenCalledOnce();
    expect(toggles.mock.calls[0]![0].detail).toEqual({ categoryId: "coffee", open: false });
  });

  it("A461 Products paths stop at missing parents and cycles", async () => {
    const { el, table, root } = await mountTree({
      categories: [
        { id: "orphan", name: "Orphan", parentId: "missing", color: null },
        { id: "a", name: "Loop A", parentId: "b", color: null },
        { id: "b", name: "Loop B", parentId: "a", color: null },
      ],
      products: [
        product({ id: "bare", name: "Coffee bare", categoryId: null }),
        product({ id: "missing", name: "Coffee missing", categoryId: "missing" }),
        product({ id: "orphan-product", name: "Coffee orphan", categoryId: "orphan" }),
        product({ id: "loop", name: "Coffee loop", categoryId: "a" }),
      ],
    });
    el.search = "coffee";
    await el.updateComplete;
    await table.updateComplete;
    expect(rowKeys(root)).toEqual(["bare", "loop", "orphan-product", "missing"]);
    const path = (key: string) =>
      root.querySelector(`tr[data-row-key="${key}"] [part~="search-path"]`)?.textContent ?? "";
    expect([path("bare"), path("missing"), path("orphan-product"), path("loop")]).toEqual([
      "",
      "",
      "Orphan",
      "Loop B › Loop A",
    ]);
  });

  it("shows a unit name holding placeholder and replacement-pattern text as it is", async () => {
    const odd: Unit = {
      staffName: "Staff unit",
      staffAbbreviation: "{from} $& $1",
      id: "odd",
      name: { es: "Customer unit" },
      abbreviation: {},
      precision: 0,
    };
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [product({ id: "bun", unitId: "odd", unit: odd })],
    });
    const unit = cellUnder(await tableRoot(el), "bun", t("product.price"))
      .querySelector('[data-test="price-unit"]')!
      .textContent!.trim();
    expect(unit).toBe("/ {from} $& $1");
  });
  it("renders one shared-table row per product", async () => {
    const products = [product({ id: "a" }), product({ id: "b" }), product({ id: "c" })];
    const { el } = await mountWidget<ProductList>("dashboard-product-list", { products });
    const rows = productRows(await tableRoot(el));
    expect(rows.length).toBe(3);
  });

  // The two fixture names differ, so this fails if either is swapped.
  it("shows the staff name, not the customer-facing one and not the id", async () => {
    const products = [
      product({
        name: "Staff croquettes",
        customerName: { es: "Homemade croquettes", en: "Ham croquettes" },
      }),
    ];
    const { el } = await mountWidget<ProductList>("dashboard-product-list", { products });
    const row = productRows(await tableRoot(el))[0]!;
    expect(row.textContent).toContain("Staff croquettes");
    expect(row.textContent).not.toContain("Homemade croquettes");
    expect(row.textContent).not.toContain("Ham croquettes");
    expect(row.textContent).not.toContain(products[0]!.id);
  });

  it("offers every column but the name and the actions in a translated column chooser, and remembers a hidden one", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [product()],
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const root = await tableRoot(el);
    expect(root.querySelector(".columns-trigger")?.getAttribute("aria-label")).toBe(
      t("table.customise_columns"),
    );
    expect(
      [...root.querySelectorAll<HTMLInputElement>("input[data-column]")].map((box) => [
        box.dataset.column,
        box.checked,
      ]),
    ).toEqual([
      ["course", false],
      ["price", true],
      ["modifiers", false],
      ["ordering", false],
      ["available", true],
      ["allergens", false],
      ["dietary", false],
    ]);
    const headerLabels = () =>
      [...root.querySelectorAll("thead th")].map((th) =>
        th.textContent!.replace(/[▲▼]/g, "").trim(),
      );
    const before = headerLabels();
    expect(before.some((label) => label.startsWith(t("editor.available")))).toBe(true);
    const box = root.querySelector<HTMLInputElement>('input[data-column="available"]')!;
    box.checked = false;
    box.dispatchEvent(new Event("change"));
    await table.updateComplete;
    expect(headerLabels()).toEqual(
      before.filter((text) => !text.startsWith(t("editor.available"))),
    );
    expect(JSON.parse(localStorage.getItem("waitron.products.table:columns")!)).toEqual({
      available: false,
    });
  });

  it("starts with Allergens and Dietary info hidden, offers them in Customise, and still filters by them", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({ id: "a-pending", name: "A", allergens: null }),
        product({ id: "b-vegan", name: "B", allergens: {}, dietaryDeclarations: ["vegan"] }),
        product({
          id: "c-pending-vegan",
          name: "C",
          allergens: null,
          dietaryDeclarations: ["vegan"],
        }),
      ],
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const root = await tableRoot(el);
    const headerLabels = () =>
      [...root.querySelectorAll("thead th")].map((th) =>
        th.textContent!.replace(/[▲▼]/g, "").trim(),
      );
    expect(headerLabels()).not.toContain(t("product.allergens"));
    expect(headerLabels()).not.toContain(t("product.dietary_info"));
    const boxes = () =>
      [...root.querySelectorAll<HTMLInputElement>("input[data-column]")].filter((box) =>
        ["allergens", "dietary"].includes(box.dataset.column!),
      );
    expect(boxes().map((box) => [box.dataset.column, box.checked])).toEqual([
      ["allergens", false],
      ["dietary", false],
    ]);
    await choose(el, "allergens", "pending");
    expect(rowKeys(root)).toEqual(["a-pending", "c-pending-vegan"]);
    await choose(el, "dietary", "has");
    expect(rowKeys(root)).toEqual(["c-pending-vegan"]);
    const box = root.querySelector<HTMLInputElement>('input[data-column="allergens"]')!;
    box.checked = true;
    box.dispatchEvent(new Event("change"));
    await table.updateComplete;
    expect(headerLabels()).toContain(t("product.allergens"));
    expect(headerLabels()).not.toContain(t("product.dietary_info"));
  });

  it("uses a named kebab menu containing Edit and Delete", async () => {
    const products = [product({ id: "p7", name: "Cheesecake" })];
    const { el } = await mountWidget<ProductList>("dashboard-product-list", { products });
    const actions = (await tableRoot(el)).querySelector<HTMLElement>('[data-test="actions-p7"]')!;
    expect(actions.tagName).toBe("WT-ROW-ACTIONS");
    expect(actions.getAttribute("label")).toContain("Cheesecake");
    expect(actions.querySelector('[data-test="edit-p7"]')?.textContent).toContain(t("action.edit"));
    expect(actions.querySelector('[data-test="delete-p7"]')?.textContent?.trim()).toBe(
      t("action.delete_dialog"),
    );
  });

  it("shows a product price, or the range across its variants", async () => {
    const products = [
      product({ id: "plain", unitPrice: "12.5", pricingUnit: "weight" }),
      product({
        id: "with-variants",
        variants: [
          {
            id: "small",
            name: "Small",
            customerName: { es: "Little cup" },
            kitchenName: "SM",
            image: null,
            unitPrice: "4.00",
            available: true,
            active: true,
            courseId: null,
          },
          {
            id: "large",
            name: "Large",
            customerName: { es: "Big cup" },
            kitchenName: "LG",
            image: null,
            unitPrice: "7.50",
            available: true,
            active: true,
            courseId: null,
          },
        ],
      }),
    ];
    const { el } = await mountWidget<ProductList>("dashboard-product-list", { products });
    const rows = productRows(await tableRoot(el));
    expect(rows[0]!.textContent).toContain(euros("12,50"));
    expect(rows[1]!.textContent).toContain(`${euros("4,00")}–${euros("7,50")}`);
    const range = rows[1]!.querySelector('[data-test="price"]')!;
    expect(getComputedStyle(range).fontVariantNumeric).toBe("tabular-nums");
  });

  // Spanish writes a no-break space (U+00A0) before the sign, spelled out here rather than taken
  // from the formatter the widget calls.
  it.each([
    { locale: "en-GB", plain: "€12.50", range: "€4.00–€7.50", variant: "€7.50" },
    {
      locale: "es-ES",
      plain: "12,50\u00a0€",
      range: "4,00\u00a0€–7,50\u00a0€",
      variant: "7,50\u00a0€",
    },
  ])(
    "writes each price with the euro sign where $locale writes it",
    async ({ locale, ...want }) => {
      setLocale(locale);
      try {
        const { el } = await mountWidget<ProductList>("dashboard-product-list", {
          products: [
            product({ id: "plain", unitPrice: "12.5" }),
            product({
              id: "with-variants",
              variants: [
                { ...bunVariant, id: "small", unitPrice: "4.00" },
                { ...bunVariant, id: "large", name: "Large", unitPrice: "7.50" },
              ],
            }),
          ],
        });
        const table = el.shadowRoot!.querySelector("wt-data-table")!;
        const root = await tableRoot(el);
        const price = (key: string) =>
          cellUnder(root, key, t("product.price")).querySelector('[data-test="price"]')!
            .textContent;
        expect(price("plain")).toBe(want.plain);
        expect(price("with-variants")).toBe(want.range);
        root.querySelector<HTMLElement>('tr[data-row-key="with-variants"] .tree-toggle')!.click();
        await table.updateComplete;
        expect(price("with-variants:large")).toBe(want.variant);
      } finally {
        setLocale("es-ES");
      }
    },
  );

  it("sorts by price as an amount, a range by its low end, whatever the language writes", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({ id: "ten", name: "A", unitPrice: "10.00" }),
        product({ id: "nine", name: "B", unitPrice: "9.00" }),
        product({
          id: "range",
          name: "C",
          variants: [
            { ...bunVariant, id: "s", unitPrice: "9.50" },
            { ...bunVariant, id: "l", name: "Large", unitPrice: "30.00" },
          ],
        }),
      ],
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const root = await tableRoot(el);
    root.querySelector<HTMLElement>('button[data-sort="price"]')!.click();
    await table.updateComplete;
    expect(rowKeys(root)).toEqual(["nine", "range", "ten"]);
  });

  // Sorted as text, English puts €1,000.00 before €999.00 and Spanish puts 10.000,00 € before
  // 9500,00 €, so only a numeric sort passes in either language.
  it.each(["en-GB", "es-ES"])(
    "sorts amounts of a thousand and more as amounts in %s",
    async (locale) => {
      setLocale(locale);
      try {
        const { el } = await mountWidget<ProductList>("dashboard-product-list", {
          products: [
            product({ id: "10000", name: "A", unitPrice: "10000.00" }),
            product({ id: "1000", name: "B", unitPrice: "1000.00" }),
            product({ id: "9500", name: "C", unitPrice: "9500.00" }),
            product({ id: "999", name: "D", unitPrice: "999.00" }),
          ],
        });
        const table = el.shadowRoot!.querySelector("wt-data-table")!;
        const root = await tableRoot(el);
        root.querySelector<HTMLElement>('button[data-sort="price"]')!.click();
        await table.updateComplete;
        expect(rowKeys(root)).toEqual(["999", "1000", "9500", "10000"]);
      } finally {
        setLocale("es-ES");
      }
    },
  );

  it("prices a variant with no price of its own at its product's price", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({
          id: "wine",
          unitPrice: "4.00",
          variants: [
            { ...bunVariant, id: "w125", name: "125 ml", unitPrice: null },
            { ...bunVariant, id: "w175", name: "175 ml", unitPrice: "5.50" },
          ],
        }),
      ],
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const root = await tableRoot(el);
    expect(
      cellUnder(root, "wine", t("product.price"))
        .querySelector('[data-test="price"]')!
        .textContent!.trim(),
    ).toBe(`${euros("4,00")}–${euros("5,50")}`);
    root.querySelector<HTMLElement>('tr[data-row-key="wine"] .tree-toggle')!.click();
    await table.updateComplete;
    expect(
      cellUnder(root, "wine:w125", t("product.price"))
        .querySelector('[data-test="price"]')!
        .textContent!.trim(),
    ).toBe(euros("4,00"));
    expect(
      cellUnder(root, "wine:w175", t("product.price"))
        .querySelector('[data-test="price"]')!
        .textContent!.trim(),
    ).toBe(euros("5,50"));
  });

  // The Modifiers column names the lists a manager attached through `Product.modifiers`. Two things
  // are set up to fail on the TEXT rather than pass on an empty cell: `opt-2` ("Doneness") is a loaded
  // options list this product does NOT hold, so a column printing the loaded set instead of the
  // attachments names it; and the cell is asserted whole with `toBe`, so resolving the `extras` ref
  // against the options lists — which also reaches "Doneness" — loses "Sauces".
  it("shows attached modifier list names, and no main category, VAT or labels column", async () => {
    showColumns("modifiers");
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({
          categoryId: "reporting",
          modifiers: [
            { kind: "extras", id: "ex-1" },
            { kind: "options", id: "opt-1" },
          ],
        }),
      ],
      categories: [
        { id: "reporting", name: "Food", parentId: null, color: null },
        { id: "seasonal", name: "Seasonal", parentId: null, color: null },
      ],
      extraLists: [{ id: "ex-1", name: "Sauces" }],
      optionLists: [
        { id: "opt-1", name: "Meat doneness" },
        { id: "opt-2", name: "Doneness" },
      ],
    });
    const root = await tableRoot(el);
    await openRow(el, "folder:reporting");
    const headers = [...root.querySelectorAll("thead th")].map((cell) => cell.textContent!.trim());
    expect(headers.some((header) => header.startsWith(t("product.name")))).toBe(true);
    expect(headers).not.toContain(t("editor.main_category"));
    expect(headers).toContain(t("editor.modifiers"));
    expect(headers).not.toContain(t("product.vat"));
    expect(headers).not.toContain("Etiquetas");
    expect(root.querySelector('input[data-column="labels"]')).toBeNull();
    expect(cellUnder(root, "prod-1", t("editor.modifiers")).textContent!.trim()).toBe(
      "Sauces, Meat doneness",
    );
    expect(
      cellUnder(root, "prod-1", t("product.name")).querySelector('[part="row-labels"]')
        ?.textContent,
    ).toContain(t("editor.modifiers"));
  });

  // A ref's `kind` is what chooses the set it is looked up in: an `extras` ref whose id exists only
  // among the options lists names nothing, exactly like an id nobody holds.
  it("falls back to the missing-choice placeholder for a list the loaded set does not hold", async () => {
    showColumns("modifiers");
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({
          modifiers: [
            { kind: "extras", id: "gone" },
            { kind: "extras", id: "opt-1" },
          ],
        }),
      ],
      extraLists: [],
      optionLists: [{ id: "opt-1", name: "Doneness" }],
    });
    const cell = cellUnder(await tableRoot(el), "prod-1", t("editor.modifiers"));
    expect(cell.textContent!.trim()).toBe(
      `${t("editor.missing_choice")}, ${t("editor.missing_choice")}`,
    );
    expect(cell.textContent).not.toContain("Doneness");
  });

  it("shows a visible placeholder for an unresolved modifier list id, and none for a category the list does not hold", async () => {
    showColumns("modifiers");
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({
          categoryId: "missing-category",
          modifiers: [{ kind: "options", id: "missing-list" }],
        }),
      ],
      categories: [],
      extraLists: [],
      optionLists: [],
    });
    const text = productRows(await tableRoot(el))[0]!.textContent!;
    expect(text.match(new RegExp(t("editor.missing_choice"), "g"))).toHaveLength(1);
  });

  // Names differ from their ids and sort in the ids' order, so the rows read the same either way.
  const orderings = () => [
    product({ id: "a-dish", name: "A dish", ordering: "public" }),
    product({ id: "b-staff", name: "B staff", ordering: "staff_only" }),
    product({ id: "c-topping", name: "C topping", ordering: "not_sold_separately" }),
  ];

  it("leaves Anyone blank and names the restricted orderings in Standalone", async () => {
    showColumns("ordering");
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: orderings(),
    });
    const root = await tableRoot(el);
    const headers = [...root.querySelectorAll("thead th")].map((cell) => cell.textContent!.trim());
    expect(headers.some((header) => header.startsWith(t("product.ordering")))).toBe(true);
    const badges = [
      ...root.querySelectorAll<HTMLElement & { tone?: string }>("[data-test=ordering-badge]"),
    ];
    expect(badges.map((badge) => [badge.dataset.ordering, badge.textContent!.trim()])).toEqual([
      ["staff_only", t("product.ordering_staff_only")],
      ["not_sold_separately", t("product.ordering_not_sold_separately")],
    ]);
    expect(badges.map((badge) => [badge.localName, badge.tone])).toEqual([
      ["wt-lozenge", "neutral"],
      ["wt-lozenge", "neutral"],
    ]);
    const publicRow = cellUnder(root, "a-dish", t("product.ordering"));
    expect(publicRow.textContent?.trim()).toBe("");
    expect(root.querySelector('tr[data-row-key="a-dish"] [part="row-labels"]')).toBeNull();
    expect(
      root.querySelector('tr[data-row-key="b-staff"] [part="row-labels"]')?.textContent,
    ).toContain(t("product.ordering_staff_only"));
    expect(
      root.querySelector('tr[data-row-key="c-topping"] [part="row-labels"]')?.textContent,
    ).toContain(t("product.not_sold_separately"));
  });

  it("names the three orderings in English and in Spanish", async () => {
    showColumns("ordering");
    setLocale("en-GB");
    try {
      const { el } = await mountWidget<ProductList>("dashboard-product-list", {
        products: orderings(),
      });
      const root = await tableRoot(el);
      expect(
        [...root.querySelectorAll("[data-test=ordering-badge]")].map((b) => b.textContent!.trim()),
      ).toEqual(["Staff only", "Nobody"]);
      expect(
        [...root.querySelectorAll("thead th")].some(
          (cell) => cell.textContent!.replace(/[▲▼]/g, "").trim() === "Standalone",
        ),
      ).toBe(true);
      const section = root
        .querySelector('wt-combobox[data-filter="ordering"]')!
        .closest(".filter-section")!;
      expect(section.querySelector("h3")!.textContent!.trim()).toBe("Standalone ordering by");
      cleanupWidgets();
      setLocale("es-ES");
      const { el: spanish } = await mountWidget<ProductList>("dashboard-product-list", {
        products: orderings(),
      });
      const spanishRoot = await tableRoot(spanish);
      expect(
        [...spanishRoot.querySelectorAll("[data-test=ordering-badge]")].map((b) =>
          b.textContent!.trim(),
        ),
      ).toEqual(["Solo el personal", "Nadie"]);
      expect(
        [...spanishRoot.querySelectorAll("thead th")].some((cell) =>
          cell.textContent!.trim().startsWith(es["product.ordering"]),
        ),
      ).toBe(true);
    } finally {
      setLocale("es-ES");
    }
  });

  it("sorts by ordering from the widest to the narrowest, not by the words", async () => {
    showColumns("ordering");
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({ id: "not-sold", name: "A", ordering: "not_sold_separately" }),
        product({ id: "staff", name: "B", ordering: "staff_only" }),
        product({ id: "public", name: "C", ordering: "public" }),
      ],
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const root = await tableRoot(el);
    root.querySelector<HTMLElement>('button[data-sort="ordering"]')!.click();
    await table.updateComplete;
    expect(rowKeys(root)).toEqual(["public", "staff", "not-sold"]);
  });

  it("narrows the list to the products of the orderings chosen", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: orderings(),
    });
    const root = await tableRoot(el);
    const select = root.querySelector<WtCombobox>('wt-combobox[data-filter="ordering"]')!;
    expect([select.searchPlaceholder, select.noResultsLabel]).toEqual(["Buscar", "Sin resultados"]);
    expect(select.options.map((option) => [option.value, option.label])).toEqual([
      ["", t("product.filter_ordering_all")],
      ["public", t("product.ordering_public")],
      ["staff_only", t("product.ordering_staff_only")],
      ["not_sold_separately", t("product.ordering_not_sold_separately")],
    ]);
    await choose(el, "ordering", ["not_sold_separately"]);
    expect(rowKeys(root)).toEqual(["c-topping"]);
    await choose(el, "ordering", ["not_sold_separately", "staff_only"]);
    expect(rowKeys(root)).toEqual(["b-staff", "c-topping"]);
    await choose(el, "ordering", ["public"]);
    expect(rowKeys(root)).toEqual(["a-dish"]);
    await choose(el, "ordering", []);
    expect(rowKeys(root)).toEqual(["a-dish", "b-staff", "c-topping"]);
  });

  it("keeps a product and its variants together on both sides of the filter", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({ id: "dish", ordering: "public" }),
        product({ id: "bun", ordering: "not_sold_separately", variants: [bunVariant] }),
      ],
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const root = await tableRoot(el);
    await choose(el, "ordering", ["not_sold_separately"]);
    expect(rowKeys(root)).toEqual(["bun"]);
    root.querySelector<HTMLElement>('tr[data-row-key="bun"] .tree-toggle')!.click();
    await table.updateComplete;
    expect(rowKeys(root)).toEqual(["bun", "bun:small"]);
    await choose(el, "ordering", ["public"]);
    expect(rowKeys(root)).toEqual(["dish"]);
  });

  it("names several Ordering choices and keeps Modifiers a single choice", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: orderings(),
    });
    const root = await tableRoot(el);
    const select = (key: string) =>
      root.querySelector<WtCombobox>(`wt-combobox[data-filter="${key}"]`)!;
    expect([select("ordering").multiple, select("modifiers").multiple]).toEqual([true, false]);
    await choose(el, "ordering", ["public", "staff_only"]);
    expect(select("ordering").shadowRoot!.querySelector(".value")!.textContent!.trim()).toBe(
      "Cualquiera, Solo el personal",
    );
  });

  it("leaves a variant row's ordering cell empty", async () => {
    showColumns("ordering");
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({ id: "dish", ordering: "public" }),
        product({ id: "bun", ordering: "not_sold_separately", variants: [bunVariant] }),
      ],
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const root = await tableRoot(el);
    root.querySelector<HTMLElement>('tr[data-row-key="bun"] .tree-toggle')!.click();
    await table.updateComplete;
    const cell = cellUnder(root, "bun:small", t("product.ordering"));
    expect(cell.querySelector("[data-test=ordering-badge]")).toBeNull();
    expect(cell.textContent!.trim()).toBe("");
  });

  it("expands a parent product to its variant rows", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({
          id: "coffee",
          name: "Coffee",
          variants: [
            {
              id: "small",
              name: "Small",
              customerName: { es: "Little cup" },
              kitchenName: "SM",
              image: null,
              unitPrice: "2.00",
              available: true,
              active: true,
              courseId: null,
            },
            {
              id: "large",
              name: "Large",
              customerName: { es: "Big cup" },
              kitchenName: "LG",
              image: null,
              unitPrice: "3.00",
              available: true,
              active: true,
              courseId: null,
            },
          ],
        }),
      ],
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    expect(table.searchable).toBe(false);
    expect(table.rowParent).toBeDefined();
    const root = await tableRoot(el);
    expect(productRows(root)).toHaveLength(1);
    root.querySelector<HTMLElement>('tr[data-row-key="coffee"] .tree-toggle')!.click();
    await table.updateComplete;
    const rows = productRows(root);
    expect(rows).toHaveLength(3);
    expect(rows.slice(1).map((row) => row.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining("Small"), expect.stringContaining("Large")]),
    );
    expect(rows.map((row) => row.textContent).join(" ")).not.toContain("Little cup");
    expect(rows.map((row) => row.textContent).join(" ")).not.toContain("SM");
  });

  it("opens the product and its variant once from their named links", async () => {
    const { el, table, root } = await mountTree({
      products: [product({ id: "bun", name: "Bun", variants: [bunVariant] })],
    });
    const edits: string[] = [];
    el.addEventListener("edit-product", (event) =>
      edits.push((event as CustomEvent).detail.productId),
    );
    root.querySelector<HTMLElement>('tr[data-row-key="bun"] .tree-toggle')!.click();
    await table.updateComplete;
    const productLink = page.getByRole("link", { name: `${t("action.edit")}: Bun`, exact: true });
    const variantLink = page.getByRole("link", {
      name: `${t("action.edit")}: ${bunVariant.name}`,
      exact: true,
    });
    await expect.element(productLink).toHaveAttribute("href", "/products/product/bun");
    await expect.element(variantLink).toHaveAttribute("href", "/products/product/small");
    expect((productLink.element() as HTMLAnchorElement).draggable).toBe(false);
    expect((variantLink.element() as HTMLAnchorElement).draggable).toBe(true);
    await productLink.click();
    (variantLink.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    expect(edits).toEqual(["bun", "small"]);
  });

  it.each([
    [false, 10],
    [true, 11],
  ] as const)(
    "still opens the product after a short mouse move inside the link (reordering %s)",
    async (reordering, x) => {
      // With reordering off, 2 px started a link drag at 1280×844 and opened the product at 1024×600.
      await page.viewport(1024, 600);
      const { el, root } = await mountTree({ reordering });
      const drop = vi.fn();
      const offered: string[][] = [];
      el.addEventListener("drop-items", drop);
      el.addEventListener("drag-items", (event) =>
        offered.push((event as CustomEvent<{ keys: string[] }>).detail.keys),
      );
      const edits: string[] = [];
      el.addEventListener("edit-product", (event) =>
        edits.push((event as CustomEvent).detail.productId),
      );
      const link = root.querySelector('tr[data-row-key="bread"] a.row-activate')!;
      expect((link as HTMLAnchorElement).draggable).toBe(!reordering);
      const y = link.getBoundingClientRect().height / 2;
      await userEvent.dragAndDrop(link, link, {
        sourcePosition: { x: 8, y },
        targetPosition: { x, y },
      });
      expect(offered.flat()).toEqual([]);
      expect(drop).not.toHaveBeenCalled();
      expect(edits).toEqual(["bread"]);
    },
  );

  it.each([".row-activate", ".pinned-row-link"])(
    "moves a product from the %s without opening the editor or selecting text",
    async (surface) => {
      const { el, root } = await mountTree();
      const drops: unknown[] = [];
      const edit = vi.fn();
      el.addEventListener("drop-items", (event) => drops.push((event as CustomEvent).detail));
      el.addEventListener("edit-product", edit);
      const link = root.querySelector(`tr[data-row-key="bread"] a${surface}`)!;
      const folder = root.querySelector('tr[data-row-key="folder:f"] [part~="folder-cell"]')!;
      await userEvent.dragAndDrop(link, folder, {
        sourcePosition: { x: 8, y: link.getBoundingClientRect().height / 2 },
        targetPosition: { x: 8, y: folder.closest("tr")!.getBoundingClientRect().height / 2 },
        force: true,
      });
      expect(drops).toEqual([{ keys: ["bread"], folderId: "f" }]);
      expect(edit).not.toHaveBeenCalled();
      expect(document.getSelection()?.toString()).toBe("");
    },
  );

  it("opens and closes a category from the blank Available cell", async () => {
    const { table, root } = await mountTree();
    const cell = cellUnder(root, "folder:d", t("editor.available"));
    const blank = page
      .getByRole("row")
      .filter({ hasText: "Drinks" })
      .getByRole("gridcell")
      .nth(Array.from(cell.parentElement!.children).indexOf(cell));
    for (const expanded of [true, false]) {
      await userEvent.click(blank, { position: { x: 3, y: 6 }, timeout: 2000 });
      expect(table.isExpanded("folder:d")).toBe(expanded);
    }
  });

  it("summarizes each unavailable direct product once in its closed category", async () => {
    setLocale("en");
    const soldOut = { ...bunVariant, available: false };
    const { el, table, root } = await mountTree({
      products: [
        product({ id: "a", categoryId: drinks.id, available: false, variants: [soldOut] }),
        product({ id: "b", categoryId: drinks.id }),
        product({ id: "c", categoryId: beer.id, available: false }),
        product({
          id: "d",
          categoryId: drinks.id,
          variants: [{ ...soldOut, active: false }],
        }),
      ],
    });
    const count = () => root.querySelector('[data-test="count-d"]')!.textContent;
    expect(count()).toContain("3 products · 1 unavailable");
    expect(root.querySelector('[data-test="count-root"]')!.textContent).not.toContain(
      "unavailable",
    );
    await openRow(el, "folder:d");
    expect(count()).not.toContain("unavailable");
    const label = root.querySelector('[data-row-key="a"] [data-test="variant-count"]');
    expect(label?.textContent).toContain("1 variant · 1 unavailable");
    expect(table.isExpanded("folder:d")).toBe(true);
  });

  it("shows a neutral Unavailable badge with text", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({ id: "a-on", name: "A", active: true }),
        product({ id: "b-sold-out", name: "B", available: false }),
        product({ id: "c-off", name: "C", active: false }),
      ],
    });
    const badges = (await tableRoot(el)).querySelectorAll<HTMLElement & { tone?: string }>(
      "[data-test=availability-badge]",
    );
    expect(badges.length).toBe(1);
    expect([badges[0]!.localName, badges[0]!.tone]).toEqual(["wt-lozenge", "neutral"]);
    expect(badges[0]!.getAttribute("data-state")).toBe("unavailable");
    expect(badges[0]!.textContent!.trim().length).toBeGreaterThan(0);
  });

  it("puts the Unavailable badge 8 px after the name without lowering the name's line on desktop", async () => {
    await page.viewport(1440, 844);
    const { el, root } = await mountTree({
      view: "list",
      reordering: false,
      categories: [drinks, food],
      products: [
        product({ id: "bread", name: "Bread", categoryId: null }),
        product({ id: "lentils", name: "Lentils", categoryId: null, available: false }),
        product({ id: "olives", name: "Olives", categoryId: null }),
      ],
    });
    el.parentElement!.style.width = "1058px";
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    const nameBox = (key: string) =>
      root
        .querySelector(`tr[data-row-key="${key}"] [part~="product-name"]`)!
        .getBoundingClientRect();
    const rowBox = (key: string) =>
      root.querySelector(`tr[data-row-key="${key}"]`)!.getBoundingClientRect();
    const badge = root
      .querySelector('tr[data-row-key="lentils"] [data-test="availability-badge"]')!
      .getBoundingClientRect();
    expect(Math.abs(badge.left - nameBox("lentils").right - 8)).toBeLessThanOrEqual(0.5);
    for (const plain of ["bread", "olives"]) {
      const offset = (key: string) => nameBox(key).top - rowBox(key).top;
      expect(Math.abs(offset("lentils") - offset(plain)), plain).toBeLessThanOrEqual(0.5);
      expect(Math.abs(rowBox("lentils").height - rowBox(plain).height), plain).toBeLessThanOrEqual(
        0.5,
      );
    }
  });

  it("starts a wrapped Unavailable badge flush under a long name in a narrow desktop column, clear of it", async () => {
    await page.viewport(1440, 844);
    const { el, root, table } = await mountTree({
      view: "tree",
      categories: [],
      products: [
        product({
          id: "stew",
          name: "Lentils stewed slowly with chorizo, black pudding and smoked paprika",
          categoryId: null,
          available: false,
          variants: [
            {
              ...bunVariant,
              id: "bowl",
              name: "Large bowl with extra bread and a side of pickled guindilla peppers",
              available: false,
            },
          ],
        }),
      ],
    });
    el.parentElement!.style.width = "800px";
    await vi.waitFor(() => expect(table.hasAttribute("phone-rows")).toBe(false));
    root.querySelector<HTMLElement>('tr[data-row-key="stew"] .tree-toggle')!.click();
    await table.updateComplete;
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    const badgeIn = (key: string) =>
      root
        .querySelector(`tr[data-row-key="${key}"] [data-test="availability-badge"]`)!
        .getBoundingClientRect();
    const productName = root
      .querySelector('tr[data-row-key="stew"] [part~="product-name"]')!
      .getBoundingClientRect();
    const productBadge = badgeIn("stew");
    expect(Math.abs(productBadge.left - productName.left)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(productBadge.top - productName.bottom - 8)).toBeLessThanOrEqual(0.5);

    const variantWords = document.createRange();
    variantWords.selectNodeContents(
      [...root.querySelector('tr[data-row-key="stew:bowl"] [part~="variant-name"]')!.childNodes]
        .flatMap((node) => [node, ...node.childNodes])
        .find((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.includes("bowl"))!,
    );
    const variantLines = [...variantWords.getClientRects()];
    const variantBadge = badgeIn("stew:bowl");
    expect(variantLines.length).toBeGreaterThan(1);
    expect(
      Math.abs(variantBadge.left - Math.min(...variantLines.map(({ left }) => left))),
    ).toBeLessThanOrEqual(0.5);
    expect(variantBadge.top).toBeGreaterThanOrEqual(
      Math.max(...variantLines.map(({ bottom }) => bottom)),
    );
  });

  it("hides deleted parents and variants and reads each listed variant's own Availability", async () => {
    const removed = { ...bunVariant, id: "large", name: "Large", active: false };
    const soldOut = { ...bunVariant, id: "medium", name: "Medium", available: false };
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({ id: "bun", name: "Bun", active: true, variants: [bunVariant, soldOut, removed] }),
        product({
          id: "roll",
          name: "Roll",
          active: false,
          variants: [{ ...bunVariant, id: "r1" }],
        }),
      ],
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const root = await tableRoot(el);
    root.querySelector<HTMLElement>('tr[data-row-key="bun"] .tree-toggle')!.click();
    await table.updateComplete;
    expect(rowKeys(root)).toEqual(["bun", "bun:small", "bun:medium"]);
    const small = cellUnder(root, "bun:small", t("editor.available"));
    expect(small.querySelector("wt-switch")?.checked).toBe(true);
    const medium = cellUnder(root, "bun:medium", t("editor.available"));
    expect(medium.querySelector("wt-switch")?.checked).toBe(false);
    expect(
      cellUnder(root, "bun:medium", t("product.name"))
        .querySelector("[data-test=availability-badge]")
        ?.getAttribute("data-state"),
    ).toBe("unavailable");

    expect(el.shadowRoot!.querySelector('wt-switch[name="show-archived"]')).toBeNull();
  });

  it("prices a product across its Active variants only, or at its own price when it has none", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({
          id: "wine",
          unitPrice: "4.00",
          variants: [
            { ...bunVariant, id: "w125", name: "125 ml", unitPrice: "4.50" },
            { ...bunVariant, id: "w175", name: "175 ml", unitPrice: "5.50" },
            { ...bunVariant, id: "w250", name: "250 ml", unitPrice: "9.00", active: false },
          ],
        }),
        product({
          id: "beer",
          unitPrice: "3.00",
          variants: [{ ...bunVariant, id: "pint", name: "Pint", unitPrice: "6.00", active: false }],
        }),
      ],
    });
    const root = await tableRoot(el);
    expect(
      cellUnder(root, "wine", t("product.price"))
        .querySelector('[data-test="price"]')!
        .textContent!.trim(),
    ).toBe(`${euros("4,50")}–${euros("5,50")}`);
    expect(
      cellUnder(root, "beer", t("product.price"))
        .querySelector('[data-test="price"]')!
        .textContent!.trim(),
    ).toBe(euros("3,00"));
  });

  // Its name and price differ from its product's, and its three names differ from one another, so a
  // row reading the product's values or the wrong name fails.
  it("shows a variant's own name and effective price", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({
          id: "wine",
          name: "Wine by the glass",
          unitPrice: "4.00",
          takeawayVatRate: "10.00",
          categoryId: "food",
          variants: [
            {
              ...bunVariant,
              id: "w175",
              name: "175 ml",
              customerName: { en: "Large glass of wine", es: "Generous glass of wine" },
              kitchenName: "WINE 175",
              unitPrice: "4.75",
              allergensInherited: true,
              effective: {
                allergens: null,
                unitPrice: "4.75",
                takeawayVatRate: "21.00",
                categoryId: "food",
                courseId: null,
              },
            },
          ],
        }),
      ],
      categories: [
        { id: "food", name: "Food", parentId: null, color: null },
        { id: "drinks", name: "Drinks", parentId: null, color: null },
      ],
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const root = await tableRoot(el);
    await openRow(el, "folder:food");
    root.querySelector<HTMLElement>('tr[data-row-key="wine"] .tree-toggle')!.click();
    await table.updateComplete;
    const cell = (header: string) => cellUnder(root, "wine:w175", header);
    expect(cell(t("product.name")).textContent!.trim()).toBe("175 ml");
    expect(cell(t("product.price")).querySelector('[data-test="price"]')!.textContent!.trim()).toBe(
      euros("4,75"),
    );
  });

  it("notes no eat-in VAT under a variant's price, even where its class differs from its product's", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      takeawayVat: true,
      products: [
        product({
          id: "wine",
          unitPrice: "4.00",
          takeawayVatRate: "10.00",
          variants: [
            {
              ...bunVariant,
              id: "w175",
              name: "175 ml",
              customerName: { en: "Large glass of wine", es: "Generous glass of wine" },
              kitchenName: "WINE 175",
              unitPrice: "4.75",
              allergensInherited: true,
              effective: {
                allergens: null,
                unitPrice: "4.75",
                takeawayVatRate: "21.00",
                categoryId: "category-1",
                courseId: null,
              },
            },
            {
              ...bunVariant,
              id: "w125",
              name: "125 ml",
              customerName: { en: "Small glass of wine", es: "Wine by the glass" },
              kitchenName: "WINE 125",
              unitPrice: null,
            },
          ],
        }),
      ],
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const root = await tableRoot(el);
    root.querySelector<HTMLElement>('tr[data-row-key="wine"] .tree-toggle')!.click();
    await table.updateComplete;
    const note = (rowKey: string) =>
      cellUnder(root, rowKey, t("product.price")).querySelector<HTMLElement>(
        '[data-test="vat-note"]',
      );
    const takeawayNote = (rowKey: string) =>
      cellUnder(root, rowKey, t("product.price")).querySelector<HTMLElement>(
        '[data-test="takeaway-vat-note"]',
      );
    expect(note("wine:w175")).toBeNull();
    expect(note("wine:w125")).toBeNull();
    expect(note("wine")).toBeNull();
    expect(cellUnder(root, "wine:w175", t("product.price")).textContent).not.toContain("General");
    expect(takeawayNote("wine:w175")!.textContent!.trim()).toBe("IVA para llevar: 21 %");
    for (const [rowKey, name] of [
      ["wine:w175", "175 ml"],
      ["wine:w125", "125 ml"],
    ] as const)
      expect(cellUnder(root, rowKey, t("product.name")).textContent!.trim()).toBe(name);
    expect(
      cellUnder(root, "wine:w125", t("product.price"))
        .querySelector('[data-test="price"]')!
        .textContent!.trim(),
    ).toBe(euros("4,00"));
    // Cell markup lives in the table's shadow root, so only ::part reaches it.
    const style = getComputedStyle(takeawayNote("wine:w175")!);
    expect(style.display).toBe("block");
    expect(style.color).not.toBe(
      getComputedStyle(cellUnder(root, "wine:w175", t("product.price"))).color,
    );
  });

  it.each([true, false])(
    "notes a variant's takeaway rate under its price only where it differs from its product's and the region charges it (%s)",
    async (takeawayVat) => {
      const variant = (id: string, takeawayVatRate: string) => ({
        ...bunVariant,
        id,
        name: id,
        effective: {
          allergens: null,
          unitPrice: "4.00",
          takeawayVatRate,
          categoryId: "category-1",
          courseId: null,
        },
      });
      const { el } = await mountWidget<ProductList>("dashboard-product-list", {
        takeawayVat,
        products: [
          product({
            id: "wine",
            unitPrice: "4.00",
            takeawayVatRate: "10.00",
            variants: [
              variant("served", "10.00"),
              variant("away", "0.00"),
              variant("both", "7.50"),
              variant("same", "10.00"),
            ],
          }),
        ],
      });
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      const root = await tableRoot(el);
      root.querySelector<HTMLElement>('tr[data-row-key="wine"] .tree-toggle')!.click();
      await table.updateComplete;
      const notes = (rowKey: string) =>
        [
          ...cellUnder(root, rowKey, t("product.price")).querySelectorAll<HTMLElement>(
            '[part="vat-note"]',
          ),
        ].map((note) => note.textContent!.trim());
      expect(notes("wine:served")).toEqual([]);
      expect(notes("wine:away")).toEqual(takeawayVat ? ["IVA para llevar: 0 %"] : []);
      expect(notes("wine:both")).toEqual(takeawayVat ? ["IVA para llevar: 7,5 %"] : []);
      expect(notes("wine:same")).toEqual([]);
      expect(notes("wine")).toEqual([]);
    },
  );

  // The three-state allergen invariant: null=PENDING, {}=none, {…}=declared. PENDING and none MUST
  // be distinguishable — fourteen blank cells must never silently claim "allergen-free".
  it("renders a PENDING allergen pill when allergens is null", async () => {
    showColumns("allergens");
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [product({ allergens: null })],
    });
    const pill = (await tableRoot(el)).querySelector<HTMLElement>("[data-test=allergen-state]")!;
    expect(pill.getAttribute("data-state")).toBe("pending");
    expect(pill.textContent!.trim().length).toBeGreaterThan(0);
  });

  it("renders a 'none' allergen pill when allergens is an empty map", async () => {
    showColumns("allergens");
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [product({ allergens: {} })],
    });
    const pill = (await tableRoot(el)).querySelector<HTMLElement>("[data-test=allergen-state]")!;
    expect(pill.getAttribute("data-state")).toBe("none");
  });

  it("renders a 'declared' allergen pill when allergens has entries", async () => {
    showColumns("allergens");
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [product({ allergens: { gluten: { kinds: ["wheat" as const] } } })],
    });
    const pill = (await tableRoot(el)).querySelector<HTMLElement>("[data-test=allergen-state]")!;
    expect(pill.getAttribute("data-state")).toBe("declared");
  });

  it("renders each allergen-state pill with its localised name", async () => {
    showColumns("allergens");
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({ id: "p", allergens: null }),
        product({ id: "n", allergens: {} }),
        product({ id: "d", allergens: { milk: {} } }),
      ],
    });
    const pills = (await tableRoot(el)).querySelectorAll<HTMLElement>("[data-test=allergen-state]");
    expect(pills[0]!.textContent!.trim()).toBe(allergenStateName("pending", "es-ES"));
    expect(pills[1]!.textContent!.trim()).toBe(allergenStateName("none", "es-ES"));
    expect(pills[2]!.textContent!.trim()).toBe(allergenStateName("declared", "es-ES"));
  });

  it("distinguishes all three allergen states from one another", async () => {
    showColumns("allergens");
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({ id: "p", allergens: null }),
        product({ id: "n", allergens: {} }),
        product({ id: "d", allergens: { milk: {} } }),
      ],
    });
    const states = Array.from(
      (await tableRoot(el)).querySelectorAll<HTMLElement>("[data-test=allergen-state]"),
      (pill) => pill.getAttribute("data-state"),
    );
    expect(states).toEqual(["pending", "none", "declared"]);
    const pills = (await tableRoot(el)).querySelectorAll<HTMLElement>("[data-test=allergen-state]");
    expect(pills[0]!.textContent).not.toBe(pills[1]!.textContent);
  });

  it("renders a decorative thumbnail served from /media when image is set", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [product({ image: mediaTestReference("abc123.webp"), name: "Staff croquettes" })],
    });
    const img = (await tableRoot(el)).querySelector<HTMLImageElement>("[data-test=thumb] img")!;
    expect(img).not.toBeNull();
    await vi.waitFor(() =>
      expect(img.getAttribute("src")).toBe(
        `/media/renditions/v1/${mediaTestReference("abc123.webp")}/square/7500-2500-200.webp`,
      ),
    );
    // The adjacent strong element already names the product, so repeating it as alt text is noisy.
    expect(img.getAttribute("alt")).toBe("");
    expect(img.loading).toBe("lazy");
    expect(img.parentElement!.getBoundingClientRect().width).toBe(36);
    expect((await tableRoot(el)).querySelector("[data-test=thumb-placeholder]")).toBeNull();
  });

  // The cell markup is parented in wt-data-table's shadow root, so a CSS class in this widget's
  // stylesheet reaches none of it: the thumbnail frame and the badges would render as bare inline
  // spans while every attribute assertion above still passed.
  it("paints the thumbnail frame and the badges through ::part, not a class", async () => {
    showColumns("allergens", "ordering");
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({ image: null, available: false, ordering: "staff_only" }),
        product({ id: "off", name: "Anchovies", active: false }),
      ],
    });

    const root = await tableRoot(el);
    const frame = getComputedStyle(
      root.querySelector<HTMLElement>("[data-test=thumb-placeholder]")!,
    );
    expect(frame.width).not.toBe("auto");
    expect(parseFloat(frame.width)).toBeGreaterThan(0);
    expect(frame.width).toBe(frame.height);
    expect(parseFloat(frame.borderTopWidth)).toBeGreaterThan(0);
    const unavailable = root.querySelector<HTMLElement & { tone?: string }>(
      '[data-test=availability-badge][data-state="unavailable"]',
    )!;
    expect([unavailable.localName, unavailable.tone]).toEqual(["wt-lozenge", "neutral"]);
    const allergens = getComputedStyle(
      root.querySelector<HTMLElement>("[data-test=allergen-state]")!,
    );
    expect(allergens.display).toBe("inline-flex");
    expect(parseFloat(allergens.borderTopWidth)).toBeGreaterThan(0);
    expect(parseFloat(allergens.paddingLeft)).toBeGreaterThan(0);
  });

  it("renders a placeholder (no <img>) when image is null", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [product({ image: null })],
    });
    expect((await tableRoot(el)).querySelector("[data-test=thumb] img")).toBeNull();
    expect((await tableRoot(el)).querySelector("[data-test=thumb-placeholder]")).not.toBeNull();
  });

  it("emits edit-product with the product id when a row's Edit control is clicked", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [product({ id: "prod-42" })],
    });
    const detail = new Promise<{ productId: string }>((resolve) =>
      el.addEventListener("edit-product", (e) => resolve((e as CustomEvent).detail)),
    );
    (await tableRoot(el)).querySelector<HTMLElement>("[data-test=edit-prod-42]")!.click();
    expect((await detail).productId).toBe("prod-42");
  });

  it("emits delete-product with the product id when Delete is clicked", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [product({ id: "prod-42" })],
    });
    const detail = new Promise<{ productId: string }>((resolve) =>
      el.addEventListener("delete-product", (e) => resolve((e as CustomEvent).detail)),
    );
    (await tableRoot(el)).querySelector<HTMLElement>("[data-test=delete-prod-42]")!.click();
    expect((await detail).productId).toBe("prod-42");
  });

  it("emits edit-product as a bubbling, composed event", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [product({ id: "prod-9" })],
    });
    const seen = new Promise<Event>((resolve) => el.addEventListener("edit-product", resolve));
    (await tableRoot(el)).querySelector<HTMLElement>("[data-test=edit-prod-9]")!.click();
    const event = await seen;
    expect(event.bubbles).toBe(true);
    expect(event.composed).toBe(true);
  });

  it("renders no rows for an empty products list", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", { products: [] });
    expect(productRows(await tableRoot(el)).length).toBe(0);
  });

  it.each([
    ["en-GB", "Any ordering"],
    ["es-ES", "Cualquier pedido por separado"],
  ])("names the ordering filter's empty choice (%s)", async (locale, label) => {
    setLocale(locale);
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [product()],
    });
    const select = (await tableRoot(el)).querySelector<WtCombobox>(
      'wt-combobox[data-filter="ordering"]',
    )!;
    expect(select.options[0]).toEqual({ value: "", label });
  });

  const kilo: Unit = {
    staffName: "Staff unit",
    staffAbbreviation: "su",
    id: "kg",
    name: { en: "Kilogram", es: "Kilos" },
    abbreviation: { en: "kg", es: "kg" },
    precision: 3,
  };

  // \s+ also folds the no-break space Spanish writes before the sign.
  it.each([
    { locale: "en-GB", language: "en", each: "€19.00", weighed: "€48.00 / kg" },
    { locale: "es-ES", language: "es", each: "19,00 €", weighed: "48,00 € / kg" },
  ])("names the unit after each price in $locale", async ({ locale, each, weighed }) => {
    setLocale(locale);
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({
          id: "plate",
          unitPrice: "19.00",
          unitId: EACH_UNIT_ID,
          unit: { ...product().unit, id: EACH_UNIT_ID },
        }),
        product({ id: "ham", name: "Sliced ham", unitId: "kg", unit: kilo, unitPrice: "48.00" }),
        product({
          id: "bottle",
          unitId: "bottle",
          unit: { ...kilo, id: "bottle", staffAbbreviation: "portion", abbreviation: {} },
        }),
      ],
    });
    const root = await tableRoot(el);
    const price = (key: string) =>
      cellUnder(root, key, t("product.price")).textContent!.replace(/\s+/g, " ").trim();
    expect(price("plate")).toBe(each);
    expect(price("ham")).toBe(weighed);
    const amountRight = (key: string) =>
      cellUnder(root, key, t("product.price"))
        .querySelector('[data-test="price"]')!
        .getBoundingClientRect().right;
    expect(amountRight("plate")).toBeCloseTo(amountRight("ham"), 0);
    expect(amountRight("bottle")).toBeCloseTo(amountRight("ham"), 0);
    const unitHeight = (key: string) =>
      cellUnder(root, key, t("product.price"))
        .querySelector('[data-test="price-unit"]')!
        .getBoundingClientRect().height;
    expect(unitHeight("bottle")).toBe(unitHeight("ham"));
  });

  it.each([1180, 1440].flatMap((width) => ["en-GB", "es-ES"].map((locale) => ({ width, locale }))))(
    "keeps Price and Available aligned across views at $width px ($locale)",
    async ({ width, locale }) => {
      setLocale(locale);
      await page.viewport(width, 844);
      const ham = product({
        id: "ham",
        name: "Sliced ham",
        categoryId: drinks.id,
        unitId: kilo.id,
        unit: kilo,
        unitPrice: "48.00",
      });
      const { el, root, table } = await mountTree({
        view: "list",
        reordering: false,
        categories: [drinks, food],
        products: [ham, ...treeProducts()],
      });
      el.parentElement!.style.width = width === 1180 ? "848px" : "1058px";
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      const scroll = root.querySelector(".scroll")!;
      const prices = () => {
        const amount = root
          .querySelector('tr[data-row-key="ham"] [data-test="price"]')!
          .getBoundingClientRect();
        const unit = root
          .querySelector('tr[data-row-key="ham"] [data-test="price-unit"]')!
          .getBoundingClientRect();
        const headingText = document.createRange();
        headingText.selectNodeContents(root.querySelector('[part~="column-heading-price"]')!);
        const label = headingText.getBoundingClientRect();
        const available = cellUnder(root, "ham", t("editor.available")).getBoundingClientRect();
        expect.soft(label.right).toBeCloseTo(amount.right, 0);
        expect.soft(unit.left).toBeGreaterThan(amount.right);
        expect.soft(unit.top).toBeLessThan(amount.bottom);
        expect.soft(scroll.scrollWidth).toBe(scroll.clientWidth);
        return { price: amount.right, available: available.left };
      };
      const list = prices();
      el.view = "tree";
      await el.updateComplete;
      await table.updateComplete;
      await openRow(el, "folder:d");
      const tree = prices();
      expect.soft(tree.price).toBeCloseTo(list.price, 0);
      expect.soft(tree.available).toBeCloseTo(list.available, 0);
    },
  );

  it.each(["en-GB", "es-ES"])(
    "keeps ordinary Products Tree text on one line at 390 px (%s)",
    async (locale) => {
      setLocale(locale);
      await page.viewport(390, 844);
      const variants = [
        { ...bunVariant, id: "single", name: "Single coffee", unitPrice: "1.40" },
        { ...bunVariant, id: "double", name: "Double coffee", available: false, unitPrice: "2.10" },
      ];
      const { el, root, table } = await mountTree({
        view: "tree",
        reordering: false,
        categories: [
          { ...drinks, name: "Charcuterie" },
          { ...food, name: "Oil" },
        ],
        products: [
          product({ id: "oil", name: "Olive oil", categoryId: "f", available: false }),
          product({
            id: "ham",
            name: "Cabrales",
            categoryId: "d",
            unitId: kilo.id,
            unit: kilo,
            unitPrice: "7.20",
            available: false,
          }),
          product({
            id: "coffee",
            name: "House coffee",
            categoryId: "d",
            unitId: EACH_UNIT_ID,
            variants,
          }),
        ],
      });
      el.parentElement!.style.width = "374px";
      await vi.waitFor(() => expect(table.hasAttribute("narrow")).toBe(true));
      const row = (key: string) => root.querySelector(`tr[data-row-key="${key}"]`)!;
      const count = (key: string) => row(key).querySelector('[part="phone-row-disclosure"]')!;
      const closed = count("folder:d").querySelector('[part="unavailable-count"]')!;
      expect(closed.textContent?.trim()).toBe(
        `· ${locale === "en-GB" ? "2 unavailable" : "2 no disponibles"}`,
      );
      const probe = row(ROOT_KEY).appendChild(document.createElement("span"));
      probe.style.color = "var(--wt-color-danger)";
      const danger = getComputedStyle(probe).color;
      probe.remove();
      expect(getComputedStyle(closed).color).toBe(danger);
      await openRow(el, "folder:d");
      await openRow(el, "coffee");
      for (const key of ["coffee", "coffee:single", "coffee:double"]) {
        const name = row(key).querySelector('strong, [part="phone-variant-name"]')!;
        const text = document.createRange();
        text.selectNodeContents(name);
        expect(text.getClientRects().length, key).toBe(1);
      }
      const suffix = count("coffee").querySelector('[part="unavailable-total"]')!;
      expect(getComputedStyle(suffix).color).toBe(danger);
      expect(getComputedStyle(branchButton(row("coffee"))).color).not.toBe(danger);
      const unavailable = document.createRange();
      unavailable.selectNodeContents(suffix);
      expect(unavailable.getClientRects()).toHaveLength(1);
      const countRange = document.createRange();
      countRange.selectNodeContents(count("coffee").querySelector("wt-button")!);
      expect(countRange.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        row("coffee").querySelector('[data-test="price"]')!.getBoundingClientRect().bottom,
      );
      const price = row("ham").querySelector('[data-test="price"]')!.getBoundingClientRect();
      const unit = row("ham").querySelector('[data-test="price-unit"]')!.getBoundingClientRect();
      expect(unit.left).toBeGreaterThan(price.right);
      const scroll = root.querySelector(".scroll")!;
      expect(scroll.scrollWidth).toBe(scroll.clientWidth);
      el.selecting = true;
      el.reordering = true;
      await el.updateComplete;
      await table.updateComplete;
      expectRowMenusOnScreen(table, 7, 'wt-row-actions[data-test^="actions-"]', false);
      const check = row("coffee").querySelector('td.select input[type="checkbox"]')!;
      const box = check.getBoundingClientRect();
      expect(root.elementFromPoint(box.right - 0.5, box.top + box.height / 2)).toBe(check);
    },
  );

  it.each(["en-GB", "es-ES"])(
    "fits a wide price range and unit in the phone row (%s)",
    async (locale) => {
      setLocale(locale);
      await page.viewport(390, 844);
      const { el, root, table } = await mountTree({
        view: "list",
        reordering: false,
        products: [
          product({
            id: "ham",
            name: "Cured ham",
            unitId: kilo.id,
            unit: kilo,
            variants: [
              { ...bunVariant, id: "small", unitPrice: "599.50" },
              { ...bunVariant, id: "large", unitPrice: "799.50" },
            ],
          }),
        ],
      });
      el.parentElement!.style.width = "296px";
      await vi.waitFor(() => expect(table.hasAttribute("narrow")).toBe(true));
      const cell = root.querySelector('tr[data-row-key="ham"] [part="phone-row-end"]')!;
      const amount = cell.querySelector('[data-test="price"]')!;
      const unit = cell.querySelector('[data-test="price-unit"]')!;
      const amountText = [...amount.childNodes].find((node) => node.nodeType === Node.TEXT_NODE)!;
      const dash = amountText.textContent!.indexOf("–");
      const first = document.createRange();
      first.setStart(amountText, 0);
      first.setEnd(amountText, dash + 1);
      const second = document.createRange();
      second.setStart(amountText, dash + 1);
      second.setEnd(amountText, amountText.textContent!.length);
      const unitText = document.createRange();
      unitText.selectNodeContents(unit);
      expect(first.getClientRects()).toHaveLength(1);
      expect(second.getClientRects()).toHaveLength(1);
      expect(unitText.getClientRects()).toHaveLength(1);
      const lastAmount = second.getBoundingClientRect();
      const unitBounds = unitText.getBoundingClientRect();
      expect(lastAmount.top).toBeGreaterThanOrEqual(first.getBoundingClientRect().bottom);
      if (unitBounds.top < lastAmount.bottom)
        expect(lastAmount.right).toBeLessThan(unitBounds.left);
      for (const text of [first, second, unitText]) {
        expect(text.getBoundingClientRect().left).toBeGreaterThanOrEqual(
          cell.getBoundingClientRect().left,
        );
        expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(
          cell.getBoundingClientRect().right,
        );
      }
    },
  );

  it.each([1440, 390])(
    "keeps a short Spanish price range clear of its unit at %i px",
    async (width) => {
      setLocale("es-ES");
      await page.viewport(width, 844);
      const { el, root, table } = await mountTree({
        reordering: false,
        products: [
          product({
            id: "ham",
            name: "Cured ham",
            unitId: kilo.id,
            unit: kilo,
            variants: [
              { ...bunVariant, id: "small", unitPrice: "4.00" },
              { ...bunVariant, id: "large", unitPrice: "7.50" },
            ],
          }),
        ],
      });
      el.parentElement!.style.width = `${width - 16}px`;
      await vi.waitFor(() => expect(table.hasAttribute("narrow")).toBe(width === 390));
      const cell = root.querySelector('tr[data-row-key="ham"]')!;
      const price = document.createRange();
      price.selectNodeContents(cell.querySelector('[data-test="price"]')!);
      const measure = document.createRange();
      measure.selectNodeContents(cell.querySelector('[data-test="price-unit"]')!);
      const unit = measure.getBoundingClientRect();
      const lines = [...price.getClientRects()];
      expect(lines).not.toHaveLength(0);
      for (const line of lines) {
        if (line.bottom > unit.top && line.top < unit.bottom) {
          expect(line.right, "the figures stop before the unit on the same line").toBeLessThan(
            unit.left,
          );
        }
      }
      const lastLine = lines.at(-1)!;
      expect(unit.bottom, "the unit follows the last amount").toBeGreaterThan(lastLine.top);
      expect(lines).toHaveLength(1);
    },
  );

  it("keeps the availability badge padded outside phone rows", async () => {
    const { el, root, table } = await mountTree({
      view: "tree",
      products: [product({ id: "ham", name: "Cabrales", available: false })],
    });
    el.parentElement!.style.width = "800px";
    await vi.waitFor(() => expect(table.hasAttribute("phone-rows")).toBe(false));
    const label = root.querySelector('[data-test="availability-badge"]')!;
    expect(
      parseFloat(getComputedStyle(label.shadowRoot!.querySelector("span")!).paddingLeft),
    ).toBeGreaterThan(0);
  });

  it("shows a red Unavailable badge in the wide List", async () => {
    const { root } = await mountTree({
      view: "list",
      products: [product({ id: "ham", name: "Cabrales", available: false })],
    });
    const label = root.querySelector<HTMLElementTagNameMap["wt-lozenge"]>(
      "wt-lozenge[data-state=unavailable]",
    )!;
    expect(label.tone).toBe("danger");
  });

  it("draws the availability badge as plain text on a phone", async () => {
    await page.viewport(390, 844);
    const { el, root, table } = await mountTree({
      view: "list",
      products: [product({ id: "ham", name: "Cabrales", available: false })],
    });
    el.parentElement!.style.width = "374px";
    await vi.waitFor(() => expect(table.hasAttribute("phone-rows")).toBe(true));
    const label = root.querySelector<HTMLElement & { tone?: string }>(
      '[data-test="availability-badge"]',
    )!;
    expect([label.localName, label.tone]).toEqual(["wt-lozenge", "danger"]);
    const words = getComputedStyle(label.shadowRoot!.querySelector("span")!);
    expect([words.paddingLeft, words.paddingTop, words.borderTopWidth]).toEqual([
      "0px",
      "0px",
      "0px",
    ]);
  });

  it("names a stored unit with no translated abbreviation by its staff abbreviation, and a variant by its product's unit", async () => {
    const tray: Unit = {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: "tray",
      name: { es: "bandeja" },
      abbreviation: {},
      precision: 0,
    };
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [product({ id: "bun", unitId: "tray", unit: tray, variants: [bunVariant] })],
    });
    const root = await tableRoot(el);
    root.querySelector<HTMLElement>('tr[data-row-key="bun"] .tree-toggle')!.click();
    await el.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
    const unit = (key: string) =>
      cellUnder(root, key, t("product.price"))
        .querySelector('[data-test="price-unit"]')!
        .textContent!.trim();
    expect(unit("bun")).toBe("/ su");
    expect(unit("bun:small")).toBe("/ su");
  });

  it("names a measured unit after its price from the product's own unit", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [product({ id: "ham", unitId: "kg", unit: kilo, unitPrice: "48.00" })],
    });
    const unit = cellUnder(await tableRoot(el), "ham", t("product.price"))
      .querySelector('[data-test="price-unit"]')!
      .textContent!.trim();
    expect(unit).toBe("/ kg");
  });

  it("omits a product's Each suffix and keeps its price aligned by the unit's identity", async () => {
    const each: Unit = {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: EACH_UNIT_ID,
      name: { en: "Each" },
      abbreviation: { en: "ea" },
      precision: 0,
    };
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [product({ id: "plate", unitId: EACH_UNIT_ID, unit: each })],
    });
    const price = cellUnder(await tableRoot(el), "plate", t("product.price"));
    expect(price.querySelector('[data-test="price"]')?.textContent?.trim()).toBeTruthy();
    expect(price.querySelector('[data-test="price-unit"]')).toBeNull();
  });

  it("draws the unit quietly, in the muted colour and the small size", async () => {
    const { el, host } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [product()],
    });
    host.style.setProperty("--wt-color-text-muted", "rgb(1, 2, 3)");
    host.style.setProperty("--wt-font-size-sm", "11px");
    const unit = (await tableRoot(el)).querySelector<HTMLElement>('[data-test="price-unit"]')!;
    expect(unit.getAttribute("part")).toBe("price-unit");
    expect(getComputedStyle(unit).color).toBe("rgb(1, 2, 3)");
    expect(getComputedStyle(unit).fontSize).toBe("11px");
  });
});

it("drags a product outside the selection alone and never offers a variant as a drag source", async () => {
  const { el } = await mountWidget<ProductList>("dashboard-product-list", {
    products: [product({ id: "bun", variants: [bunVariant] })],
    selecting: true,
    selected: ["folder:other"],
  });
  const root = await tableRoot(el);
  const cell = root.querySelector<HTMLElement>('[part~="product-cell"]')!;
  const offered: string[][] = [];
  el.addEventListener("drag-items", (event) =>
    offered.push((event as CustomEvent<{ keys: string[] }>).detail.keys),
  );
  const start = cell.getBoundingClientRect();
  cell.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      composed: true,
      pointerId: 1,
      clientX: start.x + 8,
      clientY: start.y + 8,
    }),
  );
  cell.dispatchEvent(
    new PointerEvent("pointermove", {
      bubbles: true,
      composed: true,
      pointerId: 1,
      clientX: start.x + 8,
      clientY: start.y + 20,
    }),
  );
  expect(offered).toEqual([["bun"]]);
  cell.dispatchEvent(
    new PointerEvent("pointercancel", { bubbles: true, composed: true, pointerId: 1 }),
  );
  root.querySelector<HTMLElement>('tr[data-row-key="bun"] .tree-toggle')!.click();
  const variant = (await tableRoot(el)).querySelector('tr[data-row-key="bun:small"]')!;
  expect(variant).not.toBeNull();
  const variantName = variant.querySelector('[part~="variant-name"]')!;
  variantName.dispatchEvent(
    new PointerEvent("pointerdown", { bubbles: true, composed: true, pointerId: 2 }),
  );
  variantName.dispatchEvent(
    new PointerEvent("pointermove", { bubbles: true, composed: true, pointerId: 2, clientY: 20 }),
  );
  expect(offered.filter((keys) => keys.length)).toEqual([["bun"]]);
});

it("ignores a right-button press on a product name", async () => {
  const { el } = await mountWidget<ProductList>("dashboard-product-list", {
    products: [product({ id: "bun" })],
  });
  const cell = (await tableRoot(el)).querySelector<HTMLElement>('[part~="product-cell"]')!;
  const offered: string[][] = [];
  el.addEventListener("drag-items", (event) =>
    offered.push((event as CustomEvent<{ keys: string[] }>).detail.keys),
  );
  cell.dispatchEvent(
    new PointerEvent("pointerdown", { bubbles: true, composed: true, pointerId: 8, button: 2 }),
  );
  cell.dispatchEvent(
    new PointerEvent("pointermove", { bubbles: true, composed: true, pointerId: 8, clientY: 40 }),
  );
  expect(offered.filter((keys) => keys.length)).toEqual([]);
  expect(cell.closest("tr")!.part.contains("dragging")).toBe(false);
});

it("ignores a Control-click on a product name, a Mac's context-menu click", async () => {
  const { el } = await mountWidget<ProductList>("dashboard-product-list", {
    products: [product({ id: "bun" })],
  });
  const cell = (await tableRoot(el)).querySelector<HTMLElement>('[part~="product-cell"]')!;
  const offered: string[][] = [];
  el.addEventListener("drag-items", (event) =>
    offered.push((event as CustomEvent<{ keys: string[] }>).detail.keys),
  );
  cell.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      composed: true,
      pointerId: 9,
      pointerType: "mouse",
      button: 0,
      buttons: 1,
      ctrlKey: true,
    }),
  );
  cell.dispatchEvent(
    new PointerEvent("pointermove", { bubbles: true, composed: true, pointerId: 9, clientY: 40 }),
  );
  expect(offered.filter((keys) => keys.length)).toEqual([]);
  expect(cell.closest("tr")!.part.contains("dragging")).toBe(false);
  document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 9 }));
});

it("only the grip starts a drag inside a product's selection cell", async () => {
  const { el, root } = await mountTree({
    selecting: true,
    products: [product({ id: "bun", categoryId: null })],
  });
  const input = root.querySelector('[data-test="select-bun"]')!;
  const cell = input.closest("td")!;
  const grip = cell.querySelector(".drag-grip")!;
  const offered = vi.fn();
  el.addEventListener("drag-items", offered);
  const { left, top } = cell.getBoundingClientRect();
  const padding = root.elementFromPoint(left + 3, top + 3)!;
  for (const target of [padding, grip]) {
    const at = target === padding ? { x: left + 3, y: top + 3 } : target.getBoundingClientRect();
    const init = {
      bubbles: true,
      composed: true,
      pointerType: "mouse",
      pointerId: 3,
      buttons: 1,
      clientX: at.x + (target === grip ? 4 : 0),
      clientY: at.y + (target === grip ? 4 : 0),
    };
    target.dispatchEvent(new PointerEvent("pointerdown", init));
    try {
      target.dispatchEvent(
        new PointerEvent("pointermove", { ...init, clientY: init.clientY + 12 }),
      );
      expect(offered).toHaveBeenCalledTimes(target === grip ? 1 : 0);
    } finally {
      target.dispatchEvent(new PointerEvent("pointercancel", init));
    }
  }
});

it("does not start the browser's native image drag from a product thumbnail", async () => {
  const { el } = await mountWidget<ProductList>("dashboard-product-list", {
    products: [product({ id: "pictured", image: mediaTestReference("abc123.webp") })],
  });
  const image = (await tableRoot(el)).querySelector<HTMLImageElement>('img[part="thumbnail"]')!;
  expect(image.draggable).toBe(false);
});

it("keeps touch scrolling on the name cell and starts a drag from its grip", async () => {
  const { el } = await mountWidget<ProductList>("dashboard-product-list", {
    products: [product({ id: "bun" })],
  });
  const cell = (await tableRoot(el)).querySelector<HTMLElement>('[part~="product-cell"]')!;
  const offered: string[][] = [];
  el.addEventListener("drag-items", (event) =>
    offered.push((event as CustomEvent<{ keys: string[] }>).detail.keys),
  );
  expect(getComputedStyle(cell).touchAction).toBe("auto");
  const grip = cell.closest("tr")!.querySelector<HTMLElement>(".drag-grip")!;
  expect(getComputedStyle(grip).touchAction).toBe("none");
  cell.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      composed: true,
      pointerType: "touch",
      pointerId: 3,
      isPrimary: true,
    }),
  );
  cell.dispatchEvent(
    new PointerEvent("pointermove", {
      bubbles: true,
      composed: true,
      pointerType: "touch",
      pointerId: 3,
      isPrimary: true,
      clientY: 30,
    }),
  );
  cell.dispatchEvent(
    new PointerEvent("pointerup", {
      bubbles: true,
      composed: true,
      pointerType: "touch",
      pointerId: 3,
      isPrimary: true,
    }),
  );
  expect(offered.filter((keys) => keys.length)).toEqual([]);
  grip.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      composed: true,
      pointerType: "touch",
      pointerId: 4,
      isPrimary: true,
    }),
  );
  grip.dispatchEvent(
    new PointerEvent("pointermove", {
      bubbles: true,
      composed: true,
      pointerType: "touch",
      pointerId: 4,
      isPrimary: true,
      clientY: 30,
    }),
  );
  expect(offered.filter((keys) => keys.length)).toEqual([["bun"]]);
  grip.dispatchEvent(
    new PointerEvent("pointercancel", {
      bubbles: true,
      composed: true,
      pointerType: "touch",
      pointerId: 4,
      isPrimary: true,
    }),
  );
});

describe("the product list at phone width", () => {
  it("summarises a priced product with its category and variants in the shared phone row", async () => {
    await page.viewport(390, 844);
    const { el, root, table } = await mountTree({
      view: "list",
      products: [
        product({
          id: "ham",
          name: "Cured ham",
          categoryId: "d",
          unitId: "kg",
          unit: {
            id: "kg",
            name: { es: "Kilos" },
            abbreviation: { es: "kg" },
            staffName: "Kilogram",
            staffAbbreviation: "kg",
            precision: 3,
          },
          variants: [
            bunVariant,
            { ...bunVariant, id: "large", unitPrice: "2.00", available: false },
          ],
        }),
        product({ id: "tea", name: "Tea", categoryId: "d", available: false }),
      ],
    });
    const row = root.querySelector('tr[data-row-key="ham"]')!;
    expect(row.querySelector('[part="phone-row-title"]')?.textContent).toBe("Cured ham");
    expect(row.querySelector('[part="phone-row-end"]')?.textContent).toContain("/ kg");
    expect(row.querySelector('[part="phone-row-end"]')?.textContent).toContain(euros("2,00"));
    expect(row.querySelector('[part="phone-row-detail"]')?.textContent).toContain("Drinks");
    const toggle = row.querySelector<HTMLElement>('[part="phone-row-toggle"]');
    expect(toggle).not.toBeNull();
    expect(toggle!.textContent?.trim()).toBe(t("product.variant_count").replace("{count}", "2"));
    expect(toggle!.parentElement?.textContent?.replace(/\s+/g, " ").trim()).toBe(
      `${t("product.variant_count").replace("{count}", "2")} · ${t("product.unavailable_count_one").replace("{count}", "1")}`,
    );
    const button = toggle!.shadowRoot!.querySelector("button")!;
    const hit = button.getBoundingClientRect();
    expect(hit.width).toBeGreaterThanOrEqual(44);
    expect(hit.height).toBeGreaterThanOrEqual(44);
    expect(root.elementFromPoint(hit.left + hit.width / 2, hit.top + 39)).toBe(toggle);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(row.querySelector(".tree-toggle")).toBeNull();
    const name = row.querySelector('[part="phone-row-title"]')!.getBoundingClientRect();
    const countText = document.createRange();
    countText.selectNode(
      [...toggle!.childNodes].find(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
      )!,
    );
    const rowBounds = row.getBoundingClientRect();
    expect(hit.bottom).toBeLessThanOrEqual(rowBounds.bottom);
    expect
      .soft(rowBounds.bottom - countText.getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(name.top - rowBounds.top);
    const detail = row.querySelector('[part="phone-row-detail"]')!.getBoundingClientRect();
    expect(detail.top).toBeGreaterThanOrEqual(name.bottom);
    const teaTitle = root.querySelector('tr[data-row-key="tea"] [part="phone-row-title"]')!;
    const teaTitleBox = teaTitle.getBoundingClientRect();
    const teaLine = teaTitle.parentElement!;
    const teaInset = parseFloat(getComputedStyle(teaLine).paddingInlineStart);
    const teaRow = teaTitle.closest("tr")!;
    const teaCell = teaTitle.closest("td")!.getBoundingClientRect();
    expect(teaTitleBox.left - teaCell.left).toBeCloseTo(teaInset, 0);
    expect(teaTitleBox.left).toBeCloseTo(name.left, 0);
    expect(toggle!.getBoundingClientRect().left).toBeCloseTo(name.left, 0);
    expect(toggle!.getBoundingClientRect().top).toBeGreaterThanOrEqual(detail.bottom);
    const teaDetail = teaRow.querySelector('[part="phone-row-detail"]')!;
    expect(teaDetail.textContent?.trim()).toBe(`Drinks\u00a0· ${t("product.unavailable_badge")}`);
    const status = teaDetail.querySelector("wt-lozenge")!;
    expect(status.tone).toBe("danger");
    const teaBounds = teaRow.getBoundingClientRect();
    const topGap = teaTitleBox.top - teaBounds.top;
    const bottomGap = teaBounds.bottom - teaDetail.getBoundingClientRect().bottom;
    const regularPadding = parseFloat(getComputedStyle(teaRow).getPropertyValue("--wt-space-3"));
    expect(Math.min(topGap, bottomGap)).toBeGreaterThanOrEqual(regularPadding);
    expect(Math.abs(topGap - bottomGap)).toBeLessThanOrEqual(3);
    const end = row.querySelector('[part="phone-row-end"]')!;
    const actions = row.querySelector('td[data-pinned="end"]')!.getBoundingClientRect();
    const rowInset = parseFloat(getComputedStyle(end.parentElement!).paddingInlineEnd);
    expect(actions.left - end.getBoundingClientRect().right).toBeCloseTo(rowInset, 0);
    expect(row.querySelector("wt-switch")).toBeNull();
    expect(row.querySelector("wt-row-actions")).toBeVisible();

    const edit = vi.fn();
    el.addEventListener("edit-product", edit);
    await userEvent.click(button);
    await table.updateComplete;
    expect(edit).not.toHaveBeenCalled();
    expect(button.getAttribute("aria-expanded")).toBe("true");
    const variant = root.querySelector('tr[data-row-key="ham:small"]')!;
    const variantTitle = document.createRange();
    const title = variant.querySelector('[part="phone-row-title"]')!;
    variantTitle.selectNodeContents(title.firstElementChild ?? title);
    expect(variantTitle.getBoundingClientRect().left).toBeGreaterThan(name.left);
    expect(variant.querySelector('[part="phone-row-detail"]')).toBeNull();
    const unavailableVariant = root.querySelector('tr[data-row-key="ham:large"]')!;
    variantTitle.selectNodeContents(
      unavailableVariant.querySelector('[part="phone-variant-name"]')!,
    );
    const unavailableText = document.createRange();
    unavailableText.selectNodeContents(unavailableVariant.querySelector("wt-lozenge")!);
    expect
      .soft(unavailableText.getBoundingClientRect().left)
      .toBeCloseTo(variantTitle.getBoundingClientRect().left, 0);
    await userEvent.keyboard("{Enter}");
    await table.updateComplete;
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(root.querySelector('tr[data-row-key="ham:small"]')).toBeNull();
    await userEvent.keyboard("{ArrowRight}");
    await table.updateComplete;
    expect(button.getAttribute("aria-expanded")).toBe("true");
    row.querySelector<HTMLAnchorElement>(".row-activate")!.click();
    expect(edit).toHaveBeenCalledOnce();
  });

  it.each([
    [390, true, true, true],
    [700, true, true, false],
    [800, false, true, false],
    [1280, false, false, false],
  ])("draws its %i px layout from the first frame", async (width, phone, compact, narrow) => {
    const previous = [window.innerWidth, window.innerHeight] as const;
    try {
      await page.viewport(width, 844);
      const { host } = await mountWidget<HTMLElement>("div", {});
      const el = document.createElement("dashboard-product-list") as ProductList;
      el.products = treeProducts();
      const layout = () => {
        const table = el.shadowRoot!.querySelector("wt-data-table")!;
        return {
          phone: table.hasAttribute("phone-rows"),
          compact: table.hasAttribute("data-compact-products"),
          narrow: table.hasAttribute("narrow"),
        };
      };
      const firstFrame = new Promise<ReturnType<typeof layout>>((resolve) =>
        requestAnimationFrame(() => resolve(layout())),
      );
      host.append(el);
      expect(await el.updateComplete, "nothing changed while the first update ran").toBe(true);
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      await table.updateComplete;
      expect(await firstFrame).toEqual({ phone, compact, narrow });
      for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
      expect(layout()).toEqual({ phone, compact, narrow });
    } finally {
      await page.viewport(...previous);
    }
  });

  // A long unbroken product name, which the phone layout wraps rather than widening the table.
  const phoneProducts = () => [
    product({ id: "a" }),
    product({ id: "b", name: "Homemade-croquettes-with-cured-ham-and-blue-country-cheese" }),
  ];
  it.each(["en-GB", "es-ES"])(
    "keeps every product row's menu on screen and uncovered at 390 px, with a long name wrapped inside the table's width (%s)",
    async (locale) => {
      const width = window.innerWidth,
        height = window.innerHeight;
      const before = currentLocale();
      try {
        setLocale(locale);
        await page.viewport(390, 844);
        expect(window.innerWidth).toBe(390);
        const { el } = await mountWidget<ProductList>("dashboard-product-list", {
          products: phoneProducts(),
        });
        await tableRoot(el);
        const table = el.shadowRoot!.querySelector("wt-data-table")!;
        await vi.waitFor(() => expect(table.hasAttribute("phone-rows")).toBe(true));
        expect(table.hasAttribute("narrow")).toBe(true);
        const scroll = table.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
        expect(scroll.scrollWidth).toBe(scroll.clientWidth);
        expectRowMenusOnScreen(table, 3, 'wt-row-actions[data-test^="actions-"]', false);
      } finally {
        setLocale(before);
        await page.viewport(width, height);
      }
    },
  );

  it.each(["en-GB", "es-ES"])(
    "keeps every product row's menu on screen and uncovered at 390 px when optional columns are saved (%s)",
    async (locale) => {
      const width = window.innerWidth,
        height = window.innerHeight;
      const before = currentLocale();
      try {
        setLocale(locale);
        showColumns("course", "modifiers", "ordering", "allergens", "dietary");
        await page.viewport(390, 844);
        expect(window.innerWidth).toBe(390);
        const { el } = await mountWidget<ProductList>("dashboard-product-list", {
          products: phoneProducts(),
        });
        await tableRoot(el);
        const table = el.shadowRoot!.querySelector("wt-data-table")!;
        await vi.waitFor(() => expect(table.hasAttribute("phone-rows")).toBe(true));
        expectRowMenusOnScreen(table, 3, 'wt-row-actions[data-test^="actions-"]', false);
      } finally {
        setLocale(before);
        await page.viewport(width, height);
      }
    },
  );

  it.each(
    ["en-GB", "es-ES"].flatMap((locale) =>
      ["category.name_taken", "category.invalid"].flatMap((code) =>
        ["f", "b"].map((categoryId) => ({ locale, code, categoryId })),
      ),
    ),
  )(
    "shows a rename's whole refusal beside the pinned actions at 390 px without scrolling ($locale, $code, $categoryId)",
    async ({ locale, code, categoryId }) => {
      const width = window.innerWidth,
        height = window.innerHeight;
      const before = currentLocale();
      try {
        setLocale(locale);
        await page.viewport(390, 844);
        const { el, root } = await mountTree();
        el.nameDraft = { kind: "rename", categoryId };
        el.nameError = codeMessage(code);
        await el.updateComplete;
        await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
        const row = root.querySelector<HTMLElement>(`tr[data-row-key="folder:${categoryId}"]`)!;
        const box = row.querySelector<HTMLElementTagNameMap["wt-input"]>(
          'wt-input[name="category-name"]',
        )!;
        await box.updateComplete;
        for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
        const scroll = root.querySelector<HTMLElement>(".scroll")!;
        expect(scroll.scrollLeft).toBe(0);
        const actions = row.querySelector<HTMLElement>('td[data-pinned="end"]')!;
        const error = box.shadowRoot!.querySelector<HTMLElement>("[data-error]")!;
        expect(error.textContent).toBe(codeMessage(code));
        for (const part of [box.shadowRoot!.querySelector<HTMLElement>("input")!, error]) {
          const rect = part.getBoundingClientRect();
          expect(rect.left).toBeGreaterThanOrEqual(scroll.getBoundingClientRect().left);
          expect(rect.right).toBeLessThanOrEqual(actions.getBoundingClientRect().left);
        }
        expect(error.scrollWidth).toBeLessThanOrEqual(error.clientWidth);
      } finally {
        setLocale(before);
        await page.viewport(width, height);
      }
    },
  );

  /** Runs `body` in `locale` on a phone `width` px wide, restoring both afterwards. */
  async function onPhone(locale: string, width: number, body: () => Promise<void>) {
    const restore = {
      width: window.innerWidth,
      height: window.innerHeight,
      locale: currentLocale(),
    };
    try {
      setLocale(locale);
      await page.viewport(width, 844);
      await body();
    } finally {
      setLocale(restore.locale);
      await page.viewport(restore.width, restore.height);
    }
  }

  it("opens phone Tree branches only from their counts and keeps variant actions", async () => {
    await onPhone("en-GB", 390, async () => {
      const { el, table, root } = await mountTree({
        reordering: false,
        products: [product({ id: "bun", name: "Bun", categoryId: "d", variants: [bunVariant] })],
      });
      const row = (key: string) => root.querySelector(`tr[data-row-key="${key}"]`)!;
      const count = (key: string) => branchButton(row(key));
      expect(count(ROOT_KEY)).toHaveAttribute("aria-expanded", "true");
      await userEvent.click(count(ROOT_KEY));
      await table.updateComplete;
      expect(row("folder:d")).toBeNull();
      await userEvent.keyboard("{Enter}");
      await table.updateComplete;
      expect(count(ROOT_KEY)).toHaveAttribute("aria-expanded", "true");
      await userEvent.click(row("folder:d").querySelector('[part="phone-row-title"]')!);
      expect(count("folder:d")).toHaveAttribute("aria-expanded", "false");
      expect(row("bun")).toBeNull();
      expect(count("folder:f")).toBeNull();
      expect(
        row("folder:f").querySelector('[part="phone-row-disclosure"]')?.textContent?.trim(),
      ).toBe(counted(0, 0));

      await openRow(el, "folder:d");
      expect(count("folder:d")).toHaveAttribute("aria-expanded", "true");
      const category = row("folder:d");
      const categoryMenu = category.querySelector("wt-row-actions")!;
      const background = () => getComputedStyle(category).backgroundColor;
      const resting = background();
      await userEvent.click(categoryMenu.shadowRoot!.querySelector('button[part="trigger"]')!);
      await expect.poll(background).not.toBe(resting);
      expect(getComputedStyle(categoryMenu.closest("td")!).backgroundColor).toBe(background());
      categoryMenu.hide();
      await expect.poll(background).toBe(resting);
      await openRow(el, "bun");
      expect(count("bun")).toHaveAttribute("aria-expanded", "true");
      const variant = row("bun:small");
      expect(variant.querySelector("a.row-activate")).toHaveAttribute(
        "href",
        "/products/product/small",
      );
      const actions = variant.querySelector("wt-row-actions")!;
      const availability = [...actions.querySelectorAll("wt-button")].find(
        (button) => button.textContent?.trim() === t("product.mark_unavailable"),
      )!;
      const changes: unknown[] = [];
      el.addEventListener("change-availability", (event) =>
        changes.push((event as CustomEvent).detail),
      );
      await userEvent.click(
        actions.shadowRoot!.querySelector<HTMLButtonElement>("button[part=trigger]")!,
      );
      await userEvent.click(availability);
      expect(changes).toEqual([{ id: "small", name: `Bun, ${bunVariant.name}`, available: false }]);
    });
  });

  async function mountBoundedTree() {
    const tree = await mountTree();
    const host = tree.el.parentElement!;
    host.style.display = "flex";
    host.style.flexDirection = "column";
    host.style.setProperty("--wt-table-max", "600px");
    await new Promise(requestAnimationFrame);
    return tree;
  }

  async function openWithRefusal(el: ProductList, draft: NonNullable<ProductList["nameDraft"]>) {
    el.nameDraft = draft;
    el.nameError = codeMessage("category.name_taken");
    await el.updateComplete;
    await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
  }

  /** The open name box's input and refusal, against the scroller's start and the row's pinned cell. */
  async function nameBoxEdges(root: ShadowRoot) {
    for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
    const box = root.querySelector<HTMLElementTagNameMap["wt-input"]>(
      'wt-input[name="category-name"]',
    )!;
    const actions = box.closest("tr")!.querySelector<HTMLElement>('td[data-pinned="end"]')!;
    const span = (part: Element) => {
      const { left, right } = part.getBoundingClientRect();
      return { left, right };
    };
    return {
      input: span(box.shadowRoot!.querySelector("input")!),
      error: span(box.shadowRoot!.querySelector("[data-error]")!),
      start: root.querySelector(".scroll")!.getBoundingClientRect().left,
      pinned: actions.getBoundingClientRect().left,
    };
  }

  function expectInView(edges: Awaited<ReturnType<typeof nameBoxEdges>>) {
    for (const part of [edges.input, edges.error]) {
      expect(part.left).toBeGreaterThanOrEqual(edges.start);
      expect(part.right).toBeLessThanOrEqual(edges.pinned);
    }
  }

  it.each(["en-GB", "es-ES"])(
    "fits the open name box again when the screen narrows from 430 to 390 px (%s)",
    (locale) =>
      onPhone(locale, 430, async () => {
        const { el, root } = await mountTree();
        await openWithRefusal(el, { kind: "rename", categoryId: "f" });
        await page.viewport(390, 844);
        await vi.waitFor(async () => expectInView(await nameBoxEdges(root)));
      }),
  );

  it.each(["en-GB", "es-ES"])(
    "fits the open name box again when selection adds a column before it in a bounded list at 390 px (%s)",
    (locale) =>
      onPhone(locale, 390, async () => {
        const { el, root } = await mountBoundedTree();
        await openWithRefusal(el, { kind: "rename", categoryId: "f" });
        const before = await nameBoxEdges(root);
        el.selecting = true;
        await el.updateComplete;
        const after = await nameBoxEdges(root);
        expect(
          root.querySelector('tr[data-row-key="folder:f"] input[type="checkbox"]'),
        ).not.toBeNull();
        expectInView(after);
        expect(after.pinned).toBe(before.pinned);
      }),
  );

  it.each(["en-GB", "es-ES"])(
    "keeps the name box and refusal visible with saved optional columns at 390 px (%s)",
    (locale) =>
      onPhone(locale, 390, async () => {
        showColumns("course", "modifiers", "ordering", "allergens", "dietary");
        const { el, root } = await mountTree();
        await openWithRefusal(el, { kind: "rename", categoryId: "f" });
        const scroll = root.querySelector(".scroll")!;
        expect(scroll.scrollWidth).toBe(scroll.clientWidth);
        expectInView(await nameBoxEdges(root));
      }),
  );

  it.each(["en-GB", "es-ES"])(
    "fits the open name box again when the screen narrows after the list is moved on the page (%s)",
    (locale) =>
      onPhone(locale, 430, async () => {
        const { el, root } = await mountTree();
        await openWithRefusal(el, { kind: "rename", categoryId: "f" });
        const host = el.parentElement!;
        el.remove();
        host.append(el);
        await el.updateComplete;
        await page.viewport(390, 844);
        await vi.waitFor(async () => expectInView(await nameBoxEdges(root)));
      }),
  );

  it.each(
    ["en-GB", "es-ES"].flatMap((locale) => [null, "b"].map((parentId) => ({ locale, parentId }))),
  )(
    "fits a category being added, and its refusal, beside the pinned actions at 390 px ($locale, $parentId)",
    ({ locale, parentId }) =>
      onPhone(locale, 390, async () => {
        const { el, root } = await mountTree();
        await openWithRefusal(el, { kind: "create", parentId });
        expectInView(await nameBoxEdges(root));
      }),
  );

  /** The open name box against its row's grip (or grip space) and leading slot. */
  async function nameBoxLine(root: ShadowRoot) {
    const edges = await nameBoxEdges(root);
    const box = root.querySelector<HTMLElementTagNameMap["wt-input"]>(
      'wt-input[name="category-name"]',
    )!;
    const row = box.closest("tr")!;
    const error = box.shadowRoot!.querySelector<HTMLElement>("[data-error]")!;
    const input = box.shadowRoot!.querySelector("input")!;
    const inputStyle = getComputedStyle(input);
    return {
      edges,
      textWidth:
        input.clientWidth -
        parseFloat(inputStyle.paddingInlineStart) -
        parseFloat(inputStyle.paddingInlineEnd),
      box: box.getBoundingClientRect(),
      grip: (
        row.querySelector('.drag-grip, [part~="grip-space"]') ??
        row.querySelector('[part~="folder-frame"]')!
      ).getBoundingClientRect(),
      icon: row.querySelector('[part~="folder-frame"]')!.getBoundingClientRect(),
      error: error.textContent,
      errorOverflows: error.scrollWidth > error.clientWidth,
      scrollLeft: root.querySelector<HTMLElement>(".scroll")!.scrollLeft,
    };
  }

  /** The tree mounted and laid out at phone width before a box opens, as when a person picks Rename
   * or Add category from a row's menu. */
  async function mountNarrowTree(props: Partial<ProductList> = {}) {
    const tree = await mountTree(props);
    await vi.waitFor(() => expect(tree.table.hasAttribute("narrow")).toBe(true));
    for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
    return tree;
  }

  function expectOwnLine(line: Awaited<ReturnType<typeof nameBoxLine>>) {
    expect(line.error).toBe(codeMessage("category.name_taken"));
    expect(line.scrollLeft).toBe(0);
    expect(line.textWidth).toBeGreaterThanOrEqual(80);
    expect(line.box.left).toBeGreaterThanOrEqual(line.icon.right);
    expect(line.box.bottom).toBeGreaterThan(line.grip.top);
    expectInView(line.edges);
    expect(line.box.right).toBeLessThanOrEqual(line.edges.pinned);
    expect(line.errorOverflows).toBe(false);
  }

  it.each(
    ["en-GB", "es-ES"].flatMap((locale) =>
      ["f", "d", "b"].flatMap((categoryId) =>
        [true, false].map((reordering) => ({ locale, categoryId, reordering })),
      ),
    ),
  )(
    "puts a renamed category's name box and its refusal beside the swatch at 390 px ($locale, $categoryId, reordering: $reordering)",
    ({ locale, categoryId, reordering }) =>
      onPhone(locale, 390, async () => {
        const { el, root } = await mountNarrowTree({
          unroutedFolderIds: ["f", "d", "b"],
          reordering,
        });
        await openWithRefusal(el, { kind: "rename", categoryId });
        const line = await nameBoxLine(root);
        expectOwnLine(line);
        const row = root.querySelector(`tr[data-row-key="folder:${categoryId}"]`)!;
        const count = row.querySelector('[part~="count"]')!.getBoundingClientRect();
        expect.soft(line.box.top - count.bottom).toBeGreaterThanOrEqual(4);
        expect.soft(line.edges.pinned - line.box.right).toBeGreaterThanOrEqual(4);
        expect(row.querySelector('[part~="unrouted-folder"]')).not.toBeNull();
        for (const after of row.querySelectorAll('[part~="unrouted-folder"]')) {
          const rect = after.getBoundingClientRect();
          expect(rect.top).toBeLessThan(count.bottom);
          expect(rect.right).toBeLessThanOrEqual(line.edges.pinned);
          expect(rect.bottom).toBeLessThanOrEqual(line.box.top);
        }
      }),
  );

  it.each(
    ["en-GB", "es-ES"].flatMap((locale) =>
      [null, "d", "b"].flatMap((parentId) =>
        [true, false].map((reordering) => ({ locale, parentId, reordering })),
      ),
    ),
  )(
    "puts a new category's name box and its refusal beside the swatch at 390 px ($locale, $parentId, reordering: $reordering)",
    ({ locale, parentId, reordering }) =>
      onPhone(locale, 390, async () => {
        const { el, root } = await mountNarrowTree({ reordering });
        await openWithRefusal(el, { kind: "create", parentId });
        expectOwnLine(await nameBoxLine(root));
      }),
  );

  it.each(
    ["en-GB", "es-ES"].flatMap((locale) =>
      [true, false].map((reordering) => ({ locale, reordering })),
    ),
  )(
    "keeps the swatch clear of an open name box when the screen narrows from 1280 to 390 px ($locale, reordering: $reordering)",
    ({ locale, reordering }) =>
      onPhone(locale, 1280, async () => {
        const { el, table, root } = await mountTree({
          unroutedFolderIds: ["f", "d", "b"],
          reordering,
        });
        await openWithRefusal(el, { kind: "rename", categoryId: "d" });
        expect(table.hasAttribute("narrow")).toBe(false);
        await page.viewport(390, 844);
        await vi.waitFor(async () => expectOwnLine(await nameBoxLine(root)));
      }),
  );

  it.each(
    ["en-GB", "es-ES"].flatMap((locale) =>
      [
        { kind: "rename", categoryId: "b" } as const,
        { kind: "create", parentId: "d" } as const,
      ].flatMap((draft) => [true, false].map((reordering) => ({ locale, draft, reordering }))),
    ),
  )(
    "keeps the name box beside the grip and folder slot at 1280 px ($locale, $draft.kind, reordering: $reordering)",
    ({ locale, draft, reordering }) =>
      onPhone(locale, 1280, async () => {
        const { el, root } = await mountTree({ reordering });
        await openWithRefusal(el, draft);
        const line = await nameBoxLine(root);
        expect(line.box.top).toBeLessThan(line.grip.bottom);
        expect(line.box.bottom).toBeGreaterThan(line.grip.top);
        expect(line.box.left).toBeGreaterThanOrEqual(line.icon.right);
        expectInView(line.edges);
      }),
  );

  const longCategory = {
    id: "long",
    name: "House cured meats and mature farmhouse cheeses",
    parentId: null,
    color: null,
  };
  const longProduct = () =>
    product({
      id: "fritters",
      name: "Homemade croquettes with old cured ham chunks",
      categoryId: "long",
      variants: [
        { ...bunVariant, id: "r10", name: "Portion of ten handmade aged ham fritters" },
        { ...bunVariant, id: "r6", name: "Half portion of six croquettes" },
        { ...bunVariant, id: "r4", name: "Four croquettes" },
        { ...bunVariant, id: "r2", name: "Double" },
      ],
    });
  const singleWords = () => ({
    categories: [
      { id: "long", name: "Housecuredmeatsandmaturefarmhousecheese", parentId: null, color: null },
    ],
    products: [
      product({
        id: "fritters",
        name: "Homemadecroquetteswithagedfarmhousehams",
        categoryId: "long",
        variants: [
          { ...bunVariant, id: "r10", name: "Portionoftenhandmadeagedhamfritters" },
          { ...bunVariant, id: "r6", name: "Halfportion" },
        ],
      }),
    ],
  });

  async function mountLong(props: Partial<ProductList> = {}, bounded = false) {
    const { el, host } = await mountWidget<ProductList>("dashboard-product-list", {
      categories: [longCategory],
      products: [longProduct()],
      unroutedFolderIds: ["long"],
      ...props,
    });
    if (bounded) {
      host.style.display = "flex";
      host.style.flexDirection = "column";
      host.style.setProperty("--wt-table-max", "600px");
    }
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const root = await tableRoot(el);
    await frames();
    return { el, table, root };
  }

  const frames = async () => {
    for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
  };

  async function openEverything(el: ProductList, root: ShadowRoot) {
    await openRow(el, "folder:long");
    branchButton(root.querySelector('tr[data-row-key="fritters"]')!).click();
    await el.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
  }

  /** Each name text in the Name column of the drawn rows — its glyphs' own extent, not its box —
   * against the row's pinned cell and the scroller's start. */
  async function nameTexts(root: ShadowRoot) {
    await frames();
    const start = root.querySelector(".scroll")!.getBoundingClientRect().left;
    const nameColumn = [...root.querySelectorAll("thead th")].findIndex((cell) =>
      cell.textContent!.trim().startsWith(t("product.name")),
    );
    return [...root.querySelectorAll<HTMLElement>("tbody tr[data-row-key]")].flatMap((row) => {
      const pinned = row.querySelector('td[data-pinned="end"]')!.getBoundingClientRect().left;
      const cell = [...row.querySelectorAll("td")][nameColumn]!;
      return [
        ...cell.querySelectorAll<HTMLElement>(
          root.host.hasAttribute("phone-rows")
            ? 'strong, [part="phone-variant-name"], [part="phone-row-toggle"], [part~="unrouted-folder"]'
            : 'strong, [part~="count"], [part~="unrouted-folder"], [part~="variant-count"], [part~="variant-name"]',
        ),
      ]
        .filter(
          (element) => !element.matches('[part~="count"]') || !root.host.hasAttribute("narrow"),
        )
        .map((element) => {
          const text = document.createRange();
          text.selectNodeContents(element);
          const lines = new Set([...text.getClientRects()].map(({ bottom }) => Math.round(bottom)));
          const { left, right, bottom, top } = text.getBoundingClientRect();
          return {
            key: row.getAttribute("data-row-key")!,
            text: text.toString().trim(),
            left,
            right,
            top,
            bottom,
            lines: lines.size,
            start,
            pinned,
          };
        });
    });
  }

  function expectNamesClear(texts: Awaited<ReturnType<typeof nameTexts>>, keys: string[]) {
    expect(new Set(texts.map(({ key }) => key))).toEqual(new Set(keys));
    for (const text of texts) {
      expect(text.left, text.text).toBeGreaterThanOrEqual(text.start);
      expect(text.right, text.text).toBeLessThanOrEqual(text.pinned);
    }
  }

  const everyRow = [
    ROOT_KEY,
    "folder:long",
    "fritters",
    "fritters:r10",
    "fritters:r6",
    "fritters:r4",
    "fritters:r2",
  ];

  it.each(["en-GB", "es-ES"])(
    "wraps every long name, count and variant name before the pinned actions at 390 px, unscrolled (%s)",
    (locale) =>
      onPhone(locale, 390, async () => {
        const { el, root } = await mountLong();
        await openEverything(el, root);
        const texts = await nameTexts(root);
        expect(root.querySelector<HTMLElement>(".scroll")!.scrollLeft).toBe(0);
        expectNamesClear(texts, everyRow);
        expect(texts.map(({ text }) => text)).toEqual(
          expect.arrayContaining([
            t("folders.all_products"),
            longCategory.name,
            "*",
            longProduct().name,
            t("product.variant_count").replace("{count}", "4"),
            "Portion of ten handmade aged ham fritters",
          ]),
        );
        const wrapped = texts.filter(({ lines }) => lines > 1).map(({ text }) => text);
        expect(wrapped).toEqual(
          expect.arrayContaining([
            longCategory.name,
            longProduct().name,
            "Portion of ten handmade aged ham fritters",
          ]),
        );
      }),
  );

  it.each(["en-GB", "es-ES"])(
    "shows a long category's swatch and wraps its name before the pinned actions at 390 px (%s)",
    (locale) =>
      onPhone(locale, 390, async () => {
        const { root } = await mountLong();
        await vi.waitFor(() => expect(root.host.hasAttribute("narrow")).toBe(true));
        const row = root.querySelector('tr[data-row-key="folder:long"]')!;
        const swatch = row
          .querySelector<HTMLElement>('[data-test="color-long"]')!
          .getBoundingClientRect();
        const pinned = row.querySelector('td[data-pinned="end"]')!.getBoundingClientRect().left;
        expect(root.querySelector<HTMLElement>(".scroll")!.scrollLeft).toBe(0);
        expect(swatch.width).toBeGreaterThanOrEqual(44);
        const name = (await nameTexts(root)).find(
          ({ key, text }) => key === "folder:long" && text === longCategory.name,
        )!;
        expect(name.lines).toBeGreaterThan(1);
        expect(name.right).toBeLessThanOrEqual(pinned);
        // Measured again: the names are fitted, and the row laid out anew, after the first frame.
        const fitted = row
          .querySelector<HTMLElement>('[data-test="color-long"]')!
          .getBoundingClientRect();
        expect(name.right).toBeLessThanOrEqual(fitted.left);
      }),
  );

  it.each(["en-GB", "es-ES"])(
    "wraps a single long word inside the room before the pinned actions at 390 px (%s)",
    (locale) =>
      onPhone(locale, 390, async () => {
        const { el, root } = await mountLong(singleWords());
        await openEverything(el, root);
        const texts = await nameTexts(root);
        expect(root.querySelector<HTMLElement>(".scroll")!.scrollLeft).toBe(0);
        expectNamesClear(texts, [
          ROOT_KEY,
          "folder:long",
          "fritters",
          "fritters:r10",
          "fritters:r6",
        ]);
        const wrapped = texts.filter(({ lines }) => lines > 1).map(({ text }) => text);
        expect(wrapped).toEqual(
          expect.arrayContaining([
            "Housecuredmeatsandmaturefarmhousecheese",
            "Homemadecroquetteswithagedfarmhousehams",
            "Portionoftenhandmadeagedhamfritters",
          ]),
        );
      }),
  );

  it.each(["en-GB", "es-ES"])(
    "fits a variant's long name opened after the list first drew, in a bounded list at 390 px (%s)",
    (locale) =>
      onPhone(locale, 390, async () => {
        const { el, root } = await mountLong({}, true);
        await openRow(el, "folder:long");
        await frames();
        branchButton(root.querySelector('tr[data-row-key="fritters"]')!).click();
        await el.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
        expectNamesClear(await nameTexts(root), everyRow);
      }),
  );

  it.each(["en-GB", "es-ES"])(
    "fits the names again when the screen narrows from 430 to 390 px (%s)",
    (locale) =>
      onPhone(locale, 430, async () => {
        const { el, root } = await mountLong();
        await openEverything(el, root);
        expectNamesClear(await nameTexts(root), everyRow);
        await page.viewport(390, 844);
        expectNamesClear(await nameTexts(root), everyRow);
      }),
  );

  it.each(["en-GB", "es-ES"])(
    "fits the names again when selection adds a column before them in a bounded list at 390 px (%s)",
    (locale) =>
      onPhone(locale, 390, async () => {
        const { el, root } = await mountLong({}, true);
        await openEverything(el, root);
        const before = await nameTexts(root);
        expectNamesClear(before, everyRow);
        el.selecting = true;
        await el.updateComplete;
        await el.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
        expect(
          root.querySelector('tr[data-row-key="folder:long"] input[type="checkbox"]'),
        ).not.toBeNull();
        const after = await nameTexts(root);
        expectNamesClear(after, everyRow);
        expect(after.map(({ pinned }) => pinned)).toEqual(before.map(({ pinned }) => pinned));
      }),
  );

  it.each(["en-GB", "es-ES"])(
    "keeps opened branches in view with saved optional columns at 390 px (%s)",
    (locale) =>
      onPhone(locale, 390, async () => {
        showColumns("course", "modifiers", "ordering", "allergens", "dietary");
        const { el, root } = await mountLong();
        await openEverything(el, root);
        await frames();
        const scroll = root.querySelector(".scroll")!;
        expect(scroll.scrollWidth).toBe(scroll.clientWidth);
        expectNamesClear(await nameTexts(root), everyRow);
      }),
  );

  it.each(["en-GB", "es-ES"])(
    "fits a long product name a search reveals, in a bounded list at 390 px (%s)",
    (locale) =>
      onPhone(locale, 390, async () => {
        const { el, root } = await mountLong({}, true);
        expectNamesClear(await nameTexts(root), [ROOT_KEY, "folder:long"]);
        el.search = "chunks";
        await el.updateComplete;
        await el.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
        expect(rowKeys(root)).toContain("fritters");
        const texts = await nameTexts(root);
        expect(texts.map(({ text }) => text)).toContain(longProduct().name);
        expectNamesClear(texts, ["fritters"]);
      }),
  );

  it.each(["en-GB", "es-ES"])(
    "keeps a normal name, its count and its variants on one line each at 1280 px (%s)",
    (locale) =>
      onPhone(locale, 1280, async () => {
        const { el, root } = await mountLong({
          categories: [{ id: "long", name: "Cured meats", parentId: null, color: null }],
          products: [
            product({
              id: "fritters",
              categoryId: "long",
              variants: [
                { ...bunVariant, id: "r10", name: "Portion of ten" },
                { ...bunVariant, id: "r6", name: "Half portion" },
              ],
            }),
          ],
        });
        await openEverything(el, root);
        const texts = await nameTexts(root);
        expect(new Set(texts.map(({ key }) => key))).toEqual(
          new Set([ROOT_KEY, "folder:long", "fritters", "fritters:r10", "fritters:r6"]),
        );
        for (const text of texts) expect(text.lines, text.text).toBe(1);
        for (const key of [ROOT_KEY, "folder:long"]) {
          const [name, ...after] = texts.filter((text) => text.key === key);
          for (const text of after) expect(text.top, text.text).toBeLessThan(name!.bottom);
        }
      }),
  );

  it("lines each name up with the price beside it, with a thumbnail, a placeholder or neither", async () => {
    const products = [
      product({ id: "pictured", image: mediaTestReference("abc123.webp") }),
      product({ id: "plain", variants: [{ ...bunVariant, unitPrice: "2.00" }] }),
    ];
    const { el } = await mountWidget<ProductList>("dashboard-product-list", { products });
    const root = await tableRoot(el);
    root.querySelector<HTMLButtonElement>('tr[data-row-key="plain"] .tree-toggle')!.click();
    await el.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
    const bottom = (node: Element) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect().bottom;
    };
    const keys = rowKeys(root);
    expect(keys).toHaveLength(3);
    for (const key of keys) {
      const name = cellUnder(root, key, t("product.name")).querySelector(
        'strong, [part~="variant-name"]',
      )!;
      const price = cellUnder(root, key, t("product.price")).querySelector('[data-test="price"]')!;
      expect(Math.abs(bottom(name) - bottom(price)), key).toBeLessThanOrEqual(1);
    }
  });
});

describe("the product list as a tree", () => {
  it("puts every category and product under an All products row with a named chevron, no selection, and the menu count", async () => {
    const { root } = await mountTree({ selecting: true });
    const top = root.querySelector<HTMLElement>(`tr[data-row-key="${ROOT_KEY}"]`)!;
    expect(root.querySelector("tbody tr")).toBe(top);
    expect(top.getAttribute("aria-level")).toBe("1");
    expect(top.getAttribute("aria-expanded")).toBe("true");
    expect(top.querySelector(".tree-toggle")).not.toBeNull();
    expect(top.querySelector(".tree-arrow, .row-activate")).toBeNull();
    expect(top.querySelector('input[type="checkbox"]')).toBeNull();
    expect(top.textContent).toContain(t("folders.all_products"));
    expect(top.querySelector('[data-test="count-root"]')!.textContent!.trim()).toBe(counted(3, 3));
    expect(rowKeys(root)).toEqual(["folder:d", "folder:f", "bread"]);
    expect(root.querySelector('tr[data-row-key="bread"]')!.getAttribute("aria-level")).toBe("2");
  });

  it("nests a category's subcategories, then its products, under it, whichever column sorts the table", async () => {
    const { el, root, table } = await mountTree({
      categories: [{ ...food, name: "Shelf 10" }, { ...drinks, name: "Shelf 2" }, beer],
    });
    await openRow(el, "folder:d");
    expect(rowKeys(root)).toEqual(["folder:d", "folder:b", "cola", "folder:f", "bread"]);
    expect(root.querySelector('tr[data-row-key="folder:b"]')!.getAttribute("aria-level")).toBe("3");
    root.querySelector<HTMLButtonElement>('button[data-sort="name"]')!.click();
    await table.updateComplete;
    expect(rowKeys(root)).toEqual(["folder:d", "folder:b", "cola", "folder:f", "bread"]);
    root.querySelector<HTMLButtonElement>('button[data-sort="price"]')!.click();
    await table.updateComplete;
    expect(rowKeys(root)).toEqual(["folder:d", "folder:b", "cola", "folder:f", "bread"]);
    root.querySelector<HTMLButtonElement>('button[data-sort="price"]')!.click();
    await table.updateComplete;
    expect(rowKeys(root)).toEqual(["folder:d", "folder:b", "cola", "folder:f", "bread"]);
  });

  it("names what a category holds: its subcategories and its Active products", async () => {
    const { root } = await mountTree();
    const count = (id: string) =>
      root.querySelector(`[data-test="count-${id}"]`)!.textContent!.trim();
    expect(count("d")).toBe(counted(1, 1));
    expect(count("f")).toBe(counted(0, 0));
  });

  it("names a category's activator by a name holding a replacement pattern as written", async () => {
    const { root } = await mountTree({
      categories: [{ ...drinks, name: "Drinks $&" }, beer, food],
    });
    expect(
      root.querySelector('tr[data-row-key="folder:d"] .row-activate')!.getAttribute("aria-label"),
    ).toBe(t("folders.open_named").split("{name}").join("Drinks $&"));
  });

  it("opens and closes a category from a click or Enter on its row, saying which it will do", async () => {
    const { el, root, table } = await mountTree();
    const activator = () =>
      root.querySelector<HTMLButtonElement>('tr[data-row-key="folder:d"] .row-activate')!;
    expect(activator().getAttribute("aria-label")).toBe(
      t("folders.open_named").replace("{name}", "Drinks"),
    );
    await openRow(el, "folder:d");
    expect(rowKeys(root)).toContain("cola");
    expect(activator().getAttribute("aria-label")).toBe(
      t("folders.close_named").replace("{name}", "Drinks"),
    );
    activator().focus();
    await userEvent.keyboard("{Enter}");
    await table.updateComplete;
    expect(rowKeys(root)).not.toContain("cola");
    const arrow = root.querySelector('tr[data-row-key="folder:d"] .tree-arrow > wt-icon')!;
    expect(getComputedStyle(arrow).rotate).toBe("-90deg");
  });

  it("reports a person opening or closing a category, and nothing for a product's variants", async () => {
    const { el, root, table } = await mountTree({
      products: [
        ...treeProducts(),
        product({ id: "bun", name: "Bun", categoryId: null, variants: [bunVariant] }),
      ],
    });
    const toggles: unknown[] = [];
    el.addEventListener("category-toggle", (event) => toggles.push((event as CustomEvent).detail));
    const raw = vi.fn();
    el.addEventListener("wt-expand-change", raw);
    await openRow(el, "folder:d");
    await openRow(el, "folder:d");
    root.querySelector<HTMLButtonElement>('tr[data-row-key="bun"] .tree-toggle')!.click();
    await table.updateComplete;
    expect(toggles).toEqual([
      { categoryId: "d", open: true },
      { categoryId: "d", open: false },
    ]);
    expect(raw).not.toHaveBeenCalled();
  });

  it("remembers which categories are open when the list is drawn again", async () => {
    const first = await mountTree();
    await openRow(first.el, "folder:d");
    cleanupWidgets();
    const second = await mountTree();
    expect(rowKeys(second.root)).toEqual(["folder:d", "folder:b", "cola", "folder:f", "bread"]);
  });

  it("lifts nothing for a press on a row's own control, on the All products row, or outside every row", async () => {
    const { el, root } = await mountTree();
    const offered: string[][] = [];
    el.addEventListener("drag-items", (event) =>
      offered.push((event as CustomEvent<{ keys: string[] }>).detail.keys),
    );
    const press = (target: Element, pointerId: number) => {
      for (const [type, clientY] of [
        ["pointerdown", 0],
        ["pointermove", 40],
        ["pointercancel", 40],
      ] as const)
        target.dispatchEvent(
          new PointerEvent(type, { bubbles: true, composed: true, pointerId, clientY }),
        );
    };
    press(root.querySelector('[data-test="actions-bread"]')!, 1);
    press(root.querySelector(`tr[data-row-key="${ROOT_KEY}"] [part~="folder-cell"]`)!, 2);
    press(root.querySelector("thead th")!, 3);
    expect(offered).toEqual([]);
    press(root.querySelector('tr[data-row-key="bread"] [part~="product-cell"]')!, 4);
    expect(offered).toEqual([["bread"], []]);
  });

  it("opens the category it is asked to reveal, and every category above it", async () => {
    const { el, root } = await mountTree();
    await el.revealCategory("b");
    expect(rowKeys(root)).toEqual(["folder:d", "folder:b", "lager", "cola", "folder:f", "bread"]);
  });

  it("a search finds the product by a variant's name with its path, and clearing keeps that product and its category path open", async () => {
    const { el, root, table } = await mountTree({
      products: [
        ...treeProducts(),
        product({
          id: "bun",
          name: "Bun",
          categoryId: "b",
          variants: [{ ...bunVariant, name: "Large cup" }],
        }),
      ],
    });
    await openRow(el, "folder:d");
    el.search = "cup";
    await el.updateComplete;
    await table.updateComplete;
    expect(rowKeys(root)).toEqual(["bun"]);
    expect(root.querySelector('[part~="search-path"]')!.textContent).toBe("Drinks › Beer");
    root.querySelector<HTMLButtonElement>('tr[data-row-key="bun"] .tree-toggle')!.click();
    await table.updateComplete;
    expect(rowKeys(root)).toEqual(["bun", "bun:small"]);
    el.search = "";
    await el.updateComplete;
    await table.updateComplete;
    expect(rowKeys(root)).toEqual([
      "folder:d",
      "folder:b",
      "bun",
      "bun:small",
      "lager",
      "cola",
      "folder:f",
      "bread",
    ]);
  });

  const menuItems = (menu: Element) =>
    [...menu.children].map((child) => (child.localName === "hr" ? "—" : child.textContent!.trim()));

  it("opens a product from a click or Enter on its row, and a variant from its own row", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [product({ id: "bun", variants: [bunVariant] })],
    });
    const opened: string[] = [];
    el.addEventListener("edit-product", (event) =>
      opened.push((event as CustomEvent<{ productId: string }>).detail.productId),
    );
    const root = await tableRoot(el);
    const activator = (key: string) =>
      root.querySelector<HTMLButtonElement>(`tr[data-row-key="${key}"] .row-activate`)!;
    expect(activator("bun").getAttribute("aria-label")).toBe(`${t("action.edit")}: Ham croquettes`);
    activator("bun").click();
    activator("bun").focus();
    await userEvent.keyboard("{Enter}");
    root.querySelector<HTMLElement>('tr[data-row-key="bun"] .tree-toggle')!.click();
    await el.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
    activator("bun:small").click();
    expect(opened).toEqual(["bun", "bun", "small"]);
  });

  it("opens nothing from a click on a product's grip, its menu button or its selection box", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [product({ id: "bun" })],
      selecting: true,
    });
    const opened = vi.fn();
    el.addEventListener("edit-product", opened);
    const row = (await tableRoot(el)).querySelector('tr[data-row-key="bun"]')!;
    await userEvent.click(row.querySelector<HTMLElement>(".drag-grip")!);
    await userEvent.click(row.querySelector<HTMLElement>("wt-row-actions")!);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(row.querySelector<HTMLElement>('input[type="checkbox"]')!);
    expect(opened).not.toHaveBeenCalled();
  });

  it("opens nothing when a drag of a product is released on its own row", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [product({ id: "bun" }), product({ id: "roll", name: "Roll" })],
    });
    const opened = vi.fn();
    el.addEventListener("edit-product", opened);
    const root = await tableRoot(el);
    const own = root.querySelector<HTMLElement>('tr[data-row-key="bun"] .row-activate')!;
    const other = root.querySelector<HTMLElement>('tr[data-row-key="roll"] .row-activate')!;
    const at = (target: HTMLElement, from: HTMLElement, type: string) => {
      const box = from.getBoundingClientRect();
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          composed: true,
          pointerId: 1,
          clientX: box.x + 4,
          clientY: box.y + 4,
        }),
      );
    };
    at(own, own, "pointerdown");
    at(own, other, "pointermove");
    at(own, own, "pointermove");
    at(own, own, "pointerup");
    own.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, cancelable: true }));
    expect(opened).not.toHaveBeenCalled();
  });

  it("lists ordinary category actions above the divider and Delete below it", async () => {
    const { root } = await mountTree();
    const all = root.querySelector('[data-test="actions-root"]')!;
    expect(all.getAttribute("label")).toBe(`${t("staff.actions")}: ${t("folders.all_products")}`);
    expect(menuItems(all)).toEqual([t("products.add_product"), t("folders.add_category")]);
    expect(menuItems(root.querySelector('[data-test="actions-folder-d"]')!)).toEqual([
      t("products.add_product"),
      t("folders.add_category"),
      t("folders.rename"),
      t("folders.move"),
      "—",
      t("action.delete_dialog"),
    ]);
  });

  it("asks for a product or a category inside the row whose menu was used", async () => {
    const { el, root } = await mountTree({ canAddProduct: true });
    const asked: unknown[] = [];
    for (const name of ["add-product", "add-category", "move-folder"])
      el.addEventListener(name, (event) => asked.push([name, (event as CustomEvent).detail]));
    for (const test of [
      "add-product-root",
      "add-category-root",
      "add-product-d",
      "add-category-d",
      "move-d",
    ])
      root.querySelector<HTMLElement>(`[data-test="${test}"]`)!.click();
    expect(asked).toEqual([
      ["add-product", { categoryId: null }],
      ["add-category", { parentId: null }],
      ["add-product", { categoryId: "d" }],
      ["add-category", { parentId: "d" }],
      ["move-folder", { folderId: "d" }],
    ]);
  });

  it("keeps every Add product disabled, and sends nothing, while products cannot be added yet", async () => {
    const { el, root, table } = await mountTree();
    const asked = vi.fn();
    el.addEventListener("add-product", asked);
    const items = () => [...root.querySelectorAll<HTMLElement>('[data-test^="add-product-"]')];
    expect(items().map((item) => item.hasAttribute("disabled"))).toEqual([true, true, true]);
    items()[0]!.click();
    expect(asked).not.toHaveBeenCalled();
    el.canAddProduct = true;
    await el.updateComplete;
    await table.updateComplete;
    expect(items().map((item) => item.hasAttribute("disabled"))).toEqual([false, false, false]);
  });

  it("puts focus on a row's menu button when asked", async () => {
    const { el, root } = await mountTree();
    el.focusRowMenu("d");
    expect(root.activeElement).toBe(root.querySelector('[data-test="actions-folder-d"]'));
    el.focusRowMenu(null);
    expect(root.activeElement).toBe(root.querySelector('[data-test="actions-root"]'));
  });

  it("reveals a product by opening every category above it", async () => {
    const { el, root } = await mountTree();
    await el.revealProduct("lager");
    expect(rowKeys(root)).toEqual(["folder:d", "folder:b", "lager", "cola", "folder:f", "bread"]);
  });

  it.each(["en-GB", "es-ES"])(
    "keeps every row's menu on screen and uncovered at 390 px, three categories deep (%s)",
    async (locale) => {
      const width = window.innerWidth,
        height = window.innerHeight;
      const before = currentLocale();
      try {
        setLocale(locale);
        await page.viewport(390, 844);
        const { el } = await mountWidget<ProductList>("dashboard-product-list", {
          reordering: false,
          categories: [drinks, beer, { id: "k", name: "Kegs", parentId: "b", color: null }],
          products: [
            product({
              id: "keg",
              name: "Seasonal-craft-draught-beer-with-a-very-long-house-name",
              categoryId: "k",
            }),
          ],
        });
        await el.revealCategory("k");
        const table = el.shadowRoot!.querySelector("wt-data-table")!;
        await vi.waitFor(() => {
          expect(table.hasAttribute("narrow")).toBe(true);
          const scroll = table.shadowRoot!.querySelector(".scroll")!;
          expect(scroll.scrollWidth).toBe(scroll.clientWidth);
          expectRowMenusOnScreen(table, 5, 'wt-row-actions[data-test^="actions-"]', false);
        });
        // One compact spacing step per level leaves room for the product name.
        const indent = (key: string) =>
          getComputedStyle(
            table.shadowRoot!.querySelector<HTMLElement>(`tr[data-row-key="${key}"] .tree-cell`)!,
          ).paddingInlineStart;
        expect(["folder:d", "folder:k", "keg"].map(indent)).toEqual(["12px", "36px", "48px"]);
      } finally {
        setLocale(before);
        await page.viewport(width, height);
      }
    },
  );

  it("puts a new category's name box inside the category it is added to, opened, holding the cursor", async () => {
    const { el, root } = await mountTree();
    el.nameDraft = { kind: "create", parentId: "d" };
    await el.updateComplete;
    await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
    expect(rowKeys(root)).toEqual([
      "folder:d",
      "folder:b",
      "draft:new",
      "cola",
      "folder:f",
      "bread",
    ]);
    expect(root.querySelector('tr[data-row-key="draft:new"]')!.getAttribute("aria-level")).toBe(
      "3",
    );
    const box = root.querySelector('tr[data-row-key="draft:new"] wt-input')!;
    expect(box.getAttribute("part")).toBe("name-box");
    expect(box.getAttribute("label")).toBe(t("folders.name"));
  });

  it("lines a new category's folder slot up with its sibling categories' slots", async () => {
    const { el, root } = await mountTree();
    el.nameDraft = { kind: "create", parentId: null };
    await el.updateComplete;
    await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
    const iconLeft = (key: string) =>
      root
        .querySelector(`tr[data-row-key="${key}"] [part~="folder-frame"]`)!
        .getBoundingClientRect().left;
    expect(iconLeft("draft:new")).toBe(iconLeft("folder:d"));
    expect(iconLeft("draft:new")).toBe(iconLeft("folder:f"));
  });

  it("copies the category's colour square and name when dragged", async () => {
    const { el, root } = await mountTree({
      categories: [{ ...drinks, color: "magenta" }, beer, food],
    });
    await openRow(el, "folder:d");
    el.nameDraft = { kind: "create", parentId: "d" };
    await el.updateComplete;
    await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
    for (const key of [ROOT_KEY, "folder:d", "folder:b", "draft:new"])
      expect(
        root.querySelector(`tr[data-row-key="${key}"] wt-icon[name="folder"]`),
        key,
      ).toBeNull();

    const grip = root.querySelector<HTMLElement>('tr[data-row-key="folder:d"] .drag-grip')!;
    grip.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, composed: true, pointerId: 7 }),
    );
    document.dispatchEvent(new PointerEvent("pointermove", { pointerId: 7, clientY: 20 }));
    await el.updateComplete;
    const copy = el.shadowRoot!.querySelector<HTMLElement>(".drag-copy")!;
    const swatch = copy.querySelector<HTMLElement>('[part~="color-swatch"]');
    expect(swatch).not.toBeNull();
    expect(getComputedStyle(swatch!).backgroundColor).toBe(paletteFill(el.shadowRoot!, "magenta"));
    const source = grip.closest("tr")!;
    expect(swatch!.offsetWidth).toBe(
      source.querySelector<HTMLElement>('[part~="color-swatch"]')!.offsetWidth,
    );
    expect(getComputedStyle(copy.querySelector("strong") ?? copy).fontWeight).toBe(
      getComputedStyle(source.querySelector("strong")!).fontWeight,
    );
    expect(copy.querySelector('wt-icon[name="grip"]')).not.toBeNull();
    const arrow = source.querySelector<HTMLElement>(".tree-arrow, .tree-toggle")!;
    const copiedArrow = copy.querySelector<HTMLElement>(".drag-copy-arrow")!;
    expect(copiedArrow.textContent?.trim()).toBe(arrow.textContent?.trim());
    expect(copiedArrow.offsetWidth).toBe(arrow.offsetWidth);
    expect(getComputedStyle(copiedArrow).fontSize).toBe(getComputedStyle(arrow).fontSize);
    const count = grip.closest("tr")!.querySelector('[part~="count"]')!.textContent!.trim();
    expect(count).not.toBe("");
    expect(copy.textContent).toContain(count);
    expect(copy.querySelector("button, wt-row-actions, a")).toBeNull();
    expect(parseFloat(getComputedStyle(copy).left)).toBeCloseTo(
      grip.closest("tr")!.getBoundingClientRect().left,
    );
    document.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 7 }));
  });

  it("sends the typed name, trimmed, on Enter or on leaving the box, and a cancel on Esc or on leaving it blank", async () => {
    const { el } = await mountTree();
    const sent: unknown[] = [];
    el.addEventListener("name-commit", (event) => sent.push((event as CustomEvent).detail));
    el.addEventListener("name-cancel", () => sent.push("cancel"));
    const start = async (parentId: string | null) => {
      el.nameDraft = null;
      await el.updateComplete;
      el.nameDraft = { kind: "create", parentId };
      await el.updateComplete;
      await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
    };
    await start(null);
    await userEvent.keyboard("  Juice  {Enter}");
    await start(null);
    await userEvent.keyboard("Tea{Tab}");
    await start("d");
    await userEvent.keyboard("Tea{Escape}");
    await start("d");
    await userEvent.keyboard("{Tab}");
    expect(sent).toEqual([{ name: "Juice" }, { name: "Tea" }, "cancel", "cancel"]);
  });

  it("sends nothing for an Enter that confirms an input method's text (key code 229), and sends on the next Enter", async () => {
    const { el } = await mountTree();
    const sent: unknown[] = [];
    el.addEventListener("name-commit", (event) => sent.push((event as CustomEvent).detail));
    el.addEventListener("name-cancel", () => sent.push("cancel"));
    el.nameDraft = { kind: "create", parentId: null };
    await el.updateComplete;
    await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
    await userEvent.keyboard("Juice");
    const box = el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!.activeElement!;
    const event = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    Object.defineProperty(event, "keyCode", { value: 229 });
    box.shadowRoot!.querySelector("input")!.dispatchEvent(event);
    await el.updateComplete;
    expect(sent).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
    await userEvent.keyboard("{Enter}");
    expect(sent).toEqual([{ name: "Juice" }]);
  });

  it("sends a name once, shows a refusal under the box, and then lets Enter send again", async () => {
    const { el, root } = await mountTree();
    const sent: unknown[] = [];
    el.addEventListener("name-commit", (event) => sent.push((event as CustomEvent).detail));
    el.nameDraft = { kind: "create", parentId: null };
    await el.updateComplete;
    await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
    await userEvent.keyboard("Juice{Enter}{Enter}");
    expect(sent).toEqual([{ name: "Juice" }]);
    el.nameError = "That name is taken.";
    await el.updateComplete;
    const box = root.querySelector<HTMLElementTagNameMap["wt-input"]>(
      'wt-input[name="category-name"]',
    )!;
    await box.updateComplete;
    expect(box.shadowRoot!.querySelector("[data-error]")!.textContent).toBe("That name is taken.");
    await userEvent.keyboard("{Enter}");
    expect(sent).toEqual([{ name: "Juice" }, { name: "Juice" }]);
  });

  it("turns a category's name into the box, holding its name, for a rename", async () => {
    const { el, root } = await mountTree();
    el.nameDraft = { kind: "rename", categoryId: "d" };
    await el.updateComplete;
    await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
    const row = root.querySelector<HTMLElement>('tr[data-row-key="folder:d"]')!;
    expect(row.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input")!.value).toBe("Drinks");
    expect(row.querySelector("strong")).toBeNull();
    expect(row.querySelector(".row-activate")).toBeNull();
  });

  it("sends a cancel on Enter in a blank box, and nothing more once a name is sent", async () => {
    const { el } = await mountTree();
    const sent: unknown[] = [];
    el.addEventListener("name-commit", (event) => sent.push((event as CustomEvent).detail));
    el.addEventListener("name-cancel", () => sent.push("cancel"));
    el.nameDraft = { kind: "create", parentId: null };
    await el.updateComplete;
    await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
    await userEvent.keyboard("   {Enter}");
    el.nameDraft = null;
    await el.updateComplete;
    el.nameDraft = { kind: "create", parentId: "d" };
    await el.updateComplete;
    await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
    await userEvent.keyboard("Juice{Enter}{Escape}{Tab}");
    expect(sent).toEqual(["cancel", { name: "Juice" }]);
  });

  it("sends nothing for a box that loses the cursor because another box replaced it", async () => {
    const { el } = await mountTree();
    const sent: unknown[] = [];
    el.addEventListener("name-commit", (event) => sent.push((event as CustomEvent).detail));
    el.addEventListener("name-cancel", () => sent.push("cancel"));
    el.nameDraft = { kind: "create", parentId: null };
    await el.updateComplete;
    await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
    el.nameDraft = { kind: "rename", categoryId: "d" };
    await el.updateComplete;
    await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
    expect(sent).toEqual([]);
  });

  it("closes a category's menu when Rename is chosen from it", async () => {
    const { el, root } = await mountTree();
    el.addressCategoryId = "other/branch";
    await el.updateComplete;
    await el.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
    expect(root.querySelector('a[data-test="rename-d"]')?.getAttribute("href")).toBe(
      "/products/rename-folder/d/category/other%2Fbranch",
    );
    const renames: unknown[] = [];
    el.addEventListener("rename-folder", (event) => renames.push((event as CustomEvent).detail));
    const menu = root.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
      '[data-test="actions-folder-d"]',
    )!;
    menu.show();
    const popup = menu.shadowRoot!.querySelector("[popover]")!;
    expect(popup.matches(":popover-open")).toBe(true);
    root.querySelector<HTMLElement>('[data-test="rename-d"]')!.click();
    expect(renames).toEqual([{ folderId: "d" }]);
    expect(popup.matches(":popover-open")).toBe(false);
  });

  it("closes a category's menu when Delete is chosen from it", async () => {
    const { el, root } = await mountTree();
    const deletes: unknown[] = [];
    el.addEventListener("delete-folder", (event) => deletes.push((event as CustomEvent).detail));
    const menu = root.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
      '[data-test="actions-folder-d"]',
    )!;
    menu.show();
    const popup = menu.shadowRoot!.querySelector("[popover]")!;
    expect(popup.matches(":popover-open")).toBe(true);
    root.querySelector<HTMLElement>('[data-test="delete-folder-d"]')!.click();
    expect(deletes).toEqual([{ folderId: "d" }]);
    expect(popup.matches(":popover-open")).toBe(false);
  });

  it("draws a category colour outside the named palette as none, so it never reaches the style", async () => {
    const { root } = await mountTree({
      categories: [{ ...drinks, color: "#256bb1;position:fixed;inset:0" as never }, beer, food],
    });
    const chip = root.querySelector<HTMLElement>(
      'tr[data-row-key="folder:d"] [data-test="color-d"] [part~="color-swatch"]',
    )!;
    expect(getComputedStyle(chip).position).toBe("static");
    expect(getComputedStyle(chip).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(chip.hasAttribute("style")).toBe(false);
    expect(chip.getAttribute("part")).toBe("color-swatch empty");
  });

  it("draws a swatch beside a category's name in its colour, outlined when it has none, and its click sends folder-color without opening or closing the row", async () => {
    const { el, root, table } = await mountTree({
      categories: [{ ...drinks, color: "red" }, beer, food],
    });
    const sent: unknown[] = [];
    for (const name of ["folder-color", "category-toggle", "drag-items"])
      el.addEventListener(name, (event) => sent.push([name, (event as CustomEvent).detail]));
    const button = (id: string) =>
      root.querySelector<HTMLAnchorElement>(
        `tr[data-row-key="folder:${id}"] a[data-test="color-${id}"]`,
      )!;
    const chip = (id: string) => button(id).querySelector<HTMLElement>('[part~="color-swatch"]')!;
    expect(button("d").getAttribute("part")).toBe("swatch-button media-link");
    expect(button("d").getAttribute("aria-label")).toBe(
      t("folders.edit_color").replace("{name}", "Drinks"),
    );
    expect(chip("d").getAttribute("part")).toBe("color-swatch");
    expect(getComputedStyle(chip("d")).backgroundColor).toBe(paletteFill(el.shadowRoot!, "red"));
    expect(chip("f").getAttribute("part")).toBe("color-swatch empty");
    expect(getComputedStyle(chip("f")).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(chip("f")).borderTopWidth).toBe("1px");
    // Drawn before the name, in the slot a product's photo takes.
    const row = root.querySelector<HTMLElement>('tr[data-row-key="folder:d"]')!;
    expect(button("d").getBoundingClientRect().right).toBeLessThanOrEqual(
      row.querySelector("strong")!.getBoundingClientRect().left,
    );

    const expanded = () => row.getAttribute("aria-expanded");
    expect(expanded()).toBe("false");
    await userEvent.click(button("d"));
    await table.updateComplete;
    expect(expanded()).toBe("false");
    expect(sent).toEqual([["folder-color", { folderId: "d" }]]);
    await openRow(el, "folder:d");
    expect(expanded()).toBe("true");
    sent.length = 0;
    await userEvent.click(button("d"));
    await table.updateComplete;
    expect(expanded()).toBe("true");
    expect(sent).toEqual([["folder-color", { folderId: "d" }]]);

    // Pressed and dragged, the swatch starts no drag.
    const box = button("d").getBoundingClientRect();
    button("d").dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        composed: true,
        pointerId: 3,
        clientX: box.x + 4,
        clientY: box.y + 4,
      }),
    );
    document.dispatchEvent(
      new PointerEvent("pointermove", { pointerId: 3, clientX: box.x + 4, clientY: box.y + 80 }),
    );
    document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 3 }));
    expect(sent).toEqual([["folder-color", { folderId: "d" }]]);
  });

  it.each([
    ["en-GB", "Choose the colour", "Choose the colour, inherited from Drinks"],
    ["es-ES", "Elegir el color", "Elegir el color, heredado de Drinks"],
  ])(
    "puts a colour square showing the box's colour in the named row's leading slot, for a new category and a rename (%s)",
    async (locale, label, inheritedLabel) => {
      const before = currentLocale();
      onTestFinished(() => setLocale(before));
      setLocale(locale);
      const { el, root } = await mountTree({
        categories: [{ ...drinks, color: "red" }, beer, food],
      });
      const square = () => {
        const box = root.querySelector('wt-input[name="category-name"]')!;
        expect(box.querySelector(':scope > [slot="end"]')).toBeNull();
        const button = box
          .closest("tr")!
          .querySelector<HTMLButtonElement>(
            '[part~="folder-frame"] > [data-test="name-box-color"]',
          )!;
        return { button, chip: button.querySelector<HTMLElement>('[part~="color-swatch"]')! };
      };
      el.nameDraft = { kind: "create", parentId: "d" };
      await el.updateComplete;
      await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
      expect(square().button.getAttribute("aria-label")).toBe(inheritedLabel);
      expect(square().chip.getAttribute("part")).toBe("color-swatch inherited");
      expect(getComputedStyle(square().chip).backgroundColor).toBe(
        paletteFill(el.shadowRoot!, "red"),
      );
      el.nameColor = "blue";
      await el.updateComplete;
      await el.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
      expect(getComputedStyle(square().chip).backgroundColor).toBe(
        paletteFill(el.shadowRoot!, "blue"),
      );
      expect(square().button.getAttribute("aria-label")).toBe(label);

      el.nameDraft = { kind: "rename", categoryId: "d" };
      el.nameColor = "red";
      await el.updateComplete;
      await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
      const row = root.querySelector<HTMLElement>('tr[data-row-key="folder:d"]')!;
      expect(row.querySelector('[data-test="name-box-color"]')).toBe(square().button);
      expect(getComputedStyle(square().chip).backgroundColor).toBe(
        paletteFill(el.shadowRoot!, "red"),
      );
      expect(row.querySelector('[data-test="color-d"]')).toBeNull();
      expect(square().button.getAttribute("aria-label")).toBe(label);
      // A top-level category with no colour of its own and no default has nothing to inherit.
      el.nameColor = null;
      await el.updateComplete;
      await el.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
      expect(square().button.getAttribute("aria-label")).toBe(label);
    },
  );

  it("names no source on the naming square when the inherited colour is not one it can draw", async () => {
    const { el, root } = await mountTree({
      categories: [{ ...drinks, color: "#B12525" as never }, beer, food],
    });
    el.nameDraft = { kind: "create", parentId: "d" };
    await el.updateComplete;
    await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
    const button = root
      .querySelector('wt-input[name="category-name"]')!
      .closest("tr")!
      .querySelector<HTMLButtonElement>('[part~="folder-frame"] > [data-test="name-box-color"]')!;
    expect(button.querySelector('[part~="color-swatch"]')!.getAttribute("part")).toBe(
      "color-swatch empty",
    );
    expect(button.getAttribute("aria-label")).toBe(t("folders.choose_color"));
  });

  it("keeps the name box open, saving nothing, while its colour square is used, and saves on Enter once focus is back", async () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    onTestFinished(() => outside.remove());
    const { el, root } = await mountTree();
    const sent: unknown[] = [];
    for (const name of ["name-commit", "name-cancel", "name-color"])
      el.addEventListener(name, (event) => sent.push([name, (event as CustomEvent).detail]));
    el.nameDraft = { kind: "create", parentId: null };
    await el.updateComplete;
    await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
    await userEvent.keyboard("Juice");
    const box = root.querySelector<HTMLElementTagNameMap["wt-input"]>(
      'wt-input[name="category-name"]',
    )!;
    const square = root.querySelector<HTMLElement>('[data-test="name-box-color"]')!;
    el.addEventListener("name-color", () => (el.choosingColor = true));
    await userEvent.click(square);
    expect(focusedName(el)).toBe("category-name");
    // Stands in for the menu's chooser, which takes the cursor while it is open and hands it
    // back to the input; that hand-back is pinned in product-browser.test.ts.
    outside.focus();
    expect(sent).toEqual([["name-color", {}]]);
    expect(root.querySelector('wt-input[name="category-name"]')).toBe(box);
    el.choosingColor = false;
    box.shadowRoot!.querySelector("input")!.focus();
    expect(box.value).toBe("Juice");
    await userEvent.keyboard("{Enter}");
    expect(sent).toEqual([
      ["name-color", {}],
      ["name-commit", { name: "Juice" }],
    ]);
  });

  it.each(["touch press cancelled by a scroll", "mouse press dragged off"])(
    "still saves the name box on leaving it after a %s on its colour square",
    async (press) => {
      const outside = document.createElement("button");
      document.body.append(outside);
      onTestFinished(() => outside.remove());
      const { el, root } = await mountTree();
      const sent: unknown[] = [];
      for (const name of ["name-commit", "name-cancel", "name-color"])
        el.addEventListener(name, (event) => sent.push([name, (event as CustomEvent).detail]));
      el.nameDraft = { kind: "create", parentId: null };
      await el.updateComplete;
      await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
      await userEvent.keyboard("Juice");
      const square = root.querySelector<HTMLElement>('[data-test="name-box-color"]')!;
      const at = square.getBoundingClientRect();
      const point = { bubbles: true, composed: true, clientX: at.x + 4, clientY: at.y + 4 };
      if (press === "touch press cancelled by a scroll") {
        square.dispatchEvent(
          new PointerEvent("pointerdown", { ...point, pointerId: 7, pointerType: "touch" }),
        );
        square.dispatchEvent(
          new PointerEvent("pointercancel", { ...point, pointerId: 7, pointerType: "touch" }),
        );
      } else {
        square.dispatchEvent(
          new PointerEvent("pointerdown", { ...point, pointerId: 8, pointerType: "mouse" }),
        );
        square.dispatchEvent(new MouseEvent("mousedown", point));
        outside.dispatchEvent(
          new PointerEvent("pointerup", { bubbles: true, pointerId: 8, pointerType: "mouse" }),
        );
        outside.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      }
      await userEvent.click(outside);
      expect(sent).toEqual([["name-commit", { name: "Juice" }]]);
    },
  );

  it("keeps the cursor in the name box while its colour square is pressed", async () => {
    const { el, root } = await mountTree();
    el.nameDraft = { kind: "create", parentId: null };
    await el.updateComplete;
    await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
    const square = root.querySelector<HTMLElement>('[data-test="name-box-color"]')!;
    const press = new MouseEvent("mousedown", { bubbles: true, composed: true, cancelable: true });
    square.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
  });

  it("opens no colour chooser from the box once its name has been sent", async () => {
    const { el, root } = await mountTree();
    const sent: unknown[] = [];
    for (const name of ["name-commit", "name-color"])
      el.addEventListener(name, (event) => sent.push([name, (event as CustomEvent).detail]));
    el.nameDraft = { kind: "create", parentId: null };
    await el.updateComplete;
    await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
    await userEvent.keyboard("Juice{Enter}");
    await userEvent.click(root.querySelector<HTMLElement>('[data-test="name-box-color"]')!);
    expect(sent).toEqual([["name-commit", { name: "Juice" }]]);
    el.nameError = "That name is taken.";
    await el.updateComplete;
    await userEvent.click(root.querySelector<HTMLElement>('[data-test="name-box-color"]')!);
    expect(sent).toEqual([
      ["name-commit", { name: "Juice" }],
      ["name-color", {}],
    ]);
  });

  it("leaves the name box, and saves it, once focus has come back from its colour chooser", async () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    onTestFinished(() => outside.remove());
    const { el, root } = await mountTree();
    const sent: unknown[] = [];
    for (const name of ["name-commit", "name-cancel", "name-color"])
      el.addEventListener(name, (event) => sent.push([name, (event as CustomEvent).detail]));
    el.nameDraft = { kind: "create", parentId: null };
    await el.updateComplete;
    await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
    await userEvent.keyboard("Juice");
    el.addEventListener("name-color", () => (el.choosingColor = true));
    await userEvent.click(root.querySelector<HTMLElement>('[data-test="name-box-color"]')!);
    outside.focus();
    expect(sent).toEqual([["name-color", {}]]);
    el.choosingColor = false;
    root
      .querySelector<HTMLElementTagNameMap["wt-input"]>('wt-input[name="category-name"]')!
      .shadowRoot!.querySelector("input")!
      .focus();
    outside.focus();
    expect(sent).toEqual([
      ["name-color", {}],
      ["name-commit", { name: "Juice" }],
    ]);
  });

  it("leaves the box's colour square out of the Tab order, so Tab still leaves the box and saves it, and the row's square is a Tab stop", async () => {
    const { el, root } = await mountTree();
    const sent: unknown[] = [];
    for (const name of ["name-commit", "name-cancel", "name-color"])
      el.addEventListener(name, (event) => sent.push([name, (event as CustomEvent).detail]));
    el.nameDraft = { kind: "create", parentId: null };
    await el.updateComplete;
    await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
    expect(root.querySelector<HTMLElement>('[data-test="name-box-color"]')!.tabIndex).toBe(-1);
    expect(root.querySelector<HTMLElement>('[data-test="color-d"]')!.tabIndex).toBe(0);
    await userEvent.keyboard("Juice{Tab}");
    expect(sent).toEqual([["name-commit", { name: "Juice" }]]);
  });

  it.each([
    ["Edit", "edit-small", "edit-product", "small"],
    ["Delete", "delete-small", "delete-product", "small"],
  ])(
    "closes a product row's menu when %s is chosen from it, and sends only that request",
    async (_label, button, request, productId) => {
      const removed = { ...bunVariant, id: "large", name: "Large", active: false };
      const { el } = await mountWidget<ProductList>("dashboard-product-list", {
        addressCategoryId: "c1",
        products: [product({ id: "bun", variants: [bunVariant, removed] })],
      });

      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      const root = await tableRoot(el);
      root.querySelector<HTMLElement>('tr[data-row-key="bun"] .tree-toggle')!.click();
      await table.updateComplete;
      const seen: [string, string][] = [];
      for (const name of ["edit-product", "delete-product"])
        el.addEventListener(name, (event) =>
          seen.push([name, (event as CustomEvent<{ productId: string }>).detail.productId]),
        );
      const menu = root.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
        `[data-test="actions-${productId}"]`,
      )!;
      menu.show();
      expect(menu.querySelector('a[data-test="edit-small"]')?.getAttribute("href")).toBe(
        "/products/product/small/category/c1",
      );
      const popup = menu.shadowRoot!.querySelector("[popover]")!;
      expect(popup.matches(":popover-open")).toBe(true);
      await userEvent.click(root.querySelector<HTMLElement>(`[data-test="${button}"]`)!);
      expect(seen).toEqual([[request, productId]]);
      expect(popup.matches(":popover-open")).toBe(false);
    },
  );

  it.each([
    ["Edit", "edit-bread", "edit-product", "bread"],
    ["Delete", "delete-bread", "delete-product", "bread"],
  ])(
    "closes a top-level product's menu when %s is chosen from it, and sends only that request",
    async (_label, button, request, productId) => {
      const { el, root } = await mountTree({
        products: [
          ...treeProducts(),
          product({ id: "stale", name: "Stale", categoryId: null, active: false }),
        ],
      });

      const seen: [string, string][] = [];
      for (const name of ["edit-product", "delete-product"])
        el.addEventListener(name, (event) =>
          seen.push([name, (event as CustomEvent<{ productId: string }>).detail.productId]),
        );
      const menu = root.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
        `[data-test="actions-${productId}"]`,
      )!;
      menu.show();
      expect(menu.querySelector('a[data-test="edit-bread"]')?.getAttribute("href")).toBe(
        "/products/product/bread",
      );
      const popup = menu.shadowRoot!.querySelector("[popover]")!;
      expect(popup.matches(":popover-open")).toBe(true);
      await userEvent.click(root.querySelector<HTMLElement>(`[data-test="${button}"]`)!);
      expect(seen).toEqual([[request, productId]]);
      expect(popup.matches(":popover-open")).toBe(false);
    },
  );

  it("a rename's box sends a cancel on Esc, and on leaving it blank", async () => {
    const { el } = await mountTree();
    const sent: unknown[] = [];
    el.addEventListener("name-commit", (event) => sent.push((event as CustomEvent).detail));
    el.addEventListener("name-cancel", () => sent.push("cancel"));
    const rename = async () => {
      el.nameDraft = null;
      await el.updateComplete;
      el.nameDraft = { kind: "rename", categoryId: "d" };
      await el.updateComplete;
      await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
    };
    await rename();
    await userEvent.keyboard("Beverages{Escape}");
    await rename();
    await userEvent.keyboard("{Backspace}{Tab}");
    expect(sent).toEqual(["cancel", "cancel"]);
  });

  it("keeps the All products menu closed on an empty Tree until staff open it", async () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    onTestFinished(() => outside.remove());
    outside.focus();
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [],
      categories: [],
    });
    const menu = (await tableRoot(el)).querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
      '[data-test="actions-root"]',
    )!;
    const popup = () => menu.shadowRoot!.querySelector("[popover]")!;
    await menu.updateComplete;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(popup().matches(":popover-open")).toBe(false);
    expect(document.activeElement).toBe(outside);
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    expect(popup().matches(":popover-open")).toBe(true);
    menu.hide();
    el.products = [];
    await el.updateComplete;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(popup().matches(":popover-open")).toBe(false);
  });

  it("leaves the All products menu closed as the first product appears", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [],
      categories: [],
    });
    const popup = async () =>
      (await tableRoot(el))
        .querySelector('[data-test="actions-root"]')!
        .shadowRoot!.querySelector("[popover]")!;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect((await popup()).matches(":popover-open")).toBe(false);
    el.products = [product()];
    await el.updateComplete;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect((await popup()).matches(":popover-open")).toBe(false);
  });
});

describe("a product's variants in the list", () => {
  const cecina = () =>
    product({
      id: "cecina",
      name: "Cured beef cecina",
      categoryId: "deli",
      image: mediaTestReference("abc123.webp"),
      variants: [
        { ...bunVariant, id: "thin", name: "Thin cut", unitPrice: "38.00" },
        { ...bunVariant, id: "thick", name: "Thick cut", unitPrice: "40.00" },
        { ...bunVariant, id: "gone", name: "Old cut", active: false },
      ],
    });
  const loin = () =>
    product({
      id: "loin",
      name: "Cured pork loin",
      categoryId: "deli",
      variants: [{ ...bunVariant, id: "more", name: "More pork" }],
    });

  async function mountDeli(props: Partial<ProductList> = {}) {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        cecina(),
        loin(),
        product({ id: "chorizo", name: "Iberian chorizo", categoryId: "deli" }),
      ],
      categories: [{ id: "deli", name: "Deli", parentId: null, color: null }],
      ...props,
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const root = await tableRoot(el);
    await openRow(el, "folder:deli");
    return { el, table, root };
  }

  async function openVariants(
    root: ShadowRoot,
    table: HTMLElement & { updateComplete: Promise<unknown> },
    key: string,
  ) {
    branchButton(root.querySelector(`tr[data-row-key="${key}"]`)!).click();
    await table.updateComplete;
  }

  const nameCell = (root: ShadowRoot, key: string) => cellUnder(root, key, t("product.name"));

  it.each([
    { width: 390, view: "tree", selecting: true },
    { width: 600, view: "tree", selecting: false },
    { width: 1180, view: "list", selecting: true },
    { width: 1440, view: "list", selecting: false },
  ] as const)(
    "aligns row contents with the first line in $view at $width px (Select: $selecting)",
    async ({ width, view, selecting }) => {
      await page.viewport(width, 844);
      const dish = cecina();
      dish.name =
        "Mushroom croquettes with roasted garlic and aged sheep cheese, served with garden herbs and fresh bread";
      dish.courseId = starters.id;
      if (width === 1440) showColumns("course");
      const { table, root } = await mountTree({
        categories: [{ ...food, id: "deli", name: "House cured meats and cheeses" }],
        courses: [starters],
        products: [dish],
        view,
        selecting,
        reordering: selecting && view === "tree",
      });
      if (view === "tree") {
        table.setExpanded("folder:deli", true);
        await table.updateComplete;
      }
      await vi.waitFor(() => expect(table.hasAttribute("narrow")).toBe(width === 390));
      const row = root.querySelector('tr[data-row-key="cecina"]')!;
      const midpoint = (rect: DOMRect) => (rect.top + rect.bottom) / 2;
      const textLines = (element: Element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return [...range.getClientRects()];
      };
      const [firstLine, nextLine] = textLines(row.querySelector("strong")!);
      expect(nextLine?.top).toBeGreaterThan(firstLine!.top);
      const nameCenter = midpoint(firstLine!);
      const target = row.querySelector('[part~="product-media"]')!;
      const photo = target.querySelector('[part~="media-frame"]')!;
      const menu = row.querySelector("wt-row-actions")!;
      await menu.updateComplete;
      const phone = view === "tree";
      const controls = {
        photo,
        menu: menu.shadowRoot!.querySelector("button")!,
        ...(selecting && { checkbox: row.querySelector('input[type="checkbox"]')! }),
        ...(!phone && { arrow: branchButton(row), available: row.querySelector("wt-switch")! }),
      };
      const offsets = Object.fromEntries(
        Object.entries(controls).map(([key, control]) => [
          key,
          Math.round(midpoint(control.getBoundingClientRect()) - nameCenter),
        ]),
      );
      const [price] = textLines(row.querySelector('[data-test="price"]')!);
      offsets.price = Math.round(midpoint(price!) - nameCenter);
      if (view === "list" && width >= 440) {
        const [category] = textLines(row.querySelector('[part~="category-path-name"]')!);
        offsets.category = Math.round(midpoint(category!) - nameCenter);
      }
      if (width === 1440) {
        const [course] = textLines(cellUnder(root, dish.id, t("product.course")));
        offsets.course = Math.round(midpoint(course!) - nameCenter);
      }
      expect(
        Object.fromEntries(
          Object.entries(offsets).filter(
            ([control, offset]) =>
              Math.abs(offset) > (phone && control === "menu" ? firstLine!.height / 2 : 3),
          ),
        ),
      ).toEqual({});
      const targetHeight = target.getBoundingClientRect().height;
      if (phone) {
        expect(targetHeight).toBeGreaterThanOrEqual(44);
        expect(branchButton(row).getBoundingClientRect().top).toBeGreaterThanOrEqual(nextLine!.top);
      } else expect(targetHeight).toBeCloseTo(row.getBoundingClientRect().height, 0);
    },
  );

  it.each(["en-GB", "es-ES"])("fits the starting columns at 1180 px in %s", async (locale) => {
    setLocale(locale);
    await page.viewport(1180, 844);
    const dish = cecina();
    dish.name = "Mushroom croquettes with roasted garlic and aged sheep cheese";
    dish.modifiers = [{ kind: "extras", id: "extras" }];
    dish.ordering = "not_sold_separately";
    dish.variants[0]!.available = false;
    const { root } = await mountDeli({ products: [dish] });
    const scroll = root.querySelector<HTMLElement>(".scroll")!;
    await vi.waitFor(() => expect(scroll.scrollWidth).toBe(scroll.clientWidth));
    await page.viewport(390, 844);
    await vi.waitFor(() => expect(scroll.scrollWidth).toBe(scroll.clientWidth));
  });

  it("lays out a renamed List row the same as a fresh row with that name", async () => {
    await page.viewport(768, 844);
    const dish = cecina();
    const other = product({ id: "bread", name: "Sourdough bread from the town bakery" });
    const renamed = {
      ...dish,
      name: "Mushroom croquettes with roasted garlic and aged sheep cheese",
    };
    const categories = [{ ...food, id: "deli", name: "Cured meats from local producers" }];
    const draw = (dish: Product) =>
      mountTree({ view: "list", categories, products: [dish, other] });
    const frames = async () => {
      for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
    };
    const existing = await draw(dish);
    await frames();
    existing.el.products = [renamed, other];
    await existing.el.updateComplete;
    await existing.table.updateComplete;
    const fresh = await draw(renamed);
    await frames();
    expect(nameCell(existing.root, dish.id).getBoundingClientRect().width).toBeCloseTo(
      nameCell(fresh.root, dish.id).getBoundingClientRect().width,
      0,
    );
  });

  it.each(["en-GB", "es-ES"])("fits the starting List columns at 560 px in %s", async (locale) => {
    await page.viewport(560, 844);
    setLocale(locale);
    const { root } = await mountTree({
      view: "list",
      products: [cecina(), product({ id: "bread", name: "Sourdough bread" })],
      categories: [{ ...food, id: "deli", name: "House cured meats and cheeses" }],
    });
    const scroll = root.querySelector<HTMLElement>(".scroll")!;
    await vi.waitFor(() => expect(scroll.scrollWidth).toBe(scroll.clientWidth));
  });

  it.each(["en-GB", "es-ES"])(
    "fits the starting List columns beside Filters in %s",
    async (locale) => {
      await page.viewport(1180, 844);
      setLocale(locale);
      const dish = cecina();
      dish.name = "Mushroom croquettes with roasted garlic and aged sheep cheese";
      dish.unitId = "bottle";
      dish.unit = { ...dish.unit, id: dish.unitId, abbreviation: { en: "bottle", es: "bottled" } };
      dish.variants[0]!.unitPrice = "138.00";
      dish.variants[1]!.unitPrice = "144.00";
      const { el, root, table } = await mountTree({
        view: "list",
        products: [dish],
        categories: [{ ...food, id: "deli", name: "House cured meats and cheeses" }],
      });
      el.parentElement!.style.width = "848px";
      const scroll = root.querySelector<HTMLElement>(".scroll")!;
      await vi.waitFor(() => expect(scroll.clientWidth).toBeGreaterThan(800));
      root.querySelector<HTMLButtonElement>(".filters-trigger")!.click();
      await table.updateComplete;
      await vi.waitFor(() => {
        expect(scroll.clientWidth).toBeLessThan(600);
        expect(scroll.scrollWidth).toBe(scroll.clientWidth);
      });
      const price = root.querySelector('tr[data-row-key="cecina"] [data-test="price"]')!;
      const amount = [...price.childNodes].find((node) => node.textContent?.includes("–"))!;
      const dash = amount.textContent!.indexOf("–");
      expect(dash).toBeGreaterThan(0);
      const first = document.createRange();
      first.setStart(amount, 0);
      first.setEnd(amount, dash);
      const second = document.createRange();
      second.setStart(amount, dash + 1);
      second.setEnd(amount, amount.textContent!.length);
      expect(first.getClientRects()).toHaveLength(1);
      expect(second.getClientRects()).toHaveLength(1);
      const unit = root.querySelector('tr[data-row-key="cecina"] [data-test="price-unit"]')!;
      const unitRange = document.createRange();
      unitRange.selectNodeContents(unit);
      expect(unitRange.getClientRects()).toHaveLength(1);
    },
  );

  it("keeps the price and menu in view in the filtered Spanish Tree at 320 px", async () => {
    await page.viewport(320, 844);
    setLocale("es-ES");
    const dish = cecina();
    dish.name = "Mushroom croquettes with roasted garlic and aged sheep cheese";
    dish.available = false;
    dish.unit = { ...dish.unit!, id: "weight", abbreviation: { es: "kg" } };
    dish.unitId = "weight";
    dish.variants[0]!.effective.unitPrice = "1234.50";
    dish.variants[1]!.effective.unitPrice = "12345.75";
    const { el, table, root } = await mountDeli({ selecting: true, products: [dish] });
    el.reordering = true;
    await vi.waitFor(() => expect(table.hasAttribute("phone-rows")).toBe(true));
    expect(table.hasAttribute("narrow")).toBe(true);
    const filter = root.querySelector<WtCombobox>('wt-combobox[data-filter="available"]')!;
    await chooseOption(filter, "no");
    await table.updateComplete;
    const scroll = root.querySelector<HTMLElement>(".scroll")!;
    const row = root.querySelector('tr[data-row-key="cecina"]')!;
    const price = row.querySelector('[data-test="price"]')!.getBoundingClientRect();
    const actions = row.querySelector('td[data-pinned="end"]')!.getBoundingClientRect();
    const name = row.querySelector("strong")!.getBoundingClientRect();
    for (const { left, top } of [name, price])
      expect(root.elementFromPoint(left + 2, top + 2)).toBe(row.querySelector("a.row-activate"));
    expect(price.top).toBeGreaterThanOrEqual(name.bottom);
    expect(price.right).toBeLessThanOrEqual(actions.left);
    expect(scroll.scrollWidth).toBe(scroll.clientWidth);
  });

  it.each(["list", "tree"] as const)(
    "keeps the controls clear while selecting in the phone %s",
    async (view) => {
      await page.viewport(390, 844);
      showColumns("price", "available");
      const { el, table, root } = await mountTree({
        view,
        products: [
          product({ id: "cola", name: "Cola" }),
          product({ id: "ale", name: "Ale", available: false }),
        ],
      });
      await vi.waitFor(() => expect(table.hasAttribute("phone-rows")).toBe(true));
      expect(table.hasAttribute("narrow")).toBe(true);
      await choose(el, "available", "no");
      expect(rowKeys(root).filter((key) => !key.startsWith("folder:"))).toEqual(["ale"]);
      const row = root.querySelector('tr[data-row-key="ale"]')!;
      const price = () => row.querySelector('[data-test="price"]');
      const available = () => row.querySelector("wt-switch");
      const headingHeight = () => root.querySelector("thead")!.getBoundingClientRect().height;
      const normalHeadingHeight = headingHeight();
      expect(price()).not.toBeNull();
      expect(available()).toBeNull();

      el.selecting = true;
      await el.updateComplete;
      await table.updateComplete;
      expect(price()).not.toBeNull();
      expect(available()).toBeNull();
      expect(headingHeight() - normalHeadingHeight).toBeLessThanOrEqual(8);
      expect(table.filterValues("available")).toEqual(["no"]);
      expect(rowKeys(root).filter((key) => !key.startsWith("folder:"))).toEqual(["ale"]);
      expect(JSON.parse(localStorage.getItem("waitron.products.table:columns")!)).toEqual({
        price: true,
        available: true,
      });

      await page.viewport(1280, 844);
      await vi.waitFor(() => expect(available()).not.toBeNull());
      expect(price()).not.toBeNull();
      await page.viewport(390, 844);
      await vi.waitFor(() => expect(available()).toBeNull());
      expect(price()).not.toBeNull();
      el.selecting = false;
      await el.updateComplete;
      await table.updateComplete;
      expect(price()).not.toBeNull();
      expect(available()).toBeNull();
    },
  );

  it.each(["en-GB", "es-ES"])("shows the List defaults at 1180 px in %s", async (locale) => {
    setLocale(locale);
    await page.viewport(1180, 844);
    const dish = cecina();
    dish.name = "Iberian ham croquettes";
    const { el, table } = await mountTree({
      view: "list",
      categories: [
        { ...drinks, name: "Food and drinks served during the evening", color: "indigo" },
        { id: "deli", name: "Cured meats from local producers", parentId: "d", color: null },
        { ...food, name: "Fish" },
      ],
      products: [
        dish,
        product({ id: "fish", name: "Roast fish", categoryId: "f", variants: [bunVariant] }),
      ],
    });
    el.parentElement!.style.width = "848px";
    const root = await tableRoot(el);
    expect(rowKeys(root)).toEqual(["cecina", "fish"]);
    const headings = () =>
      [...root.querySelectorAll("thead th")].map((th) =>
        (th.getAttribute("aria-label") ?? th.textContent!).replace(/[▲▼]/g, "").trim(),
      );
    expect(headings().slice(0, 4)).toEqual([
      t("product.name"),
      t("product.category"),
      t("product.price"),
      t("editor.available"),
    ]);
    const category = cellUnder(root, "cecina", t("product.category"));
    expect(category.textContent!.trim()).toBe(
      "Food and drinks served during the evening › Cured meats from local producers",
    );
    expect(category.querySelector("button")).toBeNull();
    const scroll = root.querySelector<HTMLElement>(".scroll")!;
    const longName = nameCell(root, "cecina");
    await vi.waitFor(() => {
      expect(scroll.clientWidth).toBeGreaterThan(840);
      expect(scroll.scrollWidth).toBe(scroll.clientWidth);
      const swatch = category.querySelector('[part~="color-swatch"]')!;
      const { width, height } = swatch.getBoundingClientRect();
      expect(width).toBeCloseTo(height);
      expect(width).toBeCloseTo(14, 0);
      expect(getComputedStyle(swatch).backgroundColor).toBe(paletteFill(el.shadowRoot!, "indigo"));
      const photo = longName.querySelector('[part~="media-frame"]')!.getBoundingClientRect();
      const name = longName.querySelector("strong")!.getBoundingClientRect();
      expect(name.left).toBeGreaterThan(photo.right);
      expect(name.top).toBeLessThan(photo.bottom);
      const shortCategory = cellUnder(root, "fish", t("product.category"));
      expect(shortCategory.closest("tr")!.offsetHeight).toBeLessThan(53);
      const shortSwatch = shortCategory
        .querySelector('[part~="color-swatch"]')!
        .getBoundingClientRect();
      const shortMedia = nameCell(root, "fish")
        .querySelector('[part~="product-media"]')!
        .getBoundingClientRect();
      expect(
        Math.abs(shortSwatch.top + shortSwatch.height / 2 - shortMedia.top - shortMedia.height / 2),
      ).toBeLessThan(2);
      const toggle = nameCell(root, "fish")
        .querySelector('[part~="variant-toggle"]')!
        .getBoundingClientRect();
      expect(
        Math.abs(toggle.top + toggle.height / 2 - shortMedia.top - shortMedia.height / 2),
      ).toBeLessThan(2);
    });
    await openVariants(root, table, "cecina");
    expect(cellUnder(root, "cecina:thin", t("product.category")).textContent?.trim()).toBe("");
    el.parentElement!.style.width = "356px";
    await vi.waitFor(() => expect(headings()).not.toContain(t("product.category")));
    expect(root.querySelector('wt-combobox[data-filter="category"]')).not.toBeNull();
    await vi.waitFor(() => {
      expect(scroll.scrollWidth).toBe(scroll.clientWidth);
      const compact = nameCell(root, "cecina");
      const category = compact.querySelector('[part="phone-row-detail"]')!;
      expect(category.textContent?.trim()).toContain(
        "Food and drinks served during the evening › Cured meats from local producers",
      );
      expect(category.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        compact.querySelector('[part="phone-row-title"]')!.getBoundingClientRect().bottom - 1,
      );
    });
  });

  it("shows Category once when a phone List has its Category column customised on", async () => {
    await page.viewport(390, 844);
    showColumns("category");
    const { table, root } = await mountTree({ view: "list" });
    await vi.waitFor(() => expect(table.hasAttribute("narrow")).toBe(true));
    const row = root.querySelector('tr[data-row-key="lager"]')!;
    expect(row.querySelector('[part="phone-row-detail"]')?.textContent?.trim()).toBe(
      "Drinks › Beer",
    );
    expect(row.textContent!.match(/Drinks › Beer/g)).toHaveLength(1);
  });

  it("filters products through category descendants in List", async () => {
    const { table, root } = await mountTree({ view: "list" });
    await chooseOption(root.querySelector<WtCombobox>('wt-combobox[data-filter="category"]')!, "d");
    await table.updateComplete;
    expect(rowKeys(root)).toEqual(["cola", "lager"]);
  });

  it("sorts List products by Category with each variant still under its product", async () => {
    const { table, root } = await mountTree({
      view: "list",
      products: [
        product({ id: "apple", name: "Apple", categoryId: "f" }),
        product({ id: "water", name: "Water", categoryId: "d", variants: [bunVariant] }),
      ],
    });
    expect(rowKeys(root)).toEqual(["apple", "water"]);
    await openVariants(root, table, "water");
    root.querySelector<HTMLButtonElement>('button[data-sort="category"]')!.click();
    await table.updateComplete;
    expect(rowKeys(root)).toEqual(["water", `water:${bunVariant.id}`, "apple"]);
  });

  it("draws a small, muted arrow on a product with variants, at its arrow box's end", async () => {
    const { root } = await mountDeli();
    const arrow = root.querySelector<HTMLElement>('tr[data-row-key="cecina"] .tree-toggle')!;
    const name = nameCell(root, "cecina").querySelector("strong")!;
    const style = getComputedStyle(arrow);
    expect(parseFloat(style.fontSize)).toBeLessThan(parseFloat(getComputedStyle(name).fontSize));
    expect(style.color).toBe(
      getComputedStyle(nameCell(root, "cecina").querySelector('[data-test="variant-count"]')!)
        .color,
    );
    const grip = nameCell(root, "cecina").closest("tr")!.querySelector<HTMLElement>(".drag-grip")!;
    const glyph = document.createRange();
    glyph.selectNodeContents(arrow);
    // The arrow stays at its box's trailing edge; the grip is in the preceding column.
    expect(arrow.getBoundingClientRect().right - glyph.getBoundingClientRect().right).toBeLessThan(
      arrow.getBoundingClientRect().width / 2,
    );
    expect(grip.getBoundingClientRect().right).toBeLessThan(arrow.getBoundingClientRect().left);
  });

  it("draws a product's variant arrow small and muted, in the browser's own button font", async () => {
    const { el, root } = await mountDeli();
    const arrow = root.querySelector<HTMLElement>('tr[data-row-key="cecina"] .tree-toggle')!;
    const probe = document.createElement("span");
    probe.style.color = "var(--wt-color-text-muted)";
    probe.style.fontSize = "var(--wt-font-size-sm)";
    probe.style.paddingInlineEnd = "var(--wt-space-1)";
    // A button no author style reaches carries the browser's own button font, which a product's arrow keeps.
    const host = document.createElement("div");
    const plainButton = host
      .attachShadow({ mode: "open" })
      .appendChild(document.createElement("button"));
    el.parentElement!.append(probe, host);
    onTestFinished(() => {
      probe.remove();
      host.remove();
    });
    const style = getComputedStyle(arrow);
    const want = getComputedStyle(probe);
    expect({
      color: style.color,
      fontSize: style.fontSize,
      paddingInlineEnd: style.paddingInlineEnd,
      textAlign: style.textAlign,
      fontFamily: style.fontFamily,
    }).toEqual({
      color: want.color,
      fontSize: want.fontSize,
      paddingInlineEnd: want.paddingInlineEnd,
      textAlign: "end",
      fontFamily: getComputedStyle(plainButton).fontFamily,
    });
  });

  it.each([
    ["en", "2 variants", "1 variant"],
    ["es", "2 variantes", "1 variante"],
  ])(
    "says how many variants a product has beside its name, leaving removed ones out (%s)",
    async (locale, two, one) => {
      setLocale(locale);
      const { root } = await mountDeli();
      const count = (key: string) =>
        nameCell(root, key).querySelector<HTMLElement>('[data-test="variant-count"]');
      expect(count("cecina")!.textContent!.trim()).toBe(two);
      expect(count("loin")!.textContent!.trim()).toBe(one);
      expect(count("chorizo")).toBeNull();
      const name = nameCell(root, "cecina").querySelector("strong")!.getBoundingClientRect();
      const box = count("cecina")!.getBoundingClientRect();
      expect(box.top).toBeLessThan(name.bottom);
      expect(box.left).toBeGreaterThan(name.right);
      expect(getComputedStyle(count("cecina")!).color).not.toBe(
        getComputedStyle(nameCell(root, "cecina").querySelector("strong")!).color,
      );
    },
  );

  it.each([1280, 390])(
    "indents each opened variant's name past its product's, in normal weight, on a band (%i px)",
    async (width) => {
      const before = { width: window.innerWidth, height: window.innerHeight };
      try {
        await page.viewport(width, 844);
        const { table, root } = await mountDeli();
        await openVariants(root, table, "cecina");
        for (let i = 0; i < 3; i += 1) await new Promise(requestAnimationFrame);
        expect(table.hasAttribute("narrow")).toBe(width === 390);
        expect(rowKeys(root)).toEqual([
          "folder:deli",
          "cecina",
          "cecina:thin",
          "cecina:thick",
          "loin",
          "chorizo",
        ]);
        const productName = nameCell(root, "cecina").querySelector("strong")!;
        for (const key of ["cecina:thin", "cecina:thick"]) {
          const name = nameCell(root, key).querySelector<HTMLElement>(
            '[part~="variant-name"], [part="phone-variant-name"]',
          )!;
          const text = document.createRange();
          text.selectNodeContents(name);
          expect(
            text.getBoundingClientRect().left - productName.getBoundingClientRect().left,
            key,
          ).toBeCloseTo(width === 390 ? 12 : 16, 0);
          expect(getComputedStyle(name).fontWeight).toBe("400");
          expect(getComputedStyle(productName).fontWeight).toBe(width === 390 ? "600" : "400");
          const row = root.querySelector(`tr[data-row-key="${key}"]`)!;
          expect(row.matches(".joined")).toBe(true);
        }
        expect(root.querySelector('tr[data-row-key="cecina"]')!.matches(".joined")).toBe(false);
        const scroll = root.querySelector<HTMLElement>(".scroll")!;
        expect(scroll.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
      } finally {
        await page.viewport(before.width, before.height);
      }
    },
  );

  it("shows a variant's price, availability, menu and effective allergens, leaving its other cells empty", async () => {
    showColumns("allergens", "dietary", "modifiers", "ordering");
    setLocale("en");
    // Thin cut is sold out while its product is not, so its Availability cell is its own.
    const soldOutThin = cecina();
    soldOutThin.variants = soldOutThin.variants.map((variant) =>
      variant.id === "thin" ? { ...variant, available: false } : variant,
    );
    const { el, table, root } = await mountDeli({
      products: [soldOutThin],
    });
    await openVariants(root, table, "cecina");
    for (const header of [
      t("editor.modifiers"),
      t("product.ordering"),
      t("product.dietary_info"),
    ]) {
      const cell = cellUnder(root, "cecina:thin", header);
      expect(cell.textContent!.trim(), header).toBe("");
      expect(cell.querySelector("*"), header).toBeNull();
    }
    const allergens = cellUnder(
      root,
      "cecina:thin",
      t("product.allergens"),
    ).querySelector<HTMLElement>('[data-test="allergen-state"]')!;
    expect(allergens.textContent!.trim()).toBe("Not reviewed");
    el.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
    expect(getComputedStyle(allergens).color).toBe("rgb(7, 8, 9)");
    expect(getComputedStyle(allergens).fontStyle).toBe("normal");
    expect(
      cellUnder(root, "cecina:thin", t("product.price")).querySelector('[data-test="price"]')!
        .textContent,
    ).toContain("38.00");
    expect(
      cellUnder(root, "cecina:thin", t("editor.available")).querySelector("wt-switch")?.checked,
    ).toBe(false);
    expect(
      cellUnder(root, "cecina", t("editor.available")).querySelector("wt-switch")?.checked,
    ).toBe(true);
    const name = cellUnder(root, "cecina:thin", t("product.name"));
    expect(name.querySelector('[data-test="availability-badge"]')?.textContent?.trim()).toBe(
      "Unavailable",
    );
    expect(root.querySelector('[data-test="actions-thin"]')).not.toBeNull();
  });

  describe("lists a product's variants in the product's own order, whatever sorts the table", () => {
    // Each product's stored order differs from its name order (number-aware or not), from its id
    // order, and from every price sort, so only keeping the order the product holds passes.
    const products = () => [
      product({
        id: "solo",
        name: "Tenderloin",
        variants: [
          { ...bunVariant, id: "b", name: "450g", unitPrice: "20.00" },
          { ...bunVariant, id: "c", name: "250g", unitPrice: "30.00" },
          { ...bunVariant, id: "a", name: "350g", unitPrice: "10.00" },
        ],
      }),
      product({
        id: "portion",
        name: "Octopus",
        variants: [
          { ...bunVariant, id: "z", name: "Portion 10", unitPrice: "1.00" },
          { ...bunVariant, id: "y", name: "0,25 kg", unitPrice: "5.00" },
          { ...bunVariant, id: "m", name: "Portion 2", unitPrice: "9.00" },
          { ...bunVariant, id: "x", name: "0,5 kg", unitPrice: "3.00" },
        ],
      }),
    ];

    async function mountOpen() {
      const { el } = await mountWidget<ProductList>("dashboard-product-list", {
        products: products(),
      });
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      const root = await tableRoot(el);
      for (const id of ["solo", "portion"]) await openVariants(root, table, id);
      return { table, root };
    }

    const variantsOf = (root: ShadowRoot, id: string) =>
      rowKeys(root).filter((key) => key.startsWith(`${id}:`));
    const expectProductOrder = (root: ShadowRoot) => {
      expect(variantsOf(root, "solo")).toEqual(["solo:b", "solo:c", "solo:a"]);
      expect(variantsOf(root, "portion")).toEqual([
        "portion:z",
        "portion:y",
        "portion:m",
        "portion:x",
      ]);
    };

    it("under the Name sort, either way", async () => {
      const { table, root } = await mountOpen();
      expectProductOrder(root);
      root.querySelector<HTMLButtonElement>('button[data-sort="name"]')!.click();
      await table.updateComplete;
      expect(table.sortDirection).toBe("descending");
      expect(rowKeys(root).indexOf("solo")).toBeLessThan(rowKeys(root).indexOf("portion"));
      expectProductOrder(root);
    });

    it("under another column's sort", async () => {
      const { table, root } = await mountOpen();
      root.querySelector<HTMLButtonElement>('button[data-sort="price"]')!.click();
      await table.updateComplete;
      expect(table.sortKey).toBe("price");
      expectProductOrder(root);
    });

    it("under a sort restored from an earlier visit", async () => {
      sessionStorage.setItem(
        "waitron.products.table",
        JSON.stringify({ sortKey: "price", sortDirection: "descending" }),
      );
      const { table, root } = await mountOpen();
      expect([table.sortKey, table.sortDirection]).toEqual(["price", "descending"]);
      expectProductOrder(root);
    });

    it("without changing the order the product holds them in", async () => {
      const { el } = await mountWidget<ProductList>("dashboard-product-list", {
        products: products(),
      });
      expect(el.products[0]!.variants.map(({ id }) => id)).toEqual(["b", "c", "a"]);
    });
  });
});

describe("the product list with sticky headings", () => {
  const longList = () => [
    ...Array.from({ length: 12 }, (_, index) =>
      product({ id: `d-${index}`, name: `Drink ${index}`, categoryId: "d" }),
    ),
    ...Array.from({ length: 12 }, (_, index) =>
      product({ id: `f-${index}`, name: `Food ${index}`, categoryId: "f" }),
    ),
  ];
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

  async function mountBounded(props: Partial<ProductList> = {}) {
    const { el, host } = await mountWidget<ProductList>("dashboard-product-list", {
      categories: [drinks, food],
      products: longList(),
      ...props,
    });
    host.style.display = "flex";
    host.style.flexDirection = "column";
    host.style.setProperty("--wt-table-max", "600px");
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const root = await tableRoot(el);
    await el.revealProduct("f-11");
    await el.revealProduct("d-11");
    await frame();
    return { el, host, table, root, scroll: root.querySelector<HTMLElement>(".scroll")! };
  }

  it("grows with the rows without a cap", async () => {
    const { el, scroll } = await mountBounded();
    el.parentElement!.style.removeProperty("--wt-table-max");
    await frame();
    expect(scroll.scrollHeight).toBe(scroll.clientHeight);
  });

  it("uses the inherited cap and keeps the toolbar and headings in place while the rows scroll", async () => {
    const { table, root, scroll } = await mountBounded();
    expect(scroll.getBoundingClientRect().bottom).toBeCloseTo(
      table.getBoundingClientRect().bottom,
      0,
    );
    expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight);
    const toolbar = root.querySelector(".table-toolbar")!;
    const name = root.querySelector<HTMLElement>("thead th")!;
    const before = [toolbar, name].map((item) => item.getBoundingClientRect().toJSON());
    scroll.scrollTop = scroll.scrollHeight;
    await frame();
    expect(scroll.scrollTop).toBeGreaterThan(0);
    expect([toolbar, name].map((item) => item.getBoundingClientRect().toJSON())).toEqual(before);
    const box = name.getBoundingClientRect();
    const hit = root.elementFromPoint(box.x + 8, box.y + box.height / 2);
    expect(hit !== null && name.contains(hit)).toBe(true);
  });

  it("brings a refused name back below the headings and preserves the caret for retry", async () => {
    const { el, root, scroll } = await mountBounded();
    const sent: unknown[] = [];
    el.addEventListener("name-commit", (event) => sent.push((event as CustomEvent).detail));
    el.nameDraft = { kind: "rename", categoryId: "d" };
    await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
    await userEvent.keyboard("New name{ArrowLeft}{Enter}");
    const box = root.querySelector('wt-input[name="category-name"]')!;
    const input = box.shadowRoot!.querySelector("input")!;
    const heading = root.querySelector("thead th")!;
    scroll.scrollTop = scroll.scrollHeight;
    await frame();
    expect(input.getBoundingClientRect().bottom).toBeLessThan(
      heading.getBoundingClientRect().bottom,
    );
    el.nameError = "That name is taken.";
    await vi.waitFor(() => {
      expect(input.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        heading.getBoundingClientRect().bottom,
      );
      expect(
        box.shadowRoot!.querySelector("[data-error]")!.getBoundingClientRect().bottom,
      ).toBeLessThanOrEqual(scroll.getBoundingClientRect().bottom);
    });
    expect(input.value).toBe("New name");
    expect(input.selectionStart).toBe(7);
    await userEvent.keyboard("{Enter}");
    expect(sent).toEqual([{ name: "New name" }, { name: "New name" }]);
  });

  it("reveals a product below the headings, not under them", async () => {
    const { el, root, scroll } = await mountBounded();
    scroll.scrollTop = scroll.scrollHeight;
    await frame();
    await el.revealProduct("d-0");
    await frame();
    const row = root.querySelector('tr[data-row-key="d-0"]')!.getBoundingClientRect();
    expect(row.top).toBeGreaterThanOrEqual(
      root.querySelector("thead th")!.getBoundingClientRect().bottom - 0.5,
    );
    expect(row.bottom).toBeLessThanOrEqual(scroll.getBoundingClientRect().bottom);
  });
});

describe("the Products tree's Name column", () => {
  const deep = { id: "g", name: "Grill", parentId: "m", color: null };
  const meat = { id: "m", name: "Meat", parentId: "f", color: null };
  const tenderloin = () =>
    product({
      id: "loin",
      name: "Tenderloin",
      categoryId: "m",
      image: "loin.png",
      variants: [{ ...bunVariant, id: "s250", name: "Tenderloin 250g", unitPrice: "12.00" }],
    });

  const deepProducts = () => [
    product({ id: "cola", name: "Cola", categoryId: "d" }),
    product({ id: "salad", name: "Salad", categoryId: "f", image: "salad.png" }),
    product({ id: "chop", name: "Chop", categoryId: "m" }),
    tenderloin(),
    product({ id: "ribs", name: "Ribs", categoryId: "g" }),
    product({ id: "bread", name: "Bread", categoryId: null }),
  ];

  async function mountDeep(props: Partial<ProductList> = {}) {
    setLocale("en");
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      categories: [drinks, food, meat, deep],
      products: deepProducts(),
      ...props,
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    for (const key of ["folder:d", "folder:f", "folder:m", "folder:g", "loin"]) {
      table.setExpanded(key, true);
      await table.updateComplete;
    }
    return { el, table, root: table.shadowRoot! };
  }

  /** Where each piece of a row's Name cell starts and where its middle is, in CSS px. */
  function pieces(root: ShadowRoot, key: string) {
    const row = root.querySelector(`tr[data-row-key="${key}"]`)!;
    const cell = row.querySelector("td:not(.select)")!;
    const box = (element: Element | null) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return { left: rect.left, middle: rect.top + rect.height / 2 };
    };
    const name = cell.querySelector('strong, [part="variant-name"], [part="phone-variant-name"]')!;
    const text = document.createRange();
    text.selectNodeContents(name);
    return {
      level: Number(row.getAttribute("aria-level")),
      grip: box(row.querySelector('.drag-grip, [part="grip-space"]')),
      media: box(cell.querySelector('[part~="color-swatch"]')),
      name: box({ getBoundingClientRect: () => text.getBoundingClientRect() } as Element)!,
    };
  }

  const ROWS = [
    "root",
    "folder:d",
    "cola",
    "folder:f",
    "salad",
    "folder:m",
    "chop",
    "loin",
    "folder:g",
    "ribs",
    "bread",
  ];

  it.each([false, true])(
    "starts every name one even step further in per level, folders, products and the root alike (selecting: %s)",
    async (selecting) => {
      const { root } = await mountDeep({ selecting });
      const all = ROWS.map((key) => ({ key, ...pieces(root, key === "root" ? ROOT_KEY : key) }));
      const step = all.find(({ level }) => level === 2)!.name.left - all[0]!.name.left;
      expect(step).toBeGreaterThan(0);
      for (const row of all) {
        const expected = all[0]!.name.left + (row.level - 1) * step;
        expect(row.name.left, row.key).toBeCloseTo(expected, 0);
      }
      // The grip and the colour square or photo sit in the same slots on every row of one level.
      for (const row of all) {
        const twin = all.find((other) => other.level === row.level && other.key !== row.key);
        if (!twin) continue;
        expect(row.grip!.left, row.key).toBeCloseTo(twin.grip!.left, 0);
        expect(row.media!.left, row.key).toBeCloseTo(twin.media!.left, 0);
      }
    },
  );

  it("starts a variant's name one level past its product's name", async () => {
    const { root } = await mountDeep();
    expect(pieces(root, "loin:s250").name.left - pieces(root, "loin").name.left).toBeCloseTo(16, 0);
  });

  it("lines each row's grip, colour square or photo and name up on one middle", async () => {
    const { root } = await mountDeep();
    for (const key of ROWS.slice(1)) {
      const { grip, media, name } = pieces(root, key);
      expect(Math.abs(grip!.middle - media!.middle), key).toBeLessThanOrEqual(3);
      expect(Math.abs(name.middle - media!.middle), key).toBeLessThanOrEqual(3);
    }
  });

  it.each([false, true])(
    "puts the Name heading over the first name in the column (selecting: %s)",
    async (selecting) => {
      const { root } = await mountDeep({ selecting });
      const heading = root.querySelector('[part="column-heading-name"]')!;
      expect(heading.getBoundingClientRect().left).toBeCloseTo(pieces(root, ROOT_KEY).name.left, 0);
    },
  );

  it.each([560, 1180])(
    "keeps the photo target beside every line of a wrapped Tree name at %i px",
    async (width) => {
      await page.viewport(width, 844);
      const dish = product({
        id: "croquettes",
        name: "Homemade croquettes with roast garlic and aged sheep cheese, served with seasonal vegetables and bread",
        image: "croquettes.png",
        categoryId: "g",
      });
      const { root } = await mountDeep({ products: [...deepProducts(), dish], reordering: false });
      const row = root.querySelector('tr[data-row-key="croquettes"]')!;
      const name = document.createRange();
      name.selectNodeContents(row.querySelector("strong")!);
      const media = row.querySelector('[part~="product-media"]')!.getBoundingClientRect();
      const lines = [...name.getClientRects()];
      expect(lines.length).toBeGreaterThan(1);
      for (const line of lines) {
        if (width === 560) expect(line.right).toBeLessThanOrEqual(media.left);
        else expect(line.left).toBeGreaterThanOrEqual(media.right);
        const hit = root.elementFromPoint(line.left + 1, line.top + line.height / 2);
        expect(hit?.closest('[part~="product-media"]') ?? null).toBeNull();
      }
    },
  );

  it("keeps a product's photo at laptop width", async () => {
    const restore = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(1280, 844);
      const { table, root } = await mountDeep();
      for (let i = 0; i < 3; i += 1) await new Promise(requestAnimationFrame);
      expect(table.hasAttribute("narrow")).toBe(false);
      const photo = root.querySelector<HTMLElement>(
        'tr[data-row-key="loin"] [part~="thumb-frame"]',
      )!;
      expect(photo.getBoundingClientRect().width).toBeGreaterThan(0);
    } finally {
      await page.viewport(restore.width, restore.height);
    }
  });

  describe("at phone width", () => {
    let restore: { width: number; height: number };
    beforeEach(async () => {
      restore = { width: window.innerWidth, height: window.innerHeight };
      await page.viewport(390, 844);
    });
    afterEach(async () => {
      await page.viewport(restore.width, restore.height);
    });

    async function mountPhone(props: Partial<ProductList> = {}) {
      const mounted = await mountDeep(props);
      for (let i = 0; i < 3; i += 1) await new Promise(requestAnimationFrame);
      expect(mounted.table.hasAttribute("narrow")).toBe(true);
      return mounted;
    }

    const PRODUCTS = new Set(["cola", "salad", "chop", "loin", "ribs", "bread"]);

    it("shows compact photos, swatches and category counts in the Tree", async () => {
      const { root } = await mountPhone();
      const photos = [
        ...root.querySelectorAll<HTMLElement>('[part~="thumb-frame"], [part~="thumb-placeholder"]'),
      ];
      expect(photos.length).toBe(PRODUCTS.size + 1);
      for (const photo of photos) expect(photo.getBoundingClientRect().width).toBeCloseTo(30);
      for (const key of PRODUCTS) {
        const grip = root.querySelector(`tr[data-row-key="${key}"] .drag-grip`)!;
        expect(grip.closest("td")).toBe(grip.closest("tr")!.querySelector("td"));
        const cell = grip.closest("tr")!.querySelector(".tree-cell")!;
        expect(cell.querySelector(".tree-toggle, .tree-arrow")).toBeNull();
        expect(pieces(root, key).name.left, key).toBeLessThan(pieces(root, key).media!.left);
      }
      for (const key of [ROOT_KEY, "folder:d", "folder:f", "folder:m", "folder:g"]) {
        const row = root.querySelector(`tr[data-row-key="${key}"]`)!;
        expect(
          row.querySelector('[part~="color-swatch"]')!.getBoundingClientRect().width,
        ).toBeCloseTo(30);
        const count = row.querySelector('[part="phone-row-disclosure"]')!.getBoundingClientRect();
        expect(count.width).toBeGreaterThan(1);
        expect(count.height).toBeGreaterThan(1);
      }
    });

    it("keeps the rename swatch tappable beside the name field across the row", async () => {
      const { el, root, table } = await mountPhone({ reordering: false });
      el.nameDraft = { kind: "rename", categoryId: "d" };
      el.nameError = "Choose a different name for this category";
      await el.updateComplete;
      await table.updateComplete;
      const row = root.querySelector('tr[data-row-key="folder:d"]')!;
      const swatch = row.querySelector<HTMLButtonElement>('[data-test="name-box-color"]')!;
      const box = row.querySelector('wt-input[name="category-name"]')!;
      const target = swatch.getBoundingClientRect();
      const bounds = row.getBoundingClientRect();
      expect(target.top).toBeCloseTo(bounds.top, 0);
      expect(target.bottom).toBeCloseTo(bounds.bottom, 0);
      expect(target.right).toBeLessThanOrEqual(box.getBoundingClientRect().left);
      const choose = vi.fn();
      el.addEventListener("name-color", choose);
      const hit = root.elementFromPoint(target.left + target.width / 2, target.bottom - 2);
      expect(hit?.closest("button")).toBe(swatch);
      swatch.click();
      expect(choose).toHaveBeenCalledTimes(1);
    });

    it("opens a wrapped row's photo editor from the top and bottom of the target", async () => {
      const dish = product({
        id: "croquettes",
        name: "Homemade croquettes with roast garlic and pieces of aged cured ham",
        image: "croquettes.png",
      });
      const { el, root } = await mountPhone({
        products: [dish],
        categories: [],
        reordering: false,
      });
      const row = root.querySelector('tr[data-row-key="croquettes"]')!;
      const media = row.querySelector<HTMLElement>('[part~="product-media"]')!;
      const edit = vi.fn();
      el.addEventListener("edit-product", edit);
      expect(row.getBoundingClientRect().height).toBeGreaterThan(53);
      const box = media.getBoundingClientRect();
      const bounds = row.getBoundingClientRect();
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.top).toBeGreaterThanOrEqual(bounds.top - 0.5);
      expect(box.bottom).toBeLessThanOrEqual(bounds.bottom);
      for (const y of [box.top + 2, box.bottom - 2]) {
        const hit = root.elementFromPoint(box.left + box.width / 2, y);
        expect(hit?.closest("a")).toBe(media);
        (hit as HTMLElement).click();
      }
      expect(edit.mock.calls.map(([event]) => event.detail)).toEqual([
        { productId: "croquettes", field: "image" },
        { productId: "croquettes", field: "image" },
      ]);
    });

    it.each(
      [false, true].flatMap((selecting) =>
        [true, false].map((reordering) => ({ selecting, reordering })),
      ),
    )(
      "steps category and product names in evenly per level with media slots (selecting: $selecting, reordering: $reordering)",
      async ({ selecting, reordering }) => {
        const { root } = await mountPhone({ selecting, reordering });
        const all = ROWS.map((key) => ({ key, ...pieces(root, key === "root" ? ROOT_KEY : key) }));
        const step = all.find(({ key }) => key === "folder:d")!.name.left - all[0]!.name.left;
        expect(step).toBeGreaterThan(0);
        expect(root.querySelector('[part~="folder-frame"]')!.getBoundingClientRect().width).toBe(
          44,
        );
        for (const row of all) {
          const expected = all[0]!.name.left + (row.level - 1) * step;
          expect(row.name.left, row.key).toBeCloseTo(expected, 0);
        }
      },
    );

    it("fits a long name within the Name column and beside its photo", async () => {
      const long = product({
        id: "fritters",
        name: "Homemade croquettes with old cured ham chunks",
        categoryId: "m",
        image: "fritters.png",
      });
      const { root } = await mountPhone({ products: [...deepProducts(), long] });
      // The names are fitted a frame after the table turns narrow.
      for (let i = 0; i < 2; i += 1) await new Promise(requestAnimationFrame);
      const name = root.querySelector<HTMLElement>(
        'tr[data-row-key="fritters"] [part="phone-row-title"]',
      )!;
      const cell = name.closest("td")!;
      expect(root.querySelector<HTMLElement>(".scroll")!.scrollLeft).toBe(0);
      const right =
        cell.getBoundingClientRect().right - parseFloat(getComputedStyle(cell).paddingInlineEnd);
      const text = document.createRange();
      text.selectNodeContents(name.querySelector("strong")!);
      expect(text.getClientRects().length).toBeGreaterThan(1);
      expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(right + 1);
    });

    it.each([false, true])(
      "keeps the Name heading over its column at phone width (selecting: %s)",
      async (selecting) => {
        const { root } = await mountPhone({ selecting });
        const heading = root.querySelector<HTMLElement>('thead th button[data-sort="name"]')!;
        heading.focus();
        const next = root.querySelector<HTMLElement>('thead th[data-pinned="end"]')!;
        const nameLeft = pieces(root, ROOT_KEY).name.left;
        const labelLeft = heading
          .querySelector('[part="column-heading-name"]')!
          .getBoundingClientRect().left;
        if (selecting) expect(labelLeft).toBeLessThanOrEqual(nameLeft);
        else expect(labelLeft).toBeCloseTo(nameLeft, 0);
        expect(heading.getBoundingClientRect().right).toBeLessThanOrEqual(
          next.getBoundingClientRect().left,
        );
      },
    );
  });

  describe("with reordering off", () => {
    async function at(width: number, body: () => Promise<void>) {
      const restore = { width: window.innerWidth, height: window.innerHeight };
      try {
        await page.viewport(width, 844);
        await body();
      } finally {
        await page.viewport(restore.width, restore.height);
      }
    }

    async function mountOff(width: number) {
      const mounted = await mountDeep({ reordering: false });
      await vi.waitFor(() => expect(mounted.table.hasAttribute("narrow")).toBe(width < 440));
      for (let i = 0; i < 2; i += 1) await new Promise(requestAnimationFrame);
      return mounted;
    }

    it.each([1280, 390])("draws no grip and no grip space on any row at %i px", (width) =>
      at(width, async () => {
        const { root } = await mountOff(width);
        expect(root.querySelectorAll("tbody tr[data-row-key]").length).toBe(ROWS.length + 1);
        expect(root.querySelector('.drag-grip, [part~="grip-space"]')).toBeNull();
      }),
    );

    it("lifts nothing for a mouse press-and-move on a product or a category", async () => {
      const { el, root } = await mountDeep({ reordering: false });
      const offered: string[][] = [];
      el.addEventListener("drag-items", (event) =>
        offered.push((event as CustomEvent<{ keys: string[] }>).detail.keys),
      );
      const press = (target: Element, pointerId: number, pointerType: string) => {
        const box = target.getBoundingClientRect();
        for (const [type, dy] of [
          ["pointerdown", 0],
          ["pointermove", 40],
        ] as const)
          target.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              composed: true,
              pointerId,
              pointerType,
              clientX: box.x + 8,
              clientY: box.y + 8 + dy,
            }),
          );
      };
      press(root.querySelector('tr[data-row-key="bread"] [part~="product-cell"]')!, 1, "mouse");
      press(root.querySelector('tr[data-row-key="folder:f"] [part~="folder-cell"]')!, 2, "mouse");
      press(root.querySelector('tr[data-row-key="cola"] [part~="product-cell"]')!, 3, "touch");
      expect(offered).toEqual([]);
      expect(root.querySelector('[part~="dragging"]')).toBeNull();
      document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1 }));
    });

    it.each([1280, 390])("puts the Name heading over All products' name at %i px", (width) =>
      at(width, async () => {
        const { root } = await mountOff(width);
        const heading = root.querySelector('[part="column-heading-name"]')!;
        if (width === 390) heading.closest("button")!.focus();
        expect(heading.getBoundingClientRect().left).toBeCloseTo(
          pieces(root, ROOT_KEY).name.left,
          0,
        );
      }),
    );

    it.each([1280, 390])("starts a variant's name past its product's at %i px", (width) =>
      at(width, async () => {
        const { root } = await mountOff(width);
        expect(pieces(root, "loin:s250").name.left - pieces(root, "loin").name.left).toBeCloseTo(
          width === 390 ? 12 : 16,
          0,
        );
      }),
    );

    it("ends a drag held when the mode turns off, sending no drop and leaving no row marked", async () => {
      const { el, root } = await mountDeep();
      const drops: unknown[] = [];
      el.addEventListener("drop-items", (event) => drops.push((event as CustomEvent).detail));
      const at = (target: Element, type: string, over: Element = target) => {
        const box = over.getBoundingClientRect();
        target.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            composed: true,
            cancelable: true,
            pointerId: 1,
            clientX: box.x + 8,
            clientY: box.y + 8,
          }),
        );
      };
      const bread = root.querySelector('tr[data-row-key="bread"] [part~="product-cell"]')!;
      const food = root.querySelector('tr[data-row-key="folder:f"] [part~="folder-cell"]')!;
      at(bread, "pointerdown");
      at(food, "pointermove");
      await el.updateComplete;
      expect(root.querySelector('[part~="dragging"]')).not.toBeNull();
      el.reordering = false;
      await el.updateComplete;
      at(food, "pointerup");
      await el.updateComplete;
      expect(drops).toEqual([]);
      expect(root.querySelector('[part~="dragging"]')).toBeNull();
      expect(el.shadowRoot!.querySelector(".drag-copy")).toBeNull();
    });
  });

  it("shows no Main category column and offers none in Customise", async () => {
    const { root } = await mountDeep();
    const headings = [...root.querySelectorAll("thead th")].map((th) => th.textContent!.trim());
    expect(headings).not.toContain(t("editor.main_category"));
    expect(root.querySelector('input[data-column="reporting-category"]')).toBeNull();
  });

  it("ignores the old Main category column's key in a saved column choice and order, and applies the rest", async () => {
    localStorage.setItem(
      "waitron.products.table:columns",
      JSON.stringify({
        "reporting-category": true,
        modifiers: false,
        course: true,
        ordering: true,
      }),
    );
    localStorage.setItem(
      "waitron.products.table:column-order",
      JSON.stringify(["reporting-category", "price", "ordering"]),
    );
    const { root } = await mountDeep();
    const headings = [...root.querySelectorAll("thead th:not(.select)")].map((th) =>
      th.textContent!.replace(/[▲▼]/g, "").trim(),
    );
    expect(headings[1]).toBe("Course");
    expect(headings[2]).toBe(t("product.price"));
    expect(headings.indexOf(t("product.price"))).toBeLessThan(
      headings.indexOf(t("product.ordering")),
    );
    expect(headings).not.toContain(t("editor.main_category"));
    expect(headings).not.toContain(t("editor.modifiers"));
  });

  it("ignores a saved Made at column choice, order and filter", async () => {
    setLocale("en");
    localStorage.setItem("waitron.products.table:columns", JSON.stringify({ "made-at": true }));
    localStorage.setItem(
      "waitron.products.table:column-order",
      JSON.stringify(["made-at", "price"]),
    );
    sessionStorage.setItem(
      "waitron.products.table",
      JSON.stringify({ filters: { "made-at": ["bar"] } }),
    );
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [product({ id: "lager" }), product({ id: "mojito" })],
    });
    const root = await tableRoot(el);
    const headings = [...root.querySelectorAll("thead th:not(.select)")].map((th) =>
      th.textContent!.replace(/[▲▼]/g, "").trim(),
    );
    expect(headings).not.toContain("Made at");
    expect(root.querySelector('input[data-column="made-at"]')).toBeNull();
    expect(headings[1]).toBe(t("product.price"));
    expect(rowKeys(root).sort()).toEqual(["lager", "mojito"]);
  });

  it.each(["Food / Meat", "Food › Meat", "Food > Meat"])(
    "does not find an empty category by its parent's path typed as %s",
    async (typed) => {
      const { el, root } = await mountDeep({ products: [] });
      el.search = typed;
      await el.updateComplete;
      await el.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
      expect(rowKeys(root)).toEqual([]);
    },
  );

  it.each([
    "Food / Meat / Grill",
    "Food › Meat › Grill",
    "Food > Meat > Grill",
    "Grill Food / Meat",
  ])("does not find a product by its category's path typed as %s", async (typed) => {
    const { el, root } = await mountDeep();
    el.search = typed;
    await el.updateComplete;
    await el.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
    expect(rowKeys(root)).toEqual([]);
  });

  it("finds a category by its own name after it is renamed", async () => {
    const { el, root } = await mountDeep();
    el.categories = el.categories.map((each) =>
      each.id === "m" ? { ...each, name: "Butcher" } : each,
    );
    el.search = "Butcher";
    await el.updateComplete;
    await el.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
    expect(rowKeys(root)).toContain("folder:m");
    el.search = "Meat";
    await el.updateComplete;
    await el.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
    expect(rowKeys(root)).not.toContain("folder:m");
  });
});

describe("a refresh during a drag", () => {
  function press(target: Element, type: string, over: Element = target) {
    const box = over.getBoundingClientRect();
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        composed: true,
        cancelable: true,
        pointerId: 1,
        clientX: box.x + 8,
        clientY: box.y + 8,
      }),
    );
  }

  const nameOf = (root: ShadowRoot, key: string) =>
    root.querySelector<HTMLElement>(
      `tr[data-row-key="${key}"] :is([part="phone-row-title"], [part~="${key.startsWith("folder:") ? "folder-cell" : "product-cell"}"])`,
    )!;

  async function refreshed(el: ProductList, props: Partial<ProductList>): Promise<ShadowRoot> {
    Object.assign(el, props);
    await el.updateComplete;
    return tableRoot(el);
  }

  function watch(el: ProductList) {
    const offered: string[][] = [];
    const drops: { keys: string[]; folderId: string | null }[] = [];
    el.addEventListener("drag-items", (event) =>
      offered.push((event as CustomEvent<{ keys: string[] }>).detail.keys),
    );
    el.addEventListener("drop-items", (event) =>
      drops.push((event as CustomEvent<{ keys: string[]; folderId: string | null }>).detail),
    );
    return { offered, drops };
  }

  const anyDropMark = (root: ShadowRoot) =>
    root.querySelector(
      '[part~="drop-target"], [part~="drop-gap-before"], [part~="drop-gap-after"]',
    );

  it("allows a category drag from the Available cell and keeps product availability out of drag", async () => {
    const { el, root } = await mountTree();
    const { offered } = watch(el);
    const cell = (key: string) => cellUnder(root, key, t("editor.available"));
    const destination = nameOf(root, "folder:d");
    press(cell("bread"), "pointerdown");
    press(destination, "pointermove");
    press(destination, "pointercancel");
    expect(offered).toEqual([]);
    press(cell("folder:f"), "pointerdown");
    press(destination, "pointermove");
    expect(offered).toEqual([["folder:f"]]);
    press(destination, "pointercancel");
  });

  it("starts no drag, and throws nothing, when a refresh removes the pressed product before it moves", async () => {
    const { el, root } = await mountTree();
    const { offered, drops } = watch(el);
    const errors: string[] = [];
    const onError = (event: ErrorEvent) => {
      errors.push(event.message);
      event.preventDefault();
    };
    window.addEventListener("error", onError);
    onTestFinished(() => window.removeEventListener("error", onError));
    press(nameOf(root, "bread"), "pointerdown");
    const after = await refreshed(el, {
      products: treeProducts().filter(({ id }) => id !== "bread"),
    });
    const food = nameOf(after, "folder:f");
    press(food, "pointermove");
    await el.updateComplete;
    expect(errors).toEqual([]);
    expect(offered.filter((keys) => keys.length)).toEqual([]);
    expect(document.body.style.cursor).not.toBe("grabbing");
    expect(el.shadowRoot!.querySelector(".drag-copy")).toBeNull();
    expect(after.querySelector('[part~="drop-target"]')).toBeNull();
    press(food, "pointerup");
    expect(drops).toEqual([]);
  });

  it("tints and rings every cell of the category a drop would go into, the pinned ⋮ cell included", async () => {
    const { el, root } = await mountTree();
    press(nameOf(root, "bread"), "pointerdown");
    press(nameOf(root, "folder:f"), "pointermove");
    await el.updateComplete;
    const name = root.querySelector('tr[data-row-key="bread"] [part~="product-name"]')!;
    const copy = el.shadowRoot!.querySelector(".drag-copy strong")!;
    expect(getComputedStyle(copy).fontWeight).toBe(getComputedStyle(name).fontWeight);
    const target = nameOf(root, "folder:f").closest("tr")!;
    const other = nameOf(root, "folder:d").closest("tr")!;
    const fills = (row: HTMLElement) =>
      [...row.querySelectorAll("td")].map((cell) => getComputedStyle(cell).backgroundColor);
    expect(new Set(fills(target)).size).toBe(1);
    expect(fills(target).at(-1)).not.toBe(fills(other).at(-1));
    expect(getComputedStyle(target, "::after").borderTopStyle).toBe("dashed");
    press(document.body, "pointercancel", nameOf(root, "folder:f"));
    await el.updateComplete;
    expect(fills(target)).toEqual(fills(other));
    expect(getComputedStyle(target, "::after").content).toBe("none");
  });

  it("over the middle of an empty category marks only the drop into it, no gap on any row, and the release files the product there", async () => {
    const { el, root } = await mountTree();
    const { drops } = watch(el);
    const food = root.querySelector<HTMLElement>('tr[data-row-key="folder:f"]')!;
    expect(food.hasAttribute("aria-expanded")).toBe(false);
    const overMiddle = (type: string) => {
      const box = food.getBoundingClientRect();
      nameOf(root, "folder:f").dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          composed: true,
          cancelable: true,
          pointerId: 1,
          clientX: box.x + box.width / 2,
          clientY: box.y + box.height / 2,
        }),
      );
    };
    press(nameOf(root, "bread"), "pointerdown");
    overMiddle("pointermove");
    await el.updateComplete;
    const cells = food.querySelectorAll(":scope > td");
    expect(food.querySelector(':scope > td[part~="drop-target"]')).not.toBeNull();
    expect(food.querySelectorAll(':scope > td[part~="drop-into"]').length).toBe(cells.length);
    const gaps = [
      ...root.querySelectorAll<HTMLElement>(
        'tr[data-row-key]:has(> td[part~="drop-gap-before"], > td[part~="drop-gap-after"])',
      ),
    ].map((row) => row.dataset.rowKey);
    expect(gaps).toEqual([]);
    overMiddle("pointerup");
    expect(drops).toEqual([{ keys: ["bread"], folderId: "f" }]);
  });

  it("sends nothing when released after a refresh removed the category it would drop into, and the next drag still drops", async () => {
    const { el, root } = await mountTree();
    const { drops } = watch(el);
    press(nameOf(root, "bread"), "pointerdown");
    press(nameOf(root, "folder:f"), "pointermove");
    await el.updateComplete;
    expect(root.querySelector('tr[data-row-key="folder:f"] [part~="drop-target"]')).not.toBeNull();
    const after = await refreshed(el, { categories: [drinks, beer] });
    expect(after.querySelector('tr[data-row-key="folder:f"]')).toBeNull();
    press(document.body, "pointerup", nameOf(after, "bread"));
    await el.updateComplete;
    expect(drops).toEqual([]);
    expect(document.body.style.cursor).not.toBe("grabbing");

    press(nameOf(after, "bread"), "pointerdown");
    press(nameOf(after, "folder:d"), "pointermove");
    press(nameOf(after, "folder:d"), "pointerup");
    expect(drops).toEqual([{ keys: ["bread"], folderId: "d" }]);
  });

  it("sends nothing when released after a refresh removed the dragged product", async () => {
    const { el, root } = await mountTree();
    const { drops } = watch(el);
    press(nameOf(root, "bread"), "pointerdown");
    press(nameOf(root, "folder:f"), "pointermove");
    await el.updateComplete;
    const after = await refreshed(el, {
      products: treeProducts().filter(({ id }) => id !== "bread"),
    });
    press(nameOf(after, "folder:f"), "pointerup");
    await el.updateComplete;
    expect(drops).toEqual([]);
    expect(document.body.style.cursor).not.toBe("grabbing");
  });

  it("offers no category, and sends nothing when released, after a refresh removed the dragged product and the pointer moved on", async () => {
    const { el, root } = await mountTree();
    const { drops } = watch(el);
    press(nameOf(root, "bread"), "pointerdown");
    press(nameOf(root, "folder:f"), "pointermove");
    await el.updateComplete;
    expect(root.querySelector('tr[data-row-key="folder:f"] [part~="drop-target"]')).not.toBeNull();
    const after = await refreshed(el, {
      products: treeProducts().filter(({ id }) => id !== "bread"),
    });
    expect(anyDropMark(after)).toBeNull();
    press(nameOf(after, "folder:d"), "pointermove");
    await el.updateComplete;
    expect(anyDropMark(after)).toBeNull();
    press(nameOf(after, "folder:d"), "pointerup");
    await el.updateComplete;
    expect(drops).toEqual([]);
    expect(document.body.style.cursor).not.toBe("grabbing");
  });

  it("offers no category, and sends nothing when released, after a refresh removed another selected product being dragged", async () => {
    const { el, root } = await mountTree({ selected: ["bread", "cola"] });
    await openRow(el, "folder:d");
    const { offered, drops } = watch(el);
    press(nameOf(root, "bread"), "pointerdown");
    press(nameOf(root, "folder:d"), "pointermove");
    await el.updateComplete;
    expect(offered).toContainEqual(["bread", "cola"]);
    expect(el.shadowRoot!.querySelector(".drag-copy")!.textContent!.trim()).toBe(
      t("folders.drag_count").replace("{count}", "2"),
    );
    expect(root.querySelector('tr[data-row-key="folder:d"] [part~="drop-target"]')).not.toBeNull();
    const after = await refreshed(el, {
      products: treeProducts().filter(({ id }) => id !== "cola"),
    });
    expect(anyDropMark(after)).toBeNull();
    press(nameOf(after, "folder:f"), "pointermove");
    await el.updateComplete;
    expect(anyDropMark(after)).toBeNull();
    press(nameOf(after, "folder:f"), "pointerup");
    await el.updateComplete;
    expect(drops).toEqual([]);
  });

  it.each([1280, 390])("moves a row-height gap on refresh at %i px", async (width) => {
    await page.viewport(width, 844);
    const { el } = await mountTree();
    await openRow(el, "folder:d");
    const root = await tableRoot(el);
    await vi.waitFor(() => expect(root.host.hasAttribute("narrow")).toBe(width === 390));
    const gapBefore = (at: ShadowRoot) =>
      [
        ...at.querySelectorAll<HTMLElement>('tr[data-row-key]:has(> td[part~="drop-gap-before"])'),
      ].map((row) => row.dataset.rowKey);
    const row = root.querySelector<HTMLElement>('tr[data-row-key="cola"]')!;
    const height = row.getBoundingClientRect().height;
    expect(height).toBeGreaterThanOrEqual(48);
    expect(height).toBeLessThan(width === 390 ? 72 : 52);
    press(nameOf(root, "bread"), "pointerdown");
    press(nameOf(root, "folder:f"), "pointermove");
    press(nameOf(root, "folder:d"), "pointermove");
    expect(gapBefore(root)).toEqual(["cola"]);
    const gap = row.getBoundingClientRect().height - height;
    expect(Math.abs(gap - (width === 390 ? 44 : height))).toBeLessThanOrEqual(2);
    const after = await refreshed(el, {
      products: [...treeProducts(), product({ id: "butter", name: "Butter", categoryId: "d" })],
    });
    expect(gapBefore(after)).toEqual(["butter"]);
    expect(after.querySelector('tr[data-row-key="folder:d"] [part~="drop-target"]')).not.toBeNull();
    press(nameOf(after, "folder:d"), "pointercancel");
  });

  it("keeps All products as the target through a refresh that leaves the dragged product", async () => {
    const { el } = await mountTree();
    await openRow(el, "folder:d");
    const root = await tableRoot(el);
    const { drops } = watch(el);
    const allProducts = `tr[data-row-key="${ROOT_KEY}"]`;
    press(nameOf(root, "cola"), "pointerdown");
    press(root.querySelector(`${allProducts} [part~="folder-cell"]`)!, "pointermove");
    const after = await refreshed(el, {
      products: [...treeProducts(), product({ id: "butter", name: "Butter", categoryId: "f" })],
    });
    expect(after.querySelector(`${allProducts} [part~="drop-target"]`)).not.toBeNull();
    press(after.querySelector(`${allProducts} [part~="folder-cell"]`)!, "pointerup");
    expect(drops).toEqual([{ keys: ["cola"], folderId: null }]);
  });
});

describe("a category row's leading slot", () => {
  async function atWidth(width: number, body: () => Promise<void>) {
    const restore = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(width, 844);
      await body();
    } finally {
      await page.viewport(restore.width, restore.height);
    }
  }

  const rectOf = (root: ShadowRoot, selector: string) =>
    root.querySelector<HTMLElement>(selector)!.getBoundingClientRect();

  it.each(
    [1280, 390].flatMap((width) => [true, false].map((reordering) => ({ width, reordering }))),
  )(
    "draws no folder icon and keeps each category swatch beside its name ($width px, reordering: $reordering)",
    ({ width, reordering }) =>
      atWidth(width, async () => {
        const { el, root } = await mountTree({
          reordering,
          categories: [{ ...drinks, color: "red" }, beer, food],
        });
        await openRow(el, "folder:d");
        el.nameDraft = { kind: "create", parentId: "d" };
        await el.updateComplete;
        await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
        await new Promise(requestAnimationFrame);
        expect(root.querySelectorAll('tbody tr wt-icon[name="folder"]')).toHaveLength(0);
        for (const id of ["d", "b", "f"]) {
          const row = `tr[data-row-key="folder:${id}"]`;
          const swatch = root.querySelector(`${row} [data-test="color-${id}"]`)!;
          expect(swatch.closest('[part~="folder-frame"]'), id).not.toBeNull();
          const name = rectOf(root, `${row} strong`);
          const box = swatch.getBoundingClientRect();
          if (width === 390) expect(box.left, id).toBeGreaterThanOrEqual(name.right);
          else expect(box.right, id).toBeLessThanOrEqual(name.left);
        }
        if (width === 1280) {
          // Bread and Food both sit in All products; Cola and Beer both in Drinks.
          expect(rectOf(root, 'tr[data-row-key="folder:f"] strong').left).toBeCloseTo(
            rectOf(root, 'tr[data-row-key="bread"] strong').left,
            0,
          );
          expect(rectOf(root, 'tr[data-row-key="folder:b"] strong').left).toBeCloseTo(
            rectOf(root, 'tr[data-row-key="cola"] strong').left,
            0,
          );
        }
      }),
  );

  it.each([true, false])(
    "draws one colour square on a category being renamed, the name box's own, in the row's leading slot (reordering: %s)",
    async (reordering) => {
      const { el, root } = await mountTree({
        reordering,
        categories: [{ ...drinks, color: "red" }, beer, food],
      });
      el.nameDraft = { kind: "rename", categoryId: "d" };
      await el.updateComplete;
      await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
      const row = root.querySelector<HTMLElement>('tr[data-row-key="folder:d"]')!;
      const squares = row.querySelectorAll('[part~="color-swatch"]');
      expect(squares).toHaveLength(1);
      expect(squares[0]!.closest('[data-test="name-box-color"]')).not.toBeNull();
      const frames = row.querySelectorAll('[part~="folder-frame"]');
      expect(frames).toHaveLength(1);
      expect(frames[0]!.childElementCount).toBe(1);
      expect(frames[0]!.firstElementChild!.getAttribute("data-test")).toBe("name-box-color");
    },
  );

  const rectValues = (rect: DOMRect) => ({
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
  });

  it.each([true, false])(
    "keeps a renamed category's square where it was and starts the name box where the name started at 1280 px (reordering: %s)",
    (reordering) =>
      atWidth(1280, async () => {
        const { el, root } = await mountTree({
          reordering,
          categories: [{ ...drinks, color: "red" }, beer, food],
        });
        const row = 'tr[data-row-key="folder:d"]';
        const squareAtRest = rectValues(rectOf(root, `${row} [data-test="color-d"]`));
        const nameLeft = rectOf(root, `${row} strong`).left;
        el.nameColor = "red";
        el.nameDraft = { kind: "rename", categoryId: "d" };
        await el.updateComplete;
        await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
        const square = root.querySelector<HTMLElement>(
          `${row} [part~="folder-frame"] > [data-test="name-box-color"]`,
        )!;
        expect(square).not.toBeNull();
        const target = square.getBoundingClientRect();
        expect(target.left).toBe(squareAtRest.x);
        expect(target.top).toBe(squareAtRest.y);
        expect(target.width).toBe(squareAtRest.width);
        expect(target.height).toBeCloseTo(square.closest("tr")!.getBoundingClientRect().height, 0);
        expect(rectOf(root, `${row} wt-input[name="category-name"]`).left).toBe(nameLeft);
        expect(root.querySelector('wt-input[name="category-name"] > [slot="end"]')).toBeNull();
      }),
  );

  it("draws a renamed category's arrow in the size, colour and font of its arrow at rest", async () => {
    const { el, root } = await mountTree({
      categories: [{ ...drinks, color: "red" }, beer, food],
    });
    const row = 'tr[data-row-key="folder:d"]';
    const look = (selector: string) => {
      const style = getComputedStyle(root.querySelector<HTMLElement>(selector)!);
      return { fontSize: style.fontSize, color: style.color, fontFamily: style.fontFamily };
    };
    const atRest = look(`${row} .tree-arrow`);
    el.nameDraft = { kind: "rename", categoryId: "d" };
    await el.updateComplete;
    await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
    expect(look(`${row} .tree-toggle`)).toEqual(atRest);
  });

  it("puts a new category's square in its leading slot, lined up with its siblings' squares, at 1280 px", () =>
    atWidth(1280, async () => {
      const { el, root } = await mountTree({
        categories: [{ ...drinks, color: "red" }, beer, food],
      });
      el.nameDraft = { kind: "create", parentId: null };
      await el.updateComplete;
      await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
      const square = root.querySelector<HTMLElement>(
        'tr[data-row-key="draft:new"] [part~="folder-frame"] > [data-test="name-box-color"]',
      )!;
      expect(square).not.toBeNull();
      const sibling = rectOf(root, '[data-test="color-d"]');
      expect(square.getBoundingClientRect().left).toBe(sibling.left);
      expect(square.getBoundingClientRect().width).toBe(sibling.width);
      expect(root.querySelector('wt-input[name="category-name"] > [slot="end"]')).toBeNull();
    }));

  it.each(
    [
      { kind: "rename", categoryId: "d" } as const,
      { kind: "create", parentId: "d" } as const,
    ].flatMap((draft) => [true, false].map((reordering) => ({ draft, reordering }))),
  )(
    "shows the square in the row's leading slot beside the name box at 390 px ($draft.kind, reordering: $reordering)",
    ({ draft, reordering }) =>
      atWidth(390, async () => {
        const { el, root, table } = await mountTree({
          reordering,
          categories: [{ ...drinks, color: "red" }, beer, food],
        });
        await vi.waitFor(() => expect(table.hasAttribute("narrow")).toBe(true));
        expect(window.innerWidth).toBe(390);
        el.nameDraft = draft;
        await el.updateComplete;
        await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
        const box = root.querySelector<HTMLElement>('wt-input[name="category-name"]')!;
        const row = box.closest("tr")!;
        const square = row.querySelector<HTMLElement>(
          '[part~="folder-frame"] > [data-test="name-box-color"]',
        )!;
        expect(square).not.toBeNull();
        const rect = square.getBoundingClientRect();
        expect(rect.width).toBeGreaterThan(0);
        expect(rect.height).toBeGreaterThan(0);
        expect(rect.right).toBeLessThanOrEqual(box.getBoundingClientRect().left);
        expect(rect.height).toBeCloseTo(row.getBoundingClientRect().height, 0);
        expect(box.querySelector(':scope > [slot="end"]')).toBeNull();
      }),
  );

  it.each(
    [1280, 390].flatMap((width) => [true, false].map((reordering) => ({ width, reordering }))),
  )(
    "a category's colour square links to its colour window; Ctrl-click leaves it to the browser; a plain click sends folder-color once and does not open the row ($width px, reordering: $reordering)",
    ({ width, reordering }) =>
      atWidth(width, async () => {
        const { el, root, table } = await mountTree({
          reordering,
          selecting: reordering,
          addressCategoryId: "other/branch",
        });
        const sent: unknown[] = [];
        for (const name of ["folder-color", "category-toggle", "wt-selection-change"])
          el.addEventListener(name, (event) => sent.push([name, (event as CustomEvent).detail]));
        const row = root.querySelector('tr[data-row-key="folder:d"]')!;
        const link = row.querySelector<HTMLAnchorElement>('a[data-test="color-d"]')!;
        expect(link?.getAttribute("href")).toBe("/products/folder-color/d/category/other%2Fbranch");
        expect(link.getAttribute("aria-label")).toBe(
          t("folders.edit_color").replace("{name}", "Drinks"),
        );
        // In Select mode the row is dragged, never the link's address.
        expect(link.draggable).toBe(!reordering);

        const leftToBrowser: boolean[] = [];
        const stopNewTab = (event: Event) => {
          leftToBrowser.push(!event.defaultPrevented);
          event.preventDefault();
        };
        window.addEventListener("click", stopNewTab);
        onTestFinished(() => window.removeEventListener("click", stopNewTab));
        for (const key of ["ctrlKey", "metaKey"])
          link.dispatchEvent(
            new MouseEvent("click", {
              bubbles: true,
              composed: true,
              cancelable: true,
              [key]: true,
            }),
          );
        await table.updateComplete;
        expect(leftToBrowser).toEqual([true, true]);
        expect(sent).toEqual([]);

        await userEvent.click(link);
        await table.updateComplete;
        expect(sent).toEqual([["folder-color", { folderId: "d" }]]);
        expect(leftToBrowser).toEqual([true, true, false]);
        expect(row.querySelector('[aria-expanded="true"]')).toBeNull();
        expect(row.getAttribute("aria-expanded")).not.toBe("true");
      }),
  );

  it.each([1280, 390])("a category's colour link keeps the square's focus ring at %i px", (width) =>
    atWidth(width, async () => {
      const { root } = await mountTree();
      await userEvent.keyboard("{Tab}");
      const ring = (id: string) => {
        const square = root.querySelector<HTMLElement>(`[data-test="color-${id}"]`)!;
        square.focus();
        expect(square.matches(":focus-visible")).toBe(true);
        const { outline, outlineOffset, borderRadius } = getComputedStyle(square);
        return { outline, outlineOffset, borderRadius };
      };
      expect(ring("d")).toEqual(ring("root"));
    }),
  );

  it("draws the venue default's swatch in All products' leading slot, outlined while there is none, and its click sends root-color without opening anything", async () => {
    const { el, root, table } = await mountTree();
    const sent: unknown[] = [];
    for (const name of ["root-color", "category-toggle", "drag-items"])
      el.addEventListener(name, (event) => sent.push([name, (event as CustomEvent).detail]));
    const row = `tr[data-row-key="${ROOT_KEY}"]`;
    const button = () => root.querySelector<HTMLButtonElement>(`${row} [data-test="color-root"]`)!;
    const chip = () => button().querySelector<HTMLElement>('[part~="color-swatch"]')!;
    expect(button().matches('button[part~="swatch-button"]')).toBe(true);
    expect(button().parentElement!.getAttribute("part")).toBe("folder-frame");
    expect(button().getAttribute("aria-label")).toBe(
      t("folders.edit_color").replace("{name}", t("folders.all_products")),
    );
    expect(chip().getAttribute("part")).toBe("color-swatch empty");
    expect(getComputedStyle(chip()).backgroundColor).toBe("rgba(0, 0, 0, 0)");

    el.defaultColor = "red";
    await el.updateComplete;
    await table.updateComplete;
    expect(chip().getAttribute("part")).toBe("color-swatch");
    expect(getComputedStyle(chip()).backgroundColor).toBe(paletteFill(el.shadowRoot!, "red"));

    await userEvent.click(button());
    await table.updateComplete;
    expect(sent).toEqual([["root-color", {}]]);
    expect(rowKeys(root)).toEqual(["folder:d", "folder:f", "bread"]);
  });

  it.each([1280, 560])(
    "draws one colour square per row and keeps the tree indentation at %i px",
    (width) =>
      atWidth(width, async () => {
        const { el, table, root } = await mountTree({
          defaultColor: "grey",
          categories: [
            { ...drinks, color: "red" },
            beer,
            { id: "c", name: "Craft", parentId: "b", color: "teal" },
          ],
          products: [
            product({
              id: "ipa",
              name: "IPA",
              categoryId: "c",
              image: null,
              variants: [
                { ...bunVariant, id: "pint", name: "Pint" },
                { ...bunVariant, id: "half", name: "Half" },
              ],
            }),
            product({
              id: "stout",
              name: "Stout",
              categoryId: "b",
              image: null,
              color: "orange",
            }),
          ],
        });
        for (const key of ["folder:d", "folder:b", "folder:c"]) await openRow(el, key);
        branchButton(root.querySelector('tr[data-row-key="ipa"]')!).click();
        await table.updateComplete;

        const rows = {
          root: ROOT_KEY,
          d: "folder:d",
          b: "folder:b",
          c: "folder:c",
          ipa: "ipa",
          pint: "ipa:pint",
          half: "ipa:half",
          stout: "stout",
        };
        const levels = Object.keys(rows) as (keyof typeof rows)[];
        const square = (level: keyof typeof rows) => {
          const row = root.querySelector(`tr[data-row-key="${rows[level]}"]`);
          expect(row, level).not.toBeNull();
          const squares = row!.querySelectorAll<HTMLElement>('[part~="color-swatch"]');
          expect(squares, level).toHaveLength(1);
          expect(
            row!.querySelector(`[data-test="color-${level}"] [part~="color-swatch"]`),
            level,
          ).toBe(squares[0]);
          const box = squares[0]!.getBoundingClientRect();
          expect(box.width, level).toBeGreaterThan(0);
          const style = getComputedStyle(squares[0]!);
          const title = document.createRange();
          title.selectNodeContents(
            row!.querySelector('strong, [part~="variant-name"], [part="phone-variant-name"]')!,
          );
          return {
            x: width === 560 ? title.getBoundingClientRect().left : box.left,
            paint: style.backgroundColor,
            outline: {
              width: parseFloat(style.borderTopWidth),
              style: style.borderTopStyle,
              color: style.borderTopColor,
            },
          };
        };
        const at = Object.fromEntries(levels.map((level) => [level, square(level)]));

        expect(at.b!.outline.width).toBeGreaterThan(0);
        expect(at.b!.outline.style).not.toBe("none");
        expect(at.b!.outline.color).not.toBe("rgba(0, 0, 0, 0)");
        expect(at.b!.outline).toEqual(at.d!.outline);
        expect(
          root.querySelector('[data-test="color-b"] [part~="color-swatch"]')!.getAttribute("part"),
        ).toBe("color-swatch inherited");
        expect(Object.fromEntries(levels.map((id) => [id, at[id]!.paint]))).toEqual({
          root: paletteFill(el.shadowRoot!, "grey"),
          d: paletteFill(el.shadowRoot!, "red"),
          b: paletteFill(el.shadowRoot!, "red"),
          c: paletteFill(el.shadowRoot!, "teal"),
          ipa: paletteFill(el.shadowRoot!, "teal"),
          pint: paletteFill(el.shadowRoot!, "teal"),
          half: paletteFill(el.shadowRoot!, "teal"),
          stout: paletteFill(el.shadowRoot!, "orange"),
        });

        const step = at.d!.x - at.root!.x;
        expect(step).toBeGreaterThan(0);
        for (const [upper, lower] of [
          ["d", "b"],
          ["b", "c"],
          ["c", "ipa"],
        ])
          expect(at[lower]!.x - at[upper]!.x, `${upper} → ${lower}`).toBeCloseTo(step, 1);
        expect(at.pint!.x - at.ipa!.x).toBeCloseTo(step, 1);
        expect(at.half!.x - at.ipa!.x).toBeCloseTo(step, 1);
        expect(at.stout!.x).toBeCloseTo(at.c!.x, 1);
      }),
  );

  it("gives All products a swatch the width of a top-level category's, as far from its name, at 1280 px", () =>
    atWidth(1280, async () => {
      const { root } = await mountTree();
      const rootRow = `tr[data-row-key="${ROOT_KEY}"]`;
      const category = 'tr[data-row-key="folder:d"]';
      const rootSwatch = rectOf(root, `${rootRow} [data-test="color-root"]`);
      const categorySwatch = rectOf(root, `${category} [data-test="color-d"]`);
      expect(rootSwatch.width).toBeGreaterThan(0);
      expect(rootSwatch.width).toBeCloseTo(categorySwatch.width, 1);
      const rootGap = rectOf(root, `${rootRow} strong`).left - rootSwatch.left;
      const categoryGap = rectOf(root, `${category} strong`).left - categorySwatch.left;
      expect(Math.abs(rootGap - categoryGap)).toBeLessThanOrEqual(0.5);
    }));
});

describe("a category whose name wraps", () => {
  it.each(
    ["en-GB", "es-ES"].flatMap((locale) =>
      [true, false].map((reordering) => ({ locale, reordering })),
    ),
  )(
    "keeps its grip beside the wrapped name and shows its swatch at 390 px ($locale, reordering: $reordering)",
    async ({ locale, reordering }) => {
      const restore = {
        width: window.innerWidth,
        height: window.innerHeight,
        locale: currentLocale(),
      };
      try {
        setLocale(locale);
        await page.viewport(390, 844);
        const { root } = await mountTree({
          categories: [
            {
              id: "long",
              name: "Charcuterie and mature farmhouse cheeses",
              parentId: null,
              color: "red",
            },
          ],
          products: [],
          reordering,
        });
        for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
        const row = root.querySelector('tr[data-row-key="folder:long"]')!;
        const text = document.createRange();
        text.selectNodeContents(row.querySelector("strong")!);
        const lines = [...text.getClientRects()];
        const swatch = row.querySelector('[data-test="color-long"]')!.getBoundingClientRect();
        expect(new Set(lines.map(({ bottom }) => Math.round(bottom))).size).toBeGreaterThan(1);
        expect(swatch.width).toBe(44);
        if (reordering) {
          const grip = row.querySelector(".drag-grip")!.getBoundingClientRect();
          expect(grip.right).toBeLessThanOrEqual(swatch.left);
          expect(grip.top).toBeLessThan(lines[0]!.bottom);
          expect(grip.bottom).toBeGreaterThan(lines[0]!.top);
        }
      } finally {
        setLocale(restore.locale);
        await page.viewport(restore.width, restore.height);
      }
    },
  );
});

describe("a category's count", () => {
  it.each(["en-GB", "es-ES"].flatMap((locale) => [390, 1280].map((width) => ({ locale, width }))))(
    "stays visible and names its row at both widths ($locale, $width px)",
    async ({ locale, width }) => {
      const restore = {
        width: window.innerWidth,
        height: window.innerHeight,
        locale: currentLocale(),
      };
      try {
        setLocale(locale);
        await page.viewport(width, 844);
        const { el, root } = await mountTree();
        await openRow(el, "folder:d");
        await vi.waitFor(() => expect(root.host.hasAttribute("narrow")).toBe(width === 390));
        const counts = [ROOT_KEY, "folder:d", "folder:b", "folder:f"].map((key) =>
          root.querySelector<HTMLElement>(
            `tr[data-row-key="${key}"] :is([part~="count"], [part="phone-row-disclosure"])`,
          )!,
        );
        await expect
          .element(root.querySelector<HTMLElement>('tr[data-row-key="folder:d"]')!, {
            timeout: 1000,
          })
          .toHaveAccessibleName(
            locale === "en-GB"
              ? /Drinks.*1 category, 1 product/
              : /Drinks.*1 categoría, 1 producto/,
          );
        for (const count of counts) {
          expect(count).toBeVisible();
          expect(count.textContent!.trim()).not.toBe("");
          expect(getComputedStyle(count).clipPath).toBe("none");
          expect(count.getBoundingClientRect().width).toBeGreaterThan(1);
        }
      } finally {
        setLocale(restore.locale);
        await page.viewport(restore.width, restore.height);
      }
    },
  );
});

describe("A303 tree media slots", () => {
  it.each([1280, 440, 390])(
    "uses equally sized category and product media at %i px",
    async (width) => {
      const before = { width: window.innerWidth, height: window.innerHeight };
      try {
        await page.viewport(width, 844);
        const { el, table } = await mountTree({
          reordering: false,
          products: [product({ id: "cola", categoryId: "d", image: "cola.webp" })],
        });
        el.style.width = `${width}px`;
        await openRow(el, "folder:d");
        await vi.waitFor(() => expect(table.hasAttribute("narrow")).toBe(width <= 440));
        const root = await tableRoot(el);
        const chip = root.querySelector<HTMLElement>(
          '[data-test="color-d"] [part~="color-swatch"]',
        )!;
        const photo = root.querySelector<HTMLElement>('[part~="thumb-frame"]')!;
        const expected = width <= 440 ? 30 : 36;
        for (const media of [chip, photo]) {
          const box = media.getBoundingClientRect();
          expect(box.width).toBe(expected);
          expect(box.height).toBe(expected);
        }
      } finally {
        await page.viewport(before.width, before.height);
      }
    },
  );
});

it.each([390, 1280])(
  "aligns tree grips and selection boxes at every depth at %s px",
  async (width) => {
    await page.viewport(width, 844);
    const { table, root } = await mountTree({ selecting: true });
    table.setExpanded("folder:d", true);
    table.setExpanded("folder:b", true);
    await table.updateComplete;
    await vi.waitFor(() => expect(table.hasAttribute("narrow")).toBe(width === 390));
    const controls = ["folder:d", "folder:b", "cola", "lager"].map((key) => {
      const row = root.querySelector(`tr[data-row-key="${key}"]`)!;
      return {
        grip: row.querySelector<HTMLElement>(".drag-grip")!,
        box: row.querySelector<HTMLElement>('input[type="checkbox"]')!,
      };
    });
    const selectAll = root.querySelector<HTMLInputElement>('[data-test="select-all"]')!;
    if (width === 390) selectAll.focus();
    const headerCheckbox = selectAll.getBoundingClientRect();
    const headerMiddle = headerCheckbox.left + headerCheckbox.width / 2;
    expect(controls[0]!.grip).not.toBeNull();
    for (const { grip, box } of controls) {
      expect(grip.getBoundingClientRect().left).toBeCloseTo(
        controls[0]!.grip.getBoundingClientRect().left,
        0,
      );
      expect(box.getBoundingClientRect().left).toBeCloseTo(
        controls[0]!.box.getBoundingClientRect().left,
        0,
      );
      expect(grip.closest("td")).toBe(box.closest("td"));
      expect(grip.closest("td")).toBe(grip.closest("tr")!.querySelector("td"));
      const gripBounds = grip.getBoundingClientRect();
      const boxBounds = box.getBoundingClientRect();
      if (width === 390) {
        expect(gripBounds.top).toBeGreaterThanOrEqual(boxBounds.bottom);
        const gripMiddle = gripBounds.left + gripBounds.width / 2;
        const boxMiddle = boxBounds.left + boxBounds.width / 2;
        expect(Math.abs(headerMiddle - boxMiddle)).toBeLessThanOrEqual(1);
        expect(Math.abs(gripMiddle - boxMiddle)).toBeLessThanOrEqual(1);
      } else {
        expect(gripBounds.left).toBeGreaterThanOrEqual(boxBounds.right);
        expect(gripBounds.top).toBeLessThan(boxBounds.bottom);
        const gripMiddle = gripBounds.top + gripBounds.height / 2;
        const boxMiddle = boxBounds.top + boxBounds.height / 2;
        expect(Math.abs(gripMiddle - boxMiddle)).toBeLessThanOrEqual(1);
      }
    }
  },
);

describe("product media link", () => {
  it("paints the leading photo ring with inherited colour, and its swatch opens the product's Edit at the photo", async () => {
    const { el, root } = await mountTree({
      products: [product({ id: "cola", name: "Cola", categoryId: "d", image: "cola.webp" })],
      categories: [{ ...drinks, color: "blue" }],
    });
    await openRow(el, "folder:d");
    const media = root.querySelector<HTMLAnchorElement>('[data-test="color-cola"]');
    expect(media).not.toBeNull();
    expect(media!.tagName).toBe("A");
    expect(media!.getAttribute("href")).toBe("/products/product/cola?field=image");
    expect(media!.getAttribute("aria-label")).toBe(
      t("product.edit_named_inherited").replace("{name}", "Cola").replace("{from}", "Drinks"),
    );
    expect(media!.querySelector("wt-row-actions, button")).toBeNull();
    expect(root.querySelector("wt-row-actions[data-test='color-cola']")).toBeNull();
    const frame = media!.querySelector<HTMLElement>('[data-test="thumb"]')!;
    expect(getComputedStyle(frame).borderTopColor).toBe(paletteFill(el.shadowRoot!, "blue"));
    expect(parseFloat(getComputedStyle(frame).borderTopWidth)).toBeGreaterThan(1);
    const name = media!.closest("td")!.querySelector("strong")!;
    expect(media!.getBoundingClientRect().right).toBeLessThanOrEqual(
      name.getBoundingClientRect().left,
    );
    const expandedBefore = root
      .querySelector('tr[data-row-key="folder:d"]')!
      .getAttribute("aria-expanded");
    const sent: unknown[] = [];
    for (const type of ["edit-product", "product-colour"])
      el.addEventListener(type, (e) => sent.push([type, (e as CustomEvent).detail]));
    const prevented: boolean[] = [];
    media!.addEventListener("click", (e) => {
      prevented.push(e.defaultPrevented);
      e.preventDefault();
    });
    const reachedRow: Event[] = [];
    media!.closest("tr")!.addEventListener("click", (e) => reachedRow.push(e));
    await userEvent.click(media!);
    expect(prevented).toEqual([true]);
    expect(reachedRow).toEqual([]);
    expect(sent).toEqual([["edit-product", { productId: "cola", field: "image" }]]);
    media!.focus();
    expect(root.activeElement).toBe(media);
    await userEvent.keyboard("{Enter}");
    expect(sent).toEqual([
      ["edit-product", { productId: "cola", field: "image" }],
      ["edit-product", { productId: "cola", field: "image" }],
    ]);
    expect(root.querySelector('tr[data-row-key="folder:d"]')!.getAttribute("aria-expanded")).toBe(
      expandedBefore,
    );
    expect(root.querySelector("[popover]:popover-open")).toBeNull();
  });
  it("fills an uncategorised product with no colour of its own with the venue default, and a coloured category's product with the category's", async () => {
    const { el, root } = await mountTree({
      products: [
        product({ id: "plain", name: "Plain", categoryId: null }),
        product({ id: "cola", name: "Cola", categoryId: "d" }),
      ],
      categories: [{ ...drinks, color: "blue" }],
      defaultColor: "grey",
    });
    await openRow(el, "folder:d");
    const fill = (id: string) =>
      getComputedStyle(
        root.querySelector<HTMLElement>(
          `[data-test="color-${id}"] [data-test="thumb-placeholder"]`,
        )!,
      ).backgroundColor;
    expect(fill("plain")).toBe(paletteFill(el.shadowRoot!, "grey"));
    expect(fill("cola")).toBe(paletteFill(el.shadowRoot!, "blue"));
  });
  it("keeps a product's own colour in its smaller phone swatch", async () => {
    const { el, root } = await mountTree({
      products: [product({ id: "plain", name: "Plain", color: "red" })],
    });
    const media = root.querySelector<HTMLElement>('[data-test="color-plain"]');
    expect(media).not.toBeNull();
    const frame = () =>
      root.querySelector<HTMLElement>('[data-test="color-plain"] [data-test="thumb-placeholder"]')!;
    expect(getComputedStyle(frame()).backgroundColor).toBe(paletteFill(el.shadowRoot!, "red"));
    await page.viewport(390, 844);
    await expect.poll(() => frame().getBoundingClientRect().width).toBe(30);
    expect(getComputedStyle(frame()).backgroundColor).toBe(paletteFill(el.shadowRoot!, "red"));
    expect((await tableRoot(el)).querySelector('[data-test="edit-plain"]')).not.toBeNull();
  });
});

describe("a colour a row inherits", () => {
  const partsOf = (element: Element) => element.getAttribute("part")!.split(" ");
  const chipOf = (root: ShadowRoot, id: string) =>
    root.querySelector<HTMLElement>(`[data-test="color-${id}"] [part~="color-swatch"]`)!;
  const swatchButton = (root: ShadowRoot, id: string) =>
    root.querySelector<HTMLButtonElement>(`[data-test="color-${id}"]`)!;
  const categoryInheritedName = (name: string, from: string) =>
    t("folders.edit_color_inherited")
      .replace("{name}", () => name)
      .replace("{from}", () => from);
  const productInheritedName = (name: string, from: string) =>
    t("product.edit_named_inherited")
      .replace("{name}", () => name)
      .replace("{from}", () => from);
  function expectMarkedInherited(element: HTMLElement, fill: string) {
    expect(partsOf(element)).toContain("inherited");
    expect(partsOf(element)).not.toContain("empty");
    const style = getComputedStyle(element);
    expect(style.backgroundColor).toBe(fill);
    expect(style.borderTopStyle).toBe("solid");
    expect(style.borderTopWidth).toBe("1px");
    expect(style.backgroundClip).toBe("border-box");
    expect(style.paddingTop).toBe("0px");
  }
  function expectOwn(element: HTMLElement, fill: string) {
    expect(partsOf(element)).not.toContain("inherited");
    const style = getComputedStyle(element);
    expect(style.backgroundColor).toBe(fill);
    expect(style.borderTopStyle).toBe("solid");
    expect(style.backgroundClip).toBe("border-box");
  }

  it("shows an uncoloured category its parent's colour, marked inherited and named after the parent", async () => {
    const { el, root } = await mountTree({
      categories: [{ ...drinks, color: "red" }, beer, food],
    });
    await openRow(el, "folder:d");
    expectMarkedInherited(chipOf(root, "b"), paletteFill(el.shadowRoot!, "red"));
    const chipStyle = getComputedStyle(chipOf(root, "b"));
    expect(chipStyle.borderTopLeftRadius).toBe(
      getComputedStyle(chipOf(root, "d")).borderTopLeftRadius,
    );
    expect(chipStyle.borderTopColor).toBe(getComputedStyle(chipOf(root, "d")).borderTopColor);
    expect(swatchButton(root, "b").getAttribute("aria-label")).toBe(
      categoryInheritedName("Beer", "Drinks"),
    );
    expectOwn(chipOf(root, "d"), paletteFill(el.shadowRoot!, "red"));
    expect(chipOf(root, "d").getAttribute("part")).toBe("color-swatch");
    expect(swatchButton(root, "d").getAttribute("aria-label")).toBe(
      t("folders.edit_color").replace("{name}", "Drinks"),
    );
  });

  it("keeps an uncoloured top-level category empty and plainly named when there is no venue default", async () => {
    const { root } = await mountTree();
    expect(chipOf(root, "f").getAttribute("part")).toBe("color-swatch empty");
    expect(getComputedStyle(chipOf(root, "f")).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(swatchButton(root, "f").getAttribute("aria-label")).toBe(
      t("folders.edit_color").replace("{name}", "Food"),
    );
  });

  it("shows an uncoloured top-level category the venue default, marked inherited from All products", async () => {
    const { el, root } = await mountTree({ defaultColor: "grey" });
    expectMarkedInherited(chipOf(root, "f"), paletteFill(el.shadowRoot!, "grey"));
    expect(swatchButton(root, "f").getAttribute("aria-label")).toBe(
      categoryInheritedName("Food", t("folders.all_products")),
    );
    expect(chipOf(root, "root").getAttribute("part")).toBe("color-swatch");
  });

  it("keeps a category name with a replacement pattern literal in the inherited name", async () => {
    const { el, root } = await mountTree({
      categories: [{ ...drinks, name: "$& Co", color: "red" }, beer, food],
    });
    await openRow(el, "folder:d");
    expect(swatchButton(root, "b").getAttribute("aria-label")).toBe(
      t("folders.edit_color_inherited").replace("{name}", "Beer").split("{from}").join("$& Co"),
    );
  });

  it("keeps an inheriting category's name literal when it holds the source's placeholder", async () => {
    setLocale("en");
    const { el, root } = await mountTree({
      categories: [{ ...drinks, color: "red" }, { ...beer, name: "Beer {from}" }, food],
    });
    await openRow(el, "folder:d");
    expect(swatchButton(root, "b").getAttribute("aria-label")).toBe(
      "Change the colour of Beer {from}, inherited from Drinks",
    );
  });

  it("keeps an inheriting product's and variant's names literal when they hold the source's placeholder", async () => {
    setLocale("en");
    const { el, root } = await mountTree({
      categories: [{ ...drinks, color: "blue" }, beer, food],
      products: [
        product({
          id: "cola",
          name: "Cola {from}",
          categoryId: "d",
          variants: [{ ...bunVariant, name: "Small {from}" }],
        }),
      ],
    });
    await openRow(el, "folder:d");
    root.querySelector<HTMLElement>('tr[data-row-key="cola"] .tree-toggle')!.click();
    await el.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
    const link = (id: string) => root.querySelector<HTMLElement>(`[data-test="color-${id}"]`)!;
    expect(link("cola").getAttribute("aria-label")).toBe(
      "Edit Cola {from}, colour inherited from Drinks",
    );
    expect(link("small").getAttribute("aria-label")).toBe(
      "Edit Small {from}, colour inherited from Drinks",
    );
  });

  it("keeps a category name with a replacement pattern literal when the colour is its own", async () => {
    setLocale("en");
    const { root } = await mountTree({
      categories: [{ ...drinks, name: "$& Co", color: "red" }, beer, food],
    });
    expect(swatchButton(root, "d").getAttribute("aria-label")).toBe("Change the colour of $& Co");
  });

  it("keeps a product name with a replacement pattern literal when the colour is its own", async () => {
    setLocale("en");
    const { root } = await mountTree({
      categories: [],
      products: [product({ id: "own", name: "$& Co", categoryId: null, color: "red" })],
    });
    expect(
      root.querySelector<HTMLElement>('[data-test="color-own"]')!.getAttribute("aria-label"),
    ).toBe("Edit $& Co");
  });

  it("marks a product without a colour of its own as inheriting, and names where its colour comes from", async () => {
    const { el, root } = await mountTree({
      defaultColor: "grey",
      categories: [{ ...drinks, color: "blue" }, beer, food],
      products: [
        product({ id: "cola", name: "Cola", categoryId: "b", image: null }),
        product({ id: "plain", name: "Plain", categoryId: null, image: null }),
        product({ id: "own", name: "Own", categoryId: "b", image: null, color: "red" }),
      ],
    });
    await openRow(el, "folder:d");
    await openRow(el, "folder:b");
    const frame = (id: string) =>
      root.querySelector<HTMLElement>(`[data-test="color-${id}"] [data-test="thumb-placeholder"]`)!;
    const link = (id: string) => root.querySelector<HTMLElement>(`[data-test="color-${id}"]`)!;
    expectMarkedInherited(frame("cola"), paletteFill(el.shadowRoot!, "blue"));
    expect(link("cola").getAttribute("aria-label")).toBe(productInheritedName("Cola", "Drinks"));
    expectMarkedInherited(frame("plain"), paletteFill(el.shadowRoot!, "grey"));
    expect(link("plain").getAttribute("aria-label")).toBe(
      productInheritedName("Plain", t("folders.all_products")),
    );
    expectOwn(frame("own"), paletteFill(el.shadowRoot!, "red"));
    expect(link("own").getAttribute("aria-label")).toBe(
      t("product.edit_named").replace("{name}", "Own"),
    );
  });

  it("paints the same solid ring around a photo whose colour is inherited", async () => {
    const { el, root } = await mountTree({
      categories: [{ ...drinks, color: "blue" }, beer, food],
      products: [
        product({ id: "cola", name: "Cola", categoryId: "d", image: "cola.webp" }),
        product({
          id: "own",
          name: "Own",
          categoryId: "d",
          image: "own.webp",
          color: "red",
        }),
      ],
    });
    await openRow(el, "folder:d");
    const ring = (id: string) =>
      root.querySelector<HTMLElement>(`[data-test="color-${id}"] [data-test="thumb"]`)!;
    expect(partsOf(ring("cola"))).toContain("inherited");
    const inherited = getComputedStyle(ring("cola"));
    expect(inherited.borderTopStyle).toBe("solid");
    expect(inherited.borderTopColor).toBe(paletteFill(el.shadowRoot!, "blue"));
    expect(inherited.borderTopWidth).toBe(getComputedStyle(ring("own")).borderTopWidth);
    expect(parseFloat(inherited.paddingTop)).toBe(0);
    expect(partsOf(ring("own"))).not.toContain("inherited");
    expect(getComputedStyle(ring("own")).borderTopStyle).toBe("solid");
  });

  it("leaves a product with nothing to inherit unmarked and plainly named", async () => {
    const { root } = await mountTree({
      categories: [],
      products: [product({ id: "plain", name: "Plain", categoryId: null, image: null })],
    });
    const link = root.querySelector<HTMLElement>('[data-test="color-plain"]')!;
    expect(partsOf(link.querySelector('[data-test="thumb-placeholder"]')!)).toContain("empty");
    expect(partsOf(link.querySelector('[data-test="thumb-placeholder"]')!)).not.toContain(
      "inherited",
    );
    expect(link.getAttribute("aria-label")).toBe(
      t("product.edit_named").replace("{name}", "Plain"),
    );
  });

  it("marks a variant as its product is marked", async () => {
    const { el, table, root } = await mountTree({
      categories: [{ ...drinks, color: "blue" }, beer, food],
      products: [
        product({
          id: "wine",
          name: "Wine",
          categoryId: "d",
          image: null,
          variants: [{ ...bunVariant, id: "glass", name: "Glass" }],
        }),
        product({
          id: "cava",
          name: "Cava",
          categoryId: "d",
          image: null,
          color: "red",
          variants: [{ ...bunVariant, id: "flute", name: "Flute" }],
        }),
      ],
    });
    await openRow(el, "folder:d");
    for (const key of ["wine", "cava"]) {
      branchButton(root.querySelector(`tr[data-row-key="${key}"]`)!).click();
      await table.updateComplete;
    }
    const frame = (id: string) =>
      root.querySelector<HTMLElement>(`[data-test="color-${id}"] [data-test="thumb-placeholder"]`)!;
    expectMarkedInherited(frame("glass"), paletteFill(el.shadowRoot!, "blue"));
    expect(root.querySelector('[data-test="color-glass"]')!.getAttribute("aria-label")).toBe(
      productInheritedName("Glass", "Drinks"),
    );
    expectOwn(frame("flute"), paletteFill(el.shadowRoot!, "red"));
    expect(root.querySelector('[data-test="color-flute"]')!.getAttribute("aria-label")).toBe(
      t("product.edit_named").replace("{name}", "Flute"),
    );
  });
});

describe("variant media slot", () => {
  const roastChicken = () =>
    product({
      id: "chicken",
      name: "Roast chicken",
      categoryId: "f",
      image: mediaTestReference("chicken.webp"),
      color: "blue",
      variants: [
        { ...bunVariant, id: "half", name: "1/2", image: mediaTestReference("half.webp") },
        {
          ...bunVariant,
          id: "quarter",
          name: "1/4 Chicken",
          customerName: { es: "Quarter chicken" },
          kitchenName: "1/4 CHICKEN",
          image: null,
        },
      ],
    });
  const omelette = () =>
    product({
      id: "omelette",
      name: "Spanish omelette",
      categoryId: "f",
      color: "red",
      variants: [{ ...bunVariant, id: "wedge", name: "Slice", image: null }],
    });

  async function mountOpen() {
    const { el, table, root } = await mountTree({
      categories: [food],
      products: [roastChicken(), omelette()],
    });
    await openRow(el, "folder:f");
    for (const key of ["chicken", "omelette"]) {
      branchButton(root.querySelector(`tr[data-row-key="${key}"]`)!).click();
      await table.updateComplete;
    }
    return { el, table, root };
  }

  it("shows a variant's own photo, else its product's, else its product's colour", async () => {
    const { el, root } = await mountOpen();
    const photo = (id: string) =>
      root.querySelector(`[data-test="color-${id}"] img[part="thumbnail"]`)?.getAttribute("src");
    await vi.waitFor(() =>
      expect(photo("half")).toBe(
        `/media/renditions/v1/${mediaTestReference("half.webp")}/square/7500-2500-200.webp`,
      ),
    );
    await vi.waitFor(() =>
      expect(photo("quarter")).toBe(
        `/media/renditions/v1/${mediaTestReference("chicken.webp")}/square/7500-2500-200.webp`,
      ),
    );
    const placeholder = root.querySelector<HTMLElement>(
      '[data-test="color-wedge"] [data-test="thumb-placeholder"]',
    );
    expect(placeholder).not.toBeNull();
    expect(root.querySelector('[data-test="color-wedge"] img')).toBeNull();
    expect(getComputedStyle(placeholder!).backgroundColor).toBe(paletteFill(el.shadowRoot!, "red"));
    const ring = root.querySelector<HTMLElement>(
      '[data-test="color-quarter"] [data-test="thumb"]',
    )!;
    expect(getComputedStyle(ring).borderTopColor).toBe(paletteFill(el.shadowRoot!, "blue"));
  });

  it("opens the variant's own Edit at its photo from its swatch, without reaching the row", async () => {
    const { el, root } = await mountOpen();
    const media = root.querySelector<HTMLAnchorElement>('[data-test="color-quarter"]')!;
    expect(media).not.toBeNull();
    expect(media.tagName).toBe("A");
    expect(media.getAttribute("href")).toBe("/products/product/quarter?field=image");
    expect(media.getAttribute("aria-label")).toBe(
      t("product.edit_named").replace("{name}", "1/4 Chicken"),
    );
    const sent: unknown[] = [];
    for (const type of ["edit-product", "product-colour"])
      el.addEventListener(type, (e) => sent.push([type, (e as CustomEvent).detail]));
    const reachedRow: Event[] = [];
    media.closest("tr")!.addEventListener("click", (e) => reachedRow.push(e));
    await userEvent.click(media);
    expect(reachedRow).toEqual([]);
    expect(sent).toEqual([["edit-product", { productId: "quarter", field: "image" }]]);
    media.focus();
    expect(root.activeElement).toBe(media);
    await userEvent.keyboard("{Enter}");
    expect(sent).toEqual([
      ["edit-product", { productId: "quarter", field: "image" }],
      ["edit-product", { productId: "quarter", field: "image" }],
    ]);
    expect(root.querySelector("[popover]:popover-open")).toBeNull();
  });

  it("keeps variant swatches indented wide and aligned with product swatches on a phone", async () => {
    const { root } = await mountOpen();
    const box = (id: string) =>
      root.querySelector<HTMLElement>(`[data-test="color-${id}"]`)!.getBoundingClientRect();
    for (const id of ["half", "quarter"]) {
      expect(box(id).left - box("chicken").left, id).toBeCloseTo(16, 0);
      expect(box(id).width, id).toBe(box("chicken").width);
    }
    expect(box("chicken").width).toBeGreaterThan(0);
    await page.viewport(390, 844);
    await vi.waitFor(() => expect(root.host.hasAttribute("narrow")).toBe(true));
    for (const id of ["half", "quarter"]) {
      expect(box(id).left, id).toBeCloseTo(box("chicken").left, 0);
      expect(box(id).width, id).toBe(box("chicken").width);
    }
  });
});

describe("stable column inputs", () => {
  it("keeps columns and filter width texts on an unrelated redraw, then translates them", async () => {
    setLocale("en");
    const { el, table, root } = await mountTree();
    const columns = table.columns;
    root.querySelector<HTMLButtonElement>(".filters-trigger")!.click();
    await table.updateComplete;
    const filters = [...root.querySelectorAll<WtCombobox>("wt-combobox")];
    expect(filters.length).toBe(6);
    await Promise.all(filters.map((filter) => filter.updateComplete));
    const widths = filters.map((filter) =>
      vi.spyOn(filter as unknown as { widthTexts(): string[] }, "widthTexts"),
    );
    el.reordering = !el.reordering;
    await el.updateComplete;
    await table.updateComplete;
    await Promise.all(filters.map((filter) => filter.updateComplete));
    expect(widths.map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(table.columns).toBe(columns);
    setLocale("es");
    el.requestUpdate();
    await el.updateComplete;
    await table.updateComplete;
    expect(table.columns[0]!.label).toBe("Nombre");
    expect(
      table.columns.find((column) => column.key === "modifiers")!.filter!.options[0]!.label,
    ).toBe("Con extras u opciones");
  });

  it("keeps a no-match search through desktop and phone resizing without an uncaught error", async () => {
    const errors: string[] = [];
    const capture = (event: ErrorEvent) => {
      errors.push(event.message);
      event.preventDefault();
    };
    window.addEventListener("error", capture);
    try {
      const { el, table, root } = await mountTree();
      el.search = "Ca";
      await el.updateComplete;
      await table.updateComplete;
      for (const width of [390, 1280, 390]) {
        await page.viewport(width, 844);
        el.style.width = `${width}px`;
        expect(innerWidth).toBe(width);
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        expect(root.querySelector(".empty .message")!.textContent).toBe(table.noMatchesMessage);
        expect(el.search).toBe("Ca");
        expect(root.querySelector("tbody")).toBeNull();
      }
      expect(errors).toEqual([]);
    } finally {
      window.removeEventListener("error", capture);
      await page.viewport(1280, 844);
    }
  });
});

it("keeps columns while live folder warnings and add permission update", async () => {
  const { el, table, root } = await mountTree({ canAddProduct: true });
  const columns = table.columns;
  expect(root.querySelector('[data-test="unrouted-folder"]')).toBeNull();
  const add = root.querySelector<HTMLElementTagNameMap["wt-button"]>(
    `[data-test="add-product-${ROOT_KEY}"]`,
  )!;
  expect(add.disabled).toBe(false);
  el.unroutedFolderIds = ["d"];
  el.canAddProduct = false;
  await el.updateComplete;
  await table.updateComplete;
  expect(
    root.querySelector('tr[data-row-key="folder:d"] [data-test="unrouted-folder"]'),
  ).not.toBeNull();
  expect(add.disabled).toBe(true);
  expect(table.columns).toBe(columns);
});

async function edgeProduct(up = false, fits = false) {
  const categories = Array.from({ length: fits ? 1 : 35 }, (_, i) => ({
    id: `edge-${i}`,
    name: `Category ${String(i).padStart(2, "0")}`,
    parentId: null,
    color: null,
  }));
  const sourceFolder = up ? "edge-30" : "edge-0";
  const { el, root } = await mountTree({
    categories,
    products: [product({ id: "edge-source", name: "Source", categoryId: sourceFolder })],
    reordering: true,
  });
  await openRow(el, `folder:${sourceFolder}`);
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;top:100px;left:40px;width:800px;height:350px;overflow:auto";
  el.parentElement!.append(box);
  box.append(el);
  const from = root.querySelector<HTMLElement>('tr[data-row-key="edge-source"] .drag-grip')!;
  if (up) box.scrollTop = from.getBoundingClientRect().top - box.getBoundingClientRect().top - 100;
  const start = from.getBoundingClientRect();
  const bounds = box.getBoundingClientRect();
  const y = up ? bounds.top + 8 : bounds.bottom - 8;
  const send = (type: string, at = y) =>
    from.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        composed: true,
        cancelable: true,
        pointerType: "touch",
        pointerId: 89,
        clientX: start.left + 8,
        clientY: at,
      }),
    );
  const drops: { keys: string[]; folderId: string }[] = [];
  el.addEventListener("drop-items", (event) => drops.push((event as CustomEvent).detail));
  const initial = box.scrollTop;
  send("pointerdown", start.top + 8);
  send("pointermove");
  return { el, root, box, bounds, send, drops, initial };
}

it.each([false, true])(
  "edge scroll re-reads the category below a stationary product drag (up: %s)",
  async (up) => {
    const { root, box, send, drops, initial } = await edgeProduct(up);
    try {
      for (let frame = 0; frame < 40; frame++) await new Promise(requestAnimationFrame);
      expect(up ? initial - box.scrollTop : box.scrollTop).toBeGreaterThan(350);
      await expect
        .poll(
          () =>
            Number(
              root.querySelector('[part~="drop-target"]')?.closest("tr")?.dataset.rowKey?.slice(12),
            ),
          { timeout: 2000 },
        )
        [up ? "toBeLessThan" : "toBeGreaterThan"](up ? 27 : 3);
      const target = root.querySelector('[part~="drop-target"]')?.closest("tr")?.dataset.rowKey;
      send("pointerup");
      expect(drops).toEqual([{ keys: ["edge-source"], folderId: target!.slice(7) }]);
    } finally {
      send("pointercancel");
      document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 89 }));
      await new Promise(requestAnimationFrame);
    }
  },
  10_000,
);

it.each(["leave", "cancel", "Escape", "disconnect", "fits"])(
  "edge scroll product drag stops on %s",
  async (end) => {
    const { el, box, bounds, send, drops } = await edgeProduct(false, end === "fits");
    try {
      if (end === "fits") expect(box.scrollHeight).toBeLessThanOrEqual(box.clientHeight);
      else await expect.poll(() => box.scrollTop, { timeout: 1500 }).toBeGreaterThan(100);
      if (end === "leave") send("pointermove", bounds.top + bounds.height / 2);
      else if (end === "cancel") send("pointercancel");
      else if (end === "Escape")
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      else if (end === "disconnect") el.remove();
      await el.updateComplete;
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
      const ended = box.scrollTop;
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
      expect(box.scrollTop).toBe(ended);
      expect(drops).toEqual([]);
    } finally {
      send("pointercancel");
      document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 89 }));
      await new Promise(requestAnimationFrame);
    }
  },
);

describe("product-list filters (A463)", () => {
  /** Every filter section in the panel, in the order the panel draws them. */
  async function filterKeys(el: ProductList): Promise<string[]> {
    const root = await tableRoot(el);
    return [...root.querySelectorAll<HTMLElement>(".filter-section")].map(
      (section) => section.dataset.section!,
    );
  }

  function filterOptions(root: ShadowRoot, key: string): [string, string][] {
    const select = root.querySelector<WtCombobox>(`wt-combobox[data-filter="${key}"]`)!;
    return select.options.map((option) => [option.value, option.label]);
  }

  it("draws the filters in the order of the default columns", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [product({ id: "a" })],
      courses: [starters, mains],
    });
    expect(await filterKeys(el)).toEqual([
      "name",
      "course",
      "modifiers",
      "ordering",
      "available",
      "allergens",
      "dietary",
    ]);
  });

  describe("the Course column", () => {
    beforeEach(() => setLocale("en"));

    // Names sort in the ids' order, and the course order differs from both.
    const courseProducts = () => [
      product({
        id: "a-soup",
        name: "A soup",
        courseId: "mains",
        variants: [
          { ...bunVariant, id: "cup", name: "Cup", courseId: "starters" },
          { ...bunVariant, id: "bowl", name: "Bowl", courseId: null },
        ],
      }),
      product({ id: "b-salad", name: "B salad", courseId: "starters" }),
      product({ id: "c-bread", name: "C bread", courseId: null }),
      product({ id: "d-cake", name: "D cake", courseId: "gone" }),
    ];

    async function mountCourses(props: Partial<ProductList> = {}) {
      const { el } = await mountWidget<ProductList>("dashboard-product-list", {
        products: courseProducts(),
        courses: [starters, mains],
        ...props,
      });
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      return { el, table, root: await tableRoot(el) };
    }

    async function expand(table: HTMLElementTagNameMap["wt-data-table"], key: string) {
      table
        .shadowRoot!.querySelector<HTMLElement>(`tr[data-row-key="${key}"] .tree-toggle`)!
        .click();
      await table.updateComplete;
    }

    /** Opens the Filters panel and the Course dropdown, then clicks the row named `label`. */
    async function clickCourse(el: ProductList, label: string): Promise<void> {
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      const root = table.shadowRoot!;
      const panel = root.querySelector<HTMLElement>(".filters-panel")!;
      if (getComputedStyle(panel).display === "none") {
        await userEvent.click(root.querySelector<HTMLElement>(".filters-trigger")!);
        await table.updateComplete;
      }
      const filter = root.querySelector<WtCombobox>('wt-combobox[data-filter="course"]')!;
      if (!filter.shadowRoot!.querySelector(".trigger")!.matches('[aria-expanded="true"]')) {
        await userEvent.click(filter.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
        await filter.updateComplete;
      }
      const option = [...filter.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (row) => row.textContent!.trim() === label,
      )!;
      await userEvent.click(option);
      await el.updateComplete;
      await table.updateComplete;
    }

    it("starts hidden and sits after Name when shown", async () => {
      const { table, root } = await mountCourses();
      const box = root.querySelector<HTMLInputElement>('input[data-column="course"]')!;
      expect(box.checked).toBe(false);
      box.checked = true;
      box.dispatchEvent(new Event("change"));
      await table.updateComplete;
      const headings = [...root.querySelectorAll("thead th:not(.select)")].map((th) =>
        th.textContent!.replace(/[▲▼]/g, "").trim(),
      );
      expect(headings[1]).toBe("Course");
    });

    it("names each product's course, leaves none blank and marks one it does not know", async () => {
      showColumns("course");
      const { table, root } = await mountCourses({
        categories: [food],
        products: [
          ...courseProducts(),
          product({ id: "e-pie", name: "E pie", categoryId: "f", courseId: "mains" }),
        ],
      });
      const cell = (key: string) => cellUnder(root, key, "Course").textContent!.trim();
      expect(cell("a-soup")).toBe("Mains");
      expect(cell("b-salad")).toBe("Starters");
      expect(cell("c-bread")).toBe("");
      expect(cell("d-cake")).toBe(t("editor.missing_choice"));
      expect(cell("folder:f")).toBe("");
      await expand(table, "a-soup");
      expect(cell("a-soup:cup")).toBe("Starters");
      expect(cell("a-soup:bowl")).toBe("");
    });

    it("sorts in firing order, an unknown course after every known one and no course last", async () => {
      showColumns("course");
      const { table, root } = await mountCourses();
      root.querySelector<HTMLElement>('button[data-sort="course"]')!.click();
      await table.updateComplete;
      expect(table.sortDirection).toBe("ascending");
      expect(rowKeys(root)).toEqual(["b-salad", "a-soup", "d-cake", "c-bread"]);
      root.querySelector<HTMLElement>('button[data-sort="course"]')!.click();
      await table.updateComplete;
      expect(table.sortDirection).toBe("descending");
      expect(rowKeys(root)).toEqual(["d-cake", "a-soup", "b-salad", "c-bread"]);
    });

    it("offers the courses in firing order, then No course, and names the picked courses", async () => {
      const { el, root } = await mountCourses();
      expect(filterOptions(root, "course")).toEqual([
        ["", "Any course"],
        ["starters", "Starters"],
        ["mains", "Mains"],
        ["no-course", "No course"],
      ]);
      await clickCourse(el, "Starters");
      await clickCourse(el, "Mains");
      const filter = root.querySelector<WtCombobox>('wt-combobox[data-filter="course"]')!;
      expect(filter.values).toEqual(["starters", "mains"]);
      await expect
        .element(filter.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!, {
          timeout: 1000,
        })
        .toHaveAccessibleName(/Starters, Mains$/);
    });

    it("keeps the products with no course when No course is clicked, and those fired as Starters when Starters is", async () => {
      const { el, table, root } = await mountCourses();
      await expand(table, "a-soup");
      await clickCourse(el, "No course");
      expect(rowKeys(root)).toEqual(["c-bread"]);
      await clickCourse(el, "No course");
      await clickCourse(el, "Starters");
      expect(rowKeys(root)).toEqual(["a-soup", "a-soup:cup", "b-salad"]);
    });

    it("has no Course filter while there are no courses, and applies a remembered choice once they arrive", async () => {
      sessionStorage.setItem(
        "waitron.products.table",
        JSON.stringify({ filters: { course: ["mains"] } }),
      );
      const { el, table, root } = await mountCourses({ courses: [] });
      expect(await filterKeys(el)).not.toContain("course");
      expect(rowKeys(root)).toEqual(["a-soup", "b-salad", "c-bread", "d-cake"]);
      el.courses = [starters, mains];
      await el.updateComplete;
      await table.updateComplete;
      expect(await filterKeys(el)).toContain("course");
      expect(rowKeys(root)).toEqual(["a-soup"]);
    });

    it("draws a renamed course in the cell and the filter without a remount", async () => {
      showColumns("course");
      const { el, table, root } = await mountCourses();
      el.courses = [starters, { ...mains, name: "Main courses" }];
      await el.updateComplete;
      await table.updateComplete;
      expect(cellUnder(root, "a-soup", "Course").textContent!.trim()).toBe("Main courses");
      expect(filterOptions(root, "course")).toContainEqual(["mains", "Main courses"]);
    });
  });

  it("filters products by whether they have extras or options", async () => {
    setLocale("en");
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({ id: "a-plain", name: "A plain" }),
        product({
          id: "b-dressed",
          name: "B dressed",
          modifiers: [{ kind: "extras", id: "ex-1" }],
          variants: [bunVariant],
        }),
      ],
      extraLists: [{ id: "ex-1", name: "Tapas" }],
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const root = await tableRoot(el);
    expect(filterOptions(root, "modifiers")).toEqual([
      ["", "Any"],
      ["has", "Has extras or options"],
      ["none", "No extras or options"],
    ]);
    await choose(el, "modifiers", "has");
    root.querySelector<HTMLElement>('tr[data-row-key="b-dressed"] .tree-toggle')!.click();
    await table.updateComplete;
    expect(rowKeys(root)).toEqual(["b-dressed", "b-dressed:small"]);
    await choose(el, "modifiers", "none");
    expect(rowKeys(root)).toEqual(["a-plain"]);
  });

  it("filters products by whether they have an active variant", async () => {
    setLocale("en");
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({ id: "plain", name: "A plain" }),
        product({
          id: "bun",
          name: "B bun",
          variants: [
            { ...bunVariant, id: "old-small", active: false },
            bunVariant,
            { ...bunVariant, id: "old-large", active: false },
          ],
        }),
        product({
          id: "archived-only",
          name: "C archived-only",
          variants: [{ ...bunVariant, id: "large", active: false }],
        }),
      ],
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const root = await tableRoot(el);
    const filter = root.querySelector<WtCombobox>('wt-combobox[data-filter="name"]');
    expect(filter?.label).toBe("Variants");
    expect(filterOptions(root, "name")).toEqual([
      ["", "Any"],
      ["has", "Has variants"],
      ["none", "No variants"],
    ]);
    await choose(el, "name", "has");
    expect(rowKeys(root)).toEqual(["bun"]);
    root.querySelector<HTMLElement>('tr[data-row-key="bun"] .tree-toggle')!.click();
    await table.updateComplete;
    expect(rowKeys(root)).toEqual(["bun", "bun:small"]);
    await choose(el, "name", "none");
    expect(rowKeys(root)).toEqual(["plain", "archived-only"]);
    await choose(el, "name", "");
    expect(rowKeys(root)).toEqual(["plain", "bun", "bun:small", "archived-only"]);
  });

  describe("matching category counts", () => {
    beforeEach(() => setLocale("en"));

    const withModifiers = [{ kind: "extras" as const, id: "ex-1" }];
    const count = (root: ShadowRoot, id: string) =>
      root.querySelector(`[data-test="count-${id}"]`)?.textContent?.trim();

    it("keeps only categories with Modifiers matches, including matches in subcategories", async () => {
      const { el, root } = await mountTree({
        products: treeProducts().map((row) =>
          row.id === "lager" ? { ...row, modifiers: withModifiers } : row,
        ),
      });
      expect(count(root, "d")).toBe("1 category, 1 product");
      await choose(el, "modifiers", "has");
      expect(rowKeys(root)).toEqual(["folder:d", "folder:b", "lager"]);
      expect(count(root, "root")).toBe("1 of 3 products");
      expect(count(root, "d")).toBe("1 of 2 products");
      expect(count(root, "b")).toBe("1 of 1 product");
      const categoryToggle = vi.fn();
      el.addEventListener("category-toggle", categoryToggle);
      await openRow(el, "folder:d");
      expect(rowKeys(root)).toEqual(["folder:d"]);
      expect(categoryToggle).not.toHaveBeenCalled();
      await choose(el, "modifiers", "");
      expect(rowKeys(root)).toEqual(["folder:d", "folder:f", "bread"]);
      expect(count(root, "d")).toBe("1 category, 1 product");
      expect(count(root, "f")).toBe("0 products");
    });

    it("counts a product once when only its variants match Course", async () => {
      const { el, root } = await mountTree({
        courses: [starters, mains],
        products: [
          product({ id: "cola", categoryId: "d", courseId: "mains" }),
          product({ id: "ale", categoryId: "d", courseId: "starters", active: false }),
          product({
            id: "lager",
            categoryId: "b",
            courseId: "mains",
            variants: [
              { ...bunVariant, courseId: "starters" },
              { ...bunVariant, id: "large", courseId: "starters" },
            ],
          }),
        ],
      });
      await choose(el, "course", ["starters"]);
      expect(count(root, "d")).toBe("1 of 2 products");
    });

    it("drops a category when its products satisfy the two filters only separately", async () => {
      const { el, root } = await mountTree({
        courses: [starters, mains],
        products: [
          product({
            id: "cola",
            categoryId: "d",
            courseId: "mains",
            modifiers: withModifiers,
          }),
          product({ id: "lager", categoryId: "b", courseId: "starters" }),
        ],
      });
      await choose(el, "modifiers", "has");
      await choose(el, "course", ["starters"]);
      expect(rowKeys(root)).toEqual([]);
      expect(count(root, "root")).toBe("0 of 2 products");
    });

    it("keeps the name box for a category being renamed while a filter hides its branch", async () => {
      const { el, table, root } = await mountTree({
        categories: [
          drinks,
          beer,
          food,
          { ...beer, id: "desserts", name: "Desserts", parentId: "f" },
        ],
      });
      el.nameDraft = { kind: "rename", categoryId: "desserts" };
      await el.updateComplete;
      await vi.waitFor(() => expect(focusedName(el)).toBe("category-name"));
      await userEvent.keyboard("{End}!");
      await choose(el, "modifiers", "has");
      expect(rowKeys(root)).toEqual(["folder:f", "folder:desserts"]);
      const box = root.querySelector<HTMLElementTagNameMap["wt-input"]>(
        'tr[data-row-key="folder:desserts"] wt-input[name="category-name"]',
      );
      expect(focusedName(el)).toBe("category-name");
      expect(box?.shadowRoot?.querySelector("input")?.value).toBe("Desserts!");
      el.nameDraft = null;
      await el.updateComplete;
      await table.updateComplete;
      expect(rowKeys(root)).toEqual([]);
    });

    it("searches empty categories by name until a column filter is applied", async () => {
      const { el, table, root } = await mountTree({
        products: treeProducts().map((row) =>
          row.id === "cola" ? { ...row, modifiers: withModifiers } : row,
        ),
        search: "Food",
      });
      expect(rowKeys(root)).toEqual(["folder:f"]);
      await choose(el, "modifiers", "has");
      expect(rowKeys(root)).toEqual([]);
      el.search = "Drinks";
      await el.updateComplete;
      await table.updateComplete;
      expect(rowKeys(root)).toEqual(["folder:d"]);
      expect(count(root, "d")).toBe("1 of 2 products");
      await openRow(el, "folder:d");
      expect(rowKeys(root)).toEqual(["folder:d", "cola"]);
    });
  });

  it("keeps products by allergen state, a never-checked one apart from a checked allergen-free one", async () => {
    setLocale("en");
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({ id: "a-pending", name: "A", allergens: null }),
        product({ id: "b-none", name: "B", allergens: {} }),
        product({
          id: "c-declared",
          name: "C",
          allergens: { gluten: { kinds: ["wheat" as const] } },
        }),
      ],
    });
    const root = await tableRoot(el);
    expect(filterOptions(root, "allergens")).toEqual([
      ["", "Any"],
      ["pending", allergenStateName("pending")],
      ["none", allergenStateName("none")],
      ["declared", allergenStateName("declared")],
    ]);
    await choose(el, "allergens", "pending");
    expect(rowKeys(root)).toEqual(["a-pending"]);
    await choose(el, "allergens", "none");
    expect(rowKeys(root)).toEqual(["b-none"]);
    await choose(el, "allergens", "declared");
    expect(rowKeys(root)).toEqual(["c-declared"]);
  });

  it("keeps products with dietary info, from their declarations or a diet override, or with none", async () => {
    showColumns("dietary");
    setLocale("en");
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({ id: "a-declared", name: "A", dietaryDeclarations: ["vegan"] }),
        product({ id: "b-override", name: "B", dietOverride: { halal: "no" } }),
        product({ id: "c-contains", name: "C", dietOverride: { addContains: ["meat"] } }),
        product({ id: "d-nothing", name: "D" }),
      ],
    });
    const root = await tableRoot(el);
    expect(filterOptions(root, "dietary")).toEqual([
      ["", "Any"],
      ["has", "Has"],
      ["none", "None"],
    ]);
    await choose(el, "dietary", "has");
    expect(rowKeys(root)).toEqual(["a-declared", "b-override"]);
    await choose(el, "dietary", "none");
    expect(rowKeys(root)).toEqual(["c-contains", "d-nothing"]);
    expect(cellUnder(root, "d-nothing", "Dietary info").textContent!.trim()).toBe("");
    await choose(el, "dietary", "has");
    expect(cellUnder(root, "a-declared", "Dietary info").textContent!.trim()).toBe("Vegan");
    expect(cellUnder(root, "b-override", "Dietary info").textContent!.trim()).toBe("Halal: No");
  });

  it("shows the new Available column despite a saved hidden Availability column", async () => {
    localStorage.setItem("waitron.products.table:columns", JSON.stringify({ availability: false }));
    const { root } = await mountTree({ categories: [], products: [product()] });
    expect(
      [...root.querySelectorAll("thead button[data-sort]")].map((button) =>
        button.getAttribute("data-sort"),
      ),
    ).toEqual(["name", "price", "available"]);
    const control = cellUnder(root, "prod-1", t("editor.available")).querySelector("wt-switch");
    expect(control?.accessibleName).toBe(`${t("editor.available")}: ${product().name}`);
    expect(control?.checked).toBe(true);
  });

  it("filters availability by the variant and its parent while leaving the variant switch independent", async () => {
    setLocale("en");
    const { table, root } = await mountTree({
      categories: [],
      products: [
        product({
          id: "mixed",
          name: "A bun",
          variants: [bunVariant, { ...bunVariant, id: "large", available: false }],
        }),
        product({ id: "off", name: "B bun", available: false, variants: [bunVariant] }),
        product({
          id: "inactive-variant",
          name: "C bun",
          variants: [{ ...bunVariant, active: false, available: false }],
        }),
      ],
    });
    expect(filterOptions(root, "available")).toEqual([
      ["", "Any"],
      ["yes", "Yes"],
      ["no", "No"],
    ]);
    table.setExpanded("mixed", true);
    table.setExpanded("off", true);
    table.chooseFilter("available", ["yes"]);
    await table.updateComplete;
    expect(rowKeys(root)).toEqual(["mixed", "mixed:small", "inactive-variant"]);
    table.chooseFilter("available", ["no"]);
    await table.updateComplete;
    expect(rowKeys(root)).toEqual(["mixed", "mixed:large", "off", "off:small"]);
    expect(cellUnder(root, "off:small", "Available").querySelector("wt-switch")?.checked).toBe(
      true,
    );
  });

  it("sorts Available as on, then off", async () => {
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({ id: "a-gone", name: "A", active: false }),
        product({ id: "b-sold-out", name: "B", available: false }),
        product({ id: "c-ok", name: "C" }),
      ],
    });

    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const root = await tableRoot(el);
    const sort = root.querySelector<HTMLButtonElement>('button[data-sort="available"]')!;
    const tapHeight = parseFloat(getComputedStyle(sort).getPropertyValue("--wt-tap-min"));
    expect(sort.getBoundingClientRect().height).toBeGreaterThanOrEqual(tapHeight);
    sort.click();
    await table.updateComplete;
    expect(rowKeys(root)).toEqual(["c-ok", "b-sold-out"]);
  });

  it.each([
    ["en", "Unavailable"],
    ["es", "No disponible"],
  ])("in %s, names each switch and labels only unavailable rows", async (locale, words) => {
    setLocale(locale);
    const removed = { ...bunVariant, id: "large", name: "Large", active: false };
    const soldOut = { ...bunVariant, id: "medium", name: "Medium", available: false };
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({ id: "a-ok", name: "A ok", variants: [bunVariant, soldOut, removed] }),
        product({ id: "b-sold-out", name: "B sold out", available: false }),
        product({ id: "c-gone", name: "C gone", active: false, available: true }),
        product({ id: "d-both", name: "D both", active: false, available: false }),
      ],
    });

    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const root = await tableRoot(el);
    root.querySelector<HTMLElement>('tr[data-row-key="a-ok"] .tree-toggle')!.click();
    await table.updateComplete;
    const heading = t("editor.available");
    expect(heading).toBe(locale === "en" ? "Available" : "Disponible");
    for (const [key, name, available] of [
      ["a-ok", "A ok", true],
      ["a-ok:small", `A ok, ${bunVariant.name}`, true],
      ["a-ok:medium", `A ok, ${soldOut.name}`, false],
      ["b-sold-out", "B sold out", false],
    ] as const) {
      const control = cellUnder(root, key, heading).querySelector("wt-switch")!;
      expect(control.checked).toBe(available);
      await expect
        .element(control.shadowRoot!.querySelector("input")!)
        .toHaveAccessibleName(`${heading}: ${name}`);
      const label = cellUnder(root, key, t("product.name")).querySelector(
        '[data-test="availability-badge"]',
      );
      expect(label?.textContent?.trim()).toBe(available ? undefined : words);
    }
  });
});

it("A461 pointer drop carries visible ticks and preserves hidden ticks", async () => {
  const { el, root } = await mountTree({
    selecting: true,
    selected: ["iced", "cake"],
    categories: [
      drinks,
      food,
      { id: "storage", name: "Cake storage", parentId: null, color: null },
    ],
    products: [
      product({ id: "iced", name: "Iced coffee", categoryId: "d" }),
      product({ id: "cake", name: "Coffee cake", categoryId: "f" }),
    ],
    search: "cake",
  });
  const drops: unknown[] = [];
  el.addEventListener("drop-items", (event) => drops.push((event as CustomEvent).detail));
  expect(root.querySelector('tr[data-row-key="iced"]')).toBeNull();
  const from = root.querySelector<HTMLElement>('tr[data-row-key="cake"] [part~="product-cell"]')!;
  const to = root.querySelector<HTMLElement>(
    'tr[data-row-key="folder:storage"] [part~="folder-cell"]',
  )!;
  const send = (type: string, over: Element) => {
    const box = over.getBoundingClientRect();
    from.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        composed: true,
        cancelable: true,
        pointerId: 51,
        clientX: box.left + 8,
        clientY: box.top + 8,
      }),
    );
  };
  send("pointerdown", from);
  send("pointermove", to);
  send("pointerup", to);
  expect(drops).toEqual([{ keys: ["cake"], folderId: "storage" }]);
  expect(el.selected).toEqual(["iced", "cake"]);
});

it.each([390, 1280])(
  "A461 keeps the name and path readable before Actions at %i",
  async (width) => {
    await page.viewport(width, 844);
    expect(window.innerWidth).toBe(width);
    setLocale("en-GB");
    const { el, table, root } = await mountTree({
      categories: [
        {
          ...drinks,
          name:
            width === 1280
              ? "Drinks"
              : "Long category name ".repeat(8) + "UnbrokenCategory".repeat(12),
        },
      ],
      products: [product({ id: "coffee", name: "Iced coffee", categoryId: "d" })],
      search: "coffee",
      selecting: true,
    });
    el.style.width = "100%";
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    const row = root.querySelector('tr[data-row-key="coffee"]')!;
    const path = row.querySelector<HTMLElement>('[part~="search-path"]')!;
    const line = row.querySelector<HTMLElement>(
      '[part~="search-name-line"], [part="phone-row-title"]',
    )!;
    const range = document.createRange();
    range.selectNodeContents(path);
    const rects = [...range.getClientRects()];
    const actions = row.querySelector("td:last-child")!.getBoundingClientRect();
    expect(rects.length).toBeGreaterThan(0);
    for (const rect of rects) expect(rect.right).toBeLessThanOrEqual(actions.left + 1);
    const nameRange = document.createRange();
    nameRange.selectNodeContents(line.querySelector("strong")!);
    const name = nameRange.getBoundingClientRect();
    if (width === 1280) expect(Math.abs(rects[0]!.bottom - name.bottom)).toBeLessThanOrEqual(3);
    else {
      expect(rects.length).toBeGreaterThan(1);
      expect(rects[0]!.top).toBeGreaterThanOrEqual(name.bottom);
    }
    expect(row.querySelector('td.select input[type="checkbox"]')).not.toBeNull();
    expect(row.querySelector("wt-row-actions")).not.toBeNull();
    await table.updateComplete;
  },
);

it("A461 path colour font and gap follow host tokens", async () => {
  const { el, root } = await mountTree({ search: "cola" });
  const path = root.querySelector<HTMLElement>('[part~="search-path"]')!;
  const line = root.querySelector<HTMLElement>('[part~="search-name-line"]')!;
  el.style.setProperty("--wt-color-text-muted", "rgb(13, 57, 91)");
  el.style.setProperty("--wt-font-size-sm", "19px");
  el.style.setProperty("--wt-space-2", "17px");
  expect(getComputedStyle(path).color).toBe("rgb(13, 57, 91)");
  expect(getComputedStyle(path).fontSize).toBe("19px");
  expect(getComputedStyle(line).columnGap).toBe("17px");
});

it.each([0, 1])("A461 highlights the hovered Products copy %i", async (copy) => {
  const { el, table, root } = await mountTree({
    reordering: true,
    search: "coffee",
    categories: [
      { id: "bar", name: "Coffee bar", parentId: null, color: null },
      { id: "coffee", name: "Coffee", parentId: "bar", color: null },
    ],
    products: [
      product({ id: "iced", name: "Iced coffee", categoryId: "coffee" }),
      product({ id: "cake", name: "Coffee cake", categoryId: "bar" }),
    ],
  });
  await openRow(el, "folder:bar");
  const copies = () => [...root.querySelectorAll<HTMLElement>('tr[data-row-key="folder:coffee"]')];
  expect(copies()).toHaveLength(2);
  const from = root.querySelector<HTMLElement>('tr[data-row-key="cake"] .drag-grip')!;
  const send = (type: string, over: Element) => {
    const box = over.getBoundingClientRect();
    from.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        composed: true,
        cancelable: true,
        pointerId: 91,
        clientX: box.left + 8,
        clientY: box.top + box.height / 2,
      }),
    );
  };
  const drops: unknown[] = [];
  el.addEventListener("drop-items", (event) => drops.push((event as CustomEvent).detail));
  send("pointerdown", from);
  send(
    "pointermove",
    copies()[copy]!.querySelector('td[data-col="name"]') ?? copies()[copy]!.querySelector("td")!,
  );
  await el.updateComplete;
  await table.updateComplete;
  expect(copies().map((row) => row.querySelector('[part~="drop-target"]') !== null)).toEqual(
    copy === 0 ? [true, false] : [false, true],
  );
  send("pointerup", copies()[copy]!);
  expect(drops).toEqual([{ keys: ["cake"], folderId: "coffee" }]);
});

it.each(
  [390, 1280].flatMap((width) =>
    ["en-GB", "es-ES"].flatMap((locale) =>
      ["light", "dark"].map((theme) => [width, locale, theme] as const),
    ),
  ),
)("A462 Products native select-all aligns at %i px (%s, %s)", async (width, locale, theme) => {
  const before = currentLocale();
  try {
    setLocale(locale);
    await page.viewport(width, 844);
    const { el, root } = await mountTree({
      selecting: true,
      reordering: true,
      products: [
        product({
          id: "bread",
          name: "Bread with a long name to wrap on a phone",
          categoryId: null,
        }),
      ],
    });
    el.parentElement!.setAttribute("data-theme", theme);
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await vi.waitFor(() => expect(table.hasAttribute("phone-rows")).toBe(width === 390));

    const header = root.querySelector<HTMLInputElement>("[data-test=select-all]")!;
    expect(header).not.toBeNull();
    if (width === 390) header.focus();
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
      // A phone-width tree stacks the checkbox above the grip; a wide one puts them side by side.
      if (grip && width === 390)
        expect(b.bottom).toBeLessThanOrEqual(grip.getBoundingClientRect().top);
      if (grip && width === 1280)
        expect(b.right).toBeLessThanOrEqual(grip.getBoundingClientRect().left);
      expect(b.right).toBeLessThanOrEqual(cell.nextElementSibling!.getBoundingClientRect().left);
    }

    expect(root.querySelector(`[data-test="select-${ROOT_KEY}"]`)).toBeNull();
  } finally {
    setLocale(before);
  }
});

it("A462 Products root replaces Expand all and closes every level", async () => {
  const { el, root, table } = await mountTree({
    selecting: true,
    reordering: true,
    products: [
      ...treeProducts(),
      product({ id: "bun", name: "Bun", categoryId: "b", variants: [bunVariant] }),
    ],
  });
  expect(root.querySelector(".expand-all")).toBeNull();
  const top = () => root.querySelector<HTMLElement>('tr[data-row-key="root"]')!;
  const toggle = () => top().querySelector<HTMLButtonElement>(".tree-toggle")!;
  expect(top().getAttribute("aria-expanded")).toBe("true");
  expect(toggle()).not.toBeNull();
  expect(toggle().getAttribute("aria-label")).toBe(
    t("folders.close_named").replace("{name}", t("folders.all_products")),
  );
  expect(top().querySelector('input[type="checkbox"], .row-activate, .drag-grip')).toBeNull();
  expect(top().querySelector('[data-test="color-root"]')).not.toBeNull();
  expect(top().querySelector('[data-test="actions-root"]')).not.toBeNull();
  await openRow(el, "folder:d");
  await openRow(el, "folder:b");
  root.querySelector<HTMLButtonElement>('tr[data-row-key="bun"] .tree-toggle')!.click();
  await table.updateComplete;
  expect(rowKeys(root)).toContain("bun:small");
  const toggles: unknown[] = [];
  el.addEventListener("category-toggle", (event) => toggles.push((event as CustomEvent).detail));
  toggle().focus();
  await userEvent.keyboard("{Enter}");
  await table.updateComplete;
  expect(rowKeys(root)).toEqual([]);
  for (const key of ["root", "folder:d", "folder:b", "bun"])
    expect(table.isExpanded(key), key).toBe(false);
  expect(toggles).toEqual([{ categoryId: null, open: false }]);
  toggle().click();
  await table.updateComplete;
  expect(rowKeys(root)).toEqual(["folder:d", "folder:f", "bread"]);
  expect(toggles).toEqual([
    { categoryId: null, open: false },
    { categoryId: null, open: true },
  ]);
});

it("A462 Products remembers a closed root and deep-link reveal opens only its path", async () => {
  const first = await mountTree({
    products: [...treeProducts(), product({ id: "cake", name: "Cake", categoryId: "f" })],
  });
  await openRow(first.el, "folder:f");
  await openRow(first.el, "folder:d");
  await openRow(first.el, "folder:b");
  const toggle = first.root.querySelector<HTMLButtonElement>(
    'tr[data-row-key="root"] .tree-toggle',
  );
  expect(toggle).not.toBeNull();
  toggle!.click();
  await first.table.updateComplete;
  expect(JSON.parse(localStorage.getItem("waitron.products.table:expanded")!)).toEqual([]);
  expect(JSON.parse(localStorage.getItem("waitron.products.table:collapsed")!)).toEqual(
    expect.arrayContaining(["root", "folder:d", "folder:b", "folder:f"]),
  );
  cleanupWidgets();
  const second = await mountTree();
  expect(rowKeys(second.root)).toEqual([]);
  expect(second.table.isExpanded("root")).toBe(false);
  await second.el.revealCategory("b");
  expect(rowKeys(second.root)).toEqual([
    "folder:d",
    "folder:b",
    "lager",
    "cola",
    "folder:f",
    "bread",
  ]);
  expect(second.table.isExpanded("folder:f")).toBe(false);
});

it("A462 Products closes saved descendant openings through a flat search branch", async () => {
  const { el, root, table } = await mountTree({
    products: [
      ...treeProducts(),
      product({ id: "bun", name: "Bun", categoryId: "b", variants: [bunVariant] }),
    ],
  });
  await openRow(el, "folder:d");
  await openRow(el, "folder:b");
  table.setExpanded("bun", true);
  await table.updateComplete;
  el.search = "Beer";
  await el.updateComplete;
  await table.updateComplete;
  const toggles = vi.fn();
  el.addEventListener("category-toggle", toggles);
  await openRow(el, "folder:b");
  await openRow(el, "folder:b");
  expect(table.isExpanded("bun")).toBe(false);
  expect(toggles).not.toHaveBeenCalled();
  el.search = "";
  await el.updateComplete;
  await table.updateComplete;
  expect(rowKeys(root)).toEqual(["folder:d", "folder:b", "cola", "folder:f", "bread"]);
  expect(table.isExpanded("folder:b")).toBe(false);
  cleanupWidgets();
  const again = await mountTree();
  expect(again.table.isExpanded("folder:b")).toBe(false);
  expect(again.table.isExpanded("bun")).toBe(false);
});

it("closing a filtered Products branch keeps its remembered descendants open after clear and refresh", async () => {
  const { el, root, table } = await mountTree({
    products: treeProducts().map((row) =>
      row.id === "cola" ? { ...row, modifiers: [{ kind: "extras" as const, id: "ex-1" }] } : row,
    ),
  });
  await openRow(el, "folder:d");
  await openRow(el, "folder:b");
  await choose(el, "modifiers", "has");
  expect(rowKeys(root)).toContain("cola");
  expect(rowKeys(root)).not.toContain("lager");
  await openRow(el, "folder:d");
  expect(table.isExpanded("folder:d")).toBe(false);
  expect(table.isExpanded("folder:b")).toBe(false);
  await choose(el, "modifiers", "");
  el.categories = [...el.categories];
  await el.updateComplete;
  await table.updateComplete;
  expect(rowKeys(root)).toEqual(["folder:d", "folder:b", "lager", "cola", "folder:f", "bread"]);
  expect(table.isExpanded("folder:d")).toBe(true);
  expect(table.isExpanded("folder:b")).toBe(true);
});

it.each(
  [390, 1280].flatMap((width) =>
    ["en-GB", "es-ES"].flatMap((locale) =>
      ["light", "dark"].map((theme) => [width, locale, theme] as const),
    ),
  ),
)("A462 Products root controls render at %i px (%s, %s)", async (width, locale, theme) => {
  const previousLocale = currentLocale();
  const previousTheme = document.documentElement.getAttribute("data-theme");
  try {
    setLocale(locale);
    document.documentElement.setAttribute("data-theme", theme);
    await page.viewport(width, 844);
    expect(window.innerWidth).toBe(width);
    const { el, root, table } = await mountTree({ selecting: true, reordering: true });
    el.parentElement!.setAttribute("data-theme", theme);
    const frame = async () => {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      const top = root.querySelector<HTMLElement>('tr[data-row-key="root"]')!;
      const color = getComputedStyle(top).color;
      expect(color).toBe(theme === "light" ? "rgb(35, 31, 32)" : "rgb(236, 238, 242)");
    };
    await openRow(el, "folder:d");
    await openRow(el, "folder:b");
    await frame();
    branchButton(root.querySelector('tr[data-row-key="root"]')!).click();
    await table.updateComplete;
    expect(rowKeys(root)).toEqual([]);
    await frame();
    branchButton(root.querySelector('tr[data-row-key="root"]')!).click();
    await table.updateComplete;
    expect(rowKeys(root)).toEqual(["folder:d", "folder:f", "bread"]);
    await frame();
  } finally {
    setLocale(previousLocale);
    if (previousTheme === null) document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", previousTheme);
    await page.viewport(1280, 844);
  }
});

describe("A668 effective allergen cells", () => {
  it.each([null, {}, { milk: {} }] as Product["allergens"][])(
    "shows inherited allergen badges muted and upright for %j",
    async (allergens) => {
      showColumns("allergens");
      setLocale("en");
      const { el, table, root } = await mountTree({
        categories: [],
        products: [
          product({
            id: "dish",
            name: "Dish",
            allergens,
            variants: [
              { ...bunVariant, unitPrice: null },
              {
                ...bunVariant,
                id: "own",
                name: "Own",
                allergensInherited: false,
                effective: {
                  unitPrice: "1.00",
                  takeawayVatRate: "10.00",
                  categoryId: null,
                  allergens: {},
                  courseId: null,
                },
              },
            ],
          }),
        ],
      });
      root.querySelector<HTMLElement>('tr[data-row-key="dish"] .tree-toggle')!.click();
      await table.updateComplete;
      const name = cellUnder(root, "dish", "Name").querySelector<HTMLElement>(
        '[part~="product-cell"]',
      )!;
      expect(name.checkVisibility()).toBe(true);
      const badge = (key: string) =>
        cellUnder(root, key, "Allergens").querySelector<HTMLElement>(
          '[data-test="allergen-state"]',
        );
      expect(badge("dish:small")).not.toBeNull();
      expect(badge("dish:small")!.textContent!.trim()).toBe(
        allergens === null ? "Not reviewed" : Object.keys(allergens).length ? "Declared" : "None",
      );
      el.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
      expect(getComputedStyle(name).color).not.toBe("rgb(7, 8, 9)");
      expect(getComputedStyle(badge("dish:small")!).color).toBe("rgb(7, 8, 9)");
      expect(getComputedStyle(badge("dish:small")!).fontStyle).toBe("normal");
      expect(badge("dish:own")!.textContent!.trim()).toBe("None");
      expect(getComputedStyle(badge("dish:own")!).color).not.toBe("rgb(7, 8, 9)");
      expect(getComputedStyle(badge("dish:own")!).fontStyle).toBe("normal");
      const inheritedPrice = cellUnder(root, "dish:small", t("product.price")).querySelector(
        '[data-test="price"]',
      )!;
      expect(getComputedStyle(inheritedPrice).color).toBe(
        getComputedStyle(badge("dish:small")!).color,
      );
      expect(getComputedStyle(inheritedPrice).fontStyle).toBe("normal");
      expect(badge("dish")!.textContent!.trim()).toBe(
        allergens === null ? "Not reviewed" : Object.keys(allergens).length ? "Declared" : "None",
      );
      expect(getComputedStyle(badge("dish")!).color).not.toBe("rgb(7, 8, 9)");
    },
  );
  it("filters variants by effective allergen state and retains the pending filter key", async () => {
    setLocale("en");
    const own = (id: string, allergens: Product["allergens"]): ListedVariant => ({
      ...bunVariant,
      id,
      name: id,
      allergensInherited: false,
      ownTakeawayVatRate: false,
      effective: {
        unitPrice: "1.00",
        takeawayVatRate: "10.00",
        categoryId: null,
        allergens,
        courseId: null,
      },
    });
    const { el, table, root } = await mountTree({
      categories: [],
      products: [
        product({
          id: "dish",
          name: "Dish",
          allergens: null,
          variants: [
            bunVariant,
            own("none", {}),
            own("eggs", { eggs: {} }),
            { ...own("archived", {}), active: false },
          ],
        }),
      ],
    });
    root.querySelector<HTMLElement>('tr[data-row-key="dish"] .tree-toggle')!.click();
    await table.updateComplete;
    const filter = root.querySelector<WtCombobox>('wt-combobox[data-filter="allergens"]')!;
    expect(filter.options.map(({ value, label }) => [value, label])).toEqual([
      ["", "Any"],
      ["pending", "Not reviewed"],
      ["none", "None"],
      ["declared", "Declared"],
    ]);
    for (const [state, key] of [
      ["none", "none"],
      ["declared", "eggs"],
      ["pending", "small"],
    ]) {
      await chooseOption(filter, state!);
      await table.updateComplete;
      expect(rowKeys(root)).toContain(`dish:${key}`);
      expect(rowKeys(root).filter((key) => key.startsWith("dish:"))).toEqual([`dish:${key}`]);
    }
    el.products = [...el.products];
    await el.updateComplete;
    await table.updateComplete;
    expect(table.filterValues("allergens")).toEqual(["pending"]);
  });
});

describe("help mode", () => {
  afterEach(() => setHelpMode(false));

  async function availabilityBadge(root: ShadowRoot): Promise<WtHelpTooltip> {
    const heading = [...root.querySelectorAll("thead th")].find((cell) =>
      cell.textContent!.trim().startsWith(t("editor.available")),
    )!;
    const badge = heading.querySelector<WtHelpTooltip>("wt-help-tooltip");
    expect(badge).not.toBeNull();
    await badge!.updateComplete;
    return badge!;
  }

  it.each([
    { locale: "en-GB", name: "Help: Available" },
    { locale: "es-ES", name: "Ayuda: Disponible" },
  ])("the Available column has help ($locale)", async ({ locale, name }) => {
    setLocale(locale);
    const { root } = await mountTree();
    expect((await availabilityBadge(root)).checkVisibility()).toBe(false);
    setHelpMode(true);
    const badge = await availabilityBadge(root);
    expect(badge.checkVisibility()).toBe(true);
    await expect.element(badge.shadowRoot!.querySelector("button")!).toHaveAccessibleName(name);
    expect(badge.textContent!.trim()).toBe(t("help.products.availability"));
  });
});

it("uses the staff abbreviation for a stored unit with no customer text in product price labels", async () => {
  const { el } = await mountWidget<ProductList>("dashboard-product-list", {
    products: [
      product({
        id: "bun",
        unitId: "tray",
        unit: {
          id: "tray",
          staffName: "Staff tray",
          staffAbbreviation: "st",
          name: {},
          abbreviation: {},
          precision: 0,
        },
      }),
    ],
  });
  const root = await tableRoot(el);
  expect(
    cellUnder(root, "bun", t("product.price"))
      .querySelector('[data-test="price-unit"]')!
      .textContent!.trim(),
  ).toBe("/ st");
});

it("refreshes live price unit labels after a content default change with the same product rows", async () => {
  const before = currentLocale();
  setLocale("fr-FR");
  try {
    setContentLanguages({ defaultLanguage: "en", languages: ["en", "es"] });
    const { el } = await mountWidget<ProductList>("dashboard-product-list", {
      products: [
        product({
          id: "bun",
          unitId: "live",
          unit: {
            id: "live",
            staffName: "Staff crate",
            staffAbbreviation: "sc",
            name: { en: "English crate", es: "Spanish crate" },
            abbreviation: { en: "ec", es: "se" },
            precision: 0,
          },
        }),
      ],
    });
    const root = await tableRoot(el);
    const label = () =>
      cellUnder(root, "bun", t("product.price"))
        .querySelector('[data-test="price-unit"]')!
        .textContent!.trim();
    expect(label()).toBe("/ ec");
    setContentLanguages({ defaultLanguage: "es", languages: ["en", "es"] });
    await vi.waitFor(() => expect(label()).toBe("/ se"));
  } finally {
    setLocale(before);
  }
});

it.each(
  [390, 600, 700, 1280].flatMap((width) => ["en-GB", "es-ES"].map((locale) => ({ width, locale }))),
)(
  "keeps category rename counts and routing marks before Actions ($width px, $locale)",
  async ({ width, locale }) => {
    const before = currentLocale();
    onTestFinished(() => setLocale(before));
    setLocale(locale);
    await page.viewport(width, 844);
    const { el, table, root } = await mountTree({ unroutedFolderIds: ["d"] });
    table.setExpanded("folder:d", true);
    await table.updateComplete;
    el.nameDraft = { kind: "rename", categoryId: "d" };
    await el.updateComplete;
    await table.updateComplete;
    await vi.waitFor(() =>
      expect(root.querySelector('wt-input[name="category-name"]')).not.toBeNull(),
    );
    await vi.waitFor(() => expect(table.hasAttribute("narrow")).toBe(width === 390));
    await vi.waitFor(() => {
      const row = root.querySelector<HTMLElement>('tr[data-row-key="folder:d"]')!;
      if (width < 768)
        expect(row.querySelector(".tree-toggle")?.checkVisibility() ?? false).toBe(false);
      const pinned = row.querySelector('td[data-pinned="end"]')!.getBoundingClientRect().left;
      const markers = [...row.querySelectorAll<HTMLElement>('[part~="name-after"] > span')];
      expect(markers).toHaveLength(2);
      expect(markers[0]!.textContent).toContain(counted(1, 1));
      const name = row.querySelector('wt-input[name="category-name"]')!.getBoundingClientRect();
      for (const marker of markers) {
        const label = marker.getBoundingClientRect();
        if (width < 768) expect(label.bottom).toBeLessThanOrEqual(name.top);
        else
          expect(
            Math.abs((label.top + label.bottom - name.top - name.bottom) / 2),
          ).toBeLessThanOrEqual(2);
        const range = document.createRange();
        range.selectNodeContents(marker);
        for (const rect of range.getClientRects())
          expect(rect.right).toBeLessThanOrEqual(pinned + 1);
      }
    });
  },
);
