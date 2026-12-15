import { css } from "lit";

/* Each component places these under its own selectors: the layer on the full-window popover, the
   surface on the sheet inside it. */

/** Inside `@media (prefers-reduced-motion: no-preference)`. */
const fadeInStyles = css`
  transition: opacity var(--wt-duration-move) ease-out;
  @starting-style {
    opacity: 0;
  }
`;

/** The look of the frost alone, without a fade. */
export const veilStyles = css`
  background: var(--wt-color-veil);
  backdrop-filter: blur(var(--wt-blur-veil));
  @media (prefers-reduced-transparency: reduce) {
    background: var(--wt-color-veil-solid);
    backdrop-filter: none;
  }
`;

/** The frost a sheet draws over what is behind it, fading in. */
export const sheetVeilStyles = css`
  ${veilStyles}
  @media (prefers-reduced-motion: no-preference) {
    ${fadeInStyles}
  }
`;

/** The same frost on the `::backdrop` of a `wt-dialog` holding a sheet, drawn only inside the
 * backdrop's inline padding: masked rather than inset, so a tap beside it still reaches the dialog. */
export const sheetBackdropStyles = css`
  box-sizing: border-box;
  /* Past the line a column opens with, where the sheet is in one. */
  padding-inline: calc(
      var(--wt-dialog-inset-inline-start, 0px) +
        min(var(--wt-dialog-inset-inline-start, 0px), var(--wt-field-line-width))
    )
    0;
  mask: linear-gradient(var(--wt-color-bg), var(--wt-color-bg)) content-box;
  ${sheetVeilStyles}
`;

export const sheetLayerStyles = css`
  --wt-row-actions-bottom: var(--wt-menu-sheet-bottom-offset);
  inset: 0 0 var(--wt-row-actions-bottom) 0;
  height: auto;
  width: auto;
  max-width: none;
  min-width: 0;
  max-height: none;
  padding-block: var(--wt-keyboard-top) var(--wt-keyboard-inset);
  padding-inline: var(--wt-row-actions-sheet-inline-inset, 0px);
  /* Not hidden, which focusing a row would scroll while the sheet is still below the edge. */
  overflow: clip;
  border: 0;
  border-radius: 0;
  background: transparent;
  &::before {
    content: "";
    position: absolute;
    /* Under the sheet, which has no z-index of its own. */
    z-index: -1;
    inset-block: 0;
    inset-inline: var(--wt-row-actions-sheet-inline-inset, 0px);
    margin-inline-start: var(--wt-step-sheet-veil-line);
    margin-block-end: var(--wt-step-sheet-veil-foot);
    ${sheetVeilStyles}
  }
  &[data-in-place]::before {
    transition: none;
  }
  /* The menu it continues, or is a row of, still veils the page. Not display: none, under which the
     fade this one goes on with (carryVeilOn) would not run. */
  &[data-over-menu]::before {
    visibility: hidden;
  }
  &[data-leaving]::before {
    opacity: 0;
    transition-timing-function: ease-in;
  }
`;

export const sheetLayerOpenStyles = css`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  place-items: end center;
`;

export const sheetTopStyles = css`
  border-radius: var(--wt-radius-lg) var(--wt-radius-lg) 0 0;
  box-shadow: var(--wt-menu-sheet-shadow);
  clip-path: var(--wt-step-sheet-shadow-clip);
`;

export const sheetSurfaceStyles = css`
  box-sizing: border-box;
  inline-size: 100%;
  max-inline-size: var(--wt-form-max-width);
  max-height: calc(
    100dvh - var(--wt-keyboard-top) - var(--wt-keyboard-inset) - var(--wt-tap-min) - var(
        --wt-row-actions-bottom
      )
  );
  padding-left: env(safe-area-inset-left);
  padding-right: env(safe-area-inset-right);
  overflow: hidden;
  border: var(--wt-field-line-width) solid var(--wt-color-border);
  border-block-end: 0;
  background: var(--wt-color-surface);
  --wt-form-actions-surface: var(--wt-color-surface);
  ${sheetTopStyles}
`;

