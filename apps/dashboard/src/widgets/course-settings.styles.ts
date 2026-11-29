import { css } from "lit";

export const courseSettingsStyles = css`
  .with-course-settings {
    --course-timing-width: calc(12 * var(--wt-tap-min) + var(--wt-space-4));
  }
  .with-course-settings .name-heading,
  .with-course-settings .name-cell {
    width: calc(6 * var(--wt-tap-min));
  }
  .timing-heading,
  .timing-cell {
    width: var(--course-timing-width);
  }
  .timing-cell wt-combobox {
    display: block;
    max-inline-size: var(--course-timing-width);
  }
  .timing-cell wt-combobox::part(option-list) {
    max-height: 60vh;
  }
  .timing-cell wt-combobox::part(group-label) {
    text-transform: uppercase;
    letter-spacing: var(--wt-letter-spacing-caps);
  }
  .timing-cell wt-combobox::part(value) {
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .with-course-settings thead {
    border-block-end: 1px solid var(--wt-color-border);
  }
  .timing-heading .heading-label:has(wt-help-tooltip[data-help-on]) {
    padding-inline-end: calc(var(--wt-help-badge-target) / 2 + var(--wt-space-1));
  }
  .timing-heading wt-help-tooltip[data-help-on] {
    inset-block-start: 50%;
  }
  .with-course-settings thead th {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .with-course-settings .handle wt-icon {
    --wt-action-native-icon-color: var(--wt-color-field-line);
  }
  .with-course-settings tfoot {
    background: var(--wt-color-bg);
  }
  .product-count {
    text-align: end;
    white-space: nowrap;
  }
  td.product-count {
    padding-block-start: calc((var(--wt-tap-min) - 1lh) / 2 + var(--wt-space-1));
  }
  :host([show-course-settings]) {
    container: course-list / inline-size;
  }
  @container course-list (width >= 900px) {
    .with-course-settings {
      --course-timing-width: calc(13 * var(--wt-tap-min) + 2 * var(--wt-space-4));
    }
  }
  @container course-list (width >= 620px) {
    .with-course-settings .open-name {
      font-size: var(--wt-text-control-font-size);
    }
    @media (pointer: fine) {
      .with-course-settings .open-name {
        font-size: var(--wt-field-text-font-size-fine);
      }
    }
    .with-course-settings tfoot td {
      vertical-align: bottom;
      padding-block: var(--wt-space-1);
    }
    .with-course-settings tfoot wt-input {
      max-inline-size: calc(5 * var(--wt-tap-min) + var(--wt-space-4));
    }
    .with-course-settings .timing-cell wt-combobox {
      --wt-dropdown-row-height: var(--wt-tap-min);
    }
    .with-course-settings .actions-heading,
    .with-course-settings .actions-cell {
      border-inline-start: 1px solid var(--wt-color-border);
    }
    .with-course-settings .actions-heading {
      text-align: center;
    }
  }
  @container course-list (width < 620px) {
    .with-course-settings .timing-cell wt-combobox::part(group-label) {
      padding-inline: var(--wt-space-2);
      font-weight: var(--wt-font-weight-normal);
      text-transform: none;
      letter-spacing: normal;
    }
    .with-course-settings thead,
    .with-course-settings tbody,
    .with-course-settings tfoot {
      display: block;
    }
    .with-course-settings thead {
      border: 0;
    }
    .with-course-settings tbody,
    .with-course-settings tfoot {
      border: 1px solid var(--wt-color-border);
      border-radius: var(--wt-radius-md);
      background: var(--wt-color-surface);
    }
    .with-course-settings tbody:not(:has(tr)) {
      display: none;
    }
    .with-course-settings:has(tfoot) tbody {
      border-end-start-radius: 0;
      border-end-end-radius: 0;
    }
    .with-course-settings tbody:has(tr) + tfoot {
      border-block-start: 0;
      border-start-start-radius: 0;
      border-start-end-radius: 0;
    }
    .with-course-settings tr {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto auto;
    }
    .with-course-settings tbody tr + tr {
      border-block-start: 1px solid var(--wt-color-border);
    }
    .with-course-settings thead tr {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .with-course-settings thead th {
      padding-inline: 0;
      font-weight: normal;
      color: var(--wt-color-text-muted);
    }
    .with-course-settings thead th:not(.timing-heading):not(.product-count) {
      display: none;
    }
    .with-course-settings td {
      padding-block: 0;
      border: 0;
    }
    .with-course-settings td.product-count {
      color: var(--wt-color-text-muted);
      padding-block-start: calc((var(--wt-tap-min) - 1lh) / 2);
    }
    .with-course-settings .timing-heading,
    .with-course-settings .name-cell,
    .with-course-settings .handle-cell,
    .with-course-settings .actions-cell {
      width: auto;
    }
    .with-course-settings .timing-cell {
      grid-column: 2 / -1;
      grid-row: 2;
      width: auto;
      padding-block-end: var(--wt-space-2);
      padding-inline-end: var(--wt-space-2);
    }
  }
`;
