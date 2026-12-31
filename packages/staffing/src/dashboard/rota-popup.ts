import { LitElement, css, html } from "lit";
import { customElement, property, query } from "lit/decorators.js";
import { baseStyles, popupSurfaceStyles, visuallyHiddenStyles } from "@waitron/ui";
import { positionAnchoredPopup, showAnchoredPopup } from "@waitron/ui/src/popup-helpers.js";

/** A rota menu beside the button that opened it; its content is its default slot. Sends
 *  `rota-popup-close` when it closes for any reason. */
@customElement("rota-popup")
export class RotaPopup extends LitElement {
  static override styles = [
    baseStyles,
    css`
      [popover] {
        position: fixed;
        inset: auto;
        left: 0;
        top: 0;
        margin: 0;
        box-sizing: border-box;
        width: max-content;
        max-width: calc(100vw - 2 * var(--wt-space-2));
        max-height: calc(100vh - 2 * var(--wt-space-2));
        overflow: auto;
        padding: var(--wt-space-3);
        ${popupSurfaceStyles}
      }
      ::slotted(.cost-failed) {
        display: block;
        margin-block-start: var(--wt-space-3);
      }
      ::slotted(.cost-context) {
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
        margin-block-end: var(--wt-space-3);
      }
      h2 {
        ${visuallyHiddenStyles}
      }
    `,
  ];

  /** Read by screen readers, and focused on open. */
  @property() heading = "";

  @query("[popover]") private popup!: HTMLElement;
  @query(".content") private content!: HTMLElement;
  @query("h2") private headingEl!: HTMLElement;

  #anchor: HTMLElement | undefined;
  #focusWasInside = false;
  #stopWatching?: () => void;
  readonly #resized = new ResizeObserver(() => {
    if (this.shown) positionAnchoredPopup(this.popup, this.#anchor!, "side");
  });

  show(anchor: HTMLElement): void {
    this.#anchor = anchor;
    const opening = !this.shown;
    this.#stopFollowing();
    this.#stopWatching = showAnchoredPopup(this.popup, anchor, "side");
    if (!this.shown) return;
    this.#resized.observe(this.content);
    if (opening) this.headingEl.focus({ preventScroll: true });
  }

  hide(): void {
    if (this.shown) this.popup.hidePopover();
  }

  get shown(): boolean {
    return this.popup.matches(":popover-open");
  }

  #stopFollowing(): void {
    this.#stopWatching?.();
    this.#stopWatching = undefined;
    this.#resized.disconnect();
  }

  override disconnectedCallback(): void {
    this.#stopFollowing();
    super.disconnectedCallback();
  }

  #beforeToggle(event: ToggleEvent): void {
    if (event.newState !== "closed") return;
    this.#stopFollowing();
    this.#focusWasInside =
      this.shadowRoot!.activeElement !== null ||
      this.contains((this.getRootNode() as Document | ShadowRoot).activeElement);
  }

  #toggle(event: ToggleEvent): void {
    if (event.newState !== "closed") return;
    if (this.#focusWasInside) this.#anchor!.focus({ preventScroll: true });
    this.dispatchEvent(
      new CustomEvent("rota-popup-close", { detail: {}, bubbles: true, composed: true }),
    );
  }

  protected override render() {
    return html`<div
      popover="auto"
      role="dialog"
      aria-labelledby="heading"
      @beforetoggle=${this.#beforeToggle}
      @toggle=${this.#toggle}
    >
      <h2 id="heading" tabindex="-1">${this.heading}</h2>
      <div class="content"><slot></slot></div>
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rota-popup": RotaPopup;
  }
}
