import { lineSeats, type TableFigures } from "@waitron/shared";
import { joins, line, type Place } from "./join-tables.js";
import { overlap, clash, type Occupation } from "./room-clash.js";
import { keepsWalkInTables, withinSizeLimit } from "../online/size-check.js";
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
  /**
   * The most bookings of its size at the same time, by zone; a zone left out may not take it.
   * Null: no limits. They bind it only where Waitron puts it in a zone new to it, or as
   * `wanted` where Waitron chooses its tables.
   */
  zoneLimits: ReadonlyMap<string, number> | null;
  held: readonly string[];
  mayMove: boolean;
}
export interface RoomQuestion {
  layouts: ReadonlyMap<string, RoomLayout>;
  bookings: readonly RoomBooking[];
  /** Tables in use now; `party` is null for a walk-in, which no limit counts. */
  busy: readonly (Occupation & { party: number | null })[];
  /** By zone, the tables to leave free during `wanted`'s stay where a booking comes in. */
  walkInTables: ReadonlyMap<string, number>;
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
export function tableZones({ tables, units }: RoomLayout) {
  const zones = new Map(tables.map((t) => [t.id, t.zoneId]));
  for (const u of units) for (const id of u.tableIds) zones.set(id, u.zoneId);
  return zones;
}
function options(layout: RoomLayout, alone: ReadonlyMap<RoomTable, Place>, b: RoomBooking) {
  const open = (t: { zoneId: string }) => !b.zoneIds || b.zoneIds.includes(t.zoneId);
  const separate = layout.tables.filter(
    (t) => !layout.units.some((u) => u.tableIds.includes(t.id)),
  );
  const tables = separate.filter(open);
  const singles: Place[] = [
    ...tables.map((t) => alone.get(t)!),
    ...layout.units.filter(open).map((u) => ({ ...u, count: 1, carried: 0 })),
  ];
  if (!b.mayMove && b.held.length) {
    const held = separate.filter((t) => b.held.includes(t.id));
    const units = layout.units.filter((u) => u.tableIds.some((id) => b.held.includes(id)));
    if (held.length || units.length) {
      const current = held.length ? line(held) : { ...units[0]!, count: 1, carried: 0 };
      const tableIds = b.held.filter(
        (id) => held.some((t) => t.id === id) || units.some((u) => u.tableIds.includes(id)),
      );
      // A partial unit blocks its table but has no capacity of its own.
      const seats = units.length && !same(current.tableIds, tableIds) ? 0 : current.seats;
      return { tables, singles, current: { ...current, seats, tableIds } };
    }
  }
  const held = tables.filter((t) => b.held.includes(t.id));
  const current =
    singles.find((p) => p.seats > 0 && same(p.tableIds, b.held)) ??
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
  const layoutOf = (b: RoomBooking) => q.layouts.get(b.layout)!;
  const zoneMaps = new Map([...q.layouts].map(([id, layout]) => [id, tableZones(layout)]));
  // Guests may sit at a table that is not in the layout of a later booking.
  const zoneOfTable = new Map([...zoneMaps.values()].flatMap((zones) => [...zones]));
  // More than one where staff chose tables across zones.
  const zonesOf = (b: RoomBooking, tableIds: readonly string[]) =>
    tableIds.flatMap((id) => zoneMaps.get(b.layout)!.get(id) ?? []);
  // Zones where a booking's own limits do not bind it: where it already sits. `wanted` has none,
  // unless a person chose its tables.
  const homes = new Map(
    ordered.map((b) => [b, zonesOf(b, b === wanted && b.mayMove ? [] : b.held)]),
  );
  const alone = new Map(
    [...q.layouts.values()].flatMap(({ tables }) => tables.map((t) => [t, line([t])] as const)),
  );
  const available = new Map(ordered.map((b) => [b, options(layoutOf(b), alone, b)]));
  const locked = wanted && !wanted.mayMove ? available.get(wanted)!.current : undefined;
  const assigned: Assignment = new Map();
  for (const [b, { current }] of available) {
    if (current && (b !== wanted || locked)) assigned.set(b, current);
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
  const enters = (b: RoomBooking, zoneId: string) => !homes.get(b)!.includes(zoneId);
  const limited = q.walkInTables.size > 0 || ordered.some((b) => b.zoneLimits);
  /**
   * The places for `b` that keep every limit and the walk-in tables, beside those placed by now.
   * More bookings only make both harder to keep, so a place refused in a half-made arrangement is
   * refused in all that follow from it, and so is a line with a table refused alone.
   */
  function allows(b: RoomBooking): (p: Place) => boolean {
    if (!limited) return () => true;
    const others = [...assigned].filter(([other]) => other !== b);
    function withinLimits(zoneId: string) {
      const placed = [b];
      for (const [other, p] of others)
        if (other.party === b.party && zonesOf(other, p.tableIds).includes(zoneId))
          placed.push(other);
      const seated = q.busy.filter(
        ({ party, tableIds }) =>
          party === b.party && tableIds.some((id) => zoneOfTable.get(id) === zoneId),
      );
      const alike = [...placed, ...seated];
      return placed.every(
        (o) =>
          !o.zoneLimits ||
          !enters(o, zoneId) ||
          withinSizeLimit(
            o.zoneLimits.get(zoneId) ?? 0,
            o,
            alike.filter((other) => other !== o),
          ),
      );
    }
    const full = new Map<string, boolean>();
    // A booking on the tables it already had is in no zone new to it.
    const moved = others.filter(
      ([o, p]) => wanted && overlap(o, wanted) && (o === wanted || p !== available.get(o)!.current),
    );
    const walkIns = [...(wanted && overlap(b, wanted) ? q.walkInTables : [])].map(
      ([zoneId, tables]) => {
        let keeps: ((tableIds: readonly string[]) => boolean) | undefined;
        return {
          zoneId,
          entered: moved.some(
            ([o, p]) => enters(o, zoneId) && zonesOf(o, p.tableIds).includes(zoneId),
          ),
          keeps: (p: Place) => {
            keeps ??= keepsWalkInTables({ zoneId, tables }, layoutOf(wanted!), wanted!, [
              ...q.busy,
              ...others.map(([{ from, until }, { tableIds }]) => ({ from, until, tableIds })),
            ]);
            return keeps(p.tableIds);
          },
        };
      },
    );
    return (p) => {
      const zones = zonesOf(b, p.tableIds);
      for (const zoneId of zones) {
        if (!full.has(zoneId)) full.set(zoneId, !withinLimits(zoneId));
        if (full.get(zoneId)) return false;
      }
      return walkIns.every(
        ({ zoneId, entered, keeps }) =>
          !(entered || (zones.includes(zoneId) && enters(b, zoneId))) || keeps(p),
      );
    };
  }
  function* choices(b: RoomBooking, freeOnly: boolean, limit?: () => number) {
    const { tables, singles, current } = available.get(b)!;
    const allowed = allows(b);
    const fits = (p: Place) => !busy(b, p) && (!freeOnly || !taken(b, p)) && allowed(p);
    const keep = current && (b !== wanted || current.seats >= b.party) && fits(current);
    const usable = singles.filter((p) => p.seats >= b.party && fits(p));
    if (current && keep && !usable.includes(current)) usable.push(current);
    const ranked = usable.map((p) => ({ p, value: cost(b, p) }));
    for (const { p } of ranked.sort((a, c) => compare(a.value, c.value))) {
      if (!step()) return;
      yield p;
    }
    const pool = tables.filter((_, i) => fits(singles[i]!));
    for (const p of joins(pool, b.party, step, limit)) {
      if (current && keep && same(current.tableIds, p.tableIds)) continue;
      if (!allowed(p)) continue;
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
      if (assigned.get(b) === p) frozen.add(b);
    }
  }
  if (wanted) {
    if (!locked) giveFree(wanted);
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
    // Ignore clashes for this lower bound. If a single fits, any join costs more.
    const minimum = [zero];
    for (const b of [...group].reverse()) {
      const { singles, current } = available.get(b)!;
      let cheapest = [2, 0, 0, 0, 0];
      for (const p of singles) {
        if (p.seats < b.party && (p !== current || b === wanted)) continue;
        const value = cost(b, p);
        if (compare(value, cheapest) < 0) cheapest = value;
      }
      minimum.unshift(add(cheapest, minimum[0]!));
    }
    function possible(b: RoomBooking) {
      const { singles, tables } = available.get(b)!;
      const allowed = allows(b);
      const free = (p: Place) => !taken(b, p) && !busy(b, p) && allowed(p);
      if (singles.some((p) => p.seats >= b.party && free(p))) return true;
      // Even allowing every zone and every fixed table together must leave enough seats.
      return lineSeats(tables.filter((_, i) => free(singles[i]!))) >= b.party;
    }
    function search(index: number, spent: number[]) {
      const b = group[index]!;
      const rest = minimum[index + 1]!;
      const limit = () => (best ? best[0]! - spent[0]! - rest[0]! : Infinity);
      for (const p of choices(b, false, limit)) {
        if (taken(b, p)) continue;
        const next = add(spent, cost(b, p));
        if (best && compare(add(next, rest), best) >= 0) continue;
        assigned.set(b, p);
        trial.set(b, p);
        if (index + 1 === group.length) {
          best = next;
          answer = new Map(trial);
        } else if (!wanted || assigned.has(wanted) || !overlap(b, wanted) || possible(wanted))
          search(index + 1, next);
        assigned.delete(b);
        if (left < 0) return;
      }
    }
    if (group.length && (!best || compare(minimum[0]!, best) < 0)) search(0, zero);
    for (const [b, p] of answer) assigned.set(b, p);
  }
  for (const group of components(
    ordered.filter((b) => b === wanted || (assigned.has(b) && b.mayMove && !frozen.has(b))),
  )) {
    if (left < 0) break;
    if (!wanted || group.includes(wanted)) improve(group.filter((b) => !locked || b !== wanted));
  }
  const changes = new Map<string, readonly string[]>();
  for (const b of ordered) {
    const ids = assigned.get(b)?.tableIds ?? [];
    if (!same(ids, b.held)) changes.set(b.id, ids);
  }
  const found =
    !wanted ||
    (locked
      ? locked.seats >= wanted.party && !taken(wanted, locked) && !busy(wanted, locked)
      : assigned.has(wanted));
  return { changes, found, complete: left >= 0 };
}
