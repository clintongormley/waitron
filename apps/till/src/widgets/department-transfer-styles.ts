import { headingBackStyles } from "@waitron/ui/src/components/dialog-heading-back.js";
import { tablePartyActionStyles } from "./table-party-actions.js";
import { css } from "lit";

export const departmentTransferStyles = css`
  ${headingBackStyles}
  ${tablePartyActionStyles}
  .bill-menu:not([modal]) :is(.form-message, .empty-read-message, .first-read-notice) {
    padding-inline: var(--wt-menu-row-padding-start)
      var(--wt-menu-row-padding-end, var(--wt-space-4));
  }
  .bill-menu:not([modal]) .form-message {
    padding-inline-start: calc(
      var(--wt-menu-row-padding-start) + var(--wt-font-size-xl) + var(--wt-menu-row-leading-gap)
    );
  }
  .bill-menu[modal] {
    --wt-menu-row-padding-start: 0px;
  }
  .bill-menu:not([modal]) [slot="heading"] {
    flex: 1;
    min-inline-size: 0;
    margin-block: var(--wt-space-2) var(--wt-space-3);
    padding-inline: var(--wt-menu-row-padding-start) var(--wt-space-3);
  }
  [slot="heading"] {
    display: flex;
    align-items: center;
    overflow-wrap: anywhere;
  }
  h2 {
    margin: 0;
    font-size: var(--wt-font-size-lg);
  }
  h2[slot="heading"] {
    align-self: center;
  }
  small {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  :host {
    display: block;
  }
  .notices {
    padding: var(--wt-space-3) var(--wt-space-4);
    border-bottom: 1px solid var(--wt-color-border);
  }
  ul {
    list-style: none;
    padding: 0;
    margin: 0;
  }
  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-3);
    padding: var(--wt-space-3) 0;
  }
  li:has(> wt-answer-row) {
    display: block;
    padding: 0;
    --wt-menu-row-padding-start: 0px;
  }
  wt-disclosure li {
    align-items: flex-start;
    padding-block: var(--wt-space-2);
  }
  wt-disclosure li + li {
    border-top: 1px solid var(--wt-color-border);
  }
  wt-disclosure :is(time, .description > div) {
    color: var(--wt-color-text-muted);
  }
  .description {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  h3 {
    font-size: var(--wt-font-size-md);
    margin: var(--wt-space-4) 0 var(--wt-space-2);
  }
  wt-step-sheet:not(.bill-menu) > div[slot="heading"] {
    margin-block: var(--wt-space-2) var(--wt-space-3);
  }
  [data-current-lines] :is(p, [data-station]) {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    overflow-wrap: anywhere;
  }
  [data-current-lines] li > div:last-child {
    max-inline-size: 55%;
    text-align: end;
    overflow-wrap: anywhere;
  }
  [data-current-tab],
  [data-listed-order] {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-normal);
    margin: calc(var(--wt-space-1) / 2) 0 0;
  }
  section > wt-disclosure {
    display: block;
    margin-block: calc(-1 * var(--wt-space-4)) var(--wt-space-4);
    margin-inline: calc(-1 * var(--wt-space-4));
  }
  wt-step-sheet > h3 {
    margin: var(--wt-space-4) 0 0;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    text-transform: uppercase;
    letter-spacing: var(--wt-letter-spacing-caps);
  }
  wt-step-sheet > h2 + h3 {
    margin-top: var(--wt-space-1);
  }
  wt-step-sheet > wt-disclosure {
    margin: var(--wt-space-4) calc(-1 * var(--wt-space-4)) 0;
  }
  wt-step-sheet li:last-child > wt-answer-row {
    --wt-field-line-width: 0px;
  }
  [role="status"] > wt-placeholder {
    block-size: var(--wt-tap-min);
    margin-block-end: var(--wt-space-2);
  }
  p {
    margin: var(--wt-space-2) 0;
  }
  section > [role="status"] {
    margin-block-end: var(--wt-space-3);
  }
  section > .first-read-notice {
    margin-block-start: var(--wt-space-4);
  }
  .fields {
    display: grid;
    gap: var(--wt-space-3);
  }
`;
