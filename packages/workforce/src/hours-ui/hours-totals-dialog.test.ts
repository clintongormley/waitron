import { formatMonthInSentence } from "@waitron/shared";
import type { YearHours } from "../hours-year.js";
import { render } from "lit";
import { afterEach, expect, it } from "vitest";
import type { PersonMonth, RunHolidays } from "../hours-totals-types.js";
import {
  holidayPreview,
  paidHoursWarning,
  owedCard,
  holidayCard,
  monthCard,
  yearCard,
  totalsStyles,
} from "./hours-totals-dialog.js";

import { cleanup, mount } from "@waitron/ui/src/test-helpers.js";
import { hoursText } from "./strings.js";

afterEach(cleanup);

async function holidays(
  changes: Partial<RunHolidays> = {},
  locale = "en-GB",
  today = "2027-01-02",
  ended = false,
  corrections?: Parameters<typeof holidayCard>[6],
  change?: Parameters<typeof holidayCard>[7],
) {
  const root = (await mount("<div></div>")).attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [totalsStyles.styleSheet!];
  const card = root.appendChild(document.createElement("div"));
  render(
    holidayCard(
      {
        year: 2027,
        forYear: 30,
        taken: 1,
        booked: 0,
        payroll: 0,
        corrected: 0,
        cameIn: [{ year: 2026, days: 3 }],
        correctedSince: [],
        left: 32,
        earlier: [{ year: 2026, days: 2 }],
        unknown: null,
        by: "2027-12-31",
        ...changes,
      },
      "2026-11-01",
      today,
      locale,
      ended,
      undefined,
      corrections,
      change,
    ),
    card,
  );
  const sum = card.querySelector("wt-sum-lines")!;
  await sum.updateComplete;
  return {
    card,
    figures: Array.from(sum.shadowRoot!.querySelectorAll("dt,dd"), (el) =>
      el.textContent.replace(/\s+/g, " ").trim(),
    ),
    notes: card.textContent.replace(/\s+/g, " ").trim(),
  };
}

const winter = [
  { year: 2027, from: "2027-12-27", through: "2027-12-31", days: 5, before: 6, after: 11 },
  { year: 2028, from: "2028-01-01", through: "2028-01-05", days: 5, before: 25, after: 30 },
];

it("opens the whole booking from either year but deducts only this year's days", async () => {
  const booking = { absenceId: "winter", startsOn: "2027-12-27", endsOn: "2028-01-05" };
  const opened: string[] = [];
  const preview = await mount("<div></div>");
  const input = {
    booked: 5,
    left: 27,
    bookings: [
      { ...booking, from: booking.startsOn, through: "2027-12-31", days: 5 },
      { ...booking, from: "2028-01-01", through: booking.endsOn, days: 5 },
    ],
  };
  const { card, figures } = await holidays(
    input,
    "en-GB",
    "2027-08-04",
    false,
    undefined,
    (id, _opener, cardYear) => {
      opened.push(id);
      render(holidayPreview(winter, cardYear, "en-GB", "Holidays left today"), preview);
    },
  );
  expect(figures.slice(-4)).toEqual([
    "Booked 27 – 31 Dec 2027Change…",
    "−5 days",
    "Left",
    "27 days",
  ]);
  const lists = card.querySelectorAll("wt-sum-lines");
  expect(lists[1]!.label).toBe("Holidays in 2028");
  expect(lists[1]!.total).toBe("");
  expect(lists[1]!.lines[0]!.value).toBe("5 days");
  for (const list of lists) {
    const button = list.shadowRoot!.querySelector("wt-button")!;
    expect(button.getAttribute("aria-label")?.replace(/\s/g, " ")).toBe(
      "Change holiday, 27 Dec 2027 – 5 Jan 2028",
    );
    button.click();
    expect(Array.from(preview.querySelectorAll("wt-sum-lines"), (sum) => sum.total)).toEqual([
      "11 days",
      "",
    ]);
  }
  expect(opened).toEqual(["winter", "winter"]);
  const narrow = await holidays(input, "eu-ES", "2027-08-04", false, undefined, () => {});
  narrow.card.style.cssText = "width:358px;font-family:var(--wt-font-family)";
  const nodes = narrow.card
    .querySelector("wt-sum-lines")!
    .shadowRoot!.querySelector("dt:has(wt-button)")!.childNodes;
  const label = Array.from(nodes).find((n) => n.nodeType === Node.TEXT_NODE)!;
  const range = document.createRange();
  range.setStart(label, label.textContent!.indexOf("2027"));
  range.setEnd(label, label.textContent!.length);
  expect(range.getClientRects()).toHaveLength(1);
  const own = await holidays(input);
  expect(own.figures.slice(-4)).toEqual(["Booked", "−5 days", "Left", "27 days"]);
  expect(own.card.querySelectorAll("wt-sum-lines")).toHaveLength(1);
});

