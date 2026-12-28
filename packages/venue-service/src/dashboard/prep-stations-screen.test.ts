import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { CALENDAR_COLOURS } from "../hours-types.js";
import type { RetiredFallbackPrepStationsView as PrepStationsView } from "../../test/retired-routing-fixture-types.js";
import { page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectNoA11yViolations } from "@waitron/ui/src/a11y-helpers.js";
import { LiveData, setLocale } from "@waitron/dashboard-kit";
import { QUERY_DEPENDENCIES } from "./live-queries.js";
import { registerIcons, applyTokens, type WtCombobox, type WtInput } from "@waitron/ui";
import type { PrepStationsApi } from "./routing-client.js";
import type { PrepStationsScreen } from "./prep-stations-screen.js";
import "./prep-stations-screen.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";

registerIcons({
  kebab:
    "M6.7 3a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0 -2.6 0M6.7 8a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0 -2.6 0M6.7 13a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0 -2.6 0",
  grip: "M6 3.5a1.1 1.1 0 1 1-2.2 0a1.1 1.1 0 0 1 2.2 0M12.2 3.5a1.1 1.1 0 1 1-2.2 0a1.1 1.1 0 0 1 2.2 0M6 8a1.1 1.1 0 1 1-2.2 0a1.1 1.1 0 0 1 2.2 0M12.2 8a1.1 1.1 0 1 1-2.2 0a1.1 1.1 0 0 1 2.2 0M6 12.5a1.1 1.1 0 1 1-2.2 0a1.1 1.1 0 0 1 2.2 0M12.2 12.5a1.1 1.1 0 1 1-2.2 0a1.1 1.1 0 0 1 2.2 0",
});
const hosts: HTMLElement[] = [];
// The screen opens on the tab its URL names, so each test starts from the page's own URL.
const startUrl = location.href;
let viewport: { width: number; height: number };
beforeEach(async () => {
  viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1280, 844);
});
afterEach(async () => {
  for (const host of hosts.splice(0)) host.remove();
  await page.viewport(viewport.width, viewport.height);
  setLocale("en");
  vi.restoreAllMocks();
  history.replaceState(null, "", startUrl);
});
/** The path each call of a spied `pushState` or `replaceState` wrote. */
const writtenPaths = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname);
const DEFAULT_ADD_OPTIONS = {
  showsRestOfOrder: false,
  printMovedSlips: true,
  ticketGrouping: "combined",
  printHeldWork: false,
  waitsForPass: false,
  bumpMode: "line",
  changesAfterSending: "held-or-waiting",
  whenClosedSendsTo: null,
};
const view: PrepStationsView = {
  routing: {
    zones: [],
    categories: [
      { id: "drinks", name: "Drinks", parentId: null },
      { id: "cocktails", name: "Cocktails", parentId: "drinks" },
      { id: "food", name: "Food", parentId: null },
    ],
    products: [{ id: "bread", name: "Bread", categoryId: null }],
    periods: [],
    cells: [
      {
        row: { kind: "category", categoryId: "cocktails" },
        zoneId: null,
        target: { kind: "station", stationId: "bar" },
      },
    ],
    canMakeDefault: true,
    defaultStationId: "bar",
    stations: [{ id: "bar", name: "Bar", active: true, colour: "blue" }],
    stationTimes: [
      {
        stationId: "bar",

        status: { open: true, why: "default" },

        fallbackStationId: null,
        today: null,
        closedSendsTo: "bar",
      },
    ],
    todayEnds: { timeOfDay: "06:00", tomorrow: true },
    clockReadable: true,
  },
  stations: [
    {
      id: "bar",
      name: "Bar",
      active: true,
      colour: "blue",
      isDefault: true,
      warmAfterMinutes: 5,
      overdueAfterMinutes: 10,
      forgottenAfterMinutes: 15,
      readyWarningAfterMinutes: 3,
      showsRestOfOrder: false,
      printMovedSlips: true,
      ticketGrouping: "combined",
      printHeldWork: false,
      waitsForPass: false,
      bumpMode: "line",
      changesAfterSending: "held-or-waiting",
      whenClosedSendsTo: null,
    },
  ],
  categories: [
    { id: "drinks", name: "Drinks", parentId: null },
    { id: "cocktails", name: "Cocktails", parentId: "drinks" },
    { id: "food", name: "Food", parentId: null },
  ],
  zones: [],
  products: [{ id: "bread", name: "Bread" }],
  printers: [],
  stationPrinters: [],
  devices: [],
};
// These cases must still observe attempted fallback writes.
type ScreenApi = PrepStationsApi & {
  setStationFallback: (id: string, fallbackStationId: string | null) => Promise<void>;
};
function api(overrides: Partial<ScreenApi> = {}): ScreenApi {
  const load = overrides.load ?? vi.fn().mockResolvedValue(view);
  return {
    load,
    preview: vi.fn().mockResolvedValue([]),
    readPassCoverage: vi.fn().mockResolvedValue([]),
    createStation: vi.fn().mockResolvedValue({ id: "created-station" }),
    updateStation: vi.fn(),
    getStationDeleteImpact: vi.fn(async (id: string) => ({
      target: { id, name: id === "bar" ? "Bar" : "Upstairs bar" },
      refusals: [],
      ends: [],
      removes: [],
    })),
    deleteStation: vi.fn(),
    setDefaultStation: vi.fn(),
    ...overrides,
  } as unknown as ScreenApi;
}
async function mount(a: PrepStationsApi, theme?: "light" | "dark"): Promise<PrepStationsScreen> {
  const host = document.createElement("div");
  applyTokens(host);
  if (theme) host.setAttribute("data-theme", theme);
  document.body.append(host);
  hosts.push(host);
  const el = document.createElement("dashboard-prep-stations-screen") as PrepStationsScreen;
  el.api = a;
  host.append(el);
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
  return el;
}
const stationBanner = (el: PrepStationsScreen) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
    'prep-station-table [slot="row-refusal"] wt-banner',
  );
async function settle(el: PrepStationsScreen) {
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
  await el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<boolean> }>(
    "wt-delete-dialog",
  )?.updateComplete;
}
async function editSaveField(el: PrepStationsScreen, field: HTMLElement, value: string | string[]) {
  field.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: typeof value === "string" ? { value } : { values: value, value: value[0] },
    }),
  );
  await settle(el);
}
const q = (el: PrepStationsScreen, s: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(s) ??
  el.shadowRoot!.querySelector("prep-station-editor")?.shadowRoot?.querySelector<HTMLElement>(s) ??
  stationTable(el)?.querySelector<HTMLElement>(s) ??
  el.shadowRoot!.querySelector("wt-delete-dialog")?.shadowRoot?.querySelector<HTMLElement>(s) ??
  null;
/** The station editor's `wt-close`; take it before the click that closes the editor. */
function editorClosed(el: PrepStationsScreen) {
  const modal = el
    .shadowRoot!.querySelector("prep-station-editor")!
    .shadowRoot!.querySelector("wt-modal")!;
  return new Promise((resolve) => modal.addEventListener("wt-close", resolve, { once: true }));
}
const timingField = (el: PrepStationsScreen, field: string) =>
  q(el, `[name="${field}"]`) as WtInput;
async function routingGrid(el: PrepStationsScreen) {
  const grid = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
    '[slot="routing"] venue-routing-grid',
  );
  await grid?.updateComplete;
  return grid;
}
async function openDefaultEditor(el: PrepStationsScreen) {
  const grid = (await routingGrid(el))!;
  gridCombo(grid, "all", "every")!.button().click();
  await grid.updateComplete;
  const editor = grid.shadowRoot!.querySelector("routing-cell-editor")!;
  await editor.updateComplete;
  return editor;
}
async function saveDefault(el: PrepStationsScreen, stationId: string) {
  const editor = await openDefaultEditor(el);
  editor.shadowRoot!.querySelector('wt-combobox[name="target"]')!.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: `station:${stationId}` },
      bubbles: true,
      composed: true,
    }),
  );
  await editor.updateComplete;
  editor.shadowRoot!.querySelector<HTMLElement>('[data-test="save-cell"]')!.click();
  await settle(el);
}
const withTerraceStation = (): PrepStationsView => ({
  ...view,
  routing: {
    ...view.routing,
    stations: [
      ...view.routing.stations,
      { id: "terrace", name: "Terrace", active: true, colour: "red" },
    ],
  },
  stations: [
    ...view.stations,
    { ...view.stations[0]!, id: "terrace", name: "Terrace", isDefault: false },
  ],
});
const containing = (words: string) => new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
/** What a routing cell draws: its link's target and accessible name, and its refusal. */
function gridCombo(grid: HTMLElement, row: string, zone: string) {
  const td = () =>
    grid.shadowRoot!.querySelector<HTMLElement>(`td[data-row="${row}"][data-zone="${zone}"]`)!;
  const button = () => td().querySelector<HTMLAnchorElement>('a[data-test="routing-cell"]');
  if (button() === null) return null;
  return {
    button: () => button()!,
    get value() {
      return button()!.dataset.target!;
    },
    /** The name a screen reader reads for the cell's link. */
    named: () => expect.element(page.elementLocator(button()!)),
    get error() {
      return td().querySelector('[data-test="cell-error"]')?.textContent!.trim() ?? "";
    },
    get shown() {
      return button()!.querySelector(".station")!.textContent!.trim();
    },
    get updateComplete() {
      return (grid as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    },
  };
}

it.each([
  ['wt-switch[name="showsRestOfOrder"]', ""],
  ['a[href="/printing-rules"]', ""],
  ['a[href="/devices"]', ""],
  ["", "Watched by:"],
])("keeps assignment and late-flag settings %s %s out of Routes", async (selector, text) => {
  setLocale("en");
  const el = await mount(api({ load: vi.fn().mockResolvedValue(ticketView) }));
  const routing = el.shadowRoot!.querySelector('[slot="routing"]')!;
  expect(await routingGrid(el)).not.toBeNull();
  expect(routing.querySelector('wt-card, [data-test^="station-"]')).toBeNull();
  if (selector) expect(routing.querySelector(selector)).toBeNull();
  else expect(routing.textContent).not.toContain(text);
});

it.each(["[name^=fallback-]", "[data-test^=change-fallback-]"])(
  "keeps fallback editing %s out of Routing while preserving category cells",
  async (selector) => {
    const next = withUpstairs({ open: false, why: "closed_by_hand" });
    next.stations.push({ ...upstairs, id: "retired", name: "Retired", active: false });
    next.routing.stations.push({ id: "retired", name: "Retired", active: false, colour: "red" });
    const el = await mount(api({ load: vi.fn().mockResolvedValue(next) }));
    const routing = el.shadowRoot!.querySelector('[slot="routing"]')!;
    const grid = (await routingGrid(el))!;
    expect(grid).not.toBeNull();
    expect(gridCombo(grid, "c:cocktails", "every")!.value).toBe("station:bar");
    expect(routing.querySelector(selector)).toBeNull();
  },
);

it.each([["delete-upstairs", "open"]] as const)(
  "keeps station action %s in Stations rather than Routing",
  async (action, why) => {
    const next = withUpstairs({ open: true, why });
    next.stations.push({ ...upstairs, id: "retired", name: "Retired", active: false });
    next.routing.stations.push({ id: "retired", name: "Retired", active: false, colour: "red" });
    const el = await mount(api({ load: vi.fn().mockResolvedValue(next) }));
    const routing = el.shadowRoot!.querySelector('[slot="routing"]')!;
    expect(await routingGrid(el)).not.toBeNull();
    expect(routing.querySelector(`[data-test="${action}"]`)).toBeNull();
    const moved = action.replace("default-", "make-default-");
    expect(stationTable(el)!.querySelector(`[data-test="${moved}"]`)).not.toBeNull();
  },
);

async function openStationRest(el: PrepStationsScreen, stationId = "upstairs") {
  el.shadowRoot!.querySelector("wt-tabs")!.dispatchEvent(
    new CustomEvent("wt-tab-change", { detail: { value: "stations" } }),
  );
  await settle(el);
  q(el, `[data-test="edit-${stationId}"]`)!.click();
  await settle(el);
  const editor =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["prep-station-editor"]>(
      "prep-station-editor",
    )!;
  await editor.updateComplete;
  return q(el, "wt-switch[name=showsRestOfOrder]") as HTMLElementTagNameMap["wt-switch"];
}

it("a deleted station has no editor, Delete or Enable action", async () => {
  const next = withUpstairs({ open: false, why: "switched_off" });
  next.stations[1]!.active = false;
  const a = api({ load: vi.fn().mockResolvedValue(next) });
  const el = await mount(a);
  expect(q(el, '[data-test="edit-upstairs"]')).toBeNull();
  expect(q(el, '[data-test="delete-upstairs"]')).toBeNull();
  expect(q(el, '[data-test="enable-upstairs"]')).toBeNull();
  expect(a.updateStation).not.toHaveBeenCalled();
});

it.each(
  ([390, 1280] as const).flatMap((width) =>
    (["en", "es"] as const).flatMap((locale) =>
      (["light", "dark"] as const).map((theme) => ({ width, locale, theme })),
    ),
  ),
)("Routing handover renders in $locale $theme at $width px", async ({ width, locale, theme }) => {
  const previous = {
    width: window.innerWidth,
    height: window.innerHeight,
    body: document.body.style.background,
    canvas: document.documentElement.style.background,
  };
  try {
    await page.viewport(width, 900);
    expect(window.innerWidth).toBe(width);
    setLocale(locale);
    history.replaceState(null, "", "/prep-stations/view/routing");
    const timed = withUpstairs({ open: false, why: "closed_by_hand" });
    const visualView = {
      ...ticketView,
      stations: [...timed.stations, { ...upstairs, id: "retired", name: "Retired", active: false }],
      routing: {
        ...ticketView.routing,
        stations: [...timed.routing.stations, { id: "retired", name: "Retired", active: false }],
        stationTimes: timed.routing.stationTimes,
      },
    };
    const el = await mount(
      api({
        load: vi.fn().mockResolvedValue(visualView),
      }),
      theme,
    );
    const host = el.parentElement!;
    host.style.background = "var(--wt-color-bg)";
    const canvas = getComputedStyle(host).backgroundColor;
    document.body.style.background = canvas;
    document.documentElement.style.background = canvas;
    const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
    expect(tabs.value).toBe("routing");
    await tabs.updateComplete;
    const tablist = tabs.shadowRoot!.querySelector<HTMLElement>('[role="tablist"]')!;
    const bounds = tablist.getBoundingClientRect();
    for (const tab of tablist.querySelectorAll<HTMLElement>('[role="tab"]')) {
      const box = tab.getBoundingClientRect();
      expect(box.left).toBeGreaterThanOrEqual(bounds.left);
      expect(box.right).toBeLessThanOrEqual(bounds.right);
    }

    expect(tabs.items.find((item) => item.key === "routing")!.label).toBe(
      locale === "en" ? "Routes" : VENUE_SERVICE_STRINGS.es["prep.tab.routing"],
    );
    expect(
      (await routingGrid(el))!.shadowRoot!.querySelector("table")!.getAttribute("aria-label"),
    ).toBe(locale === "en" ? "Routes" : VENUE_SERVICE_STRINGS.es["routing.grid"]);
    const cocktails = gridCombo((await routingGrid(el))!, "c:cocktails", "every")!;
    await cocktails.named().toHaveAccessibleName(containing("Drinks › Cocktails"));
    expect(cocktails.value).toBe("station:bar");
    await expectNoA11yViolations(el);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    await page.screenshot({
      path: `__screenshots__/look/routing-handover-${locale}-${theme}-${width}-routing.png`,
      element: el,
    });
    expect(el.shadowRoot!.querySelector('[data-test="inactive-retired"]')).toBeNull();
    tabs.scrollIntoView();
    tabs.dispatchEvent(new CustomEvent("wt-tab-change", { detail: { value: "stations" } }));
    await settle(el);
    await expect
      .poll(() =>
        el
          .shadowRoot!.querySelector("prep-station-table")!
          .shadowRoot!.querySelector("wt-data-table")!
          .hasAttribute("phone-rows"),
      )
      .toBe(width === 390);
    const family = host.style.getPropertyValue("--wt-font-family");
    const small = host.style.getPropertyValue("--wt-font-size-sm");
    for (const font of [family, "Arial"]) {
      host.style.setProperty("--wt-font-family", font);
      if (font === "Arial") host.style.setProperty("--wt-font-size-sm", "16px");
      if (width === 390) continue;
      const headings = stationTable(el)!.querySelectorAll("thead th");
      const range = document.createRange();
      range.selectNodeContents(
        headings[3]!.querySelector('[part~="column-heading-waitsForPass"]')!,
      );
      expect(range.getClientRects().length).toBeGreaterThan(0);
      for (const box of range.getClientRects())
        expect(box.right).toBeLessThanOrEqual(headings[4]!.getBoundingClientRect().left);
    }
    host.style.setProperty("--wt-font-family", family);
    host.style.setProperty("--wt-font-size-sm", small);
    await expectNoA11yViolations(el);
    await page.screenshot({
      path: `__screenshots__/look/routing-complete-${locale}-${theme}-${width}-stations.png`,
    });
    await page.elementLocator(q(el, '[data-test="new-station"]')!).click();
    await settle(el);
    expect(q(el, 'wt-input[name="stationName"]')).not.toBeNull();
    expect(q(el, 'wt-number-stepper[name="overdueAfterMinutes"]')).not.toBeNull();
    await expectNoA11yViolations(el);
    await page.screenshot({
      path: `__screenshots__/look/routing-complete-${locale}-${theme}-${width}-create.png`,
    });
    await cancelEditor(el);
    tabs.scrollIntoView();
    tabs.dispatchEvent(new CustomEvent("wt-tab-change", { detail: { value: "stations" } }));
    await settle(el);
    expect(q(el, '[data-test="screens-bar"]')!.textContent).toContain("Bar screen");
    await expectNoA11yViolations(el);
    await page.screenshot({
      path: `__screenshots__/look/routing-handover-${locale}-${theme}-${width}-shown-on.png`,
    });
    q(el, '[data-test="edit-bar"]')!.click();
    await settle(el);
    await el.shadowRoot!.querySelector("prep-station-editor")!.updateComplete;
    expect(timingField(el, "warmAfterMinutes").value).not.toBe("");
    expect(timingField(el, "warmAfterMinutes").required).toBe(true);
    expect(timingField(el, "overdueAfterMinutes")).not.toBeNull();
    expect(timingField(el, "forgottenAfterMinutes")).not.toBeNull();
    await expectNoA11yViolations(el);
    await page.screenshot({
      path: `__screenshots__/look/routing-handover-${locale}-${theme}-${width}-station-timings.png`,
    });
    const closed = editorClosed(el);
    q(el, '[data-test="cancel-station-edit"]')!.click();
    await closed;
    await settle(el);
    expect(el.shadowRoot!.querySelector("prep-station-editor")).toBeNull();
    history.replaceState(null, "", "/");
  } finally {
    document.body.style.background = previous.body;
    document.documentElement.style.background = previous.canvas;
    await page.viewport(previous.width, previous.height);
  }
});
const upstairs = {
  ...view.stations[0]!,
  id: "upstairs",
  name: "Upstairs bar",
  isDefault: false,
  displayOrder: 2,
};
function withUpstairs(
  status: (typeof view.routing.stationTimes)[number]["status"],
  overrides: Partial<(typeof view.routing.stationTimes)[number]> & {
    hours?: { weekday: number; opensAt: string; closesAt: string }[];
    nextTransition?: { weekday: number; timeOfDay: string; daysAhead: number };
  } = {},
): PrepStationsView {
  return {
    ...view,
    stations: [...view.stations.map((row) => ({ ...row })), { ...upstairs }],
    routing: {
      ...view.routing,
      stations: [
        ...view.routing.stations,
        { id: "upstairs", name: "Upstairs bar", active: true, colour: "indigo" },
      ],
      stationTimes: [
        ...view.routing.stationTimes,
        {
          stationId: "upstairs",

          status,

          fallbackStationId: "bar",
          today: null,
          closedSendsTo: "bar",
          ...overrides,
        },
      ],
    },
  };
}
it.each([
  [{ open: true, why: "open" }, ""],
  [{ open: true, why: "open" }, ""],
  [{ open: false, why: "closed_by_hand" }, "Closed for today → Bar"],
  [{ open: false, why: "closed_by_hand" }, "Closed for today → Bar"],
] as const)("shows station status %j", async (status, expected) => {
  setLocale("en");
  const el = await mount(api({ load: vi.fn().mockResolvedValue(withUpstairs(status)) }));
  expect(
    stationRow(el, "upstairs").querySelector('[part="station-status"]')?.textContent?.trim() ?? "",
  ).toBe(expected);
  expect(stationRow(el, "bar").querySelector('[part="station-status"]')).toBeNull();
  expect(stationRow(el, "bar").querySelector('[part="badge"]')).toBeNull();
  expect(q(el, '[data-test="edit-hours-bar"]')).toBeNull();
  expect(q(el, '[data-test="close-today-bar"]')).toBeNull();
});

it.each([
  ["management.request_invalid", { field: "showsRestOfOrder" }, "The change could not be saved."],
  ["station.not_found", {}, "The change could not be saved. This station could not be found."],
] as const)(
  "shows a %s refusal of Show the rest of the order in the station editor without changing the saved choice",
  async (code, params, message) => {
    setLocale("en");
    const a = api({ updateStation: vi.fn().mockRejectedValue({ code, params }) });
    const el = await mount(a);
    const rest = () =>
      el
        .shadowRoot!.querySelector("prep-station-editor")!
        .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
          "wt-switch[name=showsRestOfOrder]",
        )!;
    q(el, '[data-test="edit-bar"]')!.click();
    await settle(el);
    expect(rest().checked).toBe(false);
    rest().dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
    await settle(el);
    q(el, '[data-test="save-station-edit"]')!.click();
    await settle(el);
    expect(a.updateStation).toHaveBeenCalledWith("bar", { showsRestOfOrder: true });
    if (code === "station.not_found") {
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("prep-station-editor")).toBeNull(),
      );
      expect(stationBanner(el)?.message).toBe("This station is no longer available.");
      expect(el.shadowRoot!.textContent).not.toContain("station.not_found");
      expect(a.updateStation).toHaveBeenCalledTimes(1);
      expect(view.stations[0]!.showsRestOfOrder).toBe(false);
      return;
    }
    await vi.waitFor(() =>
      expect((q(el, "wt-form-actions") as HTMLElement & { error: string }).error).toBe(message),
    );
    expect(rest().checked).toBe(true);
    expect(q(el, '[data-test="save-station-edit"]')!.hasAttribute("disabled")).toBe(false);
    const closed = editorClosed(el);
    q(el, '[data-test="cancel-station-edit"]')!.click();
    await closed;
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("prep-station-editor")).toBeNull());
    q(el, '[data-test="edit-bar"]')!.click();
    await settle(el);
    expect(rest().checked).toBe(false);
  },
);

it("keeps station status in Stations instead of repeating it in Routing", async () => {
  setLocale("en");
  const next = withUpstairs({ open: false, why: "closed_by_hand" });
  const el = await mount(api({ load: vi.fn().mockResolvedValue(next) }));
  const routing = q(el, '[slot="routing"]')!;
  expect(routing.querySelector('[data-test="status-upstairs"]')).toBeNull();
  expect(stationRow(el, "upstairs").textContent).toContain("Closed for today → Bar");
});
function stationHeadings(el: PrepStationsScreen) {
  return [...(stationTable(el)?.querySelectorAll("thead th") ?? [])].map((th) =>
    (th.getAttribute("aria-label") ?? th.textContent)?.trim(),
  );
}
it("draws the Stations rows from the stations list with no health read and no health subscription", async () => {
  setLocale("en");
  const liveData = new LiveData();
  const a = api({
    liveData,
    load: vi.fn().mockResolvedValue(withUpstairs({ open: true, why: "open" })),
  });
  expect("readStationHealth" in a).toBe(false);
  const el = await mount(a);
  expect(stationRow(el, "bar").textContent).toContain("Bar");
  expect(stationRow(el, "upstairs").textContent).toContain("Upstairs bar");
  expect(stationHeadings(el)).toEqual([
    "Name",
    "Tickets printed on",
    "Shown on",
    "Held at the pass",
    "Actions",
  ]);
  for (const word of ["Waiting", "Being made", "Ready", "Late", "Oldest"])
    expect(stationTable(el)!.querySelector("thead")!.textContent).not.toContain(word);
  expect(stationTable(el)!.querySelector('[part~="number"]')).toBeNull();
  expect(el.shadowRoot!.textContent).not.toContain("Prep stations could not be loaded.");
  const watched = liveData.interests.map((interest) => interest.type);
  for (const type of ["ticket_items", "working_orders", "print_jobs"])
    expect(watched).not.toContain(type);
});
it("without live data, starts no fifteen-second refresh", async () => {
  const interval = vi.spyOn(window, "setInterval");
  try {
    const el = await mount(api());
    expect(stationRow(el, "bar").textContent).toContain("Bar");
    expect(interval.mock.calls.map(([, delay]) => delay)).not.toContain(15_000);
  } finally {
    interval.mockRestore();
  }
});

function stationRow(el: PrepStationsScreen, stationId: string) {
  return stationTable(el)!.querySelector(`[data-test="station-menu-${stationId}"]`)!.closest("tr")!;
}

it("keeps whole-station editing out of Routing while showing the grid", async () => {
  const a = api();
  const el = await mount(a);
  const routing = q(el, '[slot="routing"]')!;
  expect(routing.querySelector('[data-test="edit-bar"]')).toBeNull();
  expect(routing.querySelector("venue-routing-grid")).not.toBeNull();
  expect(q(el, '[data-test="edit-bar"]')).not.toBeNull();
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  expect(q(el, 'wt-input[name="stationName"]')).not.toBeNull();
  expect(q(el, '[data-test="displayOrder"]')).toBeNull();
  expect(q(el, 'wt-number-stepper[name="overdueAfterMinutes"]')).not.toBeNull();
  expect(a.updateStation).not.toHaveBeenCalled();
});

it("does not rename a station removed while its draft is open", async () => {
  const liveData = new LiveData();
  const load = vi
    .fn()
    .mockResolvedValueOnce(view)
    .mockResolvedValue({ ...view, stations: [] });
  const a = api({ liveData, load });
  const el = await mount(a);
  q(el, '[data-test="edit-bar"]')!.click();
  await settle(el);
  const input = q(el, '[data-test="station-editor"] wt-input') as WtInput;
  input.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Terrace bar" } }));
  await settle(el);
  const save = q(el, '[data-test="save-station-edit"]')!;
  liveData.invalidate([{ type: "kitchen_stations", id: "bar" }]);
  await vi.waitFor(() => expect(q(el, '[data-test="edit-bar"]')).toBeNull());
  save.click();
  await settle(el);
  expect(a.updateStation).not.toHaveBeenCalled();
});

it("rejects unordered thresholds beside overdue in the station editor and keeps Delete available", async () => {
  const a = api();
  const el = await mount(a);
  q(el, '[data-test="edit-bar"]')!.click();
  await settle(el);
  await editSaveField(el, timingField(el, "overdueAfterMinutes"), "5");
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(timingField(el, "overdueAfterMinutes").error).not.toBe("");
  expect(a.updateStation).not.toHaveBeenCalled();
  q(el, '[data-test="delete-bar"]')!.click();
  await settle(el);
  q(el, '[data-test="delete-confirm"]')!.click();
  await settle(el);
  expect(a.deleteStation).toHaveBeenCalledWith("bar");
});

it("shows linked printers and kitchen screens in Stations", async () => {
  const a = api({
    load: vi.fn().mockResolvedValue({
      ...view,
      printers: [{ id: "p1", name: "Bar printer" }],
      stationPrinters: [{ stationId: "bar", printerId: "p1" }],
      devices: [
        {
          id: "d/one",
          label: "Bar display",
          kitchenScreens: [stationScreen([slot("bar", "Bar")])],
          kind: "kds_station",
          active: true,
        },
      ],
    }),
  });
  const el = await mount(a);
  const printers = q(el, '[data-test="printed-on-bar"]')!;
  const screens = q(el, '[data-test="screens-bar"]')!;
  expect(printers.textContent).toContain("Bar printer");
  expect(screens.textContent).toContain("Bar display");
  expect(screens.querySelector("a")?.getAttribute("href")).toBe("/devices/device/d%2Fone");
  expect(
    el.shadowRoot!.querySelector('[slot="routing"]')!.querySelector('a[href="/printing-rules"]'),
  ).toBeNull();
});
it("puts the cursor in Name when a manager opens Add station", async () => {
  const el = await mount(api());
  await page.elementLocator(q(el, '[data-test="new-station"]')!).click();
  await settleEditor(el);
  const name = editorQ<WtInput>(el, 'wt-input[name="stationName"]')!;
  const native = name.shadowRoot!.querySelector("input")!;
  await expect.poll(() => name.shadowRoot!.activeElement).toBe(native);
});
it("creates a station from the modal with the chosen thresholds", async () => {
  const a = api();
  const el = await mount(a);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  q(el, 'wt-input[name="stationName"]')!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "Terrace" } }),
  );
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(a.createStation).toHaveBeenCalledWith({
    ...DEFAULT_ADD_OPTIONS,
    name: "Terrace",
    warmAfterMinutes: 5,
    overdueAfterMinutes: 10,
    forgottenAfterMinutes: 15,
    readyWarningAfterMinutes: 3,
    colour: "red",
  });
});
it("uses the shared editor for Add and saves a newer draft to the station Add returned", async () => {
  let created!: (result: { id: string }) => void;
  const a = api({
    createStation: vi.fn(
      () =>
        new Promise<{ id: string }>((resolve) => {
          created = resolve;
        }),
    ),
  });
  const el = await mount(a);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  const editor = el.shadowRoot!.querySelector("prep-station-editor");
  expect(editor).not.toBeNull();
  const name = q(el, 'wt-input[name="stationName"]')!;
  const save = q(el, '[data-test="save-station-edit"]')!;
  await editSaveField(el, name, "Terrace");
  const grouping = q(el, 'wt-segmented-control[name="ticketGrouping"]')!;
  await editSaveField(el, grouping, "separate");
  save.click();
  await settle(el);
  expect(a.createStation).toHaveBeenCalledExactlyOnceWith({
    name: "Terrace",
    colour: "red",
    warmAfterMinutes: 5,
    overdueAfterMinutes: 10,
    forgottenAfterMinutes: 15,
    readyWarningAfterMinutes: 3,
    ...DEFAULT_ADD_OPTIONS,
    ticketGrouping: "separate",
  });
  await editSaveField(el, name, "Terrace bar");
  created({ id: "terrace" });
  await settle(el);
  expect(el.shadowRoot!.querySelector("prep-station-editor")).toBe(editor);
  expect((name as WtInput).value).toBe("Terrace bar");
  save.click();
  await vi.waitFor(() =>
    expect(a.updateStation).toHaveBeenCalledExactlyOnceWith("terrace", { name: "Terrace bar" }),
  );
  expect(a.createStation).toHaveBeenCalledOnce();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("prep-station-editor")).toBeNull());
});
it.each([
  ["en", ["Late after", "Overdue after", "Forgotten after", "Ready warning after"]],
  [
    "es",
    [
      VENUE_SERVICE_STRINGS.es["prep.warm"],
      VENUE_SERVICE_STRINGS.es["prep.overdue"],
      VENUE_SERVICE_STRINGS.es["prep.forgotten"],
      VENUE_SERVICE_STRINGS.es["prep.ready_warning"],
    ],
  ],
] as const)(
  "Add station reads Late after, Overdue after, Forgotten after and Ready warning after, in %s",
  async (locale, labels) => {
    setLocale(locale);
    const el = await mount(api());
    q(el, '[data-test="new-station"]')!.click();
    await settle(el);
    expect(
      [
        "warmAfterMinutes",
        "overdueAfterMinutes",
        "forgottenAfterMinutes",
        "readyWarningAfterMinutes",
      ].map((name) => timingField(el, name).label),
    ).toEqual(labels);
  },
);
it("Add shows Ready warning after Forgotten in Station screen and sends the entered minutes", async () => {
  setLocale("en");
  const a = api();
  const el = await mount(a);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  const ready = q(
    el,
    'wt-modal wt-number-stepper[name="readyWarningAfterMinutes"]',
  ) as HTMLElementTagNameMap["wt-input"];
  expect(ready.label).toBe("Ready warning after");
  expect(ready.value).toBe("3");
  expect(ready.required).toBe(true);
  expect(ready.shadowRoot!.querySelector("input")!.type).toBe("text");
  expect(ready.shadowRoot!.querySelector('[part="unit"]')?.textContent?.trim()).toBe("min");
  expect(ready.placeholder).toBe("");
  expect(ready.hint).toBe("");
  expect(
    q(
      el,
      'wt-disclosure[data-test="station-screen"] .timing-row:has(wt-number-stepper[name="forgottenAfterMinutes"]) + .timing-row:has(wt-number-stepper[name="readyWarningAfterMinutes"])',
    ),
  ).not.toBeNull();
  q(el, 'wt-input[name="stationName"]')!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "Terrace" } }),
  );
  ready.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "6" } }));
  await settle(el);
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(a.createStation).toHaveBeenCalledExactlyOnceWith({
    ...DEFAULT_ADD_OPTIONS,
    name: "Terrace",
    warmAfterMinutes: 5,
    overdueAfterMinutes: 10,
    forgottenAfterMinutes: 15,
    readyWarningAfterMinutes: 6,
    colour: "red",
  });
});
it.each(["0", "2147483648"])(
  "Add station marks a ready warning of %s and creates nothing",
  async (value) => {
    setLocale("en");
    const a = api();
    const el = await mount(a);
    q(el, '[data-test="new-station"]')!.click();
    await settle(el);
    q(el, 'wt-input[name="stationName"]')!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "Terrace" } }),
    );
    q(el, 'wt-number-stepper[name="readyWarningAfterMinutes"]')!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value } }),
    );
    await settle(el);
    q(el, '[data-test="save-station-edit"]')!.click();
    await settle(el);
    expect(timingField(el, "readyWarningAfterMinutes").error).toBe(
      "Use whole minutes, at least 1.",
    );
    for (const field of ["warmAfterMinutes", "overdueAfterMinutes", "forgottenAfterMinutes"])
      expect(timingField(el, field).error).toBe("");
    expect(addActions(el).error).toBe("");
    expect(q(el, '[data-test="save-station-edit"]')!.hasAttribute("disabled")).toBe(true);
    expect(a.createStation).not.toHaveBeenCalled();
  },
);
/** Every message a form shows: each field's own, then the line above the buttons. */
function formMessages(modal: HTMLElementTagNameMap["wt-modal"]) {
  const holders = [
    ...modal.querySelectorAll<HTMLElement & { error: string }>(
      "wt-input, wt-colour-chooser, wt-combobox",
    ),
    modal.querySelector<HTMLElement & { error: string }>("wt-form-actions")!,
  ];
  return holders.map((holder) => holder.error).filter(Boolean);
}
const addActions = (el: PrepStationsScreen) =>
  editorQ<HTMLElement & { error: string }>(el, "wt-form-actions")!;
