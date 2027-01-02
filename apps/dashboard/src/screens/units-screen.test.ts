import "@waitron/dashboard-kit/src/testing/page-language.js";
import { tableDefaultWords } from "@waitron/ui/src/i18n/table-strings.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { LiveData, tableNoMatches } from "@waitron/dashboard-kit";
import { page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DashboardApi } from "../api/client.js";
import type { ProductUsingUnit, Unit, UnitWithProductCount } from "../api/catalog-api.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import type { WtCombobox } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { rowBlankSpot } from "@waitron/ui/src/test-helpers.js";
import {
  chooseOption,
  chooseOptions,
  expectFiltersFirst,
  expectRowMenusOnScreen,
  formMessageOf,
  tableSearchInput,
} from "@waitron/ui/src/test-helpers.js";
import type { UnitsScreen } from "./units-screen.js";
import "./units-screen.js";

const initialLanguage = document.documentElement.lang;
const initialUrl = location.href;
afterEach(() => {
  document.documentElement.lang = initialLanguage;
  cleanupWidgets();
  history.replaceState(null, "", initialUrl);
});
// The table remembers its sort and precision filter in sessionStorage under waitron.units.table; a
// value left by an earlier test would make the first-visit assertions order-dependent.
beforeEach(() => sessionStorage.clear());
beforeEach(() => page.viewport(1280, 844));
// The column chooser remembers its choice in localStorage, which outlives a test.
beforeEach(() => localStorage.removeItem("waitron.units.table:columns"));
afterEach(() => localStorage.removeItem("waitron.units.table:columns"));
// Some tests pin the reader locale so the precision marker or a translated string can be asserted;
// restore the file's default (es-ES) afterwards so later tests are unaffected.
afterEach(() => setLocale("es-ES"));

const units: UnitWithProductCount[] = [
  {
    staffName: "Portion",
    staffAbbreviation: "srv",
    id: "u1",
    name: { es: "unidad", en: "each" },
    abbreviation: { es: "ud", en: "ea" },
    precision: 0,
    productCount: 15,
  },
  {
    staffName: "Kilogram",
    staffAbbreviation: "kg",
    id: "u2",
    name: { es: "kilogramo", en: "kilogram" },
    abbreviation: { es: "kg", en: "kg" },
    precision: 3,
    productCount: 0,
  },
];

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  const getUnitDeleteImpact =
    overrides.getUnitDeleteImpact ??
    vi.fn(async (id: string) => ({
      target: { id, name: units.find((unit) => unit.id === id)?.staffName ?? id },
      refusals: [],
      ends: [],
      removes: [],
    }));
  return {
    liveData: new LiveData(),
    background: {
      getUnitDeleteImpact,
      listUnitsWithProductCounts: vi.fn().mockResolvedValue(units),
      getContentLanguages: vi
        .fn()
        .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "en"] }),
    },
    listUnitsWithProductCounts: vi.fn().mockResolvedValue(units),
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "en"] }),
    createUnit: vi.fn().mockResolvedValue({
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: "u3",
      name: { es: "box" },
      abbreviation: { es: "cj" },
      precision: 0,
    }),
    listUnitProducts: vi.fn().mockResolvedValue([]),
    getUnitDeleteImpact,
    getUnitAttachedExtrasCount: vi.fn().mockResolvedValue({ dishCount: 0 }),
    updateUnit: vi.fn().mockResolvedValue(units[0]),
    deleteUnit: vi.fn().mockResolvedValue(undefined),
    reassignProductsUnit: vi.fn().mockResolvedValue([]),
    ...overrides,
  } as unknown as DashboardApi;
}

const inUseProducts: ProductUsingUnit[] = [
  { id: "p1", name: "Coffee", active: true },
  { id: "p2", name: "Tea", active: false },
];

function inUseApi(products = inUseProducts): DashboardApi {
  return stubApi({
    listUnitProducts: vi.fn().mockResolvedValue(products),
  });
}

async function openInUseModal(el: UnitsScreen): Promise<HTMLElement & { open: boolean }> {
  el.shadowRoot!.querySelector("wt-data-table")!
    .shadowRoot!.querySelector<HTMLElement>("[data-test=products-u1]")!
    .click();
  await flush(el);
  return el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>(
    "[data-test=in-use-dialog]",
  )!;
}

async function enableProductSelection(el: UnitsScreen, dialog: HTMLElement): Promise<void> {
  dialog.querySelector<HTMLElement>("[data-test=select-products]")!.click();
  await el.updateComplete;
  await dialog.querySelector("wt-data-table")!.updateComplete;
}

const moveAction = (dialog: HTMLElement) =>
  dialog
    .querySelector("wt-selecting-header")!
    .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=move-products]")!;

async function openMovePicker(el: UnitsScreen, dialog: HTMLElement) {
  await userEvent.click(moveAction(dialog));
  const picker = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>(
    "[data-test=move-unit-dialog]",
  )!;
  expect(picker.open).toBe(true);
  return picker;
}

