import type { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { menuStatus, previewMenu } from "@waitron/menu";
import { eq } from "drizzle-orm";
import { BACKUP_SETTINGS } from "./backup-settings-document.js";
import type { CloudConnectionStatus } from "./cloud-client.js";
import { menus, readSettings, withTransaction, type Database } from "@waitron/db";
import { authorizeManager, requireFreshManagementSignIn } from "@waitron/identity";
import type { WaitronModule } from "@waitron/module";
import { AppError } from "@waitron/shared";
import { createErrorBoundary, readJsonBody, requireManagementSession } from "@waitron/server-kit";
import type { Logger } from "./logger.js";
import {
  buildConfigurationBundle,
  encodeConfigurationBundleAsync,
} from "./configuration-transfer.js";
import { MAX_CONFIGURATION_UPLOAD_BYTES } from "./setup-archive-upload.js";
import "./errors.js";

const STATUS: Record<string, ContentfulStatusCode> = {
  "settings.invalid": 500,
  "management_session.required": 401,
  "management_session.expired": 401,
  "person.suspended": 403,
  "authorization.not_permitted": 403,
  "management.request_invalid": 400,
  "configuration_export.menu_changed": 409,
  "configuration_export.source_invalid": 500,
  "configuration_export.too_large": 413,
};
const run = createErrorBoundary(STATUS, "configuration_export.failed");

// The builder reads only the box's own rows and declarations, so its `setup.request_invalid` is a
// fault in this box's data, not in the request; a pending day-start change is the one state refusal.
function sourceFault(error: unknown): never {
  if (
    error instanceof AppError &&
    error.code === "setup.request_invalid" &&
    error.params.field !== "businessDayStart"
  ) {
    throw new AppError("configuration_export.source_invalid", { field: error.params.field });
  }
  throw error;
}

export interface ConfigurationExportDeps {
  db: Database;
  prepare?: boolean;
  cloudOrigin?: string;
  readCloudStatus?: () => Promise<CloudConnectionStatus>;
  cfg: { nodeId: string };
  modules: readonly WaitronModule[];
  moduleVersions: Record<string, number>;
  now?: () => Date;
}

/** Authenticated configuration export. The allowlist engine has no route to transactional history. */
export function mountConfigurationExportApi(
  app: Hono,
  deps: ConfigurationExportDeps,
  log: Logger,
): void {
  let previousExport = Promise.resolve();
  app.post("/management-api/configuration-export", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const body = await readJsonBody<Record<string, unknown>>(c);
      const passphrase = body.passphrase;
      if (typeof passphrase !== "string" || passphrase.length < 12) {
        throw new AppError("management.request_invalid", { field: "passphrase" });
      }
      // The export has to see ONE state of the database across many tables: `withTransaction` opens
      // `begin immediate` (`packages/store/src/write-queue.ts`), so nothing commits underneath it.
      const bundle = await withTransaction(deps.db, async (tx) => {
        const authorization = await authorizeManager(tx, {
          managementSessionId: sessionId,
          permission: "system.manage",
        });
        await requireFreshManagementSignIn(tx, sessionId);
        const result = await buildConfigurationBundle(
          tx,
          { ...deps.cfg, sourceOperatorId: authorization.authorizedBy },
          deps.modules,
          (deps.now ?? (() => new Date()))(),
          deps.moduleVersions,
        ).catch(sourceFault);
        const cloud =
          deps.prepare && deps.cloudOrigin?.startsWith("https://")
            ? await deps.readCloudStatus?.()
            : undefined;
        if (
          cloud?.state === "complete" &&
          !cloud.demo &&
          cloud.environment === "test" &&
          cloud.installation?.state === "active" &&
          cloud.registration
        ) {
          const { venueId, installationId } = cloud.registration;
          const { archive } = (await readSettings(tx, BACKUP_SETTINGS)).doc;

          const rows = await tx
            .select({
              id: menus.id,
              name: menus.name,
              address: menus.onlineAddress,
              online: menus.onlineEnabled,
            })
            .from(menus)
            .where(eq(menus.active, true));
          const statuses = await menuStatus(
            tx,
            rows.map((row) => row.id),
          );
          const published = (id: string) => statuses.get(id)?.state === "current";
          for (const { id, name } of rows) {
            if (statuses.get(id)?.state !== "changed") continue;
            const preview = await previewMenu(tx, id);
            const price = preview.changes
              .filter((change) => change.kind === "price_changed")
              .find((change) => change.from !== change.to);
            throw new AppError("configuration_export.menu_changed", {
              menuId: id,
              menu: name,
              ...(price && {
                dish: price.variant ? [price.name, price.variant.name].join(" · ") : price.name,
                draft: price.to,
                live: price.from,
              }),
            });
          }
          result.preparation = {
            origin: deps.cloudOrigin!,
            venueId,
            installationId,
            remoteAccess: cloud.remoteAccessEnabled === true,
            cloudBackups: archive?.enabled === true && archive.cloud === true,
            menus: rows
              .filter((row) => row.address !== null || published(row.id))
              .map(({ id, address, online }) => ({
                id,
                address,
                online,
                published: published(id),
              })),
          };
        }
        return result;
      });
      const artifactReady = previousExport.then(() =>
        encodeConfigurationBundleAsync(bundle, passphrase),
      );
      previousExport = artifactReady.then(
        () => undefined,
        () => undefined,
      );
      const artifact = await artifactReady;
      if (artifact.length > MAX_CONFIGURATION_UPLOAD_BYTES)
        throw new AppError("configuration_export.too_large", {});
      c.header("content-type", "application/octet-stream");
      c.header("content-disposition", 'attachment; filename="waitron-configuration.enc"');
      c.header("cache-control", "no-store");
      return c.body(Uint8Array.from(artifact).buffer);
    }),
  );
}
