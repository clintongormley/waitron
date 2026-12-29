import { css, unsafeCSS } from "lit";
import { menuSheetSectionHeadingStyles } from "@waitron/ui";
import { orderColumnWidth } from "../screens/order-column-styles.js";
import { floorZonePagingStyles } from "../screens/floor-zone-paging.js";
import { LANDSCAPE_PHONE, PHONE_WIDTH, POS_WIDE } from "./chooser-styles.js";
import { floorMenuLayerStyles } from "./floor-menu-layers.js";
import { screenMenuIconStyles } from "./screen-menu-icon.js";

export const floorTitleStyles = css`
  padding-inline: calc(5 * var(--wt-space-1));
  background: var(--wt-color-surface);
  margin: 0;
  display: flex;
  align-items: center;
  min-height: calc(15 * var(--wt-space-1));
  font-size: var(--wt-font-size-lg);
  font-weight: var(--wt-font-weight-bold);
  border-bottom: 1px solid var(--wt-color-border);
`;

export const floorZoneMarkStyles = css`
  [data-mark="ready"] {
    --floor-mark-color: var(--wt-color-success);
    --floor-mark-text: var(--wt-color-on-success);
  }
  [data-mark="forgotten"] {
    --floor-mark-color: var(--wt-color-danger);
    --floor-mark-text: var(--wt-color-on-danger);
  }
  [data-mark="bill"] {
    --floor-mark-color: var(--wt-color-table-bill);
    --floor-mark-text: var(--wt-color-on-table-bill);
  }
  :is(
    [data-mark="overdue"],
    [data-mark="unavailable"],
    [data-mark="fire"],
    [data-mark="calling"],
    [data-mark="allergy"],
    [data-mark="sat_down"],
    [data-mark="phone-order"],
    [data-mark="table-warning"],
    [data-mark="to-correct"]
  ) {
    --floor-mark-color: var(--wt-color-warning);
    --floor-mark-text: var(--wt-color-on-warning);
  }
  [data-mark="waiting"] {
    --floor-mark-color: var(--wt-color-text-muted);
    --floor-mark-text: var(--wt-color-surface);
  }
  :is([data-mark="not-sent"], [data-mark="delivery"]) {
    --floor-mark-color: var(--wt-color-table-seated);
    --floor-mark-text: var(--wt-color-on-table-seated);
  }
  [data-mark-warning] {
    --floor-mark-outline: var(--wt-field-line-width) solid var(--wt-color-warning);
  }
  :is([data-mark="clearing"], [data-mark="moving"]) {
    --floor-mark-outline: var(--wt-field-line-width) dashed var(--wt-color-warning);
  }
  .floor-zone-badge,
  .floor-zone-mark {
    margin-inline-start: auto;
  }
  .floor-zone-mark {
    padding: calc(var(--wt-space-1) / 2) var(--wt-space-2);
    border-radius: var(--wt-radius-full);
    background: var(--floor-mark-color, var(--wt-color-field-fill));
    color: var(--floor-mark-text, var(--wt-color-text));
    outline: var(--floor-mark-outline, none);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
  }
  .floor-zone-mark[data-mark="clearing"] {
    background: transparent;
    color: var(--wt-color-warning);
  }
`;

const wideOrder = "till-shell:has(> :is(till-table-order-screen, till-counter-screen)[wide])";

export const floorShellStyles = css`
  :host {
    --wt-floor-controls-height: 0px;
    --wt-order-dock-height: 0px;
    --order-bar-end: var(--wt-page-padding, 0px);
    --order-bar-reach: calc(var(--wt-floor-controls-height) + var(--order-bar-end));
  }
  @media (orientation: landscape) {
    :host {
      --order-bar-end: min(var(--wt-page-padding, 0px), var(--wt-space-2));
    }
  }
  ${orderColumnWidth(wideOrder)}
  ${unsafeCSS(wideOrder)} {
    --wide-order-overflow: visible;
    --wide-order-extension: var(--order-bar-reach);
  }
  ${unsafeCSS(wideOrder)}::part(order-controls) {
    align-self: flex-end;
    inline-size: var(--order-column-width);
    margin-inline-end: calc(-1 * var(--wt-page-padding, 0px));
    --order-bar-bleed: 0px;
  }
  till-shell:has(> till-floor-screen[data-floor-job-list]) {
    --wt-floor-job-list-margin: calc(-1 * var(--wt-page-padding, 0px));
  }
`;

