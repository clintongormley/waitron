import { portionAssignments, portionWireLines } from "./counter-portion-rows.js";
import type { CounterPlacementOptions } from "../screens/till-counter-placement.js";
import { counterError } from "./refusal-errors.js";
import type { TillApi } from "../api/client.js";
import type { DeadEndAnswer, SaleDeadEndAnswer } from "../api/drafts-api.js";
import type { DeadEndsDecision } from "../widgets/dead-ends-dialog.js";
import type { CounterRoundRequest } from "../api/orders-api.js";
import type { SaleLine } from "../api/order-types.js";
import type { StoredLines } from "../widgets/basket.js";
import {
  toWireCustomLine,
  toWireLineExtras,
  toWireModifiers,
  toWireProductIdentity,
} from "./order-line.js";
import type { OrderLine, WorkingOrderStore } from "./working-order.js";
import { limited, pause, TABLE_REQUEST_LIMIT_MS } from "./draft-request.js";
import type { TillMenuOffers } from "./till-menu-offers.js";
import { ZoneOfferIndex } from "./zone-offer-index.js";

export function counterSaleLines(store: WorkingOrderStore): SaleLine[] {
  return store.lines.map((line) => {
    if (line.custom !== undefined) return toWireCustomLine(line, store.dining);
    const identity = toWireProductIdentity(line.product);
    // A saved dish's version is for matching taps. Sending it would assert that it is still live.
    if (line.workingOrderLineId !== undefined && line.setMenuId === undefined)
      delete identity.menuVersionId;
    return {
      ...identity,
      quantity: line.quantity,
      makeAt: line.makeAt ?? null,
      ...toWireLineExtras(line),
      ...toWireModifiers(line),
      ...(line.workingOrderLineId === undefined
        ? {}
        : { workingOrderLineId: line.workingOrderLineId }),
      ...(line.setMenuId === undefined ? {} : { setMenuId: line.setMenuId }),
    };
  });
}

export function hasCounterAdditions(store: WorkingOrderStore): boolean {
  return store.lines.some(counterAddition);
}

export function counterAddition(line: OrderLine) {
  return line.workingOrderLineId === undefined || line.counterAddition === true;
}

export async function saveCounterAdditions(options: CounterPlacementOptions, parkingHeld = false) {
  const { store } = options;
  if (!store.dirty || !options.canAddCounterRound()) return true;
  if ((!parkingHeld && options.parking()) || options.placing() || store.editsLocked) return false;
  const { id, loadGeneration } = store;
  const session = options.operatorSession();
  const api = options.api();
  const current = () =>
    loadGeneration === store.loadGeneration &&
    session === options.operatorSession() &&
    api === options.api();
  if (!parkingHeld) options.setParking(true);
  try {
    if (!(await options.counterKitchenNote.flush()) || !current()) return false;
    const saved = await options.counterRound.send(api, store, {
      saveOnly: true,
      ...options.menuOffers.closedCounter.confirmation,
      expectedEdit: options.counterExpectedEdit(id),
      ...options.customItemApproval(),
    });
    if (!current()) return false;
    store.markSaved(saved.revision);
    store.markPersisted();
    options.commitBasket(options.basketPayload());
    options.counterBillBalance.refresh("dishes");
    options.sentBalance.refresh();
    void options.refreshListsAfterWrite(session, [["waiting", "refresh.waiting_after_place"]]);
    if (saved.invoice) {
      options.setResult(saved.invoice);
      options.showTicket(id, true, { surface: "counter", cashChange: null });
      return false;
    }
    void rereadDiscountedTotal(options, undefined, true);
    return true;
  } catch (error) {
    if (current()) options.say(counterError(error, "held.park_error"));
    return false;
  } finally {
    if (!parkingHeld) options.setParking(false);
  }
}

/** Takes the box's sum for a discounted order just saved, unless its dishes are no longer the
 * `saved` ones. Nothing staff press waits for it. */
