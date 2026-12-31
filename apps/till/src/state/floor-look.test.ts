import { afterEach, describe, expect, it } from "vitest";
import type { TableSignal } from "@waitron/shared";
import type { FloorMapCue, FloorMapFill, FloorMapOutline, FloorMapPulse } from "@waitron/ui";
import type { TableParty, TableState, TableToday } from "../api/floor-api.js";
import { en, es } from "../i18n/strings.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { floorMapCopy, mapTables } from "./floor-map.js";
import { PRECEDENCE, type FloorTable } from "./table-precedence.js";
import { noOrderWarning, toCorrect } from "../../test/table-warning.js";
import {
  MAP_PRECEDENCE,
  TAB_KINDS,
  fireBadgeWords,
  kindWords,
  mapKinds,
  mapLook,
  nextMapJobMinute,
  pinLook,
  readyText,
  reminderClock,
  topTabKind,
} from "./floor-look.js";

const now = Date.parse("2026-09-30T20:00:00.000Z");
const inMinutes = (m: number) => new Date(now + m * 60_000).toISOString();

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

function today(over: Partial<TableToday> = {}): TableToday {
  return {
    placement: null,
    seats: 4,
    fixed: false,
    takenOff: false,
    joinId: null,
    joinSeats: null,
    zoneRevision: 1,
    ...over,
  };
}

const free = { party: null, state: "free", condition: "free", hasOpenTab: false } as const;
const unsent = {
  billId: "wo-3",
  billNumber: 3,
  ownerId: "p-alex",
  ownerName: "Alex",
  lineCount: 1,
  savedAt: "2026-10-26T12:00:00.000Z",
};
const wait = (band: "warm" | "overdue" | "forgotten"): TableSignal => ({ kind: "long_wait", band });
const unavailable: TableSignal = { kind: "held_unavailable", groupId: "g1", lineNames: ["Steak"] };
const bill: TableSignal = { kind: "bill_requested", requestedAt: inMinutes(-3) };
const takeOrder: TableSignal = noOrderWarning(inMinutes(0));
const held = (count: number): TableSignal => ({ kind: "held", count });
const due = (m: number | null) =>
  party({ reminder: { groupId: "g2", dueAt: m === null ? null : inMinutes(m) } });

interface Look {
  fill: FloorMapFill;
  outline: FloorMapOutline | null;
  pulse: FloorMapPulse | null;
  cue: FloorMapCue | null;
}

const look = (members: TableState[]): Look => {
  const { fill, outline, pulse, cue } = mapLook(members, now);
  return { fill, outline, pulse, cue };
};

describe("MAP_PRECEDENCE", () => {
  it("is PRECEDENCE with delivery after step and moving after clearing", () => {
    const expected = PRECEDENCE.flatMap((kind) =>
      kind === "table-warning"
        ? [kind, "delivery"]
        : kind === "clearing"
          ? [kind, "moving"]
          : [kind],
    );
    expect(MAP_PRECEDENCE).toEqual(expected);
  });
});

it("marks another person's unsent order once, even under a ready job", () => {
  const placed = today({
    placement: { x: 2, y: 3, width: 2, height: 2, shape: "round", rotation: 0 },
  });
  const draft = table({ today: placed, party: party({ unsentDrafts: [unsent] }) });
  const [plain, ready, sent, clearing, waiting] = mapTables(
    [
      draft,
      { ...draft, id: "r", party: party({ id: "r", unsentDrafts: [unsent] }), readyToServe: 2 },
      table({ id: "s", today: placed, party: party({ id: "s" }) }),
      {
        ...draft,
        id: "c",
        party: party({ id: "c", unsentDrafts: [unsent] }),
        condition: "needs_clearing",
      },
      {
        ...draft,
        id: "w",
        party: party({ id: "w", unsentDrafts: [unsent] }),
        signals: [wait("warm")],
      },
    ],
    now,
  );
  expect(plain).toMatchObject({
    unsent: true,
    fill: "seated",
    cue: null,
    job: null,
    description: "Seated",
  });
  expect(ready).toMatchObject({ unsent: true, fill: "ready", cue: { icon: "floor-ready" } });
  expect(sent?.unsent).toBeFalsy();
  expect(clearing).toMatchObject({ unsent: true, fill: "seated", cue: { text: "Clear" } });
  expect(waiting).toMatchObject({ unsent: true, fill: "seated", cue: { text: "Food on its way" } });
  expect(floorMapCopy().unsent?.("A$&")).toBe("A$& unsent");
});

