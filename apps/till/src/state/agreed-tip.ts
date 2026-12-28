import {
  addDecimal,
  agreedTipLeft,
  agreedTipShare,
  compareDecimal,
  decimal,
  shareByWeight,
  subtractDecimal,
  sumDecimals,
  type Decimal,
} from "@waitron/shared";
import type { BillPaymentView, GuestSplit } from "../api/payments-api.js";
import { refundableOf } from "./bill-payment.js";
import { chosenGuestTip } from "./guest-tip.js";

/** What the guest chose on the whole bill, to be shared out when the waiter then splits it.
 * `before` holds the ids of the payments on the bill at that moment, whose tips are no part of it. */
export type AgreedTip =
  { kind: "percent"; percent: number } | { kind: "total"; tip: string; before: readonly string[] };

const ZERO = decimal("0.00");

/** The tip a guest's share opens with already chosen. */
export type GuestTipPart = { percent: number } | { tip: string };

const live = ({ state }: BillPaymentView) => state === "received" || state === "pending";

/** The tips of `payments`: received or being taken, less what has been given back. */
function tipsOn(payments: readonly BillPaymentView[]): Decimal {
  return sumDecimals(payments.filter(live).map((payment) => decimal(refundableOf(payment).tip)));
}

/** An agreed percentage, unless it comes to no tip on `amount`; kept while `amount` is unknown. */
function percentPart(percent: number, amount: string | null): GuestTipPart | null {
  return amount !== null && chosenGuestTip(amount, percent) === null ? null : { percent };
}

/** The next guest's part of the tip chosen on the phones, whose share is `amount`, null where there
 * is none. */
export function splitTip({ tip, tips }: GuestSplit, amount: string | null): GuestTipPart | null {
  if (tip === null) return null;
  if ("percent" in tip) return percentPart(tip.percent, amount);
  return compareDecimal(decimal(tips[0]!), ZERO) === 0 ? null : { tip: tips[0]! };
}

/** One guest's part of the agreed tip, null where there is none. A typed total's is an equal share
 * of what the tips of the bill's payments since, and `itemsTips` (see `agreedItemsTip`), have left of
 * it, never above their own equal part (see `agreedTipShare`); `guestsLeft` counts this guest. */
export function agreedShareTip(
  agreed: AgreedTip | null,
  on: {
    share: string | null;
    payments: readonly BillPaymentView[];
    guestsLeft: number;
    itemsTips: string;
  },
): GuestTipPart | null {
  if (agreed === null) return null;
  if (agreed.kind === "percent") return percentPart(agreed.percent, on.share);
  const paid = paidOf(agreed, on.payments, decimal(on.itemsTips));
  const shares = sharesPaid(agreed, on.payments);
  const tip = agreedTipShare(decimal(agreed.tip), paid, on.guestsLeft, shares);
  return tip === null ? null : { tip };
}

type AgreedTotal = Extract<AgreedTip, { kind: "total" }>;

const paidSince = ({ before }: AgreedTotal, payments: readonly BillPaymentView[]) =>
  payments.filter((payment) => live(payment) && !before.includes(payment.id));

const paysBill = (payment: BillPaymentView) =>
  compareDecimal(decimal(refundableOf(payment).applied), ZERO) > 0;

/** Guests who have paid an equal share since; one given back whole is to pay again. */
const sharesPaid = (agreed: AgreedTotal, payments: readonly BillPaymentView[]): number =>
  paidSince(agreed, payments).filter((paid) => paid.kind === "share" && paysBill(paid)).length;

/** Whether somebody has paid by phone since a typed total was agreed. The till cannot tell how many
 * guests such a payment covers, so what it works out as the next guest's part may be too much. */
export function paidByPhoneSince(
  agreed: AgreedTip | null,
  payments: readonly BillPaymentView[],
): boolean {
  if (agreed?.kind !== "total") return false;
  return paidSince(agreed, payments).some((paid) => paid.entry === "online" && paysBill(paid));
}

/** The tips of the bill's payments since a typed total was agreed, and `elsewhere`. */
function paidOf(
  agreed: AgreedTotal,
  payments: readonly BillPaymentView[],
  elsewhere: Decimal,
): Decimal {
  return addDecimal(tipsOn(paidSince(agreed, payments)), elsewhere);
}

/** The part of the agreed tip on the dishes one guest pays for, priced `dishes`, null where there is
 * none. A typed total's is what is unpaid of it in proportion to the bill's price still to pay,
 * `outstanding`. Dishes paid for leave with their tip on a bill of their own, so this bill's
 * `payments` never show it: `itemsTips` is the sum of those tips since the agreement. */
