import { html, nothing } from "lit";
import { getCountryPack } from "@waitron/country-packs";
import { NEUTRAL_WORK_RULES, type RuleFigures } from "@waitron/country";
import { currentLocale } from "@waitron/dashboard-kit";
import { formatAbsoluteDate } from "@waitron/shared";
import { EMPTY_REQUIRED, type FormFeedback } from "@waitron/ui";
import { defaultDay, latest, runsOf } from "../contract-hours.js";
import { lastDay } from "../hours-owed.js";
import type { ContractDraft } from "../contract-draft.js";
import type { ContractData } from "./contract-query.js";
import { hoursText } from "../hours-ui/strings.js";
import { contractsText as shared } from "./i18n/strings/contracts.js";
import { contractText as t } from "./i18n/strings/contract-window.js";

type Fields = Partial<
  Record<
    "countFrom" | "workedHours" | "holidayDays" | "owedHours" | "owedMinutes" | "owedBy",
    string
  >
>;
export type Earlier = Omit<Fields, "owedBy"> & { owedBy?: string | null };
type Input = { starts: string; index: number; contracts: ContractDraft[]; earlier?: Earlier };

export function earlierBalance(
  data: ContractData,
  draft: Input,
  extra?: RuleFigures["extraHours"],
  refused?: string,
) {
  const { today, firstClockIns: first = { venue: null, person: null } } = data;
  const { starts, index, contracts, earlier: edit = {} } = draft;
  if (!starts || starts > today) return;
  const row = contracts[index];
  const run = runsOf([
    ...contracts.slice(0, index).filter((c) => c.startDate < starts),
    { ...row, startDate: starts, endDate: null },
  ]).at(-1)!;
  const source = row ?? run.contracts.at(-2);
  const saved = source?.beforeWaitron;
  const start = run.startsOn;
  if (start === today) return;
  const country = getCountryPack(data.countryCode ?? "")?.work ?? NEUTRAL_WORK_RULES;
  const date =
    edit.countFrom ??
    (saved?.countFrom ? latest(saved.countFrom, first.venue ?? start, start) : null);
  const fallback = defaultDay(start, first, today);
  const from = date || fallback;
  const figureDate = edit.countFrom || (saved?.countFrom ? latest(start, saved.countFrom) : from);
  const year = figureDate.slice(0, 4);
  const show = figureDate > latest(start, year + "-01-01");
  const months =
    extra && extra.kind !== "paid" ? extra.months : country.noProfile.extraHours.months;
  const owed = saved?.owedMinutes;
  const values = {
    countFrom: edit.countFrom ?? from,
    workedHours:
      edit.workedHours ?? (saved?.workedMinutes == null ? "" : String(saved.workedMinutes / 60)),
    holidayDays: edit.holidayDays ?? String(saved?.holidayDays ?? ""),
    owedHours: edit.owedHours ?? (owed == null ? "" : String(Math.floor(owed / 60))),
    owedMinutes: edit.owedMinutes ?? (owed == null ? "" : String(owed % 60)),
    owedBy:
      edit.owedBy === null
        ? ""
        : (edit.owedBy ?? saved?.owedBy ?? lastDay(from.slice(0, 7), months - 1)),
  };
  const minutes =
    values.owedHours || values.owedMinutes
      ? Number(values.owedHours) * 60 + Number(values.owedMinutes)
      : null;
  const days = show && values.holidayDays ? Number(values.holidayDays) : null;
  const errors: Fields = {};
  if (from < start) errors.countFrom = t("beforeStart");
  else if (first.venue && from < first.venue)
    errors.countFrom = t("firstClock").replace(
      "{date}",
      formatAbsoluteDate(first.venue, currentLocale()),
    );
  else if (from > today) errors.countFrom = t("future");
  if (minutes && !values.owedBy) errors.owedBy = EMPTY_REQUIRED;
  if (edit.owedBy === null) errors.owedBy = hoursText(currentLocale(), "attendance.date_required");
  if (edit.countFrom === "")
    errors.countFrom = hoursText(currentLocale(), "attendance.date_required");
  if (show && Number(values.workedHours) > 8784)
    errors.workedHours = t("range").replace("{max}", "8784");
  const whole = (s: string) => /^\d*$/.test(s) && Number.isSafeInteger(Number(s) * 60);
  if (show && !whole(values.workedHours)) errors.workedHours = t("wholeHours");
  if (show && !whole(values.holidayDays)) errors.holidayDays = shared("wholeDays");
  if (!whole(values.owedHours)) errors.owedHours = t("wholeHours");
  if (!whole(values.owedMinutes) || Number(values.owedMinutes) > 59)
    errors.owedMinutes = t("minuteLimit");
  const oldYear = (saved?.countFrom ?? fallback).slice(0, 4);
  const corrected = data.correctedHolidayYears?.[source?.id ?? ""] ?? [];
  const replaces = corrected.filter(
    (y) =>
      (String(y) === oldYear ? (saved?.holidayDays ?? null) : null) !==
      (String(y) === year ? days : null),
  );
  const value = draft.earlier
    ? {
        countFrom:
          edit.countFrom ||
          saved?.countFrom ||
          days !== null ||
          (show && values.workedHours) ||
          minutes !== null
            ? figureDate
            : null,
        owedMinutes: minutes,
        owedBy: minutes ? values.owedBy : null,
        ...(show
          ? {
              workedMinutes: values.workedHours ? Number(values.workedHours) * 60 : null,
              holidayDays: days,
            }
          : {}),
      }
    : undefined;
  return {
    value,
    fallback,
    refused,
    errors,
    values,
    replaces,
    show,
    year,
    fold: !!saved || (first.venue !== null && start >= first.venue),
    calendar: country.leave.countedIn === "calendar_days",
  };
}

