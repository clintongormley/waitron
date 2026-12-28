import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtButton, WtDialog, WtFloorMap } from "@waitron/ui";
import { setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import {
  cleanupWidgets,
  expectActionsSideBySide,
  expectActionsStacked,
  expectLoneActionAtLeft,
  floorJobRows,
  mountWidget,
  pageAt,
  resetPage,
  revealFloorCard,
  sizeActionsAsTheTill,
  usePhoneFont,
} from "../widgets/test-helpers.js";
import { es } from "../i18n/strings.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import "./till-floor-screen.js";
import { seated } from "../../test/party-app-fixture.js";
import type { TillApi } from "../api/client.js";
import type { FloorZone, TableState, TableToday } from "../api/floor-api.js";

const zone: FloorZone = {
  id: "z1",
  name: "Dining room",
  displayOrder: 0,
  active: true,
  closesAt: null,
  closed: false,
  hasPlan: true,
  layoutSetName: null,
  layoutDue: null,
  serviceMode: "table_tab",
};

function planned(id: string, x: number, over: Partial<TableToday> = {}): TableState {
  return {
    id,
    label: id.slice(1),
    shortName: id.slice(1),
    zoneId: "z1",
    state: "free",
    condition: "free",
    hasOpenTab: false,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: {
      placement: { x, y: 3, width: 2, height: 2, shape: "round", rotation: 0 },
      seats: 4,
      fixed: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 6,
      ...over,
    },
    signals: [],
    party: null,
  };
}

const moving = (id: string, x: number, over: Partial<TableToday> = {}) =>
  planned(id, x, { needsMoving: true, ...over });

function stubApi() {
  return {
    leaveHereToday: vi.fn<TillApi["leaveHereToday"]>(() =>
      Promise.resolve({ zoneId: "z1", revision: 7 }),
    ),
    markMovedToday: vi.fn<TillApi["markMovedToday"]>(() =>
      Promise.resolve({ zoneId: "z1", revision: 7 }),
    ),
    mergeToday: vi.fn<TillApi["mergeToday"]>(() => Promise.resolve({ zoneId: "z1", revision: 7 })),
    backToSavedToday: vi.fn<TillApi["backToSavedToday"]>(() =>
      Promise.resolve({ zoneId: "z1", revision: 7 }),
    ),
  };
}

type Stub = ReturnType<typeof stubApi>;

async function mount(tables: TableState[], api: Stub = stubApi()) {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    zones: [zone],
    tables,
    api: api as unknown as TillApi,
    canChangeToday: true,
  });
  return el;
}

const mapOf = (el: TillFloorScreen) => el.shadowRoot!.querySelector<WtFloorMap>("wt-floor-map")!;
const drawn = (el: TillFloorScreen, id: string) => mapOf(el).tables.find((each) => each.id === id)!;
const moveDialog = (el: TillFloorScreen) =>
  el.shadowRoot!.querySelector<WtDialog>("[data-move-dialog]");
const refusal = (el: TillFloorScreen) =>
  el.shadowRoot!.querySelector("[data-floor-refusal]")?.textContent?.trim() ?? null;
const footer = (el: TillFloorScreen) =>
  [...moveDialog(el)!.querySelectorAll('[slot="footer"] wt-button')].map((button) =>
    button.textContent!.trim(),
  );
