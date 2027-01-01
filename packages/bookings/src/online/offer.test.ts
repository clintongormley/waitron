import { describe, expect, it } from "vitest";
import { arrangeRoom, type RoomBooking, type RoomTable } from "../arrange/arrange-room.js";
import { SAVE_STEPS } from "../settle-room.js";
import { seeded } from "../testing/seeded.js";
import {
  OFFER_STEPS,
  offerAt,
  offerTimes,
  offerWord,
  type BookingDay,
  type ChangedBooking,
  type GuestAsk,
} from "./offer.js";
import { STANDARD_PROFILE, type BookingProfile } from "./profile.js";
import { arrivalsOn } from "./refusals.js";
import { zoneLimits } from "./size-check.js";

const businessDay = "2027-01-09";
const clock = { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] };
const at = (time: string) => Date.parse(`${businessDay}T${time}+01:00`);

/** Tables written "inside 4", side by side; a table's id is its place in the list, from 1. */
const tables = (texts: string[], moveable = true): RoomTable[] =>
  texts.map((text, i) => {
    const [zoneId, seats] = text.split(" ") as [string, string];
    const beside = { across: [String(i), String(i + 2)], down: [] };
    return { id: `${i + 1}`, zoneId, seats: +seats, lostPerSide: 1, order: i, moveable, beside };
  });

type Booked = RoomBooking & ChangedBooking;

/** A booking written "2 at 21:00 on 1+2", for two hours. */
function booking(
  text: string,
  mayMove = false,
  chosenBy: Booked["chosenBy"] = mayMove ? "waitron" : "person",
): Booked {
  const [party, , time, , held] = text.split(" ") as [string, "at", string, "on", string];
  const [from, until] = [at(time), at(time) + 120 * 60_000];
  const rest = { layout: "day", zoneIds: null, zoneLimits: null, mayMove, chosenBy };
  return { id: text, party: +party, from, until, held: held.split("+"), ...rest };
}

type Rules = Partial<BookingProfile>;
const any = (guestsPerTime: number | null = null) =>
  ({ kind: "any", everyMinutes: 15, keptMinutes: 120, guestsPerTime }) as const;
const zone = (zoneId: string, sizes: (number | null)[], walkInTables = 0) => ({
  zoneId,
  sizes,
  walkInTables,
});
const both = tables(["inside 2", "terrace 2", "terrace 2"]);
const one = tables(["inside 2"]);

/** An evening with arrivals from 20:45 to 21:30, seen at noon; `later` rules from 21:15. */
function evening(
  room: RoomTable[],
  over: Partial<BookingDay> = {},
  profile: Rules = {},
  later = profile,
): BookingDay {
  const base = { ...STANDARD_PROFILE, arrivals: any(), departmentId: "restaurant", colour: "blue" };
  const day = {
    blocks: [
      { profileId: "0", startsAt: "20:45", endsAt: "21:15" },
      { profileId: "1", startsAt: "21:15", endsAt: "21:30" },
    ],
    profiles: new Map(
      [profile, later].map((rules, i) => [`${i}`, { ...base, id: `${i}`, ...rules }]),
    ),
    dayCutover: clock.dayCutover,
    endMinute: 1440,
  };
  const open = [{ periodId: "open", startsAt: "05:00", endsAt: "05:00" }];
  const arrivals = arrivalsOn(day, open, businessDay, clock.timeZone);
  return {
    day,
    arrivals,
    clock,
    settings: { enabled: true, lastBookingMinutes: 60 },
    furthest: businessDay,
    now: new Date(at("12:00")),
    bookings: [],
    busy: [],
    layouts: new Map([["day", { units: [], tables: room }]]),
    layoutOf: new Map(arrivals.map(({ time }) => [time, "day"])),
    ...over,
  };
}