const addTimingFields = [
  "warmAfterMinutes",
  "overdueAfterMinutes",
  "forgottenAfterMinutes",
  "readyWarningAfterMinutes",
];
it.each([
  ["warmAfterMinutes", "prep.threshold_invalid"],
  ["readyWarningAfterMinutes", "prep.ready_warning_invalid"],
] as const)(
  "Add station's own check of 0 in %s shows the inline error and focuses that field",
  async (field, message) => {
    setLocale("en");
    const a = api();
    const el = await mount(a);
    q(el, '[data-test="new-station"]')!.click();
    await settle(el);
    await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Terrace");
    await editSaveField(el, timingField(el, field), "0");
    q(el, '[data-test="save-station-edit"]')!.click();
    await settle(el);
    expect(a.createStation).not.toHaveBeenCalled();
    expect(timingField(el, field).error).toBe(VENUE_SERVICE_STRINGS.en[message]);
    for (const other of addTimingFields.filter((name) => name !== field))
      expect(timingField(el, other).error).toBe("");
    expect(addActions(el).error).toBe("");
    expect(editorQ(el, "wt-modal .form p.error")).toBeNull();
    await expect
      .poll(() => stationEditor(el)!.shadowRoot!.activeElement)
      .toBe(timingField(el, field));
  },
);
it.each([
  ["station.thresholds_invalid", "overdueAfterMinutes", "prep.threshold_invalid"],
  ["management.request_invalid", "forgottenAfterMinutes", "prep.threshold_invalid"],
  ["management.request_invalid", "readyWarningAfterMinutes", "prep.ready_warning_invalid"],
] as const)(
  "Add station puts a %s refusal of %s under that field",
  async (code, field, message) => {
    setLocale("en");
    const a = api({ createStation: vi.fn().mockRejectedValue({ code, params: { field } }) });
    const el = await mount(a);
    q(el, '[data-test="new-station"]')!.click();
    await settle(el);
    await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Terrace");
    q(el, '[data-test="save-station-edit"]')!.click();
    await settle(el);
    expect(a.createStation).toHaveBeenCalledOnce();
    expect(timingField(el, field).error).toBe(VENUE_SERVICE_STRINGS.en[message]);
    for (const other of addTimingFields.filter((name) => name !== field))
      expect(timingField(el, other).error).toBe("");
    expect(addActions(el).error).toBe("");
    expect(q(el, '[data-test="save-station-edit"]')!.hasAttribute("disabled")).toBe(false);
  },
);
it.each([
  ["warmAfterMinutes", "6", "prep.threshold_invalid"],
  ["overdueAfterMinutes", "11", "prep.threshold_invalid"],
  ["forgottenAfterMinutes", "16", "prep.threshold_invalid"],
  ["readyWarningAfterMinutes", "4", "prep.ready_warning_invalid"],
] as const)(
  "Add station keeps a refusal of %s under it while Name changes, until that field changes",
  async (field, fixed, message) => {
    setLocale("en");
    const a = api({
      createStation: vi
        .fn()
        .mockRejectedValue({ code: "station.thresholds_invalid", params: { field } }),
    });
    const el = await mount(a);
    q(el, '[data-test="new-station"]')!.click();
    await settle(el);
    await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Terrace");
    q(el, '[data-test="save-station-edit"]')!.click();
    await settle(el);
    await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Terrace two");
    expect(timingField(el, field).error).toBe(VENUE_SERVICE_STRINGS.en[message]);
    expect(addActions(el).error).toBe("");
    await editSaveField(el, timingField(el, field), fixed);
    expect(timingField(el, field).error).toBe("");
    expect(addActions(el).error).toBe("");
  },
);
it("Add station keeps a taken-name refusal under Name while another field changes", async () => {
  setLocale("en");
  const a = api({ createStation: vi.fn().mockRejectedValue({ code: "station.name_taken" }) });
  const el = await mount(a);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Bar");
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  await editSaveField(el, timingField(el, "warmAfterMinutes"), "6");
  expect((q(el, 'wt-input[name="stationName"]') as WtInput).error).toBe(
    VENUE_SERVICE_STRINGS.en["prep.name_taken"],
  );
  expect(addActions(el).error).toBe("");
  await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Terrace");
  expect((q(el, 'wt-input[name="stationName"]') as WtInput).error).toBe("");
  expect(addActions(el).error).toBe("");
});
it("Add station drops a taken-name refusal when Save runs again and fails naming no field", async () => {
  setLocale("en");
  const a = api({
    createStation: vi
      .fn()
      .mockRejectedValueOnce({ code: "station.name_taken" })
      .mockRejectedValueOnce(new Error("refused")),
  });
  const el = await mount(a);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Bar");
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  await editSaveField(el, timingField(el, "warmAfterMinutes"), "6");
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(a.createStation).toHaveBeenCalledTimes(2);
  expect(addActions(el).error).toBe(VENUE_SERVICE_STRINGS.en["prep.save_error"]);
  await editSaveField(el, timingField(el, "overdueAfterMinutes"), "11");
  expect(formMessages(editorQ<HTMLElementTagNameMap["wt-modal"]>(el, "wt-modal")!)).toEqual([
    VENUE_SERVICE_STRINGS.en["prep.save_error"],
  ]);
});
it("Add station keeps a refusal naming no field above the buttons until Save is pressed again", async () => {
  setLocale("en");
  const a = api({
    createStation: vi
      .fn()
      .mockRejectedValueOnce(new Error("refused"))
      .mockRejectedValueOnce({ code: "station.name_taken" }),
  });
  const el = await mount(a);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Terrace");
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  const saveError = VENUE_SERVICE_STRINGS.en["prep.save_error"];
  expect(addActions(el).error).toBe(saveError);
  await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Terrace two");
  expect(addActions(el).error).toBe(saveError);
  await editSaveField(el, timingField(el, "warmAfterMinutes"), "6");
  expect(addActions(el).error).toBe(saveError);
  await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "");
  expect(addActions(el).error).toBe(saveError);
  expect(q(el, '[data-test="save-station-edit"]')!.hasAttribute("disabled")).toBe(true);
  await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Terrace");
  expect(addActions(el).error).toBe(saveError);
  expect(q(el, '[data-test="save-station-edit"]')!.hasAttribute("disabled")).toBe(false);
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(a.createStation).toHaveBeenCalledTimes(2);
  expect(addActions(el).error).toBe("");
  await editSaveField(el, timingField(el, "warmAfterMinutes"), "7");
  expect(addActions(el).error).toBe("");
});
it("Add station opened again does not bring back the last dialog's refusal naming no field", async () => {
  setLocale("en");
  const a = api({ createStation: vi.fn().mockRejectedValue(new Error("refused")) });
  const el = await mount(a);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Terrace");
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(addActions(el).error).toBe(VENUE_SERVICE_STRINGS.en["prep.save_error"]);
  await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "");
  await cancelEditor(el);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Garden");
  expect(formMessages(editorQ<HTMLElementTagNameMap["wt-modal"]>(el, "wt-modal")!)).toEqual([]);
});
it("Add station opened again does not bring back the last dialog's colour refusal", async () => {
  setLocale("en");
  const a = api({
    createStation: vi
      .fn()
      .mockRejectedValue({ code: "management.request_invalid", params: { field: "colour" } }),
  });
  const el = await mount(a);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Terrace");
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(addPicker(el).error).toBe(VENUE_SERVICE_STRINGS.en["prep.colour_invalid"]);
  await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "");
  await cancelEditor(el);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  await editSaveField(el, timingField(el, "warmAfterMinutes"), "6");
  expect(formMessages(editorQ<HTMLElementTagNameMap["wt-modal"]>(el, "wt-modal")!)).toEqual([]);
});
const addPicker = (el: PrepStationsScreen) =>
  editorQ<HTMLElementTagNameMap["wt-colour-chooser"]>(el, "wt-colour-chooser")!;
const colourTile = (picker: HTMLElementTagNameMap["wt-colour-chooser"], colour: string) => {
  picker.show();
  return picker.shadowRoot!.querySelector<HTMLElement>(`[role=radio][data-value="${colour}"]`)!;
};
const colouredView = (colours: readonly (string | [string, boolean])[]): PrepStationsView => ({
  ...view,
  stations: colours.map((entry, index) => {
    const [colour, active] = typeof entry === "string" ? [entry, true] : entry;
    return {
      ...view.stations[0]!,
      id: index === 0 ? "bar" : `s${index}`,
      name: index === 0 ? "Bar" : `Station ${index}`,
      isDefault: index === 0,
      active,
      colour: colour as PrepStationsView["stations"][number]["colour"],
    };
  }),
});
it("a new station starts on the first colour no station has, and is created with the colour chosen", async () => {
  const a = api({
    load: vi.fn().mockResolvedValue(colouredView(["red", "orange", ["amber", false]])),
  });
  const el = await mount(a);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  const picker = addPicker(el);
  await picker.updateComplete;
  expect(picker.value).toBe("amber");
  expect(editorQ(el, "wt-modal .form > wt-input[name=stationName] + wt-colour-chooser")).toBe(
    picker,
  );
  expect(colourTile(picker, "orange").getAttribute("aria-label")).toBe("Orange, used by Station 1");
  expect(colourTile(picker, "amber").getAttribute("aria-label")).toBe("Amber");
  colourTile(picker, "cyan").click();
  await settle(el);
  q(el, 'wt-input[name="stationName"]')!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "Terrace" } }),
  );
  await settle(el);
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(a.createStation).toHaveBeenCalledExactlyOnceWith({
    ...DEFAULT_ADD_OPTIONS,
    name: "Terrace",
    warmAfterMinutes: 5,
    overdueAfterMinutes: 10,
    forgottenAfterMinutes: 15,
    readyWarningAfterMinutes: 3,
    colour: "cyan",
  });
});
it("a new station starts on Red when all shared colours are taken", async () => {
  const a = api({
    load: vi
      .fn()
      .mockResolvedValue(
        colouredView([
          "brown",
          "grey",
          "orange",
          "amber",
          "yellow",
          "lime",
          "green",
          "teal",
          "cyan",
          "sky",
          "blue",
          "indigo",
          "purple",
          "magenta",
          "pink",
          "red",
        ]),
      ),
  });
  const el = await mount(a);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  expect(addPicker(el).value).toBe("red");
});
it("puts a colour refusal from Add station under Colour", async () => {
  const a = api({
    createStation: vi
      .fn()
      .mockRejectedValue({ code: "management.request_invalid", params: { field: "colour" } }),
  });
  const el = await mount(a);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  q(el, 'wt-input[name="stationName"]')!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "Terrace" } }),
  );
  await settle(el);
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(addPicker(el).error).toBe("Choose one of these colours.");
  expect(addActions(el).error).toBe("");
  await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Terrace two");
  expect(addPicker(el).error).toBe("Choose one of these colours.");
  expect(addActions(el).error).toBe("");
  colourTile(addPicker(el), "teal").click();
  await settle(el);
  expect(addPicker(el).error).toBe("");
});
it("the station editor opens on the station's colour and names the other active stations", async () => {
  const a = api({
    load: vi.fn().mockResolvedValue(colouredView(["blue", "orange", ["teal", false]])),
  });
  const el = await mount(a);
  q(el, '[data-test="edit-bar"]')!.click();
  await settle(el);
  const editor = el.shadowRoot!.querySelector("prep-station-editor")!;
  const picker = editor.shadowRoot!.querySelector("wt-colour-chooser")!;
  await picker.updateComplete;
  expect(picker.value).toBe("blue");
  expect(
    picker.choices
      .filter(({ usedBy }) => usedBy!.length)
      .map(({ value, usedBy }) => [value, usedBy]),
  ).toEqual([["orange", ["Station 1"]]]);
});
it("saves station name and thresholds together through the editor", async () => {
  const next = withUpstairs({ open: true, why: "open" });
  const a = api({ load: vi.fn().mockResolvedValue(next) });
  const el = await mount(a);
  q(el, '[data-test="edit-bar"]')!.click();
  await settle(el);
  q(el, 'wt-input[name="stationName"]')!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "Terrace bar" } }),
  );
  await settle(el);
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(a.updateStation).toHaveBeenNthCalledWith(1, "bar", { name: "Terrace bar" });
  q(el, '[data-test="edit-bar"]')!.click();
  await settle(el);
  for (const [field, value] of [
    ["warmAfterMinutes", "4"],
    ["overdueAfterMinutes", "11"],
    ["forgottenAfterMinutes", "16"],
  ] as const)
    await editSaveField(el, q(el, `[name="${field}"]`)!, value);
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(a.updateStation).toHaveBeenLastCalledWith("bar", {
    warmAfterMinutes: 4,
    overdueAfterMinutes: 11,
    forgottenAfterMinutes: 16,
  });
  expect(a.updateStation).toHaveBeenCalledTimes(2);
});

function timingView(): PrepStationsView {
  return {
    ...view,
    stations: [
      {
        ...view.stations[0]!,
        warmAfterMinutes: 3,
      },
    ],
  };
}
it("opens a station's own minutes in its editor and saves all three in one request", async () => {
  const a = api({ load: vi.fn().mockResolvedValue(timingView()) });
  const el = await mount(a);
  q(el, '[data-test="edit-bar"]')!.click();
  await settle(el);
  expect(timingField(el, "warmAfterMinutes").value).toBe("3");
  expect(timingField(el, "overdueAfterMinutes").value).toBe("10");
  expect(timingField(el, "forgottenAfterMinutes").value).toBe("15");
  for (const [field, value] of [
    ["warmAfterMinutes", "4"],
    ["overdueAfterMinutes", "11"],
    ["forgottenAfterMinutes", "16"],
  ] as const)
    await editSaveField(el, timingField(el, field), value);
  const closed = editorClosed(el);
  q(el, '[data-test="save-station-edit"]')!.click();
  await closed;
  await settle(el);
  expect(a.updateStation).toHaveBeenCalledExactlyOnceWith("bar", {
    warmAfterMinutes: 4,
    overdueAfterMinutes: 11,
    forgottenAfterMinutes: 16,
  });
  expect(el.shadowRoot!.querySelector("prep-station-editor")).toBeNull();
});
it("puts a timing refusal from the editor's save under the field it names and keeps the editor open", async () => {
  const a = api({
    updateStation: vi.fn().mockRejectedValue({
      code: "station.thresholds_invalid",
      params: { field: "overdueAfterMinutes" },
    }),
  });
  const el = await mount(a);
  q(el, '[data-test="edit-bar"]')!.click();
  await settle(el);
  await editSaveField(el, timingField(el, "overdueAfterMinutes"), "12");
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(a.updateStation).toHaveBeenCalledExactlyOnceWith("bar", { overdueAfterMinutes: 12 });
  await vi.waitFor(() =>
    expect(timingField(el, "overdueAfterMinutes").error).toBe(
      "Use whole minutes with Late < Overdue < Forgotten.",
    ),
  );
  expect(timingField(el, "warmAfterMinutes").error).toBe("");
  expect(timingField(el, "forgottenAfterMinutes").error).toBe("");
  expect(el.shadowRoot!.querySelector("prep-station-editor")).not.toBeNull();
});
it("edits Show the rest of the order in the station editor and saves only that field", async () => {
  const a = api();
  const el = await mount(a);
  el.shadowRoot!.querySelector("prep-station-table")!
    .shadowRoot!.querySelector("wt-data-table")!
    .shadowRoot!.querySelector<HTMLElement>('[data-test="edit-bar"]')!
    .click();
  await settle(el);
  const editor = el.shadowRoot!.querySelector("prep-station-editor")!;
  await editor.updateComplete;
  const rest = editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
    "wt-switch[name=showsRestOfOrder]",
  )!;
  expect(rest.checked).toBe(false);
  rest.dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
  await editor.updateComplete;
  editor.shadowRoot!.querySelector<HTMLElement>("[data-test=save-station-edit]")!.click();
  await settle(el);
  expect(a.updateStation).toHaveBeenCalledExactlyOnceWith("bar", { showsRestOfOrder: true });
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("prep-station-editor")).toBeNull());
});
it("hands the station's printing choices to the editor and saves the station's", async () => {
  setLocale("en");
  const a = api({
    load: vi.fn().mockResolvedValue({
      ...view,
      stations: [
        {
          ...view.stations[0]!,
          printMovedSlips: false,
          ticketGrouping: "separate",
          printHeldWork: true,
          bumpMode: "ticket",
          changesAfterSending: "held",
        },
      ],
    }),
  });
  const el = await mount(a);
  el.shadowRoot!.querySelector("prep-station-table")!
    .shadowRoot!.querySelector("wt-data-table")!
    .shadowRoot!.querySelector<HTMLElement>('[data-test="edit-bar"]')!
    .click();
  await settle(el);
  const editor = el.shadowRoot!.querySelector("prep-station-editor")!;
  await editor.updateComplete;
  const moved = editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
    "wt-switch[name=printMovedSlips]",
  )!;
  expect(moved.checked).toBe(false);
  expect(
    editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
      "wt-segmented-control[name=ticketGrouping]",
    )!.value,
  ).toBe("separate");
  expect(
    editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
      "wt-switch[name=printHeldWork]",
    )!.checked,
  ).toBe(true);
  expect(editor.shadowRoot!.querySelector("[name=bumpMode]")).toBeNull();
  const changes = editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
    "wt-segmented-control[name=changesAfterSending]",
  )!;
  expect(changes.value).toBe("held");
  moved.dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
  changes.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "never" } }));
  await editor.updateComplete;
  editor.shadowRoot!.querySelector<HTMLElement>("[data-test=save-station-edit]")!.click();
  await settle(el);
  expect(a.updateStation).toHaveBeenCalledExactlyOnceWith("bar", {
    printMovedSlips: true,
    changesAfterSending: "never",
  });
});
it("A773 station policy: hands the station's pass waiting to the editor and saves it", async () => {
  setLocale("en");
  const a = api({
    load: vi.fn().mockResolvedValue({
      ...view,
      stations: [{ ...view.stations[0]!, waitsForPass: true }],
    }),
  });
  const el = await mount(a);
  el.shadowRoot!.querySelector("prep-station-table")!
    .shadowRoot!.querySelector("wt-data-table")!
    .shadowRoot!.querySelector<HTMLElement>('[data-test="edit-bar"]')!
    .click();
  await settle(el);
  const editor = el.shadowRoot!.querySelector("prep-station-editor")!;
  await editor.updateComplete;
  const waits = editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
    "wt-switch[name=waitsForPass]",
  )!;
  expect(waits.checked).toBe(true);
  waits.dispatchEvent(new CustomEvent("wt-change", { detail: { checked: false } }));
  await editor.updateComplete;
  editor.shadowRoot!.querySelector<HTMLElement>("[data-test=save-station-edit]")!.click();
  await settle(el);
  expect(a.updateStation).toHaveBeenCalledExactlyOnceWith("bar", { waitsForPass: false });
});
it("A1510: hands a station's when-closed choice to the editor and saves it cleared; the default station has none", async () => {
  setLocale("en");
  const a = api({
    load: vi.fn().mockResolvedValue({
      ...view,
      stations: [
        view.stations[0]!,
        {
          ...view.stations[0]!,
          id: "grill",
          name: "Grill",
          colour: "orange",
          isDefault: false,
          whenClosedSendsTo: "bar",
        },
      ],
    }),
  });
  const el = await mount(a);
  const edit = async (id: string) => {
    el.shadowRoot!.querySelector("prep-station-table")!
      .shadowRoot!.querySelector("wt-data-table")!
      .shadowRoot!.querySelector<HTMLElement>(`[data-test="edit-${id}"]`)!
      .click();
    await settle(el);
    const editor = el.shadowRoot!.querySelector("prep-station-editor")!;
    await editor.updateComplete;
    return editor;
  };
  const closedField = (editor: HTMLElementTagNameMap["prep-station-editor"]) =>
    editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "wt-combobox[name=whenClosedSendsTo]",
    );
  const bar = await edit("bar");
  expect(closedField(bar)).toBeNull();
  bar.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel-station-edit]")!.click();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("prep-station-editor")).toBeNull());
  const grill = await edit("grill");
  const field = closedField(grill)!;
  expect(field.value).toBe("bar");
  expect(field.options.map(({ value }) => value)).toEqual(["", "bar"]);
  field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "" } }));
  await grill.updateComplete;
  grill.shadowRoot!.querySelector<HTMLElement>("[data-test=save-station-edit]")!.click();
  await settle(el);
  expect(a.updateStation).toHaveBeenCalledExactlyOnceWith("grill", { whenClosedSendsTo: null });
});
function fallbackView(): PrepStationsView {
  return {
    ...view,
    stations: [
      ...view.stations,
      { ...view.stations[0]!, id: "grill", name: "Grill", isDefault: false },
    ],
    routing: {
      ...view.routing,
      stations: [
        ...view.routing.stations,
        { id: "grill", name: "Grill", active: true, colour: "green" },
        { id: "disabled", name: "Closed bar", active: false, colour: "red" },
      ],
      stationTimes: [
        ...view.routing.stationTimes,
        {
          stationId: "grill",

          status: { open: true, why: "open" },

          fallbackStationId: "bar",
          today: null,
          closedSendsTo: "grill",
        },
      ],
    },
  };
}
const fallbackField = '[name^="fallback"], [data-test*="fallback"]';
it.each([
  ["active", true, "bar"],
  ["inactive", false, "disabled"],
  ["unset", true, null],
  ["self", true, "grill"],
] as const)(
  "The station editor keeps the non-default rest choice independent of a %s stored fallback, and offers no fallback field",
  async (_kind, active, stored) => {
    const initial = fallbackView();
    initial.stations[1]!.active = active;
    initial.routing.stations[1]!.active = active;
    initial.routing.stationTimes[1]!.fallbackStationId = stored;
    const fallback = vi.fn();
    const update = vi.fn(async (id: string, values: { showsRestOfOrder?: boolean }) => {
      const station = initial.stations.find((row) => row.id === id)!;
      if (values.showsRestOfOrder !== undefined) station.showsRestOfOrder = values.showsRestOfOrder;
    });
    const el = await mount(
      api({
        load: vi.fn().mockResolvedValue(initial),
        updateStation: update,
        setStationFallback: fallback,
      }),
    );
    await settle(el);
    const table = el
      .shadowRoot!.querySelector("prep-station-table")!
      .shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
    expect(el.shadowRoot!.querySelector(fallbackField)).toBeNull();
    expect(table.querySelector(fallbackField)).toBeNull();
    if (!active) {
      expect(table.querySelector("[data-test=edit-grill]")).toBeNull();
      expect(update).not.toHaveBeenCalled();
      expect(fallback).not.toHaveBeenCalled();
      expect(initial.routing.stationTimes[1]!.fallbackStationId).toBe(stored);
      return;
    }
    table.querySelector<HTMLElement>("[data-test=edit-grill]")!.click();
    await settle(el);
    const editor =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["prep-station-editor"]>(
        "prep-station-editor",
      )!;
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector(fallbackField)).toBeNull();
    const input = editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
      "wt-switch[name=showsRestOfOrder]",
    )!;
    expect(input.checked).toBe(false);
    const save = editor.shadowRoot!.querySelector<HTMLElement>("[data-test=save-station-edit]")!;
    expect(save.hasAttribute("disabled")).toBe(true);
    input.dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
    await editor.updateComplete;
    expect(save.hasAttribute("disabled")).toBe(false);
    save.click();
    await vi.waitFor(() =>
      expect(update).toHaveBeenCalledExactlyOnceWith("grill", { showsRestOfOrder: true }),
    );
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("prep-station-editor")).toBeNull());
    expect(fallback).not.toHaveBeenCalled();
    expect(initial.routing.stationTimes[1]!.fallbackStationId).toBe(stored);
    expect(initial.stations[1]!.active).toBe(active);
  },
);

it("places a taken-name refusal below Name", async () => {
  const a = api({ createStation: vi.fn().mockRejectedValue({ code: "station.name_taken" }) });
  const el = await mount(a);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  q(el, 'wt-input[name="stationName"]')!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "Bar" } }),
  );
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect((q(el, 'wt-input[name="stationName"]') as WtInput).error).toContain("already in use");
  expect(addActions(el).error).toBe("");
  expect(q(el, '[data-test="save-station-edit"]')!.hasAttribute("disabled")).toBe(false);
});
it("does not create an unnamed station", async () => {
  const a = api();
  const el = await mount(a);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  await editSaveField(el, q(el, 'wt-number-stepper[name="warmAfterMinutes"]')!, "6");
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(a.createStation).not.toHaveBeenCalled();
  expect((q(el, 'wt-input[name="stationName"]') as WtInput).error).not.toBe("");
});
it("reports rejected station actions without exposing a code", async () => {
  const a = api({ deleteStation: vi.fn().mockRejectedValue({ code: "station.not_found" }) });
  const el = await mount(a);
  q(el, '[data-test="delete-bar"]')!.click();
  await settle(el);
  q(el, '[data-test="delete-confirm"]')!.click();
  await settle(el);
  const box = stationBanner(el)!;
  expect(box.message).toBe("This station is no longer available.");
  box.dispatchEvent(new CustomEvent("wt-close"));
  await settle(el);
  expect(el.shadowRoot!.querySelector("wt-banner")).toBeNull();
});
it("refreshes the Stations row after a kitchen-stations live change", async () => {
  const liveData = new LiveData();
  const changed = { ...view, stations: [{ ...view.stations[0]!, name: "New bar" }] };
  const load = vi.fn().mockResolvedValueOnce(view).mockResolvedValue(changed);
  const a = api({ liveData, load });
  const el = await mount(a);
  liveData.invalidate([{ type: "kitchen_stations", id: "bar" }]);
  await vi.waitFor(() => expect(stationRow(el, "bar").textContent).toContain("New bar"));
  expect(load).toHaveBeenCalledTimes(2);
});
it("creates a station with its name and thresholds when Enter is pressed in Name", async () => {
  const a = api();
  const el = await mount(a);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  q(el, 'wt-input[name="stationName"]')!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "Terrace bar" } }),
  );
  await settle(el);
  q(el, 'wt-input[name="stationName"]')!
    .shadowRoot!.querySelector("input")!
    .dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
  await settle(el);
  expect(a.createStation).toHaveBeenCalledExactlyOnceWith({
    ...DEFAULT_ADD_OPTIONS,
    name: "Terrace bar",
    warmAfterMinutes: 5,
    overdueAfterMinutes: 10,
    forgottenAfterMinutes: 15,
    readyWarningAfterMinutes: 3,
    colour: "red",
  });
  expect(a.updateStation).not.toHaveBeenCalled();
});

it("renames a station when Enter is pressed in its name field", async () => {
  const a = api({
    load: vi.fn().mockResolvedValue({
      ...view,
      stations: view.stations.map((station) => ({ ...station, name: "Before" })),
    }),
  });
  const el = await mount(a);
  q(el, '[data-test="edit-bar"]')!.click();
  await settle(el);
  await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Bar");
  q(el, 'wt-input[name="stationName"]')!
    .shadowRoot!.querySelector("input")!
    .dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
  await settle(el);
  expect(a.updateStation).toHaveBeenCalledExactlyOnceWith("bar", { name: "Bar" });
});

it("does not save a nonnumeric threshold in the station editor", async () => {
  const a = api();
  const el = await mount(a);
  q(el, '[data-test="edit-bar"]')!.click();
  await settle(el);
  await editSaveField(el, timingField(el, "overdueAfterMinutes"), "soon");
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(a.updateStation).not.toHaveBeenCalled();
  expect(timingField(el, "overdueAfterMinutes").error).not.toBe("");
});

it("does not submit Enter for a rename draft whose station was removed by live refresh", async () => {
  const liveData = new LiveData();
  const load = vi
    .fn()
    .mockResolvedValueOnce(view)
    .mockResolvedValue({ ...view, stations: [] });
  const a = api({ liveData, load });
  const el = await mount(a);
  q(el, '[data-test="edit-bar"]')!.click();
  await settle(el);
  const input = q(el, 'wt-input[name="stationName"]')!.shadowRoot!.querySelector("input")!;
  liveData.invalidate([{ type: "kitchen_stations", id: "bar" }]);
  await vi.waitFor(() =>
    expect(stationTable(el)?.querySelector('[data-test="station-menu-bar"]') ?? null).toBeNull(),
  );
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true, cancelable: true }),
  );
  await settle(el);
  expect(a.updateStation).not.toHaveBeenCalled();
});

it("guards repeated Enter rename saves while a station write is pending and allows retry", async () => {
  let reject!: (error: unknown) => void;
  const pending = new Promise((_, fail) => {
    reject = fail;
  });
  const updateStation = vi.fn().mockReturnValueOnce(pending).mockResolvedValue(undefined);
  const a = api({
    updateStation,
    load: vi.fn().mockResolvedValue({
      ...view,
      stations: view.stations.map((station) => ({ ...station, name: "Before" })),
    }),
  });
  const el = await mount(a);
  q(el, '[data-test="edit-bar"]')!.click();
  await settle(el);
  await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Bar");
  const input = q(el, 'wt-input[name="stationName"]')!.shadowRoot!.querySelector("input")!;
  const enter = () =>
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
  enter();
  enter();
  q(el, '[data-test="save-station-edit"]')!.click();
  expect(updateStation).toHaveBeenCalledTimes(1);
  expect(updateStation).toHaveBeenCalledWith("bar", { name: "Bar" });
  reject({ code: "management.request_invalid" });
  await settle(el);
  enter();
  await settle(el);
  expect(updateStation).toHaveBeenCalledTimes(2);
  expect(updateStation).toHaveBeenLastCalledWith("bar", { name: "Bar" });
});

it("keeps the heading above the shapes until Try again can load stations", async () => {
  let reject!: (error: unknown) => void;
  const pending = new Promise((_, fail) => {
    reject = fail;
  });
  const el = await mount(
    api({
      load: vi.fn().mockReturnValueOnce(pending).mockResolvedValue(view),
      background: api({ load: vi.fn().mockRejectedValue(new Error("passive")) }),
    }),
  );
  await expect.poll(() => q(el, ".first-content-read wt-placeholder")).toBeTruthy();
  expect(q(el, "h1")).toBeTruthy();
  reject(new Error("offline"));
  await expect.poll(() => q(el, "[data-first-read-retry]")).toBeTruthy();
  expect(q(el, "wt-placeholder")).toBeNull();
  q(el, "[data-first-read-retry]")!.click();
  await expect
    .poll(() => stationTable(el)?.querySelector('[data-test="station-menu-bar"]'))
    .toBeTruthy();
  expect(q(el, "[data-first-read-failed]")).toBeNull();
});

it("keeps the routing grid under its retry and leaves tabs available", async () => {
  history.replaceState(null, "", "/prep-stations/view/routing");
  const liveData = new LiveData();
  const load = vi.fn().mockResolvedValue(view);
  const el = await mount(api({ liveData, load }));
  load.mockRejectedValueOnce(new Error("offline"));
  liveData.refresh();
  await expect.poll(() => q(el, '[slot="routing"] [data-first-read-retry]')).toBeTruthy();
  expect(await routingGrid(el)).not.toBeNull();
  const panel = q(el, "[data-first-read-failed]")!;
  expect(
    panel.nextElementSibling!.getBoundingClientRect().top - panel.getBoundingClientRect().bottom,
  ).toBeCloseTo(12);
  const tabs = q(el, "wt-tabs")!.shadowRoot!;
  tabs.querySelector<HTMLButtonElement>('[data-key="stations"]')!.click();
  await expect.poll(() => q(el, '[slot="stations"] [data-first-read-retry]')).toBeTruthy();
  tabs.querySelector<HTMLButtonElement>('[data-key="routing"]')!.click();
  await settle(el);
  q(el, "[data-first-read-retry]")!.click();
  await expect.poll(() => q(el, "[data-first-read-failed]")).toBeNull();
});

it("reports an initial routing load failure and recovers when live data refreshes", async () => {
  setLocale("en");
  const liveData = new LiveData();
  const a = api({
    liveData,
    load: vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(view),
  });
  const el = await mount(a);
  expect(q(el, '[role="alert"]')?.textContent).toContain("could not be loaded");
  liveData.invalidate([{ type: "kitchen_stations", id: "bar" }]);
  await vi.waitFor(() => expect(stationRow(el, "bar")).not.toBeNull());
  expect(q(el, '[role="alert"]')).toBeNull();
});

it("keeps a failed save's message through a later failed refresh and the recovery", async () => {
  setLocale("en");
  const liveData = new LiveData();
  const withTerrace = withTerraceStation();
  const load = vi.fn().mockResolvedValue(withTerrace);
  const a = api({
    liveData,
    load,
    setDefaultStation: vi.fn().mockRejectedValue({ code: "connection.failed" }),
  });
  const el = await mount(a);
  load.mockRejectedValue({ code: "connection.failed" });
  liveData.refresh();
  await vi.waitFor(() =>
    expect(q(el, '[role="alert"]')?.textContent).toContain(readStateCopy("en").unreachable),
  );
  await saveDefault(el, "terrace");
  const cell = gridCombo((await routingGrid(el))!, "all", "every")!;
  expect(cell.error).toContain("could not be saved");
  liveData.refresh();
  await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(3));
  await settle(el);
  load.mockResolvedValue(withTerrace);
  liveData.refresh();
  await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(4));
  await settle(el);
  expect(cell.error).toContain("could not be saved");
});

