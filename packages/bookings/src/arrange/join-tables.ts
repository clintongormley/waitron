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

function* combinations(tables: RoomTable[], size: number, from = 0): Generator<RoomTable[]> {
  if (!size) {
    yield [];
    return;
  }
  for (let i = from; i <= tables.length - size; i++) {
    for (const rest of combinations(tables, size - 1, i + 1)) yield [tables[i]!, ...rest];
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
    for (const fixed of [undefined, ...zone.filter((t) => !t.moveable)]) {
      const anchor = fixed ? [fixed] : [];
      if (lineSeats([...mobile, ...anchor]) >= party) groups.push({ mobile, anchor });
    }
  }
  // No line can beat two best ends and the best middle at every other position.
  let end = 0;
  let middle = 0;
  for (const { seats, lostPerSide } of tables) {
    if (seats >= party) continue;
    end = Math.max(end, seats - lostPerSide);
    middle = Math.max(middle, seats - 2 * lostPerSide);
  }
  for (let size = 2; size <= tables.length && size <= limit() && groups.length; size++) {
    if (2 * end + (size - 2) * middle < party) continue;
    const places: Place[] = [];
    let stopped = false;
    outer: for (const { mobile, anchor } of groups) {
      for (const pick of combinations(mobile, size - anchor.length)) {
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
