import { css, html, nothing } from "lit";
import { allergenIcons, NUTRITION_ICONS, registerIcons, type WtIconSize } from "@waitron/ui";
import { type DietaryLabel, type ProductAllergens, dietName } from "@waitron/shared";
import { currentLocale } from "../i18n/t.js";

registerIcons(NUTRITION_ICONS);

// wt-icon reads no label; role and aria-label give it its name.
function namedIcon(name: string, label: string, size: WtIconSize) {
  return html`<wt-icon name=${name} size=${size} role="img" aria-label=${label}></wt-icon>`;
}

export function nutritionIcons(
  allergens: ProductAllergens | null | undefined,
  labels: readonly DietaryLabel[],
  { size = "md" }: { size?: WtIconSize } = {},
) {
  if (allergens == null) return nothing;
  const locale = currentLocale();
  const items = allergenIcons(allergens, locale);
  if (items.length === 0 && labels.length === 0) return nothing;
  return html`<span class="nutrition-icons">
    ${items.map(({ icon, name }) => namedIcon(icon, name, size))}
    ${labels.map((label) => namedIcon(`diet-${label}`, dietName(label, locale), size))}
  </span>`;
}

export const nutritionIconStyles = css`
  .nutrition-icons {
    display: inline-flex;
    flex-wrap: wrap;
    gap: var(--wt-space-1);
    vertical-align: middle;
    margin-inline-start: var(--wt-space-2);
  }
  .nutrition-icons wt-icon {
    color: var(--wt-color-text-muted);
  }
`;
