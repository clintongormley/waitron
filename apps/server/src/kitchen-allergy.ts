import { and, eq, inArray, or, isNull, sql } from "drizzle-orm";
import {
  ticketItems,
  orderGroups,
  parties,
  workingOrderLines,
  workingOrders,
  type AllergenMap,
  type Transaction,
} from "@waitron/db";
import type {
  AllergyChangeSet,
  KitchenAllergyBlock,
  KitchenNoteSnapshot,
  PartyAllergyGuest,
  PartyAllergySnapshot,
  TicketAllergyCopy,
} from "@waitron/module";
import type { TradingContext } from "./trading-context.js";
import { VENUE_SERVICE } from "./modules.js";
import { hasUngroupedHoldPaper } from "./kitchen-ticket-paper.js";
import { readLineNutrition } from "./line-nutrition.js";
import { readLineCancellations, serviceQuantities } from "./line-service-state.js";
import { survivingParty } from "./party-allergy.js";
import { fingerprint, partyFamily } from "./parties.js";
import {
  enqueueAllergyCorrectionSlips,
  foldPortionNotices,
  type CorrectionItem,
} from "./kitchen-ticket-corrections.js";
import { allergyClashes, canonicalAllergens, thousandthsToDecimal } from "@waitron/shared";
import { kitchenAllergenLabel } from "./i18n/kitchen-allergy.js";

export async function readAsServedAllergens(
  tx: Transaction,
  parents: readonly string[],
): Promise<ReadonlyMap<string, AllergenMap>> {
  if (parents.length === 0) return new Map();
  const lines = await tx
    .select({
      id: workingOrderLines.id,
      parentId: workingOrderLines.parentLineId,
      quantity: workingOrderLines.quantity,
    })
    .from(workingOrderLines)
    .where(
      or(
        inArray(
          workingOrderLines.id,
          sql`(select value from json_each(${JSON.stringify(parents)}))`,
        ),
        inArray(
          workingOrderLines.parentLineId,
          sql`(select value from json_each(${JSON.stringify(parents)}))`,
        ),
      ),
    );
  const nutrition = await readLineNutrition(
    tx,
    lines.map((line) => line.id),
  );
  const cancelled = await readLineCancellations(
    tx,
    lines.map((line) => line.id),
  );
  const byParent = new Map<string, (AllergenMap | null | undefined)[]>();
  for (const line of lines) {
    if (line.quantity <= (cancelled.get(line.id) ?? 0)) continue;
    const parentId = line.parentId ?? line.id;
    const entries = byParent.get(parentId) ?? [];
    entries.push(nutrition.get(line.id)?.allergens);
    byParent.set(parentId, entries);
  }
  return new Map([...byParent].map(([id, maps]) => [id, canonicalAllergens(maps)]));
}

async function allergyOwners(
  tx: Transaction,
  rows: readonly { partyId: string | null; orderId: string }[],
) {
  const survivors = new Map<string, string>();
  const owners = new Map<string, string | { orderId: string }>();
  for (const { partyId, orderId } of rows) {
    if (owners.has(orderId)) continue;
    if (partyId === null) owners.set(orderId, { orderId });
    else {
      const owner = survivors.get(partyId) ?? (await survivingParty(tx, partyId));
      survivors.set(partyId, owner);
      owners.set(orderId, owner);
    }
  }
  return owners;
}

function confirmsClashes(accepted: AllergenMap | undefined, clashes: AllergenMap) {
  return (
    accepted &&
    fingerprint({ clashes }) === fingerprint({ clashes: canonicalAllergens([accepted]) })
  );
}

