import { staffBill } from "./sale-originals.js";
import { approvedCheckout } from "./guest-approved-checkout.js";
import { guestControlsPayment } from "./guest-reservations.js";
import type { AllergyPatch } from "@waitron/module";
import type { ClosedZoneConfirmation } from "@waitron/module";
import "./errors.js";
import {
  workingOrderLines,
  type Transaction,
  workingOrders,
  billPayments,
  guestTableOrders,
  sales,
  refunds,
  tenders,
  products,
  lineServiceCancellations,
  orderGroups,
  ticketItems,
  billDiscounts,
} from "@waitron/db";
import { parentProducts, parentJoin } from "@waitron/menu";
import {
  type ExtraSelection,
  type OptionSelection,
  type Dining,
  type Decimal,
  type OptionSnapshot,
  AppError,
  thousandthsToDecimal,
  centsToDecimal,
} from "@waitron/shared";
import {
  isNull,
  eq,
  ne,
  isNotNull,
  and,
  type SQLWrapper,
  exists,
  inArray,
  or,
  sql,
} from "drizzle-orm";
import type { OrderEditAuthority } from "./bill-editing.js";
import type {
  CustomItemConfirmation,
  CustomOrderLine,
  StoredCustomOrderLine,
  StoredCustomRise,
} from "./custom-item.js";
import { keptCancelledDishIds } from "./kept-cancelled-dishes.js";
import { initiatedAt } from "./kitchen-phase.js";
import { firedQuantity } from "./kitchen-ticket-state.js";
import type { LateSendConfirmation } from "./late-send.js";
import { VENUE_SERVICE } from "./modules.js";
import { partyOfOrder } from "./parties.js";
import type { SET_MENU_DRAFT_LINE, SetMenuDraftLine } from "./set-menu-bill.js";
import { productSellable } from "./stored-order-lines.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";
import type { LineExtras, priceOrderLines } from "./working-order-pricing.js";
import type { TicketState } from "./kitchen-ticket-state.js";
import type { ChangedDishDiscountAnswer } from "./bill-discounts-rewrite.js";

/** A menu line of a saved basket; `workingOrderLineId` names the stored line it edits. */
export type HeldOrderMenuLine = {
  workingOrderLineId?: string;
  menuItemId: string;
  quantity: string;
  extras?: ExtraSelection[];
  options?: OptionSelection[];
  [SET_MENU_DRAFT_LINE]?: SetMenuDraftLine;
} & LineExtras;
/**
 * The complete edited basket and an optional label. A line naming a stored line by
 * `workingOrderLineId`, with the same offer and variant, is an edit of it; any other line is new. A
 * stored line the basket does not name is removed. The request never supplies a price.
 */
