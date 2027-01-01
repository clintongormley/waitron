import type { Transaction } from "@waitron/db";
import { authorizeManager } from "@waitron/identity";
import { parseStationTimingPatch } from "@waitron/provisioning";
import {
  requireEnum,
  requireNullableBodyUuid,
  requireString,
  requireUuidParam,
  type Logger,
  requireManagementSession,
  readJsonBody,
} from "@waitron/server-kit";
import {
  STATION_COLOURS,
  TICKET_GROUPINGS,
  BUMP_MODES,
  CHANGES_AFTER_SENDING,
  AppError,
} from "@waitron/shared";
import type { Hono } from "hono";
import { createStation, listStations, updateStation, setDefaultStation } from "./kitchen.js";
import type { ManagementApiDeps } from "./management-api-deps.js";
import { runBodyPrinters, run } from "./management-api-errors.js";
import { withVenueAuth, withVenueReadAuth, requireStationId } from "./management-request-fields.js";
import { object, refuseRetiredFields, invalid } from "./menu-request-fields.js";
import { readPassCoverage } from "./pass-coverage.js";
import { readStationDeleteImpact, deleteStation } from "./station-delete.js";

function stationFields(value: unknown, creating: boolean) {
  const body = object(value, "body");
  if (!creating) refuseRetiredFields(body, ["active"]);
  const name = creating || body.name !== undefined ? requireString(body.name, "name") : undefined;
  refuseRetiredFields(body, creating ? ["displayOrder", "isDefault"] : ["displayOrder"]);
  const fields: Parameters<typeof updateStation>[2] = {};
  for (const field of [
    "waitsForPass",
    "showsRestOfOrder",
    "printMovedSlips",
    "printHeldWork",
  ] as const) {
    const flag = body[field];
    if (flag === undefined) continue;
    if (typeof flag !== "boolean") invalid(field);
    fields[field] = flag;
  }
  if (body.colour !== undefined)
    fields.colour = requireEnum(body.colour, "colour", STATION_COLOURS);
  if (body.ticketGrouping !== undefined)
    fields.ticketGrouping = requireEnum(body.ticketGrouping, "ticketGrouping", TICKET_GROUPINGS);
  if (body.bumpMode !== undefined)
    fields.bumpMode = requireEnum(body.bumpMode, "bumpMode", BUMP_MODES);
  if (body.changesAfterSending !== undefined)
    fields.changesAfterSending = requireEnum(
      body.changesAfterSending,
      "changesAfterSending",
      CHANGES_AFTER_SENDING,
    );
  if (body.whenClosedSendsTo !== undefined)
    fields.whenClosedSendsTo =
      requireNullableBodyUuid(body.whenClosedSendsTo, "whenClosedSendsTo")?.toLowerCase() ?? null;
  if (name !== undefined) fields.name = name;
  if (body.printerIds !== undefined) fields.printerIds = parseStationPrinterIds(body.printerIds);
  return { fields, thresholds: parseStationTimingPatch(body) };
}
function parseStationPrinterIds(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    value.some((id) => typeof id !== "string") ||
    new Set(value).size !== value.length
  ) {
    throw new AppError("management.request_invalid", { field: "printerIds" });
  }
  return value.map((id: string) => requireUuidParam(id, "PrinterId"));
}
/** A station's printers need `hardware.manage` beside the `venue.configure` the route checks. */
async function authorizeStationPrinters(
  tx: Transaction,
  sessionId: string,
  printerIds: readonly string[] | undefined,
): Promise<void> {
  if (printerIds === undefined) return;
  await authorizeManager(tx, { managementSessionId: sessionId, permission: "hardware.manage" });
}

export function mountManagementStationRoutes(
  app: Hono,
  deps: ManagementApiDeps,
  log: Logger,
): void {
  // ── Kitchen stations and routing ──
  app.post("/management-api/stations", (c) =>
    runBodyPrinters(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const { fields, thresholds } = stationFields(await readJsonBody(c), true);
      const { name, colour, waitsForPass, printerIds, ...advanced } = fields;
      const result = await withVenueAuth(deps, sessionId, async (tx) => {
        await authorizeStationPrinters(tx, sessionId, printerIds);
        const station = await createStation(tx, {
          name: name!,
          colour,
          thresholds,
          printerIds,
          waitsForPass,
        });
        if (Object.keys(advanced).length > 0) await updateStation(tx, station.id, advanced);
        return station;
      });
      return c.json(result, 201);
    }),
  );

  app.get("/management-api/stations", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const stations = await withVenueReadAuth(deps, sessionId, (tx) => listStations(tx));
      return c.json(stations);
    }),
  );

  app.get("/management-api/stations/pass-coverage", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const result = await withVenueAuth(deps, sessionId, (tx) => readPassCoverage(tx));
      return c.json(result);
    }),
  );

  app.patch("/management-api/stations/:id", (c) =>
    runBodyPrinters(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireStationId(c.req.param("id"));
      const { fields, thresholds } = stationFields(await readJsonBody(c), false);
      const patch = { ...fields, ...thresholds };
      await withVenueAuth(deps, sessionId, async (tx) => {
        await authorizeStationPrinters(tx, sessionId, patch.printerIds);
        await updateStation(tx, id, patch);
      });
      return c.body(null, 204);
    }),
  );

  app.get("/management-api/stations/:id/delete-impact", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireStationId(c.req.param("id"));
      const includeRoutes = c.req.query("includeRoutes") !== "false";
      return c.json(
        await withVenueAuth(deps, sessionId, (tx) =>
          readStationDeleteImpact(tx, id, includeRoutes),
        ),
      );
    }),
  );

  app.delete("/management-api/stations/:id", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireStationId(c.req.param("id"));
      if ((await c.req.text()) !== "")
        throw new AppError("management.request_invalid", { field: "body" });
      return c.json(await withVenueAuth(deps, sessionId, (tx) => deleteStation(tx, id)));
    }),
  );

  app.post("/management-api/stations/:id/default", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireStationId(c.req.param("id"));
      await withVenueAuth(deps, sessionId, (tx) => setDefaultStation(tx, id));
      return c.body(null, 204);
    }),
  );
}
