import { refundAmount, refundAmountInvalid } from "./refund-payout.js";
import { amountRemainder } from "@waitron/ui/src/bill-money/balance.js";
import { css, html, nothing, unsafeCSS, type TemplateResult } from "lit";
import { compareDecimal, decimal, formatMoney, subtractDecimal } from "@waitron/shared";
import { formMessage, formMessageStyles, submitOnEnter } from "@waitron/ui";
import "@waitron/ui/src/components/wt-segmented-control.js";
import type { BillBalance } from "../api/payments-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { padInputFor } from "../state/pad-keys.js";
import { typedMoney } from "../state/bill-payment.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import { ownInvoiceAt, separateDocumentLabel, type OwnReceiptView } from "./pay-own-invoice.js";
import { offersOwnReceipt } from "./pay-own-receipt.js";
import {
  amountError,
  type AmountFeedback,
  centeredAmountColumnStyles,
  amountEntry,
  centeredAmountEntryStyles,
  keypadAmountEntryStyles,
  typedAmountEntryStyles,
} from "./till-amount-entry.js";

export const amountPayStyles = css`
  ${formMessageStyles}
  ${centeredAmountEntryStyles}
  ${typedAmountEntryStyles}
  ${keypadAmountEntryStyles(".amount-pay")}

  .amount-pay {
    --wt-amount-pay-text: calc(var(--wt-font-size-md) + var(--wt-space-1) / 4);
    display: flex;
    flex-direction: column;
    min-block-size: 100cqb;
    box-sizing: border-box;
    max-inline-size: var(--wt-menu-sheet-panel-width);
    margin-inline: auto;
    padding: var(--wt-space-3) var(--wt-space-4);
  }

  [data-amount-pay]::part(body) {
    container-type: size;
  }
  ${centeredAmountColumnStyles(".amount-pay-layout", ".amount-pay-entry")}
  .amount-pay-figures {
    --wt-form-message-margin: 0;
    overflow-anchor: none;
    display: grid;
    align-content: start;
    gap: var(--wt-space-2);
  }

  .amount-pay [data-capture-warning] {
    text-align: center;
  }

  .amount-pay-remainder {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--wt-space-2);
    font-size: var(--wt-amount-pay-text);
    margin-block: calc(var(--wt-space-1) + var(--wt-space-1) / 2);
  }

  .amount-pay-remainder strong {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .amount-pay-receipt {
    min-block-size: var(--wt-tap-min);
  }

  .amount-pay-receipt wt-segmented-control {
    max-inline-size: none;
  }

  .amount-pay-footer wt-button {
    inline-size: 100%;
    max-inline-size: calc(var(--wt-menu-sheet-panel-width) - 2 * var(--wt-space-4));
    margin-inline: auto;
  }

  @media not all and ${unsafeCSS(LANDSCAPE_PHONE)} {
    .amount-pay-entry > till-numeric-pad {
      max-inline-size: none;
    }
  }

  @media ${unsafeCSS(LANDSCAPE_PHONE)} {
    .amount-pay-layout {
      grid-template-columns: minmax(0, 1fr);
    }
    .amount-pay {
      padding: 0;
      max-inline-size: none;
    }
  }
`;

interface AmountPaySource extends OwnReceiptView {
  taken: { pending?: string } | null;
  shadowRoot: ShadowRoot | null;
  balance: BillBalance | null;
  billName: string;
  ownReceiptOffered: boolean;
  confirmationLocked: boolean;
  boxOffline: boolean;
}

interface AmountPay {
  value: string;
  tipLimit?: string;
  padValue?: string;
  ownReceipt: boolean | null;
  decline: string;
  notices: TemplateResult;
  feedback: TemplateResult;
  back: () => void;
  type: (value: string) => void;
  receipt: (own: boolean) => void;
  review: () => void;
}

