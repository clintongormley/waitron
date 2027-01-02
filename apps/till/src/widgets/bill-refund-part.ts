import { css, html, nothing, type TemplateResult } from "lit";
import { decimal, formatMoney, isZeroDecimal } from "@waitron/shared";
import { PAYMENT_METHODS } from "@waitron/ui";
import "@waitron/ui/src/components/wt-segmented-control.js";
import type { BillPaymentView } from "../api/payments-api.js";
import { currentLocale, t } from "../i18n/t.js";
import { moneyPlus } from "../state/bill-payment.js";

export type RefundPart = "bill" | "tip";
type Left = { applied: string; tip: string };

export const billRefundPartStyles = css`
  .summary {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-1);
    margin: 0;
  }

  .summary div {
    display: flex;
    justify-content: space-between;
    gap: var(--wt-space-4);
  }

  .summary dd {
    margin: 0;
    font-weight: var(--wt-font-weight-bold);
  }
`;

const none = (amount: string) => isZeroDecimal(decimal(amount));

/** The part a refund gives back; `""` while both are left and staff have chosen neither. */
export function partOf({ applied, tip }: Left, chosen: RefundPart | ""): RefundPart | "" {
  if (none(tip)) return "bill";
  return none(applied) ? "tip" : chosen;
}

export function refundPaymentPart(
  payment: BillPaymentView,
  left: Left,
  part: RefundPart | "",
  options: {
    terminal: boolean;
    busy: boolean;
    invalid: boolean;
    choose: (part: RefundPart) => void;
  },
): TemplateResult {
  const money = (amount: string) => formatMoney(amount, currentLocale());
  const words = { bill: t("floor.cue_bill"), tip: t("bill_pay.tip") };
  const amounts = { bill: left.applied, tip: left.tip };
  const line = (name: string, value: string) =>
    html`<div>
      <dt>${name}</dt>
      <dd>${value}</dd>
    </div>`;
  const tipped = !none(payment.tip);
  const choice = tipped && !options.terminal && !none(left.applied) && !none(left.tip);
  return html`<dl class="summary" data-refund-payment>
      ${line(t("bill_pay.method"), t(payment.fromTip ? "bill_pay.tip" : PAYMENT_METHODS[payment.method]))}
      ${tipped ? nothing : line(t("bill_pay.paid"), money(moneyPlus(payment.applied, payment.held ?? "0.00")))}
      ${tipped && !choice && part ? line(words[part], money(amounts[part])) : nothing}
    </dl>
    ${
      choice
        ? html`<wt-segmented-control
            name="part"
            fill
            equal-width
            hide-label
            required
            .label=${t("give_back.what_for")}
            .options=${(["bill", "tip"] as const).map((value) => ({
              value,
              label: `${words[value]} ${money(amounts[value])}`,
            }))}
            .value=${part}
            .disabled=${options.busy}
            .invalid=${options.invalid}
            @wt-change=${(event: CustomEvent<{ value: RefundPart }>) => {
              event.stopPropagation();
              options.choose(event.detail.value);
            }}
          ></wt-segmented-control>`
        : nothing
    }`;
}