export interface UpdateHeldOrderRequest {
  allergy?: AllergyPatch;
  expectedEdit: OrderEditAuthority["expectedEdit"];
  lines: (HeldOrderMenuLine | CustomOrderLine | StoredCustomOrderLine)[];
  label?: string;
  revision: number;
  /** Who saves: credited with the lines the save adds, and named by a group it starts or removes. */
  operatorId?: string;
  /**
   * The request's confirmation of the save's fresh dishes, and extras added to stored dishes, whose
   * period ended earlier today.
   */
  lateSend?: LateSendConfirmation;
  zoneConfirmation?: ClosedZoneConfirmation;
  /** How to settle each held amount off a dish whose price the save changes. */
  changedDishDiscounts?: readonly ChangedDishDiscountAnswer[];
  /** Whoever, their PIN checked, approves the answers' removals for a person who may not. */
  discountApproverId?: string;
  /** The way the till showed; refused `working_order.out_of_date` when the order has the other. */
  dining?: Dining;
  /** Lets the save add a new custom line; without it one is refused. */
  customItemConfirmation?: CustomItemConfirmation;
}
/** What {@link updateHeldOrder} needs to run `afterStaffChange` once the order is saved. */
export interface IssueOnSave {
  fiscal: TillSaleDeps;
  saleCfg: DeviceRequestConfig;
}
/** What `PUT /api/working-orders/:id/lines/:lineNo` changes on one line; an absent optional field is kept. */
export interface OrderLinePatch {
  makeAt?: string | null;
  quantity?: string;
  note?: string | null;
  options?: OptionSelection[];
  extras?: ExtraSelection[];
  /**
   * The other dishes of the URL line's Sent row, changed with it in one save. `quantity`
   * is the row's total and may only rise; nothing is removed this way.
   */
  portionLineNos: number[];
}
/** A stored line as the edit path reads it, with its ticket item's kitchen state. */
export interface EditableLine {
  id: string;
  cancelledQuantity: number;
  lineNo: number;
  parentLineId: string | null;
  productId: string | null;
  name: string;
  setMenuRole: (typeof workingOrderLines.$inferSelect)["setMenuRole"];
  setMenuId: string | null;
  menuVersionId: string | null;
  /** Set on a variant line: the variant's parent, the dish whose lists the line answered. */
  parentProductId: string | null;
  quantity: Decimal;
  priceQuantity: Decimal;
  unitPriceGross: Decimal;
  /** The price before a comp or discount; null on a line neither has stamped. */
  listUnitPriceGross: Decimal | null;
  unitPrecision: number | null;
  note: string | null;
  optionSnapshots: OptionSnapshot[];
  extraListId: string | null;
  courseId: string | null;
  makeAtStationId: string | null;
  sentAt: string | null;
  groupId: string | null;
  groupState: string | null;
  creditedTo: string | null;
  phoneId: string | null;
  /** A comp or discount has stamped it (`list_unit_price_gross` is set), or one is held on it. */
  adjusted: boolean;
  /** A discount is held on this row itself, not only on its extras. */
  holdsDiscount: boolean;
  ticket: {
    id: string;
    requestedAt: string | null;
    holdPaperQueued: boolean;
    firedAt: string | null;
    state: TicketState;
    preparingAt: string | null;
    stationId: string;
    stationChosenAt: string | null;
    courseId: string | null;
    madeHere: boolean;
    sentOrderNumber: number | null;
    /** Thousandths. */
    firedQuantity: number;
  } | null;
  /** Thousandths. */
  servedQuantity: number;
  /** Sold on a hidden custom-item product: its name, price and rate are never taken again. */
  custom: boolean;
}
/** A stored dish line, its extras children and the offer it was sold through. */
export interface EditableParent extends EditableLine {
  menuItemId: string | undefined;
  offerDepartmentId?: string;
  offerMenuId?: string;
  children: EditableLine[];
}
export interface EditableOrder {
  /** The party the order belongs to; null for a counter order or a bill of no party. */
  partyId: string | null;
  lines: EditableLine[];
  parents: EditableParent[];
  maxLineNo: number;
  /**
   * What a line the edit adds gets from the kitchen: `fire` where some line of the order was sent
   * outside a held group, as a round's line would; a sent made-here line in a held group counts
   * as held work. `hold` where the kitchen holds items or a group holds lines; `none` where the order has no ticket item, no
   * grouped line and nothing sent, as a parked counter order, whose lines are fired when it is
   * placed.
   */
  newWork: "fire" | "hold" | "none";
  /** The courses in which the kitchen already has fired work, read before the edit changes any. */
  firedCourseIds: Set<string>;
}
/** Whether the dish or any of its extras is Requested: sent by the waiter and not yet fired. */
export function hasRequestedPart(parent: EditableParent): boolean {
  return [parent, ...parent.children].some(
    ({ ticket }) => ticket !== null && ticket.firedAt === null && ticket.requestedAt !== null,
  );
}
/**
 * What a line the kitchen has not fired is waiting for, in {@link EditableOrder.newWork}'s terms: a
 * Requested item was sent by the waiter; a held item waits to be sent; a line with no
 * item was released when it was stamped sent, waits in its held group when it has one, and is
 * otherwise a line nothing has sent.
 */
export function kitchenStateOf(line: EditableLine): EditableOrder["newWork"] {
  if (line.ticket !== null) return initiatedAt(line.ticket) === null ? "hold" : "fire";
  if (line.sentAt !== null) return "fire";
  return line.groupId === null ? "none" : "hold";
}
/** What an edit asks of one stored dish line. `null` options or extras keep the stored ones. */
export interface LineIntent {
  makeAt?: string | null;
  quantity: string;
  note: string | null;
  options: { set: unknown } | null;
  extras: { set: unknown } | null;
}
export type RequestedLine = Exclude<
  Parameters<typeof priceOrderLines>[3][number],
  CustomOrderLine | StoredCustomRise
>;
// A phone bill moved to the counter loses its party but keeps its customer source.
export function tableBill(id: SQLWrapper, party: SQLWrapper) {
  return sql`(${party} is not null or exists(select 1 from bill_departures d where d.bill_id = ${id}))`;
}

