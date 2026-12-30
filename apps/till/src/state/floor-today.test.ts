import { afterEach, describe, expect, it } from "vitest";
import { freeSide, touchingPlace } from "@waitron/shared";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import type {
  FloorZone,
  TableParty,
  TableState,
  TableToday,
  TodayPlacement,
} from "../api/floor-api.js";
import {
  carryRevisions,
  dropAction,
  dropSeatingRefusal,
  groupName,
  groupSplitOf,
  joinSeatHeading,
  normalGroupName,
  onTodaysPlan,
  pendingPlaces,
  seatsAtFreeTable,
  seatsGuests,
  sheetActions,
  shownName,
  spareSpot,
  tablesTitle,
  backGroupRefusal,
  detailsHeading,
  tableSentence,
  sparesOf,
  takenOffOf,
  joinMembersById,
  nextFloorMoment,
  tightName,
} from "./floor-today.js";

function place(x: number, y: number, over: Partial<TodayPlacement> = {}): TodayPlacement {
  return { x, y, width: 4, height: 4, shape: "rect", rotation: 0, ...over };
}

function today(over: Partial<TableToday> = {}): TableToday {
  return {
    placement: place(0, 0),
    seats: 4,
    fixed: false,
    takenOff: false,
    joinId: null,
    joinSeats: null,
    zoneRevision: 0,
    ...over,
  };
}

function party(id: string, tableIds: string[]): TableParty {
  return {
    kitchenNote: { scope: { partyId: id }, note: null, revision: 0, ownerRevision: 1 },
    id,
    revision: 1,
    guestCount: 2,
    state: "open",
    name: null,
    displayName: tableIds.join("+"),
    openingBillId: null,
    outstanding: "0.00",
    billCount: 1,
    tableIds,
    unsentDrafts: [],
    reminder: null,
  };
}

function table(id: string, label: string, over: Partial<TableState> = {}): TableState {
  return {
    id,
    label,
    zoneId: "z1",
    state: "free",
    condition: "free",
    hasOpenTab: false,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: today(),
    signals: [],
    party: null,
    shortName: over.label ?? label,
    ...over,
  };
}

const seatedBy = (p: TableParty): Partial<TableState> => ({
  state: "open-tab",
  condition: "held",
  party: p,
});

const startLocale = currentLocale();
afterEach(() => setLocale(startLocale));

describe("carryRevisions", () => {
  const answeredAt = nextFloorMoment();
  const earlier = new Map([["z1", { revision: 9, answeredAt }]]);

  it("keeps a room an answer does not name, and adds the one it does", () => {
    const carried = carryRevisions(earlier, { z2: 4 });
    expect(carried.get("z1")).toEqual({ revision: 9, answeredAt });
    expect(carried.get("z2")?.revision).toBe(4);
    expect(carried.get("z2")?.answeredAt).toBeGreaterThan(answeredAt);
  });

  it("replaces a room an answer names, as of now", () => {
    const carried = carryRevisions(earlier, { z1: 12 });
    expect(carried.get("z1")?.revision).toBe(12);
    expect(carried.get("z1")?.answeredAt).toBeGreaterThan(answeredAt);
  });

  it("keeps every room when an answer names none", () => {
    expect([...carryRevisions(earlier, undefined)]).toEqual([...earlier]);
  });
});

