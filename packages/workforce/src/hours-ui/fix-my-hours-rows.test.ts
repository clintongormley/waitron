import { describe, expect, it } from "vitest";
import { fixDay } from "../../test/fix-my-hours-fixtures.js";
import {
  canSendFix,
  changedTimes,
  clockOutsPastNextShift,
  dayHoldsQuestion,
  fixMyHoursDayToRead,
  fixMyHoursOpening,
  fixMyHoursRows,
  isSkipped,
  withShiftDates,
} from "./fix-my-hours-rows.js";
import { dayWithOpenShiftTimes } from "./hours-day-editor.js";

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

  it("adds an empty, optional break end after a break that was never ended, but not while its shift is open", () => {
    const day = fixDay([
      ["in", "2026-11-26T12:00"],
      ["break_start", "2026-11-26T14:00"],
      ["out", "2026-11-26T16:00", true],
      ["in", "2026-11-26T19:00"],
      ["break_start", "2026-11-26T20:00"],
    ]);
    const rows = fixMyHoursRows(day, []);
    expect(shown(rows)).toEqual([
      ["in", "2026-11-26", "12:00", false],
      ["break_start", "2026-11-26", "14:00", false],
      ["break_end", "2026-11-26", "", true],
      ["out", "2026-11-26", "16:00", false],
      ["in", "2026-11-26", "19:00", false],
      ["break_start", "2026-11-26", "20:00", false],
      ["out", "2026-11-26", "", true],
    ]);
    expect(rows[2]).toMatchObject({ target: { missingKind: "break_end" }, shift: 0 });
  });

  it("gives an empty day the question's clock-in and clock-out, both to fill", () => {
    expect(shown(fixMyHoursRows(fixDay([]), ["in", "out"]))).toEqual([
      ["in", "2026-11-26", "", false],
      ["out", "2026-11-26", "", false],
    ]);
  });

  it("adds the question's missing clock-out even when no shift is left open", () => {
    const day = fixDay([
      ["in", "2026-11-26T17:10"],
      ["out", "2026-11-26T21:20", true],
    ]);
    expect(shown(fixMyHoursRows(day, ["out"]))).toEqual([
      ["in", "2026-11-26", "17:10", false],
      ["out", "2026-11-26", "21:20", false],
      ["out", "2026-11-26", "", false],
    ]);
  });

  it("leaves out the times of a shift clocked in on an earlier day", () => {
    const day = fixDay(
      [
        ["break_start", "2026-11-27T01:00"],
        ["break_end", "2026-11-27T01:15"],
        ["out", "2026-11-27T02:00"],
        ["in", "2026-11-27T17:00"],
        ["out", "2026-11-27T21:00"],
      ],
      "2026-11-27",
    );
    expect(shown(fixMyHoursRows(day, []))).toEqual([
      ["in", "2026-11-27", "17:00", false],
      ["out", "2026-11-27", "21:00", false],
    ]);
    const lone = fixDay([["out", "2026-11-27T02:00"]], "2026-11-27");
    expect(shown(fixMyHoursRows(lone, []))).toEqual([
      ["in", "2026-11-27", "", false],
      ["out", "2026-11-27", "", false],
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

  it("keeps a recorded time the person did not change at its recorded date when the clock-in moves", () => {
    const day = fixDay([
      ["in", "2026-11-26T17:10"],
      ["break_start", "2026-11-26T19:00"],
      ["break_end", "2026-11-26T19:15"],
      ["out", "2026-11-26T21:20"],
    ]);
    const rows = fixMyHoursRows(day, []);
    rows[0] = { ...rows[0]!, time: "22:00" };
    expect(withShiftDates(rows, day.date).map(({ date }) => date)).toEqual([
      "2026-11-26",
      "2026-11-26",
      "2026-11-26",
      "2026-11-26",
    ]);
    rows[3] = { ...rows[3]!, time: "01:00" };
    expect(withShiftDates(rows, day.date).map(({ date }) => date)).toEqual([
      "2026-11-26",
      "2026-11-26",
      "2026-11-26",
      "2026-11-27",
    ]);
  });

  it("keeps a new clock-in on the work date whatever time is typed, unless given a date for it", () => {
    const day = fixDay([]);
    const typed = (time: string) =>
      fixMyHoursRows(day, []).map((row, index) => (index ? row : { ...row, time }));
    for (const time of ["23:55", "00:05"])
      expect(withShiftDates(typed(time), day.date).map(({ date }) => date)).toEqual([
        "2026-11-26",
        "2026-11-26",
      ]);
    expect(
      withShiftDates(typed("00:05"), day.date, () => "2026-11-27").map(({ date }) => date),
    ).toEqual(["2026-11-27", "2026-11-27"]);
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

  it("adds an open shift's later times, which its read supplies apart, to the day, each at its latest version", () => {
    const day = fixDay([["in", "2026-11-26T20:00"]]);
    expect(dayWithOpenShiftTimes(day)).toBe(day);
    const later = fixDay([
      ["break_start", "2026-11-27T00:30"],
      ["break_end", "2026-11-27T01:00", true],
    ]).record.entries.map(({ entry }) => entry);
    const moved = {
      ...later[0]!,
      entryId: "moved",
      entryKind: "correction" as const,
      correctsEntryId: later[0]!.entryId,
      correctionStatus: "approved" as const,
      eventAt: "2026-11-26T23:45:00.000Z",
      recordedByPersonId: "manager-1",
      extension: { ...later[0]!.extension!, authorKind: "manager" as const },
    };
    day.clockOutPreviewEntries = [...later, moved];
    const merged = dayWithOpenShiftTimes(day);
    expect(
      merged.record.entries.map(({ entry, author, effective }) => [
        entry.entryId,
        author,
        effective,
      ]),
    ).toEqual([
      ["in-0", { kind: "worker", personId: null }, true],
      ["break_start-0", { kind: "worker", personId: day.personId }, false],
      ["break_end-1", { kind: "automatic", personId: null }, true],
      ["moved", { kind: "manager", personId: "manager-1" }, true],
    ]);
    expect(shown(fixMyHoursRows(merged, ["out"]))).toEqual([
      ["in", "2026-11-26", "20:00", false],
      ["break_start", "2026-11-27", "00:45", false],
      ["break_end", "2026-11-27", "01:00", false],
      ["out", "2026-11-26", "", false],
    ]);
  });

  it("finds the clock-outs at or after the next shift's clock-in, passing over an empty optional one", () => {
    const day = fixDay([
      ["in", "2026-11-26T17:00"],
      ["out", "2026-11-26T21:00"],
      ["in", "2026-11-26T22:00"],
    ]);
    const rows = fixMyHoursRows(day, []);
    const changes = rows
      .filter((row) => !isSkipped(row))
      .map(({ original }) => structuredClone(original));
    changes[1] = { ...changes[1]!, at: "2026-11-27T03:30:00.000Z" };
    expect(clockOutsPastNextShift(day, rows, changes)).toEqual([]);
    day.nextClockIn = { at: "2026-11-27T03:30:00.000Z", offsetMinutes: 60 };
    expect(clockOutsPastNextShift(day, rows, changes)).toEqual([1]);
    changes[1] = { ...changes[1]!, at: "2026-11-27T03:29:00.000Z" };
    expect(clockOutsPastNextShift(day, rows, changes)).toEqual([]);
  });

  it("knows whether the window for the day shows the question's own time", () => {
    const evening = fixDay([
      ["in", "2026-11-26T17:10"],
      ["out", "2026-11-26T21:20", true],
    ]);
    const afterMidnight = fixDay([["in", "2026-11-27T01:00"]], "2026-11-27");
    afterMidnight.record.entries[0]!.entry.entryId = "late-in";
    const entries = (day: typeof evening) => day.record.entries.map(({ entry }) => entry);
    const automatic = { automaticEntryId: "out-1", history: entries(evening) };
    expect(dayHoldsQuestion(evening, automatic)).toBe(true);
    expect(dayHoldsQuestion(fixDay([], "2026-11-26"), automatic)).toBe(false);
    const nextMorning = fixDay([["out", "2026-11-27T02:00", true]], "2026-11-27");
    expect(dayHoldsQuestion(nextMorning, { automaticEntryId: "out-0", history: [] })).toBe(false);
    const missingOut = { automaticEntryId: null, history: entries(afterMidnight) };
    expect(dayHoldsQuestion(afterMidnight, missingOut)).toBe(true);
    expect(dayHoldsQuestion(evening, missingOut)).toBe(false);
    const both = {
      automaticEntryId: null,
      history: [...entries(evening).slice(0, 1), ...entries(afterMidnight)],
    };
    expect(dayHoldsQuestion(evening, both)).toBe(false);
  });

  describe("how Fix my hours opens on a Check your times card", () => {
    const evening = fixDay([
      ["in", "2026-11-26T17:10"],
      ["out", "2026-11-26T21:20", true],
    ]);
    const history = evening.record.entries.map(({ entry }) => entry);
    const card = (
      kind: "automatic-out" | "missing-times" | "proposal",
      missingKinds: ("in" | "out")[],
      automaticEntryId: string | null,
      entries = history,
    ) => ({
      kind,
      businessDay: "2026-11-26",
      day: {
        businessDay: "2026-11-26",
        startAt: "2026-11-26T04:00:00.000Z",
        endAt: "2026-11-27T04:00:00.000Z",
      },
      timeZone: "Europe/Madrid",
      missingKinds,
      automaticEntryId,
      history: entries,
    });

    it("opens the whole day read for Waitron's clock-out", () => {
      const automatic = card("automatic-out", [], "out-1");
      expect(fixMyHoursDayToRead(automatic)).toBe("2026-11-26");
      expect(fixMyHoursOpening(automatic, evening)).toEqual({
        day: evening,
        missingKinds: [],
        initialChanges: [],
      });
    });

    it("opens the whole day read for a missing clock-out, asking for the clock-out", () => {
      const missingOut = card("missing-times", ["out"], null, history.slice(0, 1));
      expect(fixMyHoursDayToRead(missingOut)).toBe("2026-11-26");
      expect(fixMyHoursOpening(missingOut, evening)).toEqual({
        day: evening,
        missingKinds: ["out"],
        initialChanges: [],
      });
    });

    it("keeps the single-time window for a card missing a clock-in, reading no day", () => {
      const missingPair = card("missing-times", ["in", "out"], null, []);
      expect(fixMyHoursDayToRead(missingPair)).toBeNull();
      expect(fixMyHoursOpening(missingPair, undefined)).toEqual({
        missingKinds: [],
        initialChanges: [
          { target: { missingKind: "in" }, at: "", offsetMinutes: 0 },
          { target: { missingKind: "out" }, at: "", offsetMinutes: 0 },
        ],
      });
      expect(fixMyHoursOpening(missingPair, evening)?.day).toBeUndefined();
    });

    it("keeps the card's own time when the day read does not hold it", () => {
      const late = { ...history[1]!, entryId: "late-out", eventAt: "2026-11-27T01:00:00.000Z" };
      const automatic = card("automatic-out", [], "late-out", [late]);
      expect(fixMyHoursOpening(automatic, evening)).toEqual({
        missingKinds: [],
        initialChanges: [
          { target: { entryId: "late-out" }, at: late.eventAt, offsetMinutes: late.offsetMinutes },
        ],
      });
      const lateIn = { ...history[0]!, entryId: "late-in", eventAt: "2026-11-27T00:00:00.000Z" };
      const missingOut = card("missing-times", ["out"], null, [lateIn]);
      expect(fixMyHoursOpening(missingOut, evening)).toEqual({
        missingKinds: [],
        initialChanges: [{ target: { missingKind: "out" }, at: "", offsetMinutes: 0 }],
      });
      const otherDate = { ...evening, date: "2026-11-27" };
      expect(fixMyHoursOpening(card("automatic-out", [], "out-1"), otherDate)?.day).toBeUndefined();
    });

    it("opens the whole day read for a till-use card, keeping the till use and the venue's start of the day, and asking for nothing", () => {
      const subject = {
        kind: "till-use" as const,
        at: "2026-11-26T15:52:00.000Z",
        offsetMinutes: 60,
      };
      const tillUse = { ...card("missing-times", ["in", "out"], null, []), subject };
      expect(fixMyHoursDayToRead(tillUse)).toBe("2026-11-26");
      expect(fixMyHoursOpening(tillUse, evening)).toEqual({
        day: evening,
        missingKinds: [],
        initialChanges: [],
        tillUse: { at: subject.at, offsetMinutes: 60, dayStarts: "05:00" },
      });
      expect(fixMyHoursOpening(tillUse, { ...evening, date: "2026-11-27" })?.day).toBeUndefined();
    });

    it("opens the whole day read for a rota-shift card, keeping the shift and the venue's start of the day, and asking for nothing", () => {
      const shift = {
        startsAt: "2026-11-26T16:00:00.000Z",
        startsOffsetMinutes: 60,
        endsAt: "2026-11-26T22:30:00.000Z",
        endsOffsetMinutes: 60,
      };
      const rota = {
        ...card("missing-times", ["in", "out"], null, []),
        subject: { kind: "rota-shift" as const, ...shift },
      };
      expect(fixMyHoursDayToRead(rota)).toBe("2026-11-26");
      expect(fixMyHoursOpening(rota, evening)).toEqual({
        day: evening,
        missingKinds: [],
        initialChanges: [],
        rotaShift: { ...shift, businessDay: "2026-11-26", dayStarts: "05:00" },
      });
      const unread = {
        missingKinds: [],
        initialChanges: [
          { target: { missingKind: "in" }, at: "", offsetMinutes: 0 },
          { target: { missingKind: "out" }, at: "", offsetMinutes: 0 },
        ],
      };
      expect(fixMyHoursOpening(rota, undefined)).toEqual(unread);
      expect(fixMyHoursOpening(rota, { ...evening, date: "2026-11-27" })).toEqual(unread);
    });

    const rotaCard = (missingKinds: ("in" | "out")[], startsAt: string, entries = history) => ({
      ...card("missing-times", missingKinds, null, entries),
      subject: {
        kind: "rota-shift" as const,
        startsAt,
        startsOffsetMinutes: 60,
        endsAt: "2026-11-27T02:00:00.000Z",
        endsOffsetMinutes: 60,
      },
    });

    it("reads the calendar day the rota starts on, including before the business day starts", () => {
      const night = rotaCard(["in", "out"], "2026-11-26T23:30:00.000Z", []);
      const morning = fixDay([], "2026-11-27");
      expect(fixMyHoursDayToRead(night)).toBe("2026-11-27");
      expect(fixMyHoursOpening(night, morning)).toEqual({
        day: morning,
        missingKinds: [],
        initialChanges: [],
        rotaShift: {
          startsAt: "2026-11-26T23:30:00.000Z",
          startsOffsetMinutes: 60,
          endsAt: "2026-11-27T02:00:00.000Z",
          endsOffsetMinutes: 60,
          businessDay: "2026-11-26",
          dayStarts: "05:00",
        },
      });
      const atDayStart = rotaCard(["in", "out"], "2026-11-26T04:00:00.000Z", []);
      expect(fixMyHoursDayToRead(atDayStart)).toBe("2026-11-26");
      expect(fixMyHoursOpening(atDayStart, evening)?.rotaShift?.startsAt).toBe(
        "2026-11-26T04:00:00.000Z",
      );
    });

    it.each(["in", "out"] as const)(
      "opens the day and asks only for the missing %s when the other time is waiting",
      (kind) => {
        const partial = rotaCard([kind], "2026-11-26T16:00:00.000Z", []);
        expect(fixMyHoursDayToRead(partial)).toBe("2026-11-26");
        expect(fixMyHoursOpening(partial, evening)).toEqual({
          day: evening,
          missingKinds: [kind],
          initialChanges: [],
          rotaShift: {
            startsAt: "2026-11-26T16:00:00.000Z",
            startsOffsetMinutes: 60,
            endsAt: "2026-11-27T02:00:00.000Z",
            endsOffsetMinutes: 60,
            businessDay: "2026-11-26",
            dayStarts: "05:00",
          },
        });
      },
    );

    it("opens nothing for a proposal or a clock-out card without its clock-out", () => {
      expect(fixMyHoursDayToRead(card("proposal", [], null))).toBeNull();
      expect(fixMyHoursOpening(card("proposal", [], null), evening)).toBeNull();
      expect(fixMyHoursOpening(card("automatic-out", [], "gone", []), undefined)).toBeNull();
    });
  });
});