async function flush(el: UnitsScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

async function mount(api = stubApi()): Promise<UnitsScreen> {
  const { el } = await mountWidget<UnitsScreen>("dashboard-units-screen", { api });
  await flush(el);
  return el;
}

async function mountWith(list: Unit[]): Promise<UnitsScreen> {
  return mount(
    stubApi({
      listUnitsWithProductCounts: vi
        .fn()
        .mockResolvedValue(list.map((unit) => ({ productCount: 0, ...unit }))),
    }),
  );
}

/** The search box is in wt-data-table's shadow root. */
async function typeTableSearch(el: UnitsScreen, value: string): Promise<void> {
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  const search = tableSearchInput(table.shadowRoot!);
  search.value = value;
  search.dispatchEvent(new Event("input"));
  await el.updateComplete;
  await table.updateComplete;
}

function listedKeys(el: UnitsScreen): string[] {
  return [
    ...el
      .shadowRoot!.querySelector("wt-data-table")!
      .shadowRoot!.querySelectorAll("tr[data-row-key]"),
  ].map((row) => row.getAttribute("data-row-key")!);
}

/** The rendered text of a unit's precision cell (column order: name, abbreviation, precision). */
function precisionCellText(el: UnitsScreen, id: string): string {
  const row = el
    .shadowRoot!.querySelector("wt-data-table")!
    .shadowRoot!.querySelector(`tr[data-row-key="${id}"]`)!;
  return row.querySelectorAll("td")[2]!.textContent!.trim();
}

describe("units-screen", () => {
  it("offers selection only after Select is pressed in the in-use products table", async () => {
    const el = await mount(inUseApi());
    const dialog = await openInUseModal(el);
    const table = dialog.querySelector("wt-data-table")!;
    expect(table.selectable).toBe(false);
    expect(table.shadowRoot!.querySelector("[data-test=select-p1]")).toBeNull();
    dialog.querySelector<HTMLElement>("[data-test=select-products]")!.click();
    await el.updateComplete;
    await table.updateComplete;
    expect(table.selectable).toBe(true);
    expect(table.shadowRoot!.querySelector("[data-test=select-p1]")).not.toBeNull();
  });

  it("passes the Units count to the bar and keeps the pop-up open on Cancel", async () => {
    setLocale("en-GB");
    const el = await mount(inUseApi());
    const dialog = await openInUseModal(el);
    await enableProductSelection(el, dialog);
    const table = dialog.querySelector("wt-data-table")!;
    const bar = table.querySelector("wt-selecting-header")!;
    const selectedCount = () => bar.shadowRoot!.querySelector("[role=status]")!.textContent?.trim();
    expect(selectedCount()).toBe("0 selected");
    expect(moveAction(dialog).disabled).toBe(true);
    await userEvent.click(table.shadowRoot!.querySelector("[data-test=select-p1]")!);
    await bar.updateComplete;
    expect(selectedCount()).toBe("1 selected");
    await userEvent.click(bar.shadowRoot!.querySelector('[part="cancel"]')!);
    await el.updateComplete;
    expect(dialog.open).toBe(true);
    expect(bar.open).toBe(false);
    expect(table.selectable).toBe(false);
    expect(el.shadowRoot!.activeElement?.getAttribute("data-test")).toBe("select-products");
    await enableProductSelection(el, dialog);
    expect(selectedCount()).toBe("0 selected");
  });

  it("keeps Move to where it is when one ticked product becomes two", async () => {
    const before = currentLocale();
    setLocale("es-ES");
    onTestFinished(() => setLocale(before));
    const el = await mount(
      inUseApi(["p1", "p2"].map((id) => ({ id, name: `Product ${id}`, active: true }))),
    );
    const dialog = await openInUseModal(el);
    await enableProductSelection(el, dialog);
    const table = dialog.querySelector("wt-data-table")!;
    const bar = table.querySelector("wt-selecting-header")!;
    const lefts: number[] = [];
    for (const id of ["p1", "p2"]) {
      await userEvent.click(table.shadowRoot!.querySelector(`[data-test=select-${id}]`)!);
      await bar.updateComplete;
      lefts.push(moveAction(dialog).getBoundingClientRect().left);
    }
    expect(bar.label).toBe("2 seleccionados");
    // Chromium rounds each piece of text up to a 64th of a pixel.
    expect(Math.abs(lefts[1]! - lefts[0]!)).toBeLessThan(0.05);
  });

  it("clears a filled Products search before Escape cancels the ticks", async () => {
    const el = await mount(inUseApi());
    const dialog = await openInUseModal(el);
    await enableProductSelection(el, dialog);
    const table = dialog.querySelector("wt-data-table")!;
    await userEvent.click(
      table.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-p1]")!,
    );
    const search = dialog.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
    await userEvent.fill(page.elementLocator(search), "Coffee");
    expect(keysOf(table)).toEqual(["p1"]);
    await userEvent.keyboard("{Escape}");
    await el.updateComplete;
    await table.updateComplete;
    expect(search.value).toBe("");
    expect(keysOf(table)).toEqual(["p1", "p2"]);
    expect(table.selected).toEqual(["p1"]);
    expect(table.selectable).toBe(true);
    await userEvent.keyboard("{Escape}");
    await el.updateComplete;
    await table.updateComplete;
    expect(table.selected).toEqual([]);
    expect(table.selectable).toBe(false);
    expect(dialog.open).toBe(true);
    expect(el.shadowRoot!.activeElement?.getAttribute("data-test")).toBe("select-products");
  });

  it("shows the staff name and searches all names and abbreviations", async () => {
    setLocale("es-ES");
    const el = await mount();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    expect(table.shadowRoot!.querySelector('[data-row-key="u1"]')).toBeTruthy();
    expect(table.shadowRoot!.textContent).toContain("Kilogram");
    expect(table.shadowRoot!.textContent).toContain("Portion");
    await typeTableSearch(el, "kilogramo");
    expect(listedKeys(el)).toEqual(["u2"]);
    // The abbreviation is searchable too: "ud" is only unidad's abbreviation.
    await typeTableSearch(el, "ud");
    expect(listedKeys(el)).toEqual(["u1"]);
    await typeTableSearch(el, "ea");
    expect(listedKeys(el)).toEqual(["u1"]);
    await typeTableSearch(el, "srv");
    expect(listedKeys(el)).toEqual(["u1"]);
  });

  it("puts the create button in the header, not a toolbar", async () => {
    const el = await mount();
    const create = el.shadowRoot!.querySelector("[data-test=create]")!;
    expect(create.closest(".header-actions")).not.toBeNull();
    expect(create.closest(".heading")?.nextElementSibling?.localName).toBe("wt-data-table");
    expect(
      el.shadowRoot!.querySelector("wt-data-table")!.getBoundingClientRect().top -
        el.shadowRoot!.querySelector(".heading")!.getBoundingClientRect().bottom,
    ).toBeGreaterThan(0);
    expect(el.shadowRoot!.querySelector(".toolbar")).toBeNull();
  });

  it("offers one Add unit button from the heading when the table is empty", async () => {
    setLocale("es-ES");
    const el = await mountWith([]);
    expect(el.shadowRoot!.querySelectorAll('[data-test="create"]')).toHaveLength(1);
    const button = el.shadowRoot!.querySelector<HTMLElement>('.heading [data-test="create"]')!;
    expect(button.textContent!.trim()).toBe("Añadir unidad");
    button.click();
    await el.updateComplete;
    const form = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    expect(form.open).toBe(true);
    await form.updateComplete;
    expect(form.shadowRoot!.querySelector("wt-modal")!.getAttribute("heading")).toBe(
      "Añadir unidad",
    );
  });

  it("draws no create button in the table once units exist", async () => {
    const el = await mount();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    expect(table.querySelector(":scope > [slot=empty-action]")).toBeNull();
  });

  it("returns focus to the header's create button after saving the first unit", async () => {
    const made: Unit = {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: "u3",
      name: { es: "box" },
      abbreviation: { es: "cj" },
      precision: 0,
    };
    const api = stubApi({ listUnitsWithProductCounts: vi.fn().mockResolvedValue([]) });
    (api.background.listUnitsWithProductCounts as ReturnType<typeof vi.fn>).mockResolvedValue([
      { ...made, productCount: 0 },
    ]);
    const el = await mount(api);
    el.shadowRoot!.querySelector<HTMLElement>('.heading [data-test="create"]')!.click();
    await el.updateComplete;
    el.shadowRoot!.querySelector("dashboard-unit-form")!.dispatchEvent(
      new CustomEvent("wt-submit", {
        detail: { value: { name: { es: "box" }, precision: 0 } },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(el.shadowRoot!.activeElement).toBe(
      el.shadowRoot!.querySelector(".header-actions [data-test=create]"),
    );
  });

  it("returns focus to the heading's create button after cancelling on an empty list", async () => {
    const el = await mountWith([]);
    const button = el.shadowRoot!.querySelector<HTMLElement>('.heading [data-test="create"]')!;
    button.click();
    await el.updateComplete;
    el.shadowRoot!.querySelector("dashboard-unit-form")!.dispatchEvent(
      new CustomEvent("wt-cancel", { detail: {}, bubbles: true, composed: true }),
    );
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(el.shadowRoot!.activeElement).toBe(button);
  });

  it.each(["es-ES", "en"])(
    "says the dashboard's one no-matches sentence when a search hides every unit (%s)",
    async (locale) => {
      setLocale(locale);
      const el = await mount();
      await typeTableSearch(el, "zzz-nothing");
      expect(listedKeys(el)).toEqual([]);
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      expect(table.shadowRoot!.querySelector(".empty .message")!.textContent).toBe(
        tableNoMatches(locale),
      );
    },
  );

  it("makes the units table searchable", async () => {
    const el = await mount();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    expect(table.searchable).toBe(true);
    await table.updateComplete;
    expect(table.shadowRoot!.querySelector(".table-search")).not.toBeNull();
  });

  it("shows a unit's abbreviation in its own column", async () => {
    setLocale("es-ES");
    const el = await mount();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    expect(table.shadowRoot!.textContent).toContain(t("units.abbreviation"));
    expect(table.shadowRoot!.textContent).toContain("kg");
  });

  it("renders decimal places with a localized staff abbreviation example", async () => {
    const litre: Unit = {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: "u",
      name: { es: "Litro" },
      abbreviation: { es: "l" },
      precision: 3,
    };
    setLocale("es-ES");
    expect(precisionCellText(await mountWith([litre]), "u")).toMatch(/^3\s*\(1,250 su\)$/);
    cleanupWidgets();
    setLocale("en-GB");
    expect(precisionCellText(await mountWith([{ ...litre }]), "u")).toMatch(/^3\s*\(1\.250 su\)$/);
    cleanupWidgets();
    expect(precisionCellText(await mountWith([{ ...litre, precision: 0 }]), "u")).toMatch(
      /^0\s*\(250 su\)$/,
    );
  });

  it.each([
    ["en-GB", "Any"],
    ["es-ES", "Cualquiera"],
  ])("filters the list by the displayed number of decimal places in %s", async (locale, any) => {
    setLocale(locale);
    const el = await mount();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const filter = table.shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[data-filter="precision"]',
    )!;
    const optionLabels = filter.options.map((o) => o.label);
    expect(optionLabels).toEqual([any, "0", "3"]);
    if (locale === "es-ES")
      expect([filter.searchPlaceholder, filter.noResultsLabel]).toEqual([
        "Buscar",
        "Sin resultados",
      ]);
    await chooseOptions(filter, ["3"]);
    await el.updateComplete;
    await table.updateComplete;
    expect(listedKeys(el)).toEqual(["u2"]);
  });

  it("narrows the list to the units of any chosen precision and shows both values", async () => {
    const box: Unit = {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: "u3",
      name: { es: "box" },
      abbreviation: { es: "cj" },
      precision: 2,
    };
    const el = await mountWith([...units, box]);
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const filter = table.shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[data-filter="precision"]',
    )!;
    expect(filter.multiple).toBe(true);
    await chooseOptions(filter, ["0", "3"]);
    await table.updateComplete;
    expect(listedKeys(el)).toEqual(["u2", "u1"]);
    expect(filter.shadowRoot!.querySelector(".value")!.textContent!.trim()).toBe("0, 3");
  });

  it("names the Filters panel and its always visible precision choice in Spanish", async () => {
    setLocale("es-ES");
    const el = await mount();
    const root = el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
    expect(root.querySelector(".filters-trigger")!.getAttribute("aria-label")).toBe("Filtros");
    expect(root.querySelector(".filters-clear-all")!.textContent).toContain("Borrar todo");
    expect(root.querySelector(".filter-section h3")!.textContent).toBe("Decimales");
    expect(root.querySelector("wt-combobox.table-filter")!.getAttribute("placeholder")).toBe(
      "Cualquiera",
    );
    expect(root.querySelector(".filter-clear")).toBeNull();
  });

  it("sorts by name ascending on first visit", async () => {
    setLocale("es-ES");
    const el = await mount();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    expect(table.sortKey).toBe("name");
    expect(table.sortDirection).toBe("ascending");
    // es content: "kilogramo" sorts before "unidad".
    expect(listedKeys(el)).toEqual(["u2", "u1"]);
  });

  it("restores a stored sort and precision filter from sessionStorage", async () => {
    setLocale("es-ES");
    sessionStorage.setItem(
      "waitron.units.table",
      JSON.stringify({
        sortKey: "name",
        sortDirection: "descending",
        filters: { precision: ["3"] },
      }),
    );
    const el = await mount();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    expect(table.sortDirection).toBe("descending");
    // The stored precision filter keeps only the precision-3 unit.
    expect(listedKeys(el)).toEqual(["u2"]);
  });

  it("drops a precision filter stored as one value, as views saved before it took several did", async () => {
    setLocale("es-ES");
    sessionStorage.setItem("waitron.units.table", JSON.stringify({ filters: { precision: "3" } }));
    const el = await mount();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    expect(listedKeys(el)).toEqual(["u2", "u1"]);
    expect(JSON.parse(sessionStorage.getItem("waitron.units.table")!).filters ?? {}).toEqual({});
  });

  it("offers every column but the unit's name and its actions in the column chooser, and remembers a hidden one", async () => {
    const el = await mount();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const root = table.shadowRoot!;
    expect(root.querySelector(".columns-trigger")!.getAttribute("aria-label")).toBe(
      tableDefaultWords(currentLocale()).customiseColumns,
    );
    const boxes = [...root.querySelectorAll<HTMLInputElement>("input[data-column]")];
    expect(boxes.map((box) => [box.dataset.column, box.checked])).toEqual([
      ["abbreviation", true],
      ["precision", true],
      ["measure", true],
      ["products", true],
    ]);
    const headerTexts = () =>
      [...root.querySelectorAll("thead th")].map((th) => th.textContent!.trim());
    expect(headerTexts()).toContain(t("units.abbreviation"));
    const box = boxes[0]!;
    box.checked = false;
    box.dispatchEvent(new Event("change"));
    await table.updateComplete;
    expect(headerTexts()).not.toContain(t("units.abbreviation"));
    expect(JSON.parse(localStorage.getItem("waitron.units.table:columns")!)).toEqual({
      abbreviation: false,
    });
  });

  it("anchors the row menu inside its trailing edge, start-aligns the buttons and draws Delete as dangerous", async () => {
    const el = await mount();
    const menu = el
      .shadowRoot!.querySelector("wt-data-table")!
      .shadowRoot!.querySelector("wt-row-actions")!;
    expect(menu.align).toBe("end");
    const buttons = [...menu.querySelectorAll("wt-button")];
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      await button.updateComplete;
      expect(button.variant).toBe(
        button.getAttribute("data-test")?.startsWith("delete-") ? "danger" : "secondary",
      );
      expect(getComputedStyle(button.shadowRoot!.querySelector("button")!).justifyContent).toBe(
        "start",
      );
    }
  });

  it("blocks duplicate submissions and closes after a successful create", async () => {
    let resolveCreate!: (unit: Unit) => void;
    const createUnit: DashboardApi["createUnit"] = vi.fn(
      () => new Promise<Unit>((resolve) => (resolveCreate = resolve)),
    );
    const api = stubApi({ createUnit });
    const el = await mount(api);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=create]")!.click();
    await el.updateComplete;
    const form = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    const submit = new CustomEvent("wt-submit", {
      detail: { value: { name: { es: "box" }, precision: 0 } },
      bubbles: true,
      composed: true,
    });
    form.dispatchEvent(submit);
    form.dispatchEvent(submit);
    expect(api.createUnit).toHaveBeenCalledTimes(1);
    resolveCreate({
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: "u3",
      name: { es: "box" },
      abbreviation: { es: "cj" },
      precision: 0,
    });
    await flush(el);
    expect(form.open).toBe(false);
  });

  /** Opens Add unit, submits it and lets the stubbed refusal land. */
  async function refusedCreate(refusal: unknown) {
    const createUnit = vi.fn().mockRejectedValue(refusal);
    const el = await mount(stubApi({ createUnit }));
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=create]")!.click();
    await el.updateComplete;
    const form = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    await form.updateComplete;
    for (const [testId, value] of [
      ["staffName", "Staff unit"],
      ["staffAbbreviation", "su"],
      ["name-es", "box"],
      ["abbreviation-es", "cj"],
    ])
      form
        .shadowRoot!.querySelector(`[data-test=${testId}]`)!
        .dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    await chooseOption(form.shadowRoot!.querySelector("wt-combobox[name=precision]")!, "2");
    await form.updateComplete;
    form.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    await flush(el);
    expect(createUnit).toHaveBeenCalledWith({
      staffName: "Staff unit",
      staffAbbreviation: "su",
      name: { es: "box" },
      abbreviation: { es: "cj" },
      precision: 2,
      measure: false,
    });
    await form.updateComplete;
    const message = await formMessageOf(form.shadowRoot!.querySelector("wt-form-actions")!);
    return {
      el,
      form,
      bottom: message?.textContent?.trim() ?? "",
      fieldError: (testId: string) =>
        form.shadowRoot!.querySelector(`[data-test=${testId}]`)!.getAttribute("error"),
    };
  }

  it("retains the editor on a failed write and says why inside it", async () => {
    const { el, form, bottom } = await refusedCreate({ code: "server.internal" });
    expect(form.open).toBe(true);
    expect(bottom).toBe(codeMessage("server.internal"));
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  });

  it("places server validation beside the offending field", async () => {
    const { form, bottom } = await refusedCreate({ code: "unit.precision_invalid" });
    expect(form.fieldErrors).toEqual({ precision: codeMessage("unit.precision_invalid") });
    expect(bottom).toBe("");
    expect(
      form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=submit]")!
        .disabled,
    ).toBe(false);
  });

  it("puts a refused abbreviation beside the abbreviation, not the name", async () => {
    const { bottom, fieldError } = await refusedCreate({
      code: "unit.translation_required",
      params: { field: "abbreviation", language: "es" },
    });
    expect(fieldError("abbreviation-es")).toBe(codeMessage("unit.translation_required"));
    expect(fieldError("name-es")).toBe("");
    expect(bottom).toBe("");
  });

  it("puts a refused translation beside the language the server named, not the form's first", async () => {
    const { bottom, fieldError } = await refusedCreate({
      code: "unit.translation_required",
      params: { field: "name", language: "en" },
    });
    expect(fieldError("name-en")).toBe(codeMessage("unit.translation_required"));
    expect(fieldError("name-es")).toBe("");
    expect(bottom).toBe("");
  });

  it("keeps the editor closed when refresh fails after a successful write", async () => {
    const background = {
      listUnitsWithProductCounts: vi.fn().mockRejectedValue({ code: "server.internal" }),
      getContentLanguages: vi
        .fn()
        .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "en"] }),
    };
    const api = stubApi({ background } as unknown as Partial<DashboardApi>);
    const el = await mount(api);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=create]")!.click();
    await el.updateComplete;
    const form = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    form.dispatchEvent(
      new CustomEvent("wt-submit", {
        detail: { value: { name: { es: "box" }, precision: 0 } },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    expect(form.open).toBe(false);
    expect(unitsTable(el).shadowRoot!.querySelector("[role=alert]")).toBeTruthy();
  });

  it("uses the passive client for live refresh and restores focus after Cancel", async () => {
    const api = stubApi();
    const el = await mount(api);
    const create = el.shadowRoot!.querySelector<HTMLElement>("[data-test=create]")!;
    create.focus();
    create.click();
    await el.updateComplete;
    el.shadowRoot!.querySelector("dashboard-unit-form")!.dispatchEvent(
      new CustomEvent("wt-cancel", { detail: {}, bubbles: true, composed: true }),
    );
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(el.shadowRoot!.activeElement).toBe(create);

    api.liveData.invalidate([{ type: "units", id: "u1" }]);
    await flush(el);
    expect(api.background.listUnitsWithProductCounts).toHaveBeenCalled();
  });

  it("opens a modal listing the products with their status", async () => {
    const el = await mount(inUseApi());
    const dialog = await openInUseModal(el);
    expect(dialog.open).toBe(true);
    expect(unitsTable(el).shadowRoot!.querySelector("[role=alert]")).toBeNull();
    const productTable = dialog.querySelector("wt-data-table")!;
    expect((productTable.rows as ProductUsingUnit[]).map((product) => product.id)).toEqual([
      "p1",
      "p2",
    ]);
    expect(productTable.shadowRoot!.textContent).toContain("Coffee");
    // The Status column reuses the product Active/Archived labels (es-ES is the test locale).
    expect(
      productTable.shadowRoot!.querySelector('[data-sort="status"]')!.textContent!.trim(),
    ).toBe("Estado");
    const rowText = (id: string) =>
      productTable.shadowRoot!.querySelector(`tr[data-row-key="${id}"]`)!.textContent!;
    expect(rowText("p1")).toContain("Activo");
    expect(rowText("p1")).not.toContain("Eliminado");
    expect(rowText("p2")).toContain("Eliminado");
    expect(rowText("p2")).not.toContain("Inactivo");
    await enableProductSelection(el, dialog);
    // Each row's checkbox is the only place a screen reader hears which product it is ticking.
    expect(
      productTable.shadowRoot!.querySelector('[data-test="select-p1"]')!.getAttribute("aria-label"),
    ).toBe(`${t("units.select_product")}: Coffee`);
  });

  it("filters the product list in the modal", async () => {
    const el = await mount(inUseApi());
    const dialog = await openInUseModal(el);
    dialog
      .querySelector("[data-test=in-use-search]")!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "tea" }, bubbles: true, composed: true }),
      );
    await el.updateComplete;
    const productTable = dialog.querySelector("wt-data-table")!;
    await productTable.updateComplete;
    expect(
      [...productTable.shadowRoot!.querySelectorAll("tr[data-row-key]")].map((row) =>
        row.getAttribute("data-row-key"),
      ),
    ).toEqual(["p2"]);
  });

  it("finds every word in any order, ignoring accents, with the closest matches first whatever the sort", async () => {
    const el = await mount(
      inUseApi([
        { id: "p-ginger", name: "Fresh Ginger", active: true },
        { id: "p-gt", name: "Gin & Tónic", active: true },
        { id: "p-pink", name: "Pink Gin", active: false },
      ]),
    );
    const dialog = await openInUseModal(el);
    const productTable = dialog.querySelector("wt-data-table")!;
    const searchFor = async (value: string) => {
      dialog
        .querySelector("[data-test=in-use-search]")!
        .dispatchEvent(
          new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
        );
      await el.updateComplete;
      await productTable.updateComplete;
    };
    const drawn = () =>
      [...productTable.shadowRoot!.querySelectorAll("tr[data-row-key]")].map((row) =>
        row.getAttribute("data-row-key")!,
      );
    await searchFor("tonic gin");
    expect(drawn()).toEqual(["p-gt"]);
    await searchFor("&");
    expect(drawn()).toEqual([]);
    await searchFor("gin");
    expect(drawn()).toEqual(["p-gt", "p-pink", "p-ginger"]);
    for (const heading of ["name", "name", "status"]) {
      productTable.shadowRoot!.querySelector<HTMLElement>(`[data-sort="${heading}"]`)!.click();
      await productTable.updateComplete;
      expect(drawn(), heading).toEqual(["p-gt", "p-pink", "p-ginger"]);
    }
    await searchFor("gin ");
    expect(drawn()).toEqual(["p-gt", "p-pink"]);
    // With no search the Status sort the clicks chose does reorder the rows.
    await searchFor("");
    expect(drawn()).toEqual(["p-pink", "p-ginger", "p-gt"]);
  });

  it("keeps the modal table's columns through a typed search, and draws new ones when the language changes", async () => {
    setLocale("es-ES");
    const el = await mount(inUseApi());
    const dialog = await openInUseModal(el);
    const productTable = dialog.querySelector("wt-data-table")!;
    await productTable.updateComplete;
    const columns = productTable.columns;
    const rowKey = productTable.rowKey;
    dialog
      .querySelector("[data-test=in-use-search]")!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "cof" }, bubbles: true, composed: true }),
      );
    await el.updateComplete;
    await productTable.updateComplete;
    expect(productTable.columns).toBe(columns);
    expect(productTable.rowKey).toBe(rowKey);
    setLocale("en-GB");
    el.requestUpdate();
    await el.updateComplete;
    await productTable.updateComplete;
    expect(productTable.columns).not.toBe(columns);
    expect(
      productTable.shadowRoot!.querySelector('[data-sort="status"]')!.textContent!.trim(),
    ).toBe(t("units.status"));
    expect(t("units.status")).not.toBe("Estado");
  });

  it("says the dashboard's one no-matches sentence when the modal's search hides every product", async () => {
    const el = await mount(inUseApi());
    const dialog = await openInUseModal(el);
    dialog.querySelector("[data-test=in-use-search]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "zzz-nothing" },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    const productTable = dialog.querySelector("wt-data-table")!;
    await productTable.updateComplete;
    expect(productTable.shadowRoot!.querySelectorAll("tr[data-row-key]")).toHaveLength(0);
    expect(productTable.shadowRoot!.querySelector(".empty .message")!.textContent).toBe(
      tableNoMatches(),
    );
  });

  it("opens a product from the single draggable link in its row", async () => {
    const el = await mount(inUseApi());
    const dialog = await openInUseModal(el);
    const edits = recordEdits(el);
    const table = dialog.querySelector("wt-data-table")!;
    await table.updateComplete;
    const row = table.shadowRoot!.querySelector('tr[data-row-key="p1"]')!;
    const link = page.getByRole("link", { name: `${t("action.edit")}: ${inUseProducts[0]!.name}` });
    await expect.element(link).toHaveAttribute("href", "/products/product/p1");
    expect([...row.querySelectorAll("button, wt-button, a:not([tabindex='-1'])")]).toEqual([
      link.element(),
    ]);
    expect(link.element()).toHaveProperty("draggable", true);
    await link.click();
    expect(edits.map((event) => event.detail)).toEqual([{ productId: "p1" }]);
  });

  function recordEdits(el: UnitsScreen): CustomEvent[] {
    const edits: CustomEvent[] = [];
    el.addEventListener("wt-edit-product", (event) => edits.push(event as CustomEvent));
    return edits;
  }

  async function inUseRow(dialog: HTMLElement, key: string) {
    const table = dialog.querySelector("wt-data-table")!;
    await table.updateComplete;
    const row = table.shadowRoot!.querySelector<HTMLElement>(`tbody tr[data-row-key="${key}"]`)!;
    const cells = row.querySelectorAll<HTMLElement>("td");
    const spot = await rowBlankSpot(cells[cells.length - 2]!, (box) => ({
      x: box.width - 6,
      y: 2,
    }));
    return { row, ...spot };
  }

  it("opens a product's editor from a click on the blank space of its Status cell", async () => {
    const el = await mount(inUseApi());
    const dialog = await openInUseModal(el);
    const edits = recordEdits(el);
    const { button, click } = await inUseRow(dialog, "p2");
    expect(button.getAttribute("aria-label")).toBe(`${t("action.edit")}: Tea`);
    await click();
    expect(edits.map((event) => event.detail)).toEqual([{ productId: "p2" }]);
  });

  it("still opens a product from its row while selecting products", async () => {
    const el = await mount(inUseApi());
    const dialog = await openInUseModal(el);
    await enableProductSelection(el, dialog);
    const edits = recordEdits(el);
    const { click } = await inUseRow(dialog, "p1");
    await click();
    expect(edits.map((event) => event.detail)).toEqual([{ productId: "p1" }]);
  });

  it("ticks a product's selection box without opening the product", async () => {
    const el = await mount(inUseApi());
    const dialog = await openInUseModal(el);
    await enableProductSelection(el, dialog);
    const edits = recordEdits(el);
    const { row } = await inUseRow(dialog, "p1");
    await userEvent.click(row.querySelector<HTMLInputElement>("input[type=checkbox]")!);
    await el.updateComplete;
    expect(row.querySelector<HTMLInputElement>("input[type=checkbox]")!.checked).toBe(true);
    expect(edits).toEqual([]);
  });

  it("shows an empty state and refreshes counts after the last product is reassigned", async () => {
    const reassignProductsUnit = vi.fn().mockResolvedValue([]);
    const api = stubApi({
      listUnitProducts: vi.fn().mockResolvedValue([inUseProducts[0]]),
      reassignProductsUnit,
    });
    const el = await mount(api);
    vi.mocked(api.background.listUnitsWithProductCounts).mockResolvedValue([
      { ...units[0]!, productCount: 0 },
      { ...units[1]!, productCount: 1 },
    ]);
    const dialog = await openInUseModal(el);
    await enableProductSelection(el, dialog);
    dialog
      .querySelector("wt-data-table")!
      .shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-p1]")!
      .click();
    await el.updateComplete;
    const picker = await openMovePicker(el, dialog);
    await chooseOption(picker.querySelector("wt-combobox")!, "u2");
    await el.updateComplete;
    await userEvent.click(picker.querySelector<HTMLElement>("[data-test=change-unit]")!);
    await flush(el);
    expect(reassignProductsUnit).toHaveBeenCalledWith("u1", ["p1"], "u2");
    const emptied = dialog.querySelector<
      HTMLElement & { rows: unknown[]; emptyMessage: string; selectable: boolean }
    >("wt-data-table")!;
    expect(emptied.rows).toEqual([]);
    expect(emptied.selectable).toBe(false);
    expect(emptied.emptyMessage).toBe(t("units.in_use_empty"));
    await vi.waitFor(() =>
      expect(emptied.shadowRoot!.textContent).toContain(t("units.in_use_empty")),
    );
    expect(dialog.querySelector("[data-test=select-products]")).toBeNull();

    const table = unitsTable(el);
    await vi.waitFor(() =>
      expect(table.shadowRoot!.querySelector("[data-test=products-u1]")?.textContent).toContain(
        "(0)",
      ),
    );
    expect(table.shadowRoot!.querySelector("[data-test=products-u2]")?.textContent).toContain(
      "(1)",
    );
    expect(api.deleteUnit).not.toHaveBeenCalled();
    const closed = new Promise((resolve) =>
      dialog.addEventListener("wt-close", resolve, { once: true }),
    );
    await userEvent.keyboard("{Escape}");
    await closed;
    expect(dialog.open).toBe(false);
  });

  it("reassigns the checked products to another unit and refreshes the list", async () => {
    const reassignProductsUnit = vi.fn().mockResolvedValue([inUseProducts[1]]);
    const el = await mount(
      stubApi({
        listUnitProducts: vi.fn().mockResolvedValue(inUseProducts),
        reassignProductsUnit,
      }),
    );
    const dialog = await openInUseModal(el);
    const productTable = dialog.querySelector("wt-data-table")!;
    await enableProductSelection(el, dialog);
    productTable.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-p1]")!.click();
    await el.updateComplete;
    const picker = await openMovePicker(el, dialog);
    await chooseOption(picker.querySelector("wt-combobox")!, "u2");
    await el.updateComplete;
    picker.querySelector<HTMLElement>("[data-test=change-unit]")!.click();
    await flush(el);
    expect(reassignProductsUnit).toHaveBeenCalledWith("u1", ["p1"], "u2");
    expect((productTable.rows as ProductUsingUnit[]).map((product) => product.id)).toEqual(["p2"]);
  });

  it.each([
    ["en-GB", "unit.not_found"],
    ["ca-ES", "unit.target_not_found"],
    ["ca-ES-valencia", "unit.target_not_found"],
  ])("keeps the destination and ticks when a move fails in %s with %s", async (locale, code) => {
    setLocale(locale);
    const el = await mount(
      stubApi({
        listUnitProducts: vi.fn().mockResolvedValue(inUseProducts),
        reassignProductsUnit: vi.fn().mockRejectedValue({ code }),
      }),
    );
    const dialog = await openInUseModal(el);
    await enableProductSelection(el, dialog);
    dialog
      .querySelector("wt-data-table")!
      .shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-p1]")!
      .click();
    await el.updateComplete;
    const picker = await openMovePicker(el, dialog);
    const target = picker.querySelector("wt-combobox")!;
    await chooseOption(target, "u2");
    await el.updateComplete;
    picker.querySelector<HTMLElement>("[data-test=change-unit]")!.click();
    await flush(el);
    expect(picker.querySelector("wt-form-actions")!.error).toBe(codeMessage(code, locale));
    const alert = picker.shadowRoot!.querySelector("[role=alert]")!;
    expect(alert.textContent).toContain(codeMessage(code, locale));
    expect(alert.textContent).not.toContain(t("units.load_error"));
    expect(picker.open).toBe(true);
    expect(target.value).toBe("u2");
    expect(dialog.querySelector("wt-data-table")!.selected).toEqual(["p1"]);
  });

  it.each(["Cancel", "Escape"] as const)(
    "keeps ticks and returns focus after %s in the move picker",
    async (exit) => {
      const el = await mount(inUseApi());
      const dialog = await openInUseModal(el);
      await enableProductSelection(el, dialog);
      const table = dialog.querySelector("wt-data-table")!;
      await userEvent.click(
        table.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-p1]")!,
      );
      // WebKit can activate a button with the pointer without giving that button focus.
      moveAction(dialog).click();
      await el.updateComplete;
      const picker = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>(
        "[data-test=move-unit-dialog]",
      )!;
      expect(picker.open).toBe(true);
      const target = picker.querySelector("wt-combobox")!;
      await expect
        .poll(() => el.shadowRoot!.activeElement?.getAttribute("name"))
        .toBe("reassign-unit");
      await chooseOption(target, "u2");
      if (exit === "Escape") {
        await userEvent.click(target.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!);
        const options = target.shadowRoot!.querySelector("[popover]")!;
        expect(options.matches(":popover-open")).toBe(true);
        await userEvent.keyboard("{Escape}");
        expect(options.matches(":popover-open")).toBe(false);
        expect(picker.open).toBe(true);
      }
      const closed = new Promise((resolve) =>
        picker.addEventListener("wt-close", resolve, { once: true }),
      );
      if (exit === "Cancel")
        await userEvent.click(picker.querySelector<HTMLElement>("[data-test=cancel-unit-move]")!);
      else await userEvent.keyboard("{Escape}");
      await closed;
      await el.updateComplete;
      expect(moveAction(dialog).shadowRoot!.activeElement?.tagName).toBe("BUTTON");
      expect(table.selected).toEqual(["p1"]);
      expect(dialog.open).toBe(true);
      await openMovePicker(el, dialog);
      expect(picker.querySelector("wt-combobox")!.value).toBe("");
    },
  );

  it("keeps Move to and Cancel above the rows when the Products pop-up scrolls", async () => {
    const el = await mount(
      inUseApi(
        Array.from({ length: 60 }, (_, i) => ({
          id: `p${i}`,
          name: `Product ${i}`,
          active: true,
        })),
      ),
    );
    const dialog = await openInUseModal(el);
    await enableProductSelection(el, dialog);
    const bar = dialog.querySelector("wt-selecting-header")!;
    const pane = dialog.shadowRoot!.querySelector<HTMLElement>('[part="body"]')!;
    const row = dialog
      .querySelector("wt-data-table")!
      .shadowRoot!.querySelector("tr[data-row-key]")!;
    const before = row.getBoundingClientRect().top;
    const stickyTop = pane.getBoundingClientRect().top;
    expect(bar.getBoundingClientRect().top).toBeGreaterThan(stickyTop);
    pane.scrollTop = 320;
    expect(row.getBoundingClientRect().top).toBeLessThan(before);
    expect(bar.getBoundingClientRect().top).toBeCloseTo(stickyTop, 0);
    expect(moveAction(dialog).checkVisibility()).toBe(true);
    expect(bar.shadowRoot!.querySelector('[part="cancel"]')!.checkVisibility()).toBe(true);
  });

  it("closes the in-use modal without deleting when Cancel is clicked", async () => {
    const el = await mount(inUseApi());
    const dialog = await openInUseModal(el);
    expect(dialog.open).toBe(true);
    const closed = new Promise((resolve) =>
      dialog.addEventListener("wt-close", resolve, { once: true }),
    );
    dialog.querySelector<HTMLElement>("[data-test=cancel-in-use]")!.click();
    await closed;
    expect(dialog.open).toBe(false);
  });

  it("restores focus to the row menu when the in-use modal is cancelled", async () => {
    const el = await mount(inUseApi());
    // Found by row key: the table sorts by name, so u1 is not necessarily the first row.
    const menu = el
      .shadowRoot!.querySelector("wt-data-table")!
      .shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="u1"] wt-row-actions')!;
    const trigger = menu.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
    trigger.focus();
    const dialog = await openInUseModal(el);
    dialog.querySelector<HTMLElement>("[data-test=cancel-in-use]")!.click();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(menu.shadowRoot!.activeElement).toBe(trigger);
  });

  it("opens Edit for the staff unit when a unit row is clicked", async () => {
    setLocale("en-GB");
    const listUnitProducts = vi.fn().mockResolvedValue([{ id: "p1", name: "Soup", active: true }]);
    const el = await mount(stubApi({ listUnitProducts }));
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    // The whole-row activator lives in the first cell of the units table's shadow root.
    const rowAction = table.shadowRoot!.querySelector<HTMLButtonElement>(".row-activate")!;
    expect(rowAction.getAttribute("aria-label")).toBe("Edit Kilogram");
    rowAction.click();
    await flush(el);
    expect(listUnitProducts).not.toHaveBeenCalled();
    const form = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    expect(form.open).toBe(true);
    expect(form.value?.id).toBe("u2");
  });

  it("opens one named draggable row link and restores it with Forward", async () => {
    history.replaceState(null, "", "/units");
    const el = await mount();
    const table = unitsTable(el);
    await table.updateComplete;
    const row = table.shadowRoot!.querySelector('[data-row-key="u1"]')!;
    const links = [...row.querySelectorAll<HTMLAnchorElement>("a.row-activate[href]")];
    expect(links.map((link) => [link.pathname, link.tabIndex])).toEqual([["/units/unit/u1", 0]]);
    const link = links[0]!;
    expect(link.draggable).toBe(true);
    await userEvent.click(link, { position: { x: 8, y: 12 } });
    const form = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    await expect.poll(() => form.value?.id).toBe("u1");
    expect(location.pathname).toBe("/units/unit/u1");
    history.back();
    await expect.poll(() => form.open).toBe(false);
    expect(location.pathname).toBe("/units");
    await expect.poll(() => table.shadowRoot!.activeElement).toBe(link);
    history.forward();
    await expect.poll(() => form.value?.id).toBe("u1");
  });

  it("opens a copied Edit link when a failed list read recovers", async () => {
    history.replaceState(null, "", "/units/unit/u1");
    const api = stubApi({
      listUnitsWithProductCounts: vi.fn().mockRejectedValue(new Error("offline")),
    });
    const el = await mount(api);
    const form = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    expect(form.open).toBe(false);
    expect(location.pathname).toBe("/units/unit/u1");
    api.liveData.invalidate([{ type: "units", id: "u1" }]);
    await expect.poll(() => form.value?.id).toBe("u1");
    const cancel = form.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!;
    cancel.click();
    await expect.poll(() => location.pathname).toBe("/units");
  });

  it("clears a missing unit link after a successful list read", async () => {
    setLocale("en-GB");
    history.replaceState(null, "", "/units/unit/missing");
    const el = await mount();
    await expect.poll(() => location.pathname).toBe("/units");
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        'wt-banner[variant="floating-dismissible"]',
      )?.message,
    ).toBe("This unit is no longer available.");
    expect(listedKeys(el)).toEqual(["u2", "u1"]);
  });

  it("opens Products for a unit from its counted row-menu action", async () => {
    setLocale("en-GB");
    const listUnitProducts = vi.fn().mockResolvedValue(inUseProducts);
    const el = await mount(stubApi({ listUnitProducts }));
    const table = unitsTable(el).shadowRoot!;
    const row = table.querySelector('[data-row-key="u1"]')!;
    expect(table.querySelector('th[part="column-products"][data-numeric]')).not.toBeNull();
    expect(row.querySelector("td[data-numeric]")?.textContent?.trim()).toBe("15");
    const action = row.querySelector<HTMLElement>("[data-test=products-u1]")!;
    expect(action.textContent?.trim()).toBe("Products (15)");
    expect(action.getAttribute("href")).toBe("/units/view/u1");
    expect(row.querySelector("[data-test=edit-u1]")?.getAttribute("href")).toBe("/units/unit/u1");
    action.click();
    await vi.waitFor(() => expect(inUseDialog(el).open).toBe(true));
    expect(listUnitProducts).toHaveBeenCalledExactlyOnceWith("u1");
    expect(inUseDialog(el).getAttribute("heading")).toBe("Products sold in Portion");
    expect(inUseDialog(el).querySelector("wt-data-table")?.getAttribute("aria-label")).toBe(
      "Products sold in this unit",
    );
    expect(inUseDialog(el).querySelector("[data-test=cancel-in-use]")!.textContent?.trim()).toBe(
      "Close",
    );
    expect(inUseDialog(el).querySelector("[data-test=delete-unit]")).toBeNull();
  });

  it.each(["edit", "products"])("opens the draggable %s menu link", async (action) => {
    history.replaceState(null, "", "/units");
    const el = await mount(inUseApi());
    const menu = unitsTable(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
      'tr[data-row-key="u1"] wt-row-actions',
    )!;
    menu.show();
    await menu.updateComplete;
    const link = menu.querySelector<HTMLAnchorElement>(`[data-test=${action}-u1]`)!;
    expect(link.draggable).toBe(true);
    await userEvent.click(link);
    const address = action === "edit" ? "/units/unit/u1" : "/units/view/u1";
    await expect.poll(() => location.pathname).toBe(address);
    const window =
      action === "edit" ? el.shadowRoot!.querySelector("dashboard-unit-form")! : inUseDialog(el);
    await expect.poll(() => window.open).toBe(true);
  });

  it("keeps Add unit in front when the Units list loads after returning from a product", async () => {
    history.replaceState(null, "", "/units/view/u1");
    const list = deferred<UnitWithProductCount[]>();
    const api = inUseApi();
    vi.mocked(api.listUnitsWithProductCounts).mockReturnValue(list.promise);
    vi.mocked(api.background.listUnitsWithProductCounts).mockReturnValue(list.promise);
    const { el } = await mountWidget<UnitsScreen>("dashboard-units-screen", {
      api,
    });
    expect(unitsTable(el).loading).toBe(true);
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>(".header-actions wt-button")!);
    const form = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    expect(form.open).toBe(true);

    list.resolve(units);
    await flush(el);
    expect(listedKeys(el)).toEqual(["u2", "u1"]);
    expect(form.open).toBe(true);
    expect(inUseDialog(el).open).toBe(false);
    expect(api.listUnitProducts).not.toHaveBeenCalled();
  });

  it("lets Add unit cancel before an old Products read returns", async () => {
    history.replaceState(null, "", "/units/view/u1");
    const products = deferred<ProductUsingUnit[]>();
    const listUnitProducts = vi.fn().mockReturnValue(products.promise);
    const { el } = await mountWidget<UnitsScreen>("dashboard-units-screen", {
      api: stubApi({ listUnitProducts }),
    });
    await vi.waitFor(() => expect(listUnitProducts).toHaveBeenCalledExactlyOnceWith("u1"));
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>(".header-actions wt-button")!);
    const form = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    expect(form.open).toBe(true);
    const cancel = form
      .shadowRoot!.querySelector("[data-test=cancel]")!
      .shadowRoot!.querySelector("button")!;
    expect(cancel.disabled).toBe(false);
    await userEvent.click(cancel);
    await vi.waitFor(() => expect(form.open).toBe(false));

    products.resolve(inUseProducts);
    await flush(el);
    expect(inUseDialog(el).open).toBe(false);
  });

  it.each([
    [1440, "en-GB"],
    [1440, "es-ES"],
    [390, "es-ES"],
  ] as const)(
    "aligns the Products controls across the table at %ipx (%s)",
    async (width, locale) => {
      const before = [window.innerWidth, window.innerHeight] as const;
      try {
        await page.viewport(width, 844);
        setLocale(locale);
        const el = await mount(inUseApi());
        const modal = await openInUseModal(el);
        const control = (id: string, selector: string) =>
          modal.querySelector(`[data-test=${id}]`)!.shadowRoot!.querySelector(selector)!;
        const searchBox = control("in-use-search", '[part="field"]').getBoundingClientRect();
        const select = control("select-products", "button").getBoundingClientRect();
        const table = modal.querySelector("wt-data-table")!.getBoundingClientRect();

        expect(Math.abs(searchBox.height - select.height)).toBeLessThan(2);
        expect(Math.abs(searchBox.top - select.top)).toBeLessThan(2);
        expect(Math.abs(searchBox.right - table.right)).toBeLessThan(2);
        const search = control("in-use-search", "input");
        expect(getComputedStyle(search, "::placeholder").fontSize).toBe("16px");
        const close = control("cancel-in-use", "button").getBoundingClientRect();
        expect(Math.abs(close.right - table.right)).toBeLessThan(2);
      } finally {
        await page.viewport(...before);
      }
    },
  );

  it.each([
    ["en-GB", "Delete Kilogram?", "No products are sold in this unit.", "This can't be undone."],
    [
      "es-ES",
      "¿Eliminar Kilogram?",
      "No se vende ningún producto en esta unidad.",
      "Esta acción no se puede deshacer.",
    ],
    [
      "ca-ES",
      "Vols eliminar Kilogram?",
      "No es ven cap producte en aquesta unitat.",
      "Aquesta acció no es pot desfer.",
    ],
    [
      "ca-ES-valencia",
      "Vols eliminar Kilogram?",
      "No es ven cap producte en esta unitat.",
      "Esta acció no es pot desfer.",
    ],
  ])(
    "in %s, asks by name and closes an unused unit's delete with a plain note, then the undone sentence",
    async (locale, heading, note, irreversible) => {
      setLocale(locale);
      const el = await mount();
      unitsTable(el).shadowRoot!.querySelector<HTMLElement>("[data-test=delete-u2]")!.click();
      await flush(el);
      const root = el.shadowRoot!.querySelector("wt-delete-dialog")!.shadowRoot!;
      await vi.waitFor(() => expect(root.querySelector("[data-note]")?.textContent).toBe(note));
      expect(root.querySelector("wt-modal")!.heading).toBe(heading);
      expect(root.querySelector("[data-target]")).toBeNull();
      expect(root.querySelector("[data-irreversible]")!.textContent).toBe(irreversible);
    },
  );

  it("draws the Units delete window at the compact width every delete window uses", async () => {
    const before = [window.innerWidth, window.innerHeight] as const;
    try {
      await page.viewport(1440, 844);
      const el = await mount();
      unitsTable(el).shadowRoot!.querySelector<HTMLElement>("[data-test=delete-u2]")!.click();
      await flush(el);
      const modal = el
        .shadowRoot!.querySelector("wt-delete-dialog")!
        .shadowRoot!.querySelector("wt-modal")!;
      expect(modal.shadowRoot!.querySelector("dialog")!.getBoundingClientRect().width).toBe(448);
    } finally {
      await page.viewport(...before);
    }
  });

  it("asks before deleting and removes the row only after confirmation", async () => {
    const deleteUnit = vi.fn().mockResolvedValue(undefined);
    const el = await mount(
      stubApi({
        deleteUnit,
        getUnitDeleteImpact: vi.fn().mockResolvedValue({
          target: { id: "u2", name: "Kilogram" },
          refusals: [],
          ends: [],
          removes: [],
        }),
      }),
    );
    unitsTable(el).shadowRoot!.querySelector<HTMLElement>("[data-test=delete-u2]")!.click();
    await flush(el);
    expect(deleteUnit).not.toHaveBeenCalled();
    const dialog = el.shadowRoot!.querySelector("wt-delete-dialog")!;
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-confirm]")!.click();
    await vi.waitFor(() => expect(listedKeys(el)).toEqual(["u1"]));
    expect(deleteUnit).toHaveBeenCalledExactlyOnceWith("u2");
  });

  it("Cancel closes a deletable unit's question, restores focus and keeps the row", async () => {
    const api = stubApi();
    const el = await mount(api);
    const row = unitsTable(el).shadowRoot!.querySelector('[data-row-key="u2"]')!;
    const menu = row.querySelector("wt-row-actions")!;
    menu.querySelector<HTMLElement>("[data-test=delete-u2]")!.click();
    await flush(el);
    const dialog = el.shadowRoot!.querySelector("wt-delete-dialog")!;
    const cancel = dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-cancel]")!;
    await userEvent.click(cancel);
    await expect.poll(() => el.shadowRoot!.querySelector("wt-delete-dialog")).toBeNull();
    await expect.poll(() => menu.matches(":focus-within")).toBe(true);
    expect(listedKeys(el)).toEqual(["u2", "u1"]);
    expect(api.deleteUnit).not.toHaveBeenCalled();
  });

  it("shows Products from a refused preview without sending a delete", async () => {
    setLocale("en-GB");
    const listUnitProducts = vi.fn().mockResolvedValue(inUseProducts);
    const api = stubApi({
      listUnitProducts,
      getUnitDeleteImpact: vi.fn().mockResolvedValue({
        target: { id: "u1", name: "Portion" },
        refusals: [{ code: "unit.in_use", params: { count: 15 }, targets: [] }],
        ends: [],
        removes: [],
      }),
    });
    const el = await mount(api);
    const menu = unitsTable(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
      '[data-row-key="u1"] wt-row-actions',
    )!;
    menu.querySelector<HTMLElement>("[data-test=delete-u1]")!.click();
    await flush(el);
    expect(api.deleteUnit).not.toHaveBeenCalled();
    const dialog = el.shadowRoot!.querySelector("wt-delete-dialog")!;
    expect(dialog.shadowRoot!.textContent).toContain("15 products are sold in this unit.");
    expect(
      dialog.shadowRoot!.querySelector("[data-test=delete-confirm]")?.hasAttribute("disabled"),
    ).toBe(true);
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-secondary]")!.click();
    await vi.waitFor(() => expect(inUseDialog(el).open).toBe(true));
    expect(listUnitProducts).toHaveBeenCalledExactlyOnceWith("u1");
    const close = inUseDialog(el).querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-test=cancel-in-use]",
    )!;
    await vi.waitFor(() => expect(close.matches(":focus-within")).toBe(true));
    close.click();
    await vi.waitFor(() => expect(menu.matches(":focus-within")).toBe(true));
  });

  it("keeps a late in-use refusal while the list refresh fails and recovers", async () => {
    const api = stubApi({
      deleteUnit: vi
        .fn()
        .mockRejectedValue({ code: "unit.in_use", params: { products: inUseProducts } }),
      getUnitDeleteImpact: vi.fn().mockResolvedValue({
        target: { id: "u2", name: "Kilogram" },
        refusals: [],
        ends: [],
        removes: [],
      }),
    });
    const el = await mount(api);
    unitsTable(el).shadowRoot!.querySelector<HTMLElement>("[data-test=delete-u2]")!.click();
    await flush(el);
    const dialog = el.shadowRoot!.querySelector("wt-delete-dialog")!;
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-confirm]")!.click();
    await vi.waitFor(() => expect(dialog.actionError).toBe(codeMessage("unit.in_use")));
    const listRead = vi.mocked(api.background.listUnitsWithProductCounts);
    listRead.mockRejectedValue({ code: "connection.failed" });
    api.liveData.invalidate([{ type: "products" }]);
    await vi.waitFor(() =>
      expect(unitsTable(el).shadowRoot!.querySelector("[role=alert]")).not.toBeNull(),
    );
    expect(dialog.actionError).toBe(codeMessage("unit.in_use"));
    listRead.mockResolvedValue(units);
    api.liveData.invalidate([{ type: "products" }]);
    await vi.waitFor(() =>
      expect(unitsTable(el).shadowRoot!.querySelector("[role=alert]")).toBeNull(),
    );
    expect(dialog.actionError).toBe(codeMessage("unit.in_use"));
    expect(dialog.open).toBe(true);
    expect(listedKeys(el)).toContain("u2");
  });

  it("orders reassign targets with Each first and named units alphabetically", async () => {
    setLocale("en-GB");
    const list: Unit[] = [
      units[0]!,
      units[1]!,
      {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "u3",
        name: { en: "Litre" },
        abbreviation: { en: "l" },
        precision: 2,
      },
      {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "u4",
        name: { en: "Gram" },
        abbreviation: { en: "g" },
        precision: 1,
      },
    ];
    const el = await mount(
      stubApi({
        listUnitsWithProductCounts: vi.fn().mockResolvedValue(list),
        listUnitProducts: vi.fn().mockResolvedValue(inUseProducts),
      }),
    );
    const dialog = await openInUseModal(el);
    await enableProductSelection(el, dialog);
    dialog
      .querySelector("wt-data-table")!
      .shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-p1]")!
      .click();
    const picker = await openMovePicker(el, dialog);
    const select = picker.querySelector("wt-combobox")!;
    expect(select.options.map((option) => option.label)).toEqual([
      t("units.change_unit_placeholder"),
      t("units.change_unit_each"),
      "Gram",
      "kilogram",
      "Litre",
    ]);
  });

  it("offers Box 6 before Box 12 when moving products to another unit", async () => {
    setLocale("en-GB");
    const boxes = ["Box 12", "Box 6"].map((name) => ({
      ...units[1]!,
      id: name,
      name: { en: name },
    }));
    const el = await mount(
      stubApi({
        listUnitsWithProductCounts: vi.fn().mockResolvedValue([units[0]!, ...boxes]),
        listUnitProducts: vi.fn().mockResolvedValue(inUseProducts),
      }),
    );
    const dialog = await openInUseModal(el);
    await enableProductSelection(el, dialog);
    dialog
      .querySelector("wt-data-table")!
      .shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-p1]")!
      .click();
    const picker = await openMovePicker(el, dialog);
    expect(picker.querySelector("wt-combobox")!.options.map(({ label }) => label)).toEqual([
      t("units.change_unit_placeholder"),
      t("units.change_unit_each"),
      "Box 6",
      "Box 12",
    ]);
  });

  it("labels the destination and leaves Move disabled until a unit is chosen", async () => {
    const reassignProductsUnit = vi.fn().mockResolvedValue([]);
    const el = await mount(
      stubApi({
        listUnitProducts: vi.fn().mockResolvedValue(inUseProducts),
        reassignProductsUnit,
      }),
    );
    const dialog = await openInUseModal(el);
    await enableProductSelection(el, dialog);
    dialog
      .querySelector("wt-data-table")!
      .shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-p1]")!
      .click();
    await el.updateComplete;
    const picker = await openMovePicker(el, dialog);
    const target = picker.querySelector<WtCombobox>("wt-combobox[name=reassign-unit]")!;
    expect(target.label).toBe(t("folders.destination"));
    expect(target.hideLabel).toBe(false);
    expect(target.placeholder).toBe(t("units.change_unit_placeholder"));
    expect(target.value).toBe("");
    expect(target.options[0]!.value).toBe("");
    const move =
      picker.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=change-unit]")!;
    expect(move.disabled).toBe(true);
    move.click();
    expect(reassignProductsUnit).not.toHaveBeenCalled();
    await chooseOption(target, "u2");
    await el.updateComplete;
    move.click();
    await flush(el);
    expect(reassignProductsUnit).toHaveBeenCalledWith("u1", ["p1"], "u2");
  });

  it("offers Each (no unit) as a reassign target and reassigns to it", async () => {
    setLocale("es-ES");
    const listUnitProducts = vi.fn().mockResolvedValue([{ id: "p1", name: "Soup", active: true }]);
    const reassignProductsUnit = vi.fn().mockResolvedValue([]);
    const el = await mount(stubApi({ listUnitProducts, reassignProductsUnit }));
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    table.shadowRoot!.querySelector<HTMLElement>("[data-test=products-u1]")!.click();
    await flush(el);
    const dialog = el.shadowRoot!.querySelector<HTMLElement>("[data-test=in-use-dialog]")!;
    await enableProductSelection(el, dialog);
    dialog
      .querySelector("wt-data-table")!
      .shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-p1]")!
      .click();
    await el.updateComplete;
    const picker = await openMovePicker(el, dialog);
    const select = picker.querySelector("wt-combobox")!;
    // Pick the Each option by its localized label, then reassign — its value is a sentinel, not a uuid.
    const eachOption = select.options.find(
      (option) => option.label === t("units.change_unit_each"),
    )!;
    expect(eachOption).toBeTruthy();
    await chooseOption(select, eachOption.value);
    await el.updateComplete;
    picker.querySelector<HTMLElement>("[data-test=change-unit]")!.click();
    await flush(el);
    const clickedUnitId = listUnitProducts.mock.calls[0]![0] as string;
    // Each maps to a null target — assert the null, not the sentinel string.
    expect(reassignProductsUnit).toHaveBeenCalledWith(clickedUnitId, ["p1"], null);
  });

  function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((settle) => {
      resolve = settle;
    });
    return { promise, resolve };
  }

  function unitsTable(el: UnitsScreen): HTMLElementTagNameMap["wt-data-table"] {
    return el.shadowRoot!.querySelector("wt-data-table")!;
  }

  function inUseDialog(el: UnitsScreen): HTMLElement & { open: boolean } {
    return el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>(
      "[data-test=in-use-dialog]",
    )!;
  }

  async function sortBy(table: HTMLElementTagNameMap["wt-data-table"], key: string) {
    await table.updateComplete;
    table.shadowRoot!.querySelector<HTMLElement>(`[data-sort="${key}"]`)!.click();
    await table.updateComplete;
  }

  function keysOf(table: Element): string[] {
    return [...table.shadowRoot!.querySelectorAll("tr[data-row-key]")].map((row) =>
      row.getAttribute("data-row-key")!,
    );
  }

  it("retries only the failed Units list from the table", async () => {
    const api = stubApi({
      listUnitsWithProductCounts: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    const el = await mount(api);
    const root = unitsTable(el).shadowRoot!;
    await expect.poll(() => root.querySelector("[data-first-read-retry]")).not.toBeNull();
    root.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => listedKeys(el).sort()).toEqual(["u1", "u2"]);
    expect(api.background.getContentLanguages).not.toHaveBeenCalled();
    expect(root.querySelector("[data-first-read-failed]")).toBeNull();
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h1"));
  });

  it("retries languages above the loaded units without refreshing the rows", async () => {
    const api = stubApi({
      getContentLanguages: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const el = await mount(api);
    const root = el.shadowRoot!;
    await expect.poll(() => root.querySelector("[data-first-read-retry]")).not.toBeNull();
    const panel = root.querySelector("[data-first-read-failed]")!.getBoundingClientRect();
    expect(root.querySelector("wt-data-table")!.getBoundingClientRect().top - panel.bottom).toBe(
      12,
    );
    expect(listedKeys(el).sort()).toEqual(["u1", "u2"]);
    expect(root.querySelector("[role=alert]")?.textContent).toContain(
      t("content_languages.load_error"),
    );
    root.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => root.querySelector("[data-first-read-failed]")).toBeNull();
    await expect.poll(() => root.activeElement).toBe(root.querySelector("h1"));
    expect(api.background.getContentLanguages).toHaveBeenCalledOnce();
    expect(api.background.listUnitsWithProductCounts).not.toHaveBeenCalled();
  });

  it("says the units could not be loaded when the first load fails without a code", async () => {
    const el = await mount(
      stubApi({ listUnitsWithProductCounts: vi.fn().mockRejectedValue(new Error("offline")) }),
    );
    await vi.waitFor(() =>
      expect(unitsTable(el).shadowRoot!.querySelector("[role=alert]")?.textContent?.trim()).toBe(
        t("units.load_error"),
      ),
    );
    expect(unitsTable(el).shadowRoot!.querySelector(".filters-trigger")).not.toBeNull();
  });

  it("shows a failed live refresh's own message and keeps the listed units", async () => {
    const api = stubApi();
    const el = await mount(api);
    vi.mocked(api.background.listUnitsWithProductCounts).mockRejectedValue({
      code: "server.internal",
    });
    api.liveData.invalidate([{ type: "units", id: "u1" }]);
    await vi.waitFor(() =>
      expect(unitsTable(el).shadowRoot!.querySelector("[role=alert]")?.textContent?.trim()).toBe(
        t("units.load_error"),
      ),
    );
    expect(listedKeys(el).sort()).toEqual(["u1", "u2"]);
  });

  it("clears a failed refresh's message once the server answers again", async () => {
    document.documentElement.lang = currentLocale();
    const api = stubApi();
    const el = await mount(api);
    vi.mocked(api.background.listUnitsWithProductCounts).mockRejectedValue({
      code: "connection.failed",
    });
    api.liveData.refresh();
    await vi.waitFor(() =>
      expect(
        unitsTable(el).shadowRoot!.querySelector("[role=alert]")?.textContent?.trim(),
      ).toContain(readStateCopy(currentLocale()).unreachable),
    );
    vi.mocked(api.background.listUnitsWithProductCounts).mockResolvedValue(units);
    api.liveData.refresh();
    await vi.waitFor(() =>
      expect(unitsTable(el).shadowRoot!.querySelector("[role=alert]")).toBeNull(),
    );
    expect(listedKeys(el).sort()).toEqual(["u1", "u2"]);
  });

  it("edits a unit from its row action and replaces only that row with the saved unit", async () => {
    setLocale("es-ES");
    const saved: Unit = { ...units[0]!, name: { es: "pieza", en: "piece" } };
    const refresh = deferred<UnitWithProductCount[]>();
    const api = stubApi({ updateUnit: vi.fn().mockResolvedValue(saved) });
    vi.mocked(api.background.listUnitsWithProductCounts).mockReturnValue(refresh.promise);
    const el = await mount(api);
    const table = unitsTable(el);
    await table.updateComplete;
    table.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-u1]")!.click();
    await el.updateComplete;
    const form = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    expect(form.open).toBe(true);
    expect(form.value).toEqual(units[0]);
    const value = {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      name: { es: "pieza", en: "piece" },
      abbreviation: units[0]!.abbreviation,
      precision: 0,
    };
    form.dispatchEvent(
      new CustomEvent("wt-submit", { detail: { value }, bubbles: true, composed: true }),
    );
    await vi.waitFor(() => expect(form.open).toBe(false));
    expect(api.updateUnit).toHaveBeenCalledWith("u1", value);
    expect(api.createUnit).not.toHaveBeenCalled();
    expect(table.rows).toEqual([saved, units[1]]);
    refresh.resolve(units);
  });

  it("warns about attached extras before saving a measure switch and Cancel keeps the unit", async () => {
    setLocale("en-GB");
    const api = stubApi({
      getUnitAttachedExtrasCount: vi.fn().mockResolvedValue({ dishCount: 2 }),
    });
    const el = await mount(api);
    const table = unitsTable(el);
    await table.updateComplete;
    table.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-u1]")!.click();
    await el.updateComplete;
    const form = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    await form.updateComplete;
    const toggle = form.shadowRoot!.querySelector("wt-switch")!;
    await toggle.updateComplete;
    await userEvent.click(toggle.shadowRoot!.querySelector("label")!);
    await vi.waitFor(() =>
      expect(
        form.shadowRoot!.querySelector("[data-test=measure-usage-warning]")?.textContent,
      ).toContain("2 dishes"),
    );
    expect(
      form.shadowRoot!.querySelector("[data-test=measure-usage-warning]")!.textContent,
    ).toContain("after you publish");
    expect(api.updateUnit).not.toHaveBeenCalled();
    const cancelled = new Promise<void>((resolve) =>
      form.addEventListener("wt-cancel", () => resolve(), { once: true }),
    );
    form.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click();
    await cancelled;
    expect(api.updateUnit).not.toHaveBeenCalled();
    expect(table.rows).toEqual(units);
  });

  it("Cancel discards a Save waiting for the measure count without creating another unit", async () => {
    const count = deferred<{ dishCount: number }>();
    const api = stubApi({ getUnitAttachedExtrasCount: vi.fn(() => count.promise) });
    const el = await mount(api);
    const table = unitsTable(el);
    await table.updateComplete;
    table.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-u1]")!.click();
    await el.updateComplete;
    const form = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    await form.updateComplete;
    const toggle = form.shadowRoot!.querySelector("wt-switch")!;
    await toggle.updateComplete;
    await userEvent.click(toggle.shadowRoot!.querySelector("label")!);
    form.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    const cancelled = new Promise<void>((resolve) =>
      form.addEventListener("wt-cancel", () => resolve(), { once: true }),
    );
    form.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click();
    await cancelled;
    await form.updateComplete;
    count.resolve({ dishCount: 0 });
    await count.promise;
    await new Promise(requestAnimationFrame);
    await form.updateComplete;
    expect(api.updateUnit).not.toHaveBeenCalled();
    expect(api.createUnit).not.toHaveBeenCalled();
    expect(table.rows).toEqual(units);
  });

  it("saves an edited unit with the measure switch turned on", async () => {
    const api = stubApi({ updateUnit: vi.fn().mockResolvedValue({ ...units[0]!, measure: true }) });
    const el = await mount(api);
    const table = unitsTable(el);
    await table.updateComplete;
    table.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-u1]")!.click();
    await el.updateComplete;
    const form = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    await form.updateComplete;
    const toggle = form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
      'wt-switch[name="measure"]',
    )!;
    await toggle.updateComplete;
    await userEvent.click(toggle.shadowRoot!.querySelector("label")!);
    await form.updateComplete;
    expect(toggle.checked).toBe(true);
    form.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
    await vi.waitFor(() => expect(form.open).toBe(false));
    expect(api.updateUnit).toHaveBeenCalledWith("u1", {
      staffName: units[0]!.staffName,
      staffAbbreviation: units[0]!.staffAbbreviation,
      name: units[0]!.name,
      abbreviation: units[0]!.abbreviation,
      precision: units[0]!.precision,
      measure: true,
    });
  });

  it("opens Products with its empty state when no products use the unit", async () => {
    const el = await mount(stubApi({ listUnitProducts: vi.fn().mockResolvedValue([]) }));
    const dialog = await openInUseModal(el);
    expect(dialog.open).toBe(true);
    const table = dialog.querySelector<
      HTMLElement & { rows: unknown[]; emptyMessage: string; loading: boolean }
    >("wt-data-table");
    expect(table).not.toBeNull();
    expect(table!.rows).toEqual([]);
    expect(table!.loading).toBe(false);
    expect(table!.emptyMessage).toBe(t("units.in_use_empty"));
    await vi.waitFor(() =>
      expect(table!.shadowRoot!.textContent).toContain(t("units.in_use_empty")),
    );
    expect(dialog.querySelector(".empty-read-message")).toBeNull();
    expect(dialog.querySelector(".in-use-summary")).toBeNull();
    expect(dialog.querySelector("[data-test=in-use-search]")).not.toBeNull();
    expect(dialog.querySelector("[data-test=select-products]")).toBeNull();
  });

  it("retries a failed preview without sending a delete", async () => {
    setLocale("es-ES");
    const getUnitDeleteImpact = vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValueOnce({
        target: { id: "u1", name: "Portion" },
        refusals: [],
        ends: [],
        removes: [],
      });
    const api = stubApi({ getUnitDeleteImpact });
    const el = await mount(api);
    unitsTable(el).shadowRoot!.querySelector<HTMLElement>("[data-test=delete-u1]")!.click();
    await flush(el);
    const dialog = el.shadowRoot!.querySelector("wt-delete-dialog")!;
    expect(
      dialog
        .shadowRoot!.querySelector('[data-stage="unreachable"] [role="alert"]')
        ?.textContent?.trim(),
    ).toBe("No se puede conectar con el servidor.");
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await vi.waitFor(() => expect(dialog.impact?.target.id).toBe("u1"));
    expect(getUnitDeleteImpact).toHaveBeenCalledTimes(2);
    expect(api.deleteUnit).not.toHaveBeenCalled();
  });

  it("sends one delete when Delete is pressed again before the first settles", async () => {
    const removal = deferred<void>();
    const deleteUnit = vi.fn().mockReturnValue(removal.promise);
    const el = await mount(stubApi({ deleteUnit }));
    const table = unitsTable(el);
    await table.updateComplete;
    table.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-u1]")!.click();
    await flush(el);
    const remove = el
      .shadowRoot!.querySelector("wt-delete-dialog")!
      .shadowRoot!.querySelector<HTMLElement>("[data-test=delete-confirm]")!;
    remove.click();
    remove.click();
    removal.resolve();
    await vi.waitFor(() => expect(listedKeys(el)).toEqual(["u2"]));
    expect(deleteUnit).toHaveBeenCalledOnce();
  });

  it("fetches a unit's products once when Products is clicked twice", async () => {
    const products = deferred<ProductUsingUnit[]>();
    const listUnitProducts = vi.fn().mockReturnValue(products.promise);
    const el = await mount(stubApi({ listUnitProducts }));
    const table = unitsTable(el);
    await table.updateComplete;
    const action = table.shadowRoot!.querySelector<HTMLElement>("[data-test=products-u1]")!;
    action.click();
    action.click();
    products.resolve(inUseProducts);
    await vi.waitFor(() => expect(inUseDialog(el).open).toBe(true));
    expect(listUnitProducts).toHaveBeenCalledOnce();
  });

  it("shows why a unit's products could not be listed, without opening the dialog", async () => {
    const listUnitProducts = vi.fn().mockRejectedValue({ code: "unit.not_found" });
    const el = await mount(stubApi({ listUnitProducts }));
    const table = unitsTable(el);
    await table.updateComplete;
    table.shadowRoot!.querySelector<HTMLElement>("[data-test=products-u1]")!.click();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim()).toBe(
        t("products.load_error") + " " + codeMessage("unit.not_found"),
      ),
    );
    expect(inUseDialog(el).open).toBe(false);
  });

  it("retries Products when the screen has no Units address", async () => {
    history.replaceState(null, "", "/");
    const listUnitProducts = vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue(inUseProducts);
    const el = await mount(stubApi({ listUnitProducts }));
    unitsTable(el).shadowRoot!.querySelector<HTMLElement>("[data-test=products-u1]")!.click();
    await expect.poll(() => el.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    await expect
      .poll(() =>
        inUseDialog(el).querySelector("[data-test=cancel-in-use]")?.matches(":focus-within"),
      )
      .toBe(true);
    await expect.poll(() => inUseDialog(el).open).toBe(true);
    expect(location.pathname).toBe("/");
  });

  it("retries a failed Products link without adding another Back step", async () => {
    history.replaceState(null, "", "/units");
    const pending = deferred<ProductUsingUnit[]>();
    const listUnitProducts = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockReturnValueOnce(pending.promise);
    const el = await mount(stubApi({ listUnitProducts }));
    const action =
      unitsTable(el).shadowRoot!.querySelector<HTMLElement>("[data-test=products-u1]")!;
    action.click();
    await expect
      .poll(() => el.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim())
      .toBe(t("products.load_error"));
    expect(location.pathname).toBe("/units/view/u1");
    const push = vi.spyOn(history, "pushState");
    const retry = () =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-first-read-retry]");
    retry()!.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => listUnitProducts.mock.calls.length).toBe(2);
    expect(retry()?.loading).toBe(true);
    pending.resolve(inUseProducts);
    await expect
      .poll(() =>
        inUseDialog(el).querySelector("[data-test=cancel-in-use]")?.matches(":focus-within"),
      )
      .toBe(true);
    await expect.poll(() => inUseDialog(el).open).toBe(true);
    expect(push).not.toHaveBeenCalled();
    history.back();
    await expect.poll(() => inUseDialog(el).open).toBe(false);
    expect(location.pathname).toBe("/units");
    push.mockRestore();
  });

  it("returns to the Units list after closing Products that replaced a pending read", async () => {
    history.replaceState(null, "", "/units");
    const pending = deferred<ProductUsingUnit[]>();
    const listUnitProducts = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue([]);
    const el = await mount(stubApi({ listUnitProducts }));
    const rows = unitsTable(el).shadowRoot!;
    rows.querySelector<HTMLElement>("[data-test=products-u1]")!.click();
    await expect.poll(() => location.pathname).toBe("/units/view/u1");
    await expect.poll(() => listUnitProducts.mock.calls[0]?.[0]).toBe("u1");
    rows.querySelector<HTMLElement>("[data-test=products-u2]")!.click();
    const dialog = inUseDialog(el);
    await expect.poll(() => dialog.open).toBe(true);
    expect(location.pathname).toBe("/units/view/u2");
    pending.resolve(inUseProducts);
    dialog.querySelector<HTMLElement>("[data-test=cancel-in-use]")!.click();
    await expect.poll(() => location.pathname).toBe("/units");
    expect(dialog.open).toBe(false);
  });

  it.each(["menu", "copied link"])(
    "returns to the Units list after cancelling Edit when Products from a %s failed",
    async (source) => {
      history.replaceState(null, "", source === "menu" ? "/units" : "/units/view/u1");
      const listUnitProducts = vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue(inUseProducts);
      const el = await mount(stubApi({ listUnitProducts }));
      const rows = unitsTable(el).shadowRoot!;
      if (source === "menu") rows.querySelector<HTMLElement>("[data-test=products-u1]")!.click();
      await expect
        .poll(() => el.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim())
        .toBe(t("products.load_error"));
      rows.querySelector<HTMLElement>('[data-row-key="u2"] .row-activate')!.click();
      const form = el.shadowRoot!.querySelector("dashboard-unit-form")!;
      await expect.poll(() => form.value?.id).toBe("u2");
      form.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click();
      await expect.poll(() => location.pathname).toBe("/units");
      expect(inUseDialog(el).open).toBe(false);
    },
  );

  it("keeps Products closed when its read finishes after Back", async () => {
    history.replaceState(null, "", "/units");
    const pending = deferred<ProductUsingUnit[]>();
    const el = await mount(stubApi({ listUnitProducts: () => pending.promise }));
    unitsTable(el).shadowRoot!.querySelector<HTMLElement>("[data-test=products-u1]")!.click();
    await expect.poll(() => location.pathname).toBe("/units/view/u1");
    history.back();
    await expect.poll(() => location.pathname).toBe("/units");
    pending.resolve(inUseProducts);
    await pending.promise;
    await flush(el);
    expect(inUseDialog(el).open).toBe(false);
  });

  it("moves products once when Change unit is pressed again before the first settles", async () => {
    const moved = deferred<ProductUsingUnit[]>();
    const reassignProductsUnit = vi.fn().mockReturnValue(moved.promise);
    const el = await mount(
      stubApi({
        listUnitProducts: vi.fn().mockResolvedValue(inUseProducts),
        reassignProductsUnit,
      }),
    );
    const dialog = await openInUseModal(el);
    await enableProductSelection(el, dialog);
    dialog
      .querySelector("wt-data-table")!
      .shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-p1]")!
      .click();
    await el.updateComplete;
    const picker = await openMovePicker(el, dialog);
    const change = picker.querySelector<HTMLElement>("[data-test=change-unit]")!;
    await chooseOption(picker.querySelector("wt-combobox")!, "u2");
    await el.updateComplete;
    change.click();
    change.click();
    moved.resolve([inUseProducts[1]!]);
    await vi.waitFor(() =>
      expect(
        (dialog.querySelector("wt-data-table")!.rows as ProductUsingUnit[]).map((p) => p.id),
      ).toEqual(["p2"]),
    );
    expect(reassignProductsUnit).toHaveBeenCalledOnce();
  });

  it("sorts the in-use products by name and by status", async () => {
    const el = await mount(
      inUseApi([
        { id: "p1", name: "Tea", active: true },
        { id: "p2", name: "Coffee", active: false },
      ]),
    );
    const dialog = await openInUseModal(el);
    const products = dialog.querySelector<HTMLElementTagNameMap["wt-data-table"]>("wt-data-table")!;
    await products.updateComplete;
    expect(keysOf(products)).toEqual(["p1", "p2"]);
    await sortBy(products, "name");
    expect(keysOf(products)).toEqual(["p2", "p1"]);
    await sortBy(products, "status");
    expect(keysOf(products)).toEqual(["p2", "p1"]);
    await sortBy(products, "status");
    expect(keysOf(products)).toEqual(["p1", "p2"]);
  });

  it("sorts the units by abbreviation", async () => {
    setLocale("es-ES");
    const el = await mountWith([
      {
        staffName: "Staff unit",
        staffAbbreviation: "zz",
        id: "a",
        name: { es: "alfa" },
        abbreviation: { es: "zz" },
        precision: 0,
      },
      {
        staffName: "Staff unit",
        staffAbbreviation: "aa",
        id: "b",
        name: { es: "beta" },
        abbreviation: { es: "aa" },
        precision: 0,
      },
    ]);
    const table = unitsTable(el);
    await table.updateComplete;
    expect(keysOf(table)).toEqual(["a", "b"]);
    await sortBy(table, "abbreviation");
    expect(keysOf(table)).toEqual(["b", "a"]);
  });

  it("uses staff unit names and abbreviations for visible rows, search and sorting when translations are empty", async () => {
    const el = await mountWith([
      {
        id: "z",
        staffName: "Zebra crates",
        staffAbbreviation: "aa",
        name: {},
        abbreviation: {},
        precision: 0,
      },
      {
        id: "a",
        staffName: "Alpha trays",
        staffAbbreviation: "zz",
        name: {},
        abbreviation: {},
        precision: 0,
      },
    ]);
    const table = unitsTable(el);
    await table.updateComplete;
    expect(table.shadowRoot!.textContent).toContain("Zebra crates");
    expect(table.shadowRoot!.textContent).toContain("Alpha trays");
    expect(keysOf(table)).toEqual(["a", "z"]);
    await sortBy(table, "name");
    expect(keysOf(table)).toEqual(["z", "a"]);
    await sortBy(table, "name");
    expect(keysOf(table)).toEqual(["a", "z"]);
    await sortBy(table, "abbreviation");
    expect(keysOf(table)).toEqual(["z", "a"]);
    await typeTableSearch(el, "Zebra crates");
    expect(keysOf(table)).toEqual(["z"]);
    await typeTableSearch(el, "zz");
    expect(keysOf(table)).toEqual(["a"]);
  });
});

