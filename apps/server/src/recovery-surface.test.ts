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
import { reportAndPage } from "./testing/start-failure-report.js";
import { GENERIC_WORDS, OPERATOR_WORDS } from "./i18n/recovery-page.js";
import { escapeHtml } from "./html-page.js";
import { START_AGAIN_PAGE_WORDS } from "./i18n/start-again-page.js";
import { START_FAILURE_FRAME_WORDS } from "./i18n/start-failure-page.js";

const state = afterFailure(
  afterFailure(afterFailure(FRESH, "module.config_invalid", new Date()), "x", new Date()),
  "module.config_invalid",
  new Date(),
);

const reportOf = async (app: Pick<Hono, "request">, language?: string) =>
  (await reportAndPage(app, language)).report;

describe("recovery page idle retry", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function listening(overrides: Partial<RecoveryDeps> = {}) {
    vi.useFakeTimers();
    const onRetry = vi.fn(() => Promise.resolve());
    const logDir = join(tmpdir(), crypto.randomUUID());
    const app = recoveryApp({ state, logDir, knownSecrets: NO_SECRETS, onRetry, ...overrides });
    app.startRetry();
    return { app, onRetry };
  }

  it.each([{}, { uncounted: true as const }])("ignores probes %j", async (options) => {
    const { app, onRetry } = listening(options);
    vi.advanceTimersByTime(299_999);
    await app.request("/recovery-api/status");
    await app.request("/favicon.ico");
    await app.request("/", { method: "HEAD" });
    await app.request("/api/node/enrol-self", { method: "POST" });
    expect(onRetry).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onRetry).toHaveBeenCalledWith("normal");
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
    const body = await reportOf(app).finally(() => vi.unstubAllGlobals());
    expect(body).toContain("\nVersion: 1.12.0-rc.1\n");
    expect(body).toContain("module.config_invalid");
    expect(body).toContain("module.config_invalid at 15 Oct 2026 08:04");
    expect(body).toMatch(/failed 3 times|3 consecutive/i);
  });

  it("says the backup manifest is invalid or unreadable by this version", async () => {
    const app = recoveryApp({
      knownSecrets: NO_SECRETS,
      state: afterFailure(FRESH, "restore.manifest_invalid", new Date()),
      logDir: await mkdtemp(join(tmpdir(), "manifest-page-")),
      onRetry: vi.fn(),
    });
    const body = await (await app.request("/")).text();
    expect(body).toContain("Waitron could not read this backup&#39;s manifest.");
    expect(body).toContain(
      "<p>The backup’s manifest is invalid or uses a format this version cannot read.</p>",
    );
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
    expect((await app.request("/recovery-api/retry", { method: "POST" })).status).toBe(200);
    expect(onRetry).toHaveBeenCalledWith("normal");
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

  it("shows the log tail, and tolerates no log at all", async () => {
    const logDir = await mkdtemp(join(tmpdir(), "wt-log-"));
    await writeFile(join(logDir, "waitron.log"), "line-one\nline-two\n");
    const app = recoveryApp({ knownSecrets: NO_SECRETS, state, logDir, onRetry: vi.fn() });
    expect(await reportOf(app)).toContain("line-two");
    const empty = recoveryApp({
      knownSecrets: NO_SECRETS,
      state,
      logDir: await mkdtemp(join(tmpdir(), "wt-log-")),
      onRetry: vi.fn(),
    });
    expect((await empty.request("/recovery-api/report")).status).toBe(200);
    expect((await empty.request("/")).status).toBe(200);
  });

  it("sends the report as a text file, not cached", async () => {
    const app = recoveryApp({
      knownSecrets: NO_SECRETS,
      state,
      logDir: "/nonexistent",
      onRetry: vi.fn(),
    });
    const res = await app.request("/recovery-api/report");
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

    const { report, page } = await reportAndPage(
      recoveryApp({ knownSecrets: NO_SECRETS, state, logDir, onRetry: vi.fn() }),
    );
    expect(report).toContain("WAITRON_PROBE");
    expect(report).toContain("<param-from-outside-the-image>");
    expect(page.body).not.toContain("<param-from-outside-the-image>");

    // The control, in the other direction: the same state with no log to tail carries neither, so
    // the assertions above are reading the TAIL and not some other part of the page.
    const { both: withoutLog } = await reportAndPage(
      recoveryApp({ knownSecrets: NO_SECRETS, state, logDir: "/nonexistent", onRetry: vi.fn() }),
    );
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

    const { report: body, both } = await reportAndPage(
      recoveryApp({ knownSecrets: NO_SECRETS, state, logDir, onRetry: vi.fn() }),
    );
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

async function pageFor(
  lastErrorCode: string | null,
  holderKind?: RecoveryState["holderKind"],
  acceptLanguage?: string,
): Promise<string> {
  return await (
    await pageResponse(lastErrorCode, {
      ...(holderKind === undefined ? {} : { holderKind }),
      ...(acceptLanguage === undefined ? {} : { acceptLanguage }),
    })
  ).text();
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
  '<button type="submit">Retry a normal boot</button>',
];
const SPANISH_CHROME = [
  "<title>Waitron no ha arrancado</title>",
  "<h1>Waitron no ha arrancado</h1>",
  '<button type="submit">Reintentar un arranque normal</button>',
];

describe("the page's language", () => {
  const code = "migrations.set_missing";
  const english = OPERATOR_WORDS[code]!["en-GB"];
  const spanish = OPERATOR_WORDS[code]!["es-ES"];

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
    expect(body).toContain(escapeHtml(spanish.title));
    expect(body).toContain(
      "<p>Es un fallo de la instalación de Waitron en este servidor: faltan las actualizaciones de la base de datos.</p>",
    );
    expect(body).not.toContain("Reinstala Waitron en este servidor.");
    for (const line of ENGLISH_CHROME) expect(body).not.toContain(line);
    expect(body).not.toContain(escapeHtml(english.title));
    expect(body).not.toContain(escapeHtml(english.action));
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
      expect(body).toContain(escapeHtml(english.title));
      expect(body).toContain(
        `<p>${escapeHtml("This is a fault in Waitron's installation on this box: its database updates are missing.")}</p>`,
      );
      expect(body).not.toContain("Reinstall Waitron on this box.");
      for (const line of SPANISH_CHROME) expect(body).not.toContain(line);
      expect(body).not.toContain(escapeHtml(spanish.title));
      expect(body).not.toContain(escapeHtml(spanish.action));
      expect(res.headers.get("Vary")).toBe("Accept-Language");
      expect(res.headers.get("Cache-Control")).toBe("no-store");
    });
  }

  it("reports none and never when nothing has failed yet", async () => {
    const report = await reportOf(
      recoveryApp({
        knownSecrets: NO_SECRETS,
        state: FRESH,
        logDir: "/nonexistent",
        onRetry: vi.fn(),
      }),
      SPANISH,
    );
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

describe("the producer the build does not name, or names wrongly", () => {
  const action = {
    "en-GB": "This box did not start selling.",
    "es-ES": "Este servidor no ha empezado a vender.",
  };
  const unset = {
    "en-GB":
      "This copy of Waitron was built without the name, tax number and address of its producer, so it cannot be used for real sales.",
    "es-ES":
      "Esta copia de Waitron se creó sin el nombre, el NIF y la dirección de quien la produce, así que no puede usarse para ventas reales.",
  };
  const malformed = {
    "en-GB":
      "This copy of Waitron was built with its producer's details incomplete or in the wrong form, so it cannot be used.",
    "es-ES":
      "Esta copia de Waitron se creó con los datos de quien la produce incompletos o mal escritos, así que no puede usarse.",
  };

  for (const [code, title] of [
    ["sif.producer_unset", unset],
    ["software_producer.invalid", malformed],
    ["sif.producer_invalid", malformed],
  ] as const) {
    it(`names ${code}, in each language`, async () => {
      const english = await pageFor(code, undefined, "en-GB");
      expect(english).toContain(escapeHtml(title["en-GB"]));
      expect(english).toContain(escapeHtml(action["en-GB"]));
      const spanish = await pageFor(code, undefined, SPANISH);
      expect(spanish).toContain(escapeHtml(title["es-ES"]));
      expect(spanish).toContain(escapeHtml(action["es-ES"]));
    });
  }
});

describe("a chain recorded under another producer", () => {
  it("names sif.producer_changed, in each language", async () => {
    const english = await pageFor("sif.producer_changed", undefined, "en-GB");
    expect(english).toContain(
      escapeHtml(
        "This box has been given a different software producer from the one its invoices were recorded under, without the upgrade that opens a new fiscal installation for it, so the box will not sell.",
      ),
    );
    expect(english).toContain(
      escapeHtml(
        "A version with a new producer opens its new fiscal installation when it is installed as an upgrade.",
      ),
    );
    const spanish = await pageFor("sif.producer_changed", undefined, SPANISH);
    expect(spanish).toContain(
      escapeHtml(
        "Este servidor tiene un productor del software distinto del de sus facturas registradas, sin la actualización que le abre una nueva instalación fiscal, así que el servidor no venderá.",
      ),
    );
    expect(spanish).toContain(
      escapeHtml(
        "Una versión con un productor nuevo abre su nueva instalación fiscal cuando se instala como actualización.",
      ),
    );
  });
});

describe("a box that lost its own record", () => {
  it("the recovery page shows the title, the action and Retry a normal boot in both languages, and no Start again", async () => {
    const english = await pageFor("node.state_missing", undefined, "en-GB");
    expect(english).toContain(escapeHtml("This box has lost its record of which box it is"));
    expect(english).toContain(
      escapeHtml(
        "This box has the venue's data but has lost its role. It cannot sell or send records to the tax agency.",
      ),
    );
    expect(english).toContain('<button type="submit">Retry a normal boot</button>');
    const spanish = await pageFor("node.state_missing", undefined, SPANISH);
    expect(spanish).toContain(
      escapeHtml("Este servidor ha perdido el registro de qué servidor es"),
    );
    expect(spanish).toContain(
      escapeHtml(
        "Este servidor tiene los datos del local, pero ha perdido su función. No puede vender ni enviar registros a Hacienda.",
      ),
    );
    expect(spanish).toContain('<button type="submit">Reintentar un arranque normal</button>');
    for (const page of [english, spanish]) {
      expect(page).not.toContain("/recovery-api/start-again");
      expect(page).not.toContain("/recovery-api/environment/start-again");
    }
  });
});

it.each([
  [
    "en-GB",
    "This box has lost its list of boxes",
    "Retry a normal boot",
    "This box stays out of sales and tax filing while the list is missing.",
    "points to a fault in Waitron or this box’s storage",
  ],
  [
    SPANISH,
    "Este servidor ha perdido su lista de servidores",
    "Reintentar un arranque normal",
    "Mientras falte, este servidor no tramita ventas ni envía registros a Hacienda.",
    "indica un fallo en Waitron o en el almacenamiento de este servidor",
  ],
] as const)(
  "explains missing membership and offers Retry in %s",
  async (locale, title, retry, effect, fault) => {
    const page = await pageFor("node.membership_missing", undefined, locale);
    expect(page).toContain(title);
    expect(page).toContain(effect);
    expect(page).toContain(fault);
    expect(page).toContain(`<button type="submit">${retry}</button>`);
    expect(page).not.toContain("/recovery-api/start-again");
  },
);

describe("a box holding an emergency copy that is not activated", () => {
  it("the recovery page shows the title, the action and Retry a normal boot in both languages, and no Start again", async () => {
    const english = await pageFor("node.emergency_copy_unactivated", undefined, "en-GB");
    expect(english).toContain(
      escapeHtml("This box holds an emergency copy of the venue that this start cannot use"),
    );
    expect(english).toContain(
      escapeHtml(
        "The copy has not been activated yet, or this start does not use the copy's own identity. This box does not sell or send anything to the tax agency. “Retry a normal boot” starts this box once more, and stops here again until the copy is activated and started under its own identity.",
      ),
    );
    expect(english).toContain('<button type="submit">Retry a normal boot</button>');
    const spanish = await pageFor("node.emergency_copy_unactivated", undefined, SPANISH);
    expect(spanish).toContain(
      escapeHtml(
        "Este servidor guarda una copia de emergencia del local que este arranque no puede usar",
      ),
    );
    expect(spanish).toContain(
      escapeHtml(
        "La copia aún no se ha activado, o este arranque no usa la identidad propia de la copia. Este servidor no vende ni envía nada a Hacienda. «Reintentar un arranque normal» vuelve a arrancar este servidor y se detiene aquí de nuevo hasta que la copia se active y arranque con su propia identidad.",
      ),
    );
    expect(spanish).toContain('<button type="submit">Reintentar un arranque normal</button>');
    for (const page of [english, spanish]) {
      expect(page).not.toContain("/recovery-api/start-again");
      expect(page).not.toContain("/recovery-api/environment/start-again");
    }
  });
});

describe("curated operator text", () => {
  // Through `escapeHtml`: curated strings are escaped too, so an apostrophe renders as `&#39;`.
  it("renders the title and action for every code in the table, in each language", async () => {
    for (const [code, text] of Object.entries(OPERATOR_WORDS)) {
      for (const [lang, acceptLanguage] of LOCALES) {
        const body = await pageFor(code, undefined, acceptLanguage);
        expect(body, `${code} in ${lang}`).toContain(escapeHtml(text[lang].title));
        expect(body, `${code} in ${lang}`).toContain(escapeHtml(text[lang].action));
      }
    }
  });

  // A Spanish half copied from the English would render and pass every other case.
  it("has a Spanish title and action for every entry that differ from the English", () => {
    for (const [code, text] of [
      ...Object.entries(OPERATOR_WORDS),
      ["generic", GENERIC_WORDS] as const,
    ]) {
      expect(text["es-ES"].title, code).not.toBe(text["en-GB"].title);
      expect(text["es-ES"].action, code).not.toBe(text["en-GB"].action);
    }
  });

  it("names the version mismatch and keeps the reinstall warning", async () => {
    const body = await pageFor("provisioning.database_ahead");
    expect(body).toContain(
      escapeHtml(
        "This box's database was set up by a different version of Waitron than the one installed.",
      ),
    );
    expect(body).toContain("sales included, unless a backup is restored afterwards.");
    expect(body).not.toMatch(/restore it from a backup, or reinstall/i);
    expect(body).not.toMatch(/\bwipe\b|\berase\b|\bdelete the database\b/i);
    const spanish = await pageFor("provisioning.database_ahead", undefined, SPANISH);
    expect(spanish).toContain(
      "La base de datos de este servidor la configuró una versión de Waitron distinta de la instalada.",
    );
    expect(spanish).toContain(
      "ventas incluidas, salvo que después se restaure una copia de seguridad.",
    );
    expect(spanish).not.toMatch(/restáurala desde una copia de seguridad, o reinstala/i);
    expect(spanish).not.toMatch(NEVER_WIPE_ES);
  });

  it("never suggests wiping anything in any language", () => {
    for (const [code, text] of [
      ...Object.entries(OPERATOR_WORDS),
      ["generic", GENERIC_WORDS] as const,
    ]) {
      expect(text["en-GB"].action, code).not.toMatch(/\bwipe\b|\berase\b|\bdelete\b|\breset\b/i);
      expect(text["es-ES"].action, code).not.toMatch(NEVER_WIPE_ES);
      for (const lang of ["ca-ES", "ca-ES-valencia"] as const)
        expect(text[lang].action, code).not.toMatch(NEVER_WIPE_CA);
    }
  });

  it("keeps what reinstalling loses in both versions of the database mismatch refusal", () => {
    for (const code of ["provisioning.database_ahead", "provisioning.schema_mismatch"] as const) {
      const text = OPERATOR_WORDS[code]!;
      expect(text["en-GB"].action, code).toBe(
        "If you reinstall Waitron, the box starts fresh, but everything on it is lost, sales included, unless a backup is restored afterwards.",
      );
      expect(text["es-ES"].action, code).toBe(
        "Si reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que contiene, ventas incluidas, salvo que después se restaure una copia de seguridad.",
      );
    }
  });

  // A hand-kept list, and NOT every code that can reach the page: a code with no entry falls to the
  // generic line. `deployment.environment_mismatch` is listed because the generic line fails it
  // worst (CLAUDE.md §5); `restore.membership_invalid` because the page's Retry reads the same list
  // again, which the generic line does not say; `append_only.triggers_changed` because a box that
  // stopped itself reaches the page at once, and the generic line says only that Waitron could not
  // start; `sif.producer_unset`, `software_producer.invalid`, `sif.producer_invalid` and
  // `sif.producer_changed` because a retry of the same version and settings refuses again, and the
  // generic line does not name the producer mismatch; `sif.allocation_invalid` because, though three of a
  // restore's clock refusals wait in `runEntry` (`CLOCK_WAIT_REASONS`), its other refusals reach the
  // page, and the generic line does not name the failed series allocation;
  // `node.state_missing` and `node.membership_missing` because Retry refuses again while the record is missing;
  // `node.emergency_copy_unactivated` because Retry refuses again until the copy is activated and
  // started under its own id.
  it("has an entry for every code classifyBootFailure produces and each persisted code listed here", () => {
    const classified = [
      "provisioning.database_unreachable",
      "provisioning.schema_mismatch",
      "storage.disk_full",
      "unknown",
    ];
    const persistedByRunEntry = [
      "server.config_missing",
      "server.unreleased_build",
      "migrations.apply_failed",
      "provisioning.database_ahead",
      "restore.database_set_aside",
      "migrations.set_missing",
      "migrations.incomplete",
      "server.boot_incomplete",
      "provisioning.database_holder_stalled",
    ];
    const fromBootByHand = [
      "deployment.environment_mismatch",
      "restore.membership_invalid",
      "append_only.triggers_changed",
      "sif.producer_unset",
      "software_producer.invalid",
      "sif.producer_invalid",
      "sif.producer_changed",
      "sif.allocation_invalid",
      "node.state_missing",
      "node.membership_missing",
      "node.emergency_copy_unactivated",
    ];
    const missing = [...classified, ...persistedByRunEntry, ...fromBootByHand].filter(
      (code) => code !== "unknown" && !(code in OPERATOR_WORDS),
    );
    expect(missing).toEqual([]);
  });

  // Fixed strings, not the table: a page rendering another row would pass a comparison with it.
  it("explains a damaged or invalidly signed list of boxes in both languages", async () => {
    const english = await pageFor("restore.membership_invalid");
    expect(english).toContain("The saved list of boxes is damaged or has an invalid signature.");
    expect(english).toContain(
      escapeHtml(
        "Retrying reads the same list. It may have changed after it was saved, or there may be a fault in Waitron or this box's disk.",
      ),
    );
    const spanish = await pageFor("restore.membership_invalid", undefined, SPANISH);
    expect(spanish).toContain(
      "La lista de servidores guardada está dañada o tiene una firma no válida.",
    );
    expect(spanish).toContain(
      "Si vuelves a intentarlo, el servidor leerá la misma lista. Puede que la lista haya cambiado después de guardarse o que haya un fallo en Waitron o en el disco de este servidor.",
    );
  });

  it("says the restore needs more room even when the disk has space left", async () => {
    expect(await pageFor("restore.archive_resource_limit")).toContain(
      "It does not have enough free space, or could not measure its free space.",
    );
  });

  it("names a full disk in both languages", async () => {
    const english = await pageFor("storage.disk_full");
    expect(english).toContain(
      escapeHtml("The box's disk is full, so Waitron cannot save anything."),
    );
    expect(english).toContain(
      escapeHtml(
        "The box has deleted the files it no longer needs, and the disk is still full. Your sales and the venue's database are not touched. Waitron cannot free more space by itself: the rest of the disk holds the venue's data, the backups kept on this box and files that are not Waitron's. If you reinstall Waitron, the box starts fresh, but everything on it is lost, sales included, unless a backup is restored afterwards.",
      ),
    );
    const spanish = await pageFor("storage.disk_full", undefined, SPANISH);
    expect(spanish).toContain(
      escapeHtml("El disco del servidor está lleno, así que Waitron no puede guardar nada."),
    );
    expect(spanish).toContain(
      escapeHtml(
        "El servidor ha quitado los archivos que ya no necesita, y el disco sigue lleno. Tus ventas y la base de datos del local no se tocan. Waitron no puede liberar más espacio por sí solo: el resto del disco guarda los datos del local, las copias de seguridad que se guardan en este servidor y archivos que no son de Waitron. Si reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que contiene, ventas incluidas, salvo que después se restaure una copia de seguridad.",
      ),
    );
  });

  it("names the invoicing setup failure in both languages", async () => {
    const english = await pageFor("sif.allocation_invalid");
    expect(english).toContain(escapeHtml("The box could not set up invoicing."));
    expect(english).toContain(escapeHtml("The box cannot finish starting."));
    const spanish = await pageFor("sif.allocation_invalid", undefined, SPANISH);
    expect(spanish).toContain(escapeHtml("El servidor no pudo configurar la facturación."));
    expect(spanish).toContain(escapeHtml("El servidor no puede terminar de arrancar."));
  });

  it("names a test build refused in production, in both languages", async () => {
    const english = await pageFor("server.unreleased_build");
    expect(english).toContain(escapeHtml("This box is running a test build."));
    expect(english).toContain(escapeHtml("A test build cannot run in production."));
    const spanish = await pageFor("server.unreleased_build", undefined, SPANISH);
    expect(spanish).toContain(escapeHtml("Este servidor ejecuta una versión de prueba."));
    expect(spanish).toContain(
      escapeHtml("Una versión de prueba no puede funcionar en producción."),
    );
  });

  it("says the box has already deleted what it could, in both languages", async () => {
    const english = await pageFor("storage.disk_full");
    expect(english).toContain(
      escapeHtml("The box has deleted the files it no longer needs, and the disk is still full."),
    );
    const spanish = await pageFor("storage.disk_full", undefined, SPANISH);
    expect(spanish).toContain(
      escapeHtml("El servidor ha quitado los archivos que ya no necesita, y el disco sigue lleno."),
    );
  });

  it("the full-disk page names nobody to ask, in English and Spanish", () => {
    const text = OPERATOR_WORDS["storage.disk_full"]!;
    for (const lang of ["en-GB", "es-ES"] as const) {
      expect(text[lang].title, lang).not.toMatch(/whoever installed|quien instaló/i);
      expect(text[lang].action, lang).not.toMatch(/whoever installed|quien instaló/i);
    }
  });

  it("names a removed or changed safeguard on the permanent records, in both languages", async () => {
    const english = await pageFor("append_only.triggers_changed");
    expect(english).toContain(
      escapeHtml("A safeguard on the box's permanent records was removed or changed."),
    );
    expect(english).toContain(
      escapeHtml(
        "This is a fault in Waitron or this box's disk, or a program other than Waitron changed the box's database.",
      ),
    );
    const spanish = await pageFor("append_only.triggers_changed", undefined, SPANISH);
    expect(spanish).toContain(
      "Se ha quitado o cambiado una protección de los registros permanentes del servidor.",
    );
    expect(spanish).toContain(
      "Es un fallo de Waitron o del disco de este servidor, o un programa que no es Waitron ha cambiado la base de datos del servidor.",
    );
  });

  it("says when Waitron cannot open the database file", () => {
    const text = OPERATOR_WORDS["provisioning.database_unreachable"]!;
    expect(text["en-GB"].action).toBe(
      "Waitron could not open the database file on this box’s disk.",
    );
    expect(text["es-ES"].action).toBe(
      "Waitron no ha podido abrir el archivo de la base de datos en el disco de este servidor.",
    );
  });

  it("keeps instructions to press Retry out of failed-start text in both languages", () => {
    for (const [code, text] of Object.entries(OPERATOR_WORDS)) {
      expect(text["en-GB"].action, code).not.toMatch(/\bpress\b/i);
      expect(text["es-ES"].action, code).not.toMatch(/\bpulsa\b/i);
    }
  });

  // A cold restore runs the migrations itself, so it can raise `migrations.incomplete`.
  it("does not answer a partly-updated database with the restore that can raise it", () => {
    const text = OPERATOR_WORDS["migrations.incomplete"];
    expect(text).toBeDefined();
    expect(text!["en-GB"].action).not.toMatch(/restore it from a backup, or reinstall/i);
    expect(text!["en-GB"].action).toMatch(/^This is a fault in Waitron\. /);
    expect(text!["es-ES"].action).not.toMatch(
      /restáurala desde una copia de seguridad, o reinstala/i,
    );
    expect(text!["es-ES"].action).toMatch(/^Es un fallo de Waitron\. /);
  });

  // A failure reading or counting the recovery state is logged with its code alone.
  it("does not promise the generic failure's reason was written down anywhere", () => {
    expect(GENERIC_WORDS["en-GB"].action).not.toMatch(/read the reason/i);
    expect(GENERIC_WORDS["en-GB"].action).toBe("Request unsuccessful, please try again.");
    expect(GENERIC_WORDS["es-ES"].action).not.toMatch(/registro|motivo/i);
    expect(GENERIC_WORDS["es-ES"].action).toBe(
      "No se pudo completar la solicitud. Inténtalo de nuevo.",
    );
  });

  it("renders the generic line for a code it does not know, without throwing", async () => {
    for (const [lang, acceptLanguage] of LOCALES) {
      const body = await pageFor("some.code.invented.later", undefined, acceptLanguage);
      expect(body).toContain(escapeHtml(GENERIC_WORDS[lang].title));
      expect(body).toContain(escapeHtml(GENERIC_WORDS[lang].action));
    }
  });

  it("renders the generic line when no failure has been recorded at all", async () => {
    for (const [lang, acceptLanguage] of LOCALES) {
      const body = await pageFor(null, undefined, acceptLanguage);
      expect(body).toContain(escapeHtml(GENERIC_WORDS[lang].title));
    }
  });

  // The code comes from a file on the box; a plain lookup of "toString" finds an inherited
  // function.
  it("renders the generic line for an inherited property name, not a prototype value", async () => {
    for (const code of ["toString", "constructor", "__proto__", "valueOf"]) {
      for (const [lang, acceptLanguage] of LOCALES) {
        const body = await pageFor(code, undefined, acceptLanguage);
        expect(body).toContain(escapeHtml(GENERIC_WORDS[lang].title));
        expect(body).not.toContain("undefined");
      }
    }
  });
});

describe("a start refused by a holder that stopped", () => {
  const code = "provisioning.database_holder_stalled";
  const names: Record<string, [string, string]> = {
    server: ["the main Waitron program", "el programa principal de Waitron"],
    restore: ["a restore from a backup", "una restauración desde una copia de seguridad"],
    rejoin: ["a rejoin of this box to its venue", "la reincorporación de este servidor a su local"],
    provisioning: ["the Waitron setup command", "el comando de configuración de Waitron"],
    script: ["another Waitron program", "otro programa de Waitron"],
  };

  it("names each kind of holder in English on an English page", async () => {
    expect(Object.keys(names).sort()).toEqual([...VENUE_HOLDER_KINDS].sort());
    for (const kind of VENUE_HOLDER_KINDS) {
      const body = await pageFor(code, kind);
      const [english] = names[kind]!;
      expect(body).toContain(escapeHtml(`The box's database is held by ${english},`));
      const stopped = { ...state, lastErrorCode: code, holderKind: kind };
      expect(await bodyFor("/nonexistent", undefined, stopped)).toContain(
        `\nStuck program: ${english}\n`,
      );
      for (const [other, [otherEnglish]] of Object.entries(names)) {
        if (other !== kind) expect(body).not.toContain(`held by ${otherEnglish},`);
      }
    }
  });

  it("names each kind of holder in Spanish on a Spanish page", async () => {
    for (const kind of VENUE_HOLDER_KINDS) {
      const body = await pageFor(code, kind, SPANISH);
      const [, spanish] = names[kind]!;
      expect(body).toContain(
        escapeHtml(`La base de datos de este servidor está ocupada por ${spanish},`),
      );
      for (const [other, [, otherSpanish]] of Object.entries(names)) {
        if (other !== kind) expect(body).not.toContain(`ocupada por ${otherSpanish},`);
      }
    }
  });

  it("names no particular program when no kind was recorded", async () => {
    expect(await pageFor(code)).toContain("held by another Waitron program,");
    expect(await pageFor(code, undefined, SPANISH)).toContain(
      "ocupada por otro programa de Waitron,",
    );
  });

  it("shows one language per page: no Spanish line on the English page, no English on the Spanish", async () => {
    const english = await pageFor(code, "server");
    expect(english).not.toContain("está ocupada por");
    expect(english).not.toContain("Espera dos minutos");
    expect(english).toContain('<html lang="en-GB">');
    const spanish = await pageFor(code, "server", SPANISH);
    expect(spanish).not.toContain("held by");
    expect(spanish).not.toMatch(/wait two minutes/i);
    expect(spanish).toContain('<html lang="es-ES">');
  });

  it("explains the two-minute limit and what turning off the box does", async () => {
    const body = await pageFor(code, "restore");
    expect(body).toContain("Waitron normally ends it within two minutes.");
    expect(body).toContain("Turning off the box ends any program holding the database.");
    expect(body).not.toMatch(/wait two minutes|press Retry|switch the box off and on/i);
    expect(body).not.toMatch(/\bwipe\b|\berase\b|\bdelete the database\b/i);
    const spanish = await pageFor(code, "restore", SPANISH);
    expect(spanish).toContain("en dos minutos");
    expect(spanish).toContain(
      "Al apagar el servidor se cierra cualquier programa que tenga ocupada la base de datos.",
    );
    expect(spanish).not.toMatch(/espera dos minutos|pulsa|apaga y enciende/i);
    expect(spanish).not.toMatch(NEVER_WIPE_ES);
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

describe("a spare's start refused while placing the copy it accepted", () => {
  it.each([
    [
      "handover.accepted_copy_missing",
      "The copy of the venue this box accepted is no longer on its disk.",
      "La copia del local que este servidor aceptó ya no está en su disco.",
    ],
    [
      "handover.copy_mismatch",
      "The copy of the venue this box accepted has changed on its disk.",
      "La copia del local que este servidor aceptó ha cambiado en su disco.",
    ],
    [
      "handover.preparation_state_unusable",
      "This box cannot record the old box's selections, so it did not take over.",
      "Este servidor no puede guardar las selecciones del servidor antiguo, así que no se ha hecho cargo.",
    ],
    [
      "handover.placement_failed",
      "This box could not put the copy of the venue it accepted in place.",
      "Este servidor no pudo poner en su sitio la copia del local que aceptó.",
    ],
    [
      "handover.placement_no_room",
      "This box's disk has no room for the copy of the venue it accepted.",
      "El disco de este servidor no tiene sitio para la copia del local que aceptó.",
    ],
  ])("%s says what happened and offers the retry, in both languages", async (code, en, es) => {
    const english = await pageFor(code);
    expect(english).toContain(escapeHtml(en));
    expect(english).toContain(escapeHtml("The old box has given up filing and stays stopped."));
    expect(english).toContain("Retry a normal boot");
    const spanish = await pageFor(code, undefined, SPANISH);
    expect(spanish).toContain(escapeHtml(es));
    expect(spanish).toContain("Reintentar un arranque normal");
  });
});

describe("what brings a refused placing back", () => {
  it.each([
    [undefined, "Without those selections this box could reuse a name the old box already used."],
    [
      SPANISH,
      "Sin esas selecciones, este servidor podría repetir un nombre que el servidor antiguo ya usó.",
    ],
  ])("explains the risk of missing preparation selections in %s", async (locale, reason) => {
    const page = await pageFor("handover.preparation_state_unusable", undefined, locale);
    expect(page).toContain(escapeHtml(reason));
  });

  it.each(["handover.placement_failed", "handover.placement_no_room"])(
    "%s offers a Retry button without repeating it in the refusal",
    async (code) => {
      const english = await pageFor(code);
      expect(english).toContain('<button type="submit">Retry a normal boot</button>');
      expect(english).not.toContain(escapeHtml("Press “Retry a normal boot” to try again."));
      expect(english).not.toContain("each start");
      const spanish = await pageFor(code, undefined, SPANISH);
      expect(spanish).toContain('<button type="submit">Reintentar un arranque normal</button>');
      expect(spanish).not.toContain(
        escapeHtml("Pulsa «Reintentar un arranque normal» para volver a intentarlo."),
      );
      expect(spanish).not.toContain("cada arranque");
    },
  );

  it("a disk with no room says what to make room for", async () => {
    const english = await pageFor("handover.placement_no_room");
    expect(english).toContain(
      "one more whole copy of the venue. Waitron cannot free more space by itself. The copy is kept. The old box has given up filing",
    );
    const spanish = await pageFor("handover.placement_no_room", undefined, SPANISH);
    expect(spanish).toContain(
      "otra copia entera del local. Waitron no puede liberar más espacio por sí solo. La copia se conserva. El servidor antiguo ha cedido el envío de registros",
    );
  });
});

describe("a restore whose database could not be put in place, if it is the last failure", () => {
  it("names the fault, and no row points to details the page does not show", async () => {
    const text = OPERATOR_WORDS["restore.placement_failed"];
    expect(text).toBeDefined();
    expect(text!["en-GB"].action).toBe("This is a fault in Waitron or this box's disk.");
    expect(text!["es-ES"].action).toBe("Es un fallo de Waitron o del disco de este servidor.");
    for (const { action } of Object.values(OPERATOR_WORDS).flatMap((row) => Object.values(row)))
      expect(action).not.toMatch(/below|abajo|abaixo|beheko|detalls|«(Por|Per|Zergatik)/i);
    const body = await pageFor("restore.placement_failed");
    expect(body).toContain(escapeHtml(text!["en-GB"].action));
    const spanish = await pageFor("restore.placement_failed", undefined, SPANISH);
    expect(spanish).toContain(escapeHtml(text!["es-ES"].action));
  });
});

describe("a start refused because the only copy of the database may be in a set-aside folder", () => {
  it("says the database was moved aside by a restore and names the fault", async () => {
    const text = OPERATOR_WORDS["restore.database_set_aside"];
    expect(text).toBeDefined();
    expect(text!["en-GB"].title).toMatch(/moved aside/i);
    expect(text!["en-GB"].action).toMatch(/^This is a fault in Waitron or this box's disk\. /);
    expect(text!["en-GB"].action).toContain(
      "a folder inside the venue folder, named in the box's own output. ",
    );
    expect(text!["es-ES"].title).toMatch(/apartada/i);
    expect(text!["es-ES"].action).toMatch(
      /^Es un fallo de Waitron o del disco de este servidor\. /,
    );
    expect(text!["es-ES"].action).toContain(
      "una carpeta dentro de la carpeta del local, cuyo nombre aparece en la salida del propio servidor. ",
    );
    const body = await pageFor("restore.database_set_aside");
    expect(body).toContain(escapeHtml(text!["en-GB"].title));
    const spanish = await pageFor("restore.database_set_aside", undefined, SPANISH);
    expect(spanish).toContain(escapeHtml(text!["es-ES"].title));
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

const bodyFor = (logDir: string, acceptLanguage?: string, shown: RecoveryState = state) =>
  reportOf(
    recoveryApp({ knownSecrets: NO_SECRETS, state: shown, logDir, onRetry: vi.fn() }),
    acceptLanguage,
  );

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
  const app = recoveryApp({
    knownSecrets: NO_SECRETS,
    state: fail(FRESH, "append_only.triggers_changed", new Date(2031, 9, 11, 10, 0), triggers),
    logDir: await logWith([line("server.boot_failed", { detail: "probe why" })]),
    onRetry: vi.fn(),
    freeSpace: async () => 4_321,
    ...extra,
  });
  const { report } = await reportAndPage(app);
  const names = fail === refusedWhileRunning ? [...triggers.missing, ...triggers.altered] : [];
  const kept = ["append_only.triggers_changed", "2031", "2026", "4 kB", "probe why", "boot_failed"];
  for (const [, language] of LOCALES) {
    const { page } = await reportAndPage(app, language);
    for (const text of [...kept, ...names]) {
      expect(report).toContain(text);
      expect(page.body).not.toContain(text);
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
    const tail = (await bodyFor(logDir)).split("Log tail\n")[1]!;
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

describe("a migration the engine refused", () => {
  const text = OPERATOR_WORDS["migrations.apply_failed"];

  it("says the database could not be updated, and that this is a fault in Waitron", () => {
    expect(text).toBeDefined();
    expect(text!["en-GB"].title).toBe(
      "The box's database could not be updated for the installed version of Waitron.",
    );
    expect(text!["en-GB"].action).toMatch(/^This is a fault in Waitron\. /);
    expect(text!["es-ES"].action).toMatch(/^Es un fallo de Waitron\. /);
  });

  // A restore runs the same update, so it cannot be offered as the fix.
  it("does not offer a restore as the fix", () => {
    expect(text!["en-GB"].action).not.toMatch(/restore it from a backup, or reinstall/i);
    expect(text!["es-ES"].action).not.toMatch(
      /restáurala desde una copia de seguridad, o reinstala/i,
    );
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

  const reportFor = (current: RecoveryState) => reportOf(appFor(current));

  it("says it stopped while running, in place of the count", async () => {
    const body = await reportFor(refused);
    expect(body).toContain("\nLevel: recovery. Stopped while running.\n");
    expect(body).not.toMatch(/Failed \d+ times/);
  });

  async function bodyOf(current: RecoveryState, language = "en-GB"): Promise<string> {
    return await (
      await appFor(current).request("/", { headers: { "Accept-Language": language } })
    ).text();
  }

  it.each([
    ["en-GB", "Waitron stopped", "Waitron did not start"],
    [SPANISH, "Waitron se ha detenido", "Waitron no ha arrancado"],
  ])("is headed as stopped, not as a failed start (%s)", async (language, heading, failed) => {
    const body = await bodyOf(refused, language);
    expect(body).toContain(`<title>${heading}</title>`);
    expect(body).toContain(`<h1>${heading}</h1>`);
    expect(body).not.toContain(failed);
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
    expect(page.body).toContain("<h1>Waitron stopped</h1>");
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
    const app = appFor({ ...state, refusedTriggers: { missing: ["a"], altered: ["b"] } });
    const { both } = await reportAndPage(app);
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
  const ROWS = [
    {
      code: "setup.start_again_incomplete",
      "en-GB": {
        title:
          "Start again did not finish: the box found files it did not expect, or could not read or delete one.",
        action:
          "The box has not changed files it did not expect, because they may be a venue restored from a backup. If you reinstall Waitron, the box starts fresh, but everything on it is lost.",
      },
      "es-ES": {
        title:
          "«Empezar de nuevo» no terminó: el servidor encontró archivos que no esperaba, o no pudo leer o borrar uno.",
        action:
          "El servidor no ha cambiado los archivos que no esperaba, porque pueden ser un local recuperado desde una copia de seguridad. Si reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que hay en él.",
      },
    },
    {
      code: "setup.start_again_files_found",
      "en-GB": {
        title: "Start again did not finish, and the box found files it did not expect.",
        action:
          "An earlier Start again was cut off. Since then, files have appeared on this box that Start again did not create. They may be a venue restored from a backup. The box has not changed them.",
      },
      "es-ES": {
        title: "«Empezar de nuevo» no terminó y el servidor encontró archivos que no esperaba.",
        action:
          "Un «Empezar de nuevo» anterior se interrumpió. Desde entonces han aparecido en este servidor archivos que «Empezar de nuevo» no creó. Pueden ser un local recuperado desde una copia de seguridad. El servidor no los ha cambiado.",
      },
    },
    {
      code: "setup.start_again_kept",
      "en-GB": {
        title: "Start again did not finish, and everything on this box was kept.",
        action:
          "Nothing was moved. This page stays until Waitron is reinstalled on this box. If Waitron is reinstalled, everything on this box is lost, the kept files included.",
      },
      "es-ES": {
        title: "«Empezar de nuevo» no terminó y se ha conservado todo lo que hay en este servidor.",
        action:
          "No se ha movido nada. Esta página sigue hasta que se reinstale Waitron en este servidor. Si se reinstala Waitron, se pierde todo lo que hay en el servidor, también los archivos conservados.",
      },
    },
    {
      code: "setup.start_again_move_unfinished",
      "en-GB": {
        title: "Start again was moving files aside and has not finished.",
        action:
          "Some of the files may already be in the set-aside folder. None has been deleted. “Retry a normal boot” finishes moving the files and starts a new first setup. Reinstalling Waitron loses everything on the box, including the files moved aside.",
      },
      "es-ES": {
        title: "«Empezar de nuevo» estaba apartando archivos y no ha terminado.",
        action:
          "Puede que algunos archivos ya estén en la carpeta apartada. Todos siguen en el servidor. «Reintentar un arranque normal» termina de mover los archivos e inicia una configuración inicial nueva. Si se reinstala Waitron, se pierde todo lo que hay en el servidor, también los archivos apartados.",
      },
    },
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

  it.each(ROWS)("names $code in both languages", async (row) => {
    for (const [lang, acceptLanguage] of LOCALES) {
      const body = await pageFor(row.code, undefined, acceptLanguage);
      expect(body, lang).toContain(escapeHtml(row[lang].title));
      expect(body, lang).toContain(escapeHtml(row[lang].action));
    }
  });

  it.each(ROWS)(
    "says a refused $code start was not counted, and never mentions the disk",
    async (row) => {
      const { report, both: english } = await reportAndPage(refusedApp(row.code));
      expect(report).toContain(
        "\nLevel: recovery. This start was refused before it began, and was not counted.\n",
      );
      expect(english).not.toContain("Failed 0 times");
      expect(english).not.toMatch(/disk/i);
      const spanish = await refusedPage(row.code, SPANISH);
      expect(spanish).not.toMatch(/disco/i);
    },
  );
  it("neither refused start sends the person to someone else, in either language", () => {
    for (const row of ROWS) {
      for (const lang of ["en-GB", "es-ES"] as const) {
        const action = OPERATOR_WORDS[row.code]![lang].action;
        expect(action, `${row.code} ${lang}`).not.toMatch(/whoever installed/i);
        expect(action, `${row.code} ${lang}`).not.toMatch(/quien instaló/i);
      }
    }
  });

  it("never suggests deleting in the Start again choices, except the one owner-approved sentence", () => {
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
        more: text.more(3),
        throttled: `${text.throttled(1)} ${text.throttled(5)}`,
        moved: text.moved("state/records/set-aside/2026-10-27T10-00-00Z"),
      });
    const checked = { "en-GB": NEVER_DELETE_EN, "es-ES": NEVER_DELETE_ES } as const;
    for (const lang of ["en-GB", "es-ES", "ca-ES", "ca-ES-valencia"] as const) {
      const pattern = lang === "en-GB" || lang === "es-ES" ? checked[lang] : NEVER_DELETE_CA;
      const entries = strings(START_AGAIN_PAGE_WORDS[lang]);
      expect(entries.length, lang).toBe(24);
      for (const [key, value] of entries) {
        expect(typeof value, `${lang} ${key}`).toBe("string");
        if (key === "moveDetail") continue;
        expect(value, `${lang} ${key}`).not.toMatch(pattern);
      }
      expect(START_AGAIN_PAGE_WORDS[lang].moveDetail, lang).toMatch(pattern);
    }
    expect(START_AGAIN_PAGE_WORDS["en-GB"].moveDetail).toBe(
      "The files are moved, unchanged, into a new folder on the box, and the rest of the interrupted setup is removed. The box then starts a new first setup, where you can recover from a backup or set up again.",
    );
    expect(START_AGAIN_PAGE_WORDS["es-ES"].moveDetail).toBe(
      "Los archivos se mueven, sin cambios, a una carpeta nueva del servidor, y se quita el resto de la configuración interrumpida. Después el servidor empieza una configuración inicial nueva, donde puedes recuperar desde una copia de seguridad o configurar de nuevo.",
    );
  });

  it("the unfinished Move names the Retry button the page draws, never tells the person to reinstall, and says reinstalling loses the moved files", async () => {
    const text = OPERATOR_WORDS["setup.start_again_move_unfinished"]!;
    for (const [lang, retry, moved] of [
      ["en-GB", "Retry a normal boot", "the files moved aside"],
      ["es-ES", "«Reintentar un arranque normal»", "los archivos apartados"],
    ] as const) {
      const button = retry.replace(/[«»]/g, "");
      expect(await refusedPage("setup.start_again_move_unfinished", lang)).toContain(
        `<button type="submit">${escapeHtml(button)}</button>`,
      );
      expect(text[lang].action, lang).toContain(retry);
      expect(text[lang].action, lang).toContain(moved);
      expect(text[lang].action, lang).not.toMatch(/\b(Press|Pulsa)\b/);
      expect(text[lang].action, lang).not.toMatch(/(^|[.!?;]\s+)(Reinstall|Reinstala)\b/);
    }
  });

  it("the unfinished Start again line never tells the person to reinstall, and says what reinstalling loses", () => {
    const text = OPERATOR_WORDS["setup.start_again_incomplete"]!;
    expect(text["en-GB"].action).not.toMatch(/(^|[.!?]\s+)Reinstall\b/);
    expect(text["en-GB"].action).toContain("lost");
    expect(text["es-ES"].action).not.toMatch(/(^|[.!?]\s+)Reinstala\b/);
    expect(text["es-ES"].action).toContain("pierde");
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
  const FOUND = OPERATOR_WORDS["setup.start_again_files_found"]!["en-GB"];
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
  const choose = (target: ReturnType<typeof app>["app"], choice: "keep" | "move") =>
    target.request(
      "/recovery-api/start-again",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ password: "pw", choice, listed: SURVEY.digest }).toString(),
      },
      tls(),
    );

  it("switches the recorded Move answer in place without submitting the choice again", async () => {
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
    const spanish = START_AGAIN_PAGE_WORDS["es-ES"];
    await page.getByRole("button", { name: spanish.continue }).click();
    const marked = page.locator("input[required][aria-invalid=true]");
    expect(await marked.count()).toBe(3);
    const danger = "rgb(179, 38, 30)";
    expect(await page.locator("legend").evaluate((n) => getComputedStyle(n).color)).toBe(danger);
    const choices = page.locator("fieldset label");
    expect(
      await choices.evaluateAll((rows) => rows.map((n) => getComputedStyle(n).borderColor)),
    ).toEqual([danger, danger]);
    expect(await page.locator(".box-form [id$=-error]").count()).toBe(0);
    const proceed = page.getByRole("button", { name: spanish.continue });
    expect(await proceed.isEnabled()).toBe(false);
    expect.soft(await page.evaluate(() => document.activeElement?.id)).toBe("start-again-password");
    await page.getByLabel(spanish.password).fill("pw");
    expect(await marked.count()).toBe(2);
    expect(await proceed.isEnabled()).toBe(false);
    await page.getByRole("radio", { name: spanish.moveTitle }).check();
    expect(await marked.count()).toBe(0);
    expect(await proceed.isEnabled()).toBe(true);
    await page.getByRole("button", { name: spanish.continue }).click();
    expect(await page.locator("html").getAttribute("lang")).toBe("es-ES");
    expect(await page.getByText(spanish.wrongPassword, { exact: true }).isVisible()).toBe(true);
    await page.locator(".box-languages summary").click();
    await page.getByRole("button", { name: "English" }).click({ timeout: 1_000 });
    expect(await page.getByText(WORDS.wrongPassword, { exact: true }).isVisible()).toBe(true);
    expect(await page.getByText(WORDS.forgotten, { exact: true }).isVisible()).toBe(true);
    expect(new URL(page.url()).pathname).toBe("/recovery-api/start-again");
    await page.getByLabel(WORDS.password).fill("pw");
    expect(await page.getByText(WORDS.forgotten, { exact: true }).count()).toBe(0);
    await page.getByRole("radio", { name: WORDS.moveTitle }).check();
    await page.getByRole("button", { name: WORDS.continue }).click();
    const folder = "state/records/set-aside/s1";
    expect(await page.locator("html").getAttribute("lang")).toBe("en-GB");
    // A reload then asks for the page, and does not send the form again.
    expect(page.url()).toBe("https://box.example/");
    expect(await page.getByText(WORDS.moved(folder), { exact: true }).isVisible()).toBe(true);
    await page.locator(".box-languages summary").click();
    await page.getByRole("button", { name: "Español" }).click({ timeout: 1_000 });
    expect(await page.getByText(spanish.moved(folder), { exact: true }).isVisible()).toBe(true);
    await page.locator(".box-languages summary").click();
    await page.getByRole("button", { name: "English" }).click({ timeout: 1_000 });
    expect(await page.title()).toBe(await page.getByRole("heading", { level: 1 }).innerText());
    await page.locator(".box-languages summary").click();
    expect(await page.getByRole("button", { name: "English", pressed: true }).isVisible()).toBe(
      true,
    );
    expect(await page.getByRole("button", { name: "Español", pressed: false }).isVisible()).toBe(
      true,
    );
    expect(await page.getByRole("navigation", { name: "Language", exact: true }).isVisible()).toBe(
      true,
    );
    expect(await page.getByText(WORDS.moved(folder), { exact: true }).isVisible()).toBe(true);
    await page.getByRole("button", { name: "Español" }).click({ timeout: 1_000 });
    expect(await page.getByRole("navigation", { name: "Idioma", exact: true }).isVisible()).toBe(
      true,
    );
    expect(await page.getByText(spanish.moved(folder), { exact: true }).isVisible()).toBe(true);
    expect(chooser).toHaveBeenCalledTimes(2);
    expect(await page.context().cookies()).toEqual([]);
  });

  it("recoveryApp with startAgain draws the section between the action and Retry, and mounts the route", async () => {
    const { app: surface } = app();
    const body = await (await surface.request("/", {}, tls())).text();
    const action = body.indexOf(escapeHtml(FOUND.action));
    const found = body.indexOf(escapeHtml(WORDS.filesFound));
    const form = body.indexOf(FORM_ACTION);
    const retry = body.indexOf(RETRY_ACTION);
    expect(action).toBeGreaterThan(-1);
    expect(found).toBeGreaterThan(action);
    expect(form).toBeGreaterThan(found);
    expect(retry).toBeGreaterThan(form);
    expect(body).toContain("<li>venue/venue.db</li>");

    const plain = await (await surface.request("/")).text();
    expect(plain).toContain(escapeHtml(WORDS.insecureForm));
    expect(plain).not.toContain(FORM_ACTION);
    expect(plain).not.toContain('type="password"');

    const refused = app(() => Promise.reject(new AppError("setup.owner_required", {})));
    const answer = await choose(refused.app, "keep");
    expect(answer.status).toBe(403);
    const page = await answer.text();
    expect(page).toContain(escapeHtml(FOUND.title));
    expect(page).toContain(escapeHtml(WORDS.wrongPassword));
    expect(page.indexOf(FORM_ACTION)).toBeLessThan(page.indexOf(RETRY_ACTION));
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
    expect(body).not.toContain(escapeHtml(WORDS.filesFound));
    expect(body).not.toContain(FORM_ACTION);
  });

  it("after Keep, GET / shows the kept page and no form", async () => {
    const { app: surface, onFinished } = app();
    const answer = await choose(surface, "keep");
    expect(answer.status).toBe(200);
    for (const page of [
      await answer.text(),
      await (await surface.request("/", {}, tls())).text(),
    ]) {
      expect(page).toContain(escapeHtml(KEPT.title));
      expect(page).toContain(escapeHtml(KEPT.action));
      expect(page).not.toContain(escapeHtml(FOUND.title));
      expect(page).not.toContain(escapeHtml(WORDS.filesFound));
      expect(page).not.toContain(FORM_ACTION);
      expect(page).not.toContain('type="password"');
    }
    expect(onFinished).not.toHaveBeenCalled();
  });

  it("after Move, the answer names the folder and draws no form", async () => {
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
    expect(page).toContain(escapeHtml(WORDS.moved("state/records/set-aside/s1")));
    expect(page).not.toContain(FORM_ACTION);
    expect(onFinished).toHaveBeenCalledOnce();
  });

  it("a Move that failed after its record answers 409 with the move-unfinished page in each language, no choice form, no restart, and GET / stays on it", async () => {
    for (const locale of ["en-GB", "es-ES"] as const) {
      const text = OPERATOR_WORDS["setup.start_again_move_unfinished"]![locale];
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
            password: "pw",
            choice: "move",
            listed: SURVEY.digest,
          }).toString(),
        },
        tls(),
      );
      expect(answer.status, locale).toBe(409);
      const after = await surface.request("/", { headers: { "Accept-Language": locale } }, tls());
      for (const page of [await answer.text(), await after.text()]) {
        expect(page, locale).toContain(escapeHtml(text.title));
        expect(page, locale).toContain(escapeHtml(text.action));
        expect(page, locale).not.toContain(
          escapeHtml(OPERATOR_WORDS["setup.start_again_files_found"]![locale].title),
        );
        expect(page, locale).not.toContain(escapeHtml(START_AGAIN_PAGE_WORDS[locale].filesFound));
        expect(page, locale).not.toContain(FORM_ACTION);
        expect(page, locale).not.toContain("<fieldset");
        expect(page, locale).not.toContain('type="password"');
        expect(page, locale).toContain(RETRY_ACTION);
      }
      expect(onFinished, locale).not.toHaveBeenCalled();
    }
  });

  it("a logger that throws on the failed-choice warning still leaves GET / on the move-unfinished page", async () => {
    const unfinished = OPERATOR_WORDS["setup.start_again_move_unfinished"]!["en-GB"];
    const throwingOnFailure: RecoveryDeps["log"] = (_level, event) => {
      if (event === "recovery.start_again_choice_failed") throw new Error("log sink failed");
    };
    const { app: surface } = app(
      () => Promise.reject(new AppError("setup.start_again_move_unfinished", {})),
      throwingOnFailure,
    );
    await choose(surface, "move");
    const page = await (await surface.request("/", {}, tls())).text();
    expect(page).toContain(escapeHtml(unfinished.title));
    expect(page).not.toContain(FORM_ACTION);
    expect(page).not.toContain('type="password"');
  });

  it("after a Move that failed after its record, a later Keep or Move is answered with the move-unfinished page and chooses nothing", async () => {
    const unfinished = OPERATOR_WORDS["setup.start_again_move_unfinished"]!["en-GB"];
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
      expect(page, choice).toContain(escapeHtml(unfinished.title));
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
    const { body: page } = await draw({
      code: "setup.start_again_kept",
      locale: "en-GB",
      secure: true,
    });
    expect(page).toContain(escapeHtml(KEPT.title));
    expect(page).not.toContain(escapeHtml(FOUND.title));
    expect(page).not.toContain(escapeHtml(WORDS.filesFound));
    expect(page).not.toContain(FORM_ACTION);
    expect(page).not.toContain('type="password"');
  });

  it("after Move, the answer in each language says only that Start again finished: no files-found title or action, and no Retry", async () => {
    for (const locale of ["en-GB", "es-ES"] as const) {
      const found = OPERATOR_WORDS["setup.start_again_files_found"]![locale];
      const words = START_AGAIN_PAGE_WORDS[locale];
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
            password: "pw",
            choice: "move",
            listed: SURVEY.digest,
          }).toString(),
        },
        tls(),
      );
      expect(answer.status, locale).toBe(200);
      const page = await answer.text();
      const moved = page.indexOf(escapeHtml(words.moved("state/records/set-aside/s1")));
      expect(moved, locale).toBeGreaterThan(-1);
      expect(page.indexOf("<li>venue/venue.db</li>"), locale).toBeGreaterThan(moved);
      expect(page, locale).not.toContain(escapeHtml(found.title));
      expect(page, locale).not.toContain(escapeHtml(found.action));
      expect(page, locale).not.toContain(RETRY_ACTION);
      expect(page, locale).not.toContain(FORM_ACTION);
    }
  });

  it("after Move, GET / in each language draws the moved answer: no files-found title or action, no form, no Retry", async () => {
    for (const locale of ["en-GB", "es-ES"] as const) {
      const found = OPERATOR_WORDS["setup.start_again_files_found"]![locale];
      const words = START_AGAIN_PAGE_WORDS[locale];
      const { app: surface } = app(MOVED);
      expect((await choose(surface, "move")).status, locale).toBe(200);
      const after = await surface.request("/", { headers: { "Accept-Language": locale } }, tls());
      const page = await after.text();
      expect(page, locale).toContain(escapeHtml(words.moved("state/records/set-aside/s1")));
      expect(page, locale).not.toContain(escapeHtml(found.title));
      expect(page, locale).not.toContain(escapeHtml(found.action));
      expect(page, locale).not.toContain(RETRY_ACTION);
      expect(page, locale).not.toContain(FORM_ACTION);
      expect(page, locale).not.toContain('type="password"');
    }
  });

  it("a logger that throws on the recorded choice still leaves GET / on the moved answer after a Move", async () => {
    const { app: surface } = app(MOVED, throwingOnChoice);
    await choose(surface, "move");
    const page = await (await surface.request("/", {}, tls())).text();
    expect(page).toContain(escapeHtml(WORDS.moved("state/records/set-aside/s1")));
    expect(page).not.toContain(FORM_ACTION);
    expect(page).not.toContain('type="password"');
  });

  it("after Move, a later Keep or Move is answered 409 with the moved answer and chooses nothing", async () => {
    const chooser = vi.fn<NonNullable<StartAgain["choose"]>>(MOVED);
    const { app: surface, onFinished } = app(chooser);
    expect((await choose(surface, "move")).status).toBe(200);
    for (const choice of ["move", "keep"] as const) {
      const again = await choose(surface, choice);
      expect(again.status, choice).toBe(409);
      const page = await again.text();
      expect(page, choice).toContain(escapeHtml(WORDS.moved("state/records/set-aside/s1")));
      expect(page, choice).not.toContain(escapeHtml(KEPT.title));
      expect(page, choice).not.toContain(escapeHtml(FOUND.title));
      expect(page, choice).not.toContain(FORM_ACTION);
      expect(page, choice).not.toContain(RETRY_ACTION);
    }
    expect(chooser).toHaveBeenCalledOnce();
    expect(onFinished).toHaveBeenCalledOnce();
  });

  it("fits the file list and choice labels on a phone, with one filled button", async () => {
    const { app: surface } = app();
    const body = await (await surface.request("/", {}, tls())).text();
    await using browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(body);
    const file = page.getByText("venue/venue.db", { exact: true });
    expect(await file.evaluate((item) => getComputedStyle(item).overflowWrap)).toBe("anywhere");
    const widths = await page
      .getByRole("radio")
      .evaluateAll((radios) => radios.map((radio) => radio.getBoundingClientRect().width));
    expect(widths).toHaveLength(2);
    expect.soft(widths).toEqual([20, 20]);
    const radio = page.getByRole("radio").first();
    const choice = await radio.evaluate((node) => ({
      accent: getComputedStyle(node).accentColor,
      height: node.closest("label")!.getBoundingClientRect().height,
    }));
    expect(choice.accent).toBe("rgb(0, 115, 146)");
    expect(choice.height).toBeGreaterThanOrEqual(44);
    await page.getByText(WORDS.keepDetail, { exact: true }).click();
    expect.soft(await radio.isChecked()).toBe(true);
    expect
      .soft(await radio.evaluate((node) => getComputedStyle(node.closest("label")!).borderColor))
      .toBe("rgb(0, 115, 146)");
    expect(
      await page
        .locator(".box-form button")
        .evaluateAll((buttons) =>
          buttons.map((button) => getComputedStyle(button).backgroundColor),
        ),
    ).toEqual(["rgb(0, 115, 146)", "rgb(255, 255, 255)"]);
  });
});
