import { html, nothing } from "lit";
import {
  calendarDateKey,
  formatBusinessDate,
  formatMoney,
  decimal,
  isZeroDecimal,
} from "@waitron/shared";
import type { TransactionRow } from "../api/find-bill-types.js";
import type { BillBalance } from "../api/payments-api.js";
import { clockTime, currentLocale, fill, t } from "../i18n/t.js";
import { moneyPlus } from "../state/bill-payment.js";
import { billNumberLabel } from "../state/bill-state.js";
import type { FailedReadView } from "../state/first-read.js";
import { PAYMENT_METHODS } from "../widgets/bill-payments-list.js";
import { billTotalPair } from "../widgets/bill-total-pair.js";
import { firstReadNotice } from "../widgets/first-read-notice.js";
import { trackDialog } from "../widgets/track-dialog.js";
import { placeName } from "./find-bill-row.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-form-actions.js";

export function tipSheet(
  {
    row,
    timeZone,
    balance,
    error,
  }: { row: TransactionRow; timeZone: string; balance?: BillBalance; error?: FailedReadView },
  close: () => void,
  retry: () => void,
) {
  const title = [placeName(row), billNumberLabel({ billNumber: row.billNumber ?? null })]
    .filter(Boolean)
    .join(" · ");
  const time = (at: string) => clockTime(new Date(at), timeZone);
  const day = (at: string) =>
    formatBusinessDate(calendarDateKey(new Date(at), timeZone), currentLocale());
  const money = (amount: string) => formatMoney(amount, currentLocale());
  return html`<wt-step-sheet
    ${trackDialog()}
    modal
    form-layout
    focus-sheet
    data-tip
    .open=${true}
    .ariaLabel=${title}
    .closeLabel=${t("bill_pay.close")}
    @wt-step-sheet-dismiss=${close}
  >
    <h2 slot="heading">${title}</h2>
    <div class="bill-order-totals">
      <p>${[day(row.issuedAt), row.invoiceNumber].filter(Boolean).join(" · ")}</p>
      ${
        error
          ? firstReadNotice(error, retry, true)
          : !balance
            ? html`<p role="status">${t("find_page.loading")}</p>`
            : html` <dl>
                  <div>${billTotalPair(t("bill_pay.total"), balance.total)}</div>
                  <div>
                    ${billTotalPair(t("bill_pay.paid"), moneyPlus(balance.received, row.amount))}
                  </div>
                  <div data-last>${billTotalPair(t("bill_pay.tip"), row.amount)}</div>
                </dl>
                ${row.keptTips?.map(
                  (share) =>
                    html` <p>
                        ${fill(t("find_page.kept_by"), { name: share.keptBy })} ·
                        ${money(share.amount)} · ${day(share.keptAt)} · ${time(share.keptAt)}
                      </p>
                      ${share.refunds.map((refund) => html`<p>${refund.by} · ${fill(t(refund.method === "cash" ? "give_back.refunded_cash" : "give_back.refunded_card_any"), { amount: money(refund.amount) })} · ${day(refund.at)} · ${time(refund.at)}</p>`)}
                      ${isZeroDecimal(decimal(share.pending)) ? nothing : html`<p>${fill(t("bill_pay.refund_waiting"), { amount: money(share.pending) })}</p>`}`,
                )}
                ${balance.payments.filter((p) => p.state === "received").map((p) => html`<wt-menu-row .label=${p.cardLast4 ? fill(t("bill_refund.card_digits"), { last4: p.cardLast4 }) : t(PAYMENT_METHODS[p.method])} .description=${time(p.receivedAt ?? p.createdAt)} .value=${money(moneyPlus(p.applied, p.tip))}></wt-menu-row>`)}`
      }
    </div>
    <wt-form-actions slot="footer"
      ><wt-button variant="secondary" @click=${close}
        >${t("bill_pay.close")}</wt-button
      ></wt-form-actions
    >
  </wt-step-sheet>`;
}
