import { css, unsafeCSS } from "lit";
import { menuSheetSectionHeadingStyles } from "@waitron/ui";
import { floorZonePagingStyles } from "../screens/floor-zone-paging.js";
import { PHONE_WIDTH, POS_WIDE } from "./chooser-styles.js";
import { floorMenuLayerStyles } from "./floor-menu-layers.js";
import { floorZoneDotStyles } from "./floor-zone-dot.js";

export const floorZoneMarkStyles = css`
  ${floorZoneDotStyles}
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
  :is([data-mark="overdue"], [data-mark="fire"], [data-mark="table-warning"]) {
    --floor-mark-color: var(--wt-color-warning);
    --floor-mark-text: var(--wt-color-on-warning);
  }
  [data-mark-warning] {
    --floor-mark-outline: var(--wt-field-line-width) solid var(--wt-color-warning);
  }
  [data-mark="clearing"] {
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
    font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
    font-weight: var(--wt-font-weight-bold);
  }
  .floor-zone-mark[data-mark="clearing"] {
    background: transparent;
    color: var(--wt-color-warning);
  }
`;

export const floorToastStyles = css`
  :host {
    --wt-floor-controls-height: 0px;
    --wt-order-dock-height: 0px;
  }
  till-shell:has(> till-floor-screen[data-floor-job-list]) {
    --wt-floor-job-list-margin: calc(-1 * var(--wt-page-padding, 0px));
  }
  .submitted-toast {
    position: fixed;
    left: calc(var(--till-foot-left, 0px) + var(--wt-space-3));
    width: calc(var(--till-foot-width, 100%) - 2 * var(--wt-space-3));
    bottom: max(
      calc(var(--wt-tap-min) + 2 * var(--wt-space-3) + env(safe-area-inset-bottom)),
      calc(var(--wt-floor-controls-height) + var(--wt-page-padding, 0px) + var(--wt-space-2)),
      calc(var(--wt-order-dock-height) + var(--wt-space-2)),
      calc(var(--till-refusal-top, 0px) + var(--wt-space-2))
    );
    z-index: 10;
  }
`;

export const floorScreenLayoutStyles = css`
  .screen {
    --floor-map-radius: var(--wt-radius-md);
  }
  wt-floor-map,
  .map [data-transfer-job] {
    border-radius: var(--floor-map-radius);
    outline: 1px solid var(--wt-color-border);
    outline-offset: -1px;
  }
  wt-floor-map::part(name),
  wt-floor-map::part(name-probe) {
    --wt-floor-table-weight: 700;
    font-size: calc((var(--wt-font-size-md) + 3 * var(--wt-font-size-lg)) / 4);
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
  .map > .transfer-jobs {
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
    --wt-floor-map-name-wrap: wrap;
  }
`;

export const floorOtherZoneStyles = css`
  [data-floor-other-zone] {
    margin: var(--wt-space-1) max(var(--wt-space-3), env(safe-area-inset-right)) var(--wt-space-2)
      max(var(--wt-space-3), env(safe-area-inset-left));
  }
  [data-floor-other-zone]::part(button) {
    min-block-size: var(--wt-tap-min);
    justify-content: start;
    background: var(--wt-color-tab-warning-tint);
    border-color: transparent;
    font-size: calc((3 * var(--wt-font-size-md) + var(--wt-font-size-lg)) / 4);
    font-weight: var(--wt-font-weight-normal);
    text-align: start;
  }
  [data-floor-other-zone] [data-floor-alert-dot] {
    margin-inline-end: var(--wt-space-2);
  }
  [data-floor-other-zone] wt-icon {
    flex: none;
    margin-inline-start: auto;
    color: var(--wt-color-text-muted);
  }
`;

