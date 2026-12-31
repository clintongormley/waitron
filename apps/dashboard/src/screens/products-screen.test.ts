// Folder Rename checks navigation, selection and failed reads.
// itemEditLink tests cover Ctrl-, Cmd- and middle-click.
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { LeaveController, NavigationGuard } from "@waitron/ui";
import { LiveData } from "@waitron/dashboard-kit";
import { dashboardQuery } from "../api/live-queries.js";
import { LitElement, html } from "lit";
import { page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type {
  DashboardApi,
  ExtraList,
  ExtraListInput,
  SectionDetails,
  OptionList,
  OptionListInput,
  Product,
  ProductEditorInput,
  ProductEditorValue,
} from "../api/client.js";
import type { Course } from "../api/kitchen-api.js";
import type { ProductSaveBody, CategorySummary, Unit } from "../api/catalog-api.js";
import type { MenuSettingsAnswer, MenuSummary, MenuStructure } from "../api/menu-api.js";
import type { ProductChildKind } from "../state/product-child-create.js";
import type { AddToMenus } from "../widgets/add-to-menus.js";
import type { CourseList } from "../widgets/course-list.js";
import type { ProductEditor } from "../widgets/product-editor.js";
import type { ProductBrowser } from "../widgets/product-browser.js";
import {
  cleanupWidgets,
  paletteFill,
  closeReportsDelivered,
  dialogClosed,
  mountWidget,
  quietRejection,
} from "../widgets/test-helpers.js";
import { chooseOption, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { ProductsScreen } from "./products-screen.js";
import { ROOT_KEY } from "../widgets/product-list.js";

class PlacementLeaveHost extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("placement-leave-test-host", PlacementLeaveHost);

const menus: MenuSummary[] = [
  { id: "cat-a", name: "Dishes", active: true, kind: "menu", setPrice: null },
  { id: "cat-b", name: "ES drinks", active: true, kind: "menu", setPrice: null },
];
const categories: CategorySummary[] = [
  { id: "c1", name: "Appetizers", parentId: null, color: null },
];
const units: Unit[] = [
  {
    staffName: "Staff unit",
    staffAbbreviation: "su",
    id: "u1",
    name: { es: "unidad" },
    abbreviation: { es: "u" },
    precision: 0,
  },
];
// The two kinds of modifier list the product editor attaches. Staff, customer-facing and kitchen
// names differ in each, so an assertion on the editor's rows can tell which one a surface read.
const extraLists: ExtraList[] = [
  {
    id: "ex-1",
    name: "Sauces",
    customerName: { es: "Elige una salsa" },
    kitchenName: "SAUCE",
    minPicks: 0,
    maxPicks: null,
    active: true,
    items: [],
  },
];
const optionLists: OptionList[] = [
  {
    id: "opt-list-1",
    name: "Cooking",
    customerName: { es: "Cooking de la carne" },
    kitchenName: "DONENESS",
    defaultLabelId: null,
    active: true,
    labels: [],
  },
];
const extraInput: ExtraListInput = {
  name: "Breades",
  customerName: null,
  kitchenName: null,
  minPicks: 0,
  maxPicks: null,
  active: true,
  items: [],
};
const optionInput: OptionListInput = {
  name: "Cut",
  customerName: null,
  kitchenName: null,
  defaultLabelId: null,
  active: true,
  labels: [],
};
const products: Product[] = [
  {
    id: "p1",
    modifiers: [],
    categoryId: "c1",
    name: "Croquettes",
    customerName: { es: "Homemade ham croquettes" },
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
const value: ProductEditorValue = {
  id: "p1",
  parentId: null,
  inherited: null,
  name: "Croquettes",
  customerName: { es: "Homemade ham croquettes" },
  description: { es: "Cremosas" },
  kitchenName: "CROQUETTES",
  image: null,
  unitId: "u1",
  unitPrice: "8.50",
  active: true,
  available: true,
  ordering: "public",
  takeawayVatRate: "10.00",
  takeawayVatRateWas: "10.00",
  takeawayVatChanges: [],
  variants: [],
  categoryId: "c1",
  color: null,
  // One attachment the editor's Modifiers section shows, so the tests below can tell an unrelated
  // save carrying it back untouched from one that wipes it.
  modifiers: [{ kind: "options", id: "opt-list-1" }],
  allergens: {},
  dietaryDeclarations: ["vegetarian"],
  courseId: null,
};
// Drinks is on both menus. A section's customer-facing name differs from its internal one, so the
// Add to menus step reading the wrong one shows text the assertions refuse.
const drinksNode = {
  memberId: "m-drinks",
  ref: { kind: "section" as const, sectionId: "s-drinks" },
  internalName: "Drinks list",
  names: {},
  image: null,
  color: null,
  ownerMenuId: "menu-lunch",
  children: [
    {
      memberId: "m-beer",
      ref: { kind: "section" as const, sectionId: "s-beer" },
      internalName: "Beer list",
      names: {},
      image: null,
      color: null,
      ownerMenuId: "menu-lunch",
      children: [],
    },
  ],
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
    nodes: [drinksNode],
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
    nodes: [drinksNode],
  },
};
const sections: SectionDetails[] = [
  {
    id: "s-drinks",
    internalName: "Drinks list",
    names: { es: "Cold ES drinks" },
    image: null,
    color: null,
    members: [],
  },
  {
    id: "s-beer",
    internalName: "Beer list",
    names: { es: "Cervezas de barril" },
    image: null,
    color: null,
    members: [],
  },
];

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  const api = {
    getMenuSettings: vi.fn().mockResolvedValue({
      defaultColor: null,
      dineInVatRate: "10.00",
    }),
    getContentLanguages: vi.fn().mockResolvedValue({ defaultLanguage: "es", languages: ["es"] }),
    listMenus: vi.fn().mockResolvedValue(menus),
    getMenuStatuses: vi.fn().mockResolvedValue({}),
    listCategories: vi.fn().mockResolvedValue(categories),
    listUnits: vi.fn().mockResolvedValue(units),
    listExtraLists: vi.fn().mockResolvedValue(extraLists),
    listOptionLists: vi.fn().mockResolvedValue(optionLists),
    createExtraList: vi.fn().mockResolvedValue({ ...extraLists[0], id: "ex-new", name: "Breades" }),
    createOptionList: vi.fn().mockResolvedValue({ ...optionLists[0], id: "opt-new", name: "Cut" }),
    updateExtraList: vi.fn().mockResolvedValue(extraLists[0]),
    updateOptionList: vi.fn().mockResolvedValue(optionLists[0]),
    listStations: vi.fn().mockResolvedValue([]),
    listCourses: vi.fn().mockResolvedValue([]),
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
    getProductEditor: vi.fn().mockResolvedValue(value),
    countProductMenus: vi.fn().mockResolvedValue(0),
    createProductEditor: vi.fn().mockResolvedValue({ ...value, id: "new" }),
    updateProductEditor: vi.fn().mockResolvedValue({ ...value, declarationMenus: [] }),
    getMenuStructure: vi.fn().mockImplementation((id: string) => Promise.resolve(structures[id])),
    getMenuStructures: vi
      .fn()
      .mockResolvedValue(menus.map((menu) => ({ menu, structure: structures[menu.id] }))),
    listSections: vi.fn().mockResolvedValue(sections),
    addSectionProducts: vi.fn().mockResolvedValue({ added: 1 }),
    createUnit: vi.fn().mockResolvedValue({
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: "u2",
      name: { es: "portion" },
      abbreviation: { es: "ra" },
      precision: 2,
    }),
    createCategory: vi.fn().mockResolvedValue({
      id: "c2",
      name: { es: "Postres" },
      image: null,
      parentId: null,
    }),
    ...overrides,
  } as unknown as DashboardApi;
  Object.defineProperty(api, "background", { get: () => api });
  return api;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function flush(el: ProductsScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}
const editor = (el: ProductsScreen): ProductEditor =>
  el.shadowRoot!.querySelector("dashboard-product-editor")!;
const step = (el: ProductsScreen): AddToMenus =>
  el.shadowRoot!.querySelector("dashboard-add-to-menus")!;
const list = (el: ProductsScreen): ProductBrowser =>
  el.shadowRoot!.querySelector("dashboard-product-browser")!;
async function productTable(el: ProductsScreen) {
  await list(el).updateComplete;
  const products = list(el).shadowRoot!.querySelector("dashboard-product-list")!;
  await products.updateComplete;
  const table = products.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  return table;
}
function emit(source: Element, type: string, detail: unknown): void {
  if (source.localName === "dashboard-product-editor" && type === "wt-submit") {
    const submitted = detail as { value: unknown; body?: unknown };
    detail = { body: submitted.value, ...submitted };
  }
  source.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}
/** One change in the open editor, so its Save has something to send. */
async function editKitchenName(el: ProductsScreen): Promise<void> {
  emit(editor(el).shadowRoot!.querySelector('[name="kitchen-name"]')!, "wt-change", {
    value: "FRIED CROQUETTES",
  });
  await editor(el).updateComplete;
}

beforeEach(async () => {
  if (innerWidth !== 1280 || innerHeight !== 844) await page.viewport(1280, 844);
  localStorage.setItem("waitron.products.view", "tree");
});
afterEach(cleanupWidgets);
afterEach(() => localStorage.clear());

it.each([
  ["ca-ES", "Productes", "Afegeix un producte"],
  ["ca-ES-valencia", "Productes", "Afig un producte"],
  ["gl-ES", "Produtos", "Engade un produto"],
  ["eu-ES", "Produktuak", "Gehitu produktua"],
])("shows the staged Products action in %s", async (locale, title, addProduct) => {
  const previous = currentLocale();
  onTestFinished(() => setLocale(previous));
  setLocale(locale);
  const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api: stubApi() });
  await flush(el);
  expect(el.shadowRoot!.querySelector("h1")?.textContent).toBe(title);
  expect(el.shadowRoot!.querySelector('[data-test="add-product"]')?.textContent?.trim()).toBe(
    addProduct,
  );
});

describe("unpublished menu changes", () => {
  const changed = { state: "changed" };
  const carta = { ...menus[0]!, id: "carta", name: "Carta" };

  it.each(["list", "tree"])(
    "links to Preview after a product change until publication in %s",
    async (view) => {
      localStorage.setItem("waitron.products.view", view);
      const getMenuStatuses = vi.fn().mockResolvedValue({
        carta: { state: "current" },
        draft: { state: "unpublished" },
        old: changed,
        set: changed,
      });
      const api = Object.assign(
        stubApi({
          listMenus: vi
            .fn()
            .mockResolvedValue([
              carta,
              { ...carta, id: "draft" },
              { ...carta, id: "old", active: false },
              { ...carta, id: "set", kind: "set_menu" },
            ]),
          getMenuStatuses,
        }),
        { liveData: new LiveData() },
      );
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      const strip = () => el.shadowRoot!.querySelector("wt-banner");
      expect(strip()).toBeNull();
      getMenuStatuses.mockResolvedValueOnce({ carta: changed });
      api.liveData.invalidate([{ type: "products" }]);
      await vi.waitFor(() =>
        expect(strip()?.textContent?.trim()).toBe(
          "Carta has changes that have not yet been published.",
        ),
      );
      expect(el.shadowRoot!.querySelectorAll("wt-banner")).toHaveLength(1);
      expect(strip()).toMatchObject({
        tone: "warning",
        actionVariant: "secondary",
        actionLabel: "Review and publish",
        actionHref: "/menus/menu/carta/view/preview",
      });
      api.liveData.invalidate([{ type: "menu_releases" }]);
      await vi.waitFor(() => expect(strip()).toBeNull());
    },
  );

  it.each([
    [2, "Carta and Dishes have changes that have not yet been published."],
    [3, "3 menus have changes that have not yet been published."],
  ] as const)("links to Menus for %i changed menus", async (count, message) => {
    const background = stubApi({
      listMenus: vi.fn().mockResolvedValue([carta, ...menus].slice(0, count)),
      getMenuStatuses: vi
        .fn()
        .mockResolvedValue({ carta: changed, "cat-a": changed, "cat-b": changed }),
    });
    const api = { ...stubApi(), background } as DashboardApi;
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    const strip = el.shadowRoot!.querySelector("wt-banner");
    expect(strip?.textContent?.trim()).toBe(message);
    expect(strip).toMatchObject({ actionLabel: "Go to Menus", actionHref: "/menus" });
    const link = strip!.shadowRoot!.querySelector("wt-button")!.shadowRoot!.querySelector("a")!;
    const follow = vi.fn((event: Event) => event.preventDefault());
    link.addEventListener("click", follow);
    link.focus();
    await userEvent.keyboard(" ");
    expect(follow).toHaveBeenCalledOnce();
  });

  it("hides changed menus when the product list fails to load", async () => {
    const api = stubApi({
      listProducts: vi.fn().mockRejectedValue(new Error("offline")),
      getMenuStatuses: vi.fn().mockResolvedValue({ "cat-a": changed }),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelector('wt-banner[tone="warning"]')).toBeNull();
  });

  it.each(["listMenus", "getMenuStatuses"] as const)(
    "keeps Products usable while %s waits or fails",
    async (read) => {
      const pending = deferred<void>();
      const statuses = { "cat-a": changed };
      const answer = read === "listMenus" ? menus : statuses;
      const slowRead = vi.fn().mockReturnValueOnce(pending.promise.then(() => answer));
      const api = Object.assign(
        stubApi({ getMenuStatuses: vi.fn().mockResolvedValue(statuses), [read]: slowRead }),
        { liveData: new LiveData() },
      );
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      const strip = () => el.shadowRoot!.querySelector("wt-banner");
      expect(strip()).toBeNull();
      expect(el.shadowRoot!.querySelector('[data-test="add-product"]')).toMatchObject({
        disabled: false,
      });
      pending.resolve();
      await vi.waitFor(() => expect(strip()).toBeTruthy());
      slowRead.mockRejectedValueOnce(new Error("offline"));
      api.liveData.invalidate([{ type: "menus" }]);
      await vi.waitFor(() => expect(strip()).toBeNull());
      expect(el.shadowRoot!.querySelector('[data-test="add-product"]')).toMatchObject({
        disabled: false,
      });
    },
  );
});

describe("menu-screen", () => {
  it("loads all product editor libraries and de-duplicates products from every menu", async () => {
    const oneCourse = {
      id: "k1",
      name: "Starters",
      displayOrder: 0,
      active: true,
      inUse: false,
    };
    const api = stubApi({ listCourses: vi.fn().mockResolvedValue([oneCourse]) });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    expect(api.listUnits).toHaveBeenCalledOnce();
    expect(api.listCategories).toHaveBeenCalledOnce();
    expect(api.listProducts).toHaveBeenCalledExactlyOnceWith();
    expect(api.getFolderRouting).toHaveBeenCalledOnce();
    expect(list(el).routing).toMatchObject({ cells: [], defaultStationId: null });
    expect(list(el).products).toEqual(products);
    expect(list(el).courses).toEqual([oneCourse]);
    expect(el.shadowRoot!.querySelector('select[name="product-menu"]')).toBeNull();
  });

  it("reads products alongside categories and opens a linked product after both are ready", async () => {
    const before = location.href;
    onTestFinished(() => history.replaceState(null, "", before));
    history.replaceState(null, "", "/products/product/p1");
    const pending = deferred<CategorySummary[]>();
    const api = stubApi({ listCategories: vi.fn().mockReturnValue(pending.promise) });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    const table = await productTable(el);
    try {
      await vi.waitFor(() => expect(list(el).products).toEqual(products));
      expect(table.loading).toBe(true);
      expect(location.pathname).toBe("/products/product/p1");
      expect(editor(el).open).toBe(false);
    } finally {
      pending.resolve(categories);
    }
    await vi.waitFor(() => expect(!table.loading && table.checkVisibility()).toBe(true));
    expect(list(el).categories).toEqual(categories);
    await vi.waitFor(() => expect(editor(el).value?.id).toBe("p1"));
  });

  it("shows loading until products answer, then shows the count for a genuinely empty list", async () => {
    const pending = deferred<Product[]>();
    const api = stubApi({
      listProducts: vi.fn().mockReturnValue(pending.promise),
      listCategories: vi.fn().mockResolvedValue([]),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    const table = await productTable(el);
    const count = () => table.shadowRoot!.querySelector('[data-test="count-root"]');
    await vi.waitFor(() => expect(api.listProducts).toHaveBeenCalledOnce());
    expect(count()?.checkVisibility() ?? false).toBe(false);
    const placeholder = () => table.shadowRoot!.querySelector("wt-placeholder");
    await vi.waitFor(() => expect(placeholder()?.checkVisibility()).toBe(true));
    pending.resolve([]);
    await vi.waitFor(() => expect(count()?.checkVisibility()).toBe(true));
    expect(placeholder()).toBeNull();
    expect(count()?.textContent?.trim()).toContain("0 products");
  });

  it.each(["listUnits", "listProducts"] as const)(
    "offers Try again when the first %s read fails before the table is ready",
    async (read) => {
      const api = stubApi();
      vi.mocked(api[read]).mockRejectedValueOnce({ code: "connection.failed" });
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      const table = await productTable(el);
      const retry = () => el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
      await vi.waitFor(() => {
        expect(retry()).not.toBeNull();
        const alerts = el.shadowRoot!.querySelectorAll("[role=alert]");
        expect(alerts).toHaveLength(1);
        expect(alerts[0]!.textContent?.trim()).toBe("Can't reach the box.");
        expect(table.checkVisibility()).toBe(false);
      });
      expect(el.shadowRoot!.querySelector("[role=status]")?.textContent?.trim() ?? "").toBe("");
      retry()!.click();
      await vi.waitFor(() => expect(!table.loading && table.checkVisibility()).toBe(true));
      expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
      expect(api[read]).toHaveBeenCalledTimes(2);
    },
  );

  it("retries a failed languages read that the dashboard shell still observes", async () => {
    const api = Object.assign(stubApi(), { liveData: new LiveData() });
    const shell = api.liveData.observe(dashboardQuery(api, "getContentLanguages", []), () => {});
    onTestFinished(() => shell.unsubscribe());
    await vi.waitFor(() => expect(shell.snapshot.status).toBe("ready"));
    vi.mocked(api.getContentLanguages).mockRejectedValueOnce({ code: "connection.failed" });
    api.liveData.refresh();
    await vi.waitFor(() => expect(shell.snapshot.status).toBe("error"));
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    const table = await productTable(el);
    expect(table.checkVisibility()).toBe(false);
    el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await vi.waitFor(() => expect(shell.snapshot.status).toBe("ready"));
    await vi.waitFor(() => expect(!table.loading && table.checkVisibility()).toBe(true));
    expect(api.getContentLanguages).toHaveBeenCalledTimes(3);
  });

  it("shows a library refresh failure that arrived while products were still pending", async () => {
    const pending = deferred<Product[]>();
    const api = Object.assign(stubApi(), { liveData: new LiveData() });
    vi.mocked(api.listProducts).mockReturnValueOnce(pending.promise);
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    const table = await productTable(el);
    await vi.waitFor(() => expect(api.listProducts).toHaveBeenCalledOnce());
    vi.mocked(api.listUnits).mockRejectedValue({ code: "connection.failed" });
    api.liveData.refresh();
    await vi.waitFor(() => expect(api.listUnits).toHaveBeenCalledTimes(2));
    await flush(el);
    pending.resolve(products);
    await vi.waitFor(() => expect(!table.loading && table.checkVisibility()).toBe(true));
    expect(el.shadowRoot!.querySelector("[role=alert]")?.textContent).toContain(
      "Can't reach the box.",
    );
    vi.mocked(api.listUnits).mockResolvedValue(units);
    el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull());
    expect(api.listUnits).toHaveBeenCalledTimes(3);
    expect(api.listProducts).toHaveBeenCalledTimes(2);
  });

  it("keeps loaded rows and retries only a failed table read when a library is also down", async () => {
    const api = Object.assign(stubApi(), { liveData: new LiveData() });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    const table = await productTable(el);
    vi.mocked(api.listCategories).mockRejectedValue({ code: "category.invalid" });
    vi.mocked(api.listUnits).mockRejectedValue({ code: "connection.failed" });
    api.liveData.refresh();
    const retry = () =>
      table.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-first-read-retry]",
      );
    await vi.waitFor(() => expect(retry()).not.toBeNull());
    expect(table.checkVisibility()).toBe(true);
    expect(table.shadowRoot!.querySelector('tr[data-row-key="folder:c1"]')?.textContent).toContain(
      "Appetizers",
    );
    const pending = deferred<CategorySummary[]>();
    vi.mocked(api.listCategories).mockReturnValueOnce(pending.promise);
    retry()!.click();
    retry()!.click();
    await vi.waitFor(() => expect(api.listCategories).toHaveBeenCalledTimes(3));
    pending.resolve(categories);
    await vi.waitFor(() => expect(retry()).toBeNull());
    expect(table.checkVisibility()).toBe(true);
    expect(api.listProducts).toHaveBeenCalledTimes(2);
    expect(api.listUnits).toHaveBeenCalledTimes(2);
    expect(el.shadowRoot!.querySelector("[role=alert]")?.textContent).toContain(
      "Can't reach the box.",
    );
  });

  it("keeps table focus on failed refresh and returns focus from a finished retry", async () => {
    const api = Object.assign(stubApi(), { liveData: new LiveData() });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    const table = await productTable(el);
    const select = list(el).shadowRoot!.querySelector<HTMLElement>('[data-test="select"]')!;
    select.focus();
    expect(list(el).shadowRoot!.activeElement).toBe(select);
    vi.mocked(api.listProducts).mockRejectedValueOnce({ code: "connection.failed" });
    api.liveData.refresh();
    const retry = () => table.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
    await vi.waitFor(() => expect(retry()).not.toBeNull());
    expect(list(el).shadowRoot!.activeElement).toBe(select);
    retry()!.focus();
    expect(table.shadowRoot!.activeElement).toBe(retry());
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement?.localName).toBe("h1"));
  });

  it.each(["listCategories", "listProducts"] as const)(
    "opens the linked editor when a failed first %s read recovers on its own",
    async (read) => {
      const before = location.href;
      onTestFinished(() => history.replaceState(null, "", before));
      history.replaceState(null, "", "/products/product/p1");
      const api = Object.assign(stubApi(), { liveData: new LiveData() });
      vi.mocked(api[read]).mockRejectedValueOnce({ code: "connection.failed" });
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      const retry = () => el.shadowRoot!.querySelector("[data-first-read-retry]");
      await vi.waitFor(() => expect(retry()).not.toBeNull());
      expect(location.pathname).toBe("/products/product/p1");
      expect(editor(el).open).toBe(false);

      api.liveData.refresh();
      await vi.waitFor(() => expect(editor(el).open).toBe(true));
      expect(editor(el).value?.id).toBe("p1");
      expect((await productTable(el)).checkVisibility()).toBe(true);
      expect(retry()).toBeNull();
    },
  );

  it.each([
    { width: 390, tableHeight: 330, fits: true },
    { width: 390, tableHeight: 160, fits: false },
    { width: 1180, tableHeight: 280, fits: true },
  ])(
    "reveals a deep-linked category at $width px with a $tableHeight px table",
    async ({ width, tableHeight, fits }) => {
      const viewport = [window.innerWidth, window.innerHeight] as const;
      onTestFinished(() => page.viewport(...viewport));
      await page.viewport(width, 844);
      const before = location.href;
      onTestFinished(() => history.replaceState(null, "", before));
      history.replaceState(null, "", "/products/category/child");
      const pending = deferred<Product[]>();
      const api = stubApi({
        listProducts: vi.fn().mockReturnValue(pending.promise),
        listCategories: vi.fn().mockResolvedValue([
          ...categories,
          ...Array.from({ length: 20 }, (_, index) => ({
            id: `earlier-${index}`,
            name: `Earlier category ${index}`,
            parentId: "c1",
            color: null,
          })),
          {
            id: "child",
            name: "Zested dishes for the summer tasting menu with vegetables from our garden and aged sheep cheese",
            parentId: "c1",
            color: null,
          },
        ]),
      });
      const { el, host } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      host.style.setProperty("--wt-table-max", `${tableHeight}px`);
      host.style.setProperty("--wt-font-size-md", "21px");
      const table = await productTable(el);
      await vi.waitFor(() => expect(api.listProducts).toHaveBeenCalledOnce());
      expect(table.loading).toBe(true);
      await new Promise(requestAnimationFrame);
      pending.resolve(products);
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      await vi.waitFor(() => {
        const root = table.shadowRoot!;
        const name = root.querySelector('tr[data-row-key="folder:child"] strong');
        expect(name?.checkVisibility()).toBe(true);
        const bounds = name!.getBoundingClientRect();
        const { top: scrollTop, bottom } = root.querySelector(".scroll")!.getBoundingClientRect();
        const top = Math.max(
          scrollTop,
          root.querySelector("thead th")!.getBoundingClientRect().bottom,
        );
        expect(bounds.height <= bottom - top).toBe(fits);
        expect(bounds.top).toBeGreaterThanOrEqual(top - 1);
        if (fits) expect(bounds.bottom).toBeLessThanOrEqual(bottom + 1);
        else expect(bounds.top).toBeLessThanOrEqual(top + 1);
      });
      expect(table.isExpanded("folder:child")).toBe(true);
    },
  );

  it("keeps a saved availability through an older reply and a failed refresh", async () => {
    onTestFinished(() => sessionStorage.removeItem("waitron.products.table"));
    const original = [
      { ...products[0]!, categoryId: null },
      { ...products[0]!, id: "p2", name: "Toast", categoryId: null },
    ];
    const setProductAvailability = vi.fn().mockResolvedValue(undefined);
    const api = Object.assign(
      stubApi({ listProducts: vi.fn().mockResolvedValue(original), setProductAvailability }),
      { liveData: new LiveData() },
    );
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    const table = await productTable(el);
    const control = () =>
      table.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
        'tr[data-row-key="p1"] wt-switch',
      );
    expect(control()?.checked).toBe(true);
    table.shadowRoot!.querySelector<HTMLButtonElement>('button[data-sort="available"]')!.click();
    await table.updateComplete;
    const old = deferred<Product[]>();
    vi.mocked(api.listProducts).mockReturnValueOnce(old.promise);
    api.liveData.invalidate([{ type: "products" }]);
    await vi.waitFor(() => expect(api.listProducts).toHaveBeenCalledTimes(2));
    vi.mocked(api.listProducts).mockRejectedValueOnce({ code: "connection.failed" });
    control()!.focus();
    await userEvent.keyboard(" ");
    await vi.waitFor(() => expect(api.listProducts).toHaveBeenCalledTimes(3));
    expect(setProductAvailability).toHaveBeenCalledExactlyOnceWith("p1", false);
    old.resolve(original);
    await flush(el);
    expect(table.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull();
    expect(control()?.checked).toBe(false);
    expect(table.shadowRoot!.activeElement).toBe(control());
    api.liveData.invalidate([{ type: "products" }]);
    await vi.waitFor(() => expect(control()?.checked).toBe(true));
  });

  it("does not restart Products reads when a write finishes after leaving the screen", async () => {
    const saved = deferred<void>();
    const setProductAvailability = vi.fn().mockReturnValue(saved.promise);
    const api = stubApi({
      listProducts: vi.fn().mockResolvedValue([{ ...products[0]!, categoryId: null }]),
      setProductAvailability,
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    const table = await productTable(el);
    const control = table.shadowRoot!.querySelector("wt-switch")!;
    control.focus();
    await userEvent.keyboard(" ");
    expect(setProductAvailability).toHaveBeenCalledOnce();
    el.remove();
    saved.resolve();
    await flush(el);
    expect(api.listProducts).toHaveBeenCalledOnce();
  });

  it.each([false, true])(
    "keeps focus near a switched dish that leaves the filter (%s)",
    async (hasNeighbors) => {
      const product = { ...products[0]!, categoryId: null };
      const before = { ...product, id: "bread", name: "Bread" };
      const after = { ...product, id: "toast", name: "Toast" };
      const rows = hasNeighbors ? [before, product, after] : [product];
      const api = stubApi({
        listProducts: vi
          .fn()
          .mockResolvedValueOnce(rows)
          .mockResolvedValue(
            rows.map((row) => (row.id === product.id ? { ...row, available: false } : row)),
          ),
        setProductAvailability: vi.fn().mockResolvedValue(undefined),
      });
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      const table = await productTable(el);
      onTestFinished(() => sessionStorage.removeItem("waitron.products.table"));
      table.chooseFilter("available", ["yes"]);
      await table.updateComplete;
      const root = table.shadowRoot!;
      const current = () => root.querySelector<HTMLElement>('tr[data-row-key="p1"] wt-switch');
      current()!.focus();
      await userEvent.keyboard(" ");
      await vi.waitFor(() => expect(current()).toBeNull());
      expect(root.activeElement).toBe(
        root.querySelector(
          hasNeighbors ? 'tr[data-row-key="toast"] wt-switch' : ".filters-trigger",
        ),
      );
    },
  );

  it("keeps the next dish in place when a pointer save moves a partly covered row", async () => {
    onTestFinished(() => sessionStorage.removeItem("waitron.products.table"));
    const many = Array.from({ length: 40 }, (_, index) => ({
      ...products[0]!,
      id: `p${index}`,
      name: `Dish ${index + 10}`,
      categoryId: null,
    }));
    const refreshed = many.map((dish) => (dish.id === "p0" ? { ...dish, available: false } : dish));
    const saved = deferred<void>();
    const setProductAvailability = vi.fn().mockReturnValue(saved.promise);
    const api = stubApi({
      listProducts: vi.fn().mockResolvedValueOnce(many).mockResolvedValue(refreshed),
      setProductAvailability,
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    el.style.setProperty("--wt-table-max", "300px");
    await flush(el);
    const table = await productTable(el);
    const root = table.shadowRoot!;
    const scroll = root.querySelector<HTMLElement>(".scroll")!;
    root.querySelector<HTMLButtonElement>('button[data-sort="available"]')!.click();
    await table.updateComplete;
    expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight);
    await table.revealRow("p0");
    await new Promise(requestAnimationFrame);
    await userEvent.click(page.getByRole("switch", { name: `${t("editor.available")}: Dish 10` }), {
      position: { x: 40, y: 22 },
      timeout: 2000,
    });
    expect(setProductAvailability).toHaveBeenCalledExactlyOnceWith("p0", false);
    expect(root.activeElement?.localName).toBe("wt-switch");
    const row = root.querySelector('tr[data-row-key="p0"]')!;
    const heading = root.querySelector("thead th")!;
    const headingBottom = heading.getBoundingClientRect().bottom;
    const rowBounds = row.getBoundingClientRect();
    scroll.scrollTop += rowBounds.top - headingBottom + rowBounds.height / 2;
    const covered = row.getBoundingClientRect();
    expect(covered.top).toBeLessThan(heading.getBoundingClientRect().bottom);
    expect(covered.bottom).toBeGreaterThan(heading.getBoundingClientRect().bottom);
    expect(scroll.scrollTop).toBeGreaterThan(0);
    const nextDish = () => root.querySelector('tr[data-row-key="p1"]')!.getBoundingClientRect();
    const visibleTop = () => heading.getBoundingClientRect().bottom;
    const topBeforeSave = nextDish().top - visibleTop();
    expect(topBeforeSave).toBeGreaterThan(0);
    saved.resolve();
    await vi.waitFor(() => expect(list(el).products).toBe(refreshed));
    await vi.waitFor(() =>
      expect(root.querySelector("tbody tr:last-child")?.getAttribute("data-row-key")).toBe("p0"),
    );
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const topAfterSave = nextDish().top - visibleTop();
    expect(topAfterSave).toBeGreaterThan(0);
    expect(Math.abs(topAfterSave - topBeforeSave)).toBeLessThanOrEqual(1);
  });

  it("keeps a named refusal and the dish visible under the Available filter when scrolled", async () => {
    const viewport = { width: innerWidth, height: innerHeight };
    const locale = currentLocale();
    onTestFinished(() => setLocale(locale));
    await page.viewport(1280, 844);
    onTestFinished(() => page.viewport(viewport.width, viewport.height));
    const refusal = deferred<void>();
    const setProductAvailability = vi.fn().mockImplementation(async () => {
      await refusal.promise;
      throw { code: "authorization.not_permitted" };
    });
    const many = Array.from({ length: 30 }, (_, index) => ({
      ...products[0]!,
      id: `p${index}`,
      name: `Dish ${index + 10}`,
      categoryId: null,
    }));
    const api = stubApi({ listProducts: vi.fn().mockResolvedValue(many), setProductAvailability });
    const { el, host } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    el.style.setProperty("--wt-table-max", "300px");
    await flush(el);
    const table = await productTable(el);
    onTestFinished(() => sessionStorage.removeItem("waitron.products.table"));
    table.chooseFilter("available", ["yes"]);
    await table.updateComplete;
    expect(table.filterValues("available")).toEqual(["yes"]);
    const root = table.shadowRoot!;
    const scroll = root.querySelector<HTMLElement>(".scroll")!;
    const control = root.querySelector<HTMLElementTagNameMap["wt-switch"]>(
      'tr[data-row-key="p29"] wt-switch',
    );
    expect(control, "each row has its own switch").not.toBeNull();
    const cell = control!.closest("td")!;
    scroll.scrollTop = scroll.scrollHeight;
    await vi.waitFor(() => {
      const { left, top } = cell.getBoundingClientRect();
      expect(root.elementFromPoint(left + 3, top + 6) === cell).toBe(true);
    });
    expect(scroll.scrollTop).toBeGreaterThan(0);
    const blank = page
      .getByRole("row")
      .filter({ hasText: "Dish 39" })
      .getByRole("gridcell")
      .nth(cell.cellIndex);
    await userEvent.click(blank, { position: { x: 3, y: 6 }, timeout: 2000 });
    expect(api.getProductEditor).not.toHaveBeenCalled();
    expect(setProductAvailability).not.toHaveBeenCalled();
    control!.focus();
    await userEvent.keyboard(" ");
    expect(control!.checked).toBe(false);
    await userEvent.keyboard(" ");
    expect(control!.checked).toBe(false);
    expect(setProductAvailability).toHaveBeenCalledExactlyOnceWith("p29", false);
    refusal.resolve();
    const message = () =>
      list(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        '[slot="row-refusal"] wt-banner',
      );
    await vi.waitFor(() =>
      expect(message()?.message?.trim()).toBe(
        `Could not change availability for Dish 39. ${codeMessage("authorization.not_permitted")}`,
      ),
    );
    setLocale("es");
    await vi.waitFor(() =>
      expect(message()?.message).toContain(codeMessage("authorization.not_permitted")),
    );
    expect(control!.checked).toBe(true);
    expect(root.activeElement).toBe(control);
    expect(scroll.scrollTop).toBeGreaterThan(0);
    expect(message()!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      root.querySelector("thead")!.getBoundingClientRect().bottom - 0.5,
    );

    await page.viewport(844, 334);
    host.style.cssText += "height: 334px; overflow: auto;";
    el.style.setProperty("--wt-table-max", "none");
    await productTable(el);
    const browserRoot = list(el).shadowRoot!;
    for (const top of [120, 300, 550]) {
      host.scrollTop = top;
      await new Promise(requestAnimationFrame);
      const box = message()!.getBoundingClientRect();
      expect(
        browserRoot.elementFromPoint(box.right - 12, box.top + box.height / 2)?.localName,
      ).toBe("wt-banner");
    }
  });

  it("shows a product's new takeaway rate when its rates change", async () => {
    const api = Object.assign(stubApi(), { liveData: new LiveData() });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    const changed = products.map((product) => ({ ...product, takeawayVatRate: "21.00" }));
    vi.mocked(api.listProducts).mockResolvedValue(changed);
    api.liveData.invalidate([{ type: "product_takeaway_vat_rates" }]);
    await vi.waitFor(() => expect(list(el).products).toEqual(changed));
    expect(api.listProducts).toHaveBeenCalledTimes(2);
  });

  it("keeps products available when the optional folder routing read is refused", async () => {
    const api = stubApi({
      getFolderRouting: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    expect(api.getFolderRouting).toHaveBeenCalledOnce();
    expect(list(el).products).toEqual(products);
    expect(el.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
    expect(list(el).routing).toBeNull();
    expect(list(el).routingError).toBeNull();
  });

  it("names the products in a failed first read's panel", async () => {
    const api = stubApi({
      listProducts: vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")?.textContent?.trim(),
      ).toBe(t("products.load_error")),
    );
  });

  it("uses one retry when both the Products list and routing lose the connection", async () => {
    const api = Object.assign(stubApi(), { liveData: new LiveData() });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    const table = await productTable(el);
    vi.mocked(api.listProducts).mockRejectedValueOnce({ code: "connection.failed" });
    vi.mocked(api.listUnits).mockRejectedValueOnce({ code: "connection.failed" });
    vi.mocked(api.getFolderRouting).mockRejectedValueOnce({ code: "connection.timed_out" });
    api.liveData.refresh();
    await expect.poll(() => api.getFolderRouting).toHaveBeenCalledTimes(2);
    await flush(el);
    const retries = page.getByRole("button", { name: "Try again", exact: true });
    expect(retries.elements()).toHaveLength(1);
    expect(table.shadowRoot!.querySelector("[data-first-read-failed]")).not.toBeNull();
    const routing = await stubApi().getFolderRouting();
    const reply = deferred<typeof routing>();
    vi.mocked(api.getFolderRouting).mockReturnValueOnce(reply.promise);
    await retries.click();
    await expect.poll(() => retries.elements()).toHaveLength(0);
    expect(el.shadowRoot!.activeElement?.localName).toBe("h1");
    reply.resolve(routing);
    expect(api.listProducts).toHaveBeenCalledTimes(3);
    expect(api.getFolderRouting).toHaveBeenCalledTimes(3);
    expect(api.listUnits).toHaveBeenCalledTimes(3);
    expect(api.listCategories).toHaveBeenCalledTimes(2);
  });

  it("retries a failed routing read without reloading the Products list", async () => {
    const api = Object.assign(
      stubApi({ getFolderRouting: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
      { liveData: new LiveData() },
    );
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    expect(list(el).routing).toBeNull();
    expect(list(el).routingError).not.toBeNull();
    const routing = await stubApi().getFolderRouting();
    vi.mocked(api.getFolderRouting).mockResolvedValue(routing);
    const retry = list(el).shadowRoot!.querySelector<HTMLElement>(
      '[data-test="routing-unavailable"] [data-first-read-retry]',
    );
    expect(retry).not.toBeNull();
    retry!.click();
    await vi.waitFor(() => expect(list(el).routingError).toBeNull());
    expect(list(el).routing).toEqual(routing);
    expect(api.listProducts).toHaveBeenCalledOnce();
  });

  it("drops routing without marking it failed when a refresh after a good read is refused", async () => {
    const api = Object.assign(stubApi(), { liveData: new LiveData() });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    expect(list(el).routing).not.toBeNull();
    vi.mocked(api.getFolderRouting).mockRejectedValue({ code: "authorization.not_permitted" });
    api.liveData.refresh();
    await vi.waitFor(() => expect(list(el).routing).toBeNull());
    expect(api.getFolderRouting).toHaveBeenCalledTimes(2);
    expect(list(el).routingError).toBeNull();
  });

  it("marks routing failed when a refresh after a good read fails, and not before", async () => {
    const api = Object.assign(stubApi(), { liveData: new LiveData() });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    expect(list(el).routingError).toBeNull();
    expect(list(el).routing).not.toBeNull();
    vi.mocked(api.getFolderRouting).mockRejectedValue({ code: "connection.failed" });
    api.liveData.refresh();
    await vi.waitFor(() => expect(list(el).routingError).not.toBeNull());
    expect(list(el).routing).toBeNull();
  });

  const reads = ["getMenuSettings", "listUnits"] as const;
  it.each(reads)("names a failed %s refresh until it recovers", async (read) => {
    const api = Object.assign(stubApi(), { liveData: new LiveData() });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    const alert = () => el.shadowRoot!.querySelector("[role=alert]");
    vi.mocked(api[read]).mockRejectedValueOnce({ code: "server.internal" });
    api.liveData.refresh();
    await vi.waitFor(() =>
      expect(alert()?.textContent?.trim()).toBe(
        read === "listUnits" ? t("units.load_error") : "Menu settings could not be loaded.",
      ),
    );
    const more: Unit = { ...units[0]!, id: "u2" };
    vi.mocked(api.listUnits).mockResolvedValue([...units, more]);
    api.liveData.refresh();
    await vi.waitFor(() => expect(alert()).toBeNull());
    expect(editor(el).units.map(({ id }) => id)).toEqual(["u1", "u2"]);
  });

  it("keeps a save's connection failure through a failed re-read and the reads' recovery", async () => {
    const api = Object.assign(
      stubApi({ updateProductEditor: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
      { liveData: new LiveData() },
    );
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    const alert = () => el.shadowRoot!.querySelector("[role=alert]");
    emit(list(el), "edit-product", { productId: "p1" });
    await vi.waitFor(() => expect(editor(el).open).toBe(true));
    vi.mocked(api.listUnits).mockRejectedValue({ code: "connection.failed" });
    api.liveData.refresh();
    await vi.waitFor(() => expect(alert()).not.toBeNull());

    emit(editor(el), "wt-submit", { value });
    await vi.waitFor(() => expect(api.updateProductEditor).toHaveBeenCalledTimes(1));
    await flush(el);
    const reads = vi.mocked(api.listUnits).mock.calls.length;
    api.liveData.refresh();
    await vi.waitFor(() => expect(api.listUnits).toHaveBeenCalledTimes(reads + 1));
    await flush(el);

    const more: Unit = { ...units[0]!, id: "u2" };
    vi.mocked(api.listUnits).mockResolvedValue([...units, more]);
    api.liveData.refresh();
    await vi.waitFor(() => expect(editor(el).units.map(({ id }) => id)).toEqual(["u1", "u2"]));
    await flush(el);
    expect((await saveMessage(el))?.textContent?.trim()).toBe(codeMessage("connection.failed"));
  });

  async function editDuringOutage(api: DashboardApi & { liveData: LiveData }) {
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    const alert = () => el.shadowRoot!.querySelector("[role=alert]");
    vi.mocked(api.listUnits).mockRejectedValue({ code: "connection.failed" });
    api.liveData.refresh();
    await vi.waitFor(() => expect(alert()).not.toBeNull());

    emit(list(el), "edit-product", { productId: "p1" });
    await vi.waitFor(() => expect(api.getProductEditor).toHaveBeenCalledTimes(1));
    await flush(el);
    if (!editor(el).open) expect(alert()?.textContent?.trim()).toBe("Can't reach the box.");

    if (editor(el).open) {
      emit(editor(el), "wt-submit", { value });
      await flush(el);
    }
    const reads = vi.mocked(api.listUnits).mock.calls.length;
    vi.mocked(api.listUnits).mockResolvedValue(units);
    api.liveData.refresh();
    await vi.waitFor(() => expect(api.listUnits).toHaveBeenCalledTimes(reads + 1));
    await flush(el);
    return el;
  }

  it("keeps Edit retryable when the reads that failed beside it recover", async () => {
    const api = Object.assign(
      stubApi({ getProductEditor: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
      { liveData: new LiveData() },
    );
    const el = await editDuringOutage(api);
    expect(api.updateProductEditor).not.toHaveBeenCalled();
    const retry = () => el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
    const panel = el.shadowRoot!.querySelector("[data-first-read-failed]")!;
    const products = list(el).shadowRoot!.querySelector("dashboard-product-list")!;
    expect(products.getBoundingClientRect().top - panel.getBoundingClientRect().bottom).toBe(12);
    retry()!.focus();
    retry()!.click();
    await vi.waitFor(() => expect(api.getProductEditor).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(el.shadowRoot!.activeElement).toBe(retry());
    vi.mocked(api.getProductEditor).mockResolvedValue({ ...value, declarationMenus: [] });
    retry()!.click();
    await vi.waitFor(() => expect(editor(el).open).toBe(true));
    expect(api.getProductEditor).toHaveBeenLastCalledWith("p1");
    expect(api.listUnits).toHaveBeenCalledTimes(3);
    expect(retry()).toBeNull();
  });

  it("stops offering Edit when the product disappears from the list", async () => {
    const api = Object.assign(
      stubApi({ getProductEditor: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
      { liveData: new LiveData() },
    );
    const el = await editDuringOutage(api);
    vi.mocked(api.listProducts).mockResolvedValue([]);
    api.liveData.refresh();
    await vi.waitFor(() => expect(list(el).products).toEqual([]));
    el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")?.click();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull(),
    );
    expect(pageRefusal(el)).toBe(codeMessage("product.not_found"));
  });

  it.each(["product.not_found", "authorization.not_permitted"])(
    "shows %s from Edit as a list refusal",
    async (code) => {
      const api = stubApi({ getProductEditor: vi.fn().mockRejectedValue({ code }) });
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(list(el), "edit-product", { productId: "p1" });
      await flush(el);
      expect(pageRefusal(el)).toBe(codeMessage(code));
      expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull();
    },
  );

  it("leaves a failed Edit behind when Back leaves the product link", async () => {
    history.replaceState(null, "", "/products/product/p1");
    const api = stubApi({
      getProductEditor: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim()).toBe(
      "The product could not be loaded.",
    );
    history.replaceState(null, "", "/products");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull(),
    );
  });

  it("keeps an editor's failed write when the reads that failed beside it recover", async () => {
    const api = Object.assign(
      stubApi({ updateProductEditor: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
      { liveData: new LiveData() },
    );
    const el = await editDuringOutage(api);
    expect(api.updateProductEditor).toHaveBeenCalledTimes(1);
    expect((await saveMessage(el))?.textContent?.trim()).toBe(codeMessage("connection.failed"));
  });

  it("loads the products once the server answers again after a failed first load", async () => {
    const api = Object.assign(
      stubApi({ listUnits: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
      { liveData: new LiveData() },
    );
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    const alert = () => el.shadowRoot!.querySelector("[role=alert]");
    await vi.waitFor(() => expect(alert()?.textContent?.trim()).toBe("Can't reach the box."));
    const table = await productTable(el);
    expect(api.listProducts).toHaveBeenCalledOnce();
    expect(table.checkVisibility()).toBe(false);
    vi.mocked(api.listUnits).mockResolvedValue([]);
    api.liveData.refresh();
    await vi.waitFor(() => expect(!table.loading && table.checkVisibility()).toBe(true));
    expect(list(el).products).toEqual(products);
    expect(alert()).toBeNull();
  });

  it("leaves the content languages to their own Settings page while still handing them to the editor", async () => {
    const api = stubApi({
      getContentLanguages: vi
        .fn()
        .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "en"] }),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=add-language]")).toBeNull();
    expect(editor(el).locales).toEqual(["es", "en"]);
  });

  const deleteDialog = (el: ProductsScreen) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-delete-dialog"]>(
      "wt-delete-dialog[data-test=delete-dialog]",
    );
  const deleteRoot = (el: ProductsScreen) => deleteDialog(el)!.shadowRoot!;
  const deleteModal = (el: ProductsScreen) => deleteRoot(el).querySelector("wt-modal")!;
  const deleteConfirm = (el: ProductsScreen) =>
    deleteRoot(el).querySelector<HTMLElement>("[data-test=delete-confirm]")!;
  const deleteBody = (el: ProductsScreen) =>
    [...deleteRoot(el).querySelectorAll("[data-group=ends] li")]
      .map((line) => line.textContent!.trim())
      .join(" ");
  const irreversible = (el: ProductsScreen) =>
    deleteRoot(el).querySelector("[data-irreversible]")!.textContent!.trim();

  it("confirms Archive and switches the product off without changing its availability", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "delete-product", { productId: "p1" });
    await flush(el);
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-delete-dialog"]>(
        "wt-delete-dialog[data-test=delete-dialog]",
      )?.open,
    ).toBe(true);
    deleteConfirm(el).click();
    await flush(el);
    expect(api.getProductEditor).toHaveBeenCalledWith("p1");
    expect(api.updateProductEditor).toHaveBeenCalledWith("p1", {
      ...value,
      active: false,
      available: true,
    });
  });

  it("returns focus to Products after the deleted product row disappears", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    const table = await productTable(el);
    const category = table.shadowRoot!.querySelector<HTMLElement>(
      'tr[data-row-key="folder:c1"] .row-activate',
    )!;
    await userEvent.click(category);
    const row = () => table.shadowRoot!.querySelector('tr[data-row-key="p1"]');
    await vi.waitFor(() => expect(row()).not.toBeNull());
    const menu = row()!.querySelector("wt-row-actions")!;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    await userEvent.click(menu.querySelector<HTMLElement>("[data-test=delete-p1]")!);
    await flush(el);
    vi.mocked(api.listProducts).mockResolvedValue([{ ...products[0]!, active: false }]);

    await userEvent.click(deleteConfirm(el));
    await vi.waitFor(() => expect(api.updateProductEditor).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(row()).toBeNull());
    const add = el.shadowRoot!.querySelector('.heading [data-test="add-product"]')!;
    await vi.waitFor(() => expect(add.matches(":focus-within")).toBe(true));
  });

  it.each([
    [
      "en-GB",
      "Delete Croquettes?",
      "The till stops selling the product, and it comes off the extras lists that offer it. Its past sales are kept, and a new product can take its name.",
      "Delete",
    ],
    [
      "es",
      "¿Eliminar Croquettes?",
      "La caja deja de vender el producto y este sale de las listas de extras que lo ofrecen. Sus ventas pasadas se conservan y un producto nuevo puede usar su nombre.",
      "Eliminar",
    ],
  ])("in %s, asks to delete a product permanently", async (locale, heading, body, action) => {
    const before = currentLocale();
    setLocale(locale);
    try {
      const api = stubApi();
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(list(el), "delete-product", { productId: "p1" });
      await flush(el);
      expect(deleteModal(el).heading).toBe(heading);
      expect(deleteBody(el)).toBe(body);
      expect(deleteRoot(el).querySelector("[data-group=ends] h3")?.textContent).toBe(
        locale === "es" ? "Qué cambia" : "What changes",
      );
      expect(deleteRoot(el).querySelectorAll("[data-group=ends] li")).toHaveLength(2);
      expect(irreversible(el)).toBe(
        locale === "es" ? "Esta acción no se puede deshacer." : "This can't be undone.",
      );
      const confirm = deleteConfirm(el);
      expect(confirm.textContent!.trim()).toBe(action);
    } finally {
      setLocale(before);
    }
  });

  it("puts a product name holding a replacement pattern into the Archive heading as written", async () => {
    const api = stubApi({
      listProducts: vi.fn().mockResolvedValue([{ ...products[0]!, name: "Croquettes $&" }]),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "delete-product", { productId: "p1" });
    await flush(el);
    expect(deleteModal(el).heading).toBe(
      t("product.delete_named").split("{name}").join("Croquettes $&"),
    );
  });

  it("names affected extras lists in the product Archive warning", async () => {
    const offered = (id: string, name: string, productId: string): ExtraList => ({
      ...extraLists[0]!,
      id,
      name,
      items: [{ id: `${id}-item`, productId, maxQuantity: null, preselected: false, price: null }],
    });
    const api = stubApi({
      listExtraLists: vi
        .fn()
        .mockResolvedValue([
          offered("affected", "Archive affected sauces", "p1"),
          offered("unrelated", "Archive unrelated drinks", "other"),
        ]),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "delete-product", { productId: "p1" });
    await flush(el);
    const warning = el.shadowRoot!.querySelector("[data-test=delete-dialog]")!;
    expect(warning.textContent).toContain("Archive affected sauces");
    expect(warning.textContent).not.toContain("Archive unrelated drinks");
  });

  it("keeps the Archive confirmation open and reports a refused save inside it", async () => {
    const api = stubApi({
      updateProductEditor: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "delete-product", { productId: "p1" });
    await flush(el);
    deleteConfirm(el).click();
    await flush(el);
    const dialog = deleteDialog(el)!;
    expect(dialog.open).toBe(true);
    const actions = deleteRoot(el).querySelector("wt-form-actions")!;
    const message = await formMessageOf(actions);
    expect(message?.textContent).toBe(codeMessage("server.internal"));
    expect(deleteModal(el).shadowRoot!.querySelector(".footer")!.contains(message)).toBe(true);
    expect(actions.shadowRoot!.querySelector("[data-error]")).toBeNull();
    expect(dialog.textContent).not.toContain(codeMessage("server.internal"));
  });

  it.each(["archive", "save"])("names the live menus that refuse an %s", async (path) => {
    const before = currentLocale();
    setLocale("en");
    onTestFinished(() => setLocale(before));
    const api = stubApi({
      listExtraLists: vi.fn().mockResolvedValue([
        {
          ...extraLists[0]!,
          items: [
            { id: "sauce", productId: "p1", maxQuantity: null, preselected: false, price: null },
          ],
        },
      ]),
      updateProductEditor: vi.fn().mockRejectedValue({
        code: "product.on_live_menu",
        params: {
          products: [{ id: "v1", name: "Half" }],
          menus: [
            { id: "d", name: "Dinner" },
            { id: "l", name: "Lunch Menu" },
          ],
        },
      }),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    let message: Element | null;
    if (path === "archive") {
      emit(list(el), "delete-product", { productId: "p1" });
      await flush(el);
      expect(deleteDialog(el)!.textContent).toContain("Sauces");
      deleteConfirm(el).click();
      await flush(el);
      message = await formMessageOf(deleteRoot(el).querySelector("wt-form-actions")!);
      expect(deleteDialog(el)?.open ?? false).toBe(true);
      const confirmation = deleteRoot(el).querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-test=delete-confirm]",
      )!;
      expect(deleteBody(el)).toBe("");
      expect(deleteDialog(el)!.textContent).not.toContain("Sauces");
      expect(confirmation.disabled).toBe(true);
      expect(deleteRoot(el).querySelector("[data-irreversible]")).toBeNull();
      expect(api.updateProductEditor).toHaveBeenCalledOnce();
    } else {
      emit(list(el), "edit-product", { productId: "p1" });
      await flush(el);
      emit(editor(el), "wt-submit", {
        value: { ...value, variants: [{ name: "Half", active: false }] },
      });
      await flush(el);
      message = await saveMessage(el);
      expect(editor(el).open).toBe(true);
    }
    expect(message?.textContent?.trim()).toBe(
      "It is on a live or scheduled menu. Menus: Dinner, Lunch Menu.",
    );
  });

  describe("the Archive confirmation names the menus the product comes off", () => {
    const warning =
      "The till stops selling the product, and it comes off the extras lists that offer it. Its past sales are kept, and a new product can take its name.";
    const deferred = <T>() => {
      let resolve!: (value: T) => void;
      let reject!: (reason: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    };
    const bodyOf = deleteBody;
    async function openDeleteConfirmation(api: DashboardApi, productId = "p1", locale = "en-GB") {
      const before = currentLocale();
      setLocale(locale);
      onTestFinished(() => setLocale(before));
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(list(el), "delete-product", { productId });
      await flush(el);
      return el;
    }

    it("says how many menus it comes off when the product is on two", async () => {
      const api = stubApi({ countProductMenus: vi.fn().mockResolvedValue(2) });
      const el = await openDeleteConfirmation(api);
      expect(api.countProductMenus).toHaveBeenCalledWith(["p1"], "delete");
      expect(bodyOf(el)).toBe(`${warning} It comes off the 2 menus it is on.`);
    });

    it("says the one menu it comes off in the singular", async () => {
      const el = await openDeleteConfirmation(
        stubApi({ countProductMenus: vi.fn().mockResolvedValue(1) }),
      );
      expect(bodyOf(el)).toBe(`${warning} It comes off the one menu it is on.`);
    });

    it("adds nothing when the product is on no menu", async () => {
      const el = await openDeleteConfirmation(
        stubApi({ countProductMenus: vi.fn().mockResolvedValue(0) }),
      );
      expect(bodyOf(el)).toBe(warning);
    });

    it("in Spanish, names the menus as cartas", async () => {
      const el = await openDeleteConfirmation(
        stubApi({ countProductMenus: vi.fn().mockResolvedValue(3) }),
        "p1",
        "es",
      );
      expect(bodyOf(el)).toBe(
        "La caja deja de vender el producto y este sale de las listas de extras que lo ofrecen. Sus ventas pasadas se conservan y un producto nuevo puede usar su nombre. Sale de las 3 cartas en las que está.",
      );
    });

    it("withholds the effects and Delete until the menu check answers", async () => {
      const check = deferred<number>();
      const api = stubApi({
        countProductMenus: vi.fn().mockReturnValue(check.promise),
        getProductEditor: vi.fn().mockResolvedValue({ ...value, declarationMenus: [] }),
      });
      const el = await openDeleteConfirmation(api);
      expect(bodyOf(el)).toBe("");
      expect(deleteConfirm(el)).toHaveProperty("disabled", true);
      expect(deleteRoot(el).querySelector("[data-irreversible]")).toBeNull();
      check.resolve(1);
      await flush(el);
      expect(bodyOf(el)).toContain("It comes off the one menu it is on.");
      deleteConfirm(el).click();
      await flush(el);
      expect(api.updateProductEditor).toHaveBeenCalledWith("p1", { ...value, active: false });
    });

    it("opens with only the live menu refusal before confirmation", async () => {
      const api = stubApi({
        countProductMenus: vi.fn().mockRejectedValue({
          code: "product.on_live_menu",
          params: { menus: [{ id: "d", name: "Dinner" }] },
        }),
      });
      const el = await openDeleteConfirmation(api);
      const message = await formMessageOf(deleteRoot(el).querySelector("wt-form-actions")!);
      expect(message?.textContent?.trim()).toBe(
        "It is on a live or scheduled menu. Menus: Dinner.",
      );
      expect(bodyOf(el)).toBe("");
      expect(deleteRoot(el).querySelector("[data-irreversible]")).toBeNull();
      expect(deleteConfirm(el)).toHaveProperty("disabled", true);
      deleteRoot(el).querySelector<HTMLElement>("[data-test=delete-cancel]")!.click();
      await flush(el);
      expect(deleteDialog(el)!.open).toBe(false);
      expect(api.updateProductEditor).not.toHaveBeenCalled();
    });

    it("says every menu when the count cannot be read, and Archive still works", async () => {
      const api = stubApi({
        countProductMenus: vi.fn().mockRejectedValue({ code: "server.internal" }),
      });
      const el = await openDeleteConfirmation(api);
      expect(bodyOf(el)).toBe(`${warning} It comes off every menu it is on.`);
      expect(deleteRoot(el).textContent).not.toContain(codeMessage("server.internal"));
      deleteConfirm(el).click();
      await flush(el);
      expect(api.updateProductEditor).toHaveBeenCalledWith("p1", {
        ...value,
        active: false,
      });
      expect(deleteDialog(el)?.open).toBe(false);
    });

    it.each(["count", "refusal"])("ignores a prior window’s late %s", async (answer) => {
      const first = deferred<number>();
      const second = deferred<number>();
      const counts = [first, second];
      const api = stubApi({
        countProductMenus: vi.fn().mockImplementation(() => counts.shift()!.promise),
      });
      const el = await openDeleteConfirmation(api);
      deleteRoot(el).querySelector<HTMLElement>("[data-test=delete-cancel]")!.click();
      await flush(el);
      emit(list(el), "delete-product", { productId: "p1" });
      await flush(el);
      second.resolve(0);
      await flush(el);
      if (answer === "count") first.resolve(4);
      else first.reject({ code: "product.on_live_menu" });
      await flush(el);
      expect(bodyOf(el)).toBe(warning);
      expect(deleteConfirm(el)).toHaveProperty("disabled", false);
    });

    it("forgets the last dialog's count while the next product's is still being read", async () => {
      const both = [...products, { ...products[0]!, id: "p2", name: "ES potatoes" }];
      const api = stubApi({
        listProducts: vi.fn().mockResolvedValue(both),
        countProductMenus: vi
          .fn()
          .mockResolvedValueOnce(4)
          .mockReturnValueOnce(new Promise(() => {})),
      });
      const el = await openDeleteConfirmation(api);
      expect(bodyOf(el)).toContain("the 4 menus");
      deleteRoot(el).querySelector<HTMLElement>("[data-test=delete-cancel]")!.click();
      await flush(el);
      emit(list(el), "delete-product", { productId: "p2" });
      await flush(el);
      expect(api.countProductMenus).toHaveBeenLastCalledWith(["p2"], "delete");
      expect(bodyOf(el)).toBe("");
    });
  });

  it("creates the complete aggregate once, closes, then refreshes the list", async () => {
    let release!: () => void;
    const pending = new Promise<ProductEditorValue>((resolve) => {
      release = () => resolve({ ...value, id: "new" });
    });
    const api = stubApi({ createProductEditor: vi.fn().mockReturnValue(pending) });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "add-product", { categoryId: null });
    await el.updateComplete;
    emit(editor(el), "wt-submit", { value: value as ProductEditorInput });
    emit(editor(el), "wt-submit", { value: value as ProductEditorInput });
    expect(api.createProductEditor).toHaveBeenCalledOnce();
    expect(vi.mocked(api.createProductEditor).mock.calls[0]).toHaveLength(1);
    release();
    await flush(el);
    expect(editor(el).open).toBe(false);
    expect(api.listProducts).toHaveBeenCalledTimes(2);
  });

  it.each([
    { view: "list", width: 390, chooser: false },
    { view: "list", width: 1280, chooser: true },
    { view: "tree", width: 1280, chooser: true },
  ])(
    "keeps the toolbar and one Add action in an empty $view at $width px",
    async ({ view, width, chooser }) => {
      const previous = [window.innerWidth, window.innerHeight] as const;
      onTestFinished(() => page.viewport(...previous));
      await page.viewport(width, 844);
      localStorage.setItem("waitron.products.view", view);
      const api = stubApi({
        listProducts: vi.fn().mockResolvedValue([]),
        listCategories: vi.fn().mockResolvedValue([]),
      });
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      const table = await productTable(el);
      expect(table.shadowRoot!.querySelector(".table-toolbar")?.checkVisibility()).toBe(true);
      await expect
        .element(page.getByRole("button", { name: "Filters", exact: true }))
        .toBeVisible();
      const columns = page.getByRole("button", { name: "Customise columns" });
      if (chooser) await expect.element(columns).toBeVisible();
      else await expect.element(columns).not.toBeInTheDocument();
      await expect
        .element(page.getByRole("button", { name: "Select", exact: true }))
        .toBeDisabled();
      await expect.element(page.getByRole("searchbox")).toBeDisabled();
      const switcher = list(el).shadowRoot!.querySelector("wt-segmented-control")!;
      expect(switcher.checkVisibility()).toBe(true);
      expect(switcher.slot).toBe("toolbar-search");
      const addButtons = [...el.shadowRoot!.querySelectorAll('[data-test="add-product"]')].filter(
        (button) => button.checkVisibility(),
      );
      expect(addButtons).toHaveLength(1);
      expect(addButtons).toContain(
        el.shadowRoot!.querySelector('.heading [data-test="add-product"]'),
      );
      if (view === "list") {
        expect(table.shadowRoot!.querySelector(".message")?.textContent).toBe(
          "There are no products yet.",
        );
      }
    },
  );

  it.each(["populated", "empty"] as const)(
    "opens the product editor from the heading and restores focus on a %s list",
    async (from) => {
      localStorage.setItem("waitron.products.view", "list");
      const api = stubApi({
        listProducts: vi.fn().mockResolvedValue(from === "empty" ? [] : products),
      });
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      const heading = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        '.heading [data-test="add-product"]',
      )!;
      if (from === "empty") {
        expect((await productTable(el)).shadowRoot!.querySelector(".message")?.textContent).toBe(
          "There are no products yet.",
        );
      }
      expect(heading.checkVisibility()).toBe(true);
      await userEvent.click(heading);
      expect(editor(el).open).toBe(true);
      expect(editor(el).newCategoryId).toBeNull();
      if (from === "populated") {
        emit(editor(el), "wt-submit", { value: value as ProductEditorInput });
        await vi.waitFor(() => expect(step(el).open).toBe(true));
        const closed = dialogClosed(step(el));
        step(el).shadowRoot!.querySelector<HTMLElement>('[data-test="skip"]')!.click();
        await closed;
      } else {
        const closed = dialogClosed(editor(el));
        emit(editor(el), "wt-cancel", {});
        await closed;
      }
      await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(heading));
    },
  );

  it.each([
    { locale: "en-GB", missing: "unit", reason: /unit/i },
    { locale: "es-ES", missing: "language", reason: /idioma/i },
  ])(
    "explains why Add product is disabled without a $missing",
    async ({ locale, missing, reason }) => {
      const before = currentLocale();
      setLocale(locale);
      onTestFinished(() => setLocale(before));
      const api = stubApi(
        missing === "unit"
          ? { listUnits: vi.fn().mockResolvedValue([]) }
          : {
              getContentLanguages: vi
                .fn()
                .mockResolvedValue({ defaultLanguage: "es", languages: [] }),
            },
      );
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      const button = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        '.heading [data-test="add-product"]',
      )!;
      expect(button?.disabled).toBe(true);
      expect(button.parentElement?.textContent).toMatch(reason);
      expect(button.shadowRoot!.querySelector("button")?.getAttribute("aria-description")).toMatch(
        reason,
      );
    },
  );

  it("opens a category link in Tree and clears its address when the user chooses List", async () => {
    localStorage.setItem("waitron.products.view", "list");
    const before = location.href;
    onTestFinished(() => history.replaceState(null, "", before));
    history.replaceState(null, "", "/products/category/c1");
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => replace.mockRestore());
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
      api: stubApi(),
    });
    const table = await productTable(el);
    await vi.waitFor(() =>
      expect(
        table.shadowRoot!.querySelector('tr[data-row-key="folder:c1"]')?.checkVisibility(),
      ).toBe(true),
    );
    const switcher = list(el).shadowRoot!.querySelector("wt-segmented-control")!;
    expect(switcher.value).toBe("tree");
    await userEvent.click(switcher.shadowRoot!.querySelector("button")!);
    await vi.waitFor(() =>
      expect(table.shadowRoot!.querySelector('tr[data-row-key="folder:c1"]')).toBeNull(),
    );
    expect(
      replace.mock.calls.some(([, , url]) => new URL(String(url), before).pathname === "/products"),
    ).toBe(true);
  });

  /** Lets a closing native dialog hand focus back, which it does a task after it closes. */
  async function afterDialogCloses(el: ProductsScreen): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await el.updateComplete;
  }

  it("opens the product editor, with no category, from the All products menu", async () => {
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
      api: stubApi(),
    });
    await flush(el);
    (await productTable(el))
      .shadowRoot!.querySelector<HTMLElement>('[data-test="add-product-root"]')!
      .click();
    await el.updateComplete;
    expect(editor(el).open).toBe(true);
    expect(editor(el).value).toBeNull();
    expect(editor(el).newCategoryId).toBeNull();
  });

  it("files a new product in the category whose menu added it, and in none for a category that is gone", async () => {
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
      api: stubApi(),
    });
    await flush(el);
    emit(list(el), "add-product", { categoryId: "c1" });
    await el.updateComplete;
    expect(editor(el).newCategoryId).toBe("c1");
    emit(editor(el), "wt-cancel", {});
    await el.updateComplete;
    emit(list(el), "add-product", { categoryId: "gone" });
    await el.updateComplete;
    expect(editor(el).newCategoryId).toBeNull();
  });

  it("keeps every menu's Add product disabled until the units have loaded", async () => {
    const api = stubApi({ listUnits: vi.fn().mockResolvedValue([]) });
    Object.assign(api, { liveData: new LiveData() });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    const item = async () =>
      (await productTable(el)).shadowRoot!.querySelector<HTMLElement>(
        '[data-test="add-product-root"]',
      )!;
    expect((await item()).hasAttribute("disabled")).toBe(true);
    vi.mocked(api.listUnits).mockResolvedValue(units);
    api.liveData.invalidate([{ type: "units", id: units[0]!.id }]);
    await vi.waitFor(async () => expect((await item()).hasAttribute("disabled")).toBe(false));
  });

  it("returns focus to the ⋮ of the row whose Add product made a product, once the Add to menus step closes", async () => {
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
      api: stubApi(),
    });
    await flush(el);
    const table = await productTable(el);
    table.shadowRoot!.querySelector<HTMLElement>('[data-test="add-product-root"]')!.click();
    await el.updateComplete;
    emit(editor(el), "wt-submit", { value: value as ProductEditorInput });
    await vi.waitFor(() => expect(step(el).open).toBe(true));
    const closed = dialogClosed(step(el));
    step(el).shadowRoot!.querySelector<HTMLElement>('[data-test="skip"]')!.click();
    await closed;
    await vi.waitFor(() => expect(step(el).open).toBe(false));
    await afterDialogCloses(el);
    expect(table.shadowRoot!.activeElement).toBe(
      table.shadowRoot!.querySelector(`tr[data-row-key="${ROOT_KEY}"] wt-row-actions`),
    );
  });

  it.each([false, true])(
    "returns focus to that row's ⋮ after the product editor is cancelled (resize: %s)",
    async (resize) => {
      if (resize) {
        const viewport = [innerWidth, innerHeight] as const;
        onTestFinished(() => page.viewport(...viewport));
        await page.viewport(1280, 844);
      }
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
        api: stubApi(),
      });
      await flush(el);
      const table = await productTable(el);
      table.shadowRoot!.querySelector<HTMLElement>('[data-test="add-product-c1"]')!.click();
      await el.updateComplete;
      const closed = dialogClosed(editor(el));
      emit(editor(el), "wt-cancel", {});
      await closed;
      await vi.waitFor(() => expect(editor(el).open).toBe(false));
      await afterDialogCloses(el);
      expect(table.shadowRoot!.activeElement).toBe(
        table.shadowRoot!.querySelector('tr[data-row-key="folder:c1"] wt-row-actions'),
      );
      if (resize) {
        await page.viewport(390, 844);
        await vi.waitFor(() => expect(table.hasAttribute("phone-rows")).toBe(true));
        expect(table.shadowRoot!.activeElement).toBe(
          table.shadowRoot!.querySelector('tr[data-row-key="folder:c1"] wt-row-actions'),
        );
      }
    },
  );

  it.each([true, false])(
    "opens the saved dish's category once the new dish matches (%s)",
    async (matches) => {
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
        api: stubApi({
          listProducts: vi
            .fn()
            .mockResolvedValueOnce(products)
            .mockResolvedValue([
              ...products,
              { ...products[0]!, id: "new", name: "Toast", available: matches },
            ]),
        }),
      });
      await flush(el);
      const table = await productTable(el);
      const search = list(el).shadowRoot!.querySelector('[name="menu-search"]')!;
      expect(table.isExpanded("folder:c1")).toBe(false);
      onTestFinished(() => sessionStorage.removeItem("waitron.products.table"));
      table.chooseFilter("available", ["yes"]);
      await table.updateComplete;
      table
        .shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="folder:c1"] .row-activate')!
        .click();
      await table.updateComplete;
      if (matches) emit(search, "wt-change", { value: "Toast" });
      emit(list(el), "add-product", { categoryId: "c1" });
      await el.updateComplete;
      emit(editor(el), "wt-submit", { value: value as ProductEditorInput });
      const shown = () => table.shadowRoot!.querySelector('tr[data-row-key="new"]');
      if (matches) {
        await vi.waitFor(() => expect(shown()).not.toBeNull());
        emit(search, "wt-change", { value: "" });
        await productTable(el);
        expect(shown()).not.toBeNull();
        table.chooseFilter("available", []);
      } else {
        const notice = () =>
          list(el).shadowRoot!.querySelector('[data-test="product-saved-hidden"]');
        await vi.waitFor(() => expect(notice()?.textContent).toContain("Toast"));
        expect(table.isExpanded("folder:c1")).toBe(false);
        notice()!.querySelector<HTMLElement>("wt-button")!.click();
      }
      await vi.waitFor(() => expect(shown()).not.toBeNull());
    },
  );

  it.each(["Clear", "refresh"])(
    "dismisses a hidden save and shows the product after %s",
    async (action) => {
      const rename = { ...value, name: "Toast" };
      const api = stubApi({
        updateProductEditor: vi.fn().mockResolvedValue(rename),
        listProducts: vi
          .fn()
          .mockResolvedValueOnce(products)
          .mockResolvedValue([{ ...products[0]!, name: rename.name }]),
      });
      const liveData = new LiveData();
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
        api: Object.assign(api, { liveData }),
      });
      await flush(el);
      const search =
        list(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
          '[name="menu-search"]',
        )!;
      const table = await productTable(el);
      onTestFinished(() => sessionStorage.removeItem("waitron.products.table"));
      emit(search, "wt-change", { value: "Croquettes" });
      table.chooseFilter("available", ["yes"]);
      emit(list(el), "edit-product", { productId: "p1" });
      await flush(el);
      emit(editor(el), "wt-submit", { value: rename });
      const notice = () => list(el).shadowRoot!.querySelector('[data-test="product-saved-hidden"]');
      await vi.waitFor(() => expect(notice()?.textContent).toContain("Toast"));
      expect(editor(el).open).toBe(false);
      expect(table.shadowRoot!.querySelector('tr[data-row-key="p1"]')).toBeNull();
      expect(
        page.getByRole("button", { name: t("product.clear_search_filters") }).elements(),
      ).toHaveLength(1);
      if (action === "refresh") {
        vi.mocked(api.listProducts).mockResolvedValue([{ ...products[0]!, name: "Toast plate" }]);
        liveData.invalidate([{ type: "products" }]);
        await vi.waitFor(() => expect(list(el).products[0]?.name).toBe("Toast plate"));
        await vi.waitFor(() => expect(notice()?.textContent).toContain("Toast plate"));
        vi.mocked(api.listProducts).mockResolvedValue(products);
        liveData.invalidate([{ type: "products" }]);
        await vi.waitFor(() =>
          expect(table.shadowRoot!.querySelector('tr[data-row-key="p1"]')).not.toBeNull(),
        );
        await vi.waitFor(() => expect(notice()).toBeNull());
        return;
      }
      notice()!.querySelector<HTMLElement>("wt-button")!.click();
      await vi.waitFor(() => expect(notice()).toBeNull());
      expect(search.value).toBe("");
      expect(table.filterValues("available")).toEqual([]);
      await vi.waitFor(() =>
        expect(table.shadowRoot!.querySelector('tr[data-row-key="p1"]')).not.toBeNull(),
      );
    },
  );

  async function saveMessage(el: ProductsScreen) {
    await editor(el).updateComplete;
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
    return formMessageOf(editor(el).shadowRoot!.querySelector("wt-form-actions")!);
  }

  it("loads the aggregate on edit and keeps the editor open after a failed save", async () => {
    const api = stubApi({
      updateProductEditor: vi.fn().mockRejectedValue({ code: "product.invalid" }),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    expect(api.getProductEditor).toHaveBeenCalledWith("p1");
    expect(editor(el).value).toEqual(value);
    emit(editor(el), "wt-submit", { value });
    await flush(el);
    expect(editor(el).open).toBe(true);
    expect((await saveMessage(el))?.textContent).toBeTruthy();
  });

  it("offers the venue's courses and saves the course inside the product write", async () => {
    const api = stubApi({
      listCourses: vi.fn().mockResolvedValue([
        {
          id: "k1",
          name: "Starters",
          displayOrder: 0,
          active: true,
          inUse: false,
        },
      ]),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    expect(editor(el).courses.map(({ id, name }) => ({ id, name }))).toEqual([
      { id: "k1", name: "Starters" },
    ]);
    const routed: ProductEditorInput = { ...value, courseId: "k1" };
    emit(editor(el), "wt-submit", { value: routed });
    await flush(el);
    // The course travels in the same product write.
    expect(api.updateProductEditor).toHaveBeenCalledExactlyOnceWith("p1", routed);
    expect(api.createProductEditor).not.toHaveBeenCalled();
  });

  it("sends the save body without untouched availability, keeping the complete editor value", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    const body: ProductSaveBody = { ...value };
    delete body.available;
    const closed = dialogClosed(editor(el).shadowRoot!.querySelector("wt-modal")!);
    emit(editor(el), "wt-submit", { value, body });
    await closed;
    await el.updateComplete;
    expect(api.updateProductEditor).toHaveBeenCalledExactlyOnceWith("p1", body);
    expect(editor(el).open).toBe(false);
    expect(el.shadowRoot!.querySelector("dashboard-live-declarations-dialog")).toBeNull();
  });

  describe("declaration strip", () => {
    const lunch = { menuId: "lunch", name: "Lunch", live: true, queued: [] };
    const dinner = { ...lunch, menuId: "dinner", name: "Dinner" };
    async function open(menus = [lunch]) {
      const read = vi.fn().mockResolvedValue({ ...value, declarationMenus: menus });
      const api = stubApi({ getProductEditor: read });
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(list(el), "edit-product", { productId: "p1" });
      await expect.poll(() => editor(el).open).toBe(true);
      return { el, api, read, root: editor(el).shadowRoot! };
    }
    const update = () => page.getByRole("button", { name: "Update now" });

    it("names only live menus and disables Update now only for unsaved declarations", async () => {
      const { root } = await open([lunch, dinner, { ...lunch, name: "Later", live: false }]);
      expect(root.querySelector("wt-banner")?.textContent?.trim()).toBe(
        "The live menus Lunch and Dinner still show the old allergens and diets.",
      );
      emit(root.querySelector('[name="name"]')!, "wt-change", { value: "Draft" });
      await expect.element(update()).toBeEnabled();
      const picker = root.querySelector("dashboard-product-nutrition-picker")!;
      emit(picker, "wt-nutrition-change", { field: "dietaryDeclarations", value: [] });
      await expect.element(update()).toBeDisabled();
      emit(picker, "wt-nutrition-change", { field: "dietaryDeclarations", value: ["vegetarian"] });
      await expect.element(update()).toBeEnabled();
      emit(picker, "wt-nutrition-change", { field: "allergens", value: null });
      await expect.element(update()).toBeDisabled();
    });

    it("keeps focus on Update now while refreshing and after Not now", async () => {
      const { read } = await open();
      const pending = deferred<void>();
      read.mockImplementationOnce(async () => {
        await pending.promise;
        return { ...value, declarationMenus: [lunch] };
      });
      await update().click();
      const button = update().element();
      expect.soft(button.matches(":focus")).toBe(true);
      expect.soft(button.getAttribute("aria-busy")).toBe("true");
      pending.resolve();
      await page.getByRole("button", { name: "Not now" }).click();
      await expect.poll(() => update().element().matches(":focus"), { timeout: 2000 }).toBe(true);
    });

    it("keeps a rejected name marked when refreshing the menus", async () => {
      const { el, api, read, root } = await open();
      vi.mocked(api.updateProductEditor).mockRejectedValueOnce({
        code: "product.name_taken",
        params: { field: "name", name: value.name },
        status: 409,
      });
      emit(editor(el), "wt-submit", { value });
      await flush(el);
      const rejected = editor(el).fieldErrors.name;
      expect(rejected).toBeTruthy();
      await update().click();
      await page.getByRole("button", { name: "Not now" }).click();
      expect(editor(el).fieldErrors.name).toBe(rejected);
      const name = root.querySelector("wt-input[name=name]") as HTMLElement & { error: string };
      expect(name.error).toBe(rejected);
      emit(name, "wt-change", { value: "A new name" });
      await editor(el).updateComplete;
      expect(name.error).toBe("");
      read.mockRejectedValueOnce({ code: "connection.failed" });
      await update().click();
      await expect
        .element(page.getByText("This browser could not connect to Waitron."))
        .toBeVisible();
      expect.soft(name.error).toBe("");
      expect(update().element().matches(":focus")).toBe(true);
    });

    it("shows failed Save and menu read messages on separate lines", async () => {
      const { el, api, read } = await open();
      vi.mocked(api.updateProductEditor).mockRejectedValueOnce({ code: "connection.failed" });
      emit(editor(el), "wt-submit", { value });
      await flush(el);
      const lines = () =>
        Array.from(page.getByRole("alert").elements(), (line) => line.textContent!.trim());
      expect(lines()).toEqual([codeMessage("connection.failed")]);
      read.mockRejectedValueOnce({ code: "menu.reset_required" });
      await update().click();
      await flush(el);
      expect(lines()).toEqual([
        codeMessage("connection.failed"),
        codeMessage("menu.reset_required"),
      ]);
    });

    it("keeps the count on a failed read and removes it when only a schedule differs", async () => {
      const { read, root } = await open([lunch, dinner, { ...lunch, menuId: "tea", name: "Tea" }]);
      expect(root.querySelector("wt-banner")?.textContent?.trim()).toBe(
        "3 live menus still show the old allergens and diets.",
      );
      read.mockRejectedValueOnce({ code: "connection.failed" });
      await update().click();
      await expect
        .element(page.getByText("This browser could not connect to Waitron."))
        .toBeVisible();
      expect(update().element().matches(":focus")).toBe(true);
      read.mockResolvedValueOnce({ ...value, declarationMenus: [{ ...lunch, live: false }] });
      await update().click();
      await expect.poll(() => root.querySelector("wt-banner")).toBeNull();
      expect(root.activeElement).toBe(root.querySelector("[name=name]"));
      expect(
        page.getByRole("dialog", { name: "Update the live menus now?" }).elements(),
      ).toHaveLength(0);
    });
  });

  it("asks about every affected live menu when the saved product list fails to refresh", async () => {
    const api = stubApi({
      listProducts: vi
        .fn()
        .mockResolvedValueOnce(products)
        .mockRejectedValue({ code: "connection.failed" }),
      updateProductEditor: vi.fn().mockResolvedValue({
        ...value,
        declarationMenus: [
          { menuId: "lunch", name: "Lunch service", live: true, queued: [] },
          { menuId: "dinner", name: "Dinner service", live: true, queued: [] },
        ],
      }),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await expect.poll(() => editor(el).open).toBe(true);
    const closed = dialogClosed(editor(el).shadowRoot!.querySelector("wt-modal")!);
    emit(editor(el), "wt-submit", { value });
    await closed;

    const question = page.getByRole("dialog", { name: "Update the live menus now?" });
    await expect.element(question).toBeVisible();
    await expect
      .element(
        page.getByText(
          "These live menus still show the old allergens and diets: Lunch service and Dinner service.",
        ),
      )
      .toBeVisible();
    await expect
      .poll(async () =>
        (await productTable(el))
          .shadowRoot!.querySelector('[data-stage="unreachable"] [role=alert]')
          ?.textContent?.trim(),
      )
      .toBe("Can't reach the box.");
  });

  it("loads both kinds of modifier list and hands them to the product editor", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    expect(api.listExtraLists).toHaveBeenCalled();
    expect(api.listOptionLists).toHaveBeenCalled();
    expect(editor(el).extraLists).toEqual(extraLists);
    expect(editor(el).optionLists).toEqual(optionLists);
  });

  // The products list names each attached list too, and it is this screen that holds the loaded sets;
  // without them its Modifiers column can only print the missing-choice placeholder.
  it("hands both kinds of modifier list to the products list as well", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    expect(list(el).extraLists).toEqual(extraLists);
    expect(list(el).optionLists).toEqual(optionLists);
  });

  it("creates a missing topping by its search name without losing the product draft", async () => {
    const cheese = {
      ...products[0]!,
      id: "cheese",
      name: "Cheese",
      unitPrice: "0.00",
      variants: [],
      unit: null,
      unitId: null,
    };
    const api = stubApi({
      listProducts: vi.fn().mockResolvedValueOnce([]).mockResolvedValue([cheese]),
      createProductEditor: vi
        .fn()
        .mockResolvedValueOnce({ ...value, ...cheese })
        .mockResolvedValue({ ...value, id: "burger" }),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "add-product", { categoryId: null });
    await flush(el);
    const fillName = async (target: HTMLElement, name: string) => {
      const field = target.shadowRoot!.querySelector('[name="name"]')!;
      await userEvent.fill(field.shadowRoot!.querySelector("input")!, name);
    };
    const save = (target: HTMLElement) =>
      target.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]')!.click();
    await fillName(editor(el), "Burger");
    emit(editor(el), "wt-create-related", { kind: "extras" });
    await flush(el);
    const form = el.shadowRoot!.querySelector("dashboard-extra-list-form")!;
    await fillName(form, "Toppings");
    expect(form.products).toEqual([]);
    const picker = form.shadowRoot!.querySelector('[name="add-product"]')!;
    await userEvent.click(picker.shadowRoot!.querySelector("button")!);
    await userEvent.type(picker.shadowRoot!.querySelector<HTMLInputElement>(".search")!, "Cheese");
    const action = page.getByRole("option", { name: /Cheese/ });
    expect(action.query()?.textContent).toContain(
      t("extras.new_product_named").replace("{name}", "Cheese"),
    );
    await userEvent.click(action);
    const nested = () => form.shadowRoot!.querySelector<ProductEditor>("dashboard-product-editor")!;
    await vi.waitFor(() => expect(nested()?.open).toBe(true));
    expect(nested().currentValue.name).toBe("Cheese");
    expect(nested().shadowRoot!.querySelector('[data-test="save"]')!.hasAttribute("disabled")).toBe(
      false,
    );
    emit(nested(), "wt-create-related", { kind: "unit" });
    await form.updateComplete;
    const unit = form.shadowRoot!.querySelector("dashboard-unit-form")!;
    await vi.waitFor(() => expect(unit.open).toBe(true));
    unit.shadowRoot!.querySelector<HTMLElement>('[slot="cancel"]')!.click();
    await vi.waitFor(() => expect(unit.open).toBe(false));
    expect(form.open).toBe(true);
    expect(nested().currentValue.name).toBe("Cheese");
    save(nested());
    expect(api.createProductEditor).toHaveBeenCalledOnce();
    await vi.waitFor(() =>
      expect(form.shadowRoot!.querySelector("tbody")?.textContent).toContain("Cheese"),
    );
    expect(list(el).products).toEqual([cheese]);
    save(form);
    await vi.waitFor(() =>
      expect(editor(el).currentValue.modifiers).toEqual([{ kind: "extras", id: "ex-new" }]),
    );
    expect(api.createExtraList).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        name: "Toppings",
        items: [expect.objectContaining({ productId: "cheese" })],
      }),
    );
    save(editor(el));
    await vi.waitFor(() =>
      expect(api.createProductEditor).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          name: "Burger",
          modifiers: [{ kind: "extras", id: "ex-new" }],
        }),
      ),
    );
  });

  it("creates an extras list from inside the product editor and attaches it", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    emit(editor(el), "wt-create-related", { kind: "extras" });
    await el.updateComplete;
    const form = el.shadowRoot!.querySelector("dashboard-extra-list-form")!;
    expect(form.open).toBe(true);
    // The extras form offers this screen's products; it neither loads nor filters them itself.
    expect(form.products).toEqual(products);
    emit(form, "wt-submit", { value: extraInput });
    await flush(el);
    expect(api.createExtraList).toHaveBeenCalledWith(extraInput);
    expect(form.open).toBe(false);
    expect(editor(el).currentValue.modifiers).toEqual([
      { kind: "options", id: "opt-list-1" },
      { kind: "extras", id: "ex-new" },
    ]);
    // The list the editor offers has to gain the new one, or it is invisible to the next product.
    expect(api.listExtraLists).toHaveBeenCalledTimes(2);
  });

  it("creates an options list from inside the product editor and attaches it", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    emit(editor(el), "wt-create-related", { kind: "options" });
    await el.updateComplete;
    const form = el.shadowRoot!.querySelector("dashboard-option-list-form")!;
    expect(form.open).toBe(true);
    emit(form, "wt-submit", { value: optionInput, body: optionInput });
    await flush(el);
    expect(api.createOptionList).toHaveBeenCalledWith(optionInput);
    expect(form.open).toBe(false);
    expect(editor(el).currentValue.modifiers).toEqual([
      { kind: "options", id: "opt-list-1" },
      { kind: "options", id: "opt-new" },
    ]);
    expect(api.listOptionLists).toHaveBeenCalledTimes(2);
  });

  it("keeps a typed name and price, and the attached list, when its attached list's row opens the list editor", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    const product = editor(el);
    await userEvent.fill(
      product.shadowRoot!.querySelector('[name="name"]')!.shadowRoot!.querySelector("input")!,
      "Fried croquettes",
    );
    await userEvent.fill(
      product.shadowRoot!.querySelector('[name="unit-price"]')!.shadowRoot!.querySelector("input")!,
      "9.75",
    );
    await product.updateComplete;
    const unsaved = () => {
      const { name, unitPrice, modifiers } = product.currentValue;
      return { name, unitPrice, modifiers };
    };
    const expected = {
      name: "Fried croquettes",
      unitPrice: "9.75",
      modifiers: [{ kind: "options", id: "opt-list-1" }],
    };
    expect(unsaved()).toEqual(expected);
    const form = el.shadowRoot!.querySelector("dashboard-option-list-form")!;
    const openFromRow = async () => {
      await userEvent.click(
        product.shadowRoot!.querySelector<HTMLElement>(
          '[data-test="open-modifier-options:opt-list-1"]',
        )!,
      );
      await el.updateComplete;
      expect(form.open).toBe(true);
      expect(form.value).toEqual(optionLists[0]);
    };

    await openFromRow();
    emit(form, "wt-cancel", {});
    await flush(el);
    expect(form.open).toBe(false);
    expect(product.open).toBe(true);
    expect(unsaved()).toEqual(expected);

    await openFromRow();
    const closeSaved = vi.spyOn(form, "closeSaved");
    const value = {
      ...optionInput,
      labels: [
        { id: "rare", name: "Rare", customerName: null, kitchenName: null, available: true },
      ],
    };
    const body = {
      ...value,
      labels: value.labels.map(({ id, name, customerName, kitchenName }) => ({
        id,
        name,
        customerName,
        kitchenName,
      })),
    };
    emit(form, "wt-submit", { value, body });
    await flush(el);
    expect(api.updateOptionList).toHaveBeenCalledWith("opt-list-1", body);
    expect(closeSaved).toHaveBeenCalledWith(value);
    expect(form.open).toBe(false);
    expect(product.open).toBe(true);
    expect(unsaved()).toEqual(expected);
  });

  describe("focus after the list editor opened from an attached row closes", () => {
    // p1 carries only the options list, so the extras cases serve it an extras list instead.
    const kinds = {
      options: {
        key: "options:opt-list-1",
        form: "dashboard-option-list-form",
        input: optionInput,
        update: "updateOptionList",
        id: "opt-list-1",
      },
      extras: {
        key: "extras:ex-1",
        form: "dashboard-extra-list-form",
        input: extraInput,
        update: "updateExtraList",
        id: "ex-1",
      },
    } as const;
    type Kind = keyof typeof kinds;
    const apiFor = (kind: Kind): DashboardApi =>
      kind === "options"
        ? stubApi()
        : stubApi({
            getProductEditor: vi
              .fn()
              .mockResolvedValue({ ...value, modifiers: [{ kind: "extras", id: "ex-1" }] }),
          });
    async function openProduct(api: DashboardApi, kind: Kind) {
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(list(el), "edit-product", { productId: "p1" });
      await flush(el);
      const form = el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>(kinds[kind].form)!;
      const row = editor(el).shadowRoot!.querySelector<HTMLElement>(
        `[data-test=attached-modifier][data-modifier="${kinds[kind].key}"]`,
      )!;
      return { el, form, row };
    }
    const activator = (row: HTMLElement) =>
      row.querySelector<HTMLElement>(`[data-test="open-modifier-${row.dataset.modifier}"]`)!;
    const closes = (kind: Kind) => [
      (form: HTMLElement) => emit(form, "wt-cancel", {}),
      (form: HTMLElement) =>
        emit(form, "wt-submit", { value: kinds[kind].input, body: kinds[kind].input }),
    ];

    // The click case focuses the name field and calls `click()`, which leaves focus there, so only
    // the screen's own hand-back can put focus on the row.
    describe.each(["options", "extras"] as const)("an attached %s list", (kind) => {
      it.each([
        [
          "Enter on the row",
          async (row: HTMLElement) => {
            activator(row).focus();
            await userEvent.keyboard("{Enter}");
          },
        ],
        [
          "a click that leaves focus where it was",
          async (row: HTMLElement, el: ProductsScreen) => {
            editor(el).shadowRoot!.querySelector<HTMLElement>('[name="name"]')!.focus();
            activator(row).click();
          },
        ],
      ])(
        "goes back to the row after Cancel and after a save, when %s opened it",
        async (_, open) => {
          const api = apiFor(kind);
          const { el, form, row } = await openProduct(api, kind);
          for (const close of closes(kind)) {
            await open(row, el);
            await el.updateComplete;
            expect(form.open).toBe(true);
            close(form);
            await flush(el);
            await afterDialogCloses(el);
            expect(form.open).toBe(false);
            expect(editor(el).shadowRoot!.activeElement).toBe(activator(row));
          }
          expect(api[kinds[kind].update]).toHaveBeenCalledWith(kinds[kind].id, kinds[kind].input);
        },
      );
    });

    it("opens a saved attached option in place and links to the Options library", async () => {
      const label = {
        id: "rare",
        name: "Rare",
        kitchenName: "RAR",
        customerName: { es: "Poco hecho" },
        available: true,
      };
      const api = stubApi({
        listOptionLists: vi.fn().mockResolvedValue([{ ...optionLists[0], labels: [label] }]),
      });
      const { el, form, row } = await openProduct(api, "options");
      activator(row).click();
      await el.updateComplete;
      await expect.poll(() => form.open).toBe(true);
      const address = location.pathname;
      const link = form.shadowRoot!.querySelector<HTMLAnchorElement>('a[data-test="open-label-0"]');
      expect(link?.getAttribute("href")).toBe("/options/list/opt-list-1/edit-option/rare");
      link!.click();
      const child = form.shadowRoot!.querySelector("dashboard-option-label-form")!;
      await expect.poll(() => child.value?.id).toBe("rare");
      expect(location.pathname).toBe(address);
      expect(editor(el).open).toBe(true);
    });

    it("goes back to the row's menu after Cancel and after a save, when the menu's Edit opened it", async () => {
      const api = apiFor("options");
      const { el, form, row } = await openProduct(api, "options");
      const menu = row.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
        "wt-row-actions",
      )!;
      for (const close of closes("options")) {
        await userEvent.click(menu.shadowRoot!.querySelector<HTMLElement>("button")!);
        await menu.updateComplete;
        await userEvent.click(
          row.querySelector<HTMLElement>('[data-test="edit-modifier-options:opt-list-1"]')!,
        );
        await el.updateComplete;
        expect(form.open).toBe(true);
        close(form);
        await flush(el);
        await afterDialogCloses(el);
        expect(form.open).toBe(false);
        expect(editor(el).shadowRoot!.activeElement).toBe(menu);
      }
      expect(api.updateOptionList).toHaveBeenCalledWith("opt-list-1", optionInput);
    });

    it("goes to the Modifiers control after a new list's form is cancelled, though a row opened one before", async () => {
      const { el, form, row } = await openProduct(stubApi(), "options");
      activator(row).focus();
      await userEvent.keyboard("{Enter}");
      await el.updateComplete;
      emit(form, "wt-cancel", {});
      await flush(el);
      await afterDialogCloses(el);
      const combobox = editor(el).shadowRoot!.querySelector<HTMLElement>(
        "[data-test=add-modifier]",
      )!;
      combobox.focus();
      emit(combobox, "wt-change", { value: "create-options" });
      await el.updateComplete;
      expect(form.open).toBe(true);
      emit(form, "wt-cancel", {});
      await flush(el);
      await afterDialogCloses(el);
      expect(editor(el).shadowRoot!.activeElement).toBe(combobox);
    });

    it.each([
      [
        "its Cancel",
        (form: HTMLElement) =>
          form.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click(),
      ],
      [
        "Escape",
        async (form: HTMLElement) => {
          const closed = dialogClosed(form.shadowRoot!.querySelector("wt-modal")!);
          await userEvent.keyboard("{Escape}");
          await closed;
        },
      ],
    ])(
      "goes back to the row after %s closes the list's form, even when the editor draws the row enabled again only after the form has shut",
      async (_, close) => {
        const { el, form, row } = await openProduct(apiFor("options"), "options");
        activator(row).focus();
        await userEvent.keyboard("{Enter}");
        await el.updateComplete;
        expect(form.open).toBe(true);
        const product = editor(el) as ProductEditor & { scheduleUpdate(): Promise<unknown> | void };
        await product.updateComplete;
        const scheduleUpdate = product.scheduleUpdate;
        let release!: () => void;
        const held = new Promise<void>((resolve) => (release = resolve));
        product.scheduleUpdate = async function (this: typeof product) {
          await held;
          return scheduleUpdate.call(this);
        };
        try {
          await close(form);
          await vi.waitFor(() => expect(form.open).toBe(false));
          await flush(el);
          await afterDialogCloses(el);
          const opener = row.querySelector<HTMLAnchorElement>(".row-activate")!;
          expect(opener.getAttribute("aria-disabled")).toBe("true");
          release();
          await vi.waitFor(() => expect(product.shadowRoot!.activeElement).toBe(opener));
        } finally {
          release();
          product.scheduleUpdate = scheduleUpdate;
        }
      },
    );
  });

  it("edits an attached list of either kind through its own nested form", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    emit(editor(el), "wt-edit-related", { kind: "options", id: "opt-list-1" });
    await el.updateComplete;
    const options = el.shadowRoot!.querySelector("dashboard-option-list-form")!;
    expect(options.open).toBe(true);
    expect(options.value).toEqual(optionLists[0]);
    emit(options, "wt-submit", { value: optionInput, body: optionInput });
    await flush(el);
    expect(api.updateOptionList).toHaveBeenCalledWith("opt-list-1", optionInput);
    expect(api.createOptionList).not.toHaveBeenCalled();
    emit(editor(el), "wt-edit-related", { kind: "extras", id: "ex-1" });
    await el.updateComplete;
    const extras = el.shadowRoot!.querySelector("dashboard-extra-list-form")!;
    expect(extras.open).toBe(true);
    expect(extras.value).toEqual(extraLists[0]);
    emit(extras, "wt-submit", { value: extraInput });
    await flush(el);
    expect(api.updateExtraList).toHaveBeenCalledWith("ex-1", extraInput);
    expect(api.createExtraList).not.toHaveBeenCalled();
    // Editing a list attached to the product changes the list, never what the product carries.
    expect(editor(el).currentValue.modifiers).toEqual([{ kind: "options", id: "opt-list-1" }]);
  });

  // Both nested forms show a refused save themselves, keyed by the field path the server named —
  // the same wiring the Extras and Options pages give them. Without it the form stays open saying nothing.
  it("gives a refused nested list write back to the form that sent it", async () => {
    const refusal = {
      code: "extras.translation_required",
      params: { field: "customerName", language: "es" },
      status: 400,
    };
    const api = stubApi({
      createExtraList: vi.fn().mockRejectedValue(refusal),
      createOptionList: vi.fn().mockRejectedValue({ ...refusal, code: "options.invalid" }),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    emit(editor(el), "wt-create-related", { kind: "extras" });
    await el.updateComplete;
    const extras = el.shadowRoot!.querySelector("dashboard-extra-list-form")!;
    emit(extras, "wt-submit", { value: extraInput });
    await flush(el);
    expect(extras.open).toBe(true);
    expect(extras.fieldErrors).toEqual({
      customerName: codeMessage("extras.translation_required"),
    });
    // Nothing was attached and nothing was said behind the modal.
    expect(editor(el).currentValue.modifiers).toEqual([{ kind: "options", id: "opt-list-1" }]);
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();

    emit(extras, "wt-cancel", {});
    await flush(el);
    // A refusal belongs to the form that earned it: reopening a form must not inherit the last one.
    expect([extras.open, extras.fieldErrors, editor(el).childOpen]).toEqual([false, {}, false]);
    emit(editor(el), "wt-create-related", { kind: "options" });
    await el.updateComplete;
    const options = el.shadowRoot!.querySelector("dashboard-option-list-form")!;
    expect([options.open, options.fieldErrors, editor(el).childOpen]).toEqual([true, {}, true]);
    emit(options, "wt-submit", { value: optionInput, body: optionInput });
    await flush(el);
    expect([options.open, options.fieldErrors]).toEqual([
      true,
      { customerName: codeMessage("options.invalid") },
    ]);
  });

  it("gives a refusal to offer a product with Active variants back to the nested extras form, by item", async () => {
    const api = stubApi({
      createExtraList: vi.fn().mockRejectedValue({
        code: "extras.product_has_variants",
        params: { field: "items.0.productId", productId: "p1" },
        status: 400,
      }),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    emit(editor(el), "wt-create-related", { kind: "extras" });
    await el.updateComplete;
    const extras = el.shadowRoot!.querySelector("dashboard-extra-list-form")!;
    emit(extras, "wt-submit", { value: { ...extraInput, items: [{ productId: "p1" }] } });
    await flush(el);
    expect(extras.open).toBe(true);
    expect(extras.fieldErrors).toEqual({
      "items.0.productId": codeMessage("extras.product_has_variants"),
    });
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  });

  it("ignores a closed form's second cancel, which by then belongs to another form", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    emit(editor(el), "wt-create-related", { kind: "extras" });
    await el.updateComplete;
    const extras = el.shadowRoot!.querySelector("dashboard-extra-list-form")!;
    emit(extras, "wt-cancel", {});
    await flush(el);
    emit(editor(el), "wt-create-related", { kind: "options" });
    await el.updateComplete;
    const options = el.shadowRoot!.querySelector("dashboard-option-list-form")!;
    expect(options.open).toBe(true);
    emit(extras, "wt-cancel", {});
    await flush(el);
    expect([options.open, extras.open, editor(el).childOpen]).toEqual([true, false, true]);
  });

  async function openNested(api: DashboardApi, kind: ProductChildKind): Promise<ProductsScreen> {
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    emit(editor(el), "wt-create-related", { kind });
    await el.updateComplete;
    return el;
  }
  async function submitNested(el: ProductsScreen, form: LitElement, value: unknown): Promise<void> {
    emit(form, "wt-submit", { value });
    await flush(el);
    await form.updateComplete;
  }
  /** A form's one message about a failed submission, or "" when it shows none. */
  async function bottomOf(form: Element): Promise<string> {
    const actions = form.shadowRoot!.querySelector("wt-form-actions")!;
    return (await formMessageOf(actions))?.textContent?.trim() ?? "";
  }
  const errorBeside = (form: Element, selector: string): string =>
    form.shadowRoot!.querySelector<HTMLElement & { error: string }>(selector)!.error;

  // The unit form keys its errors by its OWN field names, not by the path a refusal carries.
  it("gives a refused nested unit create back to the unit form, beside the field it concerns", async () => {
    const api = stubApi({
      createUnit: vi
        .fn()
        .mockRejectedValueOnce({ code: "unit.precision_invalid", params: {}, status: 400 })
        .mockRejectedValueOnce({
          code: "unit.translation_required",
          params: { field: "abbreviation", language: "es" },
          status: 400,
        }),
    });
    const el = await openNested(api, "unit");
    const form = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    await submitNested(el, form, {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      name: { es: "portion" },
      abbreviation: { es: "ra" },
      precision: 2,
    });
    expect(form.open).toBe(true);
    expect(errorBeside(form, "wt-combobox[name=precision]")).toBe(
      codeMessage("unit.precision_invalid"),
    );
    expect(await bottomOf(form)).toBe("");
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();

    await submitNested(el, form, {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      name: { es: "portion" },
      abbreviation: {},
      precision: 2,
    });
    expect(errorBeside(form, "[data-test=abbreviation-es]")).toBe(
      codeMessage("unit.translation_required"),
    );
    expect(errorBeside(form, "[data-test=name-es]")).toBe("");
    expect(errorBeside(form, "wt-combobox[name=precision]")).toBe("");
    expect(await bottomOf(form)).toBe("");
  });

  it("leaves a nested form's Save working on a refusal beside a field, which stays gone once that field changes", async () => {
    const api = stubApi({
      createUnit: vi
        .fn()
        .mockRejectedValueOnce({ code: "unit.precision_invalid", params: {}, status: 400 }),
    });
    const el = await openNested(api, "unit");
    const form = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    await form.updateComplete;
    emit(form.shadowRoot!.querySelector("[data-test=staffName]")!, "wt-change", {
      value: "Staff unit",
    });
    emit(form.shadowRoot!.querySelector("[data-test=staffAbbreviation]")!, "wt-change", {
      value: "su",
    });
    emit(form.shadowRoot!.querySelector("[data-test=name-es]")!, "wt-change", { value: "portion" });
    emit(form.shadowRoot!.querySelector("[data-test=abbreviation-es]")!, "wt-change", {
      value: "ra",
    });
    await chooseOption(form.shadowRoot!.querySelector("wt-combobox[name=precision]")!, "2");
    await form.updateComplete;
    const save =
      form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=submit]")!;
    save.click();
    await flush(el);
    await form.updateComplete;
    expect(api.createUnit).toHaveBeenCalledWith({
      staffName: "Staff unit",
      staffAbbreviation: "su",
      name: { es: "portion" },
      abbreviation: { es: "ra" },
      precision: 2,
      measure: false,
    });
    expect(errorBeside(form, "wt-combobox[name=precision]")).not.toBe("");
    expect(save.disabled).toBe(false);

    await chooseOption(form.shadowRoot!.querySelector("wt-combobox[name=precision]")!, "1");
    await form.updateComplete;
    expect(errorBeside(form, "wt-combobox[name=precision]")).toBe("");
    // The screen redrawing for its own reasons does not bring the dismissed refusal back.
    el.requestUpdate();
    await el.updateComplete;
    await form.updateComplete;
    expect(errorBeside(form, "wt-combobox[name=precision]")).toBe("");
  });

  it("still says a nested unit refusal that names no field of the form, in its bottom message", async () => {
    const api = stubApi({
      createUnit: vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
    });
    const el = await openNested(api, "unit");
    const unitForm = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    await submitNested(el, unitForm, {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      name: { es: "portion" },
      abbreviation: { es: "ra" },
      precision: 2,
    });
    expect(unitForm.open).toBe(true);
    expect(await bottomOf(unitForm)).toBe(codeMessage("server.internal"));
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  });

  it("ignores a closed unit form's second cancel once the extras form is open", async () => {
    const el = await openNested(stubApi(), "unit");
    const unitForm = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    emit(unitForm, "wt-cancel", {});
    await flush(el);
    emit(editor(el), "wt-create-related", { kind: "extras" });
    await el.updateComplete;
    const extrasForm = el.shadowRoot!.querySelector("dashboard-extra-list-form")!;
    expect(extrasForm.open).toBe(true);
    emit(unitForm, "wt-cancel", {});
    await flush(el);
    expect([extrasForm.open, unitForm.open, editor(el).childOpen]).toEqual([true, false, true]);
  });

  it("ignores a closed extras form's second cancel once the unit form is open", async () => {
    const el = await openNested(stubApi(), "extras");
    const extrasForm = el.shadowRoot!.querySelector("dashboard-extra-list-form")!;
    emit(extrasForm, "wt-cancel", {});
    await flush(el);
    emit(editor(el), "wt-create-related", { kind: "unit" });
    await el.updateComplete;
    const unitForm = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    expect(unitForm.open).toBe(true);
    emit(extrasForm, "wt-cancel", {});
    await flush(el);
    expect([unitForm.open, extrasForm.open, editor(el).childOpen]).toEqual([true, false, true]);
  });

  // Opened by a real click: opened by a synthetic click with this case run first, one Escape also
  // closed the editor behind it (HeadlessChrome 153; C74).
  it("closes only the unit form when Escape is pressed in it, leaving the product editor open", async () => {
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
      api: stubApi(),
    });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    emit(editor(el).shadowRoot!.querySelector("wt-price-input")!, "wt-unit-click", {});
    await editor(el).updateComplete;
    await userEvent.click(
      editor(el).shadowRoot!.querySelector<HTMLElement>("[data-test=add-unit]")!,
    );
    await el.updateComplete;
    const form = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    expect(form.open).toBe(true);
    let cancels = 0;
    form.addEventListener("wt-cancel", () => cancels++);

    const closed = dialogClosed(form.shadowRoot!.querySelector("wt-modal")!);
    await userEvent.keyboard("{Escape}");
    await closed;
    await vi.waitFor(() => expect(cancels).toBe(1));
    await flush(el);
    await closeReportsDelivered();

    expect(form.open).toBe(false);
    expect(editor(el).open).toBe(true);
    expect(cancels).toBe(1);
  });

  describe("focus after the unit form opened from the unit chooser closes", () => {
    // The name field has focus when the chooser opens, and the chooser's unit dropdown when Add unit
    // is clicked in script, so the dialogs' own return of focus lands on neither target and only
    // the hand-back can. The real click on the chooser's heading comes first because without it one
    // Escape closed the chooser as well as the form.
    async function openUnitForm(el: ProductsScreen) {
      const product = editor(el);
      product.shadowRoot!.querySelector<HTMLElement>('[name="name"]')!.focus();
      emit(product.shadowRoot!.querySelector("wt-price-input")!, "wt-unit-click", {});
      await product.updateComplete;
      const chooser = product.shadowRoot!.querySelector<LitElement>(
        "wt-dialog[data-test=unit-chooser]",
      )!;
      await chooser.updateComplete;
      await userEvent.click(chooser.shadowRoot!.querySelector("h2")!);
      product.shadowRoot!.querySelector<HTMLElement>("wt-combobox[name=unit]")!.focus();
      product.shadowRoot!.querySelector<HTMLElement>("[data-test=add-unit]")!.click();
      await el.updateComplete;
      const form = el.shadowRoot!.querySelector("dashboard-unit-form")!;
      expect(form.open).toBe(true);
      return form;
    }
    async function mountWithProduct(api: DashboardApi) {
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(list(el), "edit-product", { productId: "p1" });
      await flush(el);
      return el;
    }

    it.each([
      [
        "its Cancel",
        (form: HTMLElement) =>
          form.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click(),
      ],
      [
        "Escape",
        async (form: HTMLElement) => {
          const closed = dialogClosed(form.shadowRoot!.querySelector("wt-modal")!);
          await userEvent.keyboard("{Escape}");
          await closed;
        },
      ],
    ])("goes back to Add unit after %s closes it", async (_, close) => {
      const el = await mountWithProduct(stubApi());
      const form = await openUnitForm(el);
      await close(form);
      await vi.waitFor(() => expect(form.open).toBe(false));
      await flush(el);
      await afterDialogCloses(el);
      const product = editor(el);
      expect(
        product.shadowRoot!.querySelector<HTMLElement & { open: boolean }>(
          "wt-dialog[data-test=unit-chooser]",
        )!.open,
      ).toBe(true);
      const addUnit = product.shadowRoot!.querySelector("[data-test=add-unit]");
      expect(addUnit).not.toBeNull();
      expect(product.shadowRoot!.activeElement).toBe(addUnit);
    });

    it.each([
      [
        "its Cancel",
        (form: HTMLElement) =>
          form.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click(),
      ],
      [
        "Escape",
        async (form: HTMLElement) => {
          const closed = dialogClosed(form.shadowRoot!.querySelector("wt-modal")!);
          await userEvent.keyboard("{Escape}");
          await closed;
        },
      ],
    ])(
      "goes back to Add unit after %s closes it, even when the editor draws it enabled again only after the form has shut",
      async (_, close) => {
        const el = await mountWithProduct(stubApi());
        const form = await openUnitForm(el);
        const product = editor(el) as ProductEditor & { scheduleUpdate(): Promise<unknown> | void };
        const scheduleUpdate = product.scheduleUpdate;
        let release!: () => void;
        const held = new Promise<void>((resolve) => (release = resolve));
        product.scheduleUpdate = async function (this: typeof product) {
          await held;
          return scheduleUpdate.call(this);
        };
        try {
          await close(form);
          await vi.waitFor(() => expect(form.open).toBe(false));
          await flush(el);
          await afterDialogCloses(el);
          const addUnit = product.shadowRoot!.querySelector<HTMLElement>("[data-test=add-unit]")!;
          expect(addUnit.hasAttribute("disabled")).toBe(true);
          release();
          await vi.waitFor(() => expect(product.shadowRoot!.activeElement).toBe(addUnit));
        } finally {
          release();
          product.scheduleUpdate = scheduleUpdate;
        }
      },
    );

    it("goes back to the price's unit button, the chooser's opener, after a save closes it and the chooser", async () => {
      const api = stubApi();
      const el = await mountWithProduct(api);
      const form = await openUnitForm(el);
      emit(form, "wt-submit", {
        value: {
          staffName: "Staff unit",
          staffAbbreviation: "su",
          name: { es: "portion" },
          abbreviation: { es: "ra" },
          precision: 2,
        },
      });
      await flush(el);
      await afterDialogCloses(el);
      expect(api.createUnit).toHaveBeenCalledOnce();
      expect(form.open).toBe(false);
      const price = editor(el).shadowRoot!.querySelector("wt-price-input")!;
      expect(editor(el).shadowRoot!.activeElement).toBe(price);
      expect(price.shadowRoot!.activeElement).toBe(price.shadowRoot!.querySelector("button.unit"));
    });
  });

  it("reports a refused attachment inside the editor, not behind it", async () => {
    const api = stubApi({
      updateProductEditor: vi.fn().mockRejectedValue({
        code: "product.invalid",
        params: { field: "modifiers.0.id" },
        status: 400,
      }),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    emit(editor(el), "wt-submit", { value });
    await flush(el);
    expect(editor(el).open).toBe(true);
    expect(editor(el).fieldErrors).toEqual({ modifier: t("editor.field_rejected") });
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  });

  it("opens nested folder Rename from List and discards typing on Back", async () => {
    const before = location.href;
    onTestFinished(() => history.replaceState(null, "", before));
    localStorage.setItem("waitron.products.view", "list");
    history.replaceState(null, "", "/products");
    const address = "/products/rename-folder/child?dev=1#here";
    history.pushState(null, "", address);
    const updateCategory = vi.fn();
    const api = stubApi({
      updateCategory,
      listCategories: vi
        .fn()
        .mockResolvedValue([
          ...categories,
          { id: "child", name: "Soup", parentId: "c1", color: null },
        ]),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    const table = await productTable(el);
    const field = () =>
      table
        .shadowRoot!.querySelector('wt-input[name="category-name"]')
        ?.shadowRoot?.querySelector("input");
    await expect.poll(() => field()?.value).toBe("Soup");
    expect(field()!.selectionStart).toBe(0);
    expect(field()!.selectionEnd).toBe(4);
    expect(localStorage.getItem("waitron.products.view")).toBe("list");
    await userEvent.keyboard("Draft");
    expect(field()!.value).toBe("Draft");
    history.back();
    await expect.poll(field).toBeUndefined();
    expect(location.pathname).toBe("/products");
    history.forward();
    await expect.poll(() => field()?.value).toBe("Soup");
    expect(updateCategory).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    await expect
      .poll(() => location.pathname + location.search + location.hash)
      .toBe("/products?dev=1#here");
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => {
      push.mockRestore();
    });
    table.shadowRoot!.querySelector<HTMLElement>('[data-test="rename-c1"]')!.click();
    await expect.poll(() => location.pathname).toBe("/products/rename-folder/c1");
    expect(push).not.toHaveBeenCalled();
    await userEvent.keyboard("Starters{Enter}");
    await expect.poll(() => location.pathname).toBe("/products");
    expect(updateCategory).toHaveBeenCalledExactlyOnceWith("c1", { name: "Starters" });
  });

  it.each(["Edit", "Add"])(
    "Back after %s during a save leaves folder Rename closed",
    async (action) => {
      const before = location.href;
      onTestFinished(() => history.replaceState(null, "", before));
      history.replaceState(null, "", "/products/rename-folder/c1/category/c1");
      const save = deferred<CategorySummary>();
      const updateCategory = vi.fn().mockReturnValue(save.promise);
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
        api: stubApi({ updateCategory }),
      });
      const table = await productTable(el);
      await expect
        .poll(() => table.shadowRoot!.activeElement?.getAttribute("name"))
        .toBe("category-name");
      await userEvent.keyboard("Starters{Tab}");
      expect(updateCategory).toHaveBeenCalledExactlyOnceWith("c1", { name: "Starters" });
      if (action === "Add") emit(list(el), "add-product", { categoryId: "c1" });
      else
        table
          .shadowRoot!.querySelector<HTMLAnchorElement>('tr[data-row-key="p1"] a.row-activate')!
          .click();
      await expect.poll(() => editor(el).open).toBe(true);
      save.resolve({ ...categories[0]!, name: "Starters" });
      await flush(el);
      history.back();
      await expect.poll(() => editor(el).open).toBe(false);
      expect(location.pathname).toBe("/products/category/c1");
      expect(list(el).renameId).toBeNull();
    },
  );

  it.each(["product/p1", "editor/new"])("opens %s ahead of folder Rename", async (route) => {
    const before = location.href;
    onTestFinished(() => history.replaceState(null, "", before));
    history.replaceState(null, "", `/products/${route}/rename-folder/c1`);
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
      api: stubApi(),
    });
    await expect.poll(() => editor(el).open).toBe(true);
    expect(list(el).renameId).toBeNull();
  });

  it("keeps folder Rename through failed loading and reports a deleted folder after Retry", async () => {
    const before = location.href;
    onTestFinished(() => history.replaceState(null, "", before));
    const address = "/products/rename-folder/gone/category/c1";
    history.replaceState(null, "", address);
    const api = stubApi({
      listCategories: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue(categories),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    const retry = () => el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
    await vi.waitFor(() => expect(retry()).not.toBeNull());
    expect(location.pathname).toBe(address);
    retry()!.click();
    await expect.poll(() => pageRefusal(el)).toBe(codeMessage("category.not_found"));
    expect(location.pathname).toBe("/products/category/c1");
    expect(list(el).renameId).toBeNull();
  });

  describe("a category's colour address", () => {
    const child: CategorySummary = { id: "child", name: "Soup", parentId: "c1", color: "red" };
    async function openAt(
      address: string,
      overrides: Partial<DashboardApi> = {},
      view: "tree" | "list" = "tree",
    ) {
      const before = location.href;
      onTestFinished(() => history.replaceState(null, "", before));
      history.replaceState(null, "", address);
      localStorage.setItem("waitron.products.view", view);
      const guard = new NavigationGuard(window, {
        isDirty: () => false,
        request: async (proceed) => {
          await proceed();
          return "proceeded";
        },
      });
      onTestFinished(() => guard.dispose());
      const api = stubApi({
        listCategories: vi.fn().mockResolvedValue([...categories, child]),
        ...overrides,
      });
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      const table = await productTable(el);
      const form = list(el).shadowRoot!.querySelector("dashboard-category-color-form")!;
      const heading = () => (form.open ? form.heading : null);
      const square = (id: string) =>
        table.shadowRoot!.querySelector<HTMLElement>(`[data-test="color-${id}"]`)!;
      const pick = async (color: string) => {
        await form.updateComplete;
        const chooser = form.shadowRoot!.querySelector("wt-colour-chooser")!;
        chooser.show();
        chooser.shadowRoot!.querySelector<HTMLElement>(`[data-value="${color}"]`)!.click();
        await form.updateComplete;
      };
      const press = (test: "save" | "cancel") =>
        form.shadowRoot!.querySelector<HTMLElement>(`[data-test="${test}"]`)!.click();
      return { el, api, table, form, heading, square, pick, press };
    }
    const colorOf = (name: string) => t("folders.color_heading").replace("{name}", name);

    it.each(["", "/category/c1"])(
      "a fresh colour address ending '%s' opens Tree with that category's window",
      async (folder) => {
        const m = await openAt(`/products/folder-color/child${folder}?dev=1#here`, {}, "list");
        await expect.poll(m.heading).toBe(colorOf("Soup"));
        expect(m.form.color).toBe("red");
        await expect.poll(() => m.square("c1")).not.toBeNull();
        expect(localStorage.getItem("waitron.products.view")).toBe("list");
        m.press("cancel");
        await expect
          .poll(() => location.pathname + location.search + location.hash)
          .toBe(`/products${folder}?dev=1#here`);
        expect(m.heading()).toBeNull();
      },
    );

    it.each(["Save", "Cancel", "Back"])(
      "a click adds one history entry, and %s closes the window",
      async (leave) => {
        const updateCategory = vi.fn().mockResolvedValue({ ...categories[0]!, color: "blue" });
        const m = await openAt("/products/category/c1", { updateCategory });
        const push = vi.spyOn(history, "pushState");
        onTestFinished(() => {
          push.mockRestore();
        });
        await expect.poll(() => m.square("c1")).not.toBeNull();
        m.square("c1").click();
        await expect.poll(m.heading).toBe(colorOf("Appetizers"));
        expect(location.pathname).toBe("/products/folder-color/c1/category/c1");
        expect(push).toHaveBeenCalledOnce();
        const back = vi.spyOn(history, "back");
        onTestFinished(() => back.mockRestore());
        if (leave === "Back") history.back();
        else {
          await m.pick("blue");
          m.press(leave === "Save" ? "save" : "cancel");
        }
        await expect.poll(() => location.pathname).toBe("/products/category/c1");
        await expect.poll(m.heading).toBeNull();
        expect(back).toHaveBeenCalledOnce();
        expect(push).toHaveBeenCalledOnce();
        expect(updateCategory.mock.calls).toEqual(
          leave === "Save" ? [["c1", { color: "blue" }]] : [],
        );
        if (leave === "Back") {
          history.forward();
          await expect.poll(m.heading).toBe(colorOf("Appetizers"));
        }
      },
    );

    it("a missing category clears the address and shows category.not_found", async () => {
      const m = await openAt("/products/folder-color/gone/category/c1");
      await expect.poll(() => pageRefusal(m.el)).toBe(codeMessage("category.not_found"));
      expect(location.pathname).toBe("/products/category/c1");
      expect(m.heading()).toBeNull();
    });

    it("keeps the colour address through failed loading, then opens its window after Retry", async () => {
      const m = await openAt("/products/folder-color/c1", {
        listCategories: vi
          .fn()
          .mockRejectedValueOnce({ code: "connection.failed" })
          .mockResolvedValue(categories),
      });
      const retry = () => m.el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
      await vi.waitFor(() => expect(retry()).not.toBeNull());
      expect(location.pathname).toBe("/products/folder-color/c1");
      expect(m.heading()).toBeNull();
      retry()!.click();
      await expect.poll(m.heading).toBe(colorOf("Appetizers"));
    });
  });

  function pageRefusal(el: ProductsScreen) {
    return list(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
      '[slot="row-refusal"] wt-banner[role=alert]',
    )?.message;
  }

  it("shows a save refused while the box waits for its time inside the editor, above Save", async () => {
    const api = stubApi({
      updateProductEditor: vi
        .fn()
        .mockRejectedValue({ code: "clock.unconfirmed", params: {}, status: 409 }),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    emit(editor(el), "wt-submit", { value });
    await flush(el);
    await editor(el).updateComplete;
    expect(editor(el).open).toBe(true);
    const actions = editor(el).shadowRoot!.querySelector("wt-form-actions")!;
    expect((await formMessageOf(actions))?.textContent?.trim()).toBe(
      "Not saved: the box is waiting for its time to be confirmed.",
    );
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  });

  it("says a save the box refused while waiting for its time, answered after the editor closed, was not saved", async () => {
    let refuse!: (error: unknown) => void;
    const api = stubApi({
      updateProductEditor: vi.fn().mockReturnValue(new Promise((_, reject) => (refuse = reject))),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    emit(editor(el), "wt-submit", { value });
    emit(editor(el), "wt-cancel", {});
    refuse({ code: "clock.unconfirmed", params: {}, status: 409 });
    await flush(el);
    expect(editor(el).open).toBe(false);
    expect(pageRefusal(el)).toBe("Not saved: the box is waiting for its time to be confirmed.");
  });

  it("names today's takeaway rate when that refusal arrives after the editor closed", async () => {
    let refuse!: (error: unknown) => void;
    const api = stubApi({
      updateProductEditor: vi.fn().mockReturnValue(new Promise((_, reject) => (refuse = reject))),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    emit(editor(el), "wt-submit", { value });
    emit(editor(el), "wt-cancel", {});
    const params = { productId: "p1", field: "takeawayVatRate", rate: "10.00" };
    refuse({ code: "product.takeaway_vat_changed", params, status: 409 });
    await flush(el);
    expect(pageRefusal(el)).toBe("Its takeaway VAT changed to 10% while you were editing.");
  });

  it("reports a refused save beside the field the server named, and clears it on the next product", async () => {
    const api = stubApi({
      updateProductEditor: vi.fn().mockRejectedValue({
        code: "product.invalid",
        params: { field: "kitchenName" },
        status: 400,
      }),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    emit(editor(el), "wt-submit", { value });
    await flush(el);
    expect(editor(el).open).toBe(true);
    expect(editor(el).fieldErrors).toEqual({ "kitchen-name": t("editor.field_rejected") });
    // The refusal is said ONCE, beside the field — the screen's own banner is for a refusal with
    // nothing to point at.
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
    await editor(el).updateComplete;
    // …and the section holding that field is no longer folded over it.
    const details = editor(el).shadowRoot!.querySelector<HTMLElement & { open: boolean }>(
      '[data-section="details"]',
    )!;
    expect(details.open).toBe(true);
    emit(editor(el), "wt-cancel", {});
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    expect(editor(el).fieldErrors).toEqual({});
  });

  // Each of these codes names the missing thing by id; the editor holds the one field that chose it.
  it.each([
    ["category.not_found", { categoryId: "c1" }, "primary"],
    ["unit.not_found", { unitId: "u1" }, "unit"],
    ["course.not_found", { courseId: "k1" }, "product-course"],
    ["product.variant_not_found", { variantId: "v2" }, "variant-1-name"],
  ])(
    "puts %s beside the editor field that chose it, leaving Save working",
    async (code, params, field) => {
      const variant = {
        customerName: null,
        kitchenName: null,
        image: null,
        unitPrice: null,
        available: true,
        active: true,
      };
      const sent = {
        ...value,
        courseId: "k1",
        variants: [
          { ...variant, id: "v1", name: "Half serving" },
          { ...variant, id: "v2", name: "Full serving" },
        ],
      };
      const api = stubApi({
        getProductEditor: vi.fn().mockResolvedValue(sent),
        updateProductEditor: vi.fn().mockRejectedValue({ code, params, status: 404 }),
      });
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(list(el), "edit-product", { productId: "p1" });
      await flush(el);
      await editKitchenName(el);
      emit(editor(el), "wt-submit", { value: sent });
      await flush(el);
      expect(editor(el).fieldErrors).toEqual({ [field]: codeMessage(code) });
      expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
      await editor(el).updateComplete;
      expect(
        editor(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
          "[data-test=save]",
        )!.disabled,
      ).toBe(false);
    },
  );

  it("keeps a missing id the save did not send above Save", async () => {
    const api = stubApi({
      updateProductEditor: vi
        .fn()
        .mockRejectedValue({ code: "category.not_found", params: { categoryId: "c9" } }),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    emit(editor(el), "wt-submit", { value });
    await flush(el);
    expect(Object.keys(editor(el).fieldErrors)).toEqual(["_form"]);
    expect((await saveMessage(el))?.textContent).toBeTruthy();
  });

  it("falls back to the message above Save when a refusal names a field with no error display", async () => {
    const api = stubApi({
      updateProductEditor: vi.fn().mockRejectedValue({
        code: "product.invalid",
        params: { field: "available" },
        status: 400,
      }),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    emit(editor(el), "wt-submit", { value });
    await flush(el);
    expect(Object.keys(editor(el).fieldErrors)).toEqual(["_form"]);
    expect((await saveMessage(el))?.textContent).toBeTruthy();
  });

  describe("a staff name another Active product already has", () => {
    let locale: string;
    beforeEach(() => {
      locale = currentLocale();
      setLocale("en-GB");
    });
    afterEach(() => setLocale(locale));
    const MESSAGE = "Another active product or variant already has this name.";
    const variantRow = {
      customerName: null,
      kitchenName: null,
      image: null,
      unitPrice: null,
      available: true,
      active: true,
    };
    const sent = {
      ...value,
      name: "Croquettes",
      variants: [
        { ...variantRow, id: "v1", name: "Half serving" },
        { ...variantRow, id: "v2", name: "Full serving" },
      ],
    };
    async function refuse(field: string) {
      const api = stubApi({
        getProductEditor: vi.fn().mockResolvedValue(sent),
        updateProductEditor: vi.fn().mockRejectedValue({
          code: "product.name_taken",
          params: { field, name: "Full serving" },
          status: 409,
        }),
      });
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(list(el), "edit-product", { productId: "p1" });
      await flush(el);
      emit(editor(el), "wt-submit", { value: sent });
      await flush(el);
      await editor(el).updateComplete;
      return el;
    }

    it("puts the refusal beside the product's Name with its own message, keeping the draft", async () => {
      const el = await refuse("name");
      expect(editor(el).open).toBe(true);
      expect(editor(el).fieldErrors).toEqual({ name: MESSAGE });
      const name = editor(el).shadowRoot!.querySelector("[name=name]") as unknown as {
        error: string;
        value: string;
      };
      expect(name).toMatchObject({ error: MESSAGE, value: "Croquettes" });
      expect(await bottomOf(editor(el))).toBe("");
      expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
    });

    it("puts the refusal beside the variant row's Name", async () => {
      const el = await refuse("variants.1.name");
      expect(editor(el).fieldErrors).toEqual({ "variant-1-name": MESSAGE });
      const table = editor(el).shadowRoot!.querySelector("dashboard-variant-table")!;
      await table.updateComplete;
      expect(table.shadowRoot!.querySelector("[data-test=error-1]")?.textContent).toContain(
        MESSAGE,
      );
      expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
    });

    it("says it in Spanish", async () => {
      setLocale("es");
      const el = await refuse("name");
      expect(editor(el).fieldErrors).toEqual({
        name: "Ya hay otro producto o variante activo con este nombre.",
      });
    });
  });

  it("puts a refusal to give an offered product an Active variant beside that variant, naming the lists", async () => {
    const variant = {
      customerName: null,
      kitchenName: null,
      image: null,
      unitPrice: null,
      available: true,
    };
    const product = {
      ...value,
      variants: [
        { ...variant, id: "v1", name: "Half serving", active: false },
        { ...variant, name: "Full serving", active: true },
      ],
    };
    const api = stubApi({
      getProductEditor: vi.fn().mockResolvedValue(product),
      updateProductEditor: vi.fn().mockRejectedValue({
        code: "product.offered_as_extra",
        params: {
          field: "variants.1.active",
          extraLists: [
            { id: "ex-1", name: "Sauces" },
            { id: "ex-2", name: "Toppings" },
          ],
        },
        status: 409,
      }),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    emit(editor(el), "wt-submit", { value: product });
    await flush(el);
    expect(editor(el).open).toBe(true);
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
    await editor(el).updateComplete;
    const table = editor(el).shadowRoot!.querySelector("dashboard-variant-table")!;
    await table.updateComplete;
    const error = table.shadowRoot!.querySelector("[data-test=error-1]")?.textContent ?? "";
    expect(error).toContain(codeMessage("product.offered_as_extra"));
    expect(error).toContain("Sauces");
    expect(error).toContain("Toppings");
    expect(table.shadowRoot!.querySelector("[data-test=error-0]")).toBeNull();
  });

  it("closes after a successful write even when the product refresh fails", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    vi.mocked(api.listProducts).mockRejectedValueOnce({ code: "server.internal" });
    emit(editor(el), "wt-submit", { value });
    await flush(el);
    expect(editor(el).open).toBe(false);
    expect(
      (await productTable(el))
        .shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")
        ?.textContent?.trim(),
    ).toBe(t("products.load_error"));
  });

  it("creates a related unit without replacing the dirty parent draft", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "add-product", { categoryId: null });
    await el.updateComplete;
    const before = { ...editor(el).currentValue, name: "Draft" };
    (editor(el) as unknown as { draft: ProductEditorInput }).draft = before;
    emit(editor(el), "wt-create-related", { kind: "unit" });
    await el.updateComplete;
    const form = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    expect(form.open).toBe(true);
    emit(form, "wt-submit", { value: { name: { es: "portion" }, precision: 2 } });
    await flush(el);
    expect(editor(el).currentValue.name).toBe("Draft");
    expect(editor(el).currentValue.unitId).toBe("u2");
  });

  describe("the courses window", () => {
    const venueCourses: Course[] = [
      {
        id: "k1",
        name: "Appetizers",
        displayOrder: 0,
        active: true,
        heldUntilFired: false,
        fireAnyTime: false,
        warnMinutes: 10,
        productCount: 0,
        inUse: false,
      },
      {
        id: "k2",
        name: "Main dishes",
        displayOrder: 1,
        active: true,
        heldUntilFired: false,
        fireAnyTime: false,
        warnMinutes: 10,
        productCount: 0,
        inUse: false,
      },
    ];
    const slowly = <T>(value: T): Promise<T> =>
      new Promise((resolve) => setTimeout(() => resolve(value), 100));
    /** The server's courses, which the window's writes change. A slow create is answered after a
     * delay, as over a real network. */
    function courseApi(
      overrides: Partial<DashboardApi> = {},
      slowCreate = false,
      initial: Course[] = venueCourses,
    ) {
      let rows = initial.map((course) => ({ ...course }));
      const read = (all: boolean) =>
        Promise.resolve(
          rows.filter((course) => all || course.active).map((course) => ({ ...course })),
        );
      return stubApi({
        listCourses: vi.fn(() => read(false)),
        createCourse: vi.fn(
          async ({ name, displayOrder }: { name: string; displayOrder: number }) => {
            if (slowCreate) await slowly(null);
            rows = [
              ...rows,
              {
                id: "k-new",
                name,
                displayOrder,
                active: true,
                heldUntilFired: false,
                fireAnyTime: false,
                warnMinutes: 10,
                productCount: 0,
                inUse: false,
              },
            ];
            return { id: "k-new" };
          },
        ),
        updateCourse: vi.fn().mockResolvedValue(undefined),
        getCourseDeleteImpact: vi.fn((id: string) =>
          Promise.resolve({
            target: { id, name: rows.find((c) => c.id === id)!.name },
            refusals: [],
            ends: [],
            removes: [],
          }),
        ),
        deleteCourse: vi.fn((id: string) => {
          rows = rows.filter((course) => course.id !== id);
          return Promise.resolve({
            target: { id, name: initial.find((c) => c.id === id)?.name ?? id },
            refusals: [],
            ends: [],
            removes: [],
          });
        }),
        moveCourse: vi.fn(() => read(false)),
        ...overrides,
      });
    }
    const coursesWindow = (el: ProductsScreen) =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>(
        "[data-test=courses-dialog]",
      )!;
    const courseList = (el: ProductsScreen) =>
      el.shadowRoot!.querySelector<LitElement>("dashboard-course-list");
    const inList = (el: ProductsScreen, selector: string) =>
      courseList(el)!.shadowRoot!.querySelector<HTMLElement>(selector)!;
    const deleteConfirm = (el: ProductsScreen) =>
      courseList(el)!
        .shadowRoot!.querySelector("wt-delete-dialog")
        ?.shadowRoot?.querySelector('wt-button[data-test="delete-confirm"]')
        ?.shadowRoot?.querySelector("button") ?? null;
    const courseBox = (el: ProductsScreen) =>
      editor(el).shadowRoot!.querySelector<HTMLElement & { value: string }>(
        'wt-combobox[name="product-course"]',
      )!;
    async function shownCourse(el: ProductsScreen): Promise<string | undefined> {
      const box = courseBox(el) as unknown as LitElement;
      await box.updateComplete;
      return box.shadowRoot!.querySelector(".trigger .value")?.textContent?.trim();
    }

    /** Opens the product, types an unsaved name, then chooses Edit courses… with real clicks. */
    async function openCourses(api: DashboardApi, courseId: string | null = null) {
      (api.getProductEditor as ReturnType<typeof vi.fn>).mockResolvedValue({ ...value, courseId });
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(list(el), "edit-product", { productId: "p1" });
      await flush(el);
      emit(editor(el).shadowRoot!.querySelector('[name="name"]')!, "wt-change", {
        value: "Unsaved croquettes",
      });
      await editor(el).updateComplete;
      const details = editor(el).shadowRoot!.querySelector<LitElement & { open: boolean }>(
        '[data-section="details"]',
      )!;
      await details.updateComplete;
      if (!details.open)
        await userEvent.click(details.shadowRoot!.querySelector<HTMLElement>("button.header")!);
      const box = courseBox(el) as unknown as LitElement;
      await box.updateComplete;
      await userEvent.click(box.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
      await box.updateComplete;
      const row = [...box.shadowRoot!.querySelectorAll<HTMLElement>("li[role=option]")].find(
        (option) => option.textContent!.trim() === t("editor.edit_courses"),
      )!;
      await userEvent.click(row);
      await el.updateComplete;
      await vi.waitFor(() =>
        expect(courseList(el)?.shadowRoot!.querySelectorAll("tbody tr").length).toBeGreaterThan(0),
      );
      return el;
    }
    /** Deletes a course nothing refers to from the window: its Delete, then the confirmation. */
    async function deleteInWindow(el: ProductsScreen, id: string): Promise<void> {
      inList(el, `[data-test="remove-${id}"]`).click();
      await vi.waitFor(() => expect(deleteConfirm(el)).not.toBeNull());
      deleteConfirm(el)!.click();
    }
    /** Opens the list's new row and types a name into it, leaving focus in the field. */
    async function typeNewCourse(el: ProductsScreen, name: string): Promise<void> {
      await userEvent.click(inList(el, '[data-test="add-course"]'));
      await courseList(el)!.updateComplete;
      const field = inList(el, 'wt-input[name="course-name"]') as unknown as LitElement;
      await field.updateComplete;
      const input = field.shadowRoot!.querySelector("input")!;
      input.value = name;
      input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      input.focus();
    }
    async function addCourse(el: ProductsScreen, name: string): Promise<void> {
      await typeNewCourse(el, name);
      await userEvent.keyboard("{Enter}");
      await vi.waitFor(() => expect(inList(el, '[data-test="name-k-new"]')).not.toBeNull());
    }
    async function done(el: ProductsScreen): Promise<void> {
      await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=courses-done]")!);
      await flush(el);
      await flush(el);
    }

    it.each([
      ["ca-ES", "Ordre dels plats"],
      ["ca-ES-valencia", "Ordre dels plats"],
      ["gl-ES", "Orde dos pratos", "Quenda de pratos"],
    ])("labels the course picker and dialog in %s", async (locale, title, field = title) => {
      const previous = currentLocale();
      onTestFinished(() => setLocale(previous));
      setLocale(locale);
      const el = await openCourses(courseApi());

      const { heading } = coursesWindow(el);
      expect(heading).toBe(title);
      expect(courseBox(el).getAttribute("label")).toBe(field);
    });

    it("opens from Edit courses… holding the course list, headed Courses, with one Done button", async () => {
      const api = courseApi();
      const el = await openCourses(api);
      const dialog = coursesWindow(el);
      expect(dialog.open).toBe(true);
      expect(dialog.heading).toBe(t("kitchen.courses_title"));
      expect(courseList(el)!.closest("[data-test=courses-dialog]")).toBe(dialog);
      expect(
        [...dialog.querySelectorAll("wt-button")].map((button) => button.textContent!.trim()),
      ).toEqual([t("action.done")]);
      expect(dialog.querySelector("[data-test=courses-done]")!.getAttribute("slot")).toBe("cancel");
      expect(editor(el).childOpen).toBe(true);
      const timing = inList(el, "tr wt-segmented-control");
      expect(timing).toBeNull();
      const actions = inList(el, "tr wt-row-actions");
      const trigger = actions.shadowRoot!.querySelector("button")!;
      expect(trigger.getAttribute("popovertarget")).not.toBeNull();
      await userEvent.click(trigger);
      const popup = actions.shadowRoot!.querySelector("[popover]")!;
      expect(popup.matches(":popover-open")).toBe(true);
      expect(
        [...actions.querySelectorAll("wt-button, a[href]")].map((button) =>
          button.textContent!.trim(),
        ),
      ).toEqual([t("kitchen.rename_course"), t("action.delete_dialog")]);
      await userEvent.keyboard("{Escape}");
      await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(false));
      expect(dialog.open).toBe(true);
    });

    it.each(["click", "3 px drag", "menu"])(
      "renames in place over the unsaved product via %s",
      async (action) => {
        const el = await openCourses(courseApi(), "k1");
        const address = location.href;
        const row = inList(el, '[data-test="open-k2"]');
        if (action === "menu") {
          const menu = inList(el, 'tr[data-course="k2"] wt-row-actions');
          await userEvent.click(menu.shadowRoot!.querySelector("button")!);
          await userEvent.click(inList(el, '[data-test="rename-k2"]'));
        } else if (action === "3 px drag") {
          await userEvent.dragAndDrop(row, row, {
            sourcePosition: { x: 60, y: 12 },
            targetPosition: { x: 63, y: 12 },
          });
        } else {
          await userEvent.click(row);
        }
        const field = inList(el, 'wt-input[name="course-name"]');
        await expect
          .poll(() => field?.shadowRoot?.querySelector("input")?.value)
          .toBe("Main dishes");
        expect(courseList(el)!.shadowRoot!.activeElement).toBe(field);
        expect(location.href).toBe(address);
        expect(editor(el).currentValue.name).toBe("Unsaved croquettes");
        expect(editor(el).currentValue.courseId).toBe("k1");
      },
    );

    it("selects a course added in the window once Done closes it, keeping the product's unsaved edits", async () => {
      const api = courseApi();
      const el = await openCourses(api, "k1");
      await addCourse(el, "Desserts");
      await done(el);
      expect(coursesWindow(el).open).toBe(false);
      expect(editor(el).open).toBe(true);
      expect(editor(el).currentValue.courseId).toBe("k-new");
      expect(editor(el).currentValue.name).toBe("Unsaved croquettes");
      expect(editor(el).courses.map(({ id }) => id)).toEqual(["k1", "k2", "k-new"]);
      expect(await shownCourse(el)).toBe("Desserts");
      expect(editor(el).shadowRoot!.activeElement).toBe(courseBox(el));
    });

    it("waits for a course typed and left by pressing Done, then selects it", async () => {
      const api = courseApi({}, true);
      const create = vi.mocked(api.createCourse);
      const el = await openCourses(api, "k1");
      await typeNewCourse(el, "Desserts");
      await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=courses-done]")!);
      await vi.waitFor(() => expect(coursesWindow(el).open).toBe(false));
      await vi.waitFor(() => expect(editor(el).currentValue.courseId).toBe("k-new"));
      expect(create).toHaveBeenCalledExactlyOnceWith({ name: "Desserts", displayOrder: 2 });
      expect(editor(el).courses.map(({ id }) => id)).toEqual(["k1", "k2", "k-new"]);
      expect(await shownCourse(el)).toBe("Desserts");
      expect(editor(el).shadowRoot!.activeElement).toBe(courseBox(el));
    });

    it("closes once when Done is pressed again while it waits", async () => {
      let answer!: () => void;
      let added = false;
      const postres: Course = {
        id: "k-new",
        name: "Desserts",
        displayOrder: 2,
        active: true,
        heldUntilFired: false,
        fireAnyTime: false,
        warnMinutes: 10,
        productCount: 0,
        inUse: false,
      };
      const courses = () =>
        Promise.resolve([...venueCourses, ...(added ? [postres] : [])].map((c) => ({ ...c })));
      const api = courseApi({
        createCourse: vi.fn(
          () =>
            new Promise<{ id: string }>((resolve) => {
              answer = () => {
                added = true;
                resolve({ id: "k-new" });
              };
            }),
        ),
        listCourses: vi.fn(courses),
      });
      const el = await openCourses(api, "k1");
      await typeNewCourse(el, "Desserts");
      const reads = vi.mocked(api.listCourses).mock.calls.length;
      const doneButton = el.shadowRoot!.querySelector<HTMLElement>("[data-test=courses-done]")!;
      await userEvent.click(doneButton);
      await userEvent.click(doneButton);
      await vi.waitFor(() => expect(api.createCourse).toHaveBeenCalledOnce());
      answer();
      await vi.waitFor(() => expect(coursesWindow(el).open).toBe(false));
      await vi.waitFor(() => expect(editor(el).currentValue.courseId).toBe("k-new"));
      await new Promise((resolve) => setTimeout(resolve, 300));
      await flush(el);
      // The list's own read after the add, then the window's one on closing.
      expect(api.listCourses).toHaveBeenCalledTimes(reads + 2);
      expect(editor(el).courses.map(({ id }) => id)).toEqual(["k1", "k2", "k-new"]);
      expect(await shownCourse(el)).toBe("Desserts");
      expect(editor(el).shadowRoot!.activeElement).toBe(courseBox(el));
    });

    it("waits as well for a change made in the window while Done was waiting", async () => {
      let answerRemoval!: () => void;
      const api = courseApi(
        {
          deleteCourse: vi.fn(
            (id: string) =>
              new Promise<Awaited<ReturnType<DashboardApi["deleteCourse"]>>>(
                (resolve) =>
                  (answerRemoval = () =>
                    resolve({
                      target: { id, name: "Main dishes" },
                      refusals: [],
                      ends: [],
                      removes: [],
                    })),
              ),
          ),
        },
        true,
      );
      const el = await openCourses(api, "k1");
      await typeNewCourse(el, "Desserts");
      await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=courses-done]")!);
      await deleteInWindow(el, "k2");
      await vi.waitFor(() => expect(api.createCourse).toHaveBeenCalledOnce());
      await new Promise((resolve) => setTimeout(resolve, 300));
      await flush(el);
      expect(vi.mocked(api.deleteCourse).mock.calls).toEqual([["k2"]]);
      expect([coursesWindow(el).open, editor(el).currentValue.courseId]).toEqual([true, "k1"]);
      answerRemoval();
      await vi.waitFor(() => expect(coursesWindow(el).open).toBe(false));
      await vi.waitFor(() => expect(editor(el).currentValue.courseId).toBe("k-new"));
    });

    it("keeps a Delete confirmation opened while Done waits, closing only once it is answered", async () => {
      let answerCreate!: () => void;
      let created = false;
      const api = courseApi();
      const create = vi.mocked(api.createCourse).getMockImplementation()!;
      vi.mocked(api.createCourse).mockImplementation(async (input) => {
        await new Promise<void>((resolve) => (answerCreate = resolve));
        created = true;
        return create(input);
      });
      const el = await openCourses(api, "k1");
      await typeNewCourse(el, "Desserts");
      await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=courses-done]")!);
      await vi.waitFor(() => expect(api.createCourse).toHaveBeenCalledOnce());
      inList(el, '[data-test="remove-k2"]').click();
      const confirmation = () => deleteConfirm(el);
      await vi.waitFor(() => expect(confirmation()).not.toBeNull());
      answerCreate();
      await vi.waitFor(() => expect(created).toBe(true));
      await new Promise((resolve) => setTimeout(resolve, 300));
      await flush(el);
      expect([coursesWindow(el).open, confirmation() !== null]).toEqual([true, true]);
      expect(api.deleteCourse).not.toHaveBeenCalled();
      deleteConfirm(el)!.click();
      await vi.waitFor(() => expect(coursesWindow(el).open).toBe(false));
      expect(vi.mocked(api.deleteCourse).mock.calls).toEqual([["k2"]]);
      await vi.waitFor(() => expect(editor(el).currentValue.courseId).toBe("k-new"));
    });

    it("keeps the window open when a Delete confirmation in it is dismissed", async () => {
      const api = courseApi();
      const el = await openCourses(api, "k1");
      inList(el, '[data-test="remove-k2"]').click();
      const confirmation = () =>
        courseList(el)!.shadowRoot!.querySelector('[data-test="delete-course-dialog"]');
      await vi.waitFor(() => expect(confirmation()).not.toBeNull());
      const closed = dialogClosed(confirmation()!);
      await userEvent.keyboard("{Escape}");
      await closed;
      await vi.waitFor(() => expect(confirmation()).toBeNull());
      await new Promise((resolve) => setTimeout(resolve, 300));
      await flush(el);
      expect(coursesWindow(el).open).toBe(true);
      expect(api.deleteCourse).not.toHaveBeenCalled();
    });

    it("stays open when a course left by pressing Done is refused, showing why beside its name", async () => {
      const api = courseApi({
        createCourse: vi.fn(() =>
          slowly(null).then(() => Promise.reject({ code: "course.name_taken" })),
        ),
      });
      const el = await openCourses(api, "k1");
      await typeNewCourse(el, "Appetizers");
      await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=courses-done]")!);
      const field = () =>
        inList(el, 'wt-input[name="course-name"]') as unknown as { error: string } | null;
      await vi.waitFor(() => expect(field()?.error).toBe(codeMessage("course.name_taken")));
      await flush(el);
      expect(coursesWindow(el).open).toBe(true);
      expect(editor(el).currentValue.courseId).toBe("k1");
      // Escape still closes it, dropping the refused name.
      const closed = dialogClosed(coursesWindow(el));
      await userEvent.keyboard("{Escape}");
      await closed;
      await vi.waitFor(() => expect(editor(el).childOpen).toBe(false));
      await flush(el);
      expect(coursesWindow(el).open).toBe(false);
      expect(editor(el).currentValue.courseId).toBe("k1");
      expect(editor(el).shadowRoot!.activeElement).toBe(courseBox(el));
    });

    it("leaves a window opened for the next product alone when the last one's save lands", async () => {
      const api = courseApi({}, true);
      const create = vi.mocked(api.createCourse);
      const el = await openCourses(api, "k1");
      await typeNewCourse(el, "Desserts");
      await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=courses-done]")!);
      emit(list(el), "edit-product", { productId: "p1" });
      await flush(el);
      emit(editor(el), "wt-create-related", { kind: "courses" });
      await el.updateComplete;
      await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
      await new Promise((resolve) => setTimeout(resolve, 300));
      await flush(el);
      expect(coursesWindow(el).open).toBe(true);
      expect(editor(el).childOpen).toBe(true);
      expect(editor(el).currentValue.courseId).toBe("k1");
    });

    it("closes the next product's window on its Done while the last one's save is still out", async () => {
      let answer!: (value: { id: string }) => void;
      const api = courseApi({
        createCourse: vi.fn(() => new Promise<{ id: string }>((resolve) => (answer = resolve))),
      });
      const el = await openCourses(api, "k1");
      await typeNewCourse(el, "Desserts");
      await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=courses-done]")!);
      await vi.waitFor(() => expect(api.createCourse).toHaveBeenCalledOnce());
      emit(list(el), "edit-product", { productId: "p1" });
      await flush(el);
      emit(editor(el), "wt-create-related", { kind: "courses" });
      await el.updateComplete;
      await vi.waitFor(() =>
        expect(courseList(el)?.shadowRoot!.querySelectorAll("tbody tr").length).toBeGreaterThan(0),
      );
      await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=courses-done]")!);
      await vi.waitFor(() => expect(coursesWindow(el).open).toBe(false));
      expect(editor(el).childOpen).toBe(false);
      answer({ id: "k-new" });
      await flush(el);
      expect(editor(el).currentValue.courseId).toBe("k1");
    });

    it("omits deleted courses from both the product box and the courses window", async () => {
      const brunch: Course = {
        id: "k3",
        name: "Brunch",
        displayOrder: 2,
        active: false,
        heldUntilFired: false,
        fireAnyTime: false,
        warnMinutes: 10,
        productCount: 0,
        inUse: true,
      };
      const api = courseApi({}, false, [...venueCourses, brunch]);
      const el = await openCourses(api, "k1");
      expect(inList(el, '[data-test="status-k3"]')).toBeNull();
      expect(inList(el, 'tr[data-course="k3"]')).toBeNull();
      await done(el);
      expect(editor(el).courses.map(({ id }) => id)).toEqual(["k1", "k2"]);
      const box = courseBox(el) as unknown as LitElement;
      await userEvent.click(box.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
      await box.updateComplete;
      const options = [...box.shadowRoot!.querySelectorAll("li[role=option]")].map((option) =>
        option.textContent!.trim(),
      );
      expect(options).toContain("Main dishes");
      expect(options).not.toContain("Brunch");
    });

    it("clears the product's course when the window removed it", async () => {
      const api = courseApi();
      const el = await openCourses(api, "k2");
      await deleteInWindow(el, "k2");
      await vi.waitFor(() => expect(inList(el, '[data-test="name-k2"]')).toBeNull());
      await done(el);
      expect(editor(el).currentValue.courseId).toBeNull();
      expect(editor(el).currentValue.name).toBe("Unsaved croquettes");
      expect(await shownCourse(el)).toBe(t("modifiers.none_specified"));
    });

    it("keeps the product's course when the window neither added a course nor removed it", async () => {
      const api = courseApi();
      const el = await openCourses(api, "k2");
      await deleteInWindow(el, "k1");
      await vi.waitFor(() => expect(inList(el, '[data-test="name-k1"]')).toBeNull());
      await done(el);
      expect(editor(el).currentValue.courseId).toBe("k2");
      expect(editor(el).courses.map(({ id }) => id)).toEqual(["k2"]);
      expect(await shownCourse(el)).toBe("Main dishes");
      expect(editor(el).shadowRoot!.activeElement).toBe(courseBox(el));
    });

    it("does not select a course added in the window and then removed there", async () => {
      const api = courseApi();
      const el = await openCourses(api, "k1");
      await addCourse(el, "Desserts");
      await deleteInWindow(el, "k-new");
      await vi.waitFor(() => expect(inList(el, '[data-test="name-k-new"]')).toBeNull());
      await done(el);
      expect(editor(el).currentValue.courseId).toBe("k1");
    });

    it("closes on Escape the same way, leaving the product editor open", async () => {
      const api = courseApi();
      const el = await openCourses(api, "k1");
      await addCourse(el, "Desserts");
      let closes = 0;
      coursesWindow(el).addEventListener("wt-close", () => closes++);
      const closed = dialogClosed(coursesWindow(el));
      await userEvent.keyboard("{Escape}");
      await closed;
      await vi.waitFor(() => expect(closes).toBe(1));
      await flush(el);
      await flush(el);
      expect(coursesWindow(el).open).toBe(false);
      expect(editor(el).open).toBe(true);
      expect(editor(el).currentValue.courseId).toBe("k-new");
      expect(editor(el).currentValue.name).toBe("Unsaved croquettes");
      expect(editor(el).shadowRoot!.activeElement).toBe(courseBox(el));
    });

    // Choosing Edit courses… focuses the course box before the window opens, so the window's own
    // return of focus lands there whatever the screen does. Here the name field has focus and the
    // box's action event is sent from script, so only the hand-back can put focus on the box.
    it.each([
      [
        "Done",
        (el: ProductsScreen) =>
          el.shadowRoot!.querySelector<HTMLElement>("[data-test=courses-done]")!.click(),
      ],
      [
        "Escape",
        async (el: ProductsScreen) => {
          const closed = dialogClosed(coursesWindow(el));
          await userEvent.keyboard("{Escape}");
          await closed;
        },
      ],
    ])("goes back to the course box after %s closes it", async (_, close) => {
      const el = await openCourses(courseApi(), "k1");
      await done(el);
      editor(el).shadowRoot!.querySelector<HTMLElement>('[name="name"]')!.focus();
      emit(courseBox(el), "wt-combobox-action", { value: "edit-courses" });
      await el.updateComplete;
      await vi.waitFor(() =>
        expect(courseList(el)?.shadowRoot!.querySelectorAll("tbody tr").length).toBeGreaterThan(0),
      );
      expect(coursesWindow(el).open).toBe(true);
      await close(el);
      await vi.waitFor(() => expect(editor(el).childOpen).toBe(false));
      await flush(el);
      await flush(el);
      expect(coursesWindow(el).open).toBe(false);
      expect(editor(el).shadowRoot!.activeElement).toBe(courseBox(el));
    });

    it("ignores the closed window's late close once another nested form is open", async () => {
      const api = courseApi();
      const el = await openCourses(api, "k1");
      const unhandled: unknown[] = [];
      const marker = new Error("marker");
      const onRejection = (event: PromiseRejectionEvent) => {
        unhandled.push(event.reason);
        event.preventDefault();
      };
      const quietMarker = quietRejection(marker);
      window.addEventListener("unhandledrejection", onRejection);
      try {
        // Clicked in script, not through the browser: the native close is reported a task later,
        // and the unit form has to be open by then.
        el.shadowRoot!.querySelector<HTMLElement>("[data-test=courses-done]")!.click();
        // Done waited on this first, so it has let the window go by the time this settles; the render
        // follows.
        await el.shadowRoot!.querySelector<CourseList>("dashboard-course-list")!.settled();
        await el.updateComplete;
        await coursesWindow(el).updateComplete;
        emit(editor(el), "wt-create-related", { kind: "unit" });
        await el.updateComplete;
        const unitForm = el.shadowRoot!.querySelector("dashboard-unit-form")!;
        expect(unitForm.open).toBe(true);
        await closeReportsDelivered();
        await flush(el);
        expect([unitForm.open, coursesWindow(el).open, editor(el).childOpen]).toEqual([
          true,
          false,
          true,
        ]);
        // Rejections are reported in the order they went unhandled, so once this marker arrives a
        // failure of the late close's handling has been reported too.
        void Promise.reject(marker);
        await vi.waitFor(() => expect(unhandled).toContain(marker));
        expect(unhandled).toEqual([marker]);
      } finally {
        window.removeEventListener("unhandledrejection", onRejection);
        quietMarker.mockRestore();
      }
    });

    it("leaves alone a product opened while the closing window's refresh was in flight", async () => {
      const api = courseApi();
      const el = await openCourses(api, "k1");
      await addCourse(el, "Desserts");
      let answer!: (rows: Course[]) => void;
      vi.mocked(api.listCourses).mockImplementationOnce(
        () => new Promise<Course[]>((resolve) => (answer = resolve)),
      );
      await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=courses-done]")!);
      vi.mocked(api.getProductEditor).mockResolvedValue({
        declarationMenus: [],
        ...value,
        courseId: "k2",
      });
      emit(list(el), "edit-product", { productId: "p1" });
      await flush(el);
      expect(editor(el).currentValue.courseId).toBe("k2");
      answer([
        ...venueCourses,
        {
          id: "k-new",
          name: "Desserts",
          displayOrder: 2,
          active: true,
          heldUntilFired: false,
          fireAnyTime: false,
          warnMinutes: 10,
          productCount: 0,
          inUse: false,
        },
      ]);
      await flush(el);
      expect(editor(el).courses.map(({ id }) => id)).toEqual(["k1", "k2", "k-new"]);
      expect(editor(el).currentValue.courseId).toBe("k2");
    });

    it("reports a failed refresh of the courses as a load failure, and keeps the product's course", async () => {
      const api = Object.assign(courseApi(), { liveData: new LiveData() });
      const el = await openCourses(api, "k1");
      const other = api.liveData.observe(dashboardQuery(api, "listCourses", []), () => {});
      onTestFinished(() => other.unsubscribe());
      (api.listCourses as ReturnType<typeof vi.fn>).mockRejectedValueOnce({
        code: "connection.failed",
      });
      await done(el);
      expect(coursesWindow(el).open).toBe(false);
      expect(pageRefusal(el)).toBeUndefined();
      expect(editor(el).currentValue.courseId).toBe("k1");
      emit(editor(el), "wt-cancel", {});
      await flush(el);
      const retry = el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
      expect(retry).not.toBeNull();
      const reads = vi.mocked(api.listCourses).mock.calls.length;
      retry!.click();
      await vi.waitFor(() => expect(api.listCourses).toHaveBeenCalledTimes(reads + 1));
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull();
    });
  });

  it("reports a refused save after Back closes the editor on Products", async () => {
    history.replaceState(null, "", "/products");
    let refuse!: (error: unknown) => void;
    const reply = new Promise<ProductEditorValue>((_resolve, reject) => {
      refuse = reject;
    });
    const update = vi.fn().mockReturnValue(reply);
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
      api: stubApi({ updateProductEditor: update }),
    });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await vi.waitFor(() => expect(editor(el).open).toBe(true));
    await editKitchenName(el);
    editor(el).shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
    expect(update).toHaveBeenCalledOnce();
    history.replaceState(null, "", "/products");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await vi.waitFor(() => expect(editor(el).open).toBe(false));
    refuse({ code: "connection.failed" });
    await vi.waitFor(() => expect(pageRefusal(el)).toBe(codeMessage("connection.failed")));
  });

  it("ignores a late product response after the editor is cancelled", async () => {
    let resolve!: (value: ProductEditorValue) => void;
    const api = stubApi({
      getProductEditor: vi.fn().mockReturnValue(new Promise((done) => (resolve = done))),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    emit(editor(el), "wt-cancel", {});
    resolve(value);
    await flush(el);
    el.requestUpdate();
    await el.updateComplete;
    expect(editor(el).open).toBe(false);
  });

  it("opens the product named in the address", async () => {
    history.replaceState(null, "", "/products/product/p1");
    const api = stubApi();
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    expect(editor(el).open).toBe(true);
  });

  it("clears an unknown product from the copied address and keeps its category", async () => {
    history.replaceState(
      null,
      "",
      "/products/product/00000000-0000-4000-8000-000000000000/category/c1",
    );
    const api = stubApi();
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    expect(editor(el).open).toBe(false);
    expect(location.pathname).toBe("/products/category/c1");
    expect(pageRefusal(el)).toBe(codeMessage("product.not_found"));
  });

  it.each([
    { code: "product.deleted", status: undefined },
    { code: "product.not_found", status: 404 },
    { code: "authorization.not_permitted", status: 403 },
  ])(
    "clears a stale product address when the editor read reports $code",
    async ({ code, status }) => {
      history.replaceState(null, "", "/products/product/p1");
      const api = stubApi({
        getProductEditor:
          code === "product.deleted"
            ? vi.fn().mockResolvedValue({ ...value, active: false })
            : vi.fn().mockRejectedValue({ code, status }),
      });
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      expect(editor(el).open).toBe(false);
      expect(location.pathname).toBe("/products");
      expect(pageRefusal(el)).toBe(codeMessage(code));
    },
  );

  it.each(["refused", "inactive"] as const)(
    "keeps the newer editor open when the old product read returns %s",
    async (result) => {
      history.replaceState(null, "", "/products/product/p1");
      const firstRead = deferred<ProductEditorValue | Promise<never>>();
      const next = { ...value, id: "p2", name: "Rice" };
      const getProductEditor = vi
        .fn()
        .mockReturnValueOnce(firstRead.promise)
        .mockResolvedValue(next);
      const api = stubApi({
        getProductEditor,
        listProducts: vi
          .fn()
          .mockResolvedValue([products[0], { ...products[0], id: next.id, name: next.name }]),
      });
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await expect.poll(() => getProductEditor.mock.calls).toEqual([["p1"]]);

      history.replaceState(null, "", "/products/product/p2");
      window.dispatchEvent(new PopStateEvent("popstate"));
      await expect.poll(() => editor(el).value?.id).toBe("p2");

      firstRead.resolve(
        result === "refused"
          ? Promise.reject({ code: "product.not_found", status: 404 })
          : { ...value, active: false },
      );
      await flush(el);
      expect(location.pathname).toBe("/products/product/p2");
      expect(editor(el).value?.id).toBe("p2");
      expect(pageRefusal(el)).toBeUndefined();
    },
  );

  it.each([null, "c1"])("returns from Add product to the list (%s)", async (category) => {
    const address = category === null ? "/products" : "/products/category/c1";
    history.replaceState(null, "", address);
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
      api: stubApi(),
    });
    await flush(el);
    if (category === null) {
      el.shadowRoot!.querySelector<HTMLElement>(".heading [data-test=add-product]")!.click();
    } else {
      emit(list(el), "add-product", { categoryId: category });
    }
    await expect.poll(() => editor(el).open).toBe(true);
    expect(editor(el).newCategoryId).toBe(category);
    const addAddress =
      category === null ? "/products/editor/new" : "/products/editor/new/category/c1";
    expect(location.pathname).toBe(addAddress);
    history.back();
    await expect.poll(() => location.pathname).toBe(address);
    await expect.poll(() => editor(el).open).toBe(false);
    history.forward();
    await expect.poll(() => location.pathname).toBe(addAddress);
    await expect.poll(() => editor(el).open).toBe(true);
    expect(editor(el).newCategoryId).toBeNull();
  });

  it("closes a product opened from the list in the addressed category when the browser goes Back", async () => {
    const before = { href: location.href, state: history.state };
    onTestFinished(() => history.replaceState(before.state, "", before.href));
    history.replaceState(null, "", "/profile");
    history.pushState(null, "", "/products/category/c1");
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
      api: stubApi(),
    });
    await flush(el);
    const table = await productTable(el);
    const link = table.shadowRoot!.querySelector<HTMLAnchorElement>(
      'tr[data-row-key="p1"] a.row-activate',
    )!;
    expect(link.getAttribute("href")).toBe("/products/product/p1/category/c1");
    link.click();
    await expect.poll(() => editor(el).open).toBe(true);
    expect(location.pathname).toBe("/products/product/p1/category/c1");
    history.back();
    await expect.poll(() => location.pathname).toBe("/products/category/c1");
    await expect.poll(() => editor(el).open).toBe(false);
    history.forward();
    await expect.poll(() => editor(el).value?.id).toBe("p1");
    expect(location.pathname).toBe("/products/product/p1/category/c1");
    expect(push).toHaveBeenCalledOnce();
    emit(editor(el), "wt-cancel", {});
    await expect.poll(() => location.pathname).toBe("/products/category/c1");
    history.back();
    await expect.poll(() => location.pathname).toBe("/profile");
  });
  describe("a variant's own page", () => {
    // Listed under its parent only: the list read nests variants, and nothing lists one at the top.
    const withVariant: Product[] = [
      {
        ...products[0]!,
        kitchenName: "CROQ KITCHEN",
        variants: [
          {
            id: "v1",
            name: "Half portion",
            customerName: { es: "Half portion of croquettes" },
            kitchenName: "1/2 CROQ",
            image: null,
            unitPrice: null,
            available: true,
            active: true,
            allergensInherited: true,
            ownTakeawayVatRate: false,
            effective: {
              allergens: null,
              unitPrice: "8.50",
              takeawayVatRate: "10.00",
              categoryId: "c1",
              courseId: null,
            },
            courseId: null,
          },
        ],
      },
    ];
    it("focuses the variant form from a copied address with the parent's photo field", async () => {
      history.replaceState(
        null,
        "",
        "/products/product/p1/category/c1/edit-variant/v1?field=image",
      );
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
        api: stubApi({
          listProducts: async () => withVariant,
          getProductEditor: async () => ({
            declarationMenus: [],
            ...value,
            variants: withVariant[0]!.variants,
          }),
        }),
      });
      const child = () => editor(el).shadowRoot!.querySelector("dashboard-variant-form");
      await expect.poll(() => child()?.open).toBe(true);
      expect(child()!.value?.name).toBe("Half portion");
      await expect.poll(() => editor(el).shadowRoot!.activeElement).toBe(child());
      expect(location.search).toBe("?field=image");
      await userEvent.keyboard("{Escape}");
      await expect.poll(() => location.pathname).toBe("/products/product/p1/category/c1");
      expect(editor(el).open).toBe(true);
      await userEvent.keyboard("{Escape}");
      await expect.poll(() => location.pathname).toBe("/products/category/c1");
      expect(location.search).toBe("");
      await expect.poll(() => editor(el).open).toBe(false);
    });

    it("clears a copied variant address that names no product", async () => {
      history.replaceState(null, "", "/products/category/c1/edit-variant/v1");
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
        api: stubApi(),
      });
      await flush(el);
      expect(location.pathname).toBe("/products/category/c1");
      expect(editor(el).open).toBe(false);
    });

    it("keeps both saved product flags and the variant flag when the bulk refresh fails", async () => {
      const viewport = [innerWidth, innerHeight] as const;
      onTestFinished(() => page.viewport(...viewport));
      await page.viewport(1180, 844);
      const setProductsAvailability = vi.fn().mockResolvedValue(undefined);
      const listProducts = vi
        .fn()
        .mockResolvedValueOnce([...withVariant, { ...products[0]!, id: "p2", name: "Toast" }])
        .mockRejectedValue({ code: "connection.failed" });
      const api = stubApi({ listProducts, setProductsAvailability });
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      const browser = list(el);
      browser
        .shadowRoot!.querySelector('[data-test="select"]')!
        .shadowRoot!.querySelector("button")!
        .click();
      const table = await productTable(el);
      table.setExpanded("folder:c1", true);
      table.setExpanded("p1", true);
      await table.updateComplete;
      for (const id of ["p1", "p2"]) {
        table.shadowRoot!.querySelector<HTMLInputElement>(`[data-test="select-${id}"]`)!.click();
        await flush(el);
      }
      const button = browser
        .shadowRoot!.querySelector("wt-selecting-header")!
        .shadowRoot!.querySelector<HTMLElement>('[data-test="mark-unavailable"]');
      await userEvent.click(button!);
      await vi.waitFor(() =>
        expect(table.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull(),
      );
      expect(setProductsAvailability).toHaveBeenCalledExactlyOnceWith(["p1", "p2"], false);
      expect(listProducts).toHaveBeenCalledTimes(2);
      await productTable(el);
      for (const [id, available] of [
        ["p1", false],
        ["p2", false],
        ["p1:v1", true],
      ] as const) {
        const row = table.shadowRoot!.querySelector(`tr[data-row-key="${id}"]`);
        expect(row?.querySelector("wt-switch")?.checked, id).toBe(available);
      }
    });

    it("changes a variant's switch while keeping its parent's switch on", async () => {
      const setProductAvailability = vi.fn().mockResolvedValue(undefined);
      const listProducts = vi
        .fn()
        .mockResolvedValueOnce(withVariant)
        .mockRejectedValue({ code: "connection.failed" });
      const api = stubApi({ listProducts, setProductAvailability });
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      const table = await productTable(el);
      table.setExpanded("folder:c1", true);
      table.setExpanded("p1", true);
      await table.updateComplete;
      const switches =
        table.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-switch"]>("tbody wt-switch");
      expect(Array.from(switches, (control) => control.checked)).toEqual([true, true]);
      switches[1]!.focus();
      await userEvent.keyboard(" ");
      await vi.waitFor(() => expect(listProducts).toHaveBeenCalledTimes(2));
      expect(setProductAvailability).toHaveBeenCalledExactlyOnceWith("v1", false);
      expect(Array.from(switches, (control) => control.checked)).toEqual([true, false]);
      expect(switches[1]!.accessibleName).toContain("Croquettes, Half portion");
      setProductAvailability.mockRejectedValueOnce({ code: "authorization.not_permitted" });
      await userEvent.keyboard(" ");
      await vi.waitFor(() =>
        expect(
          list(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
            '[slot="row-refusal"] wt-banner[role="alert"]',
          )?.message,
        ).toContain("Croquettes, Half portion"),
      );
      expect(list(el).products[0]!.variants[0]!.available).toBe(false);
    });

    const variantValue: ProductEditorValue = {
      ...value,
      id: "v1",
      parentId: "p1",
      name: "Half portion",
      customerName: { es: "Half portion of croquettes" },
      kitchenName: "1/2 CROQ",
      description: null,
      unitId: null,
      unitPrice: null,
      categoryId: null,
      modifiers: [],
      allergens: null,
      dietaryDeclarations: null,
      inherited: {
        name: "Croquettes",
        description: { es: "Cremosas" },
        image: null,
        unitPrice: "8.50",
        takeawayVatRate: "10.00",
        unitId: "u1",
        categoryId: "c1",
        courseId: null,
        allergens: {},
        dietaryDeclarations: ["vegetarian"],
      },
    };
    const variantApi = () =>
      stubApi({
        listProducts: vi.fn().mockResolvedValue(withVariant),
        getProductEditor: vi
          .fn()
          .mockImplementation((id: string) => Promise.resolve(id === "v1" ? variantValue : value)),
      });

    it("keeps the warning out of the variant's own editor even if its live copy differs", async () => {
      const api = variantApi();
      vi.mocked(api.getProductEditor).mockResolvedValueOnce({
        ...variantValue,
        declarationMenus: [{ menuId: "lunch", name: "Lunch", live: true, queued: [] }],
      });
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(list(el), "edit-product", { productId: "v1" });
      await expect.poll(() => editor(el).value?.id).toBe("v1");
      await editor(el).updateComplete;
      expect(editor(el).shadowRoot!.querySelector("wt-banner")).toBeNull();
    });

    it.each(["save", "cancel"] as const)(
      "returns from a nested variant to its product on %s, then to the Products list",
      async (action) => {
        history.replaceState(null, "", "/products");
        const guard = new NavigationGuard(window, {
          isDirty: () => false,
          request: async (proceed) => {
            await proceed();
            return "proceeded";
          },
        });
        onTestFinished(() => guard.dispose());
        const api = variantApi();
        const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
          api,
        });
        await flush(el);
        emit(list(el), "edit-product", { productId: "p1", field: "image" });
        await expect.poll(() => editor(el).value?.id).toBe("p1");
        expect(location.search).toBe("?field=image");
        emit(editor(el), "wt-open-product", { productId: "v1" });
        await expect.poll(() => editor(el).value?.id).toBe("v1");
        expect(location.pathname).toBe("/products/product/v1");
        expect(location.search).toBe("");
        history.back();
        await expect.poll(() => editor(el).value?.id).toBe("p1");
        expect(location.search).toBe("?field=image");
        history.forward();
        await expect.poll(() => editor(el).value?.id).toBe("v1");
        if (action === "save") {
          emit(editor(el), "wt-submit", { value: variantValue });
          expect(api.updateProductEditor).toHaveBeenCalledWith("v1", expect.any(Object));
        } else emit(editor(el), "wt-cancel", {});
        await expect.poll(() => editor(el).value?.id).toBe("p1");
        emit(editor(el), "wt-cancel", {});
        await expect.poll(() => location.pathname).toBe("/products");
        await expect.poll(() => editor(el).open).toBe(false);
        expect(vi.mocked(api.getProductEditor).mock.calls).toEqual([
          ["p1"],
          ["v1"],
          ["p1"],
          ["v1"],
          ["p1"],
        ]);
      },
    );

    it.each([
      ["en", "Edit variant of: Croquettes", "Edit variant of: Croquettes renamed"],
      ["es", "Editar variante de: Croquettes", "Editar variante de: Croquettes renamed"],
    ] as const)(
      "names the variant's parent in %s and re-reads its name on reload",
      async (locale, heading, renamedHeading) => {
        const previous = currentLocale();
        onTestFinished(() => setLocale(previous));
        setLocale(locale);
        history.replaceState(null, "", "/products/product/v1");
        const api = variantApi();
        const first = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
        await flush(first.el);
        expect(
          editor(first.el).shadowRoot!.querySelector("wt-modal")!.getAttribute("heading"),
        ).toBe(heading);
        first.host.remove();
        vi.mocked(api.getProductEditor).mockResolvedValue({
          declarationMenus: [],
          ...variantValue,
          inherited: { ...variantValue.inherited!, name: "Croquettes renamed" },
        });
        const second = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
        await flush(second.el);
        expect(
          editor(second.el).shadowRoot!.querySelector("wt-modal")!.getAttribute("heading"),
        ).toBe(renamedHeading);
      },
    );

    it("opens the variant named in the address", async () => {
      history.replaceState(null, "", "/products/product/v1");
      const api = variantApi();
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      expect(api.getProductEditor).toHaveBeenCalledWith("v1");
      expect(editor(el).open).toBe(true);
      expect(editor(el).value).toEqual(variantValue);
    });

    it.each([false, true])(
      "reports a saved variant as hidden only when its closed search match excludes it (%s)",
      async (hidden) => {
        const api = variantApi();
        const saved = { ...variantValue, available: !hidden };
        vi.mocked(api.updateProductEditor).mockResolvedValue({ ...saved, declarationMenus: [] });
        if (hidden)
          vi.mocked(api.listProducts)
            .mockResolvedValueOnce(withVariant)
            .mockResolvedValue([
              {
                ...withVariant[0]!,
                variants: [{ ...withVariant[0]!.variants[0]!, available: false }],
              },
            ]);
        const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
        await flush(el);
        const search = list(el).shadowRoot!.querySelector('[name="menu-search"]')!;
        emit(search, "wt-change", { value: "Croquettes" });
        const table = await productTable(el);
        onTestFinished(() => sessionStorage.removeItem("waitron.products.table"));
        table.chooseFilter("available", ["yes"]);
        await table.updateComplete;
        expect(
          table.shadowRoot!.querySelector('tr[data-row-key="p1"]')?.getAttribute("aria-expanded"),
        ).toBe("false");
        emit(list(el), "edit-product", { productId: "v1" });
        await flush(el);
        emit(editor(el), "wt-submit", { value: saved });
        await vi.waitFor(() => expect(api.listProducts).toHaveBeenCalledTimes(2));
        await flush(el);
        const notice = list(el).shadowRoot!.querySelector('[data-test="product-saved-hidden"]');
        if (hidden) {
          expect(notice?.textContent).toContain("Croquettes, Half portion");
          notice!.querySelector<HTMLElement>("wt-button")!.click();
          await vi.waitFor(() =>
            expect(table.shadowRoot!.querySelector('tr[data-row-key="p1:v1"]')).not.toBeNull(),
          );
        } else expect(notice).toBeNull();
      },
    );

    it("opens a variant's page from its parent's variants section, and saves to the variant", async () => {
      history.replaceState(null, "", "/products/category/c1");
      const api = variantApi();
      vi.mocked(api.getProductEditor).mockResolvedValueOnce({
        declarationMenus: [],
        ...value,
        variants: withVariant[0]!.variants,
      });
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(list(el), "edit-product", { productId: "p1" });
      await flush(el);
      const variants = editor(el).shadowRoot!.querySelector("dashboard-variant-table")!;
      const actions = variants.shadowRoot!.querySelector("wt-row-actions")!;
      actions.show();
      const open = actions.querySelector<HTMLElement>('[data-test="open-0"]')!;
      expect(open.getAttribute("href")).toBe("/products/product/v1/category/c1");
      await userEvent.click(page.elementLocator(open));
      await flush(el);
      expect(editor(el).value).toEqual(variantValue);
      expect(location.pathname).toBe(open.getAttribute("href"));
      emit(editor(el), "wt-submit", { value: variantValue });
      await flush(el);
      expect(api.updateProductEditor).toHaveBeenCalledWith("v1", variantValue);
      await expect.poll(() => location.pathname).toBe("/products/product/p1/category/c1");
      await expect.poll(() => editor(el).value?.id).toBe("p1");
    });

    // Opening the variant shuts the parent's window first, and the browser reports that shut a task
    // later. Neither a report that lands while the variant is still loading, nor one that lands
    // after the variant's window is already showing, is the person cancelling.
    it("keeps a variant opened from its parent when its load outlasts the parent's window closing", async () => {
      history.replaceState(null, "", "/products");
      const api = variantApi();
      let release!: () => void;
      const loaded = new Promise<ProductEditorValue>((resolve) => {
        release = () => resolve(variantValue);
      });
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(list(el), "edit-product", { productId: "p1" });
      await flush(el);
      vi.mocked(api.getProductEditor).mockImplementation(async () => ({
        ...(await loaded),
        declarationMenus: [],
      }));
      emit(editor(el), "wt-open-product", { productId: "v1" });
      await flush(el);
      await closeReportsDelivered();
      release();
      await flush(el);
      expect(editor(el).open).toBe(true);
      expect(editor(el).value).toEqual(variantValue);
      expect(location.pathname).toBe("/products/product/v1");
    });

    it("keeps a variant opened from its parent when it loads before the closed window reports", async () => {
      history.replaceState(null, "", "/products");
      const api = variantApi();
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(list(el), "edit-product", { productId: "p1" });
      await flush(el);
      // Long enough for the parent's window to have shut, short enough to finish inside the task.
      vi.mocked(api.getProductEditor).mockImplementation(async () => {
        for (let turn = 0; turn < 30; turn++) await Promise.resolve();
        return { ...variantValue, declarationMenus: [] };
      });
      emit(editor(el), "wt-open-product", { productId: "v1" });
      await flush(el);
      await closeReportsDelivered();
      await el.updateComplete;
      expect(editor(el).open).toBe(true);
      expect(editor(el).value).toEqual(variantValue);
      expect(location.pathname).toBe("/products/product/v1");
    });

    it("names extras removed for active variants with their parent and updates names after a live replacement and reopen", async () => {
      const api = Object.assign(variantApi(), { liveData: new LiveData() });
      const offered = (id: string, name: string, productId: string) => ({
        ...extraLists[0]!,
        id,
        name,
        usage: { products: 1 },
        items: [
          { id: `${id}-item`, productId, maxQuantity: null, preselected: false, price: null },
        ],
      });
      vi.mocked(api.listExtraLists).mockResolvedValue([
        offered("first", "Affected variant list", "v1"),
        offered("second", "Affected variant list", "p1"),
        offered("archived", "Archived baseline list", "old"),
      ]);
      vi.mocked(api.listProducts).mockResolvedValue([
        {
          ...withVariant[0]!,
          variants: [
            ...withVariant[0]!.variants,
            { ...withVariant[0]!.variants[0]!, id: "old", active: false },
          ],
        },
      ]);
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(list(el), "delete-product", { productId: "p1" });
      await flush(el);
      const warning = () =>
        el.shadowRoot!.querySelector("[data-test=delete-dialog] [data-test=delete-extra-lists]");
      expect(warning()!.querySelectorAll("li")).toHaveLength(1);
      expect(warning()!.textContent).toContain("Affected variant list");
      expect(warning()!.textContent).not.toContain("Archived baseline list");
      vi.mocked(api.listExtraLists).mockResolvedValue([
        offered("latest", "Latest affected list", "v1"),
      ]);
      api.liveData.refresh();
      await vi.waitFor(() => expect(warning()!.textContent).toContain("Latest affected list"));
      expect(warning()!.textContent).not.toContain("Affected variant list");
      emit(el.shadowRoot!.querySelector("[data-test=delete-dialog]")!, "wt-close", {});
      await flush(el);
      emit(list(el), "delete-product", { productId: "v1" });
      await flush(el);
      expect(warning()!.textContent).toContain("Latest affected list");
      expect(warning()!.textContent).not.toContain("Affected variant list");
    });

    it("names only the variant's affected extras lists in its Archive warning", async () => {
      const api = variantApi();
      vi.mocked(api.listExtraLists).mockResolvedValue([
        ...[
          ["variant-list", "Archive variant sauces", "v1"],
          ["parent-list", "Archive parent sauces", "p1"],
        ].map(([id, name, productId]) => ({
          ...extraLists[0]!,
          id: id!,
          name: name!,
          usage: { products: 1 },
          items: [
            {
              id: `${id}-item`,
              productId: productId!,
              maxQuantity: null,
              preselected: false,
              price: null,
            },
          ],
        })),
      ]);
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(list(el), "delete-product", { productId: "v1" });
      await flush(el);
      const warning = el.shadowRoot!.querySelector("[data-test=delete-dialog]")!;
      expect(warning.textContent).toContain("Archive variant sauces");
      expect(warning.textContent).not.toContain("Archive parent sauces");
    });

    it("names the affected extras lists while a variant deletion is staged", async () => {
      const api = variantApi();
      vi.mocked(api.getProductEditor).mockResolvedValue({
        declarationMenus: [],
        ...value,
        variants: withVariant[0]!.variants,
      });
      vi.mocked(api.listExtraLists).mockResolvedValue(
        [
          { productId: "v1", name: "Variant extras" },
          { productId: "p1", name: "Unrelated extras" },
        ].map(({ productId, name }) => ({
          ...extraLists[0]!,
          id: productId,
          name,
          usage: { products: 1 },
          items: [
            {
              id: `${productId}-item`,
              productId,
              maxQuantity: null,
              preselected: false,
              price: null,
            },
          ],
        })),
      );
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(list(el), "edit-product", { productId: "p1" });
      await flush(el);
      const form = editor(el).shadowRoot!;
      const table = form.querySelector("dashboard-variant-table")!;
      const warning = () =>
        [...form.querySelectorAll("[data-test=delete-extra-lists] li")].map(
          (row) => row.textContent,
        );
      expect(warning()).toEqual([]);

      const actions = table.shadowRoot!.querySelector<HTMLElement & { show(): void }>(
        '[data-test="actions-0"]',
      )!;
      actions.show();
      table.shadowRoot!.querySelector<HTMLElement>('[data-test="remove-0"]')!.click();
      await editor(el).updateComplete;
      expect(warning()).toEqual(["Variant extras"]);

      actions.show();
      table.shadowRoot!.querySelector<HTMLElement>('[data-test="restore-0"]')!.click();
      await editor(el).updateComplete;
      expect(warning()).toEqual([]);
    });

    it("confirms a variant's Archive and switches the variant off through its own write", async () => {
      history.replaceState(null, "", "/products");
      const api = variantApi();
      // Sold out as well, so a write that resets availability while removing is caught.
      vi.mocked(api.getProductEditor).mockImplementation((id: string) =>
        Promise.resolve({
          ...(id === "v1" ? { ...variantValue, available: false } : value),
          declarationMenus: [],
        }),
      );
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(list(el), "delete-product", { productId: "v1" });
      await el.updateComplete;
      const before = currentLocale();
      setLocale("en-GB");
      el.requestUpdate();
      await el.updateComplete;
      try {
        expect(deleteModal(el).heading).toBe("Delete Half portion?");
        expect(deleteBody(el)).toContain(
          "The till stops offering the variant. Its past sales are kept.",
        );
        expect(irreversible(el)).toBe("This can't be undone.");
        expect(deleteConfirm(el).textContent!.trim()).toBe("Delete");
        setLocale("es");
        el.requestUpdate();
        await el.updateComplete;
        expect(deleteModal(el).heading).toBe("¿Eliminar Half portion?");
        expect(deleteBody(el)).toContain(
          "La caja deja de ofrecer la variante. Sus ventas pasadas se conservan.",
        );
        expect(irreversible(el)).toBe("Esta acción no se puede deshacer.");
      } finally {
        setLocale(before);
        el.requestUpdate();
        await el.updateComplete;
      }
      const confirm = deleteConfirm(el);
      expect(confirm.textContent!.trim()).toBe(t("action.delete"));
      confirm.click();
      await flush(el);
      expect(api.getProductEditor).toHaveBeenCalledWith("v1");
      expect(api.updateProductEditor).toHaveBeenCalledOnce();
      expect(api.updateProductEditor).toHaveBeenCalledWith("v1", {
        ...variantValue,
        active: false,
        available: false,
      });
      expect(deleteDialog(el)?.open).toBe(false);
    });

    it("says how many menus a variant comes off, asking about the variant itself", async () => {
      history.replaceState(null, "", "/products");
      const before = currentLocale();
      setLocale("en-GB");
      onTestFinished(() => setLocale(before));
      const api = variantApi();
      (api as unknown as Record<string, unknown>).countProductMenus = vi.fn().mockResolvedValue(2);
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(list(el), "delete-product", { productId: "v1" });
      await flush(el);
      expect(api.countProductMenus).toHaveBeenCalledWith(["v1"], "delete");
      expect(deleteBody(el)).toBe(
        "The till stops offering the variant. Its past sales are kept. It comes off the 2 menus it is on.",
      );
    });

    it("reports a failed reload after a written archive as a load failure", async () => {
      history.replaceState(null, "", "/products");
      const api = variantApi();
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      vi.mocked(api.listProducts).mockRejectedValue({ code: "menu.not_found" });
      emit(list(el), "delete-product", { productId: "v1" });
      await flush(el);
      deleteConfirm(el).click();
      await flush(el);
      expect(api.updateProductEditor).toHaveBeenCalledOnce();
      expect(api.updateProductEditor).toHaveBeenCalledWith("v1", {
        ...variantValue,
        active: false,
      });
      expect(
        (await productTable(el)).shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")
          ?.textContent,
      ).toContain(codeMessage("menu.not_found"));
      expect(deleteDialog(el)?.open ?? false).toBe(false);
      expect((el as unknown as { busy: boolean }).busy).toBe(false);
    });

    it("names the extras lists that refuse a save inside the variant's own editor", async () => {
      history.replaceState(null, "", "/products/product/v1");
      const api = variantApi();
      vi.mocked(api.getProductEditor).mockResolvedValue({ ...variantValue, declarationMenus: [] });
      vi.mocked(api.updateProductEditor).mockRejectedValue({
        code: "product.offered_as_extra",
        params: {
          field: "active",
          extraLists: [
            { id: "ex-1", name: "Sauces" },
            { id: "ex-2", name: "Toppings" },
          ],
        },
        status: 409,
      });
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(editor(el), "wt-submit", { value: { ...variantValue, active: false } });
      await flush(el);
      expect(api.updateProductEditor).toHaveBeenCalledWith(
        "v1",
        expect.objectContaining({ active: false }),
      );
      expect(editor(el).open).toBe(true);
      await editor(el).updateComplete;
      expect(await bottomOf(editor(el))).toBe(
        `${codeMessage("product.offered_as_extra")} Sauces, Toppings`,
      );
      expect((el as unknown as { busy: boolean }).busy).toBe(false);
      expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
    });
  });

  describe("the Add to menus step after a create", () => {
    async function create(api: DashboardApi): Promise<ProductsScreen> {
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(list(el), "add-product", { categoryId: null });
      await el.updateComplete;
      emit(editor(el), "wt-submit", { value: value as ProductEditorInput });
      await flush(el);
      await flush(el);
      return el;
    }
    const place = (el: ProductsScreen, menuId: string, sectionId: string) =>
      step(el).shadowRoot!.querySelector<HTMLInputElement>(
        `fieldset[data-menu="${menuId}"] input[value="${sectionId}"]`,
      )!;
    async function choose(el: ProductsScreen, ...places: [string, string][]): Promise<void> {
      for (const [menuId, sectionId] of places) {
        place(el, menuId, sectionId).click();
        await step(el).updateComplete;
      }
    }
    const control = (el: ProductsScreen, test: string) =>
      step(el).shadowRoot!.querySelector<HTMLElement>(`[data-test="${test}"]`)!;

    for (const partial of [false, true]) {
      it(`W69 placement ${partial ? "partial" : "complete"} success commits accepted destinations before closing`, async () => {
        const { el: leaveHost } = await mountWidget<PlacementLeaveHost>(
          "placement-leave-test-host",
          {},
        );
        const leave = leaveHost.leave.coordinator;
        const register = (event: Event) => {
          (event as CustomEvent<{ accept: (value: typeof leave) => void }>).detail.accept(leave);
        };
        document.addEventListener("wt-leave-coordinator", register);
        onTestFinished(() => {
          document.removeEventListener("wt-leave-coordinator", register);
          leaveHost.leave.forceReset();
        });
        const api = stubApi({
          addSectionProducts: vi
            .fn()
            .mockImplementation((id: string) =>
              partial && id === "s-drinks"
                ? Promise.reject({ code: "server.internal" })
                : Promise.resolve({ added: 1 }),
            ),
        });
        const el = await create(api);
        await choose(el, ["cat-a", "root-a"], ["cat-a", "s-drinks"]);
        expect(leave.isDirty()).toBe(true);
        const picker = step(el);
        let committed: { ids: string[]; open: boolean; dirty: boolean } | undefined;
        const original = (picker as AddToMenus & { commitAdded?: (ids: string[]) => void })
          .commitAdded;
        if (original)
          vi.spyOn(
            picker as AddToMenus & { commitAdded: (ids: string[]) => void },
            "commitAdded",
          ).mockImplementation((ids) => {
            original.call(picker, ids);
            committed = { ids, open: picker.open, dirty: leave.isDirty([picker]) };
          });
        control(el, "add-to-menus").click();
        await flush(el);
        await flush(el);
        expect(committed).toEqual({
          ids: partial ? ["root-a"] : ["root-a", "s-drinks"],
          open: true,
          dirty: partial,
        });
        expect(picker.open).toBe(partial);
        if (partial) {
          expect(place(el, "cat-a", "root-a").checked).toBe(false);
          expect(place(el, "cat-a", "s-drinks").checked).toBe(true);
          control(el, "skip").click();
          await leaveHost.updateComplete;
          const q = leaveHost.shadowRoot!.querySelector("wt-unsaved-changes")!;
          await q.updateComplete;
          expect(q.open).toBe(true);
          q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
          await closeReportsDelivered();
          expect(picker.open).toBe(true);
        } else expect(leave.isDirty()).toBe(false);
      });
    }

    it("follows a saved create with the step, naming the product and each section by staff and internal names", async () => {
      const api = stubApi();
      const el = await create(api);
      expect(editor(el).open).toBe(false);
      expect(step(el).open).toBe(true);
      expect(api.getMenuStructures).toHaveBeenCalledExactlyOnceWith();
      expect(api.getMenuStructure).not.toHaveBeenCalled();
      const text = step(el).shadowRoot!.textContent!;
      expect(step(el).productName).toBe("Croquettes");
      expect(step(el).shadowRoot!.querySelector("wt-modal")!.getAttribute("heading")).not.toMatch(
        /caseras|CROQUETTES/,
      );
      expect(text).toContain("Dishes");
      expect(text).toContain("ES drinks");
      expect(text).toContain("Drinks list");
      expect(text).toContain("Beer list");
      expect(text).not.toContain("Cold ES drinks");
      expect(text).not.toContain("Cervezas de barril");
      expect(place(el, "cat-a", "root-a")).not.toBeNull();
    });

    it("adds the product once to each chosen section, only after the product is saved", async () => {
      const calls: string[] = [];
      const api = stubApi({
        createProductEditor: vi.fn().mockImplementation(() => {
          calls.push("create");
          return Promise.resolve({ ...value, id: "new" });
        }),
        addSectionProducts: vi.fn().mockImplementation((id: string) => {
          calls.push(`add:${id}`);
          return Promise.resolve({ added: 1 });
        }),
      });
      const el = await create(api);
      expect(api.addSectionProducts).not.toHaveBeenCalled();
      // Drinks is chosen on BOTH menus: it is one list, so it is asked for once.
      await choose(el, ["cat-b", "s-drinks"], ["cat-b", "root-b"], ["cat-a", "s-beer"]);
      control(el, "add-to-menus").click();
      await flush(el);
      await flush(el);
      expect(calls).toEqual(["create", "add:s-drinks", "add:s-beer", "add:root-b"]);
      expect(api.addSectionProducts).toHaveBeenCalledWith("s-drinks", ["new"]);
      expect(api.addSectionProducts).toHaveBeenCalledWith("s-beer", ["new"]);
      expect(api.addSectionProducts).toHaveBeenCalledWith("root-b", ["new"]);
      expect(step(el).open).toBe(false);
    });

    it("keeps the saved product when one section refuses it, says so apart from a save failure, and still tries the rest", async () => {
      const api = stubApi({
        addSectionProducts: vi
          .fn()
          .mockImplementation((id: string) =>
            id === "s-drinks"
              ? Promise.reject({ code: "server.internal" })
              : Promise.resolve({ added: 1 }),
          ),
      });
      const el = await create(api);
      await choose(el, ["cat-a", "root-a"], ["cat-a", "s-drinks"], ["cat-a", "s-beer"]);
      control(el, "add-to-menus").click();
      await flush(el);
      await flush(el);
      expect(vi.mocked(api.addSectionProducts).mock.calls.map(([id]) => id)).toEqual([
        "root-a",
        "s-drinks",
        "s-beer",
      ]);
      expect(api.createProductEditor).toHaveBeenCalledOnce();
      expect(api.updateProductEditor).not.toHaveBeenCalled();
      expect(step(el).open).toBe(true);
      const alert = control(el, "placement-error");
      expect(alert.textContent).toContain("Croquettes could not be added to Drinks list.");
      expect(alert.textContent).toContain("Drinks list");
      expect(alert.textContent).not.toContain("Beer list");
      expect(alert.textContent).toContain(codeMessage("server.internal"));
      expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
      expect(editor(el).open).toBe(false);
      expect(editor(el).fieldErrors).toEqual({});
    });

    it("sends every chosen section's addition at once, and lists refusals in the order the places are shown", async () => {
      let refuseFirst!: (error: unknown) => void;
      const api = stubApi({
        addSectionProducts: vi.fn().mockImplementation((id: string) => {
          if (id === "root-a") return new Promise((_, reject) => (refuseFirst = reject));
          if (id === "s-drinks") return Promise.reject({ code: "server.internal" });
          return Promise.resolve({ added: 1 });
        }),
      });
      const el = await create(api);
      await choose(el, ["cat-a", "root-a"], ["cat-a", "s-drinks"], ["cat-a", "s-beer"]);
      control(el, "add-to-menus").click();
      await flush(el);
      expect(vi.mocked(api.addSectionProducts).mock.calls.map(([id]) => id)).toEqual([
        "root-a",
        "s-drinks",
        "s-beer",
      ]);
      expect(step(el).busy).toBe(true);
      refuseFirst({ code: "menu_section.membership_invalid" });
      await flush(el);
      expect(step(el).busy).toBe(false);
      expect(step(el).failures).toEqual([
        { sectionId: "root-a", reason: codeMessage("menu_section.membership_invalid") },
        { sectionId: "s-drinks", reason: codeMessage("server.internal") },
      ]);
    });

    it("takes destination menus and structures from the same answer when the menu list changed", async () => {
      const api = stubApi({ listMenus: vi.fn().mockResolvedValue([menus[0]]) });
      const el = await create(api);
      expect(place(el, "cat-b", "root-b")).not.toBeNull();
      expect(step(el).shadowRoot!.textContent).toContain("Drinks list");
    });

    it("sends nothing and changes nothing when the step is skipped", async () => {
      const api = stubApi();
      const el = await create(api);
      await choose(el, ["cat-a", "s-drinks"]);
      control(el, "skip").click();
      await flush(el);
      expect(step(el).open).toBe(false);
      expect(api.addSectionProducts).not.toHaveBeenCalled();
      expect(api.createProductEditor).toHaveBeenCalledOnce();
      expect(api.updateProductEditor).not.toHaveBeenCalled();
      expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
    });

    it("reports menus that fail to load as a load failure, with the product still saved", async () => {
      const api = Object.assign(stubApi(), { liveData: new LiveData() });
      vi.mocked(api.getMenuStructures).mockRejectedValueOnce({ code: "server.internal" });
      const el = await create(api);
      expect(editor(el).open).toBe(false);
      expect(step(el).open).toBe(true);
      expect(control(el, "load-error").textContent).toContain(t("menus.load_error"));
      expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
      const retry = control(el, "load-error").querySelector<HTMLElement>("[data-first-read-retry]");
      expect(retry).not.toBeNull();
      retry!.click();
      await vi.waitFor(() => expect(place(el, "cat-a", "root-a")).not.toBeNull());
      expect(api.getMenuStructures).toHaveBeenCalledTimes(2);
      expect(api.createProductEditor).toHaveBeenCalledOnce();
      expect(api.addSectionProducts).not.toHaveBeenCalled();
    });

    it("offers the menus once the server answers again after they failed to load", async () => {
      const api = Object.assign(
        stubApi({ getMenuStructures: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
        { liveData: new LiveData() },
      );
      const el = await create(api);
      await vi.waitFor(() =>
        expect(control(el, "load-error").textContent).toContain(
          readStateCopy(currentLocale()).unreachable,
        ),
      );
      vi.mocked(api.getMenuStructures).mockRejectedValueOnce({ code: "connection.failed" });
      api.liveData.refresh();
      await vi.waitFor(() => expect(api.getMenuStructures).toHaveBeenCalledTimes(2));
      await flush(el);
      expect(control(el, "load-error")).not.toBeNull();
      vi.mocked(api.getMenuStructures).mockResolvedValue(
        menus.map((menu) => ({ menu, structure: structures[menu.id]! })),
      );
      api.liveData.refresh();
      await vi.waitFor(() => expect(control(el, "load-error")).toBeNull());
      await step(el).updateComplete;
      expect(place(el, "cat-a", "root-a")).not.toBeNull();
    });

    it("does not follow a save of an existing product with the step", async () => {
      const api = stubApi();
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
      await flush(el);
      emit(list(el), "edit-product", { productId: "p1" });
      await flush(el);
      emit(editor(el), "wt-submit", { value });
      await flush(el);
      expect(api.updateProductEditor).toHaveBeenCalledOnce();
      expect(editor(el).open).toBe(false);
      expect(step(el)?.open ?? false).toBe(false);
      expect(api.getMenuStructures).not.toHaveBeenCalled();
    });
  });

  it.each([
    {
      title: "uses the configured default when the dashboard language is disabled",
      config: { defaultLanguage: "es", languages: ["es"] },
      want: "/ ud",
    },
    {
      title: "keeps the configured default when the enabled-language read is empty",
      config: { defaultLanguage: "es", languages: [] },
      want: "/ ud",
    },
    {
      title: "uses the dashboard language before the first enabled language",
      config: { defaultLanguage: "en", languages: ["es", "en"] },
      want: "/ en-unit",
    },
  ])("renders the unit label ($title)", async ({ config, want }) => {
    const before = currentLocale();
    setLocale("en-GB");
    onTestFinished(() => setLocale(before));
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
      api: stubApi({
        getContentLanguages: vi.fn().mockResolvedValue(config),
        listProducts: vi.fn().mockResolvedValue([
          {
            ...products[0]!,
            categoryId: null,
            unit: { ...products[0]!.unit, abbreviation: { es: "ud", en: "en-unit" } },
          },
        ]),
      }),
    });
    await flush(el);
    await list(el).updateComplete;
    const productList = list(el).shadowRoot!.querySelector("dashboard-product-list")!;
    await productList.updateComplete;
    const table = productList.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    expect(table.shadowRoot!.querySelector('[data-test="price-unit"]')!.textContent!.trim()).toBe(
      want,
    );
  });

  it("opens the product named in the address only once every read has answered", async () => {
    const before = location.href;
    onTestFinished(() => history.replaceState(null, "", before));
    history.replaceState(null, "", "/products/product/p1");
    let resolveUnits!: (value: never[]) => void;
    const api = stubApi({
      listUnits: vi.fn(() => new Promise<never[]>((resolve) => (resolveUnits = resolve))),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await vi.waitFor(() => expect(list(el).products).toEqual(products));
    await flush(el);
    expect(api.getProductEditor).not.toHaveBeenCalled();
    resolveUnits([]);
    await vi.waitFor(() => expect(api.getProductEditor).toHaveBeenCalledWith("p1"));
  });

  it("keeps search and one Add visible while Products loads", async () => {
    const pending: ((value: Product[]) => void)[] = [];
    const api = stubApi({
      listProducts: vi.fn(() => new Promise<Product[]>((resolve) => pending.push(resolve))),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    const table = await productTable(el);
    const visibleAddButtons = () =>
      [...el.shadowRoot!.querySelectorAll('[data-test="add-product"]')].filter((button) =>
        button.checkVisibility(),
      );
    expect(table.loading).toBe(true);
    expect(table.shadowRoot!.querySelector(".table-toolbar")?.checkVisibility()).toBe(true);
    expect(visibleAddButtons()).toHaveLength(1);
    for (const resolve of pending) resolve([]);
    await vi.waitFor(() => expect(!table.loading && table.checkVisibility()).toBe(true));
    expect(visibleAddButtons()).toHaveLength(1);
  });
});

it.each([true, false])("hands report.export (%s) to the product list", async (canExport) => {
  const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
    api: stubApi(),
    canExport,
  });
  await flush(el);
  expect(list(el).canExport).toBe(canExport);
});

