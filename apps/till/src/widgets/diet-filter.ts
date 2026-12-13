import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  iconButtonStyles,
  togglePill,
  togglePillStyles,
  trackIconTooltip,
} from "@waitron/ui";
import {
  ALLERGEN_CODES,
  CEREAL_KINDS,
  NUT_KINDS,
  type AllergenCode,
  type Kind,
  allergenLabel,
  allergenName,
} from "@waitron/shared";
import { currentLocale, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import {
  EMPTY_MENU_FILTERS,
  activeFilterCount,
  type DietPredicate,
  type MenuFilters,
} from "../menu-filter.js";
import { trackDialog } from "./track-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";

const OPTIONS = [
  { predicate: "vegan", key: "diet.vegan" },
  { predicate: "vegetarian", key: "diet.vegetarian" },
  { predicate: "no-meat", key: "diet.filter.no_meat" },
  { predicate: "no-fish", key: "diet.filter.no_fish" },
] as const;

@customElement("till-diet-filter")
export class TillDietFilter extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
  }
  static override styles = [
    baseStyles,
    iconButtonStyles,
    togglePillStyles,
    css`
      :host {
        display: block;
      }
      [data-filter-back] {
        min-height: var(--wt-tap-min);
        padding: var(--wt-space-2) var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
        font: inherit;
        text-align: start;
        cursor: pointer;
        overflow-wrap: anywhere;
      }
      [data-filter-back]:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
      h3 {
        font-size: var(--wt-font-size-md);
        margin: var(--wt-space-4) 0 var(--wt-space-2);
      }
      .icon-tooltip {
        inset-inline: auto 0;
      }
      [data-filter-count] {
        margin-inline-start: var(--wt-space-2);
      }
    `,
  ];
  @property({ attribute: false }) selected: MenuFilters = EMPTY_MENU_FILTERS;
  @state() private expanded = false;
  @state() private kindStep: "gluten" | "nuts" | null = null;

  #emit(filters: MenuFilters): void {
    this.dispatchEvent(
      new CustomEvent("menu-filters-selected", {
        detail: { filters },
        bubbles: true,
        composed: true,
      }),
    );
  }
  #diet(predicate: DietPredicate): void {
    const diets = this.selected.diets.includes(predicate)
      ? this.selected.diets.filter((diet) => diet !== predicate)
      : [...this.selected.diets, predicate];
    this.#emit({ ...this.selected, diets });
  }
  #exclude(code: AllergenCode, value: "all" | readonly Kind[] | undefined): void {
    const exclude = { ...this.selected.exclude };
    if (value === undefined) delete exclude[code];
    else exclude[code] = value;
    this.#emit({ ...this.selected, exclude });
  }
  #kind(kind: Kind): void {
    const code = this.kindStep!;
    const current = this.selected.exclude[code];
    const kinds = current === "all" || current === undefined ? [] : current;
    const next = kinds.includes(kind) ? kinds.filter((each) => each !== kind) : [...kinds, kind];
    this.#exclude(code, next.length === 0 ? undefined : next);
  }
  #allergens() {
    return html`<h3>${t("menu.filter.exclude")}</h3>
      <div class="toggle-pills" role="group" aria-label=${t("menu.filter.exclude")}>
        ${ALLERGEN_CODES.map((code) =>
          togglePill({
            label: allergenName(code, currentLocale()),
            pressed: this.selected.exclude[code] !== undefined,
            data: { allergen: code },
            onClick: () => {
              if (code === "nuts" || code === "gluten") this.kindStep = code;
              else this.#exclude(code, this.selected.exclude[code] ? undefined : "all");
            },
          }),
        )}
      </div>`;
  }
  #kinds() {
    const code = this.kindStep!;
    const selected = this.selected.exclude[code];
    const kinds = code === "gluten" ? CEREAL_KINDS : NUT_KINDS;
    return html`<section data-kind-step>
      <button
        type="button"
        data-filter-back
        @click=${() => {
          this.kindStep = null;
        }}
      >
        ${t("action.back")}
      </button>
      <h3>${allergenName(code, currentLocale())}</h3>
      <div class="toggle-pills" role="group" aria-label=${allergenName(code, currentLocale())}>
        ${togglePill({
          label: t("menu.filter.all"),
          pressed: selected === "all",
          data: { test: "kind-all" },
          onClick: () => this.#exclude(code, selected === "all" ? undefined : "all"),
        })}
        ${kinds.map((kind) =>
          togglePill({
            label: allergenLabel(code, { kinds: [kind] }, currentLocale())
              .replace(/^.*\(/, "")
              .replace(/\)$/, ""),
            pressed: selected !== "all" && selected?.includes(kind) === true,
            data: { test: `kind-${kind}` },
            onClick: () => this.#kind(kind),
          }),
        )}
      </div>
    </section>`;
  }
  override render() {
    const count = activeFilterCount(this.selected);
    const label = t("menu.filter.title");
    return html`<button
        type="button"
        class="icon-button"
        data-filter-open
        aria-label=${count ? `${label} ${count}` : label}
        aria-haspopup="dialog"
        @pointerenter=${trackIconTooltip}
        @pointerleave=${trackIconTooltip}
        @focus=${trackIconTooltip}
        @blur=${trackIconTooltip}
        @click=${() => {
          this.kindStep = null;
          this.expanded = true;
        }}
      >
        <wt-icon name="menu-filter" size="lg"></wt-icon>
        <span class="icon-tooltip" aria-hidden="true">${label}</span>
        ${count ? html`<span data-filter-count>${count}</span>` : nothing}
      </button>
      ${html`<wt-dialog
        ${trackDialog()}
        .open=${this.expanded}
        .heading=${t("menu.filter.title")}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          this.expanded = false;
        }}
      >
        ${
          this.kindStep
            ? this.#kinds()
            : html`<h3>${t("menu.filter.include")}</h3>
                <div class="toggle-pills" role="group" aria-label=${t("menu.filter.include")}>
                  ${OPTIONS.map((opt) =>
                    togglePill({
                      label: t(opt.key),
                      pressed: this.selected.diets.includes(opt.predicate),
                      data: { test: `diet-filter-${opt.predicate}` },
                      onClick: () => this.#diet(opt.predicate),
                    }),
                  )}
                </div>
                ${this.#allergens()}`
        }
        <wt-form-actions slot="footer">
          <wt-button
            slot="cancel"
            data-filter-close
            variant="secondary"
            @click=${() => {
              this.expanded = false;
            }}
            >${t("equipment.close")}</wt-button
          >
          <wt-button
            data-filter-clear
            variant="secondary"
            @click=${() => this.#emit(EMPTY_MENU_FILTERS)}
            >${t("menu.filter.clear")}</wt-button
          >
        </wt-form-actions>
      </wt-dialog>`}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-diet-filter": TillDietFilter;
  }
}
