import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, query } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";
import { tabbables } from "../tabbable.js";
import {
  menuSheetForcedEdgeStyles,
  menuSheetHandleStyles,
  menuSheetHeadingStyles,
  menuSheetLayerStyles,
  menuSheetRowsStyles,
  menuSheetSurfaceStyles,
  sheetEnterStyles,
  sheetLayerOpenStyles,
  sheetLayerStyles,
  sheetSurfaceStyles,
} from "./menu-sheet-styles.js";

export type WtStepSheetDismissReason = "escape" | "backdrop";

/** A bottom sheet its page opens and closes through `open`; Escape and a tap on the dimmed page
 * only ask, through `wt-step-sheet-dismiss`: unlike `wt-close`, it reports nothing closed, so a
 * handler for an enclosing dialog's `wt-close` never takes it for its own. */
@customElement("wt-step-sheet")
export class WtStepSheet extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: contents;
      }
      [popover] {
        position: fixed;
        margin: 0;
        color: var(--wt-color-text);
        text-align: start;
        ${sheetLayerStyles}
        ${menuSheetLayerStyles}
      }
      [popover]:is(:popover-open, .\\:popover-open) {
        ${sheetLayerOpenStyles}
      }
      .sheet {
        display: flex;
        flex-direction: column;
        ${sheetSurfaceStyles}
        ${menuSheetSurfaceStyles}
      }
      .sheet:focus {
        outline: none;
      }
      .sheet::before {
        ${menuSheetHandleStyles}
      }
      h2 {
        ${menuSheetHeadingStyles}
      }
      .back {
        display: flex;
        align-items: center;
        align-self: start;
        gap: calc(var(--wt-space-1) * 1.5);
        min-height: var(--wt-tap-min);
        margin: 0;
        padding: var(--wt-space-2) calc(var(--wt-space-3) + var(--wt-space-1) / 2) 0;
        border: 0;
        background: transparent;
        color: var(--wt-color-primary-text);
        font: inherit;
        font-size: calc((3 * var(--wt-font-size-md) + var(--wt-font-size-lg)) / 4);
        font-weight: var(--wt-font-weight-bold);
        text-align: start;
        cursor: pointer;
      }
      .back:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
      .message {
        margin: 0;
        padding: var(--wt-space-1) var(--wt-menu-row-padding-start) var(--wt-space-2);
        color: var(--wt-color-text);
        font-size: var(--wt-font-size-md);
      }
      .rows {
        ${menuSheetRowsStyles}
      }
      @media (forced-colors: active) {
        .sheet {
          ${menuSheetForcedEdgeStyles}
        }
      }
      @media (prefers-reduced-motion: no-preference) {
        [popover]:is(:popover-open, .\\:popover-open) .sheet {
          ${sheetEnterStyles}
        }
      }
    `,
  ];

  @property({ type: Boolean, reflect: true }) open = false;
  @property() heading = "";
  /** What the step is about, drawn after "‹" on the Back button; no Back without it. */
  @property({ attribute: "back-label" }) backLabel = "";
  /** While set, no row takes a tap or a key. */
  @property({ type: Boolean, reflect: true }) busy = false;
  @property() message = "";

  @query("[popover]") private layer!: HTMLElement;
  @query(".sheet") private sheet!: HTMLElement;
  @query(".rows") private rows!: HTMLElement;
  #opener: HTMLElement | null = null;

  override connectedCallback(): void {
    super.connectedCallback();
    // A popover taken off the page closes; put back, it opens again.
    if (this.hasUpdated && this.open) void this.updateComplete.then(() => this.#show());
  }

  override updated(changed: PropertyValues<this>): void {
    if (!changed.has("open")) return;
    if (this.open) this.#show();
    else if (changed.get("open") === true) this.#hide();
  }

  #show(): void {
    if (!this.isConnected || this.layer.matches(":popover-open")) return;
    this.#opener = deepActiveElement();
    this.layer.showPopover();
    const first = [...tabbables(this.rows, undefined, true)].find(
      (control) => control.getAttribute("aria-disabled") !== "true",
    );
    (first ?? this.renderRoot.querySelector<HTMLElement>(".back") ?? this.sheet).focus();
  }

  #hide(): void {
    const focusInside = this.matches(":focus-within") || this.sheet.matches(":focus-within");
    if (this.layer.matches(":popover-open")) this.layer.hidePopover();
    if (focusInside && this.#opener?.isConnected) this.#opener.focus();
    this.#opener = null;
  }

  #dismiss(reason: WtStepSheetDismissReason): void {
    this.dispatchEvent(
      new CustomEvent("wt-step-sheet-dismiss", { detail: { reason }, bubbles: true, composed: true }),
    );
  }

  private onLayerClick(event: MouseEvent): void {
    if (event.target !== this.layer) return;
    event.stopPropagation();
    this.#dismiss("backdrop");
  }

  private onKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    this.#dismiss("escape");
  }

  private onBack(event: MouseEvent): void {
    event.stopPropagation();
    this.dispatchEvent(
      new CustomEvent("wt-step-sheet-back", { detail: {}, bubbles: true, composed: true }),
    );
  }

  // While capturing, so a busy sheet's row never sees the click, from a tap or from a key.
  private readonly holdWhileBusy = {
    capture: true,
    handleEvent: (event: Event) => {
      if (!this.busy) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
  };

  override render() {
    return html`
      <div part="layer" popover="manual" @click=${this.onLayerClick} @keydown=${this.onKeydown}>
        <div
          class="sheet"
          part="sheet"
          role="dialog"
          tabindex="-1"
          aria-labelledby=${this.heading ? "heading" : nothing}
          aria-busy=${this.busy ? "true" : nothing}
        >
          ${
            this.backLabel
              ? html`<button type="button" class="back" part="back" @click=${this.onBack}>
                  <span aria-hidden="true">‹</span><span>${this.backLabel}</span>
                </button>`
              : nothing
          }
          ${this.heading ? html`<h2 id="heading">${this.heading}</h2>` : nothing}
          ${
            this.message
              ? html`<p class="message" part="message" role="alert">${this.message}</p>`
              : nothing
          }
          <div class="rows" part="rows" @click=${this.holdWhileBusy}><slot></slot></div>
        </div>
      </div>
    `;
  }
}

function deepActiveElement(): HTMLElement | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active instanceof HTMLElement ? active : null;
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-step-sheet": WtStepSheet;
  }
}
