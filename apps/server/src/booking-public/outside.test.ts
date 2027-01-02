import { bookings, bookingTables, setPause } from "@waitron/bookings";
import { keptFor, sittings } from "@waitron/bookings/testing/booking-slot.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { asc } from "drizzle-orm";
import { beforeAll, beforeEach, expect, it, onTestFinished } from "vitest";
import { createCustomerMenuApp } from "../customer-menu-public.js";
import { ALL_MODULES } from "../modules.js";
import {
  asked,
  bookingRestaurant,
  bookingView,
  friday,
  monday,
} from "../testing/booking-restaurant.js";
import { customerMenuHttps } from "../testing/customer-menu-https.js";
import { guestBuild } from "../testing/guest-build.js";
import { inTx, OPERATOR } from "../testing/party-venue.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
});
type Restaurant = Awaited<ReturnType<typeof bookingRestaurant>>;
type Profile = NonNullable<Parameters<Restaurant["paint"]>[1]>;
const [today, tomorrow] = ["2026-10-12", "2026-10-13"];
let r: Restaurant;
beforeAll(async () => {
  r = await bookingRestaurant(suite.db, { inside: [4, 4], terrace: [4] });
  await r.save({ address: "room" });
  await r.paint(today, inside());
  await r.paint(tomorrow, inside());
});
beforeEach(async () => {
  await suite.db.delete(bookingTables);
  await suite.db.delete(bookings);
});

const origin = "https://guest.example";
const BOOK = "/_book/api/bookings";
const posted = (body: object) => ({
  method: "POST",
  headers: { origin, "content-type": "application/json" },
  body: JSON.stringify(body),
});
const stored = () => suite.db.select().from(bookings).orderBy(asc(bookings.email));

/** The guests' addresses over the real view, without the network. */
async function guest() {
  const view = bookingView(suite.db, r.room);
  onTestFinished(() => view.close());
  const app = createCustomerMenuApp(
    await guestBuild(),
    view,
    async () => true,
    () => {},
    undefined,
    async () => origin,
  );
  return async (path: string, body?: object, key?: string) => {
    const { headers, ...request } = body ? posted(body) : { headers: {} };
    const authorization = key && { authorization: `Bearer ${key}` };
    const reply = await app.request(path, {
      ...request,
      headers: { ...headers, ...authorization },
    });
    return { status: reply.status, answer: await reply.json() };
  };
}

it("gives the last table to one of two guests at once, and the other the next time", async () => {
  await r.paint(friday, { name: "Race" });
  await r.book(2, "21:00", r.table("A1"));
  // A table that staff chose is not exchanged for one on the terrace.
  await suite.db.update(bookings).set({ chosenBy: "person" });
  const { bookingGuestSaves: saves } = ALL_MODULES.find((m) => m.bookingGuestSaves)!;
  let missing = 2;
  let meet!: () => void;
  const bothHere = new Promise<void>((resolve) => (meet = resolve));
  onTestFinished(() => meet());
  const view = bookingView(suite.db, r.room, {
    saves: {
      ...saves!,
      // The first save, already inside its transaction, goes on only once the second has arrived.
      checkOffer: async (...args) => {
        await bothHere;
        return saves!.checkOffer(...args);
      },
    },
  });
  onTestFinished(() => view.close());
  const { book } = view.booking!;
  const counted = (body: unknown) => {
    if (--missing === 0) meet();
    return book(body);
  };
  const { send } = await customerMenuHttps(
    { ...view, booking: { ...view.booking!, book: counted } },
    async () => origin,
  );
  const ask = async (body: object) => {
    const reply = await send(BOOK, posted(body));
    return { status: reply.status, answer: JSON.parse(reply.body) };
  };
  const guests = ["ann", "laura"].map((name) =>
    asked({ email: `${name}@example.com`, zone: r.inside }),
  );
  const replies = await Promise.all(guests.map(ask));
  expect(replies.map(({ status }) => status).sort()).toEqual([201, 409]);
  const loser = replies.findIndex(({ status }) => status === 409);
  const { code, params } = replies[loser]!.answer.error;
  expect(code).toBe("booking.full");
  expect(params.zones).toEqual([{ id: r.terrace, name: "Terrace" }]);
  const [next] = params.times;
  expect(next).toEqual({
    businessDay: friday,
    date: friday,
    time: "23:00",
    zoneIds: [r.inside],
    until: "01:00",
    open_ended: false,
    asks: null,
    asksLimit: null,
    sitting: false,
    part: "evening",
    period: "Dinner",
  });

  const again = { ...guests[loser]!, date: next.date, time: next.time };
  expect(await ask(again)).toMatchObject({
    status: 201,
    answer: { booking: { status: "booked", time: "23:00" } },
  });
  const rows = (await stored()).filter(({ email }) => email);
  expect(rows.map(({ email, bookingTime }) => [email, bookingTime.slice(0, 5)])).toEqual(
    guests.map(({ email }, i) => [email, i === loser ? "23:00" : "21:00"]),
  );
});

