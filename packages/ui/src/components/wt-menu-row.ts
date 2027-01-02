import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { EMPTY_REQUIRED, fieldFeedbackStyles, requiredMarker } from "@waitron/ui-core/field-styles";
import { baseStyles, disabledStyles } from "../base-styles.js";
import { uniqueId } from "../interactive.js";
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
      :host([data-has-below]) {
        flex-wrap: wrap;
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
        text-decoration: none;
      }
      /* From no width of its own, so a long label wraps inside the row, not the help badge under it. */
      :host([data-has-below]) .row {
        flex-basis: 0;
      }
      button.row:not(:disabled) {
        cursor: pointer;
      }
      :is(button.row:not(:disabled), a.row[href]):is(:hover, :active) {
        background: var(--wt-color-field-fill);
      }
      button.row:disabled,
      a.row:not([href]) {
        ${disabledStyles}
      }
      :is(button, a).row:focus-visible {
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
      .row[data-invalid] {
        box-shadow: inset 0 calc(-1 * var(--wt-field-line-width-active)) 0 var(--wt-color-danger);
      }
      .row[data-invalid] .label,
      .label .error {
        color: var(--wt-color-danger);
      }
      /* A contrast theme deletes box-shadows. */
      @media (forced-colors: active) {
        .row[data-invalid] {
          border-block-end: var(--wt-field-line-width-active) solid CanvasText;
        }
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

      ::slotted([slot="below"]) {
        flex: 0 0 100%;
        padding-block-end: var(--wt-space-3);
        padding-inline: var(--wt-menu-row-padding-start)
          var(--wt-menu-row-padding-end, var(--wt-space-4));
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
  /** Draws the row as a link to this address, in place of an `action` row's button. */
  @property() href?: string;
  @property() label = "";
  @property({ type: Boolean }) required = false;
  /** Marks the row in red and shows this text under its label. `EMPTY_REQUIRED` marks it alone. */
  @property() error = "";
  @property() description = "";
  @property() value: string | number = "";
  @property({ type: Boolean }) chevron = false;
  @property({ type: Boolean }) check = false;
  /** Draws a spinner in place of the chevron and check; an `action` row's button, or the link, is
   * `aria-busy`. */
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) disabled = false;
  @property({ type: Boolean, reflect: true }) divider = false;

  readonly #id = uniqueId("wt-menu-row");

  constructor() {
    super();
    this.addEventListener(
      "click",
      (event) => {
        if (this.pressable && event.composedPath()[0] === this) event.stopImmediatePropagation();
      },
      { capture: true },
    );
  }

  private get pressable(): boolean {
    return this.action || this.href != null;
  }

  /** A click beside the row's own control must not reach a listener that opens the row. */
  private stopClick(event: MouseEvent): void {
    event.stopPropagation();
  }

  private ignoreClick(event: MouseEvent): void {
    event.stopImmediatePropagation();
  }

  private syncBelow(event: Event): void {
    const slot = event.target as HTMLSlotElement;
    this.toggleAttribute("data-has-below", slot.assignedElements().length > 0);
  }

  private renderRow() {
    const invalid = this.error !== "";
    const message = this.error === EMPTY_REQUIRED ? "" : this.error;
    const leading = html`<slot name="leading"></slot>`;
    const label = html`<span class="label" part="label"
      ><span id=${`${this.#id}-label`}>${this.label}</span
      >${requiredMarker(this.required)}${this.description ? html`<small id=${`${this.#id}-description`}>${this.description}</small>` : nothing}${message ? html`<small class="error" id=${`${this.#id}-error`} data-error>${message}</small>` : nothing}</span
    >`;
    const marks = this.busy
      ? html`<wt-spinner part="spinner" decorative></wt-spinner>`
      : html`${this.chevron ? html`<wt-icon part="chevron" name="chevron-right" size="lg"></wt-icon>` : nothing}
        ${this.check ? html`<wt-icon part="check" name="check" size="lg"></wt-icon>` : nothing}`;
    const trailing =
      this.value !== "" || this.chevron || this.check || this.busy
        ? html`<span class="trailing" part="trailing">
            ${this.value === "" ? nothing : html`<span class="value" id=${`${this.#id}-value`}>${this.value}</span>`}
            ${marks}
          </span>`
        : nothing;
    if (this.href != null)
      return html`<a
        class="row"
        href=${this.disabled ? nothing : this.href}
        role=${this.disabled ? "link" : nothing}
        aria-disabled=${this.disabled ? "true" : nothing}
        aria-busy=${this.busy ? "true" : nothing}
        @click=${this.disabled ? this.ignoreClick : nothing}
        >${leading}${label}${trailing}</a
      >`;
    if (this.action) {
      // A plain button cannot report a required or invalid value, so the row acts as a closed field.
      const field = this.required || invalid;
      const described = [this.description && "description", message && "error"].filter(Boolean);
      return html`<button
        type="button"
        class="row"
        ?data-invalid=${invalid}
        role=${field ? "combobox" : nothing}
        aria-haspopup=${field ? "dialog" : nothing}
        aria-expanded=${field ? "false" : nothing}
        aria-required=${field && this.required ? "true" : nothing}
        aria-invalid=${invalid ? "true" : nothing}
        aria-labelledby=${field ? `${this.#id}-label${this.value === "" ? "" : ` ${this.#id}-value`}` : nothing}
        aria-describedby=${field && described.length ? described.map((part) => `${this.#id}-${part}`).join(" ") : nothing}
        ?disabled=${this.disabled}
        aria-busy=${this.busy ? "true" : nothing}
      >
        ${leading}${label}${trailing}
      </button>`;
    }
    return this.label
      ? html`<div class="row" ?data-invalid=${invalid}>
          ${leading}${label}${trailing}<slot></slot>
        </div>`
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
              @click=${this.pressable ? this.stopClick : nothing}
              >${this.help}</wt-help-tooltip
            >`
          : nothing
      }<slot
        name="below"
        @slotchange=${this.syncBelow}
        @click=${this.pressable ? this.stopClick : nothing}
      ></slot>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-menu-row": WtMenuRow;
  }
}
