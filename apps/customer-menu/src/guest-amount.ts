import {
  isTypedAmount,
  storedFromTyped,
  typedUnit,
  typedFromStored,
  readableQuantity,
  formatNameWithQuantity,
  guestQuantityLimit,
  type GuestMember,
} from "@waitron/shared";
import { formatDecimalInput, parseDecimalInput } from "@waitron/ui-core/decimal-input";
import "@waitron/ui/src/components/wt-price-input.js";
import { html } from "lit";
import { validAmount, type DishEntry } from "./customer-menu-basket.js";
import type { Picks } from "./guest-modifiers.js";

export interface DishDraft {
  dish: Extract<GuestMember, { kind: "product" }>;
  picks: Picks;
  count: number;
  raw?: string;
  id?: string;
}

export function amountField(
  draft: DishDraft,
  language: string,
  text: Record<string, string>,
  refresh: () => void,
  saved?: number,
  locked = false,
) {
  const { measure } = draft.dish;
  if (!measure) return;
  const limit = guestQuantityLimit(measure.hardwareUnit);
  const code = measure.hardwareUnit;
  const weight = code === "kg" || code === "g" || code === "mg";
  const original =
    saved === undefined ? "" : code ? typedFromStored(String(saved), code) : String(saved);
  const raw = draft.raw ?? original;
  const parsed = code
    ? isTypedAmount(raw)
      ? storedFromTyped(raw, code)
      : undefined
    : parseDecimalInput(raw);
  const value = parsed && validAmount(Number(parsed), measure) ? Number(parsed) : undefined;
  const maximum = Math.min(saved ?? Infinity, limit);
  let error = "";
  if (Number(parsed) > maximum) {
    const amount = amountLabel(String(maximum), draft.dish, language).amount;
    error = weight
      ? text.maximumWeight!.replace("{amount}", amount)
      : text.maximumDish!.replace("{count}", amount);
  } else if (raw && !value) {
    error = code || !measure.precision ? text.wholeDishAmount : text.invalidDishAmount;
  }
  return {
    unitId: measure.id,
    value,
    invalid: !!error,
    prompt: error
      ? draft.id || saved !== undefined
        ? text.save
        : text.add
      : raw
        ? undefined
        : weight
          ? text.enterWeight
          : text.enterAmount,
    focus(event: MouseEvent) {
      (event.currentTarget as HTMLElement)
        .closest(".detail")
        ?.querySelector("wt-price-input")
        ?.focus();
    },
    field: html`<wt-price-input
      fixed-unit
      ?disabled=${locked}
      required
      lang=${language}
      decimal-locale=${language}
      inputmode=${!code && measure.precision ? "decimal" : "numeric"}
      label=${weight ? text.weight : text.dishAmount}
      unit=${code ? typedUnit(code) : draft.dish.unit}
      .value=${raw}
      .error=${error}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        draft.raw = event.detail.value;
        refresh();
      }}
    ></wt-price-input>`,
  };
}

export function cutLabel(dish: DishDraft["dish"], entry: DishEntry, language: string) {
  const label = amountLabel(String(entry.count), dish, language);
  return { ...label, name: formatNameWithQuantity(label.value, dish.name, label.unit) };
}

function amountLabel(
  stored: string,
  item: Pick<DishDraft["dish"], "measure" | "unit">,
  language: string,
) {
  const code = item.measure?.hardwareUnit;
  const read = readableQuantity(stored, code);
  const value = formatDecimalInput(read.quantity, language);
  const unit = read.unit ?? item.unit;
  return {
    code,
    stored,
    amount: value + " " + unit,
    value,
    unit,
  };
}

export function cutButton(
  dish: DishDraft["dish"],
  entry: DishEntry,
  language: string,
  name: string,
  remove: string | undefined,
  edit: (event: MouseEvent, draft: DishDraft) => void,
  cancel: () => void,
) {
  const { code, stored, amount } = cutLabel(dish, entry, language);
  return html`<wt-button
    class="add-dish"
    variant="secondary"
    aria-label=${remove ? remove.replace("{dish}", name) : name + " (" + amount + ")"}
    @click=${(event: MouseEvent) => {
      if (remove) return cancel();
      edit(event, {
        dish,
        picks: structuredClone(entry.picks),
        count: 1,
        raw: code ? typedFromStored(stored, code) : stored,
      });
    }}
    >${remove ? remove.replace("{dish}", dish.name) : amount}</wt-button
  >`;
}

export function removeCut(
  { id, dish }: DishDraft,
  text: Record<string, string>,
  remove: (id: string) => void,
) {
  return id
    ? html`<wt-button variant="secondary" @click=${() => remove(id)}
        >${text.removeDish!.replace("{dish}", dish.name)}</wt-button
      >`
    : undefined;
}
