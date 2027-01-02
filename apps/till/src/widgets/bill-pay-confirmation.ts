import { html, nothing, type TemplateResult } from "lit";
import { formatMoney } from "@waitron/shared";
import type { AllocationPreview } from "../api/payments-api.js";
import type { ItemsInvoice } from "../api/item-payment-types.js";
import { currentLocale, t } from "../i18n/t.js";
import type { CardEntry, PayChoice, PayMethod } from "../state/bill-payment.js";
import type { TablePayQuote } from "../state/table-pay-quote.js";
import { cashRows } from "./cash-pay.js";
import type { SimulationOutcome } from "./card-waiting.js";
import { readerButtonLabel, type SheetView } from "./pay-equipment.js";
import { listedCardSummary } from "./outside-card.js";
import { ignoreEarlyPress } from "./reason-steps.js";

export type PayWay = PayChoice["kind"];

export interface PayRequest {
  useTip?: { amount: string; outstanding: string; receiptLanguage?: string };
  choice: PayChoice;
  pay: PayMethod;
  card?: CardEntry;
}

export interface BillPayConfirmDetail {
  readerId?: string;
  simulationOutcome?: SimulationOutcome;
  manualCard?: Extract<CardEntry, { entry: "manual" }>;
  ownReceipt?: true;
  invoice?: ItemsInvoice;
  quote?: TablePayQuote;
}

const moneyOf = (value: string) => formatMoney(value, currentLocale());

type Fragment = TemplateResult | typeof nothing;

/** A payment's ask as a send kept it, with its listed machine's name: shown, never sent. */
export type ShownPayRequest = PayRequest & { machineName?: string };

interface Confirmation {
  scope: string | null;
  warning: Fragment;
  equipment: Fragment;
  receipt: Fragment;
  recovery: Fragment;
  bottom: string;
  readerName?: string;
  collecting: boolean;
  showTip: boolean;
  busy: boolean;
  disabled: boolean;
  returnToCollection?: () => void;
  confirmationLocked: boolean;
  declined: boolean;
  back: () => void;
  take: () => void;
}

export function billPayConfirmation(
  asked: ShownPayRequest,
  preview: AllocationPreview,
  cash: { tendered: string } | null,
  view: Confirmation,
): SheetView {
  const amount = (value: string) => html`<dd>${moneyOf(value)}</dd>`;
  const body = html`${listedCardSummary(
      asked.card?.entry === "manual" ? asked.card : {},
      asked.machineName,
    )}
    ${view.scope === null ? nothing : html`<p class="scope" data-pay-scope>${view.scope}</p>`}
    ${view.warning}
    <dl class="figure-rows">
      <div class=${cash === null || asked.useTip ? "headline" : ""} data-pay-applied>
        <dt>${t(asked.useTip ? "bill_pay.way_tip" : "bill_pay.applied")}</dt>
        ${amount(preview.applied)}
      </div>
      ${cash === null || asked.useTip ? nothing : cashRows(cash.tendered, preview.change!)}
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
    ${view.equipment} ${view.receipt}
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
      .disabled=${view.busy || (view.confirmationLocked && !view.returnToCollection)}
      @click=${view.returnToCollection ?? view.back}
      >${t("action.back")}</wt-button
    >
    <wt-button
      variant="primary"
      data-pay-confirm
      ${ignoreEarlyPress()}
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
