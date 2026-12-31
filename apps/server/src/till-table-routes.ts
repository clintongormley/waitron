import { phonePaymentAvailable } from "./table-payment.js";
import { bodyId } from "./menu-request-fields.js";
import { allowTableOrders, floorGuestPayments, tableGuestOrders } from "./guest-approval.js";
import { acceptTableOrder, declineTableOrder, payGuestOrder } from "./guest-send.js";
import { previewFinish } from "./finish-party-pricing.js";
import { bookingsInWindow } from "./floor-booking-warnings.js";
import { effectiveTableOrdering, seatBookingWindow } from "@waitron/venue-service";
import { withIssuanceTransaction } from "@waitron/core";
import { and, eq, inArray, or, isNull } from "drizzle-orm";
import {
  departments,
  floorZones,
  diningTables,
  parties,
  tableInService,
  type Transaction,
  withTransaction,
} from "@waitron/db";
import { type PinThrottle, authorize, canUseDeviceProfile } from "@waitron/identity";
import { readJsonBody, readRawJsonBody } from "@waitron/server-kit";
import {
  type JoinSide,
  JOIN_SIDES,
  sumDecimals,
  isUuid,
  AppError,
  bookingPartyName,
  normalisePartyName,
} from "@waitron/shared";
import type { Hono } from "hono";
import { captureKitchenActivity } from "./attendance-capture.js";
import { invalid } from "./bill-allocation.js";
import { parseBillEditExpecteds } from "./bill-editing.js";
import { anyReopensAsToday } from "./bill-reopen.js";
import { asObject } from "./bill-payments-api.js";
import { releaseWhenNothingOwed } from "./after-staff-change.js";
import { requestBill } from "./bill-request.js";
import { readTillPartyBills } from "./till-party-bills.js";
import { assertDeviceStillProven, assertProfileAction, takesPayments } from "./device-session.js";
import { parseFinishCancellations } from "./finish-party-input.js";
import { tillBillLink } from "./guest-visit.js";
import { finishPartyService } from "./finish-party-service.js";
import { mountFloorBookingMoveApi } from "./floor-booking-move-api.js";
import { zoneLayouts, layoutOffer } from "./floor-layout-due.js";
import {
  zonesOf,
  roomRevisions,
  refuseStale,
  roomPrints,
  readRoomPlans,
  printRoomPlans,
  type RoomPlans,
  moveChangedRooms,
  sentRevision,
  requiredRevision,
} from "./floor-revision.js";
import { requireTargetTable, whole } from "./floor-today-api.js";
import { joinMergeMembers, writeMerge } from "./floor-today-merges.js";
import { ensureToday, todayReconciliationDue } from "./floor-today-store.js";
import { finishSeating } from "./seat-tables.js";
import { zoneOfTable, refuseTakenOff, refuseHeld } from "./floor-today-table.js";
import { sendingCfg } from "./made-here.js";
import { VENUE_SERVICE } from "./modules.js";
import { type SlipsLater, withMovedSlips } from "./moved-slips.js";
import type { BillEditExpected } from "./order-drafts.js";
import {
  seatTable,
  holderOf,
  holdersOf,
  setPartyName,
  setPartyGuestCount,
  memberTables,
  createPartyBill,
} from "./parties.js";
import { markTableCleared } from "./party-close.js";
import { overrideToCheck, withPinCheckAhead, withCheckUnder } from "./pin-check-ahead.js";
import { requestCfg } from "./request-config.js";
import { joinTables, moveGuests, splitTable } from "./table-actions.js";
import { listZones } from "./tables.js";
import { mountTillBookingApi } from "./till-booking-api.js";
import { groupCommand } from "./till-order-commands.js";
import {
  requireGuestCount,
  parseClosedZoneConfirmation,
  requirePartyParam,
  requireRevision,
  parseDrawerOverride,
  overridePinAttempts,
  requireShownDueAt,
  requireGuestCountOrNull,
  tableActionCommand,
  requireSplitSelection,
  requireSplitGuestCounts,
} from "./till-request-fields.js";
import { run, runBodyLines } from "./till-api-errors.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { requestLocale } from "./login-locale.js";
import {
  withSessionRead,
  requireSession,
  assertStillSignedIn,
  assertRequestDevice,
} from "./till-session.js";
import { checkQuietTable, snoozeTableWarning } from "./table-warnings.js";
import { listTablesWithState } from "./working-order-table-state.js";
import { profileAllows } from "@waitron/layouts";
import { readZoneScope, inScope, checkZones } from "./zone-access.js";
import { advancesLeftWaiting } from "./booking-advance-left.js";
import { applySeatedAdvances } from "./booking-advance-take-off.js";
import { saleDepsOf } from "./working-order-context.js";
import { requireEconomicWrite } from "./trading-admission.js";
import type { Logger } from "./logger.js";
import "./errors.js";

