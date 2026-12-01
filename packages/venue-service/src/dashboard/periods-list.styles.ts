import { css, unsafeCSS } from "lit";
import { PERIOD_COLOUR_TOKENS } from "./period-colour-styles.js";
import { SEASON_TINT_TOKENS } from "./season-tint.js";

const swatchColours = unsafeCSS(
  Object.entries(PERIOD_COLOUR_TOKENS)
    .map(
      ([colour, { fill }]) =>
        `wt-data-table::part(colour-${colour}), [part~="colour-${colour}"] { background: ${fill}; }`,
    )
    .join("\n"),
);
const chipTints = unsafeCSS(
  Object.entries(SEASON_TINT_TOKENS)
    .map(
      ([colour, { tint, onTint, line }]) =>
        `wt-data-table::part(tint-${colour}), [part~="tint-${colour}"] { background: ${tint}; color: ${onTint}; border-color: ${line}; }`,
    )
    .join("\n"),
);

export const periodsListStyles = css`
  :host {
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
  wt-data-table::part(swatch),
  [part~="swatch"] {
    display: inline-block;
    flex-shrink: 0;
    inline-size: calc(var(--wt-space-4) - var(--wt-space-1) / 2);
    aspect-ratio: 1;
    margin-inline-end: var(--wt-space-2);
    border-radius: var(--wt-radius-sm);
    vertical-align: middle;
  }
  ${swatchColours}
  wt-data-table::part(department-cell), .phone-list h2 {
    background: var(--wt-color-bg);
    font-weight: var(--wt-font-weight-bold);
  }
  wt-data-table::part(department-cell) {
    font-size: var(--wt-font-size-lg);
    padding-block: var(--wt-space-4) var(--wt-space-2);
  }
  wt-data-table::part(first-department-cell) {
    padding-block-start: var(--wt-space-2);
  }
  wt-data-table::part(closed-now),
  [part="closed-now"] {
    margin-inline-start: var(--wt-space-2);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-normal);
  }
  wt-data-table::part(now),
  [part="now"] {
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
  wt-data-table::part(muted),
  [part~="muted"] {
    color: var(--wt-color-text-muted);
  }
  wt-data-table::part(hours-line) {
    display: grid;
    grid-template-columns: calc(9 * var(--wt-space-2)) 1fr;
    column-gap: var(--wt-space-1);
  }
  wt-data-table:lang(es)::part(hours-line) {
    grid-template-columns: 13ch 1fr;
  }
  wt-data-table::part(hours-label),
  wt-data-table::part(hours-span),
  [part="hours-span"] {
    white-space: nowrap;
  }
  wt-data-table::part(chips),
  [part="chips"] {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-1);
  }
  wt-data-table::part(chips) {
    max-inline-size: calc(1.25 * var(--wt-cell-name-max-width));
  }
  @container (width >= 900px) {
    wt-data-table::part(chips) {
      min-inline-size: calc(var(--wt-cell-name-max-width) + var(--wt-space-2));
    }
  }
  wt-data-table::part(chip),
  [part~="chip"] {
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
  wt-data-table::part(chip) {
    white-space: nowrap;
  }
  wt-data-table::part(set-hours),
  [part="set-hours"] {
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
  .phone-list {
    display: none;
  }
  @container (width < 600px) {
    .intro,
    wt-data-table {
      display: none;
    }
    .phone-list {
      display: block;
      border: 1px solid var(--wt-color-border);
      border-radius: var(--wt-radius-lg);
      background: var(--wt-color-surface);
    }
    .phone-list section:first-child h2 {
      border-start-start-radius: var(--wt-radius-lg);
      border-start-end-radius: var(--wt-radius-lg);
    }
    .phone-list h2 {
      margin: 0;
      padding: var(--wt-space-2) var(--wt-space-3);
      font-size: var(--wt-font-size-md);
    }
    .phone-list section + section h2 {
      border-block-start: 1px solid var(--wt-color-border);
    }
    .phone-period [part="chips"] {
      margin-block-start: var(--wt-space-1);
    }
    .phone-list ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .phone-period {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      gap: var(--wt-space-1) var(--wt-space-2);
      padding: var(--wt-space-2) var(--wt-space-3) var(--wt-space-3);
      border-block-start: 1px solid var(--wt-color-border);
      overflow-wrap: anywhere;
      font-size: var(--wt-font-size-md);
    }
    .phone-period[data-running] {
      position: relative;
    }
    .phone-period[data-running]::before {
      content: "";
      position: absolute;
      inset-block: 0;
      inset-inline-start: 0;
      inline-size: var(--wt-space-1);
      background: var(--wt-color-primary);
      pointer-events: none;
    }
    .phone-period:has(.phone-title a) {
      cursor: pointer;
    }
    .phone-title {
      display: flex;
      align-items: center;
      min-block-size: var(--wt-tap-min);
      font-size: var(--wt-menu-row-label-size);
      font-weight: var(--wt-font-weight-bold);
    }
    .phone-title a {
      color: var(--wt-color-text);
      text-decoration: none;
    }
    .phone-title a:hover {
      text-decoration: underline;
    }
    .phone-period > :not(.phone-title, wt-row-actions) {
      grid-column: 1 / -1;
    }
    .phone-period wt-row-actions {
      inline-size: var(--wt-tap-min);
    }
    [part="phone-hours"],
    [part="phone-menus"],
    [part="phone-empty"] {
      color: var(--wt-color-text-muted);
      font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
    }
    [part="phone-hours"]:empty {
      display: none;
    }
    [part="phone-empty"] {
      margin: 0;
      padding: var(--wt-space-3);
    }
  }
`;
