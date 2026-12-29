import { collectionValue } from "./collection-send.js";
import type { DishEdit } from "./guest-dish.js";
import { assertQuantityPrecision } from "@waitron/menu/src/unit-validation.js";
import {
  findGuestDish,
  grossOf,
  guestQuantityLimit,
  sumDecimals,
  type GuestMember,
  type PublicGuestMenu,
} from "@waitron/shared";
import { findSet, SetSelection, type GuestSet } from "./guest-set-menu.js";
import { evaluate, pickKey, type Picks } from "./guest-modifiers.js";

type Dish = Extract<GuestMember, { kind: "product" }>;

export type BasketLine = {
  id: string;
  cut?: string;
  selection: object;
  dish: Dish | GuestSet;
  count: number;
  description: string;
  amount: ReturnType<typeof sumDecimals>;
};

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
    unitId: dish.measure?.id,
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
    (dish.counted || dish.measure) &&
    dish.variants.every((v) => v.variantId) &&
    dish.modifiers.every((g) => g.listId)
  );
}

export type DishEntry = {
  limited?: number;
  offer: string;
  count: number;
  unitId?: string;
  picks: Picks;
};
export type SavedEntry =
  | (DishEntry & { productId?: string; name?: string })
  | { set: string; picks: SetSelection["picks"] };

type BasketCounts = Map<string, DishEntry | SetSelection>;

export function takeMissing(menu: PublicGuestMenu, old: PublicGuestMenu, counts: BasketCounts) {
  const missing = [];
  for (const [id, entry] of counts) {
    if (!("offer" in entry)) continue;
    if (findGuestDish(menu.members, (item) => item.menuItemId === entry.offer)) continue;
    missing.push(rememberDish(old, entry));
    counts.delete(id);
  }
  return missing;
}

export function savedEntries(counts: BasketCounts, menu?: PublicGuestMenu, lines?: BasketLine[]) {
  return Array.from(lines?.map(({ id }) => id) ?? counts.keys(), (id): SavedEntry => {
    const entry = counts.get(id)!;
    return entry instanceof SetSelection
      ? { set: entry.menu.setMenuId!, picks: entry.picks }
      : rememberDish(menu, entry);
  });
}

function rememberDish(menu: PublicGuestMenu | undefined, entry: DishEntry) {
  const dish = menu && findGuestDish(menu.members, (item) => item.menuItemId === entry.offer);
  return dish ? { ...entry, productId: dish.productId, name: dish.name } : entry;
}

function replacement(menu: PublicGuestMenu, entry: DishEntry, productId: string) {
  const match = (dish: Dish) => dish.productId === productId;
  const dish = findGuestDish(menu.members, match);
  if (!dish || findGuestDish(menu.members, (item) => item !== dish && match(item))) return;
  const { answers, extras, variant } = entry.picks;
  if (!orderable(dish) || dish.measure?.id !== entry.unitId) return;
  if (dish.variants.length ? !dish.variants.some((v) => v.variantId === variant) : variant) return;
  for (const [id, label] of Object.entries(answers)) {
    const group = dish.modifiers.find((g) => g.listId === id);
    if (group?.kind !== "options" || !group.labelIds?.includes(label)) return;
  }
  for (const key of Object.keys(extras)) {
    if (!extras[key]) continue;
    const available = dish.modifiers.some(
      (g) => g.kind === "extras" && g.items.some((i) => pickKey(g, i.productId!) === key),
    );
    if (!available) return;
  }
  return dish;
}

export function currentLine(dish: Dish, entry: DishEntry, id: string) {
  if (!orderable(dish)) return;
  const line = lineFor(dish, entry.picks, entry.count);
  if (line.missing || line.unitId !== entry.unitId || (!entry.unitId && line.id !== id)) return;
  line.id = id;
  return line;
}

export function validAmount(count: number, measure: NonNullable<Dish["measure"]>) {
  if (typeof count !== "number" || count > guestQuantityLimit(measure.hardwareUnit)) return false;
  try {
    assertQuantityPrecision(String(count), measure.precision, { positive: true });
    return true;
  } catch {
    return false;
  }
}

