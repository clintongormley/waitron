import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, disabledStyles } from "../base-styles.js";
import { onModalChange, underModal } from "../modal-layer.js";
import "./wt-icon.js";

export type WtToastTone = "info" | "error";
export type WtToastVariant = "notice" | "bar";

/**
 * A brief notice. Both live regions are always in the document, so a screen reader announces the
 * message when it appears. Positioning belongs to the consumer. While the most recently opened
 * modal window is one it is not inside, an open toast waits unseen, and its countdown with it: that
 * window makes everything outside it impossible to press. A `bar` has a plain-text message and
 * a slotted action. Set `duration=0` when the caller owns the expiry.
 */
@customElement("wt-toast")
export class WtToast extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      .toast {
        display: flex;
        align-items: stretch;
        gap: var(--wt-space-1);
        padding: var(--wt-space-1);
        border: 1px solid var(--wt-color-border);
        border-inline-start-width: var(--wt-space-1);
        border-inline-start-color: var(--wt-color-primary);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface-raised);
        color: var(--wt-color-text);
        box-shadow: var(--wt-shadow-2);
      }
      :host([tone="error"]) .toast {
        border-inline-start-color: var(--wt-color-danger);
      }
      button {
        min-width: var(--wt-tap-min);
        min-height: var(--wt-tap-min);
        border: 0;
        border-radius: var(--wt-radius-sm);
        background: transparent;
        color: inherit;
        font: inherit;
        cursor: pointer;
      }
      .message {
        flex: 1 1 auto;
        padding: 0 var(--wt-space-2);
        text-align: start;
      }
      .notice-content {
        display: flex;
        flex: 1;
        min-inline-size: 0;
        flex-wrap: wrap;
        gap: var(--wt-space-1);
      }
      .notice-content .message {
        flex-basis: min(100%, 22ch);
        min-inline-size: 0;
        overflow-wrap: anywhere;
      }
      ::slotted([slot="action"]) {
        flex: none;
        align-self: center;
      }
      .notice-content ::slotted([slot="action"]) {
        max-inline-size: 100%;
      }
      :host([variant="bar"]) .toast {
        align-items: center;
        min-height: var(--wt-toast-bar-height);
        padding: 0 calc(var(--wt-space-1) * 1.5) 0 var(--wt-space-4);
        border: var(--wt-toast-bar-border-width, 0px) solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-toast-bar);
        color: var(--wt-color-on-toast-bar);
        font-size: var(--wt-toast-bar-font-size);
      }
      :host([variant="bar"]) .message {
        padding: 0;
      }
      :host([variant="bar"]) ::slotted([slot="action"]) {
        min-height: var(--wt-tap-min);
        padding: 0 var(--wt-space-3);
        border: 0;
        background: transparent;
        color: var(--wt-color-toast-bar-action);
        font: inherit;
        font-weight: var(--wt-font-weight-bold);
        cursor: pointer;
      }
      :host([variant="bar"]) ::slotted(button[slot="action"]:disabled) {
        ${disabledStyles}
      }
    `,
  ];

  @property({ type: Boolean, reflect: true }) open = false;
  @property({ type: Boolean, reflect: true }) held = false;
  @property({ reflect: true }) tone: WtToastTone = "info";
  @property({ reflect: true }) variant: WtToastVariant = "notice";
  @property() message = "";
  @property({ attribute: "close-label" }) closeLabel = "";
  @property({ type: Number }) duration = 8000;

  #timer: ReturnType<typeof setTimeout> | undefined;
  #hovered = false;
  #underModal = false;
  #stopWatchingModals: (() => void) | undefined;

  readonly #onModalChange = (): void => {
    const under = underModal(this);
    if (under === this.#underModal) return;
    this.#underModal = under;
    // A modal removes the hovered toast without a mouseleave.
    if (under) this.#hovered = false;
    this.requestUpdate();
    this.#schedule();
  };

  /** Opens the toast and restarts its countdown, even when it is already open with the same
   * message: a repeated notice changes no property, so nothing else would restart it. */
  show(): void {
    this.open = true;
    this.#schedule();
  }

  override updated(changed: PropertyValues<this>): void {
    // Removing the hovered element sends no mouseleave, so the flag would stay set.
    if (!this.open || this.held) this.#hovered = false;
    if (
      changed.has("open") ||
      changed.has("message") ||
      changed.has("duration") ||
      changed.has("held")
    )
      this.#schedule();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#stopWatchingModals = onModalChange(this.#onModalChange);
    this.#underModal = underModal(this);
    this.#schedule();
  }

  override disconnectedCallback(): void {
    // Leaving the page takes it from under the pointer without a mouseleave.
    this.#hovered = false;
    clearTimeout(this.#timer);
    this.#stopWatchingModals?.();
    super.disconnectedCallback();
  }

  #schedule(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    // A queued update can reach here after the toast leaves the page.
    if (!this.isConnected || !this.open || this.held || this.#underModal || this.duration <= 0)
      return;
    if (this.#hovered || this.matches(":focus-within")) return;
    this.#timer = setTimeout(() => this.#close(), this.duration);
  }

  readonly #onPointerEnter = (): void => {
    this.#hovered = true;
    this.#schedule();
  };

  readonly #onPointerLeave = (): void => {
    this.#hovered = false;
    this.#schedule();
  };

  // During focusin :focus-within already matches, so this pauses; during focusout it no longer does.
  readonly #onFocusChange = (): void => this.#schedule();

  #close(): void {
    if (!this.open) return;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.open = false;
    this.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true, detail: {} }));
  }

  #onMessage(event: MouseEvent): void {
    event.stopPropagation();
    this.dispatchEvent(
      new CustomEvent("wt-activate", { bubbles: true, composed: true, detail: {} }),
    );
    this.#close();
  }

  #onClose(event: MouseEvent): void {
    event.stopPropagation();
    this.#close();
  }

  #closeButton() {
    return html`<button
      class="close"
      type="button"
      aria-label=${this.closeLabel}
      @click=${this.#onClose}
    >
      <wt-icon name="close"></wt-icon>
    </button>`;
  }

  #barContent() {
    return html`<span class="message">${this.message}</span><slot name="action"></slot>`;
  }

  #noticeContent() {
    const text = this.message;
    return html`<div class="notice-content">
        <button class="message" type="button" @click=${this.#onMessage}>${text}</button>
        <slot name="action"></slot>
      </div>
      ${this.#closeButton()}`;
  }

  override render() {
    const shown = this.open && !this.held && !this.#underModal;
    const toast = shown
      ? html`<div
          class="toast"
          part="toast"
          @mouseenter=${this.#onPointerEnter}
          @mouseleave=${this.#onPointerLeave}
          @focusin=${this.#onFocusChange}
          @focusout=${this.#onFocusChange}
        >
          ${this.variant === "bar" ? this.#barContent() : this.#noticeContent()}
        </div>`
      : nothing;
    return html`<div role="status">${this.tone === "error" ? nothing : toast}</div>
      <div role="alert">${this.tone === "error" ? toast : nothing}</div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-toast": WtToast;
  }
}
