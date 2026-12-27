import { SECRETS_ENV_FILE, TLS_DIR } from "@waitron/store";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { AppError, readVariable } from "@waitron/shared";
import { startLandingListener, type LandingListenerConfig } from "./landing-listener.js";
import { BOX_HOSTNAME, BOX_LEAF_HOSTNAMES } from "./box-name.js";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { inspectBoxTls } from "./box-tls-repair.js";
import { mountConnectionBootstrap, type ConnectionBootstrapDeps } from "./connection-bootstrap.js";
import { listBoxIpv4, parseBoxAddresses } from "./box-reach.js";
import {
  DEFAULT_HTTP_HOST,
  DEFAULT_HTTP_LANDING_PORT,
  DEFAULT_HTTP_PORT,
  MAX_HTTP_PORT,
} from "./config.js";
import { isUnset } from "./env-value.js";
import type { Logger } from "./logger.js";
import { buildServeOptions, type TlsFiles } from "./tls.js";
import { mintedBoxLeaf, tightenTlsDir } from "./box-secrets.js";
import { errnoOf } from "./errno.js";
import { mountDiscovery } from "./discovery-api.js";
import { mountDeclarationPages } from "./declaration-pages.js";
import { isLoopbackHost } from "./primary-url.js";
import "./errors.js";

/** Existence-only candidate; `serveRecovery` validates before exposing the protected app. */
export function recoveryTlsFiles(stateDir: string): TlsFiles | undefined {
  return mintedBoxLeaf(stateDir);
}

export interface RecoveryServeOptions {
  stateDir: string;
  port: number;
  httpHost?: string;
  log: Logger;
  /** The plain-HTTP trust/landing listener's config. Omitted → no landing listener. */
  landing?: LandingListenerConfig;
  /** Defaults to the real `startLandingListener`. */
  startLanding?: (
    config: LandingListenerConfig,
    log: Logger,
  ) => { close(): Promise<void> } | undefined;
  /** Defaults to the real `tightenTlsDir`. */
  tightenTls?: (stateDir: string) => Promise<void>;
  onRepaired?: () => Promise<void>;
  bootstrapOnly?: boolean;
  operatorTls?: boolean;
  freeSpace?: () => Promise<number | null>;
  notSetUp?: boolean;
}

export function connectionDepsFor(
  opts: RecoveryServeOptions,
  listenerPort: number,
): ConnectionBootstrapDeps {
  const ips =
    opts.landing?.boxAddresses ??
    (opts.httpHost !== undefined && isLoopbackHost(opts.httpHost) ? [] : listBoxIpv4());
  const hosts = [...BOX_LEAF_HOSTNAMES, "127.0.0.1", ...ips];
  const origin = (scheme: string, hostname: string, port: number) =>
    new URL(`${scheme}://${hostname}:${port}`).origin;
  return {
    stateDir: opts.stateDir,
    hostnames: BOX_LEAF_HOSTNAMES,
    listIpv4: () => ips,
    now: () => new Date(),
    origins: hosts.map((host) => origin("http", host, listenerPort)),
    reachUrls: (opts.httpHost !== undefined && isLoopbackHost(opts.httpHost)
      ? [opts.httpHost]
      : hosts
    ).map((host) => origin("https", host, opts.port)),
    continuationRequired: opts.bootstrapOnly,
    freeSpace: opts.freeSpace,
    onRepaired: opts.onRepaired ?? (async () => {}),
    log: opts.log,
    repairAllowed: opts.operatorTls !== true,
    notSetUp: opts.notSetUp,
  };
}

export async function needsConnectionBootstrap(
  opts: RecoveryServeOptions,
  env: NodeJS.ProcessEnv,
): Promise<boolean> {
  if (
    !isUnset(readVariable(env, "WAITRON_TLS_CERT_FILE")) ||
    !isUnset(readVariable(env, "WAITRON_TLS_KEY_FILE"))
  )
    return false;
  let retained = false;
  for (const path of [join(opts.stateDir, TLS_DIR), join(opts.stateDir, SECRETS_ENV_FILE)]) {
    try {
      await lstat(path);
      retained = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return true;
    }
  }
  return (
    retained &&
    (
      await inspectBoxTls(connectionDepsFor(opts, opts.port), {
        allowLinkedTlsDirectory: true,
        requireCurrentAddresses: false,
      })
    ).state !== "healthy"
  );
}