/** Table 1 in use from early in the evening. */
const inUse = (until: string) => ({
  busy: [{ tableIds: ["1"], from: at("19:30"), until: at(until), party: null }],
});
const off = { settings: { enabled: false, lastBookingMinutes: 60 } };
const couple: GuestAsk = { party: 2, zoneId: null };
/** The areas offered, or why there are none. */
function areas(day: BookingDay, ask: Partial<GuestAsk> = {}, time = "21:00") {
  const arrival = day.arrivals.find((other) => other.time === time);
  const answer = offerAt(day, { ...couple, ...ask }, arrival);
  return typeof answer === "string" ? answer : answer.zoneIds;
}

describe("offerAt", () => {
  const offer = (profile?: Rules) => {
    const day = evening(both, {}, profile);
    return offerAt(day, couple, day.arrivals[1]);
  };

  it("offers the time with every area that has a table, and until when it is kept", () => {
    expect(offer()).toEqual({
      date: businessDay,
      time: "21:00",
      businessDay,
      zoneIds: ["inside", "terrace"],
      until: "23:00",
      untilAt: new Date(at("23:00")),
      sitting: false,
      asks: null,
      asksLimit: null,
      stays: false,
    });
  });

  it("has no end for the last sitting, and says why staff must accept, with its number", () => {
    const arrivals = { kind: "sittings", times: ["20:45", "21:00"] } as const;
    const accept = { kind: "sometimes", partiesOver: 1, lessThanHours: null } as const;
    const untilAt = new Date("2027-01-10T05:00+01:00");
    const expected = { until: null, untilAt, sitting: true, asks: "partySize", asksLimit: 1 };
    expect(offer({ arrivals, accept })).toMatchObject(expected);
  });

  const onTerrace = { bookings: [booking("2 at 20:30 on 2")] };
  const terrace = (couples: number | null, walkInTables = 0) => ({
    zones: [zone("inside", [null, null]), zone("terrace", [null, couples], walkInTables)],
  });

  it.each<[string, string, Partial<BookingDay>, Rules?]>([
    ["terrace", "a booking has its table", { bookings: [booking("2 at 20:30 on 1")] }],
    ["terrace", "a party is at its table now", inUse("21:30")],
    ["inside", "it has as many couples as it takes", onTerrace, terrace(1)],
    ["inside", "its last table is kept for walk-ins", onTerrace, terrace(null, 1)],
  ])("offers only the %s where in the other area %s", (expected, _, over, profile) => {
    expect(areas(evening(both, over, profile))).toEqual([expected]);
  });

  it("offers only the area asked for, and is full where that has no table", () => {
    const day = evening(both, inUse("21:30"));
    expect(areas(evening(both), { zoneId: "terrace" })).toEqual(["terrace"]);
    expect(areas(day, { zoneId: "inside" })).toBe("full");
  });

  it("gives a big party joined tables, or tables that already stand together", () => {
    const units = [{ tableIds: ["8", "9"], zoneId: "garden", seats: 6, order: 9 }];
    const room = { units, tables: tables(["inside 4", "terrace 4", "terrace 4"]) };
    const day = evening([], { layouts: new Map([["day", room]]) });
    expect(areas(day, { party: 6 })).toEqual(["terrace", "garden"]);
  });

  it.each([true, false])("moves another booking to make room only if it may: %s", (mayMove) => {
    const bookings = [booking("2 at 20:30 on 2", mayMove)];
    const day = evening(tables(["inside 2", "inside 4"]), { bookings });
    expect(areas(day, { party: 4 })).toEqual(mayMove ? ["inside"] : "full");
  });

  it("uses the layout in force at the arrival", () => {
    const night = { units: [], tables: tables(["terrace 2"]) };
    const layouts = new Map(Object.entries({ day: { units: [], tables: one }, night }));
    const layoutOf = new Map(Object.entries({ "21:00": "day", "21:15": "night" }));
    const day = evening([], { layouts, layoutOf });
    expect(areas(day)).toEqual(["inside"]);
    expect(areas(day, {}, "21:15")).toEqual(["terrace"]);
  });

  it("counts the guests arriving at that time, and no others", () => {
    const bookings = [booking("1 at 20:45 on 2"), booking("2 at 21:00 on 3")];
    const day = evening(both, { bookings }, { arrivals: any(4) });
    expect(areas(day)).toEqual(["inside"]);
    expect(areas(day, { party: 1 }, "21:15")).toEqual(["inside"]);
    expect(areas({ ...day, bookings: [...bookings, booking("1 at 21:00 on 9")] })).toBe("full");
  });

  it("gives another refusal before it looks for a table", () => {
    expect(areas(evening([], off))).toBe("off");
    expect(areas(evening([]), {}, "21:07")).toBe("not_open");
  });
});

