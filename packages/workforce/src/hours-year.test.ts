import type { CountryWorkRules, RuleFigures } from "@waitron/country";
import { getCountryPack } from "@waitron/country-packs";
import { addDay } from "@waitron/shared";
import { describe, expect, it } from "vitest";
import { contractHours } from "./contract-hours.js";
import type { ContractPart } from "./contract-hours.js";
import type { MonthPart, OwedMonth } from "./hours-owed.js";
import { earlierPart, holidayYear, yearHours } from "./hours-year.js";
import type { AbsenceKind } from "./schema/absences.js";

const country = getCountryPack("ES")!.work!;
const WEEKDAYS: CountryWorkRules = {
  ...country,
  leave: { ...country.leave, countedIn: "working_days", weekdays: [1, 2, 3, 4, 5], weekDivisor: 5 },
  publicHolidays: { perYear: 8, weekDivisor: 5 },
};
const MAY_15 = "2026-05-15";
/** Seven to the end of May, two from June to October, two in November and three in December. */
const PUBLIC_HOLIDAYS = [
  ...["2026-01-01", "2026-01-06", "2026-04-02", "2026-04-03", "2026-05-01", "2026-05-02", MAY_15],
  ...["2026-08-15", "2026-10-12", "2026-11-02", "2026-11-09"],
  ...["2026-12-07", "2026-12-08", "2026-12-25"],
];

const mins = (hours: number, minutes = 0) => hours * 60 + minutes;
/** `last` is the part's last day. `null` figures are a contract without a profile. */
function part(
  from: string,
  last: string,
  week = 40,
  figures: Partial<RuleFigures> | null = {},
): ContractPart {
  const terms = { employmentId: "first", termsId: from, minutesPerWeek: mins(week) };
  const own = figures && { ...country.profileStart, ...figures };
  return {
    ...terms,
    from,
    before: addDay(last, 1),
    rules: {
      ...terms,
      fullTime: week === 40,
      figures: own,
      source: () => ({ kind: "contract" }),
    },
    figuresOn: () => own,
  };
}
const dates = (first: string, count: number) =>
  Array.from({ length: count }, (_, i) => addDay(first, i));
const leave = (first: string, count: number, kind: AbsenceKind = "holiday") =>
  dates(first, count).map((date) => ({ date, kind }));

describe("earlierPart", () => {
  const earlier = (input: Partial<Parameters<typeof earlierPart>[0]>) =>
    earlierPart({
      parts: [part("2026-01-01", "2026-10-31")],
      publicHolidays: PUBLIC_HOLIDAYS,
      country,
      leave: [],
      holidayDays: null,
      ...input,
    });
  const recorded = leave("2026-07-01", 10);

  it.each<[string, number | null, typeof recorded, number]>([
    ["26 days typed", 26, [], mins(1528, 34)],
    ["0 typed", 0, [], mins(1677, 9)],
    ["0 typed over 10 recorded", 0, recorded, mins(1677, 9)],
    ["empty with none recorded", null, [], mins(1677, 9)],
    ["empty with 10 recorded", null, recorded, mins(1620)],
  ])("asks Sofia for the hours to 31 October with %s", (_name, holidayDays, days, minutes) => {
    expect(earlier({ holidayDays, leave: days })).toBe(minutes);
  });

  it("shares typed holidays between the parts by calendar days", () => {
    const parts = [part("2026-01-01", "2026-05-31"), part("2026-06-01", "2026-10-31", 30)];
    const publicHolidays = PUBLIC_HOLIDAYS.map((day) => (day === MAY_15 ? "2026-06-15" : day));
    expect(earlier({ parts, publicHolidays, holidayDays: 26 })).toBe(mins(1333, 42));
  });

  it("takes other leave off beside the holidays typed", () => {
    // 2400 × ((304 − 7 − 26) ÷ 7 − 9 ÷ 6)
    const sick = leave("2026-03-01", 7, "sick_leave");
    expect(earlier({ holidayDays: 26, leave: [...recorded, ...sick] })).toBe(89_314);
  });

  it("asks for nothing without days, and never for less than nothing", () => {
    expect(earlier({ parts: [], holidayDays: 26 })).toBe(0);
    expect(earlier({ parts: [part("2026-10-12", "2026-10-12")] })).toBe(0);
  });

  it("counts Monday to Friday for a country that does", () => {
    const january = { parts: [part("2026-01-01", "2026-01-31")], country: WEEKDAYS };
    // 22 weekdays, two of them public holidays.
    expect(earlier({ ...january, holidayDays: 3 })).toBe(mins(17 * 8));
    expect(earlier({ ...january, leave: leave("2026-01-09", 4) })).toBe(mins(18 * 8));
  });
});