export const floorScreenLayoutStyles = css`
  .screen {
    --floor-map-radius: var(--wt-radius-md);
  }
  wt-floor-map,
  :is(.map, [data-all-zones-paging]) [data-transfer-job] {
    border-radius: var(--floor-map-radius);
    outline: 1px solid var(--wt-color-border);
    outline-offset: -1px;
  }
  wt-floor-map::part(name),
  wt-floor-map::part(name-probe) {
    --wt-floor-table-weight: 700;
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-floor-table-weight);
  }
  @media not all and ${unsafeCSS(PHONE_WIDTH)} {
    wt-floor-map::part(name) {
      text-wrap: wrap;
    }
  }
  .screen[data-floor-footer] {
    position: relative;
    padding: 0 max(var(--wt-space-3), env(safe-area-inset-right)) var(--wt-space-1)
      max(var(--wt-space-3), env(safe-area-inset-left));
  }
  .screen[data-floor-footer] .zone-toolbar,
  .screen[data-floor-footer] .actions {
    display: contents;
  }
  .screen[data-floor-footer] .actions > wt-help-tooltip {
    inset-block-start: var(--wt-space-2);
    inset-inline-end: var(--wt-space-2);
    z-index: 1;
  }
  :is(.map, [data-all-zones-paging]) > .transfer-jobs {
    display: grid;
    gap: var(--wt-space-3);
  }
  .screen[data-floor-footer] .map > .transfer-jobs {
    padding-block-start: var(--wt-space-1);
  }
  .screen[data-floor-footer] {
    --floor-map-radius: calc((var(--wt-radius-md) + var(--wt-radius-lg)) / 2);
  }
  wt-floor-map {
    --wt-floor-job-size: var(--wt-font-size-sm);
    --wt-floor-map-name-wrap: wrap;
  }
`;

