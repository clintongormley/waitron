import { css, unsafeCSS } from "lit";
import { CALENDAR_COLOUR_TOKENS } from "@waitron/ui";
import { phoneDepartmentBandStyles } from "./phone-department-band.styles.js";
import { SEASON_TINT_TOKENS } from "./season-tint.js";

const swatchColours = unsafeCSS(
  Object.entries(CALENDAR_COLOUR_TOKENS)
    .map(([colour, { fill }]) => `wt-data-table::part(colour-${colour}) { background: ${fill}; }`)
    .join("\n"),
);
const chipTints = unsafeCSS(
  Object.entries(SEASON_TINT_TOKENS)
    .map(
      ([colour, { tint, onTint, line }]) =>
        `wt-data-table::part(tint-${colour}) { background: ${tint}; color: ${onTint}; border-color: ${line}; }`,
    )
    .join("\n"),
);

export const periodsListStyles = css`
  .list-refusal {
    inset-block-start: var(--wt-tabs-sticky-height, 0px);
  }
  :host {
    isolation: isolate;
    display: block;
    min-width: 0;
    container-type: inline-size;
  }
  .toolbar,
  .title,
  nav {
    display: flex;
    align-items: center;
  }
  .toolbar {
    justify-content: space-between;
    flex-wrap: wrap;
    gap: var(--wt-space-3);
    margin-block-end: var(--wt-space-4);
  }
  .title {
    gap: var(--wt-space-2);
  }
  .toolbar > div {
    min-width: 0;
    max-width: 100%;
  }
  h2 {
    font-size: var(--wt-font-size-lg);
    margin: var(--wt-space-2) 0 0;
    overflow-wrap: anywhere;
  }
  h1 {
    margin: 0;
    overflow-wrap: anywhere;
  }
  nav {
    gap: var(--wt-space-1);
  }
  nav,
  a {
    color: var(--wt-color-primary-text);
  }
  .intro {
    margin-block: 0 var(--wt-space-4);
    max-inline-size: calc(28 * var(--wt-space-5));
    color: var(--wt-color-text-muted);
  }
  .toolbar .intro {
    margin: 0;
  }
  .read-notice {
    margin-block-end: var(--wt-space-4);
  }
  wt-data-table::part(swatch) {
    display: inline-block;
    flex-shrink: 0;
    inline-size: calc(var(--wt-space-4) - var(--wt-space-1) / 2);
    aspect-ratio: 1;
    margin-inline-end: var(--wt-space-2);
    border-radius: var(--wt-radius-sm);
    vertical-align: middle;
  }
  ${swatchColours}
  wt-data-table::part(department-cell) {
    background: var(--wt-color-bg);
    font-size: var(--wt-font-size-lg);
    padding-block: var(--wt-space-4) var(--wt-space-2);
  }
  wt-data-table:not([phone-rows])::part(department-cell) {
    font-weight: var(--wt-font-weight-bold);
  }
  wt-data-table::part(first-department-cell) {
    padding-block-start: var(--wt-space-2);
  }
  wt-data-table::part(closed-now) {
    margin-inline-start: var(--wt-space-2);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-normal);
  }
  wt-data-table::part(now) {
    display: inline-block;
    margin-inline-start: var(--wt-space-2);
    padding-inline: var(--wt-space-2);
    border-radius: var(--wt-radius-full);
    background: var(--wt-color-primary);
    color: var(--wt-color-on-primary);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
    white-space: nowrap;
  }
  wt-data-table::part(running-name) {
    font-weight: var(--wt-font-weight-bold);
  }
  wt-data-table::part(running-cell),
  wt-data-table::part(tree-row) {
    position: relative;
  }
  wt-data-table::part(now)::before {
    content: "";
    position: absolute;
    inset-block: 0;
    inset-inline-start: 0;
    inline-size: var(--wt-space-1);
    background: var(--wt-color-primary);
    pointer-events: none;
  }
  wt-data-table::part(no-periods) {
    margin-inline-start: var(--wt-space-3);
    font-weight: var(--wt-font-weight-normal);
  }
  wt-data-table::part(no-periods),
  wt-data-table::part(muted) {
    color: var(--wt-color-text-muted);
  }
  wt-data-table::part(hours-line) {
    display: grid;
    grid-template-columns: calc(9 * var(--wt-space-2)) 1fr;
    column-gap: var(--wt-space-1);
  }
  wt-data-table:lang(gl)::part(hours-line),
  wt-data-table:lang(es)::part(hours-line) {
    grid-template-columns: 13ch 1fr;
  }
  wt-data-table::part(hours-label),
  wt-data-table::part(hours-span) {
    white-space: nowrap;
  }
  wt-data-table::part(chips) {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-1);
  }
  wt-data-table:not([phone-rows])::part(chips) {
    max-inline-size: calc(1.25 * var(--wt-cell-name-max-width));
  }
  @container (width >= 900px) {
    wt-data-table:not([phone-rows])::part(chips) {
      min-inline-size: calc(var(--wt-cell-name-max-width) + var(--wt-space-2));
    }
  }
  wt-data-table::part(chip) {
    display: inline-flex;
    align-items: center;
    min-block-size: calc(var(--wt-space-5) + var(--wt-space-1));
    box-sizing: border-box;
    max-inline-size: 100%;
    padding-inline: var(--wt-space-2);
    border: 1px solid var(--wt-color-palette-purple);
    border-radius: var(--wt-radius-full);
    color: var(--wt-color-text);
    text-decoration: none;
    overflow-wrap: anywhere;
  }
  wt-data-table:not([phone-rows])::part(chip) {
    white-space: nowrap;
  }
  wt-data-table::part(set-hours) {
    color: var(--wt-color-primary-text);
    font-weight: var(--wt-font-weight-bold);
    text-decoration: underline;
  }
  wt-data-table::part(set-hours):focus-visible,
  wt-data-table::part(chip):focus-visible,
  a:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }
  ${chipTints}
  ${phoneDepartmentBandStyles}
  wt-data-table::part(period-name) {
    display: inline-flex;
    align-items: baseline;
  }
  wt-data-table[phone-rows]::part(phone-hours),
  wt-data-table[phone-rows]::part(phone-menus) {
    display: block;
  }
  wt-data-table[phone-rows]::part(chips) {
    margin-block-start: var(--wt-space-1);
  }
`;
