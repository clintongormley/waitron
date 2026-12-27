// The browser coordinates view changes, edits and saves with the folder Rename address.
// itemEditLink tests cover Ctrl-, Cmd- and middle-click.
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { tableNoMatches } from "@waitron/dashboard-kit";
import { registerIcons } from "@waitron/ui";
import { chooseOption, chooseOptions } from "@waitron/ui/src/test-helpers.js";
import { TEXT_130_SHEET } from "@waitron/ui/test/venue-theme-fixture.js";
import { DASHBOARD_ICONS } from "../icons.js";
import {
  cleanupWidgets,
  computedLength,
  paletteFill,
  dialogClosed,
  dialogMessageOf,
  mountWidget,
} from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { en, es } from "../i18n/strings.js";
import type { DashboardApi, Product } from "../api/client.js";
import type { CategorySummary } from "../api/catalog-api.js";
import type { RoutingModel } from "@waitron/venue-service/routing";
import type { ProductBrowser } from "./product-browser.js";
import "./product-browser.js";
import { ROOT_KEY } from "./product-list.js";
registerIcons(DASHBOARD_ICONS);
afterEach(cleanupWidgets);
beforeEach(async () => {
  if (innerWidth !== 1280 || innerHeight !== 844) await page.viewport(1280, 844);
  sessionStorage.clear();
  localStorage.clear();
  localStorage.setItem("waitron.products.view", "tree");
  setLocale("en-GB");
});
export const folder = (id: string, name: string, parentId: string | null): CategorySummary => ({
  id,
  name,
  parentId,
  color: null,
});
export const CATEGORIES = [
  folder("d", "Drinks", null),
  folder("b", "Beer", "d"),
  folder("f", "Food", null),
];
const product = (id: string, name: string, categoryId: string | null, active = true): Product => ({
  id,
  name,
  categoryId,
  active,
  modifiers: [],
  customerName: null,
  unitId: "u",
  unit: {
    staffName: "Staff unit",
    staffAbbreviation: "su",
    id: "u",
    name: { en: "Each" },
    abbreviation: { en: "ea" },
    precision: 0,
  },
  description: null,
  kitchenName: null,
  dietaryDeclarations: [],
  pricingUnit: "each",
  unitPrice: "2.00",
  takeawayVatRate: "10.00",
  available: true,
  ordering: "public",
  allergens: null,
  diet: { vegan: "unknown", vegetarian: "unknown", contains: [] },
  dietOverride: null,
  image: null,
  color: null,
  variants: [],
  courseId: null,
});
export const PRODUCTS = [
  product("cola", "Cola", "d"),
  product("lager", "Lager", "b", false),
  product("burger", "Burger", "f"),
  product("bread", "Bread", null),
];
export async function mountBrowser(overrides: Partial<ProductBrowser> = {}) {
  const api = {
    previewProductItemsRouting: vi.fn().mockResolvedValue({ moves: [], stations: [], periods: [] }),
    moveProductItems: vi.fn().mockResolvedValue(undefined),
    deleteProductItems: vi.fn().mockResolvedValue(undefined),
    countProductMenus: vi.fn().mockResolvedValue(0),
    summariseFolders: vi
      .fn()
      .mockResolvedValue([
        { id: "d", folders: 1, products: 2, activeProducts: 2, routes: 1, ownRoutes: 1 },
      ]),
    createCategory: vi.fn().mockResolvedValue(folder("new", "Juice", "d")),
    updateCategory: vi.fn().mockResolvedValue(folder("d", "Beverages", null)),
    saveMenuDefaultColor: vi.fn().mockResolvedValue({ defaultColor: null }),
  } as unknown as DashboardApi;
  return (
    await mountWidget<ProductBrowser>("dashboard-product-browser", {
      api,
      products: PRODUCTS,
      categories: CATEGORIES,
      ...overrides,
    })
  ).el;
}
export async function tableOf(el: ProductBrowser) {
  await el.updateComplete;
  const list = el.shadowRoot!.querySelector("dashboard-product-list")!;
  await list.updateComplete;
  const table = list.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  return table;
}
export async function rowKeys(el: ProductBrowser) {
  return [...(await tableOf(el)).shadowRoot!.querySelectorAll<HTMLElement>("tr[data-row-key]")]
    .map((row) => row.dataset.rowKey)
    .filter((key) => key !== ROOT_KEY);
}
export async function toggleCategory(el: ProductBrowser, id: string) {
  const table = await tableOf(el);
  table
    .shadowRoot!.querySelector<HTMLElement>(
      `tr[data-row-key="folder:${id}"] :is(.row-activate, [part="phone-row-toggle"])`,
    )!
    .click();
  await table.updateComplete;
}
async function menuAction(el: ProductBrowser, test: string) {
  (await tableOf(el)).shadowRoot!.querySelector<HTMLElement>(`[data-test="${test}"]`)!.click();
  await el.updateComplete;
}
it("keeps the next folder Rename address when the first save finishes", async () => {
  const addresses: (string | null)[] = [];
  const el = await mountBrowser({ changeRename: (id, open) => addresses.push(open ? id : null) });
  let finish!: () => void;
  vi.mocked(el.api.updateCategory).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve(folder("d", "Beverages", null));
      }),
  );
  await menuAction(el, "rename-d");
  await nameBox(el);
  await userEvent.keyboard("Beverages{Enter}");
  await menuAction(el, "rename-f");
  const box = await nameBox(el);
  finish();
  await vi.mocked(el.api.updateCategory).mock.results[0]!.value;
  await el.updateComplete;
  expect(box.value).toBe("Food");
  expect(addresses).toEqual(["d", "f"]);
  await userEvent.keyboard("{Escape}");
  expect(addresses).toEqual(["d", "f", null]);
});

it.each(["List", "Add category"])("clears folder Rename when choosing %s", async (action) => {
  const changeRename = vi.fn();
  const el = await mountBrowser({ renameId: "d", changeRename });
  vi.mocked(el.api.updateCategory).mockReturnValue(new Promise(() => {}));
  await nameBox(el);
  if (action === "List") await chooseView(el, "List");
  else await menuAction(el, "add-category-root");
  expect(changeRename).toHaveBeenCalledExactlyOnceWith("d", false);
});

async function nameBox(el: ProductBrowser) {
  const table = await tableOf(el);
  await vi.waitFor(() =>
    expect(table.shadowRoot!.activeElement?.getAttribute("name")).toBe("category-name"),
  );
  return table.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    'wt-input[name="category-name"]',
  )!;
}

it("marks a category with no cell while the default station is switched off, or whose cell names a switched-off station with no fallback, and clears the mark once it has a cell", async () => {
  setLocale("en-GB");
  const routing: RoutingModel = {
    stationTimes: [],
    periods: [],
    todayEnds: null,
    clockReadable: true,
    zones: [],
    categories: [],
    products: [],
    cells: [
      {
        row: { kind: "category", categoryId: "d" },
        zoneId: null,
        target: { kind: "station", stationId: "bar" },
      },
    ],
    defaultStationId: "default",
    stations: [
      { id: "bar", name: "Bar", active: true, colour: "blue" },
      { id: "default", name: "Kitchen", active: false, colour: "orange" },
    ],
  };
  const el = await mountBrowser({ routing });
  expect(await unroutedMarker(el, "folder:d")).toBeNull();
  expect(await unroutedMarker(el, "folder:f")).not.toBeNull();
  expect((await unroutedMarker(el, "folder:f"))?.getAttribute("title")).toBe(
    "No active station assigned",
  );
  await toggleCategory(el, "d");
  expect(await unroutedMarker(el, "folder:b")).toBeNull();
  el.routing = {
    ...routing,
    cells: [
      ...routing.cells,
      {
        row: { kind: "category", categoryId: "f" },
        zoneId: null,
        target: { kind: "station", stationId: "bar" },
      },
    ],
  };
  await el.updateComplete;
  expect(await unroutedMarker(el, "folder:f")).toBeNull();
  el.routing = {
    ...routing,
    stations: routing.stations.map((station) =>
      station.id === "bar" ? { ...station, active: false } : station,
    ),
  };
  await el.updateComplete;
  expect(await unroutedMarker(el, "folder:d")).not.toBeNull();
  expect(await unroutedMarker(el, "folder:b")).not.toBeNull();
  setLocale("es");
  await el.updateComplete;
  expect((await unroutedMarker(el, "folder:b"))?.getAttribute("title")).toBe(
    "Ninguna estación activa asignada",
  );
});

it("does not mark a folder covered by its own Every zone cell", async () => {
  const el = await mountBrowser({
    routing: {
      stationTimes: [],
      periods: [],
      todayEnds: null,
      clockReadable: true,
      zones: [],
      categories: [],
      products: [],
      cells: [
        {
          row: { kind: "category", categoryId: "f" },
          zoneId: null,
          target: { kind: "station", stationId: "kitchen" },
        },
      ],
      defaultStationId: null,
      stations: [{ id: "kitchen", name: "Kitchen", active: true, colour: "orange" }],
    },
  });
  expect(await unroutedMarker(el, "folder:f")).toBeNull();
  expect(await unroutedMarker(el, "folder:d")).not.toBeNull();
});
it("hands the courses to the products list", async () => {
  const courses = [
    {
      id: "k1",
      name: "Starters",
      displayOrder: 0,
      active: true,
      heldUntilFired: false,
      fireAnyTime: false,
      warnMinutes: 10,
      productCount: 0,
    },
  ];
  const el = await mountBrowser({ courses });
  await tableOf(el);
  expect(el.shadowRoot!.querySelector("dashboard-product-list")!.courses).toEqual(courses);
});

/** The red asterisk on a category's row, or null when the row has none. */
async function unroutedMarker(el: ProductBrowser, key: string) {
  const row = (await tableOf(el)).shadowRoot!.querySelector(`tr[data-row-key="${key}"]`);
  expect(row).not.toBeNull();
  return row!.querySelector('[data-test="unrouted-folder"]');
}
type RoutingFixture = Omit<RoutingModel, "stationTimes"> & {
  stationTimes: (RoutingModel["stationTimes"][number] & { fallbackStationId?: string | null })[];
};
const routingWith = (overrides: Partial<RoutingFixture> = {}): RoutingModel => ({
  stationTimes: [],
  periods: [],
  todayEnds: null,
  clockReadable: true,
  zones: [],
  categories: [],
  products: [],
  cells: [
    {
      row: { kind: "category", categoryId: "d" },
      zoneId: null,
      target: { kind: "station", stationId: "bar" },
    },
  ],
  defaultStationId: "kitchen",
  stations: [
    { id: "bar", name: "Bar", active: true, colour: "blue" },
    { id: "kitchen", name: "Kitchen", active: true, colour: "orange" },
  ],
  ...overrides,
});

it("works the asterisk out again when the categories change", async () => {
  const el = await mountBrowser({ routing: routingWith({ defaultStationId: null }) });
  expect(await unroutedMarker(el, "folder:f")).not.toBeNull();
  el.categories = [...CATEGORIES, folder("s", "Soups", "f")];
  await toggleCategory(el, "f");
  expect(await unroutedMarker(el, "folder:s")).not.toBeNull();
});

it("decides the asterisk from default recovery for a switched-off station", async () => {
  const barOff = (defaultAvailable: boolean) =>
    routingWith({
      defaultStationId: defaultAvailable ? "kitchen" : null,
      stations: [
        { id: "bar", name: "Bar", active: false, colour: "blue" },
        { id: "terrace", name: "Terrace", active: true, colour: "teal" },
        { id: "kitchen", name: "Kitchen", active: true, colour: "orange" },
      ],
      stationTimes: [
        {
          stationId: "bar",
          status: { open: false, why: "switched_off" },
          fallbackStationId: "terrace",
          today: null,
          closedSendsTo: defaultAvailable ? "kitchen" : null,
        },
      ],
    });
  const el = await mountBrowser({ routing: barOff(true) });
  await toggleCategory(el, "d");
  expect(await unroutedMarker(el, "folder:d")).toBeNull();
  expect(await unroutedMarker(el, "folder:b")).toBeNull();
  expect(await unroutedMarker(el, "folder:f")).toBeNull();
  el.routing = barOff(false);
  expect(await unroutedMarker(el, "folder:d")).not.toBeNull();
  expect(await unroutedMarker(el, "folder:b")).not.toBeNull();
});

it("clears the asterisk on a category that falls through to a switched-on default station, and keeps it once that station is switched off", async () => {
  const kitchenOn = (active: boolean) =>
    routingWith({
      stations: [
        { id: "bar", name: "Bar", active: true, colour: "blue" },
        { id: "kitchen", name: "Kitchen", active, colour: "orange" },
      ],
    });
  const el = await mountBrowser({ routing: kitchenOn(true) });
  expect(await unroutedMarker(el, "folder:f")).toBeNull();
  el.routing = kitchenOn(false);
  expect(await unroutedMarker(el, "folder:f")).not.toBeNull();
  expect(await unroutedMarker(el, "folder:d")).toBeNull();
});

it("marks no category while routing loads, and says so above the list when its read failed", async () => {
  const el = await mountBrowser();
  const line = () => el.shadowRoot!.querySelector('[data-test="routing-unavailable"]');
  await tableOf(el);
  expect(line()).toBeNull();
  expect(await unroutedMarker(el, "folder:d")).toBeNull();
  expect(await unroutedMarker(el, "folder:f")).toBeNull();
  el.routingError = { error: { code: "server.internal" } };
  await el.updateComplete;
  expect(line()).not.toBeNull();
  expect(await unroutedMarker(el, "folder:d")).toBeNull();
  expect(await unroutedMarker(el, "folder:f")).toBeNull();
});

async function nameCell(el: ProductBrowser, key: string) {
  return (await tableOf(el)).shadowRoot!.querySelector<HTMLElement>(
    `tr[data-row-key="${key}"] [part~="${key.startsWith("folder:") ? "folder-cell" : "product-cell"}"]`,
  )!;
}
function pointerEvent(target: Element, type: string) {
  const rect = target.getBoundingClientRect();
  const event = new PointerEvent(type, {
    bubbles: true,
    composed: true,
    cancelable: true,
    pointerId: 1,
    clientX: rect.x + 8,
    clientY: rect.y + 8,
  });
  target.dispatchEvent(event);
  return event;
}
function drag(from: Element, to: Element) {
  pointerEvent(from, "pointerdown");
  pointerEvent(to, "pointermove");
  pointerEvent(to, "pointerup");
}
function capturedTouch(from: Element, type: string, over: Element) {
  const box = over.getBoundingClientRect();
  from.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      pointerId: 7,
      pointerType: "touch",
      isPrimary: true,
      clientX: box.x + 8,
      clientY: box.y + 8,
    }),
  );
}

/** A mouse drag of `from` onto `to`'s row activator, then the click its release makes. */
async function dragAndClick(el: ProductBrowser, from: string, to: string) {
  const table = await tableOf(el);
  const target = table.shadowRoot!.querySelector<HTMLElement>(
    `tr[data-row-key="${to}"] .row-activate`,
  )!;
  pointerEvent(await nameCell(el, from), "pointerdown");
  pointerEvent(target, "pointermove");
  pointerEvent(target, "pointerup");
  target.dispatchEvent(
    new MouseEvent("click", { bubbles: true, composed: true, cancelable: true }),
  );
  await table.updateComplete;
}
const grips = async (el: ProductBrowser) =>
  (await tableOf(el)).shadowRoot!.querySelectorAll('.drag-grip, [part~="grip-space"]');
const checkboxes = async (el: ProductBrowser) =>
  (await tableOf(el)).shadowRoot!.querySelectorAll('tr[data-row-key] input[type="checkbox"]');

it("draws no grip on mount, and a drag there moves nothing while its release opens the category as a click", async () => {
  const el = await mountBrowser();
  expect((await tableOf(el)).shadowRoot!.querySelectorAll("tr[data-row-key]").length).toBe(4);
  expect((await grips(el)).length).toBe(0);
  await dragAndClick(el, "bread", "folder:f");
  expect(await rowKeys(el)).toEqual(["folder:d", "folder:f", "burger", "bread"]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(dialog(el)).toBeNull();
  expect(el.api.moveProductItems).not.toHaveBeenCalled();
});
it("Select shows a grip and a checkbox on every category and product row, and a drag then moves", async () => {
  const el = await mountBrowser();
  await press(el, "select");
  const root = (await tableOf(el)).shadowRoot!;
  for (const key of ["folder:d", "folder:f", "bread"]) {
    expect(root.querySelector(`tr[data-row-key="${key}"] .drag-grip`), key).not.toBeNull();
    expect(
      root.querySelector(`tr[data-row-key="${key}"] input[type="checkbox"]`),
      key,
    ).not.toBeNull();
  }
  drag(await nameCell(el, "bread"), await nameCell(el, "folder:f"));
  await confirmDrop(el);
  await vi.waitFor(() =>
    expect(el.api.moveProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: ["bread"], categoryIds: [] },
      "f",
    ),
  );
});
it("Cancel hides the grips and checkboxes, a drag moves nothing again, and focus returns to Select", async () => {
  const el = await mountBrowser();
  await selectKeys(el, ["bread"]);
  expect((await grips(el)).length).toBeGreaterThan(0);
  selectionControl(el, "cancel-selection")!.focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  expect(selectionControl(el, "cancel-selection")).toBeNull();
  expect((await grips(el)).length).toBe(0);
  expect((await checkboxes(el)).length).toBe(0);
  const select = el.shadowRoot!.querySelector('[data-test="select"]')!;
  expect(el.shadowRoot!.activeElement).toBe(select);
  expect(select.shadowRoot!.activeElement).toBe(selectButton(el));
  await dragAndClick(el, "bread", "folder:f");
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(dialog(el)).toBeNull();
  expect(el.api.moveProductItems).not.toHaveBeenCalled();
});
it("Escape on a ticked product clears the selection and focuses Select", async () => {
  const el = await mountBrowser();
  await selectKeys(el, ["bread"]);
  const box = (await tableOf(el)).shadowRoot!.querySelector<HTMLInputElement>(
    '[data-test="select-bread"]',
  )!;
  box.focus();
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(selectButton(el).getAttribute("aria-pressed")).toBe("false"));
  expect(el.shadowRoot!.activeElement).toBe(selectHost(el));
  expect(await checkboxes(el)).toHaveLength(0);
});

it("Escape clears the Products search before it clears the selection", async () => {
  const el = await mountBrowser();
  await chooseView(el, "List");
  await selectKeys(el, ["bread"]);
  const search = el.shadowRoot!.querySelector('wt-input[name="menu-search"]')!;
  const field = search.shadowRoot!.querySelector("input")!;
  const unfiltered = await rowKeys(el);
  await userEvent.click(field);
  await userEvent.keyboard("ola");
  expect(await rowKeys(el)).toEqual(["cola"]);

  await userEvent.keyboard("{Escape}");

  expect(field.value).toBe("");
  expect(await rowKeys(el)).toEqual(unfiltered);
  const bread = (await tableOf(el)).shadowRoot!.querySelector<HTMLInputElement>(
    '[data-test="select-bread"]',
  );
  expect(bread?.checked).toBe(true);
  expect(count(el)).toBe("1 selected");

  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(selectButton(el).getAttribute("aria-pressed")).toBe("false"));
});

it("keeps Cancel focused when Products shrinks to its phone layout", async () => {
  const el = await mountBrowser();
  el.style.inlineSize = "600px";
  await vi.waitFor(() => expect(viewControl(el).slot).toBe("toolbar-search"));
  await selectKeys(el, ["bread"]);
  const done = () => selectionControl(el, "cancel-selection");
  done()!.focus();
  expect(focusChain()).toContain(done());

  el.style.inlineSize = "390px";
  await vi.waitFor(() => expect(viewControl(el).slot).toBe("above-table"));
  expect(focusChain()).toContain(done());
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  expect(done()).toBeNull();
  expect(el.shadowRoot!.activeElement).toBe(selectHost(el));
});
it.each([
  ["en-GB", "Cancel"],
  ["es", "Cancelar"],
])("the selection bar's leave button reads Cancel (%s)", async (locale, words) => {
  setLocale(locale);
  const el = await mountBrowser();
  await selectKeys(el, ["bread"]);
  expect(selectionControl(el, "cancel-selection")!.textContent!.trim()).toBe(words);
});
it("a dragged product stays in place until the drop opens Move", async () => {
  const el = await mountBrowser();
  await press(el, "select");
  const table = await tableOf(el);
  const list = el.shadowRoot!.querySelector("dashboard-product-list")!;
  const from = table.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="bread"]')!;
  const before = from.getBoundingClientRect().top;
  const destination = await nameCell(el, "folder:f");
  pointerEvent(await nameCell(el, "bread"), "pointerdown");
  pointerEvent(destination, "pointermove");
  await list.updateComplete;
  expect(from.part.contains("dragging")).toBe(true);
  expect(from.style.transform).toBe("");
  expect(from.getBoundingClientRect().top).toBe(before);
  const bar = table.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="folder:f"] td')!;
  expect(bar.part.contains("drop-target")).toBe(true);
  pointerEvent(destination, "pointerup");
  await confirmDrop(el);
  await vi.waitFor(() =>
    expect(el.api.moveProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: ["bread"], categoryIds: [] },
      "f",
    ),
  );
  await list.updateComplete;
  expect(from.part.contains("dragging")).toBe(false);
  expect(bar.part.contains("drop-target")).toBe(false);
});
it("a real pointer drop previews a product's station change before moving it", async () => {
  await page.viewport(390, 844);
  const el = await mountBrowser();
  let resolvePreview!: (
    preview: Awaited<ReturnType<DashboardApi["previewProductItemsRouting"]>>,
  ) => void;
  vi.mocked(el.api.previewProductItemsRouting).mockReturnValueOnce(
    new Promise((resolve) => (resolvePreview = resolve)),
  );
  await press(el, "select");
  const table = await tableOf(el);
  await vi.waitFor(() => expect(table.hasAttribute("phone-rows")).toBe(true));
  await userEvent.dragAndDrop(
    table.shadowRoot!.querySelector('tr[data-row-key="bread"] .drag-grip')!,
    table.shadowRoot!.querySelector('tr[data-row-key="folder:f"] [part="phone-row-title"]')!,
  );
  await el.updateComplete;
  expect(el.api.moveProductItems).not.toHaveBeenCalled();
  expect(dialog(el)!.querySelector("wt-combobox")!.value).toBe("f");
  expect(el.api.previewProductItemsRouting).toHaveBeenCalledExactlyOnceWith({
    kind: "move",
    selection: { productIds: ["bread"], categoryIds: [] },
    to: "f",
  });
  const confirm =
    dialog(el)!.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="confirm"]')!;
  expect(confirm.disabled).toBe(true);
  resolvePreview({
    moves: [
      {
        productId: "bread",
        productName: "Bread",
        zoneId: "z",
        zoneName: "Patio",
        from: { kind: "station", stationId: "bar" },
        to: { kind: "station", stationId: "kitchen" },
        toNoReplacement: false,
        periodIds: null,
      },
    ],
    stations: [
      { id: "bar", name: "Bar" },
      { id: "kitchen", name: "Kitchen" },
    ],
    periods: [],
  });
  await vi.waitFor(() => expect(confirm.disabled).toBe(false));
  const changes = dialog(el)!.querySelector('[data-test="routing-preview-table"]')!;
  expect(changes.textContent).toContain("Bread");
  expect(changes.textContent).toContain("Bar");
  expect(changes.textContent).toContain("Kitchen");
  expect(el.api.moveProductItems).not.toHaveBeenCalled();
  await confirm.updateComplete;
  await userEvent.click(confirm);
  await vi.waitFor(() =>
    expect(el.api.moveProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: ["bread"], categoryIds: [] },
      "f",
    ),
  );
});
it("finds a folder under a captured touch pointer", async () => {
  const el = await mountBrowser();
  await press(el, "select");
  const from = await nameCell(el, "bread");
  const grip = from.closest("tr")!.querySelector(".drag-grip")!;
  const to = await nameCell(el, "folder:f");
  capturedTouch(grip, "pointerdown", grip);
  capturedTouch(grip, "pointermove", to);
  expect(to.closest("tr")!.querySelector("td")!.part.contains("drop-target")).toBe(true);
  capturedTouch(grip, "pointerup", to);
  await confirmDrop(el);
  await vi.waitFor(() =>
    expect(el.api.moveProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: ["bread"], categoryIds: [] },
      "f",
    ),
  );
});
it("a click on a category's row opens it in place without starting a drag", async () => {
  const el = await mountBrowser();
  await press(el, "select");
  const table = await tableOf(el);
  const activator = table.shadowRoot!.querySelector<HTMLElement>(
    'tr[data-row-key="folder:d"] .row-activate',
  )!;
  pointerEvent(activator, "pointerdown");
  pointerEvent(activator, "pointerup");
  activator.click();
  await table.updateComplete;
  expect(await rowKeys(el)).toEqual(["folder:d", "folder:b", "cola", "folder:f", "bread"]);
  expect(el.api.moveProductItems).not.toHaveBeenCalled();
});
it("a small pointer movement stays a click rather than lifting the row", async () => {
  const el = await mountBrowser();
  await press(el, "select");
  const cell = await nameCell(el, "bread");
  const box = cell.getBoundingClientRect();
  pointerEvent(cell, "pointerdown");
  cell.dispatchEvent(
    new PointerEvent("pointermove", {
      bubbles: true,
      composed: true,
      pointerId: 1,
      clientX: box.x + 9,
      clientY: box.y + 8,
    }),
  );
  expect(cell.closest("tr")!.part.contains("dragging")).toBe(false);
  pointerEvent(cell, "pointerup");
  expect(el.api.moveProductItems).not.toHaveBeenCalled();
});
it("a cancelled pointer over a valid folder does not move the product", async () => {
  const el = await mountBrowser();
  await press(el, "select");
  const from = await nameCell(el, "bread");
  const to = await nameCell(el, "folder:f");
  pointerEvent(from, "pointerdown");
  pointerEvent(to, "pointermove");
  expect(to.closest("tr")!.querySelector("td")!.part.contains("drop-target")).toBe(true);
  pointerEvent(to, "pointercancel");
  await el.updateComplete;
  expect(dialog(el)).toBeNull();
  expect(el.api.moveProductItems).not.toHaveBeenCalled();
});
it("a drag that ends on a category's row does not also open it", async () => {
  const el = await mountBrowser();
  await press(el, "select");
  const table = await tableOf(el);
  const activator = table.shadowRoot!.querySelector<HTMLElement>(
    'tr[data-row-key="folder:d"] .row-activate',
  )!;
  const box = activator.getBoundingClientRect();
  pointerEvent(activator, "pointerdown");
  activator.dispatchEvent(
    new PointerEvent("pointermove", {
      bubbles: true,
      composed: true,
      pointerId: 1,
      clientX: box.x + 25,
      clientY: box.y + 8,
    }),
  );
  pointerEvent(activator, "pointerup");
  activator.dispatchEvent(
    new MouseEvent("click", { bubbles: true, composed: true, cancelable: true }),
  );
  await table.updateComplete;
  expect(await rowKeys(el)).toEqual(["folder:d", "folder:f", "bread"]);
  expect(dialog(el)).toBeNull();
});
it("previews a mixed drop in Food before moving the selected group", async () => {
  const el = await mountBrowser();
  let resolvePreview!: (
    preview: Awaited<ReturnType<DashboardApi["previewProductItemsRouting"]>>,
  ) => void;
  vi.mocked(el.api.previewProductItemsRouting).mockReturnValueOnce(
    new Promise((resolve) => (resolvePreview = resolve)),
  );
  await selectKeys(el, ["bread", "folder:d"]);
  await dragAndClick(el, "bread", "folder:f");
  await el.updateComplete;
  expect(el.api.moveProductItems).not.toHaveBeenCalled();
  expect(dialog(el)!.querySelector("wt-combobox")!.value).toBe("f");
  const confirm =
    dialog(el)!.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="confirm"]')!;
  expect(confirm.disabled).toBe(true);
  expect(el.api.previewProductItemsRouting).toHaveBeenCalledExactlyOnceWith({
    kind: "move",
    selection: { productIds: ["bread"], categoryIds: ["d"] },
    to: "f",
  });
  resolvePreview({
    moves: [
      {
        productId: "cola",
        productName: "Cola",
        zoneId: "z",
        zoneName: "Patio",
        from: { kind: "station", stationId: "bar" },
        to: { kind: "station", stationId: "kitchen" },
        toNoReplacement: false,
        periodIds: ["lunch"],
      },
    ],
    stations: [
      { id: "bar", name: "Bar" },
      { id: "kitchen", name: "Kitchen" },
    ],
    periods: [{ id: "lunch", name: "Lunch", departmentName: "Dining" }],
  });
  await vi.waitFor(() => expect(confirm.disabled).toBe(false));
  const changes = dialog(el)!.querySelector('[data-test="routing-preview-table"]')!;
  expect(changes.textContent).toContain("Cola");
  expect(changes.textContent).toContain("Bar");
  expect(changes.textContent).toContain("Kitchen");
  await press(el, "confirm");
  await vi.waitFor(() => expect(count(el)).toBe("0 selected"));
  expect(el.api.moveProductItems).toHaveBeenCalledExactlyOnceWith(
    { productIds: ["bread"], categoryIds: ["d"] },
    "f",
  );
});

it("confirms an empty top-level folder preview and keeps unrelated ticks", async () => {
  const el = await mountBrowser();
  await toggleCategory(el, "d");
  await selectKeys(el, ["bread"]);
  const root = (await tableOf(el)).shadowRoot!;
  drag(
    await nameCell(el, "folder:b"),
    root.querySelector(`tr[data-row-key="${ROOT_KEY}"] [part~="folder-cell"]`)!,
  );
  await el.updateComplete;
  expect(el.api.moveProductItems).not.toHaveBeenCalled();
  expect(dialog(el)!.querySelector("wt-combobox")!.value).toBe("top");
  expect(el.api.previewProductItemsRouting).toHaveBeenCalledExactlyOnceWith({
    kind: "move",
    selection: { productIds: [], categoryIds: ["b"] },
    to: null,
  });
  const confirm = dialog(el)!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "wt-button[data-test=confirm]",
  )!;
  await vi.waitFor(() => expect(confirm.disabled).toBe(false));
  await confirm.updateComplete;
  await userEvent.click(confirm);
  expect(el.api.moveProductItems).toHaveBeenCalledExactlyOnceWith(
    { productIds: [], categoryIds: ["b"] },
    null,
  );
  await vi.waitFor(() => expect(dialog(el)).toBeNull());
  expect(count(el)).toBe("1 selected");
  expect((await nameCell(el, "bread")).closest("tr")!.querySelector("input")!.checked).toBe(true);
});

it("a toolbar move uses its own selection after a folder drop was cancelled", async () => {
  const el = await mountBrowser();
  await selectKeys(el, ["bread"]);
  await dragAndClick(el, "folder:d", "folder:f");
  const drop = dialog(el)!;
  await drop.updateComplete;
  const closed = dialogClosed(drop);
  await userEvent.keyboard("{Escape}");
  await closed;
  expect(el.api.moveProductItems).not.toHaveBeenCalled();
  await press(el, "move");
  await destination(el, "f");
  const confirm =
    dialog(el)!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=confirm]")!;
  await vi.waitFor(() => expect(confirm.disabled).toBe(false));
  await confirm.updateComplete;
  await userEvent.click(confirm);
  expect(el.api.moveProductItems).toHaveBeenCalledExactlyOnceWith(
    { productIds: ["bread"], categoryIds: [] },
    "f",
  );
  await vi.waitFor(() => expect(count(el)).toBe("0 selected"));
});

it("refuses a folder over itself or its descendants but highlights a sibling", async () => {
  const viewport = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(viewport[0], 1024);
  const el = await mountBrowser({ categories: [...CATEGORIES, folder("s", "Soft drinks", null)] });
  await toggleCategory(el, "d");
  await press(el, "select");
  const from = await nameCell(el, "folder:d");
  pointerEvent(from, "pointerdown");
  for (const key of ["folder:d", "folder:b"]) {
    const target = await nameCell(el, key);
    pointerEvent(target, "pointermove");
    expect(target.closest("tr")!.querySelector("td")!.part.contains("drop-target")).toBe(false);
  }
  expect(el.api.moveProductItems).not.toHaveBeenCalled();
  const sibling = await nameCell(el, "folder:s");
  pointerEvent(sibling, "pointermove");
  expect(sibling.closest("tr")!.querySelector("td")!.part.contains("drop-target")).toBe(true);
  pointerEvent(el.shadowRoot!.querySelector('[name="menu-search"]')!, "pointermove");
  expect(sibling.closest("tr")!.querySelector("td")!.part.contains("drop-target")).toBe(false);
  pointerEvent(from, "pointercancel");
  pointerEvent(sibling, "pointermove");
  expect(sibling.closest("tr")!.querySelector("td")!.part.contains("drop-target")).toBe(false);
});
it("previews a drop on All products before moving the product to No category", async () => {
  const el = await mountBrowser();
  await press(el, "select");
  await toggleCategory(el, "d");
  const root = (await tableOf(el)).shadowRoot!;
  drag(
    await nameCell(el, "cola"),
    root.querySelector(`tr[data-row-key="${ROOT_KEY}"] [part~="folder-cell"]`)!,
  );
  await el.updateComplete;
  expect(el.api.moveProductItems).not.toHaveBeenCalled();
  expect(dialog(el)!.querySelector("wt-combobox")!.value).toBe("top");
  expect(el.api.previewProductItemsRouting).toHaveBeenCalledExactlyOnceWith({
    kind: "move",
    selection: { productIds: ["cola"], categoryIds: [] },
    to: null,
  });
  await confirmDrop(el);
  await vi.waitFor(() =>
    expect(el.api.moveProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: ["cola"], categoryIds: [] },
      null,
    ),
  );
});
it("shows a refused drop in the Move footer and keeps the destination and selection", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.moveProductItems).mockRejectedValue(
    Object.assign(new Error(), { code: "category.parent_cycle" }),
  );
  await selectKeys(el, ["bread"]);
  drag(await nameCell(el, "bread"), await nameCell(el, "folder:f"));
  await confirmDrop(el);
  const move = dialog(el)!;
  await vi.waitFor(() =>
    expect(move.querySelector('[slot="footer"] [role="alert"]')?.textContent).toContain(
      "The parent category cannot be this category",
    ),
  );
  expect(count(el)).toBe("1 selected");
  expect(move.open).toBe(true);
  expect(move.querySelector("wt-combobox")!.value).toBe("f");
  const notice = () =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
      "wt-banner[variant=floating-dismissible]",
    );
  expect(notice()).toBeNull();
  expect(el.shadowRoot!.querySelector('[data-test="list-action-error"]')).toBeNull();
  const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
  scrolled.mockClear();
  const closed = dialogClosed(move);
  await userEvent.keyboard("{Escape}");
  await closed;
  await vi.waitFor(() => expect(notice()?.getAttribute("role")).toBe("group"));
  expect(notice()?.message).toContain("The parent category cannot be this category");
  const heading = (await tableOf(el)).shadowRoot!.querySelector("thead")!;
  expect(notice()!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    heading.getBoundingClientRect().bottom - 0.5,
  );
  expect(scrolled).not.toHaveBeenCalled();
  scrolled.mockRestore();
  await press(el, "cancel-selection");
  expect(notice()).toBeNull();
});
it("marks a dragged row inactive only while it is dragged, as its faded text is not read", async () => {
  const el = await mountBrowser();
  await press(el, "select");
  const table = await tableOf(el);
  const cell = await nameCell(el, "bread");
  const row = cell.closest("tr")!;
  expect(row.hasAttribute("aria-disabled")).toBe(false);
  pointerEvent(cell, "pointerdown");
  pointerEvent(await nameCell(el, "folder:f"), "pointermove");
  expect(row.getAttribute("aria-disabled")).toBe("true");
  pointerEvent(cell, "pointercancel");
  await table.updateComplete;
  expect(row.hasAttribute("aria-disabled")).toBe(false);
});

it("keeps a closed category shut while a dragged product hovers over it", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const el = await mountBrowser();
    await press(el, "select");
    const cell = await nameCell(el, "bread");
    const target = await nameCell(el, "folder:d");
    pointerEvent(cell, "pointerdown");
    pointerEvent(target, "pointermove");
    expect(target.closest("tr")!.querySelector("td")!.part.contains("drop-target")).toBe(true);
    vi.advanceTimersByTime(1_000);
    expect(await rowKeys(el)).toEqual(["folder:d", "folder:f", "bread"]);
    pointerEvent(cell, "pointercancel");
  } finally {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  }
});

it("shows the landing gap inside a category opened before the drag", async () => {
  const el = await mountBrowser();
  await press(el, "select");
  await toggleCategory(el, "d");
  const table = await tableOf(el);
  const cell = await nameCell(el, "bread");
  pointerEvent(cell, "pointerdown");
  pointerEvent(await nameCell(el, "folder:d"), "pointermove");
  expect(
    table.shadowRoot!.querySelector('tr[data-row-key="cola"] td')!.part.contains("drop-gap-before"),
  ).toBe(true);
  pointerEvent(cell, "pointercancel");
});

it("dropping on a product files the dragged row into that product's category", async () => {
  const el = await mountBrowser();
  await press(el, "select");
  await toggleCategory(el, "d");
  drag(await nameCell(el, "bread"), await nameCell(el, "cola"));
  await confirmDrop(el);
  await vi.waitFor(() =>
    expect(el.api.moveProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: ["bread"], categoryIds: [] },
      "d",
    ),
  );
});

