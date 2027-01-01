import {
  keepTimesTogether,
  formatClockTime,
  formatTimeRange,
  formatDayLength,
  formatPercent,
} from "@waitron/shared";
import { getCountryPack } from "@waitron/country-packs";
import { NEUTRAL_WORK_RULES } from "@waitron/country";
import { profileYearLimits } from "../hours-year.js";
import { hoursInYear } from "../work-cost.js";
import { html, nothing } from "lit";
import type { CountryPack, DaysOffPattern, RuleFigures } from "@waitron/country";
import { currentLocale, pickLocale } from "@waitron/dashboard-kit";
import { decimalMark, EMPTY_REQUIRED, parseDecimalInput, type FormFeedback } from "@waitron/ui";
import { hoursText } from "../hours-ui/strings.js";
import { SHOWN_RULES, validNight, validNoticeDays, validStretch } from "../shown-rules.js";
import { contractText } from "./i18n/strings/contract-window.js";
import { contractsText as t } from "./i18n/strings/contracts.js";

const patterns: DaysOffPattern[] = ["two_together", "day_and_half", "two_days", "day_and_half_day"];
const labels = {
  maxPaidYearMinutes: "paidYear",
  makeUpMonths: "givenWithin",
  yearToleranceBasisPoints: "yearPercent",
  maxAdditionalYearBasisPoints: "additionalYear",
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
type CostRules = Pick<
  RuleFigures,
  | "allowanceEnabled"
  | "night"
  | "holidayExtraBasisPoints"
  | "fullTimeYearMinutes"
  | "holidayDays"
  | "publicHolidaysUseLeave"
  | "extraHours"
>;

function costRules({
  allowanceEnabled,
  night,
  holidayExtraBasisPoints,
  fullTimeYearMinutes,
  holidayDays,
  publicHolidaysUseLeave,
  extraHours,
}: CostRules): CostRules {
  return {
    allowanceEnabled,
    night,
    holidayExtraBasisPoints,
    fullTimeYearMinutes,
    holidayDays,
    publicHolidaysUseLeave,
    extraHours,
  };
}

export type RuleDraft = Record<NumberKey, NumericField> &
  CostRules & {
    extraBasisPointsInput?: string | undefined;
    holidayExtraBasisPointsInput?: string | undefined;
    yearInput?: string | undefined;
    daysInput?: string | undefined;
    lastPercentage?: NumericField | undefined;
    monthsInput?: string | undefined;
    backHours?: string | undefined;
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
              key === "maxDaysInRow" || key === "noticeDays" || key === "makeUpMonths"
                ? amount
                : percentage(key)
                  ? amount / 100
                  : Number((amount / 60).toFixed(2)),
            ),
    };
  }
  return {
    ...draft,
    ...costRules(figures),
    allowed: figures.split.allowed,
    daysOff: { on: figures.daysOff !== null, value: figures.daysOff ?? start.daysOff },
  };
}

function percentage(key?: NumberKey | "daysOff") {
  return key === "yearToleranceBasisPoints" || key === "maxAdditionalYearBasisPoints";
}
function monthsValue(value: string) {
  const count = Number(value);
  return /^\d+$/.test(value) && Number.isSafeInteger(count) ? count : undefined;
}
function extraMonths(draft: RuleDraft) {
  return draft.extraHours.kind === "paid" || draft.monthsInput === undefined
    ? draft.extraHours.months
    : monthsValue(draft.monthsInput);
}
function numberValue({ on, value }: NumericField, key?: NumberKey) {
  if (!on) return null;
  const hours = Number(parseDecimalInput(value) ?? NaN);
  if (key === "makeUpMonths") return monthsValue(value);
  if (percentage(key)) {
    const points = Math.round(hours * 100);
    return /^\d+(?:[.,]\d{1,2})?$/.test(value) && Number.isSafeInteger(points) ? points : undefined;
  }
  if (key === "noticeDays") return validNoticeDays(hours) ? hours : undefined;
  if (key === "maxDaysInRow")
    return Number.isInteger(hours) && hours >= 1 && hours <= 14 ? hours : undefined;
  if (key === "maxStretchMinutes") return validStretch(hours * 60) ? hours * 60 : undefined;
  const result = Math.round(hours * 60);
  const most = (key && mostHours[key]) ?? Infinity;
  return hours >= 0 && hours <= most && Number.isSafeInteger(result) ? result : undefined;
}

