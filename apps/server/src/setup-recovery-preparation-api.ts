import { isLiveCopyId } from "./cloud-restore-request.js";
import type { Context, Hono } from "hono";
import { isSecure } from "./encrypted-connection.js";
import type { OperationBinding, OperationClient } from "@waitron/module";
import type { FirstSetupHold } from "@waitron/provisioning";
import { AppError, isUuid } from "@waitron/shared";
import { openingKeyFor } from "./backup-file-key.js";
import { readingReceived } from "./drive-backup-files.js";
import { asMasterKey, bucketRestoreSource } from "./setup-request-fields.js";
import type { Logger } from "./logger.js";
import type { BucketRestoreSource, SetupDeps } from "./setup-api-deps.js";
import { readFirstFiscalBody } from "./setup-first-fiscal-api.js";
import { parseRecoveryEntryContext, type RecoveryEntryContext } from "./recovery-entry.js";
import { requestFromBox } from "./request-from-box.js";
import { parseRecoveryOperationInput } from "./recovery-module-operation.js";
import { sentFromThisOrigin } from "./own-page.js";
import type { RestoreTarget } from "./restore-gate.js";
import "./errors.js";

export interface RecoveryPreparationRequest {
  readonly binding: OperationBinding;
  readonly context: RecoveryEntryContext;
  readonly nodeRecoverySecret: string;
  readonly proposal: unknown;
}
export type RecoveryPreparationSource =
  | ({ kind: "bucket" } & BucketRestoreSource)
  | { kind: "cloud"; pointId: string; masterKey: string }
  | { kind: "staged"; stagedId: string };
export type ArchivePreparationSource = {
  kind: "archive-file";
  artifactPath: string;
  recoveryKey: string;
  masterKey?: string;
  environment: RestoreTarget;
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
type FileOrCloudSource = Extract<RecoveryPreparationSource, { kind: "staged" | "cloud" }>;
export type CheckRecoverySource = (
  source: FileOrCloudSource,
  signal?: AbortSignal,
) => Promise<void>;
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
export function hasOwnerTransport(c: Context): boolean {
  return isSecure(c) && sentFromThisOrigin(c);
}
export function assertOwnerTransport(c: Context): void {
  if (!isSecure(c)) throw new AppError("setup.connection_insecure", {});
  if (!sentFromThisOrigin(c)) throw new AppError("setup.owner_required", {});
}
function stagedId(value: unknown): string {
  if (typeof value !== "string" || !isUuid(value)) invalid("stagedId");
  return value;
}
function fileOrCloudSource(value: Record<string, unknown> | undefined): FileOrCloudSource {
  if (value?.kind === "staged") {
    const raw = exact(value, ["kind", "stagedId"]);
    return { kind: "staged", stagedId: stagedId(raw.stagedId) };
  }
  const raw = exact(value, ["kind", "pointId", "masterKey"]);
  if (
    raw.kind !== "cloud" ||
    typeof raw.pointId !== "string" ||
    (!isUuid(raw.pointId) && !isLiveCopyId(raw.pointId))
  )
    invalid("pointId");
  return {
    kind: "cloud",
    pointId: raw.pointId,
    masterKey: asMasterKey(raw.masterKey, "masterKey"),
  };
}
function contentType(c: Context): string | undefined {
  return c.req.header("Content-Type")?.split(";")[0]?.trim().toLowerCase();
}

export function mountRecoveryPreparationApi(
  app: Hono,
  deps: SetupDeps,
  log: Logger,
  options: {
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
      if (contentType(c) !== "application/json") invalid("body");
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
        const raw = exact(body.source, ["kind", "masterKey"]);
        if (raw.kind !== "archive") invalid("body");
        const masterKey = asMasterKey(raw.masterKey, "masterKey");
        const stageRecovery = deps.stageRecovery;
        const received = upload;
        const staged = await readingReceived(received, async () =>
          stageRecovery(eventId, {
            kind: "archive-file",
            artifactPath: received.artifactPath,
            recoveryKey: await openingKeyFor(received, masterKey),
            masterKey,
            environment: "copy",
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
      if (contentType(c) !== "application/json") invalid("body");
      const body = exact(await readFirstFiscalBody(c), ["source", "preparation"]);
      const input = preparation(body.preparation);
      const rawSource = body.source as Record<string, unknown> | undefined;
      let source: RecoveryPreparationSource;
      if (rawSource?.kind === "bucket") {
        const raw = exact(rawSource, ["kind", "bucket", "masterKey"]);
        source = { kind: "bucket", ...(await bucketRestoreSource(raw, deps)), environment: "copy" };
      } else {
        source = fileOrCloudSource(rawSource);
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
  app.post("/setup-api/recovery/source-check", (c) =>
    options.run(c, log, async () => {
      c.header("Cache-Control", "no-store");
      assertOwnerTransport(c);
      if (deps.checkRecoverySource === undefined || deps.firstSetup === undefined)
        throw new AppError("setup.not_ready", {});
      if (options.busy()) throw new AppError("setup.already_provisioning", {});
      if (contentType(c) !== "application/json") invalid("body");
      const body = exact(await readFirstFiscalBody(c), ["source"]);
      const source = fileOrCloudSource(body.source as Record<string, unknown> | undefined);
      await deps.checkRecoverySource(source, c.req.raw.signal);
      return c.json({ status: "clear" });
    }),
  );
}