/** The other tables a seat names, absent for none; none may be the path table. */
function requireOtherTables(value: unknown, pathId: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw invalid("withTableIds");
  const ids = value.map((item: unknown) => requireTargetTable(item, "withTableIds"));
  if (ids.includes(pathId.toLowerCase())) throw invalid("withTableIds");
  return [...new Set(ids)];
}
interface JoinMerge {
  moving: string;
  target: string;
  side: JoinSide;
  seats: number | null;
}
function requireMerge(value: unknown, tableId: string): JoinMerge | null {
  if (value === undefined) return null;
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw invalid("merge");
  const { moving, target, side, seats } = value as Record<string, unknown>;
  const movingId = requireTargetTable(moving, "merge.moving");
  const targetId = requireTargetTable(target, "merge.target");
  if (!JOIN_SIDES.includes(side as JoinSide)) throw invalid("merge.side");
  const merge = {
    moving: movingId,
    target: targetId,
    side: side as JoinSide,
    seats: seats === undefined ? null : whole(seats, "merge.seats", 1, 999),
  };
  if ((merge.moving === tableId) === (merge.target === tableId)) throw invalid("merge");
  return merge;
}
/**
 * `write`, moving by one each room of `tableIds` it changed; refused before it when `check` names a
 * table whose room is no longer at the revision sent.
 */
async function movingRooms<T extends object>(
  tx: Transaction,
  tableIds: readonly string[],
  check: { tableId: string; sent: number } | undefined,
  write: (plans: RoomPlans) => Promise<T>,
): Promise<T | (T & { zoneRevisions: Record<string, number> })> {
  const rooms = await zonesOf(tx, tableIds);
  const revisions = await roomRevisions(tx, rooms);
  if (check !== undefined) {
    const zoneId = await zoneOfTable(tx, check.tableId);
    refuseStale(zoneId, check.sent, revisions.get(zoneId)!);
  }
  const before = await readRoomPlans(tx, rooms);
  const result = await write(before);
  const after = await roomPrints(tx, rooms);
  const moved = await moveChangedRooms(tx, revisions, printRoomPlans(before), after);
  return moved.size === 0 ? result : { ...result, zoneRevisions: Object.fromEntries(moved) };
}

