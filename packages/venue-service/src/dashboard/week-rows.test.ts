import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { stationShowModel } from "./station-show.js";
import { setLocale } from "@waitron/dashboard-kit";
import type { LocalDate } from "../hours-types.js";
import type { OpeningHoursMonth } from "../opening-hours-calendar.js";
import { DEPARTMENTS, monthModel } from "../testing/opening-hours-month-fixture.js";
import { monthNames } from "./opening-hours-day.js";
import { weekDates, weekDays, weekMonth, weekRows, weekStationRows } from "./week-rows.js";

beforeEach(() => setLocale("en"));
afterEach(() => setLocale("en"));

const names = monthNames(DEPARTMENTS);

function rowsOn(date: LocalDate, chosen: string, model: OpeningHoursMonth = monthModel()) {
  return weekRows(
    model.days.find((d) => d.date === date)!,
    chosen,
    names,
  );
}

function terraceClosed(date: LocalDate, closed: { startsAt: string; endsAt: string }[]) {
  const model = monthModel();
  model.days = model.days.map((d) =>
    d.date === date
      ? {
          ...d,
          departments: d.departments.map((dep) =>
            dep.departmentId === "rest" ? { ...dep, zones: [{ zoneId: "terrace", closed }] } : dep,
          ),
        }
      : d,
  );
  return model;
}

describe("weekDates, weekMonth and weekDays", () => {
  it("finds Monday to Sunday of a date's week and the month read that holds it", () => {
    expect(weekDates("2026-12-02")).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
    expect(weekDates("2027-01-03")[0]).toBe("2026-12-28");
    expect(weekMonth("2027-01-02")).toBe("2026-12");
    const days = weekDays(monthModel(), "2027-01-02")!;
    expect(days.map((d) => d.date)).toEqual(weekDates("2027-01-02"));
    expect(days.at(-1)!.date).toBe("2027-01-03");
    expect(weekDays(monthModel(), "2027-01-04")).toBeUndefined();
  });
});

describe("weekRows", () => {
  it("draws a department's ranges and a zone's own hours on 1 December", () => {
    const [rest, terrace, ...more] = rowsOn("2026-12-01", "rest");
    expect(more).toEqual([]);
    expect(rest!.key).toBe("rest");
    expect(rest!.zone).toBe(false);
    expect(rest!.blocks.map((b) => b.text)).toEqual([
      "Breakfast 08:00–11:00",
      "Lunch 13:00–16:00",
      "Dinner 20:00–23:00",
    ]);

    expect(terrace!.key).toBe("terrace");
    expect(terrace!.zone).toBe(true);
    const open = terrace!.blocks;
    expect(open.map((b) => [b.periodId, b.text])).toEqual([
      ["breakfast", ""],
      ["lunch", ""],
      ["dinner", ""],
    ]);
    expect(open[2]!.start).toBe(960);
    expect(terrace!.words).toBe(
      "Breakfast 08:00–11:00 · Lunch 13:00–16:00 · Dinner 22:00–23:00 · closed 20:00–22:00",
    );
    expect(terrace!.empty).toBe("");
  });

  it("shows only effective zone differences beneath their department", () => {
    expect(rowsOn("2026-12-01", "").map((row) => row.key)).toEqual(["rest", "terrace", "bar"]);
    expect(rowsOn("2026-12-02", "rest").map((row) => row.key)).toEqual(["rest"]);
    const beforeOpening = terraceClosed("2026-12-02", [{ startsAt: "06:00", endsAt: "08:00" }]);
    expect(rowsOn("2026-12-02", "rest", beforeOpening).map((row) => row.key)).toEqual(["rest"]);
  });

  it("labels a department that is closed while another is open", () => {
    const [rest, ...zones] = rowsOn("2026-12-06", "rest");
    expect(rest!.blocks).toEqual([]);
    expect(rest!.empty).toBe("Closed all day");
    expect(rest!.words).toBe("Closed");
    expect(zones).toEqual([]);
    const [bar] = rowsOn("2026-12-06", "bar");
    expect(bar!.blocks.length).toBeGreaterThan(0);
    expect(bar!.empty).toBe("");
  });

  it("labels both departments when the whole venue is closed", () => {
    const all = rowsOn("2026-12-25", "");
    expect(all.map((r) => r.key)).toEqual(["rest", "bar"]);
    expect(all.map((r) => r.empty)).toEqual(["Closed all day", "Closed all day"]);
    const [rest, ...zones] = rowsOn("2026-12-25", "rest");
    expect(rest!.empty).toBe("Closed all day");
    expect(zones).toEqual([]);
  });

  it("reads an id the day lacks as every department", () => {
    expect(rowsOn("2026-12-02", "nope").map((r) => r.key)).toEqual(["rest", "bar"]);
  });

  it("places a range that runs past midnight", () => {
    const [bar] = rowsOn("2026-12-02", "bar");
    expect(bar!.blocks).toHaveLength(1);
    expect(bar!.blocks[0]).toMatchObject({
      periodId: "allday",
      start: 240,
      end: 1200,
      startsAt: "10:00",
      endsAt: "02:00",
    });
  });

  it("cuts a zone's closure to the times its department is open", () => {
    const late = rowsOn(
      "2026-12-02",
      "rest",
      terraceClosed("2026-12-02", [{ startsAt: "22:00", endsAt: "05:00" }]),
    )[1]!;
    expect(late.words).toContain("closed 22:00–23:00");
    expect(
      late.blocks.filter((b) => b.periodId === "dinner").map((b) => [b.startsAt, b.endsAt]),
    ).toEqual([["20:00", "22:00"]]);
    expect(late.closures).toMatchObject([{ start: 960, end: 1020 }]);

    const whole = rowsOn(
      "2026-12-02",
      "rest",
      terraceClosed("2026-12-02", [{ startsAt: "07:00", endsAt: "05:00" }]),
    )[1]!;
    expect(whole.blocks).toEqual([]);
    expect(whole.empty).toBe("");
    expect(whole.words).toBe("Closed");
    expect(whole.closures).toMatchObject([
      { start: 120, end: 300 },
      { start: 420, end: 600 },
      { start: 840, end: 1020 },
    ]);
  });

  it("places a range on a 25-hour day up to the day's end", () => {
    const model = monthModel();
    model.days = model.days.map((d) =>
      d.date === "2026-12-02"
        ? {
            ...d,
            endMinute: 1500,
            departments: d.departments.map((dep) =>
              dep.departmentId === "bar"
                ? { ...dep, ranges: [{ periodId: "allday", startsAt: "22:00", endsAt: "07:00" }] }
                : dep,
            ),
          }
        : d,
    );
    const [bar] = rowsOn("2026-12-02", "bar", model);
    expect(bar!.blocks[0]).toMatchObject({ start: 960, end: 1500 });
  });

  it("keeps period detail in the Week's words", () => {
    expect(rowsOn("2026-12-01", "rest").map((row) => row.words)).toEqual([
      "Breakfast 08:00–11:00 · Lunch 13:00–16:00 · Dinner 20:00–23:00",
      "Breakfast 08:00–11:00 · Lunch 13:00–16:00 · Dinner 22:00–23:00 · closed 20:00–22:00",
    ]);
  });

  it("writes its words in Spanish", () => {
    setLocale("es");
    try {
      const terrace = rowsOn("2026-12-01", "rest")[1]!;
      expect(terrace.words).toContain("cerrado 20:00–22:00");
      expect(rowsOn("2026-12-25", "")[0]!.empty).toBe("Cerrado todo el día");
    } finally {
      setLocale("en");
    }
  });
});