describe("at phone width", () => {
  const longUnits: Unit[] = [
    {
      ...units[0]!,
      name: { es: "unidad-de-medida-para-raciones-compartidas", en: "unit-for-shared-portions" },
    },
    units[1]!,
  ];
  const longProducts: ProductUsingUnit[] = [
    { id: "p1", name: "Sourdough-bread-toast-with-grated-tomatoes-and-olive-oil", active: true },
    inUseProducts[1]!,
  ];
  async function atPhoneWidth(locale: string, body: () => Promise<void>): Promise<void> {
    const width = window.innerWidth,
      height = window.innerHeight;
    const before = currentLocale();
    try {
      setLocale(locale);
      await page.viewport(390, 844);
      expect(window.innerWidth).toBe(390);
      await body();
    } finally {
      setLocale(before);
      await page.viewport(width, height);
    }
  }

  it.each(["en-GB", "es-ES"])(
    "keeps unit details and menus on screen without sideways scrolling (390 px, %s)",
    async (locale) => {
      await atPhoneWidth(locale, async () => {
        const el = await mountWith(longUnits);
        const table = el.shadowRoot!.querySelector("wt-data-table")!;
        await expect.poll(() => table.hasAttribute("phone-rows")).toBe(true);
        const row = table.shadowRoot!.querySelector('[data-row-key="u1"]')!;
        expect(row.querySelector('[part="phone-row-title"]')?.textContent?.trim()).toBe("Portion");
        const detail = row
          .querySelector('[part="phone-row-detail"]')
          ?.textContent?.replace(/\s+/g, " ");
        expect(detail).toContain("srv");
        expect(detail).toContain(`${t("units.precision")}:`);
        expect(detail).toContain("250 srv");
        expect(detail).toContain(`${t("units.measure_column")}:`);
        expect(detail).toContain(t("units.no"));
        expect(detail).toContain(`${t("units.products")}: 15`);
        const scroll = table.shadowRoot!.querySelector(".scroll")!;
        expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
        expectRowMenusOnScreen(table, longUnits.length, "wt-row-actions", false);
      });
    },
  );

  it.each(["en-GB", "es-ES"])(
    "fits each in-use product, its status and its link on one phone row (390 px, %s)",
    async (locale) => {
      await atPhoneWidth(locale, async () => {
        const el = await mount(
          stubApi({
            listUnitsWithProductCounts: vi.fn().mockResolvedValue(longUnits),
            listUnitProducts: vi.fn().mockResolvedValue(longProducts),
          }),
        );
        const dialog = await openInUseModal(el);
        expect(dialog.open).toBe(true);
        const table = dialog.querySelector("wt-data-table")!;
        await expect.poll(() => table.hasAttribute("phone-rows")).toBe(true);
        const heading = table.shadowRoot!.querySelector('thead th[data-pinned="end"]')!;
        expect(heading.querySelector("wt-icon")).toBeNull();
        expect(heading.querySelector(".heading-label")).toBeNull();
        const scroll = table.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
        expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
        const box = scroll.getBoundingClientRect();
        const statuses = [t("product.active_badge"), t("product.deleted_badge")];
        for (const [index, product] of longProducts.entries()) {
          const row = table.shadowRoot!.querySelector(`tr[data-row-key="${product.id}"]`)!;
          expect(row.querySelector('[part="phone-row-title"]')?.textContent?.trim()).toBe(
            product.name,
          );
          expect(row.querySelector('[part="phone-row-end"]')?.textContent?.trim()).toBe(
            statuses[index],
          );
          const cell = row.querySelector('td[data-pinned="end"]')!;
          const link = cell.querySelector(".pinned-row-link");
          const marker = cell.querySelector('wt-icon[name="chevron-right"]');
          expect(marker).not.toBeNull();
          const at = marker!.getBoundingClientRect();
          expect(at.width).toBeGreaterThan(0);
          expect(at.right, product.id).toBeLessThanOrEqual(box.right);
          expect(at.left, product.id).toBeGreaterThanOrEqual(box.left);
          expect(at.right, `${product.id} against the screen`).toBeLessThanOrEqual(
            window.innerWidth,
          );
          const hit = table.shadowRoot!.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2);
          expect(hit, `${product.id} is covered`).toBe(link);
        }
      });
    },
  );

  it("ticks the product on a phone without opening its editor", async () => {
    await atPhoneWidth("en-GB", async () => {
      const el = await mount(inUseApi());
      const edit = vi.fn();
      el.addEventListener("wt-edit-product", edit);
      const dialog = await openInUseModal(el);
      const table = dialog.querySelector("wt-data-table")!;
      await expect.poll(() => table.hasAttribute("phone-rows")).toBe(true);
      await enableProductSelection(el, dialog);
      const checkbox = table.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-p1]")!;
      await userEvent.click(checkbox);
      await expect.poll(() => table.selected).toEqual(["p1"]);
      expect(edit).not.toHaveBeenCalled();
    });
  });
});

