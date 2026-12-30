import { css } from "lit";

export const staffingGridStyles = css`
  .scroll {
    scroll-snap-type: x mandatory;
    scroll-padding-inline-start: var(--times-width);
  }
  .scroll.per-date {
    scroll-padding-inline-start: 0;
  }
  :host([data-overflow="start"]) .scroll,
  :host([data-overflow="both"]) .scroll {
    --fade-start: var(--wt-space-3);
  }
  :host([data-overflow="end"]) .scroll,
  :host([data-overflow="both"]) .scroll {
    --fade-end: var(--wt-space-3);
  }
  .layout {
    width: 100%;
    min-width: var(--staffing-min-width);
  }
  /* The browser pans across days while the painter owns vertical strokes. */
  .day {
    touch-action: pan-x;
  }
  .layout > .day,
  .dated-column {
    scroll-snap-align: start;
  }
  .block,
  .preview {
    --lane-width: calc(100% / var(--lanes));
    --lane-gap: clamp(0px, calc(var(--lane-width) - var(--wt-tap-min)), var(--wt-space-1));
    position: absolute;
    z-index: 1;
    inset-inline-start: calc(var(--lane) * var(--lane-width) + var(--lane-gap) / 2);
    inline-size: calc(var(--lane-width) - var(--lane-gap));
    box-sizing: border-box;
    border: 0;
    border-radius: var(--wt-radius-sm);
    padding: 0 var(--wt-space-1);
    text-align: start;
    font: inherit;
    font-size: var(--wt-font-size-sm);
    overflow: hidden;
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
  }
  .block:not([data-colour]) {
    background: var(--wt-color-palette-grey);
    color: var(--wt-color-on-palette-grey);
  }
  .block[data-colour],
  .preview[data-colour] {
    background: var(--period-fill);
    color: var(--period-on-fill);
  }
  /* A line that does not fit wraps out of sight rather than being cut: one below the block's
     foot into a column past its end edge, and text too wide for its line onto that line's
     hidden second row. Each leads with an empty item, so even the first line can wrap away. */
  .block {
    display: flex;
    flex-flow: column wrap;
    align-content: flex-start;
    padding: 0;
    line-height: 1.25;
    font-variant-numeric: tabular-nums;
    border: 1px solid var(--wt-color-border);
  }
  .block::before {
    content: "";
    inline-size: 100%;
  }
  .block .text {
    display: flex;
    flex-wrap: wrap;
    box-sizing: border-box;
    inline-size: 100%;
    block-size: 1lh;
    padding-inline: calc(var(--wt-space-1) / 2);
    overflow: hidden;
    white-space: nowrap;
    pointer-events: none;
  }
  .block .text::before {
    content: "";
    block-size: 100%;
  }
  /* The times wrap out of sight together when the block has room for only one of them. */
  .block-times {
    flex: none;
    inline-size: 100%;
  }
  .block[data-colour] {
    border-color: transparent;
  }
  .block.inherited {
    background: var(--wt-color-surface);
    border: 1px dashed var(--wt-color-border);
    color: var(--wt-color-text);
  }
  div.block.inherited {
    pointer-events: none;
  }
  .block.inherited::after {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
    background: var(--period-fill, var(--wt-color-border));
    opacity: calc(var(--wt-opacity-disabled) / 2);
  }
  button.block {
    cursor: pointer;
  }
  button.block:focus-visible,
  button.block[data-picked],
  button.block[aria-expanded="true"] {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
    z-index: 2;
  }
  button.block[data-picked],
  button.block[aria-expanded="true"] {
    outline: var(--wt-state-outline);
  }
  .block .name {
    font-weight: var(--wt-font-weight-bold);
  }
  /* At most a quarter of the block, so a short block keeps both edges and a body to click. */
  .edge {
    position: absolute;
    inset-inline: 0;
    block-size: min(var(--wt-space-2), 25%);
    cursor: ns-resize;
  }
  .edge[data-edge="start"] {
    inset-block-start: 0;
  }
  .edge[data-edge="end"] {
    inset-block-end: 0;
  }
  .preview {
    border: 2px dashed var(--wt-color-text);
    pointer-events: none;
    z-index: 3;
  }
  .guide {
    position: absolute;
    box-sizing: border-box;
    border-block: 1px solid var(--wt-color-border);
    border-inline-end: 1px solid var(--wt-color-border);
    overflow: hidden;
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
    line-height: 1.25;
    font-variant-numeric: tabular-nums;
    padding: calc(var(--wt-space-1) / 2);
    pointer-events: none;
  }
  .guide::before {
    content: "";
    position: absolute;
    inset: 0;
    background: var(--period-fill);
    opacity: calc(var(--wt-opacity-disabled) / 4);
  }
  .guide * {
    pointer-events: none;
  }
  .guide-label {
    position: relative;
    display: block;
    inline-size: fit-content;
    max-inline-size: 100%;
    overflow-wrap: anywhere;
  }
  .guide-label[data-covered] {
    visibility: hidden;
  }
  .guide-department {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .guide-empty {
    position: absolute;
    inset-block-start: var(--wt-space-1);
    inset-inline: var(--wt-space-1);
    text-align: end;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    pointer-events: none;
  }
  .follows {
    display: block;
    font-weight: var(--wt-font-weight-normal);
    color: var(--wt-color-text-muted);
    white-space: normal;
  }
  .menu .fields {
    display: flex;
    align-items: flex-start;
    gap: var(--wt-space-2);
  }
  .menu .fields wt-combobox {
    flex: 1;
    min-inline-size: calc(var(--wt-space-6) * 5);
  }
  .menu wt-form-actions {
    margin-block-start: var(--wt-space-2);
  }
  .menu wt-form-actions wt-button {
    width: auto;
  }
  /* The editor is only as wide as its content, so Save keeps its distance from Delete here. */
  [data-test="delete-block"] {
    margin-inline-end: var(--wt-space-4);
  }
`;
