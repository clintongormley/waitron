import { errnoOf } from "./errno.js";
import { isLiveCopyId } from "./cloud-restore-request.js";
import type { ArchiveUpload } from "./setup-archive-upload.js";
import {
  lockVenueDatabase,
  openVenueDatabase,
  readCurrentMasterKey,
  type Database,
  type NodeDatabase,
} from "@waitron/db";
import {
  configureModuleOperations,
  type ModuleClockSetRequest,
  type ModuleOperationHost,
  type ModuleRecoveryFacts,
  type OperationBinding,
  type OperationClient,
  type ProvisionedNode,
  type WaitronModule,
} from "@waitron/module";
import {
  createModuleOperationHost,
  createRecoveryPreparationHost,
  type FirstSetupCoordinator,
  type FirstSetupHold,
} from "@waitron/provisioning";
import { AppError, isAppError } from "@waitron/shared";
import { isDeepStrictEqual } from "node:util";
import { AsyncLocalStorage } from "node:async_hooks";
import { chmod, lstat, mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { readRecoveryCopyPreview } from "./recovery-backup-preview.js";
import {
  copyStagedCopy,
  openStagedCopy,
  readArtifactNode,
  validateArtifact,
  validateArtifactFile,
  validateDatabaseEntries,
  type ValidatedArtifact,
  type RestoreOperationRunner,
} from "./restore.js";
import type {
  RecoveryPreparationRequest,
  PrepareRecovery,
  StageRecovery,
  DiscardStagedRecovery,
  CheckRecoverySource,
} from "./setup-recovery-preparation-api.js";
import {
  prepareStreamRestore,
  previewCloudStream,
  recheckCloudStream,
  refuseIfArchiveSourceLive,
  type PrepareStreamDeps,
} from "./restore-stream.js";
import type { CloudDownload, createCloudRecoveryClient } from "./cloud-recovery.js";
import { stageStreamRestore, type ArchiveRequest } from "./restore-request.js";
import type { RestoreTarget } from "./restore-gate.js";
import { VENUE_FILE } from "@waitron/store";
import { STAGED_RECOVERY_DIR } from "./restore-staging-dirs.js";
import type { RecoveryBackupPreview } from "./recovery-backup-preview.js";
import { createRecoveryRestoreRunner } from "./recovery-module-operation.js";
import { withRecoveryKeyAuthority } from "./operation-authentication.js";
import type { SetupClockSetter } from "./setup-clock-set.js";
import { timeServiceReader } from "./clock-service-reading.js";
import { bootReader } from "./boot-reader.js";
import "./errors.js";

interface BaseOptions {
  stateDir: string;
  venueDir: string;
  coordinator: FirstSetupCoordinator;
  currentHold?(): FirstSetupHold | undefined;
  modules: readonly WaitronModule[];
  binding: OperationBinding;
  node: ProvisionedNode;
  secret: unknown;
  database(): Database;
  nodeDatabase(): NodeDatabase;
  selected: RecoveryBackupPreview;
  testClock?: ModuleOperationHost["testClock"];
  timeServiceSynchronised?: ModuleOperationHost["timeServiceSynchronised"];
  readBoot?: ModuleOperationHost["readBoot"];
  startClockConfirmation?: ModuleOperationHost["startClockConfirmation"];
  startClockChosenMinute?: ModuleOperationHost["startClockChosenMinute"];
  /** Recovery states already read from this same unchanging database, keyed by node and binding. */
  rememberedStates?(): Map<string, unknown> | undefined;
  /** Sets the box's clock for the restore page, where nobody signs in. */
  setBoxClock?: SetupClockSetter;
}
type Isolation = Pick<
  ModuleRecoveryFacts,
  "oldMachineOffline" | "oldMachineAbsent" | "noParallelRecovery"
>;
type Options = BaseOptions &
  (
    | {
        readRecoveryFacts(binding: OperationBinding, db: Database): Promise<ModuleRecoveryFacts>;
        readIsolation?: never;
      }
    | {
        readRecoveryFacts?: never;
        readIsolation(binding: OperationBinding, db: Database): Promise<Isolation>;
      }
  );
export function createSelectedRecoveryPreparation(options: Options): {
  readonly modules: readonly WaitronModule[];
  prepare(proposal: unknown, client: OperationClient): Promise<unknown>;
  runner(input: unknown, options?: { refresh: true }): RestoreOperationRunner;
} {
  const binding = Object.freeze({ ...options.binding });
  const node = Object.freeze({ ...options.node });
  const selected = structuredClone(options.selected);
  const secret = options.secret;
  const databases = new AsyncLocalStorage<{ db: Database; nodeDb: NodeDatabase }>();
  const database = () => databases.getStore()?.db ?? options.database();
  const nodeDatabase = () => databases.getStore()?.nodeDb ?? options.nodeDatabase();
  const survivingHistory: unknown[] = [];
  const refuse = (): never => {
    throw new AppError("module.operation_invalid", { module: binding.module });
  };
  const captureSurvivingHistory = async () => {
    try {
      if (!(await lstat(join(options.venueDir, VENUE_FILE))).isFile()) return refuse();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    const reader = options.modules.find((module) => module.name === binding.module)?.operations
      ?.readRecoveryHistory;
    if (reader === undefined) return refuse();
    try {
      const target = await openVenueDatabase(options.venueDir);
      try {
        for (const evidence of await reader(target.venue))
          if (!survivingHistory.some((known) => isDeepStrictEqual(known, evidence)))
            survivingHistory.push(structuredClone(evidence));
      } finally {
        await target.close();
      }
    } catch (error) {
      if (isAppError(error)) throw error;
      return refuse();
    }
  };
  const checkSelection = () => {
    if (
      !selected.nodeRecoveryKeyName?.trim() ||
      selected.fiscalSelection?.module !== binding.module ||
      binding.sourceId !== (selected.activationSourceId ?? selected.sourceId) ||
      binding.targetNodeId !== node.nodeId ||
      node.nodeId !== selected.nodeId ||
      !["restore"].includes(binding.action)
    )
      refuse();
  };
  const authorize = async (held: OperationBinding) => {
    checkSelection();
    if (!isDeepStrictEqual(held, binding)) refuse();
    const db = database();
    if (((await readCurrentMasterKey(db))?.name ?? null) !== selected.nodeRecoveryKeyName) refuse();
    await withRecoveryKeyAuthority(
      { db, node: nodeDatabase(), nodeId: node.nodeId },
      binding,
      secret,
      async () => {},
    );
  };
  const scoped = createRecoveryPreparationHost({
    stateDir: options.stateDir,
    venueDir: options.venueDir,
    coordinator: options.coordinator,
    currentHold: options.currentHold,
    authorize,
    withVenueExclusion: async (run) => {
      const lock = await lockVenueDatabase(options.venueDir);
      try {
        return await run();
      } finally {
        lock.release();
      }
    },
    readRecoveryFacts: async (held, check) => {
      checkSelection();
      const current = await (async () => {
        const db = database();
        if (options.readRecoveryFacts !== undefined) return options.readRecoveryFacts(held, db);
        const reader = options.modules.find((module) => module.name === binding.module)?.operations
          ?.readRecoveryState;
        if (reader === undefined) return refuse();
        const remembered = options.rememberedStates?.();
        const memoKey = JSON.stringify([node, held]);
        let stored = remembered?.get(memoKey) as Awaited<ReturnType<typeof reader>> | undefined;
        if (stored === undefined) {
          stored = await reader(db, node, held);
          remembered?.set(memoKey, stored);
        }
        stored = structuredClone(stored);
        const isolation = await options.readIsolation(held, db);
        return {
          ...stored,
          oldMachineAbsent: isolation.oldMachineAbsent,
          oldMachineOffline: isolation.oldMachineOffline,
          noParallelRecovery: isolation.noParallelRecovery,
          oldMachineRelinquished: false,
          contextKey: JSON.stringify([
            binding,
            stored.country,
            stored.taxId,
            stored.environment,
            stored.bases,
          ]),
        };
      })();
      check();
      if (
        current.country !== selected.fiscalSelection!.country ||
        current.taxId !== selected.taxpayer.taxId ||
        current.environment !== selected.environment
      )
        return refuse();
      if (
        current.oldMachineOffline === true &&
        current.oldMachineAbsent === false &&
        current.noParallelRecovery === true
      )
        await captureSurvivingHistory();
      return {
        ...current,
        history: [
          ...current.history,
          ...survivingHistory,
          ...Object.values(selected.moduleEvidence?.[binding.module] ?? {}),
        ],
        contextKey: JSON.stringify([
          binding,
          selected.sourceId,
          selected.createdAt,
          selected.nodeRecoveryKeyName,
          selected.fiscalSelection,
          current.contextKey,
        ]),
      };
    },
  });
  const setBoxClock = options.setBoxClock;
  const created = createModuleOperationHost(
    {},
    {
      ...scoped,
      testClock: options.testClock,
      timeServiceSynchronised: options.timeServiceSynchronised ?? timeServiceReader(),
      readBoot: options.readBoot ?? bootReader().readBoot,
      ...(setBoxClock === undefined
        ? {}
        : {
            setBoxClock: (held: OperationBinding, request: ModuleClockSetRequest) =>
              setBoxClock(request, async () => {
                await authorize(held);
                return null;
              }),
          }),
    },
  );
  const { startClockConfirmation, startClockChosenMinute } = options;
  const host =
    startClockConfirmation === undefined && startClockChosenMinute === undefined
      ? created
      : Object.freeze({ ...created, startClockConfirmation, startClockChosenMinute });
  const modules = configureModuleOperations(options.modules, host);
  const contribution = modules.find((module) => module.name === binding.module)?.operations;
  return {
    modules,
    async prepare(proposal, client) {
      checkSelection();
      if (contribution?.recovery === undefined) return refuse();
      return withRecoveryKeyAuthority(
        { db: database(), node: nodeDatabase(), nodeId: node.nodeId },
        binding,
        secret,
        (authority) => contribution.recovery!({ binding, authority }, proposal, client),
      );
    },
    runner(input, entry) {
      checkSelection();
      const runner = createRecoveryRestoreRunner(modules, { binding, input }, secret);
      let refreshed = false;
      const scoped: RestoreOperationRunner = (context, run) =>
        databases.run({ db: context.db, nodeDb: context.nodeDb }, async () => {
          if (entry?.refresh === true && !refreshed) {
            if (contribution?.resumeRecovery === undefined) return refuse();
            await withRecoveryKeyAuthority(
              { db: context.db, node: context.nodeDb, nodeId: node.nodeId },
              binding,
              secret,
              (authority) => contribution.resumeRecovery!({ binding, authority }),
            );
          }
          const result = await runner(context, run);
          refreshed = true;
          return result;
        });
      scoped.checkBeforePlacement = async (context) => {
        if (context.sourceId !== binding.sourceId) return refuse();
        refreshed = false;
        await scoped(context, async () => ({ seriesId: "", reports: [] }));
      };
      return scoped;
    },
  };
}

export function createInteractiveRecoveryPreparation(options: {
  stateDir: string;
  venueDir: string;
  migrationsRoot: string | null;
  modules: readonly WaitronModule[];
  coordinator: FirstSetupCoordinator;
  testClock?: ModuleOperationHost["testClock"];
  setBoxClock?: SetupClockSetter;
  timeServiceSynchronised?: ModuleOperationHost["timeServiceSynchronised"];
  readBoot?: ModuleOperationHost["readBoot"];
}) {
  const requests = new AsyncLocalStorage<{
    db: Database;
    nodeDb: NodeDatabase;
    hold: FirstSetupHold;
    rememberedStates?: Map<string, unknown>;
  }>();
  const sessions = new Map<
    string,
    {
      fingerprint: string;
      service: ReturnType<typeof createSelectedRecoveryPreparation>;
    }
  >();
  return {
    async prepare(
      copy: ValidatedArtifact,
      sourceId: string,
      supplied: RecoveryPreparationRequest,
      hold: FirstSetupHold | undefined,
      client: OperationClient,
      /** For a copy migrated once and never written again: its preview, and its states as read. */
      staged?: { preview: RecoveryBackupPreview; rememberedStates: Map<string, unknown> },
    ): Promise<unknown> {
      const input = structuredClone(supplied);
      const refuse = (): never => {
        throw new AppError("module.operation_invalid", { module: input.binding.module });
      };
      if (input.context.selectedSourceId !== sourceId)
        throw new AppError("restore.copy_changed", {});
      if (input.binding.sourceId !== copy.sourceId) return refuse();
      const run = async (currentHold: FirstSetupHold) => {
        const preview = staged?.preview ?? (await readRecoveryCopyPreview(copy, sourceId, options));
        const selected = { ...preview, activationSourceId: copy.sourceId };
        const node = await readArtifactNode(copy);
        if (
          input.binding.targetNodeId !== node.nodeId ||
          selected.fiscalSelection?.module !== input.binding.module
        )
          return refuse();
        const store = await openStagedCopy(dirname(copy.databasePath));
        try {
          await withRecoveryKeyAuthority(
            { db: store.venue, node: store.node, nodeId: node.nodeId },
            input.binding,
            input.nodeRecoverySecret,
            async () => {},
          );
          const key = JSON.stringify([input.binding.module, input.binding.eventId]);
          const fingerprint = createHash("sha256")
            .update(
              JSON.stringify([input.binding, input.context, selected, input.nodeRecoverySecret]),
            )
            .digest("hex");
          let cached = sessions.get(key);
          if (cached?.fingerprint !== fingerprint) {
            sessions.delete(key);
            cached = undefined;
          }
          if (!input.context.oldBoxGone || !input.context.soleRecovery) {
            sessions.delete(key);
            return refuse();
          }
          if (cached === undefined) {
            const active = () => {
              const scope = requests.getStore();
              if (scope === undefined) return refuse();
              return scope;
            };
            cached = {
              fingerprint,
              service: createSelectedRecoveryPreparation({
                ...options,
                selected,
                node,
                binding: input.binding,
                secret: input.nodeRecoverySecret,
                database: () => active().db,
                nodeDatabase: () => active().nodeDb,
                currentHold: () => active().hold,
                rememberedStates: () => requests.getStore()?.rememberedStates,
                readIsolation: async () => ({
                  oldMachineAbsent: false,
                  oldMachineOffline: true,
                  noParallelRecovery: true,
                }),
              }),
            };
          }
          const result = await requests.run(
            {
              db: store.venue,
              nodeDb: store.node,
              hold: currentHold,
              rememberedStates: staged?.rememberedStates,
            },
            () => cached!.service.prepare(input.proposal, client),
          );
          if (!sessions.has(key) && sessions.size === 16)
            sessions.delete(sessions.keys().next().value!);
          sessions.set(key, cached);
          return result;
        } finally {
          await store.close();
        }
      };
      return hold === undefined
        ? options.coordinator.run(run)
        : options.coordinator.held(hold, () => run(hold));
    },
  };
}

export const STAGED_RECOVERY_UNUSED_MS = 60 * 60_000;
export async function clearStagedRecoveries(stagingDir: string): Promise<void> {
  await rm(join(stagingDir, STAGED_RECOVERY_DIR), { recursive: true, force: true });
}

interface RecoverySlot {
  readonly id: string;
  cloud?: CloudDownload;
  encrypted?: { id: string; file: ArchiveUpload };
  usedAt: number;
  users: number;
  retired: boolean;
}

type LiveInput = Parameters<
  Parameters<ReturnType<typeof createCloudRecoveryClient>["readLive"]>[1]
>[0];
type LiveStage = Pick<
  ArchiveRequest<RestoreTarget>,
  "recoveryOperation" | "nodeRecoverySecret" | "recoveryContext"
> & { pointId: string; masterKey: string; oldBoxGone: boolean };
interface StagedCopy extends RecoverySlot {
  stream?: Awaited<ReturnType<typeof previewCloudStream>>;
  readonly eventId: string;
  /** Left exactly as validated. Its decrypted secret entries stay in memory for as long as the
   * copy is kept. */
  readonly copy: ValidatedArtifact & { readonly sourceId: string };
  /** A copy of `copy` inside its folder, migrated once when staged; requests only read it. */
  readonly working: string;
  readonly preview: RecoveryBackupPreview;
  readonly rememberedStates: Map<string, unknown>;
}

export function createSetupRecoveryPreparation(
  options: Parameters<typeof createInteractiveRecoveryPreparation>[0] & {
    stagingDir: string;
    cloudRecovery?: Pick<ReturnType<typeof createCloudRecoveryClient>, "preview"> &
      Partial<Pick<ReturnType<typeof createCloudRecoveryClient>, "useDownloadSlot" | "readLive">>;
    bucket: Omit<
      PrepareStreamDeps,
      "bucket" | "masterKey" | "stateDir" | "migrationsRoot" | "oldBoxGone"
    >;
  },
): PrepareRecovery & {
  stagingDir: string;
  keepDownload(file: ArchiveUpload): Promise<string>;
  takeDownload(id: string): Promise<ArchiveUpload>;
  stageLive(input: LiveStage, signal?: AbortSignal): Promise<void>;
  previewLive(id: string, key: string, signal?: AbortSignal): Promise<RecoveryBackupPreview>;
  stage: StageRecovery;
  discard: DiscardStagedRecovery;
  checkSource: CheckRecoverySource;
  clearStaged(): Promise<void>;
} {
  const interactive = createInteractiveRecoveryPreparation(options);
  const stagedDir = join(options.stagingDir, STAGED_RECOVERY_DIR);
  type Slot = RecoverySlot | StagedCopy;
  let staged: Slot | undefined;
  // Ids a later stage replaced in this process, the last 64 of them, so their page stops rather
  // than staging again; any other id the box does not hold is answered as missing.
  const replaced = new Set<string>();
  let expiry: NodeJS.Timeout | undefined;
  const release = async (entry: Slot) => {
    entry.retired = true;
    if (entry.users !== 0) return;
    try {
      if ("copy" in entry) await entry.copy.discard();
    } finally {
      if (entry.cloud) await rm(entry.cloud.scratch, { recursive: true, force: true });
      await entry.encrypted?.file.dispose();
    }
  };
  const drop = async (entry: Slot) => {
    if (staged !== entry) return;
    staged = undefined;
    clearTimeout(expiry);
    await release(entry);
  };
  const touch = (entry: Slot) => {
    entry.usedAt = Date.now();
    clearTimeout(expiry);
    // Boot clears whatever a failed delete leaves behind.
    const delay = Math.min(
      STAGED_RECOVERY_UNUSED_MS + 1,
      (entry.cloud?.until ?? Infinity) - entry.usedAt,
    );
    expiry = setTimeout(() => drop(entry).catch(() => {}), delay);
    expiry.unref();
  };
  // Read at each use as well as by the timer, so a clock moved past the hour is refused at once.
  const live = async () => {
    const entry = staged;
    if (
      entry !== undefined &&
      (Date.now() - entry.usedAt > STAGED_RECOVERY_UNUSED_MS ||
        (entry.cloud && entry.cloud.until <= Date.now()))
    )
      await drop(entry);
    return staged;
  };
  const replace = async (entry: Slot) => {
    const previous = staged;
    staged = entry;
    touch(entry);
    if (previous !== undefined) {
      if (replaced.size === 64) replaced.delete(replaced.values().next().value!);
      replaced.add(previous.id);
      await release(previous);
    }
  };
  options.cloudRecovery?.useDownloadSlot?.({
    current: () => staged?.cloud,
    take() {
      if (!staged?.cloud) return;
      const file = staged.cloud;
      staged = undefined;
      clearTimeout(expiry);
      return file;
    },
    async keep(cloud) {
      cloud.until = Math.min(cloud.until, Date.now() + STAGED_RECOVERY_UNUSED_MS);
      // The new slot already owns the file when releasing the previous copy fails.
      await replace({
        id: randomUUID(),
        cloud,
        usedAt: Date.now(),
        users: 0,
        retired: false,
      }).catch(() => {});
    },
  });
  const keepDownload = async (file: ArchiveUpload) => {
    const id = randomUUID();
    await replace({ id, encrypted: { id, file }, usedAt: Date.now(), users: 0, retired: false });
    return id;
  };
  const finishUse = async (entry: Slot) => {
    entry.users -= 1;
    if (entry.retired) await release(entry);
    else touch(entry);
  };
  const takeDownload = async (id: string) => {
    const entry = await live();
    if (entry?.encrypted?.id !== id) throw new AppError("restore.copy_changed", {});
    entry.users++;
    touch(entry);
    return { ...entry.encrypted.file, dispose: () => finishUse(entry) };
  };
  const refuseStaged = (): never => {
    throw new AppError("setup.request_invalid", { field: "stagedId" });
  };
  const missingStaged = (): never => {
    throw new AppError("restore.staged_copy_missing", {});
  };
  const useStaged = async <T>(
    stagedId: string,
    eventId: string | undefined,
    use: (entry: StagedCopy) => Promise<T>,
  ): Promise<T> => {
    const entry = await live();
    if (replaced.has(stagedId)) return refuseStaged();
    if (entry?.id !== stagedId || !("copy" in entry)) return missingStaged();
    if (eventId !== undefined && entry.eventId !== eventId) return refuseStaged();
    entry.users += 1;
    touch(entry);
    try {
      return await use(entry);
    } finally {
      await finishUse(entry);
    }
  };
  const fromArchive = async <T>(
    input: ArchiveRequest<RestoreTarget>,
    use: (copy: ValidatedArtifact) => Promise<T>,
  ): Promise<T> => {
    const copy =
      input.kind === "archive-file"
        ? await validateArtifactFile({ ...options, ...input })
        : await validateArtifact({ ...options, ...input });
    try {
      return await use(copy);
    } finally {
      await copy.discard();
    }
  };
  const fromCloud = <T>(
    source: { pointId: string; masterKey: string },
    signal: AbortSignal | undefined,
    use: (copy: ValidatedArtifact) => Promise<T>,
  ): Promise<T> => {
    if (options.cloudRecovery === undefined) throw new AppError("setup.not_ready", {});
    return options.cloudRecovery.preview(
      (input) => fromArchive({ ...input, masterKey: source.masterKey }, use),
      source.pointId,
      signal,
    );
  };
  const { bucket, ...roots } = options;
  const withLive = async <T>(
    pointId: string,
    masterKey: string,
    signal: AbortSignal | undefined,
    review: boolean | "stage",
    use: (entry: StagedCopy, input: LiveInput) => Promise<T>,
  ) => {
    if (!options.cloudRecovery?.readLive) throw new AppError("setup.not_ready", {});
    const read = async (input: LiveInput) => {
      const deps = { ...roots, ...bucket, ...input, masterKey, oldBoxGone: false, signal };
      const held = await live();
      if (
        held?.cloud &&
        "copy" in held &&
        held.cloud.requestId === input.requestId &&
        held.cloud.point.id === pointId
      ) {
        return useStaged(held.id, undefined, async (entry) => {
          if ((await recheckCloudStream(deps)) !== entry.preview.sourceId)
            throw new AppError("restore.copy_changed", {});
          return use(entry, input);
        });
      }
      if (held) await drop(held);
      if (review !== true) throw new AppError("restore.copy_changed", {});
      let prepared;
      try {
        prepared = await previewCloudStream(deps);
        const copy = await validateDatabaseEntries(prepared.entries, prepared.databasePath, deps);
        const entry = await workingCopy(copy, randomUUID(), prepared);
        if (input.until <= Date.now()) throw new AppError("restore.copy_changed", {});
        entry.cloud = {
          scratch: dirname(copy.databasePath),
          point: { id: pointId },
          requestId: input.requestId,
          until: input.until,
        };
        await replace(entry);
        return await use(entry, input);
      } catch (error) {
        await prepared?.discard();
        if (["ENOSPC", "EDQUOT"].includes(errnoOf(error) ?? ""))
          throw new AppError("restore.stream_disk_full", {});
        throw error;
      }
    };
    return options.cloudRecovery.readLive(pointId, read, review === "stage" ? "stage" : undefined);
  };
  const stageLive = async (request: LiveStage, signal?: AbortSignal) => {
    if (!request.oldBoxGone) unchecked();
    await withLive(request.pointId, request.masterKey, signal, "stage", async (entry, input) => {
      const stream = entry.stream;
      if (!stream) throw new AppError("restore.copy_changed", {});
      try {
        await stageStreamRestore({
          ...roots,
          ...bucket,
          ...input,
          ...request,
          signal,
          selectedSourceId: request.recoveryContext?.selectedSourceId,
          venueConfirmed: stream.venue.taxId,
          reviewed: { stream, requestId: input.requestId, sourceId: entry.copy.sourceId },
        });
      } catch (error) {
        if (
          (isAppError(error) && error.code === "restore.copy_changed") ||
          !(await lstat(stream.databasePath).then(
            (file) => file.isFile(),
            () => false,
          ))
        )
          await drop(entry);
        throw error;
      }
      await drop(entry);
    });
  };
  const previewLive = (id: string, key: string, signal?: AbortSignal) =>
    withLive(id, key, signal, true, async (entry) => entry.preview);
  const unchecked = () => {
    throw new AppError("restore.stream_source_unchecked", { reason: "bucket" });
  };
  const prepare: PrepareRecovery = async (source, request, hold, client, signal) => {
    const use = (entry: StagedCopy) =>
      interactive.prepare(
        { ...entry.copy, databasePath: entry.working, discard: async () => {} },
        entry.preview.sourceId,
        request,
        hold,
        client,
        entry,
      );
    if (source.kind === "staged") return useStaged(source.stagedId, request.binding.eventId, use);
    if (source.kind === "cloud") {
      if (isLiveCopyId(source.pointId)) {
        if (!request.context.oldBoxGone) unchecked();
        return withLive(source.pointId, source.masterKey, signal, false, use);
      }
      return fromCloud(source, signal, (copy) =>
        interactive.prepare(copy, copy.sourceId!, request, hold, client),
      );
    }
    const prepared = await prepareStreamRestore({
      ...options,
      ...options.bucket,
      bucket: source.bucket,
      masterKey: source.masterKey,
      oldBoxGone: request.context.oldBoxGone,
      signal,
    });
    try {
      const copy = await validateDatabaseEntries(prepared.entries, prepared.databasePath, {
        ...options,
        environment: source.environment,
      });
      return await interactive.prepare(copy, prepared.sourceId, request, hold, client);
    } finally {
      await prepared.discard();
    }
  };
  async function workingCopy(
    copy: StagedCopy["copy"],
    eventId: string,
    stream?: Awaited<ReturnType<typeof previewCloudStream>>,
  ) {
    let working: string;
    let preview: RecoveryBackupPreview;
    try {
      const folder = join(dirname(copy.databasePath), "working");
      await mkdir(folder, { mode: 0o700 });
      working = await copyStagedCopy(copy, folder);
      await chmod(working, 0o600);
      preview = await readRecoveryCopyPreview(
        { ...copy, databasePath: working },
        stream?.sourceId ?? copy.sourceId,
        options,
      );
    } catch (error) {
      await copy.discard();
      throw error;
    }
    const locationWrittenAt = stream?.lastWrittenAt?.toISOString();
    const entry: StagedCopy = {
      id: randomUUID(),
      eventId,
      copy,
      stream,
      working,
      preview: stream
        ? { ...preview, locationWrittenAt, activationSourceId: copy.sourceId }
        : preview,
      rememberedStates: new Map(),
      usedAt: Date.now(),
      users: 0,
      retired: false,
    };
    return entry;
  }
  const stage: StageRecovery = async (eventId, source) => {
    const deps = { ...options, ...source, stagingDir: stagedDir };
    const copy = await validateArtifactFile({ ...deps, artifactPath: source.artifactPath });
    const entry = await workingCopy(copy, eventId);
    const previous = await live();
    if (previous?.encrypted?.file.artifactPath === source.artifactPath) {
      entry.encrypted = previous.encrypted;
      delete previous.encrypted;
    }
    await replace(entry);
    return { stagedId: entry.id };
  };
  const discard: DiscardStagedRecovery = async (stagedId) => {
    const entry = staged;
    if (entry !== undefined && entry.id === stagedId) await drop(entry);
  };
  const checkSource: CheckRecoverySource = async (source, signal) => {
    const checkLive = (validated: ValidatedArtifact) =>
      refuseIfArchiveSourceLive({
        validated,
        stateDir: options.stateDir,
        oldBoxGone: false,
        now: options.bucket.now,
        openStore: options.bucket.openStore,
        signal,
      });
    if (source.kind === "staged")
      return useStaged(source.stagedId, undefined, (entry) =>
        checkLive({ ...entry.copy, databasePath: entry.working }),
      );
    if (isLiveCopyId(source.pointId)) {
      await withLive(source.pointId, source.masterKey, signal, false, async () => {});
      unchecked();
    }
    return fromCloud(source, signal, checkLive);
  };
  const clearStaged = async () => {
    const entry = staged;
    if (entry !== undefined) await drop(entry);
    await clearStagedRecoveries(options.stagingDir);
  };
  return Object.assign(prepare, {
    stagingDir: stagedDir,
    keepDownload,
    takeDownload,
    previewLive,
    stageLive,
    stage,
    discard,
    checkSource,
    clearStaged,
  });
}
