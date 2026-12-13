import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { en, es } from "../i18n/strings.js";
import "./till-floor-screen.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import type { TableParty, TableState, TableToday } from "../api/floor-api.js";
import type { TableSignal } from "@waitron/shared";

const now = Date.parse("2026-09-30T20:00:00.000Z");
const past = new Date(now - 60_000).toISOString();

function party(over: Partial<TableParty> = {}): TableParty {
  return {
    kitchenNote: {
      scope: { partyId: over.id ?? "v2" },
      note: null,
      revision: 0,
      ownerRevision: over.revision ?? 3,
    },
    id: "v2",
    revision: 3,
    guestCount: 2,
    state: "open",
    name: null,
    displayName: "Table 2",
    openingBillId: "wo-2",
    outstanding: "20.00",
    billCount: 1,
    tableIds: ["t2"],
    unsentDrafts: [],
    reminder: null,
    ...over,
  };
}

function today(): TableToday {
  return {
    placement: { x: 2, y: 3, width: 2, height: 2, shape: "round", rotation: 0 },
    seats: 4,
    fixed: false,
    takenOff: false,
    joinId: null,
    joinSeats: null,
    zoneRevision: 0,
  };
}

function table(over: Partial<TableState> & { enRoute?: number } = {}): TableState {
  return {
    id: "t2",
    label: "Table 2",
    zoneId: "z1",
    state: "open-tab",
    condition: "held",
    hasOpenTab: true,
    tabLineCount: 2,
    tabTotal: "20.00",
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: null,
    party: party(),
    signals: [],
    shortName: over.label ?? "Table 2",
    ...over,
  };
}

const ready = (...byStation: [string, string, number][]): TableSignal => ({
  kind: "ready",
  byStation: byStation.map(([stationId, stationName, count]) => ({
    stationId,
    stationName,
    count,
    oldestReadyAt: null,
    readyWarningAfterMinutes: 3,
  })),
});

const table2 = table({
  readyToServe: 1,
  party: party({ reminder: { groupId: "g2", dueAt: past, courseName: "Mains" } }),
  signals: [
    ready(["bar", "Bar", 3]),
    { kind: "release_due", groupId: "g2", dueAt: past },
    { kind: "bill_requested", requestedAt: past },
  ],
});

async function mountFloor(
  tables: TableState[],
  over: Partial<TillFloorScreen> = {},
): Promise<TillFloorScreen> {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    zones: [
      {
        id: "z1",
        name: "Dining room",
        displayOrder: 0,
        active: true,
        closesAt: null,
        closed: false,
        hasPlan: false,
        layoutSetName: null,
        layoutDue: null,
        serviceMode: "table_tab",
      },
    ],
    tables,
    now,
    ...over,
  });
  return el;
}

