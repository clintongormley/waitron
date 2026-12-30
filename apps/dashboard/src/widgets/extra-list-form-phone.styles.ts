import { css } from "lit";

export const extraListFormPhoneStyles = css`
  @container (max-width: 30rem) {
    table,
    tbody {
      display: block;
      min-width: 0;
    }
    colgroup,
    thead,
    .fixed-portion {
      display: none;
    }
    tbody tr {
      --product-min-width: var(--wt-stepper-field-width);
      --price-width: max(
        calc(var(--wt-price-field-width) + var(--wt-space-6)),
        calc(8 * var(--wt-font-size-md))
      );
      display: grid;
      reading-flow: grid-rows;
      grid-template-columns:
        var(--wt-tap-min) minmax(var(--product-min-width), 1fr) minmax(min-content, max-content)
        var(--remove-button-width);
      gap: var(--wt-space-1) var(--wt-space-2);
      align-items: end;
      padding-block: var(--wt-space-1) var(--wt-space-3);
      border-block-end: 1px solid var(--wt-color-border);
    }
    .table-wrap tbody td {
      display: block;
      width: auto;
      min-width: 0;
      white-space: normal;
      padding: 0;
      border: 0;
    }
    .card-label {
      display: block;
      color: var(--wt-color-text-muted);
      font-size: var(--wt-font-size-sm);
    }
    .table-wrap tbody td:first-child {
      grid-area: 1 / 1 / 4;
      align-self: start;
    }
    .table-wrap tbody td:nth-child(2) {
      grid-area: 1 / 2;
      align-self: start;
      padding-block-start: calc((var(--wt-tap-min) - 1lh) / 2);
      font-weight: var(--wt-font-weight-bold);
    }
    .table-wrap tbody td:is(:nth-child(3), :nth-child(5), :nth-child(6)) {
      display: grid;
      grid-template-rows: auto auto;
      grid-template-rows: subgrid;
      row-gap: var(--wt-space-1);
      align-self: stretch;
      align-items: start;
    }
    .table-wrap tbody td:is(:nth-child(3), :nth-child(5), :nth-child(6)) .card-label {
      align-self: end;
    }
    .table-wrap tbody td:nth-child(3) {
      grid-area: 2 / 2 / 4;
    }
    .table-wrap tbody wt-number-stepper {
      justify-self: start;
    }
    .table-wrap tbody tr:has(wt-price-input[name$="-portion"]) td:nth-child(3) .card-label {
      max-inline-size: var(--wt-stepper-field-width);
    }
    .table-wrap tbody td:nth-child(4) {
      grid-area: 1 / 3;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: end;
      align-self: start;
      min-block-size: var(--wt-tap-min);
      gap: var(--wt-space-2);
    }
    .table-wrap tbody td:nth-child(4) wt-switch {
      flex-shrink: 0;
    }
    .table-wrap tbody td:nth-child(5) {
      grid-area: 2 / 2 / 4 / 5;
      contain: inline-size;
      margin-inline-start: calc(var(--wt-stepper-field-width) + var(--wt-space-2));
      margin-inline-end: calc(var(--price-width) + var(--wt-space-2));
    }
    .table-wrap tbody td:nth-child(5):has(:where(.portion-warning)) {
      grid-row-end: 5;
    }
    .table-wrap tbody td:nth-child(5):not(:has(wt-price-input)) {
      display: none;
    }
    .table-wrap tbody td:nth-child(6) {
      grid-area: 2 / 2 / 4 / 5;
      justify-self: end;
      inline-size: var(--price-width);
      max-inline-size: calc(100% - var(--wt-stepper-field-width) - var(--wt-space-2));
    }
    .table-wrap tbody td:nth-child(6) .card-label {
      text-align: end;
    }
    .table-wrap tbody td:last-child {
      grid-area: 1 / 4;
      align-self: start;
    }
    wt-price-input {
      inline-size: 100%;
    }
    wt-price-input::part(field) {
      flex-wrap: nowrap;
    }
    wt-price-input::part(amount) {
      width: calc(var(--wt-space-6) * 3 + var(--wt-space-4));
      min-width: 0;
    }
    @supports (field-sizing: content) {
      wt-price-input::part(amount) {
        field-sizing: content;
        width: auto;
        min-width: calc(var(--wt-space-6) * 2 + var(--wt-space-4));
        max-width: calc(var(--price-width) - var(--wt-space-3));
      }
      /* With no unit after it, the amount fills the box its currency sign is placed in. */
      wt-price-input[unit=""]::part(amount) {
        max-width: none;
      }
    }
    wt-price-input::part(unit) {
      flex: 1 1 0;
      min-width: 0;
      padding-inline: var(--wt-space-2);
      contain: inline-size;
      display: block;
      align-content: center;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    wt-price-input[data-no-unit]::part(unit) {
      display: none;
    }
    /* The narrow Portion column gives its room to four digits and the unit. */
    wt-price-input[name$="-portion"]::part(amount) {
      width: auto;
      min-width: 0;
      padding-inline: var(--wt-space-1);
    }
    wt-price-input[name$="-portion"]::part(unit) {
      flex: 0 1 auto;
      min-width: var(--wt-space-5);
      padding-inline: 0 calc(var(--wt-space-1) / 2);
      contain: none;
    }
  }
  @container (max-width: 350px) {
    tbody tr {
      --product-min-width: var(--wt-tap-min);
    }
    wt-price-input::part(amount) {
      width: calc(var(--wt-space-6) * 3);
    }
    wt-price-input::part(unit) {
      padding-inline: var(--wt-space-1);
    }
    .table-wrap tbody td:nth-child(5) {
      grid-area: 4 / 2 / 5 / 5;
      grid-template-rows: auto;
      max-inline-size: var(--price-width);
      margin-inline: 0;
    }
  }
`;
