import { getCountryPack } from "@waitron/country-packs";
import { expect, it } from "vitest";
import { nightMinutes } from "./night-minutes.js";
import type { PayTerms } from "./work-cost.js";
import type { WorkRulesData } from "./work-rules.js";
import { weekCost, type CostShift, type Cost } from "./week-cost.js";

const country = getCountryPack("ES")!.work!;
const clock = { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] };
const figures = {
  ...country.profileStart,
  night: { ...country.profileStart.night, extraBasisPoints: 2500 },
  holidayExtraBasisPoints: 7500,
  extraHours: country.noProfile.extraHours,
};
const monday = "2027-01-04",
  tuesday = "2027-01-05",
  wednesday = "2027-01-06",
  thursday = "2027-01-07",
  sunday = "2027-01-10";
const hourly: PayTerms = {
  unit: "hour",
  amountCents: 1200,
  paymentsPerYear: null,
  extraHourCents: 1500,
  socialSecurityBasisPoints: null,
};
const month: PayTerms = {
  ...hourly,
  unit: "month",
  amountCents: 150000,
  paymentsPerYear: 14,
  extraHourCents: null,
};

function shift(
  businessDay: string,
  hours: number,
  personId = "ana",
  start = "10:00",
  area = "Restaurant",
  pause = 0,
): CostShift {
  const startsAt = businessDay + "T" + start + ":00+01:00";
  const endsAt = new Date(Date.parse(startsAt) + hours * 3600000).toISOString();
  return {
    shiftId: personId + startsAt,
    personId,
    businessDay,
    area,
    startsAt,
    plannedMinutes: hours * 60 - pause,
    nightMinutes: nightMinutes({ startsAt, endsAt }, figures.night, clock),
  };
}
const ana = [
  shift(sunday, 6, "ana", "20:00", "Bar"),
  ...[monday, tuesday, wednesday, thursday].map((day) => shift(day, 7)),
];
function contract(personId = "ana", hours = 30): WorkRulesData["contracts"][number] {
  return {
    personId,
    employmentId: personId,
    startDate: monday,
    endDate: null,
    terms: [
      {
        id: personId,
        startsOn: monday,
        fullTime: hours === 40,
        minutesPerWeek: hours * 60,
        profileId: "p",
        differences: {},
      },
    ],
  };
}
function cost(
  shifts = ana,
  contracts = [contract()],
  pay = new Map([["ana", hourly]]),
  holidays: string[] = [],
  area: string | null = null,
  versions: WorkRulesData["profiles"][number]["versions"] = [{ startsOn: monday, figures }],
) {
  const result = weekCost({
    shifts,
    area,
    country,
    pay,
    publicHolidays: new Set(holidays),
    socialSecurityBasisPoints: 3223,
    contractMinutes: new Map(contracts.map((c) => [c.personId, c.terms[0]!.minutesPerWeek])),
    rules: {
      limits: [],
      contracts,
      breakRule: country.breakRule,
      profiles: [{ id: "p", name: "Team", versions }],
    },
  });
  for (const row of [result.week, ...Object.values(result.days), ...Object.values(result.people)]) {
    expect(row.lines.reduce((sum, line) => sum + line.cents, 0)).toBe(row.totalCents);
    expect(row.lines.every((line) => line.cents !== 0)).toBe(true);
  }
  return result;
}
function amounts(row: Cost, total: number, ...lines: number[]) {
  expect(row.totalCents).toBe(total);
  expect(row.lines.map((line) => line.cents)).toEqual(lines);
}
it("makes the displayed daily costs add up to the week rounded once", () => {
  const { week, days } = cost([shift(monday, 1), shift(tuesday, 1)]);
  expect(days[monday]!.totalCents).toBe(1817);
  expect(days[tuesday]!.totalCents).toBe(1818);
  expect(Object.values(days).reduce((sum, day) => sum + day.totalCents, 0)).toBe(week.totalCents);
});

