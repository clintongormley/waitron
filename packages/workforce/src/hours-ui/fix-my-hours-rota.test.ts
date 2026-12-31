import { describe, expect, it } from "vitest";
import { fixDay, rotaShift } from "../../test/fix-my-hours-fixtures.js";
import { fixMyHoursRows } from "./fix-my-hours-rows.js";
import { rotaButtons, rotaPressed } from "./fix-my-hours-rota.js";

const opened = (times: Parameters<typeof fixDay>[0], ...rota: ReturnType<typeof rotaShift>[]) => {
  const day = { ...fixDay(times), rotaShifts: rota };
  return { day, rows: fixMyHoursRows(day, []) };
};

describe("Fix my hours rota buttons", () => {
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

  it("offers no button while no shift has both a clock-in and a clock-out", () => {
    const { day, rows } = opened([], rotaShift("2026-11-26T17:00", "2026-11-26T23:30"));
    expect(rotaButtons(day, rows.slice(0, 1))).toEqual([]);
  });

  it("leaves out a rota shift whose nearest recorded shift is closer to another", () => {
    const { day, rows } = opened(
      [
        ["in", "2026-11-26T19:10"],
        ["out", "2026-11-26T21:20"],
      ],
      rotaShift("2026-11-26T12:00", "2026-11-26T15:30"),
      rotaShift("2026-11-26T19:00", "2026-11-26T23:30"),
    );
    expect(rotaButtons(day, rows).map(({ range }) => range)).toEqual(["19:00–23:30"]);
  });

  it("keeps every rota shift's button on a day with no times, each filling the empty shift", () => {
    const { day, rows } = opened(
      [],
      rotaShift("2026-11-26T12:00", "2026-11-26T15:30"),
      rotaShift("2026-11-26T19:00", "2026-11-26T23:30"),
    );
    expect(rotaButtons(day, rows).map(({ range, in: start, out }) => [range, start, out])).toEqual([
      ["12:00–15:30", 0, 1],
      ["19:00–23:30", 0, 1],
    ]);
  });

  it("gives a recorded shift as near to two rota shifts to the earlier one", () => {
    const { day, rows } = opened(
      [
        ["in", "2026-11-26T14:00"],
        ["out", "2026-11-26T18:00"],
      ],
      rotaShift("2026-11-26T12:00", "2026-11-26T16:00"),
      rotaShift("2026-11-26T16:00", "2026-11-26T20:00"),
    );
    expect(rotaButtons(day, rows).map(({ range }) => range)).toEqual(["12:00–16:00"]);
  });

  it("leaves out a rota shift not worked when the other was worked in two parts", () => {
    const { day, rows } = opened(
      [
        ["in", "2026-11-26T12:00"],
        ["out", "2026-11-26T13:30"],
        ["in", "2026-11-26T14:00"],
        ["out", "2026-11-26T15:30"],
      ],
      rotaShift("2026-11-26T12:00", "2026-11-26T15:30"),
      rotaShift("2026-11-26T19:00", "2026-11-26T23:30"),
    );
    expect(rotaButtons(day, rows).map(({ range }) => range)).toEqual(["12:00–15:30"]);
  });

  it("is not pressed when the pair has the rota's times on another date", () => {
    const { day, rows } = opened(
      [
        ["in", "2026-11-26T17:10"],
        ["out", "2026-11-26T21:20"],
      ],
      rotaShift("2026-11-26T17:00", "2026-11-26T23:30"),
    );
    const [button] = rotaButtons(day, rows);
    const filled = [
      { ...rows[0]!, time: "17:00" },
      { ...rows[1]!, time: "23:30" },
    ];
    expect(rotaPressed(filled, button!)).toBe(true);
    expect(
      rotaPressed(
        filled.map((row) => ({ ...row, date: "2026-11-27" })),
        button!,
      ),
    ).toBe(false);
  });
});