interface Row {
  rule: string;
  profile: () => Profile;
  /** Guests already arriving at 21:00, each party at a table of its own inside. */
  there?: number[];
  sent?: () => object;
  answer: string | object;
  params?: object;
}
const anyTime = { kind: "any", everyMinutes: 30, keptMinutes: 120, guestsPerTime: null } as const;
const inside = (over: object = {}): Profile => ({
  zones: [{ zoneId: r.inside, sizes: [], walkInTables: 0, ...over }],
});
const sometimes = (partiesOver: number | null, lessThanHours: number | null) => (): Profile => ({
  accept: { kind: "sometimes", partiesOver, lessThanHours },
});
const full = { answer: "full", params: { times: expect.any(Array), zones: [] } };
const rows: Row[] = [
  {
    rule: "Times every",
    profile: () => ({ arrivals: { ...anyTime, everyMinutes: 60 } }),
    sent: () => ({ time: "21:30" }),
    answer: "not_open",
  },
  {
    rule: "Table kept for",
    profile: () => keptFor(90),
    answer: { status: "booked", until: "22:30", open_ended: false },
  },
  {
    rule: "Most guests per time",
    profile: () => ({ arrivals: { ...anyTime, guestsPerTime: 4 } }),
    there: [3],
    ...full,
  },
  {
    rule: "Sittings",
    profile: () => sittings("20:30", "22:45"),
    sent: () => ({ time: "20:30" }),
    answer: { status: "booked", until: "22:45", open_ended: false },
  },
  {
    rule: "Zones",
    profile: () => inside(),
    sent: () => ({ zone: r.terrace }),
    answer: "too_many",
  },
  {
    rule: "Largest party",
    profile: () => ({ largestParty: 4 }),
    sent: () => ({ party: 5 }),
    answer: "too_many",
  },
  {
    rule: "Bookings at the same time",
    profile: () => inside({ sizes: [null, 1] }),
    there: [2],
    ...full,
  },
  { rule: "Kept for walk-ins", profile: () => inside({ walkInTables: 1 }), there: [2], ...full },
  {
    rule: "Staff accept: parties over 3",
    profile: sometimes(3, null),
    sent: () => ({ party: 4 }),
    answer: "asks_staff",
    params: { asks: "partySize", asksLimit: 3 },
  },
  {
    rule: "Staff accept: less than 200 hours before",
    profile: sometimes(null, 200),
    answer: "asks_staff",
    params: { asks: "notice", asksLimit: 200 },
  },
  {
    rule: "Staff accept: always",
    profile: () => ({ accept: { kind: "always" } }),
    sent: () => ({ kind: "request" }),
    answer: { status: "requested" },
  },
];

it.each(rows)("books by the profile's rule: $rule", async (row) => {
  const { rule, profile, there = [], sent, answer, params = {} } = row;
  await r.paint(friday, { name: rule, ...profile() });
  for (const [i, party] of there.entries()) await r.book(party, "21:00", r.table(`A${i + 1}`));
  const send = await guest();
  const body = asked(sent?.());
  const reply = await send(BOOK, body);
  if (typeof answer !== "string") {
    expect(reply).toMatchObject({ status: 201, answer: { booking: answer } });
    return;
  }
  expect(reply).toEqual({
    status: 409,
    answer: { error: { code: `booking.${answer}`, params } },
  });
  expect(await stored()).toHaveLength(there.length);

  // Only the rule refused it: by the standard profile the same body is booked.
  await r.paint(friday, { name: `${rule}, standard` });
  expect(await send(BOOK, body)).toMatchObject({
    status: 201,
    answer: { booking: { status: "booked" } },
  });
});

it("keeps cancellation but refuses a move when the booked area leaves online booking", async () => {
  await r.paint(friday, { name: "Both areas" });
  const send = await guest();
  const made = await send(BOOK, asked({ zone: r.terrace }));
  expect(made.status).toBe(201);
  const { key } = made.answer as { key: string };
  await r.paint(friday, { name: "Inside only", ...inside() });
  const link = "/_book/api/booking";
  expect.soft(await send(link, undefined, key)).toMatchObject({
    status: 200,
    answer: { changeUntil: null, canCancel: true, zone: { id: r.terrace } },
  });
  const move = { party: 2, date: friday, time: "21:30", zone: null };
  expect(await send(link + "/change", move, key)).toMatchObject({
    status: 409,
    answer: { error: { code: "booking.not_changeable" } },
  });
  expect(await send(link + "/cancel", {}, key)).toMatchObject({
    status: 200,
    answer: { status: "cancelled", zone: { id: r.terrace }, time: "21:00" },
  });
});

