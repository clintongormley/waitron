import { ref } from "lit/directives/ref.js";
import { css, html, nothing, type TemplateResult } from "lit";
import { visuallyHiddenStyles } from "./base-styles.js";
import "./components/wt-icon.js";

/** Keep missing values truthy in error maps without giving them a sentence. */
export const EMPTY_REQUIRED = "empty-required";

export interface InheritedFieldValue {
  value: string;
  suffix?: string;
  inTable?: boolean;
}

export function inheritArrow(widthText?: string): TemplateResult {
  return html`<span class="inherit-cue" aria-hidden="true"
    ><wt-icon name="inherit" size="sm" aria-hidden="true"></wt-icon>${
      widthText ? html`<span class="inherit-width">${widthText}</span>` : nothing
    }</span
  >`;
}

export function inheritedDescription(id: string, value: string, suffix?: string): TemplateResult {
  return html`<span id=${id} class="hint">${value}${suffix ? ` ${suffix}` : ""}</span>`;
}

const ALWAYS_FLOAT = new Set(["date", "time", "datetime-local", "month", "week"]);

/** Whether a field's label rests large in the box or floats small at the top. Focus is CSS's job
 * (`:focus-within`), so it is not an input here. A date or time type always floats, because the
 * browser draws its own format text in an empty one. */
export function fieldLabelState(opts: {
  value: string;
  hint: string;
  placeholder: string;
  type?: string;
}): "rest" | "float" {
  if (opts.value !== "" || opts.hint !== "" || opts.placeholder !== "") return "float";
  return ALWAYS_FLOAT.has((opts.type ?? "").toLowerCase()) ? "float" : "rest";
}

/** The star a required field's label carries; nothing when it is not required. */
export function requiredMarker(required: boolean): TemplateResult | typeof nothing {
  return required
    ? html`<span class="required" part="required-marker" data-required aria-hidden="true">*</span>`
    : nothing;
}

/** The label a field primitive draws inside its box, pointing at the control `forId` names. */
export function fieldLabel(forId: string, label: string, required: boolean): TemplateResult {
  return html`<label class="field-label" for=${forId}
    ><span class="field-label-text">${label}</span>${requiredMarker(required)}</label
  >`;
}

export function groupError(errorId: string | undefined): ReturnType<typeof ref> {
  return ref((group) => {
    if (!group) return;
    if (errorId === undefined) {
      group.removeAttribute("aria-invalid");
      group.removeAttribute("aria-describedby");
      group.removeAttribute("tabindex");
    } else {
      group.setAttribute("aria-invalid", "true");
      group.setAttribute("aria-describedby", errorId);
      group.setAttribute("tabindex", "-1");
    }
  });
}

export const fieldFeedbackStyles = css`
  .required,
  .error {
    color: var(--wt-color-danger);
  }
  .required {
    margin-inline-start: var(--wt-space-1);
  }
  .error {
    contain: inline-size;
    overflow-wrap: anywhere;
    margin: var(--wt-space-1) 0 0;
    font-size: var(--wt-font-size-sm);
  }
`;

/** The filled field box shared by every field primitive: `.field[part=field]` holding a
 * `.field-label` and a `.field-control`, the `.row` that sets it beside a `help` slot, and the
 * `.error` and visually hidden `.hint` paragraphs under it. See design-system.md → Forms. */
