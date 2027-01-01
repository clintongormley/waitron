export const BUTTON_ROW_STYLE = `
  .with-button-row,
  .button-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
  }
  .with-button-row {
    column-gap: var(--wt-space-3);
  }
  /* Leave spare space to the heading unless the actions have a line of their own. */
  .with-button-row > :first-child {
    flex-grow: 9999;
  }
  .with-button-row > .button-row {
    flex-grow: 1;
  }
  .button-row > :where(:last-child:not(:only-child)) {
    margin-inline-start: auto;
  }
`;
