import {
  draftDishUnits,
  pricedDishUnit,
  readStaffDishUnits,
  unitCode,
} from "./staff-unit-names.js";
import { and, eq, inArray } from "drizzle-orm";
import {
  parties,
  workingOrderLines,
  workingOrders,
  type AllergenMap,
  type Transaction,
} from "@waitron/db";
import {
  readPublishedDeclarations,
  readRecordedDocuments,
  staffPresentationName,
} from "@waitron/menu";
import type {
  AllergyDish,
  AllergySendTarget,
  PartyAllergyRead,
  AllergyLineRef,
  AllergyPatch,
  AllergyChangeSet,
  AllergyCommand,
  PartyAllergySnapshot,
  ZoneMenuOffer,
} from "@waitron/module";
import {
  AppError,
  isUuid,
  compareDecimal,
  decimal,
  QUANTITY_SCALE,
  toScale,
  thousandthsToDecimal,
  type FrozenOffer,
  type MenuDocument,
  type SetMenuFrozenOffer,
} from "@waitron/shared";
import type { priceOrderLines } from "./working-order-pricing.js";
import type { TradingContext } from "./trading-context.js";
import { VENUE_SERVICE } from "./modules.js";
import { hasSetMenu, readDrafts, type DraftLine } from "./order-drafts.js";
import { readCurrentOrders, type CurrentOrderRow } from "./order-group-reads.js";
import { requireGroup } from "./order-group-records.js";
import { fingerprint, partyFamily, partyZone } from "./parties.js";
import { extraQuantityFor } from "./order-line-quantities.js";
import {
  clearChangedClashes,
  copyAllergyWorkingTicks,
  enqueueKitchenAllergyChanges,
} from "./kitchen-allergy.js";
import { readLineCancellations } from "./line-service-state.js";
import "./errors.js";
import { notSetMenuLine } from "./set-menu-bill.js";

function invalid(field: string): never {
  throw new AppError("allergy.invalid", { field });
}

export async function survivingParty(tx: Transaction, partyId: string): Promise<string> {
  const seen = new Set<string>();
  for (;;) {
    if (seen.has(partyId)) invalid("partyId");
    seen.add(partyId);
    const [party] = await tx.select().from(parties).where(eq(parties.id, partyId));
    if (party === undefined) invalid("partyId");
    if (party.mergedIntoPartyId === null) return partyId;
    partyId = party.mergedIntoPartyId;
  }
}

function draftPickId(lineId: string, listId: string, productId: string): string {
  return `${lineId}:${listId}:${productId}`;
}

function draftDishId(lineId: string): string {
  return `draft:${lineId}`;
}

type DraftOffer = ZoneMenuOffer | FrozenOffer | SetMenuFrozenOffer;

function ownEntry<T>(record: Record<string, T> | undefined, key: string): T | undefined {
  return record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined;
}

/** The dish as the draft line's own menu version recorded it: its set menu's copy, or the offer. */
function recordedOffer(
  documents: ReadonlyMap<string, MenuDocument>,
  line: DraftLine,
): DraftOffer | undefined {
  const document = line.menuVersionId === null ? undefined : documents.get(line.menuVersionId);
  const offers = hasSetMenu(line)
    ? ownEntry(document?.setMenus, line.setMenuId)?.offers
    : document?.offers;
  return ownEntry<DraftOffer>(offers, line.menuItemId);
}

function offeredVariant(offers: readonly DraftOffer[], variantId: string) {
  for (const { variants } of offers)
    for (const variant of variants) if (variant.id === variantId) return variant;
  return undefined;
}

function offeredExtra(offers: readonly DraftOffer[], listId: string, productId: string) {
  for (const { offeredModifiers } of offers)
    for (const list of offeredModifiers) {
      if (list.kind !== "extras" || list.id !== listId) continue;
      for (const item of list.items) if (item.productId === productId) return item;
    }
  return undefined;
}

function active(row: CurrentOrderRow): boolean {
  return compareDecimal(decimal(row.quantity), decimal(row.cancelledQuantity ?? "0")) > 0;
}

