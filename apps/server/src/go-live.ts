import "./errors.js";
import { join } from "node:path";
import { GO_LIVE_DIR, SETUP_CLOCK_STEP_FILE } from "@waitron/store";
import { removeFileDurable } from "./fs-atomic.js";
import { codeOf } from "@waitron/server-kit";
import { AppError, isAppError } from "@waitron/shared";
import type { AdminShutdown, GoLiveStop } from "./admin-shutdown.js";
import { errnoOf } from "./errno.js";
import {
  prepareLive,
  type BuiltLive,
  type GoLiveRequest,
  type LiveBuildDeps,
  type PreparedLive,
} from "./go-live-build.js";
import { discardLive } from "./go-live-discard.js";
import {
  assertDetailsUnchanged,
  assertMayGoLive,
  type GoLiveRefusalDeps,
  type PracticeDetails,
} from "./go-live-refusals.js";
import { refuseGoLive } from "./go-live-refused.js";

export type GoLiveDeps = LiveBuildDeps &
  GoLiveRefusalDeps & { shutdown: Pick<AdminShutdown, "status" | "stopFor"> };

/** `before` is practice at the press, and the only business details live is made from. */
export type GoLiveRun = Omit<GoLiveRequest, "venue"> & { before: PracticeDetails };

export interface GoLiveKeep {
  /** Practice stays stopped once this is done. */
  save(built: BuiltLive): Promise<void>;
  /** Undoes `save`, which may not have begun, and may be asked again. */
  clear(): Promise<void>;
}

/** Makes a live restaurant beside practice, one run at a time. */
export function createGoLive(deps: GoLiveDeps) {
  const { practice, config, shutdown, log } = deps;
  const closing = new AbortController();
  let running: Promise<BuiltLive> | undefined;

  const discard = () =>
    discardLive({ ...deps, practice: practice.venue, stateDir: config.stateDir });

  async function undo(prepared?: PreparedLive, stop?: GoLiveStop): Promise<void> {
    try {
      await stop?.cancel();
    } finally {
      await prepared?.close();
    }
    if (stop === undefined) await discard();
  }

  async function make(
    request: GoLiveRun,
    keep: GoLiveKeep,
    confirmedTime?: () => number | undefined,
  ): Promise<BuiltLive> {
    const runDeps = { ...deps, confirmedTime };
    if (shutdown.status().phase !== "idle") throw new AppError("box.shutdown_in_progress", {});
    await assertMayGoLive(runDeps, request.personId);
    let prepared: PreparedLive | undefined;
    let stop: GoLiveStop | undefined;
    try {
      // The press has refused a practice with an address field missing.
      const venue = request.before.venue as GoLiveRequest["venue"];
      const live = (prepared = await prepareLive(runDeps, { ...request, venue }, closing.signal));
      let built!: BuiltLive;
      stop = shutdown.stopFor({
        async check(signal) {
          await assertMayGoLive(runDeps, request.personId);
          await assertDetailsUnchanged(deps, request.before);
          signal.throwIfAborted();
          built = await live.finish();
        },
        save: () => keep.save(built),
        // Cancelling the stop, on the shutdown page or the Go live page, runs this again after a failure.
        async clear() {
          // First, because what it removes may still name the folder.
          await keep.clear();
          await live.close();
          await discard();
        },
      });
      const ended = await stop.done;
      if (ended.result === "failed") throw ended.error;
      if (ended.result === "cancelled") {
        if (!closing.signal.aborted)
          await removeFileDurable(join(config.stateDir, GO_LIVE_DIR, SETUP_CLOCK_STEP_FILE));
        refuseGoLive("cancelled");
      }
      return built;
    } catch (error) {
      await undo(prepared, stop).catch((failure: unknown) =>
        log("warn", "go_live.undo_failed", {
          errorCode: errnoOf(failure) ?? codeOf(failure),
          logReason: isAppError(failure) ? failure.reason : undefined,
        }),
      );
      throw error;
    }
  }

  return {
    async run(
      request: GoLiveRun,
      keep: GoLiveKeep,
      confirmedTime?: () => number | undefined,
    ): Promise<BuiltLive> {
      if (running !== undefined) refuseGoLive("running");
      running = make(request, keep, confirmedTime).finally(() => (running = undefined));
      return running;
    },
    /** Ends a run that is still waiting, and waits for any run to end. */
    async close(): Promise<void> {
      closing.abort();
      await running?.catch(() => {});
    },
  };
}
