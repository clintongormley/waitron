import { and, eq, isNull } from "drizzle-orm";
import { workingOrders, type Transaction } from "@waitron/db";
import { readContentLanguages, readRecordedDocuments } from "@waitron/menu";
import { placementOffer } from "@waitron/menu/src/placement-offer.js";
import type { AllergyLineTick } from "@waitron/module";
import { AppError, decimalToThousandths, stringToThousandths } from "@waitron/shared";
import { requireDishSelection } from "./line-recall.js";
import { VENUE_SERVICE } from "./modules.js";
import {
  saveDraft,
  type BillEditExpected,
  parseDraftLines,
  type DraftLineInput,
} from "./order-drafts.js";
import { soldProduct } from "./stored-order-lines.js";
import type { EditableParent } from "./working-order-edit-state.js";
import { offerModifiers } from "./working-order-pricing.js";

export async function placementLines(
  tx: Transaction,
  locale: string,
  zoneId: string,
  parked: EditableParent[],
  lines: unknown,
  ticks: AllergyLineTick[],
) {
  const { menus, offers } = await VENUE_SERVICE.listZoneOffers(tx, zoneId);
  const versions = new Map(menus.map((menu) => [menu.id, menu.versionId]));
  const orderable = new Set(menus.filter((menu) => menu.orderable).map((menu) => menu.id));
  const sources = new Map<string, Set<string>>();
  const documents = await readRecordedDocuments(
    tx,
    parked.flatMap((dish) => dish.menuVersionId ?? []),
  );
  const choices = new Map<string, ReturnType<typeof offerModifiers>["options"]>();
  if (parked.some((dish) => dish.optionSnapshots.length)) {
    const languages = await readContentLanguages(tx, locale);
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
      const source = dish.menuVersionId
        ? documents.get(dish.menuVersionId)?.offers[input.menuItemId]
        : undefined;
      const extras = dish.children.map((child) => ({
        listId: child.extraListId!,
        productId: child.productId!,
      }));
      const match =
        source && source.productId === sold.productId && !dish.setMenuId
          ? placementOffer(source, sold.variantId, extras, offers, versions, orderable)
          : "missing";
      if (typeof match === "string")
        throw new AppError("service_zone.offer_not_allowed", {
          zoneId,
          menuItemId: input.menuItemId,
          reason: dish.setMenuId ? "set_menu" : match,
        });
      if ("missingExtra" in match)
        throw new AppError("service_zone.offer_not_allowed", {
          zoneId,
          menuItemId: input.menuItemId,
          reason: "extra",
          extraId: match.missingExtra,
        });
      const entries = sources.get(match.menuItemId) ?? new Set<string>();
      sources.set(match.menuItemId, entries.add(input.menuItemId));
      requireDishSelection(dish, input, choices.get(match.menuItemId) ?? []);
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

export async function checkCounterTarget(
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
}