it("puts the units table's Filters before its search, beside the rows on a wide screen", async () => {
  await expectFiltersFirst(
    async () => (await mount()).shadowRoot!.querySelector("wt-data-table")!,
    cleanupWidgets,
  );
});

it("keeps unit column inputs on a redraw and refreshes precision choices and language", async () => {
  setLocale("en");
  const el = await mount();
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  const columns = table.columns;
  el.requestUpdate();
  await el.updateComplete;
  await table.updateComplete;
  expect(table.columns).toBe(columns);
  vi.mocked(el.api.background.listUnitsWithProductCounts).mockResolvedValue([
    ...units,
    { ...units[0]!, id: "u3", precision: 2 },
  ]);
  el.api.liveData.refresh();
  await flush(el);
  await table.updateComplete;
  expect(
    table.columns
      .find((column) => column.key === "precision")!
      .filter!.options.map(({ value }) => value),
  ).toEqual(["0", "2", "3"]);
  setLocale("es");
  el.requestUpdate();
  await el.updateComplete;
  await table.updateComplete;
  expect(table.columns[0]!.label).toBe("Nombre");
});

it("translates unit columns when whole-number precision choices stay the same", async () => {
  setLocale("en");
  const el = await mountWith([units[0]!]);
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  expect(table.columns[0]!.label).toBe("Name");
  const options = table.columns.find((column) => column.key === "precision")!.filter!.options;
  setLocale("es");
  el.requestUpdate();
  await el.updateComplete;
  await table.updateComplete;
  expect(table.columns.find((column) => column.key === "precision")!.filter!.options).toEqual(
    options,
  );
  expect(table.columns[0]!.label).toBe("Nombre");
});