/** Unusable box TLS admits only public connection routes and `/legal/*`, never the supplied recovery app. */
export async function serveRecovery(
  app: Hono & { startRetry?: () => () => void },
  opts: RecoveryServeOptions,
): Promise<ReturnType<typeof serve>> {
  // Logged rather than thrown, as at a trading start: a certificate folder left readable is no
  // reason to take the recovery page down.
  try {
    await (opts.tightenTls ?? tightenTlsDir)(opts.stateDir);
  } catch (error: unknown) {
    opts.log("warn", "tls.tighten_failed", { errno: errnoOf(error) });
  }
  const connection = connectionDepsFor(opts, opts.port);
  const bootstrap =
    opts.bootstrapOnly === true ||
    (
      await inspectBoxTls(connection, {
        allowLinkedTlsDirectory: true,
        requireCurrentAddresses: false,
      })
    ).state !== "healthy";
  return new Promise((resolve, reject) => {
    const tls = bootstrap ? undefined : recoveryTlsFiles(opts.stateDir);
    const surface = new Hono();
    mountDeclarationPages(surface, {}, opts.log);
    if (bootstrap) mountConnectionBootstrap(surface, connection);
    else
      mountDiscovery(
        surface,
        {
          stateDir: opts.stateDir,
          hostname:
            opts.httpHost !== undefined && isLoopbackHost(opts.httpHost)
              ? opts.httpHost
              : BOX_HOSTNAME,
          port: opts.port,
          secure: tls !== undefined,
          listIpv4: () =>
            opts.httpHost !== undefined && isLoopbackHost(opts.httpHost)
              ? []
              : (opts.landing?.boxAddresses ?? listBoxIpv4()),
          discoveryEnabled: false,
          notSetUp: opts.notSetUp,
          connectionHostnames: BOX_LEAF_HOSTNAMES,
          onConnectionRepaired: opts.onRepaired,
        },
        opts.log,
      );
    if (!bootstrap) surface.route("/", app);
    const server = serve(
      buildServeOptions(
        { fetch: surface.fetch, port: opts.port, hostname: opts.httpHost ?? DEFAULT_HTTP_HOST },
        tls,
      ),
      (info) => {
        if (!bootstrap && app.startRetry) server.once("close", app.startRetry());
        connection.origins = connectionDepsFor(opts, info.port).origins;
        opts.log("warn", "recovery.listening", { port: info.port, tls: tls !== undefined });
        // Best-effort: `startLandingListener` logs its own bind failure rather than throwing, so an
        // unbindable landing page never takes the recovery page down.
        const startLanding = opts.startLanding ?? startLandingListener;
        const landing = opts.landing
          ? startLanding(
              bootstrap
                ? { ...opts.landing, connection: connectionDepsFor(opts, opts.landing.landingPort) }
                : { ...opts.landing, notSetUp: opts.notSetUp },
              opts.log,
            )
          : undefined;
        if (landing !== undefined) {
          server.on("close", () => void landing.close().catch(() => {}));
        }
        resolve(server);
      },
    );
    server.on("error", (error: NodeJS.ErrnoException) => {
      reject(new AppError("server.listen_failed", { port: opts.port, code: error.code ?? "" }));
    });
  });
}

/**
 * The landing listener's config for the recovery path, built from env reads that never throw:
 * recovery never runs `loadConfig`, because a broken config is what lands a box here. `tls` is
 * always undefined because recovery presents only the box's own minted leaf, never an operator
 * certificate.
 */
export function landingConfigFrom(
  env: NodeJS.ProcessEnv,
  stateDir: string,
  httpPort: number,
): LandingListenerConfig {
  let boxAddresses: string[] | undefined;
  try {
    boxAddresses = parseBoxAddresses(readVariable(env, "WAITRON_BOX_ADDRESSES"));
  } catch {
    // A malformed WAITRON_BOX_ADDRESSES must not crash recovery; fall back to enumerating interfaces.
    boxAddresses = undefined;
  }
  const raw = readVariable(env, "WAITRON_HTTP_LANDING_PORT");
  const httpHost = readVariable(env, "WAITRON_HTTP_HOST");
  // `0` is kept, unlike in `httpPortFrom`: it disables the listener.
  const landingPort = isUnset(raw) ? DEFAULT_HTTP_LANDING_PORT : Number.parseInt(raw, 10);
  return {
    landingPort:
      Number.isInteger(landingPort) && landingPort >= 0 && landingPort <= MAX_HTTP_PORT
        ? landingPort
        : DEFAULT_HTTP_LANDING_PORT,
    httpHost: isUnset(httpHost) ? DEFAULT_HTTP_HOST : httpHost,
    stateDir,
    httpPort,
    boxAddresses,
    tls: undefined,
  };
}

/**
 * `WAITRON_HTTP_PORT`, or the default — resolved here rather than through `loadConfig`, whose throw
 * on a broken config would take the page down with it. Zero is refused because to `listen` it means
 * "any free port", which puts the page somewhere the operator cannot find it.
 */
export function httpPortFrom(env: NodeJS.ProcessEnv): number {
  const port = Number.parseInt(readVariable(env, "WAITRON_HTTP_PORT") ?? "", 10);
  return Number.isInteger(port) && port > 0 && port <= MAX_HTTP_PORT ? port : DEFAULT_HTTP_PORT;
}
