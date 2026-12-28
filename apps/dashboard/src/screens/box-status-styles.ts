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
    filter: grayscale(1);
  }
  @container (max-width: 480px) {
    .station-tabs::part(tab) {
      padding-inline: var(--wt-space-2);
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
    grid-template-columns: auto minmax(0, 1fr) minmax(0, 3fr) auto;
    gap: var(--wt-space-2);
  }
  .rows > li,
  .box-network {
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: var(--wt-space-3) 13rem minmax(0, 1fr) auto;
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
  .actions {
    grid-area: actions;
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
    align-items: center;
    justify-content: flex-end;
  }
  @container (max-width: 600px) {
    .rows {
      grid-template-columns: auto minmax(0, 1fr);
    }
    .rows > li,
    .box-network {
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
  .free,
  .restart-action,
  .retry,
  .clock-check-action {
    position: relative;
    display: flex;
    gap: var(--wt-space-1);
    align-items: center;
  }
  /* Room for the half of its help badge that hangs past its end, help on or off, so the
       badge never covers a Go to after it and turning help on moves nothing. */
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
  .health:has(.read-kept > [data-first-read-failed]) > .legend {
    opacity: var(--wt-opacity-disabled);
  }
  .box-network,
  .box-upgrades,
  .box-restart {
    margin: 0 0 var(--wt-space-4);
  }
  .power {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }
  .power h2 {
    ${visuallyHiddenStyles}
  }
  .power .box-restart {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--wt-space-2) var(--wt-space-1);
  }
  .box-restart[data-stopping] {
    padding: var(--wt-space-3);
    background: var(--wt-color-surface);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
  }
  .box-restart > p {
    margin: 0 0 var(--wt-space-2);
    overflow-wrap: anywhere;
  }
  .words a,
  .box-network a,
  .box-restart a {
    color: var(--wt-color-primary-text);
  }
  .box-network h2,
  .box-restart h2 {
    margin: 0 0 var(--wt-space-2);
    font-size: var(--wt-font-size-md);
  }
  .clock-check p {
    margin: 0 0 var(--wt-space-2);
  }
`;
