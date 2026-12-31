import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";

export interface SumLine {
  label: string;
  value: string;
  action?: TemplateResult | undefined;
  detail?: string | undefined;
}

@customElement("wt-sum-lines")
export class WtSumLines extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }

      dl {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: baseline;
        row-gap: var(--wt-space-2);
        margin: 0;
        font-variant-numeric: tabular-nums;
      }

      /* Padding, not a column gap, so the line above the total has no break. */
      dt {
        padding-inline-end: var(--wt-space-4);
        overflow-wrap: anywhere;
      }

      dt:has(wt-button) {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        column-gap: var(--wt-space-4);
      }

      dt:has(wt-button) small {
        flex-basis: 100%;
      }

      /* Adjacent actions need separate press areas. */
      dt:has(wt-button) + dd + dt:has(wt-button) {
        padding-block-start: var(--wt-space-4);
      }

      dt wt-button {
        position: relative;
        margin-block: calc(-1 * var(--wt-space-3));
      }

      dd {
        margin: 0;
        text-align: end;
        text-wrap: nowrap;
      }

      small {
        display: block;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }

      .total {
        padding-block-start: var(--wt-space-2);
        border-block-start: 1px solid var(--wt-color-text);
        font-weight: var(--wt-font-weight-bold);
      }
    `,
  ];

  @property({ attribute: false }) lines: readonly SumLine[] = [];
  /** The accessible name of the list. */
  @property() label = "";
  @property({ attribute: "total-label" }) totalLabel = "";
  @property() total = "";

  override render() {
    return html`<dl aria-label=${this.label || nothing}>
      ${this.lines.map(
        ({ label, value, detail, action }) =>
          html`<dt>${label}${action ?? " "}${detail ? html`<small>${detail}</small>` : nothing}</dt>
            <dd>${value}</dd>`,
      )}
      ${
        this.total
          ? html`<dt class="total">${this.totalLabel}</dt>
              <dd class="total">${this.total}</dd>`
          : nothing
      }
    </dl>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-sum-lines": WtSumLines;
  }
}
