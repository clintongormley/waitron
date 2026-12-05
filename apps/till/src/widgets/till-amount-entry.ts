import { css, html, nothing } from "lit";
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
  hint?: string;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  compact?: boolean;
  centered?: boolean;
  /** For a screen that draws the label itself beside the field. */
  hideLabel?: boolean;
  className?: string;
  /** Draws the field focused while the keypad types into it. */
  active?: boolean;
  change: (event: CustomEvent<{ value: string }>) => void;
  keydown?: (event: KeyboardEvent) => void;
  enter?: () => void;
  escape?: () => void;
}

export const centeredAmountEntryStyles = css`
  wt-price-input[data-centered-amount] {
    --wt-text-control-font-size: calc(var(--wt-font-size-payment-amount) - var(--wt-space-1) / 2);
    --wt-price-field-width: calc(3 * var(--wt-tap-min));
    color: var(--wt-color-text);
  }

  wt-price-input[data-centered-amount]::part(field) {
    display: grid;
    grid-template-columns: minmax(0, max-content);
    justify-content: center;
    border: var(--wt-field-line-width-active) solid var(--wt-color-primary);
    border-radius: calc(var(--wt-radius-md) + var(--wt-field-line-width-active));
    background: var(--wt-color-surface);
    font-weight: var(--wt-font-weight-bold);
    font-variant-numeric: tabular-nums;
  }

  wt-price-input[data-centered-amount]::part(amount) {
    min-inline-size: var(--wt-tap-min);
    max-inline-size: 100%;
    text-align: start;
  }

  @supports (field-sizing: content) {
    wt-price-input[data-centered-amount]::part(amount) {
      field-sizing: content;
      inline-size: auto;
    }
  }

  wt-price-input[data-centered-amount]::part(currency) {
    font-size: var(--wt-text-control-font-size);
    color: inherit;
  }
`;

/** Keep the field and the keypad paired when quick amounts or other controls sit between them. */
export function amountEntry(options: AmountEntryOptions) {
  const field = createRef<WtPriceInput>();
  const locale = currentLocale();
  const setEditing = (editing: boolean) => {
    if (field.value) field.value.keepEditing = editing;
  };
  const editFromField = async (event: FocusEvent) => {
    const input = event.composedPath()[0];
    if (!(input instanceof HTMLInputElement)) return;
    // Let the browser place the caret before removing the display-only decimal padding.
    await Promise.resolve();
    if (!input.matches(":focus")) return;
    const { value, selectionStart, selectionEnd, selectionDirection } = input;
    setEditing(true);
    await field.value?.updateComplete;
    if (input.matches(":focus") && value !== input.value) {
      input.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? undefined);
    }
  };
  return {
    field: html`<wt-price-input
      ${ref(field)}
      class=${options.className ?? nothing}
      fixed-unit
      ?align-amount-end=${!options.centered}
      ?data-centered-amount=${options.centered}
      ?locale-currency-spacing=${options.centered}
      ?hide-label=${options.centered || options.hideLabel}
      inputmode="none"
      name=${options.name}
      .label=${options.label}
      .locale=${options.unit === undefined ? locale : ""}
      .decimalLocale=${locale}
      unit=${options.unit ?? nothing}
      .value=${live(options.value)}
      .placeholder=${options.placeholder ?? ""}
      .hint=${options.hint ?? ""}
      .error=${options.error ?? ""}
      ?required=${options.required}
      ?disabled=${options.disabled}
      ?active=${options.active}
      @wt-change=${options.change}
      @keydown=${options.keydown}
      @focusin=${editFromField}
      @focusout=${() => setEditing(false)}
    ></wt-price-input>`,
    pad: html`<till-numeric-pad
      ?compact=${options.compact}
      ?inert=${options.disabled}
      .disabled=${options.disabled ?? false}
      .value=${formatDecimalInput(options.padValue ?? options.value, "en")}
      @focusin=${() => setEditing(true)}
      @focusout=${(event: FocusEvent) => {
        const pad = event.currentTarget as HTMLElement;
        if (!pad.contains(event.relatedTarget as Node | null)) setEditing(false);
      }}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        const pad = event.currentTarget as HTMLElement;
        // A hardware key can reach the pad before anything in it has focus.
        if (!pad.matches(":focus-within")) pad.focus({ preventScroll: true });
        options.change(event);
      }}
      @pad-enter=${options.enter}
      @pad-escape=${options.escape}
    ></till-numeric-pad>`,
  };
}