it.each(
  [390, 1280].flatMap((width) =>
    ["en-GB", "es-ES"].flatMap((locale) =>
      ["light", "dark"].map((theme) => [width, locale, theme] as const),
    ),
  ),
)(
  "A462 Units native select-all aligns without grips at %i px (%s, %s)",
  async (width, locale, theme) => {
    const before = currentLocale();
    try {
      setLocale(locale);
      await page.viewport(width, 844);
      const el = await mount(inUseApi());
      el.parentElement!.setAttribute("data-theme", theme);
      const dialog = await openInUseModal(el);
      await enableProductSelection(el, dialog);
      const table = dialog.querySelector("wt-data-table")!;
      await expect.poll(() => table.hasAttribute("phone-rows")).toBe(width === 390);
      const root = table.shadowRoot!;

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
        if (grip) expect(b.right).toBeLessThanOrEqual(grip.getBoundingClientRect().left);
        expect(b.right).toBeLessThanOrEqual(cell.nextElementSibling!.getBoundingClientRect().left);
      }

      expect(root.querySelector('[part~="drag-grip"]')).toBeNull();
      header.click();
      await el.updateComplete;
      await table.updateComplete;
      expect(
        [...root.querySelectorAll<HTMLInputElement>("tbody input[type=checkbox]")].map(
          (box) => box.checked,
        ),
      ).toEqual([true, true]);
      await page.screenshot({
        path: `__screenshots__/a462-task2/units-${width}-${locale}-${theme}.png`,
      });
    } finally {
      setLocale(before);
    }
  },
);

