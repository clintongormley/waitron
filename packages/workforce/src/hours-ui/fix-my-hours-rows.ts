import type {
  AttendanceChange,
  AttendanceDayView,
  AttendancePrompt,
} from "../attendance-contract.js";
import { dayEditorRows, effectiveClockEntries } from "../attendance-day-edit.js";
import { clockKind, type ClockKind } from "./hours-day-editor.js";
import { timeDraft, validTime, wallTime, type TimeDraft } from "./time.js";

export interface FixRow extends TimeDraft {
  kind?: ClockKind;
  shift?: number;
  optional?: boolean;
}

const empty = (kind: ClockKind, shift: number, optional: boolean): FixRow => ({
  ...timeDraft({ target: { missingKind: kind }, at: "", offsetMinutes: 0 }),
  kind,
  shift,
  ...(optional && { optional }),
});

/** The day with the later times of its still-open shift, which its read supplies separately. */
export function fixMyHoursDay(day: AttendanceDayView): AttendanceDayView {
  const later = day.clockOutPreviewEntries ?? [];
  if (!later.length) return day;
  const effective = new Set(
    effectiveClockEntries([...day.record.entries.map(({ entry }) => entry), ...later]).map(
      ({ entryId }) => entryId,
    ),
  );
  const entries = later.map((entry) => ({
    entry,
    author:
      entry.extension?.authorKind === "automatic"
        ? { kind: "automatic" as const, personId: null }
        : {
            kind:
              entry.extension?.authorKind === "manager"
                ? ("manager" as const)
                : ("worker" as const),
            personId: entry.recordedByPersonId ?? day.personId,
          },
    effective: effective.has(entry.entryId),
    confirmed: true,
    confirmedByWorker: false,
    selfApproved: entry.extension?.selfApproved ?? false,
    corrected: false,
    disputed: entry.correctionStatus === "disputed",
    closedPeriodIds: [],
  }));
  return { ...day, record: { ...day.record, entries: [...day.record.entries, ...entries] } };
}

function nextDate(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

/** Every time of the worker's day in time order, leaving out a shift clocked in on an earlier day;
 * a shift with no clock-out gets an empty one, which only the question's missing kinds make
 * required. A day with no times offers a shift. */
export function fixMyHoursRows(
  day: AttendanceDayView,
  missingKinds: readonly ClockKind[],
): FixRow[] {
  const rows: FixRow[] = [];
  let shift = 0;
  let open = false;
  const close = () => {
    if (open) rows.push(empty("out", shift, !missingKinds.includes("out")));
    open = false;
  };
  for (const change of dayEditorRows(day, [])) {
    const kind = clockKind({ view: day, name: "" }, change);
    if (kind !== "in" && !rows.length) continue;
    if (kind === "in") {
      close();
      if (rows.length) shift++;
      open = true;
    } else if (kind === "out") open = false;
    rows.push({ ...timeDraft(change), kind, shift });
  }
  close();
  const blank = rows.length === 0;
  if (blank || (missingKinds.includes("in") && !rows.some(({ kind }) => kind === "in"))) {
    if (!blank) shift++;
    rows.push(empty("in", shift, false));
  }
  const emptyOut = rows.some(({ kind, target }) => kind === "out" && "missingKind" in target);
  if (blank || (missingKinds.includes("out") && !emptyOut)) rows.push(empty("out", shift, false));
  return withShiftDates(rows, day.date);
}

/** A clock-in, and any recorded time still as recorded, keeps its recorded date; every other time
 * is on its clock-in's date, or the next day when it is earlier than the clock-in. */
export function withShiftDates(rows: FixRow[], workDate: string): FixRow[] {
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
        ? recorded || workDate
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

/** `resolved` holds one change for each row that is not skipped, in row order. */
export function changedTimes(rows: FixRow[], resolved: AttendanceChange[]): AttendanceChange[] {
  const kept = rows.filter((row) => !isSkipped(row));
  return resolved.filter(({ target, at, offsetMinutes }, index) => {
    const { original } = kept[index]!;
    return (
      "missingKind" in target || at !== original.at || offsetMinutes !== original.offsetMinutes
    );
  });
}

/** The indices of the clock-outs at or after the next shift's clock-in. `changes` holds one
 * change for each row that is not skipped, in row order. */
export function clockOutsPastNextShift(
  day: AttendanceDayView,
  rows: FixRow[],
  changes: AttendanceChange[],
): number[] {
  if (!day.nextClockIn) return [];
  const next = Date.parse(day.nextClockIn.at);
  const remaining = [...changes];
  return rows.flatMap((row, index) => {
    if (isSkipped(row)) return [];
    const { at } = remaining.shift()!;
    return row.kind === "out" && Date.parse(at) >= next ? [index] : [];
  });
}

export function canSendFix(rows: FixRow[], opened: FixRow[], reason: string): boolean {
  return (
    reason.trim() !== "" &&
    rows.some(
      ({ time, date, offset }, index) =>
        time !== opened[index]?.time ||
        date !== opened[index]?.date ||
        offset !== opened[index]?.offset,
    )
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

/** The day a Check your times card's Fix my hours reads to open the whole-day window, or null when
 * the card opens a single time: a card missing a clock-in keeps the single-time window. */
export function fixMyHoursDayToRead(
  prompt: Pick<AttendancePrompt, "kind" | "businessDay" | "missingKinds">,
): string | null {
  const wholeDay =
    prompt.kind === "automatic-out" ||
    (prompt.kind === "missing-times" && !prompt.missingKinds.includes("in"));
  return wholeDay ? prompt.businessDay : null;
}

export interface FixMyHoursOpening {
  day?: AttendanceDayView;
  missingKinds: AttendancePrompt["missingKinds"];
  initialChanges: AttendanceChange[];
}

/** How Fix my hours opens on a card, given the day read for it: the whole day when the read
 * holds the question's time, otherwise the card's own times alone; null when it has none. */
export function fixMyHoursOpening(
  prompt: Pick<
    AttendancePrompt,
    "kind" | "businessDay" | "missingKinds" | "automaticEntryId" | "history"
  >,
  day: AttendanceDayView | null | undefined,
): FixMyHoursOpening | null {
  const date = fixMyHoursDayToRead(prompt);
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
