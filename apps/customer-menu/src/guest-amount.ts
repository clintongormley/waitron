import { guestQuantityLimit, type GuestMember } from "@waitron/shared";
import { parseDecimalInput } from "@waitron/ui-core/decimal-input";
import "@waitron/ui/src/components/wt-price-input.js";
import { html } from "lit";
import { validAmount } from "./customer-menu-basket.js";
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
) {
  const item = draft.dish.variants.find((v) => v.variantId === draft.picks.variant) ?? draft.dish;
  const { measure } = item;
  if (!measure) return;
  const limit = guestQuantityLimit(measure.hardwareUnit);
  const weight = Number.isFinite(limit);
  const raw = draft.raw ?? "";
  const parsed = parseDecimalInput(raw);
  const value = parsed && validAmount(Number(parsed), measure) ? Number(parsed) : undefined;
  const error =
    !raw || value ? "" : Number(parsed) > limit ? text.maximumWeight : text.invalidAmount;
  return {
    unitId: measure.id,
    value,
    prompt: value ? undefined : weight ? text.enterWeight : text.enterAmount,
    field: html`<wt-price-input
      fixed-unit
      required
      lang=${language}
      decimal-locale=${language}
      inputmode=${measure.precision ? "decimal" : "numeric"}
      label=${weight ? text.weight : text.amount}
      unit=${item.unit}
      .value=${raw}
      .error=${error}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        draft.raw = event.detail.value;
        refresh();
      }}
    ></wt-price-input>`,
  };
}