export const floorBarStyles = css`
  ${floorZonePagingStyles}
  ${floorMenuLayerStyles}
  .floor-controls {
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    flex: none;
  }
  .floor-bar {
    --floor-control-size: calc(var(--wt-tap-min) + var(--wt-space-1));
    --wt-floor-name-font-size: calc((var(--wt-font-size-md) + 3 * var(--wt-font-size-lg)) / 4);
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
  .floor-zone-name {
    align-self: center;
    min-width: 0;
    padding-inline-start: calc(var(--wt-space-4) - var(--wt-space-3));
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-bold);
    color: var(--wt-color-text);
  }
  [data-drill-controls] > .floor-bar {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  [data-drill-controls] > .floor-bar > .floor-menu {
    grid-column: 2;
  }
  @media ${unsafeCSS(POS_WIDE)} {
    .floor-bar {
      padding-left: max(var(--wt-space-4), env(safe-area-inset-left));
    }
    .floor-bar > wt-help-switch {
      --wt-tap-min: var(--floor-control-size);
      align-self: center;
      border-radius: var(--wt-radius-md);
      outline: var(--wt-field-line-width) solid var(--wt-color-border);
      outline-offset: calc(-1 * var(--wt-field-line-width));
    }

    .floor-bar [data-floor-zone-chooser] {
      inline-size: calc(7 * var(--wt-tap-min) + var(--wt-space-6));
      max-inline-size: 100%;
    }

    :is([data-counter-controls], [data-wide-floor-controls]) .floor-bar .operator {
      align-self: center;
    }

    .floor-zone-name {
      padding-inline-start: 0;
    }
  }
  .floor-bar::after {
    content: "";
    position: absolute;
    background: inherit;
    pointer-events: none;
  }
  @media (orientation: portrait) {
    .shell:has(> .floor-controls:not([data-drill-controls])) > .region,
    .floor-controls {
      margin-inline: calc(-1 * var(--wt-page-padding, 0px));
    }
    .floor-bar {
      --wt-row-actions-sheet-inline-inset: 0px;
      box-shadow: var(--floor-bar-divider-shadow, none);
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
      inset: calc(-1 * var(--wt-field-line-width)) calc(-1 * var(--wt-page-padding, 0px))
        calc(-1 * min(var(--wt-page-padding, 0px), var(--wt-space-2)));
      z-index: -1;
      border-block-start: inherit;
      box-shadow: var(--floor-bar-divider-shadow, none);
    }
  }
  .floor-bar:has(> wt-row-actions[data-bar-sheet-open]) {
    /* Paint behind the sheet so the part of the divider outside it stays visible. */
    border-block-start-color: transparent;
    --floor-bar-divider-shadow: 0 calc(-1 * var(--wt-field-line-width)) 0 var(--wt-color-border);
  }
  /* The inset keeps a panel to the page's padding; the frost still covers the window. */
  .floor-bar wt-row-actions::part(popup)::before {
    inset-inline: 0;
  }
  .floor-bar wt-row-actions:not([data-sheet-panel])::part(popup) {
    box-shadow: none;
  }
  .floor-bar wt-row-actions:not([data-sheet-panel])::part(sheet) {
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
  .floor-bar > [data-view-toggle]::part(button) {
    min-block-size: calc(var(--wt-tap-min) + var(--wt-space-1));
    min-inline-size: calc(var(--wt-tap-min) * 1.5);
  }
  .floor-bar > wt-row-actions::part(trigger) {
    min-block-size: var(--floor-control-size);
    inline-size: 100%;
    border: 1px solid var(--wt-color-border);
    background: var(--wt-color-surface);
  }
  .floor-bar [data-floor-zone-chooser]::part(trigger) {
    padding-inline: var(--wt-space-3);
    overflow-wrap: anywhere;
    justify-content: start;
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
    text-align: start;
  }
  [data-floor-zone-chooser] [data-floor-alert-dot] {
    inline-size: var(--wt-space-3);
    block-size: var(--wt-space-3);
  }
  .floor-zone-trigger {
    display: inline-flex;
    align-items: center;
    gap: var(--wt-space-2);
  }
  .floor-zone-trigger [aria-hidden] {
    font-size: var(--wt-font-size-md);
  }
  [data-floor-zone-chooser][data-bar-sheet-open] .floor-zone-trigger [aria-hidden] {
    rotate: 180deg;
  }
  .floor-bar .floor-menu::part(trigger) {
    min-inline-size: calc(var(--wt-tap-min) + var(--wt-space-1));
  }
  .floor-menu wt-icon[slot="trigger"] {
    inline-size: var(--wt-font-size-xl);
    block-size: var(--wt-font-size-xl);
  }
  .floor-bar [slot="badge"] {
    inset-block-start: calc(-1 * var(--wt-space-1));
    inset-inline-end: calc(-1 * var(--wt-space-1));
  }
  .floor-bar
    :is(
      [data-floor-zone],
      [data-floor-all-zones],
      [data-floor-counter-zone][aria-checked],
      [data-floor-collection-station]
    ) {
    position: relative;
    border-radius: 0;
  }
  .floor-bar
    :is(
      [data-floor-zone],
      [data-floor-all-zones],
      [data-floor-counter-zone],
      [data-floor-collection-station],
      [data-floor-kitchen-row]
    )
    > wt-menu-row {
    --wt-menu-row-padding-start: var(--wt-tap-min);
  }
  .floor-bar
    :is(
      [data-floor-zone],
      [data-floor-all-zones],
      [data-floor-counter-zone][aria-checked],
      [data-floor-collection-station]
    )
    > [data-row-check] {
    position: absolute;
    inset-inline-start: var(--wt-space-4);
  }
  .floor-bar
    :is(
      [data-floor-zone],
      [data-floor-all-zones],
      [data-floor-collection-station],
      [data-floor-counter-zone][aria-checked]
    )[aria-checked="true"]
    [data-row-check] {
    --wt-action-native-icon-color: var(--wt-color-primary);
    color: var(--wt-action-native-icon-color);
  }
  .floor-bar [data-menu-heading] {
    ${menuSheetSectionHeadingStyles}
  }
  [data-floor-zone-group] > [data-menu-heading] {
    padding-inline-start: var(--wt-tap-min);
  }
  .floor-counter-ready {
    color: var(--wt-color-text-muted);
  }
  .floor-menu .logout {
    --wt-font-weight-normal: var(--wt-font-weight-bold);
    color: var(--wt-color-primary-text);
  }
  @media ${unsafeCSS(PHONE_WIDTH)} {
    [data-counter-controls] [data-floor-other-zone]::part(button) {
      padding-inline: var(--wt-space-2);
    }
    [data-counter-controls] .floor-cue-label {
      display: flex;
      align-items: center;
      min-inline-size: 0;
      white-space: nowrap;
    }
    [data-counter-controls] .floor-cue-text {
      overflow: hidden;
      text-overflow: ellipsis;
    }
    [data-counter-controls] .floor-cue-time {
      flex: none;
      margin-inline-start: var(--wt-space-1);
    }
  }
  ${floorOtherZoneStyles}
  ${floorZoneMarkStyles}
`;
