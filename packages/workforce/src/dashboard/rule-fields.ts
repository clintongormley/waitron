import { formatDayLength } from "@waitron/shared";
import { html, nothing } from "lit";
import type { DaysOffPattern, RuleFigures } from "@waitron/country";
import { currentLocale } from "@waitron/dashboard-kit";
import { EMPTY_REQUIRED, parseDecimalInput, type FormFeedback } from "@waitron/ui";
import { SHOWN_RULES } from "../shown-rules.js";
import { contractText } from "./i18n/strings/contract-window.js";
import { contractsText as t } from "./i18n/strings/contracts.js";

const patterns: DaysOffPattern[] = ["two_together", "day_and_half", "two_days", "day_and_half_day"];
const labels = {
  maxDayMinutes: "dayLimit",
  maxWeekMinutes: "week",
  maxExtraWeekMinutes: "extraLimit",
  minRestMinutes: "rest",
  maxDaysInRow: "maxDaysInRow",
  minPartMinutes: "shortPart",
  maxPartMinutes: "longPart",
  minGapMinutes: "shortGap",
  maxGapMinutes: "longGap",
} as const;
type NumberKey = keyof typeof labels;
const mostHours: Partial<Record<NumberKey, number>> = {
  maxDayMinutes: 24,
  maxWeekMinutes: 168,
  minRestMinutes: 24,
};
type NumericField = { on: boolean; value: string };
export type RuleDraft = Record<NumberKey, NumericField> & {
  allowed: boolean;
  daysOff: { on: boolean; value: DaysOffPattern | null };
};

export function ruleDraft(figures: RuleFigures, start: RuleFigures): RuleDraft {
  const values = { ...figures, ...figures.split };
  const defaults = { ...start, ...start.split };
  const draft = {} as Record<NumberKey, NumericField>;
  for (const key of Object.keys(labels) as NumberKey[]) {
    const amount = values[key] ?? defaults[key];
    draft[key] = {
      on: values[key] !== null,
      value:
        amount === null
          ? ""
          : String(key === "maxDaysInRow" ? amount : Number((amount / 60).toFixed(2))),
    };
  }
  return {
    ...draft,
    allowed: figures.split.allowed,
    daysOff: { on: figures.daysOff !== null, value: figures.daysOff ?? start.daysOff },
  };
}

function numberValue({ on, value }: NumericField, key?: NumberKey) {
  if (!on) return null;
  const hours = Number(parseDecimalInput(value) ?? NaN);
  if (key === "maxDaysInRow")
    return Number.isInteger(hours) && hours >= 1 && hours <= 14 ? hours : undefined;
  const result = Math.round(hours * 60);
  const most = (key && mostHours[key]) ?? Infinity;
  return hours >= 0 && hours <= most && Number.isSafeInteger(result) ? result : undefined;
}

export function ruleFigures(draft: RuleDraft) {
  if (draft.daysOff.on && !draft.daysOff.value) return undefined;
  const split: RuleFigures["split"] = {
    allowed: draft.allowed,
    minPartMinutes: null,
    maxPartMinutes: null,
    minGapMinutes: null,
    maxGapMinutes: null,
  };
  const figures: Partial<RuleFigures> & { split: RuleFigures["split"] } = {
    split,
    daysOff: draft.daysOff.on ? draft.daysOff.value : null,
  };
  for (const key of Object.keys(labels) as NumberKey[]) {
    if (isSplitLimit(key) && !draft.allowed) continue;
    const value = numberValue(draft[key], key);
    if (value === undefined) return undefined;
    if (isSplitLimit(key)) split[key] = value;
    else if (SHOWN_RULES.includes(key)) figures[key] = value;
  }
  return figures;
}

export function invalidFields(draft: RuleDraft) {
  const invalid: string[] = (Object.keys(labels) as NumberKey[]).filter(
    (key) => (draft.allowed || !isSplitLimit(key)) && numberValue(draft[key], key) === undefined,
  );
  if (draft.daysOff.on && !draft.daysOff.value) invalid.push("daysOff");
  return invalid;
}

function dayUnit(days: number) {
  return t(days === 1 ? "day" : "days");
}

export function runLimit(days: number | null | undefined) {
  return days == null ? t("off") : String(days) + " " + dayUnit(days);
}

export function ruleField(
  key: NumberKey | "daysOff",
  draft: RuleDraft,
  edit: (next: RuleDraft) => void,
  feedback?: FormFeedback,
  switchLabel?: string,
  fieldLabel?: string,
) {
  const field = draft[key];
  const label = t(key === "daysOff" ? key : labels[key]);
  const days = key === "maxDaysInRow";
  const most = key === "daysOff" ? undefined : mostHours[key];
  const refusal = most
    ? contractText("range").replace("{max}", String(most))
    : t(days ? "dayRange" : "positiveHours");
  const change = (patch: { on: boolean } | { value: string }) =>
    edit({ ...draft, [key]: { ...field, ...patch } });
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
        ? key === "daysOff"
          ? html`<wt-combobox
              required
              preserve-order
              search="never"
              name="daysOff"
              label=${label}
              ?hide-label=${!switchLabel}
              .options=${patterns.map((value) => ({ value, label: t(value) }))}
              .value=${field.value ?? ""}
              .error=${feedback?.attempted && !field.value ? EMPTY_REQUIRED : ""}
              @wt-change=${(event: CustomEvent<{ value: DaysOffPattern }>) => {
                event.stopPropagation();
                change({ value: event.detail.value });
              }}
            ></wt-combobox>`
          : html`<wt-number-stepper
              .error=${(field.value ? feedback?.checksNumber(key) : feedback?.attempted) && numberValue(draft[key], key) === undefined ? (field.value ? refusal : EMPTY_REQUIRED) : ""}
              @focusout=${() => feedback?.leaveNumber(key)}
              required
              ?hide-label=${!switchLabel}
              name=${key}
              label=${fieldLabel ?? label}
              unit=${days ? dayUnit(Number(field.value)) : "h"}
              .min=${days ? 1 : 0}
              .max=${days ? 14 : (most ?? null)}
              .step=${days ? 1 : 0.5}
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

function isSplitLimit(key: NumberKey): key is (typeof splitKeys)[number] {
  return splitKeys.some((limit) => limit === key);
}

function range(low: NumericField, high: NumericField) {
  const min = numberValue(low);
  const max = numberValue(high);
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
    ${draft.allowed ? splitKeys.map((key) => ruleField(key, draft, edit, feedback)) : nothing}
  `;
}

// A change of date carries edits onto the rules already in force there.
export function carryEdits(base: RuleDraft, edited: RuleDraft, target: RuleDraft) {
  const result = { ...target };
  if (
    (edited.daysOff.on ? edited.daysOff.value : null) !==
    (base.daysOff.on ? base.daysOff.value : null)
  )
    result.daysOff = edited.daysOff;
  if (base.allowed !== edited.allowed) result.allowed = edited.allowed;
  for (const key of Object.keys(labels) as NumberKey[]) {
    if (isSplitLimit(key) && !edited.allowed) continue;
    if (numberValue(edited[key], key) !== numberValue(base[key], key)) result[key] = edited[key];
  }
  return result;
}
