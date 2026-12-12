import { randomUUID } from "node:crypto";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  AGREEMENT_MS,
  measureDeviceReading,
  type ClockMoment,
  type KeptClockConfirmation,
} from "@waitron/module";
import { bootReader, type BootReading } from "./boot-reader.js";
import { AppError, classifyTimeZone, formatAbsoluteTime } from "@waitron/shared";
import "./errors.js";
import { pageReturnPath, WAITING_HEADER } from "./waiting-page.js";
import { escapeHtml } from "./html-page.js";
import { BOX_FORM_STYLE, BOX_LANGUAGE, boxMessageLocale, renderBoxMessage } from "./guide-pages.js";
import { START_CLOCK_WAITING_WORDS } from "./i18n/start-clock-waiting.js";
import type { WaitingUiLocale } from "./i18n/waiting-page.js";
import { sentFromThisOrigin } from "./own-page.js";
import { requestFromBox } from "./request-from-box.js";
import { wrongMasterKey } from "./operation-authentication.js";
import { matchesStagedNodeKey, readStagedMasterKeyName } from "./restore-request.js";
import { requestIdMiddleware } from "./request-id.js";
import type { Logger } from "./logger.js";
import type { SetupClockSetter } from "./setup-clock-set.js";

const CHALLENGES = 64;
const RETRY_AFTER_SECONDS = "60";

