import { LitElement, css, html, nothing, unsafeCSS } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, type WtButton, type WtTopBar } from "@waitron/ui";
import "@waitron/ui/src/components/wt-amount-block.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { t } from "../i18n/t.js";
import { MediaQueryController } from "../state/media-query-controller.js";
import { LANDSCAPE_PHONE, PHONE_WIDTH } from "./chooser-styles.js";
import type { PaymentSlipAction } from "./pay-equipment.js";

/** Print payment slip as the foot's link: once queued it is plain text, so it cannot print twice. */
function slipLink(action: PaymentSlipAction | null) {
  if (action === null) return nothing;
  if (action.state === "queued")
    return html`<p slot="link" class="slip-printed" role="status" data-paid-slip-printed>
      ${t("payment_slip.printed")}
    </p>`;
  return html`<div slot="link" class="slip">
    <wt-button
      data-print-payment-slip
      variant="ghost"
      .loading=${action.state === "sending"}
      ?disabled=${action.state === "sending"}
      @click=${action.print}
      >${t("payment_slip.request")}</wt-button
    >
    ${
      action.state === "failed"
        ? html`<p role="alert">${t("payment_slip.capture_failed")}</p>`
        : nothing
    }
  </div>`;
}

/** What one payment took, with what the host places under it (`slot`) and the next step; the
 * `result` slot takes the tick and sentence's place, as a card still at the reader does, and
 * `message` is a refusal above the foot's buttons. The result and what was paid are one status
 * from the start, so a card going through changes a status already on the page; what the host
 * gives as the result must not carry a role of its own. */
@customElement("till-paid-screen")
export class TillPaidScreen extends LitElement {
  static override styles = [
    baseStyles,
    css`
      .tick {
        display: grid;
        place-items: center;
        inline-size: calc(var(--wt-tap-min) + var(--wt-space-3));
        block-size: calc(var(--wt-tap-min) + var(--wt-space-3));
        margin: var(--wt-space-6) auto 0;
        border-radius: var(--wt-radius-full);
        background: var(--wt-color-success);
        color: var(--wt-color-on-success);
      }

      .tick wt-icon {
        inline-size: var(--wt-space-6);
        block-size: var(--wt-space-6);
        color: inherit;
      }

      @media ${unsafeCSS(PHONE_WIDTH)} {
        :host([data-items-paid]) .tick {
          margin-block-start: var(--wt-space-3);
        }

        :host([data-items-paid]) slot:not(.given) + wt-amount-block {
          padding-block-start: var(--wt-space-2);
        }
      }

      :host([data-counter-paid]) .tick {
        margin-block-start: var(--wt-space-4);
      }

      :host([data-counter-paid]) .tick wt-icon {
        inline-size: calc(var(--wt-space-6) - var(--wt-space-1) / 2);
        block-size: calc(var(--wt-space-6) - var(--wt-space-1) / 2);
        stroke: currentColor;
        stroke-width: calc(var(--wt-field-line-width) / 2);
        stroke-linejoin: round;
      }

      :host([data-counter-paid]) wt-top-bar::part(back-label) {
        font-size: calc(var(--wt-font-size-md) + var(--wt-field-line-width));
      }

      :host([data-counter-paid]) wt-foot-button-bar {
        --wt-foot-action-font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
        --wt-foot-padding-bottom: calc(var(--wt-space-4) + var(--wt-space-1));
      }

      :host([data-counter-paid]) [data-print-payment-slip] {
        --wt-action-border-color: transparent;
      }

      :host([data-counter-paid]) slot:not(.given) + wt-amount-block {
        padding-block-start: var(--wt-space-2);
      }

      @media (height < 800px) {
        :host([data-counter-docked]) .tick {
          margin-block-start: var(--wt-space-2);
          inline-size: var(--wt-tap-min);
          block-size: var(--wt-tap-min);
        }
        :host([data-counter-docked]) slot:not(.given) + wt-amount-block {
          padding-block-start: var(--wt-space-1);
        }
        :host([data-counter-docked]) wt-foot-button-bar {
          --wt-foot-padding-bottom: var(--wt-space-2);
          --wt-foot-action-height: calc(var(--wt-tap-min) + var(--wt-space-1));
        }
      }

      slot[name="result"]::slotted(*) {
        margin: var(--wt-space-4) var(--wt-space-3) 0;
      }

      slot:not(.given) + wt-amount-block {
        padding-block-start: calc(var(--wt-space-4) + var(--wt-space-1) / 2);
      }

      wt-amount-block::part(amount) {
        font-size: calc(var(--wt-font-size-xl) + var(--wt-space-2));
      }

      slot.given + wt-amount-block::part(amount) {
        display: none;
      }

      .extra {
        color: var(--wt-color-text);
      }

      slot:not([name])::slotted(*) {
        margin-block: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
      }

      :host([data-counter-paid]) slot:not([name])::slotted(.items-paid-card) {
        margin-block-end: 0;
      }

      :host([data-counter-paid]) slot:not([name])::slotted(.items-paid-remaining) {
        margin-block-start: calc(var(--wt-space-1) / 2);
      }

      .slip {
        display: grid;
        justify-items: center;
      }

      .slip-printed,
      [role="alert"] {
        margin: 0;
        text-align: center;
      }

      .slip-printed {
        display: grid;
        place-items: center;
        min-block-size: var(--wt-tap-min);
        color: var(--wt-color-text-muted);
      }

      [role="alert"] {
        color: var(--wt-color-danger);
      }

      @media ${unsafeCSS(LANDSCAPE_PHONE)} {
        .paid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          align-items: start;
        }

        .result {
          position: sticky;
          inset-block-start: 0;
        }

        /* The slip sits beside Next and Back, or the foot leaves the result too little height. */
        wt-foot-button-bar::part(footer) {
          grid-auto-flow: column;
          grid-template-columns: minmax(0, 2fr);
          grid-auto-columns: minmax(0, 1fr);
          align-items: center;
        }

        wt-foot-button-bar wt-button {
          flex: 1 1 0;
        }

        slot[name="message"]::slotted(*) {
          flex-basis: 100%;
        }
      }
    `,
  ];

