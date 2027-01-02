import { beginChoice } from "./safe-mode.js";
import { endFinishedSetup, readGoLiveSwap } from "@waitron/provisioning";
import { endFinishedTlsRepair } from "./box-tls-repair.js";
import { LOGS_DIR, venueDirOf } from "@waitron/store";
import {
  httpPortFrom,
  landingConfigFrom,
  needsConnectionBootstrap,
  serveRecovery,
  type RecoveryServeOptions,
} from "./recovery-listener.js";
export { serveRecovery, recoveryTlsFiles } from "./recovery-listener.js";
export type { RecoveryServeOptions } from "./recovery-listener.js";
export { startServerOrFirstSetupResolution } from "./first-setup-launch.js";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import {
  AppError,
  isAppError,
  PRINT_AGENT_ONLY_NAMES,
  unknownVariables,
  type BoxFile,
  readVariable,
} from "@waitron/shared";
import { codeOf } from "@waitron/server-kit";
import {
  isVenueHolderFresh,
  lockVenueDatabase,
  readVenueHolder,
  resolveLogDir,
  setVenueHolderIdentity,
} from "@waitron/db";
import { assertNotAhead } from "./upgrade-schema-check.js";
export { assertNotAhead } from "./upgrade-schema-check.js";
import { DEFAULT_MIGRATIONS_ROOT, DEFAULT_STATE_ROOT, startServer } from "./boot.js";
import { keyRingVariables, loadBoxEnv } from "./box-env.js";
import { refuseUnactivatedEmergencyCopy } from "./emergency-copy-placement.js";
import {
  DEFAULT_HTTP_HOST,
  deploymentEnvironment,
  localBackupsDir,
  readTunnelControlDir,
  resolveConfigDir,
} from "./config.js";
import { isUnset } from "./env-value.js";
import { createLogger } from "./logger.js";
import { finishTlsInstall } from "./box-tls-install.js";
import {
  afterFailure,
  beforeStart,
  cleared,
  fullDiskAtStart,
  levelFor,
  retryStart,
  readRecoveryState,
  refusedAtStart,
  stayedUpClear,
  withFailureCode,
  withoutAttempt,
  writeRecoveryState,
  type RecoveryState,
} from "./recovery-state.js";
import { BOOT_INCOMPLETE, HOLDER_STALLED, recoveryApp } from "./recovery-surface.js";
import { boxSecrets } from "./recovery-secrets.js";
import { installShutdownHandlers } from "./run-server.js";
import { readPreviousStop, type PreviousStop } from "./stop-mark.js";
import { closeListener } from "./close-listener.js";
import { restoreDiskHost } from "./disk-master-key.js";
import { runStagedRestore } from "./restore-request.js";
import { createStartClockWaiting, type StartClockWaiting } from "./start-clock-waiting.js";
import { boxHostClient } from "./box-host-client.js";
import { createSetupClockSet, type SetupClockSet } from "./setup-clock-set.js";
import { timeServiceReader } from "./clock-service-reading.js";
import { runRemovedSpareReset, runStagedReset, stagedResetEmptiesTls } from "./reset-request.js";
import { clearBeforeCount, assertReplacementPresent } from "./restore-file-placement.js";
import { clearRestoreSecretFiles } from "./restore-secrets.js";
import { loadCloudOrigin } from "./cloud-client.js";
import { createCloudRecoveryClient, reportSavedCloudRestore } from "./cloud-recovery.js";
import { FULL_DISK_BYTES, startFailureCode } from "./boot-failure.js";
import { SPARE_SPACE_BYTES, releaseSpare, topUpSpare } from "./spare-space.js";
import { errnoOf } from "./errno.js";
import { createStartReports, type StartReports } from "./start-reports.js";
import { START_FREE_SPACE_FLOOR, freeSpaceAtStart, lowestFreeBytes } from "./start-space.js";
import { mayOpenSetup } from "./start-failure-box.js";
import { setupAfterFailure, waitsForAnotherVersion } from "./start-failure-cause.js";
import { resolutionApp, resolveFirstSetupEntry } from "./first-setup-entry.js";
import { deleteOldBackupsAtStart } from "./start-backup-room.js";
import { finishReplacedReset, readReplacedResetMarker, ArchiveFailure } from "./replaced-reset.js";
import { redactSecrets } from "./redact-secrets.js";
import "./errors.js";
import type { EntryDeps, StartedEntryServer } from "./node-entry-deps.js";
import { failureDetail, pageLog } from "./node-entry-failure-log.js";
import { resumeBoxMove } from "./node-entry-moves.js";
import {
  type CountCheck,
  countWritable,
  persistState,
  changeState,
} from "./node-entry-recovery-state.js";

/** How long a boot must survive before its failure counter is cleared. */
const STAYED_UP_MS = 120_000;

/** The series check's refusals a restore's start waits through, uncounted: each clears with an
 *  event at the venue, where the start-failure page could offer nothing more. */
const CLOCK_WAIT_REASONS: ReadonlySet<unknown> = new Set([
  "second_clock_missing",
  "clock_disagreement",
  "clock_corrected",
]);
const CLOCK_LOOK_MS = 15_000;

/* v8 ignore start -- the real process binding; every test supplies its own `exit` instead */
const DEFAULT_EXIT = (code: number): void => process.exit(code);
/* v8 ignore stop */