export async function clearChangedClashes(
  tx: Transaction,
  owner: string | { orderId: string },
  snapshot: PartyAllergySnapshot,
  lines?: readonly string[],
) {
  const ticks = snapshot.ticks.filter(
    (tick) =>
      tick.workingLineId && tick.acceptedClashes && (!lines || lines.includes(tick.workingLineId)),
  );
  if (!ticks.length) return;
  const served = await readAsServedAllergens(
    tx,
    ticks.map((tick) => tick.workingLineId!),
  );
  const guests = new Map(snapshot.guests.map((guest) => [guest.id, guest.allergens]));
  const stale = ticks.filter(
    (tick) =>
      !confirmsClashes(
        tick.acceptedClashes,
        allergyClashes(served.get(tick.workingLineId!) ?? null, guests.get(tick.guestId)!),
      ),
  );
  if (!stale.length) return;
  for (const tick of stale) delete tick.acceptedClashes;
  await VENUE_SERVICE.setAllergyLineTicks(tx, owner, stale);
}

export async function resolveKitchenAllergyBlocks(
  tx: Transaction,
  ticketItemIds: readonly string[],
): Promise<ReadonlyMap<string, KitchenAllergyBlock | null>> {
  if (ticketItemIds.length === 0) return new Map();
  const tickets = await tx
    .select({
      id: ticketItems.id,
      parentId: workingOrderLines.parentLineId,
      lineId: workingOrderLines.id,
      partyId: workingOrders.partyId,
      orderId: workingOrders.id,
    })
    .from(ticketItems)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .where(
      and(
        inArray(
          ticketItems.id,
          sql`(select value from json_each(${JSON.stringify(ticketItemIds)}))`,
        ),
        eq(ticketItems.madeHere, false),
      ),
    );
  if (tickets.length === 0) return new Map();
  const guestsByLine = new Map<string, PartyAllergyGuest & { acceptedClashes?: AllergenMap }>();
  const owners = await allergyOwners(tx, tickets);
  const parties = new Map<string | { orderId: string }, PartyAllergyGuest[]>();
  for (const partyId of new Set(owners.values())) {
    const snapshot = await VENUE_SERVICE.readPartyAllergy(tx, partyId);
    parties.set(partyId, snapshot.guests);
    const guests = new Map(snapshot.guests.map((guest) => [guest.id, guest]));
    for (const tick of snapshot.ticks) {
      const guest = guests.get(tick.guestId);
      if (tick.workingLineId !== null && guest !== undefined)
        guestsByLine.set(tick.workingLineId, { ...guest, acceptedClashes: tick.acceptedClashes });
    }
  }
  if ([...parties.values()].every((guests) => guests.length === 0))
    return new Map(tickets.map(({ id }) => [id, null]));
  const parents = [...new Set(tickets.map((ticket) => ticket.parentId ?? ticket.lineId))];
  const byParent = await readAsServedAllergens(tx, parents);
  const blocks = new Map<string, KitchenAllergyBlock | null>();
  for (const ticket of tickets) {
    const parentId = ticket.parentId ?? ticket.lineId;
    const served = byParent.get(parentId) ?? {};
    const guest = guestsByLine.get(parentId);
    if (guest === undefined) {
      const owner = owners.get(ticket.orderId)!;
      const guests = parties.get(owner)!.flatMap(({ who, allergens }) => {
        const clashes = allergyClashes(served, allergens);
        if (!Object.keys(clashes).length) return [];
        const labels = (language: "en" | "es") =>
          Object.entries(clashes).map(([code, entry]) =>
            kitchenAllergenLabel(code, entry, language),
          );
        return [{ who, clashes, labels: { en: labels("en"), es: labels("es") } }];
      });
      blocks.set(ticket.id, guests.length ? { forTable: typeof owner === "string", guests } : null);
      continue;
    }
    const allergens = canonicalAllergens([guest.allergens]);
    const clashes = allergyClashes(served, allergens);
    const labels = (language: "en" | "es") => ({
      avoids: Object.entries(allergens).map(([code, entry]) =>
        kitchenAllergenLabel(code, entry, language),
      ),
      clashes: Object.entries(clashes).map(([code, entry]) =>
        kitchenAllergenLabel(code, entry, language),
      ),
    });
    blocks.set(ticket.id, {
      ...(confirmsClashes(guest.acceptedClashes, clashes) && { sentAnyway: true as const }),
      who: guest.who,
      allergens,
      note: guest.note,
      clashes,
      labels: { en: labels("en"), es: labels("es") },
    });
  }
  return blocks;
}

