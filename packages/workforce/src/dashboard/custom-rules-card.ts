import { checkedLimit, limitFields, type LimitFields, type LimitDraft } from "./limit-fields.js";
import { LIMIT_KINDS, type LimitKind, isExpired, type LimitValues } from "../person-limits.js";
import { limitKindText, limitSummary, limitWhenText, compareLimits } from "./limit-text.js";
import { html, nothing } from "lit";
import { type FormFeedback, type LeaveReason, settingsRows, submitOnEnter } from "@waitron/ui";
import { currentLocale } from "@waitron/dashboard-kit";
import type { RuleFigures } from "@waitron/country";
import { NOT_SWITCHABLE } from "../shown-rules.js";
import { runLimit, ruleField, splitFields, ruleFigures, type RuleDraft } from "./rule-fields.js";
import { pageText as page } from "./i18n/strings/contracts-page.js";
import { contractText } from "./i18n/strings/contract-window.js";
import { hoursText } from "../hours-ui/strings.js";

import { NEUTRAL_WORK_RULES } from "@waitron/country";
import { formatDayLength, keepTimesTogether } from "@waitron/shared";
import type { RuleDifferences } from "../work-rules.js";
import { SHOWN_RULES } from "../shown-rules.js";
import { contractsText as t } from "./i18n/strings/contracts.js";
import { ruleDraft, splitSummary } from "./rule-fields.js";
const labels = {
  minRestMinutes: "rest",
  maxDayMinutes: "dayLimit",
  maxWeekMinutes: "week",
  maxExtraWeekMinutes: "extraLimit",
  daysOff: "daysOff",
  maxDaysInRow: "maxDaysInRow",
  split: "splitTitle",
} as const;
type Key = keyof typeof labels;
const keys = (Object.keys(labels) as Key[]).filter((key) => SHOWN_RULES.includes(key));
function figure(key: Key, values: RuleDifferences) {
  if (key === "split") {
    const start = NEUTRAL_WORK_RULES.profileStart;
    return splitSummary(ruleDraft({ ...start, split: values.split! }, start));
  }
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

export function customRules(values: RuleDifferences) {
  return keys
    .filter((key) => values[key] !== undefined)
    .map((key) => ({ key, text: t(labels[key]) + ": " + figure(key, values) }));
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

export interface RuleEdit {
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
  profile: string,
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
  const rows = profile ? customRules(values) : [];
  const choices = profile ? keys.filter((key) => values[key] === undefined) : [];
  const start = () =>
    add({
      dayCutover: personal ? personal.dayCutover : null,
      key: personal ? "cannot" : choices[0]!,
      ...(personal
        ? {
            today: personal.today,
            limit: {
              kind: "cannot" as const,
              weekdays: [],
              allDay: true,
              startsAt: null,
              endsAt: null,
              fromDate: null,
              untilDate: null,
            },
            addLimit: (value: LimitValues) =>
              void personal.change([...personal.limits, { ...value, id: null }]),
          }
        : {}),
      profile,
      figures,
      choices,
      draft: ruleDraft(figures, figures),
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
                      <strong>${t(labels[key])}: ${shownFigure(key, values)}</strong
                      ><small>${profile}: ${shownFigure(key, figures)}</small>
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

export function ruleWindow(
  state: RuleEdit,
  feedback: FormFeedback,
  beforeClose: (reason: LeaveReason) => Promise<boolean>,
  update: (value?: RuleEdit) => void,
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
      ? checkedLimit(state.limit, state.dayCutover, state.today)
      : undefined;
  const value = profileKey ? ruleFigures(draft)?.[profileKey] : limit?.value;
  const finish = (event: Event) => {
    if (value !== undefined) {
      if (limit?.value) state.addLimit!(limit.value);
      else state.done({ [key]: value });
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
    .beforeClose=${beforeClose}
    @wt-close=${close}
    @keydown=${(event: KeyboardEvent) => submitOnEnter(event, (event.currentTarget as HTMLElement).querySelector("[data-rule-done]"))}
  >
    <div class="fields">
      <wt-combobox
        required
        name="rule"
        preserve-order
        search="auto"
        label=${page("rule")}
        .value=${key}
        .options=${[...(state.limit ? LIMIT_KINDS.map((value) => ({ value, label: limitKindText(value) })) : []), ...choices.map((value) => ({ value, label: t(labels[value]) }))]}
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
          ? html`${profileKey === "split" ? splitFields(draft, edit, feedback) : ruleField(profileKey, draft, edit, feedback, NOT_SWITCHABLE.includes(profileKey) ? undefined : page("check"), page(key === "minRestMinutes" ? "minimum" : "maximum"))}
            ${settingsRows([{ label: profile, value: figure(profileKey, figures), dataTest: "profile" }])}`
          : limitFields(state.limit!, feedback.attempted ? limit!.errors : {}, (limit) =>
              update({ ...state, limit }),
            )
      }
    </div>
    <wt-form-actions slot="footer"
      ><wt-button
        variant="secondary"
        slot="cancel"
        @click=${(e: Event) => (e.currentTarget as HTMLElement).closest("wt-modal")!.requestClose("cancel")}
        >${hoursText(currentLocale(), "action.cancel")}</wt-button
      >
      <wt-button
        data-rule-done
        variant="primary"
        ?disabled=${feedback.attempted && value === undefined}
        @click=${finish}
        >${contractText("done")}</wt-button
      ></wt-form-actions
    ></wt-modal
  >`;
}
