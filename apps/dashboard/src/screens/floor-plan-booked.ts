import { formatDayAndMonth } from "@waitron/shared";
import { currentLocale, fill } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;

/** Why a save could not delete a table, from `table.booked`'s params; the code's own sentence when
 *  they carry no well-formed date and time. */
export function bookedReason(params: Record<string, unknown>): string {
  const { date, time } = params;
  if (
    typeof date !== "string" ||
    !DATE.test(date) ||
    typeof time !== "string" ||
    !TIME.test(time)
  ) {
    return codeMessage("table.booked");
  }
  const day = formatDayAndMonth(date, currentLocale());
  return fill("floor_plan_editor.booked", { date: day, time });
}