it("reads and writes the opened category in the address", async () => {
  history.replaceState(null, "", "/products/category/c1");
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => push.mockRestore());
  const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
    api: stubApi(),
  });
  await flush(el);
  const browser = el.shadowRoot!.querySelector("dashboard-product-browser")!;
  expect(browser.categoryId).toBe("c1");
  emit(browser, "open-category", { categoryId: "b" });
  await el.updateComplete;
  expect(location.pathname).toBe("/products/category/b");
  emit(browser, "open-category", { categoryId: null });
  await el.updateComplete;
  expect(location.pathname).toBe("/products");
  expect(push).not.toHaveBeenCalled();
});

describe("menu-screen sticky headings", () => {
  async function mountBounded(props: Partial<ProductsScreen>, api = stubApi()) {
    const { el, host } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
      api,
      ...props,
    });
    host.style.display = "flex";
    host.style.flexDirection = "column";
    host.style.height = "600px";
    await flush(el);
    return { el, host };
  }

  it("offers Add product when no menu exists", async () => {
    const { el } = await mountBounded({}, stubApi({ listMenus: vi.fn().mockResolvedValue([]) }));
    expect(list(el)).not.toBeNull();
    expect(list(el).canAddProduct).toBe(true);
    expect(el.shadowRoot!.querySelector("[data-test=no-menu]")).toBeNull();
  });
});

