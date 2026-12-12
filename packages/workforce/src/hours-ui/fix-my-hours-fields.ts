import { css, html, nothing, unsafeCSS } from "lit";
import { live } from "lit/directives/live.js";
import { formatBusinessDate } from "@waitron/shared";
import type { FixRow } from "./fix-my-hours-rows.js";
import { hoursText } from "./strings.js";
import { offsetLabel, validTime, type TimeDraft } from "./time.js";

type EditKey = "time" | "offset" | "reason";

export interface FixFieldsContext {
  rows: FixRow[];
  workDate: string;
  locale: string;
  errors: { time: string; offset: string }[];
  attempted: boolean;
  disabled: boolean;
  offsetChoices(row: FixRow): { offset: number }[];
  worked?: string;
  reason: string;
  reasonError: string;
  edit(event: CustomEvent<{ value: string }>, index: number | null, key: EditKey): void;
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
    .error=${field.error}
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
  const times = [];
  for (let index = 0; index < rows.length; index++) {
    const paired = rows[index]!.kind === "break_start" && rows[index + 1]?.kind === "break_end";
    times.push(
      paired
        ? html`<div class="fix-break-pair">${field(index)}${field(++index)}</div>`
        : field(index),
    );
  }
  return html`${times}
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
  wt-dialog::part(description) {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-md);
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
`;
