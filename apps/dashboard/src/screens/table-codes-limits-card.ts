import { css, html, nothing } from "lit";
import { makeT, type TableCodesAvailability } from "@waitron/dashboard-kit";
import { stringToCents } from "@waitron/shared";
import { fitButtonRow, typedMoney } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-number-stepper.js";
import { fill, t } from "../i18n/t.js";
import { priceField, wholeWithin, type FieldContext } from "../widgets/form-fields.js";
import { CARD_PROVIDERS_PATH } from "./modules-screen.js";

interface Draft {
  dishes: string;
  amount: string;
}

export const canOffer = ({ card, email }: TableCodesAvailability) => card && email;

export const wholeDishes = (text: string) => wholeWithin(text, 1, Number.MAX_SAFE_INTEGER);

export function centsAboveZero(text: string): number | null {
  const amount = typedMoney(text);
  return (amount !== null && stringToCents(amount)) || null;
}

/** Payments-sumup names its own connection; its words are registered with its panel. */
const sumUpWord = makeT<"payments.sumup.connect_heading">();

export function missingPayment(
  payment: TableCodesAvailability,
  openPage: (event: MouseEvent, path: string, ...permissions: string[]) => void,
) {
  function missing(label: string, path: string, ...permissions: string[]) {
    return html`<wt-button
      variant="secondary"
      href=${path}
      data-own-click
      @click=${(event: MouseEvent) => openPage(event, path, ...permissions)}
      >${label}</wt-button
    >`;
  }

  return html`<div class="group" role="group" aria-labelledby="payment">
    <span id="payment">${t("table_codes.phone_payment_needs")}</span>
    <div class="button-row tools" ${fitButtonRow()}>
      ${
        payment.card
          ? nothing
          : missing(
              sumUpWord("payments.sumup.connect_heading"),
              CARD_PROVIDERS_PATH,
              "hardware.manage",
            )
      }${payment.email ? nothing : missing(t("table_codes.set_up_email"), "/email", "person.manage", "system.manage")}
    </div>
  </div>`;
}

export function approvalLimits(
  draft: Draft,
  context: FieldContext,
  edit: (patch: Partial<Draft>) => void,
) {
  return html`<div class="group" role="group" aria-labelledby="limits">
    <span id="limits">${t("table_codes.limits")}</span>
    <div class="pair">
      <wt-number-stepper
        required
        name="dishes"
        label=${t("table_codes.dishes")}
        .value=${draft.dishes}
        .min=${1}
        .decreaseLabel=${(label: string) => fill("action.decrease", { label })}
        .increaseLabel=${(label: string) => fill("action.increase", { label })}
        .error=${context.error("dishes")}
        ?disabled=${context.busy}
        @focusout=${() => context.numberFeedback?.leaveNumber("dishes")}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          context.numberFeedback?.editNumber("dishes");
          edit({ dishes: event.detail.value });
        }}
      ></wt-number-stepper>
      ${priceField(
        context,
        "amount",
        t("table_codes.amount"),
        draft.amount,
        (amount) => edit({ amount }),
        true,
      )}
    </div>
  </div>`;
}

export const approvalLimitStyles = css`
  .pair {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
    gap: var(--wt-space-4);
    max-width: calc(var(--wt-modal-compact-width) - 2 * var(--wt-space-4));
  }
  wt-number-stepper {
    --wt-stepper-field-width: 100%;
  }
`;