it.each([
  ["en-GB", "Weight or volume", "Yes", "No"],
  ["es-ES", "Peso o volumen", "Sí", "No"],
])("shows and sorts measures in Units (%s)", async (locale, heading, yes, no) => {
  setLocale(locale);
  const el = await mountWith([{ ...units[0]!, measure: true }, units[1]!]);
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  const column = table.columns.find((c) => c.key === "measure");
  expect(column).toMatchObject({ label: heading, choosable: "shown" });
  const cell = (id: string) =>
    table
      .shadowRoot!.querySelector(`tr[data-row-key="${id}"]`)
      ?.querySelectorAll("td")[3]
      ?.textContent?.trim();
  expect(cell("u1")).toBe(yes);
  expect(cell("u2")).toBe(no);
  table.shadowRoot!.querySelector<HTMLElement>('[data-sort="measure"]')!.click();
  await table.updateComplete;
  expect(listedKeys(el)).toEqual(["u2", "u1"]);
});

describe("built-in units", () => {
  const kilogram: UnitWithProductCount = {
    id: "kilogram",
    staffName: "Kilogram",
    staffAbbreviation: "kg",
    name: { en: "Kilogram" },
    abbreviation: { en: "kg" },
    precision: 3,
    measure: true,
    hardwareUnit: "kg",
    productCount: 15,
  };
  const gram: UnitWithProductCount = {
    ...kilogram,
    id: "gram",
    staffName: "Gram",
    staffAbbreviation: "g",
    name: { en: "Gram" },
    abbreviation: { en: "g" },
    precision: 0,
    hardwareUnit: "g",
    productCount: 0,
  };
  const portion: UnitWithProductCount = {
    id: "portion",
    staffName: "Portion",
    staffAbbreviation: "ptn",
    name: { en: "Portion" },
    abbreviation: { en: "ptn" },
    precision: 2,
    productCount: 1,
  };
  const box: UnitWithProductCount = {
    ...portion,
    id: "box",
    staffName: "Box",
    staffAbbreviation: "bx",
    precision: 1,
  };

  async function mountBuiltIn(
    list: UnitWithProductCount[] = [kilogram, portion],
  ): Promise<{ el: UnitsScreen; table: HTMLElementTagNameMap["wt-data-table"] }> {
    setLocale("en-GB");
    const el = await mount(
      stubApi({
        listUnitsWithProductCounts: vi.fn().mockResolvedValue(list),
        listUnitProducts: vi.fn().mockResolvedValue(inUseProducts),
      }),
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    return { el, table };
  }
  const rowOf = (table: Element, id: string) =>
    table.shadowRoot!.querySelector<HTMLElement>(`tr[data-row-key="${id}"]`)!;
  const activator = (table: Element, id: string) =>
    rowOf(table, id).querySelector<HTMLAnchorElement>("a.row-activate")!;
  const productsWindow = (el: UnitsScreen) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>("[data-test=in-use-dialog]")!;
  const editor = (el: UnitsScreen) => el.shadowRoot!.querySelector("dashboard-unit-form")!;

  it("marks a built-in unit and ends its row in a link arrow, with no menu", async () => {
    const { table } = await mountBuiltIn();
    const builtIn = rowOf(table, "kilogram");
    expect.soft(builtIn.querySelector("wt-lozenge")?.textContent?.trim()).toBe("Built in");
    expect.soft(builtIn.querySelector("wt-row-actions")).toBeNull();
    expect.soft(builtIn.querySelector('wt-icon[name="chevron-right"]')).not.toBeNull();
    expect.soft(activator(table, "kilogram").ariaLabel).toBe("Products sold in Kilogram");
    expect.soft(activator(table, "kilogram").pathname).toBe("/units/view/kilogram");
    expect.soft(builtIn.querySelectorAll("td")[2]!.textContent!.trim()).toBe("");

    const own = rowOf(table, "portion");
    expect(own.querySelector("wt-lozenge")).toBeNull();
    expect(own.querySelector("wt-row-actions")).not.toBeNull();
    expect(own.querySelector('wt-icon[name="chevron-right"]')).toBeNull();
    expect(activator(table, "portion").ariaLabel).toBe("Edit Portion");
    expect(activator(table, "portion").pathname).toBe("/units/unit/portion");
    expect(own.querySelectorAll("td")[2]!.textContent).toContain("1.25 ptn");
  });

  it("opens the products sold in a built-in unit from its row and returns focus to the row", async () => {
    history.replaceState(null, "", "/units");
    const { el, table } = await mountBuiltIn();
    await userEvent.click(activator(table, "kilogram"), { position: { x: 8, y: 12 } });
    await expect.poll(() => productsWindow(el).open).toBe(true);
    expect(location.pathname).toBe("/units/view/kilogram");
    expect(productsWindow(el).getAttribute("heading")).toBe("Products sold in Kilogram");
    expect(productsWindow(el).querySelector(".in-use-summary")!.textContent!.trim()).toBe(
      "2 products",
    );
    expect(editor(el).open).toBe(false);
    productsWindow(el).querySelector<HTMLElement>("[data-test=cancel-in-use]")!.click();
    await expect.poll(() => productsWindow(el).open).toBe(false);
    await expect.poll(() => table.shadowRoot!.activeElement).toBe(activator(table, "kilogram"));

    await userEvent.click(activator(table, "portion"), { position: { x: 8, y: 12 } });
    await expect.poll(() => editor(el).value?.id).toBe("portion");
  });

  it("returns focus to a built-in unit's row when its products reopen with Forward", async () => {
    history.replaceState(null, "", "/units");
    const { el, table } = await mountBuiltIn();
    const row = activator(table, "kilogram");
    await userEvent.click(row, { position: { x: 8, y: 12 } });
    await expect.poll(() => productsWindow(el).open).toBe(true);
    history.back();
    await expect.poll(() => table.shadowRoot!.activeElement).toBe(row);
    row.blur();
    history.forward();
    await expect.poll(() => productsWindow(el).open).toBe(true);
    productsWindow(el).querySelector<HTMLElement>("[data-test=cancel-in-use]")!.click();
    await expect.poll(() => table.shadowRoot!.activeElement).toBe(row);
  });

  it("shows only the list at a built-in unit's old edit address", async () => {
    history.replaceState(null, "", "/units/unit/kilogram");
    const { el, table } = await mountBuiltIn();
    await expect.poll(() => location.pathname).toBe("/units");
    expect(editor(el).open).toBe(false);
    expect(productsWindow(el).open).toBe(false);
    expect(el.shadowRoot!.querySelector('wt-banner[variant="floating-dismissible"]')).toBeNull();
    expect(rowOf(table, "kilogram")).not.toBeNull();
  });

  it("still opens an own unit at its edit address beside a built-in one", async () => {
    history.replaceState(null, "", "/units/unit/portion");
    const { el } = await mountBuiltIn();
    await expect.poll(() => editor(el).value?.id).toBe("portion");
    expect(location.pathname).toBe("/units/unit/portion");
  });

  it("offers no Filters button while every unit is built in, and keeps the search", async () => {
    const { el, table } = await mountBuiltIn([kilogram, gram]);
    expect(table.shadowRoot!.querySelector(".filters-trigger")).toBeNull();
    await typeTableSearch(el, "kilogram");
    expect(listedKeys(el)).toEqual(["kilogram"]);
  });

  it.each([
    { holds: "only built-in units", list: [gram, kilogram], shown: false },
    { holds: "an own unit", list: [kilogram, portion], shown: true },
  ])("keeps Filters while the first read is pending, then answers with $holds", async (c) => {
    let answer!: (list: UnitWithProductCount[]) => void;
    const firstRead = new Promise<UnitWithProductCount[]>((resolve) => (answer = resolve));
    const el = await mount(
      stubApi({ listUnitsWithProductCounts: vi.fn().mockReturnValue(firstRead) }),
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const button = () => table.shadowRoot!.querySelector(".filters-trigger");
    await table.updateComplete;
    expect(table.loading).toBe(true);
    expect(button()).not.toBeNull();

    answer(c.list);
    await expect.poll(() => listedKeys(el)).toEqual(c.list.map(({ id }) => id));
    expect(button() !== null).toBe(c.shown);
  });

  it("filters decimal places by own units only", async () => {
    const { el, table } = await mountBuiltIn([kilogram, gram, portion, box]);
    expect(table.shadowRoot!.querySelector(".filters-trigger")).not.toBeNull();
    const filter = table.columns.find((column) => column.key === "precision")!.filter!;
    expect(filter.options.map(({ value }) => value)).toEqual(["1", "2"]);
    await chooseOptions(
      table.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="precision"]')!,
      ["2"],
    );
    await table.updateComplete;
    expect(listedKeys(el)).toEqual(["portion"]);
  });

  it("keeps built-in units after the others when sorting by decimal places either way", async () => {
    const { el, table } = await mountBuiltIn([kilogram, gram, portion, box]);
    const heading = table.shadowRoot!.querySelector<HTMLElement>('[data-sort="precision"]')!;
    heading.click();
    await table.updateComplete;
    expect(listedKeys(el)).toEqual(["box", "portion", "kilogram", "gram"]);
    heading.click();
    await table.updateComplete;
    expect(listedKeys(el)).toEqual(["portion", "box", "kilogram", "gram"]);
  });

  it("puts the badge first under a built-in unit's name on a phone, without decimal places", async () => {
    await page.viewport(390, 844);
    const { table } = await mountBuiltIn();
    await expect.poll(() => table.hasAttribute("phone-rows")).toBe(true);
    const detail = (id: string) =>
      rowOf(table, id)
        .querySelector('[part="phone-row-detail"]')!
        .textContent!.replace(/\s+/g, " ")
        .trim();
    expect(detail("kilogram")).toBe("Built in · kg · Weight or volume: Yes · Products: 15");
    expect(detail("portion")).toBe(
      "ptn · Decimal places: 2 (1.25 ptn) · Weight or volume: No · Products: 1",
    );
  });

  it("keeps the badge clear of the name above and the line below in a phone row", async () => {
    await page.viewport(390, 844);
    const { el, table } = await mountBuiltIn();
    // Narrow enough that Products wraps under the badge whatever the fonts.
    el.style.width = "300px";
    await expect.poll(() => table.hasAttribute("phone-rows")).toBe(true);
    const row = rowOf(table, "kilogram");
    const badge = row.querySelector("wt-lozenge")!.getBoundingClientRect();
    const name = row.querySelector('[part="phone-row-title"]')!.getBoundingClientRect();
    const detail = document.createRange();
    detail.selectNodeContents(row.querySelector('[part="phone-row-detail"]')!);
    const lineBelow = [...detail.getClientRects()].at(-1)!;
    expect(lineBelow.top).toBeGreaterThan(badge.top + badge.height / 2);
    expect.soft(badge.top - name.bottom).toBeGreaterThan(0);
    expect.soft(lineBelow.top - badge.bottom).toBeGreaterThanOrEqual(0);
  });
});
