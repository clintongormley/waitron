import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtButton, WtFloorPlanCanvas, WtModal, WtSheet } from "@waitron/ui";
import { chooseOption, chooseOptions } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import "./floor-plan-editor.js";
import { deferred } from "../testing/backup-settings-evidence-fixture.js";
import type { FloorPlanEditor } from "./floor-plan-editor.js";
import type { DashboardApi, PlanPlacement } from "../api/client.js";
import type { FloorPlan } from "../api/venue-api.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { DASHBOARD_ICONS } from "../icons.js";
import { addTables, draftFromPlan, patchTable, type FloorPlanDraft } from "./floor-plan-draft.js";

const originalUrl = location.href;
let originalLocale = currentLocale();
beforeEach(() => {
  originalLocale = currentLocale();
  setLocale("en-GB");
});
afterEach(() => {
  setLocale(originalLocale);
  cleanupWidgets();
  history.replaceState(null, "", originalUrl);
});

const placement = { x: 2, y: 3, width: 8, height: 8, shape: "rect" as const, rotation: 0 };

function terrace(revision = 3): FloorPlan {
  return {
    zoneId: "z1",
    setId: "s1",
    setName: "Standard",
    departmentId: "dept",
    tableTypes: [{ id: "standard", name: "Standard", seats: 4 }],
    revision,
    savedAt: revision === 0 ? null : "2026-10-01T10:00:00.000Z",
    tables: [
      {
        id: "m1",
        liveTableId: "l1",
        label: "T1",
        shortName: null,
        seats: 4,
        fixed: false,
        placement,
        typeId: "standard",
        partIds: [],
        keptSize: null,
      },
      {
        id: "m2",
        liveTableId: "l2",
        label: "T2",
        shortName: null,
        seats: 2,
        fixed: false,
        placement: null,
        typeId: "standard",
        partIds: [],
        keptSize: null,
      },
    ],
  };
}

const bar: FloorPlan = {
  zoneId: "z2",
  setId: "s1",
  setName: "Standard",
  revision: 1,
  savedAt: "2026-10-01T10:00:00.000Z",
  tables: [
    {
      id: "b1",
      liveTableId: "l5",
      label: "B1",
      shortName: null,
      seats: 2,
      fixed: false,
      placement,
      typeId: "standard",
      partIds: [],
      keptSize: null,
    },
  ],
};

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    getFloorPlan: vi.fn((_setId: string, zoneId: string) =>
      Promise.resolve(zoneId === "z2" ? bar : terrace()),
    ),
    listZones: vi.fn().mockResolvedValue([
      { id: "z1", name: "Terrace", displayOrder: 0, active: true },
      { id: "z2", name: "Bar", displayOrder: 1, active: true },
    ]),
    listTables: vi.fn().mockResolvedValue([]),
    ...overrides,
  } as unknown as DashboardApi;
}

async function flush(el: FloorPlanEditor): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

async function open(
  api: DashboardApi = stubApi(),
  path = "/floor-plan/set/s1/zone/z1",
): Promise<FloorPlanEditor> {
  history.replaceState(null, "", path);
  const { el } = await mountWidget<FloorPlanEditor>("dashboard-floor-plan-editor", { api });
  await flush(el);
  return el;
}

const canvas = (el: FloorPlanEditor) =>
  el.shadowRoot!.querySelector<WtFloorPlanCanvas>("wt-floor-plan-canvas")!;
const button = (el: FloorPlanEditor, action: string) =>
  el.shadowRoot!.querySelector<WtButton>(`wt-button[data-action=${action}]`)!;
const heading = (el: FloorPlanEditor) => el.shadowRoot!.querySelector("h1")!.textContent!.trim();
const placed = (el: FloorPlanEditor, key: string) =>
  canvas(el).tables.find((t) => t.key === key)!.placement;

async function fromCanvas(el: FloorPlanEditor, type: string, detail: unknown): Promise<void> {
  canvas(el).dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  await el.updateComplete;
}

async function press(el: FloorPlanEditor, action: string): Promise<void> {
  button(el, action).click();
  await el.updateComplete;
}

function expectSaveQuiet(el: FloorPlanEditor): void {
  expect(button(el, "save").variant).toBe("secondary");
  expect(button(el, "save").disabled).toBe(true);
}

function expectSaveAwake(el: FloorPlanEditor): void {
  expect(button(el, "save").variant).toBe("primary");
  expect(button(el, "save").disabled).toBe(false);
}

it("opens the zone the URL names, headed with its name", async () => {
  const api = stubApi();
  const el = await open(api);
  expect(api.getFloorPlan).toHaveBeenCalledWith("s1", "z1");
  expect(api.listTables).toHaveBeenCalledWith({ includeDisabled: true });
  expect(heading(el)).toBe("Terrace · Standard");
});

it.each([
  [
    "en-GB",
    "Tables are shared by every set. Adding, editing or deleting one here does it in every set.",
  ],
  [
    "es-ES",
    "Las mesas son comunes a todos los conjuntos. Añadir, editar o eliminar una aquí lo hace en todos.",
  ],
])(
  "opens the set's layout the address names, titled zone · set, with the shared-tables line (%s)",
  async (locale, line) => {
    setLocale(locale);
    const dinner = { ...terrace(), setId: "s9", setName: "Dinner" };
    const api = stubApi({
      getFloorPlan: vi.fn().mockResolvedValue(dinner),
      listZones: vi
        .fn()
        .mockResolvedValue([{ id: "z1", name: "Inside", displayOrder: 0, active: true }]),
    });
    const el = await open(api, "/floor-plan/set/s9/zone/z1?back=%2Ffloor-plans");
    expect(api.getFloorPlan).toHaveBeenCalledWith("s9", "z1");
    expect(heading(el)).toBe("Inside · Dinner");
    const shared = el.shadowRoot!.querySelector("header h1 + [data-shared-tables]");
    expect(shared!.textContent!.trim()).toBe(line);
    expect(el.shadowRoot!.querySelector("a[data-action=close]")!.getAttribute("href")).toBe(
      "/floor-plans",
    );
  },
);

it("saves to the set and zone the address names", async () => {
  const save = vi.fn().mockResolvedValue({ revision: 4, ids: { m1: "m1", m2: "m2" } });
  const el = await open(
    stubApi({ saveFloorPlan: save } as Partial<DashboardApi>),
    "/floor-plan/set/s9/zone/z1",
  );
  await fromCanvas(el, "wt-table-move", { key: "m1", x: 5, y: 4 });
  await press(el, "save");
  await flush(el);
  expect(save).toHaveBeenCalledWith("s9", "z1", expect.objectContaining({ revision: 3 }));
});

it("an address naming no set opens nothing", async () => {
  const api = stubApi();
  const el = await open(api, "/floor-plan/zone/z1");
  expect(api.getFloorPlan).not.toHaveBeenCalled();
  expect(el.shadowRoot!.querySelector("wt-floor-plan-canvas")).toBeNull();
});

it.each(["floor_plan_set.not_found", "floor_plan_set.invalid"])(
  "a %s load shows the deleted zone's not-found state",
  async (code) => {
    const el = await open(stubApi({ getFloorPlan: vi.fn().mockRejectedValue({ code }) }));
    expect(el.shadowRoot!.querySelector("[data-load-error]")!.textContent!.trim()).toBe(
      "That zone no longer exists.",
    );
    expect(el.shadowRoot!.querySelector("wt-floor-plan-canvas")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-shared-tables]")).toBeNull();
    expect(el.shadowRoot!.querySelector("a[data-action=close]")).not.toBeNull();
  },
);

it("another set in the address loads that set's layout afresh", async () => {
  const getFloorPlan = vi.fn((setId: string) =>
    Promise.resolve({ ...terrace(), setId, setName: setId === "s2" ? "Dinner" : "Standard" }),
  );
  const el = await open(stubApi({ getFloorPlan } as Partial<DashboardApi>));
  await fromCanvas(el, "wt-table-move", { key: "m1", x: 5, y: 4 });
  history.pushState(null, "", "/floor-plan/set/s2/zone/z1");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await flush(el);
  expect(getFloorPlan).toHaveBeenLastCalledWith("s2", "z1");
  expect(heading(el)).toBe("Terrace · Dinner");
  expect(button(el, "undo").disabled).toBe(true);
  expectSaveQuiet(el);
});

it("heads a zone the zone list lacks as Floor plan", async () => {
  const el = await open(stubApi({ listZones: vi.fn().mockResolvedValue([]) }));
  expect(heading(el)).toBe("Floor plan");
});

it("draws the editor in an open full-window modal named after the zone", async () => {
  await viewport(1280, 800);
  const el = await open();
  const modal = el.shadowRoot!.querySelector<WtModal>("wt-modal[size=full]")!;
  expect(modal).not.toBeNull();
  expect(modal.open).toBe(true);
  expect(modal.getAttribute("aria-label")).toBe("Terrace · Standard");
  for (const part of ["header", "wt-floor-plan-canvas", ".side"])
    expect(modal.contains(el.shadowRoot!.querySelector(part))).toBe(true);
});

it("names the modal Floor plan for a zone the zone list lacks", async () => {
  const el = await open(stubApi({ listZones: vi.fn().mockResolvedValue([]) }));
  const modal = el.shadowRoot!.querySelector<WtModal>("wt-modal[size=full]")!;
  expect(modal.getAttribute("aria-label")).toBe("Floor plan");
});

