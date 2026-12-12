import { type ProductAllergens, allergenName } from "@waitron/shared";
import { type TemplateResult, css, html, nothing } from "lit";
import { currentLocale, t } from "../i18n/t.js";

const SUITABILITY_KEYS = {
  vegan: "diet.vegan",
  vegetarian: "diet.vegetarian",
  halal: "diet.halal",
  kosher: "diet.kosher",
} as const;

function dietBadge(key: string, label: string): TemplateResult {
  return html`<span class="diet-badge diet-${key}" data-diet=${key}>${label}</span>`;
}

/** An extra has its own declarations, separate from the dish's. */
export function extraNutrition(
  extra: {
    addAllergens?: ProductAllergens | null;
    suitableFor?: readonly string[] | null;
  },
  allergensTest: string,
  dietTest: string,
): TemplateResult | typeof nothing {
  const allergens = extra.addAllergens ?? {};
  const codes = Object.keys(allergens).sort();
  const diets = (extra.suitableFor ?? []).filter(
    (label): label is keyof typeof SUITABILITY_KEYS => label in SUITABILITY_KEYS,
  );
  if (codes.length === 0 && diets.length === 0) return nothing;
  const loc = currentLocale();
  const tr = (key: Parameters<typeof t>[0]): string => t(key, loc);
  return html`<span class="extra-nutrition">
    ${
      codes.length > 0
        ? html`<span class="extra-allergens" data-test=${allergensTest}
            >${codes.map(
              (code) => html`<span class="allergen-chip">${allergenName(code, loc)}</span>`,
            )}</span
          >`
        : nothing
    }
    ${
      diets.length > 0
        ? html`<span class="extra-diet" data-test=${dietTest}
            >${diets.map((label) => dietBadge(label, tr(SUITABILITY_KEYS[label])))}</span
          >`
        : nothing
    }
  </span>`;
}

export const allergenChipStyles = css`
  .allergen-chip {
    display: inline-block;
    padding: 0 var(--wt-space-2);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-full, 999px);
  }
`;

/** Shared into each host's `static styles`: a Lit template function cannot carry styles across shadow
 * boundaries. */
export const dietBadgeStyles = css`
  .diet-badge {
    display: inline-block;
    padding: 0 var(--wt-space-2);
    border: 1px solid var(--wt-color-success, var(--wt-color-border));
    border-radius: var(--wt-radius-full, 999px);
    color: var(--wt-color-success);
    font-weight: var(--wt-font-weight-bold, 600);
  }
`;