const ours = booking("2 at 21:00 on 2", true);
const asks = ["2 at 21:15", "3 at 21:15", "3 at 21:00"];
it.each(asks)("on a full night, takes %s as a change but not as a new booking", (text) => {
  const [party, time] = [+text[0]!, text.slice(-5)];
  const zones = [zone("inside", [1, 1, 1], 1)];
  const bookings = [booking("1 at 21:00 on 1"), ours];
  const room = tables(["inside 2", "inside 4", "inside 2"]);
  const night = evening(room, { bookings }, { arrivals: any(4), zones });
  expect(areas(night, { party, changing: ours }, time)).toEqual(["inside"]);
  expect(areas(night, { party }, time)).toBe("full");
});

it("a changed booking keeps joined tables that Waitron would not choose", () => {
  const joined = booking("5 at 21:00 on 1+2", true);
  const night = evening(tables(["inside 4", "inside 4"], false), { bookings: [joined] });
  expect(areas(night, { party: 6, changing: joined })).toEqual(["inside"]);
  const early = booking("5 at 18:00 on 1+2", true);
  expect(areas({ ...night, bookings: [early] }, { party: 6, changing: early })).toBe("full");
});

describe("the table a changed booking holds", () => {
  const room = tables(["inside 2", "inside 4", "terrace 4", "inside 4", "inside 2"]);
  const byWaitron = (text: string) => booking(text, false, "waitron");
  /** One party of each size is the most inside, and one of two and one of three are there. */
  const night = (mine: Booked, over: Partial<BookingDay> = {}, size: number | null = 1) => {
    const bookings = [booking("2 at 21:00 on 1"), booking("3 at 21:00 on 4"), mine];
    const zones = [zone("inside", [null, size, size], 2), zone("terrace", [])];
    return evening(room, { bookings, ...over }, { zones });
  };
  const later = (day: BookingDay, changing: Booked, ask: Partial<GuestAsk> = {}) =>
    areas(day, { changing, ...ask }, "21:15");
  const chosen = booking("2 at 21:00 on 2");

  it.each<[string, Booked]>([
    ["Waitron chose for a stay that meets the new one", ours],
    ["Waitron chose, too late to move it", byWaitron("2 at 21:00 on 2")],
    ["Waitron chose for a stay that ends a little into the new one", byWaitron("2 at 19:30 on 2")],
    ["a person chose", chosen],
    ["a person chose for another time", booking("2 at 18:00 on 2")],
  ])("is kept over every number that limits its area, where it is one %s", (_, mine) => {
    const day = night(mine);
    expect(later(day, mine)).toEqual(["inside", "terrace"]);
    expect(later(day, mine, { party: 3 })).toEqual(["inside", "terrace"]);
    expect(later(day, mine, { zoneId: "inside" })).toEqual(["inside"]);
  });

  it("is kept on another day only where a person chose it", () => {
    const mine = { ...chosen, from: chosen.from - 86_400_000, until: chosen.until - 86_400_000 };
    const day = night(booking("2 at 18:00 on 2"));
    expect(later(day, mine)).toEqual(["inside", "terrace"]);
    expect(later(day, { ...mine, chosenBy: "waitron" })).toEqual(["terrace"]);
  });

  const [ended, small] = [byWaitron("2 at 19:15 on 2"), booking("2 at 21:00 on 5")];
  const astride = { ...chosen, held: ["2", "3"] };
  const part = { tableIds: ["2"], from: at("23:00"), until: at("23:30"), party: null };
  it.each<[string, BookingDay, Booked, Partial<GuestAsk>?]>([
    ["Waitron chose it, for a stay that ends as the new one starts", night(ended), ended],
    ["it is taken for a part of the new stay", night(chosen, { busy: [part] }), chosen],
    ["its area takes no such party", night(chosen, {}, 0), chosen],
    ["it is too small", night(small), small, { party: 3 }],
    ["a part of it is in another area", night(astride), astride],
  ])("gives no right to its area where %s", (_, day, mine, ask) => {
    expect(later(day, mine, ask)).toEqual(["terrace"]);
  });

  it("gives way to another when it is too small", () => {
    const day = evening(tables(["inside 4", "inside 2"], false), { bookings: [chosen] });
    expect(areas(day, { party: 4, changing: chosen })).toEqual(["inside"]);
    expect(areas({ ...day, ...inUse("21:30") }, { party: 4, changing: chosen })).toBe("full");
  });
});

