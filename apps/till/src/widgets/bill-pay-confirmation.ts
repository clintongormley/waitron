import { html, nothing, type TemplateResult } from "lit";
import { formatMoney } from "@waitron/shared";
import type { AllocationPreview } from "../api/payments-api.js";
import { currentLocale, t } from "../i18n/t.js";
import { cashRows, type Cash } from "./cash-pay.js";
import { readerButtonLabel, type SheetView } from "./pay-equipment.js";
import { outsideCardSummary } from "./outside-card.js";
import type { PayRequest } from "./bill-pay-dialog.js";

const moneyOf = (value: string) => formatMoney(value, currentLocale());

type Fragment = TemplateResult | typeof nothing;

interface Confirmation {
  scope: string;
  warning: Fragment;
  equipment: Fragment;
  tipChoice: Fragment;
  receipt: Fragment;
  recovery: Fragment;
  bottom: string;
  readerName?: string;
  collecting: boolean;
  showTip: boolean;
  busy: boolean;
  unanswered: boolean;
  disabled: boolean;
  confirmationLocked: boolean;
  declined: boolean;
  back: () => void;
  take: () => void;
}

export function billPayConfirmation(
  asked: PayRequest,
  preview: AllocationPreview,
  cash: Cash | null,
  view: Confirmation,
): SheetView {
  const amount = (value: string) => html`<dd>${moneyOf(value)}</dd>`;
  const body = html`${outsideCardSummary(asked.card?.entry === "manual" ? asked.card : {})}
    <p class="scope" data-pay-scope>${view.scope}</p>
    ${view.warning}
    <dl class="allocation">
      <div class=${cash === null ? "headline" : ""} data-pay-applied>
        <dt>${t("bill_pay.applied")}</dt>
        ${amount(preview.applied)}
      </div>
      ${cash === null ? nothing : cashRows(cash)}
      ${
        view.showTip
          ? html`<div data-pay-tip>
              <dt>${t("bill_pay.tip")}</dt>
              ${amount(preview.tip)}
            </div>`
          : nothing
      }
      ${
        cash === null
          ? html`<div class="headline" data-pay-charged>
              <dt>${t("bill_pay.charged")}</dt>
              ${amount(preview.charged!)}
            </div>`
          : nothing
      }
    </dl>
    ${view.equipment} ${view.tipChoice} ${view.receipt}
    ${
      view.collecting
        ? html`<p class="muted" role="status" data-pay-collecting>${t("card.collecting")}</p>`
        : nothing
    }`;
  const actions = html`<wt-form-actions slot="footer" .error=${view.bottom}
    >${view.recovery}<wt-button
      slot="cancel"
      variant="secondary"
      data-pay-back
      .disabled=${view.busy || view.confirmationLocked}
      @click=${view.back}
      >${t("action.back")}</wt-button
    >
    <wt-button
      variant=${view.unanswered ? "secondary" : "primary"}
      data-pay-confirm
      .loading=${view.busy}
      .disabled=${view.disabled}
      @click=${view.take}
    >
      ${
        view.confirmationLocked
          ? t("bill_pay.recheck")
          : view.readerName === undefined
            ? t("bill_pay.take")
            : view.declined
              ? t("bill_pay.retry")
              : readerButtonLabel(view.readerName, moneyOf(preview.charged!))
      }
    </wt-button>
  </wt-form-actions>`;
  return { body, actions };
}
