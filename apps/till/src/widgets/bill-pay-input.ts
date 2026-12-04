import { html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-number-stepper.js";
import { amountEntry } from "./till-amount-entry.js";
import { fill, t } from "../i18n/t.js";

export type PayAmountName = "amount" | "tendered" | "cardTip" | "tipAmount";

interface PayInputOptions {
  name: PayAmountName | "people" | "externalRef";
  label: string;
  value: string;
  error?: string;
  required?: boolean;
  disabled: boolean;
  selected: boolean;
  change: (event: CustomEvent<{ value: string }>) => void;
  keydown: (event: KeyboardEvent) => void;
  select: () => void;
  enter: () => void;
}

export function payInput(options: PayInputOptions): TemplateResult {
  const { name, label, value, error, disabled, change, keydown } = options;
  if (name === "people")
    return html`<wt-number-stepper
      name="people"
      min="1"
      max="999"
      required
      .label=${label}
      .value=${value}
      .error=${error ?? ""}
      .disabled=${disabled}
      .decreaseLabel=${(label: string) => fill(t("action.decrease"), { label })}
      .increaseLabel=${(label: string) => fill(t("action.increase"), { label })}
      @wt-change=${change}
      @keydown=${keydown}
    ></wt-number-stepper>`;
  if (name === "externalRef")
    return html`<wt-input
      name="externalRef"
      autocomplete="off"
      .label=${label}
      .value=${value}
      .error=${error ?? ""}
      .disabled=${disabled}
      @wt-change=${change}
      @keydown=${keydown}
    ></wt-input>`;

  const entry = amountEntry({ ...options, compact: true });
  return html`<div
    class="pay-amount-entry"
    ?data-selected=${options.selected}
    @focusin=${options.select}
  >
    ${entry.field} ${options.selected ? entry.pad : nothing}
  </div>`;
}
