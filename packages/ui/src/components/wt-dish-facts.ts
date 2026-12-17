import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { dietName, type DietaryLabel, type ProductAllergens } from "@waitron/shared";
import { dotParts, dotPartStyles } from "../dot-parts.js";
import { baseStyles } from "../base-styles.js";
import { allergenIcons, NUTRITION_ICONS } from "../nutrition-icons.js";
import { registerIcons } from "./wt-icon.js";
import "./wt-disclosure.js";
import {
  menuSheetHeadingStyles,
  sheetPillForcedEdgeStyles,
  sheetPillStyles,
} from "./menu-sheet-styles.js";

registerIcons(NUTRITION_ICONS);

export interface DishNutrition {
  allergens: ProductAllergens;
  diets: readonly DietaryLabel[];
  locale: string;
  contains: string;
  dietary: string;
}

interface NutritionItem {
  icon: string;
  name: string;
}

function chips(items: readonly NutritionItem[]) {
  return items.map(
    ({ icon, name }) =>
      html`<span class="chip"
        ><wt-icon name=${icon} role="img" aria-label=${name}></wt-icon
      ></span>`,
  );
}

function names(heading: string, items: readonly NutritionItem[]) {
  return items.length === 0
    ? nothing
    : html`
        <h3>${heading}</h3>
        <ul role="list">
          ${items.map(({ icon, name }) => html`<li><wt-icon name=${icon}></wt-icon><span>${name}</span></li>`)}
        </ul>
      `;
}

@customElement("wt-dish-facts")
export class WtDishFacts extends LitElement {
  static override styles = [
    baseStyles,
    dotPartStyles,
    css`
      :host {
        display: block;
        color: var(--wt-color-text);
      }
      .caption {
        ${menuSheetHeadingStyles}
      }
      .sheet-heading {
        display: flex;
        align-items: flex-start;
        gap: var(--wt-space-2);
        padding-inline: var(--wt-menu-row-padding-start);
        padding-block-end: var(--wt-space-2);
      }
      .sheet-heading > div {
        flex: 1;
        min-width: 0;
      }
      .sheet-heading .title {
        padding-inline: 0;
      }
      .subtitle {
        color: var(--wt-color-text-muted);
      }
      .title {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: var(--wt-space-3);
        margin: 0;
        padding: 0 var(--wt-menu-row-padding-start) var(--wt-space-1);
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }
      [part="title"] {
        overflow-wrap: anywhere;
      }
      [part="price"] {
        flex: none;
        font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
        font-weight: var(--wt-font-weight-medium);
        font-variant-numeric: tabular-nums;
      }
      .facts {
        padding: 0 var(--wt-menu-row-padding-start) var(--wt-space-3);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-md);
        line-height: 1.5;
        overflow-wrap: anywhere;
      }
      .facts ::slotted(:is(strong, b, em)) {
        color: var(--wt-color-text);
        font-style: normal;
        font-weight: var(--wt-font-weight-medium);
      }
      .pills {
        display: flex;
        flex-wrap: wrap;
        gap: calc(var(--wt-space-1) * 1.5);
        padding: 0 var(--wt-menu-row-padding-start) var(--wt-space-3);
      }
      .pills[hidden] {
        display: none;
      }
      .pills ::slotted(*) {
        ${sheetPillStyles}
        padding: calc(var(--wt-space-1) * 0.75) calc(var(--wt-space-1) * 2.5);
        font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
      }
      ::slotted([slot="nutrition-status"]) {
        margin: 0 var(--wt-menu-row-padding-start) var(--wt-space-2);
        font-size: inherit;
      }
      wt-disclosure {
        margin: 0 var(--wt-menu-row-padding-start) var(--wt-space-3);
        font-size: inherit;
      }
      wt-disclosure::part(section),
      wt-disclosure::part(header),
      wt-disclosure::part(body) {
        padding: 0;
      }
      wt-disclosure::part(header) {
        background: transparent;
        border-radius: var(--wt-radius-md);
      }
      wt-disclosure::part(header):focus-visible {
        outline-offset: var(--wt-focus-offset);
      }
      wt-disclosure::part(chevron) {
        color: var(--wt-color-text);
        width: var(--wt-space-4);
        height: var(--wt-space-4);
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2);
      }
      .chip {
        --chip-size: calc(var(--wt-space-6) + var(--wt-space-2));
        box-sizing: border-box;
        display: inline-grid;
        place-items: center;
        inline-size: var(--chip-size);
        block-size: var(--chip-size);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-full);
        background: var(--wt-color-surface);
      }
      .chip wt-icon,
      li wt-icon {
        --glyph-size: calc(var(--wt-font-size-lg) + var(--wt-space-1));
        inline-size: var(--glyph-size);
        block-size: var(--glyph-size);
      }
      .separator {
        height: var(--wt-space-5);
        border-inline-start: 1px solid var(--wt-color-border);
      }
      h3 {
        margin: var(--wt-space-4) 0 var(--wt-space-2);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }
      ul {
        margin: 0;
        padding: 0;
        list-style: none;
      }
      li {
        display: flex;
        align-items: flex-start;
        gap: var(--wt-space-3);
        padding-block: var(--wt-space-1);
        overflow-wrap: anywhere;
      }
      li wt-icon {
        flex: none;
      }
      @media (forced-colors: active) {
        .chip,
        .separator {
          border-color: CanvasText;
        }
        .pills ::slotted(*) {
          ${sheetPillForcedEdgeStyles}
          padding: calc(var(--wt-space-1) * 0.75 - var(--wt-field-line-width))
            calc(var(--wt-space-1) * 2.5 - var(--wt-field-line-width));
        }
      }
    `,
  ];

