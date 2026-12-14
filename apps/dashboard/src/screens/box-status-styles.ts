import { css } from "lit";
import { visuallyHiddenStyles } from "@waitron/ui";

export const boxStatusStyles = css`
  :host {
    display: block;
    container-type: inline-size;
    color: var(--wt-color-text);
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
  .rows > li {
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: subgrid;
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
  .refusal {
    margin: 0;
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-danger);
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
    .rows > li {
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
  .error {
    color: var(--wt-color-danger);
    margin: 0 0 var(--wt-space-4);
  }
  .load-error {
    margin: 0 0 var(--wt-space-4);
  }
  /* Positioned here, not on the panel's wrapper: anchor-size() reads only an anchor inside the
     panel's containing block. */
  .health:has(> [data-test="load-error"]) {
    position: relative;
  }
  .health > [data-test="load-error"] {
    margin: 0;
  }
  .health:has(> [data-test="load-error"]) .rows > li:first-child {
    anchor-name: --box-status-first-row;
  }
  /* The panel floats from the top of the kept rows, leaving visible the time they were read.
     Where anchor-size() is supported, it is never shorter than the row it sits over. */
  .health > [data-test="load-error"] > .first-read-notice {
    inset-block-start: auto;
    box-sizing: border-box;
    min-block-size: anchor-size(--box-status-first-row block);
  }
  .health:has(> [data-test="load-error"]) > :not(.load-error) {
    opacity: var(--wt-opacity-disabled);
  }
  .box-network,
  .box-upgrades,
  .box-restart {
    margin: 0 0 var(--wt-space-4);
  }
  .box-restart > p {
    margin: 0 0 var(--wt-space-2);
    overflow-wrap: anywhere;
  }
  .box-network {
    padding: var(--wt-space-3);
    background: var(--wt-color-surface);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
  }
  .box-network dl {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: var(--wt-space-2) var(--wt-space-3);
  }
  .box-network dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .box-network dt {
    font-weight: var(--wt-font-weight-bold);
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
