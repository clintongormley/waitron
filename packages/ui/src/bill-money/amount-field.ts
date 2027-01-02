import { compareDecimal, decimal, MONEY_SCALE, toScale, type Decimal } from "@waitron/shared";
import { parseDecimalInput } from "@waitron/ui-core/decimal-input";
import { html, nothing } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { live } from "lit/directives/live.js";
import { createRef, ref } from "lit/directives/ref.js";
import type { WtPriceInput } from "../components/wt-price-input.js";
import "../components/wt-price-input.js";

/** The most whole digits a typed amount takes. */
export const TYPED_WHOLE_DIGITS = 9;
const TYPED_AMOUNT = new RegExp(`^\\d{1,${TYPED_WHOLE_DIGITS}}(\\.\\d{1,2})?$`);

export function typedAmount(value: string): string | null {
  const typed = parseDecimalInput(value);
  return typed !== null && TYPED_AMOUNT.test(typed) ? typed.replace(/^0+(?=\d)/, "") : null;
}

/** A typed amount at the money scale, so two spellings of one amount compare equal; null when it
 * is not an amount. */
export function typedMoney(value: string): Decimal | null {
  const amount = typedAmount(value);
  return amount === null ? null : toScale(decimal(amount), MONEY_SCALE);
}

/** A typed amount at the money scale, or null when it is not above zero and up to `most`. */
export function amountUpTo(text: string, most: string): Decimal | null {
  const amount = typedMoney(text);
  return amount &&
    compareDecimal(amount, decimal("0")) > 0 &&
    compareDecimal(amount, decimal(most)) <= 0
    ? amount
    : null;
}

export interface AmountFieldOptions {
  name: string;
  label: string;
  value: string;
  unit?: string;
  placeholder?: string;
  /** Draws the placeholder as an entered amount: one already chosen, which the first key replaces. */
  placeholderChosen?: boolean;
  hint?: string;
  error?: string;
  reserveError?: string;
  required?: boolean;
  disabled?: boolean;
  compact?: boolean;
  /** Keeps a compact entry's field as wide as the screen's form instead of its keypad's width. */
  wideField?: boolean;
  centered?: boolean;
  locale: string;
  keypad?: boolean;
  className?: string;
  /** Draws the field focused while the keypad types into it. */
  active?: boolean;
  change: (event: CustomEvent<{ value: string }>) => void;
  keydown?: (event: KeyboardEvent) => void;
}

export function amountField(options: AmountFieldOptions) {
  const field = createRef<WtPriceInput>();
  const locale = options.locale;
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
    /* A centred field hides its own label, so the screen draws this line above it. The field still
       carries the same name, so the line is hidden from a screen reader, which would otherwise read
       the name again. */
    label: options.centered
      ? html`<p data-amount-entry-label aria-hidden="true">${options.label}</p>`
      : nothing,
    field: html`<wt-price-input
      ${ref(field)}
      class=${options.className ?? nothing}
      fixed-unit
      ?align-amount-end=${!options.centered}
      style=${
        options.centered
          ? styleMap({
              "--amount-places":
                (options.value || options.placeholder || "").split(/[.,]/)[0]!.length + 4,
            })
          : nothing
      }
      ?data-centered-amount=${options.centered}
      data-reserve-error=${options.reserveError ?? nothing}
      ?data-amount-error=${!!options.error}
      ?data-placeholder-chosen=${options.placeholderChosen}
      ?data-typed-amount=${!options.centered}
      ?data-compact-amount=${options.compact && !options.wideField}
      ?locale-currency-spacing=${options.centered}
      ?hide-label=${options.centered}
      inputmode=${options.keypad ? "none" : "decimal"}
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
    setEditing,
  };
}
