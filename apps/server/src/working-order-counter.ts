import { canHandOverCounterOrder } from "@waitron/shared";
import { carryMergeInvoice, type MergeInvoices } from "./merge-invoice.js";
import { clockUnusableAt } from "./clock-unusable.js";
import { isUnansweredCopy } from "./copied-bill-mark.js";
import "./errors.js";
import { refuseReopenedBills } from "./reopened-party-guard.js";
import {
  collectionSchedule,
  printJobs,
  printers,
  isReceiptPrinter,
  products,
  withRecoverableWrite,
  withTransaction,
  workingOrders,
  workingOrderLines,
  nowIso,
  type Transaction,
  appendOrderAmendment,
  ticketItems,
  readOrderPlaces,
  unpaidDepartures,
} from "@waitron/db";
import type { TrustedClock } from "@waitron/fiscal";
import type { AllergyPatch, ClosedZoneConfirmation, ServiceMode } from "@waitron/module";
import { AppError, normalisePartyName, partyTablesName, rawCentsToDecimal } from "@waitron/shared";
import { eq, and, isNull, sql, isNotNull, gt, inArray } from "drizzle-orm";
import { type AttendanceRecorder, captureKitchenActivity } from "./attendance-capture.js";
import { type OrderEditAuthority, requireOrderBillEditor } from "./bill-editing.js";
import { refuseBillWithPayments } from "./bill-payment-rows.js";
import { readOrderInvoice, type IssuedInvoice as OrderInvoice } from "./cancel-credit.js";
import type { CustomItemConfirmation } from "./custom-item.js";
import { readFormerNumbers } from "./former-numbers.js";
import { enqueueCorrectionSlips } from "./kitchen-ticket-corrections.js";
import { firedQuantity, isStarted } from "./kitchen-ticket-state.js";
import type { LateSendConfirmation } from "./late-send.js";
import { captureSentLineNutrition } from "./line-nutrition.js";
import { VENUE_SERVICE } from "./modules.js";
import { type OrderPreviewItem, readOrderPreviewItems } from "./order-preview.js";
import { type OrderStateCounts, readOrderProgress } from "./order-state-counts.js";
import { runServiceCommand, readDeferredBillIds } from "./parties.js";
import { enqueueCollectionTicket } from "./receipt-print.js";
import { readIssuedSales } from "./sale-due.js";
import { clockUnconfirmedRefusal } from "./bill-payment-failures.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { hasInvoice, sentUnpaidCounterOrder, withSentOrderOpen } from "./sent-order-open.js";
import { stillMovable } from "./station-move.js";
import { parentJoin, parentProducts, staffPresentationName } from "@waitron/menu";
import { productSellable, readInvoiceNumbers } from "./stored-order-lines.js";
import { refuseBillPaymentInFlight, type TillSaleResult } from "./till-sale.js";
import { requireEconomicWrite } from "./trading-admission.js";
import type { DeviceRequestConfig, OriginConfig, TradingContext } from "./trading-context.js";
import {
  type TillSaleDeps,
  type WorkingOrderDeps,
  type OrderAttendance,
  captureOrderEdit,
  readOrderRevision,
} from "./working-order-context.js";
import {
  readEditableOrder,
  refusePaymentInFlight,
  refusePendingItemsPayment,
  requireEditableOrder,
  type UpdateHeldOrderRequest,
} from "./working-order-edit-state.js";
import { readPriceAfterRefunds } from "./working-order-counter-total.js";
import { matchBasketLines } from "./working-order-held-write.js";
import { applyLineEdits } from "./working-order-line-edits.js";
import { countEdit } from "./working-order-removal.js";
import {
  unsentDishLines,
  assertSendable,
  fireLines,
  routingOnce,
} from "./working-order-kitchen-fire.js";
import { lateUnsentDishes } from "./working-order-late-send.js";
import { optional } from "./working-order-station-queue.js";
import { readCounterPreparationTiming, type CounterPreparationTiming } from "./table-signals.js";
import { heldTotalCents, readPendingOff } from "./bill-discounts-off-sql.js";