/** What the installer's channel gets for a start given arguments. The first argument is printed
 *  because it normally names the command, though it too can carry a secret `redactSecrets` does not
 *  mask; the later ones are not printed. */
function argumentsRefused(args: readonly string[]): string {
  const more = args.length - 1;
  const rest = more === 0 ? "" : ` and ${more} more argument${more === 1 ? "" : "s"}, not shown`;
  return redactSecrets(
    [
      `server.entry_arguments_refused: this program takes no arguments, and was given: ${args[0]}${rest}`,
      "To run an operator command, override the entrypoint:",
      "  docker compose run --rm --entrypoint node app /app/<command>.js <arguments>",
    ].join("\n"),
  );
}

/**
 * Deletes the box's spare file when the start may lack room to boot: under SPARE_SPACE_BYTES free,
 * or under FULL_DISK_BYTES when the last start failed for a full disk. A folder whose free space
 * cannot be read is left out of the lowest; when none can be read, nothing is released.
 */
async function releaseSpareToStart(deps: EntryDeps): Promise<void> {
  const lowest = await lowestFreeBytes([deps.stateDir, deps.venueDir], deps.statfs);
  if (lowest === null || lowest >= FULL_DISK_BYTES) return;
  if (
    lowest < SPARE_SPACE_BYTES ||
    (await deps.readRecoveryState(deps.stateDir)).lastErrorCode === "storage.disk_full"
  )
    await releaseSpare(deps.stateDir, deps.log);
}

/**
 * One container start: decide the level, bring the venue directory into shape, hand the server its
 * environment, and start it — or serve the recovery page instead.
 *
 * These orderings keep recovery from changing a database it cannot admit:
 *
 * 1. First-setup resolution precedes recovery-level handling and staged work. Its inspection is
 *    read-only. Cleanup may read the current database before the first space count, even in recovery.
 * 2. The failure counter is written after cleanup and before staged work, never only in a failure handler:
 *    a boot that hangs never throws, and would restart-loop without ever reaching the page.
 * 3. Apart from a finished environment move or way back to practice, it clears only from the
 *    stayed-up callback — `startServer` resolved, the server's
 *    `fullyStarted` (present on a box that answered while it waited for its peers) settled, and the
 *    process then survived `STAYED_UP_MS`. Clearing on "started" alone would let a module throwing
 *    seconds in reset the counter on every attempt. A restart this start's own server asks for
 *    takes its attempt back off (`beforeRestart`), as does a restore's start each time it waits
 *    to confirm its time.
 * 4. The ahead check runs after `runStagedRestore` and `runStagedReset`, which replace or remove
 *    the venue files, and before `startServer`, which migrates and then queries the schema. It
 *    judges a database nothing has migrated yet, which the one-directional comparison in
 *    `assertNotAhead` makes safe. On the start that places a handover's accepted copy, in
 *    `bootServer`, this check has already run on the old file; the handover's compare checked the copy.
 *    While a reset is wiping, any environment Move belongs to that reset.
 * 5. After the staged restore, the start holds the venue folder from checking for a missing database
 *    until `startServer` settles or an earlier step throws, so another process's placement cannot
 *    run in between. Check for a missing or empty database before the ahead check
 *    opens it and can leave a valid but empty SQLite database beside the only copy.
 * 6. Below the floor, the start deletes the files it no longer needs before first-setup resolution, whose
 *    inspection opens the database.
 * 7. Still below it, or below it in the folders the start was admitted to, the start
 *    writes the count back unchanged before resolution's app or the page is served: a finished
 *    setup's inspection fails on a full disk and would serve resolution (plan F4), and its
 *    admission takes the venue lock before the count.
 * 8. The connection check stands aside while a staged reset of a box that joined another is
 *    pending (`stagedResetEmptiesTls`), including one cut short after its joined record and
 *    `secrets.env` went: that reset empties `tls/` and removes the folder, so one cut short leaves a
 *    part-emptied set or an empty folder that only the reset, further on, can finish.
 * 9. The emergency-copy refusal (`refuseUnactivatedEmergencyCopy`) reads `node.db` alone, after
 *    the box env is loaded and before the ahead check, whose store open switches a `venue.db` not
 *    in WAL mode; Cloud's repeat placement of that copy would then refuse
 *    `emergency_copy.hash_mismatch`.
 *
 * `startServer` resolving, and its `fullyStarted` settling where present, is the signal rather
 * than a healthy `/health`, because `/health` is 503 on a setup box by design, so a health-gated
 * reset would drive every unprovisioned box into recovery.
 */
export async function runEntry(deps: EntryDeps): Promise<void> {
  // `docker compose run app <command>` appends `<command>` here. Booting instead would start a
  // second server, and with the app stopped for a restore nothing holds the venue folder to refuse
  // it. Checked before the level is read, so a box at the recovery level refuses too, and before
  // the counter is written, so a mistyped command is not a failed start.
  if (deps.args.length > 0) {
    (deps.reportFailure ?? (() => {}))(argumentsRefused(deps.args));
    throw new AppError("server.entry_arguments_refused", {});
  }
  const reports = createStartReports(deps);
  try {
    await startOrServePage(deps, reports);
  } catch (error) {
    const dirs = [deps.stateDir, deps.venueDir];
    const code =
      recordedStartFailureCode(error) ?? (await startFailureCode(error, dirs, deps.statfs));
    await reports.reportFailedStart(code, error);
    throw error;
  }
}