describe("dropAction", () => {
  const a = table("a", "4", { today: today({ placement: place(0, 0) }) });
  const b = table("b", "5", { today: today({ placement: place(20, 0) }) });

  it("a movable table dropped on empty space moves there", () => {
    expect(dropAction([a, b], { tableId: "b", x: 30, y: 7, targetId: null })).toEqual({
      kind: "move",
      tableId: "b",
      x: 30,
      y: 7,
    });
  });

  it("a fixed table dropped on empty space says it is fixed", () => {
    const fixed = table("f", "9", { today: today({ fixed: true }) });
    expect(dropAction([fixed], { tableId: "f", x: 30, y: 7, targetId: null })).toEqual({
      kind: "say",
      message: "That table is fixed in place",
    });
    setLocale("es");
    expect(dropAction([fixed], { tableId: "f", x: 30, y: 7, targetId: null })).toEqual({
      kind: "say",
      message: "Esa mesa está fija",
    });
  });

  it("two free movable tables merge, against the side nearest the drop", () => {
    expect(dropAction([a, b], { tableId: "b", x: 4, y: 0, targetId: "a" })).toEqual({
      kind: "merge",
      tableId: "b",
      targetId: "a",
      side: "right",
      heading: "4 and 5",
    });
    expect(dropAction([a, b], { tableId: "b", x: 0, y: 3, targetId: "a" })).toMatchObject({
      side: "bottom",
    });
  });

  it("a table dropped on a merge goes against the member nearest the drop, named after all three", () => {
    const m1 = table("m1", "1", { today: today({ joinId: "j", seats: 2, joinSeats: 10 }) });
    const m2 = table("m2", "2", {
      today: today({ joinId: "j", seats: 3, placement: place(4, 0) }),
    });
    const loose = table("l", "3", { today: today({ seats: null, placement: place(20, 0) }) });
    expect(dropAction([m1, m2, loose], { tableId: "l", x: 8, y: 0, targetId: "m1" })).toEqual({
      kind: "merge",
      tableId: "l",
      targetId: "m2",
      side: "right",
      heading: "1, 2 and 3",
    });
  });

  it("a seated table dropped on a free one extends the party and merges", () => {
    const p = party("P", ["b"]);
    const seated = table("b", "5", { ...seatedBy(p), today: today({ placement: place(20, 0) }) });
    expect(dropAction([a, seated], { tableId: "b", x: -4, y: 0, targetId: "a" })).toEqual({
      kind: "join",
      party: p,
      tableId: "a",
      other: null,
      merge: { moving: "b", target: "a", side: "left" },
      heading: "4 and 5",
    });
  });

  it("a free table dropped on a seated one joins that party", () => {
    const q = party("Q", ["a"]);
    const seated = table("a", "4", { ...seatedBy(q), today: today({ placement: place(0, 0) }) });
    expect(dropAction([seated, b], { tableId: "b", x: 4, y: 0, targetId: "a" })).toEqual({
      kind: "join",
      party: q,
      tableId: "b",
      other: null,
      merge: { moving: "b", target: "a", side: "right" },
      heading: "4 and 5",
    });
  });

  it("two seated tables join into the target's party", () => {
    const p = party("P", ["b"]);
    const q = party("Q", ["a"]);
    const atA = table("a", "4", { ...seatedBy(q), today: today({ placement: place(0, 0) }) });
    const atB = table("b", "5", { ...seatedBy(p), today: today({ placement: place(20, 0) }) });
    expect(dropAction([atA, atB], { tableId: "b", x: 4, y: 0, targetId: "a" })).toEqual({
      kind: "join",
      party: q,
      tableId: "b",
      other: p,
      merge: { moving: "b", target: "a", side: "right" },
      heading: "4 and 5",
    });
  });

  it("a table dropped on a merge goes against its nearest member", () => {
    const m1 = table("m1", "1", { today: today({ joinId: "j" }) });
    const m2 = table("m2", "2", { today: today({ joinId: "j", placement: place(4, 0) }) });
    const q = party("Q", ["m1", "m2"]);
    const loose = table("l", "3", { today: today({ placement: place(20, 0) }) });
    expect(dropAction([m1, m2, loose], { tableId: "l", x: 8, y: 0, targetId: "m1" })).toMatchObject(
      { kind: "merge", targetId: "m2" },
    );
    expect(
      dropAction([m1, m2, loose], { tableId: "l", x: -4, y: 0, targetId: "m2" }),
    ).toMatchObject({ kind: "merge", targetId: "m1", side: "left" });
    const held = [m1, m2].map((m) => ({ ...m, ...seatedBy(q) }));
    expect(
      dropAction([...held, loose], { tableId: "l", x: 8, y: 0, targetId: "m1" }),
    ).toMatchObject({
      kind: "join",
      party: q,
      tableId: "l",
      merge: { moving: "l", target: "m2", side: "right" },
    });
  });

  it("uses the nearest moving member to join and preview both moving tables", () => {
    const m1 = table("m1", "1", {
      today: today({ joinId: "j", joinName: "Long table", placement: place(0, 10) }),
    });
    const m2 = table("m2", "2", {
      today: today({
        joinId: "j",
        joinName: "Long table",
        placement: place(4, 10, { rotation: 90 }),
      }),
    });
    const loose = table("l", "3", { today: today({ placement: place(20, 10) }) });
    const tables = [m1, m2, loose];
    const action = dropAction(tables, { tableId: "m1", x: 14, y: 10, targetId: "l" });
    expect(action).toEqual({
      kind: "merge",
      tableId: "m2",
      targetId: "l",
      side: "left",
      heading: "Long table",
    });
    expect([...pendingPlaces(tables, action)]).toEqual([
      ["m1", place(12, 10)],
      ["m2", place(16, 10, { rotation: 90 })],
    ]);
  });

  it("adds every member to a seat join when a member is fixed", () => {
    const m1 = table("m1", "1", { today: today({ joinId: "j" }) });
    const m2 = table("m2", "2", {
      today: today({ joinId: "j", placement: place(4, 0), fixed: true }),
    });
    const loose = table("l", "3", { today: today({ placement: place(20, 0) }) });
    expect(dropAction([m1, m2, loose], { tableId: "m1", x: 14, y: 0, targetId: "l" })).toEqual({
      kind: "seat",
      tableId: "m1",
      withTableIds: ["m2", "l"],
      heading: "1, 2 and 3",
    });
  });

  it("a merge dropped on empty space moves", () => {
    const m1 = table("m1", "1", { today: today({ joinId: "j" }) });
    const m2 = table("m2", "2", { today: today({ joinId: "j", placement: place(4, 0) }) });
    expect(dropAction([m1, m2], { tableId: "m1", x: 4, y: 2, targetId: null })).toEqual({
      kind: "move",
      tableId: "m1",
      x: 4,
      y: 2,
    });
  });

  it("two free tables, one fixed, seat one party at both", () => {
    const f1 = table("f1", "Bar 1", { today: today({ placement: place(0, 0) }) });
    const f2 = table("f2", "Bar 2", {
      today: today({ fixed: true, seats: 1, placement: place(4, 0) }),
    });
    expect(dropAction([f1, f2], { tableId: "f1", x: 4, y: 0, targetId: "f2" })).toEqual({
      kind: "seat",
      tableId: "f1",
      withTableIds: ["f2"],
      heading: "Bar\u00a01 and Bar\u00a02",
    });
    const f3 = table("f1", "Bar 1", { today: today({ fixed: true }) });
    expect(dropAction([f3, f2], { tableId: "f1", x: 4, y: 0, targetId: "f2" })).toMatchObject({
      kind: "seat",
      tableId: "f1",
      withTableIds: ["f2"],
    });
  });

  it("a fixed table and a seated one join without a merge", () => {
    const q = party("Q", ["f2"]);
    const f1 = table("f1", "Bar 1", { today: today({ placement: place(0, 0) }) });
    const f2 = table("f2", "Bar 2", {
      ...seatedBy(q),
      today: today({ fixed: true, placement: place(4, 0) }),
    });
    expect(dropAction([f1, f2], { tableId: "f1", x: 4, y: 0, targetId: "f2" })).toEqual({
      kind: "join",
      party: q,
      tableId: "f1",
      other: null,
      merge: null,
      heading: "Bar 1 and Bar 2",
    });
  });

  it("a drop on the same party's other table does nothing", () => {
    const p = party("P", ["a", "b"]);
    const atA = table("a", "4", { ...seatedBy(p), today: today({ placement: place(0, 0) }) });
    const atB = table("b", "5", { ...seatedBy(p), today: today({ placement: place(20, 0) }) });
    expect(dropAction([atA, atB], { tableId: "b", x: 4, y: 0, targetId: "a" })).toEqual({
      kind: "none",
    });
  });

  it("a drop on its own merge, or of a table no longer read, does nothing", () => {
    const m1 = table("m1", "1", { today: today({ joinId: "j" }) });
    const m2 = table("m2", "2", { today: today({ joinId: "j", placement: place(4, 0) }) });
    expect(dropAction([m1, m2], { tableId: "m1", x: 1, y: 0, targetId: "m2" })).toEqual({
      kind: "none",
    });
    expect(dropAction([m1, m2], { tableId: "gone", x: 1, y: 0, targetId: null })).toEqual({
      kind: "none",
    });
    expect(dropAction([m1, m2], { tableId: "m1", x: 1, y: 0, targetId: "gone" })).toEqual({
      kind: "none",
    });
    const unplanned = table("u", "6", { today: null });
    const spare = table("s", "7", { today: today({ placement: null }) });
    for (const target of [unplanned, spare]) {
      expect(
        dropAction([m1, m2, target], { tableId: "m1", x: 1, y: 0, targetId: target.id }),
      ).toEqual({ kind: "none" });
    }
  });
});