it("keeps January's opening days in the sum but warns only about days still left", async () => {
  const { figures, notes } = await holidays();
  expect(figures).toEqual([
    "From 2026",
    "+3 days",
    "For 2027",
    "30 days",
    "Taken",
    "−1 day",
    "Left",
    "32 days",
  ]);
  expect(notes).toContain("Of which from 2026, 2 days");
  expect(notes).toContain("To be taken by 31 Dec 2027");
  const used = await holidays({ taken: 3, left: 30, earlier: [] });
  expect(used.figures).toEqual([
    "From 2026",
    "+3 days",
    "For 2027",
    "30 days",
    "Taken",
    "−3 days",
    "Left",
    "30 days",
  ]);
  expect(used.notes).not.toContain("Of which");
});

it("adds Ana's correction to this year's seven days once, with its date, reason and author", async () => {
  const { figures, notes } = await holidays(
    {
      year: 2026,
      cameIn: [],
      earlier: [],
      taken: 23,
      corrected: 2,
      correctionChanges: [{ id: "ana", days: 2 }],
      left: 9,
      by: "2026-12-31",
    },
    "en-GB",
    "2026-10-16",
    false,
    [
      {
        id: "ana",
        side: "holidays",
        holidayYear: 2026,
        on: "2026-10-15",
        by: "Marc Vidal",
        reason: "Two days worked",
        fromAmount: 7,
        toAmount: 9,
      },
    ],
  );
  expect(figures).toEqual([
    "For 2026",
    "30 days",
    "Taken",
    "−23 days",
    "Corrected 15 Oct 2026 · Days left of 2026 Two days worked · Marc Vidal",
    "+2 days",
    "Left",
    "9 days",
  ]);
  expect(notes).not.toContain("Two days worked");
});

it("puts the Basque correction label before the already formatted date", () => {
  expect(hoursText("eu-ES", "hours.corrected_on", { date: "15" })).toBe(
    hoursText("eu-ES", "attendance.corrected") + ": 15",
  );
});

it("keeps holiday history separate from the days still counted, even after a replacement", async () => {
  const row = {
    id: "a",
    side: "holidays" as const,
    holidayYear: 2026,
    on: "2027-01-02",
    by: "Alex Morgan",
    reason: "Booked twice",
    fromAmount: 3,
    toAmount: 0,
  };
  const { figures, notes } = await holidays(
    {
      taken: 0,
      correctionChanges: [{ id: row.id, days: -3 }],
      correctedSince: [{ year: 2026, days: -3 }],
      earlier: [],
      left: 30,
    },
    "en-GB",
    "2027-01-04",
    false,
    [
      {
        ...row,
        id: "old",
        on: "2026-12-30",
        reason: "Earlier leave",
        by: null,
        fromAmount: 9,
        toAmount: 6,
      },
      row,
      { ...row, id: "time", side: "time_off", holidayYear: null, reason: "Extra shift" },
    ],
  );
  expect(figures).toEqual([
    "From 2026",
    "+3 days",
    "Corrected 2 Jan 2027 · Days left of 2026 Booked twice · Alex Morgan",
    "−3 days",
    "For 2027",
    "30 days",
    "Left",
    "30 days",
  ]);
  expect(notes).toContain(
    "Corrected 30 Dec 2026 · Days left of 2026 · 9 days → 6 days Earlier leave",
  );
  expect(notes).not.toContain("Booked twice");
  expect(notes).not.toContain("Extra shift");
  expect(notes).not.toContain("Of which");
});

