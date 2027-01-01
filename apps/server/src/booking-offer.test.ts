import { createPublicMenuView } from "./customer-menu-public-view.js";
import { createCustomerMenuApp } from "./customer-menu-public.js";
import { guestBuild } from "./testing/guest-build.js";
import { ALL_MODULES } from "./modules.js";
import { sql, eq } from "drizzle-orm";
import { expect, it } from "vitest";
import {
  departments,
  menus,
  VENUE_SETTINGS,
  menuPeriods,
  parties,
  readSettings,
  saveSettings,
  tableTypes,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  bookings,
  bookingTables,
  BOOKINGS_CUSTOMERS,
  BOOKINGS_GUEST_SAVES,
  checkOffer,
  offerDay,
  offerDays,
  ONLINE_BOOKING_SETTINGS,
  settleBookingDays,
} from "@waitron/bookings";
import { bookingSlot, paintDay, seedBooking } from "@waitron/bookings/testing/booking-slot.js";
import { seeded } from "@waitron/bookings/testing/seeded.js";
import {
  createDepartment,
  createServiceZone,
  replaceMenuWeek,
  saveSpecialDay,
} from "@waitron/venue-service";
import { readLayout, saveLayout } from "./floor-plan.js";
import { moduleCoreServices } from "./parties.js";
import { defaultLayout } from "./testing/floor-sets.js";
import { setsDepartment } from "./testing/floor-today-venue.js";
import { inTx, OPERATOR, seat, setupPartyVenue } from "./testing/party-venue.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

const monday = new Date("2026-10-12T10:00Z");
const friday = "2026-10-16";
type Profile = NonNullable<Parameters<typeof paintDay>[3][string]>;
type Ask = { party: number; zoneId?: string | null; changing?: string };

/** A restaurant open every evening from 20:00 to 01:00 except on Wednesday, seen on Monday. */
async function restaurant(seats: { inside: number[]; terrace: number[] }) {
  const venue = await setupPartyVenue(suite.db);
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
    days: (ask: Ask, from: string, to: string) =>
      reads((tx) => offerDays(tx, room, full(ask), from, to, monday)),
    check: (ask: Ask, time: string, date = friday, now = monday) =>
      reads((tx) => checkOffer(tx, room, { ...full(ask), date, time }, now)),
  };
}

const couple = { party: 2 };

it("takes guests only when the department is open, up to the furthest day", async () => {
  const r = await restaurant({ inside: [4], terrace: [] });
  for (const day of [13, 14, 15, 16, 17, 18]) await r.paint(`2026-10-${day}`);
  const holiday = {
    name: "Holiday",
    repeatsYearly: false,
    dates: [{ date: "2026-10-15", closedAllDay: true }],
    paint: [],
  };
  await inTx(r.venue, (tx) => saveSpecialDay(tx, null, holiday, monday, 1));
  expect([...(await r.days(couple, "2026-10-13", "2026-10-19"))]).toEqual([
    ["2026-10-13", "open"],
    ["2026-10-14", "closed"],
    ["2026-10-15", "closed"],
    ["2026-10-16", "open"],
    ["2026-10-17", "open"],
    ["2026-10-18", "closed"],
    ["2026-10-19", "closed"],
  ]);
  for (const closed of ["2026-10-14", "2026-10-15", "2026-10-18"]) {
    expect(await r.day(couple, closed)).toEqual([]);
    expect(await r.check(couple, "21:00", closed)).toBe("not_open");
  }
  expect(await r.check(couple, "21:00", "2026-10-17")).toMatchObject({ zoneIds: [r.inside] });
  expect(await r.check(couple, "21:00", "2026-02-30")).toBe("not_open");
  await r.save({ enabled: false });
  expect(await r.check(couple, "21:00")).toBe("off");
  expect(await r.days(couple, friday, friday)).toEqual(new Map([[friday, "closed"]]));
});

