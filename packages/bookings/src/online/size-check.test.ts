import { describe, expect, it } from "vitest";
import type { RoomLayout, RoomTable } from "../arrange/arrange-room.js";
import { STANDARD_PROFILE, type SizeLimit } from "./profile.js";
import { keepsWalkInTables, withinSizeLimit, zoneLimits, type SeatedParty } from "./size-check.js";

const terrace = (...sizes: SizeLimit[]) => ({ zoneId: "terrace", sizes, walkInTables: 0 });
const inside = (...sizes: SizeLimit[]) => ({ zoneId: "inside", sizes, walkInTables: 0 });

describe("zoneLimits", () => {
  it("is null when guests can book every zone without limits", () => {
    expect(zoneLimits(STANDARD_PROFILE, 4)).toBeNull();
  });

  it("gives each zone its limit for the size, and leaves out a zone that says None", () => {
    const profile = { largestParty: 3, zones: [terrace(0, 3, 1), inside(null, null, 0)] };
    expect(zoneLimits(profile, 1)).toEqual(new Map([["inside", Infinity]]));
    expect(zoneLimits(profile, 2)).toEqual(
      new Map([
        ["terrace", 3],
        ["inside", Infinity],
      ]),
    );
  });

  it.each([
    ["with zones", [terrace(null, null)]],
    ["without", null],
  ])("gives no zone to a party over the largest, %s", (_, zones) => {
    expect(zoneLimits({ largestParty: 2, zones }, 3)).toEqual(new Map());
    expect(zoneLimits({ largestParty: 2, zones }, 2)).not.toEqual(new Map());
  });

  it("past the last row, keeps None and otherwise sets no limit", () => {
    const bar = { zoneId: "bar", sizes: [], walkInTables: 0 };
    const profile = { largestParty: null, zones: [terrace(2, 0), inside(null, 2), bar] };
    expect(zoneLimits(profile, 5)).toEqual(
      new Map([
        ["inside", Infinity],
        ["bar", Infinity],
      ]),
    );
  });
});

describe("withinSizeLimit", () => {
  const party = (size: number, from = 20, until = 22, zoneId = "terrace"): SeatedParty => ({
    party: size,
    zoneId,
    from,
    until,
  });

  it("takes three couples on the terrace of picture 04, not a fourth, and still a four", () => {
    const profile = { largestParty: 4, zones: [terrace(null, 3, null, null)] };
    const couples = zoneLimits(profile, 2)!.get("terrace")!;
    const fours = zoneLimits(profile, 4)!.get("terrace")!;
    const three = [party(2), party(2), party(2)];
    expect(withinSizeLimit(couples, party(2), three.slice(1))).toBe(true);
    expect(withinSizeLimit(couples, party(2), three)).toBe(false);
    expect(withinSizeLimit(fours, party(4), three)).toBe(true);
  });

  it("counts the busiest moment, not everybody who touches the stay", () => {
    const following = [party(2, 19, 21), party(2, 21, 23)];
    expect(withinSizeLimit(2, party(2), following)).toBe(true);
    const together = [party(2, 19, 21.5), party(2, 21, 23)];
    expect(withinSizeLimit(2, party(2), together)).toBe(false);
  });

  it("counts a moment only inside the new booking's stay", () => {
    const before = [party(2, 17, 20.5), party(2, 18, 20)];
    expect(withinSizeLimit(2, party(2), before)).toBe(true);
    const under = [party(2, 17, 20.5), party(2, 18, 21)];
    expect(withinSizeLimit(2, party(2), under)).toBe(false);
  });

  it("takes nobody at a limit of 0", () => {
    expect(withinSizeLimit(0, party(2), [])).toBe(false);
  });

  it("lets a couple arrive as another leaves", () => {
    expect(withinSizeLimit(1, party(2), [party(2, 18, 20), party(2, 22, 24)])).toBe(true);
  });

  it("over a limit staff have passed, refuses only that size and that zone", () => {
    const four = [party(2), party(2), party(2), party(2)];
    expect(withinSizeLimit(3, party(2), four)).toBe(false);
    expect(withinSizeLimit(3, party(4), four)).toBe(true);
    expect(withinSizeLimit(3, party(2, 20, 22, "inside"), four)).toBe(true);
  });
});

describe("keepsWalkInTables", () => {
  const table = (id: string, zoneId = "terrace"): RoomTable => ({
    id,
    zoneId,
    seats: 4,
    lostPerSide: 1,
    moveable: true,
    order: 0,
    beside: { across: [], down: [] },
  });
  const unit = (seats: number, ...tableIds: string[]) => ({
    tableIds,
    zoneId: "terrace",
    seats,
    order: 0,
  });
  const stay = (from: number, until: number, ...tableIds: string[]) => ({ from, until, tableIds });
  const room = (units: RoomLayout["units"] = []): RoomLayout => ({
    tables: [table("a"), table("b"), table("c"), table("d"), table("x", "inside")],
    units,
  });
  const keeps = (tables: number, layout: RoomLayout, held: ReturnType<typeof stay>[] = []) =>
    keepsWalkInTables({ zoneId: "terrace", tables }, layout, stay(20, 22), held)(["a"]);

  it("counts the zone's tables left after the new booking", () => {
    expect(keeps(3, room())).toBe(true);
    expect(keeps(4, room())).toBe(false);
  });

  it("does not count a table held for any part of the stay", () => {
    const held = [stay(18, 20, "b"), stay(19, 20.5, "c"), stay(21.5, 23, "d")];
    expect(keeps(1, room(), held)).toBe(true);
    expect(keeps(2, room(), held)).toBe(false);
  });

  it("counts a unit as one table, held when any of its tables is", () => {
    const joined = room([unit(6, "b", "c")]);
    expect(keeps(2, joined)).toBe(true);
    expect(keeps(3, joined)).toBe(false);
    expect(keeps(2, joined, [stay(20, 22, "c")])).toBe(false);
  });

  it("does not count a table or unit with no seats", () => {
    const blocked = room([unit(0, "b")]);
    const tables = blocked.tables.map((t) => (t.id === "c" ? { ...t, seats: 0 } : t));
    expect(keeps(1, { ...blocked, tables })).toBe(true);
    expect(keeps(2, { ...blocked, tables })).toBe(false);
  });
});
