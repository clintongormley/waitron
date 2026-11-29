import { css, html } from "lit";
import { visuallyHiddenStyles } from "@waitron/ui";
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

export function stationTimingSummary(draft: Record<TimingField, string>, done: string) {
  const shown = (value: string) => value.trim() || "—";
  const late = draft.warmAfterMinutes.trim();
  return format("prep.summary.screen", {
    late: late === "" ? "—" : `${late} min`,
    overdue: shown(draft.overdueAfterMinutes),
    forgotten: shown(draft.forgottenAfterMinutes),
    ready: shown(draft.readyWarningAfterMinutes),
    done,
  });
}

export function renderStationTimings(
  draft: Record<TimingField, string>,
  errorFor: (field: TimingField) => string,
  change: (field: TimingField, value: string) => void,
  enter: (event: KeyboardEvent) => void,
) {
  return html`<fieldset>
    <legend class="visually-hidden">${t("prep.late_flags")}</legend>
    <p class="note">${t("prep.timing_from")}</p>
    <div class="timing-fields">
      ${TIMING_FIELDS.map(
        (field) =>
          html`<div class="timing-row">
            <wt-input
              name=${field}
              label=${t(TIMING_LABELS[field])}
              type="number"
              required
              .value=${draft[field]}
              .error=${errorFor(field)}
              @wt-change=${(event: CustomEvent<{ value: string }>) => {
                event.stopPropagation();
                change(field, event.detail.value);
              }}
              @keydown=${enter}
            ></wt-input>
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
    grid-template-columns: min(48%, 200px) minmax(0, 1fr);
    align-items: start;
    column-gap: var(--wt-space-3);
  }
  @media (max-width: 480px) {
    .timing-row {
      grid-template-columns: minmax(0, 1fr);
    }
    .timing-row .mark-description {
      padding-block-start: 0;
    }
  }
  .timing-row wt-input {
    min-width: 0;
  }
  .mark-description {
    display: flex;
    align-items: baseline;
    gap: var(--wt-space-2);
    padding-block-start: var(--wt-space-3);
  }
  .mark {
    flex: none;
    width: var(--wt-space-4);
    height: var(--wt-space-3);
    border: 2px solid var(--wt-color-border);
    border-radius: var(--wt-radius-sm);
  }
  .mark[data-field="warmAfterMinutes"] {
    border-top-color: var(--wt-color-warning);
  }
  .mark[data-field="overdueAfterMinutes"],
  .mark[data-field="forgottenAfterMinutes"] {
    border-color: var(--wt-color-danger);
  }
  .mark[data-field="forgottenAfterMinutes"] {
    animation: forgotten-sample var(--wt-duration-pulse-fast) ease-in-out 3;
  }
  .mark[data-field="readyWarningAfterMinutes"] {
    border-color: var(--wt-color-warning);
    box-shadow: inset 0 0 0 1px var(--wt-color-warning);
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
