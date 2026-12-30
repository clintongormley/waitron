import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { incidentRelease } from "@waitron/core";
import { AppError } from "@waitron/shared";
import {
  CLOUD_CONNECTION_FILE,
  CLOUD_ERROR_REPORTS_FILE,
  START_REPORTS_FILE,
} from "@waitron/store";
import { createTurns } from "./backup-turns.js";
import { createCloudConnection, loadCloudOrigin } from "./cloud-client.js";
import { errorReportBody, isReportableCode } from "./cloud-error-reports.js";
import { removeFileDurable, writeFileDurable } from "./fs-atomic.js";
import { BOOT_INCOMPLETE } from "./i18n/recovery-page.js";

const repeatMs = 24 * 60 * 60 * 1000;
const longestWaitMs = 5_000;
const crashed = "server.start_failed";
const folderInUse = "provisioning.database_in_use";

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
/** `latest` is the failure the page shows. For a crash its `code` is not the reported one. */
type State = {
  faults: Fault[];
  latest?: { code: string; reported: string; version: string };
  /** Starts that have neither failed nor stayed up. */
  starting?: { version: string; count: number };
  since?: unknown;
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

/** Names our own function nearest to where `error` was thrown, never anything from its text. */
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
    const heads = lines.slice(0, Number(line)).filter((at) => /^\/\/ \S+\.[cm]?[jt]s$/.test(at));
    const module = heads.at(-1);
    const name = called!.split(/[.#]/).at(-1)!;
    // A name the program neither defines nor calls was given by data.
    const ours = new RegExp(`(?<![\\w$])${name.replaceAll("$", "\\$")} *[(=]`);
    if (!module || module.includes("node_modules/") || !ours.test(text)) continue;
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
  /** Whether `State.starting` counts this process's own start. */
  let mine = false;
  const turns = createTurns();
  const turn = <T>(action: () => Promise<T>, otherwise: T): Promise<T> =>
    turns(action).catch(() => otherwise);
  const readJson = (path: string): Promise<Record<string, unknown> | null> =>
    readFile(path, "utf8")
      .then(JSON.parse)
      .catch(() => null);
  const readChoice = () => readJson(join(stateDir, CLOUD_ERROR_REPORTS_FILE));
  async function readState(): Promise<State> {
    const saved = (await readJson(file)) as Partial<State> | null;
    const faults = Array.isArray(saved?.faults) ? saved.faults.filter(isFault) : [];
    const starting = saved?.starting;
    const valid = typeof starting?.version === "string" && Number.isSafeInteger(starting.count);
    return { ...saved, faults, starting: valid ? starting : undefined };
  }
  let choice: unknown;
  /** Nothing when the choice is off, and what waited is deleted. */
  async function load(): Promise<State | undefined> {
    const saved = await readChoice();
    choice = saved?.enabled;
    held = choice === false ? undefined : (held ?? (await readState()));
    if (!held) await removeFileDurable(file);
    // Turned off and on again: what waited is dropped. No times are compared: a clock may be slow.
    else if (saved?.since && saved.since !== held.since)
      Object.assign(held, { faults: [], since: saved.since });
    return held;
  }
  // What a full disk refuses is still reported from memory.
  const save = (state: State) =>
    writeFileDurable(file, JSON.stringify(state), 0o600).catch(() => {});

  async function connect() {
    const origin = loadCloudOrigin(baseEnv);
    if (!origin) return undefined;
    const saved = await readJson(join(stateDir, CLOUD_CONNECTION_FILE));
    // Only the running box acts on a takeover or answers for its spare: refusing leaves both to it.
    const refuse = () => Promise.reject(new AppError("cloud.unavailable", {}));
    const connection = createCloudConnection({
      stateDir,
      origin,
      environment: saved?.environment === "production" ? "production" : "test",
      readVenueId: async () => (saved?.venueId as string) || null,
      readVenueName: async () => "",
      recordVenueId: refuse,
      forgetVenueId: refuse,
      onEmergencyChart: refuse,
      validateEmergencySpare: refuse,
    });
    const registration = await connection.errorReportRegistration();
    return registration === undefined ? undefined : { connection, registration, origin };
  }

  const isWaiting = ({ count, sending }: Fault) => count > 0 || sending !== undefined;
  const waits = ({ faults }: State) => faults.some(isWaiting);
  const isHeld = ({ answeredAt }: Fault) =>
    answeredAt !== undefined && now() >= answeredAt && now() - answeredAt < repeatMs;

  function count({ faults }: State, code: string, version: string, failures: number) {
    let fault = faults.find((f) => f.code === code && f.version === version);
    if (!fault) faults.push((fault = { code, version, time: 0, count: 0 }));
    fault.time = now();
    fault.count += failures;
  }
  const takeBack = (state: State) => {
    if (mine && state.starting && --state.starting.count === 0) delete state.starting;
    mine = false;
  };

  /** Sends what is due. Answers whether anything still waits, whatever the reason. */
  const sendWaiting = (): Promise<boolean> =>
    turn(async () => {
      const signal = AbortSignal.timeout(longestWaitMs);
      const state = await load();
      if (!state) return false;
      const due = state.faults.filter((f) => f.sending || (f.count > 0 && !isHeld(f)));
      const cloud = due.length > 0 && choice === true && (await connect());
      if (!cloud) return waits(state);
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

  /** On a build that is not a release nothing is kept. */
  const change = (edit: (state: State, version: string) => unknown): Promise<void> =>
    turn(async () => {
      const version = incidentRelease();
      const state = await load();
      if (!state || version === null) return;
      await edit(state, version);
      await save(state);
    }, undefined);

  /** `code` is what `startFailureCode` answered; `error` gives an `unknown` one its name. */
  const noteFailure = (code: string, error?: unknown): Promise<void> =>
    change(async (state, version) => {
      const failed = code === BOOT_INCOMPLETE ? state.starting : { version, count: 1 };
      if (!failed) return;
      if (failed === state.starting) delete state.starting;
      else takeBack(state);
      // The box is not at fault: another Waitron holds its folder.
      if (code === folderInUse) return;
      const reported = code === "unknown" ? await crashCode(error).catch(() => crashed) : code;
      count(state, reported, failed.version, failed.count);
      const latest = { code, reported, version: failed.version };
      state.latest = code === BOOT_INCOMPLETE ? (state.latest ?? latest) : latest;
    });

  /** Notes `failure`, if any, then sends now and every minute until nothing waits. */
  const keepSending = async (failure?: string): Promise<void> => {
    if (failure !== undefined) await noteFailure(failure);
    if (await sendWaiting()) setTimeout(() => void keepSending(), 60_000).unref();
  };

  const currentFault = async (code: string | null) => {
    const { latest, faults } = held ?? (await readState());
    if (latest?.code === code && latest.version === incidentRelease())
      return faults.find((f) => f.code === latest.reported && f.version === latest.version);
    return undefined;
  };

  return {
    ...{ noteFailure, sendWaiting, keepSending },
    /** Counts unfinished starts only if another version ran them; the page counts the others. */
    noteStarting: () =>
      change((state, version) => {
        const { starting } = state;
        const again = starting?.version === version;
        if (starting && !again) count(state, BOOT_INCOMPLETE, starting.version, starting.count);
        state.starting = { version, count: again ? starting.count + 1 : 1 };
        delete state.latest;
        mine = true;
      }),

    /** The start was not one after all: it waits for the clock, or restarts by itself. */
    takeBackStarting: () => change(takeBack),

    /** For a start about to end, which this holds up for five seconds at most. */
    reportFailedStart: (code: string, error: unknown): Promise<unknown> =>
      Promise.race([
        // Whoever holds the folder may be sending the same report.
        noteFailure(code, error).then(() => code === folderInUse || sendWaiting()),
        sleep(longestWaitMs),
      ]),

    /** Whether Cloud has accepted a report of the latest failure, `code`, since `ranProperly`.
     *  It takes no turn: a page must not wait for a send. */
    acceptedFor: async (code: string | null): Promise<boolean> => {
      if ((await readChoice())?.enabled !== true) return false;
      return (await currentFault(code))?.accepted === true;
    },
    detailsFor: async (code: string | null) => {
      const fault = await currentFault(code);
      if (!fault)
        return (await readChoice())?.enabled === false ? { code, unsent: true } : undefined;
      return {
        code: fault.code,
        unsent: !fault.sending && fault.answeredAt === undefined && !fault.accepted,
      };
    },

    ranProperly: () =>
      change((state) => {
        delete state.starting;
        delete state.latest;
        state.faults = state.faults.filter((fault) => isWaiting(fault) || isHeld(fault));
        for (const fault of state.faults) delete fault.accepted;
      }),
  };
}
export type StartReports = ReturnType<typeof createStartReports>;
