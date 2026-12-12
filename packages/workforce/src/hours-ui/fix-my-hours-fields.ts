import { css, html, nothing, type ReactiveController, type ReactiveControllerHost } from "lit";
import { live } from "lit/directives/live.js";
import { formatBusinessDate } from "@waitron/shared";
import type { FixRow } from "./fix-my-hours-rows.js";
import { hoursText } from "./strings.js";
import { offsetLabel, validTime } from "./time.js";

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
export class WideScreen implements ReactiveController {
  readonly #query = matchMedia("(min-width: 800px)");
  readonly #changed = () => this.host.requestUpdate();
  constructor(private readonly host: ReactiveControllerHost) {
    host.addController(this);
  }
  get wide(): boolean {
    return this.#query.matches;
  }
  hostConnected(): void {
    this.#query.addEventListener("change", this.#changed);
  }
  hostDisconnected(): void {
    this.#query.removeEventListener("change", this.#changed);
  }
}

export function fixMyHoursFields(context: FixFieldsContext) {
  const { rows, locale, errors, attempted, disabled, edit } = context;
  const field = (index: number) => {
    const row = rows[index]!;
    const choices = context.offsetChoices(row);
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
      ${
        choices.length > 1
          ? html`<wt-combobox
              preserve-order
              name=${`attendanceOffset${index}`}
              required
              .label=${hoursText(locale, "attendance.offset")}
              .value=${row.offset}
              .disabled=${disabled}
              .options=${choices.map(({ offset }) => ({ value: String(offset), label: `${row.time} ${offsetLabel(offset)}` }))}
              .error=${attempted ? errors[index]!.offset : ""}
              @wt-change=${(event: CustomEvent<{ value: string }>) => edit(event, index, "offset")}
            ></wt-combobox>`
          : nothing
      }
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
    font-size: var(--wt-font-size-sm);
  }
  .fix-time,
  .fix-break-pair {
    display: grid;
    gap: var(--wt-space-3);
  }
  @media (min-width: 800px) {
    .fix-break-pair {
      grid-template-columns: 1fr 1fr;
    }
  }
  .fields > .preview {
    margin: 0;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
`;
