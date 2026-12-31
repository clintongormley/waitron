import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { EMPTY_REQUIRED, fieldLabel, fieldStyles } from "@waitron/ui-core/field-styles";
import { formatDecimalInput, parseDecimalInput } from "@waitron/ui-core/decimal-input";
import { baseStyles } from "../base-styles.js";
import { delegatesFocusShadowRootOptions, dispatchWtChange, uniqueId } from "../interactive.js";
import "./wt-icon.js";

/**
 * A number field with − and + buttons. `value` is text, and typing emits exactly what
 * was typed — never a clamped number — so the form's own validation sees a typed 0, a blank or a
 * non-number. The buttons draw the `minus` and `plus` icons, which the consuming app registers.
 */
@customElement("wt-number-stepper")
export class WtNumberStepper extends LitElement {
  static override shadowRootOptions = delegatesFocusShadowRootOptions;

  static override styles = [
    baseStyles,
    fieldStyles,
    css`
      :host {
        display: inline-grid;
        max-width: var(--wt-field-max-width);
      }

      .error {
        contain: none;
      }

      .control {
        position: relative;
        display: grid;
        grid-template-columns: minmax(var(--wt-stepper-field-width), max-content);
        grid-auto-flow: column;
        column-gap: var(--wt-space-2);
        align-items: center;
      }

      /* .control can be wider than the field (a stretching parent, a long error), so a help-mode
         badge is placed in the field's grid cell, which makes that cell its containing block. Both
         lines are given: an absolutely positioned item's auto line is the container's edge. */
      ::slotted([mode="help-mode"]) {
        grid-column: 1 / 2;
        grid-row: 1 / 2;
      }

      .field {
        /* A row aligned by baseline must line up the number text, not a button. */
        align-self: baseline;
        display: grid;
        grid-template-columns: var(--wt-stepper-button-width) 1fr var(--wt-stepper-button-width);
        align-items: stretch;
      }

      /* The sizing copy is hidden rather than clipped: Chromium exposes clipped generated text
         to the accessibility tree. */
      .field::before {
        content: attr(data-label-text);
        order: 1;
        grid-column: 1 / -1;
        grid-row: 1;
        height: 0;
        overflow: hidden;
        visibility: hidden;
        font-size: var(--wt-font-size-sm);
        padding-inline: var(--wt-space-2);
      }

      .field[data-label-required]::before {
        content: attr(data-label-text) "*";
        padding-inline-end: calc(var(--wt-space-2) + var(--wt-space-1));
      }

      .field-label {
        inset-inline: var(--wt-space-2);
      }

      .field-control {
        grid-column: 1 / -1;
        grid-row: 1;
        width: 0;
        min-width: 100%;
        box-sizing: border-box;
        padding-inline: var(--wt-stepper-button-width);
        text-align: center;
      }

      .number-with-unit {
        grid-column: 2;
        grid-row: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--wt-space-1);
        min-inline-size: 0;
      }

      .number-with-unit .field-control {
        inline-size: max(4ch, var(--wt-space-6));
        min-inline-size: 1ch;
        max-inline-size: 100%;
        padding-inline: 0;
        text-align: end;
      }

      .number-with-unit .field-control[inputmode="decimal"] {
        inline-size: max(5ch, var(--wt-space-6));
      }

      .unit {
        color: var(--wt-color-text-muted);
        text-wrap: nowrap;
        padding-block: calc(var(--wt-space-3) + var(--wt-font-size-sm)) var(--wt-space-2);
      }

      .field[data-compact] .unit {
        padding-block: var(--wt-space-2);
      }

      button {
        grid-row: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--wt-stepper-button-width);
        margin-block-start: calc(var(--wt-space-3) + var(--wt-font-size-sm));
        /* The hover tint stops short of the box's bottom line, which stays whole. */
        padding: 0 0 var(--wt-field-line-width-active);
        background-clip: content-box;
        border: 0;
        background-color: transparent;
        color: var(--wt-color-primary);
        font: inherit;
        cursor: pointer;
      }

      .field[data-compact] button {
        margin-block-start: 0;
      }

      button[data-step="-1"] {
        grid-column: 1;
      }

      button[data-step="1"] {
        grid-column: 3;
      }

      button:not(:disabled):hover {
        background-color: var(--wt-color-stepper-button);
      }

      /* wt-icon's own styles set the text colour, which would win over the button's. */
      button wt-icon {
        color: inherit;
      }

      button:disabled wt-icon {
        opacity: var(--wt-opacity-disabled);
      }

      button:disabled {
        cursor: not-allowed;
      }
    `,
  ];

  @property({ type: Number }) step: 1 | 0.5 = 1;
  @property({ attribute: "decimal-locale" }) decimalLocale = "en";
  @property() value = "";
  @property() unit = "";
  @property() label = "";
  @property() name = "";
  @property({ type: Number }) min = 0;
  @property({ type: Number }) max: number | null = null;
  @property() placeholder = "";
  @property() error = "";
  @property() hint = "";
  @property({ type: Boolean, reflect: true }) required = false;
  @property({ type: Boolean, reflect: true }) invalid = false;
  @property({ type: Boolean, reflect: true }) disabled = false;
  @property({ type: Boolean, attribute: "hide-label" }) hideLabel = false;
  /** − on any finite number at or below `min`, a fraction included, clears the box to blank. */
  @property({ type: Boolean }) clearable = false;
  /** Each is given `label`, naming the button after its field. */
  @property({ attribute: false }) decreaseLabel: (label: string) => string = (label) =>
    `Decrease ${label}`;
  @property({ attribute: false }) increaseLabel: (label: string) => string = (label) =>
    `Increase ${label}`;

