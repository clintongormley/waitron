import type { BookingRoom } from "@waitron/module";
import { shownTables } from "./booking-tables-field.js";
import type { Booking } from "./client.js";

type Zones = Awaited<ReturnType<BookingRoom["day"]>>["zones"];
export interface Period {
  name: string;
  startsAt: string;
  endsAt: string;
}
interface Row {
  zone: Zones[number] | null;
  table: Zones[number]["tables"][number] | null;
  lanes: number;
}
interface Block {
  booking: Booking;
  start: number;
  end: number;
  row: number;
  span: number;
  lane: number;
  clash: boolean;
}

export function timelineLayout(period: Period, zones: Zones, bookings: readonly Booking[]) {
  const rows: Row[] = zones.flatMap((zone) =>
    zone.tables.map((table) => ({ zone, table, lanes: 1 })),
  );
  const origin = Date.parse(period.startsAt);
  const duration = (Date.parse(period.endsAt) - origin) / 60000;
  const missing = new Map<string, Row>();
  const stays = bookings
    .flatMap((booking) => {
      const start = Math.max(0, (Date.parse(booking.arrivesAt!) - origin) / 60000);
      const end = Math.min(duration, (Date.parse(booking.untilAt!) - origin) / 60000);
      if (!(start < end)) return [];
      const places = rows.filter(({ table }) =>
        booking.tables.some((t) => t.id && table!.ids.includes(t.id)),
      );
      for (const { id, name } of shownTables(booking)) {
        if (id && places.some((p) => p.table!.ids.includes(id))) continue;
        const key = JSON.stringify([id, id ? null : name]);
        const row = missing.get(key) ?? {
          zone: null,
          table: { ids: id ? [id] : [], name, seats: null },
          lanes: 1,
        };
        missing.set(key, row);
        places.push(row);
      }
      return [{ booking, start, end, places }];
    })
    .sort((a, b) => a.start - b.start);
  rows.unshift(...missing.values());
  if (stays.some((s) => !s.places.length)) rows.unshift({ zone: null, table: null, lanes: 1 });

  const groups: Block[][] = [];
  const occupied = rows.map((): Block[] => []);
  for (const { places, ...stay } of stays) {
    const group: Block[] = [];
    groups.push(group);
    for (const place of places.length ? places : [rows[0]!]) {
      const row = rows.indexOf(place);
      const overlap = occupied[row]!.filter((b) => b.end > stay.start);
      const clash = place.table !== null && overlap.length > 0;
      if (clash) for (const b of overlap) b.clash = true;
      let lane = 0;
      while (overlap.some((b) => b.lane === lane)) lane++;
      place.lanes = Math.max(place.lanes, lane + 1);
      const block = { ...stay, row, lane, clash, span: 1 };
      occupied[row]!.push(block);
      group.push(block);
    }
  }

  // Join after assigning lanes so a later clash cannot hide behind a spanning block.
  const blocks = groups.flatMap((group) => {
    const first = group[0]!;
    if (
      group.every(
        (b, i) =>
          !b.clash && b.row === first.row + i && rows[b.row]!.zone === rows[first.row]!.zone,
      )
    ) {
      return [{ ...first, span: group.length }];
    }
    return group;
  });
  return { rows, blocks };
}

export function openingPeriod<T extends Period>(periods: readonly T[], now: number) {
  const ordered = [...periods].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  return ordered.find((p) => Date.parse(p.endsAt) > now) ?? ordered.at(-1);
}
