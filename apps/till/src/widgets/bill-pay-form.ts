import { html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-form-actions.js";
import { t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { BILL_PAY_WAYS } from "../state/bill-payment.js";
import type { PayWay } from "./bill-pay-dialog.js";
import type { Method } from "./bill-pay-refusal-field.js";
import { payRadio } from "./bill-pay-input.js";
import { helpBadge } from "./help-badge.js";
import type { SheetView } from "./pay-equipment.js";
import type { CardProvider } from "./tender-pay.js";
import { unavailableWhile } from "./unconfirmed-ways.js";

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

/** The ways the bill-payment window may offer, from the device and from the bill. */
export interface PayMethods {
  handheld: boolean;
  takesCash: boolean;
  takesReaderCard: boolean;
  takesManualCard: boolean;
  cardReader: CardProvider;
  /** A reader card on the bill has no answer. */
  readerUnanswered: boolean;
}

/** A till with no reader takes its card on a separate terminal, keyed by hand. */
const keyedWithoutReader = (device: PayMethods): boolean =>
  !device.handheld && device.cardReader === "none";

/** A card taken as `method` is keyed by hand. */
export const keyed = (device: PayMethods, method: Method): boolean =>
  method === "manual" || keyedWithoutReader(device);

/** `method` is greyed out: a reader card on the bill has no answer, and it is not the reader. */
export const barred = (device: PayMethods, method: Method): boolean =>
  device.readerUnanswered && (method === "cash" || keyed(device, method));

/** Other card machine is shown, greyed out or not. */
export const otherMachineShown = (device: PayMethods): boolean =>
  device.takesManualCard || keyedWithoutReader(device);

export const canKeyCard = (device: PayMethods): boolean =>
  otherMachineShown(device) && !barred(device, "manual");

export const readerCard = (device: PayMethods): boolean =>
  device.handheld ? device.takesReaderCard : device.cardReader !== "none";

/** The methods the form shows, greyed out or not. */
export const methodsOf = (device: PayMethods): Method[] =>
  device.handheld
    ? [
        ...(device.takesReaderCard ? (["card"] as const) : []),
        ...(device.takesCash ? (["cash"] as const) : []),
        ...(device.takesManualCard ? (["manual"] as const) : []),
      ]
    : [
        ...(device.takesCash ? (["cash"] as const) : []),
        "card",
        ...(device.takesManualCard && device.cardReader !== "none" ? (["manual"] as const) : []),
      ];

/** Whether the form can take a payment at all. */
export const takesAny = (device: PayMethods): boolean =>
  methodsOf(device).some((method) => !barred(device, method));

/** `pick` also hears a tap on a greyed-out choice, and, while any is, on the one already made. */
export function payMethodChoices(
  device: PayMethods & { busy: boolean },
  chosen: Method,
  pick: (method: Method) => void,
): TemplateResult {
  const methods = methodsOf(device);
  const choices = methods.map((method) => {
    const { unavailable } = unavailableWhile(barred(device, method));
    return payRadio({
      name: "method",
      value: method,
      label: t(METHOD_LABELS[method]),
      checked: method === chosen && unavailable === undefined,
      disabled: false,
      unavailable,
      again: device.readerUnanswered,
      pick: () => pick(method),
    });
  });
  return html`<fieldset class="choice" data-pay-method ?disabled=${device.busy}>
    <legend>${t("bill_pay.method")}</legend>
    ${
      methods.length === 0
        ? html`<p class="muted" data-pay-no-method>${t("bill_pay.no_method")}</p>`
        : html`<div class="options">${choices}</div>`
    }
    ${device.handheld || device.takesCash ? nothing : html`<p class="muted cash-at-till">${t("tender.cash_at_till")}</p>`}
  </fieldset>`;
}