it("keeps a load failure and its Cancel inside the modal", async () => {
  const el = await open(
    stubApi({
      getFloorPlan: vi.fn().mockRejectedValue({ code: "zone.not_found" }),
    }),
  );
  const modal = el.shadowRoot!.querySelector<WtModal>("wt-modal[size=full]")!;
  expect(modal.open).toBe(true);
  expect(modal.contains(el.shadowRoot!.querySelector("[data-load-error]"))).toBe(true);
  expect(modal.contains(el.shadowRoot!.querySelector("[data-action=close]"))).toBe(true);
});

it("draws placed tables and leaves unplaced ones off the canvas", async () => {
  const el = await open();
  expect(canvas(el).tables.map((t) => t.key)).toEqual(["m1"]);
  expect(canvas(el).tables[0]).toEqual({
    key: "m1",
    label: "T1",
    shortLabel: "T1",
    fixed: false,
    placement,
  });
});

it("gives the canvas each table's short name, and none while it is blank", async () => {
  const el = await open();
  for (const [shortName, shortLabel] of [
    [" Tz ", "Tz"],
    [" ", undefined],
  ]) {
    await fromCanvas(el, "floor-plan-change", {
      draft: patchTable(draftFromPlan(terrace()), "m1", { shortName: shortName! }),
    });
    expect(canvas(el).tables[0]!.shortLabel).toBe(shortLabel);
  }
});

it.each(["en-GB", "es-ES"])(
  "omits the save subtitle for a first and a saved plan (%s)",
  async (locale) => {
    setLocale(locale);
    for (const revision of [0, 3]) {
      const el = await open(
        stubApi({ getFloorPlan: vi.fn().mockResolvedValue(terrace(revision)) }),
      );
      expect(heading(el)).toBe("Terrace · Standard");
      expect(el.shadowRoot!.querySelector("[data-note]")).toBeNull();
      cleanupWidgets();
    }
  },
);

it.each([
  ["en-GB", "Undo", "Redo", "Close"],
  ["es-ES", "Deshacer", "Rehacer", "Cerrar"],
])(
  "draws Undo and Redo as round icon buttons named by their labels, and Close as a link on an unchanged plan (%s)",
  async (locale, undo, redo, close) => {
    setLocale(locale);
    const el = await open();
    for (const [action, name] of [
      ["undo", undo],
      ["redo", redo],
    ] as const) {
      const b = button(el, action);
      expect(b.shape).toBe("round");
      expect(b.variant).toBe("secondary");
      expect(b.getAttribute("aria-label")).toBe(name);
      expect(b.textContent!.trim()).toBe("");
      expect(b.querySelector(`wt-icon[name=${action}]`)).not.toBeNull();
      expect(DASHBOARD_ICONS[action]).toMatch(/^M/);
    }
    expect(el.shadowRoot!.querySelector("a[data-action=close]")!.textContent!.trim()).toBe(close);
  },
);

it("a move from the canvas changes the draft and wakes Save", async () => {
  const el = await open();
  expectSaveQuiet(el);
  await fromCanvas(el, "wt-table-move", { key: "m1", x: 5, y: 4 });
  expect(placed(el, "m1")).toMatchObject({ x: 5, y: 4 });
  expectSaveAwake(el);
});

it("Undo puts the move back and quiets Save; Redo brings it back", async () => {
  const el = await open();
  expect(button(el, "undo").disabled).toBe(true);
  expect(button(el, "redo").disabled).toBe(true);
  await fromCanvas(el, "wt-table-move", { key: "m1", x: 5, y: 4 });
  expect(button(el, "undo").disabled).toBe(false);
  await press(el, "undo");
  expect(placed(el, "m1")!.x).toBe(2);
  expectSaveQuiet(el);
  expect(button(el, "undo").disabled).toBe(true);
  expect(button(el, "redo").disabled).toBe(false);
  await press(el, "redo");
  expect(placed(el, "m1")!.x).toBe(5);
  expectSaveAwake(el);
  expect(button(el, "redo").disabled).toBe(true);
});

it("a change after Undo empties Redo", async () => {
  const el = await open();
  await fromCanvas(el, "wt-table-move", { key: "m1", x: 5, y: 4 });
  await press(el, "undo");
  await fromCanvas(el, "wt-table-rotate", { key: "m1", rotation: 90 });
  expect(button(el, "redo").disabled).toBe(true);
});

it("a turn from the canvas turns the table", async () => {
  const el = await open();
  await fromCanvas(el, "wt-table-rotate", { key: "m1", rotation: 90 });
  expect(placed(el, "m1")!.rotation).toBe(90);
  expectSaveAwake(el);
});

it("a turn from the canvas that steps the table in keeps its x and y, and one Undo puts all three back", async () => {
  const el = await open();
  const before = { ...placed(el, "m1") };
  await fromCanvas(el, "wt-table-rotate", { key: "m1", rotation: 15, x: 1, y: 1 });
  expect(placed(el, "m1")).toMatchObject({ rotation: 15, x: 1, y: 1 });
  await press(el, "undo");
  expect(placed(el, "m1")).toEqual(before);
  expect(button(el, "undo").disabled).toBe(true);
});

it("a resize from the canvas changes the draft, wakes Save and is one Undo step each", async () => {
  const el = await open();
  expectSaveQuiet(el);
  await fromCanvas(el, "wt-table-resize", { key: "m1", x: 1, y: 3, width: 9, height: 8 });
  expect(placed(el, "m1")).toMatchObject({ x: 1, y: 3, width: 9, height: 8, rotation: 0 });
  expectSaveAwake(el);
  await fromCanvas(el, "wt-table-resize", { key: "m1", x: 1, y: 3, width: 9, height: 10 });
  expect(placed(el, "m1")).toMatchObject({ x: 1, y: 3, width: 9, height: 10 });
  await press(el, "undo");
  expect(placed(el, "m1")).toMatchObject({ x: 1, y: 3, width: 9, height: 8 });
  expectSaveAwake(el);
  await press(el, "undo");
  expect(placed(el, "m1")).toMatchObject({ x: 2, y: 3, width: 8, height: 8 });
  expectSaveQuiet(el);
  expect(button(el, "undo").disabled).toBe(true);
});

it("selecting a table is not a change", async () => {
  const el = await open();
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  expect(canvas(el).selected).toBe("m1");
  expectSaveQuiet(el);
  expect(button(el, "undo").disabled).toBe(true);
});

it("a move of a table the draft does not have adds no step", async () => {
  const el = await open();
  await fromCanvas(el, "wt-table-move", { key: "m9", x: 5, y: 4 });
  await fromCanvas(el, "wt-table-move", { key: "m1", x: 5, y: 4 });
  await press(el, "undo");
  expect(button(el, "undo").disabled).toBe(true);
});

it("takes a panel's change and merges typing", async () => {
  const el = await open();
  const d = draftFromPlan(terrace());
  await fromCanvas(el, "floor-plan-change", {
    draft: patchTable(d, "m1", { label: "T1a" }),
    mergeKey: "label:m1",
  });
  await fromCanvas(el, "floor-plan-change", {
    draft: patchTable(d, "m1", { label: "T1ab" }),
    mergeKey: "label:m1",
  });
  expect(canvas(el).tables[0]!.label).toBe("T1ab");
  await press(el, "undo");
  expect(canvas(el).tables[0]!.label).toBe("T1");
  expect(button(el, "undo").disabled).toBe(true);
});

it("takes a panel's selection", async () => {
  const el = await open();
  await fromCanvas(el, "floor-plan-select", { key: "m1" });
  expect(canvas(el).selected).toBe("m1");
  await fromCanvas(el, "floor-plan-select", { key: null });
  expect(canvas(el).selected).toBeNull();
});

it("Undo that removes the selected table clears the selection", async () => {
  const el = await open();
  let n = 0;
  const added: FloorPlanDraft = addTables(
    draftFromPlan(terrace()),
    [{ label: "T3", typeId: "standard", seats: 2, fixed: false }],
    () => `new:${++n}`,
  );
  await fromCanvas(el, "floor-plan-change", { draft: added });
  await fromCanvas(el, "floor-plan-select", { key: "new:1" });
  await press(el, "undo");
  expect(canvas(el).selected).toBeNull();
});

it("Undo keeps the selection of a table it does not remove", async () => {
  const el = await open();
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  await fromCanvas(el, "wt-table-move", { key: "m1", x: 5, y: 4 });
  await press(el, "undo");
  expect(canvas(el).selected).toBe("m1");
});

it("another zone in the address loads that zone afresh", async () => {
  const api = stubApi();
  const el = await open(api);
  await fromCanvas(el, "wt-table-move", { key: "m1", x: 5, y: 4 });
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  history.pushState(null, "", "/floor-plan/set/s1/zone/z2");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await flush(el);
  expect(api.getFloorPlan).toHaveBeenLastCalledWith("s1", "z2");
  expect(heading(el)).toBe("Bar · Standard");
  expect(canvas(el).tables.map((t) => t.key)).toEqual(["b1"]);
  expect(canvas(el).selected).toBeNull();
  expect(button(el, "undo").disabled).toBe(true);
  expectSaveQuiet(el);
});