export async function rereadDiscountedTotal(
  options: CounterPlacementOptions,
  saved?: SaleLine[],
  placed = false,
) {
  const { store, billDiscounts } = options;
  if (billDiscounts.counterFor(store.id).length === 0) return;
  if (saved && JSON.stringify(counterSaleLines(store)) !== JSON.stringify(saved)) return;
  store.markPersisted();
  const api = options.api();
  const read = placed ? api.retrievePlacedOrder(store.id) : api.retrieveWorkingOrder(store.id);
  const order = await read.catch(() => undefined);
  if (order?.id !== store.id || order.revision !== store.revision) return;
  store.holdBoxTotal(order.total);
  billDiscounts.noteCounter(order);
}

export async function readCounterLines(
  api: TillApi,
  orderId: string,
  signal?: AbortSignal,
): Promise<StoredLines | null> {
  try {
    const { lines, revision, settled } = await api.getTabLines(orderId, { signal });
    return settled ? null : { orderId, revision, lines };
  } catch {
    return null;
  }
}

export function counterOrderOffers(
  menu: TillMenuOffers,
  counterZone: () => string,
  signal?: AbortSignal,
  listedZone?: string | null,
) {
  const read = async (zoneId: string | null) => {
    if (zoneId === null || zoneId === counterZone()) return undefined;
    const offers = new ZoneOfferIndex();
    offers.load(await menu.readZoneOffers(zoneId, signal === undefined ? undefined : { signal }));
    return offers.products();
  };
  const early = listedZone === undefined ? undefined : read(listedZone);
  early?.catch(() => undefined);
  return (zoneId: string | null) =>
    early !== undefined && zoneId === listedZone ? early : read(zoneId);
}

export async function readPlacedAfterFirstSend(
  load: (signal: AbortSignal) => Promise<boolean | undefined>,
) {
  const limit = limited(TABLE_REQUEST_LIMIT_MS);
  try {
    return await load(limit.signal);
  } catch {
    // Waiting can reopen the order if its first read was unavailable after Send.
    return undefined;
  } finally {
    limit.done();
  }
}

export class CounterRound {
  #last?: { api: TillApi; visit: number; id: string; fingerprint: string; submissionId: string };

  async read(
    api: TillApi,
    id: string,
    signal: AbortSignal,
    offer: ReturnType<typeof counterOrderOffers>,
  ) {
    const [order, listed] = await Promise.all([
      api.retrievePlacedOrder(id, { signal }),
      readCounterLines(api, id, signal),
    ]);
    return {
      order,
      listed: order.canAddRound && listed?.revision !== order.revision ? null : listed,
      offered: await offer(order.zoneId),
    };
  }

  async send(
    api: TillApi,
    store: WorkingOrderStore,
    answers: Omit<CounterRoundRequest, "submissionId" | "revision" | "lines">,
  ) {
    const { id, revision, loadGeneration: visit } = store;
    const groups = counterSaleLines(store).flatMap((wire, index) => {
      const line = store.lines[index]!;
      return counterAddition(line) ? [portionWireLines(line, wire)] : [];
    });
    const request = {
      ...answers,
      revision,
      lines: groups.flat(),
      ...(answers.allergy && { allergy: portionAssignments(answers.allergy, groups) }),
    };
    const fingerprint = JSON.stringify(request);
    const last = this.#last;
    const submissionId =
      last?.api === api &&
      last.visit === visit &&
      last.id === id &&
      last.fingerprint === fingerprint
        ? last.submissionId
        : crypto.randomUUID();
    this.#last = { api, visit, id, fingerprint, submissionId };
    const unlock = store.lockEdits();
    try {
      const answer = await api.sendCounterRound(id, { ...request, submissionId });
      this.#last = undefined;
      return answer;
    } finally {
      unlock();
    }
  }
}

export interface CounterCheck {
  askName: boolean;
  numberedSend: boolean;
  needsPreparation: boolean;
  allergy?: SaleDeadEndAnswer["allergy"];
  marked: readonly OrderLine[];
}

