import { errorReportExampleField } from "./cloud-error-reports.js";
import { mountSetupCloudSignIn, setupCloudSignInStatus } from "./setup-cloud-sign-in.js";
import { firstFiscalOwner, mountSetupFirstFiscalApi } from "./setup-first-fiscal-api.js";
import { assertNoStartAgainDeletion, type FirstSetupHold } from "@waitron/provisioning";
import type { Context, Hono } from "hono";
import { AppError, isAppError } from "@waitron/shared";
import { createErrorBoundary } from "@waitron/server-kit";
import { mountSetupSpa } from "./setup-spa.js";
import type { Logger } from "./logger.js";
import {
  isUnfinishedAdopt,
  type ActiveSetupOperation,
  type SetupOperationStore,
} from "./setup-operation.js";
import { setupJoinConnectionAllowed } from "./setup-join-routes.js";
import { outgoingOf, restartAfterResponse } from "./restart-after-response.js";
import "./errors.js";
import type { SetupDeps } from "./setup-api-deps.js";
import { renderBoxPage } from "./guide-pages.js";
import { directError, FIRST_SETUP_STATUS } from "./setup-api-errors.js";
import { parseVenue, parseSetupAdmin } from "./setup-provision-input.js";
import { mountSetupOperationRoutes } from "./setup-operation-routes.js";
import {
  CERTIFICATE_INSPECTION_PATH,
  mountSetupCertificateInspection,
} from "./setup-certificate-inspection.js";
import { mountSetupUploadRoutes, SETUP_UPLOAD_PATH } from "./setup-upload-routes.js";

/**
 * Served when no built wizard is configured, so a browser pointed at an unprovisioned box gets a
 * clear "needs setup" page rather than a blank 404.
 */
export const SETUP_PLACEHOLDER_HTML = renderBoxPage(
  "en",
  "Waitron — setup needed",
  `<h1>This Waitron box needs setup</h1>
<p>No venue is bound to this box yet. Finish setup to start trading.</p>`,
  "",
  { documentTitle: "Waitron — setup needed" },
);

/** The placeholder's meaning changes the moment the box is provisioned (the setup routes stop being
 * mounted), so it must be revalidated, never pinned. */
const REVALIDATE_CACHE_CONTROL = "no-cache";

/**
 * Mount the UNAUTHENTICATED setup-mode routes — the whole surface the box exposes while no venue is
 * bound. `GET /setup-api/status`'s shape is a contract the wizard reads: `provisioned` is always
 * `false`, because a provisioned box never mounts these routes.
 *
 * Must be called after `/health` is registered: the root catch-all mounted last answers only paths
 * nothing else claimed.
 */
