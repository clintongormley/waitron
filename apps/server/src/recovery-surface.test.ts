import { RECOVERY_SIGN_IN } from "./i18n/recovery-sign-in.js";
import { EventEmitter, once } from "node:events";
import { mkdtemp, writeFile } from "node:fs/promises";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TLSSocket } from "node:tls";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { chromium } from "playwright";
import { AppError } from "@waitron/shared";
import { VENUE_HOLDER_KINDS } from "@waitron/db";
import { createErrorBoundary } from "@waitron/server-kit";
import "./errors.js";
import { createRotatingFileSink, tee } from "./log-file.js";
import { createLogger } from "./logger.js";
import {
  FRESH,
  afterFailure,
  refusedAtStart,
  refusedWhileRunning,
  type RecoveryState,
} from "./recovery-state.js";
import { recoveryApp, startAgainDraw, type RecoveryDeps } from "./recovery-surface.js";
import { NO_SECRETS } from "./testing/no-secrets.js";
import { reportAndPage, reportAndPageOf } from "./testing/start-failure-report.js";
import { OPERATOR_WORDS } from "./i18n/recovery-page.js";
import { WAITING_PAGE_WORDS } from "./i18n/waiting-page.js";
import { escapeHtml } from "./html-page.js";
import { bottomText } from "./recovery-start-again.js";
import { START_AGAIN_PAGE_WORDS } from "./i18n/start-again-page.js";
import { START_FAILURE_CAUSE_WORDS, START_FAILURE_FRAME_WORDS } from "./i18n/start-failure-page.js";

const state = afterFailure(
  afterFailure(afterFailure(FRESH, "module.config_invalid", new Date()), "x", new Date()),
  "module.config_invalid",
  new Date(),
);

