import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import type { WtButton, WtFloorPlanCanvas } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import "./floor-plan-editor.js";
import type { FloorPlanEditor } from "./floor-plan-editor.js";
import type { DashboardApi } from "../api/client.js";
import type { FloorPlan } from "../api/venue-api.js";
import { currentLocale, fill, setLocale } from "../i18n/t.js";
import {
  addTables,
  changePlacement,
  draftFromPlan,
  patchTable,
  rekeyDraft,
  saveFromDraft,
  type FloorPlanDraft,
} from "./floor-plan-draft.js";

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

const m1Placement = { x: 2, y: 3, width: 8, height: 8, shape: "rect" as const, rotation: 0 };
const t5Placement = { x: 20, y: 3, width: 8, height: 8, shape: "rect" as const, rotation: 0 };

function plan(m1x = 2): FloorPlan {
  return {
    zoneId: "z1",
    setId: "s1",
    setName: "Standard",
    revision: 3,
    savedAt: "2026-10-01T10:00:00.000Z",
    tables: [
      {
        id: "m1",
        liveTableId: "l1",
        label: "T1",
        shortName: null,
        seats: 4,
        fixed: false,
        placement: { ...m1Placement, x: m1x },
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
        fixed: true,
        placement: null,
        typeId: "standard",
        partIds: [],
        keptSize: null,
      },
      {
        id: "m9",
        liveTableId: "l9",
        label: "T9",
        shortName: null,
        seats: null,
        fixed: false,
        placement: null,
        typeId: "standard",
        partIds: [],
        keptSize: null,
      },
    ],
  };
}

const savedIds = { m1: "m1", m2: "m2", m9: "m9" };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    getFloorPlan: vi.fn().mockResolvedValue(plan()),
    listZones: vi
      .fn()
      .mockResolvedValue([{ id: "z1", name: "Terrace", displayOrder: 0, active: true }]),
    listTables: vi.fn().mockResolvedValue([]),
    saveFloorPlan: vi.fn().mockResolvedValue({ revision: 4, ids: savedIds }),
    ...overrides,
  } as unknown as DashboardApi;
}

async function flush(el: FloorPlanEditor): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

async function open(api: DashboardApi): Promise<FloorPlanEditor> {
  history.replaceState(null, "", "/floor-plan/set/s1/zone/z1");
  const { el } = await mountWidget<FloorPlanEditor>("dashboard-floor-plan-editor", { api });
  await flush(el);
  return el;
}

const canvas = (el: FloorPlanEditor) =>
  el.shadowRoot!.querySelector<WtFloorPlanCanvas>("wt-floor-plan-canvas")!;
const button = (el: FloorPlanEditor, action: string) =>
  el.shadowRoot!.querySelector<WtButton>(`wt-button[data-action=${action}]`);
const placed = (el: FloorPlanEditor, key: string) =>
  canvas(el).tables.find((t) => t.key === key)!.placement!;
const message = (el: FloorPlanEditor) => el.shadowRoot!.querySelector("wt-form-actions")!.error;

async function fromCanvas(el: FloorPlanEditor, type: string, detail: unknown): Promise<void> {
  canvas(el).dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  await el.updateComplete;
}

async function move(el: FloorPlanEditor, key: string, x: number, y = 4): Promise<void> {
  await fromCanvas(el, "wt-table-move", { key, x, y });
}

async function press(el: FloorPlanEditor, action: string): Promise<void> {
  button(el, action)!.click();
  await flush(el);
}

function expectSave(el: FloorPlanEditor, look: "quiet" | "awake"): void {
  expect(button(el, "save")!.variant).toBe(look === "quiet" ? "secondary" : "primary");
  expect(button(el, "save")!.disabled).toBe(look === "quiet");
}

const afterFirstSave: FloorPlan = {
  ...plan(),
  revision: 4,
  tables: [
    ...plan().tables.slice(0, 2),
    {
      id: "m9",
      liveTableId: "l9",
      label: "T9",
      shortName: null,
      seats: null,
      fixed: false,
      placement: null,
      typeId: "standard",
      partIds: [],
      keptSize: null,
    },
    {
      id: "m5",
      liveTableId: "l5",
      label: "T5",
      shortName: null,
      seats: 2,
      fixed: false,
      placement: t5Placement,
      typeId: "standard",
      partIds: [],
      keptSize: null,
    },
  ],
};

function withT5(label = "T5"): FloorPlanDraft {
  let n = 0;
  const added = addTables(
    draftFromPlan(plan()),
    [{ label, typeId: "standard", seats: 2, fixed: false }],
    () => `new:${++n}`,
  );
  return patchTable(added, "new:1", { placement: t5Placement });
}

it("a press that reaches an untouched Save's handler sends nothing and shows nothing", async () => {
  const api = stubApi();
  const el = await open(api);
  // A host `.click()` reaches the listener even while the inner button is disabled.
  await press(el, "save");
  expect(api.saveFloorPlan).not.toHaveBeenCalled();
  expect(message(el)).toBe("");
});

it("Save sends the draft with a key per table", async () => {
  const api = stubApi();
  const el = await open(api);
  await move(el, "m1", 5);
  await press(el, "save");
  const moved = changePlacement(draftFromPlan(plan()), "m1", { x: 5, y: 4 });
  expect(api.saveFloorPlan).toHaveBeenCalledWith("s1", "z1", saveFromDraft(3, moved));
  const body = vi.mocked(api.saveFloorPlan).mock.calls[0]![2];
  expect(body.tables[0]!.placement!.x).toBe(5);
});

