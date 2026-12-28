import { EMPTY_REQUIRED } from "@waitron/ui";
import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import {
  allergenChoices,
  allergenKindChoices,
  baseStyles,
  fieldFeedbackStyles,
  visuallyHiddenStyles,
  togglePill,
  togglePillStyles,
  type TogglePillOptions,
} from "@waitron/ui";
import { type Kind, DIETARY_LABELS, type DietaryLabel } from "@waitron/shared";
import type { InheritedValues } from "@waitron/shared";
import { allergenName, allergenKindName } from "../i18n/domain.js";
import { fill, t } from "../i18n/t.js";
import {
  dietaryPresentation,
  type NutritionChange,
  type NutritionValue,
} from "./product-nutrition.js";

@customElement("dashboard-product-nutrition-picker")
export class ProductNutritionPicker extends LitElement {
  static override styles = [
    baseStyles,
    fieldFeedbackStyles,
    togglePillStyles,
    css`
      :host {
        display: grid;
        gap: var(--wt-space-4);
      }
      .group {
        display: grid;
        gap: var(--wt-space-2);
        min-width: 0;
      }
      .heading {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-normal);
      }
      .visually-hidden {
        ${visuallyHiddenStyles}
      }
      .kinds .toggle-pill[aria-invalid="true"] {
        border-color: var(--wt-color-danger);
      }
      .kinds {
        flex: 1 0 calc(100% - var(--wt-space-3));
        min-width: 0;
        display: grid;
        gap: var(--wt-space-2);
        margin-inline-start: var(--wt-space-3);
        padding-inline-start: var(--wt-space-3);
      }
      .status {
        color: var(--wt-color-text-muted);
      }
      .status.unreviewed {
        color: var(--wt-color-warning);
      }
    `,
  ];
  @property({ attribute: false }) value: NutritionValue = {
    allergens: null,
    dietaryDeclarations: [],
  };
  @property({ attribute: false }) inherited: InheritedValues | null = null;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) errors: Record<string, string> = {};

  #emit(event: Event, change: NutritionChange): void {
    event.stopPropagation();
    if (this.busy) return;
    this.dispatchEvent(
      new CustomEvent<NutritionChange>("wt-nutrition-change", {
        detail: change,
        bubbles: true,
        composed: true,
      }),
    );
  }

  #pillOptions(
    choice: string,
    label: string,
    selected: boolean,
    handler: (event: Event) => void,
    {
      icon,
      hint,
      readonly = false,
      inherited = false,
      dashed = false,
      field = "",
    }: {
      icon?: string;
      hint?: string;
      readonly?: boolean;
      inherited?: boolean;
      dashed?: boolean;
      field?: string;
    } = {},
  ): TogglePillOptions {
    return {
      label,
      hint,
      icon,
      pressed: selected,
      derived: readonly || inherited,
      dashed,
      disabled: this.busy || readonly,
      name: field || choice,
      errorId: this.errors[field] ? `${field}-error` : undefined,
      data: { choice },
      onClick: (event: Event) => {
        if (readonly) {
          event.stopPropagation();
          return;
        }
        handler(event);
      },
    };
  }

  #allergen(code: string, event: Event): void {
    const next = structuredClone(this.value.allergens ?? {});
    if (Object.hasOwn(next, code)) delete next[code];
    else next[code] = {};
    this.#emit(event, { field: "allergens", value: Object.keys(next).length ? next : null });
  }

  #kind(code: "gluten" | "nuts", kind: Kind, event: Event): void {
    if (this.value.allergens === null) {
      event.stopPropagation();
      return;
    }
    const next = structuredClone(this.value.allergens);
    const kinds = next[code]?.kinds ?? [];
    next[code] = {
      kinds: kinds.includes(kind) ? kinds.filter((entry) => entry !== kind) : [...kinds, kind],
    };
    this.#emit(event, { field: "allergens", value: next });
  }

  #diet(label: DietaryLabel, event: Event): void {
    const chosen = new Set(this.value.dietaryDeclarations ?? []);
    if (chosen.has(label)) chosen.delete(label);
    else chosen.add(label);
    const next = DIETARY_LABELS.filter((entry) => chosen.has(entry));
    this.#emit(event, {
      field: "dietaryDeclarations",
      value: this.inherited && !next.length ? null : next,
    });
  }

  focusField(field: string): void {
    this.shadowRoot?.querySelector<HTMLElement>(`[name="${field}"]:not(:disabled)`)?.focus();
  }

  #error(field: string): TemplateResult | typeof nothing {
    if (this.errors[field] === EMPTY_REQUIRED)
      return html`<span class="visually-hidden" id=${`${field}-error`}
        >${t("content_languages.required")}</span
      >`;
    return this.errors[field]
      ? html`<p class="error" role="alert" id=${`${field}-error`}>${this.errors[field]}</p>`
      : nothing;
  }

  #kinds(
    code: "gluten" | "nuts",
    effective: NonNullable<NutritionValue["allergens"]>,
    inheriting: boolean,
  ) {
    const field = `allergens-${code}`;
    return html`<div
      class="kinds"
      data-field=${field}
      role="group"
      aria-label=${allergenName(code)}
    >
      <div class="choices toggle-pills">
        ${allergenKindChoices(code, (kind) =>
          this.#pillOptions(
            `kind-${code}-${kind}`,
            allergenKindName(kind),
            effective[code]!.kinds?.includes(kind) ?? false,
            (event) => this.#kind(code, kind, event),
            { readonly: inheriting, inherited: inheriting, field },
          ),
        )}
      </div>
      ${this.#error(field)}
    </div>`;
  }

  override render() {
    const inheriting = this.inherited !== null && this.value.allergens === null;
    const effective = inheriting ? this.inherited!.allergens : this.value.allergens;
    const none = this.value.allergens !== null && Object.keys(this.value.allergens).length === 0;
    const dietary = dietaryPresentation(
      this.inherited ? this.value.dietaryDeclarations : (this.value.dietaryDeclarations ?? []),
      this.inherited?.dietaryDeclarations ?? [],
    );
    return html`<div class="group" role="group" aria-label=${t("modifiers.allergens")}>
        <span class="heading">${t("modifiers.allergens")}</span>
        ${inheriting && (effective === null || Object.keys(effective).length === 0) ? html`<span data-test="inherited-status" class=${`status inherited ${effective === null ? "unreviewed" : ""}`}>${t(effective === null ? "editor.allergens_unreviewed" : "editor.nutrition.allergens_none")}</span>` : nothing}
        <div class="choices toggle-pills">
          ${
            this.inherited
              ? togglePill(
                  this.#pillOptions("inherit", t("inherit.label"), inheriting, (event) =>
                    this.#emit(event, { field: "allergens", value: null }),
                  ),
                )
              : nothing
          }
          ${togglePill(
            this.#pillOptions(
              "none",
              t("editor.nutrition.contains_none"),
              none,
              (event) => this.#emit(event, { field: "allergens", value: none ? null : {} }),
              { dashed: true, field: "allergens" },
            ),
          )}
          ${allergenChoices(
            (code) => {
              const selected = effective !== null && Object.hasOwn(effective, code);
              return this.#pillOptions(
                `allergen-${code}`,
                allergenName(code),
                selected,
                (event) => this.#allergen(code, event),
                { readonly: inheriting && selected, inherited: inheriting && selected },
              );
            },
            { renderKinds: (code) => this.#kinds(code, effective!, inheriting) },
          )}
        </div>
        ${this.#error("allergens")}
      </div>
      <div class="group" role="group" aria-label=${t("editor.nutrition.dietary")}>
        <span class="heading">${t("editor.nutrition.dietary")}</span>
        <div class="choices toggle-pills">
          ${DIETARY_LABELS.map((label) => {
            const implied = dietary.implied.find((entry) => entry.label === label);
            const selected = dietary.chosen.includes(label) || implied !== undefined;
            const hint = implied
              ? fill("editor.nutrition.from", { label: t(`editor.diet.${implied.from}`) })
              : "";
            return togglePill(
              this.#pillOptions(
                `diet-${label}`,
                t(`editor.diet.${label}`),
                selected,
                (event) => this.#diet(label, event),
                {
                  icon: `diet-${label}`,
                  hint,
                  readonly: !dietary.inherited && implied !== undefined,
                  inherited: dietary.inherited && selected,
                },
              ),
            );
          })}
        </div>
      </div>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-product-nutrition-picker": ProductNutritionPicker;
  }
}