function backMinutes(draft: RuleDraft) {
  return draft.extraHours.kind === "paid" || draft.backHours === undefined
    ? draft.extraHours.backMinutesPerHour
    : (numberValue({ on: true, value: draft.backHours }) ?? 0);
}

function invalidBackHours(draft: RuleDraft) {
  return backMinutes(draft) < 60;
}

export function extraSummary({ kind, backMinutesPerHour, months }: RuleFigures["extraHours"]) {
  return kind === "paid"
    ? t(kind)
    : [t(kind), formatDayLength(backMinutesPerHour), months + " " + monthUnit(months)].join(" · ");
}

export function extraFields(
  draft: RuleDraft,
  edit: (draft: RuleDraft) => void,
  feedback: FormFeedback,
  custom = false,
) {
  const { extraHours } = draft;
  const key = "backMinutesPerHour";
  const months = draft.monthsInput ?? String(extraHours.months);
  const value = draft.backHours ?? String(Number((extraHours.backMinutesPerHour / 60).toFixed(2)));
  return html`<div class="rule">
      ${custom ? nothing : html`<span>${t("extraHours")}</span>`}
      <wt-segmented-control
        fill
        equal-width
        ?hide-label=${!custom}
        name="extraHours"
        label=${t("extraHours")}
        .options=${(["paid", "time_off", "either"] as const).map((value) => ({ value, label: t(value) }))}
        .value=${extraHours.kind}
        @wt-change=${(event: CustomEvent<{ value: typeof extraHours.kind }>) => {
          event.stopPropagation();
          edit({ ...draft, extraHours: { ...extraHours, kind: event.detail.value } });
        }}
      ></wt-segmented-control>
    </div>
    ${
      extraHours.kind === "paid"
        ? nothing
        : html`<div class="rule">
              ${custom ? nothing : html`<span>${t("backHours")}</span>`}
              <wt-number-stepper
                required
                ?hide-label=${!custom}
                name=${key}
                label=${t("backHours")}
                unit="h"
                .min=${1}
                .step=${0.5}
                .decimalLocale=${currentLocale()}
                .value=${value}
                .decreaseLabel=${(name: string) => t("decrease").replace("{label}", name)}
                .increaseLabel=${(name: string) => t("increase").replace("{label}", name)}
                .error=${invalidBackHours(draft) && (value ? feedback.checksNumber(key) : feedback.attempted) ? (value ? t("atLeastOne") : EMPTY_REQUIRED) : ""}
                @focusout=${() => feedback.leaveNumber(key)}
                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                  event.stopPropagation();
                  feedback.editNumber(key);
                  edit({ ...draft, backHours: event.detail.value });
                }}
              ></wt-number-stepper>
            </div>
            <div class="rule">
              ${custom ? nothing : html`<span>${t("takenWithin")}</span>`}
              <wt-number-stepper
                required
                ?hide-label=${!custom}
                name="months"
                label=${t("takenWithin")}
                .value=${months}
                .min=${0}
                .decimalLocale=${currentLocale()}
                unit=${monthUnit(Number(months))}
                .decreaseLabel=${(name: string) => t("decrease").replace("{label}", name)}
                .increaseLabel=${(name: string) => t("increase").replace("{label}", name)}
                .error=${extraMonths(draft) === undefined && (months ? feedback.checksNumber("months") : feedback.attempted) ? (months ? t("wholeMonths") : EMPTY_REQUIRED) : ""}
                @focusout=${() => feedback.leaveNumber("months")}
                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                  event.stopPropagation();
                  feedback.editNumber("months");
                  edit({ ...draft, monthsInput: event.detail.value });
                }}
              ></wt-number-stepper>
            </div>`
    }`;
}

