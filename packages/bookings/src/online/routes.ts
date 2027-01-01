import "../errors.js";
import type { Context, Hono } from "hono";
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
  readSeasonPaint,
  readSpecialDayPaint,
  saveSeasonPaint,
  saveSpecialDayPaint,
} from "./paint.js";
import { listPauses, setPause } from "./pause.js";
import { parseBookingProfile } from "./profile.js";
import { createProfile, deleteProfile, readProfileList, saveProfile } from "./profiles.js";
import {
  dashboardSettings,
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
  "season.not_found": 404,
  "special_day.not_found": 404,
  "booking_profile.not_found": 404,
  "booking_profile.name_taken": 409,
  "booking_profile.painted": 409,
};

const run = createErrorBoundary(STATUS, "booking.failed");
const runRead = createErrorBoundary({ ...STATUS, "settings.invalid": 500 }, "booking.failed");

const DEPARTMENT = "/management-api/bookings/departments/:departmentId";
const SETTINGS = `${DEPARTMENT}/settings`;
const PAUSE = `${DEPARTMENT}/pause`;
const PROFILES = `${DEPARTMENT}/profiles`;

export function mountOnlineBooking(app: Hono, { db }: ModuleRouteContext, log: Logger): void {
  const gated = <T>(
    managementSessionId: string,
    permission: "venue.view" | "venue.configure" | "booking.manage",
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
        await gated(sessionId, "venue.view", async (tx) =>
          dashboardSettings(tx, await readOnlineBookingSettings(tx, departmentId)),
        ),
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
        await gated(sessionId, "venue.configure", async (tx, personId) =>
          dashboardSettings(
            tx,
            await saveOnlineBookingSettings(tx, departmentId, { ...change, personId }),
          ),
        ),
      );
    }),
  );

  app.get("/management-api/bookings/pauses", (c) =>
    runRead(c, log, async () => {
      const sessionId = requireManagementSession(c);
      return c.json(await gated(sessionId, "booking.manage", (tx) => listPauses(tx, new Date())));
    }),
  );

  // No field of this body reaches a settings document, so `settings.invalid` is a stored one.
  app.post(PAUSE, (c) =>
    runRead(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const departmentId = requireUuidParam(c.req.param("departmentId"), "DepartmentId");
      const body = await readJsonBody<Record<string, unknown>>(c);
      onlyKeys(body, ["paused"]);
      const { paused } = body;
      if (typeof paused !== "boolean")
        throw new AppError("management.request_invalid", { field: "paused" });
      const now = new Date();
      return c.json(
        await gated(sessionId, "booking.manage", (tx, personId) =>
          setPause(tx, departmentId, paused, { now, personId }),
        ),
      );
    }),
  );

  app.get(PROFILES, (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const departmentId = requireUuidParam(c.req.param("departmentId"), "DepartmentId");
      return c.json(
        await gated(sessionId, "venue.view", (tx) => readProfileList(tx, departmentId, new Date())),
      );
    }),
  );

  app.post(PROFILES, (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const departmentId = requireUuidParam(c.req.param("departmentId"), "DepartmentId");
      const input = parseBookingProfile(await readJsonBody<unknown>(c));
      const created = await gated(sessionId, "venue.configure", (tx) =>
        createProfile(tx, departmentId, input),
      );
      return c.json(created, 201);
    }),
  );

  app.put(`${PROFILES}/:profileId`, (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const departmentId = requireUuidParam(c.req.param("departmentId"), "DepartmentId");
      const profileId = requireUuidParam(c.req.param("profileId"), "BookingProfileId");
      const input = parseBookingProfile(await readJsonBody<unknown>(c));
      return c.json(
        await gated(sessionId, "venue.configure", (tx) =>
          saveProfile(tx, departmentId, profileId, input),
        ),
      );
    }),
  );

  app.delete(`${PROFILES}/:profileId`, (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const departmentId = requireUuidParam(c.req.param("departmentId"), "DepartmentId");
      const profileId = requireUuidParam(c.req.param("profileId"), "BookingProfileId");
      await gated(sessionId, "venue.configure", (tx) =>
        deleteProfile(tx, departmentId, profileId, new Date()),
      );
      return c.body(null, 204);
    }),
  );

  for (const [paint, idName, read, save] of [
    ["seasons", "SeasonId", readSeasonPaint, saveSeasonPaint],
    ["special-days", "SpecialDayId", readSpecialDayPaint, saveSpecialDayPaint],
  ] as const) {
    const asked = (c: Context, param: { departmentId: string; id: string }) => ({
      sessionId: requireManagementSession(c),
      departmentId: requireUuidParam(param.departmentId, "DepartmentId"),
      id: requireUuidParam(param.id, idName),
    });
    app.get(`${DEPARTMENT}/paint/${paint}/:id`, (c) =>
      run(c, log, async () => {
        const { sessionId, departmentId, id } = asked(c, c.req.param());
        return c.json(
          await gated<object>(sessionId, "venue.view", (tx) =>
            read(tx, departmentId, id, new Date()),
          ),
        );
      }),
    );

    app.put(`${DEPARTMENT}/paint/${paint}/:id`, (c) =>
      run(c, log, async () => {
        const { sessionId, departmentId, id } = asked(c, c.req.param());
        const body = await readJsonBody<Record<string, unknown>>(c);
        onlyKeys(body, ["days"]);
        const at = new Date();
        return c.json(
          await gated<object>(sessionId, "venue.configure", async (tx) => {
            await save(tx, departmentId, id, body.days, at);
            return read(tx, departmentId, id, at);
          }),
        );
      }),
    );
  }
}