it("shows both earlier years and separates corrections from what came in", async () => {
  const { figures, notes } = await holidays({
    cameIn: [
      { year: 2025, days: 4 },
      { year: 2026, days: 3 },
    ],
    correctedSince: [{ year: 2025, days: -1 }],
    booked: 1,
    left: 34,
    earlier: [
      { year: 2025, days: 1 },
      { year: 2026, days: 3 },
    ],
  });
  expect(figures).toEqual([
    "From 2025",
    "+4 days",
    "From 2026",
    "+3 days",
    "Correction for 2025",
    "−1 day",
    "For 2027",
    "30 days",
    "Taken",
    "−1 day",
    "Booked",
    "−1 day",
    "Left",
    "34 days",
  ]);
  expect(notes).toContain("Of which from 2025, 1 day");
  expect(notes).toContain("Of which from 2026, 3 days");
});

it("withholds the unknown year's balance but shows the next year's known days", async () => {
  const unknown = { unknown: 2026, cameIn: [], earlier: [], left: 29 };
  const own = await holidays({ ...unknown, year: 2026, by: "2026-12-31" });
  expect(own.figures).not.toContain("29 days");
  expect(own.notes).toContain("Days left of 2026 not known");
  const next = await holidays(unknown);
  expect(next.figures.slice(-2)).toEqual(["Left", "29 days"]);
  expect(next.notes).toContain("holiday taken before 1 Nov 2026 not entered");
});

it("shows the Spanish holiday card with no deadline when nothing remains", async () => {
  const { figures, notes } = await holidays(
    { cameIn: [], earlier: [], taken: 30, left: 0 },
    "es-ES",
  );
  const t = hoursText.bind(null, "es-ES");
  expect(figures).toEqual([
    t("hours.holiday_for", { year: "2027" }),
    t("hours.many_days", { n: "30" }),
    t("hours.holiday_taken"),
    t("hours.many_days", { n: "−30" }),
    t("hours.holiday_left"),
    t("hours.many_days", { n: "0" }),
  ]);
  expect(notes).toBe(t("hours.holiday_title", { year: "2027" }));
});

it("highlights the deadline from four weeks before it and omits it after the contract ends", async () => {
  const color = async (today: string) => {
    const { card } = await holidays({}, "en-GB", today);
    return getComputedStyle(card.querySelector("wt-sum-lines")!.nextElementSibling!).color;
  };
  expect(await color("2027-12-03")).not.toBe(await color("2027-12-02"));
  expect((await holidays({}, "en-GB", "2027-12-03", true)).notes).not.toContain("To be taken by");
});

async function month(changes: Partial<PersonMonth>, locale = "en-GB", tips?: number) {
  const card = await mount("<div></div>");
  render(
    monthCard(
      {
        month: "2026-12",
        workedMinutes: 8180,
        nightWorkedMinutes: 0,
        rotaMinutes: 960,
        rotaUntil: "2026-12-31",
        contractMinutes: 10629,
        publicHolidays: { days: 3, minutes: 1200 },
        leave: [{ kind: "holiday", days: 3, minutes: 1029 }],
        differenceMinutes: 740,
        withoutHoursMinutes: 0,
        withoutHoursRotaMinutes: 0,
        beforeCountFromMinutes: 0,
        publicHolidayWorkedMinutes: 0,
        payrollMinutes: 0,
        payrollDays: 0,
        ...changes,
      },
      "2026-12-03",
      locale,
      tips,
    ),
    card,
  );
  expect(card.querySelector("wt-sum-lines")).toBeTruthy();
  const sum = card.querySelector("wt-sum-lines")!;
  await sum.updateComplete;
  return {
    figures: Array.from(sum.shadowRoot!.querySelectorAll("dt,dd"), (el) => el.textContent.trim()),
    raw: card.textContent,
    notes: card.textContent.replace(/\s+/g, " ").trim(),
  };
}

it("shows a payroll reduction below the sum with its original month", async () => {
  const { notes, raw } = await month({ payrollChanges: [{ month: "2026-11", minutes: -30 }] });
  expect(raw).toContain("November\u00a02026");
  expect(notes).toContain("Extra hours on payroll, from November 2026 −30 min");
});

it("uses the part-time label on a change as on the original payroll", async () => {
  const { notes } = await month(
    { payrollChanges: [{ month: "2026-11", minutes: 60, partTime: true }] },
    "es-ES",
  );
  expect(notes).toContain(
    hoursText("es-ES", "hours.part_payroll") + ", de " + formatMonthInSentence("2026-11", "es-ES"),
  );
});

