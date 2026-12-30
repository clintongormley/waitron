import "./errors.js";
import { join } from "node:path";
import { GO_LIVE_DIR, SETUP_CLOCK_STEP_FILE } from "@waitron/store";
import { removeFileDurable } from "./fs-atomic.js";
import { codeOf } from "@waitron/server-kit";
import { AppError, isAppError, seriesCodesWith } from "@waitron/shared";
import type { AdminShutdown, GoLiveStop } from "./admin-shutdown.js";
import type { CloudConnection } from "./cloud-client.js";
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
  GoLiveRefusalDeps & {
    cloud: Pick<CloudConnection, "startGoLive" | "sameTaxId">;
    shutdown: Pick<AdminShutdown, "status" | "stopFor">;
  };

export const NO_CLOUD: GoLiveDeps["cloud"] = {
  status: async () => ({ state: "not_connected", code: "" }),
  sameTaxId: async () => undefined,
  startGoLive: async () => {
    throw new AppError("cloud.not_configured", {});
  },
};

/** `before` is practice at the press, and with `letters` the only business details live is made
 * from. `letters` is what the page showed live's invoice numbers to start with, `""` for none. */
export type GoLiveRun = Omit<GoLiveRequest, "venue"> & { before: PracticeDetails; letters: string };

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
    const registration = await assertMayGoLive(runDeps, request.personId, closing.signal);
    if (registration) {
      const { letters } = request;
      const others = await deps.cloud.sameTaxId(
        request.before.venue.taxId,
        letters,
        closing.signal,
      );
      closing.signal.throwIfAborted();
      const taken = others?.find((other) => other.letters === letters);
      if (taken) refuseGoLive({ reason: "letters_taken", displayName: taken.name, letters });
    }
    let prepared: PreparedLive | undefined;
    let stop: GoLiveStop | undefined;
    try {
      // The press has refused a practice with an address field missing.
      const practiceVenue = request.before.venue as GoLiveRequest["venue"];
      const venue = { ...practiceVenue, ...seriesCodesWith(practiceVenue, request.letters) };
      const live = (prepared = await prepareLive(runDeps, { ...request, venue }, closing.signal));
      const { country, legalName, taxId } = venue;
      const connection =
        registration &&
        (await deps.cloud.startGoLive(
          {
            registration,
            nodeId: live.nodeId,
            confirmedBy: request.personId,
            business: { country, legalName, taxId },
          },
          closing.signal,
        ));
      let built!: BuiltLive;
      stop = shutdown.stopFor({
        async check(signal) {
          const current = await assertMayGoLive(runDeps, request.personId, signal);
          if (
            current?.installationId !== registration?.installationId ||
            current?.venueId !== registration?.venueId
          )
            throw new AppError("cloud.registration_conflict", {});
          await assertDetailsUnchanged(deps, request.before);
          signal.throwIfAborted();
          if (
            connection &&
            (!connection.view || Date.parse(connection.view.expiresAt) <= Date.now())
          )
            throw new AppError("cloud.unavailable", {});
          built = await live.finish(connection);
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
