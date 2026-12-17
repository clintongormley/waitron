import { css, html, nothing, unsafeCSS } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { live } from "lit/directives/live.js";
import { createRef, ref } from "lit/directives/ref.js";
import { FormFeedback, formatDecimalInput, type WtPriceInput } from "@waitron/ui";
import "@waitron/ui/src/components/wt-price-input.js";
import { currentLocale } from "../i18n/t.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import { compactPadWidth } from "./numeric-pad.js";

export class AmountFeedback extends FormFeedback {
  error(message: string): string {
    return this.validation({ amount: message }).amount ?? "";
  }

  refuse(root: ParentNode): void {
    this.press();
    void this.focus(root);
  }
}

interface AmountEntryOptions {
  name: string;
  label: string;
  value: string;
  padValue?: string;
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
  /** The locale the amount and the decimal key are written in, the staff's when unset or empty. */
  locale?: string;
  className?: string;
  /** Draws the field focused while the keypad types into it. */
  active?: boolean;
  change: (event: CustomEvent<{ value: string }>) => void;
  keydown?: (event: KeyboardEvent) => void;
  enter?: () => void;
  escape?: () => void;
}

export const centeredAmountEntryStyles = css`
  [data-amount-entry-label] {
    margin: 0;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-md);
    text-align: center;
  }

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
    box-shadow: none;
    font-weight: var(--wt-font-weight-bold);
    font-variant-numeric: tabular-nums;
  }

  wt-price-input[data-centered-amount]::part(field)::after {
    content: none;
  }

  wt-price-input[data-centered-amount][disabled]::part(field) {
    border-style: dashed;
    border-color: var(--wt-color-border);
    background: var(--wt-color-field-fill-disabled);
  }

  wt-price-input[data-centered-amount][data-amount-error]::part(field) {
    border-color: var(--wt-color-danger);
  }

  /* A contrast theme repaints the danger colour, so an error's edge is thicker there. Half of it
     reaches past the box, so nothing moves. */
  @media (forced-colors: active) {
    wt-price-input[data-centered-amount][data-amount-error]::part(field) {
      border-width: calc(2 * var(--wt-field-line-width-active));
      margin: calc(-1 * var(--wt-field-line-width-active));
    }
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

  wt-price-input[data-placeholder-chosen]::part(amount)::placeholder {
    color: var(--wt-color-text);
  }

  wt-price-input[data-centered-amount]::part(error) {
    text-wrap: balance;
    text-align: center;
  }
`;

/** Every screen drawing an {@link amountEntry} adds these to its styles. Under :where() so any rule of
 * a screen's own sets its size instead. Not the host's font-size: the label inherits that while it
 * rests in an empty field. */
export const typedAmountEntryStyles = css`
  /* Reserve the local sentence at its wrapping width so a correction cannot lift
     the keypad under a finger. Only a failed press exposes the actual error. */
  wt-price-input[data-reserve-error] {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }
  wt-price-input[data-reserve-error]::part(error),
  wt-price-input[data-reserve-error]::after {
    grid-area: 2 / 1;
  }
  wt-price-input[data-reserve-error]::after {
    content: attr(data-reserve-error);
    visibility: hidden;
    display: block;
    contain: inline-size;
    overflow-wrap: anywhere;
    margin-block-start: var(--wt-space-1);
    font-size: var(--wt-font-size-sm);
  }
  :where(wt-price-input[data-typed-amount]) {
    --wt-text-control-font-size: calc(var(--wt-font-size-xl) + var(--wt-space-1) / 2);
    font-variant-numeric: tabular-nums;
  }

  /* The larger line takes the space under the figures, so the field keeps its usual height and
     nothing laid out around it moves. */
  :where(wt-price-input[data-typed-amount])::part(amount),
  :where(wt-price-input[data-typed-amount])::part(currency),
  :where(wt-price-input[data-typed-amount])::part(unit) {
    padding-bottom: var(--wt-space-1);
  }

  :where(wt-price-input[data-typed-amount])::part(currency),
  :where(wt-price-input[data-typed-amount])::part(unit) {
    font-size: var(--wt-text-control-font-size);
  }

  /* Field and compact keypad form one centred column however wide the screen. */
  :where(wt-price-input[data-typed-amount][data-compact-amount]) {
    inline-size: 100%;
    max-inline-size: ${compactPadWidth};
    margin-inline: auto;
  }
`;

