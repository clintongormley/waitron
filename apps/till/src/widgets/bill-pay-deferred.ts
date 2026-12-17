import { html, nothing, type TemplateResult } from "lit";
import { t } from "../i18n/t.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
import { separateBillLabel } from "./bill-payments-list.js";

export function deferredButton(
  pay: TillBillPayDialog,
  way: string,
  press: () => void,
): TemplateResult | typeof nothing {
  const { deferredOffered: offer, busy } = pay;
  if (way !== "whole" || offer.state === "hidden") return nothing;
  const bill = separateBillLabel(pay);
  const reason =
    offer.state !== "off"
      ? null
      : bill && offer.reason === "deferred_close.payment_unconfirmed"
        ? `${bill} · ${t("card.payment_unconfirmed")}`
        : t(offer.reason);
  return html`<div class="deferred">
    <wt-button
      variant="secondary"
      data-pay-deferred
      aria-description=${reason ?? nothing}
      .disabled=${busy || reason !== null}
      @click=${() => {
        if (reason === null) press();
      }}
    >
      ${t("deferred_close.title")}
    </wt-button>
    ${reason === null ? nothing : html`<p data-pay-deferred-reason>${reason}</p>`}
  </div>`;
}
