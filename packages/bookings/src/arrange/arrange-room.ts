import type { TableFigures } from "@waitron/shared";
import { joins, line, type Place } from "./join-tables.js";
import { overlap, clash } from "./room-clash.js";
export interface RoomTable extends TableFigures {
  id: string;
  zoneId: string;
  moveable: boolean;
  order: number;
  /** Tables standing side by side with it on this plan, by the direction of the line. */
  beside: { across: readonly string[]; down: readonly string[] };
}
/** Tables joined in the plan or by staff today: one table with its own seats. */
export interface RoomUnit {
  tableIds: readonly string[];
  zoneId: string;
  seats: number;
  order: number;
}
export interface RoomLayout {
  tables: readonly RoomTable[];
  units: readonly RoomUnit[];
}
export interface RoomBooking {
  id: string;
  party: number;
  from: number;
  until: number;
  layout: string;
  zoneIds: readonly string[] | null;
  held: readonly string[];
  mayMove: boolean;
}
export interface RoomQuestion {
  layouts: ReadonlyMap<string, RoomLayout>;
  bookings: readonly RoomBooking[];
  busy: readonly { tableIds: readonly string[]; from: number; until: number }[];
  /** The booking being made or changed; null puts the room in order. */
  wanted: string | null;
  steps: number;
}
export interface RoomAnswer {
  /** Only bookings whose tables change. */
  changes: ReadonlyMap<string, readonly string[]>;
  /** False when `wanted` got no table. */
  found: boolean;
  /** False when the steps ran out before every arrangement was seen. */
  complete: boolean;
}
function same(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((id) => b.includes(id));
}
function cost(b: RoomBooking, p: Place) {
  return [
    p.count,
    p.carried,
    Math.max(0, p.seats - b.party),
    Number(!same(b.held, p.tableIds)),
    p.order,
  ];
}
function compare(a: number[], b: number[]) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}
function arrival(a: RoomBooking, b: RoomBooking) {
  return a.from - b.from || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
function options(layout: RoomLayout, b: RoomBooking) {
  const open = (t: { zoneId: string }) =>
    (!b.mayMove && b.held.length > 0) || !b.zoneIds || b.zoneIds.includes(t.zoneId);
  const tables = layout.tables.filter(
    (t) => open(t) && !layout.units.some((u) => u.tableIds.includes(t.id)),
  );
  const singles: Place[] = [
    ...tables.map((t) => line([t])),
    ...layout.units.filter(open).map((u) => ({ ...u, count: 1, carried: 0 })),
  ];
  const held = tables.filter((t) => b.held.includes(t.id));
  const current =
    singles.find((p) => same(p.tableIds, b.held)) ??
    (held.length > 1 && held.length === b.held.length ? line(held) : undefined);
  return { tables, singles, current };
}

type Assignment = Map<RoomBooking, Place>;
function components(bookings: RoomBooking[]) {
  const groups: RoomBooking[][] = [];
  let end = -Infinity;
  for (const b of bookings) {
    if (b.from >= end) groups.push([]);
    groups.at(-1)!.push(b);
    end = Math.max(end, b.until);
  }
  return groups;
}

export function arrangeRoom(q: RoomQuestion): RoomAnswer {
  let left = q.steps;
  const step = () => --left >= 0;
  const ordered = [...q.bookings].sort(arrival);
  const wanted = ordered.find((b) => b.id === q.wanted);
  const available = new Map(ordered.map((b) => [b, options(q.layouts.get(b.layout)!, b)]));
  const assigned: Assignment = new Map();
  for (const [b, { current }] of available) {
    if (current && b !== wanted) assigned.set(b, current);
  }
  const busy = (b: RoomBooking, p: Place) =>
    q.busy.some((other) => clash({ ...b, tableIds: p.tableIds }, other));
  function taken(b: RoomBooking, p: Place) {
    for (const [other, place] of assigned) {
      if (b !== other && overlap(b, other) && place.tableIds.some((id) => p.tableIds.includes(id)))
        return true;
    }
    return false;
  }
  function* choices(b: RoomBooking, freeOnly: boolean) {
    const { tables, singles, current } = available.get(b)!;
    const fits = (p: Place) => !busy(b, p) && (!freeOnly || !taken(b, p));
    const keep = current && (b !== wanted || current.seats >= b.party) && fits(current);
    if (b === wanted && !b.mayMove && current) {
      if (keep && step()) yield current;
      return;
    }
    const usable = singles.filter((p) => p.seats >= b.party && fits(p));
    if (current && keep && !usable.includes(current)) usable.push(current);
    for (const p of usable.sort((a, c) => compare(cost(b, a), cost(b, c)))) {
      if (!step()) return;
      yield p;
    }
    const pool = tables.filter((t) => fits(line([t])));
    for (const p of joins(pool, b.party, step)) {
      if (current && keep && same(current.tableIds, p.tableIds)) continue;
      yield p;
    }
  }
  function giveFree(b: RoomBooking) {
    const first = choices(b, true).next();
    if (!first.done) assigned.set(b, first.value);
  }
  const frozen = new Set<RoomBooking>();
  for (const [b, p] of assigned) {
    if (b !== wanted && (!b.mayMove || taken(b, p))) frozen.add(b);
  }
  for (const b of ordered) {
    const p = assigned.get(b);
    if (p && b !== wanted && !frozen.has(b) && busy(b, p)) {
      giveFree(b);
      frozen.add(b);
    }
  }
  if (wanted) {
    giveFree(wanted);
  } else {
    for (const b of ordered) if (!assigned.has(b) && left >= 0) giveFree(b);
  }
  function improve(group: RoomBooking[]) {
    group.sort((a, b) => b.party - a.party || arrival(a, b));
    const original: Assignment = new Map();
    let best: number[] | undefined;
    const add = (a: number[], b: number[]) => a.map((v, i) => v + b[i]!);
    const zero = [0, 0, 0, 0, 0];
    let total = zero;
    for (const b of group) {
      const p = assigned.get(b);
      if (p) {
        original.set(b, p);
        total = add(total, cost(b, p));
        assigned.delete(b);
      }
    }
    if (original.size === group.length) best = total;
    const trial: Assignment = new Map();
    let answer = original;
    function search(index: number, spent: number[]) {
      const b = group[index]!;
      for (const p of choices(b, false)) {
        if (taken(b, p)) continue;
        const next = add(spent, cost(b, p));
        if (best && compare(next, best) >= 0) continue;
        assigned.set(b, p);
        trial.set(b, p);
        if (index + 1 === group.length) {
          best = next;
          answer = new Map(trial);
        } else search(index + 1, next);
        assigned.delete(b);
        if (left < 0) return;
      }
    }
    search(0, zero);
    for (const [b, p] of answer) assigned.set(b, p);
  }
  for (const group of components(
    ordered.filter((b) => b === wanted || (assigned.has(b) && b.mayMove && !frozen.has(b))),
  )) {
    if (left < 0) break;
    if (!wanted || group.includes(wanted)) improve(group);
  }
  const changes = new Map<string, readonly string[]>();
  for (const b of ordered) {
    const ids = assigned.get(b)?.tableIds ?? [];
    if (!same(ids, b.held)) changes.set(b.id, ids);
  }
  return { changes, found: !wanted || assigned.has(wanted), complete: left >= 0 };
}