it("shows the gap after the last row when the dragged row would land last", async () => {
  const el = await mountBrowser();
  await press(el, "select");
  await toggleCategory(el, "d");
  const table = await tableOf(el);
  const cell = await nameCell(el, "cola");
  pointerEvent(cell, "pointerdown");
  pointerEvent(
    table.shadowRoot!.querySelector(`tr[data-row-key="${ROOT_KEY}"] [part~="folder-cell"]`)!,
    "pointermove",
  );
  const last = table.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="bread"] td')!;
  expect(last.part.contains("drop-gap-after")).toBe(true);
  expect(getComputedStyle(last).borderBottomStyle).toBe("dashed");
  pointerEvent(cell, "pointercancel");
});

it("Esc cancels a drag with nothing moved, and the click that ends it opens nothing", async () => {
  const el = await mountBrowser();
  await press(el, "select");
  const table = await tableOf(el);
  const target = table.shadowRoot!.querySelector<HTMLElement>(
    'tr[data-row-key="folder:f"] .row-activate',
  )!;
  pointerEvent(await nameCell(el, "bread"), "pointerdown");
  pointerEvent(target, "pointermove");
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
  );
  expect(
    table.shadowRoot!.querySelector('tr[data-row-key="bread"]')!.part.contains("dragging"),
  ).toBe(false);
  // A person lets go of the button a moment after Esc, never within the same task.
  await new Promise((resolve) => setTimeout(resolve, 0));
  pointerEvent(target, "pointerup");
  target.dispatchEvent(
    new MouseEvent("click", { bubbles: true, composed: true, cancelable: true }),
  );
  await table.updateComplete;
  expect(await rowKeys(el)).toEqual(["folder:d", "folder:f", "bread"]);
  expect(dialog(el)).toBeNull();
  expect(el.api.moveProductItems).not.toHaveBeenCalled();
});

it("a drop where the drag started moves nothing and is never marked", async () => {
  const el = await mountBrowser();
  await press(el, "select");
  const table = await tableOf(el);
  const cell = await nameCell(el, "bread");
  pointerEvent(cell, "pointerdown");
  pointerEvent(await nameCell(el, "folder:f"), "pointermove");
  pointerEvent(cell, "pointermove");
  expect(table.shadowRoot!.querySelector('[part~="drop-target"]')).toBeNull();
  pointerEvent(cell, "pointerup");
  await el.updateComplete;
  expect(dialog(el)).toBeNull();
  expect(el.api.moveProductItems).not.toHaveBeenCalled();
});

it("a drop on the category the dragged row is already in moves nothing and is never marked", async () => {
  const el = await mountBrowser();
  await press(el, "select");
  await toggleCategory(el, "d");
  const list = el.shadowRoot!.querySelector("dashboard-product-list")!;
  const drops = vi.fn();
  list.addEventListener("drop-items", drops);
  const table = await tableOf(el);
  pointerEvent(await nameCell(el, "cola"), "pointerdown");
  pointerEvent(await nameCell(el, "folder:d"), "pointermove");
  await list.updateComplete;
  expect(table.shadowRoot!.querySelector('[part~="drop-target"]')).toBeNull();
  pointerEvent(await nameCell(el, "folder:d"), "pointerup");
  await el.updateComplete;
  expect(drops).not.toHaveBeenCalled();
  expect(el.api.moveProductItems).not.toHaveBeenCalled();
});

it("in Select mode, dragging a selected row moves every selected row, from two categories, in one drop", async () => {
  const el = await mountBrowser();
  await toggleCategory(el, "d");
  await toggleCategory(el, "f");
  await selectKeys(el, ["cola", "burger"]);
  const list = el.shadowRoot!.querySelector("dashboard-product-list")!;
  const table = await tableOf(el);
  pointerEvent(await nameCell(el, "cola"), "pointerdown");
  pointerEvent(await nameCell(el, "folder:b"), "pointermove");
  await list.updateComplete;
  for (const key of ["cola", "burger"])
    expect(
      table.shadowRoot!.querySelector(`tr[data-row-key="${key}"]`)!.part.contains("dragging"),
      key,
    ).toBe(true);
  pointerEvent(await nameCell(el, "folder:b"), "pointerup");
  await confirmDrop(el);
  await vi.waitFor(() =>
    expect(el.api.moveProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: ["cola", "burger"], categoryIds: [] },
      "b",
    ),
  );
  await vi.waitFor(() => expect(count(el)).toBe("0 selected"));
});

it("in Select mode, a drop where the drag started moves nothing, even with rows selected from two categories", async () => {
  const el = await mountBrowser();
  await toggleCategory(el, "d");
  await toggleCategory(el, "f");
  await selectKeys(el, ["cola", "burger"]);
  const list = el.shadowRoot!.querySelector("dashboard-product-list")!;
  const drops = vi.fn();
  list.addEventListener("drop-items", drops);
  const table = await tableOf(el);
  const cell = await nameCell(el, "cola");
  pointerEvent(cell, "pointerdown");
  pointerEvent(await nameCell(el, "folder:b"), "pointermove");
  pointerEvent(cell, "pointermove");
  await list.updateComplete;
  expect(table.shadowRoot!.querySelector('[part~="drop-target"]')).toBeNull();
  pointerEvent(cell, "pointerup");
  await el.updateComplete;
  expect(drops).not.toHaveBeenCalled();
  expect(el.api.moveProductItems).not.toHaveBeenCalled();
});

it("no dragged row stays marked inactive after a drop that moves, Esc, or a drop where the drag started", async () => {
  const el = await mountBrowser();
  await toggleCategory(el, "d");
  await toggleCategory(el, "f");
  await selectKeys(el, ["cola", "burger"]);
  const list = el.shadowRoot!.querySelector("dashboard-product-list")!;
  const table = await tableOf(el);
  const inactive = () =>
    [...table.shadowRoot!.querySelectorAll<HTMLElement>("tr[aria-disabled]")].map(
      (row) => row.dataset.rowKey,
    );
  const lift = async () => {
    pointerEvent(await nameCell(el, "cola"), "pointerdown");
    pointerEvent(await nameCell(el, "folder:b"), "pointermove");
    await list.updateComplete;
    await table.updateComplete;
    await vi.waitFor(() => expect(inactive()).toEqual(["cola", "burger"]));
  };

  await lift();
  pointerEvent(await nameCell(el, "cola"), "pointermove");
  pointerEvent(await nameCell(el, "cola"), "pointerup");
  await table.updateComplete;
  expect(inactive(), "after a drop where the drag started").toEqual([]);

  await lift();
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
  );
  await table.updateComplete;
  expect(inactive(), "after Esc").toEqual([]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  pointerEvent(await nameCell(el, "cola"), "pointerup");

  await lift();
  pointerEvent(await nameCell(el, "folder:b"), "pointerup");
  await confirmDrop(el);
  await vi.waitFor(() => expect(el.api.moveProductItems).toHaveBeenCalledOnce());
  await table.updateComplete;
  expect(inactive(), "after a drop that moves").toEqual([]);
});

it("a selection holding a category and a product inside it moves the category alone, and the product goes with it", async () => {
  const el = await mountBrowser();
  await toggleCategory(el, "d");
  await selectKeys(el, ["folder:d", "cola"]);
  drag(await nameCell(el, "cola"), await nameCell(el, "folder:f"));
  await el.updateComplete;
  const confirm = dialog(el)!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "wt-button[data-test=confirm]",
  )!;
  await vi.waitFor(() => expect(confirm.disabled).toBe(false));
  await confirm.updateComplete;
  await userEvent.click(confirm);
  await vi.waitFor(() =>
    expect(el.api.moveProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: [], categoryIds: ["d"] },
      "f",
    ),
  );
});

it("Move to… with a category and something inside it selected sends the category alone", async () => {
  const el = await mountBrowser({ products: [...PRODUCTS, product("stout", "Stout", "b")] });
  await toggleCategory(el, "d");
  await toggleCategory(el, "b");
  await selectKeys(el, ["folder:d", "folder:b", "cola", "stout", "bread"]);
  await press(el, "move");
  expect(operationModal(el)!.heading).toBe("Move 2 items");
  expect(dialog(el)!.querySelector("[data-test=confirm]")?.textContent?.trim()).toBe("Move");
  await destination(el, "f");
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(el.api.moveProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: ["bread"], categoryIds: ["d"] },
      "f",
    ),
  );
});

it("dragging a row that is not selected moves only that row and keeps the selection", async () => {
  const el = await mountBrowser();
  await toggleCategory(el, "d");
  await selectKeys(el, ["cola"]);
  drag(await nameCell(el, "bread"), await nameCell(el, "folder:f"));
  await confirmDrop(el);
  await vi.waitFor(() =>
    expect(el.api.moveProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: ["bread"], categoryIds: [] },
      "f",
    ),
  );
  await el.updateComplete;
  expect(count(el)).toBe("1 selected");
});
export async function typeSearch(el: ProductBrowser, value: string) {
  el.shadowRoot!.querySelector('[name="menu-search"]')!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}
/** A list is every value ticked in a multi-select filter; a string is a single-choice filter's. */
export async function chooseFilter(el: ProductBrowser, column: string, value: string | string[]) {
  const table = await tableOf(el);
  const select = table.shadowRoot!.querySelector<HTMLElement>(
    `wt-combobox[data-filter="${column}"]`,
  )!;
  if (typeof value === "string") await chooseOption(select, value);
  else await chooseOptions(select, value);
  await table.updateComplete;
}
const viewControl = (el: ProductBrowser) => el.shadowRoot!.querySelector("wt-segmented-control")!;

async function chooseView(el: ProductBrowser, view: "List" | "Tree") {
  const control = viewControl(el);
  const option = [...control.shadowRoot!.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === view,
  );
  expect(option).toBeDefined();
  await userEvent.click(option!);
  await tableOf(el);
}

it("starts in List and remembers a view switch while leaving Category filters and ticks behind", async () => {
  localStorage.removeItem("waitron.products.view");
  const el = await mountBrowser({
    products: PRODUCTS.map((row) => (row.id === "burger" ? { ...row, available: false } : row)),
  });
  const colaDraggable = async () =>
    (await tableOf(el)).shadowRoot!.querySelector<HTMLAnchorElement>(
      'tr[data-row-key="cola"] a.row-activate',
    )!.draggable;
  expect(await rowKeys(el)).toEqual(["bread", "burger", "cola"]);
  expect(await colaDraggable()).toBe(true);
  await chooseFilter(el, "available", "yes");
  await chooseFilter(el, "category", "d");
  await selectKeys(el, ["cola"]);
  expect(await colaDraggable()).toBe(true);
  await typeSearch(el, "ola");
  await chooseView(el, "Tree");
  expect(await rowKeys(el)).toEqual(["cola"]);
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=menu-search]")!
      .value,
  ).toBe("ola");
  expect(count(el)).toBe("0 selected");
  expect(await colaDraggable()).toBe(false);
  await typeSearch(el, "");
  expect(await rowKeys(el)).not.toContain("burger");
  await chooseView(el, "List");
  expect(await rowKeys(el)).toEqual(["bread", "cola"]);
  expect(await colaDraggable()).toBe(true);
  await chooseView(el, "Tree");
  await press(el, "select");
  expect(await colaDraggable()).toBe(true);
  el.remove();
  expect(await rowKeys(await mountBrowser())).toContain("folder:d");
});

it("searches product names in List and category names in Tree", async () => {
  const viewport = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(1280, 844);
  localStorage.setItem("waitron.products.view", "list");
  const el = await mountBrowser();
  await typeSearch(el, "Drinks");
  expect(await rowKeys(el)).toEqual([]);
  await expect
    .element(page.getByRole("searchbox", { name: "Search products", exact: true }))
    .toBeVisible();
  await typeSearch(el, "Cola");
  expect(await rowKeys(el)).toEqual(["cola"]);

  await chooseView(el, "Tree");
  await typeSearch(el, "Drinks");
  expect(await rowKeys(el)).toContain("folder:d");
  await expect
    .element(page.getByRole("searchbox", { name: "Search products and categories", exact: true }))
    .toBeVisible();
});

it("lets staff clear a Tree search after switching to an empty List", async () => {
  const viewport = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(1280, 844);
  const el = await mountBrowser({ products: [] });
  await typeSearch(el, "Drinks");
  await chooseView(el, "List");
  const search = page.getByRole("searchbox", { name: "Search products", exact: true });
  await expect.element(search).toHaveValue("Drinks");
  await expect.element(search).toBeEnabled();
  await expect.element(page.getByRole("button", { name: "Select", exact: true })).toBeDisabled();
  await search.fill("");
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(viewControl(el)));
  el.products = [PRODUCTS[0]!];
  expect(await rowKeys(el)).toEqual(["cola"]);
});

it("returns focus to the view switch when clearing a search on an empty Tree", async () => {
  const el = await mountBrowser({ categories: [], products: [PRODUCTS[0]!] });
  await typeSearch(el, "Cola");
  el.products = [];
  await tableOf(el);
  await page.getByRole("button", { name: "Clear search and filters" }).click();
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(viewControl(el)));
});

it.each([
  ["tree", 390, true],
  ["list", 390, true],
  ["tree", 1280, false],
  ["list", 1280, false],
])(
  "draws a %s held hidden until the products load in its %i px layout from its first visible frame",
  async (view, width, phone) => {
    const viewport = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(width, 844);
    localStorage.setItem("waitron.products.view", view);
    const el = await mountBrowser({ tableHidden: true });
    const table = await tableOf(el);
    for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
    expect(table.hasAttribute("narrow")).toBe(false);
    // Made after the table's and the list's own watchers, so it hears the first visible width after
    // they do, in the same rendering step.
    const shown = new Promise<[boolean, boolean]>((resolve) => {
      const probe = new ResizeObserver(([entry]) => {
        if (entry!.contentRect.width === 0) return;
        probe.disconnect();
        resolve([table.hasAttribute("narrow"), table.hasAttribute("phone-rows")]);
      });
      probe.observe(table.shadowRoot!.querySelector(".scroll")!);
    });
    const errors: string[] = [];
    const record = (event: ErrorEvent) => errors.push(event.message);
    addEventListener("error", record);
    onTestFinished(() => removeEventListener("error", record));
    el.tableHidden = false;
    expect(await shown).toEqual([phone, phone]);
    for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
    expect(errors).toEqual([]);
  },
);

it("forgets a Category sort when leaving List and restores Name after a reload", async () => {
  const viewport = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(1280, 844);
  localStorage.setItem("waitron.products.view", "list");
  const el = await mountBrowser();
  const table = await tableOf(el);
  table.shadowRoot!.querySelector<HTMLButtonElement>('button[data-sort="category"]')!.click();
  await table.updateComplete;
  expect(table.sortKey).toBe("category");
  await chooseView(el, "Tree");
  await chooseView(el, "List");
  el.remove();
  expect((await tableOf(await mountBrowser())).sortKey).toBe("name");
});

it("offers to clear an empty Category filter and then reveals the saved product", async () => {
  localStorage.setItem("waitron.products.view", "list");
  const el = await mountBrowser();
  await chooseFilter(el, "category", "b");
  const clear = () => page.getByRole("button", { name: "Clear search and filters" });
  await expect.element(clear()).toBeVisible();
  await el.showSavedProduct("bread", true);
  expect(el.shadowRoot!.querySelector('[data-test="product-saved-hidden"]')?.textContent).toContain(
    "Bread",
  );
  await clear().click();
  expect(await rowKeys(el)).toEqual(["bread", "burger", "cola"]);
});

it("scrolls a newly saved top-level product into List", async () => {
  localStorage.setItem("waitron.products.view", "list");
  const el = await mountBrowser({
    products: Array.from({ length: 25 }, (_, id) => product(`row-${id}`, `Dish ${id}`, null)),
  });
  el.style.setProperty("--wt-table-max", "220px");
  const table = await tableOf(el);
  const rows = table.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
  el.products = [...el.products, product("new", "Vegetable tart", null)];
  await tableOf(el);
  expect(rows.scrollTop).toBe(0);
  await el.showSavedProduct("new", true);
  await vi.waitFor(() => expect(rows.scrollTop).toBeGreaterThan(0));
});

it("opens a category link in Tree and stays there after closing its category", async () => {
  localStorage.setItem("waitron.products.view", "list");
  const el = await mountBrowser({ categoryId: "d" });
  expect(await rowKeys(el)).toContain("cola");
  el.addEventListener("open-category", (event) => {
    el.categoryId = (event as CustomEvent<{ categoryId: string | null }>).detail.categoryId;
  });
  await toggleCategory(el, "d");
  await el.updateComplete;
  expect(el.categoryId).toBeNull();
  expect(await rowKeys(el)).toContain("folder:d");
  expect(viewControl(el).value).toBe("tree");
  expect(localStorage.getItem("waitron.products.view")).toBe("list");
});

it.each(["with products", "empty"])(
  "shows a category name refusal after switching to List (%s)",
  async (contents) => {
    const el = await mountBrowser(contents === "empty" ? { products: [] } : {});
    vi.mocked(el.api.createCategory).mockRejectedValueOnce({ code: "category.name_taken" });
    await menuAction(el, "add-category-root");
    await nameBox(el);
    await userEvent.keyboard("Drinks");
    await chooseView(el, "List");
    await expect
      .element(page.getByRole("alert").filter({ hasText: codeMessage("category.name_taken") }))
      .toBeVisible();
  },
);

it("shows a refused Move ahead of a category refusal left over from Tree", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.createCategory).mockRejectedValueOnce({ code: "category.name_taken" });
  vi.mocked(el.api.moveProductItems).mockRejectedValueOnce({ code: "category.parent_cycle" });
  await menuAction(el, "add-category-root");
  await nameBox(el);
  await userEvent.keyboard("Drinks");
  await chooseView(el, "List");
  const notice = () => el.shadowRoot!.querySelector("wt-banner");
  await vi.waitFor(() => expect(notice()?.message).toContain(codeMessage("category.name_taken")));
  await selectKeys(el, ["bread"]);
  await press(el, "move");
  await destination(el, "f");
  await confirmDrop(el);
  await vi.waitFor(() =>
    expect(operationAlert(el)?.textContent).toContain(
      "The parent category cannot be this category",
    ),
  );
  expect(notice()).toBeNull();
});

it("ends Select when the last List product goes away", async () => {
  localStorage.setItem("waitron.products.view", "list");
  const el = await mountBrowser({ products: [PRODUCTS[3]!] });
  await selectKeys(el, ["bread"]);
  el.products = [];
  await tableOf(el);
  el.products = [PRODUCTS[3]!];
  const table = await tableOf(el);
  expect(
    table.shadowRoot!.querySelector('tr[data-row-key="bread"] input[type="checkbox"]'),
  ).toBeNull();
});

it("drops only the Category filter when a fresh visit opens a category link in Tree", async () => {
  localStorage.setItem("waitron.products.view", "list");
  sessionStorage.setItem(
    "waitron.products.table",
    JSON.stringify({
      sortKey: "price",
      sortDirection: "descending",
      filters: { category: "b", available: "yes" },
    }),
  );
  const dishes = [
    { ...PRODUCTS[0]!, unitPrice: "3.00" },
    PRODUCTS[2]!,
    { ...PRODUCTS[3]!, available: false },
  ];
  const linked = await mountBrowser({ categoryId: "d", products: dishes });
  expect(await rowKeys(linked)).toContain("folder:d");
  linked.remove();
  expect(await rowKeys(await mountBrowser({ products: dishes }))).toEqual(["cola", "burger"]);
});

it("drops a stored Category sort when a fresh visit opens a category link in Tree", async () => {
  localStorage.setItem("waitron.products.view", "list");
  sessionStorage.setItem("waitron.products.table", JSON.stringify({ sortKey: "category" }));
  const linked = await mountBrowser({ categoryId: "d" });
  expect(await rowKeys(linked)).toContain("folder:d");
  await chooseView(linked, "List");
  linked.remove();
  expect(await rowKeys(await mountBrowser())).toEqual(["bread", "burger", "cola"]);
});

it("offers no Category filter if the venue has no categories", async () => {
  localStorage.setItem("waitron.products.view", "list");
  const table = await tableOf(await mountBrowser({ categories: [] }));
  expect(table.shadowRoot!.querySelector('wt-combobox[data-filter="category"]')).toBeNull();
});

it("keeps keyboard focus on the view switch when leaving an empty List", async () => {
  localStorage.setItem("waitron.products.view", "list");
  const el = await mountBrowser({ products: [] });
  const control = viewControl(el);
  expect(control.checkVisibility()).toBe(true);
  control.focus();
  await userEvent.keyboard("{ArrowRight}");
  await tableOf(el);
  expect(viewControl(el).shadowRoot!.activeElement?.textContent?.trim()).toBe("Tree");
});

it("shows top-level folders before unfiled products", async () => {
  expect(await rowKeys(await mountBrowser())).toEqual(["folder:d", "folder:f", "bread"]);
});
it("nests each category's subcategories, then its products, under it once it is opened, and draws no breadcrumb", async () => {
  const el = await mountBrowser();
  expect(await rowKeys(el)).toEqual(["folder:d", "folder:f", "bread"]);
  await toggleCategory(el, "d");
  expect(await rowKeys(el)).toEqual(["folder:d", "folder:b", "cola", "folder:f", "bread"]);
  const table = await tableOf(el);
  const level = (key: string) =>
    table.shadowRoot!.querySelector(`tr[data-row-key="${key}"]`)!.getAttribute("aria-level");
  expect([ROOT_KEY, "folder:d", "folder:b", "cola", "bread"].map(level)).toEqual([
    "1",
    "2",
    "3",
    "3",
    "2",
  ]);
  expect(el.shadowRoot!.querySelector("nav")).toBeNull();
  expect(el.shadowRoot!.querySelector('[data-test="view-all"]')).toBeNull();
});
it("keeps only matching categories as filters change and restores the open category on clear", async () => {
  const el = await mountBrowser({
    products: PRODUCTS.map((row) =>
      row.id === "cola" ? { ...row, modifiers: [{ kind: "extras", id: "ex-1" }] } : row,
    ),
  });
  await toggleCategory(el, "d");
  await chooseFilter(el, "modifiers", "has");
  expect(await rowKeys(el)).toEqual(["folder:d", "cola"]);
  await chooseFilter(el, "ordering", ["staff_only"]);
  expect(await rowKeys(el)).toEqual([]);
  const table = await tableOf(el);
  table.shadowRoot!.querySelector<HTMLButtonElement>(".filters-clear-all")!.click();
  expect(await rowKeys(el)).toEqual(["folder:d", "folder:b", "cola", "folder:f", "bread"]);
});
it("sorts a numbered folder before products", async () => {
  expect(
    await rowKeys(await mountBrowser({ categories: [...CATEGORIES, folder("s", "5 Star", null)] })),
  ).toEqual(["folder:s", "folder:d", "folder:f", "bread"]);
});
it("opens nothing when the address names a category that does not exist", async () => {
  const el = await mountBrowser({ categoryId: "gone" });
  expect(await rowKeys(el)).toEqual(["folder:d", "folder:f", "bread"]);
});

it("opens the category the address names, and every category above it, and scrolls it into view", async () => {
  const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
  onTestFinished(() => scrolled.mockRestore());
  const el = await mountBrowser({
    products: [...PRODUCTS, product("stout", "Stout", "b")],
    categoryId: "b",
  });
  await vi.waitFor(async () =>
    expect(await rowKeys(el)).toEqual([
      "folder:d",
      "folder:b",
      "stout",
      "cola",
      "folder:f",
      "bread",
    ]),
  );
  expect(scrolled.mock.contexts.at(-1)).toBe(
    (await tableOf(el)).shadowRoot!.querySelector('tr[data-row-key="folder:b"]'),
  );
});

it("writes the category a person opens into the address, and its parent when they close it", async () => {
  const el = await mountBrowser({ products: [...PRODUCTS, product("stout", "Stout", "b")] });
  const sent: unknown[] = [];
  el.addEventListener("open-category", (event) => sent.push((event as CustomEvent).detail));
  await toggleCategory(el, "d");
  el.categoryId = "d";
  await toggleCategory(el, "b");
  el.categoryId = "b";
  await toggleCategory(el, "f");
  el.categoryId = "f";
  await toggleCategory(el, "b");
  await toggleCategory(el, "f");
  expect(sent).toEqual([
    { categoryId: "d" },
    { categoryId: "b" },
    { categoryId: "f" },
    { categoryId: null },
  ]);
});
it("A461 flat search shows a category path and clearing it restores what was open", async () => {
  const el = await mountBrowser();
  await toggleCategory(el, "f");
  await typeSearch(el, "COL");
  expect(await rowKeys(el)).toEqual(["cola"]);
  expect((await tableOf(el)).shadowRoot!.querySelector('[part="search-path"]')!.textContent).toBe(
    "Drinks",
  );
  const table = await tableOf(el);
  table.chooseFilter("available", ["yes"]);
  await typeSearch(el, "Drinks");
  await toggleCategory(el, "d");
  await typeSearch(el, "Not on the menu");
  await userEvent.click(page.getByRole("button", { name: t("product.clear_search_filters") }), {
    timeout: 2000,
  });
  expect(await rowKeys(el)).toEqual(["folder:d", "folder:f", "burger", "bread"]);
  expect(table.filterValues("available")).toEqual([]);
  expect(el.shadowRoot!.activeElement?.getAttribute("name")).toBe("menu-search");
});
it("searches a folder's own name and a product's variant names, never a product's folder", async () => {
  const el = await mountBrowser({
    products: [
      ...PRODUCTS,
      {
        ...PRODUCTS[0]!,
        id: "with-variants",
        name: "Coffee",
        variants: [
          {
            id: "v",
            name: "Large cup",
            customerName: null,
            kitchenName: null,
            image: null,
            unitPrice: null,
            active: true,
            available: true,
            allergensInherited: true,
            ownTakeawayVatRate: false,
            effective: {
              allergens: null,
              unitPrice: "2.00",
              takeawayVatRate: "10.00",
              categoryId: "d",
              courseId: null,
            },
            courseId: null,
          },
        ],
      },
    ],
  });
  await typeSearch(el, "drinks");
  expect(await rowKeys(el)).toEqual(["folder:d"]);
  await typeSearch(el, "drinks cola");
  expect(await rowKeys(el)).toEqual([]);
  await typeSearch(el, "cup");
  expect(await rowKeys(el)).toEqual(["with-variants"]);
  await chooseView(el, "List");
  expect(await rowKeys(el)).toEqual(["with-variants"]);
});
it("opens and closes a category from its row, and says which it will do", async () => {
  const el = await mountBrowser();
  const table = await tableOf(el);
  const activator = () =>
    table.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="folder:d"] .row-activate')!;
  expect(activator().getAttribute("aria-label")).toBe("Open Drinks");
  await toggleCategory(el, "d");
  expect(activator().getAttribute("aria-label")).toBe("Close Drinks");
  expect(await rowKeys(el)).toContain("cola");
  await toggleCategory(el, "d");
  expect(await rowKeys(el)).not.toContain("cola");
  expect(
    table.shadowRoot!.querySelector('tr[data-row-key="folder:d"] wt-icon[name="folder"]'),
  ).toBeNull();
});
it("Add category makes the typed category inside the category whose menu asked, and the box goes", async () => {
  const el = await mountBrowser();
  await menuAction(el, "add-category-d");
  await nameBox(el);
  expect(await rowKeys(el)).toEqual([
    "folder:d",
    "folder:b",
    "draft:new",
    "cola",
    "folder:f",
    "bread",
  ]);
  await userEvent.keyboard("Juice{Enter}");
  await vi.waitFor(() =>
    expect(el.api.createCategory).toHaveBeenCalledExactlyOnceWith({ name: "Juice", parentId: "d" }),
  );
  await vi.waitFor(async () => expect(await rowKeys(el)).not.toContain("draft:new"));
});
it("renames a top-level category in place without adopting the addressed one", async () => {
  const el = await mountBrowser({ categoryId: "b" });
  await menuAction(el, "rename-d");
  const box = await nameBox(el);
  expect(box.value).toBe("Drinks");
  await userEvent.keyboard("Beverages{Enter}");
  await vi.waitFor(() =>
    expect(el.api.updateCategory).toHaveBeenCalledWith("d", { name: "Beverages" }),
  );
});
it("a rename sends the name only, so renaming a category just dragged elsewhere keeps the move", async () => {
  const el = await mountBrowser();
  await press(el, "select");
  await toggleCategory(el, "d");
  const target = await nameCell(el, "folder:f");
  drag(await nameCell(el, "folder:b"), target);
  // The click a released drag sends; the list swallows it, and would otherwise swallow the menu's.
  target.dispatchEvent(
    new MouseEvent("click", { bubbles: true, composed: true, cancelable: true }),
  );
  await el.updateComplete;
  const confirm = dialog(el)!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "wt-button[data-test=confirm]",
  )!;
  await vi.waitFor(() => expect(confirm.disabled).toBe(false));
  await confirm.updateComplete;
  await userEvent.click(confirm);
  await vi.waitFor(() =>
    expect(el.api.moveProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: [], categoryIds: ["b"] },
      "f",
    ),
  );
  await menuAction(el, "rename-b");
  await nameBox(el);
  await userEvent.keyboard("Beer{Enter}");
  await vi.waitFor(() => expect(el.api.updateCategory).toHaveBeenCalledOnce());
  expect(vi.mocked(el.api.updateCategory).mock.calls).toEqual([["b", { name: "Beer" }]]);
});
it("keeps a refused name in its box with the refusal under it, and Enter tries again", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.createCategory).mockRejectedValueOnce({ code: "category.invalid" });
  await menuAction(el, "add-category-d");
  const box = await nameBox(el);
  await userEvent.keyboard("Juice{Enter}");
  await vi.waitFor(() => expect(box.error).toBe(codeMessage("category.invalid")));
  expect(await rowKeys(el)).toContain("draft:new");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(el.api.createCategory).toHaveBeenCalledTimes(2));
});

it.each([
  ["en-GB", "Another category in the same place already has this name."],
  ["es", "Otra categoría en el mismo lugar ya tiene este nombre."],
] as const)(
  "keeps a duplicate name in its rename box with the refusal under it (%s)",
  async (locale, message) => {
    setLocale(locale);
    const el = await mountBrowser();
    vi.mocked(el.api.updateCategory).mockRejectedValueOnce({
      code: "category.name_taken",
      params: { field: "name", name: "Food" },
      status: 409,
    });
    await menuAction(el, "rename-d");
    const box = await nameBox(el);
    await userEvent.keyboard("Food{Enter}");
    await vi.waitFor(() => expect(box.error).toBe(message));
    expect(box.value).toBe("Food");
    expect(await rowKeys(el)).toContain("folder:d");
  },
);
/** The category colour chooser, once it shows. */
async function colorChooser(el: ProductBrowser) {
  await el.updateComplete;
  const form = el.shadowRoot!.querySelector("dashboard-category-color-form")!;
  await vi.waitFor(() => expect(form.open).toBe(true));
  await form.updateComplete;
  await form.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return form;
}
function chooserCloseReported(el: ProductBrowser): Promise<unknown> {
  return dialogClosed(
    el
      .shadowRoot!.querySelector("dashboard-category-color-form")!
      .shadowRoot!.querySelector("wt-modal")!,
  );
}
function chooserClosed(el: ProductBrowser) {
  return !el.shadowRoot!.querySelector("dashboard-category-color-form")!.open;
}
function colourField(form: HTMLElementTagNameMap["dashboard-category-color-form"]) {
  return form.shadowRoot!.querySelector("wt-colour-chooser")!;
}
async function choose(el: ProductBrowser, color: string) {
  const form = await colorChooser(el);
  const field = colourField(form);
  field.show();
  field.shadowRoot!.querySelector<HTMLElement>(`[data-value="${color}"]`)!.click();
  await form.updateComplete;
  form.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]')!.click();
  await el.updateComplete;
}
async function rowChip(el: ProductBrowser, id: string) {
  return (await tableOf(el)).shadowRoot!.querySelector<HTMLElement>(
    `[data-test="color-${id}"] [part~="color-swatch"]`,
  )!;
}
async function boxSquare(el: ProductBrowser) {
  return (await tableOf(el)).shadowRoot!.querySelector<HTMLElement>(
    '[data-test="name-box-color"]',
  )!;
}
async function boxChip(el: ProductBrowser) {
  return (await tableOf(el)).shadowRoot!.querySelector<HTMLElement>(
    '[data-test="name-box-color"] [part~="color-swatch"]',
  )!;
}

it.each([
  ["rename-b", "red", "grey", "red", true],
  ["add-category-b", "red", "grey", "red", true],
  ["rename-d", null, "grey", "grey", false],
  ["add-category-root", null, "grey", "grey", false],
] as const)(
  "keeps the inherited colour painted while typing a category name (%s)",
  async (action, parentColor, defaultColor, painted, nested) => {
    const el = await mountBrowser({
      categories: [{ ...CATEGORIES[0]!, color: parentColor }, ...CATEGORIES.slice(1)],
      defaultColor,
    });
    if (nested) await toggleCategory(el, "d");
    await menuAction(el, action);
    const box = await nameBox(el);
    await userEvent.keyboard("Beverages");
    const chip = await boxChip(el);
    expect(getComputedStyle(chip).backgroundColor).toBe(paletteFill(el.shadowRoot!, painted));
    expect(getComputedStyle(chip).borderTopStyle).toBe("solid");
    expect(box.shadowRoot!.querySelector("input")!.value).toBe("Beverages");
    await userEvent.click(await boxSquare(el));
    const form = await colorChooser(el);
    expect(
      colourField(form).shadowRoot!.querySelector('[data-value=""]')!.getAttribute("aria-checked"),
    ).toBe("true");
    const closed = chooserCloseReported(el);
    await userEvent.keyboard("{Escape}");
    await closed;
    await nameBox(el);
    await userEvent.keyboard("{Enter}");
    if (action.startsWith("rename"))
      expect(vi.mocked(el.api.updateCategory).mock.calls).toStrictEqual([
        [nested ? "b" : "d", { name: "Beverages" }],
      ]);
    else
      expect(vi.mocked(el.api.createCategory).mock.calls).toStrictEqual([
        [{ name: "Beverages", parentId: nested ? "b" : null }],
      ]);
  },
);

it("previews inheritance after clearing a category's own colour while renaming", async () => {
  const el = await mountBrowser({
    categories: [
      { ...CATEGORIES[0]!, color: "red" },
      { ...CATEGORIES[1]!, color: "blue" },
      CATEGORIES[2]!,
    ],
    defaultColor: "grey",
  });
  await toggleCategory(el, "d");
  await menuAction(el, "rename-b");
  await nameBox(el);
  expect(getComputedStyle(await boxChip(el)).backgroundColor).toBe(
    paletteFill(el.shadowRoot!, "blue"),
  );
  expect(getComputedStyle(await boxChip(el)).borderTopStyle).toBe("solid");
  await userEvent.click(await boxSquare(el));
  const inherit = colourField(await colorChooser(el)).shadowRoot!.querySelector(
    '[data-value=""] .swatch',
  )!;
  expect(inherit).not.toBeNull();
  expect(getComputedStyle(inherit).backgroundColor).toBe(paletteFill(el.shadowRoot!, "red"));
  await choose(el, "");
  await nameBox(el);
  expect(getComputedStyle(await boxChip(el)).backgroundColor).toBe(
    paletteFill(el.shadowRoot!, "red"),
  );
  expect(getComputedStyle(await boxChip(el)).borderTopStyle).toBe("solid");
  await userEvent.keyboard("Lager{Enter}");
  expect(vi.mocked(el.api.updateCategory).mock.calls).toStrictEqual([
    ["b", { name: "Lager", color: null }],
  ]);
});