it("a late answer for the zone it left is dropped", async () => {
  let answerTerrace!: (plan: FloorPlan) => void;
  const api = stubApi({
    getFloorPlan: vi.fn((_setId: string, zoneId: string) =>
      zoneId === "z2"
        ? Promise.resolve(bar)
        : new Promise<FloorPlan>((resolve) => {
            answerTerrace = resolve;
          }),
    ) as DashboardApi["getFloorPlan"],
  });
  const el = await open(api);
  history.pushState(null, "", "/floor-plan/set/s1/zone/z2");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await flush(el);
  expect(heading(el)).toBe("Bar · Standard");
  answerTerrace(terrace());
  await flush(el);
  expect(heading(el)).toBe("Bar · Standard");
  expect(canvas(el).tables.map((t) => t.key)).toEqual(["b1"]);
});

it("shows grey shapes until the plan arrives, then opens the canvas", async () => {
  const plan = deferred<FloorPlan>();
  const el = await open(stubApi({ getFloorPlan: () => plan.promise }));
  const shapes = () => el.shadowRoot!.querySelector("wt-placeholder");
  await expect.poll(() => shapes()?.checkVisibility()).toBe(true);
  plan.resolve(terrace());
  await expect.poll(() => canvas(el)).not.toBeNull();
  expect(shapes()).toBeNull();
});

it("a load failure shows its sentence and no canvas", async () => {
  const el = await open(
    stubApi({
      getFloorPlan: vi.fn().mockRejectedValue({ code: "zone.not_found" }),
    }),
  );
  expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull();
  expect(
    el.shadowRoot!.querySelector("[data-load-error] .form-message[role=alert]"),
  ).not.toBeNull();
  expect(el.shadowRoot!.querySelector("[data-load-error]")!.textContent!.trim()).toBe(
    "That zone no longer exists.",
  );
  expect(el.shadowRoot!.querySelector("wt-floor-plan-canvas")).toBeNull();
  expect(el.shadowRoot!.querySelector("a[data-action=close]")).not.toBeNull();
});

it("a failed read shows the couldn't-load panel, and Try again opens the layout with focus on the heading", async () => {
  const getFloorPlan = vi
    .fn()
    .mockRejectedValueOnce({ code: "server.internal" })
    .mockResolvedValue(terrace());
  const el = await open(stubApi({ getFloorPlan }));
  const root = el.shadowRoot!;
  const panel = () => root.querySelector("[data-load-error]");
  const retry = () =>
    panel()?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-first-read-retry]");
  await expect.poll(() => retry()).toBeTruthy();
  expect(panel()!.querySelector("[role=alert]")?.textContent?.trim()).toBe(
    t("floor_plan_editor.load_error"),
  );
  expect(root.querySelector("wt-floor-plan-canvas")).toBeNull();
  retry()!.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => root.querySelector("wt-floor-plan-canvas")).not.toBeNull();
  expect(getFloorPlan).toHaveBeenLastCalledWith("s1", "z1");
  expect(panel()).toBeNull();
  expect(heading(el)).toBe("Terrace · Standard");
  expect(document.activeElement).not.toBe(document.body);
  expect(root.activeElement).toBe(root.querySelector("h1"));
});

it("Cancel links to the way back, or to / when it is not a dashboard path", async () => {
  const close = (el: FloorPlanEditor) =>
    el.shadowRoot!.querySelector("a[data-action=close]")!.getAttribute("href");
  const back = await open(stubApi(), "/floor-plan/set/s1/zone/z1?back=%2Foverview");
  expect(close(back)).toBe("/overview");
  cleanupWidgets();
  const evil = await open(
    stubApi(),
    `/floor-plan/set/s1/zone/z1?back=${encodeURIComponent("https://evil.example/")}`,
  );
  expect(close(evil)).toBe("/");
  cleanupWidgets();
  const elsewhere = await open(stubApi(), "/floor-plan/set/s1/zone/z1?back=%2Fapp%2F");
  expect(close(elsewhere)).toBe("/");
  cleanupWidgets();
  const unparsable = await open(
    stubApi(),
    `/floor-plan/set/s1/zone/z1?back=${encodeURIComponent("http://[")}`,
  );
  expect(close(unparsable)).toBe("/");
  cleanupWidgets();
  const none = await open();
  expect(close(none)).toBe("/");
});

it("takes its draft scope again when put back in the page", async () => {
  const el = await open();
  await fromCanvas(el, "wt-table-move", { key: "m1", x: 5, y: 4 });
  const parent = el.parentNode!;
  el.remove();
  await el.updateComplete;
  parent.append(el);
  await el.updateComplete;
  expectSaveAwake(el);
  await press(el, "undo");
  expectSaveQuiet(el);
});

it("names the canvas's fixed tables and turn handle in the dashboard's language", async () => {
  setLocale("es-ES");
  const plan = terrace();
  plan.tables[0] = { ...plan.tables[0]!, fixed: true };
  const el = await open(
    stubApi({ getFloorPlan: vi.fn().mockResolvedValue(plan) as DashboardApi["getFloorPlan"] }),
  );
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  await canvas(el).updateComplete;
  const root = canvas(el).shadowRoot!;
  expect(root.querySelector(".table[data-key=m1]")!.getAttribute("aria-label")).toBe("T1, Fija");
  expect(root.querySelector(".rotate-handle")!.getAttribute("aria-label")).toBe("Girar T1");
  expect(root.querySelector("#keys")!.textContent).toBe(
    "Las flechas la mueven. Mayús y las flechas cambian su tamaño.",
  );
  expect(canvas(el).copy.size).toBe("{width} por {height}");
});

it("a live language switch renames the canvas's fixed tables and turn handle", async () => {
  const plan = terrace();
  plan.tables[0] = { ...plan.tables[0]!, fixed: true };
  const el = await open(
    stubApi({ getFloorPlan: vi.fn().mockResolvedValue(plan) as DashboardApi["getFloorPlan"] }),
  );
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  await canvas(el).updateComplete;
  const root = canvas(el).shadowRoot!;
  const marker = () => root.querySelector(".table[data-key=m1]")!.getAttribute("aria-label");
  const handle = () => root.querySelector(".rotate-handle")!.getAttribute("aria-label");
  const keys = () => root.querySelector("#keys")!.textContent;
  expect([marker(), handle()]).toEqual(["T1, Fixed", "Rotate T1"]);
  expect(keys()).toBe("Arrow keys move it. Shift and arrow keys resize it.");
  expect(canvas(el).copy.size).toBe("{width} by {height}");
  setLocale("es-ES");
  await el.updateComplete;
  await canvas(el).updateComplete;
  expect(marker()).toBe("T1, Fija");
  expect(handle()).toBe("Girar T1");
  expect(keys()).toBe("Las flechas la mueven. Mayús y las flechas cambian su tamaño.");
  expect(canvas(el).copy.size).toBe("{width} por {height}");
});

it("a change of selection hands the canvas the same tables and copy", async () => {
  const el = await open();
  const tables = canvas(el).tables;
  const copy = canvas(el).copy;
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  expect(canvas(el).tables).toBe(tables);
  expect(canvas(el).copy).toBe(copy);
});

it("a late answer for a zone it left for no zone is dropped", async () => {
  let answerTerrace!: (plan: FloorPlan) => void;
  const api = stubApi({
    getFloorPlan: vi.fn(
      () =>
        new Promise<FloorPlan>((resolve) => {
          answerTerrace = resolve;
        }),
    ) as DashboardApi["getFloorPlan"],
  });
  const el = await open(api);
  history.pushState(null, "", "/floor-plan");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await flush(el);
  answerTerrace(terrace());
  await flush(el);
  expect(el.shadowRoot!.querySelector("wt-floor-plan-canvas")).toBeNull();
  expect(heading(el)).toBe("Floor plan");
});

it("a late failure for the zone it left is dropped", async () => {
  let failTerrace!: (error: unknown) => void;
  const api = stubApi({
    getFloorPlan: vi.fn((_setId: string, zoneId: string) =>
      zoneId === "z2"
        ? Promise.resolve(bar)
        : new Promise<FloorPlan>((_, reject) => {
            failTerrace = reject;
          }),
    ) as DashboardApi["getFloorPlan"],
  });
  const el = await open(api);
  history.pushState(null, "", "/floor-plan/set/s1/zone/z2");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await flush(el);
  failTerrace({ code: "zone.not_found" });
  await flush(el);
  expect(el.shadowRoot!.querySelector("[data-load-error]")).toBeNull();
  expect(canvas(el).tables.map((t) => t.key)).toEqual(["b1"]);
});

async function viewport(width: number, height: number): Promise<void> {
  const before = [window.innerWidth, window.innerHeight] as const;
  await page.viewport(width, height);
  onTestFinished(() => page.viewport(...before));
}

const sheet = (el: FloorPlanEditor) => el.shadowRoot!.querySelector<WtSheet>("wt-sheet");

it("puts the panel beside the canvas at 1280 px and in a collapsed sheet at 390 px", async () => {
  await viewport(1280, 800);
  const el = await open();
  await expect
    .poll(() => el.shadowRoot!.querySelector(".side floor-plan-tables-panel"))
    .not.toBeNull();
  expect(sheet(el)).toBeNull();
  await page.viewport(390, 844);
  await expect.poll(() => sheet(el)).not.toBeNull();
  expect(sheet(el)!.querySelector("floor-plan-tables-panel")).not.toBeNull();
  expect(el.shadowRoot!.querySelector(".side")).toBeNull();
  expect(sheet(el)!.expanded).toBe(false);
  expect(sheet(el)!.heading).toBe("Tables");
});

