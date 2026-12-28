import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { incidentRelease } from "@waitron/core";
import { AppError } from "@waitron/shared";
import {
  CLOUD_CONNECTION_FILE,
  CLOUD_ERROR_REPORTS_FILE,
  START_REPORTS_FILE,
} from "@waitron/store";
import { createCloudConnection, loadCloudOrigin, readPrivateCloudState } from "./cloud-client.js";
import { errorReportBody, isReportableCode } from "./cloud-error-reports.js";
import { removeFileDurable, writeFileDurable } from "./fs-atomic.js";
import { BOOT_INCOMPLETE } from "./i18n/recovery-page.js";

const repeatMs = 24 * 60 * 60 * 1000;
const crashed = "server.start_failed";

interface Fault {
  code: string;
  version: string;
  time: number;
  /** Failures not yet in any report. */
  count: number;
  sending?: { operationId: string; body: string };
  answeredAt?: number;
  accepted?: boolean;
}
/** `latest.code` is the start's own code, which for a crash is not the reported one. */
type State = {
  faults: Fault[];
  latest?: { code: string; reported: string; version: string };
  /** The version of a start that has neither failed nor stayed up. */
  starting?: string;
};

function isFault(value: Partial<Fault> | null): value is Fault {
  const sending = value?.sending;
  return (
    typeof value?.code === "string" &&
    typeof value.version === "string" &&
    Number.isSafeInteger(value.time) &&
    Number.isSafeInteger(value.count) &&
    (sending === undefined ||
      (typeof sending?.operationId === "string" && typeof sending.body === "string"))
  );
}

