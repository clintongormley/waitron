import type { TillApi } from "../api/client.js";
import { watchFirstRead, type FirstReadStage } from "../state/first-read.js";
import { fieldLoading, firstReadNotice } from "./first-read-notice.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import { formMessage } from "@waitron/ui";
import { captureText } from "./page-toasts.js";
import { html, nothing, type TemplateResult } from "lit";
import {
  compareDecimal,
  decimal,
  formatAbsoluteDate,
  formatMoney,
  formatRecentMinute,
  subtractDecimal,
} from "@waitron/shared";
import { clockTime, currentLocale, fill, t, vatSplitText } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import type { AdvanceTicket, BillBalance, BillPaymentView } from "../api/payments-api.js";
import {
  PAYMENT_STATES,
  cancelledRefundAmount,
  moneyPlus,
  paidOnBill,
  paymentTotal,
  refundOffered,
  refundableOf,
} from "../state/bill-payment.js";
import { billNumberLabel, overpaidOf, reservedOf } from "../state/bill-state.js";
import type { PayWay, TillBillPayDialog } from "./bill-pay-dialog.js";
import { lateCardRefusal, paymentTaken, pendingCheck, refundNotice } from "./payment-taken.js";
import type { PayRefusal } from "./pay-refusal.js";
import { outsideCardSummary } from "./outside-card.js";
import { billTotalPair } from "./bill-total-pair.js";
import { payLine, type SheetView } from "./pay-equipment.js";

export interface PaymentsListHost {
  readonly checkedElsewhere?: string;
  readonly balance: BillBalance | null;
  readonly busy: boolean;
  readonly showHeading: boolean;
  readonly refunded: TillBillPayDialog["refunded"];
  readonly countPending?: (id: string) => Promise<void>;
  readonly checkPending?: (submissionId: string) => Promise<void>;
  emit(type: string, detail: unknown): void;
}

const money = (amount: string): string => formatMoney(amount, currentLocale());
export const PAYMENT_METHODS: Record<BillPaymentView["method"], StringKey> = {
  cash: "tender.cash",
  card: "tender.card",
  booking_advance: "bill_pay.method_booking",
};

/** The sheet when it shows only the bill's payments: them, and Close under any refusal. */
export function paymentsOnlyView(
  payments: TemplateResult | typeof nothing,
  error: string,
  close: () => void,
): SheetView {
  return {
    body: payments,
    actions: html`<wt-form-actions slot="footer" .error=${error}>
      <wt-button slot="cancel" variant="secondary" @click=${close}
        >${t("bill_pay.close")}</wt-button
      >
    </wt-form-actions>`,
  };
}

/** A locked confirmation's title; its message is the step's own, under the form. */
function unreadPayConfirmation(
  locked: boolean,
  refusal: PayRefusal | null,
): TemplateResult | typeof nothing {
  if (!locked) return nothing;
  const title =
    refusal?.code === "sending" ? t("bill_pay.sending_title") : t("bill_pay.unanswered_title");
  return html`<div class="tone" role="status" data-pay-unanswered>
    <p class="tone-title" data-pay-unanswered-title>${title}</p>
  </div>`;
}

export function payCreditNotice(credit: string | null): TemplateResult | typeof nothing {
  return credit === null
    ? nothing
    : html`<p class="credited" role="status" data-pay-credited>${credit}</p>`;
}

export function paymentResult(
  pay: TillBillPayDialog,
  way: PayWay | undefined,
  payments: TemplateResult | typeof nothing,
  step: SheetView,
  next: boolean,
): SheetView {
  const taken =
    separateRow(pay) ??
    paymentTaken(
      lateCardRefusal(pay) ? null : pay.taken,
      pay.handheld,
      pay.showsTaken ? pay.paymentSlip : undefined,
      way === "items" && pay.balance?.beingPaidOn !== undefined,
    );
  const body = html`${billPayBalance(pay.balance)} ${taken} ${refundNotice(pay.refunded)}
  ${payments}
  ${next || pay.cashUnanswered ? nothing : unreadPayConfirmation(pay.confirmationLocked, pay.refusal)}${step.body}`;
  return { body, actions: step.actions };
}

export function payCaptureWarning(
  warning: BillBalance["captureWarning"],
  slot?: string,
): TemplateResult | typeof nothing {
  return warning === undefined
    ? nothing
    : payLine(html`<span data-capture-warning> ${captureText(warning)} </span>`, slot);
}