describe("recovery page idle retry", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function listening(overrides: Partial<RecoveryDeps> = {}) {
    vi.useFakeTimers();
    const onRetry = vi.fn(() => Promise.resolve());
    const logDir = join(tmpdir(), crypto.randomUUID());
    const app = recoveryApp({ state, logDir, knownSecrets: NO_SECRETS, onRetry, ...overrides });
    app.startRetry();
    return { app, onRetry };
  }

  const move = "/setup-api/first-setup/resolution/recover";
  it("refuses a move when the automatic retry has already begun", async () => {
    const { app, onRetry } = listening();
    app.post(move, (c) => c.json({ restarting: true }));
    vi.advanceTimersByTime(300_000);
    expect(onRetry).toHaveBeenCalledOnce();
    const response = await app.request(move, { method: "POST" });
    expect(response.status).toBe(409);
    expect(await response.text()).toBe("");
  });

  it("pauses automatic retry for a move and resumes after a refusal", async () => {
    const { app, onRetry } = listening();
    const held = new EventEmitter();
    app.post(move, async (c) => {
      await once(held, "done");
      return c.body(null, 409);
    });
    const answer = app.request(move, { method: "POST" });
    vi.advanceTimersByTime(300_000);
    expect(onRetry).not.toHaveBeenCalled();
    held.emit("done");
    expect((await answer).status).toBe(409);
    vi.advanceTimersByTime(300_000);
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it.each([{}, { uncounted: true as const }])("ignores probes %j", async (options) => {
    const { app, onRetry } = listening(options);
    vi.advanceTimersByTime(299_999);
    await app.request("/recovery-api/status");
    await app.request("/recovery-api/report-sent");
    await app.request("/favicon.ico");
    await app.request("/", { method: "HEAD" });
    await app.request("/api/node/enrol-self", { method: "POST" });
    expect(onRetry).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onRetry).toHaveBeenCalledWith("automatic");
    await app.request("/recovery-api/retry", { method: "POST" });
    vi.advanceTimersByTime(300_000);
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it.each(["form", "report"])("waits five minutes from the last %s or page", async (sent) => {
    const held = new EventEmitter();
    const { app, onRetry } = listening({ freeSpace: () => once(held, "done").then(() => null) });
    app.post("/recovery-api/form", async () => Response.json(await once(held, "done")));
    const form = app.request(`/recovery-api/${sent}`, { method: sent === "form" ? "POST" : "GET" });
    await app.request("/");
    vi.advanceTimersByTime(300_000);
    expect(onRetry).not.toHaveBeenCalled();
    held.emit("done");
    await form;
    vi.advanceTimersByTime(299_999);
    await app.request("/");
    vi.advanceTimersByTime(299_999);
    expect(onRetry).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it.each([
    { refusedAtStart: true as const },
    { state: { ...state, refused: true as const }, uncounted: true as const },
  ])("keeps a refusal manual %j", (options) => {
    const { onRetry } = listening(options);
    vi.advanceTimersByTime(600_000);
    expect(onRetry).not.toHaveBeenCalled();
  });

  it.each([
    [0, "1.2.2", "provisioning.database_ahead"],
    [0, "1.2.2", "migrations.incomplete"],
    [1, "1.2.2", "migrations.apply_failed"],
    [1, "1.2.2", "module.config_invalid"],
    [1, "1.2.2", "storage.disk_full"],
    [1, undefined, "provisioning.database_ahead"],
    [1, "1.2.1", "provisioning.database_ahead"],
  ])("tries again %i times on 1.2.2 after a failure of %s: %s", (times, version, lastErrorCode) => {
    vi.stubGlobal("__WAITRON_RELEASE_VERSION__", { version: "1.2.2" });
    const { onRetry } = listening({
      state: { ...state, ...(version && { version }), lastErrorCode },
    });
    for (const wait of [300_000, 3_300_000]) {
      vi.advanceTimersByTime(wait);
      expect(onRetry).toHaveBeenCalledTimes(times);
    }
  });
});

describe("recoveryApp", () => {
  it("states the count and the last error in the report", async () => {
    const app = recoveryApp({
      knownSecrets: NO_SECRETS,
      state: { ...state, lastFailureAt: new Date(2026, 9, 15, 8, 4).toISOString() },
      logDir: await mkdtemp(join(tmpdir(), "wt-log-")),
      onRetry: vi.fn(),
    });
    vi.stubGlobal("__WAITRON_RELEASE_VERSION__", { version: "1.12.0-rc.1" });
    const { report: body } = await reportAndPage(app).finally(() => vi.unstubAllGlobals());
    expect(body).toContain("\nVersion: 1.12.0-rc.1\n");
    expect(body).toContain("module.config_invalid");
    expect(body).toContain("module.config_invalid at 15 Oct 2026 08:04");
    expect(body).toMatch(/failed 3 times|3 consecutive/i);
  });

  it("serves exactly the same facts as JSON — no extra field leaks", async () => {
    const app = recoveryApp({
      knownSecrets: NO_SECRETS,
      state,
      logDir: await mkdtemp(join(tmpdir(), "wt-log-")),
      onRetry: vi.fn(),
    });
    const res = await app.request("/recovery-api/status");
    // toEqual, not toMatchObject: an unlisted key is never checked, and this unauthenticated
    // route must not leak a log path or a raw error message.
    expect(await res.json()).toEqual({
      failures: 3,
      level: "recovery",
      lastErrorCode: "module.config_invalid",
      lastFailureAt: state.lastFailureAt,
      refused: false,
    });
  });

  it("retry resets the counter and asks for a normal boot", async () => {
    const onRetry = vi.fn(() => Promise.resolve());
    const app = recoveryApp({
      knownSecrets: NO_SECRETS,
      state,
      logDir: await mkdtemp(join(tmpdir(), "wt-log-")),
      onRetry,
    });
    const answer = await app.request("/recovery-api/retry", { method: "POST" });
    expect(await answer.json()).toEqual({ ok: true });
    expect(onRetry).toHaveBeenCalledWith("pressed");
  });

  it.each([
    ["the browser disconnects before the answer is written", ["close"]],
    ["the answer is written and the connection then closes", ["finish", "close"]],
  ])("retry restarts once when %s", async (_, events) => {
    const onRetry = vi.fn(() => Promise.resolve());
    const outgoing = new EventEmitter();
    const app = recoveryApp({
      knownSecrets: NO_SECRETS,
      state,
      logDir: await mkdtemp(join(tmpdir(), "wt-log-")),
      onRetry,
    });
    const response = await app.request("/recovery-api/retry", { method: "POST" }, { outgoing });
    expect(response.status).toBe(200);
    expect(onRetry).not.toHaveBeenCalled();
    for (const event of events) outgoing.emit(event);
    expect(onRetry).toHaveBeenCalledOnce();
    outgoing.emit("close");
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("a retry whose restart fails is logged, leaves nothing unhandled, and the page is still served", async () => {
    const log = vi.fn();
    const app = recoveryApp({
      knownSecrets: NO_SECRETS,
      state,
      logDir: await mkdtemp(join(tmpdir(), "wt-log-")),
      onRetry: () => Promise.reject(new AppError("recovery.rate_limited", {})),
      log,
    });
    expect((await app.request("/recovery-api/retry", { method: "POST" })).status).toBe(200);
    await vi.waitFor(() =>
      expect(log).toHaveBeenCalledWith("error", "server.restart_failed", {
        errorCode: "recovery.rate_limited",
        errno: null,
        reason: null,
      }),
    );
    expect((await app.request("/")).status).toBe(200);
  });

  it("sends the log tail as a text file, not cached, and tolerates no log at all", async () => {
    const logDir = await mkdtemp(join(tmpdir(), "wt-log-"));
    await writeFile(join(logDir, "waitron.log"), "line-one\nline-two\n");
    expect(await bodyFor(logDir)).toContain("line-two");
    const empty = recoveryApp({
      knownSecrets: NO_SECRETS,
      state,
      logDir: await mkdtemp(join(tmpdir(), "wt-log-")),
      onRetry: vi.fn(),
    });
    expect((await empty.request("/")).status).toBe(200);
    const res = await empty.request("/recovery-api/report");
    expect(res.status).toBe(200);
    expect(Object.fromEntries(res.headers)).toMatchObject({
      "content-type": "text/plain; charset=UTF-8",
      "content-disposition": 'attachment; filename="waitron-report.txt"',
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    });
  });
});

/**
 * The real error boundary, logger, sink and report. The boundary logs an `AppError`'s params into the
 * file the report tails, so what keeps a secret out of it is the convention that params never
 * carry one (`apps/server/src/errors.ts`), not the report.
 */
describe("the log tail as a second channel out of the image", () => {
  it("reports an AppError's params after the real error boundary logs them", async () => {
    const logDir = await mkdtemp(join(tmpdir(), "wt-log-"));
    const log = createLogger(
      createRotatingFileSink({ dir: logDir, maxBytes: 1_000_000, maxFiles: 2 }),
      () => new Date(),
    );
    const run = createErrorBoundary({ "server.config_invalid": 400 }, "probe.failed");
    const api = new Hono();
    api.get("/boom", (c) =>
      run(c, log, () => {
        // Not a secret: the point is the channel, which a secret param would travel too.
        throw new AppError("server.config_invalid", {
          variable: "WAITRON_PROBE",
          reason: "<param-from-outside-the-image>",
        });
      }),
    );
    expect((await api.request("/boom")).status).toBe(400);

    const { report, page } = await reportAndPageOf(state, logDir);
    expect(report).toContain("WAITRON_PROBE");
    expect(report).toContain("<param-from-outside-the-image>");
    expect(page.body).not.toContain("<param-from-outside-the-image>");

    // The control, in the other direction: the same state with no log to tail carries neither, so
    // the assertions above are reading the TAIL and not some other part of the page.
    const { both: withoutLog } = await reportAndPageOf(state, "/nonexistent");
    expect(withoutLog).not.toContain("WAITRON_PROBE");
  });
});

/**
 * One logger feeds both stdout and the `waitron.log` the report tails (`boot.ts`), so a caught
 * error's own words logged by any module reach it. The file sink is what redacts.
 */
describe("the caught error's own words in the report", () => {
  it("masks a URL password logged by any module, and keeps the installer's stdout copy", async () => {
    const logDir = await mkdtemp(join(tmpdir(), "wt-log-"));
    const stdout: string[] = [];
    // Wired exactly as `boot.ts` wires the process logger: one logger, tee'd to stdout and to the
    // real rotating file sink in a real directory.
    const log = createLogger(
      tee(
        (line) => stdout.push(line),
        createRotatingFileSink({ dir: logDir, maxBytes: 1_000_000, maxFiles: 2 }),
      ),
      () => new Date(),
    );
    log("warn", "mail.send_failed", {
      message: "connect ECONNREFUSED smtp://mailer:hunter2@smtp.example:587",
    });

    const { report: body, both } = await reportAndPageOf(state, logDir);
    expect(both).not.toContain("hunter2");
    // The control, in the other direction: the line IS in the report, masked. Without it the
    // assertion above would pass against a report that holds no tail at all.
    expect(body).toContain("mail.send_failed");
    expect(body).toContain("smtp://mailer:***@smtp.example:587");
    // Stdout is the installer's channel and keeps the line whole: masked, a wrong password and no
    // password would look the same.
    expect(stdout.join("")).toContain("hunter2");
  });
});

const NEVER_WIPE_CA =
  /\besborr|\belimina|\brestableix|\brestablix|\breinicialitza|\bformata|\bbuida|\bsuprim/i;
const NEVER_WIPE_ES = /\bborra|\bborrar|\belimina|\brestablece|\bresetea|\bformatea|\bvacía/i;

/** The page as an operator sees it, for one recorded failure code. */
async function pageResponse(
  lastErrorCode: string | null,
  options: { holderKind?: RecoveryState["holderKind"]; acceptLanguage?: string } = {},
): Promise<Response> {
  const { holderKind, acceptLanguage } = options;
  const app = recoveryApp({
    knownSecrets: NO_SECRETS,
    state: {
      failures: 3,
      level: "recovery",
      lastErrorCode,
      lastFailureAt: new Date().toISOString(),
      clears: 0,
      ...(holderKind === undefined ? {} : { holderKind }),
    },
    logDir: "/nonexistent",
    onRetry: vi.fn(),
  });
  return await app.request(
    "/",
    acceptLanguage === undefined ? {} : { headers: { "Accept-Language": acceptLanguage } },
  );
}

const SPANISH = "es-ES,es;q=0.9";
const LOCALES = [
  ["en-GB", "en-GB"],
  ["es-ES", SPANISH],
] as const;

// Fixed on purpose: a table read here would pass a page that renders the wrong row of it.
const ENGLISH_CHROME = [
  "<title>Waitron did not start</title>",
  "<h1>Waitron did not start</h1>",
  '<button type="submit">Try again</button>',
];
const SPANISH_CHROME = [
  "<title>Waitron no ha arrancado</title>",
  "<h1>Waitron no ha arrancado</h1>",
  '<button type="submit">Reintentar</button>',
];

describe("the page's language", () => {
  const code = "provisioning.database_holder_stalled";
  const english = "Part of Waitron is stuck.";
  const spanish = "Una parte de Waitron se ha quedado bloqueada.";

  it("switches a recovery card in both directions without signing in", async () => {
    const app = recoveryApp({
      knownSecrets: NO_SECRETS,
      state,
      logDir: "/nonexistent",
      onRetry: vi.fn(),
    });
    await using browser = await chromium.launch();
    const page = await browser.newPage({ locale: "en-GB" });
    await page.route("https://box.example/**", async (route) => {
      const request = route.request();
      const answer = await app.request(request.url(), { headers: request.headers() });
      await route.fulfill({
        status: answer.status,
        headers: Object.fromEntries(answer.headers),
        body: await answer.text(),
      });
    });
    await page.goto("https://box.example/");
    expect(await page.locator("html").getAttribute("lang")).toBe("en-GB");
    await page.locator(".box-languages summary").click();
    await page.getByRole("link", { name: "Español" }).click({ timeout: 1_000 });
    expect(await page.locator("html").getAttribute("lang")).toBe("es-ES");
    expect(await page.getByRole("heading", { level: 1 }).innerText()).toBe(
      "Waitron no ha arrancado",
    );
    await page.locator(".box-languages summary").click();
    await page.getByRole("link", { name: "English" }).click({ timeout: 1_000 });
    expect(await page.locator("html").getAttribute("lang")).toBe("en-GB");
    expect(await page.getByRole("heading", { level: 1 }).innerText()).toBe("Waitron did not start");
    expect(await page.context().cookies()).toEqual([]);
  });

  it("is Spanish, and only Spanish, when the browser prefers Spanish", async () => {
    const res = await pageResponse(code, { acceptLanguage: SPANISH });
    const body = await res.text();
    expect(body).toContain('<html lang="es-ES">');
    for (const line of SPANISH_CHROME) expect(body).toContain(line);
    expect(body).toContain(spanish);
    for (const line of ENGLISH_CHROME) expect(body).not.toContain(line);
    expect(body).not.toContain(english);
    expect(res.headers.get("Vary")).toBe("Accept-Language");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  for (const [label, acceptLanguage] of [
    ["an English browser", "en-GB"],
    ["no Accept-Language header", undefined],
    ["a language the page does not have", "fr-FR"],
    ["a malformed header", ";;q=zz,"],
  ] as const) {
    it(`is English, and only English, for ${label}`, async () => {
      const res = await pageResponse(code, acceptLanguage === undefined ? {} : { acceptLanguage });
      const body = await res.text();
      expect(body).toContain('<html lang="en-GB">');
      for (const line of ENGLISH_CHROME) expect(body).toContain(line);
      expect(body).toContain(english);
      for (const line of SPANISH_CHROME) expect(body).not.toContain(line);
      expect(body).not.toContain(spanish);
      expect(res.headers.get("Vary")).toBe("Accept-Language");
      expect(res.headers.get("Cache-Control")).toBe("no-store");
    });
  }

  it("reports none and never when nothing has failed yet", async () => {
    const report = await bodyFor("/nonexistent", SPANISH, FRESH);
    expect(report).toContain("Last error: none at never");
    expect(report).toContain("Level: normal. Failed 0 times.");
  });

  it("links the declaration from About Waitron, in both languages", async () => {
    const app = recoveryApp({
      knownSecrets: NO_SECRETS,
      state,
      logDir: "/nonexistent",
      onRetry: vi.fn(),
    });
    for (const [lang, acceptLanguage] of LOCALES) {
      const body = await (
        await app.request("/", { headers: { "Accept-Language": acceptLanguage } })
      ).text();
      expect(body).toContain(`<html lang="${lang}">`);
      expect(body).toContain(
        `<a class="quiet" href="/legal/declaration" aria-label="${START_FAILURE_FRAME_WORDS[lang].about}">`,
      );
    }
  });

  // The three strings from outside the image are reported as they came.
  it("reports the code, the time and the log tail as they came", async () => {
    const logDir = await mkdtemp(join(tmpdir(), "wt-log-"));
    await writeFile(join(logDir, "waitron.log"), `<img src=x onerror="alert(1)">\n`);
    const at = `2026-09-25T10:00:00.000Z<b>`;
    const app = recoveryApp({
      knownSecrets: NO_SECRETS,
      state: {
        failures: 2,
        level: "normal",
        lastErrorCode: `<script>"'&`,
        lastFailureAt: at,
        clears: 0,
      },
      logDir,
      onRetry: vi.fn(),
    });
    for (const [, language] of LOCALES) {
      const { report, page } = await reportAndPage(app, language);
      for (const outside of [`<script>"'&`, `${at}\n`, `\n<img src=x onerror="alert(1)">\n`])
        expect(report).toContain(outside);
      for (const markup of [`<script>"'&`, "<b>", "<img"]) expect(page.body).not.toContain(markup);
    }
  });
});

describe("curated operator text", () => {
  it("never suggests wiping anything in any language", () => {
    // The title of a reset that did not happen.
    const { notReset, ...english } = START_FAILURE_CAUSE_WORDS["en-GB"];
    expect(notReset).toBe("This box has not been reset");
    const kept = OPERATOR_WORDS["setup.start_again_kept"]!;
    const text = (lang: keyof typeof START_FAILURE_CAUSE_WORDS, causes: object) =>
      [
        ...Object.values({ ...causes, ...START_FAILURE_FRAME_WORDS[lang] }),
        kept[lang].action,
        WAITING_PAGE_WORDS[lang].carryOn.failed,
      ].join("\n");
    expect(text("en-GB", english)).not.toMatch(/\bwipe\b|\berase\b|\bdelete\b|\breset\b/i);
    expect(text("es-ES", START_FAILURE_CAUSE_WORDS["es-ES"])).not.toMatch(NEVER_WIPE_ES);
    for (const lang of ["ca-ES", "ca-ES-valencia"] as const)
      expect(text(lang, START_FAILURE_CAUSE_WORDS[lang])).not.toMatch(NEVER_WIPE_CA);
  });
});

describe("a start refused by a holder that stopped", () => {
  const code = "provisioning.database_holder_stalled";
  const names: Record<string, string> = {
    server: "the main Waitron program",
    restore: "a restore from a backup",
    rejoin: "a rejoin of this box to its venue",
    provisioning: "the Waitron setup command",
    script: "another Waitron program",
  };

  it("names each kind of holder in the report alone", async () => {
    expect(Object.keys(names).sort()).toEqual([...VENUE_HOLDER_KINDS].sort());
    for (const kind of VENUE_HOLDER_KINDS) {
      const stopped = { ...state, lastErrorCode: code, holderKind: kind };
      const { page, report } = await reportAndPageOf(stopped, "/nonexistent");
      expect(report).toContain(`\nStuck program: ${names[kind]}\n`);
      expect(page.body).not.toContain(names[kind]);
    }
  });

  it("puts the recorded kind in the status JSON, which is from a closed set", async () => {
    const app = recoveryApp({
      knownSecrets: NO_SECRETS,
      state: { ...state, lastErrorCode: code, holderKind: "rejoin" },
      logDir: "/nonexistent",
      onRetry: vi.fn(),
    });
    expect(await (await app.request("/recovery-api/status")).json()).toEqual({
      failures: 3,
      level: "recovery",
      lastErrorCode: code,
      lastFailureAt: state.lastFailureAt,
      holderKind: "rejoin",
      refused: false,
    });
  });
});

/** One line as the entrypoint writes it (`node-entry.ts`), through the real logger. */
const line = (
  event: string,
  fields: Record<string, unknown> = {},
  at = "2026-09-26T12:55:42.275Z",
) => JSON.stringify({ ...fields, at, level: "info", event });

async function logWith(lines: readonly string[]): Promise<string> {
  const logDir = await mkdtemp(join(tmpdir(), "wt-log-"));
  await writeFile(join(logDir, "waitron.log"), `${lines.join("\n")}\n`);
  return logDir;
}

const bodyFor = async (logDir: string, acceptLanguage?: string, shown: RecoveryState = state) =>
  (await reportAndPageOf(shown, logDir, acceptLanguage)).report;

it("shows only the last 200 lines, newest first, with literal markup and each failure once", async () => {
  const logDir = await logWith([
    "cut here",
    ...Array.from({ length: 196 }, (_, i) => line("probe", { i })),
    line("server.boot_failed", { detail: "<same>" }),
    "<raw>",
    line("server.boot_failed", { detail: "<same>" }),
    line("<event>", { requestId: "<id>", note: "<script>bad" }),
  ]);
  const { details, report } = await reportAndPageOf(state, logDir);
  for (const output of [details, report]) expect(output).not.toContain("cut here");
  expect(details.match(/&lt;same&gt;/g)).toHaveLength(2);
  expect(details).toContain("Request &lt;id&gt;");
  expect(details).toContain("note=&lt;script&gt;bad");
  expect(details).not.toContain("<event>");
  expect(details).toContain("&lt;event&gt;");
  expect(details).toContain("i=0");
  expect(details).toContain("i=195");
  expect(details.indexOf("&lt;event&gt;")).toBeLessThan(details.indexOf("&lt;raw&gt;"));
  expect(report.indexOf("<event>")).toBeGreaterThan(report.indexOf("<raw>"));
});
it("repeats the settings fault below the title in Technical details", async () => {
  const { details } = await reportAndPageOf(
    { ...state, lastErrorCode: "server.config_invalid" },
    "/nonexistent",
  );
  expect(details).toContain(escapeHtml("This box's settings are damaged or missing."));
});
it("explains an incomplete start even without log lines", async () => {
  const { details } = await reportAndPageOf(
    { ...state, lastErrorCode: "server.boot_incomplete" },
    "/nonexistent",
  );
  expect(details).toContain("The start stopped before the box could write why.");
  expect(details).toContain("No log lines yet.");
});
const DETAIL = [
  "DrizzleError: Failed to run the query 'ALTER TABLE `devices` DROP COLUMN `has_cash_drawer`;'",
  "    at runMigrations (file:///app/server.js:1:1)",
  "caused by: Error: no such column: new.has_cash_drawer",
].join("\n");

it.each([
  ["a stopped box", refusedWhileRunning, {}],
  ["a failed start", afterFailure, {}],
  ["a refused start", refusedAtStart, { refusedAtStart: true as const }],
])("keeps what only the report says off the page of %s", async (_name, fail, extra) => {
  const triggers = { missing: ["sales_append_only_update"], altered: ["payments_append_only"] };
  const loggedAt = "2026-09-26T12:55:42.275Z";
  const loggedYear = loggedAt.slice(0, 4);
  const app = recoveryApp({
    knownSecrets: NO_SECRETS,
    state: fail(FRESH, "append_only.triggers_changed", new Date(2031, 9, 11, 10, 0), triggers),
    logDir: await logWith([line("server.boot_failed", { detail: "probe why" }, loggedAt)]),
    onRetry: vi.fn(),
    freeSpace: async () => 4_321,
    ...extra,
  });
  const names = fail === refusedWhileRunning ? [...triggers.missing, ...triggers.altered] : [];
  const kept = [
    "append_only.triggers_changed",
    "2031",
    loggedYear,
    "4 kB",
    "probe why",
    "boot_failed",
  ];
  for (const [, language] of LOCALES) {
    const { page, report, details } = await reportAndPage(app, language);
    if (language === "en-GB") expect(details.includes("Failed starts")).toBe(fail === afterFailure);
    // The start's random id can itself hold either year.
    const startId = /<meta name="waitron-start" content="[0-9a-f-]{36}">/;
    expect(page.body).toMatch(startId);
    const body = page.body.replace(startId, "");
    for (const text of [...kept, ...names]) {
      expect(report).toContain(text);
      expect(body).not.toContain(text);
    }
    expect(page.body).not.toMatch(/<pre|<dl|<h2/);
  }
});

describe("the last failed start's detail", () => {
  it("is shown in full, line by line, under its own heading, in English to a Spanish browser too", async () => {
    const logDir = await logWith([
      line("server.stopped", {}, "2026-09-26T12:54:09.000Z"),
      line("server.boot_started"),
      line(
        "server.boot_failed",
        { errorCode: "unknown", detail: DETAIL },
        new Date(2026, 8, 26, 14, 55, 42).toISOString(),
      ),
    ]);
    const english = await bodyFor(logDir);
    expect(english).toContain("Why the last start failed (26 Sep 2026 14:55)");
    expect(english).toContain(DETAIL);
    const spanish = await bodyFor(logDir, SPANISH);
    expect(spanish).toBe(english);
  });

  it("is shown however many lines follow it, though the tail no longer reaches it", async () => {
    const after = Array.from({ length: 250 }, (_, index) => line("probe.later", { index }));
    const logDir = await logWith([
      line("server.boot_started"),
      line("server.boot_failed", { errorCode: "unknown", detail: DETAIL }),
      ...after,
    ]);
    const body = await bodyFor(logDir);
    expect(body).toContain(DETAIL);
    // The control: the failure's own line is outside the tail.
    expect(body).not.toContain('"event":"server.boot_failed"');
  });

  // A start that hung or was killed records no failure; an older one would describe another start.
  it("is not shown when a later start began and recorded no failure", async () => {
    const logDir = await logWith([
      line("server.boot_started"),
      line("server.boot_failed", { errorCode: "unknown", detail: "an older failure" }),
      line("server.boot_started"),
    ]);
    const body = await bodyFor(logDir);
    expect(body).not.toContain("Why the last start failed");
    // The control: the older failure is still in the tail.
    expect(body).toContain("an older failure");
  });

  it("is sent as it was logged, for the report is plain text", async () => {
    const logDir = await logWith([
      line(
        "server.boot_failed",
        { errorCode: "unknown", detail: `<img src=x onerror="alert(1)">` },
        "no <time>",
      ),
    ]);
    const body = await bodyFor(logDir);
    expect(body).toContain("Why the last start failed (no <time>)");
    expect(body).toContain('<img src=x onerror="alert(1)">');
  });

  it("skips a torn line and a failure line with no detail, without throwing", async () => {
    const logDir = await logWith([
      line("server.boot_failed", { errorCode: "unknown", detail: "the real one" }),
      line("server.boot_failed", { errorCode: "unknown" }),
      '{"event":"server.boot_failed","detail":"torn',
    ]);
    const body = await bodyFor(logDir);
    expect(body).toMatch(/Why the last start failed.*\nthe real one\n/);
  });

  // One JSON line with its line breaks escaped is unreadable in the tail.
  it("is laid out line by line in the tail too, for every failed start in it", async () => {
    const logDir = await logWith([
      line("server.boot_started"),
      line("server.boot_failed", { errorCode: "unknown", detail: "first attempt\ncaused by: A" }),
      line("server.boot_started"),
      line("server.boot_failed", { errorCode: "unknown", detail: DETAIL }),
    ]);
    const tail = (await bodyFor(logDir)).split("\nLog tail (times in UTC)\n")[1]!;
    expect(tail).toContain("first attempt\ncaused by: A");
    expect(tail).toContain(DETAIL);
    expect(tail).toContain(
      JSON.stringify({
        errorCode: "unknown",
        at: "2026-09-26T12:55:42.275Z",
        level: "info",
        event: "server.boot_failed",
      }),
    );
    expect(tail).not.toContain("\\n");
  });

  it("is absent with no log at all", async () => {
    expect(await bodyFor("/nonexistent")).not.toContain("Why the last start failed");
  });
});

describe("a box the running server stopped", () => {
  const refused = refusedWhileRunning(
    afterFailure(FRESH, "x", new Date()),
    "append_only.triggers_changed",
    new Date("2026-10-11T10:00:00Z"),
    { missing: ["sales_append_only_update"], altered: ["x<y"] },
  );
  const appFor = (current: RecoveryState) =>
    recoveryApp({
      knownSecrets: NO_SECRETS,
      state: current,
      logDir: "/nonexistent",
      onRetry: vi.fn(),
    });

  const reportFor = (current: RecoveryState) => bodyFor("/nonexistent", undefined, current);

  it("says it stopped while running, in place of the count", async () => {
    const body = await reportFor(refused);
    expect(body).toContain("\nLevel: recovery. Stopped while running.\n");
    expect(body).not.toMatch(/Failed \d+ times/);
  });

  it("names the triggers that stopped it, under the status line", async () => {
    expect(await reportFor(refused)).toMatch(
      /\nLevel: .*\nMissing triggers: sales_append_only_update\nChanged triggers: x<y\n/,
    );
  });

  it("joins several names, and shows no line for an empty list", async () => {
    const body = await reportFor({
      ...refused,
      refusedTriggers: { missing: ["a", "b"], altered: [] },
    });
    expect(body).toContain("\nMissing triggers: a, b\n");
    expect(body).not.toContain("Changed triggers");
  });

  it("shows no names line for a refusal that recorded none", async () => {
    const { page, both } = await reportAndPage(appFor({ ...refused, refusedTriggers: undefined }));
    expect(page.body).toContain(
      "<h1>Waitron stopped to protect this restaurant&#39;s invoices</h1>",
    );
    expect(both).not.toContain("Missing triggers");
    expect(both).not.toContain("Changed triggers");
  });

  it("masks a password in a name", async () => {
    const app = appFor({
      ...refused,
      refusedTriggers: { missing: ["postgres://u:secret@h/db"], altered: [] },
    });
    const { report, both } = await reportAndPage(app);
    expect(report).toContain("\nMissing triggers: postgres://u:***@h/db\n");
    expect(both).not.toContain("secret");
  });

  it("masks a password in one name without swallowing the next", async () => {
    const app = appFor({
      ...refused,
      refusedTriggers: {
        missing: ["https://h/db?password=s", "sales_append_only_update"],
        altered: [],
      },
    });
    const { report, both } = await reportAndPage(app);
    expect(report).toContain(
      "\nMissing triggers: https://h/db?password=***, sales_append_only_update\n",
    );
    expect(both).not.toContain("password=s");
  });

  it("fits a phone in the saved theme, with long trigger names and log lines left to the report", async () => {
    const logDir = await mkdtemp(join(tmpdir(), "wt-log-"));
    await writeFile(join(logDir, "waitron.log"), "log-" + "x".repeat(512));
    const app = recoveryApp({
      knownSecrets: NO_SECRETS,
      state: { ...refused, refusedTriggers: { missing: ["t".repeat(512)], altered: [] } },
      logDir,
      onRetry: vi.fn(),
    });
    const body = await (await app.request("/")).text();
    await using browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route("https://box.example/", (route) =>
      route.fulfill({ body, contentType: "text/html" }),
    );
    await page.addInitScript(() => localStorage.setItem("waitron-theme", "dark"));
    await page.goto("https://box.example/");
    expect(await page.locator("main > header svg").count()).toBe(1);
    expect(await page.locator("html").getAttribute("data-theme")).toBe("dark");
    expect(await page.locator("html").evaluate((root) => root.scrollWidth)).toBe(390);
    expect(await page.locator("pre").count()).toBe(0);
  });

  it("shows no names for a box that failed to start", async () => {
    const unshown = { ...state, refusedTriggers: { missing: ["a"], altered: ["b"] } };
    const { both } = await reportAndPageOf(unshown, "/nonexistent");
    expect(both).not.toContain("Missing triggers");
    expect(both).not.toContain("Changed triggers");
  });

  it("still shows the count for a box that failed to start", async () => {
    const body = await reportFor(state);
    expect(body).toContain("Level: recovery. Failed 3 times.");
    expect(body).not.toContain("Stopped while running.");
  });

  it("reports the refusal in the status JSON", async () => {
    expect(await (await appFor(refused).request("/recovery-api/status")).json()).toEqual({
      failures: 1,
      level: "recovery",
      lastErrorCode: "append_only.triggers_changed",
      lastFailureAt: "2026-10-11T10:00:00.000Z",
      refused: true,
    });
  });
});

describe("the full-disk page's free space and uncounted start", () => {
  const diskFull: RecoveryState = {
    ...FRESH,
    level: "recovery",
    lastErrorCode: "storage.disk_full",
  };

  function appWith(extra: Partial<Parameters<typeof recoveryApp>[0]>, base = diskFull) {
    return recoveryApp({
      knownSecrets: NO_SECRETS,
      state: base,
      logDir: "/nonexistent",
      onRetry: vi.fn(),
      ...extra,
    });
  }

  const bodyOf = async (app: Hono) => await (await app.request("/recovery-api/report")).text();

  it.each([
    [1_234_567_890, "1.2 GB"],
    [4_321, "4 kB"],
    [0, "0 MB"],
    [300_000_000, "300 MB"],
    [null, "unknown"],
  ])("shows the free space on the box's disk under the status line (%s)", async (bytes, shown) => {
    expect(await bodyOf(appWith({ freeSpace: async () => bytes }))).toContain(
      `\nLevel: recovery. Failed 0 times.\nFree space on the box's disk: ${shown}.\n`,
    );
  });

  it("reads free space again on every request", async () => {
    const freeSpace = vi
      .fn<() => Promise<number | null>>()
      .mockResolvedValueOnce(5_000_000)
      .mockResolvedValueOnce(9_000_000);
    const app = appWith({ freeSpace });
    expect(await bodyOf(app)).toContain("Free space on the box's disk: 5 MB.");
    expect(await bodyOf(app)).toContain("Free space on the box's disk: 9 MB.");
    expect(freeSpace).toHaveBeenCalledTimes(2);
  });

  it("still serves the report when reading free space fails", async () => {
    const app = appWith({ freeSpace: () => Promise.reject(new Error("statfs failed")) });
    const res = await app.request("/recovery-api/report");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Free space on the box's disk: unknown.");
  });

  it("logs a free-space read that fails or finds nothing, and serves the same report", async () => {
    const quiet = await bodyOf(appWith({ freeSpace: async () => null }));
    const log = vi.fn();
    const failing = appWith({
      freeSpace: () => Promise.reject(Object.assign(new Error("statfs failed"), { code: "EIO" })),
      log,
    });
    const res = await failing.request("/recovery-api/report");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(quiet);
    expect(log).toHaveBeenCalledWith("warn", "recovery.free_space_unreadable", { errno: "EIO" });

    const nothing = vi.fn();
    expect(await bodyOf(appWith({ freeSpace: async () => null, log: nothing }))).toBe(quiet);
    expect(nothing).toHaveBeenCalledWith("warn", "recovery.free_space_unreadable", {
      errno: null,
    });

    const read = vi.fn();
    await bodyOf(appWith({ freeSpace: async () => 0, log: read }));
    expect(read).not.toHaveBeenCalled();
  });

  it("shows no free-space line when none is given", async () => {
    for (const language of ["en-GB", SPANISH]) {
      const { both: body } = await reportAndPage(appWith({}), language);
      expect(body).not.toContain("Free space");
      expect(body).not.toContain("Espacio libre");
    }
  });

  it("keeps /recovery-api/status to its named fields", async () => {
    const app = appWith(
      { freeSpace: async () => 1_228_800 },
      { ...diskFull, holderKind: "server" },
    );
    const json = (await (await app.request("/recovery-api/status")).json()) as object;
    expect(Object.keys(json).sort()).toEqual([
      "failures",
      "holderKind",
      "lastErrorCode",
      "lastFailureAt",
      "level",
      "refused",
    ]);
  });

  it("says a start that could not be counted was not counted", async () => {
    const english = await bodyOf(appWith({ uncounted: true }));
    expect(english).toContain("\nLevel: recovery. This start was not counted: the disk is full.\n");
    expect(english).not.toContain("Failed 0 times");
    const refused = appWith({ uncounted: true }, { ...diskFull, refused: true });
    const stopped = await bodyOf(refused);
    expect(stopped).toContain("Stopped while running.");
    expect(stopped).not.toContain("This start was not counted");
  });
});

describe("a start refused before it began", () => {
  const CODES = [
    "setup.start_again_incomplete",
    "setup.start_again_files_found",
    "setup.start_again_kept",
    "setup.start_again_move_unfinished",
  ] as const;

  const refusedApp = (code: string) =>
    recoveryApp({
      knownSecrets: NO_SECRETS,
      state: { ...FRESH, level: "recovery", lastErrorCode: code },
      logDir: "/nonexistent",
      onRetry: vi.fn(),
      refusedAtStart: true,
    });
  const refusedPage = async (code: string, language: string) =>
    (await reportAndPage(refusedApp(code), language)).page.body;

  it.each(CODES)(
    "says a refused %s start was not counted, and never mentions the disk",
    async (code) => {
      const { report, both: english } = await reportAndPage(refusedApp(code));
      expect(report).toContain(
        "\nLevel: recovery. This start was refused before it began, and was not counted.\n",
      );
      expect(english).not.toContain("Failed 0 times");
      expect(english).not.toMatch(/disk/i);
      const spanish = await refusedPage(code, SPANISH);
      expect(spanish).not.toMatch(/disco/i);
    },
  );
  it("neither refused start sends the person to someone else, in either language", async () => {
    for (const code of CODES) {
      for (const lang of ["en-GB", "es-ES"] as const) {
        const page = await refusedPage(code, lang);
        expect(page, `${code} ${lang}`).not.toMatch(/whoever installed/i);
        expect(page, `${code} ${lang}`).not.toMatch(/quien instaló/i);
      }
    }
  });

  it("never suggests deleting in the Start again choices or confirmation prompts", () => {
    const NEVER_DELETE_CA = new RegExp(`${NEVER_WIPE_CA.source}|\\btre[tu]|\\btrau`, "i");
    const NEVER_DELETE_EN = /\bwipe\b|\berase\b|\bdelet|\breset\b|\bremov/i;
    const NEVER_DELETE_ES = new RegExp(`${NEVER_WIPE_ES.source}|\\bquit|\\bquít|\\bsuprim`, "i");
    expect(NEVER_DELETE_EN.test("The files were deleted.")).toBe(true);
    expect(NEVER_DELETE_ES.test("Quítalo.")).toBe(true);
    expect(NEVER_DELETE_EN.test("Delete these files.")).toBe(true);
    expect(NEVER_DELETE_ES.test("Borra estos archivos.")).toBe(true);
    const strings = (text: (typeof START_AGAIN_PAGE_WORDS)[keyof typeof START_AGAIN_PAGE_WORDS]) =>
      Object.entries({
        ...text,
        throttled: `${text.throttled(1)} ${text.throttled(5)}`,
      });
    const checked = { "en-GB": NEVER_DELETE_EN, "es-ES": NEVER_DELETE_ES } as const;
    for (const lang of ["en-GB", "es-ES", "ca-ES", "ca-ES-valencia"] as const) {
      const pattern = lang === "en-GB" || lang === "es-ES" ? checked[lang] : NEVER_DELETE_CA;
      const entries = strings(START_AGAIN_PAGE_WORDS[lang]);
      for (const kind of ["insecure", "otherPage", "notFinished", "moveUnavailable"] as const)
        entries.push([kind, bottomText({ kind }, lang)]);
      expect(entries.length, lang).toBe(11);
      for (const [key, value] of entries) {
        expect(typeof value, `${lang} ${key}`).toBe("string");
        expect(value, `${lang} ${key}`).not.toMatch(pattern);
      }
    }
  });
});

describe("recoveryApp's Start again choice", () => {
  const sockets: TLSSocket[] = [];
  afterEach(() => {
    for (const socket of sockets.splice(0)) socket.destroy();
  });
  const tls = () => {
    const socket = new TLSSocket(new Socket());
    sockets.push(socket);
    return { incoming: { socket } };
  };
  type StartAgain = NonNullable<RecoveryDeps["startAgain"]>;
  const SURVEY: StartAgain["survey"] = {
    kind: "choice",
    attemptId: "attempt",
    frozenDigest: "frozen",
    markerSha256: "marker",
    units: [
      {
        root: "venue",
        path: "venue.db",
        why: "not-created",
        pieces: ["venue.db"],
        entries: [{ path: "venue.db", type: "file", ino: "1", size: "10", mtimeNs: "1" }],
      },
    ],
    digest: "d".repeat(64),
  };
  const FOUND = {
    "en-GB": "There is data on this box that may belong to a restaurant.",
    "es-ES": "En este servidor hay datos que pueden ser de un restaurante.",
  };
  const AGAIN = {
    "en-GB": "<h1>Setting up this box again did not finish</h1>",
    "es-ES": `<h1>${START_FAILURE_CAUSE_WORDS["es-ES"].again}</h1>`,
  };
  const KEPT = OPERATOR_WORDS["setup.start_again_kept"]!["en-GB"];
  const WORDS = START_AGAIN_PAGE_WORDS["en-GB"];
  const FORM_ACTION = 'action="/recovery-api/start-again?';
  const RETRY_ACTION = 'action="/recovery-api/retry?';

  function startAgainOf(choose?: StartAgain["choose"]) {
    const onFinished = vi.fn(() => Promise.resolve());
    const startAgain: StartAgain = {
      roots: { stateDir: "/box/state", venueDir: "/box/venue" },
      survey: SURVEY,
      environmentKeys: {},
      onFinished,
      choose: choose ?? (() => Promise.resolve({ choice: "keep" as const })),
      now: () => new Date("2026-10-27T10:00:00.000Z"),
    };
    return { onFinished, startAgain };
  }
  const filesFoundDeps = (startAgain: StartAgain, log?: RecoveryDeps["log"]): RecoveryDeps => ({
    knownSecrets: NO_SECRETS,
    state: refusedAtStart(FRESH, "setup.start_again_files_found", new Date()),
    refusedAtStart: true,
    logDir: "/nonexistent",
    onRetry: vi.fn(),
    startAgain,
    ...(log === undefined ? {} : { log }),
  });
  function app(choose?: StartAgain["choose"], log?: RecoveryDeps["log"]) {
    const { onFinished, startAgain } = startAgainOf(choose);
    return { onFinished, app: recoveryApp(filesFoundDeps(startAgain, log)) };
  }
  const MOVED = () =>
    Promise.resolve({
      choice: "move" as const,
      setAside: {
        state: "records/set-aside/s1/state",
        venue: "records/set-aside/s1/venue",
      },
    });
  const throwingOnChoice: RecoveryDeps["log"] = (_level, event) => {
    if (event === "recovery.start_again_choice") throw new Error("log sink failed");
  };
  const login = { email: "a@b.test", password: "pw" };
  const choose = (target: ReturnType<typeof app>["app"], choice: "keep" | "move" | "stop") =>
    target.request(
      "/recovery-api/start-again",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ ...login, choice, listed: SURVEY.digest }).toString(),
      },
      tls(),
    );

  it("switches the refusal in place and shows the restart after Move without submitting the choice again", async () => {
    const chooser = vi.fn<NonNullable<StartAgain["choose"]>>(MOVED);
    chooser.mockRejectedValueOnce(new AppError("setup.owner_required", {}));
    const { app: surface } = app(chooser);
    await using browser = await chromium.launch();
    const page = await browser.newPage({ locale: "en-GB" });
    await page.route("https://box.example/**", async (route) => {
      const request = route.request();
      const answer = await surface.request(
        request.url(),
        {
          method: request.method(),
          headers: request.headers(),
          body: request.postData(),
        },
        tls(),
      );
      await route.fulfill({
        status: answer.status,
        headers: Object.fromEntries(answer.headers),
        body: await answer.text(),
      });
    });
    await page.goto("https://box.example/");
    await page.locator(".box-languages summary").click();
    await page.getByRole("link", { name: "Español" }).click({ timeout: 1_000 });
    page.setDefaultTimeout(2000);
    await page.locator('a.row[href*="set-up"]').click();
    await page.locator('button[value="stop"]:focus').waitFor();
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Parar");
    await page.locator("#start-again-password").fill("pw");
    await page.locator("#start-again-password").press("Enter");
    expect(await page.locator("a.row").count()).toBe(2);
    expect(chooser).not.toHaveBeenCalled();
    await page.locator('a.row[href*="recover"]').click();
    const proceed = page.locator('button[value="move"]');
    await page.locator("#recovery-email").fill(login.email);
    await proceed.click();
    const marked = page.locator("input[required][aria-invalid=true]");
    expect(await marked.count()).toBe(1);
    expect(await proceed.isEnabled()).toBe(false);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("start-again-password");
    await page.locator("#start-again-password").fill("pw");
    expect(await marked.count()).toBe(0);
    expect(await proceed.isEnabled()).toBe(true);
    await proceed.click();
    expect(await page.locator("html").getAttribute("lang")).toBe("es-ES");
    expect(
      await page.getByText(RECOVERY_SIGN_IN["es-ES"].wrongEmail, { exact: true }).isVisible(),
    ).toBe(true);
    expect(await page.locator("#recovery-email").inputValue()).toBe(login.email);
    expect(await page.locator("#start-again-password").inputValue()).toBe("");
    const language = page.locator(".box-languages summary");
    const theme = page.locator(".theme-menu summary");
    await theme.click();
    const { theme: name, dark } = START_FAILURE_FRAME_WORDS["es-ES"];
    await page.getByRole("button", { name: dark }).click();
    expect(await theme.getAttribute("aria-label")).toBe(`${name}: ${dark}`);
    await language.click();
    await page.getByRole("button", { name: "English" }).click({ timeout: 1_000 });
    expect(await page.getByRole("button", { name: "English" }).isVisible()).toBe(false);
    expect(await language.innerText()).toBe("English");
    expect(await language.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await theme.getAttribute("aria-label")).toBe("Theme: Dark");
    expect(await page.getByRole("link", { name: "Technical details" }).count()).toBe(0);
    expect(
      await page.getByText(RECOVERY_SIGN_IN["en-GB"].wrongEmail, { exact: true }).isVisible(),
    ).toBe(true);
    expect(await page.locator("h1").innerText()).toBe("Recover from backup");
    expect(new URL(page.url()).pathname).toBe("/recovery-api/start-again");
    await page.locator("#recovery-email").fill(login.email);
    await page.getByLabel(WORDS.password).fill("pw");
    await page.getByRole("button", { name: "Recover", exact: true }).click();
    expect(await page.locator("html").getAttribute("lang")).toBe("en-GB");
    expect(page.url()).toBe("https://box.example/?recover=backup&box-language=en-GB");
    await page.reload();
    expect(await page.title()).toBe("The box is restarting");
    expect(await page.locator("h1").innerText()).toBe(await page.title());
    expect(await page.locator(".spinner").isVisible()).toBe(true);
    expect(await page.locator(".box-languages").isVisible()).toBe(false);
    expect(chooser).toHaveBeenCalledTimes(2);
    await page.route("**/report-sent*", (route) => route.fulfill({ status: 404 }));
    await page.route("**/box-screen", (route) => route.fulfill({ status: 404 }));
    await page.route("https://box.example/?*", (route) => route.fulfill({ body: "Setup" }));
    await page.getByText("Setup", { exact: true }).waitFor({ timeout: 8000 });
    expect(page.url()).toBe("https://box.example/?recover=backup&box-language=en-GB");
    expect(await page.context().cookies()).toEqual([]);
  });

  it("offers two choices without revealing file names and confirms each separately over HTTPS", async () => {
    const { app: surface } = app();
    const body = await (await surface.request("/", {}, tls())).text();
    expect(body).toContain(FOUND["en-GB"]);
    expect(body).not.toContain("venue.db");
    expect(body).not.toContain(FORM_ACTION);
    expect(body).not.toContain(RETRY_ACTION);
    for (const [query, title] of [
      ["recover", "Recover from backup"],
      ["set-up", "Set up again"],
    ] as const) {
      expect(body).toContain(`<strong>${title}</strong>`);
      const confirmation = await (await surface.request("/?" + query, {}, tls())).text();
      expect(confirmation).toContain(`<h1>${title}</h1>`);
      expect(confirmation).toContain(
        "Use the administrator&#39;s email and password from the setup that did not finish.",
      );
      expect(confirmation).toContain(FORM_ACTION);
      expect(confirmation).toContain('name="email"');
      expect(confirmation).not.toContain(RECOVERY_SIGN_IN["en-GB"].useKey);
      expect(confirmation).toContain('name="password" autocomplete="current-password" required');
      expect(confirmation).not.toContain("venue.db");
      expect(confirmation).toContain(`name="listed" value="${SURVEY.digest}"`);
      expect(confirmation).toContain('value="stop" formnovalidate autofocus');
      expect(confirmation).toContain('value="move"');
      expect(confirmation).not.toMatch(/<input\b[^>]*type="radio"/);
      const plain = await (await surface.request("/?" + query)).text();
      expect(plain).not.toContain("This choice cannot be made over HTTP.");
      expect(plain).not.toContain('class="row"');
      expect(plain).not.toContain(FORM_ACTION);
      expect(plain).not.toContain('type="password"');
    }
  });

  it("an insecure submission shows the refusal instead of another password form", async () => {
    const { app: surface } = app();
    const response = await surface.request("/recovery-api/start-again", { method: "POST" });
    expect(response.status).toBe(403);
    const html = await response.text();
    expect(html).toContain(escapeHtml(WAITING_PAGE_WORDS["en-GB"].carryOn.failed));
    expect(html).not.toContain("This choice cannot be made over HTTP.");
    expect(html).not.toContain('type="password"');
  });

  it("recoveryApp without startAgain answers the route 404 and draws no section", async () => {
    const surface = recoveryApp({
      knownSecrets: NO_SECRETS,
      state: refusedAtStart(FRESH, "setup.start_again_files_found", new Date()),
      refusedAtStart: true,
      logDir: "/nonexistent",
      onRetry: vi.fn(),
    });
    expect((await choose(surface, "keep")).status).toBe(404);
    const body = await (await surface.request("/", {}, tls())).text();
    expect(body).not.toContain('class="row"');
    expect(body).not.toContain(FORM_ACTION);
  });

  it("a full disk during Move shows the full-disk page without another confirmation", async () => {
    const { startAgain } = startAgainOf(() =>
      Promise.reject(new AppError("setup.attempt_invalid", {})),
    );
    const surface = recoveryApp(
      filesFoundDeps({ ...startAgain, statfs: async () => ({ bavail: 0, frsize: 4096 }) }),
    );
    const response = await choose(surface, "move");
    expect(response.status).toBe(409);
    const html = await response.text();
    expect(html).toContain("<h1>The box&#39;s disk is full</h1>");
    expect(html).not.toContain("This box cannot be used.");
    expect(html).toContain('&amp;recover="');
    expect(html).toContain('&amp;set-up="');
    expect(html).not.toContain(FORM_ACTION);
  });

  it("Stop with a filled password returns to the choices without recording Keep or Move", async () => {
    const chooser = vi.fn(MOVED);
    const { app: surface, onFinished } = app(chooser);
    const answer = await choose(surface, "stop");
    expect(answer.status).toBe(200);
    expect(await answer.text()).toContain(FOUND["en-GB"]);
    expect(chooser).not.toHaveBeenCalled();
    expect(onFinished).not.toHaveBeenCalled();
  });

  it("after Keep, GET / shows the kept page and no form", async () => {
    const { app: surface, onFinished } = app();
    const answer = await choose(surface, "keep");
    expect(answer.status).toBe(200);
    const details = await (await surface.request("/?report", {}, tls())).text();
    expect(details).toContain(escapeHtml(KEPT.title));
    for (const page of [
      await answer.text(),
      await (await surface.request("/", {}, tls())).text(),
    ]) {
      expect(page).toContain(escapeHtml(KEPT.title));
      expect(page).toContain(escapeHtml(KEPT.action));
      expect(page).not.toContain(FOUND["en-GB"]);
      expect(page).not.toContain('class="row"');
      expect(page).not.toContain(FORM_ACTION);
      expect(page).not.toContain('type="password"');
    }
    expect(onFinished).not.toHaveBeenCalled();
  });

  it("after Move, the answer shows the restart and draws no form", async () => {
    const { app: surface, onFinished } = app(() =>
      Promise.resolve({
        choice: "move" as const,
        setAside: {
          state: "records/set-aside/s1/state",
          venue: "records/set-aside/s1/venue",
        },
      }),
    );
    const answer = await choose(surface, "move");
    expect(answer.status).toBe(200);
    const page = await answer.text();
    expect(page).toContain("<h1>The box is restarting</h1>");
    expect(page).not.toContain(FORM_ACTION);
    expect(onFinished).toHaveBeenCalledOnce();
  });

  it("a Move that failed after its record answers 409 with the move-unfinished page in each language, no choice form, no restart, and GET / stays on it", async () => {
    for (const locale of ["en-GB", "es-ES"] as const) {
      const { app: surface, onFinished } = app(() =>
        Promise.reject(new AppError("setup.start_again_move_unfinished", {})),
      );
      const answer = await surface.request(
        "/recovery-api/start-again",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "Accept-Language": locale,
          },
          body: new URLSearchParams({
            ...login,
            choice: "move",
            listed: SURVEY.digest,
          }).toString(),
        },
        tls(),
      );
      expect(answer.status, locale).toBe(409);
      const after = await surface.request("/", { headers: { "Accept-Language": locale } }, tls());
      for (const page of [await answer.text(), await after.text()]) {
        expect(page, locale).toContain(AGAIN[locale]);
        expect(page, locale).not.toContain(FOUND[locale]);
        expect(page, locale).not.toContain('class="row"');
        expect(page, locale).not.toContain(FORM_ACTION);
        expect(page, locale).not.toContain("<fieldset");
        expect(page, locale).not.toContain('type="password"');
        expect(page, locale).toContain(RETRY_ACTION);
      }
      expect(onFinished, locale).not.toHaveBeenCalled();
    }
  });

  it("a logger that throws on the failed-choice warning still leaves GET / on the move-unfinished page", async () => {
    const throwingOnFailure: RecoveryDeps["log"] = (_level, event) => {
      if (event === "recovery.start_again_choice_failed") throw new Error("log sink failed");
    };
    const { app: surface } = app(
      () => Promise.reject(new AppError("setup.start_again_move_unfinished", {})),
      throwingOnFailure,
    );
    await choose(surface, "move");
    const page = await (await surface.request("/", {}, tls())).text();
    expect(page).toContain(AGAIN["en-GB"]);
    expect(page).not.toContain(FORM_ACTION);
    expect(page).not.toContain('type="password"');
  });

  it("after a Move that failed after its record, a later Keep or Move is answered with the move-unfinished page and chooses nothing", async () => {
    const chooser = vi
      .fn<NonNullable<StartAgain["choose"]>>()
      .mockRejectedValueOnce(new AppError("setup.start_again_move_unfinished", {}))
      .mockImplementation(MOVED);
    const { app: surface, onFinished } = app(chooser);
    expect((await choose(surface, "move")).status).toBe(409);
    for (const choice of ["move", "keep"] as const) {
      const again = await choose(surface, choice);
      expect(again.status, choice).toBe(409);
      const page = await again.text();
      expect(page, choice).toContain(AGAIN["en-GB"]);
      expect(page, choice).not.toContain(escapeHtml(KEPT.title));
      expect(page, choice).not.toContain(FORM_ACTION);
    }
    expect(chooser).toHaveBeenCalledOnce();
    expect(onFinished).not.toHaveBeenCalled();
  });

  it("a logger that throws on the recorded choice still restarts after a Move", async () => {
    const { app: surface, onFinished } = app(MOVED, throwingOnChoice);
    await choose(surface, "move");
    expect(onFinished).toHaveBeenCalledOnce();
  });

  it("a logger that throws on the recorded choice still leaves GET / on the kept page after a Keep", async () => {
    const { app: surface } = app(undefined, throwingOnChoice);
    await choose(surface, "keep");
    const page = await (await surface.request("/", {}, tls())).text();
    expect(page).toContain(escapeHtml(KEPT.title));
    expect(page).not.toContain(FORM_ACTION);
  });

  it("a draw asked for the kept code draws the kept page even when nothing set the latch", async () => {
    const { startAgain } = startAgainOf();
    const draw = startAgainDraw(filesFoundDeps(startAgain), () => false);
    const { title, body: page } = await draw({
      code: "setup.start_again_kept",
      locale: "en-GB",
      secure: true,
    });
    expect(title).toBe(KEPT.title);
    expect(page).not.toContain(FOUND["en-GB"]);
    expect(page).not.toContain('class="row"');
    expect(page).not.toContain(FORM_ACTION);
    expect(page).not.toContain('type="password"');
  });

  it("after Move, the answer in each language shows the restart: no files-found title or action, and no Retry", async () => {
    for (const locale of ["en-GB", "es-ES"] as const) {
      const { app: surface } = app(MOVED);
      const answer = await surface.request(
        "/recovery-api/start-again",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "Accept-Language": locale,
          },
          body: new URLSearchParams({
            ...login,
            choice: "move",
            listed: SURVEY.digest,
          }).toString(),
        },
        tls(),
      );
      expect(answer.status, locale).toBe(200);
      const page = await answer.text();
      expect(page, locale).toContain(
        `<h1>${escapeHtml(START_FAILURE_CAUSE_WORDS[locale].restartTitle)}</h1>`,
      );
      expect(page).not.toContain("venue/venue.db");
      expect(page).not.toContain("records/set-aside/");
      expect(page, locale).not.toContain(AGAIN[locale]);
      expect(page, locale).not.toContain(FOUND[locale]);
      expect(page, locale).not.toContain(RETRY_ACTION);
      expect(page, locale).not.toContain(FORM_ACTION);
    }
  });

  it("after Move, GET / in each language draws the restart page: no files-found title or action, no form, no Retry", async () => {
    for (const locale of ["en-GB", "es-ES"] as const) {
      const { app: surface } = app(MOVED);
      expect((await choose(surface, "move")).status, locale).toBe(200);
      const after = await surface.request("/", { headers: { "Accept-Language": locale } }, tls());
      const page = await after.text();
      expect(page, locale).toContain(
        `<h1>${escapeHtml(START_FAILURE_CAUSE_WORDS[locale].restartTitle)}</h1>`,
      );
      expect(page, locale).not.toContain(AGAIN[locale]);
      expect(page, locale).not.toContain(FOUND[locale]);
      expect(page, locale).not.toContain(RETRY_ACTION);
      expect(page, locale).not.toContain(FORM_ACTION);
      expect(page, locale).not.toContain('type="password"');
    }
  });

  it("a logger that throws on the recorded choice still leaves GET / on the restart page after a Move", async () => {
    const { app: surface } = app(MOVED, throwingOnChoice);
    await choose(surface, "move");
    const page = await (await surface.request("/", {}, tls())).text();
    expect(page).toContain("<h1>The box is restarting</h1>");
    expect(page).not.toContain(FORM_ACTION);
    expect(page).not.toContain('type="password"');
  });

  it("after Move, a later Keep or Move is answered 409 with the restart page and chooses nothing", async () => {
    const chooser = vi.fn<NonNullable<StartAgain["choose"]>>(MOVED);
    const { app: surface, onFinished } = app(chooser);
    expect((await choose(surface, "move")).status).toBe(200);
    for (const choice of ["move", "keep"] as const) {
      const again = await choose(surface, choice);
      expect(again.status, choice).toBe(409);
      const page = await again.text();
      expect(page, choice).toContain("<h1>The box is restarting</h1>");
      expect(page, choice).not.toContain(escapeHtml(KEPT.title));
      expect(page, choice).not.toContain(FOUND["en-GB"]);
      expect(page, choice).not.toContain(FORM_ACTION);
      expect(page, choice).not.toContain(RETRY_ACTION);
    }
    expect(chooser).toHaveBeenCalledOnce();
    expect(onFinished).toHaveBeenCalledOnce();
  });

  it("fits both choice rows on a phone with full size tap targets", async () => {
    const { app: surface } = app();
    await using browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(await (await surface.request("/", {}, tls())).text());
    const rows = await page
      .locator("a.row")
      .evaluateAll((links) => links.map((link) => link.getBoundingClientRect()));
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.height).toBeGreaterThanOrEqual(44);
      expect(row.left).toBeGreaterThanOrEqual(0);
      expect(row.right).toBeLessThanOrEqual(390);
    }
  });
});
