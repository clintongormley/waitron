import { html } from "lit";
import { calendarDateFormatter } from "@waitron/shared";
import type { AttendanceChange } from "../attendance-contract.js";

export function storedAttendanceTime(at: string, offset: number): string {
  const wall = new Date(Date.parse(at) + offset * 60_000).toISOString();
  return `${wall.slice(0, 10)} ${wall.slice(11, 16)} ${offsetLabel(offset)}`;
}

export function shortAttendanceTime(at: string, offset: number, workDate: string) {
  const stored = storedAttendanceTime(at, offset);
  const date = stored.slice(0, 10);
  const days = (Date.parse(date) - Date.parse(workDate)) / 86_400_000;
  return html`<time datetime=${at} title=${stored}
    >${stored.slice(11, 16)}${days ? ` (${days > 0 ? "+" : ""}${days})` : ""}</time
  >`;
}

export function attendanceDuration(minutes: number, omitZeroHours = false): string {
  const absolute = Math.abs(minutes);
  if (omitZeroHours && absolute < 60) return `${absolute} min`;
  return `${minutes < 0 ? "−" : ""}${Math.floor(absolute / 60)} h ${String(absolute % 60).padStart(2, "0")} min`;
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

export function attendanceDateInWords(locale: string, day: string): string {
  return calendarDateFormatter(locale, { weekday: "long", day: "numeric", month: "long" }).format(
    new Date(day),
  );
}

export function attendanceHourArticle(text: string, at: string, offset: number): string {
  const singular = storedAttendanceTime(at, offset).slice(11, 13) === "01";
  return text.replace("{plural}", singular ? "" : "s");
}
