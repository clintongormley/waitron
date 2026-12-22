import { html, nothing, type TemplateResult } from "lit";
import { fill, t } from "../i18n/t.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
import { separateBillLabel } from "./bill-payments-list.js";
import { ignoreEarlyPress } from "./reason-steps.js";

export function deferredButton(
  pay: TillBillPayDialog,
  way: string,
  press: () => void,
  link = false,
): TemplateResult | typeof nothing {
  const { deferredOffered: offer, busy } = pay;
  if (way !== "whole" || offer.state === "hidden") return nothing;
  const bill = separateBillLabel(pay);
  const reason =
    offer.state !== "off"
      ? null
      : bill && offer.reason === "deferred_close.payment_unconfirmed"
        ? fill(t("deferred_close.payment_unconfirmed_on_bill"), { bill })
        : t(offer.reason);
  return html`<div class="deferred">
    <wt-button
      variant=${link ? "ghost" : "secondary"}
      data-pay-deferred
      ${ignoreEarlyPress()}
      aria-description=${reason ?? nothing}
      .disabled=${busy || pay.delivery.blocked || reason !== null}
      @click=${() => {
        if (reason === null) press();
      }}
    >
      ${t("deferred_close.title")}
    </wt-button>
    ${reason === null ? nothing : html`<p data-pay-deferred-reason>${reason}</p>`}
  </div>`;
}
