import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, disabledStyles } from "../base-styles.js";
import { delegatesFocusShadowRootOptions } from "../interactive.js";
import "./wt-icon.js";

@customElement("wt-choice-tile")
export class WtChoiceTile extends LitElement {
  static override shadowRootOptions = delegatesFocusShadowRootOptions;

  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }

      button {
        --wt-choice-border-width: var(--wt-field-line-width);
        --wt-choice-border: var(--wt-color-border);
        display: flex;
        align-items: center;
        gap: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
        inline-size: 100%;
        min-block-size: calc(var(--wt-tap-min) + var(--wt-space-3));
        /* Padding gives back what a picked tile's thicker border takes, so picking moves nothing. */
        padding-block: calc(var(--wt-field-line-width-active) - var(--wt-choice-border-width));
        padding-inline: calc(
          var(--wt-space-4) - var(--wt-choice-border-width) - var(--wt-field-line-width)
        );
        border: var(--wt-choice-border-width) solid var(--wt-choice-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
        font: inherit;
        font-size: var(--wt-font-size-lg);
        text-align: start;
        cursor: pointer;
      }

      button[aria-pressed="true"] {
        --wt-choice-border-width: var(--wt-field-line-width-active);
        --wt-choice-border: var(--wt-color-primary);
        background: var(--wt-color-surface-lifted);
      }

      button:disabled {
        ${disabledStyles}
      }

      :host([check-position="start"]) button {
        border-radius: calc(var(--wt-radius-md) + var(--wt-field-line-width-active));
      }

      :host([variant="pill"]) button {
        min-block-size: var(--wt-tap-min);
        padding-inline: var(--wt-space-4);
        border-radius: var(--wt-radius-full);
        font-size: calc((3 * var(--wt-font-size-md) + var(--wt-font-size-lg)) / 4);
      }

      :host([variant="pill"]) button[aria-pressed="true"] {
        --wt-choice-border-width: var(--wt-field-line-width);
        --wt-choice-border: var(--wt-color-text);
        background: var(--wt-color-text);
        color: var(--wt-color-surface);
      }

      :host([size="row"]) button {
        min-block-size: var(--wt-menu-row-height);
        padding-inline: calc(
          var(--wt-space-3) + var(--wt-space-1) / 2 - var(--wt-choice-border-width)
        );
        font-size: var(--wt-menu-row-label-size);
      }

      /* At most half the row, so a long hint, even one with no spaces, wraps beside the label
         instead of squeezing it or running past the row's edge. */
      :host([size="row"]) [part="hint"] {
        max-inline-size: 50%;
        overflow-wrap: anywhere;
        font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
        font-weight: var(--wt-font-weight-medium);
      }

      :host([size="row"]) ::slotted(wt-icon) {
        flex: none;
        inline-size: calc(var(--wt-space-4) + var(--wt-space-1));
        block-size: calc(var(--wt-space-4) + var(--wt-space-1));
        color: var(--wt-color-primary-text);
      }

      .text {
        display: flex;
        flex: 1;
        flex-direction: column;
      }

      [part="label"] {
        font-weight: var(--wt-font-weight-bold);
        overflow-wrap: anywhere;
      }

      :host([label-weight="medium"]) button:not([aria-pressed="true"]) [part="label"] {
        font-weight: var(--wt-font-weight-medium);
      }

      /* A hidden bold copy shares the label's cell, so the label is as tall as its bold name in
         either weight and picking the tile cannot rewrap it. */
      :host([label-weight="medium"]) [part="label"] {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
      }

      :host([label-weight="medium"]) [part="label"] > * {
        grid-area: 1 / 1;
      }

      .bold-room {
        visibility: hidden;
        font-weight: var(--wt-font-weight-bold);
      }

      [part="detail"] {
        display: block;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-normal);
        overflow-wrap: anywhere;
      }

      [part="hint"] {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-md);
        text-align: end;
      }

      :host([variant="pill"]) button[aria-pressed="true"] :is([part="detail"], [part="hint"]) {
        color: inherit;
      }

      [part="check"] {
        display: grid;
        place-items: center;
        inline-size: var(--wt-font-size-xl);
        flex: none;
        color: var(--wt-color-primary-text);
      }

      wt-icon {
        color: inherit;
      }
    `,
  ];

  @property() label = "";
  @property() hint = "";
  @property({ type: Boolean }) selected = false;
  @property({ type: Boolean }) disabled = false;
  @property({ reflect: true }) variant: "tile" | "pill" = "tile";
  /** `row` is an action row: the menu row's height, a 20px leading icon in the primary text
   * colour and a smaller medium hint. */
  @property({ reflect: true }) size: "default" | "row" = "default";
  /** `medium` draws the label in the medium weight until the tile is picked, then bold, keeping
   * the bold name's room in both. */
  @property({ attribute: "label-weight", reflect: true }) labelWeight: "bold" | "medium" = "bold";
  /** `none` is an immediate action, with no pressed state unless the tile is a pill; `hidden`
   * keeps the pressed state and draws no tick. */
  @property({ attribute: "check-position", reflect: true }) checkPosition:
    "start" | "end" | "none" | "hidden" = "end";

  override render() {
    const checkPosition = this.variant === "pill" ? "none" : this.checkPosition;
    const check = html`<span part="check" aria-hidden="true"
      >${this.selected ? html`<wt-icon name="choice-check" size="md"></wt-icon>` : nothing}</span
    >`;
    return html`<button
      part="button"
      type="button"
      ?disabled=${this.disabled}
      aria-pressed=${this.variant === "tile" && checkPosition === "none" ? nothing : String(this.selected)}
    >
      ${checkPosition === "start" ? check : nothing}
      <slot name="leading"></slot>
      <span class="text"
        ><span part="label"
          >${
            this.labelWeight === "medium"
              ? html`<span>${this.label}</span
                  ><span class="bold-room" aria-hidden="true">${this.label}</span>`
              : this.label
          }</span
        ><span part="detail"><slot name="detail"></slot></span
      ></span>
      ${this.hint === "" ? nothing : html`<span part="hint">${this.hint}</span>`}
      ${checkPosition === "end" ? check : nothing}
    </button>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-choice-tile": WtChoiceTile;
  }
}