export function changedEarlier(edit: Earlier, initial: ReturnType<typeof earlierBalance>) {
  if (!initial) return edit;
  const changed = { ...edit };
  for (const key of Object.keys(edit) as (keyof Earlier)[])
    if (initial.values[key] === edit[key]) delete changed[key];
  return Object.keys(changed).length ? changed : undefined;
}

export function earlierCard(
  balance: ReturnType<typeof earlierBalance>,
  feedback: FormFeedback,
  change: (patch: Earlier) => void,
) {
  if (!balance) return nothing;
  const { values, show, year, errors, replaces, fold, calendar } = balance;
  const field = (key: keyof Earlier, unit?: string) => {
    const label =
      key === "owedMinutes"
        ? hoursText(currentLocale(), "hours.pay_minutes")
        : t(key).replace("{year}", year);
    const error =
      key === balance.refused
        ? key === "holidayDays"
          ? t("tooManyDays")
          : hoursText(currentLocale(), "attendance.date_required")
        : (unit ? feedback.checksNumber(key) : feedback.attempted)
          ? (errors[key] ?? "")
          : "";
    const update = (e: CustomEvent<{ value: string }>) => {
      e.stopPropagation();
      if (unit) feedback.editNumber(key);
      const input = (e.currentTarget as HTMLElement).shadowRoot?.querySelector("input");
      if (key === "owedBy" && input?.validity.badInput) return change({ owedBy: null });
      const cleared = key === "countFrom" && !e.detail.value && !input?.validity.badInput;
      change({ [key]: cleared ? balance.fallback : e.detail.value });
    };
    return unit
      ? html`<wt-number-stepper
          clearable
          @focusout=${() => feedback.leaveNumber(key)}
          name=${key === "holidayDays" ? "earlierDays" : key}
          label=${label}
          unit=${unit}
          .value=${values[key]}
          .error=${error}
          .max=${key === "owedMinutes" ? 59 : key === "workedHours" ? 8784 : null}
          .decimalLocale=${currentLocale()}
          .decreaseLabel=${(name: string) => shared("decrease").replace("{label}", name)}
          .increaseLabel=${(name: string) => shared("increase").replace("{label}", name)}
          @wt-change=${update}
        ></wt-number-stepper>`
      : html`<wt-input
          type="date"
          .badInputMessage=${hoursText(currentLocale(), "attendance.date_required")}
          name=${key === "holidayDays" ? "earlierDays" : key}
          label=${label}
          ?required=${key === "owedBy" && !!(Number(values.owedHours) || Number(values.owedMinutes))}
          .value=${values[key]}
          .error=${error}
          @wt-change=${update}
        ></wt-input>`;
  };
  return html`<wt-disclosure
    card
    heading=${t("beforeWaitron")}
    .summary=${values.countFrom ? t("hoursCountFrom").replace("{date}", formatAbsoluteDate(values.countFrom, currentLocale())) : ""}
    .open=${!fold}
    .hasError=${!!balance.refused || (feedback.attempted && Object.keys(errors).length > 0)}
  >
    <div class="fields">
      <div class="two">${field("countFrom")}</div>
      ${show ? html`<div class="two">${field("workedHours", "h")}${field("holidayDays", calendar ? hoursText(currentLocale(), "hours.calendar_days") : t("workingUnit"))}</div>` : nothing}
      ${replaces.map((y) => html`<small role="status">${t("replaces").replace("{year}", String(y))}</small>`)}
      <div class="two">${field("owedHours", "h")}${field("owedMinutes", "min")}</div>
      <div class="two">${field("owedBy")}</div>
    </div></wt-disclosure
  >`;
}