async function readAllergyState(tx: Transaction, requestedPartyId: string) {
  const partyId = await survivingParty(tx, requestedPartyId);
  const family = await partyFamily(tx, partyId);
  const current = await readCurrentOrders(tx, partyId);
  const rows = [...current.groups.flatMap((group) => group.rows), ...current.ungrouped];
  const drafts = [];
  for (const id of family) drafts.push(...(await readDrafts(tx, id)));
  const stored = await tx
    .select({ line: workingOrderLines })
    .from(workingOrderLines)
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .where(inArray(workingOrders.partyId, family));
  const storedById = new Map(stored.map(({ line }) => [line.id, line]));
  const draftLines = drafts.flatMap(({ lines }) => lines);
  const recorded = await readRecordedDocuments(
    tx,
    draftLines.flatMap(({ menuVersionId }) => (menuVersionId === null ? [] : [menuVersionId])),
  );
  // The zone's offers hold no set menu's dishes.
  const zoneItemIds = draftLines.filter((line) => !hasSetMenu(line)).map((line) => line.menuItemId);
  const zoneId = await partyZone(tx, partyId);
  const zoneOffers = new Map(
    zoneId === null || zoneItemIds.length === 0
      ? []
      : (
          await VENUE_SERVICE.listZoneOffers(tx, zoneId, {
            menuItemIds: [...new Set(zoneItemIds)],
            withDefault: false,
          })
        ).offers.map((offer) => [offer.id, offer]),
  );
  /** The dish as the zone offers it now, then as its own version recorded it. */
  const offersOf = (line: DraftLine): DraftOffer[] =>
    [
      hasSetMenu(line) ? undefined : zoneOffers.get(line.menuItemId),
      recordedOffer(recorded, line),
    ].filter((offer) => offer !== undefined);
  const published = await readPublishedDeclarations(tx, [
    ...storedById.values(),
    ...draftLines.flatMap((line) => {
      const { id, menuVersionId, menuItemId, variantId, extras } = line;
      const productId = variantId ?? offersOf(line)[0]?.productId ?? null;
      return [
        { id: draftDishId(id), menuVersionId, menuItemId, productId, extraListId: null },
        ...extras.flatMap(({ listId, picks }) =>
          picks.map((pick) => ({
            id: draftPickId(id, listId, pick.productId),
            menuVersionId,
            menuItemId,
            productId: pick.productId,
            extraListId: listId,
          })),
        ),
      ];
    }),
  ]);
  const allergens = (lineId: string): AllergenMap | null =>
    published.get(lineId)?.allergens ?? null;
  const dishes: AllergyDish[] = rows.map((row) => ({
    line: { kind: "working", id: row.lineId },
    billId: row.workingOrderId,
    name: row.name,
    quantity: row.quantity,
    ...(row.unitName && { unitName: row.unitName, ...unitCode(row.hardwareUnit) }),
    allergens: allergens(row.lineId),
    extras: row.extras.map((extra) => ({
      name: extra.name,
      quantity: extra.quantity,
      ...("unitName" in extra && { unitName: extra.unitName, ...unitCode(extra.hardwareUnit) }),
      allergens: allergens(extra.lineId),
    })),
    sentAt: storedById.get(row.lineId)!.sentAt,
    offeredBefore: true,
  }));
  const draftDishUnit = draftLines.length ? await draftDishUnits(tx) : undefined;
  for (const draft of drafts) {
    for (const line of draft.lines) {
      const offers = offersOf(line);
      const [offer] = offers;
      const variant = line.variantId === null ? undefined : offeredVariant(offers, line.variantId);
      // Only a line with no version takes its allergens from what the zone offers now.
      const declared = (publishedId: string, offered: AllergenMap | null | undefined) =>
        line.menuVersionId === null ? (offered ?? null) : allergens(publishedId);
      dishes.push({
        line: { kind: "draft", id: line.id },
        billId: draft.billId,
        name: staffPresentationName({
          name: offer?.name ?? "",
          variantName: variant?.name ?? null,
        }),
        quantity: line.quantity,
        ...draftDishUnit?.(offer?.unit),
        allergens: declared(
          draftDishId(line.id),
          (line.variantId === null ? offer : variant)?.allergens,
        ),
        extras: line.extras.flatMap(({ listId, picks }) =>
          picks.map(({ productId, quantity }) => {
            const item = offeredExtra(offers, listId, productId);
            return {
              name: item?.name ?? "",
              ...draftDishUnit?.(item?.unit, true),
              quantity: toScale(
                extraQuantityFor(quantity, decimal(line.quantity), decimal(item?.portion ?? "1")),
                QUANTITY_SCALE,
              ),
              allergens: declared(draftPickId(line.id, listId, productId), item?.addAllergens),
            };
          }),
        ),
        sentAt: null,
        offeredBefore: false,
      });
    }
  }
  const view: PartyAllergyRead = {
    partyId,
    snapshot: await VENUE_SERVICE.readPartyAllergy(tx, partyId),
    dishes,
  };
  return { view, current, rows, drafts, storedById, family };
}