/** For a screen whose keypad types into an {@link amountEntry} drawn `active`, both inside
 * `container`: the focus ring marks the field the keys type into, not the keypad, and the full-size
 * keys keep the compact keypad's gap. */
export function keypadAmountEntryStyles(container: string) {
  const scope = unsafeCSS(container);
  return css`
    ${scope} wt-price-input[active]::part(field) {
      outline: var(--wt-state-outline);
      outline-offset: 0;
    }

    ${scope} till-numeric-pad::part(pad):focus-visible {
      outline: none;
    }

    ${scope} till-numeric-pad {
      --wt-till-keypad-gap: calc(var(--wt-space-2) - var(--wt-space-1) / 2);
    }
  `;
}

/** On a phone held sideways, for a screen whose `layout` holds its words and figures and then
 * `entry`, which holds an {@link amountEntry}'s field and keypad: the field sits in a column left of
 * the keypad, 170 px wide unless the screen sets its own, both at the top. Their side keeps room for
 * the field and three 56 px keys and the figures take the rest. Add it after the screen's own rules
 * for the field and keypad. */
export function sidewaysAmountEntryStyles(layout: string, entry: string) {
  const outer = unsafeCSS(layout);
  const inner = unsafeCSS(entry);
  return css`
    @media ${unsafeCSS(LANDSCAPE_PHONE)} {
      ${outer} {
        --wt-amount-entry-field-column: 170px;
        --wt-amount-entry-gap: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
        display: grid;
        grid-template-columns:
          minmax(0, 1fr)
          minmax(
            calc(
              var(--wt-amount-entry-field-column) + var(--wt-amount-entry-gap) + 3 *
                (var(--wt-tap-min) + var(--wt-space-3)) + 2 *
                (var(--wt-space-2) - var(--wt-space-1) / 2) + 2 * var(--wt-space-3)
            ),
            1fr
          );
        align-items: start;
      }

      ${inner} {
        display: grid;
        grid-template-columns: var(--wt-amount-entry-field-column) minmax(0, 1fr);
        column-gap: var(--wt-amount-entry-gap);
        align-items: start;
        padding: calc(var(--wt-space-2) - var(--wt-space-1) / 2) var(--wt-space-3) 0;
      }

      ${inner} wt-price-input {
        margin-inline: 0;
      }

      ${outer} ${inner} till-numeric-pad {
        inline-size: 100%;
        max-inline-size: none;
        margin-inline: 0;
        padding-block: 0;
      }
    }
  `;
}

/** A phone on its side where a layout's `data-words-above`, given no value, applies. */
export const NARROW_LANDSCAPE_PHONE = `${LANDSCAPE_PHONE} and (max-width: 739.98px)`;

const SMALL_LANDSCAPE_WIDTH = 660;
/** A phone on its side where a layout's `data-words-above="small"` applies. */
export const SMALL_LANDSCAPE_PHONE = `${LANDSCAPE_PHONE} and (max-width: ${SMALL_LANDSCAPE_WIDTH - 0.02}px)`;

/** For a screen that is a centred {@link amountEntry} and a few words. `layout` is the only child of
 * the screen's scrolling column and holds one element of words, then `entry`, which holds one element
 * of lines (the label, the field and what goes under it) and then the keypad. Upright, `entry` is a
 * centred column as wide as the keypad, under the words, with the keypad at its foot. On a phone held
 * sideways the words, the lines and the keypad stand side by side; a `layout` with
 * `data-words-above`, for words that need more than a narrow column, puts them above the other two on
 * a {@link NARROW_LANDSCAPE_PHONE}, or with the value `small` only on a {@link SMALL_LANDSCAPE_PHONE}.
 * Add it after the screen's own rules for that column. */
