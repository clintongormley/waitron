import { setLocale } from "@waitron/dashboard-kit";
import { afterEach, expect, it } from "vitest";
import { periodHours, periodHoursDays } from "./period-hours-summary.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";

afterEach(() => setLocale("en"));

const overnight = { periodId: "dinner", startsAt: "20:00", endsAt: "00:30" };

it("keeps equal hours on either side of a gap separate and Sunday last", () => {
  const week = [
    { weekday: 0, slots: [overnight] },
    { weekday: 1, slots: [overnight] },
    { weekday: 2, slots: [{ ...overnight, periodId: "bar" }] },
    { weekday: 3, slots: [overnight] },
  ];
  expect(periodHours(week, "dinner").map((run) => [periodHoursDays(run), run.spans])).toEqual([
    ["Mon", ["20:00–00:30"]],
    ["Wed", ["20:00–00:30"]],
    ["Sun", ["20:00–00:30"]],
  ]);
});

it("names one shared run across all seven days in the screen's language", () => {
  const week = Array.from({ length: 7 }, (_, weekday) => ({ weekday, slots: [overnight] }));
  const runs = periodHours(week, "dinner");
  expect(runs.map(periodHoursDays)).toEqual(["Every day"]);
  setLocale("es");
  expect(runs.map(periodHoursDays)).toEqual([VENUE_SERVICE_STRINGS.es["period.every_day"]]);
});