it("takes a booking until its exact notice, and one after midnight for the evening before", async () => {
  const r = await restaurant({ inside: [4], terrace: [] });
  await r.paint(friday);
  const last = new Date("2026-10-16T18:00Z");
  expect(await r.check(couple, "21:00", friday, last)).toMatchObject({ until: "23:00" });
  expect(await r.check(couple, "21:00", friday, new Date(+last + 1))).toBe("too_late");
  const late = await r.check(couple, "00:30", "2026-10-17");
  expect(late).toMatchObject({ businessDay: friday, date: "2026-10-17", time: "00:30" });
  const evening = await r.day(couple);
  expect(evening.map(({ time }) => time).join(" ")).toBe(
    "20:00 20:30 21:00 21:30 22:00 22:30 23:00 23:30 00:00 00:30",
  );
  expect(evening.at(-1)).toEqual(late);
});

it("offers an area only with a table or a join for the party, and none in use then", async () => {
  const r = await restaurant({ inside: [4, 4], terrace: [4] });
  await r.paint(friday);
  await r.paint("2026-10-12");
  expect(await r.check({ party: 4 }, "21:00")).toMatchObject({ zoneIds: [r.inside, r.terrace] });
  expect(await r.check({ party: 6 }, "21:00")).toMatchObject({ zoneIds: [r.inside] });
  expect(await r.check({ party: 6, zoneId: r.terrace }, "21:00")).toBe("full");
  const elsewhere = { party: 2, zoneId: r.venue.tables.zoneId };
  expect(await r.check(elsewhere, "21:00")).toBe("too_many");
  expect(await r.days(elsewhere, friday, friday)).toEqual(new Map([[friday, "too_many"]]));

  const { partyId } = await seat(r.venue, r.table("T1"), 2);
  const satDownAt = "2026-10-12T17:30:00.000Z";
  await inTx(r.venue, (tx) => tx.update(parties).set({ satDownAt }).where(eq(parties.id, partyId)));
  const outside = { party: 2, zoneId: r.terrace };
  const tonight = await r.day(outside, "2026-10-12", new Date("2026-10-12T17:31Z"));
  expect(tonight[0]!.time).toBe("21:30");
});

it("keeps a changed booking its table on a full night, and adds a guest unless staff would have to accept", async () => {
  const r = await restaurant({ inside: [2, 4, 2], terrace: [] });
  await r.paint(friday, {
    arrivals: { kind: "any", everyMinutes: 15, keptMinutes: 120, guestsPerTime: 4 },
    zones: [{ zoneId: r.inside, sizes: [1, 1, 1, 1], walkInTables: 1 }],
    accept: { kind: "sometimes", partiesOver: 3, lessThanHours: null },
  });
  await r.book(1, "21:00", r.table("A1"));
  const ours = await r.book(2, "21:00", r.table("A2"));
  const later = { time: "21:15", zoneIds: [r.inside], asks: null };
  expect(await r.check({ party: 3, changing: ours }, "21:15")).toMatchObject(later);
  expect(await r.check({ party: 3 }, "21:15")).toBe("full");
  const four = { party: 4, changing: ours };
  const asked = { time: "21:15", asks: "partySize", asksLimit: 3 };
  expect(await r.day(four)).toContainEqual(expect.objectContaining(asked));
  expect(await r.check(four, "21:15")).toMatchObject({ asks: "partySize", asksLimit: 3 });
  expect(await r.check({ party: 4 }, "21:15")).toBe("full");

  await r.book(2, "21:00", r.table("A3"));
  expect(await r.check({ party: 2 }, "21:15")).toBe("full");
  expect(await r.check({ party: 2, changing: ours }, "21:15")).toMatchObject(later);
  expect(await r.check(four, "21:00")).toBe("full");
});

