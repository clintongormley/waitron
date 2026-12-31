import { NEUTRAL_WORK_RULES, type CountryWorkRules } from "@waitron/country";
import { getCountryPack } from "@waitron/country-packs";
import { describe, expect, it } from "vitest";
import {
  extraHour,
  holidayDayPay,
  hourCost,
  hourlyWage,
  hoursInYear,
  ordinaryHour,
  roundCents,
  yearPay,
  type PayRules,
  type PayTerms,
} from "./work-cost.js";

const spain = getCountryPack("ES")!.work!;
const madeUp: CountryWorkRules = {
  ...NEUTRAL_WORK_RULES,
  noProfile: { ...NEUTRAL_WORK_RULES.noProfile, holidayDays: 20 },
  fullTimeWeekMinutes: 2250,
  leave: { ...NEUTRAL_WORK_RULES.leave, yearDays: 260, weekDivisor: 5 },
  publicHolidays: { perYear: 8, weekDivisor: 5 },
};

const AGREEMENT = 1783 * 60;
const VENUE = 3223;

/** `profile` left out is a contract without a profile. */
function rules(
  hours: number,
  profile?: { holidayDays?: number; fullTimeYearMinutes?: number },
  fullTime = hours >= 38,
): PayRules {
  return {
    minutesPerWeek: hours * 60,
    fullTime,
    figures: profile ? { ...spain.profileStart, ...profile } : null,
  };
}

function pay(unit: PayTerms["unit"], amountCents: number, more: Partial<PayTerms> = {}): PayTerms {
  return {
    unit,
    amountCents,
    paymentsPerYear: null,
    extraHourCents: null,
    socialSecurityBasisPoints: null,
    ...more,
  };
}
const hourly = (cents: number, more?: Partial<PayTerms>) => pay("hour", cents, more);
const monthly = (cents: number, paymentsPerYear: number) =>
  pay("month", cents, { paymentsPerYear });
const yearly = (cents: number) => pay("year", cents);
const rounded = (value: number | null) => (value === null ? null : roundCents(value));

describe("roundCents", () => {
  it.each([
    [1.005 * 100, 101],
    [8.165 * 100, 817],
    [100.5, 101],
    [100.49, 100],
    [100.4999, 100],
    [1879.4999996705, 1879],
    [6355713792.5, 6355713793],
    [0, 0],
    [-100.5, -100],
    [-1.005 * 100, -100],
    [-100.51, -101],
  ])("rounds %d to %d", (value, cents) => {
    expect(roundCents(value)).toBe(cents);
  });
});

describe("hoursInYear", () => {
  it.each<[string, PayRules, number]>([
    ["40 h without a profile", rules(40), 109_257.14],
    ["30 h without a profile", rules(30), 81_942.86],
    ["40 h with 30 days in the profile", rules(40, {}), 109_257.14],
    ["40 h with 23 days in the profile", rules(40, { holidayDays: 23 }), 111_657.14],
    ["the agreement's, 40 h", rules(40, { fullTimeYearMinutes: AGREEMENT }), 106_980],
    ["the agreement's, full time at 38 h", rules(38, { fullTimeYearMinutes: AGREEMENT }), 106_980],
    ["the agreement's, part time at 30 h", rules(30, { fullTimeYearMinutes: AGREEMENT }), 80_235],
  ])("%s", (_name, given, minutes) => {
    expect(hoursInYear(given, spain)).toBeCloseTo(minutes, 2);
  });

  it.each<[string, PayRules, CountryWorkRules]>([
    ["0 contract hours", rules(0), spain],
    [
      "0 contract hours, full time with the agreement's figure",
      rules(0, { fullTimeYearMinutes: AGREEMENT }, true),
      spain,
    ],
    ["an agreement of 0 hours", rules(40, { fullTimeYearMinutes: 0 }), spain],
    [
      "a part-time share where the country has no full-time week",
      rules(30, { fullTimeYearMinutes: AGREEMENT }),
      NEUTRAL_WORK_RULES,
    ],
  ])("is null for %s", (_name, given, country) => {
    expect(hoursInYear(given, country)).toBeNull();
  });
});

