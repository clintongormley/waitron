import type {
  AttendanceChange,
  AttendanceDayView,
  AttendancePrompt,
  RotaShift,
} from "../attendance-contract.js";
import { timeZoneOffsetMinutes } from "@waitron/shared";
import { dayEditorRows, effectiveClockEntries } from "../attendance-day-edit.js";
import { nextDate } from "../record-dates.js";
import { clockKind, type ClockKind } from "./hours-day-editor.js";
import { storedAttendanceTime, timeDraft, validTime, wallTime, type TimeDraft } from "./time.js";

export interface FixRow extends TimeDraft {
  kind?: ClockKind;
  shift?: number;
  optional?: boolean;
  /** The number of the break the worker added in the window that this time is part of. */
  added?: number;
}

export const emptyRow = (kind: ClockKind, shift: number, optional = false, date = ""): FixRow => ({
  ...timeDraft({ target: { missingKind: kind }, at: "", offsetMinutes: 0 }, date),
  kind,
  shift,
  ...(optional && { optional }),
});

/** Every time of the worker's day in time order, leaving out a shift clocked in on an earlier day;
 * a shift with no clock-out gets an empty one, which only the question's missing kinds make
 * required, and a break with no end before its clock-out gets an empty optional one. A day with no
 * times offers a shift. */
export function fixMyHoursRows(
  day: AttendanceDayView,
  missingKinds: readonly ClockKind[],
): FixRow[] {
  const rows: FixRow[] = [];
  let shift = 0;
  let open = false;
  const close = () => {
    if (open) rows.push(emptyRow("out", shift, !missingKinds.includes("out")));
    open = false;
  };
  for (const change of dayEditorRows(day, [])) {
    const kind = clockKind(day, change);
    if (kind !== "in" && !rows.length) continue;
    if (kind === "in") {
      close();
      if (rows.length) shift++;
      open = true;
    } else if (kind === "out") {
      if (rows.at(-1)!.kind === "break_start") rows.push(emptyRow("break_end", shift, true));
      open = false;
    }
    rows.push({ ...timeDraft(change), kind, shift });
  }
  close();
  const blank = rows.length === 0;
  if (blank) rows.push(emptyRow("in", shift));
  const emptyOut = rows.some(({ kind, target }) => kind === "out" && "missingKind" in target);
  if (blank || (missingKinds.includes("out") && !emptyOut)) rows.push(emptyRow("out", shift));
  return withShiftDates(rows, day.date);
}

/** The date a new clock-in's time falls on by the venue's business day: a time before the day's
 * start belongs to the morning after the work date, any other time to the work date. */
export function clockInDateByDayStart(
  workDate: string,
  { dayStarts }: { dayStarts: string },
): (time: string) => string {
  return (time) => (validTime(time) && time < dayStarts ? nextDate(workDate) : workDate);
}

/** A clock-in, and any recorded time still as recorded, keeps its recorded date, and a new clock-in
 * is on the date `newClockInDate` gives for its time, or else the work date; every other time is on
 * its clock-in's date, or the next day when it is earlier than the clock-in. */
export function withShiftDates(
  rows: FixRow[],
  workDate: string,
  newClockInDate?: (time: string) => string,
): FixRow[] {
  let start: FixRow | undefined;
  return rows.map((row) => {
    const wall = wallTime(row.original);
    const recorded = wall.slice(0, 10);
    const fromStart =
      row.kind !== "in" &&
      row.time !== wall.slice(11, 16) &&
      start?.shift === row.shift &&
      validTime(start!.time) &&
      validTime(row.time);
    const date =
      row.kind === "in"
        ? recorded || newClockInDate?.(row.time) || workDate
        : fromStart
          ? row.time < start!.time
            ? nextDate(start!.date)
            : start!.date
          : recorded || start?.date || workDate;
    const dated = { ...row, date };
    if (row.kind === "in") start = dated;
    return dated;
  });
}

