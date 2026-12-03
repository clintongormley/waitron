import { css, html } from "lit";
import { visuallyHiddenStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-number-stepper.js";
import { format } from "./hours-view.js";
import { t } from "./strings.js";

export const TIMING_FIELDS = [
  "warmAfterMinutes",
  "overdueAfterMinutes",
  "forgottenAfterMinutes",
  "readyWarningAfterMinutes",
] as const;
export type TimingField = (typeof TIMING_FIELDS)[number];
const TIMING_LABELS = {
  warmAfterMinutes: "prep.warm",
  overdueAfterMinutes: "prep.overdue",
  forgottenAfterMinutes: "prep.forgotten",
  readyWarningAfterMinutes: "prep.ready_warning",
} as const;
const TIMING_MARKS = {
  warmAfterMinutes: "prep.mark.late",
  overdueAfterMinutes: "prep.mark.overdue",
  forgottenAfterMinutes: "prep.mark.forgotten",
  readyWarningAfterMinutes: "prep.mark.ready_warning",
} as const;

export function stationTimingSummary(
  draft: Record<TimingField, string>,
  done: string,
  showsRestOfOrder: boolean,
) {
  const shown = (value: string) => value.trim() || "—";
  const late = draft.warmAfterMinutes.trim();
  const summary = format("prep.summary.screen", {
    late: late === "" ? "—" : format("prep.summary.late_after", { minutes: late }),
    overdue: shown(draft.overdueAfterMinutes),
    forgotten: shown(draft.forgottenAfterMinutes),
    ready: shown(draft.readyWarningAfterMinutes),
    done,
  });
  return showsRestOfOrder ? `${summary} · ${t("prep.summary.rest_of_order")}` : summary;
}

export function renderStationTimings(
  draft: Record<TimingField, string>,
  errorFor: (field: TimingField) => string,
  change: (field: TimingField, value: string) => void,
  leave: (field: TimingField) => void,
  enter: (event: KeyboardEvent) => void,
) {
  return html`<fieldset>
    <legend class="visually-hidden">${t("prep.late_flags")}</legend>
    <p class="note">${t("prep.timing_from")}</p>
    <div class="timing-fields">
      ${TIMING_FIELDS.map(
        (field) =>
          html`<div class="timing-row">
            <wt-number-stepper
              name=${field}
              label=${t(TIMING_LABELS[field])}
              min="1"
              max="2147483647"
              unit="min"
              .decreaseLabel=${(label: string) => format("prep.timing_decrease", { label })}
              .increaseLabel=${(label: string) => format("prep.timing_increase", { label })}
              required
              .value=${draft[field]}
              .error=${errorFor(field)}
              @wt-change=${(event: CustomEvent<{ value: string }>) => {
                event.stopPropagation();
                change(field, event.detail.value);
              }}
              @focusout=${() => leave(field)}
              @keydown=${enter}
            ></wt-number-stepper>
            <span class="note mark-description"
              ><span class="mark" data-field=${field} aria-hidden="true"></span
              >${t(TIMING_MARKS[field])}</span
            >
          </div>`,
      )}
    </div>
  </fieldset>`;
}

export const stationTimingStyles = css`
  fieldset {
    border: 0;
    margin: 0;
    padding: 0;
    min-width: 0;
  }
  .visually-hidden {
    ${visuallyHiddenStyles}
  }
  fieldset > .note {
    margin-block-end: var(--wt-space-2);
  }
  .timing-fields,
  .timing-row {
    display: grid;
    gap: var(--wt-space-2);
  }
  .timing-row {
    --station-minute-width: 224px;
    grid-template-columns: var(--station-minute-width) minmax(0, 1fr);
    align-items: start;
    column-gap: var(--wt-space-3);
  }
  .timing-row wt-number-stepper {
    grid-row: 1;
    grid-column: 1;
    min-width: 0;
  }
  @media (max-width: 600px) {
    .timing-row {
      --station-minute-width: none;
      grid-template-columns: minmax(0, 1fr);
    }
    .timing-row .mark-description {
      grid-row: 2;
      grid-column: 1;
      padding-block-start: 0;
    }
  }
  .mark-description {
    display: flex;
    grid-row: 1;
    grid-column: 2;
    align-items: baseline;
    gap: var(--wt-space-2);
    padding-block-start: var(--wt-space-3);
    pointer-events: none;
  }
  .mark {
    flex: none;
    width: var(--wt-space-4);
    height: var(--wt-space-3);
    border: 2px solid var(--wt-color-border);
    border-radius: var(--wt-radius-sm);
  }
  .mark[data-field="warmAfterMinutes"] {
    border-top-width: var(--wt-space-1);
    border-top-color: var(--wt-color-warning);
  }
  .mark[data-field="overdueAfterMinutes"],
  .mark[data-field="forgottenAfterMinutes"] {
    border-color: var(--wt-color-danger);
  }
  .mark[data-field="forgottenAfterMinutes"] {
    border-style: dashed;
    animation: forgotten-sample var(--wt-duration-pulse-fast) ease-in-out 3;
  }
  .mark[data-field="readyWarningAfterMinutes"] {
    height: var(--wt-space-2);
    border: 0;
    border-radius: var(--wt-radius-full);
    background: var(--wt-color-warning);
  }
  @keyframes forgotten-sample {
    50% {
      border-color: var(--wt-color-danger-pulse-dim);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .mark[data-field="forgottenAfterMinutes"] {
      animation: none;
    }
  }
`;