it("Delete ignores a stored inactive fallback and makes one request without changing its mapping", async () => {
  setLocale("en");
  const next = withUpstairs(
    { open: false, why: "closed_by_hand" },
    { fallbackStationId: "old", closedSendsTo: null },
  );
  next.routing.stations.push({ id: "old", name: "Old bar", active: false, colour: "brown" });
  const a = api({ load: vi.fn().mockResolvedValue(next), setStationFallback: vi.fn() });
  const el = await mount(a);
  q(el, '[data-test="delete-upstairs"]')!.click();
  await settle(el);
  expect(q(el, '[data-test="station-fallback"]')).toBeNull();
  expect(q(el, 'wt-combobox[name="openDishes"]')).toBeNull();
  q(el, '[data-test="delete-confirm"]')!.click();
  await settle(el);
  expect(a.setStationFallback).not.toHaveBeenCalled();
  expect(a.deleteStation).toHaveBeenCalledExactlyOnceWith("upstairs");
  expect(next.routing.stationTimes[1]!.fallbackStationId).toBe("old");
});

it.each(["open", "closed_by_hand"] as const)(
  "keeps concise row notes independent of the cutover label for %s",
  async (why) => {
    const next = withUpstairs(why === "open" ? { open: true, why } : { open: false, why }, {
      closedSendsTo: null,
    });
    next.routing.todayEnds = { timeOfDay: "06:00", tomorrow: false };
    const el = await mount(api({ load: vi.fn().mockResolvedValue(next) }));
    expect(
      stationRow(el, "upstairs").querySelector('[part="station-status"]')?.textContent?.trim() ??
        "",
    ).toBe(why === "closed_by_hand" ? "Closed for today → No replacement" : "");
    if (why === "closed_by_hand")
      expect(
        stationRow(el, "upstairs").querySelector('[part="station-status"]')?.textContent?.trim(),
      ).toBe("Closed for today → No replacement");
    expect(q(el, '[data-test="change-fallback-bar"]')).toBeNull();
  },
);
it("reports unreadable venue time on every Stations row", async () => {
  const next = withUpstairs({ open: true, why: "open" });
  next.routing.clockReadable = false;
  const el = await mount(api({ load: vi.fn().mockResolvedValue(next) }));
  for (const id of ["bar", "upstairs"])
    expect(stationRow(el, id).textContent).toContain("Venue time cannot be read.");
});
it("retains Delete after a failed write, without a disposition draft", async () => {
  setLocale("en");
  const next = withUpstairs({ open: true, why: "open" });
  const a = api({
    load: vi.fn().mockResolvedValue(next),
    deleteStation: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    setStationFallback: vi.fn(),
  });
  const el = await mount(a);
  q(el, '[data-test="delete-upstairs"]')!.click();
  await settle(el);
  q(el, '[data-test="delete-confirm"]')!.click();
  await settle(el);
  expect(a.deleteStation).toHaveBeenCalledExactlyOnceWith("upstairs");
  expect(a.setStationFallback).not.toHaveBeenCalled();
  const dialog = el.shadowRoot!.querySelector("wt-delete-dialog")!;
  expect(dialog.actionError).toContain("could not be saved");
  expect(q(el, 'wt-combobox[name="openDishes"]')).toBeNull();
  expect(q(el, '[data-test="delete-confirm"]')!.hasAttribute("disabled")).toBe(false);
});
it.each([
  ["en", "Delete…", "Delete Upstairs bar?"],
  [
    "es",
    VENUE_SERVICE_STRINGS.es["prep.delete_dialog"],
    VENUE_SERVICE_STRINGS.es["prep.delete_heading"].replace("{station}", "Upstairs bar"),
  ],
] as const)("offers only translated permanent Delete in %s", async (locale, label, heading) => {
  setLocale(locale);
  const next = withUpstairs({ open: true, why: "open" });
  next.stations.push({ ...upstairs, id: "retired", name: "Retired", active: false });
  const el = await mount(api({ load: vi.fn().mockResolvedValue(next) }));
  expect(q(el, '[data-test="enable-retired"]')).toBeNull();
  expect(q(el, '[data-test="delete-retired"]')).toBeNull();
  const action = q(el, '[data-test="delete-upstairs"]')!;
  expect(action.textContent!.trim()).toBe(label);
  action.click();
  await settle(el);
  expect(el.shadowRoot!.querySelector("wt-delete-dialog")!.copy!.heading).toBe(heading);
});
it("a deleted station stays absent in Stations and Routing", async () => {
  const next = withUpstairs({ open: false, why: "switched_off" }, { closedSendsTo: null });
  next.stations[1]!.active = false;
  next.routing.stations[1]!.active = false;
  const el = await mount(api({ load: vi.fn().mockResolvedValue(next) }));
  expect(q(el, '[data-test="enable-upstairs"]')).toBeNull();
  expect(q(el, '[data-test="inactive-upstairs"]')).toBeNull();
  expect(stationTable(el)!.textContent).not.toContain("Upstairs bar");
  expect(el.shadowRoot!.querySelector('[slot="routing"]')!.textContent).not.toContain(
    "Upstairs bar",
  );
});

it("a refused Delete does not save a fallback or change the daily closed destination", async () => {
  const server = withUpstairs(
    { open: false, why: "closed_by_hand" },
    { fallbackStationId: null, closedSendsTo: null },
  );
  const a = api({
    load: vi.fn(async () => structuredClone(server)),
    setStationFallback: vi.fn(),
    deleteStation: vi.fn().mockRejectedValue({ code: "connection.failed" }),
  });
  const el = await mount(a);
  q(el, '[data-test="delete-upstairs"]')!.click();
  await settle(el);
  q(el, '[data-test="delete-confirm"]')!.click();
  await settle(el);
  expect(a.deleteStation).toHaveBeenCalledExactlyOnceWith("upstairs");
  expect(a.setStationFallback).not.toHaveBeenCalled();
  expect(server.routing.stationTimes[1]!.fallbackStationId).toBeNull();
  expect(
    stationRow(el, "upstairs").querySelector('[part="station-status"]')?.textContent?.trim(),
  ).toBe("Closed for today → No replacement");
  expect(el.shadowRoot!.querySelector("wt-delete-dialog")!.actionError).toContain(
    "could not be saved",
  );
});

function stationTable(el: PrepStationsScreen) {
  return el.shadowRoot
    ?.querySelector("prep-station-table")
    ?.shadowRoot?.querySelector("wt-data-table")?.shadowRoot;
}
it("a live routing refresh keeps an open Add station draft", async () => {
  const liveData = new LiveData();
  const changed = { ...view, stations: [{ ...view.stations[0]!, name: "Renamed bar" }] };
  const load = vi.fn().mockResolvedValueOnce(view).mockResolvedValue(changed);
  const el = await mount(api({ liveData, load }));
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  const name = editorQ<WtInput>(el, 'wt-input[name="stationName"]');
  expect(name).toBeTruthy();
  name!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Draft station" } }));
  liveData.invalidate([{ type: "kitchen_stations", id: "bar" }]);
  await vi.waitFor(() => expect(stationRow(el, "bar").textContent).toContain("Renamed bar"));
  expect(load).toHaveBeenCalledTimes(2);
  expect(name!.isConnected).toBe(true);
  expect(name!.value).toBe("Draft station");
});
it("releases its interests and clock on detach", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    const liveData = new LiveData();
    const load = vi.fn().mockResolvedValue(view);
    const el = await mount(api({ liveData, load }));
    expect(stationRow(el, "bar").textContent).toContain("Bar");
    el.remove();
    expect(liveData.interests).toEqual([]);
    const count = load.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(load).toHaveBeenCalledTimes(count);
  } finally {
    vi.useRealTimers();
  }
});
it("routing recovery clears a read failure and retains an action refusal", async () => {
  const liveData = new LiveData();
  const load = vi.fn().mockResolvedValue(view);
  const el = await mount(
    api({
      liveData,
      load,
      createStation: vi.fn().mockRejectedValue(new Error("refused")),
    }),
  );
  load.mockRejectedValue(new Error("offline"));
  liveData.invalidate([{ type: "categories" }]);
  await settle(el);
  expect(q(el, "[data-first-read-failed]")?.textContent).toContain(
    "Prep stations could not be loaded.",
  );
  const panel = q(el, "[data-first-read-failed]")!;
  expect(q(el, '[data-test="new-station"]')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    panel.getBoundingClientRect().top,
  );
  expect(stationRow(el, "bar").getBoundingClientRect().top).toBeGreaterThan(
    panel.getBoundingClientRect().bottom,
  );
  await page.elementLocator(q(el, '[data-test="new-station"]')!).click();
  await settle(el);
  const name = editorQ<WtInput>(el, 'wt-input[name="stationName"]');
  expect(name).toBeTruthy();
  load.mockResolvedValue(view);
  liveData.invalidate([{ type: "categories" }]);
  await settle(el);
  expect(q(el, "[data-first-read-failed]")).toBeNull();
  name!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "New bar" } }));
  await settle(el);
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  liveData.invalidate([{ type: "categories" }]);
  await settle(el);
  expect(addActions(el).error).toBe("The change could not be saved.");
});
it("a health snapshot ahead of routing metadata leaves the row note absent until the station's status arrives", async () => {
  const el = await mount(
    api({
      load: vi.fn().mockResolvedValue({ ...view, routing: { ...view.routing, stationTimes: [] } }),
    }),
  );
  const row = stationTable(el)?.querySelector("tbody tr");
  expect(row).toBeTruthy();
  expect(row!.querySelector("td")!.querySelector('[part="station-status"]')).toBeNull();
});

it("opens the default Stations tab and places Add station, the only create action, beside the tabs", async () => {
  setLocale("en");
  history.replaceState(null, "", "/prep-stations");
  const el = await mount(api());
  const tabs = el.shadowRoot!.querySelector("wt-tabs");
  expect(tabs, "the page owns a tab strip").not.toBeNull();
  await tabs!.updateComplete;
  expect(tabs!.items).toEqual([
    { key: "stations", label: "Stations" },
    { key: "routing", label: "Routes" },
  ]);
  expect(tabs!.value).toBe("stations");
  expect(location.pathname).toBe("/prep-stations/view/stations");
  expect(q(el, '[data-test="new-station"]')!.closest('[slot="actions"]')).not.toBeNull();
  expect(q(el, '[data-test="new-station"]')!.textContent!.trim()).toBe("Add a station");
  expect(q(el, '[data-test="new-station"]')!.getAttribute("aria-label")).toBeNull();
  expect(
    [...q(el, '[slot="actions"]')!.children].map((child) => child.getAttribute("data-test")),
  ).toEqual(["new-station"]);
  expect(q(el, '[data-test="new-watcher"]')).toBeNull();
});

it.each([
  ["tickets", "stations"],
  ["watchers", "stations"],
  ["settings", "stations"],
])(
  "opens the %s tab an old tester link names (showing %s), and its next tab change drops the tester's product",
  async (tab, shown) => {
    history.replaceState(null, "", `/prep-stations/view/${tab}/test/bread`);
    const el = await mount(api());
    const tabs = el.shadowRoot!.querySelector("wt-tabs");
    expect(tabs, "the page owns a tab strip").not.toBeNull();
    await tabs!.updateComplete;
    expect(tabs!.value).toBe(shown);
    tabs!.shadowRoot!.querySelector<HTMLButtonElement>('[data-key="routing"]')!.click();
    await settle(el);
    expect(location.pathname).toBe("/prep-stations/view/routing");
    expect(q(el, '[data-test="route-tester"]')).toBeNull();
    expect(await routingGrid(el)).not.toBeNull();
    expect((await routingGrid(el))!.closest('[slot="routing"]')).not.toBeNull();
  },
);

it("opens Stations from the retired Settings address, replacing it without a history entry", async () => {
  history.replaceState(null, "", "/prep-stations/view/settings");
  const push = vi.spyOn(history, "pushState");
  const el = await mount(api());
  const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
  await tabs.updateComplete;
  expect(tabs.value).toBe("stations");
  expect(location.pathname).toBe("/prep-stations/view/stations");
  expect(push).not.toHaveBeenCalled();
  expect(stationTable(el)).not.toBeNull();
});

it("opens Routing from an old tester link that names it, and its next tab change writes no tester segment", async () => {
  history.replaceState(null, "", "/prep-stations/view/routing/test/lager");
  const el = await mount(api());
  const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
  await tabs.updateComplete;
  expect(tabs.value).toBe("routing");
  expect(await routingGrid(el)).not.toBeNull();
  expect(q(el, '[data-test="route-tester"]')).toBeNull();
  tabs.shadowRoot!.querySelector<HTMLButtonElement>('[data-key="stations"]')!.click();
  await settle(el);
  expect(tabs.value).toBe("stations");
  expect(location.pathname).toBe("/prep-stations/view/stations");
});

it("opens Stations from an old tester link that names no tab, and restores panels on Back without adding history entries", async () => {
  history.replaceState(null, "", "/prep-stations/test/bread");
  const push = vi.spyOn(history, "pushState");
  const el = await mount(api());
  const tabs = el.shadowRoot!.querySelector("wt-tabs");
  expect(tabs, "the page owns a tab strip").not.toBeNull();
  await tabs!.updateComplete;
  expect(tabs!.value).toBe("stations");
  expect(location.pathname).toBe("/prep-stations/view/stations");
  expect(push).not.toHaveBeenCalled();
  history.replaceState(null, "", "/prep-stations/view/routing");
  dispatchEvent(new PopStateEvent("popstate"));
  await settle(el);
  expect(tabs!.value).toBe("routing");
  expect(push).not.toHaveBeenCalled();
});

it("replaces invalid tabs with Stations and ignores nested tab changes", async () => {
  history.replaceState(null, "", "/prep-stations/view/missing");
  const push = vi.spyOn(history, "pushState");
  const el = await mount(api());
  const tabs = el.shadowRoot!.querySelector("wt-tabs");
  expect(tabs, "the page owns a tab strip").not.toBeNull();
  await tabs!.updateComplete;
  expect(tabs!.value).toBe("stations");
  expect(location.pathname).toBe("/prep-stations/view/stations");
  expect(push).not.toHaveBeenCalled();
  q(el, '[slot="routing"]')!.dispatchEvent(
    new CustomEvent("wt-tab-change", {
      detail: { value: "routing" },
      bubbles: true,
      composed: true,
    }),
  );
  await settle(el);
  expect(tabs!.value).toBe("stations");
  expect(location.pathname).toBe("/prep-stations/view/stations");
});

describe("A725 retired Times destinations", () => {
  it.each([
    "/prep-stations/view/times",
    "/prep-stations/view/times/station/gone",
    "/prep-stations/view/times/station/disabled",
    "/prep-stations/view/times/station/terrace",
  ])("replaces %s, including after reloading, without pushing history", async (address) => {
    history.replaceState(null, "", address);
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    let el = await mount(api());
    await settle(el);
    expect(location.pathname).toBe("/prep-stations/view/stations");
    expect(el.shadowRoot!.querySelector("wt-tabs")!.value).toBe("stations");
    expect(writtenPaths(replace)).toEqual(["/prep-stations/view/stations"]);
    expect(push).not.toHaveBeenCalled();
    el.parentElement!.remove();
    el = await mount(api());
    await settle(el);
    expect(el.shadowRoot!.querySelector("wt-tabs")!.value).toBe("stations");
    expect(push).not.toHaveBeenCalled();
    expect(writtenPaths(replace)).toEqual(["/prep-stations/view/stations"]);
  });
  it("keeps Routes and drops a station child without pushing history", async () => {
    history.replaceState(null, "", "/prep-stations/view/routing/station/terrace");
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    const el = await mount(api());
    await settle(el);
    expect(el.shadowRoot!.querySelector("wt-tabs")!.value).toBe("routing");
    expect(location.pathname).toBe("/prep-stations/view/routing");
    expect(writtenPaths(replace)).toEqual(["/prep-stations/view/routing"]);
    expect(push).not.toHaveBeenCalled();
    expect(await routingGrid(el)).not.toBeNull();
  });
});

describe("a link naming a station", () => {
  const withDeletedGrill: PrepStationsView = {
    ...view,
    stations: [
      ...view.stations,
      { ...view.stations[0]!, id: "grill", name: "Grill", active: false },
    ],
  };
  it("offers the same escaped station address on the row and in its Edit menu", async () => {
    const id = "bar / service";
    const address = "/prep-stations/view/stations/station/bar%20%2F%20service";
    history.replaceState(null, "", "/prep-stations/view/stations");
    const a = api({
      load: vi.fn().mockResolvedValue({ ...view, stations: [{ ...view.stations[0]!, id }] }),
    });
    const el = await mount(a);
    const row = stationTable(el)!.querySelector("a.row-activate");
    const edit = q(el, `a[data-test="edit-${id}"]`);
    expect(row?.getAttribute("href")).toBe(address);
    expect(edit?.getAttribute("href")).toBe(address);
    expect(row?.getAttribute("aria-label")).toContain("Bar");

    const push = vi.spyOn(history, "pushState");
    edit!.click();
    await expect.poll(() => stationEditor(el)?.station?.id).toBe(id);
    expect(writtenPaths(push)).toEqual([address]);
  });

  it("closes a pasted station editor and explains why when a live read finds it gone", async () => {
    const liveData = new LiveData();
    const load = vi
      .fn()
      .mockResolvedValueOnce(view)
      .mockResolvedValue({ ...view, stations: [] });
    history.replaceState(null, "", "/prep-stations/view/stations/station/bar");
    const el = await mount(api({ liveData, load }));
    await expect.poll(() => stationEditor(el)?.station?.id).toBe("bar");

    liveData.invalidate([{ type: "kitchen_stations", id: "bar" }]);
    await expect.poll(() => stationEditor(el)).toBeNull();
    expect(location.pathname).toBe("/prep-stations/view/stations");
    const notice = () =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        '[slot="row-refusal"] wt-banner',
      );
    expect(notice()?.message).toBe("This station is no longer available.");
    await page.elementLocator(q(el, '[data-test="new-station"]')!).click();
    await expect.poll(() => q(el, 'wt-input[name="stationName"]')).not.toBeNull();
    expect(notice()).toBeNull();
  });

  it("opens that station's editor once the stations have loaded", async () => {
    history.replaceState(null, "", "/prep-stations/view/stations/station/bar");
    const push = vi.spyOn(history, "pushState");
    const el = await mount(api());
    await settleEditor(el);
    expect(stationEditor(el)?.station?.id).toBe("bar");
    expect(location.pathname).toBe("/prep-stations/view/stations/station/bar");
    expect(push).not.toHaveBeenCalled();
  });
  it.each([
    ["an unknown station", "ghost"],
    ["a deleted station", "grill"],
  ])(
    "opens nothing for %s and drops it from the address without a history entry",
    async (_, id) => {
      history.replaceState(null, "", `/prep-stations/view/stations/station/${id}`);
      const push = vi.spyOn(history, "pushState");
      const replace = vi.spyOn(history, "replaceState");
      const el = await mount(api({ load: vi.fn().mockResolvedValue(withDeletedGrill) }));
      await settleEditor(el);
      expect(stationEditor(el)).toBeNull();
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
          '[slot="row-refusal"] wt-banner',
        )?.message,
      ).toBe("This station is no longer available.");
      expect(location.pathname).toBe("/prep-stations/view/stations");
      expect(writtenPaths(replace)).toEqual(["/prep-stations/view/stations"]);
      expect(push).not.toHaveBeenCalled();
    },
  );
  it("closing the editor it opened takes the station out of the address without a history entry", async () => {
    history.replaceState(null, "", "/prep-stations/view/stations/station/bar");
    const push = vi.spyOn(history, "pushState");
    const el = await mount(api());
    await settleEditor(el);
    expect(stationEditor(el)).not.toBeNull();
    await cancelEditor(el);
    expect(location.pathname).toBe("/prep-stations/view/stations");
    expect(push).not.toHaveBeenCalled();
  });
  it("closes the editor it opened when the address loses the station, and a re-read of the same address changes nothing", async () => {
    history.replaceState(null, "", "/prep-stations/view/stations/station/bar");
    const el = await mount(api());
    await settleEditor(el);
    const opened = stationEditor(el);
    expect(opened?.station?.id).toBe("bar");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await settleEditor(el);
    expect(stationEditor(el)).toBe(opened);
    history.replaceState(null, "", "/prep-stations/view/stations");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await settle(el);
    expect(stationEditor(el)).toBeNull();
    expect(location.pathname).toBe("/prep-stations/view/stations");
  });
  it("leaves an editor opened from its row menu open when a link names another station, which leaves the address", async () => {
    history.replaceState(null, "", "/prep-stations/view/stations");
    const el = await mount(
      api({ load: vi.fn().mockResolvedValue({ ...view, stations: [...view.stations, upstairs] }) }),
    );
    await settle(el);
    q(el, '[data-test="edit-bar"]')!.click();
    await settleEditor(el);
    expect(stationEditor(el)?.station?.id).toBe("bar");
    const push = vi.spyOn(history, "pushState");
    history.replaceState(null, "", "/prep-stations/view/stations/station/upstairs");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await settleEditor(el);
    expect(stationEditor(el)?.station?.id).toBe("bar");
    expect(q(el, 'p[role="alert"]')).toBeNull();
    expect(location.pathname).toBe("/prep-stations/view/stations");
    expect(push).not.toHaveBeenCalled();
  });
  it("a link naming a station again after its editor was cancelled opens it again", async () => {
    history.replaceState(null, "", "/prep-stations/view/stations/station/bar");
    const el = await mount(api());
    await settleEditor(el);
    await cancelEditor(el);
    history.replaceState(null, "", "/prep-stations/view/stations/station/bar");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await settleEditor(el);
    expect(stationEditor(el)?.station?.id).toBe("bar");
  });
});

it("has no station hours section, editor or Today actions", async () => {
  setLocale("en");
  const el = await mount(
    api({ load: vi.fn().mockResolvedValue(withUpstairs({ open: true, why: "open" })) }),
  );
  expect(q(el, '[data-test="interim-station-hours"]')).toBeNull();
  for (const id of ["bar", "upstairs"]) expect(q(el, `[data-test="edit-hours-${id}"]`)).toBeNull();
  expect(customElements.get("station-hours-form")).toBeUndefined();
  expect(el.shadowRoot!.textContent).not.toContain("Edit hours");
  expect(stationRow(el, "upstairs").querySelector('[data-test="close-today-upstairs"]')).toBeNull();
  expect(q(el, '[data-test="station-action-modal"]')).toBeNull();
  expect(el.shadowRoot!.querySelector("station-hours-form")).toBeNull();
});

it("the row note clears when the next background read no longer carries the closure", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    setLocale("en");
    const closed = withUpstairs(
      { open: false, why: "closed_by_hand" },
      { today: "closed", nextTransition: { weekday: 6, timeOfDay: "01:00", daysAhead: 1 } },
    );
    const nextDay = withUpstairs(
      { open: true, why: "open" },
      { today: null, nextTransition: { weekday: 6, timeOfDay: "01:00", daysAhead: 1 } },
    );
    const { el } = await mountToday(closed, {
      liveData: new LiveData(),
      background: { load: vi.fn().mockResolvedValue(nextDay) } as unknown as PrepStationsApi,
    });
    const cell = () =>
      stationTable(el)!.querySelectorAll("tbody tr")[1]!.querySelectorAll("td")[0]!;
    expect(cell().textContent).toContain("Closed for today → Bar");
    expect(
      cell().querySelector('[part="station-status"]')?.querySelector("wt-button") ?? null,
    ).toBeNull();
    await vi.advanceTimersByTimeAsync(60_000);
    await settle(el);
    expect(cell().querySelector('[part="station-status"]')).toBeNull();
    expect(cell().querySelector('[data-test="schedule-upstairs"]')).toBeNull();
    expect(cell().querySelector('[data-test="close-today-upstairs"]')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  {
    locale: "en",
    heading: "Category or product",
    field: "All categories, Every zone: Bar, the default station.",
    disable: "Delete…",
  },
  {
    locale: "es",
    heading: VENUE_SERVICE_STRINGS.es["routing.row_heading"],
    field: "Todas las categorías, Todas las zonas: Bar, la estación predeterminada.",
    disable: VENUE_SERVICE_STRINGS.es["prep.delete_dialog"],
  },
])(
  "uses category and Delete wording without deleted stations ($locale)",
  async ({ locale, heading, field, disable }) => {
    await page.viewport(1280, 800);
    setLocale(locale);
    // A cell's name is read from what it draws, so the grid's tab is the one shown.
    history.replaceState(null, "", "/prep-stations/view/routing");
    const disabled = { ...upstairs, active: false };
    const el = await mount(
      api({
        load: vi.fn().mockResolvedValue({ ...view, stations: [...view.stations, disabled] }),
      }),
    );
    const grid = (await routingGrid(el))!;
    expect(grid.shadowRoot!.querySelector<HTMLTableCellElement>("thead th")!.innerText.trim()).toBe(
      heading,
    );
    expect(q(el, '[data-test="delete-bar"]')!.textContent!.trim()).toBe(disable);
    expect(q(el, '[data-test="enable-upstairs"]')).toBeNull();
    const defaultCell = gridCombo(grid, "all", "every")!;
    expect(defaultCell.shown).toBe("Bar");
    await defaultCell
      .named()
      .toHaveAccessibleName(new RegExp(containing(field).source.replaceAll(", ", " ?, ")));
  },
);

it.each([
  { locale: "en", width: 310 },
  { locale: "en", width: 390 },
  { locale: "es", width: 310 },
  { locale: "es", width: 390 },
] as const)(
  "keeps half of a $width px tab row for the tabs, with the selected tab whole ($locale)",
  async ({ locale, width }) => {
    setLocale(locale);
    const el = await mount(
      api({
        load: vi.fn().mockResolvedValue(withUpstairs({ open: true, why: "open" })),
      }),
    );
    el.parentElement!.style.width = `${width}px`;
    const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
    await tabs.updateComplete;
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const row = tabs.shadowRoot!.querySelector('[part="tab-row"]')!.getBoundingClientRect();
    const strip = tabs.shadowRoot!.querySelector("[role=tablist]")!.getBoundingClientRect();
    const selected = tabs
      .shadowRoot!.querySelector('[aria-selected="true"]')!
      .getBoundingClientRect();
    expect(tabs.querySelectorAll('[slot="actions"] wt-button')).toHaveLength(1);
    expect(strip.width).toBeGreaterThanOrEqual(row.width / 2 - 1);
    expect(selected.left).toBeGreaterThanOrEqual(strip.left - 1);
    expect(selected.right).toBeLessThanOrEqual(strip.right + 1);
  },
);

it("shows Add station on the Stations tab alone, and no action on the other tabs", async () => {
  setLocale("en");
  history.replaceState(null, "", "/prep-stations");
  const el = await mount(api());
  const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
  await tabs.updateComplete;
  for (const [key, actions] of [
    ["stations", ["new-station"]],
    ["routing", []],
    ["stations", ["new-station"]],
  ] as const) {
    tabs.shadowRoot!.querySelector<HTMLButtonElement>(`[data-key="${key}"]`)!.click();
    await settle(el);
    expect(tabs.value).toBe(key);
    expect(
      [...tabs.querySelectorAll('[slot="actions"] [data-test]')].map((a) =>
        a.getAttribute("data-test"),
      ),
      key,
    ).toEqual(actions);
  }
});

it("at 320 px in Spanish, every tab shows whole and the tab row does not overflow", async () => {
  setLocale("es");
  history.replaceState(null, "", "/prep-stations");
  const el = await mount(api());
  el.parentElement!.style.width = "320px";
  const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
  await tabs.updateComplete;
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
  const strip = tabs.shadowRoot!.querySelector<HTMLElement>("[role=tablist]")!;
  const bounds = strip.getBoundingClientRect();
  expect(tabs.value).toBe("stations");
  expect(strip.scrollWidth).toBeLessThanOrEqual(strip.clientWidth);
  expect(tabs.hasAttribute("data-overflow")).toBe(false);
  const boxes = [...strip.querySelectorAll<HTMLElement>('[role="tab"]')].map((tab) =>
    tab.getBoundingClientRect(),
  );
  expect(boxes).toHaveLength(2);
  for (const box of boxes) {
    expect(box.left).toBeGreaterThanOrEqual(bounds.left - 1);
    expect(box.right).toBeLessThanOrEqual(bounds.right + 1);
  }
  expect(q(el, '[data-test="new-station"]')!.getBoundingClientRect().left).toBeGreaterThanOrEqual(
    bounds.right - 1,
  );
});

it.each(["en", "es"] as const)(
  "at 390 px, the Stations tab shows every tab and its add button whole (%s)",
  async (locale) => {
    setLocale(locale);
    history.replaceState(null, "", "/prep-stations");
    const el = await mount(api());
    el.parentElement!.style.width = "390px";
    const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
    await tabs.updateComplete;
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const strip = tabs.shadowRoot!.querySelector<HTMLElement>("[role=tablist]")!;
    const bounds = strip.getBoundingClientRect();
    const row = tabs.shadowRoot!.querySelector('[part="tab-row"]')!.getBoundingClientRect();
    expect(tabs.value).toBe("stations");
    expect(strip.scrollWidth).toBeLessThanOrEqual(strip.clientWidth);
    expect(tabs.dataset.overflow).toBeUndefined();
    for (const tab of tabs.shadowRoot!.querySelectorAll("[role=tab]")) {
      const box = tab.getBoundingClientRect();
      expect(box.left, tab.textContent!).toBeGreaterThanOrEqual(bounds.left - 1);
      expect(box.right, tab.textContent!).toBeLessThanOrEqual(bounds.right + 1);
    }
    const add = q(el, '[data-test="new-station"]')!;
    const addBox = add.getBoundingClientRect();
    expect(addBox.left).toBeGreaterThanOrEqual(row.left - 1);
    expect(addBox.right).toBeLessThanOrEqual(row.right + 1);
    const inner = add.shadowRoot!.querySelector("button")!;
    expect(inner.scrollWidth).toBeLessThanOrEqual(inner.clientWidth);
    await expect
      .element(page.elementLocator(inner))
      .toHaveAccessibleName(VENUE_SERVICE_STRINGS[locale as "en" | "es"]["prep.add_station"]);
  },
);

it.each(["en", "es"] as const)(
  "at 320 px, the add button wraps its words instead of being cut off (%s)",
  async (locale) => {
    setLocale(locale);
    history.replaceState(null, "", "/prep-stations");
    const el = await mount(api());
    el.parentElement!.style.width = "288px";
    const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
    await tabs.updateComplete;
    const area = tabs.shadowRoot!.querySelector('[part="tab-actions"]')!;
    expect(area.scrollWidth).toBeLessThanOrEqual(area.clientWidth);
    const add = q(el, '[data-test="new-station"]')!;
    expect(add.getBoundingClientRect().right).toBeLessThanOrEqual(
      area.getBoundingClientRect().right,
    );
    const inner = add.shadowRoot!.querySelector("button")!;
    expect(inner.scrollWidth).toBeLessThanOrEqual(inner.clientWidth);
  },
);

it.each([
  { locale: "en", theme: "light", width: 390 },
  { locale: "en", theme: "dark", width: 390 },
  { locale: "es", theme: "light", width: 390 },
  { locale: "es", theme: "dark", width: 390 },
  { locale: "en", theme: "light", width: 1280 },
  { locale: "en", theme: "dark", width: 1280 },
  { locale: "es", theme: "light", width: 1280 },
  { locale: "es", theme: "dark", width: 1280 },
] as const)(
  "keeps subject tabs accessible and inside the viewport ($locale/$theme/$width)",
  async ({ locale, theme, width }) => {
    const previous = {
      width: window.innerWidth,
      height: window.innerHeight,
      bodyBackground: document.body.style.background,
      canvasBackground: document.documentElement.style.background,
    };
    try {
      await page.viewport(width, 900);
      setLocale(locale);
      history.replaceState(null, "", "/prep-stations");
      const el = await mount(
        api({
          load: vi.fn().mockResolvedValue(withUpstairs({ open: true, why: "open" })),
        }),
        theme,
      );
      const themedHost = el.parentElement!;
      themedHost.style.background = "var(--wt-color-bg)";
      const canvas = getComputedStyle(themedHost).backgroundColor;
      document.body.style.background = canvas;
      document.documentElement.style.background = canvas;
      const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
      await tabs.updateComplete;
      for (const key of ["stations", "routing"]) {
        const button = tabs.shadowRoot!.querySelector<HTMLButtonElement>(`[data-key="${key}"]`)!;
        await page.elementLocator(button).click();
        await settle(el);
        await tabs.updateComplete;
        expect(button.getAttribute("aria-selected")).toBe("true");
        expect(tabs.shadowRoot!.querySelectorAll('[role="tabpanel"]:not([hidden])')).toHaveLength(
          1,
        );
        expect(location.pathname).toBe(`/prep-stations/view/${key}`);
        expect(tabs.getBoundingClientRect().right).toBeLessThanOrEqual(width);
        expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
        await expectNoA11yViolations(el.parentElement!);
      }
    } finally {
      document.body.style.background = previous.bodyBackground;
      document.documentElement.style.background = previous.canvasBackground;
      await page.viewport(previous.width, previous.height);
    }
  },
);

