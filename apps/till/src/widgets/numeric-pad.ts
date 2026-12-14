import { LitElement, css, html, type CSSResult, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, dispatchWtChange, decimalMark, visuallyHiddenStyles } from "@waitron/ui";
import { currentLocale, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import {
  bringPadToFront,
  registerPad,
  type PadInput,
  type PadKeyTarget,
} from "../state/pad-keys.js";

/**
 * A PARTIAL number the parent normalises before it reaches `decimal()`: never a leading zero
 * (`"05"`) or a second point, but it may end in `"."` mid-entry (see `till-tender-pay`'s
 * `#enteredDecimal`).
 */
export function nextPadValue(value: string, key: string): string {
  if (key === "backspace") {
    return value.slice(0, -1);
  }
  if (key === "." || key === ",") {
    if (value.includes(".")) return value;
    return value === "" ? "0." : `${value}.`;
  }
  // A digit. A lone leading zero is replaced rather than kept, except by another zero.
  if (value === "0") {
    return key === "0" ? "0" : key;
  }
  return value + key;
}

/**
 * A PIN's leading zeros are significant, so every digit appends verbatim: `0,0,0,0` builds `"0000"`,
 * which {@link nextPadValue} would collapse to `"0"`.
 */
export function nextPinValue(value: string, key: string): string {
  if (key === "backspace") return value.slice(0, -1);
  if (key === "clear") return "";
  if (key === ".") return value;
  return value + key;
}

/** `label` is the accessible name for a key whose glyph is not its own (`.` and backspace). */
interface PadKey {
  key: string;
  glyph: string | TemplateResult;
  label?: string;
}

const BACKSPACE_GLYPH = html`<wt-icon name="backspace"></wt-icon>`;

/** Three keys and two gaps: a keypad's width. */
const threeKeys = (key: CSSResult, gap: CSSResult) => css`calc(3 * ${key} + 2 * ${gap})`;
/** Frame ah 3's 118 px. */
const compactKeyWidth = css`calc(2 * var(--wt-tap-min) + var(--wt-space-6) - var(--wt-space-1) / 2)`;
const compactKeyGap = css`calc(var(--wt-space-2) - var(--wt-space-1) / 2)`;

/** Three compact keys and their gaps: the width a screen keeps a compact keypad's column to. */
export const compactPadWidth = threeKeys(compactKeyWidth, compactKeyGap);

/**
 * Deliberately PRESENTATIONAL: it knows nothing of money, weight or PINs. Each key press emits
 * `wt-change` with the string that key produces; the parent holds the value and passes it back down.
 * Enter and Escape on a keyboard reach this pad as `pad-enter` and `pad-escape` when `routeKey`
 * (`state/pad-keys.ts`) gives them to it, for the parent to answer.
 */
@customElement("till-numeric-pad")
export class TillNumericPad extends LitElement implements PadKeyTarget {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        --wt-action-weight: var(--wt-font-weight-bold);
      }

      :host([compact]) {
        --wt-till-keypad-row-height: calc(var(--wt-tap-min) + var(--wt-space-1) / 2);
        --wt-till-keypad-font-size: var(--wt-font-size-lg);
        --wt-till-keypad-gap: ${compactKeyGap};
        --wt-till-keypad-key-width: ${compactKeyWidth};
        /* Through the variables: a screen may set its own gap. */
        max-inline-size: ${threeKeys(
          css`var(--wt-till-keypad-key-width)`,
          css`var(--wt-till-keypad-gap)`,
        )};
        inline-size: 100%;
        margin-inline: auto;
      }

      .pad {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        grid-auto-rows: var(--wt-till-keypad-row-height);
        gap: var(--wt-till-keypad-gap, var(--wt-space-2));
        border-radius: var(--wt-action-radius, var(--wt-radius-md));
      }

      .key {
        width: 100%;
      }

      .key::part(button) {
        block-size: 100%;
        font-size: var(--wt-till-keypad-font-size, var(--wt-font-size-xl));
      }

      @media (hover: none) {
        /* A tap can leave the key hovered after the finger lifts. */
        .key::part(button):enabled:hover {
          border-color: var(--wt-action-border-color, var(--wt-color-border));
        }
      }

      /* The icon's path spans 12 of its 16 units, so 8/7 of the figure size draws it 6/7 of the
         figure size wide: the width of the ⌫ glyph it replaced. As a block it leaves no text line
         around it, so the key centres the icon itself rather than a line it sits on the baseline of. */
      [data-key="backspace"] wt-icon {
        display: block;
        width: calc(var(--wt-till-keypad-font-size, var(--wt-font-size-xl)) * 8 / 7);
        height: calc(var(--wt-till-keypad-font-size, var(--wt-font-size-xl)) * 8 / 7);
      }

      [data-key="clear"]::part(button) {
        padding-inline: var(--wt-space-1);
        font-size: var(
          --wt-till-keypad-clear-font-size,
          var(--wt-till-keypad-font-size, var(--wt-font-size-sm))
        );
        white-space: nowrap;
      }

      /* The decimal and backspace keys take their spoken name from this slotted text rather than an
         aria-label on the roleless wt-button host (which axe aria-prohibited-attr flags once the
         button is nested two shadow roots deep). */
      .sr-only {
        ${visuallyHiddenStyles}
      }
    `,
  ];

  @property() value = "";

  @property() mode: "decimal" | "pin" = "decimal";
  @property({ type: Boolean, reflect: true }) compact = false;
  @property({ type: Boolean }) disabled = false;
  /** The decimal mark's locale, the staff's when unset or empty; the keys' names stay the staff's. */
  @property() locale?: string;

  #unregister?: () => void;

  constructor() {
    super();
    new LocaleChangeController(this);
    this.addEventListener("pointerdown", () => bringPadToFront(this));
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#unregister = registerPad(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#unregister?.();
    this.#unregister = undefined;
  }

  /** A key the keyboard router hands this pad, the one in front. */
  receiveKey(input: PadInput, event: KeyboardEvent): void {
    if (this.disabled) return;
    if (input.kind === "key") this.#press(input.key, event);
    else
      this.dispatchEvent(
        new CustomEvent(input.kind === "enter" ? "pad-enter" : "pad-escape", {
          bubbles: true,
          composed: true,
        }),
      );
  }

  #keys(): PadKey[] {
    return [
      ...Array.from("123456789", (key) => ({ key, glyph: key })),
      this.mode === "pin"
        ? { key: "clear", glyph: t("pad.clear") }
        : { key: ".", glyph: decimalMark(this.locale || currentLocale()), label: t("pad.decimal") },
      { key: "0", glyph: "0" },
      { key: "backspace", glyph: BACKSPACE_GLYPH, label: t("pad.backspace") },
    ];
  }

  #press(key: string, event: Event): void {
    const next =
      this.mode === "pin" ? nextPinValue(this.value, key) : nextPadValue(this.value, key);
    dispatchWtChange(this, event, { value: next });
  }

  #renderKey({ key, glyph, label }: PadKey) {
    const content = label
      ? html`<span aria-hidden="true">${glyph}</span
          ><span class="sr-only" lang=${currentLocale()}>${label}</span>`
      : glyph;
    return html`
      <wt-button
        class="key"
        exportparts="button:key"
        data-key=${key}
        .disabled=${this.disabled}
        @click=${(event: Event) => this.#press(key, event)}
      >
        ${content}
      </wt-button>
    `;
  }

  override focus(options?: FocusOptions): void {
    this.shadowRoot?.querySelector<HTMLElement>(".pad")?.focus(options);
  }

  override render() {
    return html`<div class="pad" part="pad" tabindex="-1">
      ${this.#keys().map((padKey) => this.#renderKey(padKey))}
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-numeric-pad": TillNumericPad;
  }
}
