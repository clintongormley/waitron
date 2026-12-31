import { historyAttribution } from "@waitron/ui/src/bill-money/history.js";
import {
  refundLookupNote,
  refundOutcome,
  staffBillBalance,
} from "@waitron/ui/src/bill-money/refund-outcome.js";
import { signInInPlace, type DashboardPermissionContinuation } from "@waitron/dashboard-kit";
import { ORDER_SETTLEMENT } from "../permission-continuation.js";
import { en, es, type StringKey } from "../i18n/strings.js";
import type { DashboardApi } from "../api/client.js";
import { css, html, nothing } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import {
  addDecimal,
  sumDecimals,
  stringToCents,
  compareDecimal,
  decimal,
  formatMoney,
  subtractDecimal,
} from "@waitron/shared";
import {
  paymentLineStyles,
  paymentNote,
  paymentNoteText,
} from "@waitron/ui/src/booking-payment-line.js";
import * as ui from "@waitron/ui";
import { billMoneyWords, fill } from "@waitron/ui/src/i18n/bill-money-strings.js";
import { currentLocale, t, fill as label } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { methodName } from "./alert-format.js";
import type { OrderMoney, OrderDetailDto, OrderRefundDto } from "../api/orders-api.js";
import type { PaymentFigure } from "../api/reporting-api.js";

export function billLabel(name?: string | null, bill?: number | null, order?: number | null) {
  if (name) return name;
  if (bill != null) return t("sales.bill") + " " + bill;
  return label("orders.order_number", { number: String(order) });
}

export type Settlement = { id: string } & (
  | { submissionId: string; overpaid: string }
  | { tip: ui.TipUseRequest }
  | { refundId: string }
  | {
      needsRefund?: boolean;
      target: RefundTarget;
      paymentId: string;
      refund: Parameters<DashboardApi["refundOrderOverpayment"]>[2];
    }
);

export type Retry = Exclude<Settlement, { refundId: string }>;

export function updatedBalance(previous: OrderMoney | null, result: OrderMoney) {
  return { timeZone: previous?.timeZone, drawers: previous?.drawers, ...result };
}

export function pendingRefund(
  balance: OrderMoney | null,
): OrderMoney["payments"][number]["refunds"][number] | undefined {
  return balance?.payments.flatMap((p) => p.refunds).find((r) => r.state === "pending");
}

export function reopenedBill(detail: OrderDetailDto) {
  return (
    detail.row.status === "open" &&
    !!detail.row.saleId &&
    !detail.tenders.some((tender) => tender.method === "deferred")
  );
}

export function keepRequest(id: string, balance: OrderMoney): Settlement {
  return { id, submissionId: crypto.randomUUID(), overpaid: ui.keepableOverpaid(balance)! };
}

export function answered(request: Retry, balance: OrderMoney, reopened: boolean) {
  if (reopened && !("target" in request && request.target.kind === "overpaid")) return true;
  return "tip" in request
    ? tipRecorded(request, balance)
    : !!pendingRefund(balance) || stale(request, balance);
}

export function tipRecorded(
  request: Extract<Retry, { tip: ui.TipUseRequest }>,
  balance: OrderMoney | null,
) {
  return balance?.tipsUsed?.some((row) => row.id === request.tip.submissionId);
}

function permission(request: Settlement) {
  return "refund" in request && (request.needsRefund || request.refund.manualConfirmed)
    ? "sale.refund"
    : "payment.take";
}

export function permitted(continuation: DashboardPermissionContinuation, request: Settlement) {
  return continuation.snapshot().permissions.includes(permission(request));
}

export function authorize(
  continuation: DashboardPermissionContinuation,
  request: Settlement,
  draft?: object,
) {
  const title =
    "tip" in request
      ? "permission_sign_in.use_tip"
      : "refundId" in request
        ? "permission_sign_in.check_payment"
        : "overpaid" in request
          ? "permission_sign_in.keep_tip"
          : "permission_sign_in.refund";
  return signInInPlace(continuation, permission(request), title, {
    key: ORDER_SETTLEMENT,
    draft,
    value: request,
  });
}

interface RefundTarget {
  kind: "overpaid" | "keptTip";
  amount: string;
}

