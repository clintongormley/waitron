import { LitElement, css, html, nothing } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { baseStyles, popupSurfaceStyles } from "../base-styles.js";
import { delegatesFocusShadowRootOptions, uniqueId } from "../interactive.js";
import { HelpModeController } from "../help-mode.js";
import { positionTooltip, watchPopupAnchor } from "../popup-helpers.js";

@customElement("wt-help-tooltip")
export class WtHelpTooltip extends LitElement {
  static override shadowRootOptions = delegatesFocusShadowRootOptions;
  static override styles = [
    baseStyles,
    css`
      :host {
        display: inline-flex;
        vertical-align: middle;
      }

      button {
        display: inline-grid;
        width: var(--wt-tap-min);
        height: var(--wt-tap-min);
        padding: 0;
        border: 0;
        background: transparent;
        color: var(--wt-color-text-muted);
        cursor: pointer;
        place-items: center;
      }

      button:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }

      .icon {
        display: inline-grid;
        width: calc(var(--wt-space-6) - var(--wt-space-2));
        height: calc(var(--wt-space-6) - var(--wt-space-2));
        border: 1px solid currentColor;
        border-radius: var(--wt-radius-full);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
        place-items: center;
      }

      :host([mode="help-mode"]:not([data-help-on])) {
        display: none;
      }

      /* Hangs over the top trailing corner of the nearest positioned box: a primitive that offers a
         help slot positions the slot's wrapper. */
      :host([mode="help-mode"][data-help-on]:not([placement="inline"])) {
        position: absolute;
        inset-block-start: 0;
        inset-inline-end: 0;
        margin-block-start: calc(var(--wt-help-badge-target) / -2);
        margin-inline-end: calc(var(--wt-help-badge-target) / -2);
      }

      :host([mode="help-mode"][placement="inline"]) {
        flex: none;
      }

      :host([mode="help-mode"]) button {
        width: var(--wt-help-badge-target);
        height: var(--wt-help-badge-target);
      }

      :host([mode="help-mode"]) .icon {
        width: var(--wt-help-badge-size);
        height: var(--wt-help-badge-size);
        border: 0;
        background: var(--wt-color-primary);
        color: var(--wt-color-on-primary);
      }

      [popover] {
        position: fixed;
        margin: 0;
        max-width: var(--wt-dialog-max-width);
        padding: var(--wt-space-2) var(--wt-space-3);
        ${popupSurfaceStyles}
        font-weight: var(--wt-font-weight-normal);
      }

      [part="guide"] {
        display: inline-flex;
        align-items: center;
        min-height: var(--wt-tap-min);
        margin-block-start: var(--wt-space-1);
        color: var(--wt-color-primary-text);
      }

      [part="guide"]:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
    `,
  ];

  @property({ attribute: "aria-label" }) override ariaLabel: string | null = null;
  /** `help-mode` follows the help switch; anything else is always visible. */
  @property({ reflect: true }) mode: "always" | "help-mode" = "always";
  /** The link is drawn only when both `guide-href` and `guide-label` are set. */
  @property({ attribute: "guide-href" }) guideHref = "";
  @property({ attribute: "guide-label" }) guideLabel = "";
  @state() private open = false;

  private readonly tooltipId = uniqueId("wt-help-tooltip");
  private readonly textId = uniqueId("wt-help-tooltip-text");

  @query("button") private trigger!: HTMLButtonElement;
  @query("[popover]") private popup!: HTMLElement;

  readonly #help = new HelpModeController(this);
  #hasText = false;
  private stopWatchingAnchor?: () => void;

