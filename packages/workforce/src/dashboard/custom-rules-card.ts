import type { ContractData } from "./contract-query.js";
import type { Terms } from "./contract-window-dates.js";
import { inForce } from "../dated-changes.js";
import { checkedLimit, limitFields, type LimitFields, type LimitDraft } from "./limit-fields.js";
import { LIMIT_KINDS, type LimitKind, isExpired, type LimitValues } from "../person-limits.js";
import { limitKindText, limitSummary, limitWhenText, compareLimits } from "./limit-text.js";
import { css, html, nothing } from "lit";
import {
  type saveActionState,
  type FormFeedback,
  type LeaveReason,
  settingsRows,
  submitOnEnter,
} from "@waitron/ui";
import { currentLocale } from "@waitron/dashboard-kit";
import type { RuleFigures } from "@waitron/country";
import { NOT_SWITCHABLE } from "../shown-rules.js";
import {
  additionalLabel,
  yearlyText,
  yearlyLabels,
  noticeSummary,
  annualField,
  holidaySwitch,
  extraFields,
  extraSummary,
  runLimit,
  ruleField,
  splitFields,
  ruleFigures,
  type RuleDraft,
} from "./rule-fields.js";
import { pageText as page } from "./i18n/strings/contracts-page.js";
import { contractText } from "./i18n/strings/contract-window.js";
import { hoursText } from "../hours-ui/strings.js";

import { allowanceInScope } from "../hours-year.js";
import { getCountryPack } from "@waitron/country-packs";
import { NEUTRAL_WORK_RULES } from "@waitron/country";
import { formatDayLength, keepTimesTogether } from "@waitron/shared";
import type { RuleDifferences } from "../work-rules.js";
import { SHOWN_RULES } from "../shown-rules.js";
import { contractsText as t } from "./i18n/strings/contracts.js";
import {
  premiumField,
  premiumText,
  ruleDraft,
  splitSummary,
  nightFields,
  nightSummary,
} from "./rule-fields.js";
const labels = {
  minRestMinutes: "rest",
  maxDayMinutes: "dayLimit",
  maxWeekMinutes: "week",
  maxExtraWeekMinutes: "extraLimit",
  daysOff: "daysOff",
  maxDaysInRow: "maxDaysInRow",
  maxStretchMinutes: "stretch",
  split: "splitTitle",
  night: "night",
  noticeDays: "noticeTitle",
  holidayExtraBasisPoints: "holidayPay",
  extraHours: "extraTitle",
  fullTimeYearMinutes: "yearHours",
  holidayDays: "holidays",
  publicHolidaysUseLeave: "publicHolidaysUseLeave",
  ...yearlyLabels,
} as const;
type Key = keyof typeof labels;
const keys = (Object.keys(labels) as Key[]).filter((key) => SHOWN_RULES.includes(key));
function figure(key: Key, values: RuleDifferences) {
  if (
    key === "allowanceEnabled" ||
    key === "yearToleranceBasisPoints" ||
    key === "maxAdditionalYearBasisPoints" ||
    key === "makeUpMonths" ||
    key === "maxPaidYearMinutes"
  )
    return yearlyText(key, values);
  if (key === "noticeDays") return noticeSummary(values.noticeDays);
  if (key === "split") {
    const start = NEUTRAL_WORK_RULES.profileStart;
    return splitSummary(ruleDraft({ ...start, split: values.split! }, start));
  }
  if (key === "holidayExtraBasisPoints") return premiumText(values.holidayExtraBasisPoints!);
  if (key === "publicHolidaysUseLeave") return t(values.publicHolidaysUseLeave ? "yes" : "no");
  if (key === "holidayDays") return runLimit(values.holidayDays);
  if (key === "fullTimeYearMinutes")
    return values.fullTimeYearMinutes == null
      ? t("calculated")
      : formatDayLength(values.fullTimeYearMinutes, currentLocale());
  if (key === "extraHours") return extraSummary(values.extraHours!);
  if (key === "night") return nightSummary(values.night!, true);
  if (key === "daysOff") return t(values.daysOff ?? "off");
  if (key === "maxDaysInRow") return runLimit(values.maxDaysInRow);
  const minutes = values[key];
  return minutes == null ? t("off") : formatDayLength(minutes);
}
function shownFigure(key: Key, values: RuleDifferences) {
  const value = figure(key, values);
  return key !== "split" && values[key] != null ? html`<span>${value}</span>` : value;
}
export function visibleLimits<T extends LimitValues>(limits: readonly T[], today: string) {
  return limits.filter((limit) => !isExpired(limit, today)).sort(compareLimits);
}

