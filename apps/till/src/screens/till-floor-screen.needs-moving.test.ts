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
  mountWidget,
  pageAt,
  resetPage,
  revealFloorCard,
  sizeActionsAsTheTill,
  toggleFloorView,
  usePhoneFont,
} from "../widgets/test-helpers.js";
import { es } from "../i18n/strings.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import "./till-floor-screen.js";
import type { TillApi } from "../api/client.js";
import type { FloorZone, TableState, TableToday } from "../api/floor-api.js";

const zone: FloorZone = {
  id: "z1",
  name: "Comedor",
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

const cardButton = (el: TillFloorScreen, id: string, which: "leave-here" | "mark-moved") =>
  card(el, id).querySelector<WtButton>(`[data-${which}]`)!;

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

/** Shows List and opens its folded "free" group, where a free table that needs moving has its card. */
async function toList(el: TillFloorScreen): Promise<void> {
  await toggleFloorView(el);
  const free = await vi.waitFor(() => {
    const found = el.shadowRoot!.querySelector("wt-disclosure .state-free");
    expect(found).not.toBeNull();
    return found!;
  });
  await revealFloorCard(free);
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
    const el = await mount([moving("t3", 12, { name: "Ventana" })]);
    await tap(el, "t3");

    const dialog = moveDialog(el)!;
    expect(dialog.heading).toBe("Ventana está por mover");
    expect(dialog.textContent).toContain(
      "Márcala como movida cuando esté colocada, guardada o separada como indica el plano nuevo.",
    );
    expect(dialog.querySelector("[data-mark-moved]")!.textContent!.trim()).toBe("Marcar movida");
  });

  it("in the opened free group is a plain card reading Needs moving, whose Mark moved sends the room's revision", async () => {
    const api = stubApi();
    const el = await mount([moving("t3", 12), planned("t4", 30)], api);
    await toList(el);

    const plain = card(el, "t3");
    expect(plain.tagName).toBe("DIV");
    expect(plain.closest("wt-disclosure")!.heading).toBe("2 tables free");
    expect(plain.querySelector("[data-needs-moving]")!.textContent).toBe("Needs moving");
    expect(card(el, "t4").querySelector("[data-needs-moving]")).toBeNull();

    await userEvent.click(cardButton(el, "t3", "mark-moved"));
    await settle(el);

    expect(api.markMovedToday).toHaveBeenCalledExactlyOnceWith("t3", 6);
  });

  it.each(["answers", "refuses", "fails"] as const)(
    "sequences two list presses in one room when the first %s",
    async (outcome) => {
      const api = stubApi();
      const first = deferred();
      api.leaveHereToday.mockImplementationOnce(() => first.promise);
      const el = await mount([moving("t3", 12), moving("t4", 30)], api);
      await toList(el);
      cardButton(el, "t3", "leave-here").click();
      cardButton(el, "t4", "mark-moved").click();
      await settle(el);
      expect(api.leaveHereToday).toHaveBeenCalledWith("t3", 6);
      expect(api.markMovedToday).not.toHaveBeenCalled();
      expect(cardButton(el, "t4", "mark-moved").disabled).toBe(true);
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
    cardButton(el, "t3", "leave-here").click();
    await settle(el);
    el.selectedZoneId = "z2";
    await settle(el);
    await toList(el);
    cardButton(el, "t4", "mark-moved").click();
    await vi.waitFor(() => expect(api.markMovedToday).toHaveBeenCalledWith("t4", 6));
    first.answer();
    await settle(el);
  });

  it("on the list reads Clear the table, and nothing about moving, while it also needs clearing", async () => {
    const el = await mount([{ ...moving("t3", 12), condition: "needs_clearing" }]);
    await toggleFloorView(el);

    const rows = [...el.shadowRoot!.querySelectorAll<HTMLElement>('[data-job-table="t3"]')];
    expect(rows.map((row) => row.dataset.job)).toEqual(["clearing"]);
    expect(rows[0]!.querySelector(".floor-job-words")!.textContent).toBe("Clear the table");
    expect(rows[0]!.textContent).not.toContain("moving");
    expect(card(el, "t3")).toBeNull();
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

    el.tables = [moving("t3", 12, { name: "Ventana" })];
    await el.updateComplete;
    await tap(el, "t3");
    moveDialog(el)!.querySelector<HTMLElement>("[data-mark-moved]")!.click();
    await settle(el);
    expect(refusal(el)).toBe("Ventana está por mover.");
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
    expect(card(el, "t3").querySelector("[data-needs-moving]")).not.toBeNull();
    expect(card(el, "t3").querySelector("[data-mark-moved]")).toBeNull();
    expect(card(el, "t3").querySelector("[data-leave-here]")).toBeNull();
    const opener = page.getByRole("button", { name: "3, Needs moving", exact: true });
    await expect.element(opener, { timeout: 2000 }).toBeVisible();
    (opener.element() as HTMLElement).focus();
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
    el.tables = [moving("t3", 12), planned("t4", 30, { name: "Ventana" })];
    await el.updateComplete;
    await tap(el, "t3");
    moveDialog(el)!.querySelector<HTMLElement>("[data-mark-moved]")!.click();
    await settle(el);
    expect(refusal(el)).toBe("Ventana tiene una reserva.");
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

  it("in the opened free group the card offers Leave it here before Mark moved", async () => {
    const api = stubApi();
    const el = await mount([moving("t3", 12), planned("t4", 30)], api);
    await toList(el);

    const plain = card(el, "t3");
    expect(
      [...plain.querySelectorAll("wt-button")].map((each) => each.textContent!.trim()),
    ).toEqual(["Leave it here", "Mark moved"]);
    await userEvent.click(cardButton(el, "t3", "leave-here"));
    await settle(el);

    expect(api.leaveHereToday).toHaveBeenCalledWith("t3", 6);
    expect(api.markMovedToday).not.toHaveBeenCalled();
  });

  it("turns the free group's Leave it here and Mark moved off while the box is offline", async () => {
    const api = stubApi();
    const el = await mount([moving("t3", 12)], api);
    await toList(el);
    const off = () =>
      (["leave-here", "mark-moved"] as const).map((which) => cardButton(el, "t3", which).disabled);
    expect(off()).toEqual([false, false]);
    el.offlineAt = Date.now();
    await el.updateComplete;
    expect(off()).toEqual([true, true]);
    el.canChangeToday = false;
    await el.updateComplete;
    expect(card(el, "t3").querySelector(".card-open")!.getAttribute("aria-disabled")).toBe("true");
  });

  it("speaks today's name and the saved one on a card without Leave it here and Mark moved", async () => {
    const el = await mount([moving("t3", 12, { name: "Window" })]);
    el.canChangeToday = false;
    await toList(el);
    expect(card(el, "t3").querySelector(".card-open")!.getAttribute("aria-label")).toBe(
      "Window 3, Needs moving",
    );
  });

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
    api.leaveHereToday.mockReturnValue(new Promise(() => {}));
    const el = await mount([moving("t3", 12), planned("t4", 30)], api);
    await toList(el);

    await userEvent.click(cardButton(el, "t3", "leave-here"));
    await settle(el);
    await userEvent.click(cardButton(el, "t3", "leave-here"));
    await settle(el);

    expect(api.leaveHereToday).toHaveBeenCalledExactlyOnceWith("t3", 6);
  });

  it("on the list sends no Mark moved while the card's Leave it here is being sent", async () => {
    const api = stubApi();
    api.leaveHereToday.mockReturnValue(new Promise(() => {}));
    const el = await mount([moving("t3", 12), planned("t4", 30)], api);
    await toList(el);

    await userEvent.click(cardButton(el, "t3", "leave-here"));
    await settle(el);
    await userEvent.click(cardButton(el, "t3", "mark-moved"));
    await settle(el);

    expect(api.markMovedToday).not.toHaveBeenCalled();
  });

  it("on the list ignores a press that reaches either card button while one is being sent", async () => {
    const api = stubApi();
    api.markMovedToday.mockReturnValue(new Promise(() => {}));
    const el = await mount([moving("t3", 12), planned("t4", 30)], api);
    await toList(el);

    cardButton(el, "t3", "mark-moved").click();
    await settle(el);
    cardButton(el, "t3", "mark-moved").click();
    cardButton(el, "t3", "leave-here").click();
    await settle(el);

    expect(api.markMovedToday).toHaveBeenCalledOnce();
    expect(api.leaveHereToday).not.toHaveBeenCalled();
  });

  it("on the list draws the pressed card button busy in its own colour and the other one off while it is sent", async () => {
    const api = stubApi();
    api.leaveHereToday.mockReturnValue(new Promise(() => {}));
    const el = await mount([moving("t3", 12), planned("t4", 30)], api);
    await toList(el);
    expect(cardButton(el, "t3", "leave-here").loading).toBe(false);
    expect(cardButton(el, "t3", "mark-moved").disabled).toBe(false);

    await userEvent.click(cardButton(el, "t3", "leave-here"));
    await settle(el);

    const leave = cardButton(el, "t3", "leave-here");
    const moved = cardButton(el, "t3", "mark-moved");
    expect(leave.loading).toBe(true);
    expect(leave.variant).toBe("secondary");
    expect(moved.loading).toBe(false);
    expect(moved.disabled).toBe(true);
  });

  it("on the list lets the card's buttons act again once Leave it here is answered or refused", async () => {
    const api = stubApi();
    const first = deferred();
    const second = deferred();
    api.leaveHereToday.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const el = await mount([moving("t3", 12), planned("t4", 30)], api);
    // As tall as the page gives it, so a refusal floats under the cards rather than over them.
    el.style.height = `${innerHeight}px`;
    await toList(el);

    await userEvent.click(cardButton(el, "t3", "leave-here"));
    await settle(el);
    first.answer();
    await settle(el);
    expect(cardButton(el, "t3", "leave-here").loading).toBe(false);
    expect(cardButton(el, "t3", "mark-moved").disabled).toBe(false);

    await userEvent.click(cardButton(el, "t3", "leave-here"));
    await settle(el);
    expect(api.leaveHereToday).toHaveBeenCalledTimes(2);
    second.refuse();
    await settle(el);
    expect(refusal(el)).toBe(codeMessage("floor_today.out_of_date"));
    expect(cardButton(el, "t3", "leave-here").loading).toBe(false);

    await userEvent.click(cardButton(el, "t3", "mark-moved"));
    await settle(el);
    expect(api.markMovedToday).toHaveBeenCalledOnce();
  });

  it("sends no Mark moved from the map's question while the card's Leave it here for that table is being sent", async () => {
    const api = stubApi();
    api.leaveHereToday.mockReturnValue(new Promise(() => {}));
    const el = await mount([moving("t3", 12), planned("t4", 30)], api);
    await toList(el);
    await userEvent.click(cardButton(el, "t3", "leave-here"));
    await settle(el);

    await toggleFloorView(el);
    await tap(el, "t3");
    moveDialog(el)!.querySelector<HTMLElement>("[data-mark-moved]")!.click();
    await settle(el);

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
