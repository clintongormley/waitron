import {
  ENVIRONMENT_RECOVERY_MOVE_FILE,
  FIRST_SETUP_FILE,
  TRADING_ENV_FILE,
  VENUE_FILE,
  VENUE_WAL_FILE,
  parseEnvFile,
  connectionPair,
  drizzleNodeSqlite,
} from "@waitron/store";
import { discardHeldSetupAdmin } from "./cloud-client.js";
import { AppError, readVariable } from "@waitron/shared";
import { inspectSetupMove, moveSetupFiles } from "./restore-handover.js";
import { type Database, readDeploymentEnvironment } from "@waitron/db";
import { enabledModules, fiscalSlot } from "@waitron/module";
import { ALL_MODULES } from "@waitron/composition";
import { readModuleConfig } from "./module-config.js";
import { clearMove, venueFile } from "./recovery-environment.js";
import { createProblemReportStore } from "./problem-report-store.js";
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  readFirstSetupRecoveryDeliverySnapshot,
  startAgainSummary,
  assertStartAgainAllowedOnDisk,
  clearStartAgainMarker,
  deleteMarkedAttempt,
  firstSetupFrozenDigest,
  markerSize,
  startAgainMarkerFor,
  writeStartAgainMarker,
  START_AGAIN_MARKER_LIMIT,
  type StartAgainSummary,
  type RegisterAnswer,
  type FirstSetupInspection,
  type FirstSetupState,
} from "@waitron/provisioning";
import { initialSetupFor, type WaitronModule } from "@waitron/module";
import type { FirstFiscalHost } from "./setup-first-fiscal-api.js";
import type { FirstSetupRoots } from "./first-setup-resolution-inspection.js";
import "./errors.js";
import { firstSetupUnusedAssignment } from "./first-setup-unused-assignment.js";
import {
  readSetupDatabase,
  type SetupDatabaseHoldings,
  type SetupDatabaseRead,
} from "./first-setup-database-holdings.js";
import { fullDiskFailure } from "./boot-failure.js";
import { SetupDatabaseReadFailed } from "./setup-database-read-failed.js";
import type { Logger } from "./logger.js";