export function agreedItemsTip(
  agreed: AgreedTip | null,
  on: {
    dishes: string | null;
    outstanding: string | null;
    payments: readonly BillPaymentView[];
    itemsTips: string;
  },
): GuestTipPart | null {
  if (agreed === null) return null;
  if (agreed.kind === "percent") return percentPart(agreed.percent, on.dishes);
  if (on.dishes === null || on.outstanding === null) return null;
  const paid = paidOf(agreed, on.payments, decimal(on.itemsTips));
  const unpaid = agreedTipLeft(decimal(agreed.tip), paid);
  if (unpaid === null) return null;
  const dishes = decimal(on.dishes);
  if (compareDecimal(dishes, ZERO) <= 0) return null;
  const rest = subtractDecimal(decimal(on.outstanding), dishes);
  const [tip] = shareByWeight(unpaid, [dishes, compareDecimal(rest, ZERO) < 0 ? ZERO : rest]);
  return compareDecimal(tip!, ZERO) === 0 ? null : { tip: tip! };
}

interface TakenPayment {
  payment: BillPaymentView;
  paidOn?: string;
  sourceBalance?: { workingOrderId: string };
}

/** The tip the table agreed on the bill Pay last showed and the language its guests last picked on
 * it, which outlast Pay closing, and the payments for dishes taken from that bill since: they leave
 * on bills of their own, so their tips never show on its payments. Pay may show one of those
 * bills, as where the box kept dishes whose card charged nothing on theirs, without the agreement
 * going. */
export class TableTip {
  #language: string | null = null;
  #billId: string | null = null;
  #agreed: AgreedTip | null = null;
  #items = new Map<string, BillPaymentView>();
  #dishesBills = new Set<string>();
  #shown: string | null = null;

  /** What was agreed on bill `billId`, null on any other. */
  on(billId: string | undefined): AgreedTip | null {
    return billId === this.#billId ? this.#agreed : null;
  }

  /** Pay shows bill `billId`: nothing agreed or picked on another is kept, unless `billId` is one
   * that dishes paid for under the agreement were put on. */
  showing(billId: string): void {
    this.#shown = billId;
    if (billId === this.#billId || this.#dishesBills.has(billId)) return;
    this.#start(billId, null);
    this.#language = null;
  }

  /** The language last picked on a guest's screen of that bill, null for none. */
  get language(): string | null {
    return this.#language;
  }

  /** A guest picked `language` on the bill Pay shows; null leaves the one picked before. */
  picked(language: string | null): void {
    this.#language = language ?? this.#language;
  }

  /** The guest agreed `agreed`, or nothing, on the bill Pay shows; on a bill of dishes paid for
   * under the agreement, that leaves the agreement as it was. */
  agree(agreed: AgreedTip | null): void {
    if (this.#shown === null || !this.#dishesBills.has(this.#shown))
      this.#start(this.#billId, agreed);
  }

  /** A printed bill was reopened as `billId` to be paid in parts under `agreed`; only the
   * agreement this holds keeps the dishes paid for under it. */
  reopened(billId: string, agreed: AgreedTip | null): void {
    if (agreed === this.#agreed) this.#billId = billId;
    else this.#start(billId, agreed);
  }

  /** Dishes of bill `from` were paid for by `payment` on bill `on`, and the box left the rest of
   * the bill on `rest`, which is another where it reopened a printed one. Where `from` is the bill
   * this holds, `rest` takes its place, whether or not a tip was agreed on it. */
  itemsPaid(from: string, payment: BillPaymentView, rest: string, on?: string): void {
    if (from === this.#billId) this.#billId = rest;
    else if (!this.#dishesBills.has(from)) return;
    if (this.#agreed === null) return;
    this.#items.set(payment.id, payment);
    if (on !== undefined) this.#dishesBills.add(on);
  }

  /** `payment`, for anything but dishes, was taken on bill `billId`. */
  paid(billId: string, payment: BillPaymentView): void {
    if (this.#agreed !== null && this.#dishesBills.has(billId))
      this.#items.set(payment.id, payment);
  }

  /** `taken.payment` was taken on bill `billId`: for dishes, where `items`, as `itemsPaid` says,
   * with the rest left on `billId` unless `taken` names another; otherwise as `paid` says. */
  taken(billId: string, items: boolean, taken: TakenPayment): void {
    if (!items) return this.paid(billId, taken.payment);
    const rest = taken.sourceBalance?.workingOrderId ?? billId;
    this.itemsPaid(billId, taken.payment, rest, taken.paidOn);
  }

  /** The box shows `payments` so, on whichever bill it read them. */
  seen(payments: readonly BillPaymentView[]): void {
    for (const payment of payments)
      if (this.#items.has(payment.id)) this.#items.set(payment.id, payment);
  }

  /** The tips of those dishes' payments. */
  get itemsTips(): Decimal {
    return tipsOn([...this.#items.values()]);
  }

  #start(billId: string | null, agreed: AgreedTip | null): void {
    this.#billId = billId;
    this.#agreed = agreed;
    this.#items.clear();
    this.#dishesBills.clear();
  }
}
