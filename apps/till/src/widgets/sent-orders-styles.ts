import { css } from "lit";
import { baseStyles, visuallyHiddenStyles } from "@waitron/ui";
import { allergyMarkStyles } from "./party-allergy-mark.js";
import { nutritionIconStyles } from "./nutrition-icons.js";
import { setMenuTagStyles } from "./set-menu-presentation.js";
import { sentRowStyles } from "./sent-row.js";
import { sentOpenStyles } from "./sent-row-open.js";
import { sentUnfoldStyles } from "./sent-row-unfold.js";

export const sentOrdersStyles = [
  baseStyles,
  nutritionIconStyles,
  setMenuTagStyles,
  allergyMarkStyles,
  sentRowStyles,
  sentOpenStyles,
  sentUnfoldStyles,
  css`
    :host {
      display: block;
      min-width: 0;
    }
    section {
      min-width: 0;
    }
    [data-sent-panel] {
      padding-block-end: var(--wt-space-3);
    }
    .visually-hidden {
      ${visuallyHiddenStyles}
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .group[data-dragging] {
      outline: var(--wt-focus-ring);
    }
    .section-title[data-group-drag] {
      display: inline-flex;
      align-items: center;
      min-height: var(--wt-tap-min);
      touch-action: none;
      user-select: none;
    }
    [data-serve-all]:not([disabled]) {
      --wt-action-text: var(--wt-color-primary-text);
    }
    /* A word, not a block: its tap area spills into the heading's own padding (or, on a line of
       its own, the equal gap above it), so the heading stays as tall as its words. Padding equal
       to each spill keeps the word where it would sit without the tap area. */
    [data-serve-all] {
      --wt-action-font-size: var(--wt-font-size-md);
      --wt-action-weight: var(--wt-font-weight-bold);
      --wt-action-border-color: transparent;
      --wt-action-padding: var(--wt-space-3) var(--wt-space-2)
        var(--wt-course-heading-padding-bottom);
      margin-block: calc(-1 * var(--wt-space-3)) calc(-1 * var(--wt-course-heading-padding-bottom));
    }
    .reminder {
      display: grid;
      gap: var(--wt-space-2);
      padding: var(--wt-space-3);
      background: var(--wt-color-surface-raised);
      overflow-wrap: anywhere;
    }
    .reminder-actions:not([hidden]) {
      display: flex;
      justify-content: flex-end;
      flex-wrap: wrap;
      gap: var(--wt-space-2);
    }
  `,
];
