import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { JOURNAL_SUFFIX, VENUE_FILE } from "@waitron/store";
import { errorReportExampleField } from "./cloud-error-reports.js";
import { mountSetupSpa } from "./setup-spa.js";
import { isUnset } from "./env-value.js";
import { keyRingVariables } from "./box-env.js";
import { Hono } from "hono";
import { deploymentEnvironmentFor, lockVenueDatabase } from "@waitron/db";
import { ALL_MODULES } from "@waitron/composition";
import {
  assertStartAgainNotKept,
  canonicalFirstSetupDirectory,
  classifyStartAgainRefusal,
  finishStartAgainDeletion,
  recordedStartAgainMove,
  resumeStartAgainSetAside,
  rootRelativePath,
  type StartAgainSurvey,
} from "@waitron/provisioning";
import { AppError, readVariable } from "@waitron/shared";
import { errnoOf } from "./errno.js";
import { createFirstSetupModuleHost } from "./module-operation-host.js";
import type { FirstSetupRoots } from "./first-setup-resolution-inspection.js";
import { createFirstSetupResolutionActions } from "./first-setup-resolution.js";
import { mountFirstSetupResolutionApi } from "./setup-first-fiscal-api.js";
import type { Logger } from "./logger.js";
import "./errors.js";
import { readBoxPublicCa } from "./box-tls-repair.js";
import type { Statfs } from "./free-bytes.js";
import { START_FREE_SPACE_FLOOR, lowestFreeBytes } from "./start-space.js";

async function canOpen(file: string) {
  if (!(await lstat(file)).isFile()) return false;
  // Even a readable rollback journal can belong to an older copy of this database.
  const journal = await lstat(file + JOURNAL_SUFFIX).catch((error: unknown) => {
    if (errnoOf(error) !== "ENOENT") throw error;
  });
  if (journal && (!journal.isFile() || journal.size > 0)) return false;
  return true;
}

async function needsResolution(
  host: ReturnType<typeof createFirstSetupModuleHost>,
  roots: FirstSetupRoots,
  held = false,
) {
  const pair = await host.store.readResumable();
  if (pair === null) return { claimed: false, unresolved: false };
  const file = join(roots.venueDir, VENUE_FILE);
  const unresolvedSetup = { claimed: true, unresolved: true };
  if (!(await canOpen(file))) return unresolvedSetup;
  if (pair.publicationComplete) return { claimed: true, unresolved: false };
  const inspect = () => host.resolution.inspectFirstSetupDatabase();
  let inspection = await inspect();
  if (["unknown", "unreadable", "corrupt"].includes(inspection.database)) {
    const hold = held ? undefined : await lockVenueDatabase(roots.venueDir);
    try {
      if (!held && !(await canOpen(file))) return unresolvedSetup;
      const url = pathToFileURL(file);
      url.searchParams.set("mode", "rw");
      const db = new DatabaseSync(url);
      try {
        db.prepare("select name from sqlite_schema limit 1").get();
      } finally {
        db.close();
      }
      inspection = await inspect();
    } catch {
      return { ...unresolvedSetup, retry: true };
    } finally {
      hold?.release();
    }
  }
  const unresolved =
    inspection.database !== "no-venue-rows" ||
    [
      "activation-started",
      "committed",
      "publication",
      "complete",
      "uncertain",
      "abandoned",
    ].includes(pair.state.status);
  return { claimed: true, unresolved, retry: false };
}

export async function resolveFirstSetupEntry(
  roots: FirstSetupRoots,
  environment: Readonly<Record<string, string | undefined>>,
  requestRestart?: () => void,
  log: Logger = () => {},
  spare?: SpareOption,
) {
  const refused = await refusedAtStart(roots, environment);
  if (refused !== undefined) return refused;
  return resolveLegacyFirstSetupEntry(roots, environment, requestRestart, log, spare);
}

/** The box's configured folders (its spare file lives in `stateDir`) and how free space is read. */
export interface SpareOption {
  stateDir: string;
  venueDir: string;
  logDir: string;
  statfs?: Statfs;
}

