import "@waitron/dashboard-kit/src/testing/page-language.js";
import { tableDefaultWords } from "@waitron/ui/src/i18n/table-strings.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { LiveData, tableNoMatches } from "@waitron/dashboard-kit";
import {
  cleanupWidgets,
  closeReportsDelivered,
  dialogClosed,
  mountWidget,
  streamsOver,
} from "../widgets/test-helpers.js";
import {
  chooseOption,
  clickRowBlank,
  expectFiltersFirst,
  expectRowMenusOnScreen,
  formMessageOf,
  tableSearchInput,
} from "@waitron/ui/src/test-helpers.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { WtDataTable } from "@waitron/ui/src/components/wt-data-table.js";
import { LeaveController, NavigationGuard, setHelpMode, WtCombobox } from "@waitron/ui";
import { ModifiersScreen } from "./modifiers-screen.js";
import type {
  DashboardApi,
  ExtraList,
  ExtraListDependants,
  ExtraListRow,
  OptionListDependants,
  OptionListRow,
  Product,
} from "../api/client.js";
import type { MenuSummary } from "../api/menu-api.js";
import type { ExtraListForm } from "../widgets/extra-list-form.js";
import type { OptionListForm } from "../widgets/option-list-form.js";
import type { ProductEditor } from "../widgets/product-editor.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";

afterEach(cleanupWidgets);
afterEach(() => setLocale("es-ES"));
// Each page's table remembers its sort and its status filter in sessionStorage under its own
// `viewKey`, so a filter one test chooses would otherwise be restored into every later mount.
beforeEach(() => sessionStorage.clear());
// The column chooser remembers each page's chosen columns in localStorage, which outlives a test.
const columnKeys = [
  "waitron.modifiers.extras.table:columns",
  "waitron.modifiers.options.table:columns",
];
beforeEach(() => columnKeys.forEach((key) => localStorage.removeItem(key)));
afterEach(() => columnKeys.forEach((key) => localStorage.removeItem(key)));
beforeEach(() => history.replaceState(null, "", "/extras"));

const BREAD = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
const RYE = "bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb";

/**
 * A product carrying every field the wire type declares. The three names read DIFFERENTLY
 * (CLAUDE.md §3) so a surface reading the customer-facing or kitchen name where the staff name
 * belongs fails instead of passing by coincidence.
 */
function product(overrides: Partial<Product> = {}): Product {
  return {
    id: BREAD,
    modifiers: [],
    categoryId: "category-1",
    name: "White bread",
    customerName: { es: "Pan blanco" },
    unitId: "unit-each",
    unit: {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: "unit-each",
      name: { es: "Unidad" },
      precision: 0,
      abbreviation: { es: "ud" },
    },
    description: null,
    kitchenName: "WHITE",
    dietaryDeclarations: [],
    pricingUnit: "each",
    unitPrice: "1.50",
    takeawayVatRate: "10.00",
    active: true,
    available: true,
    ordering: "not_sold_separately",
    allergens: null,
    diet: { vegan: "unknown", vegetarian: "unknown", contains: [] },
    dietOverride: null,
    image: null,
    color: null,
    variants: [],
    courseId: null,
    ...overrides,
  };
}

const products: Product[] = [
  product(),
  product({
    id: RYE,
    name: "Rye bread",
    customerName: { es: "Pan de centeno" },
    unitPrice: "1.80",
  }),
];

const menus: MenuSummary[] = [
  { id: "cat-1", name: "Main", active: true, kind: "menu", setPrice: null },
];

/** Staff name, customer-facing name and kitchen name all read differently (CLAUDE.md §3). */
const optionList: OptionListRow = {
  id: "o1",
  name: "Doneness",
  customerName: { es: "Punto de la carne", en: "How would you like it" },
  kitchenName: "DONE",
  defaultLabelId: "l1",
  active: true,
  labels: [
    {
      id: "l1",
      name: "Rare",
      customerName: { es: "Poco hecho", en: "Pink inside" },
      kitchenName: "RAR",
      available: true,
    },
    {
      id: "l2",
      name: "Well done",
      customerName: { es: "Muy hecho", en: "Cooked through" },
      kitchenName: "WEL",
      available: true,
    },
  ],
  usage: { products: 2 },
};

const extraList: ExtraListRow = {
  id: "e1",
  name: "Breads",
  customerName: { es: "Elige tu pan", en: "Choose your bread" },
  kitchenName: "BRD",
  minPicks: 1,
  maxPicks: 1,
  active: true,
  items: [
    { id: "i1", productId: BREAD, maxQuantity: 1, preselected: true, price: null },
    { id: "i2", productId: RYE, maxQuantity: 1, preselected: false, price: "0.50" },
  ],
  usage: { products: 2 },
};

const noExtraDependants: ExtraListDependants = { products: [] };
const noOptionDependants: OptionListDependants = { products: [] };

function api(overrides: Partial<DashboardApi> = {}) {
  return {
    listOptionLists: vi.fn().mockResolvedValue([optionList]),
    listExtraLists: vi.fn().mockResolvedValue([extraList]),
    listMenus: vi.fn().mockResolvedValue(menus),
    listProducts: vi.fn().mockResolvedValue(products),
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "en"] }),
    createOptionList: vi.fn().mockResolvedValue(optionList),
    updateOptionList: vi.fn().mockResolvedValue(optionList),
    deleteOptionList: vi.fn().mockResolvedValue(undefined),
    getOptionListDependants: vi.fn().mockResolvedValue(noOptionDependants),
    createExtraList: vi.fn().mockResolvedValue(extraList),
    updateExtraList: vi.fn().mockResolvedValue(extraList),
    disableModifierList: vi.fn().mockResolvedValue(undefined),
    deleteExtraList: vi.fn().mockResolvedValue(undefined),
    getExtraListDependants: vi.fn().mockResolvedValue(noExtraDependants),
    ...overrides,
  } as unknown as DashboardApi;
}

async function mount(
  client = api(),
  kind: "extras" | "options" = location.pathname.split("/")[1] === "options" ? "options" : "extras",
) {
  if (location.pathname.split("/")[1] !== kind) history.replaceState(null, "", `/${kind}`);
  const { el } = await mountWidget<ModifiersScreen>("dashboard-modifiers-screen", {
    api: client,
    kind,
  });
  const testId = kind === "extras" ? "extra-lists" : "option-lists";
  await vi.waitFor(() => expect(table(el, testId)?.loading).toBe(false));
  return el;
}

/** Sizes the window for one test: the table draws its columns at 1280 px and phone rows at 390 px. */
async function atWidth(width: number): Promise<void> {
  const viewport: [number, number] = [window.innerWidth, window.innerHeight];
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(width, 844);
}

type Table = HTMLElement & {
  rows: unknown[];
  columns: {
    key: string;
    label: string;
    searchValue?: (row: never) => string;
    sortValue?: (row: never) => unknown;
    filter?: unknown;
  }[];
  searchable: boolean;
  loading: boolean;
  searchLabel: string;
  noMatchesMessage: string;
  filterSearchPlaceholder: string;
  filterNoResultsLabel: string;
  emptyMessage: string;
  viewKey: string;
  sortKey: string;
  sortDirection: string;
  updateComplete: Promise<unknown>;
  shadowRoot: ShadowRoot;
};

function table(el: ModifiersScreen, testId: string): Table {
  return el.shadowRoot!.querySelector(`[data-test="${testId}"]`) as unknown as Table;
}

async function clickInTable(el: ModifiersScreen, testId: string, control: string): Promise<void> {
  const found = table(el, testId);
  await found.updateComplete;
  found.shadowRoot.querySelector<HTMLElement>(`[data-test="${control}"]`)!.click();
  await el.updateComplete;
}

function optionForm(el: ModifiersScreen): OptionListForm {
  return el.shadowRoot!.querySelector<OptionListForm>("dashboard-option-list-form")!;
}
function extraForm(el: ModifiersScreen): ExtraListForm {
  return el.shadowRoot!.querySelector<ExtraListForm>("dashboard-extra-list-form")!;
}

function deleteDialog(el: ModifiersScreen) {
  return el.shadowRoot!.querySelector("wt-delete-dialog")!;
}
function deleteButton(el: ModifiersScreen, name: "confirm" | "cancel" | "retry" | "secondary") {
  return deleteDialog(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    name === "retry" ? "[data-first-read-retry]" : `[data-test="delete-${name}"]`,
  );
}
/**
 * Counts the table's row opens. The screen's next render puts its own handler back, so read the
 * count right after the click.
 */
function countRowOpens(found: Table) {
  const target = found as unknown as { rowClick: (...args: unknown[]) => void };
  const opens = vi.fn(target.rowClick);
  target.rowClick = opens;
  return opens;
}

function detailModal(el: ModifiersScreen) {
  return el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>(
    'wt-modal[data-test="detail-modal"]',
  )!;
}
const usageMessage = (el: ModifiersScreen) =>
  detailModal(el).querySelector('[data-test="usage-error"] [role="alert"]')?.textContent?.trim();
const usageRetry = (el: ModifiersScreen) =>
  detailModal(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-first-read-retry]")!;
function confirmDelete(el: ModifiersScreen) {
  return deleteButton(el, "confirm")!;
}

/** The message a list form shows about a failed Save. */
async function bottomOf(form: OptionListForm | ExtraListForm) {
  await form.updateComplete;
  const actions = form.shadowRoot!.querySelector("wt-form-actions")!;
  return (await formMessageOf(actions))?.textContent?.trim() ?? "";
}

// ---------------------------------------------------------------------------
// The two pages

it("links to the guide from the Extras help bubble", async () => {
  setLocale("en-GB");
  setHelpMode(true);
  onTestFinished(() => setHelpMode(false));
  await mount();

  await page.getByRole("button", { name: "About extras" }).click();
  const link = page.getByRole("link", { name: "Read more in the guide" });
  await expect.element(link).toHaveAttribute("href", "/help/en/modifiers#kinds");
});

it("reads Options and content languages without loading Extras or products", async () => {
  history.replaceState(null, "", "/options");
  const client = api();
  const { el } = await mountWidget<ModifiersScreen>("dashboard-modifiers-screen", {
    api: client,
    kind: "options",
  });
  await vi.waitFor(() => expect(table(el, "option-lists")?.rows).toEqual([optionList]));
  expect(client.getContentLanguages).toHaveBeenCalledOnce();
  expect(client.listExtraLists).not.toHaveBeenCalled();
  expect(client.listProducts).not.toHaveBeenCalled();
});

it("keeps the Spanish Options heading and Add button visible at 310 px", async () => {
  setLocale("es-ES");
  const viewport: [number, number] = [window.innerWidth, window.innerHeight];
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(310, 800);
  history.replaceState(null, "", "/options");
  const { el } = await mountWidget<ModifiersScreen>("dashboard-modifiers-screen", {
    api: api(),
    kind: "options",
  });
  const heading = el.shadowRoot!.querySelector("h1")!;
  expect(heading.textContent).toBe("Opciones");
  const addButton = () => el.shadowRoot!.querySelector('[data-test="add-option-list"]');
  await vi.waitFor(() => expect(addButton()).not.toBeNull());
  const add = addButton()!;
  expect(add.textContent?.trim()).toBe("Añadir lista de opciones");
  const bounds = el.getBoundingClientRect();
  for (const item of [heading, add]) {
    expect(item.checkVisibility()).toBe(true);
    expect(item.getBoundingClientRect().right).toBeLessThanOrEqual(bounds.right);
  }
});

describe("a path naming one list", () => {
  it("opens the options list the path names in its editor, on the Options page", async () => {
    history.replaceState(null, "", "/options/list/o1");
    const el = await mount();
    await vi.waitFor(() => expect(optionForm(el).open).toBe(true));
    expect(optionForm(el).value).toEqual(optionList);
    expect(extraForm(el).open).toBe(false);
  });

  it("opens an unavailable saved option from its address and Cancel returns to the list row", async () => {
    history.replaceState(null, "", "/options/list/o1/edit-option/l2");
    const unavailable = { ...optionList.labels[1]!, available: false };
    const el = await mount(
      api({
        listOptionLists: async () => [
          { ...optionList, labels: [optionList.labels[0]!, unavailable] },
        ],
      }),
    );
    const root = optionForm(el).shadowRoot!;
    const child = root.querySelector("dashboard-option-label-form")!;
    await expect.poll(() => child.open).toBe(true);
    expect(child.value?.id).toBe("l2");
    expect(child.value?.available).toBe(false);
    child.shadowRoot!.querySelector<HTMLElement>('[data-test="cancel"]')!.click();
    await expect.poll(() => child.open).toBe(false);
    expect(location.pathname).toBe("/options/list/o1");
    await expect
      .poll(() => root.activeElement)
      .toBe(root.querySelector('[data-test="open-label-1"]'));
  });

  it("clears a missing option and keeps its notice inside the list", async () => {
    setLocale("en-GB");
    history.replaceState(null, "", "/options/list/o1/edit-option/gone");
    const el = await mount();
    const form = optionForm(el);
    await expect.poll(() => location.pathname).toBe("/options/list/o1");
    expect(form.open).toBe(true);
    expect(form.shadowRoot!.querySelector("dashboard-option-label-form")?.open).toBe(false);
    const refusal = () =>
      form.shadowRoot!.querySelector('wt-banner[variant="floating-dismissible"]');
    await expect.poll(() => refusal()?.checkVisibility()).toBe(true);
    expect(refusal()).toHaveProperty("message", "This option is no longer available.");
    expect(getComputedStyle(refusal()!).position).toBe("absolute");
    await userEvent.click(refusal()!.shadowRoot!.querySelector("wt-icon-button")!);
    await expect.poll(refusal).toBeNull();
    expect(form.open).toBe(true);
  });

  it("returns quietly to the list when Forward names an option removed from the draft", async () => {
    history.replaceState(null, "", "/options/list/o1");
    const el = await mount();
    const form = optionForm(el);
    await expect.poll(() => form.value?.id).toBe("o1");
    const root = form.shadowRoot!;
    const child = root.querySelector("dashboard-option-label-form")!;
    root.querySelector<HTMLElement>('[data-test="open-label-1"]')!.click();
    await expect.poll(() => location.pathname).toBe("/options/list/o1/edit-option/l2");
    expect(child.open).toBe(true);
    history.back();
    await expect.poll(() => child.open).toBe(false);
    root.querySelector<HTMLElement>('[data-test="remove-label-1"]')!.click();
    await expect.poll(() => root.querySelector('[data-label="l2"]')).toBeNull();
    const accepted: string[] = [];
    const record = () => accepted.push(location.pathname);
    window.addEventListener("popstate", record);
    onTestFinished(() => window.removeEventListener("popstate", record));
    history.forward();
    await expect.poll(() => accepted).toHaveLength(2);
    expect(location.pathname).toBe("/options/list/o1");
    expect(child.open).toBe(false);
    expect(root.querySelector('wt-banner[variant="floating-dismissible"]')).toBeNull();
    expect(root.querySelector('[data-label="l2"]')).toBeNull();
  });

  it("drops the former option address when switching standalone lists", async () => {
    history.replaceState(null, "", "/options/list/o1/edit-option/l2");
    const second = { ...optionList, id: "o2", name: "Temperature" };
    const el = await mount(api({ listOptionLists: async () => [optionList, second] }));
    const form = optionForm(el);
    const child = form.shadowRoot!.querySelector("dashboard-option-label-form")!;
    await expect.poll(() => child.open).toBe(true);
    expect(child.value?.id).toBe("l2");
    const rows = table(el, "option-lists");
    rows.shadowRoot.querySelector<HTMLElement>('tr[data-row-key="o2"] .row-activate')!.click();
    await expect.poll(() => form.value?.id).toBe("o2");
    expect(location.pathname).toBe("/options/list/o2");
    expect(form.shadowRoot!.querySelector("dashboard-option-label-form")?.open).toBe(false);
  });

  it("opens the extras list the path names in its editor", async () => {
    history.replaceState(null, "", "/extras/list/e1");
    const el = await mount();
    await vi.waitFor(() => expect(extraForm(el).open).toBe(true));
    expect(extraForm(el).value).toEqual(extraList);
    expect(optionForm(el).open).toBe(false);
  });

  it.each(["", "/view/used-by"])(
    "opens nothing for a list it does not hold (%s), and drops it from the path without a history entry",
    async (suffix) => {
      setLocale("en-GB");
      history.replaceState(null, "", "/options/list/gone" + suffix);
      const push = vi.spyOn(history, "pushState");
      onTestFinished(() => push.mockRestore());
      const el = await mount();
      await vi.waitFor(() => expect(location.pathname).toBe("/options"));
      expect(optionForm(el).open).toBe(false);
      expect(push).not.toHaveBeenCalled();
      const banner = table(el, "option-lists").querySelector('[slot="row-refusal"] wt-banner') as
        HTMLElementTagNameMap["wt-banner"] | null;
      expect(banner?.message).toBe("This options list is no longer available.");
      const notice = page.getByText("This options list is no longer available.", { exact: true });
      await expect.element(notice).toBeVisible();
      await page.getByRole("button", { name: "Add options list", exact: true }).click();
      expect(notice.query()).toBeNull();
    },
  );

  it("drops the list from the path, without a history entry, when its editor closes", async () => {
    history.replaceState(null, "", "/options/list/o1");
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    const el = await mount();
    await vi.waitFor(() => expect(optionForm(el).open).toBe(true));
    optionForm(el).dispatchEvent(new CustomEvent("wt-cancel", { bubbles: true, composed: true }));
    await el.updateComplete;
    expect(optionForm(el).open).toBe(false);
    expect(location.pathname).toBe("/options");
    expect(push).not.toHaveBeenCalled();
  });

  it("drops the list from the path once its editor saves", async () => {
    history.replaceState(null, "", "/extras/list/e1");
    const el = await mount();
    await vi.waitFor(() => expect(extraForm(el).open).toBe(true));
    extraForm(el).dispatchEvent(
      new CustomEvent("wt-submit", {
        detail: { value: { name: "Breads" } },
        bubbles: true,
        composed: true,
      }),
    );
    await vi.waitFor(() => expect(extraForm(el).open).toBe(false));
    expect(location.pathname).toBe("/extras");
  });

  it("opens the editor in one history step, closes on Back and reopens on Forward", async () => {
    history.replaceState(null, "", "/options");
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    const el = await mount();
    const options = table(el, "option-lists");
    await options.updateComplete;
    const row = options.shadowRoot.querySelector<HTMLElement>('tbody tr[data-row-key="o1"]')!;
    await userEvent.click(row.querySelector<HTMLElement>(".row-activate")!, {
      position: { x: 2, y: 2 },
    });
    await el.updateComplete;
    expect(optionForm(el).open).toBe(true);
    expect(location.pathname).toBe("/options/list/o1");
    expect(push).toHaveBeenCalledOnce();
    history.back();
    await vi.waitFor(() => expect(optionForm(el).open).toBe(false));
    expect(location.pathname).toBe("/options");
    history.forward();
    await vi.waitFor(() => expect(optionForm(el).open).toBe(true));
    expect(location.pathname).toBe("/options/list/o1");
  });

  it("keeps the editor and its shown refusal when the address comes back naming the same list", async () => {
    history.replaceState(null, "", "/extras/list/e1");
    const el = await mount(
      api({
        updateExtraList: vi
          .fn()
          .mockRejectedValue({ code: "extras.invalid", params: { field: "name" } }),
      }),
    );
    await vi.waitFor(() => expect(extraForm(el).open).toBe(true));
    extraForm(el).dispatchEvent(
      new CustomEvent("wt-submit", {
        detail: { value: { name: "Breads" } },
        bubbles: true,
        composed: true,
      }),
    );
    const message = codeMessage("extras.invalid");
    await vi.waitFor(() => expect(extraForm(el).fieldErrors.name).toBe(message));
    history.replaceState(null, "", "/profile");
    window.dispatchEvent(new PopStateEvent("popstate"));
    history.replaceState(null, "", "/extras/list/e1");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await el.updateComplete;
    expect(extraForm(el).open).toBe(true);
    expect(extraForm(el).fieldErrors.name).toBe(message);
  });
});

