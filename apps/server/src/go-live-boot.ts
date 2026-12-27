import "./errors.js";
import { codeOf } from "@waitron/server-kit";
import { isAppError } from "@waitron/shared";
import type { AdminShutdown } from "./admin-shutdown.js";
import type { CloudConnection } from "./cloud-client.js";
import type { BuiltLive, GoLiveRequest } from "./go-live-build.js";
import { createGoLiveKeep } from "./go-live-keep.js";
import { refuseGoLive } from "./go-live-refused.js";
import { createGoLive, type GoLiveDeps } from "./go-live.js";

export type ServerGoLiveDeps = Omit<GoLiveDeps, "cloud" | "shutdown"> & {
  /** Undefined on a box with no Cloud address. */
  cloud: Pick<CloudConnection, "status"> | undefined;
  shutdown: Pick<AdminShutdown, "status" | "stopFor" | "beginClose">;
};

type Run =
  | { status: "idle" | "running" }
  | { status: "failed"; error: { code: string; params: object } }
  | { status: "saved"; live: BuiltLive; sessionId: string };

const NO_CLOUD: GoLiveDeps["cloud"] = {
  status: async () => ({ state: "not_connected", code: "" }),
};

/** Go live as this server runs it: started by a request, which does not wait for it. */
export function createServerGoLive(deps: ServerGoLiveDeps) {
  const { config, shutdown, log } = deps;
  const goLive = createGoLive({ ...deps, cloud: deps.cloud ?? NO_CLOUD });
  const keep = createGoLiveKeep(config, log);
  let run: Run = { status: "idle" };
  return {
    start(request: GoLiveRequest): void {
      if (run.status === "running" || run.status === "saved") refuseGoLive("running");
      run = { status: "running" };
      void goLive.run(request, keep).then(
        (live) => {
          run = { status: "saved", live, sessionId: request.sessionId };
          log("info", "go_live.saved");
        },
        (error: unknown) => {
          const { code, params } = isAppError(error)
            ? error
            : { code: "server.internal", params: {} };
          run = { status: "failed", error: { code, params } };
          const { reason } = params as { reason?: unknown };
          log("warn", "go_live.failed", { errorCode: codeOf(error), reason });
        },
      );
    },
    /** `shutdown` is not idle while practice is stopped: a failed run whose undoing failed too
     * leaves it so. */
    view: () => ({
      status: run.status,
      ...(run.status === "failed" ? { error: run.error } : {}),
      shutdown: shutdown.status(),
    }),
    /** The live restaurant once it is saved, with its recovery pack: only for `sessionId`. */
    saved: () => (run.status === "saved" ? run : undefined),
    close(): Promise<void> {
      // A run cut short by a closing server leaves the stop as it is.
      shutdown.beginClose();
      return goLive.close();
    },
  };
}

export type ServerGoLive = ReturnType<typeof createServerGoLive>;