export function hasTipHistory(balance: BillBalance) {
  return Boolean(
    balance.keeps?.length ||
    (balance.tips && balance.tips !== "0.00") ||
    balance.payments.some(
      (p) => p.state === "received" && compareDecimal(decimal(p.tip), decimal("0")) > 0,
    ),
  );
}

export function alreadyRefundedRow(balance: BillBalance) {
  return balance.alreadyRefunded
    ? html`<div data-already-refunded>
        ${billTotalPair(t("bill_pay.already_refunded"), "-" + balance.alreadyRefunded)}
      </div>`
    : nothing;
}

export function tipRow(balance: BillBalance) {
  return !balance.cancelled && hasTipHistory(balance)
    ? html`<div data-pay-tip-total>${billTotalPair(t("bill_pay.tip"), balance.tips)}</div>`
    : nothing;
}

export function billPayBalance(balance: BillBalance | null): TemplateResult {
  if (balance === null) return html`<p class="muted" data-pay-balance>${t("bill_pay.reading")}</p>`;
  const full = cancelledRefundAmount(balance);
  const over = full === undefined ? overpaidOf(balance) : overpaidOf({ overpaid: full });
  return html`<dl class="balance" data-pay-balance aria-label=${t("bill_pay.balance")}>
    <div data-pay-total>${billTotalPair(t("bill_pay.total"), balance.total)}</div>
    ${alreadyRefundedRow(balance)} ${tipRow(balance)}
    <div data-pay-received>${billTotalPair(t("bill_pay.paid"), paidOnBill(balance))}</div>
    ${
      reservedOf(balance) === null
        ? nothing
        : html`<div data-pay-reserved>
            ${billTotalPair(t("bill_pay.reserved"), balance.reserved)}
          </div>`
    }
    ${
      over === null
        ? compareDecimal(decimal(balance.outstanding), decimal("0")) <= 0
          ? nothing
          : html`<div data-last data-pay-outstanding>
              ${billTotalPair(t("bill_pay.outstanding"), balance.outstanding)}
            </div>`
        : html`<div data-last data-pay-overpaid>
            ${billTotalPair(t("bill_pay.overpaid"), over)}
          </div>`
    }
  </dl>`;
}

/** A part payment's own ticket as printed: number, issue day, total and each VAT rate's split. */
function advanceTicket(ticket: AdvanceTicket): string {
  const date = formatAbsoluteDate(ticket.issuedOn, currentLocale(), "UTC");
  return [
    fill(t("bill_pay.payment_ticket"), {
      kind: t(ticket.kind === "full" ? "bill_pay.kind_full" : "bill_pay.kind_ticket"),
      number: ticket.invoiceNumber,
      date,
      total: money(ticket.total),
    }),
    ...ticket.vatBreakdown.map(vatSplitText),
  ].join(" · ");
}

export function countedPaid(balance?: BillBalance | null) {
  return (
    balance?.outstanding === "0.00" &&
    balance.payments.some((p) => p.state === "pending" && p.readerChoice === "count-paid") &&
    !balance.payments.some((p) => p.state === "pending" && !p.readerChoice)
  );
}

export function cardInProgress(balance: BillBalance | null): boolean {
  return (balance?.payments ?? []).some(
    (payment) => payment.method === "card" && payment.state === "pending",
  );
}

export function separateBillLabel(pay: TillBillPayDialog): string | undefined {
  if (!pay.taken?.separatePayment) return;
  const id = pay.taken.slipBillId;
  const on = pay.balance?.beingPaidOn;
  const bill =
    on && on.billId === id ? on : pay.partyBills.find((row) => row.workingOrderId === id);
  return bill && bill.billNumber !== null ? billNumberLabel(bill) : undefined;
}

export function separateRow(pay: TillBillPayDialog) {
  const payment = pay.taken?.separatePayment;
  if (!payment || !pay.taken?.check) return;
  const bill = separateBillLabel(pay);
  return html`<section class="payments">
    <ol>
      ${paymentRow({ busy: pay.busy, checkPending: pay.taken.check }, payment, 1, "open", false, bill)}
    </ol>
  </section>`;
}