it("keeps the table a person chose on another day too, and knows only the department's bookings", async () => {
  const r = await restaurant({ inside: [2, 4], terrace: [] });
  const saturday = "2026-10-17";
  const zones = [{ zoneId: r.inside, sizes: [null, 1], walkInTables: 0 }];
  const accept = { kind: "always" } as const;
  await r.paint(friday);
  await r.paint(saturday, { zones });
  await r.book(2, "21:00", r.table("A1"), saturday);
  const ours = await r.book(2, "21:00", r.table("A2"));
  const change = { party: 2, changing: ours };
  const word = () => r.days(change, saturday, saturday);
  expect(await r.check(change, "21:00", saturday)).toBe("full");
  await suite.db.update(bookings).set({ chosenBy: "person" }).where(eq(bookings.id, ours));
  expect(await r.check(change, "21:00", saturday)).toMatchObject({ zoneIds: [r.inside] });
  expect((await r.day(change, saturday)).map(({ time }) => time)).toContain("21:00");
  expect(await word()).toEqual(new Map([[saturday, "open"]]));

  await r.paint(saturday, { name: "Asks", zones, accept });
  expect(await r.check(change, "21:00", saturday)).toMatchObject({
    asks: "always",
    asksLimit: null,
  });
  const elsewhere = await inTx(r.venue, (tx) => createDepartment(tx, { name: "Bar" }));
  await suite.db.update(bookings).set({ departmentId: elsewhere.id }).where(eq(bookings.id, ours));
  expect(await r.check(change, "21:00", saturday)).toBe("full");
  expect(await r.check(change, "23:00", saturday)).toMatchObject({ asks: "always" });
});

it("takes a cancelled booking's id for that of a new booking", async () => {
  const r = await restaurant({ inside: [2, 4], terrace: [] });
  await r.paint(friday, { zones: [{ zoneId: r.inside, sizes: [null, 1], walkInTables: 0 }] });
  await r.book(2, "21:00", r.table("A1"));
  const ours = await r.book(2, "21:00", r.table("A2"));
  const change = { party: 2, changing: ours };
  expect(await r.check(change, "21:00")).toMatchObject({ zoneIds: [r.inside] });
  await suite.db.update(bookings).set({ status: "cancelled" }).where(eq(bookings.id, ours));
  expect(await r.check(change, "21:00")).toBe("full");
});

it("counts the guests and the table of a request nobody has answered", async () => {
  const r = await restaurant({ inside: [2, 4], terrace: [4] });
  const saturday = "2026-10-17";
  await r.paint(friday, {
    arrivals: { kind: "any", everyMinutes: 15, keptMinutes: 120, guestsPerTime: 4 },
  });
  await r.paint(saturday, {
    arrivals: { kind: "sittings", times: ["21:00", "23:00"] },
    zones: [{ zoneId: r.inside, sizes: [null, 1], walkInTables: 0 }],
  });
  const request = await r.book(3, "21:00", r.table("T1"));
  const sitting = await r.book(2, "21:00", r.table("A1"), saturday);
  await suite.db.update(bookings).set({ status: "requested", chosenBy: "person" });
  expect(await r.check(couple, "21:00")).toBe("full");
  expect(await r.check(couple, "21:15")).toMatchObject({ zoneIds: [r.inside] });
  expect(await r.check({ party: 2, zoneId: r.terrace }, "21:15")).toBe("full");
  expect(await r.check(couple, "21:00", saturday)).toBe("full");
  expect(await r.check(couple, "23:00", saturday)).toMatchObject({ zoneIds: [r.inside] });

  expect(await r.check({ ...couple, changing: request }, "21:00")).toBe("full");
  expect(await r.check({ ...couple, changing: sitting }, "21:00", saturday)).toBe("full");
});

