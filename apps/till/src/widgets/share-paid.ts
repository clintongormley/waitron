import { css, html, nothing, type TemplateResult } from "lit";
import { formMessage, formMessageStyles } from "@waitron/ui";
import { ref } from "lit/directives/ref.js";
import { compareDecimal, decimal, equalShare, formatMoney } from "@waitron/shared";
import "@waitron/ui/src/components/wt-button.js";
import "./paid-screen.js";
import type { TillPaidScreen } from "./paid-screen.js";
import type { PaymentSlipAction } from "./pay-equipment.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { BillBalance } from "../api/payments-api.js";
import { moneyPlus } from "../state/bill-payment.js";
import type { PaidShare, ShareRun } from "../state/share-run.js";
import { guest, holdsOtherPayments, shareList } from "./share-pay.js";
import { recoveryLink } from "./recovery-refusal.js";
import type { PayRefusal } from "./pay-refusal.js";

const money = (amount: string): string => formatMoney(decimal(amount), currentLocale());

/** Called once for each Paid screen drawn, so focus moves to it as it replaces what was there. */
export const focusOnArrival = (element?: Element) =>
  void (element as TillPaidScreen | undefined)?.focusBack({ preserveFocus: true });

export interface PaidContinuation {
  readonly balance: BillBalance;
  readonly billName: string;
  readonly place: string;
  readonly back?: () => void;
  readonly slip: PaymentSlipAction | null;
  /** Whether the bill is set for a full invoice now: a payment without its own receipt goes on it. */
  readonly fullInvoice: boolean;
  /** Above the list: warnings and notices that stay whatever the screen. */
  readonly notices: TemplateResult;
  /** A refusal other than the slip's, which the screen's link shows itself. */
  readonly refusal: TemplateResult | typeof nothing;
  readonly next: () => void;
  readonly close: () => void;
}

export interface SharePaid extends PaidContinuation {
  readonly run: ShareRun;
  /** The change to give from the answer, for cash. */
  readonly change: string | null;
  /** A card still at the reader: in the tick and sentence's place, and the screen is titled Split equally. */
  readonly result: TemplateResult | typeof nothing;
  /** The bill's payments, shown only while the bill holds one that is not the split's. */
  readonly payments: TemplateResult | typeof nothing;
  readonly changeCount: () => void;
}

export function paidFeedback(
  slip: PaymentSlipAction | undefined,
  refusal: PayRefusal | null,
  bottomMessage: () => string,
): Pick<PaidContinuation, "slip" | "refusal"> {
  // The slip link itself shows a print failure.
  if (slip !== undefined && refusal?.code === "payment_slip.capture_failed")
    return { slip: { ...slip, state: slip.state ?? "failed" }, refusal: nothing };
  const message = bottomMessage();
  return {
    slip: slip ?? null,
    refusal: message === "" ? nothing : html`${message} ${recoveryLink(refusal)}`,
  };
}

/** Only what the till knows: the server issues an own receipt once the card is received, and
 * queues it on the device's receipt printer only if that printer is switched on then. If the
 * device's equipment was not read when the payment was received, it says nothing. On a bill set
 * for a full invoice, the own invoice goes the bill's invoice's way, which is that printer when it
 * names none or names it; another printer it names may be switched off, so the line says only
 * where it goes. A payment without its own receipt goes on the bill's final document, so that line
 * follows `billFullInvoice`, the bill's choice now, not the one kept with the payment. */
