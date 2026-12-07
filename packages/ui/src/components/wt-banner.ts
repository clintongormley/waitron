import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";
import { dangerPanelIcon, dangerPanelStyles, type DangerPanelIcon } from "../danger-panel.js";
import { delegatesFocusShadowRootOptions } from "../interactive.js";
import "./wt-button.js";

export type WtBannerTone = "info" | "error";
export type WtBannerVariant = "strip" | "panel";

/**
 * A full-width strip with one message and, when given an action label, one action. The `panel`
 * variant is the danger panel instead, whatever its tone.
 */
@customElement("wt-banner")
export class WtBanner extends LitElement {
  static override shadowRootOptions = delegatesFocusShadowRootOptions;

  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        background: var(--wt-color-surface-raised);
        color: var(--wt-color-text);
        border-block-end: 1px solid var(--wt-color-border);
        border-inline-start: var(--wt-space-1) solid var(--wt-color-primary);
      }

      :host([tone="error"]) {
        border-inline-start-color: var(--wt-color-danger);
        border-block-end-color: var(--wt-color-danger);
      }

      .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2) var(--wt-space-3);
        padding: var(--wt-space-2) var(--wt-space-3);
      }

      .content {
        display: flex;
        flex: 1 1 auto;
        align-items: center;
        gap: var(--wt-space-2);
      }

      .message {
        margin: 0;
      }

      :host([variant="panel"]) {
        background: transparent;
        border: 0;
      }
    `,
    dangerPanelStyles(".panel"),
  ];

  @property({ reflect: true }) tone: WtBannerTone = "info";
  @property({ reflect: true }) variant: WtBannerVariant = "strip";
  /** Drawn only by the panel variant. */
  @property({ attribute: "danger-icon" }) dangerIcon: DangerPanelIcon | "" = "";
  @property() message = "";
  @property({ attribute: "action-label" }) actionLabel = "";
  @property({ attribute: "action-variant" }) actionVariant: "primary" | "secondary" | "link" =
    "primary";

  @state() private shown = false;
  #frame = 0;

  /** The message goes in only after the empty region has been through a rendered frame, so it
   * arrives as a change to a live region already on the page rather than together with it. */
  override connectedCallback(): void {
    super.connectedCallback();
    if (!this.hasAttribute("role")) this.setAttribute("role", "status");
    this.shown = false;
    this.#frame = requestAnimationFrame(() => {
      this.#frame = requestAnimationFrame(() => {
        this.#frame = 0;
        this.shown = true;
      });
    });
  }

  override disconnectedCallback(): void {
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    super.disconnectedCallback();
  }

  readonly #onAction = (event: Event): void => {
    event.stopPropagation();
    this.dispatchEvent(
      new CustomEvent("wt-banner-action", { bubbles: true, composed: true, detail: {} }),
    );
  };

  #action() {
    return this.actionLabel === ""
      ? nothing
      : html`<wt-button part="action" .variant=${this.actionVariant} @click=${this.#onAction}
          >${this.actionLabel}</wt-button
        >`;
  }

  override render(): TemplateResult {
    const message = this.shown ? html`<slot name="message">${this.message}</slot>` : nothing;
    if (this.variant === "panel")
      return html`<div class="bar panel" part="bar">
        ${this.dangerIcon === "" ? nothing : dangerPanelIcon(this.dangerIcon)}
        <p class="message" data-danger-title>${message}</p>
        ${this.#action()}
      </div>`;
    return html`<div class="bar" part="bar">
      <div class="content" part="content">
        <slot name="icon"></slot>
        <p class="message">${message}</p>
      </div>
      ${this.#action()}
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-banner": WtBanner;
  }
}