export function pendingRows(
  host: Pick<PaymentsListHost, "balance" | "countPending" | "checkPending" | "busy">,
  checkedElsewhere?: string,
  timeout?: Pick<BillPaymentView, "submissionId" | "applied" | "tip">,
) {
  const { balance, checkPending } = host;
  if (!balance || !checkPending) return nothing;
  const payments = [...balance.payments];
  if (timeout && !payments.some((p) => p.submissionId === timeout.submissionId)) {
    payments.push({
      ...timeout,
      id: timeout.submissionId,
      method: "card",
      entry: "reader",
      state: "pending",
      kind: "contribution",
      shareOf: null,
      tendered: null,
      change: null,
      refunds: [],
      createdAt: "",
      receivedAt: null,
    });
  }
  const rows = payments.flatMap((payment, index) =>
    payment.state === "pending" && payment.entry === "reader"
      ? [
          paymentRow(
            payment.submissionId === checkedElsewhere ? { busy: host.busy } : host,
            payment,
            index + 1,
            balance.status,
            false,
            undefined,
            timeout?.submissionId,
            payment.canChoose || payment.readerChoice === "count-paid"
              ? undefined
              : html`<span class="payment-head">
                  ${t(PAYMENT_METHODS[payment.method])} · ${money(paymentTotal(payment))}
                  <span data-no-answer>${t("bill_pay.refund_waiting")}</span>
                </span>`,
          ),
        ]
      : [],
  );
  return rows.length
    ? html`<section class="payments">
        <ol>
          ${rows}
        </ol>
      </section>`
    : nothing;
}

/** The bill's payments, oldest first, each with a Refund while it has money to give back. */
export function paymentsList(host: PaymentsListHost): TemplateResult | typeof nothing {
  const balance = host.balance;
  if (balance === null || balance.payments.length === 0) return nothing;
  const choosingRefund =
    overpaidOf(balance) !== null &&
    balance.payments.filter((payment) => refundOffered(payment, balance.status)).length > 1;
  return html`<section
    class="payments"
    data-pay-payments
    aria-labelledby=${host.showHeading ? "payments-heading" : nothing}
  >
    ${host.showHeading ? nothing : billPayBalance(balance)}
    ${balance.cancelled ? refundNotice(host.refunded) : nothing}
    ${host.showHeading ? html`<h3 id="payments-heading">${t("bill_pay.payments")}</h3>` : nothing}
    ${choosingRefund && balance.cancelled !== true ? html`<p class="muted" data-refund-excess-guidance>${t("bill_pay.choose_refund_payment")}</p>` : nothing}
    <ol>
      ${paymentHistory(balance, balance.timeZone, host, choosingRefund)}
    </ol>
  </section>`;
}

export function restoredPayments(
  cards: NonNullable<import("../api/find-bill-api.js").BillLookupRow["restoredCards"]>,
  busy: boolean,
  record: (index: number) => void,
) {
  return html`<section class="payments">
    <ol>
      ${cards.map(({ payment, number }, index) =>
        paymentRow({ busy, record: () => record(index) }, payment, number, "open", false),
      )}
    </ol>
  </section>`;
}

function paymentHeading(n: number, method: string) {
  return fill(t("bill_pay.payment"), { n: String(n), method });
}