export async function readPartyAllergyView(
  tx: Transaction,
  partyId: string,
): Promise<PartyAllergyRead> {
  return (await readAllergyState(tx, partyId)).view;
}

export function counterMenuDishes(priced: Awaited<ReturnType<typeof priceOrderLines>>) {
  const offers = new Map(priced.offers.offers.map((offer) => [offer.id, offer]));
  const parents = new Map<
    string,
    Pick<AllergyDish, "name" | "unitName" | "hardwareUnit" | "allergens" | "extras">
  >();
  priced.lineRows.forEach((row, index) => {
    const context = priced.lineContexts[index]!;
    const offer = context.setMenuOffer?.offer ?? offers.get(context.menuItemId);
    const name = staffPresentationName({ name: row.name, variantName: row.variantName ?? null });
    if (row.parentLineId != null) {
      const item = offer && offeredExtra([offer], row.extraListId!, row.productId!);
      parents.get(row.parentLineId)!.extras.push({
        name,
        quantity: thousandthsToDecimal(row.quantity),
        ...pricedDishUnit(row),
        allergens: item?.addAllergens ?? null,
      });
    } else {
      const sold = offer && context.variantId ? offeredVariant([offer], context.variantId) : offer;
      parents.set(row.id!, {
        name,
        ...pricedDishUnit(row),
        allergens: sold?.allergens ?? null,
        extras: [],
      });
    }
  });
  return [...parents.values()];
}

export async function readArrivingAllergyDishes(
  tx: Transaction,
  billId: string,
): Promise<AllergyDish[]> {
  const lines = await tx
    .select()
    .from(workingOrderLines)
    .where(and(eq(workingOrderLines.workingOrderId, billId), notSetMenuLine()))
    .orderBy(workingOrderLines.lineNo);
  const published = await readPublishedDeclarations(tx, lines);
  const cancellations = await readLineCancellations(
    tx,
    lines.map((line) => line.id),
  );
  const allergens = (line: (typeof lines)[number]) => published.get(line.id)?.allergens ?? null;
  const active = lines.filter((line) => line.quantity > (cancellations.get(line.id) ?? 0));
  const units = await readStaffDishUnits(tx, active);
  return active
    .filter((line) => line.parentLineId === null)
    .map((line) => ({
      line: { kind: "working", id: line.id },
      billId,
      name: staffPresentationName({ name: line.name, variantName: line.variantName }),
      quantity: thousandthsToDecimal(line.quantity - (cancellations.get(line.id) ?? 0)),
      ...units.get(line.id),
      allergens: allergens(line),
      extras: active
        .filter((extra) => extra.parentLineId === line.id)
        .map((extra) => ({
          name: staffPresentationName({ name: extra.name, variantName: extra.variantName }),
          quantity: thousandthsToDecimal(extra.quantity - (cancellations.get(extra.id) ?? 0)),
          ...units.get(extra.id),
          allergens: allergens(extra),
        })),
      sentAt: line.sentAt,
      offeredBefore: false,
    }));
}

