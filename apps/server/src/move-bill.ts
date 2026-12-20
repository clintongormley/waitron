import { needsMoving, tableInService } from "@waitron/db";
import { and, eq, exists, gt, inArray, isNull, sql } from "drizzle-orm";
import {
  diningTables,
  nowIso,
  orderGroups,
  parties,
  partyTableLabels,
  ticketItems,
  unpaidDepartures,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import type { AllergyLineTick, AllergyMoveRead, AllergyPatch } from "@waitron/module";
import {
  AppError,
  isUuid,
  partyDisplayName,
  decimalToThousandths,
  stringToThousandths,
} from "@waitron/shared";
import { guardPathParty } from "./bill-actions.js";
import { refuseLeftUnpaid } from "./bill-reopen-state.js";
import { enqueueMovedSlips } from "./kitchen-ticket-moves.js";
import { readSentWork, type SentWork } from "./kitchen-ticket-paper.js";
import { firedQuantity } from "./kitchen-ticket-state.js";
import { keepDraftPlaces } from "./draft-split-target.js";
import { refuseTakenOff } from "./floor-today-table.js";
import { hasInvoice } from "./sent-order-open.js";
import { priceTabRound, insertTabRound } from "./working-order-open.js";
import {
  readEditableOrder,
  refusePaymentInFlight,
  requireEditableOrder,
} from "./working-order-edit-state.js";
import { readContentLanguages } from "@waitron/menu";
import { offerModifiers } from "./working-order-pricing.js";
import { requireDishSelection } from "./line-recall.js";
import {
  draftPricingLine,
  moveBillDraftsToParty,
  parseDraftLines,
  saveDraft,
  type DraftLineInput,
} from "./order-drafts.js";
import { seatMergeMembers } from "./floor-today-merges.js";
import {
  readBillEditState,
  readPartyBillIds,
  requireRelocatableBillEditors,
  relocateBillEditor,
} from "./bill-editing.js";
import type { BillEditExpected } from "./order-drafts.js";
import { VENUE_SERVICE } from "./modules.js";
import { inheritKitchenNote } from "./order-kitchen-note.js";
import {
  copyHeldGroups,
  copyWaitingGroups,
  groupArrivingDishes,
  waitingDishesOnHoldPaper,
} from "./order-group-transfer.js";
import { printHoldTickets } from "./order-group-hold-paper.js";
import { type Firer } from "./order-group-records.js";
import { enqueueKitchenAllergyChanges, refreshSharedWarnings } from "./kitchen-allergy.js";
import {
  applyPartyAllergyPatch,
  normaliseAllergyPatch,
  readArrivingAllergyDishes,
} from "./party-allergy.js";
import {
  checkAndBumpParty,
  ensureFamilyBill,
  holderOf,
  openParty,
  partyRevision,
  partyZone,
  refuseMovedParty,
  runServiceCommand,
} from "./parties.js";
import type { OriginConfig, TradingContext } from "./trading-context.js";
import { clearGroups, refuseHeldLeavingParty } from "./working-order-transfer.js";
import { lateUnsentDishes } from "./working-order-late-send.js";
import {
  assertSendable,
  fireLines,
  unsentDishLines,
  routingOnce,
} from "./working-order-kitchen-fire.js";
import type { OrderAttendance } from "./working-order-context.js";
import type { ClosedZoneConfirmation } from "@waitron/module";
import { refuseReopenedBills } from "./reopened-party-guard.js";
import "./errors.js";

export type MoveTarget = { tableId: string } | { counter: { zoneId: string | null } };

/** The party a command read at the table it names, as {@link readTargetTable} checks it. */
export interface OtherPartyRead {
  /** The revision of the party holding the target table, required when one does. */
  expectedOtherPartyRevision?: number;
  /** The party the till read at the target table, required with its revision; null when it read
   * the table free. */
  otherPartyId?: string | null;
}

export interface MoveBillOptions extends OtherPartyRead {
  placement?: { revision: number; guestCount: number | null; lines: unknown };
  zoneConfirmation?: ClosedZoneConfirmation;
  submissionId?: string;
  allergy?: AllergyPatch;
  expectedEdits: BillEditExpected[];
  /** The bill's own party's, required when it has one. */
  expectedPartyRevision?: number;
  /** The party the till read the bill under; null when it read the bill with no party. */
  partyId?: string | null;
  operatorId: string;
}

export interface MoveBillResult {
  partyId: string | null;
  billId: string;
}

/** The intermediate bill carries the source's sent work for the MOVED slip. The source's kitchen
 * note stays with its party, wherever the bill goes. */
interface BillFromDishSplit {
  kitchenBefore: SentWork | null;
}

/** The bill Reopen bill opened earlier in this transaction, in its party `partyId`, which may have
 * closed: no till has read the bill, so there is no party revision of its own to check. */
interface ReopenedSource {
  partyId: string;
}

/** Where the bill goes: the counter, a free table, or a table another party holds. */
type Destination =
  | { kind: "counter"; zoneId: string | null }
  | { kind: "free"; tableId: string; zoneId: string }
  | { kind: "party"; partyId: string };

export async function previewBillMoveAllergy(
  tx: Transaction,
  billId: string,
  tableId: string,
  options: MoveBillOptions,
): Promise<AllergyMoveRead> {
  const [bill] = await tx
    .select({ partyId: workingOrders.partyId, status: workingOrders.status })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  if (bill === undefined || bill.status === "abandoned")
    throw new AppError("tab.not_open", { tabId: billId });
  if (bill.status === "settled") throw new AppError("bill.paid", { workingOrderId: billId });
  if (bill.partyId !== null) await refuseMovedParty(tx, bill.partyId);
  if (options.partyId !== null)
    throw new AppError("management.request_invalid", { field: "partyId" });
  if (options.otherPartyId === undefined)
    throw new AppError("management.request_invalid", { field: "otherPartyId" });
  const table = await inspectTargetTable(tx, tableId, null, options);
  if (table.holding === null) await refuseUnseatable(tx, table);
  await requireRelocatableBillEditors(
    tx,
    [billId, ...(table.holding === null ? [] : await readPartyBillIds(tx, [table.holding]))],
    options.operatorId,
    options.expectedEdits,
  );
  const arriving = await VENUE_SERVICE.readPartyAllergy(tx, { orderId: billId });
  const seated =
    table.holding === null ? null : await VENUE_SERVICE.readPartyAllergy(tx, table.holding);
  return {
    billId,
    tableId,
    partyId: table.holding,
    snapshot:
      arriving.answer === null || (seated !== null && arriving.answer === "none")
        ? seated
        : seated === null
          ? arriving
          : {
              ...seated,
              answer: arriving.answer,
              guests: [...seated.guests, ...arriving.guests],
              ticks: [...seated.ticks, ...arriving.ticks],
            },
    dishes: await readArrivingAllergyDishes(tx, billId),
  };
}

/**
 * Move a whole bill to another party, a free table (a new party) or the counter, or a counter order
 * into a party. Both parties' revisions are checked before either the bill's or the table's own
 * state, so of two tills acting from one read the second is refused `party.out_of_date`; a
 * {@link ReopenedSource} bill's own party has no revision to check.
 */
export async function moveBill(
  tx: Transaction,
  cfg: OriginConfig,
  billId: string,
  to: MoveTarget,
  options: MoveBillOptions,
  attendance?: OrderAttendance,
  fromDishSplit?: BillFromDishSplit,
  reopened?: ReopenedSource,
): Promise<MoveBillResult> {
  if ((options.submissionId === undefined) !== (options.allergy === undefined))
    throw new AppError("management.request_invalid", { field: "allergy" });
  if (options.submissionId !== undefined) {
    if (!isUuid(options.submissionId) || !("tableId" in to))
      throw new AppError("management.request_invalid", { field: "submissionId" });
    if (options.partyId !== null)
      throw new AppError("management.request_invalid", { field: "partyId" });
    if (options.otherPartyId === undefined)
      throw new AppError("management.request_invalid", { field: "otherPartyId" });
    const command = {
      ...options,
      submissionId: options.submissionId.toLowerCase(),
      allergy: normaliseAllergyPatch(options.allergy!),
    };
    return runServiceCommand(
      tx,
      { kind: "bill", workingOrderId: billId },
      command.submissionId,
      "bill.move.allergy",
      { billId, to, ...command, zoneConfirmation: undefined },
      () => moveBillOnce(tx, cfg, billId, to, command, attendance, fromDishSplit, reopened),
      cfg.madeHereSink,
    );
  }
  return moveBillOnce(tx, cfg, billId, to, options, attendance, fromDishSplit, reopened);
}

async function moveBillOnce(
  tx: Transaction,
  cfg: OriginConfig,
  billId: string,
  to: MoveTarget,
  options: MoveBillOptions,
  attendance?: OrderAttendance,
  fromDishSplit?: BillFromDishSplit,
  reopened?: ReopenedSource,
): Promise<MoveBillResult> {
  const path =
    reopened === undefined
      ? await guardPathParty(tx, billId, options)
      : { partyId: reopened.partyId, status: "open" };
  if (options.allergy !== undefined && path.partyId !== null)
    throw new AppError("management.request_invalid", { field: "allergy" });
  const destination = await resolveDestination(tx, path.partyId, to, options);

  if (path.status === "abandoned") throw new AppError("tab.not_open", { tabId: billId });
  if (path.status === "settled") throw new AppError("bill.paid", { workingOrderId: billId });
  await refuseReopenedBills(tx, [billId]);
  if (path.partyId === null) await refuseLeftUnpaid(tx, billId);
  const { placement } = options;
  let parked: Awaited<ReturnType<typeof readEditableOrder>>["parents"] = [];
  const choices = new Map<string, ReturnType<typeof offerModifiers>["options"]>();
  if (placement) {
    if (
      path.partyId !== null ||
      destination.kind === "party" ||
      destination.zoneId === null ||
      options.allergy !== undefined
    )
      throw new AppError("management.request_invalid", { field: "placement" });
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
    parked = parents;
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
    const menuItemIds = parents.flatMap(({ menuItemId }) => menuItemId ?? []);
    const { offers } = await VENUE_SERVICE.listZoneOffers(tx, destination.zoneId, {
      menuItemIds,
      withDefault: false,
    });
    if (parents.some((dish) => dish.optionSnapshots.length)) {
      const languages = await readContentLanguages(tx, cfg.locale);
      for (const offer of offers) choices.set(offer.id, offerModifiers(offer, languages).options);
    }
    const offered = new Set(offers.map((offer) => offer.id));
    for (const menuItemId of menuItemIds) {
      if (!offered.has(menuItemId))
        throw new AppError("service_zone.offer_not_allowed", {
          zoneId: destination.zoneId,
          menuItemId,
        });
    }
  }
  const affected = [
    billId,
    ...(destination.kind === "party" ? await readPartyBillIds(tx, [destination.partyId]) : []),
  ];
  await requireRelocatableBillEditors(tx, affected, options.operatorId, options.expectedEdits);
  const expectedEdit = options.expectedEdits.find((e) => e.billId === billId)!;
  const zoneId = destination.kind === "party" ? await partyZone(tx, destination.partyId) : null;
  const open = path.status === "open";
  const activity =
    attendance === undefined
      ? undefined
      : {
          recorder: attendance.recorder,
          at: attendance.clock.now().instant.toISOString(),
        };

  const source = path.partyId === null ? null : await readSourceParty(tx, path.partyId);
  const noteScope = path.partyId === null ? { workingOrderId: billId } : { partyId: path.partyId };
  let firers: ReadonlyMap<string, Firer> = new Map();
  let heldLineIds: string[] = [];
  let waitingLineIds: string[] = [];
  if (source !== null)
    ({ firers, heldLineIds, waitingLineIds } = await leaveParty(
      tx,
      billId,
      destination.kind === "counter" ? "refuse" : "keep",
      { keepWaiting: destination.kind !== "counter" },
    ));
  const before =
    fromDishSplit === undefined ? await readSentWork(tx, billId) : fromDishSplit.kitchenBefore;

  let result: MoveBillResult;
  let held: string[] = [];
  const moveAllergies = async (partyId: string) => {
    if (source !== null)
      await VENUE_SERVICE.moveBillAllergies(tx, source.id, partyId, billId, options.operatorId);
    else
      await VENUE_SERVICE.mergePartyAllergies(
        tx,
        { orderId: billId, newParty: destination.kind === "free" },
        partyId,
        options.operatorId,
      );
  };
  const recordAllergy = async (partyId: string) => {
    if (options.allergy === undefined) return;
    const lines = await tx
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .where(
        and(
          eq(workingOrderLines.workingOrderId, billId),
          isNull(sql`+${workingOrderLines.parentLineId}`),
        ),
      );
    const changes = await applyPartyAllergyPatch(
      tx,
      partyId,
      options.allergy,
      options.operatorId,
      lines.map((line) => ({
        ref: { kind: "working", id: line.id },
        draftLineId: null,
        workingLineId: line.id,
      })),
    );
    await enqueueKitchenAllergyChanges(tx, cfg, changes);
  };
  const draftLines: DraftLineInput[] = [];
  const assignments: { guestId: string; index: number }[] = [];
  const checkPlacement = (lines: unknown, ticks: AllergyLineTick[] = []) => {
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
        requireDishSelection(dish, input, choices.get(input.menuItemId) ?? []);
        remaining -= decimalToThousandths(dish.quantity);
        if (remaining < 0) throw mismatch();
        const guestId = guests.get(dish.id);
        if (guestId) assignments.push({ guestId, index: draftLines.length });
        draftLines.push({
          ...input,
          quantity: dish.quantity,
          noMerge: ticks.length > 0 || input.noMerge,
        });
      }
    }
    if (next !== parked.length || assignments.length !== ticks.length) throw mismatch();
  };
  if (destination.kind === "counter" && placement && destination.zoneId !== null) {
    await refusePaymentInFlight(tx, [billId]);
    const context = await VENUE_SERVICE.resolveZoneContext(tx, destination.zoneId);
    if (context.serviceMode === "table_tab")
      throw new AppError("management.request_invalid", { field: "counter.zoneId" });
    const owner = { orderId: billId };
    const { ticks } = await VENUE_SERVICE.readPartyAllergy(tx, owner);
    checkPlacement(placement.lines, ticks);
    await tx.delete(workingOrderLines).where(eq(workingOrderLines.workingOrderId, billId));
    await adoptZone(tx, cfg, billId, destination.zoneId, {
      takesOrders: true,
      zoneConfirmation: options.zoneConfirmation,
    });
    const round = await priceTabRound(
      tx,
      cfg,
      billId,
      draftLines.map((line, index) =>
        draftPricingLine(
          { ...line, id: parked[index]!.id, source: null, unavailable: false },
          index,
        ),
      ),
      "checked",
      undefined,
      undefined,
      options.zoneConfirmation,
    );
    await insertTabRound(tx, cfg, round, round.rows);
    if (assignments.length) {
      const dishes = round.rows.filter((row) => row.parentLineId === null);
      await VENUE_SERVICE.setAllergyLineTicks(
        tx,
        owner,
        assignments.map(({ guestId, index }) => ({
          guestId,
          workingLineId: dishes[index]!.id,
        })),
      );
    }
    await tx
      .update(workingOrders)
      .set({ revision: movedRevision, unplaced: false })
      .where(eq(workingOrders.id, billId));
    await relocateBillEditor(tx, billId, expectedEdit);
    result = { partyId: null, billId };
  } else if (destination.kind === "counter") {
    if (source === null) throw new AppError("management.request_invalid", { field: "to" });
    if (fromDishSplit === undefined)
      await inheritKitchenNote(tx, cfg, noteScope, { workingOrderId: billId }, "copy");
    await tx
      .update(workingOrders)
      .set({
        partyId: null,
        billNumber: null,
        billName: sql`coalesce(${workingOrders.billName}, ${source.name})`,
        revision: movedRevision,
        ...(open ? { label: await counterLabel(tx, source) } : {}),
      })
      .where(eq(workingOrders.id, billId));
    await VENUE_SERVICE.moveBillAllergies(
      tx,
      source.id,
      {
        counter: async (answer) => {
          if (answer.allergyAnswer !== null)
            await tx.update(workingOrders).set(answer).where(eq(workingOrders.id, billId));
        },
      },
      billId,
      options.operatorId,
    );
    // A bill left unpaid has nobody at the Counter to hand anything to (see `leaveUnpaid`).
    await tx
      .update(workingOrders)
      .set({ collectedAt: nowIso() })
      .where(
        and(
          eq(workingOrders.id, billId),
          isNull(workingOrders.collectedAt),
          exists(
            tx
              .select({ id: unpaidDepartures.id })
              .from(unpaidDepartures)
              .where(eq(unpaidDepartures.workingOrderId, billId)),
          ),
        ),
      );
    // Payment still needs the table's service mode to send dishes waiting on a printed bill.
    if (destination.zoneId !== null && (open || (await unsentDishLines(tx, billId)).length === 0))
      await adoptZone(tx, cfg, billId, destination.zoneId, {
        takesOrders: open,
        zoneConfirmation: options.zoneConfirmation,
      });
    await relocateBillEditor(tx, billId, expectedEdit);
    result = { partyId: null, billId };
  } else if (destination.kind === "free") {
    const { partyId } = await openParty(tx, {
      guestCount: placement?.guestCount ?? null,
      operatorId: options.operatorId,
      tableId: destination.tableId,
    });
    await seatMergeMembers(tx, partyId, destination.tableId);
    if (fromDishSplit === undefined)
      await inheritKitchenNote(tx, cfg, noteScope, { partyId }, "copy");
    await moveAllergies(partyId);
    if (placement) {
      const { ticks } = await VENUE_SERVICE.readPartyAllergy(tx, partyId);
      checkPlacement(placement.lines, ticks);
      // Adopting the table zone fires unsent bill lines. Only the draft should hold these dishes.
      await tx.delete(workingOrderLines).where(eq(workingOrderLines.workingOrderId, billId));
    }
    await takeIntoParty(tx, cfg, billId, partyId, destination.zoneId, {
      beforeSend: () => recordAllergy(partyId),
      zoneConfirmation: options.zoneConfirmation,
    });
    await VENUE_SERVICE.allocateBillNumber(tx, billId, partyId);
    await moveBillDraftsToParty(tx, billId, partyId, expectedEdit);
    if (placement) {
      const saved = await saveDraft(
        tx,
        partyId,
        options.operatorId,
        {
          billId,
          draftId: null,
          revision: 0,
          lines: draftLines,
          expectedEdit: await readBillEditState(tx, billId),
        },
        attendance?.recorder,
      );
      if (assignments.length)
        await VENUE_SERVICE.setAllergyLineTicks(
          tx,
          partyId,
          assignments.map(({ guestId, index }) => ({
            guestId,
            draftLineId: saved.draft!.lines[index]!.id,
          })),
        );
    }
    ({ held } = await groupArrivingDishes(
      tx,
      cfg,
      partyId,
      billId,
      options.operatorId,
      firers,
      activity,
    ));
    if (source !== null) {
      await copyWaitingGroups(tx, source.id, partyId, waitingLineIds, options.operatorId, activity);
      await copyHeldGroups(tx, source.id, partyId, heldLineIds, options.operatorId, activity);
    }
    result = { partyId, billId };
  } else {
    const partyId = destination.partyId;
    if (fromDishSplit === undefined)
      await inheritKitchenNote(tx, cfg, noteScope, { partyId }, "combine", [billId]);
    await moveAllergies(partyId);
    await takeIntoParty(tx, cfg, billId, partyId, zoneId, {
      beforeSend: () => recordAllergy(partyId),
      zoneConfirmation: options.zoneConfirmation,
    });
    ({ held } = await groupArrivingDishes(
      tx,
      cfg,
      partyId,
      billId,
      options.operatorId,
      firers,
      activity,
    ));
    if (source !== null) {
      await copyWaitingGroups(tx, source.id, partyId, waitingLineIds, options.operatorId, activity);
      await copyHeldGroups(tx, source.id, partyId, heldLineIds, options.operatorId, activity);
    }
    await VENUE_SERVICE.allocateBillNumber(tx, billId, partyId);
    await moveBillDraftsToParty(tx, billId, partyId, expectedEdit);
    result = { partyId, billId };
  }

  await refreshSharedWarnings(
    tx,
    cfg,
    result.partyId === null ? { orderId: billId } : { partyId: result.partyId },
  );
  if (result.partyId !== null && expectedEdit.draftId !== null)
    await keepDraftPlaces(tx, expectedEdit.draftId, result.partyId);
  if (source !== null) await ensureFamilyBill(tx, cfg, source.id);
  await VENUE_SERVICE.withdrawPendingDepartmentTransfers(tx, [billId]);

  await printHoldTickets(tx, cfg, held);
  await enqueueMovedSlips(tx, cfg, before, result.billId);
  return result;
}