describe("media editor entry", () => {
  it("opens the existing product editor with focus on its photo control", async () => {
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
      api: stubApi(),
    });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1", field: "image" });
    await expect.poll(() => editor(el).open).toBe(true);
    await expect
      .poll(() => {
        const upload = editor(el).shadowRoot!.querySelector("dashboard-image-upload");
        return upload?.shadowRoot?.activeElement?.getAttribute("data-test");
      })
      .toBe("choose-image");
    expect(editor(el).shadowRoot!.querySelectorAll("dashboard-image-upload")).toHaveLength(1);
  });
  it("honours a photo deep link from the Structure menu", async () => {
    const old = location.href;
    try {
      history.replaceState(null, "", "/products/product/p1?field=image");
      const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
        api: stubApi(),
      });
      await expect.poll(() => editor(el).open).toBe(true);
      await expect
        .poll(() =>
          editor(el)
            .shadowRoot!.querySelector("dashboard-image-upload")
            ?.shadowRoot?.activeElement?.getAttribute("data-test"),
        )
        .toBe("choose-image");
    } finally {
      history.replaceState(null, "", old);
    }
  });
});

it("clears the photo entry target when the product editor closes", async () => {
  history.replaceState(null, "", "/products/product/p1?field=image");
  const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
    api: stubApi(),
  });
  await flush(el);
  await expect.poll(() => editor(el).open).toBe(true);
  expect(new URL(location.href).searchParams.get("field")).toBe("image");
  emit(editor(el), "wt-cancel", {});
  await expect.poll(() => editor(el).open).toBe(false);
  expect(new URL(location.href).searchParams.get("field")).toBeNull();
});