async function startOrServePage(deps: EntryDeps, reports: StartReports): Promise<void> {
  // A wiping reset finishes its own Move without clearing recovery.json.
  const wiping = (await readReplacedResetMarker(deps.stateDir))?.phase === "wiping";
  let moveError: AppError | undefined;
  if (!wiping) ({ deps, moveError } = await resumeBoxMove(deps));
  const now = deps.now ?? (() => new Date());
  const floor = deps.freeSpaceFloor ?? START_FREE_SPACE_FLOOR;
  const cleanUp = {
    floor,
    now,
    statfs: deps.statfs,
    lockVenue: deps.lockVenue ?? lockVenueDatabase,
    readVenueHolder: deps.readVenueHolder ?? readVenueHolder,
    log: deps.log,
  };
  const previousStop = await readPreviousStop(
    deps,
    deps.log,
    cleanUp.lockVenue,
    cleanUp.readVenueHolder,
  );
  const space = await freeSpaceAtStart({
    ...cleanUp,
    beforeCount:
      moveError || wiping
        ? undefined
        : () => clearBeforeCount(deps.venueDir, deps.stateDir, cleanUp.lockVenue, deps.log),
    stateDir: deps.stateDir,
    venueDir: deps.venueDir,
    logDir: deps.logDir ?? join(deps.stateDir, LOGS_DIR),
  });

  await deleteOldBackupsAtStart({
    stateDir: deps.stateDir,
    venueDir: deps.venueDir,
    baseEnv: deps.baseEnv,
    loadBoxEnv: deps.loadBoxEnv,
    spareBytes: deps.spareBytes ?? SPARE_SPACE_BYTES,
    floor,
    statfs: deps.statfs,
    lockVenue: cleanUp.lockVenue,
    readVenueHolder: cleanUp.readVenueHolder,
    now,
    log: deps.log,
  });

  await releaseSpareToStart(deps);

  let archiveFailure: ArchiveFailure | undefined;
  if (wiping)
    try {
      await finishReplacedReset(
        {
          stateDir: deps.stateDir,
          venueDir: deps.venueDir,
          backupsDir: localBackupsDir(deps.baseEnv),
          tunnelDir: readTunnelControlDir(deps.baseEnv),
          log: deps.log,
        },
        cleanUp.lockVenue,
      );
    } catch (error) {
      deps.log("error", "replaced-reset.wipe_failed", {
        errorCode: codeOf(error),
        errno: errnoOf(error) ?? null,
      });
      if (!(error instanceof ArchiveFailure)) throw error;
      archiveFailure = error;
    }
  else if (moveError === undefined)
    try {
      await runRemovedSpareReset(deps);
    } catch (error) {
      deps.log("error", "setup.removed_spare_reset_failed", {
        errorCode: codeOf(error),
        errno: errnoOf(error) ?? null,
      });
      throw error;
    }

  const admission =
    (archiveFailure ? { kind: "full" as const, roots: deps } : undefined) ??
    (moveError === undefined
      ? undefined
      : {
          kind: "refused" as const,
          code: moveError.code,
          roots: { stateDir: deps.stateDir, venueDir: deps.venueDir },
          error: moveError,
          survey: undefined,
          explained: undefined,
        }) ??
    (await resolveFirstSetupEntry(
      deps,
      deps.baseEnv,
      () => (deps.exit ?? DEFAULT_EXIT)(0),
      deps.log,
      {
        stateDir: deps.stateDir,
        venueDir: deps.venueDir,
        logDir: deps.logDir ?? join(deps.stateDir, LOGS_DIR),
        statfs: deps.statfs,
        reports,
        settingsRestored: () => persistState(deps, cleared),
      },
    ));
  if (archiveFailure?.code !== "ENOTDIR") await finishTlsInstall(admission.roots.stateDir);
  const ignoredInBoxFiles: Partial<Record<BoxFile, string[]>> = {};
  const transportEnv = await loadBoxEnv(deps.baseEnv, admission.roots.stateDir, (file, names) => {
    ignoredInBoxFiles[file] = names;
  });
  const unknown = unknownVariables(deps.baseEnv, PRINT_AGENT_ONLY_NAMES);
  if (Object.keys(ignoredInBoxFiles).length > 0) {
    deps.log("warn", "config.unknown_variables", { unknown, ignoredInBoxFiles });
  } else if (unknown.length > 0) {
    deps.log("warn", "config.unknown_variables", { unknown });
  }
  const transportPort = httpPortFrom(transportEnv);
  const swapUnfinished = moveError?.code === "go_live.swap_unfinished";
  const transport: RecoveryServeOptions = {
    stateDir: admission.roots.stateDir,
    freeSpace: () =>
      lowestFreeBytes([admission.roots.stateDir, admission.roots.venueDir], deps.statfs),
    port: transportPort,
    log: deps.log,
    httpHost: isUnset(readVariable(transportEnv, "WAITRON_HTTP_HOST"))
      ? DEFAULT_HTTP_HOST
      : readVariable(transportEnv, "WAITRON_HTTP_HOST"),
    landing: landingConfigFrom(transportEnv, admission.roots.stateDir, transportPort),
    onRepaired: async () => {
      (deps.exit ?? DEFAULT_EXIT)(0);
    },
    operatorTls:
      !isUnset(readVariable(transportEnv, "WAITRON_TLS_CERT_FILE")) ||
      !isUnset(readVariable(transportEnv, "WAITRON_TLS_KEY_FILE")),
    // Either restaurant is set up, even while its files are out.
    notSetUp: !swapUnfinished && isUnset(readVariable(transportEnv, "WAITRON_NODE_ID")),
  };
  // A page must not replace or delete the files of an unfinished swap.
  const onFinished = async () => (deps.exit ?? DEFAULT_EXIT)(0);
  const restore =
    swapUnfinished || archiveFailure ? {} : { restore: { roots: admission.roots, onFinished } };
  if (
    !(await stagedResetEmptiesTls(transport.stateDir)) &&
    (await needsConnectionBootstrap(transport, transportEnv))
  ) {
    await deps.serveRecovery(new Hono(), { ...transport, bootstrapOnly: true });
    return;
  }

  const rooted: EntryDeps = {
    ...deps,
    stateDir: admission.roots.stateDir,
    venueDir: admission.roots.venueDir,
    baseEnv: {
      ...deps.baseEnv,
      WAITRON_STATE_DIR: admission.roots.stateDir,
      WAITRON_VENUE_DIR: admission.roots.venueDir,
    },
  };
  const dirs = [rooted.stateDir, rooted.venueDir];
  const moved = rooted.stateDir !== deps.stateDir || rooted.venueDir !== deps.venueDir;
  let belowFloor = space.belowFloor;
  if (moved) {
    const lowest = await lowestFreeBytes([deps.stateDir, deps.venueDir, ...dirs], deps.statfs);
    belowFloor = (lowest ?? floor) < floor;
  }
  let check: CountCheck = { written: false, freeBytes: null };
  if (archiveFailure) check.freeBytes = await lowestFreeBytes(dirs, deps.statfs);
  if (admission.kind === "full" || (belowFloor && !(check = await countWritable(rooted)).written)) {
    const exit = deps.exit ?? DEFAULT_EXIT;
    const current = await deps.readRecoveryState(rooted.stateDir);
    const short = archiveFailure?.code === "ENOSPC";
    const reset = archiveFailure && (!short || check.freeBytes !== 0);
    const reason = short ? "reset.space" : "reset.archive_failed";
    await deps.serveRecovery(
      recoveryApp({
        ...restore,
        box: { roots: admission.roots, baseEnv: deps.baseEnv },
        state: reset
          ? { ...withFailureCode(current, reason, now()), level: "recovery" }
          : fullDiskAtStart(current, now()),
        olderLog: true,
        ...(reset ? { refusedAtStart: true } : { uncounted: true }),
        logDir: deps.logDir ?? join(rooted.stateDir, LOGS_DIR),
        knownSecrets: await boxSecrets(deps.baseEnv, rooted.stateDir),
        onRetry: async (source) => {
          await persistState(rooted, retryStart(source));
          exit(0);
        },
        freeSpace: () => lowestFreeBytes(dirs, deps.statfs),
        log: deps.log,
        reports,
      }),
      transport,
    );
    deps.log("warn", reset ? "recovery.reset_failed" : "recovery.serving_disk_full", {
      freeBytes: check.freeBytes,
    });
    void reports.keepSending(reset ? reason : "storage.disk_full");
    return;
  }

  const spareBytes = deps.spareBytes ?? SPARE_SPACE_BYTES;
  if (spareBytes > 0) {
    await topUpSpare({
      stateDir: deps.stateDir,
      bytes: spareBytes,
      log: deps.log,
      hasRoom: async () => {
        const lowest = await lowestFreeBytes([deps.stateDir, deps.venueDir], deps.statfs);
        return lowest !== null && lowest >= spareBytes + FULL_DISK_BYTES;
      },
    });
  }

  if (admission.kind === "refused") {
    const logDir = deps.logDir ?? join(rooted.stateDir, LOGS_DIR);
    const reason = admission.error.reason ?? null;
    deps.log("warn", "recovery.serving_refused_start", {
      errorCode: admission.code,
      reason,
      surveyReason: admission.explained ?? null,
    });
    // Both lines, so the report's "Why the last start failed" is this refusal, not an earlier start's.
    const page = pageLog(logDir, now, deps.log);
    page("info", "server.boot_started");
    page("error", "server.boot_failed", {
      errorCode: admission.code,
      detail:
        reason === null
          ? failureDetail(admission.error)
          : `${failureDetail(admission.error)}\n${redactSecrets(`reason: ${reason}`)}`,
    });
    await deps.serveRecovery(
      recoveryApp({
        ...restore,
        box: { roots: admission.roots, baseEnv: deps.baseEnv },
        state: refusedAtStart(await deps.readRecoveryState(rooted.stateDir), admission.code, now()),
        refusedAtStart: true,
        logDir,
        knownSecrets: await boxSecrets(deps.baseEnv, rooted.stateDir),
        onRetry: onFinished,
        log: deps.log,
        reports,
        ...(admission.survey === undefined
          ? {}
          : {
              startAgain: {
                reportLog: page,
                roots: admission.roots,
                survey: admission.survey,
                environmentKeys: keyRingVariables(deps.baseEnv),
                onFinished,
              },
            }),
      }),
      transport,
    );
    void reports.keepSending(admission.code);
    return;
  }

  if (admission.kind === "resolution") {
    if (admission.retry) {
      const retry = await changeState(rooted, (state) =>
        state.level === "normal" ? { ...state, setupRetried: true } : state,
      ).catch(() => undefined);
      if (retry?.after.setupRetried && !retry.before.setupRetried) {
        deps.log("warn", "setup.retrying_inspection");
        (deps.exit ?? DEFAULT_EXIT)(0);
        return;
      }
    } else if (
      admission.retry === false &&
      (await deps.readRecoveryState(rooted.stateDir)).setupRetried
    ) {
      await persistState(rooted, (state) => {
        const next = { ...state };
        delete next.setupRetried;
        return next;
      });
    }
    const port = httpPortFrom(deps.baseEnv);
    await deps.serveRecovery(admission.app, {
      stateDir: admission.roots.stateDir,
      port,
      httpHost: isUnset(readVariable(deps.baseEnv, "WAITRON_HTTP_HOST"))
        ? DEFAULT_HTTP_HOST
        : readVariable(deps.baseEnv, "WAITRON_HTTP_HOST"),
      log: deps.log,
      landing: landingConfigFrom(deps.baseEnv, admission.roots.stateDir, port),
      onRepaired: transport.onRepaired,
      operatorTls: transport.operatorTls,
    });
    return;
  }

  const selected = !moved ? deps : rooted;
  return admission.run((venueHeld) =>
    runAdmittedEntry(selected, transport, venueHeld, previousStop, reports),
  );
}