it("lists each kind in its own table", async () => {
  const el = await mount();
  expect(table(el, "extra-lists").rows).toEqual([extraList]);
  expect(table(await mount(api(), "options"), "option-lists").rows).toEqual([optionList]);
});

it("gives each page its own remembered view key and defaults to Name ascending", async () => {
  const el = await mount();
  const extras = table(el, "extra-lists");
  const options = table(await mount(api(), "options"), "option-lists");
  expect(extras.viewKey).toBe("waitron.modifiers.extras.table");
  expect(options.viewKey).toBe("waitron.modifiers.options.table");
  expect(extras.viewKey).not.toBe(options.viewKey);
  for (const found of [extras, options]) {
    expect(found.sortKey).toBe("name");
    expect(found.sortDirection).toBe("ascending");
  }
});

it("makes each page's table searchable with a status filter", async () => {
  for (const [kind, testId] of [
    ["extras", "extra-lists"],
    ["options", "option-lists"],
  ] as const) {
    const found = table(await mount(api(), kind), testId);
    expect(found.searchable).toBe(true);
    expect(found.searchLabel).toBe(t(`${kind}.search`));
    expect(found.columns.find((column) => column.key === "status")?.filter).toBeTruthy();
    expect([found.filterSearchPlaceholder, found.filterNoResultsLabel]).toEqual([
      "Buscar",
      "Sin resultados",
    ]);
  }
});

it("filters an extras list out by its status", async () => {
  const el = await mount(
    api({
      listExtraLists: vi
        .fn()
        .mockResolvedValue([extraList, { ...extraList, id: "e2", name: "Sauces", active: false }]),
    }),
  );
  const extras = table(el, "extra-lists");
  await extras.updateComplete;
  await vi.waitFor(() => expect(extras.shadowRoot.textContent).toContain("Sauces"));
  const filter = extras.shadowRoot.querySelector<HTMLElement>('[name="status-filter"]')!;
  await chooseOption(filter, "active");
  await vi.waitFor(() => expect(extras.shadowRoot.textContent).not.toContain("Sauces"));
  expect(extras.shadowRoot.textContent).toContain("Breads");
});

it("shows each list by its STAFF name, never the customer-facing or kitchen one", async () => {
  const el = await mount();
  const extras = table(el, "extra-lists");
  const options = table(await mount(api(), "options"), "option-lists");
  await extras.updateComplete;
  await options.updateComplete;
  await vi.waitFor(() => expect(extras.shadowRoot.textContent).toContain("Breads"));
  expect(extras.shadowRoot.textContent).not.toContain("Elige tu pan");
  expect(extras.shadowRoot.textContent).not.toContain("BRD");
  await vi.waitFor(() => expect(options.shadowRoot.textContent).toContain("Doneness"));
  expect(options.shadowRoot.textContent).not.toContain("Punto de la carne");
  expect(options.shadowRoot.textContent).not.toContain("DONE");
});

it("lists an options list's labels and an extras list's products by their staff names", async () => {
  const el = await mount();
  const options = table(await mount(api(), "options"), "option-lists");
  await options.updateComplete;
  const labels = options.columns.find((column) => column.key === "labels")!;
  expect(labels.searchValue!(optionList as never)).toBe("Rare, Well done");
  expect(labels.sortValue!(optionList as never)).toBe("Rare, Well done");
  const extras = table(el, "extra-lists");
  await extras.updateComplete;
  const items = extras.columns.find((column) => column.key === "items")!;
  expect(items.searchValue!(extraList as never)).toBe("White bread, Rye bread");
  expect(items.sortValue!(extraList as never)).toBe("White bread, Rye bread");
});

it("shows a saved variant in the extras list's Items column", async () => {
  const slice: Product["variants"][number] = {
    id: "slice",
    name: "Sliced",
    customerName: { en: "Hand-cut bread" },
    kitchenName: "SLICE",
    image: null,
    unitPrice: null,
    courseId: null,
    active: true,
    available: true,
    allergensInherited: true,
    ownTakeawayVatRate: false,
    effective: {
      allergens: null,
      unitPrice: "1.50",
      takeawayVatRate: "10.00",
      categoryId: null,
      courseId: null,
    },
  };
  const saved = { ...extraList, items: [{ ...extraList.items[0]!, productId: slice.id }] };
  const el = await mount(
    api({
      listProducts: vi.fn().mockResolvedValue([product({ variants: [slice] })]),
      listExtraLists: vi.fn().mockResolvedValue([saved]),
    }),
  );
  const extras = table(el, "extra-lists");
  await extras.updateComplete;
  expect(extras.shadowRoot.textContent).toContain("White bread (Sliced)");
});

it.each([
  ["en-GB", "Options"],
  ["es-ES", "Opciones"],
])("heads the options column %s as %s", async (locale, heading) => {
  setLocale(locale as "en-GB" | "es-ES");
  const options = table(await mount(api(), "options"), "option-lists");
  await options.updateComplete;
  expect(options.columns.find((column) => column.key === "labels")?.label).toBe(heading);
});

// ---------------------------------------------------------------------------
// Status and Used by

/** The text the Used by cell shows on the row of the list named `name`. */
async function usedByText(el: ModifiersScreen, testId: string, name: string): Promise<string> {
  const found = table(el, testId);
  await found.updateComplete;
  const row = [...found.shadowRoot.querySelectorAll("tbody tr")].find((each) =>
    each.textContent!.includes(name),
  );
  const index = found.columns.findIndex((column) => column.key === "usedBy");
  return row!.querySelectorAll("td")[index]!.textContent!.trim().replace(/\s+/g, " ");
}

describe("the column chooser", () => {
  it("words a column that is always shown, and the last one shown, in the dashboard's language", async () => {
    const previous = currentLocale();
    onTestFinished(() => setLocale(previous));
    setLocale("es-ES");
    await atWidth(1280);
    const el = await mount();
    const found = table(el, "extra-lists");
    await found.updateComplete;
    const root = found.shadowRoot;
    expect(currentLocale()).toBe("es-ES");
    expect(root.querySelector(".column-state")!.textContent).toBe("Siempre visible");
    const boxes = [...root.querySelectorAll<HTMLInputElement>("input[data-column]")];
    for (const box of boxes.slice(1)) {
      box.click();
      await found.updateComplete;
    }
    expect(root.querySelector(".column-note")!.textContent).toBe("Deja al menos una visible");
  });

  for (const [testId, kind, detail, detailLabel] of [
    ["extra-lists", "extras", "items", "extras.items"],
    ["option-lists", "options", "labels", "options.labels"],
  ] as const) {
    it(`offers every ${kind} column but the name and the actions, and remembers a hidden one`, async () => {
      await atWidth(1280);
      const el = await mount(api(), kind);
      const found = table(el, testId);
      await vi.waitFor(() => expect(found.shadowRoot.querySelector("tbody tr")).not.toBeNull());
      const root = found.shadowRoot;
      expect(root.querySelector(".columns-trigger")!.getAttribute("aria-label")).toBe(
        tableDefaultWords(currentLocale()).customiseColumns,
      );
      const boxes = [...root.querySelectorAll<HTMLInputElement>("input[data-column]")];
      expect(boxes.map((box) => [box.dataset.column, box.checked])).toEqual([
        [detail, true],
        ["usedBy", true],
        ["status", true],
      ]);
      const headerTexts = () =>
        [...root.querySelectorAll("thead th")].map((th) => th.textContent!.trim());
      expect(headerTexts()).toContain(t(detailLabel));
      boxes[0]!.checked = false;
      boxes[0]!.dispatchEvent(new Event("change"));
      await found.updateComplete;
      expect(headerTexts()).not.toContain(t(detailLabel));
      expect(JSON.parse(localStorage.getItem(`waitron.modifiers.${kind}.table:columns`)!)).toEqual({
        [detail]: false,
      });
    });
  }
});

describe("in English", () => {
  beforeEach(() => setLocale("en"));
  afterEach(() => setLocale("es-ES"));

  it("shows each list's status as Active or Disabled, and filters by the same two words", async () => {
    expect([t("extras.active"), t("extras.disabled")]).toEqual(["Active", "Disabled"]);
    expect([t("options.active"), t("options.disabled")]).toEqual(["Active", "Disabled"]);
    const el = await mount(
      api({
        listExtraLists: vi
          .fn()
          .mockResolvedValue([
            extraList,
            { ...extraList, id: "e2", name: "Sauces", active: false },
          ]),
      }),
    );
    for (const [testId, kind] of [
      ["extra-lists", "extras"],
      ["option-lists", "options"],
    ] as const) {
      const status = table(kind === "extras" ? el : await mount(api(), kind), testId).columns.find(
        (column) => column.key === "status",
      )!;
      expect(status.filter).toMatchObject({
        options: [
          { value: "active", label: t(`${kind}.active`) },
          { value: "inactive", label: t(`${kind}.disabled`) },
        ],
      });
    }
    const extras = table(el, "extra-lists");
    await vi.waitFor(() => expect(extras.shadowRoot.textContent).toContain("Sauces"));
    const rows = [...extras.shadowRoot.querySelectorAll("tbody tr")].map((row) => row.textContent!);
    expect(rows.find((row) => row.includes("Sauces"))).toContain("Disabled");
    expect(rows.find((row) => row.includes("Sauces"))).not.toContain("Inactive");
    expect(rows.find((row) => row.includes("Breads"))).toContain("Active");
    expect(extras.shadowRoot.textContent).not.toContain("In use");
  });

  it("says how many products carry each list, and Not used at zero", async () => {
    await atWidth(1280);
    const client = api({
      listExtraLists: vi
        .fn()
        .mockResolvedValue([
          extraList,
          { ...extraList, id: "e2", name: "Sauces", usage: { products: 1 } },
          { ...extraList, id: "e3", name: "Toppings", usage: { products: 0 } },
          { ...extraList, id: "e4", name: "Dips", usage: { products: 0 } },
        ]),
      listOptionLists: vi
        .fn()
        .mockResolvedValue([
          optionList,
          { ...optionList, id: "o2", name: "Milk", usage: { products: 1 } },
          { ...optionList, id: "o3", name: "Size", usage: { products: 0 } },
        ]),
    });
    const el = await mount(client);
    const options = await mount(client, "options");
    await vi.waitFor(() =>
      expect(table(el, "extra-lists").shadowRoot.textContent).toContain("Toppings"),
    );
    expect(await usedByText(el, "extra-lists", "Breads")).toBe("2 products");
    expect(await usedByText(el, "extra-lists", "Sauces")).toBe("1 product");
    expect(await usedByText(el, "extra-lists", "Toppings")).toBe("Not used");
    expect(await usedByText(el, "extra-lists", "Dips")).toBe("Not used");
    expect(await usedByText(options, "option-lists", "Doneness")).toBe("2 products");
    expect(await usedByText(options, "option-lists", "Milk")).toBe("1 product");
    expect(await usedByText(options, "option-lists", "Size")).toBe("Not used");
    // Nothing to list, so nothing to open.
    expect(
      table(el, "extra-lists").shadowRoot.querySelector('[data-test="used-by-extra-e4"]'),
    ).toBeNull();
    expect(
      table(options, "option-lists").shadowRoot.querySelector('[data-test="used-by-option-o3"]'),
    ).toBeNull();
  });

  it("sorts the Used by column by what it counts, and does not search it", async () => {
    const el = await mount();
    const extras = table(el, "extra-lists").columns.find((column) => column.key === "usedBy")!;
    const options = table(await mount(api(), "options"), "option-lists").columns.find(
      (column) => column.key === "usedBy",
    )!;
    expect(extras.label).toBe(t("modifiers.used_by"));

    expect(extras.sortValue!(extraList as never)).toBe(2);
    expect(extras.sortValue!({ ...extraList, usage: { products: 1 } } as never)).toBe(1);
    expect(options.sortValue!(optionList as never)).toBe(2);
    expect(extras.searchValue).toBeUndefined();
    expect(options.searchValue).toBeUndefined();
  });

  it("shows the list's name as plain text and opens Used by from the count", async () => {
    const el = await mount();
    const extras = table(el, "extra-lists");
    await vi.waitFor(() => expect(extras.shadowRoot.textContent).toContain("Breads"));
    const name = extras.columns.find((column) => column.key === "name")!;
    expect((name as unknown as { cell: (row: unknown) => unknown }).cell(extraList)).toBe("Breads");
    expect(extras.shadowRoot.querySelector('[data-test="open-extra-e1"]')).toBeNull();
    const count = extras.shadowRoot.querySelector<HTMLElement>('[data-test="used-by-extra-e1"]')!;
    expect(count.localName).toBe("a");
    expect(count.getAttribute("href")).toBe("/extras/list/e1/view/used-by");
    expect(count.textContent!.trim()).toBe("2 products");
    count.click();
    await el.updateComplete;
    expect(detailModal(el).open).toBe(true);
    expect(detailModal(el).heading).toBe("Where Breads is used");
  });

  // Two lists used by the same number of things would otherwise read the same to a screen reader.
  it("names each count link after its own list, keeping the count as its visible text", async () => {
    const el = await mount(
      api({
        listExtraLists: vi
          .fn()
          .mockResolvedValue([extraList, { ...extraList, id: "e2", name: "Sauces" }]),
      }),
    );
    const extras = table(el, "extra-lists");
    await vi.waitFor(() =>
      expect(extras.shadowRoot.querySelector('[data-test="used-by-extra-e2"]')).not.toBeNull(),
    );
    const named = (id: string) => {
      const count = extras.shadowRoot.querySelector(`[data-test="used-by-extra-${id}"]`)!;
      return {
        name: count.getAttribute("aria-label"),
        text: count.textContent!.trim(),
      };
    };
    expect(named("e1")).toEqual({
      name: "Where Breads is used: 2 products",
      text: "2 products",
    });
    expect(named("e2")).toEqual({
      name: "Where Sauces is used: 2 products",
      text: "2 products",
    });
  });

  // A class rule in the screen would reach nothing: the cell renders inside the table's shadow root.
  it("draws the count like a link", async () => {
    await atWidth(1280);
    const el = await mount();
    const extras = table(el, "extra-lists");
    await vi.waitFor(() =>
      expect(extras.shadowRoot.querySelector('[data-test="used-by-extra-e1"]')).not.toBeNull(),
    );
    const link = extras.shadowRoot.querySelector('[data-test="used-by-extra-e1"]')!;
    const style = getComputedStyle(link);
    const box = link.getBoundingClientRect();
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(style.textDecorationLine).toBe("underline");
    expect(style.fontWeight).toBe("400");
    // No inline padding, so the count starts where the column's header and "Not used" start.
    expect([style.paddingLeft, style.paddingRight]).toEqual(["0px", "0px"]);
  });

  it("keeps its product count aligned at phone width", async () => {
    const [width, height] = [window.innerWidth, window.innerHeight];
    const el = await mount();
    try {
      await page.viewport(390, 844);
      const extras = table(el, "extra-lists");
      await vi.waitFor(() =>
        expect(extras.shadowRoot.querySelector('[data-test="used-by-extra-e1"]')).not.toBeNull(),
      );
      const button = extras.shadowRoot.querySelector('[data-test="used-by-extra-e1"]')!;
      expect(getComputedStyle(button).textAlign).toBe("start");
      expect(
        extras.shadowRoot.querySelector('[data-test="used-by-extra-e1"]')!.textContent!.trim(),
      ).toBe("2 products");
    } finally {
      await page.viewport(width, height);
    }
  });

  it.each([
    ["extras", "product_modifiers", "extra-lists", "listExtraLists", "3 products"],
    ["options", "product_modifiers", "option-lists", "listOptionLists", "3 products"],
  ] as const)(
    "refreshes the %s Used by count when only %s changes",
    async (kind, type, testId, read, expected) => {
      await atWidth(1280);
      const background = api({
        listExtraLists: vi.fn().mockResolvedValue([{ ...extraList, usage: { products: 3 } }]),
        listOptionLists: vi.fn().mockResolvedValue([{ ...optionList, usage: { products: 3 } }]),
      });
      const liveData = new LiveData();
      const el = await mount(api({ background, liveData }), kind);
      const name = testId === "extra-lists" ? "Breads" : "Doneness";
      await vi.waitFor(async () =>
        expect(await usedByText(el, testId, name)).toMatch(/^2 products/),
      );
      liveData.invalidate([{ type: String(type), id: "changed-elsewhere" }]);
      await vi.waitFor(() => expect(background[read]).toHaveBeenCalled());
      await vi.waitFor(async () => expect(await usedByText(el, testId, name)).toBe(expected));
    },
  );
});

