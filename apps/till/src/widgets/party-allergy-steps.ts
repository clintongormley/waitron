import { css, html, nothing } from "lit";
import { allergenIcons, buttonRowStyles } from "@waitron/ui";
import type { AllergyDish, AllergyGuestInput } from "@waitron/module";
import { allergyGuestName, allergenLabel, type ProductAllergens } from "@waitron/shared";
import { clockTime, currentLocale, fill, t } from "../i18n/t.js";
import { dishAllergyClash } from "../state/party-allergy.js";
import { dishQuantityText, storedExtraLabel } from "./dish-format.js";
import "@waitron/ui/src/components/wt-choice-tile.js";

export const checkSheetRows = css`
  wt-step-sheet::part(rows) {
    padding-block-start: var(--wt-space-3);
    scroll-padding-block-start: var(--wt-space-1);
  }
`;

export const allergyStepStyles = css`
  .allergen-fieldset[aria-invalid="true"] > legend {
    color: var(--wt-color-danger);
  }
  .allergen-kinds[aria-invalid="true"] .toggle-pill {
    border-color: var(--wt-color-danger);
  }
  :host {
    display: block;
    min-width: 0;
  }
  .content {
    display: grid;
    gap: var(--wt-space-4);
    width: var(--wt-form-max-width);
    max-width: 100%;
  }
  wt-step-sheet .content {
    width: 100%;
    padding-inline: var(--wt-space-1);
  }
  wt-step-sheet .content:has(.guest) {
    padding-inline: calc(var(--wt-space-2) + var(--wt-field-line-width));
  }
  wt-step-sheet .guest {
    padding: 0;
    border: 0;
  }
  ${checkSheetRows}
  wt-step-sheet::part(heading) {
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-xl);
    letter-spacing: normal;
    text-transform: none;
  }
  wt-foot-button-bar {
    margin-inline: calc(-1 * var(--wt-space-1));
    --wt-foot-actions-wrap: nowrap;
  }
  wt-foot-button-bar::part(footer) {
    border: 0;
    padding: 0;
  }
  wt-foot-button-bar wt-button {
    flex: 1 1 0;
  }
  wt-foot-button-bar[data-alert] {
    --wt-foot-actions-wrap: wrap;
  }
  wt-foot-button-bar[data-alert] wt-button {
    flex: 0 1 auto;
  }
  wt-foot-button-bar[data-alert] [data-primary] {
    margin-inline-start: auto;
  }
  wt-foot-button-bar[data-stacked] wt-button {
    flex-grow: 1;
  }
  .content[tabindex="-1"]:focus {
    outline: none;
  }
  .guest {
    display: grid;
    gap: var(--wt-space-2);
    padding: var(--wt-space-3);
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .guest > [data-delete] {
    justify-self: start;
  }
  ${buttonRowStyles}
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }
  .muted + .actions {
    margin-block-start: var(--wt-space-2);
  }
  .muted {
    color: var(--wt-color-text-muted);
  }
  p {
    margin: 0;
  }

  .answers {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--wt-space-2);
  }
  wt-choice-tile[data-dish]::part(button) {
    min-block-size: calc(var(--wt-tap-min) + var(--wt-space-4) + var(--wt-space-1));
    padding-block: calc(var(--wt-space-3) - var(--wt-choice-border-width));
    font-size: var(--wt-font-size-md);
  }
  .nutrition-marks {
    display: inline-flex;
    flex-wrap: wrap;
    gap: var(--wt-space-1);
    vertical-align: middle;
  }
  .nutrition-marks wt-icon {
    inline-size: var(--wt-space-4);
    block-size: var(--wt-space-4);
    --wt-action-native-icon-color: var(--wt-color-text-muted);
  }
  .clash {
    display: grid;
    gap: var(--wt-space-1);
    overflow-wrap: anywhere;
  }
  .clash + .clash {
    padding-block-start: var(--wt-space-4);
    border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
  }
  .clash header {
    display: flex;
    justify-content: space-between;
    gap: var(--wt-space-3);
  }
  .clash header strong:first-child {
    font-size: var(--wt-font-size-lg);
  }
  .clash .matches {
    list-style: none;
    margin: 0;
    padding-inline-start: var(--wt-space-4);
  }
  .contains,
  .alert-title {
    color: var(--wt-color-danger);
  }
  .contains {
    font-size: var(--wt-font-size-md);
  }
  .alert-title [data-danger-icon] {
    flex: none;
    inline-size: var(--wt-font-size-lg);
    block-size: var(--wt-font-size-lg);
  }
  .alert-title {
    display: flex;
    gap: var(--wt-space-2);
    align-items: center;
    margin: 0;
    padding: var(--wt-space-2) calc(var(--wt-space-5) - var(--wt-space-1));
    font-size: var(--wt-font-size-xl);
  }
`;

