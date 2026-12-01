import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";
import {
  menuSheetHeadingStyles,
  sheetPillForcedEdgeStyles,
  sheetPillStyles,
} from "./menu-sheet-styles.js";

/** A dish's facts at the top of a sheet: a caps caption, the dish and its price, the lines in the
 * default slot (text, `<strong>` and `<br>` placed directly in it) and pills in the `pills` slot.
 * Read-only. */
@customElement("wt-dish-facts")
export class WtDishFacts extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        color: var(--wt-color-text);
      }
      .caption {
        ${menuSheetHeadingStyles}
      }
      .title {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: var(--wt-space-3);
        margin: 0;
        padding: 0 var(--wt-menu-row-padding-start) var(--wt-space-1);
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }
      [part="title"] {
        min-width: 0;
        overflow-wrap: anywhere;
      }
      [part="price"] {
        flex: none;
        font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
        font-weight: var(--wt-font-weight-medium);
        font-variant-numeric: tabular-nums;
      }
      .facts {
        padding: 0 var(--wt-menu-row-padding-start) var(--wt-space-3);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-md);
        line-height: 1.5;
        overflow-wrap: anywhere;
      }
      .facts ::slotted(:is(strong, b, em)) {
        color: var(--wt-color-text);
        font-style: normal;
        font-weight: var(--wt-font-weight-medium);
      }
      .pills {
        display: flex;
        flex-wrap: wrap;
        gap: calc(var(--wt-space-1) * 1.5);
        padding: 0 var(--wt-menu-row-padding-start) var(--wt-space-3);
      }
      .pills[hidden] {
        display: none;
      }
      .pills ::slotted(*) {
        ${sheetPillStyles}
        padding: calc(var(--wt-space-1) * 0.75) calc(var(--wt-space-1) * 2.5);
        font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
      }
      @media (forced-colors: active) {
        .pills ::slotted(*) {
          ${sheetPillForcedEdgeStyles}
          padding: calc(var(--wt-space-1) * 0.75 - var(--wt-field-line-width))
            calc(var(--wt-space-1) * 2.5 - var(--wt-field-line-width));
        }
      }
    `,
  ];

  @property() caption = "";
  /** The dish, drawn at the start of the title line. Not `title`, the global attribute that draws
   * a browser tooltip. */
  @property() heading = "";
  @property() price = "";

  @state() private hasPills = false;

  private onPillsChange(event: Event): void {
    this.hasPills = (event.target as HTMLSlotElement).assignedElements().length > 0;
  }

  override render() {
    return html`
      ${this.caption ? html`<p class="caption" part="caption">${this.caption}</p>` : nothing}
      ${
        this.heading || this.price
          ? html`<p class="title">
              ${this.heading ? html`<span part="title">${this.heading}</span>` : nothing}
              ${this.price ? html`<span part="price">${this.price}</span>` : nothing}
            </p>`
          : nothing
      }
      <div class="facts" part="facts"><slot></slot></div>
      <div class="pills" part="pills" ?hidden=${!this.hasPills}>
        <slot name="pills" @slotchange=${this.onPillsChange}></slot>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-dish-facts": WtDishFacts;
  }
}
