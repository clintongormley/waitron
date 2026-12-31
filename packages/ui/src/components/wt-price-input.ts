import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { currencySymbol, formatDecimalNumber, formatPercent } from "@waitron/shared";
import { parseDecimalInput } from "@waitron/ui-core/decimal-input";
import { WtInput, type InputFieldDecoration } from "@waitron/ui-core/components/wt-input";
import { inheritArrow } from "@waitron/ui-core/field-styles";
import { disabledStyles } from "../base-styles.js";
import { uniqueId } from "../interactive.js";
import "./wt-icon.js";

const initialCurrencyMeasurements = new Map<Element, (width: number) => void>();

function queueCurrencyMeasurement(currency: Element, write: (width: number) => void): void {
  if (initialCurrencyMeasurements.size === 0) {
    queueMicrotask(() => {
      // Read all rows before writing padding: interleaving them forces layout for every row.
      const measured = [...initialCurrencyMeasurements].map(([element, apply]) => ({
        apply,
        // Inline padding/borders or ancestor scaling can differ from the observer's content width.
        width: element.getBoundingClientRect().width,
      }));
      initialCurrencyMeasurements.clear();
      for (const { apply, width } of measured) apply(width);
    });
  }
  initialCurrencyMeasurements.set(currency, write);
}

/**
 * The unit button's visible text is its accessible name, so an empty `unit` leaves it nameless.
 * `fixed-unit` shows the unit as text instead, for a field whose unit is not chosen here. The
 * amount input is the `amount` part and a fixed unit the `unit` part. A non-empty `locale` draws the
 * euro sign inside the amount box, on the side that locale writes it, as the `currency` part.
 */
