import { css } from "lit";
import { screenMenuIconStyles } from "../widgets/screen-menu-icon.js";
import { floatingServerNotice } from "../widgets/server-connection-notice.js";
import { tillLockPhoneStyles } from "./till-lock-phone-styles.js";

export const tillLockScreenStyles = css`
  :host {
    display: flex;
    flex-direction: column;
    --pin-key-row-at-layout-height: var(--wt-till-keypad-row-height);
  }

  /* Cap the login form and centre it — a wide till never stretches the roster or pad edge to edge. */
  .screen {
    inline-size: 100%;
    max-width: var(--wt-till-form-column-width);
    margin-inline: auto;
  }

  ${tillLockPhoneStyles}

  .pin-screen,
  .chooser-screen {
    display: flex;
    flex: 1;
    flex-direction: column;
  }

  /* A live notice scrolls within its own space so it cannot move keys under a finger. */
  .pin-notices {
    flex: 1;
    min-block-size: var(--wt-tap-min);
    overflow: auto;
    contain: size;
  }

  /* A refusal line's room: its height with margins, less the gap above the buttons it replaces.
     What is above gives up exactly this much, so the buttons neither drop nor rise until that
     content reaches its floor. */
  .pin-screen {
    --wt-till-keypad-clear-font-size: var(--wt-font-size-md);
    --pin-refusal-room: max(
      0px,
      calc(
        var(--pin-refusal-line, 0px) - max(
            0px,
            calc(var(--wt-space-3) - var(--pin-space-reduction, 0px))
          )
      )
    );
  }

  .pin-screen:has(> .form-message) .pin-notices:not([role]) {
    min-block-size: max(0px, calc(var(--wt-tap-min) - var(--pin-refusal-room)));
  }

  /* A notice gives up room only once the keys are at their floor, and keeps its first line. */
  .pin-screen:has(> .form-message) .pin-notices[role] {
    flex-basis: var(--wt-tap-min);
    min-block-size: max(
      calc(1lh + var(--wt-space-2)),
      calc(
        var(--wt-tap-min) - max(0px, calc(var(--pin-refusal-room) - var(--pin-keys-can-give, 0px)))
      )
    );
  }

  ${floatingServerNotice("wt-banner[data-server-notice]")}

  /* Under Choose your name the panel overlaps only the card's top edge, whatever its words wrap
     to, and the card's grey shapes start below it. */
  .names-bar + wt-banner[data-server-notice] {
    block-size: auto;
    margin-block-end: calc(-1 * var(--wt-space-5));
  }

  .names-bar + wt-banner[data-server-notice] + .first-content-read .read-list-shapes {
    padding-block-start: calc(var(--wt-space-4) + var(--wt-space-5));
  }

  .switch-place {
    margin-block-start: auto;
    padding-block-start: var(--wt-space-6);
  }

  .pin-notices > :first-child {
    margin-block-start: 0;
  }

  .pin-notices:focus-visible {
    outline-offset: calc(-2 * var(--wt-focus-offset));
  }

  .logo-place {
    display: flex;
    justify-content: center;
    margin-block-end: max(0px, calc(var(--wt-space-4) - var(--pin-space-reduction, 0px)));
  }

  .logo-place:has(> wt-venue-logo[failed]) {
    margin-block-end: 0;
  }

  .powered-by {
    margin-block-start: var(--wt-space-4);
  }

  .heading {
    margin: 0 0 var(--wt-space-4);
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
  }

  .status {
    margin: 0;
    color: var(--wt-color-text-muted);
  }

  .kitchen-pin .pin-heading {
    font-size: var(--wt-font-size-kitchen-dish);
  }
  .kitchen-pin .pin-dots {
    margin-block-end: var(--wt-space-6);
  }
  .kitchen-pin .pin-notices:not([role]) {
    display: none;
  }
  .pin-screen .pin-heading {
    overflow-wrap: anywhere;
    text-align: center;
    margin-block-end: max(0px, calc(var(--wt-space-3) - var(--pin-space-reduction, 0px)));
  }

  .pin-screen .pin-line {
    flex: none;
    padding-block: 0 var(--wt-field-line-width);
    min-block-size: calc(1lh + var(--wt-field-line-width));
    margin-block-end: calc(
      max(0px, var(--wt-space-1) - var(--wt-till-page-bottom, 0px)) - var(--wt-field-line-width)
    );
  }

  /* The delivery failure can wrap while the countdown fits on one line. */
  .pin-screen .pin-line:has(+ .email-code) {
    min-block-size: calc(2lh + var(--wt-field-line-width));
  }

  .pin-screen:has(.email-code) .recovery-back {
    margin-block-end: var(--wt-space-1);
  }

  .pin-screen .pin-dots:has(+ .pin-notices) {
    padding-block: 0;
    margin-block-start: max(0px, calc(var(--wt-space-2) - var(--pin-space-reduction, 0px)));
    min-block-size: var(--wt-font-size-md);
  }

  /* The line's own margin is the space above the buttons. */
  .form-message + .actions {
    margin-block-start: 0;
  }

  .clock {
    margin-top: var(--wt-space-4);
  }

  wt-stop-screen > wt-banner {
    text-wrap: balance;
  }

  .box-check {
    display: grid;
    grid-template-columns: minmax(0, max-content) auto;
    align-items: center;
    gap: var(--wt-space-2);
    max-inline-size: 100%;
    margin-block-start: var(--wt-space-4);
    font-variant-numeric: tabular-nums;
    text-align: end;
  }

  .box-check > span,
  .box-check::before {
    grid-area: 1 / 1;
  }

  .box-check::before {
    /* The retry tops out at 30 seconds. Reserve two digits so the button stays in place. */
    content: attr(data-width-text);
    visibility: hidden;
  }

  .box-check wt-icon-button {
    grid-area: 1 / 2;
    color: inherit;
  }

  .box-check wt-icon-button::part(button) {
    --wt-font-size-md: var(--wt-font-size-xl);
    border-radius: var(--wt-radius-full);
    border-color: currentColor;
    background: transparent;
    color: inherit;
  }

  .box-check wt-icon-button::part(button):focus-visible {
    outline-color: currentColor;
  }

  till-main-server-strip .servers {
    width: 100%;
    max-width: var(--wt-till-form-column-width);
    margin: 0;
  }

  /* The strip's own panel-button rules cannot reach this slotted button; these match them. */
  till-main-server-strip .servers wt-button {
    width: 100%;
    margin-left: 0;
  }

  till-main-server-strip wt-button::part(button) {
    background: var(--wt-color-on-danger);
    color: var(--wt-color-danger);
    border-color: var(--wt-color-on-danger);
  }

  till-main-server-strip wt-button::part(button):hover:not(:disabled) {
    border-color: var(--wt-color-danger);
  }

  .roster {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(var(--wt-till-roster-card-min-width), 1fr));
    gap: var(--wt-space-2);
  }

  .chooser-screen .roster {
    grid-auto-rows: minmax(var(--wt-till-keypad-row-height), auto);
  }

  ${screenMenuIconStyles}

  [data-mode] {
    align-self: flex-end;
  }

  .names-bar {
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    margin-block-end: var(--wt-space-3);
  }

  .names-bar .heading {
    flex: 1;
    margin: 0;
    overflow-wrap: anywhere;
  }

  [data-paired-till] .names-bar::before {
    content: "";
    flex: 0 0 var(--wt-tap-min);
  }

  .names-bar wt-row-actions::part(trigger) {
    background: var(--wt-color-surface);
    border: var(--wt-field-line-width) solid var(--wt-color-border);
  }

  .roster.names {
    display: block;
    background: var(--wt-color-surface);
    border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
    --wt-menu-row-label-size: var(--wt-font-size-md);
    --wt-menu-row-height: calc(var(--wt-tap-min) + var(--wt-space-1));
    --wt-menu-row-padding-start: var(--wt-space-4);
    margin-inline: calc(-1 * var(--wt-space-4));
    overflow-wrap: anywhere;
  }

  .status.error {
    margin: 0 0 var(--wt-space-3);
    padding: var(--wt-space-2) var(--wt-space-3);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-danger);
    color: var(--wt-color-on-danger);
    font-weight: var(--wt-font-weight-bold);
  }
`;
