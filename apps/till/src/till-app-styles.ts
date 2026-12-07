import { css, unsafeCSS } from "lit";
import { dangerPanelStyles } from "@waitron/ui/src/danger-panel.js";
import { PHONE_WIDTH } from "./widgets/chooser-styles.js";
import { floatingPanelShadow } from "./widgets/server-connection-notice.js";
import { tillAppLayoutStyles } from "./till-app-layout-styles.js";
import { finishOverpaidStyles } from "./widgets/finish-overpaid-sheet.js";
import { COUNTER_LIST_WIDTH } from "./screens/till-counter-floor.js";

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

  /* On the Counter's list view the box-level panel takes New order's place, as wide as the button
     it replaces, its shadow over the lists. */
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

  /* The shell whose box reaches the window's edges (an open order or a drill screen with its own
     top bar) rises by the page's padding (shell-edge.ts), so the last notice above it leaves that
     much more room below itself. */
  :is(.error, .refresh-notice[data-active]):not(:has(~ .error, ~ .refresh-notice[data-active])):has(
      ~ till-shell[data-order-edge]:not([data-order-edge="counter"])
    ) {
    margin-block-end: calc(var(--wt-space-3) + var(--wt-page-padding, 0px));
  }

  /* The shell whose box reaches the window's edges (an open order or a drill screen with its own
     top bar) rises by the page's padding (shell-edge.ts), so the strip leaves that much room below
     itself; first on the page, it moves into the padding above instead. */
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