it("names each kind of paid hour in a month with both contracts", async () => {
  const { notes } = await month({ payrollMinutes: 90, partTimePayrollMinutes: 60 }, "es-ES");
  expect(notes).toContain(hoursText("es-ES", "hours.extra_payroll") + " 30 min");
  expect(notes).toContain(hoursText("es-ES", "hours.part_payroll") + " 1 h");
});

it("uses the singular for one day of holiday in Spanish", async () => {
  const { figures } = await month({ leave: [{ kind: "holiday", days: 1, minutes: 343 }] }, "es-ES");
  expect(figures).toContain(
    hoursText("es-ES", "hours.pay_holiday", {
      days: hoursText("es-ES", "hours.one_day", { n: "1" }),
    }),
  );
});

it("shows the eligible half year even when the shortfall limit covers twelve months", async () => {
  expect((await annual({ allowanceMinutes: 5460 })).notes).toContain(
    "Most extra hours from 2026 to give back, 10% 91 h",
  );
});

it("shows Diego's month with leave and tips and Marta's without leave", async () => {
  const diego = await month({}, "en-GB", 10120);
  expect(diego.figures).toEqual([
    "Worked",
    "136 h 20 min",
    "On the rota until 31 Dec",
    "16 h",
    "Contract",
    "−177 h 9 min",
    "3 public holidays",
    "+20 h",
    "3 days of holiday",
    "+17 h 9 min",
    "Difference at month end",
    "+12 h 20 min",
  ]);
  expect(diego.notes).toMatch(/December 2026\s*Tips\s*€101.20/);
  const marta = await month(
    {
      workedMinutes: 6500,
      rotaMinutes: 600,
      contractMinutes: 7971,
      publicHolidays: { days: 3, minutes: 900 },
      leave: [],
      differenceMinutes: 29,
    },
    "en-GB",
    12010,
  );
  expect(marta.figures).toEqual([
    "Worked",
    "108 h 20 min",
    "On the rota until 31 Dec",
    "10 h",
    "Contract",
    "−132 h 51 min",
    "3 public holidays",
    "+15 h",
    "Difference at month end",
    "+29 min",
  ]);
  expect(marta.notes).toContain("€120.10");
});

it("shows excluded shifts only under the total, before payroll", async () => {
  const { figures, notes } = await month({
    rotaMinutes: 360,
    withoutHoursRotaMinutes: 360,
    differenceMinutes: -220,
    payrollMinutes: 60,
  });
  expect(figures).toEqual([
    "Worked",
    "136 h 20 min",
    "Contract",
    "−177 h 9 min",
    "3 public holidays",
    "+20 h",
    "3 days of holiday",
    "+17 h 9 min",
    "Difference at month end",
    "−3 h 40 min",
  ]);
  expect(notes).toMatch(
    /Shifts on the rota without contract hours, not counted\s*6 h\s*Extra hours on payroll/,
  );
});

it("deducts excluded hours, itemises leave and shows payroll separately in a closed month", async () => {
  const result = await month({
    workedMinutes: 600,
    rotaMinutes: 0,
    rotaUntil: null,
    beforeCountFromMinutes: 60,
    withoutHoursMinutes: 120,
    contractMinutes: 1800,
    publicHolidays: { days: 0, minutes: 0 },
    leave: [
      { kind: "sick_leave", days: 1, minutes: 300 },
      { kind: "leave", days: 2, minutes: 600 },
      { kind: "unpaid", days: 1, minutes: 300 },
    ],
    differenceMinutes: -180,
    payrollMinutes: 90,
    payrollDays: 1,
  });
  expect(result.figures).toEqual([
    "Worked",
    "10 h",
    "Before 3\u00a0Dec\u00a02026",
    "−1 h",
    "Worked without contract hours",
    "−2 h",
    "Contract",
    "−30 h",
    "1 day of sick leave",
    "+5 h",
    "2 days of leave",
    "+10 h",
    "1 day of unpaid leave",
    "+5 h",
    "Difference at month end",
    "−3 h",
  ]);
  expect(result.notes).toMatch(/Extra hours on payroll\s*1 h 30 min\s*Holidays on payroll\s*1 day/);
  expect(result.notes).not.toContain("Tips");
});

