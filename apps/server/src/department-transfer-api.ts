import { readStaffDishUnits, staffUnitColumns } from "./staff-unit-names.js";
import { and, asc, eq, gt } from "drizzle-orm";
import type { Hono } from "hono";
import {
  collectionSchedule,
  withTransaction,
  workingOrders,
  workingOrderLines,
  ticketItems,
  kitchenStations,
  type Transaction,
  type Database,
} from "@waitron/db";
import { authorize, canUseDeviceProfile, persons } from "@waitron/identity";
import { readRawJsonBody } from "@waitron/server-kit";
import { AppError, isUuid, centsToDecimal, thousandthsToDecimal } from "@waitron/shared";
import { asObject } from "./bill-payments-api.js";
import { assertDeviceStillProven, assertProfileAction } from "./device-session.js";
import { VENUE_SERVICE } from "./modules.js";
import type { Logger } from "./logger.js";
import {
  moveCommand,
  parseClosedZoneConfirmation,
  requireRevision,
} from "./till-request-fields.js";
import { type Run } from "./till-api-errors.js";
import { type TillApiDeps } from "./till-api-deps.js";
import { requireSession } from "./till-session.js";
import { checkKitchenOrderZone, checkZones, inScope, readZoneScope } from "./zone-access.js";
import { readOrderStateCounts, type OrderStateCounts } from "./order-state-counts.js";
import { firedQuantity } from "./kitchen-ticket-state.js";
import { holderOf, partyRevision, readDeferredBillIds } from "./parties.js";
import { moveBill, previewBillMoveAllergy } from "./move-bill.js";
import { readBillEditState, readPartyBillIds } from "./bill-editing.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { sendingCfg } from "./made-here.js";
import { requestCfg } from "./request-config.js";
import { refuseTakenOff } from "./floor-today-table.js";
import { heldDishes } from "./day-close-held.js";
import { closedBillMoney } from "./closed-bill-money.js";
import { kitchenFoodToCome } from "./move-paid-bill.js";
import { refusePendingPartPayment, refuseRefundInProgress } from "./working-order-edit-state.js";
import "./errors.js";

async function checkPaidCounter(tx: Transaction, tabId: string) {
  await refuseRefundInProgress(tx, [tabId]);
  await refusePendingPartPayment(tx, [tabId], "any");
  const [collection] = await tx
    .select({ id: collectionSchedule.orderId })
    .from(collectionSchedule)
    .where(eq(collectionSchedule.orderId, tabId));
  if (
    collection ||
    (await readDeferredBillIds(tx, [tabId])).has(tabId) ||
    (await closedBillMoney(tx, [tabId])).get(tabId)?.owed !== 0 ||
    !(await kitchenFoodToCome(tx, tabId)) ||
    (await heldDishes(tx, tabId)).size > 0
  )
    throw new AppError("department_transfer.tab_unavailable", { tabId });
}

function uuid(value: unknown, field: string): string {
  if (typeof value !== "string" || !isUuid(value))
    throw new AppError("management.request_invalid", { field });
  return value.toLowerCase();
}

async function monitoringActor(
  tx: Database | Transaction,
  session: Awaited<ReturnType<typeof requireSession>>,
) {
  await authorize(tx, { sessionId: session.sessionId, permission: "payment.take" });
  const [person] = await tx
    .select({ status: persons.status })
    .from(persons)
    .where(eq(persons.id, session.personId));
  if (person?.status !== "active")
    throw new AppError("person.suspended", { personId: session.personId });
  const device = await assertDeviceStillProven(tx, { device: session.device, tokenHash: null });
  assertProfileAction(device, "take-orders");
  if (!(await canUseDeviceProfile(tx, device.deviceProfileId, session.personId)))
    throw new AppError("device_profile.not_admitted", {});
  const scope = await VENUE_SERVICE.readProfileZones(tx, device.deviceProfileId);
  if (scope.departmentId === null) return null;
  return {
    departmentId: scope.departmentId,
    personId: session.personId,
    profileId: device.deviceProfileId,
    device,
  };
}