export function amountPay(
  source: AmountPaySource,
  feedback: AmountFeedback,
  screen: AmountPay,
): TemplateResult {
  // On a short phone the figures and keys may already fill the panel. Keep the
  // figures' space for this step if an earlier card's warning disappears.
  const figures = source.shadowRoot?.querySelector<HTMLElement>(".amount-pay-figures");
  const reserved =
    (source.taken?.pending === undefined || screen.decline) &&
    figures?.querySelector("[data-pay-uncertain]")
      ? figures.offsetHeight + "px"
      : figures?.style.minBlockSize;
  const money = (amount: string) => formatMoney(amount, currentLocale());
  const amount = typedMoney(screen.value);
  const outstanding = source.balance?.outstanding;
  const remainder =
    outstanding === undefined
      ? null
      : subtractDecimal(decimal(outstanding), amount ?? decimal("0"));
  const tip = screen.tipLimit !== undefined;
  const validTip = !tip || !!refundAmount(screen.value, screen.tipLimit!);
  const payable =
    validTip &&
    amount !== null &&
    compareDecimal(amount, decimal("0")) > 0 &&
    outstanding !== undefined &&
    compareDecimal(decimal(outstanding), decimal("0")) > 0;
  const error = feedback.error(
    !validTip && screen.value.trim()
      ? refundAmountInvalid(screen.tipLimit!)
      : amount !== null && compareDecimal(amount, decimal("0")) > 0
        ? ""
        : amountError(screen.value),
  );
  const disabled = source.busy || source.confirmationLocked;
  const blocked =
    disabled ||
    (tip && source.boxOffline) ||
    outstanding === undefined ||
    compareDecimal(decimal(outstanding), decimal("0")) <= 0 ||
    !!error;
  const review = () => {
    if (blocked) return;
    if (!payable) return feedback.refuse(source.shadowRoot!);
    screen.review();
  };
  const title = t(tip ? "bill_pay.way_tip" : "bill_pay.way_contribution");
  const question = t(tip ? "use_tip.amount" : "bill_pay.amount_question");
  const applied = amount ?? "0";
  const receipt = !tip && offersOwnReceipt(source, applied);
  const ownInvoice = receipt ? ownInvoiceAt(source, applied) : null;
  const entry = amountEntry({
    name: "amount",
    label: question,
    value: screen.value,
    padValue: screen.padValue,
    error,
    placeholder: "0.00",
    compact: true,
    centered: true,
    disabled,
    change: (event) => screen.type(event.detail.value),
    keydown: (event) => {
      if (
        tip &&
        screen.padValue === "" &&
        screen.value &&
        padInputFor(event, "decimal")?.kind === "key"
      ) {
        const input = event.composedPath()[0];
        if (input instanceof HTMLInputElement) input.select();
      }
      const root = (event.currentTarget as HTMLElement).getRootNode() as ShadowRoot;
      submitOnEnter(event, root.querySelector("[data-amount-continue]"));
    },
    enter: review,
  });
  return html`<wt-full-screen-panel data-amount-pay .bodyLabel=${title}>
    <wt-top-bar
      slot="header"
      .heading=${title}
      .subtitle=${
        outstanding === undefined
          ? source.billName
          : fill(t("bill_pay.amount_subtitle"), {
              bill: source.billName,
              amount: money(outstanding),
            })
      }
      .backLabel=${t("action.pay")}
      .backDisabled=${disabled}
      @wt-back=${screen.back}
    ></wt-top-bar>
    <div class="amount-pay">
      <div class="amount-pay-layout">
        <div class="amount-pay-entry">
          <div
            class="amount-pay-figures"
            style=${reserved ? `min-block-size:${reserved}` : nothing}
          >
            ${screen.notices} ${formMessage(screen.decline)} ${entry.label} ${entry.field}
            <div style=${tip && error ? "visibility:hidden" : "display:contents"}>
              ${amountRemainder(t("bill_pay.amount_remainder"), remainder, money)}
            </div>
            ${
              tip
                ? nothing
                : html`<div class="amount-pay-receipt" data-amount-receipt>
                    ${
                      receipt
                        ? html`<wt-segmented-control
                            name="ownReceipt"
                            equal-width
                            hide-label
                            .label=${t("bill_pay.receipt_for_amount")}
                            .options=${[
                              { value: "part", label: t("bill_pay.amount_part_payment") },
                              {
                                value: "separate",
                                label: separateDocumentLabel(source.savedInvoice, ownInvoice),
                              },
                            ]}
                            .value=${screen.ownReceipt === true ? "separate" : "part"}
                            .disabled=${disabled}
                            @wt-change=${(event: CustomEvent<{ value: string }>) => {
                              event.stopPropagation();
                              screen.receipt(event.detail.value === "separate");
                            }}
                          ></wt-segmented-control>`
                        : nothing
                    }
                  </div>`
            }
          </div>
          ${entry.pad}
        </div>
      </div>
    </div>
    <div class="amount-pay-footer" slot="footer">
      <wt-foot-button-bar
        >${screen.feedback}<wt-button
          data-amount-continue
          variant="primary"
          .loading=${tip && source.busy}
          .disabled=${blocked}
          @click=${review}
          >${payable ? fill(t(tip ? "use_tip.submit" : "bill_pay.amount_pay"), { amount: money(amount) }) : t(tip ? "use_tip.title" : "action.pay")}</wt-button
        ></wt-foot-button-bar
      >
    </div>
  </wt-full-screen-panel>`;
}
