import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  AGREEMENT_MS,
  measureDeviceReading,
  type ClockMoment,
  type KeptClockConfirmation,
} from "@waitron/module";
import { bootReader, type BootReading } from "./boot-reader.js";
import { AppError } from "@waitron/shared";
import "./errors.js";
import { leaveWhenDone, pageReturnPath, WAITING_HEADER } from "./waiting-page.js";
import { escapeHtml } from "./html-page.js";
import { BOX_LANGUAGE, boxMessageLocale, renderBoxMessage } from "./guide-pages.js";
import { START_CLOCK_WAITING_WORDS } from "./i18n/start-clock-waiting.js";
import type { WaitingUiLocale } from "./i18n/waiting-page.js";
import { sentFromThisOrigin } from "./own-page.js";
import { requestFromBox } from "./request-from-box.js";
import { wrongMasterKey } from "./operation-authentication.js";
import { matchesStagedNodeKey, readStagedMasterKeyName } from "./restore-request.js";
import { mountRequestId } from "./request-id.js";
import type { Logger } from "./logger.js";
import type { SetupClockSetter } from "./setup-clock-set.js";
import { mountSpa } from "./spa-api.js";

const RESTORE_CLOCK_ASSETS = "/restore-clock-ui";
const CHALLENGES = 64;
const RETRY_AFTER_SECONDS = "60";

export interface StartClockWaitingOptions {
  /** The state folder holding the staged authority key every clock route's master key is checked
   * against. */
  stateDir: string;
  /** The restore page's setter (`createSetupClockSet`), so a step is noted and alerted as there. */
  setBoxClock: SetupClockSetter;
  log?: Logger;
  setupAppDir?: string;
  /** The box's clocks; the steady one must be the one the series check reads (`performance.now`). */
  clock?: { wall: () => number; monotonic: () => number };
  requestFromBox?: (c: Context) => boolean;
  /** Absent, the box's own boot reading. */
  readBoot?: () => BootReading;
  /** When the minute the restore chose was issued; a device earlier than it sets nothing, as on
   * the restore page, since the series step would then refuse `minute_not_later`. */
  earliestMs?: () => number | undefined;
}

export interface StartClockWaiting {
  app: Hono;
  /** The latest agreeing time a key holder confirmed, with the box's boot reading then. */
  confirmation(): KeptClockConfirmation | null;
  /** Forgets `kept` if it is still the latest confirmation; a later one stays. */
  dropConfirmation(kept: KeptClockConfirmation): void;
}

/**
 * What the box's usual address answers while a restore's start waits to confirm its time: the
 * waiting page for every page, `server.waiting_for_clock` for everything else, and the clock
 * routes, which take nothing from a request without the master key whose authority key is staged.
 */