it.each([
  ["en-GB", "Booking “Garcia” starts on 4 at 21:30.", "Booking “Lee” starts on Patio at 21:45."],
  [
    "es-ES",
    "La reserva de «Garcia» empieza en 4 a las 21:30.",
    "La reserva de «Lee» empieza en Patio a las 21:45.",
  ],
  ["gl-ES", "«Garcia» comeza en 4", "«Lee» comeza en Patio"],
] as const)(
  "shows a booking warning in the save status (%s)",
  async (locale, singleLine, joinedLine) => {
    setLocale(locale);
    const single = { guestName: "Garcia", tableLabel: "4", time: "21:30" };
    const joined = { guestName: "Lee", tableLabel: "Patio", time: "21:45" };
    const api = stubApi({
      saveFloorPlan: vi.fn().mockResolvedValue({
        revision: 4,
        ids: savedIds,
        bookingWarnings: [
          { ...single, joined: false },
          { ...joined, joined: true },
        ],
      }),
    });
    const el = await open(api);
    await move(el, "m1", 5);
    await press(el, "save");
    const status = el.shadowRoot!.querySelector('[role="status"]');
    expect(status?.textContent).toContain(singleLine);
    expect(status?.textContent).toContain(joinedLine);
    if (locale === "gl-ES") {
      expect(status?.textContent).toContain(fill("floor_plan_editor.booking_warning", single));
      expect(status?.textContent).toContain(fill("floor_plan_editor.booking_warning", joined));
    }
  },
);

it("shows the full booking warning list on a phone", async () => {
  const before = [window.innerWidth, window.innerHeight] as const;
  await page.viewport(390, 844);
  onTestFinished(() => page.viewport(...before));
  const bookingWarnings = Array.from({ length: 8 }, (_, index) => ({
    guestName: `A long guest name for booking ${index + 1}`,
    tableLabel: "Patio",
    time: "21:30",
    joined: true,
  }));
  const el = await open(
    stubApi({
      saveFloorPlan: vi.fn().mockResolvedValue({ revision: 4, ids: savedIds, bookingWarnings }),
    }),
  );
  await move(el, "m1", 5);
  await press(el, "save");
  const list = el.shadowRoot!.querySelector<HTMLUListElement>('[role="status"] ul')!;
  expect(list.getAttribute("aria-label")).toBe("Booking warnings");
  expect(list.querySelectorAll('wt-icon[name="warning"]')).toHaveLength(8);
  expect(list.scrollHeight).toBe(list.clientHeight);
});

it("a save marks the sent draft saved at once and reads the plan again", async () => {
  const reread = deferred<FloorPlan>();
  const getFloorPlan = vi.fn().mockResolvedValueOnce(plan()).mockReturnValueOnce(reread.promise);
  const api = stubApi({ getFloorPlan });
  const el = await open(api);
  await move(el, "m1", 5);
  const exit = () => el.shadowRoot!.querySelector("[data-action=close]")!.textContent!.trim();
  expect(exit()).toBe("Cancel");
  await press(el, "save");
  expectSave(el, "quiet");
  expect(exit()).toBe("Close");
  expect(button(el, "undo")!.disabled).toBe(true);
  reread.resolve(plan(5));
  await flush(el);
  expect(getFloorPlan).toHaveBeenCalledTimes(2);
  expect(placed(el, "m1").x).toBe(5);
  expectSave(el, "quiet");
});

it("an edit made while the save is pending is kept, and Save stays active", async () => {
  const write = deferred<{ revision: number; ids: Record<string, string> }>();
  const api = stubApi({ saveFloorPlan: vi.fn().mockReturnValue(write.promise) });
  const el = await open(api);
  await move(el, "m1", 5);
  await press(el, "save");
  await move(el, "m1", 7);
  write.resolve({ revision: 4, ids: savedIds });
  await flush(el);
  expect(placed(el, "m1").x).toBe(7);
  expectSave(el, "awake");
  expect(button(el, "undo")!.disabled).toBe(true);
});

it("a selected new table keeps its selection under its master id", async () => {
  const api = stubApi({
    saveFloorPlan: vi.fn().mockResolvedValue({ revision: 4, ids: { ...savedIds, "new:1": "m5" } }),
    getFloorPlan: vi.fn().mockResolvedValueOnce(plan()).mockResolvedValueOnce(afterFirstSave),
  });
  const el = await open(api);
  await fromCanvas(el, "floor-plan-change", { draft: withT5() });
  await fromCanvas(el, "floor-plan-select", { key: "new:1" });
  await press(el, "save");
  expect(api.getFloorPlan).toHaveBeenCalledTimes(2);
  expect(canvas(el).selected).toBe("m5");
  expect(canvas(el).tables.map((t) => t.key)).toEqual(["m1", "m5"]);
});