export function changedRules(before: RuleDifferences, after: RuleDifferences, code?: string) {
  return keys
    .flatMap((key) => {
      const old = figure(key, before);
      const value = figure(key, after);
      return old === value ? [] : [ruleName(key, code) + ": " + old + " → " + value];
    })
    .join("\n");
}

export function contractChange(
  row: Terms,
  contracts: ContractData["contracts"],
  profiles: ContractData["profiles"],
  summary: string,
  hidePay: boolean,
  countryCode?: string,
) {
  const terms = contracts.find((contract) => contract.terms.includes(row))!.terms;
  const previous = terms[terms.indexOf(row) - 1];
  const rules = (term: Terms) => {
    const profile = profiles.find((p) => p.id === term.profileId);
    const base = profile && inForce(profile.versions, row.startsOn)?.figures;
    return { ...(base ?? NEUTRAL_WORK_RULES.profileStart), ...term.differences };
  };
  const changes = previous && changedRules(rules(previous), rules(row), countryCode);
  const check = !hidePay && row.pay?.toCheck && page("checkPay");
  return [summary, changes, check].filter(Boolean).join("\n");
}

function ruleName(key: Key, code?: string) {
  return key === "maxAdditionalYearBasisPoints" ? additionalLabel(code) : t(labels[key]);
}
export function customRules(values: RuleDifferences, code?: string) {
  return keys
    .filter((key) => values[key] !== undefined)
    .map((key) => ({ key, text: ruleName(key, code) + ": " + figure(key, values) }));
}
export function editedRules(
  base: RuleDifferences,
  before: RuleDifferences,
  after: RuleDifferences,
) {
  const result = { ...base };
  for (const key of keys) {
    if (JSON.stringify(before[key]) === JSON.stringify(after[key])) continue;
    if (after[key] === undefined) delete result[key];
    else Object.assign(result, { [key]: after[key] });
  }
  return result;
}

export function initialLimit(
  fromDate: string | null = null,
  untilDate: string | null = null,
): LimitFields {
  return {
    kind: "cannot",
    weekdays: [],
    allDay: true,
    startsAt: null,
    endsAt: null,
    fromDate,
    untilDate,
  };
}
export interface RuleEdit {
  countryCode?: string | undefined;
  key: Key | LimitKind;
  limit?: LimitFields;
  dayCutover: string | null;
  today?: string;
  addLimit?: (value: LimitValues) => void;
  draft: RuleDraft;
  profile: string;
  figures: RuleFigures;
  choices: Key[];
  done: (patch: RuleDifferences) => void;
}