async function mountToday(
  next: PrepStationsView,
  overrides: Partial<PrepStationsApi> = {},
  theme?: "light" | "dark",
) {
  history.replaceState(null, "", "/prep-stations/view/stations");
  const a = api({
    load: vi.fn().mockResolvedValue(next),
    ...overrides,
  });
  return { a, el: await mount(a, theme) };
}
it("open and default stations need no row note or closure action", async () => {
  setLocale("en");
  const { el } = await mountToday(withUpstairs({ open: true, why: "open" }));
  const rows = stationTable(el)!.querySelectorAll("tbody tr");
  for (const row of rows) {
    expect(row.querySelector("td")!.querySelector('[part="station-status"]')).toBeNull();
    expect(
      row.querySelector('[part="station-status"]')?.querySelector("wt-button") ?? null,
    ).toBeNull();
  }
});
it("the row note names the chosen destination without offering a schedule action", async () => {
  setLocale("en");
  const { el } = await mountToday(
    withUpstairs(
      { open: false, why: "closed_by_hand" },
      {
        today: "closed",
        fallbackStationId: "another-closed-station",
        closedSendsTo: "bar",
      },
    ),
  );
  const cell = stationTable(el)!.querySelectorAll("tbody tr")[1]!.querySelectorAll("td")[0]!;
  expect(cell.querySelector('[part="station-status"]')?.textContent?.trim()).toBe(
    "Closed for today → Bar",
  );
  expect(
    cell.querySelector('[part="station-status"]')?.querySelector("wt-button") ?? null,
  ).toBeNull();
  expect(q(el, '[data-test="station-action-modal"]')).toBeNull();
});
it("row notes offer no hours action for switched-off stations or an unreadable venue clock", async () => {
  setLocale("en");
  const next = withUpstairs({ open: false, why: "switched_off" });
  next.stations[1]!.active = false;
  next.routing.clockReadable = false;
  const { el } = await mountToday(next);
  const cells = [...stationTable(el)!.querySelectorAll("tbody tr")].map(
    (row) => row.querySelectorAll("td")[0]!,
  );
  expect(cells[0]!.textContent).toContain("cannot be read");
  expect(cells).toHaveLength(1);
  for (const cell of cells)
    expect(
      cell.querySelector('[part="station-status"]')?.querySelector("wt-button") ?? null,
    ).toBeNull();
});
it.each([
  ["en", "light", 390],
  ["en", "dark", 390],
  ["es", "light", 390],
  ["es", "dark", 390],
  ["en", "light", 1280],
  ["en", "dark", 1280],
  ["es", "light", 1280],
  ["es", "dark", 1280],
] as const)(
  "station row notes remain accessible in %s %s at %ipx",
  async (locale, theme, width) => {
    const previous = {
      width: window.innerWidth,
      height: window.innerHeight,
      body: document.body.style.background,
      canvas: document.documentElement.style.background,
    };
    try {
      await page.viewport(width, 900);
      expect(window.innerWidth).toBe(width);
      setLocale(locale);
      history.replaceState(null, "", "/prep-stations");
      const next = withUpstairs(
        { open: true, why: "open" },
        {
          hours: [{ weekday: 1, opensAt: "12:00", closesAt: "01:00" }],
          nextTransition: { weekday: 2, timeOfDay: "01:00", daysAhead: 1 },
        },
      );
      const closed = { ...upstairs, id: "closed", name: "Kitchen", displayOrder: 3 };
      next.stations.push(closed);
      next.routing.stationTimes.push({
        ...next.routing.stationTimes[1]!,
        stationId: "closed",
        status: { open: false, why: "closed_by_hand" },
        today: "closed",
      });
      const { el } = await mountToday(next, {}, theme);
      const host = el.parentElement!;
      host.style.background = "var(--wt-color-bg)";
      const canvas = getComputedStyle(host).backgroundColor;
      document.body.style.background = canvas;
      document.documentElement.style.background = canvas;
      const summary = stationTable(el)!;
      expect(summary.querySelector('[data-test="close-today-upstairs"]')).toBeNull();
      expect(summary.querySelector('[data-test="schedule-closed"]')).toBeNull();
      expect(stationRow(el, "upstairs").querySelector('[part="station-status"]')).toBeNull();
      expect(summary.textContent).toContain(
        locale === "en" ? "Closed for today → Bar" : "Cerrada por hoy → Bar",
      );
      expect(el.getBoundingClientRect().right).toBeLessThanOrEqual(width);
      await expectNoA11yViolations(host);
      await page.screenshot({
        path: `__screenshots__/a8-stations-${locale}-${theme}-${width}.png`,
      });
      const rest = await openStationRest(el);
      expect(rest.label).toBe(
        locale === "en"
          ? "Also list the order's dishes from other stations"
          : VENUE_SERVICE_STRINGS.es["prep.shows_rest_of_order"],
      );
      await expectNoA11yViolations(host);
      rest.scrollIntoView({ block: "nearest", inline: "end" });
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      expect(rest.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
      expect(rest.getBoundingClientRect().right).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: `__screenshots__/a8-station-editor-${locale}-${theme}-${width}.png`,
      });
    } finally {
      document.body.style.background = previous.body;
      document.documentElement.style.background = previous.canvas;
      await page.viewport(previous.width, previous.height);
    }
  },
);

it.each([
  ["en", true, 1, ""],
  ["es", true, 1, ""],
  ["en", false, 0, "Closed for today → Bar"],
  ["es", false, 0, "Cerrada por hoy → Bar"],
  ["en", false, 3, "Closed for today → Bar"],
  ["es", false, 3, "Cerrada por hoy → Bar"],
] as const)(
  "row notes show closure without a scheduled transition in %s (open=%s, days=%i)",
  async (locale, open, daysAhead, expected) => {
    setLocale(locale);
    const { el } = await mountToday(
      withUpstairs(open ? { open: true, why: "open" } : { open: false, why: "closed_by_hand" }, {
        nextTransition: {
          weekday: daysAhead === 3 ? 1 : open ? 6 : 5,
          timeOfDay: open ? "01:00" : "12:00",
          daysAhead,
        },
      }),
    );
    const cell = stationTable(el)!.querySelectorAll("tbody tr")[1]!.querySelectorAll("td")[0]!;
    expect(cell.querySelector('[part="station-status"]')?.textContent?.trim() ?? "").toBe(expected);
    expect(
      cell.querySelector(`[data-test="${open ? "close" : "open"}-today-upstairs"]`),
    ).toBeNull();
  },
);

it("row notes refresh a closure and reopening without a database event", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    setLocale("en");
    const before = withUpstairs(
      { open: false, why: "closed_by_hand" },
      {
        hours: [{ weekday: 5, opensAt: "12:00", closesAt: "01:00" }],
        nextTransition: { weekday: 5, timeOfDay: "12:00", daysAhead: 0 },
      },
    );
    const after = withUpstairs(
      { open: true, why: "open" },
      {
        hours: [{ weekday: 5, opensAt: "12:00", closesAt: "01:00" }],
        nextTransition: { weekday: 6, timeOfDay: "01:00", daysAhead: 1 },
      },
    );
    const { el } = await mountToday(before, {
      liveData: new LiveData(),
      background: { load: vi.fn().mockResolvedValue(after) } as unknown as PrepStationsApi,
    });
    expect(stationTable(el)!.querySelector('[data-test="open-today-upstairs"]')).toBeNull();
    expect(stationTable(el)!.textContent).toContain("Closed for today → Bar");
    await vi.advanceTimersByTimeAsync(60_000);
    await settle(el);
    const cell = stationTable(el)!.querySelectorAll("tbody tr")[1]!.querySelectorAll("td")[0]!;
    expect(cell.querySelector('[part="station-status"]')).toBeNull();
    expect(cell.querySelector('[data-test="close-today-upstairs"]')).toBeNull();
    expect(cell.querySelector('[data-test="open-today-upstairs"]')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  ["en", "Edit", "Delete…"],
  ["es", VENUE_SERVICE_STRINGS.es["venue.edit"], VENUE_SERVICE_STRINGS.es["prep.delete_dialog"]],
])(
  "Stations row menus identify their row and use permanent Delete wording in %s",
  async (locale, edit, deleteLabel) => {
    setLocale(locale as "en" | "es");
    const next = withUpstairs({ open: true, why: "open" });
    next.stations.push({ ...upstairs, id: "retired", name: "Retired", active: false });
    const { el } = await mountToday(next);
    const summary = stationTable(el)!;
    const menu = summary.querySelector('wt-row-actions[data-test="station-menu-upstairs"]');
    expect(menu).not.toBeNull();
    expect(menu!.getAttribute("label")).toContain("Upstairs bar");
    expect(menu!.querySelector('[data-test="edit-upstairs"]')!.textContent).toContain(edit);
    expect(menu!.querySelector('[data-test="delete-upstairs"]')!.textContent?.trim()).toBe(
      deleteLabel,
    );
    expect(menu!.querySelector('[data-test="make-default-upstairs"]')).toBeNull();
    expect(summary.querySelector('[data-test="make-default-bar"]')).toBeNull();
    expect(summary.querySelector('[data-test="enable-retired"]')).toBeNull();
    expect(summary.querySelector('[data-test="disable-retired"]')).toBeNull();
    expect(summary.querySelector('[data-test="make-default-retired"]')).toBeNull();
  },
);
it("renames from Stations without submitting timing settings and closes before a failed refresh", async () => {
  const next = withUpstairs({ open: true, why: "open" });
  const load = vi.fn().mockResolvedValueOnce(next).mockRejectedValue({ code: "connection.failed" });
  const { el, a } = await mountToday(next, { load });
  const action = stationTable(el)!.querySelector<HTMLElement>('[data-test="edit-upstairs"]');
  expect(action).not.toBeNull();
  action!.click();
  await settle(el);
  const name = q(el, 'wt-input[name="stationName"]') as WtInput;
  expect(name).not.toBeNull();
  name.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Cold kitchen" } }));
  await settle(el);
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(a.updateStation).toHaveBeenCalledWith("upstairs", { name: "Cold kitchen" });
  expect(q(el, '[data-test="station-editor"]')).toBeNull();
  expect(q(el, '[role="alert"]')!.textContent).toContain(readStateCopy("en").unreachable);
});
it("keeps a refused station name editable, marks duplicates and validates a corrected blank locally", async () => {
  const { el, a } = await mountToday(withUpstairs({ open: true, why: "open" }), {
    updateStation: vi
      .fn()
      .mockRejectedValueOnce({ code: "station.name_taken" })
      .mockResolvedValue(undefined),
  });
  const action = stationTable(el)!.querySelector<HTMLElement>('[data-test="edit-upstairs"]');
  expect(action).not.toBeNull();
  action!.click();
  await settle(el);
  await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Renamed upstairs");
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(q(el, '[data-test="station-editor"]')).not.toBeNull();
  expect((q(el, 'wt-input[name="stationName"]') as WtInput).error).toContain("already");
  expect(q(el, '[data-test="save-station-edit"]')!.hasAttribute("disabled")).toBe(false);
  const name = q(el, 'wt-input[name="stationName"]')!;
  name.dispatchEvent(new CustomEvent("wt-change", { detail: { value: " " } }));
  await settle(el);
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(a.updateStation).toHaveBeenCalledTimes(1);
  expect(q(el, '[data-test="save-station-edit"]')!.hasAttribute("disabled")).toBe(true);
  name.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "New name" } }));
  await settle(el);
  name
    .shadowRoot!.querySelector("input")!
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
  await settle(el);
  expect(a.updateStation).toHaveBeenLastCalledWith("upstairs", { name: "New name" });
  expect(q(el, '[data-test="station-editor"]')).toBeNull();
});
it("Stations row actions reuse permanent Delete writes", async () => {
  const next = withUpstairs({ open: true, why: "open" });
  const { el, a } = await mountToday(next);
  stationTable(el)!.querySelector<HTMLElement>('[data-test="delete-upstairs"]')!.click();
  await settle(el);
  expect(a.deleteStation).not.toHaveBeenCalled();
  q(el, '[data-test="delete-confirm"]')!.click();
  await settle(el);
  expect(a.deleteStation).toHaveBeenCalledExactlyOnceWith("upstairs");
  next.stations[1]!.active = false;
  await (el as unknown as { requestUpdate(): void }).requestUpdate();
  await settle(el);
  expect(stationTable(el)!.querySelector('[data-test="enable-upstairs"]')).toBeNull();
});

it("keeps a general rename refusal below the field and permits retry", async () => {
  const { el, a } = await mountToday(withUpstairs({ open: true, why: "open" }), {
    updateStation: vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue(undefined),
  });
  stationTable(el)!.querySelector<HTMLElement>('[data-test="edit-upstairs"]')!.click();
  await settle(el);
  await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Renamed upstairs");
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect((q(el, 'wt-input[name="stationName"]') as WtInput).error).toBe("");
  expect(
    (q(el, '[data-test="station-editor"] wt-form-actions') as HTMLElement & { error: string })
      .error,
  ).toContain("could not be saved");
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(a.updateStation).toHaveBeenCalledTimes(2);
  expect(q(el, '[data-test="station-editor"]')).toBeNull();
});

it.each([
  ["en", "light", 390],
  ["en", "dark", 390],
  ["es", "light", 390],
  ["es", "dark", 390],
  ["en", "light", 1280],
  ["en", "dark", 1280],
  ["es", "light", 1280],
  ["es", "dark", 1280],
] as const)(
  "Stations menus and the station editor remain accessible in %s %s at %ipx",
  async (locale, theme, width) => {
    const previous = {
      width: window.innerWidth,
      height: window.innerHeight,
      body: document.body.style.background,
      canvas: document.documentElement.style.background,
    };
    try {
      await page.viewport(width, 900);
      setLocale(locale);
      history.replaceState(null, "", "/prep-stations");
      const next = withUpstairs({ open: true, why: "open" });
      next.stations.push({ ...upstairs, id: "retired", name: "Retired", active: false });
      next.routing.stations.push({ id: "retired", name: "Retired", active: false, colour: "red" });
      const { el } = await mountToday(next, {}, theme);
      expect(window.innerWidth).toBe(width);
      const host = el.parentElement!;
      host.style.background = "var(--wt-color-bg)";
      document.body.style.background = getComputedStyle(host).backgroundColor;
      document.documentElement.style.background = getComputedStyle(host).backgroundColor;
      const menu = stationTable(el)!.querySelector(
        'wt-row-actions[data-test="station-menu-upstairs"]',
      )!;
      await page.elementLocator(menu.shadowRoot!.querySelector("button")!).click();
      await settle(el);
      await expectNoA11yViolations(host);
      await page.screenshot({
        path: `__screenshots__/look/station-actions-${locale}-${theme}-${width}-menu.png`,
      });
      const edit = menu.querySelector<HTMLElement>('[data-test="edit-upstairs"]')!;
      await page.elementLocator(edit).click();
      await settle(el);
      expect(menu.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
      expect(
        q(el, '[data-test="station-editor"]')!.getBoundingClientRect().right,
      ).toBeLessThanOrEqual(width);
      await expectNoA11yViolations(host);
      await page.screenshot({
        path: `__screenshots__/look/station-actions-${locale}-${theme}-${width}-edit.png`,
      });
      q(el, '[data-test="station-editor"]')!
        .querySelector<HTMLElement>('wt-button[slot="cancel"]')!
        .click();
      await settle(el);
      expect(
        stationTable(el)!.querySelector('wt-row-actions[data-test="station-menu-retired"]'),
      ).toBeNull();
      await expectNoA11yViolations(host);
    } finally {
      document.body.style.background = previous.body;
      document.documentElement.style.background = previous.canvas;
      await page.viewport(previous.width, previous.height);
    }
  },
);

const slot = (id: string, name: string, available = true) => ({
  id,
  name,
  available,
  switchedOff: false,
});
const stationScreen = (
  stations: ReturnType<typeof slot>[],
  kind: "station" | "pass" | "pass_monitor" = "station",
) => ({
  kind,
  available: true,
  everyStation: false,
  everyZone: true,
  showNonPassStations: true,
  stations,
  zones: null,
});
const ticketView: PrepStationsView = {
  ...view,
  stations: [...view.stations, upstairs],
  printers: [
    { id: "old", name: "Old printer", active: true, paperWidth: "80mm" },
    { id: "next", name: "Next printer", active: true, paperWidth: "80mm" },
    { id: "watcher", name: "Pass printer", active: true, paperWidth: "80mm" },
    { id: "disabled", name: "Disabled printer", active: false, paperWidth: "80mm" },
  ],
  stationPrinters: [{ stationId: "bar", printerId: "old" }],
  devices: [
    {
      id: "current",
      label: "Bar screen",
      kitchenScreens: [stationScreen([slot("bar", "Bar")])],
      kind: "kds_station",
      active: true,
    },
    {
      id: "elsewhere",
      label: "Other screen",
      kitchenScreens: [stationScreen([slot("upstairs", "Upstairs bar")])],
      kind: "kds_station",
      active: true,
    },
    {
      id: "off",
      label: "Disabled screen",
      kitchenScreens: [stationScreen([slot("bar", "Bar")])],
      kind: "kds_station",
      active: false,
    },
  ],
};
async function mountStations(overrides: Partial<PrepStationsApi> = {}) {
  history.replaceState(null, "", "/prep-stations/view/stations");
  const a = api({
    load: vi.fn().mockResolvedValue(ticketView),
    updateStation: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  });
  const el = await mount(a);
  await settle(el);
  return { el, a };
}
const stationEditor = (el: PrepStationsScreen) =>
  el.shadowRoot!.querySelector("prep-station-editor");
const editorQ = <T extends HTMLElement = HTMLElement>(el: PrepStationsScreen, selector: string) =>
  stationEditor(el)?.shadowRoot?.querySelector<T>(selector) ?? null;
async function settleEditor(el: PrepStationsScreen) {
  await settle(el);
  await stationEditor(el)?.updateComplete;
}
const printersOf = (el: PrepStationsScreen) =>
  editorQ<WtCombobox>(el, 'wt-combobox[name="printerIds"]');
async function openPrinters(el: PrepStationsScreen, stationId = "bar") {
  q(el, `[data-test="edit-${stationId}"]`)!.click();
  await vi.waitFor(() =>
    expect(printersOf(el), "the station editor offers the station's printers").not.toBeNull(),
  );
  await settleEditor(el);
  const combo = printersOf(el);
  await combo!.updateComplete;
  return combo!;
}
async function pickPrinters(el: PrepStationsScreen, values: string[]) {
  printersOf(el)!.dispatchEvent(new CustomEvent("wt-change", { detail: { values } }));
  await settleEditor(el);
}
const editorSave = (el: PrepStationsScreen) =>
  editorQ<HTMLElement & { disabled: boolean }>(el, '[data-test="save-station-edit"]')!;
const editorMessage = (el: PrepStationsScreen) =>
  editorQ<HTMLElement & { error: string }>(el, "wt-form-actions")!.error;
async function cancelEditor(el: PrepStationsScreen) {
  const closed = editorClosed(el);
  editorQ(el, '[data-test="cancel-station-edit"]')!.click();
  await closed;
  await vi.waitFor(() => expect(stationEditor(el)).toBeNull());
  // Cancel's history.back lands later; until it does, the address still names the station
  // and Edit opens nothing.
  await vi.waitFor(() => expect(location.pathname).not.toContain("/station/"));
  await settle(el);
}

it("Stations names each station's printers and links the devices that show it", async () => {
  const { el } = await mountStations();
  const printed = q(el, '[data-test="printed-on-bar"]')!;
  expect(printed.textContent).toContain("Old printer");
  const bar = q(el, '[data-test="screens-bar"]')!;
  expect(bar.textContent).toContain("Bar screen");
  expect(bar.textContent).not.toContain("Other screen");
  expect(bar.textContent).not.toContain("Disabled screen");
  expect(bar.querySelector("a")!.getAttribute("href")).toBe("/devices/device/current");
  expect(printed.querySelector("wt-combobox, button")).toBeNull();
  expect(bar.querySelector("wt-combobox")).toBeNull();
});

it.each(["light", "dark"] as const)(
  "paints the Devices link in the link token (%s)",
  async (theme) => {
    history.replaceState(null, "", "/prep-stations/view/stations");
    const el = await mount(api({ load: vi.fn().mockResolvedValue(ticketView) }), theme);
    await settle(el);
    const probe = document.createElement("span");
    probe.style.color = "var(--wt-color-primary-text)";
    el.parentElement!.append(probe);
    const token = getComputedStyle(probe).color;
    const devices = q(el, '[data-test="screens-bar"] a[href="/devices/device/current"]')!;
    expect(getComputedStyle(devices).color).toBe(token);
  },
);

it.each(["en", "es"])(
  "Stations links each active device once, using its name only (%s)",
  async (locale) => {
    const server = structuredClone(ticketView);
    server.devices.push(
      {
        id: "pass",
        label: "Pass",
        kind: "kds_station",
        active: true,
        kitchenScreens: [
          stationScreen([slot("bar", "Bar"), slot("upstairs", "Upstairs bar")], "pass"),
          stationScreen([slot("bar", "Bar")]),
        ],
      },
      {
        id: "till-grill",
        label: "Till 2",
        kind: "pos",
        active: true,
        kitchenScreens: [stationScreen([slot("bar", "Bar")])],
      },
      { id: "till-none", label: "Till 1", kind: "pos", active: true, kitchenScreens: [] },
      {
        id: "expo",
        label: "Expo",
        kind: "kds_station",
        active: true,
        kitchenScreens: [
          stationScreen(
            [slot("bar", "Bar", false), slot("upstairs", "Upstairs bar")],
            "pass_monitor",
          ),
        ],
      },
    );
    setLocale(locale);
    const { el } = await mountStations({ load: vi.fn().mockResolvedValue(server) });
    const names = (id: string) =>
      [...q(el, `[data-test="screens-${id}"]`)!.querySelectorAll("[data-test=screen-device]")].map(
        (device) => device.textContent!.trim(),
      );
    expect(names("bar")).toEqual(["Bar screen", "Pass", "Till 2"]);
    expect(names("upstairs")).toEqual(["Other screen", "Pass", "Expo"]);
    expect(
      [...q(el, '[data-test="screens-bar"]')!.querySelectorAll("a")].map((link) =>
        link.getAttribute("href"),
      ),
    ).toEqual(["/devices/device/current", "/devices/device/pass", "/devices/device/till-grill"]);
  },
);

it("separates a station's device links with commas in its phone row, and a link opens its device", async () => {
  await page.viewport(390, 844);
  const server = structuredClone(ticketView);
  server.devices.push({
    id: "pass",
    label: "Pass",
    kind: "kds_station",
    active: true,
    kitchenScreens: [stationScreen([slot("bar", "Bar")])],
  });
  const { el } = await mountStations({ load: vi.fn().mockResolvedValue(server) });
  const screens = () =>
    stationTable(el)!.querySelector('[part="phone-row"] [data-test="screens-bar"]');
  await expect.poll(() => screens()?.textContent).toBe("Bar screen, Pass");
  const opened: (string | null)[] = [];
  el.addEventListener("click", (event) => {
    event.preventDefault();
    opened.push((event.composedPath()[0] as Element).getAttribute("href"));
  });
  await userEvent.click(screens()!.querySelectorAll("a")[1]!);
  await settle(el);
  expect(opened).toEqual(["/devices/device/pass"]);
  expect(el.shadowRoot!.querySelector("prep-station-editor")).toBeNull();
});

it("the station editor offers printers as a multi-select, explains unavailable choices and saves once", async () => {
  const { el, a } = await mountStations();
  const combo = await openPrinters(el);
  expect(combo.multiple).toBe(true);
  expect(combo.values).toEqual(["old"]);
  const watcherPrinter = combo.options.find((o) => o.value === "watcher")!;
  expect(watcherPrinter.disabled).toBeUndefined();
  expect(watcherPrinter.description).toBeUndefined();
  expect(watcherPrinter.trailing).toBe("80 mm");
  expect(combo.options.map((o) => [o.value, !!o.disabled])).toEqual([
    ["old", false],
    ["next", false],
    ["watcher", false],
  ]);
  await pickPrinters(el, ["old", "next"]);
  expect(a.updateStation).not.toHaveBeenCalled();
  editorSave(el).click();
  await vi.waitFor(() =>
    expect(a.updateStation).toHaveBeenCalledExactlyOnceWith("bar", { printerIds: ["old", "next"] }),
  );
  await vi.waitFor(() => expect(printersOf(el)).toBeNull());
});

it("the station editor cancels a pending printer selection without submitting it", async () => {
  const { el, a } = await mountStations();
  await openPrinters(el);
  await pickPrinters(el, ["next"]);
  await cancelEditor(el);
  expect(a.updateStation).not.toHaveBeenCalled();
  expect(q(el, '[data-test="printed-on-bar"]')!.textContent).toContain("Old printer");
  expect((await openPrinters(el)).values).toEqual(["old"]);
});

it("the station editor retains a refused printer set beside its field and allows correction and retry", async () => {
  const save = vi
    .fn()
    .mockRejectedValueOnce({ code: "printer.not_found" })
    .mockResolvedValue(undefined);
  const { el } = await mountStations({ updateStation: save });
  await openPrinters(el);
  await pickPrinters(el, ["next"]);
  editorSave(el).click();
  await vi.waitFor(() =>
    expect(printersOf(el)!.error).toBe("One or more selected printers cannot be assigned."),
  );
  expect(printersOf(el)!.values).toEqual(["next"]);
  expect(editorSave(el).disabled).toBe(false);
  editorSave(el).click();
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(printersOf(el)).toBeNull());
});

it("the station editor closes after the write succeeds even if its following refresh fails", async () => {
  const load = vi.fn().mockResolvedValueOnce(ticketView).mockRejectedValue(new Error("offline"));
  const { el } = await mountStations({ load });
  await openPrinters(el);
  await pickPrinters(el, ["next"]);
  editorSave(el).click();
  await vi.waitFor(() =>
    expect(q(el, "[data-first-read-failed]")?.textContent).toContain(
      "Prep stations could not be loaded.",
    ),
  );
  expect(printersOf(el)).toBeNull();
  expect(el.shadowRoot!.textContent).not.toContain("The change could not be saved.");
});

it("the station editor lets a retained disabled printer be removed, then refuses to offer it again", async () => {
  const retained = {
    ...ticketView,
    stationPrinters: [{ stationId: "bar", printerId: "disabled" }],
  };
  const { el, a } = await mountStations({ load: vi.fn().mockResolvedValue(retained) });
  const combo = await openPrinters(el);
  expect(combo.options.find((o) => o.value === "disabled")).toEqual({
    value: "disabled",
    label: "Disabled printer",
    trailing: "80 mm · switched off",
  });
  combo.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!.click();
  await combo.updateComplete;
  const choice = [...combo.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (option) => option.textContent?.includes("Disabled printer"),
  )!;
  choice.click();
  await settleEditor(el);
  expect(combo.values).toEqual([]);
  expect(combo.options.find((o) => o.value === "disabled")).toBeUndefined();
  editorSave(el).click();
  await vi.waitFor(() =>
    expect(a.updateStation).toHaveBeenCalledExactlyOnceWith("bar", { printerIds: [] }),
  );
});

it("the station editor keeps a failed printer selection editable while reporting a general refusal", async () => {
  const { el } = await mountStations({
    updateStation: vi.fn().mockRejectedValue({ code: "connection.failed" }),
  });
  await openPrinters(el);
  await pickPrinters(el, ["next"]);
  editorSave(el).click();
  await vi.waitFor(() => expect(editorMessage(el)).toBe("The change could not be saved."));
  expect(printersOf(el)!.error).toBe("");
  expect(printersOf(el)!.values).toEqual(["next"]);
  expect(editorSave(el).disabled).toBe(false);
});

it("the station editor preserves an open printer draft when mappings refresh live", async () => {
  const liveData = new LiveData();
  const load = vi
    .fn()
    .mockResolvedValueOnce(ticketView)
    .mockResolvedValue({ ...ticketView, stationPrinters: [] });
  const { el, a } = await mountStations({ liveData, load });
  await openPrinters(el);
  await pickPrinters(el, ["old", "next"]);
  liveData.invalidate([{ type: "kitchen_stations", id: "bar" }]);
  await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  await settleEditor(el);
  const retained = printersOf(el);
  expect(retained, "mapping refresh retains the editable selection").not.toBeNull();
  expect(retained!.values).toEqual(["old", "next"]);
  editorSave(el).click();
  await vi.waitFor(() =>
    expect(a.updateStation).toHaveBeenCalledExactlyOnceWith("bar", { printerIds: ["old", "next"] }),
  );
});

it.each([
  ["en", "light", 390],
  ["en", "dark", 390],
  ["es", "light", 390],
  ["es", "dark", 390],
  ["en", "light", 1280],
  ["en", "dark", 1280],
  ["es", "light", 1280],
  ["es", "dark", 1280],
] as const)(
  "the station editor's printer picker and refusal are accessible in %s %s at %ipx",
  async (locale, theme, width) => {
    const previous = {
      width: window.innerWidth,
      height: window.innerHeight,
      body: document.body.style.background,
      canvas: document.documentElement.style.background,
    };
    try {
      await page.viewport(width, 900);
      setLocale(locale);
      const save = vi.fn().mockRejectedValue({ code: "printer.not_found" });
      const { el } = await mountStations({ updateStation: save });
      const host = el.parentElement!;
      host.setAttribute("data-theme", theme);
      host.style.background = "var(--wt-color-bg)";
      document.body.style.background = getComputedStyle(host).backgroundColor;
      document.documentElement.style.background = getComputedStyle(host).backgroundColor;
      await expectNoA11yViolations(host);
      const combo = await openPrinters(el);
      await page.elementLocator(combo.shadowRoot!.querySelector(".trigger")!).click();
      await combo.updateComplete;
      const list = combo.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
      expect(list.matches(":popover-open")).toBe(true);
      expect(list.getBoundingClientRect().right).toBeLessThanOrEqual(width);
      await expectNoA11yViolations(host);
      await page.elementLocator(combo.shadowRoot!.querySelector(".trigger")!).click();
      await pickPrinters(el, ["next"]);
      editorSave(el).click();
      await vi.waitFor(() => expect(combo.error).not.toBe(""));
      expect(combo.getBoundingClientRect().right).toBeLessThanOrEqual(width);
      await expectNoA11yViolations(host);
    } finally {
      document.body.style.background = previous.body;
      document.documentElement.style.background = previous.canvas;
      await page.viewport(previous.width, previous.height);
    }
  },
);

it.each([
  ["en", "No results"],
  ["es", VENUE_SERVICE_STRINGS.es["venue.combobox_no_results"]],
])(
  "the station editor names its chosen printers and localises an empty search in %s",
  async (locale, empty) => {
    setLocale(locale!);
    const { el } = await mountStations();
    const combo = await openPrinters(el);
    await pickPrinters(el, ["old", "next"]);
    await combo.updateComplete;
    expect(combo.shadowRoot!.querySelector('.trigger [part="value"]')!.textContent?.trim()).toBe(
      "Next printer, Old printer",
    );
    combo.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!.click();
    await combo.updateComplete;
    const search = combo.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
    search.value = "missing printer";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    await combo.updateComplete;
    expect(combo.shadowRoot!.querySelector(".empty")!.textContent).toContain(empty);
  },
);

