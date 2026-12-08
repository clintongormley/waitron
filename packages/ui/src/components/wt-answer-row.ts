import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, disabledStyles } from "../base-styles.js";
import { sheetPillForcedEdgeStyles, sheetPillStyles } from "./menu-sheet-styles.js";
import "./wt-icon.js";
import "./wt-spinner.js";

/** One answer in a step sheet: the whole row is one button named by its label, description, mark
 * and amount. It fires the native `click`; while `busy` or `disabled` no click gets through. The
 * current answer is `aria-current`, not `aria-pressed`: picking another answer moves it, a tap
 * never toggles it off. */
@customElement("wt-answer-row")
export class WtAnswerRow extends LitElement {
  static override shadowRootOptions = { ...LitElement.shadowRootOptions, delegatesFocus: true };

  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      button {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        gap: calc(var(--wt-space-1) / 2) var(--wt-space-3);
        box-sizing: border-box;
        width: 100%;
        min-height: calc(var(--wt-tap-min) + var(--wt-space-4));
        min-inline-size: var(--wt-tap-min);
        margin: 0;
        padding: var(--wt-space-2) var(--wt-menu-row-padding-start);
        border: 0;
        border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
        background: transparent;
        color: var(--wt-color-text);
        font: inherit;
        text-align: start;
        cursor: pointer;
      }
      button:not(:disabled):is(:hover, :active) {
        background: var(--wt-color-field-fill);
      }
      button:disabled {
        ${disabledStyles}
      }
      button[aria-busy="true"] {
        cursor: progress;
      }
      button:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: calc(-1 * var(--wt-focus-offset));
      }
      [part~="label"],
      [part~="description"] {
        overflow-wrap: anywhere;
      }
      [part~="label"] {
        grid-column: 1;
        font-size: var(--wt-menu-row-label-size);
        font-weight: var(--wt-font-weight-bold);
      }
      :host([tone="danger"]) [part~="label"] {
        color: var(--wt-color-danger);
      }
      [part~="description"] {
        grid-column: 1;
        color: var(--wt-color-text-muted);
        font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
      }
      [part~="end"] {
        display: flex;
        grid-row: 1;
        grid-column: 2;
        align-items: center;
        gap: var(--wt-space-2);
      }
      [part~="description"] ~ [part~="end"] {
        grid-row: 1 / span 2;
      }
      [part~="amount"] {
        font-size: calc((3 * var(--wt-font-size-md) + var(--wt-font-size-lg)) / 4);
        font-variant-numeric: tabular-nums;
      }
      [part~="mark"] {
        ${sheetPillStyles}
      }
      [part~="check"] {
        color: var(--wt-color-primary);
      }
      [part~="spinner"] {
        color: var(--wt-color-text-muted);
      }
      [part~="spinner"].wide {
        margin-inline: calc((var(--wt-font-size-lg) - var(--wt-font-size-md)) / 2);
      }
      button.payment {
        grid-template-columns: auto minmax(0, 1fr) auto;
        background: var(--wt-color-surface);
      }
      button.payment:not(:disabled):is(:hover, :active) {
        background: var(--wt-color-field-fill);
      }
      .payment :is([part~="label"], [part~="description"]) {
        grid-column: 2;
      }
      .payment > [part~="end"] {
        grid-column: 3;
      }
      [part~="icon"] {
        grid-column: 1;
        grid-row: 1 / span 2;
        width: var(--wt-space-6);
        height: var(--wt-space-6);
      }
      [part~="icon"],
      [part~="chevron"] {
        color: var(--wt-color-text-muted);
      }
      [part~="chevron-room"] {
        visibility: hidden;
      }
      :host([opens]) button {
        border: var(--wt-field-line-width) solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
      }
      :host([current]) button.payment {
        border: var(--wt-field-line-width-active) solid var(--wt-color-primary);
        border-radius: var(--wt-radius-md);
      }
      .payment [part~="check"] {
        box-sizing: border-box;
        width: calc(var(--wt-space-4) + 1.5 * var(--wt-space-1));
        height: calc(var(--wt-space-4) + 1.5 * var(--wt-space-1));
        padding: var(--wt-space-1);
        border-radius: var(--wt-radius-full);
        background: var(--wt-color-primary);
        color: var(--wt-color-on-primary);
      }
      @media (forced-colors: active) {
        [part~="mark"] {
          ${sheetPillForcedEdgeStyles}
        }
        wt-spinner {
          --wt-spinner-forced-arc: ButtonText;
        }
      }
    `,
  ];

  @property() label = "";
  @property() description = "";
  @property() amount = "";
  @property() mark = "";
  @property({ type: Boolean, reflect: true }) current = false;
  /** A chevron at the end, for an answer that opens a further step. */
  @property({ type: Boolean }) chevron = false;
  /** Opens a step of its own: the chevron, on a bordered surface. */
  @property({ type: Boolean, reflect: true }) opens = false;
  @property({ type: Boolean, reflect: true }) busy = false;
  @property({ type: Boolean, reflect: true }) disabled = false;
  @property({ reflect: true }) tone: "danger" | "" = "";
  @property({ attribute: "payment-icon" }) paymentIcon: "card" | "cash" | "" = "";
  @property({ type: Boolean, reflect: true }) override hidden = false;
  @state() private chevronRoom = false;
  #list: ParentNode | null = null;

  /** Once any shown answer among `list`'s direct children has a chevron, every one there without a
   * payment icon keeps a chevron's room at its end, so their amounts line up. */
  private static lineUpChevrons(list: ParentNode | null): void {
    if (list === null) return;
    const rows = [...list.children].filter((each) => each instanceof WtAnswerRow);
    const any = rows.some((each) => each.#arrow && !each.hidden);
    for (const each of rows) each.chevronRoom = any;
  }

  get #arrow(): boolean {
    return this.chevron || this.opens;
  }

  constructor() {
    super();
    // While capturing at the host, so neither a tap, a key nor the host's own click() reaches the
    // page while busy.
    this.addEventListener(
      "click",
      (event) => {
        if (!this.busy && !this.disabled) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      },
      { capture: true },
    );
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#list = this.parentNode;
    WtAnswerRow.lineUpChevrons(this.#list);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    WtAnswerRow.lineUpChevrons(this.#list);
    this.#list = null;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("chevron") || changed.has("opens") || changed.has("hidden"))
      WtAnswerRow.lineUpChevrons(this.#list);
  }

  override render() {
    const room = this.chevronRoom && !this.paymentIcon;
    const hasEnd =
      this.amount ||
      this.mark ||
      this.current ||
      this.busy ||
      this.paymentIcon ||
      this.#arrow ||
      room;
    return html`<button
      type="button"
      part="button"
      class=${this.paymentIcon ? "payment" : nothing}
      ?disabled=${this.disabled}
      aria-current=${this.current ? "true" : nothing}
      aria-busy=${this.busy ? "true" : nothing}
    >
      ${
        this.paymentIcon
          ? html`<wt-icon part="icon" name=${this.paymentIcon} aria-hidden="true"></wt-icon>`
          : nothing
      }
      <span part="label">${this.label}</span>
      ${this.description ? html`<span part="description">${this.description}</span>` : nothing}
      ${
        hasEnd
          ? html`<span part="end">
              ${this.mark ? html`<span part="mark">${this.mark}</span>` : nothing}
              ${this.amount ? html`<span part="amount">${this.amount}</span>` : nothing}
              ${
                this.busy
                  ? html`<wt-spinner
                      part="spinner"
                      class=${this.#arrow || room ? "wide" : nothing}
                      decorative
                    ></wt-spinner>`
                  : this.current
                    ? html`<wt-icon
                        part="check"
                        name="check"
                        size=${this.paymentIcon ? "sm" : "lg"}
                        aria-hidden="true"
                      ></wt-icon>`
                    : this.paymentIcon
                      ? html`<wt-icon
                          part="chevron"
                          name="chevron-right"
                          aria-hidden="true"
                        ></wt-icon>`
                      : this.#arrow || room
                        ? html`<wt-icon
                            part=${this.#arrow ? "chevron" : "chevron-room"}
                            name="chevron-right"
                            size="lg"
                            aria-hidden="true"
                          ></wt-icon>`
                        : nothing
              }
            </span>`
          : nothing
      }
    </button>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-answer-row": WtAnswerRow;
  }
}
