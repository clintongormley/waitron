import { venueTimeZoneIn } from "./venue-time-zone.js";
import {
  collectionPause,
  COLLECTION_PAUSE,
  isCollectionCounter,
  readCollectionSettings,
} from "@waitron/venue-service";
import { withTransaction, readSettings, saveSettings, ticketItems } from "@waitron/db";
import { readJsonBody, requireBodyUuid } from "@waitron/server-kit";
import { AppError, isUuid } from "@waitron/shared";
import { eq } from "drizzle-orm";
import type { Hono } from "hono";
import { assertRunsPass, recheckFireSession, readyCommand } from "./till-order-commands.js";
import { asObject, submissionIdOf } from "./bill-payments-api.js";
import { cancelRefundedCollection } from "./collection-cancel.js";
import { releaseCollection } from "./collection-release.js";
import { reprintOrderTickets } from "./kitchen-ticket-reprint.js";
import type { TicketState } from "./kitchen-ticket-state.js";
import { listStationsToday } from "./kitchen.js";
import { VENUE_SERVICE } from "./modules.js";
import { readScopedPassBoard } from "./pass-board.js";
import { requestCfg } from "./request-config.js";
import { stationPrintersDown } from "./station-outputs-down.js";
import { requireUuidId } from "./till-request-fields.js";
import { run } from "./till-api-errors.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { readKitchenEntryCounts } from "./kitchen-entry-counts.js";
import { assertRequestDevice, requireSession } from "./till-session.js";
import { listCounterWaiting, handOverOrder } from "./working-order-counter.js";
import {
  bumpBillReady,
  advanceTicketItem,
  type StationMoveResult,
} from "./working-order-kitchen-service.js";
import { listStationQueue } from "./working-order-station-queue.js";
import { checkZones, checkKitchenOrderZone, visiblePickupOrders } from "./zone-access.js";
import type { Logger } from "./logger.js";
import "./errors.js";

function mountBillReady(app: Hono, deps: TillApiDeps, log: Logger): void {
  app.post("/api/orders/:id/ready", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "prepare-orders" });
      assertRunsPass(session.device);
      const { personId } = session;
      const orderId = requireUuidId(c.req.param("id"), "working_order.not_found");
      const command = readyCommand(asObject(await readJsonBody(c)));
      await withTransaction(deps.db, async (tx) => {
        const current = await recheckFireSession(tx, session, "run-the-pass");
        await checkKitchenOrderZone(tx, current, orderId);
        await bumpBillReady(
          tx,
          orderId,
          { personId },
          deps.attendance === undefined
            ? undefined
            : { recorder: deps.attendance, clock: deps.clock },
          command,
        );
      });
      return c.body(null, 200);
    }),
  );
}

