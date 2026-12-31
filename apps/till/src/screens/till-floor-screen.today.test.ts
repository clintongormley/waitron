import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { FloorMapDrop, WtDialog, WtFloorMap } from "@waitron/ui";
import { setLocale } from "../i18n/t.js";
import {
  cleanupWidgets,
  mountWidget,
  openFloorGroups,
  floorRooms,
} from "../widgets/test-helpers.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import "./till-floor-screen.js";
import type { TillApi } from "../api/client.js";
import type {
  FloorAnswer,
  FloorZone,
  TableParty,
  TableState,
  TableToday,
} from "../api/floor-api.js";
import type { TillTableDetailsSheet } from "../widgets/table-details-sheet.js";
import { nextFloorMoment } from "../state/floor-today.js";
import { countShown, countStepper } from "../widgets/count-row.test-helpers.js";

function zone(over: Partial<FloorZone> = {}): FloorZone {
  return {
    id: "z1",
    name: "Dining room",
    active: true,
    closesAt: null,
    closed: false,
    hasPlan: false,
    layoutSetName: null,
    layoutDue: null,
    serviceMode: "table_tab",
    ...over,
  };
}

function today(x: number, over: Partial<TableToday> = {}): TableToday {
  return {
    placement: { x, y: 3, width: 2, height: 2, shape: "round", rotation: 0 },
    seats: 4,
    fixed: false,
    takenOff: false,
    joinId: null,
    joinSeats: null,
    zoneRevision: 0,
    ...over,
  };
}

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
    today: today(x, over),
    signals: [],
    party: null,
  };
}

/** Each write waits for the test to answer it, so a case can look between the drop and the answer. */
function stubApi() {
  const answer = () => Promise.resolve({ zoneId: "z1", revision: 0 });
  return {
    moveToday: vi.fn<TillApi["moveToday"]>(answer),
    getSeatBooking: vi.fn().mockResolvedValue(null),
    mergeToday: vi.fn<TillApi["mergeToday"]>(answer),
    takeOffToday: vi.fn<TillApi["takeOffToday"]>(answer),
  };
}

type Stub = ReturnType<typeof stubApi>;

async function mount(tables: TableState[], api: Stub, zones = [zone()]) {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    zones,
    tables,
    api: api as unknown as TillApi,
  });
  return el;
}

function mapOf(el: TillFloorScreen): WtFloorMap {
  return el.shadowRoot!.querySelector<WtFloorMap>("wt-floor-map")!;
}

