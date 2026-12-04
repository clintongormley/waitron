import { css } from "lit";
import { baseStyles, visuallyHiddenStyles } from "@waitron/ui";
import {
  dragCopyStyles,
  dragGapStyles,
  dragTargetBorder,
} from "@waitron/ui/src/components/wt-drag-copy.js";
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
    ${dragCopyStyles}
    .drag-copy {
      --drag-copy-pointer-gap: var(--wt-space-6);
    }
    .group,
    .reminder,
    .group[data-dragging] > wt-course-heading {
      position: relative;
    }
    .group[data-dragging] > wt-course-heading {
      visibility: hidden;
    }
    .group[data-dragging] > wt-course-heading::before {
      ${dragGapStyles}
      visibility: visible;
    }
    [data-drop-position]::after {
      content: "";
      position: absolute;
      inset-inline: calc(var(--wt-space-2) + var(--sent-reminder-bleed, 0px));
      border-block-start: ${dragTargetBorder};
      pointer-events: none;
    }
    [data-drop-position="before"]::after {
      top: 0;
    }
    [data-drop-position="after"]::after {
      bottom: 0;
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
      grid-template-columns: var(--wt-space-5) minmax(0, 1fr);
      align-items: center;
      gap: var(--wt-space-2) calc(var(--wt-space-2) + var(--wt-space-1) / 2);
      padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2) var(--wt-space-3);
      padding-inline-start: calc(var(--wt-space-3) + var(--wt-space-1) / 2);
      border-bottom: 1px solid var(--wt-color-border);
      background: var(--wt-color-surface-raised);
      overflow-wrap: anywhere;
    }
    .reminder[data-group-reminder="due"] {
      background: var(--wt-color-notice-warning-tint);
      color: var(--wt-color-notice-text);
      font-size: calc(var(--wt-font-size-md) + var(--wt-space-1) / 4);
      line-height: 1.25;
      font-weight: var(--wt-font-weight-bold);
    }
    .reminder svg {
      width: calc(var(--wt-space-5) - var(--wt-space-1) / 2);
      color: var(--wt-color-text-muted);
    }
    .reminder[data-group-reminder="due"] svg {
      color: var(--wt-color-warning);
    }
    .reminder-age {
      white-space: nowrap;
    }
    .reminder-actions:not([hidden]) {
      display: flex;
      grid-column: 2;
      flex-wrap: wrap;
      gap: var(--wt-space-2);
    }
    [data-reminder-fire] {
      min-inline-size: clamp(var(--wt-tap-min), 38%, calc(4 * var(--wt-space-5)));
    }
  `,
];
