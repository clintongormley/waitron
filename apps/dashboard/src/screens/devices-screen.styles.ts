import { css } from "lit";
import { visuallyHiddenStyles } from "@waitron/ui";

export const devicesScreenStyles = css`
  :host {
    display: block;
  }
  .waiting {
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    color: var(--wt-color-text-muted);
  }
  wt-data-table::part(battery-stale),
  wt-data-table::part(battery-not-reported),
  wt-data-table::part(battery-updated),
  wt-data-table::part(profile-retired),
  wt-data-table::part(equipment-muted) {
    color: var(--wt-color-text-muted);
  }
  wt-data-table::part(battery-updated) {
    display: block;
  }
  .being-paired {
    color: var(--wt-color-text-muted);
  }
  wt-data-table::part(battery-reading),
  wt-data-table::part(last-seen) {
    white-space: nowrap;
  }
  wt-data-table::part(table-text-link) {
    text-decoration: underline;
  }
  wt-data-table[phone-rows] + dashboard-inherited-mark {
    display: none;
  }
  wt-data-table[phone-rows]::part(phone-row-end) {
    flex: none;
    max-inline-size: 60%;
    text-align: end;
    text-wrap: wrap;
  }
  wt-data-table[phone-rows]::part(last-seen) {
    color: var(--wt-color-text-muted);
  }
  wt-data-table::part(visually-hidden) {
    ${visuallyHiddenStyles}
  }
  .pair-fields,
  .edit-fields,
  .edit-section {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--wt-space-3);
  }
  .edit-section h3 {
    margin: var(--wt-space-3) 0 0;
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-bold);
  }
  .edit-section > .hint,
  .approved-profiles > .hint {
    max-inline-size: var(--wt-form-max-width);
  }
  .approved-profiles {
    min-inline-size: 0;
    margin: 0;
    margin-block-start: var(--wt-space-3);
    padding: 0;
    border: 0;
  }
  .approved-profiles legend {
    padding: 0;
    margin-block-end: var(--wt-space-2);
    font-size: var(--wt-font-size-md);
    color: var(--wt-color-text);
    font-weight: var(--wt-font-weight-bold);
  }
  .hint {
    margin: 0 0 var(--wt-space-3);
    color: var(--wt-color-text-muted);
  }
  .choices {
    display: flex;
    justify-content: center;
    gap: var(--wt-space-4);
  }
  .choices > * {
    flex: 0 1 calc(var(--wt-space-5) * 5);
  }
  .choices wt-placeholder {
    block-size: calc(var(--wt-space-5) * 4);
  }
  .choices wt-button::part(button) {
    min-height: calc(var(--wt-space-5) * 4);
    padding-inline: var(--wt-space-2);
    font-size: calc(var(--wt-font-size-xl) * 2);
    font-variant-numeric: tabular-nums;
  }
  .error[data-local-error] {
    contain: none;
    overflow-wrap: inherit;
    font-size: inherit;
    margin: revert;
    color: var(--wt-color-danger);
    margin-top: var(--wt-space-3);
  }
  .toggles {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
    align-items: flex-start;
  }
  .nested {
    display: grid;
    gap: var(--wt-space-3);
    margin-inline-start: var(--wt-space-5);
    padding-inline-start: var(--wt-space-3);
    border-inline-start: 1px solid var(--wt-color-border);
  }
  .gone {
    margin: 0;
    padding-inline-start: var(--wt-space-5);
    color: var(--wt-color-text-muted);
  }
`;