async function actor(tx: Transaction, session: Awaited<ReturnType<typeof requireSession>>) {
  const result = await monitoringActor(tx, session);
  if (result === null) throw new AppError("department_transfer.not_allowed", {});
  return result;
}

interface TransferRow {
  tabId: string;
  currentDepartmentId?: string;
}

/**
 * A sent row keeps showing after another department took the tab, so it carries counts only while
 * the tab is still the viewer's department's and in the viewer's zones, or in none. Incoming rows
 * always may.
 */
async function withCounts<T extends TransferRow>(
  tx: Transaction,
  rows: readonly T[],
  viewer: { departmentId: string; profileId: string } | "receiver",
): Promise<(T & { counts?: OrderStateCounts })[]> {
  if (rows.length === 0) return [];
  let visible: (row: T) => boolean = () => true;
  if (viewer !== "receiver") {
    const scope = await readZoneScope(tx, viewer.profileId);
    const zones = await VENUE_SERVICE.findOrderZones(
      tx,
      rows.map((row) => row.tabId),
    );
    const paid = await VENUE_SERVICE.paidTransferDestinations(tx, [...zones.keys()]);
    visible = (row) =>
      row.currentDepartmentId === viewer.departmentId &&
      inScope(scope, paid.get(row.tabId)?.zoneId ?? zones.get(row.tabId));
  }
  const counts = await readOrderStateCounts(tx, [
    ...new Set(rows.filter(visible).map((row) => row.tabId)),
  ]);
  return rows.map((row) => {
    const tab = visible(row) ? counts.get(row.tabId) : undefined;
    return tab === undefined ? row : { ...row, counts: tab };
  });
}

async function tableMove(tx: Transaction, tabId: string, tableId: string, operatorId: string) {
  await refuseTakenOff(tx, [tableId]);
  if (await isReopenedIn(tx, null, tabId))
    throw new AppError("department_transfer.structure_unsupported", { tabId });
  const otherPartyId = await holderOf(tx, tableId);
  const bills = otherPartyId === null ? [] : await readPartyBillIds(tx, [otherPartyId]);
  const expectedEdits = [];
  for (const id of [tabId, ...bills].sort()) expectedEdits.push(await readBillEditState(tx, id));
  return {
    partyId: null,
    otherPartyId,
    expectedOtherPartyRevision:
      otherPartyId === null ? undefined : await partyRevision(tx, otherPartyId),
    expectedEdits,
    operatorId,
  };
}

