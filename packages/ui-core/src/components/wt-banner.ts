import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";
import { dangerIcon, dangerPanelStyles, type DangerIcon } from "../danger-panel.js";
import { delegatesFocusShadowRootOptions } from "../interactive.js";
import "./wt-button.js";
import "./wt-icon-button.js";

export type WtBannerTone = "info" | "error" | "neutral" | "warning" | "suggestion";
export type WtBannerVariant = "strip" | "panel" | "floating-dismissible";
/** `sentence`: one message, however many sentences, with or without a link. `parts`: a button, or a
 *  second, separate message under a dividing line. */
export type WtBannerHolds = "sentence" | "parts";

@customElement("wt-banner")
export class WtBanner extends LitElement {
  static override shadowRootOptions = delegatesFocusShadowRootOptions;

  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        color: var(--wt-color-text);
      }

      :host(:not([variant="panel"], [variant="floating-dismissible"])) {
        background: var(--wt-color-surface-raised);
        border-block-end: 1px solid var(--wt-color-border);
        border-inline-start: var(--wt-space-1) solid var(--wt-color-primary);
      }

      :host([tone="error"]:not([variant="panel"], [variant="floating-dismissible"])) {
        border-inline-start-color: var(--wt-color-danger);
        border-block-end-color: var(--wt-color-danger);
      }

      :host([tone="info"]) [data-floating-refusal] {
        background: var(--wt-color-surface-raised);
        border-color: var(--wt-color-border);
      }

      :host([tone="neutral"]) [data-floating-refusal] {
        background: var(--wt-color-badge-neutral-tint);
        border-color: var(--wt-color-border);
      }

      :host([tone="warning"]) [data-floating-refusal] {
        border-color: var(--wt-color-warning-pulse-dim);
      }

      :host([tone="warning"]) [data-floating-refusal] > [data-danger-icon] {
        color: inherit;
      }

      :host([tone="warning"]) [data-floating-refusal],
      :host([tone="warning"][variant="strip"]) {
        background: var(--wt-color-notice-warning-tint);
        color: var(--wt-color-warning);
      }

      :host([tone="warning"][variant="strip"]) {
        border: none;
        font-size: calc(var(--wt-font-size-md) * 15 / 14);
        font-weight: var(--wt-font-weight-bold);
      }

      .content [data-danger-icon] {
        flex: none;
        width: var(--wt-space-5);
        height: var(--wt-space-5);
      }

      :host([tone="neutral"][variant="strip"]) {
        background: var(--wt-color-badge-neutral-tint);
        border: none;
        border-radius: var(--wt-radius-md);
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }

      :host([tone="neutral"][variant="strip"]) .bar {
        min-height: var(--wt-banner-strip-height);
        padding-inline: var(--wt-banner-strip-inset);
      }

      :host([variant="floating-dismissible"]) {
        position: var(--wt-floating-refusal-position, absolute);
        inset-block-start: var(--wt-floating-refusal-offset, 0px);
        inset-inline: 0;
        z-index: 4;
      }

      .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2) var(--wt-space-3);
        padding: var(--wt-space-2) var(--wt-space-3);
      }

      :host([tone="suggestion"][variant="strip"]) {
        background: var(--wt-color-suggestion-fill);
        border: none;
        border-radius: var(--wt-radius-md);
      }

      :host([tone="suggestion"]) .bar {
        padding: var(--wt-space-3) var(--wt-space-4);
      }

      :host([tone="suggestion"]) .content {
        flex: 1 1 0;
        min-width: min-content;
      }

      .decisions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-3);
        margin-inline-start: auto;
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
    `,
    dangerPanelStyles(".panel"),
  ];

  @property({ reflect: true }) tone: WtBannerTone = "info";
  @property({ reflect: true }) variant: WtBannerVariant = "strip";
  /** What the floating refusal's message slot holds, which sets its spacing. */
  @property({ reflect: true }) holds: WtBannerHolds = "sentence";
  /** Drawn only by the panel variant. */
  @property({ attribute: "danger-icon" }) dangerIcon: DangerIcon | "" = "";
  @property() message = "";
  @property({ attribute: "action-href" }) actionHref?: string;

  @property({ type: Boolean, attribute: "action-disabled" }) actionDisabled = false;
  @property({ type: Boolean, attribute: "action-loading" }) actionLoading = false;

  @property({ attribute: "action-label" }) actionLabel = "";
  @property({ attribute: "close-label" }) closeLabel = "";
  @property({ attribute: "action-variant" }) actionVariant: "primary" | "secondary" | "link" =
    "primary";

  @state() private shown = false;
  #frame = 0;

  /** The message goes in only after the empty region has been through a rendered frame, so it
   * arrives as a change to a live region already on the page rather than together with it. */
  override connectedCallback(): void {
    super.connectedCallback();
    if (!this.hasAttribute("role")) {
      this.setAttribute("role", this.variant === "floating-dismissible" ? "alert" : "status");
    }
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

  readonly #onClose = (event: Event): void => {
    event.stopPropagation();
    this.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true, detail: {} }));
  };

  #action() {
    return this.actionLabel === ""
      ? nothing
      : html`<wt-button
          part="action"
          .variant=${this.actionVariant}
          .href=${this.actionHref}
          .disabled=${this.actionDisabled}
          .loading=${this.actionLoading}
          @click=${this.actionHref == null ? this.#onAction : nothing}
          >${this.actionLabel}</wt-button
        >`;
  }

  #close() {
    return this.closeLabel === ""
      ? nothing
      : html`<wt-icon-button
          icon="close-thin"
          .label=${this.closeLabel}
          @click=${this.#onClose}
        ></wt-icon-button>`;
  }

  override render(): TemplateResult {
    const message = this.shown ? html`<slot name="message">${this.message}</slot>` : nothing;
    const floating = this.variant === "floating-dismissible";
    if (floating || this.variant === "panel") {
      const icon = floating
        ? this.tone === "error" || this.tone === "warning"
          ? "warning"
          : ""
        : this.dangerIcon;
      return html`<div
        class="bar panel"
        data-floating-refusal=${floating ? this.holds : nothing}
        part="bar"
      >
        ${icon === "" ? nothing : dangerIcon(icon)}
        <p class="message" data-danger-title>${message}</p>
        ${floating ? this.#close() : this.#action()}
      </div>`;
    }
    return html`<div class="bar" part="bar">
      <div class="content" part="content">
        <slot name="icon">${this.tone === "warning" ? dangerIcon("warning") : nothing}</slot>
        <p class="message">${message}</p>
      </div>
      ${
        this.tone === "suggestion"
          ? html`<div class="decisions"><slot name="secondary"></slot>${this.#action()}</div>`
          : this.#action()
      }
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-banner": WtBanner;
  }
}
