import { randomUUID } from "node:crypto";
import { requireBillEditors } from "./bill-editing.js";
import type { MoveBillOptions } from "./move-bill.js";
import { inheritKitchenNote } from "./order-kitchen-note.js";
import { hasInvoice } from "./sent-order-open.js";
import { sendCounterRound } from "./working-order-counter.js";
import {
  readEditableOrder,
  requireEditableOrder,
  refusePaymentInFlight,
} from "./working-order-edit-state.js";
import type { OrderAttendance } from "./working-order-context.js";
import { checkMergeInvoice } from "./merge-invoice.js";
import { and, eq, isNull } from "drizzle-orm";
import {
  billSetMenuCopies,
  orderDiningLocked,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { readContentLanguages, readRecordedDocuments } from "@waitron/menu";
import { readBillSetMenus } from "./set-menu-bill.js";
import { setMenuOfferLookup } from "./set-menu-offers.js";
import { placementOffer, placementSetOffer } from "@waitron/menu/src/placement-offer.js";
import type { AllergyLineTick } from "@waitron/module";
import {
  AppError,
  decimalToThousandths,
  newBillVersionOf,
  stringToThousandths,
} from "@waitron/shared";
import { requireDishSelection } from "./line-recall.js";
import { VENUE_SERVICE } from "./modules.js";
import {
  draftPricingLine,
  saveDraft,
  type BillEditExpected,
  parseDraftLines,
  type DraftLineInput,
} from "./order-drafts.js";
import { soldProduct } from "./stored-order-lines.js";
import type { EditableParent } from "./working-order-edit-state.js";
import { offerModifiers } from "./working-order-pricing.js";

export interface ParkPlacement {
  revision: number;
  guestCount: number | null;
  lines: unknown;
  targetBillId?: string;
  targetRevision?: number;
  counter?: {
    fiscal: import("./working-order-context.js").TillSaleDeps;
    cfg: import("./trading-context.js").DeviceRequestConfig;
  };
}

export async function placementLines(
  tx: Transaction,
  locale: string,
  zoneId: string,
  parked: EditableParent[],
  lines: unknown,
  ticks: AllergyLineTick[],
  target: string | null = null,
  requirePreview = false,
) {
  const { menus, offers, setMenus } = await VENUE_SERVICE.listZoneOffers(tx, zoneId);
  const versions = new Map(menus.map((menu) => [menu.id, menu.versionId]));
  const mainMenuId = menus.find((menu) => menu.isDefault && menu.audience === "customer")?.id;
  const orderable = new Set(menus.filter((menu) => menu.orderable).map((menu) => menu.id));
  const setVersions = new Map<string, string>();
  if (parked.some((dish) => dish.setMenuId)) {
    if (target) {
      const { recorded } = await readBillSetMenus(tx, target);
      for (const [id, version] of Object.entries(recorded)) setVersions.set(id, version);
    }
    const selling = new Set(menus.filter((menu) => menu.orderable).map((menu) => menu.versionId));
    for (const copy of setMenus) {
      if (!copy.newestOnSale || setVersions.has(copy.menuId)) continue;
      const version = newBillVersionOf(copy.versionIds, selling);
      if (version) setVersions.set(copy.menuId, version);
    }
  }
  const sets = await setMenuOfferLookup(
    tx,
    target,
    parked.flatMap(({ setMenuId, menuItemId }) =>
      setMenuId && menuItemId
        ? [{ setMenuId, menuItemId, menuVersionId: setVersions.get(setMenuId) ?? null }]
        : [],
    ),
    menus,
  );
  const sources = new Map<string, Set<string>>();
  const documents = await readRecordedDocuments(
    tx,
    parked.flatMap((dish) => dish.menuVersionId ?? []),
  );
  const choices = new Map<string, ReturnType<typeof offerModifiers>["options"]>();
  const languages = parked.some((dish) => dish.optionSnapshots.length)
    ? await readContentLanguages(tx, locale)
    : undefined;
  if (languages) {
    for (const offer of offers) choices.set(offer.id, offerModifiers(offer, languages).options);
  }
  const draftLines: DraftLineInput[] = [];
  const assignments: { guestId: string; index: number }[] = [];

  const guests = new Map(ticks.map((tick) => [tick.workingLineId, tick.guestId]));
  const mismatch = () => new AppError("management.request_invalid", { field: "placement.lines" });
  // One basket row can represent several portions, each assigned to a different guest.
  let next = 0;
  for (const input of parseDraftLines(lines)) {
    let remaining = stringToThousandths(input.quantity);
    while (remaining > 0) {
      const dish = parked[next++];
      if (
        !dish ||
        dish.menuItemId !== input.menuItemId ||
        (dish.parentProductId === null ? null : dish.productId) !== input.variantId ||
        dish.setMenuId !== (input.setMenuId ?? null)
      )
        throw mismatch();
      const sold = soldProduct({ ...dish, productParentId: dish.parentProductId });
      const document = dish.menuVersionId ? documents.get(dish.menuVersionId) : undefined;
      const set = dish.setMenuId;
      const source = set
        ? document?.setMenus?.[set]?.offers[input.menuItemId]
        : document?.offers[input.menuItemId];
      const version = set ? setVersions.get(set) : undefined;
      const selected =
        set && version
          ? sets.offerFor({ setMenuId: set, menuVersionId: version, menuItemId: input.menuItemId })
              ?.offer
          : undefined;
      const extras = dish.children.map((child) => ({
        listId: child.extraListId!,
        productId: child.productId!,
      }));
      const match =
        source && source.productId === sold.productId
          ? set
            ? placementSetOffer(source, sold.variantId, extras, selected, version)
            : placementOffer(
                source,
                sold.variantId,
                extras,
                offers,
                versions,
                orderable,
                mainMenuId,
              )
          : "missing";
      if (typeof match === "string")
        throw new AppError("service_zone.offer_not_allowed", {
          zoneId,
          menuItemId: input.menuItemId,
          reason: set && match === "missing" ? "set_menu" : match,
        });
      if ("missingExtra" in match)
        throw new AppError("service_zone.offer_not_allowed", {
          zoneId,
          menuItemId: input.menuItemId,
          reason: "extra",
          extraId: match.missingExtra,
        });
      // A named round sends immediately. Its preview names the destination version,
      // while the item id still identifies the parked dish on the source menu.
      if (requirePreview && input.menuVersionId !== match.menuVersionId) {
        const menuId =
          selected?.menuId ?? offers.find((offer) => offer.id === match.menuItemId)!.menuId;
        throw new AppError("menu.version_changed", {
          menus: [{ menuId, liveVersionId: match.menuVersionId }],
        });
      }
      const entries = sources.get(match.menuItemId) ?? new Set<string>();
      sources.set(match.menuItemId, entries.add(input.menuItemId));
      requireDishSelection(
        dish,
        input,
        selected && languages
          ? offerModifiers(selected, languages).options
          : (choices.get(match.menuItemId) ?? []),
      );
      remaining -= decimalToThousandths(dish.quantity);
      if (remaining < 0) throw mismatch();
      const guestId = guests.get(dish.id);
      if (guestId) assignments.push({ guestId, index: draftLines.length });
      draftLines.push({
        ...input,
        ...match,
        quantity: dish.quantity,
        noMerge: ticks.length > 0 || input.noMerge,
      });
    }
  }
  if (next !== parked.length || assignments.length !== ticks.length) throw mismatch();
  // Different source entries can have different prices to show side by side after seating.
  for (const line of draftLines) if (sources.get(line.menuItemId)!.size > 1) line.noMerge = true;
  return { draftLines, assignments };
}

export async function appendParkToDraft(
  tx: Transaction,
  partyId: string,
  operatorId: string,
  expectedEdit: BillEditExpected,
  { draftLines, assignments }: Awaited<ReturnType<typeof placementLines>>,
  attendance: Parameters<typeof saveDraft>[4],
) {
  const saved = await saveDraft(
    tx,
    partyId,
    operatorId,
    {
      billId: expectedEdit.billId,
      draftId: expectedEdit.draftId,
      revision: expectedEdit.draftRevision ?? 0,
      lines: draftLines.map((line) => ({ ...line, noMerge: true })),
      expectedEdit,
    },
    attendance,
    true,
  );
  if (assignments.length) {
    const added = saved.draft!.lines.slice(-draftLines.length);
    await VENUE_SERVICE.setAllergyLineTicks(
      tx,
      partyId,
      assignments.map(({ guestId, index }) => ({
        guestId,
        draftLineId: added[index]!.id,
      })),
    );
  }
}

export async function requireParkEditors(
  tx: Transaction,
  parkId: string,
  target: string,
  options: MoveBillOptions,
) {
  const affected = [parkId, target];
  await requireBillEditors(
    tx,
    affected,
    options.operatorId,
    options.expectedEdits.filter((edit) => affected.includes(edit.billId)),
  );
}

// Check the dining lock while the original lines are still present.
export async function replacePark(tx: Transaction, billId: string, zoneId: string) {
  const locked = await orderDiningLocked(tx, billId);
  await tx.delete(workingOrderLines).where(eq(workingOrderLines.workingOrderId, billId));
  await tx.delete(billSetMenuCopies).where(eq(billSetMenuCopies.workingOrderId, billId));
  if (locked) return;
  const dining = await VENUE_SERVICE.resolveOrderDining(tx, zoneId, undefined);
  await tx.update(workingOrders).set({ dining }).where(eq(workingOrders.id, billId));
}

async function checkCounterTarget(
  tx: Transaction,
  parkId: string,
  billId: string,
  zoneId: string,
  revision: number | undefined,
) {
  const [target] = await tx
    .select({ answer: workingOrders.allergyAnswer, revision: workingOrders.revision })
    .from(workingOrders)
    .where(
      and(
        eq(workingOrders.id, billId),
        eq(workingOrders.zoneId, zoneId),
        isNull(workingOrders.partyId),
        eq(workingOrders.status, "placed"),
      ),
    );
  if (!target || revision === undefined)
    throw new AppError("management.request_invalid", { field: "placement" });
  if (revision !== target.revision)
    throw new AppError("working_order.out_of_date", {
      workingOrderId: billId,
      revision: target.revision,
    });
  const source = await VENUE_SERVICE.readPartyAllergy(tx, { orderId: parkId });
  if (source.answer === "allergies" && target.answer !== null)
    throw new AppError("bill.allergy_answered", { billId });
  return source;
}

export async function readPark(tx: Transaction, billId: string, placement: ParkPlacement) {
  if (await hasInvoice(tx, billId))
    throw new AppError("meal_end.already_issued", { workingOrderId: billId });
  await requireEditableOrder(tx, billId, placement.revision);
  const [park] = await tx
    .select({ unplaced: workingOrders.unplaced })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  if (!park?.unplaced || !Array.isArray(placement.lines) || !placement.lines.length)
    throw new AppError("management.request_invalid", { field: "placement" });
  const { lines, parents } = await readEditableOrder(tx, billId);

  if (
    lines.some(
      (line) => line.ticket !== null || (line.sentAt !== null && line.setMenuRole !== "set_menu"),
    )
  )
    throw new AppError("ticket.already_fired", { workingOrderId: billId });
  const discounted = lines.find((line) => line.adjusted);
  if (discounted)
    throw new AppError("line_recall.discounted", {
      workingOrderId: billId,
      lineId: discounted.id,
    });
  return parents;
}

export async function appendParkToCounter(
  tx: Transaction,
  parkId: string,
  target: string,
  zoneId: string,
  parked: EditableParent[],
  options: MoveBillOptions,
  attendance?: OrderAttendance,
) {
  const { operatorId, zoneConfirmation } = options;
  const placement = options.placement!;
  if (!placement.counter) throw new AppError("management.request_invalid", { field: "placement" });
  const { cfg, fiscal } = placement.counter;
  const source = await checkCounterTarget(tx, parkId, target, zoneId, placement.targetRevision);
  const invoices = await checkMergeInvoice(tx, target, parkId, undefined);
  await requireParkEditors(tx, parkId, target, options);
  await refusePaymentInFlight(tx, [parkId, target]);
  const { draftLines, assignments } = await placementLines(
    tx,
    cfg.locale,
    zoneId,
    parked,
    placement.lines,
    source.ticks,
    target,
    true,
  );
  const lines = draftLines.map((line, index) =>
    draftPricingLine({ ...line, id: parked[index]!.id, source: null, unavailable: false }, index),
  );
  await inheritKitchenNote(
    tx,
    cfg,
    { workingOrderId: parkId },
    { workingOrderId: target },
    "combine",
    [parkId],
  );
  return sendCounterRound(
    tx,
    fiscal,
    cfg,
    target,
    {
      operatorId,
      submissionId: randomUUID(),
      revision: placement.targetRevision!,
      expectedEdit: null,
      lines,
      appendOnly: true,
      invoices,
      saveOnly: false,
      zoneConfirmation,
      customItemConfirmation: { confirm: async () => null },
      allergy:
        source.answer === "allergies"
          ? {
              party: {
                answer: "allergies",
                guests: source.guests.map(({ who, allergens, note }) => ({ who, allergens, note })),
              },
              ticks: assignments.map(({ guestId, index }) => ({
                line: { kind: "submitted", groupIndex: 0, lineIndex: index },
                guestIndex: source.guests.findIndex((g) => g.id === guestId),
                acceptedClashes: source.ticks.find((t) => t.workingLineId === parked[index]!.id)
                  ?.acceptedClashes,
              })),
            }
          : undefined,
    },
    { lines, lateSend: undefined, customItemApprover: undefined },
    attendance,
  );
}
