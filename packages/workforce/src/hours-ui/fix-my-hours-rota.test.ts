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
