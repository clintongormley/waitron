import { EventEmitter } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TLSSocket } from "node:tls";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  surveyStartAgainLeftovers,
  type StartAgainSurvey,
  type StartAgainUnit,
} from "@waitron/provisioning";
import {
  START_AGAIN_ADMIN,
  START_AGAIN_ADMIN_PASSWORD,
  startAgainAttempt,
} from "@waitron/provisioning/testing/start-again-attempt";
import { AppError, type SupportedLocale } from "@waitron/shared";
import { FULL_DISK_BYTES } from "./boot-failure.js";
import { formLine } from "./guide-pages.js";
import { escapeHtml } from "./html-page.js";
import { OPERATOR_WORDS, RECOVERY_PAGE_WORDS } from "./i18n/recovery-page.js";
import { START_AGAIN_PAGE_WORDS } from "./i18n/start-again-page.js";
import { WAITING_PAGE_WORDS } from "./i18n/waiting-page.js";
import type { RecoveryDeps } from "./recovery-surface.js";
import {
  mountStartAgainChoice,
  movedFolder,
  renderStartAgainSection,
  type StartAgainMessage,
  type StartAgainView,
} from "./recovery-start-again.js";

type Choice = Extract<StartAgainSurvey, { kind: "choice" }>;

const LANGS = ["en-GB", "es-ES"] as const satisfies readonly SupportedLocale[];
const NOW = new Date("2026-10-27T10:00:00.000Z");

function fileUnit(root: "venue" | "state", path: string, pieces = [path]): StartAgainUnit {
  return {
    root,
    path,
    why: "not-created",
    pieces,
    entries: pieces.map((piece) => ({
      path: piece,
      type: "file" as const,
      ino: "1",
      size: "10",
      mtimeNs: "1",
    })),
  };
}

function folderUnit(root: "venue" | "state", path: string): StartAgainUnit {
  return {
    root,
    path,
    why: "not-created",
    pieces: [path],
    entries: [
      { path, type: "folder", ino: "2", size: null, mtimeNs: null },
      { path: `${path}/inner.json`, type: "file", ino: "3", size: "4", mtimeNs: "1" },
    ],
  };
}

function survey(units: StartAgainUnit[]): Choice {
  return {
    kind: "choice",
    attemptId: "attempt",
    frozenDigest: "frozen",
    markerSha256: "marker",
    units,
    digest: "d".repeat(64),
  };
}

const OWNER_EXAMPLE = survey([fileUnit("venue", "venue.db")]);

function render(input: Partial<Parameters<typeof renderStartAgainSection>[0]> = {}): string {
  return renderStartAgainSection({
    survey: OWNER_EXAMPLE,
    locale: "en-GB",
    secure: true,
    ...input,
  });
}

/** The text of each `<li>` in the found-files list, in order. */
function listed(html: string): string[] {
  return [...html.matchAll(/<li>([^<]*)<\/li>/g)].map((match) => match[1]!);
}

