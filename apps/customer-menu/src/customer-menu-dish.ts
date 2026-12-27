import "@waitron/ui/src/components/wt-spinner.js";
import { html, nothing, type TemplateResult } from "lit";
import { choiceCaution } from "./customer-menu-filters.js";
import { pickKey, type Group, type Picks } from "./guest-modifiers.js";
import {
  ALLERGEN_CODES,
  disjunctionList,
  formatMoney,
  formatNameWithQuantity,
  readableQuantity,
  type guestMenuWords,
  type GuestDeclarations,
  type GuestChoice,
  type GuestMember,
  type HardwareUnit,
} from "@waitron/shared";
import { formatDecimalInput } from "@waitron/ui-core/decimal-input";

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
type Unit = { unit?: string; hardwareUnit?: HardwareUnit };

export function amountParts(
  amount: number | string,
  { unit, hardwareUnit }: Unit,
  language: string,
): [amount: string, unit?: string] {
  const read = readableQuantity(String(amount), hardwareUnit);
  return [formatDecimalInput(read.quantity, language), read.unit ?? unit];
}

export function dishText(
  dish: Unit & { name: string; quantity: number | string },
  locale: string,
  showOne = false,
) {
  const [amount, unit] = amountParts(dish.quantity, dish, locale);
  return formatNameWithQuantity(amount, dish.name, unit, showOne);
}

export function guestDishRow(
  name: string,
  choices?: string,
  edit?: TemplateResult | typeof nothing,
) {
  return html`<span>${name}${edit}</span
    >${choices ? html`<span class="description">${choices}</span>` : nothing}`;
}

export function editDishRow(
  { language, text }: Words,
  name: string,
  open: (event: MouseEvent) => void,
  { disabled, busy, description }: { disabled?: boolean; busy?: boolean; description?: string },
) {
  const label = text.changeDish!.replace("{dish}", () => name);
  return html`<span aria-hidden="true"
      >&#160;${busy ? html`<wt-spinner label=${label}></wt-spinner>` : html`<wt-icon name="pencil"></wt-icon>`}</span
    >
    <button
      class="edit-dish"
      lang=${language}
      ?disabled=${disabled}
      aria-label=${label}
      aria-description=${description ?? nothing}
      @click=${open}
    ></button>`;
}

export function countedName(count: number, { name }: { name: string }) {
  return formatNameWithQuantity(String(count), name);
}

export function courseLabel(
  { count, courses }: Extract<GuestMember, { kind: "set_menu" }>["lines"][number],
  language: string,
) {
  const text = disjunctionList(courses, language);
  if (count === 1) return text;
  const amount = new Intl.NumberFormat(language).format(count);
  return formatNameWithQuantity(amount, courses.length > 1 ? `(${text})` : text);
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

export function choiceControls(
  { text, language }: Words,
  radio: ReturnType<typeof choiceRadio>,
  stepper: (
    key: string,
    name: string,
    n: number,
    update: (value: number) => void,
    min: number,
    max: number,
    locked?: boolean,
  ) => TemplateResult,
  soldOut: (item: { productId?: string; variantId?: string | null }) => boolean,
  labelSoldOut: (id: string) => boolean,
  refresh: () => void,
) {
  return (picks: Picks, excluded: readonly string[], prefix: string, locked = false) => ({
    soldOut,
    option: (group: Extract<Group, { kind: "options" }>, i: number) => {
      const id = group.listId!,
        answer = group.labelIds![i]!;
      const disabled = labelSoldOut(answer);
      return html`<label
          >${radio(
            prefix + id,
            group.labels[i]!,
            picks.answers[id] === answer,
            () => {
              picks.answers[id] = answer;
            },
            locked || disabled,
          )}<span>${group.labels[i]}</span></label
        >${disabled ? html`<strong class="choice-caution" lang=${language}>${text.soldOut}</strong>` : nothing}`;
    },
    extra: (
      group: Extract<Group, { kind: "extras" }>,
      item: Extract<Group, { kind: "extras" }>["items"][number],
    ) => {
      const key = pickKey(group, item.productId!);
      const cautioned = soldOut(item) || !!choiceCaution(item, excluded);
      const n = picks.extras[key] ?? 0;
      const used = group.items.reduce(
        (sum, v) => sum + (picks.extras[pickKey(group, v.productId!)] ?? 0),
        0,
      );
      const max = Math.min(
        item.maxQuantity ?? Infinity,
        group.maxPicks == null ? Infinity : group.maxPicks - used + n,
      );
      const update = (value: number) => {
        if (value && group.maxPicks === 1)
          for (const other of group.items) delete picks.extras[pickKey(group, other.productId!)];
        picks.extras[key] = value;
        refresh();
      };
      if (group.maxPicks === 1 && group.minPicks === 1)
        return radio(prefix + group.listId!, "", !!n, () => update(1), locked || cautioned);
      return group.maxPicks === 1 || item.maxQuantity === 1
        ? html`<input
              type="checkbox"
              .checked=${!!n}
              ?disabled=${locked || (!n && (cautioned || (group.maxPicks !== 1 && max <= 0)))}
              @change=${() => update(n ? 0 : 1)}
            /><span class="choice-control-mark" aria-hidden="true"
              ><wt-icon name="choice-check"></wt-icon
            ></span>`
        : stepper(key, item.name, n, update, 0, cautioned ? 0 : max, locked);
    },
  });
}
