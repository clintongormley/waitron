import { refundLookup, refundAvailableAt, refundMayStillArrive } from "./refund-lookup.js";
import { ref } from "lit/directives/ref.js";
import type { BillPayEntry } from "./bill-pay-entry.js";
import { paymentStatusText } from "@waitron/ui/src/bill-money/part-paid.js";
import type { TillApi } from "../api/client.js";
import { watchFirstRead, type FirstReadStage } from "../state/first-read.js";
import { fieldLoading, firstReadNotice } from "./first-read-notice.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import { formMessage } from "@waitron/ui";
import { captureText } from "./page-toasts.js";
import { html, nothing, type TemplateResult } from "lit";
import { compareDecimal, decimal, formatAbsoluteDate, formatMoney } from "@waitron/shared";
import { recentTime, clockTime, currentLocale, fill, t, vatSplitText } from "../i18n/t.js";
import { PAYMENT_METHODS, paymentHistory as drawHistory } from "@waitron/ui";
import { paymentNoteText } from "@waitron/ui/src/booking-payment-line.js";
export { PAYMENT_METHODS };
import type {
  AdvanceTicket,
  BillBalance,
  BillPaymentView,
  BillRefundView,
} from "../api/payments-api.js";
import {
  PAYMENT_STATES,
  allLeft,
  mostToRefund,
  moneyPlus,
  paymentTotal,
  refundOffered,
} from "../state/bill-payment.js";
import { billNumberLabel, overpaidOf } from "../state/bill-state.js";
import type { PayWay, TillBillPayDialog } from "./bill-pay-dialog.js";
import {
  lateCardRefusal,
  paymentTaken,
  payRefundNotice,
  pendingCheck,
  refundNotice,
} from "./payment-taken.js";
import type { PayRefusal } from "./pay-refusal.js";
import { outsideCardSummary } from "./outside-card.js";
import { ignoreEarlyPress } from "./reason-steps.js";
import {
  billPayBalance as drawBalance,
  alreadyRefundedRow as drawRefunded,
  tipRow as drawTip,
} from "@waitron/ui";
import { payLine, type SheetView } from "./pay-equipment.js";

export interface PaymentsListHost {
  readonly refundActions?: ((refund: BillRefundView) => TemplateResult) | undefined;
  readonly checkedElsewhere?: string;
  readonly balance: BillBalance | null;
  readonly busy: boolean;
  readonly showHeading: boolean;
  readonly refunded: TillBillPayDialog["refunded"];
  readonly cancelOnline?: (id: string) => Promise<void>;
  readonly countPending?: (id: string) => Promise<void>;
  readonly checkPending?: (submissionId: string) => Promise<void>;
  emit(type: string, detail: unknown): void;
}