it.each([
  ["en-GB", "Colour of Drinks"],
  ["es", "Color de Drinks"],
] as const)(
  "opens a category's colour chooser from its row's square, and a swatch sends the colour alone (%s)",
  async (locale, heading) => {
    setLocale(locale);
    const el = await mountBrowser({
      categories: [{ ...folder("d", "Drinks", null), color: "red" }, ...CATEGORIES.slice(1)],
    });
    let finish!: (value: CategorySummary) => void;
    vi.mocked(el.api.updateCategory).mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    await menuAction(el, "color-d");
    const form = await colorChooser(el);
    expect(form.shadowRoot!.querySelector("wt-modal")!.heading).toBe(heading);
    expect(
      colourField(form)
        .shadowRoot!.querySelector('[data-value="red"]')!
        .getAttribute("aria-checked"),
    ).toBe("true");
    await choose(el, "blue");
    expect(vi.mocked(el.api.updateCategory).mock.calls).toStrictEqual([["d", { color: "blue" }]]);
    await form.updateComplete;
    expect(form.busy).toBe(true);
    expect(chooserClosed(el)).toBe(false);
    finish({ ...folder("d", "Drinks", null), color: "blue" });
    await vi.waitFor(() => expect(chooserClosed(el)).toBe(true));
    el.categories = [{ ...folder("d", "Drinks", null), color: "blue" }, ...CATEGORIES.slice(1)];
    await el.updateComplete;
    expect(getComputedStyle(await rowChip(el, "d")).backgroundColor).toBe(
      paletteFill(el.shadowRoot!, "blue"),
    );
  },
);
it("names a category holding placeholder and replacement-pattern text in its colour chooser's heading as it is", async () => {
  setLocale("en-GB");
  const el = await mountBrowser({
    categories: [folder("d", "{from} $& $1", null), ...CATEGORIES.slice(1)],
  });
  await menuAction(el, "color-d");
  const form = await colorChooser(el);
  expect(form.shadowRoot!.querySelector("wt-modal")!.heading).toBe("Colour of {from} $& $1");
});
it("sends a null colour when Inherit is chosen from a row's square", async () => {
  const el = await mountBrowser({
    categories: [{ ...folder("d", "Drinks", null), color: "red" }, ...CATEGORIES.slice(1)],
  });
  await menuAction(el, "color-d");
  await choose(el, "");
  await vi.waitFor(() => expect(chooserClosed(el)).toBe(true));
  expect(vi.mocked(el.api.updateCategory).mock.calls).toStrictEqual([["d", { color: null }]]);
});
it("keeps a refused colour in the chooser, under it, with no footer message", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.updateCategory).mockRejectedValueOnce({
    code: "category.invalid",
    params: { field: "color" },
  });
  await menuAction(el, "color-f");
  await choose(el, "blue");
  const form = await colorChooser(el);
  await vi.waitFor(() => expect(colourField(form).error).toBe(en["editor.field_rejected"]));
  expect(await dialogMessageOf(form.shadowRoot!.querySelector("wt-modal")!)).toBe("");
  expect(form.busy).toBe(false);
  expect(chooserClosed(el)).toBe(false);
});
it("sends nothing when a row's colour chooser is left with Esc or Cancel", async () => {
  const el = await mountBrowser();
  await menuAction(el, "color-d");
  await colorChooser(el);
  const closed = chooserCloseReported(el);
  await userEvent.keyboard("{Escape}");
  await closed;
  await vi.waitFor(() => expect(chooserClosed(el)).toBe(true));
  await menuAction(el, "color-d");
  (await colorChooser(el)).shadowRoot!.querySelector<HTMLElement>('[data-test="cancel"]')!.click();
  await vi.waitFor(() => expect(chooserClosed(el)).toBe(true));
  expect(el.api.updateCategory).not.toHaveBeenCalled();
});
it("opens an uncoloured category's chooser on Inherit and can fix the same colour", async () => {
  const el = await mountBrowser({
    categories: [{ ...folder("d", "Drinks", null), color: "red" }, ...CATEGORIES.slice(1)],
  });
  await toggleCategory(el, "d");
  expect((await rowChip(el, "b")).getAttribute("part")).toBe("color-swatch inherited");
  await menuAction(el, "color-b");
  const form = await colorChooser(el);
  const checked = (color: string) =>
    colourField(form)
      .shadowRoot!.querySelector(`[data-value="${color}"]`)!
      .getAttribute("aria-checked");
  const inherit = colourField(form).shadowRoot!.querySelector('[data-value=""]')!;
  expect(inherit.querySelector(".colour-name")?.textContent?.trim()).toBe(en["inherit.label"]);
  expect(getComputedStyle(inherit.querySelector(".swatch")!).backgroundColor).toBe(
    paletteFill(el.shadowRoot!, "red"),
  );
  expect(checked("")).toBe("true");
  expect(checked("red")).toBe("false");
  const closed = chooserCloseReported(el);
  await userEvent.keyboard("{Escape}");
  await closed;
  await vi.waitFor(() => expect(chooserClosed(el)).toBe(true));
  expect(el.api.updateCategory).not.toHaveBeenCalled();
  await menuAction(el, "color-b");
  await choose(el, "red");
  expect(vi.mocked(el.api.updateCategory).mock.calls).toStrictEqual([["b", { color: "red" }]]);
});
it("shows the parent's colour in Inherit for a category with its own colour", async () => {
  const el = await mountBrowser({
    categories: [
      { ...CATEGORIES[0]!, color: "red" },
      { ...CATEGORIES[1]!, color: "blue" },
      CATEGORIES[2]!,
    ],
  });
  await toggleCategory(el, "d");
  await menuAction(el, "color-b");
  const form = await colorChooser(el);
  const inherit = colourField(form).shadowRoot!.querySelector('[data-value=""]')!;
  expect(getComputedStyle(inherit.querySelector(".swatch")!).backgroundColor).toBe(
    paletteFill(el.shadowRoot!, "red"),
  );
  expect(inherit.getAttribute("aria-checked")).toBe("false");
  expect(
    colourField(form)
      .shadowRoot!.querySelector('[data-value="blue"]')!
      .getAttribute("aria-checked"),
  ).toBe("true");
});

it.each([
  ["en-GB", "Colour of All products"],
  ["es", "Color de Todos los productos"],
] as const)(
  "opens the venue default's colour chooser from All products' square, and a swatch saves the default (%s)",
  async (locale, heading) => {
    setLocale(locale);
    const el = await mountBrowser({ defaultColor: "red" });
    let finish!: (value: { defaultTakeawayVatRate: "10.00"; defaultColor: "blue" }) => void;
    vi.mocked(el.api.saveMenuDefaultColor).mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    await menuAction(el, "color-root");
    const form = await colorChooser(el);
    expect(form.shadowRoot!.querySelector("wt-modal")!.heading).toBe(heading);
    expect(
      colourField(form)
        .shadowRoot!.querySelector('[data-value="red"]')!
        .getAttribute("aria-checked"),
    ).toBe("true");
    await choose(el, "blue");
    await form.updateComplete;
    expect(form.busy).toBe(true);
    // A second choice while the first is in flight is not sent.
    form.dispatchEvent(new CustomEvent("wt-choose", { detail: { color: "green" } }));
    await el.updateComplete;
    expect(vi.mocked(el.api.saveMenuDefaultColor).mock.calls).toStrictEqual([["blue"]]);
    expect(chooserClosed(el)).toBe(false);
    finish({
      defaultTakeawayVatRate: "10.00",
      defaultColor: "blue",
    });
    await vi.waitFor(() => expect(chooserClosed(el)).toBe(true));
    expect(el.api.updateCategory).not.toHaveBeenCalled();
  },
);
it("sends a null default when No colour is chosen from All products' square", async () => {
  const el = await mountBrowser({ defaultColor: "red" });
  await menuAction(el, "color-root");
  await choose(el, "");
  await vi.waitFor(() => expect(chooserClosed(el)).toBe(true));
  expect(vi.mocked(el.api.saveMenuDefaultColor).mock.calls).toStrictEqual([[null]]);
});
it("keeps a refused default colour in the chooser, under it, with no footer message", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.saveMenuDefaultColor).mockRejectedValueOnce({
    code: "category.invalid",
    params: { field: "color" },
  });
  await menuAction(el, "color-root");
  await choose(el, "blue");
  const form = await colorChooser(el);
  await vi.waitFor(() => expect(colourField(form).error).toBe(en["editor.field_rejected"]));
  expect(await dialogMessageOf(form.shadowRoot!.querySelector("wt-modal")!)).toBe("");
  expect(form.busy).toBe(false);
  expect(chooserClosed(el)).toBe(false);
});
it("passes the venue default to the list, so All products' square shows it", async () => {
  const el = await mountBrowser({ defaultColor: "red" });
  expect(getComputedStyle(await rowChip(el, "root")).backgroundColor).toBe(
    paletteFill(el.shadowRoot!, "red"),
  );
});
it("keeps a move made while a category's colour chooser is open: the colour goes alone", async () => {
  const el = await mountBrowser();
  await toggleCategory(el, "d");
  await menuAction(el, "color-b");
  await colorChooser(el);
  el.categories = [
    folder("d", "Drinks", null),
    folder("b", "Beer", "f"),
    folder("f", "Food", null),
  ];
  await choose(el, "blue");
  await vi.waitFor(() => expect(el.api.updateCategory).toHaveBeenCalledOnce());
  expect(vi.mocked(el.api.updateCategory).mock.calls).toStrictEqual([["b", { color: "blue" }]]);
});
it.each([
  ["en-GB", "New category's colour"],
  ["es", "Color de la categoría nueva"],
] as const)(
  "chooses a new category's colour from its box without saving, and Enter saves it with the name (%s)",
  async (locale, heading) => {
    setLocale(locale);
    const el = await mountBrowser();
    await menuAction(el, "add-category-d");
    const box = await nameBox(el);
    await userEvent.keyboard("Juice");
    await userEvent.click(await boxSquare(el));
    const form = await colorChooser(el);
    expect(form.shadowRoot!.querySelector("wt-modal")!.heading).toBe(heading);
    expect(
      colourField(form).shadowRoot!.querySelector('[data-value=""]')!.getAttribute("aria-checked"),
    ).toBe("true");
    await choose(el, "blue");
    await vi.waitFor(() => expect(chooserClosed(el)).toBe(true));
    expect(await nameBox(el)).toBe(box);
    expect(box.value).toBe("Juice");
    expect(getComputedStyle(await boxChip(el)).backgroundColor).toBe(
      paletteFill(el.shadowRoot!, "blue"),
    );
    expect(el.api.createCategory).not.toHaveBeenCalled();
    expect(el.api.updateCategory).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(el.api.createCategory).toHaveBeenCalledOnce());
    expect(vi.mocked(el.api.createCategory).mock.calls).toStrictEqual([
      [{ name: "Juice", parentId: "d", color: "blue" }],
    ]);
  },
);
it("hands the cursor back to a new category's box, its name kept, when its colour chooser is cancelled", async () => {
  const el = await mountBrowser();
  await menuAction(el, "add-category-d");
  const box = await nameBox(el);
  await userEvent.keyboard("Juice");
  await userEvent.click(await boxSquare(el));
  await colorChooser(el);
  const closed = chooserCloseReported(el);
  await userEvent.keyboard("{Escape}");
  await closed;
  await vi.waitFor(() => expect(chooserClosed(el)).toBe(true));
  expect(await nameBox(el)).toBe(box);
  expect(box.value).toBe("Juice");
  expect((await boxChip(el)).getAttribute("part")).toBe("color-swatch empty");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(el.api.createCategory).toHaveBeenCalledOnce());
  expect(vi.mocked(el.api.createCategory).mock.calls).toStrictEqual([
    [{ name: "Juice", parentId: "d" }],
  ]);
});
it("opens no colour chooser from a box whose name is already saving", async () => {
  const el = await mountBrowser();
  let finish!: (value: CategorySummary) => void;
  vi.mocked(el.api.createCategory).mockImplementationOnce(
    () => new Promise((resolve) => (finish = resolve)),
  );
  await menuAction(el, "add-category-d");
  await nameBox(el);
  await userEvent.keyboard("Juice{Enter}");
  await userEvent.click(await boxSquare(el));
  await el.updateComplete;
  expect(chooserClosed(el)).toBe(true);
  finish(folder("j", "Juice", "d"));
  await vi.waitFor(async () => expect(await rowKeys(el)).not.toContain("draft:new"));
  expect(vi.mocked(el.api.createCategory).mock.calls).toStrictEqual([
    [{ name: "Juice", parentId: "d" }],
  ]);
  expect(el.api.updateCategory).not.toHaveBeenCalled();
});
it("drops a colour chosen in a box that is then left with Esc", async () => {
  const el = await mountBrowser();
  await menuAction(el, "add-category-d");
  await nameBox(el);
  await userEvent.click(await boxSquare(el));
  await choose(el, "blue");
  await vi.waitFor(() => expect(chooserClosed(el)).toBe(true));
  await nameBox(el);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(async () => expect(await rowKeys(el)).not.toContain("draft:new"));
  await menuAction(el, "add-category-d");
  await nameBox(el);
  expect((await boxChip(el)).getAttribute("part")).toBe("color-swatch empty");
  await userEvent.keyboard("Juice{Enter}");
  await vi.waitFor(() => expect(el.api.createCategory).toHaveBeenCalledOnce());
  expect(vi.mocked(el.api.createCategory).mock.calls).toStrictEqual([
    [{ name: "Juice", parentId: "d" }],
  ]);
});
it("sends a rename's colour with its name only when the box changed it", async () => {
  const el = await mountBrowser({
    categories: [{ ...folder("d", "Drinks", null), color: "red" }, ...CATEGORIES.slice(1)],
  });
  await menuAction(el, "rename-d");
  await nameBox(el);
  expect(getComputedStyle(await boxChip(el)).backgroundColor).toBe(
    paletteFill(el.shadowRoot!, "red"),
  );
  await userEvent.click(await boxSquare(el));
  const form = await colorChooser(el);
  expect(form.shadowRoot!.querySelector("wt-modal")!.heading).toBe("Colour of Drinks");
  await choose(el, "blue");
  await vi.waitFor(() => expect(chooserClosed(el)).toBe(true));
  await nameBox(el);
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(el.api.updateCategory).toHaveBeenCalledOnce());
  await vi.waitFor(async () => expect(await rowKeys(el)).toContain("folder:d"));
  await menuAction(el, "rename-d");
  await nameBox(el);
  await userEvent.click(await boxSquare(el));
  const unchanged = await colorChooser(el);
  expect(
    unchanged.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="save"]')!
      .disabled,
  ).toBe(true);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(chooserClosed(el)).toBe(true));
  await nameBox(el);
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(el.api.updateCategory).toHaveBeenCalledTimes(2));
  expect(vi.mocked(el.api.updateCategory).mock.calls).toStrictEqual([
    ["d", { name: "Drinks", color: "blue" }],
    ["d", { name: "Drinks" }],
  ]);
});
it("Add category on All products makes a top-level category", async () => {
  const el = await mountBrowser({ categoryId: "gone" });
  await menuAction(el, "add-category-root");
  await nameBox(el);
  await userEvent.keyboard("Juice{Enter}");
  await vi.waitFor(() =>
    expect(el.api.createCategory).toHaveBeenCalledExactlyOnceWith({
      name: "Juice",
      parentId: null,
    }),
  );
});

it("shows no main category column, and leaves a category row's other cells empty", async () => {
  const el = await mountBrowser();
  await toggleCategory(el, "d");
  const table = await tableOf(el);
  expect(table.shadowRoot!.querySelector('wt-input[name="search"]')).toBeNull();
  expect(table.columns.some((column) => column.key === "reporting-category")).toBe(false);
  const row = table.shadowRoot!.querySelector('tr[data-row-key="folder:b"]')!;
  expect(
    [...row.querySelectorAll("td")].slice(1, -1).every((cell) => cell.textContent!.trim() === ""),
  ).toBe(true);
});
it("keeps a variant match on its parent until the manager expands it", async () => {
  const el = await mountBrowser({
    products: [
      {
        ...PRODUCTS[0]!,
        id: "coffee",
        name: "Coffee",
        variants: [
          {
            id: "large",
            name: "Large cup",
            customerName: null,
            kitchenName: null,
            image: null,
            unitPrice: null,
            active: true,
            available: true,
            allergensInherited: true,
            ownTakeawayVatRate: false,
            effective: {
              allergens: null,
              unitPrice: "2.00",
              takeawayVatRate: "10.00",
              categoryId: "d",
              courseId: null,
            },
            courseId: null,
          },
        ],
      },
    ],
  });
  await typeSearch(el, "cup");
  expect(await rowKeys(el)).toEqual(["coffee"]);
  const table = await tableOf(el);
  table.shadowRoot!.querySelector<HTMLElement>(".tree-toggle")!.click();
  await table.updateComplete;
  expect(await rowKeys(el)).toEqual(["coffee", "coffee:large"]);
});

it.each(["en-GB", "es-ES"])(
  "keeps the search field usable at phone width in %s",
  async (locale) => {
    const { page } = await import("vitest/browser");
    await page.viewport(390, 640);
    setLocale(locale);
    try {
      const el = await mountBrowser();
      setLocale(locale);
      el.requestUpdate();
      await el.updateComplete;
      const table = await tableOf(el);
      await vi.waitFor(() => expect(table.hasAttribute("phone-rows")).toBe(true));
      await vi.waitFor(() => {
        const search = el
          .shadowRoot!.querySelector('[name="menu-search"]')!
          .getBoundingClientRect();
        const toolbar = table.shadowRoot!.querySelector(".table-toolbar")!.getBoundingClientRect();
        expect(search.left).toBeGreaterThanOrEqual(selectButton(el).getBoundingClientRect().right);
        expect(search.width).toBeGreaterThanOrEqual(120);
        expect(table.shadowRoot!.querySelector(".columns-trigger")).toBeNull();
        expect(search.right).toBeCloseTo(toolbar.right, 0);
      });
    } finally {
      await page.viewport(1280, 720);
      setLocale("en-GB");
    }
  },
);

const selectHost = (el: ProductBrowser) =>
  el.shadowRoot!.querySelector('wt-icon-button[data-test="select"]')!;
const selectButton = (el: ProductBrowser) => selectHost(el).shadowRoot!.querySelector("button")!;

function focusChain(): Element[] {
  const chain: Element[] = [];
  for (let at = document.activeElement; at; at = at.shadowRoot?.activeElement ?? null)
    chain.push(at);
  return chain;
}

const selectionHeader = (el: ProductBrowser) =>
  el.shadowRoot!.querySelector("wt-selecting-header")!;
/** The bar's More while it holds anything. */
const foldedMore = (el: ProductBrowser) =>
  selectionHeader(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
    "wt-row-actions:not([inert])",
  );
export const selectionControl = (el: ProductBrowser, action: string) =>
  selectionHeader(el).shadowRoot!.querySelector<HTMLElement>(
    action === "cancel-selection" ? '[part="cancel"]' : `[data-test="${action}"]`,
  );

export async function press(el: ProductBrowser, action: string) {
  const button =
    action === "confirm"
      ? operationConfirm(el)
      : (el.shadowRoot!.querySelector<HTMLElement>(`[data-test="${action}"]`) ??
        selectionControl(el, action));
  expect(button, action).not.toBeNull();
  (action === "select" ? selectButton(el) : button)!.click();
  await el.updateComplete;
}
export async function selectKeys(el: ProductBrowser, keys: string[]) {
  await press(el, "select");
  for (const key of keys) {
    const checkbox = (await tableOf(el)).shadowRoot!.querySelector<HTMLInputElement>(
      `tr[data-row-key="${key}"] input[type="checkbox"]`,
    );
    expect(checkbox, key).not.toBeNull();
    checkbox!.click();
    await el.updateComplete;
  }
}
const bulkButton = (el: ProductBrowser, action: "available" | "unavailable") =>
  selectionControl(el, `mark-${action}`) as HTMLElementTagNameMap["wt-button"] | null;
async function clickSelectionControl(el: ProductBrowser, id: string): Promise<void> {
  const button = () => selectionControl(el, id)!;
  await selectionHeader(el).updateComplete;
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
  const menu = button().closest("wt-row-actions");
  if (menu) {
    const trigger = menu.shadowRoot!.querySelector("button")!;
    if (trigger.getAttribute("aria-expanded") !== "true")
      await page.getByRole("button", { name: menu.label, exact: true }).click();
    await page.getByRole("menuitem", { name: button().textContent!.trim(), exact: true }).click();
  } else await userEvent.click(button());
}
const availabilityBanner = (el: ProductBrowser) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
    '[slot="row-refusal"] wt-banner',
  );
const batchRefusal = (el: ProductBrowser) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>(
    '[data-test="batch-availability-notice"]',
  );
const bulkApi = () =>
  ({
    setProductsAvailability: vi.fn().mockResolvedValue(undefined),
    setProductAvailability: vi.fn().mockResolvedValue(undefined),
  }) satisfies Partial<DashboardApi>;
function pendingAvailability() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}
const availabilitySwitch = async (el: ProductBrowser, id: string) =>
  (await tableOf(el)).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
    `tr[data-row-key="${id}"] wt-switch`,
  )!;

it("keeps a phone row's availability action pending and reports a refusal", async () => {
  const viewport = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(390, 844);
  localStorage.setItem("waitron.products.view", "list");
  const api = bulkApi();
  const saved = pendingAvailability();
  api.setProductAvailability.mockReturnValueOnce(saved.promise);
  const el = await mountBrowser({ api: api as unknown as DashboardApi });
  const trigger = page.getByRole("button", { name: "Actions: Cola", exact: true });
  const action = page.getByRole("button", { name: t("product.mark_unavailable"), exact: true });
  await trigger.click();
  await expect.element(action).toBeVisible();
  const menu = (await tableOf(el)).shadowRoot!.querySelector('[data-test="actions-cola"]')!;
  expect(
    [...menu.querySelectorAll("a[href], wt-button")].map((item) => item.textContent?.trim()),
  ).toEqual([t("action.edit_dialog"), t("product.mark_unavailable"), t("action.delete_dialog")]);
  expect(menu.querySelector('wt-button[icon="menu-disable"]')).not.toBeNull();
  await action.click();
  expect(api.setProductAvailability).toHaveBeenCalledExactlyOnceWith("cola", false);
  await trigger.click();
  await expect.element(action).toBeDisabled();
  saved.reject({ code: "authorization.not_permitted" });
  await vi.waitFor(() => expect(availabilityBanner(el)?.message).toContain("Cola"));
  await expect.element(action).toBeEnabled();
});

it.each(["List", "Tree"] as const)(
  "marks every selected product, including hidden ticks, in %s",
  async (view) => {
    const api = bulkApi();
    const saved = pendingAvailability();
    api.setProductsAvailability.mockReturnValue(saved.promise);
    const el = await mountBrowser({ api: api as unknown as DashboardApi });
    if (view === "List") await chooseView(el, view);
    else await toggleCategory(el, "d");
    await selectKeys(el, ["bread", "cola"]);
    await typeSearch(el, "Bread");
    expect(await rowKeys(el)).toEqual(["bread"]);
    await vi.waitFor(() => expect(count(el)).toBe("2 selected, 1 hidden"));
    const button = bulkButton(el, "unavailable");
    expect(button?.textContent?.trim()).toBe("Mark sold out");
    expect(bulkButton(el, "available")?.textContent?.trim()).toBe("Mark available");
    button!.focus();
    await userEvent.keyboard(" ");
    expect(api.setProductsAvailability).toHaveBeenCalledExactlyOnceWith(["bread", "cola"], false);
    expect(button!.loading).toBe(true);
    expect(focusChain()).toContain(button);
    expect(bulkButton(el, "available")?.disabled).toBe(true);
    saved.resolve();
    await vi.waitFor(() => expect(count(el)).toBe("0 selected"));
    expect(bulkButton(el, "unavailable")?.disabled).toBe(true);
    expect(focusChain()).toContain(selectionControl(el, "cancel-selection") ?? selectHost(el));
    expect(batchRefusal(el)?.open).toBe(false);
  },
);

it("keeps a mark button the same width while it works", async () => {
  const viewport = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(1280, 800);
  const api = bulkApi();
  const saved = pendingAvailability();
  api.setProductsAvailability.mockReturnValue(saved.promise);
  const el = await mountBrowser({ api: api as unknown as DashboardApi });
  await selectKeys(el, ["bread"]);
  await document.fonts.ready;
  await new Promise(requestAnimationFrame);
  const button = bulkButton(el, "unavailable")!;
  const idle = button.getBoundingClientRect().width;
  await userEvent.click(button);
  await el.updateComplete;
  expect(button.loading).toBe(true);
  await button.updateComplete;
  await new Promise(requestAnimationFrame);
  const working = button.getBoundingClientRect().width;
  expect({ idle, working, apart: Math.abs(working - idle) <= 0.5 }).toEqual({
    idle,
    working,
    apart: true,
  });
  saved.resolve();
  await vi.waitFor(() => expect(button.loading).toBe(false));
});

it("enables mixed availability ticks on a Spanish phone and skips an inactive-only category", async () => {
  const viewport = [innerWidth, innerHeight] as const;
  onTestFinished(async () => {
    setLocale("en-GB");
    await page.viewport(...viewport);
  });
  await page.viewport(390, 844);
  setLocale("es-ES");
  const el = await mountBrowser();
  await selectKeys(el, []);
  expect(bulkButton(el, "available")?.disabled).toBe(true);
  await toggleCategory(el, "d");
  const table = await tableOf(el);
  const tick = (id: string) =>
    table.shadowRoot!.querySelector<HTMLInputElement>(`[data-test="select-${id}"]`)!.click();
  tick("folder:b");
  await el.updateComplete;
  expect(bulkButton(el, "available")?.disabled).toBe(true);
  expect(bulkButton(el, "unavailable")?.disabled).toBe(true);
  tick("bread");
  await el.updateComplete;
  await vi.waitFor(() => expect(foldedMore(el)).not.toBeNull());
  const more = foldedMore(el)!;
  await userEvent.click(more.shadowRoot!.querySelector('button[part="trigger"]')!);
  await vi.waitFor(() =>
    expect(more.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true),
  );
  for (const [action, label] of [
    ["available", "Marcar como disponible"],
    ["unavailable", "Marcar como agotado"],
  ] as const) {
    const button = bulkButton(el, action);
    expect(button?.textContent?.trim()).toBe(label);
    expect(button?.disabled).toBe(false);
    expect(button!.getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth);
  }
  await userEvent.keyboard("{Escape}");
  tick("folder:d");
  await typeSearch(el, "Bread");
  expect(bulkButton(el, "available")?.disabled).toBe(false);
  expect(bulkButton(el, "unavailable")?.disabled).toBe(false);
});

it("marks products inside hidden category ticks once and announces the count after the write", async () => {
  const api = bulkApi();
  const saved = pendingAvailability();
  api.setProductsAvailability.mockReturnValue(saved.promise);
  const el = await mountBrowser({
    api: api as unknown as DashboardApi,
    categories: [...CATEGORIES, folder("dark", "Dark beer", "b")],
    products: [...PRODUCTS, product("stout", "Stout", "dark")],
  });
  await toggleCategory(el, "d");
  await selectKeys(el, ["folder:d", "folder:b", "cola", "bread"]);
  await typeSearch(el, "Bread");
  expect(await rowKeys(el)).toEqual(["bread"]);
  const toast = batchRefusal(el)!;
  const status = () => toast.shadowRoot!.querySelector("[role=status]")?.textContent?.trim();
  const firstFrame = new Promise((resolve) => {
    toast.addEventListener("beforetoggle", () => requestAnimationFrame(() => resolve(status())), {
      once: true,
    });
  });
  await clickSelectionControl(el, "mark-unavailable");
  expect(api.setProductsAvailability).toHaveBeenCalledTimes(1);
  expect(api.setProductsAvailability.mock.calls[0]![0].toSorted()).toEqual([
    "bread",
    "cola",
    "stout",
  ]);
  expect(api.setProductsAvailability.mock.calls[0]![1]).toBe(false);
  expect(toast.open).toBe(false);
  saved.resolve();
  await vi.waitFor(() => expect(status()).toBe("Marked 3 products sold out."));
  expect(await firstFrame).toBe("");
  expect(toast.duration).toBe(8000);
  expect(count(el)).toBe("0 selected");
  toast.shadowRoot!.querySelector<HTMLButtonElement>("button.close")!.focus();
  await userEvent.keyboard(" ");
  expect(toast.open).toBe(false);
  expect(focusChain()).toContain(selectionControl(el, "cancel-selection") ?? selectHost(el));
});

it.each(["all", "folder:d"])("marks products from %s in filtered Tree", async (selection) => {
  const api = bulkApi();
  const el = await mountBrowser({
    api: api as unknown as DashboardApi,
    products: [
      { ...PRODUCTS[0]!, modifiers: [{ kind: "extras", id: "ex-1" }] },
      product("water", "Water", "d"),
      product("stout", "Stout", "b"),
    ],
  });
  await chooseFilter(el, "modifiers", "has");
  expect(await rowKeys(el)).toEqual(["folder:d", "cola"]);
  await selectKeys(el, []);
  const table = await tableOf(el);
  const checkbox = (key: string) =>
    table.shadowRoot!.querySelector<HTMLInputElement>(`[data-test="select-${key}"]`)!;
  await userEvent.click(checkbox(selection));
  await clickSelectionControl(el, "mark-unavailable");
  expect(api.setProductsAvailability).toHaveBeenCalledExactlyOnceWith(
    selection === "all" ? ["cola"] : ["cola", "water", "stout"],
    false,
  );
  if (selection !== "all") return;
  await typeSearch(el, "Drinks");
  expect(checkbox("all").disabled).toBe(true);
  await chooseFilter(el, "modifiers", "");
  await userEvent.click(checkbox("all"));
  await clickSelectionControl(el, "mark-available");
  expect(api.setProductsAvailability).toHaveBeenLastCalledWith(["cola", "water", "stout"], true);
});

it.each([
  ["en-GB", 334],
  ["en-GB", 390],
  ["es-ES", 390],
  ["es-ES", 434],
  ["en-GB", 648],
  ["es-ES", 824],
] as const)(
  "keeps the next checkbox under a second tap in %s at %s px",
  async (locale, viewportWidth) => {
    const viewport = [innerWidth, innerHeight] as const;
    onTestFinished(() => setLocale("en-GB"));
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(viewportWidth, 844);
    setLocale(locale);
    localStorage.setItem("waitron.products.view", "list");
    const api = bulkApi();
    const saved = pendingAvailability();
    api.setProductsAvailability.mockReturnValue(saved.promise);
    const el = await mountBrowser({ api: api as unknown as DashboardApi });
    await selectKeys(el, []);
    await vi.waitFor(() =>
      expect(viewControl(el).slot).toBe(viewportWidth <= 440 ? "above-table" : "toolbar-search"),
    );
    const table = await tableOf(el);
    const root = table.shadowRoot!;
    const tick = (id: string) =>
      root.querySelector<HTMLInputElement>(`[data-test="select-${id}"]`)!;
    await document.fonts.ready;
    await new Promise(requestAnimationFrame);
    const { left, top, width, height } = tick("burger").getBoundingClientRect();
    const nextTap = () => root.elementFromPoint(left + width / 2, top + height / 2);
    expect(nextTap()).toBe(tick("burger"));
    await userEvent.click(tick("bread"));
    await tableOf(el);
    const second = nextTap();
    expect(second?.getAttribute("data-test")).toBe("select-burger");
    await userEvent.click(second!);
    expect(tick("bread").checked).toBe(true);
    expect(tick("burger").checked).toBe(true);

    const { left: x, top: y, width: w, height: h } = tick("cola").getBoundingClientRect();
    const followingTap = () => root.elementFromPoint(x + w / 2, y + h / 2);
    await clickSelectionControl(el, "mark-unavailable");
    await tableOf(el);
    expect(
      bulkButton(el, "unavailable")?.loading ||
        bulkButton(el, "unavailable")?.getAttribute("aria-busy") === "true",
    ).toBe(true);
    expect(followingTap()).toBe(tick("cola"));
    saved.reject({ code: "authorization.not_permitted" });
    await vi.waitFor(() =>
      expect(availabilityBanner(el)?.message).toContain(codeMessage("authorization.not_permitted")),
    );
    await tableOf(el);
    expect(followingTap()).toBe(tick("cola"));
    await userEvent.click(followingTap()!);
    expect(tick("cola").checked).toBe(true);
  },
);

const availabilityTicks = ["bread", "folder:d"] as const;
it.each(availabilityTicks)("keeps a new tick during a batch for %s", async (selected) => {
  const category = selected === "folder:d";
  const member = category ? "cola" : "bread";
  const newTick = category ? "stout" : "cola";
  const viewport = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(1180, 844);
  const api = bulkApi();
  const single = pendingAvailability();
  const batch = pendingAvailability();
  const other = pendingAvailability();
  api.setProductAvailability.mockReturnValueOnce(single.promise).mockReturnValue(other.promise);
  api.setProductsAvailability.mockReturnValueOnce(batch.promise);
  const el = await mountBrowser({
    api: api as unknown as DashboardApi,
    products: [...PRODUCTS, product("stout", "Stout", "d")],
  });
  await toggleCategory(el, "d");
  await toggleCategory(el, "f");
  await selectKeys(el, [selected]);
  const memberSwitch = await availabilitySwitch(el, member);
  await userEvent.click(memberSwitch);
  expect(bulkButton(el, "available")?.disabled).toBe(true);
  expect(bulkButton(el, "unavailable")?.disabled).toBe(true);
  single.resolve();
  await vi.waitFor(() => expect(bulkButton(el, "unavailable")?.disabled).toBe(false));

  await clickSelectionControl(el, "mark-unavailable");
  const burger = await availabilitySwitch(el, "burger");
  await userEvent.click(burger);
  await userEvent.click(memberSwitch);
  const checkbox = (await tableOf(el)).shadowRoot!.querySelector<HTMLInputElement>(
    `[data-test="select-${newTick}"]`,
  )!;
  checkbox.click();
  await vi.waitFor(() => expect(count(el)).toBe("2 selected"));
  batch.resolve();
  await vi.waitFor(() => expect(count(el)).toBe("1 selected"));
  await tableOf(el);
  expect(checkbox.checked).toBe(true);
  await userEvent.click(burger);
  other.reject({ code: "authorization.not_permitted" });
  const rowRefusal = () => availabilityBanner(el)?.message;
  await vi.waitFor(() => expect(rowRefusal()).toContain("Burger"));
  expect(batchRefusal(el)?.message).toBe(category ? "Marked 2 products sold out." : "");
  await press(el, "cancel-selection");
  expect(batchRefusal(el)?.open).toBe(false);
  expect(rowRefusal()).toContain("Burger");
  expect(api.setProductAvailability.mock.calls).toEqual([
    [member, false],
    ["burger", false],
  ]);
});

it.each(["Done", "view switch"])(
  "a late batch leaves new ticks and focus alone after %s",
  async (exit) => {
    const api = bulkApi();
    const saved = pendingAvailability();
    api.setProductsAvailability.mockReturnValue(saved.promise);
    const el = await mountBrowser({ api: api as unknown as DashboardApi });
    await selectKeys(el, ["folder:d", "bread"]);
    await clickSelectionControl(el, "mark-unavailable");
    if (exit === "Done") {
      await press(el, "cancel-selection");
      await selectKeys(el, ["bread"]);
    } else {
      await chooseView(el, "List");
      (await tableOf(el))
        .shadowRoot!.querySelector<HTMLInputElement>('[data-test="select-bread"]')!
        .click();
    }
    await el.updateComplete;
    expect(count(el)).toBe("1 selected");
    const search = el.shadowRoot!.querySelector<HTMLElement>('wt-input[name="menu-search"]')!;
    search.focus();
    expect(bulkButton(el, "unavailable")?.loading).toBe(false);
    expect(bulkButton(el, "unavailable")?.disabled).toBe(true);
    saved.resolve();
    await vi.waitFor(() => expect(bulkButton(el, "unavailable")?.disabled).toBe(false));
    expect(count(el)).toBe("1 selected");
    expect(el.shadowRoot!.activeElement).toBe(search);
    expect(batchRefusal(el)?.open).toBe(false);
  },
);

it("does not bring an older switch refusal back after closing a batch refusal", async () => {
  const api = bulkApi();
  api.setProductAvailability.mockRejectedValueOnce({ code: "authorization.not_permitted" });
  api.setProductsAvailability.mockRejectedValueOnce({ code: "server.internal" });
  const el = await mountBrowser({ api: api as unknown as DashboardApi });
  await userEvent.click(await availabilitySwitch(el, "bread"));
  await vi.waitFor(() => expect(availabilityBanner(el)?.message).toContain("Bread"));
  await selectKeys(el, ["folder:d"]);
  await clickSelectionControl(el, "mark-available");
  await vi.waitFor(() =>
    expect(availabilityBanner(el)?.message).toBe(codeMessage("server.internal")),
  );
  await userEvent.click(availabilityBanner(el)!.shadowRoot!.querySelector("wt-icon-button")!);
  expect(availabilityBanner(el)).toBeNull();
});

it.each(["bread", "cola"])("keeps only unrelated switch refusals for %s", async (id) => {
  const api = bulkApi();
  api.setProductAvailability.mockRejectedValueOnce({ code: "authorization.not_permitted" });
  const el = await mountBrowser({ api: api as unknown as DashboardApi });
  await toggleCategory(el, "d");
  await userEvent.click(await availabilitySwitch(el, id));
  const refusal = () => availabilityBanner(el);
  const name = id === "bread" ? "Bread" : "Cola";
  await vi.waitFor(() => expect(refusal()?.message).toContain(name));
  await selectKeys(el, ["folder:d"]);
  await clickSelectionControl(el, "mark-available");
  await vi.waitFor(() => expect(batchRefusal(el)?.message).toBe("Marked 1 product available."));
  if (id === "bread") {
    expect(refusal()?.message).toContain(name);
    await press(el, "cancel-selection");
    await userEvent.click(await availabilitySwitch(el, "cola"));
  }
  expect(refusal()).toBeNull();
});

it.each(["cola", "folder:d"])("refreshes a deleted product from %s", async (selected) => {
  const viewport = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(1180, 844);
  const api = { ...bulkApi(), liveData: { invalidate: vi.fn() } };
  api.setProductsAvailability
    .mockRejectedValueOnce({ code: "product.deleted", params: { productId: "cola" } })
    .mockRejectedValueOnce({ code: "authorization.not_permitted" });
  const el = await mountBrowser({ api: api as unknown as DashboardApi });
  if (selected === "cola") await chooseView(el, "List");
  await selectKeys(el, [selected]);
  bulkButton(el, "available")!.focus();
  await userEvent.keyboard(" ");
  const notice = () => availabilityBanner(el);
  await vi.waitFor(() =>
    expect(notice()?.message).toBe(
      "Nothing was changed. Cola was deleted and can no longer be changed.",
    ),
  );
  expect(focusChain()).toContain(bulkButton(el, "available"));
  expect(api.liveData.invalidate).toHaveBeenCalledExactlyOnceWith([{ type: "products" }]);
  expect(count(el)).toBe("1 selected");
  el.products = PRODUCTS.filter(({ id }) => id !== "cola");
  await vi.waitFor(() => expect(bulkButton(el, "available")?.disabled).toBe(true));
  expect(count(el)).toBe(selected === "cola" ? "0 selected" : "1 selected");
  expect(focusChain()).toContain(selectionControl(el, "cancel-selection") ?? selectHost(el));
  (await tableOf(el))
    .shadowRoot!.querySelector<HTMLInputElement>('[data-test="select-bread"]')!
    .click();
  await el.updateComplete;
  await clickSelectionControl(el, "mark-unavailable");
  await vi.waitFor(() =>
    expect(notice()?.message).toBe(
      `Nothing was changed. ${codeMessage("authorization.not_permitted")}`,
    ),
  );
  expect(api.setProductsAvailability.mock.calls).toEqual([
    [["cola"], true],
    [["bread"], false],
  ]);
  expect((await availabilitySwitch(el, "bread")).checked).toBe(true);
});

