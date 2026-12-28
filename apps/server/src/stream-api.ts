import { randomUUID } from "node:crypto";
import type { Context, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  withVenueAndNodeTransaction,
  withTransaction,
  type Database,
  type NodeDatabase,
  type NodeTransaction,
} from "@waitron/db";
import { credentialRevision, type KeyRing } from "@waitron/credentials";
import { authorizeManager, requireFreshManagementSignIn } from "@waitron/identity";
import { readPairLink } from "@waitron/node-db";
import { AppError, isAppError } from "@waitron/shared";
import { createErrorBoundary, readJsonBody, requireManagementSession } from "@waitron/server-kit";
import {
  createS3ObjectStore,
  probeBucket,
  readBucketConfig,
  type BucketConfig,
  type ProbeResult,
} from "@waitron/stream";
import {
  archivePlace,
  readHeldArchiveSettings,
  refuseStreamOverlap,
  type ArchivePlace,
} from "./archive-settings.js";
import { readHeldKey } from "./backup-config.js";
import { keyFingerprint } from "./backup-supervisor.js";
import type { Logger } from "./logger.js";
import type { SealedStateRefresher } from "./sealed-state.js";
import type { Turns } from "./backup-turns.js";
import {
  STREAM_PURPOSE,
  readStreamSettingsIn,
  writeStreamSettings,
  deleteStreamSettings,
  type StreamHost,
  type HostStreamView,
} from "./stream-host.js";
import { UNREADABLE_CREDENTIAL } from "./credentials.js";
import "./errors.js";

export interface StreamApiDeps {
  db: Database;
  node: NodeDatabase;
  /** Test and Save are refused while this box has a pair link. */
  nodeId: string;
  ring: KeyRing;
  stream: Pick<StreamHost, "reload" | "status"> & Partial<Pick<StreamHost, "cloudAvailable">>;
  isPrimary: () => boolean;

  readRecoveryKey: () => Promise<string | undefined>;
  /** Re-locks this node's secrets row under the current recovery key. Never throws. */
  sealedState: Pick<SealedStateRefresher, "refresh">;
  /** Throws when the bucket gives no answer at all, a cancelled `signal` included. */
  probe: (bucket: BucketConfig, signal: AbortSignal) => Promise<ProbeResult>;
  /** Replaces {@link PROBE_LIMIT_MS}. Tests only. */
  probeLimitMs?: number;
  /**
   * Throws when the bucket gives no answer at all, or when `signal` ends before the check has its
   * answer.
   */
  prepareEncryption: (
    bucket: BucketConfig,
    signal: AbortSignal,
    mode: "test" | "save",
  ) => Promise<ProbeResult>;
  /** Shared with the backup routes, which also read and then write the key in `backup.env`. */
  turns: Turns;
}

/** What `GET /api/backup/stream` answers. Never the secret access key. */
export interface StreamSettingsView {
  cloudAvailable?: true;
  isPrimary: boolean;
  configured: boolean;
  bucket: {
    endpoint: string | null;
    region: string;
    bucket: string;
    prefix: string;
    accessKeyId: string;
  } | null;
  status: HostStreamView;
  /** True for a key under the length floor too, which has no fingerprint here. */
  recoveryKeySet: boolean;
  keyFingerprint: string | null;
  /** Changes on every stored change, a secret-only one included; null when nothing is stored. */
  revision: string | null;
}

const STATUS: Record<string, ContentfulStatusCode> = {
  "management_session.required": 401,
  "management_session.expired": 401,
  "person.suspended": 403,
  "authorization.not_permitted": 403,
  "backup.request_invalid": 400,
  "cloud.unavailable": 503,
  "backup.stream_config_unsafe": 400,
  "backup.recovery_key_too_short": 409,
  "backup.recovery_key_missing": 409,
  "backup.not_primary": 409,
  "backup.reload_in_progress": 409,
  "backup.stream_held_by_another_box": 409,
  "backup.spare_stream_active": 409,
  "backup.stream_test_failed": 422,
  "backup.stream_not_configured": 409,
  "backup.archive_namespace_overlap": 400,
  "backup.archive_settings_unreadable": 500,
  // The bucket gave no answer at all: not a refusal of the owner's settings, so not 422.
  "backup.stream_request_failed": 502,
};

