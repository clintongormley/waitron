import { html, nothing } from "lit";
import {
  ALLERGEN_CODES,
  disjunctionList,
  formatMoney,
  type guestMenuWords,
  type GuestDeclarations,
  type GuestChoice,
  type GuestMember,
} from "@waitron/shared";

type Words = ReturnType<typeof guestMenuWords>;

export function allergenLabels(allergens: GuestDeclarations["allergens"], { text }: Words) {
  return ALLERGEN_CODES.filter((code) => allergens && Object.hasOwn(allergens, code)).map(
    (code) => {
      const kinds = allergens![code]!.kinds?.map((kind) => text[kind]!).join(", ");
      return { code, kinds, label: kinds ? `${text[code]} (${kinds})` : text[code]! };
    },
  );
}

export function unitRate(unit: string) {
  return unit === "" ? "" : `/${unit}`;
}

export function dishPrice(
  { price: { min, max }, unit }: Extract<GuestMember, { kind: "product" }>,
  language: string,
) {
  const minimum = formatMoney(min, language);
  return `${min === max ? minimum : `${minimum}–${formatMoney(max, language)}`}${unitRate(unit)}`;
}
export function courseLabel(
  { count, courses }: Extract<GuestMember, { kind: "set_menu" }>["lines"][number],
  language: string,
) {
  const text = disjunctionList(courses, language);
  return count === 1 ? text : `${new Intl.NumberFormat(language).format(count)} × ${text}`;
}

export function declarationLabels({ allergens, dietary }: GuestDeclarations, words: Words) {
  return {
    allergens: allergenLabels(allergens, words).map(({ code, label }) => ({
      icon: `allergen-${code}`,
      label,
    })),
    diets: dietary.map((diet) => ({ icon: `diet-${diet}`, label: words.text[diet]! })),
  };
}

export function namedAllergenLabels(
  { name, allergens }: Pick<GuestChoice, "name" | "allergens">,
  words: Words,
) {
  return allergenLabels(allergens, words).map(({ code, kinds, label }) => ({
    icon: `allergen-${code}`,
    label: `${name}: ${kinds || label}`,
    category: kinds ? words.text[code] : undefined,
  }));
}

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

export function dishWarning(words: Words, soldOut?: boolean, measured?: boolean) {
  return soldOut || measured
    ? html`<strong class="choice-caution" lang=${words.language}
        >${soldOut ? words.text.soldOut : words.text.measuredUnavailable}</strong
      >`
    : nothing;
}

export const choiceRadio =
  (refresh: () => void) =>
  (name: string, label: string, checked: boolean, select: () => void, disabled = false) =>
    html`<input
        type="radio"
        ?disabled=${disabled}
        name=${name}
        aria-label=${label || nothing}
        .checked=${checked}
        @change=${() => {
          select();
          refresh();
        }}
      /><span class="choice-control-mark" aria-hidden="true"></span>`;