describe("mapLook", () => {
  it.each(["calling", "allergy", "sat_down"] as const)(
    "keeps %s visible behind collection",
    (kind) => {
      const row = table({ readyToServe: 1, signals: [{ kind, dueAt: inMinutes(-2) }] });
      expect(mapLook([row], now)).toMatchObject({ top: "ready", fill: "warning" });
    },
  );

  it("counts minutes from the call even on a free table", () => {
    const row = table({
      party: null,
      state: "free",
      condition: "free",
      signals: [{ kind: "calling", dueAt: inMinutes(-2) }],
    });
    expect(mapLook([row], now)).toMatchObject({
      fill: "warning",
      job: { text: "Calling", time: "2 min ago", compactTime: "2′" },
    });
    expect(nextMapJobMinute(row, now)).toBe(now + 60000);
    expect(mapLook([row], now - 61000).job?.time).toBe("just now");
  });

  const startLocale = currentLocale();
  afterEach(() => setLocale(startLocale));

  it("names the longest-waiting collection station on the map and pin while keeping the danger paint", () => {
    const members = [
      table({
        timingBand: "forgotten",
        signals: [
          {
            kind: "ready",
            byStation: [
              {
                stationId: "grill",
                stationName: "Grill",
                count: 2,
                oldestReadyAt: inMinutes(-2),
                readyWarningAfterMinutes: 3,
              },
            ],
          },
        ],
      }),
      table({
        id: "t3",
        signals: [
          {
            kind: "ready",
            byStation: [
              {
                stationId: "bar",
                stationName: "Bar",
                count: 1,
                oldestReadyAt: inMinutes(-9),
                readyWarningAfterMinutes: 3,
              },
            ],
          },
        ],
      }),
    ];
    expect(mapLook(members, now)).toMatchObject({
      top: "ready",
      fill: "danger",
      pulse: "forgotten",
      job: {
        text: "Collect from Bar",
        time: "9 min ago",
        compact: "Bar",
        compactTime: "9′",
      },
    });
    expect(pinLook(members, now)).toEqual({
      top: "ready",
      fill: "danger",
      icon: "floor-ready",
      text: "Collect from Bar",
    });
  });

  it("uses only timestamps and stations from the displayed late band", () => {
    const forgotten = table({
      timingBand: "forgotten",
      waitingSince: inMinutes(-17),
      waitingStationName: "Bar",
    });
    const warm = table({
      timingBand: "warm",
      waitingSince: inMinutes(-23),
      waitingStationName: "Grill",
    });
    expect(mapLook([warm, forgotten], now).job).toMatchObject({
      text: "Forgotten",
      compact: "Forgotten",
      time: "17 min",
      compactTime: "17′",
    });
    const noMatchingTime = table({ ...warm, signals: [wait("forgotten")] });
    expect(mapLook([noMatchingTime], now).job).toEqual({
      text: "Forgotten",
      compact: "Forgotten",
    });
  });

  it.each([
    ["en", "overdue", "Late", "72′", "1 h 12 min", "Late"],
    ["en", "forgotten", "Forgotten", "72′", "1 h 12 min", "Forgotten"],
    ["en", "warm", "Food on its way", "72′", "1 h 12 min ago", "On its way"],
    ["es", "overdue", "Retraso", "72′", "1 h 12 min", "Retraso"],
    ["es", "forgotten", "Olvidado", "72′", "1 h 12 min", "Olvidado"],
    ["es", "warm", "Platos en camino", "72′", "hace 1 h 12 min", "En camino"],
    ["ca-ES", "overdue", "Retard", "72′", "1 h 12 min", "Retard"],
    ["ca-ES", "forgotten", "Oblidat", "72′", "1 h 12 min", "Oblidat"],
  ] as const)(
    "in %s says how long a %s table has waited, and how long ago only for food on its way",
    (locale, timingBand, text, compactTime, time, compact) => {
      setLocale(locale);
      const row = table({ timingBand, waitingSince: inMinutes(-72) });
      expect(mapLook([row], now).job).toEqual({ text, time, compact, compactTime });
    },
  );

  it("says how long the table has needed checking, without ago", () => {
    const tbl = table({ signals: [{ kind: "quiet_table", dueAt: inMinutes(-14) }] });
    expect(mapLook([tbl], now)).toMatchObject({
      cue: { icon: "floor-timer", text: "14 min" },
      job: { text: "Check the table", time: "14 min", compactTime: "14′" },
      description: "Seated, Check the table · 14 min",
    });
  });

  it("counts a fire job's age from its due time and schedules its next minute", () => {
    const dueAt = new Date(now - 179_999).toISOString();
    const row = table({
      party: party({ reminder: { groupId: "g2", dueAt, courseName: "Mains" } }),
    });
    expect(mapLook([row], now).job?.time).toBe("2 min ago");
    expect(fireBadgeWords(row, now)).toBe("Fire the mains · 2 min ago");
    expect(nextMapJobMinute(row, now)).toBe(now + 1);
    expect(reminderClock([row], now)).not.toBe(reminderClock([row], now + 1));
  });

  it("uses the oldest due reminder for the name and time on a linked tile", () => {
    const row = (id: string, courseName: string, dueAt: string) =>
      table({ id, party: party({ id, reminder: { groupId: id, courseName, dueAt } }) });
    const linked = [row("a", "Desserts", inMinutes(-1)), row("b", "Mains", inMinutes(-4))];
    expect(mapLook(linked, now).job).toMatchObject({ text: "Fire the mains", time: "4 min ago" });
    expect(pinLook(linked, now).text).toBe("Fire the mains");
  });

  it("changes the map cache key at the displayed minute boundary", () => {
    const since = new Date(now - 30_000).toISOString();
    const billTable = table({ signals: [{ kind: "bill_requested", requestedAt: since }] });
    expect(mapLook([billTable], now).job).toMatchObject({
      text: "Wants to pay",
      time: "0 min ago",
    });
    expect(mapLook([billTable], now + 30_000).job?.time).toBe("1 min ago");
    expect(reminderClock([billTable], now + 29_999)).not.toBe(
      reminderClock([billTable], now + 30_000),
    );
  });

  it("gives a newly due warning a word as well as minutes on a small table", () => {
    const tbl = table({ signals: [noOrderWarning(inMinutes(0))] });
    expect(mapLook([tbl], now).job).toMatchObject({
      text: "Take the order",
      time: "0 min ago",
      compact: "Take the order",
      compactTime: "0′",
    });
  });

  it("does not schedule a redraw for a table with no running job clock", () => {
    expect(nextMapJobMinute(table(free), now)).toBe(Number.POSITIVE_INFINITY);
    expect(nextMapJobMinute(table({ timingBand: "forgotten" }), now)).toBe(
      Number.POSITIVE_INFINITY,
    );
  });

  it("does not redraw for the bill's minute when collection is the top job", () => {
    const billTime = new Date(now - 59_000).toISOString();
    const readyTime = new Date(now - 30_000).toISOString();
    const tbl = table({
      signals: [
        { kind: "bill_requested", requestedAt: billTime },
        {
          kind: "ready",
          byStation: [
            {
              stationId: "bar",
              stationName: "Bar",
              count: 1,
              oldestReadyAt: readyTime,
              readyWarningAfterMinutes: 3,
            },
          ],
        },
      ],
    });
    expect(nextMapJobMinute(tbl, now)).toBe(now + 30_000);
    expect(reminderClock([tbl], now)).toBe(reminderClock([tbl], now + 1_000));
    expect(reminderClock([tbl], now)).not.toBe(reminderClock([tbl], now + 30_000));
  });

  it("keeps the order warning amber as the elapsed time increases", () => {
    const tbl = table({ signals: [noOrderWarning(inMinutes(0))] });
    expect(mapLook([tbl], now + 300_000)).toMatchObject({
      fill: "warning",
      outline: null,
      pulse: null,
      cue: { icon: "floor-timer", text: "5 min ago" },
      description: "Seated, Take the order · 5 min ago",
    });
    expect(mapLook([tbl], now + 360_000).cue?.text).toBe("6 min ago");
  });

  it("keeps stronger floor warnings above the order warning", () => {
    const late = noOrderWarning(inMinutes(-5));
    expect(look([table({ signals: [late], timingBand: "forgotten" })])).toMatchObject({
      fill: "danger",
      outline: null,
      pulse: "forgotten",
    });
    expect(look([table({ signals: [late, wait("overdue")] })])).toMatchObject({
      outline: "overdue",
      pulse: "overdue",
    });
    expect(look([table({ signals: [late, unavailable] })])).toMatchObject({
      fill: "warning",
      outline: null,
    });
    expect(look([table({ signals: [late], party: due(-1) })])).toMatchObject({
      fill: "warning",
      outline: null,
      pulse: "fire",
    });
  });

  it.each<[string, Partial<TableState>, Look]>([
    [
      "forgotten",
      { timingBand: "forgotten" },
      {
        fill: "danger",
        outline: null,
        pulse: "forgotten",
        cue: { icon: "floor-timer", text: en["floor.forgotten"] },
      },
    ],
    [
      "overdue",
      { signals: [wait("overdue")] },
      {
        fill: "calm",
        outline: "overdue",
        pulse: "overdue",
        cue: { icon: "floor-timer", text: en["signal.wait_overdue"] },
      },
    ],
    [
      "unavailable",
      { signals: [unavailable] },
      {
        fill: "warning",
        outline: null,
        pulse: null,
        cue: { icon: "floor-out", text: en["floor.cue_out"] },
      },
    ],
    [
      "fire",
      { party: due(-1) },
      {
        fill: "warning",
        outline: null,
        pulse: "fire",
        cue: { icon: "floor-fire", text: en["floor.cue_fire"] },
      },
    ],
    [
      "bill",
      { signals: [bill] },
      {
        fill: "bill",
        outline: null,
        pulse: null,
        cue: { icon: "floor-bill", text: en["floor.cue_bill"] },
      },
    ],
    [
      "ready",
      { readyToServe: 2 },
      { fill: "ready", outline: null, pulse: null, cue: { icon: "floor-ready", text: "2" } },
    ],
    [
      "table-warning",
      { signals: [takeOrder] },
      {
        fill: "warning",
        outline: null,
        pulse: null,
        cue: { icon: "floor-timer", text: "0 min ago" },
      },
    ],
    [
      "delivery",
      { ...free, state: "delivery-pending", pendingDeliveries: 2 },
      {
        fill: "seated",
        outline: null,
        pulse: null,
        cue: { icon: "floor-step", text: `2 ${en["floor.pending_delivery"]}`, compact: "2" },
      },
    ],
    [
      "not-sent",
      { party: party({ unsentDrafts: [unsent] }) },
      {
        fill: "seated",
        outline: null,
        pulse: null,
        cue: { icon: "floor-unsent", text: en["floor.unsent_mark"] },
      },
    ],
    [
      "waiting",
      { signals: [wait("warm")] },
      {
        fill: "calm",
        outline: "waiting",
        pulse: null,
        cue: { icon: "floor-timer", text: "Food on its way" },
      },
    ],
    [
      "clearing",
      { ...free, condition: "needs_clearing" },
      {
        fill: "plain",
        outline: "clearing",
        pulse: null,
        cue: { icon: "floor-clear", text: en["floor.cue_clear"] },
      },
    ],
    [
      "moving",
      { ...free, today: today({ needsMoving: true }) },
      {
        fill: "free",
        outline: "clearing",
        pulse: null,
        cue: { icon: "floor-move", text: en["floor.cue_move"] },
      },
    ],
    [
      "held, due in 4 minutes",
      { party: due(4), signals: [held(2)] },
      {
        fill: "calm",
        outline: null,
        pulse: null,
        cue: { icon: "floor-held", text: en["floor.cue_minutes"].replace("{m}", "4") },
      },
    ],
    [
      "held, no time",
      { signals: [held(2)] },
      {
        fill: "calm",
        outline: null,
        pulse: null,
        cue: { icon: "floor-held", text: en["floor.held"].replace("{n}", "2") },
      },
    ],
    [
      "nothing-needed",
      {},
      { fill: "calm", outline: null, pulse: null, cue: { icon: "floor-check", text: "" } },
    ],
    [
      "reserved",
      { ...free, nextReservation: { time: "21:00" } },
      { fill: "reserved", outline: null, pulse: null, cue: { icon: null, text: "21:00" } },
    ],
    ["free", { ...free }, { fill: "free", outline: null, pulse: null, cue: null }],
  ])("draws %s as Decision 4's row says", (_, over, expected) => {
    expect(look([table(over)])).toEqual(expected);
  });

  it("names the top kind and every kind", () => {
    const { top, kinds } = mapLook([table({ signals: [bill, wait("warm")] })], now);
    expect(top).toBe("bill");
    expect(kinds).toEqual(["bill", "waiting"]);
    expect(mapLook([], now).top).toBeUndefined();
  });

  it.each<[string, Partial<TableState>, FloorMapFill, FloorMapCue]>([
    [
      "unavailable",
      { signals: [wait("warm"), unavailable] },
      "warning",
      { icon: "floor-out", text: en["floor.cue_out"] },
    ],
    [
      "bill",
      { signals: [wait("warm"), bill] },
      "bill",
      { icon: "floor-bill", text: en["floor.cue_bill"] },
    ],
    [
      "ready",
      { signals: [wait("warm")], readyToServe: 1 },
      "ready",
      { icon: "floor-ready", text: "1" },
    ],
    [
      "table-warning",
      { signals: [wait("warm"), takeOrder] },
      "warning",
      { icon: "floor-timer", text: "0 min ago" },
    ],
    [
      "not-sent",
      { signals: [wait("warm")], party: party({ unsentDrafts: [unsent] }) },
      "seated",
      { icon: "floor-unsent", text: en["floor.unsent_mark"] },
    ],
  ])("keeps the waiting outline under a state that draws none: %s", (_, over, fill, cue) => {
    expect(look([table(over)])).toEqual({ fill, outline: "waiting", pulse: null, cue });
  });

  it("Time to fire over a wait draws its own pulse and no waiting outline", () => {
    expect(look([table({ signals: [wait("warm")], party: due(-1) })])).toMatchObject({
      fill: "warning",
      outline: null,
      pulse: "fire",
    });
  });

  it("a forgotten wait draws no waiting outline either", () => {
    expect(
      look([table({ timingBand: "forgotten" }), table({ signals: [wait("warm")] })]),
    ).toMatchObject({
      fill: "danger",
      outline: null,
      pulse: "forgotten",
    });
  });

  it("an overdue table with a bill request is purple with the overdue outline", () => {
    expect(look([table({ signals: [wait("overdue"), bill] })])).toEqual({
      fill: "bill",
      outline: "overdue",
      pulse: "overdue",
      cue: { icon: "floor-timer", text: en["signal.wait_overdue"] },
    });
  });

  it("a forgotten wait beats ready, and a bill beats ready", () => {
    expect(look([table({ timingBand: "forgotten", readyToServe: 2 })]).fill).toBe("danger");
    expect(look([table({ signals: [bill], readyToServe: 2 })]).fill).toBe("bill");
  });

  it("a merge takes its most urgent member, counts read from one member", () => {
    const calm = table({ id: "a" });
    const forgotten = table({ id: "b", timingBand: "forgotten" });
    expect(look([calm, forgotten])).toMatchObject({ fill: "danger", pulse: "forgotten" });
    expect(mapLook([calm, forgotten], now).description).toBe(
      `${en["floor.status_seated"]}, ${en["floor.forgotten"]}`,
    );
    const both = [table({ id: "a", readyToServe: 2 }), table({ id: "b", readyToServe: 2 })];
    const merged = mapLook(both, now);
    expect(merged.cue).toEqual({ icon: "floor-ready", text: "2" });
    expect(merged.description).toBe(`${en["floor.status_seated"]}, ${readyText(2)}`);
  });

  it("a merge reads the oldest order warning whichever table is first", () => {
    const members = [
      table({ id: "a", signals: [noOrderWarning(inMinutes(-10))] }),
      table({ id: "b", signals: [noOrderWarning(inMinutes(-2))] }),
    ];
    for (const order of [members, [...members].reverse()]) {
      expect(kindWords("table-warning", order, now)).toBe("Take the order · 10 min ago");
      expect(mapLook(order, now).cue).toEqual({ icon: "floor-timer", text: "10 min ago" });
    }
  });

  it("a merge reads the largest ready count, the soonest held countdown and the dishes from one member", () => {
    const members = [
      table({ id: "a", readyToServe: 1, party: due(9), signals: [held(1)] }),
      table({ id: "b", readyToServe: 3, party: due(4), signals: [held(2), unavailable] }),
    ];
    expect(kindWords("ready", members, now)).toBe(readyText(3));
    expect(kindWords("held", members, now)).toBe(
      en["floor.held_fire_in"].replace("{n}", "2").replace("{m}", "4"),
    );
    expect(kindWords("held", [...members].reverse(), now)).toBe(
      en["floor.held_fire_in"].replace("{n}", "2").replace("{m}", "4"),
    );
    expect(kindWords("unavailable", members, now)).toBe(
      en["signal.unavailable"].replace("{items}", "Steak"),
    );
    const heldOnly = [
      table({ id: "a", party: due(9), signals: [held(1)] }),
      table({ id: "b", party: due(4), signals: [held(2)] }),
    ];
    expect(mapLook(heldOnly, now).cue).toEqual({
      icon: "floor-held",
      text: en["floor.cue_minutes"].replace("{m}", "4"),
    });
    const untimed = [
      table({ id: "a", signals: [held(1)] }),
      table({ id: "b", party: due(6), signals: [held(3)] }),
    ];
    expect(mapLook(untimed, now).cue!.text).toBe(en["floor.cue_minutes"].replace("{m}", "6"));
    expect(mapLook([table({ signals: [held(1)] })], now).cue!.text).toBe(en["floor.held_one"]);
  });

  it("reads each count from the member that has it, past signals and members that do not", () => {
    const station: TableSignal = {
      kind: "ready",
      byStation: [
        {
          stationId: "bar",
          stationName: "Bar",
          count: 2,
          oldestReadyAt: null,
          readyWarningAfterMinutes: 3,
        },
      ],
    };
    expect(mapLook([table({ signals: [wait("warm"), station] })], now).cue).toEqual({
      icon: "floor-ready",
      text: "2",
    });
    const heldAfterBill = [
      table({ id: "a", ...free }),
      table({ id: "b", party: due(4), signals: [bill, held(2)] }),
    ];
    expect(kindWords("held", heldAfterBill, now)).toBe(
      en["floor.held_fire_in"].replace("{n}", "2").replace("{m}", "4"),
    );
    const untimedHeld = [table({ id: "a" }), table({ id: "b", signals: [bill, held(2)] })];
    expect(mapLook(untimedHeld, now).kinds).toEqual(["bill", "held"]);
    expect(kindWords("held", untimedHeld, now)).toBe(en["floor.held"].replace("{n}", "2"));
    const oneBooked = [
      table({ id: "a", ...free }),
      table({ id: "b", ...free, nextReservation: { time: "21:00" } }),
    ];
    expect(
      mapLook(
        [
          ...oneBooked,
          table({ id: "c", ...free, nextReservation: { time: "00:05", nextDay: true } }),
        ],
        now,
      ).cue,
    ).toEqual({ icon: null, text: "21:00" });
    expect(mapLook(oneBooked, now).cue).toEqual({ icon: null, text: "21:00" });
  });

  it("counts ready dishes from stations or the complete ready quantity", () => {
    const ready: TableSignal = {
      kind: "ready",
      byStation: [
        {
          stationId: "bar",
          stationName: "Bar",
          count: 1,
          oldestReadyAt: null,
          readyWarningAfterMinutes: 3,
        },
        {
          stationId: "grill",
          stationName: "Grill",
          count: 2,
          oldestReadyAt: null,
          readyWarningAfterMinutes: 3,
        },
      ],
    };
    expect(mapLook([table({ signals: [ready] })], now).cue!.text).toBe("3");
    expect(mapLook([table({ readyToServe: 4 })], now).cue!.text).toBe("4");
  });

  it.each([1, 4])(
    "A773 no dispatch state: an old count of %i never becomes ready food",
    (enRoute) => {
      const dispatchOnly = table({ enRoute });
      expect(mapKinds(dispatchOnly, now)).not.toContain("ready");
      const emptyReady = table({ enRoute, signals: [{ kind: "ready", byStation: [] }] });
      expect(mapLook([emptyReady], now).cue!.text).toBe("0");
      expect(kindWords("ready", [emptyReady], now)).toBe(
        en["table.flash_ready"].replace("{n}", "0"),
      );
    },
  );

  it("says the table's state in words, Seated first", () => {
    const seated = en["floor.status_seated"];
    expect(mapLook([table({ signals: [bill, wait("warm")] })], now).description).toBe(
      `${seated}, ${en["signal.bill_requested"]}, Food on its way`,
    );
    expect(mapLook([table(free)], now).description).toBe(en["floor.free"]);
    expect(mapLook([table({ ...free, nextReservation: { time: "21:00" } })], now).description).toBe(
      `${en["floor.reserved"]} 21:00`,
    );
    expect(mapLook([table({ readyToServe: 1 })], now).description).toBe(
      `${seated}, ${readyText(1)}`,
    );
    expect(mapLook([table()], now).description).toBe(`${seated}, ${en["floor.nothing_needed"]}`);
  });

  it("says every kind's words", () => {
    const words = (kind: Parameters<typeof kindWords>[0], over: Partial<TableState> = {}) =>
      kindWords(kind, [table(over)], now);
    expect(words("forgotten")).toBe(en["floor.forgotten"]);
    expect(words("overdue")).toBe(en["signal.wait_overdue"]);
    expect(words("fire")).toBe(en["floor.fire_due"]);
    expect(words("table-warning", { signals: [takeOrder] })).toBe("Take the order · 0 min ago");
    expect(words("delivery", { pendingDeliveries: 2 })).toBe(`2 ${en["floor.pending_delivery"]}`);
    expect(words("not-sent")).toBe(en["floor.unsent_mark"]);
    expect(words("waiting")).toBe("Food on its way");
    expect(words("clearing")).toBe(en["floor.needs_clearing"]);
    expect(words("moving")).toBe(en["floor.needs_moving"]);
    expect(words("held", { signals: [held(2)] })).toBe(en["floor.held"].replace("{n}", "2"));
    expect(words("nothing-needed")).toBe(en["floor.nothing_needed"]);
    expect(words("free")).toBe(en["floor.free"]);
  });

  it("a seated table with a booking to come keeps its own fill", () => {
    const booked = { nextReservation: { time: "22:00" } };
    const overdue = mapLook([table({ ...booked, signals: [wait("overdue")] })], now);
    expect(overdue).toMatchObject({ fill: "calm", outline: "overdue" });
    expect(overdue.description).toBe(
      `${en["floor.status_seated"]}, ${en["signal.wait_overdue"]}, ${en["floor.reserved"]} 22:00`,
    );
    expect(look([table({ ...booked, signals: [wait("warm")] })])).toMatchObject({
      fill: "calm",
      outline: "waiting",
    });
    expect(look([table({ ...free, ...booked })]).fill).toBe("reserved");
  });

  it("a merge's booking says its soonest time", () => {
    const members = [
      table({ id: "a", ...free, nextReservation: { time: "22:00" } }),
      table({ id: "b", ...free, nextReservation: { time: "21:30" } }),
    ];
    expect(mapLook(members, now).cue).toEqual({ icon: null, text: "21:30" });
  });

  it("a table that needs moving is dashed and says Move, and Needs clearing's words win", () => {
    const moving = table({ ...free, today: today({ needsMoving: true }) });
    const movingLook = mapLook([moving], now);
    expect(movingLook).toMatchObject({
      fill: "free",
      outline: "clearing",
      cue: { icon: "floor-move", text: en["floor.cue_move"] },
      description: en["floor.needs_moving"],
    });
    const clearingToo = table({
      ...free,
      condition: "needs_clearing",
      today: today({ needsMoving: true }),
    });
    expect(mapKinds(clearingToo, now)).toEqual(["clearing"]);
    const merged = mapLook([moving, table({ id: "c", ...free, condition: "needs_clearing" })], now);
    expect(merged.kinds).toEqual(["clearing", "free"]);
    expect(merged.description).toBe(en["floor.needs_clearing"]);
    expect(merged.cue).toEqual({ icon: "floor-clear", text: en["floor.cue_clear"] });
  });

  it("a seated table that needs moving is not also Nothing needed", () => {
    const seatedMoving = table({ today: today({ needsMoving: true }) });
    expect(mapKinds(seatedMoving, now)).toEqual(["moving"]);
    expect(mapLook([seatedMoving], now)).toMatchObject({
      fill: "calm",
      outline: "clearing",
      description: `${en["floor.status_seated"]}, ${en["floor.needs_moving"]}`,
    });
    const merged = mapLook([table({ id: "a" }), table({ id: "b", signals: [bill] })], now);
    expect(merged.kinds).toEqual(["bill"]);
  });

  it("a counter delivery at a table no party holds is seated blue with the bell", () => {
    const delivery = table({ ...free, state: "delivery-pending", pendingDeliveries: 2 });
    expect(mapKinds(delivery, now)).toEqual(["delivery"]);
    expect(mapLook([delivery], now)).toMatchObject({
      fill: "seated",
      cue: { icon: "floor-step", text: "2 to deliver" },
      description: "2 to deliver",
    });
  });

  it("a merge's counter deliveries add up: each table counts only its own", () => {
    const merged = [
      table({ id: "a", ...free, state: "delivery-pending", pendingDeliveries: 2 }),
      table({ id: "b", ...free, state: "delivery-pending", pendingDeliveries: 1 }),
    ];
    const words = `3 ${en["floor.pending_delivery"]}`;
    expect(mapLook(merged, now)).toMatchObject({
      cue: { icon: "floor-step", text: words },
      description: words,
    });
  });

  it("a table with no state at all is plain", () => {
    expect(look([table({ ...free, state: "open-tab" })])).toEqual({
      fill: "plain",
      outline: null,
      pulse: null,
      cue: null,
    });
  });
});