  constructor() {
    super();
    new MutationObserver(() => this.requestUpdate()).observe(this, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  }

  override willUpdate(): void {
    // Any element counts as text: it may draw its words in its own shadow root.
    this.#hasText = this.childElementCount > 0 || this.textContent.trim() !== "";
    // Only the help-mode CSS reads this attribute, so it follows the switch alone.
    this.toggleAttribute("data-help-on", this.#help.on);
  }

  override updated(): void {
    if (this.mode === "help-mode" && !this.#help.on) this.hide();
  }

  /** Closes the box if it is open. Does nothing before the first render, where there is no box. */
  hide(): void {
    if (this.hasUpdated) this.popup.hidePopover();
  }

  private onToggle(): void {
    this.open = this.popup.matches(":popover-open");
    if (this.open) {
      document.addEventListener("keydown", this.onDocumentKeydown, { capture: true });
      document.addEventListener("focusin", this.onDocumentFocusin, { capture: true });
    } else {
      this.stopWatching();
      document.removeEventListener("keydown", this.onDocumentKeydown, { capture: true });
      document.removeEventListener("focusin", this.onDocumentFocusin, { capture: true });
    }
  }

  override disconnectedCallback(): void {
    this.open = false;
    this.stopWatching();
    document.removeEventListener("keydown", this.onDocumentKeydown, { capture: true });
    document.removeEventListener("focusin", this.onDocumentFocusin, { capture: true });
    super.disconnectedCallback();
  }

  private onTriggerClick(event: MouseEvent): void {
    // `popovertarget` makes this button the declared invoker, which exempts it from light-dismiss;
    // otherwise a trusted click closes the popover before this handler runs, and it reopens it. Being
    // an invoker also gives the click a native toggle of its own, suppressed here.
    event.preventDefault();
    if (this.popup.matches(":popover-open")) {
      this.popup.hidePopover();
      return;
    }
    // Show synchronously so the box has real dimensions to position against before the first paint.
    this.popup.showPopover();
    this.positionTooltip();
    window.addEventListener("resize", this.positionTooltip);
    this.stopWatchingAnchor?.();
    this.stopWatchingAnchor = watchPopupAnchor(this.trigger, this.positionTooltip, () =>
      this.hide(),
    );
  }

  private stopWatching(): void {
    window.removeEventListener("resize", this.positionTooltip);
    this.stopWatchingAnchor?.();
    this.stopWatchingAnchor = undefined;
  }

  /** Escape closes only this tooltip, never an enclosing dismissible dialog too. */
  private readonly onDocumentKeydown = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    this.popup.hidePopover();
    this.trigger.focus();
  };

  private readonly onDocumentFocusin = (event: FocusEvent): void => {
    if (!event.composedPath().includes(this)) this.popup.hidePopover();
  };

  private onGuideClick(event: MouseEvent): void {
    event.stopPropagation();
    const open = this.dispatchEvent(
      new CustomEvent<{ href: string }>("wt-guide-open", {
        detail: { href: this.guideHref },
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    if (!open) event.preventDefault();
    this.popup.hidePopover();
  }

  private readonly positionTooltip = (): void => {
    if (!this.popup.matches(":popover-open")) return;
    const gap = parseFloat(getComputedStyle(this).getPropertyValue("--wt-space-1")) || 0;
    positionTooltip(this.trigger, this.popup, gap);
  };

  override render() {
    // A link inside a role="tooltip" box would be read as part of the description, so with a link
    // only the text is the tooltip. The box stays one element in both shapes: a removed popover
    // closes without a toggle event, which would leave `open` and the document listeners behind.
    const guide = this.guideHref !== "" && this.guideLabel !== "";
    const describedBy = !guide ? this.tooltipId : this.#hasText ? this.textId : nothing;
    return html`
      <button
        type="button"
        aria-label=${this.ariaLabel ?? nothing}
        aria-expanded=${this.open}
        aria-describedby=${this.open ? describedBy : nothing}
        popovertarget=${this.tooltipId}
        @click=${this.onTriggerClick}
      >
        <span class="icon" aria-hidden="true">?</span>
      </button>
      <div
        id=${this.tooltipId}
        popover
        role=${guide ? nothing : "tooltip"}
        @toggle=${this.onToggle}
      >
        ${
          guide
            ? html`${
                  this.#hasText
                    ? html`<div id=${this.textId} role="tooltip"><slot></slot></div>`
                    : nothing
                }<a
                  part="guide"
                  href=${this.guideHref}
                  target="_blank"
                  rel="noopener"
                  @click=${this.onGuideClick}
                  >${this.guideLabel}</a
                >`
            : html`<slot></slot>`
        }
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-help-tooltip": WtHelpTooltip;
  }
}
