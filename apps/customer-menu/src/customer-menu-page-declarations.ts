import type { GuestDeclarations, guestMenuWords } from "@waitron/shared";
import { html, nothing } from "lit";
import { allergenLabels } from "./customer-menu-dish.js";
type Words = ReturnType<typeof guestMenuWords>;
export function icon(name: string, label: string) {
  return html`<wt-icon name=${name} role="img" aria-label=${label} title=${label}></wt-icon>`;
}

export function declarations(
  { allergens, dietary }: GuestDeclarations,
  { language, text }: Words,
  id: string,
) {
  return html`<span class="declarations" lang=${language} id=${id}>
    ${allergenLabels(allergens, { language, text }).map(
      ({ code, kinds, label }) =>
        html`<span>
          ${icon(`allergen-${code}`, label)}
          ${kinds ? html`<span aria-hidden="true">${kinds}</span>` : nothing}
        </span>`,
    )}
    ${dietary.map((diet) => icon(`diet-${diet}`, text[diet]!))}
  </span>`;
}

export function dishWarning(
  words: ReturnType<typeof guestMenuWords>,
  soldOut?: boolean,
  measured?: boolean,
) {
  return soldOut || measured
    ? html`<strong class="choice-caution" lang=${words.language}
        >${soldOut ? words.text.soldOut : words.text.measuredUnavailable}</strong
      >`
    : nothing;
}
