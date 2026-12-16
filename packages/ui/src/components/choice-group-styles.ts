import { css } from "lit";

/**
 * A menu row naming a joined bar: the label muted and small at the start, the bar at the end.
 * `wt-language-chooser`'s `group` layout and `themeChoices`' `group` layout both draw it, and the
 * account menu wraps its Language dropdown in it, so a menu holding Theme and Language lines them
 * up; a host drawing `themeChoices` adopts it.
 */
export const choiceGroupStyles = css`
  .choice-group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
    padding-inline: var(--wt-space-4);
  }

  wt-row-actions > .choice-group:last-child {
    padding-block-end: var(--wt-space-4);
  }

  .choice-group[data-buttons] .theme-choices {
    --wt-segmented-selected-fill: var(--wt-color-row-selected);
    --wt-segmented-selected-ink: var(--wt-color-text);
    inline-size: 100%;
  }
  .choice-group[data-buttons] .theme-choices::part(choices) {
    gap: var(--wt-space-1);
  }
  .choice-group[data-buttons] .theme-choices::part(button) {
    border-inline-start-width: 1px;
    border-radius: var(--wt-radius-md);
    padding-inline: var(--wt-space-1);
    font-size: var(--wt-font-size-sm);
  }
  .choice-group[data-buttons] .theme-choices::part(selected):not(:focus-visible) {
    outline: var(--wt-selected-ring);
    outline-offset: calc(-1 * var(--wt-field-line-width-active));
  }

  .choice-group-label {
    flex: 1;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
`;
