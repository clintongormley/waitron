import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";

export type WtSpinnerSize = "sm" | "md" | "lg";

/**
 * An indeterminate progress indicator. The ring uses `currentColor` and a gap by default.
 * Set `--wt-spinner-track`, `--wt-spinner-arc` and `--wt-spinner-edge-width` to paint the ring.
 * In a contrast theme only the arc shows, in `--wt-spinner-forced-arc`: a system colour,
 * `CanvasText` unless the containing component sets it.
 * On its own it is a `role="progressbar"` of unknown amount named by `label`, never a live region,
 * which would announce nothing because it has no text. Inside a control that already carries the
 * state (`wt-button loading`: `aria-busy` plus its own localized label) it is `decorative` — hidden
 * from assistive tech — so the control is not announced twice, once in the caller's language and
 * once in this element's default.
 * Under `prefers-reduced-motion` the ring stays still (the arc is still visible, so the state is
 * conveyed without motion). Sizes follow the font-size tokens exactly as `wt-icon` does.
 */
@customElement("wt-spinner")
export class WtSpinner extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: inline-flex;
        flex: none;
        width: var(--wt-font-size-md);
        height: var(--wt-font-size-md);
        vertical-align: middle;
        /* Paint in the SURROUNDING text colour, not the base text token: inside a primary button
           the ring must be the on-primary colour, exactly like the label beside it. */
        color: inherit;
      }

      :host([size="sm"]) {
        width: var(--wt-font-size-sm);
        height: var(--wt-font-size-sm);
      }

      :host([size="lg"]) {
        width: var(--wt-font-size-lg);
        height: var(--wt-font-size-lg);
      }

      .ring {
        box-sizing: border-box;
        width: 100%;
        height: 100%;
        border: var(--wt-spinner-edge-width, calc(var(--wt-space-1) / 2)) solid
          var(--wt-spinner-track, currentColor);
        border-top-color: var(--wt-spinner-arc, currentColor);
        border-right-color: var(--wt-spinner-track, transparent);
        border-radius: 50%;
        animation: wt-spin 0.8s linear infinite;
        animation-play-state: var(--wt-spinner-play-state, running);
      }

      @keyframes wt-spin {
        to {
          transform: rotate(360deg);
        }
      }

      @media (prefers-reduced-motion: reduce) {
        .ring {
          animation: none;
        }
      }

      /* A contrast theme paints every border in one system colour, so the arc would not be seen
         to turn. The track is dropped rather than painted GrayText, which a theme need not set
         apart from its text. */
      @media (forced-colors: active) {
        .ring {
          forced-color-adjust: none;
          border-color: transparent;
          border-top-color: var(--wt-spinner-forced-arc, CanvasText);
        }
      }
    `,
  ];

  @property({ reflect: true }) size: WtSpinnerSize = "md";
  /** The accessible name of the progress bar — what a screen reader reads on reaching it. */
  @property() label = "Loading";
  /** Purely visual: no role, hidden from assistive tech (a host control, or a status text
   * beside it, carries the state). */
  @property({ type: Boolean, reflect: true }) decorative = false;

  override render() {
    return this.decorative
      ? html`<span class="ring" aria-hidden="true"></span>`
      : html`<span class="ring" role="progressbar" aria-label=${this.label}></span>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-spinner": WtSpinner;
  }
}