  private readonly generatedInputId = uniqueId("wt-number-stepper");
  private readonly errorId = uniqueId("wt-number-stepper-error");
  private readonly hintId = uniqueId("wt-number-stepper-hint");
  private readonly unitId = uniqueId("wt-number-stepper-unit");

  private current(): number | null {
    if (this.step === 0.5) {
      const decimal = parseDecimalInput(this.value);
      return decimal !== null && Number.isFinite(Number(decimal)) ? Number(decimal) : null;
    }
    const n = Number(this.value);
    return this.value.trim() === "" || !Number.isInteger(n) ? null : n;
  }

  private clears(): boolean {
    const n = this.step === 0.5 ? this.current() : Number(this.value);
    return (
      n !== null &&
      this.clearable &&
      this.value.trim() !== "" &&
      Number.isFinite(n) &&
      n <= this.min
    );
  }

  private adjust(delta: -1 | 1, event: Event): void {
    // Stopped here as well as in dispatchWtChange: a press that changes nothing emits nothing, and
    // its click must not reach a click handler outside either.
    event.stopPropagation();
    const current = this.current();
    if (delta === -1 && this.clears()) {
      this.value = "";
      dispatchWtChange(this, event, { value: this.value });
      return;
    }
    if (current === null && delta === -1) return;
    const max = this.max ?? Number.POSITIVE_INFINITY;
    const round = delta === 1 ? Math.floor : Math.ceil;
    const target = current === null ? this.step : (round(current / this.step) + delta) * this.step;
    const next = Math.min(Math.max(target, this.min), max);
    if (next === current) return;
    this.value = this.display(String(next));
    dispatchWtChange(this, event, { value: this.value });
  }

  private display(value: string): string {
    return this.step === 0.5 ? formatDecimalInput(value, this.decimalLocale) : value;
  }

  private onInput(event: Event): void {
    this.value = (event.target as HTMLInputElement).value;
    dispatchWtChange(this, event, { value: this.value });
  }

  override render() {
    const current = this.current();
    const hasMessage = this.error !== "" && this.error !== EMPTY_REQUIRED;
    const hasHint = this.hint !== "";
    const describedBy = [
      ...(this.unit ? [this.unitId] : []),
      ...(hasHint ? [this.hintId] : []),
      ...(hasMessage ? [this.errorId] : []),
    ];
    const inputId = this.name || this.generatedInputId;
    const atMin = !this.clears() && (current === null || current <= this.min);
    const atMax = this.max !== null && current !== null && current >= this.max;
    const showLabel = this.label !== "" && !this.hideLabel;
    const invalid = this.invalid || this.error !== "";
    const input = html`
      <input
        class="field-control"
        id=${inputId}
        name=${this.name || nothing}
        .value=${this.shadowRoot?.activeElement?.matches("input") ? this.value : this.display(this.value)}
        inputmode=${this.step === 0.5 ? "decimal" : "numeric"}
        @blur=${() => this.requestUpdate()}
        placeholder=${this.placeholder || this.hint || nothing}
        ?required=${this.required}
        ?disabled=${this.disabled}
        aria-label=${this.hideLabel && this.label ? this.label : nothing}
        aria-invalid=${invalid}
        aria-describedby=${describedBy.length ? describedBy.join(" ") : nothing}
        @input=${this.onInput}
      />
    `;
    return html`
      <div class="control">
        <div
          class="field"
          part="field"
          data-label="float"
          ?data-invalid=${invalid}
          ?data-disabled=${this.disabled}
          ?data-compact=${!showLabel}
          data-label-text=${showLabel ? this.label : nothing}
          ?data-label-required=${showLabel && this.required}
        >
          ${showLabel ? fieldLabel(inputId, this.label, this.required) : nothing}
          ${
            this.unit
              ? html`<div class="number-with-unit">
                  ${input}<span id=${this.unitId} class="unit" part="unit">${this.unit}</span>
                </div>`
              : input
          }
          <button
            type="button"
            data-step="-1"
            aria-label=${this.decreaseLabel(this.label)}
            ?disabled=${this.disabled || atMin}
            @click=${(event: Event) => this.adjust(-1, event)}
          >
            <wt-icon name="minus"></wt-icon>
          </button>
          <button
            type="button"
            data-step="1"
            aria-label=${this.increaseLabel(this.label)}
            ?disabled=${this.disabled || atMax}
            @click=${(event: Event) => this.adjust(1, event)}
          >
            <wt-icon name="plus"></wt-icon>
          </button>
        </div>
        <slot name="help"></slot>
      </div>
      ${hasHint ? html`<p id=${this.hintId} class="hint" data-hint>${this.hint}</p>` : nothing}
      ${hasMessage ? html`<p id=${this.errorId} class="error" data-error>${this.error}</p>` : nothing}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-number-stepper": WtNumberStepper;
  }
}