it("the station editor retains printer memberships independently for each station", async () => {
  setLocale("en");
  const { el, a } = await mountStations();
  expect(q(el, '[data-test="printed-on-bar"]')!.textContent).toContain("Old printer");
  expect(q(el, '[data-test="printed-on-upstairs"]')!.textContent?.trim()).toBe("No printer");
  for (const [stationId, ids, name] of [
    ["bar", ["old"], "Bar"],
    ["upstairs", [], "Upstairs bar"],
  ] as const) {
    const combo = await openPrinters(el, stationId);
    expect(editorQ<WtInput>(el, 'wt-input[name="stationName"]')!.value).toBe(name);
    expect(combo.values).toEqual(ids);
    expect(combo.getAttribute("name")).toBe("printerIds");
    expect(combo.label).toBe("Ticket printers");
    combo.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!.click();
    await combo.updateComplete;
    expect(combo.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!.name).toBe("printerIds");
    const options = [...combo.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')];
    const old = options.find((o) => o.textContent?.includes("Old printer"))!;
    const next = options.find((o) => o.textContent?.includes("Next printer"))!;
    expect(old.getAttribute("aria-selected")).toBe(stationId === "bar" ? "true" : "false");
    expect(next.getAttribute("aria-selected")).toBe("false");
    combo.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!.click();
    await cancelEditor(el);
    await expect.poll(() => location.pathname).toBe("/prep-stations/view/stations");
  }
  expect(a.updateStation).not.toHaveBeenCalled();
});

it.each([true, false])(
  "the station editor persists a printer membership change and Stations shows the stored set (attach=%s)",
  async (attach) => {
    setLocale("en");
    let stored = [...ticketView.stationPrinters];
    const load = vi.fn(async () => ({ ...ticketView, stationPrinters: stored }));
    const save = vi.fn(async (stationId: string, body: { printerIds?: string[] }) => {
      stored = [
        ...stored.filter((row) => row.stationId !== stationId),
        ...(body.printerIds ?? []).map((printerId) => ({ stationId, printerId })),
      ];
    });
    const { el } = await mountStations({ load, updateStation: save });
    await openPrinters(el);
    await pickPrinters(el, attach ? ["old", "next"] : []);
    editorSave(el).click();
    await vi.waitFor(() =>
      expect(save).toHaveBeenCalledExactlyOnceWith("bar", {
        printerIds: attach ? ["old", "next"] : [],
      }),
    );
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    await settle(el);
    expect(q(el, '[data-test="printed-on-bar"]')!.textContent?.trim()).toBe(
      attach ? "Old printer, Next printer" : "No printer",
    );
    expect((await openPrinters(el)).values).toEqual(attach ? ["old", "next"] : []);
  },
);

it("a missing station closes its printer editor without changing the saved membership", async () => {
  setLocale("en");
  const { el, a } = await mountStations({
    updateStation: vi.fn().mockRejectedValue({ code: "station.not_found" }),
  });
  await openPrinters(el);
  await pickPrinters(el, ["next"]);
  editorSave(el).click();
  await vi.waitFor(() => expect(stationEditor(el)).toBeNull());
  expect(stationBanner(el)?.message).toBe("This station is no longer available.");
  expect(el.shadowRoot!.textContent).not.toContain("station.not_found");
  expect(a.updateStation).toHaveBeenCalledExactlyOnceWith("bar", { printerIds: ["next"] });
  await vi.waitFor(() => expect(a.load).toHaveBeenCalledTimes(2));
  await settle(el);
  expect(q(el, '[data-test="printed-on-bar"]')!.textContent?.trim()).toBe("Old printer");
});

it.each([
  ["en", "No prep stations yet"],
  ["es", VENUE_SERVICE_STRINGS.es["prep.stations_empty"]],
] as const)(
  "Stations shows its localised empty state and no printer read-out with no stations (%s)",
  async (locale, message) => {
    setLocale(locale);
    const { el, a } = await mountStations({
      load: vi.fn().mockResolvedValue({ ...ticketView, stations: [], stationPrinters: [] }),
    });
    expect(stationTable(el)!.textContent).toContain(message);
    expect(q(el, '[data-test^="printed-on-"]')).toBeNull();
    expect(stationTable(el)!.querySelector('[data-test^="edit-"]')).toBeNull();
    expect(a.updateStation).not.toHaveBeenCalled();
  },
);

it.each(["en", "es"] as const)(
  "a manager's Stations table reads Printed on and Shown on (%s)",
  async (locale) => {
    setLocale(locale);
    const manager = await mountStations();
    expect(stationHeadings(manager.el)).toEqual(
      locale === "en"
        ? ["Name", "Tickets printed on", "Shown on", "Held at the pass", "Actions"]
        : [
            VENUE_SERVICE_STRINGS.es["prep.name"],
            VENUE_SERVICE_STRINGS.es["prep.printed_on"],
            VENUE_SERVICE_STRINGS.es["prep.shown_on"],
            VENUE_SERVICE_STRINGS.es["prep.waits_for_pass"],
            VENUE_SERVICE_STRINGS.es["prep.actions"],
          ],
    );
    expect(q(manager.el, '[data-test="printed-on-bar"]')!.textContent?.trim()).toBe("Old printer");
    expect(q(manager.el, '[data-test="printed-on-upstairs"]')!.textContent?.trim()).toBe(
      locale === "en" ? "No printer" : VENUE_SERVICE_STRINGS.es["prep.no_printer"],
    );
    expect(q(manager.el, '[data-test="screens-bar"]')!.textContent).toContain("Bar screen");
    expect(q(manager.el, '[data-test="screens-upstairs"]')!.textContent).toContain("Other screen");
  },
);

it("an old Watchers address opens Stations and rewrites the address", async () => {
  history.replaceState(null, "", "/prep-stations/view/watchers");
  const el = await mount(api({ load: vi.fn().mockResolvedValue(ticketView) }));
  await settle(el);
  const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
  await tabs.updateComplete;
  expect(tabs.value).toBe("stations");
  expect(location.pathname).toBe("/prep-stations/view/stations");
  expect(tabs.shadowRoot!.querySelector('[data-key="watchers"]')).toBeNull();
  expect(el.shadowRoot!.querySelector('[slot="watchers"]')).toBeNull();
  expect(q(el, '[data-test="printed-on-bar"]')!.textContent).toContain("Old printer");
});

it("an old Tickets address opens Stations and rewrites the address", async () => {
  history.replaceState(null, "", "/prep-stations/view/tickets");
  const el = await mount(api({ load: vi.fn().mockResolvedValue(ticketView) }));
  await settle(el);
  const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
  await tabs.updateComplete;
  expect(tabs.value).toBe("stations");
  expect(location.pathname).toBe("/prep-stations/view/stations");
  expect(tabs.shadowRoot!.querySelector('[data-key="tickets"]')).toBeNull();
  expect(el.shadowRoot!.querySelector('[slot="tickets"]')).toBeNull();
  expect(el.shadowRoot!.querySelector('[data-test="tickets-table"]')).toBeNull();
  expect(q(el, '[data-test="printed-on-bar"]')!.textContent).toContain("Old printer");
});

it("preserves an unknown printer id on the Stations table", async () => {
  const server = structuredClone(ticketView);
  server.stationPrinters = [{ stationId: "bar", printerId: "missing-station-printer" }];
  const stations = await mountStations({ load: vi.fn().mockResolvedValue(server) });
  expect(q(stations.el, '[data-test="printed-on-bar"]')!.textContent).toContain(
    "missing-station-printer",
  );
});

it("Stations orders tied station positions by name and omits deleted stations", async () => {
  const server = structuredClone(ticketView);
  server.stations = [
    { ...upstairs, id: "zulu", name: "Zulu" },
    { ...upstairs, id: "disabled", name: "A disabled", active: false },
    { ...view.stations[0]!, name: "Alpha" },
  ];
  history.replaceState(null, "", "/prep-stations/view/stations");
  const el = await mount(api({ load: vi.fn().mockResolvedValue(server) }));
  await settle(el);
  const table = el
    .shadowRoot!.querySelector("prep-station-table")!
    .shadowRoot!.querySelector("wt-data-table")!;
  await (table as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete;
  const rows = [...table.shadowRoot!.querySelectorAll("tbody tr")];
  expect(rows[0]!.textContent).toContain("Alpha");
  expect(rows[1]!.textContent).toContain("Zulu");
  expect(rows).toHaveLength(2);
  expect(table.shadowRoot!.textContent).not.toContain("A disabled");
});

describe("Routing grid", () => {
  const drinksTerrace = { row: { kind: "category", categoryId: "drinks" }, zoneId: "terrace" };
  const kitchenTarget = { kind: "station", stationId: "kitchen" };
  const breadMove = {
    productId: "bread",
    productName: "Bread",
    zoneId: "terrace",
    zoneName: "Terrace",
    from: { kind: "station", stationId: "bar" },
    to: { kind: "station", stationId: "kitchen" },
  };
  /** Drinks go to the Bar everywhere; Kitchen is a second active station. */
  function gridView(): PrepStationsView {
    return {
      ...view,
      stations: [
        ...view.stations,
        {
          ...view.stations[0]!,
          id: "kitchen",
          name: "Kitchen",
          colour: "orange",
          isDefault: false,
        },
      ],
      routing: {
        ...view.routing,
        zones: [{ id: "terrace", name: "Terrace", departmentId: null }],
        products: [
          { id: "bread", name: "Bread", categoryId: "food" },
          { id: "water", name: "Water", categoryId: null },
        ],
        cells: [
          {
            row: { kind: "category", categoryId: "drinks" },
            zoneId: null,
            target: { kind: "station", stationId: "bar" },
          },
        ],
        stations: [
          { id: "bar", name: "Bar", active: true, colour: "blue" },
          { id: "kitchen", name: "Kitchen", active: true, colour: "orange" },
        ],
      },
      zones: [{ id: "terrace", name: "Terrace" }],
    };
  }
  async function mountGrid(overrides: Partial<PrepStationsApi> = {}) {
    const a = api({
      load: vi.fn().mockResolvedValue(gridView()),
      setCell: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    });
    const el = await mount(a);
    el.shadowRoot!.querySelector("wt-tabs")!.dispatchEvent(
      new CustomEvent("wt-tab-change", { detail: { value: "routing" } }),
    );
    await settle(el);
    await gridOf(el).updateComplete;
    return { a, el };
  }
  const gridOf = (el: PrepStationsScreen) =>
    el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "venue-routing-grid",
    )!;
  const cellCombo = (el: PrepStationsScreen, row: string, zone: string) =>
    gridCombo(gridOf(el), row, zone)!;
  const shownText = (box: ReturnType<typeof cellCombo>) => box.shown;
  const formActions = (el: PrepStationsScreen) =>
    gridOf(el).shadowRoot!.querySelector<
      HTMLElement & { error: string; updateComplete: Promise<unknown> }
    >("wt-form-actions")!;
  const cellEditor = (el: PrepStationsScreen) =>
    gridOf(el).shadowRoot!.querySelector<HTMLElementTagNameMap["routing-cell-editor"]>(
      "routing-cell-editor",
    );
  /** Opens the cell's editor and saves `label` as its station, or presses Clear setting. */
  async function chooseCell(el: PrepStationsScreen, row: string, zone: string, label: string) {
    cellCombo(el, row, zone).button().click();
    await gridOf(el).updateComplete;
    await saveOpenCell(el, label);
  }
  async function saveOpenCell(el: PrepStationsScreen, label: string) {
    const editor = cellEditor(el)!;
    await editor.updateComplete;
    const press = (test: string) =>
      editor.shadowRoot!.querySelector<HTMLElement>(`[data-test="${test}"]`)!.click();
    if (label === "Clear setting") press("clear-cell");
    else {
      const box = editor.shadowRoot!.querySelector<WtCombobox>('wt-combobox[name="target"]')!;
      const option = box.options.find((o) => o.label === label)!;
      box.dispatchEvent(
        new CustomEvent("wt-change", {
          detail: { value: option.value },
          bubbles: true,
          composed: true,
        }),
      );
      await editor.updateComplete;
      press("save-cell");
    }
    await settle(el);
  }

  describe("a cell's address", () => {
    const routes = "/prep-stations/view/routing";
    const at = (word: string) => `${routes}/cell/${encodeURIComponent(word)}`;
    const goTo = (word: string) => {
      history.replaceState(null, "", at(word));
      window.dispatchEvent(new PopStateEvent("popstate"));
    };
    const searchFor = (el: PrepStationsScreen, words: string) => {
      const box = gridOf(el).shadowRoot!.querySelector("wt-input[name=search]")!;
      return userEvent.fill(box.shadowRoot!.querySelector("input")!, words);
    };
    const pick = (root: ShadowRoot, name: string, value: string) =>
      root
        .querySelector(`wt-combobox[name=${name}]`)!
        .dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    const routeBox = (el: PrepStationsScreen) =>
      gridOf(el).querySelector<HTMLElementTagNameMap["wt-banner"]>('[slot="row-refusal"] wt-banner')
        ?.message;
    const press = async (el: PrepStationsScreen, test: string) => {
      await cellEditor(el)!.updateComplete;
      cellEditor(el)!.shadowRoot!.querySelector<HTMLElement>(`[data-test="${test}"]`)!.click();
    };
    const closed = async (el: PrepStationsScreen) => {
      await expect.poll(() => cellEditor(el)).toBeNull();
      await expect.poll(() => location.pathname).toBe(routes);
    };

    it.each(["Save", "Cancel", "Clear", "Back"])(
      "a click adds one history entry, and %s closes the editor and takes the cell out",
      async (how) => {
        history.replaceState(null, "", routes);
        const push = vi.spyOn(history, "pushState");
        const { a, el } = await mountGrid();
        cellCombo(el, "c:drinks", "every").button().click();
        await expect.poll(() => cellEditor(el)).not.toBeNull();
        expect(writtenPaths(push)).toEqual([at("c:drinks|every")]);
        if (how === "Save") await saveOpenCell(el, "Kitchen");
        else if (how === "Clear") await press(el, "clear-cell");
        else if (how === "Cancel") await press(el, "cancel-cell");
        else history.back();
        await closed(el);
        expect(a.setCell).toHaveBeenCalledTimes(how === "Save" || how === "Clear" ? 1 : 0);
        expect(writtenPaths(push)).toEqual([at("c:drinks|every")]);
      },
    );

    it.each(["Save", "Cancel"])(
      "a pasted address opens its editor on a row it expands to, and %s clears it without going back",
      async (how) => {
        history.replaceState(null, "", at("c:cocktails|terrace"));
        const back = vi.spyOn(history, "back");
        const push = vi.spyOn(history, "pushState");
        const { el } = await mountGrid();
        await expect
          .poll(() => cellEditor(el)?.cell?.address)
          .toEqual({ row: { kind: "category", categoryId: "cocktails" }, zoneId: "terrace" });
        const link = cellCombo(el, "c:cocktails", "terrace").button();
        expect(location.pathname).toBe(at("c:cocktails|terrace"));
        if (how === "Save") await saveOpenCell(el, "Kitchen");
        else await press(el, "cancel-cell");
        await closed(el);
        expect(link.isConnected).toBe(true);
        expect(back).not.toHaveBeenCalled();
        expect(push).not.toHaveBeenCalled();
        goTo("c:cocktails|terrace");
        await expect.poll(() => cellEditor(el)).not.toBeNull();
      },
    );

    it.each(["row", "zone"])(
      "a refresh that removes the %s closes the editor, clears the address and says so",
      async (gone) => {
        const next = gridView();
        if (gone === "row") next.routing.products = [];
        else next.routing.zones = [];
        const liveData = new LiveData();
        const load = vi.fn().mockResolvedValueOnce(gridView()).mockResolvedValue(next);
        history.replaceState(null, "", at("p:bread|terrace"));
        const { el } = await mountGrid({ liveData, load });
        await expect.poll(() => cellEditor(el)).not.toBeNull();
        Object.assign(el, { cellRefusal: { address: cellEditor(el)!.cell!.address, message: "" } });
        liveData.invalidate([{ type: "kitchen_stations", id: "bar" }]);
        await closed(el);
        await expect.poll(() => routeBox(el)).toBe(goneLine);
      },
    );

    it("changing tab closes the editor and takes the cell out of the address", async () => {
      history.replaceState(null, "", at("c:drinks|every"));
      const { el } = await mountGrid();
      await expect.poll(() => cellEditor(el)).not.toBeNull();
      const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
      const change = (value: string) =>
        tabs.dispatchEvent(new CustomEvent("wt-tab-change", { detail: { value } }));
      change("stations");
      await expect.poll(() => cellEditor(el)).toBeNull();
      expect(location.pathname).toBe("/prep-stations/view/stations");
      change("routing");
      await settle(el);
      expect(cellEditor(el)).toBeNull();
      expect(location.pathname).toBe(routes);
    });

    it("a click outside Prep stations' own address opens the editor and writes no address", async () => {
      const { el } = await mountGrid();
      history.replaceState(null, "", "/elsewhere/cell/other");
      const push = vi.spyOn(history, "pushState");
      cellCombo(el, "c:drinks", "every").button().click();
      await expect.poll(() => cellEditor(el)).not.toBeNull();
      expect(push).not.toHaveBeenCalled();
    });

    const goneLine = "This row or zone is no longer in the grid.";
    it.each([
      ["a gone row", "c:ghost|every", goneLine, "a cell opens"],
      ["a gone zone", "c:drinks|ghost", goneLine, "a search starts"],
      ["a gone product", "p:ghost|every", goneLine, "a period is chosen"],
      [
        "the default without permission",
        "default",
        "You don't have permission to do that.",
        "the tab changes",
      ],
    ])("%s (%s) says %s until %s", async (_, word, line, until) => {
      const load = gridView();
      load.routing.canMakeDefault = word !== "default";
      const dining = { departmentId: "dining", departmentName: "Dining", colour: "blue" as const };
      load.routing.periods = [{ id: "lunch", name: "Lunch", ...dining, productIds: [] }];
      history.replaceState(null, "", at(word));
      const push = vi.spyOn(history, "pushState");
      const { el } = await mountGrid({ load: vi.fn().mockResolvedValue(load) });
      await expect.poll(() => routeBox(el)).toBe(line);
      expect(cellEditor(el)).toBeNull();
      expect(location.pathname).toBe(routes);
      expect(push).not.toHaveBeenCalled();
      const heading = gridOf(el).shadowRoot!.querySelector("thead")!;
      const box = gridOf(el).querySelector("wt-banner")!;
      const gap = () => box.getBoundingClientRect().top - heading.getBoundingClientRect().bottom;
      const justBelow = (px: number) => px >= 0 && px < 8;
      await expect.poll(gap).toSatisfy(justBelow);
      heading.querySelector("th")!.style.height = "160px";
      await expect.poll(gap).toSatisfy(justBelow);

      if (until === "a cell opens") cellCombo(el, "c:drinks", "every").button().click();
      else if (until === "a search starts") await searchFor(el, "d");
      else if (until === "a period is chosen") pick(gridOf(el).shadowRoot!, "period", "lunch");
      else
        el.shadowRoot!.querySelector("wt-tabs")!.dispatchEvent(
          new CustomEvent("wt-tab-change", { detail: { value: "stations" } }),
        );
      await expect.poll(() => routeBox(el)).toBeUndefined();
    });

    it.each(["", "food", "zzz"])(
      "a link from a changed cell to another, with '%s' searched for, opens it fresh and keeps its address",
      async (query) => {
        history.replaceState(null, "", routes);
        const { el } = await mountGrid();
        await searchFor(el, query);
        goTo("c:drinks|every");
        await expect.poll(() => cellEditor(el)).not.toBeNull();
        await cellEditor(el)!.updateComplete;
        pick(cellEditor(el)!.shadowRoot!, "target", "station:kitchen");
        expect(cellEditor(el)!.dirty).toBe(true);
        goTo("c:food|every");
        await expect.poll(() => cellEditor(el)?.cell?.label).toContain("Food");
        await settle(el);
        expect(cellEditor(el)!.dirty).toBe(false);
        expect(cellEditor(el)!.shadowRoot!.querySelector<WtCombobox>("[name=target]")!.value).toBe(
          "station:bar",
        );
        expect(location.pathname).toBe(at("c:food|every"));
      },
    );

    it("a link to a gone cell closes the open editor, and a good one clears the old line", async () => {
      history.replaceState(null, "", at("c:drinks|every"));
      const { el } = await mountGrid();
      await expect.poll(() => cellEditor(el)).not.toBeNull();
      goTo("c:ghost|every");
      await expect.poll(() => routeBox(el)).toBe(goneLine);
      await closed(el);
      goTo("c:food|every");
      await expect.poll(() => cellEditor(el)).not.toBeNull();
      expect(routeBox(el)).toBeUndefined();
    });
  });

  it("Routes shows the grid with no tester, claims, exceptions or Unassigned card", async () => {
    const { el } = await mountGrid();
    const routing = el.shadowRoot!.querySelector('[slot="routing"]')!;
    expect(routing.querySelector("venue-routing-grid")).not.toBeNull();
    expect(routing.querySelector('[data-test="route-tester"]')).toBeNull();
    for (const old of [
      '[data-test="exceptions"]',
      '[data-test="unassigned"]',
      '[data-test="no-preparation"]',
      '[data-test^="remove-"]',
      '[data-test^="assign-"]',
      '[data-test^="claim-"]',
      '[data-test="add-exception"]',
    ])
      expect(routing.querySelector(old)).toBeNull();
  });

  it("the route-change notice fits its content within 640 px", async () => {
    await page.viewport(1280, 800);
    const { el } = await mountGrid({ preview: vi.fn().mockResolvedValue([breadMove]) });
    await chooseCell(el, "c:drinks", "terrace", "Kitchen");
    const preview = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>(
      '[data-test="routing-preview"]',
    )!;
    await preview.updateComplete;
    const dialog = preview.shadowRoot!.querySelector("dialog")!;
    expect(dialog.getBoundingClientRect().width).toBeCloseTo(640, 0);
    expect(dialog.getBoundingClientRect().height).toBeLessThan(400);
  });

  it("choosing a cell value previews the moves and saves only after confirmation", async () => {
    const { a, el } = await mountGrid({ preview: vi.fn().mockResolvedValue([breadMove]) });
    const loads = vi.mocked(a.load).mock.calls.length;
    await chooseCell(el, "c:drinks", "terrace", "Kitchen");
    expect(a.preview).toHaveBeenCalledWith({
      kind: "cell",
      address: drinksTerrace,
      target: kitchenTarget,
    });
    const preview = q(el, '[data-test="routing-preview"]')!;
    expect(preview.textContent).toContain("Bread");
    expect(preview.textContent).toContain("Drinks, Terrace: this changes Bar to Kitchen.");
    expect(cellCombo(el, "c:drinks", "terrace").value).toBe("station:kitchen");
    expect(a.setCell).not.toHaveBeenCalled();
    q(el, '[data-test="confirm-routing"]')!.click();
    await settle(el);
    expect(a.setCell).toHaveBeenCalledExactlyOnceWith(drinksTerrace, kitchenTarget);
    await vi.waitFor(() => expect(vi.mocked(a.load).mock.calls.length).toBeGreaterThan(loads));
    expect(q(el, '[data-test="routing-preview"]')).toBeNull();
  });

  it.each([
    ["a cell save", "c:drinks", "terrace", "setCell"],
    ["Make default", "all", "every", "setDefaultStation"],
  ] as const)(
    "A773 station policy: the pass coverage warning is not read again after %s",
    async (_, row, zone, write) => {
      const { a, el } = await mountGrid({
        setDefaultStation: vi.fn().mockResolvedValue(undefined),
      });
      const coverage = vi.mocked(a.readPassCoverage).mock.calls.length;
      const loads = vi.mocked(a.load).mock.calls.length;
      await chooseCell(el, row, zone, "Kitchen");
      expect(a[write]).toHaveBeenCalledOnce();
      await vi.waitFor(() => expect(vi.mocked(a.load).mock.calls.length).toBe(loads + 1));
      await settle(el);
      expect(vi.mocked(a.readPassCoverage).mock.calls.length).toBe(coverage);
    },
  );

  it.each([
    ["en", "Cheese — with Burger"],
    ["es", "Cheese — con Burger"],
  ] as const)(
    "the preview names an extra's dish beside the extra (%s)",
    async (locale, extraCell) => {
      setLocale(locale);
      const dishMove = { ...breadMove, productId: "burger", productName: "Burger" };
      const extraMove = {
        ...breadMove,
        productId: "cheese",
        productName: "Cheese",
        dish: { productId: "burger", productName: "Burger" },
      };
      const { el } = await mountGrid({
        preview: vi.fn().mockResolvedValue([dishMove, extraMove]),
      });
      await chooseCell(el, "c:drinks", "terrace", "Kitchen");
      const rows = [...q(el, '[data-test="routing-preview"]')!.querySelectorAll("tbody tr")].map(
        (row) => [...row.querySelectorAll("td")].map((cell) => cell.textContent!.trim()),
      );
      expect(rows.map((row) => [row[0], row[2], row[3]])).toEqual([
        ["Burger", "Bar", "Kitchen"],
        [extraCell, "Bar", "Kitchen"],
      ]);
    },
  );

  it.each(["Cheese $&", "Cheese {dish}"])(
    "the preview shows an extra named %s as written",
    async (name) => {
      setLocale("en");
      const extraMove = {
        ...breadMove,
        productId: "cheese",
        productName: name,
        dish: { productId: "burger", productName: "Burger" },
      };
      const { el } = await mountGrid({ preview: vi.fn().mockResolvedValue([extraMove]) });
      await chooseCell(el, "c:drinks", "terrace", "Kitchen");
      const cell = q(el, '[data-test="routing-preview"]')!.querySelector("tbody td");
      expect(cell!.textContent!.trim()).toBe(`${name} — with Burger`);
    },
  );

  it("after a save, the cell shows what the refresh read rather than the written choice", async () => {
    const saved = gridView();
    saved.routing.cells = [
      ...saved.routing.cells,
      { row: drinksTerrace.row, zoneId: "terrace", target: { kind: "no_preparation" } },
    ] as typeof saved.routing.cells;
    const load = vi.fn().mockResolvedValueOnce(gridView()).mockResolvedValue(saved);
    const { el } = await mountGrid({ load, preview: vi.fn().mockResolvedValue([breadMove]) });
    await chooseCell(el, "c:drinks", "terrace", "Kitchen");
    q(el, '[data-test="confirm-routing"]')!.click();
    await settle(el);
    await vi.waitFor(async () => {
      await gridOf(el).updateComplete;
      expect(cellCombo(el, "c:drinks", "terrace").value).toBe("no_preparation");
    });
  });

  it("a No category cell choice previews under the No category name and saves the no_category address", async () => {
    setLocale("en");
    const waterMove = { ...breadMove, productId: "water", productName: "Water" };
    const { a, el } = await mountGrid({ preview: vi.fn().mockResolvedValue([waterMove]) });
    const address = { row: { kind: "no_category" }, zoneId: "terrace" };
    await chooseCell(el, "no_category", "terrace", "Kitchen");
    expect(a.preview).toHaveBeenCalledExactlyOnceWith({
      kind: "cell",
      address,
      target: kitchenTarget,
    });
    const preview = q(el, '[data-test="routing-preview"]')!;
    expect(preview.textContent).toContain("No category, Terrace: this changes Bar to Kitchen.");
    expect(preview.textContent).toContain("Water");
    expect(cellCombo(el, "no_category", "terrace").value).toBe("station:kitchen");
    expect(cellCombo(el, "all", "terrace").value).toBe("");
    q(el, '[data-test="confirm-routing"]')!.click();
    await settle(el);
    expect(a.setCell).toHaveBeenCalledExactlyOnceWith(address, kitchenTarget);
  });

  it("Cancel on a pending No category choice restores its own saved value, not the All categories cell at the same zone", async () => {
    const both = gridView();
    both.routing.cells = [
      ...both.routing.cells,
      { row: { kind: "all" }, zoneId: "terrace", target: { kind: "no_preparation" } },
      { row: { kind: "no_category" }, zoneId: "terrace", target: kitchenTarget },
    ] as typeof both.routing.cells;
    const { a, el } = await mountGrid({
      load: vi.fn().mockResolvedValue(both),
      preview: vi.fn().mockResolvedValue([breadMove]),
    });
    expect(shownText(cellCombo(el, "no_category", "terrace"))).toBe("Kitchen");
    await chooseCell(el, "no_category", "terrace", "Clear setting");
    expect(cellCombo(el, "no_category", "terrace").value).toBe("");
    // Clearing exposes All categories × Terrace; it does not also drop that cell.
    expect(q(el, '[data-test="routing-preview"]')!.textContent).toContain(
      "No category, Terrace: this changes Kitchen to No preparation.",
    );
    q(el, '[data-test="cancel-routing"]')!.click();
    await settle(el);
    await gridOf(el).updateComplete;
    const box = cellCombo(el, "no_category", "terrace");
    await box.updateComplete;
    expect(q(el, '[data-test="routing-preview"]')).toBeNull();
    expect(box.value).toBe("station:kitchen");
    expect(shownText(box)).toBe("Kitchen");
    expect(cellCombo(el, "all", "terrace").value).toBe("no_preparation");
    expect(a.setCell).not.toHaveBeenCalled();
  });

  it("a zero-move choice saves directly", async () => {
    const { a, el } = await mountGrid({ preview: vi.fn().mockResolvedValue([]) });
    await chooseCell(el, "c:drinks", "terrace", "No preparation");
    await vi.waitFor(() =>
      expect(a.setCell).toHaveBeenCalledExactlyOnceWith(drinksTerrace, {
        kind: "no_preparation",
      }),
    );
    await chooseCell(el, "p:water", "every", "Kitchen");
    await vi.waitFor(() =>
      expect(a.setCell).toHaveBeenLastCalledWith(
        { row: { kind: "product", productId: "water" }, zoneId: null },
        kitchenTarget,
      ),
    );
    await chooseCell(el, "c:drinks", "every", "Clear setting");
    await vi.waitFor(() =>
      expect(a.setCell).toHaveBeenLastCalledWith(
        { row: { kind: "category", categoryId: "drinks" }, zoneId: null },
        null,
      ),
    );
    expect(a.setCell).toHaveBeenCalledTimes(3);
    expect(q(el, '[data-test="routing-preview"]')).toBeNull();
  });

  it("a product row's choice that moves products saves at once, without the notice", async () => {
    const { a, el } = await mountGrid({ preview: vi.fn().mockResolvedValue([breadMove]) });
    const water = { row: { kind: "product", productId: "water" }, zoneId: null };
    await chooseCell(el, "p:water", "every", "Kitchen");
    await vi.waitFor(() => expect(a.setCell).toHaveBeenCalledExactlyOnceWith(water, kitchenTarget));
    expect(a.preview).toHaveBeenCalledExactlyOnceWith({
      kind: "cell",
      address: water,
      target: kitchenTarget,
    });
    expect(q(el, '[data-test="routing-preview"]')).toBeNull();
  });

  it("a preview refused on a product row shows beside its cell and writes nothing", async () => {
    const { a, el } = await mountGrid({
      preview: vi.fn().mockRejectedValue({ code: "route.station_inactive" }),
    });
    await chooseCell(el, "p:water", "every", "Kitchen");
    await gridOf(el).updateComplete;
    await vi.waitFor(() =>
      expect(cellCombo(el, "p:water", "every").error).toBe(
        "This station is disabled. Choose an active station.",
      ),
    );
    expect(q(el, '[data-test="routing-preview"]')).toBeNull();
    expect(a.setCell).not.toHaveBeenCalled();
  });

  it("a category row's choice that moves products still opens the notice", async () => {
    const { a, el } = await mountGrid({ preview: vi.fn().mockResolvedValue([breadMove]) });
    await chooseCell(el, "c:food", "every", "Kitchen");
    expect(q(el, '[data-test="routing-preview"]')).not.toBeNull();
    expect(a.setCell).not.toHaveBeenCalled();
  });

  it("the notice names a category under a parent by its own name", async () => {
    const nested = gridView();
    nested.routing.cells = [
      ...nested.routing.cells,
      {
        row: { kind: "category", categoryId: "cocktails" },
        zoneId: null,
        target: { kind: "station", stationId: "bar" },
      },
    ];
    const { el } = await mountGrid({
      load: vi.fn().mockResolvedValue(nested),
      preview: vi.fn().mockResolvedValue([breadMove]),
    });
    await chooseCell(el, "c:cocktails", "every", "Kitchen");
    const text = q(el, '[data-test="routing-preview"]')!.textContent!;
    expect(text).toContain("Cocktails, Every zone: this changes Bar to Kitchen.");
    expect(text).not.toContain("Drinks ›");
  });

  it("the preview lists each moved product with its old and new destinations, and No replacement for a dead end", async () => {
    setLocale("en");
    const { a, el } = await mountGrid({
      preview: vi.fn().mockResolvedValue([
        {
          productId: "bread",
          productName: "Bread",
          zoneId: null,
          zoneName: null,
          from: null,
          to: { kind: "no_preparation" },
        },
        {
          productId: "bread",
          productName: "Bread",
          zoneId: "terrace",
          zoneName: "Terrace",
          from: { kind: "station", stationId: "bar" },
          to: { kind: "station", stationId: "unknown" },
        },
        {
          productId: "bread",
          productName: "Bread",
          zoneId: "terrace",
          zoneName: "Terrace",
          from: { kind: "station", stationId: "bar" },
          to: null,
          toNoReplacement: true,
        },
      ]),
    });
    await chooseCell(el, "c:food", "every", "No preparation");
    const rows = [...el.shadowRoot!.querySelectorAll('[data-test="routing-preview"] tbody tr')];
    expect(rows.map((row) => row.textContent!.replace(/\s+/g, " ").trim())).toEqual([
      "Bread Every zone No station No preparation",
      "Bread Terrace Bar unknown",
      "Bread Terrace Bar No replacement",
    ]);
    expect(a.setCell).not.toHaveBeenCalled();
  });

  describe("the notice's summary", () => {
    const lunch = {
      id: "lunch",
      departmentId: "dining",
      departmentName: "Dining",
      colour: "blue" as const,
      name: "Lunch",
      productIds: [],
    };
    const barTarget = { kind: "station", stationId: "bar" };
    const move = (id: string, extra: object = {}) => ({
      productId: id,
      productName: id,
      zoneId: "terrace",
      zoneName: "Terrace",
      from: kitchenTarget,
      to: barTarget,
      toNoReplacement: false,
      periodIds: null,
      ...extra,
    });
    const atLunch = { periodIds: ["lunch"] };
    /** CLANDESTINA, its variant DOUBLE and 13 more products, all moving at Lunch, in the server's order. */
    const lunchMoves = [
      move("CLANDESTINA", atLunch),
      move("CREMA", atLunch),
      move("DOUBLE", {
        ...atLunch,
        variantOf: { productId: "CLANDESTINA", productName: "CLANDESTINA" },
      }),
      ...Array.from({ length: 12 }, (_, i) => move(`P${String(i + 1).padStart(2, "0")}`, atLunch)),
    ];
    function summaryView(periods = [lunch]): PrepStationsView {
      const next = gridView();
      next.routing.periods = periods;
      next.routing.zones = [
        { id: "patio", name: "Patio", departmentId: null },
        { id: "terrace", name: "Terrace", departmentId: null },
      ];
      return next;
    }
    async function openNotice(moves: object[], periods = [lunch]) {
      const { el } = await mountGrid({
        load: vi.fn().mockResolvedValue(summaryView(periods)),
        preview: vi.fn().mockResolvedValue(moves),
      });
      await chooseCell(el, "c:food", "every", "Bar");
      return { el, preview: q(el, '[data-test="routing-preview"]')! };
    }
    const sentences = (preview: Element) =>
      [...preview.querySelectorAll('[data-test="preview-group"]')].map((p) =>
        p.textContent!.replace(/\s+/g, " ").trim(),
      );
    const rowNames = (preview: Element) =>
      [...preview.querySelectorAll("tbody tr")].map((row) =>
        row.querySelector("td")!.textContent!.replace(/\s+/g, " ").trim(),
      );

    it("counts a variant under its product: one sentence for the group", async () => {
      setLocale("en");
      const { preview } = await openNotice(lunchMoves);
      expect(sentences(preview)).toEqual([
        "Food, Terrace: 14 products move from Kitchen to Bar during Lunch.",
      ]);
    });

    it("one sentence per zone, periods, from and to: no zone first, then the model's zones, all day before timed", async () => {
      setLocale("en");
      const { preview } = await openNotice([
        move("Bread", atLunch),
        move("Bread"),
        move("Bread", { zoneId: "patio", zoneName: "Patio", to: null, toNoReplacement: true }),
        move("Bread", { zoneId: null, zoneName: null, from: null }),
        move("Cake", { zoneId: null, zoneName: null, from: null }),
      ]);
      expect(sentences(preview)).toEqual([
        "Food, Every zone: 2 products move from No station to Bar.",
        "Food, Patio: 1 product moves from Kitchen to No replacement.",
        "Food, Terrace: 1 product moves from Kitchen to Bar.",
        "Food, Terrace: 1 product moves from Kitchen to Bar during Lunch.",
      ]);
    });

    it("groups by which periods, not by how their names read: the same set in any order is one group", async () => {
      setLocale("en");
      const dinner = { ...lunch, id: "dinner", name: "Dinner" };
      const lunchAndDinner = { ...lunch, id: "lunch-and-dinner", name: "Lunch, Dinner" };
      const periods = [lunch, dinner, lunchAndDinner];
      const separate = await openNotice(
        [
          move("Bread", { periodIds: ["lunch", "dinner"] }),
          move("Cake", { periodIds: ["lunch-and-dinner"] }),
        ],
        periods,
      );
      expect(sentences(separate.preview)).toEqual([
        "Food, Terrace: 1 product moves from Kitchen to Bar during Lunch, Dinner.",
        "Food, Terrace: 1 product moves from Kitchen to Bar during Lunch, Dinner.",
      ]);
      separate.el.remove();
      const reordered = await openNotice(
        [
          move("Bread", { periodIds: ["lunch", "dinner"] }),
          move("Cake", { periodIds: ["dinner", "lunch"] }),
        ],
        periods,
      );
      expect(sentences(reordered.preview)).toEqual([
        "Food, Terrace: 2 products move from Kitchen to Bar during Lunch, Dinner.",
      ]);
    });

    it("names a move with no zone the way the first sentence does, in English and Spanish", async () => {
      const noZone = [move("Bread", { zoneId: null, zoneName: null })];
      const zoneCells = (preview: Element) =>
        [...preview.querySelectorAll("tbody tr")].map((row) =>
          row.querySelectorAll("td")[1]!.textContent!.trim(),
        );
      setLocale("en");
      const en = await openNotice(noZone);
      expect(sentences(en.preview)).toEqual([
        "Food, Every zone: 1 product moves from Kitchen to Bar.",
      ]);
      expect(zoneCells(en.preview)).toEqual(["Every zone"]);
      en.el.remove();
      setLocale("es");
      const es = await openNotice(noZone);
      expect(sentences(es.preview)).toEqual([
        "Food, Todas las zonas: 1 producto pasa de Kitchen a Bar.",
      ]);
      expect(zoneCells(es.preview)).toEqual([VENUE_SERVICE_STRINGS.es["routing.every_zone"]]);
    });

    it("an extra counts once in its group whatever dishes carry it", async () => {
      setLocale("en");
      const { preview } = await openNotice([
        move("Burger"),
        move("Cheese", { dish: { productId: "Burger", productName: "Burger" } }),
        move("Cheese", { dish: { productId: "Pizza", productName: "Pizza" } }),
      ]);
      expect(sentences(preview)).toEqual(["Food, Terrace: 2 products move from Kitchen to Bar."]);
    });

    it("keeps the list behind a closed Show products, a variant named after its product", async () => {
      setLocale("en");
      const { preview } = await openNotice(lunchMoves);
      const disclosure = preview.querySelector("wt-disclosure")!;
      expect(disclosure.heading).toBe("Show products");
      expect(disclosure.open).toBe(false);
      const table = disclosure.querySelector("table")!;
      expect(table.checkVisibility()).toBe(false);
      disclosure.shadowRoot!.querySelector<HTMLElement>(".header")!.click();
      await disclosure.updateComplete;
      expect(table.checkVisibility()).toBe(true);
      expect(rowNames(preview).slice(0, 3)).toEqual([
        "CLANDESTINA during Lunch",
        "CLANDESTINA (DOUBLE) during Lunch",
        "CREMA during Lunch",
      ]);
      expect(rowNames(preview)).toHaveLength(15);
    });

    it("says it in Spanish", async () => {
      setLocale("es");
      const { preview } = await openNotice([...lunchMoves, move("Bread")]);
      expect(sentences(preview)).toEqual([
        "Food, Terrace: 1 producto pasa de Kitchen a Bar.",
        "Food, Terrace: 14 productos pasan de Kitchen a Bar durante Lunch.",
      ]);
      expect(preview.querySelector("wt-disclosure")!.heading).toBe(
        VENUE_SERVICE_STRINGS.es["prep.preview_show_products"],
      );
      expect(rowNames(preview).slice(0, 3)).toEqual([
        "Bread",
        "CLANDESTINA durante Lunch",
        "CLANDESTINA (DOUBLE) durante Lunch",
      ]);
    });
  });

  describe("period lines", () => {
    const dining = { departmentId: "dining", departmentName: "Dining", colour: "blue" as const };
    const lunch = { id: "lunch", ...dining, name: "Lunch", productIds: ["bread"] };
    const staff = { id: "staff", ...dining, name: "Staff lunch", productIds: ["bread"] };
    const foodEvery = { row: { kind: "category", categoryId: "food" }, zoneId: null };
    const lunchLine = [{ periodId: "lunch", target: kitchenTarget }];
    function timedView(): PrepStationsView {
      const next = gridView();
      next.routing.periods = [lunch, staff];
      return next;
    }
    /** Opens Food × Every zone and adds "Lunch: Kitchen", then saves. */
    async function saveLunchLine(el: PrepStationsScreen) {
      cellCombo(el, "c:food", "every").button().click();
      await gridOf(el).updateComplete;
      const editor = cellEditor(el)!;
      await editor.updateComplete;
      const press = (test: string) =>
        editor.shadowRoot!.querySelector<HTMLElement>(`[data-test="${test}"]`)!.click();
      press("add-line");
      await editor.updateComplete;
      const send = (name: string, detail: object) =>
        editor
          .shadowRoot!.querySelector(`wt-combobox[name="${name}"]`)!
          .dispatchEvent(new CustomEvent("wt-change", { detail, bubbles: true, composed: true }));
      send("line-periods", { values: ["lunch"] });
      await editor.updateComplete;
      send("line-target", { value: "station:kitchen" });
      await editor.updateComplete;
      press("save-cell");
      await settle(el);
      return editor;
    }

    it("saving a Lunch line previews it, then writes the periods once confirmed", async () => {
      const { a, el } = await mountGrid({
        load: vi.fn().mockResolvedValue(timedView()),
        preview: vi.fn().mockResolvedValue([{ ...breadMove, periodIds: ["staff", "lunch"] }]),
      });
      const editor = await saveLunchLine(el);
      expect(a.preview).toHaveBeenCalledExactlyOnceWith({
        kind: "cell",
        address: foodEvery,
        target: { kind: "station", stationId: "bar" },
        periods: lunchLine,
      });
      const preview = q(el, '[data-test="routing-preview"]')!;
      // The move happens only during those periods, named in the model's order.
      expect(preview.querySelector("tbody td")!.textContent!.replace(/\s+/g, " ").trim()).toBe(
        "Bread during Lunch, Staff lunch",
      );
      expect(a.setCell).not.toHaveBeenCalled();
      expect(editor.isConnected).toBe(true);
      q(el, '[data-test="confirm-routing"]')!.click();
      await settle(el);
      expect(a.setCell).toHaveBeenCalledExactlyOnceWith(
        foodEvery,
        { kind: "station", stationId: "bar" },
        lunchLine,
      );
      await vi.waitFor(() => expect(cellEditor(el)).toBeNull());
    });

    it("says during in Spanish", async () => {
      setLocale("es");
      const { el } = await mountGrid({
        load: vi.fn().mockResolvedValue(timedView()),
        preview: vi.fn().mockResolvedValue([{ ...breadMove, periodIds: ["lunch"] }]),
      });
      await saveLunchLine(el);
      expect(
        q(el, '[data-test="routing-preview"]')!
          .querySelector("tbody td")!
          .textContent!.replace(/\s+/g, " ")
          .trim(),
      ).toBe("Bread durante Lunch");
    });

    it.each(["preview", "setCell"] as const)(
      "a route.period_invalid refusal from %s lands under the line its period is in",
      async (call) => {
        const refusal = {
          code: "route.period_invalid",
          params: { periodId: "lunch", reason: "not_offered" },
        };
        const { a, el } = await mountGrid({
          load: vi.fn().mockResolvedValue(timedView()),
          preview:
            call === "preview" ? vi.fn().mockRejectedValue(refusal) : vi.fn().mockResolvedValue([]),
          setCell: vi.fn().mockRejectedValue(refusal),
        });
        const editor = await saveLunchLine(el);
        await vi.waitFor(() => expect(editor.refusal).toMatchObject(refusal));
        await editor.updateComplete;
        const line = editor.shadowRoot!.querySelector<WtCombobox>('[name="line-periods"]')!;
        expect(line.error).toBe("Lunch offers none of these products.");
        expect(cellEditor(el)).toBe(editor);
        expect(a.setCell).toHaveBeenCalledTimes(call === "preview" ? 0 : 1);
      },
    );

    it("names a period by its department in the preview where two departments share its name", async () => {
      const barLunch = {
        id: "bar-lunch",
        departmentId: "bar",
        departmentName: "Bar",
        colour: "red" as const,
        name: "Lunch",
        productIds: ["bread"],
      };
      const shared = timedView();
      shared.routing.periods = [lunch, staff, barLunch];
      const { el } = await mountGrid({
        load: vi.fn().mockResolvedValue(shared),
        preview: vi.fn().mockResolvedValue([{ ...breadMove, periodIds: ["bar-lunch", "lunch"] }]),
      });
      await saveLunchLine(el);
      expect(
        q(el, '[data-test="routing-preview"]')!
          .querySelector("tbody td")!
          .textContent!.replace(/\s+/g, " ")
          .trim(),
      ).toBe("Bread during Lunch (Dining), Lunch (Bar)");
    });

    it.each([
      ["en", "Food, Every zone: this changes Bar to Bar (Lunch: Kitchen)."],
      ["es", "Food, Todas las zonas: esto cambia Bar por Bar (Lunch: Kitchen)."],
    ] as const)(
      "the notice's first sentence names the lines a choice adds (%s)",
      async (locale, sentence) => {
        setLocale(locale);
        const { el } = await mountGrid({
          load: vi.fn().mockResolvedValue(timedView()),
          preview: vi.fn().mockResolvedValue([breadMove]),
        });
        await saveLunchLine(el);
        expect(q(el, '[data-test="routing-preview"]')!.textContent).toContain(sentence);
      },
    );

    it("clearing a cell with stored lines names its lines and the inherited ones", async () => {
      setLocale("en");
      const lined = timedView();
      lined.routing.cells = [
        {
          row: { kind: "category", categoryId: "drinks" },
          zoneId: null,
          target: { kind: "station", stationId: "bar" },
          periods: [{ periodId: "lunch", target: { kind: "station", stationId: "kitchen" } }],
        },
        {
          row: { kind: "category", categoryId: "cocktails" },
          zoneId: null,
          target: { kind: "station", stationId: "kitchen" },
          periods: [
            { periodId: "lunch", target: { kind: "station", stationId: "bar" } },
            { periodId: "staff", target: { kind: "no_preparation" } },
          ],
        },
      ];
      const { el } = await mountGrid({
        load: vi.fn().mockResolvedValue(lined),
        preview: vi.fn().mockResolvedValue([breadMove]),
      });
      await chooseCell(el, "c:cocktails", "every", "Clear setting");
      expect(q(el, '[data-test="routing-preview"]')!.textContent).toContain(
        "Cocktails, Every zone: this changes Kitchen (Lunch: Bar; Staff lunch: No preparation) to Bar (Lunch: Kitchen).",
      );
    });

    it("draws the waiting choice's lines in its cell while its preview is open", async () => {
      const { el } = await mountGrid({
        load: vi.fn().mockResolvedValue(timedView()),
        preview: vi.fn().mockResolvedValue([breadMove]),
      });
      await saveLunchLine(el);
      expect(q(el, '[data-test="routing-preview"]')).not.toBeNull();
      await gridOf(el).updateComplete;
      const button = cellCombo(el, "c:food", "every").button();
      expect([...button.querySelectorAll(".line")].map((line) => line.textContent!.trim())).toEqual(
        ["Lunch: Kitchen"],
      );
    });

    it.each(["button", "link"])(
      "opens the default by %s and saves directly when nobody moves",
      async (opening) => {
        if (opening === "link")
          history.replaceState(null, "", "/prep-stations/view/routing/cell/default");
        const { a, el } = await mountGrid({
          setDefaultStation: vi.fn().mockResolvedValue(undefined),
        });
        expect(q(el, '[data-test="default-setting"]')).toBeNull();
        if (opening === "link")
          await expect
            .poll(() => cellEditor(el)?.cell?.address)
            .toEqual({ row: { kind: "all" }, zoneId: null });
        const replace = vi.spyOn(history, "replaceState");
        await chooseCell(el, "all", "every", "Kitchen");
        expect(a.preview).toHaveBeenCalledExactlyOnceWith({
          kind: "default",
          address: { row: { kind: "all" }, zoneId: null },
          target: kitchenTarget,
        });
        expect(a.setDefaultStation).toHaveBeenCalledExactlyOnceWith("kitchen");
        expect(a.setCell).not.toHaveBeenCalled();
        await vi.waitFor(() => expect(cellEditor(el)).toBeNull());
        if (opening === "link")
          expect(writtenPaths(replace)).toContain("/prep-stations/view/routing");
      },
    );
    it("shows a refused default write in the cell and its open editor", async () => {
      const { a, el } = await mountGrid({
        setDefaultStation: vi
          .fn()
          .mockRejectedValue({ code: "station.not_found", params: { stationId: "kitchen" } }),
      });
      await chooseCell(el, "all", "every", "Kitchen");
      expect(cellCombo(el, "all", "every").error).toBe("The change could not be saved.");
      expect(cellCombo(el, "all", "every").value).toBe("station:bar");
      expect(a.setDefaultStation).toHaveBeenCalledExactlyOnceWith("kitchen");
      expect(a.setCell).not.toHaveBeenCalled();
      const actions = cellEditor(el)!.shadowRoot!.querySelector("wt-form-actions")!;
      expect(actions.error).toBe("The change could not be saved.");
    });
  });

  it("reviews the default change before saving and restores the old cell on cancel", async () => {
    const { a, el } = await mountGrid({ preview: vi.fn().mockResolvedValue([breadMove]) });
    await chooseCell(el, "all", "every", "Kitchen");
    const preview = q(el, '[data-test="routing-preview"]')!;
    expect(preview.textContent).toContain(
      "All categories, Every zone: this changes Bar to Kitchen.",
    );
    expect(preview.textContent).toContain("Bread");
    expect(
      preview.querySelector("wt-button[data-test=confirm-routing]")!.getAttribute("variant"),
    ).toBe("primary");
    expect(cellCombo(el, "all", "every").shown).toBe("Kitchen");
    expect(a.setDefaultStation).not.toHaveBeenCalled();
    q(el, '[data-test="cancel-routing"]')!.click();
    await settle(el);
    expect(cellCombo(el, "all", "every").shown).toBe("Bar");
    expect(a.setDefaultStation).not.toHaveBeenCalled();
    expect(cellEditor(el)).not.toBeNull();
    cellEditor(el)!.shadowRoot!.querySelector<HTMLElement>('[data-test="save-cell"]')!.click();
    await settle(el);
    q(el, '[data-test="confirm-routing"]')!.click();
    await settle(el);
    expect(a.setDefaultStation).toHaveBeenCalledExactlyOnceWith("kitchen");
    expect(a.setCell).not.toHaveBeenCalled();
  });

  it("a preview refused for a disabled station shows in the cell without opening confirmation or writing", async () => {
    const message = "This station is disabled. Choose an active station.";
    const { a, el } = await mountGrid({
      preview: vi.fn().mockRejectedValue({ code: "route.station_inactive" }),
    });
    await chooseCell(el, "c:food", "terrace", "Kitchen");
    await gridOf(el).updateComplete;
    const box = cellCombo(el, "c:food", "terrace");
    await vi.waitFor(() => expect(box.error).toBe(message));
    expect(box.value).toBe("");
    expect(q(el, '[data-test="routing-preview"]')).toBeNull();
    expect(a.setCell).not.toHaveBeenCalled();
  });

  it("Cancel restores the saved cell value without writing", async () => {
    const { a, el } = await mountGrid({ preview: vi.fn().mockResolvedValue([breadMove]) });
    await chooseCell(el, "c:drinks", "every", "Kitchen");
    expect(cellCombo(el, "c:drinks", "every").value).toBe("station:kitchen");
    q(el, '[data-test="cancel-routing"]')!.click();
    await settle(el);
    await gridOf(el).updateComplete;
    const box = cellCombo(el, "c:drinks", "every");
    await box.updateComplete;
    expect(q(el, '[data-test="routing-preview"]')).toBeNull();
    expect(box.value).toBe("station:bar");
    expect(shownText(box)).toBe("Bar");
    expect(a.setCell).not.toHaveBeenCalled();
  });

  it("a write refused after the preview (station disabled meanwhile) shows in the cell and once at the bottom; retry stays enabled", async () => {
    const message = "This station is disabled. Choose an active station.";
    const { a, el } = await mountGrid({
      preview: vi.fn().mockResolvedValue([breadMove]),
      setCell: vi
        .fn()
        .mockRejectedValueOnce({ code: "route.station_inactive" })
        .mockResolvedValue(undefined),
    });
    await chooseCell(el, "c:drinks", "terrace", "Kitchen");
    q(el, '[data-test="confirm-routing"]')!.click();
    await settle(el);
    await gridOf(el).updateComplete;
    const box = cellCombo(el, "c:drinks", "terrace");
    await vi.waitFor(() => expect(box.error).toBe(message));
    expect(box.value).toBe("");
    const actions = formActions(el);
    expect(actions.error).toBe(`Drinks, Terrace: ${message}`);
    await actions.updateComplete;
    expect(actions.shadowRoot!.querySelector('[role="alert"]')!.textContent!.trim()).toBe(
      `Drinks, Terrace: ${message}`,
    );
    expect(
      [...el.shadowRoot!.querySelectorAll(".error")].filter((node) =>
        node.textContent!.includes(message),
      ),
    ).toEqual([]);
    expect(cellCombo(el, "c:drinks", "every").error).toBe("");
    await chooseCell(el, "c:drinks", "terrace", "Kitchen");
    q(el, '[data-test="confirm-routing"]')!.click();
    await settle(el);
    expect(a.setCell).toHaveBeenCalledTimes(2);
    await gridOf(el).updateComplete;
    expect(cellCombo(el, "c:drinks", "terrace").error).toBe("");
    expect(actions.error).toBe("");
  });

  for (const code of ["service_zone.not_found", "route.subject_not_found"]) {
    it(`a write refused with ${code} shows the save error in the cell and at the bottom`, async () => {
      setLocale("en");
      const message = "The change could not be saved.";
      const { el } = await mountGrid({
        preview: vi.fn().mockResolvedValue([breadMove]),
        setCell: vi.fn().mockRejectedValue({ code }),
      });
      await chooseCell(el, "c:drinks", "terrace", "Kitchen");
      q(el, '[data-test="confirm-routing"]')!.click();
      await settle(el);
      await gridOf(el).updateComplete;
      await vi.waitFor(() => expect(cellCombo(el, "c:drinks", "terrace").error).toBe(message));
      const actions = formActions(el);
      await actions.updateComplete;
      expect(actions.shadowRoot!.querySelector('[role="alert"]')!.textContent!.trim()).toBe(
        `Drinks, Terrace: ${message}`,
      );
    });
  }

  it("a cell refusal outlives a background refresh and clears on a successful Make default and on a tab change", async () => {
    setLocale("en");
    const liveData = new LiveData();
    const refused = async (el: PrepStationsScreen) => {
      await chooseCell(el, "c:drinks", "terrace", "Kitchen");
      q(el, '[data-test="confirm-routing"]')!.click();
      await settle(el);
      await gridOf(el).updateComplete;
      await vi.waitFor(() =>
        expect(cellCombo(el, "c:drinks", "terrace").error).toBe("The change could not be saved."),
      );
    };
    const { a, el } = await mountGrid({
      liveData,
      preview: vi.fn().mockResolvedValue([breadMove]),
      setCell: vi.fn().mockRejectedValue({ code: "service_zone.not_found" }),
      setDefaultStation: vi.fn().mockResolvedValue(undefined),
    });
    await refused(el);
    const loads = vi.mocked(a.load).mock.calls.length;
    liveData.invalidate([{ type: "categories" }]);
    await vi.waitFor(() => expect(vi.mocked(a.load).mock.calls.length).toBeGreaterThan(loads));
    await settle(el);
    await gridOf(el).updateComplete;
    expect(cellCombo(el, "c:drinks", "terrace").error).toBe("The change could not be saved.");
    expect(formActions(el).error).toBe("Drinks, Terrace: The change could not be saved.");

    vi.mocked(a.preview).mockResolvedValueOnce([]);
    await chooseCell(el, "all", "every", "Kitchen");
    expect(a.setDefaultStation).toHaveBeenCalledExactlyOnceWith("kitchen");
    await settle(el);
    await gridOf(el).updateComplete;
    expect(cellCombo(el, "c:drinks", "terrace").error).toBe("");
    expect(formActions(el).error).toBe("");

    await refused(el);
    el.shadowRoot!.querySelector("wt-tabs")!.dispatchEvent(
      new CustomEvent("wt-tab-change", { detail: { value: "stations" } }),
    );
    await settle(el);
    el.shadowRoot!.querySelector("wt-tabs")!.dispatchEvent(
      new CustomEvent("wt-tab-change", { detail: { value: "routing" } }),
    );
    await settle(el);
    await gridOf(el).updateComplete;
    expect(cellCombo(el, "c:drinks", "terrace").error).toBe("");
    expect(formActions(el).error).toBe("");
  });

  const foodTerrace = { row: { kind: "category", categoryId: "food" }, zoneId: "terrace" };
  const deferred = <T>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
  };
  const withCell = (target: { kind: string; stationId?: string }) => {
    const next = gridView();
    next.routing.cells = [
      ...next.routing.cells,
      { row: drinksTerrace.row, zoneId: "terrace", target },
    ] as typeof next.routing.cells;
    return next;
  };

  it.each(["routing_cells", "kitchen_stations", "floor_zones", "categories", "products"])(
    "a cell, default, station-active, zone, category-parent or product-category change refreshes the grid (%s)",
    async (type) => {
      setLocale("en");
      const liveData = new LiveData();
      const load = vi
        .fn()
        .mockResolvedValueOnce(gridView())
        .mockResolvedValue(withCell(kitchenTarget));
      const { el } = await mountGrid({ liveData, load });
      expect(cellCombo(el, "c:drinks", "terrace").value).toBe("");
      liveData.invalidate([{ type }]);
      await vi.waitFor(async () => {
        await gridOf(el).updateComplete;
        expect(cellCombo(el, "c:drinks", "terrace").value).toBe("station:kitchen");
      });
    },
  );

  it("a passive refresh during a pending save keeps the coordinate and draft", async () => {
    setLocale("en");
    const liveData = new LiveData();
    const write = deferred<void>();
    const setCell = vi.fn(() => write.promise);
    // A fresh object per read, so each refresh really replaces the screen's view.
    const background = { load: vi.fn(async () => gridView()) };
    const { a, el } = await mountGrid({
      liveData,
      setCell,
      preview: vi.fn().mockResolvedValue([breadMove]),
      background: background as unknown as PrepStationsApi,
    });
    await chooseCell(el, "c:drinks", "terrace", "Kitchen");
    liveData.invalidate([{ type: "routing_cells" }]);
    await vi.waitFor(() => expect(background.load).toHaveBeenCalledTimes(1));
    await settle(el);
    await gridOf(el).updateComplete;
    expect(q(el, '[data-test="routing-preview"]')!.textContent).toContain(
      "Drinks, Terrace: this changes Bar to Kitchen.",
    );
    expect(cellCombo(el, "c:drinks", "terrace").value).toBe("station:kitchen");

    q(el, '[data-test="confirm-routing"]')!.click();
    await settle(el);
    liveData.invalidate([{ type: "routing_cells" }]);
    await vi.waitFor(() => expect(background.load).toHaveBeenCalledTimes(2));
    await settle(el);
    await gridOf(el).updateComplete;
    expect(cellCombo(el, "c:drinks", "terrace").value).toBe("station:kitchen");
    expect(cellCombo(el, "c:drinks", "every").value).toBe("station:bar");
    write.resolve();
    await vi.waitFor(() => expect(background.load).toHaveBeenCalledTimes(3));
    expect(setCell).toHaveBeenCalledExactlyOnceWith(drinksTerrace, kitchenTarget);
    expect(a.load).toHaveBeenCalledTimes(1);
  });

  it("a successful read clears only a read error and never an action failure", async () => {
    setLocale("en");
    const liveData = new LiveData();
    const load = vi.fn().mockResolvedValue(gridView());
    const { el } = await mountGrid({
      liveData,
      load,
      preview: vi.fn().mockResolvedValue([breadMove]),
      setCell: vi.fn().mockRejectedValue({ code: "service_zone.not_found" }),
    });
    const pageAlert = () => q(el, '[role="alert"]')?.textContent?.trim() ?? "";
    const reread = async (outcome: "fails" | "succeeds") => {
      const calls = load.mock.calls.length;
      if (outcome === "fails") load.mockRejectedValueOnce({ code: "connection.failed" });
      liveData.refresh();
      await vi.waitFor(() => expect(load.mock.calls.length).toBeGreaterThan(calls));
      await settle(el);
      await gridOf(el).updateComplete;
    };
    await reread("fails");
    expect(pageAlert()).toContain(readStateCopy("en").unreachable);
    await reread("succeeds");
    expect(pageAlert()).toBe("");

    await chooseCell(el, "c:drinks", "terrace", "Kitchen");
    q(el, '[data-test="confirm-routing"]')!.click();
    await settle(el);
    await vi.waitFor(() =>
      expect(cellCombo(el, "c:drinks", "terrace").error).toBe("The change could not be saved."),
    );
    await reread("fails");
    expect(pageAlert()).toContain(readStateCopy("en").unreachable);
    expect(formActions(el).error).toBe("Drinks, Terrace: The change could not be saved.");
    await reread("succeeds");
    expect(pageAlert()).toBe("");
    expect(cellCombo(el, "c:drinks", "terrace").error).toBe("The change could not be saved.");
    expect(formActions(el).error).toBe("Drinks, Terrace: The change could not be saved.");
  });

  it("a late read cannot reopen a closed editor or reorder the selection", async () => {
    const preview = vi.fn().mockResolvedValueOnce([breadMove]).mockResolvedValue([]);
    const liveData = new LiveData();
    const stale = deferred<PrepStationsView>();
    const load = vi.fn(async () => gridView());
    const { a, el } = await mountGrid({ liveData, load, preview });
    const rowOrder = () =>
      [...gridOf(el).shadowRoot!.querySelectorAll("tbody th")].map((th) =>
        th.textContent!.replace(/\s+/g, " ").trim(),
      );

    await chooseCell(el, "c:drinks", "terrace", "Kitchen");
    expect(q(el, '[data-test="routing-preview"]')).not.toBeNull();
    load.mockReturnValueOnce(stale.promise).mockImplementation(async () => withCell(kitchenTarget));
    const calls = load.mock.calls.length;
    liveData.invalidate([{ type: "routing_cells" }]);
    await vi.waitFor(() => expect(load.mock.calls.length).toBe(calls + 1));
    q(el, '[data-test="cancel-routing"]')!.click();
    await settle(el);
    expect(q(el, '[data-test="routing-preview"]')).toBeNull();

    await chooseCell(el, "c:drinks", "terrace", "Kitchen");
    await vi.waitFor(() =>
      expect(a.setCell).toHaveBeenCalledExactlyOnceWith(drinksTerrace, kitchenTarget),
    );
    await vi.waitFor(async () => {
      await gridOf(el).updateComplete;
      expect(cellCombo(el, "c:drinks", "terrace").value).toBe("station:kitchen");
    });
    const order = rowOrder();
    // The read that started before Cancel lists the categories in another order.
    const reordered = gridView();
    reordered.routing.categories = [...reordered.routing.categories].reverse();
    stale.resolve(reordered);
    await settle(el);
    await gridOf(el).updateComplete;
    expect(q(el, '[data-test="routing-preview"]')).toBeNull();
    expect(cellCombo(el, "c:drinks", "terrace").value).toBe("station:kitchen");
    expect(rowOrder()).toEqual(order);
    expect(a.setCell).toHaveBeenCalledTimes(1);
  });

  it("a choice whose No category row a refresh removed while its preview was out is dropped, not saved, when the preview moves nothing", async () => {
    const liveData = new LiveData();
    const answer = deferred<unknown[]>();
    const categorised = gridView();
    categorised.routing.products = categorised.routing.products.map((product) => ({
      ...product,
      categoryId: "food",
    }));
    const load = vi.fn(async () => gridView());
    const { a, el } = await mountGrid({
      liveData,
      load,
      preview: vi.fn().mockReturnValueOnce(answer.promise).mockResolvedValue([breadMove]),
    });
    await chooseCell(el, "no_category", "terrace", "Kitchen");
    load.mockImplementation(async () => categorised);
    liveData.invalidate([{ type: "products" }]);
    await vi.waitFor(async () => {
      await gridOf(el).updateComplete;
      expect(gridOf(el).shadowRoot!.querySelector('td[data-row="no_category"]')).toBeNull();
    });
    answer.resolve([]);
    await settle(el);
    await gridOf(el).updateComplete;
    expect(a.setCell).not.toHaveBeenCalled();
    expect(q(el, '[data-test="routing-preview"]')).toBeNull();
    expect(cellCombo(el, "all", "terrace").value).toBe("");
    await chooseCell(el, "c:food", "terrace", "Kitchen");
    q(el, '[data-test="confirm-routing"]')!.click();
    await settle(el);
    expect(a.setCell).toHaveBeenCalledExactlyOnceWith(foodTerrace, kitchenTarget);
  });

  const pageAlert = (el: PrepStationsScreen) => q(el, '[role="alert"]')?.textContent?.trim() ?? "";
  const gridMessage = async (el: PrepStationsScreen) => {
    await gridOf(el).updateComplete;
    await formActions(el).updateComplete;
    return formActions(el).error;
  };
  const switchTab = async (el: PrepStationsScreen, value: string) => {
    el.shadowRoot!.querySelector("wt-tabs")!.dispatchEvent(
      new CustomEvent("wt-tab-change", { detail: { value } }),
    );
    await settle(el);
  };
  const shownTargets = (el: PrepStationsScreen) =>
    [...gridOf(el).shadowRoot!.querySelectorAll<HTMLElement>('a[data-test="routing-cell"]')].map(
      (box) => box.dataset.target,
    );
  it.each([
    {
      what: "category",
      row: "c:drinks",
      locale: "en",
      message: "Your choice was not saved: its category is no longer in the grid.",
      remove: (next: PrepStationsView) => {
        next.routing.categories = next.routing.categories.filter((c) => c.id !== "drinks");
        next.routing.cells = [];
        next.categories = next.categories.filter((c) => c.id !== "drinks");
      },
    },
    {
      what: "product",
      row: "p:water",
      locale: "en",
      message: "Your choice was not saved: its product is no longer in the grid.",
      remove: (next: PrepStationsView) => {
        next.routing.products = next.routing.products.filter((p) => p.id !== "water");
      },
    },
    {
      what: "zone",
      row: "c:drinks",
      locale: "en",
      message: "Your choice was not saved: its zone is no longer in the grid.",
      remove: (next: PrepStationsView) => {
        next.routing.zones = [];
        next.zones = [];
      },
    },
    {
      what: "zone and category",
      row: "c:drinks",
      locale: "en",
      message: "Your choice was not saved: its zone is no longer in the grid.",
      remove: (next: PrepStationsView) => {
        next.routing.zones = [];
        next.zones = [];
        next.routing.categories = next.routing.categories.filter((c) => c.id !== "drinks");
        next.routing.cells = [];
        next.categories = next.categories.filter((c) => c.id !== "drinks");
      },
    },
    {
      what: "category",
      row: "c:drinks",
      locale: "es",
      message: VENUE_SERVICE_STRINGS.es["routing.dropped_category"],
      remove: (next: PrepStationsView) => {
        next.routing.categories = next.routing.categories.filter((c) => c.id !== "drinks");
        next.routing.cells = [];
        next.categories = next.categories.filter((c) => c.id !== "drinks");
      },
    },
    {
      what: "zone",
      row: "c:drinks",
      locale: "es",
      message: VENUE_SERVICE_STRINGS.es["routing.dropped_zone"],
      remove: (next: PrepStationsView) => {
        next.routing.zones = [];
        next.zones = [];
      },
    },
  ])(
    "a choice whose $what a refresh removed while its preview was out says it was not saved ($locale), and the next choice clears that",
    async ({ row, locale, message, remove }) => {
      setLocale(locale);
      const liveData = new LiveData();
      const answer = deferred<unknown[]>();
      const removed = gridView();
      remove(removed);
      const load = vi.fn(async () => gridView());
      const { a, el } = await mountGrid({
        liveData,
        load,
        preview: vi.fn().mockReturnValueOnce(answer.promise).mockResolvedValue([breadMove]),
      });
      await chooseCell(el, row, "terrace", "Kitchen");
      load.mockImplementation(async () => removed);
      liveData.invalidate([{ type: "floor_zones" }, { type: "categories" }, { type: "products" }]);
      await vi.waitFor(async () => {
        await gridOf(el).updateComplete;
        expect(
          gridOf(el).shadowRoot!.querySelector(`td[data-row="${row}"][data-zone="terrace"]`),
        ).toBeNull();
      });
      answer.resolve([]);
      await settle(el);
      await gridOf(el).updateComplete;
      expect(a.setCell).not.toHaveBeenCalled();
      expect(q(el, '[data-test="routing-preview"]')).toBeNull();
      expect(await gridMessage(el)).toBe(message);
      expect(gridOf(el).querySelector("wt-banner")).toBeNull();
      expect(pageAlert(el)).toBe("");
      expect(shownTargets(el)).not.toContain("station:kitchen");
      for (const outcome of ["fails", "succeeds"]) {
        const calls = load.mock.calls.length;
        if (outcome === "fails") load.mockRejectedValueOnce({ code: "connection.failed" });
        liveData.refresh();
        await vi.waitFor(() => expect(load.mock.calls.length).toBeGreaterThan(calls));
        await settle(el);
        expect(await gridMessage(el)).toBe(message);
      }
      expect(pageAlert(el)).toBe("");

      await chooseCell(el, "c:food", "every", "Kitchen");
      expect(await gridMessage(el)).toBe("");
      expect(q(el, '[data-test="routing-preview"]')).not.toBeNull();
    },
  );

  it("an editor whose zone a refresh removed with its changes unsaved says they were not saved", async () => {
    setLocale("en");
    const liveData = new LiveData();
    const removed = gridView();
    removed.routing.zones = [];
    removed.zones = [];
    const load = vi.fn(async () => gridView());
    const { a, el } = await mountGrid({ liveData, load });
    cellCombo(el, "c:drinks", "terrace").button().click();
    await gridOf(el).updateComplete;
    const editor = cellEditor(el)!;
    await editor.updateComplete;
    const box = editor.shadowRoot!.querySelector<WtCombobox>('wt-combobox[name="target"]')!;
    box.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "station:kitchen" },
        bubbles: true,
        composed: true,
      }),
    );
    await editor.updateComplete;
    load.mockImplementation(async () => removed);
    liveData.invalidate([{ type: "floor_zones" }]);
    await vi.waitFor(async () => {
      await gridOf(el).updateComplete;
      expect(cellEditor(el)).toBeNull();
    });
    await settle(el);
    expect(await gridMessage(el)).toBe(
      "Your choice was not saved: its zone is no longer in the grid.",
    );
    expect(gridOf(el).querySelector("wt-banner")).toBeNull();
    expect(a.preview).not.toHaveBeenCalled();
    expect(pageAlert(el)).toBe("");
  });

  it.each([
    {
      what: "zone",
      row: "c:drinks",
      message: "Your choice was not saved: its zone is no longer in the grid.",
      remove: (next: PrepStationsView) => {
        next.routing.zones = [];
        next.zones = [];
      },
    },
    {
      what: "product",
      row: "p:water",
      message: "Your choice was not saved: its product is no longer in the grid.",
      remove: (next: PrepStationsView) => {
        next.routing.products = next.routing.products.filter((p) => p.id !== "water");
      },
    },
  ])(
    "a dropped choice's message clears once a refresh brings its $what back into the grid",
    async ({ row, message, remove }) => {
      setLocale("en");
      const liveData = new LiveData();
      const answer = deferred<unknown[]>();
      const removed = gridView();
      remove(removed);
      const load = vi.fn(async () => gridView());
      const { a, el } = await mountGrid({
        liveData,
        load,
        preview: vi.fn().mockReturnValueOnce(answer.promise).mockResolvedValue([breadMove]),
      });
      const cell = () =>
        gridOf(el).shadowRoot!.querySelector(`td[data-row="${row}"][data-zone="terrace"]`);
      await chooseCell(el, row, "terrace", "Kitchen");
      load.mockImplementation(async () => removed);
      liveData.invalidate([{ type: "floor_zones" }, { type: "products" }]);
      await vi.waitFor(async () => {
        await gridOf(el).updateComplete;
        expect(cell()).toBeNull();
      });
      answer.resolve([]);
      await settle(el);
      expect(await gridMessage(el)).toBe(message);

      load.mockImplementation(async () => gridView());
      liveData.invalidate([{ type: "floor_zones" }, { type: "products" }]);
      await vi.waitFor(async () => {
        await gridOf(el).updateComplete;
        expect(cell()).not.toBeNull();
      });
      await settle(el);
      expect(await gridMessage(el)).toBe("");
      expect(cellCombo(el, row, "terrace").error).toBe("");
      const errors = [...gridOf(el).shadowRoot!.querySelectorAll<WtCombobox>("wt-combobox")].map(
        (box) => box.error,
      );
      expect(errors.some((text) => text.includes(message))).toBe(false);
      expect(a.setCell).not.toHaveBeenCalled();
    },
  );

  it("reopening an editor owns a new request generation", async () => {
    setLocale("en");
    const first = deferred<unknown[]>();
    const second = deferred<unknown[]>();
    const preview = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { a, el } = await mountGrid({ preview });
    await chooseCell(el, "c:drinks", "terrace", "Kitchen");
    const host = el.parentElement!;
    el.remove();
    host.append(el);
    await settle(el);
    await gridOf(el).updateComplete;
    await chooseCell(el, "c:food", "terrace", "Kitchen");
    second.resolve([breadMove]);
    await vi.waitFor(() => expect(q(el, '[data-test="routing-preview"]')).not.toBeNull());
    first.resolve([breadMove]);
    await settle(el);
    expect(q(el, '[data-test="routing-preview"]')!.textContent).toContain("Food, Terrace:");
    expect(cellCombo(el, "c:drinks", "terrace").value).toBe("");
    q(el, '[data-test="confirm-routing"]')!.click();
    await settle(el);
    expect(a.setCell).toHaveBeenCalledExactlyOnceWith(foodTerrace, kitchenTarget);
  });

  it.each([
    [
      "zone",
      (next: PrepStationsView) => {
        next.routing.zones = [];
        next.zones = [];
      },
    ],
    [
      "category",
      (next: PrepStationsView) => {
        next.routing.categories = next.routing.categories.filter((c) => c.id !== "drinks");
        next.routing.cells = [];
        next.categories = next.categories.filter((c) => c.id !== "drinks");
      },
    ],
  ])(
    "removing a %s while its editor is open shows the target unavailable and requires cancel or reselection, never saving to a neighbour",
    async (_what, remove) => {
      setLocale("en");
      const liveData = new LiveData();
      const removed = gridView();
      remove(removed);
      const load = vi.fn().mockResolvedValue(gridView());
      const { a, el } = await mountGrid({
        liveData,
        load,
        preview: vi.fn().mockResolvedValue([breadMove]),
      });
      await chooseCell(el, "c:drinks", "terrace", "Kitchen");
      load.mockResolvedValue(removed);
      liveData.invalidate([{ type: "floor_zones" }, { type: "categories" }]);
      await vi.waitFor(() =>
        expect(
          el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
            '[data-test="routing-preview"] wt-form-actions',
          )?.error,
        ).toBe("This row or zone is no longer in the grid."),
      );
      const confirm = q(el, '[data-test="confirm-routing"]') as HTMLElement & { disabled: boolean };
      expect(confirm.disabled).toBe(true);
      confirm.click();
      await settle(el);
      expect(a.setCell).not.toHaveBeenCalled();
      expect(q(el, '[data-test="routing-preview"]')).not.toBeNull();

      q(el, '[data-test="cancel-routing"]')!.click();
      await settle(el);
      expect(q(el, '[data-test="routing-preview"]')).toBeNull();
      await chooseCell(el, "c:food", "every", "Kitchen");
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
          '[data-test="routing-preview"] wt-form-actions',
        )!.error,
      ).toBe("");
      q(el, '[data-test="confirm-routing"]')!.click();
      await settle(el);
      expect(a.setCell).toHaveBeenCalledExactlyOnceWith(
        { row: { kind: "category", categoryId: "food" }, zoneId: null },
        kitchenTarget,
      );
    },
  );

  it("a refresh that gives the last uncategorised product a category removes the No category row, which holds no saved choice, while a No category choice is pending: the screen cancels that draft, and nothing is saved to All categories or any other row", async () => {
    const liveData = new LiveData();
    const categorised = gridView();
    categorised.routing.products = categorised.routing.products.map((product) => ({
      ...product,
      categoryId: "food",
    }));
    const load = vi.fn().mockResolvedValue(gridView());
    const { a, el } = await mountGrid({
      liveData,
      load,
      preview: vi.fn().mockResolvedValue([breadMove]),
    });
    await chooseCell(el, "no_category", "terrace", "Kitchen");
    expect(q(el, '[data-test="routing-preview"]')).not.toBeNull();
    load.mockResolvedValue(categorised);
    liveData.invalidate([{ type: "products" }]);
    await vi.waitFor(async () => {
      await gridOf(el).updateComplete;
      expect(gridOf(el).shadowRoot!.querySelector('td[data-row="no_category"]')).toBeNull();
    });
    await settle(el);
    expect(q(el, '[data-test="routing-preview"]')).toBeNull();
    expect(cellCombo(el, "all", "terrace").value).toBe("");
    expect(a.setCell).not.toHaveBeenCalled();
    await chooseCell(el, "c:food", "terrace", "Kitchen");
    q(el, '[data-test="confirm-routing"]')!.click();
    await settle(el);
    expect(a.setCell).toHaveBeenCalledExactlyOnceWith(foodTerrace, kitchenTarget);
  });

  it.each([
    {
      locale: "en",
      message: "Your choice was not saved: the No category row is no longer in the grid.",
    },
    {
      locale: "es",
      message: VENUE_SERVICE_STRINGS.es["routing.dropped_no_category"],
    },
  ])(
    "a pending No category choice whose row a refresh removes closes its preview and says it was not saved ($locale)",
    async ({ locale, message }) => {
      setLocale(locale);
      const liveData = new LiveData();
      const categorised = gridView();
      categorised.routing.products = categorised.routing.products.map((product) => ({
        ...product,
        categoryId: "food",
      }));
      const load = vi.fn().mockResolvedValue(gridView());
      const { a, el } = await mountGrid({
        liveData,
        load,
        preview: vi.fn().mockResolvedValue([breadMove]),
      });
      await chooseCell(el, "no_category", "terrace", "Kitchen");
      expect(q(el, '[data-test="routing-preview"]')).not.toBeNull();
      load.mockResolvedValue(categorised);
      liveData.invalidate([{ type: "products" }]);
      await vi.waitFor(async () => {
        await gridOf(el).updateComplete;
        expect(gridOf(el).shadowRoot!.querySelector('td[data-row="no_category"]')).toBeNull();
      });
      await settle(el);
      expect(q(el, '[data-test="routing-preview"]')).toBeNull();
      expect(await gridMessage(el)).toBe(message);
      expect(pageAlert(el)).toBe("");
      expect(shownTargets(el)).not.toContain("station:kitchen");
      expect(a.setCell).not.toHaveBeenCalled();

      await switchTab(el, "stations");
      await switchTab(el, "routing");
      expect(await gridMessage(el)).toBe("");
    },
  );

  it("detach stops observers and timers; elapsed-time refresh stays passive", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const liveData = new LiveData();
      const background = { load: vi.fn().mockResolvedValue(gridView()) };
      const { a, el } = await mountGrid({
        liveData,
        background: background as unknown as PrepStationsApi,
      });
      const active = { load: vi.mocked(a.load).mock.calls.length };
      await vi.advanceTimersByTimeAsync(60_000);
      await settle(el);
      expect(background.load).toHaveBeenCalledTimes(1);
      expect(vi.mocked(a.load).mock.calls.length).toBe(active.load);
      el.remove();
      expect(liveData.interests).toEqual([]);
      await vi.advanceTimersByTimeAsync(180_000);
      expect(background.load).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * Edge scroll moves a held row at most 16 px a frame, and this browser can draw fewer than 10
 * frames a second on a busy machine, so the wait counts frames rather than milliseconds.
 */

describe("Save follows changes", () => {
  const modes = ["create", "rename", "printers", "timing"] as const;
  type Mode = (typeof modes)[number];
  async function openSave(mode: Mode, overrides: Partial<PrepStationsApi> = {}) {
    history.replaceState(null, "", "/prep-stations/view/stations");
    const a = api({
      load: vi.fn().mockResolvedValue({
        ...ticketView,
        zones: [{ id: "terrace", name: "Terrace", active: true }],
      }),
      setStationFallback: vi.fn(),
      ...overrides,
    });
    const el = await mount(a);
    await settle(el);
    const query = (selector: string) => q(el, selector);
    const info = {
      create: [
        "new-station",
        "save-station-edit",
        'wt-input[name="stationName"]',
        "",
        "New station",
      ],
      rename: ["edit-bar", "save-station-edit", 'wt-input[name="stationName"]', "Bar", "New bar"],
      printers: [
        "edit-bar",
        "save-station-edit",
        'wt-combobox[name="printerIds"]',
        ["old"],
        ["next"],
      ],
      timing: ["edit-bar", "save-station-edit", '[name="warmAfterMinutes"]', "5", "6"],
    } as const;
    const [trigger, save, field, initial, changed] = info[mode];
    query(`[data-test="${trigger}"]`)!.click();
    await settle(el);
    const button = () => query(`[data-test="${save}"]`) as HTMLElementTagNameMap["wt-button"];
    const edit = async (value: string | readonly string[]) => {
      query(field)!.dispatchEvent(
        new CustomEvent("wt-change", {
          detail: typeof value === "string" ? { value } : { values: [...value], value: value[0] },
        }),
      );
      await settle(el);
    };
    return { el, a, button, edit, initial, changed, query };
  }
  async function state(button: HTMLElementTagNameMap["wt-button"], dirty: boolean) {
    await button.updateComplete;
    expect(button.variant).toBe(dirty ? "primary" : "secondary");
    expect(button.disabled).toBe(!dirty);
    expect(button.shadowRoot!.querySelector("button")!.disabled).toBe(!dirty);
  }
  it.each(modes)("%s opens quiet, enables after editing and quiets after undo", async (mode) => {
    const form = await openSave(mode);
    await state(form.button(), false);
    await form.edit(form.changed);
    await state(form.button(), true);
    await form.edit(form.initial);
    await state(form.button(), false);
  });
  it.each(modes)(
    "%s ignores an untouched host click without a write or validation",
    async (mode) => {
      const { el, a, button } = await openSave(mode);
      button().click();
      await settle(el);
      for (const write of [a.createStation, a.updateStation, a.setStationFallback])
        expect(write).not.toHaveBeenCalled();
      expect(formMessages(button().closest("wt-modal")!)).toEqual([]);
      expect(button().isConnected).toBe(true);
    },
  );
  it("Add station keeps the remaining inline error until both invalid fields are fixed", async () => {
    setLocale("en");
    const form = await openSave("create");
    await editSaveField(form.el, timingField(form.el, "forgottenAfterMinutes"), "10");
    form.button().click();
    await settle(form.el);
    expect((q(form.el, 'wt-input[name="stationName"]') as WtInput).error).not.toBe("");
    expect(timingField(form.el, "forgottenAfterMinutes").error).not.toBe("");
    await form.edit("New station");
    expect((q(form.el, 'wt-input[name="stationName"]') as WtInput).error).toBe("");
    expect(timingField(form.el, "forgottenAfterMinutes").error).not.toBe("");
    expect(addActions(form.el).error).toBe("");
    expect(form.button().disabled).toBe(true);
    await editSaveField(form.el, timingField(form.el, "forgottenAfterMinutes"), "15");
    expect(formMessages(form.button().closest("wt-modal")!)).toEqual([]);
    await state(form.button(), true);
    expect(form.a.createStation).not.toHaveBeenCalled();
  });
  it("Add station explains a field broken again after a validation attempt", async () => {
    setLocale("en");
    const form = await openSave("create");
    await form.edit("New station");
    await editSaveField(form.el, timingField(form.el, "forgottenAfterMinutes"), "10");
    form.button().click();
    await settle(form.el);
    expect(timingField(form.el, "forgottenAfterMinutes").error).not.toBe("");
    await editSaveField(form.el, timingField(form.el, "forgottenAfterMinutes"), "15");
    await state(form.button(), true);
    await editSaveField(form.el, timingField(form.el, "forgottenAfterMinutes"), "10");
    const save = form.button();
    await save.updateComplete;
    expect(save.variant).toBe("primary");
    expect(save.disabled).toBe(true);
    expect(save.shadowRoot!.querySelector("button")!.disabled).toBe(true);
    expect(timingField(form.el, "forgottenAfterMinutes").error).not.toBe("");
    expect(addActions(form.el).error).toBe("");
    expect(form.a.createStation).not.toHaveBeenCalled();
  });
  it.each(["rename"] as const)("%s compares trimmed names", async (mode) => {
    const form = await openSave(mode);
    await form.edit(` ${form.initial as string} `);
    await state(form.button(), false);
    form.button().click();
    await settle(form.el);
    expect(form.a.updateStation).not.toHaveBeenCalled();
  });
  it("a minute typed back in another spelling is no change, and a cleared one is", async () => {
    const server = structuredClone(ticketView);
    server.stations[0]!.warmAfterMinutes = 7;
    const form = await openSave("timing", { load: vi.fn().mockResolvedValue(server) });
    await form.edit("07");
    await state(form.button(), false);
    await form.edit("");
    await state(form.button(), true);
  });
  it.each(["rename", "printers", "timing"] as const)(
    "%s stays primary during a write and retryable after refusal",
    async (mode) => {
      let refuse!: (error: unknown) => void;
      const write = new Promise<void>((_resolve, reject) => {
        refuse = reject;
      });
      const save = vi.fn(() => write);
      const form = await openSave(mode, {
        updateStation: save,
      });
      await form.edit(form.changed);
      form.button().click();
      await settle(form.el);
      expect(save).toHaveBeenCalledTimes(1);
      expect(form.button().variant).toBe("primary");
      expect(form.button().disabled).toBe(true);
      refuse({ code: "server.internal" });
      await settle(form.el);
      await state(form.button(), true);
      form.button().click();
      await settle(form.el);
      expect(save).toHaveBeenCalledTimes(2);
    },
  );
  it("station printer comparison ignores the saved membership order", async () => {
    const saved = {
      ...ticketView,
      stationPrinters: [
        { stationId: "bar", printerId: "old" },
        { stationId: "bar", printerId: "next" },
      ],
    };
    const form = await openSave("printers", { load: vi.fn().mockResolvedValue(saved) });
    await form.edit(["next", "old"]);
    await state(form.button(), false);
    form.button().click();
    await settle(form.el);
    expect(form.a.updateStation).not.toHaveBeenCalled();
  });
  it("a standalone station rename preserves newer input after committing the submitted name", async () => {
    let complete!: () => void;
    const write = new Promise<void>((resolve) => {
      complete = resolve;
    });
    const save = vi.fn(() => write);
    const form = await openSave("rename", { updateStation: save });
    await form.edit("Submitted name");
    form.button().click();
    await settle(form.el);
    await form.edit("Newer name");
    complete();
    await settle(form.el);
    expect(save).toHaveBeenCalledExactlyOnceWith("bar", { name: "Submitted name" });
    expect((form.query('wt-input[name="stationName"]') as WtInput).value).toBe("Newer name");
    await state(form.button(), true);
    await form.edit("Submitted name");
    await state(form.button(), false);
  });
});

describe("The station editor", () => {
  const editorOf = (el: PrepStationsScreen) =>
    el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "prep-station-editor",
    );
  async function openEdit(overrides: Partial<PrepStationsApi> = {}) {
    const a = api({
      load: vi.fn().mockResolvedValue(ticketView),
      updateStation: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    });
    const el = await mount(a);
    q(el, '[data-test="edit-bar"]')!.click();
    await settle(el);
    await editorOf(el)!.updateComplete;
    return { el, a };
  }
  it("saves a station's name, printers and rest of order in one call and closes", async () => {
    const { el, a } = await openEdit();
    expect((q(el, "wt-combobox[name=printerIds]") as WtCombobox).values).toEqual(["old"]);
    await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Cocktail bar");
    await editSaveField(el, q(el, "wt-combobox[name=printerIds]")!, ["old", "next"]);
    q(el, "wt-switch[name=showsRestOfOrder]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { checked: true } }),
    );
    await settle(el);
    q(el, '[data-test="save-station-edit"]')!.click();
    await settle(el);
    expect(a.updateStation).toHaveBeenCalledExactlyOnceWith("bar", {
      name: "Cocktail bar",
      printerIds: ["old", "next"],
      showsRestOfOrder: true,
    });
    await vi.waitFor(() => expect(editorOf(el)).toBeNull());
  });
  it("puts a refused printer under Printers and keeps the editor open", async () => {
    const { el, a } = await openEdit({
      updateStation: vi.fn().mockRejectedValue({
        code: "printer.not_found",
        params: { printerId: "next" },
      }),
    });
    await editSaveField(el, q(el, "wt-combobox[name=printerIds]")!, ["next"]);
    q(el, '[data-test="save-station-edit"]')!.click();
    await settle(el);
    await editorOf(el)!.updateComplete;
    expect(a.updateStation).toHaveBeenCalledExactlyOnceWith("bar", { printerIds: ["next"] });
    expect((q(el, "wt-combobox[name=printerIds]") as WtCombobox).error).toBe(
      "One or more selected printers cannot be assigned.",
    );
    expect((q(el, 'wt-input[name="stationName"]') as WtInput).error).toBe("");
    expect(q(el, '[data-test="save-station-edit"]')!.hasAttribute("disabled")).toBe(false);
  });
  it("does not offer a deleted station for editing even if the stale snapshot names its printers", async () => {
    const { el, a } = await openEdit({
      load: vi.fn().mockResolvedValue({
        ...ticketView,
        stations: [...ticketView.stations, { ...upstairs, id: "retired", active: false }],
        stationPrinters: [
          ...ticketView.stationPrinters,
          { stationId: "retired", printerId: "next" },
        ],
      }),
    });
    expect(q(el, '[data-test="edit-retired"]')).toBeNull();
    expect(a.updateStation).not.toHaveBeenCalled();
  });
  it("Add station sends the printers chosen with the station", async () => {
    const a = api({
      load: vi.fn().mockResolvedValue(ticketView),
      createStation: vi.fn().mockResolvedValue({ id: "grill" }),
    });
    history.replaceState(null, "", "/prep-stations/view/stations");
    const push = vi.spyOn(history, "pushState");
    const el = await mount(a);
    q(el, '[data-test="new-station"]')!.click();
    await settle(el);
    const printers = q(el, "wt-combobox[name=printerIds]") as WtCombobox;
    expect(printers.label).toBe("Ticket printers");
    expect(printers.options.find((option) => option.value === "watcher")!.disabled).toBeUndefined();
    expect(printers.options.find((option) => option.value === "disabled")).toBeUndefined();
    await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Grill");
    await editSaveField(el, printers, ["next"]);
    q(el, '[data-test="save-station-edit"]')!.click();
    await settle(el);
    expect(a.createStation).toHaveBeenCalledExactlyOnceWith({
      ...DEFAULT_ADD_OPTIONS,
      name: "Grill",
      warmAfterMinutes: 5,
      overdueAfterMinutes: 10,
      forgottenAfterMinutes: 15,
      readyWarningAfterMinutes: 3,
      colour: "red",
      printerIds: ["next"],
    });
    await expect.poll(() => stationEditor(el)).toBeNull();
    expect(location.pathname).toBe("/prep-stations/view/stations");
    expect(push).not.toHaveBeenCalled();
  });
  it("Add station starts with the active printers every active station lists", async () => {
    const a = api({
      load: vi.fn().mockResolvedValue({
        ...ticketView,
        stations: [...ticketView.stations, { ...upstairs, id: "retired", active: false }],
        stationPrinters: [
          { stationId: "bar", printerId: "old" },
          { stationId: "bar", printerId: "disabled" },
          { stationId: "bar", printerId: "watcher" },
          { stationId: "upstairs", printerId: "watcher" },
          { stationId: "upstairs", printerId: "disabled" },
          { stationId: "upstairs", printerId: "next" },
        ],
      }),
      createStation: vi.fn().mockResolvedValue({ id: "grill" }),
    });
    const el = await mount(a);
    q(el, '[data-test="new-station"]')!.click();
    await settle(el);
    expect((q(el, "wt-combobox[name=printerIds]") as WtCombobox).values).toEqual(["watcher"]);
    expect(q(el, "wt-modal .form > p.note")?.textContent).toBe(
      "Starts with the printers every station uses. Keep your pass printer ticked so this station's dishes print on the pass ticket.",
    );
    await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Grill");
    q(el, '[data-test="save-station-edit"]')!.click();
    await settle(el);
    expect(a.createStation).toHaveBeenCalledExactlyOnceWith({
      ...DEFAULT_ADD_OPTIONS,
      name: "Grill",
      warmAfterMinutes: 5,
      overdueAfterMinutes: 10,
      forgottenAfterMinutes: 15,
      readyWarningAfterMinutes: 3,
      colour: "red",
      printerIds: ["watcher"],
    });
  });
  it("Add station starts with the one active station's active printers", async () => {
    const loaded = {
      ...ticketView,
      stations: [ticketView.stations[0]!, { ...upstairs, active: false }],
      stationPrinters: [
        { stationId: "bar", printerId: "watcher" },
        { stationId: "bar", printerId: "old" },
        { stationId: "bar", printerId: "disabled" },
        { stationId: "upstairs", printerId: "next" },
      ],
    };
    const el = await mount(api({ load: vi.fn().mockResolvedValue(loaded) }));
    q(el, '[data-test="new-station"]')!.click();
    await settle(el);
    expect((q(el, "wt-combobox[name=printerIds]") as WtCombobox).values).toEqual([
      "old",
      "watcher",
    ]);
    expect(q(el, "wt-modal .form > p.note")?.textContent).toBe(
      "Starts with the printers every station uses. Keep your pass printer ticked so this station's dishes print on the pass ticket.",
    );
  });
  it("Add station starts with no printers when no station is active or none share a printer", async () => {
    for (const loaded of [
      {
        ...ticketView,
        stations: ticketView.stations.map((station) => ({ ...station, active: false })),
        stationPrinters: [
          { stationId: "bar", printerId: "watcher" },
          { stationId: "upstairs", printerId: "watcher" },
        ],
      },
      {
        ...ticketView,
        stationPrinters: [
          { stationId: "bar", printerId: "old" },
          { stationId: "upstairs", printerId: "watcher" },
        ],
      },
    ]) {
      const el = await mount(api({ load: vi.fn().mockResolvedValue(loaded) }));
      q(el, '[data-test="new-station"]')!.click();
      await settle(el);
      expect((q(el, "wt-combobox[name=printerIds]") as WtCombobox).values).toEqual([]);
      expect(q(el, "wt-modal .form > p.note")).toBeNull();
      el.remove();
    }
  });
  it("ignores a departed editor's cancel and a departed Add station's printers", async () => {
    const { el, a } = await openEdit();
    const old = editorOf(el)!;
    const closed = editorClosed(el);
    q(el, '[data-test="cancel-station-edit"]')!.click();
    await closed;
    await vi.waitFor(() => expect(editorOf(el)).toBeNull());
    q(el, '[data-test="edit-bar"]')!.click();
    await settle(el);
    old.dispatchEvent(new CustomEvent("station-close", { bubbles: true, composed: true }));
    await settle(el);
    expect(editorOf(el)).not.toBeNull();
    const closedAgain = editorClosed(el);
    q(el, '[data-test="cancel-station-edit"]')!.click();
    await closedAgain;
    await vi.waitFor(() => expect(editorOf(el)).toBeNull());
    q(el, '[data-test="new-station"]')!.click();
    await settle(el);
    const departed = q(el, "wt-combobox[name=printerIds]")!;
    await cancelEditor(el);
    q(el, '[data-test="new-station"]')!.click();
    await settle(el);
    await editSaveField(el, departed, ["next"]);
    expect((q(el, "wt-combobox[name=printerIds]") as WtCombobox).values).toEqual([]);
    expect(q(el, '[data-test="save-station-edit"]')!.hasAttribute("disabled")).toBe(true);
    expect(a.createStation).not.toHaveBeenCalled();
  });
  it("Add station keeps a printer refusal until the printers change, and names hardware.manage", async () => {
    const a = api({
      load: vi.fn().mockResolvedValue(ticketView),
      createStation: vi.fn().mockRejectedValue({
        code: "authorization.not_permitted",
        params: { permission: "hardware.manage" },
      }),
    });
    const el = await mount(a);
    q(el, '[data-test="new-station"]')!.click();
    await settle(el);
    await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Grill");
    await editSaveField(el, q(el, "wt-combobox[name=printerIds]")!, ["next"]);
    q(el, '[data-test="save-station-edit"]')!.click();
    await settle(el);
    const printers = () => q(el, "wt-combobox[name=printerIds]") as WtCombobox;
    expect(printers().error).toBe("You can't change printers.");
    await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Grill two");
    expect(printers().error).toBe("You can't change printers.");
    await editSaveField(el, printers(), []);
    expect(printers().error).toBe("");
  });
  it("Add station puts a refused printer under its printers field", async () => {
    const a = api({
      load: vi.fn().mockResolvedValue(ticketView),
      createStation: vi.fn().mockRejectedValue({ code: "printer.not_found", params: {} }),
    });
    const el = await mount(a);
    q(el, '[data-test="new-station"]')!.click();
    await settle(el);
    await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Grill");
    await editSaveField(el, q(el, "wt-combobox[name=printerIds]")!, ["next"]);
    q(el, '[data-test="save-station-edit"]')!.click();
    await settle(el);
    expect((q(el, "wt-combobox[name=printerIds]") as WtCombobox).error).toBe(
      "One or more selected printers cannot be assigned.",
    );
    expect((q(el, 'wt-input[name="stationName"]') as WtInput).error).toBe("");
    expect(addActions(el).error).toBe("");
    expect(q(el, '[data-test="save-station-edit"]')!.hasAttribute("disabled")).toBe(false);
    await editSaveField(el, q(el, "wt-combobox[name=printerIds]")!, []);
    expect(addActions(el).error).toBe("");
  });
});