it("charges the last four hours as extra and puts the rounding cent on social security", () => {
  const { week, people } = cost();
  expect(week).toEqual({
    totalCents: 64045,
    leftOut: [],
    lines: [
      { kind: "normal", minutes: 1800, hourCents: 1200, cents: 36000 },
      { kind: "holidays", cents: 5234 },
      { kind: "extra_paid", minutes: 240, hourCents: 1500, cents: 6000 },
      { kind: "night", minutes: 240, basisPoints: 2500, cents: 1200 },
      { kind: "social_security", basisPoints: 3223, cents: 15611 },
    ],
  });
  expect(people.ana).toEqual(week);
});
it("adds the public holiday premium even on extra hours", () => {
  amounts(
    cost(ana, undefined, undefined, [sunday]).week,
    71185,
    36000,
    5234,
    6000,
    1200,
    5400,
    17351,
  );
});
it("uses the ordinary cost for extra hours without an extra price or profile", () => {
  const c = contract();
  c.terms[0]!.profileId = null;
  const { week } = cost(ana, [c], new Map([["ana", { ...hourly, extraHourCents: null }]]), [
    sunday,
  ]);
  expect(week.lines.find((line) => line.kind === "extra_paid")).toMatchObject({ hourCents: 1374 });
  amounts(week, 61794, 36000, 5234, 5498, 15062);
});
it.each([
  [60, 77162, 7611, 18809],
  [90, 82194, 11417, 20035],
])(
  "prices six hours given back at %i minutes per hour",
  (backMinutesPerHour, total, extra, social) => {
    const c = contract("ana", 40);
    c.terms[0]!.differences.extraHours = {
      ...figures.extraHours,
      kind: "time_off",
      backMinutesPerHour,
    };
    const shifts = [monday, tuesday, wednesday, thursday, sunday].map((day) =>
      shift(day, day === sunday ? 6 : 10),
    );
    const { week } = cost(shifts, [c], new Map([["ana", { ...month, amountCents: 165000 }]]));
    amounts(week, total, 44301, 6441, extra, social);
    expect(week.lines[2]).toMatchObject({ kind: "extra_time_off", minutes: 360 });
  },
);
it("never charges extra hours at zero contracted hours", () => {
  amounts(cost([shift(monday, 10)], [contract("ana", 0)]).week, 18175, 12000, 1745, 4430);
});
it("uses the unrounded monthly wage for a full night", () => {
  amounts(
    cost([shift(monday, 8, "ana", "22:00")], [contract("ana", 40)], new Map([["ana", month]])).week,
    14862,
    8055,
    1171,
    2014,
    3622,
  );
});
it("changes wages on Thursday and hides the mixed rate", () => {
  const c = contract();
  c.terms.push({ ...c.terms[0]!, id: "raise", startsOn: thursday });
  const { week, days } = cost(
    [shift(monday, 8), shift(tuesday, 7), shift(thursday, 8), shift(sunday, 7)],
    [c],
    new Map([
      ["ana", hourly],
      ["raise", { ...hourly, amountCents: 1250 }],
    ]),
  );
  amounts(week, 55660, 36750, 5343, 13567);
  expect(week.lines[0]).toMatchObject({ hourCents: null });
  expect(days[thursday]!.lines[0]).toMatchObject({ hourCents: 1250 });
});
it("allocates overtime before filtering areas and keeps the person's whole week", () => {
  const restaurant = cost(ana, undefined, undefined, [], "Restaurant");
  const bar = cost(ana, undefined, undefined, [], "Bar");
  expect(restaurant.week.totalCents).toBe(50889);
  expect(bar.week.totalCents).toBe(13156);
  expect(bar.week.lines[2]).toMatchObject({ kind: "extra_paid", minutes: 240 });
  expect(bar.days).toEqual({ [sunday]: bar.week });
  expect(restaurant.people.ana!.totalCents).toBe(64045);
  expect(bar.people).toEqual(restaurant.people);
});
it("combines staff before rounding and hides percentages for mixed contributions", () => {
  const shifts = [
    ...ana,
    ...[monday, tuesday, wednesday, thursday].map((day) => shift(day, 10, "ben")),
  ];
  const contracts = [contract(), contract("ben", 40)];
  const pay = new Map([
    ["ana", hourly],
    ["ben", month],
  ]);
  const { week, people } = cost(shifts, contracts, pay);
  expect(people.ben!.totalCents).toBe(60997);
  expect(week.totalCents).toBe(125042);
  expect(week.lines[0]).toMatchObject({ hourCents: null });
  expect(week.lines).toContainEqual({
    kind: "night",
    minutes: 240,
    basisPoints: null,
    cents: 1200,
  });
  expect(week.lines.at(-1)).toMatchObject({ basisPoints: 3223 });
  pay.set("ben", { ...month, socialSecurityBasisPoints: 0 });
  const changed = cost(shifts, contracts, pay);
  expect(changed.week.lines.at(-1)).toMatchObject({ kind: "social_security", basisPoints: null });
  expect(changed.people.ben!.lines.map((line) => line.kind)).toEqual(["normal", "holidays"]);
});
it("caps night work at paid minutes and adds both premiums on a holiday", () => {
  const { days } = cost(
    [shift(monday, 7, "ana", "22:00", "Bar", 15), shift(wednesday, 6, "ana", "22:00")],
    undefined,
    undefined,
    [wednesday],
  );
  expect(days[monday]!.lines[2]).toMatchObject({ kind: "night", minutes: 405, cents: 2025 });
  expect(days[wednesday]!.lines.slice(2, 4)).toEqual([
    { kind: "night", minutes: 360, basisPoints: 2500, cents: 1800 },
    { kind: "public_holiday", minutes: 360, basisPoints: 7500, cents: 5400 },
  ]);
});
it("uses the starting business day on both sides of a midnight holiday boundary", () => {
  const shifts = [tuesday, wednesday].map((day) => shift(day, 6, "ana", "20:00"));
  const { days } = cost(shifts, undefined, undefined, [wednesday]);
  expect(days[tuesday]).toEqual(cost([shifts[0]!]).week);
  expect(days[tuesday]!.lines[2]).toMatchObject({ kind: "night", minutes: 240 });
  expect(days[wednesday]!.lines[3]).toMatchObject({
    kind: "public_holiday",
    minutes: 360,
    cents: 5400,
  });
});
it("names every missing price once and gives an empty total", () => {
  const { week } = cost(
    [
      shift(monday, 5),
      shift(tuesday, 5),
      shift(monday, 5, "ben"),
      shift(tuesday, 5, "ben"),
      shift(monday, 5, "cam"),
    ],
    [{ ...contract("ben"), endDate: monday }, contract("cam", 0)],
    new Map([["cam", month]]),
  );
  amounts(week, 0);
  expect(week.leftOut).toHaveLength(3);
  expect(week.leftOut).toEqual(
    expect.arrayContaining([
      { personId: "ana", reason: "no_contract" },
      { personId: "ben", reason: "no_pay" },
      { personId: "cam", reason: "no_hours" },
    ]),
  );
});
it.each([true, false])(
  "counts only covered shifts and reports partial weeks (starting: %s)",
  (starting) => {
    const c = contract();
    if (starting) {
      c.startDate = thursday;
      c.terms[0]!.startsOn = thursday;
    } else c.endDate = wednesday;
    const { week, people, days } = cost([shift(wednesday, 5), shift(thursday, 5)], [c]);
    expect(week.lines[0]).toMatchObject({ minutes: 300, cents: 6000 });
    expect(week.leftOut).toEqual([
      { personId: "ana", reason: starting ? "no_contract" : "contract_ended" },
    ]);
    expect(people.ana).toEqual(week);
    expect(days[starting ? wednesday : thursday]!.totalCents).toBe(0);
  },
);

