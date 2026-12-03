import { registerIcons } from "@waitron/ui";
import { DASHBOARD_ICONS } from "../icons.js";
import { page } from "vitest/browser";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import "./products-screen.js";
import type { ProductsScreen } from "./products-screen.js";
import type { DashboardApi, SectionDetails, Product, ProductEditorInput } from "../api/client.js";
import type { CategorySummary } from "../api/catalog-api.js";
import type { MenuSummary, MenuStructure } from "../api/menu-api.js";

registerIcons(DASHBOARD_ICONS);

const menus: MenuSummary[] = [
  { id: "cat-a", name: "Food", active: true, kind: "menu", setPrice: null },
  { id: "cat-b", name: "Drinks", active: true, kind: "menu", setPrice: null },
];

const categories: CategorySummary[] = [{ id: "c1", name: "Starters", parentId: null, color: null }];

const products: Product[] = [
  {
    id: "p1",
    modifiers: [],
    categoryId: "c1",
    primaryCategoryId: "c1",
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
    available: true,
    ordering: "public",
    allergens: null,
    diet: { vegan: "unknown", vegetarian: "unknown", contains: [] },
    dietOverride: null,
    image: null,
    color: null,
    variants: [],
    courseId: null,
  },
];

const stations = [{ id: "s1", name: "Kitchen", displayOrder: 0, isDefault: true, active: true }];

const courses = [{ id: "k1", name: "Starters", displayOrder: 0, active: true, inUse: false }];

const drinks = {
  memberId: "m-drinks",
  ref: { kind: "section" as const, sectionId: "s-drinks" },
  internalName: "Drinks",
  names: {},
  image: null,
  color: null,
  ownerMenuId: "menu-lunch",
  children: [],
};
const structures: Record<string, MenuStructure> = {
  "cat-a": {
    rootSectionId: "root-a",
    root: {
      id: "root-a",
      internalName: "Lunch Menu",
      names: {},
      image: null,
      color: null,
      members: [],
    },
    placeableSetMenus: [],
    includable: [],
    includedBy: [],
    nodes: [drinks],
  },
  "cat-b": {
    rootSectionId: "root-b",
    root: {
      id: "root-b",
      internalName: "Lunch Menu",
      names: {},
      image: null,
      color: null,
      members: [],
    },
    placeableSetMenus: [],
    includable: [],
    includedBy: [],
    nodes: [drinks],
  },
};
const sections: SectionDetails[] = [
  {
    id: "s-drinks",
    internalName: "Drinks list",
    names: { es: "Bebidas frías" },
    image: null,
    color: null,
    members: [],
  },
];

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  const api = {
    listMenus: vi.fn().mockResolvedValue(menus),
    getMenuSettings: async () => ({
      defaultColor: null,
      dineInVatRate: "10.00",
    }),
    getContentLanguages: vi.fn().mockResolvedValue({ defaultLanguage: "es", languages: ["es"] }),
    listCategories: vi.fn().mockResolvedValue(categories),
    listProducts: vi.fn().mockResolvedValue(products),
    getFolderRouting: vi.fn().mockResolvedValue({
      stationTimes: [],
      todayEnds: null,
      clockReadable: true,
      zones: [],
      categories: [],
      products: [],
      cells: [],
      periods: [],
      defaultStationId: null,
      stations: [],
      canMakeDefault: false,
    }),
    listStations: vi.fn().mockResolvedValue(stations),
    listCourses: vi.fn().mockResolvedValue(courses),
    listUnits: vi.fn().mockResolvedValue([
      {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "u1",
        name: { es: "unidad" },
        abbreviation: { es: "u" },
        precision: 0,
      },
    ]),
    listExtraLists: vi.fn().mockResolvedValue([]),
    listOptionLists: vi.fn().mockResolvedValue([]),
    createProductEditor: vi.fn().mockResolvedValue({ id: "new", name: "Ham croquettes" }),
    getMenuStructures: vi
      .fn()
      .mockResolvedValue(menus.map((menu) => ({ menu, structure: structures[menu.id] }))),
    listSections: vi.fn().mockResolvedValue(sections),
    ...overrides,
  } as unknown as DashboardApi;
  Object.defineProperty(api, "background", { get: () => api });
  return api;
}

