import { cardFrameStyles } from "@waitron/ui";
import { css } from "lit";

export const backupFrontStyles = css`
  :host {
    display: block;
    color: var(--wt-color-text);
    --heading: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
    --lone-row: calc(var(--wt-space-6) * 2 - 2px);
  }
  .page {
    display: grid;
    gap: var(--wt-space-5);
  }
  h1,
  .page {
    max-inline-size: calc(var(--wt-form-max-width) * 11 / 9);
  }
  .page > * {
    min-inline-size: 0;
  }
  h1,
  p {
    margin: 0;
  }
  h1 {
    display: flex;
    align-items: center;
    min-block-size: var(--wt-tap-min);
    margin-block-end: var(--wt-space-5);
  }
  .card {
    ${cardFrameStyles}
  }
  .first {
    display: flex;
    align-items: baseline;
    margin-block-end: var(--wt-space-4);
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
    line-height: 1.3;
    text-wrap: balance;
  }
  .first:last-child {
    margin-block-end: 0;
  }
  .whole {
    white-space: nowrap;
  }
  .card > .form-message {
    --wt-form-message-margin: 0 0 var(--wt-space-3);
  }
  [data-test="backup-admin-sign-in"] {
    margin-block-end: var(--wt-space-3);
  }
  .act {
    display: block;
    margin-block-end: var(--wt-space-4);
    container-type: inline-size;
  }
  .act:last-child {
    margin-block-end: 0;
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-3);
  }
  @container (max-width: 480px) {
    .buttons > * {
      flex: 1 1 0;
      min-inline-size: max-content;
    }
  }
  /* Its own line in a row of at most 480px. Not a container query: these buttons are drawn inside
     the Download widget, where WebKit does not match one. */
  .own-line {
    min-inline-size: clamp(0px, (481px - 100%) * 999, 100%);
  }
  .started {
    margin-block-start: var(--wt-space-4);
    font-variant-numeric: tabular-nums;
  }

  wt-menu-row {
    --wt-menu-row-padding-end: var(--wt-space-3);
  }
  wt-menu-row.strong::part(label),
  .lone wt-menu-row::part(label),
  .more wt-menu-row::part(label) {
    font-weight: var(--wt-font-weight-bold);
  }
  /* A row that opens nothing keeps its time in the column of the others. */
  wt-menu-row.still {
    --wt-menu-row-padding-end: calc(var(--wt-space-3) * 2 + var(--wt-font-size-lg));
  }
  .lone wt-menu-row::part(label) {
    flex-basis: min-content;
  }
  .lone wt-menu-row::part(trailing) {
    white-space: normal;
    font-weight: var(--wt-font-weight-normal);
  }

  .lone {
    padding: 0;
  }
  .lone wt-menu-row {
    --wt-menu-row-height: var(--lone-row);
    --wt-menu-row-label-size: var(--heading);
  }
  .lone:has(.under) {
    padding-block-start: var(--wt-space-1);
  }
  .lone wt-menu-row:has(> .under) {
    --wt-menu-row-height: var(--wt-tap-min);
  }
  .lone .under {
    margin-block-start: 0;
  }
  .lone .act {
    margin: var(--wt-space-1) var(--wt-space-4) var(--wt-space-4);
  }
  .more {
    padding-block: 0;
    --beside-heading: calc((var(--lone-row) - var(--wt-tap-min)) / 2);
  }
  .more wt-disclosure {
    margin-inline: calc(-1 * var(--wt-space-4));
  }
  .more wt-disclosure::part(section) {
    padding-block: var(--beside-heading);
  }
  .more wt-disclosure[open]::part(section) {
    padding-block-end: 0;
  }
  .more wt-disclosure::part(heading) {
    font-size: var(--heading);
  }
  .more .rows {
    margin-block: var(--beside-heading) 0;
  }
`;