/**
 * Move a paid bill not yet handed over from `from`, the party being finished, to the counter. The
 * bill keeps its label, revision and zone. Only stations with food still to come are told.
 */
export async function moveSettledBillToCounter(
  tx: Transaction,
  cfg: OriginConfig,
  billId: string,
  from: { partyId: string },
  expectedEdit: BillEditExpected,
  operatorId: string,
): Promise<void> {
  const [bill] = await tx
    .select({
      status: workingOrders.status,
      collectedAt: workingOrders.collectedAt,
      partyId: workingOrders.partyId,
    })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  if (bill?.status !== "settled" || bill.collectedAt !== null || bill.partyId === null)
    throw new AppError("management.request_invalid", { field: "billId" });
  const before = await workStillToCome(tx, await readSentWork(tx, billId));
  await inheritKitchenNote(tx, cfg, from, { workingOrderId: billId }, "copy");
  await leaveParty(tx, billId, "refuse");
  const source = await readSourceParty(tx, from.partyId);
  await VENUE_SERVICE.moveBillAllergies(
    tx,
    from.partyId,
    {
      counter: async (answer) => {
        await tx
          .update(workingOrders)
          .set({
            ...answer,
            partyId: null,
            billNumber: null,
            billName: sql`coalesce(${workingOrders.billName}, ${source.name})`,
          })
          .where(eq(workingOrders.id, billId));
      },
    },
    billId,
    operatorId,
  );
  await relocateBillEditor(tx, billId, expectedEdit);
  await VENUE_SERVICE.withdrawPendingDepartmentTransfers(tx, [billId]);
  await refreshSharedWarnings(tx, cfg, { orderId: billId });
  await enqueueMovedSlips(tx, cfg, before, billId);
}

