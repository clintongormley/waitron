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
    justify-content: space-between;
    gap: var(--wt-space-3);
    margin-bottom: var(--wt-space-4);
  }
  .title {
    margin: 0;
    color: var(--wt-color-text);
  }
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    justify-content: space-between;
    gap: var(--wt-space-3);
    margin-bottom: var(--wt-space-4);
  }
  .picker,
  .seat-prompt wt-combobox {
    flex: 0 1 var(--wt-date-field-max-width);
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
  wt-data-table::part(booking-payment-word) {
    white-space: nowrap;
  }
  wt-data-table::part(column-time) {
    width: 7.5rem;
  }
  wt-data-table::part(column-guests) {
    width: 6.25rem;
  }
  wt-data-table::part(column-table) {
    width: 10.5rem;
  }
  wt-data-table::part(column-status) {
    width: 6.75rem;
  }
  wt-data-table:lang(es)::part(column-table) {
    width: 9.375rem;
  }
  wt-data-table::part(column-actions) {
    width: 10rem;
  }
  wt-data-table:lang(es)::part(column-actions) {
    width: 10.5rem;
  }
  wt-data-table:lang(ca)::part(column-actions) {
    width: 12.25rem;
  }
  wt-data-table:lang(eu)::part(column-status) {
    width: 7.25rem;
  }
  wt-data-table:lang(es)::part(column-status) {
    width: 8rem;
  }
  wt-data-table:lang(ca)::part(column-status),
  wt-data-table:lang(gl)::part(column-status) {
    width: 9.5rem;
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
  wt-data-table::part(seat-prompt) {
    display: grid;
    gap: var(--wt-space-2);
    margin-top: var(--wt-space-2);
  }
  wt-data-table::part(booking-note),
  wt-data-table::part(booking-payment-line) {
    display: block;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
`;
