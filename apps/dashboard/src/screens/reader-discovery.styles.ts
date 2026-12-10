import { css } from "lit";
import { emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { FirstListRead } from "../widgets/first-list-read.js";

export const readerDiscoveryStyles = css`
  ${FirstListRead.styles}
  ${emptyReadMessageStyles}

  .panel-slot {
    margin-top: var(--wt-space-3);
  }
  .discovery-label {
    font-weight: var(--wt-font-weight-bold);
  }
  .discovery-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    column-gap: var(--wt-space-3);
    row-gap: var(--wt-space-1);
    padding-block: var(--wt-space-3);
  }
  .discovery-row + .discovery-row {
    border-top: 1px solid var(--wt-color-border);
  }
  /* The field and the lines under it share the first column, so a new reader's Add lines up
     with its field rather than with the field and its note together. */
  .discovery-reader {
    display: contents;
  }
  .discovery-reader > * {
    grid-column: 1;
    margin: 0;
  }
  .discovery-row wt-button {
    grid-column: 2;
    grid-row: 1 / span 2;
  }
  .discovery-row.new wt-button {
    grid-row: 1;
  }
  .discovery-note {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-md);
  }
  .added {
    color: var(--wt-color-text-muted);
  }
`;
