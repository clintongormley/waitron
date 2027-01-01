import { createCustomerMenuApp } from "./customer-menu-public.js";
import { guestBuild } from "./testing/guest-build.js";
import { ALL_MODULES } from "./modules.js";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import {
  departments,
  menus,
  VENUE_SETTINGS,
  parties,
  readSettings,
  saveSettings,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  bookings,
  bookingTables,
  BOOKINGS_GUEST_SAVES,
  ONLINE_BOOKING_PAUSE,
  ONLINE_BOOKING_SETTINGS,
  setPause,
  settleBookingDays,
} from "@waitron/bookings";
import { seeded } from "@waitron/bookings/testing/seeded.js";
import { createDepartment, saveSpecialDay } from "@waitron/venue-service";
import {
  asked,
  bookingRestaurant,
  bookingView,
  friday,
  monday,
} from "./testing/booking-restaurant.js";
import { inTx, OPERATOR, seat } from "./testing/party-venue.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

const restaurant = (seats: Parameters<typeof bookingRestaurant>[1]) =>
  bookingRestaurant(suite.db, seats);

const couple = { party: 2 };

type GuestView = Parameters<typeof bookingView>;
const guestView = (room: GuestView[1], over?: GuestView[2]) => bookingView(suite.db, room, over);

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

it("takes no booking and no change for the paused day, its hours after midnight included, but still a cancellation", async () => {
  const r = await restaurant({ inside: [4], terrace: [] });
  const [today, tomorrow] = ["2026-10-12", "2026-10-13"];
  await r.paint(today);
  await r.paint(tomorrow);
  const tonight = await r.book(2, "23:00", r.table("A1"), today);
  const next = await r.book(2, "20:00", r.table("A1"), tomorrow);
  expect(await r.check(couple, "20:30", today)).toMatchObject({ businessDay: today });
  const pause = { [r.departmentId]: { businessDay: today } };
  await inTx(r.venue, (tx) =>
    saveSettings(tx, ONLINE_BOOKING_PAUSE, { doc: pause, expectedRevision: 0, personId: null }),
  );
  expect(await r.check(couple, "20:30", today)).toBe("paused");
  expect(await r.check(couple, "20:30", today, new Date("2026-10-12T18:00Z"))).toBe("paused");
  expect(await r.check(couple, "20:10", today)).toBe("paused");
  expect(await r.check(couple, "00:30", tomorrow)).toBe("paused");
  expect(await r.check({ ...couple, changing: next }, "20:30", today)).toBe("paused");
  expect(await r.check({ ...couple, changing: tonight }, "20:30", today)).toBe("paused");
  expect(await r.check({ ...couple, changing: tonight }, "22:30", tomorrow)).toMatchObject({
    businessDay: tomorrow,
  });
  expect(await r.day(couple, today)).toEqual([]);
  expect([...(await r.days(couple, today, tomorrow))]).toEqual([
    [today, "closed"],
    [tomorrow, "open"],
  ]);
  expect(await inTx(r.venue, (tx) => BOOKINGS_GUEST_SAVES.cancel(tx, tonight, monday))).toEqual({
    freed: true,
  });
});

