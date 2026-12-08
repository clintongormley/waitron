import type { OptionSelection, OptionSnapshot } from "@waitron/shared";
import type { OfferedExtrasList, OfferedOptionsList } from "../api/client.js";
import type { TillProduct } from "../api/menu-api.js";
import { allowsAllergenChoice, type MenuFilters } from "../menu-filter.js";
import { optionSnapshotOf } from "../state/held-options.js";
import { offeredListsOf } from "../state/order-line.js";
import type { LineSelection, SelectedExtra } from "../state/working-order.js";

export interface ModifierPickerSelections {
  product: TillProduct;
  initialSelections: LineSelection | undefined;
  inline: boolean;
  filters: MenuFilters;
  picks: Readonly<Record<string, number>>;
  answers: Readonly<Record<string, string>>;
}

/**
 * One pick's identity while the dialog is open. A product can be offered by two of a dish's lists at
 * two prices, so the list has to be part of the key: counting by product alone would make one
 * stepper move both rows.
 */
export function pickKey(listId: string, productId: string): string {
  return `${listId}\u0000${productId}`;
}

export function filteredPicks(selections: ModifierPickerSelections) {
  return offeredListsOf(selections.product).flatMap((entry) =>
    entry.kind === "extras"
      ? entry.items
          .filter(
            (item) =>
              countOf(selections, entry.id, item.productId) > 0 &&
              !allowsAllergenChoice(item.addAllergens, selections.filters),
          )
          .map((item) => ({ listId: entry.id, productId: item.productId, name: item.name }))
      : [],
  );
}

/** The lists the till offers on this dish (`offeredListsOf`), in offer order. A product the till synthesised (a retrieved line
 * with no live offer) carries none, and then the dialog has only its variants to ask about. */
export function offered(selections: ModifierPickerSelections) {
  const entries = offeredListsOf(selections.product);
  return selections.initialSelections !== undefined || selections.inline
    ? entries
    : entries.map((entry) =>
        entry.kind === "extras"
          ? {
              ...entry,
              items: entry.items.filter((item) =>
                allowsAllergenChoice(item.addAllergens, selections.filters),
              ),
            }
          : entry,
      );
}

export function countOf(
  selections: ModifierPickerSelections,
  listId: string,
  productId: string,
): number {
  return selections.picks[pickKey(listId, productId)] ?? 0;
}

export function listTotal(selections: ModifierPickerSelections, list: OfferedExtrasList): number {
  return list.items.reduce((sum, item) => sum + countOf(selections, list.id, item.productId), 0);
}

/**
 * Seeded picks the dish no longer offers — the list was withdrawn, or it dropped the product. They
 * are not silently discarded: the dialog says so and Add stays shut, because dropping one would
 * un-order something the kitchen may already have been told about.
 */
export function stalePicks(selections: ModifierPickerSelections): SelectedExtra[] {
  return (selections.initialSelections?.extras ?? []).filter(
    (extra) =>
      !offered(selections).some(
        (entry) =>
          entry.kind === "extras" &&
          entry.id === extra.listId &&
          entry.items.some((item) => item.productId === extra.productId),
      ),
  );
}

export function listTotals(selections: ModifierPickerSelections): Map<string, number> {
  const totals = new Map<string, number>();
  for (const entry of offered(selections)) {
    if (entry.kind === "extras") totals.set(entry.id, listTotal(selections, entry));
  }
  return totals;
}

export function selectedExtras(selections: ModifierPickerSelections): SelectedExtra[] {
  return offered(selections).flatMap((entry) =>
    entry.kind === "extras"
      ? entry.items.flatMap((item): SelectedExtra[] => {
          const quantity = countOf(selections, entry.id, item.productId);
          return quantity < 1
            ? []
            : [
                {
                  listId: entry.id,
                  productId: item.productId,
                  name: item.name,
                  price: item.price,
                  quantity,
                },
              ];
        })
      : [],
  );
}

export function selectedOptions(selections: ModifierPickerSelections): OptionSelection[] {
  return answeredLists(selections).map(({ list, labelId }) => ({ listId: list.id, labelId }));
}

/** Built here so the basket renders a line the operator has just answered through the same reader
 * as a line read back from a held order. */
export function selectedSnapshots(selections: ModifierPickerSelections): OptionSnapshot[] {
  return answeredLists(selections).map(({ list, labelId }) =>
    optionSnapshotOf(
      list,
      list.labels.find((candidate) => candidate.id === labelId)!,
    ),
  );
}

/** Each offered options list that holds an answer naming one of its own labels, in offer order. */
function answeredLists(
  selections: ModifierPickerSelections,
): { list: OfferedOptionsList; labelId: string }[] {
  return offered(selections).flatMap((entry) => {
    if (entry.kind !== "options") return [];
    const labelId = selections.answers[entry.id];
    return entry.labels.some((label) => label.id === labelId)
      ? [{ list: entry, labelId: labelId! }]
      : [];
  });
}