it("a delete question opened on a new table while its save is sent deletes it under its master id", async () => {
  const write = deferred<{ revision: number; ids: Record<string, string> }>();
  const el = await open(
    stubApi({
      saveFloorPlan: vi.fn().mockReturnValue(write.promise),
      getFloorPlan: vi.fn().mockResolvedValueOnce(plan()).mockResolvedValue(afterFirstSave),
    }),
  );
  await fromCanvas(el, "floor-plan-change", { draft: withT5() });
  await press(el, "save");
  const list = el.shadowRoot!.querySelector("floor-plan-tables-panel")!;
  await list.updateComplete;
  list
    .shadowRoot!.querySelector<HTMLElement>('li[data-table="new:1"] [data-action=delete]')!
    .click();
  await flush(el);
  const dialog = el.shadowRoot!.querySelector("wt-delete-dialog")!;
  await dialog.updateComplete;
  expect(dialog.shadowRoot!.querySelector("wt-modal")!.heading).toBe("Delete T5?");
  write.resolve({ revision: 4, ids: { ...savedIds, "new:1": "m5" } });
  await flush(el);
  await flush(el);
  expect(canvas(el).tables.some((t) => t.key === "m5")).toBe(true);
  dialog.shadowRoot!.querySelector<WtButton>("[data-test=delete-confirm]")!.click();
  await flush(el);
  expect(canvas(el).tables.some((t) => t.key === "m5")).toBe(false);
});

it("a failed re-read after a save shows as a read's failure, and the next Save sends master ids", async () => {
  const saveFloorPlan = vi
    .fn()
    .mockResolvedValue({ revision: 4, ids: { ...savedIds, "new:1": "m5" } });
  const getFloorPlan = vi
    .fn()
    .mockResolvedValueOnce(plan())
    .mockRejectedValueOnce({ code: "server.internal" })
    .mockReturnValue(new Promise(() => {}));
  const el = await open(stubApi({ saveFloorPlan, getFloorPlan }));
  await fromCanvas(el, "floor-plan-change", { draft: withT5() });
  await press(el, "save");
  expect(el.shadowRoot!.querySelector("[data-first-read-failed]")?.textContent).toContain(
    "The floor plan could not be loaded.",
  );
  expectSave(el, "quiet");
  await move(el, "m5", 22);
  expect(placed(el, "m5").x).toBe(22);
  expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull();
  expect(message(el)).toBe("");
  await press(el, "save");
  const body = saveFloorPlan.mock.calls[1]![2] as ReturnType<typeof saveFromDraft>;
  expect(body.revision).toBe(4);
  expect(body.tables).toContainEqual(expect.objectContaining({ id: "m5", key: "m5", label: "T5" }));
  expect(body.tables).toContainEqual(expect.objectContaining({ id: "m9", key: "m9" }));
  expect(body.tables.every((t) => !/^(new|live):/.test(t.key))).toBe(true);
});

it("a first save's re-read gives a new table its live table", async () => {
  const first: FloorPlan = { ...plan(), revision: 0, savedAt: null };
  const after: FloorPlan = {
    ...plan(),
    revision: 1,
    tables: [
      ...plan().tables.slice(0, 2),
      {
        id: "m9",
        liveTableId: "l9",
        label: "T9",
        shortName: null,
        seats: null,
        fixed: false,
        placement: null,
        typeId: "standard",
        partIds: [],
        keptSize: null,
      },
      {
        id: "m5",
        liveTableId: "l5",
        label: "T5",
        shortName: null,
        seats: 2,
        fixed: false,
        placement: t5Placement,
        typeId: "standard",
        partIds: [],
        keptSize: null,
      },
    ],
  };
  const api = stubApi({
    getFloorPlan: vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(after),
    saveFloorPlan: vi.fn().mockResolvedValue({ revision: 1, ids: { ...savedIds, "new:1": "m5" } }),
  });
  const el = await open(api);
  await fromCanvas(el, "floor-plan-change", { draft: withT5() });
  await press(el, "save");
  expectSave(el, "quiet");
  // The server's own plan, live table ids included, is now the saved state.
  await fromCanvas(el, "floor-plan-change", { draft: draftFromPlan(after) });
  expectSave(el, "quiet");
  expect(el.shadowRoot!.querySelector("[data-note]")).toBeNull();
});

it("a label sent with spaces is saved trimmed, so trimming it by hand is no change", async () => {
  const saveFloorPlan = vi
    .fn()
    .mockResolvedValue({ revision: 4, ids: { ...savedIds, "new:1": "m5" } });
  const getFloorPlan = vi
    .fn()
    .mockResolvedValueOnce(plan())
    .mockReturnValue(new Promise(() => {}));
  const el = await open(stubApi({ saveFloorPlan, getFloorPlan }));
  await fromCanvas(el, "floor-plan-change", { draft: withT5(" T5 ") });
  await press(el, "save");
  const body = saveFloorPlan.mock.calls[0]![2] as ReturnType<typeof saveFromDraft>;
  expect(body.tables.find((t) => t.key === "new:1")!.label).toBe("T5");
  expectSave(el, "quiet");
  const typed = patchTable(rekeyDraft(withT5(" T5 "), { ...savedIds, "new:1": "m5" }), "m5", {
    label: "T5",
  });
  await fromCanvas(el, "floor-plan-change", { draft: typed });
  expectSave(el, "quiet");
});

