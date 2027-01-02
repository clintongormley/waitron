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
  .button-row[data-grouped] > [data-exit]:not(:has(+ [variant="danger"]:not(:last-child))),
  .button-row[data-grouped] > [data-exit] + [variant="danger"]:not(:last-child) {
    margin-inline-end: auto;
  }
  .button-row[data-grouped]:not(.tools) {
    justify-content: flex-end;
  }
  .button-row:not(.tools, [data-grouped]) > :where(:last-child:not(:only-child)) {
    margin-inline-start: auto;
  }
  .button-row[data-stacked] > :is(button, wt-button, .button) {
    width: 100%;
  }
`;

export function buttonsOverflow(line: Element, buttons: HTMLElement[]): boolean {
  const gap = parseFloat(getComputedStyle(line).columnGap);
  let needed = -gap;
  for (const button of buttons) {
    const { flex, width } = button.style;
    button.style.flex = "none";
    button.style.width = "max-content";
    needed += button.getBoundingClientRect().width + gap;
    button.style.flex = flex;
    button.style.width = width;
  }
  return needed > line.getBoundingClientRect().width;
}
