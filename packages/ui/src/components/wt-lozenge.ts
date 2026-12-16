import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";

export type WtLozengeTone = "neutral" | "current" | "success" | "warning" | "danger";

/** The status badge. The tone is the meaning of the badge's words; an unknown tone paints as neutral. */
@customElement("wt-lozenge")
export class WtLozenge extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: inline-flex;
        min-width: 0;
        max-width: 100%;
      }
      /* A block, not a flex box: Chromium ends only a block's own line with the ellipsis. */
      span {
        display: block;
        max-width: 100%;
        padding-block: var(--wt-space-1);
        padding-inline: var(--wt-space-2);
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
      /* Ends as round as one line's, so a badge over several lines still reads as a badge. */
      :host([wrap]) span {
        border-radius: min(var(--wt-radius-full), calc(1lh / 2 + var(--wt-space-1)));
        text-wrap: wrap;
        overflow-wrap: anywhere;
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
      @media (forced-colors: active) {
        span {
          border: var(--wt-field-line-width) solid CanvasText;
          padding-block: calc(var(--wt-space-1) - var(--wt-field-line-width));
          padding-inline: calc(var(--wt-space-2) - var(--wt-field-line-width));
        }
      }
      /* Set by a row too tight for a badge (Products on a phone): the words alone, in the tone's text. */
      @container style(--wt-lozenge-plain: true) {
        :host span,
        :host([tone]) span {
          padding: 0;
          border: none;
          border-radius: 0;
          background: none;
          font-weight: var(--wt-font-weight-normal);
        }
      }
    `,
  ];

  @property({ reflect: true }) tone: WtLozengeTone = "neutral";

  /** Lets the words run onto more lines instead of ending in an ellipsis. */
  @property({ type: Boolean, reflect: true }) wrap = false;

  override render() {
    return html`<span><slot></slot></span>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-lozenge": WtLozenge;
  }
}