export function receiptLine(
  share: Pick<PaidShare, "ownReceipt" | "printer" | "state" | "invoice">,
  billFullInvoice: boolean,
): string {
  if (share.ownReceipt !== true)
    return t(billFullInvoice ? "paid.invoice_at_end" : "paid.receipt_at_end");
  const delivery = share.invoice?.delivery ?? null;
  const printer = share.printer;
  const onDevicePrinter =
    delivery?.by === "print" &&
    (printer?.kind === "ready" || printer?.kind === "switched_off") &&
    delivery.printerId === printer.id;
  if (delivery !== null && !onDevicePrinter) {
    if (share.state === "card") return t("paid.own_invoice_after_card");
    if (delivery.by === "email")
      return fill(t("paid.own_invoice_emailed"), { address: delivery.address });
    return delivery.printer === null
      ? t("paid.own_invoice_a4")
      : fill(t("paid.own_invoice_goes_to"), { printer: delivery.printer });
  }
  if (printer === undefined) return "";
  const own = share.invoice !== undefined ? "paid.own_invoice" : "paid.own_receipt";
  if (printer.kind === "switched_off")
    return fill(t(`${own}_printer_off`), { printer: printer.name });
  if (printer.kind !== "ready") return t(`${own}_no_printer`);
  return share.state === "card"
    ? t(`${own}_after_card`)
    : fill(t(`${own}_sent`), { printer: printer.name });
}

/** The screen after one guest of Split equally pays, or leaves a card at the reader, while guests are left to pay. */
export function sharePaidScreen(paid: SharePaid): TemplateResult {
  const { run, balance } = paid;
  const last = run.paid.at(-1)!;
  const nextShare = equalShare(decimal(balance.outstanding), run.left);
  const atReader = paid.result !== nothing;
  return html`<till-paid-screen
    ${ref(focusOnArrival)}
    .backLabel=${paid.back ? t("action.pay") : paid.place}
    .back=${paid.back}
    .heading=${t(atReader ? "bill_pay.way_share" : "paid.title")}
    .subtitle=${fill(t("split_equally.subtitle_left"), {
      bill: paid.billName,
      amount: money(balance.outstanding),
    })}
    .label=${fill(t(atReader ? "split_equally.guest_at_reader" : "split_equally.guest_paid"), {
      guest: guest(run.paidCount),
    })}
    .sentence=${fill(t(last.method === "card" ? "paid.by_card" : "paid.in_cash"), {
      amount: money(moneyPlus(last.amount, last.tip)),
    })}
    .receiptLine=${receiptLine(last, paid.fullInvoice)}
    .extraLine=${
      paid.change === null || compareDecimal(decimal(paid.change), decimal("0")) <= 0
        ? null
        : fill(t("paid.change"), { amount: money(paid.change) })
    }
    .next=${fill(t("split_equally.next_guest"), {
      guest: guest(run.paidCount + 1),
      amount: money(nextShare),
    })}
    .backToTable=${fill(t("paid.back_to"), { place: paid.place })}
    .slip=${paid.slip}
    @paid-next=${(event: Event) => {
      event.stopPropagation();
      paid.next();
    }}
    @paid-back=${(event: Event) => {
      event.stopPropagation();
      paid.close();
    }}
  >
    ${atReader ? html`<div slot="result">${paid.result}</div>` : nothing}
    <div class="share-paid">
      <div class="share-paid-notices">${paid.notices}</div>
      ${shareList(run, run.left, nextShare, balance.outstanding, "split_equally.next")}
      <wt-button variant="ghost" data-paid-change-count @click=${paid.changeCount}
        >${t("split_equally.change_count")}</wt-button
      >
      ${holdsOtherPayments(balance, run) ? paid.payments : nothing}
    </div>
    ${paid.refusal === nothing ? nothing : html`<div slot="message">${formMessage(paid.refusal)}</div>`}
  </till-paid-screen>`;
}

export const sharePaidStyles = [
  formMessageStyles,
  css`
    .share-paid {
      display: grid;
    }

    .share-paid-notices:has(> *) {
      display: grid;
      gap: var(--wt-space-2);
      margin-block-end: var(--wt-space-3);
    }

    .share-paid-notices > * {
      margin-inline: var(--wt-space-3);
    }

    .share-paid [data-paid-change-count] {
      justify-self: center;
      --wt-action-text: var(--wt-color-primary-text);
    }
  `,
];
