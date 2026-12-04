import { html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-stepper.js";
import { amountEntry } from "./till-amount-entry.js";
import { currentLocale, fill, t } from "../i18n/t.js";

export type PayAmountName = "amount" | "tendered" | "cardTip";

interface PayInputOptions {
  name: PayAmountName | "people" | "externalRef" | "tipAmount";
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
        .description=${error ?? ""}
        .disabled=${disabled}
        .formatCount=${(count: number) => (count === 0 ? "—" : String(count))}
        .decreaseLabel=${(label: string) => fill(t("action.decrease"), { label })}
        .increaseLabel=${(label: string) => fill(t("action.increase"), { label })}
        aria-invalid=${error ? "true" : nothing}
        @wt-change=${change}
      ></wt-stepper>
      ${error ? html`<p class="field-error">${error}</p>` : nothing}
    </div>`;
  if (name === "externalRef" || name === "tipAmount")
    return html`<wt-input
      name=${name}
      autocomplete="off"
      decimal-locale=${name === "tipAmount" ? currentLocale() : nothing}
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
