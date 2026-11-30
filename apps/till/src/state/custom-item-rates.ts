import type { Dining } from "@waitron/shared";
import type { TabLine } from "../api/kitchen-api.js";
import type { CustomItemRate } from "../api/order-types.js";
import type { RateItem } from "../widgets/custom-item-rates-dialog.js";
import type { OrderLine, WorkingOrderStore } from "./working-order.js";

/** Asks staff for each item's takeaway rate; null when they cancel. */
export type AskRates = (items: readonly RateItem[]) => Promise<Record<string, number> | null>;

/** The items to ask about: the stored line ids each stands for, and the unsaved basket line, if any. */
export interface RateQuestion {
  items: RateItem[];
  lineIds: Record<string, string[]>;
  unsaved: Record<string, OrderLine>;
}

/** A takeaway basket's unsaved custom lines whose takeaway rate nobody chose; none eaten here. */
export function unratedCustomLines(lines: readonly OrderLine[], dining: Dining): OrderLine[] {
  if (dining !== "takeaway") return [];
  return lines.filter(
    (line) =>
      typeof line.custom === "object" &&
      line.workingOrderLineId === undefined &&
      line.custom.takeawayRateBp === null,
  );
}

/** The lines a switch refused `order.custom_item_rate_required` names; undefined for any other error. */
export function rateRefusalLineIds(error: unknown): string[] | undefined {
  const refusal = error as { code?: unknown; lineIds?: unknown } | null | undefined;
  if (refusal?.code !== "order.custom_item_rate_required" || !Array.isArray(refusal.lineIds))
    return undefined;
  return refusal.lineIds.filter((id): id is string => typeof id === "string");
}

/** Items for a Counter basket: each stored line the refusal names, under the basket line that holds
 * it (every portion of a row shares one rate), then each unsaved line with no rate; items that share
 * a name are numbered. A named line the basket does not hold is asked under the generic name. */
export function basketRateQuestion(
  lineIds: readonly string[],
  lines: readonly OrderLine[],
  fallbackName: string,
): RateQuestion {
  const question: RateQuestion = { items: [], lineIds: {}, unsaved: {} };
  for (const id of lineIds) {
    const index = lines.findIndex(
      (line) => line.workingOrderLineId === id || line.portionLineIds?.includes(id) === true,
    );
    const key = index < 0 ? `line:${id}` : `row:${index}`;
    if (question.lineIds[key] === undefined) {
      const row = lines[index];
      question.items.push(
        row === undefined
          ? { key, name: fallbackName }
          : { key, name: row.product.name, price: row.product.unitPrice },
      );
      question.lineIds[key] = [];
    }
    question.lineIds[key]!.push(id);
  }
  for (const line of unratedCustomLines(lines, "takeaway")) {
    const key = `new:${lines.indexOf(line)}`;
    question.items.push({ key, name: line.product.name, price: line.product.unitPrice });
    question.unsaved[key] = line;
  }
  return numberAlike(question);
}

/** Numbers, in order, the items that share a name, so staff can tell them apart. */
function numberAlike(question: RateQuestion): RateQuestion {
  const named = new Map<string, number>();
  for (const { name } of question.items) named.set(name, (named.get(name) ?? 0) + 1);
  const seen = new Map<string, number>();
  for (const item of question.items) {
    if (named.get(item.name)! < 2) continue;
    const n = (seen.get(item.name) ?? 0) + 1;
    seen.set(item.name, n);
    item.name = `${item.name} (${n})`;
  }
  return question;
}

/** Items for a table bill: one per dish as it was rung, so its portions share a rate, a comped
 * portion included; items that share a name are numbered in the order they were rung. */
export function tableRateQuestion(
  lineIds: readonly string[],
  lines: readonly TabLine[],
  fallbackName: string,
): RateQuestion {
  const question: RateQuestion = { items: [], lineIds: {}, unsaved: {} };
  for (const id of lineIds) {
    const line = lines.find((each) => each.id === id);
    const key = line?.portionGroup === undefined ? `line:${id}` : `group:${line.portionGroup}`;
    if (question.lineIds[key] === undefined) {
      question.items.push(
        line === undefined
          ? { key, name: fallbackName }
          : {
              key,
              name: line.name ?? fallbackName,
              price: line.listUnitPriceGross ?? line.unitPriceGross,
            },
      );
      question.lineIds[key] = [];
    }
    question.lineIds[key]!.push(id);
  }
  return numberAlike(question);
}

/**
 * Sends a switch; refused for custom items' rates, asks them and sends it once more with the stored
 * lines' rates, then, while `live` holds, gives each unsaved line its rate. Answers the second
 * answer, or undefined when staff cancel or `live` no longer holds once they answer. Any other
 * refusal is thrown as it came.
 */
export async function switchAskingRates<T>(
  send: (customItemRates?: CustomItemRate[]) => Promise<T>,
  question: (lineIds: string[]) => RateQuestion,
  ask: AskRates,
  live: () => boolean,
  store?: WorkingOrderStore,
): Promise<T | undefined> {
  try {
    return await send();
  } catch (error) {
    const lineIds = rateRefusalLineIds(error);
    if (lineIds === undefined || !live()) throw error;
    const asked = question(lineIds);
    const chosen = await ask(asked.items);
    if (chosen === null || !live()) return undefined;
    const answer = await send(
      Object.entries(asked.lineIds).flatMap(([key, ids]) =>
        ids.map((lineId) => ({ lineId, takeawayRateBp: chosen[key]! })),
      ),
    );
    if (live())
      store?.rateCustomLines(
        new Map(Object.entries(asked.unsaved).map(([key, line]) => [line, chosen[key]!])),
      );
    return answer;
  }
}

/** Asks a takeaway basket's unrated custom lines' rates and gives them; false when staff cancel or
 * the basket was cleared or loaded again meanwhile. */
export async function basketRatesChosen(store: WorkingOrderStore, ask: AskRates): Promise<boolean> {
  const unrated = unratedCustomLines(store.lines, store.dining);
  if (unrated.length === 0) return true;
  const [id, generation] = [store.id, store.loadGeneration];
  const asked = basketRateQuestion([], store.lines, "");
  const chosen = await ask(asked.items);
  if (chosen === null || id !== store.id || generation !== store.loadGeneration) return false;
  store.rateCustomLines(
    new Map(Object.entries(asked.unsaved).map(([key, line]) => [line, chosen[key]!])),
  );
  return true;
}

/** For a send that cannot wait on a question: answers whether it asked, and calls `retry` once the
 * rates are given. */
export function askBasketRates(
  store: WorkingOrderStore,
  ask: AskRates,
  retry: (confirmed: undefined) => unknown,
): boolean {
  if (unratedCustomLines(store.lines, store.dining).length === 0) return false;
  void basketRatesChosen(store, ask).then((chosen) => chosen && retry(undefined));
  return true;
}