/** Names our own function where `error` was thrown, never anything from its text. */
export async function crashCode(error: unknown): Promise<string> {
  if (!(error instanceof Error) || typeof error.stack !== "string") return crashed;
  const text = await readFile(fileURLToPath(import.meta.url), "utf8").catch(() => "");
  const lines = text.split("\n");
  const frames = error.stack.slice(error.stack.indexOf(error.message) + error.message.length);
  for (const [, called, url, line] of frames.matchAll(
    /^ +at (?:async )?(?:new )?([\w$.#]+)(?: \[as [^\]]*\])? \((file:.+):(\d+):\d+\)$/gm,
  )) {
    if (url !== import.meta.url) continue;
    // esbuild heads each module with its path. It is the one mark that tells ours from a library's.
    const module = lines
      .slice(0, Number(line))
      .reverse()
      .find((at) => /^\/\/ \S+\.[cm]?[jt]s$/.test(at));
    const name = called!.split(/[.#]/).at(-1)!;
    // A function whose name is not in the program was named by data.
    if (!module || module.includes("node_modules/") || !text.includes(name)) continue;
    // esbuild numbers functions that share a name, differently in each build.
    const words = name.replace(/\d+$/, "").match(/[A-Z]+(?![a-z])|[A-Z]?[a-z\d]+/g) ?? [];
    const code = `${crashed}.${words.join("_").toLowerCase()}`;
    return isReportableCode(code) ? code : crashed;
  }
  return crashed;
}

/** Reports failed starts to Waitron Cloud. It opens no database, and no failure here stops a start. */
export function createStartReports({
  stateDir,
  baseEnv,
  now: clock = () => new Date(),
}: {
  stateDir: string;
  baseEnv: NodeJS.ProcessEnv;
  now?: () => Date;
}) {
  const now = () => clock().getTime();
  const file = join(stateDir, START_REPORTS_FILE);
  let held: State | undefined;
  let tail: Promise<unknown> = Promise.resolve();
  function turn<T>(action: () => Promise<T>, otherwise: T): Promise<T> {
    const result = tail.then(action).catch(() => otherwise);
    tail = result;
    return result;
  }
  const readJson = async (path: string): Promise<Record<string, unknown> | null> => {
    try {
      return JSON.parse(await readFile(path, "utf8"));
    } catch {
      return null;
    }
  };
  const readChoice = async () =>
    (await readJson(join(stateDir, CLOUD_ERROR_REPORTS_FILE)))?.enabled;
  async function readState(): Promise<State> {
    const saved = (await readJson(file)) as Partial<State> | null;
    const faults = Array.isArray(saved?.faults) ? saved.faults.filter(isFault) : [];
    return { faults, latest: saved?.latest, starting: saved?.starting };
  }
  let choice: unknown;
  /** Nothing when the choice is off, and what waited is deleted. */
  async function load(): Promise<State | undefined> {
    choice = await readChoice();
    if (choice === false) {
      held = undefined;
      await removeFileDurable(file);
    } else held ??= await readState();
    return held;
  }
  // What a full disk refuses is still reported from memory.
  const save = (state: State) =>
    writeFileDurable(file, JSON.stringify(state), 0o600).catch(() => {});

  async function connect() {
    const origin = loadCloudOrigin(baseEnv);
    if (!origin) return undefined;
    const saved = (await readPrivateCloudState(join(stateDir, CLOUD_CONNECTION_FILE)).catch(
      () => null,
    )) as { environment?: unknown; venueId?: string } | null;
    // Only the running box may act on a takeover or answer for its spare: a refusal here leaves
    // both to the next start.
    const refuse = () => Promise.reject(new AppError("cloud.unavailable", {}));
    const connection = createCloudConnection({
      stateDir,
      origin,
      environment: saved?.environment === "production" ? "production" : "test",
      readVenueId: async () => saved?.venueId || null,
      readVenueName: async () => "",
      recordVenueId: refuse,
      forgetVenueId: refuse,
      onEmergencyChart: refuse,
      validateEmergencySpare: refuse,
    });
    const registration = await connection.errorReportRegistration();
    return registration === undefined ? undefined : { connection, registration, origin };
  }

  const waits = ({ faults }: State) => faults.some(({ count, sending }) => count > 0 || sending);
  const isHeld = ({ answeredAt }: Fault) =>
    answeredAt !== undefined && now() >= answeredAt && now() - answeredAt < repeatMs;

  function count({ faults }: State, code: string, version: string) {
    let fault = faults.find((f) => f.code === code && f.version === version);
    if (!fault) faults.push((fault = { code, version, time: 0, count: 0 }));
    fault.time = now();
    fault.count++;
  }

  /** Sends what is due. Answers whether anything still waits, whatever the reason. */
  const sendWaiting = ({ timeoutMs = 5_000 } = {}): Promise<boolean> =>
    turn(async () => {
      const signal = AbortSignal.timeout(timeoutMs);
      const state = await load();
      if (!state) return false;
      const due = state.faults.filter((f) => f.sending || (f.count > 0 && !isHeld(f)));
      if (due.length === 0 || choice !== true) return waits(state);
      const cloud = await connect();
      if (!cloud) return true;
      const { connection, registration, origin } = cloud;
      // A report's text is fixed once it may have left, so with no internet it goes on counting.
      await fetch(origin, { method: "HEAD", redirect: "manual", signal });
      for (const fault of due) {
        if (!fault.sending) {
          const body = errorReportBody({ ...fault, source: "start" });
          fault.sending = { operationId: randomUUID(), body };
          fault.count = 0;
          await save(state);
        }
        const { operationId, body } = fault.sending;
        try {
          await connection.sendErrorReport(registration, operationId, body, signal);
          fault.accepted = true;
        } catch (error) {
          if (!(error instanceof AppError && error.code === "cloud.request_invalid")) continue;
        }
        delete fault.sending;
        fault.answeredAt = now();
        await save(state);
      }
      return waits(state);
    }, true);

  /** `code` is what `startFailureCode` answered; `error` gives an `unknown` one its name. */
  const noteFailure = (code: string, error?: unknown): Promise<void> =>
    turn(async () => {
      const version = incidentRelease();
      const state = await load();
      if (!state || version === null) return;
      delete state.starting;
      // The box is not at fault: another Waitron holds its folder.
      if (code !== "provisioning.database_in_use") {
        const reported = code === "unknown" ? await crashCode(error) : code;
        count(state, reported, version);
        state.latest = { code, reported, version };
      }
      await save(state);
    }, undefined);

  const keepSending = async (failure?: string, error?: unknown): Promise<void> => {
    if (failure !== undefined) await noteFailure(failure, error);
    if (await sendWaiting()) setTimeout(() => void keepSending(), 60_000).unref();
  };

  return {
    /** A start that neither failed nor stayed up is counted here only if another version ran it:
     *  the box went back from it. Any other is counted when the page comes up. */
    noteStarting: (): Promise<void> =>
      turn(async () => {
        const version = incidentRelease();
        const state = await load();
        if (!state || version === null) return;
        const { starting } = state;
        if (starting && starting !== version) count(state, BOOT_INCOMPLETE, starting);
        state.starting = version;
        await save(state);
      }, undefined),

    noteFailure,

    sendWaiting,

    /** Notes `failure`, if any, then sends now and every minute until nothing waits. */
    keepSending,

    /** Whether Cloud has accepted a report of the latest failure, `code`, since `ranProperly`.
     *  It takes no turn: a page must not wait for a send. */
    acceptedFor: async (code: string): Promise<boolean> => {
      if ((await readChoice()) !== true) return false;
      const { latest, faults } = held ?? (await readState());
      const fault = faults.find((f) => f.code === latest?.reported && f.version === latest.version);
      return (
        latest?.code === code && latest.version === incidentRelease() && fault?.accepted === true
      );
    },

    ranProperly: (): Promise<void> =>
      turn(async () => {
        const state = await load();
        if (!state) return;
        delete state.starting;
        delete state.latest;
        for (const fault of state.faults) delete fault.accepted;
        await save(state);
      }, undefined),
  };
}
export type StartReports = ReturnType<typeof createStartReports>;
