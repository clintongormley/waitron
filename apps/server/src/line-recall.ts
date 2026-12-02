import type { Transaction } from "@waitron/db";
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
import { parseBillEditExpected, readBillEditState, requireBillEditor } from "./bill-editing.js";
import { refuseBillHoldingMoney } from "./bill-payment-rows.js";
import { readStationChanges, refuseChangesAfterSending } from "./changes-after-sending.js";
import { isStarted } from "./kitchen-ticket-state.js";
import { VENUE_SERVICE } from "./modules.js";
import {
  readDrafts,
  saveDraft,
  type BillDraftSnapshot,
  type BillEditExpected,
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
  const at =
    attendance === undefined
      ? undefined
      : { recorder: attendance.recorder, at: attendance.clock.now().instant.toISOString() };
  const drafts = await readDrafts(tx, partyId);
  const kept = drafts.find((open) => open.id === expectedEdit.draftId)?.lines ?? [];
  const quantity = dishes.reduce((sum, dish) => sum + decimalToThousandths(dish.quantity), 0);
  const { menuItemId, variantId, options, extras, note } = ask.line;
  // Saved before the dish leaves the bill, joined to its held group: if that empties the group,
  // the group's removal places this New order again, the dish standing where the group stood.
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
        ...kept,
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
          slot: 0,
          joinGroupId: first.groupState === "held" ? first.groupId : null,
          afterGroupId: null,
        },
      ],
    },
    attendance?.recorder,
  );
  const draftId = saved.draft!.id;
  const keptIds = new Set(kept.map(({ id }) => id));
  const recalledLineId = saved.draft!.lines.find(({ id }) => !keptIds.has(id))!.id;
  const targets = dishes.map(voidTargetOf);
  if (targets.length === 1)
    await removeFromLine(tx, cfg, billId, targets[0]!, null, operatorId, at, false, "RECALLED");
  else await removePortions(tx, cfg, billId, targets, operatorId, at, false, "RECALLED");
  const billRevision = await readOrderRevision(tx, billId);
  await captureOrderEdit(tx, attendance, billId, operatorId, billRevision, "line", at?.at);
  if (guestId !== null)
    await VENUE_SERVICE.setAllergyLineTicks(tx, partyId, [
      { guestId, draftLineId: recalledLineId },
    ]);
  return {
    draft: (await readDrafts(tx, partyId)).find(({ id }) => id === draftId)!,
    edit: await readBillEditState(tx, billId),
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
