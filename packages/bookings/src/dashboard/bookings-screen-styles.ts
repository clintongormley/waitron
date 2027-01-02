import { css } from "lit";
import { tableTextLinkStyles } from "@waitron/ui";

export const bookingsScreenStyles = css`
  ${tableTextLinkStyles}
  :host {
    display: block;
  }
  .header {
    display: flex;
    align-items: center;
    gap: var(--wt-space-3);
    margin-bottom: var(--wt-space-4);
  }
  .title {
    margin: 0;
    color: var(--wt-color-text);
  }
  .header > wt-button {
    margin-inline-start: auto;
  }
  .header wt-spinner {
    --wt-spinner-arc: currentColor;
    --wt-spinner-track: var(--wt-color-spinner-track);
  }
  .paused {
    margin-bottom: var(--wt-space-4);
    border-radius: var(--wt-radius-md);
  }
  .paused > span {
    font-weight: var(--wt-font-weight-normal);
  }
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    justify-content: space-between;
    gap: var(--wt-space-3);
    margin-bottom: var(--wt-space-4);
  }
  .picker {
    flex: 0 1 var(--wt-date-field-max-width);
  }
  .toolbar wt-segmented-control + .find-customer {
    margin-inline-start: auto;
  }
  .find-customer {
    flex: 1 1 calc(var(--wt-space-6) * 9);
    max-width: calc(var(--wt-space-6) * 13);
    text-decoration: none;
  }
  .list {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-5);
  }
  section {
    display: grid;
    min-width: 0;
    gap: var(--wt-space-3);
  }
  h2 {
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--wt-space-3);
  }
  h2 span {
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-normal);
    color: var(--wt-color-text-muted);
  }
  wt-data-table::part(booking-time),
  wt-data-table::part(booking-late),
  wt-data-table::part(booking-payment-word) {
    white-space: nowrap;
  }
  wt-data-table {
    --wt-table-cell-padding-inline: var(--wt-space-2);
    --booking-column-unit: calc(var(--wt-table-phone-row-max-width) / 48);
  }
  wt-data-table::part(column-time) {
    width: calc(var(--booking-column-unit) * 7.5);
  }
  wt-data-table::part(column-guests) {
    width: calc(var(--booking-column-unit) * 6.25);
  }
  wt-data-table::part(column-table) {
    width: calc(var(--booking-column-unit) * 10.5);
  }
  wt-data-table::part(column-source) {
    width: calc(var(--wt-space-6) * 3.25);
  }
  wt-data-table::part(column-status) {
    width: calc(var(--booking-column-unit) * 6.75);
  }
  wt-data-table:lang(ca)::part(column-table) {
    width: calc(var(--booking-column-unit) * 8);
  }
  wt-data-table:lang(es)::part(column-table) {
    width: calc(var(--booking-column-unit) * 9.375);
  }
  wt-data-table:lang(ca)::part(column-table),
  wt-data-table:lang(gl)::part(column-table) {
    width: calc(var(--wt-space-6) * 4);
  }
  wt-data-table:lang(ca)::part(column-source) {
    width: calc(var(--wt-space-6) * 2.75);
  }
  wt-data-table::part(column-actions) {
    width: calc(var(--booking-column-unit) * 11);
  }
  wt-data-table:lang(es)::part(column-actions) {
    width: calc(var(--booking-column-unit) * 11.5);
  }
  wt-data-table:lang(ca)::part(column-actions) {
    width: calc(var(--booking-column-unit) * 13.5);
  }
  wt-data-table:lang(eu)::part(column-status),
  wt-data-table:lang(es)::part(column-status) {
    width: calc(var(--booking-column-unit) * 8);
  }
  wt-data-table:lang(ca)::part(column-status),
  wt-data-table:lang(gl)::part(column-status) {
    width: calc(var(--booking-column-unit) * 9.5);
  }
  wt-data-table::part(booking-clashes) {
    display: inline-flex;
    max-width: 100%;
    flex-wrap: wrap;
    gap: var(--wt-space-1);
    vertical-align: middle;
  }
  wt-data-table::part(menu-space) {
    flex: none;
    width: var(--wt-tap-min);
  }
  wt-data-table::part(booking-actions) {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--wt-space-2);
  }
  wt-data-table::part(seat-name) {
    overflow-wrap: anywhere;
    white-space: normal;
  }
  wt-data-table::part(seat-prompt) {
    position: relative;
    z-index: 1;
    grid-template-columns: minmax(0, 1fr);
    display: grid;
    gap: var(--wt-space-2);
    padding-top: var(--wt-space-2);
  }
  wt-data-table::part(booking-email) {
    display: block;
    margin-block: var(--wt-space-1);
  }
  wt-data-table::part(booking-late) {
    color: var(--wt-color-warning);
    font-weight: var(--wt-font-weight-bold);
  }
  .waiting .pairing-request-details {
    line-height: 1.4;
    flex-basis: var(--wt-date-field-max-width);
  }
  .delivery {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    overflow-wrap: anywhere;
  }
  .waiting.phone .pairing-request-actions {
    flex-basis: 100%;
  }
  .waiting.phone wt-button {
    flex: 1;
  }

  .waiting {
    row-gap: 0;
    margin-bottom: var(--wt-space-6);
  }
  .waiting h2 {
    margin-bottom: var(--wt-space-3);
    font-size: var(--wt-font-size-sm);
    text-transform: uppercase;
    color: var(--wt-color-text-muted);
  }
  .arrival {
    font-size: var(--wt-font-size-md);
    color: var(--wt-color-text);
  }
  .waiting:not(.phone) .request-links {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-4);
  }
  .call-guest,
  .waiting a {
    display: flex;
    align-items: center;
    background: none;
    border: none;
    padding: 0;
    text-align: start;
    font: inherit;
    font-size: var(--wt-font-size-md);
    color: var(--wt-color-primary-text);
    text-decoration: underline;
    cursor: pointer;
    min-height: var(--wt-tap-min);
  }
  .waiting [part="booking-allergies"],
  wt-data-table::part(booking-allergies) {
    display: block;
    color: var(--wt-color-danger);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
  }
  wt-data-table::part(booking-note),
  wt-data-table::part(booking-payment-line) {
    display: block;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
`;