/**
 * Whether the box's next start deletes old logs to make room, as `runEntry` decides it: only while
 * free space reads below the start's floor. Undefined while free space reads at or above the floor
 * or cannot be read.
 */
async function restartDeletesLogs(spare: SpareOption): Promise<true | undefined> {
  const free = await lowestFreeBytes([spare.stateDir, spare.venueDir], spare.statfs);
  return free !== null && free < START_FREE_SPACE_FLOOR ? true : undefined;
}

const START_REFUSALS = [
  "setup.start_again_incomplete",
  "setup.start_again_files_found",
  "setup.start_again_kept",
  "setup.start_again_move_unfinished",
] as const;

type StartRefused = {
  kind: "refused";
  code: (typeof START_REFUSALS)[number];
  roots: FirstSetupRoots;
  error: AppError;
  survey?: Extract<StartAgainSurvey, { kind: "choice" }>;
  /** Why the survey could offer no choice; log-only, like `error.reason`. */
  explained?: string;
};

/** Runs before A731's entry, which would otherwise serve its repair page from a half-deleted attempt. */
async function refusedAtStart(
  roots: FirstSetupRoots,
  environment: Readonly<Record<string, string | undefined>>,
): Promise<StartRefused | undefined> {
  let canonical: FirstSetupRoots;
  try {
    canonical = {
      venueDir: await canonicalFirstSetupDirectory(roots.venueDir),
      stateDir: await canonicalFirstSetupDirectory(roots.stateDir),
    };
  } catch {
    return undefined;
  }
  const refused = (error: unknown): StartRefused | undefined => {
    if (!(error instanceof AppError)) return undefined;
    const code = START_REFUSALS.find((candidate) => candidate === error.code);
    return code === undefined ? undefined : { kind: "refused", code, roots: canonical, error };
  };
  try {
    await assertStartAgainNotKept(canonical);
  } catch (error) {
    return refused(error);
  }
  try {
    await resumeStartAgainSetAside(canonical, keyRingVariables(environment));
  } catch (error) {
    // Falling through would let A731's entry open venue.db over a half-moved folder.
    if ((await recordedStartAgainMove(canonical).catch(() => null)) !== null) {
      const reason =
        error instanceof AppError &&
        error.code === "setup.start_again_incomplete" &&
        error.reason !== undefined
          ? error.reason
          : setAsideFailure(canonical, error);
      return {
        kind: "refused",
        code: "setup.start_again_move_unfinished",
        roots: canonical,
        error: new AppError("setup.start_again_move_unfinished", {}, { reason }),
      };
    }
    return (
      refused(error) ?? {
        kind: "refused",
        code: "setup.start_again_incomplete",
        roots: canonical,
        error: new AppError(
          "setup.start_again_incomplete",
          {},
          {
            reason: setAsideFailure(canonical, error),
          },
        ),
      }
    );
  }
  try {
    await finishStartAgainDeletion(canonical);
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== "setup.start_again_incomplete")
      return refused(error);
    const classified = await classifyStartAgainRefusal(canonical, error);
    if (classified.survey === undefined)
      return {
        kind: "refused",
        code: "setup.start_again_incomplete",
        roots: canonical,
        error: classified.error,
        ...(classified.explained === undefined ? {} : { explained: classified.explained }),
      };
    return {
      kind: "refused",
      code: "setup.start_again_files_found",
      roots: canonical,
      error: classified.error,
      survey: classified.survey,
    };
  }
  return undefined;
}

/**
 * D1's `set-aside failed: <errno or Waitron code> <root>/<path>`, the path left out when the error
 * names none or one outside both roots.
 */
function setAsideFailure(roots: FirstSetupRoots, error: unknown): string {
  const code = error instanceof AppError ? error.code : (errnoOf(error) ?? "unknown");
  const where = rootRelativePath(roots, error);
  return `set-aside failed: ${code}${where === undefined ? "" : ` ${where}`}`;
}

