import { page } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import { applyTokens } from "@waitron/ui";
import type { RoutingPeriod } from "../routing-types.js";
import type { RoutingCellEditor, RoutingCellEditorCell } from "./routing-cell-editor.js";
import "./routing-cell-editor.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";

const dining = { departmentId: "dining", departmentName: "Dining", colour: "blue" as const };
const bar = { departmentId: "bar", departmentName: "Bar", colour: "blue" as const };
const PERIODS: RoutingPeriod[] = [
  { id: "breakfast", ...dining, name: "Breakfast", productIds: ["mojito"] },
  { id: "lunch", ...dining, name: "Lunch", productIds: ["mojito", "bread"] },
  { id: "brunch", ...dining, name: "Brunch", productIds: ["bread"] },
  { id: "bar-lunch", ...bar, name: "Lunch", productIds: ["daiquiri"] },
  { id: "bar-late", ...bar, name: "Late", productIds: ["bread"] },
  {
    id: "old-lunch",
    departmentId: "old",
    departmentName: "Old",
    departmentInactive: true,
    colour: "blue",
    name: "Lunch",
    productIds: ["mojito"],
  },
];
const STATIONS = [
  { id: "up", name: "Upstairs", active: true },
  { id: "down", name: "Downstairs", active: true },
  { id: "off", name: "Off", active: false },
];
const up = { kind: "station", stationId: "up" } as const;
const down = { kind: "station", stationId: "down" } as const;
const cocktails = { kind: "category", categoryId: "cocktails" } as const;

const hosts: HTMLElement[] = [];
beforeEach(() => setLocale("en"));
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
  setLocale("en");
});

async function mount(
  cell: Partial<RoutingCellEditorCell> = {},
  options: {
    zoneDepartmentId?: string | null;
    zoneWithoutDepartment?: boolean;
    rowProductIds?: string[];
  } = {},
) {
  const el = document.createElement("routing-cell-editor");
  el.cell = {
    address: {
      row: cocktails,
      zoneId: options.zoneDepartmentId || options.zoneWithoutDepartment ? "terrace" : null,
    },
    label: "Cocktails, Terrace",
    target: up,
    ...cell,
  };
  el.periods = PERIODS;
  el.stations = STATIONS;
  el.rowProductIds = options.rowProductIds ?? ["mojito", "daiquiri"];
  el.zoneDepartmentId = options.zoneDepartmentId ?? null;
  el.zoneWithoutDepartment = options.zoneWithoutDepartment ?? false;
  el.open = true;
  applyTokens(el);
  hosts.push(el);
  document.body.append(el);
  await el.updateComplete;
  return el;
}

type Combobox = HTMLElementTagNameMap["wt-combobox"];
const all = <T extends Element = Combobox>(el: RoutingCellEditor, selector: string) => [
  ...el.shadowRoot!.querySelectorAll<T>(selector),
];
const one = <T extends Element = HTMLElement>(el: RoutingCellEditor, selector: string) =>
  el.shadowRoot!.querySelector<T>(selector);
const linePeriods = (el: RoutingCellEditor) => all(el, "[name=line-periods]");
const lineTargets = (el: RoutingCellEditor) => all(el, "[name=line-target]");
const offered = (field: Combobox) => field.options.map((option) => option.value);
const button = (el: RoutingCellEditor, test: string) =>
  one<HTMLElementTagNameMap["wt-button"]>(el, `[data-test=${test}]`);
const bottom = (el: RoutingCellEditor) =>
  one<HTMLElementTagNameMap["wt-form-actions"]>(el, "wt-form-actions")!.error;

async function pick(el: RoutingCellEditor, field: Combobox, detail: object) {
  field.dispatchEvent(new CustomEvent("wt-change", { detail, bubbles: true, composed: true }));
  await el.updateComplete;
}
async function click(el: RoutingCellEditor, test: string) {
  button(el, test)!.click();
  await el.updateComplete;
}
function events(el: RoutingCellEditor, name: string) {
  const seen: unknown[] = [];
  el.addEventListener(name, (event) => seen.push((event as CustomEvent).detail));
  return seen;
}

it("offers a zone column its department's periods that meet the row, ungrouped", async () => {
  const el = await mount({}, { zoneDepartmentId: "dining" });
  await click(el, "add-line");
  const [periods] = linePeriods(el);
  expect(periods!.multiple).toBe(true);
  expect(offered(periods!)).toEqual(["breakfast", "lunch"]);
  expect(periods!.options.every((option) => option.group === undefined)).toBe(true);
});