/** `sent` narrowed to the items whose line has more fired than served; null when none is left. */
async function workStillToCome(tx: Transaction, sent: SentWork | null): Promise<SentWork | null> {
  if (sent === null) return null;
  const rows = await tx
    .select({ id: ticketItems.id })
    .from(ticketItems)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .where(
      and(
        inArray(ticketItems.id, [...sent.ticketItemIds]),
        gt(firedQuantity, workingOrderLines.servedQuantity),
      ),
    );
  if (rows.length === 0) return null;
  const live = new Set(rows.map((row) => row.id));
  return {
    places: sent.places,
    ticketItemIds: live,
    heldItemIds: new Set([...sent.heldItemIds].filter((id) => live.has(id))),
  };
}

/**
 * The destination, with the party the till read at the target table checked first, by identity and
 * revision, and that revision moved on ({@link readTargetTable}); then the table's own state.
 */
async function resolveDestination(
  tx: Transaction,
  source: string | null,
  to: MoveTarget,
  options: MoveBillOptions,
): Promise<Destination> {
  if ("counter" in to) return { kind: "counter", zoneId: to.counter.zoneId };
  const { tableId } = to;
  const table = await readTargetTable(tx, tableId, source, options);
  if (table.holding !== null && table.holding === source) {
    throw new AppError("table.already_in_party", { tableId });
  }
  if (table.holding !== null) return { kind: "party", partyId: table.holding };
  await refuseUnseatable(tx, table);
  return { kind: "free", tableId, zoneId: table.zoneId };
}