  @property() backLabel = "";
  @property({ attribute: false }) back?: () => void;
  /** Not `title`, which every element already has and a browser shows as a tooltip. */
  @property() heading = "";
  @property() subtitle = "";
  @property() label = "";
  @property() sentence = "";
  @property() receiptLine = "";
  @property({ attribute: false }) extraLine: string | null = null;
  @property({ attribute: false }) next: string | null = null;
  @property({ attribute: false }) payRest: string | null = null;
  /** Null where the next step already leaves for the table. */
  @property({ attribute: false }) backToTable: string | null = null;
  @property({ attribute: false }) slip: PaymentSlipAction | null = null;
  @state() private resultGiven = false;
  readonly #landscape = new MediaQueryController(this, LANDSCAPE_PHONE);

  async focusBack({ preserveFocus = false } = {}): Promise<void> {
    await this.updateComplete;
    const bar = this.renderRoot.querySelector<WtTopBar>("wt-top-bar")!;
    await bar.updateComplete;
    const back = bar.shadowRoot!.querySelector<WtButton>("wt-button");
    await back?.updateComplete;
    if (preserveFocus && this.matches(":focus-within")) return;
    back?.focus();
  }

  #send(name: "paid-next" | "paid-rest" | "paid-back"): void {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true }));
  }

  override render() {
    return html`<wt-full-screen-panel .bodyLabel=${this.heading}>
      <wt-top-bar
        slot="header"
        .heading=${this.heading}
        .subtitle=${this.subtitle}
        .backLabel=${this.backLabel}
        @wt-back=${(event: Event) => {
          event.stopPropagation();
          if (this.back) this.back();
          else this.#send("paid-back");
        }}
      ></wt-top-bar>
      <div class="paid">
        <div class="result">
          <div role="status">
            <slot
              name="result"
              class=${this.resultGiven ? "given" : ""}
              @slotchange=${(event: Event) => {
                this.resultGiven = (event.target as HTMLSlotElement).assignedElements().length > 0;
              }}
            >
              <div class="tick" data-paid-tick aria-hidden="true">
                <wt-icon name="check"></wt-icon>
              </div>
            </slot>
            <wt-amount-block>
              <span slot="label">${this.label}</span>
              ${this.resultGiven ? nothing : this.sentence}
              <div slot="breakdown">
                ${
                  this.extraLine === null
                    ? nothing
                    : html`<div class="extra" data-paid-extra>${this.extraLine}</div>`
                }
                ${this.receiptLine === "" ? nothing : html`<div>${this.receiptLine}</div>`}
              </div>
            </wt-amount-block>
          </div>
          <slot name="receipt"></slot>
        </div>
        <slot></slot>
      </div>
      <wt-foot-button-bar slot="footer" layout=${this.#landscape.matches ? "row" : nothing}>
        <slot name="message"></slot>
        ${
          this.next === null
            ? nothing
            : html`<wt-button
                variant="primary"
                data-pay-next
                @click=${() => this.#send("paid-next")}
                >${this.next}</wt-button
              >`
        }
        ${
          this.payRest === null
            ? nothing
            : html`<wt-button
                variant="secondary"
                data-pay-rest
                @click=${() => this.#send("paid-rest")}
              >
                ${this.payRest}
              </wt-button>`
        }
        ${
          this.backToTable === null
            ? nothing
            : html`<wt-button
                variant="secondary"
                data-pay-close
                @click=${() => this.#send("paid-back")}
                >${this.backToTable}</wt-button
              >`
        }
        ${slipLink(this.slip)}
      </wt-foot-button-bar>
    </wt-full-screen-panel>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-paid-screen": TillPaidScreen;
  }
}
