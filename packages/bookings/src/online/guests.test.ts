import {
  departments,
  menuPeriods,
  menus,
  seasons,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { seedVenue, seedZone } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { BookingRead, BookingRoom, BookingTime, GuestTimeAsk } from "@waitron/module";
import { readSeasons, replaceMenuWeek, seasonOn, weekdayOf } from "@waitron/venue-service";
import { expect, it } from "vitest";
import { bookingTables } from "../schema/bookings.js";
import { keptFor, offerArea, paintDay, sittings } from "../testing/booking-slot.js";
import { BOOKINGS_TEST_MIGRATIONS } from "../testing/migrations.js";
import { at, businessDay, oneTable } from "../testing/one-table.js";
import { saveOnlineSettings } from "../testing/online-settings.js";
import { BOOKINGS_GUEST_SAVES as saves } from "./guest-booking.js";
import { bookingGuests } from "./guests.js";
import type { OnlineBookingSettings } from "./settings.js";

const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS });
const now = at("12:00");
const saturday = "2027-01-09";
const content = { defaultLanguage: "en", languages: ["en", "ca"] };

/** One table for four, open for lunch and dinner on the weekday and in the season of `day`. */
async function restaurant(tx: Transaction, day: string) {
  await seedVenue(tx, { timeZone: "UTC" });
  await tx.insert(seasons).values([
    { name: "Winter", startsOn: "01-01" },
    { name: "Spring", startsOn: "02-20" },
  ]);
  const { room: bare, ask, zoneId, id: tableId, book } = await oneTable(tx);
  const { departmentId } = ask;
  const { id: terrace } = await seedZone(tx, { name: "Terrace", departmentId });
  await offerArea(tx, departmentId, zoneId, day);
  const [menu] = await tx.insert(menus).values({ name: "Food" }).returning();
  const slots: { periodId: string; startsAt: string; endsAt: string }[] = [];
  for (const [name, startsAt, endsAt] of [
    ["Lunch", "13:00", "16:00"],
    ["Dinner", "20:00", "01:00"],
  ] as const) {
    const values = { departmentId, name, menuId: menu!.id };
    const [period] = await tx.insert(menuPeriods).values(values).returning();
    slots.push({ periodId: period!.id, startsAt, endsAt });
  }
  const week = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
    weekday,
    slots: weekday === weekdayOf(day) ? slots : [],
  }));
  const { id: seasonId } = seasonOn(await readSeasons(tx), day)!;
  await replaceMenuWeek(tx, departmentId, week, now, 1, { seasonId });
  const zones = [
    { id: zoneId, name: "Dining", tables: [] },
    { id: terrace, name: "Terrace", tables: [] },
  ];
  const room: BookingRoom = {
    ...bare,
    async arrival(_, { date, time }) {
      const instant = new Date(`${date}T${time}Z`);
      return {
        instant,
        businessDay: new Date(+instant - 6 * 60 * 60_000).toISOString().slice(0, 10),
      };
    },
    day: async () => ({
      periods: [
        { name: "Lunch", startsAt: at("13:00"), endsAt: at("16:00"), zones },
        { name: "Dinner", startsAt: at("20:00"), endsAt: new Date("2027-01-09T01:00Z"), zones },
      ],
      zones,
    }),
  };
  const settings = (doc: Record<string, Partial<OnlineBookingSettings>>) =>
    saveOnlineSettings(tx, doc);
  await settings({ [departmentId]: { address: "room" } });
  const read = (kind: BookingRead["kind"], over: Partial<BookingRead> = {}) =>
    bookingGuests(tx, room, now, { kind, party: 2, ...over }, content);
  const days = (from: string, to: string, over: Partial<BookingRead> = {}) =>
    read("days", { from, to, ...over });
  const times = async (over: Partial<BookingRead> = {}) => {
    const rows = (await read("times", { day: businessDay, ...over })) as readonly BookingTime[];
    return rows.map(({ time }) => time);
  };
  const ask2 = (over: Partial<GuestTimeAsk> = {}): GuestTimeAsk => ({
    departmentId,
    party: 2,
    zoneId: null,
    date: businessDay,
    time: "21:00",
    ...over,
  });
  return {
    departmentId,
    zoneId,
    terrace,
    settings,
    read,
    days,
    times,
    check: (over?: Partial<GuestTimeAsk>) => saves.checkOffer(tx, room, ask2(over), now),
    paint: (hours: Parameters<typeof paintDay>[3]) => paintDay(tx, departmentId, day, hours),
    async take(time: string) {
      const bookingId = await book(time);
      await tx.insert(bookingTables).values({ bookingId, tableId, position: 0 });
      return bookingId;
    },
  };
}

const inRestaurant = (
  run: (r: Awaited<ReturnType<typeof restaurant>>, tx: Transaction) => Promise<void>,
  day = businessDay,
) => withTransaction(suite.db, async (tx) => run(await restaurant(tx, day), tx));