async function flush(el: ProductsScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

afterEach(cleanupWidgets);
afterEach(() => localStorage.clear());

describe.each(["light", "dark"] as const)("menu-screen a11y (%s theme)", (theme) => {
  it("renders accessibly with menus loaded", async () => {
    const { el, host } = await mountWidget<ProductsScreen>(
      "dashboard-products-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("renders accessibly when no menu exists yet", async () => {
    const api = stubApi({
      listMenus: vi.fn().mockResolvedValue([]),
      getMenuStructures: vi.fn().mockResolvedValue([]),
    });
    const { el, host } = await mountWidget<ProductsScreen>(
      "dashboard-products-screen",
      { api },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("renders the product delete confirmation accessibly", async () => {
    const { el, host } = await mountWidget<ProductsScreen>(
      "dashboard-products-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    el.shadowRoot!.querySelector("dashboard-product-browser")!.dispatchEvent(
      new CustomEvent("delete-product", {
        detail: { productId: "p1" },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  it("renders the courses window over the product editor accessibly at phone width", async () => {
    await page.viewport(390, 900);
    const { el, host } = await mountWidget<ProductsScreen>(
      "dashboard-products-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    el.shadowRoot!.querySelector("dashboard-product-browser")!.dispatchEvent(
      new CustomEvent("add-product", {
        detail: { categoryId: null },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    el.shadowRoot!.querySelector("dashboard-product-editor")!.dispatchEvent(
      new CustomEvent("wt-create-related", {
        detail: { kind: "courses" },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    await vi.waitFor(() => {
      const list = el.shadowRoot!.querySelector("[data-test=courses-dialog] dashboard-course-list");
      if (!list?.shadowRoot!.querySelector('[data-course="k1"]'))
        throw new Error("the window is not open");
    });
    await expectNoA11yViolations(host);
  });

  it("renders the Add to menus step that follows a create accessibly", async () => {
    const { el, host } = await mountWidget<ProductsScreen>(
      "dashboard-products-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    el.shadowRoot!.querySelector("dashboard-product-browser")!.dispatchEvent(
      new CustomEvent("add-product", {
        detail: { categoryId: null },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    el.shadowRoot!.querySelector("dashboard-product-editor")!.dispatchEvent(
      new CustomEvent("wt-submit", {
        detail: {
          value: { name: "Ham croquettes" } as ProductEditorInput,
          body: { name: "Ham croquettes" },
        },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    await flush(el);
    const stepRoot = el.shadowRoot!.querySelector("dashboard-add-to-menus")!.shadowRoot!;
    if (!stepRoot.querySelector('input[value="s-drinks"]')) throw new Error("the step is not open");
    await expectNoA11yViolations(host);
  });
});

describe.each(["light", "dark"] as const)("archive confirmation a11y (%s)", (theme) => {
  it.each(["en", "es"])(
    "renders the confirmation and named refusal in %s at desktop and phone width",
    async (locale) => {
      const before = { locale: currentLocale(), width: innerWidth, height: innerHeight };
      setLocale(locale);
      try {
        for (const width of [1280, 390]) {
          await page.viewport(width, 844);
          expect(innerWidth).toBe(width);
          const api = stubApi({
            getProductEditor: vi.fn().mockResolvedValue(products[0]),
            countProductMenus: vi.fn().mockResolvedValue(0),
            updateProductEditor: vi.fn().mockRejectedValue({
              code: "product.on_live_menu",
              params: {
                products: [{ id: "p1", name: "Ham croquettes" }],
                menus: [
                  { id: "d", name: "Dinner" },
                  { id: "l", name: "Lunch Menu" },
                ],
              },
            }),
          });
          const { el, host } = await mountWidget<ProductsScreen>(
            "dashboard-products-screen",
            { api },
            theme,
          );
          await flush(el);
          await vi.waitFor(() =>
            expect(
              (
                el.shadowRoot!.querySelector("dashboard-product-browser") as unknown as {
                  products: Product[];
                }
              ).products.map(({ id }) => id),
            ).toContain("p1"),
          );
          el.shadowRoot!.querySelector("dashboard-product-browser")!.dispatchEvent(
            new CustomEvent("delete-product", {
              detail: { productId: "p1" },
              bubbles: true,
              composed: true,
            }),
          );
          await flush(el);
          const deleteDialog = el.shadowRoot!.querySelector("wt-delete-dialog")!;
          await deleteDialog.updateComplete;
          const modal = deleteDialog.shadowRoot!.querySelector("wt-modal")!;
          await modal.updateComplete;
          const native = modal.shadowRoot!.querySelector("dialog")!;
          expect(native.open).toBe(true);
          expect(modal.heading).toBe(t("product.delete_named").replace("{name}", "Ham croquettes"));
          const confirm = modal.querySelector<HTMLElement>("[data-test=delete-confirm]")!;
          expect(confirm.textContent!.trim()).toBe(t("action.delete"));
          for (const state of ["confirm", "refusal"]) {
            if (state === "refusal") {
              confirm.click();
              await flush(el);
              const message = await formMessageOf(modal.querySelector("wt-form-actions")!);
              expect(message?.textContent).toContain(
                locale === "en" ? "Menus: Dinner, Lunch Menu." : "Cartas: Dinner, Lunch Menu.",
              );
            }
            expect(native.getBoundingClientRect().right).toBeLessThanOrEqual(width);
            const body = modal.shadowRoot!.querySelector<HTMLElement>(".body")!;
            expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth + 1);
            await expectNoA11yViolations(host);
            if (import.meta.env.VITE_A435_TASK7_CAPTURE === "1")
              await page.screenshot({
                element: page.getByRole("dialog", { name: modal.heading, exact: true }),
                path: `__screenshots__/a435-task7/dialog-${locale}-${theme}-${width}-${state}.png`,
              });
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

describe.each(["light", "dark"] as const)("named extras archive warnings (%s)", (theme) => {
  it.each(["product", "variant", "bulk", "folder"] as const)(
    "renders %s warning names in both languages and widths",
    async (entry) => {
      const before = { locale: currentLocale(), width: innerWidth, height: innerHeight };
      try {
        for (const locale of ["en", "es"]) {
          setLocale(locale);
          for (const width of [390, 1280]) {
            await page.viewport(width, 844);
            expect(innerWidth).toBe(width);
            const variant = {
              id: "v1",
              name: "Half portion",
              customerName: null,
              kitchenName: null,
              unitPrice: null,
              image: null,
              active: true,
              available: true,
              allergensInherited: true,
              effective: {
                allergens: null,
                unitPrice: "8.50",
                takeawayVatRate: "10.00",
                primaryCategoryId: "c1",
              },
            };
            const product = {
              ...products[0]!,
              categoryId: entry === "folder" ? "c1" : null,
              primaryCategoryId: entry === "folder" ? "c1" : null,
              variants: [variant],
            };
            const names = [
              "Housemade sauces and seasonal side dishes",
              "ExtraordinarilyLongUnbrokenSauceListNameThatMustWrapAtPhoneWidth",
            ];
            const api = stubApi({
              listProducts: vi.fn().mockResolvedValue([product]),
              countProductMenus: vi.fn().mockResolvedValue(0),
              summariseFolders: vi
                .fn()
                .mockResolvedValue([
                  { id: "c1", folders: 0, products: 1, activeProducts: 1, routes: 0, ownRoutes: 0 },
                ]),
              listExtraLists: vi.fn().mockResolvedValue(
                names.map((name, index) => ({
                  id: `list-${index}`,
                  name,
                  customerName: null,
                  kitchenName: null,
                  minPicks: 0,
                  maxPicks: null,
                  active: true,
                  usage: { products: 1 },
                  items: [
                    {
                      id: `item-${index}`,
                      productId: entry === "variant" ? "v1" : "p1",
                      maxQuantity: null,
                      preselected: false,
                      price: null,
                    },
                  ],
                })),
              ),
            });
            localStorage.setItem("waitron.products.view", entry === "folder" ? "tree" : "list");
            const { el, host } = await mountWidget<ProductsScreen>(
              "dashboard-products-screen",
              { api },
              theme,
            );
            await flush(el);
            const browser = el.shadowRoot!.querySelector("dashboard-product-browser")!;
            await vi.waitFor(() => expect(browser.products).toHaveLength(1));
            if (entry === "product" || entry === "variant") {
              browser.dispatchEvent(
                new CustomEvent("delete-product", {
                  detail: { productId: entry === "variant" ? "v1" : "p1" },
                  bubbles: true,
                  composed: true,
                }),
              );
            } else {
              browser
                .shadowRoot!.querySelector('wt-icon-button[data-test="select"]')!
                .shadowRoot!.querySelector("button")!
                .click();
              await browser.updateComplete;
              const list = browser.shadowRoot!.querySelector("dashboard-product-list")!;
              await list.updateComplete;
              const table = list.shadowRoot!.querySelector("wt-data-table")!;
              await table.updateComplete;
              table
                .shadowRoot!.querySelector<HTMLInputElement>(
                  `tr[data-row-key="${entry === "folder" ? "folder:c1" : "p1"}"] input[type=checkbox]`,
                )!
                .click();
              await browser.updateComplete;
              browser
                .shadowRoot!.querySelector("wt-selecting-header")!
                .shadowRoot!.querySelector<HTMLElement>('[data-test="delete"]')!
                .click();
              await browser.updateComplete;
              if (entry === "folder") {
                await vi.waitFor(() =>
                  expect(browser.shadowRoot!.querySelector("input[value=delete]")).not.toBeNull(),
                );
                browser.shadowRoot!.querySelector<HTMLInputElement>("input[value=delete]")!.click();
                await browser.updateComplete;
              }
            }
            await flush(el);
            const deleteDialog = (
              entry === "product" || entry === "variant" ? el : browser
            ).shadowRoot!.querySelector("wt-delete-dialog")!;
            await deleteDialog.updateComplete;
            const modal = deleteDialog.shadowRoot!.querySelector("wt-modal")!;
            await modal.updateComplete;
            const native = modal.shadowRoot!.querySelector("dialog")!;
            expect(native.open).toBe(true);
            expect(
              deleteDialog.querySelector("[data-test=delete-extra-lists]")!.textContent,
            ).toContain(names[0]);
            expect(
              deleteDialog.querySelector("[data-test=delete-extra-lists]")!.textContent,
            ).toContain(
              locale === "en"
                ? "Removed from these extras lists:"
                : "Sale de estas listas de extras:",
            );
            if (entry === "product") {
              const whatChanges = deleteDialog.shadowRoot!.querySelector("[data-group=ends] li")!;
              const extras = deleteDialog.querySelector("[data-test=delete-extra-lists] li")!;
              expect(extras.getBoundingClientRect().left).toBeCloseTo(
                whatChanges.getBoundingClientRect().left,
              );
            }
            const body = modal.shadowRoot!.querySelector<HTMLElement>(".body")!;
            expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth + 1);
            expect(native.getBoundingClientRect().right).toBeLessThanOrEqual(width);
            await expectNoA11yViolations(host);
            if (import.meta.env.VITE_A435_FINAL_CAPTURE === "1")
              await page.screenshot({
                element: page.getByRole("dialog", { name: modal.heading, exact: true }),
                path: `__screenshots__/a435-final-fixes/${entry}-${locale}-${theme}-${width}.png`,
              });
            cleanupWidgets();
          }
        }
      } finally {
        setLocale(before.locale);
        await page.viewport(before.width, before.height);
      }
    },
  );
});