export function centeredAmountColumnStyles(layout: string, entry: string) {
  const outer = unsafeCSS(layout);
  const inner = unsafeCSS(entry);
  return css`
    ${outer} {
      display: contents;
    }

    ${inner}, ${inner} > :not(till-numeric-pad) {
      display: flex;
      flex-direction: column;
      gap: var(--wt-space-2);
    }

    ${inner} {
      flex: 1;
      inline-size: 100%;
      max-inline-size: ${compactPadWidth};
      margin-inline: auto;
    }

    ${inner} > till-numeric-pad {
      margin-block-start: auto;
    }

    ${sidewaysAmountEntryStyles(layout, entry)}

    @media ${unsafeCSS(LANDSCAPE_PHONE)} {
      :has(> ${outer}) {
        inline-size: 100%;
        max-inline-size: none;
        padding: 0 0 var(--wt-space-2);
      }

      /* The centred figure is larger than the typed field the shared column was sized for. On the
         narrowest phones the column gives some width back, so the words fit beside it. */
      ${outer} {
        --wt-amount-entry-field-column: clamp(
          calc(5 * var(--wt-tap-min)),
          calc(100vw - 7.1 * var(--wt-tap-min)),
          calc(7 * var(--wt-tap-min))
        );
      }

      ${outer} > :not(${inner}) {
        margin: calc(var(--wt-space-2) - var(--wt-space-1) / 2) var(--wt-space-3) 0;
      }

      ${inner} {
        max-inline-size: none;
      }

      ${inner} wt-price-input[data-centered-amount] {
        --wt-price-field-width: var(--wt-amount-entry-field-column);
        /* Reserve four whole digits in the narrowest layout, even before typing. */
        --place-size: calc(
          (var(--figure-column, var(--wt-amount-entry-field-column)) - var(--wt-space-6)) / 0.73
        );
        --starting-size: min(
          calc(var(--wt-font-size-payment-amount) - var(--wt-space-1) / 2),
          calc(var(--place-size) / 8)
        );
        --wt-text-control-font-size: min(
          var(--starting-size),
          calc(var(--place-size) / var(--amount-places))
        );
      }

      ${inner} wt-price-input[data-centered-amount]::part(field) {
        font-size: var(--starting-size);
        line-height: normal;
        min-block-size: calc(1lh + var(--wt-space-4) + 2 * var(--wt-field-line-width-active));
        align-items: center;
      }

      ${inner} > till-numeric-pad {
        margin-block-start: 0;
      }
    }

    @media ${unsafeCSS(`${LANDSCAPE_PHONE} and (min-width: ${SMALL_LANDSCAPE_WIDTH}px)`)} {
      ${outer} {
        --figure-column: clamp(
          calc(5 * var(--wt-tap-min)),
          calc(100vw - 9.1 * var(--wt-tap-min)),
          calc(7 * var(--wt-tap-min))
        );
      }
      ${outer}[data-words-above="small"] {
        --wt-amount-entry-field-column: var(--figure-column);
      }
    }

    @media ${unsafeCSS(NARROW_LANDSCAPE_PHONE)} {
      ${outer}[data-words-above]:not([data-words-above="small"]) {
        grid-template-columns: minmax(0, 1fr);
      }
    }

    @media ${unsafeCSS(SMALL_LANDSCAPE_PHONE)} {
      ${outer}[data-words-above="small"] {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `;
}

/** Keep the field and the keypad paired when quick amounts or other controls sit between them. */
export function amountEntry(options: AmountEntryOptions) {
  const field = createRef<WtPriceInput>();
  const locale = options.locale || currentLocale();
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
      .locale=${options.locale}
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