it("a short name sent with spaces round it is kept trimmed, and Save is quiet after", async () => {
  const saveFloorPlan = vi.fn().mockResolvedValue({ revision: 4, ids: savedIds });
  const getFloorPlan = vi
    .fn()
    .mockResolvedValueOnce(plan())
    .mockReturnValue(new Promise(() => {}));
  const el = await open(stubApi({ saveFloorPlan, getFloorPlan }));
  await fromCanvas(el, "floor-plan-change", {
    draft: patchTable(draftFromPlan(plan()), "m2", { shortName: " W2 " }),
  });
  await press(el, "save");
  const body = saveFloorPlan.mock.calls[0]![2] as ReturnType<typeof saveFromDraft>;
  expect(body.tables.find((t) => t.key === "m2")!.shortName).toBe("W2");
  expect(el["draft"]!.tables.find((t) => t.key === "m2")!.shortName).toBe("W2");
  expectSave(el, "quiet");
  await fromCanvas(el, "floor-plan-change", {
    draft: patchTable(draftFromPlan(plan()), "m2", { shortName: "W2" }),
  });
  expectSave(el, "quiet");
});

function storedPlus(): FloorPlan {
  const stored = plan();
  stored.tables[0]!.shortName = "1+2";
  return stored;
}

const plusRefusal = {
  key: "m1",
  field: "shortName",
  message: "Leave out +: it marks joined tables.",
};

describe.each([
  ["has not answered", () => new Promise<FloorPlan>(() => {})],
  ["failed", () => Promise.reject({ code: "server.internal" })],
])("while the re-read after a save %s", (_, reread) => {
  it("a stored + short name saved as another is refused when typed back", async () => {
    const saveFloorPlan = vi.fn().mockResolvedValue({ revision: 4, ids: savedIds });
    const getFloorPlan = vi.fn().mockResolvedValueOnce(storedPlus()).mockImplementation(reread);
    const el = await open(stubApi({ saveFloorPlan, getFloorPlan }));
    await fromCanvas(el, "floor-plan-change", {
      draft: patchTable(el["draft"]!, "m1", { shortName: "12" }),
    });
    await press(el, "save");
    expectSave(el, "quiet");
    await fromCanvas(el, "floor-plan-change", {
      draft: patchTable(el["draft"]!, "m1", { shortName: "1+2" }),
    });
    await press(el, "save");
    expect(el.fieldError).toEqual(plusRefusal);
    expect(saveFloorPlan).toHaveBeenCalledTimes(1);
  });

  it("a stored + short name sent unchanged may still be saved again", async () => {
    const saveFloorPlan = vi.fn().mockResolvedValue({ revision: 4, ids: savedIds });
    const getFloorPlan = vi.fn().mockResolvedValueOnce(storedPlus()).mockImplementation(reread);
    const el = await open(stubApi({ saveFloorPlan, getFloorPlan }));
    await move(el, "m1", 5);
    await press(el, "save");
    await move(el, "m1", 7);
    await press(el, "save");
    expect(el.fieldError).toBeNull();
    expect(saveFloorPlan).toHaveBeenCalledTimes(2);
    const body = saveFloorPlan.mock.calls[1]![2] as ReturnType<typeof saveFromDraft>;
    expect(body.tables.find((t) => t.key === "m1")!.shortName).toBe("1+2");
  });
});

it("a stored + short name typed back while the save of another is sent is refused at the next Save", async () => {
  const write = deferred<{ revision: number; ids: Record<string, string> }>();
  const saveFloorPlan = vi
    .fn()
    .mockReturnValueOnce(write.promise)
    .mockResolvedValue({ revision: 5, ids: savedIds });
  const getFloorPlan = vi
    .fn()
    .mockResolvedValueOnce(storedPlus())
    .mockReturnValue(new Promise(() => {}));
  const el = await open(stubApi({ saveFloorPlan, getFloorPlan }));
  await fromCanvas(el, "floor-plan-change", {
    draft: patchTable(el["draft"]!, "m1", { shortName: "12" }),
  });
  await press(el, "save");
  await fromCanvas(el, "floor-plan-change", {
    draft: patchTable(el["draft"]!, "m1", { shortName: "1+2" }),
  });
  write.resolve({ revision: 4, ids: savedIds });
  await flush(el);
  expect(el["draft"]!.tables.find((t) => t.key === "m1")!.shortName).toBe("1+2");
  expectSave(el, "awake");
  await press(el, "save");
  expect(el.fieldError).toEqual(plusRefusal);
  expect(saveFloorPlan).toHaveBeenCalledTimes(1);
});

it("a read's failure does not replace an action's message", async () => {
  const saveFloorPlan = vi
    .fn()
    .mockResolvedValueOnce({ revision: 4, ids: savedIds })
    .mockRejectedValueOnce({ code: "server.internal" });
  const reread = deferred<FloorPlan>();
  const getFloorPlan = vi.fn().mockResolvedValueOnce(plan()).mockReturnValueOnce(reread.promise);
  const el = await open(stubApi({ saveFloorPlan, getFloorPlan }));
  await move(el, "m1", 5);
  await press(el, "save");
  await move(el, "m1", 6);
  await press(el, "save");
  expect(message(el)).toBe("Request unsuccessful, please try again.");
  reread.reject({ code: "connection.failed" });
  await flush(el);
  expect(getFloorPlan).toHaveBeenCalledTimes(2);
  expect(message(el)).toBe("Request unsuccessful, please try again.");
  expect(placed(el, "m1").x).toBe(6);
});

it("a re-read answer does not replace a draft changed since the save", async () => {
  const reread = deferred<FloorPlan>();
  const getFloorPlan = vi.fn().mockResolvedValueOnce(plan()).mockReturnValueOnce(reread.promise);
  const el = await open(stubApi({ getFloorPlan }));
  await move(el, "m1", 5);
  await press(el, "save");
  await move(el, "m1", 7);
  reread.resolve(plan(5));
  await flush(el);
  expect(placed(el, "m1").x).toBe(7);
  expectSave(el, "awake");
});

