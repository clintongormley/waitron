import { css } from "lit";
import { FirstListRead } from "./first-list-read.js";

export const courseListStyles = css`
  :host {
    display: block;
    --wt-floating-refusal-offset: 0px;
  }
  thead th {
    padding: var(--wt-space-3) var(--wt-space-1);
    border: 0;
  }
  /* Top-aligned, not the shared baseline: the name pads its first line to the centre of a tap
     target, where the top-aligned grip and menu have theirs. */
  tbody td {
    vertical-align: top;
    padding-block: var(--wt-space-1);
  }
  tfoot td {
    vertical-align: middle;
  }
  td.handle-cell,
  td.actions-cell {
    width: 1%;
    padding-inline: 0;
    white-space: nowrap;
  }
  td.actions-cell {
    text-align: end;
  }
  .open-name {
    display: block;
    min-height: var(--wt-tap-min);
    padding: calc((var(--wt-tap-min) - 1lh) / 2) 0;
    overflow-wrap: anywhere;
  }
  th.name-heading,
  td.name-cell {
    width: calc(7 * var(--wt-tap-min));
  }
  td.handle-cell {
    padding-inline-start: var(--wt-space-3);
  }
  td.actions-cell {
    padding-inline-end: var(--wt-space-3);
  }
  .heading-label {
    position: relative;
    display: inline-block;
  }
  .add,
  .table-read > .first-read-notice.inline + * {
    margin-top: var(--wt-space-3);
  }
  .table-read {
    position: relative;
  }
  /* Inside the Courses screen's frame, which it draws from 620 px with no padding of its own. */
  @container courses-screen (width >= 620px) {
    ${FirstListRead.insideCardStyles}
    .first-content-read > .read-list-shapes {
      padding: var(--wt-space-4);
    }
  }
  .table-read > [data-first-read-failed]:not(.inline) {
    inset-block-start: var(--wt-floating-refusal-offset);
  }
  .table-read:has(> [data-first-read-failed]:not(.inline)) > .table-wrap {
    isolation: isolate;
  }
  .table-read:has(> [data-first-read-failed]:not(.inline)) :is(tbody, ul) {
    opacity: var(--wt-opacity-disabled);
  }
  /* The read-only list can be shorter than the panel: sharing one cell grows the area to hold it. */
  .table-read:has(> ul) {
    display: grid;
  }
  .table-read:has(> ul) > :is(ul, [data-first-read-failed]:not(.inline)) {
    grid-area: 1 / 1;
  }
  .table-read:has(> ul) > [data-first-read-failed]:not(.inline) {
    position: relative;
    inset: auto;
    align-self: start;
  }
`;
