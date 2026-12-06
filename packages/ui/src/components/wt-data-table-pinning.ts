import { css } from "lit";

export const tablePinningStyles = css`
  /* The opaque cell covers columns and raised controls as they scroll behind it. */
  :is([data-pinned="end"], [data-pinned="start"]:where(:not([colspan]))) {
    position: sticky;
    z-index: 2;
    background: var(--wt-table-row-background, var(--wt-color-surface));
  }

  [data-pinned="start"]:not([colspan]) {
    inset-inline-start: 0;
  }

  [data-pinned="end"] {
    inset-inline-end: 0;
  }

  [data-actions][data-pinned="end"],
  [data-pinned="end"]:last-child {
    width: 0;
  }

  /* Collapsed borders stay at the unscrolled position. The travelling divider overlaps the
     previous row slightly so fractional display scaling cannot leave a seam. */
  :is([data-pinned="end"], [data-pinned="start"]:where(:not([colspan])))::before {
    content: "";
    position: absolute;
    inset-block: calc(var(--wt-space-1) / -2) 0;
  }

  [data-pinned="start"]:not([colspan])::before {
    inset-inline-end: 0;
    border-inline-end: 1px solid var(--wt-color-border);
  }

  [data-pinned="end"]::before {
    inset-inline-start: 0;
    border-inline-start: 1px solid var(--wt-color-border);
  }

  tbody tr:hover td[data-pinned="end"],
  tbody tr:hover :is(th, td)[data-pinned="start"]:where(:not([colspan])) {
    background: var(--wt-color-surface-raised);
  }
`;