describe("seatsGuests", () => {
  const zone = (serviceMode: FloorZone["serviceMode"]): FloorZone => ({
    id: "z1",
    name: "Bar",
    active: true,
    closesAt: null,
    closed: false,
    hasPlan: true,
    layoutSetName: null,
    layoutDue: null,
    serviceMode,
  });

  it("seats guests only in a table-service zone, or one the till has not read", () => {
    expect(seatsGuests(undefined)).toBe(true);
    expect(seatsGuests(zone("table_tab"))).toBe(true);
    expect(seatsGuests(zone("prepay"))).toBe(false);
    expect(seatsGuests(zone("ticket_then_pay"))).toBe(false);
    expect(seatsGuests(zone(null))).toBe(false);
  });
});

describe("seatsAtFreeTable", () => {
  const someone = { id: "p" } as TableParty;
  const join = (other: TableParty | null) =>
    ({ kind: "join", party: someone, tableId: "t", other, merge: null, heading: "h" }) as const;

  it("is true for seating two free tables and for joining a party onto a free one", () => {
    expect(
      seatsAtFreeTable({ kind: "seat", tableId: "t", withTableIds: ["u"], heading: "h" }),
    ).toBe(true);
    expect(seatsAtFreeTable(join(null))).toBe(true);
  });

  it("is false for every action that seats no one at a free table", () => {
    expect(seatsAtFreeTable(join(someone))).toBe(false);
    expect(
      seatsAtFreeTable({ kind: "merge", tableId: "t", targetId: "u", side: "left", heading: "h" }),
    ).toBe(false);
    expect(seatsAtFreeTable({ kind: "move", tableId: "t", x: 1, y: 2 })).toBe(false);
    expect(seatsAtFreeTable({ kind: "say", message: "no" })).toBe(false);
    expect(seatsAtFreeTable({ kind: "none" })).toBe(false);
  });
});