function paymentRow(
  host: Pick<PaymentsListHost, "countPending" | "checkPending" | "busy"> &
    Partial<Pick<PaymentsListHost, "emit">> & { record?: () => void },
  payment: BillPaymentView,
  n: number,
  status: BillBalance["status"],
  choosingRefund: boolean,
  bill?: string,
  timeout?: string,
  history?: TemplateResult,
): TemplateResult {
  const method = t(PAYMENT_METHODS[payment.method]);
  const left = refundableOf(payment);
  const leftTotal = moneyPlus(left.applied, left.tip);
  const canRefund = refundOffered(payment, status);
  const amounts =
    payment.state === "pending" || payment.state === "declined" || payment.state === "failed"
      ? `${t("bill_pay.amount")} ${money(moneyPlus(payment.applied, payment.tip))}`
      : `${t("bill_pay.applied")} ${money(payment.left ?? payment.applied)} · ${t("bill_pay.tip")} ${money(payment.tipLeft ?? payment.tip)}`;
  return html`<li
    class=${payment.submissionId === timeout ? "payment card-outcome" : "payment"}
    data-payment=${payment.id}
  >
    <div class="payment-text">
      ${history} ${outsideCardSummary(payment)}
      ${payment.externalRef ? html`<p>${t("tender.operation_number")} ${payment.externalRef}</p>` : nothing}
      ${
        history &&
        (payment.state !== "pending" ||
          (!payment.canChoose && payment.readerChoice !== "count-paid"))
          ? nothing
          : html`<span class="payment-head">
              ${history ? nothing : html`${paymentHeading(n, method)} · `}
              <span ?data-no-answer=${payment.state === "pending"}
                >${t(host.record || payment.canChoose ? "bill_pay.no_answer" : payment.state === "pending" && payment.readerChoice === "count-paid" ? "bill_pay.counted_pending" : PAYMENT_STATES[payment.state])}</span
              >
            </span>`
      }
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
      ${
        history
          ? nothing
          : html`<p>
              ${bill ? html`<span class="nowrap">${bill} ·</span> <span class="nowrap">${amounts}</span>` : amounts}
            </p>`
      }
      ${
        payment.state === "pending" && payment.readerCheckedAt
          ? html`<p class="muted">
              ${fill(t("bill_pay.last_checked"), { time: clockTime(Date.parse(payment.readerCheckedAt)) })}
            </p>`
          : nothing
      }
      ${host.record ? html`<p class="muted">${t("bill_pay.restored")}</p>` : nothing}
      ${timeout ? formMessage(t("card.payment_unconfirmed")) : nothing}
      ${
        payment.givenBack !== undefined &&
        !payment.refunds.some((refund) => refund.state === "completed") &&
        compareDecimal(decimal(payment.givenBack), decimal("0")) > 0
          ? html`<p class="muted" data-payment-given-back>
              ${t("bill_pay.given_back").replace("{amount}", () => money(payment.givenBack!))}
            </p>`
          : nothing
      }
    </div>
    ${host.record ? html`<wt-button variant="secondary" size="sm" data-record-outcome .disabled=${host.busy} @click=${host.record}>${t("bill_pay.record")}</wt-button>` : nothing}
    ${
      payment.state === "pending" && payment.entry === "reader" && host.checkPending
        ? pendingCheck(() => host.checkPending!(payment.submissionId), host.busy)
        : nothing
    }
    ${
      payment.canChoose && host.countPending
        ? pendingCheck(
            () => host.countPending!(payment.submissionId),
            host.busy,
            undefined,
            "count-paid",
          )
        : nothing
    }
    ${
      canRefund
        ? html`<wt-button
            variant="secondary"
            size="md"
            data-payment-refund=${payment.id}
            aria-label=${t("bill_pay.refund_label")
              .replace("{n}", String(n))
              .replace("{amount}", () => money(leftTotal))}
            .disabled=${host.busy}
            @click=${() => host.emit?.("bill-refund", { paymentId: payment.id })}
          >
            ${t("bill_pay.refund")}
          </wt-button>`
        : nothing
    }
  </li>`;
}

export function closedBillHistory(api: TillApi, id: string | undefined) {
  if (!id) return;
  let bill: BillBalance | null | undefined;
  let stage: FirstReadStage | "quiet" = "quiet";
  let retrying = false;
  let view: { requestUpdate(): void } | undefined;
  const read = async () => {
    retrying = bill === null;
    view?.requestUpdate();
    const stop = watchFirstRead((next) => {
      stage = next;
      view?.requestUpdate();
    });
    try {
      bill = await api.getBillBalance(id);
    } catch {
      bill = null;
    } finally {
      stop();
    }
    retrying = false;
    view?.requestUpdate();
  };
  void read();
  return (ticket: { requestUpdate(): void }) => {
    view = ticket;
    if (bill === null) {
      return firstReadNotice({ failed: "bill_pay.balance_unavailable" }, read, true, retrying);
    }
    if (bill === undefined) return fieldLoading(stage);
    if (!bill.payments.length) return html``;
    return html`<section class="payments closed-history">
      ${billPayBalance(bill)}
      <h3>${t("bill_pay.payments")}</h3>
      ${paymentHistory(bill, bill.timeZone)}
    </section>`;
  };
}

