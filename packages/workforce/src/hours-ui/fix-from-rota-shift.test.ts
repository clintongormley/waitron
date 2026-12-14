import { describe, expect, it } from "vitest";
import { fixDay, rotaShift } from "../../test/fix-my-hours-fixtures.js";
import { emptyRow, type FixRow } from "./fix-my-hours-rows.js";
import { rotaShiftFilled, rotaShiftRows, windowRotaButtons } from "./fix-from-rota-shift.js";

const asked = (starts: string, ends: string) => ({
  ...rotaShift(starts, ends),
  businessDay: "2026-11-26",
  dayStarts: "05:00",
});
const shown = (rows: FixRow[]) =>
  rows.map(({ kind, shift, date, time, optional, target }) => [
    kind,
    shift,
    date,
    time,
    !!optional,
    "missingKind" in target,
  ]);
const typed = (rows: FixRow[], times: Record<number, string>) =>
  rows.map((row, index) => (index in times ? { ...row, time: times[index]! } : row));

describe("Fix my hours rows for a rota shift never clocked", () => {
  it("offers one empty clock-in and clock-out on a day with no times", () => {
    expect(shown(rotaShiftRows(fixDay([]), asked("2026-11-26T17:00", "2026-11-26T23:30")))).toEqual(
      [
        ["in", 0, "2026-11-26", "", false, true],
        ["out", 0, "2026-11-26", "", false, true],
      ],
    );
  });

  it("adds the shift's empty pair after a clocked lunch, for a rota dinner", () => {
    const day = fixDay([
      ["in", "2026-11-26T12:05"],
      ["out", "2026-11-26T15:30"],
    ]);
    expect(shown(rotaShiftRows(day, asked("2026-11-26T19:00", "2026-11-26T23:30")))).toEqual([
      ["in", 0, "2026-11-26", "12:05", false, false],
      ["out", 0, "2026-11-26", "15:30", false, false],
      ["in", 1, "2026-11-26", "", false, true],
      ["out", 1, "2026-11-26", "", false, true],
    ]);
  });

  it("puts the shift's empty pair before a clocked dinner, for a rota lunch, numbering the dinner after it", () => {
    const day = fixDay([
      ["in", "2026-11-26T19:10"],
      ["break_start", "2026-11-26T20:00"],
      ["break_end", "2026-11-26T20:15"],
      ["out", "2026-11-26T21:20"],
    ]);
    expect(shown(rotaShiftRows(day, asked("2026-11-26T12:00", "2026-11-26T15:30")))).toEqual([
      ["in", 0, "2026-11-26", "", false, true],
      ["out", 0, "2026-11-26", "", false, true],
      ["in", 1, "2026-11-26", "19:10", false, false],
      ["break_start", 1, "2026-11-26", "20:00", false, false],
      ["break_end", 1, "2026-11-26", "20:15", false, false],
      ["out", 1, "2026-11-26", "21:20", false, false],
    ]);
  });

  it("compares the rota start by its instant, so a clocked shift starting after midnight follows the evening", () => {
    const day = fixDay([
      ["in", "2026-11-27T00:30"],
      ["out", "2026-11-27T03:00"],
    ]);
    const rows = rotaShiftRows(day, asked("2026-11-26T19:00", "2026-11-26T23:30"));
    expect(shown(rows)).toEqual([
      ["in", 0, "2026-11-26", "", false, true],
      ["out", 0, "2026-11-26", "", false, true],
      ["in", 1, "2026-11-27", "00:30", false, false],
      ["out", 1, "2026-11-27", "03:00", false, false],
    ]);
  });

  it("is filled once both of the shift's times hold a time, whatever an added break holds", () => {
    const day = fixDay([
      ["in", "2026-11-26T12:05"],
      ["out", "2026-11-26T15:30"],
    ]);
    const rows = rotaShiftRows(day, asked("2026-11-26T19:00", "2026-11-26T23:30"));
    expect(rotaShiftFilled(rows)).toBe(false);
    expect(rotaShiftFilled(typed(rows, { 2: "19:00" }))).toBe(false);
    expect(rotaShiftFilled(typed(rows, { 3: "23:30" }))).toBe(false);
    expect(rotaShiftFilled(typed(rows, { 2: "19:00", 3: "23:3" }))).toBe(false);
    const filled = typed(rows, { 2: "19:00", 3: "23:30" });
    expect(rotaShiftFilled(filled)).toBe(true);
    const withBreak = [
      ...filled.slice(0, 3),
      { ...emptyRow("break_start", 1), added: 1 },
      { ...emptyRow("break_end", 1), added: 1 },
      filled[3]!,
    ];
    expect(rotaShiftFilled(withBreak)).toBe(true);
    expect(
      rotaShiftFilled(
        typed(rotaShiftRows(fixDay([]), asked("2026-11-26T17:00", "2026-11-26T23:30")), {
          0: "17:00",
          1: "23:30",
        }),
      ),
    ).toBe(true);
  });

  it("binds the one pill to the shift's empty times, not an open shift's empty clock-out, and counts only those times as filled", () => {
    const dinner = asked("2026-11-26T19:00", "2026-11-26T23:30");
    const day = { ...fixDay([["in", "2026-11-26T19:00"]]), rotaShifts: [dinner] };
    const rows = rotaShiftRows(day, dinner);
    expect(shown(rows)).toEqual([
      ["in", 0, "2026-11-26", "19:00", false, false],
      ["out", 0, "2026-11-26", "", true, true],
      ["in", 1, "2026-11-26", "", false, true],
      ["out", 1, "2026-11-26", "", false, true],
    ]);
    expect(
      windowRotaButtons(day, rows, dinner).map(({ range, in: start, out }) => [range, start, out]),
    ).toEqual([["19:00–23:30", 2, 3]]);
    expect(
      windowRotaButtons(day, rows, undefined).map(({ in: start, out }) => [start, out]),
    ).toEqual([[0, 1]]);
    expect(rotaShiftFilled(typed(rows, { 1: "23:30", 2: "19:00" }))).toBe(false);
    expect(rotaShiftFilled(typed(rows, { 2: "19:00", 3: "23:30" }))).toBe(true);
  });
});
