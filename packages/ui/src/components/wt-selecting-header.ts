import { belongsToComposition } from "@waitron/ui-core/submit-on-enter";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, visuallyHiddenStyles } from "../base-styles.js";
import "./wt-button.js";

/** The page passes `label` and `cancelLabel` in its own language. */
@customElement("wt-selecting-header")
export class WtSelectingHeader extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }

      :host([open]) {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        height: calc(var(--wt-tap-min) + var(--wt-space-3));
        padding: 0 var(--wt-space-3) 0 var(--wt-space-4);
        background: var(--wt-color-text);
        color: var(--wt-color-surface);
      }

      .title {
        flex: 1;
        min-width: 0;
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }

      .visually-hidden {
        ${visuallyHiddenStyles}
      }

      wt-button {
        flex: none;
        --wt-action-text: var(--wt-color-surface);
        --wt-action-border: var(--wt-field-line-width) solid currentColor;
        --wt-action-border-color: currentColor;
        --wt-action-radius: var(--wt-radius-md);
        --wt-action-padding: 0 var(--wt-space-3);
        --wt-focus-ring: var(--wt-field-line-width-active) solid var(--wt-color-surface);
      }

      @media (forced-colors: active) {
        :host([open]) {
          border-block-end: var(--wt-field-line-width) solid CanvasText;
        }
      }
    `,
  ];

  @property({ type: Boolean, reflect: true }) open = false;

  @property() label = "";

  @property({ attribute: "cancel-label" }) cancelLabel = "";

  constructor() {
    super();
    this.addEventListener("keydown", (event) => {
      if (
        event.key !== "Escape" ||
        !this.open ||
        event.defaultPrevented ||
        belongsToComposition(event)
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      this.cancel();
    });
  }

  private cancel(): void {
    this.dispatchEvent(
      new CustomEvent("wt-selecting-cancel", { detail: {}, bubbles: true, composed: true }),
    );
  }

  override render() {
    // The status region stays mounted while closed, so a screen reader already watches it when
    // the first count arrives; text inserted together with a new live region is often not read.
    return html`
      <span role="status" class=${this.open ? "title" : "visually-hidden"}
        >${this.open ? this.label : ""}</span
      >${
        this.open
          ? html`<wt-button
              variant="ghost"
              @click=${(event: Event) => {
                event.stopPropagation();
                this.cancel();
              }}
              >${this.cancelLabel}</wt-button
            >`
          : nothing
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-selecting-header": WtSelectingHeader;
  }
}