it("counts in Spanish, with the singular forms", async () => {
  await atWidth(1280);
  expect([t("extras.active"), t("extras.disabled")]).toEqual(["Activa", "Deshabilitada"]);
  expect([t("options.active"), t("options.disabled")]).toEqual(["Activa", "Deshabilitada"]);
  const el = await mount(
    api({
      listExtraLists: vi
        .fn()
        .mockResolvedValue([
          extraList,
          { ...extraList, id: "e2", name: "Sauces", usage: { products: 1 } },
          { ...extraList, id: "e3", name: "Dips", usage: { products: 0 } },
        ]),
    }),
  );
  await vi.waitFor(() => expect(table(el, "extra-lists").shadowRoot.textContent).toContain("Dips"));
  expect(await usedByText(el, "extra-lists", "Breads")).toBe("2 productos");
  expect(await usedByText(el, "extra-lists", "Sauces")).toBe("1 producto");
  expect(await usedByText(el, "extra-lists", "Dips")).toBe("Sin usar");
  // "Usado en Breads" would read as used inside the list; the popup asks where the list is used.
  expect(t("modifiers.used_by")).toBe("Usado en");
  await clickInTable(el, "extra-lists", "used-by-extra-e1");
  expect(detailModal(el).heading).toBe("Dónde se usa Breads");
  const count = table(el, "extra-lists").shadowRoot.querySelector(
    '[data-test="used-by-extra-e1"]',
  )!;
  expect(count.getAttribute("aria-label")).toBe("Dónde se usa Breads: 2 productos");
});

// ---------------------------------------------------------------------------
// Add and Edit

it("opens an options editor from its row and Used by's blank space, while its count opens only the products popup", async () => {
  await atWidth(1280);
  const el = await mount(api(), "options");
  const options = table(el, "option-lists");
  await options.updateComplete;
  const row = options.shadowRoot.querySelector<HTMLElement>('tbody tr[data-row-key="o1"]')!;
  await userEvent.click(row.querySelector<HTMLElement>(".row-activate")!, {
    position: { x: 2, y: 2 },
  });
  await el.updateComplete;
  expect(optionForm(el).open).toBe(true);
  expect(optionForm(el).value).toEqual(optionList);
  optionForm(el).dispatchEvent(new CustomEvent("wt-cancel", { bubbles: true, composed: true }));
  await vi.waitFor(() => expect(optionForm(el).open).toBe(false));
  await afterDialogCloses(el);

  const usedBy = row.querySelector<HTMLElement>("td:nth-child(3)")!;
  const opens = countRowOpens(options);
  await clickRowBlank(usedBy);
  expect(opens).toHaveBeenCalledOnce();
  await el.updateComplete;
  expect(optionForm(el).open).toBe(true);
  expect(optionForm(el).value).toEqual(optionList);
  expect(detailModal(el).open).toBe(false);
  optionForm(el).dispatchEvent(new CustomEvent("wt-cancel", { bubbles: true, composed: true }));
  await vi.waitFor(() => expect(optionForm(el).open).toBe(false));
  await afterDialogCloses(el);

  const count = countRowOpens(options);
  await userEvent.click(usedBy.querySelector<HTMLElement>('[data-test="used-by-option-o1"]')!);
  expect(count).not.toHaveBeenCalled();
  await el.updateComplete;
  expect(detailModal(el).open).toBe(true);
  expect(optionForm(el).open).toBe(false);
});

it("opens an unused options list's editor once from a click on its Used by cell", async () => {
  await atWidth(1280);
  const el = await mount(
    api({
      listOptionLists: vi.fn().mockResolvedValue([{ ...optionList, usage: { products: 0 } }]),
    }),
    "options",
  );
  const options = table(el, "option-lists");
  await options.updateComplete;
  const usedBy = options.shadowRoot.querySelector<HTMLElement>(
    'tbody tr[data-row-key="o1"] td:nth-child(3)',
  )!;
  expect(usedBy.textContent?.trim()).toBe(t("modifiers.not_used"));
  const opens = countRowOpens(options);
  await clickRowBlank(usedBy);
  expect(opens).toHaveBeenCalledOnce();
  await el.updateComplete;
  expect(optionForm(el).open).toBe(true);
  expect(optionForm(el).value).toEqual({ ...optionList, usage: { products: 0 } });
});

it("opens an extras editor from its row and Used by's blank space, while its count opens only the products popup", async () => {
  await atWidth(1280);
  const el = await mount();
  const extras = table(el, "extra-lists");
  await extras.updateComplete;
  const row = extras.shadowRoot.querySelector<HTMLElement>('tbody tr[data-row-key="e1"]')!;
  await userEvent.click(row.querySelector<HTMLElement>(".row-activate")!, {
    position: { x: 2, y: 2 },
  });
  await el.updateComplete;
  expect(extraForm(el).open).toBe(true);
  expect(extraForm(el).value).toEqual(extraList);
  extraForm(el).dispatchEvent(new CustomEvent("wt-cancel", { bubbles: true, composed: true }));
  await vi.waitFor(() => expect(extraForm(el).open).toBe(false));
  await afterDialogCloses(el);

  // A real pointer press at the items cell's middle; `force` skips Playwright's check that the cell
  // itself is topmost, so the browser's own hit test decides what the press reaches.
  await userEvent.click(row.querySelector<HTMLElement>("td:nth-child(2)")!, { force: true });
  await el.updateComplete;
  expect(extraForm(el).open).toBe(true);
  expect(extraForm(el).value).toEqual(extraList);
  extraForm(el).dispatchEvent(new CustomEvent("wt-cancel", { bubbles: true, composed: true }));
  await vi.waitFor(() => expect(extraForm(el).open).toBe(false));
  await afterDialogCloses(el);

  const usedBy = row.querySelector<HTMLElement>("td:nth-child(3)")!;
  const opens = countRowOpens(extras);
  await clickRowBlank(usedBy);
  expect(opens).toHaveBeenCalledOnce();
  await el.updateComplete;
  expect(extraForm(el).open).toBe(true);
  expect(extraForm(el).value).toEqual(extraList);
  expect(detailModal(el).open).toBe(false);
  extraForm(el).dispatchEvent(new CustomEvent("wt-cancel", { bubbles: true, composed: true }));
  await vi.waitFor(() => expect(extraForm(el).open).toBe(false));
  await afterDialogCloses(el);

  const count = countRowOpens(extras);
  await userEvent.click(usedBy.querySelector<HTMLElement>('[data-test="used-by-extra-e1"]')!);
  expect(count).not.toHaveBeenCalled();
  await el.updateComplete;
  expect(detailModal(el).open).toBe(true);
  expect(extraForm(el).open).toBe(false);
});

it("opens an unused extras list's editor once from a click on its Used by cell", async () => {
  await atWidth(1280);
  const el = await mount(
    api({
      listExtraLists: vi.fn().mockResolvedValue([{ ...extraList, usage: { products: 0 } }]),
    }),
  );
  const extras = table(el, "extra-lists");
  await extras.updateComplete;
  const usedBy = extras.shadowRoot.querySelector<HTMLElement>(
    'tbody tr[data-row-key="e1"] td:nth-child(3)',
  )!;
  expect(usedBy.textContent?.trim()).toBe(t("modifiers.not_used"));
  const opens = countRowOpens(extras);
  await clickRowBlank(usedBy);
  expect(opens).toHaveBeenCalledOnce();
  await el.updateComplete;
  expect(extraForm(el).open).toBe(true);
  expect(extraForm(el).value).toEqual({ ...extraList, usage: { products: 0 } });
});

describe.each([
  ["extras", "extra-lists", "e1", "extra", extraForm, extraList],
  ["options", "option-lists", "o1", "option", optionForm, optionList],
] as const)("a %s row", (tab, tableId, id, row, formOf, list) => {
  async function rowOf(el: ModifiersScreen): Promise<{ found: Table; row: HTMLElement }> {
    const found = table(el, tableId);
    await found.updateComplete;
    return {
      found,
      row: found.shadowRoot.querySelector<HTMLElement>(`tbody tr[data-row-key="${id}"]`)!,
    };
  }

  it("opens its own editor from a named draggable link", async () => {
    const el = await mount(api(), tab);
    const { row: tr } = await rowOf(el);
    const links = [...tr.querySelectorAll<HTMLAnchorElement>('a[href]:not([aria-hidden="true"])')];
    expect(links.map((link) => [link.pathname, link.getAttribute("aria-label")])).toEqual([
      [`/${tab}/list/${id}`, `${t("action.edit")}: ${list.name}`],
      [`/${tab}/list/${id}/view/used-by`, expect.stringContaining(list.name)],
      [`/${tab}/list/${id}`, null],
    ]);
    expect(links[0]!.draggable).toBe(true);
    await userEvent.click(links[0]!, { position: { x: 8, y: 12 } });
    await el.updateComplete;
    expect(formOf(el).open).toBe(true);
    expect(formOf(el).value).toEqual(list);
  });

  it("hands focus back to its row after its editor is cancelled", async () => {
    const el = await mount(api(), tab);
    const { found, row: tr } = await rowOf(el);
    const activator = tr.querySelector<HTMLElement>(".row-activate")!;
    activator.focus();
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    const form = formOf(el);
    expect(form.open).toBe(true);
    form.dispatchEvent(new CustomEvent("wt-cancel", { detail: {}, bubbles: true, composed: true }));
    await vi.waitFor(() => expect(form.open).toBe(false));
    await vi.waitFor(() => expect(location.pathname).toBe(`/${tab}`));
    await afterDialogCloses(el);
    expect(found.shadowRoot.activeElement).toBe(activator);
  });

  it("keeps its row menu's own actions: the menu and Delete open no editor", async () => {
    const el = await mount(api(), tab);
    const { row: tr } = await rowOf(el);
    const menu = tr.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "wt-row-actions",
    )!;
    await userEvent.click(menu.shadowRoot!.querySelector<HTMLElement>("button")!);
    await menu.updateComplete;
    expect(menu.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
    expect(formOf(el).open).toBe(false);
    await userEvent.click(tr.querySelector<HTMLElement>(`[data-test="delete-${row}-${id}"]`)!);
    await el.updateComplete;
    expect(deleteDialog(el).open).toBe(true);
    expect(formOf(el).open).toBe(false);
  });

  it("Edit list opens the current list once", async () => {
    const el = await mount(api(), tab);
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    await clickInTable(el, tableId, `used-by-${row}-${id}`);
    const host = el.shadowRoot!.querySelector('[data-test="detail-edit"]')!;
    const link = host.shadowRoot!.querySelector("a");
    expect(link?.pathname).toBe(`/${tab}/list/${id}`);
    el.addEventListener(
      "click",
      (event) => {
        expect(event.defaultPrevented).toBe(false);
        event.preventDefault();
      },
      { once: true },
    );
    link!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, metaKey: true }),
    );
    await el.updateComplete;
    expect(detailModal(el).open).toBe(true);
    expect(location.pathname).toBe(`/${tab}/list/${id}/view/used-by`);
    await userEvent.click(link!);
    await el.updateComplete;
    expect(push).toHaveBeenCalledOnce();
    expect(formOf(el).value).toEqual(list);
    expect(formOf(el).open).toBe(true);
    expect(detailModal(el).open).toBe(false);
    expect(location.pathname).toBe(`/${tab}/list/${id}`);
    expect(host.shadowRoot!.querySelector("a[href]")).toBeNull();
    history.back();
    await vi.waitFor(() => expect(location.pathname).toBe(`/${tab}`));
    expect(formOf(el).open).toBe(false);
  });

  it("keeps its row menu's Edit opening the editor once", async () => {
    const el = await mount(api(), tab);
    const { row: tr } = await rowOf(el);
    const menu = tr.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "wt-row-actions",
    )!;
    await userEvent.click(menu.shadowRoot!.querySelector<HTMLElement>("button")!);
    await menu.updateComplete;
    const edit = tr.querySelector<HTMLAnchorElement>(`a[data-test="edit-${row}-${id}"]`);
    expect(edit?.pathname).toBe(`/${tab}/list/${id}`);
    await userEvent.click(edit!);
    await el.updateComplete;
    expect(formOf(el).open).toBe(true);
    expect(formOf(el).value).toEqual(list);
    expect(deleteDialog(el).open).toBe(false);
    expect(location.pathname).toBe(`/${tab}/list/${id}`);
  });
});

it("marks both Extras and Options Delete as dangerous", async () => {
  const el = await mount();
  const extras = table(el, "extra-lists");
  await extras.updateComplete;
  expect(
    extras.shadowRoot.querySelector<HTMLElementTagNameMap["wt-button"]>(
      '[data-test="delete-extra-e1"]',
    )!.variant,
  ).toBe("danger");
  const options = table(await mount(api(), "options"), "option-lists");
  await options.updateComplete;
  expect(
    options.shadowRoot
      .querySelector<HTMLElement>('[data-test="delete-option-o1"]')
      ?.getAttribute("variant"),
  ).toBe("danger");
});

it("opens the extras form from the Extras page's Add button", async () => {
  const el = await mount();
  const button = el.shadowRoot!.querySelector<HTMLElement>('[data-test="add-extra-list"]')!;
  expect(button.textContent).toContain(t("extras.add"));
  button.click();
  await el.updateComplete;
  expect(extraForm(el).open).toBe(true);
  expect(extraForm(el).value).toBeNull();
  expect(optionForm(el).open).toBe(false);
});

it("opens the options form from the Options page's Add button", async () => {
  const el = await mount(api(), "options");
  const button = el.shadowRoot!.querySelector<HTMLElement>('[data-test="add-option-list"]')!;
  expect(button.textContent).toContain(t("options.add"));
  button.click();
  await el.updateComplete;
  expect(optionForm(el).open).toBe(true);
  expect(optionForm(el).value).toBeNull();
  expect(extraForm(el).open).toBe(false);
});

it("offers one Extras Add button when the table is empty", async () => {
  const el = await mount(api({ listExtraLists: vi.fn().mockResolvedValue([]) }));
  expect(el.shadowRoot!.querySelectorAll('[data-test="add-extra-list"]')).toHaveLength(1);
  const button = el.shadowRoot!.querySelector<HTMLElement>(
    '.heading [data-test="add-extra-list"]',
  )!;
  expect(button.textContent!.trim()).toBe(t("extras.add"));
  button.click();
  await el.updateComplete;
  expect(extraForm(el).open).toBe(true);
  expect(extraForm(el).value).toBeNull();
  expect(optionForm(el).open).toBe(false);
});

it("offers one Options Add button when the table is empty", async () => {
  const el = await mount(api({ listOptionLists: vi.fn().mockResolvedValue([]) }), "options");
  expect(el.shadowRoot!.querySelectorAll('[data-test="add-option-list"]')).toHaveLength(1);
  const button = el.shadowRoot!.querySelector<HTMLElement>(
    '.heading [data-test="add-option-list"]',
  )!;
  expect(button.textContent!.trim()).toBe(t("options.add"));
  button.click();
  await el.updateComplete;
  expect(optionForm(el).open).toBe(true);
  expect(optionForm(el).value).toBeNull();
  expect(extraForm(el).open).toBe(false);
});

it("draws no Add button in a modifier table that has lists", async () => {
  for (const [kind, id] of [
    ["extras", "extra-lists"],
    ["options", "option-lists"],
  ] as const) {
    const el = await mount(api(), kind);
    expect(table(el, id).querySelector("[slot=empty-action]")).toBeNull();
  }
});

it("opens a row's own list in the matching editor", async () => {
  const el = await mount();
  await clickInTable(el, "extra-lists", "edit-extra-e1");
  expect(extraForm(el).open).toBe(true);
  expect(extraForm(el).value).toEqual(extraList);
  const options = await mount(api(), "options");
  await clickInTable(options, "option-lists", "edit-option-o1");
  expect(optionForm(options).open).toBe(true);
  expect(optionForm(options).value).toEqual(optionList);
});

it("hands the extras form the products the screen loaded", async () => {
  const client = api();
  const el = await mount(client);
  expect(client.listProducts).toHaveBeenCalledWith();
  expect(extraForm(el).products).toEqual(products);
});

it("hands both forms the venue's content languages", async () => {
  const el = await mount();
  expect(extraForm(el).languages).toEqual({ defaultLanguage: "es", languages: ["es", "en"] });
  expect(optionForm(el).languages).toEqual({ defaultLanguage: "es", languages: ["es", "en"] });
});

// ---------------------------------------------------------------------------
// Saving

async function newExtraProduct(form: ExtraListForm): Promise<void> {
  const picker = form.shadowRoot!.querySelector<WtCombobox>('[name="add-product"]')!;
  await picker.updateComplete;
  await userEvent.click(page.getByRole("combobox", { name: t("extras.product") }));
  await expect.element(page.getByRole("option", { name: t("extras.new_product") })).toBeVisible();
  await userEvent.click(page.getByRole("option", { name: t("extras.new_product") }));
}

async function openExtraProductEditor(screen: ModifiersScreen) {
  await newExtraProduct(extraForm(screen));
  const editor = () =>
    extraForm(screen).shadowRoot!.querySelector<ProductEditor>("dashboard-product-editor");
  await vi.waitFor(() => expect(editor()?.open).toBe(true));
  return editor()!;
}

async function fillExtraDraftField(form: HTMLElement, name: string, value: string) {
  const field = form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    `[name="${name}"]`,
  )!;
  await field.updateComplete;
  await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), value);
}

function saveExtraDraft(form: HTMLElement) {
  form.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]')!.click();
}

function extraProductApi(overrides: Partial<DashboardApi> = {}) {
  return api({
    listCategories: vi.fn().mockResolvedValue([]),
    getMenuSettings: vi.fn().mockResolvedValue({ defaultColor: null }),
    listUnits: vi.fn().mockResolvedValue([]),
    listCourses: vi.fn().mockResolvedValue([]),
    ...overrides,
  });
}

class ModifiersLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;

  override render() {
    return html`<dashboard-modifiers-screen .api=${this.api}></dashboard-modifiers-screen>
      ${this.leave.render({
        heading: t("unsaved.heading"),
        message: t("unsaved.message"),
        keepLabel: t("unsaved.keep"),
        discardLabel: t("unsaved.discard"),
      })}`;
  }
}
customElements.define("modifiers-leave-app", ModifiersLeaveApp);

