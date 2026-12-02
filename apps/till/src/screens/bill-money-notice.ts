import { type TemplateResult, css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-button.js";
import { decimal, formatMoney, isZeroDecimal } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import type { BillBalance } from "../api/payments-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { billNumberLabel, overpaidOf } from "../state/bill-state.js";

/** "Being paid on Bill 3" while the bill's chosen items wait for their card on a bill of their own. */
export function beingPaidNotice(balance: BillBalance | null): TemplateResult | typeof nothing {
  const on = balance?.beingPaidOn;
  if (on === undefined) return nothing;
  return html`<p class="bill-money-notice" role="status" data-being-paid-on>
    ${fill(t("table.being_paid_on"), { bill: billNumberLabel(on) })}
  </p>`;
}

export interface OverpaidNotice {
  balance: Pick<BillBalance, "overpaid" | "total" | "dayClosed" | "dayClosedInvoiceNumber"> | null;
  finish?: PartyBill;
  tipsEnabled: boolean;
  /** A Keep as tip is unanswered: both choices wait for it. */
  busy: boolean;
  onGiveBack: (excess: string) => void;
  onKeepAsTip: (excess: string) => void;
}

/** What the bill was paid over its total, with Give back and, while the venue takes tips, Keep as
 * tip. A bill that comes to nothing has no sale to tip on, so it is only given back. */
export function overpaidNotice(notice: OverpaidNotice): TemplateResult | typeof nothing {
  const excess = overpaidOf(notice.balance);
  if (excess === null) return nothing;
  const amount = formatMoney(decimal(excess), currentLocale());
  const { finish } = notice;
  const dayClosed = notice.balance?.dayClosed === true || finish?.dayClosed === true;
  const keepsTips =
    !dayClosed && notice.tipsEnabled && !isZeroDecimal(decimal(notice.balance!.total));
  const invoice = notice.balance?.dayClosedInvoiceNumber;
  const detail = !dayClosed
    ? t("table.overpaid_next")
    : invoice === undefined
      ? t("table.overpaid_day_closed")
      : fill(t("table.overpaid_day_closed_invoice"), { invoice });
  return html`<div
    class=${finish === undefined ? "bill-money-notice" : "bill-money-notice finish-refusal"}
    data-overpaid
    ?data-finish-refusal=${finish !== undefined}
  >
    <div role=${finish === undefined ? "status" : "alert"}>
      ${
        finish === undefined
          ? html`<p>${fill(t("table.overpaid"), { amount })}</p>
              <p class="bill-money-detail">${detail}</p>`
          : finishOverpaidText(billNumberLabel(finish), amount, keepsTips)
      }
    </div>
    <div class="bill-money-actions">
      <wt-button
        variant="secondary"
        size="sm"
        data-give-back
        ?disabled=${notice.busy}
        @click=${() => notice.onGiveBack(excess)}
        >${fill(t("table.give_back"), { amount })}</wt-button
      >
      ${
        keepsTips
          ? html`<wt-button
              variant="secondary"
              size="sm"
              data-keep-as-tip
              ?disabled=${notice.busy}
              @click=${() => notice.onKeepAsTip(excess)}
              >${fill(t("table.keep_as_tip"), { amount })}</wt-button
            >`
          : nothing
      }
    </div>
  </div>`;
}

function finishOverpaidText(bill: string, amount: string, keepsTips: boolean): string {
  return fill(t(keepsTips ? "table.finish_overpaid" : "table.finish_overpaid_give_back"), {
    bill,
    amount,
  });
}

/** Where a Counter order went, with what its set menus there left it paid over, if anything. */
export function movedToTableNotice(
  table: string,
  overpaid: string | undefined,
  keepsTips: boolean,
): string {
  if (overpaid === undefined) return fill(t("counter.moved_to_table"), { table });
  return fill(
    t(keepsTips ? "counter.moved_to_table_overpaid" : "counter.moved_to_table_overpaid_give_back"),
    { table, amount: formatMoney(decimal(overpaid), currentLocale()) },
  );
}

/** Finish table's refusal when what stops it is a bill paid more than it comes to: that bill's
 * excess is given back, or kept as a tip, on the bill itself. */
export function finishOverpaidRefusal(
  bill: PartyBill,
  keepsTips: boolean,
  act?: () => void,
): TemplateResult {
  const name = billNumberLabel(bill);
  const amount = formatMoney(decimal(overpaidOf(bill) ?? "0"), currentLocale());
  const dayClosed = bill.dayClosed === true;
  const label = dayClosed
    ? fill(t("table.give_back"), { amount })
    : fill(t("table.go_to_bill"), { bill: name });
  return html`<div class="finish-refusal" data-finish-refusal>
    <span role="alert"
      >${finishOverpaidText(name, amount, !dayClosed && keepsTips && !isZeroDecimal(decimal(bill.total)))}</span
    >
    ${
      act === undefined
        ? nothing
        : html`<div class="finish-refusal-actions">
            <wt-button
              size="sm"
              variant="primary"
              ?data-give-back=${dayClosed}
              ?data-show-overpaid-bill=${!dayClosed}
              @click=${act}
              >${label}</wt-button
            >
          </div>`
    }
  </div>`;
}

export const billMoneyNoticeStyles = css`
  .bill-money-notice {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
    margin: var(--wt-space-2) 0 0;
    padding: var(--wt-space-2) var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
  }

  .bill-money-notice p {
    margin: 0;
  }

  .bill-money-detail {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }

  .bill-money-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--wt-space-2);
  }
`;