export async function freezeKitchenAllergies(
  tx: Transaction,
  ticketItemIds: readonly string[],
): Promise<void> {
  if (ticketItemIds.length === 0) return;
  const frozen = await VENUE_SERVICE.readTicketAllergies(tx, ticketItemIds);
  const missing = ticketItemIds.filter((id) => !frozen.has(id));
  const blocks = await resolveKitchenAllergyBlocks(tx, missing);
  await VENUE_SERVICE.recordTicketAllergies(
    tx,
    [...blocks].map(([ticketItemId, block]) => ({
      ticketItemId,
      originalBlock: block,
      currentBlock: block,
    })),
  );
}

export async function attachKitchenAllergyCopies(
  tx: Transaction,
  tickets: readonly { id: string; workingOrderLineId: string }[],
  copies: ReadonlyMap<string, TicketAllergyCopy> | undefined,
): Promise<void> {
  if (copies === undefined || copies.size === 0) return;
  // Attach before first-exposure capture: a replacement keeps even an explicit frozen null.
  await VENUE_SERVICE.recordTicketAllergies(
    tx,
    tickets.flatMap((ticket) => {
      const copy = copies.get(ticket.workingOrderLineId);
      return copy === undefined ? [] : [{ ticketItemId: ticket.id, ...copy }];
    }),
  );
}

export async function freezeKitchenAllergyItems(
  tx: Transaction,
  orderId: string,
  items: readonly { workingOrderLineId: string; stationId: string }[],
): Promise<void> {
  if (items.length === 0) return;
  const tickets = await tx
    .select({
      id: ticketItems.id,
      lineId: ticketItems.workingOrderLineId,
      stationId: ticketItems.stationId,
    })
    .from(ticketItems)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .where(
      and(
        eq(workingOrderLines.workingOrderId, orderId),
        inArray(
          ticketItems.workingOrderLineId,
          items.map((item) => item.workingOrderLineId),
        ),
      ),
    );
  const selected = new Map(items.map((item) => [item.workingOrderLineId, item.stationId]));
  await freezeKitchenAllergies(
    tx,
    tickets
      .filter((ticket) => selected.get(ticket.lineId) === ticket.stationId)
      .map((ticket) => ticket.id),
  );
}

export async function enqueueKitchenAllergyChanges(
  tx: Transaction,
  cfg: TradingContext,
  changes: AllergyChangeSet,
): Promise<void> {
  const guestsChanged =
    fingerprint({ guests: changes.before.guests }) !==
    fingerprint({ guests: changes.after.guests });
  return enqueueKitchenAllergyUpdates(tx, cfg, changes, "guest", guestsChanged);
}

export async function refreshSharedWarnings(
  tx: Transaction,
  cfg: TradingContext,
  owner: { partyId: string } | { orderId: string },
) {
  await enqueueKitchenAllergyUpdates(tx, cfg, { ...owner, workingLineIds: [] }, "guest", true);
}

export async function refreshKitchenAllergyClashes(
  tx: Transaction,
  cfg: TradingContext,
  orderId: string,
  workingLineIds: readonly string[],
): Promise<void> {
  if (workingLineIds.length === 0) return;
  const [order] = await tx
    .select({ partyId: workingOrders.partyId })
    .from(workingOrders)
    .where(eq(workingOrders.id, orderId));
  if (!order) return;
  const owner = order.partyId === null ? { orderId } : await survivingParty(tx, order.partyId);
  await clearChangedClashes(
    tx,
    owner,
    await VENUE_SERVICE.readPartyAllergy(tx, owner),
    workingLineIds,
  );
  await enqueueKitchenAllergyUpdates(
    tx,
    cfg,
    {
      ...(typeof owner === "string" ? { partyId: owner } : owner),
      workingLineIds: [...workingLineIds],
    },
    "ingredients",
  );
}