it("closing a guarded linked product retires its field query before opening another editor", async () => {
  history.replaceState(null, "", "/products");
  const guard = new NavigationGuard(window, {
    isDirty: () => false,
    request: async (proceed) => {
      await proceed();
      return "proceeded";
    },
  });
  onTestFinished(() => guard.dispose());
  const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", {
    api: stubApi(),
  });
  await flush(el);
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => push.mockRestore());
  await guard.write("/products/product/p1?field=name");
  await expect.poll(() => editor(el).value?.id).toBe("p1");
  expect(location.search).toBe("?field=name");
  expect(push).toHaveBeenCalledOnce();
  emit(editor(el), "wt-cancel", {});
  await expect.poll(() => location.pathname).toBe("/products");
  expect(location.search).toBe("");
  emit(list(el), "edit-product", { productId: "p1" });
  await expect.poll(() => editor(el).open).toBe(true);
  expect(editor(el).initialField).toBe("");
});

it("waits for the venue's dine-in VAT rate before enabling Add product", async () => {
  let resolve!: (value: MenuSettingsAnswer) => void;
  const pending = new Promise<MenuSettingsAnswer>((yes) => {
    resolve = yes;
  });
  const api = stubApi({ getMenuSettings: vi.fn(() => pending) });
  const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
  await expect.poll(() => editor(el)?.units.length).toBeGreaterThan(0);
  await expect.poll(() => editor(el)?.locales.length).toBeGreaterThan(0);
  await flush(el);
  const add = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    '.heading [data-test="add-product"]',
  )!;
  expect(add.disabled).toBe(true);
  add.click();
  await el.updateComplete;
  expect(editor(el).open).toBe(false);
  resolve({
    defaultTakeawayVatRate: "10.00",
    defaultColor: null,
    takeawayVat: false,
    vatRates: ["0.00", "4.00", "10.00", "21.00"],
    dineInVatRate: "10.00",
    takeawayVatToday: null,
  });
  await pending;
  await flush(el);
  expect(add.disabled).toBe(false);
  add.click();
  await flush(el);
  expect(editor(el).open).toBe(true);
  expect(editor(el).shadowRoot!.querySelector('[name="tax"]')).toBeNull();
  expect(editor(el).shadowRoot!.querySelector("[data-test=dine-in-vat]")!.textContent!.trim()).toBe(
    "Eaten here: 10% (all food and drink)",
  );
});