async function mountExtrasWithLeaveGuard(client = extraProductApi()) {
  setLocale("en-GB");
  const { el: app } = await mountWidget<ModifiersLeaveApp>("modifiers-leave-app", {
    api: client,
  });
  const guard = new NavigationGuard(window, {
    isDirty: () => app.leave.coordinator.isDirty(),
    request: (proceed, signal) =>
      app.leave.coordinator.request({ scopes: "all", reason: "navigation", proceed, signal }),
  });
  onTestFinished(() => guard.dispose());
  const el = app.shadowRoot!.querySelector("dashboard-modifiers-screen")!;
  await vi.waitFor(() => expect(table(el, "extra-lists")?.loading).toBe(false));
  return el;
}

async function mountGuardedExtras(client = extraProductApi()) {
  const el = await mountExtrasWithLeaveGuard(client);
  await clickInTable(el, "extra-lists", "edit-extra-e1");
  await fillExtraDraftField(extraForm(el), "name", "Draft list name");
  return el;
}

it("keeps the Extras library in view when cancelling an editor opened from a copied address", async () => {
  history.replaceState(null, "", "/profile");
  history.pushState(null, "", "/extras/list/e1");
  const el = await mountExtrasWithLeaveGuard();
  expect(extraForm(el).open).toBe(true);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await vi.waitFor(() => expect(extraForm(el).open).toBe(false));
  expect(location.pathname).toBe("/extras");
});

it("keeps dirty Extras drafts on Stay and closes both editors when Back is accepted", async () => {
  const el = await mountGuardedExtras();
  expect(location.pathname).toBe("/extras/list/e1");
  const product = await openExtraProductEditor(el);
  await fillExtraDraftField(product, "name", "Draft product name");
  const prompt = page.getByRole("dialog", { name: t("unsaved.heading") });

  history.back();
  await expect.element(prompt).toBeVisible();
  await page.getByRole("button", { name: t("unsaved.keep"), exact: true }).click();
  await expect.element(prompt).not.toBeInTheDocument();
  expect(location.pathname).toBe("/extras/list/e1");
  expect(extraForm(el).open).toBe(true);
  expect(product.open).toBe(true);

  history.back();
  await expect.element(prompt).toBeVisible();
  await page.getByRole("button", { name: t("unsaved.discard"), exact: true }).click();
  await vi.waitFor(() => expect(extraForm(el).open).toBe(false));
  expect(location.pathname).toBe("/extras");
  expect(product.isConnected).toBe(false);
});

it("discards a dirty Extras draft and returns to the list on explicit Cancel", async () => {
  const el = await mountGuardedExtras();
  expect(location.pathname).toBe("/extras/list/e1");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await vi.waitFor(() => expect(location.pathname).toBe("/extras"));
  expect(extraForm(el).open).toBe(false);
  expect(page.getByRole("dialog", { name: t("unsaved.heading") }).query()).toBeNull();
  history.forward();
  await vi.waitFor(() => expect(extraForm(el).open).toBe(true));
  expect(location.pathname).toBe("/extras/list/e1");
  expect(extraForm(el).value?.name).toBe("Breads");
});

it.each(["succeeds", "fails"] as const)(
  "keeps the next Extras editor open when an earlier Save %s after Back",
  async (outcome) => {
    const secondList = { ...extraList, id: "e2", name: "Toppings" };
    let finishSave!: () => void;
    const heldSave = new Promise<ExtraListRow>((resolve, reject) => {
      finishSave = () => {
        if (outcome === "succeeds") resolve(extraList);
        else reject({ code: "extras.invalid", params: { field: "name" } });
      };
    });
    const client = extraProductApi({
      listExtraLists: vi.fn().mockResolvedValue([extraList, secondList]),
      updateExtraList: vi.fn().mockReturnValue(heldSave),
    });
    const el = await mountGuardedExtras(client);
    submitFrom(extraForm(el), extraList);
    await vi.waitFor(() => expect(client.updateExtraList).toHaveBeenCalledOnce());

    history.back();
    await page.getByRole("button", { name: t("unsaved.discard"), exact: true }).click();
    await vi.waitFor(() => expect(location.pathname).toBe("/extras"));
    await afterDialogCloses(el);
    await clickInTable(el, "extra-lists", "edit-extra-e2");
    expect(extraForm(el).value?.id).toBe("e2");
    finishSave();

    if (outcome === "succeeds")
      await vi.waitFor(() => expect(client.listExtraLists).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(extraForm(el).busy).toBe(false));
    expect(location.pathname).toBe("/extras/list/e2");
    expect(extraForm(el).open).toBe(true);
    expect(extraForm(el).value?.id).toBe("e2");
    expect(extraForm(el).fieldErrors).toEqual({});
  },
);

it("reopens a resaved Extras list with the saved values after a slow Save", async () => {
  const saved = { ...extraList, name: "Draft list name" };
  let finishSave!: (value: ExtraListRow) => void;
  const heldSave = new Promise<ExtraListRow>((resolve) => (finishSave = resolve));
  const client = extraProductApi({
    listExtraLists: vi.fn().mockResolvedValueOnce([extraList]).mockResolvedValue([saved]),
    updateExtraList: vi.fn().mockReturnValue(heldSave),
  });
  const el = await mountGuardedExtras(client);
  submitFrom(extraForm(el), saved);
  await vi.waitFor(() => expect(client.updateExtraList).toHaveBeenCalledOnce());

  history.back();
  await page.getByRole("button", { name: t("unsaved.discard"), exact: true }).click();
  await vi.waitFor(() => expect(location.pathname).toBe("/extras"));
  history.forward();
  await vi.waitFor(() => expect(extraForm(el).open).toBe(true));
  expect(extraForm(el).value?.name).toBe("Breads");
  finishSave(saved);

  await vi.waitFor(() => expect(location.pathname).toBe("/extras"));
  await vi.waitFor(() => expect(table(el, "extra-lists").rows).toEqual([saved]));
  history.forward();
  await vi.waitFor(() => expect(extraForm(el).open).toBe(true));
  expect(extraForm(el).value?.name).toBe("Draft list name");
});

it("adds a newly saved measured product to the existing draft after retrying its read", async () => {
  const viewport = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(390, 700);
  setLocale("es-ES");
  const unit = {
    ...products[0]!.unit!,
    id: "millilitre",
    staffName: "Millilitre",
    staffAbbreviation: "ml",
    measure: true as const,
  };
  const newProduct = product({ id: "new-milk", name: "Oat milk", unit, unitId: unit.id });
  const breads = products.map((bread) => ({ ...bread, unit: null, unitId: null }));
  const client = extraProductApi({
    listUnits: vi.fn().mockResolvedValue([unit]),
    listCourses: vi.fn().mockResolvedValue([{ id: "drinks", name: "Drinks" }]),
    listProducts: vi
      .fn()
      .mockResolvedValueOnce(breads)
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue([...breads, newProduct]),
    createProductEditor: vi.fn().mockResolvedValue({ id: newProduct.id }),
  });
  const screen = await mount(client);
  await clickInTable(screen, "extra-lists", "edit-extra-e1");
  const form = extraForm(screen);
  await fillExtraDraftField(form, "name", "Bread and milk");
  const productForm = await openExtraProductEditor(screen);
  expect(
    productForm.shadowRoot!.querySelector<WtCombobox>('[name="product-course"]')!.options,
  ).toContainEqual({ value: "drinks", label: "Drinks" });
  await fillExtraDraftField(productForm, "name", newProduct.name);
  productForm
    .shadowRoot!.querySelector('[name="unit-price"]')!
    .dispatchEvent(new CustomEvent("wt-unit-click", { detail: {}, bubbles: true, composed: true }));
  await productForm.updateComplete;
  await chooseOption(productForm.shadowRoot!.querySelector('wt-combobox[name="unit"]')!, unit.id);
  await productForm.updateComplete;
  const closed = dialogClosed(productForm.shadowRoot!.querySelector("wt-modal")!);
  saveExtraDraft(productForm);
  await closed;
  const rows = () => form.shadowRoot!.querySelectorAll("tbody tr");
  await vi.waitFor(() =>
    expect(form.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull(),
  );
  expect(form.shadowRoot!.querySelector("[data-stage=unreachable]")?.textContent).toContain(
    t("extras.new_product_reload"),
  );
  const panel = form.shadowRoot!.querySelector("[data-first-read-failed]")!;
  await document.fonts.ready;
  await new Promise(requestAnimationFrame);
  await expect
    .poll(() => panel.getBoundingClientRect().bottom)
    .toBeLessThanOrEqual(
      form
        .shadowRoot!.querySelector("wt-modal")!
        .shadowRoot!.querySelector(".footer")!
        .getBoundingClientRect().top,
    );
  expect(screen.shadowRoot!.querySelector("[data-test=load-error]")).toBeNull();
  expect(rows()).toHaveLength(2);
  expect(form.open).toBe(true);
  expect(client.updateExtraList).not.toHaveBeenCalled();
  form.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await vi.waitFor(() => expect(rows()).toHaveLength(3));
  expect(client.createProductEditor).toHaveBeenCalledTimes(1);
  expect(rows()[2]!.textContent).toContain("Oat milk");
  expect(rows()[0]!.textContent).toContain("White bread");
  expect(rows()[1]!.textContent).toContain("Rye bread");
  await fillExtraDraftField(form, "item-2-portion", "30");
  saveExtraDraft(form);
  await vi.waitFor(() =>
    expect(client.updateExtraList).toHaveBeenCalledWith(
      "e1",
      expect.objectContaining({
        name: "Bread and milk",
        items: [
          ...extraList.items,
          expect.objectContaining({
            productId: "new-milk",
            maxQuantity: 1,
            preselected: false,
            portion: "30",
            price: null,
          }),
        ],
      }),
    ),
  );
  expect(client.createProductEditor).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ name: "Oat milk", unitId: unit.id }),
  );
});

it("reopens the product picker after cancelling a list while the units load", async () => {
  const client = extraProductApi({
    listUnits: vi
      .fn()
      .mockReturnValueOnce(new Promise(() => {}))
      .mockResolvedValue([]),
  });
  const screen = await mount(client);
  const add = screen.shadowRoot!.querySelector<HTMLElement>('[data-test="add-extra-list"]')!;
  add.click();
  await screen.updateComplete;
  const form = extraForm(screen);
  await newExtraProduct(form);
  expect(client.listUnits).toHaveBeenCalledOnce();
  const closed = dialogClosed(form.shadowRoot!.querySelector("wt-modal")!);
  form.shadowRoot!.querySelector<HTMLElement>('[data-test="cancel"]')!.click();
  await closed;
  add.click();
  await screen.updateComplete;
  expect(form.creatingProduct).toBe(false);
  const editor = await openExtraProductEditor(screen);
  expect(editor.currentValue.name).toBe("");
});

it("keeps the extras draft open and reports a lookup failure at the picker", async () => {
  setLocale("en-GB");
  const client = extraProductApi({
    listUnits: vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue([]),
  });
  const screen = await mount(client);
  await clickInTable(screen, "extra-lists", "edit-extra-e1");
  const form = extraForm(screen);
  await newExtraProduct(form);
  await vi.waitFor(() =>
    expect(form.shadowRoot!.querySelector("[data-first-read-failed]")).not.toBeNull(),
  );
  expect(
    extraForm(screen).shadowRoot!.querySelector<ProductEditor>("dashboard-product-editor")?.open,
  ).toBe(false);
  const errorPanel = form.shadowRoot!.querySelector("[data-first-read-failed]")!;
  expect(errorPanel.textContent).toContain(t("extras.new_product_load"));
  expect(
    errorPanel.getBoundingClientRect().top -
      form.shadowRoot!.querySelector("[data-test=add-product]")!.getBoundingClientRect().bottom,
  ).toBeCloseTo(12, 0);
  expect(form.open).toBe(true);
  form.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await vi.waitFor(() =>
    expect(
      extraForm(screen).shadowRoot!.querySelector<ProductEditor>("dashboard-product-editor")?.open,
    ).toBe(true),
  );
});

it("returns to the picker to choose a variant of the saved product", async () => {
  setLocale("en-GB");
  const variant = {
    id: "small",
    name: "Small",
    customerName: null,
    kitchenName: null,
    image: null,
    unitPrice: null,
    courseId: null,
    active: true,
    available: true,
    allergensInherited: true,
    ownTakeawayVatRate: false,
    effective: {
      allergens: null,
      unitPrice: "1.50",
      takeawayVatRate: "10.00",
      categoryId: null,
      courseId: null,
    },
  };
  const family = product({ id: "new-juice", name: "Juice", variants: [variant] });
  const client = extraProductApi({
    listProducts: vi
      .fn()
      .mockResolvedValueOnce(products)
      .mockResolvedValue([...products, family]),
    createProductEditor: vi.fn().mockResolvedValue({ id: family.id }),
    listCourses: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
  });
  const screen = await mount(client);
  Object.assign(screen, { canReadCourses: false });
  await clickInTable(screen, "extra-lists", "edit-extra-e1");
  const form = extraForm(screen);
  const productForm = await openExtraProductEditor(screen);
  expect(productForm.shadowRoot!.querySelector('[name="product-course"]')).toBeNull();
  await fillExtraDraftField(productForm, "name", family.name);
  productForm.shadowRoot!.querySelector<HTMLElement>("[data-test=add-variant]")!.click();
  await productForm.updateComplete;
  const variantForm = productForm.shadowRoot!.querySelector("dashboard-variant-form")!;
  await variantForm.updateComplete;
  await fillExtraDraftField(variantForm, "name", variant.name);
  variantForm.shadowRoot!.querySelector<HTMLElement>("[data-test=variant-save]")!.click();
  await productForm.updateComplete;
  saveExtraDraft(productForm);
  const picker = form.shadowRoot!.querySelector<WtCombobox>('[name="add-product"]')!;
  await vi.waitFor(() => expect(picker.hint).toMatch(/choose a variant/i));
  expect(picker.shadowRoot!.querySelector('[part="value"]')!.textContent!.trim()).toBe(picker.hint);
  expect(picker.error).toBe("");
  expect(form.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(2);
  expect(picker.shadowRoot!.activeElement).toBe(picker.shadowRoot!.querySelector("button"));
  await userEvent.keyboard("{Enter}");
  await userEvent.click(page.getByRole("option", { name: "Juice (Small)" }));
  await vi.waitFor(() =>
    expect(form.shadowRoot!.querySelector("tbody")!.textContent).toContain("Juice (Small)"),
  );
  expect(picker.hint).toBe("");
});

it.each([
  ["unit", "dashboard-unit-form"],
  ["categories", "dashboard-category-create-form"],
  ["options", "dashboard-option-list-form"],
  ["extras", "dashboard-extra-list-form"],
] as const)("keeps both drafts when cancelling the inner %s form", async (kind, tag) => {
  const screen = await mount(extraProductApi());
  await clickInTable(screen, "extra-lists", "edit-extra-e1");
  const outer = extraForm(screen);
  await fillExtraDraftField(outer, "name", "Toppings");
  const product = await openExtraProductEditor(screen);
  await fillExtraDraftField(product, "name", "Cheese");
  product.dispatchEvent(
    new CustomEvent("wt-create-related", { detail: { kind }, bubbles: true, composed: true }),
  );
  await outer.updateComplete;
  const child = outer.shadowRoot!.querySelector(tag)!;
  await vi.waitFor(() => expect(child.open).toBe(true));
  child.shadowRoot!.querySelector<HTMLElement>('[slot="cancel"]')!.click();
  await vi.waitFor(() => expect(child.open).toBe(false));
  await afterDialogCloses(screen);
  expect(outer.open).toBe(true);
  expect(outer.shadowRoot!.querySelector('[name="name"]')).toMatchObject({ value: "Toppings" });
  expect(product.open).toBe(true);
  expect(product.currentValue.name).toBe("Cheese");
});

it("keeps the original extras draft open when saving a list from the new product", async () => {
  setLocale("en-GB");
  const saved = { ...extraList, id: "sauces", name: "Sauces" };
  const client = extraProductApi({
    createExtraList: vi.fn().mockResolvedValue(saved),
    listProducts: vi.fn().mockResolvedValue([{ ...products[0]!, unit: null, unitId: null }]),
  });
  const screen = await mount(client);
  await clickInTable(screen, "extra-lists", "edit-extra-e1");
  const outer = extraForm(screen);
  await fillExtraDraftField(outer, "name", "Bread draft");
  const productForm = await openExtraProductEditor(screen);
  const modifiers = productForm.shadowRoot!.querySelector<WtCombobox>("[data-test=add-modifier]")!;
  await modifiers.updateComplete;
  await userEvent.click(page.elementLocator(modifiers.shadowRoot!.querySelector("button")!));
  await userEvent.click(page.getByRole("option", { name: t("editor.create_extra_list") }));
  const child = outer.shadowRoot!.querySelector("dashboard-extra-list-form")!;
  expect(child.canCreateProduct).toBe(false);
  await vi.waitFor(() => expect(child.open).toBe(true));
  await fillExtraDraftField(child, "name", saved.name);
  await chooseOption(child.shadowRoot!.querySelector('[name="add-product"]')!, BREAD);
  const closed = dialogClosed(child.shadowRoot!.querySelector("wt-modal")!);
  saveExtraDraft(child);
  await closed;
  expect(productForm.currentValue.modifiers).toEqual([{ kind: "extras", id: saved.id }]);
  expect(outer.open).toBe(true);
  expect(
    outer.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>('[name="name"]')!.value,
  ).toBe("Bread draft");
  expect(client.updateExtraList).not.toHaveBeenCalled();
});

it("creates an extras list, closes the editor and reloads", async () => {
  const client = api();
  const el = await mount(client);
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="add-extra-list"]')!.click();
  await el.updateComplete;
  const form = extraForm(el);
  form.dispatchEvent(
    new CustomEvent("wt-submit", {
      detail: { value: { ...extraList, items: [] } },
      bubbles: true,
      composed: true,
    }),
  );
  await vi.waitFor(() => expect(form.open).toBe(false));
  expect(client.createExtraList).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(client.listExtraLists).toHaveBeenCalledTimes(2));
});