it.each(["en-GB", "es-ES"] as const)(
  "at 1280 px in %s puts the Add buttons at the top of the side column",
  async (locale) => {
    setLocale(locale);
    await viewport(1280, 800);
    const el = await open();
    await expect.poll(() => el.shadowRoot!.querySelector(".side")).not.toBeNull();
    const column = el.shadowRoot!.querySelector<HTMLElement>(".side")!;
    const foot = column
      .querySelector("floor-plan-tables-panel")!
      .shadowRoot!.querySelector<HTMLElement>(".foot")!;
    expect(foot.querySelector("wt-button[data-action=add-tables]")).not.toBeNull();
    expect(column.scrollHeight).toBe(column.clientHeight);
    expect(foot.getBoundingClientRect().top).toBeCloseTo(column.getBoundingClientRect().top, 0);
  },
);

it("the sheet's heading names the selected table", async () => {
  await viewport(390, 844);
  const el = await open();
  await expect.poll(() => sheet(el)).not.toBeNull();
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  expect(sheet(el)!.heading).toBe("T1");
});

it("keeps the same canvas when the page narrows past 600 px", async () => {
  await viewport(1280, 800);
  const el = await open();
  await expect.poll(() => el.shadowRoot!.querySelector("floor-plan-tables-panel")).not.toBeNull();
  const before = canvas(el);
  await page.viewport(390, 844);
  await expect.poll(() => sheet(el)).not.toBeNull();
  expect(canvas(el)).toBe(before);
});

it("tells the panel when it sits in the sheet", async () => {
  await viewport(390, 844);
  const el = await open();
  await expect.poll(() => sheet(el)).not.toBeNull();
  expect(
    sheet(el)!.querySelector<HTMLElement & { inSheet: boolean }>("floor-plan-tables-panel")!
      .inSheet,
  ).toBe(true);
});

const modalBody = (el: FloorPlanEditor) =>
  el.shadowRoot!.querySelector<WtModal>("wt-modal[size=full]")!.shadowRoot!.querySelector(".body")!;

it("at 1280 px fills the modal's height with the canvas and a side column as tall", async () => {
  await viewport(1280, 800);
  const el = await open();
  await expect.poll(() => el.shadowRoot!.querySelector(".side")).not.toBeNull();
  const space = parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-5"));
  const body = modalBody(el).getBoundingClientRect();
  const box = canvas(el).getBoundingClientRect();
  const side = el.shadowRoot!.querySelector(".side")!.getBoundingClientRect();
  expect(body.bottom - box.bottom).toBeLessThanOrEqual(space + 0.5);
  expect(Math.abs(side.height - box.height)).toBeLessThanOrEqual(0.5);
});

it("decides the sheet by the modal's width, not the width of the page around the editor", async () => {
  await viewport(1280, 800);
  const el = await open();
  el.parentElement!.style.width = "500px";
  await frames(3);
  await el.updateComplete;
  expect(sheet(el)).toBeNull();
  expect(el.shadowRoot!.querySelector(".side")).not.toBeNull();
});

it("at 390 px docks the sheet over the bottom of the canvas, and nothing else scrolls", async () => {
  await viewport(390, 844);
  const el = await open(lowApi(42));
  await expect.poll(() => sheet(el)).not.toBeNull();
  const body = modalBody(el);
  for (const step of ["collapsed", "expanded"]) {
    if (step === "expanded") await expandSheet(el);
    await frames(2);
    const box = canvas(el).getBoundingClientRect();
    const docked = sheet(el)!.getBoundingClientRect();
    expect(Math.abs(docked.bottom - box.bottom), step).toBeLessThanOrEqual(0.5);
    expect(docked.top, step).toBeGreaterThan(box.top);
    expect(body.scrollHeight, step).toBe(body.clientHeight);
  }
});

/** Terrace with T1 and T2 low on the canvas, where an expanded sheet at 390 × 844 covers them. */
const lowApi = (reserve = 0) =>
  stubApi({
    getFloorPlan: vi.fn().mockResolvedValue({
      ...terrace(),
      tables: [
        ...terrace().tables.map((t) => ({
          ...t,
          placement: { ...placement, y: t.id === "m1" ? 40 : 70 },
        })),
        ...Array.from({ length: reserve }, (_, i) => ({
          ...terrace().tables[0]!,
          id: "spare" + i,
          liveTableId: "reserve" + i,
          label: "Table " + i,
          placement: null,
        })),
      ],
    }),
  });

/** Whether what the canvas draws for `key` (its box, handle and reason) sits between the canvas's
 *  visible top and the sheet's top. */
function aboveSheet(el: FloorPlanEditor, key: string): boolean {
  const root = canvas(el).shadowRoot!;
  const parts = [
    ...[...root.querySelectorAll<HTMLElement>("[data-key]")].filter((n) => n.dataset.key === key),
    ...root.querySelectorAll(".rotate-handle"),
  ].map((n) => n.getBoundingClientRect());
  const viewTop = Math.max(0, root.querySelector(".viewport")!.getBoundingClientRect().top);
  const sheetTop = sheet(el)!.getBoundingClientRect().top;
  return (
    parts.length > 0 &&
    Math.max(...parts.map((r) => r.bottom)) <= sheetTop + 0.5 &&
    Math.min(...parts.map((r) => r.top)) >= viewTop - 0.5
  );
}

async function expandSheet(el: FloorPlanEditor): Promise<void> {
  sheet(el)!.shadowRoot!.querySelector<HTMLElement>("button")!.click();
  await el.updateComplete;
}

it("at 390 px scrolls a table selected under the open sheet up above it", async () => {
  await viewport(390, 844);
  const el = await open(lowApi());
  await expect.poll(() => sheet(el)).not.toBeNull();
  await expandSheet(el);
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  await expect.poll(() => aboveSheet(el, "m1")).toBe(true);
});

it("at 390 px scrolls the selected table above the sheet when the sheet opens", async () => {
  await viewport(390, 844);
  const el = await open(lowApi());
  await expect.poll(() => sheet(el)).not.toBeNull();
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  await expect.poll(() => aboveSheet(el, "m1")).toBe(true);
  await expandSheet(el);
  await expect.poll(() => aboveSheet(el, "m1")).toBe(true);
});

it("at 390 px lifts the selected table above the sheet the user taps open", async () => {
  await viewport(390, 844);
  const el = await open(lowApi());
  await expect.poll(() => sheet(el)).not.toBeNull();
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  await userEvent.click(sheet(el)!.shadowRoot!.querySelector<HTMLElement>("button")!);
  await expect.poll(() => sheet(el)!.expanded).toBe(true);
  await expect.poll(() => aboveSheet(el, "m1")).toBe(true);
});

it("at 390 px scrolls each newly selected table above the open sheet", async () => {
  await viewport(390, 844);
  const el = await open(lowApi());
  await expect.poll(() => sheet(el)).not.toBeNull();
  await expandSheet(el);
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  await expect.poll(() => aboveSheet(el, "m1")).toBe(true);
  expect(aboveSheet(el, "m2")).toBe(false);
  await fromCanvas(el, "wt-table-select", { key: "m2" });
  await expect.poll(() => aboveSheet(el, "m2")).toBe(true);
});

it("at 390 px keeps the selected table above the sheet when the sheet grows before the user scrolls", async () => {
  await viewport(390, 844);
  const el = await open(lowApi());
  await expect.poll(() => sheet(el)).not.toBeNull();
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  await expect.poll(() => aboveSheet(el, "m1")).toBe(true);
  sheet(el)!.style.paddingTop = "400px";
  await expect.poll(() => aboveSheet(el, "m1")).toBe(true);
});

