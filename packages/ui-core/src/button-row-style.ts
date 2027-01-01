export const BUTTON_ROW_STYLE = `
  .button-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
  }
  .button-row > :where(:last-child:not(:only-child)) {
    margin-inline-start: auto;
  }
`;
