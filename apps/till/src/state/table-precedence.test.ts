import { describe, expect, it } from "vitest";
import type { TableSignal } from "@waitron/shared";
import type { TableParty, TableState } from "../api/floor-api.js";
import { noOrderWarning, toCorrect } from "../../test/table-warning.js";
import {
  PRECEDENCE,
  byPrecedence,
  lateBand,
  tableStates,
  type TableStateKind,
} from "./table-precedence.js";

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

const free = { party: null, state: "free", condition: "free", hasOpenTab: false } as const;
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
  ],
};
const unsent = {
  billId: "wo-3",
  billNumber: 3,
  ownerId: "p-alex",
  ownerName: "Alex",
  lineCount: 1,
  savedAt: "2026-10-26T12:00:00.000Z",
};

describe("PRECEDENCE", () => {
  it("is collection first, then A757 §4 for the remaining states", () => {
    expect(PRECEDENCE).toEqual([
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
      "not-sent",
      "to-correct",
      "waiting",
      "clearing",
      "held",
      "nothing-needed",
      "reserved",
      "free",
    ]);
  });
});

describe("tableStates", () => {
  const alone: [string, Partial<TableState>, TableStateKind[]][] = [
    ["forgotten", { timingBand: "forgotten" }, ["forgotten"]],
    ["overdue", { timingBand: "overdue" }, ["overdue"]],
    [
      "unavailable",
      { signals: [{ kind: "held_unavailable", groupId: "g2", lineNames: ["Flan"] }] },
      ["unavailable"],
    ],
    ["fire", { party: party({ reminder: { groupId: "g2", dueAt: inMinutes(-1) } }) }, ["fire"]],
    ["bill", { signals: [{ kind: "bill_requested", requestedAt: inMinutes(-1) }] }, ["bill"]],
    ["ready", { signals: [ready] }, ["ready"]],
    ["table-warning", { signals: [noOrderWarning()] }, ["table-warning"]],
    ["not-sent", { party: party({ unsentDrafts: [unsent] }) }, ["not-sent"]],
    ["to-correct", { signals: [toCorrect()] }, ["to-correct"]],
    ["waiting", { timingBand: "warm" }, ["waiting"]],
    ["clearing", { party: null, state: "free", condition: "needs_clearing" }, ["clearing"]],
    ["held", { signals: [{ kind: "held", count: 2 }] }, ["held"]],
    ["nothing-needed", {}, ["nothing-needed"]],
    ["reserved", { ...free, nextReservation: { time: "21:00" } }, ["reserved", "free"]],
    ["free", free, ["free"]],
    ["no kind for a counter delivery", { ...free, state: "delivery-pending" }, []],
  ];

  it.each(alone)("puts a table in %s from its own fact alone", (_, over, kinds) => {
    expect(tableStates(table(over), now)).toEqual(kinds);
  });

  it("ready counts a ready signal or count, ignoring retired dispatch", () => {
    expect(tableStates(table({ signals: [ready] }), now)).toEqual(["ready"]);
    expect(tableStates(table({ readyToServe: 2 }), now)).toEqual(["ready"]);
    expect(tableStates(table({ enRoute: 1 }), now)).toEqual(["nothing-needed"]);
  });

  it("held is calm while it counts down and gives way to Time to fire when due", () => {
    const held: TableSignal[] = [{ kind: "held", count: 2 }];
    expect(
      tableStates(
        table({
          signals: held,
          party: party({ reminder: { groupId: "g2", dueAt: inMinutes(4) } }),
        }),
        now,
      ),
    ).toEqual(["held"]);
    expect(
      tableStates(
        table({
          signals: held,
          party: party({ reminder: { groupId: "g2", dueAt: inMinutes(0) } }),
        }),
        now,
      ),
    ).toEqual(["fire"]);
  });

  it("a reminder with no time, or none, is not due", () => {
    expect(
      tableStates(table({ party: party({ reminder: { groupId: "g2", dueAt: null } }) }), now),
    ).toEqual(["nothing-needed"]);
    expect(tableStates(table({ party: party({ reminder: null }) }), now)).toEqual([
      "nothing-needed",
    ]);
  });

  it("lists every active job with collection first", () => {
    const busy = table({
      timingBand: "forgotten",
      nextReservation: { time: "21:00" },
      party: party({
        reminder: { groupId: "g2", dueAt: inMinutes(-2) },
        unsentDrafts: [unsent],
      }),
      signals: [
        noOrderWarning(),
        { kind: "held", count: 2 },
        ready,
        { kind: "bill_requested", requestedAt: inMinutes(-1) },
        { kind: "held_unavailable", groupId: "g2", lineNames: ["Flan"] },
      ],
    });
    expect(tableStates(busy, now)).toEqual([
      "ready",
      "forgotten",
      "unavailable",
      "fire",
      "bill",
      "table-warning",
      "not-sent",
      "reserved",
    ]);
    expect(tableStates(busy, now)[0]).toBe("ready");
  });

  it("puts collection before a bill request and the order warning", () => {
    const t4 = table({
      signals: [ready, { kind: "bill_requested", requestedAt: inMinutes(-1) }, noOrderWarning()],
    });
    expect(tableStates(t4, now)).toEqual(["ready", "bill", "table-warning"]);
    expect(tableStates(t4, now)[0]).toBe("ready");
  });

  it("is empty for a table in no state", () => {
    expect(tableStates(table({ ...free, state: "delivery-pending" }), now)).toEqual([]);
  });
});