describe("mapLook's description", () => {
  it("uses station-ready dish counts instead of the fallback line count", () => {
    const ready = {
      kind: "ready" as const,
      byStation: [
        {
          stationId: "k",
          stationName: "Kitchen",
          count: 1,
          oldestReadyAt: null,
          readyWarningAfterMinutes: 3,
        },
      ],
    };
    expect(mapLook([table({ readyToServe: 150, signals: [ready] })], now)).toMatchObject({
      cue: { icon: "floor-ready", text: "1" },
    });
  });
  const startLocale = currentLocale();
  afterEach(() => setLocale(startLocale));
  const words = (members: TableState[]) => mapLook(members, now).description;
  const seated = en["floor.status_seated"];
  const moving = today({ needsMoving: true });

  it("says the status in words", () => {
    expect(words([table(free)])).toBe(en["floor.free"]);
    expect(words([table({ ...free, nextReservation: { time: "20:30" } })])).toBe(
      `${en["floor.reserved"]} 20:30`,
    );
    expect(words([table({ readyToServe: 2 })])).toBe(`${seated}, ${readyText(2)}`);
    expect(words([table({ signals: [bill], timingBand: "forgotten" })])).toBe(
      `${seated}, ${en["floor.forgotten"]}, ${en["signal.bill_requested"]}`,
    );
    expect(words([table({ ...free, condition: "needs_clearing" })])).toBe(
      en["floor.needs_clearing"],
    );
    setLocale("es");
    expect(words([table({ readyToServe: 2 })])).toBe(
      `${es["floor.status_seated"]}, ${es["table.flash_ready"].replace("{n}", "2")}`,
    );
  });

  it("says one ready dish in the singular", () => {
    expect(words([table({ readyToServe: 1 })])).toBe(`${seated}, ${en["table.flash_ready_one"]}`);
    setLocale("es");
    expect(words([table({ readyToServe: 1 })])).toBe(
      `${es["floor.status_seated"]}, ${es["table.flash_ready_one"]}`,
    );
  });

  it("takes a merge's words from the member that has them, its count never summed", () => {
    const booked = table({ id: "a", ...free, nextReservation: { time: "21:00" } });
    const freeTable = table({ id: "b", ...free });
    expect(words([freeTable, booked])).toBe(`${en["floor.reserved"]} 21:00`);
    const sameParty = [
      table({ id: "c", readyToServe: 2, pendingToServe: 5 }),
      table({ id: "d", readyToServe: 2, pendingToServe: 5 }),
    ];
    expect(words([freeTable, ...sameParty])).toBe(`${seated}, ${readyText(2)}`);
  });

  it("reads Needs moving, with a booking's words too", () => {
    expect(words([table({ ...free, today: moving })])).toBe(en["floor.needs_moving"]);
    const booked = table({ ...free, today: moving, nextReservation: { time: "20:30" } });
    expect(words([booked])).toBe(`${en["floor.needs_moving"]}, ${en["floor.reserved"]} 20:30`);
    setLocale("es");
    expect(words([table({ ...free, today: moving })])).toBe(es["floor.needs_moving"]);
  });

  it("reads Needs clearing while it also needs moving, alone or in a merge", () => {
    const both = table({ ...free, condition: "needs_clearing", today: moving });
    expect(words([both])).toBe(en["floor.needs_clearing"]);
    const movingTable = table({ id: "a", ...free, today: moving });
    const clearing = table({ id: "c", ...free, condition: "needs_clearing" });
    expect(words([movingTable, clearing])).toBe(en["floor.needs_clearing"]);
    expect(words([clearing, movingTable])).toBe(en["floor.needs_clearing"]);
  });
});

