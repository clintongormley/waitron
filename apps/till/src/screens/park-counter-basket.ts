import type { LateSend } from "../api/drafts-api.js";
import type { SaleLine } from "../api/order-types.js";
import { portionWireLines } from "../state/counter-portion-rows.js";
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

export function basketEdit(
  options: CounterPlacementOptions,
  id: string,
  lines: SaleLine[],
  label?: string,
) {
  return {
    expectedEdit: options.counterExpectedEdit(id),
    lines,
    label,
    revision: options.store.revision,
    dining: options.store.dining,
    ...options.customItemApproval(),
  };
}

export function parkAtLock(options: CounterPlacementOptions) {
  const { store } = options;
  if (
    options.stage() !== "order" ||
    !options.overLimit.canParkChoice(store.id) ||
    (store.persisted && (!store.dirty || store.kitchenNoteDirty || store.editsHeld)) ||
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
  const lines = counterSaleLines(store);
  if (store.persisted) {
    const sent = lines.flatMap((wire, index) => portionWireLines(store.lines[index]!, wire));
    return {
      visit,
      answer: options
        .api()
        .updateWorkingOrder(store.id, {
          ...basketEdit(options, store.id, sent, store.label),
          automatic: true,
        })
        .then(
          () => true,
          () => false,
        ),
    };
  }
  return {
    visit,
    answer: parkBasket(options, lines, store.label).then(
      (result) => !result.behind && !options.overLimit.pendingChoice(store.id),
      () => false,
    ),
  };
}
