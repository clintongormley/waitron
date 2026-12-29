import "./errors.js";
import { join } from "node:path";
import { SETUP_CLOCK_STEP_FILE, GO_LIVE_DIR } from "@waitron/store";
import { writeFileDurable, mkdirDurable } from "./fs-atomic.js";
import {
  appendClockStep,
  noteEntry,
  readSetupClockSteps,
  type SetupClockStep,
} from "./setup-clock-set.js";
import type { clockCorrection } from "./clock-correction.js";
import { goLiveClock } from "./go-live-clock.js";
import type { BootReading } from "./boot-reader.js";
import type { ServerResponse } from "node:http";
import type { FiscalCertificateSeat } from "@waitron/fiscal";
import { codeOf } from "@waitron/server-kit";
import {
  AppError,
  diskFullIn,
  firstCodeInCauseChain,
  isAppError,
  steadyNow,
} from "@waitron/shared";
import type { AdminShutdown } from "./admin-shutdown.js";
import type { CloudConnection } from "./cloud-client.js";
import { errnoOf } from "./errno.js";
import { nameOf } from "./fiscal-certificate-api.js";
import type { BuiltLive } from "./go-live-build.js";
import { createGoLiveKeep } from "./go-live-keep.js";
import { removePackNote } from "./go-live-pack-note.js";
import {
  assertMayOpen,
  beforeClockCheck,
  assertPreparation,
  checkedForLive,
  readDetails,
  stripeOn,
  tooLittleSpace,
} from "./go-live-refusals.js";
import { refuseGoLive } from "./go-live-refused.js";
import { createGoLive, type GoLiveDeps, type GoLiveRun } from "./go-live.js";
import { restartAfterResponse } from "./restart-after-response.js";

export type ServerGoLiveDeps = Omit<GoLiveDeps, "cloud" | "shutdown" | "onWait"> & {
  /** Undefined on a box with no Cloud address. */
  cloud: Pick<CloudConnection, "status"> | undefined;
  /** Undefined where the tax agency takes no certificate. */
  certificate: Pick<FiscalCertificateSeat, "read"> | undefined;
  shutdown: Pick<AdminShutdown, "status" | "stopFor">;
  readBoot: () => BootReading;
  correction: Pick<ReturnType<typeof clockCorrection>, "set" | "steps">;
  restart: () => void;
  /** How long the page has to say that it holds the pack. */
  packWaitMs?: number;
};

type Run =
  | { status: "idle" | "running" }
  | { status: "failed"; error: { code: string; params: object } }
  | { status: "saved"; pack: BuiltLive["pack"]; sessionId: string };

const NO_CLOUD: GoLiveDeps["cloud"] = {
  status: async () => ({ state: "not_connected", code: "" }),
};

const diskIsFull = (error: unknown) =>
  diskFullIn(error) || firstCodeInCauseChain(error, (code) => code === "ENOSPC") !== null;

