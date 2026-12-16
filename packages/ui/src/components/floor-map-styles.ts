import { css } from "lit";

export const floorMapStyles = css`
  :host {
    display: block;
    position: relative;
    isolation: isolate;
    overflow: clip;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    background-color: var(--wt-color-surface);
  }

  .drag-bin {
    position: absolute;
    inset-inline: 0;
    inset-block-end: 0;
    z-index: 5;
    pointer-events: none;
  }

  button[part="table"] {
    position: absolute;
    display: flex;
    align-items: center;
    justify-content: center;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    font: inherit;
    pointer-events: none;
  }

  button[part="table"]:focus-visible {
    z-index: 3;
  }

  [part="shape"] {
    position: absolute;
    border: 1px solid var(--wt-color-field-line);
    border-radius: var(--wt-radius-sm);
    pointer-events: auto;
  }

  [part="shape"]:where(:not([data-fill="free"], [data-fill="plain"])) {
    border-color: var(--wt-floor-map-filled-line, var(--wt-color-field-line));
  }

  [part="shape"][data-outline="clearing"] {
    border: var(--wt-space-1) dashed var(--wt-color-warning);
  }

  /* Out to the dashes' outer edge, so the ring does not paint over them. */
  [part="shape"][data-outline="clearing"] .pulse {
    inset: calc(var(--wt-space-1) * -1);
  }

  [part="table"][data-held] [part="shape"] {
    border-color: var(--wt-color-primary);
    box-shadow: inset 0 0 0 1px var(--wt-color-primary);
  }

  [part="table"][data-held] [part="shape"][data-outline="clearing"] {
    border-color: var(--wt-color-warning);
  }

  [part="table"][data-held]:not([data-merge]) [part="shape"],
  [part="table"][data-held][data-merge],
  [part="table"][data-drop-target]:not([data-merge]) [part="shape"],
  [part="table"][data-drop-target][data-merge] {
    outline: var(--map-selection, var(--wt-selected-ring));
    outline-offset: var(--map-selection-offset, var(--wt-focus-offset));
  }

  /* With keyboard focus the button's outline is the focus ring, and it goes past the selected ring
     (a merge's moves to ::after): right only while the selected ring is no wider than
     --wt-focus-offset. It comes after the merge's selected-ring rule above, which has the same
     specificity. */
  [part="table"][data-held]:focus-visible {
    outline: var(--map-focus, var(--wt-focus-ring));
    outline-offset: var(--map-focus-offset, calc(var(--wt-focus-offset) * 2));
  }

  [part="table"][data-held][data-merge]:focus-visible::after {
    content: "";
    position: absolute;
    inset: 0;
    outline: var(--map-selection, var(--wt-selected-ring));
    outline-offset: var(--map-selection-offset, var(--wt-focus-offset));
    pointer-events: none;
  }

  @media (forced-colors: active) {
    :host {
      /* Leave space between the pulse, selection and focus, even when they share a colour. */
      --map-selection: calc(var(--wt-space-1) / 2) dashed Highlight;
      --map-selection-offset: calc(var(--wt-space-1) * 1.5);
      --map-focus: var(--pointer-focus-ring, calc(var(--wt-space-1) / 2) solid Highlight);
      --map-focus-offset: calc(var(--wt-space-1) * 2.5);
    }

    [part="table"]:focus-visible {
      outline: var(--map-focus);
      outline-offset: var(--map-selection-offset);
    }

    [part="table"][data-drop-target]:focus-visible {
      outline: var(--map-focus);
      outline-offset: var(--map-focus-offset);
    }

    [part="table"][data-drop-target][data-merge]:focus-visible::after {
      content: "";
      position: absolute;
      inset: 0;
      outline: var(--map-selection);
      outline-offset: var(--map-selection-offset);
      pointer-events: none;
    }
  }

  /* The held outline clears the allergy marks. The highlighted target keeps its caption legible. */
  [part="table"][data-held] {
    z-index: 3;
  }

  [part="table"][data-drop-target] {
    z-index: 4;
  }

  [part="ghost"],
  [part="drag-link"] {
    position: absolute;
    z-index: 3;
    pointer-events: none;
  }

  [part="links"] {
    position: absolute;
    pointer-events: none;
  }

  [part="links"] line {
    stroke: var(--wt-color-field-line);
    stroke-width: 1px;
  }

  [part="ghost"],
  [part="table"][data-moving] {
    opacity: 0.5;
  }

  /* The moving outline stays visible over the target without covering its name or hit area. */
  .plan:has(> [data-drop-target]) > :is([data-moving], [part="ghost"]) {
    z-index: 5;

    [part="shape"] {
      background: transparent;
      outline: var(--map-selection, var(--wt-selected-ring));
      pointer-events: none;
    }

    :is([part="allergy"], [part="unsent"], .ring, .pulse) {
      visibility: hidden;
    }
  }

  [part="ghost"] [part="shape"] {
    pointer-events: none;
  }

  [part="drag-link"],
  [part="links"] {
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
  }

  [part="drag-link"] line {
    stroke: var(--wt-color-primary);
    stroke-width: 1px;
  }

  [part="shape"][data-shape="round"] {
    border-radius: 50%;
  }

  [part="allergy"],
  [part="unsent"] {
    position: absolute;
    z-index: 2;
    top: 0;
    left: 0;
    display: grid;
    place-items: center;
    width: var(--wt-space-5);
    height: var(--wt-space-5);
    border: calc(var(--wt-space-1) / 2) solid var(--wt-color-surface);
    border-radius: 50%;
    background-color: var(--wt-color-danger);
    color: var(--wt-color-on-danger);
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-bold);
    transform: translate(-50%, -50%);
    pointer-events: none;
  }
  [part="unsent"] {
    z-index: 1;
    left: auto;
    --pencil-size: var(--wt-floor-pencil-size, calc(var(--wt-space-1) * 6.5));
    --pencil-clearance: calc(var(--pencil-size) / 2 + var(--wt-space-3) / 2);
    --pencil-inset: min(0px, 50% - var(--pencil-clearance));
    top: var(--pencil-inset);
    right: var(--pencil-inset);
    transform: translate(50%, -50%);
    width: var(--pencil-size);
    height: var(--pencil-size);
    background-color: var(--wt-color-surface);
    border-color: var(--wt-color-field-line);
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-sm);
  }
  [part="unsent"] wt-icon {
    width: var(--wt-floor-pencil-icon, var(--wt-font-size-md));
    height: var(--wt-floor-pencil-icon, var(--wt-font-size-md));
  }
  [part="unsent"][data-turned] {
    top: min(0px, 50% - var(--pencil-clearance) - 1px);
    right: 50%;
  }
  [part="unsent"][data-round] {
    --pencil-inset: min(14.645%, 50% - var(--pencil-clearance));
  }
  [data-swipe-preview] {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    translate: 100%;
    pointer-events: none;
  }
  [data-preview-previous] {
    translate: -100%;
  }
  [data-swipe-preview] wt-floor-map {
    inline-size: 100%;
    block-size: 100%;
    background: transparent;
  }
`;