export async function serveStartClockWaiting(
  app: Hono,
  opts: RecoveryServeOptions,
): Promise<{ close(): Promise<void> }> {
  const listener = await serveRecovery(app, opts);
  return { close: () => closeListener(listener) };
}

function clockWaitReason(error: unknown): string | null {
  if (!isAppError(error) || error.code !== "sif.allocation_invalid") return null;
  const reason: unknown = (error.params as { reason?: unknown }).reason;
  return typeof reason === "string" && CLOCK_WAIT_REASONS.has(reason) ? reason : null;
}

/** Resolves at the first look, every 15 seconds, that finds a kept confirmation or the time
 *  service synchronised: without either, a try would refuse again. */
async function waitForClockReason(
  page: StartClockWaiting,
  timeServiceSynchronised: () => Promise<boolean>,
): Promise<void> {
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, CLOCK_LOOK_MS));
    if (page.confirmation() !== null || (await timeServiceSynchronised())) return;
  }
}

const recordedCodes = new WeakMap<object, string>();

/**
 * The code a failed attempt classified its failure as, or undefined for a failure outside one.
 * Reading free space again is no substitute: the deletion after a full disk can leave room, which
 * would name the same failure something other than a full disk.
 */
export function recordedStartFailureCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null ? recordedCodes.get(error) : undefined;
}

