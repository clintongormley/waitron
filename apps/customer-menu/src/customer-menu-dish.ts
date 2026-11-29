import {
  ALLERGEN_CODES,
  formatMoney,
  type guestMenuWords,
  type GuestDeclarations,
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
  const text = new Intl.ListFormat(language, { type: "disjunction" }).format(courses);
  return count === 1 ? text : `${new Intl.NumberFormat(language).format(count)} × ${text}`;
}
