import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { fieldFeedbackStyles, requiredMarker } from "@waitron/ui-core/field-styles";
import { baseStyles, disabledStyles } from "../base-styles.js";
import "./wt-help-tooltip.js";
import "./wt-icon.js";
import "./wt-spinner.js";

@customElement("wt-menu-row")
export class WtMenuRow extends LitElement {
  static override styles = [
    baseStyles,
    fieldFeedbackStyles,
    css`
      :host {
        --menu-row-divider: var(--wt-sheet-row-divider-width, 0px);
        border-block-end: var(--menu-row-divider) solid var(--wt-color-border);
        display: flex;
        align-items: center;
        width: 100%;
      }

      :host([divider]) {
        --menu-row-divider: var(--wt-field-line-width);
      }

      .row {
        display: flex;
        flex: 1 1 auto;
        align-items: center;
        gap: var(--wt-menu-row-gap);
        min-width: var(--wt-tap-min);
        min-height: max(
          var(--wt-tap-min),
          var(--wt-menu-row-height) - max(
              var(--menu-row-divider),
              var(--wt-menu-row-outer-divider, 0px)
            )
        );
        padding-block: 0;
        padding-inline: var(--wt-menu-row-padding-start)
          var(--wt-menu-row-padding-end, var(--wt-space-4));
        border: 0;
        background: transparent;
        color: inherit;
        font: inherit;
        font-size: var(--wt-menu-row-label-size);
        font-weight: var(--wt-font-weight-normal);
        text-align: start;
      }
      button.row:not(:disabled) {
        cursor: pointer;
      }
      button.row:not(:disabled):is(:hover, :active) {
        background: var(--wt-color-field-fill);
      }
      button.row:disabled {
        ${disabledStyles}
      }
      button.row:focus-visible {
        outline-offset: calc(-1 * var(--wt-focus-offset));
      }
      .label {
        flex: 1 1 auto;
        /* Space for a label that wraps; a one-line row stays at its minimum height. */
        padding-block: var(--wt-space-2);
      }
      .label small {
        display: block;
        font-weight: var(--wt-font-weight-normal);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .trailing {
        display: flex;
        align-items: center;
        gap: var(--wt-menu-row-value-gap);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-md);
        text-align: end;
      }
      .trailing wt-icon {
        color: inherit;
        flex: none;
      }
      .trailing wt-icon[name="check"] {
        color: var(--wt-color-primary);
      }
      .row ::slotted(*) {
        flex: none;
      }
      .row ::slotted(wt-icon[slot="leading"]) {
        margin-inline-end: calc(var(--wt-menu-row-leading-gap) - var(--wt-menu-row-gap));
      }
      .row ::slotted([slot="leading"]) {
        color: var(--wt-color-text-muted);
      }

      ::slotted(*) {
        flex: 1 1 auto;
        min-width: 0;
      }

      wt-help-tooltip {
        --wt-help-badge-target: var(--wt-tap-min);
      }
    `,
  ];

  /** The help box's text; empty draws no badge. */
  @property() help = "";
  /** The badge's accessible name, whole. */
  @property({ attribute: "help-label" }) helpLabel = "";

  @property({ attribute: "guide-href" }) guideHref = "";
  @property({ attribute: "guide-label" }) guideLabel = "";

  @property({ type: Boolean, reflect: true }) action = false;
  @property() label = "";
  @property({ type: Boolean }) required = false;
  @property() description = "";
  @property() value: string | number = "";
  @property({ type: Boolean }) chevron = false;
  @property({ type: Boolean }) check = false;
  /** Draws a spinner in place of the chevron and check; an `action` row's button is `aria-busy`. */
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) disabled = false;
  @property({ type: Boolean, reflect: true }) divider = false;

  constructor() {
    super();
    this.addEventListener(
      "click",
      (event) => {
        if (this.action && event.composedPath()[0] === this) event.stopImmediatePropagation();
      },
      { capture: true },
    );
  }

  private stopHelpClick(event: MouseEvent): void {
    event.stopPropagation();
  }

  private renderRow() {
    const leading = html`<slot name="leading"></slot>`;
    const label = html`<span class="label" part="label"
      >${this.label}${requiredMarker(this.required)}${this.description ? html`<small>${this.description}</small>` : nothing}</span
    >`;
    const marks = this.busy
      ? html`<wt-spinner part="spinner" decorative></wt-spinner>`
      : html`${this.chevron ? html`<wt-icon part="chevron" name="chevron-right" size="lg"></wt-icon>` : nothing}
        ${this.check ? html`<wt-icon part="check" name="check" size="lg"></wt-icon>` : nothing}`;
    const trailing =
      this.value !== "" || this.chevron || this.check || this.busy
        ? html`<span class="trailing" part="trailing">
            ${this.value === "" ? nothing : html`<span class="value">${this.value}</span>`} ${marks}
          </span>`
        : nothing;
    if (this.action)
      return html`<button
        type="button"
        class="row"
        ?disabled=${this.disabled}
        aria-busy=${this.busy ? "true" : nothing}
      >
        ${leading}${label}${trailing}
      </button>`;
    return this.label
      ? html`<div class="row">${leading}${label}${trailing}<slot></slot></div>`
      : html`<slot></slot>`;
  }

  override render() {
    return html`${this.renderRow()}${
      this.help
        ? html`<wt-help-tooltip
            mode="help-mode"
            placement="inline"
            data-keep-open
            aria-label=${this.helpLabel}
            guide-href=${this.guideHref}
            guide-label=${this.guideLabel}
            @click=${this.action ? this.stopHelpClick : nothing}
            >${this.help}</wt-help-tooltip
          >`
        : nothing
    }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-menu-row": WtMenuRow;
  }
}