export function customRulesCard(
  {
    name: profile,
    full,
    countryCode,
  }: { name: string; full: string; countryCode?: string | undefined },
  figures: RuleFigures,
  values: RuleDifferences,
  change: (rules: RuleDifferences) => Promise<boolean>,
  add: (edit: RuleEdit) => void,
  personal?: {
    limits: LimitDraft[];
    today: string;
    dayCutover: string;
    change: (limits: LimitDraft[]) => Promise<boolean>;
  },
) {
  const limits = personal ? visibleLimits(personal.limits, personal.today) : [];
  const rows = profile ? customRules(values, countryCode) : [];
  const choices = profile ? keys.filter((key) => values[key] === undefined) : [];
  const country = getCountryPack(countryCode ?? "")?.work ?? NEUTRAL_WORK_RULES;
  const inherited = {
    ...figures,
    allowanceEnabled:
      figures.allowanceEnabled !== false &&
      allowanceInScope(full === "full", (values.extraHours ?? figures.extraHours).kind, country),
  };
  const effective = { ...inherited, ...values };
  const start = () =>
    add({
      dayCutover: personal ? personal.dayCutover : null,
      key: personal ? "cannot" : choices[0]!,
      ...(personal
        ? {
            today: personal.today,
            limit: initialLimit(),
            addLimit: (value: LimitValues) =>
              void personal.change([...personal.limits, { ...value, id: null }]),
          }
        : {}),
      profile,
      countryCode,
      figures: effective,
      choices,
      draft: ruleDraft(effective, effective),
      done: (patch) => void change({ ...values, ...patch }),
    });
  return html`<wt-card raised
    ><div class="fields">
      <h3 class="rule-heading">${page("custom")}</h3>
      ${
        limits.length || rows.length
          ? html`<div>
              ${limits.map(
                (limit) =>
                  html`<div class="difference">
                    <div>
                      <strong>${limitKindText(limit.kind)}</strong
                      ><small>${keepTimesTogether(limitWhenText(limit))}</small>
                    </div>
                    <wt-button
                      variant="secondary"
                      aria-label=${page("remove") + ": " + limitSummary(limit)}
                      @click=${async (event: Event) => {
                        const card = (event.currentTarget as HTMLElement).closest("wt-card")!;
                        await personal!.change(personal!.limits.filter((item) => item !== limit));
                        card.querySelector<HTMLElement>("[data-add-rule]")?.focus();
                      }}
                      >${page("remove")}</wt-button
                    >
                  </div>`,
              )}
              ${rows.map(
                ({ key, text }) =>
                  html`<div class="difference">
                    <div>
                      <strong>${ruleName(key, countryCode)}: ${shownFigure(key, values)}</strong
                      ><small>${profile}: ${shownFigure(key, inherited)}</small>
                    </div>
                    <wt-button
                      variant="secondary"
                      data-remove-rule
                      aria-label=${page("remove") + ": " + text}
                      @click=${async (event: Event) => {
                        const card = (event.currentTarget as HTMLElement).closest("wt-card")!;
                        const next = { ...values };
                        delete next[key];
                        await change(next);
                        card.querySelector<HTMLElement>("[data-add-rule]")?.focus();
                      }}
                      >${page("remove")}</wt-button
                    >
                  </div>`,
              )}
            </div>`
          : page("noRules")
      }
      ${personal || choices.length ? html`<div class="add-rule"><wt-button variant="secondary" data-add-rule @click=${start}>${page("add")}</wt-button></div>` : nothing}
    </div></wt-card
  >`;
}

export const ruleWindowStyles = css`
  .rule small {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .rule .required,
  .rule[aria-invalid="true"] small {
    color: var(--wt-color-danger);
  }
  .rule {
    display: grid;
    gap: var(--wt-space-2);
  }
  .form,
  .fields {
    display: grid;
    gap: var(--wt-space-5);
    --wt-form-max-width: 100%;
    --wt-field-max-width: 100%;
  }
  .fields {
    gap: var(--wt-space-4);
    container-type: inline-size;
  }
  .two {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--wt-space-4);
    align-items: start;
  }
  @container (max-width:26rem) {
    .two {
      grid-template-columns: minmax(0, 1fr);
    }
  }
`;

