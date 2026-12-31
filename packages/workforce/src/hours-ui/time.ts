import type { ShiftWork } from "../contract-hours.js";
import { hoursText } from "./strings.js";
import { html } from "lit";
import { formatBusinessDate, formatDayLength, formatTimeRange } from "@waitron/shared";
import { localTimeOccurrences, offsetMinutes } from "@waitron/venue-service/hours-occurrences";
import type {
  ApprovalHours,
  AttendanceChange,
  AttendancePrompt,
  RotaShift,
} from "../attendance-contract.js";
import type { PersonSwapRow } from "../schedule-reads.js";
import type { ShiftTiming } from "../shift-swaps.js";

export function storedAttendanceTime(at: string, offset: number): string {
  const wall = new Date(Date.parse(at) + offset * 60_000).toISOString();
  return `${wall.slice(0, 10)} ${wall.slice(11, 16)} ${offsetLabel(offset)}`;
}

/** A rota shift can start on the calendar day after its business day. */
export function attendanceQuestionDate({
  subject,
  day,
  businessDay,
}: Pick<AttendancePrompt, "subject" | "day" | "businessDay">): string | null {
  return subject?.kind === "rota-shift" && day
    ? storedAttendanceTime(subject.startsAt, subject.startsOffsetMinutes).slice(0, 10)
    : businessDay;
}

export function attendanceDaySuffix(date: string, workDate: string): string {
  const days = (Date.parse(date) - Date.parse(workDate)) / 86_400_000;
  return days ? ` (${days > 0 ? "+" : ""}${days})` : "";
}

export function shortAttendanceLabel(stored: string, workDate: string): string {
  return `${stored.slice(11, 16)}${attendanceDaySuffix(stored.slice(0, 10), workDate)}`;
}

export function approvalChoiceHours(hours: ApprovalHours, date: string, other?: ApprovalHours) {
  const range = ({ times }: ApprovalHours) => {
    const label = (time: ApprovalHours["times"][number]) =>
      shortAttendanceLabel(storedAttendanceTime(time.at, time.offsetMinutes), date);
    return formatTimeRange(label(times[0]!), label(times.at(-1)!));
  };
  if (
    hours.minutes.length > 1 ||
    (other?.minutes.length ?? 0) > 1 ||
    (other?.minutes.length === 1 && range(other) === range(hours))
  )
    return formatDayLength(hours.minutes.reduce((sum, minutes) => sum + minutes, 0));
  return range(hours);
}

export function approvalChoiceLabel(template: string, hours: string) {
  const [before, after] = template.split("{hours}");
  return html`<span>${before}<bdi class="hours-value">${hours}</bdi>${after}</span>`;
}

/** "17:00–01:30 (+1)": each end at its own saved offset, marked when it falls after `day`. */
export function rotaRangeLabel(shift: RotaShift, day: string): string {
  const label = (at: string, offset: number) =>
    shortAttendanceLabel(storedAttendanceTime(at, offset), day);
  return formatTimeRange(
    label(shift.startsAt, shift.startsOffsetMinutes),
    label(shift.endsAt, shift.endsOffsetMinutes),
  );
}

export function formatScheduledShift(shift: ShiftTiming, locale: string) {
  const day = storedAttendanceTime(shift.startsAt, shift.startsOffsetMinutes).slice(0, 10);
  return { date: formatBusinessDate(day, locale), timeRange: rotaRangeLabel(shift, day) };
}

export function shiftWorkLines(
  shift: ShiftTiming & ShiftWork,
  locale: string,
  zone?: string,
): string[] {
  const lines: string[] = [];
  const clock = (at: string, offset: number) => storedAttendanceTime(at, offset).slice(11, 16);
  const {
    setupMinutes,
    setupNote,
    cleanupMinutes,
    cleanupNote,
    startsAt,
    startsOffsetMinutes,
    endsAt,
    endsOffsetMinutes,
  } = shift;
  const inside = (at: string, offset: number, minutes: number) => {
    const ms = Date.parse(at) + minutes * 60_000;
    return clock(
      new Date(ms).toISOString(),
      zone && startsOffsetMinutes !== endsOffsetMinutes ? offsetMinutes(ms, zone) : offset,
    );
  };
  if (setupMinutes && setupNote?.trim()) {
    const range = formatTimeRange(
      clock(startsAt, startsOffsetMinutes),
      inside(startsAt, startsOffsetMinutes, setupMinutes),
    );
    lines.push(`${hoursText(locale, "hours.setup")} ${range} · ${setupNote.trim()}`);
  }
  if (cleanupMinutes && cleanupNote?.trim()) {
    const range = formatTimeRange(
      inside(endsAt, endsOffsetMinutes, -cleanupMinutes),
      clock(endsAt, endsOffsetMinutes),
    );
    lines.push(`${hoursText(locale, "hours.cleanup")} ${range} · ${cleanupNote.trim()}`);
  }
  return lines;
}

