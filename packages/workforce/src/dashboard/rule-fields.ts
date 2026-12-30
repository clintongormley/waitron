import { html, nothing } from "lit";
import type { RuleFigures } from "@waitron/country";
import { currentLocale } from "@waitron/dashboard-kit";
import { parseDecimalInput } from "@waitron/ui";
import { SHOWN_RULES } from "../shown-rules.js";
import { contractsText as t } from "./i18n/strings/contracts.js";

const labels = {
  maxDayMinutes: "dayLimit",
  maxWeekMinutes: "week",
  maxExtraWeekMinutes: "extraLimit",
  minRestMinutes: "rest",
  minPartMinutes: "shortPart",
  maxPartMinutes: "longPart",
  minGapMinutes: "shortGap",
  maxGapMinutes: "longGap",
} as const;
type HourKey = keyof typeof labels;
type Hour = { on: boolean; value: string };
export type RuleDraft = Record<HourKey, Hour> & { allowed: boolean };

export function ruleDraft(figures: RuleFigures, start: RuleFigures): RuleDraft {
  const values = { ...figures, ...figures.split };
  const defaults = { ...start, ...start.split };
  const draft = {} as Record<HourKey, Hour>;
  for (const key of Object.keys(labels) as HourKey[]) {
    const minutes = values[key] ?? defaults[key];
    draft[key] = {
      on: values[key] !== null,
      value: minutes === null ? "" : String(Number((minutes / 60).toFixed(2))),
    };
  }
  return { ...draft, allowed: figures.split.allowed };
}

function minutes({ on, value }: Hour) {
  if (!on) return null;
  const hours = Number(parseDecimalInput(value) ?? NaN);
  const result = Math.round(hours * 60);
  return hours >= 0 && Number.isSafeInteger(result) ? result : undefined;
}

export function ruleFigures(draft: RuleDraft) {
  const split: RuleFigures["split"] = {
    allowed: draft.allowed,
    minPartMinutes: null,
    maxPartMinutes: null,
    minGapMinutes: null,
    maxGapMinutes: null,
  };
  const figures: Partial<RuleFigures> & { split: RuleFigures["split"] } = { split };
  for (const key of Object.keys(labels) as HourKey[]) {
    const value = minutes(draft[key]);
    if (value === undefined) return undefined;
    if (
      key === "minPartMinutes" ||
      key === "maxPartMinutes" ||
      key === "minGapMinutes" ||
      key === "maxGapMinutes"
    )
      split[key] = value;
    else if (SHOWN_RULES.includes(key)) figures[key] = value;
  }
  return figures;
}

export function hourRule(key: HourKey, draft: RuleDraft, edit: (next: RuleDraft) => void) {
  const field = draft[key];
  const label = t(labels[key]);
  const change = (patch: Partial<Hour>) => edit({ ...draft, [key]: { ...field, ...patch } });
  return html`<div class="rule">
    <wt-switch
      name=${key}
      label=${label}
      .checked=${field.on}
      @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
        event.stopPropagation();
        change({ on: event.detail.checked });
      }}
    ></wt-switch>
    ${
      field.on
        ? html`<wt-number-stepper
            required
            hide-label
            name=${key}
            label=${label}
            unit="h"
            .step=${0.5}
            .decimalLocale=${currentLocale()}
            .value=${field.value}
            .decreaseLabel=${(name: string) => t("decrease").replace("{label}", name)}
            .increaseLabel=${(name: string) => t("increase").replace("{label}", name)}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              event.stopPropagation();
              change({ value: event.detail.value });
            }}
          ></wt-number-stepper>`
        : nothing
    }
  </div>`;
}
