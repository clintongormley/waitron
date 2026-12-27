import { outgoingOf, restartAfterResponse } from "./restart-after-response.js";
import { isRemoteStaffRequest, managementOriginFor } from "./request-from-box.js";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  readSettings,
  VENUE_SETTINGS,
  readVenueSettings,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import {
  authorizeManager,
  endOutsideManagementSessions,
  requireFreshManagementSignIn,
  withPassiveManagementRead,
} from "@waitron/identity";
import { AppError } from "@waitron/shared";
import {
  createErrorBoundary,
  readRawJsonBody,
  requireManagementSession,
} from "@waitron/server-kit";
import type { Logger } from "./logger.js";
import { menusLosingTheirAddress } from "./cloud-boot-connection.js";
import type { CloudChoice, CloudConnection } from "./cloud-client.js";
import { errorReportExampleField, type createCloudErrorReports } from "./cloud-error-reports.js";
import { mountCloudSignInCallback } from "./cloud-sign-in-callback.js";
import { sentFromThisOrigin } from "./own-page.js";
import { cloudSignInId, readCloudSignInReturn } from "./cloud-sign-in.js";
import type { CloudReplacement } from "./cloud-replacement.js";
import "./errors.js";
import { readEmergencyPeople, readOutsideDashboardPeople } from "./cloud-emergency-people.js";
export interface CloudApiDeps {
  db: Database;
  connection?: CloudConnection;
  closeOutsideStreams?: () => void;
  closeOutsideListener?: () => Promise<void>;
  outsideHostname?: () => Promise<string | undefined>;
  checkOutsideDashboard?: (hostname: string) => Promise<void>;
  errorReports?: Pick<ReturnType<typeof createCloudErrorReports>, "enabled" | "setEnabled">;
  replacement?: Pick<
    CloudReplacement,
    | "status"
    | "hasProposal"
    | "approval"
    | "eligible"
    | "prepare"
    | "check"
    | "reissue"
    | "recordStop"
    | "retire"
  >;
  managementOrigin: string;
  signInCallback?: boolean;
  isPrimary: () => boolean;
}
export function mountCloudApi(app: Hono, deps: CloudApiDeps, log: Logger): void {
  const run = createErrorBoundary(
    {
      "management_session.required": 401,
      "management_session.expired": 401,
      "person.suspended": 403,
      "authorization.not_permitted": 403,
      "cloud.wrong_address": 403,
      "cloud.unavailable": 503,
      "cloud.owner_recovery_not_available": 409,
      "cloud.owner_recovery_admin_required": 403,
      "cloud.tunnel_unavailable": 422,
      "cloud.tunnel_conflict": 409,
      "cloud.tunnel_plan_required": 403,
      "cloud.tunnel_refused": 403,
      "cloud.request_unavailable": 409,
      "cloud.state_invalid": 409,
      "cloud.binding_conflict": 409,
      "cloud.registration_conflict": 409,
      "cloud.menu_changed": 409,
      "cloud.busy": 409,
      "cloud.not_primary": 409,
      "cloud.not_configured": 409,
      "cloud.request_invalid": 400,
      "cloud.request_not_found": 400,
      "cloud.replacement_not_restored": 409,
      "cloud.replacement_state_invalid": 409,
      "cloud.replacement_refused": 409,
    },
    "cloud.failed",
  );
  const authorize = async (
    c: Context,
    passive = false,
    permission: "system.manage" | "node.manage" | "menu.manage" = "system.manage",
  ) => {
    const sessionId = requireManagementSession(c);
    const check = () =>
      withTransaction(deps.db, (tx) =>
        authorizeManager(tx, { managementSessionId: sessionId, permission }),
      );
    return passive ? withPassiveManagementRead(check) : check();
  };
  const closeOutside = (c: Context) => {
    deps.closeOutsideStreams?.();
    if (deps.closeOutsideListener)
      restartAfterResponse(outgoingOf(c), deps.closeOutsideListener, log);
  };
  const endOutsideSessions = async (c: Context) => {
    await withTransaction(deps.db, endOutsideManagementSessions);
    closeOutside(c);
  };
  const requireConfirmation = (c: Context) =>
    withTransaction(deps.db, (tx) => requireFreshManagementSignIn(tx, requireManagementSession(c)));
  const primary = () => {
    if (!deps.isPrimary()) throw new AppError("cloud.not_primary", {});
  };
  const importedMenus = async (state: string) => {
    const { skippedMenus, preparation } = (await readSettings(deps.db, VENUE_SETTINGS)).doc;
    return {
      skippedMenus: state === "complete" ? skippedMenus : undefined,
      endingMenus: preparation && (await menusLosingTheirAddress(deps.db, preparation)),
    };
  };
  const connection = () => {
    if (!deps.connection) throw new AppError("cloud.not_configured", {});
    return deps.connection;
  };
  app.use(
    "/management-api/cloud/*",
    bodyLimit({
      maxSize: 4096,
      onError: (c) => c.json({ error: { code: "cloud.request_invalid", params: {} } }, 400),
    }),
  );
  if (deps.signInCallback) mountCloudSignInCallback(app, deps.isPrimary);
  for (const action of ["start", "return"] as const)
    app.post(`/management-api/cloud/sign-in/${action}`, (c) =>
      run(c, log, async () => {
        c.header("Cache-Control", "no-store");
        const authorizeSignIn = async () => {
          await authorize(c);
          primary();
          await requireConfirmation(c);
        };
        const origin = c.req.header("origin");
        if (isRemoteStaffRequest(c) || origin !== deps.managementOrigin) {
          if (
            !isRemoteStaffRequest(c) &&
            origin !== undefined &&
            sentFromThisOrigin(c) &&
            deps.isPrimary() &&
            (await authorize(c, true).then(
              () => true,
              () => false,
            ))
          )
            throw new AppError("cloud.wrong_address", { address: deps.managementOrigin });
          return c.json({ error: { code: "authorization.not_permitted", params: {} } }, 403);
        }
        await authorizeSignIn();
        const data = await readRawJsonBody<Record<string, unknown>>(c);
        if (!data || typeof data !== "object" || Array.isArray(data) || !cloudSignInId(data.tab))
          throw new AppError("cloud.request_invalid", {});
        const binding = { tab: data.tab, session: requireManagementSession(c) };
        if (action === "start") {
          if (Object.keys(data).length !== 1) throw new AppError("cloud.request_invalid", {});
          return c.json(await connection().startSignIn(binding, authorizeSignIn));
        }
        await connection().returnSignIn(binding, readCloudSignInReturn(data), authorizeSignIn);
        return c.body(null, 204);
      }),
    );
  for (const action of ["read", "approve", "refuse"] as const)
    app.post(`/management-api/cloud/owner-recovery/${action}`, (c) =>
      run(c, log, async () => {
        c.header("Cache-Control", "no-store");
        if (
          isRemoteStaffRequest(c) ||
          c.req.header("origin") !== managementOriginFor(c, deps.managementOrigin)
        )
          return c.json({ error: { code: "authorization.not_permitted", params: {} } }, 403);
        // Cloud waits stay outside the venue transaction; each check reads current authority.
        const authorizeRecovery = async (touch = false) => {
          const actor = await withTransaction(deps.db, async (tx) => {
            const sessionId = requireManagementSession(c);
            const result = await authorizeManager(tx, {
              managementSessionId: sessionId,
              permission: "system.manage",
              touch,
            }).catch((error: unknown) => {
              if (error instanceof AppError && error.code === "authorization.not_permitted")
                throw new AppError("cloud.owner_recovery_admin_required", {});
              throw error;
            });
            if (!result.authority.admin)
              throw new AppError("cloud.owner_recovery_admin_required", {});
            await requireFreshManagementSignIn(tx, sessionId);
            return result.authorizedBy;
          });
          primary();
          return actor;
        };
        await authorizeRecovery(true);
        const body = await readRawJsonBody<unknown>(c);
        if (
          !body ||
          typeof body !== "object" ||
          Array.isArray(body) ||
          (action === "read"
            ? Object.keys(body).length !== 0
            : Object.keys(body).length !== 1 || !("request" in body))
        )
          throw new AppError("cloud.request_invalid", {});
        const client = connection();
        const result =
          action === "read"
            ? await client.ownerRecoveryRead(authorizeRecovery, c.req.raw.signal)
            : await client.ownerRecoveryDecide(
                action,
                (body as { request: unknown }).request,
                authorizeRecovery,
                c.req.raw.signal,
              );
        return c.json(result);
      }),
    );
  app.get("/management-api/cloud/customer-menu", (c) =>
    run(c, log, async () => {
      c.header("Cache-Control", "no-store");
      await authorize(c, true, "menu.manage");
      if (!deps.isPrimary() || !deps.connection) return c.json({ status: "unavailable" });
      const status = await deps.connection.customerMenuStatus();
      await authorize(c, true, "menu.manage");
      return c.json(deps.isPrimary() ? status : { status: "unavailable" });
    }),
  );
  app.get("/management-api/cloud/status", (c) =>
    run(c, log, async () => {
      await authorize(c, true);
      const status = (await deps.connection?.status()) ?? {
        state: "not_connected",
        code: "",
        configured: false,
      };
      if (
        status.outsideDashboardHostname &&
        status.outsideDashboardHostname !== (await deps.outsideHostname?.())
      )
        delete status.outsideDashboardHostname;
      let replacement = null;
      let replacementPending = false;
      let replacementError: string | null = null;
      try {
        replacement = (await deps.replacement?.status()) ?? null;
        replacementPending = (await deps.replacement?.hasProposal()) ?? false;
      } catch (error) {
        replacementError = error instanceof AppError ? error.code : "cloud.failed";
      }
      const replacementApproval = (await deps.replacement?.approval()) ?? null;
      const replacementEligible = (await deps.replacement?.eligible()) ?? false;
      const errorReportsEnabled = await deps.errorReports?.enabled();
      await authorize(c, true);
      return c.json({
        ...status,
        ...(await importedMenus(status.state)),
        ...(errorReportsEnabled === undefined
          ? {}
          : { errorReportsEnabled, ...errorReportExampleField() }),
        ...("sameTabSignIn" in status && isRemoteStaffRequest(c) ? { sameTabSignIn: false } : {}),
        replacement,
        replacementPending,
        replacementApproval,
        replacementError,
        replacementEligible,
        configured: status.configured ?? true,
        isPrimary: deps.isPrimary(),
        isRemote: isRemoteStaffRequest(c),
      });
    }),
  );
  // Display only: nothing on the box reads these values to switch a service on or off. Both answer
  // `null` when this Cloud does not offer the service.
  app.get("/management-api/cloud/billing", (c) =>
    run(c, log, async () => {
      await authorize(c, true);
      primary();
      const display = await connection().billing(c.req.raw.signal);
      await authorize(c, true);
      primary();
      if (!display) return c.json(null);
      const { asOf, calendarTimeZone, billing, prices, accountUrl } = display;
      return c.json({ asOf, calendarTimeZone, billing, prices, accountUrl });
    }),
  );
  app.get("/management-api/cloud/emergency", (c) =>
    run(c, log, async () => {
      await authorize(c, true);
      primary();
      const display = await connection().emergency(deps.managementOrigin, c.req.raw.signal);
      await authorize(c, true);
      primary();
      c.header("Cache-Control", "no-store");
      if (!display) return c.json(null);
      const { asOf, emergency, prices, stale } = display;
      return c.json({ asOf, emergency, prices, stale });
    }),
  );
  app.use("/management-api/cloud/emergency/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  const administrator = async (tx: Transaction, c: Context, touch = false) => {
    const actor = await authorizeManager(tx, {
      managementSessionId: requireManagementSession(c),
      permission: "system.manage",
      touch,
    });
    if (!actor.authority.admin)
      throw new AppError("authorization.not_permitted", { permission: "admin" });
    return actor.authorizedBy;
  };
  app.get("/management-api/cloud/outside-dashboard/people", (c) =>
    run(c, log, async () => {
      c.header("Cache-Control", "no-store");
      primary();
      const people = await withPassiveManagementRead(() =>
        withTransaction(deps.db, async (tx) => {
          const id = await administrator(tx, c);
          return readOutsideDashboardPeople(tx, id);
        }),
      );
      primary();
      return c.json(people);
    }),
  );
  app.get("/management-api/cloud/emergency/people", (c) =>
    run(c, log, async () => {
      primary();
      const people = await withPassiveManagementRead(() =>
        withTransaction(deps.db, async (tx) => {
          await authorizeManager(tx, {
            managementSessionId: requireManagementSession(c),
            permission: "node.manage",
          });
          return readEmergencyPeople(tx);
        }),
      );
      primary();
      return c.json(people);
    }),
  );
  for (const action of ["prepare", "check", "reissue"] as const)
    app.post(`/management-api/cloud/replacement/${action}`, (c) =>
      run(c, log, async () => {
        if (c.req.header("origin") !== managementOriginFor(c, deps.managementOrigin))
          return c.json({ error: { code: "authorization.not_permitted", params: {} } }, 403);
        await authorize(c);
        const body = await readRawJsonBody<unknown>(c);
        if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length)
          throw new AppError("cloud.request_invalid", {});
        primary();
        if (!deps.replacement) throw new AppError("cloud.not_configured", {});
        await requireConfirmation(c);
        const recheck = async () => {
          await authorize(c, true);
          primary();
        };
        const authorizeChange = async () => {
          await recheck();
          await requireConfirmation(c);
        };
        const replacement = await deps.replacement[action](authorizeChange);
        await recheck();
        const status = deps.connection
          ? await deps.connection.status()
          : { state: "not_connected", code: "" };
        const replacementApproval = (await deps.replacement.approval()) ?? null;
        return c.json({
          ...status,
          ...(await importedMenus(status.state)),
          replacement,
          replacementPending: true,
          replacementApproval,
          replacementError: null,
          replacementEligible: await deps.replacement.eligible(),
          configured: !!deps.connection,
          isPrimary: deps.isPrimary(),
        });
      }),
    );
  app.post("/management-api/cloud/error-reports", (c) =>
    run(c, log, async () => {
      if (c.req.header("origin") !== managementOriginFor(c, deps.managementOrigin))
        return c.json({ error: { code: "authorization.not_permitted", params: {} } }, 403);
      const { authorizedBy } = await authorize(c);
      primary();
      const body = await readRawJsonBody<{ enabled?: unknown } | null>(c);
      if (!body || Object.keys(body).length !== 1 || typeof body.enabled !== "boolean")
        throw new AppError("cloud.request_invalid", {});
      if (!deps.errorReports) throw new AppError("cloud.not_configured", {});
      return c.json({
        enabled: await deps.errorReports.setEnabled(body.enabled, false, authorizedBy),
      });
    }),
  );
  const readSwitch = async (c: Context) => {
    const body = await readRawJsonBody<unknown>(c);
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).length !== 1 ||
      !("enabled" in body) ||
      typeof body.enabled !== "boolean"
    )
      throw new AppError("cloud.request_invalid", {});
    return body.enabled;
  };
  app.post("/management-api/cloud/outside-dashboard", (c) =>
    run(c, log, async () => {
      if (c.req.header("origin") !== managementOriginFor(c, deps.managementOrigin))
        return c.json({ error: { code: "authorization.not_permitted", params: {} } }, 403);
      await withTransaction(deps.db, (tx) => administrator(tx, c, true));
      primary();
      const enabled = await readSwitch(c);
      const client = connection();
      const check = deps.checkOutsideDashboard;
      if (enabled && !check) throw new AppError("cloud.not_configured", {});
      if (!enabled) deps.closeOutsideStreams?.();
      const hostname = await client.setOutsideDashboard(enabled, () =>
        withTransaction(deps.db, async (tx) => {
          const id = await administrator(tx, c);
          if (enabled) {
            await requireFreshManagementSignIn(tx, requireManagementSession(c));
            if (!(await readOutsideDashboardPeople(tx, id)).hasAuthenticator)
              throw new AppError("authorization.not_permitted", { permission: "admin" });
          }
          primary();
          await endOutsideManagementSessions(tx);
        }),
      );
      if (!enabled) closeOutside(c);
      if (hostname && check) {
        try {
          await check(hostname);
        } catch (error) {
          await client.setOutsideDashboard(false, () => endOutsideSessions(c));
          throw error;
        }
      }
      return c.json({ outsideDashboardEnabled: enabled, isRemote: isRemoteStaffRequest(c) });
    }),
  );
  app.post("/management-api/cloud/remote-access", (c) =>
    run(c, log, async () => {
      if (c.req.header("origin") !== managementOriginFor(c, deps.managementOrigin))
        return c.json({ error: { code: "authorization.not_permitted", params: {} } }, 403);
      await authorize(c);
      primary();
      const enabled = await readSwitch(c);
      const client = connection();
      if (enabled) await requireConfirmation(c);
      else deps.closeOutsideStreams?.();
      const status = await client.setRemoteAccess(enabled, async () => {
        await authorize(c, true);
        primary();
        if (enabled) await requireConfirmation(c);
        else await endOutsideSessions(c);
      });
      return c.json({
        ...status,
        ...(await importedMenus(status.state)),
        configured: true,
        isPrimary: deps.isPrimary(),
        isRemote: isRemoteStaffRequest(c),
      });
    }),
  );
  for (const action of ["start", "check", "complete", "refresh", "revoke"] as const)
    app.post(`/management-api/cloud/${action}`, (c) =>
      run(c, log, async () => {
        if (c.req.header("origin") !== managementOriginFor(c, deps.managementOrigin))
          return c.json({ error: { code: "authorization.not_permitted", params: {} } }, 403);
        await authorize(c);
        const body = await readRawJsonBody<unknown>(c);
        if (!body || typeof body !== "object" || Array.isArray(body))
          throw new AppError("cloud.request_invalid", {});
        const data = body as Record<string, unknown>;
        const flags = action === "start" ? ["restart", "reconnect"] : [];
        if (flags.some((key) => Object.hasOwn(data, key) && typeof data[key] !== "boolean"))
          throw new AppError("cloud.request_invalid", {});
        const keys =
          action === "complete"
            ? ["requestId", "organisationId", "legalBusinessId"]
            : [...flags, ...(data.reconnect === true ? ["refusedRequestId"] : [])].filter((key) =>
                Object.hasOwn(data, key),
              );
        if (
          Object.keys(data).length !== keys.length ||
          keys
            .filter((key) => !flags.includes(key))
            .some(
              (key) =>
                typeof data[key] !== "string" ||
                !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
                  data[key] as string,
                ),
            )
        )
          throw new AppError("cloud.request_invalid", {});
        const client = connection();
        if (action !== "check" && action !== "revoke") primary();
        if (action === "start" || action === "complete" || action === "revoke")
          await requireConfirmation(c);
        if (action === "revoke") deps.closeOutsideStreams?.();
        const result =
          action === "refresh"
            ? await client.refresh(undefined, undefined, async () => {
                await authorize(c, true);
                primary();
              })
            : action === "revoke"
              ? await client.revoke(async () => {
                  await authorize(c, true);
                  await requireConfirmation(c);
                  await deps.replacement?.recordStop();
                  await endOutsideSessions(c);
                })
              : action === "start"
                ? await client.start(
                    data.restart === true,
                    data.reconnect === true
                      ? async () => {
                          await authorize(c, true);
                          primary();
                          await requireConfirmation(c);
                          await deps.replacement?.retire();
                        }
                      : undefined,
                    data.refusedRequestId as string | undefined,
                  )
                : action === "check"
                  ? await client.check()
                  : await client.complete(
                      data as unknown as CloudChoice,
                      async () => {
                        await authorize(c, true);
                        primary();
                        await requireConfirmation(c);
                      },
                      () =>
                        withTransaction(deps.db, async (tx) => {
                          const source = (await readVenueSettings(tx)).doc.preparation;
                          if (!source) throw new AppError("cloud.binding_conflict", {});
                          const { authorizedBy } = await authorizeManager(tx, {
                            managementSessionId: requireManagementSession(c),
                            permission: source.menus.some((m) => m.published)
                              ? "menu.manage"
                              : "system.manage",
                          });
                          return authorizedBy;
                        }),
                    );
        // Stop has already ended the caller's session. Return only the outcome.
        if (action === "revoke" && isRemoteStaffRequest(c))
          return c.json({
            configured: true,
            isPrimary: deps.isPrimary(),
            isRemote: true,
            state: result.state,
            code: "",
            installation: result.installation,
          });
        await authorize(c, true);
        return c.json({
          ...result,
          ...(await importedMenus(result.state)),
          configured: true,
          isPrimary: deps.isPrimary(),
          isRemote: isRemoteStaffRequest(c),
        });
      }),
    );
}