it("a re-read kept from a changed draft still gives a new table its live table, so Undo quiets Save", async () => {
  const reread = deferred<FloorPlan>();
  const getFloorPlan = vi
    .fn()
    .mockResolvedValueOnce(plan())
    .mockReturnValueOnce(reread.promise)
    .mockReturnValue(new Promise(() => {}));
  const saveFloorPlan = vi
    .fn()
    .mockResolvedValue({ revision: 4, ids: { ...savedIds, "new:1": "m5" } });
  const el = await open(stubApi({ getFloorPlan, saveFloorPlan }));
  await fromCanvas(el, "floor-plan-change", { draft: withT5() });
  await press(el, "save");
  await move(el, "m1", 7);
  reread.resolve(afterFirstSave);
  await flush(el);
  expect(placed(el, "m1").x).toBe(7);
  expectSave(el, "awake");
  await press(el, "undo");
  expectSave(el, "quiet");
  await press(el, "redo");
  await press(el, "save");
  const body = saveFloorPlan.mock.calls[1]![2] as ReturnType<typeof saveFromDraft>;
  expect(body.tables).toContainEqual(expect.objectContaining({ id: "m5", key: "m5" }));
});

it("a save in progress keeps a second press from sending", async () => {
  const write = deferred<{ revision: number; ids: Record<string, string> }>();
  const saveFloorPlan = vi.fn().mockReturnValue(write.promise);
  const el = await open(stubApi({ saveFloorPlan }));
  await move(el, "m1", 5);
  await press(el, "save");
  await press(el, "save");
  expect(saveFloorPlan).toHaveBeenCalledTimes(1);
});

it("Save is drawn disabled while a save is sent, and can be pressed again once it is refused", async () => {
  const write = deferred<{ revision: number; ids: Record<string, string> }>();
  const el = await open(stubApi({ saveFloorPlan: vi.fn().mockReturnValue(write.promise) }));
  await move(el, "m1", 5);
  await press(el, "save");
  expect(button(el, "save")!.disabled).toBe(true);
  write.reject({ code: "server.internal" });
  await flush(el);
  expectSave(el, "awake");
});

it("an older copy offers Reload, keeping Save available", async () => {
  const saveFloorPlan = vi
    .fn()
    .mockRejectedValue({ code: "floor_plan.out_of_date", params: { zoneId: "z1", revision: 4 } });
  const el = await open(stubApi({ saveFloorPlan }));
  expect(button(el, "load-newer")).toBeNull();
  await move(el, "m1", 5);
  await press(el, "save");
  expect(message(el)).toBe("Someone else changed this floor plan.");
  expect(button(el, "load-newer")!.textContent!.trim()).toBe("Reload");
  expectSave(el, "awake");
});

it("offers Reload in Spanish", async () => {
  setLocale("es-ES");
  const saveFloorPlan = vi
    .fn()
    .mockRejectedValue({ code: "floor_plan.out_of_date", params: { zoneId: "z1", revision: 4 } });
  const el = await open(stubApi({ saveFloorPlan }));
  await move(el, "m1", 5);
  await press(el, "save");
  expect(button(el, "load-newer")!.textContent!.trim()).toBe("Recargar");
});

// A wider font than macOS's system one, as CI's Linux Chromium draws: Verdana widens these buttons
// by about 9%. Where Verdana is missing, DejaVu Sans stands in if installed.
it.each([
  ["en-GB", "the system font", ""],
  ["es-ES", "the system font", ""],
  ["es-ES", "a wider font", 'Verdana, "DejaVu Sans"'],
])(
  "keeps Undo, Redo, Cancel and Save on one row at 390 px with Reload shown (%s, %s)",
  async (locale, _name, font) => {
    setLocale(locale);
    const before = [window.innerWidth, window.innerHeight] as const;
    await page.viewport(390, 844);
    onTestFinished(() => page.viewport(...before));
    const saveFloorPlan = vi
      .fn()
      .mockRejectedValue({ code: "floor_plan.out_of_date", params: { zoneId: "z1", revision: 4 } });
    const el = await open(stubApi({ saveFloorPlan }));
    if (font !== "") el.style.setProperty("--wt-font-family", font);
    await expect.poll(() => el.shadowRoot!.querySelector("wt-sheet")).not.toBeNull();
    await move(el, "m1", 5);
    await press(el, "save");
    expect(button(el, "load-newer")).not.toBeNull();
    const top = (node: Element) => Math.round(node.getBoundingClientRect().top);
    const close = el.shadowRoot!.querySelector("[data-action=close]")!;
    expect(top(close)).toBe(top(button(el, "save")!));
    expect(top(button(el, "undo")!)).toBe(top(button(el, "save")!));
    expect(top(button(el, "redo")!)).toBe(top(button(el, "save")!));
    expect(top(button(el, "load-newer")!)).toBeLessThan(top(button(el, "save")!));
  },
);