export interface PlaceOrderResult {
  id: string;
  status: "placed";
}

export async function placeOrder(
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  id: string,
  operatorId: string,
  expectedEdit: OrderEditAuthority["expectedEdit"],
  lateSend?: LateSendConfirmation,
  zoneConfirmation?: ClosedZoneConfirmation,
): Promise<PlaceOrderResult> {
  return withTransaction(deps.db, (tx) =>
    runServiceCommand(
      tx,
      { kind: "bill", workingOrderId: id },
      `place:${id}`,
      "order.place",
      { workingOrderId: id, operatorId, origin: cfg.origin, expectedEdit },
      async () => {
        const [locked] = await tx
          .select({ status: workingOrders.status, orderNumber: workingOrders.orderNumber })
          .from(workingOrders)
          .where(eq(workingOrders.id, id));
        if (locked === undefined || locked.status !== "open") {
          throw new AppError("working_order.not_open", { workingOrderId: id });
        }
        await refuseReopenedBills(tx, [id]);
        await requireOrderBillEditor(tx, id, { operatorId, expectedEdit });
        await refusePaymentInFlight(tx, [id]);
        await refuseBillWithPayments(tx, id);
        const serviceContext = await VENUE_SERVICE.findOrderContext(tx, id);
        // Placing changes no line's quantity, course or note, so the lines read now are the ones fired.
        // Read before the stamp below. A bill moved here from a table has dishes already sent.
        const lines = await unsentDishLines(tx, id);
        if (serviceContext?.tablePayFirst === true && lines.length > 0)
          throw new AppError("bill.pay_before_send", {});
        await assertSendable(
          tx,
          lines.map((line) => line.id),
        );
        const routing = routingOnce(tx, new Date());
        await lateUnsentDishes(tx, id, lines, { ask: lateSend, zoneConfirmation }, routing);
        // Placing commits the whole order, a course the kitchen holds included, so every line is sent.
        const stamped = await tx
          .update(workingOrderLines)
          .set({ sentAt: nowIso() })
          .where(and(eq(workingOrderLines.workingOrderId, id), isNull(workingOrderLines.sentAt)))
          .returning({ id: workingOrderLines.id });
        await captureSentLineNutrition(
          tx,
          stamped.map((row) => row.id),
        );

        await markOrderPlaced(tx, deps.clock, cfg, id, operatorId, deps.attendance);

        if (serviceContext?.serviceMode === "prepay") {
          await tx
            .update(workingOrders)
            .set({ serviceMode: "ticket_then_pay" })
            .where(eq(workingOrders.id, id));
        }
        if (serviceContext !== null && serviceContext.serviceMode !== "table_tab") {
          await enqueueCollectionTicket(tx, cfg, serviceContext.zoneId, locked.orderNumber);
        }

        await fireLines(tx, cfg, id, lines, { routing });

        return { id, status: "placed" as const };
      },
      cfg.madeHereSink,
    ),
  );
}

interface CounterRoundRequest extends OrderEditAuthority {
  appendOnly?: true;
  invoices?: MergeInvoices;
  allergy?: AllergyPatch;
  label?: string;
  operatorId: string;
  submissionId: string;
  revision: number;
  lines: UpdateHeldOrderRequest["lines"];
  saveOnly: boolean | undefined;
  customItemConfirmation: CustomItemConfirmation;
  zoneConfirmation?: ClosedZoneConfirmation;
  lateSend?: LateSendConfirmation;
}

