import { css, html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { visuallyHiddenStyles } from "@waitron/ui";
import { fill, t } from "../i18n/t.js";
import { quantityLabel } from "../state/order-line.js";
import type { OrderLine } from "../state/working-order.js";
import { quantityText } from "./dish-format.js";
import { lineProductName } from "./product-name.js";
import { draftOnlyStyles, draftDishChoices, isCounted } from "./draft-row.js";
import { GRIP_WIDTH } from "./row-text.js";

/**
 * The row as staff read it — dish, quantity, guest and second line — since the box sits outside
 * the row's own button.
 */
export function draftSelectLabel(line: OrderLine, guest: string | undefined): string {
  const quantity = isCounted(line) ? `×${quantityText(line.quantity)}` : quantityLabel(line);
  return [
    t("table.select_line"),
    `${lineProductName(line.product)} ${quantity}`,
    ...(guest === undefined ? [] : [guest]),
    ...draftDishChoices(line),
    ...(line.note === undefined ? [] : [line.note]),
  ].join(" · ");
}

/** The selection box's drawing, for the button the screen puts in `lead-<n>`. */
export function draftSelectBox(selected: boolean | "mixed"): TemplateResult {
  return html`<span
    class="draft-select-box"
    aria-hidden="true"
    ?data-ticked=${Boolean(selected)}
    ?data-mixed=${selected === "mixed"}
    >${selected === true ? html`<wt-icon name="check"></wt-icon>` : nothing}</span
  >`;
}

export function courseSelectBox(
  name: string,
  count: number,
  total: number,
  disabled: boolean,
  toggle: () => void,
): TemplateResult {
  const checked = count === total;
  const mixed = count > 0 && !checked;
  return html`<label class="draft-course-select">
    <input
      type="checkbox"
      name="select-course"
      aria-label=${fill(t("table.select_course"), { name })}
      .checked=${live(checked)}
      .indeterminate=${live(mixed)}
      ?disabled=${disabled}
      @change=${toggle}
    />
    ${draftSelectBox(mixed ? "mixed" : checked)}
  </label>`;
}

export const rowSelectionStyles = css`
  .draft-select-box {
    display: grid;
    place-items: center;
    box-sizing: border-box;
    width: var(--wt-space-5);
    height: var(--wt-space-5);
    border: 2px solid var(--wt-color-text-muted);
    border-radius: calc(var(--wt-radius-sm) * 1.5);
    background: transparent;
    translate: var(--draft-select-nudge, 0) 0;
  }
  .draft-select-box[data-ticked] {
    border-color: var(--wt-color-primary);
    background: var(--wt-color-primary);
  }
  .draft-select-box wt-icon {
    color: var(--wt-color-on-primary);
  }
  .draft-select-box[data-mixed]::before {
    content: "";
    inline-size: var(--wt-space-3);
    block-size: var(--wt-field-line-width-active);
    border-radius: var(--wt-radius-full);
    background: var(--wt-color-on-primary);
  }
  @media (forced-colors: active) {
    .draft-select-box[data-mixed]::before {
      background: CanvasText;
    }
  }
  /* At rest the box is the keyboard's way in: hidden until it has keyboard focus, then drawn
     over the grip. */
  .draft-row-select[data-until-focused]:not(:focus-visible) {
    ${visuallyHiddenStyles}
  }
  .draft-row-select[data-until-focused]:focus-visible {
    position: absolute;
    inset-block: 0;
    /* Centred on the grip, so the box's ring stays clear of the quantity. */
    inset-inline-start: calc((${GRIP_WIDTH} - var(--wt-tap-min)) / 2);
    width: var(--wt-tap-min);
    z-index: 1;
    justify-items: center;
    padding-inline-start: 0;
  }
  .draft-row-select,
  .draft-row-split {
    display: grid;
    place-items: center;
    min-height: var(--wt-tap-min);
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--wt-color-text-muted);
    font: inherit;
    cursor: pointer;
  }
  .draft-row-select:focus-visible {
    outline: none;
  }
  .draft-row-select:focus-visible .draft-select-box {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }
  .draft-course-header {
    position: relative;
  }
  .draft-course-header:has(> .draft-course-select) > wt-course-heading {
    padding-inline-start: calc(${GRIP_WIDTH} + var(--wt-space-4));
  }
  .draft-course-header:has(> .draft-course-select) > [data-draft-course-grip] {
    /* The checkbox takes the grip's place without changing the row's height. */
    visibility: hidden;
  }
  .draft-course-select {
    position: absolute;
    z-index: 1;
    inset-inline-start: 0;
    inset-block-start: 50%;
    transform: translateY(-50%);
    display: grid;
    align-items: center;
    box-sizing: border-box;
    padding-inline-start: var(--wt-space-2);
    inline-size: var(--wt-tap-min);
    block-size: var(--wt-tap-min);
    cursor: pointer;
  }
  .draft-course-select:has(input:disabled) {
    cursor: default;
  }
  .draft-course-select input {
    position: absolute;
    inset: 0;
    inline-size: 100%;
    block-size: 100%;
    margin: 0;
    opacity: 0;
    cursor: inherit;
  }
  .draft-course-select .draft-select-box {
    pointer-events: none;
  }
  .draft-course-select:has(input:focus-visible) .draft-select-box {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }
`;

export const draftRowSlotStyles = css`
  ${rowSelectionStyles}
  ${draftOnlyStyles}
`;