it("shows no difference for zero contract hours and distinguishes zero tips from withheld tips", async () => {
  const result = await month(
    {
      rotaMinutes: 0,
      rotaUntil: null,
      withoutHoursMinutes: 8180,
      contractMinutes: 0,
      publicHolidays: { days: 0, minutes: 0 },
      leave: [],
      differenceMinutes: null,
    },
    "es-ES",
    0,
  );
  expect(result.figures).toEqual([
    hoursText("es-ES", "hours.total_worked"),
    "136 h 20 min",
    hoursText("es-ES", "hours.without_hours"),
    "−136 h 20 min",
    hoursText("es-ES", "hours.month_difference"),
    "—",
  ]);
  expect(result.notes).toContain(hoursText("es-ES", "hours.tips"));
  expect(result.notes).toMatch(/0,00\s*€/);
});

it.each([
  [true, "Custom rule"],
  [false, "Full time"],
] as const)("names the limit without a profile, custom=%s", async (custom, source) => {
  const card = await mount("<div></div>");
  render(
    paidHoursWarning({ year: 2026, minutes: 4920, limitMinutes: 4800, custom }, "en-GB", 0),
    card,
  );
  expect(card.textContent.replace(/\s+/g, " ")).toContain(source + ": up to 80 h.");
});

async function annual(
  changes: Partial<YearHours> = {},
  locale = "en-GB",
  paidYear?: { year: number; minutes: number; limitMinutes: number },
) {
  const card = await mount("<div></div>");
  render(
    yearCard(
      {
        since: null,
        workedMinutes: 109577,
        withoutHoursMinutes: 0,
        withoutHoursRotaMinutes: 0,
        rotaUntil: "2026-12-31",
        rotaMinutes: 960,
        contractMinutes: 109257,
        differenceMinutes: 540,
        beforeMinutes: null,
        closedMinutes: 540,
        openMonths: [],
        yearClosed: { month: "2026-11", minutes: 540 },
        yearOpenMonths: [{ month: "2026-12", minutes: 740 }],
        toleranceBasisPoints: 1000,
        mostMinutes: 10920,
        allowanceMinutes: 10920,
        past: false,
        holidayBalanceKnown: true,
        contractHolidayDays: 30,
        holidayDays: 0,
        holidayLeftMinutes: 0,
        ...changes,
      },
      "2026",
      "2026-11-01",
      locale,
      false,
      paidYear,
    ),
    card,
  );
  const sum = card.querySelector("wt-sum-lines")!;
  await sum.updateComplete;
  return {
    figures: Array.from(sum.shadowRoot!.querySelectorAll("dt,dd"), (el) => el.textContent.trim()),
    notes: card.textContent.replace(/\s+/g, " ").trim(),
  };
}

it("omits a holiday deduction of zero days from the contract label", async () => {
  const { figures } = await annual({ contractHolidayDays: 0 });
  expect(figures).toContain("Contract, without public holidays");
  expect(figures.join(" ")).not.toContain("0 days of holiday");
});

it("shows the paid hours warning only on the matching year's card", async () => {
  const paid = { year: 2026, minutes: 4320, limitMinutes: 4800 };
  expect((await annual({}, "en-GB", paid)).notes).toMatch(
    /December, still open.*Paid extra hours in 2026 72 \/ 80 h.*Most extra hours from 2026/,
  );
  expect((await annual({}, "en-GB", { ...paid, year: 2027 })).notes).not.toContain(
    "Paid extra hours",
  );
  expect((await annual({ paid }, "en-GB", { ...paid, year: 2027, minutes: 0 })).notes).toContain(
    "Paid extra hours in 2026 72 / 80 h",
  );
  expect((await annual({}, "en-GB", { ...paid, minutes: 4801 })).notes).toContain(
    "Paid extra hours in 2026 80 h 1 min / 80 h",
  );
});

