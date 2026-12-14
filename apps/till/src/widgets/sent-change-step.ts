import { html, nothing, type TemplateResult } from "lit";
import { fill, t } from "../i18n/t.js";
import "@waitron/ui/src/components/wt-answer-row.js";
import "@waitron/ui/src/components/wt-icon.js";

/** A sent dish's Change… while it takes the dish back to New order, asks first whether the kitchen
 * has started it, or says that the kitchen has. */
export interface SentChangeStep {
  /** Whether the sheet asks "Has the kitchen started it?" in place of the dish's actions. */
  ask: boolean;
  /** The dish is on its way back to New order. */
  busy: boolean;
  /** Why the dish did not go back to New order. */
  refusal: string | undefined;
  /** The box will not take the dish back: Cancel… is offered in place of Change…'s answers. */
  cancelOnly?: boolean;
  notStarted: () => void;
  started: () => void;
  /** The kitchen has started the dish: the sheet says so, then offers the window or Cancel…. */
  kitchen?: true;
  /** Absent where Change… is no longer offered for the dish. */
  kitchenCan?: () => void;
  /** Absent where Cancel… is not offered for the dish. */
  cancelInstead?: () => void;
  /** Back to the dish's actions, the sheet staying open. */
  back: () => void;
}

export function sentChangeRefusal(
  step: SentChangeStep | undefined,
): TemplateResult | typeof nothing {
  return step?.refusal === undefined
    ? nothing
    : html`<p data-sheet-message data-tone="danger" role="alert">${step.refusal}</p>`;
}

/** A sheet step's Back, named for the action the step belongs to, or for the dish once that action
 * is gone, which returns to the dish's actions with the sheet staying open. */
export function sentStepBack(
  marker: "data-sent-part-back" | "data-sent-change-back" | "data-sent-options-back",
  label: string,
  back: () => void,
): TemplateResult {
  return html`<button
    type="button"
    class="sent-part-back"
    ?data-sent-part-back=${marker === "data-sent-part-back"}
    ?data-sent-change-back=${marker === "data-sent-change-back"}
    ?data-sent-options-back=${marker === "data-sent-options-back"}
    data-keep-open
    @click=${back}
  >
    <wt-icon name="chevron-left" size="sm" aria-hidden="true"></wt-icon><span>${label}</span>
  </button>`;
}

/** A step's sentence, and its answers grouped under it so a row read alone names what it answers. */
export function sentChangeQuestion(
  marker: "data-sent-change-question" | "data-sent-change-kitchen-started" | null,
  sentence: string,
  answers: TemplateResult,
): TemplateResult {
  return html`<p
      data-sheet-question
      ?data-sent-change-question=${marker === "data-sent-change-question"}
      ?data-sent-change-kitchen-started=${marker === "data-sent-change-kitchen-started"}
    >
      ${sentence}
    </p>
    <div ?data-sent-change-answers=${marker !== null} role="group" aria-label=${sentence}>
      ${answers}
    </div>`;
}

/** "Has the kitchen started it?" and its answers, after any refusal; once the box will not take
 * the dish back, `cancel` in their place. Not started yet keeps focus while it is busy. */
export function sentChangeAsk(
  step: SentChangeStep,
  disabled: boolean,
  cancel: TemplateResult | typeof nothing,
): TemplateResult {
  if (step.cancelOnly === true) return html`${sentChangeRefusal(step)}${cancel}`;
  return html`${sentChangeRefusal(step)}${sentChangeQuestion(
    "data-sent-change-question",
    t("table.change_ask"),
    html`<wt-answer-row
        data-sent-change-answer="not-started"
        data-keep-open
        label=${t("table.sent_not_started")}
        description=${t("table.change_to_new_order")}
        ?busy=${step.busy}
        ?disabled=${disabled && !step.busy}
        @click=${step.notStarted}
      ></wt-answer-row
      ><wt-answer-row
        data-sent-change-answer="started"
        data-keep-open
        label=${t("table.sent_started")}
        ?disabled=${disabled}
        @click=${step.started}
      ></wt-answer-row>`,
  )}`;
}

/** The kitchen has started `dish`: whether it can still change it, and Cancel… where each is
 * offered. */
export function sentChangeKitchen(
  step: SentChangeStep,
  dish: string,
  disabled: boolean,
): TemplateResult {
  const row = (kind: "can" | "cancel", label: string, act: () => void) =>
    html`<wt-answer-row
      data-sent-change-kitchen=${kind}
      tone=${kind === "cancel" ? "danger" : nothing}
      label=${label}
      ?disabled=${disabled}
      @click=${act}
    ></wt-answer-row>`;
  const { kitchenCan, cancelInstead } = step;
  return sentChangeQuestion(
    "data-sent-change-kitchen-started",
    fill(t("table.change_kitchen_started"), { dish }),
    html`${kitchenCan === undefined ? nothing : row("can", t("table.change_kitchen_can"), kitchenCan)}${
      cancelInstead === undefined
        ? nothing
        : row("cancel", t("table.change_cancel_instead"), cancelInstead)
    }`,
  );
}