it("gives the times of a day that are offered, in order", async () => {
  const offered = await offerTimes(evening(one, inUse("21:00")), couple);
  expect(offered.map(({ time }) => time)).toEqual(["21:00", "21:15", "21:30"]);
});

it("gives the times that staff would have to accept as a change, and why", async () => {
  const day = evening(one, {}, { accept: { kind: "always" } });
  const offered = await offerTimes(day, { ...couple, changing: ours });
  expect(offered.map(({ asks }) => asks)).toEqual(Array(4).fill("always"));
});

describe("offerWord", () => {
  const taken = { bookings: [booking("2 at 21:00 on 1")] };
  const noCouples = { zones: [zone("inside", [null, 0])] };
  const terrace4 = { party: 4, zoneId: "terrace" };
  const always = { accept: { kind: "always" } } as const;
  const tooLate = (time: string) => ({ now: new Date(at(time)) });
  // Neither table can be moved, so only staff can join them.
  const joined = booking("6 at 21:00 on 1+2");
  const pair = evening(tables(["inside 4", "inside 4"], false), inUse("23:59"));

  it.each<[string, string, BookingDay, Partial<GuestAsk>?]>([
    ["open", "a time is free", evening(one, inUse("21:00"))],
    ["full", "every table is booked", evening(one, taken)],
    ["full", "every table is in use", evening(one, inUse("23:59"))],
    ["full", "only some times could take the party", evening(one, taken, {}, noCouples)],
    ["full", "the first times could not take the party", evening(one, taken, noCouples, {})],
    ["open", "staff must accept any change", evening(one, {}, always), { changing: ours }],
    ["full", "one of its joined tables is in use", pair, { party: 6, changing: joined }],
    ["too_many", "only staff could join tables for a new booking", pair, { party: 6 }],
    ["too_many", "no table is big enough", evening(one, taken), { party: 5 }],
    ["too_many", "no zone takes the party", evening(one, {}, noCouples)],
    ["too_many", "that area is too small", evening(tables(["inside 4", "terrace 2"])), terrace4],
    ["too_many", "walk-ins keep it all", evening(one, {}, { zones: [zone("inside", [], 1)] })],
    ["too_many", "times left take no couples", evening(one, tooLate("20:01"), {}, noCouples)],
    ["closed", "nobody can arrive", evening(one, { arrivals: [] })],
    ["closed", "it is too late for all", evening(one, tooLate("21:00"))],
    ["closed", "the day is not open yet", evening(one, { furthest: "2027-01-08" })],
    ["closed", "online booking is off", evening(one, off)],
  ])("is %s when %s", async (expected, _, day, ask) => {
    expect(await offerWord(day, { ...couple, ...ask })).toBe(expected);
  });

  it("looks no further than the first free time", async () => {
    const day = evening(one, inUse("21:00"));
    const [busy, free, next] = day.arrivals.map((arrival) => ({ ...arrival }));
    Object.defineProperty(next, "at", { get: () => expect.fail("looked further") });
    expect(await offerWord({ ...day, arrivals: [busy!, free!, next!] }, couple)).toBe("open");
  });
});

