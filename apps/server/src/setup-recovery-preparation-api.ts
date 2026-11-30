import type { Context, Hono } from "hono";
import { isSecure } from "./encrypted-connection.js";
import type { OperationBinding, OperationClient } from "@waitron/module";
import type { FirstSetupHold } from "@waitron/provisioning";
import { AppError, isUuid } from "@waitron/shared";
import { openingKeyFor } from "./backup-file-key.js";
import { readingDriveFile } from "./drive-backup-files.js";
import { asMasterKey, bucketRestoreSource } from "./setup-request-fields.js";
import type { Logger } from "./logger.js";
import type { BucketRestoreSource, SetupDeps } from "./setup-api-deps.js";
import { readFirstFiscalBody } from "./setup-first-fiscal-api.js";
import { parseRecoveryEntryContext, type RecoveryEntryContext } from "./recovery-entry.js";
import { requestFromBox } from "./request-from-box.js";
import { parseRecoveryOperationInput } from "./recovery-module-operation.js";
import { sentFromThisOrigin } from "./own-page.js";
import "./errors.js";

export interface RecoveryPreparationRequest {
  readonly binding: OperationBinding;
  readonly context: RecoveryEntryContext;
  readonly nodeRecoverySecret: string;
  readonly proposal: unknown;
}
export type RecoveryPreparationSource =
  | {
      kind: "archive";
      artifact: Uint8Array;
      recoveryKey: string;
      masterKey?: string;
      environment: "production" | "preproduction";
    }
  | ({ kind: "bucket" } & BucketRestoreSource)
  | { kind: "cloud"; pointId: string; masterKey: string }
  | { kind: "staged"; stagedId: string };
export type ArchivePreparationSource =
  | Extract<RecoveryPreparationSource, { kind: "archive" }>
  | {
      kind: "archive-file";
      artifactPath: string;
      recoveryKey: string;
      masterKey?: string;
      environment: "production" | "preproduction";
    };
