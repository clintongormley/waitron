import type { Hono } from "hono";
import { type Logger, requireManagementSession, readJsonBody } from "@waitron/server-kit";
import type { ManagementApiDeps } from "./management-api-deps.js";
import { run } from "./management-api-errors.js";
import { withVenueAuth, withVenueReadAuth } from "./management-request-fields.js";
import { addTableType, changeTableType, deleteTableType, listTableTypes } from "./table-types.js";

export function mountTableTypeRoutes(app: Hono, deps: ManagementApiDeps, log: Logger) {
  const collection = "/management-api/departments/:id/table-types";
  const item = "/management-api/table-types/:id";
  app.get(collection, (c) =>
    run(c, log, async () => {
      const id = c.req.param("id");
      return c.json(
        await withVenueReadAuth(deps, requireManagementSession(c), (tx) => listTableTypes(tx, id)),
      );
    }),
  );
  app.post(collection, (c) =>
    run(c, log, async () => {
      const session = requireManagementSession(c);
      const id = c.req.param("id");
      const body = await readJsonBody<unknown>(c);
      return c.json(await withVenueAuth(deps, session, (tx) => addTableType(tx, id, body)), 201);
    }),
  );
  app.patch(item, (c) =>
    run(c, log, async () => {
      const session = requireManagementSession(c);
      const id = c.req.param("id");
      const body = await readJsonBody<unknown>(c);
      await withVenueAuth(deps, session, (tx) => changeTableType(tx, id, body, new Date()));
      return c.body(null, 204);
    }),
  );
  app.delete(item, (c) =>
    run(c, log, async () => {
      const id = c.req.param("id");
      await withVenueAuth(deps, requireManagementSession(c), (tx) => deleteTableType(tx, id));
      return c.body(null, 204);
    }),
  );
}