it("shows an open station without a scheduled closing time", async () => {
  setLocale("en");
  const { el } = await mountToday(
    withUpstairs(
      { open: true, why: "open" },
      { nextTransition: { weekday: 5, timeOfDay: "22:00", daysAhead: 0 } },
    ),
  );
  const row = stationRow(el, "upstairs");
  expect(row.querySelector('[part="station-status"]')).toBeNull();
  expect(row.textContent).not.toContain("22:00");
});

it.each([
  ["en", "Closed for today → Bar", "Switched off", "Today", "Routes"],
  ["es", "Cerrada por hoy → Bar", "Desactivada", "Hoy", "Rutas"],
  ["gl-ES", "Pechada por hoxe → Bar", "Desactivada", "Hoxe", "Rutas"],
  ["ca-ES", "Tancada per avui → Bar", "Desactivada", "Avui", "Rutes"],
  ["ca-ES-valencia", "Tancada per hui → Bar", "Desactivada", "Hui", "Rutes"],
] as const)(
  "keeps station closure notes beside their names without a Today column in %s",
  async (locale, closedNote, offNote, todayHeading, routesTab) => {
    setLocale(locale);
    const next = withUpstairs(
      { open: false, why: "closed_by_hand" },
      {
        today: "closed",
        closedSendsTo: "bar",
        fallbackStationId: "wrong-fallback",
      },
    );
    next.stations.push({ ...upstairs, id: "open", name: "Open kitchen" });
    next.stations.push({
      ...upstairs,
      id: "off",
      name: "Off kitchen",
      active: false,
    });
    next.routing.stationTimes.push({
      ...next.routing.stationTimes[1]!,
      stationId: "open",
      today: null,
      status: { open: true, why: "open" },
    });
    next.routing.stationTimes.push({
      ...next.routing.stationTimes[1]!,
      stationId: "off",
      status: { open: false, why: "switched_off" },
    });
    const { el } = await mountToday(next);
    const summary = stationTable(el)!;
    expect(
      [...summary.querySelectorAll("thead th")].map((th) =>
        (th.getAttribute("aria-label") ?? th.textContent)?.trim(),
      ),
    ).not.toContain(todayHeading);
    const rows = [...summary.querySelectorAll("tbody tr")];
    const cell = (name: string) =>
      rows
        .find(
          (row) =>
            row.querySelector('[part="name"], [part="disabled"]')?.textContent?.trim() === name,
        )!
        .querySelector("td")!;
    expect(cell("Upstairs bar").querySelector('[part="station-status"]')?.textContent?.trim()).toBe(
      closedNote,
    );
    expect(rows.some((row) => row.textContent?.includes("Off kitchen"))).toBe(false);
    expect(summary.textContent).not.toContain(offNote);
    expect(cell("Bar").querySelector('[part="station-status"]')).toBeNull();
    expect(cell("Open kitchen").querySelector('[part="station-status"]')).toBeNull();
    expect(cell("Upstairs bar").textContent).not.toContain("wrong-fallback");
    const closedCell = cell("Upstairs bar");
    const nameLeft = closedCell.querySelector('[part="name"]')!.getBoundingClientRect().left;
    const noteBounds = closedCell.querySelector('[part="station-status"]')!.getBoundingClientRect();
    expect(noteBounds.left).toBeGreaterThanOrEqual(nameLeft);
    expect(noteBounds.right).toBeLessThanOrEqual(closedCell.getBoundingClientRect().right);
    await expect.element(page.getByRole("tab", { name: routesTab, exact: true })).toBeVisible();
  },
);