export function mountSetup(app: Hono, deps: SetupDeps, log: Logger): void {
  const holds = new WeakMap<Request, FirstSetupHold>();
  if (deps.firstFiscal !== undefined)
    mountSetupFirstFiscalApi(
      app,
      deps.firstFiscal,
      log,
      parseVenue,
      deps.devMode === true ? "preproduction" : "production",
      deps,
    );
  const cloudSignIn = deps.cloudSignIn;
  if (cloudSignIn && deps.environment === "preproduction") {
    mountSetupCloudSignIn(
      app,
      cloudSignIn,
      async () => {
        if (setupBusy() || (await deps.operations?.read()) != null)
          throw new AppError("setup.already_provisioning", {});
        await deps.firstSetup?.assertOtherAllowed();
      },
      (input, held) => parseSetupAdmin(input, held, true),
      log,
      deps.installationOrigin !== "usb",
      deps.boxName,
    );
  }
  if (deps.firstSetup !== undefined) {
    const firstSetup = deps.firstSetup;
    const boundary = createErrorBoundary(FIRST_SETUP_STATUS, "setup.provision_failed");
    app.use("/setup-api/*", async (c, next) => {
      if (c.req.method !== "POST" || c.req.path.startsWith("/setup-api/first-setup/"))
        return next();
      if (
        setupBusy() &&
        ["/setup-api/restore", "/setup-api/restore/preview", "/setup-api/recovery/stage"].includes(
          c.req.path,
        )
      )
        return directError(c, log, "setup.already_provisioning", 409);
      // These change nothing in the venue, so a slow answer holds no other setup request back.
      if (
        c.req.path === "/setup-api/join/start" ||
        c.req.path === "/setup-api/recovery/drives" ||
        c.req.path === "/setup-api/recovery/storage" ||
        c.req.path === SETUP_UPLOAD_PATH ||
        c.req.path === CERTIFICATE_INSPECTION_PATH
      )
        return boundary(c, log, async () => {
          if (
            c.req.path === CERTIFICATE_INSPECTION_PATH &&
            deps.firstFiscal &&
            c.req.header("X-Waitron-Setup-Owner") !== undefined
          ) {
            await assertNoStartAgainDeletion(deps.firstFiscal.roots.venueDir);
            const state = await deps.firstFiscal.owner.authorize(firstFiscalOwner(c));
            if (state.status !== "claimed") throw new AppError("setup.attempt_conflict", {});
          } else await firstSetup.assertOtherAllowed();
          await next();
          return c.res;
        });
      return boundary(c, log, () =>
        firstSetup.coordinator.run(async (hold) => {
          await firstSetup.assertOtherAllowed();
          holds.set(c.req.raw, hold);
          try {
            await next();
            return c.res;
          } finally {
            holds.delete(c.req.raw);
          }
        }),
      );
    });
  }
  mountSetupCertificateInspection(app, deps, log);
  mountSetupUploadRoutes(app, deps, log);
  const runOperation = async <T>(
    request: Request,
    kind: Parameters<SetupOperationStore["run"]>[0],
    hash: string,
    body: (operation: ActiveSetupOperation) => Promise<T>,
  ): Promise<T> => {
    await deps.writeClockSteps?.();
    return deps.operations!.run(kind, hash, body, holds.get(request));
  };
  const restartAfterReply = async (
    c: Context,
    requestRestart: () => void,
    handle: (mustRestart: () => void) => Promise<Response>,
  ): Promise<Response> => {
    let restart = false;
    try {
      return await handle(() => {
        restart = true;
      });
    } finally {
      if (restart) {
        const outgoing = outgoingOf(c);
        // Under `app.request` there is no Node response, so the timer lets the reply return first.
        setTimeout(() => restartAfterResponse(outgoing, requestRestart, log), 0);
      }
    }
  };
  // Once at mount, not per request: the box's mode is not otherwise visible in the request log.
  log("info", "setup.mode_active", { environment: deps.environment });

  app.get("/setup-api/status", async (c) => {
    let operation: Awaited<ReturnType<SetupOperationStore["read"]>> | undefined;
    let operationBlocked = false;
    try {
      operation = await deps.operations?.read();
    } catch (error) {
      if (!isAppError(error) || error.code !== "setup.operation_conflict") throw error;
      operationBlocked = true;
      log("error", "setup.operation_conflict", {});
    }
    const saved = deps.liveRestoreOnly
      ? await deps.savedBucket?.().catch(() => undefined)
      : undefined;
    if (saved) c.header("Cache-Control", "no-store");
    return c.json(
      {
        provisioned: false,
        ...(saved && {
          savedBucket: {
            endpoint: saved.endpoint,
            region: saved.region,
            prefix: saved.prefix,
            bucket: saved.bucket,
            accessKeyId: saved.accessKeyId,
          },
        }),
        ...(deps.liveRestoreOnly && { liveRestoreOnly: true }),
        environment: deps.environment,
        ...(deps.installationOrigin === undefined
          ? {}
          : { installationOrigin: deps.installationOrigin }),
        ...(deps.devMode === true ? { developmentMode: true } : {}),
        needs: ["venue"],
        ...errorReportExampleField(),
        ...(cloudSignIn &&
          deps.environment === "preproduction" &&
          (await setupCloudSignInStatus(
            c,
            cloudSignIn,
            log,
            deps.installationOrigin !== "usb",
            deps.boxName,
          ))),
        ...(operation &&
          isUnfinishedAdopt(operation) &&
          !setupBusy() &&
          setupJoinConnectionAllowed(c) && {
            interruptedAdopt: {
              contactUrl:
                typeof operation.data.contactUrl === "string"
                  ? operation.data.contactUrl
                  : undefined,
            },
          }),
        ...(operationBlocked ? { operationBlocked: true } : {}),
        ...(operation === undefined || operation === null
          ? {}
          : {
              operation: {
                id: operation.id,
                kind: operation.kind,
                phase: operation.phase,
                updatedAt: operation.updatedAt,
              },
            }),
      },
      200,
    );
  });

  const { setupBusy } = mountSetupOperationRoutes(
    app,
    deps,
    log,
    holds,
    runOperation,
    restartAfterReply,
    cloudSignIn,
  );

  app.all("/management-api/*", (c) => directError(c, log, "node.reset", 404, "debug"));
  app.all("/api/*", (c) => directError(c, log, "node.reset", 404, "debug"));

  if (deps.setupAppDir !== undefined) {
    mountSetupSpa(app, deps.setupAppDir, log, true);
  } else {
    app.get("*", (c) =>
      c.html(SETUP_PLACEHOLDER_HTML, 200, { "Cache-Control": REVALIDATE_CACHE_CONTROL }),
    );
  }
}