// The owner's header order for this screen (A502), against the house's Cancel-first rule.
it.each([
  [1280, 800],
  [390, 844],
])("puts Undo, Redo, Cancel and Save left to right at %i px", async (width, height) => {
  const before = [window.innerWidth, window.innerHeight] as const;
  await page.viewport(width, height);
  onTestFinished(() => page.viewport(...before));
  const el = await open(stubApi());
  await expect.poll(() => el.shadowRoot!.querySelector("wt-sheet, .layout")).not.toBeNull();
  const left = (node: Element) => node.getBoundingClientRect().left;
  const close = el.shadowRoot!.querySelector("[data-action=close]")!;
  expect(left(button(el, "undo")!)).toBeLessThan(left(button(el, "redo")!));
  expect(left(button(el, "redo")!)).toBeLessThan(left(close));
  expect(left(close)).toBeLessThan(left(button(el, "save")!));
});

it("Reload replaces the draft and writes nothing", async () => {
  const saveFloorPlan = vi
    .fn()
    .mockRejectedValue({ code: "floor_plan.out_of_date", params: { zoneId: "z1", revision: 4 } });
  const getFloorPlan = vi
    .fn()
    .mockResolvedValueOnce(plan())
    .mockResolvedValueOnce({ ...plan(7), revision: 4 });
  const el = await open(stubApi({ saveFloorPlan, getFloorPlan }));
  await move(el, "m1", 5);
  await press(el, "save");
  await press(el, "load-newer");
  expect(placed(el, "m1").x).toBe(7);
  expectSave(el, "quiet");
  expect(button(el, "undo")!.disabled).toBe(true);
  expect(button(el, "load-newer")).toBeNull();
  expect(message(el)).toBe("");
  expect(saveFloorPlan).toHaveBeenCalledTimes(1);
  await move(el, "m1", 9);
  await press(el, "save");
  expect(saveFloorPlan.mock.calls[1]![2].revision).toBe(4);
});

it("an accepted save whose answer lands after another zone opened changes nothing there", async () => {
  const write = deferred<{ revision: number; ids: Record<string, string> }>();
  const saveFloorPlan = vi
    .fn()
    .mockReturnValueOnce(write.promise)
    .mockReturnValue(new Promise(() => {}));
  const bar: FloorPlan = { ...plan(), zoneId: "z2", tables: [plan().tables[0]!] };
  const getFloorPlan = vi.fn((_setId: string, zoneId: string) =>
    Promise.resolve(zoneId === "z2" ? bar : plan()),
  );
  const el = await open(stubApi({ saveFloorPlan, getFloorPlan }));
  await move(el, "m1", 5);
  await press(el, "save");
  history.pushState(null, "", "/floor-plan/set/s1/zone/z2");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await flush(el);
  await move(el, "m1", 9);
  write.resolve({ revision: 9, ids: savedIds });
  await flush(el);
  expect(placed(el, "m1").x).toBe(9);
  expectSave(el, "awake");
  expect(getFloorPlan).toHaveBeenCalledTimes(2);
  await press(el, "save");
  expect(saveFloorPlan).toHaveBeenCalledTimes(2);
  expect(saveFloorPlan.mock.calls[1]![2].revision).toBe(3);
});

it("a refused save whose answer lands after the page left shows nothing", async () => {
  const write = deferred<{ revision: number; ids: Record<string, string> }>();
  const saveFloorPlan = vi.fn().mockReturnValueOnce(write.promise);
  const el = await open(stubApi({ saveFloorPlan }));
  await move(el, "m1", 5);
  await press(el, "save");
  const parent = el.parentNode!;
  el.remove();
  parent.append(el);
  await el.updateComplete;
  write.reject({ code: "floor_plan.out_of_date", params: { zoneId: "z1", revision: 4 } });
  await flush(el);
  expect(message(el)).toBe("");
  expect(button(el, "load-newer")).toBeNull();
  expectSave(el, "awake");
});

it("a refused save whose answer lands after another zone opened shows nothing, and Save still sends", async () => {
  const write = deferred<{ revision: number; ids: Record<string, string> }>();
  const saveFloorPlan = vi
    .fn()
    .mockReturnValueOnce(write.promise)
    .mockReturnValue(new Promise(() => {}));
  const bar: FloorPlan = { ...plan(), zoneId: "z2", tables: [plan().tables[0]!] };
  const getFloorPlan = vi.fn((_setId: string, zoneId: string) =>
    Promise.resolve(zoneId === "z2" ? bar : plan()),
  );
  const el = await open(stubApi({ saveFloorPlan, getFloorPlan }));
  await move(el, "m1", 5);
  await press(el, "save");
  history.pushState(null, "", "/floor-plan/set/s1/zone/z2");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await flush(el);
  write.reject({ code: "server.internal" });
  await flush(el);
  expect(message(el)).toBe("");
  await move(el, "m1", 9);
  await press(el, "save");
  expect(saveFloorPlan).toHaveBeenCalledTimes(2);
  expect(saveFloorPlan.mock.calls[1]!.slice(0, 2)).toEqual(["s1", "z2"]);
});

it("a refresh's answer that lands after a later save's refresh is dropped", async () => {
  const first = deferred<FloorPlan>();
  const getFloorPlan = vi
    .fn()
    .mockResolvedValueOnce(plan())
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce(plan(9));
  const el = await open(stubApi({ getFloorPlan }));
  await move(el, "m1", 5);
  await press(el, "save");
  await move(el, "m1", 9);
  await press(el, "save");
  expect(getFloorPlan).toHaveBeenCalledTimes(3);
  first.resolve(plan(5));
  await flush(el);
  expect(placed(el, "m1").x).toBe(9);
  expectSave(el, "quiet");
});