it("saves the options draft and goes Back so Forward can open it again", async () => {
  const client = api();
  const el = await mount(client, "options");
  await clickInTable(el, "option-lists", "edit-option-o1");
  expect(location.pathname).toBe("/options/list/o1");
  const form = optionForm(el);
  const closeSaved = vi.spyOn(form, "closeSaved");
  const value = { ...optionList, name: "Doneness" };
  const body = {
    ...value,
    labels: value.labels.map(({ id, name, customerName, kitchenName }) => ({
      id,
      name,
      customerName,
      kitchenName,
    })),
  };
  form.dispatchEvent(
    new CustomEvent("wt-submit", {
      detail: { value, body },
      bubbles: true,
      composed: true,
    }),
  );
  await vi.waitFor(() => expect(form.open).toBe(false));
  expect(client.updateOptionList).toHaveBeenCalledWith("o1", body);
  expect(closeSaved).toHaveBeenCalledWith(value);
  expect(client.createOptionList).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(location.pathname).toBe("/options"));
  history.forward();
  await vi.waitFor(() => expect(form.open).toBe(true));
  expect(location.pathname).toBe("/options/list/o1");
});

it("keeps a refused save in the form and puts the refusal beside the field it names", async () => {
  const client = api({
    createExtraList: vi
      .fn()
      .mockRejectedValueOnce({ code: "extras.invalid", params: { field: "name" } })
      .mockResolvedValue(extraList),
  });
  const el = await mount(client);
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="add-extra-list"]')!.click();
  await el.updateComplete;
  const form = extraForm(el);
  await form.updateComplete;
  // An inactive list may be empty, so a name is all this new list needs to reach the server.
  form
    .shadowRoot!.querySelector('[name="name"]')!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "Breads" }, bubbles: true, composed: true }),
    );
  form
    .shadowRoot!.querySelector('[name="active"]')!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { checked: false }, bubbles: true, composed: true }),
    );
  await form.updateComplete;
  const submit = () =>
    form.shadowRoot!.querySelector<HTMLElement>('wt-modal [data-test="save"]')!.click();
  submit();
  await vi.waitFor(() => expect(client.createExtraList).toHaveBeenCalledOnce());
  expect(client.createExtraList).toHaveBeenCalledWith(
    expect.objectContaining({ name: "Breads", active: false, items: [] }),
  );
  const message = codeMessage("extras.invalid");
  await vi.waitFor(() => expect(form.fieldErrors.name).toBe(message));
  expect(form.open).toBe(true);
  await vi.waitFor(() =>
    expect(
      (form.shadowRoot!.querySelector('[name="name"]') as unknown as { error: string }).error,
    ).toBe(message),
  );
  expect(await bottomOf(form)).toBe("");
  expect(
    form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="save"]')!
      .disabled,
  ).toBe(false);
  // The second attempt succeeds: the editor closes even though the reload then fails, because a
  // failed refresh after a successful write is a LOAD failure, not a failed save.
  vi.mocked(client.listExtraLists).mockRejectedValue(new Error("load failed"));
  submit();
  await vi.waitFor(() => expect(form.open).toBe(false));
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector('[data-test="load-error"]')).not.toBeNull(),
  );
});

it("puts a refusal to offer a product with Active variants beside that item's product", async () => {
  const client = api({
    updateExtraList: vi.fn().mockRejectedValue({
      code: "extras.product_has_variants",
      params: { field: "items.1.productId", productId: RYE },
      status: 400,
    }),
  });
  const el = await mount(client);
  await clickInTable(el, "extra-lists", "edit-extra-e1");
  const form = extraForm(el);
  form.dispatchEvent(
    new CustomEvent("wt-submit", {
      detail: { value: extraList },
      bubbles: true,
      composed: true,
    }),
  );
  const productError = () =>
    form.shadowRoot!.querySelector('[data-test="item-1-product-error"]')?.textContent;
  await vi.waitFor(() => expect(productError()).toBe(codeMessage("extras.product_has_variants")));
  expect(productError()).not.toBe(codeMessage("test.unmapped_code"));
  expect(form.shadowRoot!.querySelector('[data-test="item-0-product-error"]')).toBeNull();
  expect(form.open).toBe(true);
});

it("shows a field-less refusal in the options form's bottom message and keeps it open", async () => {
  const client = api({
    createOptionList: vi.fn().mockRejectedValue({ code: "options.not_found" }),
  });
  const el = await mount(client, "options");
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="add-option-list"]')!.click();
  await el.updateComplete;
  const form = optionForm(el);
  form.dispatchEvent(
    new CustomEvent("wt-submit", {
      detail: { value: { ...optionList, labels: [] } },
      bubbles: true,
      composed: true,
    }),
  );
  await vi.waitFor(async () => expect(await bottomOf(form)).toBe(codeMessage("options.not_found")));
  expect(form.open).toBe(true);
});

it("opens and cancels Add without making a history entry", async () => {
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => push.mockRestore());
  const el = await mount();
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="add-extra-list"]')!.click();
  await el.updateComplete;
  const form = extraForm(el);
  expect(form.open).toBe(true);
  form.dispatchEvent(new CustomEvent("wt-cancel", { detail: {}, bubbles: true, composed: true }));
  await el.updateComplete;
  expect(form.open).toBe(false);
  expect(push).not.toHaveBeenCalled();
});

// ---------------------------------------------------------------------------
// Loading

it("shows a failed initial load and retries", async () => {
  const client = api({
    listExtraLists: vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue([extraList]),
  });
  const { el } = await mountWidget<ModifiersScreen>("dashboard-modifiers-screen", { api: client });
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector('[data-test="load-error"]')).not.toBeNull(),
  );
  expect(el.shadowRoot!.querySelector('[data-test="add-extra-list"]')).toBeNull();
  el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector('[data-test="extra-lists"]')).not.toBeNull(),
  );
});