it.each(["Close", "the next change", "Done", "leaving Products"])(
  "dismisses the floating batch refusal on %s",
  async (dismiss) => {
    const viewport = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(390, 640);
    const api = bulkApi();
    const saved = pendingAvailability();
    api.setProductsAvailability
      .mockRejectedValueOnce({ code: "authorization.not_permitted" })
      .mockReturnValueOnce(saved.promise);
    const el = await mountBrowser({ api: api as unknown as DashboardApi });
    await chooseView(el, "List");
    await selectKeys(el, ["bread", "cola"]);
    await vi.waitFor(() => expect(viewControl(el).slot).toBe("above-table"));
    await vi.waitFor(() => expect(foldedMore(el)).not.toBeNull());
    await clickSelectionControl(el, "mark-unavailable");
    await vi.waitFor(() => expect(availabilityBanner(el)?.role).toBe("alert"));
    const banner = availabilityBanner(el)!;
    await banner.updateComplete;
    if (dismiss === "leaving Products") {
      el.requestUpdate();
      el.remove();
      await el.updateComplete;
      expect(banner.isConnected).toBe(false);
      return;
    }
    expect(batchRefusal(el)?.open).toBe(false);
    const heading = (await tableOf(el)).shadowRoot!.querySelector("thead")!;
    expect(banner.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      heading.getBoundingClientRect().bottom - 0.5,
    );
    expect(banner.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
    const close = banner.shadowRoot!.querySelector("wt-icon-button")!;
    expect(close.label).toBe("Close");
    expect(close.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(close.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
    if (dismiss === "Close") {
      close.focus();
      await userEvent.keyboard(" ");
      expect(focusChain()).toContain(selectionControl(el, "cancel-selection") ?? selectHost(el));
    } else if (dismiss === "Done") {
      await userEvent.click(selectionControl(el, "cancel-selection")!);
    } else {
      await clickSelectionControl(el, "mark-available");
      expect(api.setProductsAvailability).toHaveBeenCalledTimes(2);
    }
    await vi.waitFor(() => expect(availabilityBanner(el)).toBeNull());
    saved.resolve();
  },
);

it("leaves no empty refusal strip above the Products table during Select", async () => {
  const el = await mountBrowser();
  await selectKeys(el, ["bread"]);
  expect(availabilityBanner(el)).toBeNull();
});

it("reports a lost availability reply without saying the box changed nothing", async () => {
  const api = bulkApi();
  api.setProductsAvailability.mockRejectedValueOnce({ code: "connection.failed" });
  const el = await mountBrowser({ api: api as unknown as DashboardApi });
  await selectKeys(el, ["bread"]);
  await clickSelectionControl(el, "mark-unavailable");
  await vi.waitFor(() =>
    expect(availabilityBanner(el)?.message).toBe(codeMessage("connection.failed")),
  );
});

it("keeps the phone action bar in place while Delete reads a category", async () => {
  const viewport = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(390, 640);
  setLocale("es");
  const el = await mountBrowser();
  const summary = pendingAvailability();
  vi.mocked(el.api.summariseFolders).mockImplementationOnce(async () => {
    await summary.promise;
    return [{ id: "d", folders: 1, products: 2, activeProducts: 2, routes: 1, ownRoutes: 1 }];
  });
  await selectKeys(el, ["folder:d"]);
  await vi.waitFor(() => expect(viewControl(el).slot).toBe("above-table"));
  const bar = el.shadowRoot!.querySelector('[data-test="selection-bar"]')!;
  const before = bar.getBoundingClientRect().height;
  await clickSelectionControl(el, "delete");
  await expect
    .poll(() => deleteRoot(el)?.querySelector(".status")?.textContent)
    .toContain(t("folders.summary_loading"));
  expect(el.shadowRoot!.querySelector('wt-spinner[slot="toolbar-bottom"]')).toBeNull();
  expect(selectionControl(el, "delete")!.hasAttribute("disabled")).toBe(true);
  expect(bar.getBoundingClientRect().height).toBeCloseTo(before, 0);
  summary.resolve();
  await expect.poll(() => operationConfirm(el)?.disabled).toBe(false);
});

export const dialog = (el: ProductBrowser) =>
  el.shadowRoot!.querySelector("wt-delete-dialog") ?? el.shadowRoot!.querySelector("wt-modal");
const deleteRoot = (el: ProductBrowser) =>
  el.shadowRoot!.querySelector("wt-delete-dialog")?.shadowRoot;
const operationModal = (el: ProductBrowser) =>
  deleteRoot(el)?.querySelector("wt-modal") ?? el.shadowRoot!.querySelector("wt-modal");
const operationConfirm = (el: ProductBrowser) =>
  deleteRoot(el)?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=delete-confirm]") ??
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=confirm]");
const operationCancel = (el: ProductBrowser) =>
  (deleteRoot(el) ?? el.shadowRoot!).querySelector<HTMLElement>("wt-button[slot=cancel]")!;
const operationAlert = (el: ProductBrowser) =>
  operationModal(el)?.shadowRoot?.querySelector(".footer [role=alert]") ??
  el.shadowRoot!.querySelector("[role=alert]");
const irreversible = (el: ProductBrowser) => deleteRoot(el)?.querySelector("[data-irreversible]");
async function confirmDrop(el: ProductBrowser) {
  await el.updateComplete;
  const confirm =
    dialog(el)!.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="confirm"]')!;
  await vi.waitFor(() => expect(confirm.disabled).toBe(false));
  await confirm.updateComplete;
  await userEvent.click(confirm);
}
const count = (el: ProductBrowser) =>
  selectionHeader(el).shadowRoot!.querySelector('[part="count"]')?.textContent?.trim() || undefined;
export async function destination(el: ProductBrowser, value: string) {
  el.shadowRoot!.querySelector("wt-combobox")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value } }),
  );
  await el.updateComplete;
}
it("selects folders and products but never variants", async () => {
  const el = await mountBrowser({
    products: [
      {
        ...PRODUCTS[0]!,
        variants: [
          {
            id: "v",
            name: "Large",
            customerName: null,
            kitchenName: null,
            image: null,
            unitPrice: null,
            active: true,
            available: true,
            allergensInherited: true,
            ownTakeawayVatRate: false,
            effective: {
              allergens: {},
              unitPrice: "2.00",
              takeawayVatRate: "10.00",
              categoryId: "d",
              courseId: null,
            },
            courseId: null,
          },
        ],
      },
    ],
  });
  await toggleCategory(el, "d");
  await selectKeys(el, ["folder:b", "cola"]);
  const table = await tableOf(el);
  table.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="cola"] .tree-toggle')?.click();
  await table.updateComplete;
  expect(table.shadowRoot!.querySelector('tr[data-row-key="cola:v"]')).not.toBeNull();
  expect(
    table.shadowRoot!.querySelector('tr[data-row-key="cola:v"] input[type="checkbox"]'),
  ).toBeNull();
  expect(count(el)).toBe("2 selected");
  await chooseView(el, "List");
  await chooseFilter(el, "allergens", "none");
  table.shadowRoot!.querySelector<HTMLInputElement>('[data-test="select-all"]')!.click();
  await vi.waitFor(() => expect(count(el)).toBe("1 selected"));
});
it("leaves selection mode on Done and restores the ordinary toolbar with no selected keys", async () => {
  const el = await mountBrowser();
  await selectKeys(el, ["bread"]);
  await press(el, "cancel-selection");
  expect((await tableOf(el)).selectable).toBe(false);
  expect(count(el)).toBeUndefined();
  for (const action of ["select"])
    expect(el.shadowRoot!.querySelector(`[data-test="${action}"]`), action).not.toBeNull();
  await press(el, "select");
  expect(count(el)).toBe("0 selected");
  expect(
    (await tableOf(el)).shadowRoot!.querySelector<HTMLInputElement>(
      'tr[data-row-key="bread"] input[type="checkbox"]',
    )!.checked,
  ).toBe(false);
});
async function tableSentence(el: ProductBrowser) {
  return (await tableOf(el)).shadowRoot!.querySelector(".empty .message")!.textContent;
}
it.each(["en-GB", "es"])(
  "says the dashboard's one no-matches sentence when its search finds nothing (%s)",
  async (locale) => {
    setLocale(locale);
    const el = await mountBrowser({ products: [] });
    await typeSearch(el, "nothing like this");
    expect(await rowKeys(el)).toEqual([]);
    expect(await tableSentence(el)).toBe(tableNoMatches(locale));
    await typeSearch(el, "");
    expect((await tableOf(el)).shadowRoot!.querySelector(".empty")).toBeNull();
  },
);
it("keeps the All products row when a column filter hides every product and category", async () => {
  setLocale("es");
  const el = await mountBrowser();
  await chooseFilter(el, "modifiers", "has");
  expect(await rowKeys(el)).toEqual([]);
  const root = (await tableOf(el)).shadowRoot!;
  expect(
    root
      .querySelector(`tr[data-row-key="${ROOT_KEY}"] [data-test="count-root"]`)
      ?.textContent?.trim(),
  ).toBe("0 de 3 productos");
  expect(root.querySelector(".empty")).toBeNull();
});
it.each(["search", "filter"])(
  "A461 keeps ticks on %s and keeps selection mode on",
  async (trigger) => {
    const el = await mountBrowser();
    await selectKeys(el, ["bread"]);
    if (trigger === "search") await typeSearch(el, "bread");
    if (trigger === "filter") await chooseFilter(el, "modifiers", "has");
    await vi.waitFor(() =>
      expect(count(el)).toBe(trigger === "filter" ? "1 selected, 1 hidden" : "1 selected"),
    );
    expect((await tableOf(el)).selectable).toBe(true);
    expect(selectionControl(el, "move")!.getAttribute("disabled")).toBeNull();
  },
);
it("requires a move destination, excludes selected folders and descendants, and clears after success", async () => {
  const el = await mountBrowser();
  await selectKeys(el, ["folder:d", "bread"]);
  await press(el, "move");
  const combo = el.shadowRoot!.querySelector("wt-combobox")!;
  expect(combo.required).toBe(true);
  expect(combo.value).toBe("");
  expect(combo.options).toEqual([
    { value: "top", label: "No category" },
    { value: "f", label: "Food", depth: 0, valueLabel: "Food" },
  ]);
  expect(
    el.shadowRoot!.querySelector("[data-test=confirm]")!.getAttribute("disabled"),
  ).not.toBeNull();
  await destination(el, "f");
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(el.api.moveProductItems).toHaveBeenCalledWith(
      { productIds: ["bread"], categoryIds: ["d"] },
      "f",
    ),
  );
  await vi.waitFor(() => expect(dialog(el)).toBeNull());
  expect(count(el)).toBe("0 selected");
});
it.each(["move", "delete"])(
  "puts the keyboard on the bar's Cancel after a %s that leaves nothing selected",
  async (operation) => {
    const el = await mountBrowser();
    await selectKeys(el, ["folder:d", "bread"]);
    const opener = selectionControl(el, operation)!;
    opener.focus();
    expect(focusChain()).toContain(opener);
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(operationConfirm(el)).not.toBeNull());
    if (operation === "move") await destination(el, "f");
    await vi.waitFor(() => expect(operationConfirm(el)!.disabled).toBe(false));
    operationConfirm(el)!.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(dialog(el)).toBeNull());
    expect(count(el)).toBe("0 selected");
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(focusChain()).toContain(selectionControl(el, "cancel-selection"));
  },
);
it("puts the keyboard on the bar's Cancel after a dropped product has moved", async () => {
  const el = await mountBrowser();
  await selectKeys(el, ["folder:f"]);
  drag(await nameCell(el, "bread"), await nameCell(el, "folder:f"));
  await confirmDrop(el);
  await vi.waitFor(() => expect(dialog(el)).toBeNull());
  await vi.waitFor(() => expect(focusChain()).toContain(selectionControl(el, "cancel-selection")));
});
it("focuses Select after a category's own Move without scrolling back up to it", async () => {
  const el = await mountBrowser();
  const host = el.parentElement!;
  host.style.cssText += ";block-size:120px;overflow:auto";
  (await tableOf(el)).shadowRoot!.querySelector<HTMLElement>('[data-test="move-d"]')!.click();
  await el.updateComplete;
  await destination(el, "f");
  host.scrollTop = 150;
  expect(host.scrollTop).toBe(150);
  await press(el, "confirm");
  await vi.waitFor(() => expect(dialog(el)).toBeNull());
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(selectHost(el)));
  expect(host.scrollTop).toBe(150);
});
it("leaves the keyboard where the person put it while a Move closes", async () => {
  const el = await mountBrowser();
  await selectKeys(el, ["bread"]);
  await press(el, "move");
  await destination(el, "f");
  const elsewhere = document.createElement("button");
  el.parentElement!.append(elsewhere);
  const closed = new MutationObserver(() => {
    if (dialog(el)) return;
    closed.disconnect();
    elsewhere.focus();
  });
  closed.observe(el.shadowRoot!, { childList: true, subtree: true });
  await press(el, "confirm");
  await vi.waitFor(() => expect(count(el)).toBe("0 selected"));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(document.activeElement).toBe(elsewhere);
});
it.each(["light", "dark"])(
  "draws Move quiet like Cancel while it waits for a destination, then blue (%s theme)",
  async (theme) => {
    const el = await mountBrowser();
    el.parentElement!.setAttribute("data-theme", theme);
    el.parentElement!.style.background = "var(--wt-color-bg)";
    el.parentElement!.style.color = "var(--wt-color-text)";
    await selectKeys(el, ["bread"]);
    await press(el, "move");
    const confirm =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=confirm]")!;
    const fill = (host: Element) =>
      getComputedStyle(host.shadowRoot!.querySelector("button")!).backgroundColor;
    const cancelFill = fill(el.shadowRoot!.querySelector("wt-button[slot=cancel]")!);
    expect(confirm.getAttribute("disabled")).not.toBeNull();
    expect(confirm.variant).toBe("secondary");
    expect(fill(confirm)).toBe(cancelFill);
    await destination(el, "f");
    await confirm.updateComplete;
    expect(confirm.getAttribute("disabled")).toBeNull();
    expect(confirm.variant).toBe("primary");
    expect(fill(confirm)).not.toBe(cancelFill);
  },
);
it.each([
  ["Move", "move", "primary"],
  ["Delete", "delete", "danger"],
] as const)(
  "keeps %s coloured while the request it sent is in progress",
  async (_name, operation, variant) => {
    const el = await mountBrowser();
    let finish!: () => void;
    vi.mocked(
      operation === "move" ? el.api.moveProductItems : el.api.deleteProductItems,
    ).mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)));
    await selectKeys(el, ["folder:d"]);
    await press(el, operation);
    if (operation === "move") await destination(el, "f");
    else
      await vi.waitFor(() =>
        expect(el.shadowRoot!.textContent).toContain("1 category and 2 products"),
      );
    await press(el, "confirm");
    const confirm = operationConfirm(el)!;
    await vi.waitFor(() => expect(confirm.loading).toBe(true));
    await vi.waitFor(() =>
      expect(
        operation === "move" ? el.api.moveProductItems : el.api.deleteProductItems,
      ).toHaveBeenCalled(),
    );
    expect(confirm.variant).toBe(variant);
    finish();
    await vi.waitFor(() => expect(dialog(el)).toBeNull());
  },
);
it("cancels a folder preview and ignores its answer while a second preview loads", async () => {
  const el = await mountBrowser();
  type Reply = Awaited<ReturnType<DashboardApi["summariseFolders"]>>;
  let first!: (value: Reply) => void;
  let second!: (value: Reply) => void;
  vi.mocked(el.api.summariseFolders)
    .mockReturnValueOnce(new Promise((resolve) => (first = resolve)))
    .mockReturnValueOnce(new Promise((resolve) => (second = resolve)));
  await selectKeys(el, ["folder:f"]);
  await press(el, "delete");
  const cancel = operationCancel(el) as HTMLElementTagNameMap["wt-button"];
  expect(cancel.disabled).toBe(false);
  await userEvent.click(cancel);
  await vi.waitFor(() => expect(dialog(el)).toBeNull());
  await press(el, "delete");
  expect(el.api.summariseFolders).toHaveBeenCalledTimes(2);
  first([]);
  await el.updateComplete;
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(deleteRoot(el)!.host).toHaveProperty("loading", true);
  second([{ id: "f", folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 }]);
  await vi.waitFor(() => expect(operationConfirm(el)?.disabled).toBe(false));
});
it("draws Delete quiet while its summary loads, then red", async () => {
  const el = await mountBrowser();
  let resolve!: (
    value: {
      id: string;
      folders: number;
      products: number;
      activeProducts: number;
      routes: number;
      ownRoutes: number;
    }[],
  ) => void;
  vi.mocked(el.api.summariseFolders).mockReturnValueOnce(new Promise((r) => (resolve = r)));
  await selectKeys(el, ["bread", "folder:d"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(operationConfirm(el)?.disabled).toBe(true));
  const confirm = operationConfirm(el)!;
  expect(confirm.getAttribute("disabled")).not.toBeNull();
  expect(confirm.variant).toBe("secondary");
  expect(el.shadowRoot!.querySelector("wt-delete-dialog")?.dismissible).toBe(true);
  resolve([{ id: "d", folders: 1, products: 2, activeProducts: 2, routes: 1, ownRoutes: 1 }]);
  await vi.waitFor(() => expect(confirm.getAttribute("disabled")).toBeNull());
  expect(confirm.variant).toBe("danger");
});
const toolbarButton = (el: ProductBrowser, test: string) =>
  selectionControl(el, test) as HTMLElementTagNameMap["wt-button"];
it.each(["light", "dark"])(
  "draws Delete in red words and a red line, dimmed until a row is ticked (%s theme)",
  async (theme) => {
    const el = await mountBrowser();
    el.parentElement!.setAttribute("data-theme", theme);
    el.parentElement!.style.background = "var(--wt-color-bg)";
    el.parentElement!.style.color = "var(--wt-color-text)";
    await press(el, "select");
    await selectionHeader(el).updateComplete;
    const remove = toolbarButton(el, "delete");
    const swatch = document.createElement("span");
    el.parentElement!.append(swatch);
    swatch.style.cssText = "color: var(--wt-color-danger); background: var(--wt-color-surface)";
    const red = getComputedStyle(swatch).color;
    const paint = () => {
      const { color, borderTopColor, backgroundColor, opacity } = getComputedStyle(
        remove.shadowRoot!.querySelector("button")!,
      );
      return [color, borderTopColor, backgroundColor, opacity];
    };
    expect(remove.getAttribute("disabled")).not.toBeNull();
    expect(paint()).toEqual([red, red, getComputedStyle(swatch).backgroundColor, "0.7"]);
    (await tableOf(el))
      .shadowRoot!.querySelector<HTMLInputElement>(
        'tr[data-row-key="bread"] input[type="checkbox"]',
      )!
      .click();
    await el.updateComplete;
    await remove.updateComplete;
    expect(remove.getAttribute("disabled")).toBeNull();
    expect(paint()).toEqual([red, red, getComputedStyle(swatch).backgroundColor, "1"]);
  },
);
it("keeps the toolbar Delete outlined in red but unpressable while the summary it asked for loads", async () => {
  const el = await mountBrowser();
  let resolve!: (value: Awaited<ReturnType<DashboardApi["summariseFolders"]>>) => void;
  vi.mocked(el.api.summariseFolders).mockReturnValueOnce(new Promise((r) => (resolve = r)));
  await selectKeys(el, ["folder:d"]);
  await press(el, "delete");
  const remove = toolbarButton(el, "delete");
  await remove.updateComplete;
  expect(remove.getAttribute("disabled")).not.toBeNull();
  expect(remove.variant).toBe("danger");
  resolve([{ id: "d", folders: 1, products: 2, activeProducts: 2, routes: 1, ownRoutes: 1 }]);
  await vi.waitFor(() => expect(remove.getAttribute("disabled")).toBeNull());
  expect(remove.variant).toBe("danger");
});
it("keeps the toolbar Delete red while the delete it started is being sent", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.summariseFolders).mockResolvedValue([
    { id: "f", folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 },
  ]);
  let finish!: () => void;
  vi.mocked(el.api.deleteProductItems).mockReturnValueOnce(
    new Promise<void>((resolve) => (finish = resolve)),
  );
  await selectKeys(el, ["folder:f"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(operationConfirm(el)?.disabled).toBe(false));
  expect(el.api.deleteProductItems).not.toHaveBeenCalled();
  await press(el, "confirm");
  await vi.waitFor(() => expect(el.api.deleteProductItems).toHaveBeenCalled());
  const remove = toolbarButton(el, "delete");
  await remove.updateComplete;
  expect(remove.getAttribute("disabled")).not.toBeNull();
  expect(remove.variant).toBe("danger");
  finish();
  await vi.waitFor(() => {
    expect(count(el)).toBe("0 selected");
    expect(remove.loading).toBe(false);
  });
  expect(remove.disabled).toBe(true);
  expect(dialog(el)).toBeNull();
});
it("shows a move refused for a duplicate name in the move dialog, keeping the choice", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.moveProductItems).mockRejectedValueOnce({
    code: "category.name_taken",
    params: { field: "name", name: "Beer" },
    status: 409,
  });
  await selectKeys(el, ["folder:f"]);
  await press(el, "move");
  await destination(el, "d");
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(dialog(el)!.querySelector('[role="alert"]')!.textContent).toBe(
      "Another category in the same place already has this name.",
    ),
  );
  expect(el.shadowRoot!.querySelector("wt-combobox")!.value).toBe("d");
  expect(count(el)).toBe("1 selected");
  expect(el.shadowRoot!.querySelector("wt-banner")).toBeNull();
});
it("shows a delete refused because a moved-up category's name is taken in the delete dialog", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.deleteProductItems).mockRejectedValueOnce({
    code: "category.name_taken",
    params: { field: "name", name: "Food" },
    status: 409,
  });
  await selectKeys(el, ["folder:d"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("1 category and 2 products"));
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(operationAlert(el)?.textContent).toBe(
      "Another category in the same place already has this name.",
    ),
  );
});
it("lists move destinations as the category tree, each level in label order, after No category, leaving out the moved subtree", async () => {
  const el = await mountBrowser({
    categories: [
      folder("s", "Starters", null),
      folder("dm", "Mains", "dn"),
      folder("lm", "Mains", "l"),
      folder("m10", "Menu 10", null),
      folder("x", "Specials", null),
      folder("xc", "Chef", "x"),
      folder("l", "Lunch", null),
      folder("dn", "Dinner", null),
      folder("m2", "Menu 2", null),
      folder("ds", "desserts", null),
      folder("ac", "Accompaniments", null),
      folder("mo", "Menu (old)", null),
      folder("mz", "Zeta", "m"),
      folder("ma", "alpha", "m"),
      folder("m", "Menu", null),
    ],
  });
  await selectKeys(el, ["folder:x"]);
  await press(el, "move");
  expect(el.shadowRoot!.querySelector("wt-combobox")!.options).toEqual([
    { value: "top", label: "No category" },
    { value: "ac", label: "Accompaniments", depth: 0, valueLabel: "Accompaniments" },
    { value: "ds", label: "desserts", depth: 0, valueLabel: "desserts" },
    { value: "dn", label: "Dinner", depth: 0, valueLabel: "Dinner" },
    { value: "dm", label: "Mains", depth: 1, valueLabel: "Dinner › Mains" },
    { value: "l", label: "Lunch", depth: 0, valueLabel: "Lunch" },
    { value: "lm", label: "Mains", depth: 1, valueLabel: "Lunch › Mains" },
    { value: "m", label: "Menu", depth: 0, valueLabel: "Menu" },
    { value: "ma", label: "alpha", depth: 1, valueLabel: "Menu › alpha" },
    { value: "mz", label: "Zeta", depth: 1, valueLabel: "Menu › Zeta" },
    { value: "mo", label: "Menu (old)", depth: 0, valueLabel: "Menu (old)" },
    { value: "m2", label: "Menu 2", depth: 0, valueLabel: "Menu 2" },
    { value: "m10", label: "Menu 10", depth: 0, valueLabel: "Menu 10" },
    { value: "s", label: "Starters", depth: 0, valueLabel: "Starters" },
  ]);
});
it("leaves out a moved category nested below the top level, and everything under it", async () => {
  const el = await mountBrowser({
    categories: [
      folder("f", "Food", null),
      folder("m", "Mains", "f"),
      folder("g", "Grill", "m"),
      folder("s", "Starters", "f"),
    ],
  });
  await toggleCategory(el, "f");
  await selectKeys(el, ["folder:m"]);
  await press(el, "move");
  expect(el.shadowRoot!.querySelector("wt-combobox")!.options).toEqual([
    { value: "top", label: "No category" },
    { value: "f", label: "Food", depth: 0, valueLabel: "Food" },
    { value: "s", label: "Starters", depth: 1, valueLabel: "Food › Starters" },
  ]);
});
it.each([
  ["en-GB", "No category"],
  ["es", "Sin categoría"],
] as const)(
  "offers No category as the first move destination, in the session's language (%s)",
  async (locale, label) => {
    setLocale(locale);
    const el = await mountBrowser();
    await selectKeys(el, ["bread"]);
    await press(el, "move");
    const combo = el.shadowRoot!.querySelector("wt-combobox")!;
    expect(combo.options[0]).toEqual({ value: "top", label });
    await userEvent.click(combo.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
    await combo.updateComplete;
    const firstRow = combo.shadowRoot!.querySelector<HTMLElement>('[role="option"]')!;
    expect(firstRow.textContent!.trim()).toBe(label);
  },
);
it.each([
  ["en-GB", "Search", "No results"],
  ["es", "Buscar", "Sin resultados"],
] as const)(
  "searches move destinations by full path, in the session's language (%s)",
  async (locale, placeholder, noResults) => {
    setLocale(locale);
    const el = await mountBrowser({
      categories: [
        folder("dn", "Dinner", null),
        folder("dm", "Mains", "dn"),
        folder("l", "Lunch", null),
        folder("lm", "Mains", "l"),
      ],
    });
    await selectKeys(el, ["bread"]);
    await press(el, "move");
    const combo = el.shadowRoot!.querySelector("wt-combobox")!;
    await userEvent.click(combo.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
    const search = combo.shadowRoot!.querySelector<HTMLInputElement>("input.search")!;
    expect(search.placeholder).toBe(placeholder);
    await userEvent.fill(search, "dinner");
    await combo.updateComplete;
    const rows = () =>
      [...combo.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')].map((row) =>
        row.textContent!.trim(),
      );
    expect(rows()).toEqual(["Dinner", "Dinner › Mains"]);
    await userEvent.fill(search, "nothing like this");
    await combo.updateComplete;
    expect(rows()).toEqual([]);
    expect(combo.shadowRoot!.querySelector(".empty")!.textContent!.trim()).toBe(noResults);
  },
);
it("previews a product-only Move to the top level before allowing confirmation", async () => {
  const el = await mountBrowser();
  let resolvePreview!: (
    preview: Awaited<ReturnType<DashboardApi["previewProductItemsRouting"]>>,
  ) => void;
  vi.mocked(el.api.previewProductItemsRouting).mockReturnValueOnce(
    new Promise((resolve) => (resolvePreview = resolve)),
  );
  await toggleCategory(el, "d");
  await selectKeys(el, ["cola"]);
  await press(el, "move");
  await destination(el, "top");
  const confirm =
    dialog(el)!.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="confirm"]')!;
  expect(confirm.disabled).toBe(true);
  expect(el.api.previewProductItemsRouting).toHaveBeenCalledExactlyOnceWith({
    kind: "move",
    selection: { productIds: ["cola"], categoryIds: [] },
    to: null,
  });
  resolvePreview({ moves: [], stations: [], periods: [] });
  await vi.waitFor(() => expect(confirm.disabled).toBe(false));
  expect(el.api.moveProductItems).not.toHaveBeenCalled();
  await press(el, "confirm");
  expect(el.api.moveProductItems).toHaveBeenCalledExactlyOnceWith(
    { productIds: ["cola"], categoryIds: [] },
    null,
  );
});
it("asks before deleting a completely summarised empty category", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.summariseFolders).mockResolvedValue([
    { id: "f", folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 },
  ]);
  await selectKeys(el, ["folder:f"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("wt-delete-dialog")?.open).toBe(true));
  expect(deleteRoot(el)?.querySelector(".summary")?.textContent).toBe("The category is empty.");
  expect(el.api.summariseFolders).toHaveBeenCalledExactlyOnceWith(["f"]);
  expect(el.api.deleteProductItems).not.toHaveBeenCalled();
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(el.api.deleteProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: [], categoryIds: ["f"] },
      "move_up",
      [{ id: "f", folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 }],
    ),
  );
  expect(dialog(el)).toBeNull();
  await vi.waitFor(() => expect(count(el)).toBe("0 selected"));
});
it.each([
  ["en-GB", 1, "Delete Food?", "This can't be undone."],
  ["es", 2, "¿Eliminar Food?", "Esta acción no se puede deshacer."],
] as const)(
  "asks before deleting a category whose only contents are routing rules (%s, %i rules)",
  async (locale, rules, heading, warning) => {
    setLocale(locale);
    const el = await mountBrowser();
    const summary = {
      id: "f",
      folders: 0,
      products: 0,
      activeProducts: 0,
      routes: rules,
      ownRoutes: rules,
    };
    vi.mocked(el.api.summariseFolders).mockResolvedValue([summary]);
    await selectKeys(el, ["folder:f"]);
    await press(el, "delete");
    await vi.waitFor(() => expect(operationModal(el)?.heading).toBe(heading));
    expect(irreversible(el)?.textContent?.trim()).toBe(warning);
    expect(el.api.deleteProductItems).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("fieldset")).toBeNull();
    expect(el.shadowRoot!.querySelector("input[name=contents]")).toBeNull();
    await press(el, "confirm");
    await vi.waitFor(() =>
      expect(el.api.deleteProductItems).toHaveBeenCalledExactlyOnceWith(
        { productIds: [], categoryIds: ["f"] },
        "move_up",
        [summary],
      ),
    );
    await vi.waitFor(() => expect(dialog(el)).toBeNull());
  },
);
it("still asks what happens to the contents when a category holding only routing rules is deleted beside one holding a product", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.summariseFolders).mockResolvedValue([
    { id: "d", folders: 0, products: 1, activeProducts: 1, routes: 0, ownRoutes: 0 },
    { id: "f", folders: 0, products: 0, activeProducts: 0, routes: 2, ownRoutes: 2 },
  ]);
  await selectKeys(el, ["folder:d", "folder:f"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("fieldset legend")?.textContent).toContain(
      "What happens to their contents?",
    ),
  );
  expect(el.shadowRoot!.querySelector("input[value=move_up]")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("input[value=delete]")).not.toBeNull();
});
const deletePreviewError = en["action.delete_preview_error"];
it.each(["network", "offline", "missing", "partial"])(
  "keeps deletion disabled and quiet on %s summary",
  async (state) => {
    const el = await mountBrowser();
    if (state === "offline")
      vi.mocked(el.api.summariseFolders).mockRejectedValue({ code: "connection.failed" });
    else if (state === "network")
      vi.mocked(el.api.summariseFolders).mockRejectedValue(new Error("network"));
    else
      vi.mocked(el.api.summariseFolders).mockResolvedValue(
        state === "missing"
          ? []
          : [{ id: "d", folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 }],
      );
    await selectKeys(el, ["folder:d", "folder:f"]);
    await press(el, "delete");
    const retry = () => deleteRoot(el)?.querySelector<HTMLElement>("[data-first-read-retry]");
    await expect.poll(() => retry()?.textContent?.trim()).toBe("Try again");
    expect(deleteRoot(el)?.querySelector("[role=alert]")?.textContent).toContain(
      state === "offline" ? "Can't reach the box." : deletePreviewError,
    );
    const confirm = operationConfirm(el)!;
    expect(confirm.getAttribute("disabled")).not.toBeNull();
    expect(confirm.variant).toBe("secondary");
    expect(el.api.deleteProductItems).not.toHaveBeenCalled();
    vi.mocked(el.api.summariseFolders).mockResolvedValue(
      ["d", "f"].map((id) => ({
        id,
        folders: 0,
        products: 0,
        activeProducts: 0,
        routes: 0,
        ownRoutes: 0,
      })),
    );
    retry()!.click();
    await expect.poll(() => operationConfirm(el)?.disabled).toBe(false);
    expect(confirm.isConnected).toBe(true);
    expect(el.api.summariseFolders).toHaveBeenLastCalledWith(["d", "f"]);
    expect(el.api.deleteProductItems).not.toHaveBeenCalled();
  },
);
it("shows folder contents, defaults to moving up, and sends the delete choice", async () => {
  const el = await mountBrowser();
  await selectKeys(el, ["folder:d"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("1 category and 2 products"));
  const radio = el.shadowRoot!.querySelector<HTMLInputElement>("input[value=delete]")!;
  expect(el.shadowRoot!.querySelector<HTMLInputElement>("input[value=move_up]")!.checked).toBe(
    true,
  );
  radio.click();
  await el.updateComplete;
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(el.api.deleteProductItems).toHaveBeenCalledWith(
      { productIds: [], categoryIds: ["d"] },
      "delete",
      [{ id: "d", folders: 1, products: 2, activeProducts: 2, routes: 1, ownRoutes: 1 }],
    ),
  );
});
function contentsLabels(el: ProductBrowser): [string, string] {
  const label = (value: string) =>
    el.shadowRoot!.querySelector(`input[value=${value}] + span`)!.textContent!.trim();
  return [label("move_up"), label("delete")];
}
const contents = (folders: number, active: number, routes = 0, ownRoutes = 0, disabled = 0) => ({
  folders,
  products: active + disabled,
  activeProducts: active,
  routes,
  ownRoutes,
});
const WINE = [...CATEGORIES, folder("w", "Wine", "d"), folder("r", "Red", "w")];
it.each([
  [
    "en-GB",
    { b: contents(1, 3) },
    "Keep its 1 category and 3 products, move to Drinks",
    "Delete its 1 category and 3 products too",
  ],
  [
    "en-GB",
    { b: contents(1, 0) },
    "Keep its 1 category, move to Drinks",
    "Delete its 1 category too",
  ],
  [
    "en-GB",
    { b: contents(2, 0) },
    "Keep its 2 categories, move to Drinks",
    "Delete its 2 categories too",
  ],
  [
    "en-GB",
    { d: contents(0, 1) },
    "Keep its 1 product, with no category",
    "Delete its 1 product too",
  ],
  [
    "en-GB",
    { b: contents(0, 2) },
    "Keep its 2 products, move to Drinks",
    "Delete its 2 products too",
  ],
  [
    "en-GB",
    { b: contents(2, 3, 0, 0, 2) },
    "Keep its 2 categories and 3 products, move to Drinks",
    "Delete its 2 categories and 3 products too",
  ],
  [
    "en-GB",
    { b: contents(1, 3, 3, 1) },
    "Keep its 1 category and 3 products, move to Drinks",
    "Delete its 1 category and 3 products too",
  ],
  [
    "en-GB",
    { b: contents(1, 0, 2, 1) },
    "Keep its 1 category, move to Drinks",
    "Delete its 1 category too",
  ],
  [
    "en-GB",
    { b: contents(1, 1), f: contents(0, 1) },
    "Keep their 1 category and 2 products, in their parent categories",
    "Delete their 1 category and 2 products too",
  ],
  [
    "en-GB",
    { r: contents(0, 1) },
    "Keep its 1 product, move to Drinks › Wine",
    "Delete its 1 product too",
  ],
  [
    "es",
    { b: contents(1, 3) },
    "Conservar su categoría y sus 3 productos, mover a Drinks",
    "Eliminar también su categoría y sus 3 productos",
  ],
  [
    "es",
    { b: contents(1, 0) },
    "Conservar su categoría, mover a Drinks",
    "Eliminar también su categoría",
  ],
  [
    "es",
    { b: contents(2, 0) },
    "Conservar sus 2 categorías, mover a Drinks",
    "Eliminar también sus 2 categorías",
  ],
  [
    "es",
    { d: contents(0, 1) },
    "Conservar su producto, sin categoría",
    "Eliminar también su producto",
  ],
  [
    "es",
    { b: contents(1, 3, 4, 1) },
    "Conservar su categoría y sus 3 productos, mover a Drinks",
    "Eliminar también su categoría y sus 3 productos",
  ],
  [
    "es",
    { b: contents(1, 0, 2, 1) },
    "Conservar su categoría, mover a Drinks",
    "Eliminar también su categoría",
  ],
  [
    "es",
    { b: contents(1, 1), f: contents(0, 1) },
    "Conservar su categoría y sus 2 productos, en sus categorías superiores",
    "Eliminar también su categoría y sus 2 productos",
  ],
] as const)(
  "words both answers about the contents from the active products and subcategories, leaving out what is zero (%s, case %#)",
  async (locale, summaries, keep, deleteToo) => {
    setLocale(locale);
    const el = await mountBrowser({ categories: WINE });
    vi.mocked(el.api.summariseFolders).mockResolvedValue(
      Object.entries(summaries).map(([id, counts]) => ({ id, ...counts })),
    );
    await toggleCategory(el, "d");
    await toggleCategory(el, "w");
    await selectKeys(
      el,
      Object.keys(summaries).map((id) => `folder:${id}`),
    );
    await press(el, "delete");
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("fieldset")).not.toBeNull());
    expect(contentsLabels(el)).toEqual([keep, deleteToo]);
  },
);
it("leaves out a single category's path when the title already names it", async () => {
  const el = await mountBrowser();
  await selectKeys(el, ["folder:d"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(operationModal(el)?.heading).toBe("Delete Drinks?"));
  expect(dialog(el)!.querySelector('[data-test="deleting"]')).toBeNull();
});
it("shows the delete dialog at the compact size", async () => {
  const el = await mountBrowser();
  await selectKeys(el, ["folder:d"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("fieldset")).not.toBeNull());
  expect(operationModal(el)!.getAttribute("size")).toBe("compact");
});
it.each([
  ["en-GB", contents(0, 0, 0, 0, 2), /disabl/i, "This can't be undone."],
  ["en-GB", contents(0, 0, 1, 1, 1), /disabl/i, "This can't be undone."],
  ["es", contents(0, 0, 0, 0, 1), /deshabilit/i, "Esta acción no se puede deshacer."],
] as const)(
  "asks nothing about the contents of a category holding only disabled products, says nothing about them, and moves them up (%s, case %#)",
  async (locale, counts, disabledWord, warning) => {
    setLocale(locale);
    const el = await mountBrowser();
    const summary = { id: "f", ...counts };
    vi.mocked(el.api.summariseFolders).mockResolvedValue([summary]);
    await selectKeys(el, ["folder:f"]);
    await press(el, "delete");
    await vi.waitFor(() =>
      expect(operationModal(el)?.heading).toBe(
        locale === "es" ? "¿Eliminar Food?" : "Delete Food?",
      ),
    );
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("wt-delete-dialog")?.loading).toBe(false),
    );
    expect(el.shadowRoot!.querySelector("fieldset")).toBeNull();
    expect(el.shadowRoot!.querySelector("input[name=contents]")).toBeNull();
    const text = [...el.shadowRoot!.querySelector("form")!.querySelectorAll("p")].map((paragraph) =>
      paragraph.textContent!.trim(),
    );
    expect(text).toEqual([]);
    expect(deleteRoot(el)?.querySelector(".summary")).toBeNull();
    expect(irreversible(el)?.textContent?.trim()).toBe(warning);
    expect(dialog(el)!.textContent).not.toMatch(disabledWord);
    expect(el.api.deleteProductItems).not.toHaveBeenCalled();
    await press(el, "confirm");
    await vi.waitFor(() =>
      expect(el.api.deleteProductItems).toHaveBeenCalledExactlyOnceWith(
        { productIds: [], categoryIds: ["f"] },
        "move_up",
        [summary],
      ),
    );
  },
);
it("counts only additional contents when a parent and its child are selected", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.summariseFolders).mockResolvedValue([
    { id: "d", ...contents(1, 2, 4, 1) },
    { id: "b", ...contents(0, 1, 2, 2) },
  ]);
  await toggleCategory(el, "d");
  await selectKeys(el, ["folder:d", "folder:b"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  expect(contentsLabels(el)[1]).toBe("Delete their 2 products too");
});
it("asks for confirmation again when only the category's own routing rules changed", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.summariseFolders)
    .mockResolvedValueOnce([
      { id: "d", folders: 1, products: 2, activeProducts: 2, routes: 2, ownRoutes: 0 },
    ])
    .mockResolvedValue([
      { id: "d", folders: 1, products: 2, activeProducts: 2, routes: 2, ownRoutes: 1 },
    ]);
  await selectKeys(el, ["folder:d"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(operationAlert(el)?.textContent).toBe(en["folders.summary_changed"]),
  );
  expect(el.api.deleteProductItems).not.toHaveBeenCalled();
});
it.each([
  ["en-GB", ["Mains (2 of 3)", "Drinks › Beer"]],
  ["es", ["Mains (2 de 3)", "Drinks › Beer"]],
] as const)(
  "names each category it would delete by its path, numbering one whose path others share (%s)",
  async (locale, names) => {
    setLocale(locale);
    const el = await mountBrowser({
      categories: [
        folder("m1", "Mains", null),
        folder("d", "Drinks", null),
        folder("m2", "Mains", null),
        folder("b", "Beer", "d"),
        folder("m3", "Mains", null),
      ],
      products: [product("steak", "Steak", "m2")],
    });
    vi.mocked(el.api.summariseFolders).mockResolvedValue([
      { id: "m2", folders: 0, products: 1, activeProducts: 1, routes: 0, ownRoutes: 0 },
      { id: "b", folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 },
    ]);
    await toggleCategory(el, "d");
    await selectKeys(el, ["folder:m2", "folder:b"]);
    await press(el, "delete");
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    expect(
      [...el.shadowRoot!.querySelectorAll('[data-test="deleting"] li')].map((item) =>
        item.textContent!.trim(),
      ),
    ).toEqual(names);
  },
);
it("numbers categories sharing a path in the order the list draws them, each under its own parent", async () => {
  const el = await mountBrowser({
    categories: [
      folder("f1", "Food", null),
      folder("f2", "Food", null),
      folder("x", "Mains", "f2"),
      folder("y", "Mains", "f1"),
    ],
    products: [],
  });
  vi.mocked(el.api.summariseFolders).mockResolvedValue([
    { id: "x", ...contents(0, 1) },
    { id: "y", ...contents(0, 1) },
  ]);
  await toggleCategory(el, "f1");
  await toggleCategory(el, "f2");
  expect(await rowKeys(el)).toEqual(["folder:f1", "folder:y", "folder:f2", "folder:x"]);
  await selectKeys(el, ["folder:x", "folder:y"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  expect(
    [...dialog(el)!.querySelectorAll('[data-test="category-delete-destinations"] li')].map((item) =>
      item.textContent!.replace(/\s+/g, " ").trim(),
    ),
  ).toEqual(["Food › Mains (2 of 2) → Food (2 of 2)", "Food › Mains (1 of 2) → Food (1 of 2)"]);
});
it("shows a shared category name literally beside its number, even when it reads like a placeholder", async () => {
  const name = "Mains $& {position} {total}";
  const el = await mountBrowser({
    categories: [folder("m1", name, null), folder("m2", name, null), folder("m3", name, null)],
    products: [],
  });
  vi.mocked(el.api.summariseFolders).mockResolvedValue([
    { id: "m2", folders: 0, products: 1, activeProducts: 1, routes: 0, ownRoutes: 0 },
  ]);
  await selectKeys(el, ["folder:m2"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  expect(el.shadowRoot!.querySelector('[data-test="deleting"] li')!.textContent!.trim()).toBe(
    `${name} (2 of 3)`,
  );
});
it("asks before deleting a category holding only a disabled product, asking nothing about it and not calling it disabled", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.summariseFolders).mockResolvedValue([
    { id: "f", folders: 0, products: 1, activeProducts: 0, routes: 0, ownRoutes: 0 },
  ]);
  await selectKeys(el, ["folder:f"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-delete-dialog")?.loading).toBe(false),
  );
  expect(el.shadowRoot!.querySelector("fieldset")).toBeNull();
  expect(dialog(el)!.textContent).not.toMatch(/disabl/i);
  expect(el.api.deleteProductItems).not.toHaveBeenCalled();
});
it.each([
  [
    "en-GB",
    { folders: 1, products: 3, activeProducts: 2 },
    "Delete its 1 category and 2 products too",
  ],
  ["en-GB", { folders: 0, products: 4, activeProducts: 2 }, "Delete its 2 products too"],
  ["en-GB", { folders: 0, products: 2, activeProducts: 0 }, null],
  [
    "es",
    { folders: 1, products: 3, activeProducts: 1 },
    "Eliminar también su categoría y su producto",
  ],
  ["es", { folders: 0, products: 1, activeProducts: 0 }, null],
  ["es", { folders: 0, products: 2, activeProducts: 0 }, null],
] as const)(
  "the delete choice counts only the active products and is not offered when none is active (%s, %o)",
  async (locale, counts, sentence) => {
    setLocale(locale);
    const el = await mountBrowser();
    vi.mocked(el.api.summariseFolders).mockResolvedValue([
      { id: "f", ...counts, routes: 0, ownRoutes: 0 },
    ]);
    await selectKeys(el, ["folder:f"]);
    await press(el, "delete");
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("wt-delete-dialog")?.loading).toBe(false),
    );
    if (sentence === null) expect(el.shadowRoot!.querySelector("fieldset")).toBeNull();
    else expect(contentsLabels(el)[1]).toBe(sentence);
    expect(dialog(el)!.textContent).not.toMatch(/already|ya deshabilitad/);
  },
);
it("words the whole English delete choice when every product to delete is active", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.summariseFolders).mockResolvedValue([
    { id: "f", folders: 1, products: 2, activeProducts: 2, routes: 0, ownRoutes: 0 },
  ]);
  await selectKeys(el, ["folder:f"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  expect(
    el.shadowRoot!.querySelector("input[value=delete]")!.parentElement!.textContent!.trim(),
  ).toBe("Delete its 1 category and 2 products too");
});
it("words the whole Spanish delete choice when one of the products to delete is disabled", async () => {
  setLocale("es");
  const el = await mountBrowser();
  vi.mocked(el.api.summariseFolders).mockResolvedValue([
    { id: "f", folders: 0, products: 3, activeProducts: 2, routes: 0, ownRoutes: 0 },
  ]);
  await selectKeys(el, ["folder:f"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  expect(
    el.shadowRoot!.querySelector("input[value=delete]")!.parentElement!.textContent!.trim(),
  ).toBe("Eliminar también sus 2 productos");
});
it("sums every selected category's active products, leaving out the disabled ones, when only one of them holds disabled products", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.summariseFolders).mockResolvedValue([
    { id: "d", folders: 1, products: 2, activeProducts: 2, routes: 0, ownRoutes: 0 },
    { id: "f", folders: 0, products: 3, activeProducts: 1, routes: 0, ownRoutes: 0 },
  ]);
  await selectKeys(el, ["folder:d", "folder:f"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  expect(contentsLabels(el)).toEqual([
    "Keep their 1 category and 3 products, at the top level",
    "Delete their 1 category and 3 products too",
  ]);
});
it("reads the contents again at Delete and, when they changed, shows the new counts instead of deleting", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.summariseFolders)
    .mockResolvedValueOnce([
      { id: "d", folders: 1, products: 2, activeProducts: 2, routes: 1, ownRoutes: 1 },
    ])
    .mockResolvedValue([
      { id: "d", folders: 2, products: 3, activeProducts: 3, routes: 1, ownRoutes: 1 },
    ]);
  await selectKeys(el, ["folder:d"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("1 category and 2 products"));
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(operationAlert(el)?.textContent).toBe(
      "These categories changed while this window was open.",
    ),
  );
  expect(el.shadowRoot!.textContent).toContain("2 categories and 3 products");
  expect(dialog(el)).not.toBeNull();
  expect(el.api.deleteProductItems).not.toHaveBeenCalled();
  expect(el.api.summariseFolders).toHaveBeenNthCalledWith(2, ["d"]);
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(el.api.deleteProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: [], categoryIds: ["d"] },
      "move_up",
      [{ id: "d", folders: 2, products: 3, activeProducts: 3, routes: 1, ownRoutes: 1 }],
    ),
  );
  expect(el.api.summariseFolders).toHaveBeenCalledTimes(3);
});
it.each([
  ["folders", { folders: 2 }, false],
  ["activeProducts", { activeProducts: 1 }, false],
  ["routes", { routes: 3 }, false],
  ["ownRoutes", { ownRoutes: 2 }, false],
  ["products", { products: 3 }, true],
] as const)(
  "at Delete, a change in %s alone is checked against what the dialog showed",
  async (_field, change, deletes) => {
    const el = await mountBrowser();
    const shown = { id: "d", folders: 1, products: 2, activeProducts: 2, routes: 2, ownRoutes: 1 };
    vi.mocked(el.api.summariseFolders)
      .mockResolvedValueOnce([shown])
      .mockResolvedValue([{ ...shown, ...change }]);
    await selectKeys(el, ["folder:d"]);
    await press(el, "delete");
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await press(el, "confirm");
    await vi.waitFor(() => expect(el.api.summariseFolders).toHaveBeenCalledTimes(2));
    if (deletes) await vi.waitFor(() => expect(el.api.deleteProductItems).toHaveBeenCalledOnce());
    else {
      await vi.waitFor(() =>
        expect(operationAlert(el)?.textContent).toBe(en["folders.summary_changed"]),
      );
      expect(el.api.deleteProductItems).not.toHaveBeenCalled();
    }
  },
);
it("at Delete, sends the count of every product read then when only inactive products changed", async () => {
  const el = await mountBrowser();
  const shown = { id: "d", folders: 1, products: 2, activeProducts: 2, routes: 1, ownRoutes: 1 };
  vi.mocked(el.api.summariseFolders)
    .mockResolvedValueOnce([shown])
    .mockResolvedValue([{ ...shown, products: 3 }]);
  await selectKeys(el, ["folder:d"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(el.api.deleteProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: [], categoryIds: ["d"] },
      "move_up",
      [{ id: "d", folders: 1, products: 3, activeProducts: 2, routes: 1, ownRoutes: 1 }],
    ),
  );
});
it("at Delete, a disabled product joining a category that held only routing rules is no change: the first confirm deletes it, saying nothing about the product", async () => {
  const el = await mountBrowser();
  const shown = { id: "f", folders: 0, products: 0, activeProducts: 0, routes: 2, ownRoutes: 2 };
  const changed = { ...shown, products: 1 };
  vi.mocked(el.api.summariseFolders).mockResolvedValueOnce([shown]).mockResolvedValue([changed]);
  await selectKeys(el, ["folder:f"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  expect(el.shadowRoot!.querySelector("fieldset")).toBeNull();
  expect(dialog(el)!.textContent).not.toMatch(/disabl/i);
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(el.api.deleteProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: [], categoryIds: ["f"] },
      "move_up",
      [changed],
    ),
  );
  await vi.waitFor(() => expect(dialog(el)).toBeNull());
});
it.each([
  ["a subcategory", { folders: 1 }],
  ["an active product", { products: 1, activeProducts: 1 }],
] as const)(
  "at Delete, %s joining a category whose dialog asked nothing about contents shows the new counts instead of deleting",
  async (_what, change) => {
    const el = await mountBrowser();
    const shown = { id: "f", folders: 0, products: 0, activeProducts: 0, routes: 2, ownRoutes: 2 };
    vi.mocked(el.api.summariseFolders)
      .mockResolvedValueOnce([shown])
      .mockResolvedValue([{ ...shown, ...change }]);
    await selectKeys(el, ["folder:f"]);
    await press(el, "delete");
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    expect(el.shadowRoot!.querySelector("fieldset")).toBeNull();
    await press(el, "confirm");
    await vi.waitFor(() =>
      expect(operationAlert(el)?.textContent).toBe(en["folders.summary_changed"]),
    );
    expect(el.api.deleteProductItems).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("fieldset")).not.toBeNull();
  },
);
it.each(["the read at Delete", "the server's refusal"])(
  'after the "Delete its contents" answer was chosen, a category found by %s to hold only routing rules is deleted moving nothing up',
  async (path) => {
    const el = await mountBrowser();
    const full = { id: "f", folders: 0, products: 1, activeProducts: 1, routes: 2, ownRoutes: 2 };
    const rules = { ...full, products: 0, activeProducts: 0 };
    vi.mocked(el.api.summariseFolders).mockResolvedValueOnce([full]);
    if (path === "the server's refusal") {
      vi.mocked(el.api.summariseFolders).mockResolvedValueOnce([full]);
      vi.mocked(el.api.deleteProductItems).mockRejectedValueOnce({
        code: "category.contents_changed",
        params: { categoryId: "f" },
        status: 409,
      });
    }
    vi.mocked(el.api.summariseFolders).mockResolvedValue([rules]);
    await selectKeys(el, ["folder:f"]);
    await press(el, "delete");
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    el.shadowRoot!.querySelector<HTMLInputElement>("input[value=delete]")!.click();
    await el.updateComplete;
    await press(el, "confirm");
    await vi.waitFor(() => expect(operationAlert(el)).not.toBeNull());
    expect(el.shadowRoot!.querySelector("fieldset")).toBeNull();
    vi.mocked(el.api.deleteProductItems).mockClear();
    await press(el, "confirm");
    await vi.waitFor(() =>
      expect(el.api.deleteProductItems).toHaveBeenCalledExactlyOnceWith(
        { productIds: [], categoryIds: ["f"] },
        "move_up",
        [rules],
      ),
    );
  },
);
it("deletes nothing when a category is gone by the time Delete is pressed", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.summariseFolders)
    .mockResolvedValueOnce([
      { id: "d", folders: 1, products: 2, activeProducts: 2, routes: 1, ownRoutes: 1 },
    ])
    .mockRejectedValue({ code: "category.not_found", params: { categoryId: "d" } });
  await selectKeys(el, ["folder:d"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("1 category and 2 products"));
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(operationAlert(el)?.textContent).toBe(codeMessage("category.not_found")),
  );
  expect(dialog(el)).not.toBeNull();
  expect(el.api.deleteProductItems).not.toHaveBeenCalled();
});
it("deletes nothing when the second read leaves a category out", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.summariseFolders)
    .mockResolvedValueOnce([
      { id: "d", folders: 1, products: 2, activeProducts: 2, routes: 1, ownRoutes: 1 },
    ])
    .mockResolvedValue([]);
  await selectKeys(el, ["folder:d"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await press(el, "confirm");
  await vi.waitFor(() => expect(operationAlert(el)?.textContent).toBe(deletePreviewError));
  expect(dialog(el)).not.toBeNull();
  expect(el.api.deleteProductItems).not.toHaveBeenCalled();
});
it("deletes nothing when the second read fails without a code, and says the contents could not be read", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.summariseFolders)
    .mockResolvedValueOnce([
      { id: "d", folders: 1, products: 2, activeProducts: 2, routes: 1, ownRoutes: 1 },
    ])
    .mockRejectedValue(new TypeError("unreadable reply"));
  await selectKeys(el, ["folder:d"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await press(el, "confirm");
  await vi.waitFor(() => expect(operationAlert(el)?.textContent).toBe(deletePreviewError));
  expect(dialog(el)).not.toBeNull();
  expect(el.api.deleteProductItems).not.toHaveBeenCalled();
});
it("deletes nothing when the second read's reply is not a list, and says the contents could not be read", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.summariseFolders)
    .mockResolvedValueOnce([
      { id: "d", folders: 1, products: 2, activeProducts: 2, routes: 1, ownRoutes: 1 },
    ])
    .mockResolvedValue({} as never);
  await selectKeys(el, ["folder:d"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await press(el, "confirm");
  await vi.waitFor(() => expect(operationAlert(el)?.textContent).toBe(deletePreviewError));
  expect(dialog(el)).not.toBeNull();
  expect(el.api.deleteProductItems).not.toHaveBeenCalled();
});
it("after a failed second read keeps Delete enabled, and pressing it again reads again and deletes", async () => {
  const el = await mountBrowser();
  const shown = { id: "d", folders: 1, products: 2, activeProducts: 2, routes: 1, ownRoutes: 1 };
  vi.mocked(el.api.summariseFolders)
    .mockResolvedValueOnce([shown])
    .mockRejectedValueOnce(new TypeError("unreadable reply"))
    .mockResolvedValue([shown]);
  await selectKeys(el, ["folder:d"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await press(el, "confirm");
  await vi.waitFor(() => expect(operationAlert(el)?.textContent).toBe(deletePreviewError));
  await vi.waitFor(() => expect(operationConfirm(el)!.getAttribute("disabled")).toBeNull());
  await press(el, "confirm");
  await vi.waitFor(() => expect(el.api.deleteProductItems).toHaveBeenCalledOnce());
  expect(el.api.summariseFolders).toHaveBeenCalledTimes(3);
  expect(el.api.deleteProductItems).toHaveBeenCalledWith(
    { productIds: [], categoryIds: ["d"] },
    "move_up",
    [{ id: "d", folders: 1, products: 2, activeProducts: 2, routes: 1, ownRoutes: 1 }],
  );
});
it("sends the counts read before deleting with the delete, one entry per selected category", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.summariseFolders).mockResolvedValue([
    { id: "b", folders: 0, products: 1, activeProducts: 1, routes: 2, ownRoutes: 2 },
    { id: "f", folders: 3, products: 5, activeProducts: 4, routes: 0, ownRoutes: 0 },
  ]);
  await toggleCategory(el, "d");
  await selectKeys(el, ["folder:f", "folder:b"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(el.api.deleteProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: [], categoryIds: ["f", "b"] },
      "move_up",
      [
        { id: "f", folders: 3, products: 5, activeProducts: 4, routes: 0, ownRoutes: 0 },
        { id: "b", folders: 0, products: 1, activeProducts: 1, routes: 2, ownRoutes: 2 },
      ],
    ),
  );
});
it("when the server refuses because the contents changed, shows the new counts, and a second Delete sends them", async () => {
  const el = await mountBrowser();
  const shown = { id: "d", folders: 1, products: 2, activeProducts: 2, routes: 1, ownRoutes: 1 };
  const changed = { id: "d", folders: 2, products: 3, activeProducts: 3, routes: 1, ownRoutes: 1 };
  vi.mocked(el.api.summariseFolders)
    .mockResolvedValueOnce([shown])
    .mockResolvedValueOnce([shown])
    .mockResolvedValue([changed]);
  vi.mocked(el.api.deleteProductItems).mockRejectedValueOnce({
    code: "category.contents_changed",
    params: { categoryId: "d" },
    status: 409,
  });
  await selectKeys(el, ["folder:d"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("1 category and 2 products"));
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(operationAlert(el)?.textContent).toBe(codeMessage("category.contents_changed")),
  );
  expect(el.shadowRoot!.textContent).toContain("2 categories and 3 products");
  expect(dialog(el)).not.toBeNull();
  expect(el.api.summariseFolders).toHaveBeenCalledTimes(3);
  expect(el.api.deleteProductItems).toHaveBeenCalledExactlyOnceWith(
    { productIds: [], categoryIds: ["d"] },
    "move_up",
    [{ id: "d", folders: 1, products: 2, activeProducts: 2, routes: 1, ownRoutes: 1 }],
  );
  await vi.waitFor(() => expect(operationConfirm(el)!.getAttribute("disabled")).toBeNull());
  await press(el, "confirm");
  await vi.waitFor(() => expect(el.api.deleteProductItems).toHaveBeenCalledTimes(2));
  expect(el.api.deleteProductItems).toHaveBeenLastCalledWith(
    { productIds: [], categoryIds: ["d"] },
    "move_up",
    [{ id: "d", folders: 2, products: 3, activeProducts: 3, routes: 1, ownRoutes: 1 }],
  );
  await vi.waitFor(() => expect(dialog(el)).toBeNull());
});
it("when the server refuses an empty category's delete because it is no longer empty, opens the dialog with the new counts", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.summariseFolders)
    .mockResolvedValueOnce([
      { id: "f", folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 },
    ])
    .mockResolvedValueOnce([
      { id: "f", folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 },
    ])
    .mockResolvedValue([
      { id: "f", folders: 0, products: 1, activeProducts: 1, routes: 0, ownRoutes: 0 },
    ]);
  vi.mocked(el.api.deleteProductItems).mockRejectedValueOnce({
    code: "category.contents_changed",
    params: { categoryId: "f" },
    status: 409,
  });
  await selectKeys(el, ["folder:f"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(operationConfirm(el)?.disabled).toBe(false));
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(operationAlert(el)?.textContent).toBe(codeMessage("category.contents_changed")),
  );
  expect(dialog(el)).not.toBeNull();
  expect(contentsLabels(el)).toEqual([
    "Keep its 1 product, with no category",
    "Delete its 1 product too",
  ]);
  expect(el.api.deleteProductItems).toHaveBeenCalledExactlyOnceWith(
    { productIds: [], categoryIds: ["f"] },
    "move_up",
    [{ id: "f", folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 }],
  );
});
it("when the server refuses an empty category's delete because a disabled product joined it, opens the dialog asking nothing about it, and a second Delete moves it up", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.summariseFolders)
    .mockResolvedValueOnce([
      { id: "f", folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 },
    ])
    .mockResolvedValueOnce([
      { id: "f", folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 },
    ])
    .mockResolvedValue([
      { id: "f", folders: 0, products: 1, activeProducts: 0, routes: 0, ownRoutes: 0 },
    ]);
  vi.mocked(el.api.deleteProductItems).mockRejectedValueOnce({
    code: "category.contents_changed",
    params: { categoryId: "f" },
    status: 409,
  });
  await selectKeys(el, ["folder:f"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(operationConfirm(el)?.disabled).toBe(false));
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(operationAlert(el)?.textContent).toBe(en["folders.changed_unshown"]),
  );
  expect(dialog(el)).not.toBeNull();
  expect(el.shadowRoot!.querySelector("fieldset")).toBeNull();
  expect(dialog(el)!.textContent).not.toMatch(/disabl/i);
  await vi.waitFor(() => expect(operationConfirm(el)!.getAttribute("disabled")).toBeNull());
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(el.api.deleteProductItems).toHaveBeenLastCalledWith(
      { productIds: [], categoryIds: ["f"] },
      "move_up",
      [{ id: "f", folders: 0, products: 1, activeProducts: 0, routes: 0, ownRoutes: 0 }],
    ),
  );
});
it.each([
  ["en-GB", "a disabled product joined", { products: 4 }],
  ["en-GB", "a disabled product left", { products: 2 }],
  ["en-GB", "the category routing rules changed", { ownRoutes: 0, routes: 2 }],
  ["es", "a disabled product joined", { products: 4 }],
  ["en-GB", "the contents changed and changed back", {}],
] as const)(
  "when the server refuses because the contents changed but nothing the dialog shows did, says so instead of asking to check the counts (%s, %s), and a second Delete sends the new counts",
  async (locale, _what, change) => {
    setLocale(locale);
    const el = await mountBrowser();
    const shown = { id: "d", folders: 1, products: 3, activeProducts: 2, routes: 1, ownRoutes: 1 };
    const fresh = { ...shown, ...change };
    vi.mocked(el.api.summariseFolders)
      .mockResolvedValueOnce([shown])
      .mockResolvedValueOnce([shown])
      .mockResolvedValue([fresh]);
    vi.mocked(el.api.deleteProductItems).mockRejectedValueOnce({
      code: "category.contents_changed",
      params: { categoryId: "d" },
      status: 409,
    });
    const shownText = () =>
      [...dialog(el)!.querySelectorAll("form > :not([role=alert])")]
        .map((node) => node.textContent)
        .join("|");
    await selectKeys(el, ["folder:d"]);
    await press(el, "delete");
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("fieldset")).not.toBeNull());
    await vi.waitFor(() => expect(operationConfirm(el)!.disabled).toBe(false));
    const before = shownText();
    await press(el, "confirm");
    await vi.waitFor(() =>
      expect(operationAlert(el)?.textContent).toBe(
        (locale === "es" ? es : en)["folders.changed_unshown"],
      ),
    );
    expect(dialog(el)).not.toBeNull();
    expect(el.api.summariseFolders).toHaveBeenCalledTimes(3);
    await vi.waitFor(() => expect(operationConfirm(el)!.getAttribute("disabled")).toBeNull());
    expect(shownText()).toBe(before);
    await press(el, "confirm");
    await vi.waitFor(() => expect(el.api.deleteProductItems).toHaveBeenCalledTimes(2));
    expect(el.api.deleteProductItems).toHaveBeenLastCalledWith(
      { productIds: [], categoryIds: ["d"] },
      "move_up",
      [fresh],
    );
    await vi.waitFor(() => expect(dialog(el)).toBeNull());
  },
);
it("deletes a folder through its own row action", async () => {
  const el = await mountBrowser();
  (await tableOf(el))
    .shadowRoot!.querySelector<HTMLElement>('[data-test="delete-folder-d"]')!
    .click();
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(el.api.deleteProductItems).toHaveBeenCalledWith(
      { productIds: [], categoryIds: ["d"] },
      "move_up",
      [{ id: "d", folders: 1, products: 2, activeProducts: 2, routes: 1, ownRoutes: 1 }],
    ),
  );
});
it("deleting an empty category from its menu acts on that category alone, and leaves no menu open on another", async () => {
  const mains = [
    folder("m1", "Mains", null),
    folder("m2", "Mains", null),
    folder("m3", "Mains", null),
  ];
  const el = await mountBrowser({
    categories: mains,
    products: [product("steak", "Steak", "m2"), product("stew", "Stew", "m3", false)],
  });
  vi.mocked(el.api.summariseFolders).mockResolvedValue([
    { id: "m1", folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 },
  ]);
  const table = await tableOf(el);
  const menus = () => [...table.shadowRoot!.querySelectorAll("wt-row-actions")];
  const isOpen = (menu: Element) =>
    menu.shadowRoot!.querySelector("[popover]")!.matches(":popover-open");
  const menu = table.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
    '[data-test="actions-folder-m1"]',
  )!;
  menu.show();
  menu.querySelector<HTMLElement>('[data-test="delete-folder-m1"]')!.click();
  await vi.waitFor(() => expect(operationConfirm(el)?.disabled).toBe(false));
  expect(el.api.deleteProductItems).not.toHaveBeenCalled();
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(el.api.deleteProductItems).toHaveBeenCalledWith(
      { productIds: [], categoryIds: ["m1"] },
      "move_up",
      [{ id: "m1", folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 }],
    ),
  );
  expect(el.api.summariseFolders).toHaveBeenNthCalledWith(2, ["m1"]);
  expect(dialog(el)).toBeNull();
  expect(menus().filter(isOpen)).toEqual([]);
  el.categories = mains.slice(1);
  await tableOf(el);
  expect(await rowKeys(el)).toEqual(["folder:m2", "folder:m3"]);
  expect(menus().filter(isOpen)).toEqual([]);
  expect(menu.isConnected).toBe(false);
});
it.each([1, 2])(
  "confirms archiving %i products with permanent and sales wording",
  async (number) => {
    const el = await mountBrowser();
    await toggleCategory(el, "d");
    await selectKeys(el, number === 1 ? ["bread"] : ["bread", "cola"]);
    expect(selectionControl(el, "delete")!.textContent!.trim()).toBe("Delete");
    await press(el, "delete");
    expect(operationModal(el)!.heading).toBe(number === 1 ? "Delete Bread?" : "Delete 2 products?");
    await vi.waitFor(() => expect(operationConfirm(el)!.disabled).toBe(false));
    expect(deleteBody(el)).toContain("past sales");
    expect(irreversible(el)?.textContent).toBe("This can't be undone.");
    expect(deleteBody(el)).toContain(number === 1 ? DELETE_PRODUCT : DELETE_PRODUCTS);
    expect(deleteBody(el)).not.toContain("inactive");
    expect(operationConfirm(el)!.textContent!.trim()).toBe("Delete");
    await press(el, "confirm");
    await vi.waitFor(() =>
      expect(el.api.deleteProductItems).toHaveBeenCalledWith(
        { productIds: number === 1 ? ["bread"] : ["bread", "cola"], categoryIds: [] },
        "move_up",
        [],
      ),
    );
  },
);
const DELETE_PRODUCT =
  "The till stops selling the product, and it comes off the extras lists that offer it. Its past sales are kept, and a new product can take its name.";
