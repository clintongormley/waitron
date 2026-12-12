import { describe, expect, it } from "vitest";
import { fixDay, rotaShift } from "../../test/fix-my-hours-fixtures.js";
import { fixMyHoursRows } from "./fix-my-hours-rows.js";
import { rotaButtons, rotaPressed } from "./fix-my-hours-rota.js";

const opened = (times: Parameters<typeof fixDay>[0], ...rota: ReturnType<typeof rotaShift>[]) => {
  const day = { ...fixDay(times), rotaShifts: rota };
  return { day, rows: fixMyHoursRows(day, []) };
};

describe("Fix my hours rota buttons", () => {
  it("offers one button for the day's rota shift, filling the shift's clock-in and clock-out", () => {
    const { day, rows } = opened(
      [
        ["in", "2026-11-26T17:10"],
        ["out", "2026-11-26T21:20"],
      ],
      rotaShift("2026-11-26T17:00", "2026-11-26T23:30"),
    );
    expect(rotaButtons(day, rows)).toEqual([
      {
        range: "17:00–23:30",
        in: 0,
        out: 1,
        starts: { date: "2026-11-26", time: "17:00" },
        ends: { date: "2026-11-26", time: "23:30" },
      },
    ]);
  });

  it("offers no button on a day with no rota shift", () => {
    const { day, rows } = opened([
      ["in", "2026-11-26T17:10"],
      ["out", "2026-11-26T21:20"],
    ]);
    expect(rotaButtons(day, rows)).toEqual([]);
    expect(rotaButtons({ ...day, rotaShifts: undefined }, rows)).toEqual([]);
  });

  it("gives each of two rota shifts the clocked pair nearest its own times", () => {
    const { day, rows } = opened(
      [
        ["in", "2026-11-26T12:05"],
        ["out", "2026-11-26T15:30"],
        ["in", "2026-11-26T19:10"],
        ["out", "2026-11-26T21:20"],
      ],
      rotaShift("2026-11-26T12:00", "2026-11-26T15:30"),
      rotaShift("2026-11-26T19:00", "2026-11-26T23:30"),
    );
    expect(rotaButtons(day, rows).map(({ range, in: start, out }) => [range, start, out])).toEqual([
      ["12:00–15:30", 0, 1],
      ["19:00–23:30", 2, 3],
    ]);
  });

  it("skips the breaks between a shift's clock-in and clock-out", () => {
    const { day, rows } = opened(
      [
        ["in", "2026-11-26T17:10"],
        ["break_start", "2026-11-26T20:15"],
        ["break_end", "2026-11-26T20:45"],
        ["out", "2026-11-26T21:20"],
      ],
      rotaShift("2026-11-26T17:00", "2026-11-26T23:30"),
    );
    expect(rotaButtons(day, rows).map(({ in: start, out }) => [start, out])).toEqual([[0, 3]]);
  });

  it("fills the empty shift of a day with no times", () => {
    const { day, rows } = opened([], rotaShift("2026-11-26T17:00", "2026-11-26T23:30"));
    expect(rotaButtons(day, rows).map(({ in: start, out }) => [start, out])).toEqual([[0, 1]]);
  });

  it("dates a rota shift ending after midnight on the next day, as My hours shows it", () => {
    const { day, rows } = opened(
      [
        ["in", "2026-11-26T20:00"],
        ["out", "2026-11-26T23:40", true],
      ],
      rotaShift("2026-11-26T20:00", "2026-11-27T00:30"),
    );
    const [button] = rotaButtons(day, rows);
    expect([button!.range, button!.ends]).toEqual([
      "20:00–00:30 (+1)",
      { date: "2026-11-27", time: "00:30" },
    ]);
  });

  it("is pressed only while the pair's dates and times are the rota's", () => {
    const { day, rows } = opened(
      [
        ["in", "2026-11-26T17:10"],
        ["out", "2026-11-26T21:20"],
      ],
      rotaShift("2026-11-26T17:00", "2026-11-26T23:30"),
    );
    const [button] = rotaButtons(day, rows);
    expect(rotaPressed(rows, button!)).toBe(false);
    const filled = rows.map((row, index) => ({
      ...row,
      ...(index === 0 ? { time: "17:00" } : { time: "23:30" }),
    }));
    expect(rotaPressed(filled, button!)).toBe(true);
    expect(
      rotaPressed(
        filled.map((row) => ({ ...row, date: "2026-11-27" })),
        button!,
      ),
    ).toBe(false);
    filled[1]!.time = "23:15";
    expect(rotaPressed(filled, button!)).toBe(false);
  });
});
