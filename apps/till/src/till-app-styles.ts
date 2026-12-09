import { css, unsafeCSS } from "lit";
import { baseStyles } from "@waitron/ui";
import { dangerPanelStyles } from "@waitron/ui/src/danger-panel.js";
import { PHONE_WIDTH, POS_WIDE } from "./widgets/chooser-styles.js";
import {
  floatingPanelShadow,
  serverConnectionNoticeStyles,
} from "./widgets/server-connection-notice.js";
import { tillAppLayoutStyles } from "./till-app-layout-styles.js";
import { finishOverpaidStyles } from "./widgets/finish-overpaid-sheet.js";
import { COUNTER_LIST_WIDTH } from "./screens/till-counter-floor.js";
import { firstReadNoticeStyles } from "./widgets/first-read-notice.js";
import { floorToastStyles } from "./widgets/floor-bar-styles.js";

const COUNTER_PANEL =
  'wt-banner[data-server-notice][variant="panel"]:has(~ till-shell > till-counter-screen[data-counter-floor])';

/** The till app's own styles, after the shared notice and base styles it lists first. */
export const tillAppStyles = css`
  .finish-refund-list {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-3);
  }

  ${finishOverpaidStyles}
  ${tillAppLayoutStyles}

  [data-device-zones-empty] {
    padding-inline: max(0px, calc(var(--wt-space-4) - var(--wt-page-padding, 0px)));
  }

  .zone-recovery-actions,
  .device-settings-options {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }

  .zone-recovery-actions wt-button::part(button) {
    min-block-size: calc(var(--wt-tap-min) + var(--wt-space-1));
  }

  .error {
    margin: 0 0 var(--wt-space-3);
    padding: var(--wt-space-3);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-danger);
    color: var(--wt-color-on-danger);
    font-weight: var(--wt-font-weight-bold);
    text-align: center;
  }

  .error-part {
    display: block;
  }

  /* Over the header rather than in the page's flow: it stays until dismissed, and must not move
     the pay buttons. */
  .equipment-toast {
    position: fixed;
    inset-inline: var(--wt-space-3);
    top: calc(var(--wt-space-3) + env(safe-area-inset-top));
    z-index: 10;
  }

  .error-action {
    display: block;
    margin-top: var(--wt-space-2);
  }

  .error-part + .error-part {
    margin-top: var(--wt-space-2);
    padding-top: var(--wt-space-2);
    border-top: 1px solid var(--wt-color-on-danger);
  }

  .refresh-message {
    margin: 0;
  }

  ${dangerPanelStyles(".refresh-notice[data-active]")}

  .refresh-notice[data-active] {
    margin: 0 0 var(--wt-space-3);
  }

  /* On a phone the Counter runs to the screen's edges and insets its New order button. */
  @media ${unsafeCSS(PHONE_WIDTH)} {
    .refresh-notice[data-active],
    wt-banner[data-server-notice]:has(~ till-shell) {
      margin-inline: calc(var(--wt-space-3) - var(--wt-page-padding, 0px));
    }

    /* Only the panel first on the page moves down, to 10 from its top. */
    :is(.refresh-notice[data-active], wt-banner[data-server-notice]:has(~ till-shell)):not(
      :is(.mode-indicator, .error, .refresh-notice[data-active], wt-banner[data-server-notice]) ~ *
    ) {
      margin-block-start: calc(
        var(--wt-space-2) + var(--wt-space-1) / 2 - var(--wt-page-padding, 0px)
      );
    }
  }

  ${unsafeCSS(COUNTER_PANEL)} {
    position: relative;
    z-index: 1;
  }

  ${floatingPanelShadow(COUNTER_PANEL)}

  @media not ${unsafeCSS(PHONE_WIDTH)} {
    ${unsafeCSS(COUNTER_PANEL)} {
      inline-size: 100%;
      max-inline-size: calc(${COUNTER_LIST_WIDTH} - 2 * var(--wt-space-3));
      margin-inline: auto;
    }
  }

  @media ${unsafeCSS(POS_WIDE)} {
    ${unsafeCSS(COUNTER_PANEL)} {
      max-inline-size: calc(100% - 2 * var(--wt-space-3));
    }
  }

  .app:has(
      > wt-banner[data-server-notice][variant="panel"]
        ~ till-shell
        > till-counter-screen[data-counter-floor]
    )
    > till-shell {
    --wt-counter-new-order-display: none;
  }

  .refresh-countdown {
    margin: 0;
  }

  /* A shell that rises by the page's padding (shell-edge.ts: under a table order, a drill screen
     with its own top bar, or the Counter's live ticket) takes that padding back from below the last
     page notice above it, which leaves --till-notice-room (--wt-space-3 unless the notice sets it)
     plus the padding there; not when the mode strip comes after that notice. */
  .page-notice:not(:has(~ :is(.page-notice, .mode-indicator))):has(
      ~ :is(
        till-shell[data-order-edge]:not([data-order-edge="counter"]),
        till-shell[data-counter-rises]
      )
    ) {
    margin-block-end: calc(
      var(--till-notice-room, var(--wt-space-3)) + var(--wt-page-padding, 0px)
    );
  }

  /* The strip leaves the page's padding below itself, which a rising shell (as above) takes back to
     meet it; first on the page, it moves into the padding above instead. */
  .mode-indicator {
    margin: 0 calc(-1 * var(--wt-page-padding, 0px)) var(--wt-page-padding, 0px);
    padding: var(--wt-space-1) var(--wt-space-3);
    border-bottom: 1px solid var(--wt-color-border);
    background: var(--wt-color-surface-raised);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
    text-align: center;
  }

  .mode-indicator:first-child {
    margin-block-start: calc(-1 * var(--wt-page-padding, 0px));
  }

  .edit-dead-ends-actions {
    display: flex;
    justify-content: space-between;
    gap: var(--wt-space-3);
    inline-size: 100%;
  }
`;

/** Every style sheet the till app's own shadow root adopts, in order. */
export const tillAppSheets = [
  serverConnectionNoticeStyles,
  firstReadNoticeStyles,
  floorToastStyles,
  baseStyles,
  tillAppStyles,
];