@customElement("wt-price-input")
export class WtPriceInput extends WtInput {
  static override styles = [
    ...WtInput.styles,
    css`
      /* Beside a unit button the label sits in the amount box, so a long one stops at the button
         rather than under it; beside a fixed unit it sits in the field box and spans past it. */
      .amount-box {
        --amount-end-inset: var(--wt-space-3);
        --currency-gap: var(--wt-space-1);
        position: relative;
        display: flex;
        flex: 1;
        align-self: stretch;
      }

      :host([locale-currency-spacing]) .amount-box {
        --currency-gap: 0px;
      }

      .field.fixed {
        flex-wrap: wrap;
      }

      .fixed .amount-box,
      .fixed .field-control {
        flex: none;
      }

      .field-control {
        flex: 1;
        --amount-width: var(--wt-price-field-width);
        width: var(--amount-width);
        min-width: var(--wt-tap-min);
        padding-inline-end: var(--amount-end-inset);
      }

      /* Text padding and field-width growth use separate measurements so width growth can
         wait for the next frame while the field's width rule still applies. */
      .before .field-control,
      .after .field-control {
        --amount-width: calc(
          var(--wt-price-field-width) + var(--currency-space, 0px) + var(--currency-gap)
        );
      }

      .before .field-control {
        padding-inline-start: calc(
          var(--wt-space-3) + var(--currency-width, 0px) + var(--currency-gap)
        );
      }

      .after .field-control {
        padding-inline-end: calc(
          var(--amount-end-inset) + var(--currency-width, 0px) + var(--currency-gap)
        );
        text-align: end;
      }

      .before .field-control:placeholder-shown:has(+ .inherit-cue) {
        padding-inline-start: calc(
          var(--wt-space-3) + var(--currency-width, 0px) + var(--currency-gap) +
            var(--wt-font-size-sm) + var(--wt-space-1)
        );
      }

      .after .inherit-cue {
        inset-inline: var(--wt-space-3)
          calc(var(--amount-end-inset) + var(--currency-width, 0px) + var(--currency-gap));
        justify-content: flex-end;
        font-size: var(--wt-text-control-font-size);
        overflow: hidden;
      }

      .inherit-width {
        visibility: hidden;
        text-wrap: nowrap;
        overflow: hidden;
      }

      /* The sign and a fixed unit take the amount's block padding, so they sit on its text line. */
      .currency,
      span.unit {
        display: flex;
        align-items: center;
        padding-top: calc(var(--wt-space-3) + var(--wt-font-size-sm));
        padding-bottom: var(--wt-space-2);
      }

      .field[data-compact] .currency,
      .field[data-compact] span.unit {
        padding-block: var(--wt-space-2);
      }

      .currency {
        position: absolute;
        inset-block: 0;
        color: var(--wt-color-text-muted);
        pointer-events: none;
      }

      /* A resting label sits on the amount's line, where the sign and a fixed unit are drawn. */
      .field[data-label="rest"]:not([data-compact], [data-active]):not(:focus-within):not(
          :has(:autofill)
        )
        :is(.currency, span.unit) {
        visibility: hidden;
      }

      .before .currency {
        inset-inline-start: var(--wt-space-3);
      }

      .before .field-control:placeholder-shown + .inherit-cue + .currency {
        inset-inline-start: calc(var(--wt-space-3) + var(--wt-font-size-sm) + var(--wt-space-1));
      }

      .after .currency {
        inset-inline-end: var(--amount-end-inset);
      }

      span.unit {
        flex: none;
        align-self: stretch;
        padding-inline: var(--wt-space-2);
        color: var(--wt-color-text-muted);
      }

      /* Keep the field's minimum width when its amount shrinks to the displayed digits. */
      :host(:where([unit="%"][fixed-unit]:not([hide-label], [compact], [align-amount-end]))) {
        min-inline-size: calc(var(--wt-price-field-width) + 2 * var(--wt-space-3));
      }

      .percent[data-label="rest"] .field-control {
        width: var(--wt-tap-min);
      }

      /* Compact cells keep the same amount width across rows, including when the unit wraps. */
      @supports (field-sizing: content) {
        .fixed[data-label="float"]:not([data-compact], :has(.unit-width)) .amount-box {
          --amount-end-inset: 0px;
        }

        .fixed[data-label="float"]:not([data-compact], :has(.unit-width)) .field-control {
          field-sizing: content;
          width: auto;
          min-width: 0;
          max-width: var(--amount-width);
        }

        .row:has(~ .help-text)
          .fixed[data-label="float"]:not([data-compact], :has(.unit-width))
          .field-control {
          min-width: var(--wt-tap-min);
        }

        .fixed[data-label="float"]:not([data-compact]) span.unit {
          padding-inline-start: var(--wt-space-1);
        }

        .fixed[data-label="float"]:not([data-compact], :has(.unit-width)):has(
            .amount-box:not(.before, .after) .field-control:placeholder-shown
          )
          span.unit {
          padding-inline-start: var(--wt-space-2);
        }
      }

      /* Only the digits size the box, so a wider tap target cannot push the sign away. */
      .amount-box:has(.unit-width) {
        display: grid;
        min-block-size: var(--wt-field-height);
        max-inline-size: var(--wt-price-field-width);
      }

      .field[data-compact] .amount-box:has(.unit-width) {
        min-block-size: var(--wt-tap-min);
      }

      .unit-width {
        padding-inline-start: var(--wt-space-3);
      }

      .field-control:placeholder-shown + .inherit-cue + .unit-width {
        padding-inline-start: calc(var(--wt-space-3) + var(--wt-font-size-sm) + var(--wt-space-1));
      }

      .fixed .amount-box:has(.unit-width) input.field-control {
        position: absolute;
        inset-block-start: 0;
        inset-inline-start: 0;
        inline-size: 100%;
        block-size: 100%;
        padding-inline-end: 0;
      }

      .fixed:has(.unit-width) span.unit {
        padding-inline-start: var(--wt-space-1);
      }

      .fixed.percent span.unit.prefix {
        order: -1;
        padding-inline: var(--wt-space-3) 0;
        margin-inline-end: calc(-1 * var(--wt-space-2));
      }
      .fixed:has(.field-control:placeholder-shown + .inherit-cue) .prefix {
        translate: calc(var(--wt-font-size-sm) + var(--wt-space-1)) 0;
      }
      .fixed:has(.prefix) .inherit-cue {
        inset-inline-start: calc(-1 * var(--wt-space-1));
      }
      .fixed.percent:has(.unit-width) span.unit:not(.prefix) {
        position: relative;
        padding-inline-start: 0;
      }

      :host([align-amount-end]) .fixed .amount-box:not(.before, .after) {
        --amount-end-inset: 0px;
        flex: 1;
        min-inline-size: var(--wt-tap-min);
      }

      :host([align-amount-end]) .fixed .amount-box:not(.before, .after) .field-control {
        flex: 1;
        min-width: 0;
        max-width: none;
        text-align: end;
      }

      :host([align-amount-end]) .fixed:has(.amount-box:not(.before, .after)) span.unit {
        margin-inline-start: auto;
        padding-inline-start: var(--wt-space-2);
      }

      :host([align-amount-end]) .fixed:has(.amount-box:is(.before, .after)) {
        justify-content: flex-end;
      }

      :host([align-amount-end]) .fixed .amount-box:is(.before, .after) {
        --amount-end-inset: var(--wt-space-1);
      }

      :host([align-amount-end]) .amount-box:is(.before, .after) .field-control {
        text-align: end;
      }

      :host(:not([align-amount-end])) .after .field-control {
        text-align: start;
      }

      :host(:not([align-amount-end])) .after .inherit-cue {
        justify-content: flex-start;
      }

      /* Keep the editable area full-width while moving the sign next to the displayed digits. */
      .currency-position {
        position: absolute;
        inset: 0 var(--amount-end-inset) 0 var(--wt-space-3);
        display: flex;
        gap: var(--currency-gap);
        pointer-events: none;
      }

      .before .currency-position {
        flex-direction: row-reverse;
      }

      .currency-position .currency {
        position: static;
        flex: none;
      }

      :is(.currency-position-text, .unit-width) {
        visibility: hidden;
        overflow: hidden;
        text-wrap: nowrap;
        font-size: var(--wt-text-control-font-size);
      }

      :host([overriding]) :is(.currency-position-text, .unit-width) {
        font-weight: var(--wt-font-weight-bold);
      }

      .after:has(.field-control:placeholder-shown + .inherit-cue) .currency-position {
        padding-inline-start: calc(var(--wt-font-size-sm) + var(--wt-space-1));
      }

      /* A unit too long for the field gives up width before the amount does; its text is cut with
         an ellipsis, never the chevron, and the whole unit stays the button's accessible name. */
      button.unit {
        flex: 0 1 auto;
        align-self: center;
        min-width: var(--wt-tap-min);
        min-height: var(--wt-tap-min);
        margin-inline-end: var(--wt-space-1);
        padding: var(--wt-space-2);
        border: 0;
        border-radius: var(--wt-radius-md);
        background: none;
        color: var(--wt-color-primary-text);
        font: inherit;
        font-weight: var(--wt-font-weight-bold);
        text-wrap: nowrap;
        cursor: pointer;
      }

      /* Inline, so the button still centres its line natively and the text keeps its baseline. */
      .unit-label {
        display: inline-flex;
        align-items: baseline;
        max-width: 100%;
      }

      .unit-text {
        min-width: 0;
        overflow: clip;
        text-overflow: ellipsis;
        text-wrap: nowrap;
      }

      .unit-chevron {
        flex: none;
        margin-inline-start: var(--wt-space-2);
      }

      button.unit wt-icon {
        color: var(--wt-color-primary);
        vertical-align: middle;
      }

      /* The amount's text sits below the field's middle by half the difference of its block
         padding; the same difference in the button's own padding lowers its label onto that line. */
      .field:not([data-compact]) button.unit {
        padding-block: calc(var(--wt-space-3) + var(--wt-font-size-sm) - var(--wt-space-2)) 0;
      }

      button.unit:disabled {
        ${disabledStyles}
      }

      :host([overriding]) .field-control {
        font-weight: var(--wt-font-weight-bold);
      }

      :host([overriding]) .field:not([data-disabled])::before {
        content: "";
        position: absolute;
        inset-block: 0;
        inset-inline-start: 0;
        inline-size: var(--wt-field-line-width-active);
        background: var(--wt-color-primary);
        border-start-start-radius: var(--wt-radius-md);
        pointer-events: none;
      }

      :host([overriding]) .field[data-invalid]::before {
        background: var(--wt-color-danger);
      }
    `,
  ];