it.each([
  ["en", "Station", "Any other time, and after last orders"],
  [
    "es",
    VENUE_SERVICE_STRINGS.es["routing.line_station"],
    VENUE_SERVICE_STRINGS.es["routing.any_other_time"],
  ],
] as const)("names the fallback for the current routes in %s", async (locale, station, other) => {
  setLocale(locale);
  const el = await mount();
  const label = () => one<Combobox>(el, "[name=target]")!.label;
  expect(label()).toBe(station);
  await click(el, "add-line");
  expect(label()).toBe(other);
  await click(el, "remove-line");
  expect(label()).toBe(station);
});

it.each([390, 1280])(
  "aligns both station fields and shares a route evenly at %i px",
  async (width) => {
    await page.viewport(width, 800);
    try {
      const el = await mount({ periods: [{ periodId: "lunch", target: down }] });
      await Promise.all(all(el, "wt-combobox").map((field) => field.updateComplete));
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const periods = linePeriods(el)[0]!.getBoundingClientRect();
      const station = lineTargets(el)[0]!.getBoundingClientRect();
      const fallback = one<Combobox>(el, "[name=target]")!.getBoundingClientRect();
      expect(periods.width).toBeGreaterThan(0);
      expect(Math.abs(periods.width - station.width)).toBeLessThanOrEqual(1);
      expect(Math.abs(periods.top - station.top)).toBeLessThanOrEqual(1);
      expect(Math.abs(fallback.right - station.right)).toBeLessThanOrEqual(1);
    } finally {
      await page.viewport(1280, 800);
    }
  },
);

it.each(
  ["en", "es", "ca-ES", "ca-ES-valencia"].flatMap((locale) =>
    ["", 'Verdana, "DejaVu Sans"'].map((font) => [locale, font]),
  ),
)("shows the full fallback label in %s at phone width (font %j)", async (locale, font) => {
  await page.viewport(390, 800);
  try {
    setLocale(locale);
    const el = await mount({ periods: [{ periodId: "lunch", target: down }] });
    if (font) {
      const family = getComputedStyle(el).getPropertyValue("--wt-font-family");
      el.style.setProperty("--wt-font-family", `${font}, ${family}`);
    }
    const fallback = one<Combobox>(el, "[name=target]")!;
    await fallback.updateComplete;
    await document.fonts.ready;
    const text = fallback.shadowRoot!.querySelector<HTMLElement>(".field-label-text")!;
    expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
  } finally {
    await page.viewport(1280, 800);
  }
});

it("offers Every zone every active department's periods that meet the row, grouped by department", async () => {
  const el = await mount();
  await click(el, "add-line");
  const [periods] = linePeriods(el);
  expect(periods!.options).toEqual([
    { value: "breakfast", label: "Breakfast", group: "Dining" },
    { value: "lunch", label: "Lunch", group: "Dining", valueLabel: "Lunch (Dining)" },
    { value: "bar-lunch", label: "Lunch", group: "Bar", valueLabel: "Lunch (Bar)" },
  ]);
});

it("offers the station choices beside each line and for any other time", async () => {
  const el = await mount();
  await click(el, "add-line");
  const expected = [
    { value: "station:up", label: "Upstairs" },
    { value: "station:down", label: "Downstairs" },
    { value: "no_preparation", fixed: true, label: "No preparation" },
  ];
  expect(lineTargets(el)[0]!.options).toEqual(expected);
  expect(one<Combobox>(el, "[name=target]")!.options).toEqual(expected);
  expect(one<Combobox>(el, "[name=target]")!.label).toBe("Any other time, and after last orders");
  expect(one<Combobox>(el, "[name=target]")!.required).toBe(true);
});

it("keeps a stored line's period offered in the line holding its stored target after its menus drop the row", async () => {
  const el = await mount({ periods: [{ periodId: "brunch", target: down }] });
  const [periods] = linePeriods(el);
  expect(periods!.values).toEqual(["brunch"]);
  expect(lineTargets(el)[0]!.value).toBe("station:down");
  expect(offered(periods!)).toEqual(["breakfast", "lunch", "brunch", "bar-lunch"]);
  await pick(el, periods!, { values: [] });
  expect(offered(linePeriods(el)[0]!)).toContain("brunch");
  await click(el, "add-line");
  expect(offered(linePeriods(el)[1]!)).not.toContain("brunch");
});

it("still shows a stored line naming a switched-off department's period", async () => {
  const el = await mount({ periods: [{ periodId: "old-lunch", target: down }] });
  const [periods] = linePeriods(el);
  expect(periods!.values).toEqual(["old-lunch"]);
  expect(periods!.options.find((option) => option.value === "old-lunch")).toEqual({
    value: "old-lunch",
    label: "Lunch",
    group: "Old",
    valueLabel: "Lunch (Old)",
  });
  await click(el, "add-line");
  expect(offered(linePeriods(el)[1]!)).not.toContain("old-lunch");
});