describe("pinLook", () => {
  it("says the order warning with the minutes since it fell due", () => {
    expect(pinLook([table({ signals: [noOrderWarning(inMinutes(-5))] })], now)).toEqual({
      top: "table-warning",
      fill: "warning",
      icon: "floor-timer",
      text: "Take the order · 5 min ago",
    });
  });
  const startLocale = currentLocale();
  afterEach(() => setLocale(startLocale));
  const pin = (members: TableState[]) => pinLook(members, now);
  const moving = today({ needsMoving: true });

  it("the pin says the top job with its own icon and the map's fill", () => {
    expect(pin([table({ signals: [bill], readyToServe: 2 })])).toEqual({
      top: "ready",
      fill: "bill",
      icon: "floor-ready",
      text: readyText(2),
    });
    expect(pin([table({ pendingToServe: 3 })])).toEqual({
      top: "nothing-needed",
      fill: "calm",
      icon: "floor-check",
      text: en["floor.nothing_needed"],
    });
    expect(pin([table({ party: due(4), signals: [held(2)] })])).toEqual({
      top: "held",
      fill: "calm",
      icon: "floor-held",
      text: en["floor.held"].replace("{n}", "2"),
    });
  });

  it("draws the fill the map draws, for every member order", () => {
    const members = [
      table({ id: "a", signals: [wait("overdue")] }),
      table({ id: "b", signals: [bill] }),
      table({ id: "c", ...free, nextReservation: { time: "22:00" } }),
    ];
    for (const order of [members, [...members].reverse()]) {
      expect(pin(order).fill).toBe(mapLook(order, now).fill);
      expect(pin(order)).toEqual({
        top: "overdue",
        fill: "bill",
        icon: "floor-timer",
        text: en["signal.wait_overdue"],
      });
    }
  });

  it("a free table is free, a booked free one reserved", () => {
    expect(pin([table(free)])).toEqual({
      top: "free",
      fill: "free",
      icon: null,
      text: en["floor.free"],
    });
    expect(pin([table({ ...free, nextReservation: { time: "20:30" } })])).toEqual({
      top: "reserved",
      fill: "reserved",
      icon: null,
      text: `${en["floor.reserved"]} 20:30`,
    });
  });

  it("a table with no state says nothing", () => {
    expect(pin([table({ ...free, state: "open-tab" })])).toEqual({
      top: undefined,
      fill: "plain",
      icon: null,
      text: "",
    });
  });

  it("a party is Nothing needed and a delivery seated, even when booked", () => {
    expect(pin([table({ nextReservation: { time: "20:30" } })])).toEqual({
      top: "nothing-needed",
      fill: "calm",
      icon: "floor-check",
      text: en["floor.nothing_needed"],
    });
    expect(pin([table({ ...free, state: "delivery-pending", pendingDeliveries: 2 })])).toEqual({
      top: "delivery",
      fill: "seated",
      icon: "floor-step",
      text: `2 ${en["floor.pending_delivery"]}`,
    });
  });

  it("a bill beats seated, and beats needs clearing", () => {
    expect(pin([table({ signals: [bill] })]).text).toBe(en["signal.bill_requested"]);
    expect(pin([table({ condition: "needs_clearing", signals: [bill] })])).toEqual({
      top: "bill",
      fill: "bill",
      icon: "floor-bill",
      text: en["signal.bill_requested"],
    });
  });

  it("collection takes the pin over a forgotten wait, while an overdue wait can still lead", () => {
    expect(pin([table({ readyToServe: 2 })])).toEqual({
      top: "ready",
      fill: "ready",
      icon: "floor-ready",
      text: readyText(2),
    });
    expect(pin([table({ readyToServe: 2, timingBand: "forgotten" })])).toEqual({
      top: "ready",
      fill: "danger",
      icon: "floor-ready",
      text: readyText(2),
    });
    expect(pin([table({ signals: [wait("forgotten")], readyToServe: 2 })]).text).toBe(readyText(2));
    expect(pin([table({ timingBand: "overdue" })])).toEqual({
      top: "overdue",
      fill: "calm",
      icon: "floor-timer",
      text: en["signal.wait_overdue"],
    });
  });

  it("a merge shows its most urgent member", () => {
    expect(pin([table({ id: "a", readyToServe: 2 }), table({ id: "b", ...free })]).fill).toBe(
      "ready",
    );
    expect(
      pin([table({ id: "a", signals: [bill] }), table({ id: "b", timingBand: "forgotten" })]),
    ).toEqual({
      top: "forgotten",
      fill: "danger",
      icon: "floor-timer",
      text: en["floor.forgotten"],
    });
  });

  it("says one ready dish in the singular", () => {
    expect(pin([table({ readyToServe: 1 })]).text).toBe(en["table.flash_ready_one"]);
    setLocale("es");
    expect(pin([table({ readyToServe: 1 })]).text).toBe(es["table.flash_ready_one"]);
    expect(pin([table({ readyToServe: 2 })]).text).toBe(
      es["table.flash_ready"].replace("{n}", "2"),
    );
  });

  it("says Nothing needed, not the dishes to serve, and the bill before them", () => {
    expect(pin([table({ readyToServe: 2, pendingToServe: 3 })]).text).toBe(readyText(2));
    expect(pin([table({ pendingToServe: 3 })]).text).toBe(en["floor.nothing_needed"]);
    expect(pin([table()]).text).toBe(en["floor.nothing_needed"]);
    expect(pin([table({ ...free, signals: [bill], pendingToServe: 3 })]).text).toBe(
      en["signal.bill_requested"],
    );
  });

  it("reads a merge's count from one member, never summed, in either order", () => {
    const freeTable = table({ id: "b", ...free });
    const sameParty = [
      table({ id: "c", readyToServe: 2, pendingToServe: 5 }),
      table({ id: "d", readyToServe: 2, pendingToServe: 5 }),
    ];
    expect(pin([freeTable, ...sameParty]).text).toBe(readyText(2));
    expect(pin([...sameParty, freeTable]).text).toBe(readyText(2));
    const fewer = table({ id: "e", readyToServe: 1 });
    expect(pin([fewer, ...sameParty]).text).toBe(readyText(2));
    expect(pin([...sameParty, fewer]).text).toBe(readyText(2));
    expect(pin([freeTable, table({ id: "f", pendingToServe: 5 })]).text).toBe(
      en["floor.nothing_needed"],
    );
  });

  it("a table that needs moving says Move's words over the next fill, and a bill beats it", () => {
    expect(pin([table({ ...free, today: moving })])).toEqual({
      top: "moving",
      fill: "free",
      icon: "floor-move",
      text: en["floor.needs_moving"],
    });
    expect(pin([table({ ...free, today: moving, nextReservation: { time: "20:30" } })])).toEqual({
      top: "moving",
      fill: "reserved",
      icon: "floor-move",
      text: en["floor.needs_moving"],
    });
    expect(pin([table({ ...free, condition: "needs_clearing", today: moving })])).toEqual({
      top: "clearing",
      fill: "plain",
      icon: "floor-clear",
      text: en["floor.needs_clearing"],
    });
    const billed = table({ id: "b", signals: [bill] });
    expect(pin([billed, table({ id: "a", ...free, today: moving })])).toEqual({
      top: "bill",
      fill: "bill",
      icon: "floor-bill",
      text: en["signal.bill_requested"],
    });
  });
});

