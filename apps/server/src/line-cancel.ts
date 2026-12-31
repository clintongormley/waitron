import { refuseUncoveredPayment } from "./bill-payment-rows.js";
import { withSentOrderOpen } from "./sent-order-open.js";
import { refuseBillPaymentInFlight, type TillSaleResult } from "./till-sale.js";
import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import { eq, inArray } from "drizzle-orm";
import {
  lineServiceCancellations,
  orderGroups,
  ticketItems,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import {
  AppError,
  centsToDecimal,
  decimal,
  divideDecimal,
  MONEY_SCALE,
  multiplyDecimal,
  sumDecimals,
  thousandthsToDecimal,
} from "@waitron/shared";
import { persons } from "@waitron/identity";
import { findAdjustmentReason, policySnapshotOf, recordAdjustment } from "@waitron/adjustments";
import { staffPresentationName } from "@waitron/menu";
import type { CancellationContext, CancellationTarget } from "./line-cancel-context.js";
import { requireRowCancellationContext } from "./line-cancel-context.js";
import type { TradingContext } from "./trading-context.js";
import {
  applyAdjustment,
  voidTargetOf,
  reasonNameIn,
  type ApproverPin,
  type CheckedApprover,
} from "./adjustments-apply.js";
import { invalid } from "./bill-allocation.js";
import { captureKitchenActivity } from "./attendance-capture.js";
import { requireOrderBillEditor, parseBillEditExpected } from "./bill-editing.js";
import type { BillEditExpected } from "./order-drafts.js";
import { dishKitchenItems } from "./dish-kitchen.js";
import { enqueueHoldCorrections } from "./kitchen-ticket-corrections.js";
import { isStarted } from "./kitchen-ticket-state.js";
import { bumpPartyRevision, partyRevision, runServiceCommand } from "./parties.js";
import {
  type MenuRegroup,
  removeFromLine,
  removePortions,
  quantityOfLine,
} from "./working-order-removal.js";
import {
  refusePendingItemsPayment,
  refusePaymentInFlight,
  bumpRevision,
} from "./working-order-edit-state.js";
import { isReopenedIn, requireReopenedBillParty } from "./reopened-party-guard.js";
import { readRows } from "./adjustment-rows.js";
import { withWriteUndone } from "./undone-write.js";
import { refuseGoodwillGivenAway } from "./bill-reopen-goodwill.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { refuseBelowAdvances } from "./bill-advances.js";
import { assertTabOpen, storedOrderTotal } from "./stored-order-lines.js";
import {
  captureOrderEdit,
  readOrderRevision,
  type OrderAttendance,
} from "./working-order-context.js";
import {
  serviceCancellationFamilies,
  enqueueServiceCancellation,
  writeServiceCancellations,
} from "./line-service-cancel.js";
import { serviceQuantities } from "./line-service-state.js";
import "./errors.js";

export interface CancelItemAsk {
  expectedEdit: BillEditExpected | null;
  quantity: string;
  outcome: "remove_charge" | "keep_charge";
  preparationStarted?: boolean;
  expectedPartyRevision?: number;
  expectedBillRevision: number;
  expectedContext: CancellationContext;
  /** Every portion line of one till row, `lineId` among them (plan D31). */
  lineIds?: string[];
  submissionId: string;
  reasonId?: string;
  note?: string;
  approver?: ApproverPin;
}

/** What {@link cancelItem} is handed: the ask, its approver carrying the limit its PIN counts against. */
export type CancelItemCommand = Omit<CancelItemAsk, "approver"> & {
  admission: TradingAdmission;
  approver?: CheckedApprover;
  /** Finish checks free items and queues kitchen notices together, and records even unstarted cancels. */
  atFinish?: true;
};

type Line = typeof workingOrderLines.$inferSelect;

export type CancelItemAnswer = {
  revision: number;
  invoice?: TillSaleResult;
};

// A smaller selection may fit again. Price the whole removal with its menu and bill discounts.
export async function requireBlockedRemoval(
  tx: Transaction,
  cfg: TradingContext,
  billId: string,
  operatorId: string,
  selected: { id: string; quantity: number }[],
  fiscal?: TillSaleDeps,
) {
  try {
    await withWriteUndone(tx, async () => {
      const rows = await readRows(tx, billId);
      for (const [index, { id, quantity }] of selected.entries()) {
        const target = voidTargetOf(rows.find((row) => row.id === id)!);
        await removeFromLine(
          tx,
          cfg,
          billId,
          target,
          quantity === target.quantity ? null : quantity,
          operatorId,
          undefined,
          false,
          "VOID",
          {
            kitchenTold: true,
            allowBelowAdvances: true,
            paymentMode: "fixed-online-allowed",
            menuRegroup: { last: index === selected.length - 1 },
          },
        );
      }
      await refuseBelowAdvances(tx, billId, () => storedOrderTotal(tx, billId), "adjustment");
      if (fiscal && (await isReopenedIn(tx, null, billId)))
        await refuseGoodwillGivenAway(tx, fiscal, cfg, billId);
    });
  } catch (error) {
    if (
      error instanceof AppError &&
      (error.code === "bill.below_advances" ||
        error.code === "advance.exceeds_bill" ||
        error.code === "bill.dish_holds_goodwill")
    )
      return;
    throw error;
  }
  throw invalid("outcome");
}

export async function cancelItem(
  tx: Transaction,
  cfg: TradingContext,
  target: CancellationTarget,
  lineId: string,
  ask: CancelItemCommand,
  operatorId: string,
  attendance?: OrderAttendance,
  policy: {
    /** Names the reason for an operator with no language of their own. */
    fallbackLocale: string;
    fiscal?: TillSaleDeps;
    selectionBlocked?: boolean;
    menuRegroup?: MenuRegroup;
    reopeningApprover?: string | null;
    reopen?: (
      billId: string,
      selected: { id: string; quantity: number }[],
    ) => Promise<string | null>;
    completeAdjustment?: (billId: string) => Promise<TillSaleResult | null | void>;
  } = { fallbackLocale: cfg.locale },
): Promise<CancelItemAnswer> {
  await requireEconomicWrite(tx, cfg, ask.admission);
  if (ask.outcome !== "remove_charge" && ask.outcome !== "keep_charge") throw invalid("outcome");
  if (ask.preparationStarted !== undefined && typeof ask.preparationStarted !== "boolean")
    throw invalid("preparationStarted");
  if (
    ask.lineIds !== undefined &&
    (!Array.isArray(ask.lineIds) || ask.lineIds.some((id) => typeof id !== "string"))
  )
    throw invalid("lineIds");
  const partyId = typeof target === "string" ? target : null;
  const expectedEdit = partyId === null ? null : parseBillEditExpected(ask.expectedEdit);
  const scope =
    typeof target === "string"
      ? { kind: "party" as const, partyId: target }
      : { kind: "bill" as const, workingOrderId: target.billId };
  const revisionOf = () =>
    scope.kind === "party"
      ? partyRevision(tx, scope.partyId)
      : readOrderRevision(tx, scope.workingOrderId);
  const expectedContext = {
    ...ask.expectedContext,
    components: [...ask.expectedContext.components].sort((a, b) => {
      const left = a.id ?? a.lineId;
      const right = b.id ?? b.lineId;
      return left < right ? -1 : left > right ? 1 : 0;
    }),
  };
  return runServiceCommand(
    tx,
    scope,
    ask.submissionId,
    "line.cancel-item",
    {
      partyId,
      lineId,
      lineIds: ask.lineIds,
      quantity: ask.quantity,
      outcome: ask.outcome,
      preparationStarted: ask.preparationStarted,
      expectedContext,
      expectedEdit,
      operatorId,
      reasonId: ask.reasonId,
      note: ask.note,
      approverId: ask.approver?.personId,
    },
    async () => {
      let invoice: TillSaleResult | null | void = undefined;
      const { context, dishIds } = await requireRowCancellationContext(
        tx,
        target,
        lineId,
        ask.expectedContext,
        ask.lineIds,
      );
      if (
        ask.preparationStarted === true &&
        !context.components.some((component) => component.firedAt !== null)
      )
        throw invalid("preparationStarted");
      const started = context.stage === "started" || ask.preparationStarted === true;
      const revision = await revisionOf();
      if (partyId !== null && revision !== ask.expectedPartyRevision)
        throw new AppError("party.out_of_date", { partyId, revision });
      const [line] = await tx
        .select()
        .from(workingOrderLines)
        .where(eq(workingOrderLines.id, lineId));
      if (line?.setMenuRole === "set_menu") throw new AppError("set_menu.worked_out_by_bill", {});
      const [bill] = await tx
        .select()
        .from(workingOrders)
        .where(eq(workingOrders.id, line!.workingOrderId));
      if (bill!.revision !== ask.expectedBillRevision)
        throw new AppError("working_order.out_of_date", {
          workingOrderId: bill!.id,
          revision: bill!.revision,
        });
      await requireOrderBillEditor(tx, bill!.id, { operatorId, expectedEdit });
      const sent = partyId === null && bill!.status === "placed";
      if (sent) {
        await refuseBillPaymentInFlight(tx, bill!.id, "placed");
        await refusePendingItemsPayment(tx, [bill!.id]);
      }
      const whileOpen = <T>(write: () => Promise<T>) =>
        withSentOrderOpen(tx, bill!.id, write, sent);
      const members = ask.lineIds === undefined ? null : dishIds;
      const dishes =
        members === null
          ? [line!]
          : await tx
              .select()
              .from(workingOrderLines)
              .where(inArray(workingOrderLines.id, members))
              .orderBy(workingOrderLines.lineNo);
      const priors = await tx
        .select()
        .from(lineServiceCancellations)
        .where(inArray(lineServiceCancellations.lineId, dishIds));
      const priorOf = (id: string) => priors.find((prior) => prior.lineId === id);
      const availableOf = (dish: Line) =>
        serviceQuantities(dish.quantity, dish.servedQuantity, priorOf(dish.id)?.quantity ?? 0)
          .remaining;
      const available = dishes.reduce((total, dish) => total + availableOf(dish), 0);
      if (
        bill!.status !== "settled" &&
        available === 0 &&
        dishes.some((dish) => dish.servedQuantity > 0)
      )
        throw new AppError("ticket.already_served", { workingOrderId: bill!.id, lineId });
      const refused = () =>
        new AppError("adjustment.quantity_invalid", {
          workingOrderId: bill!.id,
          lineNo: line!.lineNo,
          quantity: ask.quantity,
        });
      const removed = quantityOfLine(
        ask.quantity,
        { quantity: available, unitPrecision: line!.unitPrecision ?? 0 },
        refused,
      );
      if ((line!.unitPrecision ?? 0) > 0 && removed !== available) throw refused();
      // A row gives up its last whole portions still cancellable (plan D32).
      const active = dishes.filter((dish) => availableOf(dish) > 0);
      const taken =
        members === null
          ? [{ dish: line!, off: removed }]
          : active
              .slice(active.length - removed / 1000)
              .map((dish) => ({ dish, off: dish.quantity }));
      const takenIds = taken.map(({ dish }) => dish.id);
      if (
        ask.outcome === "keep_charge" &&
        context.billStatus !== "settled" &&
        !started &&
        !policy.selectionBlocked
      ) {
        if (context.billStatus !== "open" || ask.atFinish) throw invalid("outcome");
        await requireBlockedRemoval(
          tx,
          cfg,
          bill!.id,
          operatorId,
          taken.map(({ dish, off }) => ({ id: dish.id, quantity: off })),
          policy.fiscal,
        );
      }
      const groupIds = [...new Set(dishes.flatMap((dish) => dish.groupId ?? []))];
      const groups =
        groupIds.length === 0
          ? []
          : await tx.select().from(orderGroups).where(inArray(orderGroups.id, groupIds));
      const groupOf = (dish: Line) => groups.find((group) => group.id === dish.groupId);
      if (ask.outcome === "remove_charge") {
        const reopening = bill!.status === "settled" && policy.reopen !== undefined;
        const reopeningApprover = reopening
          ? await policy.reopen!(
              bill!.id,
              taken.map(({ dish, off }) => ({ id: dish.id, quantity: off })),
            )
          : policy.reopeningApprover;
        if (
          !started &&
          ask.atFinish !== true &&
          ask.reasonId === undefined &&
          !(await isReopenedIn(tx, null, bill!.id))
        ) {
          await whileOpen(async () => {
            await assertTabOpen(tx, bill!.id);
            await refusePaymentInFlight(tx, [bill!.id], "fixed-online-allowed");
            const tickets = await tx
              .select()
              .from(ticketItems)
              .where(inArray(ticketItems.workingOrderLineId, takenIds));
            const targetOf = (dish: Line) => {
              const ticket = tickets.find((item) => item.workingOrderLineId === dish.id);
              return {
                ...dish,
                ticketItemId: ticket?.id ?? null,
                firedAt: ticket?.firedAt ?? null,
                stationId: ticket?.stationId ?? null,
                state: ticket?.state ?? null,
                firedQuantity: ticket?.quantity ?? 0,
              };
            };
            const at =
              attendance === undefined
                ? undefined
                : {
                    recorder: attendance.recorder,
                    at: attendance.clock.now().instant.toISOString(),
                  };
            if (members === null)
              await removeFromLine(
                tx,
                cfg,
                bill!.id,
                targetOf(line!),
                removed === line!.quantity ? null : removed,
                operatorId,
                at,
                false,
                "VOID",
                { paymentMode: "fixed-online-allowed", menuRegroup: policy.menuRegroup },
              );
            else
              await removePortions(
                tx,
                cfg,
                bill!.id,
                taken.map(({ dish }) => targetOf(dish)),
                operatorId,
                at,
                false,
                "VOID",
                { paymentMode: "fixed-online-allowed", menuRegroup: policy.menuRegroup },
              );
            await refuseUncoveredPayment(tx, bill!.id);
            if (attendance !== undefined)
              await captureOrderEdit(
                tx,
                attendance,
                bill!.id,
                operatorId,
                await readOrderRevision(tx, bill!.id),
                "adjustment",
                at?.at,
              );
          });
          invoice = await policy.completeAdjustment?.(bill!.id);
          return { revision: await revisionOf(), ...(invoice ? { invoice } : {}) };
        }
        if (
          ask.reasonId === undefined
            ? started
            : typeof ask.reasonId !== "string" || ask.reasonId.length === 0
        )
          throw invalid("reasonId");
        // The adjustment path already corrects printed HOLD work.
        const unprinted = taken.filter(({ dish }) => {
          const group = groupOf(dish);
          return group?.state === "held" && group.holdPrintedAt === null;
        });
        if (
          unprinted.length > 0 &&
          ask.atFinish !== true &&
          (started || (await isReopenedIn(tx, null, bill!.id)))
        ) {
          const work = await dishKitchenItems(
            tx,
            unprinted.map(({ dish }) => dish.id),
          );
          await enqueueHoldCorrections(
            tx,
            cfg,
            bill!.id,
            unprinted.flatMap(({ dish, off }) =>
              (work.get(dish.id) ?? [])
                .filter((item) => item.firedAt === null)
                .map((item) => ({
                  workingOrderLineId: item.workingOrderLineId,
                  stationId: item.stationId,
                  group: groupOf(dish)!.displayNumber,
                  quantity: Number(
                    divideDecimal(
                      multiplyDecimal(decimal(String(item.lineQuantity)), decimal(String(off))),
                      decimal(String(dish.quantity)),
                      0,
                    ),
                  ),
                  wasStarted: isStarted(item.state),
                })),
            ),
            { kind: "HOLD CANCELLED" },
          );
        }
        const reasonId = ask.reasonId ?? null;
        await whileOpen(async () =>
          applyAdjustment(
            tx,
            cfg,
            {
              admission: ask.admission,
              orderId: bill!.id,
              expectedEdit,
              expectedRevision: reopening
                ? await readOrderRevision(tx, bill!.id)
                : ask.expectedBillRevision,
              lineId,
              ...(members === null ? {} : { lineIds: members }),
              action: "cancel",
              quantity: ask.quantity,
              reasonId,
              note: ask.note ?? null,
              operatorId,
              // Counter cancellation and its adjustment share the bill's command scope.
              submissionId: partyId === null ? `cancel:${ask.submissionId}` : ask.submissionId,
              approver: ask.approver,
              preparationStarted: ask.preparationStarted,
              recordedPreparationStarted: started,
              menuRegroup: policy.menuRegroup,
              reopeningApprover,
              paymentMode: "fixed-online-allowed",
              ...(ask.atFinish === true && { atFinish: true as const }),
            },
            policy.fallbackLocale,
            attendance,
          ),
        );
        await refuseUncoveredPayment(tx, bill!.id);
        invoice = await policy.completeAdjustment?.(bill!.id);
      } else {
        let reason = null;
        if (ask.reasonId !== undefined) {
          if (typeof ask.reasonId !== "string" || ask.reasonId.trim().length === 0)
            throw invalid("reasonId");
          reason = await findAdjustmentReason(tx, ask.reasonId);
          if (reason.kind !== "void") throw new AppError("adjustment.action_not_allowed", {});
          if (reason.noteRequired && (ask.note ?? "").trim().length === 0)
            throw new AppError("adjustment.note_required", {});
        }
        const [actor] = await tx
          .select({ locale: persons.locale })
          .from(persons)
          .where(eq(persons.id, operatorId));
        if (actor === undefined) throw new AppError("person.not_found", { personId: operatorId });
        const rows = await tx
          .select()
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, bill!.id));
        const work = await dishKitchenItems(tx, dishIds);
        const families = serviceCancellationFamilies(rows, taken, priors);
        const coveredValue = (list: boolean) =>
          sumDecimals(
            families.flatMap(({ family }) =>
              family.map(({ row, covered }) =>
                divideDecimal(
                  multiplyDecimal(
                    centsToDecimal(
                      list ? (row.listUnitPriceGross ?? row.unitPriceGross) : row.unitPriceGross,
                    ),
                    thousandthsToDecimal(covered),
                  ),
                  thousandthsToDecimal(row.priceQuantity),
                  MONEY_SCALE,
                ),
              ),
            ),
          );
        const dish = dishes[0]!;
        const memberWork = dishIds.flatMap((id) => work.get(id) ?? []);
        const stage = dishes.some((dish) => dish.servedQuantity > 0)
          ? "served"
          : (
                members === null
                  ? context.components.some((item) => item.firedAt !== null)
                  : memberWork.some((item) => item.firedAt !== null)
              )
            ? "fired"
            : dishes.some((dish) => groupOf(dish)?.state === "held")
              ? "held"
              : "unsent";
        const value = coveredValue(false);
        await recordAdjustment(tx, {
          workingOrderId: bill!.id,
          line: {
            id: dish.id,
            name: staffPresentationName(dish),
            quantity: thousandthsToDecimal(
              dishes.reduce((total, item) => total + item.quantity, 0),
            ),
            listUnitPriceGross: centsToDecimal(dish.listUnitPriceGross ?? dish.unitPriceGross),
            creditedTo: dish.creditedTo,
            stage,
          },
          quantity: thousandthsToDecimal(removed),
          reason:
            reason === null
              ? null
              : {
                  id: reason.id,
                  name: reasonNameIn(reason, actor.locale, policy.fallbackLocale),
                  policy: policySnapshotOf(reason, { maxBillComp: null }),
                },
          action: "cancel",
          percentBp: null,
          beforeAmount: value,
          afterAmount: value,
          reduction: decimal("0"),
          nominalValue: coveredValue(true),
          requestedBy: operatorId,
          approvedBy: null,
          note: ask.note ?? null,
          chargeKept: true,
          preparationStarted: started,
        });
        if (ask.atFinish !== true)
          await enqueueServiceCancellation(
            tx,
            cfg,
            bill!.id,
            families,
            work,
            () => ask.preparationStarted === true,
            { groupOf },
          );
        await writeServiceCancellations(tx, families, operatorId, started);
        await whileOpen(() => bumpRevision(tx, [bill!.id], "fixed-online-allowed"));
        if (partyId !== null) await bumpPartyRevision(tx, partyId);
        await captureKitchenActivity(
          tx,
          attendance,
          operatorId,
          [bill!.id],
          `${partyId === null ? "bill" : "party"}:${partyId ?? bill!.id}:${ask.submissionId}`,
        );
      }
      return { revision: await revisionOf(), ...(invoice ? { invoice } : {}) };
    },
    cfg.madeHereSink,
    expectedEdit === null
      ? undefined
      : (inner, id) => requireReopenedBillParty(inner, id, expectedEdit.billId),
  );
}
