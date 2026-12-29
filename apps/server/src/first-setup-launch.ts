import { readVariable } from "@waitron/shared";
import { venueDirOf } from "@waitron/store";
import { Hono } from "hono";
import { resolveLogDir } from "@waitron/db";
import { DEFAULT_STATE_ROOT, startServer } from "./boot.js";
import { DEFAULT_HTTP_HOST, resolveConfigDir } from "./config.js";
import { keyRingVariables, loadBoxEnv } from "./box-env.js";
import { boxSecrets } from "./recovery-secrets.js";
import { finishTlsInstall } from "./box-tls-install.js";
import { isUnset } from "./env-value.js";
import { pageLog } from "./node-entry-failure-log.js";
import { createLogger } from "./logger.js";
import { resolveFirstSetupEntry } from "./first-setup-entry.js";
import {
  httpPortFrom,
  landingConfigFrom,
  needsConnectionBootstrap,
  serveRecovery,
  type RecoveryServeOptions,
} from "./recovery-listener.js";
import { closeListener } from "./close-listener.js";
import { readRecoveryState, refusedAtStart } from "./recovery-state.js";
import { recoveryApp } from "./recovery-surface.js";
import { lowestFreeBytes } from "./start-space.js";
import { readPreviousStop } from "./stop-mark.js";
import type { ShutdownTarget } from "./run-server.js";

export async function startServerOrFirstSetupResolution(
  env: NodeJS.ProcessEnv,
  // Empty for `bin.ts`, the dev stack's entry: `dev-server.mjs` loads `secrets.env` into the
  // process environment, so passing that here would count the file's own vault key as an
  // environment key and refuse a spare join. A vault key the developer's shell exports still
  // reaches a trading start, which reads `env`, but not setup, which reads `base`.
  base: NodeJS.ProcessEnv = {},
  seams: {
    startServer?: (
      env: NodeJS.ProcessEnv,
      base: NodeJS.ProcessEnv,
    ) => Promise<ShutdownTarget & { fullyStarted?: Promise<void> }>;
    serveResolution?: (
      app: Hono,
      options: RecoveryServeOptions,
    ) => Promise<{ close(): Promise<void> }>;
    requestRestart?: () => void;
  } = {},
): Promise<
  ShutdownTarget & {
    /**
     * Rejects with the failure of a normal start, from this call or a relaunch after a repair, that
     * answered while it waited for its peers and then failed; it never resolves.
     */
    failedLater: Promise<never>;
  }