async function changedIngredientBlocks(
  tx: Transaction,
  rows: readonly { id: string; lineId: string; parentId: string | null }[],
  frozen: ReadonlyMap<string, TicketAllergyCopy>,
): Promise<ReadonlyMap<string, KitchenAllergyBlock | null>> {
  if (!rows.length) return new Map();
  const shared = await resolveKitchenAllergyBlocks(
    tx,
    rows
      .filter((row) => {
        const current = frozen.get(row.id)!.currentBlock;
        return current === null || "forTable" in current;
      })
      .map((row) => row.id),
  );
  const nutrition = await readAsServedAllergens(tx, [
    ...new Set(rows.map((row) => row.parentId ?? row.lineId)),
  ]);
  return new Map(
    rows.map((row) => {
      // An ingredient edit changes the overlap, not the guest instructions already confirmed.
      const current = frozen.get(row.id)!.currentBlock;
      if (current === null || "forTable" in current) return [row.id, shared.get(row.id) ?? null];
      const clashes = allergyClashes(
        nutrition.get(row.parentId ?? row.lineId) ?? null,
        current.allergens,
      );
      if (fingerprint({ clashes }) === fingerprint({ clashes: current.clashes }))
        return [row.id, current];
      const labels = (language: "en" | "es") => ({
        ...current.labels[language],
        clashes: Object.entries(clashes).map(([code, entry]) =>
          kitchenAllergenLabel(code, entry, language),
        ),
      });
      const instructions = { ...current };
      delete instructions.sentAnyway;
      return [
        row.id,
        {
          ...instructions,
          clashes,
          labels: { en: labels("en"), es: labels("es") },
        },
      ];
    }),
  );
}

const allergyKey = (item: { allergyBlock: KitchenAllergyBlock | null }) =>
  fingerprint({ block: item.allergyBlock });

