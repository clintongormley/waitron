import { describe, expect, it } from "vitest";
import { arrangeRoom, type RoomTable } from "../arrange/arrange-room.js";
import { SAVE_STEPS } from "../settle-room.js";
import { seeded } from "../testing/seeded.js";
import {
  OFFER_STEPS,
  offerAt,
  offerTimes,
  offerWord,
  type BookingDay,
  type DayBooking,
  type GuestAsk,
} from "./offer.js";
import { STANDARD_PROFILE, type BookingProfile } from "./profile.js";
import { arrivalsOn } from "./refusals.js";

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

/** A booking written "2 at 21:00 on 1+2", for two hours. */
function booking(
  text: string,
  mayMove = false,
  chosenBy: DayBooking["chosenBy"] = mayMove ? "waitron" : "person",
): DayBooking {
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
      asks: null,
      asksLimit: null,
    });
  });

  it("has no end for the last sitting, and says why staff must accept, with its number", () => {
    const arrivals = { kind: "sittings", times: ["20:45", "21:00"] } as const;
    const accept = { kind: "sometimes", partiesOver: 1, lessThanHours: null } as const;
    const untilAt = new Date("2027-01-10T05:00+01:00");
    const expected = { until: null, untilAt, asks: "partySize", asksLimit: 1 };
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
    expect(areas(day, { zoneId: "gone" })).toBe("full");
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

const ours = "2 at 21:00 on 2";
const asks = ["2 at 21:15", "3 at 21:15", "3 at 21:00"];
it.each(asks)("on a full night, takes %s as a change but not as a new booking", (text) => {
  const [party, time] = [+text[0]!, text.slice(-5)];
  const zones = [zone("inside", [1, 1, 1], 1)];
  const bookings = [booking("1 at 21:00 on 1"), booking(ours, true)];
  const room = tables(["inside 2", "inside 4", "inside 2"]);
  const night = evening(room, { bookings }, { arrivals: any(4), zones });
  expect(areas(night, { party, changing: ours }, time)).toEqual(["inside"]);
  expect(areas(night, { party }, time)).toBe("full");
});

it("a changed booking keeps joined tables that Waitron would not choose", () => {
  const joined = "5 at 21:00 on 1+2";
  const night = evening(tables(["inside 4", "inside 4"], false), {
    bookings: [booking(joined, true)],
  });
  expect(areas(night, { party: 6, changing: joined })).toEqual(["inside"]);
  expect(areas({ ...night, bookings: [] }, { party: 6 })).toBe("full");
});

describe("a changed booking whose table a person chose", () => {
  const room = tables(["inside 2", "inside 2", "terrace 2"]);
  /** One couple is the most inside, and another couple sits there. */
  const night = (mine: DayBooking, over: Partial<BookingDay> = {}, couples = 1) => {
    const bookings = [booking("2 at 21:00 on 1"), mine];
    const zones = [zone("inside", [null, couples]), zone("terrace", [])];
    return evening(room, { bookings, ...over }, { zones });
  };
  const change = { changing: ours };
  const inside = { ...change, zoneId: "inside" };

  it("keeps it over a limit that binds where Waitron chooses, and may still ask for another area", () => {
    const [chosen, given] = [night(booking(ours)), night(booking(ours, true))];
    expect(areas(chosen, change, "21:15")).toEqual(["inside", "terrace"]);
    expect(areas(chosen, inside, "21:15")).toEqual(["inside"]);
    expect(areas(given, change, "21:15")).toEqual(["terrace"]);
    expect(areas(given, inside, "21:15")).toBe("full");
  });

  it.each<[string, BookingDay]>([
    ["Waitron chose it, though it is too late to move it", night(booking(ours, false, "waitron"))],
    [
      "it is taken for a part of the new stay",
      night(booking(ours), {
        busy: [{ tableIds: ["2"], from: at("23:00"), until: at("23:30"), party: null }],
      }),
    ],
    ["its area takes no such party", night(booking(ours), {}, 0)],
    ["one of its tables is in another area", night({ ...booking(ours), held: ["2", "3"] })],
  ])("is not offered its area where %s", (_, day) => {
    expect(areas(day, change, "21:15")).toEqual(["terrace"]);
  });

  it("gets another when its own is too small", () => {
    const bookings = [booking(ours)];
    const day = evening(tables(["inside 4", "inside 2"], false), { bookings });
    expect(areas(day, { party: 4, ...change })).toEqual(["inside"]);
    expect(areas({ ...day, ...inUse("21:30") }, { party: 4, ...change })).toBe("full");
  });
});

it("gives the times of a day that are offered, in order", async () => {
  const offered = await offerTimes(evening(one, inUse("21:00")), couple);
  expect(offered.map(({ time }) => time)).toEqual(["21:00", "21:15", "21:30"]);
});

describe("offerWord", () => {
  const taken = { bookings: [booking("2 at 21:00 on 1")] };
  const noCouples = { zones: [zone("inside", [null, 0])] };
  const terrace4 = { party: 4, zoneId: "terrace" };
  const always = { accept: { kind: "always" } } as const;
  const tooLate = (time: string) => ({ now: new Date(at(time)) });

  it.each<[string, string, BookingDay, Partial<GuestAsk>?]>([
    ["open", "a time is free", evening(one, inUse("21:00"))],
    ["full", "every table is booked", evening(one, taken)],
    ["full", "every table is in use", evening(one, inUse("23:59"))],
    ["full", "only some times could take the party", evening(one, taken, {}, noCouples)],
    ["full", "the first times could not take the party", evening(one, taken, noCouples, {})],
    ["full", "staff must accept any change", evening(one, {}, always), { changing: "ours" }],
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

it("offers nothing that the save's steps do not find, on 200 evenings", () => {
  const pick = seeded(1013);
  let [offered, full] = [0, 0];
  for (let evenings = 0; evenings < 200; evenings++) {
    const [day, party] = [crowded(pick), 1 + pick(10)];
    const changing = pick(2) ? String(pick(day.bookings.length)) : undefined;
    for (const arrival of day.arrivals) {
      const answer = offerAt(day, { party, zoneId: null, changing }, arrival);
      if (answer === "full") full++;
      for (const zoneId of typeof answer === "string" ? [] : answer.zoneIds) {
        offered++;
        const again = offerAt(day, { party, zoneId, changing }, arrival, 100);
        expect(again, `evening ${evenings}`).toMatchObject({ zoneIds: [zoneId] });
      }
    }
  }
  expect(Math.min(offered, full)).toBeGreaterThan(200);
});

it("offers for a whole day what each of its arrivals is offered by itself", async () => {
  const pick = seeded(6);
  for (let evenings = 0; evenings < 50; evenings++) {
    const [day, party] = [crowded(pick), 1 + pick(6)];
    for (const changing of [undefined, String(pick(day.bookings.length))]) {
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