export function mountTillKitchenCounterRoutes(app: Hono, deps: TillApiDeps, log: Logger): void {
  app.get("/api/kitchen/entry-counts", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { passive: true });
      await assertRequestDevice(deps, c, session);
      return c.json(await readKitchenEntryCounts(deps.db, session.device));
    }),
  );

  app.get("/api/stations", (c) =>
    run(c, log, async () => {
      await requireSession(deps, c);
      return c.json(await deps.db.withWriteLock(() => listStationsToday(deps.db)));
    }),
  );

  // The station's work, and the corrections to it (recalls, voids) a cook has not acknowledged.
  app.get("/api/stations/:id/queue", (c) =>
    run(c, log, async () => {
      await requireSession(deps, c);
      const id = c.req.param("id");
      if (!isUuid(id)) throw new AppError("station.not_found", { stationId: id });
      const queue = await deps.db.withWriteLock(async () => ({
        items: await listStationQueue(deps.db, id),
        notices: await VENUE_SERVICE.listStationNotices(deps.db, id),
        printersDown: (await stationPrintersDown(deps.db, new Date(), [id])).map(
          ({ printerId, printerName, since }) => ({ printerId, printerName, since }),
        ),
      }));
      return c.json(queue);
    }),
  );

  app.post("/api/kitchen-notices/:id/acknowledge", (c) =>
    run(c, log, async () => {
      await requireSession(deps, c, { action: "prepare-orders" });
      const id = c.req.param("id");
      if (!isUuid(id)) throw new AppError("kitchen_notice.not_found", { noticeId: id });
      await withTransaction(deps.db, async (tx) => {
        await VENUE_SERVICE.acknowledgeKitchenNotice(tx, id);
      });
      return c.body(null, 200);
    }),
  );

  app.post("/api/ticket-items/:id/advance", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "prepare-orders" });
      const id = c.req.param("id");
      if (!isUuid(id)) throw new AppError("ticket_item.not_found", { ticketItemId: id });
      const body = await readJsonBody<{
        card?: boolean;
        undo?: StationMoveResult;
        to?: string;
        stationId?: unknown;
      }>(c);
      const stationId = requireBodyUuid(body.stationId, "stationId").toLowerCase();
      const to = body.to as TicketState;
      const result = await withTransaction(deps.db, async (tx) => {
        // A dish can change stations while the old card is still on screen.
        const [item] = await tx
          .select({ stationId: ticketItems.stationId })
          .from(ticketItems)
          .where(eq(ticketItems.id, id));
        if (item !== undefined && item.stationId !== stationId) {
          throw new AppError("device.forbidden_station", { stationId: item.stationId });
        }
        return advanceTicketItem(
          tx,
          id,
          to,
          deps.attendance === undefined
            ? undefined
            : { recorder: deps.attendance, clock: deps.clock, personId: session.personId },
          body.undo,
        );
      });
      return body.card === true ? c.json(result) : c.body(null, 200);
    }),
  );

  app.get("/api/expo/board", (c) =>
    run(c, log, async () => {
      await requireSession(deps, c);
      const board = await deps.db.withWriteLock(() =>
        readScopedPassBoard(deps.db, { stationIds: null, zoneIds: null }, { release: false }),
      );
      return c.json({ board });
    }),
  );

  mountBillReady(app, deps, log);

  app.get("/api/orders/collection/pause/:id", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders", passive: true });
      const zoneId = requireBodyUuid(c.req.param("id"), "zoneId").toLowerCase();
      return c.json(
        await deps.db.withReadTransaction(async (tx) => {
          await checkZones(tx, session, [{ zoneId }]);
          const { doc } = await readCollectionSettings(tx);
          const enabled =
            doc.enabled && doc.zoneId === zoneId && (await isCollectionCounter(tx, zoneId));
          if (!enabled) return { enabled: false, paused: false };
          const pause = await collectionPause(tx, new Date());
          return {
            enabled,
            paused: pause !== null,
            opensAt: pause?.opensAt ?? null,
            timeZone: await venueTimeZoneIn(tx),
          };
        }),
      );
    }),
  );

  app.post("/api/orders/collection/pause", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const body = asObject(await readJsonBody(c));
      const zoneId = requireBodyUuid(body.zoneId, "zoneId").toLowerCase();
      const minutes = body.minutes;
      if (minutes !== null && minutes !== 0 && minutes !== 15 && minutes !== 30 && minutes !== 60)
        throw new AppError("management.request_invalid", { field: "minutes" });
      const opensAt = await withTransaction(deps.db, async (tx) => {
        const current = await recheckFireSession(tx, session);
        await checkZones(tx, current, [{ zoneId }]);
        const { doc } = await readCollectionSettings(tx);
        if (!doc.enabled || doc.zoneId !== zoneId || !(await isCollectionCounter(tx, zoneId)))
          throw new AppError("management.request_invalid", { field: "zoneId" });
        const { revision } = await readSettings(tx, COLLECTION_PAUSE);
        const until = minutes ? Date.now() + minutes * 60000 : null;
        await saveSettings(tx, COLLECTION_PAUSE, {
          expectedRevision: revision,
          personId: current.personId,
          doc: { paused: minutes !== 0, until },
        });
        return until === null ? null : new Date(until).toISOString();
      });
      return c.json({ paused: minutes !== 0, opensAt });
    }),
  );

  app.get("/api/orders/counter-waiting", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const waiting = await listCounterWaiting({ db: deps.db });
      return c.json(await visiblePickupOrders(deps, session, waiting));
    }),
  );

  app.post("/api/orders/:id/start-now", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const id = requireUuidId(c.req.param("id"), "working_order.not_found");
      const missed = await withTransaction(deps.db, async (tx) => {
        const current = await recheckFireSession(tx, session);
        await checkKitchenOrderZone(tx, current, id);
        return releaseCollection(tx, requestCfg(deps.cfg, current), id, new Date(), "manual", log);
      });
      // Commit the tickets that did reach a station before reporting the others.
      if (missed?.refusal) throw missed.refusal;
      return c.body(null, 200);
    }),
  );

  app.post("/api/orders/:id/cancel-refunded", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const id = requireUuidId(c.req.param("id"), "working_order.not_found");
      await withTransaction(deps.db, async (tx) => {
        const current = await recheckFireSession(tx, session);
        await checkKitchenOrderZone(tx, current, id);
        const cfg = requestCfg(deps.cfg, current);
        await cancelRefundedCollection(tx, cfg, id, current.personId, new Date());
      });
      return c.body(null, 200);
    }),
  );

  app.post("/api/orders/:id/collect", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "hand-over-orders" });
      const cfg = requestCfg(deps.cfg, session);
      const id = requireUuidId(c.req.param("id"), "working_order.not_settled");
      const body = await readJsonBody<Record<string, unknown>>(c);
      const submissionId = body.submissionId === undefined ? undefined : submissionIdOf(body);
      const { confirmedUnsent } = body;
      if (
        confirmedUnsent !== undefined &&
        (!Array.isArray(confirmedUnsent) || !confirmedUnsent.every(isUuid))
      )
        throw new AppError("ticket.not_fired", { workingOrderId: id });
      await withTransaction(deps.db, async (tx) => {
        await checkKitchenOrderZone(tx, session, id);
        return handOverOrder(
          tx,
          cfg,
          id,
          submissionId,
          deps.attendance === undefined
            ? undefined
            : { recorder: deps.attendance, clock: deps.clock, personId: session.personId },
          confirmedUnsent,
        );
      });
      return c.body(null, 200);
    }),
  );

  // Re-enqueues through the same outbox a fire uses, so a broken printer cannot make it hang.
  app.post("/api/orders/:id/reprint", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const cfg = requestCfg(deps.cfg, session);
      const id = requireUuidId(c.req.param("id"), "working_order.not_found");
      await withTransaction(deps.db, async (tx) => {
        await checkKitchenOrderZone(tx, session, id);
        await reprintOrderTickets(tx, cfg, id);
      });
      return c.body(null, 200);
    }),
  );
}
