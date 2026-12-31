import { isExpired, type LimitValues } from "../person-limits.js";
import { compareLimits } from "./limit-text.js";
import { html, nothing } from "lit";
import { type FormFeedback, type LeaveReason, settingsRows, submitOnEnter } from "@waitron/ui";
import { currentLocale } from "@waitron/dashboard-kit";
import type { RuleFigures } from "@waitron/country";
import { NOT_SWITCHABLE } from "../shown-rules.js";
import { hourRule, splitFields, ruleFigures, type RuleDraft } from "./rule-fields.js";
import { pageText as page } from "./i18n/strings/contracts-page.js";
import { contractText } from "./i18n/strings/contract-window.js";
import { hoursText } from "../hours-ui/strings.js";

import { NEUTRAL_WORK_RULES } from "@waitron/country";
import { formatDayLength } from "@waitron/shared";
import type { RuleDifferences } from "../work-rules.js";
import { SHOWN_RULES } from "../shown-rules.js";
import { contractsText as t } from "./i18n/strings/contracts.js";
import { ruleDraft, splitSummary } from "./rule-fields.js";
const labels = {
  minRestMinutes: "rest",
  maxDayMinutes: "dayLimit",
  maxWeekMinutes: "week",
  maxExtraWeekMinutes: "extraLimit",
  split: "splitTitle",
} as const;
type Key = keyof typeof labels;
const keys = (Object.keys(labels) as Key[]).filter((key) => SHOWN_RULES.includes(key));
function figure(key: Key, values: RuleDifferences) {
  if (key === "split") {
    const start = NEUTRAL_WORK_RULES.profileStart;
    return splitSummary(ruleDraft({ ...start, split: values.split! }, start));
  }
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
  key: Key;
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
) {
  const rows = customRules(values);
  const choices = keys.filter((key) => values[key] === undefined);
  const start = (key: Key) =>
    add({
      key,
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
        rows.length
          ? html`<div>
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
      ${choices.length ? html`<div class="add-rule"><wt-button variant="secondary" data-add-rule @click=${() => start(choices[0]!)}>${page("add")}</wt-button></div>` : nothing}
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
  const value = ruleFigures(draft)?.[key];
  const finish = (event: Event) => {
    if (value !== undefined) {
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
        .options=${choices.map((value) => ({ value, label: t(labels[value]) }))}
        @wt-change=${(event: CustomEvent<{ value: Key }>) => {
          event.stopPropagation();
          update({ ...state, key: event.detail.value, draft: ruleDraft(figures, figures) });
        }}
      ></wt-combobox>
      ${key === "split" ? splitFields(draft, edit, feedback) : hourRule(key, draft, edit, feedback, NOT_SWITCHABLE.includes(key) ? undefined : page("check"), page(key === "minRestMinutes" ? "minimum" : "maximum"))}
      ${settingsRows([{ label: profile, value: figure(key, figures), dataTest: "profile" }])}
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
