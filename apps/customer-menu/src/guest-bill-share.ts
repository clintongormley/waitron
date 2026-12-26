import type { guestMenuWords } from "@waitron/shared";
import { formMessage, formMessageStyles } from "@waitron/ui-core/components/wt-form-actions";
import { baseStyles, visuallyHiddenStyles } from "@waitron/ui/src/base-styles.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-spinner.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import { CopyFeedback } from "@waitron/ui/src/copy-feedback.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { unsafeHTML } from "lit/directives/unsafe-html.js";
import { focusOrder } from "./guest-table.js";

/** Call waiter and Share QR code: one line while both fit, else one under the other. */
export const billActionStyles = css`
  .bill-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-3);
  }
  .bill-actions > * {
    flex: 1 1 0;
    min-inline-size: max-content;
  }
`;

@customElement("guest-bill-share")
export class GuestBillShare extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    css`
      :host,
      .shared,
      .foot {
        display: grid;
      }
      .shared {
        justify-items: center;
        gap: var(--wt-space-3);
        margin-block-start: var(--wt-space-4);
        text-align: center;
      }
      strong {
        font-size: var(--wt-font-size-lg);
        overflow-wrap: anywhere;
      }
      .code {
        display: grid;
        place-items: center;
        inline-size: min(272px, 100%);
        aspect-ratio: 1;
        border-radius: var(--wt-radius-md);
        overflow: hidden;
      }
      .code svg {
        inline-size: 100%;
      }
      .foot {
        gap: var(--wt-space-3);
        inline-size: 100%;
        margin-block-start: var(--wt-space-2);
      }
      .copied {
        ${visuallyHiddenStyles}
      }
    `,
  ];

  @property({ attribute: false }) link = "";
  @property({ attribute: false }) table = "";
  @property({ attribute: false }) bill = "";
  @property({ attribute: false }) text: ReturnType<typeof guestMenuWords>["text"] = {};
  @state() private open = false;
  /** Undefined while the drawing loads, null when it could not. */
  @state() private code?: string | null;
  @state() private sendFailed = false;
  readonly #copies = new CopyFeedback(this);
  #page?: ShadowRoot;

  override connectedCallback(): void {
    super.connectedCallback();
    this.#page = this.getRootNode() as ShadowRoot;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.open) requestAnimationFrame(() => focusOrder(this.#page!));
    this.open = false;
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (!this.open || !(changed.has("open") || changed.has("link"))) return;
    this.#copies.clear();
    this.sendFailed = false;
    void this.#draw();
  }

  get #url() {
    return location.origin + "/_order/o/" + this.link;
  }

  async #draw() {
    const url = this.#url;
    this.code = undefined;
    const code = await import("@waitron/shared/src/qr.js")
      .then(({ qrSvg }) => qrSvg(url))
      .catch(() => null);
    if (url === this.#url) this.code = code;
  }

  async #send() {
    this.sendFailed = false;
    try {
      await navigator.share({ url: this.#url });
    } catch (error) {
      // The phone's list was closed, or a second press found it already open.
      this.sendFailed = !/^(Abort|InvalidState)Error$/.test((error as DOMException).name);
    }
  }

  async #close() {
    this.open = false;
    await this.updateComplete;
    this.renderRoot.querySelector("wt-button")!.focus();
  }

  #foot() {
    const { text } = this;
    const copied = this.#copies.copied();
    const [label, press, icon] =
      this.code === null
        ? [text.tryAgain, () => this.#draw()]
        : typeof navigator.share === "function"
          ? [text.sendLink, () => this.#send()]
          : [
              copied ? text.copied : text.copyLink,
              () => this.#copies.copy(this.#url),
              copied ? "check" : "menu-copy",
            ];
    return html`<div class="foot" slot="footer">
      ${formMessage(this.code === null || this.sendFailed ? text.checkFailed! : copied === false ? text.copyFailed! : "")}
      <wt-button variant="primary" icon=${icon ?? nothing} @click=${press}>${label}</wt-button>
      <span class="copied" role="status">${copied ? text.copied : ""}</span>
    </div>`;
  }

  override render() {
    const { text, code } = this;
    const label = text.billCode!.replace("{bill}", () => this.bill);
    const about = `${this.table} · ${this.bill}`;
    return html`<wt-button
        variant="secondary"
        @click=${() => {
          this.open = true;
        }}
        >${text.shareCode}</wt-button
      >${
        this.open
          ? html`<wt-step-sheet
              open
              modal
              focus-sheet
              .heading=${text.shareCode!}
              name-detail=${about}
              @wt-step-sheet-dismiss=${() => this.#close()}
            >
              <div class="shared">
                <strong>${about}</strong>
                ${
                  code === null
                    ? nothing
                    : code === undefined
                      ? html`<div class="code"><wt-spinner label=${label}></wt-spinner></div>`
                      : html`<div class="code" role="img" aria-label=${label}>
                          ${unsafeHTML(code)}
                        </div>`
                }
              </div>
              ${this.#foot()}
            </wt-step-sheet>`
          : nothing
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "guest-bill-share": GuestBillShare;
  }
}