describe("reminderClock", () => {
  it("changes at countdown minutes, at the due time and at elapsed minutes", () => {
    // Due 20 s past a wall-clock minute, so the countdown's minutes and the clock's change apart.
    const dueAt = now + 4 * 60_000 + 20_000;
    const tables = [
      table({
        id: "a",
        party: party({ reminder: { groupId: "g2", dueAt: new Date(dueAt).toISOString() } }),
      }),
      table({ id: "b", party: due(null) }),
      table({ id: "c", ...free }),
    ];
    const at = (ms: number) => reminderClock(tables, ms);
    const countdownMinute = dueAt - 60_000;
    expect(at(countdownMinute - 1)).not.toBe(at(countdownMinute));
    expect(at(now - 10_000)).toBe(at(now + 10_000));
    expect(at(dueAt - 1)).not.toBe(at(dueAt));
    expect(at(dueAt)).toBe(at(dueAt + 59_999));
    expect(at(dueAt + 59_999)).not.toBe(at(dueAt + 60_000));
    expect(reminderClock([table({ id: "c", ...free })], now)).toBe("");
  });
});

it("changes the order warning's clock on every elapsed minute", () => {
  const tables = [table({ signals: [noOrderWarning(inMinutes(0))] })];
  const at = (ms: number) => reminderClock(tables, now + ms);
  expect(at(0)).toBe(at(59_999));
  expect(at(59_999)).not.toBe(at(60_000));
  expect(at(299_999)).not.toBe(at(300_000));
  expect(at(300_000)).toBe(at(359_999));
  expect(at(359_999)).not.toBe(at(360_000));
});

