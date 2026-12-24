import { allergyGuestName } from "@waitron/shared";
import { dangerIcon } from "@waitron/ui/src/danger-panel.js";
import type { HeldAllergies } from "../api/station-queue-types.js";
import { kitchenNoteLine } from "./row-text.js";
import { css, html, nothing, type TemplateResult } from "lit";
import type { KitchenAllergyBlock } from "@waitron/module";
import { type AllergenMap, allergenLabel, conjunctionList } from "@waitron/shared";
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
  .kitchen-allergy-guest {
    margin-inline-start: calc(var(--wt-space-3) + var(--wt-space-1) / 2);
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
  if (locale === "ca-ES" || locale === "ca-ES-valencia" || locale === "gl-ES" || locale === "eu-ES")
    return locale;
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
  if ("forTable" in block)
    return html`<span class="kitchen-allergy" data-kitchen-allergy>
      ${block.forTable ? html`<span>${t("allergy.for_table", language)}</span>` : nothing}
      <span>${t("allergy.allergies_label", language)}</span>
      ${block.guests.map((guest) => {
        const labels =
          language === "en" || language === "es"
            ? guest.labels[language].join(", ")
            : allergyList(guest.clashes, language);
        return html`<span class="kitchen-allergy-guest"
          >${allergyGuestName(guest.who, language)}: ${labels.toLocaleLowerCase(language)}</span
        >`;
      })}
    </span>`;
  const avoids =
    language === "en" || language === "es"
      ? block.labels[language].avoids.join(", ")
      : allergyList(block.allergens, language);
  const list = `${t("allergy.allergies_label", language)} ${avoids.toLocaleLowerCase(language)}`;
  return html`<span class="kitchen-allergy" data-kitchen-allergy>
    <span
      >${fill(t("allergy.for_guest", language), { who: allergyGuestName(block.who, language) })}</span
    >
    <span>${list}</span>
    ${block.note ? kitchenNoteLine(block.note, "kitchen-allergy-note line-note") : nothing}
    ${block.sentAnyway ? html`<span class="kitchen-allergy-clash">${t("kitchen_allergy.clash", language)}</span>` : nothing}
  </span>`;
}

function allergyList(allergens: AllergenMap, language: ReturnType<typeof allergyLanguage>) {
  const names = Object.entries(allergens).map(([code, entry]) =>
    allergenLabel(code, entry, language),
  );
  return language === "en" || language === "es"
    ? names.join(", ")
    : conjunctionList(names, language);
}

export function tableAllergyBand(guests?: HeldAllergies) {
  if (!guests?.length) return nothing;
  const language = allergyLanguage();
  const heading = t("kitchen_allergy.table", language);
  const lines = guests.map(({ who, allergens }) =>
    fill(t("allergy.guest_line", language), {
      who: allergyGuestName(who, language),
      list: allergyList(allergens, language).toLocaleLowerCase(language),
    }),
  );
  return html`<div class="table-allergy">
    ${dangerIcon("warning")}
    <div>
      ${
        lines.length === 1
          ? html`<p>${heading} · ${lines[0]}</p>`
          : html`${heading}${lines.map((line) => html`<p class="kitchen-allergy-guest">${line}</p>`)}`
      }
    </div>
  </div>`;
}