export function mountDepartmentTransferApi(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  run: Run,
): void {
  app.get("/api/department-transfers/destinations", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const destinations = await withTransaction(deps.db, async (tx) => {
        const sender = await actor(tx, session);
        return VENUE_SERVICE.listDepartmentTransferDestinations(tx, sender);
      });
      return c.json({ destinations });
    }),
  );
  app.get("/api/department-transfers/incoming", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const requests = await withTransaction(deps.db, async (tx) => {
        const receiver = await monitoringActor(tx, session);
        if (receiver === null) return null;
        const rows = await VENUE_SERVICE.listIncomingDepartmentTransfers(tx, receiver);
        return rows === null ? null : withCounts(tx, rows, "receiver");
      });
      return c.json(
        requests === null
          ? { receiving: false, count: 0, requests: [] }
          : { receiving: true, count: requests.length, requests },
      );
    }),
  );
  app.get("/api/working-orders/:id/department-transfers", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const tabId = uuid(c.req.param("id"), "tabId");
      const requests = await withTransaction(deps.db, async (tx) => {
        const sender = await monitoringActor(tx, session);
        if (sender === null) return [];
        const rows = await VENUE_SERVICE.listSentDepartmentTransfers(tx, tabId, sender);
        const context =
          (await VENUE_SERVICE.paidTransferDestinations(tx, [tabId])).get(tabId) ??
          (await VENUE_SERVICE.getOrderContext(tx, tabId));
        if (context.departmentId === sender.departmentId)
          await checkKitchenOrderZone(tx, sender, tabId);
        // Resolution remains visible to the source after responsibility moves; `withCounts` then sends no counts.
        return withCounts(tx, rows, sender);
      });
      return c.json({ requests });
    }),
  );
  app.get("/api/department-transfers/sent", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const requests = await withTransaction(deps.db, async (tx) => {
        const sender = await monitoringActor(tx, session);
        if (sender === null) return [];
        const rows = await VENUE_SERVICE.listDepartmentSentTransfers(tx, sender);
        return withCounts(tx, rows, sender);
      });
      return c.json({ requests });
    }),
  );
  app.get("/api/department-transfers/:id", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const requestId = uuid(c.req.param("id"), "requestId");
      const detail = await withTransaction(deps.db, async (tx) => {
        const receiver = await actor(tx, session);
        const request = await VENUE_SERVICE.readIncomingDepartmentTransfer(tx, requestId, receiver);
        const [tab] = await tx
          .select({
            id: workingOrders.id,
            revision: workingOrders.revision,
            status: workingOrders.status,
            label: workingOrders.label,
            orderNumber: workingOrders.orderNumber,
            deliveryTableId: workingOrders.deliveryTableId,
          })
          .from(workingOrders)
          .where(eq(workingOrders.id, request.tabId));
        if (tab?.status === "settled") await checkPaidCounter(tx, tab.id);
        else if (tab === undefined || (tab.status !== "open" && tab.status !== "placed"))
          throw new AppError("department_transfer.tab_unavailable", { tabId: request.tabId });
        const storedLines = await tx
          .select({
            id: workingOrderLines.id,
            name: workingOrderLines.name,
            variantName: workingOrderLines.variantName,
            ...staffUnitColumns,
            quantity: workingOrderLines.quantity,
            unitPriceGross: workingOrderLines.unitPriceGross,
            note: workingOrderLines.note,
            parentLineId: workingOrderLines.parentLineId,
          })
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, request.tabId))
          .orderBy(asc(workingOrderLines.lineNo));
        const units = await readStaffDishUnits(tx, storedLines);
        const lines = storedLines.map((line) => ({
          id: line.id,
          name: line.name,
          variantName: line.variantName,
          note: line.note,
          parentLineId: line.parentLineId,
          ...units.get(line.id),
          quantity: thousandthsToDecimal(line.quantity),
          unitPriceGross: centsToDecimal(line.unitPriceGross),
        }));
        const outstandingWork = await tx
          .select({
            id: ticketItems.id,
            lineId: ticketItems.workingOrderLineId,
            stationId: ticketItems.stationId,
            stationName: kitchenStations.name,
            state: ticketItems.state,
            note: ticketItems.note,
            requestedAt: ticketItems.requestedAt,
            firedAt: ticketItems.firedAt,
            courseId: ticketItems.courseId,
          })
          .from(ticketItems)
          .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
          .leftJoin(kitchenStations, eq(kitchenStations.id, ticketItems.stationId))
          .where(
            and(
              eq(workingOrderLines.workingOrderId, request.tabId),
              eq(ticketItems.madeHere, false),
              gt(firedQuantity, workingOrderLines.servedQuantity),
            ),
          )
          .orderBy(asc(ticketItems.queuedAt), asc(workingOrderLines.lineNo), asc(ticketItems.id));
        return { request, tab, lines, outstandingWork };
      });
      return c.json(detail);
    }),
  );
  app.post("/api/working-orders/:id/department-transfers", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const tabId = uuid(c.req.param("id"), "tabId");
      const body = asObject(await readRawJsonBody<unknown>(c));
      const destinationId = uuid(body.destinationDepartmentId, "destinationDepartmentId");
      const result = await withTransaction(deps.db, async (tx) => {
        const sender = await actor(tx, session);
        await checkKitchenOrderZone(tx, sender, tabId);
        return VENUE_SERVICE.requestDepartmentTransfer(
          tx,
          tabId,
          destinationId,
          sender,
          checkPaidCounter,
        );
      });
      return c.json(result);
    }),
  );
  app.post("/api/department-transfers/:id/withdraw", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const requestId = uuid(c.req.param("id"), "requestId");
      const result = await withTransaction(deps.db, async (tx) => {
        const sender = await actor(tx, session);
        const request = await VENUE_SERVICE.readDepartmentTransfer(tx, requestId, sender);
        await checkKitchenOrderZone(tx, sender, request.tabId);
        return VENUE_SERVICE.withdrawDepartmentTransfer(tx, requestId, sender);
      });
      return c.json(result);
    }),
  );
  app.post("/api/department-transfers/:id/allergy-preview", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const requestId = uuid(c.req.param("id"), "requestId");
      const tableId = uuid(asObject(await readRawJsonBody<unknown>(c)).tableId, "tableId");
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          const receiver = await actor(tx, session);
          const { tabId } = await VENUE_SERVICE.readIncomingDepartmentTransfer(
            tx,
            requestId,
            receiver,
          );
          await checkZones(tx, receiver, [{ tableId }]);
          const command = await tableMove(tx, tabId, tableId, receiver.personId);
          const view = await previewBillMoveAllergy(tx, tabId, tableId, command, checkPaidCounter);
          return { ...view, expectedOtherPartyRevision: command.expectedOtherPartyRevision };
        }),
      );
    }),
  );
  app.post("/api/department-transfers/:id/accept", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const requestId = uuid(c.req.param("id"), "requestId");
      const body = asObject(await readRawJsonBody<unknown>(c));
      const tabRevision = requireRevision(body.revision);
      const zoneId = uuid(body.zoneId, "zoneId");
      const tableId =
        body.tableId === undefined || body.tableId === null ? null : uuid(body.tableId, "tableId");
      const result = await withTransaction(deps.db, async (tx) => {
        const receiver = await actor(tx, session);
        await checkZones(tx, receiver, [{ zoneId }]);
        const zoneConfirmation = parseClosedZoneConfirmation(body.closedZoneId, receiver.personId);
        const accepted = await VENUE_SERVICE.acceptDepartmentTransfer(tx, requestId, receiver, {
          checkPaid: checkPaidCounter,
          tabRevision,
          zoneId,
          tableId,
          zoneConfirmation,
        });
        if (tableId === null) return accepted;

        const { tabId } = accepted;
        const command = await tableMove(tx, tabId, tableId, receiver.personId);
        const move =
          body.allergy === undefined
            ? command
            : moveCommand(receiver.personId, {
                partyId: null,
                otherPartyId: body.otherPartyId,
                expectedOtherPartyRevision: body.expectedOtherPartyRevision,
                expectedEdits: command.expectedEdits,
                submissionId: requestId,
                allergy: body.allergy,
              });
        await moveBill(
          tx,
          sendingCfg(requestCfg(deps.cfg, session), c, session.device),
          tabId,
          { tableId },
          { ...move, zoneConfirmation, paidTransfer: true },
          deps.attendance === undefined
            ? undefined
            : { recorder: deps.attendance, clock: deps.clock },
        );
        return accepted;
      });
      return c.json(result);
    }),
  );
  app.post("/api/department-transfers/:id/decline", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const requestId = uuid(c.req.param("id"), "requestId");
      const body = asObject(await readRawJsonBody<unknown>(c));
      if (typeof body.reason !== "string" || !body.reason.trim())
        throw new AppError("department_transfer.reason_required", {});
      const reason = body.reason;
      const result = await withTransaction(deps.db, async (tx) => {
        const receiver = await actor(tx, session);
        return VENUE_SERVICE.declineDepartmentTransfer(tx, requestId, receiver, reason);
      });
      return c.json(result);
    }),
  );
}