it("keeps the cent when every individual line rounds to zero", () => {
  const { week } = cost(
    [shift(monday, 1, "ana", "10:00", "Restaurant", 59)],
    undefined,
    new Map([["ana", { ...hourly, amountCents: 24 }]]),
  );
  amounts(week, 1, 1);
});

it("uses the second contract's extra price when its rule allows either choice", () => {
  const first = contract();
  first.endDate = wednesday;
  const second = contract();
  second.startDate = thursday;
  second.employmentId = "second";
  second.terms = [
    {
      ...second.terms[0]!,
      id: "later",
      startsOn: thursday,
      differences: { extraHours: { ...figures.extraHours, kind: "either" } },
    },
  ];
  const { week } = cost(
    ana,
    [first, second],
    new Map([
      ["ana", hourly],
      ["later", { ...hourly, extraHourCents: 1800 }],
    ]),
  );
  expect(week.lines[2]).toEqual({ kind: "extra_paid", minutes: 240, hourCents: 1800, cents: 7200 });
});

it("leaves all eight ordinary hours available on the first day of a fixed-term contract", () => {
  const c = contract("ana", 8);
  c.startDate = thursday;
  c.terms[0]!.startsOn = thursday;
  c.endDate = "2027-03-31";
  const { week } = cost([shift(wednesday, 8), shift(thursday, 8)], [c]);
  expect(week.leftOut).toEqual([{ personId: "ana", reason: "no_contract" }]);
  expect(week.lines[0]).toEqual({ kind: "normal", minutes: 480, hourCents: 1200, cents: 9600 });
});