it("keeps work and shifts at zero weekly hours out of the annual balance", async () => {
  const { figures, notes } = await annual({
    workedMinutes: 56 * 60,
    withoutHoursMinutes: 12 * 60,
    rotaMinutes: 6 * 60,
    withoutHoursRotaMinutes: 6 * 60,
    contractMinutes: 40 * 60,
    yearClosed: null,
    yearOpenMonths: [{ month: "2026-12", minutes: 240 }],
  });
  expect(figures.slice(-2)).toEqual(["Over the contract", "4 h"]);
  expect(figures).toContain("−12 h");
  expect(notes).toContain("Shifts on the rota without contract hours, not counted 6 h");
});

it("ends the year card’s rota line at the last published week", async () => {
  const { figures } = await annual({ rotaUntil: "2026-12-27" });
  expect(figures).toContain("On the rota until 27\u00a0Dec");
});

it("keeps the rota hours without promising a date across a gap", async () => {
  expect((await annual({ rotaUntil: null })).figures).toContain("Rota");
});

it("shows Diego's whole year even from November, including the open December", async () => {
  const { figures, notes } = await annual();
  expect(figures).toEqual([
    "Worked until today",
    "1,826 h 17 min",
    "On the rota until 31\u00a0Dec",
    "16 h",
    "Contract, without public holidays and 30 days of holiday",
    "−1,820 h 57 min",
    "Over the contract",
    "21 h 20 min",
  ]);
  expect(notes).toMatch(
    /Hours in 2026\s*Until 30 Nov\s*\+9 h\s*December, still open\s*\+12 h 20 min/,
  );
  expect(notes).toContain("Most extra hours from 2026 to give back, 10% 182 h");
});

it("separates earlier hours, both open months and the known holiday in hours left", async () => {
  const input = {
    workedMinutes: 600,
    rotaMinutes: 0,
    contractMinutes: 3600,
    beforeMinutes: -60,
    yearClosed: null,
    yearOpenMonths: [
      { month: "2026-11", minutes: -120 },
      { month: "2026-12", minutes: 30 },
    ],
    holidayDays: 5,
    holidayLeftMinutes: 1714,
    mostMinutes: null,
    toleranceBasisPoints: null,
  };
  const { figures, notes } = await annual(input);
  expect(figures.slice(-2)).toEqual(["Left to work", "50 h"]);
  expect(notes).toMatch(
    /Before 1 Nov 2026\s*−1 h\s*November, still open\s*−2 h\s*December, still open\s*\+30 min/,
  );
  expect(notes).toContain("Of which 5 days of holiday, 28 h 34 min");
  expect(notes).not.toContain("Most extra hours");
  expect((await annual({ ...input, holidayBalanceKnown: false })).notes).not.toContain("Of which");
});

it("shows Marta's remaining hours and the exact allowance in Spanish", async () => {
  const locale = "es-ES";
  const { figures, notes } = await annual(
    {
      workedMinutes: 107340,
      rotaMinutes: 600,
      contractMinutes: 108271,
      contractHolidayDays: 26,
      yearClosed: { month: "2026-11", minutes: -360 },
      yearOpenMonths: [{ month: "2026-12", minutes: 29 }],
      toleranceBasisPoints: 1025,
      mostMinutes: 11098,
      allowanceMinutes: 0,
    },
    locale,
  );
  expect(figures.filter((_, index) => index % 2)).toEqual([
    "1789 h",
    "10 h",
    "−1804 h 31 min",
    "5 h 31 min",
  ]);
  expect(figures[6]).toBe(hoursText(locale, "hours.year_left"));
  expect(notes).toMatch(/−6 h\s*\p{Lu}.*\+29 min/u);
  expect(notes).toMatch(/−6 h.*\+29 min.*10,25 %\s*184 h 58 min/);
});

async function balance(data: Parameters<typeof owedCard>[0], locale = "en-GB") {
  const card = await mount("<div></div>");
  render(owedCard(data, "2026-08-01", "2027-01-03", locale), card);
  const sum = card.querySelector("wt-sum-lines")!;
  await sum.updateComplete;
  return {
    figures: Array.from(sum.shadowRoot!.querySelectorAll("dt,dd"), (el) =>
      el.textContent.replace(/\s+/g, " ").trim(),
    ),
    notes: Array.from(card.querySelectorAll("[slot=header], .figure"), (el) => el.textContent)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim(),
    warnings: Array.from(card.querySelectorAll(".warning"), (el) =>
      el.textContent.replace(/\s+/g, " ").trim(),
    ),
  };
}

