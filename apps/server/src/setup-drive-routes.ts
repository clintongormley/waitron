import { createErrorBoundary, type Logger } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import type { Hono } from "hono";
import { openingKeyFor } from "./backup-file-key.js";
import {
  isJsonRequest,
  listHostDriveBackups,
  readingReceived,
  readDriveJson,
  SETUP_DRIVE_BODY_MAX,
  SETUP_DRIVE_LIST_BODY_MAX,
} from "./drive-backup-files.js";
import { readBucketConfig } from "@waitron/stream";
import { downloadStorageBackup, findStorageBackups } from "./restore-storage.js";
import type { SetupDeps } from "./setup-api-deps.js";
import { directError, runBucketRestore, runRestore } from "./setup-api-errors.js";
import { assertOwnerTransport, hasOwnerTransport } from "./setup-recovery-preparation-api.js";
import {
  asMasterKey,
  asObject,
  asString,
  invalidRequest,
  restoreBucket,
} from "./setup-request-fields.js";
import "./errors.js";

const runDriveList = createErrorBoundary(
  {
    "setup.not_ready": 503,
    "setup.owner_required": 403,
    "setup.connection_insecure": 403,
    "setup.request_invalid": 400,
    "box_host.unavailable": 409,
    "box_host.busy": 409,
    "box_host.failed": 502,
  },
  "setup.drive_list_failed",
);

export function mountSetupDriveRoutes(
  app: Hono,
  deps: SetupDeps,
  log: Logger,
  options: { busy(): boolean; setBusy(value: boolean): void },
): void {
  app.post("/setup-api/recovery/storage", (c) =>
    runBucketRestore(c, log, async () => {
      c.header("Cache-Control", "no-store");
      assertOwnerTransport(c);
      const request = c.req.raw;
      if (!isJsonRequest(request)) invalidRequest("body");
      const body = asObject(await readDriveJson(request, SETUP_DRIVE_BODY_MAX), "body");
      const bucket = await restoreBucket(body.bucket, deps);
      const listing = deps.liveRestoreOnly ? { listFiles: async () => [] } : undefined;
      return c.json(await findStorageBackups(bucket, request.signal, listing), 200);
    }),
  );

  app.post("/setup-api/recovery/storage/download", (c) =>
    runBucketRestore(c, log, async () => {
      assertOwnerTransport(c);
      const recovery = deps.storageRecovery;
      if (!recovery) throw new AppError("setup.not_ready", {});
      const request = c.req.raw;
      if (!isJsonRequest(request)) invalidRequest("body");
      const body = asObject(await readDriveJson(request, SETUP_DRIVE_BODY_MAX), "body");
      const bucket = readBucketConfig(body.bucket, invalidRequest);
      const choice = {
        prefix: body.prefix === "" ? "" : asString(body.prefix, "prefix"),
        key: asString(body.key, "key"),
      };
      if (options.busy()) throw new AppError("setup.already_provisioning", {});
      options.setBusy(true);
      const stop = new AbortController();
      const signal = AbortSignal.any([request.signal, stop.signal]);
      let finished: Promise<void>;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const send = (value: unknown) => {
            if (!signal.aborted) controller.enqueue(Buffer.from(JSON.stringify(value) + "\n"));
          };
          finished = runBucketRestore(c, log, async () => {
            const file = await downloadStorageBackup(
              bucket,
              choice,
              recovery.stagingDir,
              signal,
              (bytes, total) => send({ bytes, total }),
            );
            return c.json({ downloaded: await recovery.keepDownload(file) });
          })
            .then(async (answer) => send(await answer.json()))
            .finally(() => {
              options.setBusy(false);
              if (!stop.signal.aborted) controller.close();
            });
        },
        cancel() {
          stop.abort();
          return finished;
        },
      });
      return new Response(stream, {
        headers: { "Cache-Control": "no-store", "Content-Type": "application/x-ndjson" },
      });
    }),
  );

  app.post("/setup-api/recovery/drives", (c) =>
    runDriveList(c, log, async () => {
      c.header("Cache-Control", "no-store");
      assertOwnerTransport(c);
      const host = deps.drives;
      if (host === undefined) throw new AppError("setup.not_ready", {});
      if (!isJsonRequest(c.req.raw)) invalidRequest("body");
      const body = await readDriveJson(c.req.raw, SETUP_DRIVE_LIST_BODY_MAX);
      if (typeof body !== "object" || body === null || Array.isArray(body)) invalidRequest("body");
      if (Object.keys(body).length > 0) invalidRequest("body");
      return c.json(await listHostDriveBackups(host, { root: host.root, log }), 200);
    }),
  );

  app.post("/setup-api/restore/preview", async (c) => {
    const preview = deps.previewRestore;
    if (preview === undefined || deps.receiveArchive === undefined)
      return directError(c, log, "setup.not_ready", 503);
    if (options.busy()) return directError(c, log, "setup.already_provisioning", 409);
    options.setBusy(true);
    return runRestore(c, log, async () => {
      try {
        if (!isJsonRequest(c.req.raw)) invalidRequest("body");
        const read = (fields: ReadonlyMap<string, string>) =>
          asMasterKey(fields.get("masterKey"), "masterKey");
        const upload = await deps.receiveArchive!(c.req.raw, {
          fields: ["masterKey"],
          exactFields: true,
          drive: true,
          check: (fields) => void read(fields),
        });
        try {
          const masterKey = read(upload.fields);
          c.header("Cache-Control", "no-store");
          const answer = await readingReceived(upload, async () =>
            preview({
              kind: "archive-file",
              artifactPath: upload.artifactPath,
              recoveryKey: await openingKeyFor(upload, masterKey),
              masterKey,
              environment: "copy",
            }),
          );
          if (answer.liveLocation === undefined || hasOwnerTransport(c)) return c.json(answer, 200);
          const { writtenAt } = answer.liveLocation;
          return c.json({ ...answer, liveLocation: { writtenAt } }, 200);
        } finally {
          await upload.dispose();
        }
      } finally {
        options.setBusy(false);
      }
    });
  });
}