it("names the same hourly wage for proportional salaries without rounding the cost early", () => {
  const { week } = cost(
    [shift(monday, 8), shift(monday, 8, "ben")],
    [contract("ana", 40), contract("ben", 30)],
    new Map([
      ["ana", month],
      ["ben", { ...month, amountCents: 112500 }],
    ]),
  );
  expect(week.lines[0]).toEqual({ kind: "normal", minutes: 960, hourCents: 1007, cents: 16110 });
});

it("prices time off at the ordinary cost even with a separate extra-hour price", () => {
  const c = contract();
  c.terms[0]!.differences.extraHours = {
    ...figures.extraHours,
    kind: "time_off",
    backMinutesPerHour: 60,
  };
  expect(cost(ana, [c]).week.lines[2]).toEqual({
    kind: "extra_time_off",
    minutes: 240,
    cents: 5498,
  });
});

it("pays the typed extra-hour price without a profile", () => {
  const c = contract();
  c.terms[0]!.profileId = null;
  expect(cost(ana, [c]).week.lines[2]).toEqual({
    kind: "extra_paid",
    minutes: 240,
    hourCents: 1500,
    cents: 6000,
  });
});

it("hides the percentage when one person's night premium changes on Thursday", () => {
  const shifts = [monday, thursday].map((day) => shift(day, 4, "ana", "22:00"));
  const { week } = cost(shifts, undefined, undefined, [], null, [
    { startsOn: monday, figures },
    {
      startsOn: thursday,
      figures: { ...figures, night: { ...figures.night, extraBasisPoints: 5000 } },
    },
  ]);
  expect(week.lines[2]).toEqual({ kind: "night", minutes: 480, basisPoints: null, cents: 3600 });
});

it("names an unpriced person only in the area where they worked", () => {
  const shifts = [shift(monday, 8), shift(monday, 8, "ben", "10:00", "Bar")];
  const restaurant = cost(shifts, undefined, undefined, [], "Restaurant");
  expect(restaurant.week.leftOut).toEqual([]);
  expect(restaurant.days[monday]!.leftOut).toEqual([]);
  expect(cost(shifts, undefined, undefined, [], "Bar").week.leftOut).toEqual([
    { personId: "ben", reason: "no_contract" },
  ]);
});

it("rounds each area independently and keeps the week's own total", () => {
  const shifts = [shift(monday, 1), shift(tuesday, 1, "ana", "10:00", "Bar")];
  expect(cost(shifts, undefined, undefined, [], "Restaurant").week.totalCents).toBe(1817);
  expect(cost(shifts, undefined, undefined, [], "Bar").week.totalCents).toBe(1817);
  expect(cost(shifts).week.totalCents).toBe(3635);
});