/** A table an action names, as {@link readTargetTable} answers it. */
export interface TargetTable {
  /** The party holding the table now, or null. */
  holding: string | null;
  zoneId: string;
}

/**
 * A revision alone can match a replacement party. Check the holder's identity as well, then advance
 * its revision in the action's transaction. Read-only previews use inspectTargetTable instead.
 */
export async function readTargetTable(
  tx: Transaction,
  tableId: string,
  source: string | null,
  read: OtherPartyRead,
): Promise<TargetTable> {
  const table = await inspectTargetTable(tx, tableId, source, read);
  if (table.holding !== null && table.holding !== source)
    await checkAndBumpParty(tx, table.holding, read.expectedOtherPartyRevision!, "open");
  return table;
}

async function inspectTargetTable(
  tx: Transaction,
  tableId: string,
  source: string | null,
  read: OtherPartyRead,
): Promise<TargetTable> {
  const { otherPartyId, expectedOtherPartyRevision } = read;
  if (typeof otherPartyId !== "string" && expectedOtherPartyRevision !== undefined) {
    throw new AppError("management.request_invalid", { field: "otherPartyId" });
  }
  const holding = await holderOf(tx, tableId);
  if (otherPartyId === null && holding !== null && holding !== source) {
    await refuseMovedParty(tx, holding);
  }
  if (typeof otherPartyId === "string" && otherPartyId !== holding) {
    await refuseMovedParty(tx, otherPartyId);
  }
  if (holding !== null && holding !== source) {
    if (expectedOtherPartyRevision === undefined) {
      throw new AppError("management.request_invalid", { field: "expectedOtherPartyRevision" });
    }
    const [party] = await tx
      .select({ state: parties.state, revision: parties.revision })
      .from(parties)
      .where(eq(parties.id, holding));
    if (party?.state !== "open") throw new AppError("party.not_open", { partyId: holding });
    if (party.revision !== expectedOtherPartyRevision)
      throw new AppError("party.out_of_date", { partyId: holding, revision: party.revision });
  }
  const [table] = await tx
    .select({
      inService: tableInService(diningTables.id).mapWith(Boolean),
      zoneId: diningTables.zoneId,
      needsClearingSince: diningTables.needsClearingSince,
      needsMoving: needsMoving(diningTables.id).mapWith(Boolean),
    })
    .from(diningTables)
    .where(eq(diningTables.id, tableId));
  if (table === undefined) throw new AppError("table.not_found", { tableId });
  if (!table.inService) throw new AppError("table.inactive", { tableId });
  if (table.needsClearingSince !== null) throw new AppError("table.needs_clearing", { tableId });
  if (table.needsMoving) throw new AppError("table.needs_moving", { tableId });
  return { holding, zoneId: table.zoneId };
}