export function allergenList(allergens: ProductAllergens, codes = Object.keys(allergens)) {
  const locale = currentLocale();
  return codes
    .map((code) => allergenLabel(code, allergens[code]!, locale).toLocaleLowerCase(locale))
    .join(", ");
}

function dishLabel(dish: AllergyDish) {
  return dishQuantityText(dish.name, dish.quantity, dish);
}

export function containsList(allergens: ProductAllergens, codes: string[]) {
  return fill(t("allergy.contains_list"), { allergens: allergenList(allergens, codes) });
}

function marks(allergens: ProductAllergens | null) {
  if (allergens === null) return html`<span>${t("allergy.unknown")}</span>`;
  const icons = allergenIcons(allergens, currentLocale());
  if (!icons.length) return nothing;
  return html`<span class="nutrition-marks"
    >${icons.map(
      ({ icon, name }) =>
        html`<wt-icon name=${icon} role="img" aria-label=${name} title=${name}></wt-icon>`,
    )}</span
  >`;
}

export function allergyDishChoice(
  dish: AllergyDish,
  index: number,
  guestIndex: number,
  selected: boolean,
  takenBy: AllergyGuestInput | undefined,
  disabled: boolean,
  toggle: () => void,
  editOwner?: AllergyGuestInput,
) {
  const [warning] = editOwner ? dishAllergyClash(dish, [editOwner], editOwner) : [];
  return html`<wt-choice-tile
    data-dish=${index}
    data-tick=${`${guestIndex}:${index}`}
    round-check
    label-weight="medium"
    .label=${dishLabel(dish)}
    .hint=${takenBy ? fill(t("allergy.taken"), { who: allergyGuestName(takenBy.who, currentLocale()) }) : ""}
    .checkPosition=${takenBy ? "none" : "end"}
    .selected=${selected}
    ?disabled=${disabled || !!takenBy}
    @click=${toggle}
    ><div slot="detail">
      ${marks(dish.allergens)}
      ${dish.sentAt ? html`<p data-sent>${fill(t("allergy.sent"), { time: clockTime(Date.parse(dish.sentAt)) })}</p>` : nothing}
      ${dish.extras.map((extra, i) => html`<p data-extra=${`${index}:${i}`}>+ ${storedExtraLabel(extra, dish.quantity)} ${marks(extra.allergens)}</p>`)}
      ${warning ? html`<strong class="contains">${containsList(warning.allergens, warning.codes)}</strong>` : nothing}
    </div></wt-choice-tile
  >`;
}

export function allergyAlert(clashes: ReturnType<typeof dishAllergyClash>, counter: boolean) {
  return clashes.map(
    ({ dish, owner, allergens, codes, matches }) =>
      html`<section class="clash" data-clash>
        <header>
          <strong>${dishLabel(dish)}</strong>
          ${
            owner
              ? html`<strong
                  >${fill(t("allergy.for_guest"), { who: allergyGuestName(owner.who, currentLocale()) })}</strong
                >`
              : counter
                ? nothing
                : html`<strong>${t("allergy.for_table")}</strong>`
          }
        </header>
        <strong class="contains">${containsList(allergens, codes)}</strong>
        ${
          owner
            ? html`<p>
                <span class="muted">${t("allergy.allergies_label")}</span>
                ${allergenList(owner.allergens)}
              </p>`
            : html`<div>
                <p class="muted">${t("allergy.allergies_label")}</p>
                <ul class="matches" role="list">
                  ${matches.map(
                    ({ guest, codes: matched }) =>
                      html`<li>
                        ${fill(t("allergy.guest_line"), {
                          who: allergyGuestName(guest.who, currentLocale()),
                          list: allergenList(allergens, matched),
                        })}
                      </li>`,
                  )}
                </ul>
              </div>`
        }
      </section>`,
  );
}