it("accepts and saves every time it offers, on 200 evenings", async () => {
  const r = await restaurant({ inside: [2, 4, 4, 2], terrace: [4, 2, 4] });
  const saturday = "2026-10-17";
  const sizes = [null, 1, 2, 1, null, 1, 1, 1];
  const zones = [r.inside, r.terrace].map((zoneId) => ({ zoneId, sizes, walkInTables: 1 }));
  const arrivals = {
    kind: "any",
    everyMinutes: 60,
    keptMinutes: 120,
    guestsPerTime: null,
  } as const;
  await r.paint(friday, { arrivals });
  await r.paint(saturday, { arrivals, zones });
  const pick = seeded(1013);
  const guest = {
    name: "Laura",
    phone: "+34 600 000 002",
    email: "laura@example.com",
    allergens: [],
    note: null,
    language: "en",
  };
  const undo = new Error("undo");
  let offered = 0;
  for (let evening = 0; evening < 200; evening++) {
    await suite.db.delete(bookingTables);
    await suite.db.delete(bookings);
    const day = pick(2) ? friday : saturday;
    const ids: string[] = [];
    for (let n = 4 + pick(8); n > 0; n--)
      ids.push(await r.book(1 + pick(6), `${20 + pick(4)}:${pick(2) * 3}0`, null, day));
    await settleBookingDays(suite.db, r.room, monday, true, new AbortController().signal);
    const zoneId = [null, r.inside, r.terrace][pick(3)]!;
    const ask = {
      party: 1 + pick(8),
      zoneId,
      changing: pick(2) ? ids[pick(ids.length)] : undefined,
    };
    const times = await r.day(ask, day);
    for (const time of times) {
      offered++;
      expect(await r.check(ask, time.time, time.date), `evening ${evening}`).toEqual(time);
    }
    if (times.length === 0) continue;
    const { date, time } = times[evening % times.length]!;
    const { changing, party } = ask;
    const wish = { party, zoneId, date, time };
    await expect(
      inTx(r.venue, async (tx) => {
        const saves = BOOKINGS_GUEST_SAVES;
        const saved = changing
          ? await saves.change(
              tx,
              changing,
              wish,
              { lastChangeMinutes: 120 },
              checkOffer,
              r.room,
              monday,
            )
          : await saves.book(
              tx,
              { ...wish, departmentId: r.departmentId, kind: "booking", guest },
              checkOffer,
              r.room,
              monday,
            );
        expect(saved, `evening ${evening}`).toEqual(
          changing ? { changed: expect.any(Boolean) } : { id: expect.any(String) },
        );
        throw undo;
      }),
    ).rejects.toBe(undo);
  }
  expect(offered).toBeGreaterThan(200);
});

it("offers the painted dinner through the installed guest reader and keeps the short link when a second room opens", async () => {
  const r = await restaurant({ inside: [4], terrace: [] });
  const reader = ALL_MODULES.find((m) => m.name === "bookings")?.bookingGuests;
  expect(reader).toBeDefined();
  const read = (ask: Parameters<NonNullable<typeof reader>>[3]) =>
    suite.db.withReadTransaction((tx) =>
      reader!(tx, r.room, monday, ask, { defaultLanguage: "en", languages: ["en"] }),
    );
  expect(await read({ kind: "page" })).toBeNull();
  await r.save({ address: "room", message: { en: "Welcome" } });
  await r.paint(friday, {
    arrivals: { kind: "any", everyMinutes: 30, keptMinutes: 120, guestsPerTime: 3 },
  });
  const ask = { address: "room", party: 2, day: friday, language: "en" };
  expect(await read({ kind: "page" })).toMatchObject({
    departments: [{ address: "room", nextForTwo: { date: friday, time: "20:00" } }],
  });
  expect(await read({ ...ask, kind: "place" })).toMatchObject({
    message: "Welcome",
    state: "on",
    today: "2026-10-12",
    furthest: "2026-10-17",
    lateMinutes: 15,
    largestParty: 3,
  });
  expect(await read({ ...ask, kind: "times", key: "unverified-key-123" })).toBe("pass.invalid");
  expect(await read({ ...ask, kind: "days", from: friday, to: friday })).toEqual({
    [friday]: "open",
  });
  expect(await read({ ...ask, kind: "times" })).toContainEqual(
    expect.objectContaining({
      time: "20:00",
      period: "Dinner",
      part: "evening",
      zoneIds: [r.inside],
      open_ended: false,
    }),
  );
  await inTx(r.venue, async (tx) => {
    const { id } = await createDepartment(tx, { name: "Bar" });
    const { doc, revision } = await readSettings(tx, ONLINE_BOOKING_SETTINGS);
    doc[id] = { ...doc[r.departmentId]!, address: "bar" };
    await saveSettings(tx, ONLINE_BOOKING_SETTINGS, {
      doc,
      expectedRevision: revision,
      personId: null,
    });
  });
  expect(await read({ kind: "page" })).toMatchObject({
    departments: expect.arrayContaining([
      expect.objectContaining({ address: "room" }),
      expect.objectContaining({ address: "bar" }),
    ]),
  });
  expect(
    await read({ ...ask, kind: "days", address: "unknown", from: friday, to: friday }),
  ).toBeNull();
  await r.save({ enabled: false, address: "room" });
  expect(await read({ ...ask, kind: "place" })).toMatchObject({ state: "off" });
  expect(await read({ ...ask, kind: "times" })).toEqual([]);
});

