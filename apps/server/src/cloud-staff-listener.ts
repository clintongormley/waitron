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
    refresh,
    outsideHostname,
    close: async () => {
      await listener?.close();
    },
  };
}