describe("drop seating", () => {
  it("keeps Join off an occupied table until cleared", () => {
    const held = table("b", "2", { ...seatedBy(party("p", ["b"])), today: today() });
    expect(sheetActions(held)).toContain("join-with");
    expect(
      sheetActions({
        ...held,
        signals: [{ kind: "needs_clearing", since: "2026-12-29T12:00:00Z" }],
      }),
    ).not.toContain("join-with");
  });

  const clearing = table("b", "2", { condition: "needs_clearing" });
  const moving = table("b", "2", { today: today({ needsMoving: true }) });
  const fixed = table("a", "1", { today: today({ fixed: true }) });
  const clearFirst = "That table needs clearing";
  const moveFirst = "2 needs moving.";

  it.each([
    { blocked: clearing, reason: clearFirst, needs: "clearing" },
    { blocked: moving, reason: moveFirst, needs: "moving" },
  ])("refuses an added table needing $needs", ({ blocked, reason }) => {
    const tables = [fixed, blocked];
    const drop = dropAction(tables, { tableId: "a", targetId: "b", x: 6, y: 0 });
    expect(dropSeatingRefusal(drop, tables)).toBe(reason);
  });

  it("checks a blocked member of the group even when the drop is on a ready member", () => {
    const first = table("b", "2", { today: today({ joinId: "g" }) });
    const blocked = table("c", "3", {
      condition: "needs_clearing",
      today: today({ joinId: "g", placement: place(4, 0) }),
    });
    const tables = [fixed, first, blocked];
    const drop = dropAction(tables, { tableId: "a", targetId: "b", x: 6, y: 0 });
    expect(dropSeatingRefusal(drop, tables)).toBe(clearFirst);
  });

  it.each([
    { tableId: "a", targetId: "b" },
    { tableId: "b", targetId: "a" },
  ])("checks the free table when $tableId is dropped on $targetId", ({ tableId, targetId }) => {
    const tables = [table("a", "1", seatedBy(party("p", ["a"]))), moving];
    const drop = dropAction(tables, { tableId, targetId, x: 6, y: 0 });
    expect(dropSeatingRefusal(drop, tables)).toBe(moveFirst);
  });
});

