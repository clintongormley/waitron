import { css } from "lit";
import { visuallyHiddenStyles } from "@waitron/ui";

export const boxStatusStyles = css`
  :host {
    display: block;
    container-type: inline-size;
    color: var(--wt-color-text);
  }
  .station-tabs [slot^="leading-"] {
    margin-inline-end: var(--wt-space-1);
  }
  .station-tabs::part(tab-actions) {
    padding-inline: 0;
  }
  .station-dot {
    border-radius: var(--wt-radius-full);
    inline-size: var(--wt-space-2);
    block-size: var(--wt-space-2);
    background: var(--wt-color-success);
  }
  .station-tabs .tab-dot-slot .station-dot.age-overdue {
    background: var(--wt-color-warning);
  }
  .station-tabs[data-kept] .tab-dot-slot {
    opacity: var(--wt-opacity-disabled);
  }
  @container (max-width: 480px) {
    .station-tabs::part(tab) {
      padding-inline: var(--wt-space-1);
    }
    .station-tabs [slot^="leading-"] {
      inline-size: var(--wt-space-4);
    }
    .station-tabs [slot^="leading-"] .age-forgotten {
      inset-inline-end: 0;
    }
    .power {
      --wt-button-padding-inline: var(--wt-space-3);
    }
  }
  .title {
    margin: 0 0 var(--wt-space-2);
  }
  .legend,
  .note {
    margin: 0 0 var(--wt-space-4);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .rows {
    list-style: none;
    margin: 0 0 var(--wt-space-4);
    padding: 0;
    display: grid;
    gap: var(--wt-space-2);
  }
  .rows > li,
  .box-network,
  .box-restart[data-stopping] {
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: var(--wt-space-3) calc(var(--wt-space-4) * 13) minmax(0, 1fr) auto;
    grid-template-areas: "dot name words actions";
    gap: var(--wt-space-3);
    align-items: start;
    padding: var(--wt-space-3);
    background: var(--wt-color-surface);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
  }
  .dot {
    grid-area: dot;
    display: inline-block;
    width: var(--wt-space-3);
    height: var(--wt-space-3);
    margin-top: var(--wt-space-1);
    border-radius: var(--wt-radius-full);
  }
  .dot.ok {
    background: var(--wt-color-success);
  }
  .dot.attention {
    background: var(--wt-color-warning);
  }
  .dot.stopped {
    background: var(--wt-color-danger);
  }
  .state-words {
    ${visuallyHiddenStyles}
  }
  .name {
    grid-area: name;
    font-weight: var(--wt-font-weight-bold);
  }
  .words {
    grid-area: words;
    overflow-wrap: anywhere;
  }
  .line,
  .detail,
  .alert,
  .aside {
    margin: 0;
  }
  .detail,
  .alert,
  .aside {
    font-size: var(--wt-font-size-sm);
  }
  .detail,
  .aside {
    color: var(--wt-color-text-muted);
  }
  .went-back {
    margin-block-end: var(--wt-space-2);
  }
  .actions {
    grid-area: actions;
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
    align-items: center;
    justify-content: flex-end;
  }
  @container (min-width: 601px) and (max-width: 1100px) {
    .rows > li:has(.clock-check-action) .actions,
    :is(.box-restart, [data-test="row-upgrade"]) .actions:has(wt-button ~ wt-button) {
      justify-content: flex-start;
    }
    .rows > li:has(.clock-check-action),
    .rows > li:has([data-test="clock-confirm"]),
    :is(.box-restart[data-stopping], [data-test="row-upgrade"]):has(
      .actions wt-button ~ wt-button
    ) {
      grid-template-areas: "dot name words words" ". . actions actions";
    }
  }
  @container (min-width: 601px) and (max-width: 880px) {
    .actions {
      justify-content: flex-start;
    }
    :is(.rows > li, .box-network, .box-restart[data-stopping]):has(.actions > *) {
      grid-template-areas: "dot name words words" ". . actions actions";
    }
  }
  @container (max-width: 600px) {
    .rows > li,
    .box-network,
    .box-restart[data-stopping] {
      grid-template-columns: var(--wt-space-3) minmax(0, 1fr);
      grid-template-areas:
        "dot name"
        ". words"
        ". actions";
      row-gap: var(--wt-space-1);
    }
    .actions {
      justify-content: flex-start;
      margin-top: var(--wt-space-1);
    }
  }
  .wifi-action,
  .free,
  .restart-action,
  .retry,
  .clock-confirm-action,
  .clock-check-action {
    position: relative;
    display: flex;
    gap: var(--wt-space-1);
    align-items: center;
  }
  /* Room for the half of its help badge that hangs past its end, help on or off, so the
       badge never covers a Go to after it and turning help on moves nothing. */
  .clock-confirm-action,
  .retry:not(:last-child) {
    margin-inline-end: max(0px, calc(var(--wt-help-badge-target) / 2 - var(--wt-space-2)));
  }
  .other {
    display: flex;
    gap: var(--wt-space-2);
    align-items: center;
    margin: 0 0 var(--wt-space-4);
  }
  .load-error {
    margin: 0 0 var(--wt-space-4);
  }
  .rows > li:first-child {
    anchor-name: --box-status-first-row;
  }
  .read-kept {
    position: relative;
  }
  /* Never shorter than the row it covers, where anchor-size() is supported: it reads an anchor only
     for an absolutely positioned box whose containing block holds that anchor. */
  .read-kept > [data-first-read-failed]:not(.inline) {
    position: absolute;
    inset-inline: 0;
    box-sizing: border-box;
    min-block-size: anchor-size(--box-status-first-row block);
  }
  .station-tabs[data-kept] [data-test="row-system"]:not([data-restarting]),
  .health:has(.station-tabs[data-kept]) > :is(.legend, .note) {
    opacity: var(--wt-opacity-disabled);
  }
  .box-network,
  .box-upgrades,
  .box-restart {
    margin: 0 0 var(--wt-space-4);
  }
  .kept-rows:has(> [data-first-read-failed]) {
    margin-bottom: var(--wt-space-4);
  }
  .power {
    align-items: center;
    margin-block-end: var(--wt-space-4);
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }
  .power h2 {
    ${visuallyHiddenStyles}
  }
  .power :is(.box-restart, .actions, .box-upgrades) {
    display: contents;
  }
  .power .actions > :first-child:not(wt-button) {
    order: -1;
    flex-basis: 100%;
    margin: 0 0 var(--wt-space-1);
  }
  .power a {
    white-space: nowrap;
  }
  .spinner {
    grid-area: dot;
    margin-block-start: var(--wt-space-1);
  }
  .box-restart .words {
    margin: 0;
  }
  .box-restart [role="status"] {
    margin: 0;
  }
  @container (min-width: 881px) {
    .power a {
      margin-inline-start: calc(-1 * var(--wt-space-1));
    }
  }
  :is(.wifi-action, .restart-action) wt-help-tooltip {
    inset-inline-end: var(--wt-space-1);
  }

  .box-restart[data-stopping] .actions > [role="alert"] {
    margin: 0 0 var(--wt-space-1);
  }
  .words a,
  .box-restart a {
    color: var(--wt-color-primary-text);
  }
  .box-network h2,
  .box-restart h2 {
    margin: 0;
    font-size: var(--wt-font-size-md);
  }
  .box-role {
    margin: 0 0 var(--wt-space-4);
  }
  .read-kept:has(+ .box-network) .rows,
  .rows:has(+ .rows),
  .kept-rows:has(+ .rows) .rows,
  .kept-rows:has(+ .box-network) .rows {
    margin-bottom: var(--wt-space-2);
  }
  .clock-check p {
    margin: 0 0 var(--wt-space-2);
  }
`;