// The dashboard's stream-settings test and save set no time limit (the default in
// `packages/dashboard-kit/src/request.ts` bounds GETs only), so nothing else ends a check whose
// answer stalls after its headers. The minute was not measured.
const PROBE_LIMIT_MS = 60_000;

// Only Test and Save delete as the daily prune does: the copy's start retries a refused check
// until it passes, so a bucket already in use would get no new backups, not only a failing prune.
export function settingsBucketProbe(
  bucket: BucketConfig,
  signal: AbortSignal,
): Promise<ProbeResult> {
  return probeBucket(createS3ObjectStore(bucket), randomUUID(), { batchDelete: true }, { signal });
}

export function mountStreamApi(app: Hono, deps: StreamApiDeps, log: Logger): void {
  const run = createErrorBoundary(STATUS, "backup.stream_failed");

  const authorize = async (c: Context): Promise<string> => {
    const sessionId = requireManagementSession(c);
    return withTransaction(deps.db, async (tx) => {
      const { authorizedBy } = await authorizeManager(tx, {
        managementSessionId: sessionId,
        permission: "system.manage",
      });
      return authorizedBy;
    });
  };
  const guardPrimary = (): void => {
    if (!deps.isPrimary()) throw new AppError("backup.not_primary", {});
  };
  const readBucketBody = async (c: Context): Promise<BucketConfig> => {
    const bucket = readBucketConfig(await readJsonBody<unknown>(c), (field) => {
      throw new AppError("backup.request_invalid", { field });
    });
    if (bucket.prefix === "-") throw new AppError("backup.request_invalid", { field: "prefix" });
    return bucket;
  };
  const bucketWait = (c: Context): AbortSignal =>
    AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(deps.probeLimitMs ?? PROBE_LIMIT_MS)]);
  const archivePlaces = async (): Promise<ArchivePlace[]> => {
    // An unreadable record refuses Save: read as none held, it would skip the overlap check.
    const read = await readHeldArchiveSettings(deps.db, deps.ring);
    if ("unreadable" in read) {
      throw new AppError("backup.archive_settings_unreadable", { reason: read.unreadable });
    }
    return (read.settings?.destinations ?? []).flatMap((d) =>
      d.kind === "s3" ? [archivePlace(d.bucket)] : [],
    );
  };

  const refuseArchiveOverlap = async (bucket: BucketConfig): Promise<void> => {
    for (const place of await archivePlaces()) {
      refuseStreamOverlap(place, { bucket });
    }
  };

  const refuseWhilePaired = async (node: NodeDatabase | NodeTransaction): Promise<void> => {
    if ((await readPairLink(node, deps.nodeId)) !== null) {
      throw new AppError("backup.spare_stream_active", {});
    }
  };

  // One transaction, so the revision is the one of the settings shown.
  const readStored = (): Promise<{
    bucket: BucketConfig | null;
    configured: boolean;
    revision: string | null;
  }> =>
    withTransaction(deps.db, async (tx) => {
      let bucket: BucketConfig | null;
      let configured: boolean;
      try {
        bucket = (await readStreamSettingsIn(tx, deps.ring))?.bucket ?? null;
        configured = bucket !== null;
      } catch (error) {
        if (!isAppError(error) || !UNREADABLE_CREDENTIAL.has(error.code)) throw error;
        bucket = null;
        configured = true;
      }
      const revision = await credentialRevision(tx, { purpose: STREAM_PURPOSE });
      return { bucket, configured, revision };
    });

  const view = async (): Promise<StreamSettingsView> => {
    const { bucket, configured, revision } = await readStored();
    const { held: recoveryKeySet, key } = await readHeldKey(deps.readRecoveryKey);
    const status: HostStreamView & { pruneBlockedSince?: string } = { ...deps.stream.status() };
    delete status.pruneBlockedSince;
    return {
      isPrimary: deps.isPrimary(),
      configured: configured || !!status.toCloud,
      ...(configured && !("toSpare" in status) && (await deps.stream.cloudAvailable?.())
        ? { cloudAvailable: true }
        : {}),
      bucket:
        bucket === null
          ? null
          : {
              endpoint: bucket.endpoint ?? null,
              region: bucket.region,
              bucket: bucket.bucket,
              prefix: bucket.prefix,
              accessKeyId: bucket.accessKeyId,
            },
      status,
      recoveryKeySet,
      keyFingerprint: key === undefined ? null : keyFingerprint(key),
      revision,
    };
  };

  // Every backup key comes from the master key, so Save writes none.
  const requireKey = async (): Promise<void> => {
    if ((await deps.readRecoveryKey()) === undefined) {
      throw new AppError("backup.recovery_key_missing", {});
    }
  };

  const checkLocation = async (c: Context, mode: "test" | "save"): Promise<BucketConfig> => {
    guardPrimary();
    if (mode === "save") await requireFreshManagementSignIn(deps.db, requireManagementSession(c));
    await refuseWhilePaired(deps.node);
    await requireKey();
    const bucket = await readBucketBody(c);
    await refuseArchiveOverlap(bucket);
    const signal = bucketWait(c);
    const result = await deps.probe(bucket, signal);
    if (!result.ok) throw new AppError("backup.stream_test_failed", { reason: result.reason });
    const encryption = await deps.prepareEncryption(bucket, signal, mode);
    if (!encryption.ok)
      throw new AppError("backup.stream_test_failed", { reason: encryption.reason });
    return bucket;
  };

  app.get("/api/backup/stream", (c) =>
    run(c, log, async () => {
      await authorize(c);
      return c.json(await view());
    }),
  );

  app.post("/api/backup/stream/test", (c) =>
    run(c, log, async () => {
      await authorize(c);
      await checkLocation(c, "test");
      return c.json({ ok: true });
    }),
  );

  // The sealed-state refresh is attempted before the settings are stored and the
  // copy reloaded. A failed refresh does not block Save; it surfaces as the sealed-state alert. The
  // reload runs after the credential has committed: inside the transaction, the write lock refuses
  // the host's own read of the settings.
  app.put("/api/backup/stream", (c) =>
    run(c, log, async () => {
      const personId = await authorize(c);
      const bucket = await checkLocation(c, "save");
      return deps.turns(async () => {
        guardPrimary();
        await refuseArchiveOverlap(bucket); // Again: archive settings may have changed meanwhile.
        await deps.sealedState.refresh();
        // Again, under node.db's lock: a join checks for these settings and writes its pair link
        // under the same lock (`mirror-bundle-api.ts`), so one of the two sees the other.
        await withVenueAndNodeTransaction(deps.db, deps.node, async (tx, nodeTx) => {
          await refuseWhilePaired(nodeTx);
          await writeStreamSettings(tx, deps.ring, bucket, personId);
        });
        await deps.stream.reload();
        return c.json(await view());
      });
    }),
  );

  // Not a settings change, so no fresh sign-in.
  app.post("/api/backup/stream/restart", (c) =>
    run(c, log, async () => {
      await authorize(c);
      guardPrimary();
      return deps.turns(async () => {
        guardPrimary();
        const revision = await withTransaction(deps.db, (tx) =>
          credentialRevision(tx, { purpose: STREAM_PURPOSE }),
        );
        const status = deps.stream.status();
        if (revision === null && !status.toCloud)
          throw new AppError("backup.stream_not_configured", {});
        if (
          status.state === "refused" &&
          (status.reason === "pointer_changed" || status.reason === "pointer_newer_term")
        ) {
          throw new AppError("backup.stream_held_by_another_box", {});
        }
        await deps.stream.reload();
        return c.json(await view());
      });
    }),
  );

  // What is already in the bucket stays there; the owner deletes it at the provider.
  app.delete("/api/backup/stream", (c) =>
    run(c, log, async () => {
      const personId = await authorize(c);
      guardPrimary();
      await requireFreshManagementSignIn(deps.db, requireManagementSession(c));
      return deps.turns(async () => {
        guardPrimary();
        const remove = () => withTransaction(deps.db, (tx) => deleteStreamSettings(tx, personId));
        if (c.req.query("destination") === "cloud") await deps.stream.reload(remove, "cloud");
        else {
          await remove();
          await deps.stream.reload();
        }
        return c.json(await view());
      });
    }),
  );
}
