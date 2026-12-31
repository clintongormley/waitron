import { listTableTypes } from "./table-types.js";
import { mountTableTypeRoutes } from "./table-type-routes.js";
import {
  type Transaction,
  floorZones,
  isReceiptPrinter,
  printers,
  receiptRollColumns,
  readVenueSettings,
} from "@waitron/db";
import { tablePaymentOffered, tableReceiptEmailAvailable } from "./table-payment.js";
import { enqueuePrintJob } from "@waitron/printing";
import {
  type Logger,
  requireManagementSession,
  readJsonBody,
  requireBodyUuid,
} from "@waitron/server-kit";
import { contentLanguagesOr, savedContentLanguagesIn } from "@waitron/menu";
import {
  isUuid,
  AppError,
  FALLBACK_LOCALE,
  matchLanguage,
  OUTPUT_LANGUAGES,
  type OutputLanguage,
} from "@waitron/shared";
import { readZoneDeleteImpact, deleteZone } from "@waitron/venue-service";
import { and, asc, eq } from "drizzle-orm";
import type { Hono } from "hono";
// Error declarations for host codes thrown here, including `zone.not_found`.
import "./errors.js";
import { floorDeletionFor } from "./floor-delete.js";
import { type ZonePlanSave, readLayout, saveLayout } from "./floor-plan.js";
import type { ManagementApiDeps } from "./management-api-deps.js";
import { run, runBodyTables, runTableLabels } from "./management-api-errors.js";
import { withVenueAuth } from "./management-request-fields.js";
import { holdersOf } from "./parties.js";
import { tableCodes } from "./guest-visit.js";
import { TABLE_LABEL_NOTE } from "./i18n/table-label.js";
import { drawTableLabels } from "./table-label.js";
import { listZones, updateZone, listTables } from "./tables.js";

function requireZoneId(id: string): string {
  if (!isUuid(id)) throw new AppError("zone.not_found", { zoneId: id });
  return id;
}
function requireSetId(id: string): string {
  if (!isUuid(id)) throw new AppError("floor_plan_set.not_found", { setId: id });
  return id;
}