const card = (el: TillFloorScreen, id: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-table="${id}"]`)!;
const freeGroup = (el: TillFloorScreen) =>
  [
    ...el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-disclosure"]>(".floor-job-tables"),
  ].map((group) => ({
    heading: group.heading,
    tables: [...group.querySelectorAll<HTMLElement>("[data-table]")].map(
      ({ dataset }) => dataset.table,
    ),
  }));

const row = (el: TillFloorScreen, id: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`.floor-job-rows [data-job-table="${id}"]`)!;
const rowOpener = (el: TillFloorScreen, id: string) =>
  row(el, id).querySelector<HTMLElement>(".floor-job-open")!;
const openJob = (el: TillFloorScreen, id: string) =>
  page.elementLocator(row(el, id)).getByRole("button", { name: t("floor.job_move") });
const rowMarkMoved = (el: TillFloorScreen, id: string) =>
  row(el, id).querySelector<WtButton>(".floor-job-answers wt-button")!;

/** Presses the table's row, then a button of the window it opens. */
async function pressInWindow(
  el: TillFloorScreen,
  id: string,
  which: "leave-here" | "mark-moved",
): Promise<void> {
  await userEvent.click(openJob(el, id));
  await el.updateComplete;
  await userEvent.click(moveDialog(el)!.querySelector(`[data-${which}]`)!);
  await settle(el);
}

function deferred(): {
  promise: Promise<{ zoneId: string; revision: number }>;
  answer: () => void;
  refuse: (code?: string) => void;
} {
  let answer!: () => void;
  let refuse!: (code?: string) => void;
  const promise = new Promise<{ zoneId: string; revision: number }>((resolve, reject) => {
    answer = () => resolve({ zoneId: "z1", revision: 7 });
    refuse = (code = "floor_today.out_of_date") => reject({ code });
  });
  return { promise, answer, refuse };
}

// A second request in the same room can only run after the first response.
async function finishRoomTurn(first: ReturnType<typeof deferred>): Promise<void> {
  first.answer();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function send(target: Element, type: string, detail?: unknown): void {
  target.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}

async function settle(el: TillFloorScreen): Promise<void> {
  for (let i = 0; i < 3; i++) await Promise.resolve();
  await el.updateComplete;
}

async function tap(el: TillFloorScreen, tableId: string): Promise<void> {
  send(mapOf(el), "wt-table-tap", { tableId });
  await el.updateComplete;
}

/** Shows List, where a table that needs moving has its row. */
async function toList(el: TillFloorScreen): Promise<void> {
  el.wideFloor = true;
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector('.floor-job-rows [data-job="moving"]')).not.toBeNull(),
  );
}

async function openRoomFromHome(el: TillFloorScreen): Promise<void> {
  Object.assign(el, {
    allZones: true,
    tablesAnswered: true,
    useFloorFooter: true,
    setAllZones: (all: boolean) => {
      el.allZones = all;
    },
  });
  await el.updateComplete;
  const room = el.shadowRoot!.querySelector<HTMLElement>('[data-floor-overview-zone="z1"]')!;
  expect(room).toHaveProperty("hint", t("floor.job_move"));
  expect(room.dataset.mark).toBe("moving");
  expect(el.shadowRoot!.querySelector("[data-floor-job-list]")).toBeNull();
  await userEvent.click(room);
  await el.updateComplete;
  expect(mapOf(el).fitKey).toBe("z1");
  el.wideFloor = true;
  await el.updateComplete;
}

async function refuseMarkMoved(el: TillFloorScreen): Promise<void> {
  await tap(el, "t3");
  moveDialog(el)!.querySelector<HTMLElement>("[data-mark-moved]")!.click();
  await settle(el);
}

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

describe("till-floor-screen: a table that needs moving", () => {
  it("is drawn in its old place, with the dashed outline, read as Needs moving", async () => {
    const el = await mount([moving("t3", 12), planned("t4", 30)]);

    const table = drawn(el, "t3");
    expect(table.placement.x).toBe(12);
    expect(table.fill).toBe("free");
    expect(table.outline).toBe("clearing");
    expect(table.description).toBe("Needs moving");
    expect(drawn(el, "t4").description).toBe(t("floor.free"));
  });

  it("shows Needs clearing while it also needs clearing", async () => {
    const el = await mount([{ ...moving("t3", 12), condition: "needs_clearing" }]);

    expect(drawn(el, "t3").fill).toBe("plain");
    expect(drawn(el, "t3").outline).toBe("clearing");
    expect(drawn(el, "t3").description).toBe(t("floor.needs_clearing"));
    await tap(el, "t3");
    expect(el.shadowRoot!.querySelector("[data-clear-dialog]")).not.toBeNull();
    expect(moveDialog(el)).toBeNull();
  });

  it("asks to mark it moved when tapped, and Mark moved sends the room's revision", async () => {
    const api = stubApi();
    const el = await mount([moving("t3", 12)], api);
    const opened: unknown[] = [];
    el.addEventListener("open-table", (event) => opened.push((event as CustomEvent).detail));

    await tap(el, "t3");

    const dialog = moveDialog(el)!;
    expect(dialog.heading).toBe("3 needs moving");
    expect(dialog.textContent).toContain(
      "Mark it moved once it stands, is put away or is taken apart as the new layout has it.",
    );
    expect(dialog.querySelector("[data-move-cancel]")!.textContent!.trim()).toBe("Cancel");
    expect(dialog.querySelector("[data-move-cancel]")!.getAttribute("variant")).toBe("secondary");
    expect(dialog.querySelector("[data-mark-moved]")!.textContent!.trim()).toBe("Mark moved");
    expect(opened).toEqual([]);
    expect(el.shadowRoot!.querySelector("till-seat-dialog")).toBeNull();

    dialog.querySelector<HTMLElement>("[data-mark-moved]")!.click();
    await settle(el);

    expect(api.markMovedToday).toHaveBeenCalledWith("t3", 6);
    expect(moveDialog(el)).toBeNull();
  });

  it("Mark moved is the main action in the table menu", async () => {
    const api = stubApi();
    const el = await mount([moving("t3", 12)], api);
    send(mapOf(el), "wt-table-details", { tableId: "t3" });
    const action = page.getByRole("button", { name: "Mark moved", exact: true });
    await expect.element(action, { timeout: 2000 }).toBeVisible();
    await action.click();
    await settle(el);
    expect(api.markMovedToday).toHaveBeenCalledExactlyOnceWith("t3", 6);
    expect(el.shadowRoot!.querySelector("till-table-details-sheet:not([inert])")).toBeNull();
  });

  it("Cancel closes the question and sends nothing", async () => {
    const api = stubApi();
    const el = await mount([moving("t3", 12)], api);
    await tap(el, "t3");

    moveDialog(el)!.querySelector<HTMLElement>("[data-move-cancel]")!.click();
    await el.updateComplete;

    expect(moveDialog(el)).toBeNull();
    expect(api.markMovedToday).not.toHaveBeenCalled();
  });

  it("asks in Spanish, by today's name for a renamed table", async () => {
    setLocale("es");
    const el = await mount([moving("t3", 12, { name: "Window" })]);
    await tap(el, "t3");

    const dialog = moveDialog(el)!;
    expect(dialog.heading).toBe("Window está por mover");
    expect(dialog.textContent).toContain(
      "Márcala como movida cuando esté colocada, guardada o separada como indica el plano nuevo.",
    );
    expect(dialog.querySelector("[data-mark-moved]")!.textContent!.trim()).toBe("Marcar movida");
  });

  it.each([
    ["one zone", false],
    ["the room opened from All zones", true],
  ] as const)("is not counted or listed as free in %s", async (_where, allZones) => {
    const api = stubApi();
    const el = await mount([moving("t3", 12), planned("t4", 30), planned("t5", 50)], api);
    if (allZones) await openRoomFromHome(el);
    else await toList(el);
    await vi.waitFor(() => expect(row(el, "t3")).not.toBeNull());
    expect(mapOf(el).tables.map((table) => table.id)).toContain("t3");

    expect(freeGroup(el)).toEqual([{ heading: "2 tables free", tables: ["t4", "t5"] }]);
    await revealFloorCard(card(el, "t4"));
    await expect.element(card(el, "t4")).toBeVisible();
    expect(card(el, "t3")).toBeNull();
    expect(floorJobRows(el, "t3")).toEqual([
      { job: "moving", words: t("floor.job_move"), marks: [] },
    ]);

    await userEvent.click(rowMarkMoved(el, "t3"));
    await settle(el);
    expect(api.markMovedToday).toHaveBeenCalledExactlyOnceWith("t3", 6);
  });

  it.each([false, true])(
    "leaves no free group when nothing else is free (opened from All zones: %s)",
    async (allZones) => {
      const el = await mount([moving("t3", 12)]);
      if (allZones) await openRoomFromHome(el);
      else await toList(el);
      await vi.waitFor(() => expect(row(el, "t3")).not.toBeNull());

      expect(freeGroup(el)).toEqual([]);
      expect(el.shadowRoot!.querySelector("[data-floor-calm]")).toBeNull();
    },
  );

  it.each([
    ["free", moving("t3", 12)],
    [
      "seated",
      seated(
        { id: "t3", label: "3", today: moving("t3", 12).today },
        { id: "v3", tableIds: ["t3"] },
      ),
    ],
  ] as const)(
    "on the list a %s table's row asks Cancel, Leave it here or Mark moved, and Leave it here sends the room's revision",
    async (_state, table) => {
      const api = stubApi();
      const el = await mount([table, planned("t4", 30)], api);
      await toList(el);

      await userEvent.click(openJob(el, "t3"));
      await el.updateComplete;
      expect(moveDialog(el)!.heading).toBe("3 needs moving");
      expect(footer(el)).toEqual(["Cancel", "Leave it here", "Mark moved"]);
      await userEvent.click(moveDialog(el)!.querySelector("[data-leave-here]")!);
      await settle(el);

      expect(api.leaveHereToday).toHaveBeenCalledExactlyOnceWith("t3", 6);
      expect(api.markMovedToday).not.toHaveBeenCalled();
      expect(moveDialog(el)).toBeNull();
    },
  );

  it("counts neither of two free joined tables that need moving, and each row's window sends its own table", async () => {
    const api = stubApi();
    const joined = { joinId: "j1", joinSeats: 8 };
    const el = await mount(
      [moving("t3", 12, joined), moving("t4", 14, joined), planned("t5", 30)],
      api,
    );
    await toList(el);
    expect(freeGroup(el)).toEqual([{ heading: "1 table free", tables: ["t5"] }]);

    await pressInWindow(el, "t3", "leave-here");
    expect(api.leaveHereToday.mock.calls).toEqual([["t3", 6]]);
    await pressInWindow(el, "t4", "mark-moved");
    await vi.waitFor(() => expect(api.markMovedToday).toHaveBeenCalledOnce());
    expect(api.markMovedToday.mock.calls[0]![0]).toBe("t4");
    expect(api.leaveHereToday).toHaveBeenCalledOnce();
  });

  it.each(["answers", "refuses", "fails"] as const)(
    "sequences two list presses in one room when the first %s",
    async (outcome) => {
      const api = stubApi();
      const first = deferred();
      api.leaveHereToday.mockImplementationOnce(() => first.promise);
      const el = await mount([moving("t3", 12), moving("t4", 30)], api);
      await toList(el);
      await pressInWindow(el, "t3", "leave-here");
      await userEvent.click(rowMarkMoved(el, "t4"));
      await settle(el);
      expect(api.leaveHereToday).toHaveBeenCalledWith("t3", 6);
      expect(api.markMovedToday).not.toHaveBeenCalled();
      expect(rowMarkMoved(el, "t4").disabled).toBe(true);
      if (outcome === "answers") first.answer();
      else first.refuse(outcome === "refuses" ? "floor_today.out_of_date" : "server.internal");
      await vi.waitFor(() =>
        expect(api.markMovedToday).toHaveBeenCalledWith("t4", outcome === "answers" ? 7 : 6),
      );
      expect(refusal(el)).toBe(
        outcome === "answers"
          ? null
          : codeMessage(outcome === "refuses" ? "floor_today.out_of_date" : "server.internal"),
      );
    },
  );

  it("does not make another room wait for a list press", async () => {
    const api = stubApi();
    const first = deferred();
    api.leaveHereToday.mockImplementationOnce(() => first.promise);
    const el = await mount([moving("t3", 12), { ...moving("t4", 30), zoneId: "z2" }], api);
    el.zones = [zone, { ...zone, id: "z2", name: "Terrace" }];
    await toList(el);
    await pressInWindow(el, "t3", "leave-here");
    el.selectedZoneId = "z2";
    await settle(el);
    expect(el.shadowRoot!.querySelector("[data-floor-job-list]")).not.toBeNull();
    await userEvent.click(rowMarkMoved(el, "t4"));
    await vi.waitFor(() => expect(api.markMovedToday).toHaveBeenCalledWith("t4", 6));
    first.answer();
    await settle(el);
  });

  it("on the list reads Clear the table, and nothing about moving, while it also needs clearing", async () => {
    const el = await mount([
      { ...moving("t3", 12), condition: "needs_clearing" },
      planned("t4", 30),
    ]);
    el.wideFloor = true;
    await el.updateComplete;

    const rows = [...el.shadowRoot!.querySelectorAll<HTMLElement>('[data-job-table="t3"]')];
    expect(rows.map((row) => row.dataset.job)).toEqual(["clearing"]);
    expect(rows[0]!.querySelector(".floor-job-words")!.textContent).toBe("Clear the table");
    expect(rows[0]!.textContent).not.toContain("moving");
    expect(card(el, "t3")).toBeNull();
    expect(freeGroup(el)).toEqual([{ heading: "1 table free", tables: ["t4"] }]);
  });

  it("Join with… is not offered on it, and lists it as a target that cannot be picked", async () => {
    const el = await mount([moving("t3", 12), planned("t4", 30), planned("t5", 50)]);

    send(mapOf(el), "wt-table-details", { tableId: "t3" });
    await el.updateComplete;
    const sheet = el.shadowRoot!.querySelector("till-table-details-sheet")!;
    await sheet.updateComplete;
    expect(sheet.shadowRoot!.querySelector('[data-today-action="join-with"]')).toBeNull();
    send(sheet, "details-close");
    await el.updateComplete;

    send(mapOf(el), "wt-table-details", { tableId: "t4" });
    await el.updateComplete;
    const other = el.shadowRoot!.querySelector("till-table-details-sheet")!;
    await other.updateComplete;
    other.shadowRoot!.querySelector<HTMLElement>('[data-today-action="join-with"]')!.click();
    await settle(el);

    const dialog =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-join-with-dialog"]>(
        "till-join-with-dialog",
      )!;
    expect(dialog.targets.map((table) => table.id)).toEqual(["t3", "t5"]);
    await dialog.updateComplete;
    const row = dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
      'wt-choice-tile[data-target="t3"]',
    )!;
    await row.updateComplete;
    expect(row.disabled).toBe(true);
    const state = row.shadowRoot!.querySelector("[part=hint]")!.textContent;
    expect(state).toBe("Needs moving");
    expect(state).toBe(t("floor.needs_moving"));
    expect(dialog.shadowRoot!.querySelector("[data-target-reason]")).toBeNull();
    expect(dialog.shadowRoot!.textContent).not.toContain(codeMessage("table.needs_moving"));
  });

  it("replaces a refusal when another action is refused", async () => {
    const api = stubApi();
    api.markMovedToday.mockRejectedValue({ code: "table.booked", tableId: "t3" });
    api.mergeToday.mockRejectedValueOnce({ code: "table.needs_moving", tableId: "t3" });
    const el = await mount([moving("t3", 12), planned("t4", 30)], api);
    await refuseMarkMoved(el);
    expect(refusal(el)).toBe("3 has a booking.");

    send(mapOf(el), "wt-table-drag-end", { tableId: "t4", x: 30, y: 3, targetId: "t3" });
    await settle(el);
    expect(api.mergeToday).not.toHaveBeenCalled();
    send(el.shadowRoot!.querySelector("till-today-seats-dialog")!, "today-seats-confirm", {
      seats: 6,
    });
    await settle(el);
    expect(refusal(el)).toBe("3 needs moving.");
  });

  it("clears a refusal once a later write succeeds", async () => {
    const api = stubApi();
    api.markMovedToday.mockRejectedValue({ code: "table.booked", tableId: "t3" });
    const el = await mount([moving("t3", 12), planned("t4", 30)], api);
    await refuseMarkMoved(el);
    expect(refusal(el)).toBe("3 has a booking.");

    send(mapOf(el), "wt-table-drag-end", { tableId: "t4", x: 30, y: 3, targetId: "t3" });
    await settle(el);
    expect(api.mergeToday).not.toHaveBeenCalled();
    send(el.shadowRoot!.querySelector("till-today-seats-dialog")!, "today-seats-confirm", {
      seats: 6,
    });
    await settle(el);
    expect(api.mergeToday).toHaveBeenCalledOnce();
    expect(refusal(el)).toBeNull();
  });

  it("names the table a needs-moving refusal names, and falls back to the code's words", async () => {
    const api = stubApi();
    api.mergeToday.mockRejectedValueOnce({ code: "table.needs_moving", tableId: "t3" });
    const el = await mount([moving("t3", 12), planned("t4", 30)], api);

    send(mapOf(el), "wt-table-drag-end", { tableId: "t4", x: 30, y: 3, targetId: "t3" });
    await settle(el);
    expect(api.mergeToday).not.toHaveBeenCalled();
    send(el.shadowRoot!.querySelector("till-today-seats-dialog")!, "today-seats-confirm", {
      seats: 6,
    });
    await settle(el);
    expect(refusal(el)).toBe("3 needs moving.");

    setLocale("es");
    api.markMovedToday.mockRejectedValueOnce({ code: "table.needs_moving", tableId: "t9" });
    await tap(el, "t3");
    moveDialog(el)!.querySelector<HTMLElement>("[data-mark-moved]")!.click();
    await settle(el);
    expect(refusal(el)).toBe(codeMessage("table.needs_moving", "es"));
  });

  it("names a renamed table in a needs-moving refusal, in Spanish", async () => {
    setLocale("es");
    const api = stubApi();
    api.markMovedToday.mockRejectedValue({ code: "table.needs_moving", tableId: "t3" });
    const el = await mount([moving("t3", 12)], api);
    await tap(el, "t3");
    moveDialog(el)!.querySelector<HTMLElement>("[data-mark-moved]")!.click();
    await settle(el);
    expect(refusal(el)).toBe("3 está por mover.");

    el.tables = [moving("t3", 12, { name: "Window" })];
    await el.updateComplete;
    await tap(el, "t3");
    moveDialog(el)!.querySelector<HTMLElement>("[data-mark-moved]")!.click();
    await settle(el);
    expect(refusal(el)).toBe("Window está por mover.");
  });

  it("offers no Mark moved on a device that cannot change today's plan", async () => {
    const el = await mount([moving("t3", 12)]);
    el.canChangeToday = false;
    await el.updateComplete;

    await tap(el, "t3");
    expect(moveDialog(el)!.querySelector("[data-move-cancel]")).not.toBeNull();
    expect(moveDialog(el)!.querySelector("[data-mark-moved]")).toBeNull();
    expect(moveDialog(el)!.querySelector("[data-leave-here]")).toBeNull();
    moveDialog(el)!.querySelector<HTMLElement>("[data-move-cancel]")!.click();
    await el.updateComplete;

    await toList(el);
    expect(row(el, "t3").querySelector("wt-button")).toBeNull();
    await userEvent.click(openJob(el, "t3"));
    await el.updateComplete;
    expect(footer(el)).toEqual(["Cancel"]);
    await userEvent.click(moveDialog(el)!.querySelector("[data-move-cancel]")!);
    await el.updateComplete;
    rowOpener(el, "t3").focus();
    await userEvent.keyboard("{Shift>}{F10}{/Shift}");
    await expect
      .element(page.getByRole("dialog", { name: "3", exact: true }), { timeout: 2000 })
      .toBeVisible();
    expect(page.getByRole("button", { name: "Mark moved" }).query()).toBeNull();
  });

  it("closes the question once a read no longer has the table needing moving", async () => {
    const el = await mount([moving("t3", 12)]);
    await tap(el, "t3");
    expect(moveDialog(el)).not.toBeNull();

    el.tables = [planned("t3", 40)];
    await el.updateComplete;

    expect(moveDialog(el)).toBeNull();
  });

  it("asks the floor to read again once Mark moved is answered", async () => {
    const el = await mount([moving("t3", 12)]);
    const refreshes: unknown[] = [];
    el.addEventListener("floor-refresh", (event) => refreshes.push((event as CustomEvent).detail));
    await tap(el, "t3");
    moveDialog(el)!.querySelector<HTMLElement>("[data-mark-moved]")!.click();
    await settle(el);

    expect(refreshes).toHaveLength(1);
    expect(refusal(el)).toBeNull();
  });

  it("names the table a booking holds back when Mark moved is refused for it", async () => {
    const api = stubApi();
    api.markMovedToday.mockRejectedValue({
      code: "table.booked",
      tableId: "t4",
      date: "2026-10-18",
      time: "21:00",
    });
    const el = await mount([moving("t3", 12), planned("t4", 30)], api);
    await tap(el, "t3");
    moveDialog(el)!.querySelector<HTMLElement>("[data-mark-moved]")!.click();
    await settle(el);
    expect(refusal(el)).toBe("4 has a booking.");

    setLocale("es");
    el.tables = [moving("t3", 12), planned("t4", 30, { name: "Window" })];
    await el.updateComplete;
    await tap(el, "t3");
    moveDialog(el)!.querySelector<HTMLElement>("[data-mark-moved]")!.click();
    await settle(el);
    expect(refusal(el)).toBe("Window tiene una reserva.");
  });

  it("says a booking holds a table back in the code's own words when the read lacks that table", async () => {
    const api = stubApi();
    api.markMovedToday.mockRejectedValue({ code: "table.booked", tableId: "t9" });
    const el = await mount([moving("t3", 12)], api);
    await tap(el, "t3");
    moveDialog(el)!.querySelector<HTMLElement>("[data-mark-moved]")!.click();
    await settle(el);

    expect(refusal(el)).toBe("That table has a booking.");
    expect(refusal(el)).not.toBe(codeMessage("server.internal"));
  });

  it.each([
    ["en", "Window still has an open order."],
    ["es", "Window todavía tiene un pedido abierto."],
  ] as const)(
    "names the table with an open order in a Mark moved refusal (%s)",
    async (locale, text) => {
      setLocale(locale);
      const api = stubApi();
      api.markMovedToday.mockRejectedValue({ code: "table.open_delivery_order", tableId: "t4" });
      const el = await mount([moving("t3", 12), planned("t4", 30, { name: "Window" })], api);
      await refuseMarkMoved(el);
      expect(refusal(el)).toBe(text);
    },
  );

  it("says what still holds the table back in that code's own words", async () => {
    const api = stubApi();
    api.markMovedToday.mockRejectedValue({ code: "tab.already_open", tableId: "t4" });
    const el = await mount([moving("t3", 12), planned("t4", 30)], api);
    await tap(el, "t3");
    moveDialog(el)!.querySelector<HTMLElement>("[data-mark-moved]")!.click();
    await settle(el);

    expect(refusal(el)).toBe(codeMessage("tab.already_open"));
  });

  it("asks Cancel, Leave it here or Mark moved, in that order, and Leave it here sends the room's revision", async () => {
    const api = stubApi();
    const el = await mount([moving("t3", 12)], api);
    await tap(el, "t3");

    expect(footer(el)).toEqual(["Cancel", "Leave it here", "Mark moved"]);
    moveDialog(el)!.querySelector<HTMLElement>("[data-leave-here]")!.click();
    await settle(el);

    expect(api.leaveHereToday).toHaveBeenCalledWith("t3", 6);
    expect(api.markMovedToday).not.toHaveBeenCalled();
    expect(moveDialog(el)).toBeNull();
  });

  it("asks the three in Spanish", async () => {
    setLocale("es");
    const el = await mount([moving("t3", 12)]);
    await tap(el, "t3");

    expect(footer(el)).toEqual(["Cancelar", "Dejar aquí", "Marcar movida"]);
  });

  it("on the list opens nothing from the row and turns its Mark moved off while the box is offline", async () => {
    const api = stubApi();
    const el = await mount([moving("t3", 12)], api);
    await toList(el);
    expect(rowMarkMoved(el, "t3").disabled).toBe(false);
    el.offlineAt = Date.now();
    await el.updateComplete;

    expect(rowMarkMoved(el, "t3").disabled).toBe(true);
    expect(rowOpener(el, "t3").getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(openJob(el, "t3"), { force: true });
    await userEvent.click(rowMarkMoved(el, "t3"), { force: true });
    await settle(el);
    expect(moveDialog(el)).toBeNull();
    expect(api.markMovedToday).not.toHaveBeenCalled();
  });

  it.each(["leave-here", "mark-moved"] as const)(
    "sends nothing from a window already open when the box goes offline (%s)",
    async (which) => {
      const api = stubApi();
      const el = await mount([moving("t3", 12)], api);
      await toList(el);
      await userEvent.click(openJob(el, "t3"));
      el.offlineAt = Date.now();
      await el.updateComplete;

      await userEvent.click(moveDialog(el)!.querySelector(`[data-${which}]`)!);
      await settle(el);
      expect(api.leaveHereToday).not.toHaveBeenCalled();
      expect(api.markMovedToday).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["en", "Move the table", "Window needs moving", ["Cancel", "Leave it here", "Mark moved"]],
    ["es", "Mover la mesa", "Window está por mover", ["Cancelar", "Dejar aquí", "Marcar movida"]],
  ] as const)(
    "on the list names a renamed table by today's name in its row and window (%s)",
    async (locale, words, heading, buttons) => {
      setLocale(locale);
      const el = await mount([moving("t3", 12, { name: "Window" })]);
      await toList(el);
      expect(row(el, "t3").querySelector(".floor-job-name")!.textContent).toBe("Window");
      expect(floorJobRows(el, "t3")).toEqual([{ job: "moving", words, marks: [] }]);

      await userEvent.click(openJob(el, "t3"));
      await el.updateComplete;
      expect(moveDialog(el)!.heading).toBe(heading);
      expect(footer(el)).toEqual(buttons);
    },
  );

  it("asks the floor to read again once Leave it here is answered", async () => {
    const el = await mount([moving("t3", 12)]);
    const refreshes: unknown[] = [];
    el.addEventListener("floor-refresh", (event) => refreshes.push((event as CustomEvent).detail));
    await tap(el, "t3");
    moveDialog(el)!.querySelector<HTMLElement>("[data-leave-here]")!.click();
    await settle(el);

    expect(refreshes).toHaveLength(1);
    expect(refusal(el)).toBeNull();
  });

  it("says the room has moved on when Leave it here is refused", async () => {
    const api = stubApi();
    api.leaveHereToday.mockRejectedValue({ code: "floor_today.out_of_date" });
    const el = await mount([moving("t3", 12)], api);
    await tap(el, "t3");
    moveDialog(el)!.querySelector<HTMLElement>("[data-leave-here]")!.click();
    await settle(el);

    expect(refusal(el)).toBe(codeMessage("floor_today.out_of_date"));
  });

  it("offers Join with… once the floor read no longer shows the table needing moving", async () => {
    const el = await mount([moving("t3", 12), planned("t4", 30)]);
    el.tables = [planned("t3", 12), planned("t4", 30)];
    await el.updateComplete;

    send(mapOf(el), "wt-table-details", { tableId: "t3" });
    await el.updateComplete;
    const sheet = el.shadowRoot!.querySelector("till-table-details-sheet")!;
    await sheet.updateComplete;
    expect(sheet.shadowRoot!.querySelector('[data-today-action="join-with"]')).not.toBeNull();
  });
  it("on the list sends Leave it here once while it is being sent, however often it is pressed", async () => {
    const api = stubApi();
    const first = deferred();
    api.leaveHereToday.mockReturnValueOnce(first.promise);
    const el = await mount([moving("t3", 12), planned("t4", 30)], api);
    await toList(el);

    await pressInWindow(el, "t3", "leave-here");
    await pressInWindow(el, "t3", "leave-here");
    await finishRoomTurn(first);

    expect(api.leaveHereToday).toHaveBeenCalledExactlyOnceWith("t3", 6);
  });

  it("on the list sends no Mark moved from the row or its window while Leave it here is being sent", async () => {
    const api = stubApi();
    const first = deferred();
    api.leaveHereToday.mockReturnValueOnce(first.promise);
    const el = await mount([moving("t3", 12), planned("t4", 30)], api);
    await toList(el);

    await pressInWindow(el, "t3", "leave-here");
    expect(rowMarkMoved(el, "t3").disabled).toBe(true);
    await userEvent.click(rowMarkMoved(el, "t3"), { force: true });
    await settle(el);
    await pressInWindow(el, "t3", "mark-moved");
    await finishRoomTurn(first);

    expect(api.markMovedToday).not.toHaveBeenCalled();
  });

  it("on the list ignores a press on the row or in its window while the row's Mark moved is being sent", async () => {
    const api = stubApi();
    const first = deferred();
    api.markMovedToday.mockReturnValueOnce(first.promise);
    const el = await mount([moving("t3", 12), planned("t4", 30)], api);
    await toList(el);

    await userEvent.click(rowMarkMoved(el, "t3"));
    await settle(el);
    rowMarkMoved(el, "t3").click();
    await pressInWindow(el, "t3", "mark-moved");
    await pressInWindow(el, "t3", "leave-here");
    await finishRoomTurn(first);

    expect(api.markMovedToday).toHaveBeenCalledOnce();
    expect(api.leaveHereToday).not.toHaveBeenCalled();
  });

  it("on the list lets the row and its window act again once Leave it here is answered or refused", async () => {
    const api = stubApi();
    const first = deferred();
    const second = deferred();
    api.leaveHereToday.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const el = await mount([moving("t3", 12), planned("t4", 30)], api);
    // As tall as the page gives it, so a refusal floats under the rows rather than over them.
    el.style.height = `${innerHeight}px`;
    await toList(el);

    await pressInWindow(el, "t3", "leave-here");
    expect(rowMarkMoved(el, "t3").disabled).toBe(true);
    first.answer();
    await settle(el);
    expect(rowMarkMoved(el, "t3").disabled).toBe(false);

    await pressInWindow(el, "t3", "leave-here");
    expect(api.leaveHereToday).toHaveBeenCalledTimes(2);
    second.refuse();
    await settle(el);
    expect(refusal(el)).toBe(codeMessage("floor_today.out_of_date"));
    expect(rowMarkMoved(el, "t3").disabled).toBe(false);

    await userEvent.click(rowMarkMoved(el, "t3"));
    await settle(el);
    expect(api.markMovedToday).toHaveBeenCalledOnce();
  });

  it("sends no Mark moved from the map's question while the row's Leave it here for that table is being sent", async () => {
    const api = stubApi();
    const first = deferred();
    api.leaveHereToday.mockReturnValueOnce(first.promise);
    const el = await mount([moving("t3", 12), planned("t4", 30)], api);
    await toList(el);
    await pressInWindow(el, "t3", "leave-here");

    el.wideFloor = false;
    await el.updateComplete;
    await tap(el, "t3");
    moveDialog(el)!.querySelector<HTMLElement>("[data-mark-moved]")!.click();
    await settle(el);
    await finishRoomTurn(first);

    expect(api.leaveHereToday).toHaveBeenCalledOnce();
    expect(api.markMovedToday).not.toHaveBeenCalled();
  });
});

describe("till-floor-screen: the clear and move windows' buttons, in Spanish", () => {
  async function rowAt(width: number, tables: TableState[], canChangeToday = true, height = 844) {
    onTestFinished(resetPage);
    await usePhoneFont();
    setLocale("es");
    await pageAt(width, height);
    const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      zones: [zone],
      tables,
      api: stubApi() as unknown as TillApi,
      canChangeToday,
    });
    sizeActionsAsTheTill(el);
    await tap(el, "t3");
    const row = el.shadowRoot!.querySelector(
      ':is([data-clear-dialog], [data-move-dialog]) wt-form-actions[slot="footer"]',
    )!;
    expect(row).not.toBeNull();
    return row;
  }

  it.each([
    [390, 844, "stacked, Cancelar on top", expectActionsStacked],
    [
      568,
      320,
      "Cancelar at the left, Dejar aquí and Marcar movida at the right",
      expectActionsSideBySide,
    ],
    [
      1024,
      844,
      "Cancelar at the left, Dejar aquí and Marcar movida at the right",
      expectActionsSideBySide,
    ],
  ] as const)(
    "at %i × %i px the move window's three buttons are %s",
    async (width, height, _look, expectActions) => {
      const row = await rowAt(width, [moving("t3", 12)], true, height);
      await vi.waitFor(
        () =>
          expectActions(row, [es["action.cancel"], es["floor.leave_here"], es["floor.mark_moved"]]),
        5_000,
      );
      expect(row.querySelector('[slot="cancel"]')).toBe(row.querySelector("[data-move-cancel]"));
    },
  );

  it.each([390, 1024])(
    "puts Cancelar at the clear window's left and Marcar recogida at its right, at %i px",
    async (width) => {
      const row = await rowAt(width, [{ ...planned("t3", 12), condition: "needs_clearing" }]);
      await vi.waitFor(
        () => expectActionsSideBySide(row, [es["action.cancel"], es["floor.mark_cleared"]]),
        5_000,
      );
      expect(row.querySelector('[slot="cancel"]')).toBe(row.querySelector("[data-clear-cancel]"));
    },
  );

  it.each([390, 1024])(
    "puts the move window's lone Cancelar at its left where this device cannot change the plan, at %i px",
    async (width) => {
      const row = await rowAt(width, [moving("t3", 12)], false);
      await vi.waitFor(() => expectLoneActionAtLeft(row, es["action.cancel"]), 5_000);
      expect(row.querySelector('[slot="cancel"]')).toBe(row.querySelector("[data-move-cancel]"));
    },
  );
});