async function resolveLegacyFirstSetupEntry(
  roots: FirstSetupRoots,
  environment: Readonly<Record<string, string | undefined>>,
  requestRestart?: () => void,
  log: Logger = () => {},
  spare?: SpareOption,
) {
  try {
    roots = {
      venueDir: await canonicalFirstSetupDirectory(roots.venueDir),
      stateDir: await canonicalFirstSetupDirectory(roots.stateDir),
    };
  } catch {
    return {
      kind: "normal" as const,
      roots,
      run: <T>(body: (venueHeld: boolean) => Promise<T>) => body(false),
    };
  }
  const canonical = roots;
  const resolution = async (retry?: boolean) => ({
    retry,
    kind: "resolution" as const,
    ...(await resolutionApp(canonical, environment, requestRestart, log, spare)),
    roots: canonical,
  });
  const host = createFirstSetupModuleHost({ ...roots, environment, modules: ALL_MODULES });
  let claimed = false;
  try {
    const admission = await needsResolution(host, roots);
    claimed = admission.claimed;
    if (admission.unresolved) return resolution(admission.retry);
  } catch {
    return resolution();
  }
  return {
    kind: "normal" as const,
    roots,
    /** `body` learns whether this process holds the venue folder for the whole call. */
    async run<T>(body: (venueHeld: boolean) => Promise<T>): Promise<T> {
      if (!claimed) return body(false);
      const hold = await lockVenueDatabase(roots.venueDir);
      try {
        if ((await needsResolution(host, roots, true)).unresolved)
          throw new AppError("setup.attempt_uncertain", {});
        return await body(true);
      } finally {
        hold.release();
      }
    },
  };
}

async function resolutionApp(
  roots: FirstSetupRoots,
  environment: Readonly<Record<string, string | undefined>>,
  requestRestart?: () => void,
  log: Logger = () => {},
  spare?: SpareOption,
) {
  const host = createFirstSetupModuleHost({
    ...roots,
    environment,
    modules: ALL_MODULES,
  });
  const app = new Hono();
  app.get("/setup-api/status", async (c) => {
    const pair = await host.store.readResumable().catch(() => null);
    const frozenEnvironment = pair?.state.frozen.environment;
    const selectedEnvironment =
      frozenEnvironment ??
      deploymentEnvironmentFor(readVariable(environment, "WAITRON_ENV")) ??
      "preproduction";
    return c.json(
      {
        provisioned: false,
        environment: selectedEnvironment,
        ...(readVariable(environment, "WAITRON_ENV") === "dev" &&
        selectedEnvironment === "preproduction"
          ? { developmentMode: true }
          : {}),
        needs: ["first-setup-resolution"],
        ...errorReportExampleField(),
      },
      200,
      { "Cache-Control": "no-store" },
    );
  });
  app.get("/setup-api/discovery", async (c) =>
    c.json(
      {
        caDownloadAvailable: await readBoxPublicCa(roots.stateDir).then(
          (pem) => pem !== null,
          () => false,
        ),
      },
      200,
      { "Cache-Control": "no-store" },
    ),
  );
  app.get("/setup-api/first-setup/status", (c) =>
    c.json({ claimed: true, resolution: true }, 200, { "Cache-Control": "no-store" }),
  );
  const actions = createFirstSetupResolutionActions({ ...roots, host });
  mountFirstSetupResolutionApi(app, host, log, {
    startAgain: actions.startAgainFirstSetup,
    summary: actions.startAgainSummary,
    freeSpace: () => lowestFreeBytes([roots.stateDir, roots.venueDir], spare?.statfs),
    ...(spare === undefined ? {} : { restartDeletesLogs: () => restartDeletesLogs(spare) }),
    ...(requestRestart === undefined ? {} : { requestRestart }),
  });
  if (!isUnset(readVariable(environment, "WAITRON_SETUP_APP_DIR")))
    mountSetupSpa(app, readVariable(environment, "WAITRON_SETUP_APP_DIR")!, log);
  return { app };
}