export interface StartClockWaitingOptions {
  /** The state folder holding the staged authority key every clock route's master key is checked
   * against. */
  stateDir: string;
  /** The restore page's setter (`createSetupClockSet`), so a step is noted and alerted as there. */
  setBoxClock: SetupClockSetter;
  log?: Logger;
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
  if (options.log) app.use("*", requestIdMiddleware(options.log, monotonic));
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
    const readings = { result: m.agrees ? "agrees" : "differs", ...m.times };
    const zone = classifyTimeZone(sent.displayZone);
    if (zone.kind !== "valid") return c.json(readings);
    const locale = boxMessageLocale(c);
    const when = (ms: number) =>
      formatAbsoluteTime(ms, locale, { timeZone: zone.timeZone, seconds: true });
    try {
      return c.json({
        ...readings,
        deviceDisplay: when(m.times.deviceMs),
        serverDisplay: when(m.times.serverMs),
      });
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return c.json(readings);
    }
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

function renderWaitingPage(
  locale: WaitingUiLocale,
  destination: string,
  query: URLSearchParams,
): string {
  const words = START_CLOCK_WAITING_WORDS[locale];
  const keyLines = { keyRefused: words.keyRefused, wrongKey: words.wrongKey };
  const clockLines = { ...words.setReasons, same_machine: words.onBox, unknown: words.setRefused };
  return renderBoxMessage(
    locale,
    {
      title: words.title,
      style:
        BOX_FORM_STYLE +
        `
#clock-step { margin-top: var(--wt-space-5); }
#clock-readings dl, #clock-confirmed { margin: var(--wt-space-3) 0 0; }
#clock-readings dd { margin: 0; }
#clock-readings dd + dt { margin-top: var(--wt-space-2); }
.clock-actions { display: flex; flex-wrap: wrap; gap: var(--wt-space-2); margin-top: var(--wt-space-4); }
.clock-actions button { margin-top: 0; }
button[aria-busy="true"] {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
  cursor: progress;
}
button[aria-busy="true"]::before {
  content: "";
  box-sizing: border-box;
  flex: none;
  inline-size: var(--wt-font-size-lg);
  block-size: var(--wt-font-size-lg);
  border: calc(var(--wt-space-1) / 2) solid var(--wt-color-spinner-track);
  border-top-color: currentColor;
  border-radius: 50%;
  animation: clock-spin 0.8s linear infinite;
}
@keyframes clock-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { button[aria-busy="true"]::before { animation: none; } }
@media (forced-colors: active) {
  button[aria-busy="true"]::before { forced-color-adjust: none; border-color: transparent; border-top-color: ButtonText; }
}
`,
      body: `<p>${escapeHtml(words.why)}</p>
<form id="clock-key" class="box-form">
<p><label for="clock-key-field">${escapeHtml(words.keyLabel)} *</label></p>
<p><input type="password" id="clock-key-field" name="master-key" autocomplete="off" aria-invalid="false" required></p>
<p id="clock-key-error" hidden>${escapeHtml(words.keyRefused)}</p>
<p id="clock-request-error" role="alert" hidden>${escapeHtml(words.setRefused)}</p>
<p><button type="submit" id="clock-continue">${escapeHtml(words.keyContinue)}</button></p>
</form>
<div id="clock-step" class="box-form" hidden>
<div id="clock-choices">
<div id="clock-readings" hidden>
<p>${escapeHtml(words.waitingForClock)} ${escapeHtml(words.deviceClockWrong)}</p>
<dl>
<dt>${escapeHtml(words.serverTime)}</dt><dd><strong id="clock-server"></strong></dd>
<dt>${escapeHtml(words.deviceTime)}</dt><dd><strong id="clock-device"></strong></dd>
</dl>
</div>
<p id="clock-refusal" role="alert" hidden></p>
<div class="clock-actions"><button type="button" id="clock-confirm" class="secondary" disabled>${escapeHtml(words.confirm)}</button>
<button type="button" id="clock-this-device" class="secondary" disabled>${escapeHtml(words.thisDevice)}</button></div>
</div>
<div role="status"><p id="clock-confirmed" hidden>${escapeHtml(words.confirmed)}</p></div>
</div>
<script>
(() => {
  const destination = ${JSON.stringify(destination).replaceAll("<", "\\u003c")};
  const keyLines = ${JSON.stringify(keyLines).replaceAll("<", "\\u003c")};
  const clockLines = ${JSON.stringify(clockLines).replaceAll("<", "\\u003c")};
  const $ = (id) => document.getElementById(id);
  const field = $("clock-key-field");
  const refusal = $("clock-refusal");
  const confirmed = $("clock-confirmed");
  let compares = 0;
  let pressing = false;
  const setPressing = (pressed) => {
    pressing = pressed !== null;
    for (const id of ["clock-continue", "clock-confirm", "clock-this-device"]) {
      const button = $(id);
      const busy = id === pressed;
      button.setAttribute("aria-busy", String(busy));
      button.setAttribute("aria-disabled", String(busy));
      button.disabled = !busy && (pressing || (id !== "clock-continue" && $("clock-readings").hidden));
    }
  };
  const showRefusal = (reason) => {
    refusal.textContent = reason === null ? "" : Object.hasOwn(clockLines, reason)
      ? clockLines[reason] : clockLines.unknown;
    refusal.hidden = reason === null;
  };
  const when = (ms) =>
    new Date(ms).toLocaleString(document.documentElement.lang, {
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  const post = (path, body) =>
    fetch("/restore-clock/" + path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: field.value, ...body }),
    }).then((response) => response.json()).catch(() => null);
  const requestError = (answer, fromClock) => {
    const error = answer?.error;
    const refused = answer === null || error !== undefined;
    const invalid = error?.code === "promotion.break_glass_invalid";
    const line = $("clock-key-error");
    if (invalid) {
      const keyName = error.params?.keyName;
      line.textContent =
        typeof keyName === "string"
          ? keyLines.wrongKey.replace("{keyName}", keyName)
          : keyLines.keyRefused;
      field.setAttribute("aria-describedby", line.id);
    } else {
      field.removeAttribute("aria-describedby");
    }
    field.setAttribute("aria-invalid", invalid ? "true" : "false");
    line.hidden = !invalid;
    $("clock-request-error").hidden = !refused || invalid || fromClock;
    if (invalid) field.focus();
    else if (refused && fromClock && refusal.hidden) showRefusal("unknown");
    return refused;
  };
  const timed = async (path) => {
    const challenge = await post("challenge", {});
    if (typeof challenge?.id !== "string") return challenge?.error ? challenge : null;
    const reading = { challengeId: challenge.id, instantMs: Date.now() };
    return path === "compare"
      ? post("compare?" + new URLSearchParams({ "${BOX_LANGUAGE}": document.documentElement.lang }), {
          ...reading,
          displayZone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
        })
      : post(path, reading);
  };
  const showReadings = (answer) => {
    const compared = typeof answer?.deviceMs === "number" && typeof answer?.serverMs === "number";
    $("clock-readings").hidden = !compared;
    $("clock-confirm").classList.toggle("secondary", answer?.result !== "agrees");
    $("clock-confirm").disabled = !compared;
    $("clock-this-device").disabled = !compared;
    $("clock-device").textContent = compared ? answer.deviceDisplay ?? when(answer.deviceMs) : "";
    $("clock-server").textContent = compared ? answer.serverDisplay ?? when(answer.serverMs) : "";
    return compared;
  };
  const compare = async (fromClock = false, actionReason = null) => {
    const request = ++compares;
    const answer = await timed("compare");
    if (request !== compares || requestError(answer, fromClock) || !confirmed.hidden) return;
    $("clock-step").hidden = false;
    $("clock-continue").classList.add("secondary");
    const compared = showReadings(answer);
    if (compared && (actionReason === null || actionReason === "differs")) {
      showRefusal(answer.result === "differs" ? "differs" : null);
    } else if (!compared && refusal.hidden) {
      showRefusal(answer.result === "same_machine" ? "same_machine" : "challenge");
    }
  };
  $("clock-key").addEventListener("submit", (event) => {
    event.preventDefault();
    if (pressing) return;
    showRefusal(null);
    void compare();
  });
  const press = async (path) => {
    if (pressing) return;
    setPressing(path === "set" ? "clock-this-device" : "clock-confirm");
    compares += 1;
    showRefusal(null);
    try {
      let answer = await timed(path);
      // Confirm against the new reading, since a set alone does not establish agreement.
      if (answer?.status === "set") answer = await timed("confirm");
      if (requestError(answer, true)) return;
      if (answer.result === "confirmed") {
        $("clock-choices").hidden = true;
        confirmed.hidden = false;
      } else {
        const setReason = answer.status === "refused" ? answer.reason ?? "unknown" : null;
        const reason = answer.result === "differs" ? "differs" : setReason;
        showRefusal(reason);
        void compare(true, reason);
      }
    } finally {
      setPressing(null);
    }
  };
  $("clock-confirm").addEventListener("click", () => void press("confirm"));
  $("clock-this-device").addEventListener("click", () => void press("set"));
  // Any answer but the waiting one means the wait is over. A look that fails, or stalls past its
  // deadline, is tried again at the next turn. A refused try drops the confirmation, which the
  // waiting answer says: ask again then.
  const look = async () => {
    const stop = new AbortController();
    const deadline = setTimeout(() => stop.abort(), 5000);
    try {
      const response = await fetch(destination, {
        cache: "no-store",
        headers: { accept: "application/json" },
        signal: stop.signal,
      });
      const text = await response.text();
      let answer = null;
      try {
        answer = JSON.parse(text);
      } catch {}
      if (answer?.error?.code !== "server.waiting_for_clock") {
        field.value = "";
        return location.replace(destination);
      }
      if (answer.error.params?.confirmed === false && !confirmed.hidden) {
        confirmed.hidden = true;
        showReadings(null);
        $("clock-choices").hidden = false;
        void compare();
      }
    } catch {
    } finally {
      clearTimeout(deadline);
    }
    setTimeout(look, 5000);
  };
  setTimeout(look, 5000);
})();
</script>
`,
    },
    query,
  );
}