it("says online booking is off, or the day not open, before saying that it is paused", async () => {
  const r = await restaurant({ inside: [4], terrace: [] });
  const [closed, open] = ["2026-10-14", "2026-10-15"];
  await r.paint(closed);
  await r.paint(open);
  const answers = async (day: string) => {
    const doc = { [r.departmentId]: { businessDay: day } };
    await inTx(r.venue, async (tx) => {
      const { revision } = await readSettings(tx, ONLINE_BOOKING_PAUSE);
      const change = { doc, expectedRevision: revision, personId: null };
      await saveSettings(tx, ONLINE_BOOKING_PAUSE, change);
    });
    return r.check(couple, "21:00", day, new Date(`${day}T10:00Z`));
  };
  expect(await answers(closed)).toBe("not_open");
  expect(await answers(open)).toBe("paused");
  await r.save({ enabled: false });
  expect(await answers(open)).toBe("off");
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
  await r.save({ address: "room" });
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
          ? await saves.change(tx, changing, wish, saves.checkOffer, r.room, monday)
          : await saves.book(
              tx,
              { ...wish, departmentId: r.departmentId, kind: "booking", guest },
              saves.checkOffer,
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

it("names the nearest other times and the other areas free then", async () => {
  const r = await restaurant({ inside: [4], terrace: [4] });
  const arrivals = { kind: "any", everyMinutes: 30, keptMinutes: 30, guestsPerTime: null } as const;
  await r.paint(friday, { arrivals });
  const taken = await r.book(2, "21:00", r.table("T1"));
  const untilAt = "2026-10-16T19:30:00.000Z";
  const fixed = { untilAt, chosenBy: "person" } as const;
  await suite.db.update(bookings).set(fixed).where(eq(bookings.id, taken));
  expect(await r.check({ party: 2, zoneId: r.terrace }, "21:00")).toBe("full");
  const alternatives = (time: string, zoneId: string | null, party = 2) =>
    inTx(r.venue, (tx) => {
      const ask = { departmentId: r.departmentId, party, zoneId, date: friday, time };
      return BOOKINGS_GUEST_SAVES.alternatives(tx, r.room, ask, monday);
    });
  const inside = { id: r.inside, name: expect.any(String) };
  const rows = (zoneIds: string[], ...times: string[]) =>
    times.map((time) =>
      expect.objectContaining({ time, zoneIds, period: "Dinner", part: "evening" }),
    );

  expect(await alternatives("21:00", r.terrace)).toEqual({
    times: rows([r.terrace], "20:00", "20:30", "21:30", "22:00"),
    zones: [inside],
  });
  expect((await alternatives("21:30", r.terrace)).times).toEqual(
    rows([r.terrace], "20:00", "20:30", "22:00", "22:30"),
  );
  expect(await alternatives("21:00", null)).toEqual({
    times: rows([r.inside, r.terrace], "20:00", "20:30", "21:30", "22:00"),
    zones: [],
  });
  expect(await alternatives("21:00", null, 5)).toEqual({ times: [], zones: [] });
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

it("tells the guest that today is paused, offers tomorrow, and is on again when the day is over", async () => {
  const r = await restaurant({ inside: [4], terrace: [] });
  const [today, tomorrow] = ["2026-10-12", "2026-10-13"];
  const reader = ALL_MODULES.find((m) => m.bookingGuests)!.bookingGuests!;
  const ask = { address: "room", party: 2, day: today, from: today, to: tomorrow };
  const read = (kind: "place" | "days" | "times", now = monday) =>
    suite.db.withReadTransaction((tx) =>
      reader(tx, r.room, now, { ...ask, kind }, { defaultLanguage: "en", languages: ["en"] }),
    );
  await r.save({ address: "room" });
  await r.paint(today);
  await r.paint(tomorrow);
  expect(await read("place")).toMatchObject({
    state: "on",
    departments: [{ nextForTwo: { date: today, time: "20:00" } }],
  });
  await inTx(r.venue, (tx) =>
    setPause(tx, r.departmentId, true, { now: monday, personId: OPERATOR }),
  );
  expect(await read("place")).toMatchObject({
    state: "paused",
    departments: [{ nextForTwo: { date: tomorrow, time: "20:00" } }],
  });
  expect(await read("days")).toEqual({ [today]: "closed", [tomorrow]: "open" });
  expect(await read("times")).toEqual([]);
  expect(await read("place", new Date("2026-10-13T10:00Z"))).toMatchObject({ state: "on" });
  await r.save({ enabled: false, address: "room" });
  expect(await read("place")).toMatchObject({ state: "off" });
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
  const view = guestView(r.room, { ready: () => !waiting });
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
  const view = guestView(r.room, {
    reader: async (...args) => {
      signalStart();
      await held;
      return reader(...args);
    },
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

const twoHours = {
  arrivals: { kind: "any", everyMinutes: 30, keptMinutes: 120, guestsPerTime: null },
} as const;
async function booked(view: ReturnType<typeof guestView>, over?: object) {
  const reply = await view.booking!.book(asked(over));
  if ("error" in reply) throw new Error(JSON.stringify(reply));
  return reply;
}

it("offers a guest their own table's times by their key, and refuses a key that is not one", async () => {
  const r = await restaurant({ inside: [4], terrace: [] });
  await r.save({ address: "room" });
  await r.paint(friday, twoHours);
  let now = monday;
  const view = guestView(r.room, { now: () => now });
  try {
    const { key } = await booked(view);
    const app = createCustomerMenuApp(
      await guestBuild(),
      view,
      async () => true,
      () => {},
    );
    const get = (path: string, bearer?: string) =>
      app.request(`/_book/api/${path}`, {
        headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
      });
    const day = `times/room?party=2&day=${friday}`;
    const calendar = `days/room?party=2&from=${friday}&to=${friday}`;
    const times = async (bearer?: string) =>
      ((await (await get(day, bearer)).json()) as { time: string }[]).map(({ time }) => time);
    expect(await times()).not.toContain("21:30");
    expect(await times(key)).toContain("21:30");
    expect((await get(calendar, key)).status).toBe(200);
    const madeUp = "A".repeat(22) + key.slice(22);
    for (const path of [day, calendar]) expect((await get(path, madeUp)).status).toBe(401);

    expect(await view.booking!.book(asked())).toEqual({
      status: 409,
      error: {
        code: "booking.full",
        params: {
          times: expect.arrayContaining([
            expect.objectContaining({ time: "23:00", zoneIds: [r.inside] }),
          ]),
          zones: [],
        },
      },
    });

    now = new Date("2026-10-18T10:00Z");
    for (const path of [day, calendar]) expect((await get(path, key)).status).toBe(410);
  } finally {
    view.close();
  }
});

it("saves nothing for a guest while the box may not take payments", async () => {
  const r = await restaurant({ inside: [4], terrace: [] });
  await r.save({ address: "room" });
  await r.paint(friday, twoHours);
  let ready = true;
  const view = guestView(r.room, { ready: () => ready });
  try {
    const { key, booking } = await booked(view);
    ready = false;
    const closed = { status: 503, error: { code: "venue.unavailable", params: {} } };
    const before = await suite.db.select().from(bookings);
    const move = { party: 2, zone: null, date: friday, time: "21:30" };
    expect(await view.booking!.book(asked({ time: "23:00" }))).toEqual(closed);
    expect(await view.booking!.change(key, move)).toEqual(closed);
    expect(await view.booking!.cancel(key, {})).toEqual(closed);
    expect(await suite.db.select().from(bookings)).toEqual(before);
    ready = true;
    expect(await view.booking!.open(key)).toEqual(booking);
    expect(await view.booking!.change(key, move)).toMatchObject({ time: "21:30" });
    expect(await view.booking!.cancel(key, {})).toMatchObject({ status: "cancelled" });
  } finally {
    view.close();
  }
});

it.each([
  ["the venue's receipts when it chose none", null, null, ["es"]],
  ["the venue's own choice, its default first", ["en", "es"], "es", ["es", "en"]],
])("books in the languages the page offers: %s", async (_, chosen, standard, offered) => {
  const r = await restaurant({ inside: [4], terrace: [] });
  await r.save({ address: "room" });
  await r.paint(friday, twoHours);
  await inTx(r.venue, async (tx) => {
    const { doc, revision } = await readSettings(tx, VENUE_SETTINGS);
    await saveSettings(tx, VENUE_SETTINGS, {
      doc: { ...doc, contentLanguages: chosen, defaultContentLanguage: standard },
      personId: null,
      expectedRevision: revision,
    });
  });
  const view = guestView(r.room);
  try {
    const place = await view.booking!.read({ kind: "place", address: "room" });
    const { languages } = place as unknown as { languages: string[] };
    expect(languages.map((language) => language.split("-")[0])).toEqual(offered);
    for (const [n, language] of languages.entries())
      await booked(view, { language, time: n ? "23:00" : "21:00" });
  } finally {
    view.close();
  }
});