describe("renderStartAgainSection", () => {
  it("lists the owner's example as venue/venue.db", () => {
    const html = render();
    expect(html).toContain(escapeHtml("Files found:"));
    expect(listed(html)).toEqual(["venue/venue.db"]);
  });

  it("lists a folder with a trailing slash, and a database followed by its side files", () => {
    const html = render({
      survey: survey([
        fileUnit("venue", "venue.db", ["venue.db-wal", "venue.db-shm", "venue.db"]),
        folderUnit("state", "first-setup-resolutions/abc"),
      ]),
    });
    expect(listed(html)).toEqual([
      "venue/venue.db",
      "venue/venue.db-wal",
      "venue/venue.db-shm",
      "state/first-setup-resolutions/abc/",
    ]);
  });

  it("escapes a found path holding markup", () => {
    const html = render({ survey: survey([fileUnit("venue", "<b>x</b>")]) });
    expect(html).not.toContain("<b>x</b>");
    expect(listed(html)).toEqual([escapeHtml("venue/<b>x</b>")]);
  });

  it("says the choice cannot be made over HTTP and omits the form", () => {
    for (const [locale, refusal] of [
      ["en-GB", "This choice cannot be made over HTTP."],
      ["es-ES", "Esta elección no se puede hacer por HTTP."],
    ] as const) {
      const html = render({ locale, secure: false });
      expect(html, locale).not.toMatch(/<input\b/);
      expect(html, locale).not.toMatch(/<form\b/);
      expect(html, locale).toContain(`<p>${escapeHtml(refusal)}</p>`);
      expect(listed(html), locale).toEqual(["venue/venue.db"]);
    }
    const secure = render();
    expect(secure).toContain('<input type="password"');
    expect(secure).not.toContain(escapeHtml(START_AGAIN_PAGE_WORDS["en-GB"].insecureForm));
  });

  it("with secure: false, draws a refusal's red line in place of the insecure-form text, and still no password box", () => {
    for (const locale of LANGS) {
      const text = START_AGAIN_PAGE_WORDS[locale];
      const html = render({ locale, secure: false, message: { kind: "insecure" } });
      const message = formLine(text.insecure, "start-again-message");
      expect(html, locale).toContain(message);
      expect(html, locale).not.toContain(escapeHtml(text.insecureForm));
      expect(html.indexOf(message), locale).toBeGreaterThan(html.indexOf("</ul>"));
      expect(html, locale).not.toMatch(/<input\b/);
      expect(html, locale).not.toMatch(/<form\b/);
    }
  });

  it("marks the choice group legend as required in both languages", () => {
    for (const [locale, choice] of [
      ["en-GB", "What should the box do?"],
      ["es-ES", "¿Qué debe hacer el servidor?"],
    ] as const) {
      const html = render({ locale });
      const legend = `<fieldset>\n<legend>${escapeHtml(choice)} <span class="required">*</span></legend>`;
      expect(html, locale).toContain(legend);
      expect(html.indexOf(legend), locale).toBeLessThan(html.indexOf('type="radio"'));
      expect(html.indexOf(legend), locale).toBeGreaterThan(html.indexOf('type="password"'));
    }
  });

  it("a moved answer draws no form: no password, no radios, no Continue", () => {
    for (const locale of LANGS) {
      const text = START_AGAIN_PAGE_WORDS[locale];
      const html = render({ locale, message: { kind: "moved", folder: "state/<i>aside</i>" } });
      expect(html, locale).toContain(
        `<p id="start-again-message">${escapeHtml(text.moved("state/<i>aside</i>"))}</p>`,
      );
      expect(html, locale).not.toMatch(/<form\b|<input\b|<button\b|<fieldset\b/);
      expect(html, locale).not.toContain(escapeHtml(text.continue));
    }
  });

  it("shows 50 paths and 'and N more'", () => {
    const units = Array.from({ length: 53 }, (_, i) =>
      fileUnit("state", `found-${String(i).padStart(2, "0")}.json`),
    );
    for (const locale of LANGS) {
      const html = render({ locale, survey: survey(units) });
      const lines = listed(html);
      expect(lines, locale).toHaveLength(51);
      expect(lines[49], locale).toBe("state/found-49.json");
      expect(lines[50], locale).toBe(escapeHtml(START_AGAIN_PAGE_WORDS[locale].more(3)));
    }
    expect(START_AGAIN_PAGE_WORDS["en-GB"].more(3)).toBe("and 3 more");
    expect(START_AGAIN_PAGE_WORDS["es-ES"].more(3)).toBe("y 3 más");
    const exactly50 = listed(render({ survey: survey(units.slice(0, 50)) }));
    expect(exactly50).toHaveLength(50);
    expect(exactly50.at(-1)).toBe("state/found-49.json");
  });

  it("marks both fields required, and posts the password, the choice and the list", () => {
    const html = render();
    expect(html).toContain(
      '<form method="post" action="/recovery-api/start-again" class="box-form" novalidate>',
    );
    const password = html.match(/<input type="password"[^>]*>/)![0];
    expect(password).toContain('name="password"');
    expect(password).toContain('autocomplete="current-password"');
    expect(password).toMatch(/\brequired\b/);
    expect(html).toContain(
      '<label for="start-again-password">Administrator password <span class="required">*</span></label>',
    );
    const radios = [...html.matchAll(/<input type="radio"[^>]*>/g)].map((match) => match[0]);
    expect(radios).toHaveLength(2);
    expect(radios[0]).toContain('value="keep"');
    expect(radios[1]).toContain('value="move"');
    for (const radio of radios) {
      expect(radio).toContain('name="choice"');
      expect(radio).toMatch(/\brequired\b/);
      expect(radio).not.toContain("checked");
    }
    expect(html).toContain(`<input type="hidden" name="listed" value="${"d".repeat(64)}">`);
    expect(html).toContain('<button type="submit">Continue</button>');
    expect(html).not.toMatch(/style=|color|font|size/i);
  });

  it("shows each choice's title in bold, its detail, and Move's unsent line", () => {
    for (const locale of LANGS) {
      const text = START_AGAIN_PAGE_WORDS[locale];
      const html = render({ locale });
      const keep = html.indexOf(`<strong>${escapeHtml(text.keepTitle)}</strong>`);
      const keepDetail = html.indexOf(escapeHtml(text.keepDetail));
      const move = html.indexOf(`<strong>${escapeHtml(text.moveTitle)}</strong>`);
      const moveDetail = html.indexOf(escapeHtml(text.moveDetail));
      const unsent = html.indexOf(escapeHtml(text.moveUnsent));
      expect(keep, locale).toBeGreaterThan(-1);
      expect([keep, keepDetail, move, moveDetail, unsent], locale).toEqual(
        [keep, keepDetail, move, moveDetail, unsent].sort((a, b) => a - b),
      );
      expect(keepDetail, locale).toBeGreaterThan(keep);
    }
  });

  it("after a refused Move that cannot be moved aside, neither choice is checked", () => {
    const html = render({ chosen: "move", message: { kind: "moveUnavailable" } });
    const radios = [...html.matchAll(/<input type="radio"[^>]*>/g)].map((match) => match[0]);
    expect(radios).toHaveLength(2);
    for (const radio of radios) expect(radio).not.toContain("checked");
  });

  it("puts Continue in its own paragraph, so the Retry form below it does not touch it", () => {
    for (const locale of LANGS) {
      const html = render({ locale });
      expect(html, locale).toContain(
        `<p><button type="submit">${escapeHtml(START_AGAIN_PAGE_WORDS[locale].continue)}</button></p>\n</form>`,
      );
    }
  });

  it("re-checks the chosen radio after a refusal", () => {
    const html = render({ chosen: "move", message: { kind: "wrongPassword" } });
    const radios = [...html.matchAll(/<input type="radio"[^>]*>/g)].map((match) => match[0]);
    expect(radios[0]).not.toContain("checked");
    expect(radios[1]).toContain("checked");
  });

  it("the full-disk and forgotten-password words end with the restore-a-backup clause, in both languages", () => {
    for (const key of ["diskFull", "forgotten"] as const) {
      expect(START_AGAIN_PAGE_WORDS["en-GB"][key], key).toMatch(
        /these files included, unless a backup is restored afterwards\.$/,
      );
      expect(START_AGAIN_PAGE_WORDS["es-ES"][key], key).toMatch(
        /también estos archivos, salvo que después se restaure una copia de seguridad\.$/,
      );
    }
  });

  it("shows each message in both languages in its place", () => {
    const fieldOf = (html: string, id: string) =>
      html.match(new RegExp(`<p id="${id}">([^<]*)</p>`))?.[1];
    const bottomOf = (html: string) =>
      html.match(
        /<p id="start-again-message" class="form-message" role="alert"><svg [^>]*><path [^>]*\/><\/svg><span>([^<]*)<\/span><\/p>/,
      )?.[1];
    const continueAt = (html: string) => html.indexOf('<button type="submit">');
    for (const locale of LANGS) {
      const text = START_AGAIN_PAGE_WORDS[locale];
      const bottomOnly: Array<[StartAgainMessage, string]> = [
        [
          { kind: "filesChanged" },
          locale === "en-GB"
            ? "The files on the box have changed since this page was opened. Nothing was changed."
            : "Los archivos del servidor han cambiado desde que se abrió esta página. No se ha cambiado nada.",
        ],
        [
          { kind: "notOffered" },
          locale === "en-GB"
            ? "This choice is no longer offered. Nothing was changed."
            : "Esta opción ya no está disponible. No se ha cambiado nada.",
        ],
        [
          { kind: "failed" },
          locale === "en-GB"
            ? "Request unsuccessful, please try again."
            : "No se pudo completar la solicitud. Inténtalo de nuevo.",
        ],
        [{ kind: "insecure" }, text.insecure],
        [{ kind: "otherPage" }, text.otherPage],
        [{ kind: "busy" }, text.busy],
        [{ kind: "diskFull" }, text.diskFull],
        [{ kind: "moveUnavailable" }, text.moveUnavailable],
        [{ kind: "notSaved" }, text.notSaved],
        [{ kind: "notFinished" }, text.notFinished],
        [{ kind: "throttled", minutes: 1 }, `${text.throttled(1)} ${text.forgotten}`],
        [{ kind: "throttled", minutes: 4 }, `${text.throttled(4)} ${text.forgotten}`],
      ];
      for (const [message, expected] of bottomOnly) {
        const html = render({ locale, message });
        expect(bottomOf(html), `${locale} ${message.kind}`).toBe(escapeHtml(expected));
        expect(html.indexOf('id="start-again-message"'), message.kind).toBeLessThan(
          continueAt(html),
        );
        expect(html.indexOf('id="start-again-message"'), message.kind).toBeGreaterThan(
          html.indexOf('value="move"'),
        );
        expect(fieldOf(html, "start-again-password-error"), message.kind).toBeUndefined();
        expect(fieldOf(html, "start-again-choice-error"), message.kind).toBeUndefined();
        expect(html, message.kind).not.toContain("aria-invalid");
      }

      const missing = render({ locale, message: { kind: "passwordMissing" } });
      expect(fieldOf(missing, "start-again-password-error")).toBe(
        escapeHtml(WAITING_PAGE_WORDS[locale].carryOn.passwordMissing),
      );
      expect(missing.indexOf('id="start-again-password-error"')).toBeGreaterThan(
        missing.indexOf('type="password"'),
      );
      expect(missing.indexOf('id="start-again-password-error"')).toBeLessThan(
        missing.indexOf('type="radio"'),
      );
      expect(missing).toMatch(/<input type="password"[^>]*aria-invalid="true"/);
      expect(bottomOf(missing)).toBeUndefined();

      const noChoice = render({ locale, message: { kind: "choiceMissing" } });
      if (locale === "en-GB") expect.soft(text.choiceMissing).toBe("No option is chosen.");
      expect(noChoice).toMatch(/value="keep"[^>]*autofocus/);
      expect(fieldOf(noChoice, "start-again-choice-error")).toBe(escapeHtml(text.choiceMissing));
      expect(noChoice.indexOf('id="start-again-choice-error"')).toBeGreaterThan(
        noChoice.indexOf('value="move"'),
      );
      expect(noChoice.indexOf('id="start-again-choice-error"')).toBeLessThan(continueAt(noChoice));
      expect(fieldOf(noChoice, "start-again-password-error")).toBeUndefined();
      expect(bottomOf(noChoice)).toBeUndefined();

      const wrong = render({ locale, message: { kind: "wrongPassword" } });
      expect(fieldOf(wrong, "start-again-password-error")).toBe(escapeHtml(text.wrongPassword));
      expect(bottomOf(wrong)).toBe(escapeHtml(text.forgotten));

      const none = render({ locale });
      expect(bottomOf(none)).toBeUndefined();
      expect(none).not.toContain("aria-invalid");
    }
    expect(START_AGAIN_PAGE_WORDS["en-GB"].throttled(1)).toBe(
      "Too many wrong passwords. Recovery actions that need the administrator password are blocked for 1 minute. Nothing was changed.",
    );
    expect(START_AGAIN_PAGE_WORDS["en-GB"].throttled(4)).toBe(
      "Too many wrong passwords. Recovery actions that need the administrator password are blocked for 4 minutes. Nothing was changed.",
    );
    expect(START_AGAIN_PAGE_WORDS["es-ES"].throttled(1)).toBe(
      "Demasiadas contraseñas incorrectas. Las opciones de recuperación que requieren la contraseña de administrador están bloqueadas durante 1 minuto. No se ha cambiado nada.",
    );
    expect(START_AGAIN_PAGE_WORDS["es-ES"].throttled(4)).toBe(
      "Demasiadas contraseñas incorrectas. Las opciones de recuperación que requieren la contraseña de administrador están bloqueadas durante 4 minutos. No se ha cambiado nada.",
    );
  });

  it("a Spanish string differs from its English twin for every key", () => {
    const english = START_AGAIN_PAGE_WORDS["en-GB"];
    const spanish = START_AGAIN_PAGE_WORDS["es-ES"];
    expect(Object.keys(spanish).sort()).toEqual(Object.keys(english).sort());
    const sample = (text: typeof english) => ({
      ...text,
      more: text.more(3),
      throttled: text.throttled(4),
      moved: text.moved("state/aside"),
    });
    const en = sample(english);
    const es = sample(spanish);
    for (const key of Object.keys(en) as Array<keyof typeof en>) {
      expect(es[key], key).not.toBe(en[key]);
    }
  });

  it("sends nobody to someone else, in either language", () => {
    for (const locale of ["en-GB", "es-ES"] as const) {
      const text = START_AGAIN_PAGE_WORDS[locale];
      const sampled = {
        ...text,
        more: text.more(3),
        throttled: text.throttled(4),
        moved: text.moved("state/aside"),
      };
      for (const [key, value] of Object.entries(sampled)) {
        expect(value, `${locale} ${key}`).not.toMatch(
          /whoever installed|quien instaló|support|soporte/i,
        );
      }
    }
  });
});

