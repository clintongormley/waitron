import { html, nothing } from "lit";
import { formatMoney } from "@waitron/shared";
import { currentLocale, t } from "../i18n/t.js";
import type { PaidPayment } from "../state/paid-payment.js";

export function paidMethod(payment: PaidPayment) {
  const paidBy = t(payment.method === "cash" ? "tender.cash" : "tender.card");
  return html`
    <div>
      <dt>${t("bill_pay.method")}</dt>
      <dd>${payment.reader === undefined ? paidBy : `${paidBy} · ${payment.reader}`}</dd>
    </div>
    ${
      payment.tip === "0.00"
        ? nothing
        : html`<div>
            <dt>${t("bill_pay.tip")}</dt>
            <dd>${formatMoney(payment.tip, currentLocale())}</dd>
          </div>`
    }
  `;
}

export function paidChange(payment: PaidPayment) {
  return payment.change === null || payment.change === "0.00"
    ? nothing
    : html`<div data-settlement-change>
        <dt>${t("label.change")}</dt>
        <dd>${formatMoney(payment.change, currentLocale())}</dd>
      </div>`;
}
