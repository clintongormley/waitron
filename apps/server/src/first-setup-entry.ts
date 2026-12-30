import { failureDetail, pageLog } from "./node-entry-failure-log.js";
import { randomUUID } from "node:crypto";
import type { FailureReportDeps } from "./start-failure-report.js";
import { boxSecrets } from "./recovery-secrets.js";
import { FRESH } from "./recovery-state.js";
import { mountFailureReport } from "./recovery-surface.js";
import { boxMessageLocale } from "./guide-pages.js";
import { RECOVERY_PAGE_WORDS } from "./i18n/recovery-page.js";
import { START_FAILURE_CAUSE_WORDS } from "./i18n/start-failure-page.js";
import { reportMessage, renderStartFailurePage, REPORT_QUERY } from "./start-failure-page.js";
import type { StartReports } from "./start-reports.js";
import { settingsRecovery } from "./settings-recovery.js";
import { mountBoxScreen } from "./box-screen-page.js";
import { listBoxIpv4 } from "./box-reach.js";
import { requestProvenFromBox } from "./request-from-box.js";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { joinedAnotherBox } from "./box-tls-install.js";
import { venuePageRisk, JOURNAL_SUFFIX, VENUE_FILE } from "@waitron/store";
import { errorReportExampleField } from "./cloud-error-reports.js";
import { mountSetupSpa } from "./setup-spa.js";
import { isUnset } from "./env-value.js";
import { keyRingVariables } from "./box-env.js";
import { Hono } from "hono";
import { deploymentEnvironmentFor, lockVenueDatabase, resolveLogDir } from "@waitron/db";
import { ALL_MODULES } from "@waitron/composition";
import {
  assertStartAgainNotKept,
  canonicalFirstSetupDirectory,
  classifyStartAgainRefusal,
  finishStartAgainDeletion,
  readRestoreFlowPhase,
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

async function needsResolution(
  host: ReturnType<typeof createFirstSetupModuleHost>,
  roots: FirstSetupRoots,
  held = false,
): Promise<{ claimed: boolean; unresolved: boolean; retry?: boolean }> {
  const pair = await host.store.readResumable();
  if (pair === null) return { claimed: false, unresolved: false };
  // Even a readable rollback journal can belong to an older copy of this database.
  const journal = await lstat(join(roots.venueDir, VENUE_FILE) + JOURNAL_SUFFIX).catch(
    (error: unknown) => {
      if (errnoOf(error) !== "ENOENT") throw error;
    },
  );
  if (journal && (!journal.isFile() || journal.size > 0))
    return { claimed: true, unresolved: true };
  const inspection = await host.resolution.inspectFirstSetupDatabase();
  if (
    !pair.publicationComplete &&
    ["unknown", "unreadable", "corrupt"].includes(inspection.database)
  )
    return { claimed: true, unresolved: true, retry: true };
  if (pair.publicationComplete && inspection.database === "unknown" && !held) {
    const hold = await lockVenueDatabase(roots.venueDir);
    try {
      return await needsResolution(host, roots, true);
    } finally {
      hold.release();
    }
  }
  const unresolved = pair.publicationComplete
    ? inspection.database !== "occupied"
    : inspection.database !== "no-venue-rows" ||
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

function databaseRefusal(roots: FirstSetupRoots): StartRefused {
  const code = "provisioning.database_unreachable";
  return { kind: "refused", code, roots, error: new AppError(code, { attempts: 0 }) };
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
  const risk = venuePageRisk(join(roots.venueDir, VENUE_FILE));
  if (risk) {
    const phase = await readRestoreFlowPhase(roots.stateDir);
    if (phase === "staged" || phase === "placing")
      return resolveLegacyFirstSetupEntry(roots, environment, requestRestart, log, spare);
    log("warn", "recovery.serving_refused_start", {
      errorCode: "provisioning.database_unreachable",
      file: VENUE_FILE,
    });
    const refusal = databaseRefusal(roots);
    const { error } = refusal;
    const joined = await joinedAnotherBox(roots.stateDir).catch(() => true);
    if (
      !joined &&
      (await lstat(roots.venueDir).then(
        (info) => info.isDirectory(),
        () => false,
      ))
    )
      return {
        kind: "resolution" as const,
        retry: undefined,
        roots,
        ...(await resolutionApp(roots, environment, requestRestart, log, spare, undefined, error)),
      };
    return refusal;
  }
  return resolveLegacyFirstSetupEntry(roots, environment, requestRestart, log, spare);
}

/** The box's configured folders (its spare file lives in `stateDir`) and how free space is read. */
export interface SpareOption {
  stateDir: string;
  venueDir: string;
  logDir: string;
  statfs?: Statfs;
  reports?: Pick<StartReports, "keepSending" | "acceptedFor" | "detailsFor">;
  mayRecover?: () => Promise<boolean>;
  settingsRestored?: () => Promise<void>;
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
  code: (typeof START_REFUSALS)[number] | "provisioning.database_unreachable";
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
  const resolution = async (retry?: boolean, error?: unknown) => ({
    retry,
    kind: "resolution" as const,
    ...(await resolutionApp(canonical, environment, requestRestart, log, spare, undefined, error)),
    roots: canonical,
  });
  const host = createFirstSetupModuleHost({ ...roots, environment, modules: ALL_MODULES });
  let claimed = false;
  try {
    const admission = await needsResolution(host, roots);
    claimed = admission.claimed;
    if (admission.unresolved) return resolution(admission.retry);
  } catch (error) {
    return resolution(undefined, error);
  }
  const settings = async () => {
    const pair = await host.store.readResumable();
    if (pair && !pair.publicationComplete) return;
    return settingsRecovery(roots, environment, log);
  };
  const lost = await settings().catch((error: unknown) => {
    log("warn", "settings.inspection_failed", {
      code: error instanceof AppError ? error.code : (errnoOf(error) ?? "unknown"),
    });
  });
  if (lost) {
    if (
      "unknownRole" in lost &&
      lost.unknownRole &&
      (await joinedAnotherBox(roots.stateDir).catch(() => true))
    )
      return databaseRefusal(roots);
    void spare?.reports?.keepSending("credentials.missing");
    return {
      kind: "resolution" as const,
      retry: undefined,
      roots,
      ...(await resolutionApp(roots, environment, requestRestart, log, spare, {
        initial: lost,
        read: settings,
      })),
    };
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

export async function resolutionApp(
  roots: FirstSetupRoots,
  environment: Readonly<Record<string, string | undefined>>,
  requestRestart?: () => void,
  log: Logger = () => {},
  spare?: SpareOption,
  settings?: {
    initial: NonNullable<Awaited<ReturnType<typeof settingsRecovery>>>;
    read: () => ReturnType<typeof settingsRecovery>;
  },
  failure?: unknown,
) {
  const host = createFirstSetupModuleHost({
    ...roots,
    environment,
    modules: ALL_MODULES,
  });
  const app = new Hono();
  mountBoxScreen(app, roots, requestProvenFromBox, listBoxIpv4, () => "not-asked", "resolution");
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
  const settingsStatus = async ({ initial, read }: NonNullable<typeof settings>) => {
    if (!("inspectionFailed" in initial)) return initial.status;
    const current = await host.resolution
      .withVenueExclusion(() => host.coordinator.run(read))
      .catch(() => undefined);
    if (!current) return initial.status;
    return { copy: current.status.copy, spare: initial.status.spare || current.status.spare };
  };
  const freeSpace = () => lowestFreeBytes([roots.stateDir, roots.venueDir], spare?.statfs);
  const logDir = spare?.logDir ?? resolveLogDir(environment, roots.stateDir);
  // A direct download can arrive before setup has checked for sales.
  let sales: boolean | undefined;
  const mayHaveSales = async () => {
    if (sales === undefined && spare?.mayRecover) await readStatus();
    return sales ?? true;
  };
  let unreadable = false;
  const state = {
    ...FRESH,
    level: "recovery" as const,
    lastFailureAt: settings ? new Date().toISOString() : null,
  };
  if (settings) state.lastErrorCode = "credentials.missing";
  let recorded = false;
  const record = (error: unknown) => {
    if (recorded || spare?.mayRecover) return;
    recorded = true;
    const at = new Date();
    const page = pageLog(logDir, () => at, log);
    const errorCode = error instanceof AppError ? error.code : (errnoOf(error) ?? null);
    if (settings || sales !== undefined) {
      page("error", "setup.inspection_failed", { errorCode, detail: failureDetail(error) });
      return;
    }
    state.lastFailureAt = at.toISOString();
    state.lastErrorCode = errorCode;
    page("info", "server.boot_started");
    page("error", "server.boot_failed", { errorCode, detail: failureDetail(error) });
  };
  if (failure !== undefined) record(failure);
  const readStatus = async () => {
    const result = await actions.recoveryStatus(freeSpace).catch((error: unknown) => {
      record(error);
      return { mayHaveSales: true, moveUnavailable: true };
    });
    sales = result.mayHaveSales;
    unreadable = "salesReadable" in result && result.salesReadable === false;
    return result;
  };
  app.get("/setup-api/first-setup/status", async (c) =>
    c.json(
      {
        claimed: true,
        resolution: true,
        ...(spare?.mayRecover && { failedStart: true }),
        ...(settings && {
          settings: {
            ...(await settingsStatus(settings)),
            reportSent: (await spare?.reports?.acceptedFor("credentials.missing")) ?? false,
          },
        }),
        ...(await readStatus()),
      },
      200,
      {
        "Cache-Control": "no-store",
      },
    ),
  );
  const actions = createFirstSetupResolutionActions({
    ...roots,
    host,
    log,
    inspectionFailed: record,
    ...(spare?.mayRecover && { mayRecover: spare.mayRecover }),
  });
  mountFirstSetupResolutionApi(app, host, log, {
    recover: actions.recover,
    ...(settings && {
      settings: (request, code) =>
        actions.settings(request, async () => {
          const current = await settings.read();
          if (!current) throw new AppError("setup.attempt_conflict", {});
          await current.restore(code);
          await spare?.settingsRestored?.();
        }),
    }),
    freeSpace,
    ...(spare === undefined ? {} : { restartDeletesLogs: () => restartDeletesLogs(spare) }),
    ...(requestRestart === undefined ? {} : { requestRestart }),
  });
  if (!spare?.mayRecover) {
    const id = "setup-" + randomUUID();
    const deps: FailureReportDeps = {
      state,
      refusedAtStart: true,
      olderLog: true,
      knownSecrets: await boxSecrets(environment, roots.stateDir, mayHaveSales),
      logDir,
      freeSpace,
      reports:
        settings && spare?.reports
          ? spare.reports
          : {
              acceptedFor: async () => false,
              detailsFor: async (code) => ({ code, unsent: true }),
            },
      log,
    };
    mountFailureReport(app, deps, id);
    app.get("/", async (c, next) => {
      if (c.req.query(REPORT_QUERY) === undefined) return next();
      const locale = boxMessageLocale(c);
      const back = new URLSearchParams({ recover: "" });
      const first = {
        title:
          sales === false
            ? START_FAILURE_CAUSE_WORDS[locale].setupStopped
            : unreadable
              ? START_FAILURE_CAUSE_WORDS[locale].dataClosed
              : RECOVERY_PAGE_WORDS[locale].heading,
        red: settings ? START_FAILURE_CAUSE_WORDS[locale].settingsFault : undefined,
      };
      const report = await reportMessage(locale, back, deps, first, requestProvenFromBox(c));
      const links = new URLSearchParams({ "from-setup": "", [REPORT_QUERY]: "" });
      c.header("Cache-Control", "no-store");
      c.header("Vary", "Accept-Language");
      return c.html(
        renderStartFailurePage(locale, report, links).replace(
          "</head>",
          `<meta name="waitron-start" content="${id}"></head>`,
        ),
      );
    });
  }
  if (!isUnset(readVariable(environment, "WAITRON_SETUP_APP_DIR")))
    mountSetupSpa(app, readVariable(environment, "WAITRON_SETUP_APP_DIR")!, log);
  return {
    app,
    mayHaveSales,
    canMove: async () => {
      const status = await actions.recoveryStatus(freeSpace);
      return !status.moveUnavailable;
    },
  };
}