it("a successful Reload clears every message", async () => {
  const saveFloorPlan = vi
    .fn()
    .mockRejectedValueOnce({
      code: "floor_plan.out_of_date",
      params: { zoneId: "z1", revision: 4 },
    })
    .mockRejectedValueOnce({ code: "server.internal" });
  const getFloorPlan = vi
    .fn()
    .mockResolvedValueOnce(plan())
    .mockResolvedValueOnce({ ...plan(7), revision: 4 });
  const el = await open(stubApi({ saveFloorPlan, getFloorPlan }));
  await move(el, "m1", 5);
  await press(el, "save");
  await press(el, "save");
  expect(message(el)).toBe("Request unsuccessful, please try again.");
  await press(el, "load-newer");
  expect(message(el)).toBe("");
  expect(button(el, "load-newer")).toBeNull();
});

it("a failed Reload adds a panel and retry keeps the newer-copy warning and draft", async () => {
  const saveFloorPlan = vi
    .fn()
    .mockRejectedValue({ code: "floor_plan.out_of_date", params: { zoneId: "z1", revision: 4 } });
  const getFloorPlan = vi
    .fn()
    .mockResolvedValueOnce(plan())
    .mockRejectedValueOnce({ code: "connection.failed" })
    .mockResolvedValueOnce(plan(7));
  const el = await open(stubApi({ saveFloorPlan, getFloorPlan }));
  await move(el, "m1", 5);
  await press(el, "save");
  const outOfDate = message(el);
  await press(el, "load-newer");
  await flush(el);
  expect(message(el)).toBe(outOfDate);
  const retry = () => el.shadowRoot!.querySelector<WtButton>("[data-first-read-retry]");
  expect(el.shadowRoot!.querySelector("[data-first-read-failed]")?.textContent).toContain(
    "Can't reach the box.",
  );
  expect(placed(el, "m1").x).toBe(5);
  retry()!.click();
  await expect.poll(retry).toBeNull();
  expect(getFloorPlan).toHaveBeenCalledTimes(3);
  expect(saveFloorPlan).toHaveBeenCalledTimes(1);
  expect(message(el)).toBe(outOfDate);
  expect(button(el, "load-newer")).not.toBeNull();
  expect(placed(el, "m1").x).toBe(5);
});

// At the narrowest phone width, with fonts wider than macOS's system one.
describe.each([
  ["en-GB", "the system font", ""],
  ["es-ES", "the system font", ""],
  ["en-GB", "a wider font", 'Verdana, "DejaVu Sans"'],
  ["es-ES", "a wider font", 'Verdana, "DejaVu Sans"'],
])("at 320 px (%s, %s)", (locale, _name, font) => {
  async function narrow(api: DashboardApi): Promise<FloorPlanEditor> {
    setLocale(locale);
    const before = [window.innerWidth, window.innerHeight] as const;
    await page.viewport(320, 700);
    onTestFinished(() => page.viewport(...before));
    const el = await open(api);
    if (font !== "") el.style.setProperty("--wt-font-family", font);
    await expect.poll(() => el.shadowRoot!.querySelector("wt-sheet")).not.toBeNull();
    return el;
  }
  const top = (node: Element) => Math.round(node.getBoundingClientRect().top);
  const expectOneRow = (el: FloorPlanEditor) => {
    const row = top(button(el, "save")!);
    expect(top(el.shadowRoot!.querySelector("[data-action=close]")!)).toBe(row);
    expect(top(button(el, "undo")!)).toBe(row);
    expect(top(button(el, "redo")!)).toBe(row);
  };

  it("keeps Undo, Redo, Cancel and Save on one row", async () => {
    expectOneRow(await narrow(stubApi()));
  });

  it("keeps them on one row with Reload on its own row above", async () => {
    const saveFloorPlan = vi
      .fn()
      .mockRejectedValue({ code: "floor_plan.out_of_date", params: { zoneId: "z1", revision: 4 } });
    const el = await narrow(stubApi({ saveFloorPlan }));
    await move(el, "m1", 5);
    await press(el, "save");
    expectOneRow(el);
    expect(top(button(el, "load-newer")!)).toBeLessThan(top(button(el, "save")!));
  });
});

it("Save pressed again after an older copy hides Reload while it is sent", async () => {
  const write = deferred<{ revision: number; ids: Record<string, string> }>();
  const saveFloorPlan = vi
    .fn()
    .mockRejectedValueOnce({
      code: "floor_plan.out_of_date",
      params: { zoneId: "z1", revision: 4 },
    })
    .mockReturnValueOnce(write.promise);
  const el = await open(stubApi({ saveFloorPlan }));
  await move(el, "m1", 5);
  await press(el, "save");
  expect(button(el, "load-newer")).not.toBeNull();
  await press(el, "save");
  expect(message(el)).toBe("");
  expect(button(el, "load-newer")).toBeNull();
  write.reject({ code: "floor_plan.out_of_date", params: { zoneId: "z1", revision: 4 } });
  await flush(el);
  expect(button(el, "load-newer")).not.toBeNull();
});

