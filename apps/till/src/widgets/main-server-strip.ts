import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, buttonRowStyles, TickingClock } from "@waitron/ui";
import { dangerIcon, dangerPanelStyles } from "@waitron/ui/src/danger-panel.js";
import { elapsedAgo, fill, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { trackDialog } from "./track-dialog.js";

@customElement("till-main-server-strip")
export class TillMainServerStrip extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
    new TickingClock(this, 1000, () => this.silentSince !== null);
  }

  static override styles = [
    baseStyles,
    buttonRowStyles,
    css`
      :host {
        display: block;
      }
      dialog {
        inset: 0;
        margin: 0;
        padding: 0;
        border: 0;
        width: 100%;
        height: 100%;
        max-width: none;
        max-height: none;
        background: var(--wt-color-danger);
      }
      dialog:modal,
      dialog .strip {
        overscroll-behavior: contain;
      }
      dialog::backdrop {
        overflow: hidden;
        overscroll-behavior: contain;
      }
      .strip {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2) var(--wt-space-3);
        margin: 0;
        padding: var(--wt-space-2) var(--wt-space-3);
        background: var(--wt-color-danger);
        color: var(--wt-color-on-danger);
      }
      .strip > .with-button-row,
      .words {
        flex: 1 1 auto;
      }
      .words p {
        margin: 0;
      }
      .heading {
        font-weight: var(--wt-font-weight-bold);
      }
      .carries-on {
        flex: 1 1 100%;
        margin: 0;
        font-size: var(--wt-font-size-sm);
      }
      :host([panel]) .strip {
        position: fixed;
        inset: 0;
        z-index: 1;
        overflow: auto;
        flex-direction: column;
        flex-wrap: nowrap;
        /* Plain centring pushes the heading above the scrollable area once the content outgrows a short screen. */
        justify-content: safe center;
        gap: var(--wt-space-4);
        padding: var(--wt-space-5);
        text-align: center;
      }
      :host([panel]) .words,
      :host([panel]) .carries-on {
        flex: none;
        max-width: var(--wt-till-form-column-width);
      }
      :host([panel]) .heading {
        margin-block-end: var(--wt-space-2);
        font-size: var(--wt-font-size-xl);
      }
      :host([panel]) .last-contact {
        font-size: var(--wt-font-size-lg);
      }
      :host([panel]) wt-button {
        width: 100%;
        max-width: var(--wt-till-form-column-width);
      }
      :host([panel]) wt-button::part(button) {
        background: var(--wt-color-on-danger);
        color: var(--wt-color-danger);
        border-color: var(--wt-color-on-danger);
      }
      :host([panel]) wt-button::part(button):hover:not(:disabled) {
        border-color: var(--wt-color-danger);
      }
      :host([panel]) .carries-on {
        font-size: var(--wt-font-size-md);
      }
      ${dangerPanelStyles(".strip[data-danger-panel]")}
      .words:has(+ .button-row > [data-try-now]:only-child) {
        flex-basis: min-content;
        overflow-wrap: break-word;
      }
      .words:has(+ .button-row > [data-try-now]:only-child) .heading {
        text-wrap: balance;
      }
      .button-row > [data-try-now]:only-child {
        margin-inline-start: auto;
      }
      .strip[data-danger-panel] > [data-danger-icon] {
        align-self: flex-start;
      }
      .strip[data-danger-panel] p {
        margin: 0;
      }
      .strip[data-danger-panel] > .carries-on {
        font-size: inherit;
      }
    `,
  ];

  @property({ type: Boolean }) spareAnswering = false;
  @property({ type: Boolean }) noBoxAnswering = false;
  @property({ type: Boolean }) showSwitch = false;
  @property({ type: Boolean }) switchBusy = false;
  @property({ type: Boolean }) refused = false;
  @property({ type: Boolean }) showCloud = false;
  @property({ type: Boolean }) cloudBusy = false;
  @property({ type: Boolean }) cloudRefused = false;
  /** While no box answers, offer Try again, which asks the boxes again through a `try-now` event. */
  @property({ type: Boolean }) showTryNow = false;
  /** When the main box was first found silent; the last contact is drawn only while it is set. */
  @property({ attribute: false }) silentSince: number | null = null;
  /** When the main box last answered; the last contact counts up from it once a second. */
  @property({ attribute: false }) lastAnsweredAt: number | null = null;
  @property({ type: Boolean, reflect: true }) panel = false;
  @property({ type: Boolean }) modal = false;

  override updated(): void {
    this.#showModal();
  }

  #showModal(): void {
    const dialog = this.renderRoot.querySelector("dialog");
    if (dialog?.isConnected && !dialog.open) dialog.showModal();
  }

  #lastContact(): string {
    // With no answer since the page loaded, the first unanswered probe is the earliest moment known.
    const since = this.lastAnsweredAt ?? this.silentSince ?? 0;
    return fill(t("server.last_contact_ago"), { ago: elapsedAgo(since, Date.now()) });
  }

  override render() {
    const switchable = this.spareAnswering && this.showSwitch;
    const answering = (this.showCloud && this.cloudRefused) || (switchable && this.refused);
    const heading =
      this.showCloud && this.cloudRefused
        ? "cloud_emergency.main_answering"
        : switchable && this.refused
          ? "server.main_still_answering"
          : this.noBoxAnswering && !switchable
            ? "server.none_answering"
            : "server.main_silent";
    const danger = heading === "server.none_answering" && !this.panel && !this.modal;
    const words = html`<p class="heading" id="outage-heading" ?data-danger-title=${danger}>
        ${t(heading)}
      </p>
      ${
        answering || this.silentSince === null
          ? nothing
          : html`<p class="last-contact" aria-live="off" data-last-contact>
              ${this.#lastContact()}
            </p>`
      }`;
    const actions = html`
      ${
        switchable
          ? html`<wt-button
              variant="secondary"
              size=${this.panel ? "lg" : "md"}
              data-switch-to-spare
              .loading=${this.switchBusy}
              @click=${() =>
                this.dispatchEvent(
                  new CustomEvent("switch-to-spare", { bubbles: true, composed: true }),
                )}
              >${t("server.switch_to_spare")}</wt-button
            >`
          : nothing
      }
      ${
        this.noBoxAnswering && this.showTryNow
          ? html`<wt-button
              variant="secondary"
              size=${this.panel ? "lg" : "md"}
              data-try-now
              @click=${() =>
                this.dispatchEvent(new CustomEvent("try-now", { bubbles: true, composed: true }))}
              >${t("server.try_again")}</wt-button
            >`
          : nothing
      }
      ${
        this.showCloud
          ? html`<wt-button
              variant="secondary"
              size=${this.panel ? "lg" : "md"}
              data-danger-alternative
              data-start-in-cloud
              .loading=${this.cloudBusy}
              @click=${() => this.dispatchEvent(new CustomEvent("start-in-cloud", { bubbles: true, composed: true }))}
              >${t("cloud_emergency.start")}</wt-button
            >`
          : nothing
      }
    `;
    const content = html`<div
      class="strip"
      role=${this.modal ? nothing : "alert"}
      data-main-server-strip
      ?data-danger-panel=${danger}
    >
      ${danger ? dangerIcon("no-wifi") : nothing}
      ${
        !this.panel && !this.modal && (this.showCloud || (this.noBoxAnswering && this.showTryNow))
          ? html`<div class="with-button-row" ?data-danger-words=${danger}>
              <div class="words">${words}</div>
              <div class="button-row">${actions}</div>
            </div>`
          : html`<div class="words" ?data-danger-words=${danger}>${words}</div>
              ${actions}`
      }
      ${answering ? nothing : html`<p class="carries-on" data-carries-on>${t("server.carries_on")}</p>`}
      <slot></slot>
    </div>`;
    return this.modal
      ? html`<dialog
          ${trackDialog()}
          aria-labelledby="outage-heading"
          closedby="none"
          @cancel=${(event: Event) => event.preventDefault()}
          @close=${this.#showModal}
        >
          ${content}
        </dialog>`
      : content;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-main-server-strip": TillMainServerStrip;
  }
}