/** `venueHeld`: the caller holds `deps.venueDir`'s lock for the whole call. */
async function runAdmittedEntry(
  deps: EntryDeps,
  transport: RecoveryServeOptions,
  venueHeld: boolean,
  previousStop: PreviousStop,
  reports: StartReports,
): Promise<void> {
  // Outside the recovery lock: it decides only whether this start boots or serves the page. Every change
  // below re-reads under the lock, so a write made since is kept rather than overwritten.
  let state = await deps.readRecoveryState(deps.stateDir);
  const admit = (saved: RecoveryState) => beforeStart(saved, waitsForAnotherVersion);
  if (admit(state) !== state)
    try {
      state = (await changeState(deps, admit)).after;
    } catch (error) {
      // The saved state stands: past the page, this start's count could not be written either.
      deps.log("warn", "recovery.state_write_failed", {
        errorCode: codeOf(error),
        errno: errnoOf(error) ?? null,
      });
    }
  const logDir = deps.logDir ?? join(deps.stateDir, LOGS_DIR);
  const exit = deps.exit ?? DEFAULT_EXIT;
  const now = deps.now ?? (() => new Date());

  if (state.level === "recovery") {
    deps.log("warn", "recovery.serving", {
      failures: state.failures,
      lastErrorCode: state.lastErrorCode,
    });
    const httpPort = httpPortFrom(deps.baseEnv);
    const choice = {
      roots: { stateDir: deps.stateDir, venueDir: deps.venueDir },
      baseEnv: deps.baseEnv,
      onFinished: async () => exit(0),
    };
    const setup =
      setupAfterFailure(state) && (await mayOpenSetup(choice))
        ? await resolutionApp(choice.roots, deps.baseEnv, () => exit(0), deps.log, {
            ...choice.roots,
            mayRecover: () => mayOpenSetup(choice),
            logDir,
            statfs: deps.statfs,
            reports,
          })
        : undefined;
    await deps.serveRecovery(
      recoveryApp({
        ...(setup && { setup }),
        failedStart: choice,
        restore: choice,
        box: choice,
        state,
        ...(state.lastErrorCode !== "deployment.environment_mismatch"
          ? {}
          : { environment: choice }),
        logDir,
        knownSecrets: await boxSecrets(deps.baseEnv, deps.stateDir, setup?.mayHaveSales),
        // The exit is the whole retry: Docker's restart policy performs the restart.
        onRetry: async (source) => {
          await persistState(deps, retryStart(source));
          exit(0);
        },
        freeSpace: () => lowestFreeBytes([deps.stateDir, deps.venueDir], deps.statfs),
        log: deps.log,
        reports,
      }),
      {
        stateDir: deps.stateDir,
        port: httpPort,
        httpHost: transport.httpHost,
        log: deps.log,
        landing: landingConfigFrom(deps.baseEnv, deps.stateDir, httpPort),
        onRepaired: async () => {
          exit(0);
        },
        operatorTls: transport.operatorTls,
      },
    );
    void reports.keepSending(BOOT_INCOMPLETE);
    return;
  }

  // Written before the first step that can fail, so a boot that hangs is counted. Accepted
  // consequence: an attempt cut short counts too — three power-cycles during a long cold restore
  // land a box on the page, where the retry button clears it.
  const countAttempt = () =>
    changeState(deps, (current) => afterFailure(current, BOOT_INCOMPLETE, now()));
  await reports.noteStarting();
  let attempt = await countAttempt();
  const takeBackAttempt = () =>
    persistState(deps, (current) => withoutAttempt(current, attempt.before, attempt.after));
  const page = pageLog(logDir, now, deps.log);
  // Marks where this attempt's lines begin, so the report never presents an earlier run's as its own.
  page("info", "server.boot_started");

  const failStart = async (error: unknown): Promise<void> => {
    // Both channels first, so the real reason survives even if the state write fails.
    const detail = failureDetail(error);
    (deps.reportFailure ?? (() => {}))(detail);
    const code = await startFailureCode(error, [deps.stateDir, deps.venueDir], deps.statfs);
    page("error", "server.boot_failed", { errorCode: code, detail });
    if (code === "storage.disk_full") {
      await freeSpaceAtStart({
        stateDir: deps.stateDir,
        venueDir: deps.venueDir,
        logDir,
        floor: deps.freeSpaceFloor ?? START_FREE_SPACE_FLOOR,
        force: true,
        venueHeld,
        now,
        statfs: deps.statfs,
        lockVenue: deps.lockVenue ?? lockVenueDatabase,
        readVenueHolder: deps.readVenueHolder ?? readVenueHolder,
        log: deps.log,
      });
    }
    const at = now();
    let kept = code;
    if (code === "provisioning.database_in_use") {
      if (await recordRefusal(deps, attempt, at)) kept = HOLDER_STALLED;
    } else {
      // The pre-boot count stands — one attempt is one failure, not two — now with the code.
      await persistState(deps, (current) => withFailureCode(current, code, at));
    }
    if (typeof error === "object" && error !== null) recordedCodes.set(error, kept);
  };

  let trial: Exclude<Awaited<ReturnType<typeof beginChoice>>, string>;
  let server: StartedEntryServer;
  try {
    const migrationsRoot = deps.migrationsRoot ?? DEFAULT_MIGRATIONS_ROOT;

    const recoveryOrigin = loadCloudOrigin(deps.baseEnv);
    const steady = () => performance.now();
    let waiting:
      { page: StartClockWaiting; setter: SetupClockSet; close(): Promise<void> } | undefined;
    let chosenMinuteMs: number | undefined;
    let failed: { error: unknown } | undefined;
    let trying: Promise<unknown> = Promise.resolve();
    try {
      for (;;) {
        const offered = waiting?.page.confirmation() ?? null;
        try {
          const tried = (deps.runStagedRestore ?? runStagedRestore)({
            stateDir: deps.stateDir,
            venueDir: deps.venueDir,
            migrationsRoot,
            log: deps.log,
            retireRestoreDiskKey: restoreDiskHost(deps.baseEnv).retireRestoreDiskKey,
            recoverySecret: readVariable(deps.baseEnv, "WAITRON_MASTER_KEY"),
            recoveryOperationPath: readVariable(deps.baseEnv, "WAITRON_RECOVERY_OPERATION_FILE"),
            readEnvironment: async (fallback = "preproduction") => {
              const box = await deps.loadBoxEnv(deps.baseEnv, deps.stateDir);
              return isUnset(readVariable(box, "WAITRON_ENV"))
                ? fallback
                : deploymentEnvironment(box);
            },
            onManagedCloudRestored: async (binding, environment) => {
              if (recoveryOrigin)
                await createCloudRecoveryClient({
                  stateDir: deps.stateDir,
                  origin: recoveryOrigin,
                  environment,
                  snapshotProtocol: 2,
                }).markRestored(binding);
            },
            startClockConfirmation: () => offered,
            startClockChosenMinute: (issuedAtMs) => {
              chosenMinuteMs = issuedAtMs;
            },
          });
          trying = tried.catch(() => {});
          await tried;
          break;
        } catch (error) {
          const reason = clockWaitReason(error);
          if (reason === null) throw error;
          // Refused with it: a confirmation kept since stays, and only that one starts a try.
          if (offered !== null) waiting?.page.dropConfirmation(offered);
          // Served before the attempt is taken back: a page that cannot be served must count, or
          // the box would restart into the same wait for ever.
          if (waiting === undefined) {
            const setter =
              deps.startClockSetter?.() ??
              createSetupClockSet({
                stateDir: deps.stateDir,
                host: boxHostClient(),
                monotonic: steady,
                log: deps.log,
              });
            const page = createStartClockWaiting({
              clock: { wall: () => Date.now(), monotonic: steady },
              stateDir: deps.stateDir,
              setBoxClock: setter,
              log: deps.log,
              setupAppDir: readVariable(deps.baseEnv, "WAITRON_SETUP_APP_DIR"),
              earliestMs: () => chosenMinuteMs,
            });
            const served = await deps.serveStartClockWaiting(page.app, transport);
            // On the box Node is process 1, which ignores a stop signal it has no handler for. A
            // stop lets a try under way finish, within the handlers' deadline.
            const stopHandlers = deps.installShutdownHandlers({
              stateDir: deps.stateDir,
              close: async () => {
                await served.close();
                await trying;
              },
            });
            waiting = {
              page,
              setter,
              close: () => {
                if (typeof stopHandlers === "function") stopHandlers();
                return served.close();
              },
            };
          }
          // Reports keep their own order, so the wait does not stand still for them.
          void reports.takeBackStarting();
          await takeBackAttempt();
          deps.log("warn", "server.start_waiting_for_clock", { reason });
          await waitForClockReason(
            waiting.page,
            deps.timeServiceSynchronised ?? timeServiceReader(),
          );
          void reports.noteStarting();
          attempt = await countAttempt();
        }
      }
    } catch (error) {
      failed = { error };
    } finally {
      await waiting?.close().catch((error: unknown) => {
        deps.log("warn", "server.start_waiting_close_failed", { errorCode: codeOf(error) });
      });
    }
    // A step the page made lives only in this process until noted; the full start raises the note.
    // A failed start notes it too, and keeps its own failure.
    if (failed !== undefined) {
      await waiting?.setter.writePending().catch((error: unknown) => {
        deps.log("warn", "server.start_clock_step_unnoted", { errorCode: codeOf(error) });
      });
      throw failed.error;
    }
    await waiting?.setter.writePending();
    await (deps.runStagedReset ?? runStagedReset)({
      stateDir: deps.stateDir,
      venueDir: deps.venueDir,
      log: deps.log,
    });

    const hold = await (deps.lockVenue ?? lockVenueDatabase)(deps.venueDir);
    let env: NodeJS.ProcessEnv;
    try {
      await (deps.assertReplacementPresent ?? assertReplacementPresent)(deps.venueDir, deps.log);
      await (deps.clearRestoreSecretFiles ?? clearRestoreSecretFiles)(deps.stateDir, deps.log);

      env = await deps.loadBoxEnv(deps.baseEnv, deps.stateDir);
      // A server this start was run beside may have saved a swap since the first look.
      const swap = await readGoLiveSwap(deps.stateDir);
      const swapped = swap?.to === "live" ? swap.liveNodeId : swap?.practiceNodeId;
      if (swap !== null && !swap.opened && readVariable(env, "WAITRON_NODE_ID") !== swapped)
        throw new AppError("go_live.swap_unfinished", {});
      await refuseUnactivatedEmergencyCopy(
        deps.venueDir,
        isUnset(readVariable(env, "WAITRON_NODE_ID"))
          ? undefined
          : readVariable(env, "WAITRON_NODE_ID"),
      );
      // Unchecked, an ahead database would surface as an unclassified driver error in whatever
      // query first touched the changed schema.
      await (deps.assertNotAhead ?? assertNotAhead)(deps.venueDir, migrationsRoot);

      const choice = await beginChoice(deps.stateDir, readVariable(env, "WAITRON_NODE_ID"));
      if (typeof choice === "string") {
        attempt = await changeState(deps, (current) =>
          current.refused
            ? current
            : afterFailure(retryStart(choice)(current), BOOT_INCOMPLETE, now()),
        );
      } else trial = choice;
      // Backup reloads need the unmerged base to distinguish file and process settings.
      server = await deps.startServer(env, deps.baseEnv, { previousStop });
    } finally {
      hold.release();
    }
    if (recoveryOrigin) {
      void reportSavedCloudRestore({
        stateDir: deps.stateDir,
        origin: recoveryOrigin,
        environment: deploymentEnvironment(env),
      }).catch(() => {});
    }
  } catch (error) {
    await failStart(error);
    throw error;
  }

  let localCountCleared: Promise<void> | undefined;
  deps.installShutdownHandlers({
    stateDir: deps.stateDir,
    markRestart: server.markRestart,
    close: async () => {
      await trial?.adopt().catch(() => deps.log("warn", "recovery.state_write_failed", {}));
      return server.close();
    },
    beforeRestart: async () => {
      await (localCountCleared ?? reports.takeBackStarting());
      await trial?.adopt();
      await takeBackAttempt();
    },
  });
  // A box waiting for its peers has answered, but its start has not finished: a failure after the
  // wait is a failed start, and the wait alone is not staying up.
  try {
    await server.fullyStarted;
  } catch (error) {
    await failStart(error);
    throw error;
  }
  await trial?.running().catch(() => deps.log("warn", "recovery.state_write_failed", {}));
  if (attempt.after.triedAgain) {
    await persistState(deps, (current) => {
      if (current.clears !== attempt.after.clears) return current;
      const next = { ...current, level: levelFor(current.failures, current.refused) };
      delete next.triedAgain;
      return next;
    });
  }
  deps.scheduleStayedUp(STAYED_UP_MS, () => {
    void trial?.adopt().catch(() => deps.log("warn", "recovery.state_write_failed", {}));
    void persistState(deps, stayedUpClear);
    localCountCleared = reports.ranProperly();
    void localCountCleared.then(() => reports.keepSending());
    void endFinishedSetup(deps.stateDir).catch((error: unknown) => {
      deps.log("warn", "setup.finished_cleanup_failed", {
        errorCode: codeOf(error),
        errno: errnoOf(error) ?? null,
      });
    });
    void endFinishedTlsRepair(deps.stateDir).catch((error: unknown) => {
      deps.log("warn", "tls.repair_cleanup_failed", { errorCode: codeOf(error) });
    });
  });
}

