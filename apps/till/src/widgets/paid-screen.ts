import { LitElement, css, html, nothing, unsafeCSS, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  bottomMessage,
  formMessage,
  formMessageStyles,
  type WtButton,
  type WtTopBar,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-amount-block.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { largeSuccessMark, largeSuccessMarkStyles } from "@waitron/ui/src/success-mark.js";
import { t } from "../i18n/t.js";
import { LANDSCAPE_PHONE, PHONE_WIDTH } from "./chooser-styles.js";
import { SidewaysFoot, mainLast } from "./sideways-foot.js";
import { paymentSlipAnswer, paymentSlipStyles, type PaymentSlipAction } from "./pay-equipment.js";

/** While it sends, `loading` ignores presses yet keeps the link focusable, where native disabled
 * would drop focus to the page. */
function slipLink(action: PaymentSlipAction | null, amount?: string) {
  if (action === null) return nothing;
  if (action.state === "queued" || action.state === "reader")
    return paymentSlipAnswer(action.state);
  return html`<div class="slip">
    <wt-button
      data-print-payment-slip
      variant="link"
      .loading=${action.state === "sending"}
      @click=${action.print}
      >${t("payment_slip.request")}${amount ? ` · ${amount}` : nothing}</wt-button
    >
  </div>`;
}

/** What one payment took, with what the host places under it (`slot`) and the next step; the
 * `result` slot takes the tick and sentence's place, as a card still at the reader does.
 * `refusal` goes on the foot's one refusal line, with a slip that could not print said after it,
 * so a host never slots a refusal of its own; `message` holds anything else above the buttons,
 * under that line. The result and what was paid are one status
 * from the start, so a card going through changes a status already on the page; what the host
 * gives as the result must not carry a role of its own. */
@customElement("till-paid-screen")
export class TillPaidScreen extends LitElement {
  static override styles = [
    baseStyles,
    largeSuccessMarkStyles,
    formMessageStyles,
    paymentSlipStyles,
    css`
      .large-success-mark {
        margin: var(--wt-space-6) auto 0;
      }

      @media ${unsafeCSS(PHONE_WIDTH)} {
        :host([data-items-paid]) .large-success-mark {
          margin-block-start: var(--wt-space-3);
        }

        :host([data-items-paid]) slot:not(.given) + wt-amount-block {
          padding-block-start: var(--wt-space-2);
        }
      }

      :host([data-counter-paid]) .large-success-mark {
        margin-block-start: var(--wt-space-4);
      }

      :host([data-counter-paid]) .large-success-mark wt-icon {
        inline-size: calc(var(--wt-space-6) - var(--wt-space-1) / 2);
        block-size: calc(var(--wt-space-6) - var(--wt-space-1) / 2);
        stroke: currentColor;
        stroke-width: calc(var(--wt-field-line-width) / 2);
        stroke-linejoin: round;
      }

      :host([data-counter-paid]) wt-top-bar::part(back-label) {
        font-size: calc(var(--wt-font-size-md) + var(--wt-field-line-width));
      }

      :host(:is([data-share-paid], [data-part-paid], [data-counted-paid], [data-restored-paid]))
        wt-top-bar::part(back) {
        inline-size: max-content;
        max-inline-size: 50cqi;
      }

      :host(:is([data-share-paid], [data-part-paid], [data-counted-paid], [data-restored-paid]))
        wt-top-bar::part(back-label) {
        overflow-wrap: anywhere;
        text-wrap: wrap;
      }

      wt-foot-button-bar {
        --wt-foot-action-font-size: var(--wt-font-size-till-action);
      }

      :host([data-counter-paid]) wt-foot-button-bar {
        --wt-foot-padding-bottom: calc(var(--wt-space-4) + var(--wt-space-1));
      }

      :host([data-counter-paid]) slot:not(.given) + wt-amount-block {
        padding-block-start: var(--wt-space-2);
      }

      @media (height <= 800px) {
        :host([data-counter-docked]) .large-success-mark {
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
          --wt-foot-action-font-size: var(--wt-font-size-md);
          --wt-button-padding-inline: var(--wt-space-2);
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
        margin-block-start: calc(var(--wt-space-1) / 2);
      }

      .result > .payment-slip-answer {
        margin: calc(var(--wt-space-1) / 2) 0 0;
        text-align: center;
        display: grid;
        place-items: center;
        min-block-size: var(--wt-tap-min);
      }

      @media ${unsafeCSS(LANDSCAPE_PHONE)} {
        .large-success-mark,
        :host([data-counter-paid]) .large-success-mark {
          margin-block-start: var(--wt-space-2);
          inline-size: var(--wt-tap-min);
          block-size: var(--wt-tap-min);
        }

        .paid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          align-items: start;
        }

        .result {
          position: sticky;
          inset-block-start: 0;
        }

        /* Items Paid draws what is still owed under the result, which a sticky result would cover
           as the list scrolls past it. */
        :host([data-items-paid]) .result {
          position: relative;
        }

        /* The foot's bottom padding matches its top, as on sideways Pay, leaving the result's
           column room for the first owed dish. */
        :host([data-counter-paid]) wt-foot-button-bar {
          --wt-foot-padding-bottom: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
        }

        /* Counter Paid puts the change and the paid dishes in the second column, the card spanning
           the rows beside the result and the owed list so the result's height never pushes Handed
           over down towards the foot; what is still owed goes under the result, as Items Paid at a
           table draws it. */
        :host([data-counter-paid]) .paid {
          grid-template-rows: auto auto auto 1fr;
        }

        :host([data-counter-paid]) .result {
          grid-row: 1 / span 2;
        }

        :host([data-counter-paid]) slot:not([name])::slotted(*) {
          grid-column: 2;
        }

        :host([data-counter-paid]) slot:not([name])::slotted(.items-paid-card) {
          grid-row: span 3;
        }

        :host([data-counter-paid]) slot:not([name])::slotted(.items-paid-remaining) {
          grid-column: 1;
          grid-row: 3;
        }

        /* The tap is at least 44 px (taller when its words take two lines) and wholly under the receipt line, with its text at the top of it. */
        .slip,
        .result > .payment-slip-answer {
          --slip-tap-below: calc(var(--wt-space-5) - var(--wt-space-1));
        }

        .slip {
          --wt-action-padding: 0 0 var(--slip-tap-below);
        }

        .result > .payment-slip-answer {
          padding-block-end: var(--slip-tap-below);
        }

        /* The tap hangs below the slip without lengthening the result's column. On Items Paid it
           lies over the owed list's heading; the positioned result paints above that heading,
           though not above a dish row, so a press there reaches the slip. */
        :host([data-items-paid]) :is(.slip, .result > .payment-slip-answer) {
          margin-block-end: calc(-1 * var(--slip-tap-below));
        }

        :host([data-items-paid]) slot:not([name])::slotted(.items-paid-remaining) {
          margin-block-start: 0;
        }

        :host([data-items-paid]) .large-success-mark {
          margin-block-start: var(--wt-space-1);
        }

        :host([data-items-paid]:not([data-counter-paid])) slot:not(.given) + wt-amount-block {
          padding-block-start: var(--wt-space-2);
        }

        wt-foot-button-bar wt-button {
          flex: 1 1 0;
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
  @property({ attribute: false }) sentence: string | TemplateResult = "";
  @property() receiptLine = "";
  @property({ attribute: false }) extraLine: string | null = null;
  @property({ attribute: false }) next: string | null = null;
  @property({ attribute: false }) checkingCard = false;
  @property({ attribute: false }) payRest: string | null = null;
  /** Null where the next step already leaves for the table. */
  @property({ attribute: false }) backToTable: string | null = null;
  @property({ attribute: false }) slipAmount?: string;
  @property({ attribute: false }) slip: PaymentSlipAction | null = null;
  @property({ attribute: false }) refusal: string | TemplateResult | typeof nothing = nothing;
  @state() private resultGiven = false;
  readonly #landscape = new SidewaysFoot(this, "data-pay-");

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

  override willUpdate() {
    if (this.payRest === null && this.shadowRoot?.activeElement?.hasAttribute("data-pay-rest"))
      void this.focusBack({ preserveFocus: true });
  }

  override render() {
    const sideways = this.#landscape.matches;
    const next =
      this.next === null
        ? nothing
        : html`<wt-button variant="primary" data-pay-next @click=${() => this.#send("paid-next")}
            >${this.next}</wt-button
          >`;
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
              ${largeSuccessMark}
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
          ${slipLink(this.slip, this.slipAmount)}
        </div>
        <slot></slot>
      </div>
      <wt-foot-button-bar slot="footer" layout=${sideways ? "row" : nothing}>
        ${formMessage(
          bottomMessage(
            this.refusal === nothing ? null : this.refusal,
            this.slip?.state === "failed" ? t("payment_slip.print_failed") : null,
          ),
          "message",
        )}
        <slot name="message" slot="message"></slot>
        ${mainLast(
          sideways,
          next,
          this.payRest === null
            ? nothing
            : html`<wt-button
                variant="secondary"
                .loading=${this.checkingCard}
                data-pay-rest
                @click=${() => this.#send("paid-rest")}
              >
                ${this.payRest}
              </wt-button>`,
          this.backToTable === null
            ? nothing
            : html`<wt-button
                variant="secondary"
                data-pay-close
                @click=${() => this.#send("paid-back")}
                >${this.backToTable}</wt-button
              >`,
        )}
      </wt-foot-button-bar>
    </wt-full-screen-panel>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-paid-screen": TillPaidScreen;
  }
}
