import { guestApprovalStyles } from "./widgets/guest-approval.js";
import { css, unsafeCSS } from "lit";
import { baseStyles, choicesBesideClose } from "@waitron/ui";
import { dangerPanelStyles } from "@waitron/ui/src/danger-panel.js";
import { PHONE_WIDTH } from "./widgets/chooser-styles.js";
import {
  floatingPanelShadow,
  serverConnectionNoticeStyles,
} from "./widgets/server-connection-notice.js";
import { tillAppLayoutStyles } from "./till-app-layout-styles.js";
import { finishOverpaidStyles } from "./widgets/finish-overpaid-sheet.js";
import { bookingPickerStyles } from "./widgets/booking-picker.js";
import { firstReadNoticeStyles } from "./widgets/first-read-notice.js";
import { floorShellStyles } from "./widgets/floor-bar-styles.js";
import { refusalBoxStyles, refusalPartStyles } from "./widgets/refusal-box.js";

const COUNTER_PANEL =
  'wt-banner[data-server-notice][variant="panel"]:has(~ till-shell > till-counter-screen[data-counter-floor])';

/** The till app's own styles, after the shared notice and base styles it lists first. */
export const tillAppStyles = css`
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

  ${refusalPartStyles}

  /* Over the header rather than in the page's flow: it stays until dismissed, and must not move
     the pay buttons. */
  .equipment-toast {
    position: fixed;
    inset-inline: var(--wt-space-3);
    top: calc(var(--wt-space-3) + env(safe-area-inset-top));
    z-index: 10;
  }

  [data-transfer-confirmation] {
    position: fixed;
    left: calc(var(--till-foot-left, 0px) + var(--wt-space-3));
    width: calc(var(--till-foot-width, 100%) - 2 * var(--wt-space-3));
    bottom: var(
      --till-foot-above,
      calc(
        var(--wt-space-2) + var(--wt-till-page-bottom, 0px) +
          max(
            var(--order-bar-reach, 0px),
            var(--wt-order-dock-height, 0px),
            env(safe-area-inset-bottom)
          )
      )
    );
    z-index: 10;
  }

  [data-kitchen-pin-toast] {
    position: fixed;
    inset-inline: var(--wt-space-3);
    bottom: calc(var(--wt-tap-min) + 2 * var(--wt-space-3) + env(safe-area-inset-bottom));
    z-index: 10;
  }

  .refresh-message {
    margin: 0;
  }

  ${dangerPanelStyles(".refresh-notice[data-active]")}

  .refresh-notice[data-active] {
    margin: 0 0 var(--wt-space-3);
  }

  /* On phones, line up the notices with the screen’s inset controls. */
  @media ${unsafeCSS(PHONE_WIDTH)} {
    .zone-recovery-actions.page-notice {
      margin: var(--wt-space-3);
    }

    .refresh-notice[data-active],
    wt-banner[data-server-notice]:has(~ till-shell) {
      margin-inline: calc(var(--wt-space-3) - var(--wt-page-padding, 0px));
    }

    /* Only the panel first on the page moves down, to 10 from its top. */
    :is(.refresh-notice[data-active], wt-banner[data-server-notice]:has(~ till-shell)):not(
      :is(.error, .refresh-notice[data-active], wt-banner[data-server-notice]) ~ *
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

  ${unsafeCSS(COUNTER_PANEL)} {
    margin-inline: calc(var(--wt-space-3) - var(--wt-page-padding, 0px));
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

  .page-notice ~ till-shell {
    --room-title-rise: 0px;
  }
  /* A shell that rises by the page's padding (shell-edge.ts: under a table order, a drill screen
     with its own top bar, or the Counter's live ticket) takes that padding back from below the last
     page notice above it, which leaves --till-notice-room (--wt-space-3 unless the notice sets it)
     plus the padding there. */
  .page-notice:not(:has(~ .page-notice)):has(
      ~ :is(
        till-shell[data-order-edge]:not([data-order-edge="counter"]),
        till-shell[data-counter-rises]
      )
    ) {
    margin-block-end: calc(
      var(--till-notice-room, var(--wt-space-3)) + var(--wt-page-padding, 0px)
    );
  }
`;

/** Every style sheet the till app's own shadow root adopts, in order. */
export const tillAppSheets = [
  guestApprovalStyles,
  serverConnectionNoticeStyles,
  bookingPickerStyles,
  firstReadNoticeStyles,
  floorShellStyles,
  ...refusalBoxStyles,
  baseStyles,
  css`
    till-ticket-view > .page-notice .form-message {
      text-wrap: wrap;
    }

    [data-move-station-sheet] > .form-message {
      padding-inline: var(--wt-menu-row-padding-start);
      margin-block-end: 0;
    }
  `,
  tillAppStyles,
  choicesBesideClose("wt-button[data-merge-cancel]"),
];