describe("pendingPlaces", () => {
  it("keeps a moved merge's members together until the next read", () => {
    const m1 = table("m1", "1", { today: today({ joinId: "j", placement: place(10, 10) }) });
    const m2 = table("m2", "2", { today: today({ joinId: "j", placement: place(14, 10) }) });
    const other = table("o", "3", { today: today({ placement: place(30, 30) }) });
    const zone = [m1, m2, other];
    expect(
      pendingPlaces(zone, dropAction(zone, { tableId: "m1", x: 14, y: 12, targetId: null })),
    ).toEqual(
      new Map([
        ["m1", place(14, 12)],
        ["m2", place(18, 12)],
      ]),
    );
  });

  it("previews a group on a clear side away from other tables in the room", () => {
    const a = table("a", "1", { today: today({ joinId: "both", placement: place(10, 10) }) });
    const b = table("b", "2", { today: today({ joinId: "both", placement: place(10, 14) }) });
    const c = table("c", "3", { today: today({ placement: place(40, 20) }) });
    const d = table("d", "4", { today: today({ placement: place(44, 24) }) });
    const tables = [a, b, c, d];
    const action = dropAction(tables, { tableId: "a", x: 43, y: 20, targetId: "c" });
    expect([...pendingPlaces(tables, action)]).toEqual([
      ["a", place(40, 24)],
      ["b", place(40, 28)],
    ]);
  });

  it("previews the rounded contact with a turned target", () => {
    const a = table("a", "1", { today: today({ joinId: "both", placement: place(0, 0) }) });
    const b = table("b", "2", { today: today({ joinId: "both", placement: place(0, 4) }) });
    const c = table("c", "3", { today: today({ placement: place(20, 20, { rotation: 45 }) }) });
    const drop = dropAction([a, b, c], { tableId: "a", x: 23, y: 23, targetId: "c" });
    expect([...pendingPlaces([a, b, c], drop)]).toEqual([
      ["a", place(23, 23)],
      ["b", place(23, 27)],
    ]);
  });

  it("holds a moved merge inside the grid, as the server does", () => {
    const m1 = table("m1", "1", { today: today({ joinId: "j", placement: place(990, 3) }) });
    const m2 = table("m2", "2", { today: today({ joinId: "j", placement: place(994, 3) }) });
    expect(pendingPlaces([m1, m2], { kind: "move", tableId: "m1", x: 999, y: 0 })).toEqual(
      new Map([
        ["m1", place(995, 0)],
        ["m2", place(999, 0)],
      ]),
    );
  });

  it("puts a merged or joined table against its target", () => {
    const a = table("a", "4", { today: today({ placement: place(10, 10, { rotation: 90 }) }) });
    const b = table("b", "5", { today: today({ placement: place(30, 0, { width: 2 }) }) });
    const turned = place(14, 10, { width: 2, rotation: 90 });
    expect(
      pendingPlaces([a, b], {
        kind: "merge",
        tableId: "b",
        targetId: "a",
        side: "right",
        heading: "4+5",
      }),
    ).toEqual(new Map([["b", { ...turned, x: 11, y: 13 }]]));
    expect(
      pendingPlaces([a, b], {
        kind: "join",
        party: party("P", ["b"]),
        tableId: "a",
        other: null,
        merge: { moving: "b", target: "a", side: "right" },
        heading: "4+5",
      }),
    ).toEqual(new Map([["b", { ...turned, x: 11, y: 13 }]]));
  });

  it("puts a table joining a merge on a side no member stands on, as the server places it", () => {
    const a = table("a", "1", { today: today({ joinId: "j", placement: place(100, 100) }) });
    const b = table("b", "2", { today: today({ joinId: "j", placement: place(104, 100) }) });
    const c = table("c", "3", { today: today({ placement: place(200, 100) }) });
    const zone = [a, b, c];
    const action = dropAction(zone, { tableId: "c", x: 101, y: 100, targetId: "a" });
    expect(action).toMatchObject({ kind: "merge", targetId: "a", side: "right" });

    const drawn = pendingPlaces(zone, action).get("c");

    const members = [a, b].map((each) => each.today!.placement!);
    const side = freeSide(members[0]!, c.today!.placement!, members, "right");
    expect(side).toBe("top");
    expect(drawn).toEqual({ ...place(100, 96), ...touchingPlace(members[0]!, place(0, 0), side) });
  });

  it("draws nothing new for a drop that moves nothing", () => {
    const a = table("a", "4");
    const none = new Map();
    expect(pendingPlaces([a], { kind: "none" })).toEqual(none);
    expect(pendingPlaces([a], { kind: "say", message: "x" })).toEqual(none);
    expect(
      pendingPlaces([a], { kind: "seat", tableId: "a", withTableIds: [], heading: "4" }),
    ).toEqual(none);
    expect(
      pendingPlaces([a], {
        kind: "join",
        party: party("P", ["a"]),
        tableId: "a",
        other: null,
        merge: null,
        heading: "4",
      }),
    ).toEqual(none);
    expect(pendingPlaces([a], { kind: "move", tableId: "gone", x: 1, y: 1 })).toEqual(none);
  });
});

describe("spares and taken-off tables", () => {
  it("lists movable spares and taken-off tables", () => {
    const placed = table("p", "1");
    const spare = table("s", "2", { today: today({ placement: null }) });
    const fixedSpare = table("fs", "3", { today: today({ placement: null, fixed: true }) });
    const off = table("off", "4", { today: today({ placement: null, takenOff: true }) });
    const unplanned = table("u", "5", { today: null });
    const zone = [placed, spare, fixedSpare, off, unplanned];
    expect(sparesOf(zone)).toEqual([spare]);
    expect(takenOffOf(zone)).toEqual([off]);
  });

  it("offers every unplaced real table as a spare", () => {
    const part = (id: string, label: string) =>
      table(id, label, { today: today({ placement: null }) });
    const long = table("long", "Long table");
    const stool = table("stool-2", "Stool 2", { today: today({ placement: null }) });
    const zone = [
      part("c3", "Counter 3"),
      part("c4", "Counter 4"),
      part("c5", "Counter 5"),
      long,
      stool,
    ];
    expect(sparesOf(zone).map((each) => each.id)).toEqual(["c3", "c4", "c5", "stool-2"]);
  });

  it("puts a spare in the middle of the zone's crop", () => {
    const square = { width: 8, height: 8 };
    const left = table("l", "1", { today: today({ placement: place(0, 0, square) }) });
    const right = table("r", "2", { today: today({ placement: place(20, 0, square) }) });
    const off = table("off", "3", {
      today: today({ placement: place(500, 500, square), takenOff: true }),
    });
    expect(spareSpot([left, right, off])).toEqual({ x: 10, y: 0 });
    expect(spareSpot([table("s", "4", { today: today({ placement: null }) })])).toEqual({
      x: 0,
      y: 0,
    });
  });
});