export function isSkipped(row: FixRow): boolean {
  return !!row.optional && row.time === "";
}

/** The rows whose times count: every row but an empty optional one. An added break counts only once
 * both its times are typed: where Waitron clocked the person out, its start alone would count as a
 * break until then. */
export function countedRows<Row extends FixRow>(rows: Row[]): Row[] {
  return rows.filter((row, index) => {
    if (!row.added) return !isSkipped(row);
    const other = rows[row.kind === "break_start" ? index + 1 : index - 1]!;
    return row.offset !== "" && other.offset !== "";
  });
}

/** The rows the window opened with, in the order it opened them. */
export function openedRows(rows: FixRow[]): FixRow[] {
  return rows.filter(({ added }) => !added);
}

/** `resolved` holds one change for each counted row, in row order. */
export function changedTimes(rows: FixRow[], resolved: AttendanceChange[]): AttendanceChange[] {
  const kept = countedRows(rows);
  return resolved.filter(({ target, at, offsetMinutes }, index) => {
    const { original } = kept[index]!;
    return (
      "missingKind" in target || at !== original.at || offsetMinutes !== original.offsetMinutes
    );
  });
}

/** The indices of the clock-outs at or after the next shift's clock-in. `changes` holds one
 * change for each counted row, in row order. */
export function clockOutsPastNextShift(
  day: AttendanceDayView,
  rows: FixRow[],
  changes: AttendanceChange[],
): number[] {
  if (!day.nextClockIn) return [];
  const next = Date.parse(day.nextClockIn.at);
  const remaining = [...changes];
  const counted = countedRows(rows);
  return rows.flatMap((row, index) => {
    if (!counted.includes(row)) return [];
    const { at } = remaining.shift()!;
    return row.kind === "out" && Date.parse(at) >= next ? [index] : [];
  });
}

export function canSendFix(rows: FixRow[], opened: FixRow[], reason: string): boolean {
  return (
    reason.trim() !== "" &&
    (rows.some(({ added, time }) => added && time !== "") ||
      openedRows(rows).some(
        ({ time, date, offset }, index) =>
          time !== opened[index]?.time ||
          date !== opened[index]?.date ||
          offset !== opened[index]?.offset,
      ))
  );
}

/** Whether the window for this day shows the time a question is about: its automatic clock-out,
 * or the latest clock-in in its history. A day is read by calendar date, so a clock-in after
 * midnight that belongs to the previous business day is not in that day's read. */
export function dayHoldsQuestion(
  day: AttendanceDayView,
  prompt: Pick<AttendancePrompt, "automaticEntryId" | "history">,
): boolean {
  const own =
    prompt.automaticEntryId ??
    effectiveClockEntries(prompt.history)
      .filter(({ entryKind }) => entryKind === "in")
      .sort((a, b) => a.eventAt.localeCompare(b.eventAt))
      .at(-1)?.entryId;
  return fixMyHoursRows(day, []).some(
    ({ target }) => "entryId" in target && target.entryId === own,
  );
}

type AskedPrompt = Pick<
  AttendancePrompt,
  "kind" | "businessDay" | "day" | "timeZone" | "missingKinds" | "subject"
>;

/** The venue's wall-clock time, "HH:MM", at which the question's business day starts. */
function questionDayStarts({ startAt }: { startAt: string }, timeZone: string) {
  const offset = timeZoneOffsetMinutes(timeZone, new Date(startAt));
  return storedAttendanceTime(startAt, offset).slice(11, 16);
}

/** The rota shift a question missing both of its times asks about, for the whole-day window. A
 * shift starting before the business day's start keeps the single-time window, whose date fields
 * can hold its next-date times: the whole-day window refuses a new shift starting after midnight. */