it("at 390 px lifts a table above the open sheet by scrolling the canvas, never the page", async () => {
  await viewport(390, 844);
  const el = await open(lowApi());
  await expect.poll(() => sheet(el)).not.toBeNull();
  await expandSheet(el);
  await fromCanvas(el, "wt-table-select", { key: "m2" });
  await expect.poll(() => aboveSheet(el, "m2")).toBe(true);
  expect(window.scrollY).toBe(0);
  expect(button(el, "save").getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
});

async function frames(n: number): Promise<void> {
  for (let i = 0; i < n; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
}

it("at 390 px leaves the user's own pan alone when the sheet grows after it", async () => {
  await viewport(390, 844);
  const el = await open(lowApi());
  await expect.poll(() => sheet(el)).not.toBeNull();
  await expandSheet(el);
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  await expect.poll(() => aboveSheet(el, "m1")).toBe(true);
  const view = canvas(el).shadowRoot!.querySelector(".viewport")!;
  const table = canvas(el).shadowRoot!.querySelector("button[data-key=m1]")!;
  await userEvent.wheel(table, { delta: { y: -2000 } });
  await expect.poll(() => view.scrollTop).toBe(0);
  const pageY = window.scrollY;
  const height = sheet(el)!.getBoundingClientRect().height;
  sheet(el)!.style.paddingTop = "100px";
  await frames(3);
  await el.updateComplete;
  await canvas(el).updateComplete;
  expect(sheet(el)!.getBoundingClientRect().height).toBeGreaterThan(height);
  expect(view.scrollTop).toBe(0);
  expect(window.scrollY).toBe(pageY);
});

it("leaves the canvas where it is at 1280 px", async () => {
  await viewport(1280, 800);
  const el = await open(lowApi());
  await expect.poll(() => el.shadowRoot!.querySelector(".side")).not.toBeNull();
  const scrolled = () => [
    window.scrollY,
    canvas(el).shadowRoot!.querySelector(".viewport")!.scrollTop,
  ];
  const before = scrolled();
  const reveal = vi.spyOn(canvas(el), "reveal");
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  await canvas(el).updateComplete;
  expect(reveal).not.toHaveBeenCalled();
  expect(scrolled()).toEqual(before);
});

const panelOf = (el: FloorPlanEditor) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["floor-plan-tables-panel"]>(
    "floor-plan-tables-panel",
  )!;

const addDialogOf = (el: FloorPlanEditor) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["floor-plan-add-tables"]>(
    "floor-plan-add-tables",
  )!;
const addModal = (el: FloorPlanEditor) =>
  addDialogOf(el).shadowRoot!.querySelector<WtModal>("wt-modal[data-dialog=add-tables]")!;
const addField = (el: FloorPlanEditor, name: string) =>
  addModal(el).querySelector<HTMLElement & { value: string }>(`[name=${name}]`)!;

async function openAddTables(el: FloorPlanEditor): Promise<void> {
  panelOf(el).shadowRoot!.querySelector<HTMLElement>("wt-button[data-action=add-tables]")!.click();
  await addDialogOf(el).updateComplete;
  await addModal(el).updateComplete;
}

async function setAddField(el: FloorPlanEditor, name: string, value: string): Promise<void> {
  await chooseOption(addField(el, name), value);
  await addDialogOf(el).updateComplete;
}

async function addViaDialog(el: FloorPlanEditor, count: number): Promise<void> {
  await openAddTables(el);
  await setAddField(el, "table-count", String(count));
  await setAddField(el, "prefix", "Window");
  addModal(el).querySelector<HTMLElement>("wt-button[data-action=add-confirm]")!.click();
  await el.updateComplete;
}

async function addTablesHint(el: FloorPlanEditor): Promise<string> {
  await openAddTables(el);
  return addModal(el).querySelector("[data-preview]")!.textContent!.trim();
}

const venueTable = (id: string, label: string, zoneId: string, planTableId: string | null) => ({
  id,
  label,
  zoneId,
  planTableId,
  createdAt: "2026-10-01T10:00:00.000Z",
});

it("counts this zone's tables without a master no draft table follows as taken", async () => {
  const el = await open(
    stubApi({
      listTables: vi.fn().mockResolvedValue([venueTable("l7", "Terrace 30", "z1", null)]),
    }),
  );
  expect(await addTablesHint(el)).toBe("Terrace 31");
});

it("counts other zones' tables as taken, but not this zone's live or followed tables", async () => {
  const el = await open(
    stubApi({
      listTables: vi
        .fn()
        .mockResolvedValue([
          venueTable("l1", "Terrace 50", "z1", null),
          venueTable("l8", "Terrace 60", "z1", "m8"),
          venueTable("l9", "Terrace 20", "z2", "m9"),
          venueTable("l10", "Terrace 9", "z3", null),
        ]),
    }),
  );
  expect(addDialogOf(el).zoneName).toBe("Terrace");
  expect([...addDialogOf(el).takenElsewhere].sort()).toEqual(["Terrace 20", "Terrace 9"]);
  expect(await addTablesHint(el)).toBe("Terrace 21");
});

async function openWithTwoSavedTables() {
  const saveFloorPlan = vi.fn().mockResolvedValue({
    revision: 4,
    ids: { m1: "m1", m2: "m2", "new:1": "m5", "new:2": "m6" },
  });
  const saved = terrace(4);
  saved.tables.push(
    {
      id: "m5",
      liveTableId: "l5",
      label: "Window 1",
      shortName: null,
      seats: 4,
      fixed: false,
      placement: null,
      typeId: "standard",
      partIds: [],
      keptSize: null,
    },
    {
      id: "m6",
      liveTableId: "l6",
      label: "Window 2",
      shortName: null,
      seats: 4,
      fixed: false,
      placement: null,
      typeId: "standard",
      partIds: [],
      keptSize: null,
    },
  );
  const getFloorPlan = vi.fn().mockResolvedValueOnce(terrace()).mockResolvedValue(saved);
  return open(stubApi({ saveFloorPlan, getFloorPlan }));
}

it("new tables offer Place until placed, including after Save", async () => {
  await viewport(1280, 800);
  const el = await openWithTwoSavedTables();
  const action = (key: string) =>
    panelOf(el).shadowRoot!.querySelector<HTMLButtonElement>(
      `[data-table="${key}"] [data-action=toggle]`,
    )!;
  await addViaDialog(el, 2);
  expect(action("new:1").innerText).toBe("Place");
  expect(action("new:2").innerText).toBe("Place");
  await press(el, "save");
  await expect.poll(() => action("m5")).not.toBeNull();
  expect(action("m5").innerText).toBe("Place");
  expect(action("m6").innerText).toBe("Place");
  await userEvent.click(action("m5"));
  expect(canvas(el).tables.map((table) => table.key)).toEqual(["m1", "m5"]);
  expect(canvas(el).selected).toBe("m5");
  expect(action("m5").innerText).toBe("");
  expect(action("m6").innerText).toBe("Place");
  await press(el, "undo");
  expect(action("m5").innerText).toBe("Place");
});

it("gives added tables keys no draft table holds, through saves, undo and redo", async () => {
  const el = await openWithTwoSavedTables();
  const keysUnique = () => {
    const keys = panelOf(el).draft.tables.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    return keys;
  };
  await addViaDialog(el, 2);
  expect(keysUnique()).toEqual(["m1", "m2", "new:1", "new:2"]);
  await press(el, "save");
  await expect.poll(() => panelOf(el).draft.tables.map((t) => t.key)).toContain("m5");
  expect(keysUnique()).toEqual(["m1", "m2", "m5", "m6"]);
  await addViaDialog(el, 2);
  expect(keysUnique()).toEqual(["m1", "m2", "m5", "m6", "new:3", "new:4"]);
  await press(el, "undo");
  expect(keysUnique()).toEqual(["m1", "m2", "m5", "m6"]);
  await addViaDialog(el, 1);
  expect(keysUnique()).toEqual(["m1", "m2", "m5", "m6", "new:5"]);
  await press(el, "undo");
  keysUnique();
  await press(el, "redo");
  expect(keysUnique()).toEqual(["m1", "m2", "m5", "m6", "new:5"]);
});

it("Add joined table from the list opens the window, and Add puts Long table straight on the plan", async () => {
  const counters = terrace();
  counters.tables.push(
    ...(
      [
        ["m3", "Counter 3", 2],
        ["m4", "Counter 4", 6],
        ["m5", "Counter 5", 4],
      ] as const
    ).map(([id, label, seats]) => ({
      id,
      liveTableId: null,
      label,
      shortName: null,
      seats,
      fixed: false,
      placement: null,
      typeId: "standard",
      partIds: [],
      keptSize: null,
    })),
  );
  const el = await open(stubApi({ getFloorPlan: vi.fn().mockResolvedValue(counters) }));
  panelOf(el)
    .shadowRoot!.querySelector<HTMLElement>("wt-button[data-action=add-joined-table]")!
    .click();
  const window = el.shadowRoot!.querySelector("floor-plan-add-joined-table")!;
  await window.updateComplete;
  const modal = window.shadowRoot!.querySelector<WtModal>(
    "wt-modal[data-dialog=add-joined-table]",
  )!;
  await modal.updateComplete;
  expect(modal.open).toBe(true);
  expect(window.takenElsewhere).toBeInstanceOf(Set);
  await chooseOption(modal.querySelector("[name=table-name]")!, "Long table");
  await chooseOption(modal.querySelector("[name=seats]")!, "10");
  await chooseOptions(modal.querySelector("[name=made-of]")!, ["m3", "m4", "m5"]);
  await window.updateComplete;
  modal.querySelector<HTMLElement>("wt-button[data-action=add-confirm]")!.click();
  await el.updateComplete;
  await expect.poll(() => modal.open).toBe(false);
  const long = panelOf(el).draft.tables.find((t) => t.label === "Long table");
  expect(long).toMatchObject({ seats: 10, parts: ["m3", "m4", "m5"] });
  expect(long!.placement).not.toBeNull();
  await panelOf(el).updateComplete;
  const row = panelOf(el).shadowRoot!.querySelector<HTMLElement>(`[data-table="${long!.key}"]`)!;
  expect(row.querySelector("[data-marker]")!.getAttribute("data-marker")).toBe("placed");
  expect(row.querySelector("[data-made-of]")!.textContent!.trim()).toBe(
    "Counter 3, Counter 4, Counter 5",
  );
  expect(canvas(el).tables.some((t) => t.key === long!.key && t.placement !== null)).toBe(true);
  expectSaveAwake(el);
});

const sizes: [[number, number], [number, number]][] = [
  [
    [1280, 800],
    [390, 844],
  ],
  [
    [390, 844],
    [1280, 800],
  ],
];
for (const [from, to] of sizes) {
  it(`keeps Add tables open with its typed names when the page goes from ${from[0]} to ${to[0]} px`, async () => {
    await viewport(...from);
    const el = await open();
    await expect.poll(() => sheet(el) !== null).toBe(from[0] < 600);
    await openAddTables(el);
    await setAddField(el, "table-count", "2");
    await setAddField(el, "naming", "custom");
    await setAddField(el, "table-name", "Patio 1");
    const before = panelOf(el);
    await page.viewport(...to);
    await expect.poll(() => sheet(el) !== null).toBe(to[0] < 600);
    expect(panelOf(el)).not.toBe(before);
    await el.updateComplete;
    expect(addModal(el).open).toBe(true);
    expect(addField(el, "table-name").value).toBe("Patio 1");
    expect(addField(el, "table-count").value).toBe("2");
  });
}

const tablePanel = (el: FloorPlanEditor) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["floor-plan-table-panel"]>(
    "floor-plan-table-panel",
  );

const listRow = (el: FloorPlanEditor, key: string) =>
  el
    .shadowRoot!.querySelector("floor-plan-tables-panel")!
    .shadowRoot!.querySelector<HTMLElement>(`li[data-table="${key}"]`)!;
const deleteDialog = (el: FloorPlanEditor) => el.shadowRoot!.querySelector("wt-delete-dialog");

async function askDelete(el: FloorPlanEditor, key: string) {
  listRow(el, key).querySelector<HTMLElement>("wt-button[data-action=delete]")!.click();
  await el.updateComplete;
  const dialog = deleteDialog(el)!;
  await dialog.updateComplete;
  await dialog.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return dialog;
}

const closeOf = (dialog: HTMLElement) =>
  new Promise((resolve) => dialog.addEventListener("wt-close", resolve, { once: true }));

const deleteButton = (dialog: NonNullable<ReturnType<typeof deleteDialog>>, kind: string) =>
  dialog.shadowRoot!.querySelector<WtButton>(`[data-test="delete-${kind}"]`)!;

const deleteText = (dialog: NonNullable<ReturnType<typeof deleteDialog>>) =>
  [".summary", "[data-note]"]
    .map((selector) => dialog.shadowRoot!.querySelector(selector)!.textContent!.trim())
    .join(" ");

async function confirmDelete(el: FloorPlanEditor): Promise<void> {
  const dialog = deleteDialog(el)!;
  deleteButton(dialog, "confirm").click();
  await el.updateComplete;
  await dialog.updateComplete;
}

it.each([
  [
    "en-GB",
    "Delete T2?",
    "It leaves the tables list and the plan. This table will be removed when you press Save.",
    "Cancel",
    "Delete",
  ],
  [
    "es-ES",
    "¿Eliminar T2?",
    "Sale de la lista de mesas y del plano. Esta mesa se eliminará al pulsar Guardar.",
    "Cancelar",
    "Eliminar",
  ],
])(
  "the bin asks before deleting, in a compact dialog (%s)",
  async (locale, head, text, no, yes) => {
    setLocale(locale);
    const el = await open();
    expect(deleteDialog(el)?.open ?? false).toBe(false);
    const dialog = await askDelete(el, "m2");
    expect(dialog.open).toBe(true);
    const modal = dialog.shadowRoot!.querySelector("wt-modal")!;
    expect(modal.getAttribute("size")).toBe("compact");
    expect(modal.heading).toBe(head);
    expect(deleteText(dialog)).toBe(text);
    expect(deleteButton(dialog, "cancel").textContent!.trim()).toBe(no);
    expect(deleteButton(dialog, "confirm").textContent!.trim()).toBe(yes);
    expect(deleteButton(dialog, "confirm").variant).toBe("danger");
    expect(deleteButton(dialog, "confirm").disabled).toBe(false);
    expect(canvas(el).tables.map((t) => t.key)).toEqual(["m1"]);
    expectSaveQuiet(el);
  },
);

it("Cancel on the delete question changes nothing and closes it", async () => {
  const el = await open(stubApi({ getFloorPlan: vi.fn().mockResolvedValue(terrace()) }));
  const dialog = await askDelete(el, "m2");
  const closed = closeOf(dialog);
  deleteButton(dialog, "cancel").click();
  await closed;
  await el.updateComplete;
  expect(dialog.open).toBe(false);
  expect(el.shadowRoot!.querySelector("floor-plan-tables-panel")!.draft.tables).toHaveLength(2);
  expectSaveQuiet(el);
  expect(button(el, "undo").disabled).toBe(true);
});

it("Escape on the delete question changes nothing, closes it and does not start leaving", async () => {
  const el = await open();
  let leaving = 0;
  el.shadowRoot!.querySelector("a.close")!.addEventListener("click", (event) => {
    event.preventDefault();
    leaving++;
  });
  const dialog = await askDelete(el, "m2");
  const closed = closeOf(dialog);
  await userEvent.keyboard("{Escape}");
  await closed;
  await el.updateComplete;
  expect(dialog.open).toBe(false);
  expect(leaving).toBe(0);
  expect(el.shadowRoot!.querySelector("floor-plan-tables-panel")!.draft.tables).toHaveLength(2);
  expectSaveQuiet(el);
});

it("Delete on the question removes the table as one step, clears its selection and closes", async () => {
  const el = await open(stubApi({ getFloorPlan: vi.fn().mockResolvedValue(terrace()) }));
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  const dialog = await askDelete(el, "m1");
  await confirmDelete(el);
  expect(dialog.open).toBe(false);
  const panel = el.shadowRoot!.querySelector("floor-plan-tables-panel")!;
  expect(panel.draft.tables.map((t) => t.key)).toEqual(["m2"]);
  expect(canvas(el).selected).toBeNull();
  expectSaveAwake(el);
  await press(el, "undo");
  expectSaveQuiet(el);
  expect(button(el, "undo").disabled).toBe(true);
});

it("Delete on the question keeps the selection of another table", async () => {
  const el = await open();
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  await askDelete(el, "m2");
  await confirmDelete(el);
  expect(canvas(el).selected).toBe("m1");
  expect(el.shadowRoot!.querySelector("floor-plan-tables-panel")!.draft.tables).toHaveLength(1);
});

it("hands the tables list the selection, so the selected table's row is current", async () => {
  const el = await open();
  expect(listRow(el, "m1").getAttribute("aria-current")).toBeNull();
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  await el.shadowRoot!.querySelector("floor-plan-tables-panel")!.updateComplete;
  expect(listRow(el, "m1").getAttribute("aria-current")).toBe("true");
  expect(listRow(el, "m2").getAttribute("aria-current")).toBeNull();
});

it("taking a saved placed table off through its row wakes Save; Undo puts it back and quiets Save", async () => {
  const el = await open();
  listRow(el, "m1").querySelector<HTMLElement>("button[data-action=toggle]")!.click();
  await el.updateComplete;
  expect(canvas(el).tables).toEqual([]);
  expectSaveAwake(el);
  await press(el, "undo");
  expect(placed(el, "m1")).toEqual(placement);
  expectSaveQuiet(el);
});

async function toggleRow(el: FloorPlanEditor, key: string): Promise<void> {
  listRow(el, key).querySelector<HTMLElement>("button[data-action=toggle]")!.click();
  await el.updateComplete;
  await el.shadowRoot!.querySelector("floor-plan-tables-panel")!.updateComplete;
}

const odd = { x: 30, y: 12, width: 12, height: 6, shape: "round" as const, rotation: 90 };
const withM1 = (at: PlanPlacement | null): FloorPlan => ({
  ...terrace(),
  tables: terrace().tables.map((t) => (t.id === "m1" ? { ...t, placement: at } : t)),
});

it("a table taken off through its row goes back to the same place when pressed again, which is no change", async () => {
  const el = await open(stubApi({ getFloorPlan: vi.fn().mockResolvedValue(withM1(odd)) }));
  await toggleRow(el, "m1");
  expect(canvas(el).tables).toEqual([]);
  await toggleRow(el, "m1");
  expect(placed(el, "m1")).toEqual(odd);
  expectSaveQuiet(el);
});

it("an Undo that takes a table off remembers where it stood", async () => {
  const el = await open();
  const draft = patchTable(draftFromPlan(terrace()), "m2", { placement: odd });
  await fromCanvas(el, "floor-plan-change", { draft });
  await press(el, "undo");
  await el.shadowRoot!.querySelector("floor-plan-tables-panel")!.updateComplete;
  await toggleRow(el, "m2");
  expect(placed(el, "m2")).toEqual(odd);
});

it("forgets where tables stood when another zone opens", async () => {
  const getFloorPlan = vi
    .fn()
    .mockResolvedValueOnce(withM1(odd))
    .mockResolvedValueOnce(bar)
    .mockResolvedValueOnce(withM1(null));
  const el = await open(stubApi({ getFloorPlan }));
  await toggleRow(el, "m1");
  for (const zone of ["z2", "z1"]) {
    history.pushState(null, "", `/floor-plan/set/s1/zone/${zone}`);
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush(el);
  }
  expect(heading(el)).toBe("Terrace · Standard");
  await toggleRow(el, "m1");
  expect(placed(el, "m1")).toEqual(expect.objectContaining({ width: 8, height: 8, rotation: 0 }));
  expect(placed(el, "m1")).not.toEqual(odd);
});

const fullFloor = { x: 0, y: 0, width: 999, height: 999, shape: "rect" as const, rotation: 0 };
const message = (el: FloorPlanEditor) => el.shadowRoot!.querySelector("wt-form-actions")!.error;

it.each([
  ["en-GB", "No room on the plan."],
  ["es-ES", "No hay sitio en el plano."],
])(
  "pressing a never-placed table on a plan with no free spot says so and changes nothing (%s)",
  async (locale, text) => {
    setLocale(locale);
    const el = await open(stubApi({ getFloorPlan: vi.fn().mockResolvedValue(withM1(fullFloor)) }));
    await toggleRow(el, "m2");
    expect(message(el)).toBe(text);
    expect(canvas(el).tables.map((t) => t.key)).toEqual(["m1"]);
    expectSaveQuiet(el);
    expect(button(el, "undo").disabled).toBe(true);
  },
);

it("the no-room message goes at the draft's next change", async () => {
  const el = await open(stubApi({ getFloorPlan: vi.fn().mockResolvedValue(withM1(fullFloor)) }));
  await toggleRow(el, "m2");
  expect(message(el)).toBe("No room on the plan.");
  await toggleRow(el, "m1");
  expect(message(el)).toBe("");
  await toggleRow(el, "m2");
  expect(canvas(el).tables.map((t) => t.key)).toEqual(["m2"]);
  expect(message(el)).toBe("");
});

it("the no-room message goes when Undo steps the draft back", async () => {
  const el = await open(stubApi({ getFloorPlan: vi.fn().mockResolvedValue(withM1(fullFloor)) }));
  await fromCanvas(el, "wt-table-rotate", { key: "m1", rotation: 90 });
  await toggleRow(el, "m2");
  expect(message(el)).toBe("No room on the plan.");
  await press(el, "undo");
  expect(placed(el, "m1")!.rotation).toBe(0);
  expect(message(el)).toBe("");
});

it("a save's refusal stays when the draft changes after it", async () => {
  const saveFloorPlan = vi.fn().mockRejectedValue({ code: "server.internal" });
  const el = await open(stubApi({ saveFloorPlan }));
  await fromCanvas(el, "wt-table-rotate", { key: "m1", rotation: 90 });
  await press(el, "save");
  await flush(el);
  expect(message(el)).toBe("Request unsuccessful, please try again.");
  await toggleRow(el, "m2");
  expect(canvas(el).tables.map((t) => t.key)).toEqual(["m1", "m2"]);
  expect(message(el)).toBe("Request unsuccessful, please try again.");
  await press(el, "undo");
  expect(message(el)).toBe("Request unsuccessful, please try again.");
});

it.each(["en-GB", "es-ES"])(
  "with nothing selected, reserves an empty form area above the list beside the plan (%s)",
  async (locale) => {
    setLocale(locale);
    await viewport(1280, 800);
    const el = await open();
    await expect.poll(() => el.shadowRoot!.querySelector(".side")).not.toBeNull();
    const slot = () => el.shadowRoot!.querySelector<HTMLElement>(".table-slot")!;
    expect(el.shadowRoot!.querySelector("[data-hint]")).toBeNull();
    expect(slot().children).toHaveLength(0);
    expect(slot().getBoundingClientRect().height).toBeGreaterThan(0);
    await page.viewport(390, 844);
    await expect.poll(() => sheet(el)).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-hint]")).toBeNull();
    expect(slot().children).toHaveLength(0);
    await fromCanvas(el, "wt-table-select", { key: "m1" });
    expect(slot().querySelector("floor-plan-table-panel")!.tableKey).toBe("m1");
  },
);

function counters(): FloorPlan {
  const plain = (id: string, label: string, seats: number) => ({
    id,
    liveTableId: `l${id}`,
    label,
    shortName: null,
    seats,
    fixed: false,
    placement: null,
    typeId: "standard",
    partIds: [],
    keptSize: null,
  });
  return {
    zoneId: "z1",
    setId: "s1",
    setName: "Standard",
    revision: 3,
    savedAt: "2026-10-01T10:00:00.000Z",
    tables: [
      { ...plain("c1", "Counter 1", 4), placement },
      plain("c3", "Counter 3", 2),
      plain("c4", "Counter 4", 6),
      plain("c5", "Counter 5", 4),
      {
        ...plain("long", "Long table", 10),
        placement: { ...placement, x: 20 },
        partIds: ["c3", "c4", "c5"],
      },
    ],
  };
}

it.each([390, 1100])(
  "separates the Galician headings and keeps the joined name together at %i px",
  async (width) => {
    setLocale("gl-ES");
    await viewport(width, 844);
    const el = await open(stubApi({ getFloorPlan: vi.fn().mockResolvedValue(counters()) }));
    if (width === 390) {
      await expect.poll(() => sheet(el)).not.toBeNull();
      sheet(el)!.shadowRoot!.querySelector("button")!.click();
    }
    const panel = el.shadowRoot!.querySelector("floor-plan-tables-panel")!;
    await expect.poll(() => panel.getBoundingClientRect().width).toBeGreaterThan(0);
    const [, seats, parts] = panel.shadowRoot!.querySelectorAll("[data-head]");
    const text = document.createRange();
    text.selectNodeContents(seats!);
    expect
      .soft(parts!.getBoundingClientRect().left - text.getBoundingClientRect().right)
      .toBeGreaterThanOrEqual(8);
    text.selectNodeContents(listRow(el, "c3").querySelector("[data-made-of]")!);
    expect(text.toString()).toBe("en Long table");
    expect(text.getClientRects()).toHaveLength(1);
  },
);

it.each([
  [1280, 800],
  [390, 844],
])(
  "a joined table's form fits its reserved area without scrolling, at %i px",
  async (width, height) => {
    await viewport(width, height);
    const el = await open(stubApi({ getFloorPlan: vi.fn().mockResolvedValue(counters()) }));
    if (width < 600) await expect.poll(() => sheet(el)).not.toBeNull();
    await fromCanvas(el, "wt-table-select", { key: "long" });
    if (width < 600) {
      await expandSheet(el);
      await expect.poll(() => sheet(el)!.expanded).toBe(true);
    }
    const slot = el.shadowRoot!.querySelector<HTMLElement>(".table-slot")!;
    const panel = slot.querySelector("floor-plan-table-panel")!;
    await panel.updateComplete;
    await expect.poll(() => panel.shadowRoot!.querySelector("[name=made-of]")).not.toBeNull();
    expect(slot.clientHeight).toBeGreaterThan(0);
    expect(slot.scrollHeight).toBeLessThanOrEqual(slot.clientHeight + 1);
  },
);

it("placing Long table over its standing parts takes them off, and one Undo puts all three back", async () => {
  const apart: FloorPlan = {
    ...counters(),
    tables: counters().tables.map((t) =>
      t.id === "long"
        ? { ...t, placement: null }
        : t.id === "c3" || t.id === "c4"
          ? { ...t, placement: { ...placement, x: t.id === "c3" ? 30 : 40 } }
          : t,
    ),
  };
  const el = await open(stubApi({ getFloorPlan: vi.fn().mockResolvedValue(apart) }));
  const keys = () =>
    canvas(el)
      .tables.map((t) => t.key)
      .sort();
  expect(keys()).toEqual(["c1", "c3", "c4"]);
  await toggleRow(el, "long");
  expect(keys()).toEqual(["c1", "long"]);
  await press(el, "undo");
  expect(keys()).toEqual(["c1", "c3", "c4"]);
  expect(placed(el, "c3")).toEqual({ ...placement, x: 30 });
  expectSaveQuiet(el);
});

it.each([
  [
    "en-GB",
    "Delete Counter 4?",
    "It leaves the tables list and Long table. This table will be removed when you press Save.",
  ],
  [
    "es-ES",
    "¿Eliminar Counter 4?",
    "Sale de la lista de mesas y de Long table. Esta mesa se eliminará al pulsar Guardar.",
  ],
])(
  "the delete question for a part says it leaves its joined table (%s)",
  async (locale, head, text) => {
    setLocale(locale);
    const el = await open(stubApi({ getFloorPlan: vi.fn().mockResolvedValue(counters()) }));
    const dialog = await askDelete(el, "c4");
    expect(dialog.shadowRoot!.querySelector("wt-modal")!.heading).toBe(head);
    expect(deleteText(dialog)).toBe(text);
  },
);

it("Delete on a part takes it out of Long table as one step, and Undo puts it back in", async () => {
  const el = await open(stubApi({ getFloorPlan: vi.fn().mockResolvedValue(counters()) }));
  const panel = () => el.shadowRoot!.querySelector("floor-plan-tables-panel")!;
  await askDelete(el, "c4");
  await confirmDelete(el);
  expect(panel().draft.tables.map((t) => t.key)).toEqual(["c1", "c3", "c5", "long"]);
  expect(panel().draft.tables.find((t) => t.key === "long")!.parts).toEqual(["c3", "c5"]);
  expectSaveAwake(el);
  await press(el, "undo");
  expect(panel().draft.tables.map((t) => t.key)).toEqual(["c1", "c3", "c4", "c5", "long"]);
  expect(panel().draft.tables.find((t) => t.key === "long")!.parts).toEqual(["c3", "c4", "c5"]);
  expectSaveQuiet(el);
  expect(button(el, "undo").disabled).toBe(true);
});

it("Undo of a Delete brings back the table", async () => {
  const el = await open(stubApi({ getFloorPlan: vi.fn().mockResolvedValue(terrace()) }));
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  await askDelete(el, "m1");
  await confirmDelete(el);
  expect(canvas(el).tables.map((t) => t.key)).toEqual([]);
  expect(canvas(el).selected).toBeNull();
  expect(tablePanel(el)).toBeNull();
  await press(el, "undo");
  expectSaveQuiet(el);
  expect(canvas(el).tables.map((t) => t.key)).toEqual(["m1"]);
});

it("puts the selected table's panel above the tables list, beside the canvas and in the sheet", async () => {
  await viewport(1280, 800);
  const el = await open();
  await expect.poll(() => el.shadowRoot!.querySelector(".side")).not.toBeNull();
  expect(tablePanel(el)).toBeNull();
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  expect(el.shadowRoot!.querySelector("[data-hint]")).toBeNull();
  const side = el.shadowRoot!.querySelector(".side")!;
  expect([...side.children].map((c) => c.localName)).toEqual(["floor-plan-tables-panel"]);
  expect(tablePanel(el)!.tableKey).toBe("m1");
  await page.viewport(390, 844);
  await expect.poll(() => sheet(el)).not.toBeNull();
  expect([...sheet(el)!.children].map((c) => c.localName)).toEqual(["floor-plan-tables-panel"]);
});

it.each([1440, 390])(
  "at %i px keeps the table Name focus ring inside the editor",
  async (width) => {
    await viewport(width, 844);
    const el = await open();
    if (width === 390) await expect.poll(() => sheet(el)).not.toBeNull();
    await fromCanvas(el, "wt-table-select", { key: "m1" });
    if (width === 390) await expandSheet(el);
    const panel = tablePanel(el)!;
    await panel.updateComplete;
    const name = panel.shadowRoot!.querySelector("wt-input[name=table-name]")!;
    name.shadowRoot!.querySelector("input")!.focus();
    await userEvent.tab();
    await userEvent.tab({ shift: true });
    const field = name.shadowRoot!.querySelector('[part="field"]')!;
    const bounds = field.getBoundingClientRect();
    const style = getComputedStyle(field);
    const reach = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
    expect(style.outlineStyle).toBe("solid");
    const row = listRow(el, "m1").getBoundingClientRect();
    expect(bounds.left).toBeCloseTo(row.left, 0);
    expect(bounds.right).toBeCloseTo(row.right, 0);
    const sheetRoot = sheet(el)?.shadowRoot;
    if (sheetRoot) {
      const heading = sheetRoot.querySelector('[part="toggle"] span')!.getBoundingClientRect();
      expect(bounds.left).toBeCloseTo(heading.left, 0);
    }
    for (const clip of el.shadowRoot!.querySelectorAll(".side, .table-slot")) {
      const edge = clip.getBoundingClientRect();
      expect(
        Math.min(bounds.left - edge.left, edge.right - bounds.right, bounds.top - edge.top),
      ).toBeGreaterThanOrEqual(reach);
    }
  },
);

it("a panel's typed name goes into the draft and Undo takes the whole typing back", async () => {
  const el = await open();
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  const name = tablePanel(el)!.shadowRoot!.querySelector("[name=table-name]")!;
  await chooseOption(name, "T1a");
  await el.updateComplete;
  await chooseOption(name, "T1ab");
  await el.updateComplete;
  expect(canvas(el).tables[0]!.label).toBe("T1ab");
  await press(el, "undo");
  expect(canvas(el).tables[0]!.label).toBe("T1");
  expect(button(el, "undo").disabled).toBe(true);
});

it("does not reserve an unfollowed live name backed by this zone's layout", async () => {
  const el = await open(
    stubApi({
      listTables: vi.fn().mockResolvedValue([
        {
          id: "l8",
          label: "Terrace 30",
          zoneId: "z1",
          planTableId: "m8",
          createdAt: "2026-10-01",
        },
      ]),
    }),
  );
  expect(await addTablesHint(el)).toBe("Terrace 1");
});

it("A671: selecting and clearing a table leaves the list in the same place", async () => {
  await viewport(1280, 800);
  const el = await open();
  await expect.poll(() => el.shadowRoot!.querySelector(".side")).not.toBeNull();
  const listTop = () => panelOf(el).shadowRoot!.querySelector("ul")!.getBoundingClientRect().top;
  const top = listTop();
  expect(tablePanel(el)).toBeNull();
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  await tablePanel(el)!.updateComplete;
  expect(listTop()).toBeCloseTo(top, 0);
  const add = panelOf(el).shadowRoot!.querySelector("[data-action=add-tables]")!;
  expect(add.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    tablePanel(el)!.getBoundingClientRect().top,
  );
  await fromCanvas(el, "wt-table-select", { key: null });
  expect(tablePanel(el)).toBeNull();
  expect(listTop()).toBeCloseTo(top, 0);
});

it("A671: the editor shows neither the save subtitle nor the table help sentence", async () => {
  const el = await open();
  expect(el.shadowRoot!.querySelector("[data-note]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-hint]")).toBeNull();
});

it("A671: the desktop list gives the selected short name enough room", async () => {
  await viewport(1280, 800);
  const el = await open(stubApi({ getFloorPlan: vi.fn().mockResolvedValue(counters()) }));
  await expect.poll(() => el.shadowRoot!.querySelector(".side")).not.toBeNull();
  await fromCanvas(el, "wt-table-select", { key: "c1" });
  await panelOf(el).updateComplete;
  const name = panelOf(el).shadowRoot!.querySelector("[data-table=c1] [data-name]")!;
  const text = document.createRange();
  text.selectNodeContents(name);
  expect(text.getClientRects()).toHaveLength(1);
});

it.each([
  [1280, 800],
  [390, 844],
])(
  "draws the header's buttons on its bottom line, with no strip below them (%i px)",
  async (width, height) => {
    await viewport(width, height);
    const el = await open();
    const header = el.shadowRoot!.querySelector("header")!.getBoundingClientRect();
    const save = button(el, "save").getBoundingClientRect();
    expect(save.bottom).toBeCloseTo(header.bottom, 0);
  },
);

it("at 390 px with nothing selected puts the list straight under Add tables", async () => {
  await viewport(390, 844);
  const el = await open();
  await expect.poll(() => sheet(el)).not.toBeNull();
  await expandSheet(el);
  const panel = sheet(el)!.querySelector("floor-plan-tables-panel")!.shadowRoot!;
  const foot = panel.querySelector(".foot")!.getBoundingClientRect();
  const heads = panel.querySelector(".heads")!.getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-2"));
  expect(foot.height).toBeGreaterThan(0);
  expect(heads.top - foot.bottom).toBeLessThanOrEqual(2 * gap + 0.5);
});

it("at 1280 px opens a zone whose tables lie far from the grid's corner with them in view", async () => {
  await viewport(1280, 800);
  const far = (x: number, y: number, id: string): FloorPlan["tables"][number] => ({
    ...terrace().tables[0]!,
    id,
    liveTableId: `l${id}`,
    label: id,
    placement: { ...placement, x, y },
  });
  const el = await open(
    stubApi({
      getFloorPlan: vi.fn().mockResolvedValue({
        ...terrace(),
        tables: [far(74, 6, "t1"), far(92, 6, "t2"), far(74, 19, "t3"), far(92, 19, "t4")],
      }),
    }),
  );
  await expect.poll(() => canvas(el).shadowRoot!.querySelector(".viewport")).not.toBeNull();
  const root = canvas(el).shadowRoot!;
  const view = root.querySelector(".viewport")!.getBoundingClientRect();
  await expect
    .poll(
      () =>
        [...root.querySelectorAll("button.table")].filter((node) => {
          const box = node.getBoundingClientRect();
          return box.left >= view.left && box.right <= view.right && box.bottom <= view.bottom;
        }).length,
    )
    .toBe(4);
});

it("leaves focus the person moved when the retried layout opens", async () => {
  let answer!: (value: FloorPlan) => void;
  const getFloorPlan = vi
    .fn()
    .mockRejectedValueOnce({ code: "server.internal" })
    .mockReturnValueOnce(new Promise<FloorPlan>((resolve) => (answer = resolve)));
  const el = await open(stubApi({ getFloorPlan }));
  const root = el.shadowRoot!;
  const retry = () =>
    root.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-load-error] [data-first-read-retry]",
    );
  await expect.poll(() => retry()).toBeTruthy();
  retry()!.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => getFloorPlan).toHaveBeenCalledTimes(2);
  const cancel = root.querySelector<HTMLElement>("a[data-action=close]")!;
  cancel.focus();
  answer(terrace());
  await expect.poll(() => root.querySelector("wt-floor-plan-canvas")).not.toBeNull();
  expect(root.activeElement).toBe(cancel);
});