export function monthUnit(n: number) {
  return t(n === 1 ? "oneMonth" : "manyMonths");
}

export function annualField(
  key: "fullTimeYearMinutes" | "holidayDays",
  draft: RuleDraft,
  edit: (next: RuleDraft) => void,
  feedback: FormFeedback,
  countryCode?: string,
  custom = false,
) {
  const country = getCountryPack(countryCode ?? "")?.work ?? NEUTRAL_WORK_RULES;
  const { holidayDays, fullTimeYearMinutes } = draft;
  const change = (event: CustomEvent<{ value: string }>) => {
    event.stopPropagation();
    feedback.editNumber(key);
    const value = event.detail.value;
    if (key === "holidayDays") {
      const days = Number(parseDecimalInput(value) ?? NaN);
      edit({
        ...draft,
        daysInput: value,
        holidayDays: Number.isSafeInteger(days) && days >= 0 ? days : NaN,
      });
    } else {
      const grouped =
        decimalMark(currentLocale()) === "."
          ? /^([1-9]\d{0,2})[, \u00a0\u202f](\d{3}(?:\.\d{1,2})?)$/
          : /^([1-9]\d{0,2})[. \u00a0\u202f](\d{3}(?:,\d{1,2})?)$/;
      const hours = value.replace(grouped, "$1$2");
      edit({
        ...draft,
        yearInput: value,
        fullTimeYearMinutes: !value
          ? null
          : /^\d+(?:[.,]\d{1,2})?$/.test(hours)
            ? numberValue({ on: true, value: hours }) || NaN
            : NaN,
      });
    }
  };
  if (key === "holidayDays") {
    const label = t(country.leave.countedIn === "calendar_days" ? "calendarDays" : "workingDays");
    const value = draft.daysInput ?? String(holidayDays);
    return html`<div class="rule">
      ${custom ? nothing : html`<span>${label}</span>`}
      <wt-number-stepper
        required
        ?hide-label=${!custom}
        name=${key}
        label=${label}
        .min=${0}
        .step=${1}
        .value=${value}
        unit=${dayUnit(holidayDays)}
        .decimalLocale=${currentLocale()}
        .decreaseLabel=${(name: string) => t("decrease").replace("{label}", name)}
        .increaseLabel=${(name: string) => t("increase").replace("{label}", name)}
        .error=${Number.isNaN(holidayDays) && (value ? feedback.checksNumber(key) : feedback.attempted) ? (value ? t("wholeDays") : EMPTY_REQUIRED) : ""}
        @focusout=${() => feedback.leaveNumber(key)}
        @wt-change=${change}
      ></wt-number-stepper>
    </div>`;
  }
  const estimate = hoursInYear(
    {
      fullTime: true,
      minutesPerWeek: country.fullTimeWeekMinutes,
      figures: { ...country.profileStart, holidayDays, fullTimeYearMinutes: null },
    },
    country,
  );
  return html`<div class="rule">
    ${custom ? nothing : html`<span>${t("yearHours")}</span>`}
    <wt-price-input
      ?hide-label=${!custom}
      name=${key}
      label=${t("yearHours")}
      unit="h"
      fixed-unit
      .decimalLocale=${currentLocale()}
      .value=${draft.yearInput ?? (fullTimeYearMinutes === null ? "" : String(Number((fullTimeYearMinutes / 60).toFixed(2))))}
      .inherited=${{ value: estimate === null ? "" : String(Math.round(estimate / 60)) }}
      .error=${Number.isNaN(fullTimeYearMinutes) && feedback.checksNumber(key) ? t(Number(parseDecimalInput(draft.yearInput ?? "") ?? NaN) <= 0 ? "moreThanZero" : "invalidYear") : ""}
      @focusout=${() => feedback.leaveNumber(key)}
      @wt-change=${change}
    ></wt-price-input>
  </div>`;
}

