import { it, expect } from "vitest";
import { lineSeats } from "@waitron/shared";
import {
  arrangeRoom,
  findsPlace,
  roomFacts,
  type RoomTable,
  type RoomBooking,
  type RoomLayout,
} from "./arrange-room.js";
import { seeded } from "../testing/seeded.js";

function rooms() {
  const pick = seeded(2631);
  const plain = Array.from({ length: 300 }, (_, room) => {
    const length = 2 + pick(5);
    const tables: RoomTable[] = Array.from({ length }, (_, i) => {
      const seats = 2 + 2 * pick(3);
      return {
        id: String(i),
        order: i + 1,
        zoneId: room % 3 === 0 && i >= length / 2 ? "garden" : "hall",
        moveable: pick(4) !== 0,
        seats,
        lostPerSide: seats === 2 ? 0 : 1,
        beside: { across: [String(i - 1), String(i + 1)], down: [] },
      };
    });
    const units =
      length >= 4 && pick(3) === 0
        ? [{ tableIds: ["0", "1"], order: 1, seats: 6, zoneId: "hall" }]
        : [];
    if (units.length) tables.splice(0, 2);
    const bookings: RoomBooking[] = Array.from(
      { length: 1 + pick(Math.min(5, tables.length + 1)) },
      (_, i) => {
        const from = pick(4);
        const t = tables[i - 1];
        return {
          id: String(i),
          party: t ? 1 + pick(t.seats) : 1 + pick(10),
          held: t ? [t.id] : [],
          layout: "day",
          from,
          until: from + 1 + pick(3),
          zoneIds: i === 0 && room % 3 === 0 ? ["hall"] : null,
          zoneLimits: null,
          mayMove: i === 0 || pick(4) !== 0,
        };
      },
    );
    return { bookings, layout: { tables, units }, walkInTables: new Map<string, number>() };
  });
  // -1 leaves the zone out.
  const perZone = (...values: number[]) =>
    new Map(
      ["hall", "garden"]
        .map((zoneId) => [zoneId, values[pick(values.length)]!] as const)
        .filter(([, n]) => n >= 0),
    );
  // The same rooms in two zones, with few party sizes so that bookings count against each other.
  const limited = [1, 2, 3, 4, 5]
    .flatMap(() => plain)
    .map(({ bookings, layout }) => {
      const tables = layout.tables.map((t, i) => ({ ...t, zoneId: i % 5 < 3 ? "hall" : "garden" }));
      return {
        layout: { tables, units: layout.units.map((u) => ({ ...u, seats: 6 * pick(2) })) },
        walkInTables: perZone(0, 1, 2),
        bookings: bookings.map((b, i) => ({
          ...b,
          party: i === 0 || pick(3) ? 2 : b.party,
          zoneIds: i === 0 && pick(3) === 0 ? ["hall"] : null,
          zoneLimits: pick(4) ? perZone(-1, 1, 2, Infinity) : null,
        })),
      };
    });
  return [...plain, ...limited];
}

interface Choice {
  ids: readonly string[];
  count: number;
  carried: number;
  empty: number;
  moved: number;
  order: number;
}
function places(b: RoomBooking, { tables, units }: RoomLayout) {
  const choices: Choice[] = [];
  for (const u of units) {
    if (u.seats >= b.party && b.mayMove)
      choices.push({
        ids: u.tableIds,
        count: 1,
        carried: 0,
        empty: u.seats - b.party,
        moved: 1,
        order: u.order,
      });
  }
  for (let mask = 1; mask < 2 ** tables.length; mask++) {
    const group = tables.filter((_, i) => mask & (1 << i));
    if (
      group.some(
        (t) => t.zoneId !== group[0]!.zoneId || (b.zoneIds && !b.zoneIds.includes(t.zoneId)),
      )
    )
      continue;
    const moved = Number(group.length !== 1 || group[0]!.id !== b.held[0]);
    if (moved && !b.mayMove) continue;
    const fixed = group.filter((t) => !t.moveable);
    if (fixed.length > 1) continue;
    const seats = lineSeats(group);
    if (seats < b.party || group.some((t) => lineSeats(group.filter((x) => x !== t)) >= b.party))
      continue;
    // Generated rooms are one row. Every unbroken slice is a possible part to leave in place.
    let longest = 1;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        if (group[j]!.order - group[i]!.order !== j - i) break;
        if (!fixed.length || group.slice(i, j + 1).includes(fixed[0]!))
          longest = Math.max(longest, j - i + 1);
      }
    }
    choices.push({
      ids: group.map((t) => t.id),
      count: group.length,
      carried: group.length - longest,
      empty: seats - b.party,
      moved,
      order: group.reduce((sum, t) => sum + t.order, 0),
    });
  }
  return choices;
}
function score(choices: Choice[]) {
  return (["count", "carried", "empty", "moved", "order"] as const).map((key) =>
    choices.reduce((sum, c) => sum + c[key], 0),
  );
}
function simultaneous(a: RoomBooking, b: RoomBooking) {
  return Math.max(a.from, b.from) < Math.min(a.until, b.until);
}
function linkedBookings(bookings: RoomBooking[]) {
  const linked = new Set([bookings[0]!]);
  for (const b of linked) {
    for (const other of bookings) if (other.mayMove && simultaneous(b, other)) linked.add(other);
  }
  return linked;
}