  @property() caption = "";
  /** The dish, drawn at the start of the title line. Not `title`, the global attribute that draws
   * a browser tooltip. */
  @property() heading = "";
  @property() price = "";
  @property() subtitle?: string;
  @property({ attribute: false }) nutrition?: DishNutrition;

  @state() private hasPills = false;

  private onPillsChange(event: Event): void {
    this.hasPills = (event.target as HTMLSlotElement).assignedElements().length > 0;
  }

  private renderNutrition({ allergens, diets, locale, contains, dietary }: DishNutrition) {
    const allergenItems = allergenIcons(allergens, locale);
    const dietItems = diets.map((label) => ({
      icon: `diet-${label}`,
      name: dietName(label, locale),
    }));
    return allergenItems.length || dietItems.length
      ? html` <wt-disclosure>
          <span class="chips" slot="heading"
            >${chips(allergenItems)}${allergenItems.length && dietItems.length ? html`<span class="separator" aria-hidden="true"></span>` : nothing}${chips(dietItems)}</span
          >
          ${names(contains, allergenItems)}${names(dietary, dietItems)}
        </wt-disclosure>`
      : nothing;
  }

  override render() {
    return html`
      ${this.caption ? html`<p class="caption" part="caption">${this.caption}</p>` : nothing}
      ${
        this.subtitle !== undefined
          ? html`<div class="sheet-heading">
              <div>
                <p class="title"><span part="title">${this.heading}</span></p>
                ${this.subtitle ? html`<div class="subtitle" part="subtitle">${dotParts(this.subtitle.split(" · "))}</div>` : nothing}
              </div>
              <slot name="heading-control"></slot>
            </div>`
          : this.heading || this.price
            ? html`<p class="title">
                ${this.heading ? html`<span part="title">${this.heading}</span>` : nothing}
                ${this.price ? html`<span part="price">${this.price}</span>` : nothing}
              </p>`
            : nothing
      }
      <div class="facts" part="facts"><slot></slot></div>
      <slot name="nutrition-status"></slot>
      ${this.nutrition ? this.renderNutrition(this.nutrition) : nothing}
      <div class="pills" part="pills" ?hidden=${!this.hasPills}>
        <slot name="pills" @slotchange=${this.onPillsChange}></slot>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-dish-facts": WtDishFacts;
  }
}
