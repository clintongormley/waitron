import { formatDayLength } from "@waitron/shared";
import { html, nothing } from "lit";
import type { RuleFigures } from "@waitron/country";
import { currentLocale } from "@waitron/dashboard-kit";
import { EMPTY_REQUIRED, parseDecimalInput, type FormFeedback } from "@waitron/ui";
import { SHOWN_RULES } from "../shown-rules.js";
import { contractText } from "./i18n/strings/contract-window.js";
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
const mostHours: Partial<Record<HourKey, number>> = {
  maxDayMinutes: 24,
  maxWeekMinutes: 168,
  minRestMinutes: 24,
};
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

function minutes({ on, value }: Hour, key?: HourKey) {
  if (!on) return null;
  const hours = Number(parseDecimalInput(value) ?? NaN);
  const result = Math.round(hours * 60);
  const most = ((key && mostHours[key]) ?? Infinity) * 60;
  return hours >= 0 && result <= most && Number.isSafeInteger(result) ? result : undefined;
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
    if (isSplitLimit(key) && !draft.allowed) continue;
    const value = minutes(draft[key], key);
    if (value === undefined) return undefined;
    if (isSplitLimit(key)) split[key] = value;
    else if (SHOWN_RULES.includes(key)) figures[key] = value;
  }
  return figures;
}

export function invalidHours(draft: RuleDraft) {
  return (Object.keys(labels) as HourKey[]).filter(
    (key) => (draft.allowed || !isSplitLimit(key)) && minutes(draft[key], key) === undefined,
  );
}

export function hourRule(
  key: HourKey,
  draft: RuleDraft,
  edit: (next: RuleDraft) => void,
  feedback?: FormFeedback,
  switchLabel?: string,
  fieldLabel?: string,
) {
  const field = draft[key];
  const label = t(labels[key]);
  const most = mostHours[key];
  const refusal = most ? contractText("range").replace("{max}", String(most)) : t("positiveHours");
  const change = (patch: Partial<Hour>) => edit({ ...draft, [key]: { ...field, ...patch } });
  return html`<div class="rule">
    <wt-switch
      name=${key}
      label=${switchLabel ?? label}
      .checked=${field.on}
      @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
        event.stopPropagation();
        change({ on: event.detail.checked });
      }}
    ></wt-switch>
    ${
      field.on
        ? html`<wt-number-stepper
            .error=${(field.value ? feedback?.checksNumber(key) : feedback?.attempted) && minutes(field, key) === undefined ? (field.value ? refusal : EMPTY_REQUIRED) : ""}
            @focusout=${() => feedback?.leaveNumber(key)}
            required
            ?hide-label=${!switchLabel}
            name=${key}
            label=${fieldLabel ?? label}
            unit="h"
            .step=${0.5}
            .max=${most ?? null}
            .decimalLocale=${currentLocale()}
            .value=${field.value}
            .decreaseLabel=${(name: string) => t("decrease").replace("{label}", name)}
            .increaseLabel=${(name: string) => t("increase").replace("{label}", name)}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              event.stopPropagation();
              feedback?.editNumber(key);
              change({ value: event.detail.value });
            }}
          ></wt-number-stepper>`
        : nothing
    }
  </div>`;
}

const splitKeys = ["minPartMinutes", "maxPartMinutes", "minGapMinutes", "maxGapMinutes"] as const;

function isSplitLimit(key: HourKey): key is (typeof splitKeys)[number] {
  return splitKeys.some((limit) => limit === key);
}

function range(low: Hour, high: Hour) {
  const min = minutes(low);
  const max = minutes(high);
  if (min === undefined || max === undefined) return undefined;
  if (min === null && max === null) return "";
  return t(min === null ? "upperBound" : max === null ? "lowerBound" : "bothBounds")
    .replace("{min}", formatDayLength(min ?? 0))
    .replace("{max}", formatDayLength(max ?? 0));
}

export function splitSummary(draft: RuleDraft) {
  if (!draft.allowed) return t("forbidden");
  const parts = range(draft.minPartMinutes, draft.maxPartMinutes);
  const gap = range(draft.minGapMinutes, draft.maxGapMinutes);
  if (parts === undefined || gap === undefined) return "";
  const limits = [parts, gap && t("gapRange").replace("{range}", gap)].filter(Boolean).join(", ");
  return limits ? t("limited").replace("{limits}", limits) : t("unlimited");
}

export function splitCard(
  draft: RuleDraft,
  edit: (next: RuleDraft) => void,
  feedback?: FormFeedback,
) {
  return html`<wt-disclosure card heading=${t("splitTitle")} summary=${splitSummary(draft)}>
    ${splitFields(draft, edit, feedback)}
  </wt-disclosure>`;
}
export function splitFields(
  draft: RuleDraft,
  edit: (next: RuleDraft) => void,
  feedback?: FormFeedback,
) {
  return html`
    <div class="rule">
      <wt-switch
        name="allowed"
        label=${t("splitSwitch")}
        .checked=${draft.allowed}
        @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
          event.stopPropagation();
          edit({ ...draft, allowed: event.detail.checked });
        }}
      ></wt-switch>
    </div>
    ${draft.allowed ? splitKeys.map((key) => hourRule(key, draft, edit, feedback)) : nothing}
  `;
}

// A change of date carries edits onto the rules already in force there.
export function carryEdits(base: RuleDraft, edited: RuleDraft, target: RuleDraft) {
  const result = { ...target };
  if (base.allowed !== edited.allowed) result.allowed = edited.allowed;
  for (const key of Object.keys(labels) as HourKey[]) {
    if (isSplitLimit(key) && !edited.allowed) continue;
    if (minutes(edited[key]) !== minutes(base[key])) result[key] = edited[key];
  }
  return result;
}