/**
 * Another process holds the venue folder. Its holder file (written by `@waitron/store` beside
 * `venue.lock`) says whether it is alive. A fresh heartbeat is a live holder, usually the running
 * server with this start a second copy beside it: this start's count comes back off. A stale,
 * missing or unreadable file counts, so a folder held by something stuck reaches the page. Missing
 * counts because the holder writes its file in the step that takes the lock and removes it just
 * before letting the lock go (`packages/store/src/venue-lock.ts`).
 *
 * Stale is `VENUE_HOLDER_STALE_MS`, shorter than the watchdog's `WATCHDOG_KILL_MS` on purpose; the
 * reason is at `WATCHDOG_KILL_MS` (`packages/store/src/venue-liveness.ts`).
 *
 * Answers whether the holder is stuck.
 */
async function recordRefusal(
  deps: EntryDeps,
  attempt: { before: RecoveryState; after: RecoveryState },
  at: Date,
): Promise<boolean> {
  const holder = (deps.readVenueHolder ?? readVenueHolder)(deps.venueDir);
  if (holder !== null && isVenueHolderFresh(holder, at)) {
    deps.log("warn", "recovery.venue_held", { holderKind: holder.kind });
    await persistState(deps, (current) => withoutAttempt(current, attempt.before, attempt.after));
    return false;
  }
  deps.log("warn", "recovery.venue_holder_stalled", {
    holderKind: holder?.kind ?? null,
    lockedAt: holder?.lockedAt ?? null,
    heartbeatAt: holder?.heartbeatAt ?? null,
  });
  await persistState(deps, (current) => withFailureCode(current, HOLDER_STALLED, at, holder?.kind));
  return true;
}