/** Whether a whole arrangement keeps every limit and the walk-in tables, moment by moment. */
function keepsLimits(
  { bookings, layout, walkInTables }: ReturnType<typeof rooms>[number],
  choices: Choice[],
) {
  const places = [...layout.tables.map((t) => ({ ...t, tableIds: [t.id] })), ...layout.units];
  const zoneOf = (ids: readonly string[]) =>
    places.find((p) => p.tableIds.includes(ids[0]!))?.zoneId;
  const placed = bookings.map((b, i) => {
    const { ids } = choices[i]!;
    return { ...b, ids, zone: zoneOf(ids)! };
  });
  return placed.every((b, i) => {
    if (i > 0 && b.zone === zoneOf(b.held)) return true;
    for (let time = b.from; time < b.until && b.zoneLimits; time++) {
      const alike = placed.filter(
        (o) => o.party === b.party && o.zone === b.zone && o.from <= time && time < o.until,
      );
      if (alike.length > (b.zoneLimits.get(b.zone) ?? 0)) return false;
    }
    if (!simultaneous(b, bookings[0]!)) return true;
    const during = placed.filter((o) => simultaneous(o, bookings[0]!)).flatMap((o) => o.ids);
    const free = places.filter(
      (p) => p.seats && p.zoneId === b.zone && !p.tableIds.some((id) => during.includes(id)),
    );
    return free.length >= (walkInTables.get(b.zone) ?? 0);
  });
}

it("matches exhaustive placement in 300 small rooms, and in 1,500 with limits", () => {
  let decided = 0;
  for (const [index, room] of rooms().entries()) {
    const { layout, bookings, walkInTables } = room;
    const linked = linkedBookings(bookings);
    const options = bookings.map((b) => places({ ...b, mayMove: linked.has(b) }, layout));
    function conflicts(i: number, choice: Choice, prior: Choice[]) {
      return prior.some(
        (p, j) =>
          simultaneous(bookings[i]!, bookings[j]!) && choice.ids.some((id) => p.ids.includes(id)),
      );
    }
    let best: number[] | null = null;
    let unlimited: number[] | null = null;
    const better = (value: number[], than: number[] | null) => {
      const first = than ? value.findIndex((v, k) => v !== than[k]) : -1;
      return !than || (first >= 0 && value[first]! < than[first]!);
    };
    function enumerate(prior: Choice[]) {
      const i = prior.length;
      if (i === bookings.length) {
        const value = score(prior);
        if (better(value, unlimited)) unlimited = value;
        if (better(value, best) && keepsLimits(room, prior)) best = value;
        return;
      }
      for (const p of options[i]!) if (!conflicts(i, p, prior)) enumerate([...prior, p]);
    }
    enumerate([]);
    if (String(best) !== String(unlimited)) decided++;
    const answer = arrangeRoom({
      layouts: new Map([["day", layout]]),
      bookings,
      busy: [],
      walkInTables,
      wanted: "0",
      steps: 1000000,
    });
    const label = "room " + index;
    expect(answer.complete, label).toBe(true);
    expect(answer.found, label).toBe(best !== null);
    if (!answer.found) {
      expect(answer.changes.size, label).toBe(0);
      continue;
    }
    const actual: Choice[] = [];
    for (const [i, b] of bookings.entries()) {
      const ids = answer.changes.get(b.id) ?? b.held;
      const choice = options[i]!.find(
        (p) => p.ids.length === ids.length && p.ids.every((id) => ids.includes(id)),
      );
      expect(choice, label).toBeDefined();
      expect(conflicts(i, choice!, actual), label).toBe(false);
      actual.push(choice!);
    }
    expect(score(actual), label).toEqual(best);
    expect(keepsLimits(room, actual), label).toBe(true);
  }
  // Rooms where a limit or a walk-in table changes the best arrangement, or leaves none.
  expect(decided).toBeGreaterThan(200);
});

it("says of the same rooms whether there is a place, also where the steps run out", () => {
  const seen = { found: 0, full: 0, stopped: 0 };
  for (const [index, { layout, bookings, walkInTables }] of rooms().entries()) {
    const layouts = new Map([["day", layout]]);
    const facts = roomFacts(layouts);
    for (const steps of [1, 2, 4, 8, 100])
      for (const { id: wanted } of bookings) {
        const question = { layouts, bookings, busy: [], walkInTables, wanted, steps };
        const { found, complete } = arrangeRoom(question);
        const label = `room ${index}, booking ${wanted}, ${steps} steps`;
        expect(findsPlace(question, facts), label).toBe(found);
        seen[found ? "found" : complete ? "full" : "stopped"]++;
      }
  }
  expect(Math.min(...Object.values(seen))).toBeGreaterThan(200);
});
