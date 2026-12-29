import { css } from "lit";

/** A card's row with its own button: `.action-row` holding `.fact` (a `.caption`, then a `.value`),
 * the button, and any `.under` lines, which take the full width. Large text puts the button under
 * the fact. `.next` draws the hairline above a following row; `.long` gives the value the full width
 * under its caption on a phone. */
export const actionRowStyles = css`
  .action-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2) var(--wt-space-4);
  }
  .action-row.next {
    margin-block-start: var(--wt-space-3);
    padding-block-start: var(--wt-space-3);
    border-block-start: 1px solid var(--wt-color-border);
  }
  .action-row > .fact,
  .action-row.long .caption {
    flex: 1 1 7.5rem;
    min-inline-size: 0;
    overflow-wrap: anywhere;
  }
  .action-row .caption {
    color: var(--wt-color-text-muted);
  }
  .action-row > .under {
    flex: 1 0 100%;
    min-inline-size: 0;
    margin: 0;
  }
  /* A media query cannot read a custom property; this repeats the settings cards' breakpoint. */
  @media (max-width: 48rem) {
    .action-row.long > .fact {
      display: contents;
    }
    .action-row.long .value {
      order: 1;
      flex: 1 0 100%;
      min-inline-size: 0;
      overflow-wrap: anywhere;
    }
    .action-row.long > .under {
      order: 2;
    }
  }
`;
