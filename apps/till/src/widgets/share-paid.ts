import { css, html, nothing, type TemplateResult } from "lit";
import { ref } from "lit/directives/ref.js";
import { compareDecimal, decimal, equalShare, formatMoney } from "@waitron/shared";
import "@waitron/ui/src/components/wt-button.js";
import "./paid-screen.js";
import type { TillPaidScreen } from "./paid-screen.js";
import type { PaymentSlipAction } from "./pay-equipment.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import { payPrinterOf } from "../state/pay-equipment.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { BillBalance } from "../api/payments-api.js";
import { moneyPlus } from "../state/bill-payment.js";
import type { PaidShare, ShareRun } from "../state/share-run.js";
import { guest, holdsOtherPayments, shareList } from "./share-pay.js";

const money = (amount: string): string => formatMoney(decimal(amount), currentLocale());

/** Called once for each Paid screen drawn, so focus moves to it as it replaces what was there. */
const focusOnArrival = (element?: Element) =>
  void (element as TillPaidScreen | undefined)?.focusBack();

export interface SharePaid {
  readonly run: ShareRun;
  readonly balance: BillBalance;
  readonly billName: string;
  /** The place Pay was opened from, which the top bar's back and Back to it name. */
  readonly place: string;
  readonly slip: PaymentSlipAction | null;
  /** The device's equipment, whose receipt printer an own receipt is queued on. */
  readonly equipment: DeviceEquipment | null;
  readonly fullInvoice: boolean;
  /** The change to give from the answer, for cash. */
  readonly change: string | null;
  /** In the tick and amount's place: a card still at the reader. */
  readonly result: TemplateResult | typeof nothing;
  /** Above the list: warnings and notices that stay whatever the screen. */
  readonly notices: TemplateResult;
  /** The bill's payments, shown only while the bill holds one that is not the split's. */
  readonly payments: TemplateResult | typeof nothing;
  /** A refusal other than the slip's (which the screen's link shows itself), as a
   * `slot="message"` element. */
  readonly refusal: TemplateResult | typeof nothing;
  readonly next: () => void;
  readonly changeCount: () => void;
  readonly close: () => void;
}

/** Only what the till knows: the server issues an own receipt once the card is received, and
 * queues it on the device's receipt printer only if that printer is switched on. Before the
 * device's equipment is read the till cannot tell, so it says nothing. */
function receiptLine(share: PaidShare, paid: SharePaid): string {
  if (share.ownReceipt !== true)
    return t(paid.fullInvoice ? "paid.invoice_at_end" : "paid.receipt_at_end");
  if (paid.equipment === null) return "";
  const printer = payPrinterOf(paid.equipment);
  if (printer.kind !== "ready") return t("paid.own_receipt_no_printer");
  return share.state === "card"
    ? t("paid.own_receipt_after_card")
    : fill(t("paid.own_receipt_sent"), { printer: printer.name });
}

/** The Paid screen after one guest of Split equally has paid, while guests are left to pay. */
export function sharePaidScreen(paid: SharePaid): TemplateResult {
  const { run, balance } = paid;
  const last = run.paid.at(-1)!;
  const nextShare = equalShare(decimal(balance.outstanding), run.left);
  return html`<till-paid-screen
    ${ref(focusOnArrival)}
    .backLabel=${paid.place}
    .heading=${t("paid.title")}
    .subtitle=${fill(t("split_equally.subtitle_left"), {
      bill: paid.billName,
      amount: money(balance.outstanding),
    })}
    .label=${fill(t("split_equally.guest_paid"), { guest: guest(run.paidCount) })}
    .sentence=${fill(t(last.method === "card" ? "paid.by_card" : "paid.in_cash"), {
      amount: money(moneyPlus(last.amount, last.tip)),
    })}
    .receiptLine=${receiptLine(last, paid)}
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
    @paid-next=${paid.next}
    @paid-back=${paid.close}
  >
    ${paid.result === nothing ? nothing : html`<div slot="result">${paid.result}</div>`}
    <div class="share-paid">
      ${paid.notices}
      ${shareList(run, run.left, nextShare, balance.outstanding, "split_equally.next")}
      <wt-button variant="ghost" data-paid-change-count @click=${paid.changeCount}
        >${t("split_equally.change_count")}</wt-button
      >
      ${holdsOtherPayments(balance, run) ? paid.payments : nothing}
    </div>
    ${paid.refusal}
  </till-paid-screen>`;
}

export const sharePaidStyles = css`
  .share-paid {
    display: grid;
  }

  .share-paid [data-paid-change-count] {
    justify-self: center;
  }

  .share-paid-message {
    margin: 0;
    color: var(--wt-color-danger);
    text-align: center;
  }
`;