/** Only the rows scroll, so the grab handle and heading stay at the sheet's top. */
export const menuSheetRowsStyles = css`
  --wt-sheet-row-divider-width: var(--wt-field-line-width);
  --wt-sheet-row-radius: 0px;
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  /* Inside the scroller, so a long list runs to the sheet's edge and the gap follows its last row. */
  padding-bottom: calc(var(--wt-space-5) + env(safe-area-inset-bottom));
  /* Covers the line under the last row, taking no room (watchLastLine). */
  &[data-ends-in-line]::after {
    content: "";
    position: relative;
    display: block;
    flex: none;
    block-size: var(--wt-field-line-width);
    margin-block-start: calc(-1 * var(--wt-field-line-width));
    background: var(--wt-color-surface);
    pointer-events: none;
  }
`;

export const menuSheetHandleStyles = css`
  content: "";
  flex: none;
  align-self: center;
  width: var(--wt-menu-sheet-handle-width);
  height: var(--wt-menu-sheet-handle-height);
  margin-block: var(--wt-menu-sheet-handle-gap) calc(var(--wt-space-1) / 2);
  border-radius: var(--wt-radius-full);
  background: var(--wt-color-border);
`;

export const menuSheetHeadingStyles = css`
  margin: 0;
  padding-block: var(--wt-menu-sheet-heading-padding-top) var(--wt-space-1);
  padding-inline: var(--wt-menu-row-padding-start);
  color: var(--wt-color-text-muted);
  font-size: var(--wt-font-size-sm);
  font-weight: var(--wt-font-weight-bold);
  letter-spacing: var(--wt-letter-spacing-caps);
  text-transform: uppercase;
`;

/** A line a sheet says above its rows, such as why the box refused; lined up with the row labels. */
export const menuSheetMessageStyles = css`
  margin: 0;
  padding: var(--wt-space-1) var(--wt-menu-row-padding-start) var(--wt-space-2);
  color: var(--wt-color-text);
  font-size: var(--wt-font-size-md);
  font-weight: var(--wt-font-weight-normal);
`;

/** A step's Back button: a chevron, then what the step is about. */
export const menuSheetBackStyles = css`
  display: flex;
  align-items: center;
  align-self: start;
  gap: calc(var(--wt-space-1) * 1.5);
  width: auto;
  min-height: var(--wt-tap-min);
  margin: 0;
  padding: var(--wt-space-2) calc(var(--wt-space-3) + var(--wt-space-1) / 2) 0;
  border: 0;
  background: transparent;
  color: var(--wt-color-primary-text);
  font: inherit;
  font-size: calc((3 * var(--wt-font-size-md) + var(--wt-font-size-lg)) / 4);
  font-weight: var(--wt-font-weight-bold);
  text-align: start;
  cursor: pointer;
`;

/** For the Back button's chevron `wt-icon`. */
export const menuSheetBackIconStyles = css`
  /* The chevron's stroke ends at 11.6 of its 16-unit box; the gap starts there. */
  margin-inline-end: calc(var(--wt-font-size-sm) * (11.6 / 16 - 1));
  color: inherit;
`;

export const stepSheetHeadingStyles = css`
  h2 {
    ${menuSheetHeadingStyles}
  }
  :host([action-sheet]) h2 {
    padding-block-start: var(--wt-menu-sheet-heading-padding-top);
  }
  .back:not(.heading-back) {
    ${menuSheetBackStyles}
  }
  .back:not(.heading-back) wt-icon {
    ${menuSheetBackIconStyles}
  }
  .back:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }
  .heading-row {
    display: flex;
    align-items: center;
    gap: var(--wt-space-1);
    padding: var(--wt-space-2) var(--wt-space-5);
  }
  .heading-row h2 {
    margin: 0;
    padding: 0;
  }
`;

/** Inside `@media (forced-colors: active)`, where the sheet's shadow is not drawn. */
export const menuSheetForcedEdgeStyles = css`
  border-block-start: var(--wt-field-line-width) solid CanvasText;
`;

/** Inside `@media (prefers-reduced-motion: no-preference)`, on a sheet that slides up its own
 * height. */
export const sheetSlideStyles = css`
  transition: translate var(--wt-duration-move) ease-out;
  @starting-style {
    translate: 0 100%;
  }
`;