async function enqueueKitchenAllergyUpdates(
  tx: Transaction,
  cfg: TradingContext,
  changes:
    | Pick<AllergyChangeSet, "partyId" | "workingLineIds">
    | { orderId: string; workingLineIds: string[] },
  source: "guest" | "ingredients",
  includeShared = false,
): Promise<void> {
  if (!includeShared && changes.workingLineIds.length === 0) return;
  const partyId = "partyId" in changes ? changes.partyId : null;
  const scope =
    "orderId" in changes
      ? and(eq(workingOrders.id, changes.orderId), isNull(workingOrders.partyId))
      : inArray(workingOrders.partyId, await partyFamily(tx, changes.partyId));
  const rows = await tx
    .select({
      id: ticketItems.id,
      lineId: workingOrderLines.id,
      parentId: workingOrderLines.parentLineId,
      orderId: workingOrderLines.workingOrderId,
      stationId: ticketItems.stationId,
      firedAt: ticketItems.firedAt,
      madeHere: ticketItems.madeHere,
      state: ticketItems.state,
      quantity: workingOrderLines.quantity,
      firedQuantity: ticketItems.quantity,
      served: workingOrderLines.servedQuantity,
      orderStatus: workingOrders.status,
      collectedAt: workingOrders.collectedAt,
      partyState: parties.state,
      counterAnswer: workingOrders.allergyAnswer,
      group: orderGroups.displayNumber,
      requestedAt: ticketItems.requestedAt,
      holdPaperQueued: ticketItems.holdPaperQueued,
      groupState: orderGroups.state,
      holdPrintedAt: orderGroups.holdPrintedAt,
    })
    .from(ticketItems)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .leftJoin(
      parties,
      partyId === null ? eq(parties.id, workingOrders.partyId) : eq(parties.id, partyId),
    )
    .leftJoin(orderGroups, eq(orderGroups.id, workingOrderLines.groupId))
    .where(
      and(
        scope,
        or(
          includeShared ? eq(ticketItems.allergyFrozen, true) : undefined,
          inArray(workingOrderLines.id, changes.workingLineIds),
          inArray(workingOrderLines.parentLineId, changes.workingLineIds),
        ),
      ),
    );
  const frozen = await VENUE_SERVICE.readTicketAllergies(
    tx,
    rows.map((row) => row.id),
  );
  const changed = new Set(changes.workingLineIds);
  const selected = rows.filter((row) => {
    const copy = frozen.get(row.id);
    return (
      copy &&
      (!includeShared ||
        changed.has(row.parentId ?? row.lineId) ||
        copy.currentBlock === null ||
        "forTable" in copy.currentBlock)
    );
  });
  const after =
    source === "guest"
      ? await resolveKitchenAllergyBlocks(
          tx,
          selected.map((row) => row.id),
        )
      : await changedIngredientBlocks(tx, selected, frozen);
  const cancelled = await readLineCancellations(
    tx,
    selected.map((row) => row.lineId),
  );
  const byOrder = new Map<
    string,
    (CorrectionItem & { allergyBlock: KitchenAllergyBlock | null })[]
  >();
  for (const row of selected) {
    const current = frozen.get(row.id)!.currentBlock;
    // Moving to the Counter can leave the answer unknown. Only an answer can clear the warning.
    const block =
      partyId === null && row.counterAnswer === null && current && "forTable" in current
        ? { ...current, forTable: false }
        : (after.get(row.id) ?? null);
    if (fingerprint({ block: current }) === fingerprint({ block })) continue;
    await VENUE_SERVICE.setTicketAllergyCurrent(tx, row.id, block);
    if (
      current &&
      block &&
      "forTable" in current &&
      "forTable" in block &&
      fingerprint({ guests: current.guests }) === fingerprint({ guests: block.guests })
    )
      continue;
    const remaining = Math.min(
      row.firedQuantity ?? row.quantity,
      serviceQuantities(row.quantity, row.served, cancelled.get(row.lineId) ?? 0).remaining,
    );
    // The ticket's HOLD mark also counts after its group fires to a station waiting for the pass.
    const exposed =
      row.firedAt !== null ||
      hasUngroupedHoldPaper(row) ||
      (row.groupState === "held" && row.holdPrintedAt !== null);
    if (
      remaining <= 0 ||
      !exposed ||
      row.madeHere ||
      row.collectedAt !== null ||
      row.orderStatus === "abandoned" ||
      (partyId !== null && row.partyState !== "open")
    )
      continue;
    const items = byOrder.get(row.orderId) ?? [];
    items.push({
      workingOrderLineId: row.lineId,
      stationId: row.stationId,
      quantity: remaining,
      wasStarted: row.state !== "queued",
      allergyBlock: block,
      ...(row.firedAt === null && row.group !== null ? { group: row.group } : {}),
    });
    byOrder.set(row.orderId, items);
  }
  for (const [orderId, items] of byOrder) {
    const { notices, read } = await foldPortionNotices(tx, cfg, items, allergyKey);
    for (const item of notices)
      await VENUE_SERVICE.recordKitchenNotices(
        tx,
        orderId,
        [
          {
            workingOrderLineId: item.workingOrderLineId,
            stationId: item.stationId,
            quantity: thousandthsToDecimal(item.quantity),
            wasStarted: item.wasStarted,
          },
        ],
        item.allergyBlock === null ? "allergy_removed" : "allergy_changed",
        { allergyBlock: item.allergyBlock },
      );
    await enqueueAllergyCorrectionSlips(tx, cfg, orderId, items, read);
  }
}

/** Gives each `to` dish line the guest tick its `from` dish line holds, if any. */
export async function copyAllergyWorkingTicks(
  tx: Transaction,
  pairs: readonly { from: string; to: string }[],
  kind: "split" | "addition",
): Promise<void> {
  if (pairs.length === 0) return;
  const lines = await tx
    .selectDistinct({ partyId: workingOrders.partyId, orderId: workingOrders.id })
    .from(workingOrderLines)
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .where(
      inArray(
        workingOrderLines.id,
        pairs.map(({ from }) => from),
      ),
    );
  for (const partyId of new Set((await allergyOwners(tx, lines)).values())) {
    const snapshot = await VENUE_SERVICE.readPartyAllergy(tx, partyId);
    const source = new Map(snapshot.ticks.map((tick) => [tick.workingLineId, tick]));
    const ticks = pairs.flatMap(({ from, to }) => {
      const tick = source.get(from);
      return tick === undefined
        ? []
        : [
            {
              workingLineId: to,
              guestId: tick.guestId,
              acceptedClashes: kind === "split" ? tick.acceptedClashes : undefined,
            },
          ];
    });
    if (ticks.length > 0) await VENUE_SERVICE.setAllergyLineTicks(tx, partyId, ticks);
  }
}