describe("after a retry, while the content languages are still being read", () => {
  const fill = (host: Element) =>
    getComputedStyle(host.shadowRoot!.querySelector("[part=button]")!).backgroundColor;
  const button = (root: ParentNode, test: string) =>
    root.querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-test="${test}"]`)!;

  /** Fails the first languages read, presses Retry and holds the second one open. Returns the
   * Retry button's fill as the screen's known quiet fill. */
  async function retryWithLanguagesHeld(
    theme: "light" | "dark",
    kind: "extras" | "options" = "extras",
  ) {
    let arrive!: (value: unknown) => void;
    const client = api({
      getContentLanguages: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockReturnValueOnce(new Promise((resolve) => (arrive = resolve))),
    });
    const { el } = await mountWidget<ModifiersScreen>(
      "dashboard-modifiers-screen",
      { api: client, kind },
      theme,
    );
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector('[data-test="load-error"]')).not.toBeNull(),
    );
    const retry =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-first-read-retry]")!;
    await retry.updateComplete;
    const quietFill = fill(retry);
    retry.click();
    await vi.waitFor(() =>
      expect(table(el, kind === "extras" ? "extra-lists" : "option-lists")).not.toBeNull(),
    );
    expect(client.getContentLanguages).toHaveBeenCalledTimes(2);
    const languages = () => arrive({ defaultLanguage: "es", languages: ["es", "en"] });
    return { el, quietFill, languages };
  }

  it.each([
    ["extras", "add-extra-list", "light"],
    ["extras", "add-extra-list", "dark"],
    ["options", "add-option-list", "light"],
    ["options", "add-option-list", "dark"],
  ] as const)(
    "draws %s Add quiet like Retry until the languages arrive (%s, %s)",
    async (kind, testId, theme) => {
      const { el, quietFill, languages } = await retryWithLanguagesHeld(theme, kind);
      const add = button(el.shadowRoot!, testId);
      await add.updateComplete;
      expect(add.disabled).toBe(true);
      expect(add.variant).toBe("secondary");
      expect(fill(add)).toBe(quietFill);
      languages();
      await vi.waitFor(() => expect(add.disabled).toBe(false));
      expect(add.variant).toBe("primary");
      await add.updateComplete;
      expect(fill(add)).not.toBe(quietFill);
    },
  );

  it.each(["light", "dark"] as const)(
    "draws the Used by window's Edit quiet like Close until the languages arrive, then blue (%s theme)",
    async (theme) => {
      const { el, languages } = await retryWithLanguagesHeld(theme);
      await clickInTable(el, "extra-lists", "used-by-extra-e1");
      expect(detailModal(el).open).toBe(true);
      const edit = button(el.shadowRoot!, "detail-edit");
      await edit.updateComplete;
      const closeFill = fill(button(el.shadowRoot!, "close-detail"));
      expect(edit.disabled).toBe(true);
      expect(edit.variant).toBe("secondary");
      expect(fill(edit)).toBe(closeFill);
      expect(edit.shadowRoot!.querySelector("a[href]")).toBeNull();
      languages();
      await vi.waitFor(() => expect(edit.disabled).toBe(false));
      expect(edit.variant).toBe("primary");
      await edit.updateComplete;
      expect(fill(edit)).not.toBe(closeFill);
      expect(edit.shadowRoot!.querySelector("a")?.pathname).toBe("/extras/list/e1");
    },
  );
});

it.each(["extras", "options"] as const)(
  "keeps %s search and Add visible while the list loads",
  async (kind) => {
    const read = kind === "extras" ? "listExtraLists" : "listOptionLists";
    const { el } = await mountWidget<ModifiersScreen>("dashboard-modifiers-screen", {
      api: api({ [read]: () => new Promise(() => {}) }),
      kind,
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    expect(table.checkVisibility() && table.loading && table.searchable).toBe(true);
    const add = el.shadowRoot!.querySelector(
      ".heading wt-button",
    ) as HTMLElementTagNameMap["wt-button"];
    expect(add.checkVisibility() && add.disabled).toBe(true);
  },
);

describe("after the server comes back", () => {
  const down = { code: "connection.failed" };
  const loadError = (el: ModifiersScreen) =>
    el.shadowRoot!.querySelector('[data-test="load-error"]');

  it("clears a failed refresh's message once the server answers again", async () => {
    const client = Object.assign(api(), { liveData: new LiveData() });
    const el = await mount(client);
    vi.mocked(client.listExtraLists).mockRejectedValue(down);
    client.liveData.refresh();
    await vi.waitFor(() => expect(loadError(el)).not.toBeNull());
    vi.mocked(client.listExtraLists).mockResolvedValue([extraList]);
    client.liveData.refresh();
    await vi.waitFor(() => expect(loadError(el)).toBeNull());
    expect(el.shadowRoot!.querySelector('[data-test="extra-lists"]')).not.toBeNull();
  });

  it("keeps the products available when a failed list read recovers", async () => {
    const client = Object.assign(api({ listExtraLists: vi.fn().mockRejectedValue(down) }), {
      liveData: new LiveData(),
    });
    const { el } = await mountWidget<ModifiersScreen>("dashboard-modifiers-screen", {
      api: client,
    });
    await vi.waitFor(() => expect(loadError(el)).not.toBeNull());
    vi.mocked(client.listExtraLists).mockResolvedValue([extraList]);
    client.liveData.refresh();
    await vi.waitFor(() => expect(loadError(el)).toBeNull());
    await vi.waitFor(() => expect(extraForm(el).products).toEqual(products));
    expect(client.listProducts).toHaveBeenCalledWith();
  });

  it("reads the products again when reattached while the lists' read fails, once it succeeds", async () => {
    const client = Object.assign(api(), { liveData: new LiveData() });
    const { el, host } = await mountWidget<ModifiersScreen>("dashboard-modifiers-screen", {
      api: client,
    });
    await vi.waitFor(() => expect(client.listProducts).toHaveBeenCalledOnce());
    el.remove();
    vi.mocked(client.listExtraLists).mockRejectedValueOnce(down);
    host.appendChild(el);
    await vi.waitFor(() => expect(loadError(el)).not.toBeNull());
    client.liveData.refresh();
    await vi.waitFor(() => expect(client.listProducts).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(loadError(el)).toBeNull());
  });

  it("closes Add when Forward reopens Used by", async () => {
    const el = await mountExtrasWithLeaveGuard(api());
    await clickInTable(el, "extra-lists", "used-by-extra-e1");
    await vi.waitFor(() => expect(detailModal(el).open).toBe(true));
    history.back();
    await vi.waitFor(() => expect(detailModal(el).open).toBe(false));
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="add-extra-list"]')!.click();
    await vi.waitFor(() => expect(extraForm(el).open).toBe(true));
    history.forward();
    await vi.waitFor(() => expect(detailModal(el).open).toBe(true));
    expect(extraForm(el).open).toBe(false);
  });

  it("restores Used by on recovery from a failed refresh and keeps Edit unavailable during the failure", async () => {
    const client = Object.assign(api(), { liveData: new LiveData() });
    const el = await mount(client);
    await clickInTable(el, "extra-lists", "used-by-extra-e1");
    vi.mocked(client.listExtraLists).mockRejectedValue(down);
    client.liveData.refresh();
    await vi.waitFor(() => expect(loadError(el)).not.toBeNull());
    const edit = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      '[data-test="detail-edit"]',
    )!;
    expect.soft(edit.disabled).toBe(true);
    history.back();
    await vi.waitFor(() => expect(detailModal(el).open).toBe(false));
    history.forward();
    await vi.waitFor(() => expect(location.pathname).toBe("/extras/list/e1/view/used-by"));
    expect(detailModal(el).open).toBe(false);
    vi.mocked(client.listExtraLists).mockResolvedValue([extraList]);
    client.liveData.refresh();
    await vi.waitFor(() => expect(loadError(el)).toBeNull());
    expect(detailModal(el).open).toBe(true);
    expect(edit.disabled).toBe(false);
  });

  it("keeps a copied Used by address behind the library retry until products load", async () => {
    const address = "/extras/list/e1/view/used-by";
    history.replaceState(null, "", address);
    const client = api({
      listProducts: vi.fn().mockRejectedValueOnce(down).mockResolvedValue(products),
    });
    const { el } = await mountWidget<ModifiersScreen>("dashboard-modifiers-screen", {
      api: client,
    });
    await vi.waitFor(() => expect(loadError(el)).not.toBeNull());
    expect(detailModal(el).open).toBe(false);
    expect(location.pathname).toBe(address);
    el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await vi.waitFor(() => expect(detailModal(el).open).toBe(true));
    expect(loadError(el)).toBeNull();
    expect(extraForm(el).open).toBe(false);
    expect(client.getExtraListDependants).toHaveBeenCalledOnce();
  });

  it("opens the list the path names once a failed first load recovers", async () => {
    history.replaceState(null, "", "/options/list/o1");
    const client = Object.assign(api({ listOptionLists: vi.fn().mockRejectedValue(down) }), {
      liveData: new LiveData(),
    });
    const { el } = await mountWidget<ModifiersScreen>("dashboard-modifiers-screen", {
      api: client,
      kind: "options",
    });
    await vi.waitFor(() => expect(loadError(el)).not.toBeNull());
    vi.mocked(client.listOptionLists).mockResolvedValue([optionList]);
    client.liveData.refresh();
    await vi.waitFor(() => expect(optionForm(el).open).toBe(true));
    expect(optionForm(el).value).toEqual(optionList);
  });
});

it("refreshes with the passive client without replacing an open draft", async () => {
  const background = api();
  const liveData = new LiveData();
  const client = api({ background, liveData });
  const el = await mount(client);
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="add-extra-list"]')!.click();
  await el.updateComplete;
  const form = extraForm(el);
  form
    .shadowRoot!.querySelector('[name="name"]')!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Draft" } }));
  await form.updateComplete;
  liveData.invalidate([{ type: "extra_lists", id: "e1" }]);
  await vi.waitFor(() => expect(background.listExtraLists).toHaveBeenCalled());
  expect(
    (form.shadowRoot!.querySelector('[name="name"]') as unknown as { value: string }).value,
  ).toBe("Draft");
});

// ---------------------------------------------------------------------------
// The detail modal

it("leaves modified clicks to the browser and opens Used by on Enter, Back and Forward", async () => {
  const el = await mount(
    api({ listOptionLists: vi.fn().mockResolvedValue([{ ...optionList, id: "o/1" }]) }),
    "options",
  );
  const count = table(el, "option-lists").shadowRoot.querySelector<HTMLAnchorElement>(
    '[data-test="used-by-option-o/1"]',
  )!;
  const address = "/options/list/o%2F1/view/used-by";
  expect(count.pathname).toBe(address);
  el.addEventListener(
    "click",
    (event) => {
      expect(event.defaultPrevented).toBe(false);
      event.preventDefault();
    },
    { once: true },
  );
  count.dispatchEvent(
    new MouseEvent("click", { ctrlKey: true, bubbles: true, composed: true, cancelable: true }),
  );
  expect(location.pathname).toBe("/options");
  expect(detailModal(el).open).toBe(false);
  count.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(detailModal(el).open).toBe(true));
  expect(location.pathname).toBe(address);
  history.back();
  await vi.waitFor(() => expect(detailModal(el).open).toBe(false));
  expect(location.pathname).toBe("/options");
  history.forward();
  await vi.waitFor(() => expect(detailModal(el).open).toBe(true));
  expect(optionForm(el).open).toBe(false);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(location.pathname).toBe("/options"));
  expect(detailModal(el).open).toBe(false);
});

it("opens a copied Used by address even with no products and closes in place", async () => {
  history.replaceState(null, "", "/extras/list/e1/view/used-by");
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => push.mockRestore());
  const el = await mount(
    api({
      listExtraLists: vi.fn().mockResolvedValue([{ ...extraList, usage: { products: 0 } }]),
      getExtraListDependants: vi.fn().mockResolvedValue({ products: [] }),
    }),
  );
  expect(detailModal(el).open).toBe(true);
  expect(extraForm(el).open).toBe(false);
  await vi.waitFor(() => expect(table(el, "list-usage").loading).toBe(false));
  expect(table(el, "list-usage").rows).toEqual([]);
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="close-detail"]')!.click();
  await vi.waitFor(() => expect(location.pathname).toBe("/extras"));
  expect(detailModal(el).open).toBe(false);
  expect(push).not.toHaveBeenCalled();
});

it.each([
  ["extras", "extra", "e1"],
  ["options", "option", "o1"],
] as const)("Each Used by product has one keyboard stop in %s", async (kind, row, id) => {
  const dependants = vi.fn().mockResolvedValue({ products: [{ id: "p/1", name: "Burger" }] });
  const el = await mount(
    api({ getExtraListDependants: dependants, getOptionListDependants: dependants }),
    kind,
  );
  el.canEditProducts = true;
  const edits: string[] = [];
  el.addEventListener("wt-edit-product", (event) =>
    edits.push((event as CustomEvent).detail.productId),
  );
  await clickInTable(el, `${row}-lists`, `used-by-${row}-${id}`);
  const root = table(el, "list-usage").shadowRoot;
  await expect.poll(() => root.textContent).toContain("Burger");
  const links = [...root.querySelectorAll<HTMLAnchorElement>("tbody a")];
  expect(links.map((link) => link.getAttribute("href"))).toEqual([
    "/products/product/p%2F1",
    "/products/product/p%2F1",
  ]);
  expect(links.map((link) => link.tabIndex)).toEqual([0, -1]);
  expect(links[0]!.ariaLabel).toBe(`${t("action.edit")}: Burger`);
  links[0]!.focus();
  await userEvent.keyboard("{Enter}");
  expect(edits).toEqual(["p/1"]);
});

it("opens a compact Used by window with searchable products and Edit list", async () => {
  setLocale("en-GB");
  const client = api({
    getExtraListDependants: vi.fn().mockResolvedValue({
      products: [{ id: "p1", name: "Burger" }],
    }),
  });
  const el = await mountExtrasWithLeaveGuard(client);
  await clickInTable(el, "extra-lists", "used-by-extra-e1");
  const modal = detailModal(el);
  await vi.waitFor(() => expect(modal.open).toBe(true));
  expect(modal.size).toBe("compact");
  expect(modal.heading).toBe(t("modifiers.used_by_named").replace("{name}", "Breads"));
  expect(client.getExtraListDependants).toHaveBeenCalledWith("e1");
  const usage = table(el, "list-usage");
  await vi.waitFor(() => expect(usage.shadowRoot.textContent).toContain("Burger"));
  expect(usage.rows).toEqual([{ id: "p1", name: "Burger", type: "product" }]);
  expect(usage.searchable).toBe(true);
  expect(usage.columns.map((column) => column.key)).toEqual(["name"]);
  const edit = el.shadowRoot!.querySelector<HTMLElement>('[data-test="detail-edit"]')!;
  expect(edit.textContent?.trim()).toBe("Edit list");
  edit.click();
  await vi.waitFor(() => expect(extraForm(el).open).toBe(true));
  expect(modal.open).toBe(false);
  expect(extraForm(el).value).toEqual(extraList);
  expect(location.pathname).toBe("/extras/list/e1");
  history.back();
  await vi.waitFor(() => expect(extraForm(el).open).toBe(false));
  expect(location.pathname).toBe("/extras");
});

it("lists only products in an options list's Used by table, with no Type column", async () => {
  const client = api({
    getOptionListDependants: vi.fn().mockResolvedValue({
      products: [
        { id: "p1", name: "Tenderloin" },
        { id: "p2", name: "Rib steak" },
      ],
    }),
  });
  const el = await mount(client, "options");
  await clickInTable(el, "option-lists", "used-by-option-o1");
  const modal = detailModal(el);
  const heading = t("modifiers.used_by_named").replace("{name}", "Doneness");
  expect(modal.heading).toBe(heading);
  const usage = table(el, "list-usage");
  await vi.waitFor(() => expect(usage.shadowRoot.textContent).toContain("Tenderloin"));
  expect(usage.columns.map((column) => column.key)).toEqual(["name"]);
  expect(usage.rows).toEqual([
    { id: "p1", name: "Tenderloin", type: "product" },
    { id: "p2", name: "Rib steak", type: "product" },
  ]);
  expect(usage.searchLabel).toBe(t("modifiers.search_products"));
  expect(usage.noMatchesMessage).toBe(tableNoMatches());
  expect(usage.emptyMessage).toBe(t("modifiers.no_product_usage"));
  expect(usage.getAttribute("aria-label")).toBe(heading);
});

it("shows the products table loading, then Close in the detail modal, and closes it", async () => {
  let resolve!: (value: ExtraListDependants) => void;
  const client = api({
    getExtraListDependants: vi
      .fn()
      .mockReturnValue(new Promise<ExtraListDependants>((r) => (resolve = r))),
  });
  const el = await mount(client);
  await clickInTable(el, "extra-lists", "used-by-extra-e1");
  const modal = detailModal(el);
  const usage = () => modal.querySelector<WtDataTable<never>>('[data-test="list-usage"]');
  expect(modal.querySelector("wt-spinner")).toBeNull();
  expect(usage()?.loading).toBe(true);
  await vi.waitFor(() =>
    expect(usage()!.shadowRoot!.querySelector("wt-placeholder")).not.toBeNull(),
  );
  expect(
    usage()!.shadowRoot!.querySelector(".table-loading [role=status]")?.textContent?.trim(),
  ).toBe(t("products.loading"));
  resolve({ products: [] });
  await vi.waitFor(() => expect(usage()!.loading).toBe(false));
  expect(usage()!.rows).toEqual([]);
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="close-detail"]')!.click();
  await vi.waitFor(() => expect(location.pathname).toBe("/extras"));
  expect(detailModal(el).open).toBe(false);
});

it("says the detail modal's read failed rather than showing an empty list", async () => {
  const client = api({
    getExtraListDependants: vi.fn().mockRejectedValue(new Error("offline")),
  });
  const el = await mount(client);
  await clickInTable(el, "extra-lists", "used-by-extra-e1");
  const modal = detailModal(el);
  await vi.waitFor(() => expect(modal.querySelector('[data-test="usage-error"]')).not.toBeNull());
  expect(usageMessage(el)).toBe(t("modifiers.usage_error"));
  expect(modal.querySelector('[data-test="list-usage"]')).toBeNull();
});

it("keeps the detail modal's failed-load panel until Try again loads the products", async () => {
  let answer!: (value: ExtraListDependants) => void;
  const read = vi
    .fn()
    .mockRejectedValueOnce({ code: "server.internal", status: 500 })
    .mockReturnValueOnce(new Promise<ExtraListDependants>((resolve) => (answer = resolve)));
  history.replaceState(null, "", "/extras/list/e1/view/used-by");
  const el = await mount(api({ getExtraListDependants: read }));
  await vi.waitFor(() => expect(usageMessage(el)).toBe(t("modifiers.usage_error")));
  usageRetry(el).click();
  await el.updateComplete;
  expect(read.mock.calls).toEqual([["e1"], ["e1"]]);
  expect(usageMessage(el)).toBe(t("modifiers.usage_error"));
  expect(usageRetry(el).loading).toBe(true);
  answer({ products: [{ id: "p1", name: "Tenderloin" }] });
  await vi.waitFor(() =>
    expect(table(el, "list-usage")?.rows).toEqual([
      { id: "p1", name: "Tenderloin", type: "product" },
    ]),
  );
  expect(usageMessage(el)).toBeUndefined();
});

it.each([
  ["moves focus from Try again to Close", null, "close-detail"],
  ["leaves focus the person moved", "detail-edit", "detail-edit"],
])("%s when the detail modal's retried read answers", async (_case, moveTo, expected) => {
  let answer!: (value: ExtraListDependants) => void;
  const read = vi
    .fn()
    .mockRejectedValueOnce({ code: "server.internal" })
    .mockReturnValueOnce(new Promise<ExtraListDependants>((resolve) => (answer = resolve)));
  const el = await mount(api({ getExtraListDependants: read }));
  const control = (name: string) =>
    detailModal(el).querySelector<HTMLElement>(`[data-test="${name}"]`)!;
  await clickInTable(el, "extra-lists", "used-by-extra-e1");
  await vi.waitFor(() => expect(usageMessage(el)).toBe(t("modifiers.usage_error")));
  usageRetry(el).focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  expect(el.shadowRoot!.activeElement).toBe(usageRetry(el));
  if (moveTo !== null) control(moveTo).focus();
  answer({ products: [] });
  await vi.waitFor(() => expect(table(el, "list-usage")).not.toBeNull());
  expect(detailModal(el).open).toBe(true);
  expect(el.shadowRoot!.activeElement).toBe(control(expected));
});

it("says the box cannot be reached when the detail modal's read loses the connection", async () => {
  const el = await mount(
    api({ getExtraListDependants: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
  );
  await clickInTable(el, "extra-lists", "used-by-extra-e1");
  await vi.waitFor(() => expect(usageMessage(el)).toBe(readStateCopy(currentLocale()).unreachable));
  expect(detailModal(el).querySelector('[data-stage="unreachable"]')).not.toBeNull();
});

it("ignores a retry that fails after the detail modal was closed and opened again", async () => {
  let refuse!: (error: unknown) => void;
  const read = vi
    .fn()
    .mockRejectedValueOnce({ code: "server.internal" })
    .mockReturnValueOnce(new Promise((_resolve, reject) => (refuse = reject)))
    .mockReturnValueOnce(new Promise(() => {}));
  const el = await mount(api({ getExtraListDependants: read }));
  await clickInTable(el, "extra-lists", "used-by-extra-e1");
  await vi.waitFor(() => expect(usageMessage(el)).toBe(t("modifiers.usage_error")));
  usageRetry(el).click();
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="close-detail"]')!.click();
  await vi.waitFor(() => expect(location.pathname).toBe("/extras"));
  expect(detailModal(el).open).toBe(false);
  await clickInTable(el, "extra-lists", "used-by-extra-e1");
  expect(read).toHaveBeenCalledTimes(3);
  refuse({ code: "server.internal" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  expect(usageMessage(el)).toBeUndefined();
  expect(
    detailModal(el).querySelector<WtDataTable<never>>('[data-test="list-usage"]')?.loading,
  ).toBe(true);
});

it("dismisses the detail modal when it closes itself", async () => {
  const el = await mount();
  await clickInTable(el, "extra-lists", "used-by-extra-e1");
  const modal = detailModal(el);
  expect(modal.open).toBe(true);
  modal.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
  await vi.waitFor(() => expect(location.pathname).toBe("/extras"));
  expect(detailModal(el).open).toBe(false);
});

// ---------------------------------------------------------------------------
// Deleting

it("keeps a list name holding a replacement pattern as written in both windows", async () => {
  setLocale("en");
  const el = await mount(
    api({ listExtraLists: vi.fn().mockResolvedValue([{ ...extraList, name: "Breads $&" }]) }),
  );
  await clickInTable(el, "extra-lists", "used-by-extra-e1");
  expect(detailModal(el).heading).toBe("Where Breads $& is used");
  await clickInTable(el, "extra-lists", "delete-extra-e1");
  await vi.waitFor(() =>
    expect(deleteDialog(el).shadowRoot!.querySelector("wt-modal")?.heading).toBe(
      "Delete Breads $&?",
    ),
  );
  expect(deleteDialog(el).shadowRoot!.querySelector("[data-target]")).toBeNull();
});

it.each([
  [
    "en-GB",
    "extras",
    "extra-lists",
    "delete-extra-e1",
    "Breads",
    "Delete Breads?",
    "Disable",
    "Products that lose this list",
    "This can't be undone.",
  ],
  [
    "es-ES",
    "options",
    "option-lists",
    "delete-option-o1",
    "Doneness",
    "¿Eliminar Doneness?",
    "Deshabilitar",
    "Productos que pierden esta lista",
    "Esta acción no se puede deshacer.",
  ],
] as const)(
  "lists all products the %s %s deletion affects, with localized actions",
  async (locale, kind, tableId, control, name, heading, disable, affected, irreversible) => {
    setLocale(locale);
    const read = vi.fn().mockResolvedValue({
      products: [
        { id: "p1", name: "Coffee" },
        { id: "p2", name: "Toast" },
      ],
    });
    const el = await mount(
      api(kind === "extras" ? { getExtraListDependants: read } : { getOptionListDependants: read }),
      kind,
    );
    await clickInTable(el, tableId, control);
    const dialog = deleteDialog(el);
    const root = dialog.shadowRoot!;
    await vi.waitFor(() => expect(confirmDelete(el).disabled).toBe(false));
    expect(root.querySelector("wt-modal")?.heading).toBe(heading);
    expect(heading).toContain(name);
    expect(root.querySelector("[data-target]")).toBeNull();
    expect(root.querySelector("[data-group=removes] h3")?.textContent).toBe(affected);
    expect([...root.querySelectorAll("li")].map((item) => item.textContent)).toEqual([
      "Coffee",
      "Toast",
    ]);
    expect(root.querySelector("[data-irreversible]")?.textContent).toBe(irreversible);
    expect(deleteButton(el, "secondary")?.textContent?.trim()).toBe(disable);
  },
);

it("keeps Delete disabled behind a spinner until the preview resolves", async () => {
  let resolve!: (value: OptionListDependants) => void;
  const client = api({
    getOptionListDependants: vi
      .fn()
      .mockReturnValue(new Promise<OptionListDependants>((r) => (resolve = r))),
  });
  const el = await mount(client, "options");
  await clickInTable(el, "option-lists", "delete-option-o1");
  const dialog = deleteDialog(el);
  expect(dialog.shadowRoot!.querySelector("wt-spinner")).not.toBeNull();
  expect(confirmDelete(el).disabled).toBe(true);
  expect(deleteButton(el, "cancel")?.disabled).toBe(false);
  expect(deleteButton(el, "secondary")).toBeNull();
  resolve({ products: [] });
  await vi.waitFor(() => expect(confirmDelete(el).disabled).toBe(false));
  expect(dialog.shadowRoot!.querySelector("wt-spinner")).toBeNull();
});

it("can still delete an unused, already-disabled list after the warning", async () => {
  setLocale("en-GB");
  const el = await mount(
    api({ listExtraLists: vi.fn().mockResolvedValue([{ ...extraList, active: false }]) }),
  );
  await clickInTable(el, "extra-lists", "delete-extra-e1");
  const { shadowRoot } = deleteDialog(el);
  await vi.waitFor(() => expect(confirmDelete(el).disabled).toBe(false));
  expect(shadowRoot!.querySelector("[data-irreversible]")?.textContent).toBe(
    "This can't be undone.",
  );
  expect(shadowRoot!.querySelector("[data-group]")).toBeNull();
  expect(shadowRoot!.querySelector("wt-spinner")).toBeNull();
  expect(deleteButton(el, "secondary")).toBeNull();
});

it("offers Retry after a failed list preview and offers Disable only once the read succeeds", async () => {
  setLocale("en-GB");
  const client = api({
    getExtraListDependants: vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ products: [{ id: "p1", name: "Coffee" }] }),
  });
  const el = await mount(client);
  await clickInTable(el, "extra-lists", "delete-extra-e1");
  await vi.waitFor(() => expect(deleteButton(el, "retry")).not.toBeNull());
  const dialog = deleteDialog(el);
  expect(dialog.readError).toBe("The delete preview could not be loaded.");
  expect(dialog.shadowRoot!.querySelector("wt-spinner")).toBeNull();
  expect(confirmDelete(el).disabled).toBe(true);
  expect(deleteButton(el, "secondary")).toBeNull();
  deleteButton(el, "retry")!.click();
  await vi.waitFor(() =>
    expect(deleteButton(el, "secondary")?.textContent?.trim()).toBe("Disable"),
  );
  expect(dialog.shadowRoot!.querySelector("[data-group=removes] li")?.textContent).toBe("Coffee");
  expect(client.getExtraListDependants).toHaveBeenCalledTimes(2);
});

it.each([
  ["extras", "extra-lists", "delete-extra-e1", "e1"],
  ["options", "option-lists", "delete-option-o1", "o1"],
] as const)(
  "keeps a refused %s Disable open, then closes and refreshes when it succeeds",
  async (kind, tableId, control, id) => {
    const disable = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue(undefined);
    const client = api({ disableModifierList: disable });
    const el = await mount(client, kind);
    await clickInTable(el, tableId, control);
    const dialog = deleteDialog(el);
    const button = () => deleteButton(el, "secondary");
    await vi.waitFor(() => expect(button()).not.toBeNull());
    button()!.click();
    await vi.waitFor(() => expect(dialog.actionError).toBe(codeMessage("server.internal")));
    expect(dialog.open).toBe(true);
    button()!.click();
    await vi.waitFor(() => expect(dialog.open).toBe(false));
    expect(disable.mock.calls).toEqual([
      [kind, id],
      [kind, id],
    ]);
    await vi.waitFor(() =>
      expect(
        kind === "extras" ? client.listExtraLists : client.listOptionLists,
      ).toHaveBeenCalledTimes(2),
    );
  },
);

it("keeps a refused delete in the dialog with its reason, then closes and reloads on success", async () => {
  const client = api({
    deleteExtraList: vi
      .fn()
      .mockRejectedValueOnce({ code: "extras.not_found", params: { extraListId: "e1" } })
      .mockResolvedValue(undefined),
  });
  const el = await mount(client);
  await clickInTable(el, "extra-lists", "delete-extra-e1");
  const dialog = deleteDialog(el);
  await vi.waitFor(() => expect(confirmDelete(el).disabled).toBe(false));
  expect(client.deleteExtraList).not.toHaveBeenCalled();
  confirmDelete(el).click();
  const modal = dialog.shadowRoot!.querySelector("wt-modal")!;
  const actions = dialog.shadowRoot!.querySelector("wt-form-actions")!;
  await vi.waitFor(async () =>
    expect((await formMessageOf(actions))?.textContent).toBe(codeMessage("extras.not_found")),
  );
  expect(modal.shadowRoot!.querySelector(".footer")!.contains(await formMessageOf(actions))).toBe(
    true,
  );
  expect(actions.shadowRoot!.querySelector("[data-error]")).toBeNull();
  expect(dialog.open).toBe(true);
  confirmDelete(el).click();
  await vi.waitFor(() => expect(dialog.open).toBe(false));
  expect(client.deleteExtraList).toHaveBeenLastCalledWith("e1");
  await vi.waitFor(() => expect(client.listExtraLists).toHaveBeenCalledTimes(2));
});

it("deletes the options list the Options page's row named", async () => {
  const client = api();
  const el = await mount(client, "options");
  await clickInTable(el, "option-lists", "delete-option-o1");
  await vi.waitFor(() => expect(confirmDelete(el).disabled).toBe(false));
  confirmDelete(el).click();
  await vi.waitFor(() => expect(client.deleteOptionList).toHaveBeenCalledWith("o1"));
  expect(client.deleteExtraList).not.toHaveBeenCalled();
});

it("clears a failed delete preview when the dialog is reopened", async () => {
  const client = api({
    getExtraListDependants: vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ products: [] }),
  });
  const el = await mount(client);
  await clickInTable(el, "extra-lists", "delete-extra-e1");
  const dialog = deleteDialog(el);
  await vi.waitFor(() => expect(dialog.readError).not.toBe(""));
  deleteButton(el, "cancel")!.click();
  await el.updateComplete;
  await clickInTable(el, "extra-lists", "delete-extra-e1");
  await vi.waitFor(async () => {
    await el.updateComplete;
    expect(confirmDelete(el).disabled).toBe(false);
  });
  expect(dialog.readError).toBe("");
});

// Two fetches for the same list in flight at once, the older settling late: the race the
// generation guard exists for.
it("ignores a stale preview success from an earlier open of the same list", async () => {
  let resolveFirst!: (value: ExtraListDependants) => void;
  let rejectSecond!: (error: Error) => void;
  const client = api({
    getExtraListDependants: vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<ExtraListDependants>((resolve) => (resolveFirst = resolve)),
      )
      .mockImplementationOnce(
        () => new Promise<ExtraListDependants>((_resolve, reject) => (rejectSecond = reject)),
      ),
  });
  const el = await mount(client);
  await clickInTable(el, "extra-lists", "delete-extra-e1");
  await clickInTable(el, "extra-lists", "delete-extra-e1");
  const dialog = deleteDialog(el);
  rejectSecond(new Error("offline"));
  await vi.waitFor(() => expect(dialog.readError).not.toBe(""));
  resolveFirst({ products: [] });
  await el.updateComplete;
  await el.updateComplete;
  expect(dialog.readError).not.toBe("");
  expect(confirmDelete(el).disabled).toBe(true);
});

it("ignores a stale preview failure from an earlier open of the same list", async () => {
  let rejectFirst!: (error: Error) => void;
  let resolveSecond!: (value: ExtraListDependants) => void;
  const client = api({
    getExtraListDependants: vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<ExtraListDependants>((_resolve, reject) => (rejectFirst = reject)),
      )
      .mockImplementationOnce(
        () => new Promise<ExtraListDependants>((resolve) => (resolveSecond = resolve)),
      ),
  });
  const el = await mount(client);
  await clickInTable(el, "extra-lists", "delete-extra-e1");
  await clickInTable(el, "extra-lists", "delete-extra-e1");
  const dialog = deleteDialog(el);
  resolveSecond({ products: [] });
  await vi.waitFor(() => expect(confirmDelete(el).disabled).toBe(false));
  rejectFirst(new Error("offline"));
  await el.updateComplete;
  await el.updateComplete;
  expect(dialog.readError).toBe("");
  expect(confirmDelete(el).disabled).toBe(false);
});

// The same generation guard on the DETAIL modal's read.
it("ignores a stale detail read from an earlier open of the same list", async () => {
  let resolveFirst!: (value: ExtraListDependants) => void;
  let rejectSecond!: (error: Error) => void;
  const client = api({
    getExtraListDependants: vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<ExtraListDependants>((resolve) => (resolveFirst = resolve)),
      )
      .mockImplementationOnce(
        () => new Promise<ExtraListDependants>((_resolve, reject) => (rejectSecond = reject)),
      ),
  });
  const el = await mount(client);
  await clickInTable(el, "extra-lists", "used-by-extra-e1");
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="close-detail"]')!.click();
  await vi.waitFor(() => expect(location.pathname).toBe("/extras"));
  expect(detailModal(el).open).toBe(false);
  await clickInTable(el, "extra-lists", "used-by-extra-e1");
  const modal = detailModal(el);
  rejectSecond(new Error("offline"));
  await vi.waitFor(() => expect(modal.querySelector('[data-test="usage-error"]')).not.toBeNull());
  resolveFirst({ products: [] });
  await el.updateComplete;
  await el.updateComplete;
  expect(modal.querySelector('[data-test="usage-error"]')).not.toBeNull();
});

const buttonFill = (host: Element) =>
  getComputedStyle(host.shadowRoot!.querySelector("[part=button]")!).backgroundColor;

it.each(["light", "dark"])(
  "draws Delete quiet like Cancel while what uses the list loads, then red (%s theme)",
  async (theme) => {
    let arrive!: (value: ExtraListDependants) => void;
    const el = await mount(
      api({
        getExtraListDependants: vi
          .fn()
          .mockReturnValue(new Promise<ExtraListDependants>((resolve) => (arrive = resolve))),
      }),
    );
    el.parentElement!.setAttribute("data-theme", theme);
    el.parentElement!.style.background = "var(--wt-color-bg)";
    el.parentElement!.style.color = "var(--wt-color-text)";
    await clickInTable(el, "extra-lists", "delete-extra-e1");
    const confirm = confirmDelete(el);
    await confirm.updateComplete;
    const cancelFill = buttonFill(deleteButton(el, "cancel")!);
    expect(confirm.disabled).toBe(true);
    expect(confirm.variant).toBe("secondary");
    expect(buttonFill(confirm)).toBe(cancelFill);
    arrive(noExtraDependants);
    await vi.waitFor(() => expect(confirm.disabled).toBe(false));
    expect(confirm.variant).toBe("danger");
    expect(buttonFill(confirm)).not.toBe(cancelFill);
  },
);

it.each([
  ["Delete", "extras", "extra-lists", "delete-extra-e1", "confirm"],
  ["Disable", "extras", "extra-lists", "delete-extra-e1", "secondary"],
  ["Disable", "options", "option-lists", "delete-option-o1", "secondary"],
] as const)(
  "holds the dialog open while %s on %s is pending",
  async (action, kind, tableId, control, buttonId) => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => (finish = resolve));
    onTestFinished(finish);
    const send = vi.fn(() => pending);
    const client = api(
      action === "Delete" ? { deleteExtraList: send } : { disableModifierList: send },
    );
    const el = await mount(client, kind);
    await clickInTable(el, tableId, control);
    const dialog = deleteDialog(el);
    await vi.waitFor(() => expect(deleteButton(el, buttonId)?.disabled).toBe(false));
    const button = deleteButton(el, buttonId)!;
    button.click();
    button.click();
    await el.updateComplete;
    await dialog.updateComplete;
    await button.updateComplete;
    expect(button.shadowRoot!.querySelector("button")!.getAttribute("aria-busy")).toBe("true");
    expect(confirmDelete(el).disabled).toBe(true);
    expect(confirmDelete(el).variant).toBe("danger");
    expect(deleteButton(el, "cancel")!.disabled).toBe(true);

    if (buttonId === "secondary") {
      await userEvent.keyboard("{Escape}");
      await closeReportsDelivered();
      await expect.element(page.getByRole("dialog")).toBeVisible();
    }
    dialog.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
    await el.updateComplete;
    expect(dialog.open).toBe(true);

    finish();
    await vi.waitFor(() => expect(dialog.open).toBe(false));
    expect(send).toHaveBeenCalledTimes(1);
  },
);

// ---------------------------------------------------------------------------
// Searching the tables

async function search(found: Table, text: string): Promise<string> {
  await found.updateComplete;
  const box = tableSearchInput(found.shadowRoot);
  box.value = text;
  box.dispatchEvent(new Event("input", { bubbles: true }));
  await found.updateComplete;
  return found.shadowRoot.querySelector("tbody")!.textContent!;
}

it("finds a list by its name and its extras' names, never by its status or what uses it", async () => {
  const el = await mount(
    api({
      listExtraLists: vi.fn().mockResolvedValue([
        extraList,
        {
          ...extraList,
          id: "e2",
          name: "Sauces",
          active: false,
          items: [],
          usage: { products: 0 },
        },
      ]),
    }),
  );
  const extras = table(el, "extra-lists");

  const byName = await search(extras, "Sauces");
  expect(byName).toContain("Sauces");
  expect(byName).not.toContain("Breads");

  const byExtra = await search(extras, "rye");
  expect(byExtra).toContain("Breads");
  expect(byExtra).not.toContain("Sauces");

  // Breads shows a count of 2 under Used by, Sauces "Sin usar", and Deshabilitada as its status.
  for (const other of ["Deshabilitada", "2", t("modifiers.not_used")]) {
    expect(await searchToNothing(extras, other)).toBe(tableNoMatches());
  }
});

it("finds a detail-modal product row by its name", async () => {
  const client = api({
    getExtraListDependants: vi.fn().mockResolvedValue({
      products: [{ id: "p1", name: "Burger" }],
    }),
  });
  const el = await mount(client);
  await clickInTable(el, "extra-lists", "used-by-extra-e1");
  const usage = table(el, "list-usage");
  await vi.waitFor(() => expect(usage.shadowRoot.textContent).toContain("Burger"));

  const byName = await search(usage, "Burger");
  expect(byName).toContain("Burger");
  expect(byName).not.toContain("Lunch special");
});

/** Types into a table's search box and returns the sentence it shows once no row is left. */
async function searchToNothing(found: Table, text = "zzz-nothing"): Promise<string> {
  await found.updateComplete;
  const box = tableSearchInput(found.shadowRoot);
  box.value = text;
  box.dispatchEvent(new Event("input", { bubbles: true }));
  await found.updateComplete;
  expect(found.shadowRoot.querySelector("tbody")).toBeNull();
  return found.shadowRoot.querySelector(".empty .message")!.textContent!;
}

it.each([
  ["extras", "extra-lists"],
  ["options", "option-lists"],
] as const)(
  "says the dashboard's one no-matches sentence when a search hides every %s list",
  async (kind, testId) => {
    const el = await mount(api(), kind);
    expect(await searchToNothing(table(el, testId))).toBe(tableNoMatches());
  },
);

it("says the dashboard's one no-matches sentence when a search hides every product in Used by", async () => {
  const client = api({
    getExtraListDependants: vi.fn().mockResolvedValue({
      products: [{ id: "p1", name: "Burger" }],
    }),
  });
  const el = await mount(client);
  await clickInTable(el, "extra-lists", "used-by-extra-e1");
  const usage = table(el, "list-usage");
  await vi.waitFor(() => expect(usage.shadowRoot.textContent).toContain("Burger"));
  expect(await searchToNothing(usage)).toBe(tableNoMatches());
});

// ---------------------------------------------------------------------------
// Products for the extras form

it("offers the extras form every product when no menu exists", async () => {
  const client = api({ listMenus: vi.fn().mockResolvedValue([]) });
  const el = await mount(client);
  expect(extraForm(el).products).toEqual(products);
  expect(client.listProducts).toHaveBeenCalledExactlyOnceWith();
});

// ---------------------------------------------------------------------------
// Saving

function submitFrom(form: HTMLElement, value: unknown): void {
  form.dispatchEvent(
    new CustomEvent("wt-submit", { detail: { value }, bubbles: true, composed: true }),
  );
}

it("updates the extras list that was opened rather than creating one", async () => {
  const client = api();
  const el = await mount(client);
  await clickInTable(el, "extra-lists", "edit-extra-e1");
  const form = extraForm(el);
  const input = { ...extraList, name: "Breads and rolls" };
  submitFrom(form, input);
  await vi.waitFor(() => expect(form.open).toBe(false));
  expect(client.updateExtraList).toHaveBeenCalledWith("e1", input);
  expect(client.createExtraList).not.toHaveBeenCalled();
});

it("sends one save when two submissions arrive before the first answers", async () => {
  let resolve!: (value: ExtraList) => void;
  const client = api({
    createExtraList: vi
      .fn()
      .mockImplementation(() => new Promise<ExtraList>((done) => (resolve = done))),
  });
  const el = await mount(client);
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="add-extra-list"]')!.click();
  await el.updateComplete;
  const form = extraForm(el);
  submitFrom(form, { ...extraList, items: [] });
  submitFrom(form, { ...extraList, items: [] });
  expect(client.createExtraList).toHaveBeenCalledTimes(1);
  resolve(extraList);
  await vi.waitFor(() => expect(form.open).toBe(false));
  expect(client.createExtraList).toHaveBeenCalledTimes(1);
});

it("ignores a submission when no editor is open", async () => {
  const client = api();
  const el = await mount(client, "options");
  submitFrom(optionForm(el), { ...optionList, labels: [] });
  await el.updateComplete;
  expect(client.createOptionList).not.toHaveBeenCalled();
  expect(client.updateOptionList).not.toHaveBeenCalled();
  expect(optionForm(el).fieldErrors).toEqual({});
  expect(optionForm(el).busy).toBe(false);
});

/** Lets a closing native dialog hand focus back, which it does a task after it closes. */
async function afterDialogCloses(el: ModifiersScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => requestAnimationFrame(resolve));
  await el.updateComplete;
}

it.each([
  ["extras", "add-extra-list", extraForm, "listExtraLists", extraList],
  ["options", "add-option-list", optionForm, "listOptionLists", optionList],
] as const)(
  "returns focus to the %s page's Add button after saving the first list",
  async (tab, addButton, formOf, list, made) => {
    setHelpMode(true);
    onTestFinished(() => setHelpMode(false));
    const client = api({ [list]: vi.fn().mockResolvedValueOnce([]).mockResolvedValue([made]) });
    const el = await mount(client, tab);
    const button = el.shadowRoot!.querySelector<HTMLElement>(
      `.heading [data-test="${addButton}"]`,
    )!;
    button.focus();
    button.click();
    await el.updateComplete;
    const form = formOf(el);
    submitFrom(form, tab === "extras" ? { ...extraList, items: [] } : { ...optionList });
    await vi.waitFor(() => expect(form.open).toBe(false));
    await afterDialogCloses(el);
    expect(el.shadowRoot!.activeElement).toBe(button);
  },
);

it.each([
  ["extras", "add-extra-list", extraForm, "listExtraLists"],
  ["options", "add-option-list", optionForm, "listOptionLists"],
] as const)(
  "returns focus to the %s heading's Add button after cancelling on an empty list",
  async (tab, addButton, formOf, list) => {
    const el = await mount(api({ [list]: vi.fn().mockResolvedValue([]) }), tab);
    const button = el.shadowRoot!.querySelector<HTMLElement>(
      `.heading [data-test="${addButton}"]`,
    )!;
    button.focus();
    button.click();
    await el.updateComplete;
    const form = formOf(el);
    form.dispatchEvent(new CustomEvent("wt-cancel", { detail: {}, bubbles: true, composed: true }));
    await vi.waitFor(() => expect(form.open).toBe(false));
    await afterDialogCloses(el);
    expect(el.shadowRoot!.activeElement).toBe(button);
  },
);

it.each([
  ["extras", "add-extra-list", extraForm, "createExtraList"],
  ["options", "add-option-list", optionForm, "createOptionList"],
] as const)(
  "keeps the %s editor open when it is cancelled while its save is in flight",
  async (tab, addButton, formOf, create) => {
    let resolve!: (value: unknown) => void;
    const client = api({
      [create]: vi.fn().mockImplementation(() => new Promise((done) => (resolve = done))),
    });
    const el = await mount(client, tab);
    el.shadowRoot!.querySelector<HTMLElement>(`[data-test="${addButton}"]`)!.click();
    await el.updateComplete;
    const form = formOf(el);
    submitFrom(form, tab === "extras" ? { ...extraList, items: [] } : { ...optionList });
    await el.updateComplete;
    form.dispatchEvent(new CustomEvent("wt-cancel", { detail: {}, bubbles: true, composed: true }));
    await el.updateComplete;
    expect(form.open).toBe(true);
    resolve(tab === "extras" ? extraList : optionList);
    await vi.waitFor(() => expect(form.open).toBe(false));
  },
);

// ---------------------------------------------------------------------------
// The detail modal's Edit

it("opens no editor from the detail modal when a refresh has removed the list", async () => {
  const background = api({ listExtraLists: vi.fn().mockResolvedValue([]) });
  const liveData = new LiveData();
  const client = api({ background, liveData });
  const el = await mount(client);
  await clickInTable(el, "extra-lists", "used-by-extra-e1");
  const modal = detailModal(el);
  expect(modal.open).toBe(true);
  liveData.invalidate([{ type: "extra_lists", id: "e1" }]);
  await vi.waitFor(() => expect(table(el, "extra-lists").rows).toEqual([]));

  const edit = el.shadowRoot!.querySelector<HTMLElement>('[data-test="detail-edit"]')!;
  expect(edit.shadowRoot!.querySelector("a[href]")).toBeNull();
  edit.click();
  await vi.waitFor(() => expect(location.pathname).toBe("/extras"));
  expect(detailModal(el).open).toBe(false);
  expect(extraForm(el).open).toBe(false);
});

it("opens one editor when Edit is pressed twice before the modal closes", async () => {
  const el = await mount();
  await clickInTable(el, "extra-lists", "used-by-extra-e1");
  const edit = el.shadowRoot!.querySelector<HTMLElement>('[data-test="detail-edit"]')!;
  edit.click();
  edit.click();
  await el.updateComplete;
  expect(detailModal(el).open).toBe(false);
  expect(extraForm(el).open).toBe(true);
  expect(extraForm(el).value).toEqual(extraList);
});

describe("the modifier list tables at phone width", () => {
  async function phoneTable(client: DashboardApi, kind: "extras" | "options") {
    await atWidth(390);
    const el = await mount(client, kind);
    const found = table(el, kind === "extras" ? "extra-lists" : "option-lists");
    await expect.poll(() => found.hasAttribute("phone-rows")).toBe(true);
    await found.updateComplete;
    const part = (id: string, name: string) =>
      found.shadowRoot
        .querySelector(`tr[data-row-key="${id}"] [part="phone-row-${name}"]`)
        ?.textContent?.replace(/[ \n]+/g, " ")
        .trim();
    const row = (id: string) => [part(id, "title"), part(id, "end"), part(id, "detail")];
    return { el, found, row };
  }

  // A long unbroken list name would widen a column past a phone's screen.
  const longName = "Fresh-bread-of-sourdough-from-the-bakery-on-this-corner";
  it.each(
    ["en-GB", "es-ES"].flatMap((locale) =>
      (["extras", "options"] as const).map((kind) => ({ locale, kind })),
    ),
  )(
    "fits every $kind row and its menu at 390 px with nothing to scroll sideways ($locale)",
    async ({ locale, kind }) => {
      setLocale(locale);
      const { found } = await phoneTable(
        api({
          listExtraLists: vi
            .fn()
            .mockResolvedValue([extraList, { ...extraList, id: "e2", name: longName }]),
          listOptionLists: vi
            .fn()
            .mockResolvedValue([optionList, { ...optionList, id: "o2", name: longName }]),
        }),
        kind,
      );
      expectRowMenusOnScreen(found, 2, "wt-row-actions", false);
      const scroll = found.shadowRoot.querySelector(".scroll")!;
      expect(scroll.scrollWidth).toBe(scroll.clientWidth);
    },
  );

  it("shows an extras list's products and use, leaving out what it has none of", async () => {
    setLocale("en-GB");
    const { row } = await phoneTable(
      api({
        listExtraLists: vi
          .fn()
          .mockResolvedValue([
            extraList,
            { ...extraList, id: "unused", name: "Dips", usage: { products: 0 } },
            { ...extraList, id: "empty", name: "Sauces", active: false, items: [] },
          ]),
      }),
      "extras",
    );
    expect(row("e1")).toEqual([
      "Breads",
      "Active",
      "White bread, Rye bread\u00a0· Used\u00a0by:\u00a02 products",
    ]);
    expect(row("unused")).toEqual(["Dips", "Active", "White bread, Rye bread\u00a0· Not used"]);
    expect(row("empty")).toEqual(["Sauces", "Disabled", "Used\u00a0by:\u00a02 products"]);
  });

  it("shows an options list's options and use", async () => {
    setLocale("en-GB");
    const { row } = await phoneTable(
      api({
        listOptionLists: vi
          .fn()
          .mockResolvedValue([{ ...optionList, active: false, usage: { products: 1 } }]),
      }),
      "options",
    );
    expect(row("o1")).toEqual([
      "Doneness",
      "Disabled",
      "Rare, Well done\u00a0· Used\u00a0by:\u00a01 product",
    ]);
  });

  it("draws the count as a small link on one line with its label", async () => {
    // Each length puts the end of the line somewhere else in "Used by: 2 products".
    const ids = Array.from({ length: 24 }, (_, index) => `o${index + 1}`);
    const { found } = await phoneTable(
      api({
        listOptionLists: vi.fn().mockResolvedValue(
          ids.map((id, index) => ({
            ...optionList,
            id,
            labels: [{ ...optionList.labels[0]!, name: "Bar ".repeat(index + 1).trim() }],
          })),
        ),
      }),
      "options",
    );
    const colour = document.createElement("span");
    colour.style.color = "var(--wt-color-primary-text)";
    found.parentNode!.append(colour);
    for (const id of ids) {
      const count = found.shadowRoot.querySelector(`[data-test="used-by-option-${id}"]`)!;
      const detail = count.closest('[part="phone-row-detail"]')!;
      const button = getComputedStyle(count);
      expect(button.color).toBe(getComputedStyle(colour).color);
      expect(button.fontSize).toBe(getComputedStyle(detail).fontSize);
      expect(button.textDecorationLine).toBe("underline");
      const walker = document.createTreeWalker(detail, NodeFilter.SHOW_TEXT);
      const bottomOfText = (text: Node) => {
        const range = document.createRange();
        range.selectNodeContents(text);
        return range.getBoundingClientRect().bottom;
      };
      let label: Node | null = null;
      let number: Node | null = null;
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        if (text.textContent!.includes(t("modifiers.used_by").replaceAll(" ", "\u00a0")))
          label = text;
        if (count.contains(text) && text.textContent!.trim()) number = text;
      }
      expect(Math.abs(bottomOfText(label!) - bottomOfText(number!)), id).toBeLessThan(1);
    }
  });

  describe.each([
    ["extras", "e1", "used-by-extra-e1"],
    ["options", "o1", "used-by-option-o1"],
  ] as const)("the %s count", (kind, id, control) => {
    const name = "Chef's seasonal list for the terrace";

    /** A phone table of one list, with `items` products or options on the line its count ends. */
    async function oneRow(items: number) {
      setLocale("en-GB");
      const many = Array.from({ length: items }, (_, index) => product({ id: `p${index}` }));
      const { el, found } = await phoneTable(
        api({
          listProducts: vi.fn().mockResolvedValue(many),
          listExtraLists: vi
            .fn()
            .mockResolvedValue([
              { ...extraList, name, items: many.map(({ id: productId }) => ({ productId })) },
            ]),
          listOptionLists: vi.fn().mockResolvedValue([
            {
              ...optionList,
              name,
              labels: many.map((each) => ({
                ...optionList.labels[0]!,
                id: each.id,
                name: each.name,
              })),
            },
          ]),
        }),
        kind,
      );
      const row = found.shadowRoot.querySelector<HTMLElement>(`tr[data-row-key="${id}"]`)!;
      const count = row.querySelector<HTMLElement>(`[data-test="${control}"]`)!;
      expect(count.getAttribute("href")).toBe(`/${kind}/list/${id}/view/used-by`);
      return { el, found, row, count };
    }

    const textBox = (node: Node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect();
    };

    it("leaves the name above it to open the list, and opens only its Used by window", async () => {
      const { el, found, row, count } = await oneRow(0);
      const hit = count.getBoundingClientRect();
      const words = textBox(count);
      const text = textBox(row.querySelector('[part="phone-row-title"]')!);
      // The name runs across the whole count, so every point below is over both.
      expect(text.left).toBeLessThan(hit.left);
      expect(text.right).toBeGreaterThan(hit.right);
      for (const x of [hit.left + 1, hit.left + hit.width / 2, hit.right - 1])
        // Chromium rounds a point by up to a pixel, so the last one stays clear of the shared edge.
        for (const y of [text.top + 1, text.top + text.height / 2, text.bottom - 2])
          expect(
            found.shadowRoot.elementFromPoint(x, y)!.matches("a.row-activate"),
            `${y - text.top} px down the name`,
          ).toBe(true);

      for (const y of [words.top - 3, words.top + words.height / 2, words.bottom + 3])
        expect(found.shadowRoot.elementFromPoint(hit.left + hit.width / 2, y)).toBe(count);
      const opens = countRowOpens(found);
      await userEvent.click(count);
      expect(opens).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(detailModal(el).open).toBe(true));
      expect(extraForm(el).open).toBe(false);
      expect(optionForm(el).open).toBe(false);
    });

    it.each([0, 12])("can be pressed over more than 24 px (%i items before it)", async (items) => {
      const { found, row, count } = await oneRow(items);
      const words = textBox(count);
      const box = row.getBoundingClientRect();
      for (const x of [words.left + 1, words.left + words.width / 2, words.right - 1]) {
        const pressed: number[] = [];
        for (let y = box.top; y < box.bottom; y += 0.5)
          if (found.shadowRoot.elementFromPoint(x, y) === count) pressed.push(y);
        expect(pressed.at(-1)! - pressed[0]!).toBeGreaterThanOrEqual(25);
        // The points in between are the count's too, and the row keeps its own below them.
        expect(pressed).toHaveLength((pressed.at(-1)! - pressed[0]!) * 2 + 1);
        expect(words.top - pressed[0]!).toBeLessThanOrEqual(5);
        expect(box.bottom - pressed.at(-1)!).toBeGreaterThan(3);
      }
      const opened = vi.fn();
      count.addEventListener("click", opened);
      await userEvent.click(row, {
        position: {
          x: words.left + words.width / 2 - box.left,
          y: words.bottom + 6 - box.top,
        },
      });
      expect(opened).toHaveBeenCalledOnce();
    });

    it.each([0, 12])("adds nothing to its row's height (%i items before it)", async (items) => {
      const { row, count } = await oneRow(items);
      const withCount = row.getBoundingClientRect().height;
      count.before(count.textContent!.trim());
      count.style.display = "none";
      expect(withCount).toBe(row.getBoundingClientRect().height);
    });

    it.each([
      ["name", 0],
      ["details line", 12],
    ] as const)("draws no hover or focus box through the %s above it", async (above, items) => {
      const { row, count } = await oneRow(items);
      const words = textBox(count);
      const context = document.createElement("canvas").getContext("2d")!;
      const style = getComputedStyle(count);
      context.font = `${style.fontSize} ${style.fontFamily}`;
      const limit =
        above === "name"
          ? textBox(row.querySelector('[part="phone-row-title"]')!).bottom
          : // The line above ends where these words start; its letters stand on its baseline.
            words.top - context.measureText("y").fontBoundingBoxDescent;
      if (above === "details line")
        expect(textBox(row.querySelector('[part="phone-row-detail"]')!).top).toBeLessThan(
          words.top - words.height / 2,
        );

      await userEvent.hover(count);
      const hovered = getComputedStyle(count);
      const drawn =
        hovered.borderTopWidth !== "0px" || hovered.backgroundColor !== "rgba(0, 0, 0, 0)";
      expect(drawn ? count.getBoundingClientRect().top : limit).toBeGreaterThanOrEqual(limit);
      await userEvent.unhover(count);

      row.querySelector<HTMLElement>("a.row-activate")!.focus();
      await userEvent.keyboard("{Tab}");
      expect(count.matches(":focus-visible")).toBe(true);
      const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(count);
      expect(outlineStyle).toBe("solid");
      const reach = parseFloat(outlineWidth) + parseFloat(outlineOffset);
      const box = count.getBoundingClientRect();
      expect(box.top - reach).toBeGreaterThanOrEqual(limit);
      // The inside of the outline clears the count's own words.
      const inset = -parseFloat(outlineOffset);
      expect(box.top + inset).toBeLessThanOrEqual(words.top);
      expect(box.bottom - inset).toBeGreaterThanOrEqual(words.bottom);
      expect(box.left + inset).toBeLessThanOrEqual(words.left);
      expect(box.right - inset).toBeGreaterThanOrEqual(words.right);
      // The outline sits as close under the words as over them, though the count is pressable lower.
      const [over, under] = [words.top - (box.top - reach), box.bottom + reach - words.bottom];
      expect(over).toBeLessThanOrEqual(5);
      expect(Math.abs(over - under)).toBeLessThanOrEqual(1);
    });
  });
});

it.each([
  ["extras", "extra-lists"],
  ["options", "option-lists"],
] as const)(
  "puts the %s table's Filters before its search, beside the rows on a wide screen",
  async (tab, testId) => {
    await expectFiltersFirst(async () => {
      const el = await mount(api(), tab);
      await vi.waitFor(() => expect(table(el, testId)).not.toBeNull());
      await table(el, testId).updateComplete;
      return table(el, testId);
    }, cleanupWidgets);
  },
);

describe("the editor's Save", () => {
  const button = (root: ParentNode, selector: string) =>
    root.querySelector<HTMLElementTagNameMap["wt-button"]>(selector)!;

  it("still opens a list's editor with Save quiet, and turns it blue once something changes", async () => {
    const el = await mount();
    await clickInTable(el, "extra-lists", "edit-extra-e1");
    const form = extraForm(el);
    await form.updateComplete;
    const save = button(form.shadowRoot!, '[data-test="save"]');
    expect(save.disabled).toBe(true);
    expect(save.variant).toBe("secondary");
    form
      .shadowRoot!.querySelector('[name="name"]')!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "Rolls" }, bubbles: true, composed: true }),
      );
    await form.updateComplete;
    expect(save.disabled).toBe(false);
    expect(save.variant).toBe("primary");
  });
});

it.each(
  ["en", "es"].flatMap((locale) => ["light", "dark"].map((theme) => [locale, theme] as const)),
)("A462 Customise is last after search at 1280 px (%s, %s)", async (locale, theme) => {
  await atWidth(1280);
  setLocale(locale);
  try {
    const el = await mount();
    el.parentElement!.setAttribute("data-theme", theme);
    el.parentElement!.style.background = "var(--wt-color-bg)";
    el.parentElement!.style.color = "var(--wt-color-text)";
    const list = el.shadowRoot!.querySelector<HTMLElement>('[data-test="extra-lists"]')!;
    await vi.waitFor(() => {
      const search = tableSearchInput(list.shadowRoot!).getBoundingClientRect();
      const chooser = list
        .shadowRoot!.querySelector<HTMLElement>(".columns-trigger")!
        .getBoundingClientRect();
      const toolbar = list
        .shadowRoot!.querySelector<HTMLElement>(".table-toolbar")!
        .getBoundingClientRect();
      expect(search.width).toBeGreaterThan(0);
      expect(search.right).toBeLessThanOrEqual(chooser.left);
      expect(search.top).toBeLessThan(chooser.bottom);
      expect(chooser.top).toBeLessThan(search.bottom);
      expect(chooser.right).toBeCloseTo(toolbar.right, 0);
    });
    const search = tableSearchInput(list.shadowRoot!);
    search.focus();
    await userEvent.keyboard("{Tab}");
    expect(list.shadowRoot!.activeElement).toBe(list.shadowRoot!.querySelector(".columns-trigger"));
    await page.screenshot({
      path: `__screenshots__/a462-task1/extras-1280-${locale}-${theme}.png`,
    });
  } finally {
    setLocale("en-GB");
  }
});

it("starts one stream with products before the modifier lists arrive", async () => {
  let finish!: (value: ExtraListRow[]) => void;
  const liveData = new LiveData();
  const { streams, liveUpdates } = streamsOver(liveData);
  const client = api({
    liveData,
    listExtraLists: vi.fn(
      () =>
        new Promise<ExtraListRow[]>((r) => {
          finish = r;
        }),
    ),
  });
  const { el } = await mountWidget<ModifiersScreen>("dashboard-modifiers-screen", { api: client });
  try {
    liveUpdates.start();
    await new Promise((r) => setTimeout(r, 0));
    expect(streams).toHaveLength(1);
    expect(decodeURIComponent(streams[0]!.url)).toContain('"type":"products"');
    expect(decodeURIComponent(streams[0]!.url)).toContain('"type":"categories"');
    finish([extraList]);
    await vi.waitFor(() => expect(extraForm(el).products).toEqual(products));
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector('[data-test="extra-lists"]')).not.toBeNull(),
    );
    expect(streams).toHaveLength(1);
    expect(streams[0]!.close).not.toHaveBeenCalled();
  } finally {
    el.remove();
    liveUpdates.stop();
  }
});

it("keeps the lists' columns and status filter widths on a redraw, then translates them", async () => {
  setLocale("en");
  const el = await mount();
  const found = table(el, "extra-lists");
  await found.updateComplete;
  const filters = () => [...found.shadowRoot.querySelectorAll<WtCombobox>("wt-combobox")];
  expect(filters().length).toBe(1);
  await Promise.all(filters().map((filter) => filter.updateComplete));
  const columns = found.columns;
  const widths = vi.spyOn(
    WtCombobox.prototype as unknown as { widthTexts(): string[] },
    "widthTexts",
  );
  onTestFinished(() => widths.mockRestore());
  for (let redraw = 0; redraw < 10; redraw++) {
    el.requestUpdate();
    await el.updateComplete;
    await found.updateComplete;
    await Promise.all(filters().map((filter) => filter.updateComplete));
  }
  expect(widths.mock.calls.length).toBe(0);
  expect(found.columns).toBe(columns);
  setLocale("es-ES");
  el.requestUpdate();
  await el.updateComplete;
  await found.updateComplete;
  expect(found.columns[0]!.label).toBe("Nombre");
});

it("finds a list by an extra's new name after the product is renamed", async () => {
  const el = await mount();
  const extras = table(el, "extra-lists");
  // Searching once makes the table keep each row's search text; clearing it keeps that text.
  expect(await search(extras, "White")).toContain("Breads");
  expect(await search(extras, "")).toContain("White bread");
  (el as unknown as { products: Product[] }).products = [
    { ...products[0]!, name: "Sourdough" },
    products[1]!,
  ];
  await el.updateComplete;
  await extras.updateComplete;
  expect(extras.shadowRoot.querySelector("tbody")!.textContent).toContain("Sourdough");
  const box = tableSearchInput(extras.shadowRoot);
  box.value = "Sourdough";
  box.dispatchEvent(new Event("input", { bubbles: true }));
  await extras.updateComplete;
  expect(extras.shadowRoot.querySelector("tbody")?.textContent ?? "").toContain("Breads");
  expect(await searchToNothing(extras, "White")).toBe(tableNoMatches());
});

it.each([
  ["extras", "saved"],
  ["extras", "refused"],
  ["options", "saved"],
  ["options", "refused"],
] as const)(
  "keeps %s delete open through two delivered Escapes, then %s",
  async (kind, outcome) => {
    let resolve!: () => void;
    let reject!: (error: unknown) => void;
    const write = vi.fn(
      () =>
        new Promise<void>((done, fail) => {
          resolve = done;
          reject = fail;
        }),
    );
    const client = api(
      kind === "extras" ? { deleteExtraList: write } : { deleteOptionList: write },
    );
    const el = await mount(client, kind);
    await clickInTable(
      el,
      kind === "extras" ? "extra-lists" : "option-lists",
      kind === "extras" ? "delete-extra-e1" : "delete-option-o1",
    );
    const dialog = deleteDialog(el);
    const modal = dialog.shadowRoot!.querySelector("wt-modal")!;
    await vi.waitFor(() => expect(confirmDelete(el).disabled).toBe(false));
    const closed = vi.fn();
    dialog.addEventListener("wt-close", closed);
    await userEvent.click(confirmDelete(el));
    await el.updateComplete;
    expect(write).toHaveBeenCalledExactlyOnceWith(kind === "extras" ? "e1" : "o1");
    expect(document.activeElement).toBe(document.body);
    const native = modal.shadowRoot!.querySelector("dialog")!;
    for (let press = 0; press < 2; press++) {
      await userEvent.keyboard("{Escape}");
      await closeReportsDelivered();
      expect(native.open).toBe(true);
      expect(dialog.impact?.target.name).toBe(kind === "extras" ? extraList.name : optionList.name);
      expect(closed).not.toHaveBeenCalled();
    }
    if (outcome === "saved") {
      const delivered = dialogClosed(modal);
      resolve();
      await delivered;
      expect(modal.open).toBe(false);
      await vi.waitFor(() =>
        expect(
          kind === "extras" ? client.listExtraLists : client.listOptionLists,
        ).toHaveBeenCalledTimes(2),
      );
    } else {
      reject({ code: "server.internal" });
      await vi.waitFor(async () =>
        expect(
          (await formMessageOf(dialog.shadowRoot!.querySelector("wt-form-actions")!))?.textContent,
        ).toContain(codeMessage("server.internal")),
      );
      expect(native.open).toBe(true);
      expect(confirmDelete(el).disabled).toBe(false);
      const delivered = dialogClosed(dialog);
      await userEvent.keyboard("{Escape}");
      await delivered;
      expect(modal.open).toBe(false);
    }
  },
);
