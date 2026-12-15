import { css, type CSSResult } from "lit";
import { formMessageStyles } from "@waitron/ui";

/** Each row's heading above its figures, at the distance of the heading's own wrapped lines. */
const headingOnItsOwnLine = (table: CSSResult) => css`
  ${table} {
    display: grid;
    white-space: normal;
  }

  ${table} :is(thead, tbody) {
    display: contents;
  }

  ${table} tr {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
  }

  ${table} :is([data-label], [scope="row"]) {
    grid-area: 1 / 1 / auto / -1;
    padding-block-end: 0;
  }

  ${table} :is(td, th):not([data-label], [scope="row"]) {
    padding-block: 0 var(--wt-space-2);
  }

  ${table} :is(td, th):is(:first-child, [data-label], [scope="row"]) {
    padding-inline-start: var(--receipt-indent, 0);
    text-align: start;
  }
`;

const dishOnItsOwnLine = css`
  ${headingOnItsOwnLine(css`.item-table`)}

  .item-table {
    grid-template-columns: 1fr repeat(2, auto);
  }

  .item-table:has(td:nth-child(5)) {
    grid-template-columns: 1fr repeat(3, auto);
  }

  .item-table:not(:has(td:nth-child(5))) :is(td, th):nth-child(4) {
    padding-inline-start: var(--wt-space-3);
  }

  .item-table + .receipt-line {
    padding-inline-start: 0;
  }
`;

export const tillTicketViewStyles = css`
  ${formMessageStyles}

  :host {
    display: block;
  }
  @media (max-width: 480px) {
    :host([auto-refresh-bill-delivery]:not([historical])) {
      padding-inline: max(var(--wt-space-4), (100% - var(--wt-till-ticket-column-width)) / 2);
    }
  }

  .ticket {
    container-type: inline-size;
    max-width: var(--wt-till-ticket-column-width);
    margin: 0 auto var(--wt-space-4);
    padding: var(--wt-space-4);
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    box-shadow: var(--wt-shadow-1);
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }

  :host([historical]) .ticket {
    container-name: found-receipt;
  }

  .receipt-line {
    margin: var(--wt-space-1) 0;
  }

  .receipt-line span {
    white-space: pre-wrap;
  }

  [data-align="center"] {
    text-align: center;
  }

  .receipt-line[data-bold] {
    font-weight: var(--wt-font-weight-bold);
  }

  .receipt-line[data-double] {
    font-size: var(--wt-font-size-lg);
  }

  .receipt-amount {
    display: grid;
    grid-template-columns: minmax(0, 1fr) fit-content(55%);
    gap: var(--wt-space-2);
  }

  .receipt-amount > span:last-child {
    text-align: end;
  }

  .receipt-line,
  .receipt-amount > span:first-child {
    padding-inline-start: var(--receipt-indent, 0);
  }

  .receipt-counted-extra {
    display: flex;
  }

  .receipt-counted-extra > span:first-child {
    flex: none;
    max-inline-size: 60%;
    white-space: break-spaces;
  }

  .receipt-counted-extra > span:last-child {
    min-inline-size: 0;
  }

  .receipt-table {
    inline-size: 100%;
    border-collapse: collapse;
    font-size: var(--wt-font-size-sm);
    white-space: nowrap;
  }

  .receipt-table :is(td, th) {
    padding-block: var(--wt-space-1);
    text-align: end;
    vertical-align: top;
  }

  .receipt-table :is(td, th) + :is(td, th) {
    padding-inline-start: var(--wt-space-1);
  }

  .receipt-table :is([data-label], [scope="row"]) {
    text-align: start;
  }

  .receipt-table tbody th {
    padding-inline-start: var(--receipt-indent, 0);
    font-weight: inherit;
  }

  .receipt-table td:first-child {
    overflow-wrap: normal;
    white-space: normal;
  }

  .receipt-table :is(td + th, [data-label]:not(:first-child)) {
    white-space: normal;
  }

  .receipt-table td + th {
    padding-inline-start: calc(var(--wt-space-1) + var(--receipt-indent, 0));
  }

  /* In the card's own text size, so larger text gives each dish's name its own line sooner. A
     found receipt is set in smaller text but draws its dishes' table the same size, so its limit
     is higher. */
  @container (width < 21em) {
    ${dishOnItsOwnLine}
  }

  @container found-receipt (width < 23em) {
    ${dishOnItsOwnLine}
  }

  ${headingOnItsOwnLine(css`.tax-table[data-stacked]`)}

  .tax-table[data-stacked] {
    grid-template-columns: repeat(3, auto);
  }

  .ticket hr {
    margin-block: var(--wt-space-2);
    border: 0;
    border-block-start: 1px solid var(--wt-color-border);
  }

  .logo {
    display: block;
    max-width: 100%;
    max-height: calc(var(--wt-tap-min) * 2);
    margin: 0 auto var(--wt-space-2);
    object-fit: contain;
  }

  .qr {
    margin-block: var(--wt-space-2);
  }

  .qr svg {
    width: min(100%, var(--wt-till-receipt-qr-size));
    height: var(--wt-till-receipt-qr-size);
  }

  .new-sale {
    display: block;
    max-width: var(--wt-till-ticket-column-width);
    margin: 0 auto;
  }

  .receipt-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-3);
    max-width: var(--wt-till-ticket-column-width);
    margin: 0 auto var(--wt-space-3);
  }

  .taken-off-by {
    max-width: var(--wt-till-ticket-column-width);
    margin: 0 auto var(--wt-space-3);
  }

  .full-invoice-line {
    max-width: var(--wt-till-ticket-column-width);
    margin: var(--wt-space-3) auto;
    scroll-margin-block-start: var(--wt-space-3);
  }

  .full-invoice-failed {
    max-width: var(--wt-till-ticket-column-width);
    margin: var(--wt-space-3) auto;
    scroll-margin-block-start: var(--wt-space-3);
  }

  .end-line-controls {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
    max-width: var(--wt-till-ticket-column-width);
    margin: 0 auto var(--wt-space-3);
  }

  .full-invoice-failed .form-message {
    max-width: none;
  }

  [data-full-invoice-line] .unbroken {
    white-space: nowrap;
  }

  [data-full-invoice-line]:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }

  .original-delivery,
  .full-invoice-line {
    padding: var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    color: var(--wt-color-text);
    overflow-wrap: anywhere;
  }

  .original-delivery {
    inline-size: min(100%, var(--wt-modal-compact-width));
    margin: var(--wt-space-2) auto var(--wt-space-3);
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }

  .original-delivery[data-warning] {
    border-color: var(--wt-color-warning);
  }

  .original-delivery p {
    flex-basis: 100%;
    margin: 0;
  }

  section.invoice-printer,
  .receipt-actions[data-beside-print] {
    max-width: var(--wt-modal-compact-width);
    margin: 0 auto var(--wt-space-3);
  }

  .invoice-printer {
    flex-basis: 100%;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--wt-space-2);
  }

  .receipt-actions wt-button {
    flex: 1;
  }
`;
