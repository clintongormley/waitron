import { css, html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-switch.js";
import type { LocalDate } from "../hours-types.js";
import { formatDateRuns, runsOf } from "./date-runs.js";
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
  @media (width >= 720px) and (height >= 480px) {
    wt-disclosure::part(header) {
      display: none;
    }
    wt-disclosure::part(body) {
      padding-inline: 0;
    }
  }
  @media (width < 720px), (height < 480px) {
    wt-disclosure::part(header) {
      padding-inline: 0;
    }
    wt-disclosure::part(heading) {
      white-space: normal;
      overflow-wrap: anywhere;
      font-size: inherit;
    }
    wt-disclosure::part(body) {
      padding-inline: 0;
    }
    wt-disclosure {
      border-bottom: var(--wt-field-line-width) solid var(--wt-color-border);
    }
    small {
      display: block;
      color: var(--wt-color-text-muted);
      font-size: var(--wt-font-size-sm);
      font-weight: normal;
    }
    .details-fields {
      gap: var(--wt-space-2);
    }
    ul:not(:empty) {
      display: inline-flex;
      vertical-align: middle;
      margin: 0 var(--wt-space-2) 0 0;
      max-width: 100%;
    }
  }
  .required {
    margin-inline-start: var(--wt-space-1);
  }
  .label.invalid,
  .required {
    color: var(--wt-color-danger);
  }
  .note {
    margin-block-start: var(--wt-space-2);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .label {
    margin-block-end: var(--wt-space-1);
    padding: 0;
    font-weight: var(--wt-font-weight-medium);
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
`;

export function specialDayHeading(
  phone: boolean,
  fresh: boolean,
  draft: { name: string; dates: readonly { date: LocalDate }[] },
  shownDate: (date: LocalDate) => LocalDate,
): string {
  if (phone) return t(fresh ? "special.new" : "special.edit");
  const name = draft.name.trim();
  if (name) {
    const dates = formatDateRuns(draft.dates.map(({ date }) => shownDate(date)));
    return dates
      ? format("painter.special_day", { name, dates })
      : format("painter.special_day_undated", { name });
  }
  return t(fresh ? "special.new" : "special.edit");
}

interface Details {
  shownDate: (date: LocalDate) => LocalDate;
  name: string;
  repeatsYearly: boolean;
  dates: readonly LocalDate[];
  locked: boolean;
  nameError: string;
  datesInvalid: boolean;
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
  const years = new Set(dates.map((date) => details.shownDate(date).slice(0, 4))).size > 1;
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
      <p class=${details.datesInvalid ? "label invalid" : "label"} id="dates-label">
        ${t("special.dates")}<span class="required" data-required aria-hidden="true">*</span>
      </p>
      <ul aria-labelledby="dates-label">
        ${runsOf(dates, details.shownDate).map(([first, last]) => {
          const span = (show: (date: LocalDate) => string) =>
            first === last
              ? show(details.shownDate(first))
              : `${show(details.shownDate(first))} – ${show(details.shownDate(last))}`;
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
        locked
          ? nothing
          : html`<wt-button
              data-test="add-dates"
              aria-invalid=${details.datesInvalid ? "true" : "false"}
              aria-description=${dates.length ? nothing : t("special.dates_required")}
              variant="secondary"
              aria-expanded=${details.adding ? "true" : "false"}
              @click=${() => details.toggleAdding()}
              >${t("special.add_dates")}</wt-button
            >`
      }
      ${details.calendar}
    </div>
    <div>
      <wt-switch
        name="repeatsYearly"
        label=${t("special.every_year")}
        .checked=${live(details.repeatsYearly)}
        .description=${repeatRefusal ?? ""}
        ?disabled=${locked}
        @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
          event.stopPropagation();
          details.setRepeatsYearly(event.detail.checked);
        }}
      ></wt-switch>
      ${repeatRefusal ? html`<p class="error" role="alert" data-test="repeat-refusal">${repeatRefusal}</p>` : nothing}
      ${onHoliday ? html`<p class="note" data-test="holiday-note">${t("special.holiday_note")}</p>` : nothing}
      ${leap ? html`<p class="note" data-test="leap-note">${t("special.leap")}</p>` : nothing}
    </div>
  </div>`;
}