it("does not offer a period one line holds in another line", async () => {
  const el = await mount({ periods: [{ periodId: "lunch", target: down }] });
  await click(el, "add-line");
  expect(offered(linePeriods(el)[1]!)).toEqual(["breakfast", "bar-lunch"]);
  await pick(el, linePeriods(el)[1]!, { values: ["breakfast"] });
  expect(offered(linePeriods(el)[0]!)).toEqual(["lunch", "bar-lunch"]);
});

it("groups stored lines by target and saves an added line with the cell's choice", async () => {
  const el = await mount({
    periods: [
      { periodId: "lunch", target: down },
      { periodId: "breakfast", target: down },
    ],
  });
  expect(linePeriods(el).map((field) => field.values)).toEqual([["breakfast", "lunch"]]);
  const saves = events(el, "routing-cell-save");
  await click(el, "add-line");
  await pick(el, linePeriods(el)[1]!, { values: ["bar-lunch"] });
  await pick(el, lineTargets(el)[1]!, { value: "no_preparation" });
  await click(el, "save-cell");
  expect(saves).toEqual([
    {
      target: up,
      periods: [
        { periodId: "breakfast", target: down },
        { periodId: "lunch", target: down },
        { periodId: "bar-lunch", target: { kind: "no_preparation" } },
      ],
    },
  ]);
});

it("saves two lines naming one station as that station's periods", async () => {
  const el = await mount();
  await click(el, "add-line");
  await click(el, "add-line");
  await pick(el, linePeriods(el)[0]!, { values: ["lunch"] });
  await pick(el, lineTargets(el)[0]!, { value: "station:down" });
  await pick(el, linePeriods(el)[1]!, { values: ["breakfast"] });
  await pick(el, lineTargets(el)[1]!, { value: "station:down" });
  const saves = events(el, "routing-cell-save");
  await click(el, "save-cell");
  expect(saves).toEqual([
    {
      target: up,
      periods: [
        { periodId: "lunch", target: down },
        { periodId: "breakfast", target: down },
      ],
    },
  ]);
});

it("Remove takes a line away and saving sends no lines", async () => {
  const el = await mount({ periods: [{ periodId: "lunch", target: down }] });
  const saves = events(el, "routing-cell-save");
  await click(el, "remove-line");
  expect(linePeriods(el)).toEqual([]);
  await click(el, "save-cell");
  expect(saves).toEqual([{ target: up, periods: [] }]);
});

it("marks an unfinished line and blocks Save until it is fixed", async () => {
  const el = await mount();
  const saves = events(el, "routing-cell-save");
  await click(el, "add-line");
  await click(el, "save-cell");
  expect(saves).toEqual([]);
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(linePeriods(el)[0]);
  expect(linePeriods(el)[0]!.error).toBe("Choose at least one period.");
  expect(lineTargets(el)[0]!.error).toBe("Choose a station.");
  expect(bottom(el)).toBe("");
  expect(button(el, "save-cell")!.disabled).toBe(true);
  await pick(el, linePeriods(el)[0]!, { values: ["lunch"] });
  await pick(el, lineTargets(el)[0]!, { value: "station:down" });
  expect(bottom(el)).toBe("");
  await click(el, "save-cell");
  expect(saves).toEqual([{ target: up, periods: [{ periodId: "lunch", target: down }] }]);
});

it("a different cell starts without the previous cell's validation marks", async () => {
  const el = await mount();
  await click(el, "add-line");
  await click(el, "save-cell");
  expect(bottom(el)).toBe("");
  el.cell = { address: { row: cocktails, zoneId: "bar" }, label: "Cocktails, Bar", target: null };
  await el.updateComplete;
  expect(one<Combobox>(el, "[name=target]")!.error).toBe("");
  expect(bottom(el)).toBe("");
  expect(button(el, "save-cell")!.disabled).toBe(true);
});

it("requires a station for any other time", async () => {
  const el = await mount({ target: null, inherited: true });
  const saves = events(el, "routing-cell-save");
  await click(el, "save-cell");
  expect(saves).toEqual([]);
  expect(one<Combobox>(el, "[name=target]")!.error).toBe("Choose a station.");
});

it("offers Clear only for a stored cell, and Clear asks the screen to clear it", async () => {
  const stored = await mount();
  const clears = events(stored, "routing-cell-clear");
  await click(stored, "clear-cell");
  expect(clears).toHaveLength(1);
  const inherited = await mount({ inherited: true });
  expect(button(inherited, "clear-cell")).toBeNull();
});

it("offers Go back to the fallback above the footer and sends the clear", async () => {
  const el = await mount({
    place: "Cocktails on the Terrace",
    fallback: { station: "Downstairs", reason: "the station chosen for Cocktails in all zones" },
  });
  const clears = events(el, "routing-cell-clear");
  const clear = button(el, "clear-cell")!;
  expect(clear.variant).toBe("secondary");
  expect(clear.textContent!.trim()).toBe("Go back to Downstairs");
  expect(clear.closest("wt-form-actions")).toBeNull();
  expect(one(el, "[data-test=route-explanation]")!.textContent!.replace(/\s+/g, " ").trim()).toBe(
    "Cocktails on the Terrace go to Upstairs. Without this choice they would go to Downstairs, the station chosen for Cocktails in all zones.",
  );
  await click(el, "clear-cell");
  expect(clears).toEqual([null]);
});