/** A table no party holds, refused as seating refuses one in a zone that seats no one. */
export async function refuseUnseatable(tx: Transaction, table: TargetTable): Promise<void> {
  const context = await VENUE_SERVICE.resolveZoneContext(tx, table.zoneId);
  if (context.serviceMode !== "table_tab") {
    throw new AppError("service_zone.mode_incompatible", {
      zoneId: table.zoneId,
      expected: "table_tab",
      actual: context.serviceMode,
    });
  }
}

interface SourceParty {
  id: string;
  name: string | null;
  tableNames: string[] | null;
}

async function readSourceParty(tx: Transaction, partyId: string): Promise<SourceParty> {
  const [party] = await tx
    .select({ id: parties.id, name: parties.name, tableNames: parties.tableNames })
    .from(parties)
    .where(eq(parties.id, partyId));
  return party!;
}

/** What a bill taken from the party to the counter is labelled: the party's display name, from the
 * tables it held when it closed once it holds none. */
async function counterLabel(tx: Transaction, party: SourceParty): Promise<string> {
  const held = (await partyTableLabels(tx, [party.id])).get(party.id)!;
  return partyDisplayName(party.name, held.length > 0 ? held : (party.tableNames ?? []));
}

/**
 * One more write on an open or presented bill, without `bumpRevision`'s refusal of money in flight:
 * a card at the reader completes on the bill wherever it now is.
 */
