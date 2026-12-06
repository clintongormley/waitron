import { css, html, nothing, type TemplateResult } from "lit";
import { compareDecimal, decimal, formatMoney, sumDecimals } from "@waitron/shared";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { RefundableTender } from "../api/tender-refund-types.js";
import type { TransactionReceipt } from "../api/payments-api.js";
import { outsideCardSummary } from "../widgets/outside-card.js";

/** What a refund could still give back over every way the receipt was paid, tips included; null
 * when nothing is left. The server sets the real limit when the refund is made. */
export function refundLeft(tenders: readonly RefundableTender[]): string | null {
  const left = sumDecimals(
    tenders.flatMap((tender) => [decimal(tender.appliedRemaining), decimal(tender.tipRemaining)]),
  );
  return compareDecimal(decimal(left), decimal("0")) > 0 ? left : null;
}

/** A finished sale's screen: a top bar, the receipt and its kept notes, and a foot of action rows. */
export function renderReceiptScreen(parts: {
  heading: string;
  found: string;
  backLabel: string;
  back: () => void;
  body: TemplateResult;
  foot: TemplateResult;
}) {
  return html`<wt-full-screen-panel class="receipt-screen" .bodyLabel=${parts.heading}>
    <wt-top-bar
      slot="header"
      data-back-to-find-bill
      .heading=${parts.heading}
      .subtitle=${parts.found}
      .backLabel=${parts.backLabel}
      @wt-back=${parts.back}
    ></wt-top-bar>
    <div class="receipt-body">${parts.body}</div>
    <div slot="footer" class="receipt-foot">${parts.foot}</div>
  </wt-full-screen-panel>`;
}

function actionRow(test: string, icon: string, label: string, hint: string, press: () => void) {
  return html`<wt-choice-tile
    size="row"
    check-position="none"
    data-test=${test}
    ?data-give-back=${test === "give-back"}
    .label=${label}
    .hint=${hint}
    @click=${press}
    ><wt-icon slot="leading" name=${icon}></wt-icon
  ></wt-choice-tile>`;
}

/** Print again: today's printer choice on a device that may choose one, else today's reprint. */
export function printAgainRow(choose: boolean, printer: string | undefined, press: () => void) {
  return actionRow(
    choose ? "document-print-toggle" : "reprint",
    "printer",
    t("receipt_screen.print_again"),
    printer ?? "",
    press,
  );
}

export function refundRow(tenders: readonly RefundableTender[], press: () => void) {
  const left = refundLeft(tenders);
  return actionRow(
    "give-back",
    "undo",
    t("give_back.title"),
    left === null
      ? ""
      : fill(t("receipt_screen.refund_up_to"), { amount: formatMoney(left, currentLocale()) }),
    press,
  );
}

/** Another card machine's name and operation number for each payment taken on it. */
export function outsidePaymentFacts(r: TransactionReceipt) {
  return html`<section data-outside-payment-facts>
    ${
      r.payments?.length
        ? r.payments.map((payment, index) =>
            payment.method === "card" && (payment.externalProvider || payment.externalMachine)
              ? html`<div data-outside-payment-fact>
                  <p>
                    ${t("bill_pay.payment")
                      .replace("{n}", String(index + 1))
                      .replace("{method}", t("tender.card"))}
                    ${payment.reference === null ? nothing : html` · ${t("tender.operation_number")} ${payment.reference}`}
                  </p>
                  ${outsideCardSummary(payment)}
                </div>`
              : nothing,
          )
        : outsideCardSummary(r.tender.method === "card" ? r.tender : {})
    }
  </section>`;
}

export function takenOffByNote(r: TransactionReceipt) {
  const takenOffBy = r.takenOffBy;
  return takenOffBy === undefined
    ? nothing
    : html`<p class="taken-off-by" data-taken-off-by>
        ${t("document.taken_off_by").replace("{number}", () => takenOffBy.invoiceNumber)}
      </p>`;
}

export function fullInvoiceLineNote(line: string) {
  return line === ""
    ? nothing
    : html`<p class="full-invoice-line" role="status" tabindex="-1" data-full-invoice-line>
        ${line}
      </p>`;
}

export const receiptScreenStyles = css`
  :host([historical]) {
    block-size: 100%;
  }

  .receipt-body {
    padding: var(--wt-space-3) var(--wt-space-4);
  }

  .receipt-body .ticket {
    margin: 0 auto var(--wt-space-3);
    padding: calc(var(--wt-space-3) + var(--wt-space-1) / 2) var(--wt-space-4);
    border-radius: var(--wt-radius-sm);
    font-family: var(--wt-font-family-mono);
    font-size: var(--wt-font-size-sm);
    line-height: 1.5;
  }

  .receipt-body .ticket .receipt-line {
    margin: 0;
  }

  .receipt-body .ticket hr {
    margin-block: calc(var(--wt-space-1) + var(--wt-space-1) / 2);
    border-block-start-style: dashed;
  }

  .receipt-foot {
    display: grid;
    gap: var(--wt-space-2);
    padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2) var(--wt-space-3)
      calc(var(--wt-space-5) + env(safe-area-inset-bottom));
    border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
    background: var(--wt-color-surface);
  }

  .receipt-foot > * {
    inline-size: min(100%, var(--wt-till-ticket-column-width) + 2 * var(--wt-space-1));
    margin-inline: auto;
  }
`;
