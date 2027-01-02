import { declarationIconStyles, keyStyles } from "./customer-menu-page-declarations.js";
import { allergenGridStyles } from "@waitron/ui/src/allergen-choices.js";
import { togglePillStyles } from "@waitron/ui/src/toggle-pill.js";
import { dotPartStyles } from "@waitron/ui/src/dot-parts.js";
import { setMenuPayRowStyles } from "@waitron/ui/src/bill-money/set-menu-rows.js";
import { billHistoryStyles } from "@waitron/ui/src/bill-money/history.js";
import { choiceControlRowStyles } from "@waitron/ui/src/choice-control-row.js";
import { formMessageStyles } from "@waitron/ui-core/components/wt-form-actions";
import { baseStyles, visuallyHiddenStyles } from "@waitron/ui/src/base-styles.js";
import { css } from "lit";
import { billActionStyles } from "./guest-bill-share.js";
import { tableSplitStyles } from "./table-split.js";

export const customerMenuPageStyles = [
  keyStyles,
  billActionStyles,
  tableSplitStyles,
  baseStyles,
  togglePillStyles,
  allergenGridStyles,
  billHistoryStyles,
  setMenuPayRowStyles,
  dotPartStyles,
  formMessageStyles,
  choiceControlRowStyles,
  css`
    :host {
      display: block;
      container-type: inline-size;
    }
    article {
      --menu-padding: var(--wt-space-4);
      --wt-menu-heading-color: var(--wt-color-primary-text);
      --wt-menu-heading-font: var(--wt-font-family);
      --wt-menu-heading-weight: initial;
      --wt-menu-text-font-adjust: none;
      --wt-menu-heading-font-adjust: none;
      --wt-menu-entry-weight: var(--wt-font-weight-bold);
      --wt-menu-dish-line: var(--wt-color-border);
      --wt-menu-current-section-text: var(--wt-color-primary-text);
      background: var(--wt-color-bg);
      color: var(--wt-color-text);
      font-family: var(--wt-font-family);
      font-size-adjust: var(--wt-menu-text-font-adjust);
      font-size: var(--wt-font-size-md);
      padding: var(--menu-padding);
      border: 1px solid var(--wt-color-border);
      border-radius: var(--wt-radius-lg);
      overflow-wrap: anywhere;
    }
    :host([standalone]) article {
      min-block-size: 100dvb;
      --page-inset: max(var(--menu-padding), calc((100cqi - 1040px) / 2));
      padding-inline: var(--page-inset);
      border: 0;
      border-radius: 0;
    }
    header {
      display: grid;
      gap: var(--wt-space-3);
    }
    .menu-logo {
      display: block;
      inline-size: auto;
      max-inline-size: min(100%, calc(var(--wt-space-6) * 7));
      block-size: calc(1.65 * var(--wt-font-size-xl));
      object-fit: contain;
    }
    header .menu-title {
      margin: 0;
      margin-inline-end: auto;
      min-inline-size: 0;
      font-size: calc(1.65 * var(--wt-font-size-xl));
    }
    .title-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--wt-space-2);
    }
    article:has(> .status-title) {
      display: flex;
      flex-direction: column;
      padding-block-end: 0;
    }
    .status-title {
      inline-size: 100%;
      max-inline-size: calc(var(--wt-space-6) * 16);
      margin-inline: auto;
    }
    search {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      gap: var(--wt-space-2);
    }
    .filter-button {
      --wt-action-radius: var(--wt-radius-full);
    }
    .filter-fields {
      display: grid;
      gap: var(--wt-space-3);
    }
    .filter-actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: var(--wt-space-2);
    }
    .choice-caution {
      grid-column: 1 / -1;
      font-size: var(--wt-font-size-sm);
    }
    .detail .menu-title + button.place,
    .detail wt-price-input,
    .order-summary + wt-input {
      margin-block-start: var(--wt-space-4);
    }
    search wt-input::part(field) {
      border-radius: var(--wt-radius-full);
      background: var(--wt-color-surface);
    }
    nav {
      position: sticky;
      inset-block-start: 0;
      z-index: 1;
      display: flex;
      gap: var(--wt-space-4);
      overflow-x: auto;
      margin: var(--wt-space-2) 0 var(--wt-space-4);
      border-block-end: 1px solid var(--wt-color-border);
      background: var(--wt-color-bg);
    }
    nav[data-ordering] {
      margin-inline: calc(-1 * var(--page-inset, var(--menu-padding)));
      padding-inline: var(--page-inset, var(--menu-padding));
    }
    nav a {
      flex: none;
      max-inline-size: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      padding-block: var(--wt-space-3);
      border-block-end: 3px solid transparent;
      color: var(--wt-color-text-muted);
      text-decoration: none;
    }
    nav a[aria-current] {
      border-block-end-color: var(--wt-color-primary);
      color: var(--wt-menu-current-section-text);
      font-weight: var(--wt-font-weight-bold);
    }
    @media (forced-colors: active) {
      nav a {
        border-block-end-color: Canvas;
      }
      nav a[aria-current] {
        border-block-end-color: Highlight;
      }
    }
    nav a:focus-visible {
      outline: var(--wt-focus-ring);
      outline-offset: calc(-1 * var(--wt-focus-offset));
    }
    .no-results {
      margin-block-start: calc(var(--wt-space-2) + var(--wt-space-3));
    }
    :is(header, search) + [role="status"] + .members {
      margin-block-start: var(--wt-space-4);
    }
    .menu-title,
    .section-title {
      margin: 0 0 var(--wt-space-4);
      color: var(--wt-menu-heading-color);
    }
    .menu-title,
    .section-title,
    .subheading {
      font-family: var(--wt-menu-heading-font);
      font-size-adjust: var(--wt-menu-heading-font-adjust);
    }
    .menu-title,
    .section-title {
      font-weight: var(--wt-menu-heading-weight, var(--wt-font-weight-bold));
    }
    .subheading {
      font-weight: var(--wt-menu-heading-weight, revert);
    }
    .section-title {
      font-size: calc(1.4 * var(--wt-font-size-lg));
    }
    .subheading {
      font-size: var(--wt-font-size-lg);
    }
    section section > .section-title {
      font-size: var(--wt-font-size-md);
    }
    .members {
      display: grid;
      gap: var(--wt-space-5);
    }
    section,
    .set-menu {
      grid-column: 1 / -1;
    }
    .set-menu {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      gap: var(--wt-space-2);
      padding: var(--wt-space-4);
      border: 1px solid var(--wt-color-primary);
      border-radius: var(--wt-radius-md);
      background: var(--wt-color-surface);
    }
    .set-menu:has(.add-dish) {
      border-color: var(--wt-color-border);
      grid-template-columns: minmax(0, 1fr) auto auto;
    }
    .set-menu .set-price {
      white-space: nowrap;
    }
    .bill-sheet {
      --wt-menu-row-padding-start: var(--wt-space-4);
    }
    .bill-stays {
      margin: var(--wt-space-4) 0;
    }
    .bill-list {
      display: grid;
      gap: var(--wt-space-3);
    }
    .bill-list wt-choice-tile[aria-expanded]::part(chevron) {
      rotate: 90deg;
    }
    wt-step-sheet .section-title {
      margin-block: var(--wt-space-4) var(--wt-space-2);
      font-size: var(--wt-font-size-lg);
    }
    .collection-address {
      display: flex;
      gap: var(--wt-space-2);
      margin-block-start: var(--wt-space-4);
      color: var(--wt-color-text-muted);
      overflow-wrap: anywhere;
    }
    .party-count wt-choice-tile::part(button),
    .collection-times wt-choice-tile::part(button) {
      padding-inline: calc(var(--wt-space-2) - var(--wt-choice-border-width));
    }
    .party-count,
    .guest-order .answers {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: var(--wt-space-2);
    }
    .guest-order .answers {
      grid-template-columns: 1fr 1fr;
    }
    .collection-times {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: var(--wt-space-2);
    }
    .order-again {
      border-color: var(--wt-color-border);
    }
    button.order-again strong {
      font-size: var(--wt-text-control-font-size);
    }
    button.set-menu {
      color: inherit;
    }
    button.set-menu,
    button.place {
      width: 100%;
      text-align: start;
      font: inherit;
      cursor: pointer;
    }
    button.place {
      background: transparent;
    }
    .detail > wt-notice,
    button.set-menu .description,
    button.place strong {
      display: block;
    }
    button.place wt-icon:last-child {
      margin-inline-start: auto;
    }
    .place {
      display: flex;
      align-items: center;
      gap: var(--wt-space-3);
      padding: var(--wt-space-2) var(--wt-space-3);
      min-block-size: calc(var(--wt-tap-min) + var(--wt-space-3));
      border: 1px solid var(--wt-color-primary);
      border-radius: var(--wt-radius-md);
      color: var(--wt-color-text-muted);
    }
    .place[data-closed] {
      border-color: var(--wt-color-border);
    }
    .place wt-icon {
      color: var(--wt-color-primary-text);
    }
    .place wt-button {
      margin-inline-start: auto;
    }
    .place strong {
      color: var(--wt-color-text);
      font-size: var(--wt-text-control-font-size);
    }
    .dish-photo,
    .dish > div:has(.add-dish) {
      position: relative;
    }
    .dish:not(:has(> .dish-photo)) > div:has(.adjust),
    .dish > div:has(.add-dish) {
      grid-column: 1 / -1;
    }
    .dish > div:has(.add-dish) {
      min-block-size: var(--wt-tap-min);
      padding-inline-end: calc(var(--wt-tap-min) + var(--wt-space-2));
    }
    .dish .add-dish {
      position: absolute;
      inset-inline-end: 0;
      inset-block-start: 0;
    }
    :is(.dish, .set-menu) .add-dish {
      --wt-action-icon-color: var(--wt-color-primary-text);
    }
    :is(.dish, .set-menu) .add-dish::part(button) {
      box-shadow: var(--wt-shadow-1);
      font-size: var(--wt-font-size-lg);
    }
    .dish-photo .add-dish {
      inset-block-start: auto;
      inset-inline-end: calc(var(--wt-space-3) / -2);
      inset-block-end: calc(var(--wt-space-3) / -2);
    }
    .dish .adjust {
      display: flex;
      justify-content: end;
      margin-block-start: var(--wt-space-3);
    }
    wt-banner[variant="floating-dismissible"] {
      inset-inline: var(--wt-space-4);
      --wt-floating-refusal-position: fixed;
      --wt-floating-refusal-offset: var(--wt-space-4);
    }
    .table-foot {
      display: contents;
    }
    .table-foot:has([data-dish-retry]) {
      display: block;
      margin-block-start: auto;
      position: sticky;
      inset-block-end: 0;
    }
    .table-foot:has([data-dish-retry]) .order-bar {
      position: static;
    }
    .order-bar {
      margin-block-start: auto;
      position: sticky;
      inset-block-end: 0;
      margin-inline: calc(-1 * var(--menu-padding));
      --wt-action-radius: var(--wt-radius-full);
      --wt-foot-content-max-width: var(--wt-dialog-max-width);
    }
    .dish-state {
      display: grid;
      justify-items: end;
      gap: var(--wt-space-1);
    }
    wt-tabs {
      margin-block-start: var(--wt-space-3);
    }
    .guest-order {
      margin-block-start: var(--wt-space-4);
      display: grid;
      gap: var(--wt-space-3);
      font-variant-numeric: tabular-nums;
    }
    .detail.guest-order {
      margin-block-start: 0;
      padding-block-start: var(--wt-space-4);
      box-sizing: border-box;
    }
    .guest-order .amount-pay-remainder {
      display: flex;
      justify-content: space-between;
      gap: var(--wt-space-2);
    }
    .guest-order .tips {
      display: flex;
      flex-wrap: wrap;
      gap: var(--wt-space-2);
    }
    .tips wt-choice-tile {
      flex: 1 0 auto;
    }
    .tips wt-choice-tile::part(button) {
      padding-inline: var(--wt-space-2);
      text-align: center;
    }
    .tip-choices {
      display: grid;
      gap: var(--wt-space-2);
      margin-block-end: var(--wt-space-1);
    }
    .detail .tip-choices .subheading {
      margin: 0;
    }
    @container (width < 640px) {
      .detail .order-bar[data-keyboard-band] {
        --wt-foot-content-max-width: 100%;
      }
    }
    .guest-order > .back {
      place-self: start;
    }
    .guest-order > wt-choice-tile::part(hint) {
      color: var(--wt-color-text);
      font-weight: var(--wt-font-weight-bold);
    }
    .guest-order .title-row span {
      color: var(--wt-color-text-muted);
    }
    .paid {
      text-align: center;
      overflow-wrap: anywhere;
      padding-block: var(--wt-space-4);
    }
    .paid-list {
      display: grid;
      gap: var(--wt-space-1);
      margin-block: var(--wt-space-4);
    }
    .paid .menu-title {
      color: var(--wt-color-text);
    }
    .paid .amount-pay-remainder {
      margin-block-start: var(--wt-space-4);
      padding-block: var(--wt-space-3);
      border-block-end: 1px solid var(--wt-color-border);
    }
    [slot="order"] ul {
      display: grid;
      gap: var(--wt-space-3);
      list-style: none;
      margin: 0;
      padding: 0;
    }
    [slot="order"] .order-line {
      align-items: start;
    }
    [slot="order"] small {
      color: var(--wt-color-text-muted);
      font-weight: normal;
    }
    [slot="order"] div.order-summary {
      font-size: var(--wt-text-control-font-size);
    }
    .guest-order strong.order-summary,
    section.guest-order .order-summary {
      font-size: var(--wt-font-size-lg);
    }
    .order-line:has(.extra-name) {
      grid-auto-rows: auto;
    }
    .order-line .extra-name {
      margin-top: 0;
      padding-inline-start: var(--wt-space-4);
      overflow-wrap: anywhere;
    }
    .order-line .extra-price {
      justify-self: end;
      font-size: var(--wt-font-size-md);
    }
    .order-line.waiting-dish {
      grid-auto-rows: auto;
      align-items: baseline;
    }
    .order-waiting + .paid-list {
      margin-block: var(--wt-space-1);
    }
    .order-waiting {
      font-size: var(--wt-text-control-font-size);
    }
    wt-step-sheet .guest-order[slot="footer"] {
      width: 100%;
      margin-block-start: var(--wt-space-2);
    }
    .order-line {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      grid-auto-rows: minmax(var(--wt-tap-min), auto);
      align-items: center;
      font-size: var(--wt-text-control-font-size);
      gap: var(--wt-space-2);
      border-block-end: 1px solid var(--wt-menu-dish-line);
      padding-block-end: var(--wt-space-3);
    }
    .basket-line {
      align-items: start;
      grid-auto-rows: auto;
      box-sizing: border-box;
      padding-block-start: var(--wt-space-3);
    }
    wt-dish-pick-row::part(pick),
    wt-dish-pick-row::part(row),
    wt-dish-pick-row::part(portion) {
      background: transparent;
      padding-inline: 0;
    }
    wt-dish-pick-row::part(portion) {
      padding-inline-start: calc(var(--wt-space-5) + var(--wt-space-2) + var(--wt-space-1) / 2);
    }
    wt-dish-pick-row[data-set-menu-dish][disabled] {
      opacity: var(--wt-opacity-disabled);
    }
    wt-dish-pick-row [slot="details"] {
      font-weight: normal;
    }
    .order-summary {
      display: flex;
      justify-content: space-between;
      width: 100%;
      gap: var(--wt-space-2);
    }
    .dish {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-content: start;
      align-items: start;
      gap: var(--wt-space-3);
    }
    article[data-dish-lines] .dish:has(+ .dish) {
      border-block-end: 1px solid var(--wt-menu-dish-line);
      padding-block-end: var(--wt-space-3);
    }
    article[data-uppercase-names] :is(.entry-name, .detail .menu-title) {
      text-transform: uppercase;
    }
    .entry-name,
    .portion-title,
    .set-price {
      font-size: var(--wt-font-size-lg);
      font-weight: var(--wt-menu-entry-weight);
    }
    .entry-name {
      background: transparent;
      border: 0;
      padding: 0;
      font-family: inherit;
      color: inherit;
      text-align: start;
      text-decoration: none;
      cursor: pointer;
    }
    .entry-tail {
      display: inline-block;
      max-inline-size: 100%;
    }
    .entry-tail .declarations {
      font-size: var(--wt-font-size-md);
      font-weight: var(--wt-font-weight-normal);
      text-transform: none;
    }
    .entry-name:hover,
    .entry-name:focus-visible {
      text-decoration: underline;
    }
    .entry-name:focus-visible {
      outline: var(--wt-focus-ring);
      outline-offset: var(--wt-focus-offset);
    }
    .back {
      --wt-action-text: var(--wt-color-primary-text);
      --wt-action-radius: var(--wt-radius-full);
    }
    .back[variant="ghost"] {
      /* Align the inset chevron with the title and leave room inside the hover outline. */
      --wt-button-padding-inline: var(--wt-space-2);
      margin-inline-start: calc(-1 * var(--wt-space-3));
    }
    :is(.dish, .detail-lead) img {
      display: block;
      block-size: auto;
      object-fit: contain;
      border-radius: var(--wt-radius-md);
      background: var(--wt-color-field-fill);
    }
    .dish img {
      inline-size: min(94px, 25cqi);
      aspect-ratio: 1;
    }
    :host([photos="small"]) .dish img {
      inline-size: min(60px, 18cqi);
    }
    .detail-lead:has(img) {
      --detail-photo-height: 320px;
      position: relative;
      margin-block-start: calc(-1 * var(--menu-padding));
      margin-inline: calc(-1 * var(--menu-padding));
      margin-block-end: var(--wt-space-4);
    }
    .detail-controls {
      display: flex;
      align-items: flex-start;
    }
    .detail-lead:has(img) .detail-controls {
      position: absolute;
      inset-block-start: var(--menu-padding);
      inset-inline: var(--menu-padding);
    }
    .detail-lead img {
      inline-size: 100%;
      max-inline-size: min(100%, calc(var(--detail-photo-height) * 4 / 3));
      aspect-ratio: 4 / 3;
      border-radius: calc(var(--wt-radius-lg) - 1px) calc(var(--wt-radius-lg) - 1px) 0 0;
    }
    :host([standalone]) .detail-lead img {
      border-radius: 0;
    }
    :host([photos="small"]) .detail-lead:has(img) {
      --detail-photo-height: 160px;
      margin-block-start: 0;
      margin-inline: 0;
    }
    :host([photos="small"]) .detail-lead img {
      border-radius: var(--wt-radius-md);
    }
    :host([photos="small"]) .detail-lead:has(img) .detail-controls {
      position: static;
      margin-block-end: var(--wt-space-3);
    }
    .detail .menu-title {
      font-size: calc(1.4 * var(--wt-font-size-xl));
      margin-block-end: var(--wt-space-1);
    }
    .detail > :is(.place, wt-notice) {
      margin-block-end: var(--wt-space-3);
    }
    .detail .set-price {
      margin: 0;
    }
    .detail .subheading small {
      display: inline-block;
      font-size: var(--wt-font-size-sm);
      font-weight: normal;
    }
    [slot="order"] .subheading,
    .detail .subheading {
      margin: var(--wt-space-4) 0 var(--wt-space-2);
      color: var(--wt-menu-heading-color);
    }
    .description,
    .declarations,
    .dish .declarations wt-icon {
      color: var(--wt-color-text-muted);
    }
    .description,
    .price,
    .choices {
      margin: var(--wt-space-1) 0 0;
    }
    ${declarationIconStyles}
    .detail .declarations {
      column-gap: var(--wt-space-2);
    }
    .detail div.declarations {
      column-gap: var(--wt-space-4);
    }
    .detail .declarations wt-icon[name^="allergen-"] {
      color: inherit;
    }
    .choices .declarations {
      margin-inline-start: var(--wt-space-1);
      vertical-align: text-bottom;
    }
    .choices {
      padding: 0;
      list-style: none;
    }
    .choices li {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      column-gap: var(--wt-space-3);
      padding-block: var(--wt-space-2);
      border-block-end: 1px solid var(--wt-color-border);
    }
    @supports (color: color-mix(in oklab, currentColor, transparent)) {
      .choices li {
        border-block-end-color: var(--wt-menu-dish-line);
      }
    }
    .choices .description {
      grid-column: 1;
    }
    :host([standalone])
      article:has(> .detail > .order-bar, > div:not([hidden]) > .table-foot > .order-bar) {
      padding-block-end: var(--wt-keyboard-inset, 0px);
    }
    :host([standalone]) article > div:not([hidden]):has(> .order-bar, > .table-foot > .order-bar) {
      display: flex;
      flex-direction: column;
      min-block-size: calc(100dvb - var(--menu-padding));
    }
    wt-tabs[data-showing-order] + .table-foot > .order-bar:not([data-bill-bar], [data-dish-retry]),
    wt-tabs:not([data-showing-order]) + .table-foot > [data-bill-bar] {
      display: none;
    }
    .detail .order-bar {
      inset-block-end: var(--wt-keyboard-inset, 0px);
      padding-block-start: var(--wt-space-4);
    }
    .order-line:is(.basket-line, :has(.edit-dish)) {
      position: relative;
      min-height: calc(var(--wt-tap-min) + 1px);
    }
    .order-line wt-icon[name="pencil"] {
      color: var(--wt-color-primary-text);
      margin-inline-start: var(--wt-space-1);
    }
    button.edit-dish {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      border: none;
      background: transparent;
    }
    .detail .order-bar wt-button {
      flex: 1 1 max-content;
      max-width: 100%;
    }
    .table-foot .order-bar:not([data-bill-bar]) .order-summary {
      flex-wrap: wrap;
      justify-content: center;
      overflow-wrap: normal;
    }
    .table-foot .order-bar:not([data-bill-bar]) .order-summary > span:first-child {
      flex: 1 1 min-content;
      max-width: max-content;
      margin-inline-end: auto;
    }
    .table-foot .order-bar:not([data-bill-bar]) .order-summary > span:last-child,
    .detail .order-bar .order-summary {
      white-space: nowrap;
    }
    .order-bar .order-summary {
      align-items: center;
    }
    .order-bar wt-button[variant="secondary"]:not([disabled]) {
      --wt-action-text: var(--wt-color-primary-text);
      --wt-action-border-color: var(--wt-color-primary-text);
    }
    .order-bar wt-button[disabled] {
      --wt-action-background: var(--wt-color-border);
      --wt-action-text: var(--wt-color-text);
    }
    .order-bar wt-stepper {
      align-self: center;
    }
    .order-bar wt-stepper::part(stepper) {
      height: var(--wt-foot-action-height);
      align-items: center;
      border-radius: var(--wt-radius-full);
    }
    .order-bar wt-button {
      flex: 1;
    }
    .order-line:has(.description) > :is(span, strong) {
      align-self: start;
    }
    .order-line .description {
      font-size: var(--wt-font-size-md);
      display: block;
    }
    .portion-title {
      margin: var(--wt-space-2) 0 0;
    }
    .choices li.portion {
      display: block;
      padding-inline-start: var(--wt-space-4);
    }
    .choices li:has(> label input, > label wt-stepper) {
      grid-template-columns: auto minmax(0, 1fr) auto;
      font-size: var(--wt-text-control-font-size);
      scroll-margin-block-end: calc(2 * var(--wt-foot-action-height));
      align-items: center;
      min-block-size: var(--wt-tap-min);
      position: relative;
    }
    .choices label:has(input, wt-stepper) {
      display: contents;
      cursor: pointer;
    }
    .choices li:has(> label wt-stepper) {
      grid-template-columns: minmax(0, 1fr) auto auto;
      padding-inline-start: calc(var(--wt-choice-mark-size) + var(--wt-space-3));
    }
    .choices wt-stepper {
      order: 1;
    }
    .choices li:has(> label input:focus-visible) {
      outline: var(--wt-focus-ring);
    }
    button.place:disabled,
    [data-sold-out] img {
      opacity: var(--wt-opacity-disabled);
    }
    .dish-heading > .choice-caution {
      display: block;
      flex-basis: 100%;
      margin-block-start: var(--wt-space-1);
    }
    .order-announcement {
      ${visuallyHiddenStyles}
    }
    .order-line[data-sold-out] strong {
      font-weight: normal;
    }
    .order-line[data-sold-out],
    .order-line[data-sold-out] .add-dish::part(button),
    .detail[data-sold-out] > .choice-caution,
    .detail[data-sold-out] .set-price,
    .set-menu:has(.choice-caution),
    .dish[data-sold-out],
    .choices li[data-sold-out],
    .choices li:has(> label input:disabled) {
      color: var(--wt-color-text-muted);
    }
    @media (forced-colors: none) {
      .choices label:has(input)::before {
        content: "";
        position: absolute;
        inset: 0;
      }
      .choices label:has(input) > span {
        position: relative;
      }
      .choices input {
        position: absolute;
        z-index: 1;
        width: var(--wt-choice-mark-size);
        height: var(--wt-choice-mark-size);
        opacity: 0;
        margin: 0;
        cursor: inherit;
      }
      .choices input[type="radio"]:checked + .choice-control-mark {
        background: var(--wt-color-primary);
      }
      .choices input[type="radio"]:checked + .choice-control-mark::after {
        background: var(--wt-color-on-primary);
      }
    }
    .portion .choices:last-child > li:last-child,
    .detail:has(.order-bar) .choices:has(+ .allergen-notice) > li:last-child {
      border: 0;
    }
    .choices li:has(input, wt-stepper) :is(.description, .choice-caution) {
      grid-column: 2 / -1;
    }
    .choices li:has(> label wt-stepper) :is(.description, .choice-caution) {
      grid-column: 1 / -1;
      order: 2;
    }
    .choice-price {
      text-align: end;
    }
    .allergen-notice {
      border-block-start: 1px solid var(--wt-color-border);
      margin-block-start: var(--wt-space-4);
      padding-block-start: var(--wt-space-3);
    }
    .report-link {
      display: flex;
      align-items: center;
      inline-size: fit-content;
      min-block-size: var(--wt-tap-min);
      margin-block-start: var(--wt-space-4);
      color: var(--wt-color-text-muted);
      font-size: var(--wt-font-size-sm);
    }
    @container (min-width: 640px) {
      .guest-order[slot="order"],
      .detail.guest-order,
      .detail:has(.guest-order, .order-bar) {
        margin-inline: auto;
        max-inline-size: var(--wt-dialog-max-width);
      }
      article[data-dish-lines] .dish {
        border-block-end: 1px solid var(--wt-menu-dish-line);
        padding-block-end: var(--wt-space-3);
      }
      article {
        --menu-padding: var(--wt-space-6);
        --desktop-list-photo-max: 240px;
      }
      .detail-lead:has(img) {
        margin-block-start: 0;
        margin-inline: 0;
      }
      .detail-lead img {
        border-radius: var(--wt-radius-md);
      }
      :host([standalone]) .detail-lead img {
        inline-size: auto;
        border-radius: var(--wt-radius-md);
      }
      header {
        grid-template-columns: minmax(0, 1fr) minmax(
            calc(384px + var(--menu-search-extra-width, 0px)),
            44%
          );
        align-items: center;
      }
      header:has(+ wt-tabs .order-waiting),
      wt-tabs:has(.order-waiting) {
        inline-size: 100%;
        max-inline-size: var(--wt-dialog-max-width);
        margin-inline: auto;
      }
      header:has(+ wt-tabs .order-waiting) {
        grid-template-columns: minmax(0, 1fr);
      }
      header > :is(.place, .bill-list) {
        grid-column: 1;
        grid-row: 2;
      }
      header > .form-message,
      header > wt-notice {
        grid-column: 1;
        grid-row: 3;
      }
      header > :is(.form-message, wt-notice) ~ wt-notice {
        grid-row: auto;
      }
      header > search {
        grid-area: 1 / 2;
        align-self: end;
      }
      .members {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
      .dish {
        grid-template-columns: minmax(0, 1fr);
      }
      .dish-heading {
        display: flex;
        flex-wrap: wrap;
        column-gap: var(--wt-space-2);
        align-items: baseline;
      }
      .dish-name {
        flex: 1 1 50%;
      }
      .dish-heading > .price {
        margin-block-start: 0;
        margin-inline-start: auto;
        font-size: var(--wt-font-size-lg);
        text-align: end;
      }
      .dish-heading > .description {
        flex-basis: 100%;
        order: 1;
      }
      :host([photos="small"]) .dish:has(> .dish-photo) {
        grid-template-columns: minmax(0, 1fr) auto;
      }
      :host([photos="small"]) .dish-heading,
      :host([photos="large"]) .dish-heading {
        display: block;
      }
      :host([photos="small"]) .dish-heading > .price,
      :host([photos="large"]) .dish-heading > .price {
        margin: var(--wt-space-1) 0 0;
        text-align: start;
      }
      :host([photos="large"]) .members:has(> .dish > .dish-photo) {
        /* An empty photo row still has two gaps between captions. */
        row-gap: calc(var(--wt-space-5) / 2);
      }
      :host([photos="large"]) .members:has(> .dish > .dish-photo) > .dish {
        grid-row: span 2;
        grid-template-rows: auto auto;
        grid-template-rows: subgrid;
        row-gap: inherit;
      }
      :host([photos="large"]) .members:has(> .dish > .dish-photo) > .dish > div {
        grid-row: 2;
      }
      :host([photos="large"]) .dish:has(.dish-photo) > div:has(.adjust) {
        max-inline-size: var(--desktop-list-photo-max);
      }
      :host([photos="large"]) .dish-photo {
        inline-size: min(100%, var(--desktop-list-photo-max));
        grid-row: 1;
      }
      :host([photos="large"]) .dish img {
        inline-size: 100%;
      }
    }
  `,
];
