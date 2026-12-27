import { AppError } from "@waitron/shared";
import { setTimeout as delay } from "node:timers/promises";
import type { Hono, MiddlewareHandler } from "hono";
import type { CloudConnection } from "./cloud-client.js";
import { startStaffListener } from "./cloud-remote.js";
import type { ServerConfig } from "./config.js";
import type { Logger } from "./logger.js";

export function cloudStaffListener(
  config: ServerConfig,
  app: Hono,
  log: Logger,
  gates: readonly MiddlewareHandler[],
  connection: CloudConnection | undefined,
  primary: () => boolean,
) {
  let listener: ReturnType<typeof startStaffListener>;
  const practice = config.environment !== "production";
  async function outsideHostname(availability = false) {
    if (!primary() || !connection || !listener?.isListening()) return;
    const assigned = await connection
      .outsideHostname(availability && practice)
      .catch(() => undefined);
    const identity = listener?.tlsIdentity();
    if (primary() && identity && identity.expiresAt > Date.now() && identity.hostname === assigned)
      return assigned;
  }
  async function refresh(signal?: AbortSignal) {
    if (!connection || !config.staff || !primary() || signal?.aborted) return;
    if (!practice && !(await connection.outsideHostname().catch(() => undefined))) return;
    if (listener?.isListening()) return listener.checkNow();
    await listener?.close();
    if (!signal?.aborted && primary())
      listener = startStaffListener(
        config,
        app,
        log,
        async (name, path) => name === (await outsideHostname(path === "/public/availability")),
        gates,
      );
  }
  return {
    async checkOutsideDashboard(hostname: string) {
      await refresh();
      // The tunnel discovers the new socket on a two-second poll.
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt) await delay(1100);
        const response = await fetch(`https://${hostname}/`, {
          method: "HEAD",
          redirect: "error",
          signal: AbortSignal.timeout(2000),
        }).catch(() => undefined);
        if (response?.status === 200 && (await outsideHostname()) === hostname) return;
      }
      throw new AppError("cloud.tunnel_unavailable", {});
    },
    async closeOutsideListener() {
      // Practice boxes still serve menu availability here. An old reply can finish after re-enable.
      if (!practice && !(await connection?.outsideHostname())) await listener?.close();
    },
    refresh,
    outsideHostname,
    close: async () => {
      await listener?.close();
    },
  };
}
