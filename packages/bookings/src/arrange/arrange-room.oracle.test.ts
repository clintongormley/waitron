import { it, expect } from "vitest";
import { lineSeats } from "@waitron/shared";
import { arrangeRoom, type RoomTable, type RoomBooking, type RoomLayout } from "./arrange-room.js";

function rooms() {
  let seed = 2631;
  function pick(n: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  }
  return Array.from({ length: 300 }, (_, room) => {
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
          mayMove: i === 0 || pick(4) !== 0,
        };
      },
    );
    return { bookings, layout: { tables, units } };
  });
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

it("matches exhaustive placement in 300 small rooms", () => {
  for (const [index, { layout, bookings }] of rooms().entries()) {
    const linked = linkedBookings(bookings);
    const options = bookings.map((b) => places({ ...b, mayMove: linked.has(b) }, layout));
    function conflicts(i: number, choice: Choice, prior: Choice[]) {
      return prior.some(
        (p, j) =>
          simultaneous(bookings[i]!, bookings[j]!) && choice.ids.some((id) => p.ids.includes(id)),
      );
    }
    let best: number[] | null = null;
    function enumerate(prior: Choice[]) {
      const i = prior.length;
      if (i === bookings.length) {
        const value = score(prior);
        const first = best ? value.findIndex((v, k) => v !== best![k]) : -1;
        if (!best || (first >= 0 && value[first]! < best[first]!)) best = value;
        return;
      }
      for (const p of options[i]!) if (!conflicts(i, p, prior)) enumerate([...prior, p]);
    }
    enumerate([]);
    const answer = arrangeRoom({
      layouts: new Map([["day", layout]]),
      bookings,
      busy: [],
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
  }
});