describe("Split tables… on a group", () => {
  const long = table("long", "Long table", {
    today: today({
      placement: null,
      seats: 10,
    }),
  });
  const inGroup = (id: string, label: string, over: Partial<TableState> = {}) =>
    table(id, label, {
      ...over,
      today: today({ placement: place(40, 0), joinId: "g", ...over.today }),
    });
  const bar = table("bar", "Bar", { today: today({ placement: place(38, 0), joinId: "g" }) });
  const c3 = inGroup("c3", "Counter 3");
  const c4 = inGroup("c4", "Counter 4");
  const c5 = inGroup("c5", "Counter 5");
  const zone = [c5, long, c3, bar, c4];

  it("offers Split tables… on any table in a group, and never the old Split", () => {
    expect(sheetActions(bar)).toContain("split-off");
    expect(sheetActions(c4)).toContain("split-off");
    expect(sheetActions(bar)).not.toContain("split");
    const one = table("a", "1", { today: today({ joinId: "m" }) });
    expect(sheetActions(one)).toContain("split-off");
  });

  it("lists the group's tables in number order and names the group after them", () => {
    const split = groupSplitOf(c4, zone)!;
    expect(split.members.map((each) => each.label)).toEqual([
      "Bar",
      "Counter 3",
      "Counter 4",
      "Counter 5",
    ]);
    expect(split.name).toBe("Bar, Counter 3, Counter 4 and Counter 5");
    expect(groupSplitOf(table("t", "1"), zone)).toBeNull();
  });

  describe("where the guests go", () => {
    const seatedAt = (...ids: string[]) => {
      const p = party("p", ids);
      return zone.map((each) =>
        ids.includes(each.id) ? { ...each, ...seatedBy(p), today: each.today } : each,
      );
    };

    it("names the tables a party keeps when a table it holds is ticked", () => {
      const seated = seatedAt("bar", "c3", "c4");
      const moves = groupSplitOf(bar, seated)!.guestsMoveTo;
      expect(moves(["bar"])).toEqual(["Counter 3 and Counter 4"]);
      expect(moves(["c3", "c5"])).toEqual(["Bar and Counter 4"]);
    });

    it("names nothing when no ticked table holds a party, or the party would keep none", () => {
      const moves = groupSplitOf(bar, seatedAt("bar", "c3"))!.guestsMoveTo;
      expect(moves(["c4", "c5"])).toEqual([]);
      expect(moves(["bar", "c3"])).toEqual([]);
      expect(groupSplitOf(bar, zone)!.guestsMoveTo(["bar"])).toEqual([]);
    });

    it("says a ticked set strands guests when it holds every table one party holds", () => {
      const alone = groupSplitOf(bar, seatedAt("bar"))!.strandsGuests;
      expect(alone(["bar"])).toBe(true);
      expect(alone(["bar", "c3"])).toBe(true);
      expect(alone(["c3", "c4"])).toBe(false);
      const two = groupSplitOf(bar, seatedAt("bar", "c3"))!.strandsGuests;
      expect(two(["bar"])).toBe(false);
      expect(two(["bar", "c3"])).toBe(true);
      expect(groupSplitOf(bar, zone)!.strandsGuests(["bar"])).toBe(false);
    });

    it("strands no party that keeps a table off this zone's tables", () => {
      const p = party("p", ["bar", "elsewhere"]);
      const seated = zone.map((each) => (each.id === "bar" ? { ...each, ...seatedBy(p) } : each));
      expect(groupSplitOf(bar, seated)!.strandsGuests(["bar"])).toBe(false);
    });

    it("names nothing for a party that keeps a table off this zone's tables", () => {
      const p = party("p", ["bar", "elsewhere"]);
      const seated = zone.map((each) => (each.id === "bar" ? { ...each, ...seatedBy(p) } : each));
      expect(groupSplitOf(bar, seated)!.guestsMoveTo(["bar"])).toEqual([]);
    });
  });
});

