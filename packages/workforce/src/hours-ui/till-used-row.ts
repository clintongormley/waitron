import { css, html, nothing } from "lit";
import { shortAttendanceTime } from "./time.js";

/** A time row of a day: its label, then its time in the time column, between two hairlines. Drawn
 * inside a `dl`; a host with the `dashboard` attribute draws the dashboard's rows. */
export const timeRowStyles = css`
  .time-row {
    display: grid;
    grid-template-columns:
      calc(4 * var(--wt-space-5) + var(--wt-space-3) + var(--wt-space-1) / 2)
      minmax(0, 1fr);
    gap: var(--wt-space-1) var(--wt-space-2);
    padding: calc(var(--wt-space-3) + var(--wt-space-1) / 2)
      calc(var(--wt-space-4) + var(--wt-space-1));
    line-height: 1.45;
    align-items: baseline;
    border-block-start: 1px solid var(--wt-color-border);
    background: var(--wt-color-surface);
  }
  :host([dashboard]) .time-row {
    grid-template-columns: calc(4 * var(--wt-space-5)) minmax(0, 1fr);
    padding: var(--wt-space-3) var(--wt-space-4);
    line-height: inherit;
  }
  :host([dashboard]) .time-row:first-child {
    border-block-start: 0;
  }
  .time-row:last-child {
    border-block-end: 1px solid var(--wt-color-border);
  }
  :host([dashboard]) .time-row:last-child {
    border-block-end: 0;
  }
  dt {
    color: var(--wt-color-text-muted);
    font-weight: inherit;
  }
  :host([dashboard]) dt {
    color: inherit;
  }
  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .time-row time {
    font-size: var(--wt-menu-row-label-size);
  }
  :host([dashboard]) .time-row time {
    font-size: inherit;
  }
  time {
    font-weight: var(--wt-font-weight-bold);
    font-variant-numeric: tabular-nums;
  }
`;

export function tillUsedRow(
  label: string,
  tillUse: { at: string; offsetMinutes: number },
  workDate: string,
  after: unknown = nothing,
) {
  return html`<div class="time-row" data-till-use>
    <dt>${label}</dt>
    <dd>${shortAttendanceTime(tillUse.at, tillUse.offsetMinutes, workDate)}</dd>
    ${after}
  </div>`;
}
