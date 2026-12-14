import { describe, expect, it } from "vitest";
import { fixDay } from "../../test/fix-my-hours-fixtures.js";
import { tillUseChoices } from "./fix-from-till-use.js";

const tillUse = (wall: string) => ({
  at: new Date(Date.parse(`${wall}:00.000Z`) - 3_600_000).toISOString(),
  offsetMinutes: 60,
});

describe("tillUseChoices", () => {
  const evening = fixDay([
    ["in", "2026-11-26T17:10"],
    ["break_start", "2026-11-26T19:00"],
    ["break_end", "2026-11-26T19:20"],
    ["out", "2026-11-26T21:20"],
  ]);

  it("offers the shift's clock-in when the till was used before the first shift", () => {
    expect(tillUseChoices(evening, tillUse("2026-11-26T16:52"))).toEqual([
      {
        kind: "change",
        clock: "in",
        range: "17:10–21:20",
        time: "17:10",
        row: 0,
        target: { entryId: "in-0" },
      },
      { kind: "separate-shift" },
    ]);
  });

  it("offers the shift's clock-out when the till was used after the last shift", () => {
    expect(tillUseChoices(evening, tillUse("2026-11-26T21:40"))).toEqual([
      {
        kind: "change",
        clock: "out",
        range: "17:10–21:20",
        time: "21:20",
        row: 3,
        target: { entryId: "out-3" },
      },
      { kind: "separate-shift" },
    ]);
  });

  it("offers the earlier shift's clock-out and the later shift's clock-in between two shifts", () => {
    const day = fixDay([
      ["in", "2026-11-26T12:05"],
      ["out", "2026-11-26T15:30"],
      ["in", "2026-11-26T19:10"],
      ["out", "2026-11-26T21:20"],
    ]);
    expect(tillUseChoices(day, tillUse("2026-11-26T17:45"))).toEqual([
      {
        kind: "change",
        clock: "out",
        range: "12:05–15:30",
        time: "15:30",
        row: 1,
        target: { entryId: "out-1" },
      },
      {
        kind: "change",
        clock: "in",
        range: "19:10–21:20",
        time: "19:10",
        row: 2,
        target: { entryId: "in-2" },
      },
      { kind: "separate-shift" },
    ]);
  });

  it("offers only a shift to add on a day with no recorded shift", () => {
    expect(tillUseChoices(fixDay([]), tillUse("2026-11-26T16:52"))).toEqual([
      { kind: "add-shift" },
    ]);
    const onlyEarlierShiftsEnd = fixDay([["out", "2026-11-27T02:00"]], "2026-11-27");
    expect(tillUseChoices(onlyEarlierShiftsEnd, tillUse("2026-11-27T16:52"))).toEqual([
      { kind: "add-shift" },
    ]);
  });

  it("offers no clock-out for a shift without one, naming it by its clock-in alone", () => {
    const open = fixDay([["in", "2026-11-26T17:10"]]);
    expect(tillUseChoices(open, tillUse("2026-11-26T16:52"))).toEqual([
      {
        kind: "change",
        clock: "in",
        range: "17:10",
        time: "17:10",
        row: 0,
        target: { entryId: "in-0" },
      },
      { kind: "separate-shift" },
    ]);
    expect(tillUseChoices(open, tillUse("2026-11-26T22:00"))).toEqual([{ kind: "separate-shift" }]);

    const unclosedFirst = fixDay([
      ["in", "2026-11-26T12:05"],
      ["in", "2026-11-26T19:10"],
      ["out", "2026-11-26T21:20"],
    ]);
    expect(tillUseChoices(unclosedFirst, tillUse("2026-11-26T17:45"))).toEqual([
      {
        kind: "change",
        clock: "in",
        range: "19:10–21:20",
        time: "19:10",
        row: 2,
        target: { entryId: "in-1" },
      },
      { kind: "separate-shift" },
    ]);
  });

  it("compares the till use by its instant, so a use after midnight follows a shift ending after midnight", () => {
    const late = fixDay([
      ["in", "2026-11-26T20:00"],
      ["out", "2026-11-27T01:30"],
    ]);
    expect(tillUseChoices(late, tillUse("2026-11-27T01:50"))).toEqual([
      {
        kind: "change",
        clock: "out",
        range: "20:00–01:30 (+1)",
        time: "01:30 (+1)",
        row: 1,
        target: { entryId: "out-1" },
      },
      { kind: "separate-shift" },
    ]);
  });

  it("leaves out a shift clocked in on an earlier day", () => {
    const day = fixDay(
      [
        ["out", "2026-11-27T02:00"],
        ["in", "2026-11-27T17:00"],
        ["out", "2026-11-27T21:00"],
      ],
      "2026-11-27",
    );
    expect(tillUseChoices(day, tillUse("2026-11-27T03:00"))).toEqual([
      {
        kind: "change",
        clock: "in",
        range: "17:00–21:00",
        time: "17:00",
        row: 0,
        target: { entryId: "in-1" },
      },
      { kind: "separate-shift" },
    ]);
  });
});
