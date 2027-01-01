import { and, asc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import {
  insertInChunks,
  allergyLineTicks,
  newId,
  nowIso,
  parties,
  orderDraftLines,
  orderDrafts,
  recordActivity,
  partyAllergyGuests,
  workingOrderLines,
  workingOrders,
  type AllergenMap,
  type Transaction,
} from "@waitron/db";
import { validateAllergens } from "@waitron/menu";
import type { AllergyMoveTarget, PartyAllergySnapshot } from "@waitron/module";
import { AppError, isUuid, type OrderOrigin } from "@waitron/shared";
import "./errors.js";

function invalid(field: string): never {
  throw new AppError("allergy.invalid", { field });
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function printable(value: unknown, field: string, limit: number, required: boolean): string | null {
  if ((value === undefined || value === null) && !required) return null;
  if (typeof value !== "string") invalid(field);
  // eslint-disable-next-line no-control-regex -- allergy instructions reach kitchen printers
  const text = value.replace(/[\x00-\x1f\x7f-\x9f]+/g, " ").trim();
  if ((required && text.length === 0) || text.length > limit) invalid(field);
  return text || null;
}

export async function partiesWithAllergicGuests(
  tx: Transaction,
  partyIds: readonly string[],
): Promise<ReadonlySet<string>> {
  if (partyIds.length === 0) return new Set();
  const rows = await tx
    .selectDistinct({ partyId: partyAllergyGuests.partyId })
    .from(partyAllergyGuests)
    .where(inArray(partyAllergyGuests.partyId, partyIds));
  return new Set(rows.map((row) => row.partyId!));
}

export async function readPartyAllergy(
  tx: Transaction,
  owner: string | { orderId: string },
): Promise<PartyAllergySnapshot> {
  const table = typeof owner === "string" ? parties : workingOrders;
  const id = typeof owner === "string" ? owner : owner.orderId;
  const [party] = await tx
    .select({
      revision: table.revision,
      answer: table.allergyAnswer,
      changedBy: table.allergyAnsweredBy,
      changedAt: table.allergyAnsweredAt,
    })
    .from(table)
    .where(eq(table.id, id));
  if (party === undefined) invalid("partyId");
  const guests = await tx
    .select()
    .from(partyAllergyGuests)
    .where(
      eq(
        typeof owner === "string" ? partyAllergyGuests.partyId : partyAllergyGuests.workingOrderId,
        id,
      ),
    )
    .orderBy(asc(partyAllergyGuests.position), asc(partyAllergyGuests.id));
  const ticks =
    guests.length === 0
      ? []
      : await tx
          .select({
            acceptedClashes: allergyLineTicks.acceptedClashes,
            guestId: allergyLineTicks.guestId,
            draftLineId: allergyLineTicks.draftLineId,
            workingLineId: allergyLineTicks.workingLineId,
          })
          .from(allergyLineTicks)
          .where(
            inArray(
              allergyLineTicks.guestId,
              guests.map((g) => g.id),
            ),
          )
          .orderBy(asc(allergyLineTicks.id));
  return {
    answer: party.answer,
    guests,
    ticks: ticks.map(({ acceptedClashes, ...tick }) =>
      acceptedClashes ? { ...tick, acceptedClashes } : tick,
    ),
    changedBy: party.changedBy,
    changedAt: party.changedAt,
    revision: party.revision,
  };
}

export async function savePartyAllergy(
  tx: Transaction,
  partyId: string,
  expectedRevision: number,
  input: unknown,
  operatorId: string,
): Promise<PartyAllergySnapshot> {
  const [party] = await tx.select().from(parties).where(eq(parties.id, partyId));
  if (party === undefined || party.state !== "open") invalid("partyId");
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) invalid("revision");
  if (party.revision !== expectedRevision)
    throw new AppError("allergy.out_of_date", { revision: party.revision });
  await writePartyAllergy(tx, partyId, input, operatorId);
  await tx
    .update(parties)
    .set({ revision: party.revision + 1 })
    .where(eq(parties.id, partyId));
  return readPartyAllergy(tx, partyId);
}

export async function writePartyAllergy(
  tx: Transaction,
  owner: string | { orderId: string },
  input: unknown,
  actor: string | Extract<OrderOrigin, { source: "customer" }>,
): Promise<void> {
  const operatorId = typeof actor === "string" ? actor : null;
  const customer = typeof actor !== "string" && actor.source === "customer";
  let answered: boolean;
  const partyId = typeof owner === "string" ? owner : null;
  const workingOrderId = typeof owner === "string" ? null : owner.orderId;
  if (typeof owner === "string") {
    const [party] = await tx
      .select({ state: parties.state, answer: parties.allergyAnswer })
      .from(parties)
      .where(eq(parties.id, owner));
    if (party?.state !== "open") invalid("partyId");
    answered = party.answer !== null;
  } else {
    const [order] = await tx
      .select({
        status: workingOrders.status,
        partyId: workingOrders.partyId,
        answer: workingOrders.allergyAnswer,
      })
      .from(workingOrders)
      .where(eq(workingOrders.id, owner.orderId));
    if (order?.status !== "open" || order.partyId !== null) invalid("orderId");
    answered = order.answer !== null;
  }
  if (!record(input) || (input.answer !== "none" && input.answer !== "allergies"))
    invalid("answer");
  if (!Array.isArray(input.guests) || (input.answer === "none" && input.guests.length !== 0))
    invalid("guests");
  if (customer && answered && input.answer === "none") return;
  const current = await tx
    .select()
    .from(partyAllergyGuests)
    .where(
      eq(
        typeof owner === "string" ? partyAllergyGuests.partyId : partyAllergyGuests.workingOrderId,
        typeof owner === "string" ? owner : owner.orderId,
      ),
    );
  const known = new Set(current.map((g) => g.id));
  const seen = customer ? new Set(known) : new Set<string>();
  const guests = input.guests.map((entry: unknown, position) => {
    const field = (name: string) => `guests.${position}.${name}`;
    if (!record(entry)) invalid(field("who"));
    const guestId = entry.id === undefined ? newId() : entry.id;
    if (
      typeof guestId !== "string" ||
      (entry.id !== undefined && !known.has(guestId)) ||
      seen.has(guestId)
    )
      invalid(field("id"));
    seen.add(guestId);
    const who = printable(entry.who, field("who"), 40, true)!;
    if (!record(entry.allergens) || Object.keys(entry.allergens).length === 0)
      invalid(field("allergens"));
    let allergens;
    try {
      allergens = validateAllergens(entry.allergens)!;
    } catch (error) {
      if (!(error instanceof AppError) || !error.code.startsWith("allergen.")) throw error;
      throw new AppError("allergy.invalid", { field: field("allergens") }, { reason: error.code });
    }
    const note = printable(entry.note, field("note"), 2000, false);
    return {
      id: guestId,
      partyId,
      workingOrderId,
      position: customer ? current.length + position : position,
      who,
      allergens,
      note,
    };
  });
  const table = typeof owner === "string" ? parties : workingOrders;
  const id = typeof owner === "string" ? owner : owner.orderId;
  await tx
    .update(table)
    .set({
      allergyAnswer: input.answer,
      allergyAnsweredByCustomer: customer,
      allergyAnsweredBy: operatorId,
      allergyAnsweredAt: nowIso(),
    })
    .where(eq(table.id, id));
  for (const old of current)
    if (!seen.has(old.id))
      await tx.delete(partyAllergyGuests).where(eq(partyAllergyGuests.id, old.id));
  for (const guest of guests) {
    if (known.has(guest.id)) {
      await tx.update(partyAllergyGuests).set(guest).where(eq(partyAllergyGuests.id, guest.id));
    } else await tx.insert(partyAllergyGuests).values(guest);
  }
  await recordActivity(tx, {
    kind: "party.allergy_answered",
    subjectId: id,
    personId: operatorId,
    data: {
      answer: input.answer,
      guestCount: seen.size,
      ...(customer && { customer: true as const }),
    },
  });
}

export async function setAllergyLineTicks(
  tx: Transaction,
  owner: string | { orderId: string },
  input: unknown,
): Promise<void> {
  if (!Array.isArray(input)) invalid("ticks");
  if (typeof owner === "string") {
    const [party] = await tx
      .select({ state: parties.state })
      .from(parties)
      .where(eq(parties.id, owner));
    if (party?.state !== "open") invalid("partyId");
  }
  const guests = await tx
    .select({ id: partyAllergyGuests.id })
    .from(partyAllergyGuests)
    .where(
      typeof owner === "string"
        ? eq(partyAllergyGuests.partyId, owner)
        : eq(partyAllergyGuests.workingOrderId, owner.orderId),
    );
  const known = new Set(guests.map((g) => g.id));
  const seen = new Set<string>();
  const checked: {
    index: number;
    acceptedClashes: AllergenMap | null;
    guestId: string | null;
    draftLineId: string | null;
    workingLineId: string | null;
  }[] = [];
  // Entries are refused in order: one whose line is missing refuses before a later malformed one.
  let malformed: (() => never) | undefined;
  for (const [i, entry] of input.entries()) {
    const field = (name: string) => `ticks.${i}.${name}`;
    const refuse = (name: string) => {
      malformed = () => invalid(field(name));
    };
    if (!record(entry)) {
      refuse("line");
      break;
    }
    const draftLineId = entry.draftLineId ?? null;
    const workingLineId = entry.workingLineId ?? null;
    const lineId = draftLineId ?? workingLineId;
    if (
      (draftLineId === null) === (workingLineId === null) ||
      typeof lineId !== "string" ||
      !isUuid(lineId) ||
      seen.has(lineId)
    ) {
      refuse("line");
      break;
    }
    seen.add(lineId);
    if (
      entry.guestId !== null &&
      (typeof entry.guestId !== "string" || !known.has(entry.guestId))
    ) {
      refuse("guestId");
      break;
    }
    let acceptedClashes: AllergenMap | null = null;
    if (entry.acceptedClashes !== undefined) {
      try {
        acceptedClashes = validateAllergens(entry.acceptedClashes);
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
      }
      if (!entry.guestId || !acceptedClashes || !Object.keys(acceptedClashes).length) {
        refuse("acceptedClashes");
        break;
      }
    }
    checked.push({
      acceptedClashes,
      index: i,
      guestId: entry.guestId as string | null,
      draftLineId: draftLineId as string | null,
      workingLineId: workingLineId as string | null,
    });
  }
  const draftLineIds = checked.flatMap((tick) => tick.draftLineId ?? []);
  const workingLineIds = checked.flatMap((tick) => tick.workingLineId ?? []);
  const found = new Set<string>();
  if (draftLineIds.length > 0 && typeof owner === "string")
    for (const { id } of await tx
      .select({ id: orderDraftLines.id })
      .from(orderDraftLines)
      .innerJoin(orderDrafts, eq(orderDrafts.id, orderDraftLines.draftId))
      .where(
        and(
          inArray(orderDraftLines.id, draftLineIds),
          eq(orderDrafts.partyId, owner),
          eq(orderDrafts.state, "open"),
        ),
      ))
      found.add(id);
  if (workingLineIds.length > 0) {
    for (const { id } of await tx
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
      .where(
        and(
          inArray(workingOrderLines.id, workingLineIds),
          typeof owner !== "string"
            ? and(eq(workingOrders.id, owner.orderId), isNull(workingOrders.partyId))
            : inArray(
                workingOrders.partyId,
                sql`(
              with recursive family(id) as (
                select ${owner}
                union select p.id from parties p join family f on p.merged_into_party_id = f.id
              ) select id from family
            )`,
              ),
          isNull(workingOrderLines.parentLineId),
        ),
      ))
      found.add(id);
  }
  const missing = checked.find((tick) => !found.has((tick.draftLineId ?? tick.workingLineId)!));
  if (missing !== undefined) invalid(`ticks.${missing.index}.line`);
  malformed?.();
  if (draftLineIds.length > 0)
    await tx.delete(allergyLineTicks).where(inArray(allergyLineTicks.draftLineId, draftLineIds));
  if (workingLineIds.length > 0)
    await tx
      .delete(allergyLineTicks)
      .where(inArray(allergyLineTicks.workingLineId, workingLineIds));
  const ticks = checked.flatMap(({ guestId, draftLineId, workingLineId, acceptedClashes }) =>
    guestId === null ? [] : [{ guestId, draftLineId, workingLineId, acceptedClashes }],
  );
  await insertInChunks(tx, allergyLineTicks, ticks);
}

export async function moveAllergyDraftTicks(
  tx: Transaction,
  partyId: string,
  lines: readonly { draftLineId: string; workingLineId: string }[],
): Promise<void> {
  if (!lines.length) return;
  const ticks = await tx
    .select({ id: allergyLineTicks.id, draftLineId: allergyLineTicks.draftLineId })
    .from(allergyLineTicks)
    .innerJoin(partyAllergyGuests, eq(partyAllergyGuests.id, allergyLineTicks.guestId))
    .where(
      and(
        inArray(
          allergyLineTicks.draftLineId,
          sql`(select value from json_each(${JSON.stringify(lines.map((line) => line.draftLineId))}))`,
        ),
        eq(partyAllergyGuests.partyId, partyId),
      ),
    );
  const byDraft = new Map(ticks.map((tick) => [tick.draftLineId, tick.id]));
  for (const line of lines) {
    const id = byDraft.get(line.draftLineId);
    if (id === undefined) continue;
    await tx
      .update(allergyLineTicks)
      .set({ draftLineId: null, workingLineId: line.workingLineId })
      .where(eq(allergyLineTicks.id, id));
    byDraft.delete(line.draftLineId);
  }
}

export async function mergePartyAllergies(
  tx: Transaction,
  from: string | { orderId: string; newParty: boolean },
  into: string,
  operatorId: string,
): Promise<void> {
  if (from === into) return;
  const source = await readPartyAllergy(tx, from);
  const clear = {
    allergyAnswer: null,
    allergyAnsweredByCustomer: false,
    allergyAnsweredBy: null,
    allergyAnsweredAt: null,
  };
  // Settled bills clear their answer together with the party change.
  const clearCounter = (id: string) =>
    tx
      .update(workingOrders)
      .set(clear)
      .where(and(eq(workingOrders.id, id), ne(workingOrders.status, "settled")));
  if (typeof from !== "string") {
    if (source.answer === null) return;
    if (source.answer === "none" && !from.newParty) {
      await clearCounter(from.orderId);
      return;
    }
  }
  const target = await readPartyAllergy(tx, into);
  const answer =
    source.answer === "allergies" || target.answer === "allergies"
      ? "allergies"
      : typeof from !== "string"
        ? "none"
        : source.answer === null || target.answer === null
          ? null
          : "none";
  if (answer === null && typeof from === "string") {
    await tx.delete(partyAllergyGuests).where(inArray(partyAllergyGuests.partyId, [from, into]));
    await tx
      .update(parties)
      .set(clear)
      .where(inArray(parties.id, [from, into]));
    return;
  }
  await tx
    .update(parties)
    .set({
      allergyAnswer: answer,
      allergyAnsweredByCustomer: false,
      allergyAnsweredBy: operatorId,
      allergyAnsweredAt: nowIso(),
    })
    .where(eq(parties.id, into));
  for (const [i, guest] of source.guests.entries())
    await tx
      .update(partyAllergyGuests)
      .set({ partyId: into, workingOrderId: null, position: target.guests.length + i })
      .where(eq(partyAllergyGuests.id, guest.id));
  if (typeof from === "string") await tx.update(parties).set(clear).where(eq(parties.id, from));
  else await clearCounter(from.orderId);
}

export async function splitPartyAllergies(
  tx: Transaction,
  from: string,
  into: string,
  billIds: readonly string[],
  operatorId: string,
): Promise<void> {
  const source = await readPartyAllergy(tx, from);
  if (source.answer === null) return;
  await tx
    .update(parties)
    .set({
      allergyAnswer: source.answer,
      allergyAnsweredByCustomer: false,
      allergyAnsweredBy: operatorId,
      allergyAnsweredAt: nowIso(),
    })
    .where(eq(parties.id, into));
  await copyGuestsAndBillTicks(tx, source, into, billIds, 0);
}

async function copyGuestsAndBillTicks(
  tx: Transaction,
  source: PartyAllergySnapshot,
  into: AllergyMoveTarget,
  billIds: readonly string[],
  offset: number,
): Promise<void> {
  const moving = await tx
    .select({ id: workingOrderLines.id })
    .from(workingOrderLines)
    .where(inArray(workingOrderLines.workingOrderId, billIds));
  const drafts = await tx
    .select({ id: orderDraftLines.id })
    .from(orderDraftLines)
    .innerJoin(orderDrafts, eq(orderDrafts.id, orderDraftLines.draftId))
    .where(and(inArray(orderDrafts.billId, billIds), eq(orderDrafts.state, "open")));
  const lines = moving.map((line) => line.id);
  const draftLines = drafts.map((line) => line.id);
  let guests = source.guests;
  if (typeof into !== "string") {
    const assigned = new Set(
      source.ticks
        .filter(
          (tick) =>
            (tick.workingLineId !== null && lines.includes(tick.workingLineId)) ||
            (tick.draftLineId !== null && draftLines.includes(tick.draftLineId)),
        )
        .map((tick) => tick.guestId),
    );
    guests = guests.filter((guest) => assigned.has(guest.id));
    const answer = guests.length || source.answer === "none" ? source.answer : null;
    // A paid bill must take its answer in the same update that removes its party.
    await into.counter({
      allergyAnswer: answer,
      allergyAnsweredByCustomer: answer !== null && source.changedBy === null,
      allergyAnsweredBy: answer === null ? null : source.changedBy,
      allergyAnsweredAt: answer === null ? null : source.changedAt,
    });
  }
  for (const [position, guest] of guests.entries()) {
    const id = newId();
    await tx.insert(partyAllergyGuests).values({
      ...guest,
      id,
      position: offset + position,
      partyId: typeof into === "string" ? into : null,
      workingOrderId: typeof into === "string" ? null : billIds[0]!,
    });
    if (lines.length > 0 || draftLines.length > 0)
      await tx
        .update(allergyLineTicks)
        .set({ guestId: id })
        .where(
          and(
            eq(allergyLineTicks.guestId, guest.id),
            or(
              inArray(allergyLineTicks.workingLineId, lines),
              inArray(allergyLineTicks.draftLineId, draftLines),
            ),
          ),
        );
  }
}

export async function moveBillAllergies(
  tx: Transaction,
  from: string,
  into: AllergyMoveTarget,
  billId: string,
  operatorId: string,
  newParty = false,
): Promise<void> {
  if (from === into) return;
  const source = await readPartyAllergy(tx, from);
  if (typeof into !== "string") return copyGuestsAndBillTicks(tx, source, into, [billId], 0);
  if (newParty && source.answer === "none")
    await tx
      .update(parties)
      .set({
        allergyAnswer: "none",
        allergyAnsweredByCustomer: source.changedBy === null,
        allergyAnsweredBy: source.changedBy,
        allergyAnsweredAt: source.changedAt,
      })
      .where(eq(parties.id, into));
  if (source.answer !== "allergies") return;
  const target = await readPartyAllergy(tx, into);
  await tx
    .update(parties)
    .set({
      allergyAnswer: "allergies",
      allergyAnsweredByCustomer: false,
      allergyAnsweredBy: operatorId,
      allergyAnsweredAt: nowIso(),
    })
    .where(eq(parties.id, into));
  // The source keeps its guests; both tick kinds follow only the bill that leaves.
  await copyGuestsAndBillTicks(
    tx,
    source,
    into,
    [billId],
    (target.guests.at(-1)?.position ?? -1) + 1,
  );
}