export const fieldStyles = css`
  @media (pointer: fine) {
    :host {
      --wt-text-control-font-size: var(--wt-field-text-font-size-fine);
    }
  }
  .field {
    position: relative;
    display: flex;
    align-items: flex-end;
    min-height: var(--wt-field-height);
    background: var(--wt-color-field-fill);
    border-start-start-radius: var(--wt-radius-md);
    border-start-end-radius: var(--wt-radius-md);
    box-shadow: inset 0 calc(-1 * var(--wt-field-line-width)) 0 var(--wt-color-field-underline);
  }
  .field-label {
    position: absolute;
    inset-inline: var(--wt-space-3);
    top: var(--wt-space-2);
    display: flex;
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }
  /* The text takes the ellipsis so a required field's star, after it, is never the part cut. */
  .field-label-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    text-wrap: nowrap;
  }
  .field-label .required {
    flex: none;
  }
  .field[data-label="rest"]:not(:focus-within, [data-active]):not(:has(:autofill)) .field-label {
    top: 50%;
    transform: translateY(-50%);
    font-size: inherit;
  }
  .field-control {
    width: 100%;
    min-width: var(--wt-tap-min);
    min-height: var(--wt-field-height);
    padding: calc(var(--wt-space-3) + var(--wt-font-size-sm)) var(--wt-space-3) var(--wt-space-2);
    border: 0;
    background: transparent;
    color: var(--wt-color-field-value);
    font: inherit;
    text-overflow: ellipsis;
  }
  input.field-control:not([type="file"]),
  textarea.field-control,
  button.field-control {
    font-size: var(--wt-text-control-font-size);
  }
  /* A button control shows no value while its label rests, so its chevron is centred beside the
     label; the padding adds up to the floated one's so the box keeps its height. */
  .field[data-label="rest"]:not([data-compact], :focus-within) button.field-control {
    padding-block: calc((var(--wt-space-3) + var(--wt-font-size-sm) + var(--wt-space-2)) / 2);
  }
  .field-control::placeholder {
    color: var(--wt-color-text-muted);
  }
  .field-control:placeholder-shown:has(+ .inherit-cue) {
    padding-inline-start: calc(var(--wt-space-3) + var(--wt-font-size-sm) + var(--wt-space-1));
  }
  .inherit-cue {
    display: none;
    position: absolute;
    inset-inline-start: var(--wt-space-3);
    inset-block: calc(var(--wt-space-3) + var(--wt-font-size-sm)) var(--wt-space-2);
    align-items: center;
    gap: var(--wt-space-1);
    color: var(--wt-color-text-muted);
    pointer-events: none;
  }
  .inherit-cue wt-icon {
    flex: none;
    color: inherit;
  }
  .field:where([data-compact]) .inherit-cue {
    inset-block: var(--wt-space-2);
  }
  .field-control:placeholder-shown + .inherit-cue {
    display: inline-flex;
  }
  :host([wrap-label]) .field:not([data-compact]) {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto 1fr;
    padding-block-start: 0;
  }
  :host([wrap-label]) .field[data-label]:not([data-compact]) .field-label {
    grid-area: 1 / 1;
    position: relative;
    inset: auto;
    z-index: 1;
    margin: var(--wt-space-2) var(--wt-space-3) 0;
    transform: none;
    font-size: var(--wt-font-size-sm);
  }
  :host([wrap-label]) .field-label {
    display: block;
  }
  :host([wrap-label]) .field-label-text {
    text-wrap: wrap;
    overflow-wrap: anywhere;
  }
  :host([wrap-label]) .field:not([data-compact]) .field-control {
    grid-area: 2 / 1;
    align-self: stretch;
    padding-block-start: 0;
  }
  :host([wrap-label]) .field:not([data-compact]) :is(input, button).field-control {
    min-height: 0;
  }
  :host([wrap-label]) .field:not([data-compact]) .inherit-cue {
    grid-area: 2 / 1;
    position: relative;
    inset: auto;
    align-self: start;
    justify-self: start;
    margin-inline-start: var(--wt-space-3);
  }
  :host([wrap-label]) .field:not([data-compact]) input.field-control + .inherit-cue {
    align-self: stretch;
    padding-block-end: var(--wt-space-2);
  }
  .field-control:autofill {
    background-clip: text;
    -webkit-text-fill-color: var(--wt-color-field-value);
  }
  .field:is(:focus-within, [data-active]) {
    box-shadow: inset 0 calc(-1 * var(--wt-field-line-width-active)) 0 var(--wt-color-primary);
  }
  .field:is(:focus-within, [data-active]) .field-label {
    color: var(--wt-color-field-label-focus);
  }
  .field[data-invalid],
  .field[data-invalid]:focus-within {
    box-shadow: inset 0 calc(-1 * var(--wt-field-line-width-active)) 0 var(--wt-color-danger);
  }
  .field:is([data-invalid], :not([data-boxed])):where(:has(.field-control:focus-visible)) {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }
  .field[data-invalid] .field-label,
  .field[data-invalid]:focus-within .field-label {
    color: var(--wt-color-danger);
  }
  .field[data-disabled] {
    background: var(--wt-color-field-fill-disabled);
    box-shadow: none;
    cursor: not-allowed;
  }
  /* Drawn over the box rather than as its border, so a disabled field keeps the enabled height. */
  .field[data-disabled]::after {
    content: "";
    position: absolute;
    inset-inline: 0;
    bottom: 0;
    border-bottom: var(--wt-field-line-width) dashed var(--wt-color-field-underline);
    pointer-events: none;
  }
  .field[data-disabled] .field-label {
    color: var(--wt-color-text-muted);
  }
  .field[data-disabled] .field-control {
    color: var(--wt-color-text-muted);
    cursor: not-allowed;
  }
  .field[data-disabled] .field-control:autofill {
    -webkit-text-fill-color: var(--wt-color-text-muted);
  }
  .field[data-compact] {
    min-height: var(--wt-tap-min);
  }
  .field[data-compact] .field-control {
    min-height: var(--wt-tap-min);
    padding-block: var(--wt-space-2);
  }
  .field-control:focus-visible {
    outline: none;
  }
  .row {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
  }
  .row > .field {
    flex: 1;
    min-width: 0;
  }
  ${fieldFeedbackStyles}
  .hint {
    ${visuallyHiddenStyles}
  }
  /* A contrast theme deletes box-shadows and repaints the danger colour, so the line is drawn over
     the box (a border would change its height) and thickened to mark an invalid field. */
  @media (forced-colors: active) {
    .field::after {
      content: "";
      position: absolute;
      inset-inline: 0;
      bottom: 0;
      border-bottom: var(--wt-field-line-width) solid CanvasText;
      pointer-events: none;
    }
    .field[data-invalid]::after {
      border-bottom-width: var(--wt-field-line-width-active);
    }
    .field:is(:focus-within, [data-active]) {
      outline: var(--wt-field-line-width-active) solid Highlight;
      outline-offset: calc(-1 * var(--wt-field-line-width-active));
    }
    /* Lifted above the focus outline's bottom band, which would otherwise cover it. */
    .field[data-invalid]:is(:focus-within, [data-active])::after {
      bottom: var(--wt-field-line-width-active);
    }
    .field[data-disabled]::after {
      border-bottom: var(--wt-field-line-width) dashed GrayText;
    }
  }
`;