async function drop(el: TillFloorScreen, detail: FloorMapDrop): Promise<void> {
  mapOf(el).dispatchEvent(
    new CustomEvent("wt-table-drag-end", { detail, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

function drawnAt(el: TillFloorScreen, tableId: string): number | undefined {
  return mapOf(el).tables.find((table) => table.id === tableId)?.placement.x;
}

function refusal(el: TillFloorScreen): string | null {
  return el.shadowRoot!.querySelector("[data-floor-refusal]")?.textContent?.trim() ?? null;
}

function countRefreshes(el: TillFloorScreen): { count: number } {
  const seen = { count: 0 };
  el.addEventListener("floor-refresh", () => seen.count++);
  return seen;
}

/** Lets a settled write's handler finish. */
async function settle(el: TillFloorScreen): Promise<void> {
  for (let i = 0; i < 3; i++) await Promise.resolve();
  await el.updateComplete;
}

afterEach(cleanupWidgets);

describe("till-floor-screen: dragging on today's plan", () => {
  it("a drop on empty space moves the table and draws it there until the next read", async () => {
    const api = stubApi();
    let answer!: () => void;
    api.moveToday.mockImplementation(
      () =>
        new Promise<FloorAnswer>(
          (resolve) => (answer = () => resolve({ zoneId: "z1", revision: 1 })),
        ),
    );
    const el = await mount([planned("t1", 2), planned("t2", 20)], api);
    const refreshes = countRefreshes(el);
    const escaped: Event[] = [];
    el.addEventListener("wt-table-drag-end", (event) => escaped.push(event));

    await drop(el, { tableId: "t1", x: 12, y: 5, targetId: null });

    expect(escaped).toEqual([]);
    expect(api.moveToday).toHaveBeenCalledExactlyOnceWith("t1", { x: 12, y: 5 }, 0);
    expect(drawnAt(el, "t1")).toBe(12);
    expect(refreshes.count).toBe(0);

    answer();
    await settle(el);
    expect(refreshes.count).toBe(1);
    expect(drawnAt(el, "t1")).toBe(12);

    el.tablesReadAt = nextFloorMoment();
    el.tablesAnswered = true;
    el.tables = [planned("t1", 30), planned("t2", 20)];
    await el.updateComplete;
    expect(drawnAt(el, "t1")).toBe(30);
  });

  it("keeps two drops drawn while their room saves them in order", async () => {
    const api = stubApi();
    let acceptFirst!: (answer: FloorAnswer) => void;
    let rejectSecond!: (reason: unknown) => void;
    api.moveToday
      .mockReturnValueOnce(new Promise<FloorAnswer>((resolve) => (acceptFirst = resolve)))
      .mockReturnValueOnce(new Promise<FloorAnswer>((_, reject) => (rejectSecond = reject)));
    const el = await mount(
      [planned("t1", 2, { zoneRevision: 7 }), planned("t2", 20, { zoneRevision: 7 })],
      api,
    );
    el.tablesReadAt = nextFloorMoment();
    await drop(el, { tableId: "t1", x: 12, y: 5, targetId: null });
    await drop(el, { tableId: "t2", x: 26, y: 5, targetId: null });

    expect([drawnAt(el, "t1"), drawnAt(el, "t2")]).toEqual([12, 26]);
    expect(api.moveToday).toHaveBeenCalledExactlyOnceWith("t1", { x: 12, y: 5 }, 7);

    const overlappingRead = nextFloorMoment();
    acceptFirst({ zoneId: "z1", revision: 8 });
    await vi.waitFor(() => {
      expect(api.moveToday).toHaveBeenNthCalledWith(2, "t2", { x: 26, y: 5 }, 8);
    });

    el.tablesAnswered = true;
    el.tablesReadAt = overlappingRead;
    el.tables = [planned("t1", 2, { zoneRevision: 7 }), planned("t2", 20, { zoneRevision: 7 })];
    await el.updateComplete;
    expect([drawnAt(el, "t1"), drawnAt(el, "t2")]).toEqual([12, 26]);

    el.tablesReadAt = nextFloorMoment();
    el.tables = [planned("t1", 12, { zoneRevision: 8 }), planned("t2", 20, { zoneRevision: 8 })];
    await el.updateComplete;
    expect([drawnAt(el, "t1"), drawnAt(el, "t2")]).toEqual([12, 26]);

    rejectSecond({ code: "table.fixed", status: 409 });
    await settle(el);
    expect([drawnAt(el, "t1"), drawnAt(el, "t2")]).toEqual([12, 20]);
    expect(refusal(el)).toBe("That table is fixed in place");
  });

  it("a refused move puts the table back and says why", async () => {
    const api = stubApi();
    api.moveToday.mockRejectedValue({ code: "table.fixed", status: 409 });
    const el = await mount([planned("t1", 2)], api);
    const refreshes = countRefreshes(el);

    await drop(el, { tableId: "t1", x: 12, y: 5, targetId: null });
    await settle(el);

    expect(drawnAt(el, "t1")).toBe(2);
    expect(refusal(el)).toBe("That table is fixed in place");
    expect(el.shadowRoot!.querySelector("[data-floor-refusal] [role=alert]")?.textContent).toBe(
      "That table is fixed in place",
    );
    expect(refreshes.count).toBe(1);
  });

  it("two free tables merge, asking for seats before sending once", async () => {
    const api = stubApi();
    const el = await mount([planned("t1", 2), planned("t2", 20)], api);
    const refreshes = countRefreshes(el);

    await drop(el, { tableId: "t2", x: 5, y: 3, targetId: "t1" });
    expect(drawnAt(el, "t2")).toBe(4);
    await settle(el);
    expect(api.mergeToday).not.toHaveBeenCalled();

    const dialog = el.shadowRoot!.querySelector("till-today-seats-dialog")!;
    expect(dialog).not.toBeNull();
    expect(dialog.action).toBe("join");
    expect(dialog.seats).toBe(8);
    expect(dialog.heading).toBe("Join 1 and 2");
    expect(drawnAt(el, "t2")).toBe(4);
    expect(refusal(el)).toBeNull();

    dialog.dispatchEvent(
      new CustomEvent("today-seats-confirm", {
        detail: { seats: 10 },
        bubbles: true,
        composed: true,
      }),
    );
    await settle(el);

    expect(api.mergeToday).toHaveBeenCalledExactlyOnceWith(
      "t2",
      {
        targetId: "t1",
        side: "right",
        seats: 10,
      },
      0,
    );
    expect(el.shadowRoot!.querySelector("till-today-seats-dialog")).toBeNull();
    expect(refreshes.count).toBe(1);
  });

  it("a third table dropped on a merge suggests its seats plus the group total", async () => {
    const api = stubApi();
    const el = await mount(
      [
        planned("t1", 2, { joinId: "j1", joinSeats: 6 }),
        planned("t2", 4, { joinId: "j1", joinSeats: 6 }),
        planned("t3", 20),
      ],
      api,
    );
    await drop(el, { tableId: "t3", x: 7, y: 3, targetId: "t2" });
    await settle(el);
    expect(api.mergeToday).not.toHaveBeenCalled();
    const dialog = el.shadowRoot!.querySelector("till-today-seats-dialog")!;
    expect(dialog.action).toBe("join");
    expect(dialog.seats).toBe(10);
    expect(dialog.heading).toBe("Join 1, 2 and 3");
  });

  it("a re-read while the seats are asked keeps the table where it was dropped", async () => {
    const api = stubApi();
    const el = await mount([planned("t1", 2), planned("t2", 20)], api);
    await drop(el, { tableId: "t2", x: 5, y: 3, targetId: "t1" });
    await settle(el);
    expect(el.shadowRoot!.querySelector("till-today-seats-dialog")).not.toBeNull();

    el.tables = [planned("t1", 2), planned("t2", 20)];
    await el.updateComplete;

    expect(el.shadowRoot!.querySelector("till-today-seats-dialog")).not.toBeNull();
    expect(drawnAt(el, "t2")).toBe(4);
  });

  it("cancelling the seats puts the table back", async () => {
    const api = stubApi();
    const el = await mount([planned("t1", 2), planned("t2", 20)], api);
    await drop(el, { tableId: "t2", x: 5, y: 3, targetId: "t1" });
    await settle(el);

    el.shadowRoot!.querySelector("till-today-seats-dialog")!.dispatchEvent(
      new CustomEvent("today-seats-cancel", { bubbles: true, composed: true }),
    );
    await settle(el);

    expect(el.shadowRoot!.querySelector("till-today-seats-dialog")).toBeNull();
    expect(drawnAt(el, "t2")).toBe(20);
    expect(api.mergeToday).not.toHaveBeenCalled();
    expect(api.moveToday).not.toHaveBeenCalled();
  });

  it.each([
    "a new api",
    "another operator",
    "another selected zone",
    "a room choice",
    "leaving the page",
  ] as const)(
    "%s while the seats are asked retires the merge, and a late confirm sends nothing",
    async (change) => {
      const api = stubApi();
      const next = stubApi();
      const el = await mount([planned("t1", 2), planned("t2", 20)], api, [
        zone(),
        zone({ id: "z2", name: "Terrace" }),
      ]);
      const parent = el.parentElement!;
      await drop(el, { tableId: "t2", x: 5, y: 3, targetId: "t1" });
      const dialog = el.shadowRoot!.querySelector("till-today-seats-dialog")!;
      expect(drawnAt(el, "t2")).toBe(4);

      if (change === "a new api") el.api = next as unknown as TillApi;
      if (change === "another operator") el.operatorSession = 2;
      if (change === "another selected zone") el.selectedZoneId = "z2";
      if (change === "a room choice") await floorRooms(el, "z2");
      if (change === "leaving the page") el.remove();
      await settle(el);
      dialog.dispatchEvent(
        new CustomEvent("today-seats-confirm", {
          detail: { seats: 10 },
          bubbles: true,
          composed: true,
        }),
      );
      await settle(el);
      if (change === "another selected zone") el.selectedZoneId = "z1";
      if (change === "a room choice") await floorRooms(el, "z1");
      if (change === "leaving the page") parent.append(el);
      await settle(el);

      expect(api.mergeToday).not.toHaveBeenCalled();
      expect(next.mergeToday).not.toHaveBeenCalled();
      expect(el.shadowRoot!.querySelector("till-today-seats-dialog")).toBeNull();
      expect(drawnAt(el, "t2")).toBe(20);
    },
  );

  it("a merge refused for another reason says why only after the seats are set", async () => {
    const api = stubApi();
    api.mergeToday.mockRejectedValueOnce({ code: "table.merged", status: 409 });
    const el = await mount([planned("t1", 2), planned("t2", 20)], api);
    const refreshes = countRefreshes(el);
    await drop(el, { tableId: "t2", x: 5, y: 3, targetId: "t1" });
    await settle(el);
    expect(api.mergeToday).not.toHaveBeenCalled();
    expect(refusal(el)).toBeNull();
    expect(drawnAt(el, "t2")).toBe(4);

    el.shadowRoot!.querySelector("till-today-seats-dialog")!.dispatchEvent(
      new CustomEvent("today-seats-confirm", {
        detail: { seats: 10 },
        bubbles: true,
        composed: true,
      }),
    );
    await settle(el);

    expect(api.mergeToday).toHaveBeenCalledExactlyOnceWith(
      "t2",
      { targetId: "t1", side: "right", seats: 10 },
      0,
    );
    expect(el.shadowRoot!.querySelector("till-today-seats-dialog")).toBeNull();
    expect(drawnAt(el, "t2")).toBe(20);
    expect(api.getSeatBooking).not.toHaveBeenCalled();
    expect(refusal(el)).toBe("That table is joined to another.");
    expect(refreshes.count).toBe(1);
  });

  it("a merge refused for its seats, or for another field, after the seats are set says why", async () => {
    const api = stubApi();
    api.mergeToday
      .mockRejectedValueOnce({ code: "merge.seats_required", status: 400 })
      .mockRejectedValueOnce({ code: "floor_plan.invalid", status: 400, field: "side" });
    const el = await mount([planned("t1", 2), planned("t2", 20)], api);
    for (const words of [
      "The number of seats for the joined tables is missing.",
      "Request unsuccessful, please try again.",
    ]) {
      await drop(el, { tableId: "t2", x: 5, y: 3, targetId: "t1" });
      await settle(el);
      el.shadowRoot!.querySelector("till-today-seats-dialog")!.dispatchEvent(
        new CustomEvent("today-seats-confirm", {
          detail: { seats: 10 },
          bubbles: true,
          composed: true,
        }),
      );
      await settle(el);
      expect(el.shadowRoot!.querySelector("till-today-seats-dialog")).toBeNull();
      expect(refusal(el)).toBe(words);
      expect(drawnAt(el, "t2")).toBe(20);
    }
    expect(api.mergeToday).toHaveBeenCalledTimes(2);
  });

  it("a write that fails with no code says the generic words", async () => {
    const api = stubApi();
    api.moveToday
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(null);
    const el = await mount([planned("t1", 2)], api);
    for (let attempt = 0; attempt < 2; attempt++) {
      await drop(el, { tableId: "t1", x: 12, y: 5, targetId: null });
      await settle(el);
      expect(refusal(el)).toBe("Request unsuccessful, please try again.");
      expect(drawnAt(el, "t1")).toBe(2);
    }
    expect(api.moveToday).toHaveBeenCalledTimes(2);
  });

  it("without an api a drop sends nothing and draws nothing new", async () => {
    const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      zones: [zone()],
      tables: [planned("t1", 2), planned("t2", 20)],
    });
    const refreshes = countRefreshes(el);
    await drop(el, { tableId: "t1", x: 12, y: 5, targetId: null });
    await drop(el, { tableId: "t2", x: 5, y: 3, targetId: "t1" });
    await settle(el);
    expect(drawnAt(el, "t1")).toBe(2);
    expect(drawnAt(el, "t2")).toBe(20);
    expect(refreshes.count).toBe(0);
    expect(refusal(el)).toBeNull();
  });

  it("a drop that asks for nothing changes nothing", async () => {
    const api = stubApi();
    const el = await mount([planned("t1", 2), planned("t2", 20)], api);
    await drop(el, { tableId: "t9", x: 12, y: 5, targetId: null });
    await drop(el, { tableId: "t1", x: 2, y: 3, targetId: "t1" });
    await settle(el);
    expect(api.moveToday).not.toHaveBeenCalled();
    expect(api.mergeToday).not.toHaveBeenCalled();
    expect(refusal(el)).toBeNull();
  });

  it("a joined group dropped onto a table waits for seats before sending", async () => {
    const api = stubApi();
    const el = await mount(
      [planned("t1", 2, { joinId: "j1" }), planned("t2", 4, { joinId: "j1" }), planned("t3", 20)],
      api,
    );
    await drop(el, { tableId: "t1", x: 14, y: 3, targetId: "t3" });

    expect(el.shadowRoot!.querySelector("till-today-seats-dialog")).not.toBeNull();
    expect(refusal(el)).toBeNull();
    expect(api.moveToday).not.toHaveBeenCalled();
    expect(api.mergeToday).not.toHaveBeenCalled();
    expect(drawnAt(el, "t1")).toBe(16);
  });

  const backRefusals = [
    [
      "table.not_on_today_plan",
      "t1",
      "1 has no place to return to.",
      "1 no tiene un sitio al que volver.",
      true,
    ],
    ["table.not_on_today_plan", "t2", "2 has no saved place.", "2 no tiene sitio guardado."],
    [
      "table.not_on_today_plan",
      "t1",
      "1 has no place to return to.",
      "1 no tiene un sitio al que volver.",
    ],
    ["table.needs_moving", "t2", "2 needs moving.", "2 está por mover."],
    ["table.needs_clearing", "t2", "2 needs clearing.", "2 está por recoger."],
    ["table.delivery_pending", "t2", "Food is on its way to 2.", "2 tiene comida en camino."],
    ["tab.already_open", "t2", "Guests are still at 2.", "2 todavía tiene clientes."],
  ] as const;
  it.each(
    backRefusals.flatMap(([code, tableId, english, spanish, single]) => [
      [code, tableId, "en", english, single] as const,
      [code, tableId, "es", spanish, single] as const,
    ]),
  )("Back %s at %s in %s says %s (single %s)", async (code, tableId, locale, words, single) => {
    setLocale(locale);
    onTestFinished(() => setLocale("en"));
    const backToSavedToday = vi
      .fn<TillApi["backToSavedToday"]>()
      .mockRejectedValue({ code, tableId });
    const api = { ...stubApi(), backToSavedToday };
    const el = await mount(
      single
        ? [planned("t1", 2, { movedFromSaved: true })]
        : [planned("t1", 2, { joinId: "j" }), planned("t2", 4, { joinId: "j" })],
      api,
    );
    mapOf(el).dispatchEvent(
      new CustomEvent("wt-table-details", {
        detail: { tableId: "t1" },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    el.shadowRoot!.querySelector("till-table-details-sheet")!.dispatchEvent(
      new CustomEvent("today-action", {
        detail: { action: "back", tableId: "t1" },
        bubbles: true,
        composed: true,
      }),
    );
    await settle(el);
    expect(backToSavedToday).toHaveBeenCalledExactlyOnceWith("t1", 0);
    expect(refusal(el)).toBe(words);
  });

  it("the status line clears on the next drop and on a change of zone", async () => {
    const api = stubApi();
    const zones = [zone(), zone({ id: "z2", name: "Terrace" })];
    const tables = [
      planned("t1", 2, { fixed: true, joinId: "j1" }),
      planned("t2", 4, { joinId: "j1" }),
      planned("t3", 20),
    ];
    const el = await mount(tables, api, zones);
    await drop(el, { tableId: "t1", x: 18, y: 3, targetId: null });
    expect(refusal(el)).not.toBeNull();

    await drop(el, { tableId: "t3", x: 20, y: 3, targetId: null });
    expect(refusal(el)).toBeNull();

    await drop(el, { tableId: "t1", x: 18, y: 3, targetId: null });
    expect(refusal(el)).not.toBeNull();
    await floorRooms(el, "z2");
    expect(refusal(el)).toBeNull();
  });

  it("a press on the map still reaches the page", async () => {
    const el = await mount([planned("t1", 2)], stubApi());
    const map = mapOf(el);
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    await map.updateComplete;
    const button = map.shadowRoot!.querySelector<HTMLElement>('[data-table-id="t1"]')!;
    const heard: Event[] = [];
    const listen = (event: Event) => heard.push(event);
    document.addEventListener("pointerdown", listen);
    document.addEventListener("keydown", listen);
    const box = button.getBoundingClientRect();
    const press = new PointerEvent("pointerdown", {
      bubbles: true,
      composed: true,
      cancelable: true,
      pointerId: 1,
      pointerType: "touch",
      button: 0,
      clientX: box.left + box.width / 2,
      clientY: box.top + box.height / 2,
    });
    button.dispatchEvent(press);
    const key = new KeyboardEvent("keydown", {
      key: "a",
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    button.dispatchEvent(key);
    document.removeEventListener("pointerdown", listen);
    document.removeEventListener("keydown", listen);
    expect(heard).toEqual([press, key]);
    window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, bubbles: true }));
  });
});

describe("till-floor-screen: the room's revision on today's plan", () => {
  const at7 = () => [planned("t1", 2, { zoneRevision: 7 }), planned("t2", 20, { zoneRevision: 7 })];

  it("a drop on empty space sends the read's revision", async () => {
    const api = stubApi();
    const el = await mount(at7(), api);
    await drop(el, { tableId: "t1", x: 12, y: 5, targetId: null });
    expect(api.moveToday).toHaveBeenCalledExactlyOnceWith("t1", { x: 12, y: 5 }, 7);
  });

  it("waits for a move's answer before sending a take-off from the map", async () => {
    const api = stubApi();
    let acceptMove!: (answer: FloorAnswer) => void;
    api.moveToday.mockReturnValueOnce(new Promise((resolve) => (acceptMove = resolve)));
    const el = await mount(at7(), api);
    await drop(el, { tableId: "t1", x: 12, y: 5, targetId: null });
    expect(api.moveToday).toHaveBeenCalledExactlyOnceWith("t1", { x: 12, y: 5 }, 7);

    mapOf(el).dispatchEvent(
      new CustomEvent("wt-table-bin-drop", {
        detail: { tableId: "t2" },
        bubbles: true,
        composed: true,
      }),
    );
    await settle(el);
    const sentWhileMoving = api.takeOffToday.mock.calls.length;
    acceptMove({ zoneId: "z1", revision: 8 });
    await vi.waitFor(() => expect(api.takeOffToday).toHaveBeenCalledExactlyOnceWith("t2", 8));
    expect(sentWhileMoving).toBe(0);
  });

  it("a merge's seats send uses the revision read at the drop, not a later read's", async () => {
    const api = stubApi();
    const el = await mount(at7(), api);
    await drop(el, { tableId: "t2", x: 5, y: 3, targetId: "t1" });
    await settle(el);
    expect(api.mergeToday).not.toHaveBeenCalled();

    el.tablesReadAt = nextFloorMoment();
    el.tables = [planned("t1", 2, { zoneRevision: 8 }), planned("t2", 20, { zoneRevision: 8 })];
    await el.updateComplete;
    el.shadowRoot!.querySelector("till-today-seats-dialog")!.dispatchEvent(
      new CustomEvent("today-seats-confirm", {
        detail: { seats: 10 },
        bubbles: true,
        composed: true,
      }),
    );
    await settle(el);

    expect(api.mergeToday).toHaveBeenCalledExactlyOnceWith(
      "t2",
      { targetId: "t1", side: "right", seats: 10 },
      7,
    );
  });

  /** Moves t1 on a floor read at 7, answered 8, and returns when the read that drew it started. */
  async function movedTo8() {
    const api = stubApi();
    api.moveToday.mockResolvedValueOnce({ zoneId: "z1", revision: 8 });
    const el = await mount(at7(), api);
    const readStarted = nextFloorMoment();
    el.tablesReadAt = readStarted;
    await drop(el, { tableId: "t1", x: 12, y: 5, targetId: null });
    await settle(el);
    return { api, el, readStarted };
  }

  it("a second drag before any read sends the screen's own answer", async () => {
    const { api, el } = await movedTo8();
    await drop(el, { tableId: "t1", x: 14, y: 5, targetId: null });
    expect(api.moveToday).toHaveBeenLastCalledWith("t1", { x: 14, y: 5 }, 8);
  });

  it("a read that started before the answer leaves the answer as the revision sent", async () => {
    const { api, el, readStarted } = await movedTo8();
    el.tablesReadAt = readStarted;
    el.tables = at7();
    await el.updateComplete;
    await drop(el, { tableId: "t1", x: 14, y: 5, targetId: null });
    expect(api.moveToday).toHaveBeenLastCalledWith("t1", { x: 14, y: 5 }, 8);
  });

  it("a read that started after the answer replaces it, higher or lower", async () => {
    for (const read of [9, 6]) {
      const { api, el } = await movedTo8();
      el.tablesReadAt = nextFloorMoment();
      el.tables = [
        planned("t1", 2, { zoneRevision: read }),
        planned("t2", 20, { zoneRevision: read }),
      ];
      await el.updateComplete;
      await drop(el, { tableId: "t1", x: 14, y: 5, targetId: null });
      expect(api.moveToday).toHaveBeenLastCalledWith("t1", { x: 14, y: 5 }, read);
      cleanupWidgets();
    }
  });

  /** What the app hands down: a split answered the room at `revision`, at this moment. */
  const answeredByTheApp = (revision: number) =>
    new Map([["z1", { revision, answeredAt: nextFloorMoment() }]]);

  it("a poll started before the app's answer and applied after it leaves that answer as the revision sent", async () => {
    const api = stubApi();
    const el = await mount(at7(), api);
    const pollStarted = nextFloorMoment();
    el.carriedRevisions = answeredByTheApp(9);
    el.tablesReadAt = pollStarted;
    el.tables = at7();
    await el.updateComplete;
    await drop(el, { tableId: "t1", x: 12, y: 5, targetId: null });
    expect(api.moveToday).toHaveBeenLastCalledWith("t1", { x: 12, y: 5 }, 9);
  });

  it("a read started after the app's answer replaces it, higher or lower", async () => {
    for (const read of [12, 6]) {
      const api = stubApi();
      const el = await mount(at7(), api);
      el.carriedRevisions = answeredByTheApp(9);
      el.tablesReadAt = nextFloorMoment();
      el.tables = [
        planned("t1", 2, { zoneRevision: read }),
        planned("t2", 20, { zoneRevision: read }),
      ];
      await el.updateComplete;
      await drop(el, { tableId: "t1", x: 12, y: 5, targetId: null });
      expect(api.moveToday).toHaveBeenLastCalledWith("t1", { x: 12, y: 5 }, read);
      cleanupWidgets();
    }
  });

  it("the higher of two answers after the read is sent: the app's, then the screen's own higher one", async () => {
    const api = stubApi();
    api.moveToday.mockResolvedValueOnce({ zoneId: "z1", revision: 9 });
    const el = await mount(at7(), api);
    el.tablesReadAt = nextFloorMoment();
    el.carriedRevisions = answeredByTheApp(8);
    await el.updateComplete;
    await drop(el, { tableId: "t1", x: 12, y: 5, targetId: null });
    await settle(el);
    expect(api.moveToday).toHaveBeenLastCalledWith("t1", { x: 12, y: 5 }, 8);
    await drop(el, { tableId: "t1", x: 14, y: 5, targetId: null });
    expect(api.moveToday).toHaveBeenLastCalledWith("t1", { x: 14, y: 5 }, 9);
  });

  it("the higher of two answers after the read is sent: the app's, then the screen's own lower one", async () => {
    const api = stubApi();
    api.moveToday.mockResolvedValueOnce({ zoneId: "z1", revision: 8 });
    const el = await mount(at7(), api);
    el.tablesReadAt = nextFloorMoment();
    el.carriedRevisions = answeredByTheApp(9);
    await el.updateComplete;
    await drop(el, { tableId: "t1", x: 12, y: 5, targetId: null });
    await settle(el);
    await drop(el, { tableId: "t1", x: 14, y: 5, targetId: null });
    expect(api.moveToday).toHaveBeenLastCalledWith("t1", { x: 14, y: 5 }, 9);
  });

  it.each(["app's", "screen's own"])(
    "the %s answer that arrives after a read holding a higher revision leaves the read's revision",
    async (whose) => {
      const api = stubApi();
      let answerMove!: (answer: { zoneId: string; revision: number }) => void;
      api.moveToday.mockReturnValueOnce(new Promise((resolve) => (answerMove = resolve)));
      const el = await mount(at7(), api);
      el.tablesReadAt = nextFloorMoment();
      const own = whose !== "app's";
      if (own) await drop(el, { tableId: "t1", x: 12, y: 5, targetId: null });
      el.tablesReadAt = nextFloorMoment();
      el.tables = [planned("t1", 2, { zoneRevision: 12 }), planned("t2", 20, { zoneRevision: 12 })];
      await el.updateComplete;
      if (own) answerMove({ zoneId: "z1", revision: 8 });
      else el.carriedRevisions = answeredByTheApp(8);
      await settle(el);
      await drop(el, { tableId: "t1", x: 14, y: 5, targetId: null });
      expect(api.moveToday).toHaveBeenLastCalledWith("t1", { x: 14, y: 5 }, 12);
    },
  );

  it("the higher of two answers after the read is sent: the screen's own, then the app's higher one", async () => {
    const { api, el } = await movedTo8();
    el.carriedRevisions = answeredByTheApp(9);
    await el.updateComplete;
    await drop(el, { tableId: "t1", x: 14, y: 5, targetId: null });
    expect(api.moveToday).toHaveBeenLastCalledWith("t1", { x: 14, y: 5 }, 9);
  });

  it("the higher of two answers after the read is sent: the screen's own, then the app's lower one", async () => {
    const api = stubApi();
    api.moveToday.mockResolvedValueOnce({ zoneId: "z1", revision: 9 });
    const el = await mount(at7(), api);
    el.tablesReadAt = nextFloorMoment();
    await drop(el, { tableId: "t1", x: 12, y: 5, targetId: null });
    await settle(el);
    el.carriedRevisions = answeredByTheApp(8);
    await el.updateComplete;
    await drop(el, { tableId: "t1", x: 14, y: 5, targetId: null });
    expect(api.moveToday).toHaveBeenLastCalledWith("t1", { x: 14, y: 5 }, 9);
  });

  it("the app's answer for another room leaves this room's revision alone", async () => {
    const api = stubApi();
    const el = await mount(at7(), api);
    el.carriedRevisions = new Map([["z2", { revision: 9, answeredAt: nextFloorMoment() }]]);
    await el.updateComplete;
    await drop(el, { tableId: "t1", x: 12, y: 5, targetId: null });
    expect(api.moveToday).toHaveBeenLastCalledWith("t1", { x: 12, y: 5 }, 7);
  });

  it("a change in another room keeps the first room's answer as the revision sent", async () => {
    const api = stubApi();
    api.moveToday
      .mockResolvedValueOnce({ zoneId: "z1", revision: 8 })
      .mockResolvedValueOnce({ zoneId: "z2", revision: 4 });
    const el = await mount(
      [
        planned("t1", 2, { zoneRevision: 7 }),
        { ...planned("t3", 2, { zoneRevision: 3 }), zoneId: "z2" },
      ],
      api,
      [zone(), zone({ id: "z2", name: "Terrace" })],
    );
    await drop(el, { tableId: "t1", x: 12, y: 5, targetId: null });
    await settle(el);
    await floorRooms(el, "z2");
    await drop(el, { tableId: "t3", x: 12, y: 5, targetId: null });
    await settle(el);
    await floorRooms(el, "z1");

    await drop(el, { tableId: "t1", x: 14, y: 5, targetId: null });

    expect(api.moveToday.mock.calls.map(([tableId, , sent]) => [tableId, sent])).toEqual([
      ["t1", 7],
      ["t3", 3],
      ["t1", 8],
    ]);
  });

  it("a room switch keeps queued drops and their answers", async () => {
    const api = stubApi();
    let acceptFirst!: (answer: FloorAnswer) => void;
    let rejectSecond!: (reason: unknown) => void;
    api.moveToday
      .mockReturnValueOnce(new Promise<FloorAnswer>((resolve) => (acceptFirst = resolve)))
      .mockReturnValueOnce(new Promise<FloorAnswer>((_, reject) => (rejectSecond = reject)));
    const el = await mount(at7(), api, [zone(), zone({ id: "z2", name: "Terrace" })]);
    const refreshes = countRefreshes(el);
    const choose = async (id: string) => {
      await floorRooms(el, id);
    };

    await drop(el, { tableId: "t1", x: 12, y: 5, targetId: null });
    await drop(el, { tableId: "t2", x: 26, y: 5, targetId: null });
    await choose("z2");
    acceptFirst({ zoneId: "z1", revision: 8 });
    await vi.waitFor(() => {
      expect(api.moveToday).toHaveBeenNthCalledWith(2, "t2", { x: 26, y: 5 }, 8);
    });

    expect(refreshes.count).toBe(1);
    await choose("z1");
    expect([drawnAt(el, "t1"), drawnAt(el, "t2")]).toEqual([12, 26]);
    await choose("z2");
    rejectSecond({ code: "table.fixed" });
    await settle(el);
    expect(refreshes.count).toBe(2);
    expect(refusal(el)).toBe("That table is fixed in place");
    await choose("z1");
    expect([drawnAt(el, "t1"), drawnAt(el, "t2")]).toEqual([12, 20]);
  });

  it("a confirmed merge keeps its answer across a room switch", async () => {
    const api = stubApi();
    let answer!: (result: FloorAnswer) => void;
    api.mergeToday.mockReturnValueOnce(new Promise<FloorAnswer>((resolve) => (answer = resolve)));
    const el = await mount(at7(), api, [zone(), zone({ id: "z2", name: "Terrace" })]);
    const refreshes = countRefreshes(el);
    await drop(el, { tableId: "t1", x: 17, y: 3, targetId: "t2" });
    el.shadowRoot!.querySelector("till-today-seats-dialog")!.dispatchEvent(
      new CustomEvent("today-seats-confirm", {
        detail: { seats: 8 },
        bubbles: true,
        composed: true,
      }),
    );
    await floorRooms(el, "z2");
    answer({ zoneId: "z1", revision: 8 });
    await settle(el);

    expect(refreshes.count).toBe(1);
    await floorRooms(el, "z1");
    await drop(el, { tableId: "t1", x: 12, y: 5, targetId: null });
    expect(api.moveToday).toHaveBeenCalledExactlyOnceWith("t1", { x: 12, y: 5 }, 8);
  });

  it("a change refused as out of date says the floor has changed, drops the drawn drop and re-reads", async () => {
    const api = stubApi();
    api.moveToday.mockRejectedValueOnce({
      code: "floor_today.out_of_date",
      status: 409,
      params: { zoneId: "z1", revision: 9 },
    });
    const el = await mount(at7(), api);
    const refreshes = countRefreshes(el);
    await drop(el, { tableId: "t1", x: 12, y: 5, targetId: null });
    await settle(el);
    expect(refusal(el)).toBe("The tables have changed.");
    expect(drawnAt(el, "t1")).toBe(2);
    expect(refreshes.count).toBe(1);
  });
});

describe("till-floor-screen: today's names", () => {
  const party = (displayName: string, tableIds: string[]): TableParty => ({
    kitchenNote: { scope: { partyId: "p1" }, note: null, revision: 0, ownerRevision: 1 },
    id: "p1",
    revision: 1,
    guestCount: null,
    state: "open",
    name: null,
    displayName,
    openingBillId: null,
    outstanding: "10.00",
    billCount: 1,
    tableIds,
    unsentDrafts: [],
    reminder: null,
  });
  const seatedAt = (displayName: string, tableIds: string[]): Partial<TableState> => ({
    state: "open-tab",
    condition: "held",
    hasOpenTab: true,
    party: party(displayName, tableIds),
  });

  /** Counter 4 named Window for today. */
  const counter4 = (over: Partial<TableState> = {}, todayOver: Partial<TableToday> = {}) => ({
    ...planned("t4", 2, { name: "Window", ...todayOver }),
    label: "Counter 4",
    shortName: "Counter 4",
    ...over,
  });
  const counter5 = (todayOver: Partial<TableToday> = {}) => ({
    ...planned("t5", 4, todayOver),
    label: "Counter 5",
    shortName: "Counter 5",
  });
  const bar = (todayOver: Partial<TableToday> = {}) => ({
    ...planned("tb", 20, todayOver),
    label: "Bar",
    shortName: "Bar",
  });
  const inGroup = (joinName: string | null): Partial<TableToday> => ({
    joinId: "j1",
    joinSeats: 10,
    joinName,
  });

  async function details(el: TillFloorScreen, tableId: string): Promise<TillTableDetailsSheet> {
    mapOf(el).dispatchEvent(
      new CustomEvent("wt-table-details", { detail: { tableId }, bubbles: true, composed: true }),
    );
    await el.updateComplete;
    const sheet = el.shadowRoot!.querySelector<TillTableDetailsSheet>("till-table-details-sheet")!;
    await sheet.updateComplete;
    return sheet;
  }

  const savedLine = (sheet: TillTableDetailsSheet) =>
    sheet.shadowRoot!.querySelector("[data-saved-name]")?.textContent?.trim() ?? null;

  async function listView(el: TillFloorScreen): Promise<void> {
    el.wideFloor = true;
    await el.updateComplete;
  }

  const card = (el: TillFloorScreen, tableId: string) =>
    el.shadowRoot!.querySelector<HTMLElement>(`.card[data-table="${tableId}"]`)!;

  it("heads a renamed table's details with today's name and says its saved name beneath", async () => {
    const el = await mount([counter4(), bar()], stubApi());
    const sheet = await details(el, "t4");
    expect(sheet.heading).toBe("Window");
    expect(savedLine(sheet)).toBe("Saved as Counter 4");
  });

  it("heads an unrenamed table's details by its saved name alone", async () => {
    const el = await mount([counter4(), bar()], stubApi());
    const sheet = await details(el, "tb");
    expect(sheet.heading).toBe("Bar");
    expect(savedLine(sheet)).toBeNull();
  });

  it("heads a renamed group's details with the group's name and the tapped table's saved name", async () => {
    const el = await mount(
      [
        counter4({}, { name: null, ...inGroup("Morgan birthday") }),
        counter5(inGroup("Morgan birthday")),
      ],
      stubApi(),
    );
    const sheet = await details(el, "t5");
    expect(sheet.heading).toBe("Morgan birthday");
    expect(savedLine(sheet)).toBe("Saved as Counter 5");
  });

  it("names an unnamed group from its tables' shown names, with no saved name", async () => {
    const el = await mount([counter4({}, inGroup(null)), bar(inGroup(null))], stubApi());
    const sheet = await details(el, "t4");
    expect(sheet.heading).toBe("Bar + Window");
    expect(savedLine(sheet)).toBeNull();
  });

  it("the list card shows today's name with the saved name small after it", async () => {
    const el = await mount([counter4(), bar()], stubApi());
    await listView(el);
    expect(card(el, "t4").querySelector(".label")!.textContent!.trim()).toBe("Window");
    expect(card(el, "t4").querySelector("[data-saved-label]")!.textContent!.trim()).toBe(
      "Counter 4",
    );
    expect(card(el, "tb").querySelector(".label")!.textContent!.trim()).toBe("Bar");
    expect(card(el, "tb").querySelector("[data-saved-label]")).toBeNull();
  });

  it("the list card's saved name never breaks inside itself", async () => {
    const el = await mount([counter4(), bar()], stubApi());
    await listView(el);
    const saved = card(el, "t4").querySelector("[data-saved-label]")!;
    expect(getComputedStyle(saved).whiteSpace).toBe("nowrap");
  });

  it("keeps the covers together on a narrow List card with a renamed table", async () => {
    const el = await mount([planned("t4", 3, { name: "Veranda" }), bar()], stubApi());
    await listView(el);
    await openFloorGroups(el);
    const head = card(el, "t4").querySelector<HTMLElement>(".card-head")!;
    head.style.inlineSize = "112px";
    const range = document.createRange();
    range.selectNodeContents(head.querySelector(".capacity")!);
    expect(new Set([...range.getClientRects()].map(({ top }) => top)).size).toBe(1);
    const label = head.querySelector(".label")!.getBoundingClientRect();
    const saved = head.querySelector(".saved-label")!.getBoundingClientRect();
    expect(saved.bottom).toBeLessThanOrEqual(label.bottom);
  });

  it("a party named after its renamed table shows no second name", async () => {
    const el = await mount([counter4(seatedAt("Window", ["t4"])), bar()], stubApi());
    await listView(el);
    expect(card(el, "t4").querySelector("[data-party-name]")).toBeNull();
  });

  it("a party named after its renamed group shows no second name", async () => {
    const seated = seatedAt("Morgan birthday", ["t4", "t5"]);
    const el = await mount(
      [
        counter4(seated, { name: null, ...inGroup("Morgan birthday") }),
        { ...counter5(inGroup("Morgan birthday")), ...seated },
      ],
      stubApi(),
    );
    await listView(el);
    expect(card(el, "t4").querySelector("[data-party-name]")).toBeNull();
    expect(card(el, "t5").querySelector("[data-party-name]")).toBeNull();
  });

  it("the seat window lists the saved table names for a renamed group", async () => {
    const el = await mount(
      [
        counter4({}, { name: null, ...inGroup("Morgan birthday") }),
        counter5(inGroup("Morgan birthday")),
      ],
      stubApi(),
    );
    el.canChangeToday = true;
    mapOf(el).dispatchEvent(
      new CustomEvent("wt-table-tap", { detail: { tableId: "t5" }, bubbles: true, composed: true }),
    );
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("till-seat-dialog")!.tableLabel).toBe(
      "Counter\u00a04 and Counter\u00a05",
    );
  });

  async function press(el: TillFloorScreen, tableId: string, action: string): Promise<void> {
    el.canChangeToday = true;
    await el.updateComplete;
    const sheet = await details(el, tableId);
    sheet.shadowRoot!.querySelector<HTMLElement>(`[data-today-action="${action}"]`)!.click();
    await settle(el);
  }

  const clearingTitle = async (el: TillFloorScreen, tableId: string) => {
    mapOf(el).dispatchEvent(
      new CustomEvent("wt-table-tap", { detail: { tableId }, bubbles: true, composed: true }),
    );
    await el.updateComplete;
    return el.shadowRoot!.querySelector<WtDialog>("[data-clear-dialog]")!.heading;
  };
  const needsClearing = { condition: "needs_clearing" as const };

  it("the clearing window names a renamed table by today's name", async () => {
    const el = await mount([counter4(needsClearing), bar()], stubApi());
    expect(await clearingTitle(el, "t4")).toBe("Window needs clearing");
  });

  it("the clearing window names a renamed table by today's name in Spanish", async () => {
    setLocale("es");
    try {
      const el = await mount([counter4(needsClearing), bar()], stubApi());
      expect(await clearingTitle(el, "t4")).toBe("Window está por recoger");
    } finally {
      setLocale("en");
    }
  });

  it("the clearing window names a table in a group by its own saved name", async () => {
    const el = await mount(
      [counter4(needsClearing, { name: null, ...inGroup(null) }), bar(inGroup(null))],
      stubApi(),
    );
    expect(await clearingTitle(el, "t4")).toBe("Counter 4 needs clearing");
  });

  it("Change seats on a renamed table is headed with today's name", async () => {
    const el = await mount([counter4(), bar()], stubApi());
    await press(el, "t4", "seats");
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-today-seats-dialog"]>(
        "till-today-seats-dialog",
      )!.heading,
    ).toBe("Seats for Window");
  });

  it("Join with… names a linked party with a renamed table by the shown names", async () => {
    const linked = seatedAt("Bar, Window", ["tb", "t4"]);
    const el = await mount(
      [counter5(), { ...bar({ fixed: true }), ...linked }, counter4(linked, { fixed: true })],
      stubApi(),
    );
    await press(el, "t5", "join-with");
    const dialog =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-join-with-dialog"]>(
        "till-join-with-dialog",
      )!;
    expect(dialog.targets.map((table) => [table.id, table.label])).toEqual([
      ["tb", "Bar and Window"],
    ]);
  });

  it("Join with… lists a renamed group and a renamed table by their names and is headed with the joining table's name for today", async () => {
    const el = await mount(
      [
        counter4({}, { name: null, ...inGroup("Morgan birthday") }),
        bar(inGroup("Morgan birthday")),
        counter5({ name: "Corner" }),
        { ...planned("t6", 30, { name: "Patio" }), label: "Counter 6", shortName: "Counter 6" },
      ],
      stubApi(),
    );
    await press(el, "t5", "join-with");
    const dialog =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-join-with-dialog"]>(
        "till-join-with-dialog",
      )!;
    expect(dialog.heading).toBe("Join Corner with");
    expect(dialog.targets.map((table) => [table.id, table.label])).toEqual([
      ["tb", "Morgan birthday"],
      ["t6", "Patio"],
    ]);
  });

  it("Join with… lists its targets in the order of the names they show", async () => {
    const el = await mount(
      [
        counter5(),
        bar({ name: "Zinc" }),
        { ...planned("t6", 30), label: "Counter 6", shortName: "Counter 6" },
      ],
      stubApi(),
    );
    await press(el, "t5", "join-with");
    const dialog =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-join-with-dialog"]>(
        "till-join-with-dialog",
      )!;
    expect(dialog.targets.map((table) => [table.id, table.label])).toEqual([
      ["t6", "Counter 6"],
      ["tb", "Zinc"],
    ]);
  });

  const drawnTargets = async (el: TillFloorScreen) => {
    const dialog =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-join-with-dialog"]>(
        "till-join-with-dialog",
      )!;
    await dialog.updateComplete;
    const tiles = [
      ...dialog.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-choice-tile"]>(
        "wt-choice-tile[data-target]",
      ),
    ];
    await Promise.all(tiles.map((tile) => tile.updateComplete));
    return tiles.map((tile) => [
      tile.dataset.target,
      tile.shadowRoot!.querySelector("[part=label]")!.textContent!.trim(),
    ]);
  };

  it("Join with… draws a named group by its name when its first table has its own name for today", async () => {
    const el = await mount(
      [counter4({}, inGroup("Morgan birthday")), counter5(inGroup("Morgan birthday")), bar()],
      stubApi(),
    );
    await press(el, "tb", "join-with");
    expect(await drawnTargets(el)).toEqual([["t4", "Morgan birthday"]]);
  });

  it("Join with… draws an unnamed group by its tables' shown names when its first table has its own name for today", async () => {
    const el = await mount(
      [counter4({}, inGroup(null)), counter5(inGroup(null)), bar()],
      stubApi(),
    );
    await press(el, "tb", "join-with");
    expect(await drawnTargets(el)).toEqual([["t4", "Counter 5 and Window"]]);
  });

  it("Join with… keeps a group under its first table by saved name, whatever its tables are called today", async () => {
    const el = await mount(
      [
        counter4({}, { name: "Alpha", ...inGroup(null) }),
        bar({ name: "Zed", ...inGroup(null) }),
        counter5(),
      ],
      stubApi(),
    );
    await press(el, "t5", "join-with");
    expect(await drawnTargets(el)).toEqual([["tb", "Alpha and Zed"]]);
  });

  it.each([
    ["its first table is booked", { time: "18:15" }, null, "Booked for 18:15"],
    ["its second table is booked", null, { time: "18:15" }, "Booked for 18:15"],
    ["both are booked", { time: "21:00" }, { time: "18:15" }, "Booked for 18:15"],
    [
      "both are booked, one past midnight",
      { time: "00:05", nextDay: true as const },
      { time: "23:30" },
      "Booked for 23:30",
    ],
    ["neither is booked", null, null, "Free"],
  ])("Join with… says when a joined group is booked: %s", async (_, first, second, words) => {
    const el = await mount(
      [
        counter4({ nextReservation: first }, inGroup(null)),
        { ...counter5(inGroup(null)), nextReservation: second },
        { ...planned("t6", 30), nextReservation: { time: "13:00" } },
        bar(),
      ],
      stubApi(),
    );
    await press(el, "tb", "join-with");
    await drawnTargets(el);
    const dialog = el.shadowRoot!.querySelector("till-join-with-dialog")!;
    const hint = (id: string) =>
      dialog
        .shadowRoot!.querySelector(`wt-choice-tile[data-target="${id}"]`)!
        .shadowRoot!.querySelector("[part=hint]")!.textContent;
    expect(hint("t4")).toBe(words);
    expect(hint("t6")).toBe("Booked for 13:00");
  });

  const splitWindow = (el: TillFloorScreen) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-split-joined-dialog"]>(
      "till-split-joined-dialog",
    )!;

  it("Split tables… on a renamed group is headed with its name and lists its tables by their shown names", async () => {
    const el = await mount(
      [counter4({}, inGroup("Morgan birthday")), counter5(inGroup("Morgan birthday"))],
      stubApi(),
    );
    await press(el, "t5", "split-off");
    expect(splitWindow(el).name).toBe("Morgan birthday");
    await splitWindow(el).updateComplete;
    expect(splitWindow(el).renderRoot.textContent).toContain("Split Window and Counter 5?");
  });

  it("Split tables… on a named group is headed with its name for today", async () => {
    const el = await mount(
      [
        planned("t3", 2, { joinId: "J", joinSeats: 4, joinName: "Window table" }),
        planned("t6", 4, { joinId: "J", joinSeats: 4, joinName: "Window table" }),
      ],
      stubApi(),
    );
    await press(el, "t3", "split-off");
    expect(splitWindow(el).name).toBe("Window table");
  });

  it("the tray under the map names a renamed table with no place by today's name", async () => {
    const el = await mount(
      [counter4(seatedAt("Window", ["t4"]), { placement: null }), bar()],
      stubApi(),
    );
    const token = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-table-token"]>(
      "[data-tray-table=t4] wt-table-token",
    )!;
    await token.updateComplete;
    expect(token.shadowRoot!.querySelector(".label")!.textContent!.trim()).toBe("Window");
  });

  const seatTitle = async (el: TillFloorScreen) => {
    const seat = el.shadowRoot!.querySelector("till-seat-dialog")!;
    await seat.updateComplete;
    return seat.renderRoot.querySelector("wt-top-bar")!.heading;
  };
  const tap = async (el: TillFloorScreen, tableId: string) => {
    mapOf(el).dispatchEvent(
      new CustomEvent("wt-table-tap", { detail: { tableId }, bubbles: true, composed: true }),
    );
    await el.updateComplete;
  };

  it("the seat window uses the saved name of a temporarily renamed table", async () => {
    const el = await mount([counter4(), bar()], stubApi());
    el.canChangeToday = true;
    await tap(el, "t4");
    expect(await seatTitle(el)).toBe("Seat at Counter 4");
  });

  it("the seat window uses the saved name of a temporarily renamed table in Spanish", async () => {
    setLocale("es");
    try {
      const el = await mount([counter4(), bar()], stubApi());
      el.canChangeToday = true;
      await tap(el, "t4");
      expect(await seatTitle(el)).toBe("Sentar en Counter 4");
    } finally {
      setLocale("en");
    }
  });

  it("the seat window lists the saved names even with a group name and a temporary table name", async () => {
    const el = await mount(
      [counter4({}, inGroup("Morgan birthday")), counter5(inGroup("Morgan birthday"))],
      stubApi(),
    );
    el.canChangeToday = true;
    await tap(el, "t5");
    expect(await seatTitle(el)).toBe("Seat at Counter\u00a04 and Counter\u00a05");
  });

  it("the seat window names a table with no name for today by its saved name alone", async () => {
    const el = await mount([counter4(), counter5()], stubApi());
    el.canChangeToday = true;
    await tap(el, "t5");
    expect(await seatTitle(el)).toBe("Seat at Counter 5");
  });

  it("the seat window for two fixed tables dropped together lists their saved names", async () => {
    const el = await mount([counter4({}, { fixed: true }), bar({ fixed: true })], stubApi());
    el.canChangeToday = true;
    await drop(el, { tableId: "tb", x: 3, y: 3, targetId: "t4" });
    expect(await seatTitle(el)).toBe("Seat at Bar and Counter\u00a04");
  });

  it("the seat window names two fixed tables with no names for today by their group name alone", async () => {
    const el = await mount([counter5({ fixed: true }), bar({ fixed: true })], stubApi());
    el.canChangeToday = true;
    await drop(el, { tableId: "tb", x: 5, y: 3, targetId: "t5" });
    expect(await seatTitle(el)).toBe("Seat at Bar and Counter\u00a05");
  });

  it("the seat window receives the saved name for a renamed table on its own", async () => {
    const el = await mount([counter4(), bar()], stubApi());
    el.canChangeToday = true;
    mapOf(el).dispatchEvent(
      new CustomEvent("wt-table-tap", { detail: { tableId: "t4" }, bubbles: true, composed: true }),
    );
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("till-seat-dialog")!.tableLabel).toBe("Counter 4");
  });
});

