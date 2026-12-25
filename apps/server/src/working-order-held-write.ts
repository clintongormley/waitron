import "./errors.js";
import { mainMenuOffers } from "@waitron/venue-service";
import { refuseDishOnEarlierReceipt, refuseReopenedBills } from "./reopened-party-guard.js";
import { deleteDiscountsHeldOn } from "@waitron/adjustments";
import { giveAmountSharesBack } from "./bill-discounts-moves.js";
import { withIssuanceTransaction } from "@waitron/core";
import {
  type Database,
  nowIso,
  withTransaction,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import type { ClosedZoneConfirmation } from "@waitron/module";
import {
  AppError,
  addDecimal,
  compareDecimal,
  decimal,
  normalisePartyName,
  subtractDecimal,
} from "@waitron/shared";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { type OrderEditAuthority, requireOrderBillEditor } from "./bill-editing.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { refuseBillHoldingMoney } from "./bill-payment-rows.js";
import { invalid } from "./bill-allocation.js";
import { assertBillHasNoUnsent } from "./bill-unsent.js";
import {
  type CustomOrderLine,
  assertStoredCustomShape,
  isCustomLine,
  isStoredCustomLine,
} from "./custom-item.js";
import type { LateSendConfirmation } from "./late-send.js";
import { VENUE_SERVICE } from "./modules.js";
import { requireOrderDining } from "./order-dining.js";
import { ensureFamilyBill, bumpPartyRevision } from "./parties.js";
import type { TillSaleResult } from "./till-sale.js";
import { type TradingAdmission, requireEconomicWrite } from "./trading-admission.js";
import type { TradingContext, OriginConfig } from "./trading-context.js";
import {
  type OrderAttendance,
  captureOrderEdit,
  type WorkingOrderDeps,
} from "./working-order-context.js";
import {
  requireEditableOrder,
  staffOpenOrder,
  type UpdateHeldOrderRequest,
  type IssueOnSave,
  readEditableOrder,
  type EditableParent,
  type LineIntent,
  type RequestedLine,
  type OrderLinePatch,
  refusePaymentInFlight,
} from "./working-order-edit-state.js";
import type { ChangedDishSettlement } from "./bill-discounts-rewrite.js";
import { routingOnce } from "./working-order-kitchen-fire.js";
import type { LineEditPlan, VariantSwap } from "./working-order-line-edit-plan.js";
import { applyLineEdits } from "./working-order-line-edits.js";
import { screenNote } from "./screen-note.js";
import { countEdit, rowPortions, rowRise } from "./working-order-removal.js";
import { refuseCancelledBill } from "./cancelled-bill.js";

export async function setWorkingOrderLabel(
  db: Database,
  orderId: string,
  request: OrderEditAuthority & { label: string; revision: number },
  attendance?: OrderAttendance & { personId: string },
): Promise<number> {
  return withTransaction(db, async (tx) => {
    const { label, partyId, billName } = await requireEditableOrder(tx, orderId, request.revision);
    await requireOrderBillEditor(tx, orderId, request);
    const typedName = partyId === null ? normalisePartyName(request.label) : undefined;
    const changed = label !== request.label || (typedName !== undefined && typedName !== billName);
    if (changed) {
      await tx
        .update(workingOrders)
        .set({
          label: request.label,
          ...(typedName === undefined ? {} : { billName: typedName }),
        })
        .where(eq(workingOrders.id, orderId));
    }
    const revision = await countEdit(tx, orderId, request.revision, changed, true);
    if (changed)
      await captureOrderEdit(tx, attendance, orderId, attendance?.personId, revision, "label");
    return revision;
  });
}
/**
 * Save an edited copy of an OPEN order, from any node of the venue, by the rules
 * {@link applyLineEdits} states. A line of the basket naming a stored line by id, through the same
 * offer and variant, edits it; any other line is new; a stored dish line no basket line edits is
 * removed. A dish that is served, started or fired, or was sent with no kitchen record, is refused
 * rather than replaced, left out or lowered. An absent label clears it: the whole request is the
 * new state. A save given `issue` may issue the bill's invoice, so it must name who saves.
 */
export async function updateHeldOrder(
  deps: WorkingOrderDeps & { admission: TradingAdmission },
  cfg: TradingContext,
  id: string,
  req: UpdateHeldOrderRequest,
  issue?: undefined,
  attendance?: OrderAttendance,
): Promise<number>;

export async function updateHeldOrder(
  deps: WorkingOrderDeps & { admission: TradingAdmission },
  cfg: TradingContext,
  id: string,
  req: UpdateHeldOrderRequest & { operatorId: string },
  issue: IssueOnSave,
  attendance?: OrderAttendance,
): Promise<{ revision: number; invoice?: TillSaleResult }>;

export async function updateHeldOrder(
  deps: WorkingOrderDeps & { admission: TradingAdmission },
  cfg: TradingContext,
  id: string,
  req: UpdateHeldOrderRequest,
  issue?: IssueOnSave,
  attendance?: OrderAttendance,
): Promise<number | { revision: number; invoice?: TillSaleResult }> {
  return withIssuanceTransaction(deps.db, async (tx) => {
    await requireEconomicWrite(tx, cfg, deps.admission);
    const { revision, changed, at } = await saveHeldOrderIn(tx, cfg, id, req, attendance);
    if (changed && req.operatorId) {
      await tx
        .update(workingOrders)
        .set({ parkedBy: req.operatorId, parkedAt: nowIso() })
        .where(
          and(
            eq(workingOrders.id, id),
            isNull(workingOrders.partyId),
            isNotNull(workingOrders.parkedAt),
          ),
        );
    }
    const invoice =
      issue === undefined
        ? null
        : await issueIfFullyPaid(
            tx,
            issue.fiscal,
            issue.saleCfg,
            id,
            req.operatorId,
            issue.automatic
              ? {
                  beforeClosing: async () => {
                    throw new AppError("working_order.automatic_settlement", {});
                  },
                }
              : undefined,
          );
    if (changed) await captureOrderEdit(tx, attendance, id, req.operatorId, revision, "save", at);
    return issue === undefined ? revision : { revision, ...(invoice === null ? {} : { invoice }) };
  });
}

export async function saveHeldOrderIn(
  tx: Transaction,
  cfg: TradingContext,
  id: string,
  req: UpdateHeldOrderRequest,
  attendance?: OrderAttendance,
) {
  const { label, partyId } = await requireEditableOrder(tx, id, req.revision);
  await refuseCancelledBill(tx, id);
  await requireOrderDining(tx, id, req.dining);
  await requireOrderBillEditor(tx, id, {
    operatorId: req.operatorId,
    expectedEdit: req.expectedEdit,
  });
  const order = await readEditableOrder(tx, id);
  if (req.lines.length === 0) throw new AppError("sale.empty_basket", {});
  if (req.allergy !== undefined && partyId !== null) throw invalid("allergy");
  const plan = await matchBasketLines(tx, id, order.parents, req);
  if (plan.addsDish) await refuseDishOnEarlierReceipt(tx, id);
  const { changed, chargesUnchanged, at } = await applyLineEdits(
    tx,
    cfg,
    id,
    order,
    plan,
    req.operatorId,
    attendance,
    req.lateSend,
    req.zoneConfirmation,
  );
  const relabelled = (req.label ?? null) !== label;
  if (relabelled) {
    await tx
      .update(workingOrders)
      .set({
        label: req.label ?? null,
        ...(partyId === null ? { billName: normalisePartyName(req.label) } : {}),
      })
      .where(eq(workingOrders.id, id));
  }
  const edited = changed || relabelled || req.allergy !== undefined;
  const revision = await countEdit(tx, id, req.revision, edited, !changed || chargesUnchanged);
  return { revision, changed: edited, at };
}

async function heldOfferResolver(
  tx: Transaction,
  orderId: string,
  lines: UpdateHeldOrderRequest["lines"],
) {
  const context = await VENUE_SERVICE.findOrderContext(tx, orderId);
  if (!context) return;
  const at = new Date();
  const service = await routingOnce(tx, at).departmentService(context);
  const { offers } = await VENUE_SERVICE.listZoneOffers(tx, context.zoneId, {
    menuItemIds: lines.flatMap((line) => ("menuItemId" in line ? [line.menuItemId] : [])),
    includeProductMatches: true,
    withDefault: false,
    at,
  });
  const byId = new Map(offers.map((offer) => [offer.id, offer]));
  const resolve = mainMenuOffers(offers);
  return (id: string, variant: string | null) => {
    const offer = byId.get(id);
    if (!offer) return;
    const ended = service.endedMenus.find((menu) => menu.menuId === offer.menuId);
    if (!ended && !service.orderableMenuIds.includes(offer.menuId)) return;
    return resolve(ended?.sourceMenuIds[0] ?? service.customerMenuId, offer, variant).id;
  };
}

export async function matchBasketLines(
  tx: Transaction,
  orderId: string,
  parents: EditableParent[],
  req: UpdateHeldOrderRequest,
  counter = false,
): Promise<LineEditPlan & { addsDish: boolean }> {
  let resolve: Awaited<ReturnType<typeof heldOfferResolver>>;
  const byId = new Map(parents.map((parent) => [parent.id, parent]));
  const claimed = new Set<string>();
  const edits: { parent: EditableParent; intent: LineIntent }[] = [];
  const fresh: (RequestedLine | CustomOrderLine)[] = [];
  const swaps: VariantSwap[] = [];
  const swapped = new Set<string>();
  const freshIndexes: number[] = [];
  const named = new Set<string>();
  let raised = false;
  const claim = (parent: EditableParent, quantity: string) => {
    claimed.add(parent.id);
    raised ||= compareDecimal(decimal(quantity), parent.quantity) > 0;
  };
  for (const [lineIndex, line] of req.lines.entries()) {
    if (counter && "workingOrderLineId" in line) {
      const id = line.workingOrderLineId;
      if (!id || !byId.has(id) || named.has(id)) throw invalid("lines");
      named.add(id);
    }
    if (isStoredCustomLine(line)) {
      // Matched by id alone, and only to a stored custom line: its name, price and rate stay.
      assertStoredCustomShape(line);
      const parent = byId.get(line.workingOrderLineId);
      if (parent === undefined || !parent.custom || claimed.has(parent.id)) throw invalid("lines");
      claim(parent, line.quantity);
      edits.push({
        parent,
        intent: {
          quantity: line.quantity,
          note: screenNote(line.note),
          options: null,
          extras: null,
          makeAt: line.makeAt,
        },
      });
      continue;
    }
    if (isCustomLine(line)) {
      // This shape is always a new line: naming a stored line beside it would re-price that line
      // from the request.
      if (Object.hasOwn(line, "workingOrderLineId")) throw invalid("lines");
      freshIndexes.push(lineIndex);
      fresh.push(line);
      continue;
    }
    const parent =
      line.workingOrderLineId === undefined ? undefined : byId.get(line.workingOrderLineId);
    if (parent?.custom === true) throw invalid("lines");
    if (parent === undefined || claimed.has(parent.id) || parent.productId === null) {
      freshIndexes.push(lineIndex);
      fresh.push(line);
      continue;
    }
    claim(parent, line.quantity);
    // An offer line sells the variant it names, else the offer's own product. A line naming a
    // product or carrying a settled answer goes to the new-line path, which refuses it.
    // An unversioned retry can still name the staff entry after the box saved the main entry.
    let sameOffer = parent.menuItemId === line.menuItemId;
    if (!sameOffer && parent.menuItemId && line.menuVersionId === undefined) {
      resolve ??= await heldOfferResolver(tx, orderId, req.lines);
      sameOffer = resolve?.(line.menuItemId, line.variantId ?? null) === parent.menuItemId;
    }
    const sameItem =
      sameOffer &&
      !Object.hasOwn(line, "productId") &&
      !Object.hasOwn(line, "frozenOptions") &&
      !Object.hasOwn(line, "frozenExtras") &&
      (line.variantId ?? parent.parentProductId ?? parent.productId) === parent.productId;
    if (!sameItem) {
      claimed.delete(parent.id);
      // Only the first line naming a stored dish at another variant replaces it.
      if (parent.menuItemId === line.menuItemId && !swapped.has(parent.id)) {
        swapped.add(parent.id);
        swaps.push({ fromId: parent.id, freshIndex: fresh.length });
        // As a raise in place would, units added to an adjusted dish go on a line of their own.
        if (parent.adjusted && compareDecimal(decimal(line.quantity), parent.quantity) > 0) {
          const { workingOrderLineId, ...added } = line;
          void workingOrderLineId;
          freshIndexes.push(lineIndex, lineIndex);
          fresh.push({ ...line, quantity: parent.quantity });
          fresh.push({
            ...added,
            quantity: subtractDecimal(decimal(line.quantity), parent.quantity),
          });
          continue;
        }
      }
      freshIndexes.push(lineIndex);
      fresh.push(line);
      continue;
    }
    edits.push({
      parent,
      intent: {
        quantity: line.quantity,
        note: screenNote(line.note),
        options: { set: line.options ?? [] },
        extras: { set: line.extras ?? [] },
        makeAt: line.makeAt,
      },
    });
  }
  // A stored line another basket line then claimed is not removed, so not swapped.
  const swapsMade = swaps.filter(({ fromId }) => !claimed.has(fromId));
  const swapIndexes = new Set(swapsMade.map(({ freshIndex }) => freshIndexes[freshIndex]));
  return {
    edits,
    removed: parents.filter((parent) => !claimed.has(parent.id)),
    fresh,
    addsDish: raised || freshIndexes.some((lineIndex) => !swapIndexes.has(lineIndex)),
    allergy:
      req.allergy === undefined
        ? undefined
        : {
            patch: req.allergy,
            openingRetry:
              !counter &&
              req.revision === 0 &&
              req.lines.every((line) => !("workingOrderLineId" in line)) &&
              parents.every((parent) => parent.sentAt === null),
            freshIndexes,
          },
    swaps: swapsMade,
    changedDishes: { answers: req.changedDishDiscounts, approverId: req.discountApproverId },
    refuseSentDrop: counter ? undefined : true,
    keepRecordedAnswers: true,
    customItemConfirmation: req.customItemConfirmation,
  };
}

/**
 * Edit ONE dish line of an OPEN order made from the copy at `revision`, by the rules
 * {@link applyLineEdits} states; an absent optional field of `patch` keeps the line's own.
 * The same change goes to every dish of the observed Sent row, and a raised total
 * is added to the line itself. A line number the order does not hold is `tab.line_not_found`, and
 * an extras line, which follows its dish, `management.request_invalid`. With `kitchenAgreed`, a
 * bill holding money is refused `bill.payments_received` before the line is read. Answers the
 * order's revision after the edit.
 */
export async function updateOrderLine(
  tx: Transaction,
  cfg: TradingContext,
  orderId: string,
  lineNo: number,
  patch: OrderLinePatch,
  revision: number,
  authority: OrderEditAuthority & { admission: TradingAdmission },
  attendance?: OrderAttendance,
  /** The request's confirmation of extras it adds to a dish whose period ended earlier today. */
  lateSend?: LateSendConfirmation,
  zoneConfirmation?: ClosedZoneConfirmation,
  changedDishes?: ChangedDishSettlement,
  /** The kitchen agreed to change the dish it has started; see `LineEditPlan.kitchenAgreed`. */
  kitchenAgreed = false,
): Promise<number> {
  // Admission follows the writing node.
  await requireEconomicWrite(tx, { nodeId: cfg.nodeId }, authority.admission);
  await requireEditableOrder(tx, orderId, revision);
  await requireOrderBillEditor(tx, orderId, authority);
  // So an agreed change of a started dish can never issue an invoice.
  if (kitchenAgreed) await refuseBillHoldingMoney(tx, [orderId]);
  const operatorId = authority.operatorId;
  const order = await readEditableOrder(tx, orderId);
  const line = order.lines.find((candidate) => candidate.lineNo === lineNo);
  if (line === undefined) {
    throw new AppError("tab.line_not_found", { tabId: orderId, lineNo });
  }
  const parent = order.parents.find((candidate) => candidate.id === line.id);
  if (parent === undefined) {
    throw new AppError("management.request_invalid", { field: "lineNo" });
  }
  const portions = rowPortions(order, parent, patch.portionLineNos);
  const row = [parent, ...portions];
  const rise = patch.quantity === undefined ? null : rowRise(patch.quantity, row);
  if (rise !== null && compareDecimal(rise, decimal("0")) > 0)
    await refuseDishOnEarlierReceipt(tx, orderId);
  const { changed, chargesUnchanged, at } = await applyLineEdits(
    tx,
    cfg,
    orderId,
    order,
    {
      edits: row.map((dish, index) => ({
        parent: dish,
        intent: {
          quantity: index > 0 || rise === null ? dish.quantity : addDecimal(dish.quantity, rise),
          note: Object.hasOwn(patch, "note") ? screenNote(patch.note) : dish.note,
          options: patch.options === undefined ? null : { set: patch.options },
          extras: patch.extras === undefined ? null : { set: patch.extras },
          makeAt: patch.makeAt,
        },
      })),
      removed: [],
      fresh: [],
      changedDishes,
      ...(kitchenAgreed ? { kitchenAgreed: true as const } : {}),
    },
    operatorId,
    attendance,
    lateSend,
    zoneConfirmation,
  );
  const saved = await countEdit(tx, orderId, revision, changed, chargesUnchanged);
  if (changed) await captureOrderEdit(tx, attendance, orderId, operatorId, saved, "line", at);
  return saved;
}
/** Abandon an open held order anywhere in the venue. An unknown id reads as `working_order.not_open`. */
export async function abandonHeldOrder(
  deps: WorkingOrderDeps,
  cfg: OriginConfig,
  id: string,
  authority: OrderEditAuthority,
  attendance?: OrderAttendance & { personId: string },
): Promise<void> {
  return withTransaction(deps.db, async (tx) => {
    const [locked] = await tx
      .select({
        revision: workingOrders.revision,
        partyId: workingOrders.partyId,
      })
      .from(workingOrders)
      .where(and(eq(workingOrders.id, id), staffOpenOrder(tx)));
    if (locked === undefined) {
      throw new AppError("working_order.not_open", { workingOrderId: id });
    }
    await refuseReopenedBills(tx, [id]);
    await requireOrderBillEditor(tx, id, authority);
    await refusePaymentInFlight(tx, [id]);
    await refuseBillHoldingMoney(tx, [id]);
    await assertBillHasNoUnsent(tx, id);
    const lines = await readEditableOrder(tx, id);
    if (
      lines.lines.some(
        (line) =>
          line.ticket !== null ||
          (line.sentAt !== null && (locked.partyId !== null || line.setMenuRole !== "set_menu")),
      )
    )
      throw new AppError("ticket.already_fired", { workingOrderId: id });
    await giveAmountSharesBack(tx, id);
    await deleteDiscountsHeldOn(tx, id);
    await tx.update(workingOrders).set({ status: "abandoned" }).where(eq(workingOrders.id, id));
    if (locked.partyId !== null && (await ensureFamilyBill(tx, cfg, locked.partyId))) {
      await bumpPartyRevision(tx, locked.partyId);
    }
    await VENUE_SERVICE.withdrawPendingDepartmentTransfers(tx, [id]);
    await captureOrderEdit(tx, attendance, id, attendance?.personId, locked.revision, "discard");
  });
}
