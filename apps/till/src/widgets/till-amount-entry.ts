import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { createRef, ref } from "lit/directives/ref.js";
import { formatDecimalInput, type WtPriceInput } from "@waitron/ui";
import "@waitron/ui/src/components/wt-price-input.js";
import { currentLocale } from "../i18n/t.js";
import "./numeric-pad.js";

interface AmountEntryOptions {
  name: string;
  label: string;
  value: string;
  padValue?: string;
  unit?: string;
  placeholder?: string;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  compact?: boolean;
  change: (event: CustomEvent<{ value: string }>) => void;
  keydown?: (event: KeyboardEvent) => void;
  enter?: () => void;
  escape?: () => void;
}

/** Keep the field and the keypad paired when quick amounts or other controls sit between them. */
export function amountEntry(options: AmountEntryOptions) {
  const field = createRef<WtPriceInput>();
  const locale = currentLocale();
  return {
    field: html`<wt-price-input
      ${ref(field)}
      fixed-unit
      align-amount-end
      input-mode="none"
      name=${options.name}
      .label=${options.label}
      .locale=${options.unit === undefined ? locale : ""}
      .decimalLocale=${locale}
      unit=${options.unit ?? nothing}
      .value=${live(options.value)}
      .placeholder=${options.placeholder ?? ""}
      .error=${options.error ?? ""}
      ?required=${options.required}
      ?disabled=${options.disabled}
      @wt-change=${options.change}
      @keydown=${options.keydown}
    ></wt-price-input>`,
    pad: html`<till-numeric-pad
      ?compact=${options.compact}
      ?inert=${options.disabled}
      .disabled=${options.disabled ?? false}
      .value=${formatDecimalInput(options.padValue ?? options.value, "en")}
      @focusin=${() => {
        if (field.value) field.value.keepEditing = true;
      }}
      @focusout=${(event: FocusEvent) => {
        const pad = event.currentTarget as HTMLElement;
        if (field.value && !pad.contains(event.relatedTarget as Node | null)) {
          field.value.keepEditing = false;
        }
      }}
      @wt-change=${options.change}
      @pad-enter=${options.enter}
      @pad-escape=${options.escape}
    ></till-numeric-pad>`,
  };
}