describe("topTabKind", () => {
  const tabKindOf = (tables: TableState[]) =>
    topTabKind(new Set(tables.flatMap((tbl) => mapKinds(tbl, now))));
  const forgotten = table({ id: "f", timingBand: "forgotten" });
  const overdue = table({ id: "o", signals: [wait("overdue")] });
  const out = table({ id: "u", signals: [unavailable] });
  const fire = table({ id: "x", party: due(-1) });
  const billed = table({ id: "b", signals: [bill] });
  const ready = table({ id: "r", readyToServe: 2 });
  const step = table({ id: "s", signals: [takeOrder] });
  const delivery = table({ id: "d", ...free, state: "delivery-pending", pendingDeliveries: 2 });
  const notSent = table({ id: "n", party: party({ unsentDrafts: [unsent] }) });
  const correcting = table({ id: "k", signals: [toCorrect()] });
  const waiting = table({ id: "w", signals: [wait("warm")] });
  const clearing = table({ id: "c", ...free, condition: "needs_clearing" });
  const moving = table({ id: "m", ...free, today: today({ needsMoving: true }) });
  const heldTable = table({ id: "h", signals: [held(2)], party: due(10) });
  const calm = table({ id: "q" });
  const reserved = table({ id: "v", ...free, nextReservation: { time: "21:30" } });
  const freeTable = table({ id: "e", ...free });

  // Each kind, then every kind after it, so the first wins over all the rest in either order.
  const ranked = [
    ready,
    forgotten,
    overdue,
    out,
    fire,
    billed,
    step,
    delivery,
    notSent,
    correcting,
    waiting,
    clearing,
    moving,
  ];

  it("lists the kinds above Held, which a tab shows", () => {
    expect([...TAB_KINDS]).toEqual([
      "ready",
      "forgotten",
      "overdue",
      "unavailable",
      "fire",
      "calling",
      "allergy",
      "sat_down",
      "phone-order",
      "bill",
      "table-warning",
      "delivery",
      "not-sent",
      "to-correct",
      "waiting",
      "clearing",
      "moving",
    ]);
  });

  it.each(ranked.map((tbl, i) => [mapKinds(tbl, now)[0]!, i] as const))(
    "takes %s over every kind below it, across the zone's tables",
    (kind, i) => {
      const rest = [...ranked.slice(i + 1), heldTable, calm, reserved, freeTable];
      expect(tabKindOf([...rest, ranked[i]!])).toBe(kind);
      expect(tabKindOf([ranked[i]!, ...rest])).toBe(kind);
    },
  );

  it("is null for a zone whose best is held, calm, reserved or free, and for no tables", () => {
    expect(tabKindOf([heldTable, calm, reserved, freeTable])).toBeNull();
    expect(tabKindOf([freeTable])).toBeNull();
    expect(topTabKind(new Set())).toBeNull();
  });
});

