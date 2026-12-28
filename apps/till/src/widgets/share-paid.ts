import { bottomMessage } from "@waitron/ui";
import { css, html, nothing, type TemplateResult } from "lit";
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
import { guest, shareList } from "./share-pay.js";
import { recoveryLink } from "./recovery-refusal.js";
import type { PayRefusal } from "./pay-refusal.js";

const money = (amount: string): string => formatMoney(decimal(amount), currentLocale());

/** Called once for each Paid screen drawn, so focus moves to it as it replaces what was there. */
export const focusOnArrival = (element?: Element) =>
  void (element as TillPaidScreen | undefined)?.focusBack({ preserveFocus: true });

export interface PaidContinuation {
  readonly emailLine?: string;
  readonly balance: BillBalance;
  readonly billName: string;
  readonly place: string;
  readonly back?: () => void;
  readonly slip: PaymentSlipAction | null;
  /** Whether the bill is set for a full invoice now: a payment without its own receipt goes on it. */
  readonly fullInvoice: boolean;
  /** Above the list: warnings and notices that stay whatever the screen. */
  readonly notices: TemplateResult;
  readonly warnings?: TemplateResult;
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
  readonly payments: TemplateResult | typeof nothing;
  readonly changeCount: () => void;
}

export function paidFeedback(
  slip: PaymentSlipAction | undefined,
  refusal: PayRefusal | null,
  error: string,
  email?: { line: string; refused: boolean },
): Pick<PaidContinuation, "slip" | "refusal" | "emailLine"> {
  const message = bottomMessage(error, email?.refused ? email.line : null);
  return {
    emailLine: email?.refused ? "" : email?.line,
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
  const pendingRow = last.state === "card" && paid.result === nothing;
  const atReader = pendingRow || paid.result !== nothing;
  return html`<till-paid-screen
    data-share-paid
    ${ref(focusOnArrival)}
    .backLabel=${paid.back ? t("action.pay") : paid.place}
    .back=${paid.back}
    .heading=${t(atReader ? "bill_pay.way_share" : "paid.title")}
    .subtitle=${fill(t("split_equally.subtitle_left"), {
      bill: paid.billName,
      amount: money(balance.outstanding),
    })}
    .label=${
      pendingRow
        ? guest(run.paidCount)
        : fill(t(atReader ? "split_equally.guest_at_reader" : "split_equally.guest_paid"), {
            guest: guest(run.paidCount),
          })
    }
    .sentence=${fill(t(last.method === "card" ? "paid.by_card" : "paid.in_cash"), {
      amount: money(moneyPlus(last.amount, last.tip)),
    })}
    .receiptLine=${paid.emailLine ?? receiptLine(last, paid.fullInvoice)}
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
    .refusal=${paid.refusal}
    @paid-next=${(event: Event) => {
      event.stopPropagation();
      paid.next();
    }}
    @paid-back=${(event: Event) => {
      event.stopPropagation();
      paid.close();
    }}
  >
    ${paid.warnings}
    ${atReader ? html`<div slot="result">${pendingRow ? paid.payments : paid.result}</div>` : nothing}
    <div class="share-paid">
      <div class="share-paid-notices">${paid.notices}</div>
      ${shareList(run, run.left, nextShare, balance.outstanding, undefined, "split_equally.next")}
      <wt-button variant="link" data-paid-change-count @click=${paid.changeCount}
        >${t("split_equally.change_count")}</wt-button
      >
      ${pendingRow ? nothing : paid.payments}
    </div>
  </till-paid-screen>`;
}

export const sharePaidStyles = [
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
    }
  `,
];
