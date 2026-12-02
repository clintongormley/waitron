import { and, eq } from "drizzle-orm";
import { nowIso, orderDraftLines, orderDrafts, orderGroups, type Transaction } from "@waitron/db";
import {
  AppError,
  decimalToCents,
  decimalToThousandths,
  thousandthsToDecimal,
  type ExtraSelection,
  type OptionSelection,
} from "@waitron/shared";
import { requireBodyUuid } from "@waitron/server-kit";
import { invalid } from "./bill-allocation.js";
import { parseBillEditExpected, requireBillEditor } from "./bill-editing.js";
import { refuseBillHoldingMoney } from "./bill-payment-rows.js";
import { readStationChanges, refuseChangesAfterSending } from "./changes-after-sending.js";
import { isStarted } from "./kitchen-ticket-state.js";
import { VENUE_SERVICE } from "./modules.js";
import {
  readDrafts,
  saveDraft,
  type BillDraftSnapshot,
  type Draft,
  type BillEditExpected,
  type DraftLine,
} from "./order-drafts.js";
import { canonicalJson, partyRevision, requireBillOfParty, runServiceCommand } from "./parties.js";
import type { TradingContext } from "./trading-context.js";
import {
  captureOrderEdit,
  readOrderRevision,
  type OrderAttendance,
} from "./working-order-context.js";
import {
  kitchenStateOf,
  readEditableOrder,
  refusePaymentInFlight,
  requireEditableOrder,
  type EditableParent,
} from "./working-order-edit-state.js";
import { removeFromLine, removePortions, type VoidTarget } from "./working-order-removal.js";
import "./errors.js";

export interface RecallAsk {
  /** Every dish line of the row the till shows as one. */
  lineIds: string[];
  expectedBillRevision: number;
  expectedPartyRevision: number;
  expectedEdit: BillEditExpected;
  submissionId: string;
  /** The dish as New order will hold it, read by the till from the stored dish. */
  line: {
    menuItemId: string;
    variantId: string | null;
    options: OptionSelection[];
    extras: ExtraSelection[];
    note: string | null;
  };
  /** The kitchen agreed to change a dish it has started; lifts `ticket.already_started` only. */
  kitchenAgreed?: boolean;
}

export type RecallAnswer = BillDraftSnapshot & {
  revision: number;
  partyRevision: number;
  recalledLineId: string;
};

/**
 * Take a sent dish off the bill, as Cancel's not-started removal does but with a RECALLED slip, and
 * put it into the bill's New order, in the caller's transaction: a refusal anywhere, the draft
 * save's included, leaves the dish on the bill. A repeat of an answered `submissionId` gets that
 * answer again.
 */
export async function recallLine(
  tx: Transaction,
  cfg: TradingContext,
  partyId: string,
  billId: string,
  ask: RecallAsk,
  operatorId: string,
  attendance?: OrderAttendance,
): Promise<RecallAnswer> {
  const lineIds = parseLineIds(ask.lineIds);
  if (ask.kitchenAgreed !== undefined && typeof ask.kitchenAgreed !== "boolean")
    throw invalid("kitchenAgreed");
  const expectedEdit = parseBillEditExpected(ask.expectedEdit);
  return runServiceCommand(
    tx,
    { kind: "party", partyId },
    ask.submissionId,
    "line.recall",
    {
      partyId,
      billId,
      lineIds,
      line: ask.line,
      kitchenAgreed: ask.kitchenAgreed,
      expectedEdit,
      operatorId,
    },
    () => recall(tx, cfg, partyId, billId, ask, lineIds, expectedEdit, operatorId, attendance),
    cfg.madeHereSink,
  );
}

