import { describe, expect, it } from "vitest";
import { fixDay } from "../../test/fix-my-hours-fixtures.js";
import {
  canSendFix,
  changedTimes,
  fixMyHoursRows,
  isSkipped,
  withShiftDates,
} from "./fix-my-hours-rows.js";

const shown = (rows: ReturnType<typeof fixMyHoursRows>) =>
  rows.map(({ kind, date, time, optional }) => [kind, date, time, !!optional]);

describe("Fix my hours rows", () => {
  it("lists every time of the day in order, breaks between clock-in and clock-out", () => {
    const day = fixDay([
      ["in", "2026-11-26T17:10"],
      ["break_start", "2026-11-26T20:15"],
      ["break_end", "2026-11-26T20:45"],
      ["out", "2026-11-26T21:20"],
    ]);
    expect(shown(fixMyHoursRows(day, []))).toEqual([
      ["in", "2026-11-26", "17:10", false],
      ["break_start", "2026-11-26", "20:15", false],
      ["break_end", "2026-11-26", "20:45", false],
      ["out", "2026-11-26", "21:20", false],
    ]);
  });

  it("adds an empty clock-out after a clock-in that has none, required when the question asks for it", () => {
    const day = fixDay([["in", "2026-11-26T17:10"]]);
    expect(shown(fixMyHoursRows(day, []))).toEqual([
      ["in", "2026-11-26", "17:10", false],
      ["out", "2026-11-26", "", true],
    ]);
    expect(shown(fixMyHoursRows(day, ["out"]))).toEqual([
      ["in", "2026-11-26", "17:10", false],
      ["out", "2026-11-26", "", false],
    ]);
    expect(fixMyHoursRows(day, ["out"])[1]!.target).toEqual({ missingKind: "out" });
  });

  it("gives an empty day the question's clock-in and clock-out, both to fill", () => {
    expect(shown(fixMyHoursRows(fixDay([]), ["in", "out"]))).toEqual([
      ["in", "2026-11-26", "", false],
      ["out", "2026-11-26", "", false],
    ]);
  });

  it("adds the question's missing clock-out even when no shift is left open", () => {
    const day = fixDay([["out", "2026-11-26T21:20", true]]);
    expect(shown(fixMyHoursRows(day, ["out"]))).toEqual([
      ["out", "2026-11-26", "21:20", false],
      ["out", "2026-11-26", "", false],
    ]);
  });

  it("offers an empty clock-in and clock-out, both to fill, on a day with no times", () => {
    expect(shown(fixMyHoursRows(fixDay([]), []))).toEqual([
      ["in", "2026-11-26", "", false],
      ["out", "2026-11-26", "", false],
    ]);
  });

  it("puts a time earlier than its shift's clock-in on the next day, and moves it back when the clock-in moves", () => {
    const day = fixDay([
      ["in", "2026-11-26T20:00"],
      ["out", "2026-11-26T23:40", true],
    ]);
    const rows = fixMyHoursRows(day, []);
    rows[1] = { ...rows[1]!, time: "00:30" };
    const later = withShiftDates(rows, day.date);
    expect(later.map(({ date }) => date)).toEqual(["2026-11-26", "2026-11-27"]);
    later[0] = { ...later[0]!, time: "00:10" };
    expect(withShiftDates(later, day.date).map(({ date }) => date)).toEqual([
      "2026-11-26",
      "2026-11-26",
    ]);
  });

  it("keeps a recorded clock-in on its own date and dates the rest of its shift from it", () => {
    const day = fixDay([
      ["in", "2026-11-27T01:00"],
      ["out", "2026-11-27T04:00"],
    ]);
    const rows = withShiftDates(
      fixMyHoursRows(day, []).map((row, index) => (index ? { ...row, time: "00:30" } : row)),
      day.date,
    );
    expect(rows.map(({ date }) => date)).toEqual(["2026-11-27", "2026-11-28"]);
  });

  it("sends only the times that changed or were filled, never an empty optional one", () => {
    const day = fixDay([
      ["in", "2026-11-26T17:10"],
      ["out", "2026-11-26T21:20", true],
      ["in", "2026-11-26T22:00"],
    ]);
    const rows = fixMyHoursRows(day, []);
    expect(rows.map(isSkipped)).toEqual([false, false, false, true]);
    const resolved = rows
      .filter((row) => !isSkipped(row))
      .map(({ original }) => structuredClone(original));
    resolved[1] = { ...resolved[1]!, at: "2026-11-26T21:45:00.000Z" };
    expect(changedTimes(rows, resolved)).toEqual([
      { target: { entryId: "out-1" }, at: "2026-11-26T21:45:00.000Z", offsetMinutes: 60 },
    ]);
    const filled = rows.map((row) => ({ ...row, time: row.time || "23:00" }));
    const added = {
      target: { missingKind: "out" as const },
      at: "2026-11-26T22:00:00.000Z",
      offsetMinutes: 60,
    };
    expect(
      changedTimes(filled, [...rows.slice(0, 3).map(({ original }) => original), added]),
    ).toEqual([added]);
  });

  it("allows sending only once a time differs from how the window opened and Why is filled", () => {
    const day = fixDay([
      ["in", "2026-11-26T17:10"],
      ["out", "2026-11-26T21:20"],
    ]);
    const opened = fixMyHoursRows(day, []);
    const changed = opened.map((row, index) => (index ? { ...row, time: "22:45" } : row));
    expect(canSendFix(opened, opened, "Left after closing the bar.")).toBe(false);
    expect(canSendFix(changed, opened, "  ")).toBe(false);
    expect(canSendFix(changed, opened, "Left after closing the bar.")).toBe(true);
    const offset = opened.map((row, index) => (index ? { ...row, offset: "120" } : row));
    expect(canSendFix(offset, opened, "Repeated hour")).toBe(true);
  });
});