export function target(balance: OrderMoney): RefundTarget {
  const extra = ui.refundableOverpaid(balance);
  if (extra) return { kind: "overpaid", amount: extra };
  // The cash offer counts every share, less those SumUp returned unless only those are left.
  const total = balance.refundDestinations?.keptTip?.find((o) => o.method === "cash");
  return { kind: "keptTip", amount: total?.maximum ?? "0.00" };
}

export function changed(before: RefundTarget, balance: OrderMoney | null) {
  const now = balance && target(balance);
  return before.kind !== now?.kind || before.amount !== now.amount;
}

export function lowerRefund(previous: OrderMoney, balance: OrderMoney) {
  const before = target(previous);
  const { kind, amount } = target(balance);
  const cents = stringToCents(amount);
  if (kind !== before.kind || cents <= 0 || cents >= stringToCents(before.amount)) return null;
  const completed = (bill: OrderMoney) =>
    bill.payments.flatMap((p) => p.refunds.filter((r) => r.state === "completed").map((r) => r.id));
  const seen = new Set(completed(previous));
  return completed(balance).some((id) => !seen.has(id)) ? amount : null;
}

export function stale(request: Settlement, balance: OrderMoney | null) {
  if ("refundId" in request || "tip" in request) return false;
  return "target" in request
    ? changed(request.target, balance)
    : request.overpaid !== ui.keepableOverpaid(balance);
}

/** The refusal of a send that leaves its own form or buttons in place. */
export function refusalText(code: string) {
  if (code.startsWith("connection.")) return t("orders.detail.unanswered");
  return code === "drawer.assignment_changed"
    ? billMoneyWords(currentLocale())["give_back.drawer_unavailable"]
    : codeMessage(code);
}

const offersFor = (balance: OrderMoney, kind: "overpaid" | "keptTip") =>
  balance.refundDestinations?.[kind] ?? [];

export function refundFields(
  balance: OrderMoney,
  draft: CardDraft | null,
  busy: boolean,
  change: (draft: CardDraft) => void,
  attempted: boolean,
) {
  const selected = target(balance);
  const tip = selected.kind === "keptTip";
  const reason = tip ? billMoneyWords(currentLocale())["bill_pay.tip"] : t("sales.overpaid");
  const fields = cardFields(
    offersFor(balance, selected.kind),
    balance.payments,
    selected.amount,
    draft,
    busy,
    change,
    attempted,
    balance.drawers,
    tip,
    balance,
  );
  const { cash, outside, paymentId } = fields;
  const outsideNote = fields.value.note?.trim();
  const payment = balance.payments.find((p) => p.id === paymentId);
  let left = stringToCents(fields.appliedAmount);
  const needsRefund =
    cash &&
    (tip ||
      (cash.shares ?? [{ paymentId, amount: fields.appliedAmount }]).some((share) => {
        if (left <= 0) return false;
        left -= stringToCents(share.amount);
        const part = balance.payments.find((p) => p.id === share.paymentId);
        return part?.method !== "cash" || part.refundNeeds?.inCash === "sale.refund";
      }));
  return {
    ...fields,
    needsRefund: !!(outside || needsRefund || payment?.method === "booking_advance"),
    target: selected,
    title: (bill: string) =>
      label(tip ? "orders.detail.tip_title" : "orders.detail.overpaid_title", {
        amount: formatMoney(selected.amount, currentLocale()),
        bill,
      }),
    request: (submissionId: string) => ({
      submissionId,
      reason,
      ...(tip
        ? { keptTip: true as const, tipAmount: fields.appliedAmount }
        : { appliedAmount: fields.appliedAmount }),
      ...(cash
        ? {
            balanceSeen: selected.amount,
            drawer: fields.drawer,
            ...(cash.shares ? { split: true as const } : {}),
            ...(payment && ui.paidByCard(payment) ? { cashInstead: true as const } : {}),
          }
        : {}),
      ...(outside
        ? {
            balanceSeen: selected.amount,
            outside: true as const,
            ...(outside.shares ? { split: true as const } : {}),
            ...(outsideNote ? { outsideNote } : {}),
          }
        : {}),
      ...(fields.manual ? { manualConfirmed: true as const } : {}),
    }),
  };
}