export function createStartClockWaiting(options: StartClockWaitingOptions): StartClockWaiting {
  const wall = options.clock?.wall ?? Date.now;
  const monotonic = options.clock?.monotonic ?? (() => performance.now());
  const fromBox = options.requestFromBox ?? ((c: Context) => requestFromBox(c));
  const readBoot = options.readBoot ?? bootReader().readBoot;
  const challenges = new Map<string, ClockMoment>();
  let confirmation: KeptClockConfirmation | null = null;

  const app = new Hono();
  if (options.log) mountRequestId(app, options.log, monotonic);
  const waitingAnswer = (c: Context) => {
    const err = new AppError("server.waiting_for_clock", { confirmed: confirmation !== null });
    c.set("refusalCode", err.code);
    return c.json({ error: { code: err.code, params: err.params } }, 503, {
      "Cache-Control": "no-store",
      "Retry-After": RETRY_AFTER_SECONDS,
    });
  };

  /** Each clock route: refused from another site's page or without the key, otherwise `answer`
   * with the body and its time. */
  const keyed = (
    path: string,
    answer: (c: Context, sent: Record<string, unknown>, received: ClockMoment) => Promise<Response>,
  ) =>
    app.post(path, bodyLimit({ maxSize: 1024 }), async (c) => {
      const received = { wall: wall(), monotonic: monotonic() };
      const body: unknown = await c.req.json().catch(() => null);
      const sent =
        typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
      c.header("Cache-Control", "no-store");
      if (!sentFromThisOrigin(c)) {
        const err = new AppError("restore.clock_origin_refused", {});
        c.set("refusalCode", err.code);
        return c.json({ error: { code: err.code, params: err.params } }, 403);
      }
      if (!(await matchesStagedNodeKey(options.stateDir, sent.key))) {
        const err = wrongMasterKey(await readStagedMasterKeyName(options.stateDir));
        c.set("refusalCode", err.code);
        return c.json({ error: { code: err.code, params: err.params } }, 403);
      }
      return answer(c, sent, received);
    });
  /** This device's time against the challenge it names, which answers once. */
  const measure = (c: Context, sent: Record<string, unknown>, received: ClockMoment) => {
    const id = typeof sent.challengeId === "string" ? sent.challengeId : undefined;
    const issued = id === undefined ? undefined : challenges.get(id);
    if (issued !== undefined) challenges.delete(id!);
    const instantMs = typeof sent.instantMs === "number" ? sent.instantMs : NaN;
    const reading = measureDeviceReading(issued, instantMs, received, fromBox(c));
    if (reading.result === "unavailable") return { reading, reason: reading.reason } as const;
    // As the series check judges it: the device's time stood for the middle of the round trip.
    const midpointMs = reading.wallFinishedMs - reading.uncertaintyMs;
    const offsetMs = reading.instantMs - midpointMs;
    const times = { deviceMs: reading.instantMs, serverMs: received.wall };
    return { reading, midpointMs, offsetMs, times, agrees: Math.abs(offsetMs) <= AGREEMENT_MS };
  };

  keyed("/restore-clock/challenge", async (c, _sent, received) => {
    if (challenges.size === CHALLENGES) challenges.delete(challenges.keys().next().value!);
    const id = randomUUID();
    challenges.set(id, received);
    return c.json({ id });
  });
  keyed("/restore-clock/compare", async (c, sent, received) => {
    const m = measure(c, sent, received);
    if ("reason" in m) return c.json({ result: m.reason });
    return c.json({ result: m.agrees ? "agrees" : "differs", ...m.times });
  });
  keyed("/restore-clock/confirm", async (c, sent, received) => {
    const m = measure(c, sent, received);
    if ("reason" in m) return c.json({ result: m.reason });
    if (!m.agrees) return c.json({ result: "differs", ...m.times });
    const boot = readBoot();
    confirmation = {
      reading: m.reading,
      boot: { bootId: boot.id, uptimeMs: boot.ms, wallMs: received.wall },
    };
    return c.json({ result: "confirmed", ...m.times });
  });
  keyed("/restore-clock/set", async (c, sent, received) => {
    const m = measure(c, sent, received);
    if ("reason" in m) return c.json({ status: "refused", reason: m.reason });
    const { reading, midpointMs } = m;
    const earliestMs = options.earliestMs?.();
    if (earliestMs !== undefined && reading.instantMs < earliestMs)
      return c.json({ status: "refused", reason: "later" });
    const request = {
      offsetMs: Math.round(m.offsetMs),
      agreesWithinMs: AGREEMENT_MS,
      measuredAt: {
        wallMs: midpointMs,
        monoMs: reading.monotonicFinishedMs - reading.uncertaintyMs,
      },
      reading: {
        boxAt: new Date(Math.round(midpointMs)).toISOString(),
        witnessAt: new Date(reading.instantMs).toISOString(),
        uncertaintyMs: Math.ceil(reading.uncertaintyMs),
      },
    };
    // The restore page's person: nobody, its key standing for the administrator.
    return c.json(await options.setBoxClock(request, () => Promise.resolve(null)));
  });

  const setupEntry = mountSetup(app, RESTORE_CLOCK_ASSETS, options.setupAppDir, options.log);
  if (!setupEntry) {
    options.log?.("warn", "server.restore_clock_ui_unavailable", {
      variable: "WAITRON_SETUP_APP_DIR",
    });
  }

  app.all("*", (c) => {
    const page =
      (c.req.method === "GET" || c.req.method === "HEAD") &&
      !c.req.path.startsWith("/api/") &&
      (c.req.header("Accept") ?? "").includes("text/html");
    if (!page) return waitingAnswer(c);
    const url = new URL(c.req.url);
    if (url.searchParams.has(BOX_LANGUAGE)) url.searchParams.delete(BOX_LANGUAGE);
    return c.html(
      renderWaitingPage(
        boxMessageLocale(c),
        pageReturnPath(url.pathname + url.search),
        url.searchParams,
        wall(),
        setupEntry,
      ),
      503,
      {
        "Cache-Control": "no-store",
        "Retry-After": RETRY_AFTER_SECONDS,
        [WAITING_HEADER]: "1",
        Vary: "Accept-Language",
      },
    );
  });

  return {
    app,
    confirmation: () => confirmation,
    dropConfirmation: (kept) => {
      if (confirmation === kept) confirmation = null;
    },
  };
}

export function mountSetup(app: Hono, basePath: string, root?: string, log?: Logger) {
  const entry = setupEntryFile(root);
  if (root && entry) mountSpa(app, { root, basePath }, log ?? (() => {}));
  return entry;
}

function setupEntryFile(root: string | undefined): string | undefined {
  if (!root) return undefined;
  try {
    const manifest = JSON.parse(readFileSync(join(root, ".vite", "manifest.json"), "utf8")) as {
      "index.html"?: { file?: string };
    } | null;
    const file = manifest?.["index.html"]?.file;
    if (
      typeof file === "string" &&
      /^assets\/[\w.-]+\.js$/.test(file) &&
      existsSync(join(root, file))
    )
      return file;
  } catch {
    // The box can still finish restoring when its time service synchronises.
  }
  return undefined;
}

function renderWaitingPage(
  locale: WaitingUiLocale,
  destination: string,
  query: URLSearchParams,
  boxAt: number,
  setupEntry: string | undefined,
): string {
  const {
    title,
    unavailable,
    keyLabel,
    keyContinue,
    keyRefused,
    wrongKey,
    setRefused,
    setReasons,
    onBox,
  } = START_CLOCK_WAITING_WORDS[locale];
  const mount = escapeHtml(
    JSON.stringify({
      destination,
      boxAt,
      keyLabel,
      keyContinue,
      keyRefused,
      wrongKey,
      setRefused,
      clockLines: { ...setReasons, same_machine: onBox },
    }),
  );
  return renderBoxMessage(
    locale,
    {
      title,
      body:
        setupEntry === undefined
          ? `<p role="alert">${escapeHtml(unavailable)}</p>${leaveWhenDone(destination)}`
          : `<div id="restore-clock-waiting" data-restore-clock="${mount}"></div>
<script>document.getElementById("restore-clock-waiting").dataset.receivedAt = performance.now();</script>
<script type="module" src="${RESTORE_CLOCK_ASSETS}/${setupEntry}"></script>`,
    },
    query,
  );
}