// Reopening a paid bill preserves the original customer source.
export function staffOpenOrder(tx: Transaction) {
  return and(
    staffBill(workingOrders.advanceBookingId),
    eq(workingOrders.status, "open"),
    or(
      ne(workingOrders.source, "customer"),
      tableBill(workingOrders.id, workingOrders.partyId),
      exists(
        tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, workingOrders.id)),
      ),
    ),
  )!;
}
/**
 * An OPEN order, else `working_order.not_open`, whose revision is `revision`, else
 * `working_order.out_of_date`.
 */
export async function requireEditableOrder(
  tx: Transaction,
  orderId: string,
  revision: number,
): Promise<{ label: string | null; partyId: string | null; billName: string | null }> {
  const [order] = await tx
    .select({
      revision: workingOrders.revision,
      label: workingOrders.label,
      billName: workingOrders.billName,
      partyId: workingOrders.partyId,
    })
    .from(workingOrders)
    .where(and(eq(workingOrders.id, orderId), staffOpenOrder(tx)));
  if (order === undefined) {
    throw new AppError("working_order.not_open", { workingOrderId: orderId });
  }
  if (revision !== order.revision) {
    throw new AppError("working_order.out_of_date", {
      workingOrderId: orderId,
      revision: order.revision,
    });
  }
  return { label: order.label, partyId: order.partyId, billName: order.billName };
}
/**
 * Refuse `bill.refund_in_progress` while a card refund of any of these bills is pending (bill
 * payments design §5.2, §6b), one given back through the tender a payment became included: until
 * its outcome is known, the money the bill has received is not known either.
 */
export async function refuseRefundInProgress(
  tx: Transaction,
  orderIds: readonly string[],
): Promise<void> {
  const isPending = eq(refunds.state, "pending");
  const [pending] = await tx
    .select({ workingOrderId: billPayments.workingOrderId })
    .from(billPayments)
    .where(
      and(
        inArray(billPayments.workingOrderId, [...orderIds]),
        or(
          exists(
            tx
              .select({ id: refunds.id })
              .from(refunds)
              .where(and(eq(refunds.billPaymentId, billPayments.id), isPending)),
          ),
          exists(
            tx
              .select({ id: refunds.id })
              .from(tenders)
              .innerJoin(refunds, eq(refunds.tenderId, tenders.id))
              .where(and(eq(tenders.billPaymentId, billPayments.id), isPending)),
          ),
        ),
      ),
    )
    .orderBy(billPayments.workingOrderId)
    .limit(1);
  if (pending !== undefined) {
    throw new AppError("bill.refund_in_progress", { workingOrderId: pending.workingOrderId });
  }
}
/** `"chosen-allowed"` lets through a pending card staff chose to replace or to count as paid. */
type InFlightMode = "fixed-online-allowed" | "chosen-allowed";
export async function refusePaymentInFlight(
  tx: Transaction,
  orderIds: readonly string[],
  mode?: InFlightMode,
): Promise<void> {
  await refuseRefundInProgress(tx, orderIds);
  await refusePendingPartPayment(tx, orderIds, "open", mode);
}
/** Refuse `order.payment_in_flight` while a card part payment of one of these orders is pending;
 * `"open"` looks only at open orders. */
export async function refusePendingPartPayment(
  tx: Transaction,
  orderIds: readonly string[],
  orders: "open" | "any",
  mode?: InFlightMode,
): Promise<void> {
  const fixedOnline = mode === "fixed-online-allowed" || undefined;
  const [pending] = await tx
    .select({ workingOrderId: billPayments.workingOrderId })
    .from(billPayments)
    .innerJoin(workingOrders, eq(workingOrders.id, billPayments.workingOrderId))
    .where(
      and(
        inArray(billPayments.workingOrderId, [...orderIds]),
        eq(billPayments.state, "pending"),
        mode === "chosen-allowed" ? isNull(billPayments.readerChoice) : undefined,
        fixedOnline &&
          or(
            isNull(billPayments.phoneId),
            ne(billPayments.kind, "contribution"),
            isNotNull(approvedCheckout),
            exists(
              tx
                .select()
                .from(guestTableOrders)
                .where(
                  and(
                    eq(guestTableOrders.acceptedBillId, billPayments.workingOrderId),
                    isNotNull(guestTableOrders.pending),
                    guestControlsPayment,
                  ),
                ),
            ),
          ),
        orders === "open" ? eq(workingOrders.status, "open") : undefined,
      ),
    )
    .orderBy(billPayments.workingOrderId)
    .limit(1);
  if (pending !== undefined) {
    throw new AppError("order.payment_in_flight", { workingOrderId: pending.workingOrderId });
  }
}
/** Refuse `order.payment_in_flight` while a card payment is pending on a bill Pay for items made
 * from one of these bills: its capture can issue that bill too, under the invoice it holds then. */