it.each(["en", "es"] as const)(
  "A725 station rows omit retired service-times links in %s",
  async (locale) => {
    setLocale(locale);
    const loaded = withUpstairs({ open: false, why: "closed_by_hand" });
    loaded.stations.push(
      { ...upstairs, id: "terrace", name: "Terrace" },
      { ...upstairs, id: "disabled", name: "Disabled bar", active: false },
    );
    const el = await mount(api({ load: vi.fn().mockResolvedValue(loaded) }));
    await settle(el);
    expect(stationTable(el)!.querySelector('a[href^="/prep-stations/view/times"]')).toBeNull();
    const rows = [...stationTable(el)!.querySelectorAll("tbody tr")];
    expect(rows.map((row) => row.querySelector('[part="name"]')!.textContent?.trim())).toEqual([
      "Bar",
      "Terrace",
      "Upstairs bar",
    ]);
    expect(rows[0]!.querySelector('[part="badge"]')).toBeNull();
    expect(rows[2]!.textContent).toContain(
      locale === "en" ? "Closed for today → Bar" : "Cerrada por hoy → Bar",
    );
  },
);

describe("a printer deleted elsewhere while a form holds it", () => {
  const withoutNext: PrepStationsView = {
    ...ticketView,
    printers: ticketView.printers.filter((printer) => printer.id !== "next"),
  };
  const offered = (combo: WtCombobox) => combo.options.map((option) => option.value);
  const deleted = { code: "printer.not_found", params: { id: "next" } };
  const DROPPED = "A printer you chose was deleted.";

  it("the station editor re-reads after printer.not_found and no longer holds or offers it", async () => {
    setLocale("en");
    const load = vi.fn().mockResolvedValueOnce(ticketView).mockResolvedValue(withoutNext);
    const updateStation = vi.fn().mockRejectedValueOnce(deleted).mockResolvedValue(undefined);
    const { el } = await mountStations({ load, updateStation });
    await openPrinters(el);
    await pickPrinters(el, ["old", "next"]);
    editorSave(el).click();
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    await settleEditor(el);
    const combo = printersOf(el)!;
    expect(offered(combo)).not.toContain("next");
    expect(combo.values).toEqual(["old"]);
    expect(combo.shadowRoot!.querySelector(".value")!.textContent?.trim()).toBe("Old printer");
    expect(combo.error).toBe("");
    expect(editorMessage(el)).toBe(DROPPED);
    await pickPrinters(el, []);
    expect(editorMessage(el)).toBe("");
    editorSave(el).click();
    await vi.waitFor(() =>
      expect(updateStation).toHaveBeenLastCalledWith("bar", { printerIds: [] }),
    );
  });

  it("the station editor drops a printer another tab deleted, on the live read alone", async () => {
    const liveData = new LiveData();
    const load = vi.fn().mockResolvedValueOnce(ticketView).mockResolvedValue(withoutNext);
    const { el, a } = await mountStations({ liveData, load });
    await openPrinters(el);
    await pickPrinters(el, ["old", "next"]);
    liveData.invalidate([{ type: "printers", id: "next" }]);
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    await settleEditor(el);
    const combo = printersOf(el)!;
    expect(offered(combo)).not.toContain("next");
    expect(combo.values).toEqual(["old"]);
    expect(editorMessage(el)).toBe(DROPPED);
    expect(editorSave(el).disabled).toBe(true);
    expect(a.updateStation).not.toHaveBeenCalled();
  });

  it("the station editor stays unchanged when a printer the station already had is deleted", async () => {
    const liveData = new LiveData();
    const load = vi
      .fn()
      .mockResolvedValueOnce(ticketView)
      .mockResolvedValue({
        ...ticketView,
        printers: ticketView.printers.filter((printer) => printer.id !== "old"),
        stationPrinters: [],
      });
    const { el } = await mountStations({ liveData, load });
    await openPrinters(el);
    liveData.invalidate([{ type: "printers", id: "old" }]);
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    await settleEditor(el);
    expect(printersOf(el)!.values).toEqual([]);
    expect(editorSave(el).disabled).toBe(true);
    expect(stationEditor(el)!.dirty).toBe(false);
  });

  it("Add station re-reads after printer.not_found and saves without the deleted printer", async () => {
    setLocale("en");
    const load = vi.fn().mockResolvedValueOnce(ticketView).mockResolvedValue(withoutNext);
    const createStation = vi.fn().mockRejectedValueOnce(deleted).mockResolvedValue({ id: "grill" });
    const el = await mount(api({ load, createStation }));
    q(el, '[data-test="new-station"]')!.click();
    await settle(el);
    await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "Grill");
    await editSaveField(el, q(el, "wt-combobox[name=printerIds]")!, ["old", "next"]);
    q(el, '[data-test="save-station-edit"]')!.click();
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    await settle(el);
    const combo = q(el, "wt-combobox[name=printerIds]") as WtCombobox;
    expect(offered(combo)).not.toContain("next");
    expect(combo.values).toEqual(["old"]);
    expect(combo.shadowRoot!.querySelector(".value")!.textContent?.trim()).toBe("Old printer");
    expect(combo.error).toBe("");
    expect(addActions(el).error).toBe(DROPPED);
    expect(q(el, '[data-test="save-station-edit"]')!.hasAttribute("disabled")).toBe(false);
    q(el, '[data-test="save-station-edit"]')!.click();
    await vi.waitFor(() => expect(createStation).toHaveBeenCalledTimes(2));
    expect(createStation.mock.calls[1]![0]).toMatchObject({ name: "Grill", printerIds: ["old"] });
  });
});