it("paints All products' square, an uncategorised product and a new product's inherited colour with the venue default, and repaints them on a live answer", async () => {
  const liveData = new LiveData();
  const loose: Product = {
    ...products[0]!,
    id: "p2",
    name: "Artesian water",
    categoryId: null,
  };
  const api = Object.assign(
    stubApi({
      getMenuSettings: vi.fn().mockResolvedValue({ defaultColor: "red" }),
      listProducts: vi.fn().mockResolvedValue([...products, loose]),
    }),
    { liveData },
  );
  const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
  await flush(el);
  const fills = async () => {
    const root = (await productTable(el)).shadowRoot!;
    const fill = (selector: string) =>
      getComputedStyle(root.querySelector<HTMLElement>(selector)!).backgroundColor;
    return [
      fill('[data-test="color-root"] [part~="color-swatch"]'),
      fill('[data-test="color-p2"] [data-test="thumb-placeholder"]'),
    ];
  };
  await expect.poll(fills).toEqual(Array(2).fill(paletteFill(el.shadowRoot!, "red")));
  emit(list(el), "add-product", { categoryId: null });
  await el.updateComplete;
  await editor(el).updateComplete;
  const inherited = () =>
    editor(el)
      .shadowRoot!.querySelector("wt-colour-chooser")!
      .shadowRoot!.querySelector(".trigger .swatch")!
      .getAttribute("style");
  expect(inherited()).toContain("--wt-color-palette-red");

  vi.mocked(api.getMenuSettings).mockResolvedValue({
    defaultTakeawayVatRate: "10.00",
    defaultColor: "blue",
    takeawayVat: false,
    vatRates: ["0.00", "4.00", "10.00", "21.00"],
    dineInVatRate: "10.00",
    takeawayVatToday: null,
  });
  liveData.refresh();
  await expect.poll(fills).toEqual(Array(2).fill(paletteFill(el.shadowRoot!, "blue")));
  await editor(el).updateComplete;
  expect(inherited()).toContain("--wt-color-palette-blue");
});

