import { tablePartyActionStyles } from "./table-party-actions.js";
import { css } from "lit";

export const departmentTransferStyles = css`
  ${tablePartyActionStyles}
  .bill-menu {
    --wt-menu-row-padding-start: 0px;
  }
  [slot="heading"] {
    align-self: center;
    overflow-wrap: anywhere;
  }
  h2 {
    margin: 0;
    font-size: var(--wt-font-size-lg);
  }
  small {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  :host {
    display: block;
  }
  .notices {
    padding: var(--wt-space-3) var(--wt-space-4);
    border-bottom: 1px solid var(--wt-color-border);
  }
  ul {
    list-style: none;
    padding: 0;
    margin: 0;
  }
  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-3);
    padding: var(--wt-space-3) 0;
  }
  .description {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  h3 {
    font-size: var(--wt-font-size-md);
    margin: var(--wt-space-4) 0 var(--wt-space-2);
  }
  p {
    margin: var(--wt-space-2) 0;
  }
  section > [role="status"] {
    margin-block-end: var(--wt-space-3);
  }
  section > .first-read-notice {
    margin-block-start: var(--wt-space-4);
  }
  [data-refresh-detail] {
    --wt-tap-min: var(--wt-form-actions-button-height, inherit);
    --wt-action-font-size: var(--wt-form-actions-button-font-size, inherit);
  }
  .choices {
    margin-block-end: var(--wt-space-2);
    --wt-form-actions-in-place: true;
  }
  .fields {
    display: grid;
    gap: var(--wt-space-3);
  }
`;