export function sendCounterRound(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  id: string,
  request: CounterRoundRequest,
  wire: { lines: unknown; lateSend: unknown; customItemApprover: string | undefined },
  attendance?: OrderAttendance,
): Promise<{
  id: string;
  status: "placed" | "settled";
  revision: number;
  invoice?: TillSaleResult;
}> {
  const { operatorId, submissionId, revision, expectedEdit } = request;
  return runServiceCommand(
    tx,
    { kind: "bill", workingOrderId: id },
    submissionId,
    "counter.round.send",
    {
      workingOrderId: id,
      operatorId,
      origin: cfg.origin,
      revision,
      expectedEdit,
      ...wire,
      saveOnly: request.saveOnly,
      appendOnly: request.appendOnly,
      allergy: request.allergy,
      label: request.label,
      zoneConfirmation: request.zoneConfirmation,
    },
    async () => {
      await requireEconomicWrite(tx, cfg, deps.admission);
      const [order] = await tx
        .select({
          status: workingOrders.status,
          partyId: workingOrders.partyId,
          serviceMode: workingOrders.serviceMode,
          beforeRestore: workingOrders.beforeRestore,
          collectedAt: workingOrders.collectedAt,
        })
        .from(workingOrders)
        .where(eq(workingOrders.id, id));
      if (order?.status !== "placed" || order.partyId !== null)
        throw new AppError("working_order.not_placed", { workingOrderId: id });
      if (isUnansweredCopy(order))
        throw new AppError("copied_bill.unanswered", { workingOrderId: id });
      if (order.collectedAt !== null)
        throw new AppError("working_order.already_collected", { workingOrderId: id });
      if (await hasInvoice(tx, id))
        throw new AppError("meal_end.already_issued", { workingOrderId: id });
      if (!(await sentUnpaidCounterOrder(tx, id, order))) {
        if ((order.serviceMode ?? "prepay") === "prepay")
          throw new AppError("bill.pay_before_send", {});
        throw new AppError("working_order.not_placed", { workingOrderId: id });
      }
      await refuseBillPaymentInFlight(tx, id, "placed");
      await refusePendingItemsPayment(tx, [id]);
      const savedRevision = await withSentOrderOpen(
        tx,
        id,
        async () => {
          const current = await requireEditableOrder(tx, id, revision);
          await requireOrderBillEditor(tx, id, request);
          if (request.invoices) await carryMergeInvoice(tx, id, request.invoices);
          const name = normalisePartyName(request.label);
          if (name !== null && !current.billName) {
            await tx
              .update(workingOrders)
              .set({ label: name, billName: name })
              .where(eq(workingOrders.id, id));
          }
          const editable = await readEditableOrder(tx, id);
          const unsent = new Set((await unsentDishLines(tx, id)).map((line) => line.id));
          if (unsent.size && request.saveOnly === undefined)
            throw new AppError("management.request_invalid", { field: "saveOnly" });
          const additions = request.appendOnly
            ? []
            : editable.parents.filter((parent) => unsent.has(parent.id));
          const { changed, chargesUnchanged, at } = await applyLineEdits(
            tx,
            cfg,
            id,
            { ...editable, newWork: "none" },
            await matchBasketLines(tx, id, additions, request, true),
            operatorId,
            attendance,
            request.lateSend,
            request.zoneConfirmation,
          );
          if (!request.saveOnly) {
            const lines = (await unsentDishLines(tx, id)).filter(
              (line) => !request.appendOnly || !unsent.has(line.id),
            );
            await assertSendable(
              tx,
              lines.map((line) => line.id),
            );
            const routing = routingOnce(tx, new Date());
            await lateUnsentDishes(
              tx,
              id,
              lines,
              {
                ask: request.lateSend,
                zoneConfirmation: request.zoneConfirmation,
                previouslyUnsent: unsent,
              },
              routing,
            );
            await fireLines(tx, cfg, id, lines, { routing });
          }
          const edited =
            changed ||
            !request.saveOnly ||
            request.allergy !== undefined ||
            (name !== null && !current.billName);
          const saved = await countEdit(tx, id, revision, edited, chargesUnchanged);
          if (edited) await captureOrderEdit(tx, attendance, id, operatorId, saved, "save", at);
          return saved;
        },
        true,
      );
      let invoice: TillSaleResult | null = null;
      if (
        (!request.saveOnly || request.lines.length === 0) &&
        cfg.clockUnconfirmed?.() !== true &&
        !clockUnusableAt(deps.backend, deps.clock.now())
      ) {
        // A clock hold rolls back only issuance. Recovery can issue from the received payments.
        invoice = await withRecoverableWrite(
          tx,
          () => issueIfFullyPaid(tx, deps, cfg, id, operatorId),
          (error) => {
            if (!clockUnconfirmedRefusal(error)) throw error;
            return null;
          },
        );
      }
      return {
        id,
        status: invoice ? ("settled" as const) : ("placed" as const),
        revision: invoice ? await readOrderRevision(tx, id) : savedRevision,
        ...(invoice === null ? {} : { invoice }),
      };
    },
    cfg.madeHereSink,
  );
}

