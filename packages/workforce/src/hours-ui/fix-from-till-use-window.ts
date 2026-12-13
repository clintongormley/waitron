import { css, html, nothing, type LitElement, type ReactiveController } from "lit";
import { menuSheetSectionHeadingStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-menu-row.js";
import type { AttendanceDayView } from "../attendance-contract.js";
import { nextDate } from "../record-dates.js";
import { tillUseChoices, type TillUseChoice } from "./fix-from-till-use.js";
import { fixMyHoursFields, type FixFieldsContext } from "./fix-my-hours-fields.js";
import { fixMyHoursRows, withShiftDates, type FixRow, type TillUse } from "./fix-my-hours-rows.js";
import { hoursText } from "./strings.js";
import { tillUsedRow, timeRowStylesWithin } from "./till-used-row.js";
import { timeDraft, validTime } from "./time.js";

export type { TillUse };

/** The date of a new clock-in typed for a till use, by the venue's business day: a time before the
 * day's start belongs to the morning after the work date, any other time to the work date. */
export function tillUseClockInDate(workDate: string, tillUse: TillUse): (time: string) => string {
  return (time) => (validTime(time) && time < tillUse.dayStarts ? nextDate(workDate) : workDate);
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

/** Keeps the stuck till use's height in `--wt-tabs-sticky-height` on the window, which every field
 * takes as its scroll margin, so a field that focus scrolls to stops below the till use as it does
 * below a sticky tab strip. */
export class TillUseHeight implements ReactiveController {
  readonly #resize = new ResizeObserver(([entry]) =>
    this.host.style.setProperty(
      "--wt-tabs-sticky-height",
      `${Math.ceil(entry!.borderBoxSize[0]!.blockSize) + 1}px`,
    ),
  );
  #observed: Element | null = null;

  constructor(private readonly host: LitElement) {
    host.addController(this);
  }

  hostUpdated(): void {
    const top = this.host.renderRoot.querySelector(".till-use");
    if (top === this.#observed) return;
    if (this.#observed) this.#resize.unobserve(this.#observed);
    this.#observed = top;
    if (top) this.#resize.observe(top);
    else this.host.style.removeProperty("--wt-tabs-sticky-height");
  }

  hostDisconnected(): void {
    this.#resize.disconnect();
    this.#observed = null;
  }
}

/** The till use, drawn ahead of the window's fields and outside their grid, so it can stay at the
 * top of the scrolling body. */
export function tillUseTop(locale: string, tillUse: TillUse, workDate: string) {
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

/** The window's body for a till use: the choices that fit it, or the chosen step's times drawn
 * from the whole day's rows. */
export function tillUseFields(
  day: AttendanceDayView,
  tillUse: TillUse,
  step: TillUseChoice | undefined,
  fields: FixFieldsContext,
  choose: (choice: TillUseChoice) => void,
) {
  const { locale } = fields;
  return step
    ? html`${groupLabel(locale, step)}${fixMyHoursFields({ ...fields, only: tillUseShownRows(fields.rows, step) })}`
    : tillUseChoiceRows(locale, tillUseChoices(day, tillUse), fields.disabled, choose);
}

export const tillUseStyles = [
  timeRowStylesWithin(":where(.till-use)"),
  css`
    /* The window's fields sit a grid gap apart; the margins below make the drawn spacing: 16 under
       the till use and between choices, 8 under a label. The till use sticks at the scrolling
       body's edge, above the body's own top padding. */
    .till-use {
      position: sticky;
      top: calc(-1 * var(--wt-space-5));
      z-index: 1;
      margin: 0 0 var(--wt-space-4);
      background: var(--wt-dialog-surface);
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