describe("an ordinary hour", () => {
  it.each<[string, PayTerms, PayRules, number | null]>([
    ["1,500.00 × 14, 40 h", monthly(150_000, 14), rules(40), 1153],
    ["12.00 an hour, 30 h", hourly(1200), rules(30), 1374],
    ["12.00 an hour, 30 h, 23 days", hourly(1200), rules(30, { holidayDays: 23 }), 1345],
    ["22,400.00 a year, 40 h", yearly(2_240_000), rules(40), 1230],
    ["1,600.00 × 14, 40 h", monthly(160_000, 14), rules(40), 1230],
    ["1,650.00 × 14, 40 h", monthly(165_000, 14), rules(40), 1269],
    ["1,650.00 × 15, 40 h", monthly(165_000, 15), rules(40), 1359],
    ["12.00 an hour, 0 h", hourly(1200), rules(0), 1374],
    ["1,500.00 × 14, 0 h", monthly(150_000, 14), rules(0), null],
    ["22,400.00 a year, 0 h", yearly(2_240_000), rules(0), null],
  ])("%s", (_name, terms, given, cents) => {
    expect(rounded(ordinaryHour(terms, given, spain))).toBe(cents);
  });

  it.each<[string, PayTerms, number, number | null]>([
    ["1,500.00 × 14, 40 h", monthly(150_000, 14), 40, 1178],
    ["12.00 an hour, 30 h", hourly(1200), 30, 1404],
    ["12.00 an hour, 0 h", hourly(1200), 0, 1404],
    ["1,500.00 × 14, 0 h", monthly(150_000, 14), 0, null],
  ])("with the agreement's 1,783 h: %s", (_name, terms, hours, cents) => {
    const given = rules(hours, { fullTimeYearMinutes: AGREEMENT });
    expect(rounded(ordinaryHour(terms, given, spain))).toBe(cents);
  });
});

describe("the year's pay, the wage, an extra hour and a holiday day", () => {
  it.each<[string, PayTerms, number, (number | null)[]]>([
    ["1,500.00 × 14, 40 h", monthly(150_000, 14), 40, [2_100_000, 1007, 1153, 5753]],
    ["22,400.00 a year, 40 h", yearly(2_240_000), 40, [2_240_000, 1074, 1230, 6137]],
    ["12.00 an hour, 30 h", hourly(1200), 30, [1_877_143, 1200, 1374, 5143]],
    ["12.00 an hour, 0 h", hourly(1200), 0, [null, 1200, 1374, null]],
    ["1,500.00 × 14, 0 h", monthly(150_000, 14), 0, [2_100_000, null, null, 5753]],
    ["monthly pay with no number of payments", pay("month", 150_000), 40, [null, null, null, null]],
  ])("%s", (_name, terms, hours, expected) => {
    expect(
      [yearPay, hourlyWage, extraHour, holidayDayPay].map((price) =>
        rounded(price(terms, rules(hours), spain)),
      ),
    ).toEqual(expected);
  });

  it.each([1500, 0])("takes an extra hour's own pay of %d cents", (extraHourCents) => {
    expect(extraHour(hourly(1200, { extraHourCents }), rules(30), spain)).toBe(extraHourCents);
  });
});

it("keeps the half cent of a large year's pay", () => {
  const given = { ...rules(50), minutesPerWeek: 3010 };
  expect(rounded(yearPay(hourly(2_429_709), given, spain))).toBe(6_355_713_793);
});

it("takes every number from a made-up country", () => {
  const given = rules(30);
  expect(hoursInYear(given, madeUp)).toBeCloseTo(83_520, 6);
  expect(yearPay(hourly(1000), given, madeUp)).toBeCloseTo(1_560_000, 6);
  expect(hourlyWage(monthly(200_000, 12), given, madeUp)).toBeCloseTo(1538.46, 2);
  expect(ordinaryHour(hourly(1000), given, madeUp)).toBeCloseTo(1120.69, 2);
  expect(ordinaryHour(hourly(1000), rules(0), madeUp)).toBeCloseTo(1120.69, 2);
  expect(holidayDayPay(hourly(1000), given, madeUp)).toBeCloseTo(6000, 6);
  const agreement = rules(30, { fullTimeYearMinutes: 60_000 });
  expect(hoursInYear(agreement, madeUp)).toBeCloseTo(48_000, 6);
});

