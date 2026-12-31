import { describe, expect, it } from "vitest";
import { STANDARD_PROFILE, type BookingProfile } from "./profile.js";
import { arrivalsOn, refusalOf, staffReason, type Arrival, type StaffReason } from "./refusals.js";

const profile = (over: Partial<BookingProfile> = {}): BookingProfile => ({
  ...STANDARD_PROFILE,
  id: "evening",
  departmentId: "restaurant",
  colour: "blue",
  ...over,
});

describe("arrivalsOn", () => {
  const evening = profile();
  const instants = (businessDay: string, startsAt: string, endsAt: string) =>
    arrivalsOn(
      {
        blocks: [{ profileId: evening.id, startsAt, endsAt }],
        profiles: new Map([[evening.id, evening]]),
        dayCutover: "05:00",
        endMinute: 1440,
      },
      [{ periodId: "open", startsAt: "05:00", endsAt: "05:00" }],
      businessDay,
      "Europe/Madrid",
    );
  const brief = (arrivals: Arrival[]) =>
    arrivals.map(({ date, time, at }) => `${date} ${time} = ${at.toISOString().slice(0, 16)}Z`);

  it("gives a time after midnight the next calendar date, in the same business day", () => {
    const businessDay = "2027-01-09";
    expect(instants(businessDay, "23:30", "00:00")).toEqual([
      {
        businessDay,
        date: "2027-01-09",
        time: "23:30",
        at: new Date("2027-01-09T22:30Z"),
        profile: evening,
      },
      {
        businessDay,
        date: "2027-01-10",
        time: "00:00",
        at: new Date("2027-01-09T23:00Z"),
        profile: evening,
      },
    ]);
  });

  it("leaves out the times the clock skips in spring", () => {
    expect(brief(instants("2027-03-27", "01:30", "03:00"))).toEqual([
      "2027-03-28 01:30 = 2027-03-28T00:30Z",
      "2027-03-28 03:00 = 2027-03-28T01:00Z",
    ]);
  });

  it("gives a time the clock repeats in autumn once, the first", () => {
    expect(brief(instants("2027-10-30", "02:00", "03:00"))).toEqual([
      "2027-10-31 02:00 = 2027-10-31T00:00Z",
      "2027-10-31 02:30 = 2027-10-31T00:30Z",
      "2027-10-31 03:00 = 2027-10-31T02:00Z",
    ]);
  });
});

const AT = new Date("2027-01-09T20:00Z");
const before = (minutes: number) => new Date(AT.getTime() - minutes * 60_000);
const sometimes = (partiesOver: number | null, lessThanHours: number | null) =>
  ({ kind: "sometimes", partiesOver, lessThanHours }) as const;

describe("staffReason", () => {
  it.each<[string, BookingProfile["accept"], number, Date, StaffReason | null, number | null]>([
    ["never", { kind: "never" }, 20, before(0), null, null],
    ["always", { kind: "always" }, 1, before(9999), "always", null],
    ["as many guests as the limit", sometimes(6, null), 6, before(0), null, null],
    ["one guest more", sometimes(6, null), 7, before(9999), "partySize", 6],
    ["exactly the notice", sometimes(null, 24), 20, before(24 * 60), null, null],
    ["one minute less", sometimes(null, 24), 1, before(24 * 60 - 1), "notice", 24],
    ["both", sometimes(6, 24), 7, before(60), "partySize", 6],
  ])("%s", (_, accept, party, now, asks, asksLimit) => {
    expect(staffReason(accept, party, AT, now)).toEqual({ asks, asksLimit });
  });
});

describe("refusalOf", () => {
  const terrace = { zoneId: "terrace", sizes: [0, null, null, null], walkInTables: 0 };
  const inside = { zoneId: "inside", sizes: [0, null, null, 0], walkInTables: 0 };
  const evening = profile({
    arrivals: { kind: "any", everyMinutes: 30, keptMinutes: 120, guestsPerTime: 10 },
    zones: [terrace, inside],
    accept: sometimes(3, null),
  });
  const day = { enabled: true, lastBookingMinutes: 60, furthest: "2027-01-09", now: before(60) };

  function refusal(
    over: Partial<typeof day> & {
      party?: number;
      zoneId?: string;
      guestsThen?: number;
      profile?: BookingProfile;
      arrival?: undefined;
    } = {},
  ) {
    const { party = 2, zoneId = null, guestsThen = 0, ...rest } = over;
    const { enabled, lastBookingMinutes, furthest, now } = { ...day, ...rest };
    const arrival: Arrival = {
      businessDay: "2027-01-09",
      date: "2027-01-09",
      time: "21:00",
      at: AT,
      profile: over.profile ?? evening,
    };
    return refusalOf({ party, zoneId }, "arrival" in over ? undefined : arrival, {
      settings: { enabled, lastBookingMinutes },
      furthest,
      guestsThen,
      now,
    });
  }

  it("takes a booking on the furthest day, at the last minute for booking", () => {
    expect(refusal()).toBeNull();
  });

  it("takes any zone where the profile names none", () => {
    expect(refusal({ profile: profile(), zoneId: "bar" })).toBeNull();
  });

  it("takes the largest party, and 20 guests where the profile sets none", () => {
    expect(refusal({ party: 8, profile: profile({ largestParty: 8 }) })).toBeNull();
    expect(refusal({ party: 20, profile: profile() })).toBeNull();
  });

  it("takes the party that fills the arrival time", () => {
    expect(refusal({ guestsThen: 8 })).toBeNull();
  });

  it("leaves a booking that staff must accept to them", () => {
    expect(refusal({ party: 4 })).toBeNull();
  });

  it.each([
    ["off", "online booking is off", { enabled: false }],
    ["not_open", "the day is past the furthest", { furthest: "2027-01-08" }],
    ["not_open", "guests cannot arrive at that time", { arrival: undefined }],
    ["too_late", "it is a minute past the last for booking", { now: before(59) }],
    ["too_late", "the time is past", { now: before(-1), lastBookingMinutes: 0 }],
    ["too_many", "no zone takes the party", { party: 1 }],
    ["too_many", "the zone asked for does not take the party", { party: 4, zoneId: "inside" }],
    [
      "too_many",
      "it is over the largest party",
      { party: 9, profile: profile({ largestParty: 8 }) },
    ],
    ["too_many", "it is over 20 guests, with no largest party", { party: 21, profile: profile() }],
    ["too_many", "the party alone is over the guests per arrival time", { party: 11 }],
    ["full", "the guests already arriving leave too few places", { guestsThen: 9 }],
  ])("is %s when %s", (expected, _, over) => {
    expect(refusal(over)).toBe(expected);
  });

  it.each([
    ["off", "not_open", { enabled: false, arrival: undefined }],
    ["not_open", "too_late", { furthest: "2027-01-08", now: before(0) }],
    ["too_late", "too_many", { now: before(0), party: 1 }],
    ["too_many", "full", { party: 1, guestsThen: 10 }],
  ])("is %s before %s", (expected, _, over) => {
    expect(refusal(over)).toBe(expected);
  });
});