describe("A747 joined seats defaults", () => {
  it.each([
    { moving: 3, target: 5, want: 8 },
    { moving: 700, target: 600, want: 999 },
    { moving: null, target: 5, want: null },
  ])("prefills $moving plus $target as $want", async ({ moving, target, want }) => {
    const api = stubApi();
    const el = await mount(
      [planned("t1", 2, { seats: target }), planned("t2", 20, { seats: moving })],
      api,
    );
    await drop(el, { tableId: "t2", x: 5, y: 3, targetId: "t1" });
    await settle(el);
    const dialog = el.shadowRoot!.querySelector("till-today-seats-dialog")!;
    expect(dialog.seats).toBe(want);
    await dialog.updateComplete;
    const field = dialog.shadowRoot!.querySelector("wt-count-row")!;
    await field.updateComplete;
    await countStepper(field).updateComplete;
    expect(countShown(field)).toBe(want === null ? "–" : String(want));
  });

  it("counts an existing group once using its current seats", async () => {
    const api = stubApi();
    const el = await mount(
      [
        planned("t1", 2, { seats: 2, joinId: "j1", joinSeats: 9 }),
        planned("t2", 4, { seats: 4, joinId: "j1", joinSeats: 9 }),
        planned("t3", 20, { seats: 3 }),
      ],
      api,
    );
    await drop(el, { tableId: "t3", x: 7, y: 3, targetId: "t2" });
    await settle(el);
    expect(el.shadowRoot!.querySelector("till-today-seats-dialog")!.seats).toBe(12);
  });
});