export const floorBarStyles = css`
  .region:has(+ [part="order-controls"]) > :is(.body:not([inert]), .drill:not([hidden])) {
    overflow: var(--wide-order-overflow, auto);
    --order-bar-height: var(--wide-order-extension, 0px);
  }
  ${floorZonePagingStyles}
  ${floorMenuLayerStyles}
  @media ${unsafeCSS(POS_WIDE)} and ${unsafeCSS(LANDSCAPE_PHONE)} {
    .shell:has(> [data-wide-floor-controls]) > .region {
      margin-inline: calc(-1 * var(--wt-page-padding, 0px));
    }
  }
  .shell:has(> [data-tables-controls]) > slot[name="notices"]::slotted(till-notice-strip) {
    --strip-rise: var(--room-title-rise, var(--wt-page-padding, 0px));
    margin-block: calc(-1 * var(--strip-rise)) var(--strip-rise);
  }
  @media not all and ${unsafeCSS(LANDSCAPE_PHONE)} {
    .shell:has(> [data-room-title]) > slot[name="notices"]::slotted(till-notice-strip) {
      --strip-rise: 0px;
    }
    .shell:has(> [data-room-title]) {
      margin-block-start: calc(-1 * var(--room-title-rise, var(--wt-page-padding, 0px)));
    }
    .shell:has(> [data-room-title]) > .region {
      margin-inline: calc(-1 * var(--wt-page-padding, 0px));
    }
  }
  .floor-controls {
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    flex: none;
  }
  .floor-bar {
    --floor-control-size: calc(var(--wt-tap-min) + var(--wt-space-1));
    --wt-row-actions-sheet-inline-inset: var(--wt-page-padding, 0px);
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-auto-columns: auto;
    grid-auto-flow: column;
    gap: var(--wt-space-2);
    padding: var(--wt-space-2) max(var(--wt-space-3), env(safe-area-inset-right))
      max(var(--wt-space-2), env(safe-area-inset-bottom))
      max(var(--wt-space-3), env(safe-area-inset-left));
    background: var(--wt-color-surface);
    border-block-start: 1px solid var(--wt-color-border);
  }
  @media ${unsafeCSS(POS_WIDE)} {
    .floor-bar {
      padding-left: max(var(--wt-space-4), env(safe-area-inset-left));
    }
  }
  .floor-bar::after {
    content: "";
    position: absolute;
    background: inherit;
    pointer-events: none;
  }
  @media (orientation: portrait) {
    :host(:not([data-order-edge="body"])) .region:has(~ .floor-controls:not([data-drill-controls])),
    .floor-controls {
      margin-inline: calc(-1 * var(--wt-page-padding, 0px));
    }
    .floor-bar {
      --wt-row-actions-sheet-inline-inset: 0px;
    }
    .floor-bar::after {
      inset: 100% 0 auto;
      block-size: var(--wt-page-padding, 0px);
    }
  }
  @media (orientation: landscape) {
    .shell > .region {
      margin-inline: var(--wt-floor-job-list-margin, 0px);
    }
    .floor-controls {
      margin-block-end: calc(-1 * max(0px, var(--wt-page-padding, 0px) - var(--wt-space-2)));
    }
    .floor-bar {
      isolation: isolate;
    }
    .floor-bar::after {
      inset: calc(-1 * var(--wt-field-line-width))
        var(--order-bar-bleed, calc(-1 * var(--wt-page-padding, 0px)))
        calc(-1 * min(var(--wt-page-padding, 0px), var(--wt-space-2)));
      z-index: -1;
      border-block-start: inherit;
    }
  }
  /* The inset keeps a panel to the page's padding; the frost still covers the window. */
  .floor-bar wt-row-actions::part(popup)::before {
    inset-inline: 0;
  }
  .floor-bar wt-row-actions:not([data-sheet-panel])::part(popup) {
    /* A shortened bar takes the inset out of the popup itself so its veil ends above the controls. */
    inset-block-end: calc(var(--wt-row-actions-bottom) + var(--wt-till-page-bottom, 0px));
    padding-block-end: max(0px, calc(var(--wt-keyboard-inset) - var(--wt-till-page-bottom, 0px)));
    box-shadow: none;
  }
  .floor-menu[data-more-above] {
    --fade-top: var(--wt-space-5);
  }
  .floor-menu[data-more-below] {
    --fade-bottom: var(--wt-space-5);
  }
  .floor-menu[data-sheet-panel]:is([data-more-above], [data-more-below])::part(rows) {
    mask-image: linear-gradient(
      to bottom,
      transparent,
      var(--wt-color-bg) var(--fade-top, 0px),
      var(--wt-color-bg) calc(100% - var(--fade-bottom, 0px)),
      transparent
    );
    scroll-padding-block: var(--fade-top, 0px) var(--fade-bottom, 0px);
  }
  @media (max-height: 680px) {
    .floor-bar .floor-menu[data-sheet-panel]::part(rows) {
      padding-block-start: var(--wt-space-2);
    }
  }
  .floor-bar > wt-row-actions::part(trigger) {
    min-block-size: var(--floor-control-size);
    inline-size: 100%;
    border: 1px solid var(--wt-color-border);
    background: var(--wt-color-surface);
  }
  .floor-bar .floor-menu::part(trigger) {
    min-inline-size: calc(var(--wt-tap-min) + var(--wt-space-1));
  }
  .floor-bar:not(.navigation) .more-label {
    display: none;
  }
  .floor-controls > .floor-bar.navigation {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0;
    padding-block: 0 env(safe-area-inset-bottom);
  }
  .floor-bar.navigation > button,
  .floor-bar.navigation .floor-menu::part(trigger) {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    block-size: 54px;
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--wt-color-text-muted);
    font: inherit;
    font-size: var(--wt-font-size-sm);
    font-weight: 600;
  }
  .navigation wt-row-actions > .more-label {
    padding: 0;
  }
  @media ${unsafeCSS(POS_WIDE)} {
    ${orderColumnWidth(".floor-controls")}
    .floor-controls:not([part="order-controls"]):has(> .floor-bar.navigation) {
      margin-inline: calc(-1 * var(--wt-page-padding, 0px));
      --order-bar-bleed: 0px;
    }
    .floor-controls > .floor-bar.navigation {
      padding-left: max(
        var(--wt-space-4),
        calc(100% - var(--order-column-width) + var(--wt-space-4)),
        env(safe-area-inset-left)
      );
    }
  }
  .floor-bar.navigation:not(:has([data-bar-sheet-open])) > button[aria-current],
  .floor-bar.navigation .floor-menu[data-bar-sheet-open]::part(trigger) {
    color: var(--wt-color-primary-text);
  }
  .navigation wt-icon[slot="trigger"][name="hamburger"] {
    color: inherit;
    inline-size: 26px;
    block-size: 26px;
  }
  .navigation svg {
    width: 26px;
    height: 26px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.9;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  ${screenMenuIconStyles}
  .floor-bar [slot="badge"] {
    inset-block-start: calc(-1 * var(--wt-space-1));
    inset-inline-end: calc(-1 * var(--wt-space-1));
  }
  .floor-bar.navigation [slot="badge"] {
    inset-inline: calc(50% + 13px) auto;
  }
  .floor-bar [data-menu-heading] {
    ${menuSheetSectionHeadingStyles}
  }
  .floor-menu {
    --wt-floor-name-font-size: var(--wt-font-size-till-action);
    --wt-menu-row-height: calc(var(--wt-tap-min) + var(--wt-space-1));
  }
  .floor-menu :has(+ [role="group"] > [data-sheet-heading]) {
    border-block-end-width: 0;
  }
  .floor-menu :is([data-floor-waiting], [role="group"] > [data-sheet-heading] + div) {
    border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
    margin-block-end: var(--wt-space-3);
  }
  .floor-menu :is([data-floor-waiting], [role="group"] > [data-sheet-heading] + div) > :last-child {
    --wt-menu-row-outer-divider: 0px;
  }
  .floor-menu .logout {
    --wt-font-weight-normal: var(--wt-font-weight-bold);
    color: var(--wt-color-primary-text);
  }
  ${floorZoneMarkStyles}
`;