async function captureOrderAmendment(
  tx: Transaction,
  attendance: AttendanceRecorder | undefined,
  amendmentId: string,
  personId: string,
  at: Date,
): Promise<void> {
  if (attendance === undefined) return;
  await attendance(tx, {
    source: "order",
    key: amendmentId,
    personId,
    kind: "order",
    at: at.toISOString(),
    offsetMinutes: 0,
    outcome: "qualified",
  });
}
/** An open order becomes placed, and its `order_placed` amendment is appended. */
export async function markOrderPlaced(
  tx: Transaction,
  clock: TrustedClock,
  cfg: OriginConfig,
  id: string,
  operatorId: string | null,
  attendance?: AttendanceRecorder,
): Promise<void> {
  await tx
    .update(workingOrders)
    .set({ status: "placed", unplaced: false })
    .where(eq(workingOrders.id, id));

  const now = clock.now();
  const amendment = await appendOrderAmendment(tx, {
    workingOrderId: id,
    kind: "order_placed",
    actorId: operatorId,
    reason: null,
    origin: cfg.origin,
    capturedByNodeId: cfg.nodeId,
    eventAt: now.instant,
    eventOffsetMinutes: now.offsetMinutes,
  });
  if (operatorId !== null)
    await captureOrderAmendment(tx, attendance, amendment.id, operatorId, now.instant);
}
/** A bill's status, party and copy mark, as a caller has read them in this transaction. */
export type BillRead = Pick<
  typeof workingOrders.$inferSelect,
  "status" | "partyId" | "beforeRestore"
>;

/** The placed order's party and invoice, else `working_order.not_placed`, or
 * `copied_bill.unanswered` for a copied order still awaiting staff's answer, which the old box may
 * have charged or credited; `read` is the order as the caller has read it in this transaction, when
 * it has. */