const DELETE_PRODUCTS =
  "The till stops selling the products, and they come off the extras lists that offer them. Their past sales are kept.";
const deleteBody = (el: ProductBrowser) =>
  [
    ...(deleteRoot(el)?.querySelectorAll("[data-group=ends] li") ?? []),
    ...dialog(el)!.querySelectorAll("form > p"),
  ]
    .map((line) => line.textContent!.replace(/\s+/g, " ").trim())
    .join(" ");
async function openBulkDelete(keys: string[], menus: () => Promise<number>) {
  const el = await mountBrowser();
  vi.mocked(el.api.countProductMenus).mockImplementation(menus);
  await toggleCategory(el, "d");
  await selectKeys(el, keys);
  await press(el, "delete");
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  return el;
}
it.each([
  [3, `${DELETE_PRODUCTS} They come off the 3 menus they are on.`],
  [1, `${DELETE_PRODUCTS} They come off the one menu they are on.`],
  [0, DELETE_PRODUCTS],
] as const)(
  "says how many menus the products come off when they are on %i",
  async (menus, body) => {
    const el = await openBulkDelete(["bread", "cola"], () => Promise.resolve(menus));
    expect(el.api.countProductMenus).toHaveBeenCalledExactlyOnceWith(["bread", "cola"], "delete");
    expect(deleteBody(el)).toBe(body);
  },
);
it("says the menus one selected product comes off with the product as the subject", async () => {
  const el = await openBulkDelete(["bread"], () => Promise.resolve(2));
  expect(deleteBody(el)).toBe(
    "The till stops selling the product, and it comes off the extras lists that offer it. Its past sales are kept, and a new product can take its name. It comes off the 2 menus it is on.",
  );
});
it("shows only the refusal on opening Delete for ticked products held by a menu", async () => {
  const el = await openBulkDelete(["bread", "cola"], () =>
    Promise.reject({
      code: "product.on_live_menu",
      params: { products: [{ name: "Bread" }], menus: [{ name: "Dinner" }] },
    }),
  );
  expect(operationAlert(el)?.textContent).toContain("Products: Bread. Menus: Dinner.");
  expect(operationConfirm(el)!.disabled).toBe(true);
  expect(irreversible(el)).toBeNull();
  expect(deleteBody(el)).toBe("");
});
it("waits for the check and allows Delete if the count is unavailable", async () => {
  let fail!: (reason: unknown) => void;
  const el = await openBulkDelete(
    ["bread", "cola"],
    () => new Promise<number>((_, reject) => (fail = reject)),
  );
  const unknown = `${DELETE_PRODUCTS} They come off every menu they are on.`;
  expect(deleteBody(el)).toBe("");
  expect(operationConfirm(el)!.disabled).toBe(true);
  expect(deleteRoot(el)?.querySelector(".status wt-spinner")).not.toBeNull();
  fail({ code: "server.internal" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  expect(deleteBody(el)).toBe(unknown);
  expect(operationAlert(el)).toBeNull();
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(el.api.deleteProductItems).toHaveBeenCalledWith(
      { productIds: ["bread", "cola"], categoryIds: [] },
      "move_up",
      [],
    ),
  );
});
it.each(["count", "refusal"])("ignores a previous Delete %s", async (reply) => {
  const answers: Array<(menus: number | Promise<number>) => void> = [];
  const el = await openBulkDelete(
    ["bread", "cola"],
    () => new Promise<number>((resolve) => answers.push(resolve)),
  );
  operationCancel(el)!.click();
  await vi.waitFor(() => expect(dialog(el)).toBeNull());
  await press(el, "delete");
  answers[1]!(0);
  await new Promise((resolve) => setTimeout(resolve, 0));
  answers[0]!(reply === "count" ? 4 : Promise.reject({ code: "product.on_live_menu" }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  expect(deleteBody(el)).toBe(DELETE_PRODUCTS);
});
it("forgets the last Archive dialog's count while the next one's is still being read", async () => {
  const answers: Array<(menus: number) => void> = [];
  const el = await openBulkDelete(
    ["bread", "cola"],
    () => new Promise<number>((resolve) => answers.push(resolve)),
  );
  answers[0]!(4);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  expect(deleteBody(el)).toContain("the 4 menus");
  operationCancel(el)!.click();
  await vi.waitFor(() => expect(dialog(el)).toBeNull());
  (await tableOf(el))
    .shadowRoot!.querySelector<HTMLInputElement>('tr[data-row-key="cola"] input[type="checkbox"]')!
    .click();
  await el.updateComplete;
  await press(el, "delete");
  expect(el.api.countProductMenus).toHaveBeenLastCalledWith(["bread"], "delete");
  expect(deleteBody(el)).toBe("");
});
it("in Spanish, says how many cartas the products come off", async () => {
  setLocale("es");
  const el = await openBulkDelete(["bread", "cola"], () => Promise.resolve(2));
  expect(deleteBody(el)).toBe(
    "La caja deja de vender los productos y estos salen de las listas de extras que los ofrecen. Sus ventas pasadas se conservan. Salen de las 2 cartas en las que están.",
  );
});
it("counts menus reached by active products in a category and its nested subfolders", async () => {
  const el = await mountBrowser({ products: [...PRODUCTS, product("stout", "Stout", "b")] });
  const unknown = "Deleted products come off every menu they are on.";
  const counted = "Deleted products come off the one menu they are on.";
  let answer!: (menus: number) => void;
  vi.mocked(el.api.countProductMenus).mockImplementation(
    () => new Promise<number>((resolve) => (answer = resolve)),
  );

  await selectKeys(el, ["folder:d"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(dialog(el)!.querySelector("input[value=delete]")).not.toBeNull());
  expect(dialog(el)!.textContent).not.toContain(unknown);
  expect(irreversible(el)?.textContent).toBe("This can't be undone.");
  expect(el.api.countProductMenus).not.toHaveBeenCalled();

  dialog(el)!.querySelector<HTMLInputElement>("input[value=delete]")!.click();
  await el.updateComplete;
  expect(el.api.countProductMenus).toHaveBeenCalledExactlyOnceWith(["cola", "stout"]);
  expect(dialog(el)!.textContent).toContain(unknown);
  expect(irreversible(el)?.textContent).toBe("This can't be undone.");
  expect(dialog(el)!.textContent).not.toContain("they come off the extras lists that offer them");
  answer(1);
  await vi.waitFor(() => expect(dialog(el)!.textContent).toContain(counted));

  dialog(el)!.querySelector<HTMLInputElement>("input[value=move_up]")!.click();
  await el.updateComplete;
  expect(dialog(el)!.textContent).not.toContain("Deleted products");
  expect(irreversible(el)?.textContent).toBe("This can't be undone.");
});
it("says nothing about menus when a deleted category's contents archive no product", async () => {
  const el = await mountBrowser({ products: PRODUCTS.filter(({ id }) => id !== "cola") });
  vi.mocked(el.api.summariseFolders).mockResolvedValue([
    { id: "d", folders: 1, products: 1, activeProducts: 0, routes: 0, ownRoutes: 0 },
  ]);
  await selectKeys(el, ["folder:d"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(dialog(el)!.querySelector("input[value=delete]")).not.toBeNull());
  dialog(el)!.querySelector<HTMLInputElement>("input[value=delete]")!.click();
  await el.updateComplete;
  expect(dialog(el)!.textContent).not.toContain("come off every menu");
  expect(el.api.countProductMenus).not.toHaveBeenCalled();
});
it("counts a directly selected product once and drops a late count after switching back to Keep", async () => {
  const el = await mountBrowser({ products: [...PRODUCTS, product("stout", "Stout", "b")] });
  let answerForDelete!: (menus: number) => void;
  vi.mocked(el.api.countProductMenus).mockImplementation((ids) =>
    ids.length === 1 ? Promise.resolve(2) : new Promise((resolve) => (answerForDelete = resolve)),
  );

  await toggleCategory(el, "d");
  await selectKeys(el, ["cola", "folder:d"]);
  await press(el, "delete");
  const keepCount = "It comes off the 2 menus it is on.";
  await vi.waitFor(() => expect(deleteBody(el)).toContain(keepCount));
  expect(el.api.countProductMenus).toHaveBeenCalledExactlyOnceWith(["cola"]);

  dialog(el)!.querySelector<HTMLInputElement>("input[value=delete]")!.click();
  await el.updateComplete;
  expect(el.api.countProductMenus).toHaveBeenLastCalledWith(["cola", "stout"]);
  expect(dialog(el)!.textContent).toContain("Deleted products come off every menu they are on.");
  expect(dialog(el)!.textContent).not.toContain(keepCount);

  dialog(el)!.querySelector<HTMLInputElement>("input[value=move_up]")!.click();
  await vi.waitFor(() => expect(deleteBody(el)).toContain(keepCount));
  answerForDelete(4);
  await Promise.resolve();
  await el.updateComplete;
  expect(deleteBody(el)).toContain(keepCount);
});
it("shows one count below Delete contents when the folder holds only empty subfolders", async () => {
  const el = await mountBrowser({
    products: PRODUCTS.filter(({ id }) => id !== "cola" && id !== "lager"),
  });
  vi.mocked(el.api.summariseFolders).mockResolvedValue([
    { id: "d", folders: 1, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 },
  ]);
  vi.mocked(el.api.countProductMenus).mockResolvedValue(2);
  await selectKeys(el, ["bread", "folder:d"]);
  await press(el, "delete");
  await vi.waitFor(() => expect(dialog(el)!.querySelector("input[value=delete]")).not.toBeNull());
  dialog(el)!.querySelector<HTMLInputElement>("input[value=delete]")!.click();
  await el.updateComplete;
  const choice = dialog(el)!.querySelector("fieldset")!;
  expect(choice.nextElementSibling?.textContent?.trim()).toBe(
    "Deleted products come off the 2 menus they are on.",
  );
  expect(irreversible(el)?.textContent?.trim()).toBe("This can't be undone.");
});
it("says products picked beside a category come off every menu when their count cannot be read", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.countProductMenus).mockRejectedValue({ code: "server.internal" });
  await selectKeys(el, ["bread", "folder:d"]);
  await press(el, "delete");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("input[value=delete]")).not.toBeNull(),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  expect(deleteBody(el)).toBe("It comes off every menu it is on.");
  expect(irreversible(el)?.textContent?.trim()).toBe("This can't be undone.");
});
it("says Delete for products alone and with categories in Spanish", async () => {
  setLocale("es");
  const el = await mountBrowser();
  await toggleCategory(el, "d");
  await selectKeys(el, ["bread", "cola"]);
  expect(selectionControl(el, "delete")!.textContent!.trim()).toBe("Eliminar");
  await press(el, "delete");
  expect(operationModal(el)!.heading).toBe("¿Eliminar 2 productos?");
  await vi.waitFor(() => expect(operationConfirm(el)!.disabled).toBe(false));
  expect(deleteBody(el)).toContain(
    "La caja deja de vender los productos y estos salen de las listas de extras que los ofrecen. Sus ventas pasadas se conservan.",
  );
  expect(operationConfirm(el)!.textContent!.trim()).toBe("Eliminar");
  cleanupWidgets();
  const mixed = await mountBrowser();
  await toggleCategory(mixed, "d");
  await selectKeys(mixed, ["bread", "folder:d"]);
  expect(selectionControl(mixed, "delete")!.textContent!.trim()).toBe("Eliminar");
});
it.each(["move", "delete"])(
  "keeps %s refusal open at bottom of body and blocks Escape while busy",
  async (action) => {
    const el = await mountBrowser();
    let reject!: (error: unknown) => void;
    vi.mocked(
      action === "move" ? el.api.moveProductItems : el.api.deleteProductItems,
    ).mockImplementation(
      () =>
        new Promise((_resolve, r) => {
          reject = r;
        }),
    );
    await selectKeys(el, ["bread"]);
    await press(el, action);
    if (action === "move") await destination(el, "f");
    await press(el, "confirm");
    const confirming = operationConfirm(el)!;
    await confirming.updateComplete;
    expect(confirming.shadowRoot!.querySelector("button")!.getAttribute("aria-busy")).toBe("true");
    expect(operationModal(el)!.dismissible).toBe(false);
    const cancel = new Event("cancel", { cancelable: true });
    operationModal(el)!.shadowRoot!.querySelector("dialog")!.dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(dialog(el)!.open).toBe(true);
    reject({ code: "category.parent_cycle" });
    await vi.waitFor(() => expect(operationAlert(el)).not.toBeNull());
    expect(dialog(el)!.open).toBe(true);
    expect(operationAlert(el)!.textContent).toBe(
      "The parent category cannot be this category or one of its subcategories.",
    );
    const alert = operationAlert(el)!;
    expect(alert.closest("[slot=footer]") ?? alert.closest(".footer")).not.toBeNull();
    expect(count(el)).toBe("1 selected");
  },
);

it("counts overlapping selected folders once in the delete consent", async () => {
  const el = await mountBrowser();
  await toggleCategory(el, "d");
  vi.mocked(el.api.summariseFolders).mockResolvedValue([
    { id: "d", folders: 1, products: 2, activeProducts: 2, routes: 1, ownRoutes: 0 },
    { id: "b", folders: 0, products: 1, activeProducts: 1, routes: 1, ownRoutes: 1 },
  ]);
  await selectKeys(el, ["folder:d", "folder:b"]);
  await press(el, "delete");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain("Keep their 2 products, with no category"),
  );
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(el.api.deleteProductItems).toHaveBeenCalledWith(
      { productIds: [], categoryIds: ["d", "b"] },
      "move_up",
      [
        { id: "d", folders: 1, products: 2, activeProducts: 2, routes: 1, ownRoutes: 0 },
        { id: "b", folders: 0, products: 1, activeProducts: 1, routes: 1, ownRoutes: 1 },
      ],
    ),
  );
});
it("opens Delete and blocks confirmation while summaries are pending", async () => {
  const el = await mountBrowser();
  let resolve!: (
    value: {
      id: string;
      folders: number;
      products: number;
      activeProducts: number;
      routes: number;
      ownRoutes: number;
    }[],
  ) => void;
  vi.mocked(el.api.summariseFolders).mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  await selectKeys(el, ["folder:d"]);
  await press(el, "delete");
  expect(dialog(el)?.open).toBe(true);
  expect(operationConfirm(el)?.disabled).toBe(true);
  expect(el.api.deleteProductItems).not.toHaveBeenCalled();
  resolve([{ id: "d", folders: 1, products: 2, activeProducts: 2, routes: 0, ownRoutes: 0 }]);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-delete-dialog")?.loading).toBe(false),
  );
  expect(operationConfirm(el)!.getAttribute("disabled")).toBeNull();
});

