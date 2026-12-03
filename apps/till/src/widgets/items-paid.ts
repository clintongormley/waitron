import { css, html, nothing } from "lit";
import { formatMoney } from "@waitron/shared";
import { formatDecimalInput } from "@waitron/ui";
import "@waitron/ui/src/components/wt-dish-pick-row.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { billLabel } from "../state/bill-state.js";
import { payLines } from "../state/bill-payment.js";
import type { PaidPayment } from "../state/paid-payment.js";
import type { PaidTable } from "../state/paid-settlement.js";

export const itemsPaidStyles = css`
  .items-paid-card {
    margin-inline: var(--wt-space-3);
    padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2)
      calc(var(--wt-space-3) + var(--wt-space-1) / 2);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
  }
  .items-paid-card > div {
    display: flex;
    justify-content: space-between;
    gap: var(--wt-space-2);
    margin-block-end: var(--wt-space-1);
    font-size: calc(var(--wt-font-size-md) + var(--wt-field-line-width));
    font-weight: var(--wt-font-weight-bold);
  }
  .items-paid-card p,
  .items-paid-remaining h2 {
    margin: 0;
    color: var(--wt-color-text-muted);
  }
  .items-paid-card p {
    font-size: var(--wt-font-size-md);
  }
  .items-paid-remaining h2 {
    padding: calc(var(--wt-space-3) + var(--wt-space-1) / 2) var(--wt-space-4)
      calc(var(--wt-space-2) - var(--wt-space-1) / 2);
    font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
  }
  .items-paid-remaining wt-dish-pick-row::part(row) {
    grid-template-columns: minmax(var(--wt-space-5), auto) minmax(0, 1fr) auto;
  }
  .items-paid-remaining wt-dish-pick-row::part(mark) {
    display: none;
  }
`;

export function itemsPaid(
  items: NonNullable<PaidTable["items"]>,
  bill: string,
  payment: PaidPayment,
) {
  const { amount, dishes, source, remaining } = items;
  const locale = currentLocale();
  const money = (value: string) => formatMoney(value, locale);
  const due = remaining?.due == null ? null : money(remaining.due);
  const sourceLabel = source === undefined ? "" : billLabel(source);
  const labels = { bill: sourceLabel, amount: due ?? "" };
  const names = dishes.map(
    ({ quantity, name }) => `${formatDecimalInput(quantity, locale)} ${name}`,
  );
  return {
    subtitle: due === null || sourceLabel === "" ? bill : fill(t("paid.items_left"), labels),
    rest: due === null ? null : fill(t("paid.pay_the_rest"), labels),
    content: html`
      <section class="items-paid-card" data-items-paid-bill>
        <div>
          <span>${bill === "" ? t("paid.title") : fill(t("paid.items_paid_bill"), { bill })}</span
          ><span>${money(amount)}</span>
        </div>
        <p>
          ${names.join(", ")}${payment.tip === "0.00" ? nothing : ` · ${fill(t("paid.items_tip"), { amount: money(payment.tip) })}`}
        </p>
      </section>
      ${
        due === null || remaining === undefined
          ? nothing
          : html`
              <section class="items-paid-remaining">
                <h2>${fill(t("paid.items_still_on"), labels)}</h2>
                ${payLines(remaining.lines, (line) => line.name ?? "", source?.setMenus).map(
                  (line) => html`
                    <wt-dish-pick-row
                      .displayOnly=${true}
                      .label=${line.name}
                      .quantity=${formatDecimalInput(line.quantity, locale)}
                      .amount=${money(line.total)}
                    ></wt-dish-pick-row>
                  `,
                )}
              </section>
            `
      }
    `,
  };
}
