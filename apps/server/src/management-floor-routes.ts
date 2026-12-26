import {
  type Transaction,
  floorZones,
  isReceiptPrinter,
  printers,
  receiptRollColumns,
  readSettings,
  saveSettings,
  readVenueSettings,
} from "@waitron/db";
import { PAYMENTS_SETTINGS, readPaymentsSettings } from "@waitron/payments";
import { sumUpConnectedIn } from "./outside-card.js";
import { tableReceiptEmailAvailable } from "./table-payment.js";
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
import { TABLE_APPROVAL_SETTINGS, readZoneDeleteImpact, deleteZone } from "@waitron/venue-service";
import { and, asc, eq } from "drizzle-orm";
import type { Hono } from "hono";
// Error declarations for host codes thrown here, including `zone.not_found`.
import "./errors.js";
import { floorDeletionFor } from "./floor-delete.js";
import { type ZonePlanSave, readLayout, saveLayout } from "./floor-plan.js";
import type { ManagementApiDeps } from "./management-api-deps.js";
import { run, runBodyTables, runTableLabels } from "./management-api-errors.js";
import { withVenueAuth, parseDisplayOrder } from "./management-request-fields.js";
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
  if (!Array.isArray(ids) || !ids.length || !ids.every((id) => typeof id === "string"))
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
      const shortName = stringUnlessNullish(table.shortName, `${at}.shortName`);
      const partKeys = table.partKeys;
      if (!Array.isArray(partKeys) || !partKeys.every((key) => typeof key === "string")) {
        refuse(`${at}.partKeys`);
      }
      return {
        ...(id === undefined ? {} : { id }),
        key: table.key as string,
        label: table.label as string,
        seats: table.seats as number | null,
        fixed: table.fixed as boolean,
        placement: table.placement as ZonePlanSave["tables"][number]["placement"],
        partKeys: partKeys as string[],
        ...(shortName === undefined ? {} : { shortName }),
      };
    }),
  };
}