it("keeps the captured Delete request when Done exits selection during the summary read", async () => {
  const el = await mountBrowser();
  let resolve!: (
    value: {
      id: string;
      folders: number;
      products: number;
      activeProducts: number;
      routes: number;
      ownRoutes: number;
    }[],
  ) => void;
  vi.mocked(el.api.summariseFolders).mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  await selectKeys(el, ["folder:f"]);
  await press(el, "delete");
  await press(el, "cancel-selection");
  expect((await tableOf(el)).selectable).toBe(false);
  expect(el.api.deleteProductItems).not.toHaveBeenCalled();
  const summary = { id: "f", folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 };
  vi.mocked(el.api.summariseFolders).mockResolvedValue([summary]);
  resolve([summary]);
  await vi.waitFor(() => expect(operationConfirm(el)?.disabled).toBe(false));
  expect(el.api.deleteProductItems).not.toHaveBeenCalled();
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(el.api.deleteProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: [], categoryIds: ["f"] },
      "move_up",
      [{ id: "f", folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 }],
    ),
  );
  expect(dialog(el)).toBeNull();
});

it("can move after cancelling a failed delete summary", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.summariseFolders).mockRejectedValue(new Error("network"));
  await selectKeys(el, ["folder:d"]);
  await press(el, "delete");
  await expect
    .poll(() => deleteRoot(el)?.querySelector("[data-first-read-failed] [role=alert]")?.textContent)
    .toContain(deletePreviewError);
  dialog(el)!.dispatchEvent(new CustomEvent("wt-close"));
  await el.updateComplete;
  await press(el, "move");
  await destination(el, "f");
  await vi.waitFor(() => expect(operationConfirm(el)!.getAttribute("disabled")).toBeNull());
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(el.api.moveProductItems).toHaveBeenCalledWith(
      { productIds: [], categoryIds: ["d"] },
      "f",
    ),
  );
});

it("blocks duplicate reads and keeps a confirmed empty category open until its delete completes", async () => {
  const el = await mountBrowser();
  let resolve!: (
    value: {
      id: string;
      folders: number;
      products: number;
      activeProducts: number;
      routes: number;
      ownRoutes: number;
    }[],
  ) => void;
  vi.mocked(el.api.summariseFolders).mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  let finish!: () => void;
  vi.mocked(el.api.deleteProductItems).mockImplementation(
    () =>
      new Promise<void>((r) => {
        finish = r;
      }),
  );
  await selectKeys(el, ["folder:f"]);
  await press(el, "delete");
  expect(dialog(el)?.open).toBe(true);
  expect(operationConfirm(el)?.disabled).toBe(true);
  await press(el, "delete");
  expect(el.api.summariseFolders).toHaveBeenCalledOnce();
  const summary = { id: "f", folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 };
  vi.mocked(el.api.summariseFolders).mockResolvedValue([summary]);
  resolve([summary]);
  await vi.waitFor(() => expect(operationConfirm(el)?.disabled).toBe(false));
  expect(el.api.deleteProductItems).not.toHaveBeenCalled();
  await press(el, "confirm");
  await vi.waitFor(() => expect(el.api.deleteProductItems).toHaveBeenCalledOnce());
  expect(dialog(el)?.open).toBe(true);
  expect(operationConfirm(el)!.disabled).toBe(true);
  finish();
  await vi.waitFor(() => expect(count(el)).toBe("0 selected"));
});

it("places dialog Cancel on the left and its primary action on the right", async () => {
  const el = await mountBrowser();
  await selectKeys(el, ["bread"]);
  await press(el, "delete");
  const modal = operationModal(el)!;
  await modal.updateComplete;
  const actions = (deleteRoot(el) ?? el.shadowRoot!).querySelector("wt-form-actions")!;
  await actions.updateComplete;
  const buttons = actions.querySelectorAll("wt-button");
  await Promise.all([...buttons].map((button) => button.updateComplete));
  const midpoint =
    (modal.shadowRoot!.querySelector("dialog")!.getBoundingClientRect().left +
      modal.shadowRoot!.querySelector("dialog")!.getBoundingClientRect().right) /
    2;
  expect(buttons[0]!.getBoundingClientRect().right).toBeLessThan(midpoint);
  expect(buttons[1]!.getBoundingClientRect().left).toBeGreaterThan(midpoint);
});

it.each([
  ["English", en],
  ["Spanish", es],
] as const)(
  "says category, never folder, in every Products-screen string (%s)",
  (_name, strings) => {
    const screen = Object.entries(strings).filter(
      ([key]) => /^(folders|menu|categories)\./.test(key) || key === "product.filter_ordering_all",
    );
    expect(screen.length).toBeGreaterThan(40);
    expect(screen.filter(([, text]) => /folder|carpeta/i.test(text))).toEqual([]);
  },
);

it("Move to… on a category's menu opens the move dialog for that category alone", async () => {
  const el = await mountBrowser();
  (await tableOf(el)).shadowRoot!.querySelector<HTMLElement>('[data-test="move-d"]')!.click();
  await el.updateComplete;
  expect(operationModal(el)!.heading).toBe("Move 1 item");
  expect(el.shadowRoot!.querySelector("wt-combobox")!.options).toEqual([
    { value: "top", label: "No category" },
    { value: "f", label: "Food", depth: 0, valueLabel: "Food" },
  ]);
  await destination(el, "f");
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(el.api.moveProductItems).toHaveBeenCalledWith(
      { productIds: [], categoryIds: ["d"] },
      "f",
    ),
  );
});

it("Esc, or leaving the box blank, adds nothing", async () => {
  const el = await mountBrowser();
  await menuAction(el, "add-category-root");
  await nameBox(el);
  await userEvent.keyboard("Tea{Escape}");
  await vi.waitFor(async () => expect(await rowKeys(el)).not.toContain("draft:new"));
  await menuAction(el, "add-category-root");
  await nameBox(el);
  await userEvent.keyboard("{Tab}");
  await vi.waitFor(async () => expect(await rowKeys(el)).not.toContain("draft:new"));
  expect(el.api.createCategory).not.toHaveBeenCalled();
});

it("makes one category from Enter pressed twice, or Enter then leaving the box", async () => {
  const el = await mountBrowser();
  let finish!: (value: CategorySummary) => void;
  vi.mocked(el.api.createCategory).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await menuAction(el, "add-category-root");
  await nameBox(el);
  await userEvent.keyboard("Juice{Enter}{Enter}{Tab}");
  finish(folder("j", "Juice", null));
  await vi.waitFor(async () => expect(await rowKeys(el)).not.toContain("draft:new"));
  expect(el.api.createCategory).toHaveBeenCalledOnce();
});

it("leaves a box opened while an earlier name was saving", async () => {
  const el = await mountBrowser();
  let finish!: (value: CategorySummary) => void;
  vi.mocked(el.api.createCategory).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await menuAction(el, "add-category-d");
  await nameBox(el);
  await userEvent.keyboard("Juice{Enter}");
  await menuAction(el, "rename-f");
  await nameBox(el);
  finish(folder("j", "Juice", "d"));
  await vi.waitFor(() => expect(el.api.createCategory).toHaveBeenCalledOnce());
  await new Promise((resolve) => setTimeout(resolve, 0));
  const table = await tableOf(el);
  expect(
    table.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      'tr[data-row-key="folder:f"] wt-input[name="category-name"]',
    )!.value,
  ).toBe("Food");
});

it("saves a second name, and its box answers Enter, Esc and leaving it, while an earlier name is still saving", async () => {
  const el = await mountBrowser();
  let finish!: (value: CategorySummary) => void;
  vi.mocked(el.api.createCategory).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const table = await tableOf(el);
  const boxGone = () =>
    vi.waitFor(() =>
      expect(table.shadowRoot!.querySelector('wt-input[name="category-name"]')).toBeNull(),
    );
  await menuAction(el, "add-category-d");
  await nameBox(el);
  await userEvent.keyboard("Juice{Enter}");
  await menuAction(el, "rename-f");
  await nameBox(el);
  await userEvent.keyboard("{Escape}");
  await boxGone();
  await menuAction(el, "rename-f");
  await nameBox(el);
  await userEvent.keyboard("Fresh{Enter}");
  await boxGone();
  expect(el.api.updateCategory).toHaveBeenCalledExactlyOnceWith("f", { name: "Fresh" });
  await menuAction(el, "add-category-root");
  await nameBox(el);
  await userEvent.keyboard("Tea{Tab}");
  await boxGone();
  finish(folder("j", "Juice", "d"));
  await vi.waitFor(() =>
    expect(vi.mocked(el.api.createCategory).mock.calls).toEqual([
      [{ name: "Juice", parentId: "d" }],
      [{ name: "Tea", parentId: null }],
    ]),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(el.api.updateCategory).toHaveBeenCalledOnce();
  expect(el.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
});

it.each(["typed blur", "blank blur", "Escape", "Escape after switch", "Escape then switch"])(
  "keeps a late name refusal above the table when the newer name box ends by %s",
  async (exit) => {
    const el = await mountBrowser();
    if (exit === "Escape after switch") {
      el.api.setProductAvailability = vi
        .fn()
        .mockRejectedValue({ code: "authorization.not_permitted" });
      await userEvent.click(await availabilitySwitch(el, "bread"));
      await vi.waitFor(() => expect(availabilityBanner(el)?.message).toContain("Bread"));
    }
    let refuse!: (reason: unknown) => void;
    vi.mocked(el.api.createCategory).mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          refuse = reject;
        }),
    );
    await menuAction(el, "add-category-d");
    await nameBox(el);
    await userEvent.keyboard("Juice{Enter}");
    await menuAction(el, exit === "typed blur" ? "rename-f" : "add-category-root");
    const box = await nameBox(el);
    refuse({ code: "category.invalid" });
    const panel = () => el.shadowRoot!.querySelector("wt-banner");
    await vi.waitFor(() => expect(panel()?.message).toBe(codeMessage("category.invalid")));
    expect(panel()?.getAttribute("role")).toBe("alert");
    expect(panel()!.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(box.error).toBe("");
    if (exit.startsWith("Escape")) await userEvent.keyboard("{Escape}");
    else {
      if (exit === "typed blur") await userEvent.keyboard("Fresh");
      el.shadowRoot!.querySelector<HTMLElement>('[name="menu-search"]')!.focus();
    }
    await vi.waitFor(() => expect(box.isConnected).toBe(false));
    if (exit === "typed blur")
      expect(el.api.updateCategory).toHaveBeenCalledExactlyOnceWith("f", { name: "Fresh" });
    else expect(el.api.createCategory).toHaveBeenCalledOnce();
    expect(panel()?.message).toBe(codeMessage("category.invalid"));
    if (exit === "Escape after switch") {
      await userEvent.click(panel()!.shadowRoot!.querySelector("wt-icon-button")!);
      expect(panel()).toBeNull();
      return;
    }
    if (exit === "Escape then switch") {
      el.api.setProductAvailability = vi
        .fn()
        .mockRejectedValue({ code: "authorization.not_permitted" });
      await userEvent.click(await availabilitySwitch(el, "bread"));
      await vi.waitFor(() => expect(panel()?.message).toContain("Bread"));
      return;
    }
    await menuAction(el, "add-category-d");
    expect(panel()).toBeNull();
  },
);

it("Add category clears a typed search, so its name box shows", async () => {
  const el = await mountBrowser();
  await typeSearch(el, "drinks");
  await menuAction(el, "add-category-d");
  await nameBox(el);
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>('[name="menu-search"]')!.value,
  ).toBe("");
});

it("keeps the old name, and sends nothing more, when a refused rename is left with Esc", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.updateCategory).mockRejectedValueOnce({ code: "category.invalid" });
  await menuAction(el, "rename-d");
  const box = await nameBox(el);
  await userEvent.keyboard("Beverages{Enter}");
  await vi.waitFor(() => expect(box.error).not.toBe(""));
  const notice = () => el.shadowRoot!.querySelector("wt-banner");
  expect(notice()?.message).toBe(box.error);
  await userEvent.keyboard("{Escape}");
  const table = await tableOf(el);
  await vi.waitFor(() =>
    expect(table.shadowRoot!.querySelector('wt-input[name="category-name"]')).toBeNull(),
  );
  expect(notice()).toBeNull();
  expect(el.api.updateCategory).toHaveBeenCalledOnce();
  expect(table.shadowRoot!.querySelector('tr[data-row-key="folder:d"] strong')!.textContent).toBe(
    "Drinks",
  );
});

it("passes whether products can be added to every menu", async () => {
  const el = await mountBrowser({ canAddProduct: true });
  expect(
    (await tableOf(el))
      .shadowRoot!.querySelector('[data-test="add-product-root"]')!
      .hasAttribute("disabled"),
  ).toBe(false);
});

it("A462 Customise follows Filters, Select and search on one toolbar line, in that order", async () => {
  const { page } = await import("vitest/browser");
  const width = window.innerWidth,
    height = window.innerHeight;
  await page.viewport(1280, 720);
  try {
    const el = await mountBrowser();
    const table = await tableOf(el);
    const search = el.shadowRoot!.querySelector<HTMLElement>('[name="menu-search"]')!;
    const select = el.shadowRoot!.querySelector<HTMLElement>('[data-test="select"]')!;
    const toolbar = table.shadowRoot!.querySelector(".table-toolbar");
    expect(search.assignedSlot!.assignedSlot!.closest(".table-toolbar")).toBe(toolbar);
    expect(select.assignedSlot!.assignedSlot!.closest(".table-toolbar")).toBe(toolbar);
    expect(select.assignedSlot!.assignedSlot!.closest(".table-end")).toBeNull();
    const boxes = [
      table.shadowRoot!.querySelector(".filters-trigger")!,
      select,
      search,
      table.shadowRoot!.querySelector(".columns-trigger")!,
    ].map((element) => element.getBoundingClientRect());
    for (let index = 1; index < boxes.length; index++) {
      expect(boxes[index]!.left, `item ${index}`).toBeGreaterThanOrEqual(boxes[index - 1]!.right);
      expect(boxes[index]!.top, `item ${index}`).toBeLessThan(boxes[0]!.bottom);
    }
    expect(el.shadowRoot!.querySelector(".toolbar")).toBeNull();
  } finally {
    await page.viewport(width, height);
  }
});

it("Select is an icon button named Select, with a tooltip, pressed while selecting", async () => {
  const el = await mountBrowser();
  expect(el.shadowRoot!.querySelector('wt-icon-button[data-test="select"]')).not.toBeNull();
  const select = selectButton(el);
  expect(select.localName).toBe("button");
  expect(select.getAttribute("type")).toBe("button");
  expect(selectHost(el).getAttribute("slot")).toBe("toolbar-start");
  expect(select.getAttribute("aria-label")).toBe("Select");
  const icon = select.querySelector<HTMLElement>('wt-icon[name="select-rows"]')!;
  await (icon as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  expect(icon.shadowRoot!.querySelector("path")).not.toBeNull();
  const tooltip = select.querySelector<HTMLElement>(".icon-tooltip")!;
  expect(tooltip.textContent!.trim()).toBe("Select");
  expect(tooltip.getAttribute("aria-hidden")).toBe("true");
  expect(getComputedStyle(tooltip).display).toBe("none");
  await userEvent.hover(select);
  expect(getComputedStyle(tooltip).display).toBe("block");
  await userEvent.keyboard("{Escape}");
  expect(getComputedStyle(tooltip).display).toBe("none");
  await userEvent.unhover(select);
  expect(select.getAttribute("aria-pressed")).toBe("false");
  await press(el, "select");
  expect(select.getAttribute("aria-pressed")).toBe("true");
  expect((await tableOf(el)).selectable).toBe(true);
});

it("names Select in Spanish", async () => {
  setLocale("es");
  const el = await mountBrowser();
  const select = selectButton(el);
  expect(select.getAttribute("aria-label")).toBe(es["folders.select"]);
  expect(select.querySelector(".icon-tooltip")!.textContent!.trim()).toBe(es["folders.select"]);
});

it("pressing Select again leaves Select mode and clears the selection, as Done does", async () => {
  const el = await mountBrowser();
  await selectKeys(el, ["bread"]);
  expect(count(el)).toBe("1 selected");
  await press(el, "select");
  expect((await tableOf(el)).selectable).toBe(false);
  expect(count(el)).toBeUndefined();
  expect(selectButton(el).getAttribute("aria-pressed")).toBe("false");
  await press(el, "select");
  expect(count(el)).toBe("0 selected");
  expect(
    (await tableOf(el)).shadowRoot!.querySelector<HTMLInputElement>(
      'tr[data-row-key="bread"] input[type="checkbox"]',
    )!.checked,
  ).toBe(false);
});

it("opens the Products table's Filters from the toolbar's start", async () => {
  const { page } = await import("vitest/browser");
  const width = window.innerWidth,
    height = window.innerHeight;
  await page.viewport(1280, 720);
  try {
    expect(window.innerWidth).toBe(1280);
    const el = await mountBrowser();
    const table = await tableOf(el);
    const trigger = table.shadowRoot!.querySelector(".filters-trigger")!;
    const toolbar = table.shadowRoot!.querySelector(".table-toolbar")!;
    expect([...toolbar.children].find((child) => child.getClientRects().length)).toBe(trigger);
    expect(trigger.getBoundingClientRect().right).toBeLessThanOrEqual(
      el.shadowRoot!.querySelector('wt-input[name="menu-search"]')!.getBoundingClientRect().left,
    );
  } finally {
    await page.viewport(width, height);
  }
});

it("opens the Products table's Filters over the whole screen at phone width", async () => {
  const { page } = await import("vitest/browser");
  const width = window.innerWidth,
    height = window.innerHeight;
  await page.viewport(390, 844);
  try {
    const table = await tableOf(await mountBrowser());
    await userEvent.click(table.shadowRoot!.querySelector<HTMLElement>(".filters-trigger")!);
    const panel = table.shadowRoot!.querySelector<HTMLElement>(".filters-panel")!;
    await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(true));
    expect(panel.hasAttribute("data-side")).toBe(false);
    expect(panel.hasAttribute("data-fullscreen")).toBe(true);
  } finally {
    await page.viewport(width, height);
  }
});

it("A461 keeps the selection when a filter is chosen in the panel beside the rows", async () => {
  const { page } = await import("vitest/browser");
  const width = window.innerWidth,
    height = window.innerHeight;
  await page.viewport(1280, 720);
  try {
    const el = await mountBrowser();
    await selectKeys(el, ["bread"]);
    expect(count(el)).toBe("1 selected");
    const table = await tableOf(el);
    await userEvent.click(table.shadowRoot!.querySelector<HTMLElement>(".filters-trigger")!);
    await table.updateComplete;
    const panel = table.shadowRoot!.querySelector<HTMLElement>(".filters-panel")!;
    expect(panel.hasAttribute("data-side")).toBe(true);
    const filter = panel.querySelector<HTMLElement>('wt-combobox[data-filter="modifiers"]')!;
    await userEvent.click(filter.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
    const option = [...filter.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (row) => row.textContent!.trim() === en["product.has_modifiers"],
    )!;
    await userEvent.click(option);
    await vi.waitFor(() => expect(count(el)).toBe("1 selected, 1 hidden"));
    expect(getComputedStyle(panel).display).not.toBe("none");
  } finally {
    await page.viewport(width, height);
  }
});

it.each(["100%", "130%"])("shows each Spanish filter's whole choice at %s", async (size) => {
  const width = window.innerWidth,
    height = window.innerHeight;
  await page.viewport(1280, 720);
  setLocale("es");
  const previousSheets = document.adoptedStyleSheets;
  if (size === "130%") document.adoptedStyleSheets = [...previousSheets, TEXT_130_SHEET];
  try {
    const el = await mountBrowser();
    const table = await tableOf(el);
    await userEvent.click(table.shadowRoot!.querySelector<HTMLElement>(".filters-trigger")!);
    await table.updateComplete;
    const panel = table.shadowRoot!.querySelector<HTMLElement>(".filters-panel")!;
    expect(panel.hasAttribute("data-side")).toBe(true);
    const values = [...panel.querySelectorAll<HTMLElement>("wt-combobox")].map((filter) =>
      filter.shadowRoot!.querySelector<HTMLElement>(".value")!,
    );
    expect(values.map((value) => value.textContent!.trim())).toContain(
      es["product.filter_ordering_all"],
    );
    for (const value of values) {
      const choice = value.textContent!.trim();
      expect(value.scrollWidth, choice).toBeLessThanOrEqual(value.clientWidth);
      expect(value.scrollHeight, choice).toBeLessThanOrEqual(value.clientHeight);
      const textBounds = value.getBoundingClientRect();
      const triggerBounds = value.closest(".trigger")!.getBoundingClientRect();
      expect(textBounds.top, choice).toBeGreaterThanOrEqual(triggerBounds.top);
      expect(textBounds.bottom, choice).toBeLessThanOrEqual(triggerBounds.bottom);
    }
  } finally {
    document.adoptedStyleSheets = previousSheets;
    await page.viewport(width, height);
    setLocale("en-GB");
  }
});

it.each([
  { width: 390, label: "Search" },
  { width: 1180, label: "Search products and categories" },
])("uses a 44 px outlined Search field at $width px", async ({ width, label }) => {
  const { innerWidth, innerHeight } = window;
  await page.viewport(width, 844);
  try {
    const el = await mountBrowser();
    const search = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      'wt-input[name="menu-search"]',
    )!;
    await vi.waitFor(() => expect(search.label).toBe(label));
    const field = search.shadowRoot!.querySelector('[part="field"]')!;
    expect(parseFloat(getComputedStyle(field).outlineWidth)).toBeGreaterThan(0);
    expect(field.getBoundingClientRect().height).toBeCloseTo(44, 0);
    expect(search.shadowRoot!.querySelector("input")!.placeholder).toBe(label);
    await expect.element(page.getByRole("searchbox", { name: label })).toBeVisible();
  } finally {
    await page.viewport(innerWidth, innerHeight);
  }
});

it.each([
  [320, "en-GB"],
  [620, "en-GB"],
  [640, "en-GB"],
  [600, "es-ES"],
  [640, "es-ES"],
])(
  "in a wide window, a list %ipx wide fits Filters and Select before Search (%s)",
  async (listWidth, locale) => {
    const { page } = await import("vitest/browser");
    const width = window.innerWidth,
      height = window.innerHeight;
    await page.viewport(1280, 720);
    setLocale(locale);
    try {
      const el = await mountBrowser();
      el.style.width = `${listWidth}px`;
      const table = await tableOf(el);
      await vi.waitFor(() => expect(table.hasAttribute("phone-rows")).toBe(true));
      const line = [
        table.shadowRoot!.querySelector(".filters-trigger")!,
        el.shadowRoot!.querySelector('[data-test="select"]')!,
      ].map((element) => element.getBoundingClientRect());
      for (let index = 1; index < line.length; index++) {
        expect(line[index]!.left, `item ${index}`).toBeGreaterThanOrEqual(line[index - 1]!.right);
        expect(line[index]!.top, `item ${index}`).toBeLessThan(line[0]!.bottom);
      }
      const search = el.shadowRoot!.querySelector('[name="menu-search"]')!.getBoundingClientRect();
      const select = line[1]!;
      expect(search.left >= select.right || search.top >= select.bottom).toBe(true);
      const toolbar = table.shadowRoot!.querySelector(".table-toolbar")!.getBoundingClientRect();
      expect(table.shadowRoot!.querySelector(".columns-trigger")).toBeNull();
      expect(search.width).toBeGreaterThanOrEqual(120);
      expect(search.left).toBeGreaterThanOrEqual(toolbar.left);
      expect(search.right).toBeLessThanOrEqual(toolbar.right);
    } finally {
      await page.viewport(width, height);
      setLocale("en-GB");
    }
  },
);

it("A462 Customise follows Filters, Select and search on one line in a Spanish list 660px wide", async () => {
  const { page } = await import("vitest/browser");
  const width = window.innerWidth,
    height = window.innerHeight;
  await page.viewport(1280, 720);
  setLocale("es-ES");
  try {
    const el = await mountBrowser();
    el.style.width = "660px";
    const table = await tableOf(el);
    const boxes = [
      table.shadowRoot!.querySelector(".filters-trigger")!,
      el.shadowRoot!.querySelector('[data-test="select"]')!,
      el.shadowRoot!.querySelector('[name="menu-search"]')!,
      table.shadowRoot!.querySelector(".columns-trigger")!,
    ].map((element) => element.getBoundingClientRect());
    for (let index = 1; index < boxes.length; index++) {
      expect(boxes[index]!.left, `item ${index}`).toBeGreaterThanOrEqual(boxes[index - 1]!.right);
      expect(boxes[index]!.top, `item ${index}`).toBeLessThan(boxes[0]!.bottom);
    }
  } finally {
    await page.viewport(width, height);
    setLocale("en-GB");
  }
});

it("at phone width fits the selection bar on one line between Search and the rows, with Delete under More", async () => {
  const { page } = await import("vitest/browser");
  const width = window.innerWidth,
    height = window.innerHeight;
  await page.viewport(390, 640);
  try {
    const el = await mountBrowser();
    await vi.waitFor(() => expect(viewControl(el).slot).toBe("above-table"));
    await selectKeys(el, ["bread"]);
    const table = await tableOf(el);
    const bar = el.shadowRoot!.querySelector('[data-test="selection-bar"]')!;
    await vi.waitFor(() => expect(foldedMore(el)).not.toBeNull());
    expect(selectionControl(el, "delete")!.closest("wt-row-actions")).toBe(foldedMore(el));
    const controls = [
      selectionControl(el, "cancel-selection")!,
      selectionHeader(el).shadowRoot!.querySelector('[part="count"]')!,
      selectionControl(el, "move")!,
      foldedMore(el)!,
    ];
    const line = controls.map((control) => control.getBoundingClientRect());
    for (let index = 1; index < line.length; index++) {
      const { left, top, bottom } = line[index]!;
      expect(left).toBeGreaterThanOrEqual(line[index - 1]!.right);
      expect((top + bottom) / 2).toBeCloseTo((line[0]!.top + line[0]!.bottom) / 2, 0);
    }
    expect(line.at(-1)!.right).toBeLessThan(bar.getBoundingClientRect().right);
    const toolbar = table.shadowRoot!.querySelector(".table-toolbar")!.getBoundingClientRect();
    const firstRow = table
      .shadowRoot!.querySelector("tbody tr[data-row-key]")!
      .getBoundingClientRect();
    for (const control of controls) {
      const box = control.getBoundingClientRect();
      expect(box.top).toBeGreaterThanOrEqual(toolbar.bottom);
      expect(box.bottom).toBeLessThanOrEqual(firstRow.top);
      expect(box.left).toBeGreaterThanOrEqual(table.getBoundingClientRect().left);
      expect(box.right).toBeLessThanOrEqual(table.getBoundingClientRect().right);
    }
    expect(table.shadowRoot!.querySelector(".columns-trigger")).toBeNull();
    const search = el.shadowRoot!.querySelector('[name="menu-search"]')!.getBoundingClientRect();
    expect(search.right).toBeCloseTo(toolbar.right, 0);
  } finally {
    await page.viewport(width, height);
  }
});

it.each([false, true])("shows the Select tooltip (selecting: %s)", async (selecting) => {
  const { page } = await import("vitest/browser");
  const width = window.innerWidth,
    height = window.innerHeight;
  await page.viewport(1280, 720);
  try {
    const el = await mountBrowser();
    const host = el.parentElement!;
    host.style.display = "flex";
    host.style.flexDirection = "column";
    host.style.height = "600px";
    const table = await tableOf(el);
    if (selecting) await selectKeys(el, ["bread"]);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const select = selectButton(el);
    await userEvent.hover(select);
    const tooltip = select.querySelector<HTMLElement>(".icon-tooltip")!;
    const tip = tooltip.getBoundingClientRect();
    const beneath = selecting ? selectionHeader(el) : table.shadowRoot!.querySelector("thead th")!;
    expect(tip.bottom).toBeGreaterThan(beneath.getBoundingClientRect().top);
    const hit = selectHost(el).shadowRoot!.elementFromPoint(tip.left + 4, tip.bottom - 2);
    expect(hit !== null && tooltip.contains(hit)).toBe(true);
  } finally {
    await page.viewport(width, height);
  }
});