type Year = Parameters<typeof yearHours>[0];
const HOLIDAYS = holidayYear({
  year: 2026,
  today: "2026-12-30",
  parts: [part("2026-01-01", "2026-12-31")],
  holidays: dates("2026-07-01", 25),
  publicHolidays: [],
  before: null,
  earlier: [],
  payroll: 0,
  corrected: null,
  country,
});
function monthPart(contractMinutes: number, more: Partial<MonthPart> = {}): MonthPart {
  return {
    employmentId: "first",
    from: "2026-01-01",
    before: "2027-01-01",
    fullTime: true,
    minutesPerWeek: mins(40),
    rules: country.noProfile,
    workedMinutes: contractMinutes,
    rotaMinutes: 0,
    contractMinutes,
    ...more,
  };
}
const month = (name: string, part: MonthPart, closed = true): OwedMonth => ({
  month: name,
  closedAt: closed ? "2027-01-01T00:00:00.000Z" : null,
  parts: [part],
});
const year = (input: Partial<Year>) =>
  yearHours({
    year: 2026,
    contractMonths: 12,
    until: "2026-12",
    rotaUntil: null,
    before: null,
    countFrom: "2026-01-01",
    months: [],
    later: [],
    holidays: HOLIDAYS,
    countedHolidayDays: 0,
    rules: part("2026-12-01", "2026-12-31").rules,
    country,
    ...input,
  });