function combined(entry: DishEntry, previous: number, max: number) {
  const count = previous + entry.count;
  return !entry.unitId && count > max
    ? { ...entry, count: max, limited: max }
    : { ...entry, count };
}

export function restoreBasket(
  menu: PublicGuestMenu,
  entries: SavedEntry[],
  counts: BasketCounts,
  repeating = false,
  removed: string[] = [],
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
      let dish = findGuestDish(menu.members, (item) => item.menuItemId === entry.offer);
      const replacing = !dish && !repeating && entry.productId && entry.name;
      if (replacing && entry.productId) {
        dish = replacement(menu, entry, entry.productId);
        if (!dish) removed.push(replacing);
      }
      if (!dish) continue;
      const variant = dish.variants.find((v) => v.variantId === entry.picks.variant);
      const { measure } = dish;
      if (entry.unitId !== measure?.id) continue;
      if (
        repeating &&
        (!orderable(dish) || (dish.variants.length ? !variant : entry.picks.variant))
      )
        continue;
      if (
        measure
          ? validAmount(entry.count, measure)
          : Number.isInteger(entry.count) &&
            entry.count > 0 &&
            (replacing || entry.count <= menu.ordering!.maxQuantity)
      ) {
        const line = lineFor(dish, entry.picks, entry.count);
        if (!line.missing && (!(repeating || replacing) || line.excess === undefined)) {
          const restored = replacing ? { ...entry, offer: dish.menuItemId! } : entry;
          const id = measure ? crypto.randomUUID() : line.id;
          const previous = counts.get(id);
          if (!repeating && entry.name) {
            counts.set(id, combined(restored, previous?.count ?? 0, menu.ordering!.maxQuantity));
          } else counts.set(id, restored);
          continue;
        }
      }
      if (replacing) removed.push(replacing);
    }
  }
  return nextSet;
}

type ReturnedPick = Pick<DishEdit, "menuItemId" | "options" | "extras"> & {
  variantId?: string | null;
};
export type CollectionLines = {
  quantity: number;
  setMenuId: string | null;
  picks: ReturnedPick[];
}[];

export function mergeCollection(
  menu: PublicGuestMenu,
  lines: CollectionLines,
  counts: Map<string, DishEntry | SetSelection>,
  nextSet: number,
) {
  let added = 0;
  const max = menu.ordering!.maxQuantity;
  for (const { quantity, setMenuId, picks } of lines) {
    let entry: SavedEntry;
    if (setMenuId) {
      const set = findSet(menu.members, setMenuId);
      if (!set) continue;
      const servings = [...counts.values()].filter(
        (item) => item instanceof SetSelection && item.menu.setMenuId === setMenuId,
      );
      if (servings.length >= max) {
        Object.assign(servings[0]!, { limited: max });
        added++;
        continue;
      }
      const choices = picks.map((pick) => ({
        menuItemId: pick.menuItemId,
        variantId: pick.variantId ?? null,
        answers: savedPicks(pick),
      }));
      const courses = set.lines.map((course) => choices.splice(0, course.count));
      if (choices.length) continue;
      entry = { set: setMenuId, picks: courses };
    } else {
      const pick = picks[0]!;
      const dish = findGuestDish(menu.members, (item) => item.menuItemId === pick.menuItemId);
      entry = {
        offer: pick.menuItemId,
        count: quantity,
        picks: savedPicks(pick),
        unitId: dish?.measure?.id,
      };
    }
    const restored = new Map<string, DishEntry | SetSelection>();
    const portion = "offer" in entry ? combined(entry, 0, max) : entry;
    restoreBasket(menu, [portion], restored, true);
    for (const [id, item] of restored) {
      const selected =
        item instanceof SetSelection
          ? item.line(item.menu)!.selection.picks
          : [
              lineFor(
                findGuestDish(menu.members, (d) => d.menuItemId === item.offer)!,
                item.picks,
                item.count,
              ).selection,
            ];
      if (
        selected.some(
          (pick, i) =>
            pick.options.length !== picks[i]!.options.length ||
            pick.extras.flatMap((e) => e.picks).length !==
              picks[i]!.extras.flatMap((e) => e.picks).length,
        )
      )
        continue;
      if (item instanceof SetSelection) counts.set("set-" + ++nextSet, item);
      else counts.set(id, combined(item, counts.get(id)?.count ?? 0, max));
      added++;
    }
  }
  return { nextSet, removed: added !== lines.length };
}