function wholeDayRotaShift(prompt: AskedPrompt): AskedRotaShift | undefined {
  const { subject, day, missingKinds } = prompt;
  if (subject?.kind !== "rota-shift" || !day) return undefined;
  if (!missingKinds.includes("in") || !missingKinds.includes("out")) return undefined;
  const dayStarts = questionDayStarts(day, prompt.timeZone);
  const { startsAt, startsOffsetMinutes, endsAt, endsOffsetMinutes } = subject;
  const starts = storedAttendanceTime(startsAt, startsOffsetMinutes).slice(11, 16);
  if (clockInDateByDayStart(day.businessDay, { dayStarts })(starts) !== day.businessDay)
    return undefined;
  return { startsAt, startsOffsetMinutes, endsAt, endsOffsetMinutes, dayStarts };
}

/** The day a question's Fix my hours reads to open the whole-day window, or null when the question
 * opens a single time: a question missing a clock-in keeps the single-time window, unless it asks
 * about a till use or a rota shift the whole day can hold. */
export function fixMyHoursDayToRead(prompt: AskedPrompt): string | null {
  const wholeDay =
    prompt.subject?.kind === "till-use" ||
    wholeDayRotaShift(prompt) !== undefined ||
    prompt.kind === "automatic-out" ||
    (prompt.kind === "missing-times" && !prompt.missingKinds.includes("in"));
  return wholeDay ? prompt.businessDay : null;
}

export interface FixMyHoursOpening {
  day?: AttendanceDayView;
  missingKinds: AttendancePrompt["missingKinds"];
  initialChanges: AttendanceChange[];
  /** The till use the question asks about, for the window to offer the choices that fit it. */
  tillUse?: TillUse;
  /** The rota shift the question asks about, for the window to offer its times to fill. */
  rotaShift?: AskedRotaShift;
}

export interface AskedRotaShift extends RotaShift {
  /** The venue's wall-clock time, "HH:MM", at which the question's business day starts. */
  dayStarts: string;
}

export interface TillUse {
  at: string;
  offsetMinutes: number;
  /** The venue's wall-clock time, "HH:MM", at which the question's business day starts. */
  dayStarts: string;
}

/** How Fix my hours opens on a card, given the day read for it: a till-use question, or a rota-shift
 * question the whole day can hold, on its day opens the whole day with what it asks about; any other
 * question opens the whole day when the read holds the question's time, otherwise the card's own
 * times alone; null when it has none. */
export function fixMyHoursOpening(
  prompt: AskedPrompt & Pick<AttendancePrompt, "automaticEntryId" | "history">,
  day: AttendanceDayView | null | undefined,
): FixMyHoursOpening | null {
  const date = fixMyHoursDayToRead(prompt);
  const { subject } = prompt;
  const rotaShift = wholeDayRotaShift(prompt);
  if (day && day.date === date && rotaShift)
    return { day, missingKinds: [], initialChanges: [], rotaShift };
  if (day && subject?.kind === "till-use" && prompt.day && day.date === date) {
    const dayStarts = questionDayStarts(prompt.day, prompt.timeZone);
    const tillUse = { at: subject.at, offsetMinutes: subject.offsetMinutes, dayStarts };
    return { day, missingKinds: [], initialChanges: [], tillUse };
  }
  if (day && date !== null && day.date === date && dayHoldsQuestion(day, prompt))
    return { day, missingKinds: prompt.missingKinds, initialChanges: [] };
  if (prompt.kind === "automatic-out") {
    const entry = prompt.history.find(({ entryId }) => entryId === prompt.automaticEntryId);
    return entry
      ? {
          missingKinds: [],
          initialChanges: [
            {
              target: { entryId: entry.entryId },
              at: entry.eventAt,
              offsetMinutes: entry.offsetMinutes,
            },
          ],
        }
      : null;
  }
  if (prompt.kind !== "missing-times") return null;
  return {
    missingKinds: [],
    initialChanges: prompt.missingKinds.map((missingKind) => ({
      target: { missingKind },
      at: "",
      offsetMinutes: 0,
    })),
  };
}