export async function notifyKitchenAllergyDestination(
  tx: Transaction,
  cfg: TradingContext,
  ticketItemIds: readonly string[],
): Promise<void> {
  if (ticketItemIds.length === 0) return;
  const rows = await tx
    .select({
      id: ticketItems.id,
      lineId: workingOrderLines.id,
      orderId: workingOrderLines.workingOrderId,
      stationId: ticketItems.stationId,
      quantity: workingOrderLines.quantity,
      firedQuantity: ticketItems.quantity,
      served: workingOrderLines.servedQuantity,
      state: ticketItems.state,
      madeHere: ticketItems.madeHere,
      status: workingOrders.status,
      collectedAt: workingOrders.collectedAt,
      group: orderGroups.displayNumber,
      firedAt: ticketItems.firedAt,
    })
    .from(ticketItems)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .leftJoin(orderGroups, eq(orderGroups.id, workingOrderLines.groupId))
    .where(inArray(ticketItems.id, [...ticketItemIds]));
  const copies = await VENUE_SERVICE.readTicketAllergies(
    tx,
    rows.map((row) => row.id),
  );
  const changed = rows.flatMap((row) => {
    const copy = copies.get(row.id);
    if (
      copy === undefined ||
      fingerprint({ block: copy.originalBlock }) === fingerprint({ block: copy.currentBlock })
    )
      return [];
    return [{ row, copy }];
  });
  if (!changed.length) return;
  const cancelled = await readLineCancellations(
    tx,
    changed.map(({ row }) => row.lineId),
  );
  const byOrder = new Map<
    string,
    (CorrectionItem & { allergyBlock: KitchenAllergyBlock | null })[]
  >();
  for (const { row, copy } of changed) {
    const quantity = Math.min(
      row.firedQuantity ?? row.quantity,
      serviceQuantities(row.quantity, row.served, cancelled.get(row.lineId) ?? 0).remaining,
    );
    if (quantity <= 0 || row.madeHere || row.status === "abandoned" || row.collectedAt !== null)
      continue;
    const item = {
      workingOrderLineId: row.lineId,
      stationId: row.stationId,
      quantity,
      wasStarted: row.state !== "queued",
      allergyBlock: copy.currentBlock,
      ...(row.firedAt === null && row.group !== null ? { group: row.group } : {}),
    };
    byOrder.set(row.orderId, [...(byOrder.get(row.orderId) ?? []), item]);
  }
  for (const [orderId, items] of byOrder) {
    const { notices, read } = await foldPortionNotices(tx, cfg, items, allergyKey);
    for (const item of notices)
      await VENUE_SERVICE.recordKitchenNotices(
        tx,
        orderId,
        [{ ...item, quantity: thousandthsToDecimal(item.quantity) }],
        item.allergyBlock === null ? "allergy_removed" : "allergy_changed",
        { allergyBlock: item.allergyBlock },
      );
    await enqueueAllergyCorrectionSlips(tx, cfg, orderId, items, read);
  }
}

export type HeldAllergies = Pick<PartyAllergyGuest, "who" | "allergens">[];

export async function readHeldAllergies(
  tx: Transaction,
  orderIds: Iterable<string>,
  notes: ReadonlyMap<string, KitchenNoteSnapshot>,
) {
  const partiesById = new Map<string, HeldAllergies>();
  const answers = new Map<string, HeldAllergies>();
  for (const id of new Set(orderIds)) {
    const { scope } = notes.get(id)!;
    if (!("partyId" in scope)) continue;
    let guests = partiesById.get(scope.partyId);
    if (!guests) {
      const party = await VENUE_SERVICE.readPartyAllergy(tx, scope.partyId);
      guests = party.guests.map(({ who, allergens }) => ({ who, allergens }));
      partiesById.set(scope.partyId, guests);
    }
    if (guests.length) answers.set(id, guests);
  }
  return answers;
}
