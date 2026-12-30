import { formatMoney } from "@waitron/shared";
import type { TemplateResult } from "lit";
import type { BillUnsent } from "../api/payments-api.js";
import { billUnsentText } from "../state/bill-unsent.js";
import { clockReadingOf, clockUnusableText, currentLocale, refusedOnBill, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { isTakePaymentRefusal } from "../state/bill-payment.js";
import { recoveryRefusalOf, recoveryRefusalText } from "./recovery-refusal.js";
import type { CounterError } from "../state/counter-error.js";
import type { ListedDiscount } from "../state/discount-check-words.js";

export interface PayRefusal {
  balanceRead?: true;
  unreachable?: boolean;
  code: string;
  onlineSubmissionId?: string;
  recoveryUrl?: string;
  text?: string;
  unsent?: BillUnsent;
  /** The bill the refusal names. */
  workingOrderId?: string;
  /** The label of the bill it names, or of an `unsent` one, when that is not the bill being paid. */
  billLabel?: string;
  field?: string;
  chargeable?: string;
  permission?: string;
  /** A `device.forbidden_action`'s action: `pay` is the reader's. */
  action?: string;
  /** A `clock.unusable`'s reading of the box's clock. */
  clockAt?: string;
  offsetMinutes?: number;
  /** A `sale.charged_not_recorded`'s cause. */
  reason?: string;
  /** The ticket a payment on account was issued on, which gives it back. */
  invoiceNumber?: string;
  /** An `advance.taken_off_final_invoice`'s: the bill is not fully paid. */
  finalNotFullyPaid?: true;
  /** An `advance.taken_off_final_invoice`'s: the bill is a table's and is not fully paid. */
  reopenBill?: true;
  /** An `invoice_correction.own_money_left`'s or `advance_money_left`'s: what the payments the
   * refund waits for still hold. */
  money?: string;
  /** A `bill.below_advances`'s: what the bill's payments on account came to. */
  advances?: string;
  /** An `advance.exceeds_bill`'s: what the bill's meal comes to. */
  mealTotal?: string;
  /** The dish a `set_menu.*` refusal names. */
  dishName?: string;
  /** The payment refused was a card already charged on a terminal the box does not talk to. */
  manualCard?: true;
  /** The amount Pay showed when it sent the refused card, the box having answered that the bill
   * owes another: once Pay shows another amount, the refusal says the bill changed. */
  owedWas?: string;
  /** The box answered Check again without settling this payment. */
  checkedAgain?: true;
  /** Only the card reader's payment was refused: Cash takes the same payment. */
  cashTakes?: true;
  /** An `adjustment.no_longer_applies`'s discounts, which the Check the discount sheet asks about. */
  discounts?: ListedDiscount[];
}

/** A till refusal as Pay shows it: `text` is its banner's words, and a recovery page it names is
 * kept for Pay's own words and link. */
export function payRefusalOf(error: CounterError, text: string | TemplateResult): PayRefusal {
  const { code, manualCard } =
    typeof error === "string" ? { code: error } : "code" in error ? error : { code: "sale.error" };
  return {
    code,
    text: typeof text === "string" ? text : t("sale.error"),
    ...recoveryRefusalOf(error),
    ...(manualCard === undefined ? {} : { manualCard }),
  };
}

function chargeableText(amount: string): string {
  return t("bill_pay.chargeable").replace("{amount}", () => formatMoney(amount, currentLocale()));
}

interface RefusalWording {
  checkTime?: boolean;
  billPayment?: boolean;
  /** The amount Pay shows. */
  owed?: string;
}

/** The bill changed once another machine had charged the card for what it owed: that charge's
 * operation number is never recorded against the new amount. */
export const chargedOldAmount = (refusal: PayRefusal | null): boolean =>
  refusal?.code === "bill.allocation_changed" && refusal.manualCard === true;

export const cardNotTaken = (refusal: PayRefusal | null): boolean =>
  refusal?.code === "declined" || refusal?.code === "payment_failed";

/** The refused card was for another amount than Pay shows as `owed`. */
export const owedChanged = (refusal: PayRefusal | null, owed: string): boolean =>
  refusal?.owedWas !== undefined && refusal.owedWas !== owed;

export function refusalText(refusal: PayRefusal, wording: RefusalWording = {}): string {
  const reason = causeText(refusal, wording);
  const cause =
    refusal.manualCard && refusal.code === "fiscal.taxpayer_domicile_missing"
      ? `${reason} ${t("recovery.manual_card")}`
      : reason;
  const said = refusal.unsent === undefined ? refusedOnBill(refusal.billLabel, cause) : cause;
  return wording.owed !== undefined && owedChanged(refusal, wording.owed)
    ? `${said} ${codeMessage("bill.allocation_changed")}`
    : said;
}

function causeText(
  refusal: PayRefusal,
  { checkTime = false, billPayment = false }: RefusalWording,
): string {
  const recovery = recoveryRefusalText(refusal);
  if (recovery !== null) return recovery;
  if (refusal.text !== undefined) return refusal.text;
  if (refusal.unsent !== undefined) return billUnsentText(refusal.billLabel, refusal.manualCard);
  if (isTakePaymentRefusal(refusal)) return t("take_payment.not_permitted");
  switch (refusal.code) {
    case "network":
      return t("bill_pay.unconfirmed");
    case "sending":
      return t("bill_pay.sending");
    case "not_received":
      return t("bill_pay.not_received");
    case "not_checked":
      return t("bill_pay.not_checked");
    case "payment_failed":
      return t("bill_pay.payment_failed");
    case "online_unanswered":
      return t("deferred_close.unanswered");
    case "online_failed":
      return t("bill_pay.online_failed");
    case "unread":
    case "zero_close.unread":
      return t("bill_pay.read_failed");
    case "declined":
      return t("bill_pay.card_declined");
    case "card_network":
      return t("bill_pay.card_unreachable");
    case "card_timeout":
      return `${t("card.no_answer")}. ${t("card.pending_check")}`;
    case "sale.unconfirmed":
    case "sale.refused":
    case "bill.pay_with_bill_payments":
      return t(refusal.code);
    case "storage.disk_full":
      return t(refusal.manualCard ? "sale.disk_full_manual_card" : "sale.disk_full");
    case "handover.stepping_down":
    case "fiscal.chain_handed_over":
      if (refusal.manualCard) return t("sale.chain_handed_over_manual_card");
      break;
    case "invoice.choice_changed":
      if (refusal.manualCard) return t("sale.invoice_changed_manual_card");
      break;
    case "bill.allocation_changed":
      if (refusal.manualCard) return t("tender.owed_changed_manual_card");
      break;
  }
  if (refusal.code === "clock.unusable") {
    const reading = clockReadingOf(refusal);
    if (reading !== undefined)
      return clockUnusableText(reading.clockAt, reading.offsetMinutes, checkTime);
  }
  if (refusal.code === "clock.unconfirmed") return t("sale.clock_unconfirmed");
  if (refusal.code === "sale.charged_not_recorded" && refusal.reason === "clock_unconfirmed")
    return t(billPayment ? "bill_pay.charged_clock_unconfirmed" : "sale.charged_clock_unconfirmed");
  if (refusal.code === "sale.charged_not_recorded" && refusal.reason === "disk_full")
    return t("sale.charged_disk_full");
  if (refusal.code === "sale.charged_not_recorded" && refusal.reason === "clock_unusable")
    return t(billPayment ? "bill_pay.charged_clock_unusable" : "sale.charged_clock_unusable");
  if (refusal.code === "sale.charged_not_recorded" && billPayment)
    return t("bill_pay.charged_not_recorded");
  if (refusal.code === "device.forbidden_action" && refusal.action === "pay")
    return t("card_reader.not_set_up");
  if (refusal.code === "bill.tip_not_allowed" && refusal.chargeable !== undefined)
    return chargeableText(refusal.chargeable);
  return codeMessage(refusal.code, undefined, refusal);
}
