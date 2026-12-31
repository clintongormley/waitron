import { css, html, nothing } from "lit";
import { currentLocale } from "@waitron/dashboard-kit";
import { EMPTY_REQUIRED, type FormFeedback } from "@waitron/ui";
import type { CountryWorkRules } from "@waitron/country";
import { basisPointsToDecimal } from "@waitron/shared";
import type { PayRules } from "../work-cost.js";
import { inheritedHour, payCost, type wageFields } from "./contract-pay-fields.js";
import { pageText } from "./i18n/strings/contracts-page.js";
import { contractsText as shared } from "./i18n/strings/contracts.js";

export const payCardStyles = css`
  .pay-warning {
    color: var(--wt-color-warning);
  }
  .two.confirm-pay {
    align-items: center;
    grid-template-columns: 1fr auto;
  }
  [data-keep-pay] {
    justify-self: start;
  }
  @container (max-width:26rem) {
    .two.confirm-pay {
      grid-template-columns: minmax(0, 1fr);
    }
  }
`;

type Wage = ReturnType<typeof wageFields>;
export function payCard(
  input: Wage & { clearedWage?: boolean },
  rules: PayRules,
  country: CountryWorkRules,
  rate: number,
  feedback: FormFeedback,
  errors: Record<Exclude<keyof Wage, "unit">, string>,
  change: (key: keyof Wage) => (event: CustomEvent<{ value: string }>) => void,
  clear: () => void,
  keep?: () => void,
) {
  return html`<wt-card raised
    ><div class="fields">
      <h3 class="rule-heading">${pageText("pay")}</h3>
      <div class="two">
        <wt-price-input
          name="wage"
          ?required=${errors.wage === EMPTY_REQUIRED}
          locale=${currentLocale()}
          label=${pageText(input.unit === "hour" ? "beforeHoliday" : "gross")}
          .value=${input.wage}
          .error=${(input.wage ? feedback.checksNumber("wage") : feedback.attempted) ? errors.wage : ""}
          @focusout=${() => {
            feedback.leaveNumber("wage");
            if (input.clearedWage) clear();
          }}
          @wt-change=${change("wage")}
        ></wt-price-input>
        <wt-segmented-control
          fill
          equal-width
          name="unit"
          label=${pageText("paidBy")}
          .value=${input.unit}
          .options=${(["hour", "month", "year"] as const).map((value) => ({ value, label: pageText(`${value}ly` as const) }))}
          @wt-change=${change("unit")}
        ></wt-segmented-control>
      </div>
      <div class="two">
        <wt-price-input
          name="extra"
          locale=${currentLocale()}
          label=${pageText(rules.figures?.extraHours.kind === "time_off" ? "extraIfPaid" : "extra")}
          .inherited=${inheritedHour(input, rules, country)}
          .value=${input.extra}
          .error=${feedback.checksNumber("extra") ? errors.extra : ""}
          @focusout=${() => feedback.leaveNumber("extra")}
          @wt-change=${change("extra")}
        ></wt-price-input>
        ${
          input.unit === "month"
            ? html`<wt-number-stepper
                required
                name="payments"
                label=${pageText("payments")}
                .min=${12}
                .max=${16}
                .value=${input.payments}
                .decreaseLabel=${(name: string) => shared("decrease").replace("{label}", name)}
                .increaseLabel=${(name: string) => shared("increase").replace("{label}", name)}
                .error=${feedback.checksNumber("payments") ? errors.payments : ""}
                @focusout=${() => feedback.leaveNumber("payments")}
                @wt-change=${change("payments")}
              ></wt-number-stepper>`
            : nothing
        }
        <wt-price-input
          name="rate"
          fixed-unit
          unit="%"
          label=${shared("socialSecurity")}
          decimal-locale=${currentLocale()}
          .inherited=${{ value: basisPointsToDecimal(rate) }}
          .value=${input.rate}
          .error=${feedback.checksNumber("rate") ? errors.rate : ""}
          @focusout=${() => feedback.leaveNumber("rate")}
          @wt-change=${change("rate")}
        ></wt-price-input>
      </div>
      ${
        keep
          ? html`<div class="two confirm-pay">
              <span class="pay-warning">${pageText("checkPay")}</span>
              <wt-button
                variant="secondary"
                data-keep-pay
                @click=${(event: Event) => {
                  (event.currentTarget as HTMLElement)
                    .closest("wt-card")!
                    .querySelector("wt-price-input")!
                    .focus();
                  keep();
                }}
                >${pageText("keepPay")}</wt-button
              >
            </div>`
          : nothing
      }
      ${payCost(input, rules, country, rate)}
    </div></wt-card
  >`;
}