export function paymentHistory(
  balance: BillBalance,
  timeZone?: string,
  host?: PaymentsListHost,
  choosingRefund = false,
) {
  const events: { at: string; row: TemplateResult }[] = [];
  function entry(
    at: string,
    by: string | undefined,
    icon: string,
    label: string,
    value = "",
    note = "",
    state?: "pending" | "failed" | "declined",
    message?: string,
  ) {
    const when = formatRecentMinute(at, currentLocale(), { timeZone });
    const description = [when, by && fill(t("find_page.history_by"), { name: by })]
      .filter(Boolean)
      .join(" · ");
    return html`<wt-menu-row
      data-history
      .label=${label}
      .description=${state ? html`<slot name="state"></slot>${description}` : note ? note + "\n" + description : description}
      .value=${value}
    >
      <wt-icon slot="leading" name=${icon} size="lg"></wt-icon>
      ${state ? html`<span slot="state" data-refund-state=${state}>${message ?? t(state === "pending" ? "bill_pay.refund_waiting" : "bill_pay.refund_failed_row")}</span>` : nothing}
    </wt-menu-row>`;
  }
  for (const [index, payment] of balance.payments.entries()) {
    const at = payment.receivedAt ?? payment.createdAt;
    if (payment.state !== "received" && !host) continue;
    const label = payment.cardLast4
      ? fill(t("bill_refund.card_digits"), { last4: payment.cardLast4 })
      : t(PAYMENT_METHODS[payment.method]);
    const originalTip = subtractDecimal(decimal(payment.tip), decimal(payment.keptTip ?? "0.00"));
    const summary = entry(
      at,
      payment.by,
      payment.state === "pending"
        ? "clock"
        : payment.method === "booking_advance"
          ? "calendar"
          : payment.method,
      payment.state === "received" ? label : label + " · " + money(paymentTotal(payment)),
      payment.state === "received" ? money(paymentTotal(payment)) : "",
      payment.state === "received" && compareDecimal(originalTip, decimal("0")) > 0
        ? fill(t("find_page.includes_tip"), { amount: money(originalTip) })
        : "",
      payment.state === "received" || payment.canChoose || payment.readerChoice === "count-paid"
        ? undefined
        : payment.state,
      payment.state === "declined" || payment.state === "failed"
        ? t(PAYMENT_STATES[payment.state])
        : undefined,
    );
    events.push({
      at,
      row: host
        ? paymentRow(
            payment.submissionId === host.checkedElsewhere
              ? { ...host, checkPending: undefined }
              : host,
            payment,
            index + 1,
            balance.status,
            choosingRefund,
            undefined,
            undefined,
            summary,
          )
        : summary,
    });
  }
  for (const keep of balance.keeps ?? []) {
    const summary = entry(
      keep.at,
      keep.by,
      "check",
      fill(t("find_page.tip_kept"), { amount: money(keep.amount) }),
    );
    events.push({ at: keep.at, row: host ? html`<li>${summary}</li>` : summary });
  }
  for (const payment of balance.payments) {
    for (const refund of payment.refunds ?? []) {
      const amount = money(moneyPlus(refund.appliedAmount, refund.tipAmount));
      const at = refund.completedAt ?? refund.createdAt;
      const cash = (refund.method ?? payment.method) === "cash";
      const kept =
        refund.keptTipAmount &&
        refund.keptTipAmount === refund.tipAmount &&
        refund.appliedAmount === "0.00";
      const destination = cash
        ? t(kept ? "find_page.tip_cash" : "find_page.history_cash")
        : payment.cardLast4
          ? fill(t(kept ? "find_page.tip_digits" : "find_page.history_digits"), {
              card: payment.cardLast4,
            })
          : t(kept ? "find_page.tip_card" : "find_page.history_card");
      const completed = refund.state === "completed";
      const waiting = refund.state === "pending";
      const summary = completed
        ? entry(at, refund.by, "undo", destination, "−" + amount)
        : entry(
            at,
            refund.by,
            waiting ? "clock" : "undo",
            fill(
              t(
                cash
                  ? "bill_pay.return_cash"
                  : payment.cardLast4
                    ? "bill_pay.return_digits"
                    : "bill_pay.return_card",
              ),
              { amount, card: payment.cardLast4 ?? "" },
            ),
            "",
            "",
            waiting ? "pending" : "failed",
          );
      events.push({
        at,
        row: host
          ? html`<li data-payment-refunded=${payment.id}>
              ${summary}
              ${
                completed
                  ? html`<wt-button
                      variant="secondary"
                      size="md"
                      data-payment-refund-ack=${refund.id}
                      .disabled=${host.busy}
                      @click=${() => host.emit("bill-refund-acknowledgment", { refundId: refund.id })}
                      >${t("refund_ack.open")}</wt-button
                    >`
                  : nothing
              }
            </li>`
          : summary,
      });
    }
  }
  return events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).map((event) => event.row);
}
