import type { LateSend } from "../api/drafts-api.js";
import type { SaleLine } from "../api/order-types.js";
import { counterSaleLines } from "../state/counter-round.js";
import { unratedCustomLines } from "../state/custom-item-rates.js";
import type { CounterPlacementOptions } from "./till-counter-placement.js";

export function parkBasket(
  options: CounterPlacementOptions,
  lines: SaleLine[],
  label?: string,
  lateSend?: LateSend,
  closedZoneId?: string,
) {
  const id = options.store.id;
  return options.overLimit.park(options.api(), {
    id,
    lines,
    label,
    dining: options.store.dining,
    ...(options.store.kitchenNote === null ? {} : { kitchenNote: options.store.kitchenNote }),
    ...(lateSend === undefined ? {} : { lateSend }),
    ...(closedZoneId === undefined ? {} : { closedZoneId }),
    ...options.customItemApproval(),
  });
}

export function parkAtLock(options: CounterPlacementOptions) {
  const { store } = options;
  if (
    options.stage() !== "order" ||
    store.persisted ||
    !store.lines.length ||
    options.submitting() ||
    options.placing() ||
    options.parking() ||
    store.lines.some((line) => line.endedPeriod !== undefined) ||
    unratedCustomLines(store.lines, store.dining).length ||
    options.refuseOverLimit(true)
  )
    return undefined;

  const visit = store.loadGeneration;
  return {
    visit,
    answer: parkBasket(options, counterSaleLines(store), store.label).then(
      (result) => !result.behind,
      () => false,
    ),
  };
}