export async function readAllergySendView(
  tx: Transaction,
  partyId: string,
  target: AllergySendTarget,
): Promise<PartyAllergyRead> {
  const { view, current, rows, drafts, storedById, family } = await readAllergyState(tx, partyId);
  let chosen: Set<string>;
  if (target.kind === "draft") {
    const draft = drafts.find((d) => d.id === target.draftId);
    if (
      draft === undefined ||
      target.lineIds.length === 0 ||
      new Set(target.lineIds).size !== target.lineIds.length
    )
      invalid("lineIds");
    chosen = new Set(
      target.lineIds.map((id) => {
        const line = draft.lines.find((l) => l.id === id);
        if (line === undefined) invalid("lineIds");
        return line.sourceLineId === null ? `draft:${line.id}` : `working:${line.sourceLineId}`;
      }),
    );
  } else if (target.kind === "group") {
    const state = await requireGroup(tx, view.partyId, target.groupId);
    chosen = new Set(
      state === "held"
        ? current.groups
            .find((g) => g.id === target.groupId)!
            .rows.filter(active)
            .map((r) => `working:${r.lineId}`)
        : [],
    );
  } else if (target.kind === "held-line") {
    const { lineId, lineIds } = target;
    const group = current.groups.find((g) => g.rows.some((r) => r.lineId === lineId));
    if (group === undefined) throw new AppError("group.not_found", { lineId });
    if (group.state !== "held") throw new AppError("group.not_held", { groupId: group.id });
    const billId = group.rows.find((row) => row.lineId === lineId)!.workingOrderId;
    const named = new Set(lineIds ?? [lineId]);
    const selected = group.rows.filter(
      (row) => named.has(row.lineId) && row.workingOrderId === billId && active(row),
    );
    if (
      lineIds !== undefined &&
      (!named.has(lineId) || named.size !== lineIds.length || selected.length !== named.size)
    )
      invalid("lineIds");
    chosen = new Set(selected.map((row) => `working:${row.lineId}`));
  } else {
    const [bill] = await tx
      .select()
      .from(workingOrders)
      .where(eq(workingOrders.id, target.orderId));
    if (bill?.partyId == null || !family.includes(bill.partyId) || bill.status === "abandoned")
      invalid("orderId");
    if (target.kind === "course") {
      const groups = current.groups.filter(
        (g) =>
          g.state === "held" &&
          g.rows.some((r) => r.workingOrderId === target.orderId && r.courseId === target.courseId),
      );
      chosen = new Set([
        ...groups.flatMap((g) => g.rows.filter(active).map((r) => `working:${r.lineId}`)),
        ...current.ungrouped
          .filter(
            (r) =>
              r.workingOrderId === target.orderId &&
              r.courseId === target.courseId &&
              !r.released &&
              active(r),
          )
          .map((r) => `working:${r.lineId}`),
      ]);
    } else {
      for (const n of target.lineNos) {
        if (!Number.isSafeInteger(n) || n < 1) invalid("lineNos");
        const named = [...storedById.values()].find(
          (l) => l.workingOrderId === target.orderId && l.lineNo === n,
        );
        if (named === undefined) continue;
        if (named.parentLineId !== null) invalid("lineNos");
        const held = current.groups.find(
          (g) => g.state === "held" && g.rows.some((r) => r.lineId === named.id),
        );
        if (held !== undefined)
          throw new AppError("group.line_held", { tabId: target.orderId, lineNo: n });
        if (!rows.some((r) => r.lineId === named.id)) invalid("lineNos");
      }
      chosen = new Set(
        rows
          .filter(
            (r) =>
              r.workingOrderId === target.orderId &&
              !r.released &&
              active(r) &&
              (target.lineNos.length === 0 || target.lineNos.includes(r.lineNo)) &&
              !current.groups.some(
                (g) => g.state === "held" && g.rows.some((i) => i.lineId === r.lineId),
              ),
          )
          .map((r) => `working:${r.lineId}`),
      );
    }
  }
  return {
    ...view,
    dishes: view.dishes.filter(
      (d) => d.line.kind !== "submitted" && chosen.has(`${d.line.kind}:${d.line.id}`),
    ),
  };
}

