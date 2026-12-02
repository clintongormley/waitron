import { html, nothing, type TemplateResult } from "lit";
import { compareDecimal, decimal, formatMoney } from "@waitron/shared";
import { currentLocale, fill, t, vatSplitText } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { RefundChoice } from "../state/table-pay-quote.js";
import type { StringKey } from "../i18n/strings.js";
import type { AdvanceTicket, BillBalance, BillPaymentView } from "../api/payments-api.js";
import { PAYMENT_STATES, moneyPlus, refundOffered, refundableOf } from "../state/bill-payment.js";
import { overpaidOf } from "../state/bill-state.js";
import { outsideCardSummary } from "./outside-card.js";

export interface PaymentsListHost {
  readonly balance: BillBalance | null;
  readonly busy: boolean;
  readonly refundChoice?: RefundChoice;
  /** The sheet shows a card at the reader itself, so its row does not say where it waits. */
  readonly pendingShown: boolean;
  emit(type: string, detail: unknown): void;
}

const money = (amount: string): string => formatMoney(amount, currentLocale());

/** A part payment's own ticket as printed: number, issue day, total and each VAT rate's split. */
function advanceTicket(ticket: AdvanceTicket): string {
  const [year, month, day] = ticket.issuedOn.split("-").map(Number);
  const date = new Intl.DateTimeFormat(currentLocale(), {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  }).format(Date.UTC(year!, month! - 1, day!));
  return [
    fill(t("bill_pay.payment_ticket"), {
      number: ticket.invoiceNumber,
      date,
      total: money(ticket.total),
    }),
    ...ticket.vatBreakdown.map(vatSplitText),
  ].join(" · ");
}

/** The bill's payments, oldest first, each with a Refund while it has money to give back. */
export function paymentsList(host: PaymentsListHost): TemplateResult | typeof nothing {
  const balance = host.balance;
  if (balance === null) return nothing;
  const advance = typeof host.refundChoice === "object" ? host.refundChoice.advanceAmount : null;
  if (advance === null && balance.payments.length === 0) return nothing;
  const issuedExcess = host.refundChoice === "excess" && balance.dayClosed;
  const canRefund = (payment: BillPaymentView) =>
    (advance === null || payment.hasTicket === true) &&
    (!issuedExcess || !payment.hasTicket) &&
    refundOffered(payment, balance.status);
  const offers = balance.payments.filter(canRefund).length;
  const choosingRefund = (advance !== null || overpaidOf(balance) !== null) && offers > 1;
  const guidance =
    advance === null
      ? t("bill_pay.choose_refund_payment")
      : fill(t("bill_pay.choose_advance_refund"), { amount: money(advance) });
  const advanceRefusal =
    advance === null || offers !== 0
      ? null
      : codeMessage(
          balance.payments.some((payment) =>
            payment.refunds.some((refund) => refund.state === "pending"),
          )
            ? "bill.refund_in_progress"
            : "tender.refund_unavailable",
        );
  return html`<section class="payments" data-pay-payments aria-labelledby="payments-heading">
    <h3 id="payments-heading">${t("bill_pay.payments")}</h3>
    ${choosingRefund ? html`<p class="muted" data-refund-excess-guidance>${guidance}</p>` : nothing}
    ${advanceRefusal === null ? nothing : html`<p role="status">${advanceRefusal}</p>`}
    <ol>
      ${balance.payments.map((payment, index) =>
        paymentRow(host, payment, index + 1, canRefund(payment), choosingRefund),
      )}
    </ol>
  </section>`;
}

function paymentRow(
  host: PaymentsListHost,
  payment: BillPaymentView,
  n: number,
  canRefund: boolean,
  choosingRefund: boolean,
): TemplateResult {
  const REFUNDS: Record<BillPaymentView["refunds"][number]["state"], StringKey> = {
    completed: "bill_pay.refunded",
    pending: "bill_pay.refund_waiting",
    failed: "bill_pay.refund_failed_row",
  };
  const method = t(payment.method === "cash" ? "tender.cash" : "tender.card");
  const left = refundableOf(payment);
  const leftTotal = moneyPlus(left.applied, left.tip);
  return html`<li class="payment" data-payment=${payment.id}>
    <div class="payment-text">
      ${outsideCardSummary(payment)}
      ${payment.externalRef ? html`<p>${t("tender.operation_number")} ${payment.externalRef}</p>` : nothing}
      <span class="payment-head">
        ${t("bill_pay.payment")
          .replace("{n}", String(n))
          .replace("{method}", () => method)}
        · ${t(PAYMENT_STATES[payment.state])}
      </span>
      ${
        choosingRefund && canRefund
          ? html`<p class="muted" data-refund-limit>
              ${fill(t("give_back.method_limit"), { amount: money(leftTotal) })}
            </p>`
          : nothing
      }
      ${payment.ticket === undefined ? nothing : html`<p data-payment-ticket>${advanceTicket(payment.ticket)}</p>`}
      ${
        payment.takenOffBy === undefined
          ? nothing
          : html`<p data-payment-taken-off>
              ${t("bill_pay.taken_off_on").replace("{number}", () => payment.takenOffBy!.invoiceNumber)}
            </p>`
      }
      <p>
        ${t("bill_pay.applied")} ${money(payment.left ?? payment.applied)} · ${t("bill_pay.tip")}
        ${money(payment.tipLeft ?? payment.tip)}
      </p>
      ${
        payment.givenBack !== undefined &&
        compareDecimal(decimal(payment.givenBack), decimal("0")) > 0
          ? html`<p class="muted" data-payment-given-back>
              ${t("bill_pay.given_back").replace("{amount}", () => money(payment.givenBack!))}
            </p>`
          : nothing
      }
      ${payment.refunds.map(
        (refund) =>
          html`<p class="muted" data-payment-refunded>
              ${t(
                refund.state === "completed" && refund.method === "cash"
                  ? "refund_payout.given"
                  : REFUNDS[refund.state],
              ).replace("{amount}", () => money(moneyPlus(refund.appliedAmount, refund.tipAmount)))}
            </p>
            ${
              refund.state === "completed"
                ? html`<wt-button
                    variant="secondary"
                    size="sm"
                    data-payment-refund-ack=${refund.id}
                    .disabled=${host.busy}
                    @click=${() => host.emit("bill-refund-acknowledgment", { refundId: refund.id })}
                    >${t("refund_ack.open")}</wt-button
                  >`
                : nothing
            }`,
      )}
      ${
        payment.state === "pending" && !host.pendingShown
          ? html`<p class="muted" data-payment-pending>${t("bill_pay.pending_where")}</p>`
          : nothing
      }
    </div>
    ${
      canRefund
        ? html`<wt-button
            variant="secondary"
            size="sm"
            data-payment-refund=${payment.id}
            aria-label=${t("bill_pay.refund_label")
              .replace("{n}", String(n))
              .replace("{amount}", () => money(leftTotal))}
            .disabled=${host.busy}
            @click=${() => host.emit("bill-refund", { paymentId: payment.id })}
          >
            ${t("bill_pay.refund")}
          </wt-button>`
        : nothing
    }
  </li>`;
}
