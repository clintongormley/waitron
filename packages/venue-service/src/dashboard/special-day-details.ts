import { css, html, nothing, type TemplateResult } from "lit";
import { ifDefined } from "lit/directives/if-defined.js";
import { live } from "lit/directives/live.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import "@waitron/ui/src/components/wt-input.js";
import type { LocalDate } from "../hours-types.js";
import { runsOf } from "./date-runs.js";
import { format, formatLongDate, formatShortDate } from "./hours-view.js";
import { t } from "./strings.js";

export const specialDayDetailsStyles = css`
  .details-fields {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-4);
  }
  wt-disclosure::part(section) {
    padding: 0;
  }
  wt-disclosure::part(header) {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  wt-disclosure::part(heading) {
    font-size: var(--wt-font-size-sm);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  wt-disclosure[data-missing-name]::part(heading) {
    color: var(--wt-color-text-muted);
  }
  wt-disclosure[data-missing-name]::part(heading)::before {
    content: "*" / "";
    margin-inline-end: var(--wt-space-1);
    color: var(--wt-color-danger);
  }
  @media (width >= 720px) {
    wt-disclosure::part(header) {
      display: none;
    }
    wt-disclosure::part(body) {
      padding-inline: 0;
    }
  }
  .required {
    margin-inline-start: var(--wt-space-1);
    color: var(--wt-color-danger);
  }
  .note {
    margin-block-start: var(--wt-space-2);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .label,
  legend {
    margin-block-end: var(--wt-space-1);
    padding: 0;
    font-weight: var(--wt-font-weight-medium);
  }
  fieldset {
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
    margin: 0 0 var(--wt-space-2);
    padding: 0;
    list-style: none;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: var(--wt-space-1);
    border: 1px solid var(--wt-color-palette-purple);
    border-radius: var(--wt-radius-full);
    padding-inline-start: var(--wt-space-3);
  }
  .chip button {
    min-inline-size: var(--wt-tap-min);
    min-block-size: var(--wt-tap-min);
    border: 0;
    border-radius: var(--wt-radius-full);
    background: none;
    color: var(--wt-color-text);
    font: inherit;
    cursor: pointer;
  }
  .chip button:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }
  add-dates-calendar {
    margin-block-start: var(--wt-space-2);
  }
  .segmented input:disabled + span {
    color: var(--wt-color-text-muted);
  }
  .segmented input:checked:disabled + span {
    background: var(--wt-color-border);
    color: var(--wt-color-text);
  }
`;

interface Details {
  name: string;
  repeatsYearly: boolean;
  dates: readonly LocalDate[];
  locked: boolean;
  nameError: string;
  datesError?: string;
  repeatRefusal?: string;
  onHoliday: boolean;
  leap: boolean;
  adding: boolean;
  calendar: TemplateResult | typeof nothing;
  setName: (name: string) => void;
  removeDates: (first: LocalDate, last: LocalDate) => void;
  toggleAdding: () => void;
  setRepeatsYearly: (value: boolean) => void;
}

export function specialDayDetails(details: Details) {
  const { dates, locked, nameError, repeatRefusal, onHoliday, leap } = details;
  const years = new Set(dates.map((date) => date.slice(0, 4))).size > 1;
  const repeat = (value: boolean, label: "special.no" | "special.yes") =>
    html`<label
      ><input
        type="radio"
        name="repeatsYearly"
        value=${value ? "yes" : "no"}
        .checked=${live(details.repeatsYearly === value)}
        aria-describedby=${ifDefined(repeatRefusal ? "repeat-refusal" : undefined)}
        ?disabled=${locked}
        @change=${() => details.setRepeatsYearly(value)}
      /><span>${t(label)}</span></label
    >`;
  return html`<div class="details-fields">
    <wt-input
      name="name"
      label=${t("prep.name")}
      required
      .value=${details.name}
      .error=${nameError}
      ?disabled=${locked}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        details.setName(event.detail.value);
      }}
    ></wt-input>
    <div>
      <p class="label" id="dates-label">
        ${t("special.dates")}<span class="required" data-required aria-hidden="true">*</span>
      </p>
      <ul aria-labelledby="dates-label">
        ${runsOf(dates).map(([first, last]) => {
          const span = (show: (date: LocalDate) => string) =>
            first === last ? show(first) : `${show(first)} – ${show(last)}`;
          return html`<li
            class="chip"
            data-test="date-chip"
            data-date=${first}
            data-dates=${dates.filter((date) => date >= first && date <= last).join(" ")}
          >
            <span data-test="date-label">${span((date) => formatShortDate(date, years))}</span>${
              locked
                ? nothing
                : html`<button
                    type="button"
                    data-test="remove-date"
                    aria-label=${format("special.remove_date", { date: span(formatLongDate) })}
                    @click=${() => details.removeDates(first, last)}
                  >
                    ×
                  </button>`
            }
          </li>`;
        })}
      </ul>
      ${
        details.datesError
          ? html`<p class="error" role="alert" data-test="dates-error" data-error="dates">
              ${details.datesError}
            </p>`
          : nothing
      }
      ${
        locked
          ? nothing
          : html`<wt-button
              data-test="add-dates"
              variant="secondary"
              aria-expanded=${details.adding ? "true" : "false"}
              @click=${() => details.toggleAdding()}
              >${t("special.add_dates")}</wt-button
            >`
      }
      ${details.calendar}
    </div>
    <fieldset>
      <legend>${t("special.every_year")}</legend>
      <div class="segmented">${repeat(false, "special.no")}${repeat(true, "special.yes")}</div>
      ${repeatRefusal ? html`<p id="repeat-refusal" class="error" role="alert" data-test="repeat-refusal">${repeatRefusal}</p>` : nothing}
      ${onHoliday ? html`<p class="note" data-test="holiday-note">${t("special.holiday_note")}</p>` : nothing}
      ${leap ? html`<p class="note" data-test="leap-note">${t("special.leap")}</p>` : nothing}
    </fieldset>
  </div>`;
}
