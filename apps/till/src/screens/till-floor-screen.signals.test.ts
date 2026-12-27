import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget, tokenColour } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { en, es } from "../i18n/strings.js";
import "./till-floor-screen.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import type { TableParty, TableState, TableToday } from "../api/floor-api.js";
import type { TableSignal } from "@waitron/shared";
import { toCorrect } from "../../test/table-warning.js";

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

const words = (nodes: Iterable<Element>) =>
  [...nodes].map((node) => node.textContent!.replace(/\s+/g, " ").trim());
const text = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();
/** The table's rows in Jobs: to collect by station first, then its own row and that row's icons. */
const jobsOf = (el: TillFloorScreen, id: string) => {
  const list = el.shadowRoot!.querySelector("[data-floor-job-list]")!;
  let station = "";
  const collect: string[] = [];
  for (const node of list.querySelectorAll<HTMLElement>(".floor-job-station, [data-job=ready]"))
    if (node.matches(".floor-job-station")) station = text(node);
    else if (node.dataset.jobTable === id)
      collect.push(`${station.split(" ")[0]}: ${text(node.querySelector(".floor-job-detail")!)}`);
  const row = list.querySelector(`.floor-job-rows [data-job-table="${id}"]`);
  return {
    collect,
    words: row && text(row.querySelector(".floor-job-words")!),
    marks: row ? words(row.querySelectorAll(".floor-job-marks .visually-hidden")) : [],
  };
};
const chips = (root: ParentNode) => words(root.querySelectorAll("[data-chip]"));
const tokenChips = async (el: TillFloorScreen) => {
  const token = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
    '[data-tray-table="t2"] wt-table-token',
  )!;
  await token.updateComplete;
  return chips(token.shadowRoot!);
};

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

