import { html, nothing, type TemplateResult } from "lit";
import { html as staticHtml, unsafeStatic } from "lit/static-html.js";
import { t } from "../i18n/t.js";
import "@waitron/ui/src/components/wt-answer-row.js";
import "@waitron/ui/src/components/wt-icon.js";

/** A sent dish's Change… while it takes the dish back to New order, or asks first whether the
 * kitchen has started it. */
export interface SentChangeStep {
  /** Whether the sheet asks "Has the kitchen started it?" in place of the dish's actions. */
  ask: boolean;
  /** The dish is on its way back to New order. */
  busy: boolean;
  /** Why the dish did not go back to New order. */
  refusal: string | undefined;
  notStarted: () => void;
  started: () => void;
  /** Back to the dish's actions, the sheet staying open. */
  back: () => void;
}

export function sentChangeRefusal(
  step: SentChangeStep | undefined,
): TemplateResult | typeof nothing {
  return step?.refusal === undefined
    ? nothing
    : html`<p class="sent-change-refusal" role="alert">${step.refusal}</p>`;
}

/** A sheet step's Back, named for the action the step belongs to, which returns to the dish's
 * actions with the sheet staying open. */
export function sentStepBack(
  marker: "data-sent-part-back" | "data-sent-change-back",
  label: string,
  back: () => void,
): TemplateResult {
  return staticHtml`<button
    type="button"
    class="sent-part-back"
    ${unsafeStatic(marker)}
    data-keep-open
    @click=${back}
  >
    <wt-icon name="chevron-left" size="sm" aria-hidden="true"></wt-icon
    ><span>${label}</span>
  </button>`;
}

export function sentChangeAsk(step: SentChangeStep, disabled: boolean): TemplateResult {
  const question = t("table.change_ask");
  return html`<p class="sent-change-question" data-sent-change-question>${question}</p>
    ${sentChangeRefusal(step)}
    <div data-sent-change-answers role="group" aria-label=${question}>
      <wt-answer-row
        data-sent-change-answer="not-started"
        data-keep-open
        label=${t("table.sent_not_started")}
        description=${t("table.change_to_new_order")}
        ?busy=${step.busy}
        ?disabled=${disabled}
        @click=${step.notStarted}
      ></wt-answer-row
      ><wt-answer-row
        data-sent-change-answer="started"
        label=${t("table.sent_started")}
        ?disabled=${disabled}
        @click=${step.started}
      ></wt-answer-row>
    </div>`;
}