export function saveDraft(
  key: string | undefined,
  counts: Map<string, DishEntry | SetSelection>,
  previousKey?: string,
  menu?: PublicGuestMenu,
) {
  if (!key) return;
  try {
    if (!counts.size) {
      sessionStorage.removeItem(key);
      sessionStorage.removeItem("collection-changed:" + key);
    } else sessionStorage.setItem(key, JSON.stringify(savedEntries(counts, menu)));
    if (previousKey && previousKey !== key) {
      if (sessionStorage.getItem("collection-changed:" + previousKey)) {
        if (counts.size) sessionStorage.setItem("collection-changed:" + key, "1");
        sessionStorage.removeItem("collection-changed:" + previousKey);
      }
      sessionStorage.removeItem(previousKey);
    }
  } catch {
    // Browsers can deny storage.
  }
}

export function savedPicks(edit: ReturnedPick): Picks {
  return {
    variant: edit.variantId ?? undefined,
    answers: Object.fromEntries(edit.options.map((o) => [o.listId, o.labelId])),
    extras: Object.fromEntries(
      edit.extras.flatMap((g) => g.picks.map((p) => [g.listId + "/" + p.productId, p.quantity])),
    ),
  };
}

export function basketKey(edition: string, departmentId?: string) {
  if (departmentId) return JSON.stringify(["guest-basket", "collect", departmentId, edition]);
  return JSON.stringify(["guest-basket", location.pathname.split("/dish/")[0], edition]);
}

export function dishPrompt(
  text: Record<string, string>,
  line: ReturnType<typeof lineFor>,
  missingVariant: boolean,
  count: number,
  remaining: number,
  maximum: number,
) {
  return missingVariant
    ? text["modifier.rule_one"]
    : line.excess !== undefined
      ? text.maximumDish!.replace("{count}", String(line.excess))
      : line.missing
        ? line.missing.name.trimEnd().endsWith("?")
          ? line.missing.name
          : text.chooseDish!.replace("{dish}", line.missing.name)
        : count > remaining
          ? text.maximumDish!.replace("{count}", String(maximum))
          : undefined;
}

export function readDraft(
  storageKey: string,
  collecting: import("./collection-page.js").CollectionKeys | undefined,
  menu: PublicGuestMenu,
  counts: Map<string, DishEntry | SetSelection>,
  lost: string[],
) {
  const result: {
    nextSet: number;
    contact?: { name: string; email: string };
    last?: { name: string; email: string; entries: SavedEntry[] };
  } = { nextSet: 0 };
  try {
    if (collecting) {
      const saved = JSON.parse(collectionValue(collecting.contact) ?? "null") as {
        name: string;
        email: string;
      } | null;
      if (saved) result.contact = saved;
    }
    const entries = JSON.parse(sessionStorage.getItem(storageKey) ?? "[]") as SavedEntry[];
    result.nextSet = restoreBasket(menu, entries, counts, false, lost);
  } catch {
    counts.clear();
  }
  if (!collecting) return result;
  try {
    const last = JSON.parse(localStorage.getItem(collecting.last) ?? "null");
    if (Array.isArray(last?.entries)) {
      result.last = last;
      if (
        !collectionValue(collecting.contact) &&
        typeof last.name === "string" &&
        typeof last.email === "string"
      )
        result.contact = { name: last.name, email: last.email };
    }
  } catch {
    return result;
  }
  return result;
}
