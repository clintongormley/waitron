import { html, type TemplateResult } from "lit";
import { compareDecimal, decimal } from "@waitron/shared";
import type { BillBalance } from "../api/payments-api.js";
import { t } from "../i18n/t.js";

export function offersOwnReceipt(
  {
    ownReceiptOffered,
    confirmationLocked,
    balance,
  }: {
    ownReceiptOffered: boolean;
    confirmationLocked: boolean;
    balance: BillBalance | null;
  },
  amount: string,
): boolean {
  return (
    ownReceiptOffered &&
    !confirmationLocked &&
    balance !== null &&
    compareDecimal(decimal(amount), decimal(balance.outstanding)) < 0
  );
}

export function ownReceiptQuestion(
  key: "bill_pay.own_receipt" | "bill_pay.own_invoice",
  busy: boolean,
  option: (value: string, label: string, answer: boolean) => TemplateResult,
): TemplateResult {
  return html`<fieldset class="choice" data-pay-own-receipt ?disabled=${busy}>
    <legend>
      ${t(key)}<span class="required" aria-hidden="true">&#8288;*</span>
    </legend>
    <div class="options">
      ${option("yes", t(`${key}_yes`), true)}
      ${option("no", t(`${key}_no`), false)}
    </div>
  </fieldset>`;
}