it("selects a newly saved type and keeps it available in Add tables after Undo", async () => {
  await viewport(390, 844);
  const el = await open();
  await expect.poll(() => sheet(el)).not.toBeNull();
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  const panel = () => el.shadowRoot!.querySelector("floor-plan-table-panel")!;
  const field = () => panel().shadowRoot!.querySelector("wt-combobox[name=typeId]")!;
  field().shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
  await flush(el);
  [...field().shadowRoot!.querySelectorAll<HTMLElement>("li[role=option]")]
    .find((row) => row.textContent.includes("Add table type"))!
    .click();
  await flush(el);
  const dialog = () =>
    el.shadowRoot!.querySelector("wt-table-type-dialog") ??
    panel().shadowRoot!.querySelector("wt-table-type-dialog")!;
  const first = dialog();
  expect(first.departmentId).toBe("dept");
  await page.viewport(844, 390);
  await expect.poll(() => sheet(el)).toBeNull();
  expect(dialog()).toBe(first);
  const detail = { id: "oval", name: "Oval", seats: 8, lostPerSide: 1, tables: 0 };
  first.dispatchEvent(
    new CustomEvent("wt-table-type-saved", { detail, bubbles: true, composed: true }),
  );
  await flush(el);
  expect(panel().draft.tables[0]).toMatchObject({ typeId: "oval", seats: 8 });
  expect(panel().shadowRoot!.activeElement).toBe(field());
  await press(el, "undo");
  expect(panel().draft.tables[0]).toMatchObject({ typeId: "standard", seats: 4 });
  expect(el.shadowRoot!.querySelector("floor-plan-add-tables")!.types).toContainEqual(detail);
});