export async function refusePendingItemsPayment(
  tx: Transaction,
  sourceIds: readonly string[],
): Promise<void> {
  const [pending] = await tx
    .select({ workingOrderId: billPayments.workingOrderId })
    .from(billPayments)
    .innerJoin(workingOrders, eq(workingOrders.id, billPayments.workingOrderId))
    .where(
      and(inArray(workingOrders.itemsPaidFrom, [...sourceIds]), eq(billPayments.state, "pending")),
    )
    .orderBy(billPayments.workingOrderId)
    .limit(1);
  if (pending !== undefined) {
    throw new AppError("order.payment_in_flight", { workingOrderId: pending.workingOrderId });
  }
}
export async function bumpRevision(
  tx: Transaction,
  orderIds: readonly string[],
  mode?: InFlightMode,
): Promise<void> {
  await refusePaymentInFlight(tx, orderIds, mode);
  await bumpRevisionKeepingPayment(tx, orderIds);
}
/** {@link bumpRevision} without the refusal, for a write that changes nothing the bill charges. */
export async function bumpRevisionKeepingPayment(
  tx: Transaction,
  orderIds: readonly string[],
): Promise<void> {
  await tx
    .update(workingOrders)
    .set({ revision: sql`${workingOrders.revision} + 1` })
    .where(and(inArray(workingOrders.id, [...orderIds]), eq(workingOrders.status, "open")));
}
export async function readEditableOrder(tx: Transaction, orderId: string): Promise<EditableOrder> {
  const rows = await tx
    .select({
      id: workingOrderLines.id,
      lineNo: workingOrderLines.lineNo,
      parentLineId: workingOrderLines.parentLineId,
      productId: workingOrderLines.productId,
      name: workingOrderLines.name,
      setMenuRole: workingOrderLines.setMenuRole,
      setMenuId: workingOrderLines.setMenuId,
      menuVersionId: workingOrderLines.menuVersionId,
      parentProductId: products.parentId,
      customItemKey: products.customItemKey,
      quantity: workingOrderLines.quantity,
      cancelledQuantity: lineServiceCancellations.quantity,
      priceQuantity: workingOrderLines.priceQuantity,
      unitPriceGross: workingOrderLines.unitPriceGross,
      listUnitPriceGross: workingOrderLines.listUnitPriceGross,
      holdsDiscount: sql<number>`${inArray(
        workingOrderLines.id,
        tx.select({ lineId: billDiscounts.lineId }).from(billDiscounts),
      )}`,
      unitPrecision: workingOrderLines.unitPrecision,
      note: workingOrderLines.note,
      optionSnapshots: workingOrderLines.optionSnapshots,
      extraListId: workingOrderLines.extraListId,
      courseId: workingOrderLines.courseId,
      makeAtStationId: workingOrderLines.makeAtStationId,
      sentAt: workingOrderLines.sentAt,
      groupId: workingOrderLines.groupId,
      groupState: orderGroups.state,
      creditedTo: workingOrderLines.creditedTo,
      phoneId: workingOrderLines.phoneId,
      ticketId: ticketItems.id,
      requestedAt: ticketItems.requestedAt,
      holdPaperQueued: ticketItems.holdPaperQueued,
      firedAt: ticketItems.firedAt,
      state: ticketItems.state,
      preparingAt: ticketItems.preparingAt,
      stationId: ticketItems.stationId,
      stationChosenAt: ticketItems.stationChosenAt,
      ticketCourseId: ticketItems.courseId,
      madeHere: ticketItems.madeHere,
      sentOrderNumber: ticketItems.sentOrderNumber,
      firedQuantity,
      servedQuantity: workingOrderLines.servedQuantity,
    })
    .from(workingOrderLines)
    .leftJoin(products, eq(products.id, workingOrderLines.productId))
    .leftJoin(orderGroups, eq(orderGroups.id, workingOrderLines.groupId))
    .leftJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
    .leftJoin(lineServiceCancellations, eq(lineServiceCancellations.lineId, workingOrderLines.id))
    .where(eq(workingOrderLines.workingOrderId, orderId))
    .orderBy(workingOrderLines.lineNo);
  const kept = await keptCancelledDishIds(tx, orderId);
  const lines: EditableLine[] = rows
    .filter((row) => !kept.has(row.parentLineId ?? row.id))
    .map((row) => ({
      id: row.id,
      lineNo: row.lineNo,
      parentLineId: row.parentLineId,
      productId: row.productId,
      name: row.name,
      parentProductId: row.parentProductId,
      setMenuRole: row.setMenuRole,
      setMenuId: row.setMenuId,
      menuVersionId: row.menuVersionId,
      quantity: thousandthsToDecimal(row.quantity),
      cancelledQuantity: row.cancelledQuantity ?? 0,
      priceQuantity: thousandthsToDecimal(row.priceQuantity),
      unitPriceGross: centsToDecimal(row.unitPriceGross),
      listUnitPriceGross:
        row.listUnitPriceGross === null ? null : centsToDecimal(row.listUnitPriceGross),
      unitPrecision: row.unitPrecision,
      note: row.note,
      optionSnapshots: row.optionSnapshots,
      extraListId: row.extraListId,
      courseId: row.courseId,
      makeAtStationId: row.makeAtStationId,
      sentAt: row.sentAt,
      groupId: row.groupId,
      groupState: row.groupState,
      creditedTo: row.creditedTo,
      phoneId: row.phoneId,
      adjusted: row.listUnitPriceGross !== null || row.holdsDiscount === 1,
      holdsDiscount: row.holdsDiscount === 1,
      ticket:
        row.ticketId === null
          ? null
          : {
              id: row.ticketId,
              requestedAt: row.requestedAt,
              holdPaperQueued: row.holdPaperQueued!,
              firedAt: row.firedAt,
              state: row.state!,
              preparingAt: row.preparingAt,
              stationId: row.stationId!,
              stationChosenAt: row.stationChosenAt,
              courseId: row.ticketCourseId,
              madeHere: row.madeHere!,
              sentOrderNumber: row.sentOrderNumber,
              firedQuantity: row.firedQuantity,
            },
      servedQuantity: row.servedQuantity,
      custom: row.customItemKey !== null,
    }));
  const contextByLine = new Map(
    (await VENUE_SERVICE.listLineContexts(tx, orderId)).map((line) => [
      line.workingOrderLineId,
      line,
    ]),
  );
  const parents = lines
    .filter((line) => line.parentLineId === null && line.setMenuRole !== "set_menu")
    .map((line) => ({
      ...line,
      menuItemId: contextByLine.get(line.id)?.menuItemId,
      offerDepartmentId: contextByLine.get(line.id)?.departmentId,
      offerMenuId: contextByLine.get(line.id)?.menuId,
      children: lines.filter((child) => child.parentLineId === line.id),
    }));
  const partyId = await partyOfOrder(tx, orderId);
  return {
    partyId,
    lines,
    parents,
    // Every row: a kept dish still holds its line number.
    maxLineNo: Math.max(0, ...rows.map((line) => line.lineNo)),
    newWork: rows.some(
      (line) =>
        line.setMenuRole !== "set_menu" &&
        line.sentAt !== null &&
        (!line.madeHere || line.groupState !== "held"),
    )
      ? "fire"
      : lines.some((line) => line.ticket !== null || line.groupId !== null)
        ? "hold"
        : "none",
    firedCourseIds: new Set(
      lines
        .filter(
          (line) =>
            line.ticket?.firedAt != null && !line.ticket.madeHere && line.ticket.courseId !== null,
        )
        .map((line) => line.ticket!.courseId!),
    ),
  };
}
/** Refuse `product.unavailable` for the first of these products that cannot be sold now. */
export async function assertProductsSellable(
  tx: Transaction,
  productIds: readonly string[],
): Promise<void> {
  if (productIds.length === 0) return;
  const [refused] = await tx
    .select({ id: products.id })
    .from(products)
    .leftJoin(parentProducts, parentJoin)
    .where(and(inArray(products.id, [...productIds]), sql`not ${productSellable}`))
    .limit(1);
  if (refused !== undefined) {
    throw new AppError("product.unavailable", { productId: refused.id });
  }
}