export interface CardDraft {
  typed?: boolean;
  drawer?: string;
  unavailable?: boolean;
  terminal?: boolean;
  confirmed?: boolean;
  paymentId: string;
  amount: string;
  note?: string;
}

export function sameCardDraft(a: CardDraft, b: CardDraft) {
  return (
    a.paymentId === b.paymentId &&
    a.drawer === b.drawer &&
    a.note?.trim() === b.note?.trim() &&
    ((!a.typed && !b.typed) || a.amount === b.amount) &&
    !!a.terminal === !!b.terminal &&
    !!a.confirmed === !!b.confirmed
  );
}

export function cardFields(
  offers: readonly ui.RefundOffer[],
  payments: readonly Pick<
    OrderMoney["payments"][number],
    "id" | "method" | "entry" | "cardLast4" | "payer" | "uncountedCash"
  >[],
  overpaid: string,
  draft: CardDraft | null,
  busy: boolean,
  change: (draft: CardDraft) => void,
  attempted = false,
  drawers: NonNullable<OrderMoney["drawers"]> = [],
  keptTip = false,
  history?: OrderMoney,
) {
  const locale = currentLocale();
  const words = billMoneyWords(locale);
  const key = (o: ui.RefundOffer) => (o.method === "card" ? o.paymentId! : o.method);
  const byCash = offers.find((o) => o.method === "cash");
  const firstId = byCash?.paymentId ?? byCash?.shares?.[0]?.paymentId;
  const first = payments.find((p) => p.id === firstId);
  const selected = draft
    ? offers.find((o) => key(o) === draft.paymentId)
    : (ui.bookingCard(offers, first) ?? offers.find((o) => o.available));
  const cash = selected?.method === "cash" ? selected : undefined;
  const outside = selected?.method === "outside_waitron" ? selected : undefined;
  const value = draft ?? {
    paymentId: selected ? key(selected) : "",
    amount: overpaid,
    drawer: drawers.length === 1 ? drawers[0]!.id : (ui.readRefundDrawer(drawers) ?? ""),
    note: "",
  };
  const paymentId = selected?.paymentId ?? selected?.shares?.[0]?.paymentId ?? "";
  const requested = ui.typedMoney(value.amount);
  const valid =
    !!paymentId &&
    !!selected?.available &&
    !!requested &&
    compareDecimal(requested, decimal("0")) > 0 &&
    compareDecimal(requested, decimal(overpaid)) <= 0;
  const amount = valid ? decimal(ui.refundMaximum(selected.maximum, requested)) : decimal("0");
  const asked = valid ? requested : overpaid;
  const left = subtractDecimal(decimal(keptTip ? asked : overpaid), amount);
  const remainder =
    valid && compareDecimal(left, decimal("0")) > 0
      ? fill(words["give_back.uw_left"], { amount: formatMoney(left, locale) })
      : "";
  const available = offers.filter((o) => o.available);
  const cashOffer = available.find((o) => o.method === "cash");
  const counted =
    !!cashOffer &&
    !ui.uncountedCash(payments, cashOffer, ui.refundMaximum(cashOffer.maximum, asked));
  const asksDrawer = counted && !!drawers.length;
  const keepsRoom =
    !outside && (asksDrawer ? !cash : available.some(({ method }) => method === "outside_waitron"));
  const missingDrawer = !!cash && asksDrawer && !value.drawer;
  const manual = !cash && payments.find((p) => p.id === value.paymentId)?.entry === "manual";
  const ways = ui.refundChoices(offers, payments, {
    locale,
    chosen: value.paymentId,
    history,
    afterCash:
      cash && asksDrawer
        ? ui.cashFrom({
            locale,
            drawers,
            value: value.drawer ?? "",
            busy,
            attempted,
            unavailable: !!value.unavailable,
            choose: (drawer) => change({ ...value, drawer, unavailable: false }),
          })
        : undefined,
    afterOutside: outside
      ? ui.outsideNote({
          locale,
          value: value.note ?? "",
          busy,
          change: (note) => change({ ...value, note }),
        })
      : undefined,
    requested: asked,
    busy,
    choose: (offer) => {
      if (offer !== selected) change({ ...value, paymentId: key(offer) });
    },
    detail: ui.whoseMoney(payments, locale, asked),
    reason: codeMessage,
  });
  const received = history?.payments.filter((p) => p.state === "received") ?? [];
  const tips = sumDecimals(received.map((p) => decimal(p.tip)));
  const paid = sumDecimals(received.map((p) => ui.moneyPlus(p.applied, p.held ?? "0.00")));
  const limit = { amount: formatMoney(decimal(overpaid), locale) };
  const invalid = fill(words["bill_refund.amount_invalid"], limit);
  const { field } = ui.amountField({
    name: "refund",
    label: words["bill_refund.amount"],
    required: true,
    locale,
    value: value.amount,
    disabled: busy,
    error: valid || !attempted ? "" : value.amount === "" ? ui.EMPTY_REQUIRED : invalid,
    change: (event) => change({ ...value, amount: event.detail.value, typed: true }),
  });
  return {
    value,
    valid,
    cash,
    outside,
    drawer: (counted && value.drawer) || "none",
    button: fill(
      outside && valid ? words["bill_refund.record_outside"] : t("orders.detail.refund_card"),
      { amount: valid ? formatMoney(amount, locale) : "" },
    ).trim(),
    refusal:
      cash && value.unavailable && !drawers.length ? words["give_back.drawer_unavailable"] : "",
    paymentId,
    missingDrawer,
    manual,
    appliedAmount: amount,
    remainder,
    announcement: value.typed && !valid ? invalid : fill(words["give_back.method_limit"], limit),
    body: html`${
        history && received.some((p) => p.refunds.some((r) => r.state === "completed"))
          ? html`<div class="payments" data-refund-payment>
              <dl class="balance">
                ${keptTip ? nothing : html`<div>${ui.billTotalPair(words["bill_pay.total"], history.total, locale)}</div>`}
                <div>${ui.billTotalPair(words["bill_pay.paid"], paid, locale)}</div>
                ${stringToCents(tips) ? html`<div>${ui.billTotalPair(words["bill_pay.tip"], tips, locale)}</div>` : nothing}
              </dl>
            </div>`
          : nothing
      }${field}
      <div ?data-cash-room=${keepsRoom} style=${styleMap({ "--ways": String(available.length) })}>
        ${ways}
      </div>`,
  };
}

