import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";

export interface DemoBarLink {
  label: string;
  /** Left out for plain text. */
  href?: string;
  current?: boolean;
}

@customElement("wt-demo-bar")
export class WtDemoBar extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        background: var(--wt-color-surface-raised);
        color: var(--wt-color-text);
        border-bottom: 1px solid var(--wt-color-border);
      }

      nav {
        display: flex;
        align-items: center;
        overflow-x: auto;
        gap: var(--wt-space-2) var(--wt-space-4);
        padding: var(--wt-space-2) var(--wt-space-3);
      }

      nav > * {
        flex: 0 0 auto;
      }

      strong {
        font-weight: var(--wt-font-weight-bold);
      }

      a,
      span {
        display: inline-flex;
        align-items: center;
        min-height: var(--wt-tap-min);
        color: var(--wt-color-text);
      }

      a:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
    `,
  ];

  @property() modeLabel = "";
  @property() navigationLabel = "";
  @property({ attribute: false }) links: DemoBarLink[] = [];

  override render(): TemplateResult {
    return html`<nav aria-label=${this.navigationLabel}>
      ${this.modeLabel ? html`<strong>${this.modeLabel}</strong>` : nothing}
      ${this.links.map((link) =>
        link.current || link.href === undefined
          ? html`<span aria-current=${link.current ? "page" : nothing}>${link.label}</span>`
          : html`<a href=${link.href}>${link.label}</a>`,
      )}
    </nav>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-demo-bar": WtDemoBar;
  }
}
