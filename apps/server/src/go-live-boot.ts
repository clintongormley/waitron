import "./errors.js";
import type { ServerResponse } from "node:http";
import { createConnection } from "node:net";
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
import type { CertificateAccepted, FiscalCertificateSeat } from "@waitron/fiscal";
import { codeOf } from "@waitron/server-kit";
import {
  AppError,
  diskFullIn,
  firstCodeInCauseChain,
  hasCode,
  isAppError,
  prefixOf,
  steadyNow,
} from "@waitron/shared";
import type { AdminShutdown } from "./admin-shutdown.js";
import { errnoOf } from "./errno.js";
import { nameOf, type GoLiveCertificateRefusal } from "./fiscal-certificate-api.js";
import { createGoLiveKeep } from "./go-live-keep.js";
import {
  assertMayOpen,
  beforeClockCheck,
  assertPreparation,
  checkedForLive,
  readDetails,
  stripeOn,
  tooLittleSpace,
} from "./go-live-refusals.js";
import { refuseGoLive, type GoLiveRefused } from "./go-live-refused.js";
import { NO_CLOUD, createGoLive, type GoLiveDeps, type GoLiveRun } from "./go-live.js";
import { restartAfterResponse } from "./restart-after-response.js";

export type ServerGoLiveDeps = Omit<GoLiveDeps, "cloud" | "shutdown" | "onChecked"> & {
  /** Undefined on a box with no Cloud address. */
  cloud: GoLiveDeps["cloud"] | undefined;
  /** Undefined where the tax agency takes no certificate. */
  certificate: Pick<FiscalCertificateSeat, "read" | "refusal"> | undefined;
  shutdown: Pick<AdminShutdown, "status" | "stopFor">;
  readBoot: () => BootReading;
  correction: Pick<ReturnType<typeof clockCorrection>, "set" | "steps">;
  restart: () => void;
  testServiceHost?: string | undefined;
};

// A wrong clock can fail certificate validation even when the service answers.
function answers(host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ host, port: 443 });
    const timer = setTimeout(() => finish(false), 3000);
    function finish(answer: boolean) {
      clearTimeout(timer);
      socket.destroy();
      resolve(answer);
    }
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}

type Run =
  | { status: "idle" | "running" | "saved" }
  | { status: "failed"; error: { code: string; params: object }; pressed: Pressed };

/** Practice at the press. Never for the log. */
interface Pressed {
  legalName: string;
  taxId: string;
  /** Null when it held none; undefined when that is not known. */
  certificateRevision: string | null | undefined;
  /** The tax agency has accepted that certificate for that tax ID since. */
  certificateAccepted?: true;
}

/** An open page asks every two seconds, and one that is not told in time never says "Restarting". */
const TELL_PAGE_MS = 5_000;

const diskIsFull = (error: unknown) =>
  diskFullIn(error) || firstCodeInCauseChain(error, (code) => code === "ENOSPC") !== null;