async function recall(
  tx: Transaction,
  cfg: TradingContext,
  partyId: string,
  billId: string,
  ask: RecallAsk,
  lineIds: readonly string[],
  expectedEdit: BillEditExpected,
  operatorId: string,
  attendance: OrderAttendance | undefined,
): Promise<RecallAnswer> {
  await requireBillOfParty(tx, partyId, billId);
  await requireEditableOrder(tx, billId, ask.expectedBillRevision);
  const revision = await partyRevision(tx, partyId);
  if (revision !== ask.expectedPartyRevision)
    throw new AppError("party.out_of_date", { partyId, revision });
  await refusePaymentInFlight(tx, [billId]);
  await refuseBillHoldingMoney(tx, [billId]);
  await requireBillEditor(tx, billId, operatorId, expectedEdit);

  const dishes = await readRow(tx, billId, lineIds, ask.line);
  await refuseUnrecallable(tx, billId, dishes, ask.kitchenAgreed === true);
  const guestId = await guestOfRow(tx, partyId, dishes);

  const first = dishes[0]!;
  const group =
    first.groupId === null || first.groupState !== "held"
      ? undefined
      : (await tx.select().from(orderGroups).where(eq(orderGroups.id, first.groupId)))[0];
  const at =
    attendance === undefined
      ? undefined
      : { recorder: attendance.recorder, at: attendance.clock.now().instant.toISOString() };
  const targets = dishes.map(voidTargetOf);
  if (targets.length === 1)
    await removeFromLine(tx, cfg, billId, targets[0]!, null, operatorId, at, false, "RECALLED");
  else await removePortions(tx, cfg, billId, targets, operatorId, at, false, "RECALLED");

  const drafts = await readDrafts(tx, partyId);
  const kept = drafts.find((open) => open.id === expectedEdit.draftId)?.lines ?? [];
  const elsewhere = drafts.filter((open) => open.billId !== billId);
  const { place, lines: moved, others } = await placeOf(tx, partyId, group, kept, elsewhere);
  await savePlaces(tx, others);
  const quantity = dishes.reduce((sum, dish) => sum + decimalToThousandths(dish.quantity), 0);
  const { menuItemId, variantId, options, extras, note } = ask.line;
  const saved = await saveDraft(
    tx,
    partyId,
    operatorId,
    {
      expectedEdit,
      billId,
      draftId: expectedEdit.draftId,
      revision: expectedEdit.draftRevision ?? 0,
      lines: [
        ...moved,
        {
          menuItemId,
          variantId,
          options,
          extras,
          note,
          menuVersionId: null,
          quantity: thousandthsToDecimal(quantity),
          courseId: first.courseId,
          makeAt: first.makeAtStationId,
          noMerge: true,
          ...place,
        },
      ],
    },
    attendance?.recorder,
  );
  const billRevision = await readOrderRevision(tx, billId);
  await captureOrderEdit(tx, attendance, billId, operatorId, billRevision, "line", at?.at);
  const keptIds = new Set(kept.map(({ id }) => id));
  const recalledLineId = saved.draft!.lines.find(({ id }) => !keptIds.has(id))!.id;
  if (guestId !== null)
    await VENUE_SERVICE.setAllergyLineTicks(tx, partyId, [
      { guestId, draftLineId: recalledLineId },
    ]);
  return {
    ...saved,
    revision: billRevision,
    partyRevision: await partyRevision(tx, partyId),
    recalledLineId,
  };
}

function parseLineIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0) throw invalid("lineIds");
  const lineIds = value.map((id: unknown) => requireBodyUuid(id, "lineIds").toLowerCase());
  if (new Set(lineIds).size !== lineIds.length) throw invalid("lineIds");
  return lineIds;
}

/**
 * The sent dishes `lineIds` names on the bill: one dish and variant, which `line` names too, in one
 * held group (or none), course and station, with one note, option answers and extras, since New
 * order takes them back as one line.
 */
async function readRow(
  tx: Transaction,
  billId: string,
  lineIds: readonly string[],
  line: RecallAsk["line"],
): Promise<EditableParent[]> {
  const order = await readEditableOrder(tx, billId);
  const dishes = lineIds.map((lineId) => {
    if (!order.lines.some(({ id }) => id === lineId))
      throw new AppError("tab.line_not_found", { tabId: billId, lineId });
    const dish = order.parents.find(({ id }) => id === lineId);
    if (dish === undefined || kitchenStateOf(dish) === "none") throw invalid("lineIds");
    return dish;
  });
  const first = dishes[0]!;
  const heldGroupOf = (dish: EditableParent) => (dish.groupState === "held" ? dish.groupId : null);
  if (
    dishes.some(
      (dish) =>
        dish.menuItemId !== first.menuItemId ||
        dish.productId !== first.productId ||
        heldGroupOf(dish) !== heldGroupOf(first) ||
        dish.courseId !== first.courseId ||
        dish.makeAtStationId !== first.makeAtStationId ||
        dish.note !== first.note ||
        answersOf(dish) !== answersOf(first) ||
        extrasOf(dish) !== extrasOf(first),
    )
  )
    throw invalid("lineIds");
  const variantId = first.parentProductId === null ? null : first.productId;
  if (line?.menuItemId !== first.menuItemId || line.variantId !== variantId)
    throw invalid("line.menuItemId");
  return dishes;
}

