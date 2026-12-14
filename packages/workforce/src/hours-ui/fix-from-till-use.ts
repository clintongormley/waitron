import { formatTimeRange } from "@waitron/shared";
import type { AttendanceChange, AttendanceDayView } from "../attendance-contract.js";
import { fixMyHoursRows, type FixRow, type TillUse } from "./fix-my-hours-rows.js";
import { shortAttendanceLabel, storedAttendanceTime } from "./time.js";

export type TillUseChoice =
  | {
      kind: "change";
      clock: "in" | "out";
      /** The shift's clock-in and clock-out, or its clock-in alone when it has no clock-out. */
      range: string;
      time: string;
      /** The index of the time to change in `fixMyHoursRows(day, [])`. */
      row: number;
      target: AttendanceChange["target"];
    }
  | { kind: "separate-shift" }
  | { kind: "add-shift" };

interface RecordedTime {
  row: number;
  instant: number;
  label: string;
  target: AttendanceChange["target"];
}

/** The choices Fix my hours offers for a till use outside the day's recorded shifts, from the same
 * rows the whole-day window draws: the clock-in of the shift after the use and the clock-out of the
 * shift before it, then a separate shift; a day with no recorded shift offers a shift to add. */
export function tillUseChoices(
  day: AttendanceDayView,
  tillUse: Pick<TillUse, "at" | "offsetMinutes">,
): TillUseChoice[] {
  const recorded = (row: FixRow, index: number): RecordedTime | undefined =>
    row.original.at === ""
      ? undefined
      : {
          row: index,
          instant: Date.parse(row.original.at),
          label: shortAttendanceLabel(
            storedAttendanceTime(row.original.at, row.original.offsetMinutes),
            day.date,
          ),
          target: row.target,
        };
  const shifts: { in: RecordedTime; out?: RecordedTime }[] = [];
  fixMyHoursRows(day, []).forEach((row, index) => {
    const time = recorded(row, index);
    if (!time) return;
    if (row.kind === "in") shifts.push({ in: time });
    else if (row.kind === "out") shifts.at(-1)!.out = time;
  });
  if (!shifts.length) return [{ kind: "add-shift" }];

  const at = Date.parse(tillUse.at);
  const choices: TillUseChoice[] = [];
  const offer = (shift: (typeof shifts)[number], clock: "in" | "out") => {
    const time = shift[clock]!;
    choices.push({
      kind: "change",
      clock,
      range: shift.out ? formatTimeRange(shift.in.label, shift.out.label) : shift.in.label,
      time: time.label,
      row: time.row,
      target: time.target,
    });
  };
  const before = shifts.filter((shift) => shift.in.instant < at).length - 1;
  const earlier = shifts[before];
  if (earlier?.out && earlier.out.instant < at) offer(earlier, "out");
  const later = shifts[before + 1];
  if (later && !(earlier?.out && earlier.out.instant >= at)) offer(later, "in");
  return [...choices, { kind: "separate-shift" }];
}