it("reads the venue's default into a new editor without replacing an open draft", async () => {
  const liveData = new LiveData();
  const api = Object.assign(
    stubApi({
      getMenuSettings: vi.fn().mockResolvedValue({
        defaultTakeawayVatRate: "4.00",
        defaultColor: null,
        takeawayVat: true,
        vatRates: ["0.00", "4.00", "10.00", "21.00"],
        dineInVatRate: "10.00",
      }),
    }),
    { liveData },
  );
  const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
  await flush(el);
  emit(list(el), "add-product", { categoryId: null });
  await el.updateComplete;
  await editor(el).updateComplete;
  const tax = () =>
    editor(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      '[name="takeaway-tax"]',
    )!;
  expect(tax().value).toBe("4.00");
  tax().dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: "0.00" },
      bubbles: true,
      composed: true,
    }),
  );
  await editor(el).updateComplete;
  vi.mocked(api.getMenuSettings).mockResolvedValue({
    defaultTakeawayVatRate: "21.00",
    defaultColor: null,
    takeawayVat: true,
    vatRates: ["0.00", "4.00", "10.00", "21.00"],
    dineInVatRate: "10.00",
    takeawayVatToday: null,
  });
  liveData.refresh();
  await expect.poll(() => vi.mocked(api.getMenuSettings).mock.calls.length).toBe(2);
  await flush(el);
  await editor(el).updateComplete;
  expect(tax().value).toBe("0.00");
  emit(editor(el), "wt-cancel", {});
  await flush(el);
  emit(list(el), "add-product", { categoryId: null });
  await el.updateComplete;
  await editor(el).updateComplete;
  expect(tax().value).toBe("21.00");
});

