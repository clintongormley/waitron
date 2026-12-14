import { css, html, nothing, type TemplateResult } from "lit";
import type { KitchenAllergyBlock } from "@waitron/module";
import { allergenLabel, conjunctionList } from "@waitron/shared";
import { currentLocale, fill, t } from "../i18n/t.js";

export const kitchenAllergyStyles = css`
  .kitchen-allergy {
    display: block;
    flex-basis: 100%;
    min-width: 0;
    color: var(--wt-color-danger);
    font-weight: var(--wt-font-weight-bold);
    overflow-wrap: anywhere;
    white-space: normal;
  }
  .kitchen-allergy-note,
  .kitchen-allergy-clash {
    display: block;
  }
  .kitchen-allergy-marker {
    background: var(--wt-color-danger);
    color: var(--wt-color-on-danger);
    border-radius: calc((var(--wt-radius-sm) + var(--wt-radius-md)) / 2);
    padding: var(--wt-space-1) var(--wt-space-2);
    font-weight: var(--wt-font-weight-kitchen-allergy);
    text-transform: uppercase;
  }
`;

function allergyLanguage() {
  const locale = currentLocale();
  if (locale === "ca-ES" || locale === "ca-ES-valencia" || locale === "gl-ES") return locale;
  return locale.split("-")[0] === "es" ? "es" : "en";
}

export function kitchenAllergyMarker(visible: boolean): TemplateResult | typeof nothing {
  return visible
    ? html`<span
        class="kitchen-allergy-marker"
        data-allergy-marker
        role="img"
        aria-label=${t("kitchen_allergy.marker", allergyLanguage())}
        >${t("kitchen_allergy.label", allergyLanguage())}</span
      >`
    : nothing;
}

export function kitchenAllergyBlock(
  block: KitchenAllergyBlock | null,
): TemplateResult | typeof nothing {
  if (block === null) return nothing;
  const language = allergyLanguage();
  const regionalList = (allergens: KitchenAllergyBlock["allergens"]) =>
    conjunctionList(
      Object.entries(allergens).map(([code, entry]) => allergenLabel(code, entry, language)),
      language,
    );
  // Keep the captured English and Spanish labels. The regional boards name the same recorded
  // avoids and clashes using the staff catalogue.
  const lists =
    language === "en" || language === "es"
      ? {
          avoids: block.labels[language].avoids.join(", "),
          clashes: block.labels[language].clashes.join(", "),
        }
      : { avoids: regionalList(block.allergens), clashes: regionalList(block.clashes) };
  const heading = fill(t("kitchen_allergy.line", language), {
    who: block.who,
    allergens: lists.avoids,
  });
  return html`<span class="kitchen-allergy" data-kitchen-allergy>
    <span>${heading}</span>
    ${block.note ? html`<span class="kitchen-allergy-note">${block.note}</span>` : nothing}
    ${
      lists.clashes === ""
        ? nothing
        : html`<span class="kitchen-allergy-clash"
            >${fill(t("kitchen_allergy.clash", language), { allergens: lists.clashes })}</span
          >`
    }
  </span>`;
}