export function mountTillTableRoutes(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  pinThrottle: PinThrottle,
  catchUpFloor: (tx: Transaction) => ReturnType<typeof ensureToday>,
): void {
  mountFloorBookingMoveApi(app, deps, log, pinThrottle, catchUpFloor);
  mountTillBookingApi(app, deps, log, pinThrottle);
  const bookingSeating = deps.floorAnnotators?.find((annotator) => annotator.seating)?.seating;

  app.get("/api/tables/state", (c) =>
    run(c, log, async () => {
      const { device } = await requireSession(deps, c);
      const read = async (tx: Transaction) => {
        const scope = await readZoneScope(tx, device.deviceProfileId);
        const now = deps.clock.now().instant;
        const orders = profileAllows(device, "take-orders");
        const tables = (
          await listTablesWithState(tx, deps.floorAnnotators ?? [], now, log, orders)
        ).filter((table) => inScope(scope, table.zoneId));
        if (!orders) return tables;
        const seated = new Set(tables.flatMap((t) => (t.party ? [t.party.id] : [])));
        if (!seated.size) return tables;
        const payments = await floorGuestPayments(tx, seated, now.getTime());
        return tables.map((table) => {
          const guestPayment = table.party && payments.get(table.party.id);
          return guestPayment
            ? {
                ...table,
                guestPayment,
                signals: table.signals.filter((s) => s.kind !== "no_order_yet"),
              }
            : table;
        });
      };
      const current = await deps.db.withWriteLock(async () => {
        if (await todayReconciliationDue(deps.db, deps.clock.now().instant)) return null;
        return read(deps.db);
      });
      const state =
        current === null
          ? await withTransaction(deps.db, async (tx) => {
              await catchUpFloor(tx);
              return read(tx);
            })
          : current;
      return c.json(state);
    }),
  );

  app.get("/api/zones", (c) =>
    run(c, log, async () => {
      const { device } = await requireSession(deps, c);
      const origin = await publicOrigin(deps);
      const zones = await deps.db.withWriteLock(async () => {
        const tx = deps.db;
        const scope = await readZoneScope(tx, device.deviceProfileId);
        const visible = (await listZones(tx)).filter((zone) => inScope(scope, zone.id));
        const ids = visible.map((zone) => zone.id);
        if (ids.length === 0) return [];
        const at = deps.clock.now().instant;
        const policies = new Map(
          (await VENUE_SERVICE.listServiceZones(tx)).map((zone) => [zone.id, zone]),
        );
        const day = await VENUE_SERVICE.readServiceDay(tx, at);
        const states = await VENUE_SERVICE.readZoneClosingStates(tx, ids, at, day);
        const layouts = await zoneLayouts(tx, ids, at, day);
        const ordering = await tx
          .select({
            id: floorZones.id,
            zonePayment: floorZones.phonePayment,
            departmentPayment: departments.phonePayment,
          })
          .from(floorZones)
          .innerJoin(departments, eq(departments.id, floorZones.departmentId))
          .where(and(inArray(floorZones.id, ids), eq(effectiveTableOrdering, "on")));
        const billCodes = new Set<string>();
        if (origin) {
          const canPay =
            ordering.some(({ id }) => policies.get(id)?.tablePayFirst) &&
            (await phonePaymentAvailable(tx, deps));
          for (const { id, zonePayment, departmentPayment } of ordering)
            if (!policies.get(id)?.tablePayFirst || (canPay && (zonePayment ?? departmentPayment)))
              billCodes.add(id);
        }
        return visible.map((zone) => {
          const state = states.get(zone.id)!;
          const layout = layouts.get(zone.id)!;
          return {
            ...zone,
            closed: state.closed,
            closesAt: policies.has(zone.id) ? state.closesAt : null,
            hasPlan: layout.planned,
            layoutSetName: layout.recordedSetName,
            layoutDue: layoutOffer(layout),
            serviceMode: policies.get(zone.id)?.serviceMode ?? null,
            ...(policies.get(zone.id)?.tablePayFirst === true ? { tablePayFirst: true } : {}),
            ...(billCodes.has(zone.id) ? { showsBillCodes: true } : {}),
          };
        });
      });
      return c.json(zones);
    }),
  );

  app.get("/api/tables/:id/seat-booking", (c) => {
    c.header("Cache-Control", "no-store");
    return run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const id = c.req.param("id").toLowerCase();
      if (!isUuid(id)) throw new AppError("table.not_found", { tableId: id });
      if (bookingSeating === undefined) return c.json(null);
      const booking = await withTransaction(deps.db, async (tx) => {
        await catchUpFloor(tx);
        const warningsOnly = c.req.query("warningsOnly") === "1";
        const others = requireOtherTables(c.req.queries("withTableIds"), id);
        const selected = [id, ...others];
        const joins = (keys: string[]) =>
          tx
            .select({ id: diningTables.mergeId })
            .from(diningTables)
            .where(inArray(diningTables.id, keys));
        const tables = await tx
          .select({
            id: diningTables.id,
            label: diningTables.label,
            zoneId: diningTables.zoneId,
            departmentId: floorZones.departmentId,
          })
          .from(diningTables)
          .innerJoin(floorZones, eq(floorZones.id, diningTables.zoneId))
          .where(
            and(
              or(
                inArray(diningTables.id, selected),
                inArray(diningTables.mergeId, joins(selected)),
              ),
              tableInService(diningTables.id),
              eq(diningTables.takenOff, false),
              isNull(diningTables.needsClearingSince),
            ),
          );
        const labels = new Map(tables.map((t) => [t.id, t.label]));
        const ids = [...labels.keys()];
        await checkZones(
          tx,
          session,
          [...new Set([...selected, ...ids])].map((tableId) => ({ tableId })),
        );
        const first = tables[0];
        if (
          !first ||
          selected.some((key) => !labels.has(key)) ||
          tables.some((t) => t.zoneId !== first.zoneId) ||
          (!warningsOnly && (await holdersOf(tx, ids)).size)
        )
          return null;
        const now = deps.clock.now().instant;
        const card = warningsOnly
          ? null
          : await bookingSeating.read(
              tx,
              now,
              id,
              async (saleIds) => {
                const left = await advancesLeftWaiting(tx, saleIds);
                return left.size ? sumDecimals([...left.values()]) : undefined;
              },
              others,
            );
        const { tables: held, ...details } = card ?? {};
        const booked = (held ?? []).flatMap(({ id, name }) =>
          id === null ? [] : [{ tableId: id, name }],
        );
        const extra = booked.filter(({ tableId }) => !labels.has(tableId));
        if (extra.length) {
          const joined = await tx
            .select({ tableId: diningTables.id, name: diningTables.label })
            .from(diningTables)
            .where(inArray(diningTables.mergeId, joins(extra.map((t) => t.tableId))));
          extra.push(...joined);
          await checkZones(tx, session, extra);
          for (const { tableId, name } of extra) labels.set(tableId, name);
        }
        const window = await seatBookingWindow(tx, first.departmentId, now);
        const rows = window
          ? await bookingsInWindow(tx, deps.tableRemovals ?? [], [...labels.keys()], window)
          : [];
        const unique = new Map<string, { time: string; guestName: string; names: string[] }>();
        for (const { id, tableId, time, guestName } of rows) {
          if (id === card?.id) continue;
          const name = labels.get(tableId)!;
          const previous = unique.get(id);
          if (previous) previous.names.push(name);
          else unique.set(id, { time, guestName, names: [name] });
        }
        const warnings = [...unique.values()].map(({ names, time, guestName }) => ({
          tableLabel: names[0]!,
          ...(names.length > 1 && { tableLabels: names }),
          time,
          guestName,
        }));
        return card || warnings.length
          ? {
              booking: card && {
                ...details,
                tableLabel: labels.get(id)!,
                ...(booked.length > 1 && { tableLabels: booked.map((table) => table.name) }),
              },
              warnings,
            }
          : null;
      });
      return c.json(booking);
    });
  });

  app.post("/api/tables/:id/seat", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const { personId } = session;
      const cfg = requestCfg(deps.cfg, session);
      const id = c.req.param("id");
      if (!isUuid(id)) throw new AppError("table.not_found", { tableId: id });
      const body = await readJsonBody<{
        bookingId?: unknown;
        guestCount?: unknown;
        name?: unknown;
        withTableIds?: unknown;
        kitchenNote?: unknown;
        closedZoneId?: unknown;
      }>(c);
      const rawBookingId = body.bookingId;
      if (rawBookingId !== undefined && (typeof rawBookingId !== "string" || !isUuid(rawBookingId)))
        throw invalid("bookingId");
      const bookingId = rawBookingId?.toLowerCase();
      const guestCount = bookingId === undefined ? requireGuestCount(body.guestCount) : null;
      const name =
        bookingId === undefined && body.name !== undefined
          ? normalisePartyName(body.name)
          : undefined;
      const zoneConfirmation = parseClosedZoneConfirmation(body.closedZoneId, personId);
      const initialNote = body.kitchenNote;
      if (initialNote !== undefined && initialNote !== null && typeof initialNote !== "string")
        throw new AppError("kitchen_note.invalid", { field: "note" });
      const withTableIds = requireOtherTables(body.withTableIds, id);
      const sendCfg = sendingCfg(cfg, c, session.device);
      const result = await withTransaction(deps.db, async (tx) => {
        await catchUpFloor(tx);
        await checkZones(tx, session, [
          { tableId: id },
          ...withTableIds.map((tableId) => ({ tableId })),
        ]);
        let tableIds = [id, ...withTableIds];
        const open = async (count: number | null, label: string | null | undefined) => ({
          ...(await seatTable(tx, cfg, {
            tableId: tableIds[0]!,
            guestCount: count,
            name: label,
            operatorId: personId,
            zoneConfirmation,
          })),
          ...(label === undefined ? {} : { name: label }),
        });
        if (bookingId !== undefined && bookingSeating === undefined)
          throw new AppError("booking.invalid_transition", { bookingId });
        const seated =
          bookingId === undefined
            ? await open(guestCount, name)
            : await bookingSeating!.open(
                tx,
                deps.clock.now().instant,
                id.toLowerCase(),
                bookingId,
                async (booking, saleIds, bookedIds) => {
                  tableIds = [...new Set([...bookedIds, ...withTableIds])];
                  await checkZones(
                    tx,
                    session,
                    bookedIds.map((tableId) => ({ tableId })),
                  );
                  await refuseHeld(tx, tableIds);
                  const party = await open(booking.partySize, bookingPartyName(booking.name));
                  await applySeatedAdvances(tx, deps, cfg, party.tabId, personId, saleIds);
                  return { ...party, guestCount: booking.partySize };
                },
              );
        const kitchenNote =
          initialNote === undefined
            ? undefined
            : await VENUE_SERVICE.writeKitchenNote(tx, { partyId: seated.partyId }, 0, initialNote);
        const revision = await finishSeating(tx, sendCfg, seated, tableIds, personId);
        return {
          ...seated,
          revision,
          ...(kitchenNote === undefined
            ? {}
            : {
                kitchenNote: {
                  ...kitchenNote,
                  scope: { partyId: seated.partyId },
                  ownerRevision: revision,
                },
              }),
        };
      });
      return c.json(result);
    }),
  );

  app.post("/api/parties/:id/finish/preview", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const partyId = requirePartyParam(c.req.param("id"));
      const body = await readJsonBody<Record<string, unknown>>(c);
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          await assertStillSignedIn(tx, session);
          const device = await assertDeviceStillProven(tx, {
            device: session.device,
            tokenHash: null,
          });
          assertProfileAction(device, "take-orders");
          if (!(await canUseDeviceProfile(tx, device.deviceProfileId, session.personId)))
            throw new AppError("device_profile.not_admitted", {});
          await checkZones(tx, { ...session, device }, [{ partyId }]);
          return previewFinish(
            tx,
            requestCfg(deps.cfg, session),
            {
              partyId,
              operatorId: session.personId,
              expectedPartyRevision: requireRevision(
                body.expectedPartyRevision,
                "expectedPartyRevision",
              ),
              expectedEdits: parseBillEditExpecteds(body.expectedEdits),
            },
            body,
            deps,
          );
        }),
      );
    }),
  );

  app.post("/api/parties/:id/finish", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const { personId } = session;
      const partyId = requirePartyParam(c.req.param("id"));
      const body = await readJsonBody<{
        expectedPartyRevision?: unknown;
        expectedEdits?: unknown;
        submissionId?: unknown;
        cancellations?: unknown;
        expectedRefunds?: unknown;
        approver?: { personId?: unknown; pin?: unknown };
      }>(c);
      const expectedPartyRevision = requireRevision(
        body.expectedPartyRevision,
        "expectedPartyRevision",
      );
      const resolution = parseFinishCancellations(body);
      const approver = parseDrawerOverride(body.approver);
      const ticked = (resolution.cancellations ?? []).filter((item) => item.removeCharge === true);
      const today = await anyReopensAsToday(
        deps.db,
        ticked.map((item) => item.lineId),
        deps.clock.now().instant,
      );
      if (today && approver === undefined)
        await authorize(deps.db, { sessionId: session.sessionId, permission: "payment.take" });
      const attempts = overridePinAttempts(pinThrottle, session.deviceId);
      const lacking = async (permission: string) =>
        overrideToCheck(deps.db, { sessionId: session.sessionId, permission }, approver);
      const toCheck =
        ticked.length === 0
          ? undefined
          : ((today ? await lacking("payment.take") : undefined) ??
            (await lacking("sale.rectify")) ??
            (ticked.some(
              (item) =>
                item.expectedContext.stage === "started" || item.preparationStarted === true,
            )
              ? await lacking("adjustment.approve")
              : undefined));
      const result = await withPinCheckAhead(deps.db, toCheck, attempts, (checked) =>
        withIssuanceTransaction(
          deps.db,
          async (tx) => {
            await assertStillSignedIn(tx, session);
            const device = await assertDeviceStillProven(tx, {
              device: session.device,
              tokenHash: null,
            });
            assertProfileAction(device, "take-orders");
            if (!(await canUseDeviceProfile(tx, device.deviceProfileId, session.personId)))
              throw new AppError("device_profile.not_admitted", {});
            const current = { ...session, device };
            await catchUpFloor(tx);
            await checkZones(tx, current, [{ partyId }]);
            const finished = await finishPartyService(
              tx,
              sendingCfg(requestCfg(deps.cfg, current), c, device),
              {
                ...resolution,
                admission: deps.admission,
                approver: withCheckUnder(approver, checked, attempts),
                reopen: {
                  deps: saleDepsOf(deps, log),
                  sessionId: session.sessionId,
                  sameDay: "payment.take",
                },
                partyId,
                expectedPartyRevision,
                operatorId: personId,
                expectedEdits: body.expectedEdits as BillEditExpected[],
              },
              deps.attendance === undefined
                ? undefined
                : { recorder: deps.attendance, clock: deps.clock },
              requestLocale(c, deps),
            );
            if (finished.state === "closed") await bookingSeating?.reseat(tx, partyId, []);
            return finished;
          },
          log,
        ),
      );
      return c.json(result);
    }),
  );

  app.post("/api/tables/:id/warnings/:kind/snooze", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const tableId = requireTargetTable(c.req.param("id"), "tableId");
      const kind = c.req.param("kind");
      if (kind !== "no_order_yet" && kind !== "quiet_table") throw invalid("kind");
      const { partyId, dueAt } = shownWarning(await readRawJsonBody<unknown>(c));
      await withTransaction(deps.db, async (tx) => {
        await checkZones(tx, session, [{ tableId }]);
        await snoozeTableWarning(tx, tableId, partyId, kind, dueAt, Date.now());
      });
      return c.body(null, 204);
    }),
  );

  app.post("/api/tables/:id/warnings/quiet_table/checked", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const tableId = requireTargetTable(c.req.param("id"), "tableId");
      const { partyId, dueAt } = shownWarning(await readRawJsonBody<unknown>(c));
      await withTransaction(deps.db, async (tx) => {
        await checkZones(tx, session, [{ tableId }]);
        await checkQuietTable(tx, tableId, partyId, dueAt, Date.now());
      });
      return c.body(null, 204);
    }),
  );

  app.get("/api/tables/guest-orders", (c) =>
    run(c, log, async () => {
      const { device } = await requireSession(deps, c, { action: "take-orders" });
      return withTransaction(deps.db, async (tx) => {
        const scope = await readZoneScope(tx, device.deviceProfileId);
        return c.json(
          (await tableGuestOrders(tx, deps.clock.now().instant, device.deviceId)).filter((row) =>
            inScope(scope, row.zoneId),
          ),
        );
      });
    }),
  );

  app.post("/api/tables/:id/guest-job/pay", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { permission: "payment.take" });
      await assertRequestDevice(deps, c, session);
      if (session.device !== null && !takesPayments(session.device))
        throw new AppError("device.forbidden_action", { action: "pay" });
      const tableId = requireTargetTable(c.req.param("id"), "tableId");
      const body = asObject(await readRawJsonBody<unknown>(c));
      const ring = deps.guestRing;
      if (!ring) throw invalid("submissionId");
      const result = await payGuestOrder(
        {
          db: deps.db,
          cfg: deps.cfg,
          ring,
          now: () => deps.clock.now().instant,
          booking: bookingSeating?.read,
          removals: deps.tableRemovals,
          payFirstAvailable: async () => true,
        },
        tableId,
        bodyId(body.submissionId, "submissionId"),
        (tx) => checkZones(tx, session, [{ tableId }]),
      );
      if ("error" in result) return c.json({ error: result.error }, result.status);
      return c.json(result);
    }),
  );

  app.post("/api/tables/:id/guest-job/answer", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const tableId = requireTargetTable(c.req.param("id"), "tableId");
      const body = asObject(await readRawJsonBody<unknown>(c));
      const { kind, submissionId } = body;
      const checkRoom = (tx: Transaction) => checkZones(tx, session, [{ tableId }]);
      if (kind === "accept") {
        const ring = deps.guestRing;
        if (!ring) throw invalid("kind");
        const result = await acceptTableOrder(
          {
            db: deps.db,
            cfg: deps.cfg,
            ring,
            payment: deps,
            now: () => deps.clock.now().instant,
            booking: bookingSeating?.read,
            removals: deps.tableRemovals,
          },
          tableId,
          bodyId(submissionId, "submissionId"),
          checkRoom,
        );
        if ("error" in result) return c.json({ error: result.error }, result.status);
        return c.body(null, 204);
      }
      const result = await withTransaction(deps.db, async (tx) => {
        await checkRoom(tx);
        if (kind === "allow")
          return allowTableOrders(tx, tableId, bodyId(submissionId, "submissionId"));
        if (kind === "decline")
          return declineTableOrder(tx, tableId, bodyId(submissionId, "submissionId"));
        if (kind === "calling") {
          const at = new Date(requireShownDueAt(body.dueAt)).toISOString();
          await tx
            .update(diningTables)
            .set({ callingAt: null, onMyWayAt: deps.clock.now().instant.toISOString() })
            .where(and(eq(diningTables.id, tableId), eq(diningTables.callingAt, at)));
          return;
        }
        if (kind !== "sat_down" && kind !== "allergy") throw invalid("kind");
        const { partyId, dueAt } = shownWarning(body);
        if ((await holderOf(tx, tableId)) !== partyId) return;
        const field = kind === "sat_down" ? "satDownAt" : "allergyJobAt";
        await tx
          .update(parties)
          .set({ [field]: null })
          .where(and(eq(parties.id, partyId), eq(parties[field], dueAt)));
      });
      if (result && "error" in result) return c.json({ error: result.error }, result.status);
      return c.body(null, 204);
    }),
  );

  app.post("/api/tables/:id/cleared", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      await assertRequestDevice(deps, c, session);
      const id = c.req.param("id");
      if (!isUuid(id)) throw new AppError("table.not_found", { tableId: id });
      await withTransaction(deps.db, async (tx) => {
        await checkZones(tx, session, [{ tableId: id }]);
        return markTableCleared(tx, id);
      });
      return c.body(null, 204);
    }),
  );

  app.post("/api/parties/:id/bill-request", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const { personId } = session;
      const partyId = requirePartyParam(c.req.param("id"));
      const body = asObject(await readRawJsonBody<unknown>(c));
      const args = groupCommand(personId, body);
      const { requested } = body;
      if (typeof requested !== "boolean") throw invalid("requested");
      const answer = await withTransaction(deps.db, async (tx) => {
        await checkZones(tx, session, [{ partyId }]);
        return requestBill(tx, partyId, requested, args);
      });
      return c.json(answer);
    }),
  );

  app.put("/api/parties/:id/name", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const partyId = requirePartyParam(c.req.param("id"));
      const body = asObject(await readRawJsonBody<unknown>(c));
      const expectedPartyRevision = requireRevision(
        body.expectedPartyRevision,
        "expectedPartyRevision",
      );
      // The wire always carries a name; null or "" clears it.
      if (body.name === undefined) throw invalid("name");
      const named = await withTransaction(deps.db, async (tx) => {
        await checkZones(tx, session, [{ partyId }]);
        return setPartyName(tx, { partyId, name: body.name, expectedPartyRevision });
      });
      return c.json(named);
    }),
  );

  app.put("/api/parties/:id/guests", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const partyId = requirePartyParam(c.req.param("id"));
      const body = asObject(await readRawJsonBody<unknown>(c));
      const expectedPartyRevision = requireRevision(
        body.expectedPartyRevision,
        "expectedPartyRevision",
      );
      const guestCount = requireGuestCountOrNull(body.guestCount);
      const counted = await withTransaction(deps.db, async (tx) => {
        await checkZones(tx, session, [{ partyId }]);
        return setPartyGuestCount(tx, { partyId, guestCount, expectedPartyRevision });
      });
      return c.json(counted);
    }),
  );

  for (const [path, act, field] of [
    ["move", moveGuests, "toTableId"],
    ["join", joinTables, "tableId"],
  ] as const) {
    app.post(`/api/parties/:id/${path}`, (c) =>
      run(c, log, async () => {
        const session = await requireSession(deps, c, { action: "take-orders" });
        const { personId } = session;
        const cfg = requestCfg(deps.cfg, session);
        const partyId = requirePartyParam(c.req.param("id")).toLowerCase();
        const body = asObject(await readRawJsonBody<unknown>(c));
        const tableId = requireTargetTable(body[field], field);
        const command = tableActionCommand(personId, body);
        if (path === "move")
          command.zoneConfirmation = parseClosedZoneConfirmation(body.closedZoneId, personId);
        const merge = path === "join" ? requireMerge(body.merge, tableId) : null;
        const sent =
          path === "join" ? (merge === null ? sentRevision : requiredRevision)(body) : undefined;
        const sendCfg = sendingCfg(cfg, c, session.device);
        const result = await withTransaction(deps.db, async (tx) => {
          await catchUpFloor(tx);
          await checkZones(tx, session, [{ partyId }, { tableId }]);
          const heldBefore = await memberTables(tx, partyId);
          const check = sent === undefined ? undefined : { tableId, sent };
          return movingRooms(tx, [...heldBefore, tableId], check, async (plans) => {
            const actAndMerge = async (slipsLater?: SlipsLater) => {
              const acted = await act(tx, sendCfg, partyId, tableId, { ...command, slipsLater });
              await joinMergeMembers(tx, sendCfg, acted.partyId, tableId, personId, slipsLater);
              if (merge !== null) {
                const held = merge.moving === tableId ? merge.target : merge.moving;
                if (!heldBefore.includes(held)) throw invalid("merge");
                await writeMerge(tx, {
                  movingId: merge.moving,
                  targetId: merge.target,
                  side: merge.side,
                  seats: merge.seats,
                  free: false,
                  plans,
                });
              }
              return acted;
            };
            let acted: Awaited<ReturnType<typeof actAndMerge>>;
            if (merge === null) {
              acted = await actAndMerge();
            } else {
              // A merge can pass guests on after the join, so the kitchen is told once, at the end.
              acted = await withMovedSlips(
                tx,
                sendCfg,
                { tables: [merge.moving, merge.target], groupsOf: [merge.moving, merge.target] },
                actAndMerge,
              );
            }
            // Last, so the route's own refusals answer first.
            await refuseTakenOff(tx, [tableId]);
            await bookingSeating?.reseat(tx, acted.partyId, await memberTables(tx, acted.partyId));
            return acted;
          });
        });
        return c.json(result);
      }),
    );
  }

  app.post("/api/parties/:id/split-table", (c) =>
    runBodyLines(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const { personId } = session;
      const cfg = requestCfg(deps.cfg, session);
      const partyId = requirePartyParam(c.req.param("id")).toLowerCase();
      const body = asObject(await readRawJsonBody<unknown>(c));
      const { tableId } = body;
      if (tableId === undefined) throw invalid("tableId");
      // A malformed id names no table of the party.
      if (typeof tableId !== "string" || !isUuid(tableId)) {
        throw new AppError("table.not_joined", { tableId: String(tableId), partyId });
      }
      const selection = requireSplitSelection(body.selection);
      const expectedPartyRevision = requireRevision(
        body.expectedPartyRevision,
        "expectedPartyRevision",
      );
      const guestCounts = requireSplitGuestCounts(body.guestCounts);
      const sendCfg = sendingCfg(cfg, c, session.device);
      const attendance =
        deps.attendance === undefined
          ? undefined
          : { recorder: deps.attendance, clock: deps.clock };
      const result = await withIssuanceTransaction(
        deps.db,
        async (tx) => {
          await catchUpFloor(tx);
          await checkZones(tx, session, [
            { partyId },
            ...selection.wholeBillIds.map((orderId) => ({ orderId })),
            ...selection.loose.map(({ billId: orderId }) => ({ orderId })),
          ]);
          const held = [...(await memberTables(tx, partyId)), tableId.toLowerCase()];
          return movingRooms(tx, held, undefined, async () => {
            const split = await splitTable(
              tx,
              sendCfg,
              partyId,
              tableId.toLowerCase(),
              selection,
              {
                expectedPartyRevision,
                operatorId: personId,
                guestCounts,
                expectedEdits: parseBillEditExpecteds(body.expectedEdits),
              },
              attendance,
            );
            for (const id of [partyId, split.partyId])
              await bookingSeating?.reseat(tx, id, await memberTables(tx, id));
            if (split.looseSourceIds.length > 0) {
              await requireEconomicWrite(tx, deps.cfg, deps.admission);
              for (const id of [...split.looseSourceIds, split.billIds.at(-1)!])
                await releaseWhenNothingOwed(tx, { clock: deps.clock, log }, sendCfg, id);
              await captureKitchenActivity(tx, attendance, personId, [
                ...split.looseSourceIds,
                split.billIds.at(-1)!,
              ]);
            }
            return { partyId: split.partyId, billIds: split.billIds };
          });
        },
        log,
      );
      return c.json(result);
    }),
  );

  app.post("/api/parties/:id/bills", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const cfg = requestCfg(deps.cfg, session);
      const partyId = requirePartyParam(c.req.param("id")).toLowerCase();
      const body = asObject(await readRawJsonBody<unknown>(c));
      const expectedPartyRevision = requireRevision(
        body.expectedPartyRevision,
        "expectedPartyRevision",
      );
      const created = await withTransaction(deps.db, async (tx) => {
        await catchUpFloor(tx);
        await checkZones(tx, session, [{ partyId }]);
        return createPartyBill(tx, cfg, partyId, { expectedPartyRevision });
      });
      return c.json(created);
    }),
  );

  app.get("/api/parties/:id/bills", (c) =>
    run(c, log, async () => {
      const bills = await withSessionRead(deps, c, async (tx, session) => {
        const cfg = requestCfg(deps.cfg, session);
        const partyId = requirePartyParam(c.req.param("id"));
        await checkZones(tx, session, [{ partyId }]);
        return readTillPartyBills(tx, deps, cfg, log, partyId);
      });
      return c.json(bills);
    }),
  );

  app.post("/api/parties/:id/bills/:billId/link", (c) => {
    c.header("Cache-Control", "no-store");
    return run(c, log, async () => {
      const session = await requireSession(deps, c);
      await assertRequestDevice(deps, c, session);
      const partyId = requirePartyParam(c.req.param("id"));
      const billId = c.req.param("billId");
      const origin = await publicOrigin(deps);
      const link = await withTransaction(deps.db, async (tx) => {
        await checkZones(tx, session, [{ partyId }]);
        const ring = deps.guestRing;
        if (!origin || !ring || !isUuid(billId)) throw invalid("billId");
        const now = deps.clock.now().instant.getTime();
        const made = await tillBillLink(tx, ring, partyId, billId, now, deps);
        if (made === null) throw invalid("billId");
        return made;
      });
      return c.json({ url: `${origin}/_order/o/${link}` });
    });
  });
}

/** The address guests' phones reach; an unreadable one counts as none. */
async function publicOrigin(deps: TillApiDeps): Promise<string | undefined> {
  return deps.customerMenuOrigin?.().catch(() => undefined);
}

function shownWarning(raw: unknown): { partyId: string; dueAt: string } {
  const body = asObject(raw);
  if (typeof body.partyId !== "string" || !isUuid(body.partyId)) throw invalid("partyId");
  return {
    partyId: body.partyId.toLowerCase(),
    dueAt: new Date(requireShownDueAt(body.dueAt)).toISOString(),
  };
}