describe("hourCost", () => {
  it.each<[string, PayTerms, number, number[], number]>([
    ["12.00, 30 h", hourly(1200), 30, [1200, 174, 443], 1817],
    ["1,500.00 × 14, 40 h", monthly(150_000, 14), 40, [1007, 146, 372], 1525],
    ["1,650.00 × 14, 40 h", monthly(165_000, 14), 40, [1108, 161, 408], 1677],
    ["22,400.00 a year, 40 h", yearly(2_240_000), 40, [1074, 156, 397], 1627],
  ])("%s", (_name, terms, hours, [wage, holidays, social], totalCents) => {
    expect(hourCost(terms, rules(hours), spain, VENUE)).toEqual({
      totalCents,
      lines: [
        { kind: "normal", minutes: 60, hourCents: wage, cents: wage },
        { kind: "holidays", cents: holidays },
        { kind: "social_security", basisPoints: VENUE, cents: social },
      ],
    });
  });

  const kindsAndCents = (cost: ReturnType<typeof hourCost>) =>
    cost && [cost.totalCents, ...cost.lines.map((line) => [line.kind, line.cents])];

  it("uses a person's own percentage before the venue's, and leaves out a real 0", () => {
    const own = (socialSecurityBasisPoints: number) =>
      hourCost(hourly(1200, { socialSecurityBasisPoints }), rules(30), spain, VENUE);
    expect(kindsAndCents(own(0))).toEqual([1374, ["normal", 1200], ["holidays", 174]]);
    expect(kindsAndCents(own(1000))).toEqual([
      1512,
      ["normal", 1200],
      ["holidays", 174],
      ["social_security", 138],
    ]);
    expect(own(1000)?.lines.at(-1)).toHaveProperty("basisPoints", 1000);
  });

  it("gives the cent of rounding to the holidays when they are the last line", () => {
    // By themselves 1106.51 and 160.88 round to 1107 and 161; together they are 1267.39.
    const terms = { ...yearly(2_307_860), socialSecurityBasisPoints: 0 };
    expect(kindsAndCents(hourCost(terms, rules(40), spain, VENUE))).toEqual([
      1267,
      ["normal", 1107],
      ["holidays", 160],
    ]);
  });

  it.each<[string, PayTerms, PayRules, unknown[]]>([
    [
      "a total just under half a cent",
      yearly(2_588_278),
      rules(40),
      [1879, ["normal", 1241], ["holidays", 180], ["social_security", 458]],
    ],
    [
      "a total just under half a cent, with the agreement's hours",
      yearly(2_291_491),
      rules(40, { fullTimeYearMinutes: 106_974 }),
      [1699, ["normal", 1099], ["holidays", 187], ["social_security", 413]],
    ],
    ["a cent that no line reaches by itself", yearly(900), rules(40), [1, ["normal", 1]]],
    [
      "a last line that the cent takes to 0, at 0.05%",
      hourly(900, { socialSecurityBasisPoints: 5 }),
      rules(30),
      [1031, ["normal", 900], ["holidays", 131]],
    ],
    [
      "a last line that the cent takes to 0, at 0.04%",
      hourly(1201, { socialSecurityBasisPoints: 4 }),
      rules(30, { holidayDays: 30 }),
      [1376, ["normal", 1201], ["holidays", 175]],
    ],
    ["a total of 0", yearly(300), rules(40), [0]],
  ])("adds up, with no line of 0: %s", (_name, terms, given, expected) => {
    expect(kindsAndCents(hourCost(terms, given, spain, VENUE))).toEqual(expected);
  });

  it("leaves out paid holidays where the country has none", () => {
    expect(kindsAndCents(hourCost(hourly(1200), rules(30), NEUTRAL_WORK_RULES, 0))).toEqual([
      1200,
      ["normal", 1200],
    ]);
  });

  it("draws no lines for pay of nothing", () => {
    expect(hourCost(hourly(0), rules(30), spain, VENUE)).toEqual({ totalCents: 0, lines: [] });
  });

  it("prices hourly pay at 0 contract hours, and nothing that has no hours to divide by", () => {
    expect(hourCost(hourly(1200), rules(0), spain, VENUE)?.totalCents).toBe(1817);
    expect(hourCost(monthly(150_000, 14), rules(0), spain, VENUE)).toBeNull();
    expect(hourCost(hourly(1200), rules(0), NEUTRAL_WORK_RULES, VENUE)).toBeNull();
  });
});