const movedRevision = sql`${workingOrders.revision} + 1`;

/**
 * The bill joins the party: no longer delivered to a table, its revision moved on, and, while it is
 * open or presented, its service context taking `zoneId`, so a till limited to that zone may take
 * its payment.
 */
export async function takeIntoParty(
  tx: Transaction,
  cfg: TradingContext,
  billId: string,
  partyId: string,
  zoneId: string | null,
  options: {
    beforeSend?: () => Promise<void>;
    zoneConfirmation?: ClosedZoneConfirmation;
    checkedZoneId?: string;
  } = {},
): Promise<void> {
  const [bill] = await tx
    .update(workingOrders)
    .set({
      partyId,
      unplaced: sql`case when ${workingOrders.status} = 'open' then 0 else ${workingOrders.unplaced} end`,
      billNumber: sql`case when ${workingOrders.partyId} is ${partyId} then ${workingOrders.billNumber} else null end`,
      deliveryTableId: null,
      revision: movedRevision,
    })
    .where(eq(workingOrders.id, billId))
    .returning({ status: workingOrders.status });
  await VENUE_SERVICE.withdrawPendingDepartmentTransfers(tx, [billId]);
  await options.beforeSend?.();
  if (zoneId !== null && (bill!.status === "open" || bill!.status === "placed")) {
    await adoptZone(tx, cfg, billId, zoneId, {
      takesOrders: bill!.status === "open" && options.checkedZoneId !== zoneId,
      zoneConfirmation: options.zoneConfirmation,
    });
  }
}

