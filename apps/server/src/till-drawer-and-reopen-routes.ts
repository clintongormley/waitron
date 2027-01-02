import { withTransaction } from "@waitron/db";
import { readJsonBody } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import type { Hono } from "hono";
import { assertDeviceCapability, assertMayReopenPrinted, mayStopDishes } from "./device-session.js";
import { resolveDrawerPrinter, enqueueManualDrawerOpen } from "./receipt-print.js";
import { requestCfg } from "./request-config.js";
import { splitAfterPrint } from "./split-after-print.js";
import { requireRevision, requireUuidId } from "./till-request-fields.js";
import { run } from "./till-api-errors.js";
import type { TillApiDeps } from "./till-api-deps.js";
import {
  requireSession,
  assertRequestDevice,
  assertStillSignedIn,
  canonicaliseUuid,
} from "./till-session.js";
import { gateZones } from "./zone-access.js";
import type { Logger } from "./logger.js";
import "./errors.js";

export function mountTillDrawerAndReopenRoutes(app: Hono, deps: TillApiDeps, log: Logger): void {
  app.post("/api/drawer/open", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const cfg = requestCfg(deps.cfg, session);
      const device = session.device;
      await assertDeviceCapability(deps, c, "open-cash-drawer", "drawer_open", device);
      await assertRequestDevice(deps, c, session);
      const body = await readJsonBody<{ expectedPrinterId?: unknown }>(c);
      await withTransaction(deps.db, async (tx) => {
        await assertStillSignedIn(tx, session);
        const printer = await resolveDrawerPrinter(tx, cfg.origin);
        if (printer === undefined) {
          throw new AppError("drawer.no_printer", { deviceId: session.deviceId });
        }
        if (
          body.expectedPrinterId !== undefined &&
          canonicaliseUuid(body.expectedPrinterId) !== printer.id
        ) {
          throw new AppError("drawer.assignment_changed", {});
        }
        if (!printer.hasCashDrawer) {
          throw new AppError("drawer.not_attached", { printerId: printer.id });
        }
        await enqueueManualDrawerOpen(tx, cfg, printer.id, session.personId);
      });
      return c.body(null, 200);
    }),
  );

  app.post("/api/working-orders/:id/split-after-print", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { permission: "payment.take" });
      await assertRequestDevice(deps, c, session);
      assertMayReopenPrinted(session.device, { stopsDishes: false });
      const { personId, sessionId } = session;
      const cfg = requestCfg(deps.cfg, session);
      const id = requireUuidId(c.req.param("id"), "working_order.not_placed");
      await gateZones(deps, session, [{ orderId: id }]);
      const body = await readJsonBody<unknown>(c);
      if (typeof body !== "object" || body === null || Array.isArray(body))
        throw new AppError("management.request_invalid", { field: "body" });
      const { stopUnserved, expectedRevision, to } = body as Record<string, unknown>;
      // The new bill stays in its party: a place asked for is refused, never ignored.
      if (to !== undefined) throw new AppError("management.request_invalid", { field: "to" });
      if (stopUnserved !== undefined && typeof stopUnserved !== "boolean")
        throw new AppError("management.request_invalid", { field: "stopUnserved" });
      if (stopUnserved === true) assertMayReopenPrinted(session.device, { stopsDishes: true });
      const asked =
        expectedRevision === undefined
          ? undefined
          : requireRevision(expectedRevision, "expectedRevision");
      const saleDeps = {
        db: deps.db,
        backend: deps.backend,
        admission: deps.admission,
        clock: deps.clock,
        log,
        attendance: deps.attendance,
        invoiceEmailAvailable: deps.invoiceEmailAvailable,
      };
      const stop = { stopUnserved: stopUnserved === true, mayStop: mayStopDishes(session.device) };
      return c.json(await splitAfterPrint(saleDeps, cfg, id, { personId, sessionId }, stop, asked));
    }),
  );
}
