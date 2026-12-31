import { dotPartStyles } from "@waitron/ui/src/dot-parts.js";
import { css, unsafeCSS } from "lit";
import { fieldFeedbackStyles, refundStepStyles, wayLinesStyles } from "@waitron/ui";
import { emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { compactPadWidth } from "./numeric-pad.js";
import { choiceStackStyles } from "./choice-styles.js";
import { helpAnchorStyles } from "./help-badge.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import { refundResultStyles } from "./give-back-result.js";

export { typedAmountEntryStyles } from "./till-amount-entry.js";

/** The Give money back window's look, shared by its steps and the under-way view. */
export const giveBackStyles = css`
  ${fieldFeedbackStyles}

  wt-dialog[data-approval-covered] {
    --wt-dialog-scrim: transparent;
  }

  .body {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-4);
  }
  p {
    overflow-wrap: anywhere;
    margin: 0;
  }
  fieldset {
    margin: 0;
    padding: 0;
    border: none;
    min-width: 0;
  }
  .muted,
  .reason {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .terminal-confirmation {
    display: grid;
  }
  ${refundStepStyles}
  :where(div).choice {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-1);
  }

  wt-choice-tile:where([data-choice]) {
    display: block;
    margin-block-end: var(--wt-space-2);
  }

  wt-choice-tile[data-choice]:last-child {
    margin-block-end: 0;
  }

  wt-choice-tile:where([data-choice])::part(button) {
    padding-block: var(--wt-space-2);
  }

  wt-choice-tile:has(.refund-part)::part(button) {
    display: grid;
  }
  .refund-part,
  [data-held-tip] {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-2);
    font-size: var(--wt-font-size-md);
    color: var(--wt-color-text-muted);
  }
  .refund-part b {
    font-weight: var(--wt-font-weight-bold);
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-lg);
  }
  [data-held-tip] {
    margin-inline: calc(var(--wt-space-4) - var(--wt-field-line-width));
  }

  ${wayLinesStyles}
  ${refundResultStyles}
  ${dotPartStyles}
`;

export const giveBackDialogStyles = css`
  ${giveBackStyles}

  .waiting-refund {
    display: grid;
    gap: var(--wt-space-2);
    text-align: start;
  }
  [data-waiting-refund] {
    margin: 0;
    display: flex;
    justify-content: space-between;
    gap: var(--wt-space-2);
    font-weight: var(--wt-font-weight-bold);
    color: var(--wt-color-warning);
  }
  [data-waiting-refund] dd {
    margin: 0;
    white-space: nowrap;
  }

  /* Why, its box, the amount, its keypad and the limit: one column as wide as the compact keypad. */
  .amount-column {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-4);
    inline-size: 100%;
    max-inline-size: ${compactPadWidth};
    margin-inline: auto;
  }

  wt-top-bar[data-wrap-back]::part(back-label) {
    overflow-wrap: break-word;
    text-wrap: wrap;
  }

  .body {
    max-inline-size: var(--wt-dialog-max-width);
    margin-inline: auto;
    padding: var(--wt-space-4);
    --wt-form-actions-surface: var(--wt-color-bg);
  }

  wt-foot-button-bar {
    --wt-form-actions-surface: transparent;
    --wt-foot-content-max-width: calc(var(--wt-dialog-max-width) - 2 * var(--wt-space-4));
  }

  wt-dialog[data-approval-covered] wt-foot-button-bar {
    --wt-foot-content-max-width: calc(var(--wt-till-chooser-dialog-width) - 2 * var(--wt-space-4));
  }

  :is([data-what-for], legend) {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-normal);
  }

  fieldset[aria-invalid="true"] > legend {
    color: var(--wt-color-danger);
  }
  legend:has([data-which]) {
    font-size: var(--wt-font-size-sm);
  }

  [data-how] + wt-switch {
    margin-block-start: calc(-1 * var(--wt-space-2));
  }

  [data-how] + wt-switch::part(label) {
    margin-inline-start: calc(-1 * var(--wt-space-2));
  }

  [data-find-bill] {
    --wt-action-border-color: var(--wt-color-border);
  }

  .lines > wt-dish-pick-row::part(portion) {
    box-sizing: content-box;
    min-block-size: var(--wt-tap-min);
  }

  .lines > wt-dish-pick-row:not(:last-child)::part(portion) {
    margin-block-end: var(--wt-space-1);
  }

  wt-stepper::part(stepper) {
    border-color: var(--wt-color-text-muted);
  }

  @media (width <= 480px) {
    .body {
      max-inline-size: none;
    }

    wt-foot-button-bar {
      --wt-foot-padding-inline: var(--wt-space-4);
    }

    wt-dish-pick-row::part(portion) {
      padding-inline-start: calc(var(--wt-space-3) + var(--wt-space-1) / 2);
    }
  }

  @media ${unsafeCSS(LANDSCAPE_PHONE)} {
    wt-foot-button-bar[layout="row"] {
      --wt-foot-padding-bottom: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
    }

    wt-foot-button-bar[layout="row"] wt-button {
      flex: 1 1 0;
    }
  }

  ${helpAnchorStyles}
  ${choiceStackStyles}
  ${emptyReadMessageStyles}
  ${firstReadNoticeStyles}
`;