it("shows Diego's closed months and warns only about the four hours due in four weeks", async () => {
  const result = await balance({
    lines: [
      { kind: "month", month: "2026-08", minutes: 480 },
      { kind: "month", month: "2026-09", minutes: 360 },
      { kind: "month", month: "2026-10", minutes: -600 },
      { kind: "month", month: "2026-11", minutes: 300 },
    ],
    owed: [
      { minutes: 240, by: "2027-01-31" },
      { minutes: 300, by: "2027-03-31" },
    ],
    makeUp: [],
    totalMinutes: 540,
    monthEnd: null,
  });
  expect(result.figures).toEqual([
    "August 2026",
    "+8 h",
    "September 2026",
    "+6 h",
    "October 2026",
    "−10 h",
    "November 2026",
    "+5 h",
    "Owed today",
    "9 h",
  ]);
  expect(result.notes).toBe(
    "Time off owed To be taken by 31 Jan 2027 4 h To be taken by 31 Mar 2027 5 h",
  );
  expect(result.warnings).toHaveLength(1);
  expect(result.warnings[0]).toContain("4 h");
});

it("keeps Marta's six hours to make up separate from the forecast in both languages", async () => {
  const data = {
    lines: [{ kind: "month" as const, month: "2026-11", minutes: -360 }],
    owed: [],
    makeUp: [{ month: "2026-11", minutes: 360, by: "2027-11-30" }],
    totalMinutes: -360,
    monthEnd: { month: "2026-12", differenceMinutes: 29, totalMinutes: -331 },
  };
  const result = await balance(data);
  expect(result.figures).toEqual(["November 2026", "−6 h", "Today", "6 h"]);
  expect(result.notes).toBe(
    "Hours to make up At month end, with December 29 min over 5 h 31 min To be made up by 30 Nov 2027, not taken off pay 6 h",
  );
  const es = await balance(data, "es-ES");
  expect(es.figures.slice(1)).toEqual(["−6 h", hoursText("es-ES", "hours.total_today"), "6 h"]);
  expect(es.notes).toContain("5 h 31 min");
  expect(es.notes).toContain("30 nov 2027");
});

it("keeps the original payroll hours beside the reduction after a correction", async () => {
  const result = await balance({
    lines: [
      { kind: "month", month: "2026-12", minutes: 300 },
      {
        kind: "payroll",
        month: "2026-12",
        minutes: -300,
        id: "p",
        reduction: { original: 330, less: 30 },
      },
    ],
    owed: [],
    makeUp: [],
    totalMinutes: 0,
    monthEnd: null,
  });
  expect(result.figures.slice(2, 4)).toEqual([
    "On December’s payroll 5 h 30 min, 30 min less since",
    "−5 h",
  ]);
});

it("accounts for carried time, payroll, corrections and lapsed hours and shows a short month", async () => {
  const result = await balance({
    lines: [
      { kind: "before", minutes: 240 },
      { kind: "payroll", month: "2026-09", minutes: -240, id: "p" },
      { kind: "month", month: "2026-10", minutes: -60 },
      { kind: "lapsed", on: "2026-11-30", minutes: 60 },
      { kind: "correction", minutes: 210, id: "c" },
    ],
    owed: [{ minutes: 210, by: "2027-03-31" }],
    makeUp: [],
    totalMinutes: 210,
    monthEnd: { month: "2026-12", differenceMinutes: -84, totalMinutes: 126 },
  });
  expect(result.figures).toEqual([
    "Before 1 Aug 2026",
    "+4 h",
    "On September’s payroll",
    "−4 h",
    "October 2026",
    "−1 h",
    "Lapsed 30 Nov 2026",
    "+1 h",
    "Corrected",
    "+3 h 30 min",
    "Owed today",
    "3 h 30 min",
  ]);
  expect(result.notes).toContain("At month end, with December 1 h 24 min short 2 h 6 min");
});

it("uses the time off deadline rather than the holiday deadline in Spanish", async () => {
  const result = await balance(
    {
      lines: [{ kind: "month", month: "2026-11", minutes: 60 }],
      owed: [{ minutes: 60, by: "2027-01-31" }],
      makeUp: [],
      totalMinutes: 60,
      monthEnd: null,
    },
    "es-ES",
  );
  expect(result.notes).toContain(hoursText("es-ES", "hours.owed_by", { date: "31 ene 2027" }));
});