export async function lockPlacedOrder(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "admission">,
  cfg: DeviceRequestConfig,
  id: string,
  read?: BillRead,
): Promise<{ partyId: string | null; invoice: OrderInvoice | undefined }> {
  await requireEconomicWrite(tx, cfg, deps.admission);
  const [locked] =
    read === undefined
      ? await tx
          .select({
            status: workingOrders.status,
            partyId: workingOrders.partyId,
            beforeRestore: workingOrders.beforeRestore,
          })
          .from(workingOrders)
          .where(eq(workingOrders.id, id))
      : [read];
  if (locked?.status === "open") await refuseReopenedBills(tx, [id]);
  if (locked === undefined || locked.status !== "placed") {
    throw new AppError("working_order.not_placed", { workingOrderId: id });
  }
  if (isUnansweredCopy(locked))
    throw new AppError("copied_bill.unanswered", { workingOrderId: id });
  return { partyId: locked.partyId, invoice: await readOrderInvoice(tx, id) };
}
/** Tells each station still making the order's dishes, then marks the order abandoned. */
export async function abandonPlacedOrder(
  tx: Transaction,
  cfg: DeviceRequestConfig,
  id: string,
): Promise<void> {
  const toCorrect = await tx
    .select({
      workingOrderLineId: ticketItems.workingOrderLineId,
      stationId: ticketItems.stationId,
      quantity: sql<number>`${firedQuantity} - ${workingOrderLines.servedQuantity}`,
      state: ticketItems.state,
    })
    .from(ticketItems)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .where(
      and(
        eq(workingOrderLines.workingOrderId, id),
        isNotNull(ticketItems.firedAt),
        isNull(workingOrders.collectedAt),
        isNull(workingOrderLines.servedAt),
        gt(firedQuantity, workingOrderLines.servedQuantity),
      ),
    );
  await enqueueCorrectionSlips(
    tx,
    cfg,
    id,
    toCorrect.map(({ state, ...item }) => ({
      ...item,
      wasStarted: isStarted(state),
    })),
    "VOID",
  );

  await tx.update(workingOrders).set({ status: "abandoned" }).where(eq(workingOrders.id, id));
}
/** Withdraws the order's pending department transfers and records its cancellation. */
export async function recordOrderCancelled(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "clock" | "attendance">,
  cfg: DeviceRequestConfig,
  id: string,
  operatorId: string,
  reason: string,
): Promise<void> {
  await VENUE_SERVICE.withdrawPendingDepartmentTransfers(tx, [id]);

  const now = deps.clock.now();
  const amendment = await appendOrderAmendment(tx, {
    workingOrderId: id,
    kind: "order_cancelled",
    actorId: operatorId,
    reason,
    origin: cfg.origin,
    capturedByNodeId: cfg.nodeId,
    eventAt: now.instant,
    eventOffsetMinutes: now.offsetMinutes,
  });
  await captureOrderAmendment(tx, deps.attendance, amendment.id, operatorId, now.instant);
}
/** Stamp a settled, fired order as collected so it leaves the kitchen queue. */
export async function markCollected(
  deps: WorkingOrderDeps,
  cfg: TradingContext,
  id: string,
): Promise<void> {
  return withTransaction(deps.db, (tx) => handOverOrder(tx, cfg, id));
}
/**
 * {@link markCollected} in the caller's transaction. With a `submissionId` it runs at most once per
 * id on this order: a resent request answers as the first did, and the same id sent for another
 * command on this bill is `submission.id_reused`.
 */
export function handOverOrder(
  tx: Transaction,
  cfg: TradingContext,
  id: string,
  submissionId?: string,
  attendance?: OrderAttendance & { personId: string },
  confirmedUnsent?: readonly string[],
): Promise<void> {
  if (submissionId === undefined) return handOver(tx, id, attendance, confirmedUnsent);
  return runServiceCommand(
    tx,
    { kind: "bill", workingOrderId: id },
    submissionId,
    "order.collect",
    { workingOrderId: id, ...optional("confirmedUnsent", confirmedUnsent?.slice().sort()) },
    () => handOver(tx, id, attendance, confirmedUnsent),
    cfg.madeHereSink,
  );
}

