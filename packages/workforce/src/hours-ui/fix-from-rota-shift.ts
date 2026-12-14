import type { AttendanceDayView, RotaShift } from "../attendance-contract.js";
import { rotaButtons, rotaTimes, type RotaButton } from "./fix-my-hours-rota.js";
import {
  clockInDateByDayStart,
  emptyRow,
  fixMyHoursRows,
  openedRows,
  withShiftDates,
  type AskedRotaShift,
  type FixRow,
} from "./fix-my-hours-rows.js";
import { validTime } from "./time.js";

/** The day's rows with an empty clock-in and clock-out for the rota shift, as its own shift in time
 * order. A day with no recorded shift already holds that empty pair. */
export function rotaShiftRows(day: AttendanceDayView, rotaShift: AskedRotaShift): FixRow[] {
  const rows = fixMyHoursRows(day, []);
  const dated = (all: FixRow[]) =>
    withShiftDates(all, day.date, clockInDateByDayStart(day.date, rotaShift));
  if (!rows.some(({ original }) => original.at)) return dated(rows);
  const starts = Date.parse(rotaShift.startsAt);
  const after = rows.findIndex(
    ({ kind, original }) => kind === "in" && Date.parse(original.at) > starts,
  );
  const at = after < 0 ? rows.length : after;
  const shift = after < 0 ? rows.at(-1)!.shift! + 1 : rows[after]!.shift!;
  const later = rows.slice(at).map((row) => ({ ...row, shift: row.shift! + 1 }));
  return dated([...rows.slice(0, at), emptyRow("in", shift), emptyRow("out", shift), ...later]);
}

/** The indices, among the opened rows, of the empty clock-in and clock-out the window added for
 * the rota shift: the one clock-in the window opens empty, and the clock-out of its shift. */
function rotaShiftPair(rows: FixRow[]): { in: number; out: number } | undefined {
  const opened = openedRows(rows);
  const asked = (row: FixRow, kind: "in" | "out") =>
    row.kind === kind && "missingKind" in row.target;
  const clockIn = opened.findIndex((row) => asked(row, "in"));
  const out = opened.findIndex((row) => asked(row, "out") && row.shift === opened[clockIn]?.shift);
  return clockIn < 0 || out < 0 ? undefined : { in: clockIn, out };
}

/** Whether the rota shift's clock-in and clock-out both hold a time. */
export function rotaShiftFilled(rows: FixRow[]): boolean {
  const pair = rotaShiftPair(rows);
  const opened = openedRows(rows);
  return !!pair && validTime(opened[pair.in]!.time) && validTime(opened[pair.out]!.time);
}

/** The window's Rota pills: from a rota-shift question, one pill, which fills only the empty times
 * the window added for that shift; otherwise a pill per rota shift of the day. */
export function windowRotaButtons(
  day: Pick<AttendanceDayView, "date" | "rotaShifts">,
  opened: FixRow[],
  rotaShift: RotaShift | undefined,
): RotaButton[] {
  if (!rotaShift) return rotaButtons(day, opened);
  const pair = rotaShiftPair(opened);
  return pair ? [{ ...rotaTimes(rotaShift, day.date), ...pair }] : [];
}
