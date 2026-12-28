import { LitElement, css, html, nothing } from "lit";
import { ref } from "lit/directives/ref.js";
import { chipFade, edgeFadeStyles, markOverflow } from "../edge-fade.js";
import { customElement, property } from "lit/decorators.js";
import { formatAbsoluteDate, formatDateRange, isCalendarDate } from "@waitron/shared";
import { baseStyles } from "../base-styles.js";
import { choiceChip, choiceChipStyles } from "./choice-chip.js";
import { actionChoiceStyles } from "./wt-row-actions.js";
import "./wt-combobox.js";
import "./wt-input.js";

export interface DateRangeField {
  name: string;
  label: string;
  boundLabel?: string;
  value: string;
  required?: boolean;
  error?: string;
  badInputMessage?: string;
}

@customElement("wt-date-range-filter")
export class WtDateRangeFilter extends LitElement {
  static override styles = [
    baseStyles,
    edgeFadeStyles,
    actionChoiceStyles,
    choiceChipStyles,
    css`
      :host {
        display: block;
        min-inline-size: 0;
      }
      :host([slot="toolbar-date"]) {
        display: contents;
      }
      :host([slot="toolbar-date"]) .date-fields {
        flex: 0 0 100%;
        min-inline-size: 0;
        order: 1;
      }
      :host([slot="toolbar-date"]) .dates {
        margin-block-start: 0;
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2);
      }
      .edge-fade {
        --fade-width: var(--wt-space-5);
        --inset: var(--wt-filter-inset, var(--wt-space-1));
        margin-inline: calc(-1 * var(--inset));
        padding: var(--wt-space-1) var(--inset);
        scroll-padding-inline: var(--fade-width);
        overflow-x: auto;
        scrollbar-width: none;
      }
      .edge-fade .chips {
        width: max-content;
        flex-wrap: nowrap;
      }
      .chips > wt-combobox {
        flex: 1 1 100%;
        min-inline-size: 0;
      }
      .dates {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, var(--wt-date-field-max-width)));
        gap: var(--wt-space-2);
        margin-block-start: var(--wt-space-2);
      }
      :host(:not([bottom-sheet])) .dates {
        max-inline-size: calc(2 * var(--wt-date-field-compact-max-width) + var(--wt-space-2));
      }
      :host(:not([bottom-sheet])) wt-input::part(required-marker) {
        display: none;
      }
    `,
  ];

  readonly #fade = chipFade();
  @property({ type: Boolean }) sliding = false;
  @property() heading = "";
  @property() locale = "en-GB";
  @property() chosen = "";
  @property({ attribute: false }) chipText?: string;
  @property({ type: Boolean, attribute: "preset-field" }) presetField = false;
  @property({ type: Boolean, attribute: "bottom-sheet" }) bottomSheet = false;
  @property({ attribute: false }) choices: readonly { key: string; label: string }[] = [];
  @property({ attribute: false }) from?: DateRangeField;
  @property({ attribute: false }) to?: DateRangeField;

  #rangeLabel(): string {
    const choice = this.choices.find(({ key }) => key === this.chosen)?.label ?? "";
    if (this.chosen !== "custom" || !this.from || !this.to) return choice;
    const { value: from } = this.from;
    const { value: to } = this.to;
    if (isCalendarDate(from) && isCalendarDate(to) && from <= to) {
      return formatDateRange(from, to, this.locale);
    }
    if (from && !to && !this.to.required && isCalendarDate(from))
      return `${this.from.boundLabel ?? this.from.label} ${formatAbsoluteDate(from, this.locale)}`;
    if (to && !from && !this.from.required && isCalendarDate(to))
      return `${this.to.boundLabel ?? this.to.label} ${formatAbsoluteDate(to, this.locale)}`;
    return choice;
  }

  #field(field: DateRangeField) {
    return html`<wt-input
      type="date"
      name=${field.name}
      label=${field.label}
      ?required=${field.required}
      .value=${field.value}
      .error=${field.error ?? ""}
      .badInputMessage=${field.badInputMessage ?? ""}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        this.#emit("wt-date-edit", { field: field.name, value: event.detail.value });
      }}
    ></wt-input>`;
  }

  #emit(name: string, detail: object): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  #reveal(event: Event) {
    const chip = event
      .composedPath()
      .find((node) => node instanceof HTMLElement && node.matches("wt-row-actions"));
    if (chip instanceof HTMLElement)
      requestAnimationFrame(() => chip.scrollIntoView({ inline: "nearest", block: "nearest" }));
  }

  override render() {
    const range = this.#rangeLabel();
    const label = `${this.heading}: ${range}`;
    const chips = html` <slot name="before"></slot>
      ${
        this.presetField
          ? html`<wt-combobox
              label=${this.heading}
              hide-label
              preserve-order
              search="never"
              .value=${this.chosen}
              .options=${this.choices.map(({ key, label }) => ({
                value: key,
                label: key === this.chosen ? range : label,
              }))}
              @wt-change=${(event: CustomEvent<{ value: string }>) => {
                event.stopPropagation();
                this.#emit("wt-date-preset", { key: event.detail.value });
              }}
            ></wt-combobox>`
          : choiceChip({
              name: "days",
              label,
              heading: this.heading,
              chosen: this.chosen,
              choices: this.choices,
              choose: (key) => this.#emit("wt-date-preset", { key }),
              chipText: this.chipText ?? range,
              sheet: this.bottomSheet,
            })
      }
      <slot></slot>`;
    return html`${
      this.sliding
        ? html`<div
            class="edge-fade"
            @scroll=${(event: Event) => markOverflow(event.currentTarget as HTMLElement)}
            @focusin=${this.#reveal}
            @click=${this.#reveal}
          >
            <div class="chips" ${ref(this.#fade)}>${chips}</div>
          </div>`
        : html`<div class="chips">${chips}</div>`
    }
    ${
      this.chosen === "custom" && this.from && this.to
        ? html`<div class="date-fields">
            <div class="dates">${this.#field(this.from)}${this.#field(this.to)}</div>
            <slot name="error"></slot>
          </div>`
        : nothing
    }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-date-range-filter": WtDateRangeFilter;
  }
}