describe("today's names", () => {
  const bar = table("bar", "Bar", { today: today({ joinId: "j" }) });
  const c4 = table("c4", "Counter 4", { today: today({ joinId: "j" }) });
  const window4 = table("c4", "Counter 4", { today: today({ joinId: "j", name: "Window" }) });
  const named = (each: TableState): TableState => ({
    ...each,
    today: { ...each.today!, joinName: "Morgan birthday" },
  });

  it("shows a table's own name for today, else its saved label", () => {
    expect(shownName(window4)).toBe("Window");
    expect(shownName(c4)).toBe("Counter 4");
    expect(shownName(table("c4", "Counter 4", { today: today({ name: null }) }))).toBe("Counter 4");
    expect(shownName(table("c4", "Counter 4", { today: null }))).toBe("Counter 4");
  });

  it("names several tables as a list of their own names in the till's language, never adding a word", () => {
    expect(tablesTitle(["4"])).toBe("4");
    expect(tablesTitle(["B1"])).toBe("B1");
    expect(tablesTitle(["3", "4"])).toBe("3 and 4");
    expect(tablesTitle(["3", "4", "7"])).toBe("3, 4 and 7");
    expect(tablesTitle(["3", "B1"])).toBe("3 and B1");
    expect(tablesTitle(["3", "12A", "Terrace 4"])).toBe("3, 12A and Terrace 4");
    expect(tablesTitle(["Morgan birthday", "5"])).toBe("Morgan birthday and 5");
    setLocale("es");
    expect(tablesTitle(["4"])).toBe("4");
    expect(tablesTitle(["3", "4"])).toBe("3 y 4");
    expect(tablesTitle(["3", "4", "B1"])).toBe("3, 4 y B1");
  });

  it("names Join's seats window by every table of both sides, a named group once", () => {
    const t3 = table("t3", "3", { today: null });
    const t4 = table("t4", "4", { today: null });
    const j5 = table("t5", "5", { today: today({ joinId: "g" }) });
    const j6 = table("t6", "6", { today: today({ joinId: "g" }) });
    const both = [t3, t4, j5, j6];
    expect(joinSeatHeading(both, "t4", "t3", "fallback")).toBe("Join 3 and 4");
    expect(joinSeatHeading(both, "t3", "t6", "fallback")).toBe("Join 3, 5 and 6");
    const party = [t3, named(j5), named(j6)];
    expect(joinSeatHeading(party, "t5", "t3", "fallback")).toBe("Join 3 and Morgan birthday");
    expect(joinSeatHeading(both, "t3", "gone", "12A")).toBe(
      fill(t("floor.seats_title"), { table: "12A" }),
    );
    setLocale("es");
    expect(joinSeatHeading(both, "t4", "t3", "fallback")).toBe(
      fill(t("floor.join_seats_title"), { tables: "3 y 4" }),
    );
  });

  it("names a group by its own name, else its tables' shown names in number order", () => {
    expect(groupName([named(bar), named(window4)])).toBe("Morgan birthday");
    expect(groupName([window4, bar])).toBe("Bar and Window");
    expect(groupName([c4, bar])).toBe("Bar and Counter 4");
    expect(groupName([{ ...bar, today: { ...bar.today!, joinName: null } }, c4])).toBe(
      "Bar and Counter 4",
    );
    expect(groupName([])).toBe("");
  });

  it("names a joined group with no name of its own as the list of its tables, never with a plus", () => {
    const joined = (id: string, label: string, over: Partial<TableToday> = {}) =>
      table(id, label, { today: today({ joinId: "j", ...over }) });
    const t1 = joined("t1", "1");
    const t3 = joined("t3", "3");
    const t5 = joined("t5", "5");
    expect(groupName([t3, t1])).toBe("1 and 3");
    expect(groupName([t5, t1, t3])).toBe("1, 3 and 5");
    const saved = { joinName: "Window+Bar 2" };
    expect(groupName([joined("t3", "3", saved), joined("t1", "1", saved)])).toBe("Window+Bar 2");
    setLocale("es");
    expect(groupName([t3, t1])).toBe(tablesTitle(["1", "3"]));
    expect(groupName([t3, t1])).not.toBe("1 and 3");
    expect(groupName([t5, t1, t3])).toBe(tablesTitle(["1", "3", "5"]));
  });

  it("names a group's normal name from its tables' shown names, never its own name", () => {
    expect(normalGroupName([named(bar), named(window4)])).toBe("Bar + Window");
    expect(normalGroupName([c4, bar])).toBe("Bar + Counter 4");
  });
});

describe("tightName", () => {
  it("uses the saved short name, whatever today's name", () => {
    const renamed = table("t2", "Table 2", { shortName: "T2", today: today({ name: "Window" }) });
    expect(tightName(renamed, joinMembersById([renamed]))).toBe("T2");
  });

  it("names a table of today's join by the join's tables' short names, in number order", () => {
    const joined = today({ joinId: "j1", joinName: "Birthday" });
    const t10 = table("t10", "Table 10", { shortName: "T10", today: joined });
    const t9 = table("t9", "Table 9", { shortName: "T9", today: joined });
    const t3 = table("t3", "Table 3", { shortName: "T3" });
    const tables = [t10, t3, t9];
    expect(tightName(t10, joinMembersById(tables))).toBe("T9+T10");
    expect(tightName(t9, joinMembersById(tables))).toBe("T9+T10");
    expect(tightName(t3, joinMembersById(tables))).toBe("T3");
  });

  it("falls back to its own short name when its join's tables are not in the list", () => {
    const t9 = table("t9", "Table 9", { shortName: "T9", today: today({ joinId: "j1" }) });
    const t3 = table("t3", "Table 3", { shortName: "T3" });
    expect(tightName(t9, joinMembersById([t3]))).toBe("T9");
  });
});