/**
 * Take the bill's dishes out of their party's groups. A dish of a held group
 * is refused `group.held_leaves_party` under `held: "refuse"`; under `"keep"` it stays in
 * its group and its id is returned in `heldLineIds`, for the caller to give it a copy of the group
 * at the party it joins ({@link copyHeldGroups}).
 * Sent dishes leave their groups, keeping their ticket and served state, except, under
 * `keepWaiting`, those waiting for the pass in a group where one of this bill's dishes, or an extra
 * of one, waits at a station with the group's HOLD paper ({@link waitingDishesOnHoldPaper}), which
 * stay and are returned in `waitingLineIds` for {@link copyWaitingGroups}. `firers` maps each dish
 * that was in a fired group, by line id, to the person or kitchen display that fired it.
 */
export async function leaveParty(
  tx: Transaction,
  billId: string,
  held: "refuse" | "keep",
  { keepWaiting = false }: { keepWaiting?: boolean } = {},
): Promise<{
  firers: ReadonlyMap<string, Firer>;
  heldLineIds: string[];
  waitingLineIds: string[];
}> {
  const lines = await tx
    .select({
      id: workingOrderLines.id,
      groupId: workingOrderLines.groupId,
      groupState: orderGroups.state,
      firedBy: orderGroups.firedBy,
      firedByDeviceId: orderGroups.firedByDeviceId,
    })
    .from(workingOrderLines)
    .leftJoin(orderGroups, eq(orderGroups.id, workingOrderLines.groupId))
    .where(
      and(
        eq(workingOrderLines.workingOrderId, billId),
        isNull(sql`+${workingOrderLines.parentLineId}`),
      ),
    );
  const staysHeld = (line: (typeof lines)[number]) => held === "keep" && line.groupState === "held";
  const waiting = new Set(
    keepWaiting
      ? await waitingDishesOnHoldPaper(
          tx,
          lines.flatMap((line) =>
            line.groupState === "fired" ? [{ id: line.id, groupId: line.groupId! }] : [],
          ),
        )
      : [],
  );
  if (held === "refuse")
    await refuseHeldLeavingParty(
      tx,
      billId,
      lines.map((line) => line.id),
    );
  await clearGroups(
    tx,
    lines
      .filter((line) => line.groupId !== null && !staysHeld(line) && !waiting.has(line.id))
      .map((line) => line.id),
  );
  const firers = new Map<string, Firer>();
  for (const line of lines) {
    if (line.firedBy !== null) firers.set(line.id, { personId: line.firedBy });
    else if (line.firedByDeviceId !== null) firers.set(line.id, { deviceId: line.firedByDeviceId });
  }
  return {
    firers,
    heldLineIds: lines.filter(staysHeld).map((line) => line.id),
    waitingLineIds: [...waiting],
  };
}