const sockets: TLSSocket[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.destroy();
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function tls(extra: Record<string, unknown> = {}) {
  const socket = new TLSSocket(new Socket());
  sockets.push(socket);
  return { incoming: { socket }, ...extra };
}

type StartAgainDeps = NonNullable<RecoveryDeps["startAgain"]>;
const ROOTS = { stateDir: "/box/state", venueDir: "/box/venue" };
const ROUTE_SURVEY = survey([fileUnit("venue", "venue.db"), folderUnit("state", "extra")]);
const FORM = { password: "the-password", choice: "keep", listed: ROUTE_SURVEY.digest };
const ENVIRONMENT_KEYS = { WAITRON_CREDENTIALS_KEY: "ZW52aXJvbm1lbnQ=" };

function mounted(overrides: Partial<StartAgainDeps> = {}) {
  const choose = vi.fn<NonNullable<StartAgainDeps["choose"]>>(() =>
    Promise.resolve({ choice: "keep" as const }),
  );
  const onFinished = vi.fn(() => Promise.resolve());
  const log = vi.fn();
  const render = vi.fn((view: StartAgainView) => `<main>${view.code}</main>`);
  const deps: StartAgainDeps = {
    roots: ROOTS,
    survey: ROUTE_SURVEY,
    environmentKeys: ENVIRONMENT_KEYS,
    onFinished,
    choose,
    now: () => NOW,
    ...overrides,
  };
  const app = new Hono();
  mountStartAgainChoice(app, deps, render, log);
  return { app, choose, onFinished, log, render };
}

function post(
  app: Hono,
  body: string | Record<string, string>,
  options: { headers?: Record<string, string>; env?: unknown } = {},
) {
  return app.request(
    "/recovery-api/start-again",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", ...options.headers },
      body: typeof body === "string" ? body : new URLSearchParams(body).toString(),
    },
    options.env ?? tls(),
  );
}