it("pairs each time adjustment with its own date, reason and author without a removal action", async () => {
  const card = await mount("<div></div>");
  const first = {
    id: "a",
    side: "time_off" as const,
    holidayYear: null,
    on: "2026-12-30",
    by: "Alex Morgan",
    reason: "Stock count",
    fromAmount: 0,
    toAmount: 180,
  };
  render(
    owedCard(
      {
        lines: [
          { kind: "correction", minutes: 180, id: "a" },
          { kind: "correction", minutes: -60, id: "b" },
        ],
        owed: [{ minutes: 120, by: null }],
        makeUp: [],
        totalMinutes: 120,
        monthEnd: null,
      },
      "2026-08-01",
      "2026-12-31",
      "en-GB",
      undefined,
      undefined,
      undefined,
      [
        {
          ...first,
          id: "b",
          on: "2026-12-31",
          by: null,
          reason: "Break",
          fromAmount: 180,
          toAmount: 120,
        },
        first,
      ],
    ),
    card,
  );
  const sum = card.querySelector("wt-sum-lines")!;
  await sum.updateComplete;
  expect(
    Array.from(sum.shadowRoot!.querySelectorAll("dt,dd"), (el) =>
      el.textContent.replace(/\s+/g, " ").trim(),
    ),
  ).toEqual([
    "Corrected 30 Dec 2026 Stock count · Alex Morgan",
    "+3 h",
    "Corrected 31 Dec 2026 Break",
    "−1 h",
    "Owed today",
    "2 h",
  ]);
  expect(sum.shadowRoot!.querySelector("wt-button")).toBeNull();
});

it("shows only the card year's balance when cancelling across New Year", async () => {
  const root = await mount("<div></div>");
  render(holidayPreview(winter, 2027, "en-GB", "Holidays left today"), root);
  const figures = await Promise.all(
    Array.from(root.querySelectorAll("wt-sum-lines"), async (list) => {
      await list.updateComplete;
      return Array.from(list.shadowRoot!.querySelectorAll("dt,dd"), (node) =>
        node.textContent.replace(/\s+/g, " ").trim(),
      );
    }),
  );
  expect(figures).toEqual([
    [
      "Holidays left today",
      "6 days",
      "No longer on leave: 27 – 31 Dec 2027",
      "+5 days",
      "Holidays left",
      "11 days",
    ],
    ["No longer on leave: 1 – 5 Jan 2028", "5 days"],
  ]);
});

it("adds the days carried from December inside the January sum", async () => {
  const root = await mount("<div></div>");
  const parts = [winter[0]!, { ...winter[1]!, before: 30, after: 40 }];
  render(holidayPreview(parts, 2028, "en-GB", "Holidays left today"), root);
  const sum = Array.from(root.querySelectorAll("wt-sum-lines")).find((x) => x.total === "40 days")!;
  await sum.updateComplete;
  expect(sum.lines).toContainEqual({ label: "From 2027", value: "+5 days" });
});

it("shows the day released even when the remaining holiday is unknown", async () => {
  const root = await mount("<div></div>");
  render(
    holidayPreview(
      [
        {
          year: 2027,
          from: "2027-08-09",
          through: "2027-08-09",
          days: 1,
          before: null,
          after: null,
        },
      ],
      2027,
      "en-GB",
      "Holidays left today",
    ),
    root,
  );
  const sum = root.querySelector("wt-sum-lines")!;
  await sum.updateComplete;
  expect(
    Array.from(sum.shadowRoot!.querySelectorAll("dd"), (node) => node.textContent.trim()),
  ).toEqual(["—", "+1 day", "—"]);
});

it("distinguishes opposite changes for the same month in English", async () => {
  const { notes } = await month({
    payrollChanges: [
      { month: "2026-11", minutes: 60, partTime: true },
      { month: "2026-11", minutes: -60 },
      { month: "2026-10", minutes: 30, partTime: true },
    ],
  });
  expect(notes).toContain("Extra hours (part time) on payroll, from November 2026 +1 h");
  expect(notes).toContain("Extra hours (full time) on payroll, from November 2026 −1 h");
  expect(notes).toContain("Extra hours on payroll, from October 2026 +30 min");
});