async function handOver(
  tx: Transaction,
  id: string,
  attendance?: OrderAttendance & { personId: string },
  confirmedUnsent?: readonly string[],
): Promise<void> {
  const [order] = await tx
    .select({
      status: workingOrders.status,
      releasedAt: collectionSchedule.releasedAt,
      cancelledAt: collectionSchedule.cancelledAt,
      collectedAt: workingOrders.collectedAt,
    })
    .from(workingOrders)
    .leftJoin(collectionSchedule, eq(collectionSchedule.orderId, workingOrders.id))
    .where(eq(workingOrders.id, id));
  if (order?.status !== "settled" || order.cancelledAt !== null) {
    throw new AppError("working_order.not_settled", { workingOrderId: id });
  }
  // Refused here, before the trigger that allows `collected_at` only NULL → non-null refuses it
  // as an opaque error.
  if (order.collectedAt !== null) {
    throw new AppError("working_order.already_collected", { workingOrderId: id });
  }
  const [fired] = await tx
    .select({ id: ticketItems.id })
    .from(ticketItems)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .where(eq(workingOrderLines.workingOrderId, id))
    .limit(1);
  const progress =
    order.releasedAt === null ? undefined : (await readOrderProgress(tx, [id])).get(id)!;
  const unsent = progress?.unsentLineIds ?? [];
  const confirmed = new Set(confirmedUnsent);
  const canHandOver =
    confirmedUnsent === undefined
      ? progress
        ? progress.counts.unsent === 0
        : fired !== undefined
      : unsent.length > 0 &&
        unsent.length === confirmedUnsent.length &&
        unsent.every((lineId) => confirmed.has(lineId));
  if (!canHandOver) {
    throw new AppError("ticket.not_fired", { workingOrderId: id });
  }

  await tx
    .update(workingOrders)
    .set({ collectedAt: nowIso() })
    .where(and(eq(workingOrders.id, id), isNull(workingOrders.collectedAt)));
  await captureKitchenActivity(tx, attendance, attendance?.personId, [id]);
}

/** A counter order the counter is still waiting on: sent and neither paid nor left unpaid, or settled
 * and not handed over. */
export interface CounterWaitingOrder {
  collection?: {
    wantedAt: string;
    prepareAt: string;
    releasedAt: string | null;
    soldOut?: string[];
    slipMissing?: boolean;
  };
  unsentLineIds?: string[];
  items: OrderPreviewItem[];
  counts: OrderStateCounts;
  id: string;
  orderNumber: number;
  label: string | null;
  tableLabel?: string;
  counter?: true;
  status: "placed" | "settled";
  openedAt: string;
  settledAt: string | null;
  readyAt: string | null;
  sentAt: string | null;
  preparationTiming?: CounterPreparationTiming;
  collectedAt: string | null;
  /** What collecting a placed order charges: the sale already issued for it, net of its credit
   * notes and 0.00 once voided (`readIssuedSales`), else its lines less its pending discounts. A settled order's is
   * its price after refunds (`readPriceAfterRefunds`), else the sum of its lines. */
  total: string;
  /** {@link handOverOrder} would accept it now. */
  canHandOver: boolean;
  /** A placed order's stored service mode, or prepay when it has none; null on a settled one. */
  serviceMode: ServiceMode | null;
  /** Only on a placed order whose invoice is issued: its number. */
  invoiceNumber?: string;
  /** Only beside `invoiceNumber`: the language that invoice was issued in. */
  invoiceLanguage?: string;
  /** A settled order's top-level dishes that `stillMovable` accepts, in line order; empty on a
   * placed one. */
  movableDishes: { lineId: string; stationId: string }[];
  /** {@link readFormerNumbers}; absent when there are none. */
  formerNumbers?: number[];
  /** Only on a settled order closed as a deferred payment. */
  closedDeferred?: true;
  /** Only on an open or placed order copied from the old box (an emergency switch or a restore)
   * that can still be answered "Has this table paid?". */
  fromCopy?: true;
}
/**
 * The venue's counter orders (no party) that are `placed` and not left unpaid, or `settled` with a
 * kitchen ticket or a scheduled collection and no handover, oldest first.
 */
