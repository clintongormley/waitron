import type { Hono } from "hono";
import { readSettings } from "@waitron/db";
import { readJsonBody, requireManagementSession } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { readDepartmentReceipts } from "./department-printers.js";
import type { Logger } from "./logger.js";
import type { PrintPermissionGate } from "./print-api-deps.js";
import { run } from "./print-api-errors.js";
import { requireRevision } from "./till-request-fields.js";
import { VENUE_PRINTERS, saveVenuePrinters } from "./venue-printers.js";

const PATH = "/management-api/venue-printers";

/** Bodies are screened inside `gated`, so a caller without the permission learns nothing about
 * them. */
export function mountVenuePrintersApi(app: Hono, gated: PrintPermissionGate, log: Logger): void {
  app.get(PATH, (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const view = await gated(sessionId, async (tx) => {
        const { doc, revision } = await readSettings(tx, VENUE_PRINTERS);
        return { ...doc, revision, departmentReceipts: await readDepartmentReceipts(tx) };
      });
      return c.json(view);
    }),
  );

  app.put(PATH, (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const body = await readJsonBody<Record<string, unknown>>(c);
      const saved = await gated(sessionId, (tx, personId) => {
        const parsed = VENUE_PRINTERS.parse(body);
        if (!parsed.ok) throw new AppError("management.request_invalid", { field: parsed.field });
        const expectedRevision = requireRevision(body.revision);
        return saveVenuePrinters(tx, { doc: parsed.doc, expectedRevision, personId });
      });
      return c.json({ ...saved.doc, revision: saved.revision });
    }),
  );
}
