import "./errors.js";
import type { ServerResponse } from "node:http";
import { codeOf } from "@waitron/server-kit";
import { isAppError } from "@waitron/shared";
import type { AdminShutdown } from "./admin-shutdown.js";
import type { CloudConnection } from "./cloud-client.js";
import { errnoOf } from "./errno.js";
import type { BuiltLive, GoLiveRequest } from "./go-live-build.js";
import { createGoLiveKeep } from "./go-live-keep.js";
import { removePackNote } from "./go-live-pack-note.js";
import { refuseGoLive } from "./go-live-refused.js";
import { createGoLive, type GoLiveDeps } from "./go-live.js";
import { restartAfterResponse } from "./restart-after-response.js";

export type ServerGoLiveDeps = Omit<GoLiveDeps, "cloud" | "shutdown"> & {
  /** Undefined on a box with no Cloud address. */
  cloud: Pick<CloudConnection, "status"> | undefined;
  shutdown: Pick<AdminShutdown, "status" | "stopFor" | "beginClose">;
  restart: () => void;
  /** How long the pack waits to be asked for, and then its download to end. */
  packWaitMs?: number;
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
  const { config, shutdown, log, packWaitMs = 30_000 } = deps;
  const goLive = createGoLive({ ...deps, cloud: deps.cloud ?? NO_CLOUD });
  const keep = createGoLiveKeep(config, log);
  let run: Run = { status: "idle" };
  let restarting = false;
  let timer: NodeJS.Timeout | undefined;
  const restartOnce = () => {
    clearTimeout(timer);
    if (restarting) return;
    restarting = true;
    deps.restart();
  };
  const restartLater = () => {
    clearTimeout(timer);
    if (restarting) return;
    timer = setTimeout(() => restartAfterResponse(undefined, restartOnce, log), packWaitMs);
  };
  return {
    start(request: GoLiveRequest): void {
      if (run.status === "running" || run.status === "saved") refuseGoLive("running");
      run = { status: "running" };
      void goLive.run(request, keep).then(
        (live) => {
          run = { status: "saved", live, sessionId: request.sessionId };
          log("info", "go_live.saved");
          restartLater();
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
    /** The recovery pack, once, for the sign-in that started the run. The server restarts when
     * `outgoing`, its answer, is over. */
    handOutPack(sessionId: string, outgoing: ServerResponse | undefined) {
      const pack =
        run.status === "saved" && run.sessionId === sessionId ? run.live.pack : undefined;
      if (run.status !== "saved" || pack === undefined) refuseGoLive("no_pack");
      run = { ...run, live: { ...run.live, pack: undefined } };
      restartLater();
      const over = async () => {
        // A connection that closed early leaves the note, and live says that nobody has the pack.
        if (outgoing?.writableFinished)
          await removePackNote(config.stateDir).catch((error: unknown) =>
            log("warn", "go_live.pack_note_kept", { errorCode: errnoOf(error) ?? codeOf(error) }),
          );
        restartOnce();
      };
      restartAfterResponse(outgoing, over, log);
      return pack;
    },
    close(): Promise<void> {
      restarting = true;
      clearTimeout(timer);
      // A run cut short by a closing server leaves the stop as it is. A start that fails once it
      // listens closes Go live before the shutdown.
      shutdown.beginClose();
      return goLive.close();
    },
  };
}

export type ServerGoLive = ReturnType<typeof createServerGoLive>;