/** Where a bottom sheet, or a wide panel joined to a bar, slides away to: down its own height and the reach of
 * `--wt-menu-sheet-shadow` above it, so none of the shadow is left at the edge. */
export const sheetGone = css`0 calc(100% + var(--wt-space-6))`;

/** Whole rules for `wt-step-sheet`. A bottom sheet slides up as soon as it is drawn; a wide panel
 * waits hidden (`data-placing`) until it has its place, then moves from `--sheet-from`; a sheet that
 * takes an open one's place (`data-in-place`) does not move, nor does a menu's sheet that stays open
 * under one of its rows' own (`data-covered`). Closed, each goes back the way it came, a sliding one
 * on past its shadow (`data-leaving`, set by `leaveLayer`); a modal one only when Escape closed it. */
export const stepSheetRules = css`
  /* Not visibility, which the sheet over it, in one of its rows, would inherit. */
  :host([data-covered]) .sheet {
    opacity: 0;
  }
  :host([data-sheet-panel]:not([dock-to-bar])) .sheet {
    border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
  }
  /* Over the bar it joins; the layer clips it at the bar, so none falls on that. */
  :host([dock-to-bar][data-sheet-panel]) .sheet {
    box-shadow: var(--wt-menu-sheet-shadow);
  }
  wt-dialog::part(dialog)::backdrop {
    ${sheetBackdropStyles}
    padding-inline: var(--wt-row-actions-sheet-inline-inset, 0px);
    border: 0 solid transparent;
    border-inline-start-width: var(--wt-step-sheet-veil-line);
    border-block-end-width: var(--wt-step-sheet-veil-foot);
  }
  :host(:is([data-centered], [data-form-wide])) wt-dialog::part(dialog) {
    border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
  }
  @media (prefers-reduced-motion: no-preference) {
    wt-dialog[open]::part(dialog) {
      ${sheetSlideStyles}
    }
    :host(:is([data-centered], [data-form-wide])) wt-dialog[open]::part(dialog) {
      ${fadeInStyles}
    }
    wt-dialog::part(dialog) {
      --wt-dialog-leave-translate: ${sheetGone};
    }
    :host(:is([data-centered], [data-form-wide])) wt-dialog::part(dialog) {
      --wt-dialog-leave-translate: none;
      --wt-dialog-leave-opacity: 0;
    }
    :host(:not([modal])) .sheet {
      transition: translate var(--wt-duration-move) ease-out;
      @starting-style {
        translate: 0 100%;
      }
      &[data-leaving] {
        translate: ${sheetGone};
        transition-timing-function: ease-in;
      }
    }
    :host([data-sheet-panel]) .sheet {
      transition-property: translate, opacity;
    }
    :host([dock-to-bar]) .sheet {
      transition-property: translate;
    }
    :host([data-sheet-panel]:not([dock-to-bar], [modal])) .sheet[data-leaving] {
      translate: var(--sheet-from, 0 var(--wt-space-4));
      opacity: 0;
    }
    :host([data-in-place]) .sheet {
      transition: none;
    }
    :host([data-sheet-panel][data-placing]) .sheet {
      transition: none;
      translate: var(--sheet-from, 0 var(--wt-space-4));
    }
  }
`;

/** A small pill inside a sheet: a dish's allergen, an answer's mark. */
export const sheetPillStyles = css`
  padding: calc(var(--wt-space-1) / 2) var(--wt-space-2);
  border-radius: var(--wt-radius-full);
  background: var(--wt-color-sheet-pill);
  color: var(--wt-color-text);
  font-size: var(--wt-font-size-sm);
  font-weight: var(--wt-font-weight-bold);
`;

/** Inside `@media (forced-colors: active)`, where the pill's fill is not drawn; the edge's width
 * comes off the padding, so the pill keeps its size. */
export const sheetPillForcedEdgeStyles = css`
  border: var(--wt-field-line-width) solid CanvasText;
  padding: calc(var(--wt-space-1) / 2 - var(--wt-field-line-width))
    calc(var(--wt-space-2) - var(--wt-field-line-width));
`;