export async function askCounterDeadEnds(
  api: TillApi,
  store: WorkingOrderStore,
  zoneId: string,
  {
    step,
    closedOrder,
    proceedWithoutAnswer,
    unread,
    clearInactiveChoices,
    check,
    open,
  }: {
    step: "pay" | "place" | "edit";
    closedOrder?: import("@waitron/module").ClosedZoneConfirmation["closedOrder"];
    proceedWithoutAnswer: boolean;
    unread?: () => void;
    clearInactiveChoices: boolean;
    check?: (questions: CounterCheck) => Promise<boolean>;
    open: (answer: DeadEndAnswer, allowRemove: boolean) => Promise<DeadEndsDecision | null>;
  },
): Promise<boolean> {
  const { id, loadGeneration } = store;
  const wire = counterSaleLines(store);
  const round = step === "edit";
  const indexes = store.lines.flatMap((line, index) =>
    round && !counterAddition(line) ? [] : [index],
  );
  const question = limited(3_000);
  let answer: SaleDeadEndAnswer | undefined;
  try {
    answer = await Promise.race([
      round
        ? api.askSaleDeadEnds(
            indexes.map((index) => wire[index]!),
            id,
            ...(closedOrder ? [closedOrder] : []),
          )
        : api.askSaleDeadEnds({
            ...(closedOrder && { closedOrder }),
            step,
            lines: wire,
            dining: store.dining,
            ...(store.persisted ? { workingOrderId: id } : { zoneId }),
          }),
      pause(question.signal).then(() => undefined),
    ]);
  } catch {
    answer = undefined;
  } finally {
    question.done();
  }
  const current = () => store.id === id && store.loadGeneration === loadGeneration;
  if (!current()) return false;
  if (!answer && unread) {
    unread();
    return false;
  }
  // Submitted allergy assignments use positions in the final basket.
  const reroute =
    check && answer?.sends && (step === "pay" || answer.allergy) && answer.deadEnds.length > 0;
  if (!reroute && check && (answer || proceedWithoutAnswer)) {
    const { needsPreparation = false, numbered = false } = answer ?? {};
    const askName =
      (step === "place" && store.unplaced) ||
      (needsPreparation && !numbered && !store.label?.trim());
    const marked = store.lines.filter((line) => line.endedPeriod !== undefined);
    if (
      !(await check({
        askName,
        numberedSend: numbered && step === "place",
        needsPreparation,
        allergy: answer?.allergy,
        marked,
      })) ||
      !current()
    )
      return false;
  }
  if (answer === undefined) return proceedWithoutAnswer;
  if (clearInactiveChoices) {
    // The reply only names unresolved routes. Clearing a custom dish's station sends it nowhere.
    const available = new Set(answer.stations.map((station) => station.id));
    const rows = store.lines;
    for (const index of indexes) {
      const line = rows[index];
      if (
        line &&
        line.custom === undefined &&
        line.makeAt !== undefined &&
        !available.has(line.makeAt)
      )
        store.setLineMakeAt(index, undefined);
    }
  }
  if (!answer.sends || answer.deadEnds.length === 0) return true;
  const decision = await open(answer, true);
  if (decision === null || !current()) return false;
  for (const [key, stationId] of Object.entries(decision.choices)) {
    const index = indexes[Number(key)];
    if (index !== undefined) store.setLineMakeAt(index, stationId);
  }
  const removed = decision.removed.flatMap((key) => indexes[Number(key)] ?? []);
  for (const index of removed.sort((a, b) => b - a)) store.removeLine(index);
  if (reroute && (round ? hasCounterAdditions(store) : store.lineCount > 0))
    return askCounterDeadEnds(api, store, zoneId, {
      closedOrder,
      step,
      proceedWithoutAnswer: false,
      unread,
      clearInactiveChoices: false,
      check,
      open,
    });
  return round ? hasCounterAdditions(store) : store.lineCount > 0;
}
