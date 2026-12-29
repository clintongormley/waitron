import { css, html } from "lit";
import { visuallyHiddenStyles } from "./base-styles.js";
import "./components/wt-spinner.js";

export type ProgressState = "done" | "working" | "waiting";

export interface ProgressStep {
  /** Its row carries `data-test="step-<name>"`. */
  name: string;
  label: string;
  state: ProgressState;
}

export const progressStepsStyles = css`
  ol.progress {
    list-style: none;
    padding: 0;
    margin-block: var(--wt-space-4);
  }
  ol.progress li {
    display: flex;
    align-items: start;
    gap: var(--wt-space-3);
    margin-block: var(--wt-space-3);
  }
  ol.progress .mark {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    inline-size: var(--wt-space-4);
    block-size: 1lh;
  }
  ol.progress li[data-state="done"] .mark {
    color: var(--wt-color-success);
    font-weight: var(--wt-font-weight-bold);
  }
  ol.progress li[data-state="waiting"] {
    color: var(--wt-color-text-muted);
  }
  ol.progress .visually-hidden {
    ${visuallyHiddenStyles}
  }
`;

/** What the box is doing, step by step. `spoken` is said before each label, for a screen reader. */
export const progressSteps = (
  steps: readonly ProgressStep[],
  spoken: Readonly<Record<ProgressState, string>>,
) =>
  html`<ol class="progress">
    ${steps.map(
      ({ name, label, state }) =>
        html`<li data-test=${`step-${name}`} data-state=${state}>
          <span class="mark" aria-hidden="true"
            >${state === "done" ? "✓" : state === "working" ? html`<wt-spinner decorative size="sm"></wt-spinner>` : "–"}</span
          ><span
            ><span class="visually-hidden">${spoken[state]} </span
            ><span class="label">${label}</span></span
          >
        </li>`,
    )}
  </ol>`;