  @property() unit = "";
  /** Marks a field holding its own value rather than the fallback its placeholder shows. */
  @property({ type: Boolean, reflect: true }) overriding = false;
  @property({ type: Boolean, attribute: "fixed-unit" }) fixedUnit = false;
  @property({ type: Boolean, attribute: "align-amount-end", reflect: true }) alignAmountEnd = false;
  /** The unit button's `aria-haspopup`, for a host whose unit click opens a dialog or menu. */
  @property({ attribute: "unit-haspopup" }) unitHasPopup = "";
  /** Draws the euro sign in the amount box as this locale writes it; empty draws none. */
  @property() locale = "";
  @property({ type: Boolean, attribute: "locale-currency-spacing", reflect: true })
  localeCurrencySpacing = false;
  @property({ type: Boolean, attribute: "keep-editing" }) keepEditing = false;
  @state() private editing = false;

  private readonly unitId = uniqueId("wt-price-input-unit");
  private readonly currencyId = uniqueId("wt-price-input-currency");

  private currencyFrame = 0;
  private readonly currencyObserver = new ResizeObserver((entries) => {
    for (const { target, contentRect } of entries) {
      target
        .closest<HTMLElement>(".amount-box")!
        .style.setProperty("--currency-width", `${contentRect.width}px`);
    }
    cancelAnimationFrame(this.currencyFrame);
    // Text padding is needed before paint; growing the field must wait for a new frame.
    this.currencyFrame = requestAnimationFrame(() => {
      this.currencyFrame = 0;
      for (const { target, contentRect } of entries) {
        if (target !== this.observedCurrency || !this.isConnected) continue;
        target
          .closest<HTMLElement>(".amount-box")!
          .style.setProperty("--currency-space", `${contentRect.width}px`);
      }
    });
  });
  private observedCurrency: Element | null = null;