it("Reload drops the selection of a table the newer plan no longer has", async () => {
  const saveFloorPlan = vi
    .fn()
    .mockRejectedValue({ code: "floor_plan.out_of_date", params: { zoneId: "z1", revision: 4 } });
  const newer: FloorPlan = { ...plan(), revision: 4, tables: plan().tables.slice(1) };
  const getFloorPlan = vi.fn().mockResolvedValueOnce(plan()).mockResolvedValueOnce(newer);
  const el = await open(stubApi({ saveFloorPlan, getFloorPlan }));
  await fromCanvas(el, "wt-table-select", { key: "m1" });
  await move(el, "m1", 5);
  await press(el, "save");
  await press(el, "load-newer");
  expect(canvas(el).selected).toBeNull();
});

async function toggleRow(el: FloorPlanEditor, key: string): Promise<void> {
  el.shadowRoot!.querySelector("floor-plan-tables-panel")!
    .shadowRoot!.querySelector<HTMLElement>(`li[data-table="${key}"] button[data-action=toggle]`)!
    .click();
  await el.updateComplete;
  await el.shadowRoot!.querySelector("floor-plan-tables-panel")!.updateComplete;
}

const spareM1 = (): FloorPlan => ({
  ...plan(),
  revision: 4,
  tables: plan().tables.map((t) => (t.id === "m1" ? { ...t, placement: null } : t)),
});

it("a table taken off and saved goes back to its old place after the refresh", async () => {
  const getFloorPlan = vi.fn().mockResolvedValueOnce(plan(30)).mockResolvedValue(spareM1());
  const el = await open(stubApi({ getFloorPlan }));
  await toggleRow(el, "m1");
  await press(el, "save");
  expect(getFloorPlan).toHaveBeenCalledTimes(2);
  expectSave(el, "quiet");
  await toggleRow(el, "m1");
  expect(placed(el, "m1")).toEqual({ ...m1Placement, x: 30 });
});

it("a new table taken off before its save goes back to its place under its master id", async () => {
  const after: FloorPlan = {
    ...afterFirstSave,
    tables: afterFirstSave.tables.map((t) => (t.id === "m5" ? { ...t, placement: null } : t)),
  };
  const api = stubApi({
    saveFloorPlan: vi.fn().mockResolvedValue({ revision: 4, ids: { ...savedIds, "new:1": "m5" } }),
    getFloorPlan: vi.fn().mockResolvedValueOnce(plan()).mockResolvedValueOnce(after),
  });
  const el = await open(api);
  await fromCanvas(el, "floor-plan-change", { draft: withT5() });
  await el.shadowRoot!.querySelector("floor-plan-tables-panel")!.updateComplete;
  await toggleRow(el, "new:1");
  await press(el, "save");
  expect(api.getFloorPlan).toHaveBeenCalledTimes(2);
  await toggleRow(el, "m5");
  expect(placed(el, "m5")).toEqual(t5Placement);
});

it("the save body never carries a remembered place", async () => {
  const api = stubApi();
  const el = await open(api);
  await toggleRow(el, "m1");
  await press(el, "save");
  const body = vi.mocked(api.saveFloorPlan).mock.calls[0]![2];
  expect(body.tables[0]).toEqual({
    id: "m1",
    key: "m1",
    label: "T1",
    shortName: "T1",
    typeId: "standard",
    fixed: false,
    placement: null,
    partKeys: [],
  });
});

it("clears the stale warning when retry replaces the plan after undoing the edit", async () => {
  const el = await open(
    stubApi({
      saveFloorPlan: vi.fn().mockRejectedValue({
        code: "floor_plan.out_of_date",
        params: { zoneId: "z1", revision: 4 },
      }),
      getFloorPlan: vi
        .fn()
        .mockResolvedValueOnce(plan())
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValueOnce(plan(7)),
    }),
  );
  await move(el, "m1", 5);
  await press(el, "save");
  await press(el, "undo");
  await press(el, "load-newer");
  await flush(el);
  el.shadowRoot!.querySelector<WtButton>("[data-first-read-retry]")!.click();
  await expect.poll(() => placed(el, "m1").x).toBe(7);
  expect(button(el, "load-newer")).toBeNull();
  expect(message(el)).toBe("");
});

it("undoes and redoes a type change and keeps it when the type has been deleted", async () => {
  const api = stubApi({
    saveFloorPlan: vi
      .fn()
      .mockRejectedValue({ code: "table_type.not_found", params: { typeId: "round" } }),
  });
  const el = await open(api);
  await fromCanvas(el, "floor-plan-change", {
    draft: patchTable(draftFromPlan(plan()), "m1", { typeId: "round" }),
  });
  expectSave(el, "awake");
  await press(el, "undo");
  expectSave(el, "quiet");
  await press(el, "redo");
  await press(el, "save");
  expect(vi.mocked(api.saveFloorPlan).mock.calls[0]![2].tables[0]!.typeId).toBe("round");
  expect(el.fieldError?.message).toBe("This table type no longer exists.");
  expect(el.fieldError).toMatchObject({ key: "m1", field: "typeId" });
  expectSave(el, "awake");
});

it("marks a missing type on the table and keeps the save local", async () => {
  const api = stubApi();
  const el = await open(api);
  await fromCanvas(el, "floor-plan-change", {
    draft: patchTable(draftFromPlan(plan()), "m1", { typeId: "" }),
  });
  await press(el, "save");
  expect(el.fieldError).toMatchObject({ key: "m1", field: "typeId" });
  expect(api.saveFloorPlan).not.toHaveBeenCalled();
});
