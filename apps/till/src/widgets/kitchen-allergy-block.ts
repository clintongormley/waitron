import { kitchenNoteText } from "./row-text.js";
import { kitchenNoteIcon } from "./kitchen-note-icon.js";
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
  .kitchen-allergy > span {
    display: block;
  }
  .kitchen-allergy > .kitchen-allergy-note {
    display: flex;
    font-weight: normal;
    color: var(--wt-color-text);
  }
  .kitchen-allergy-clash {
    font-size: calc(var(--wt-font-size-md) * 16 / 14);
    font-weight: var(--wt-font-weight-bold);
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
  const avoids =
    language === "en" || language === "es"
      ? block.labels[language].avoids.join(", ")
      : regionalList(block.allergens);
  const list = `${t("allergy.allergies_label", language)} ${avoids.toLocaleLowerCase(language)}`;
  return html`<span class="kitchen-allergy" data-kitchen-allergy>
    <span>${fill(t("allergy.for_guest", language), { who: block.who })}</span>
    <span>${list}</span>
    ${block.note ? html`<span class="kitchen-allergy-note line-note" data-note>${kitchenNoteIcon}${kitchenNoteText(block.note)}</span>` : nothing}
    ${block.sentAnyway ? html`<span class="kitchen-allergy-clash">${t("kitchen_allergy.clash", language)}</span>` : nothing}
  </span>`;
}
