import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";

@customElement("wt-text-preview")
export class WtTextPreview extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        margin-block: var(--wt-space-3);
      }
      pre {
        margin: 0;
        max-block-size: var(--wt-text-preview-max, none);
        overflow: auto;
        text-wrap: wrap;
        overflow-wrap: anywhere;
        padding: var(--wt-space-3);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface-sunken);
        color: var(--wt-color-text);
        font-family: var(--wt-font-family-mono);
        font-size: var(--wt-font-size-sm);
      }
    `,
  ];

  @property() label = "";
  @property() text = "";

  override render() {
    return html`<pre role="region" tabindex="0" aria-label=${this.label}>${this.text}</pre>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-text-preview": WtTextPreview;
  }
}