/**
 * The bill takes `zoneId`'s service context. A bill entering table service from another mode
 * has its unsent dishes sent now, as a round is: table service sends a dish when it is ordered, and
 * none when the bill is paid. Only a bill that `takesOrders` is refused a
 * zone closed to new orders: a presented bill takes no new order.
 */
async function adoptZone(
  tx: Transaction,
  cfg: TradingContext,
  billId: string,
  zoneId: string,
  options: { takesOrders: boolean; zoneConfirmation?: ClosedZoneConfirmation },
): Promise<void> {
  const previous = await VENUE_SERVICE.findOrderContext(tx, billId);
  const target = await VENUE_SERVICE.resolveZoneContext(tx, zoneId);
  if (
    previous?.tablePayFirst === true &&
    target.tablePayFirst !== true &&
    (await unsentDishLines(tx, billId, "ungrouped")).length > 0
  ) {
    throw new AppError("bill.pay_or_remove_before_move", {});
  }
  if (options.takesOrders && previous?.zoneId !== zoneId)
    await VENUE_SERVICE.assertZoneTakesNewOrders(tx, zoneId, new Date(), options.zoneConfirmation);
  if (previous === null) {
    await VENUE_SERVICE.recordOrderContext(tx, billId, zoneId);
  } else {
    await VENUE_SERVICE.retargetOrderContext(tx, billId, zoneId);
  }
  // Within table service a later course's dishes wait for their course. `fireLines` judges the
  // earliest course from this bill's ticket items and the lines it is given, and a no-preparation
  // dish leaves no ticket item, so it would send one waiting for a later course.
  if (previous?.serviceMode === "table_tab" || target.serviceMode !== "table_tab") return;
  const unsent = await unsentDishLines(tx, billId);
  if (target.tablePayFirst === true && unsent.length > 0)
    throw new AppError("bill.pay_before_send", {});
  await assertSendable(
    tx,
    unsent.map((line) => line.id),
  );
  const routing = routingOnce(tx, new Date());
  await lateUnsentDishes(tx, billId, unsent, "mark", routing);
  await fireLines(tx, cfg, billId, unsent, { routing });
}

export async function moveWouldSend(
  tx: Transaction,
  billId: string,
  toZoneId: string,
  previousMode?: string,
): Promise<boolean> {
  const sourceMode =
    previousMode ?? (await VENUE_SERVICE.findOrderContext(tx, billId))?.serviceMode ?? "prepay";
  const target = await VENUE_SERVICE.resolveZoneContext(tx, toZoneId);
  return (
    sourceMode !== "table_tab" &&
    target.serviceMode === "table_tab" &&
    target.tablePayFirst !== true
  );
}

export async function moveSplitBill(
  tx: Transaction,
  cfg: OriginConfig,
  billId: string,
  tableId: string,
  partyId: string,
  destination: OtherPartyRead &
    Pick<MoveBillOptions, "operatorId" | "expectedEdits" | "zoneConfirmation">,
  attendance: OrderAttendance | undefined,
  kitchenBefore: SentWork | null,
) {
  const movedEdit = await readBillEditState(tx, billId);
  const expectedEdits = [...destination.expectedEdits, movedEdit].sort((a, b) =>
    a.billId < b.billId ? -1 : 1,
  );
  const moved = await moveBill(
    tx,
    cfg,
    billId,
    { tableId },
    {
      ...destination,
      partyId,
      expectedPartyRevision: await partyRevision(tx, partyId),
      expectedEdits,
    },
    attendance,
    { kitchenBefore },
  );
  await refuseTakenOff(tx, [tableId]);
  return moved.partyId!;
}
