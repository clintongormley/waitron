import { css, html } from "lit";

export const tabMarkStyles = css`
  .tab-dot-slot {
    display: grid;
    position: relative;
    inline-size: calc(var(--wt-space-4) + var(--wt-space-3) / 2);
    block-size: calc(var(--wt-space-4) + var(--wt-space-3) / 2);
    place-items: center;
    margin-inline-end: var(--wt-space-2);
  }
  .tab-dot-slot .station-dot {
    position: absolute;
  }
  .tab-dot-slot .station-dot:is(.age-overdue, .age-forgotten) {
    inline-size: var(--wt-space-3);
    block-size: var(--wt-space-3);
    background: var(--wt-color-danger);
  }
  .tab-dot-slot .station-dot.age-forgotten {
    box-sizing: content-box;
    border: var(--wt-field-line-width-active) solid var(--wt-color-danger);
    padding: calc(var(--wt-space-3) / 4);
    background:
      linear-gradient(var(--wt-color-danger), var(--wt-color-danger)) content-box,
      var(--wt-color-tab-danger-tint) padding-box;
  }
  .tab-edge {
    position: absolute;
    display: none;
    box-sizing: content-box;
    inset-block: 0;
    block-size: auto;
    padding-bottom: var(--wt-space-2);
    background: var(--wt-color-bg);
    margin: 0;
    pointer-events: none;
  }
  .tab-edge.left {
    left: 0;
    padding-left: var(--wt-space-1);
    padding-right: var(--wt-space-2);
    border-right: 1px solid var(--wt-color-border);
  }
  .tab-edge.right {
    right: 0;
    padding-right: var(--wt-space-1);
    padding-left: var(--wt-space-2);
    border-left: 1px solid var(--wt-color-border);
  }
  .tab-dot-slot[data-edge] :is(.age-overdue, .age-forgotten) {
    visibility: hidden;
  }
  .station-tabs:has([data-edge="left"] :is(.age-overdue, .age-forgotten)) .tab-edge.left,
  .station-tabs:has([data-edge="right"] :is(.age-overdue, .age-forgotten)) .tab-edge.right {
    display: grid;
  }
  .tab-edge .station-dot {
    position: static;
    display: none;
  }
  .station-tabs:has([data-edge="left"] .age-forgotten) .tab-edge.left .age-forgotten,
  .station-tabs:has([data-edge="right"] .age-forgotten) .tab-edge.right .age-forgotten,
  .station-tabs:has([data-edge="left"] .age-overdue):not(:has([data-edge="left"] .age-forgotten))
    .tab-edge.left
    .age-overdue,
  .station-tabs:has([data-edge="right"] .age-overdue):not(:has([data-edge="right"] .age-forgotten))
    .tab-edge.right
    .age-overdue {
    display: block;
  }
`;

export function tabEdges(strong = "age-forgotten") {
  return ["left", "right"].map(
    (edge) =>
      html`<span slot="actions" aria-hidden="true" class=${`tab-dot-slot tab-edge ${edge}`}>
        <span class="station-dot age-overdue"></span>
        <span class=${`station-dot ${strong}`}></span>
      </span>`,
  );
}
