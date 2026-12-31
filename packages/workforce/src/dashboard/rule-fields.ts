import {
  keepTimesTogether,
  formatClockTime,
  formatTimeRange,
  formatDayLength,
} from "@waitron/shared";
import { html, nothing } from "lit";
import type { DaysOffPattern, RuleFigures } from "@waitron/country";
import { currentLocale } from "@waitron/dashboard-kit";
import { EMPTY_REQUIRED, parseDecimalInput, type FormFeedback } from "@waitron/ui";
import { hoursText } from "../hours-ui/strings.js";
import { SHOWN_RULES, validNight, validNoticeDays, validStretch } from "../shown-rules.js";
import { contractText } from "./i18n/strings/contract-window.js";
import { contractsText as t } from "./i18n/strings/contracts.js";

const patterns: DaysOffPattern[] = ["two_together", "day_and_half", "two_days", "day_and_half_day"];
const labels = {
  maxDayMinutes: "dayLimit",
  maxWeekMinutes: "week",
  maxExtraWeekMinutes: "extraLimit",
  minRestMinutes: "rest",
  noticeDays: "noticeSwitch",
  maxDaysInRow: "maxDaysInRow",
  maxStretchMinutes: "stretch",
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
  night: RuleFigures["night"];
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
          : String(
              key === "maxDaysInRow" || key === "noticeDays"
                ? amount
                : Number((amount / 60).toFixed(2)),
            ),
    };
  }
  return {
    ...draft,
    night: figures.night,
    allowed: figures.split.allowed,
    daysOff: { on: figures.daysOff !== null, value: figures.daysOff ?? start.daysOff },
  };
}

function numberValue({ on, value }: NumericField, key?: NumberKey) {
  if (!on) return null;
  const hours = Number(parseDecimalInput(value) ?? NaN);
  if (key === "noticeDays") return validNoticeDays(hours) ? hours : undefined;
  if (key === "maxDaysInRow")
    return Number.isInteger(hours) && hours >= 1 && hours <= 14 ? hours : undefined;
  if (key === "maxStretchMinutes") return validStretch(hours * 60) ? hours * 60 : undefined;
  const result = Math.round(hours * 60);
  const most = (key && mostHours[key]) ?? Infinity;
  return hours >= 0 && hours <= most && Number.isSafeInteger(result) ? result : undefined;
}

export function ruleFigures(draft: RuleDraft) {
  if (draft.daysOff.on && !draft.daysOff.value) return undefined;
  if (nightErrors(draft.night).length) return undefined;
  const split: RuleFigures["split"] = {
    allowed: draft.allowed,
    minPartMinutes: null,
    maxPartMinutes: null,
    minGapMinutes: null,
    maxGapMinutes: null,
  };
  const figures: Partial<RuleFigures> & { split: RuleFigures["split"] } = {
    split,
    night: draft.night,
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
  invalid.push(...nightErrors(draft.night));
  return invalid;
}

function dayUnit(days: number) {
  return t(days === 1 ? "day" : "days");
}

export function runLimit(days: number | null | undefined) {
  return days == null ? t("off") : String(days) + " " + dayUnit(days);
}

export function noticeSummary(days: number | null | undefined) {
  if (days === undefined) return "";
  if (days === null) return t("notChecked");
  return days === 1 ? t("oneDay") : t("leastDays").replace("{days}", String(days));
}

export function noticeCard(
  draft: RuleDraft,
  edit: (next: RuleDraft) => void,
  feedback: FormFeedback,
) {
  return html`<wt-disclosure
    card
    heading=${t("noticeTitle")}
    summary=${noticeSummary(numberValue(draft.noticeDays, "noticeDays"))}
  >
    ${ruleField("noticeDays", draft, edit, feedback)}
  </wt-disclosure>`;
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
  const stretch = key === "maxStretchMinutes";
  const notice = key === "noticeDays";
  const days = notice || key === "maxDaysInRow";
  const most = key === "daysOff" ? undefined : mostHours[key];
  const refusal = most
    ? contractText("range").replace("{max}", String(most))
    : t(notice ? "noticeRange" : days ? "dayRange" : stretch ? "stretchRange" : "positiveHours");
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
              .min=${days ? 1 : stretch ? 0.5 : 0}
              .max=${notice ? 60 : days ? 14 : stretch ? 24 : (most ?? null)}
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

const ends = ["startMinute", "endMinute"] as const;
function nightErrors(night: RuleFigures["night"]) {
  const missing = ends.filter((key) => !Number.isFinite(night[key]));
  return missing.length || validNight(night) ? missing : ["endMinute"];
}

const clock = (minute: number) =>
  Number.isFinite(minute) ? formatClockTime(minute * 60000, "UTC") : "";

export function nightSummary(night: RuleFigures["night"]) {
  if (nightErrors(night).length) return "";
  if (night.startMinute === 0 && night.endMinute === 0) return t("off");
  const range = keepTimesTogether(
    formatTimeRange(clock(night.startMinute), clock(night.endMinute)),
  );
  return night.warn ? range + " · " + t("warns") : range;
}

export function nightFields(
  draft: RuleDraft,
  edit: (next: RuleDraft) => void,
  feedback: FormFeedback,
) {
  const { night } = draft;
  const change = (patch: Partial<typeof night>) =>
    edit({ ...draft, night: { ...night, ...patch } });
  return html`<div class="fields">
    <div role="group" aria-label=${t("night")} class="two night-times">
      ${ends.map(
        (key) =>
          html`<wt-input
            type="time"
            required
            name=${key}
            label=${t(key)}
            .value=${clock(night[key])}
            .badInputMessage=${hoursText(currentLocale(), "attendance.time_required")}
            @focusout=${() => feedback.leaveNumber("night")}
            .error=${feedback.checksNumber("night") && nightErrors(night).includes(key) ? (Number.isFinite(night[key]) ? t("sameTime") : EMPTY_REQUIRED) : ""}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              event.stopPropagation();
              feedback.editNumber("night");
              const [hour, minute] = event.detail.value.split(":");
              change({ [key]: Number(hour) * 60 + Number(minute) });
            }}
          ></wt-input>`,
      )}
    </div>
    <wt-switch
      name="warn"
      label=${t("warn")}
      .checked=${night.warn}
      @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
        event.stopPropagation();
        feedback.editNumber("night");
        feedback.leaveNumber("night");
        change({ warn: event.detail.checked });
      }}
    ></wt-switch>
  </div>`;
}

export function openInvalidRules(root: ParentNode, rules: RuleDraft) {
  for (const key of invalidFields(rules)) {
    const card = root.querySelector('[name="' + key + '"]')?.closest("wt-disclosure");
    if (card) card.open = true;
  }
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
  result.night = {
    ...target.night,
    startMinute:
      edited.night.startMinute === base.night.startMinute
        ? target.night.startMinute
        : edited.night.startMinute,
    endMinute:
      edited.night.endMinute === base.night.endMinute
        ? target.night.endMinute
        : edited.night.endMinute,
    warn: edited.night.warn === base.night.warn ? target.night.warn : edited.night.warn,
  };
  if (!validNight(result.night))
    result.night = { ...edited.night, extraBasisPoints: target.night.extraBasisPoints };
  if (base.allowed !== edited.allowed) result.allowed = edited.allowed;
  for (const key of Object.keys(labels) as NumberKey[]) {
    if (isSplitLimit(key) && !edited.allowed) continue;
    if (numberValue(edited[key], key) !== numberValue(base[key], key)) result[key] = edited[key];
  }
  return result;
}