function answersOf(dish: EditableParent): string {
  return canonicalJson(dish.optionSnapshots.map(canonicalJson).sort());
}

function extrasOf(dish: EditableParent): string {
  const perDish = decimalToThousandths(dish.quantity);
  return canonicalJson(
    dish.children
      .map((extra) =>
        canonicalJson({
          productId: extra.productId,
          extraListId: extra.extraListId,
          perDish: decimalToThousandths(extra.quantity) / perDish,
        }),
      )
      .sort(),
  );
}

/** The guest whose allergy every dish of the row is assigned to, or null; a New order line holds
 * at most one. */
async function guestOfRow(
  tx: Transaction,
  partyId: string,
  dishes: readonly EditableParent[],
): Promise<string | null> {
  const { ticks } = await VENUE_SERVICE.readPartyAllergy(tx, partyId);
  const guests = new Set(
    dishes.map(({ id }) => ticks.find((tick) => tick.workingLineId === id)?.guestId ?? null),
  );
  if (guests.size > 1) throw invalid("lineIds");
  const [guestId] = guests;
  return guestId ?? null;
}

/** Refuses a dish, or an extra of it, that New order cannot take back as it stands. */
async function refuseUnrecallable(
  tx: Transaction,
  billId: string,
  dishes: readonly EditableParent[],
  kitchenAgreed: boolean,
): Promise<void> {
  const parts = dishes.flatMap((dish) => [dish, ...dish.children]);
  const records = parts.flatMap(({ ticket }) => (ticket === null ? [] : [ticket]));
  const stations = await readStationChanges(
    tx,
    records.map(({ stationId }) => stationId),
  );
  const started = records.find(({ state }) => isStarted(state));
  if (started !== undefined && !kitchenAgreed)
    throw new AppError("ticket.already_started", {
      ticketItemId: started.id,
      stationName: stations.get(started.stationId)!.name,
    });
  refuseChangesAfterSending(billId, records, stations);
  const refusal = (
    code:
      | "ticket.already_served"
      | "line_recall.cancelled_part"
      | "line_recall.set_menu_dish"
      | "line_recall.custom_item"
      | "line_recall.discounted",
    test: (part: (typeof parts)[number]) => boolean,
  ) => {
    const part = parts.find(test);
    if (part !== undefined) throw new AppError(code, { workingOrderId: billId, lineId: part.id });
  };
  refusal("ticket.already_served", (part) => part.servedQuantity > 0);
  refusal("line_recall.cancelled_part", (part) => part.cancelledQuantity > 0);
  refusal(
    "line_recall.set_menu_dish",
    (part) => part.setMenuRole !== null || part.setMenuId !== null,
  );
  refusal("line_recall.custom_item", (part) => part.custom);
  refusal("line_recall.discounted", (part) => part.adjusted);
}

function voidTargetOf(dish: EditableParent): VoidTarget {
  return {
    id: dish.id,
    parentLineId: null,
    groupId: dish.groupId,
    quantity: decimalToThousandths(dish.quantity),
    unitPrecision: dish.unitPrecision,
    unitPriceGross: decimalToCents(dish.unitPriceGross),
    ticketItemId: dish.ticket?.id ?? null,
    firedAt: dish.ticket?.firedAt ?? null,
    stationId: dish.ticket?.stationId ?? null,
    state: dish.ticket?.state ?? null,
    firedQuantity: dish.ticket?.firedQuantity ?? 0,
  };
}

type Place = Pick<DraftLine, "slot" | "joinGroupId" | "afterGroupId" | "beforeGroupId">;

/**
 * Where the dish goes in New order so a held dish stays held: back into its held group while the
 * group has dishes; else a new held group in the emptied group's place among the party's held
 * groups. Then every New order of the party that named the emptied group names the neighbour
 * instead, its dishes joined to the emptied group making a new held group in that place too, or it
 * could not be sent. A fired or ungrouped dish sends now (slot 0).
 */