it.each(["en", "es"] as const)(
  "keeps the footer's buttons inside the dialog at a 390 px window, in %s",
  async (locale) => {
    setLocale(locale);
    await page.viewport(390, 800);
    try {
      const el = await mount();
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const modal = one(el, "wt-modal")!;
      const dialog = modal.shadowRoot!.querySelector("dialog")!.getBoundingClientRect();
      expect(dialog.right).toBeLessThanOrEqual(390);
      for (const test of ["cancel-cell", "clear-cell", "save-cell"]) {
        const box = button(el, test)!.getBoundingClientRect();
        expect(box.width).toBeGreaterThan(0);
        expect(box.left).toBeGreaterThanOrEqual(dialog.left);
        expect(box.right).toBeLessThanOrEqual(dialog.right);
      }
    } finally {
      await page.viewport(1280, 800);
    }
  },
);

it("shows a stored switched-off or unknown station as a disabled choice", async () => {
  const el = await mount({ target: { kind: "station", stationId: "off" } });
  expect(one<Combobox>(el, "[name=target]")!.options).toContainEqual({
    value: "station:off",
    label: "Off (Disabled)",
    disabled: true,
    fixed: true,
  });
  const gone = await mount({
    periods: [{ periodId: "lunch", target: { kind: "station", stationId: "gone" } }],
  });
  expect(lineTargets(gone)[0]!.options).toContainEqual({
    value: "station:gone",
    label: "station:gone",
    disabled: true,
    fixed: true,
  });
});

it("drops a line's period the model no longer lists, without counting it as a change", async () => {
  const el = await mount({
    periods: [
      { periodId: "deleted", target: down },
      { periodId: "lunch", target: down },
    ],
  });
  expect(linePeriods(el).map((field) => field.values)).toEqual([["lunch"]]);
  expect(button(el, "save-cell")!.disabled).toBe(true);
  const inherited = await mount({
    inherited: true,
    periods: [{ periodId: "deleted", target: down }],
  });
  expect(linePeriods(inherited)).toEqual([]);
  expect(one(inherited, "[data-test=not-copied]")).toBeNull();
});

it("ignores every change and action while saving", async () => {
  const el = await mount({ periods: [{ periodId: "lunch", target: down }] });
  const fired: string[] = [];
  for (const name of ["routing-cell-save", "routing-cell-clear", "routing-cell-close"])
    el.addEventListener(name, () => fired.push(name));
  await pick(el, one<Combobox>(el, "[name=target]")!, { value: "station:down" });
  el.busy = true;
  await el.updateComplete;
  await pick(el, one<Combobox>(el, "[name=target]")!, { value: "no_preparation" });
  await pick(el, linePeriods(el)[0]!, { values: [] });
  await pick(el, lineTargets(el)[0]!, { value: "station:up" });
  for (const test of ["remove-line", "add-line", "clear-cell", "cancel-cell", "save-cell"])
    await click(el, test);
  expect(one<Combobox>(el, "[name=target]")!.value).toBe("station:down");
  expect(linePeriods(el).map((field) => [field.values, field.disabled])).toEqual([
    [["lunch"], true],
  ]);
  expect(lineTargets(el)[0]!.value).toBe("station:down");
  expect([fired, el.open]).toEqual([[], true]);
});

it("puts a not_offered refusal under the line holding its period, until that line changes", async () => {
  const el = await mount({
    periods: [
      { periodId: "lunch", target: down },
      { periodId: "brunch", target: up },
    ],
  });
  await pick(el, one<Combobox>(el, "[name=target]")!, { value: "station:down" });
  el.refusal = {
    code: "route.period_invalid",
    params: { periodId: "brunch", reason: "not_offered" },
  };
  await el.updateComplete;
  const [, brunchLine] = linePeriods(el);
  expect(brunchLine!.values).toEqual(["brunch"]);
  expect(brunchLine!.error).toBe("Brunch offers none of these products.");
  expect(linePeriods(el)[0]!.error).toBe("");
  expect(bottom(el)).toBe("");
  expect(button(el, "save-cell")!.disabled).toBe(false);
  await pick(el, lineTargets(el)[1]!, { value: "station:down" });
  expect(linePeriods(el)[1]!.error).toBe("");
  expect(bottom(el)).toBe("");
});

