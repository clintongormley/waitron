import { LitElement, css, html, nothing } from "lit";
import { customElement, property, query } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";
import { syncScrollTabStop } from "../scroll-tab-stop.js";
import {
  menuSheetHandleStyles,
  sheetGone,
  sheetSlideStyles,
  sheetTopStyles,
} from "./menu-sheet-styles.js";

@customElement("wt-full-screen-panel")
export class WtFullScreenPanel extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: grid;
        grid-template-rows: auto minmax(0, 1fr) auto;
        block-size: 100%;
        background: var(--wt-color-bg);
      }

      :host([rising]) {
        grid-template-rows: auto auto minmax(0, 1fr) auto;
        max-inline-size: var(--wt-form-max-width);
        margin-inline: auto;
        background: var(--wt-color-surface);
        ${sheetTopStyles}
        border: var(--wt-field-line-width) solid var(--wt-color-border);
        border-block-end: 0;
      }

      .handle {
        ${menuSheetHandleStyles}
        justify-self: center;
      }

      @media (forced-colors: active) {
        :host([rising]) {
          border-block-start: var(--wt-field-line-width) solid CanvasText;
        }
      }

      @media (prefers-reduced-motion: no-preference) {
        :host([rising]) {
          ${sheetSlideStyles}
        }
        /* Set by the window it is in as Escape closes that (\`WtDialog.slideAway\`). */
        :host([rising][data-leaving]) {
          translate: ${sheetGone};
          transition-timing-function: ease-in;
        }
      }

      .body {
        overflow: auto;
        overscroll-behavior: contain;
      }

      .content {
        display: flow-root;
      }
    `,
  ];

  @property({ attribute: "body-label" }) bodyLabel = "";
  @property({ type: Boolean, reflect: true }) rising = false;
  @query(".body") private body!: HTMLElement;
  @query(".content") private content!: HTMLElement;

  private readonly resize = new ResizeObserver(() => this.syncBody());

  override connectedCallback(): void {
    super.connectedCallback();
    void this.updateComplete.then(() => {
      if (!this.isConnected) return;
      this.resize.observe(this.body);
      this.resize.observe(this.content);
    });
  }

  override disconnectedCallback(): void {
    this.resize.disconnect();
    super.disconnectedCallback();
  }

  override updated(): void {
    this.syncBody();
  }

  private syncBody(): void {
    syncScrollTabStop(this.body, "overflow", this.bodyLabel);
  }

  override render() {
    return html`${this.rising ? html`<div class="handle" part="handle" data-handle aria-hidden="true"></div>` : nothing}
      <slot name="header"></slot>
      <div class="body" part="body">
        <div class="content"><slot></slot></div>
      </div>
      <slot name="footer"></slot>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-full-screen-panel": WtFullScreenPanel;
  }
}