/** The boxed field box, `.field[data-boxed]`: a border on every side instead of the filled look's
 * fill and bottom line, thicker in primary while focused, in danger when invalid, dashed when
 * disabled. `wt-input`'s outlined look and `wt-combobox`'s boxed look both draw it. A primitive adds
 * it after `fieldStyles` and declares, on its boxed `.field`, `--wt-field-box-fill` (the background)
 * and `--wt-field-box-line-invalid` (an invalid field's border width); the current border width is
 * `--wt-field-box-line`, for the room a primitive gives back so a thicker border moves nothing. A
 * real border rather than a box-shadow, so it survives forced colours. See design-system.md → Forms. */
export const boxedFieldStyles = css`
  .field[data-boxed] {
    --wt-field-box-line: var(--wt-field-line-width);
    align-items: center;
    border: var(--wt-field-box-line) solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-field-box-fill);
  }
  .field[data-boxed],
  .field[data-boxed]:is(:focus-within, [data-invalid]) {
    box-shadow: none;
  }
  .field[data-boxed]::after {
    content: none;
  }
  /* Before the focus rule, so a focused invalid field takes the focused width. */
  .field[data-boxed][data-invalid] {
    --wt-field-box-line: var(--wt-field-box-line-invalid);
  }
  .field[data-boxed]:is(:focus-within, [data-active]) {
    --wt-field-box-line: var(--wt-field-line-width-active);
    border-color: var(--wt-color-primary);
  }
  .field[data-boxed][data-invalid] {
    border-color: var(--wt-color-danger);
  }
  .field[data-boxed][data-disabled] {
    border-style: dashed;
    background: var(--wt-color-field-fill-disabled);
  }
`;