  private observeCurrency(): void {
    const currency = this.renderRoot.querySelector(".currency");
    if (currency === this.observedCurrency) return;
    if (this.observedCurrency) this.currencyObserver.unobserve(this.observedCurrency);
    if (currency) {
      queueCurrencyMeasurement(currency, (width) => {
        if (currency !== this.observedCurrency || !this.isConnected) return;
        const box = currency.closest<HTMLElement>(".amount-box")!;
        box.style.setProperty("--currency-width", `${width}px`);
        box.style.setProperty("--currency-space", `${width}px`);
      });
      this.currencyObserver.observe(currency);
    }
    this.observedCurrency = currency;
  }

  constructor() {
    super();
    this.addEventListener("focusin", (event) => {
      if (
        (this.showsPercent || this.inheritedQuantity) &&
        event.composedPath()[0] instanceof HTMLInputElement
      )
        this.editing = true;
    });
    this.addEventListener("focusout", () => {
      this.editing = false;
    });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this.observeCurrency();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.editing = false;
    this.currencyObserver.disconnect();
    cancelAnimationFrame(this.currencyFrame);
    this.currencyFrame = 0;
    this.observedCurrency = null;
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    this.observeCurrency();
  }

  private onUnitClick(event: Event): void {
    // Stop the native click before re-emitting, or a consumer across the shadow boundary sees two.
    event.stopPropagation();
    this.dispatchEvent(
      new CustomEvent("wt-unit-click", { detail: {}, bubbles: true, composed: true }),
    );
  }

  /** A host `.focus()` lands on the amount, so a chooser the unit button opened returns focus here. */
  focusUnit(): void {
    this.renderRoot.querySelector<HTMLButtonElement>("button.unit")?.focus();
  }

  private renderUnit() {
    if (!this.fixedUnit)
      return html`<button
        type="button"
        class="unit"
        aria-haspopup=${this.unitHasPopup || nothing}
        ?disabled=${this.disabled}
        @click=${this.onUnitClick}
      >
        ${
          this.unit
            ? html`<span class="unit-label"
                ><span class="unit-text">${this.unit}</span
                ><span class="unit-chevron"><wt-icon name="chevron-down"></wt-icon></span
              ></span>`
            : nothing
        }
      </button>`;
    const prefix =
      !this.alignAmountEnd &&
      this.showsPercent &&
      formatPercent(0, this.inputLocale).startsWith("%");
    const unit = this.showsPercent ? this.percentSuffix : this.unit;
    const name = prefix ? "unit prefix" : "unit";
    if (!unit) return undefined;
    return html`<span id=${this.unitId} class=${name} part="unit">${unit}</span>`;
  }

  protected override get inputLocale(): string {
    return this.decimalLocale || this.locale || "en";
  }

  private get inheritedQuantity(): boolean {
    return this.showsFixedUnit && !this.showsPercent && !this.locale && !!this.inherited;
  }

