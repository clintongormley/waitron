import type {
  ClosedZoneConfirmation,
  DepartmentTransfer,
  DepartmentTransferActor,
  DepartmentTransferReceiver,
} from "@waitron/module";
import { and, asc, eq, gte, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import {
  departments,
  departmentTransferDestinations,
  departmentTransferRequests,
  readOrderPlaces,
  readVenueClock,
  tableInService,
  billPayments,
  refunds,
  sales,
  deviceProfiles,
  diningTables,
  floorZones,
  parties,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { businessDayStart } from "@waitron/reporting";
import { alias } from "drizzle-orm/sqlite-core";
import { AppError, partyTablesName } from "@waitron/shared";
import {
  assertDepartment,
  getOrderServiceContext,
  listServiceZones,
  retargetOrderServiceContext,
} from "./operations.js";
import { assertZoneTakesNewOrders } from "./zone-closed-times.js";
import { readProfileZones } from "./profile-access.js";
import "./errors.js";
export type { DepartmentTransferActor, DepartmentTransferReceiver } from "@waitron/module";

export interface DepartmentTransferSettings {
  departmentId: string;
  receivingProfileId: string | null;
  destinationDepartmentIds: string[];
}

export async function readDepartmentTransferSettings(
  tx: Transaction,
  departmentId: string,
): Promise<DepartmentTransferSettings> {
  await assertDepartment(tx, departmentId);
  const [desk] = await tx
    .select({ receivingProfileId: departments.transferDeskProfileId })
    .from(departments)
    .where(eq(departments.id, departmentId));
  const destinations = await tx
    .select()
    .from(departmentTransferDestinations)
    .where(eq(departmentTransferDestinations.sourceDepartmentId, departmentId))
    .orderBy(asc(departmentTransferDestinations.destinationDepartmentId));
  return {
    departmentId,
    receivingProfileId: desk?.receivingProfileId ?? null,
    destinationDepartmentIds: destinations.map((row) => row.destinationDepartmentId),
  };
}

async function recordedDepartment(tx: Transaction, departmentId: string) {
  const [row] = await tx
    .select({ id: departments.id })
    .from(departments)
    .where(eq(departments.id, departmentId));
  if (row === undefined) throw new AppError("department.not_found", { departmentId });
}

async function activeDepartment(tx: Transaction, departmentId: string) {
  const [row] = await tx
    .select({ id: departments.id })
    .from(departments)
    .where(and(eq(departments.id, departmentId), eq(departments.active, true)));
  if (row === undefined) throw new AppError("department.not_found", { departmentId });
}

async function usableProfile(tx: Transaction, departmentId: string, profileId: string) {
  const [profile] = await tx
    .select({ formFactor: deviceProfiles.formFactor })
    .from(deviceProfiles)
    .where(and(eq(deviceProfiles.id, profileId), isNull(deviceProfiles.retiredAt)));
  if (profile === undefined || profile.formFactor === "kds") return false;
  const scope = await readProfileZones(tx, profileId);
  return (
    scope.departmentId === departmentId &&
    scope.allowedZoneIds !== null &&
    scope.allowedZoneIds.length > 0
  );
}

export async function listDepartmentTransferProfiles(
  tx: Transaction,
  departmentId: string,
): Promise<{ id: string; name: string }[]> {
  await activeDepartment(tx, departmentId);
  const profiles = await tx
    .select({ id: deviceProfiles.id, name: deviceProfiles.name })
    .from(deviceProfiles)
    .where(isNull(deviceProfiles.retiredAt))
    .orderBy(asc(deviceProfiles.name), asc(deviceProfiles.id));
  const choices: { id: string; name: string }[] = [];
  for (const profile of profiles) {
    if (await usableProfile(tx, departmentId, profile.id)) choices.push(profile);
  }
  return choices;
}

export async function setDepartmentTransferSettings(
  tx: Transaction,
  departmentId: string,
  input: Omit<DepartmentTransferSettings, "departmentId">,
): Promise<void> {
  await activeDepartment(tx, departmentId);
  if (
    input.receivingProfileId !== null &&
    !(await usableProfile(tx, departmentId, input.receivingProfileId))
  )
    throw new AppError("department_transfer.settings_invalid", { field: "receivingProfileId" });
  const destinationIds = [...new Set(input.destinationDepartmentIds)];
  for (const destinationId of destinationIds) {
    const [destination] = await tx
      .select({ id: departments.id })
      .from(departments)
      .where(and(eq(departments.id, destinationId), eq(departments.active, true)));
    if (destinationId === departmentId || destination === undefined)
      throw new AppError("department_transfer.settings_invalid", {
        field: "destinationDepartmentIds",
      });
  }
  await tx
    .update(departments)
    .set({ transferDeskProfileId: input.receivingProfileId })
    .where(eq(departments.id, departmentId));
  await tx
    .delete(departmentTransferDestinations)
    .where(eq(departmentTransferDestinations.sourceDepartmentId, departmentId));
  if (destinationIds.length > 0)
    await tx.insert(departmentTransferDestinations).values(
      destinationIds.map((destinationDepartmentId) => ({
        sourceDepartmentId: departmentId,
        destinationDepartmentId,
      })),
    );
}

// A table acceptance stops directing pickup when the bill leaves the party. It also
// supersedes any earlier counter acceptance, so discard it only after ordering the rows.
export async function paidTransferDestinations(tx: Transaction, ids: readonly string[]) {
  const destinations = new Map<string, { departmentId: string; zoneId: string }>();
  if (!ids.length) return destinations;
  const r = departmentTransferRequests;
  const rows = await tx
    .select({
      id: r.tabId,
      departmentId: r.destinationDepartmentId,
      zoneId: r.destinationZoneId,
      partyId: workingOrders.partyId,
      start: floorZones.orderStart,
    })
    .from(r)
    .innerJoin(floorZones, eq(floorZones.id, r.destinationZoneId))
    .innerJoin(workingOrders, eq(workingOrders.id, r.tabId))
    .innerJoin(sales, eq(sales.workingOrderId, r.tabId))
    .where(
      and(
        inArray(r.tabId, [...ids]),
        eq(r.status, "accepted"),
        gte(r.resolvedAt, workingOrders.settledAt),
        // A discount can close the bill after the last payment.
        gte(r.resolvedAt, sales.issuedAt),
        eq(workingOrders.status, "settled"),
      ),
    )
    .orderBy(sql`${r}.rowid`);
  for (const { id, departmentId, zoneId, partyId, start } of rows) {
    if (partyId === null && start !== "counter") destinations.delete(id);
    else if (zoneId !== null) destinations.set(id, { departmentId, zoneId });
  }
  return destinations;
}

async function transferContext(tx: Transaction, id: string) {
  return (await paidTransferDestinations(tx, [id])).get(id) ?? getOrderServiceContext(tx, id);
}

export async function requestDepartmentTransfer(
  tx: Transaction,
  tabId: string,
  destinationDepartmentId: string,
  sender: DepartmentTransferActor,
  checkPaid?: (tx: Transaction, tabId: string) => Promise<void>,
) {
  const [tab] = await tx
    .select({ status: workingOrders.status, partyId: workingOrders.partyId })
    .from(workingOrders)
    .where(eq(workingOrders.id, tabId));
  if (tab?.status === "settled" && checkPaid) await checkPaid(tx, tabId);
  else if (tab === undefined || (tab.status !== "open" && tab.status !== "placed"))
    throw new AppError("department_transfer.tab_unavailable", { tabId });
  if (tab.partyId !== null) {
    const { rows } = await tx.execute<{ state: string }>(sql`
      with recursive family(id, state, merged_into_party_id) as (
        select id, state, merged_into_party_id from ${parties} where id = ${tab.partyId}
        union
        select p.id, p.state, p.merged_into_party_id from ${parties} p
        join family f on p.id = f.merged_into_party_id
      )
      select state from family where merged_into_party_id is null
    `);
    if (rows[0]?.state !== "open")
      throw new AppError("department_transfer.tab_unavailable", { tabId });
    throw new AppError("department_transfer.structure_unsupported", { tabId });
  }
  const context = await transferContext(tx, tabId);
  if (context.departmentId !== sender.departmentId)
    throw new AppError("department_transfer.not_allowed", {});
  await activeDepartment(tx, context.departmentId);
  await activeDepartment(tx, destinationDepartmentId);
  const [direction] = await tx
    .select()
    .from(departmentTransferDestinations)
    .where(
      and(
        eq(departmentTransferDestinations.sourceDepartmentId, context.departmentId),
        eq(departmentTransferDestinations.destinationDepartmentId, destinationDepartmentId),
      ),
    );
  if (direction === undefined) throw new AppError("department_transfer.not_allowed", {});
  const [desk] = await tx
    .select({ receivingProfileId: departments.transferDeskProfileId })
    .from(departments)
    .where(eq(departments.id, destinationDepartmentId));
  if (
    desk?.receivingProfileId == null ||
    !(await usableProfile(tx, destinationDepartmentId, desk.receivingProfileId))
  )
    throw new AppError("department_transfer.desk_unavailable", {
      departmentId: destinationDepartmentId,
    });
  const [pending] = await tx
    .select({ id: departmentTransferRequests.id })
    .from(departmentTransferRequests)
    .where(
      and(
        eq(departmentTransferRequests.tabId, tabId),
        eq(departmentTransferRequests.status, "pending"),
      ),
    );
  if (pending !== undefined) throw new AppError("department_transfer.pending", { tabId });
  const [request] = await tx
    .insert(departmentTransferRequests)
    .values({
      tabId,
      sourceDepartmentId: context.departmentId,
      destinationDepartmentId,
      senderId: sender.personId,
    })
    .returning();
  return request!;
}

export async function listDepartmentTransfers(tx: Transaction, destinationDepartmentId: string) {
  await assertDepartment(tx, destinationDepartmentId);
  return tx
    .select()
    .from(departmentTransferRequests)
    .where(
      and(
        eq(departmentTransferRequests.destinationDepartmentId, destinationDepartmentId),
        eq(departmentTransferRequests.status, "pending"),
      ),
    )
    .orderBy(asc(departmentTransferRequests.createdAt), asc(departmentTransferRequests.id));
}

export async function readDepartmentTransfer(
  tx: Transaction,
  requestId: string,
  sender: DepartmentTransferActor,
) {
  const [request] = await tx
    .select()
    .from(departmentTransferRequests)
    .where(eq(departmentTransferRequests.id, requestId));
  if (request === undefined) throw new AppError("department_transfer.not_found", { requestId });
  await recordedDepartment(tx, request.sourceDepartmentId);
  if (request.status === "pending") await assertDepartment(tx, request.sourceDepartmentId);
  if (request.sourceDepartmentId !== sender.departmentId)
    throw new AppError("department_transfer.not_allowed", {});
  return request;
}

export async function withdrawDepartmentTransfer(
  tx: Transaction,
  requestId: string,
  sender: DepartmentTransferActor,
) {
  const [request] = await tx
    .select()
    .from(departmentTransferRequests)
    .where(eq(departmentTransferRequests.id, requestId));
  if (request === undefined) throw new AppError("department_transfer.not_found", { requestId });
  await assertDepartment(tx, request.sourceDepartmentId);
  if (request.sourceDepartmentId !== sender.departmentId)
    throw new AppError("department_transfer.not_allowed", {});
  if (request.status !== "pending")
    throw new AppError("department_transfer.not_pending", { requestId });
  const [withdrawn] = await tx
    .update(departmentTransferRequests)
    .set({
      status: "withdrawn",
      resolvedBy: sender.personId,
      resolvedAt: new Date().toISOString(),
      revision: sql`${departmentTransferRequests.revision} + 1`,
    })
    .where(
      and(
        eq(departmentTransferRequests.id, requestId),
        eq(departmentTransferRequests.status, "pending"),
      ),
    )
    .returning();
  return withdrawn!;
}

async function pendingRequest(tx: Transaction, requestId: string) {
  const [request] = await tx
    .select()
    .from(departmentTransferRequests)
    .where(eq(departmentTransferRequests.id, requestId));
  if (request === undefined) throw new AppError("department_transfer.not_found", { requestId });
  await assertDepartment(tx, request.destinationDepartmentId);
  if (request.status !== "pending")
    throw new AppError("department_transfer.not_pending", { requestId });
  return request;
}

async function receives(
  tx: Transaction,
  departmentId: string,
  receiver: DepartmentTransferReceiver,
): Promise<boolean> {
  const [desk] = await tx
    .select({ receivingProfileId: departments.transferDeskProfileId })
    .from(departments)
    .where(eq(departments.id, departmentId));
  return (
    receiver.departmentId === departmentId &&
    desk?.receivingProfileId === receiver.profileId &&
    (await usableProfile(tx, departmentId, receiver.profileId))
  );
}

async function checkReceiver(
  tx: Transaction,
  departmentId: string,
  receiver: DepartmentTransferReceiver,
) {
  if (!(await receives(tx, departmentId, receiver)))
    throw new AppError("department_transfer.not_allowed", {});
}

async function resolveRequest(
  tx: Transaction,
  requestId: string,
  receiver: DepartmentTransferActor,
  values: { status: "accepted" | "declined"; destinationZoneId?: string; reason?: string },
) {
  const [resolved] = await tx
    .update(departmentTransferRequests)
    .set({
      ...values,
      resolvedBy: receiver.personId,
      resolvedAt: new Date().toISOString(),
      revision: sql`${departmentTransferRequests.revision} + 1`,
    })
    .where(
      and(
        eq(departmentTransferRequests.id, requestId),
        eq(departmentTransferRequests.status, "pending"),
      ),
    )
    .returning();
  if (resolved === undefined) throw new AppError("department_transfer.not_pending", { requestId });
  return resolved;
}

export async function acceptDepartmentTransfer(
  tx: Transaction,
  requestId: string,
  receiver: DepartmentTransferReceiver,
  input: {
    checkPaid?: (tx: Transaction, tabId: string) => Promise<void>;
    tabRevision: number;
    zoneId: string;
    tableId: string | null;
    zoneConfirmation?: ClosedZoneConfirmation;
  },
) {
  const request = await pendingRequest(tx, requestId);
  await checkReceiver(tx, request.destinationDepartmentId, receiver);
  const [tab] = await tx.select().from(workingOrders).where(eq(workingOrders.id, request.tabId));
  if (tab?.status === "settled" && input.checkPaid) await input.checkPaid(tx, tab.id);
  else if (tab === undefined || (tab.status !== "open" && tab.status !== "placed"))
    throw new AppError("department_transfer.tab_unavailable", { tabId: request.tabId });
  if (tab.revision !== input.tabRevision)
    throw new AppError("working_order.out_of_date", {
      workingOrderId: tab.id,
      revision: tab.revision,
    });
  const context = await transferContext(tx, tab.id);
  if (context.departmentId !== request.sourceDepartmentId)
    throw new AppError("department_transfer.not_allowed", {});
  const [payment] = await tx
    .select({ id: billPayments.id })
    .from(billPayments)
    .where(and(eq(billPayments.workingOrderId, tab.id), eq(billPayments.state, "pending")))
    .limit(1);
  if (payment !== undefined)
    throw new AppError("order.payment_in_flight", { workingOrderId: tab.id });
  const [refund] = await tx
    .select({ id: refunds.id })
    .from(refunds)
    .innerJoin(billPayments, eq(billPayments.id, refunds.billPaymentId))
    .where(and(eq(billPayments.workingOrderId, tab.id), eq(refunds.state, "pending")))
    .limit(1);
  if (refund !== undefined)
    throw new AppError("bill.refund_in_progress", { workingOrderId: tab.id });
  // A single-tab acceptance must not change the table links or order groups shared by other bills.
  if (tab.partyId !== null)
    throw new AppError("department_transfer.structure_unsupported", { tabId: tab.id });
  const scope = await readProfileZones(tx, receiver.profileId);
  if (!scope.allowedZoneIds?.includes(input.zoneId))
    throw new AppError("department_transfer.destination_invalid", { field: "zoneId" });
  if (input.tableId !== null) {
    const [table] = await tx
      .select({ id: diningTables.id })
      .from(diningTables)
      .where(
        and(
          eq(diningTables.id, input.tableId),
          eq(diningTables.zoneId, input.zoneId),
          tableInService(diningTables.id),
        ),
      );
    if (table === undefined)
      throw new AppError("department_transfer.destination_invalid", { field: "tableId" });
  }
  let destinationZoneId = input.zoneId;
  if (tab.status === "settled" && input.tableId === null) {
    const counters = (await listServiceZones(tx)).filter(
      (z) =>
        z.departmentId === receiver.departmentId &&
        z.serviceMode !== "table_tab" &&
        scope.allowedZoneIds?.includes(z.id),
    );
    const counter = counters.find((z) => z.id === input.zoneId) ?? counters[0];
    if (!counter) throw new AppError("department_transfer.table_required", { field: "tableId" });
    destinationZoneId = counter.id;
  }
  await assertZoneTakesNewOrders(tx, destinationZoneId, new Date(), input.zoneConfirmation);
  const accepted = await resolveRequest(tx, request.id, receiver, {
    status: "accepted",
    destinationZoneId,
  });
  // For a table the caller moves the bill in this transaction. It needs the source
  // service mode to decide which dishes to send and advances the revision itself.
  if (input.tableId !== null || tab.status === "settled") return accepted;
  await retargetOrderServiceContext(tx, tab.id, input.zoneId);
  await tx
    .update(workingOrders)
    .set({ deliveryTableId: null, revision: sql`${workingOrders.revision} + 1` })
    .where(eq(workingOrders.id, tab.id));
  return accepted;
}

export async function declineDepartmentTransfer(
  tx: Transaction,
  requestId: string,
  receiver: DepartmentTransferReceiver,
  reason: string,
) {
  const request = await pendingRequest(tx, requestId);
  await checkReceiver(tx, request.destinationDepartmentId, receiver);
  if (!reason.trim()) throw new AppError("department_transfer.reason_required", {});
  return resolveRequest(tx, requestId, receiver, { status: "declined", reason: reason.trim() });
}

export async function listDepartmentTransferDestinations(
  tx: Transaction,
  sender: DepartmentTransferActor,
): Promise<{ id: string; name: string }[]> {
  await activeDepartment(tx, sender.departmentId);
  const rows = await tx
    .select({
      id: departments.id,
      name: departments.name,
      profileId: departments.transferDeskProfileId,
    })
    .from(departmentTransferDestinations)
    .innerJoin(
      departments,
      eq(departments.id, departmentTransferDestinations.destinationDepartmentId),
    )
    .where(
      and(
        eq(departmentTransferDestinations.sourceDepartmentId, sender.departmentId),
        eq(departments.active, true),
      ),
    )
    .orderBy(asc(departments.name), asc(departments.id));
  const choices: { id: string; name: string }[] = [];
  for (const row of rows)
    if (row.profileId !== null && (await usableProfile(tx, row.id, row.profileId)))
      choices.push({ id: row.id, name: row.name });
  return choices;
}

async function summarizeTransfers(tx: Transaction, rows: DepartmentTransfer[]) {
  if (rows.length === 0) return [];
  const source = alias(departments, "transfer_source_department");
  const destination = alias(departments, "transfer_destination_department");
  const identities = await tx
    .select({
      id: departmentTransferRequests.id,
      currentDepartmentId: workingOrders.departmentId,
      orderNumber: workingOrders.orderNumber,
      orderId: workingOrders.id,
      sourceDepartmentName: source.name,
      destinationDepartmentName: destination.name,
    })
    .from(departmentTransferRequests)
    .innerJoin(workingOrders, eq(workingOrders.id, departmentTransferRequests.tabId))
    .innerJoin(source, eq(source.id, departmentTransferRequests.sourceDepartmentId))
    .innerJoin(destination, eq(destination.id, departmentTransferRequests.destinationDepartmentId))
    .where(
      and(
        inArray(
          departmentTransferRequests.id,
          rows.map((row) => row.id),
        ),
        isNotNull(workingOrders.departmentId),
      ),
    );
  const places = await readOrderPlaces(
    tx,
    identities.map((row) => row.orderId),
  );
  const paid = await paidTransferDestinations(
    tx,
    identities.map((row) => row.orderId),
  );
  const byId = new Map(
    identities.map((row) => {
      const place = places.get(row.orderId)!;
      return [
        row.id,
        {
          currentDepartmentId: paid.get(row.orderId)?.departmentId ?? row.currentDepartmentId!,
          summary: {
            orderNumber: row.orderNumber,
            tabLabel: place.billName,
            sourceDepartmentName: row.sourceDepartmentName,
            destinationDepartmentName: row.destinationDepartmentName,
            ...(place.names.length === 0 ? {} : { tableLabel: partyTablesName(place.names) }),
            ...(place.counter ? { counter: true as const } : {}),
          },
        },
      ];
    }),
  );
  return rows.map((row) => ({ ...row, ...byId.get(row.id)! }));
}

async function departmentRequests(
  tx: Transaction,
  departmentId: string,
  side: "sourceDepartmentId" | "destinationDepartmentId",
) {
  const since = businessDayStart(new Date(), await readVenueClock(tx));
  return tx
    .select()
    .from(departmentTransferRequests)
    .where(
      and(
        eq(departmentTransferRequests[side], departmentId),
        or(
          eq(departmentTransferRequests.status, "pending"),
          gte(departmentTransferRequests.resolvedAt, since),
        ),
      ),
    )
    .orderBy(asc(departmentTransferRequests.createdAt), asc(departmentTransferRequests.id));
}

/** Null, not a refusal, when `receives` is false: the till polls this list. */
export async function listIncomingDepartmentTransfers(
  tx: Transaction,
  receiver: DepartmentTransferReceiver,
) {
  if (!(await receives(tx, receiver.departmentId, receiver))) return null;
  await assertDepartment(tx, receiver.departmentId);
  const rows = await departmentRequests(tx, receiver.departmentId, "destinationDepartmentId");
  const summaries = await summarizeTransfers(tx, rows);
  return {
    requests: summaries.filter((row) => row.status === "pending"),
    receivedHistory: summaries.filter((row) => row.status !== "pending"),
  };
}

export async function readIncomingDepartmentTransfer(
  tx: Transaction,
  requestId: string,
  receiver: DepartmentTransferReceiver,
) {
  const request = await pendingRequest(tx, requestId);
  await checkReceiver(tx, request.destinationDepartmentId, receiver);
  return (await summarizeTransfers(tx, [request]))[0]!;
}

export async function listSentDepartmentTransfers(
  tx: Transaction,
  tabId: string,
  sender: DepartmentTransferActor,
) {
  await recordedDepartment(tx, sender.departmentId);
  const rows = await tx
    .select()
    .from(departmentTransferRequests)
    .where(
      and(
        eq(departmentTransferRequests.tabId, tabId),
        eq(departmentTransferRequests.sourceDepartmentId, sender.departmentId),
      ),
    )
    .orderBy(asc(departmentTransferRequests.createdAt), asc(departmentTransferRequests.id));
  if (rows.some((row) => row.status === "pending")) await assertDepartment(tx, sender.departmentId);
  if (rows.length === 0) {
    const context = await transferContext(tx, tabId);
    if (context.departmentId !== sender.departmentId)
      throw new AppError("department_transfer.not_allowed", {});
  }
  return summarizeTransfers(tx, rows);
}

export async function listDepartmentSentTransfers(
  tx: Transaction,
  sender: DepartmentTransferActor,
) {
  await recordedDepartment(tx, sender.departmentId);
  const rows = await departmentRequests(tx, sender.departmentId, "sourceDepartmentId");
  if (rows.some((row) => row.status === "pending")) await assertDepartment(tx, sender.departmentId);
  return summarizeTransfers(tx, rows);
}