it("lets a guest book, read, move by half an hour and cancel", async () => {
  await r.paint(friday, { name: "Visit", ...inside() });
  await r.book(2, "21:00", r.table("A1"));
  const send = await guest();
  const day = `/_book/api/times/room?party=4&day=${friday}`;
  const times = async (key?: string) => {
    const { status, answer } = await send(day, undefined, key);
    expect(status).toBe(200);
    return (answer as { time: string }[]).map(({ time }) => time);
  };
  const { zones } = (await send("/_book/api/place/room")).answer as {
    zones: { id: string; name: string }[];
  };
  const zone = zones.find(({ id }) => id === r.inside)!;
  expect(await times()).toContain("21:00");

  const made = await send(BOOK, asked({ party: 4, zone: zone.id }));
  expect(made).toEqual({
    status: 201,
    answer: {
      key: expect.any(String),
      booking: {
        status: "booked",
        name: "Laura Vega",
        party: 4,
        zone,
        businessDay: friday,
        date: friday,
        time: "21:00",
        until: "23:00",
        open_ended: false,
        part: "evening",
        arrivesAt: "2026-10-16T19:00:00.000Z",
        untilAt: "2026-10-16T21:00:00.000Z",
        changeUntil: "2026-10-16T17:00:00.000Z",
        canCancel: true,
        hasPayment: false,
        lateMinutes: 15,
        address: "room",
        department: expect.any(String),
        venue: {
          name: expect.any(String),
          phone: null,
          address: expect.any(String),
          timeZone: "Europe/Madrid",
        },
      },
    },
  });
  const { key, booking } = made.answer as { key: string; booking: object };
  const open = () => send("/_book/api/booking", undefined, key);
  expect(await open()).toEqual({ status: 200, answer: booking });

  expect(await times()).not.toContain("21:30");
  expect(await times(key)).toContain("21:30");
  const move = { party: 4, zone: zone.id, date: friday, time: "21:30" };
  const moved = {
    ...booking,
    time: "21:30",
    until: "23:30",
    arrivesAt: "2026-10-16T19:30:00.000Z",
    untilAt: "2026-10-16T21:30:00.000Z",
    changeUntil: "2026-10-16T17:30:00.000Z",
  };
  const changed = await send("/_book/api/booking/change", move, key);
  expect(changed).toEqual({ status: 200, answer: moved });
  expect(await open()).toEqual(changed);
  expect(await times()).not.toContain("21:30");

  const cancelled = await send("/_book/api/booking/cancel", {}, key);
  const gone = { ...moved, status: "cancelled", changeUntil: null, canCancel: false };
  expect(cancelled).toEqual({ status: 200, answer: gone });
  expect(await open()).toEqual(cancelled);
  expect(await times()).toEqual(expect.arrayContaining(["21:00", "21:30"]));
});

const paused = { status: 409, answer: { error: { code: "booking.paused", params: {} } } };

/** A guest booked for `date`, before staff pause today. */
async function bookedThenPaused(date: string) {
  const send = await guest();
  const made = await send(BOOK, asked({ date }));
  expect(made.status).toBe(201);
  const { key, booking } = made.answer as { key: string; booking: object };
  const pause = (on: boolean) =>
    inTx(r.venue, (tx) => setPause(tx, r.departmentId, on, { now: monday, personId: OPERATOR }));
  onTestFinished(async () => void (await pause(false)));
  await pause(true);
  const change = (over: object) =>
    send("/_book/api/booking/change", { party: 2, zone: null, time: "21:00", ...over }, key);
  const open = () => send("/_book/api/booking", undefined, key);
  const cancel = () => send("/_book/api/booking/cancel", {}, key);
  return { send, booking, change, open, cancel };
}

it("refuses a booking for today while today is paused, and takes one for tomorrow", async () => {
  const { send } = await bookedThenPaused(tomorrow);
  const before = await stored();
  expect(await send(BOOK, asked({ date: today }))).toEqual(paused);
  expect(await stored()).toEqual(before);
  expect(await send(BOOK, asked({ date: tomorrow }))).toMatchObject({
    status: 201,
    answer: { booking: { status: "booked", date: tomorrow } },
  });
});

it.each([
  ["into today", tomorrow, { date: today }],
  ["within today", today, { date: today, time: "21:30" }],
])("refuses a change %s while today is paused, and keeps the booking", async (_, date, wish) => {
  const { booking, change, open } = await bookedThenPaused(date);
  const before = [await stored(), await suite.db.select().from(bookingTables)];
  expect(await change(wish)).toEqual(paused);
  expect([await stored(), await suite.db.select().from(bookingTables)]).toEqual(before);
  expect(await open()).toEqual({ status: 200, answer: booking });
});

it("moves a booking from a paused today to tomorrow", async () => {
  const { change } = await bookedThenPaused(today);
  expect(await change({ date: tomorrow })).toMatchObject({
    status: 200,
    answer: { status: "booked", date: tomorrow, time: "21:00" },
  });
});

it("still reads and cancels a booking for today while today is paused", async () => {
  const { booking, open, cancel } = await bookedThenPaused(today);
  expect(await open()).toEqual({ status: 200, answer: booking });
  expect(await cancel()).toMatchObject({ status: 200, answer: { status: "cancelled" } });
  expect(await stored()).toMatchObject([{ status: "cancelled" }]);
});
