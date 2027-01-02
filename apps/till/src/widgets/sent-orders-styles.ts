import { css } from "lit";
import { buttonRowStyles, baseStyles, visuallyHiddenStyles } from "@waitron/ui";
import { courseHeadingDragStyles } from "./course-heading-drag-paint.js";
import { allergyMarkStyles } from "./party-allergy-mark.js";
import { nutritionIconStyles } from "./nutrition-icons.js";
import { setMenuTagStyles } from "./set-menu-presentation.js";
import { sentRowStyles } from "./sent-row.js";
import { rowLineBleed } from "./row-text.js";
import { sentOpenStyles } from "./sent-row-open.js";
import { sentUnfoldStyles } from "./sent-row-unfold.js";
import { takenOffRowStyles } from "./taken-off-rows.js";

export const sentOrdersStyles = [
  baseStyles,
  nutritionIconStyles,
  setMenuTagStyles,
  allergyMarkStyles,
  sentRowStyles,
  takenOffRowStyles,
  sentOpenStyles,
  sentUnfoldStyles,
  courseHeadingDragStyles,
  css`
    :host {
      display: block;
      min-width: 0;
    }
    section {
      min-width: 0;
    }
    [data-sent-panel] {
      padding-block-end: var(--sent-panel-padding-end, var(--wt-space-3));
    }
    .visually-hidden {
      ${visuallyHiddenStyles}
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .group,
    .reminder {
      position: relative;
    }
    [data-done]::part(section),
    [data-done]::part(body) {
      padding: 0;
    }
    .course-count,
    [data-done] .section-title {
      color: var(--wt-color-text-muted);
    }
    .section-title,
    .done-heading {
      text-transform: uppercase;
      letter-spacing: var(--wt-letter-spacing-caps);
    }
    .section-title {
      color: var(--wt-color-text-muted);
      font-weight: var(--wt-font-weight-medium);
    }
    [data-done],
    .draft-course-header {
      margin-inline: calc(-1 * var(--sent-row-bleed, 0px));
    }
    [data-done]::part(body) {
      padding-inline: var(--sent-row-bleed, 0px);
    }
    wt-course-heading:has([data-course-alert]) {
      background: var(--wt-color-tab-warning-tint);
      --wait-ink: var(--wt-color-warning);
    }
    wt-course-heading:has([data-course-alert="forgotten"]) {
      background: var(--wt-color-tab-danger-tint);
      --wait-ink: var(--wt-color-danger);
    }
    wt-course-heading:has([data-course-alert]) :is(.course-count, .section-title, .course-name) {
      color: var(--wait-ink);
      font-weight: var(--wt-font-weight-bold);
    }
    .section-title wt-icon {
      color: var(--wait-ink);
      vertical-align: text-bottom;
      margin-inline-end: var(--wt-space-1);
    }
    .course-name {
      font-weight: var(--wt-font-weight-bold);
      color: var(--wt-color-text);
    }
    [data-done] .section-title {
      font-weight: var(--wt-font-weight-bold);
    }
    .done-heading .course-count {
      font-size: var(--wt-font-size-md);
      font-weight: var(--wt-font-weight-normal);
      letter-spacing: normal;
      text-transform: none;
    }
    .done-heading {
      display: flex;
      font-size: var(--wt-font-size-sm);
      align-items: baseline;
      justify-content: space-between;
      gap: var(--wt-space-2);
    }
    .section-title[data-group-drag] {
      display: inline-flex;
      position: relative;
      align-items: center;
      min-height: var(--wt-tap-min);
      touch-action: none;
      user-select: none;
    }
    wt-course-heading:has(> .course-count) {
      min-block-size: calc(2 * var(--wt-space-5));
      padding-block: var(--wt-course-heading-padding-bottom);
      align-content: center;
    }
    wt-course-heading:has(> .course-count) [data-group-drag] {
      min-height: 0;
    }
    wt-course-heading:has(> .course-count) [data-group-drag]::before {
      content: "";
      position: absolute;
      inset-inline: 0;
      inset-block-start: 50%;
      transform: translateY(-50%);
      block-size: max(100%, var(--wt-tap-min));
    }
    wt-course-heading:has(> [data-group-fire]):has(> [data-serve-all]) {
      --wt-course-heading-title-basis: max-content;
    }
    @media (width <= 440px) {
      [data-group-fire] {
        --wt-button-padding-inline: var(--wt-space-2);
      }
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
      /* A screen that widens the reminder's box by --sent-reminder-bleed has already taken it that
         far. */
      ${rowLineBleed(css`max(0px, var(--sent-row-bleed, 0px) - var(--sent-reminder-bleed, 0px))`)}
      background: var(--wt-color-surface-raised);
      overflow-wrap: anywhere;
    }
    @media (forced-colors: active) {
      .reminder {
        border-image: none;
      }
    }
    .reminder[data-group-reminder="due"] {
      background: var(--wt-color-notice-warning-tint);
      color: var(--wt-color-notice-text);
      font-size: var(--wt-font-size-md);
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
    ${buttonRowStyles}
    .reminder-actions[hidden] {
      display: none;
    }
    .reminder-actions {
      grid-column: 2;
    }
    [data-reminder-fire] {
      min-inline-size: clamp(var(--wt-tap-min), 38%, calc(4 * var(--wt-space-5)));
    }
  `,
];