describe("mountStartAgainChoice", () => {
  it("a POST without TLS is refused 403 and choose is never called", async () => {
    const { app, choose, render } = mounted();
    for (const env of [{}, { incoming: { socket: new Socket() } }]) {
      const response = await post(app, FORM, { env });
      expect(response.status).toBe(403);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(render).toHaveBeenLastCalledWith({
        code: "setup.start_again_files_found",
        locale: "en-GB",
        secure: false,
        message: { kind: "insecure" },
      });
    }
    expect(choose).not.toHaveBeenCalled();
  });

  it("a POST from another origin is refused 403", async () => {
    const { app, choose, render } = mounted();
    const refused: Array<Record<string, string>> = [
      { Origin: "https://elsewhere.example" },
      { "Sec-Fetch-Site": "cross-site" },
      { "Sec-Fetch-Site": "same-site" },
    ];
    for (const headers of refused) {
      const response = await post(app, FORM, { headers });
      expect(response.status, JSON.stringify(headers)).toBe(403);
      expect(render).toHaveBeenLastCalledWith({
        code: "setup.start_again_files_found",
        locale: "en-GB",
        secure: true,
        message: { kind: "otherPage" },
      });
    }
    expect(choose).not.toHaveBeenCalled();
    const same = await post(app, FORM, {
      headers: { Origin: "http://localhost", "Sec-Fetch-Site": "same-origin" },
    });
    expect(same.status).toBe(200);
    expect(choose).toHaveBeenCalledOnce();
  });

  it("an over-long or wrongly typed body is refused 400", async () => {
    const { app, choose, render } = mounted();
    const cases: Array<[string, Parameters<typeof post>[1], Parameters<typeof post>[2]]> = [
      ["over-long", { ...FORM, password: "x".repeat(4097) }, {}],
      ["json", JSON.stringify(FORM), { headers: { "Content-Type": "application/json" } }],
      ["extra field", { ...FORM, other: "1" }, {}],
      ["repeated field", `${new URLSearchParams(FORM).toString()}&choice=move`, {}],
      ["no listed", { password: FORM.password, choice: FORM.choice }, {}],
    ];
    for (const [name, body, options] of cases) {
      const response = await post(app, body, options);
      expect(response.status, name).toBe(400);
      expect(render, name).toHaveBeenLastCalledWith(
        expect.objectContaining({ message: { kind: "failed" }, secure: true }),
      );
    }
    const wrongChoice = await post(app, { ...FORM, choice: "delete" });
    expect(wrongChoice.status).toBe(400);
    expect(render).toHaveBeenLastCalledWith(
      expect.objectContaining({ message: { kind: "choiceMissing" } }),
    );
    expect(choose).not.toHaveBeenCalled();
  });

  it("a missing password, or both fields missing, reports the password; a missing choice reports the choice", async () => {
    const { app, choose, render } = mounted();
    expect((await post(app, { ...FORM, password: "" })).status).toBe(400);
    expect(render).toHaveBeenLastCalledWith({
      code: "setup.start_again_files_found",
      locale: "en-GB",
      secure: true,
      message: { kind: "passwordMissing" },
      chosen: "keep",
    });
    expect((await post(app, { listed: FORM.listed })).status).toBe(400);
    expect(render).toHaveBeenLastCalledWith(
      expect.objectContaining({ message: { kind: "passwordMissing" } }),
    );
    expect((await post(app, { password: "p", listed: FORM.listed })).status).toBe(400);
    expect(render).toHaveBeenLastCalledWith(
      expect.objectContaining({ message: { kind: "choiceMissing" } }),
    );
    expect(choose).not.toHaveBeenCalled();
  });

  const low = () => Promise.resolve({ bavail: 1, frsize: FULL_DISK_BYTES - 1 });
  const roomy = () => Promise.resolve({ bavail: 1, frsize: FULL_DISK_BYTES * 4 });
  const ROWS: Array<{
    name: string;
    error: unknown;
    status: number;
    message: StartAgainMessage;
    statfs?: StartAgainDeps["statfs"];
    reason?: string;
  }> = [
    {
      name: "setup.request_invalid password",
      error: new AppError("setup.request_invalid", { field: "password" }),
      status: 400,
      message: { kind: "passwordMissing" },
    },
    {
      name: "setup.request_invalid choice",
      error: new AppError("setup.request_invalid", { field: "choice" }),
      status: 400,
      message: { kind: "choiceMissing" },
    },
    {
      name: "setup.owner_required",
      error: new AppError("setup.owner_required", {}),
      status: 403,
      message: { kind: "wrongPassword" },
    },
    {
      name: "password.throttled",
      error: new AppError("password.throttled", { retryAfterSeconds: 61 }),
      status: 429,
      message: { kind: "throttled", minutes: 2 },
    },
    {
      name: "setup.start_again_files_changed",
      error: new AppError("setup.start_again_files_changed", {}),
      status: 409,
      message: { kind: "filesChanged" },
    },
    {
      name: "setup.not_ready",
      error: new AppError("setup.not_ready", {}),
      status: 409,
      message: { kind: "notOffered" },
    },
    {
      name: "setup.start_again_kept",
      error: new AppError("setup.start_again_kept", {}),
      status: 409,
      message: { kind: "notOffered" },
    },
    {
      name: "provisioning.database_in_use",
      error: new AppError("provisioning.database_in_use", { database: "venue" }),
      status: 409,
      message: { kind: "busy" },
    },
    {
      name: "setup.start_again_set_aside_unavailable",
      error: new AppError("setup.start_again_set_aside_unavailable", {}),
      status: 409,
      message: { kind: "moveUnavailable" },
    },
    {
      name: "setup.attempt_invalid on a full disk",
      error: new AppError("setup.attempt_invalid", {}),
      status: 409,
      message: { kind: "diskFull" },
      statfs: low,
    },
    {
      name: "setup.attempt_invalid with room",
      error: new AppError("setup.attempt_invalid", {}),
      status: 409,
      message: { kind: "notSaved" },
      statfs: roomy,
    },
    {
      name: "setup.attempt_invalid with free space unknown",
      error: new AppError("setup.attempt_invalid", {}),
      status: 409,
      message: { kind: "notSaved" },
      statfs: () => Promise.reject(new Error("statfs refused")),
    },
    {
      name: "a venue lock that cannot open on a full disk",
      error: Object.assign(new Error("unable to open database file"), {
        code: "ERR_SQLITE_ERROR",
        errcode: 14,
        errstr: "unable to open database file",
      }),
      status: 409,
      message: { kind: "diskFull" },
      statfs: low,
    },
    {
      name: "a venue lock that cannot open with room",
      error: Object.assign(new Error("unable to open database file"), {
        code: "ERR_SQLITE_ERROR",
        errcode: 14,
        errstr: "unable to open database file",
      }),
      status: 409,
      message: { kind: "failed" },
      statfs: roomy,
      reason: "ERR_SQLITE_ERROR",
    },
    {
      name: "another code",
      error: new AppError("setup.start_again_incomplete", {}),
      status: 409,
      message: { kind: "failed" },
    },
    {
      name: "a plain error",
      error: new Error("boom"),
      status: 409,
      message: { kind: "failed" },
    },
  ];

  it.each(ROWS)("$name answers $status with $message.kind", async (row) => {
    const { app, render, log, onFinished } = mounted({
      choose: () => Promise.reject(row.error),
      ...(row.statfs === undefined ? {} : { statfs: row.statfs }),
    });
    const response = await post(app, { ...FORM, choice: "move" });
    expect(response.status).toBe(row.status);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.text()).toBe("<main>setup.start_again_files_found</main>");
    expect(render).toHaveBeenLastCalledWith({
      code: "setup.start_again_files_found",
      locale: "en-GB",
      secure: true,
      message: row.message,
      chosen: "move",
    });
    expect(response.headers.get("Retry-After")).toBe(
      row.message.kind === "throttled" ? "61" : null,
    );
    if (row.message.kind === "failed") {
      expect(log).toHaveBeenCalledWith("warn", "recovery.start_again_choice_failed", {
        errorCode: row.error instanceof AppError ? row.error.code : null,
        ...(row.reason === undefined ? {} : { reason: row.reason }),
      });
    } else {
      expect(log).not.toHaveBeenCalled();
    }
    expect(onFinished).not.toHaveBeenCalled();
  });

  it("a Move that failed after its record answers 409 with the move-unfinished page, logs the code and does not restart", async () => {
    const { app, render, log, onFinished } = mounted({
      choose: () =>
        Promise.reject(
          new AppError("setup.start_again_move_unfinished", {}, { reason: "set-aside failed" }),
        ),
    });
    const response = await post(app, { ...FORM, choice: "move" });
    expect(response.status).toBe(409);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.text()).toBe("<main>setup.start_again_move_unfinished</main>");
    expect(render).toHaveBeenLastCalledWith({
      code: "setup.start_again_move_unfinished",
      locale: "en-GB",
      secure: true,
    });
    expect(log).toHaveBeenCalledExactlyOnceWith("warn", "recovery.start_again_choice_failed", {
      errorCode: "setup.start_again_move_unfinished",
      reason: "set-aside failed",
    });
    expect(onFinished).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: "an errno and a path under the venue root",
      error: Object.assign(new Error("io"), { code: "EIO", path: "/box/venue/venue.db-wal" }),
      reason: "EIO venue/venue.db-wal",
    },
    {
      name: "an errno and a path under the state root",
      error: Object.assign(new Error("io"), { code: "EACCES", path: "/box/state/a/b.json" }),
      reason: "EACCES state/a/b.json",
    },
    {
      name: "a path under a root with no errno",
      error: Object.assign(new Error("io"), { path: "/box/venue/venue.db" }),
      reason: "unknown venue/venue.db",
    },
    {
      name: "an errno and a path outside both roots, which is left out",
      error: Object.assign(new Error("io"), { code: "EIO", path: "/box/statement/x" }),
      reason: "EIO",
    },
    {
      name: "a code's own reason",
      error: new AppError(
        "setup.start_again_incomplete",
        {},
        { reason: "set-aside failed: EIO state/x" },
      ),
      reason: "set-aside failed: EIO state/x",
    },
  ])("the failed-choice warning carries $name", async (row) => {
    const { app, log } = mounted({ choose: () => Promise.reject(row.error) });
    await post(app, { ...FORM, choice: "move" });
    expect(log).toHaveBeenCalledExactlyOnceWith("warn", "recovery.start_again_choice_failed", {
      errorCode: row.error instanceof AppError ? row.error.code : null,
      reason: row.reason,
    });
  });

  it("the full-disk reading is taken over both roots", async () => {
    const asked: string[] = [];
    const { app } = mounted({
      choose: () => Promise.reject(new AppError("setup.attempt_invalid", {})),
      statfs: (path) => {
        asked.push(path);
        return roomy();
      },
    });
    await post(app, FORM);
    expect(asked.sort()).toEqual([ROOTS.stateDir, ROOTS.venueDir].sort());
  });

  it("passes the roots, the form, the clock and the ring in use to choose, and answers in the request's language", async () => {
    const { app, choose, render } = mounted();
    const response = await post(app, FORM, { headers: { "Accept-Language": "es-ES,es;q=0.9" } });
    expect(response.status).toBe(200);
    expect(choose).toHaveBeenCalledWith({
      roots: ROOTS,
      password: FORM.password,
      choice: "keep",
      listed: FORM.listed,
      now: expect.any(Function),
      environmentKeys: ENVIRONMENT_KEYS,
    });
    const now = choose.mock.calls[0]![0].now;
    expect(now()).toBe(NOW);
    expect(render).toHaveBeenLastCalledWith({
      code: "setup.start_again_kept",
      locale: "es-ES",
      secure: true,
    });
    expect(response.headers.get("Vary")).toBe("Accept-Language");
  });

  it("Keep answers the kept page and does not restart", async () => {
    const { app, onFinished, render } = mounted();
    const response = await post(app, FORM, { env: tls({ outgoing: new EventEmitter() }) });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("<main>setup.start_again_kept</main>");
    expect(render).toHaveBeenLastCalledWith({
      code: "setup.start_again_kept",
      locale: "en-GB",
      secure: true,
    });
    expect(onFinished).not.toHaveBeenCalled();
  });

  it("Move answers moved, naming the set-aside folder", async () => {
    const { app, render } = mounted({
      choose: () =>
        Promise.resolve({
          choice: "move" as const,
          setAside: {
            state: "records/set-aside/s1/state",
            venue: "records/set-aside/s1/venue",
          },
        }),
    });
    expect((await post(app, { ...FORM, choice: "move" })).status).toBe(200);
    expect(render).toHaveBeenLastCalledWith({
      code: "setup.start_again_files_found",
      locale: "en-GB",
      secure: true,
      message: { kind: "moved", folder: "state/records/set-aside/s1" },
    });
  });

  it("Move restarts only after the answer is written", async () => {
    const outgoing = new EventEmitter();
    const { app, onFinished } = mounted({
      choose: () =>
        Promise.resolve({
          choice: "move" as const,
          setAside: {
            state: "records/set-aside/s1/state",
            venue: "records/set-aside/s1/venue",
          },
        }),
    });
    const response = await post(app, { ...FORM, choice: "move" }, { env: tls({ outgoing }) });
    expect(response.status).toBe(200);
    expect(onFinished).not.toHaveBeenCalled();
    outgoing.emit("finish");
    expect(onFinished).toHaveBeenCalledOnce();
    outgoing.emit("finish");
    expect(onFinished).toHaveBeenCalledOnce();
  });

  const MOVED = () =>
    Promise.resolve({
      choice: "move" as const,
      setAside: {
        state: "records/set-aside/s1/state",
        venue: "records/set-aside/s1/venue",
      },
    });

  it.each([
    ["the browser disconnects before the answer is written", ["close"]],
    ["the answer is written and the connection then closes", ["finish", "close"]],
  ])("Move restarts once when %s", async (_, events) => {
    const outgoing = new EventEmitter();
    const { app, onFinished } = mounted({ choose: MOVED });
    const response = await post(app, { ...FORM, choice: "move" }, { env: tls({ outgoing }) });
    expect(response.status).toBe(200);
    expect(onFinished).not.toHaveBeenCalled();
    for (const event of events) outgoing.emit(event);
    expect(onFinished).toHaveBeenCalledOnce();
    outgoing.emit("close");
    expect(onFinished).toHaveBeenCalledOnce();
  });

  it.each(["writableFinished", "destroyed", "closed"])(
    "Move restarts once when the response is already %s before the choice is answered",
    async (over) => {
      const outgoing = Object.assign(new EventEmitter(), { [over]: true });
      const { app, onFinished } = mounted({ choose: MOVED });
      const response = await post(app, { ...FORM, choice: "move" }, { env: tls({ outgoing }) });
      expect(response.status).toBe(200);
      expect(onFinished).toHaveBeenCalledOnce();
      outgoing.emit("finish");
      outgoing.emit("close");
      expect(onFinished).toHaveBeenCalledOnce();
    },
  );

  it.each([
    {
      name: "a Keep",
      choice: "keep",
      choose: () => Promise.resolve({ choice: "keep" as const }),
      status: 200,
      body: "<main>setup.start_again_kept</main>",
    },
    {
      name: "a finished Move",
      choice: "move",
      choose: () =>
        Promise.resolve({
          choice: "move" as const,
          setAside: {
            state: "records/set-aside/s1/state",
            venue: "records/set-aside/s1/venue",
          },
        }),
      status: 200,
      body: "<main>setup.start_again_files_found</main>",
    },
    {
      name: "a Move that did not finish",
      choice: "move",
      choose: () => Promise.reject(new AppError("setup.start_again_move_unfinished", {})),
      status: 409,
      body: "<main>setup.start_again_move_unfinished</main>",
    },
  ])("a throwing logger after $name still answers the choice", async (row) => {
    const app = new Hono();
    const log = vi.fn(() => {
      throw new Error("log down");
    });
    mountStartAgainChoice(
      app,
      {
        roots: ROOTS,
        survey: ROUTE_SURVEY,
        environmentKeys: {},
        onFinished: () => Promise.resolve(),
        choose: row.choose,
      },
      (view) => `<main>${view.code}</main>`,
      log,
    );
    const response = await post(app, { ...FORM, choice: row.choice });
    expect(response.status).toBe(row.status);
    expect(await response.text()).toBe(row.body);
    expect(log).toHaveBeenCalledOnce();
  });

  it("the log line names no person", async () => {
    const { app, log } = mounted({
      choose: () =>
        Promise.resolve({
          choice: "move" as const,
          setAside: {
            state: "records/set-aside/s1/state",
            venue: "records/set-aside/s1/venue",
          },
        }),
    });
    await post(app, { ...FORM, choice: "move" });
    expect(log).toHaveBeenCalledOnce();
    const [level, event, fields] = log.mock.calls[0]! as [string, string, Record<string, unknown>];
    expect([level, event]).toEqual(["info", "recovery.start_again_choice"]);
    expect(Object.keys(fields).sort()).toEqual(["attemptId", "choice", "units"]);
    expect(fields).toEqual({ choice: "move", attemptId: ROUTE_SURVEY.attemptId, units: 2 });
    expect(JSON.stringify(log.mock.calls)).not.toContain(FORM.password);
  });

  it("with the real choose and the shared fixture, Keep answers the kept title", async () => {
    const base = await mkdtemp(join(tmpdir(), "recovery-start-again-"));
    dirs.push(base);
    const attempt = await startAgainAttempt(base);
    await writeFile(join(attempt.roots.venueDir, "venue.db"), "found database");
    const found = await surveyStartAgainLeftovers(attempt.roots);
    if (found?.kind !== "choice") throw new Error(`expected choice, got ${JSON.stringify(found)}`);
    const app = new Hono();
    const log = vi.fn();
    mountStartAgainChoice(
      app,
      {
        roots: attempt.roots,
        survey: found,
        environmentKeys: {},
        onFinished: () => Promise.resolve(),
      },
      (view) => OPERATOR_WORDS[view.code]![view.locale].title,
      log,
    );
    const response = await post(app, {
      password: START_AGAIN_ADMIN_PASSWORD,
      choice: "keep",
      listed: found.digest,
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(OPERATOR_WORDS["setup.start_again_kept"]!["en-GB"].title);
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).not.toContain(START_AGAIN_ADMIN.displayName);
    expect(logged).not.toContain(START_AGAIN_ADMIN.email);
  });

  it("a POST with no body is refused 400 and choose is never called", async () => {
    const { app, choose, render } = mounted();
    const response = await app.request(
      "/recovery-api/start-again",
      { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" } },
      tls(),
    );
    expect(response.status).toBe(400);
    expect(render).toHaveBeenLastCalledWith(
      expect.objectContaining({ message: { kind: "failed" }, secure: true }),
    );
    expect(choose).not.toHaveBeenCalled();
  });

  it("a page that fails to draw after a recorded Move is not answered as unfinished, and still restarts once", async () => {
    const outgoing = new EventEmitter();
    const onFinished = vi.fn(() => Promise.resolve());
    const render = vi.fn((view: StartAgainView) => {
      if (view.message?.kind === "moved") throw new Error("render failed");
      return `<main>${view.message?.kind ?? view.code}</main>`;
    });
    const app = new Hono();
    mountStartAgainChoice(
      app,
      {
        roots: ROOTS,
        survey: ROUTE_SURVEY,
        environmentKeys: {},
        onFinished,
        choose: () =>
          Promise.resolve({
            choice: "move" as const,
            setAside: {
              state: "records/set-aside/s1/state",
              venue: "records/set-aside/s1/venue",
            },
          }),
        now: () => NOW,
      },
      render,
      vi.fn(),
    );
    const response = await post(app, { ...FORM, choice: "move" }, { env: tls({ outgoing }) });
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).not.toContain("notFinished");
    expect(body).toContain(
      escapeHtml(
        START_AGAIN_PAGE_WORDS["en-GB"].moved(
          movedFolder({ state: "records/set-aside/s1/state", venue: "records/set-aside/s1/venue" }),
        ),
      ),
    );
    expect(render).toHaveBeenCalledOnce();
    outgoing.emit("finish");
    expect(onFinished).toHaveBeenCalledOnce();
  });

  it.each(LANGS)(
    "a page that fails to draw after a recorded Keep or Move says the choice was recorded, in %s",
    async (locale) => {
      for (const [choice, choose, lines] of [
        [
          "keep",
          () => Promise.resolve({ choice: "keep" as const }),
          [
            `<h1>${escapeHtml(OPERATOR_WORDS["setup.start_again_kept"]![locale].title)}</h1>`,
            `<p>${escapeHtml(OPERATOR_WORDS["setup.start_again_kept"]![locale].action)}</p>`,
          ],
        ],
        [
          "move",
          MOVED,
          [
            `<h1>${escapeHtml(RECOVERY_PAGE_WORDS[locale].heading)}</h1>`,
            `<p>${escapeHtml(
              START_AGAIN_PAGE_WORDS[locale].moved(
                movedFolder({
                  state: "records/set-aside/s1/state",
                  venue: "records/set-aside/s1/venue",
                }),
              ),
            )}</p>`,
          ],
        ],
      ] as const) {
        const log = vi.fn(() => {
          throw new Error("log down");
        });
        const render = vi.fn(() => {
          throw new Error("render failed");
        });
        const onFinished = vi.fn(() => Promise.resolve());
        const app = new Hono();
        mountStartAgainChoice(
          app,
          {
            roots: ROOTS,
            survey: ROUTE_SURVEY,
            environmentKeys: {},
            onFinished,
            choose,
            now: () => NOW,
          },
          render,
          log,
        );
        const response = await post(
          app,
          { ...FORM, choice },
          { headers: { "Accept-Language": locale } },
        );
        expect(response.status, choice).toBe(200);
        const body = await response.text();
        expect(body, choice).toContain(`<html lang="${locale}">`);
        for (const line of lines) expect(body, choice).toContain(line);
        expect(body.includes('history.replaceState(null, "", "/")'), choice).toBe(
          choice === "move",
        );
        expect(log, choice).toHaveBeenCalledWith("warn", "recovery.start_again_draw_failed", {
          choice,
        });
        expect(onFinished, choice).toHaveBeenCalledTimes(choice === "move" ? 1 : 0);
      }
    },
  );

  it("a Move whose restart fails is logged, leaves nothing unhandled, and the route still answers", async () => {
    const log = vi.fn();
    const app = new Hono();
    mountStartAgainChoice(
      app,
      {
        roots: ROOTS,
        survey: ROUTE_SURVEY,
        environmentKeys: {},
        onFinished: () => Promise.reject(new Error("exit failed")),
        choose: MOVED,
        now: () => NOW,
      },
      (view) => `<main>${view.code}</main>`,
      log,
    );
    expect((await post(app, { ...FORM, choice: "move" })).status).toBe(200);
    await vi.waitFor(() =>
      expect(log).toHaveBeenCalledWith("error", "server.restart_failed", {
        errorCode: null,
        errno: null,
        reason: null,
      }),
    );
    expect((await post(app, { ...FORM, choice: "move" })).status).toBe(409);
  });

  it("Keep calls onKept once; a Move or a refusal does not", async () => {
    const onKept = vi.fn();
    const mount = (choose: NonNullable<StartAgainDeps["choose"]>) => {
      const app = new Hono();
      mountStartAgainChoice(
        app,
        {
          roots: ROOTS,
          survey: ROUTE_SURVEY,
          environmentKeys: {},
          onFinished: () => Promise.resolve(),
          choose,
        },
        () => "<main></main>",
        vi.fn(),
        onKept,
      );
      return app;
    };
    await post(
      mount(() =>
        Promise.resolve({
          choice: "move" as const,
          setAside: {
            state: "records/set-aside/s1/state",
            venue: "records/set-aside/s1/venue",
          },
        }),
      ),
      { ...FORM, choice: "move" },
    );
    await post(
      mount(() => Promise.reject(new AppError("setup.owner_required", {}))),
      FORM,
    );
    expect(onKept).not.toHaveBeenCalled();
    await post(
      mount(() => Promise.resolve({ choice: "keep" as const })),
      FORM,
    );
    expect(onKept).toHaveBeenCalledOnce();
  });
});