it("a click on the Select tooltip, where it lies over the sticky headings, leaves Select mode off; a click on its icon turns it on", async () => {
  const { page } = await import("vitest/browser");
  const width = window.innerWidth,
    height = window.innerHeight;
  await page.viewport(1280, 720);
  try {
    const el = await mountBrowser();
    const host = el.parentElement!;
    host.style.display = "flex";
    host.style.flexDirection = "column";
    host.style.height = "600px";
    const table = await tableOf(el);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const select = selectButton(el);
    const tooltip = select.querySelector<HTMLElement>(".icon-tooltip")!;
    await userEvent.hover(select);
    expect(table.shadowRoot!.querySelector("thead th")!.getBoundingClientRect().top).toBeLessThan(
      tooltip.getBoundingClientRect().bottom,
    );
    await userEvent.click(tooltip);
    await el.updateComplete;
    expect(select.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(select.querySelector("wt-icon")!);
    await el.updateComplete;
    expect(select.getAttribute("aria-pressed")).toBe("true");
  } finally {
    await page.viewport(width, height);
  }
});

it("A462 Products root closes all categories and reopening exposes only its own level", async () => {
  const el = await mountBrowser({ products: [...PRODUCTS, product("stout", "Stout", "b")] });
  const table = await tableOf(el);
  const button = () =>
    table.shadowRoot!.querySelector<HTMLButtonElement>('tr[data-row-key="root"] .tree-toggle')!;
  expect(table.shadowRoot!.querySelector(".expand-all")).toBeNull();
  await toggleCategory(el, "d");
  await toggleCategory(el, "f");
  expect(await rowKeys(el)).toEqual([
    "folder:d",
    "folder:b",
    "cola",
    "folder:f",
    "burger",
    "bread",
  ]);
  button().click();
  await table.updateComplete;
  expect(await rowKeys(el)).toEqual([]);
  for (const key of ["root", "folder:d", "folder:b", "folder:f"])
    expect(table.isExpanded(key), key).toBe(false);
  button().click();
  await table.updateComplete;
  expect(await rowKeys(el)).toEqual(["folder:d", "folder:f", "bread"]);
});

it("A462 Products root reopening leaves product variants closed", async () => {
  const el = await mountBrowser({
    products: [
      {
        ...PRODUCTS[0]!,
        variants: [
          {
            id: "v",
            name: "Large",
            customerName: null,
            kitchenName: null,
            image: null,
            unitPrice: null,
            active: true,
            available: true,
            allergensInherited: true,
            ownTakeawayVatRate: false,
            effective: {
              allergens: null,
              unitPrice: "2.00",
              takeawayVatRate: "10.00",
              categoryId: "d",
              courseId: null,
            },
            courseId: null,
          },
        ],
      },
      ...PRODUCTS.slice(1),
    ],
  });
  const table = await tableOf(el);
  const button = () =>
    table.shadowRoot!.querySelector<HTMLButtonElement>('tr[data-row-key="root"] .tree-toggle')!;
  await toggleCategory(el, "d");
  await toggleCategory(el, "f");
  table.setExpanded("cola", true);
  await table.updateComplete;
  expect(await rowKeys(el)).toContain("cola:v");
  button().click();
  await table.updateComplete;
  expect(await rowKeys(el)).toEqual([]);
  button().click();
  await table.updateComplete;
  await toggleCategory(el, "d");
  await toggleCategory(el, "f");
  expect(await rowKeys(el)).toEqual([
    "folder:d",
    "folder:b",
    "cola",
    "folder:f",
    "burger",
    "bread",
  ]);
  expect(table.isExpanded("cola")).toBe(false);
  expect(table.shadowRoot!.querySelector(".expand-all")).toBeNull();
});

it.each([390, 1280])(
  "puts selection actions in a separate bar below Search at %s px",
  async (width) => {
    const viewport = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(width, 844);
    const el = await mountBrowser();
    const bar = selectionHeader(el);
    const status = bar.shadowRoot!.querySelector('[role="status"]')!;
    const search = el.shadowRoot!.querySelector<HTMLElement>('wt-input[name="menu-search"]')!;
    await selectKeys(el, ["bread"]);
    await bar.updateComplete;
    expect(bar.open).toBe(true);
    expect(bar.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      search.getBoundingClientRect().bottom,
    );
    expect(bar.shadowRoot!.querySelector('[role="status"]')).toBe(status);
    expect(count(el)).toBe("1 selected");
    for (const action of ["move", "delete", "cancel-selection"])
      expect(selectionControl(el, action)).not.toBeNull();
    await press(el, "cancel-selection");
    await bar.updateComplete;
    expect(bar.open).toBe(false);
    expect(el.shadowRoot!.activeElement).toBe(selectHost(el));
  },
);

it("keeps the selection bar above the products as the surrounding pane scrolls", async () => {
  const viewport = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(1280, 844);
  const el = await mountBrowser({
    products: Array.from({ length: 30 }, (_, index) =>
      product(`item-${index}`, `Product ${index}`, null),
    ),
    categories: [],
  });
  const pane = el.parentElement!;
  pane.style.blockSize = "260px";
  pane.style.overflowY = "auto";
  pane.style.setProperty("--wt-table-max", "none");
  await chooseView(el, "List");
  await selectKeys(el, ["item-1"]);
  const bar = selectionHeader(el);
  await bar.updateComplete;
  const top = pane.getBoundingClientRect().top + pane.clientTop;
  const initialBarTop = bar.getBoundingClientRect().top;
  expect(initialBarTop).toBeGreaterThan(top);
  pane.scrollTop = initialBarTop - top + 60;
  expect(pane.scrollTop).toBeGreaterThan(initialBarTop - top);
  expect(bar.getBoundingClientRect().top).toBeCloseTo(top, 0);

  const cancel = selectionControl(el, "cancel-selection")!;
  const { x, y, width, height } = cancel.getBoundingClientRect();
  const topControl = bar.shadowRoot!.elementFromPoint(x + width / 2, y + height / 2);
  expect(topControl?.getAttribute("part")).toBe("cancel");
  await userEvent.click(cancel);
  await vi.waitFor(() => expect(bar.open).toBe(false));
});

it("keeps a row availability refusal visible while scrolling with selected products", async () => {
  const viewport = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(1280, 844);
  const api = bulkApi();
  api.setProductAvailability.mockRejectedValueOnce({ code: "authorization.not_permitted" });
  const el = await mountBrowser({
    api: api as unknown as DashboardApi,
    products: Array.from({ length: 20 }, (_, index) =>
      product(`item-${index}`, `Product ${index}`, null),
    ),
    categories: [],
  });
  const pane = el.parentElement!;
  pane.style.blockSize = "260px";
  pane.style.overflowY = "auto";
  pane.style.setProperty("--wt-table-max", "none");
  await chooseView(el, "List");
  await userEvent.click(await availabilitySwitch(el, "item-0"));
  const refusal = () => availabilityBanner(el);
  await vi.waitFor(() => expect(refusal()?.message).toContain("Product 0"));
  await selectKeys(el, ["item-1"]);
  const top = pane.getBoundingClientRect().top;
  const bar = selectionHeader(el);
  pane.scrollTop = bar.getBoundingClientRect().top - top + 60;
  expect(bar.getBoundingClientRect().top).toBeCloseTo(top, 0);
  const { x, y, height } = refusal()!.getBoundingClientRect();
  expect(el.shadowRoot!.elementFromPoint(x + 16, y + height / 2)?.localName).toBe("wt-banner");
});

const routingLine = (el: ProductBrowser) =>
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="routing-unavailable"]');

it("says above the list that routing could not be read, when there are categories", async () => {
  const el = await mountBrowser({
    routingError: { error: { code: "server.internal" } },
    retryRouting: async () => {},
  });
  const table = await tableOf(el);
  const line = routingLine(el);
  expect(line).not.toBeNull();
  expect(line!.getAttribute("slot")).toBe("toolbar-bottom");
  expect(line!.parentElement!.localName).toBe("dashboard-product-list");
  expect(line!.querySelector("[role=alert]")?.textContent?.trim()).toBe(
    "Station routing unavailable: categories with no station are not marked.",
  );
  expect(line!.querySelector("[data-first-read-failed] [role=alert]")).not.toBeNull();
  const search = el.shadowRoot!.querySelector<HTMLElement>('wt-input[name="menu-search"]')!;
  const head = table.shadowRoot!.querySelector("thead")!;
  expect(line!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    search.getBoundingClientRect().bottom,
  );
  expect(line!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    head.getBoundingClientRect().top,
  );
  expect(line!.querySelector("[data-first-read-retry]")?.checkVisibility()).toBe(true);
  await press(el, "select");
  const bar = el.shadowRoot!.querySelector<HTMLElement>('[data-test="selection-bar"]')!;
  expect(bar.nextElementSibling).toBe(routingLine(el));
  expect(routingLine(el)!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    bar.getBoundingClientRect().bottom,
  );
  expect(routingLine(el)!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    head.getBoundingClientRect().top,
  );
});

it("shows no routing line while routing is read, or when there are no categories", async () => {
  const el = await mountBrowser();
  await tableOf(el);
  expect(routingLine(el)).toBeNull();
  const bare = await mountBrowser({
    routingError: { error: { code: "server.internal" } },
    categories: [],
  });
  await tableOf(bare);
  expect(routingLine(bare)).toBeNull();
});

it.each(
  [390, 430, 1280].flatMap((width) =>
    (["en-GB", "es-ES"] as const).flatMap((locale) =>
      (["light", "dark"] as const).map((theme) => [width, locale, theme] as const),
    ),
  ),
)("Tab follows Products toolbar's visual order at %i px (%s, %s)", async (width, locale, theme) => {
  setLocale(locale);
  onTestFinished(() => setLocale("en-GB"));
  const { page } = await import("vitest/browser");
  await page.viewport(width, 844);
  onTestFinished(() => page.viewport(1280, 844));
  const el = await mountBrowser();
  el.style.width = `${width}px`;
  el.parentElement!.setAttribute("data-theme", theme);
  el.parentElement!.style.background = "var(--wt-color-bg)";
  el.parentElement!.style.color = "var(--wt-color-text)";
  const table = await tableOf(el);
  await vi.waitFor(() => expect(table.getBoundingClientRect().width).toBeGreaterThan(0));
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
  const search =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>('[name="menu-search"]')!;
  await search.updateComplete;
  const switcher = viewControl(el);
  await vi.waitFor(() =>
    expect(switcher.slot).toBe(width <= 440 ? "above-table" : "toolbar-search"),
  );
  const selectedView = switcher.shadowRoot!.querySelector<HTMLButtonElement>(
    'button[aria-checked="true"]',
  )!;
  const filters = table.shadowRoot!.querySelector<HTMLElement>(".filters-trigger")!;
  const searchInput = search.shadowRoot!.querySelector<HTMLInputElement>("input")!;
  const customise = table.shadowRoot!.querySelector<HTMLElement>(".columns-trigger")!;
  const controls =
    width <= 440
      ? [selectedView, filters, selectButton(el), searchInput]
      : [filters, selectButton(el), searchInput, selectedView, customise];
  if (width <= 440) {
    const toolbar = table.shadowRoot!.querySelector(".table-toolbar")!.getBoundingClientRect();
    const viewBox = switcher.getBoundingClientRect();
    expect(viewBox.bottom).toBeLessThan(toolbar.top);
    expect(customise).toBeNull();
    const tools = [filters, selectButton(el), search].map((control) =>
      control.getBoundingClientRect(),
    );
    for (let index = 1; index < tools.length; index++) {
      expect(tools[index]!.left).toBeGreaterThanOrEqual(tools[index - 1]!.right);
      expect(tools[index]!.top).toBeLessThan(tools[0]!.bottom);
    }
    expect(viewBox.width).toBeCloseTo(toolbar.width, 0);
    const [list, tree] = switcher.shadowRoot!.querySelectorAll("button");
    expect(list!.getBoundingClientRect().width).toBeCloseTo(tree!.getBoundingClientRect().width, 0);
  } else
    expect(switcher.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      search.getBoundingClientRect().right,
    );
  const before = document.createElement("button");
  before.textContent = "Before Products";
  el.before(before);
  onTestFinished(() => before.remove());
  before.focus();
  for (const control of controls) {
    await userEvent.keyboard("{Tab}");
    let focused = document.activeElement;
    while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
    expect(focused).toBe(control);
  }
  before.remove();
  await page.screenshot({
    path: `__screenshots__/a462-task1/products-${width}-${locale}-${theme}.png`,
  });
});

it.each(["products", "category", "mixed selection"])(
  "names products and menus after a %s archive refusal",
  async (selection) => {
    const el = await mountBrowser();
    vi.mocked(el.api.deleteProductItems).mockRejectedValue({
      code: "product.on_live_menu",
      params: {
        products: [
          { id: "bread", name: "Bread" },
          { id: "cola", name: "Cola" },
        ],
        menus: [
          { id: "dinner", name: "Dinner" },
          { id: "scheduled", name: "Weekend" },
        ],
      },
    });
    await toggleCategory(el, "d");
    await selectKeys(
      el,
      selection === "products"
        ? ["bread", "cola"]
        : selection === "category"
          ? ["folder:d"]
          : ["bread", "folder:d"],
    );
    await press(el, "delete");
    if (selection === "category") {
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("input[value=delete]")).not.toBeNull(),
      );
      el.shadowRoot!.querySelector<HTMLInputElement>("input[value=delete]")!.click();
      await el.updateComplete;
    }
    await press(el, "confirm");
    await vi.waitFor(() =>
      expect(operationAlert(el)?.textContent).toBe(
        `${codeMessage("product.on_live_menu")} Products: Bread, Cola. Menus: Dinner, Weekend.`,
      ),
    );
    expect(operationConfirm(el)!.disabled).toBe(true);
    expect(el.api.deleteProductItems).toHaveBeenCalledOnce();
    if (selection === "products") expect(deleteBody(el)).toBe("");
    if (selection === "category") {
      el.shadowRoot!.querySelector<HTMLInputElement>("input[value=move_up]")!.click();
      await vi.waitFor(() => expect(operationConfirm(el)!.disabled).toBe(false));
      expect(operationAlert(el)).toBeNull();
    } else if (selection === "mixed selection") {
      el.shadowRoot!.querySelector<HTMLInputElement>("input[value=delete]")!.click();
      await el.updateComplete;
      expect(operationConfirm(el)!.disabled).toBe(true);
      expect(operationAlert(el)?.textContent).toContain("Dinner, Weekend.");
    }
  },
);

it.each([
  ["en", "Products", "Menus"],
  ["es", "Productos", "Cartas"],
])(
  "names the single product blocking a category archive (%s)",
  async (locale, productsLabel, menusLabel) => {
    setLocale(locale!);
    const el = await mountBrowser();
    vi.mocked(el.api.deleteProductItems).mockRejectedValue({
      code: "product.on_live_menu",
      params: {
        products: [{ id: "cola", name: "Cola" }],
        menus: [{ id: "dinner", name: "Dinner" }],
      },
    });
    await selectKeys(el, ["folder:d"]);
    await press(el, "delete");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("input[value=delete]")).not.toBeNull(),
    );
    el.shadowRoot!.querySelector<HTMLInputElement>("input[value=delete]")!.click();
    await el.updateComplete;
    await press(el, "confirm");
    await vi.waitFor(() =>
      expect(operationAlert(el)?.textContent).toBe(
        `${codeMessage("product.on_live_menu")} ${productsLabel}: Cola. ${menusLabel}: Dinner.`,
      ),
    );
  },
);

it.each(["products", "folder", "two products"] as const)(
  "names affected extras lists for %s Archive warnings",
  async (entry) => {
    const multiple = entry === "two products";
    if (multiple) setLocale("es");
    const lists = [
      ["affected", "Archive affected sauces", entry === "folder" ? "cola" : "bread"],
      ["unrelated", "Archive unrelated extras", "burger"],
      ["archived", "Archive already archived extras", "lager"],
    ].map(([id, name, productId]) => ({
      id: id!,
      name: name!,
      customerName: null,
      kitchenName: null,
      active: true,
      minPicks: 0,
      maxPicks: null,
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
    }));
    const el = await mountBrowser({ extraLists: lists });
    if (multiple) await toggleCategory(el, "d");
    await selectKeys(
      el,
      entry === "folder" ? ["folder:d"] : multiple ? ["bread", "cola"] : ["bread"],
    );
    await press(el, "delete");
    if (entry === "folder") {
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("input[value=delete]")).not.toBeNull(),
      );
      expect(dialog(el)!.textContent).not.toContain("Archive affected sauces");
      el.shadowRoot!.querySelector<HTMLInputElement>("input[value=delete]")!.click();
      await el.updateComplete;
    }
    if (multiple)
      expect(
        dialog(el)!.querySelector("[data-test=delete-extra-lists] p")?.textContent?.trim(),
      ).toBe("Salen de estas listas de extras:");
    expect(dialog(el)!.textContent).toContain("Archive affected sauces");
    expect(dialog(el)!.textContent).not.toContain("Archive unrelated extras");
    expect(dialog(el)!.textContent).not.toContain("Archive already archived extras");
    if (multiple) {
      const code = "product.on_live_menu";
      const params = { products: [{ name: "Bread" }] };
      vi.mocked(el.api.deleteProductItems).mockRejectedValue({ code, params });
      await press(el, "confirm");
      await vi.waitFor(() => expect(operationAlert(el)?.textContent).toContain("Bread"));
      expect(dialog(el)!.textContent).not.toContain("Archive affected sauces");
    }
  },
);

it("names active descendant and variant extras only when deleting folder contents, and clears them on Move up", async () => {
  const child = product("child", "Child", "b");
  child.variants = [
    {
      id: "size",
      name: "Size",
      customerName: null,
      kitchenName: null,
      image: null,
      unitPrice: null,
      active: true,
      available: true,
      allergensInherited: true,
      ownTakeawayVatRate: false,
      effective: {
        allergens: null,
        unitPrice: "2.00",
        takeawayVatRate: "10.00",
        categoryId: "b",
        courseId: null,
      },
      courseId: null,
    },
    {
      id: "old-size",
      name: "Old size",
      customerName: null,
      kitchenName: null,
      image: null,
      unitPrice: null,
      active: false,
      available: true,
      allergensInherited: true,
      ownTakeawayVatRate: false,
      effective: {
        allergens: null,
        unitPrice: "2.00",
        takeawayVatRate: "10.00",
        categoryId: "b",
        courseId: null,
      },
      courseId: null,
    },
  ];
  const lists = [
    ["child", "Descendant extras"],
    ["size", "Variant extras"],
    ["old-size", "Archived variant extras"],
    ["bread", "Selected product extras"],
  ].map(([productId, name]) => ({
    id: productId!,
    name: name!,
    customerName: null,
    kitchenName: null,
    minPicks: 0,
    maxPicks: null,
    active: false,
    items: [
      {
        id: `${productId}-item`,
        productId: productId!,
        maxQuantity: null,
        preselected: false,
        price: null,
      },
    ],
  }));
  const el = await mountBrowser({ products: [...PRODUCTS, child], extraLists: lists });
  await selectKeys(el, ["bread", "folder:d"]);
  await press(el, "delete");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("input[value=delete]")).not.toBeNull(),
  );
  const warning = () => dialog(el)!.querySelector("[data-test=delete-extra-lists]")!.textContent;
  expect(warning()).toContain("Selected product extras");
  expect(warning()).not.toContain("Descendant extras");
  el.shadowRoot!.querySelector<HTMLInputElement>("input[value=delete]")!.click();
  await el.updateComplete;
  expect(warning()).toContain("Descendant extras");
  expect(warning()).toContain("Variant extras");
  expect(warning()).not.toContain("Archived variant extras");
  el.shadowRoot!.querySelector<HTMLInputElement>("input[value=move_up]")!.click();
  await el.updateComplete;
  expect(warning()).toContain("Selected product extras");
  expect(warning()).not.toContain("Descendant extras");
  expect(warning()).not.toContain("Variant extras");
  el.extraLists = [];
  await el.updateComplete;
  expect(dialog(el)!.querySelector("[data-test=delete-extra-lists]")).toBeNull();
});

it("A461 gathers Products ticks across searches and only selects shown rows", async () => {
  const el = await mountBrowser({
    products: [
      product("iced", "Iced coffee", "d"),
      product("cake", "Coffee cake", "f"),
      product("other", "Ginger tea", "d"),
    ],
  });
  const box = async (key: string) =>
    (await tableOf(el)).shadowRoot!.querySelector<HTMLInputElement>(
      `tr[data-row-key="${key}"] input[type="checkbox"]`,
    )!;
  await typeSearch(el, "iced");
  await selectKeys(el, ["iced"]);
  await typeSearch(el, "cake");
  (await box("cake")).click();
  await vi.waitFor(() => expect(count(el)).toBe("2 selected, 1 hidden"));
  const all = (await tableOf(el)).shadowRoot!.querySelector<HTMLInputElement>(
    '[data-test="select-all"]',
  )!;
  all.click();
  await vi.waitFor(() => expect(count(el)).toBe("1 selected, 1 hidden"));
  all.click();
  await vi.waitFor(() => expect(count(el)).toBe("2 selected, 1 hidden"));
  await chooseFilter(el, "modifiers", "has");
  await vi.waitFor(() => expect(count(el)).toBe("2 selected, 2 hidden"));
  await chooseFilter(el, "modifiers", "");
  await typeSearch(el, "");
  await vi.waitFor(() => expect(count(el)).toBe("2 selected"));
  await toggleCategory(el, "d");
  await toggleCategory(el, "f");
  expect((await box("iced")).checked).toBe(true);
  expect((await box("cake")).checked).toBe(true);
  await press(el, "move");
  await destination(el, "top");
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(el.api.moveProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: ["iced", "cake"], categoryIds: [] },
      null,
    ),
  );
});

it("A461 Products live narrowing keeps ticks but deletion trims the open operation", async () => {
  const el = await mountBrowser();
  await selectKeys(el, ["bread"]);
  await press(el, "move");
  el.products = PRODUCTS.map((each) =>
    each.id === "bread" ? { ...each, name: "Toast", available: false } : each,
  );
  await typeSearch(el, "bread");
  expect(count(el)).toBe("1 selected");
  expect(dialog(el)!.open).toBe(true);
  el.products = el.products.filter((each) => each.id !== "bread");
  await tableOf(el);
  expect(count(el)).toBe("0 selected");
  await vi.waitFor(() => expect(dialog(el)?.open ?? false).toBe(false));
  expect(el.api.moveProductItems).not.toHaveBeenCalled();
});

it("A461 Products trims deleted categories and products from Move and resets a lost destination", async () => {
  const el = await mountBrowser();
  await selectKeys(el, ["bread", "folder:d"]);
  await press(el, "move");
  await destination(el, "f");
  el.products = PRODUCTS.filter((each) => each.id !== "bread");
  el.categories = CATEGORIES.filter((each) => each.id !== "f");
  await tableOf(el);
  expect(count(el)).toBe("1 selected");
  expect(el.shadowRoot!.querySelector("wt-combobox")!.value).toBe("");
  expect(operationConfirm(el)!.disabled).toBe(true);
  await destination(el, "top");
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(el.api.moveProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: [], categoryIds: ["d"] },
      null,
    ),
  );
});

it("A461 deleting a selected category during its summary read keeps the operation closed", async () => {
  const el = await mountBrowser();
  let answer!: (value: Awaited<ReturnType<DashboardApi["summariseFolders"]>>) => void;
  vi.mocked(el.api.summariseFolders).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  await selectKeys(el, ["folder:d"]);
  await press(el, "delete");
  el.categories = CATEGORIES.filter((each) => each.id !== "d");
  await tableOf(el);
  expect(count(el)).toBe("0 selected");
  answer([{ id: "d", folders: 1, products: 2, activeProducts: 2, routes: 1, ownRoutes: 1 }]);
  await vi.waitFor(() =>
    expect((selectionControl(el, "move") as HTMLElementTagNameMap["wt-button"]).disabled).toBe(
      true,
    ),
  );
  await el.updateComplete;
  expect(dialog(el)?.open ?? false).toBe(false);
  expect(el.api.deleteProductItems).not.toHaveBeenCalled();
});

it.each([false, true])(
  "A461 pointer drag sends visible Products ticks and retains hidden ticks (clear search: %s)",
  async (clear) => {
    const el = await mountBrowser({
      products: [product("iced", "Iced coffee", "d"), product("cake", "Coffee cake", "f")],
      categories: [...CATEGORIES, folder("storage", "Cake storage", null)],
    });
    await typeSearch(el, "iced");
    await selectKeys(el, ["iced"]);
    await typeSearch(el, "cake");
    const table = await tableOf(el);
    table.shadowRoot!.querySelector<HTMLInputElement>('[data-test="select-cake"]')!.click();
    await tableOf(el);
    if (clear) {
      await typeSearch(el, "");
      await toggleCategory(el, "f");
    }
    expect(await rowKeys(el)).not.toContain("iced");
    const list = el.shadowRoot!.querySelector("dashboard-product-list")!;
    const drops: unknown[] = [];
    list.addEventListener("drop-items", (event) => drops.push((event as CustomEvent).detail));
    drag(await nameCell(el, "cake"), await nameCell(el, "folder:storage"));
    await confirmDrop(el);
    await vi.waitFor(() => expect(el.api.moveProductItems).toHaveBeenCalledOnce());
    expect(drops).toEqual([{ keys: ["cake"], folderId: "storage" }]);
    expect(el.api.moveProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: ["cake"], categoryIds: [] },
      "storage",
    );
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("dashboard-product-list")!.selected).toEqual(["iced"]),
    );
  },
);

it.each(
  [390, 1280].flatMap((width) =>
    (["en-GB", "es-ES"] as const).flatMap((locale) =>
      (["light", "dark"] as const).map((theme) => ({ width, locale, theme })),
    ),
  ),
)("A461 visual Products $width $locale $theme", async ({ width, locale, theme }) => {
  const { page } = await import("vitest/browser");
  await page.viewport(width, 844);
  onTestFinished(() => page.viewport(1280, 844));
  setLocale(locale);
  onTestFinished(() => setLocale("en-GB"));
  expect(window.innerWidth).toBe(width);
  const el = await mountBrowser({
    categories: [
      folder("d", "Drinks", null),
      folder("coffee", "Coffee", "d"),
      folder("desserts", "Desserts long spaced path " + "Unbroken".repeat(8), null),
    ],
    products: [
      product("iced", "Iced coffee", "coffee"),
      product("cake", "Coffee cake", "desserts"),
      product("ice", "Add ice", "coffee"),
    ],
  });
  el.parentElement!.setAttribute("data-theme", theme);
  el.parentElement!.style.background = "var(--wt-color-bg)";
  el.parentElement!.style.color = "var(--wt-color-text)";
  const capture = async (state: string) => {
    await tableOf(el);
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    await page.screenshot({
      element: el,
      path: `__screenshots__/a461-task9/products-${locale}-${theme}-${width}-${state}.png`,
    });
  };
  await press(el, "select");
  await typeSearch(el, "iced");
  (await tableOf(el))
    .shadowRoot!.querySelector<HTMLInputElement>('tr[data-row-key="iced"] td.select input')!
    .click();
  await typeSearch(el, "coffee");
  expect(await rowKeys(el)).toEqual(["folder:coffee", "cake", "iced"]);
  await capture("flat");
  await toggleCategory(el, "coffee");
  expect(await rowKeys(el)).toContain("ice");
  await capture("opened");
  await typeSearch(el, "cake");
  expect((await tableOf(el)).selected).toEqual(["iced"]);
  await capture("hidden-selected");
  await typeSearch(el, "zz-no-match");
  expect(await rowKeys(el)).toEqual([]);
  await capture("no-match");
  await typeSearch(el, "");
  expect((await tableOf(el)).selected).toEqual(["iced"]);
  expect((await tableOf(el)).shadowRoot!.querySelector('[part~="search-path"]')).toBeNull();
  await capture("restored");
});

it("A462 Products root closure reports the top category once and survives a live snapshot", async () => {
  const el = await mountBrowser({
    categoryId: "b",
    products: [...PRODUCTS, product("stout", "Stout", "b")],
  });
  await vi.waitFor(async () => expect(await rowKeys(el)).toContain("stout"));
  const sent: unknown[] = [];
  el.addEventListener("open-category", (event) => {
    const detail = (event as CustomEvent<{ categoryId: string | null }>).detail;
    sent.push(detail);
    el.categoryId = detail.categoryId;
  });
  const table = await tableOf(el);
  const toggle = table.shadowRoot!.querySelector<HTMLButtonElement>(
    'tr[data-row-key="root"] .tree-toggle',
  );
  expect(toggle).not.toBeNull();
  toggle!.click();
  await tableOf(el);
  expect(sent).toEqual([{ categoryId: null }]);
  expect(el.categoryId).toBeNull();
  expect(await rowKeys(el)).toEqual([]);
  el.categories = [...CATEGORIES];
  el.products = [...el.products];
  await tableOf(el);
  expect(await rowKeys(el)).toEqual([]);
  expect(sent).toHaveLength(1);
  table
    .shadowRoot!.querySelector<HTMLButtonElement>('tr[data-row-key="root"] .tree-toggle')!
    .click();
  await tableOf(el);
  expect(await rowKeys(el)).toEqual(["folder:d", "folder:f", "bread"]);
  expect(sent).toHaveLength(1);
});

it.each([
  ["en-GB", ["folder:d"], "Delete Drinks?"],
  ["en-GB", ["folder:d", "folder:f"], "Delete 2 categories?"],
  ["es", ["folder:d"], "¿Eliminar Drinks?"],
  ["es", ["folder:d", "folder:f"], "¿Eliminar 2 categorías?"],
  ["en-GB", ["bread"], "Delete Bread?"],
  ["en-GB", ["folder:d", "bread"], "Delete 1 category and 1 product?"],
  ["es", ["folder:d", "folder:f", "bread"], "¿Eliminar 2 categorías y 1 producto?"],
] as const)(
  "words the visible delete heading for the selection (%s, %o)",
  async (locale, keys, heading) => {
    setLocale(locale);
    onTestFinished(() => setLocale("en-GB"));
    const el = await mountBrowser();
    await selectKeys(el, [...keys]);
    await press(el, "delete");
    await vi.waitFor(() =>
      expect(operationModal(el)?.shadowRoot?.querySelector("h2")?.textContent).toBe(heading),
    );
  },
);

it.each(
  [390, 1280].flatMap((width) =>
    (["en-GB", "es-ES"] as const).flatMap((locale) =>
      (["light", "dark"] as const).map((theme) => [width, locale, theme] as const),
    ),
  ),
)(
  "A728 Products Select and Filters paint their pressed icons at %i px (%s, %s)",
  async (width, locale, theme) => {
    const { page } = await import("vitest/browser");
    setLocale(locale);
    onTestFinished(() => setLocale("en-GB"));
    const original = [window.innerWidth, window.innerHeight] as const;
    await page.viewport(width, 844);
    onTestFinished(() => page.viewport(...original));
    expect(window.innerWidth).toBe(width);
    const el = await mountBrowser();
    const host = el.parentElement!;
    host.setAttribute("data-theme", theme);
    host.style.background = "var(--wt-color-bg)";
    const primary = document.createElement("span");
    primary.style.color = "var(--wt-color-primary-text)";
    host.append(primary);
    const select = selectButton(el);
    const table = await tableOf(el);
    const filters = table.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!;
    for (const [name, button, attribute] of [
      ["select", select, "aria-pressed"],
      ["filters", filters, "aria-expanded"],
    ] as const) {
      const icon = button.querySelector("wt-icon")!;
      await icon.updateComplete;
      expect(icon.shadowRoot!.querySelector("path")).not.toBeNull();
      expect(getComputedStyle(icon).color).toBe(getComputedStyle(button).color);
      await userEvent.click(button);
      await vi.waitFor(() => expect(button.getAttribute(attribute)).toBe("true"));
      await page.screenshot({
        path: `__screenshots__/a728/products-${width}-${locale}-${theme}-${name}.png`,
      });
      expect.soft(getComputedStyle(button).color).toBe(getComputedStyle(primary).color);
      expect.soft(getComputedStyle(icon).color).toBe(getComputedStyle(button).color);
      if (name === "filters") await userEvent.keyboard("{Escape}");
      else await userEvent.click(button);
      await vi.waitFor(() => expect(button.getAttribute(attribute)).toBe("false"));
      expect(getComputedStyle(icon).color).toBe(getComputedStyle(button).color);
    }
  },
);

it("previews the current folder move, ignores replaced reads and waits before confirming", async () => {
  const el = await mountBrowser();
  const reads: ((
    answer: Awaited<ReturnType<DashboardApi["previewProductItemsRouting"]>>,
  ) => void)[] = [];
  vi.mocked(el.api.previewProductItemsRouting).mockImplementation(
    () => new Promise((resolve) => reads.push(resolve)),
  );
  await selectKeys(el, ["folder:d"]);
  await press(el, "move");
  await destination(el, "f");
  await vi.waitFor(() => expect(reads).toHaveLength(1));
  const confirm = () => operationConfirm(el)!;
  expect(confirm().disabled).toBe(true);
  await destination(el, "top");
  await vi.waitFor(() => expect(reads).toHaveLength(2));
  reads[0]!({ moves: [], stations: [], periods: [] });
  await el.updateComplete;
  expect(confirm().disabled).toBe(true);
  reads[1]!({
    moves: [
      {
        productId: "cola",
        productName: "Cola",
        zoneId: "z",
        zoneName: "Patio",
        from: { kind: "station", stationId: "bar" },
        to: { kind: "station", stationId: "kitchen" },
        toNoReplacement: false,
        periodIds: ["lunch"],
      },
    ],
    stations: [
      { id: "bar", name: "Bar" },
      { id: "kitchen", name: "Kitchen" },
    ],
    periods: [{ id: "lunch", name: "Lunch", departmentName: "Dining" }],
  });
  await vi.waitFor(() => expect(confirm().disabled).toBe(false));
  const preview = el.shadowRoot!.querySelector('[data-test="routing-preview-table"]')!;
  expect(preview.textContent).toContain("Cola");
  expect(preview.textContent).toContain("Lunch");
  expect(preview.textContent).toContain("Patio");
  expect(preview.textContent).toContain("Bar");
  expect(preview.textContent).toContain("Kitchen");
  el.routing = routingWith({ defaultStationId: null });
  await vi.waitFor(() => expect(reads).toHaveLength(3));
  expect(confirm().disabled).toBe(true);
  expect(el.shadowRoot!.querySelector("wt-modal")!.getAttribute("size")).toBe("wide");
  reads[2]!({ moves: [], stations: [], periods: [] });
  await vi.waitFor(() => expect(confirm().disabled).toBe(false));
  await userEvent.click(confirm());
  await vi.waitFor(() =>
    expect(el.api.moveProductItems).toHaveBeenCalledWith(
      { productIds: [], categoryIds: ["d"] },
      null,
    ),
  );
});

it("counts mixed selections and omits a contents choice when everything inside is selected", async () => {
  const el = await mountBrowser({
    products: [product("cola", "Cola", "b")],
  });
  vi.mocked(el.api.summariseFolders).mockResolvedValue([
    { id: "d", ...contents(1, 1) },
    { id: "b", ...contents(0, 1) },
  ]);
  await toggleCategory(el, "d");
  await toggleCategory(el, "b");
  await selectKeys(el, ["folder:d", "folder:b", "cola"]);
  await press(el, "delete");
  await vi.waitFor(() =>
    expect(operationModal(el)?.shadowRoot?.querySelector("h2")?.textContent).toBe(
      "Delete 2 categories and 1 product?",
    ),
  );
  expect(el.shadowRoot!.querySelector("input[name=contents]")).toBeNull();
  expect(dialog(el)!.textContent).not.toContain("station routing rule");
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(el.api.deleteProductItems).toHaveBeenCalledWith(
      { categoryIds: ["d", "b"], productIds: ["cola"] },
      "move_up",
      [
        { id: "d", ...contents(1, 1) },
        { id: "b", ...contents(0, 1) },
      ],
    ),
  );
});

it("confirms category Delete using fresh counts without waiting for a station preview", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.previewProductItemsRouting).mockReturnValue(new Promise(() => {}));
  await selectKeys(el, ["folder:d"]);
  await press(el, "delete");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector('input[value="delete"]')).not.toBeNull(),
  );
  await userEvent.click(el.shadowRoot!.querySelector<HTMLInputElement>('input[value="delete"]')!);
  const confirm = operationConfirm(el)!;
  expect(confirm.disabled).toBe(false);
  expect(el.api.previewProductItemsRouting).not.toHaveBeenCalled();
  const summary = { id: "d", ...contents(1, 3, 1, 1) };
  vi.mocked(el.api.summariseFolders).mockResolvedValue([summary]);
  await press(el, "confirm");
  await vi.waitFor(() => expect(dialog(el)!.textContent).toContain("1 category and 3 products"));
  expect(el.api.deleteProductItems).not.toHaveBeenCalled();
  await press(el, "confirm");
  await vi.waitFor(() =>
    expect(el.api.deleteProductItems).toHaveBeenCalledExactlyOnceWith(
      { productIds: [], categoryIds: ["d"] },
      "delete",
      [summary],
    ),
  );
});

it.each([
  [
    "en-GB",
    "What happens to its contents? *",
    "Keep its 5 products, move to Drinks",
    "This can't be undone.",
  ],
  [
    "es",
    "¿Qué pasa con su contenido? *",
    "Conservar sus 5 productos, mover a Drinks",
    "Esta acción no se puede deshacer.",
  ],
] as const)(
  "uses short category Delete copy and omits station details in %s",
  async (locale, question, keep, warning) => {
    setLocale(locale);
    const el = await mountBrowser();
    vi.mocked(el.api.summariseFolders).mockResolvedValue([{ id: "b", ...contents(0, 5, 2, 2) }]);
    await toggleCategory(el, "d");
    await selectKeys(el, ["folder:b"]);
    await press(el, "delete");
    await vi.waitFor(() => expect(dialog(el)?.querySelector("legend")?.textContent).toBe(question));
    expect(contentsLabels(el)[0]).toBe(keep);
    expect(dialog(el)!.querySelector("wt-disclosure")).toBeNull();
    expect(dialog(el)!.textContent).not.toMatch(/station routing rule|reglas de envío/);
    await userEvent.click(el.shadowRoot!.querySelector<HTMLInputElement>('input[value="delete"]')!);
    await el.updateComplete;
    expect(irreversible(el)?.textContent?.trim()).toBe(warning);
  },
);

it("shows grey shapes while a destination's preview loads, never the previous destination's", async () => {
  const el = await mountBrowser();
  const cola = {
    productId: "cola",
    productName: "Cola",
    zoneId: null,
    zoneName: null,
    from: null,
    to: { kind: "station" as const, stationId: "kitchen" },
    toNoReplacement: false,
    periodIds: null,
  };
  vi.mocked(el.api.previewProductItemsRouting)
    .mockResolvedValueOnce({
      moves: [cola],
      stations: [{ id: "kitchen", name: "Kitchen" }],
      periods: [],
    })
    .mockReturnValueOnce(new Promise(() => {}));
  await selectKeys(el, ["folder:d"]);
  await press(el, "move");
  await destination(el, "f");
  const box = () => el.shadowRoot!.querySelector('[data-test="folder-routing-preview"]')!;
  await vi.waitFor(() =>
    expect(box().querySelector('[data-test="routing-preview-table"]')).not.toBeNull(),
  );
  await destination(el, "top");
  await vi.waitFor(() => expect(box().querySelector("wt-placeholder")).not.toBeNull());
  expect(box().querySelector('[data-test="routing-preview-table"]')).toBeNull();
  expect(box().querySelector("p[role=status]")).toBeNull();
  expect(operationConfirm(el)!.disabled).toBe(true);
});