it.each([true, false])(
  "hands the editor whether the venue's region charges takeaway its own VAT rate (%s)",
  async (takeawayVat) => {
    const api = stubApi({
      getMenuSettings: vi.fn().mockResolvedValue({ defaultColor: null, takeawayVat }),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    expect(editor(el).takeawayVat).toBe(takeawayVat);
  },
);

it.each(["/products/product/p1", "/products/product/v1", "/products/product/p1/edit-variant/v1"])(
  "clears the address %s when its product was deleted",
  async (address) => {
    history.replaceState(null, "", address);
    const api = stubApi({ listProducts: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    expect(api.getProductEditor).not.toHaveBeenCalled();
    expect(location.pathname).toBe("/products");
    expect(editor(el).open).toBe(false);
    expect(el.shadowRoot!.querySelector("dashboard-product-details")).toBeNull();
  },
);

it("A462 Products root closure clears category URL through native tree events", async () => {
  const previousUrl = location.href;
  onTestFinished(() => history.replaceState(null, "", previousUrl));
  history.replaceState(null, "", "/products");
  localStorage.clear();
  localStorage.setItem("waitron.products.view", "tree");
  sessionStorage.clear();
  const api = stubApi({
    listProducts: vi.fn().mockResolvedValue([{ ...products[0]!, categoryId: "b" }]),
    listCategories: vi.fn().mockResolvedValue([
      { id: "d", name: "Drinks", parentId: null, color: null },
      { id: "b", name: "Beer", parentId: "d", color: null },
    ]),
  });
  const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
  await vi.waitFor(() => expect(list(el)?.categories).toHaveLength(2));
  const table = await productTable(el);
  const root = table.shadowRoot!;
  for (const key of ["folder:d", "folder:b"]) {
    root.querySelector<HTMLButtonElement>(`tr[data-row-key="${key}"] .row-activate`)!.click();
    await el.updateComplete;
    await productTable(el);
  }
  expect(list(el).categoryId).toBe("b");
  expect(location.pathname).toBe("/products/category/b");
  const search = list(el).shadowRoot!.querySelector('[name="menu-search"]')!;
  emit(search, "wt-change", { value: "Beer" });
  await productTable(el);
  for (let i = 0; i < 2; i++) {
    root.querySelector<HTMLButtonElement>('tr[data-row-key="folder:b"] .row-activate')!.click();
    await productTable(el);
    expect(list(el).categoryId).toBe("b");
    expect(location.pathname).toBe("/products/category/b");
  }
  emit(search, "wt-change", { value: "" });
  await productTable(el);
  const sent: unknown[] = [];
  list(el).addEventListener("open-category", (event) => sent.push((event as CustomEvent).detail));
  const toggle = root.querySelector<HTMLButtonElement>('tr[data-row-key="root"] .tree-toggle');
  expect(toggle).not.toBeNull();
  toggle!.click();
  await el.updateComplete;
  await productTable(el);
  expect(sent).toEqual([{ categoryId: null }]);
  expect(list(el).categoryId).toBeNull();
  expect(location.pathname).toBe("/products");
  expect(root.querySelectorAll("tr[data-row-key]")).toHaveLength(1);
  expect(editor(el).open).toBe(false);
  expect(api.createProductEditor).not.toHaveBeenCalled();
  expect(api.updateProductEditor).not.toHaveBeenCalled();
});

it.each(["allergen.kinds_required", "allergen.invalid_kind"])(
  "places %s beside the product allergen picker",
  async (code) => {
    const api = stubApi({
      updateProductEditor: vi
        .fn()
        .mockRejectedValue({ code, params: { code: "gluten" }, status: 400 }),
    });
    const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
    await flush(el);
    emit(list(el), "edit-product", { productId: "p1" });
    await flush(el);
    emit(editor(el), "wt-submit", { value });
    await flush(el);
    expect(editor(el).fieldErrors).toEqual({ allergens: codeMessage(code) });
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  },
);

it("tells the product list and editor whether the region charges takeaway its own VAT rate", async () => {
  const api = stubApi({
    getMenuSettings: vi.fn().mockResolvedValue({
      defaultColor: null,
      takeawayVat: true,
    }),
  });
  const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
  await flush(el);
  await list(el).updateComplete;
  const productList = list(el).shadowRoot!.querySelector<HTMLElement & { takeawayVat: boolean }>(
    "dashboard-product-list",
  )!;
  expect([productList.takeawayVat, editor(el).takeawayVat]).toEqual([true, true]);
});

it("retries creating a coloured category from product search without reading courses or saving the product", async () => {
  const saved: CategorySummary = {
    id: "hot",
    name: "Hot dishes",
    parentId: "c1",
    color: "red",
  };
  const liveData = new LiveData();
  const api = Object.assign(stubApi({ createCategory: vi.fn().mockResolvedValue(saved) }), {
    liveData,
  });
  vi.mocked(api.createCategory)
    .mockRejectedValueOnce({ code: "category.not_found", params: { categoryId: "c1" } })
    .mockRejectedValueOnce({ code: "category.name_taken" });
  const { el } = await mountWidget<ProductsScreen>("dashboard-products-screen", { api });
  await flush(el);
  emit(list(el), "edit-product", { productId: "p1" });
  await flush(el);
  const product = editor(el);
  const name = product
    .shadowRoot!.querySelector('[name="name"]')!
    .shadowRoot!.querySelector("input")!;
  await userEvent.fill(name, "Fried croquettes");
  const category = product.shadowRoot!.querySelector<HTMLElement>('[name="primary"]')!;
  category.focus();
  await userEvent.keyboard("Hot dishes{Enter}");
  const root = el.shadowRoot!.querySelector("dashboard-category-create-form")!.shadowRoot!;
  expect(root.querySelector("wt-modal")!.heading).toBe(t("folders.add_category"));
  const categoryName = root.querySelector("wt-input")!;
  const inside = root.querySelector("wt-combobox")!;
  expect(categoryName.value).toBe("Hot dishes");
  expect(inside.value).toBe("c1");
  const colour = root.querySelector("wt-colour-chooser")!;
  colour.show();
  colour.shadowRoot!.querySelector<HTMLElement>('[data-value="red"]')!.click();
  const courses = vi.mocked(api.listCourses).mock.calls.length;
  const add = root.querySelector<HTMLElement>('[data-test="add"]')!;
  await userEvent.click(add);
  await expect.poll(() => inside.error).toBe(codeMessage("category.not_found"));
  expect(categoryName.error).toBe("");
  await userEvent.click(add);
  await expect.poll(() => categoryName.error).toBe(codeMessage("category.name_taken"));
  expect(inside.error).toBe("");
  expect(root.querySelector("wt-form-actions")!.error).toBe("");
  await userEvent.click(add);
  await expect.poll(() => product.currentValue.categoryId).toBe(saved.id);
  const request = { name: "Hot dishes", parentId: "c1", color: "red" };
  expect(vi.mocked(api.createCategory).mock.calls).toEqual([[request], [request], [request]]);
  expect(category.shadowRoot!.querySelector(".value")!.textContent!.trim()).toBe(
    "Appetizers › Hot dishes",
  );
  expect(product.currentValue.name).toBe("Fried croquettes");
  await flush(el);
  expect(api.listCourses).toHaveBeenCalledTimes(courses);
  const refreshed = { ...saved, name: "Grilled dishes" };
  vi.mocked(api.listCategories).mockResolvedValue([...categories, refreshed]);
  liveData.invalidate([{ type: "categories", id: saved.id }]);
  await expect.poll(() => product.categories).toEqual([...categories, refreshed]);
  await userEvent.click(
    product.shadowRoot!.querySelector<HTMLElement>('wt-button[slot="cancel"]')!,
  );
  await expect.poll(() => product.open).toBe(false);
  expect(list(el).categories).toContainEqual(refreshed);
  expect(api.updateProductEditor).not.toHaveBeenCalled();
});
