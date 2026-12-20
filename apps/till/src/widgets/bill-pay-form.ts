import { html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-form-actions.js";
import { t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { BILL_PAY_WAYS } from "../state/bill-payment.js";
import type { PayWay } from "./bill-pay-dialog.js";
import type { Method } from "./bill-pay-refusal-field.js";
import { helpBadge } from "./help-badge.js";
import type { SheetView } from "./pay-equipment.js";
import type { CardProvider } from "./tender-pay.js";

type Fragment = TemplateResult | typeof nothing;

interface PayForm {
  busy: boolean;
  balanceUnread: boolean;
  itemsBarred: StringKey | null;
  scope: string;
  deferred: Fragment;
  wayFields: Fragment;
  methodFields: Fragment;
  secondCard: Fragment;
  notice: Fragment;
  recovery: Fragment;
  bottom: string;
  disabled: boolean;
  wayRadio: (
    way: PayWay,
    label: string,
    disabled: boolean,
    describedBy: string | undefined,
  ) => TemplateResult;
  shareClicked: () => void;
  amountClicked: () => void;
  close: () => void;
  proceed: () => void;
}

export function billPayForm(view: PayForm): SheetView {
  const { itemsBarred } = view;
  const body = html`<fieldset
      class="choice"
      data-pay-way
      ?disabled=${view.busy}
      @click=${(event: Event) => {
        if ((event.target as Element).matches('input[name="way"][value="share"]'))
          view.shareClicked();
        if ((event.target as Element).matches('input[name="way"][value="contribution"]'))
          view.amountClicked();
      }}
    >
      <legend class="help-anchor">
        ${t("bill_pay.way")}${helpBadge("help.payment", t("action.pay"), { guide: "table-service.pay-window" })}
      </legend>
      <div class="options">
        ${BILL_PAY_WAYS.map(({ way, label }) =>
          view.wayRadio(
            way,
            t(label),
            (way === "whole" && view.balanceUnread) || (way === "items" && itemsBarred !== null),
            way === "items" && itemsBarred !== null ? "items-reason" : undefined,
          ),
        )}
      </div>
      ${itemsBarred === null ? nothing : html`<p class="way-reason" id="items-reason" data-pay-items-reason>${t(itemsBarred)}</p>`}
    </fieldset>
    <p class="scope" data-pay-scope>${view.scope}</p>
    ${view.deferred} ${view.wayFields} ${view.methodFields} ${view.secondCard} ${view.notice}`;
  const actions = html`<wt-form-actions slot="footer" .error=${view.bottom}
    >${view.recovery}
    <wt-button
      slot="cancel"
      variant="secondary"
      data-pay-close
      .disabled=${view.busy}
      @click=${view.close}
    >
      ${t("bill_pay.close")}
    </wt-button>
    <wt-button
      variant="primary"
      data-pay-continue
      .loading=${view.busy}
      .disabled=${view.disabled}
      @click=${view.proceed}
    >
      ${t("bill_pay.continue")}
    </wt-button>
  </wt-form-actions>`;
  return { body, actions };
}

const METHOD_LABELS = {
  cash: "tender.cash",
  card: "tender.card",
  manual: "bill_pay.method_other_terminal",
} as const satisfies Record<Method, StringKey>;

interface PayMethods {
  handheld: boolean;
  takesCash: boolean;
  takesManualCard: boolean;
  cardReader: CardProvider;
}

export function payMethodChoices(
  device: PayMethods,
  handheldMethods: readonly Method[],
  radio: (method: Method, label: string) => TemplateResult,
): TemplateResult {
  const choice = (method: Method) => radio(method, t(METHOD_LABELS[method]));
  if (device.handheld)
    return handheldMethods.length === 0
      ? html`<p class="muted" data-pay-no-method>${t("bill_pay.no_method")}</p>`
      : html`<div class="options">${handheldMethods.map(choice)}</div>`;
  return html`<div class="options">
      ${device.takesCash ? choice("cash") : nothing} ${choice("card")}
      ${device.takesManualCard && device.cardReader !== "none" ? choice("manual") : nothing}
    </div>
    ${device.takesCash ? nothing : html`<p class="muted cash-at-till">${t("tender.cash_at_till")}</p>`}`;
}
