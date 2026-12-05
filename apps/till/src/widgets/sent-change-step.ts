import { html, nothing, type TemplateResult } from "lit";
import { fill, t } from "../i18n/t.js";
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
  /** The box will not take the dish back: Cancel… is offered in place of Change…'s answers. */
  cancelOnly?: boolean;
  notStarted: () => void;
  started: () => void;
  /** The kitchen has started the dish: the sheet says so, then offers the window or Cancel…. Holds
   * the dish's name. */
  kitchen?: string;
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
  marker: "data-sent-part-back" | "data-sent-change-back",
  label: string,
  back: () => void,
): TemplateResult {
  return html`<button
    type="button"
    class="sent-part-back"
    ?data-sent-part-back=${marker === "data-sent-part-back"}
    ?data-sent-change-back=${marker === "data-sent-change-back"}
    data-keep-open
    @click=${back}
  >
    <wt-icon name="chevron-left" size="sm" aria-hidden="true"></wt-icon><span>${label}</span>
  </button>`;
}

/** "Has the kitchen started it?" and its answers, after any refusal; once the box will not take
 * the dish back, `cancel` in their place. Not started yet keeps focus while it is busy. */
export function sentChangeAsk(
  step: SentChangeStep,
  disabled: boolean,
  cancel: TemplateResult | typeof nothing,
): TemplateResult {
  if (step.cancelOnly === true) return html`${sentChangeRefusal(step)}${cancel}`;
  const question = t("table.change_ask");
  return html`${sentChangeRefusal(step)}
    <p data-sheet-question data-sent-change-question>${question}</p>
    <div data-sent-change-answers role="group" aria-label=${question}>
      <wt-answer-row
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
      ></wt-answer-row>
    </div>`;
}

/** The kitchen has started the dish: whether it can still change it, or Cancel… in its place. */
export function sentChangeKitchen(step: SentChangeStep, disabled: boolean): TemplateResult {
  const sentence = fill(t("table.change_kitchen_started"), { dish: step.kitchen! });
  return html`<p data-sheet-question data-sent-change-kitchen-started>${sentence}</p>
    <div role="group" aria-label=${sentence}>
      <wt-answer-row
        data-sent-change-kitchen="can"
        label=${t("table.change_kitchen_can")}
        ?disabled=${disabled}
        @click=${step.kitchenCan}
      ></wt-answer-row
      >${
        step.cancelInstead === undefined
          ? nothing
          : html`<wt-answer-row
              data-sent-change-kitchen="cancel"
              tone="danger"
              label=${t("table.change_cancel_instead")}
              ?disabled=${disabled}
              @click=${step.cancelInstead}
            ></wt-answer-row>`
      }
    </div>`;
}
