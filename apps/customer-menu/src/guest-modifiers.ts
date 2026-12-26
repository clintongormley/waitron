import { validateOptionSelections } from "@waitron/menu/src/option-contract.js";
import { validateExtraSelections } from "@waitron/menu/src/extra-contract.js";
import {
  AppError,
  formatNameWithQuantity,
  grossOf,
  type PublicGuestMenu,
  type GuestMember,
} from "@waitron/shared";
type Dish = Extract<GuestMember, { kind: "product" }>;
export type Group = Dish["modifiers"][number];
export type Picks = {
  variant?: string;
  answers: Record<string, string>;
  extras: Record<string, number>;
};
export const pickKey = (group: Group, id: string) => group.listId + "/" + id;
export function defaults(groups: Group[], variant?: string): Picks {
  const picks: Picks = {
    variant,
    answers: {},
    extras: {},
  };
  for (const group of groups) {
    if (group.kind === "options") {
      if (group.defaultLabelId) picks.answers[group.listId!] = group.defaultLabelId;
    } else
      for (const item of group.items)
        if (item.preselected) picks.extras[pickKey(group, item.productId!)] = 1;
  }
  return picks;
}

export function evaluate(groups: Group[], picks: Picks, count = 1) {
  const names: string[] = [];
  const amounts: ReturnType<typeof grossOf>[] = [];
  const options = [];
  const extras = [];
  let missing;
  let excess;
  for (const group of groups) {
    const id = group.listId!;
    const list = { id, name: group.name, active: true, kitchenName: null, customerName: null };
    try {
      if (group.kind === "options") {
        const labelId = picks.answers[id];
        const labels = group.labelIds!.map((key, i) => ({
          ...list,
          id: key,
          name: group.labels[i]!,
          available: true,
        }));
        options.push(
          ...validateOptionSelections(
            [{ ...list, labels, defaultLabelId: group.defaultLabelId! }],
            labelId ? [{ listId: id, labelId }] : [],
          ),
        );
        names.push(group.labels[group.labelIds!.indexOf(labelId!)]!);
      } else {
        const items = group.items.map((item) => ({
          ...item,
          id: item.productId!,
          productId: item.productId!,
          maxQuantity: item.maxQuantity!,
        }));
        const selected = items.flatMap((item) => {
          const quantity = picks.extras[pickKey(group, item.productId)];
          if (!quantity) return [];
          names.push(formatNameWithQuantity(String(quantity), item.name));
          amounts.push(grossOf(item.price, String(quantity * count)));
          return [{ productId: item.productId, quantity }];
        });
        if (
          group.maxPicks != null &&
          selected.reduce((sum, pick) => sum + pick.quantity, 0) > group.maxPicks
        )
          excess ??= group.maxPicks;
        extras.push(
          ...validateExtraSelections(
            [{ ...list, items, minPicks: group.minPicks!, maxPicks: group.maxPicks! }],
            [{ listId: id, picks: selected }],
          ),
        );
      }
    } catch (error) {
      if (
        !(error instanceof AppError) ||
        (error.code !== "options.label_required" && error.code !== "extras.limit_exceeded")
      )
        throw error;
      missing ??= group;
    }
  }
  return { names, amounts, options, extras, missing, excess };
}

export function availability(menu: PublicGuestMenu) {
  const soldOut = (item: { productId?: string; variantId?: string | null }) =>
    !!menu.ordering!.soldOut?.some((id) => id === item.productId || id === item.variantId);
  const labelSoldOut = (id: string) => !!menu.ordering!.soldOutLabels?.includes(id);
  const exhausted = (groups: Group[]) =>
    groups.some((group) =>
      group.kind === "options"
        ? group.labelIds?.every(labelSoldOut)
        : group.items.reduce(
            (n, item) => n + (soldOut(item) ? 0 : (item.maxQuantity ?? Infinity)),
            0,
          ) < (group.minPicks ?? 0),
    );
  const dishSoldOut = (dish: Dish) =>
    soldOut(dish) ||
    (dish.variants.length > 0 && dish.variants.every(soldOut)) ||
    exhausted(dish.modifiers);
  const unavailable = (groups: Group[], picks: Picks, clear = false) => {
    const names: string[] = [];
    for (const group of groups) {
      if (group.kind === "options") {
        const id = group.listId!;
        if (picks.answers[id] && labelSoldOut(picks.answers[id])) {
          names.push(group.labels[group.labelIds!.indexOf(picks.answers[id])]!);
          if (clear) delete picks.answers[id];
        }
      } else
        for (const item of group.items) {
          const key = pickKey(group, item.productId!);
          if (picks.extras[key] && soldOut(item)) {
            names.push(item.name);
            if (clear) delete picks.extras[key];
          }
        }
    }
    return names;
  };
  return { soldOut, labelSoldOut, exhausted, dishSoldOut, unavailable };
}

export const jump = (event: MouseEvent) => {
  const group = (event.currentTarget as HTMLElement)
    .closest(".detail")!
    .querySelector<HTMLElement>(".choices[tabindex]")!;
  group.focus({ preventScroll: true });
  group.scrollIntoView({ block: "center" });
};
