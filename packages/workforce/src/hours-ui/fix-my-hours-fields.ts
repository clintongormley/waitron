import { departmentChoice } from "./department-choice.js";
import { css, html, nothing, unsafeCSS } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { live } from "lit/directives/live.js";
import { formatBusinessDate } from "@waitron/shared";
import type { FixRow } from "./fix-my-hours-rows.js";
import { hoursText } from "./strings.js";
import { offsetLabel, validTime, type TimeDraft } from "./time.js";

type EditKey = "time" | "offset" | "reason";

export interface FixFieldsContext {
  rows: FixRow[];
  workDate: string;
  departments?: { id: string; name: string }[];
  selected?: string | null;
  choose: (id: string | null) => void;
  locale: string;
  errors: { time: string; offset: string }[];
  attempted: boolean;
  disabled: boolean;
  offsetChoices(row: FixRow): { offset: number }[];
  worked?: string;
  reason: string;
  reasonError: string;
  edit(event: CustomEvent<{ value: string }>, index: number | null, key: EditKey): void;
  addBreak(shift: number): void;
  /** Takes away the added break whose start is the row at `index`. */
  removeBreak(index: number): void;
  /** Draws only the times at these indices, with no break buttons. */
  only?: readonly number[];
}

const labels = {
  in: "hours.entry_in",
  break_start: "hours.time_break_start",
  break_end: "hours.time_break_end",
  out: "hours.entry_out",
} as const;

/** The till's layout from this width up; below it the window is drawn for a phone. */
export const WIDE_SCREEN = "(min-width: 800px)";

/** The UTC offset choice for a time the clock change makes ambiguous; nothing unless there is
 * more than one choice. */
export function offsetField(
  row: Pick<TimeDraft, "time" | "offset">,
  index: number,
  choices: readonly { offset: number }[],
  field: {
    locale: string;
    disabled: boolean;
    error: string;
    edit(event: CustomEvent<{ value: string }>): void;
  },
) {
  if (choices.length < 2) return nothing;
  return html`<wt-combobox
    preserve-order
    name=${`attendanceOffset${index}`}
    required
    .label=${hoursText(field.locale, "attendance.offset")}
    .value=${row.offset}
    .disabled=${field.disabled}
    .options=${choices.map(({ offset }) => ({ value: String(offset), label: `${row.time} ${offsetLabel(offset)}` }))}
    error=${field.error}
    @wt-change=${(event: CustomEvent<{ value: string }>) => field.edit(event)}
  ></wt-combobox>`;
}

export function fixMyHoursFields(context: FixFieldsContext) {
  const { rows, locale, errors, attempted, disabled, edit } = context;
  const field = (index: number) => {
    const row = rows[index]!;
    const nextDay =
      row.date !== context.workDate && validTime(row.time)
        ? formatBusinessDate(row.date, locale)
        : "";
    return html`<div class="fix-time">
      <wt-input
        name=${`attendanceTime${index}`}
        type="time"
        .badInputMessage=${hoursText(locale, "attendance.time_required")}
        ?required=${!row.optional}
        .label=${hoursText(locale, labels[row.kind ?? "in"])}
        .value=${live(row.time)}
        .helpText=${nextDay}
        .disabled=${disabled}
        .error=${attempted ? errors[index]!.time : ""}
        @wt-change=${(event: CustomEvent<{ value: string }>) => edit(event, index, "time")}
      ></wt-input>
      ${offsetField(row, index, context.offsetChoices(row), {
        locale,
        disabled,
        error: attempted ? errors[index]!.offset : "",
        edit: (event) => edit(event, index, "offset"),
      })}
    </div>`;
  };
  const takesBreak = (shift: number | undefined) => {
    const own = rows.filter((row) => row.shift === shift);
    return (
      own.some(({ added }) => added) ||
      (["in", "out"] as const).every((end) =>
        own.some(({ kind, time }) => kind === end && validTime(time)),
      )
    );
  };
  const wholeDayTimes = () => {
    const times: unknown[] = [];
    for (let index = 0; index < rows.length; index++) {
      const { kind, shift, added } = rows[index]!;
      if (kind === "break_start" && rows[index + 1]?.kind === "break_end") {
        const start = index++;
        times.push(
          keyed(
            added,
            html`<div class="fix-break-pair">${field(start)}${field(index)}</div>
              ${
                added
                  ? html`<wt-button
                      class="shift-action remove"
                      variant="ghost"
                      .disabled=${disabled}
                      @click=${() => context.removeBreak(start)}
                      >${hoursText(locale, "hours.remove_break")}</wt-button
                    >`
                  : nothing
              }`,
          ),
        );
      } else times.push(field(index));
      if (kind === "out" && takesBreak(shift))
        times.push(
          html`<wt-button
            class="shift-action"
            data-add-break=${shift!}
            variant="ghost"
            .disabled=${disabled}
            @click=${() => context.addBreak(shift!)}
            >${hoursText(locale, "hours.add_break")}</wt-button
          >`,
        );
    }
    return times;
  };
  const times = context.only ? context.only.map(field) : wholeDayTimes();
  const { departments, selected, choose } = context;
  return html`${
      departments
        ? html`<div
            class="departments"
            role="group"
            aria-label=${hoursText(locale, "hours.department")}
          >
            ${hoursText(locale, "hours.department")}
            ${departmentChoice(departments, hoursText(locale, departments.length === 2 ? "hours.both" : "hours.all"), selected, choose, disabled)}
          </div>`
        : nothing
    }${times}
    ${context.worked ? html`<p class="preview" role="status">${context.worked}</p>` : nothing}
    <wt-textarea
      name="attendanceReason"
      required
      autogrow
      .label=${hoursText(locale, "hours.why")}
      .value=${live(context.reason)}
      .disabled=${disabled}
      .error=${context.reasonError}
      @wt-change=${(event: CustomEvent<{ value: string }>) => edit(event, null, "reason")}
    ></wt-textarea>`;
}

export const fixMyHoursStyles = css`
  .departments {
    display: grid;
    gap: var(--wt-space-2);
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }
  .fix-time wt-input::part(help-text) {
    padding-inline-start: var(--wt-space-3);
    font-size: var(--wt-font-size-md);
  }
  .fix-time,
  .fix-break-pair {
    display: grid;
    gap: var(--wt-space-3);
  }
  @media ${unsafeCSS(WIDE_SCREEN)} {
    .fix-break-pair {
      grid-template-columns: 1fr 1fr;
    }
  }
  .fields > .preview {
    margin: 0;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-md);
    text-wrap: pretty;
  }
  .fields:not(.manager-fields) > .shift-action {
    margin-block: calc(var(--wt-space-3) / -2);
  }
  .fields:not(.manager-fields) > .shift-action.remove {
    justify-self: end;
    margin-block: calc(-1 * var(--wt-space-2));
  }
  .fields:not(.manager-fields) > .shift-action + .preview {
    margin-block-start: calc(-1 * var(--wt-space-1));
  }
`;