/* v8 ignore start -- the real process wiring: `process.env`, a timer and `process.exit`. Every
   decision lives in `runEntry` above, which takes each of these as a dependency; this half is
   exercised by a container boot, not by a unit test, as in `run-server.ts`'s `DEFAULT_DEPS`. */
function bootThisProcess(): Promise<void> {
  const env = { ...process.env };
  const stateDir = resolveConfigDir(readVariable(env, "WAITRON_STATE_DIR"), DEFAULT_STATE_ROOT);
  setVenueHolderIdentity("server", env, stateDir);
  // `loadConfig`'s own expressions for `venueDir` and `migrationsRoot`, repeated rather than read
  // through `loadConfig`, because a broken config is what lands a box here.
  const venueDir = venueDirOf(env, stateDir);
  const migrationsRoot = isUnset(readVariable(env, "WAITRON_MIGRATIONS_DIR"))
    ? DEFAULT_MIGRATIONS_ROOT
    : readVariable(env, "WAITRON_MIGRATIONS_DIR");
  const log = createLogger(
    (line) => void process.stdout.write(line),
    () => new Date(),
  );
  return runEntry({
    args: process.argv.slice(2),
    baseEnv: env,
    stateDir,
    venueDir,
    logDir: resolveLogDir(env, stateDir),
    migrationsRoot,
    runStagedRestore,
    reportFailure: (text) => void process.stdout.write(`${text}\n`),
    loadBoxEnv,
    readRecoveryState,
    writeRecoveryState,
    startServer: (env, base, stop) => startServer(env, base, { resetOnRestart: true, ...stop }),
    serveRecovery: async (app, options) => {
      const listener = await serveRecovery(app, options);
      installShutdownHandlers({ stateDir, close: () => closeListener(listener) });
      return listener;
    },
    serveStartClockWaiting,
    installShutdownHandlers,
    // `unref` so the timer alone never holds the process open: the listener the server bound is
    // what keeps it alive, and a process that dies before the threshold has not stayed up.
    scheduleStayedUp: (ms, onStayedUp) => void setTimeout(onStayedUp, ms).unref(),
    log,
    exit: DEFAULT_EXIT,
  }).catch(async (error: unknown) => {
    // The code alone: for a failed attempt, `runEntry`'s catch has already reported the detail.
    log("error", "server.boot_failed", {
      errorCode:
        recordedStartFailureCode(error) ?? (await startFailureCode(error, [stateDir, venueDir])),
    });
    process.exit(1);
  });
}

/**
 * Run only when this file is the process's own entry point, never when it is imported.
 * `realpathSync` because a symlinked bin resolves to a different path than `import.meta.url`.
 */
if (
  process.argv[1] !== undefined &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await bootThisProcess();
}
/* v8 ignore stop */