it("words the other refusals of a period under its line", async () => {
  const el = await mount({ periods: [{ periodId: "bar-lunch", target: down }] });
  el.refusal = {
    code: "route.period_invalid",
    params: { periodId: "bar-lunch", reason: "other_department" },
  };
  await el.updateComplete;
  expect(linePeriods(el)[0]!.error).toBe("Lunch is another department's.");
  el.refusal = {
    code: "route.period_invalid",
    params: { periodId: "bar-lunch", reason: "repeated" },
  };
  await el.updateComplete;
  expect(linePeriods(el)[0]!.error).toBe("Lunch is in two routes.");
});

it("puts a refusal naming no shown line at the bottom", async () => {
  const el = await mount();
  el.refusal = { code: "route.period_invalid", params: { periodId: "gone", reason: "repeated" } };
  await el.updateComplete;
  expect(bottom(el)).toBe("The change could not be saved.");
  el.refusal = { code: "route.station_inactive", params: { stationId: "off" } };
  await el.updateComplete;
  expect(bottom(el)).toBe("This station is disabled. Choose an active station.");
});

it("opens a content-sized editor at 640 px on a wide display", async () => {
  await page.viewport(1280, 800);
  const el = await mount();
  const modal = one<HTMLElementTagNameMap["wt-modal"]>(el, "wt-modal")!;
  await modal.updateComplete;
  const dialog = modal.shadowRoot!.querySelector("dialog")!;
  expect(dialog.getBoundingClientRect().width).toBeCloseTo(640, 0);
  expect(dialog.getBoundingClientRect().height).toBeLessThan(400);
});

it("Cancel closes and tells the screen", async () => {
  const el = await mount();
  const cancels = events(el, "routing-cell-close");
  const modal = one<HTMLElementTagNameMap["wt-modal"]>(el, "wt-modal")!;
  const closed = new Promise((resolve) =>
    modal.addEventListener("wt-close", resolve, { once: true }),
  );
  await click(el, "cancel-cell");
  await closed;
  await expect.poll(() => cancels.length).toBe(1);
  await expect.poll(() => el.open).toBe(false);
});

it("names the destination and why it is used before offering Set here", async () => {
  const el = await mount({
    inherited: true,
    place: "Cocktails on the Terrace",
    fallback: { station: "Upstairs", reason: "the station chosen for Cocktails in all zones" },
  });
  expect(one(el, "[data-test=route-explanation]")!.textContent!.trim()).toBe(
    "Cocktails on the Terrace go to Upstairs, the station chosen for Cocktails in all zones.",
  );
  expect(one(el, "[data-test=route-explanation] strong")?.textContent).toBe("Upstairs");
  expect(button(el, "save-cell")!.textContent!.trim()).toBe("Set here");
  expect(button(el, "save-cell")!.disabled).toBe(false);
  expect(button(el, "add-line")!.textContent!.trim()).toBe(
    "+ A different station at certain times",
  );
  expect(button(el, "add-line")!.variant).toBe("link");
});

it("a Terrace cell inheriting two departments' Lunches keeps only its department's", async () => {
  const el = await mount(
    {
      inherited: true,
      periods: [
        { periodId: "lunch", target: down },
        { periodId: "bar-lunch", target: down },
      ],
    },
    { zoneDepartmentId: "dining" },
  );
  expect(linePeriods(el).map((field) => field.values)).toEqual([["lunch"]]);
  expect(one(el, "[data-test=not-copied]")!.textContent!.trim()).toBe(
    "Not copied: Lunch (Bar) — another department's",
  );
  const saves = events(el, "routing-cell-save");
  await click(el, "save-cell");
  expect(saves).toEqual([{ target: up, periods: [{ periodId: "lunch", target: down }] }]);
});

it("offers a zone that serves no department no period lines, and copies none it inherits", async () => {
  const el = await mount(
    { inherited: true, periods: [{ periodId: "lunch", target: down }] },
    { zoneWithoutDepartment: true },
  );
  expect(button(el, "add-line")).toBeNull();
  expect(linePeriods(el)).toEqual([]);
  expect(one(el, "[data-test=not-copied]")!.textContent!.trim()).toBe(
    "Not copied: Lunch (Dining) — another department's",
  );
  const saves = events(el, "routing-cell-save");
  await click(el, "save-cell");
  expect(saves).toEqual([{ target: up, periods: [] }]);
});

it("leaves out an inherited period whose menus dropped the row's products", async () => {
  const el = await mount({
    inherited: true,
    periods: [
      { periodId: "lunch", target: down },
      { periodId: "brunch", target: down },
    ],
  });
  expect(linePeriods(el).map((field) => field.values)).toEqual([["lunch"]]);
  expect(one(el, "[data-test=not-copied]")!.textContent!.trim()).toBe(
    "Not copied: Brunch — offers none of these products",
  );
  const saves = events(el, "routing-cell-save");
  await click(el, "save-cell");
  expect(saves).toEqual([{ target: up, periods: [{ periodId: "lunch", target: down }] }]);
});