export async function listCounterWaiting(deps: WorkingOrderDeps): Promise<CounterWaitingOrder[]> {
  return deps.db.withWriteLock(async () => {
    const tx = deps.db;
    const atCounter = isNull(workingOrders.partyId);
    const waitingIds = sql`(
      select ${workingOrders.id} from ${workingOrders}
      where ${workingOrders.status} = ${"placed"} and ${atCounter}
        and ${workingOrders.id} not in (select ${unpaidDepartures.workingOrderId} from ${unpaidDepartures})
      union all
      select ${workingOrders.id} from ${workingOrders} indexed by working_orders_uncollected_idx
      where ${workingOrders.collectedAt} is null and ${workingOrders.status} <> 'abandoned'
        and ${workingOrders.status} = ${"settled"} and ${atCounter}
        and ${workingOrders.kitchenTicketed} = 1
      union all
      select ${collectionSchedule.orderId} from ${collectionSchedule}
      cross join ${workingOrders} on ${workingOrders.id} = ${collectionSchedule.orderId}
      where ${collectionSchedule.cancelledAt} is null and ${workingOrders.kitchenTicketed} = 0
        and ${workingOrders.collectedAt} is null and ${workingOrders.status} = 'settled' and ${atCounter}
    )`;
    const off = await readPendingOff(tx);
    const rows = await tx
      .select({
        id: workingOrders.id,
        orderNumber: workingOrders.orderNumber,
        status: workingOrders.status,
        openedAt: workingOrders.openedAt,
        settledAt: workingOrders.settledAt,
        collectedAt: workingOrders.collectedAt,
        beforeRestore: workingOrders.beforeRestore,
        wantedAt: collectionSchedule.wantedAt,
        prepareAt: collectionSchedule.prepareAt,
        guestName: collectionSchedule.name,
        slipMissing: sql<number>`${collectionSchedule.releasedAt} is not null
          and ${printJobs.id} is null and exists (
            select 1 from ${printers} where ${isReceiptPrinter()} and ${printers.active} = 1
          )`,
        releasedAt: collectionSchedule.releasedAt,
        readyAt: sql<
          string | null
        >`max(case when ${ticketItems.state} = 'ready' then ${ticketItems.readyAt} end)`,
        total: heldTotalCents(off),
        fired: sql<number>`count(${ticketItems.id}) > 0`,
      })
      .from(workingOrders)
      .leftJoin(collectionSchedule, eq(collectionSchedule.orderId, workingOrders.id))
      .leftJoin(printJobs, eq(printJobs.id, collectionSchedule.orderId))
      .leftJoin(workingOrderLines, eq(workingOrderLines.workingOrderId, workingOrders.id))
      .leftJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
      .where(and(inArray(workingOrders.id, waitingIds), isNull(collectionSchedule.cancelledAt)))
      .groupBy(workingOrders.id)
      .orderBy(workingOrders.openedAt, workingOrders.orderNumber);
    const places = await readOrderPlaces(
      tx,
      rows.map((row) => row.id),
    );
    const placedIds = rows.filter((row) => row.status === "placed").map((row) => row.id);
    const preparation = await readCounterPreparationTiming(
      tx,
      rows.map((row) => row.id),
    );
    const modes = await VENUE_SERVICE.findOrderModes(tx, placedIds);
    const settledIds = rows.filter((row) => row.status === "settled").map((row) => row.id);
    const issued = await readIssuedSales(
      tx,
      rows.map((row) => row.id),
    );
    const numbers = await readInvoiceNumbers(
      tx,
      placedIds.flatMap((id) => issued.get(id)?.saleId ?? []),
    );
    const priceAfterRefunds = await readPriceAfterRefunds(tx, settledIds, issued);
    const dishes =
      settledIds.length === 0
        ? []
        : await tx
            .select({
              orderId: workingOrderLines.workingOrderId,
              lineId: workingOrderLines.id,
              stationId: ticketItems.stationId,
              state: ticketItems.state,
              madeHere: ticketItems.madeHere,
              servedAt: workingOrderLines.servedAt,
              servedQuantity: workingOrderLines.servedQuantity,
            })
            .from(ticketItems)
            .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
            .where(
              and(
                inArray(workingOrderLines.workingOrderId, settledIds),
                isNull(sql`+${workingOrderLines.parentLineId}`),
              ),
            )
            .orderBy(workingOrderLines.lineNo);
    const deferredIds = await readDeferredBillIds(tx, settledIds);
    const former = await readFormerNumbers(
      tx,
      rows.map((row) => row.id),
    );
    const items = await readOrderPreviewItems(
      tx,
      rows.map((row) => row.id),
    );
    const progress = await readOrderProgress(
      tx,
      rows.map((row) => row.id),
    );
    const movable = new Map<string, { lineId: string; stationId: string }[]>();
    for (const dish of dishes) {
      if (!stillMovable(dish, dish)) continue;
      movable.set(dish.orderId, [
        ...(movable.get(dish.orderId) ?? []),
        { lineId: dish.lineId, stationId: dish.stationId },
      ]);
    }
    const laterIds = rows
      .filter((row) => row.wantedAt !== null && row.releasedAt === null)
      .map((row) => row.id);
    const soldOut = new Map<string, Set<string>>();
    if (laterIds.length) {
      const unavailable = await tx
        .select({
          orderId: workingOrderLines.workingOrderId,
          name: workingOrderLines.name,
          variantName: workingOrderLines.variantName,
        })
        .from(workingOrderLines)
        .innerJoin(products, eq(products.id, workingOrderLines.productId))
        .leftJoin(parentProducts, parentJoin)
        .where(
          and(inArray(workingOrderLines.workingOrderId, laterIds), sql`not ${productSellable}`),
        )
        .orderBy(workingOrderLines.lineNo);
      for (const dish of unavailable) {
        const names = soldOut.get(dish.orderId) ?? new Set<string>();
        soldOut.set(dish.orderId, names.add(staffPresentationName(dish)));
      }
    }
    const waiting: CounterWaitingOrder[] = [];
    for (const row of rows) {
      const placed = row.status === "placed";
      const place = places.get(row.id)!;
      const sale = placed ? issued.get(row.id) : undefined;
      const { counts, sentAt, unsentLineIds } = progress.get(row.id)!;
      const eligible = canHandOverCounterOrder(row, counts);
      waiting.push({
        items: items.get(row.id)!,
        ...(row.releasedAt !== null && unsentLineIds.length ? { unsentLineIds } : {}),
        counts,
        id: row.id,
        orderNumber: row.orderNumber,
        label: row.guestName ?? place.billName,
        ...(row.wantedAt !== null && row.prepareAt !== null
          ? {
              collection: {
                wantedAt: row.wantedAt,
                prepareAt: row.prepareAt,
                releasedAt: row.releasedAt,
                ...(row.slipMissing && { slipMissing: true }),
                ...(soldOut.has(row.id) && { soldOut: [...soldOut.get(row.id)!] }),
              },
            }
          : {}),
        ...optional(
          "tableLabel",
          place.names.length === 0 ? undefined : partyTablesName(place.names),
        ),
        ...(place.counter ? { counter: true as const } : {}),
        status: row.status as CounterWaitingOrder["status"],
        openedAt: row.openedAt,
        settledAt: row.settledAt,
        readyAt:
          row.releasedAt !== null && !eligible ? null : row.fired ? row.readyAt : row.releasedAt,
        sentAt,
        ...optional("preparationTiming", preparation.get(row.id)),
        collectedAt: row.collectedAt,
        total: sale?.amountDue ?? priceAfterRefunds.get(row.id) ?? rawCentsToDecimal(row.total),
        canHandOver: eligible,
        serviceMode: placed ? (modes.get(row.id) ?? "prepay") : null,
        ...(sale === undefined
          ? {}
          : { invoiceNumber: numbers.get(sale.saleId)!, invoiceLanguage: sale.locale }),
        movableDishes: movable.get(row.id) ?? [],
        ...optional("formerNumbers", former.get(row.id)),
        ...(deferredIds.has(row.id) ? { closedDeferred: true as const } : {}),
        ...(isUnansweredCopy(row) ? { fromCopy: true as const } : {}),
      });
    }
    return waiting;
  });
}