export function changedRefund(
  message: string,
  close: () => void,
  heading = t("orders.detail.refund_payment"),
) {
  return html`<wt-dialog .open=${true} heading=${heading} @wt-close=${close}>
    <wt-form-actions slot="footer" .error=${message}>
      <wt-button slot="cancel" variant="secondary" @click=${close}>${t("action.close")}</wt-button>
    </wt-form-actions>
  </wt-dialog>`;
}

export const settlementWidth = css`
  wt-dialog::part(dialog) {
    width: min(90vw, calc(var(--wt-space-6) * 15));
  }
`;

export const moneyStyles = [
  settlementWidth,
  css`
    .order-refund + .order-refund {
      margin-block-start: var(--wt-space-1);
    }
    [data-refund-limit] {
      ${ui.visuallyHiddenStyles}
    }
    .read-kept > .first-read-notice.inline {
      margin-block-end: var(--wt-space-3);
    }
    .nutrition {
      font-size: var(--wt-font-size-sm);
      margin-block: var(--wt-space-1) var(--wt-space-3);
    }
    section {
      margin-block: var(--wt-space-4);
    }
    h3 {
      font-size: var(--wt-font-size-md);
      margin: 0 0 var(--wt-space-2);
    }
    ul {
      list-style: none;
      padding: 0;
      margin: 0;
    }
    li {
      margin-block: var(--wt-space-2);
    }
    a {
      color: var(--wt-color-primary-text);
    }
    li > div,
    [data-test="delivery-history"] {
      overflow-wrap: anywhere;
    }
  `,

  ui.wayLinesStyles,
  ui.refundWayStyles,
  ui.refundStepStyles,
  ui.billHistoryStyles,
  paymentLineStyles,
  css`
    /* The height of Cash from or Note under the chosen way, less the wider gaps wayLines() draws without it. */
    [data-cash-room] {
      padding-block-end: calc(var(--wt-field-height) + (1 - var(--ways)) * var(--wt-space-1));
    }
    wt-dialog.details::part(dialog) {
      width: min(90vw, var(--wt-form-max-width));
    }
    .payments > h3 {
      margin-top: var(--wt-space-4);
    }
    .payments > wt-button {
      display: block;
      width: 100%;
      margin-top: var(--wt-space-2);
    }
  `,
];

