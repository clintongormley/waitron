import { registerIcons, setHelpMode, type WtCombobox } from "@waitron/ui";
import { DASHBOARD_ICONS } from "../icons.js";
import { page, userEvent } from "vitest/browser";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import "./product-list.js";
import type { ProductList } from "./product-list.js";
import type { Product } from "../api/client.js";

registerIcons(DASHBOARD_ICONS);

const products: Product[] = [
  {
    id: "p1",
    modifiers: [],
    categoryId: "cat-1",
    primaryCategoryId: "cat-1",
    name: "Ham croquettes",
    customerName: { es: "Croquetas caseras de jamón ibérico" },
    unitId: "u1",
    unit: {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: "u1",
      name: { es: "Unidad" },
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
    available: false,
    ordering: "public",
    allergens: null,
    diet: { vegan: "unknown", vegetarian: "unknown", contains: [] },
    dietOverride: null,
    image: "abc123.webp",
    color: null,
    variants: [],
    courseId: null,
  },
  {
    id: "p2",
    modifiers: [],
    categoryId: null,
    primaryCategoryId: null,
    name: "Bottled mineral water",
    customerName: { es: "Agua mineral con gas" },
    unitId: "u1",
    unit: {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: "u1",
      name: { es: "Unidad" },
      precision: 0,
      abbreviation: { es: "ud" },
    },
    description: null,
    kitchenName: null,
    dietaryDeclarations: [],
    pricingUnit: "each",
    unitPrice: "2.00",
    takeawayVatRate: "21.00",
    active: false,
    available: true,
    ordering: "public",
    allergens: {},
    diet: { vegan: "unknown", vegetarian: "unknown", contains: [] },
    dietOverride: null,
    image: null,
    color: null,
    variants: [],
    courseId: null,
  },
  {
    id: "p3",
    modifiers: [],
    categoryId: "cat-2",
    primaryCategoryId: "cat-2",
    name: "Traditional cheesecake",
    customerName: { es: "Tarta de queso de la abuela" },
    unitId: "u-kg",
    unit: {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: "u-kg",
      name: { es: "Kilogramo" },
      precision: 3,
      abbreviation: { es: "kg" },
    },
    description: null,
    kitchenName: null,
    dietaryDeclarations: [],
    pricingUnit: "weight",
    unitPrice: "15.00",
    takeawayVatRate: "4.00",
    active: true,
    available: true,
    ordering: "public",
    allergens: {
      gluten: { kinds: ["wheat" as const] },
      milk: {},
    },
    diet: { vegan: "unknown", vegetarian: "unknown", contains: [] },
    dietOverride: null,
    image: null,
    color: null,
    variants: [],
    courseId: null,
  },
  {
    id: "p4",
    modifiers: [],
    categoryId: "cat-1",
    primaryCategoryId: "cat-1",
    name: "Wine by the glass",
    customerName: { es: "Vino de la casa por copa" },
    unitId: "u1",
    unit: {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: "u1",
      name: { es: "Unidad" },
      precision: 0,
      abbreviation: { es: "ud" },
    },
    description: null,
    kitchenName: null,
    dietaryDeclarations: [],
    pricingUnit: "each",
    unitPrice: "3.00",
    takeawayVatRate: "10.00",
    active: true,
    available: true,
    ordering: "public",
    allergens: {},
    diet: { vegan: "unknown", vegetarian: "unknown", contains: [] },
    dietOverride: null,
    image: null,
    color: null,
    variants: [
      {
        id: "v1",
        name: "Wine 175",
        customerName: { es: "Copa grande" },
        kitchenName: "V175",
        image: "v1.webp",
        unitPrice: "4.50",
        available: false,
        active: true,
        allergensInherited: true,
        ownTakeawayVatRate: false,
        effective: {
          allergens: {},
          unitPrice: "4.50",
          takeawayVatRate: "21.00",
          primaryCategoryId: "cat-1",
          courseId: null,
        },
        courseId: null,
      },
      {
        id: "v2",
        name: "Wine 250",
        customerName: { es: "Copa doble" },
        kitchenName: "V250",
        image: null,
        unitPrice: null,
        available: true,
        active: false,
        allergensInherited: true,
        ownTakeawayVatRate: false,
        effective: {
          allergens: {},
          unitPrice: "3.00",
          takeawayVatRate: "10.00",
          primaryCategoryId: "cat-1",
          courseId: null,
        },
        courseId: null,
      },
    ],
    courseId: null,
  },
];

afterEach(cleanupWidgets);
// The table remembers its sort and filter choices in sessionStorage under waitron.products.table, so
// a choice one test makes would otherwise be restored into the next one.
beforeEach(async () => {
  if (innerWidth !== 1280 || innerHeight !== 844) await page.viewport(1280, 844);
  sessionStorage.clear();
  localStorage.clear();
});

function showColumns(...keys: string[]): void {
  localStorage.setItem(
    "waitron.products.table:columns",
    JSON.stringify(Object.fromEntries(keys.map((key) => [key, true]))),
  );
}

describe.each(["light", "dark"] as const)("product-list a11y (%s theme)", (theme) => {
  it("shows inherited and own allergen badges accessibly", async () => {
    showColumns("allergens");
    const parent = products[3]!;
    const { el, host } = await mountWidget<ProductList>(
      "dashboard-product-list",
      {
        products: [
          {
            ...parent,
            variants: parent.variants.map((variant, index) => ({
              ...variant,
              active: true,
              allergensInherited: index === 0,
              effective: {
                ...variant.effective,
                allergens: (index === 0 ? {} : { eggs: {} }) as Product["allergens"],
              },
            })),
          },
        ],
      },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    table.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="p4"] .tree-toggle')!.click();
    await table.updateComplete;
    expect(table.shadowRoot!.querySelectorAll('[data-test="allergen-state"]').length).toBe(3);
    expect(table.shadowRoot!.querySelectorAll('[part~="inherited-allergens"]').length).toBe(1);
    await expectNoA11yViolations(host);
  });

  it("keeps a visually hidden phone count in the row's accessible name", async () => {
    const before = {
      width: window.innerWidth,
      height: window.innerHeight,
      locale: currentLocale(),
    };
    try {
      setLocale("en-GB");
      await page.viewport(390, 844);
      const { el, host } = await mountWidget<ProductList>(
        "dashboard-product-list",
        {
          products: [products[0]!],
          categories: [{ id: "cat-1", name: "Food", parentId: null, color: null }],
          reordering: false,
        },
        theme,
      );
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      await table.updateComplete;
      await vi.waitFor(() => expect(table.hasAttribute("narrow")).toBe(true));
      const row = table.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="folder:cat-1"]')!;
      await expect.element(row, { timeout: 1000 }).toHaveAccessibleName(/Food.*1 product/);
      await expectNoA11yViolations(host);
    } finally {
      setLocale(before.locale);
      await page.viewport(before.width, before.height);
    }
  });

  it("A461 flat matching categories and opened contents render accessibly", async () => {
    const { el, host } = await mountWidget<ProductList>(
      "dashboard-product-list",
      {
        products: [{ ...products[0]!, name: "Iced coffee", primaryCategoryId: "coffee" }],
        categories: [
          { id: "drinks", name: "Drinks", parentId: null, color: null },
          { id: "coffee", name: "Coffee", parentId: "drinks", color: null },
        ],
        search: "coffee",
      },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const keys = () =>
      [...table.shadowRoot!.querySelectorAll("tr[data-row-key]")].map((row) =>
        row.getAttribute("data-row-key"),
      );
    expect(keys()).toEqual(["folder:coffee", "p1"]);
    await expectNoA11yViolations(host);
    table
      .shadowRoot!.querySelector<HTMLButtonElement>(
        'tr[data-row-key="folder:coffee"] .row-activate',
      )!
      .click();
    await table.updateComplete;
    expect(keys()).toEqual(["folder:coffee", "p1", "p1"]);
    expect(
      table.shadowRoot!.querySelector('tr[data-row-key="p1"]')!.getAttribute("aria-level"),
    ).toBe("2");
    await expectNoA11yViolations(host);
  });

  it("renders accessibly", async () => {
    const { host } = await mountWidget<ProductList>("dashboard-product-list", { products }, theme);
    await expectNoA11yViolations(host);
  });

  it("renders accessibly with help on", async () => {
    setHelpMode(true);
    try {
      const { el, host } = await mountWidget<ProductList>(
        "dashboard-product-list",
        { products },
        theme,
      );
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      await table.updateComplete;
      const badge = table.shadowRoot!.querySelector("thead wt-help-tooltip")!;
      await (badge as HTMLElementTagNameMap["wt-help-tooltip"]).updateComplete;
      expect(badge.checkVisibility()).toBe(true);
      await expectNoA11yViolations(host, { enable: ["target-size"] });
    } finally {
      setHelpMode(false);
    }
  });

  it("renders accessibly with available and sold-out products", async () => {
    const { el, host } = await mountWidget<ProductList>(
      "dashboard-product-list",
      { products, takeawayVat: true },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    table.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="p4"] .tree-toggle')!.click();
    await table.updateComplete;
    expect(
      [...table.shadowRoot!.querySelectorAll("[data-test=availability-badge]")]
        .map((badge) => badge.getAttribute("data-state"))
        .sort(),
    ).toEqual(["unavailable", "unavailable"]);
    expect(table.shadowRoot!.querySelector("[data-test=vat-note]")).toBeNull();
    expect(table.shadowRoot!.querySelector("[data-test=takeaway-vat-note]")).not.toBeNull();
    expect(
      table.shadowRoot!.querySelector('[data-test="color-p4"] [data-test="thumb-placeholder"]'),
    ).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("renders accessibly with the Course column filled and its filter open in the panel", async () => {
    localStorage.setItem("waitron.products.table:columns", JSON.stringify({ course: true }));
    onTestFinished(() => localStorage.removeItem("waitron.products.table:columns"));
    const { el, host } = await mountWidget<ProductList>(
      "dashboard-product-list",
      {
        products: [
          { ...products[0]!, courseId: "mains" },
          { ...products[2]!, courseId: "gone" },
          { ...products[3]!, courseId: null },
        ],
        courses: [
          {
            id: "mains",
            name: "Mains",
            displayOrder: 1,
            active: true,
            heldUntilFired: false,
            fireAnyTime: false,
            warnMinutes: 10,
            productCount: 0,
          },
        ],
      },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    table.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!.click();
    await table.updateComplete;
    const headings = [...table.shadowRoot!.querySelectorAll("thead th")].map((th) =>
      th.textContent!.trim(),
    );
    const column = headings.findIndex((text) => text.startsWith(t("product.course")));
    expect(column).toBeGreaterThan(0);
    expect(
      [...table.shadowRoot!.querySelectorAll("tbody tr[data-row-key]")].map(
        (row) => row.querySelectorAll("td")[column]?.textContent!.trim() ?? "",
      ),
    ).toEqual(expect.arrayContaining(["Mains", t("editor.missing_choice"), ""]));
    expect(table.shadowRoot!.querySelector('wt-combobox[data-filter="course"]')).not.toBeNull();
    const filter = table.shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[data-filter="course"]',
    )!;
    const trigger = filter.shadowRoot!.querySelector<HTMLElement>(".trigger")!;
    await userEvent.click(trigger);
    await filter.updateComplete;
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    await expectNoA11yViolations(host);
  });

  it("renders accessibly with the Filters panel open", async () => {
    const { el, host } = await mountWidget<ProductList>(
      "dashboard-product-list",
      { products },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    table.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!.click();
    await table.updateComplete;
    expect(table.shadowRoot!.querySelectorAll(".filter-section")).toHaveLength(6);
    await expectNoA11yViolations(host);
  });

  it("renders accessibly with a product's variants opened on their band", async () => {
    const { el, host } = await mountWidget<ProductList>(
      "dashboard-product-list",
      { products },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    table.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="p4"] .tree-toggle')!.click();
    await table.updateComplete;
    expect(table.shadowRoot!.querySelector('tr[data-row-key="p4:v1"].joined')).not.toBeNull();
    expect(table.shadowRoot!.querySelector('[data-test="variant-count"]')).not.toBeNull();
    expect(table.shadowRoot!.querySelector('[data-test="color-v1"] img')).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("renders accessibly with the row action menu open", async () => {
    const { el, host } = await mountWidget<ProductList>(
      "dashboard-product-list",
      { products },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    table
      .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
        '[data-test="actions-p1"]',
      )!
      .show();
    await expectNoA11yViolations(host);
  });

  it("A462 Products named root closure and reopening render accessibly", async () => {
    const { el, host } = await mountWidget<ProductList>(
      "dashboard-product-list",
      { products, selecting: true, reordering: true },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const toggle = () =>
      table.shadowRoot!.querySelector<HTMLButtonElement>('tr[data-row-key="root"] .tree-toggle')!;
    expect(toggle().getAttribute("aria-label")).toBe(
      t("folders.close_named").replace("{name}", t("folders.all_products")),
    );
    toggle().click();
    await table.updateComplete;
    expect(table.shadowRoot!.querySelectorAll("tbody tr[data-row-key]")).toHaveLength(1);
    expect(toggle().getAttribute("aria-label")).toBe(
      t("folders.open_named").replace("{name}", t("folders.all_products")),
    );
    await expectNoA11yViolations(host);
    toggle().click();
    await table.updateComplete;
    expect(table.shadowRoot!.querySelectorAll("tbody tr[data-row-key]").length).toBeGreaterThan(1);
    await expectNoA11yViolations(host);
  });

  it("renders accessibly with the All products menu open", async () => {
    const { el, host } = await mountWidget<ProductList>(
      "dashboard-product-list",
      { products, canAddProduct: true },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    table
      .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
        '[data-test="actions-root"]',
      )!
      .show();
    await expectNoA11yViolations(host);
  });

  it("renders accessibly with a category's menu open", async () => {
    const { el, host } = await mountWidget<ProductList>(
      "dashboard-product-list",
      {
        products,
        categories: [{ id: "cat-1", name: "Food", parentId: null, color: null }],
        canAddProduct: true,
      },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    table
      .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
        '[data-test="actions-folder-cat-1"]',
      )!
      .show();
    await expectNoA11yViolations(host);
  });

  it("renders accessibly with a coloured and an uncoloured category's swatch", async () => {
    const { el, host } = await mountWidget<ProductList>(
      "dashboard-product-list",
      {
        products,
        categories: [
          { id: "cat-1", name: "Food", parentId: null, color: "red" },
          { id: "cat-2", name: "Sweet dishes", parentId: null, color: null },
        ],
      },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    expect(table.shadowRoot!.querySelectorAll('[part~="swatch-button"]')).toHaveLength(3);
    await expectNoA11yViolations(host);
  });

  it("renders accessibly with a category and products showing a colour they inherit", async () => {
    const { el, host } = await mountWidget<ProductList>(
      "dashboard-product-list",
      {
        products: products.map((product) =>
          product.id === "p3" ? { ...product, primaryCategoryId: "cat-2" } : product,
        ),
        categories: [
          { id: "cat-1", name: "Food", parentId: null, color: "red" },
          { id: "cat-2", name: "Sweet dishes", parentId: "cat-1", color: null },
        ],
        defaultColor: "blue",
      },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    table
      .shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="folder:cat-1"] .row-activate')!
      .click();
    await table.updateComplete;
    table
      .shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="folder:cat-2"] .row-activate')!
      .click();
    await table.updateComplete;
    const inherited = (id: string) =>
      table.shadowRoot!.querySelector(`[data-test="color-${id}"] [part~="inherited"]`);
    for (const id of ["cat-2", "p1", "p3"]) expect(inherited(id), id).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it.each([null, "red"] as const)(
    "renders accessibly with All products' swatch for a venue default of %s",
    async (defaultColor) => {
      const { el, host } = await mountWidget<ProductList>(
        "dashboard-product-list",
        { products, categories: [], defaultColor },
        theme,
      );
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      await table.updateComplete;
      const chip = table.shadowRoot!.querySelector(
        '[data-test="color-root"] [part~="color-swatch"]',
      )!;
      expect(chip.getAttribute("part")).toBe(
        defaultColor === null ? "color-swatch empty" : "color-swatch",
      );
      await expectNoA11yViolations(host);
    },
  );

  it("renders accessibly mid-drag", async () => {
    const { el, host } = await mountWidget<ProductList>(
      "dashboard-product-list",
      { products, categories: [{ id: "drinks", name: "Drinks", parentId: null, color: null }] },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const at = (element: Element, type: string) => {
      const box = element.getBoundingClientRect();
      element.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          composed: true,
          pointerId: 1,
          clientX: box.x + 8,
          clientY: box.y + 8,
        }),
      );
    };
    const over = table.shadowRoot!.querySelector(
      'tr[data-row-key="folder:drinks"] [part~="folder-cell"]',
    )!;
    at(table.shadowRoot!.querySelector('[part~="product-cell"]')!, "pointerdown");
    at(over, "pointermove");
    await el.updateComplete;
    const cells = [...table.shadowRoot!.querySelectorAll('tr[data-row-key="folder:drinks"] > td')];
    expect(cells.every((cell) => cell.part.contains("drop-into"))).toBe(true);
    await expectNoA11yViolations(host);
    at(over, "pointercancel");
  });
});

describe.each(["light", "dark"] as const)("product media link a11y (%s)", (theme) => {
  it.each([null, "soup.webp"])(
    "names the swatch link to the product's Edit, at rest and focused, with image %s",
    async (image) => {
      const before = { width: window.innerWidth, height: window.innerHeight };
      try {
        await page.viewport(1280, 844);
        const { el, host } = await mountWidget<ProductList>(
          "dashboard-product-list",
          {
            products: [
              { ...products[0]!, primaryCategoryId: null, image, color: "red", variants: [] },
            ],
          },
          theme,
        );
        const table = el.shadowRoot!.querySelector("wt-data-table")!;
        await table.updateComplete;
        const media = table.shadowRoot!.querySelector<HTMLAnchorElement>('[data-test="color-p1"]')!;
        expect(media.tagName).toBe("A");
        expect(media.getAttribute("aria-label")).toBe(
          t("product.edit_named").replace("{name}", products[0]!.name),
        );
        await expectNoA11yViolations(host);
        media.focus();
        await userEvent.tab({ shift: true });
        await userEvent.tab();
        expect(table.shadowRoot!.activeElement).toBe(media);
        expect(getComputedStyle(media).outlineStyle).not.toBe("none");
        await expectNoA11yViolations(host);
      } finally {
        await page.viewport(before.width, before.height);
      }
    },
  );
});

describe.each(["light", "dark"] as const)("delete row actions a11y (%s)", (theme) => {
  it.each(["en", "es"])(
    "renders the Delete popover in %s at desktop and phone width",
    async (locale) => {
      const before = { locale: currentLocale(), width: innerWidth, height: innerHeight };
      setLocale(locale);
      try {
        for (const width of [1280, 390]) {
          await page.viewport(width, 844);
          expect(innerWidth).toBe(width);
          const { el, host } = await mountWidget<ProductList>(
            "dashboard-product-list",
            {
              products: [
                products[0]!,
                { ...products[0]!, id: "archived", name: "Archived dish", active: false },
              ],
            },
            theme,
          );
          const table = el.shadowRoot!.querySelector("wt-data-table")!;
          await table.updateComplete;
          for (const id of ["p1"]) {
            const menu = table.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
              `[data-test="actions-${id}"]`,
            )!;
            expect(
              [...menu.querySelectorAll("a[href], wt-button")].map((button) =>
                button.textContent!.trim(),
              ),
            ).toEqual(
              width === 390
                ? [t("action.edit_dialog"), t("product.mark_available"), t("action.delete_dialog")]
                : [t("action.edit_dialog"), t("action.delete_dialog")],
            );
            const icon = menu.shadowRoot!.querySelector("wt-icon")!;
            await icon.updateComplete;
            expect(icon.shadowRoot!.querySelector("svg")).not.toBeNull();
            menu.show();
            await menu.updateComplete;
            const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
            expect(popup.matches(":popover-open")).toBe(true);
            const bounds = popup.getBoundingClientRect();
            expect(bounds.height).toBeGreaterThan(0);
            expect(bounds.left).toBeGreaterThanOrEqual(0);
            expect(bounds.right).toBeLessThanOrEqual(innerWidth);
            expect(bounds.top).toBeGreaterThanOrEqual(0);
            expect(bounds.bottom).toBeLessThanOrEqual(innerHeight);
            for (const button of menu.querySelectorAll("a[href], wt-button")) {
              const actionBounds = button.getBoundingClientRect();
              expect(actionBounds.top).toBeGreaterThanOrEqual(bounds.top);
              expect(actionBounds.bottom).toBeLessThanOrEqual(bounds.bottom);
            }
            await expectNoA11yViolations(host);
            if (import.meta.env.VITE_A435_TASK7_CAPTURE === "1") {
              await page.screenshot({
                element: host,
                path: `__screenshots__/a435-task7/list-${locale}-${theme}-${width}-${id}.png`,
              });
              if (id === "p1") {
                popup.setAttribute("data-testid", "a435-archive-popup");
                await page.screenshot({
                  element: page.getByTestId("a435-archive-popup"),
                  path: `__screenshots__/a435-task7/menu-${locale}-${theme}-${width}.png`,
                });
              }
            }
            menu.hide();
          }
          cleanupWidgets();
        }
      } finally {
        setLocale(before.locale);
        await page.viewport(before.width, before.height);
      }
    },
  );
});
