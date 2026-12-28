import { LitElement, type PropertyValues, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import { EMPTY_REQUIRED } from "@waitron/ui-core/field-styles";
import { baseStyles } from "../base-styles.js";
import "./wt-stepper.js";

/** A "how many" line: the caller's label at the start and `wt-stepper`'s box at the end.
 * Each step sends `wt-count-change` with `{ value }`, `null` when cleared; the stepper's own
 * `wt-change` stops here. `--wt-count-row-inset` sets the space from its edges, the menu row's by
 * default. The page owns `value`: a step it does not take is undrawn. An `error` sets
 * `aria-invalid` on the host, where `focusFirstInvalid` looks. The stepper's group cannot carry
 * `aria-required`, so `required` is announced as its description, `requiredLabel`, until a
 * written error takes that place. */
@customElement("wt-count-row")
export class WtCountRow extends LitElement {
  static override shadowRootOptions = { ...LitElement.shadowRootOptions, delegatesFocus: true };

  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      .row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: var(--wt-space-3);
        padding: calc(var(--wt-space-1) * 1.5)
          var(--wt-count-row-inset, var(--wt-menu-row-padding-start)) var(--wt-space-3);
        color: var(--wt-color-text);
        font-size: calc((3 * var(--wt-font-size-md) + var(--wt-font-size-lg)) / 4);
      }
      :host([aria-invalid]) wt-stepper {
        --wt-stepper-round-border: var(--wt-color-danger);
      }
      :host([aria-invalid]) wt-stepper::part(stepper) {
        border-color: var(--wt-color-danger);
      }
      :host([aria-invalid]) [part="label"],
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
        margin: 0;
        padding: 0 var(--wt-count-row-inset, var(--wt-menu-row-padding-start)) var(--wt-space-3);
        font-size: var(--wt-font-size-sm);
      }
    `,
  ];

  @property({ type: Number }) value: number | null = 0;
  @property({ type: Number }) min = 0;
  @property({ type: Number }) max: number | null = null;
  @property() label = "";
  @property() variant: "box" | "round" = "box";
  @property() error = "";
  @property({ type: Boolean }) clearable = false;
  @property({ type: Boolean }) required = false;
  /** The word announced for `required`; English by default, as the button names are. */
  @property() requiredLabel = "Required";
  @property({ type: Boolean }) disabled = false;
  /** Name the − and + buttons, given `label`; English by default, as `wt-stepper`'s are. */
  @property({ attribute: false }) decreaseLabel: (label: string) => string = (label) =>
    `Decrease ${label}`;
  @property({ attribute: false }) increaseLabel: (label: string) => string = (label) =>
    `Increase ${label}`;

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (this.error) this.setAttribute("aria-invalid", "true");
    else this.removeAttribute("aria-invalid");
  }

  private onChange(event: CustomEvent<{ value: number | null }>): void {
    event.stopPropagation();
    this.dispatchEvent(
      new CustomEvent("wt-count-change", {
        detail: { value: event.detail.value },
        bubbles: true,
        composed: true,
      }),
    );
    // The stepper has already drawn the step; redraw so it shows the value the page kept.
    this.requestUpdate();
  }

  override render() {
    const message = this.error === EMPTY_REQUIRED ? "" : this.error;
    return html`<div class="row" part="row">
        <span part="label" aria-hidden="true"
          >${this.label}${
            this.required
              ? html`<span class="required" data-required aria-hidden="true">*</span>`
              : nothing
          }</span
        >
        <wt-stepper
          .variant=${this.variant}
          .value=${live(this.value)}
          .min=${this.min}
          .max=${this.max}
          .label=${this.label}
          .description=${message || (this.required ? this.requiredLabel : "")}
          .clearable=${this.clearable}
          .disabled=${this.disabled}
          .decreaseLabel=${this.decreaseLabel}
          .increaseLabel=${this.increaseLabel}
          @wt-change=${this.onChange}
        ></wt-stepper>
      </div>
      ${message ? html`<p class="error" data-error>${message}</p>` : nothing}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-count-row": WtCountRow;
  }
}