it("leaves out a category's Lunch from a product row Lunch does not offer, and names both reasons", async () => {
  const el = await mount(
    {
      address: { row: { kind: "product", productId: "daiquiri" }, zoneId: "terrace" },
      label: "Daiquiri, Terrace",
      inherited: true,
      periods: [
        { periodId: "lunch", target: down },
        { periodId: "breakfast", target: up },
        { periodId: "bar-late", target: down },
      ],
    },
    { zoneDepartmentId: "dining", rowProductIds: ["daiquiri"] },
  );
  expect(linePeriods(el)).toEqual([]);
  expect(one(el, "[data-test=not-copied]")!.textContent!.trim()).toBe(
    "Not copied: Breakfast — offers none of these products; Lunch — offers none of these products; Late (Bar) — another department's",
  );
  const saves = events(el, "routing-cell-save");
  await click(el, "save-cell");
  expect(saves).toEqual([{ target: up, periods: [] }]);
});

it("shows no left-out line when every inherited period is kept", async () => {
  const el = await mount({
    inherited: true,
    periods: [{ periodId: "lunch", target: down }],
  });
  expect(one(el, "[data-test=not-copied]")).toBeNull();
});

it("speaks Spanish", async () => {
  setLocale("es");
  const words = VENUE_SERVICE_STRINGS.es;
  const place = words["routing.editor_zone"]
    .replace("{row}", "Cocktails")
    .replace("{zone}", "Terrace");
  const reason = words["routing.editor_reason_category_zone"]
    .replace("{row}", "Drinks")
    .replace("{zone}", "Terrace");
  const el = await mount({
    inherited: true,
    place,
    fallback: { station: "Upstairs", reason },
  });
  expect(one<Combobox>(el, "[name=target]")!.label).toBe(
    VENUE_SERVICE_STRINGS.es["routing.line_station"],
  );
  expect(button(el, "add-line")!.textContent!.trim()).toBe(
    VENUE_SERVICE_STRINGS.es["routing.add_line"],
  );
  expect(one(el, "[data-test=route-explanation]")!.textContent!.trim()).toBe(
    `${place} van a Upstairs, ${reason}.`,
  );
  expect(button(el, "save-cell")!.textContent!.trim()).toBe(words["routing.editor_pin"]);
});

it("keeps the draft and a refusal when handed a new object for the same cell, and starts afresh for another cell", async () => {
  const el = await mount({
    periods: [
      { periodId: "lunch", target: down },
      { periodId: "brunch", target: up },
    ],
  });
  await pick(el, one<Combobox>(el, "[name=target]")!, { value: "station:down" });
  el.refusal = {
    code: "route.period_invalid",
    params: { periodId: "brunch", reason: "not_offered" },
  };
  await el.updateComplete;
  el.cell = { ...el.cell!, address: { ...el.cell!.address } };
  await el.updateComplete;
  expect(one<Combobox>(el, "[name=target]")!.value).toBe("station:down");
  expect(linePeriods(el)[1]!.error).toBe("Brunch offers none of these products.");
  expect(button(el, "save-cell")!.disabled).toBe(false);
  el.refusal = { code: "route.station_inactive", params: { stationId: "off" } };
  el.cell = { ...el.cell!, periods: [...el.cell!.periods!] };
  await el.updateComplete;
  expect(one<Combobox>(el, "[name=target]")!.value).toBe("station:down");
  expect(bottom(el)).toBe("This station is disabled. Choose an active station.");
  el.cell = {
    ...el.cell!,
    address: { row: { kind: "product", productId: "mojito" }, zoneId: null },
  };
  await el.updateComplete;
  expect(one<Combobox>(el, "[name=target]")!.value).toBe("station:up");
  expect(bottom(el)).toBe("");
  expect(button(el, "save-cell")!.disabled).toBe(true);
});

it("offers a stored period only in a line with its stored station", async () => {
  const el = await mount({ periods: [{ periodId: "brunch", target: down }] });
  await pick(el, linePeriods(el)[0]!, { values: [] });
  await click(el, "add-line");
  await pick(el, lineTargets(el)[1]!, { value: "station:up" });
  expect(offered(linePeriods(el)[1]!)).not.toContain("brunch");
  await pick(el, lineTargets(el)[1]!, { value: "station:down" });
  expect(offered(linePeriods(el)[1]!)).toContain("brunch");
});

const removeNames = (el: RoutingCellEditor) =>
  all<HTMLElementTagNameMap["wt-button"]>(el, "[data-test=remove-line]").map((remove) =>
    remove.shadowRoot!.querySelector("button")!.getAttribute("aria-label"),
  );

