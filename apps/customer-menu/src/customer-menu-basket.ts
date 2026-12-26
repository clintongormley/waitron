import type { DishEdit } from "./guest-dish.js";
import {
  findGuestDish,
  grossOf,
  sumDecimals,
  type GuestMember,
  type PublicGuestMenu,
} from "@waitron/shared";
import { findSet, SetSelection } from "./guest-set-menu.js";
import { evaluate, type Picks } from "./guest-modifiers.js";

type Dish = Extract<GuestMember, { kind: "product" }>;

export function lineFor(dish: Dish, picks: Picks, count: number) {
  const variant = dish.variants.find((v) => v.variantId === picks.variant);
  const { names, amounts, options, extras, missing, excess } = evaluate(
    dish.modifiers,
    picks,
    count,
  );
  if (variant) names.unshift(variant.name);
  amounts.push(grossOf(variant?.price ?? dish.price.min, String(count)));
  const id =
    variant || dish.modifiers.length
      ? JSON.stringify([dish.menuItemId, picks.variant, options, extras])
      : dish.menuItemId!;
  return {
    selection: {
      kind: "dish",
      quantity: count,
      menuItemId: dish.menuItemId,
      variantId: picks.variant ?? null,
      options,
      extras,
    },
    id,
    dish,
    count,
    amount: sumDecimals(amounts),
    names,
    description: names.join(", "),
    excess,
    missing,
  };
}

export function orderable(dish: Dish) {
  return (
    dish.menuItemId &&
    dish.counted &&
    dish.variants.every((v) => v.variantId) &&
    dish.modifiers.every((g) => g.listId)
  );
}

export type DishEntry = { offer: string; count: number; picks: Picks };
export type SavedEntry = DishEntry | { set: string; picks: SetSelection["picks"] };

export function restoreBasket(
  menu: PublicGuestMenu,
  entries: SavedEntry[],
  counts: Map<string, DishEntry | SetSelection>,
  repeating = false,
) {
  let nextSet = 0;
  for (const entry of entries) {
    if ("set" in entry) {
      const set = findSet(menu.members, entry.set);
      if (!set || set.lines.length !== entry.picks.length) continue;
      const serving = new SetSelection(set, entry.picks);
      const line = serving.line(set);
      if (line) {
        counts.set("set-" + ++nextSet, serving);
      }
    } else {
      const dish = findGuestDish(menu.members, (item) => item.menuItemId === entry.offer);
      if (
        dish &&
        (!repeating ||
          (orderable(dish) &&
            (dish.variants.length
              ? dish.variants.some((v) => v.variantId === entry.picks.variant)
              : !entry.picks.variant))) &&
        Number.isInteger(entry.count) &&
        entry.count > 0 &&
        entry.count <= menu.ordering!.maxQuantity
      ) {
        const line = lineFor(dish, entry.picks, entry.count);
        if (!line.missing && (!repeating || line.excess === undefined)) {
          counts.set(line.id, entry);
        }
      }
    }
  }
  return nextSet;
}

export function savedPicks(edit: DishEdit): Picks {
  return {
    variant: edit.variantId ?? undefined,
    answers: Object.fromEntries(edit.options.map((o) => [o.listId, o.labelId])),
    extras: Object.fromEntries(
      edit.extras.flatMap((g) => g.picks.map((p) => [g.listId + "/" + p.productId, p.quantity])),
    ),
  };
}

export function basketKey(edition: string) {
  return JSON.stringify(["guest-basket", location.pathname.split("/dish/")[0], edition]);
}