export function settlementButtons(
  balance: OrderMoney,
  sending: Settlement | null,
  refund: () => void,
  keep: (() => void) | undefined,
  useTip: () => void,
) {
  const selected = target(balance);
  if (!keep && selected.kind === "keptTip") return nothing;
  const available = offersFor(balance, selected.kind).some(
    (o) => o.available && (o.paymentId || o.shares?.length),
  );
  const amount = formatMoney(selected.amount, currentLocale());
  const tip = keep && ui.keepableOverpaid(balance);
  const keeping = !!sending && "overpaid" in sending;
  return html`${
    keep && balance.tipToUse
      ? html`<wt-button data-use-tip variant="secondary" .disabled=${!!sending} @click=${useTip}
          >${billMoneyWords(currentLocale())["use_tip.title"]}</wt-button
        >`
      : nothing
  }${available ? html`<wt-button data-refund-card variant="secondary" .disabled=${!!sending} @click=${refund}>${label("orders.detail.refund_card", { amount })}</wt-button>` : nothing}
  ${
    tip
      ? html`<wt-button
          data-keep-tip
          variant="secondary"
          .loading=${keeping}
          .disabled=${!!sending && !keeping}
          @click=${keep}
          >${label("orders.detail.keep_tip", { amount: formatMoney(tip, currentLocale()) })}</wt-button
        >`
      : nothing
  }`;
}

export function corrections(detail: OrderDetailDto, balance: OrderMoney | null) {
  const original = detail.invoices.find((invoice) => invoice.kind === "invoice");
  const credits = detail.invoices.filter((invoice) => invoice.kind === "corrective");
  if (!original || !credits.length) return nothing;
  const locale = currentLocale();
  const before = original.orderAmount ?? original.total;
  const changes = credits.map((credit) => decimal(credit.orderAmount ?? credit.total));
  const issued = changes.reduce((sum, change) => addDecimal(sum, change), decimal(before));
  const total = detail.row.status === "open" ? decimal(detail.row.total) : issued;
  const difference = subtractDecimal(total, issued);
  const rows = html`<dl class="balance">
    <div>${ui.billTotalPair(t("orders.detail.designation_original"), before, locale)}</div>
    ${changes.map((change, index) => {
      const sign = compareDecimal(change, decimal("0"));
      if (sign === 0) return nothing;
      const key =
        sign > 0
          ? "menus.increase"
          : credits[index]!.givenBack
            ? "copied_bills.diff.refund"
            : "hours.total_difference";
      return html`<div>${ui.billTotalPair(t(key), change, locale)}</div>`;
    })}
    ${compareDecimal(total, issued) === 0 ? nothing : html`<div>${ui.billTotalPair(t(compareDecimal(total, issued) > 0 ? "menus.increase" : "hours.total_difference"), difference, locale)}</div>`}
    ${balance ? nothing : html`<div>${ui.billTotalPair(t("orders.col.total"), total, locale)}</div>`}
  </dl>`;
  return balance ? rows : html`<div class="payments">${rows}</div>`;
}

export function history(balance: OrderMoney) {
  return html`${staffBillBalance(balance, currentLocale())}
    <h3>${t("orders.detail.payments")}</h3>
    <ul>
      ${ui.paymentHistory(balance, currentLocale(), balance.timeZone, {
        payment: (_, __, row) => html`<li>${row}</li>`,
        refund: (_, __, row) => html`<li>${row}</li>`,
        paymentNote: ({ note }) => paymentNoteText(note, currentLocale()),
        refundNote: (refund, keptTipOnly) => {
          const { reason, note, drawer } = refund;
          return refundOutcome(
            refund,
            currentLocale(),
            balance.timeZone,
            [
              refundLookupNote(refund, currentLocale(), balance.timeZone),
              !keptTipOnly &&
              reason &&
              reason !== en["sales.overpaid"] &&
              reason !== es["sales.overpaid"]
                ? `${t("payments.bill.refund_reason")}: ${reason}`
                : "",
              paymentNoteText(note, currentLocale()),
              drawer &&
                fill(billMoneyWords(currentLocale())["give_back.drawer"], { printer: drawer.name }),
            ]
              .filter(Boolean)
              .join("\n"),
          );
        },
      })}
    </ul>`;
}