export function hasFutureSwapShifts(
  swap: Pick<PersonSwapRow, "fromShift" | "toShiftId" | "toShift">,
) {
  const now = Date.now();
  return (
    swap.fromShift != null &&
    Date.parse(swap.fromShift.startsAt) > now &&
    (swap.toShiftId === null || (swap.toShift != null && Date.parse(swap.toShift.startsAt) > now))
  );
}

export function shortAttendanceTime(at: string, offset: number, workDate: string) {
  const stored = storedAttendanceTime(at, offset);
  return html`<time datetime=${at} title=${stored}
    >${shortAttendanceLabel(stored, workDate)}</time
  >`;
}

export function wallTime(change: AttendanceChange): string {
  return change.at === ""
    ? ""
    : new Date(Date.parse(change.at) + change.offsetMinutes * 60_000).toISOString();
}
export function validDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const instant = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(instant) && new Date(instant).toISOString().slice(0, 10) === date;
}
export function validTime(time: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}
export function offsetLabel(offset: number): string {
  const absolute = Math.abs(offset);
  return `${offset < 0 ? "-" : "+"}${String(Math.floor(absolute / 60)).padStart(2, "0")}:${String(absolute % 60).padStart(2, "0")}`;
}

export interface TimeDraft {
  target: AttendanceChange["target"];
  date: string;
  time: string;
  offset: string;
  original: AttendanceChange;
}
export function timeDraft(change: AttendanceChange, date = ""): TimeDraft {
  const wall = wallTime(change);
  return {
    target: structuredClone(change.target),
    date: wall.slice(0, 10) || date,
    time: wall.slice(11, 16),
    offset: wall ? String(change.offsetMinutes) : "",
    original: structuredClone(change),
  };
}

/** Each instant the draft's wall time can mean in `zone`; the recorded one, at its own offset,
 * while the draft still shows its recorded wall time. */
export function offsetChoices(row: TimeDraft, zone: string): { at: string; offset: number }[] {
  if (!validDate(row.date) || !validTime(row.time)) return [];
  const originalWall = wallTime(row.original);
  const choices = localTimeOccurrences(row.date, row.time, zone).map((at) => ({
    at: at.toISOString(),
    offset: offsetMinutes(at.getTime(), zone),
  }));
  if (
    originalWall &&
    row.date === originalWall.slice(0, 10) &&
    row.time === originalWall.slice(11, 16)
  ) {
    const existing = choices.findIndex((choice) => choice.offset === row.original.offsetMinutes);
    const original = { at: row.original.at, offset: row.original.offsetMinutes };
    if (existing < 0) choices.unshift(original);
    else choices[existing] = original;
  }
  return choices;
}

export function attendanceDateInWords(locale: string, day: string): string {
  return formatBusinessDate(day, locale);
}

export function attendanceHourArticle(text: string, at: string, offset: number): string {
  const singular = storedAttendanceTime(at, offset).slice(11, 13) === "01";
  return text
    .replace("{plural}", singular ? "" : "s")
    .replace("{hourArticle}", singular ? "la" : "les");
}

export function selectOffset(zone: string, row: TimeDraft, previous?: TimeDraft): void {
  const choices = offsetChoices(row, zone);
  const originalWall = wallTime(row.original);
  if (
    originalWall &&
    row.date === originalWall.slice(0, 10) &&
    row.time === originalWall.slice(11, 16)
  ) {
    row.offset = String(row.original.offsetMinutes);
  } else if (choices.length === 1) {
    row.offset = String(choices[0]!.offset);
  } else if (
    !previous ||
    !choices.some((choice) => String(choice.offset) === previous.offset) ||
    offsetChoices(previous, zone).length < 2
  ) {
    row.offset = "";
  }
}