describe("today's names on a drop and a group split", () => {
  const morgan = (id: string, label: string, x: number, over: Partial<TableToday> = {}) =>
    table(id, label, {
      today: today({ placement: place(x, 0), joinId: "g", joinName: "Morgan birthday", ...over }),
    });
  const c6 = table("c6", "Counter 6", { today: today({ placement: place(20, 0) }) });

  it("lists all saved table names when seating at a named group", () => {
    const zone = [morgan("c4", "Counter 4", 0, { fixed: true }), morgan("c5", "Counter 5", 4), c6];
    expect(dropAction(zone, { tableId: "c6", x: 8, y: 0, targetId: "c5" })).toEqual({
      kind: "seat",
      tableId: "c6",
      withTableIds: ["c4", "c5"],
      heading: "Counter\u00a06, Counter\u00a04 and Counter\u00a05",
    });
  });

  it("uses the saved names when seating at a temporarily renamed table", () => {
    const window4 = table("c4", "Counter 4", {
      today: today({ placement: place(0, 0), fixed: true, name: "Window" }),
    });
    const bar = table("bar", "Bar", { today: today({ placement: place(20, 0) }) });
    expect(dropAction([window4, bar], { tableId: "bar", x: 4, y: 0, targetId: "c4" })).toEqual({
      kind: "seat",
      tableId: "bar",
      withTableIds: ["c4"],
      heading: "Bar and Counter\u00a04",
    });
  });

  describe("a group split by its name for today", () => {
    const seatedAt = (...ids: string[]) => {
      const p = party("p", ids);
      return (id: string, label: string, x: number, name: string | null = null) => {
        const each = morgan(id, label, x, { name });
        return ids.includes(id) ? { ...each, ...seatedBy(p) } : each;
      };
    };

    it("is headed with the group's name, and guests kept in the group while two or more tables stay move to its name once", () => {
      const seated = seatedAt("c3", "c4", "c5");
      const zone = [
        seated("c3", "Counter 3", 0),
        seated("c4", "Counter 4", 4, "Window"),
        seated("c5", "Counter 5", 8),
      ];
      const split = groupSplitOf(zone[0]!, zone)!;
      expect(split.name).toBe("Morgan birthday");
      expect(split.guestsMoveTo(["c3"])).toEqual(["Morgan birthday"]);
    });

    it("names the group once for guests keeping one of its tables while others stay", () => {
      const seated = seatedAt("c3", "c4");
      const zone = [
        seated("c3", "Counter 3", 0),
        seated("c4", "Counter 4", 4, "Window"),
        seated("c5", "Counter 5", 8),
        seated("bar", "Bar", 12),
      ];
      expect(groupSplitOf(zone[0]!, zone)!.guestsMoveTo(["c3"])).toEqual(["Morgan birthday"]);
    });

    it("names the one table that stays by its own shown name, the group ending", () => {
      const seated = seatedAt("c3", "c4");
      const zone = [
        seated("c3", "Counter 3", 0),
        seated("c4", "Counter 4", 4, "Window"),
        seated("c5", "Counter 5", 8),
      ];
      expect(groupSplitOf(zone[0]!, zone)!.guestsMoveTo(["c3", "c5"])).toEqual(["Window"]);
    });
  });
});

it("draws an ordinary table from the new wire shape and offers ordinary actions", () => {
  const plain = table("member", "Counter 3");
  for (const key of ["inJoinedTable", "joined", "splitOffFrom"] as const)
    delete (plain.today as unknown as Record<string, unknown>)[key];
  expect(onTodaysPlan(plain)).toBe(true);
  expect(sheetActions(plain)).toEqual([
    "join-with",
    "rotate",
    "seats",
    "rename",
    "back",
    "take-off",
  ]);
});

describe("a table named in a sentence", () => {
  const four = table("t4", "4", { today: null });
  const b1 = table("b1", "B1", { today: null });
  const window = table("t2", "2", { today: today({ name: "Window" }) });

  it("names a table by its own name alone, numbered or not, never adding a word", () => {
    expect(tableSentence(four, "floor.needs_moving_first")).toBe("4 needs moving.");
    expect(tableSentence(b1, "floor.needs_moving_first")).toBe("B1 needs moving.");
    expect(tableSentence(window, "floor.needs_moving_first")).toBe("Window needs moving.");
    expect(tableSentence(four, "floor.clear_title")).toBe("4 needs clearing");
    expect(tableSentence(four, "floor.booked_first")).toBe("4 has a booking.");
    setLocale("es");
    expect(tableSentence(four, "floor.needs_moving_first")).toBe(
      t("floor.needs_moving_first").replace("{table}", "4"),
    );
    expect(t("floor.needs_moving_first").startsWith("{table} ")).toBe(true);
  });

  it("heads the details sheet with the table's own name alone", () => {
    expect(detailsHeading(four, null)).toBe("4");
    expect(detailsHeading(b1, null)).toBe("B1");
    expect(detailsHeading(window, null)).toBe("Window");
    expect(detailsHeading(four, "Morgan birthday")).toBe("Morgan birthday");
  });

  it("names the refused table of a group by its own name alone", () => {
    const joined = { today: today({ joinId: "g" }) };
    const first = table("t3", "3", joined);
    const refused = table("t4", "4", joined);
    expect(backGroupRefusal("table.needs_moving", first, refused)).toBe("4 needs moving.");
    setLocale("es");
    expect(backGroupRefusal("table.needs_moving", first, refused)).toBe(
      fill(t("floor.back_group_needs_moving"), { table: "4" }),
    );
  });
});