it("answers every day asked for: one that is over or not served as closed, one with its only table taken as full", () =>
  inRestaurant(async ({ days, times, check, paint, take }) => {
    await paint({ "21:00-21:30": sittings("21:00") });
    expect(await days("2027-01-07", "2027-01-15")).toEqual({
      "2027-01-07": "closed",
      [businessDay]: "open",
      [saturday]: "closed",
      "2027-01-10": "closed",
      "2027-01-11": "closed",
      "2027-01-12": "closed",
      "2027-01-13": "closed",
      "2027-01-14": "closed",
      "2027-01-15": "open",
    });
    expect(await days("2027-01-01", "2027-01-02")).toEqual({
      "2027-01-01": "closed",
      "2027-01-02": "closed",
    });
    expect(await times({ day: saturday })).toEqual([]);
    expect(await check({ date: saturday })).toBe("not_open");

    const changing = await take("21:00");
    expect(await days(businessDay, businessDay)).toEqual({ [businessDay]: "full" });
    expect(await times()).toEqual([]);
    expect(await check()).toBe("full");
    expect(await days(businessDay, businessDay, { changing })).toEqual({ [businessDay]: "open" });
    expect(await times({ changing })).toEqual(["21:00"]);
    expect(await check({ changing })).toMatchObject({ stays: true });
  }));

it("shows each time with its service, its half of the day and how long the table is kept", () =>
  inRestaurant(async ({ read, paint, zoneId }) => {
    await paint({ "13:00-13:30": keptFor(90), "20:00-01:00": sittings("20:00", "00:30") });
    const table = { businessDay, zoneIds: [zoneId], asks: null, asksLimit: null, stays: false };
    const lunch = { ...table, date: businessDay, period: "Lunch", part: "afternoon" };
    const dinner = { ...table, period: "Dinner", part: "evening", sitting: true };
    expect(await read("times", { day: businessDay })).toMatchObject([
      { ...lunch, time: "13:00", until: "14:30", open_ended: false, sitting: false },
      { ...lunch, time: "13:30", until: "15:00", open_ended: false, sitting: false },
      { ...dinner, date: businessDay, time: "20:00", until: "00:30", open_ended: false },
      { ...dinner, date: saturday, time: "00:30", until: null, open_ended: true },
    ]);
  }));

it("shows guests only the areas they can book, and the largest party one of them takes", () =>
  inRestaurant(async ({ read, paint, zoneId, terrace, days, check }) => {
    const sizes = [null, null, null, 0];
    await paint({ "13:00-23:30": { zones: [{ zoneId, sizes, walkInTables: 0 }] } });
    expect(await read("place")).toMatchObject({
      zones: [{ id: zoneId, name: "Dining" }],
      largestParty: 3,
    });
    expect(await days(businessDay, businessDay, { zone: terrace })).toEqual({
      [businessDay]: "too_many",
    });
    expect(await check({ zoneId: terrace })).toBe("too_many");
  }));

it("opens the first department that takes bookings, and lists the one asked for first though it is off", () =>
  inRestaurant(async ({ read, settings, departmentId }, tx) => {
    const values = { name: "Bar", tradingName: "Bar" };
    const [bar] = await tx.insert(departments).values(values).returning();
    const message = { en: "See you soon" };
    const off = { enabled: false, address: "room", message };
    const both = (on: boolean) =>
      settings({ [departmentId]: off, [bar!.id]: { address: "bar", enabled: on } });
    await both(true);
    const barRow = { name: "Bar", address: "bar", today: businessDay, nextForTwo: null };
    expect(await read("page")).toMatchObject({
      departmentId: bar!.id,
      departments: [barRow],
      state: "on",
      message: "",
    });
    expect(await read("place", { address: "room", language: "ca" })).toMatchObject({
      departmentId,
      departments: [{ address: "room", nextForTwo: null }, barRow],
      state: "off",
      message: "See you soon",
    });
    expect(await read("place", { address: "elsewhere" })).toBeNull();
    await both(false);
    expect(await read("page")).toMatchObject({ departmentId, state: "off" });
  }));

it("finds the next time for two beyond a month ahead, but none past the last day open to guests", () =>
  inRestaurant(async ({ read, settings, departmentId }) => {
    const next = async (days: number) => {
      await settings({ [departmentId]: { address: "room", opens: { kind: "daily", days } } });
      return read("page");
    };
    expect(await next(49)).toMatchObject({
      furthest: "2027-02-26",
      next: { at: "2027-01-09T06:00:00.000Z", from: "2027-02-27", to: "2027-02-27" },
      departments: [{ nextForTwo: { date: "2027-02-26", time: "13:00" } }],
    });
    expect(await next(48)).toMatchObject({ departments: [{ nextForTwo: null }] });
  }, "2027-02-26"));
