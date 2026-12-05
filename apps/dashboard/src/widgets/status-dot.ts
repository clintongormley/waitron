import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import "@waitron/ui/src/components/wt-spinner.js";

export type StatusDotTone =
  "success" | "warning" | "danger" | "primary" | "muted" | "hollow" | "busy";

/** A small round dot before a status word, which carries the meaning, so the dot is hidden from
 * assistive technology. `busy` draws the small spinner in its place. It carries its own styles, so
 * it keeps its look inside a `wt-data-table` cell. */
@customElement("dashboard-status-dot")
export class StatusDot extends LitElement {
  static override styles = css`
    /* Inline, not flex: a table lines a row up by its cells' first baselines, and a flex box would
       give the cell its baseline from the dot rather than from the status word. */
    :host {
      display: inline-block;
      flex: none;
      box-sizing: border-box;
      inline-size: var(--wt-space-2);
      block-size: var(--wt-space-2);
      vertical-align: middle;
      margin-inline-end: var(--wt-space-2);
      border-radius: var(--wt-radius-full);
      background: var(--wt-color-text-muted);
    }
    :host([tone="success"]) {
      background: var(--wt-color-success);
    }
    :host([tone="warning"]) {
      background: var(--wt-color-warning);
    }
    :host([tone="danger"]) {
      background: var(--wt-color-danger);
    }
    :host([tone="primary"]) {
      background: var(--wt-color-primary);
    }
    :host([tone="hollow"]) {
      background: none;
      border: calc(var(--wt-space-1) / 2) solid var(--wt-color-text-muted);
    }
    /* The spinner keeps its own inline-flex display, which sizes its ring. */
    :host([tone="busy"]) {
      display: inline-flex;
      inline-size: auto;
      block-size: auto;
      border-radius: 0;
      background: none;
    }
  `;

  @property({ reflect: true }) tone: StatusDotTone = "muted";

  override connectedCallback(): void {
    super.connectedCallback();
    this.setAttribute("aria-hidden", "true");
  }

  override render() {
    return this.tone === "busy" ? html`<wt-spinner decorative size="sm"></wt-spinner>` : nothing;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-status-dot": StatusDot;
  }
}