/** Go live as this server runs it: started by a request, which does not wait for it. */
export function createServerGoLive(deps: ServerGoLiveDeps) {
  const { config, shutdown, log, packWaitMs = 30_000 } = deps;
  const cloud = deps.cloud ?? NO_CLOUD;
  const steady = deps.testClock?.monotonic ?? steadyNow;
  const clock = goLiveClock(steady, deps.testClock?.wall ?? Date.now, deps.readBoot);
  let waitEnds: number | undefined;
  const goLive = createGoLive({
    ...{ ...deps, cloud },
    onWait: (remainingMs) =>
      (waitEnds = remainingMs === undefined ? undefined : steady() + remainingMs),
  });
  const saved = createGoLiveKeep(config, log);
  const folder = join(config.stateDir, GO_LIVE_DIR);
  let pending: SetupClockStep | undefined;
  let writing: Promise<boolean> | undefined;
  async function writeStep(step: SetupClockStep) {
    try {
      await mkdirDurable(folder, 0o700);
      await appendClockStep(folder, step);
      pending = undefined;
      return true;
    } catch (error) {
      log("warn", "go_live.clock_note_failed", { errorCode: errnoOf(error) ?? codeOf(error) });
      return false;
    } finally {
      writing = undefined;
    }
  }
  function flushStep() {
    return pending ? (writing ??= writeStep(pending)) : true;
  }
  async function requireStep() {
    if (await flushStep()) {
      try {
        const steps = await readSetupClockSteps(folder);
        if (steps === null || Array.isArray(steps)) return steps;
      } catch (error) {
        log("warn", "go_live.clock_note_failed", { errorCode: errnoOf(error) ?? codeOf(error) });
      }
    }
    throw new AppError("setup.clock_step_unsaved", {});
  }
  const keep: typeof saved = {
    clear: () => saved.clear(),
    async save(built) {
      const steps = await requireStep();
      if (steps?.length)
        await writeFileDurable(
          join(built.folder, SETUP_CLOCK_STEP_FILE),
          JSON.stringify(steps),
          0o600,
        );
      await saved.save(built);
    },
  };
  let setting = false;
  let run: Run = { status: "idle" };
  let restarting = false;
  let timer: NodeJS.Timeout | undefined;
  const restartOnce = () => {
    clearTimeout(timer);
    if (restarting) return;
    restarting = true;
    deps.restart();
  };
  const refuseWhileRunning = () => {
    if (restarting) throw new AppError("box.shutdown_in_progress", {});
    if (setting || run.status === "running" || run.status === "saved") refuseGoLive("running");
  };
  /** Where a run is. `saving` starts when practice begins to stop, and covers the last checks too. */
  const progress = () => {
    if (shutdown.status().goLive) return { step: "saving" };
    if (waitEnds === undefined) return { step: "checking" };
    return { step: "waiting", remainingMs: Math.max(0, waitEnds - steady()) };
  };
  const savedPack = (sessionId: string) => {
    if (run.status !== "saved" || run.sessionId !== sessionId || run.pack === undefined)
      refuseGoLive("no_pack");
    return run.pack;
  };
  return {
    async setTime(
      personId: string,
      session: string,
      sent: Record<string, unknown>,
      onBox: boolean,
    ) {
      refuseWhileRunning();
      assertPreparation(config);
      const measured = clock.measureSet(session, sent, onBox);
      if (typeof measured === "string") return { result: measured };
      setting = true;
      try {
        const { correction } = deps;
        const stepsSeen = correction.steps();
        const person = await beforeClockCheck({ ...deps, cloud }, personId);
        if (!(await flushStep())) return { result: "pending_step" };
        const { reading, ...request } = measured;
        const answer = await correction.set({
          ...request,
          reason: "start",
          source: "admin",
          stepsSeen,
          witnesses: [],
          admin: { personId, personName: person.displayName, reading },
          requester: { source: "admin", person: personId },
          forLive(step) {
            clock.forget();
            pending = noteEntry(step);
          },
        });
        const noted = await flushStep();
        if (!answer.set) return { result: answer.reason };
        return { result: noted ? "set" : "pending_step" };
      } finally {
        setting = false;
      }
    },
    clock() {
      refuseWhileRunning();
      assertPreparation(config);
      return clock;
    },
    /** What the page opens with. `personId` has already been let in. */
    async page({ personId, sessionRowId }: { personId: string; sessionRowId: string }) {
      if (run.status === "running" || run.status === "saved") return { running: true };
      if (config.onboardingIntent === "live") return { live: true };
      try {
        await assertMayOpen({ ...deps, cloud, confirmedTime: clock.peek(sessionRowId) }, personId);
        const details = await readDetails(deps);
        checkedForLive(details);
        const { legalName, taxId } = details.venue;
        const { practiceNodeId: nodeId, practice, now } = deps;
        const db = practice.venue;
        const seat = { db, nodeId, authorize: null, nameOf };
        const certificate = (await deps.certificate?.read(seat, now())) ?? null;
        return { legalName, taxId, certificate, stripe: await stripeOn(db) };
      } catch (error) {
        if (!isAppError(error)) throw error;
        const { code, params }: { code: string; params: object } = error;
        return { refusal: { code, params } };
      }
    },
    /** Practice as the press finds it: the run's first look. */
    async look() {
      refuseWhileRunning();
      assertPreparation(config);
      await requireStep();
      return readDetails(deps);
    },
    start(request: GoLiveRun): void {
      // Two presses at once can both have looked.
      refuseWhileRunning();
      run = { status: "running" };
      void goLive.run(request, keep, clock.take(request.sessionId)).then(
        ({ pack }) => {
          run = { status: "saved", pack, sessionId: request.sessionId };
          log("info", "go_live.saved");
          if (!restarting)
            timer = setTimeout(() => restartAfterResponse(undefined, restartOnce, log), packWaitMs);
        },
        (error: unknown) => {
          const full = diskIsFull(error);
          const noRoom = { reason: "space_low", freeable: null } as const;
          const cause = full ? new AppError("go_live.refused", noRoom) : error;
          const { code, params } = isAppError(cause)
            ? cause
            : { code: "server.internal", params: {} };
          const ended = { code, params };
          run = { status: "failed", error: ended };
          log("warn", "go_live.failed", {
            errorCode: errnoOf(error) ?? codeOf(error),
            reason: (params as { reason?: unknown }).reason,
            logReason: isAppError(error) ? error.reason : undefined,
          });
          // Counting can be slow, and by its end another run may have begun.
          if (full) void tooLittleSpace(deps).then((counted) => (ended.params = counted));
        },
      );
    },
    /** `shutdown` is not idle while practice is stopped: a failed run whose undoing failed too
     * leaves it so. */
    view: () => ({
      status: run.status,
      ...(run.status === "running" ? progress() : {}),
      ...(run.status === "failed" ? { error: run.error } : {}),
      shutdown: shutdown.status(),
    }),
    /** The recovery pack, only for the sign-in that started the run. */
    pack: savedPack,
    /** The page holds the pack: forgets that nobody does, and restarts once `outgoing`, its answer,
     * is over. */
    async packReceived(sessionId: string, outgoing: ServerResponse | undefined): Promise<void> {
      savedPack(sessionId);
      await removePackNote(config.stateDir).catch((error: unknown) =>
        log("warn", "go_live.pack_note_kept", { errorCode: errnoOf(error) ?? codeOf(error) }),
      );
      restartAfterResponse(outgoing, restartOnce, log);
    },
    close(): Promise<void> {
      restarting = true;
      clearTimeout(timer);
      return goLive.close();
    },
  };
}

export type ServerGoLive = ReturnType<typeof createServerGoLive>;
