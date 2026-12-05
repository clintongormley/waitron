import { css } from "lit";

/**
 * A menu row naming a joined bar: the label muted and small at the start, the bar at the end.
 * `wt-language-chooser`'s `group` layout and `themeChoices`' `group` layout both draw it, so a
 * menu holding both lines them up; a host drawing `themeChoices` adopts it.
 */
export const choiceGroupStyles = css`
  .choice-group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-1);
    padding-inline-start: var(--wt-space-4);
  }

  .choice-group-label {
    flex: 1;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
`;