describe("lateBand", () => {
  it("reads the worse of the two waiting reckonings", () => {
    expect(
      lateBand(table({ timingBand: "fresh", signals: [{ kind: "long_wait", band: "overdue" }] })),
    ).toBe("overdue");
    expect(
      lateBand(table({ timingBand: "forgotten", signals: [{ kind: "long_wait", band: "warm" }] })),
    ).toBe("forgotten");
    expect(lateBand(table())).toBe("fresh");
    expect(tableStates(table({ signals: [{ kind: "long_wait", band: "overdue" }] }), now)).toEqual([
      "overdue",
    ]);
  });
});

describe("byPrecedence", () => {
  it("keeps the order of equal kinds and puts undefined last", () => {
    const items: [string, TableStateKind | undefined][] = [
      ["n to serve", undefined],
      ["reserved", "reserved"],
      ["bar ready", "ready"],
      ["other", undefined],
      ["forgotten", "forgotten"],
      ["kitchen ready", "ready"],
    ];
    expect(byPrecedence(items, ([, kind]) => kind).map(([name]) => name)).toEqual([
      "bar ready",
      "kitchen ready",
      "forgotten",
      "reserved",
      "n to serve",
      "other",
    ]);
    expect(items[0]?.[0]).toBe("n to serve");
  });
});

it("waits a minute only for another person's order and shows the first unattended bill", () => {
  const recent = { ...unsent, savedAt: inMinutes(0) };
  const earlier = { ...unsent, billId: "wo-2", savedAt: inMinutes(-2) };
  const state = (person: string, drafts = [recent], own?: boolean) => {
    const visit = party({ unsentDrafts: drafts });
    return { ...table({ party: visit }), floorPerson: person, ownUnsent: own };
  };
  expect(tableStates(state("p-sam"), now + 59_000)).toEqual(["nothing-needed"]);
  expect(tableStates(state("p-sam"), now + 61_000)).toEqual(["not-sent"]);
  expect(tableStates(state("p-alex"), now)).toEqual(["not-sent"]);
  expect(tableStates(state("p-sam", [recent, earlier]), now)).toEqual(["not-sent"]);
  expect(tableStates(state("p-sam", [recent], true), now)).toEqual(["not-sent"]);
  expect(tableStates(state("p-alex", [recent], false), now)).toEqual(["nothing-needed"]);
});

it("ranks a receipt to correct below Not sent and above Food on its way", () => {
  const busy = table({
    timingBand: "warm",
    party: party({ unsentDrafts: [unsent] }),
    signals: [toCorrect()],
  });
  expect(tableStates(busy, now)).toEqual(["not-sent", "to-correct", "waiting"]);
});

it("shows a reopened bill at once to whoever reopened it, and a minute later to anyone else", () => {
  const recent = toCorrect({ reopenedAt: inMinutes(0) });
  const state = (person: string, signals: TableSignal[] = [recent]) => ({
    ...table({ signals }),
    floorPerson: person,
  });
  expect(tableStates(table({ signals: [recent] }), now)).toEqual(["to-correct"]);
  expect(tableStates(state("p-alex"), now)).toEqual(["to-correct"]);
  expect(tableStates(state("p-sam"), now + 59_999)).toEqual(["nothing-needed"]);
  expect(tableStates(state("p-sam"), now + 60_000)).toEqual(["to-correct"]);
  const own = toCorrect({ billId: "wo-3", reopenedBy: "p-sam", reopenedAt: inMinutes(0) });
  expect(tableStates(state("p-sam", [recent, own]), now)).toEqual(["to-correct"]);
});

it("shows a bill the box reopened by itself to everyone a minute later", () => {
  const signals = [toCorrect({ reopenedBy: null, reopenedAt: inMinutes(0) })];
  for (const floorPerson of ["p-alex", "p-sam"]) {
    const seen = { ...table({ signals }), floorPerson };
    expect(tableStates(seen, now + 59_999)).toEqual(["nothing-needed"]);
    expect(tableStates(seen, now + 60_000)).toEqual(["to-correct"]);
  }
});
