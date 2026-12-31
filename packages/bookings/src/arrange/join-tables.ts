import { lineSeats } from "@waitron/shared";
import type { RoomTable } from "./arrange-room.js";

export interface Place {
  tableIds: readonly string[];
  seats: number;
  order: number;
  carried: number;
  count: number;
}

export function line(tables: readonly RoomTable[]): Place {
  const fixed = tables.find((t) => !t.moveable);
  let longest = 1;
  for (const axis of ["across", "down"] as const) {
    const remaining = new Set(tables);
    for (const start of remaining) {
      const run = new Set([start]);
      for (const table of run) {
        remaining.delete(table);
        for (const next of remaining) {
          if (table.beside[axis].includes(next.id)) run.add(next);
        }
      }
      if (!fixed || run.has(fixed)) longest = Math.max(longest, run.size);
    }
  }
  return {
    tableIds: tables.map((t) => t.id),
    count: tables.length,
    seats: lineSeats(tables),
    order: tables.reduce((n, t) => n + t.order, 0),
    carried: tables.length - longest,
  };
}

function middleSeats(t: RoomTable) {
  return Math.max(0, t.seats - 2 * t.lostPerSide);
}

/** At [from][n]: the most seats n tables from `from` on can bring in the middle of a line. */
function mostMiddleSeats(tables: readonly RoomTable[]) {
  return Array.from({ length: tables.length + 1 }, (_, from) => {
    const seats = tables.slice(from).map(middleSeats);
    seats.sort((a, b) => b - a);
    let total = 0;
    return [0, ...seats.map((n) => (total += n))];
  });
}

/** Enters a branch only when it holds a combination to yield, so passing over costs little. */
function* combinations(
  tables: RoomTable[],
  most: number[][],
  size: number,
  need: number,
  from = 0,
): Generator<RoomTable[]> {
  if (!size) {
    yield [];
    return;
  }
  for (let i = from; i <= tables.length - size; i++) {
    const left = need - middleSeats(tables[i]!);
    if (most[i + 1]![size - 1]! < left) continue;
    for (const rest of combinations(tables, most, size - 1, left, i + 1))
      yield [tables[i]!, ...rest];
  }
}

export function* joins(
  tables: readonly RoomTable[],
  party: number,
  step: () => boolean,
  limit: () => number = () => Infinity,
): Generator<Place> {
  const zones = new Map<string, RoomTable[]>();
  for (const t of tables) {
    if (t.seats >= party) continue;
    const zone = zones.get(t.zoneId) ?? [];
    zone.push(t);
    zones.set(t.zoneId, zone);
  }
  const groups = [];
  for (const zone of zones.values()) {
    const mobile = zone.filter((t) => t.moveable);
    let most: number[][] | undefined;
    for (const fixed of [undefined, ...zone.filter((t) => !t.moveable)]) {
      const anchor = fixed ? [fixed] : [];
      const all = [...mobile, ...anchor];
      const seats = lineSeats(all);
      if (seats < party) continue;
      most ??= mostMiddleSeats(mobile);
      // The ends of a line add no more than the two best ends of the whole group.
      const ends = seats - all.reduce((n, t) => n + middleSeats(t), 0);
      const need = party - ends - anchor.reduce((n, t) => n + middleSeats(t), 0);
      groups.push({ mobile, anchor, most, need });
    }
  }
  // No line can beat two best ends and the best middle at every other position.
  let end = 0;
  let middle = 0;
  for (const t of tables) {
    if (t.seats >= party) continue;
    end = Math.max(end, t.seats - t.lostPerSide);
    middle = Math.max(middle, middleSeats(t));
  }
  for (let size = 2; size <= tables.length && size <= limit() && groups.length; size++) {
    if (2 * end + (size - 2) * middle < party) continue;
    const places: Place[] = [];
    let stopped = false;
    outer: for (const { mobile, anchor, most, need } of groups) {
      for (const pick of combinations(mobile, most, size - anchor.length, need)) {
        if (!step()) {
          stopped = true;
          break outer;
        }
        const set = [...anchor, ...pick].sort((a, b) => a.order - b.order);
        if (
          lineSeats(set) < party ||
          set.some((t) => lineSeats(set.filter((other) => other !== t)) >= party)
        )
          continue;
        places.push(line(set));
      }
    }
    yield* places.sort((a, b) => a.carried - b.carried || a.seats - b.seats || a.order - b.order);
    if (stopped) return;
  }
}
