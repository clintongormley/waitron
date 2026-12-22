import { html, nothing, type TemplateResult } from "lit";
import { addDecimal, decimal, formatMoney, subtractDecimal } from "@waitron/shared";
import { listedCardSummary } from "./outside-card.js";
import { currentLocale, t } from "../i18n/t.js";
import type { RetainedTender } from "./tender-pay.js";
import { ignoreEarlyPress, ignoreHeldKey } from "./reason-steps.js";

/** A payment that got no answer, drawn in the tender's styles, and, unless already `said`, the
 * warning that it may have gone through. Confirm payment, which sends it again, is drawn only with
 * `onConfirm`. */
export function renderTenderConfirmation(
  { tender, outstanding, machineName }: RetainedTender,
  {
    busy,
    held,
    said = false,
    onConfirm,
  }: { busy: boolean; held: boolean; said?: boolean; onConfirm?: () => void },
): TemplateResult {
  const total =
    tender.method === "card"
      ? addDecimal(decimal(outstanding), decimal(tender.addedTip ?? "0"))
      : outstanding;
  return html`
    <div class="summary">
      ${listedCardSummary(tender.method === "card" ? tender : {}, machineName)}
      <p class="tender-kind">${t(tender.method === "cash" ? "tender.cash" : "tender.card")}</p>
      <div class="row">
        <span class="label">${t("label.total")}</span>
        <span class="amount total">${formatMoney(total, currentLocale())}</span>
      </div>
      ${
        tender.method === "cash"
          ? html`<div class="row">
                <span class="label">${t("label.tendered")}</span>
                <span class="amount tendered">${formatMoney(tender.amount, currentLocale())}</span>
              </div>
              <div class="row change">
                <span class="label">${t("label.change")}</span>
                <span class="amount"
                  >${formatMoney(subtractDecimal(decimal(tender.amount), decimal(outstanding)), currentLocale())}</span
                >
              </div>`
          : html`<wt-input
              name="externalRef"
              .value=${tender.externalRef ?? ""}
              .label=${t("tender.card_ref")}
              disabled
            ></wt-input>`
      }
    </div>
    ${busy || said ? nothing : html`<p role="status">${t("sale.unconfirmed")}</p>`}
    ${
      onConfirm === undefined
        ? nothing
        : html`<div class="actions">
            <wt-button
              class="confirm"
              @keydown=${ignoreHeldKey}
              ${ignoreEarlyPress()}
              variant="primary"
              size="lg"
              .loading=${busy && !held}
              ?disabled=${busy}
              @click=${onConfirm}
              >${t("action.confirm_payment")}</wt-button
            >
          </div>`
    }
  `;
}