async function requireLiveZone(tx: Transaction, id: string): Promise<void> {
  const [zone] = await tx
    .select({ id: floorZones.id })
    .from(floorZones)
    .where(and(eq(floorZones.id, id), eq(floorZones.active, true)));
  if (zone === undefined) throw new AppError("zone.not_found", { zoneId: id });
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function requireTableIds(ids: unknown): string[] {
  const listed = Array.isArray(ids) && ids.length && ids.every((id) => typeof id === "string");
  if (!listed || new Set(ids).size !== ids.length)
    throw new AppError("management.request_invalid", { field: "tables" });
  return ids;
}
function stringUnlessNullish(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new AppError("management.request_invalid", { field });
  return value;
}
/**
 * The shape of a floor-plan save; `saveLayout` checks the values. A null id, live table or
 * short name is absent, as the read shape sends them.
 */
function parseZonePlanSave(body: unknown): ZonePlanSave {
  const refuse = (field: string): never => {
    throw new AppError("management.request_invalid", { field });
  };
  if (!isRecord(body)) refuse("body");
  const { revision, tables } = body as Record<string, unknown>;
  if (typeof revision !== "number") refuse("revision");
  if (!Array.isArray(tables)) refuse("tables");
  return {
    revision: revision as number,
    tables: (tables as unknown[]).map((table, index) => {
      const at = `tables.${index}`;
      if (!isRecord(table)) return refuse(at);
      if (typeof table.key !== "string") refuse(`${at}.key`);
      if (typeof table.label !== "string") refuse(`${at}.label`);
      if (typeof table.fixed !== "boolean") refuse(`${at}.fixed`);
      if (table.placement !== null && !isRecord(table.placement)) refuse(`${at}.placement`);
      const id = stringUnlessNullish(table.id, `${at}.id`);
      const typeId = stringUnlessNullish(table.typeId, `${at}.typeId`);
      const shortName = stringUnlessNullish(table.shortName, `${at}.shortName`);
      const partKeys = table.partKeys;
      if (!Array.isArray(partKeys) || !partKeys.every((key) => typeof key === "string")) {
        return refuse(`${at}.partKeys`);
      }
      if (!partKeys.length && !typeId) {
        throw new AppError("floor_plan.table_type_required", { field: `${at}.typeId` });
      }
      return {
        ...(id === undefined ? {} : { id }),
        ...(typeId === undefined ? {} : { typeId }),
        key: table.key as string,
        label: table.label as string,
        seats: partKeys.length ? (table.seats as number | null) : null,
        fixed: table.fixed as boolean,
        placement: table.placement as ZonePlanSave["tables"][number]["placement"],
        partKeys: partKeys as string[],
        ...(shortName === undefined ? {} : { shortName }),
      };
    }),
  };
}

export function mountManagementFloorRoutes(app: Hono, deps: ManagementApiDeps, log: Logger): void {
  mountTableTypeRoutes(app, deps, log);
  // ── Zones and tables ──
  app.get("/management-api/zones", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const zones = await withVenueAuth(deps, sessionId, (tx) => listZones(tx));
      return c.json(zones);
    }),
  );

  app.patch("/management-api/zones/:id", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireZoneId(c.req.param("id"));
      const body = await readJsonBody<unknown>(c);
      if (!isRecord(body)) throw new AppError("management.request_invalid", { field: "body" });
      for (const field of ["active", "displayOrder"]) {
        if (Object.hasOwn(body, field)) throw new AppError("management.request_invalid", { field });
      }
      const { name } = body;
      if (name !== undefined && typeof name !== "string")
        throw new AppError("management.request_invalid", { field: "name" });
      await withVenueAuth(deps, sessionId, async (tx) => {
        if (name === undefined) await requireLiveZone(tx, id);
        else await updateZone(tx, id, { name });
      });
      return c.body(null, 204);
    }),
  );

  app.get("/management-api/zones/:id/delete-impact", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireZoneId(c.req.param("id"));
      return c.json(
        await withVenueAuth(deps, sessionId, async (tx) => {
          await requireLiveZone(tx, id);
          return readZoneDeleteImpact(
            tx,
            floorDeletionFor(deps.tableRemovals ?? []),
            id,
            new Date(),
          );
        }),
      );
    }),
  );

  app.delete("/management-api/zones/:id", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireZoneId(c.req.param("id"));
      if ((await c.req.text()) !== "")
        throw new AppError("management.request_invalid", { field: "body" });
      return c.json(
        await withVenueAuth(deps, sessionId, async (tx) => {
          await requireLiveZone(tx, id);
          return deleteZone(tx, floorDeletionFor(deps.tableRemovals ?? []), id, new Date());
        }),
      );
    }),
  );

  app.get("/management-api/floor-plan-sets/:setId/zones/:zoneId/floor-plan", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const at = {
        setId: requireSetId(c.req.param("setId")),
        zoneId: requireZoneId(c.req.param("zoneId")),
      };
      return c.json(
        await withVenueAuth(deps, sessionId, async (tx) => {
          const plan = await readLayout(tx, at);
          return { ...plan, tableTypes: await listTableTypes(tx, plan.departmentId) };
        }),
      );
    }),
  );

  app.put("/management-api/floor-plan-sets/:setId/zones/:zoneId/floor-plan", (c) =>
    runBodyTables(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const at = {
        setId: requireSetId(c.req.param("setId")),
        zoneId: requireZoneId(c.req.param("zoneId")),
      };
      const input = parseZonePlanSave(await readJsonBody<unknown>(c));
      const now = new Date();
      const saved = await withVenueAuth(deps, sessionId, (tx) =>
        saveLayout(tx, deps.tableRemovals ?? [], at, input, now),
      );
      return c.json(saved);
    }),
  );

  async function tableMenu() {
    const cloud = deps.tableCodeCloud;
    if (!cloud?.isPrimary()) return undefined;
    const menu = await cloud.status();
    return cloud.isPrimary() ? menu : undefined;
  }

  app.get("/management-api/table-codes/address", (c) =>
    run(c, log, async () => {
      await withVenueAuth(deps, requireManagementSession(c), async () => {});
      c.header("Cache-Control", "no-store");
      const menu = await tableMenu();
      if (menu?.status === "ready")
        return c.json({ status: "ready", publicAddressUrl: menu.publicAddressUrl });
      return c.json({ status: menu?.status === "disconnected" ? "disconnected" : "not_ready" });
    }),
  );

  app.get("/management-api/table-codes/availability", (c) =>
    run(c, log, async () => {
      c.header("Cache-Control", "no-store");
      return c.json(
        await withVenueAuth(deps, requireManagementSession(c), async (tx) => ({
          card: await tablePaymentOffered(tx, deps.paymentsEnabled),
          email: await tableReceiptEmailAvailable(tx, { ...deps, log }),
        })),
      );
    }),
  );

  /** Every table that can have a printed code, or that zone's, and the words printed with each. */
  async function codeSheet(tx: Transaction, zone?: string) {
    const codes = await tableCodes(tx, deps.credentialKeyRing, false);
    const tables = await listTables(tx, new Date(), { includeDisabled: "planned" });
    const { doc } = await readVenueSettings(tx);
    const { defaultLanguage } = contentLanguagesOr(
      savedContentLanguagesIn(doc),
      deps.venueLocale ?? FALLBACK_LOCALE,
    );
    const words = matchLanguage([defaultLanguage], OUTPUT_LANGUAGES) ?? "en";
    return {
      venueName: doc.name,
      note: TABLE_LABEL_NOTE[words as OutputLanguage],
      tables: tables
        .filter(({ zoneId }) => zone === undefined || zoneId === zone)
        .map(({ id, label }) => ({ id, label, code: codes.get(id)! })),
    };
  }

  app.post("/management-api/zones/:id/table-codes", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireZoneId(c.req.param("id"));
      const sheet = await withVenueAuth(deps, sessionId, async (tx) => {
        await requireLiveZone(tx, id);
        return codeSheet(tx, id);
      });
      c.header("Cache-Control", "no-store");
      const menu = await tableMenu();
      return c.json(
        menu?.status === "ready" ? { origin: menu.origin, ...sheet } : { origin: null, tables: [] },
      );
    }),
  );

  // The usual printer list needs `hardware.manage`, which a person printing codes may not hold.
  app.get("/management-api/table-codes/printers", (c) =>
    run(c, log, async () => {
      const rows = await withVenueAuth(deps, requireManagementSession(c), (tx) =>
        tx
          .select({
            id: printers.id,
            name: printers.name,
            paperWidth: receiptRollColumns.paperWidth,
          })
          .from(printers)
          .where(and(isReceiptPrinter(), eq(printers.active, true)))
          .orderBy(asc(printers.name), asc(printers.id)),
      );
      return c.json(rows);
    }),
  );

  // Answers queued: 0 when the table codes' address is not ready.
  app.post("/management-api/table-codes/print", (c) =>
    runTableLabels(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const body = await readJsonBody<{ printerId?: unknown; tables?: unknown }>(c);
      const printerId = requireBodyUuid(body.printerId, "printerId");
      const ids = requireTableIds(body.tables);
      const { printer, sheet } = await withVenueAuth(deps, sessionId, async (tx) => {
        const [printer] = await tx
          .select(receiptRollColumns)
          .from(printers)
          .where(and(isReceiptPrinter(), eq(printers.id, printerId), eq(printers.active, true)));
        if (printer === undefined) throw new AppError("printer.not_found", { id: printerId });
        const sheet = await codeSheet(tx);
        const byId = new Map(sheet.tables.map((table) => [table.id, table]));
        const tables = ids.map((tableId) => {
          const table = byId.get(tableId);
          if (table === undefined) throw new AppError("table.not_found", { tableId });
          return table;
        });
        return { printer, sheet: { ...sheet, tables } };
      });
      const menu = await tableMenu();
      if (menu?.status !== "ready") return c.json({ queued: 0 });
      const labels = await drawTableLabels(printer, sheet, menu.origin);
      // Its own transaction: drawing the labels must not hold the write lock.
      await withVenueAuth(deps, sessionId, async (tx) => {
        for (const label of labels) await enqueuePrintJob(tx, printerId, label, "equipment_label");
      });
      return c.json({ queued: labels.length }, 202);
    }),
  );

  app.post("/management-api/table-codes/replace", (c) =>
    runBodyTables(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const body = await readJsonBody<{ tables?: unknown }>(c);
      await withVenueAuth(deps, sessionId, async (tx) => {
        const ids = requireTableIds(body.tables);
        const codes = await tableCodes(tx, deps.credentialKeyRing, new Set(ids));
        for (const tableId of ids)
          if (!codes.has(tableId)) throw new AppError("table.not_found", { tableId });
      });
      return c.body(null, 204);
    }),
  );

  app.get("/management-api/tables", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const tables = await withVenueAuth(deps, sessionId, async (tx) => {
        const listed = await listTables(tx, new Date(), {
          includeDisabled: c.req.query("includeDisabled") === "true",
        });
        const holders = await holdersOf(
          tx,
          listed.map(({ id }) => id),
        );
        return listed.map((table) => ({ ...table, ...(holders.has(table.id) && { inUse: true }) }));
      });
      return c.json(tables);
    }),
  );
}