export function mountManagementFloorRoutes(app: Hono, deps: ManagementApiDeps, log: Logger): void {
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
      const body = await readJsonBody<{ name?: unknown; displayOrder?: unknown; active?: unknown }>(
        c,
      );
      if (typeof body !== "object" || body === null || Array.isArray(body)) {
        throw new AppError("management.request_invalid", { field: "body" });
      }
      if (Object.hasOwn(body, "active"))
        throw new AppError("management.request_invalid", { field: "active" });
      const patch: { name?: string; displayOrder?: number } = {};
      if (body.name !== undefined) {
        if (typeof body.name !== "string")
          throw new AppError("management.request_invalid", { field: "name" });
        patch.name = body.name;
      }
      if (body.displayOrder !== undefined)
        patch.displayOrder = parseDisplayOrder(body.displayOrder);
      await withVenueAuth(deps, sessionId, async (tx) => {
        await requireLiveZone(tx, id);
        if (Object.keys(patch).length > 0) await updateZone(tx, id, patch);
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
      return c.json(await withVenueAuth(deps, sessionId, (tx) => readLayout(tx, at)));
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
      const status = (await tableMenu())?.status;
      return c.json({
        status: status === "ready" || status === "disconnected" ? status : "not_ready",
      });
    }),
  );

  const approvalPath = "/management-api/table-codes/approval";
  app.get(approvalPath, (c) =>
    run(c, log, async () => {
      c.header("Cache-Control", "no-store");
      const { doc, revision } = await withVenueAuth(deps, requireManagementSession(c), (tx) =>
        readSettings(tx, TABLE_APPROVAL_SETTINGS),
      );
      return c.json({ ...doc, revision });
    }),
  );
  app.put(approvalPath, (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const body = await readJsonBody<unknown>(c);
      const saved = await withVenueAuth(deps, sessionId, (tx, personId) => {
        if (!isRecord(body)) throw new AppError("management.request_invalid", { field: "body" });
        const { revision, ...limits } = body;
        if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0)
          throw new AppError("management.request_invalid", { field: "revision" });
        const parsed = TABLE_APPROVAL_SETTINGS.parse(limits);
        if (!parsed.ok) throw new AppError("management.request_invalid", { field: parsed.field });
        return saveSettings(tx, TABLE_APPROVAL_SETTINGS, {
          doc: parsed.doc,
          expectedRevision: revision,
          personId,
        });
      });
      return c.json({ ...saved.doc, revision: saved.revision });
    }),
  );

  const paymentPath = "/management-api/table-codes/payment";
  const payment = { ...deps, log };
  const availability = async (tx: Transaction, providers: Record<string, boolean>) => ({
    card: await sumUpConnectedIn(tx, providers, deps.paymentsEnabled),
    email: await tableReceiptEmailAvailable(tx, payment),
  });
  app.get(paymentPath, (c) =>
    run(c, log, async () => {
      c.header("Cache-Control", "no-store");
      return c.json(
        await withVenueAuth(deps, requireManagementSession(c), async (tx) => {
          const { doc, revision } = await readPaymentsSettings(tx);
          return {
            revision,
            phonePayment: doc.phonePayment === true,
            ...(await availability(tx, doc.providers)),
          };
        }),
      );
    }),
  );
  app.put(paymentPath, (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const body = await readJsonBody<unknown>(c);
      return withVenueAuth(deps, sessionId, async (tx, personId) => {
        if (!isRecord(body) || typeof body.phonePayment !== "boolean")
          throw new AppError("management.request_invalid", { field: "phonePayment" });
        const { phonePayment, revision } = body;
        if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0)
          throw new AppError("management.request_invalid", { field: "revision" });
        const { doc } = await readPaymentsSettings(tx);
        const ready = await availability(tx, doc.providers);
        if (phonePayment && !(ready.card && ready.email))
          return c.json({ error: { code: "payment.not_offered", params: ready } }, 409);
        const saved = await saveSettings(tx, PAYMENTS_SETTINGS, {
          doc: { ...doc, phonePayment },
          expectedRevision: revision,
          personId,
        });
        return c.json({ revision: saved.revision, phonePayment, ...ready });
      });
    }),
  );

  /** Every table that can have a printed code, and the words printed with each. */
  async function codeSheet(tx: Transaction) {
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
      language: defaultLanguage,
      note: TABLE_LABEL_NOTE[words as OutputLanguage],
      tables: tables.map(({ id, label, zoneId }) => ({ id, label, zoneId, code: codes.get(id)! })),
    };
  }

  app.post("/management-api/zones/:id/table-codes", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireZoneId(c.req.param("id"));
      const sheet = await withVenueAuth(deps, sessionId, async (tx) => {
        await requireLiveZone(tx, id);
        const { tables, ...words } = await codeSheet(tx);
        return {
          ...words,
          tables: tables
            .filter((table) => table.zoneId === id)
            .map(({ id, label, code }) => ({ id, label, code })),
        };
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

  // Answers `queued: 0` only when the venue has no online address to print.
  app.post("/management-api/table-codes/print", (c) =>
    runTableLabels(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const body = await readJsonBody<{ printerId?: unknown; tables?: unknown }>(c);
      const { printerId, printer, sheet, tables } = await withVenueAuth(
        deps,
        sessionId,
        async (tx) => {
          const printerId = requireBodyUuid(body.printerId, "printerId");
          const ids = requireTableIds(body.tables);
          if (new Set(ids).size !== ids.length)
            throw new AppError("management.request_invalid", { field: "tables" });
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
          return { printerId, printer, sheet, tables };
        },
      );
      const menu = await tableMenu();
      if (menu?.status !== "ready") return c.json({ queued: 0 });
      const labels = await drawTableLabels(printer, {
        heading: sheet.venueName,
        note: sheet.note,
        tables: tables.map(({ label, code }) => ({
          label,
          url: `${menu.origin}/_order/t/${code}`,
        })),
      });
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
      const tables = await withVenueAuth(deps, sessionId, (tx) =>
        listTables(tx, new Date(), {
          includeDisabled: c.req.query("includeDisabled") === "true",
        }),
      );
      return c.json(tables);
    }),
  );
}