it("permanent delete names current refusals and never offers a disposition", async () => {
  setLocale("en");
  const impact = {
    target: { id: "bar", name: "Bar" },
    refusals: [
      {
        code: "station.is_default",
        params: { stationId: "bar" },
        targets: [{ id: "bar", name: "Bar" }],
      },
    ],
    ends: [],
    removes: [],
  };
  const a = api({
    getStationDeleteImpact: vi.fn().mockResolvedValue(impact),
    deleteStation: vi.fn().mockResolvedValue(impact),
  });
  const el = await mount(a);
  const action = q(el, '[data-test="delete-bar"]');
  expect(action).not.toBeNull();
  action!.click();
  await settle(el);
  const dialog = el.shadowRoot!.querySelector("wt-delete-dialog")!;
  await dialog.updateComplete;
  expect(dialog.copy!.heading).toBe("Delete Bar?");
  expect(dialog.shadowRoot!.textContent?.replace(/\s+/g, " ")).toContain(
    "Choose another station for All categories, Every zone on Routes",
  );
  expect(dialog.shadowRoot!.querySelector("wt-combobox")).toBeNull();
  expect(
    dialog.shadowRoot!.querySelector('[data-test="delete-confirm"]')!.hasAttribute("disabled"),
  ).toBe(true);
  expect(a.deleteStation).not.toHaveBeenCalled();
});

it.each(["en", "es"] as const)("A725 Add station uses the shared popup in %s", async (locale) => {
  setLocale(locale);
  const a = api({
    load: vi.fn().mockResolvedValue(colouredView(["red", "orange", ["amber", false]])),
  });
  const el = await mount(a);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  const chooser = editorQ<HTMLElementTagNameMap["wt-colour-chooser"]>(el, "wt-colour-chooser");
  expect(chooser).not.toBeNull();
  await chooser!.updateComplete;
  expect(chooser!.name).toBe("colour");
  expect(chooser!.required).toBe(true);
  expect(chooser!.value).toBe("amber");
  expect(chooser!.choices.map(({ value }) => value)).toEqual([...CALENDAR_COLOURS]);
  expect(chooser!.choices.find(({ value }) => value === "orange")!.usedBy).toEqual(["Station 1"]);
  expect(chooser!.choices.find(({ value }) => value === "amber")!.usedBy).toEqual([]);
  const trigger = chooser!.shadowRoot!.querySelector<HTMLButtonElement>("button.trigger")!;
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  trigger.click();
  await chooser!.updateComplete;
  expect(
    chooser!.shadowRoot!.querySelector('[data-value="orange"]')!.getAttribute("aria-label"),
  ).toBe(locale === "en" ? "Orange, used by Station 1" : "Naranja, en uso por Station 1");
  const tile = chooser!.shadowRoot!.querySelector<HTMLButtonElement>('[data-value="teal"]')!;
  expect(tile.getBoundingClientRect().width).toBeGreaterThan(0);
  tile.click();
  await settle(el);
  await chooser!.updateComplete;
  expect(chooser!.value).toBe("teal");
  trigger.click();
  await chooser!.updateComplete;
  chooser!
    .shadowRoot!.querySelector('[data-value="teal"]')!
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
  await chooser!.updateComplete;
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(editorQ<HTMLElementTagNameMap["wt-modal"]>(el, "wt-modal")!.open).toBe(true);
  expect(chooser!.value).toBe("teal");
  q(el, 'wt-input[name="stationName"]')!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "Terrace" } }),
  );
  await settle(el);
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(a.createStation).toHaveBeenCalledExactlyOnceWith({
    ...DEFAULT_ADD_OPTIONS,
    name: "Terrace",
    colour: "teal",
    warmAfterMinutes: 5,
    overdueAfterMinutes: 10,
    forgottenAfterMinutes: 15,
    readyWarningAfterMinutes: 3,
  });
});

it("A725 Add station ignores a colour outside the station palette", async () => {
  const a = api();
  const el = await mount(a);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  const chooser = editorQ<HTMLElementTagNameMap["wt-colour-chooser"]>(el, "wt-colour-chooser")!;
  chooser.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: "invalid-colour" },
      bubbles: true,
      composed: true,
    }),
  );
  q(el, 'wt-input[name="stationName"]')!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "Terrace" } }),
  );
  await settle(el);
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(a.createStation).toHaveBeenCalledExactlyOnceWith({
    ...DEFAULT_ADD_OPTIONS,
    name: "Terrace",
    colour: "red",
    warmAfterMinutes: 5,
    overdueAfterMinutes: 10,
    forgottenAfterMinutes: 15,
    readyWarningAfterMinutes: 3,
  });
});

it("A725 ignores a colour event from a closed Add station opening", async () => {
  const a = api();
  const el = await mount(a);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  const previous = editorQ<HTMLElementTagNameMap["wt-colour-chooser"]>(el, "wt-colour-chooser")!;
  const modal = editorQ<HTMLElementTagNameMap["wt-modal"]>(el, "wt-modal")!;
  const closed = new Promise((resolve) =>
    modal.addEventListener("wt-close", resolve, { once: true }),
  );
  await modal.requestClose("cancel");
  await closed;
  await settle(el);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  const current = editorQ<HTMLElementTagNameMap["wt-colour-chooser"]>(el, "wt-colour-chooser")!;
  expect(current).not.toBe(previous);
  previous.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "teal" }, bubbles: true, composed: true }),
  );
  await settle(el);
  expect(current.value).toBe("red");
  q(el, 'wt-input[name="stationName"]')!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "Terrace" } }),
  );
  await settle(el);
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(a.createStation).toHaveBeenCalledExactlyOnceWith({
    ...DEFAULT_ADD_OPTIONS,
    name: "Terrace",
    colour: "red",
    warmAfterMinutes: 5,
    overdueAfterMinutes: 10,
    forgottenAfterMinutes: 15,
    readyWarningAfterMinutes: 3,
  });
});

it("A725 holds the colour popup closed while Add station is saving", async () => {
  let finish!: (value: { id: string }) => void;
  const createStation = vi.fn(
    () =>
      new Promise<{ id: string }>((resolve) => {
        finish = resolve;
      }),
  );
  const el = await mount(api({ createStation }));
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  const chooser = editorQ<HTMLElementTagNameMap["wt-colour-chooser"]>(el, "wt-colour-chooser")!;
  q(el, 'wt-input[name="stationName"]')!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "Terrace" } }),
  );
  await settle(el);
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(chooser.disabled).toBe(true);
  chooser.show();
  await chooser.updateComplete;
  expect(chooser.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
  finish({ id: "terrace" });
  await settle(el);
  expect(createStation).toHaveBeenCalledExactlyOnceWith({
    ...DEFAULT_ADD_OPTIONS,
    name: "Terrace",
    colour: "red",
    warmAfterMinutes: 5,
    overdueAfterMinutes: 10,
    forgottenAfterMinutes: 15,
    readyWarningAfterMinutes: 3,
  });
});

it("A725 lists Stations by name without Default badges or row grips", async () => {
  setLocale("en");
  const server = structuredClone(view);
  server.stations = [
    { ...view.stations[0]!, id: "zulu", name: "Zulu", isDefault: true },
    { ...view.stations[0]!, id: "bar", name: "Bar", isDefault: false },
    { ...view.stations[0]!, id: "alpha", name: "Alpha", isDefault: false },
    { ...view.stations[0]!, id: "gone", name: "A deleted", active: false },
  ];
  server.routing.defaultStationId = "zulu";
  const cells = structuredClone(server.routing.cells);
  const a = api({ load: vi.fn().mockResolvedValue(server) });
  expect("readStationHealth" in a).toBe(false);
  const el = await mount(a);
  await settle(el);
  const rows = [...stationTable(el)!.querySelectorAll("tbody tr")];
  expect(rows.map((row) => row.querySelector('[part="name"]')!.textContent)).toEqual([
    "Alpha",
    "Bar",
    "Zulu",
  ]);
  expect(rows.map((row) => row.querySelector('[part="badge"]')?.textContent?.trim() ?? "")).toEqual(
    ["", "", ""],
  );
  expect(stationTable(el)!.querySelector('[data-test^="drag-"]')).toBeNull();
  expect(q(el, '[data-test="station-order-status"]')).toBeNull();
  expect(server.routing.cells).toEqual(cells);
  expect(server.routing.defaultStationId).toBe("zulu");
  expect(a.updateStation).not.toHaveBeenCalled();
  expect(document.body.style.cursor).not.toBe("grabbing");
});

it.each(["en", "es"] as const)(
  "A725 replaces retired Times addresses with two Prep tabs in %s",
  async (locale) => {
    setLocale(locale);
    history.replaceState(null, "", "/prep-stations/view/times/station/bar?dev=1#saved");
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    const el = await mount(api());
    await settle(el);
    const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
    expect(tabs.value).toBe("stations");
    expect(tabs.items).toEqual(
      locale === "en"
        ? [
            { key: "stations", label: "Stations" },
            { key: "routing", label: "Routes" },
          ]
        : [
            { key: "stations", label: VENUE_SERVICE_STRINGS.es["prep.tab.stations"] },
            { key: "routing", label: VENUE_SERVICE_STRINGS.es["prep.tab.routing"] },
          ],
    );
    expect(location.pathname).toBe("/prep-stations/view/stations");
    expect(location.search).toBe("?dev=1");
    expect(location.hash).toBe("#saved");
    expect(push).not.toHaveBeenCalled();
    expect(writtenPaths(replace)).toEqual(["/prep-stations/view/stations"]);
    expect(el.shadowRoot!.querySelector('[slot="times"]')).toBeNull();
  },
);

it("A725 Add station has no manual order field and sends no retired key", async () => {
  const a = api();
  const el = await mount(a);
  await settle(el);
  q(el, '[data-test="new-station"]')!.click();
  await settle(el);
  expect(q(el, 'wt-input[name="displayOrder"]')).toBeNull();
  await editSaveField(el, q(el, 'wt-input[name="stationName"]')!, "A725 Kitchen");
  q(el, '[data-test="save-station-edit"]')!.click();
  await settle(el);
  expect(a.createStation).toHaveBeenCalledExactlyOnceWith({
    ...DEFAULT_ADD_OPTIONS,
    name: "A725 Kitchen",
    colour: "red",
    warmAfterMinutes: 5,
    overdueAfterMinutes: 10,
    forgottenAfterMinutes: 15,
    readyWarningAfterMinutes: 3,
  });
});

describe("A773 station policy: the pass coverage warning", () => {
  const gaps = [
    { stationId: "grill", stationName: "Grill", zoneId: "terrace", zoneName: "Terrace" },
    { stationId: "cold", stationName: "Cold", zoneId: "terrace", zoneName: "Terrace" },
    { stationId: "grill", stationName: "Grill", zoneId: null, zoneName: null },
  ];
  const warning = (el: PrepStationsScreen) =>
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="pass-coverage"]');
  const lines = (el: PrepStationsScreen) =>
    [...(warning(el)?.querySelectorAll("p") ?? [])].map((p) =>
      p.textContent?.replace(/\s+/g, " ").trim(),
    );
  const filled = (language: "en" | "es", key: string, values: Record<string, string>) =>
    Object.entries({ ...values, devices: VENUE_SERVICE_STRINGS[language]["prep.devices"] }).reduce(
      (text, [name, value]) => text.replace(`{${name}}`, value),
      (VENUE_SERVICE_STRINGS[language] as Record<string, string>)[key]!,
    );
  const passCoverageCalls = (a: PrepStationsApi) =>
    (a.readPassCoverage as ReturnType<typeof vi.fn>).mock.calls.length;

  it.each(["stations", "routing"])(
    "A773 station policy: draws one line per zone, above the tabs, on %s",
    async (tab) => {
      setLocale("en");
      history.replaceState(null, "", `/prep-stations/view/${tab}`);
      const el = await mount(api({ readPassCoverage: vi.fn().mockResolvedValue(gaps) }));
      await settle(el);
      expect(lines(el)).toEqual([
        "Nothing fires dishes from Grill and Cold in Terrace: no pass covers them there. Set one up under Devices.",
        "Nothing fires dishes from Grill that have no service zone: only a pass on every service zone covers them. Set one up under Devices.",
      ]);
      const section = warning(el)!;
      expect(section.getAttribute("role")).toBe("status");
      expect(section.classList.contains("warning")).toBe(true);
      for (const line of section.querySelectorAll("p")) {
        const link = line.querySelector("a")!;
        expect(link.textContent).toBe("Devices");
        expect(link.getAttribute("href")).toBe("/devices");
      }
      const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
      expect(section.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(
        el.shadowRoot!.querySelector("h1")!.compareDocumentPosition(section) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    },
  );

  it.each(["light", "dark"] as const)(
    "A773 station policy: the warning's Devices link reads the brand text colour in the %s theme",
    async (theme) => {
      const el = await mount(api({ readPassCoverage: vi.fn().mockResolvedValue(gaps) }), theme);
      await settle(el);
      const painted = document.createElement("span");
      painted.style.color = "var(--wt-color-primary-text)";
      el.parentElement!.append(painted);
      const brand = getComputedStyle(painted).color;
      painted.style.color = "LinkText";
      expect(brand, "the token resolves to a colour of its own").not.toBe(
        getComputedStyle(painted).color,
      );
      for (const link of warning(el)!.querySelectorAll("a"))
        expect(getComputedStyle(link).color).toBe(brand);
    },
  );

  it("A773 station policy: a station or zone name holding {devices} stays plain text", async () => {
    setLocale("en");
    const el = await mount(
      api({
        readPassCoverage: vi.fn().mockResolvedValue([
          {
            stationId: "odd",
            stationName: "{devices} {zone}",
            zoneId: "odd-zone",
            zoneName: "{devices}",
          },
        ]),
      }),
    );
    await settle(el);
    expect(lines(el)).toEqual([
      "Nothing fires dishes from {devices} {zone} in {devices}: no pass covers them there. Set one up under Devices.",
    ]);
    expect(warning(el)!.querySelectorAll("a")).toHaveLength(1);
  });

  const zonedView = (zones: PrepStationsView["zones"]) =>
    vi.fn().mockResolvedValue({ ...view, zones });
  const terraceAndHall = [
    { id: "terrace", name: "Terrace", active: true },
    { id: "hall", name: "Hall" },
  ];
  const gap = (stationId: string, stationName: string, zoneId: string | null) => ({
    stationId,
    stationName,
    zoneId,
    zoneName: zoneId === null ? null : zoneId === "hall" ? "Hall" : "Terrace",
  });

  it("A1320 a station uncovered in every active zone gets one line, drawn first, and its no-zone gap stays", async () => {
    setLocale("en");
    const el = await mount(
      api({
        load: zonedView(terraceAndHall),
        readPassCoverage: vi
          .fn()
          .mockResolvedValue([
            gap("grill", "Grill", "terrace"),
            gap("cold", "Cold", "terrace"),
            gap("grill", "Grill", "hall"),
            gap("grill", "Grill", null),
          ]),
      }),
    );
    await settle(el);
    expect(lines(el)).toEqual([
      "No pass covers Grill in any zone. Set one up under Devices.",
      "Nothing fires dishes from Cold in Terrace: no pass covers them there. Set one up under Devices.",
      "Nothing fires dishes from Grill that have no service zone: only a pass on every service zone covers them. Set one up under Devices.",
    ]);
    for (const line of warning(el)!.querySelectorAll("p")) {
      expect(line.querySelectorAll("a")).toHaveLength(1);
      expect(line.querySelector("a")!.textContent).toBe("Devices");
      expect(line.querySelector("a")!.getAttribute("href")).toBe("/devices");
    }
  });

  it.each(["en", "es"] as const)(
    "A1320 two stations uncovered in every zone share one line (%s)",
    async (locale) => {
      setLocale(locale);
      const el = await mount(
        api({
          load: zonedView(terraceAndHall),
          readPassCoverage: vi
            .fn()
            .mockResolvedValue([
              gap("grill", "Grill", "terrace"),
              gap("cold", "Cold", "terrace"),
              gap("grill", "Grill", "hall"),
              gap("cold", "Cold", "hall"),
            ]),
        }),
      );
      await settle(el);
      expect(lines(el)).toEqual([
        locale === "en"
          ? "No pass covers Grill and Cold in any zone. Set one up under Devices."
          : filled("es", "prep.pass_gap_every_zone", { stations: "Grill y Cold" }),
      ]);
    },
  );

  it("A1320 with one active zone a station uncovered there keeps the per-zone line", async () => {
    setLocale("en");
    const el = await mount(
      api({
        load: zonedView([{ id: "terrace", name: "Terrace", active: true }]),
        readPassCoverage: vi.fn().mockResolvedValue([gap("grill", "Grill", "terrace")]),
      }),
    );
    await settle(el);
    expect(lines(el)).toEqual([
      "Nothing fires dishes from Grill in Terrace: no pass covers them there. Set one up under Devices.",
    ]);
  });

  it("A1320 an inactive zone does not count towards every zone, and a gap in one is absorbed", async () => {
    setLocale("en");
    const el = await mount(
      api({
        load: zonedView([
          ...terraceAndHall,
          { id: "patio", name: "Patio", active: false },
          { id: "garden", name: "Garden", active: false },
        ]),
        readPassCoverage: vi
          .fn()
          .mockResolvedValue([
            gap("grill", "Grill", "terrace"),
            gap("grill", "Grill", "patio"),
            gap("grill", "Grill", "hall"),
          ]),
      }),
    );
    await settle(el);
    expect(lines(el)).toEqual(["No pass covers Grill in any zone. Set one up under Devices."]);
  });

  it("A1320 a station covered in one active zone keeps its per-zone lines", async () => {
    setLocale("en");
    const el = await mount(
      api({
        load: zonedView([...terraceAndHall, { id: "patio", name: "Patio" }]),
        readPassCoverage: vi
          .fn()
          .mockResolvedValue([gap("grill", "Grill", "terrace"), gap("grill", "Grill", "hall")]),
      }),
    );
    await settle(el);
    expect(lines(el)).toEqual([
      "Nothing fires dishes from Grill in Terrace: no pass covers them there. Set one up under Devices.",
      "Nothing fires dishes from Grill in Hall: no pass covers them there. Set one up under Devices.",
    ]);
  });

  it("A1320 two stations sharing a name are judged apart: only the one uncovered everywhere folds", async () => {
    setLocale("en");
    const el = await mount(
      api({
        load: zonedView(terraceAndHall),
        readPassCoverage: vi
          .fn()
          .mockResolvedValue([
            gap("grill-a", "Grill", "terrace"),
            gap("grill-b", "Grill", "terrace"),
            gap("grill-a", "Grill", "hall"),
          ]),
      }),
    );
    await settle(el);
    expect(lines(el)).toEqual([
      "No pass covers Grill in any zone. Set one up under Devices.",
      "Nothing fires dishes from Grill in Terrace: no pass covers them there. Set one up under Devices.",
    ]);
  });

  it("A1320 a station name holding {devices} stays plain text in the every-zone line", async () => {
    setLocale("en");
    const el = await mount(
      api({
        load: zonedView(terraceAndHall),
        readPassCoverage: vi
          .fn()
          .mockResolvedValue([
            gap("odd", "{devices} {zone}", "terrace"),
            gap("odd", "{devices} {zone}", "hall"),
          ]),
      }),
    );
    await settle(el);
    expect(lines(el)).toEqual([
      "No pass covers {devices} {zone} in any zone. Set one up under Devices.",
    ]);
    expect(warning(el)!.querySelectorAll("a")).toHaveLength(1);
  });

  it("A773 station policy: draws no warning when every waiting station is covered", async () => {
    const a = api();
    const el = await mount(a);
    await settle(el);
    expect(a.readPassCoverage).toHaveBeenCalled();
    expect(warning(el)).toBeNull();
  });

  it.each([
    ["ca-ES", "Grill i Cold"],
    ["ca-ES-valencia", "Grill i Cold"],
    ["gl-ES", "Grill e Cold"],
  ])("joins station names in the coverage warning in %s", async (locale, names) => {
    setLocale(locale);
    const el = await mount(api({ readPassCoverage: vi.fn().mockResolvedValue(gaps) }));
    await settle(el);
    expect(lines(el)[0]).toContain(names);
  });

  it("A773 station policy: draws the warning in Spanish", async () => {
    setLocale("es");
    const el = await mount(api({ readPassCoverage: vi.fn().mockResolvedValue(gaps) }));
    await settle(el);
    expect(lines(el)).toEqual([
      filled("es", "prep.pass_gap", { stations: "Grill y Cold", zone: "Terrace" }),
      filled("es", "prep.pass_gap_no_zone", { stations: "Grill" }),
    ]);
    expect(lines(el)[0]).toContain("Grill y Cold");
    expect(warning(el)!.querySelector("a")!.textContent).toBe(
      VENUE_SERVICE_STRINGS.es["prep.devices"],
    );
  });

  it("separates the two first read failures", async () => {
    const el = await mount(
      api({
        load: vi.fn().mockRejectedValue(new Error()),
        readPassCoverage: vi.fn().mockRejectedValue(new Error()),
      }),
    );
    await settle(el);
    const panels = el.shadowRoot!.querySelectorAll("[data-first-read-failed]");
    expect(panels).toHaveLength(2);
    expect(
      panels[1]!.getBoundingClientRect().top - panels[0]!.getBoundingClientRect().bottom,
    ).toBeCloseTo(12, 0);
  });

  it("keeps the loading shapes when coverage fails first", async () => {
    const el = await mount(
      api({
        load: () => new Promise(() => {}),
        readPassCoverage: vi.fn().mockRejectedValue({ code: "connection.failed" }),
      }),
    );
    await expect.poll(() => q(el, "wt-placeholder")).toBeTruthy();
    expect(warning(el)?.textContent).toContain(readStateCopy("en").unreachable);
  });

  it("one outage panel retries both routing and pass coverage", async () => {
    const offline = { code: "connection.failed" };
    const load = vi.fn().mockRejectedValueOnce(offline).mockResolvedValue(view);
    const readPassCoverage = vi
      .fn()
      .mockRejectedValueOnce(offline)
      .mockRejectedValueOnce(offline)
      .mockResolvedValue(gaps.slice(2));
    const el = await mount(api({ load, readPassCoverage }));
    await settle(el);
    const retries = () => el.shadowRoot!.querySelectorAll<HTMLElement>("[data-first-read-retry]");
    expect(retries()).toHaveLength(1);
    await userEvent.click(retries()[0]!);
    await vi.waitFor(() => expect(stationRow(el, "bar")).not.toBeNull());
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(retries()[0]!);
    await userEvent.click(retries()[0]!);
    await expect.poll(() => warning(el)?.textContent).toContain("Grill");
    expect(retries()).toHaveLength(0);
  });

  it("A773 station policy: a failed coverage read has its own line, which the routing read's failure and recovery leave alone", async () => {
    setLocale("en");
    const liveData = new LiveData();
    const load = vi.fn().mockResolvedValue(view);
    const readPassCoverage = vi.fn().mockRejectedValue({ code: "unexpected" });
    const a = api({ liveData, load, readPassCoverage });
    const el = await mount(a);
    await settle(el);
    const failed = "Which passes cover these stations could not be checked.";
    expect(warning(el)?.querySelector("[data-first-read-failed]")?.textContent).toContain(failed);
    expect(el.shadowRoot!.textContent).not.toContain("Prep stations could not be loaded.");
    expect(stationRow(el, "bar")).not.toBeNull();

    const loads = load.mock.calls.length;
    load.mockRejectedValueOnce({ code: "connection.failed" });
    liveData.invalidate([{ type: "routing_cells" }]);
    await vi.waitFor(() =>
      expect(q(el, '[role="alert"]:not([data-test=pass-coverage] *)')?.textContent).toContain(
        readStateCopy("en").unreachable,
      ),
    );
    expect(warning(el)?.querySelector("[data-first-read-failed]")?.textContent).toContain(failed);
    liveData.invalidate([{ type: "routing_cells" }]);
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(loads + 2));
    await vi.waitFor(() =>
      expect(q(el, '[role="alert"]:not([data-test=pass-coverage] *)')).toBeNull(),
    );
    expect(warning(el)?.querySelector("[data-first-read-failed]")?.textContent).toContain(failed);

    readPassCoverage.mockResolvedValue(gaps.slice(2));
    liveData.invalidate([{ type: "devices" }]);
    await vi.waitFor(() =>
      expect(lines(el)).toEqual([
        "Nothing fires dishes from Grill that have no service zone: only a pass on every service zone covers them. Set one up under Devices.",
      ]),
    );
  });

  it("A773 station policy: a coverage read that fails after a successful one replaces the gaps with its own line", async () => {
    setLocale("en");
    const liveData = new LiveData();
    const readPassCoverage = vi.fn().mockResolvedValue(gaps.slice(2));
    const load = vi.fn().mockResolvedValue(view);
    const el = await mount(api({ liveData, readPassCoverage, load }));
    await vi.waitFor(() =>
      expect(lines(el)).toEqual([
        "Nothing fires dishes from Grill that have no service zone: only a pass on every service zone covers them. Set one up under Devices.",
      ]),
    );
    readPassCoverage.mockRejectedValue({ code: "connection.failed" });
    liveData.invalidate([{ type: "devices" }]);
    await vi.waitFor(() =>
      expect(warning(el)?.textContent).toContain(readStateCopy("en").unreachable),
    );
    expect(el.shadowRoot!.textContent).not.toContain("Prep stations could not be loaded.");
    expect(warning(el)?.closest("[slot=stations]")).not.toBeNull();
    const loads = load.mock.calls.length;
    readPassCoverage.mockResolvedValue([]);
    await page.getByRole("button", { name: "Try again" }).click();
    await vi.waitFor(() => expect(warning(el)).toBeNull());
    expect(load).toHaveBeenCalledTimes(loads);
    expect(stationRow(el, "bar")).not.toBeNull();
  });

  it("A773 station policy: reads the coverage again after adding a station", async () => {
    const a = api();
    const el = await mount(a);
    await settle(el);
    const before = passCoverageCalls(a);
    q(el, '[data-test="new-station"]')!.click();
    await settle(el);
    q(el, 'wt-input[name="stationName"]')!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "Terrace" } }),
    );
    q(el, '[data-test="save-station-edit"]')!.click();
    await vi.waitFor(() => expect(a.createStation).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(passCoverageCalls(a)).toBe(before + 1));
  });

  it("A773 station policy: reads the coverage again after deleting a station", async () => {
    const a = api({ deleteStation: vi.fn().mockResolvedValue(undefined) });
    const el = await mount(a);
    await settle(el);
    const before = passCoverageCalls(a);
    q(el, '[data-test="edit-bar"]')!.click();
    await settle(el);
    q(el, '[data-test="delete-bar"]')!.click();
    await settle(el);
    q(el, '[data-test="delete-confirm"]')!.click();
    await vi.waitFor(() => expect(a.deleteStation).toHaveBeenCalledWith("bar"));
    await vi.waitFor(() => expect(passCoverageCalls(a)).toBe(before + 1));
  });

  it("A773 station policy: changing the Routes default does not read the coverage again", async () => {
    const a = api({
      load: vi.fn().mockResolvedValue(withTerraceStation()),
      setDefaultStation: vi.fn().mockResolvedValue(undefined),
    });
    const el = await mount(a);
    await settle(el);
    const coverage = passCoverageCalls(a);
    const loads = vi.mocked(a.load).mock.calls.length;
    await saveDefault(el, "terrace");
    await vi.waitFor(() => expect(vi.mocked(a.load).mock.calls.length).toBe(loads + 1));
    await settle(el);
    expect(a.setDefaultStation).toHaveBeenCalledExactlyOnceWith("terrace");
    expect(passCoverageCalls(a)).toBe(coverage);
  });

  it("A773 station policy: reads the coverage again after a station save", async () => {
    setLocale("en");
    const a = api({ updateStation: vi.fn().mockResolvedValue(undefined) });
    const el = await mount(a);
    await settle(el);
    q(el, '[data-test="edit-bar"]')!.click();
    await settle(el);
    const editor = el.shadowRoot!.querySelector("prep-station-editor")!;
    await editor.updateComplete;
    editor
      .shadowRoot!.querySelector("wt-switch[name=waitsForPass]")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
    await editor.updateComplete;
    const before = passCoverageCalls(a);
    editor.shadowRoot!.querySelector<HTMLElement>("[data-test=save-station-edit]")!.click();
    await vi.waitFor(() => expect(a.updateStation).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(passCoverageCalls(a)).toBe(before + 1));
  });

  it("A773 station policy: watches the tables the coverage read's configured half reads", () => {
    expect(QUERY_DEPENDENCIES["pass-coverage"]).toEqual([
      // the waiting stations and the active zones
      "kitchen_stations",
      "floor_zones",
      // the pass devices and their profiles' action and flag
      "devices",
      "device_profiles",
      // readDevicesKitchenScreens
      // readProfilesZones
      "departments",
    ]);
  });

  it("A773 station policy: a change to what coverage reads re-reads it once, leaving an open editor's switch changed", async () => {
    setLocale("en");
    const liveData = new LiveData();
    const observe = vi.spyOn(liveData, "observe");
    const a = api({ liveData });
    const el = await mount(a);
    await settle(el);
    const query = observe.mock.calls
      .map(([query]) => query)
      .find((query) => query.key === "venue-service:pass-coverage")!;
    expect(query.refreshMs).toBe(60_000);
    q(el, '[data-test="edit-bar"]')!.click();
    await settle(el);
    const editor = el.shadowRoot!.querySelector("prep-station-editor")!;
    await editor.updateComplete;
    const waits = () =>
      editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
        "wt-switch[name=waitsForPass]",
      )!;
    waits().dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
    await editor.updateComplete;
    // LiveData calls a read in the invalidation's microtask, so a read it starts has begun by the
    // next task, and a second one by the task after.
    const quiet = async () => {
      await settle(el);
      await settle(el);
    };
    for (const type of ["floor_zones", "device_profiles", "devices"]) {
      const before = passCoverageCalls(a);
      liveData.invalidate([{ type }]);
      await vi.waitFor(() => expect(passCoverageCalls(a)).toBe(before + 1));
      await quiet();
      expect(passCoverageCalls(a), `${type} reads once`).toBe(before + 1);
      expect(waits().checked, type).toBe(true);
    }
    const before = passCoverageCalls(a);
    liveData.invalidate([{ type: "ticket_items" }]);
    await quiet();
    expect(passCoverageCalls(a), "a ticket_items change reads nothing").toBe(before);
    liveData.invalidate([{ type: "devices" }]);
    await vi.waitFor(() => expect(passCoverageCalls(a)).toBe(before + 1));
  });

  it("refreshes pass coverage after a minute with no live connection", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const a = api({ liveData: new LiveData() });
      const el = await mount(a);
      await settle(el);
      const before = passCoverageCalls(a);
      await vi.advanceTimersByTimeAsync(60_000);
      await settle(el);
      expect(passCoverageCalls(a)).toBe(before + 1);
    } finally {
      vi.useRealTimers();
    }
  });
});

it("Routes repairs a missing default using active stations only, and respects read-only access", async () => {
  const next = structuredClone(view);
  next.routing.defaultStationId = null;
  next.routing.stations.push({ id: "gone", name: "Gone", active: false, colour: "blue" });
  const a = api({ load: vi.fn().mockResolvedValue(next) });
  const el = await mount(a);
  const editor = await openDefaultEditor(el);
  const field = editor.shadowRoot!.querySelector<WtCombobox>('wt-combobox[name="target"]')!;
  expect(field.required).toBe(true);
  expect(
    editor.shadowRoot!.querySelector('[data-test="route-explanation"]')?.textContent?.trim(),
  ).toBe("No default prep station is active.");
  expect(editor.shadowRoot!.querySelector('[data-test="add-line"]')).toBeNull();
  expect(editor.shadowRoot!.querySelector('[data-test="clear-cell"]')).toBeNull();
  expect(field.value).toBe("");
  expect(field.options.map(({ value }) => value)).toEqual(["station:bar"]);
  expect(q(el, '[data-test="default-repair"]')!.textContent).toContain(
    "Choose one so dishes with no route have a station to go to.",
  );
  await saveDefault(el, "bar");
  expect(a.setDefaultStation).toHaveBeenCalledExactlyOnceWith("bar");
  next.routing.canMakeDefault = false;
  const readOnly = await mount(api({ load: vi.fn().mockResolvedValue(next) }));
  expect(gridCombo((await routingGrid(readOnly))!, "all", "every")).toBeNull();
  expect(q(readOnly, '[data-test="default-repair"]')?.textContent?.trim()).toBe(
    "No default prep station is active.",
  );
});
