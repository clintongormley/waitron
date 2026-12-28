import { reopenForCancellation } from "./cancel-items.js";
import { readFinishMoney } from "./finish-party-service.js";
import { unansweredCopiedBillRefusal } from "./copied-bill-mark.js";
import { alreadyRefundedOnDish } from "./bill-reopen-change.js";
import { readStaffDishUnits } from "./staff-unit-names.js";
import { withIssuanceTransaction } from "@waitron/core";
import type { Hono } from "hono";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  orderEvents,
  sales,
  workingOrders,
  workingOrderLines,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { authorize, canUseDeviceProfile, type PinThrottle } from "@waitron/identity";
import { AppError, stringToThousandths, thousandthsToDecimal } from "@waitron/shared";
import { staffPresentationName } from "@waitron/menu";
import { readRawJsonBody, requireBodyUuid } from "@waitron/server-kit";
import {
  parseApprover,
  parseCancellationContext,
  parseFlag,
  parseLineIds,
  parseNote,
  parseOutcome,
  parseReasonId,
  parseWithFree,
} from "./line-cancel-input.js";
import { parseBillEditExpected, readBillEditState } from "./bill-editing.js";
import { approverToCheck } from "./adjustments-api.js";
import { requestLocale } from "./login-locale.js";
import { invalid } from "./bill-allocation.js";
import { billsHoldingMoney } from "./bill-payment-rows.js";
import { hasStoredLines } from "./stored-order-lines.js";
import { hasInvoice } from "./sent-order-open.js";
import { abandonBill } from "./settle-empty-bill.js";
import { afterStaffChange } from "./after-staff-change.js";
import { asObject, submissionIdOf } from "./bill-payments-api.js";
import { assertDeviceStillProven, assertProfileAction } from "./device-session.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { readLineCancellations } from "./line-service-state.js";
import { cancelItem, type CancelItemAsk } from "./line-cancel.js";
import type { Logger } from "./logger.js";
import { replayPrepayMadeHere, sendingCfg } from "./made-here.js";
import { partyFamily, partyRevision } from "./parties.js";
import { readFamilyBills } from "./party-close.js";
import {
  freeItemRefund,
  freeItemsLeft,
  lastPaidDishes,
  readBillFiling,
  refundValueIn,
  rowRefundValueIn,
  rowRefundsIn,
  shareHoldersIn,
} from "./cancellation-refund-value.js";
import {
  overrideToCheck,
  withCheck,
  withCheckUnder,
  withPinCheckAhead,
} from "./pin-check-ahead.js";
import { requestCfg } from "./request-config.js";
import { overridePinAttempts, requireRevision } from "./till-request-fields.js";
import { type Run } from "./till-api-errors.js";
import { type TillApiDeps } from "./till-api-deps.js";
import { assertStillSignedIn, requireSession } from "./till-session.js";
import { checkZones, orderZoneCondition } from "./zone-access.js";
import { saleDepsOf } from "./working-order-context.js";
import "./errors.js";

export async function admittedSession(
  tx: Transaction,
  session: Awaited<ReturnType<typeof requireSession>>,
) {
  await assertStillSignedIn(tx, session);
  const device = await assertDeviceStillProven(tx, { device: session.device, tokenHash: null });
  assertProfileAction(device, "take-orders");
  if (!(await canUseDeviceProfile(tx, device.deviceProfileId, session.personId)))
    throw new AppError("device_profile.not_admitted", {});
  return { ...session, device };
}

/** Runs `cancel`, handing it {@link afterStaffChange}. */
export async function cancelCompletingBill<T>(
  tx: Transaction,
  deps: {
    partyId: string | null;
    fiscal: Parameters<typeof afterStaffChange>[1];
    cfg: Parameters<typeof afterStaffChange>[2];
  },
  cancel: (complete: (billId: string) => Promise<null>) => Promise<T>,
): Promise<T> {
  return cancel(async (billId) => {
    await afterStaffChange(tx, deps.fiscal, deps.cfg, billId);
    await replayPrepayMadeHere(tx, deps.cfg, billId);
    if (
      !(await hasStoredLines(tx, billId)) &&
      !(await hasInvoice(tx, billId)) &&
      (await unansweredCopiedBillRefusal(tx, [billId])) === null &&
      !(await billsHoldingMoney(tx, [billId])).has(billId)
    ) {
      const edit = await readBillEditState(tx, billId);
      if (edit.draftId === null && edit.editorId === null) {
        // Staff can replace the wrong first dish on the same bill without reseating the table.
        if (deps.partyId !== null) {
          const bills = await readFamilyBills(tx, await partyFamily(tx, deps.partyId));
          if (!bills.some((b) => b.id !== billId && b.status === "open")) return null;
        }
        await abandonBill(tx, billId);
      }
    }
    return null;
  });
}

