import { html } from "lit";

export function storedAttendanceTime(at: string, offset: number): string {
  const wall = new Date(Date.parse(at) + offset * 60_000).toISOString();
  const absolute = Math.abs(offset);
  const zone = `${offset < 0 ? "-" : "+"}${String(Math.floor(absolute / 60)).padStart(2, "0")}:${String(absolute % 60).padStart(2, "0")}`;
  return `${wall.slice(0, 10)} ${wall.slice(11, 16)} ${zone}`;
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