const money = (value: string) => formatMoney(value, currentLocale());
const PAYMENT_STATES: Record<string, StringKey> = {
  pending: "orders.detail.payment_state_pending",
  received: "orders.detail.payment_state_received",
  failed: "orders.detail.payment_state_failed",
  declined: "orders.detail.payment_state_declined",
};
const REFUND_STATES: Record<string, StringKey> = {
  pending: "orders.detail.refund_state_pending",
  completed: "orders.detail.refund_state_completed",
  failed: "orders.detail.refund_state_failed",
};
const stateLabel = (state: string, names: Record<string, StringKey>) =>
  names[state] === undefined ? state : t(names[state]);

const PAYMENT_METHODS: Record<string, StringKey> = {
  cash: "orders.detail.cash",
  card: "orders.detail.card",
  booking_advance: "orders.detail.booking_payment",
};

function refundLine(paymentMethod: string, refund: OrderRefundDto, timeZone: string) {
  const outcome = refundOutcome(refund, currentLocale(), timeZone);
  const key =
    paymentMethod !== "cash" && refund.method === "cash"
      ? "orders.detail.refund_cash"
      : refund.method === "outside_waitron"
        ? "orders.detail.refund_outside"
        : "orders.detail.refund";
  return html`<div class="order-refund">
    ${label(key, { amount: money(refund.applied) })} ·
    ${label("orders.detail.tip_returned", { amount: money(refund.tip) })} ·
    ${outcome.message ?? stateLabel(refund.state, REFUND_STATES)} ·
    ${!outcome.counted && outcome.note ? outcome.note + " · " : nothing}
    ${outcome.message || outcome.note ? historyAttribution(refund.createdAt, refund.by, currentLocale(), timeZone) + " · " : nothing}
    ${refund.reason}${refund.note ? ` · ${paymentNoteText(refund.note, currentLocale())}` : ""}
    ${outcome.counted && outcome.note ? html`<div>${outcome.note}</div>` : nothing}
  </div>`;
}

export function orderPayments(detail: OrderDetailDto, date: (value: string) => string) {
  // Refunds against this sale appear only on its tenders, even when the bill lists the payments.
  const tenderRows = detail.tenders.map((tender) => {
    if (tender.method === "deferred")
      return html`<li>${t("orders.detail.deferred_payment")} ${money(tender.amount)}</li>`;
    const method = methodName(tender.method as PaymentFigure["method"]);
    if (detail.payments.length)
      return tender.refunds?.map(
        (refund) => html`<li>${method}${refundLine(tender.method, refund, detail.timeZone)}</li>`,
      );
    return html`<li>
      ${method} ${money(tender.amount)} ·
      ${label("orders.detail.tip", { amount: money(tender.tip) })}${tender.refunds?.map((refund) => refundLine(tender.method, refund, detail.timeZone))}
    </li>`;
  });
  return html`<section>
    <h3>${t("orders.detail.payments")}</h3>
    <ul>
      ${detail.payments.map((payment) => html`<li>${t(PAYMENT_METHODS[payment.method] ?? "orders.detail.card")} ${money(payment.applied)} · ${label("orders.detail.tip", { amount: money(payment.tip) })} · ${stateLabel(payment.state, PAYMENT_STATES)} · ${detail.row.saleId ? nothing : t("orders.detail.before_invoice") + " · "}${date(payment.createdAt)}${paymentNote(payment.note, currentLocale())}${payment.refunds.map((refund) => refundLine(payment.method, refund, detail.timeZone))}</li>`)}
      ${tenderRows}
    </ul>
  </section>`;
}