describe("yearHours", () => {
  /** The design's two pieces: everything to 30 November as one month, and December. */
  function pieces(
    toNovember: ContractPart,
    december: ContractPart,
    [holidayDays, decemberDays]: [number, number],
    difference: number,
    [worked, rotaMinutes]: [number, number] | [null, 0],
  ): OwedMonth[] {
    const asked = (piece: ContractPart, days: { date: string; kind: AbsenceKind }[]) =>
      contractHours({ parts: [piece], leave: days, publicHolidays: PUBLIC_HOLIDAYS, country })
        .minutes;
    const first = asked(toNovember, leave("2026-07-01", holidayDays));
    const second = asked(december, leave("2026-12-28", decemberDays));
    return [
      month("2026-11", monthPart(first, { workedMinutes: first + difference })),
      month(
        "2026-12",
        monthPart(second, {
          minutesPerWeek: december.minutesPerWeek,
          workedMinutes: worked ?? second,
          rotaMinutes,
        }),
        false,
      ),
    ];
  }
  const january = part("2026-01-01", "2026-11-30");
  const december = (week = 40, last = "2026-12-31") => part("2026-12-01", last, week);
  const DIEGO = pieces(january, december(), [27, 3], mins(9), [mins(136, 20), mins(16)]);

  it.each<[string, OwedMonth[], Record<string, number>, number, number?]>([
    [
      "Diego",
      DIEGO,
      { contractMinutes: mins(1820, 57), differenceMinutes: mins(21, 20), closedMinutes: mins(9) },
      182,
    ],
    [
      "Marta",
      pieces(january, december(30), [26, 0], -mins(6), [mins(108, 20), mins(10)]),
      {
        contractMinutes: mins(1804, 31),
        workedMinutes: mins(1789),
        rotaMinutes: mins(10),
        differenceMinutes: -mins(5, 31),
      },
      136,
    ],
    [
      "Hugo",
      pieces(part("2026-06-01", "2026-11-30"), december(40, "2026-12-20"), [14, 0], mins(2, 30), [
        null,
        0,
      ]),
      { contractMinutes: mins(1040), differenceMinutes: mins(2, 30) },
      100,
      6 + 20 / 31,
    ],
    [
      "Javier",
      pieces(january, december(), [25, 0], mins(3, 30), [mins(139, 45), mins(16)]),
      { contractMinutes: mins(1849, 32), differenceMinutes: mins(2, 6) },
      182,
    ],
  ])("gives %s's 2026", (_name, months, expected, mostHours, contractMonths = 12) => {
    const result = year({
      months,
      contractMonths,
      rules: december(months.at(-1)!.parts[0]!.minutesPerWeek / 60).rules,
    });
    expect(result).toMatchObject({ ...expected, since: null, beforeMinutes: null, past: false });
    expect(result.mostMinutes).toBe(mins(mostHours));
    const open = result.openMonths.reduce((total, { minutes }) => total + minutes, 0);
    expect(result.closedMinutes + open).toBe(result.differenceMinutes);
  });

  it("keeps later closed months on the year card without counting them in the list", () => {
    expect(year({ months: DIEGO, until: "2026-10" })).toMatchObject({
      closedMinutes: 0,
      yearClosed: { month: "2026-11", minutes: mins(9) },
    });
  });

  it("stops the difference, not the contract, at the month on screen", () => {
    expect(year({ months: DIEGO }).openMonths).toEqual([
      { month: "2026-12", minutes: mins(12, 20) },
    ]);
    expect(year({ months: DIEGO, until: "2026-11" })).toMatchObject({
      contractMinutes: mins(1820, 57),
      differenceMinutes: mins(9),
      openMonths: [],
    });
  });

  const typed = { workedMinutes: mins(1500), contractMinutes: mins(1528, 34) };
  const november = [month("2026-11", monthPart(mins(150), { workedMinutes: mins(151) }))];
  const fromNovember = { before: typed, countFrom: "2026-11-01", months: november };

  it("adds the earlier part of the year when its hours are typed", () => {
    expect(year({ ...fromNovember, later: [monthPart(mins(100), { workedMinutes: 0 })] })).toEqual({
      since: null,
      withoutHoursMinutes: 0,
      withoutHoursRotaMinutes: 0,
      workedMinutes: mins(1651),
      rotaUntil: null,
      rotaMinutes: 0,
      contractMinutes: mins(1778, 34),
      differenceMinutes: -mins(27, 34),
      beforeMinutes: -mins(28, 34),
      closedMinutes: mins(1),
      openMonths: [],
      yearOpenMonths: [],
      yearClosed: { month: "2026-11", minutes: mins(1) },
      toleranceBasisPoints: 1000,
      holidayBalanceKnown: true,
      contractHolidayDays: 25,
      holidayDays: 5,
      holidayLeftMinutes: mins(28, 34),
      allowanceMinutes: mins(182),
      mostMinutes: mins(182),
      past: false,
    });
  });

  it("starts where counting starts when they are empty, for that year alone", () => {
    const before = { ...typed, workedMinutes: null };
    expect(year({ ...fromNovember, before })).toMatchObject({
      since: "2026-11-01",
      workedMinutes: mins(151),
      contractMinutes: mins(150),
      differenceMinutes: mins(1),
      beforeMinutes: null,
    });
    expect(year({ ...fromNovember, before, year: 2027, until: "2027-01", months: [] }).since).toBe(
      null,
    );
  });

  it("takes 0 hours typed as a figure", () => {
    const before = { ...typed, workedMinutes: 0 };
    expect(year({ ...fromNovember, before })).toMatchObject({
      since: null,
      beforeMinutes: -mins(1528, 34),
    });
  });

  it.each<[string, Partial<Year>]>([
    ["1 January", { countFrom: "2026-01-01", before: { ...typed, workedMinutes: mins(300) } }],
    ["the contract's first day", { countFrom: "2026-11-01", before: null }],
  ])("has no earlier part when counting from %s", (_name, input) => {
    expect(year({ months: november, ...input })).toMatchObject({
      since: null,
      workedMinutes: mins(151),
      contractMinutes: mins(150),
      beforeMinutes: null,
    });
  });

  it.each([
    [10_920, 1000, 10_920, false],
    [-10_920, 1000, 10_920, false],
    [10_921, 1000, 10_920, true],
    [-10_921, 1000, 10_920, true],
    [50_000, null, null, false],
  ])("with a difference of %i at %s", (difference, toleranceBasisPoints, mostMinutes, past) => {
    const months = [
      month("2026-12", monthPart(109_250, { workedMinutes: 109_250 + difference }), false),
    ];
    const { rules } = part("2026-12-01", "2026-12-31", 40, {
      yearToleranceBasisPoints: toleranceBasisPoints,
    });
    expect(year({ months, rules })).toMatchObject({ mostMinutes, past });
  });

  it("checks six eligible months of extra hours but twelve months of shortfall", () => {
    const past = (difference: number) =>
      year({
        allowanceMonths: 6,
        months: [month("2026-12", monthPart(20000, { workedMinutes: 20000 + difference }))],
      }).past;
    expect(past(5461)).toBe(true);
    expect(past(-5461)).toBe(false);
  });

  it("counts only eligible periods for extra hours and the whole year for shortfalls", () => {
    const mixed = (first: number, second: number) =>
      year({
        allowanceMonths: 6,
        months: [
          month(
            "2026-06",
            monthPart(20000, {
              fullTime: false,
              minutesPerWeek: mins(30),
              allowanceMinutes: 0,
              workedMinutes: 20000 + first,
            }),
          ),
          month(
            "2026-07",
            monthPart(20000, {
              allowanceMinutes: mins(91),
              workedMinutes: 20000 + second,
            }),
            false,
          ),
        ],
      });
    expect(mixed(mins(95), 0)).toMatchObject({ differenceMinutes: mins(95), past: false });
    expect(mixed(-mins(1), mins(91, 1)).past).toBe(true);
    expect(mixed(-mins(183), 0).past).toBe(true);
  });

  it("checks only shortfalls when there is no allowance", () => {
    const { rules } = part("2026-12-01", "2026-12-31", 30);
    const check = (workedMinutes: number) =>
      year({
        months: [month("2026-12", monthPart(20000, { workedMinutes }), false)],
        rules,
      }).past;
    expect(check(40000)).toBe(false);
    expect(check(0)).toBe(true);
  });

  it("keeps the exact percentage alongside the whole-hour limit", () => {
    const later = [monthPart(30)];
    const { rules } = part("2026-12-01", "2026-12-31", 40, { yearToleranceBasisPoints: 1100 });
    expect(year({ later, rules })).toMatchObject({
      mostMinutes: mins(200),
      allowanceMinutes: mins(200),
      toleranceBasisPoints: 1100,
    });
  });

  it("marks a missing holiday balance even when days are left", () => {
    expect(year({ holidays: { ...HOLIDAYS, unknown: 2026 } }).holidayBalanceKnown).toBe(false);
  });

  it("does not take holidays left for extra hours", () => {
    const months = [month("2026-12", monthPart(mins(177, 9)))];
    expect(year({ months })).toMatchObject({
      differenceMinutes: 0,
      holidayDays: 5,
      holidayLeftMinutes: mins(28, 34),
    });
    expect(year({ months, holidays: { ...HOLIDAYS, left: -2 } })).toMatchObject({
      holidayDays: 0,
      holidayLeftMinutes: 0,
    });
  });

  it("counts days from earlier years in the holiday still to take", () => {
    const holidays = holidayYear({
      year: 2027,
      today: "2027-01-04",
      parts: [part("2027-01-01", "2027-12-31")],
      holidays: dates("2027-07-01", 28),
      publicHolidays: [],
      before: null,
      earlier: [{ year: 2026, days: 5 }],
      payroll: 0,
      corrected: null,
      country,
    });
    const months = [month("2027-01", monthPart(mins(177, 9)))];
    expect(year({ year: 2027, until: "2027-01", months, holidays })).toMatchObject({
      holidayDays: 7,
      holidayLeftMinutes: mins(40),
    });
  });

  it("prices holidays left at the hours a week in force, or those still to start", () => {
    const twenty = monthPart(0, { minutesPerWeek: mins(20) });
    const thirty = monthPart(0, { minutesPerWeek: mins(30) });
    const left = (input: Partial<Year>) => year(input).holidayLeftMinutes;
    expect(left({ months: [month("2026-12", twenty)], later: [thirty] })).toBe(857);
    expect(left({ later: [thirty] })).toBe(1286);
    expect(left({})).toBe(0);
  });

  it("has no difference with 0 hours a week", () => {
    const none = monthPart(0, { minutesPerWeek: 0, workedMinutes: mins(12) });
    expect(
      year({ months: [month("2026-12", { ...none, rotaMinutes: mins(6) }, false)] }),
    ).toMatchObject({
      withoutHoursMinutes: mins(12),
      withoutHoursRotaMinutes: mins(6),
    });
    expect(year({ months: [month("2026-12", none)] })).toMatchObject({
      workedMinutes: mins(12),
      differenceMinutes: 0,
    });
  });
});

