import type { TillApi } from "../api/client.js";
import type { CounterRoundRequest } from "../api/orders-api.js";
import type { SaleLine } from "../api/order-types.js";
import type { StoredLines } from "../widgets/basket.js";
import {
  toWireCustomLine,
  toWireLineExtras,
  toWireModifiers,
  toWireProductIdentity,
} from "./order-line.js";
import type { WorkingOrderStore } from "./working-order.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "./draft-request.js";
import type { TillMenuOffers } from "./till-menu-offers.js";
import { ZoneOfferIndex } from "./zone-offer-index.js";

export function counterSaleLines(store: WorkingOrderStore): SaleLine[] {
  return store.lines.map((line) => {
    if (line.custom !== undefined) return toWireCustomLine(line, store.dining);
    return {
      ...toWireProductIdentity(line.product),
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
  return store.lines.some((line) => line.workingOrderLineId === undefined);
}

export async function readCounterLines(
  api: TillApi,
  orderId: string,
  signal?: AbortSignal,
): Promise<StoredLines | null> {
  try {
    const { lines, revision } = await api.getTabLines(orderId, { signal });
    return { orderId, revision, lines };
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
    return { order, listed, offered: await offer(order.zoneId) };
  }

  send(
    api: TillApi,
    store: WorkingOrderStore,
    answers: Omit<CounterRoundRequest, "submissionId" | "revision" | "lines">,
  ) {
    const { id, revision, loadGeneration: visit } = store;
    // Stored rows belong to the previous sends, even if they look the same as a new dish.
    const lines = counterSaleLines(store).filter((line) => line.workingOrderLineId === undefined);
    const request = { ...answers, revision, lines };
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
    return api.sendCounterRound(id, { ...request, submissionId });
  }
}
