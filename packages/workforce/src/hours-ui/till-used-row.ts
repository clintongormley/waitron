import { css, html, nothing, unsafeCSS } from "lit";
import type { TillUse } from "./fix-my-hours-rows.js";
import { shortAttendanceTime } from "./time.js";

/** A time row of a day: its label, then its time in the time column, between two hairlines. Drawn
 * inside a `dl`; a host with the `dashboard` attribute draws the dashboard's rows. Every rule applies
 * only inside `selector`, which adds nothing to a rule's specificity when written with `:where()`.
 * A `flush` row has no fill and no inline padding, and keeps both hairlines on the dashboard too. */
export const timeRowStylesWithin = (selector: string, { flush = false } = {}) => {
  const scope = unsafeCSS(selector);
  const inline = (padding: string) => unsafeCSS(flush ? "0" : padding);
  return css`
    ${scope} .time-row {
      display: grid;
      grid-template-columns:
        calc(4 * var(--wt-space-5) + var(--wt-space-3) + var(--wt-space-1) / 2)
        minmax(0, 1fr);
      gap: var(--wt-space-1) var(--wt-space-2);
      padding: calc(var(--wt-space-3) + var(--wt-space-1) / 2)
        ${inline("calc(var(--wt-space-4) + var(--wt-space-1))")};
      line-height: 1.45;
      align-items: baseline;
      border-block-start: 1px solid var(--wt-color-border);
      background: ${unsafeCSS(flush ? "none" : "var(--wt-color-surface)")};
    }
    :host([dashboard]) ${scope} .time-row {
      grid-template-columns: calc(4 * var(--wt-space-5)) minmax(0, 1fr);
      padding: var(--wt-space-3) ${inline("var(--wt-space-4)")};
      line-height: inherit;
    }
    ${scope} .time-row:last-child {
      border-block-end: 1px solid var(--wt-color-border);
    }
    ${
      flush
        ? css``
        : css`
            :host([dashboard]) ${scope} .time-row:first-child {
              border-block-start: 0;
            }
            :host([dashboard]) ${scope} .time-row:last-child {
              border-block-end: 0;
            }
          `
    }
    ${scope} dt {
      color: var(--wt-color-text-muted);
      font-weight: inherit;
    }
    :host([dashboard]) ${scope} dt {
      color: inherit;
    }
    ${scope} dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    ${scope} .time-row time {
      font-size: var(--wt-font-size-till-action);
    }
    :host([dashboard]) ${scope} .time-row time {
      font-size: inherit;
    }
    ${scope} time {
      font-weight: var(--wt-font-weight-bold);
      font-variant-numeric: tabular-nums;
    }
  `;
};

export const timeRowStyles = timeRowStylesWithin("");

export function tillUsedRow(
  label: string,
  tillUse: Pick<TillUse, "at" | "offsetMinutes">,
  workDate: string,
  after: unknown = nothing,
) {
  return html`<div class="time-row" data-till-use>
    <dt>${label}</dt>
    <dd>${shortAttendanceTime(tillUse.at, tillUse.offsetMinutes, workDate)}</dd>
    ${after}
  </div>`;
}
