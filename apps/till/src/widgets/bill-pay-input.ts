import { html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-stepper.js";
import { amountEntry, typedAmountEntryStyles } from "./till-amount-entry.js";
import { fill, t } from "../i18n/t.js";

export const payInputStyles = typedAmountEntryStyles;

export type PayAmountName = "amount" | "tendered" | "cardTip";

interface PayInputOptions {
  name: PayAmountName | "people" | "externalRef";
  label: string;
  value: string;
  error?: string;
  required?: boolean;
  disabled: boolean;
  selected: boolean;
  compact: boolean;
  change: (value: string) => void;
  keydown: (event: KeyboardEvent) => void;
  select: (name: PayAmountName) => void;
  enter: () => void;
}

export function payInput(options: PayInputOptions): TemplateResult {
  const { name, label, value, error, disabled, keydown } = options;
  const change = (event: CustomEvent<{ value: string | number }>) => {
    event.stopPropagation();
    options.change(String(event.detail.value));
  };
  if (name === "people")
    return html`<div>
      <p>${label}<span class="required" aria-hidden="true">*</span></p>
      <wt-stepper
        name="people"
        variant="portion"
        min="1"
        max="999"
        .label=${label}
        .value=${Number(value)}
        .description=${error || t("form.required")}
        .disabled=${disabled}
        .formatCount=${(count: number) => (count === 0 ? "—" : String(count))}
        .decreaseLabel=${(label: string) => fill(t("action.decrease"), { label })}
        .increaseLabel=${(label: string) => fill(t("action.increase"), { label })}
        aria-invalid=${error ? "true" : nothing}
        @wt-change=${change}
      ></wt-stepper>
      ${error ? html`<p class="field-error">${error}</p>` : nothing}
    </div>`;
  if (name === "externalRef")
    return html`<wt-input
      name=${name}
      autocomplete="off"
      .label=${label}
      .value=${value}
      .required=${options.required === true}
      .error=${error ?? ""}
      .disabled=${disabled}
      @wt-change=${change}
      @keydown=${keydown}
    ></wt-input>`;

  const entry = amountEntry({ ...options, change });
  return html`<div
    class="pay-amount-entry"
    ?data-selected=${options.selected}
    @focusin=${() => options.select(name)}
  >
    ${entry.field} ${options.selected ? entry.pad : nothing}
  </div>`;
}

export interface PayRadioOptions {
  name: string;
  value: string;
  label: string;
  checked: boolean;
  disabled: boolean;
  describedBy?: string;
  pick: () => void;
}

export function payRadio(options: PayRadioOptions): TemplateResult {
  return html`<label class="option">
    <input
      type="radio"
      name=${options.name}
      .value=${options.value}
      .checked=${options.checked}
      ?disabled=${options.disabled}
      aria-describedby=${options.describedBy ?? nothing}
      @change=${(event: Event) => {
        event.stopPropagation();
        options.pick();
      }}
    />
    <span>${options.label}</span>
  </label>`;
}

export const SIMULATION_OUTCOMES = ["captured", "declined", "attempting"] as const;

/** The simulated reader's result, one radio per outcome drawn by `radio`. */
export function paySimulationFields(
  busy: boolean,
  radio: (outcome: (typeof SIMULATION_OUTCOMES)[number], label: string) => TemplateResult,
): TemplateResult {
  return html`<fieldset class="choice" data-pay-simulation ?disabled=${busy}>
    <legend>${t("card.simulation_result")}</legend>
    <p class="muted">${t("card.simulation_help")}</p>
    <div class="options">
      ${SIMULATION_OUTCOMES.map((outcome) => radio(outcome, t(`card.simulation_${outcome}`)))}
    </div>
  </fieldset>`;
}