describe("holidayYear", () => {
  const holidays = (input: Partial<Parameters<typeof holidayYear>[0]>) =>
    holidayYear({
      year: 2026,
      today: "2026-12-30",
      parts: [part("2026-01-01", "2026-12-31")],
      holidays: [],
      publicHolidays: PUBLIC_HOLIDAYS,
      before: null,
      earlier: [],
      payroll: 0,
      corrected: null,
      country,
      ...input,
    });

  it.each<[string, number, ContractPart[], number]>([
    ["1 June to 20 December", 2026, [part("2026-06-01", "2026-12-20")], 17],
    ["1 March on", 2026, [part("2026-03-01", "2026-12-31")], 25],
    ["the whole of a leap year", 2028, [part("2028-01-01", "2028-12-31")], 30],
    ["a contract without a profile", 2026, [part("2026-01-01", "2026-12-31", 40, null)], 30],
    [
      "a rule that changes, rounded once",
      2026,
      [part("2026-01-01", "2026-06-30"), part("2026-07-01", "2026-12-31", 40, { holidayDays: 35 })],
      33,
    ],
  ])("gives the share of the year for %s", (_name, year, parts, forYear) => {
    expect(holidays({ year, parts })).toMatchObject({
      year,
      forYear,
      left: forYear,
      by: `${year}-12-31`,
    });
  });

  it.each([
    [true, 3],
    [false, 2],
  ])("over a public holiday that uses up leave: %s", (publicHolidaysUseLeave, taken) => {
    const parts = [part("2026-01-01", "2026-12-31", 40, { publicHolidaysUseLeave })];
    const result = holidays({
      parts,
      publicHolidays: ["2026-12-08"],
      holidays: dates("2026-12-07", 3),
    });
    expect(result).toMatchObject({ taken, left: 30 - taken });
  });

  it("keeps approved days still to come apart, and out of the days left", () => {
    const result = holidays({ today: "2026-07-02", holidays: dates("2026-07-01", 5) });
    expect(result).toMatchObject({ taken: 2, booked: 3, left: 25 });
  });

  describe("days left of earlier years", () => {
    type Input = Partial<Parameters<typeof holidayYear>[0]>;
    const in2027 = (input: Input) =>
      holidays({
        year: 2027,
        today: "2027-02-01",
        parts: [part("2027-01-01", "2027-12-31")],
        ...input,
      });
    /** 2027 after a 2026 with so many days taken. */
    const after = (takenIn2026: number, input: Input = {}, corrected: number | null = null) => {
      const { year, left } = holidays({ holidays: dates("2026-07-01", takenIn2026), corrected });
      return in2027({ earlier: [{ year, days: left }], ...input });
    };
    const from2026 = (days: number) => [{ year: 2026, days }];
    const in2028 = (earlier: Input["earlier"]) =>
      holidays({
        year: 2028,
        today: "2028-02-01",
        parts: [part("2028-01-01", "2028-12-31")],
        earlier,
      });
    /** The years to hand on to the year after. */
    const handOn = ({ year, left, earlier }: ReturnType<typeof holidayYear>) => [
      ...earlier,
      { year, days: left - earlier.reduce((total, { days }) => total + days, 0) },
    ];

    it("go into the next year once, and are used first", () => {
      expect(after(25)).toMatchObject({ forYear: 30, left: 35, earlier: from2026(5) });
      const three = { holidays: dates("2027-01-11", 3) };
      expect(after(25, three)).toMatchObject({ taken: 3, left: 32, earlier: from2026(2) });
      const six = { holidays: dates("2027-01-11", 6) };
      expect(after(25, six)).toMatchObject({ taken: 6, left: 29, earlier: [] });
    });

    it("are used by booked days and days on payroll too", () => {
      const booked = { holidays: dates("2027-03-01", 2) };
      expect(after(25, booked)).toMatchObject({ booked: 2, left: 33, earlier: from2026(3) });
      expect(after(25, { payroll: 4 })).toMatchObject({ left: 31, earlier: from2026(1) });
      expect(after(25, { ...booked, payroll: 3 })).toMatchObject({ left: 30, earlier: [] });
    });

    it("follow a day of that year approved or withdrawn later", () => {
      expect(after(26)).toMatchObject({ left: 34, earlier: from2026(4) });
      expect(after(24)).toMatchObject({ left: 36, earlier: from2026(6) });
    });

    it("take nothing off the next year when too many were taken", () => {
      expect(holidays({ holidays: dates("2026-07-01", 32) }).left).toBe(-2);
      expect(after(32)).toMatchObject({ left: 30, earlier: [] });
    });

    it("use the oldest of two years first", () => {
      const earlier = [
        { year: 2025, days: 2 },
        { year: 2026, days: 3 },
      ];
      const taking = (days: number) =>
        in2027({ earlier, holidays: dates("2027-01-11", days) }).earlier;
      expect(taking(0)).toEqual(earlier);
      expect(taking(1)).toEqual([{ year: 2025, days: 1 }, earlier[1]]);
      expect(taking(2)).toEqual(from2026(3));
      expect(taking(4)).toEqual(from2026(1));
      expect(taking(5)).toEqual([]);
    });

    it("go on over three years, each year's own days once", () => {
      // 2027 uses the 5 days of 2026 and 22 of its own.
      const last = after(25, { today: "2027-12-31", holidays: dates("2027-01-11", 27) });
      expect(last).toMatchObject({ taken: 27, left: 8, earlier: [] });
      expect(in2028(handOn(last))).toMatchObject({ left: 38, earlier: [{ year: 2027, days: 8 }] });
      // With 3 taken in 2027, 2 days of 2026 are left beside the 30 of 2027.
      const both = after(25, { holidays: dates("2027-01-11", 3) });
      expect(in2028(handOn(both))).toMatchObject({
        left: 62,
        earlier: [...from2026(2), { year: 2027, days: 30 }],
      });

      const notKnown = { year: 2026, days: null };
      const afterNotKnown = in2027({ earlier: [notKnown] });
      expect(in2028([notKnown, ...handOn(afterNotKnown)])).toMatchObject({
        left: 60,
        earlier: [{ year: 2027, days: 30 }],
        unknown: 2026,
      });
    });

    it("are corrected in their own year", () => {
      // 2 of the 3 days left were taken in January, then the last one was taken off.
      const january = { holidays: dates("2027-01-11", 2) };
      expect(after(27, january)).toMatchObject({ left: 31, earlier: from2026(1) });
      expect(after(27, january, -1)).toMatchObject({ corrected: 0, left: 30, earlier: [] });
    });

    describe("with more corrected down than the year has of its own", () => {
      const corrected = (input: Input = {}) =>
        in2027({ earlier: from2026(5), corrected: -32, ...input });

      it("make up for it, and are never more than all that is left", () => {
        expect(corrected()).toMatchObject({ forYear: 30, left: 3, earlier: from2026(3) });
      });

      it("go into the year after without what they made up for", () => {
        expect(in2028(handOn(corrected()))).toMatchObject({ left: 33, earlier: from2026(3) });
      });

      it("make up for it when the rule for the year is lowered later", () => {
        const parts = [part("2027-01-01", "2027-12-31", 40, { holidayDays: 2 })];
        expect(corrected({ parts, corrected: -5 })).toMatchObject({
          forYear: 2,
          left: 2,
          earlier: from2026(2),
        });
      });

      it("make up for it from the oldest, beside the days used", () => {
        const earlier = [{ year: 2025, days: 1 }, ...from2026(5)];
        expect(corrected({ earlier, holidays: dates("2027-03-01", 1) })).toMatchObject({
          left: 3,
          earlier: from2026(3),
        });
      });
    });

    it("are not known when the holiday taken before was left empty and none is recorded", () => {
      const before = (days: number | null) => ({ until: "2026-10-31", days });
      const november = dates("2026-11-03", 2);
      expect(holidays({ before: before(null), holidays: november })).toMatchObject({
        taken: 2,
        unknown: 2026,
      });
      expect(holidays({ before: before(0), holidays: november })).toMatchObject({
        taken: 2,
        left: 28,
        unknown: null,
      });
      expect(
        holidays({ before: before(null), holidays: ["2026-10-31", ...november] }),
      ).toMatchObject({ taken: 3, left: 27, unknown: null });
      expect(holidays({}).unknown).toBe(null);
    });

    describe("with the holiday taken before left empty and none recorded", () => {
      const sofia = (corrected: number | null) =>
        holidays({ before: { until: "2026-10-31", days: null }, corrected });

      it("are known once a manager corrects them, and go on", () => {
        const { year, left, unknown } = sofia(-25);
        expect({ year, left, unknown }).toEqual({ year: 2026, left: 5, unknown: null });
        expect(in2027({ earlier: [{ year, days: left }] })).toMatchObject({
          left: 35,
          earlier: from2026(5),
          unknown: null,
        });
      });

      it("are known when corrected to the same number", () => {
        expect(sofia(0)).toMatchObject({ corrected: 0, left: 30, unknown: null });
      });

      it("are not known when nobody corrected them", () => {
        expect(sofia(null)).toMatchObject({ corrected: 0, left: 30, unknown: 2026 });
      });
    });

    it("stay not known for an earlier year when only this one is corrected", () => {
      const earlier = [{ year: 2026, days: null }];
      expect(in2027({ earlier, corrected: -3 })).toMatchObject({ left: 27, unknown: 2026 });
    });

    it("say the next year that they are not known, and none go on", () => {
      expect(in2027({ earlier: [{ year: 2026, days: null }] })).toMatchObject({
        left: 30,
        earlier: [],
        unknown: 2026,
      });
      expect(after(25).unknown).toBe(null);
    });
  });

  it("takes off days on payroll and adds corrections", () => {
    expect(holidays({ payroll: 4, corrected: -1 })).toMatchObject({
      payroll: 4,
      corrected: -1,
      left: 25,
    });
  });

  it("puts holidays taken before in place of those recorded before counting starts", () => {
    const result = holidays({
      before: { until: "2026-10-31", days: 12 },
      holidays: [...dates("2026-07-01", 10), "2026-10-31", "2026-11-03"],
    });
    expect(result).toMatchObject({ taken: 13, left: 17 });
  });

  it.each(["2026-12-21", "2027-01-04", "2027-02-15"])("still has Hugo's 3 days on %s", (today) => {
    const parts = [part("2026-06-01", "2026-12-20")];
    const result = holidays({ today, parts, holidays: dates("2026-07-01", 14) });
    expect(result).toMatchObject({ year: 2026, taken: 14, left: 3, earlier: [] });
    const earlier = [{ year: 2025, days: 2 }];
    expect(holidays({ today, parts, earlier, holidays: dates("2026-07-01", 14) }).left).toBe(5);
  });

  it("counts only days under this contract", () => {
    const parts = [part("2026-06-01", "2026-12-20")];
    expect(holidays({ parts, holidays: ["2026-05-31", "2026-06-01", "2026-12-21"] }).taken).toBe(1);
  });

  it("counts Monday to Friday for a country that does", () => {
    const result = holidays({ country: WEEKDAYS, holidays: dates("2026-01-09", 4) });
    expect(result.taken).toBe(2);
  });
});
