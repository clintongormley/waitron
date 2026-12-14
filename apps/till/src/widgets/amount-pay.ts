import { css, html, nothing, unsafeCSS, type TemplateResult } from "lit";
import { compareDecimal, decimal, formatMoney, subtractDecimal } from "@waitron/shared";
import { submitOnEnter } from "@waitron/ui";
import "@waitron/ui/src/components/wt-segmented-control.js";
import type { BillBalance } from "../api/payments-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { typedMoney } from "../state/bill-payment.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import { ownInvoiceAt, separateDocumentLabel, type OwnReceiptView } from "./pay-own-invoice.js";
import { offersOwnReceipt } from "./pay-own-receipt.js";
import {
  amountEntry,
  centeredAmountEntryStyles,
  keypadAmountEntryStyles,
  typedAmountEntryStyles,
} from "./till-amount-entry.js";

export const amountPayStyles = css`
  ${centeredAmountEntryStyles}
  ${typedAmountEntryStyles}
  ${keypadAmountEntryStyles(".amount-pay")}

  .amount-pay {
    --wt-amount-pay-text: calc(var(--wt-font-size-md) + var(--wt-space-1) / 4);
    display: grid;
    gap: var(--wt-space-2);
    max-inline-size: var(--wt-menu-sheet-panel-width);
    margin-inline: auto;
    padding: var(--wt-space-3) var(--wt-space-4);
  }

  .amount-pay-figures {
    display: grid;
    align-content: start;
    gap: var(--wt-space-2);
  }

  .amount-pay-question {
    margin: 0;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-md);
    text-align: center;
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

  .amount-pay-footer {
    --wt-foot-message-inset: var(--wt-space-3);
  }

  .amount-pay-footer wt-button {
    inline-size: 100%;
    max-inline-size: calc(var(--wt-menu-sheet-panel-width) - 2 * var(--wt-space-4));
    margin-inline: auto;
  }

  @media not all and ${unsafeCSS(LANDSCAPE_PHONE)} {
    .amount-pay > till-numeric-pad {
      max-inline-size: none;
    }
  }

  @media ${unsafeCSS(LANDSCAPE_PHONE)} {
    .amount-pay {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: start;
      max-inline-size: none;
    }
  }
`;

interface AmountPaySource extends OwnReceiptView {
  balance: BillBalance | null;
  billName: string;
  ownReceiptOffered: boolean;
  confirmationLocked: boolean;
}

interface AmountPay {
  value: string;
  ownReceipt: boolean | null;
  notices: TemplateResult;
  feedback: TemplateResult;
  back: () => void;
  type: (value: string) => void;
  receipt: (own: boolean) => void;
  review: () => void;
}

export function amountPay(source: AmountPaySource, screen: AmountPay): TemplateResult {
  const money = (amount: string) => formatMoney(amount, currentLocale());
  const amount = typedMoney(screen.value);
  const outstanding = source.balance?.outstanding;
  const remainder =
    outstanding === undefined
      ? null
      : subtractDecimal(decimal(outstanding), amount ?? decimal("0"));
  const payable =
    amount !== null &&
    compareDecimal(amount, decimal("0")) > 0 &&
    outstanding !== undefined &&
    compareDecimal(decimal(outstanding), decimal("0")) > 0;
  const disabled = source.busy || source.confirmationLocked;
  const review = () => {
    if (payable && !disabled) screen.review();
  };
  const title = t("bill_pay.way_contribution");
  const question = t("bill_pay.amount_question");
  const applied = amount ?? "0";
  const receipt = offersOwnReceipt(source, applied);
  const ownInvoice = receipt ? ownInvoiceAt(source, applied) : null;
  const entry = amountEntry({
    name: "amount",
    label: question,
    value: screen.value,
    placeholder: "0.00",
    compact: true,
    centered: true,
    disabled,
    change: (event) => screen.type(event.detail.value),
    keydown: (event) => {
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
      <div class="amount-pay-figures">
        ${screen.notices}
        <p class="amount-pay-question">${question}</p>
        ${entry.field}
        <div class="amount-pay-remainder" data-amount-remainder>
          <span>${t("bill_pay.amount_remainder")}</span>
          <strong
            >${remainder === null ? "–" : money(compareDecimal(remainder, decimal("0")) > 0 ? remainder : "0")}</strong
          >
        </div>
        <div class="amount-pay-receipt" data-amount-receipt>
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
        </div>
      </div>
      ${entry.pad}
    </div>
    <div class="amount-pay-footer" slot="footer">
      ${screen.feedback}
      <wt-foot-button-bar
        ><wt-button
          data-amount-continue
          variant="primary"
          .disabled=${!payable || disabled}
          @click=${review}
          >${payable ? fill(t("bill_pay.amount_pay"), { amount: money(amount) }) : t("action.pay")}</wt-button
        ></wt-foot-button-bar
      >
    </div>
  </wt-full-screen-panel>`;
}
