import { html, type TemplateResult } from "lit";
import { compareDecimal, decimal } from "@waitron/shared";
import { t } from "../i18n/t.js";
import { typedMoney } from "../state/bill-payment.js";

/** The card tip Pay shows: the box's checked tip once it holds one, otherwise the tip typed. */
export function shownCardTip(offered: boolean, checkedTip: string | undefined, typed: string) {
  if (!offered) return null;
  return checkedTip !== undefined && compareDecimal(decimal(checkedTip), decimal("0")) > 0
    ? checkedTip
    : typedMoney(typed);
}

/** Pay's tip editor: the tip's field with Remove tip beside it. */
export function payTipEditor(
  field: TemplateResult,
  disabled: boolean,
  remove: () => void,
): TemplateResult {
  return html`${field}
    <wt-button
      size="sm"
      variant="secondary"
      data-clear-card-tip
      .disabled=${disabled}
      @click=${remove}
      >${t("bill_pay.remove_tip")}</wt-button
    >`;
}
