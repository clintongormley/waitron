import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";

export type LozengeTone = "neutral" | "current" | "success" | "warning" | "danger";

/** The status badge. The tone is the meaning of the badge's words; an unknown tone paints as neutral. */
@customElement("wt-lozenge")
export class WtLozenge extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: inline-flex;
        min-width: 0;
      }
      span {
        display: inline-flex;
        align-items: center;
        max-width: 100%;
        padding: var(--wt-space-1) var(--wt-space-2);
        border: none;
        border-radius: var(--wt-radius-full);
        background: var(--wt-color-badge-neutral-tint);
        color: var(--wt-color-text);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
        /* Not the older hyphenated name: its first half is a colour keyword the chrome guard refuses. */
        text-wrap: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      :host([tone="current"]) span {
        background: var(--wt-color-surface-lifted);
        color: var(--wt-color-primary-text);
      }
      :host([tone="success"]) span {
        background: var(--wt-color-tab-ready-tint);
        color: var(--wt-color-badge-success-text);
      }
      :host([tone="warning"]) span {
        background: var(--wt-color-notice-warning-tint);
        color: var(--wt-color-warning);
      }
      :host([tone="danger"]) span {
        background: var(--wt-color-notice-danger-tint);
        color: var(--wt-color-danger);
      }
    `,
  ];

  @property({ reflect: true }) tone: LozengeTone = "neutral";

  override render() {
    return html`<span><slot></slot></span>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-lozenge": WtLozenge;
  }
}