describe("till-floor-screen: the signals at a table", () => {
  it("lists ready drinks to collect, and one row for the course to fire and the bill request", async () => {
    const el = await mountFloor([table2]);
    expect(jobsOf(el, "t2")).toEqual({
      collect: ["Bar: 3 ready"],
      words: "Fire the mains · 1 min ago",
      marks: [", Wants to pay"],
    });
  });

  it("keeps calls and allergies answerable with a forgotten and a sold-out dish", async () => {
    const el = await mountFloor(
      [
        table({
          timingBand: "forgotten",
          signals: [
            { kind: "held_unavailable", groupId: "g2", lineNames: ["Steak"] },
            { kind: "calling", dueAt: past },
            { kind: "allergy", dueAt: past },
          ],
        }),
      ],
      { canAnswerWarnings: true },
    );
    const row = el.shadowRoot!.querySelector('[data-job="forgotten"]')!;
    expect(jobsOf(el, "t2").marks).toContain(", Sold out: tell the table");
    expect(text(row)).toContain("Calling · 1 min ago");
    expect(text(row)).toContain("Allergy alert");
    const age = row.querySelector(".floor-job-guest .floor-job-time")!;
    expect(getComputedStyle(age).color).toBe(tokenColour(el.shadowRoot!, "--wt-color-warning"));
    expect(row.querySelector("wt-button")!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      age.getBoundingClientRect().bottom,
    );
    expect(words(row.querySelectorAll("wt-button"))).toEqual(["On my way", "OK"]);
  });

  it("keeps the allergy mark alongside the seating job", async () => {
    const el = await mountFloor([
      table({
        signals: [
          { kind: "sat_down", dueAt: past },
          { kind: "allergy", dueAt: past },
        ],
      }),
    ]);
    expect(jobsOf(el, "t2")).toMatchObject({
      words: "Allergy alert",
    });
    expect(text(el.shadowRoot!.querySelector('[data-job="allergy"]')!)).toContain(
      "Sat down · 2 guests",
    );
  });

  it("keeps the call age current in the tray even when dishes are ready", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now });
    try {
      const placed = table({ id: "t9", label: "9", party: null, today: today() });
      const caller = table({
        signals: [ready(["bar", "Bar", 1]), { kind: "calling", dueAt: past }],
      });
      const el = await mountFloor([placed, caller], { now: undefined });
      expect(await tokenChips(el)).toContain("Calling · 1 min ago");
      await vi.advanceTimersByTimeAsync(60_000);
      await el.updateComplete;
      expect(await tokenChips(el)).toContain("Calling · 2 min ago");
    } finally {
      vi.useRealTimers();
    }
  });

  it("adds a colleague's receipt to correct to the tray by itself once its minute passes", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now });
    try {
      const placed = table({ id: "t9", label: "9", party: null, today: today() });
      const signals: TableSignal[] = [
        { kind: "long_wait", band: "warm" },
        toCorrect({ reopenedAt: new Date(now).toISOString() }),
        { kind: "bill_requested", requestedAt: past },
      ];
      const row = { ...table({ signals }), floorPerson: "p-sam" };
      const el = await mountFloor([placed, row], { now: undefined });
      await vi.advanceTimersByTimeAsync(59_999);
      el.requestUpdate();
      await el.updateComplete;
      expect(await tokenChips(el)).toEqual(["Bill requested", "Food on its way"]);
      await vi.advanceTimersByTimeAsync(1);
      await el.updateComplete;
      expect(await tokenChips(el)).toEqual([
        "Bill requested",
        "Receipt to correct",
        "Food on its way",
      ]);
      const token = el.shadowRoot!.querySelector('[data-tray-table="t2"] wt-table-token')!;
      expect(token).toMatchObject({
        table: { chips: [{}, { key: "to-correct", tone: "warning", icon: "floor-bill" }, {}] },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the same call age in Jobs and on Home", async () => {
    const caller = table({ party: null, signals: [{ kind: "calling", dueAt: past }] });
    const el = await mountFloor([caller], { useFloorFooter: true, tablesAnswered: true });
    expect(jobsOf(el, "t2").words).toBe("Calling · 1 min ago");
    el.allZones = true;
    await el.updateComplete;
    const home = el.shadowRoot!.querySelector("wt-choice-tile[data-floor-overview-zone]");
    expect(home).toHaveProperty("hint", "Calling 1 min ago");
  });

  it("shows the guest alerts together on the unplaced table", async () => {
    const placed = table({ id: "t9", label: "9", party: null, today: today() });
    const guestTable = table({
      signals: [
        { kind: "calling", dueAt: past },
        { kind: "sat_down", dueAt: past },
        { kind: "allergy", dueAt: past },
      ],
    });
    const el = await mountFloor([placed, guestTable]);
    expect(await tokenChips(el)).toEqual([
      "Calling · 1 min ago",
      "Allergy alert",
      "Sat down · 2 guests",
    ]);
  });

  it("shows the same chips on an unplaced table's token in the map's tray", async () => {
    const placed = table({ id: "t9", label: "9", party: null, today: today() });
    const el = await mountFloor([placed, table2]);
    expect(await tokenChips(el)).toEqual(["Bar: 3 ready", "Bill requested"]);
  });

  it("names every station with dishes ready, each with its own count", async () => {
    const el = await mountFloor([
      table({ signals: [ready(["bar", "Bar", 1], ["kitchen", "Kitchen", 2])] }),
    ]);
    expect(jobsOf(el, "t2")).toEqual({
      collect: ["Bar: 1 ready", "Kitchen: 2 ready"],
      words: null,
      marks: [],
    });
  });

  it("says once that held dishes can no longer be sold, and names them on the token", async () => {
    const soldOut = table({
      signals: [
        { kind: "held_unavailable", groupId: "g2", lineNames: ["Steak", "Chips"] },
        { kind: "held_unavailable", groupId: "g3", lineNames: ["Flan"] },
      ],
    });
    const placed = table({ id: "t9", label: "9", party: null, today: today() });
    expect(jobsOf(await mountFloor([soldOut]), "t2")).toEqual({
      collect: [],
      words: "Sold out: tell the table",
      marks: [],
    });
    cleanupWidgets();
    const el = await mountFloor([placed, soldOut]);
    expect(await tokenChips(el)).toEqual(["Unavailable: Steak, Chips", "Unavailable: Flan"]);
  });

  it.each([
    ["warm", "Food on its way"],
    ["overdue", "Late"],
    ["forgotten", "Forgotten"],
  ] as const)("says a %s wait once, in words", async (band, said) => {
    const el = await mountFloor([
      table({ timingBand: band, signals: [{ kind: "long_wait", band }] }),
    ]);
    expect(jobsOf(el, "t2")).toEqual({ collect: [], words: said, marks: [] });
  });

  it("lists the full count ready at a station once, with no second row for the same food", async () => {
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
    expect(jobsOf(el, "t2")).toEqual({ collect: ["Bar: 2 ready"], words: null, marks: [] });
    expect(jobsOf(el, "t3")).toEqual({ collect: ["Bar: 1 ready"], words: null, marks: [] });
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
      "table.flash_ready",
      "table.flash_ready_one",
      "signal.wait_overdue",
      "floor.job_unavailable",
      "floor.job_bill",
      "floor.take_order",
    ] as const;
    for (const key of keys) expect(es[key]).not.toBe(en[key]);
    expect(jobsOf(el, "t2")).toEqual({
      collect: [
        `Bar: ${es["table.flash_ready"].replace("{n}", "3")}`,
        `Kitchen: ${es["table.flash_ready_one"]}`,
      ],
      words: es["signal.wait_overdue"],
      marks: [
        `, ${es["floor.job_unavailable"]}`,
        `, ${es["floor.job_bill"]}`,
        `, ${es["floor.take_order"]}`,
      ],
    });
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