async function placeOf(
  tx: Transaction,
  partyId: string,
  group: typeof orderGroups.$inferSelect | undefined,
  kept: readonly DraftLine[],
  others: readonly Draft[],
): Promise<{ place: Place; lines: readonly DraftLine[]; others: readonly Draft[] }> {
  const sendNow = { slot: 0, joinGroupId: null, afterGroupId: null };
  if (group === undefined) return { place: sendNow, lines: kept, others: [] };
  const held = await tx
    .select({ id: orderGroups.id, position: orderGroups.position })
    .from(orderGroups)
    .where(and(eq(orderGroups.partyId, partyId), eq(orderGroups.state, "held")))
    .orderBy(orderGroups.position);
  if (held.some(({ id }) => id === group.id))
    return { place: { ...sendNow, joinGroupId: group.id }, lines: kept, others: [] };
  const before = held.filter(({ position }) => position < group.position).at(-1);
  const after = held.find(({ position }) => position > group.position);
  const anchor: Pick<Place, "afterGroupId" | "beforeGroupId"> =
    before !== undefined
      ? { afterGroupId: before.id }
      : { afterGroupId: null, ...(after === undefined ? {} : { beforeGroupId: after.id }) };
  const groupIds = new Set([...held.map(({ id }) => id), group.id]);
  const inOrder = [...held, group].sort((a, b) => a.position - b.position);
  const regroup = (lines: readonly DraftLine[], standsInPlace: boolean) => {
    // Slots are renumbered in the order the till lays the new groups out (`draft-place.ts`'s
    // `placeAmongGroups`), the new group standing where the emptied one stood, so moving the
    // anchors of what named the emptied group to its neighbour keeps every group's order.
    const slotsWhere = (test: (line: DraftLine) => boolean) =>
      [
        ...new Set(lines.filter((line) => line.slot > 0 && test(line)).map(({ slot }) => slot)),
      ].sort((a, b) => a - b);
    const emptied = -1;
    const order = [
      ...inOrder.flatMap(({ id }) => [
        ...slotsWhere((line) => line.beforeGroupId === id),
        ...(id === group.id && standsInPlace ? [emptied] : []),
        ...slotsWhere((line) => line.beforeGroupId === undefined && line.afterGroupId === id),
      ]),
      ...slotsWhere((line) => !groupIds.has(line.beforeGroupId ?? line.afterGroupId ?? "")),
    ];
    const slotOf = (slot: number) => order.indexOf(slot) + 1;
    const moved = (line: DraftLine, slot: number): DraftLine => {
      const next: DraftLine = { ...line, slot, joinGroupId: null, ...anchor };
      if (anchor.beforeGroupId === undefined) delete next.beforeGroupId;
      return next;
    };
    return {
      slot: slotOf(emptied),
      lines: lines.map((line) => {
        if (line.joinGroupId === group.id) return moved(line, slotOf(emptied));
        if (line.slot === 0) return line;
        if ((line.beforeGroupId ?? line.afterGroupId) === group.id)
          return moved(line, slotOf(line.slot));
        return { ...line, slot: slotOf(line.slot) };
      }),
    };
  };
  const own = regroup(kept, true);
  return {
    place: { slot: own.slot, joinGroupId: null, ...anchor },
    lines: own.lines,
    others: others
      .filter(({ lines }) =>
        lines.some((line) =>
          [line.joinGroupId, line.afterGroupId, line.beforeGroupId].includes(group.id),
        ),
      )
      .map((draft) => ({
        ...draft,
        lines: regroup(
          draft.lines,
          draft.lines.some((line) => line.joinGroupId === group.id),
        ).lines,
      })),
  };
}

/** Writes each draft's lines' new places, moving the draft's revision on so a till holding the
 * old one is refused. */
async function savePlaces(tx: Transaction, drafts: readonly Draft[]): Promise<void> {
  for (const draft of drafts) {
    await tx
      .update(orderDrafts)
      .set({ revision: draft.revision + 1, updatedAt: nowIso() })
      .where(eq(orderDrafts.id, draft.id));
    for (const { id, slot, joinGroupId, afterGroupId, beforeGroupId } of draft.lines)
      await tx
        .update(orderDraftLines)
        .set({ slot, joinGroupId, afterGroupId, beforeGroupId: beforeGroupId ?? null })
        .where(eq(orderDraftLines.id, id));
  }
}