it("keeps the preview and Move when the same destination is picked again", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.previewProductItemsRouting).mockResolvedValue({
    moves: [
      {
        productId: "cola",
        productName: "Cola",
        zoneId: null,
        zoneName: null,
        from: null,
        to: { kind: "station", stationId: "kitchen" },
        toNoReplacement: false,
        periodIds: null,
      },
    ],
    stations: [{ id: "kitchen", name: "Kitchen" }],
    periods: [],
  });
  await selectKeys(el, ["folder:d"]);
  await press(el, "move");
  const combo = el.shadowRoot!.querySelector("wt-combobox")!;
  const pick = async (label: string) => {
    await userEvent.click(combo.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
    await combo.updateComplete;
    const row = [...combo.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (option) => option.textContent!.trim() === label,
    )!;
    await userEvent.click(row);
    await el.updateComplete;
  };
  const table = () =>
    el.shadowRoot!.querySelector(
      '[data-test="folder-routing-preview"] [data-test="routing-preview-table"]',
    );
  await pick("Food");
  await vi.waitFor(() => expect(operationConfirm(el)!.disabled).toBe(false));
  expect(table()).not.toBeNull();
  await pick("Food");
  await el.updateComplete;
  expect(combo.value).toBe("f");
  expect(table()).not.toBeNull();
  expect(operationConfirm(el)!.disabled).toBe(false);
  expect(el.api.previewProductItemsRouting).toHaveBeenCalledOnce();
});

it("draws a live product update once while no Move window is open", async () => {
  const el = await mountBrowser();
  const render = vi.spyOn(el, "render");
  el.products = [...el.products];
  await el.updateComplete;
  await el.updateComplete;
  expect(render).toHaveBeenCalledOnce();
  expect(el.api.previewProductItemsRouting).not.toHaveBeenCalled();
});

it("says no product changes in the Move folder window as the shared sentence", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.previewProductItemsRouting).mockResolvedValue({
    moves: [],
    stations: [],
    periods: [],
  });
  await selectKeys(el, ["folder:d"]);
  await press(el, "move");
  await destination(el, "f");
  const sentence = () =>
    el.shadowRoot!.querySelector<HTMLElement>(
      '[data-test="folder-routing-preview"] .empty-read-message',
    );
  await vi.waitFor(() => expect(sentence()).not.toBeNull());
  expect(sentence()!.textContent).toBe("No product changes where it is made.");
  expect(getComputedStyle(sentence()!).textAlign).toBe("center");
});

it("keeps the folder preview's grey shapes and failed panel a field gap below Destination", async () => {
  const el = await mountBrowser();
  const gap = computedLength(el.shadowRoot!, "var(--wt-space-4)");
  const field = () => el.shadowRoot!.querySelector('wt-combobox[name="destination"]')!;
  const spaceAbove = (block: Element) =>
    block.getBoundingClientRect().top - field().getBoundingClientRect().bottom;
  const box = () => el.shadowRoot!.querySelector('[data-test="folder-routing-preview"]')!;
  let fail!: (reason: unknown) => void;
  vi.mocked(el.api.previewProductItemsRouting).mockReturnValueOnce(
    new Promise((_, reject) => (fail = reject)),
  );
  await selectKeys(el, ["folder:d"]);
  await press(el, "move");
  await destination(el, "f");
  await vi.waitFor(() => expect(box().querySelector('[data-test="loading"]')).not.toBeNull());
  expect(gap).toBeGreaterThan(0);
  expect(spaceAbove(box().querySelector('[data-test="loading"]')!)).toBeCloseTo(gap, 0);
  fail(new Error("offline"));
  await vi.waitFor(() => expect(box().querySelector("[data-first-read-failed]")).not.toBeNull());
  expect(spaceAbove(box().querySelector("[data-first-read-failed]")!)).toBeCloseTo(gap, 0);
});

it("retries a failed folder preview without saving and lets a refused destination change", async () => {
  const el = await mountBrowser();
  vi.mocked(el.api.previewProductItemsRouting).mockRejectedValueOnce(new Error("offline"));
  vi.mocked(el.api.previewProductItemsRouting).mockResolvedValueOnce({
    moves: [
      {
        productId: "cola",
        productName: "Cola",
        zoneId: null,
        zoneName: null,
        from: null,
        to: { kind: "station", stationId: "kitchen" },
        toNoReplacement: false,
        periodIds: null,
      },
    ],
    stations: [{ id: "kitchen", name: "Kitchen" }],
    periods: [],
  });
  await selectKeys(el, ["folder:d"]);
  await press(el, "move");
  await destination(el, "f");
  const failed = () =>
    el.shadowRoot!.querySelector<HTMLElement>(
      '[data-test="folder-routing-preview"] [data-first-read-failed]',
    );
  await vi.waitFor(() => expect(failed()).not.toBeNull());
  expect(failed()!.querySelector("[role=alert]")!.textContent!.trim()).toBe(
    t("folders.preview_error"),
  );
  expect(el.shadowRoot!.querySelector(".operation-footer")!.textContent).not.toContain(
    t("folders.preview_error"),
  );
  expect(operationConfirm(el)!.disabled).toBe(true);
  await userEvent.click(failed()!.querySelector<HTMLElement>("[data-first-read-retry]")!);
  await vi.waitFor(() => expect(operationConfirm(el)!.disabled).toBe(false));
  expect(failed()).toBeNull();
  expect(el.api.previewProductItemsRouting).toHaveBeenCalledTimes(2);
  expect(el.api.moveProductItems).not.toHaveBeenCalled();
  vi.mocked(el.api.previewProductItemsRouting).mockRejectedValueOnce({
    code: "category.name_taken",
    params: { field: "name" },
  });
  await destination(el, "top");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(codeMessage("category.name_taken")),
  );
  expect(el.shadowRoot!.querySelector('[data-test="routing-preview-table"]')).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-combobox")!.disabled).toBe(false);
  expect(failed()).toBeNull();
  await destination(el, "f");
  await vi.waitFor(() => expect(operationConfirm(el)!.disabled).toBe(false));
});

const takeawayVatButton = (el: ProductBrowser) =>
  selectionControl(el, "change-takeaway-vat") as HTMLElementTagNameMap["wt-button"] | null;
const takeawayVatDialog = (el: ProductBrowser) =>
  el.shadowRoot!.querySelector("dashboard-takeaway-vat-change-dialog")!;
const takeawayVariant = (id: string, name: string, ownTakeawayVatRate: boolean) => ({
  id,
  name,
  customerName: null,
  kitchenName: null,
  image: null,
  unitPrice: null,
  active: true,
  available: true,
  allergensInherited: true,
  ownTakeawayVatRate,
  effective: {
    allergens: null,
    unitPrice: "2.00",
    takeawayVatRate: "10.00",
    categoryId: "d",
    courseId: null,
  },
  courseId: null,
});
const REPORT = new Blob(["xlsx"]);
async function mountTakeawayVat(overrides: Partial<ProductBrowser> = {}) {
  const api = {
    ...bulkApi(),
    scheduleTakeawayVatRates: vi.fn().mockResolvedValue(undefined),
    correctTakeawayVatRates: vi.fn().mockResolvedValue({ recordingId: "rec-2" }),
    downloadWrongVatRates: vi.fn().mockResolvedValue({ blob: REPORT, fileName: null }),
    liveData: { invalidate: vi.fn() },
  };
  const el = await mountBrowser({
    api: api as unknown as DashboardApi,
    takeawayVat: true,
    vatRates: ["10.00", "21.00"],
    takeawayVatToday: "2026-12-01",
    ...overrides,
  });
  return { el, api };
}
/** Opens Change takeaway VAT and chooses 21% from the day it offers. */
async function chooseTakeawayVat(el: ProductBrowser) {
  await clickSelectionControl(el, "change-takeaway-vat");
  const vat = takeawayVatDialog(el);
  await vi.waitFor(() => expect(vat.open).toBe(true));
  await vat.updateComplete;
  await chooseOption(
    vat.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox")!,
    "21.00",
  );
  await vat.updateComplete;
  return vat;
}
const pressTakeawayVatSave = (vat: Element) =>
  userEvent.click(vat.shadowRoot!.querySelector<HTMLElement>('[data-test="takeaway-vat-save"]')!);
/** Opens Change takeaway VAT, chooses 21% from the day it offers, and presses Save. */
async function saveTakeawayVat(el: ProductBrowser) {
  const vat = await chooseTakeawayVat(el);
  await pressTakeawayVatSave(vat);
  return vat;
}
const takeawayVatBottom = (vat: Element) =>
  vat.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions")!.error;
const takeawayVatText = (vat: Element, test: string) =>
  vat.shadowRoot!.querySelector(`[data-test="${test}"]`)?.textContent;

it("changes the takeaway VAT of two selected products and the three active ones in a selected category in one request from today", async () => {
  const { el, api } = await mountTakeawayVat({
    products: [
      ...PRODUCTS,
      product("chips", "Chips", "f"),
      product("salad", "Salad", "f"),
      product("soup", "Soup", "f", false),
    ],
  });
  const saved = pendingAvailability();
  api.scheduleTakeawayVatRates.mockReturnValue(saved.promise);
  await toggleCategory(el, "d");
  await selectKeys(el, ["cola", "bread", "folder:f"]);
  expect(takeawayVatButton(el)?.textContent?.trim()).toBe("Change takeaway VAT");
  expect(takeawayVatButton(el)?.disabled).toBe(false);
  const vat = await saveTakeawayVat(el);
  const root = vat.shadowRoot!;
  expect(root.querySelector('[data-test="takeaway-vat-subject"]')?.textContent).toBe("5 products");
  expect(root.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input")!.value).toBe(
    "2026-12-01",
  );
  expect(root.querySelector('[data-test="takeaway-vat-note"]')?.textContent).toBe(
    "A change already set for that day is replaced. Changes already set for later days still happen.",
  );
  expect(api.scheduleTakeawayVatRates).toHaveBeenCalledTimes(1);
  const [ids, rate, from, ...rest] = api.scheduleTakeawayVatRates.mock.calls[0]!;
  expect([[...(ids as string[])].sort(), rate, from, rest]).toEqual([
    ["bread", "burger", "chips", "cola", "salad"],
    "21.00",
    "2026-12-01",
    [],
  ]);
  await vi.waitFor(() => expect(vat.busy).toBe(true));
  expect(count(el)).toBe("3 selected");
  saved.resolve();
  await vi.waitFor(() =>
    expect(batchRefusal(el)?.message).toBe("Takeaway VAT for 5 products is 21% from 1 Dec 2026."),
  );
  expect(batchRefusal(el)?.tone).toBe("info");
  await vi.waitFor(() => expect(vat.open).toBe(false));
  expect(count(el)).toBe("0 selected");
  expect(takeawayVatButton(el)?.disabled).toBe(true);
});

it("names a variant keeping its own rate, even one equal to its product's, and sends only the product", async () => {
  const { el, api } = await mountTakeawayVat({
    products: [
      {
        ...PRODUCTS[0]!,
        variants: [
          takeawayVariant("cola-zero", "Cola zero", true),
          takeawayVariant("cola-light", "Cola light", false),
        ],
      },
      ...PRODUCTS.slice(1),
    ],
  });
  const saved = pendingAvailability();
  api.scheduleTakeawayVatRates.mockReturnValue(saved.promise);
  await toggleCategory(el, "d");
  await selectKeys(el, ["cola"]);
  const vat = await saveTakeawayVat(el);
  expect(vat.shadowRoot!.querySelector('[data-test="takeaway-vat-note"]')?.textContent).toBe(
    "A change already set for that day is replaced. Changes already set for later days still happen. Cola zero keeps its own rate.",
  );
  saved.resolve();
  expect(api.scheduleTakeawayVatRates).toHaveBeenCalledExactlyOnceWith(
    ["cola"],
    "21.00",
    "2026-12-01",
  );
  await vi.waitFor(() =>
    expect(batchRefusal(el)?.message).toBe("Takeaway VAT for 1 product is 21% from 1 Dec 2026."),
  );
});

it("names a deleted product, refreshes the list and keeps the selection when the change is refused", async () => {
  const { el, api } = await mountTakeawayVat();
  api.setProductAvailability.mockRejectedValueOnce({ code: "authorization.not_permitted" });
  await userEvent.click(await availabilitySwitch(el, "bread"));
  await vi.waitFor(() => expect(availabilityBanner(el)?.message).toContain("Bread"));
  api.scheduleTakeawayVatRates.mockRejectedValueOnce({
    code: "product.deleted",
    params: { productId: "bread" },
  });
  await selectKeys(el, ["bread"]);
  const vat = await saveTakeawayVat(el);
  await vi.waitFor(() =>
    expect(availabilityBanner(el)?.message).toBe("No takeaway VAT was changed: Bread was deleted."),
  );
  expect(availabilityBanner(el)?.role).toBe("alert");
  expect(api.liveData.invalidate).toHaveBeenCalledExactlyOnceWith([{ type: "products" }]);
  expect(vat.open).toBe(false);
  expect(count(el)).toBe("1 selected");
  await userEvent.click(availabilityBanner(el)!.shadowRoot!.querySelector("wt-icon-button")!);
  expect(availabilityBanner(el)).toBeNull();
});

it("keeps the dialog open with the clock's own words while the box waits for its time", async () => {
  const { el, api } = await mountTakeawayVat();
  api.scheduleTakeawayVatRates.mockRejectedValueOnce({ code: "clock.unconfirmed" });
  await selectKeys(el, ["bread"]);
  const vat = await saveTakeawayVat(el);
  const bottom = () =>
    vat.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions")!
      .error;
  await vi.waitFor(() => expect(bottom()).toBe(codeMessage("clock.unconfirmed")));
  expect(vat.open).toBe(true);
  expect(vat.busy).toBe(false);
  expect(batchRefusal(el)?.open).toBe(false);
  expect(count(el)).toBe("1 selected");
});

it("offers Change takeaway VAT only where the area has takeaway VAT, and only with a product selected", async () => {
  const plain = await mountBrowser();
  await selectKeys(plain, ["bread"]);
  expect(bulkButton(plain, "available")).not.toBeNull();
  expect(takeawayVatButton(plain)).toBeNull();
  cleanupWidgets();
  const { el } = await mountTakeawayVat({ takeawayVatToday: null });
  await toggleCategory(el, "d");
  await selectKeys(el, []);
  expect(takeawayVatButton(el)?.disabled).toBe(true);
  (await tableOf(el))
    .shadowRoot!.querySelector<HTMLInputElement>('[data-test="select-folder:b"]')!
    .click();
  await el.updateComplete;
  expect(count(el)).toBe("1 selected");
  expect(takeawayVatButton(el)?.disabled).toBe(true);
});

it("opens the change with Save held and the venue's date called unknown when the box cannot read its time zone", async () => {
  const { el, api } = await mountTakeawayVat({ takeawayVatToday: null });
  await selectKeys(el, ["bread"]);
  await clickSelectionControl(el, "change-takeaway-vat");
  const vat = takeawayVatDialog(el);
  await vi.waitFor(() => expect(vat.open).toBe(true));
  await vat.updateComplete;
  expect(vat.earliest).toBeNull();
  expect(
    vat.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions")!
      .error,
  ).toBe(t("takeaway_vat_change.day_unknown"));
  expect(
    vat.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      '[data-test="takeaway-vat-save"]',
    )!.disabled,
  ).toBe(true);
  expect(api.scheduleTakeawayVatRates).not.toHaveBeenCalled();
});

it("names a product refused as not found, refreshes the list and keeps the selection", async () => {
  const { el, api } = await mountTakeawayVat();
  api.scheduleTakeawayVatRates.mockRejectedValueOnce({
    code: "product.not_found",
    params: { productId: "bread" },
  });
  await selectKeys(el, ["bread"]);
  const vat = await saveTakeawayVat(el);
  await vi.waitFor(() =>
    expect(availabilityBanner(el)?.message).toBe(
      `No takeaway VAT was changed. ${codeMessage("product.not_found")}`,
    ),
  );
  expect(availabilityBanner(el)?.role).toBe("alert");
  expect(api.liveData.invalidate).toHaveBeenCalledExactlyOnceWith([{ type: "products" }]);
  expect(vat.open).toBe(false);
  expect(count(el)).toBe("1 selected");
});

it("names a deleted product the list dropped while the change was being sent", async () => {
  const { el, api } = await mountTakeawayVat();
  const saved = pendingAvailability();
  api.scheduleTakeawayVatRates.mockReturnValue(saved.promise);
  await selectKeys(el, ["bread"]);
  await saveTakeawayVat(el);
  el.products = PRODUCTS.filter(({ id }) => id !== "bread");
  await el.updateComplete;
  saved.reject({ code: "product.deleted", params: { productId: "bread" } });
  await vi.waitFor(() =>
    expect(availabilityBanner(el)?.message).toBe("No takeaway VAT was changed: Bread was deleted."),
  );
});

it("sends one request when Save is pressed again while the change is being sent", async () => {
  const { el, api } = await mountTakeawayVat();
  const saved = pendingAvailability();
  api.scheduleTakeawayVatRates.mockReturnValue(saved.promise);
  await selectKeys(el, ["bread"]);
  await clickSelectionControl(el, "change-takeaway-vat");
  const vat = takeawayVatDialog(el);
  await vi.waitFor(() => expect(vat.open).toBe(true));
  await vat.updateComplete;
  await chooseOption(
    vat.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox")!,
    "21.00",
  );
  await vat.updateComplete;
  const save = vat.shadowRoot!.querySelector<HTMLElement>('[data-test="takeaway-vat-save"]')!;
  save.click();
  save.click();
  // Past the dialog's own Save check, as a press landing before the host draws it busy would be.
  vat.dispatchEvent(
    new CustomEvent("takeaway-vat-save", {
      detail: { rate: "21.00", from: "2026-12-01" },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  expect(api.scheduleTakeawayVatRates).toHaveBeenCalledTimes(1);
  saved.resolve();
  await vi.waitFor(() => expect(vat.open).toBe(false));
  expect(api.scheduleTakeawayVatRates).toHaveBeenCalledTimes(1);
});

it("words the saved takeaway VAT notice again when the language changes", async () => {
  onTestFinished(() => setLocale("en-GB"));
  const { el } = await mountTakeawayVat();
  await selectKeys(el, ["bread"]);
  await saveTakeawayVat(el);
  await vi.waitFor(() =>
    expect(batchRefusal(el)?.message).toBe("Takeaway VAT for 1 product is 21% from 1 Dec 2026."),
  );
  setLocale("es");
  await el.updateComplete;
  expect(batchRefusal(el)?.message).toBe(
    "El IVA para llevar de 1 producto es del 21 % desde el 1 dic 2026.",
  );
});

it("names a selected product's unavailable variant with its own rate, which keeps it when marked available again", async () => {
  const { el, api } = await mountTakeawayVat({
    products: [
      {
        ...PRODUCTS[0]!,
        variants: [
          takeawayVariant("cola-zero", "Cola zero", true),
          { ...takeawayVariant("cola-old", "Old cola", true), available: false },
          { ...takeawayVariant("cola-light", "Cola light", false), available: false },
        ],
      },
      ...PRODUCTS.slice(1),
    ],
  });
  const saved = pendingAvailability();
  api.scheduleTakeawayVatRates.mockReturnValue(saved.promise);
  await toggleCategory(el, "d");
  await selectKeys(el, ["cola"]);
  const vat = await saveTakeawayVat(el);
  expect(vat.shadowRoot!.querySelector('[data-test="takeaway-vat-note"]')?.textContent).toBe(
    "A change already set for that day is replaced. Changes already set for later days still happen. Cola zero and Old cola keep their own rates.",
  );
  saved.resolve();
  expect(api.scheduleTakeawayVatRates).toHaveBeenCalledExactlyOnceWith(
    ["cola"],
    "21.00",
    "2026-12-01",
  );
});

it.each([1280, 390])("restores takeaway VAT focus at %s px", async (width) => {
  const viewport = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(width, 844);
  const { el, api } = await mountTakeawayVat();
  // A disabled control loses focus when the page is next drawn, so look after two frames.
  const twoFrames = async () => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  };
  const closed = (vat: Element) =>
    new Promise<void>((resolve) =>
      vat.addEventListener("takeaway-vat-close", () => resolve(), { once: true }),
    );
  await selectKeys(el, ["bread"]);
  if (width === 390) {
    await vi.waitFor(() => expect(foldedMore(el)).not.toBeNull());
    await clickSelectionControl(el, "change-takeaway-vat");
  } else {
    takeawayVatButton(el)!.focus();
    await userEvent.keyboard(" ");
  }
  const vat = takeawayVatDialog(el);
  await vi.waitFor(() => expect(vat.open).toBe(true));
  await vat.updateComplete;
  const cancelled = closed(vat);
  await userEvent.click(
    vat.shadowRoot!.querySelector<HTMLElement>('wt-form-actions wt-button[slot="cancel"]')!,
  );
  await cancelled;
  await el.updateComplete;
  await twoFrames();
  const vatButton = takeawayVatButton(el)!;
  expect(focusChain()).toContain(width === 390 ? vatButton.closest("wt-row-actions") : vatButton);
  const sent = pendingAvailability();
  api.scheduleTakeawayVatRates.mockReturnValue(sent.promise);
  const saved = closed(vat);
  await saveTakeawayVat(el);
  sent.resolve();
  await sent.promise;
  // Checked in the same turn as the update that disables the button, before the dialog's later
  // close report can move focus on by itself.
  await el.updateComplete;
  const done = selectionControl(el, "cancel-selection");
  if (width === 1280) expect(focusChain()).toContain(done ?? selectHost(el));
  await saved;
  await el.updateComplete;
  await twoFrames();
  expect(count(el)).toBe("0 selected");
  expect(focusChain()).toContain(done ?? selectHost(el));
});

it("sends nothing when a list update changes the selected products while the change is open, and sends the new ones at the next Save", async () => {
  const { el, api } = await mountTakeawayVat();
  await selectKeys(el, ["folder:f"]);
  const vat = await chooseTakeawayVat(el);
  expect(takeawayVatText(vat, "takeaway-vat-subject")).toBe("1 product");
  el.products = [
    ...PRODUCTS.map((item) => (item.id === "burger" ? { ...item, categoryId: "d" } : item)),
    {
      ...product("salad", "Salad", "f"),
      variants: [takeawayVariant("salad-bowl", "Salad bowl", true)],
    },
    product("chips", "Chips", "f"),
  ];
  await el.updateComplete;
  await pressTakeawayVatSave(vat);
  await el.updateComplete;
  await vat.updateComplete;
  expect(api.scheduleTakeawayVatRates).not.toHaveBeenCalled();
  expect(vat.open).toBe(true);
  expect(vat.busy).toBe(false);
  expect(takeawayVatBottom(vat)).toBe(
    "The selected products changed while this window was open, so no takeaway VAT was changed. What is shown here is up to date.",
  );
  expect(takeawayVatText(vat, "takeaway-vat-subject")).toBe("2 products");
  expect(takeawayVatText(vat, "takeaway-vat-note")).toBe(
    "A change already set for that day is replaced. Changes already set for later days still happen. Salad bowl keeps its own rate.",
  );
  await pressTakeawayVatSave(vat);
  await vi.waitFor(() => expect(vat.open).toBe(false));
  expect(api.scheduleTakeawayVatRates).toHaveBeenCalledTimes(1);
  const [ids, ...rest] = api.scheduleTakeawayVatRates.mock.calls[0]!;
  expect([[...(ids as string[])].sort(), ...rest]).toEqual([
    ["chips", "salad"],
    "21.00",
    "2026-12-01",
  ]);
  await vi.waitFor(() =>
    expect(batchRefusal(el)?.message).toBe("Takeaway VAT for 2 products is 21% from 1 Dec 2026."),
  );
});

it("sends the change when a list update leaves the same products selected in another order", async () => {
  const { el, api } = await mountTakeawayVat({
    products: [...PRODUCTS, product("chips", "Chips", "f")],
  });
  await selectKeys(el, ["folder:f"]);
  const vat = await chooseTakeawayVat(el);
  el.products = [product("chips", "Chips", "f"), ...PRODUCTS];
  await el.updateComplete;
  await pressTakeawayVatSave(vat);
  await vi.waitFor(() => expect(vat.open).toBe(false));
  const [ids] = api.scheduleTakeawayVatRates.mock.calls[0]!;
  expect([...(ids as string[])].sort()).toEqual(["burger", "chips"]);
  expect(api.scheduleTakeawayVatRates).toHaveBeenCalledTimes(1);
});

it("closes the change, saying nothing was changed, when a list update leaves no product selected", async () => {
  const { el, api } = await mountTakeawayVat();
  await selectKeys(el, ["bread", "folder:f"]);
  const vat = await chooseTakeawayVat(el);
  el.products = PRODUCTS.filter(({ id }) => id !== "bread" && id !== "burger");
  await el.updateComplete;
  await pressTakeawayVatSave(vat);
  await vi.waitFor(() => expect(vat.open).toBe(false));
  expect(api.scheduleTakeawayVatRates).not.toHaveBeenCalled();
  expect(availabilityBanner(el)?.message).toBe(
    "No takeaway VAT was changed: the selection no longer holds any product.",
  );
  expect(availabilityBanner(el)?.role).toBe("alert");
  expect(count(el)).toBe("1 selected");
});

const PAST_NOTE =
  "15 Sep 2026 is before today. Sales from today take 21%. Tickets already issued stay as they are and nothing is sent to AEAT: the takeaway sales charged another rate since 15 Sep go on a report for your accountant.";
const RECORDED =
  "Recorded: 21% from 15 Sep 2026. The report for your accountant is also in the corrections workbook on the VAT return screen.";
const takeawayVatPastNote = (vat: Element) =>
  vat.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
    '[data-test="takeaway-vat-past-note"]',
  );
const reportButton = (el: ProductBrowser) =>
  batchRefusal(el)?.querySelector<HTMLElementTagNameMap["wt-button"]>(
    '[data-test="takeaway-vat-download-report"]',
  ) ?? null;
function pendingDownload() {
  let resolve!: (file: { blob: Blob; fileName: string | null }) => void;
  const promise = new Promise<{ blob: Blob; fileName: string | null }>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
/** Opens Change takeaway VAT and chooses 21% from `from`. */
async function chooseTakeawayVatFrom(el: ProductBrowser, from: string) {
  const vat = await chooseTakeawayVat(el);
  vat
    .shadowRoot!.querySelector("wt-input[name=takeawayVatFrom]")!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: from }, bubbles: true, composed: true }),
    );
  await vat.updateComplete;
  return vat;
}
/** Records 21% from 15 Sep 2026 for Bread and waits for the notice. */
async function recordTakeawayVat(el: ProductBrowser) {
  await selectKeys(el, ["bread"]);
  const vat = await chooseTakeawayVatFrom(el, "2026-09-15");
  await pressTakeawayVatSave(vat);
  await vi.waitFor(() => expect(batchRefusal(el)?.message).toBe(RECORDED));
  await el.updateComplete;
}

it("keeps the same-day note for a later day in the list and schedules the change", async () => {
  const { el, api } = await mountTakeawayVat();
  await selectKeys(el, ["bread"]);
  const vat = await chooseTakeawayVatFrom(el, "2026-12-05");
  expect(takeawayVatText(vat, "takeaway-vat-note")).toBe(
    "A change already set for that day is replaced. Changes already set for later days still happen.",
  );
  expect(takeawayVatPastNote(vat)).toBeNull();
  await pressTakeawayVatSave(vat);
  await vi.waitFor(() => expect(vat.open).toBe(false));
  expect(api.scheduleTakeawayVatRates).toHaveBeenCalledExactlyOnceWith(
    ["bread"],
    "21.00",
    "2026-12-05",
  );
  expect(api.correctTakeawayVatRates).not.toHaveBeenCalled();
});

it("for a day before today shows the past-day note, keeps the own-rate names and records both products in one request", async () => {
  const { el, api } = await mountTakeawayVat({
    canExport: true,
    products: [
      {
        ...PRODUCTS[0]!,
        variants: [
          takeawayVariant("cola-zero", "Cola zero", true),
          takeawayVariant("cola-light", "Cola light", false),
        ],
      },
      ...PRODUCTS.slice(1),
    ],
  });
  await toggleCategory(el, "d");
  await selectKeys(el, ["cola", "bread"]);
  const vat = await chooseTakeawayVatFrom(el, "2026-09-15");
  expect(takeawayVatPastNote(vat)?.message).toBe(PAST_NOTE);
  expect(takeawayVatText(vat, "takeaway-vat-note")).toBe(
    "Changes already set for later days still happen. Cola zero keeps its own rate.",
  );
  await pressTakeawayVatSave(vat);
  await vi.waitFor(() => expect(vat.open).toBe(false));
  expect(api.scheduleTakeawayVatRates).not.toHaveBeenCalled();
  expect(api.correctTakeawayVatRates).toHaveBeenCalledTimes(1);
  const [ids, ...rest] = api.correctTakeawayVatRates.mock.calls[0]!;
  expect([[...(ids as string[])].sort(), ...rest]).toEqual([
    ["bread", "cola"],
    "21.00",
    "2026-09-15",
  ]);
  await vi.waitFor(() => expect(batchRefusal(el)?.message).toBe(RECORDED));
  const notice = batchRefusal(el)!;
  expect(notice.tone).toBe("info");
  expect(notice.duration).toBe(0);
  await vi.waitFor(() => expect(notice.shadowRoot!.querySelector(".toast")).not.toBeNull());
  expect(reportButton(el)?.textContent?.trim()).toBe("Download the report");
  expect(reportButton(el)?.variant).toBe("secondary");
  expect(count(el)).toBe("0 selected");
});

it("downloads the report of the recording the notice names, busy while it downloads", async () => {
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
  const { el, api } = await mountTakeawayVat({ canExport: true });
  const file = pendingDownload();
  api.downloadWrongVatRates.mockReturnValue(file.promise);
  await recordTakeawayVat(el);
  const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:report");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const names: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    names.push(this.download);
  });
  reportButton(el)!.click();
  await el.updateComplete;
  expect(reportButton(el)!.loading).toBe(true);
  reportButton(el)!.click();
  expect(api.downloadWrongVatRates).toHaveBeenCalledExactlyOnceWith("rec-2");
  file.resolve({ blob: REPORT, fileName: null });
  await vi.waitFor(() => expect(names).toEqual(["wrong-vat-rates.xlsx"]));
  expect(createObjectURL).toHaveBeenCalledWith(REPORT);
  await el.updateComplete;
  expect(reportButton(el)!.loading).toBe(false);
  expect(batchRefusal(el)?.message).toBe(RECORDED);
  expect(batchRefusal(el)?.open).toBe(true);
});

const reportError = (el: ProductBrowser) =>
  batchRefusal(el)?.querySelector(
    '.form-message[role="alert"]:has(+ [data-test=takeaway-vat-download-report])',
  );

it("puts a refused report download on the notice in its code's words", async () => {
  const { el, api } = await mountTakeawayVat({ canExport: true });
  api.downloadWrongVatRates.mockRejectedValue({ code: "authorization.not_permitted" });
  await recordTakeawayVat(el);
  reportButton(el)!.click();
  await vi.waitFor(() =>
    expect(reportError(el)?.textContent?.trim()).toBe(codeMessage("authorization.not_permitted")),
  );
  expect(reportButton(el)!.loading).toBe(false);
});

it("without report.export the notice names the workbook and draws no button", async () => {
  const { el } = await mountTakeawayVat();
  await recordTakeawayVat(el);
  expect(batchRefusal(el)?.message).toBe(RECORDED);
  expect(reportButton(el)).toBeNull();
});

it("words a past day the box refuses as no longer before today, in the list's words", async () => {
  const { el, api } = await mountTakeawayVat();
  api.correctTakeawayVatRates.mockRejectedValueOnce({
    code: "product.invalid",
    params: { field: "takeawayVatFrom" },
  });
  await selectKeys(el, ["bread"]);
  const vat = await chooseTakeawayVatFrom(el, "2026-11-30");
  await pressTakeawayVatSave(vat);
  const from = () =>
    vat.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      "wt-input[name=takeawayVatFrom]",
    )!;
  await vi.waitFor(() => expect(from().error).toBe("That day is no longer before today."));
  expect(vat.open).toBe(true);
});

it("records nothing when the venue's day moves on past today's day chosen in the list", async () => {
  const { el, api } = await mountTakeawayVat({ takeawayVatToday: "2026-11-30" });
  await selectKeys(el, ["bread"]);
  const vat = await chooseTakeawayVatFrom(el, "2026-11-30");
  el.takeawayVatToday = "2026-12-01";
  await el.updateComplete;
  await vat.updateComplete;
  await pressTakeawayVatSave(vat);
  await vat.updateComplete;
  expect(api.correctTakeawayVatRates).not.toHaveBeenCalled();
  expect(api.scheduleTakeawayVatRates).not.toHaveBeenCalled();
  expect(vat.open).toBe(true);
  expect(
    vat.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      "wt-input[name=takeawayVatFrom]",
    )!.error,
  ).toBe("Today's date changed while this window was open.");
});

it("keeps the recorded-correction notice and its button after Done until Close, then focuses Select", async () => {
  const { el } = await mountTakeawayVat({ canExport: true });
  await recordTakeawayVat(el);
  await press(el, "cancel-selection");
  await el.updateComplete;
  expect(selectionControl(el, "cancel-selection")).toBeNull();
  const notice = batchRefusal(el)!;
  expect(notice.open).toBe(true);
  expect(notice.matches(":popover-open")).toBe(true);
  expect(notice.message).toBe(RECORDED);
  expect(reportButton(el)?.textContent?.trim()).toBe("Download the report");
  await vi.waitFor(() => expect(notice.shadowRoot!.querySelector(".toast")).not.toBeNull());
  notice.shadowRoot!.querySelector<HTMLButtonElement>("button.close")!.focus();
  await userEvent.keyboard(" ");
  await vi.waitFor(() => expect(batchRefusal(el)?.open).toBe(false));
  expect(el.shadowRoot!.activeElement?.getAttribute("data-test")).toBe("select");
});

it("hides the recorded-correction notice while the table is hidden and shows it again after", async () => {
  const { el } = await mountTakeawayVat({ canExport: true });
  await recordTakeawayVat(el);
  el.tableHidden = true;
  await el.updateComplete;
  expect(batchRefusal(el)?.open).toBe(false);
  el.tableHidden = false;
  await el.updateComplete;
  expect(batchRefusal(el)?.open).toBe(true);
  expect(batchRefusal(el)?.message).toBe(RECORDED);
  expect(reportButton(el)).not.toBeNull();
});

it("still dismisses the saved takeaway VAT notice on Done", async () => {
  const { el } = await mountTakeawayVat();
  await selectKeys(el, ["bread"]);
  await saveTakeawayVat(el);
  await vi.waitFor(() =>
    expect(batchRefusal(el)?.message).toBe("Takeaway VAT for 1 product is 21% from 1 Dec 2026."),
  );
  await press(el, "cancel-selection");
  await el.updateComplete;
  expect(batchRefusal(el)?.open).toBe(false);
});

it("keeps the recorded-correction notice across a row's availability change and a cancelled Change takeaway VAT", async () => {
  const { el, api } = await mountTakeawayVat({ canExport: true });
  await recordTakeawayVat(el);
  await press(el, "cancel-selection");
  await userEvent.click(await availabilitySwitch(el, "bread"));
  await vi.waitFor(() => expect(api.setProductAvailability).toHaveBeenCalledOnce());
  await el.updateComplete;
  expect(batchRefusal(el)?.message).toBe(RECORDED);
  await selectKeys(el, ["bread"]);
  await clickSelectionControl(el, "change-takeaway-vat");
  const vat = takeawayVatDialog(el);
  await vi.waitFor(() => expect(vat.open).toBe(true));
  await userEvent.click(
    vat.shadowRoot!.querySelector<HTMLElement>('wt-form-actions wt-button[slot="cancel"]')!,
  );
  await vi.waitFor(() => expect(vat.open).toBe(false));
  await el.updateComplete;
  expect(batchRefusal(el)?.open).toBe(true);
  expect(batchRefusal(el)?.message).toBe(RECORDED);
  expect(reportButton(el)).not.toBeNull();
});

it("shows a refused report download as an error alert that keeps the words and the button, and clears the alert once a retry works", async () => {
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
  const { el, api } = await mountTakeawayVat({ canExport: true });
  api.downloadWrongVatRates.mockRejectedValueOnce({ code: "authorization.not_permitted" });
  await recordTakeawayVat(el);
  const notice = batchRefusal(el)!;
  await vi.waitFor(() => expect(notice.shadowRoot!.querySelector(".toast")).not.toBeNull());
  const clicks = vi.fn();
  el.addEventListener("click", clicks);
  reportButton(el)!.click();
  expect(clicks).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(reportError(el)).toBeTruthy());
  expect(notice.tone).toBe("info");
  expect(notice.message).toBe(RECORDED);
  expect(reportButton(el)?.loading).toBe(false);
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:report");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  reportButton(el)!.click();
  await vi.waitFor(() => expect(api.downloadWrongVatRates).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(reportError(el)).toBeNull());
  await vi.waitFor(() => expect(notice.tone).toBe("info"));
  expect(notice.message).toBe(RECORDED);
  await el.updateComplete;
  await notice.updateComplete;
  expect(notice.shadowRoot!.querySelector('[role="status"] .toast')).not.toBeNull();
});
