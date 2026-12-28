import { html, type TemplateResult } from "lit";
import {
  compareDecimal,
  decimal,
  equalShare,
  formatMoney,
  subtractDecimal,
  sumDecimals,
  type Decimal,
} from "@waitron/shared";
import type { ShareListShare } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-share-list.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { BillBalance } from "../api/payments-api.js";
import { moneyPlus, refundableOf, typedMoney } from "../state/bill-payment.js";
import type { PaidShare, ShareRun } from "../state/share-run.js";
import type { PayWay } from "./bill-pay-confirmation.js";

const money = (amount: string): string => formatMoney(decimal(amount), currentLocale());

/** "Guest 3": `n` counts from 1. */
export const guest = (n: number): string => fill(t("split_equally.guest"), { n: String(n) });

/** "Guest 2 of 3": the guests the record has paid come first. */
export function shareTitle(run: ShareRun, stillToPay: number): string {
  return fill(t("split_equally.guest_of"), {
    n: String(run.paidCount + 1),
    m: String(run.paidCount + stillToPay),
  });
}

/** A paid guest's "card · tip €2.44"; a card still at the reader says so instead. */
function paidDetail(share: PaidShare): string {
  if (share.state === "card") return t("split_equally.card");
  const tipped = compareDecimal(decimal(share.tip), decimal("0")) > 0;
  const key = `split_equally.paid_${share.method}${tipped ? "_tip" : ""}` as const;
  return fill(t(key), { tip: money(share.tip) });
}

/** A split's guests in order: the record's, the one paying `current` when there is one (or, with
 * `detail` "next", paying next), then each guest still to pay with their share. */
export function shareRows(
  paid: readonly PaidShare[],
  current: string | null,
  due: readonly string[],
  detail: "split_equally.paying" | "split_equally.next" = "split_equally.paying",
): ShareListShare[] {
  const next = paid.length + (current === null ? 0 : 1);
  return [
    ...paid.map((share, index) => ({
      name: guest(index + 1),
      detail: paidDetail(share),
      amount: money(share.amount),
      state: share.state === "card" ? ("pending" as const) : ("paid" as const),
    })),
    ...(current === null
      ? []
      : [
          {
            name: guest(paid.length + 1),
            detail: t(detail),
            amount: money(current),
            state: "current" as const,
          },
        ]),
    ...due.map((share, index) => ({
      name: guest(next + 1 + index),
      detail: t("split_equally.due"),
      amount: money(share),
      state: "due" as const,
    })),
  ];
}

/** What the server charges each of `n` guests paying in turn: an equal share of what the guests
 * before them left, which is nothing once the cents run out. */
function sharesInTurn(left: Decimal, n: number): Decimal[] {
  const shares: Decimal[] = [];
  let remaining = left;
  for (let guests = n; guests >= 1; guests -= 1) {
    const share = equalShare(remaining, guests);
    shares.push(share);
    remaining = subtractDecimal(remaining, share);
  }
  return shares;
}

export const PEOPLE = /^[1-9]\d{0,2}$/;

/** What Pay asks for on `way` before the box has priced it, null while that is not known.
 * `people` is the number still to pay, as typed. */
export function unpricedAmount(
  way: PayWay,
  balance: BillBalance | null,
  typed: string,
  people: string,
): Decimal | null {
  if (way === "contribution") return typedMoney(typed);
  if (way === "items" || balance === null) return null;
  const available = decimal(balance.outstanding);
  const guests = people.trim();
  return way === "share" && PEOPLE.test(guests) ? equalShare(available, Number(guests)) : available;
}

/** The tip under the paying guest's share, `busy` while it cannot be changed. */
export interface ShareTip {
  amount: string;
  busy: boolean;
  change: () => void;
}

const tipRow = ({ amount, busy, change }: ShareTip): TemplateResult =>
  html`<div slot="current" class="share-tip" data-share-tip>
    <span>${t("bill_pay.tip")}</span>
    <span class="share-tip-amount">${money(amount)}</span>
    <wt-button
      variant="ghost"
      data-share-tip-change
      aria-label=${t("bill_pay.change_tip")}
      .disabled=${busy}
      @click=${change}
      >${t("invoice.pay_change")}</wt-button
    >
  </div>`;

/** Every guest of the split: the record's guests, this one with `paying` and any `tip` under it,
 * then the rest's shares of what is left. */
export function shareList(
  run: ShareRun,
  stillToPay: number,
  paying: string,
  outstanding: string,
  tip?: ShareTip,
  detail?: "split_equally.next",
): TemplateResult {
  const rest = sharesInTurn(decimal(outstanding), stillToPay).slice(1);
  return html`<wt-share-list
    .label=${t("split_equally.shares")}
    .shares=${shareRows(run.paid, paying, rest, detail)}
    >${tip && tipRow(tip)}</wt-share-list
  >`;
}

/** Whether the bill holds money the record's guests did not pay, such as a payment taken on
 * another device: its payments holding money are not exactly the record's, by id and amount, or
 * the record does not know which payment a guest's was. */
export function holdsOtherPayments(balance: BillBalance | null, run: ShareRun): boolean {
  if (balance === null) return false;
  const paid = run.paid;
  const own = new Map(paid.map((share) => [share.paymentId, share.amount]));
  const holding = balance.payments.flatMap((payment) => {
    const left = refundableOf(payment).applied;
    return (payment.state === "received" || payment.state === "pending") &&
      compareDecimal(decimal(left), decimal("0")) > 0
      ? [{ id: payment.id, left }]
      : [];
  });
  const held = moneyPlus(balance.received, balance.reserved);
  return (
    holding.length !== paid.length ||
    holding.some(({ id, left }) => {
      const amount = own.get(id);
      return amount === undefined || compareDecimal(decimal(left), decimal(amount)) !== 0;
    }) ||
    compareDecimal(held, sumDecimals(paid.map((share) => decimal(share.amount)))) !== 0
  );
}

/** Whether a payment the record counts as a guest's has given back part of its share, as a refund
 * on another device does, so the record's count no longer holds. */
export function shareGivenBack(balance: BillBalance | null, run: ShareRun): boolean {
  if (balance === null) return false;
  return run.paid.some((share) => {
    const payment = balance.payments.find(({ id }) => id === share.paymentId);
    return (
      payment?.state === "received" &&
      compareDecimal(decimal(refundableOf(payment).applied), decimal(share.amount)) < 0
    );
  });
}
