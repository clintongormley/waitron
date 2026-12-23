import { Server as HttpsServer } from "node:https";
import { serve } from "@hono/node-server";
import type { Hono } from "hono";
import { AppError } from "@waitron/shared";
import type { StartedServer } from "./boot.js";
import { closeAll } from "./close-all.js";
import { closeListener } from "./close-listener.js";
import type { ServerConfig } from "./config.js";
import type { HealthState } from "./health.js";
import { createLogger, type Logger } from "./logger.js";
import type { MdnsResponder } from "./mdns.js";
import { buildServeOptions, watchTlsFiles } from "./tls.js";
import { resolveTradingTls } from "./trading-tls.js";
import "./errors.js";

/** The mode-specific half of `close()` (see `makeStartedServer`). */
export interface BootTeardown {
  stopWork: () => Promise<void>;
  /**
   * Waits for the token writes of the password resets the management API answered and for their
   * emails' mail-settings reads, not for the sends.
   */
  settleRequests: () => Promise<void>;
  closePools: () => Promise<void>;
}

const listenerBindFailures = new WeakMap<ReturnType<typeof serve>, Error>();

/**
 * Bind the one HTTP listener and wire its listen-failure handler. Called LAST in each branch, so the
 * mounted app is complete before it binds.
 */
export function startListening(
  config: ServerConfig,
  app: Hono,
  now: () => Date,
  log: Logger,
): ReturnType<typeof serve> {
  let bound = false;
  // "listening" is logged from `serve`'s `listeningListener`, not after this call: the socket binds
  // asynchronously, after `serve()` has returned.
  const server = serve(
    buildServeOptions(
      { fetch: app.fetch, port: config.httpPort, hostname: config.httpHost },
      config.tls,
    ),
    (info) => {
      bound = true;
      log("info", "server.listening", { port: info.port, environment: config.environment });
    },
  );
  // A bind failure arrives here AFTER `startServer` has returned, so unlike every other boot failure
  // it cannot escape as a rejection; logging and exiting here keeps the same fail-loud posture.
  // `bound` keeps a later, unrelated 'error' on a healthy listener from exiting the process as a
  // bind failure.
  server.on("error", (error: NodeJS.ErrnoException) => {
    /* v8 ignore start */
    if (bound) return;
    /* v8 ignore stop */
    listenerBindFailures.set(server, error);
    const failure = new AppError("server.listen_failed", {
      port: config.httpPort,
      // `code` is optional on the error TYPE; the fallback is type-required.
      /* v8 ignore start */
      code: error.code ?? "unknown",
      /* v8 ignore stop */
    });
    // Exit from the write's completion callback: on a pipe stdout writes are asynchronous, so exiting
    // straight after `log(...)` can drop the line. `process.exitCode` alone is not enough while the
    // background loop keeps the process alive.
    createLogger((line) => process.stdout.write(line, () => process.exit(1)), now)(
      "error",
      failure.code,
      failure.params,
    );
  });
  if (config.tls && server instanceof HttpsServer) {
    watchTlsFiles(server, config.tls, new URL(config.managementOrigin).hostname, () =>
      log("error", "cloud.certificate_reload_failed"),
    );
  }
  return server;
}

/** Bind a TRADING listener over the box's own minted leaf: an operator `WAITRON_TLS_*` still wins,
 * and a leaf-less box keeps plain HTTP. Every trading bind goes through here so none can fall back to
 * plain HTTP and break phones that already trust the leaf. The setup bind uses the secrets it has
 * just ensured instead. */
export function startTradingListener(
  config: ServerConfig,
  app: Hono,
  now: () => Date,
  log: Logger,
): ReturnType<typeof serve> {
  return startListening({ ...config, tls: resolveTradingTls(config) }, app, now, log);
}

/**
 * The `StartedServer` every mode returns, with the shared `close()` sequence written once. `close()`
 * is idempotent, and stops advertising `waitron.local` before anything else comes apart.
 */
export function makeStartedServer(
  server: ReturnType<typeof serve>,
  health: HealthState,
  log: Logger,
  teardown: BootTeardown,
  mdns: Pick<MdnsResponder, "stop">,
  landing: { close(): Promise<void> } | undefined,
  promoteMirrorToPrimary?: StartedServer["promoteMirrorToPrimary"],
): StartedServer {
  // Checked and set before the first `await`, so a second concurrent `close()` returns at once
  // rather than repeating the sequence; it does not wait for the first to finish.
  let closed = false;
  return {
    health,
    ...(promoteMirrorToPrimary === undefined ? {} : { promoteMirrorToPrimary }),
    close: async () => {
      if (closed) return;
      closed = true;
      await mdns.stop().catch(() => {});
      await closeAll([
        teardown.stopWork,
        // closeListener drops idle keep-alive sockets (then all, after a grace) so this resolves —
        // Node's server.close() otherwise waits forever on the setup page's poll connection.
        async () => {
          await closeListener(server);
          const failure = listenerBindFailures.get(server);
          if (failure !== undefined) throw failure;
        },
        teardown.settleRequests,
        () => landing?.close().catch(() => {}),
        teardown.closePools,
      ]);
      log("info", "server.stopped");
    },
  };
}
