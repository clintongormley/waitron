import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";

export interface SumLine {
  label: string;
  value: string;
  tone?: "muted" | "warning" | "danger" | undefined;
  detailAlign?: "start" | "end" | undefined;
  detailTone?: "warning" | "danger" | undefined;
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

      .muted,
      small {
        color: var(--wt-color-text-muted);
      }
      small {
        display: block;
        font-size: var(--wt-font-size-sm);
      }

      .warning {
        color: var(--wt-color-warning);
      }
      .danger {
        color: var(--wt-color-danger);
      }
      dd.warning,
      dd.danger {
        font-weight: var(--wt-font-weight-medium);
      }
      dd.note {
        grid-column: 1 / -1;
        text-wrap: wrap;
        overflow-wrap: anywhere;
      }
      dd.end {
        margin-block-start: calc(-1 * var(--wt-space-2));
      }
      dd.start {
        text-align: start;
      }
      dd.start small {
        font-size: inherit;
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
      ${this.lines.map(({ label, value, detail, action, tone, detailTone, detailAlign }) => {
        const note = detail
          ? html`<small class=${detailTone ?? nothing}>${detail}</small>`
          : nothing;
        const labelTone = tone === "muted" ? nothing : (tone ?? nothing);
        const inline = detailAlign ? nothing : note;
        return html`<dt class=${labelTone}>${label}${action ?? " "}${inline}</dt>
          <dd class=${tone ?? nothing}>${value}</dd>
          ${detail && detailAlign ? html`<dd class="note ${detailAlign}">${note}</dd>` : nothing}`;
      })}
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