const money = (amount: string): string => formatMoney(amount, currentLocale());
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
  entry: BillPayEntry,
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
  const balance = pay.balance === null ? entry.balanceLoading() : billPayBalance(pay.balance);
  const body = html`${pay.cashUnanswered ? nothing : balance} ${taken} ${payRefundNotice(pay)}
  ${entry.payments()}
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

export function waitingForSumUp(refund: BillRefundView) {
  return refund.state === "pending" && refund.provider === "sumup" && !!refund.sentAt;
}

export const waitingLabel = () => fill(t("refund_waiting.row"), { provider: "SumUp" });
export function billPayBalance(balance: BillBalance | null) {
  const waiting = balance?.payments.flatMap((p) => p.refunds.filter(waitingForSumUp));
  return drawBalance(balance, currentLocale(), undefined, waiting, waitingLabel());
}
export function alreadyRefundedRow(balance: BillBalance) {
  return drawRefunded(balance, currentLocale());
}
export function tipRow(balance: BillBalance) {
  return drawTip(balance, currentLocale());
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

function onlineStatus(payment: BillPaymentView) {
  return paymentStatusText(currentLocale(), false, !!payment.stopRequested);
}

export function pendingRows(
  host: Pick<
    PaymentsListHost,
    "balance" | "cancelOnline" | "countPending" | "checkPending" | "busy"
  >,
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
    payment.state === "pending" && (payment.entry === "reader" || payment.entry === "online")
      ? [
          paymentRow(
            payment.entry === "reader" && payment.submissionId === checkedElsewhere
              ? { busy: host.busy }
              : host,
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
                  <span data-no-answer role="status" tabindex="-1"
                    >${payment.entry === "online" ? onlineStatus(payment) : t("bill_pay.refund_waiting")}</span
                  >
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
  host: Pick<PaymentsListHost, "cancelOnline" | "countPending" | "checkPending" | "busy"> &
    Partial<Pick<PaymentsListHost, "emit">> & { record?: () => void },
  payment: BillPaymentView,
  n: number,
  status: BillBalance["status"],
  choosingRefund: boolean,
  bill?: string,
  timeout?: string,
  history?: TemplateResult,
  receiptRefuses = false,
  most = allLeft(payment),
): TemplateResult {
  const method = t(PAYMENT_METHODS[payment.method]);
  const canRefund = !receiptRefuses && refundOffered(payment, status);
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
              ${fill(t("give_back.method_limit"), { amount: money(most) })}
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
      payment.state === "pending" &&
      payment.entry === "online" &&
      !payment.stopRequested &&
      host.cancelOnline
        ? html`<wt-button
            variant="secondary"
            data-cancel-online
            aria-label=${t("bill_pay.cancel_reader") + ", " + money(paymentTotal(payment))}
            .loading=${host.busy}
            .disabled=${host.busy}
            @click=${(event: Event) => {
              (event.currentTarget as HTMLElement)
                .closest("li")
                ?.querySelector<HTMLElement>('[role="status"]')
                ?.focus();
              void host.cancelOnline!(payment.submissionId);
            }}
            >${t("bill_pay.cancel_reader")}</wt-button
          >`
        : nothing
    }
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
              .replace("{amount}", () => money(most))}
            .disabled=${host.busy}
            @click=${() => host.emit?.("bill-refund", { paymentId: payment.id })}
          >
            ${t("bill_pay.refund")}
          </wt-button>`
        : nothing
    }
  </li>`;
}

/** A closed bill's money and payments for its receipt. `openPay` opens Pay from the button that
 * `payButton` draws while the box offers it. */
export function closedBillHistory(
  api: TillApi,
  id: string | undefined,
  renderActions: (
    balance: BillBalance,
    refund: BillRefundView,
    refresh: (answer: BillBalance) => void,
  ) => TemplateResult,
  paymentId: string | undefined,
  openPay?: (bill: BillBalance) => void,
) {
  if (!id) return;
  const show = (element?: Element) => {
    if (element) requestAnimationFrame(() => element.scrollIntoView({ block: "center" }));
  };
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
  const payButton = () => {
    const owing = bill;
    if (!owing?.payAgain || !openPay) return nothing;
    // Nothing is left beside a card with no answer: Pay opens to check it.
    const label =
      owing.outstanding === "0.00"
        ? t("bill_pay.recheck")
        : fill(t("bill_pay.amount_pay"), { amount: money(owing.outstanding) });
    return html`<wt-button
      data-pay
      variant="primary"
      @click=${() => openPay(owing)}
      ${ignoreEarlyPress()}
      >${label}</wt-button
    >`;
  };
  const draw = (ticket: { requestUpdate(): void }) => {
    view = ticket;
    if (bill === null) {
      return firstReadNotice({ failed: "bill_pay.balance_unavailable" }, read, true, retrying);
    }
    if (bill === undefined) return fieldLoading(stage);
    if (!bill.payments.length) return html``;
    const balance = bill;
    const { timeZone } = balance;
    const actions = (refund: BillRefundView) =>
      renderActions(balance, refund, (answer) => {
        bill = answer;
        ticket.requestUpdate();
      });
    return html`<section class="payments closed-history">
      ${billPayBalance(bill)}
      <h3>${t("bill_pay.payments")}</h3>
      ${
        paymentId
          ? html`<ul>
              ${drawHistory(
                { ...bill, payments: bill.payments.filter((p) => p.state === "received") },
                currentLocale(),
                bill.timeZone,
                {
                  refundNote: (refund) => refundHistoryNote(refund, true, timeZone),
                  payment: (p, _number, summary) =>
                    p.id === paymentId
                      ? html`<li data-found-payment aria-current="true" ${ref(show)}>
                          ${summary}
                        </li>`
                      : html`<li>${summary}</li>`,
                  refund: (_p, refund, summary) =>
                    html`<li data-refund-id=${refund.id} tabindex="-1">
                      ${summary} ${waitingForSumUp(refund) ? actions(refund) : nothing}
                    </li>`,
                },
              )}
            </ul>`
          : paymentHistory(bill, timeZone, undefined, false, actions)
      }
    </section>`;
  };
  return Object.assign(draw, { payButton });
}

function bookingReceiptRefuses(payment: BillPaymentView, balance: BillBalance): boolean {
  if (payment.method !== "booking_advance" || balance.status !== "open") return false;
  if (payment.takenOffBy !== undefined) return overpaidOf(balance) === null;
  return (
    !balance.saleId &&
    !balance.cancelled &&
    balance.total === "0.00" &&
    compareDecimal(decimal(balance.received), decimal(balance.overpaid ?? "0.00")) > 0
  );
}

export function paymentHistory(
  balance: BillBalance,
  timeZone?: string,
  host?: PaymentsListHost,
  choosingRefund = false,
  actions = host?.refundActions,
) {
  return drawHistory(
    balance,
    currentLocale(),
    timeZone,
    host
      ? {
          onlineStatus,
          payment: (payment, number, summary) =>
            paymentRow(
              payment.submissionId === host.checkedElsewhere
                ? { ...host, checkPending: undefined }
                : host,
              payment,
              number,
              balance.status,
              choosingRefund,
              undefined,
              undefined,
              summary,
              bookingReceiptRefuses(payment, balance),
              mostToRefund(payment, balance),
            ),
          refund: (payment, refund, summary) =>
            html`<li data-payment-refunded=${payment.id} data-refund-id=${refund.id} tabindex="-1">
              ${summary} ${waitingForSumUp(refund) ? actions?.(refund) : nothing}
              ${
                refund.state === "completed"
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
            </li>`,
        }
      : actions
        ? {
            refund: (_payment, refund, summary) =>
              html`<div data-refund-id=${refund.id} tabindex="-1">
                ${summary} ${waitingForSumUp(refund) ? actions(refund) : nothing}
              </div>`,
          }
        : undefined,
    true,
    (refund) => refundHistoryNote(refund, !!actions, timeZone),
  );
}

function refundHistoryNote(refund: BillRefundView, interactive: boolean, timeZone?: string) {
  const note = paymentNoteText(refund.note, currentLocale());
  if (refund.countedBy && refund.countedAt) {
    return {
      at: refund.createdAt,
      counted: true,
      message: fill(t("refund_waiting.history_counted"), {
        name: refund.countedBy,
        time: recentTime(refund.countedAt, timeZone),
      }),
      note: [refundMayStillArrive(refund) && t("refund_waiting.history_risk"), note]
        .filter(Boolean)
        .join("\n"),
    };
  }
  if (refund.recordedBy && refund.recordedAt) {
    const decision = { name: refund.recordedBy, time: recentTime(refund.recordedAt, timeZone) };
    if (refund.state === "failed")
      return {
        at: refund.createdAt,
        message: fill(t("refund_waiting.recorded_failed"), decision),
        note,
      };
    return {
      at: refund.createdAt,
      note: [fill(t("refund_waiting.recorded"), decision), note].filter(Boolean).join("\n"),
    };
  }
  if (refund.provider === "sumup" && refund.sentAt) {
    if (refund.state === "pending") {
      const lookup =
        !interactive &&
        refund.lastLookupAnswer &&
        refundAvailableAt(refund) <= (refund.boxTime ? Date.parse(refund.boxTime) : Date.now())
          ? refundLookup(refund, false, timeZone)
          : undefined;
      return {
        message: fill(t("refund_waiting.history_waiting"), { provider: "SumUp" }),
        note: [lookup?.title, lookup?.when, note].filter(Boolean).join("\n"),
      };
    }
    if (refund.state === "completed")
      return {
        at: refund.createdAt,
        note: [t("refund_waiting.confirmed"), note].filter(Boolean).join("\n"),
      };
    if (refund.state === "failed" && !refund.returned)
      return { at: refund.createdAt, note, message: t("refund_waiting.not_refunded") };
  }
  return note;
}