> {
  const stateDir = resolveConfigDir(readVariable(env, "WAITRON_STATE_DIR"), DEFAULT_STATE_ROOT);
  const venueDir = venueDirOf(env, stateDir);
  const log = createLogger(
    (line) => process.stdout.write(line),
    () => new Date(),
  );
  let active: ShutdownTarget;
  let lateFailure: (error: unknown) => void = () => {};
  const failedLater = new Promise<never>((_, reject) => (lateFailure = reject));
  // Only keeps a caller that never reads it from an unhandled rejection.
  failedLater.catch(() => {});
  // A relaunch's start is watched too: the caller read the handle once, before any relaunch.
  const watched = (server: ShutdownTarget & { fullyStarted?: Promise<void> }) => {
    server.fullyStarted?.catch(lateFailure);
    return server;
  };
  let closed = false;
  let transition: Promise<void> | undefined;
  let lastOptions: RecoveryServeOptions;
  const listen = async (app: Hono, options: RecoveryServeOptions) => {
    if (seams.serveResolution !== undefined) return seams.serveResolution(app, options);
    const listener = await serveRecovery(app, options);
    return { close: () => closeListener(listener) };
  };
  const onRepaired = async () => {
    if (closed) return;
    if (seams.requestRestart !== undefined) {
      seams.requestRestart();
      return;
    }
    if (transition !== undefined) return transition;
    transition = (async () => {
      await active.close();
      if (closed) return;
      try {
        active = watched(await launch());
      } catch {
        active = await listen(new Hono(), { ...lastOptions, bootstrapOnly: true });
        throw new Error("Connection continuation failed");
      }
    })();
    try {
      await transition;
    } finally {
      transition = undefined;
    }
  };
  const requestRestart = seams.requestRestart ?? (() => process.kill(process.pid, "SIGTERM"));
  const launch = async (): Promise<ShutdownTarget & { fullyStarted?: Promise<void> }> => {
    const previousStop = await readPreviousStop({ stateDir, venueDir }, log);
    const start = seams.startServer ?? ((env, base) => startServer(env, base, { previousStop }));
    const admission = await resolveFirstSetupEntry(
      { stateDir, venueDir },
      env,
      requestRestart,
      log,
    );
    await finishTlsInstall(admission.roots.stateDir);
    const effectiveEnv = await loadBoxEnv(env, admission.roots.stateDir);
    const port = httpPortFrom(effectiveEnv);
    const options: RecoveryServeOptions = {
      stateDir: admission.roots.stateDir,
      freeSpace: () => lowestFreeBytes([admission.roots.stateDir, admission.roots.venueDir]),
      port,
      log,
      httpHost: isUnset(readVariable(effectiveEnv, "WAITRON_HTTP_HOST"))
        ? DEFAULT_HTTP_HOST
        : readVariable(effectiveEnv, "WAITRON_HTTP_HOST"),
      landing: landingConfigFrom(effectiveEnv, admission.roots.stateDir, port),
      onRepaired,
      operatorTls:
        !isUnset(readVariable(effectiveEnv, "WAITRON_TLS_CERT_FILE")) ||
        !isUnset(readVariable(effectiveEnv, "WAITRON_TLS_KEY_FILE")),
      notSetUp: isUnset(readVariable(effectiveEnv, "WAITRON_NODE_ID")),
    };
    lastOptions = options;
    if (await needsConnectionBootstrap(options, effectiveEnv))
      return listen(new Hono(), { ...options, bootstrapOnly: true });
    if (admission.kind === "normal")
      return admission.run(async () => {
        if (admission.roots.stateDir === stateDir && admission.roots.venueDir === venueDir)
          return start(env, base);
        const selectedBase = {
          ...env,
          WAITRON_STATE_DIR: admission.roots.stateDir,
          WAITRON_VENUE_DIR: admission.roots.venueDir,
        };
        const selectedEnv = await loadBoxEnv(selectedBase, admission.roots.stateDir);
        return start(selectedEnv, selectedBase);
      });
    if (admission.kind === "refused") {
      log("warn", "recovery.serving_refused_start", {
        errorCode: admission.code,
        reason: admission.error.reason ?? null,
        surveyReason: admission.explained ?? null,
      });
      const logDir = resolveLogDir(env, admission.roots.stateDir);
      return listen(
        recoveryApp({
          state: refusedAtStart(
            await readRecoveryState(admission.roots.stateDir),
            admission.code,
            new Date(),
          ),
          refusedAtStart: true,
          box: { roots: admission.roots, baseEnv: env },
          logDir,
          knownSecrets: await boxSecrets(env, admission.roots.stateDir),
          onRetry: async () => {
            requestRestart();
          },
          log,
          ...(admission.survey === undefined
            ? {}
            : {
                startAgain: {
                  reportLog: pageLog(logDir, () => new Date(), log),
                  roots: admission.roots,
                  survey: admission.survey,
                  environmentKeys: keyRingVariables(env),
                  onFinished: async () => {
                    requestRestart();
                  },
                },
              }),
        }),
        options,
      );
    }
    return listen(admission.app, options);
  };
  active = watched(await launch());
  return {
    failedLater,
    markRestart: async () => active.markRestart?.(),
    close: async () => {
      closed = true;
      await transition?.catch(() => {});
      await active.close();
    },
  };
}