it("names a period another offered period shares a name with by its department, and only then", async () => {
  const el = await mount({
    periods: [
      { periodId: "lunch", target: down },
      { periodId: "breakfast", target: down },
      { periodId: "bar-lunch", target: up },
    ],
  });
  const [first, second] = linePeriods(el);
  await expect
    .element(first!.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!, { timeout: 1000 })
    .toHaveAccessibleName(/Breakfast, Lunch \(Dining\)$/);
  expect(second!.options.find((option) => option.value === "bar-lunch")!.valueLabel).toBe(
    "Lunch (Bar)",
  );
  expect(second!.options.find((option) => option.value === "bar-lunch")!.label).toBe("Lunch");
  const zone = await mount(
    { periods: [{ periodId: "lunch", target: down }] },
    { zoneDepartmentId: "dining" },
  );
  expect(linePeriods(zone)[0]!.options.every((option) => option.valueLabel === undefined)).toBe(
    true,
  );
  expect(removeNames(zone)).toEqual(["Remove Lunch"]);
});

it("names each line's Remove by its periods, or by its place while it has none", async () => {
  const el = await mount({
    periods: [
      { periodId: "lunch", target: down },
      { periodId: "breakfast", target: down },
      { periodId: "bar-lunch", target: up },
    ],
  });
  await click(el, "add-line");
  expect(removeNames(el)).toEqual([
    "Remove Breakfast, Lunch (Dining)",
    "Remove Lunch (Bar)",
    "Remove route 3",
  ]);
  setLocale("es");
  const es = await mount({ periods: [{ periodId: "bar-lunch", target: up }] });
  await click(es, "add-line");
  expect(removeNames(es)).toEqual(["Quitar Lunch (Bar)", "Quitar ruta 2"]);
});

it("says in Spanish which inherited periods were not copied", async () => {
  setLocale("es");
  const el = await mount({
    inherited: true,
    periods: [{ periodId: "brunch", target: down }],
  });
  expect(one(el, "[data-test=not-copied]")!.textContent!.trim()).toBe(
    "Sin copiar: Brunch — no ofrece ninguno de estos productos",
  );
});

it("takes a period deleted live out of the draft, keeps the other edits, and says so", async () => {
  const el = await mount({
    periods: [
      { periodId: "lunch", target: down },
      { periodId: "breakfast", target: up },
      { periodId: "brunch", target: up },
    ],
  });
  expect(linePeriods(el).map((field) => field.values)).toEqual([
    ["breakfast", "brunch"],
    ["lunch"],
  ]);
  await pick(el, one<Combobox>(el, "[name=target]")!, { value: "station:down" });
  el.periods = PERIODS.filter((period) => period.id !== "lunch" && period.id !== "brunch");
  el.cell = { ...el.cell!, periods: [{ periodId: "breakfast", target: up }] };
  await el.updateComplete;
  expect(linePeriods(el).map((field) => field.values)).toEqual([["breakfast"]]);
  expect(one<Combobox>(el, "[name=target]")!.value).toBe("station:down");
  expect(one(el, "[data-test=periods-removed]")!.textContent!.trim()).toBe(
    "Periods deleted: Lunch (Dining), Brunch",
  );
  const saves = events(el, "routing-cell-save");
  await click(el, "save-cell");
  expect(saves).toEqual([{ target: down, periods: [{ periodId: "breakfast", target: up }] }]);
});

it("stays quiet when a stored period nobody changed is deleted live", async () => {
  const el = await mount({ periods: [{ periodId: "lunch", target: down }] });
  el.periods = PERIODS.filter((period) => period.id !== "lunch");
  el.cell = { ...el.cell!, periods: [] };
  await el.updateComplete;
  expect(linePeriods(el)).toEqual([]);
  expect(el.dirty).toBe(false);
  expect(button(el, "save-cell")!.disabled).toBe(true);
});

it("drops a refusal naming a period deleted live and still draws", async () => {
  const el = await mount({ periods: [{ periodId: "brunch", target: down }] });
  el.refusal = {
    code: "route.period_invalid",
    params: { periodId: "brunch", reason: "not_offered" },
  };
  await el.updateComplete;
  expect(linePeriods(el)[0]!.error).toBe("Brunch offers none of these products.");
  el.periods = PERIODS.filter((period) => period.id !== "brunch");
  el.cell = { ...el.cell!, periods: [] };
  await el.updateComplete;
  expect(linePeriods(el)).toEqual([]);
  expect(bottom(el)).toBe("");
  expect(one(el, "[data-test=periods-removed]")!.textContent!.trim()).toBe(
    "Periods deleted: Brunch",
  );
});

it("says in Spanish which deleted periods were taken out", async () => {
  setLocale("es");
  const el = await mount({ periods: [{ periodId: "bar-lunch", target: down }] });
  el.periods = PERIODS.filter((period) => period.id !== "bar-lunch");
  await el.updateComplete;
  expect(one(el, "[data-test=periods-removed]")!.textContent!.trim()).toBe(
    "Periodos eliminados: Lunch (Bar)",
  );
});

