import type { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { withTransaction, type Transaction } from "@waitron/db";
import { authorizeManager } from "@waitron/identity";
import type { ModuleRouteContext } from "@waitron/module";
import {
  createErrorBoundary,
  readJsonBody,
  requireManagementSession,
  requireUuidParam,
  type Logger,
} from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { onlyKeys } from "@waitron/venue-service";
import {
  readOnlineBookingSettings,
  saveOnlineBookingSettings,
  type OnlineBookingSettings,
} from "./settings.js";

const STATUS: Record<string, ContentfulStatusCode> = {
  "management_session.required": 401,
  "management_session.expired": 401,
  "person.suspended": 403,
  "authorization.not_permitted": 403,
  "department.not_found": 404,
  "settings.out_of_date": 409,
};

const run = createErrorBoundary(STATUS, "booking.failed");
const runRead = createErrorBoundary({ ...STATUS, "settings.invalid": 500 }, "booking.failed");

const DEPARTMENT = "/management-api/bookings/departments/:departmentId";
const SETTINGS = `${DEPARTMENT}/settings`;

export function mountOnlineBooking(app: Hono, { db }: ModuleRouteContext, log: Logger): void {
  const gated = <T>(
    managementSessionId: string,
    permission: "venue.view" | "venue.configure",
    work: (tx: Transaction, personId: string) => Promise<T>,
  ): Promise<T> =>
    withTransaction(db, async (tx) => {
      const { authorizedBy } = await authorizeManager(tx, { managementSessionId, permission });
      return work(tx, authorizedBy);
    });

  app.get(SETTINGS, (c) =>
    runRead(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const departmentId = requireUuidParam(c.req.param("departmentId"), "DepartmentId");
      return c.json(
        await gated(sessionId, "venue.view", (tx) => readOnlineBookingSettings(tx, departmentId)),
      );
    }),
  );

  app.put(SETTINGS, (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const departmentId = requireUuidParam(c.req.param("departmentId"), "DepartmentId");
      const body = await readJsonBody<Record<string, unknown>>(c);
      onlyKeys(body, ["doc", "expectedRevision"]);
      const { expectedRevision } = body;
      if (!Number.isSafeInteger(expectedRevision) || (expectedRevision as number) < 0)
        throw new AppError("management.request_invalid", { field: "expectedRevision" });
      const change = {
        doc: body.doc as OnlineBookingSettings,
        expectedRevision: expectedRevision as number,
      };
      return c.json(
        await gated(sessionId, "venue.configure", (tx, personId) =>
          saveOnlineBookingSettings(tx, departmentId, { ...change, personId }),
        ),
      );
    }),
  );
}
