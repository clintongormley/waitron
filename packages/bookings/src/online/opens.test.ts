import { expect, it } from "vitest";
import type { BusinessDayClock } from "@waitron/shared";
import { openDates, type Opens } from "./opens.js";

const clock: BusinessDayClock = {
  timeZone: "Europe/Madrid",
  dayCutover: "05:00",
  cutoverChanges: [],
};
const MONDAYS: Opens = { kind: "weekly", weekday: 1, at: "10:00", weeks: 4 };
const SUNDAY_NIGHTS: Opens = { kind: "weekly", weekday: 0, at: "02:30", weeks: 2 };
const daily = (days: number): Opens => ({ kind: "daily", days });
const monthly = (day: number, months: 1 | 2 | 3 = 1): Opens => ({
  kind: "monthly",
  day,
  at: "10:00",
  months,
});

it.each`
  what                                                                                 | opens                                                    | now                    | furthest        | at                     | from            | to
  ${"every day, after midnight in the same business day"}                              | ${daily(60)}                                             | ${"2027-01-10T01:00Z"} | ${"2027-03-10"} | ${"2027-01-10T04:00Z"} | ${"2027-03-11"} | ${"2027-03-11"}
  ${"every day, before the night the clock goes forward"}                              | ${daily(1)}                                              | ${"2027-03-27T12:00Z"} | ${"2027-03-28"} | ${"2027-03-28T03:00Z"} | ${"2027-03-29"} | ${"2027-03-29"}
  ${"every week, one minute before the opening"}                                       | ${MONDAYS}                                               | ${"2027-01-11T08:59Z"} | ${"2027-01-31"} | ${"2027-01-11T09:00Z"} | ${"2027-02-01"} | ${"2027-02-07"}
  ${"every week, at the opening"}                                                      | ${MONDAYS}                                               | ${"2027-01-11T09:00Z"} | ${"2027-02-07"} | ${"2027-01-18T09:00Z"} | ${"2027-02-08"} | ${"2027-02-14"}
  ${"every Sunday, one minute before that day's opening"}                              | ${{ kind: "weekly", weekday: 0, at: "10:00", weeks: 2 }} | ${"2027-01-03T08:59Z"} | ${"2027-01-03"} | ${"2027-01-03T09:00Z"} | ${"2027-01-04"} | ${"2027-01-10"}
  ${"every week, at an opening after midnight while Sunday's business day still runs"} | ${{ kind: "weekly", weekday: 1, at: "00:30", weeks: 2 }} | ${"2027-01-10T23:30Z"} | ${"2027-01-24"} | ${"2027-01-17T23:30Z"} | ${"2027-01-25"} | ${"2027-01-31"}
  ${"a time the clock skips, one minute before the gap"}                               | ${SUNDAY_NIGHTS}                                         | ${"2027-03-28T00:59Z"} | ${"2027-03-28"} | ${"2027-03-28T01:00Z"} | ${"2027-03-29"} | ${"2027-04-04"}
  ${"a time the clock skips, right after the gap"}                                     | ${SUNDAY_NIGHTS}                                         | ${"2027-03-28T01:00Z"} | ${"2027-04-04"} | ${"2027-04-04T00:30Z"} | ${"2027-04-05"} | ${"2027-04-11"}
  ${"a time the clock repeats, one minute before the first"}                           | ${SUNDAY_NIGHTS}                                         | ${"2027-10-31T00:29Z"} | ${"2027-10-31"} | ${"2027-10-31T00:30Z"} | ${"2027-11-01"} | ${"2027-11-07"}
  ${"a time the clock repeats, between the two"}                                       | ${SUNDAY_NIGHTS}                                         | ${"2027-10-31T01:00Z"} | ${"2027-11-07"} | ${"2027-11-07T01:30Z"} | ${"2027-11-08"} | ${"2027-11-14"}
  ${"every month, across New Year"}                                                    | ${monthly(1)}                                            | ${"2026-12-31T21:00Z"} | ${"2027-01-31"} | ${"2027-01-01T09:00Z"} | ${"2027-02-01"} | ${"2027-02-28"}
  ${"day 31, one minute before the last day of February's opening"}                    | ${monthly(31)}                                           | ${"2027-02-28T08:59Z"} | ${"2027-02-28"} | ${"2027-02-28T09:00Z"} | ${"2027-03-01"} | ${"2027-03-31"}
  ${"day 31, at the last day of February's opening"}                                   | ${monthly(31)}                                           | ${"2027-02-28T09:00Z"} | ${"2027-03-31"} | ${"2027-03-31T08:00Z"} | ${"2027-04-01"} | ${"2027-04-30"}
  ${"day 31 and three months, in a leap year's February"}                              | ${monthly(31, 3)}                                        | ${"2028-02-28T12:00Z"} | ${"2028-04-30"} | ${"2028-02-29T09:00Z"} | ${"2028-05-01"} | ${"2028-05-31"}
`("$what", ({ opens, now, furthest, at, from, to }) => {
  expect(openDates(opens, new Date(now), clock)).toEqual({
    furthest,
    next: { at: new Date(at), from, to },
  });
});
