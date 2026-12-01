import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";
import "./wt-stepper.js";

/** A sheet's "how many" line: the caller's label at the start and `wt-stepper`'s box at the end.
 * Each step sends `wt-count-change` with `{ value }`; the stepper's own `wt-change` stops here. */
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
        padding: calc(var(--wt-space-1) * 1.5) var(--wt-menu-row-padding-start) var(--wt-space-3);
        color: var(--wt-color-text);
        font-size: calc((3 * var(--wt-font-size-md) + var(--wt-font-size-lg)) / 4);
      }
    `,
  ];

  @property({ type: Number }) value = 0;
  @property({ type: Number }) min = 0;
  @property({ type: Number }) max: number | null = null;
  @property() label = "";
  /** Name the − and + buttons, given `label`; English by default, as `wt-stepper`'s are. */
  @property({ attribute: false }) decreaseLabel: (label: string) => string = (label) =>
    `Decrease ${label}`;
  @property({ attribute: false }) increaseLabel: (label: string) => string = (label) =>
    `Increase ${label}`;

  private onChange(event: CustomEvent<{ value: number }>): void {
    event.stopPropagation();
    this.value = event.detail.value;
    this.dispatchEvent(
      new CustomEvent("wt-count-change", {
        detail: { value: this.value },
        bubbles: true,
        composed: true,
      }),
    );
  }

  override render() {
    return html`<div class="row" part="row">
      <span part="label" aria-hidden="true">${this.label}</span>
      <wt-stepper
        variant="box"
        .value=${this.value}
        .min=${this.min}
        .max=${this.max}
        .label=${this.label}
        .decreaseLabel=${this.decreaseLabel}
        .increaseLabel=${this.increaseLabel}
        @wt-change=${this.onChange}
      ></wt-stepper>
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-count-row": WtCountRow;
  }
}