export type StageRecovery = (
  eventId: string,
  source: ArchivePreparationSource,
) => Promise<{ stagedId: string }>;
export type DiscardStagedRecovery = (stagedId: string) => Promise<void>;
export type PrepareRecovery = (
  source: RecoveryPreparationSource,
  input: RecoveryPreparationRequest,
  hold: FirstSetupHold | undefined,
  client: OperationClient,
  signal?: AbortSignal,
) => Promise<unknown>;
function invalid(field: string): never {
  throw new AppError("setup.request_invalid", { field });
}
function exact(value: unknown, fields: readonly string[]): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) invalid("body");
  const object = value as Record<string, unknown>;
  if (
    Object.keys(object).length !== fields.length ||
    fields.some((field) => !Object.hasOwn(object, field))
  )
    invalid("body");
  return object;
}
function text(value: unknown, field: string, limit: number): string {
  if (typeof value !== "string" || !value.trim() || Buffer.byteLength(value) > limit)
    invalid(field);
  return value;
}
function environment(value: unknown): "production" | "preproduction" {
  if (value !== "production" && value !== "preproduction") invalid("environment");
  return value;
}
function preparation(value: unknown): RecoveryPreparationRequest {
  const input = exact(value, ["binding", "context", "nodeRecoverySecret", "proposal"]);
  const operation = parseRecoveryOperationInput({ binding: input.binding, input: null });
  if (operation === null || operation.binding.action !== "restore") invalid("recoveryOperation");
  const context = parseRecoveryEntryContext(input.context);
  if (context === null) invalid("recoveryContext");
  return {
    binding: operation.binding,
    context,
    nodeRecoverySecret: text(input.nodeRecoverySecret, "nodeRecoverySecret", 4096),
    proposal: input.proposal,
  };
}
async function readMultipart(c: Context, limit: number): Promise<FormData> {
  const reader = c.req.raw.body?.getReader();
  if (reader === undefined) invalid("body");
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      length += next.value.byteLength;
      if (length > limit) {
        await reader.cancel();
        invalid("artifact");
      }
      chunks.push(next.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  try {
    return await new Response(bytes, {
      headers: { "content-type": c.req.header("Content-Type")! },
    }).formData();
  } catch {
    return invalid("body");
  }
}

export function assertOwnerTransport(c: Context): void {
  if (!isSecure(c) || !sentFromThisOrigin(c)) throw new AppError("setup.owner_required", {});
}
export async function readUpload(
  c: Context,
  uploadLimit: number,
): Promise<{ payload: unknown; artifact: Uint8Array | undefined }> {
  const declared = Number(c.req.header("Content-Length"));
  if (Number.isFinite(declared) && declared > uploadLimit + 262144) invalid("artifact");
  const form = await readMultipart(c, uploadLimit + 262144);
  if (
    [...form.keys()].some((key) => !["request", "artifact"].includes(key)) ||
    form.getAll("request").length !== 1 ||
    form.getAll("artifact").length > 1
  )
    invalid("body");
  const raw = text(form.get("request"), "body", 131072);
  let payload: unknown;
  try {
    payload = JSON.parse(raw) as unknown;
  } catch {
    invalid("body");
  }
  const file = form.get("artifact");
  if (file === null) return { payload, artifact: undefined };
  if (!(file instanceof Blob) || file.size === 0 || file.size > uploadLimit) invalid("artifact");
  return { payload, artifact: new Uint8Array(await file.arrayBuffer()) };
}
function stagedId(value: unknown): string {
  if (typeof value !== "string" || !isUuid(value)) invalid("stagedId");
  return value;
}
function contentType(c: Context): string | undefined {
  return c.req.header("Content-Type")?.split(";")[0]?.trim().toLowerCase();
}

export function mountRecoveryPreparationApi(
  app: Hono,
  deps: SetupDeps,
  log: Logger,
  options: {
    uploadLimit: number;
    hold(request: Request): FirstSetupHold | undefined;
    busy(): boolean;
    setBusy(value: boolean): void;
    run(c: Context, log: Logger, execute: () => Promise<Response>): Promise<Response>;
  },
): void {
  app.post("/setup-api/recovery/stage", (c) =>
    options.run(c, log, async () => {
      c.header("Cache-Control", "no-store");
      assertOwnerTransport(c);
      if (
        deps.stageRecovery === undefined ||
        deps.firstSetup === undefined ||
        deps.receiveArchive === undefined
      )
        throw new AppError("setup.not_ready", {});
      if (options.busy()) throw new AppError("setup.already_provisioning", {});
      if (!["multipart/form-data", "application/json"].includes(contentType(c) ?? ""))
        invalid("body");
      options.setBusy(true);
      let upload;
      try {
        upload = await deps.receiveArchive(c.req.raw, {
          fields: ["request"],
          exactFields: true,
          drive: true,
        });
        const rawRequest = text(upload.fields.get("request"), "body", 131072);
        let payload: unknown;
        try {
          payload = JSON.parse(rawRequest);
        } catch {
          invalid("body");
        }
        const body = exact(payload, ["eventId", "source"]);
        const eventId = text(body.eventId, "eventId", 256);
        const raw = exact(body.source, ["kind", "masterKey", "environment"]);
        if (raw.kind !== "archive") invalid("body");
        const masterKey = asMasterKey(raw.masterKey, "masterKey");
        const checkedEnvironment = environment(raw.environment);
        const stageRecovery = deps.stageRecovery;
        const received = upload;
        const staged = await readingDriveFile(received.drivePath, async () =>
          stageRecovery(eventId, {
            kind: "archive-file",
            artifactPath: received.artifactPath,
            recoveryKey: await openingKeyFor(received, masterKey),
            masterKey,
            environment: checkedEnvironment,
          }),
        );
        return c.json(staged);
      } finally {
        try {
          await upload?.dispose();
        } finally {
          options.setBusy(false);
        }
      }
    }),
  );
  app.post("/setup-api/recovery/stage/discard", (c) =>
    options.run(c, log, async () => {
      c.header("Cache-Control", "no-store");
      assertOwnerTransport(c);
      if (deps.discardStagedRecovery === undefined) throw new AppError("setup.not_ready", {});
      if (contentType(c) !== "application/json") invalid("body");
      const body = exact(await readFirstFiscalBody(c, 2048), ["stagedId"]);
      await deps.discardStagedRecovery(stagedId(body.stagedId));
      return c.json({ discarded: true });
    }),
  );
  app.post("/setup-api/recovery/preparation", (c) =>
    options.run(c, log, async () => {
      c.header("Cache-Control", "no-store");
      assertOwnerTransport(c);
      if (deps.prepareRecovery === undefined || deps.firstSetup === undefined)
        throw new AppError("setup.not_ready", {});
      if (options.busy()) throw new AppError("setup.already_provisioning", {});
      const type = contentType(c);
      let payload: unknown;
      let artifact: Uint8Array | undefined;
      if (type === "multipart/form-data") {
        ({ payload, artifact } = await readUpload(c, options.uploadLimit));
        if (artifact === undefined) invalid("body");
      } else if (type === "application/json") {
        payload = await readFirstFiscalBody(c);
      } else invalid("body");
      const body = exact(payload, ["source", "preparation"]);
      const input = preparation(body.preparation);
      const rawSource = body.source as Record<string, unknown> | undefined;
      let source: RecoveryPreparationSource;
      if (rawSource?.kind === "archive") {
        const raw = exact(rawSource, ["kind", "masterKey", "environment"]);
        if (artifact === undefined) invalid("artifact");
        const masterKey = asMasterKey(raw.masterKey, "masterKey");
        const checkedEnvironment = environment(raw.environment);
        source = {
          kind: "archive",
          artifact,
          recoveryKey: await openingKeyFor({ artifact }, masterKey),
          masterKey,
          environment: checkedEnvironment,
        };
      } else if (rawSource?.kind === "staged") {
        const raw = exact(rawSource, ["kind", "stagedId"]);
        if (artifact !== undefined) invalid("artifact");
        source = { kind: "staged", stagedId: stagedId(raw.stagedId) };
      } else if (rawSource?.kind === "bucket") {
        const raw = exact(rawSource, ["kind", "bucket", "masterKey", "environment"]);
        if (artifact !== undefined) invalid("artifact");
        source = {
          kind: "bucket",
          ...bucketRestoreSource(raw),
          environment: environment(raw.environment),
        };
      } else {
        const raw = exact(rawSource, ["kind", "pointId", "masterKey"]);
        if (raw.kind !== "cloud" || typeof raw.pointId !== "string" || !isUuid(raw.pointId))
          invalid("pointId");
        if (artifact !== undefined) invalid("artifact");
        source = {
          kind: "cloud",
          pointId: raw.pointId,
          masterKey: asMasterKey(raw.masterKey, "masterKey"),
        };
      }
      const onBox = (deps.requestFromBox ?? requestFromBox)(c);
      return c.json(
        await deps.prepareRecovery(
          source,
          input,
          options.hold(c.req.raw),
          { onBox },
          c.req.raw.signal,
        ),
      );
    }),
  );
}