it("serves the short booking page and public place through the live menu, closing while the clock waits", async () => {
  const r = await restaurant({ inside: [4], terrace: [4] });
  await r.save({ address: "room", message: { en: "Welcome" } });
  await r.paint(friday, {
    largestParty: 2,
    zones: [{ zoneId: r.inside, sizes: [null, null], walkInTables: 0 }],
  });
  const privacyNoticeUrl = "https://example.com/privacy";
  await inTx(r.venue, async (tx) => {
    await tx
      .update(departments)
      .set({ receiptText: { phone: "922 123 456" } })
      .where(eq(departments.id, r.departmentId));
    await tx
      .update(menus)
      .set({ onlineEnabled: true, onlineAddress: "lunch" })
      .where(eq(menus.id, r.venue.tables.menuId));
    const { doc, revision } = await readSettings(tx, VENUE_SETTINGS);
    await saveSettings(tx, VENUE_SETTINGS, {
      doc: { ...doc, privacyNoticeUrl },
      personId: null,
      expectedRevision: revision,
    });
  });
  let waiting = false;
  const view = createPublicMenuView(suite.db, "en", undefined, undefined, {
    reader: ALL_MODULES.find((m) => m.bookingGuests)!.bookingGuests!,
    room: r.room,
    now: () => monday,
    ready: () => !waiting,
  });
  try {
    const app = createCustomerMenuApp(
      await guestBuild(),
      view,
      async () => true,
      () => {},
    );
    const page = await app.request("/book");
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('"address":"room"');
    const info = "/_book/api/place/room";
    const place = await (await app.request(info, { headers: { "accept-language": "en" } })).json();
    expect(place).toMatchObject({
      venue: {
        timeZone: "Europe/Madrid",
        phone: "922 123 456",
        address: expect.stringContaining("Madrid"),
      },
      privacyNoticeUrl,
      otherOffers: true,
      message: "Welcome",
      state: "on",
    });
    expect.soft(place).toMatchObject({ zones: [{ id: r.inside }], largestParty: 2 });
    await r.save({ address: "room", message: { es: "Default message" } });
    expect
      .soft(await (await app.request(info, { headers: { "accept-language": "en" } })).json())
      .toMatchObject({ message: "Default message" });
    expect(place).not.toHaveProperty("departmentId");
    const past = await app.request("/_book/api/times/room?party=2&day=1800-10-03");
    expect.soft(await past.json()).toEqual([]);
    const calendar = await app.request(
      "/_book/api/days/room?party=2&from=1800-10-03&to=1800-10-03",
    );
    expect.soft(await calendar.json()).toEqual({ "1800-10-03": "closed" });
    expect(
      (
        await app.request("/_book/api/times/room?party=2&day=" + friday, {
          headers: { authorization: "Bearer unverified-link-123" },
        })
      ).status,
    ).toBe(401);
    waiting = true;
    expect((await app.request(info)).status).toBe(503);
  } finally {
    view.close();
  }
});
it("lets staff read during the guest's turn", async () => {
  const r = await restaurant({ inside: [4], terrace: [] });
  await r.save({ address: "room" });
  let signalStart!: () => void;
  let release!: () => void;
  const started = new Promise<void>((resolve) => {
    signalStart = resolve;
  });
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const reader = ALL_MODULES.find((m) => m.bookingGuests)!.bookingGuests!;
  const view = createPublicMenuView(suite.db, "en", undefined, undefined, {
    reader: async (...args) => {
      signalStart();
      await held;
      return reader(...args);
    },
    room: r.room,
    now: () => monday,
    ready: () => true,
  });
  const guest = view.booking!.read({ kind: "place", address: "room" });
  await started;
  const staff = suite.db.withReadTransaction(async (tx) => {
    await readSettings(tx, ONLINE_BOOKING_SETTINGS);
    return "staff";
  });
  try {
    expect(
      await Promise.race([staff, new Promise((resolve) => setImmediate(() => resolve("waiting")))]),
    ).toBe("staff");
  } finally {
    release();
    await guest;
    expect(await staff).toBe("staff");
    view.close();
  }
});
