import { randomUUID } from "node:crypto";
import {
  BOOKINGS_CUSTOMERS,
  checkOffer,
  offerDay,
  offerDays,
  ONLINE_BOOKING_SETTINGS,
} from "@waitron/bookings";
import { bookingSlot, paintDay, seedBooking } from "@waitron/bookings/testing/booking-slot.js";
import {
  menuPeriods,
  readSettings,
  saveSettings,
  tableTypes,
  type Database,
  type Transaction,
} from "@waitron/db";
import { createServiceZone, replaceMenuWeek } from "@waitron/venue-service";
import { eq, sql } from "drizzle-orm";
import { expect } from "vitest";
import { createPublicMenuView } from "../customer-menu-public-view.js";
import { readLayout, saveLayout } from "../floor-plan.js";
import { ALL_MODULES } from "../modules.js";
import { moduleCoreServices } from "../parties.js";
import { defaultLayout } from "./floor-sets.js";
import { setsDepartment } from "./floor-today-venue.js";
import { inTx, OPERATOR, setupPartyVenue } from "./party-venue.js";

export const monday = new Date("2026-10-12T10:00Z");
export const friday = "2026-10-16";
type Profile = NonNullable<Parameters<typeof paintDay>[3][string]>;
type Ask = { party: number; zoneId?: string | null; changing?: string };

type Guests = NonNullable<Parameters<typeof createPublicMenuView>[4]>;
/** The guests' half of the menu server, as the installed bookings module serves it. */
export function bookingView(db: Database, room: Guests["room"], over: Partial<Guests> = {}) {
  const { bookingGuests, bookingGuestSaves } = ALL_MODULES.find((m) => m.bookingGuests)!;
  return createPublicMenuView(db, "en", undefined, undefined, {
    reader: bookingGuests!,
    saves: bookingGuestSaves!,
    ring: { current: { version: 1, key: Buffer.alloc(32, 7) } },
    core: { describeAdvances: async () => [] },
    log: () => {},
    room,
    now: () => monday,
    ready: () => true,
    ...over,
  });
}
export const asked = (over: object = {}) => ({
  submissionId: randomUUID(),
  kind: "booking",
  address: "room",
  party: 2,
  zone: null,
  date: friday,
  time: "21:00",
  name: "Laura Vega",
  phone: "+34 600 000 002",
  email: "laura@example.com",
  allergens: [],
  note: null,
  language: "es",
  ...over,
});

/** A restaurant open every evening from 20:00 to 01:00 except on Wednesday, seen on Monday. */
export async function bookingRestaurant(
  db: Database,
  seats: { inside: number[]; terrace: number[] },
) {
  const venue = await setupPartyVenue(db);
  const { bookingRoom: room } = moduleCoreServices(venue.cfg, [], () => monday, BOOKINGS_CUSTOMERS);
  const painted = new Date("2026-10-09T06:00Z");
  const { departmentId, zoneId: inside, dinnerPeriod } = await setsDepartment(venue, painted);
  const { terrace, tables } = await inTx(venue, async (tx) => {
    const dinner = eq(menuPeriods.id, dinnerPeriod);
    await tx.update(menuPeriods).set({ floorPlanSetId: null }).where(dinner);
    const week = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      weekday,
      slots: weekday === 3 ? [] : [{ periodId: dinnerPeriod, startsAt: "20:00", endsAt: "01:00" }],
    }));
    await replaceMenuWeek(tx, departmentId, week, painted, 1);
    const { id: terrace } = await createServiceZone(tx, { name: "Terrace", departmentId });
    const [type] = await tx
      .insert(tableTypes)
      .values({ departmentId, name: "Square", seats: 4, lostPerSide: 1 })
      .returning();
    const tables = new Map<string, string>();
    for (const [zoneId, name, sizes] of [
      [inside, "A", seats.inside],
      [terrace, "T", seats.terrace],
    ] as const) {
      const ref = await defaultLayout(tx, zoneId);
      const { revision } = await readLayout(tx, ref);
      const entries = sizes.map((size, i) => ({
        key: `${name}${i + 1}`,
        label: `${name}${i + 1}`,
        seats: size,
        fixed: false,
        typeId: type!.id,
        placement: { x: i * 9, y: 0, width: 8, height: 8, rotation: 0, shape: "rect" as const },
        partKeys: [],
      }));
      await saveLayout(tx, [], ref, { revision, tables: entries }, monday);
      for (const { label, liveTableId } of (await readLayout(tx, ref)).tables)
        tables.set(label, liveTableId!);
    }
    return { terrace, tables };
  });

  async function save(over = {}) {
    const doc = {
      enabled: true,
      opens: { kind: "daily" as const, days: 5 },
      lastBookingMinutes: 60,
      lastChangeMinutes: 120,
      lateMinutes: 15,
      message: {},
      ...over,
    };
    await inTx(venue, async (tx) => {
      const { revision: expectedRevision } = await readSettings(tx, ONLINE_BOOKING_SETTINGS);
      const change = { doc: { [departmentId]: doc }, expectedRevision, personId: null };
      await saveSettings(tx, ONLINE_BOOKING_SETTINGS, change);
    });
  }
  await save();

  const changes = async (tx: Transaction) =>
    (await tx.execute<{ n: number }>(sql`select total_changes() as n`)).rows[0]!.n;
  /** Every answer in this file also shows that reading it wrote nothing. */
  async function reads<T>(read: (tx: Transaction) => Promise<T>) {
    return inTx(venue, async (tx) => {
      const before = await changes(tx);
      const answer = await read(tx);
      expect(await changes(tx)).toBe(before);
      return answer;
    });
  }
  const full = ({ party, zoneId = null, changing }: Ask) => ({
    departmentId,
    party,
    zoneId,
    changing,
  });
  return {
    venue,
    departmentId,
    room,
    inside,
    terrace,
    save,
    table: (label: string) => tables.get(label)!,
    paint: (day: string, profile: Profile = {}) =>
      inTx(venue, (tx) =>
        paintDay(tx, departmentId, day, { "20:00-01:00": { name: day, ...profile } }),
      ),
    book: (partySize: number, time: string, tableId: string | null, day = friday) =>
      inTx(venue, async (tx) =>
        seedBooking(tx, {
          ...(await bookingSlot(tx, day, time, room)),
          departmentId,
          createdBy: OPERATOR,
          partySize,
          contactName: "Lee",
          chosenBy: "waitron",
          tableId,
        }),
      ),
    day: (ask: Ask, day = friday, now = monday) =>
      reads((tx) => offerDay(tx, room, full(ask), day, now)),
    days: (ask: Ask, from: string, to: string): Promise<ReadonlyMap<string, string>> =>
      reads((tx) => offerDays(tx, room, full(ask), from, to, monday)),
    check: (ask: Ask, time: string, date = friday, now = monday) =>
      reads((tx) => checkOffer(tx, room, { ...full(ask), date, time }, now)),
  };
}