export function ruleFigures(draft: RuleDraft) {
  if (Number.isNaN(draft.night.extraBasisPoints) || Number.isNaN(draft.holidayExtraBasisPoints))
    return undefined;
  if (Number.isNaN(draft.holidayDays) || Number.isNaN(draft.fullTimeYearMinutes)) return undefined;
  if (draft.daysOff.on && !draft.daysOff.value) return undefined;
  if (invalidBackHours(draft) || nightErrors(draft.night).length) return undefined;
  const months = extraMonths(draft);
  if (months === undefined) return undefined;
  const split: RuleFigures["split"] = {
    allowed: draft.allowed,
    minPartMinutes: null,
    maxPartMinutes: null,
    minGapMinutes: null,
    maxGapMinutes: null,
  };
  const figures: Partial<RuleFigures> & { split: RuleFigures["split"] } = {
    split,
    ...costRules(draft),
    extraHours: { ...draft.extraHours, months, backMinutesPerHour: backMinutes(draft) },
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
  if (extraMonths(draft) === undefined) invalid.push("months");
  if (invalidBackHours(draft)) invalid.push("backMinutesPerHour");
  if (Number.isNaN(draft.holidayDays)) invalid.push("holidayDays");
  if (Number.isNaN(draft.fullTimeYearMinutes)) invalid.push("fullTimeYearMinutes");
  if (Number.isNaN(draft.night.extraBasisPoints)) invalid.push("extraBasisPoints");
  if (Number.isNaN(draft.holidayExtraBasisPoints)) invalid.push("holidayExtraBasisPoints");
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
  labelOverride?: string,
) {
  const field = draft[key];
  if (key === "yearToleranceBasisPoints" || key === "maxAdditionalYearBasisPoints")
    return percentField(key, draft, edit, feedback!, switchLabel);
  const label =
    labelOverride ??
    t(
      key === "maxExtraWeekMinutes" && !switchLabel
        ? "weeklyExtra"
        : key === "daysOff"
          ? key
          : labels[key],
    );
  const stretch = key === "maxStretchMinutes";
  const notice = key === "noticeDays";
  const days = notice || key === "maxDaysInRow";
  const most = key === "daysOff" ? undefined : mostHours[key];
  const refusal =
    key === "makeUpMonths"
      ? t("wholeMonths")
      : most
        ? contractText("range").replace("{max}", String(most))
        : t(
            notice ? "noticeRange" : days ? "dayRange" : stretch ? "stretchRange" : "positiveHours",
          );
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
              unit=${key === "makeUpMonths" ? monthUnit(Number(field.value)) : days ? dayUnit(Number(field.value)) : "h"}
              .min=${days ? 1 : stretch ? 0.5 : 0}
              .max=${notice ? 60 : days ? 14 : stretch ? 24 : (most ?? null)}
              .step=${days || key === "makeUpMonths" ? 1 : 0.5}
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

export function nightSummary(night: RuleFigures["night"], showOff = false) {
  if (nightErrors(night).length) return "";
  if (night.startMinute === 0 && night.endMinute === 0) return t("off");
  const range = keepTimesTogether(
    formatTimeRange(clock(night.startMinute), clock(night.endMinute)),
  );
  const parts = [range];
  if (night.warn) parts.push(t("warns"));
  if (night.extraBasisPoints !== null && Number.isFinite(night.extraBasisPoints))
    parts.push(t("moreNight").replace("{amount}", premiumText(night.extraBasisPoints)));
  else if (showOff) parts.push(t("noExtra"));
  return parts.join(" · ");
}

export function nightFields(
  draft: RuleDraft,
  edit: (next: RuleDraft) => void,
  feedback: FormFeedback,
  holiday: ReturnType<typeof premiumField> | typeof nothing = nothing,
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
    <div class=${holiday === nothing ? "fields" : ""}>
      ${premiumField("extraBasisPoints", draft, edit, feedback, undefined, holiday === nothing)}
      ${holiday}
      <div class="rule">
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
      </div>
    </div>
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
  if (base.allowanceEnabled !== edited.allowanceEnabled)
    result.allowanceEnabled = edited.allowanceEnabled;
  if (extraMonths(base) !== extraMonths(edited)) result.monthsInput = edited.monthsInput;
  if (base.publicHolidaysUseLeave !== edited.publicHolidaysUseLeave)
    result.publicHolidaysUseLeave = edited.publicHolidaysUseLeave;
  if (base.holidayDays !== edited.holidayDays) {
    result.holidayDays = edited.holidayDays;
    result.daysInput = edited.daysInput;
  }
  if (base.fullTimeYearMinutes !== edited.fullTimeYearMinutes) {
    result.fullTimeYearMinutes = edited.fullTimeYearMinutes;
    result.yearInput = edited.yearInput;
  }
  if (base.holidayExtraBasisPoints !== edited.holidayExtraBasisPoints) {
    result.holidayExtraBasisPoints = edited.holidayExtraBasisPoints;
    result.holidayExtraBasisPointsInput = edited.holidayExtraBasisPointsInput;
  }
  if (edited.night.extraBasisPoints !== base.night.extraBasisPoints)
    result.extraBasisPointsInput = edited.extraBasisPointsInput;
  const { kind } = edited.extraHours;
  const chosen = kind === base.extraHours.kind ? target.extraHours.kind : kind;
  const changedBack = chosen !== "paid" && backMinutes(edited) !== backMinutes(base);
  if (changedBack) result.backHours = edited.backHours;
  result.extraHours = {
    ...target.extraHours,
    kind: chosen,
    backMinutesPerHour: changedBack
      ? edited.extraHours.backMinutesPerHour
      : target.extraHours.backMinutesPerHour,
  };
  if (
    (edited.daysOff.on ? edited.daysOff.value : null) !==
    (base.daysOff.on ? base.daysOff.value : null)
  )
    result.daysOff = edited.daysOff;
  result.night = {
    ...target.night,
    extraBasisPoints:
      edited.night.extraBasisPoints === base.night.extraBasisPoints
        ? target.night.extraBasisPoints
        : edited.night.extraBasisPoints,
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
    result.night = { ...edited.night, extraBasisPoints: result.night.extraBasisPoints };
  if (base.allowed !== edited.allowed) result.allowed = edited.allowed;
  for (const key of Object.keys(labels) as NumberKey[]) {
    if (isSplitLimit(key) && !edited.allowed) continue;
    if (numberValue(edited[key], key) !== numberValue(base[key], key)) result[key] = edited[key];
  }
  return result;
}

export function holidayWarning(
  pack: CountryPack | undefined,
  kind: RuleFigures["extraHours"]["kind"],
  amount: number | null,
) {
  const minimum = pack?.work?.publicHolidayMinimumBasisPoints;
  const words = pack?.holidayPayWarning;
  if (!words || minimum == null || kind !== "paid" || (amount ?? 0) >= minimum) return;
  const required = formatPercent(minimum / 100, currentLocale());
  const note = pickLocale(words.note).replace("{minimum}", required);
  return {
    note,
    summary:
      amount === null
        ? note
        : pickLocale(words.summary)
            .replace("{minimum}", required)
            .replace("{amount}", formatPercent(amount / 100, currentLocale())),
  };
}

export function premiumText(amount: number | null) {
  return amount === null ? t("noExtra") : formatPercent(amount / 100, currentLocale());
}

function warningFor(draft: RuleDraft, countryCode?: string) {
  return holidayWarning(
    getCountryPack(countryCode ?? ""),
    draft.extraHours.kind,
    Number.isNaN(draft.holidayExtraBasisPoints) ? null : draft.holidayExtraBasisPoints,
  );
}

export function premiumSummary(draft: RuleDraft, countryCode?: string) {
  const amount = draft.holidayExtraBasisPoints;
  const warning = warningFor(draft, countryCode);
  const holiday = warning
    ? html`<span style="color:var(--wt-color-warning)">${warning.summary}</span>`
    : amount !== null && Number.isFinite(amount)
      ? t("moreHoliday").replace("{amount}", premiumText(amount))
      : draft.night.extraBasisPoints === null
        ? t("noExtra").toLocaleLowerCase(currentLocale())
        : "";
  const night = nightSummary(draft.night);
  return html`<span slot="summary">${night}${night && holiday ? " · " : ""}${holiday}</span>`;
}

export function premiumField(
  key: "extraBasisPoints" | "holidayExtraBasisPoints",
  draft: RuleDraft,
  edit: (next: RuleDraft) => void,
  feedback: FormFeedback,
  countryCode?: string,
  custom = false,
) {
  const holiday = key === "holidayExtraBasisPoints";
  const label = t(holiday ? "holidayPay" : "nightPay");
  const amount = holiday ? draft.holidayExtraBasisPoints : draft.night.extraBasisPoints;
  const value =
    (holiday ? draft.holidayExtraBasisPointsInput : draft.extraBasisPointsInput) ??
    (amount === null ? "" : String(amount / 100));
  const warning = holiday && warningFor(draft, countryCode);
  const change = (input: string | null) => {
    feedback.editNumber(key);
    const points = Math.round(Number(parseDecimalInput(input ?? "")) * 100);
    const next =
      input === null
        ? null
        : /^\d+(?:[.,]\d{1,2})?$/.test(input) && Number.isSafeInteger(points)
          ? points
          : NaN;
    edit(
      holiday
        ? { ...draft, holidayExtraBasisPoints: next, holidayExtraBasisPointsInput: input ?? value }
        : {
            ...draft,
            night: { ...draft.night, extraBasisPoints: next },
            extraBasisPointsInput: input ?? value,
          },
    );
  };
  return html`<div class="rule">
    <wt-switch
      name=${key}
      label=${label}
      .checked=${amount !== null}
      @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
        event.stopPropagation();
        change(event.detail.checked ? value : null);
      }}
    ></wt-switch>
    ${
      amount === null
        ? nothing
        : html`<wt-price-input
            required
            ?hide-label=${!custom}
            fixed-unit
            unit="%"
            name=${key}
            label=${custom ? t("percentage") : label}
            .value=${value}
            .decimalLocale=${currentLocale()}
            .error=${Number.isNaN(amount) && (value ? feedback.checksNumber(key) : feedback.attempted) ? (value ? t("premiumRange") : EMPTY_REQUIRED) : ""}
            @focusout=${() => feedback.leaveNumber(key)}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              event.stopPropagation();
              change(event.detail.value);
            }}
          ></wt-price-input>`
    }
    ${warning ? html`<span role="status" style="grid-column:1/-1;color:var(--wt-color-warning);font-size:var(--wt-font-size-sm)">${warning.note}</span>` : nothing}
  </div>`;
}

export function holidaySwitch(draft: RuleDraft, edit: (next: RuleDraft) => void) {
  return html`<div class="rule">
    <wt-switch
      name="publicHolidaysUseLeave"
      label=${t("publicHolidaysUseLeave")}
      .checked=${draft.publicHolidaysUseLeave}
      @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
        event.stopPropagation();
        edit({ ...draft, publicHolidaysUseLeave: event.detail.checked });
      }}
    ></wt-switch>
  </div>`;
}

export function profileAllowance(draft: RuleDraft, code?: string) {
  const country = getCountryPack(code ?? "")?.work ?? NEUTRAL_WORK_RULES;
  const figures = {
    ...country.profileStart,
    ...costRules(draft),
    yearToleranceBasisPoints:
      numberValue(draft.yearToleranceBasisPoints, "yearToleranceBasisPoints") ?? null,
  };
  const limits = profileYearLimits(
    { fullTime: true, minutesPerWeek: country.fullTimeWeekMinutes, figures },
    country,
  );
  return {
    ...limits,
    on: limits.inScope && draft.allowanceEnabled !== false && draft.yearToleranceBasisPoints.on,
  };
}
export function settledPercentage(draft: RuleDraft) {
  const field = draft.yearToleranceBasisPoints;
  return numberValue(field, "yearToleranceBasisPoints") === undefined
    ? (draft.lastPercentage ?? { on: false, value: "" })
    : field;
}
export function percentField(
  key: "yearToleranceBasisPoints" | "maxAdditionalYearBasisPoints",
  draft: RuleDraft,
  edit: (draft: RuleDraft) => void,
  feedback: FormFeedback,
  custom?: string,
  allowance?: ReturnType<typeof profileAllowance>,
  countryCode?: string,
) {
  const first = key === "yearToleranceBasisPoints";
  const field = draft[key];
  const local = !first && !custom && getCountryPack(countryCode ?? "")?.additionalYearLabel;
  const label = local ? pickLocale(local) : t(first && !custom ? "firstBack" : labels[key]);
  const hours = (allowance?.shortfallMinutes ?? 0) / 60;
  const on = allowance?.on ?? field.on;
  const short = allowance && !on;
  const change = (patch: Partial<NumericField>) => {
    const next = { ...field, ...patch };
    if (first && !custom && numberValue(next, key) === undefined) {
      edit({
        ...draft,
        lastPercentage: numberValue(field, key) === undefined ? draft.lastPercentage : field,
        yearToleranceBasisPoints: next,
      });
    } else edit({ ...draft, [key]: next });
  };
  const toggle = html`<wt-switch
    name=${key}
    label=${custom ?? label}
    .checked=${on}
    @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
      event.stopPropagation();
      const checked = event.detail.checked;
      if (first && !custom)
        edit({
          ...draft,
          allowanceEnabled: checked ? null : false,
          yearToleranceBasisPoints: checked ? { ...field, on: true } : settledPercentage(draft),
        });
      else change({ on: checked });
    }}
  ></wt-switch>`;
  const input = html`<div class="share">
    ${allowance && on ? html`<span>${t("upToYear")}</span>` : nothing}
    <wt-price-input
      ?required=${!short}
      ?hide-label=${!custom}
      name=${key}
      label=${short ? t("makeUpLimit") : custom ? t("percentage") : label}
      fixed-unit
      unit="%"
      .value=${field.on ? field.value : ""}
      .decimalLocale=${currentLocale()}
      .error=${numberValue(field, key) === undefined && (field.value ? feedback.checksNumber(key) : feedback.attempted) ? (field.value ? t("premiumRange") : EMPTY_REQUIRED) : ""}
      @focusout=${() => feedback.leaveNumber(key)}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        feedback.editNumber(key);
        change({ value: event.detail.value, on: !short || !!event.detail.value });
      }}
    ></wt-price-input>
    ${custom ? nothing : !first ? html`<span>${t("contractShare")}</span>` : hours ? html`<span>${hours} h</span>` : nothing}
  </div>`;
  return html`
    ${allowance && !allowance.inScope ? nothing : html`<div class="rule">${toggle}${on ? input : nothing}</div>`}
    ${short ? html`<div class="rule"><span>${t("makeUpLimit")}</span>${input}</div>` : nothing}
  `;
}

export const yearlyLabels = {
  allowanceEnabled: "allowance",
  yearToleranceBasisPoints: "yearPercent",
  maxAdditionalYearBasisPoints: "additionalYear",
  makeUpMonths: "annualMonths",
  maxPaidYearMinutes: "annualPaid",
} as const;
export function additionalLabel(code?: string) {
  const local = getCountryPack(code ?? "")?.additionalYearLabel;
  return t("annualPart").replace("{limit}", local ? pickLocale(local) : t("additionalYear"));
}
export function yearlyText(key: keyof typeof yearlyLabels, values: Partial<RuleFigures>) {
  if (key === "allowanceEnabled")
    return t(values[key] == null ? "automatic" : values[key] ? "yes" : "no");
  if (key === "yearToleranceBasisPoints" || key === "maxAdditionalYearBasisPoints")
    return values[key] == null ? t("off") : formatPercent(values[key] / 100, currentLocale());
  if (key === "makeUpMonths")
    return values[key] == null ? t("off") : values[key] + " " + monthUnit(values[key]);
  return values[key] == null ? t("off") : formatDayLength(values[key], currentLocale());
}
