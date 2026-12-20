import { formatMoney } from "@waitron/shared";
import { html, type TemplateResult } from "lit";
import { currentLocale, t } from "../i18n/t.js";
import { amountToPay } from "../state/bill-state.js";

export function counterPayRest(outstanding: string): TemplateResult {
  return html`<section class="pay-rest" data-counter-bill-payments>
    <p>
      ${t("table.bill_to_pay").replace("{amount}", () => formatMoney(amountToPay(outstanding), currentLocale()))}
    </p>
  </section>`;
}