describe("a bill to correct", () => {
  const seenBySam = (signals: TableSignal[], over: Partial<TableState> = {}): FloorTable => ({
    ...table({ signals, ...over }),
    floorPerson: "p-sam",
  });
  const look = (signals: TableSignal[], at = now) => mapLook([seenBySam(signals)], at);
  const invoice = toCorrect({ billId: "wo-3", document: "invoice" });
  const toIssue = toCorrect({ files: "new" });

  it.each<[string, TableSignal[], string?]>([
    ["Receipt to correct", [toCorrect()]],
    ["Invoice to correct", [invoice]],
    ["Receipt to correct", [toCorrect(), toCorrect({ billId: "wo-4" })]],
    ["To correct", [toCorrect(), invoice]],
    ["Invoice to issue", [toIssue], "To issue"],
    ["Invoice to issue", [toIssue, { ...invoice, files: "new" }], "To issue"],
    ["Invoice to correct", [{ ...invoice, files: "corrected" }]],
    ["To correct", [toIssue, invoice]],
  ])("draws solid amber saying %s", (text, signals, short = "To correct") => {
    expect(look(signals)).toMatchObject({
      fill: "warning",
      outline: null,
      pulse: null,
      cue: { icon: "floor-bill", text: short },
      description: `Seated, ${text}`,
    });
    expect(look(signals).job).toEqual({ text, compact: short });
  });

  it("names only the bills whose minute has passed, and tells the map when one does", () => {
    const signals = [toCorrect(), { ...invoice, reopenedAt: inMinutes(0) }];
    expect(look(signals, now + 59_999).job?.text).toBe("Receipt to correct");
    expect(look(signals, now + 60_000).job?.text).toBe("To correct");
    const clock = (at: number) => reminderClock([seenBySam(signals)], at);
    expect(clock(now)).toBe(clock(now + 59_999));
    expect(clock(now + 59_999)).not.toBe(clock(now + 60_000));
  });

  it("stays green while its food is ready", () => {
    expect(mapLook([seenBySam([toCorrect()], { readyToServe: 1 })], now)).toMatchObject({
      fill: "ready",
      top: "ready",
      kinds: ["ready", "to-correct"],
    });
  });
});