it.each([offerTimes, offerWord])("gives way to a timer that is due: %o", async (answer) => {
  let ran = false;
  setTimeout(() => (ran = true));
  const due = performance.now() + 5;
  while (performance.now() < due);
  await answer(evening(one, inUse("21:00")), couple);
  expect(ran).toBe(true);
});

function crowded(pick: (n: number) => number) {
  const zoneIds = ["inside", "terrace"];
  const room = tables(
    Array.from({ length: 6 + pick(9) }, (_, i) => `${zoneIds[i % 2]} ${2 + 2 * pick(3)}`),
  );
  const waiting = Array.from({ length: 5 + pick(12) }, (_, i) => ({
    ...booking(`${1 + pick(6)} at ${19 + pick(4)}:${3 * pick(2)}0 on x`, pick(5) > 0),
    id: String(i),
    held: [] as readonly string[],
  }));
  const sizes = () => Array.from({ length: 12 }, () => [null, null, 1, 2][pick(4)]!);
  const zones = zoneIds.map((zoneId) => zone(zoneId, sizes(), pick(2)));
  const day = evening(room, {}, pick(2) ? { zones } : {});
  const settled = { ...day, bookings: waiting, walkInTables: new Map(), wanted: null, steps: 2000 };
  const { changes } = arrangeRoom(settled);
  return { ...day, bookings: waiting.map((b) => ({ ...b, held: changes.get(b.id) ?? [] })) };
}

/** `day` as the save asks for a table: for one booking, in one area. */
const saved = (day: BookingDay, wanted: RoomBooking, { zones }: BookingProfile) =>
  arrangeRoom({
    ...day,
    bookings: [...day.bookings.filter(({ id }) => id !== wanted.id), wanted],
    walkInTables: new Map(zones?.map(({ zoneId, walkInTables }) => [zoneId, walkInTables])),
    wanted: wanted.id,
    steps: SAVE_STEPS,
  });

it("offers nothing that the save's steps do not find, on 200 evenings", () => {
  const pick = seeded(1013);
  let [offered, full] = [0, 0];
  for (let evenings = 0; evenings < 200; evenings++) {
    const [day, party] = [crowded(pick), 1 + pick(10)];
    const changing = pick(2) ? day.bookings[pick(day.bookings.length)] : undefined;
    for (const arrival of day.arrivals) {
      const answer = offerAt(day, { party, zoneId: null, changing }, arrival);
      if (answer === "full") full++;
      if (typeof answer === "string") continue;
      const wanted = {
        id: changing?.id ?? "new",
        party,
        from: arrival.at.getTime(),
        until: answer.untilAt.getTime(),
        layout: "day",
        zoneLimits: zoneLimits(arrival.profile, party),
        held: changing?.held ?? [],
      };
      for (const zoneId of answer.zoneIds) {
        offered++;
        // A change first tries the tables it holds.
        const found = (changing ? [false, true] : [true]).some(
          (mayMove) => saved(day, { ...wanted, zoneIds: [zoneId], mayMove }, arrival.profile).found,
        );
        expect(found, `evening ${evenings}`).toBe(true);
      }
    }
  }
  expect(Math.min(offered, full)).toBeGreaterThan(200);
});

it("offers for a whole day what each of its arrivals is offered by itself", async () => {
  const pick = seeded(6);
  for (let evenings = 0; evenings < 50; evenings++) {
    const [day, party] = [crowded(pick), 1 + pick(6)];
    for (const changing of [undefined, day.bookings[pick(day.bookings.length)]]) {
      const ask = { party, zoneId: null, changing };
      const alone = day.arrivals.map((arrival) => offerAt(day, ask, arrival));
      const offered = alone.filter((answer) => typeof answer !== "string");
      expect(await offerTimes(day, ask), `evening ${evenings}`).toEqual(offered);
    }
  }
});

it("the save searches at least as far as the offer", () => {
  expect(SAVE_STEPS).toBeGreaterThanOrEqual(OFFER_STEPS);
});