export interface ResolvedAllergyTarget {
  ref: AllergyLineRef;
  submitting?: true;
  draftLineId: string | null;
  workingLineId: string | null;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function refKey(value: unknown, field: string): string {
  if (!record(value)) invalid(field);
  if (value.kind === "draft" || value.kind === "working") {
    if (typeof value.id !== "string" || !isUuid(value.id)) invalid(field);
    return `${value.kind}:${value.id.toLowerCase()}`;
  }
  if (
    value.kind === "submitted" &&
    Number.isSafeInteger(value.groupIndex) &&
    Number.isSafeInteger(value.lineIndex) &&
    (value.groupIndex as number) >= 0 &&
    (value.lineIndex as number) >= 0
  )
    return `submitted:${value.groupIndex as number}:${value.lineIndex as number}`;
  return invalid(field);
}

export function normaliseAllergyPatch(patch: AllergyPatch): AllergyPatch {
  if (!record(patch)) invalid("allergy");
  if (!Array.isArray(patch.ticks)) invalid("ticks");
  if (patch.party !== undefined && (!record(patch.party) || !Array.isArray(patch.party.guests)))
    invalid("party");
  return {
    ...patch,
    ...(patch.party === undefined
      ? {}
      : {
          party: {
            ...patch.party,
            guests: patch.party.guests.map((guest, index) => {
              if (!record(guest)) invalid(`guests.${index}`);
              if (guest.id !== undefined && (typeof guest.id !== "string" || !isUuid(guest.id)))
                invalid(`guests.${index}.id`);
              return {
                ...guest,
                ...(guest.id === undefined ? {} : { id: guest.id.toLowerCase() }),
              };
            }),
          },
        }),
    ticks: patch.ticks.map((tick, index) => {
      if (!record(tick)) invalid(`ticks.${index}.line`);
      refKey(tick.line, `ticks.${index}.line`);
      return {
        ...tick,
        line:
          tick.line.kind === "submitted"
            ? tick.line
            : { ...tick.line, id: tick.line.id.toLowerCase() },
      };
    }),
  };
}

export function allergyTargets(view: PartyAllergyRead): ResolvedAllergyTarget[] {
  return view.dishes.flatMap((dish) =>
    dish.line.kind === "submitted"
      ? []
      : [
          {
            ref: dish.line,
            draftLineId: dish.line.kind === "draft" ? dish.line.id : null,
            workingLineId: dish.line.kind === "working" ? dish.line.id : null,
          },
        ],
  );
}

export async function applyCounterAllergyPatch(
  tx: Transaction,
  orderId: string,
  patch: AllergyPatch,
  operatorId: string,
  portions: readonly string[][],
  refs?: readonly AllergyLineRef[],
  openingRetry = false,
): Promise<void> {
  await writeAllergyPatch(
    tx,
    { orderId },
    patch,
    operatorId,
    portions.map(([first], lineIndex) => ({
      ref: refs?.[lineIndex] ?? { kind: "submitted", groupIndex: 0, lineIndex },
      workingLineId: first!,
      draftLineId: null,
    })),
    openingRetry,
  );
  await copyAllergyWorkingTicks(
    tx,
    portions.flatMap(([first, ...rest]) => rest.map((to) => ({ from: first!, to }))),
    "split",
  );
}

async function writeAllergyPatch(
  tx: Transaction,
  owner: string | { orderId: string },
  patch: AllergyPatch,
  operatorId: string,
  allowedTargets: readonly ResolvedAllergyTarget[],
  openingRetry = false,
) {
  if (!record(patch)) invalid("allergy");
  if (!Array.isArray(patch.ticks)) invalid("ticks");
  const before = await VENUE_SERVICE.readPartyAllergy(tx, owner);
  if (
    !openingRetry &&
    typeof owner !== "string" &&
    before.answer !== null &&
    patch.party !== undefined
  )
    invalid("party");
  if (patch.party !== undefined)
    await VENUE_SERVICE.writePartyAllergy(tx, owner, patch.party, operatorId);
  const edited = await VENUE_SERVICE.readPartyAllergy(tx, owner);
  if (typeof owner !== "string" && edited.answer === null) invalid("answer");
  const targets = new Map(
    allowedTargets.map((target) => {
      if ((target.draftLineId === null) === (target.workingLineId === null)) invalid("line");
      return [refKey(target.ref, "line"), target] as const;
    }),
  );
  const seen = new Set<string>();
  const ticks = patch.ticks.map((tick: unknown, index) => {
    const field = (name: string) => `ticks.${index}.${name}`;
    if (!record(tick)) invalid(field("line"));
    const target = targets.get(refKey(tick.line, field("line")));
    if (target === undefined) invalid(field("line"));
    if (target.draftLineId !== null && !target.submitting && tick.acceptedClashes !== undefined)
      invalid(field("acceptedClashes"));
    const storedKey =
      target.draftLineId === null
        ? `working:${target.workingLineId!}`
        : `draft:${target.draftLineId}`;
    if (seen.has(storedKey)) invalid(field("line"));
    seen.add(storedKey);
    const guestIndex = tick.guestIndex;
    if (
      guestIndex !== null &&
      (typeof guestIndex !== "number" ||
        !Number.isSafeInteger(guestIndex) ||
        guestIndex < 0 ||
        guestIndex >= edited.guests.length)
    )
      invalid(field("guestIndex"));
    return {
      acceptedClashes: tick.acceptedClashes,
      draftLineId: target.draftLineId,
      workingLineId: target.workingLineId,
      guestId: guestIndex === null ? null : edited.guests[guestIndex as number]!.id,
    };
  });
  await VENUE_SERVICE.setAllergyLineTicks(
    tx,
    owner,
    ticks.filter((tick) => tick.draftLineId !== null),
  );
  await VENUE_SERVICE.setAllergyLineTicks(
    tx,
    owner,
    ticks.filter((tick) => tick.workingLineId !== null),
  );
  const after = await VENUE_SERVICE.readPartyAllergy(tx, owner);
  await clearChangedClashes(tx, owner, after);
  return { before, after };
}

export async function applyPartyAllergyPatch(
  tx: Transaction,
  partyId: string,
  patch: AllergyPatch,
  operatorId: string,
  allowedTargets: readonly ResolvedAllergyTarget[],
): Promise<AllergyChangeSet> {
  const { before, after } = await writeAllergyPatch(tx, partyId, patch, operatorId, allowedTargets);
  const assignments = (snapshot: PartyAllergySnapshot) =>
    new Map(
      snapshot.ticks.flatMap((tick) => {
        if (tick.workingLineId === null) return [];
        const guest = snapshot.guests.find((g) => g.id === tick.guestId)!;
        return [
          [
            tick.workingLineId,
            fingerprint({
              guest: {
                id: guest.id,
                who: guest.who,
                allergens: guest.allergens,
                note: guest.note,
              },
            }),
          ] as const,
        ];
      }),
    );
  const oldAssignments = assignments(before);
  const newAssignments = assignments(after);
  const workingLineIds = [...new Set([...oldAssignments.keys(), ...newAssignments.keys()])]
    .filter((id) => oldAssignments.get(id) !== newAssignments.get(id))
    .sort();
  return { partyId, before, after, workingLineIds };
}

export async function assertPartyAllergyAnswered(tx: Transaction, partyId: string): Promise<void> {
  const snapshot = await VENUE_SERVICE.readPartyAllergy(tx, partyId);
  if (snapshot.answer === null) throw new AppError("allergy.unanswered", { partyId });
}

export async function prepareAllergyRelease(
  tx: Transaction,
  cfg: TradingContext,
  partyId: string,
  target: AllergySendTarget,
  allergy: AllergyCommand["allergy"],
  personId: string | null,
): Promise<void> {
  const view = await readAllergySendView(tx, partyId, target);
  if (allergy !== undefined) {
    if (personId === null) invalid("allergy");
    const changes = await applyPartyAllergyPatch(
      tx,
      view.partyId,
      allergy,
      personId,
      allergyTargets(view),
    );
    await enqueueKitchenAllergyChanges(tx, cfg, changes);
  }
  if (view.dishes.length === 0) return;
  await assertPartyAllergyAnswered(tx, view.partyId);
}
