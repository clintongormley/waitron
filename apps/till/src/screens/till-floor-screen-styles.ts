import { css, unsafeCSS } from "lit";
import { LANDSCAPE_PHONE, PHONE_WIDTH } from "../widgets/chooser-styles.js";
import { floorMoveStepStyles } from "../widgets/floor-move-steps.js";

export const tillFloorScreenStyles = css`
  ${floorMoveStepStyles}
  /* Raised table controls stay under the shell's overlay. */
  :host {
    display: flex;
    flex-direction: column;
    isolation: isolate;
    min-height: 100%;
  }

  :host([data-wide-floor]) {
    block-size: 100%;
    min-block-size: 0;
  }

  .screen {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: var(--wt-space-4);
    padding: var(--wt-space-4);
  }

  :host([data-wide-floor]) .screen {
    min-block-size: 0;
  }

  [data-floor-offline]
    :is(wt-floor-map, .tray-item, .grid [aria-disabled="true"], [data-job-table], .transfer-jobs) {
    opacity: 0.55;
  }

  .offline-notice-anchor {
    position: relative;
    block-size: 0;
    margin-block-end: calc(-1 * var(--wt-space-4));
    margin-inline: var(--wt-space-3);
  }

  .offline-notice-anchor > .first-read-notice,
  .map-card > .first-read-notice {
    inset-block-start: 0;
  }

  @media ${unsafeCSS(LANDSCAPE_PHONE)} {
    .map-card:has(> .first-read-notice) {
      flex-direction: column;
    }

    .map-card > .first-read-notice {
      position: relative;
      order: -1;
    }

    .map-card:has(> .first-read-notice) > wt-floor-map {
      min-block-size: 0;
    }
  }

  @media ${unsafeCSS(PHONE_WIDTH)} {
    .screen {
      padding-inline: 0;
    }

    [data-floor-list] > .offline-notice-anchor {
      block-size: auto;
      margin-block-end: 0;
    }

    [data-floor-list] > .offline-notice-anchor > .first-read-notice {
      position: relative;
    }

    /* Room for the badge hanging past the trailing edge, whether help is on or off. */
    .actions,
    .layout-due {
      margin-inline-end: calc(var(--wt-help-badge-target) / 2);
    }
  }

  .actions {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--wt-space-2);
    margin-inline-start: auto;
  }

  wt-banner[data-floor-refusal] {
    position: absolute;
    z-index: 6;
    overflow-wrap: anywhere;
    pointer-events: none;
  }

  wt-banner[data-floor-refusal]::part(action) {
    pointer-events: auto;
  }

  .screen > wt-banner[data-floor-refusal] {
    inset-block-start: var(--wt-space-3);
    inset-inline: var(--wt-space-3);
    max-inline-size: var(--wt-form-max-width);
    margin-inline: auto;
  }

  .screen:has(> [data-floor-columns]) > wt-banner[data-floor-refusal] {
    inset-inline-end: 50%;
  }

  [data-floor-map]::part(job) {
    padding-inline: var(--wt-space-1);
  }

  :is([data-delivery-move], [data-booking-move]) > wt-choice-tile + wt-choice-tile {
    margin-block-start: var(--wt-space-2);
  }

  [data-booking-check-notice] {
    position: sticky;
    inset-block-end: 0;
    z-index: 1;
  }

  /* As wide as its words and button, so its help badge hangs on Update layout's corner. */
  .layout-due {
    display: flex;
    width: fit-content;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
  }

  .layout-due p {
    margin: 0;
  }

  /* A token's unsent-order mark hangs below it, into the row gap and the tray's padding. */
  .tray {
    row-gap: var(--wt-space-4);
    padding-bottom: var(--wt-space-4);
  }

  :host([data-wide-floor]) .map:not(:has(> .map-card)) .tray-label {
    align-self: center;
    width: auto;
  }

  /* A responsive grid: cards flow to fill the width, wrapping onto new rows on a narrow till. */
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(var(--wt-till-table-card-min-width), 1fr));
    gap: var(--wt-space-3);
  }

  .card {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--wt-space-2);
    min-height: calc(var(--wt-tap-min) * 1.5);
    padding: var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    /* The occupancy accent lives on the left edge, coloured by state (tokens below). */
    border-left: var(--wt-space-1) solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .card.state-free {
    border-left-color: var(--wt-color-success);
  }

  .card.state-open-tab {
    border-left-color: var(--wt-color-primary);
  }

  .card.calm {
    border-left-color: var(--wt-color-table-calm-edge);
  }

  .card.state-delivery-pending {
    border-left-color: var(--wt-color-danger);
  }

  .card.clearing {
    border-left-color: var(--wt-color-warning);
    cursor: default;
  }

  .card.edge-forgotten {
    border-left-color: var(--wt-color-danger);
    border-left-width: var(--wt-space-3);
  }

  .badge.forgotten {
    background: var(--wt-color-danger);
    color: var(--wt-color-on-danger);
  }

  .card-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    column-gap: var(--wt-space-3);
    width: 100%;
  }

  .card-head > :first-child {
    min-inline-size: 0;
  }

  .label {
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
    overflow-wrap: anywhere;
  }

  .saved-label,
  .capacity {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }

  .saved-label,
  .capacity {
    white-space: nowrap;
  }

  .party-name {
    max-width: 100%;
    font-weight: var(--wt-font-weight-bold);
    overflow-wrap: anywhere;
  }

  .occupancy {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-1);
  }

  .total,
  .paid {
    font-weight: var(--wt-font-weight-bold);
  }

  .lines,
  .party,
  .occupancy.free,
  .occupancy.delivery {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }

  .badges {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }

  .badge {
    display: inline-flex;
    align-items: center;
    gap: var(--wt-space-1);
    padding: var(--wt-space-1) var(--wt-space-2);
    border-radius: var(--wt-radius-sm);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
  }

  /* Mirrors @waitron/ui's wt-table-token .badge.reserved. */
  .badge.reserved {
    background: var(--wt-color-table-reserved);
    color: var(--wt-color-on-table-reserved);
    border: 1px solid var(--wt-color-table-reserved);
  }

  .calm-line {
    display: inline-flex;
    align-items: center;
    gap: var(--wt-space-1);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
  }

  .calm-line wt-icon,
  .badge wt-icon {
    flex: none;
    color: inherit;
  }

  /* "N listos" -- kitchen-done, waiting to be carried out. Distinguished from to-serve by
     the success-coloured border rather than a coloured fill, so the label stays theme text on a
     neutral chip (the a11y-safe pattern wt-table-token's status chip uses). */
  .badge.ready {
    background: var(--wt-color-surface-raised);
    color: var(--wt-color-text);
    border: 1px solid var(--wt-color-success);
  }

  /* Mirrors @waitron/ui's wt-table-token .badge.fire-due. */
  .badge.fire-due {
    background: var(--wt-color-warning);
    color: var(--wt-color-on-warning);
    border: 1px solid var(--wt-color-warning);
  }

  .badge.unsent {
    max-width: 100%;
    overflow-wrap: anywhere;
    background: var(--wt-color-surface-raised);
    color: var(--wt-color-text);
    border: 1px dashed var(--wt-color-warning);
  }

  .stations {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
    padding: var(--wt-space-3);
    border: 1px solid var(--wt-color-success);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
  }

  .stations h2 {
    margin: 0;
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-bold);
  }

  .stations ul {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .station-ready {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-2);
  }

  .station-tables {
    min-width: 0;
    overflow-wrap: anywhere;
  }
`;
