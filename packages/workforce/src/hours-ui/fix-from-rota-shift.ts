import type { AttendanceDayView, AttendancePrompt, RotaShift } from "../attendance-contract.js";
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

/** Insert only times still asked for. The other end can already be waiting for approval. */
export function rotaShiftRows(
  day: AttendanceDayView,
  rotaShift: AskedRotaShift,
  missing: AttendancePrompt["missingKinds"] = [],
): FixRow[] {
  const recorded = fixMyHoursRows(day, []);
  const rows = recorded.some(({ original }) => original.at) ? recorded : [];
  if (missing.length === 1 && missing[0] === "out") {
    const open = rows.find((row) => row.kind === "out" && row.optional);
    const start = rows.find((row) => row.kind === "in" && row.shift === open?.shift);
    if (open && start && Date.parse(start.original.at) < Date.parse(rotaShift.endsAt)) {
      open.optional = false;
      return rows;
    }
  }
  const starts = Date.parse(rotaShift.startsAt);
  const after = rows.findIndex(
    ({ kind, original }) => kind === "in" && Date.parse(original.at) > starts,
  );
  const at = after < 0 ? rows.length : after;
  const shift = after < 0 ? (rows.at(-1)?.shift ?? -1) + 1 : rows[after]!.shift!;
  const later = rows.slice(at).map((row) => ({ ...row, shift: row.shift! + 1 }));
  const added = [];
  if (!missing.length || missing.includes("in")) added.push(emptyRow("in", shift));
  if (!missing.length || missing.includes("out")) {
    const out = emptyRow("out", shift);
    if (!added.length) out.rotaStart = rotaTimes(rotaShift, day.date).starts.time;
    added.push(out);
  }
  return withShiftDates(
    [...rows.slice(0, at), ...added, ...later],
    day.date,
    clockInDateByDayStart(day.date, rotaShift),
  );
}

function rotaShiftPair(rows: FixRow[]) {
  const opened = openedRows(rows);
  const index = (kind: "in" | "out") => {
    const found = opened.findIndex(
      (row) => row.kind === kind && !row.optional && "missingKind" in row.target,
    );
    return found < 0 ? undefined : found;
  };
  return { in: index("in"), out: index("out") };
}

export function rotaShiftFilled(rows: FixRow[]): boolean {
  const opened = openedRows(rows);
  const pair = rotaShiftPair(opened);
  return Object.values(pair).every(
    (index) => index === undefined || validTime(opened[index]!.time),
  );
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
  return [{ ...rotaTimes(rotaShift, day.date), ...pair }];
}
