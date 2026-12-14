import type { AttendanceDayView } from "../attendance-contract.js";
import { tillUseClockInDate } from "./fix-from-till-use-window.js";
import {
  emptyRow,
  fixMyHoursRows,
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
    withShiftDates(all, day.date, tillUseClockInDate(day.date, rotaShift));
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

/** Whether the rota shift's clock-in and clock-out both hold a time. */
export function rotaShiftFilled(rows: FixRow[]): boolean {
  const clockIn = rows.find(({ kind, target }) => kind === "in" && "missingKind" in target);
  const out = rows.find(
    ({ kind, shift, target }) =>
      kind === "out" && shift === clockIn?.shift && "missingKind" in target,
  );
  return !!clockIn && !!out && validTime(clockIn.time) && validTime(out.time);
}