async function makeNowCancellations(
  tx: Transaction,
  profileId: string,
  asked: ReadonlyMap<string, number>,
) {
  if (asked.size === 0) return [];
  const lineIds = [...asked.keys()];
  const lines = await tx
    .select({
      lineId: workingOrderLines.id,
      orderId: workingOrderLines.workingOrderId,
      quantity: workingOrderLines.quantity,
    })
    .from(workingOrderLines)
    .where(inArray(workingOrderLines.id, lineIds));
  const found = new Set(lines.map(({ lineId }) => lineId));
  const counts = await readLineCancellations(tx, [...found]);
  const cancelled = lines.filter(({ lineId, quantity }) => (counts.get(lineId) ?? 0) >= quantity);
  const missing = lineIds.filter((id) => !found.has(id));
  const needEvents = [...missing, ...cancelled.map(({ lineId }) => lineId)];
  const removed =
    needEvents.length === 0
      ? []
      : await tx
          .select({
            lineId: orderEvents.lineId,
            orderId: orderEvents.fromOrderId,
            detail: orderEvents.detail,
          })
          .from(orderEvents)
          .where(
            and(eq(orderEvents.kind, "dish.cancelled"), inArray(orderEvents.lineId, needEvents)),
          );
  const candidates = [...cancelled, ...removed];
  if (candidates.length === 0) return [];
  const inZones = await orderZoneCondition(tx, profileId);
  const orders = await tx
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .where(
      and(
        inArray(workingOrders.id, [
          ...new Set(candidates.flatMap(({ orderId }) => (orderId === null ? [] : [orderId]))),
        ]),
        inZones?.(sql`${workingOrders.id}`),
      ),
    );
  const visible = new Set(orders.map(({ id }) => id));
  const removedByLine = new Map<string, { total: number; before: number }>();
  for (const { lineId, orderId, detail } of removed) {
    if (lineId === null || orderId === null || !visible.has(orderId)) continue;
    const { voidedQuantity, quantityBeforeVoid } = detail;
    if (typeof voidedQuantity !== "number") continue;
    const known = removedByLine.get(lineId) ?? { total: 0, before: 0 };
    known.total += voidedQuantity;
    if (typeof quantityBeforeVoid === "number")
      known.before = Math.max(known.before, quantityBeforeVoid);
    removedByLine.set(lineId, known);
  }
  const fullyVoided = (lineId: string, keptCharge: number) => {
    const recorded = removedByLine.get(lineId);
    // A retried Send can first show a card after an earlier removal reduced its quantity.
    const required = Math.max(asked.get(lineId)!, recorded?.before ?? 0);
    return keptCharge + (recorded?.total ?? 0) >= required;
  };
  return [
    ...cancelled
      .filter(
        ({ lineId, orderId }) =>
          visible.has(orderId) && fullyVoided(lineId, counts.get(lineId) ?? 0),
      )
      .map(({ lineId }) => lineId),
    ...missing.filter((lineId) => fullyVoided(lineId, 0)),
  ];
}

function parseAsk(body: Record<string, unknown>, counter: boolean): CancelItemAsk {
  const outcome = parseOutcome(body);
  const preparationStarted = parseFlag(body, "preparationStarted");
  const refundHandoff = parseFlag(body, "refundHandoff");
  if (refundHandoff === true && outcome !== "keep_charge") throw invalid("refundHandoff");
  if (typeof body.quantity !== "string") throw invalid("quantity");
  const note = parseNote(body);
  const approver = parseApprover(body);
  const reasonId = parseReasonId(body);
  const lineIds = parseLineIds(body);
  const withFree = parseWithFree(body.withFree);
  const expectedContext = parseCancellationContext(body.expectedContext);
  if (refundHandoff === true && expectedContext.billStatus !== "settled")
    throw invalid("refundHandoff");
  if (
    outcome === "remove_charge" &&
    (expectedContext.stage === "started" || preparationStarted === true) &&
    reasonId === undefined
  )
    throw invalid("reasonId");
  return {
    quantity: body.quantity,
    expectedEdit: counter ? null : parseBillEditExpected(body.expectedEdit),
    outcome,
    refundHandoff,
    preparationStarted,
    ...(counter
      ? {}
      : {
          expectedPartyRevision: requireRevision(
            body.expectedPartyRevision,
            "expectedPartyRevision",
          ),
        }),
    expectedBillRevision: requireRevision(body.expectedBillRevision, "expectedBillRevision"),
    expectedContext,
    ...(lineIds === undefined ? {} : { lineIds }),
    ...(withFree === undefined ? {} : { withFree }),
    submissionId: submissionIdOf(body),
    reasonId,
    note,
    approver,
  };
}

