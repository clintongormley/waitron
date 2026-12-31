import { paymentStatusText } from "@waitron/ui/src/bill-money/part-paid.js";
import { css, html, nothing, type TemplateResult } from "lit";
import { ref } from "lit/directives/ref.js";
import { compareDecimal, decimal, formatMoney, negateDecimal } from "@waitron/shared";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { countsOnBill, receivedContribution, takenPayment } from "../state/items-paid.js";
import { leftOf } from "../state/bill-payment.js";
import { paidPayment } from "../state/paid-payment.js";
import type { PayPrinter } from "../state/pay-equipment.js";
import type { TillBillPayDialog, PayWay } from "./bill-pay-dialog.js";
import type { PayInvoice } from "./pay-invoice-line.js";
import { focusOnArrival, receiptLine, type PaidContinuation } from "./share-paid.js";
import { takenOnReaderText, type PayTaken } from "./payment-taken.js";
import { PAYMENT_METHODS, pendingRows } from "./bill-payments-list.js";

interface PartPaid extends PaidContinuation {
  readonly payment: BillPaymentView;
  readonly cancelOnline?: (id: string) => Promise<void>;
  readonly countPending?: (id: string) => Promise<void>;
  readonly checkPending?: (submissionId: string) => Promise<void>;
  readonly printer?: PayPrinter;
  readonly invoice?: PayInvoice;
  readonly reader?: string;
  readonly another: () => void;
}

const money = (amount: string) => formatMoney(amount, currentLocale());

function recoveredShare(balance: BillBalance | null, taken: PayTaken | null) {
  const payment = takenPayment(balance, taken);
  return payment?.kind === "share" && payment.state === "received" ? payment : undefined;
}

export function paidContribution(balance: BillBalance | null, taken: PayTaken | null) {
  return taken?.pending === undefined ? receivedContribution(balance, taken) : undefined;
}

/** The payment Pay's Paid screen shows as a part of the bill, `sharesLeft` being the guests a split
 * still waits for. */
export function partPaidOn(
  pay: Pick<TillBillPayDialog, "quiet" | "showsTaken" | "foundBill" | "balance" | "taken">,
  sharesLeft: number,
  takenWay: PayWay | undefined,
): BillPaymentView | undefined {
  if (!pay.quiet || !pay.showsTaken) return undefined;
  const share = pay.foundBill && !sharesLeft ? recoveredShare(pay.balance, pay.taken) : undefined;
  if (share) return share;
  const part = paidContribution(pay.balance, pay.taken);
  return takenWay === "contribution" || part?.fromTip ? part : undefined;
}

export function partPaidScreen(paid: PartPaid): TemplateResult | null {
  const payment = paidPayment(paid.payment, paid.reader);
  if (payment === null) return null;
  const amount = money(paid.balance.outstanding);
  const payments = paid.balance.payments.filter(countsOnBill);
  return html`<till-paid-screen
    data-part-paid
    ${ref(focusOnArrival)}
    .backLabel=${paid.place}
    .heading=${paymentStatusText(currentLocale(), true)}
    .subtitle=${fill(t("split_equally.subtitle_left"), { bill: paid.billName, amount })}
    .sentence=${
      paid.payment.fromTip
        ? fill(t("paid.from_tip"), { amount: money(payment.amount) })
        : payment.reader !== undefined
          ? takenOnReaderText(money(payment.amount), payment.reader)
          : fill(t(payment.method === "card" ? "paid.by_card" : "paid.in_cash"), {
              amount: money(payment.amount),
            })
    }
    .receiptLine=${
      paid.emailLine ??
      receiptLine(
        {
          ownReceipt: paid.payment.hasTicket,
          printer: paid.printer,
          state: "received",
          invoice: paid.invoice,
        },
        paid.fullInvoice,
      )
    }
    .extraLine=${
      payment.change === null || payment.change === "0.00"
        ? null
        : fill(t("paid.change"), { amount: money(payment.change) })
    }
    .next=${fill(t("paid.pay_the_rest"), { amount })}
    .payRest=${t("paid.another_amount")}
    .backToTable=${fill(t("paid.back_to"), { place: paid.place })}
    .slip=${paid.slip}
    .refusal=${paid.refusal}
    @paid-next=${(event: Event) => {
      event.stopPropagation();
      paid.next();
    }}
    @paid-rest=${(event: Event) => {
      event.stopPropagation();
      paid.another();
    }}
    @paid-back=${(event: Event) => {
      event.stopPropagation();
      paid.close();
    }}
  >
    ${paid.warnings}
    <div class="part-paid">
      <div class="share-paid-notices">${paid.notices}</div>
      <dl class="part-paid-box">
        <div>
          <dt>${paid.billName}</dt>
          <dd>${money(paid.balance.total)}</dd>
        </div>
        ${payments.map(deduction)}
        <div class="part-paid-left">
          <dt>${t("paid.still_to_pay")}</dt>
          <dd>${amount}</dd>
        </div>
      </dl>
      ${pendingRows({ ...paid, busy: false })}
    </div>
  </till-paid-screen>`;
}

function deduction(payment: BillPaymentView): TemplateResult | typeof nothing {
  const pending = payment.state === "pending";
  const applied = pending ? payment.applied : leftOf(payment).applied;
  if (compareDecimal(decimal(applied), decimal("0")) <= 0) return nothing;
  const way = t(payment.kind === "share" ? "bill_pay.way_share" : "bill_pay.way_contribution");
  const method = t(
    payment.fromTip ? "bill_pay.tip" : PAYMENT_METHODS[payment.method],
  ).toLocaleLowerCase(currentLocale());
  const label = fill(t(pending ? "paid.deduction_pending" : "paid.deduction"), { way, method });
  return html`<div class="part-paid-deduction">
    <dt>${label}</dt>
    <dd>${money(negateDecimal(decimal(applied)))}</dd>
  </div>`;
}

export const partPaidStyles = css`
  .part-paid-box {
    margin: 0 var(--wt-space-3);
    padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2) var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: calc(var(--wt-radius-md) + var(--wt-space-1) / 2);
    background: var(--wt-color-surface);
    font-size: var(--wt-font-size-md);
  }

  .part-paid-box > div {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--wt-space-2);
    padding-block: calc(var(--wt-space-1) + var(--wt-space-1) / 4);
  }

  .part-paid-box dd {
    margin: 0;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .part-paid-deduction {
    color: var(--wt-color-text-muted);
  }

  .part-paid-box .part-paid-left {
    border-block-start: 1px solid var(--wt-color-border);
    margin-block-start: var(--wt-space-1);
    padding-block-start: var(--wt-space-2);
    font-size: calc(var(--wt-font-size-md) + var(--wt-space-1) / 2);
    font-weight: var(--wt-font-weight-bold);
  }
`;
