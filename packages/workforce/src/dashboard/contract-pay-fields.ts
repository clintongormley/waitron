import { html, nothing } from "lit";
import { currentLocale } from "@waitron/dashboard-kit";
import { hourCost, ordinaryHour, roundCents, type PayRules } from "../work-cost.js";
import type { CountryWorkRules } from "@waitron/country";
import type { Terms } from "./contract-window-dates.js";
import { pageText } from "./i18n/strings/contracts-page.js";

import {
  basisPointsToDecimal,
  formatMoney,
  formatPercent,
  centsToDecimal,
  stringToCents,
  stringToBasisPoints,
} from "@waitron/shared";
import { parseDecimalInput } from "@waitron/ui";
import { contractsText } from "./i18n/strings/contracts.js";

export function rateError(value: string) {
  return /^\d+(?:[.,]\d{1,2})?$/.test(value) && Number(parseDecimalInput(value)) <= 100
    ? ""
    : contractsText("rateRange");
}

export function normalizedRate(value: string) {
  return value && rateError(value) ? value : personalRate(value);
}

export function personalRate(value: string) {
  return !value || rateError(value)
    ? null
    : stringToBasisPoints(parseDecimalInput(value)!.replace(/^0+(?=\d)/, ""));
}

export function termsForSave(row: Terms) {
  if (!row.pay) return row;
  const { unit, amountCents, extraHourCents, socialSecurityBasisPoints, paymentsPerYear } = row.pay;
  const wage = { unit, amountCents, extraHourCents, socialSecurityBasisPoints };
  return { ...row, pay: unit === "month" ? { ...wage, paymentsPerYear } : wage };
}

export function wageFields(pay?: Terms["pay"]) {
  return {
    rate:
      pay?.socialSecurityBasisPoints == null
        ? ""
        : basisPointsToDecimal(pay.socialSecurityBasisPoints),
    extra: pay?.extraHourCents == null ? "" : (centsToDecimal(pay.extraHourCents) as string),
    unit: pay?.unit ?? "hour",
    wage: pay ? (centsToDecimal(pay.amountCents) as string) : "",
    payments: String(pay?.paymentsPerYear ?? 14),
  };
}
type Wage = ReturnType<typeof wageFields>;

export function normalizedWage(value: string, allowZero = false) {
  const number = parseDecimalInput(value)?.replace(/^0+(?=\d)/, "");
  return number && /^\d{1,12}(?:\.\d{1,2})?$/.test(number) && (allowZero || Number(number) > 0)
    ? stringToCents(number)
    : value;
}

export function normalizedPay({ extra, wage, rate }: Wage) {
  return {
    extra: normalizedWage(extra, true),
    wage: normalizedWage(wage),
    rate: normalizedRate(rate),
  };
}

export function wageErrors(input: Wage) {
  return {
    extra:
      input.extra && typeof normalizedWage(input.extra, true) !== "number"
        ? pageText("extraRange")
        : "",
    wage: input.wage && typeof normalizedWage(input.wage) !== "number" ? pageText("positive") : "",
    payments:
      input.unit === "month" && !/^1[2-6]$/.test(input.payments) ? pageText("paymentRange") : "",
  };
}

export function editedPay(input: Wage, shown?: Terms["pay"], target = shown) {
  const before = wageFields(shown);
  const extra = input.extra ? normalizedWage(input.extra, true) : null;
  const rate = personalRate(input.rate);
  const amount = normalizedWage(input.wage);
  const changed = input.unit !== before.unit || amount !== shown?.amountCents;
  if (typeof amount !== "number") return shown ? { pay: null } : {};
  if (
    !changed &&
    extra === (shown?.extraHourCents ?? null) &&
    input.payments === before.payments &&
    rate === (shown?.socialSecurityBasisPoints ?? null)
  )
    return {};
  if (!changed && !target) return {};
  const unit = changed ? input.unit : target!.unit;
  return {
    pay: {
      unit,
      amountCents: changed ? amount : target!.amountCents,
      paymentsPerYear:
        unit === "month"
          ? Number(
              input.payments !== before.payments || target?.unit !== "month"
                ? input.payments
                : target.paymentsPerYear,
            )
          : null,
      extraHourCents:
        extra === (shown?.extraHourCents ?? null)
          ? (target?.extraHourCents ?? null)
          : typeof extra === "number"
            ? extra
            : null,
      socialSecurityBasisPoints:
        rate !== (shown?.socialSecurityBasisPoints ?? null)
          ? rate
          : (target?.socialSecurityBasisPoints ?? null),
      toCheck: false,
    },
  };
}

export function inheritedHour(input: Wage, rules: PayRules, country: CountryWorkRules) {
  const pay = editedPay(input).pay;
  if (!pay || wageErrors(input).payments || !Number.isFinite(rules.minutesPerWeek))
    return undefined;
  const cents = ordinaryHour(pay, rules, country);
  return cents === null ? undefined : { value: centsToDecimal(roundCents(cents)) };
}

export function payCost(
  input: Wage,
  rules: PayRules,
  country: CountryWorkRules,
  venueRate: number,
) {
  const pay = editedPay(input).pay;
  if (
    !pay ||
    wageErrors(input).payments ||
    !Number.isFinite(rules.minutesPerWeek) ||
    (input.rate && rateError(input.rate))
  )
    return nothing;
  const cost = hourCost(pay, rules, country, venueRate);
  if (!cost) return nothing;
  const locale = currentLocale();
  const money = (cents: number) => formatMoney(centsToDecimal(cents), locale);
  const title = pageText("hourCost");
  return html`<wt-sum-lines
    label=${title}
    .lines=${cost.lines.map((line) => ({
      label:
        line.kind === "social_security"
          ? `${pageText("social")}, ${formatPercent(line.basisPoints! / 100, locale)}`
          : pageText(line.kind === "normal" ? "hourlyWage" : "holidays"),
      value: money(line.cents),
    }))}
    .totalLabel=${title}
    .total=${money(cost.totalCents)}
  ></wt-sum-lines>`;
}