  private formatRestingValue(value: string): string {
    if (this.inheritedQuantity && /^[1-9]\d{3,}(?:[.,]\d+)?$/.test(value)) {
      const shown = super.formatInputValue(value);
      return shown.replace(/^\d+/, (digits) =>
        Number.isSafeInteger(Number(digits))
          ? formatDecimalNumber(Number(digits), this.inputLocale, 0)
          : digits,
      );
    }
    if (!this.locale || !/^-?(?:0|[1-9]\d*)(?:[.,]\d{1,2})?$/.test(value))
      return super.formatInputValue(value);
    const [whole, fraction = ""] = value.split(/[.,]/);
    return super.formatInputValue(`${whole}.${fraction.padEnd(2, "0")}`);
  }

  // Group separators must reach the reader before decimal normalisation loses them.
  protected override readInputValue(input: HTMLInputElement) {
    return this.inheritedQuantity && /^\d{1,3}[.,]/.test(input.value)
      ? input.value
      : super.readInputValue(input);
  }

  protected override formatInputValue(value: string): string {
    if (
      this.inheritedQuantity &&
      /^\d{1,3}[.,]/.test(value) &&
      (this.editing || /[.,]\d{3}/.test(value))
    )
      return value;
    if (this.editing || this.keepEditing) return super.formatInputValue(value);
    if (this.showsPercent) {
      if (this.error) return super.formatInputValue(value);
      const decimal = parseDecimalInput(value);
      if (decimal !== null && Number.isFinite(Number(decimal))) {
        const shown = formatPercent(Number(decimal), this.inputLocale);
        if (shown.endsWith(this.percentSuffix)) return shown.slice(0, -this.percentSuffix.length);
      }
    }
    return this.formatRestingValue(value);
  }

  protected override afterInput(): void {
    this.editing =
      (!!this.locale || this.showsPercent || this.inheritedQuantity) &&
      this.shadowRoot?.activeElement instanceof HTMLInputElement;
  }

  private get displayPlaceholder(): string {
    return this.formatRestingValue(this.inherited?.value || this.placeholder || this.hint);
  }

  private get showsFixedUnit(): boolean {
    return this.fixedUnit && this.unit !== "" && !this.hasEnd;
  }

  private get showsPercent(): boolean {
    return this.showsFixedUnit && this.unit === "%";
  }

  private get percentSuffix(): string {
    return formatPercent(0, this.inputLocale).match(/\s*%$/)?.[0] ?? this.unit;
  }

  protected override get fieldDecoration(): InputFieldDecoration {
    return {
      fieldClass: this.showsFixedUnit ? (this.showsPercent ? "fixed percent" : "fixed") : undefined,
      inputPart: "amount",
      autocomplete: "off",
      placeholder: this.displayPlaceholder || nothing,
      extraDescriptionIds: [
        ...(this.locale ? [this.currencyId] : []),
        ...(this.showsFixedUnit ? [this.unitId] : []),
      ],
      endClass: "price-end",
      end: this.renderUnit(),
    };
  }

  protected override renderInheritedCue(): TemplateResult {
    const after = this.locale && currencySymbol(this.locale).side === "after";
    const widthText =
      after && this.inherited && this.alignAmountEnd ? this.displayPlaceholder : undefined;
    return inheritArrow(widthText);
  }

  protected override renderFieldContents(
    label: TemplateResult | typeof nothing,
    input: TemplateResult,
    end: TemplateResult,
  ): TemplateResult {
    const fixed = this.showsFixedUnit;
    const currency = this.locale ? currencySymbol(this.locale, this.localeCurrencySpacing) : null;
    const sign = currency
      ? html`<span id=${this.currencyId} class="currency" part="currency">${currency.symbol}</span>`
      : nothing;
    const moveSign = currency && (currency.side === "before") === this.alignAmountEnd;
    const unitWidth =
      (this.showsPercent || this.inheritedQuantity) &&
      !currency &&
      !this.alignAmountEnd &&
      (this.value || this.inherited?.value);
    return html`
      ${fixed ? label : nothing}<span class="amount-box ${currency?.side ?? ""}"
        >${fixed ? nothing : label}${input}${
          unitWidth
            ? html`<span class="unit-width" aria-hidden="true"
                >${this.formatInputValue(this.value) || this.displayPlaceholder}</span
              >`
            : nothing
        }${
          moveSign
            ? html`<span class="currency-position"
                ><span class="currency-position-text" aria-hidden="true"
                  >${this.formatInputValue(this.value) || this.displayPlaceholder}</span
                >${sign}</span
              >`
            : sign
        }</span
      >${end}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-price-input": WtPriceInput;
  }
}