describe("weekStationRows", () => {
  const station = { id: "grill", name: "Grill", colour: "red" } as const;
  const model = monthModel();
  const date = "2026-12-02";
  const days = model.days.map((day) => ({
    date: day.date,
    departments: day.date === date ? day.departments : [],
  }));
  const shown = stationShowModel(model, { days }, station)!;
  const stationNames = monthNames(shown.departments);

  it("keeps station identity and omits department zones", () => {
    const day = shown.model.days.find((row) => row.date === date)!;
    const rows = weekStationRows(day, stationNames);
    expect(rows.map(({ key, name, station, zone }) => ({ key, name, station, zone }))).toEqual([
      { key: "grill", name: "Grill", station: true, zone: false },
    ]);
    expect(rows[0]!.blocks.every((block) => block.periodId === "grill")).toBe(true);
    expect(weekStationRows({ ...day, departments: [] }, stationNames)).toEqual([]);
  });

  it("reads Closed even on a date closed all day, and in Spanish", () => {
    const day = shown.model.days.find((row) => row.date === "2026-12-25")!;
    expect(weekStationRows(day, stationNames)[0]).toMatchObject({
      empty: "Closed",
      words: "Closed",
    });
    setLocale("es");
    try {
      expect(weekStationRows(day, stationNames)[0]!.words).toBe("Cerrada");
    } finally {
      setLocale("en");
    }
  });
});

it("joins the hatch and closure words across a period boundary while retaining the open periods", () => {
  const model = terraceClosed("2026-12-02", [{ startsAt: "23:00", endsAt: "00:00" }]);
  const read = model.days.find((day) => day.date === "2026-12-02")!.departments[0]!;
  read.ranges = [
    { periodId: "lunch", startsAt: "09:00", endsAt: "23:15" },
    { periodId: "dinner", startsAt: "23:15", endsAt: "00:00" },
  ];
  const terrace = rowsOn("2026-12-02", "rest", model)[1]!;
  expect(terrace.words).toBe("Lunch 09:00–23:00 · closed 23:00–00:00");
  expect(terrace.closures).toMatchObject([{ start: 1020, end: 1080 }]);
  expect(
    terrace.blocks.map(({ periodId, startsAt, endsAt }) => [periodId, startsAt, endsAt]),
  ).toEqual([["lunch", "09:00", "23:00"]]);
});