export function ruleWindow(
  state: RuleEdit,
  feedback: FormFeedback,
  beforeClose: (reason: LeaveReason) => Promise<boolean>,
  update: (value?: RuleEdit) => void,
  weekly?: {
    action: ReturnType<typeof saveActionState>;
    dayCutover: string | undefined;
    name: string;
    busy: boolean;
    error: string;
    save: (value: LimitValues) => void;
  },
) {
  const { key, draft, figures, choices, profile } = state;
  const edit = (draft: RuleDraft) => update({ ...state, draft });
  const close = (e: Event) => {
    e.stopPropagation();
    update();
  };
  const profileKey = key in labels ? (key as Key) : undefined;
  const limit =
    !profileKey && state.limit
      ? checkedLimit(
          state.limit,
          weekly ? (weekly.dayCutover ?? null) : state.dayCutover,
          state.today,
        )
      : undefined;
  const value =
    profileKey === "allowanceEnabled"
      ? draft.allowanceEnabled === true
      : profileKey
        ? ruleFigures(draft)?.[profileKey]
        : limit?.value;
  const finish = (event: Event) => {
    if (weekly?.busy || weekly?.action.unchanged) return;
    if (weekly && limit?.value) return weekly.save(limit.value);
    if (value !== undefined) {
      if (limit?.value) state.addLimit!(limit.value);
      else if (
        (key !== "publicHolidaysUseLeave" && key !== "allowanceEnabled") ||
        value !== figures[key]
      )
        state.done({ [key]: value });
      update();
    } else {
      feedback.press();
      void feedback.focus((event.currentTarget as HTMLElement).closest("wt-modal")!);
    }
  };
  return html`<wt-modal
    open
    size="compact"
    heading=${page("add")}
    .description=${weekly?.name ?? ""}
    ?description-subtitle=${!!weekly}
    .beforeClose=${beforeClose}
    @wt-close=${close}
    @keydown=${(event: KeyboardEvent) => submitOnEnter(event, (event.currentTarget as HTMLElement).querySelector("[data-rule-done]"))}
  >
    <div class="fields" ?inert=${weekly?.busy}>
      <wt-combobox
        required
        name="rule"
        preserve-order
        search="auto"
        label=${page("rule")}
        .value=${key}
        .options=${[...(state.limit ? LIMIT_KINDS.map((value) => ({ value, label: limitKindText(value) })) : []), ...choices.map((value) => ({ value, label: ruleName(value, state.countryCode) }))]}
        @wt-change=${(event: CustomEvent<{ value: Key | LimitKind }>) => {
          event.stopPropagation();
          const key = event.detail.value;
          update({
            ...state,
            key,
            ...(state.limit && !(key in labels)
              ? { limit: { ...state.limit, kind: key as LimitKind } }
              : {}),
            draft: ruleDraft(figures, figures),
          });
        }}
      ></wt-combobox>
      ${
        profileKey
          ? html`${
              profileKey === "allowanceEnabled"
                ? html`<wt-switch
                    name="allowanceEnabled"
                    label=${t("allowance")}
                    .checked=${draft.allowanceEnabled === true}
                    @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
                      event.stopPropagation();
                      edit({ ...draft, allowanceEnabled: event.detail.checked });
                    }}
                  ></wt-switch>`
                : profileKey === "publicHolidaysUseLeave"
                  ? holidaySwitch(draft, edit)
                  : profileKey === "holidayDays" || profileKey === "fullTimeYearMinutes"
                    ? annualField(profileKey, draft, edit, feedback, state.countryCode, true)
                    : profileKey === "extraHours"
                      ? extraFields(draft, edit, feedback, true)
                      : profileKey === "holidayExtraBasisPoints"
                        ? premiumField(profileKey, draft, edit, feedback, state.countryCode, true)
                        : profileKey === "night"
                          ? nightFields(draft, edit, feedback)
                          : profileKey === "split"
                            ? splitFields(draft, edit, feedback)
                            : ruleField(
                                profileKey,
                                draft,
                                edit,
                                feedback,
                                NOT_SWITCHABLE.includes(profileKey) ? undefined : page("check"),
                                page(
                                  key === "minRestMinutes" || key === "noticeDays"
                                    ? "minimum"
                                    : "maximum",
                                ),
                              )
            }
            ${settingsRows([{ label: profile, value: figure(profileKey, figures), dataTest: "profile" }])}`
          : limitFields(state.limit!, feedback.attempted ? limit!.errors : {}, (limit) =>
              update({ ...state, limit }),
            )
      }
    </div>
    <wt-form-actions slot="footer" .error=${weekly?.error ?? ""}
      ><wt-button
        variant="secondary"
        slot="cancel"
        @click=${(e: Event) => (e.currentTarget as HTMLElement).closest("wt-modal")!.requestClose("cancel")}
        >${hoursText(currentLocale(), "action.cancel")}</wt-button
      >
      <wt-button
        data-rule-done
        ?loading=${weekly?.busy}
        .variant=${weekly?.action.variant ?? "primary"}
        ?disabled=${weekly?.action.unchanged || (feedback.attempted && value === undefined)}
        @click=${finish}
        >${weekly ? hoursText(currentLocale(), "attendance.save") : contractText("done")}</wt-button
      ></wt-form-actions
    ></wt-modal
  >`;
}
