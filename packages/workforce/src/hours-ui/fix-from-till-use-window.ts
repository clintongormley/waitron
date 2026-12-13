import { css, html, nothing } from "lit";
import { menuSheetSectionHeadingStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-menu-row.js";
import type { AttendanceDayView } from "../attendance-contract.js";
import { tillUseChoices, type TillUseChoice } from "./fix-from-till-use.js";
import { fixMyHoursFields, type FixFieldsContext } from "./fix-my-hours-fields.js";
import { fixMyHoursRows, withShiftDates, type FixRow } from "./fix-my-hours-rows.js";
import { hoursText } from "./strings.js";
import { tillUsedRow, timeRowStylesWithin } from "./till-used-row.js";
import { storedAttendanceTime, timeDraft, validTime } from "./time.js";

export type TillUse = { at: string; offsetMinutes: number };

/** The date of a new clock-in typed for a till use: the till use's date, except that for a till
 * use after midnight a time later than the till use's own is the work date's evening. */
export function tillUseClockInDate(workDate: string, tillUse: TillUse): (time: string) => string {
  const wall = storedAttendanceTime(tillUse.at, tillUse.offsetMinutes);
  const date = wall.slice(0, 10);
  return (time) =>
    date !== workDate && validTime(time) && time > wall.slice(11, 16) ? workDate : date;
}

/** The rows of the day for a choice: the day's own rows, with an empty clock-in and clock-out
 * added for a separate shift. A day with no recorded shift already holds that empty pair. */
export function tillUseRows(
  day: AttendanceDayView,
  tillUse: TillUse,
  choice?: TillUseChoice,
): FixRow[] {
  const rows = fixMyHoursRows(day, []);
  if (choice?.kind === "change" || !choice) return rows;
  const shift = Math.max(...rows.map((row) => row.shift ?? 0)) + 1;
  const added =
    choice.kind === "separate-shift"
      ? (["in", "out"] as const).map((kind) => ({
          ...timeDraft({ target: { missingKind: kind }, at: "", offsetMinutes: 0 }),
          kind,
          shift,
        }))
      : [];
  return withShiftDates([...rows, ...added], day.date, tillUseClockInDate(day.date, tillUse));
}

/** The indices of the rows the time step shows; every other row is hidden but still counted. */
export function tillUseShownRows(rows: FixRow[], choice: TillUseChoice): number[] {
  if (choice.kind === "change") return [choice.row];
  return rows.flatMap((row, index) =>
    "missingKind" in row.target && !row.optional ? [index] : [],
  );
}

/** Puts a refusal on a row the step hides onto the first time it shows, which the person edited. */
export function showHiddenRefusal(
  rows: FixRow[],
  errors: { time: string }[],
  choice: TillUseChoice,
): void {
  const shown = tillUseShownRows(rows, choice);
  const hidden = errors.find((error, index) => error.time && !shown.includes(index));
  if (hidden) errors[shown[0]!]!.time ||= hidden.time;
}

/** Whether every time the step asks for is typed. */
export function tillUseFilled(rows: FixRow[], choice: TillUseChoice): boolean {
  return tillUseShownRows(rows, choice).every((index) => validTime(rows[index]!.time));
}

function groupLabel(locale: string, choice: TillUseChoice) {
  const text =
    choice.kind === "change"
      ? hoursText(locale, "hours.shift_range", { range: choice.range })
      : choice.kind === "separate-shift"
        ? hoursText(locale, "hours.separate_shift")
        : "";
  return text ? html`<p class="group-label" data-group-label>${text}</p>` : nothing;
}

function tillUseTop(locale: string, tillUse: TillUse, workDate: string) {
  return html`<dl class="till-use">
    ${tillUsedRow(hoursText(locale, "hours.till_used"), tillUse, workDate)}
  </dl>`;
}

const choiceLabels = {
  in: "hours.change_clock_in",
  out: "hours.change_clock_out",
} as const;

function tillUseChoiceRows(
  locale: string,
  choices: TillUseChoice[],
  disabled: boolean,
  choose: (choice: TillUseChoice) => void,
) {
  return choices.map((choice) => {
    const label =
      choice.kind === "change"
        ? hoursText(locale, choiceLabels[choice.clock])
        : hoursText(
            locale,
            choice.kind === "add-shift" ? "hours.add_shift" : "hours.add_separate_shift",
          );
    return html`${choice.kind === "change" ? groupLabel(locale, choice) : nothing}
      <wt-menu-row
        action
        chevron
        class="till-use-choice"
        .label=${label}
        .value=${choice.kind === "change" ? choice.time : ""}
        .disabled=${disabled}
        @click=${() => choose(choice)}
      ></wt-menu-row>`;
  });
}

/** The window's body for a till use: the till use on top, then the choices that fit it, or the
 * chosen step's times drawn from the whole day's rows. */
export function tillUseFields(
  day: AttendanceDayView,
  tillUse: TillUse,
  step: TillUseChoice | undefined,
  fields: FixFieldsContext,
  choose: (choice: TillUseChoice) => void,
) {
  const { locale } = fields;
  return html`${tillUseTop(locale, tillUse, day.date)}${
    step
      ? html`${groupLabel(locale, step)}${fixMyHoursFields({ ...fields, only: tillUseShownRows(fields.rows, step) })}`
      : tillUseChoiceRows(locale, tillUseChoices(day, tillUse), fields.disabled, choose)
  }`;
}

export const tillUseStyles = [
  timeRowStylesWithin(":where(.till-use)"),
  css`
    /* The window's fields sit a grid gap apart; the margins below make the drawn spacing: 16 under
       the till use and between choices, 8 under a label. */
    .till-use {
      margin: 0 0 var(--wt-space-1);
    }
    :host .till-use > .time-row[data-till-use] {
      padding-inline: 0;
      border-block: 1px solid var(--wt-color-border);
      background: none;
    }
    .group-label {
      ${menuSheetSectionHeadingStyles}
      padding-block: 0;
      padding-inline: var(--wt-space-1);
      margin-block-end: calc(-1 * var(--wt-space-1));
    }
    .till-use-choice + .till-use-choice,
    .till-use-choice + .group-label {
      margin-block-start: var(--wt-space-1);
    }
    .till-use-choice {
      border: var(--wt-field-line-width) solid var(--wt-color-border);
      border-radius: calc(var(--wt-radius-md) + var(--wt-space-1));
      background: var(--wt-color-surface);
      overflow: hidden;
    }
  `,
];