export interface StartAgainFirstSetupRequest {
  inspectionId: string;
  revision: number | null;
  ownerGeneration: number | null;
  register?: RegisterAnswer;
  confirmMissingDatabase?: { nothingFiledOrSold: true; shown: StartAgainSummary };
  confirmUnreadableDatabase?: { shown: StartAgainSummary };
  recoveryRecordDamagedShown?: true;
  confirmDamagedSetupRecord?: { shown: StartAgainSummary };
}
export interface StartAgainSummaryRequest {
  inspectionId: string;
  revision: number | null;
  ownerGeneration: number | null;
}
type NotReadyCause = "may-have-filed" | "unexpected" | "too-large" | "unreadable";
/** No cause: only a fault in Waitron reaches it. */
function unavailable(cause?: NotReadyCause): never {
  throw new AppError("setup.not_ready", cause === undefined ? {} : { cause });
}
function refused(cause: "setup-finished" | "kept-records", reason?: string): never {
  throw new AppError(
    "setup.start_again_refused",
    { cause },
    reason === undefined ? {} : { reason },
  );
}
/** Counts only, for the log: the answer carries the cause alone. */
function assertNoKeptRecords(read: SetupDatabaseRead): void {
  const { rows, kept, records, accepted }: SetupDatabaseHoldings =
    read.kind === "read" ? read.holdings : read.seen;
  if (kept > 0 || records > 0)
    refused(
      "kept-records",
      `rows=${rows} kept=${kept} records=${records} accepted=${accepted}` +
        (read.kind === "damaged" ? ` damaged=${read.code}` : ""),
    );
}
function conflict(): never {
  throw new AppError("setup.attempt_conflict", {});
}
/** Labels the inspection gives a database that may be damaged, which only a read can tell. */
const DAMAGED_LABELS: readonly string[] = ["corrupt", "unknown", "partial"];
/** The held state's refusals made before what its database holds is read, in this order. */
function assertHeldStartAgainOffered(
  inspection: Pick<FirstSetupInspection, "database" | "emptyDatabase">,
  finished: boolean,
): void {
  const holdsRecords =
    inspection.database === "occupied" ||
    (inspection.database === "no-venue-rows" && !inspection.emptyDatabase) ||
    DAMAGED_LABELS.includes(inspection.database);
  if (!holdsRecords) unavailable("may-have-filed");
  if (finished) refused("setup-finished");
}
function setupFinished(retained: {
  state: FirstSetupState;
  publicationComplete: boolean;
}): boolean {
  return retained.state.status === "complete" && retained.publicationComplete;
}
function unused(state: FirstSetupState) {
  const attempts = [state, ...state.previous];
  return attempts.every(
    (attempt) =>
      !attempt.consumptionIntent &&
      attempt.result === null &&
      Object.keys(attempt.inputs).length === 0 &&
      attempt.history.every((event) =>
        ["claim", "edit", "candidates", "checked", "abandoned"].includes(event.kind),
      ),
  );
}
function frozenModuleNames(state: FirstSetupState): string[] {
  return [
    ...new Set(
      [state, ...state.previous].flatMap((attempt) =>
        attempt.frozen.modules.map(({ module }) => module),
      ),
    ),
  ];
}
/** A kept recovery record that cannot be read is treated as missing, and shown as damaged. */
function recoveryRecordDamagedOf(
  state: FirstSetupState,
  originals: readonly { name: string; bytes: Uint8Array | null }[],
  modules: readonly WaitronModule[] | undefined,
): boolean {
  const names = frozenModuleNames(state);
  if (names.length === 0) return false;
  if (modules === undefined) unavailable();
  let damaged = false;
  for (const module of names) {
    // Before the read: a module the box lacks is refused here, never read as a damaged record.
    if (initialSetupFor(modules, module)?.recoveryDocument === undefined) continue;
    try {
      readFirstSetupRecoveryDeliverySnapshot(module, state, originals, modules);
    } catch (error) {
      const recoveryName = "state/flows/setup/record.json";
      if (
        !(error instanceof AppError) ||
        originals.find((entry) => entry.name === recoveryName)?.bytes == null
      )
        throw error;
      damaged = true;
    }
  }
  return damaged;
}
/** Start again's test of the attempt with the venue database present and not held. */
async function presentAttemptEligibility(
  inspection: Pick<FirstSetupInspection, "emptyDatabase" | "artifacts">,
  state: FirstSetupState,
  originals: Parameters<typeof firstSetupUnusedAssignment>[1],
  modules: readonly WaitronModule[] | undefined,
  register: RegisterAnswer | undefined,
  cutOff: boolean,
) {
  const bytes = originals.find((entry) => entry.name === `state/${FIRST_SETUP_FILE}`)?.bytes;
  const flow =
    bytes == null
      ? null
      : (JSON.parse(Buffer.from(bytes).toString("utf8")) as {
          nodeKey?: unknown;
          publicEvidence?: unknown;
          recoveryManifests?: Record<string, unknown>;
        });
  const noOtherSections =
    flow !== null &&
    flow.nodeKey === undefined &&
    flow.publicEvidence === undefined &&
    flow.recoveryManifests === undefined;
  const noOtherHistory =
    noOtherSections &&
    inspection.artifacts.every(
      (artifact) =>
        [FIRST_SETUP_FILE, VENUE_FILE, VENUE_WAL_FILE].includes(artifact.name) ||
        (!artifact.name.startsWith("outside-") && artifact.status === "missing"),
    );
  const emptyWorkspace = inspection.emptyDatabase && unused(state) && noOtherHistory;
  const assignment =
    inspection.emptyDatabase &&
    (register === undefined || register.kind === "current-master") &&
    modules !== undefined &&
    ((register === undefined && emptyWorkspace) ||
      (await firstSetupUnusedAssignment(state, originals, modules, cutOff)));
  return { emptyWorkspace, assignment, eligible: emptyWorkspace || Boolean(assignment) };
}
function summaryOf(
  state: FirstSetupState,
  recoveryRecordDamaged: boolean,
  databaseUnreadable = false,
): StartAgainSummary {
  return {
    ...startAgainSummary(state),
    ...(recoveryRecordDamaged && { recoveryRecordDamaged: true as const }),
    ...(databaseUnreadable && { databaseUnreadable: true as const }),
  };
}
/** The attempt statuses Start again accepts with the venue database present. */
const PRESENT_START_AGAIN_STATUSES: readonly string[] = [
  "claimed",
  "consumption-intent",
  "abandoned",
];
/** Start again's failure to build its deletion marker, as the repair page words it. */
export function markerRefusal(error: unknown): unknown {
  if (!(error instanceof AppError) || error.code !== "setup.start_again_incomplete") return error;
  const reason = error.reason ?? error.code;
  const cause = reason.startsWith("layout unexpected") ? "unexpected" : "unreadable";
  return new AppError("setup.not_ready", { cause }, { reason });
}