export function mountLineCancelApi(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  run: Run,
  pinThrottle: PinThrottle,
): void {
  const fiscal = saleDepsOf(deps, log);
  const cancellationPaths = [
    "/api/parties/:id/lines/:lineId/cancellation",
    "/api/working-orders/:id/lines/:lineId/cancellation",
  ];
  const cancelItemPaths = [
    "/api/parties/:id/lines/:lineId/cancel-item",
    "/api/working-orders/:id/lines/:lineId/cancel-item",
  ];
  app.get("/api/make-now/cancellations", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders", passive: true });
      const supplied = c.req.queries("lineIds") ?? [];
      if (supplied.length > 50) throw invalid("lineIds");
      const lineIds = supplied.map((id) => requireBodyUuid(id, "lineIds").toLowerCase());
      const quantities = c.req.queries("quantities") ?? [];
      if (quantities.length !== lineIds.length) throw invalid("quantities");
      const asked = new Map<string, number>();
      for (const [index, lineId] of lineIds.entries()) {
        const quantity = quantities[index]!;
        if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/.test(quantity)) throw invalid("quantities");
        const count = stringToThousandths(quantity);
        if (count <= 0) throw invalid("quantities");
        asked.set(lineId, Math.max(count, asked.get(lineId) ?? 0));
      }
      const cancelledLineIds = await withTransaction(deps.db, async (tx) => {
        const current = await admittedSession(tx, session);
        return makeNowCancellations(tx, current.device.deviceProfileId, asked);
      });
      return c.json({ cancelledLineIds });
    }),
  );
  app.on("GET", cancellationPaths, (c) =>
    run(c, log, async () => {
      const counter = c.req.path.startsWith("/api/working-orders/");
      const session = await requireSession(deps, c, { action: "take-orders", passive: true });
      const id = requireBodyUuid(
        c.req.param("id"),
        counter ? "workingOrderId" : "partyId",
      ).toLowerCase();
      const target = counter ? { billId: id } : id;
      const lineId = requireBodyUuid(c.req.param("lineId"), "lineId").toLowerCase();
      const lineIds = c.req
        .queries("lineIds")
        ?.map((id) => requireBodyUuid(id, "lineIds").toLowerCase());
      const answer = await withTransaction(deps.db, async (tx) => {
        const current = await admittedSession(tx, session);
        await checkZones(tx, current, [counter ? { orderId: id } : { partyId: id }]);
        const context = await readCancellationContext(tx, target, lineId, lineIds);
        const [bill] = await tx
          .select({ id: workingOrders.id, revision: workingOrders.revision })
          .from(workingOrderLines)
          .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
          .where(eq(workingOrderLines.id, lineId));
        const [sale] = await tx
          .select({ id: sales.id })
          .from(sales)
          .where(eq(sales.workingOrderId, bill!.id));
        const filing =
          context.billStatus === "settled" && sale !== undefined
            ? await readBillFiling(tx, bill!.id, sale.id)
            : undefined;
        const refundValue =
          filing === undefined
            ? undefined
            : lineIds === undefined
              ? refundValueIn(filing, lineId)
              : rowRefundValueIn(filing, lineIds);
        const alreadyRefunded =
          filing !== undefined &&
          !counter &&
          lineIds === undefined &&
          c.req.query("finish") === "true"
            ? await alreadyRefundedOnDish(tx, sale!.id, lineId, filing)
            : undefined;
        const rowRefunds =
          filing === undefined || lineIds === undefined
            ? undefined
            : rowRefundsIn(filing, lineIds, await readLineCancellations(tx, lineIds));
        const holders =
          filing === undefined ? { free: [], paid: [] } : await shareHoldersIn(tx, filing);
        const subject = lineIds ?? [lineId];
        const givenFree = holders.free.some(({ line }) => subject.includes(line.id));
        const back = lastPaidDishes(holders.paid);
        const last = back.size > 0 && [...back.keys()].every((id) => subject.includes(id));
        const free = givenFree || !last ? [] : freeItemsLeft(holders.free);
        const units = await readStaffDishUnits(
          tx,
          free.map(({ line }) => line),
        );
        const withFree = free.map(({ line, value, cancelled }) => ({
          ...units.get(line.id),
          lineId: line.id,
          name: staffPresentationName(line),
          quantity: thousandthsToDecimal(line.quantity - cancelled),
          refundAmount: freeItemRefund({ line, value, cancelled }),
          ...(line.servedQuantity > 0 ? { served: true } : {}),
        }));
        return {
          context,
          revision: counter ? bill!.revision : await partyRevision(tx, id),
          billRevision: bill!.revision,
          billId: bill!.id,
          ...(sale === undefined ? {} : { saleId: sale.id }),
          ...(refundValue === undefined ? {} : { refundValue }),
          ...(alreadyRefunded === undefined ? {} : { alreadyRefunded }),
          ...(rowRefunds === undefined ? {} : { rowRefunds }),
          ...(givenFree ? { givenFree: true, comesBackWith: [...back.keys()] } : {}),
          ...(withFree.length > 0 && { withFree }),
        };
      });
      return c.json(answer);
    }),
  );

  app.on("POST", cancelItemPaths, (c) =>
    run(c, log, async () => {
      const counter = c.req.path.startsWith("/api/working-orders/");
      const session = await requireSession(deps, c, { action: "take-orders" });
      const id = requireBodyUuid(
        c.req.param("id"),
        counter ? "workingOrderId" : "partyId",
      ).toLowerCase();
      const target = counter ? { billId: id } : id;
      const lineId = requireBodyUuid(c.req.param("lineId"), "lineId").toLowerCase();
      const body = asObject(await readRawJsonBody<unknown>(c));
      const ask = parseAsk(body, counter);
      const attempts = overridePinAttempts(pinThrottle, session.deviceId);
      const [line] = await deps.db
        .select({ billId: workingOrderLines.workingOrderId })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.id, lineId));
      const toCheck =
        ask.refundHandoff === true
          ? await overrideToCheck(
              deps.db,
              { sessionId: session.sessionId, permission: "sale.refund" },
              ask.approver,
            )
          : ask.outcome === "remove_charge" && ask.expectedContext.billStatus === "settled"
            ? ask.approver
            : ask.outcome !== "remove_charge" ||
                (ask.expectedContext.stage !== "started" && ask.preparationStarted !== true) ||
                line === undefined
              ? undefined
              : await approverToCheck(
                  deps.db,
                  {
                    orderId: line.billId,
                    expectedEdit: ask.expectedEdit,
                    expectedRevision: ask.expectedBillRevision,
                    lineId,
                    ...(ask.lineIds === undefined ? {} : { lineIds: ask.lineIds }),
                    reasonId: ask.reasonId!,
                    action: "cancel",
                    quantity: ask.quantity,
                    note: ask.note ?? null,
                    operatorId: session.personId,
                  },
                  ask.approver,
                  requestLocale(c, deps),
                );
      const answer = await withPinCheckAhead(deps.db, toCheck, attempts, (checked) =>
        withIssuanceTransaction(
          deps.db,
          async (tx) => {
            const current = await admittedSession(tx, session);
            const cfg = sendingCfg(requestCfg(deps.cfg, current), c, current.device);
            await checkZones(tx, current, [counter ? { orderId: id } : { partyId: id }]);
            const refund =
              ask.refundHandoff === true
                ? await authorize(
                    tx,
                    {
                      sessionId: session.sessionId,
                      permission: "sale.refund",
                      override: withCheck(ask.approver, checked),
                    },
                    attempts,
                  )
                : undefined;
            const approver = withCheckUnder(ask.approver, checked, attempts);
            return cancelCompletingBill(
              tx,
              { fiscal, cfg, partyId: counter ? null : id },
              (completeAdjustment) =>
                cancelItem(
                  tx,
                  cfg,
                  target,
                  lineId,
                  {
                    ...ask,
                    admission: deps.admission,
                    approver,
                    refundApprovedBy: refund?.viaOverride === true ? refund.authorizedBy : null,
                  },
                  session.personId,
                  deps.attendance === undefined
                    ? undefined
                    : { recorder: deps.attendance, clock: deps.clock },
                  {
                    fallbackLocale: requestLocale(c, deps),
                    reopen: (billId, selected) =>
                      reopenForCancellation(
                        tx,
                        cfg,
                        { fiscal, sessionId: session.sessionId },
                        billId,
                        session.personId,
                        { expectedBillRevision: ask.expectedBillRevision, approver },
                        selected,
                      ),
                    completeAdjustment: async (billId) => {
                      if (ask.expectedContext.billStatus === "settled")
                        await readFinishMoney(tx, billId);
                      return completeAdjustment(billId);
                    },
                  },
                ),
            );
          },
          log,
        ),
      );
      return c.json(answer);
    }),
  );
}
