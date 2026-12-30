import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";
import { focusAsHeading } from "../heading-focus.js";
import "./wt-button.js";
import "./wt-icon.js";

@customElement("wt-top-bar")
export class WtTopBar extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        container: top-bar / inline-size;
        /* Measure the query in title sizes without enlarging slotted actions. */
        line-height: var(--wt-font-size-lg);
      }

      header {
        display: grid;
        line-height: normal;
        container-type: inline-size;
        grid-template-columns: minmax(min-content, 1fr) minmax(0, max-content) minmax(
            min-content,
            1fr
          );
        align-items: center;
        gap: var(--wt-space-1);
        min-block-size: calc(var(--wt-tap-min) + var(--wt-space-3));
        padding-inline: var(--wt-space-1);
        border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
        background: var(--wt-color-surface);
      }

      .back {
        max-inline-size: calc(100cqi / 3);
      }

      h2 {
        margin: 0;
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
        text-align: center;
      }

      .subtitle {
        display: block;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-normal);
      }

      wt-button {
        min-inline-size: 0;
        max-inline-size: 100%;
        --wt-action-padding: 0 var(--wt-space-1);
        --wt-action-text: var(--wt-color-primary-text);
        --wt-action-font-size: var(--wt-font-size-md);
        --wt-button-justify: start;
        --wt-action-text-align: start;
        --wt-action-gap: var(--wt-space-1);
      }

      .back-label,
      .title,
      .subtitle {
        min-inline-size: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        text-wrap: nowrap;
      }

      .title {
        display: block;
      }

      .subtitle:has(span) {
        display: flex;
        justify-content: center;
      }

      .subtitle > * {
        overflow: hidden;
        text-overflow: ellipsis;
      }

      /* An invisible character keeps the space where the two parts meet. */
      .subtitle > :first-child::after,
      .subtitle > :last-child::before {
        content: "\\2060";
      }

      .subtitle > :last-child {
        flex: none;
        max-inline-size: 100%;
      }

      :host([wrap-heading]) header {
        grid-template-columns: minmax(0, 1fr) minmax(0, max-content) minmax(0, 1fr);
        column-gap: var(--wt-space-3);
        padding-block: var(--wt-space-1);
      }

      /* Each side is at least as wide as the Back link, up to about a third of the bar, the title
         wrapping to give that room. The far side's room is a hidden copy of the link, so the
         title stays centred; a wide trailing action can still pull it off centre. */
      :host([wrap-heading][keep-back]) header {
        grid-template-columns: minmax(min-content, 1fr) minmax(0, max-content) minmax(
            min-content,
            1fr
          );
      }

      :host([wrap-heading][keep-back]) .action,
      .back-room {
        grid-area: 1 / 3;
      }

      .back-room {
        block-size: 0;
        overflow: hidden;
        visibility: hidden;
      }

      :host([wrap-heading]) h2 {
        max-inline-size: calc(
          100cqi - 2 *
            (var(--wt-tap-min) + var(--wt-space-6) + var(--wt-space-5) + var(--wt-space-3))
        );
      }

      :host([wrap-heading]) :is(.title, .subtitle) {
        overflow-wrap: anywhere;
        text-wrap: wrap;
      }

      :host([wrap-heading]) .title {
        text-wrap: balance;
      }

      @container top-bar (width < 18.7lh) {
        :host(:not([single-line], [wrap-heading])) header {
          grid-template-rows:
            calc(var(--wt-tap-min) + var(--wt-space-3) - var(--wt-field-line-width))
            auto;
          row-gap: 0;
        }

        :host(:not([single-line], [wrap-heading])) h2 {
          grid-column: 2;
          grid-row: 1 / 3;
        }

        :host(:not([single-line], [wrap-heading])) :is(.title, .subtitle) {
          display: block;
          overflow-wrap: anywhere;
          text-wrap: balance;
        }
      }

      wt-icon {
        color: var(--wt-color-primary-text);
        inline-size: calc(var(--wt-space-4) + var(--wt-space-1));
        block-size: calc(var(--wt-space-4) + var(--wt-space-1));
        flex: none;
      }

      .back wt-icon[name="home"] {
        inline-size: var(--wt-space-5);
        block-size: var(--wt-space-5);
      }

      .close wt-icon {
        color: var(--wt-color-text);
        inline-size: var(--wt-font-size-xl);
        block-size: var(--wt-font-size-xl);
      }

      .action {
        justify-self: end;
      }
    `,
  ];

  @property() heading = "";
  @property() subtitle: string | null = "";
  /** The end of `subtitle`, cut only when it is too long by itself. */
  @property({ attribute: "subtitle-end" }) subtitleEnd = "";
  @property({ attribute: "back-label" }) backLabel: string | null = "";
  @property({ attribute: "back-accessible-label" }) backAccessibleLabel: string | null = null;
  @property({ attribute: "back-icon" }) backIcon = "";
  /** Draws an icon-only close in place of Back, named by this label; it sends the same `wt-back`. */
  @property({ attribute: "close-label" }) closeLabel: string | null = "";
  @property({ type: Boolean, attribute: "back-disabled" }) backDisabled = false;
  @property({ type: Boolean, attribute: "wrap-heading", reflect: true }) wrapHeading = false;
  @property({ type: Boolean, attribute: "single-line", reflect: true }) singleLine = false;
  /** With `wrap-heading`, the title wraps to keep the Back label whole, up to about a third of the
   * bar's width; it stays centred only on a bar with no wide trailing action. */
  @property({ type: Boolean, attribute: "keep-back", reflect: true }) keepBack = false;

  focusHeading(): void {
    const heading = this.renderRoot.querySelector<HTMLElement>("h2");
    if (heading) focusAsHeading(heading);
  }

  private back(event: Event): void {
    event.stopPropagation();
    this.dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true, detail: {} }));
  }

  override render() {
    const closeLabel = this.closeLabel?.trim() ?? "";
    const backLabel = this.backLabel ?? "";
    const subtitle = this.subtitle ?? "";
    const back =
      closeLabel !== ""
        ? html`<wt-button
            class="close"
            variant="ghost"
            aria-label=${closeLabel}
            .disabled=${this.backDisabled}
            @click=${this.back}
            ><wt-icon name="close"></wt-icon
          ></wt-button>`
        : backLabel === ""
          ? nothing
          : html`<wt-button
              variant="ghost"
              aria-label=${this.backAccessibleLabel ?? (this.backIcon ? backLabel : nothing)}
              .disabled=${this.backDisabled}
              @click=${this.back}
              ><wt-icon name=${this.backIcon || "chevron-left"}></wt-icon
              >${this.backIcon ? nothing : html`<span class="back-label" part="back-label">${backLabel}</span>`}</wt-button
            >`;
    return html`<header part="bar">
      <div class="back" part="back">${back}</div>
      <h2 part="heading">
        <span class="title"><slot name="title">${this.heading}</slot></span>
        ${subtitle === "" ? nothing : html`<span class="subtitle" part="subtitle">${this.subtitleEnd && subtitle.endsWith(this.subtitleEnd) ? html`<span>${subtitle.slice(0, -this.subtitleEnd.length)}</span><span>${this.subtitleEnd}</span>` : subtitle}</span>`}
      </h2>
      <div class="action"><slot name="action"></slot></div>
      ${
        this.keepBack && this.wrapHeading && back !== nothing
          ? html`<div class="back back-room" aria-hidden="true" inert>${back}</div>`
          : nothing
      }
    </header>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-top-bar": WtTopBar;
  }
}