/**
 * Activation began but its database is still empty: a command that stopped before its stamp
 * (owner, 2026-11-08 13:38). Start again tests it as it tests `consumption-intent`.
 */
const CUT_OFF_STATUSES: readonly string[] = ["activation-started", "uncertain"];
const EMPTY_FILE_DIGEST = createHash("sha256").digest("hex");
export function createFirstSetupResolutionActions(
  options: FirstSetupRoots & {
    host: Pick<FirstFiscalHost, "resolution" | "owner" | "store" | "coordinator"> & {
      evidence: Pick<FirstFiscalHost["evidence"], "invalidate">;
      delivery: Pick<FirstFiscalHost["delivery"], "invalidate">;
    } & Partial<Pick<FirstFiscalHost, "modules">>;
    /** Tests only: replaces each removal of Start again's deletion. */
    remove?: (path: string, kind: "file" | "folder") => Promise<void>;
    /** Tests only: the deletion marker's size limit. */
    markerLimit?: number;
    log?: Logger;
  },
) {
  const { host } = options;
  const roots = { stateDir: options.stateDir, venueDir: options.venueDir };
  const reportId = randomUUID();
  const exactKeys = (request: unknown, keys: readonly string[]) => {
    if (
      typeof request !== "object" ||
      request === null ||
      Object.keys(request).some((key) => !keys.includes(key))
    )
      conflict();
  };
  const matchesInspection = (
    inspection: { inspectionId: string; revision: number | null; ownerGeneration: number | null },
    request: { inspectionId: string; revision: number | null; ownerGeneration: number | null },
  ) => {
    if (
      inspection.inspectionId !== request.inspectionId ||
      inspection.revision !== request.revision ||
      inspection.ownerGeneration !== request.ownerGeneration
    )
      conflict();
  };
  const markerFor = async (
    box: Awaited<ReturnType<typeof assertStartAgainAllowedOnDisk>>,
    state: FirstSetupState,
    markerOptions: { held?: true },
  ) => {
    const marker = await startAgainMarkerFor(
      box,
      { attemptId: state.frozen.attemptId, frozenDigest: firstSetupFrozenDigest(state) },
      markerOptions,
    ).catch((error: unknown) => {
      throw markerRefusal(error);
    });
    if (markerSize(marker) > (options.markerLimit ?? START_AGAIN_MARKER_LIMIT))
      unavailable("too-large");
    return marker;
  };
  /**
   * Start again's checks, in its order, except those on what the page sends back and the deletion
   * marker's size (Start again builds the marker, which hashes every file it lists). No password:
   * the repair page's wipe is offered to whoever can open it.
   */
  const assessStartAgain = async (
    request: StartAgainFirstSetupRequest,
    kind: "summary" | "start-again",
    /** A database that cannot be copied or read is left to the repair page to judge. */
    readFailureLeftToRepair = false,
  ) => {
    const inspection = await host.resolution.inspectFirstSetupResolution();
    matchesInspection(inspection, request);
    if (inspection.setupRecordDamaged === true) {
      if (
        request.revision !== null ||
        request.ownerGeneration !== null ||
        request.register !== undefined ||
        request.confirmMissingDatabase !== undefined ||
        request.confirmUnreadableDatabase !== undefined ||
        request.recoveryRecordDamagedShown !== undefined
      )
        conflict();
      if (inspection.database === "missing") unavailable("unreadable");
      if (
        inspection.artifacts.some(
          (file) =>
            file.name.startsWith("outside-") ||
            (![FIRST_SETUP_FILE, VENUE_FILE, VENUE_WAL_FILE].includes(file.name) &&
              file.status !== "missing"),
        )
      )
        unavailable("may-have-filed");
      const snapshot = await host.resolution.captureFirstSetupOriginals();
      matchesInspection(snapshot.inspection, request);
      if (snapshot.inspection.setupRecordDamaged !== true) conflict();
      const box = await assertStartAgainAllowedOnDisk(roots, {});
      const read = await readSetupDatabase(roots, []);
      assertNoKeptRecords(read);
      if (read.kind !== "read") unavailable("unreadable");
      matchesInspection(await host.resolution.inspectFirstSetupResolution(), request);
      return { damaged: true as const, box };
    }
    if (request.confirmDamagedSetupRecord !== undefined) conflict();
    const retained = await host.store.readResumable();
    if (retained === null) unavailable();
    const { state } = retained;
    const missing = inspection.database === "missing";
    if (!missing && request.confirmMissingDatabase !== undefined) conflict();
    if (missing && request.recoveryRecordDamagedShown !== undefined) conflict();
    const label = inspection.database;
    const presentStatus = PRESENT_START_AGAIN_STATUSES.includes(state.status);
    if (label === "unreadable") unavailable("unreadable");
    const cutOff =
      CUT_OFF_STATUSES.includes(state.status) &&
      label === "no-venue-rows" &&
      inspection.emptyDatabase;
    const held = !missing && (label === "occupied" || !(presentStatus || cutOff));
    // An unused setup's database the inspection could not show empty (D3 row c).
    const readFirst = !missing && !held && !(label === "no-venue-rows" && inspection.emptyDatabase);
    const finished = setupFinished(retained);
    if (held) assertHeldStartAgainOffered(inspection, finished);
    else if (missing) {
      if (finished) refused("setup-finished");
      if (kind === "start-again" && request.confirmMissingDatabase === undefined) unavailable();
    }
    const snapshot = await host.resolution.captureFirstSetupOriginals();
    if (snapshot.inspection.inspectionId !== request.inspectionId) conflict();
    // Row c's proof counts the database as empty; only a read that finds damage keeps it so.
    const present = held
      ? undefined
      : await presentAttemptEligibility(
          readFirst ? { ...inspection, emptyDatabase: true } : inspection,
          state,
          snapshot.originals,
          host.modules,
          request.register,
          cutOff,
        );
    if (present === undefined) {
      if (request.register?.kind === "no-current-master") unavailable();
    } else {
      if (request.register?.kind === "no-current-master" && !present.emptyWorkspace) unavailable();
      if (!missing && !present.eligible) unavailable("may-have-filed");
    }
    if (inspection.artifacts.some((artifact) => artifact.name.startsWith("outside-")))
      unavailable("may-have-filed");
    const tradingSettings = snapshot.originals.find(
      (file) => file.name === `state/${TRADING_ENV_FILE}`,
    )?.bytes;
    // Publication saves trading settings before setup can admit trading.
    const interruptedPublication =
      missing &&
      (state.status === "committed" || state.status === "publication") &&
      tradingSettings != null &&
      readVariable(parseEnvFile(tradingSettings.toString("utf8")), "WAITRON_NODE_ID") ===
        state.frozen.nodeId;
    if (interruptedPublication) {
      const wal = snapshot.inspection.artifacts.find((file) => file.name === VENUE_WAL_FILE);
      if (wal?.status !== "missing" && wal?.digest !== EMPTY_FILE_DIGEST)
        throw new AppError(
          "setup.not_ready",
          { cause: "unexpected" },
          { reason: `${VENUE_WAL_FILE} was not verified empty or missing` },
        );
    }
    const heldOption = held || interruptedPublication ? { held: true as const } : {};
    // Before the read, which may copy the whole database: a refusal here costs nothing.
    const box = await assertStartAgainAllowedOnDisk(roots, {
      ...heldOption,
      nodeId: state.frozen.nodeId,
    });
    let databaseUnreadable = false;
    if (held || readFirst) {
      if (host.modules === undefined) unavailable();
      const read = await readSetupDatabase(roots, host.modules).catch((error: unknown) => {
        // The read answers a copy that ran out of space as a full disk.
        const failed =
          error instanceof SetupDatabaseReadFailed ||
          (error instanceof AppError && error.code === "storage.disk_full");
        if (readFailureLeftToRepair && failed) {
          options.log?.("warn", "setup.stop_database_read_failed", {
            reason: error.reason ?? error.code,
          });
          return undefined;
        }
        throw error;
      });
      if (read !== undefined) {
        // An unused setup's database read whole is not empty, so it is not unused.
        if (readFirst && read.kind === "read") unavailable("unexpected");
        assertNoKeptRecords(read);
        if (read.kind === "read") {
          // Not empty yet no rows (a view, a part-applied setup), or read whole where the
          // inspection could not: not what the held state names.
          if (read.holdings.rows === 0) unavailable("may-have-filed");
          if (DAMAGED_LABELS.includes(label)) unavailable("unreadable");
        } else databaseUnreadable = true;
      }
    }
    const recordDamaged = recoveryRecordDamagedOf(state, snapshot.originals, host.modules);
    // With the database present and not held, Start again compares the assignment's own reading.
    const recoveryRecordDamaged =
      missing || held
        ? recordDamaged
        : typeof present?.assignment === "object" && present.assignment.recoveryRecordDamaged;
    return {
      damaged: false as const,
      state,
      missing,
      heldOption,
      box,
      recoveryRecordDamaged,
      databaseUnreadable,
    };
  };
  async function countUnsent(connection: import("node:sqlite").DatabaseSync) {
    const db = drizzleNodeSqlite(connectionPair(connection, connection), {
      schema: {},
    }) as unknown as Database;
    if ((await readDeploymentEnvironment(db)) !== "production") return;
    const { outbox } = fiscalSlot(enabledModules(ALL_MODULES, await readModuleConfig(db)), null);
    return outbox?.countUnsent(db);
  }
  async function salesRisk(includeCount = false) {
    let unsentRecords: number | undefined;
    const pair = await host.store.readResumable().catch(() => null);
    const stage = pair?.state.status;
    const early =
      stage === "claimed" || stage === "consumption-intent" || stage === "activation-started";
    let read: SetupDatabaseRead | undefined;
    if (host.modules && (await venueFile(roots))) {
      read = await readSetupDatabase(roots, host.modules, async (connection) => {
        if (includeCount) unsentRecords = await countUnsent(connection).catch(() => undefined);
      }).catch((error: unknown) => {
        // A short file beside its log may be unreadable without a failed system call.
        if (error instanceof SetupDatabaseReadFailed && error.failure !== undefined) throw error;
        if (!(error instanceof AppError) || error.code !== "setup.not_ready") throw error;
        return undefined;
      });
    }
    const counts = read?.kind === "read" ? read.holdings : read?.seen;
    const found = counts !== undefined && (counts.kept > 0 || counts.records > 0);
    const complete = read?.kind === "read";
    const mayHaveSales = found || (!early && (!complete || !pair || stage === "complete"));
    return { mayHaveSales, complete, unsentRecords };
  }
  return {
    recover(request: StartAgainSummaryRequest, shown: boolean, confirmed: boolean) {
      return host.resolution.withVenueExclusion(() =>
        host.coordinator.run(async () => {
          const inspection = await host.resolution.inspectFirstSetupResolution();
          matchesInspection(inspection, request);
          if (shown !== (await salesRisk()).mayHaveSales) conflict();
          const frozen = (await host.store.readResumable().catch(() => null))?.state.frozen.nodeId;
          const saved = await readFile(join(roots.stateDir, TRADING_ENV_FILE), "utf8")
            .then((text) => readVariable(parseEnvFile(text), "WAITRON_NODE_ID"))
            .catch(() => "");
          const source = saved && frozen && saved !== frozen ? "" : saved || frozen || "";
          try {
            const moved = await moveSetupFiles(roots, source, confirmed, async () => {
              const reports = createProblemReportStore(
                roots.stateDir,
                () => true,
                () => new Date(),
              );
              await reports
                .save("setup", {
                  reportId,
                  deviceName: "Setup",
                  description: "Setup stopped",
                  text: JSON.stringify({ setup: inspection.pair, database: inspection.database }),
                })
                .catch(() => options.log?.("warn", "setup.report_failed", {}));
            });
            options.log?.("info", "recovery.files_set_aside", moved.setAside);
            await clearMove(roots.stateDir);
          } catch (error) {
            // Once Move is recorded, only startup can finish the interrupted renames.
            await access(join(roots.stateDir, ENVIRONMENT_RECOVERY_MOVE_FILE)).catch(() => {
              throw error;
            });
          }
        }),
      );
    },
    recoveryStatus: (free: () => Promise<number | null>) =>
      host.resolution.withVenueExclusion(() =>
        host.coordinator.run(async () => {
          let sales = true;
          let salesReadable: boolean | undefined;
          try {
            const risk = await salesRisk(true);
            sales = risk.mayHaveSales;
            salesReadable = risk.complete;
            // The source only selects the name in the confirmation question.
            await inspectSetupMove(roots, "");
            if (!sales) return { mayHaveSales: false };
            return {
              mayHaveSales: true,
              salesReadable,
              unsentRecords: risk.unsentRecords || undefined,
            };
          } catch (error) {
            const failure = error instanceof SetupDatabaseReadFailed ? error.failure : error;
            return {
              mayHaveSales: sales,
              salesReadable,
              moveUnavailable: true,
              diskFull: fullDiskFailure(failure, await free().catch(() => null)),
            };
          }
        }),
      ),
    startAgainSummary(request: StartAgainSummaryRequest): Promise<StartAgainSummary> {
      return host.resolution.withVenueExclusion(() =>
        host.coordinator.run(async () => {
          exactKeys(request, ["inspectionId", "revision", "ownerGeneration"]);
          const assessed = await assessStartAgain(request, "summary");
          return assessed.damaged
            ? { reached: "unknown" }
            : summaryOf(
                assessed.state,
                assessed.recoveryRecordDamaged,
                assessed.databaseUnreadable,
              );
        }),
      );
    },
    /**
     * Stops an unfinished setup so the box restarts into Start again, refusing what the repair
     * page's summary would refuse. A claimed or consumption-intent setup is marked abandoned; any
     * later step is left as it is, and the restart's own admission sends it to the repair page.
     * For such a step, a database the summary's read cannot copy or read is left to the repair
     * page, which reads it again after the restart.
     */
    stopForStartAgain(request: StartAgainSummaryRequest): Promise<void> {
      return host.resolution.withVenueExclusion(() =>
        host.coordinator.run(async (hold) => {
          exactKeys(request, ["inspectionId", "revision", "ownerGeneration"]);
          const pair = await host.store.readResumable();
          if (pair === null) conflict();
          const { status } = pair.state;
          if (status === "complete" && pair.publicationComplete) conflict();
          const writes = status === "claimed" || status === "consumption-intent";
          const assessed = await assessStartAgain(request, "summary", !writes);
          if (assessed.damaged) conflict();
          const { state } = assessed;
          if (writes) {
            await host.store.update(
              state.frozen.attemptId,
              state.revision,
              { kind: "abandoned" },
              hold,
            );
            host.owner.invalidate(state.frozen.attemptId);
            host.evidence.invalidate(state.frozen.attemptId);
            host.delivery.invalidate(state.frozen.attemptId);
          }
        }),
      );
    },
    startAgainFirstSetup(request: StartAgainFirstSetupRequest): Promise<void> {
      return host.resolution.withVenueExclusion(() =>
        host.coordinator.run(async () => {
          exactKeys(request, [
            "inspectionId",
            "revision",
            "ownerGeneration",
            "register",
            "confirmMissingDatabase",
            "confirmUnreadableDatabase",
            "recoveryRecordDamagedShown",
            "confirmDamagedSetupRecord",
          ]);
          const assessed = await assessStartAgain(request, "start-again");
          if (assessed.damaged) {
            if (
              !isDeepStrictEqual(request.confirmDamagedSetupRecord, {
                shown: { reached: "unknown" },
              })
            )
              conflict();
            const marker = await startAgainMarkerFor(assessed.box, null).catch((error: unknown) => {
              throw markerRefusal(error);
            });
            if (markerSize(marker) > (options.markerLimit ?? START_AGAIN_MARKER_LIMIT))
              unavailable("too-large");
            matchesInspection(await host.resolution.inspectFirstSetupResolution(), request);
            await discardHeldSetupAdmin(assessed.box.stateDir);
            await writeStartAgainMarker(assessed.box, marker);
            await deleteMarkedAttempt(assessed.box, marker, options.remove);
            await clearStartAgainMarker(assessed.box.venueDir);
            return;
          }
          const { state, missing, heldOption, box, databaseUnreadable } = assessed;
          if (databaseUnreadable !== (request.confirmUnreadableDatabase !== undefined)) conflict();
          const marker = await markerFor(box, state, heldOption);
          const damagedShown = request.recoveryRecordDamagedShown === true;
          if (!missing && assessed.recoveryRecordDamaged !== damagedShown) conflict();
          const confirmation = request.confirmMissingDatabase;
          const shown =
            missing || databaseUnreadable
              ? summaryOf(state, assessed.recoveryRecordDamaged, databaseUnreadable)
              : undefined;
          if (
            missing &&
            (confirmation?.nothingFiledOrSold !== true ||
              !isDeepStrictEqual(confirmation.shown, shown))
          )
            conflict();
          if (
            databaseUnreadable &&
            !isDeepStrictEqual(request.confirmUnreadableDatabase?.shown, shown)
          )
            conflict();
          await discardHeldSetupAdmin(box.stateDir);
          await writeStartAgainMarker(box, marker);
          try {
            await deleteMarkedAttempt(box, marker, options.remove);
            await clearStartAgainMarker(box.venueDir);
          } finally {
            host.owner.invalidate(state.frozen.attemptId);
            host.evidence.invalidate(state.frozen.attemptId);
            host.delivery.invalidate(state.frozen.attemptId);
          }
        }),
      );
    },
  };
}