/** Go live as this server runs it: started by a request, which does not wait for it. */
export function createServerGoLive(deps: ServerGoLiveDeps) {
  const { config, shutdown, log } = deps;
  const cloud = deps.cloud ?? NO_CLOUD;
  const steady = deps.testClock?.monotonic ?? steadyNow;
  const clock = goLiveClock(steady, deps.testClock?.wall ?? Date.now, deps.readBoot);
  let checked = false;
  const goLive = createGoLive({
    ...{ ...deps, cloud },
    onChecked: () => (checked = true),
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
  /** The letters of the last press, which the page starts with after a failure. Kept in this process
   * only. */
  let pressedLetters: string | undefined;
  /** When the last run failed. */
  let failedAt = "";
  let closing = false;
  let askedAt = -Infinity;
  let told = () => {};
  /** Until an open page has the answer that live is saved. */
  const tellPage = () =>
    new Promise<void>((resolve) => {
      if (closing || steadyNow() - askedAt > TELL_PAGE_MS) return resolve();
      const timer = setTimeout(resolve, TELL_PAGE_MS);
      told = () => (clearTimeout(timer), resolve());
    });
  const refuseWhileRunning = () => {
    if (closing) throw new AppError("box.shutdown_in_progress", {});
    if (setting || run.status === "running" || run.status === "saved") refuseGoLive("running");
  };
  const readCertificate = async () => {
    const { practiceNodeId: nodeId, practice, ring, now } = deps;
    const seat = { db: practice.venue, ring, nodeId, authorize: null, nameOf };
    return (await deps.certificate?.read(seat, now())) ?? null;
  };
  /** What anybody signed in may know. */
  const known = () => {
    if (run.status === "running" || run.status === "saved") return { running: true };
    return config.onboardingIntent === "live" ? { live: true } : undefined;
  };
  /** Where a run is. `saving` covers the wait for an invoice code and the last checks too. */
  const progress = () =>
    run.status === "running" ? { step: checked ? "saving" : "checking" } : {};
  return {
    known,
    /** Restarts the wait for an invoice code, but never during a run. */
    opened(): void {
      if (known() === undefined) deps.nameWait.restart();
    },
    /** Kept in this process only. */
    certificateRefusal(): GoLiveCertificateRefusal | undefined {
      if (run.status !== "failed") return undefined;
      const { taxId, certificateRevision, certificateAccepted } = run.pressed;
      const params = run.error.params as Partial<GoLiveRefused>;
      if (params.reason !== "fiscal_test" || certificateAccepted) return undefined;
      const { rejectionCodes = [] } = params;
      return { certificateRevision, taxId, at: failedAt, rejectionCodes };
    },
    /** Ends practice's refusal of the certificate it holds. The next run still tests it. */
    async certificateAccepted(...[tx, held]: Parameters<CertificateAccepted>): Promise<void> {
      await deps.certificate?.refusal?.clear(tx);
      if (run.status !== "failed" || run.pressed.taxId !== held.taxId) return;
      const { certificateRevision = held.revision } = run.pressed;
      if (certificateRevision === held.revision) run.pressed.certificateAccepted = true;
    },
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
      const answer = known();
      if (answer) return answer;
      try {
        await assertMayOpen({ ...deps, cloud, confirmedTime: clock.peek(sessionRowId) }, personId);
        const details = await readDetails(deps);
        checkedForLive(details);
        const { legalName, taxId } = details.venue;
        const certificate = await readCertificate();
        const letters = pressedLetters ?? prefixOf(details.venue);
        const stripe = await stripeOn(deps.practice.venue);
        return { legalName, taxId, certificate, stripe, letters };
      } catch (error) {
        if (!isAppError(error)) throw error;
        if (
          hasCode(error, "go_live.refused") &&
          error.params.reason === "time_not_synchronised" &&
          deps.testServiceHost
        ) {
          const replies = await Promise.all([answers(deps.testServiceHost), answers("github.com")]);
          if (!replies.some(Boolean))
            return {
              refusal: {
                code: error.code,
                params: { reason: "no_internet" } satisfies GoLiveRefused,
              },
            };
        }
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
    sameTaxId: cloud.sameTaxId,
    start(request: GoLiveRun): void {
      // Two presses at once can both have looked.
      refuseWhileRunning();
      run = { status: "running" };
      pressedLetters = request.letters;
      // Live can be saved before the page that pressed first asks.
      askedAt = steadyNow();
      checked = false;
      const { legalName, taxId } = request.before.venue;
      const card = readCertificate().catch(() => undefined);
      void goLive.run(request, keep, clock.take(request.sessionId)).then(
        async () => {
          run = { status: "saved" };
          log("info", "go_live.saved");
          await tellPage();
          if (!closing) restartAfterResponse(undefined, deps.restart, log);
        },
        async (error: unknown) => {
          const pressed: Pressed = {
            legalName,
            taxId,
            certificateRevision: (await card)?.revision,
          };
          const full = diskIsFull(error);
          const noRoom = { reason: "space_low", freeable: null } as const;
          const cause = full ? new AppError("go_live.refused", noRoom) : error;
          const { code, params } = isAppError(cause)
            ? cause
            : { code: "server.internal", params: {} };
          const ended = { code, params };
          failedAt = deps.now().toISOString();
          run = { status: "failed", error: ended, pressed };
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
      ...run,
      ...progress(),
      shutdown: shutdown.status(),
    }),
    /** A page follows the run, and `outgoing` carries `view` to it. */
    asked(outgoing: ServerResponse | undefined): void {
      askedAt = steadyNow();
      if (run.status === "saved") restartAfterResponse(outgoing, told);
    },
    close(): Promise<void> {
      closing = true;
      told();
      return goLive.close();
    },
  };
}

export type ServerGoLive = ReturnType<typeof createServerGoLive>;