const card = (el: TillFloorScreen, id: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-table="${id}"]`)!;
const words = (nodes: Iterable<Element>) =>
  [...nodes].map((node) => node.textContent!.replace(/\s+/g, " ").trim());
const chips = (root: ParentNode) => words(root.querySelectorAll("[data-chip]"));

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

describe("till-floor-screen: the signals at a table", () => {
  it("shows ready drinks, the course to fire and the bill request side by side on the card", async () => {
    const el = await mountFloor([table2]);
    const badges = card(el, "t2").querySelector(".badges")!;
    expect(chips(badges)).toEqual(["Bar: 3 ready", "Bill requested"]);
    expect(badges.querySelector("[data-fire-due]")!.textContent!.trim()).toBe(
      "Fire the mains · 1 min ago",
    );
  });

  it("shows the same chips on an unplaced table's token in the map's tray", async () => {
    const placed = table({ id: "t9", label: "9", party: null, today: today() });
    const el = await mountFloor([placed, table2]);
    const token = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      '[data-tray-table="t2"] wt-table-token',
    )!;
    await token.updateComplete;
    expect(chips(token.shadowRoot!)).toEqual(["Bar: 3 ready", "Bill requested"]);
  });

  it("names every station with dishes ready, each with its own count", async () => {
    const el = await mountFloor([
      table({ signals: [ready(["bar", "Bar", 1], ["kitchen", "Kitchen", 2])] }),
    ]);
    expect(chips(card(el, "t2"))).toEqual(["Bar: 1 ready", "Kitchen: 2 ready"]);
  });

  it("names the dishes of a held group that can no longer be sold, one chip per group", async () => {
    const el = await mountFloor([
      table({
        signals: [
          { kind: "held_unavailable", groupId: "g2", lineNames: ["Steak", "Chips"] },
          { kind: "held_unavailable", groupId: "g3", lineNames: ["Flan"] },
        ],
      }),
    ]);
    expect(chips(card(el, "t2"))).toEqual(["Unavailable: Steak, Chips", "Unavailable: Flan"]);
  });

  it.each([
    ["warm", "Food on its way"],
    ["overdue", "Late"],
  ] as const)("says a %s wait in words", async (band, text) => {
    const el = await mountFloor([table({ signals: [{ kind: "long_wait", band }] })]);
    expect(chips(card(el, "t2"))).toEqual([text]);
  });

  it("says a forgotten wait once, with the card's own Forgotten badge", async () => {
    const el = await mountFloor([
      table({ timingBand: "forgotten", signals: [{ kind: "long_wait", band: "forgotten" }] }),
    ]);
    expect(chips(card(el, "t2"))).toEqual([]);
    expect(words(card(el, "t2").querySelectorAll("[data-forgotten]"))).toEqual(["Forgotten"]);
  });

  it("lets station-ready chips show the full count without a separate dispatch badge", async () => {
    const readyOnly = table({ readyToServe: 2, signals: [ready(["bar", "Bar", 2])] });
    const enRoute = table({
      id: "t3",
      label: "Table 3",
      party: party({ id: "v3" }),
      enRoute: 1,
      readyToServe: 1,
      signals: [ready(["bar", "Bar", 1])],
    });
    const el = await mountFloor([readyOnly, enRoute]);
    expect(card(el, "t2").querySelector("[data-ready]")).toBeNull();
    expect(chips(card(el, "t2"))).toEqual(["Bar: 2 ready"]);
    expect(card(el, "t3").querySelector("[data-en-route]")).toBeNull();
    expect(card(el, "t3").querySelector("[data-ready]")).toBeNull();
    expect(chips(card(el, "t3"))).toEqual(["Bar: 1 ready"]);
  });

  it("says the signals in Spanish", async () => {
    setLocale("es");
    const el = await mountFloor([
      table({
        signals: [
          { kind: "no_order_yet", dueAt: new Date(now).toISOString() },
          ready(["bar", "Bar", 3], ["kitchen", "Kitchen", 1]),
          { kind: "long_wait", band: "overdue" },
          { kind: "held_unavailable", groupId: "g2", lineNames: ["Steak"] },
          { kind: "bill_requested", requestedAt: past },
        ],
      }),
    ]);
    const keys = [
      "signal.wait_overdue",
      "signal.unavailable",
      "signal.bill_requested",
      "signal.ready_at",
      "signal.ready_at_one",
    ] as const;
    for (const key of keys) expect(es[key]).not.toBe(en[key]);
    expect(chips(card(el, "t2"))).toEqual([
      es["signal.ready_at"].replace("{station}", "Bar").replace("{n}", "3"),
      es["signal.ready_at_one"].replace("{station}", "Kitchen"),
      es["signal.wait_overdue"],
      es["signal.unavailable"].replace("{items}", "Steak"),
      es["signal.bill_requested"],
      `${es["floor.take_order"]} · hace 0 min`,
    ]);
  });
});

describe("till-floor-screen: what each station has ready", () => {
  const table8 = table({
    id: "t8",
    label: "Table 8",
    party: party({ id: "v8", displayName: "Table 8", tableIds: ["t8"] }),
    signals: [ready(["bar", "Bar", 1], ["kitchen", "Kitchen", 2])],
  });
  const joined = (id: string, label: string) =>
    table({
      id,
      label,
      party: party({ id: "v5", name: "Ana", displayName: "Ana", tableIds: ["t5", "t6"] }),
      signals: [ready(["bar", "Bar", 2])],
    });
  const floor = [
    table({ signals: [ready(["bar", "Bar", 3])] }),
    table8,
    joined("t5", "Table 5"),
    joined("t6", "Table 6"),
    table({ id: "t9", label: "Table 9", party: null, state: "free", signals: [] }),
  ];
  const summary = (el: TillFloorScreen) =>
    [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-station-ready]")].map((row) => ({
      station: row.dataset.stationReady,
      text: row.querySelector("[data-station-tables]")!.textContent!.replace(/\s+/g, " ").trim(),
    }));

  it("lists each station's tables with their counts, a party at joined tables once", async () => {
    const el = await mountFloor(floor);
    expect(summary(el)).toEqual([
      { station: "bar", text: "Bar: Table 2 ×3, Table 8 ×1, Ana ×2" },
      { station: "kitchen", text: "Kitchen: Table 8 ×2" },
    ]);
  });

  it("names a party with no name at joined tables by its tables as one list", async () => {
    const unnamed = (id: string, label: string) =>
      table({
        id,
        label,
        party: party({ id: "v4", displayName: "4, 5", tableIds: ["t4", "t5"] }),
        signals: [ready(["kitchen", "Kitchen", 2])],
      });
    const at7 = table({
      id: "t7",
      label: "7",
      party: party({ id: "v7", displayName: "7", tableIds: ["t7"] }),
      signals: [ready(["kitchen", "Kitchen", 1])],
    });
    const floor = [unnamed("t4", "4"), unnamed("t5", "5"), at7];
    expect(summary(await mountFloor(floor))).toEqual([
      { station: "kitchen", text: "Kitchen: 4 and 5 ×2, 7 ×1" },
    ]);
    cleanupWidgets();
    setLocale("es");
    expect(summary(await mountFloor(floor))[0]?.text).toBe(
      es["floor.station_tables"]
        .replace("{station}", "Kitchen")
        .replace("{tables}", "4 y 5 ×2, 7 ×1"),
    );
  });

  it("shows a station and a party exactly as typed when their names spell the other slots", async () => {
    const el = await mountFloor([
      table({
        id: "t5",
        label: "Table 5",
        party: party({ id: "v5", name: "Ana {n}", displayName: "Ana {n}", tableIds: ["t5"] }),
        signals: [ready(["bar", "Bar {tables}", 2])],
      }),
    ]);
    expect(summary(el)).toEqual([{ station: "bar", text: "Bar {tables}: Ana {n} ×2" }]);
  });

  it("covers tables in every zone, not only the zone on screen", async () => {
    const elsewhere = { ...table8, zoneId: "z2" };
    const el = await mountFloor([table({ signals: [ready(["bar", "Bar", 3])] }), elsewhere], {
      zones: [
        {
          id: "z1",
          name: "Dining room",
          displayOrder: 0,
          active: true,
          closesAt: null,
          closed: false,
          hasPlan: false,
          layoutSetName: null,
          layoutDue: null,
          serviceMode: "table_tab",
        },
        {
          id: "z2",
          name: "Terrace",
          displayOrder: 1,
          active: true,
          closesAt: null,
          closed: false,
          hasPlan: false,
          layoutSetName: null,
          layoutDue: null,
          serviceMode: "table_tab",
        },
      ],
    });
    expect(summary(el).map((row) => row.text)).toEqual([
      "Bar: Table 2 ×3, Table 8 ×1",
      "Kitchen: Table 8 ×2",
    ]);
  });

  it("is not shown while nothing is ready", async () => {
    const el = await mountFloor([
      table({ signals: [{ kind: "no_order_yet", dueAt: new Date(now).toISOString() }] }),
    ]);
    expect(el.shadowRoot!.querySelector("[data-station-summary]")).toBeNull();
  });

  it("opens the station's own view from its row where the device has one", async () => {
    const el = await mountFloor(floor, { canOpenStation: true });
    const opened: unknown[] = [];
    el.addEventListener("show-station", (event) => opened.push((event as CustomEvent).detail));
    const open = el.shadowRoot!.querySelector<HTMLElement>('[data-open-station="bar"]')!;
    expect(open.textContent!.trim()).toBe("Open Bar");
    open.click();
    expect(opened).toEqual([{ stationId: "bar" }]);
  });

  it("keeps the ready summary on a narrow floor without linking to stations", async () => {
    const el = await mountFloor(floor.slice(0, 2), { canOpenStation: true, useFloorFooter: true });
    expect(summary(el).map((row) => row.text)).toEqual([
      "Bar: Table 2 ×3, Table 8 ×1",
      "Kitchen: Table 8 ×2",
    ]);
    expect(el.shadowRoot!.querySelector("[data-open-station]")).toBeNull();
  });

  it("offers no way into a station on a device without the station view", async () => {
    const el = await mountFloor(floor);
    expect(summary(el)).toHaveLength(2);
    expect(el.shadowRoot!.querySelector("[data-open-station]")).toBeNull();
  });

  it("says it in Spanish", async () => {
    setLocale("es");
    const el = await mountFloor([table({ signals: [ready(["bar", "Bar", 3])] })], {
      canOpenStation: true,
    });
    expect(el.shadowRoot!.querySelector("[data-station-summary] h2")!.textContent!.trim()).toBe(
      "Listo",
    );
    expect(el.shadowRoot!.querySelector('[data-open-station="bar"]')!.textContent!.trim()).toBe(
      "Abrir Bar",
    );
  });
});
