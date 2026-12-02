import { css } from "lit";

/* Each component places these under its own selectors: the layer on the full-window popover, the
   surface on the sheet inside it. */

export const sheetLayerStyles = css`
  --wt-row-actions-bottom: 0px;
  inset: 0 0 var(--wt-row-actions-bottom) 0;
  height: auto;
  width: auto;
  max-width: none;
  min-width: 0;
  max-height: none;
  --bottom-sheet-inset: max(var(--wt-keyboard-inset), var(--wt-row-actions-bottom-offset));
  padding-block: var(--wt-keyboard-top) var(--bottom-sheet-inset);
  padding-inline: var(--wt-row-actions-sheet-inline-inset, 0px);
  overflow: hidden;
  border: 0;
  border-radius: 0;
  background: var(--wt-color-scrim);
`;

export const sheetLayerOpenStyles = css`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  place-items: end center;
`;

export const menuSheetLayerStyles = css`
  --wt-row-actions-bottom: var(--wt-menu-sheet-bottom-offset);
`;

export const sheetSurfaceStyles = css`
  box-sizing: border-box;
  inline-size: 100%;
  max-inline-size: var(--wt-form-max-width);
  max-height: calc(
    100dvh - var(--wt-keyboard-top) - var(--bottom-sheet-inset) - var(--wt-tap-min) - var(
        --wt-row-actions-bottom
      )
  );
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: var(--wt-space-1);
  padding-right: max(var(--wt-space-1), env(safe-area-inset-right));
  padding-bottom: max(var(--wt-space-1), env(safe-area-inset-bottom));
  padding-left: max(var(--wt-space-1), env(safe-area-inset-left));
  border: 1px solid var(--wt-color-border);
  border-radius: var(--wt-radius-lg) var(--wt-radius-lg) 0 0;
  background: var(--wt-color-surface);
  box-shadow: var(--wt-shadow-2);
`;

/** Over `sheetSurfaceStyles`: rows run to the sheet's edges. */
export const menuSheetSurfaceStyles = css`
  padding: 0 env(safe-area-inset-right) 0 env(safe-area-inset-left);
  overflow: hidden;
  border: 0;
  box-shadow: var(--wt-menu-sheet-shadow);
`;

/** Only the rows scroll, so the grab handle and heading stay at the sheet's top. */
export const menuSheetRowsStyles = css`
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  /* Inside the scroller, so a long list runs to the sheet's edge and the gap follows its last row. */
  padding-bottom: calc(var(--wt-space-5) + env(safe-area-inset-bottom));
`;

/** A `data-sheet-group`: related rows on one rounded surface over the menu sheet ground. */
export const menuSheetGroupStyles = css`
  border-radius: var(--wt-radius-lg);
  background: var(--wt-color-surface);
  overflow: clip;
`;

/** For the surface's `::before`. */
export const menuSheetHandleStyles = css`
  content: "";
  flex: none;
  align-self: center;
  width: var(--wt-menu-sheet-handle-width);
  height: var(--wt-menu-sheet-handle-height);
  margin-block: var(--wt-space-2) calc(var(--wt-space-1) / 2);
  border-radius: var(--wt-radius-full);
  background: var(--wt-color-menu-sheet-handle);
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

/** Inside `@media (forced-colors: active)`, where the sheet's shadow is not drawn. */
export const menuSheetForcedEdgeStyles = css`
  border-block-start: var(--wt-field-line-width) solid CanvasText;
`;

/** Inside `@media (prefers-reduced-motion: no-preference)`, on the open sheet. */
export const sheetEnterStyles = css`
  transition: translate var(--wt-duration-move);
  translate: 0 0;
  @starting-style {
    translate: 0 var(--wt-space-4);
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

/** A Back button a page slots into a menu sheet's rows: it reaches back over the rows' inline
 * padding (`--wt-space-3` in wt-row-actions and wt-step-sheet), to start where a step's own Back does. */
export const menuSheetSlottedBackStyles = css`
  ${menuSheetBackStyles}
  margin-inline-start: calc(-1 * var(--wt-space-3));
`;