describe("a stored line whose period's menus no longer offer the row", () => {
  const notes = (el: RoutingCellEditor) =>
    all<HTMLElement>(el, "[data-test=period-line]").map(
      (line) => line.querySelector("[data-test=period-flag]")?.textContent?.trim() ?? null,
    );

  it("notes it under that line in the warning colour, and not under a line still offered", async () => {
    const el = await mount({
      periods: [
        { periodId: "breakfast", target: up, notOffered: true },
        { periodId: "brunch", target: down },
      ],
    });
    expect(notes(el)).toEqual(["Not on Breakfast menus", null]);
    const note = one(el, "[data-test=period-flag]")!;
    const probe = document.createElement("span");
    probe.style.color = "var(--wt-color-warning)";
    el.shadowRoot!.append(probe);
    expect(getComputedStyle(note).color).toBe(getComputedStyle(probe).color);
    expect(getComputedStyle(note).color).not.toBe(
      getComputedStyle(one(el, "[data-test=period-line]")!).color,
    );
    expect(linePeriods(el).map((field) => field.error)).toEqual(["", ""]);
    expect(bottom(el)).toBe("");
  });

  it("names every flagged period of the line as its field names them", async () => {
    const el = await mount({
      periods: [
        { periodId: "breakfast", target: up, notOffered: true },
        { periodId: "lunch", target: up, notOffered: true },
      ],
    });
    expect(notes(el)).toEqual(["Not on Breakfast, Lunch (Dining) menus"]);
  });

  it("clears a line's note once that line's periods or station change, and only that line's", async () => {
    const el = await mount({
      periods: [
        { periodId: "breakfast", target: up, notOffered: true },
        { periodId: "brunch", target: down, notOffered: true },
      ],
    });
    expect(notes(el)).toEqual(["Not on Breakfast menus", "Not on Brunch menus"]);
    await pick(el, linePeriods(el)[0]!, { values: ["breakfast", "lunch"] });
    expect(notes(el)).toEqual([null, "Not on Brunch menus"]);
    await pick(el, lineTargets(el)[1]!, { value: "station:up" });
    expect(notes(el)).toEqual([null, null]);
  });

  it("keeps the note when another field changes", async () => {
    const el = await mount({ periods: [{ periodId: "breakfast", target: up, notOffered: true }] });
    await pick(el, one<Combobox>(el, "[name=target]")!, { value: "station:down" });
    await click(el, "add-line");
    expect(notes(el)).toEqual(["Not on Breakfast menus", null]);
  });

  it("notes nothing on a line the cell inherits", async () => {
    const el = await mount({
      inherited: true,
      periods: [{ periodId: "lunch", target: down, notOffered: true }],
    });
    expect(linePeriods(el).map((field) => field.values)).toEqual([["lunch"]]);
    expect(notes(el)).toEqual([null]);
  });

  it("says it in Spanish", async () => {
    setLocale("es");
    const el = await mount({ periods: [{ periodId: "breakfast", target: up, notOffered: true }] });
    expect(notes(el)).toEqual(["No está en las cartas de Breakfast"]);
  });
});

it.each(
  ([390, 1280] as const).flatMap((width) =>
    (["en", "es"] as const).flatMap((locale) =>
      (["light", "dark"] as const).map((theme) => ({ width, locale, theme })),
    ),
  ),
)(
  "names the add action as a route in $locale $theme at $width px",
  async ({ locale, theme, width }) => {
    const previous = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(width, 900);
      setLocale(locale);
      const el = await mount({ periods: [{ periodId: "lunch", target: down }] });
      el.setAttribute("data-theme", theme);
      await el.updateComplete;
      expect(button(el, "add-line")!.textContent!.trim()).toBe(
        locale === "en"
          ? "+ A different station at certain times"
          : VENUE_SERVICE_STRINGS.es["routing.add_line"],
      );
      await page.screenshot({
        path: `__screenshots__/look/a457-route-editor-${locale}-${theme}-${width}.png`,
      });
    } finally {
      await page.viewport(previous.width, previous.height);
    }
  },
);

it.each(["ca-ES", "ca-ES-valencia"])(
  "keeps the fallback route label readable on a phone in %s",
  async (locale) => {
    const previous = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(390, 844);
      setLocale(locale);
      const el = await mount({ periods: [{ periodId: "lunch", target: down }] });
      const field = one<Combobox>(el, "[name=target]")!;
      await field.updateComplete;
      await document.fonts.ready;
      const label = field.shadowRoot!.querySelector<HTMLElement>(".field-label-text")!;
      expect(label.textContent).toBe(VENUE_SERVICE_STRINGS["ca-ES"]["routing.any_other_time"]);
      expect(label.clientWidth).toBeGreaterThan(0);
      expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
    } finally {
      await page.viewport(previous.width, previous.height);
    }
  },
);
