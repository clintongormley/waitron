import { Hono } from "hono";
import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { hashPassword } from "@waitron/identity";
import { formLine } from "./guide-pages.js";
import { escapeHtml } from "./html-page.js";
import { START_AGAIN_PAGE_WORDS } from "./i18n/start-again-page.js";
import { WAITING_PAGE_WORDS } from "./i18n/waiting-page.js";
import { mountAdministratorChoice, renderEnvironmentSection } from "./recovery-administrator.js";
import { ENVIRONMENT_RECOVERY_WORDS } from "./i18n/recovery-actions.js";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
const password = "administrator password";
const hashes = [hashPassword(password)];
async function fixture(stateDir?: string, throttleId = "b8b5b312-3ab7-40a0-bd98-a918b4c31fe7") {
  stateDir ??= await mkdtemp(join(tmpdir(), "recovery-admin-"));
  if (!roots.includes(stateDir)) roots.push(stateDir);
  const app = new Hono();
  let changes = 0;
  mountAdministratorChoice(
    app,
    {
      path: "/choose",
      stateDir,
      throttleId,
      onFinished: async () => {},
      choose: async (authorize) => {
        await authorize(hashes);
        changes++;
        return "finished";
      },
    },
    async (view) => JSON.stringify(view),
  );
  const post = async (body: string, secure = true, origin = "https://box.test") => {
    const socket = secure ? new TLSSocket(new Socket()) : new Socket();
    try {
      return await app.request(
        "https://box.test/choose",
        {
          method: "POST",
          body,
          headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: origin },
        },
        { incoming: { socket } },
      );
    } finally {
      socket.destroy();
    }
  };
  return { stateDir, post, changes: () => changes };
}
it.each([
  ["choice=move&password=anything", false, "https://box.test", 403, "insecure"],
  ["choice=move&password=anything", true, "https://other.test", 403, "otherPage"],
  ["choice=move", true, "https://box.test", 400, "passwordMissing"],
  ["choice=move&password=x&password=y", true, "https://box.test", 400, "choiceMissing"],
  ["choice=other&password=x", true, "https://box.test", 400, "choiceMissing"],
] as const)(
  "refuses before checking a password: %s",
  async (body, secure, origin, status, kind) => {
    const f = await fixture();
    const answer = await f.post(body, secure, origin);
    expect(answer.status).toBe(status);
    expect(await answer.json()).toMatchObject({ message: { kind } });
    expect(f.changes()).toBe(0);
    await expect(
      stat(join(f.stateDir, "flows/setup/start-again-guesses.json")),
    ).rejects.toMatchObject({ code: "ENOENT" });
  },
);
it("Stop leaves the action and password counters untouched", async () => {
  const f = await fixture();
  expect(await (await f.post("choice=keep")).json()).toMatchObject({ stopped: true });
  expect(f.changes()).toBe(0);
  await expect(
    stat(join(f.stateDir, "flows/setup/start-again-guesses.json")),
  ).rejects.toMatchObject({ code: "ENOENT" });
});
it("verifies saved hashes and refuses another action after completion", async () => {
  const f = await fixture();
  expect((await f.post("choice=move&password=wrong")).status).toBe(403);
  expect(f.changes()).toBe(0);
  const body = new URLSearchParams({ choice: "move", password }).toString();
  expect((await f.post(body)).status).toBe(200);
  expect(f.changes()).toBe(1);
  expect((await f.post(body)).status).toBe(409);
  expect(f.changes()).toBe(1);
});
it("keeps failed-password throttling across recovery restarts", async () => {
  let f = await fixture();
  for (let index = 0; index < 6; index++)
    expect((await f.post("choice=move&password=wrong")).status).toBe(403);
  f = await fixture(f.stateDir);
  const answer = await f.post(new URLSearchParams({ choice: "move", password }).toString());
  expect(answer.status).toBe(429);
  expect(Number(answer.headers.get("Retry-After"))).toBeGreaterThan(0);
  expect(f.changes()).toBe(0);
});

it("alternating recovery password forms cannot reset the shared wait", async () => {
  const first = await fixture();
  const second = await fixture(first.stateDir, "2272eac2-2e3b-4472-a7a9-f01f0ba802ed");
  for (let index = 0; index < 6; index++)
    expect(
      (await (index % 2 === 0 ? first : second).post("choice=move&password=wrong")).status,
    ).toBe(403);
  const body = new URLSearchParams({ choice: "move", password }).toString();
  for (const form of [first, second]) {
    const answer = await form.post(body);
    expect(answer.status).toBe(429);
    expect(Number(answer.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(form.changes()).toBe(0);
  }
});

it("shows only the lockout and retains Stop on a short administrator form", () => {
  const section = renderEnvironmentSection({
    locale: "en-GB",
    secure: true,
    message: { kind: "throttled", minutes: 2 },
  });
  expect(section).toContain(
    formLine(
      "Too many wrong passwords. Recovery actions that need the administrator password are blocked for 2 minutes. Nothing was changed.",
    ),
  );
  expect(section).not.toContain("these files included");
  expect(section).toContain('value="keep" formnovalidate');
});

it.each(["en-GB", "es-ES"] as const)(
  "shows the shared HTTP refusal in %s without drawing an administrator form",
  (locale) => {
    const section = renderEnvironmentSection({ locale, secure: false });
    expect(section).toContain(`<p>${escapeHtml(START_AGAIN_PAGE_WORDS[locale].insecureForm)}</p>`);
    expect(section).not.toContain("<form");
    expect(section).not.toContain('type="password"');
  },
);

it.each(["en-GB", "es-ES"] as const)(
  "draws a choice refused over HTTP as the red line in place of the plain sentence in %s",
  (locale) => {
    const shared = START_AGAIN_PAGE_WORDS[locale];
    const section = renderEnvironmentSection({
      locale,
      secure: false,
      message: { kind: "insecure" },
    });
    expect(section).toContain(formLine(shared.insecure));
    expect(section).not.toContain(escapeHtml(shared.insecureForm));
  },
);

it("uses the box form's required marker on the administrator password label", () => {
  const section = renderEnvironmentSection({ locale: "en-GB", secure: true });
  expect(section).toMatch(/<label for="[^"]+">[^<]+ <span class="required">\*<\/span><\/label>/);
});

it("places the shared missing-password wording below the marked field", () => {
  const section = renderEnvironmentSection({
    locale: "en-GB",
    secure: true,
    message: { kind: "passwordMissing" },
  });
  expect(section).toContain('aria-describedby="environment-password-error"');
  expect(section).toContain('<p id="environment-password-error">Password is missing.</p>');
});

it.each(["en-GB", "es-ES"] as const)(
  "marks a missing or wrong password beside the field alone, and draws a failed request above the buttons, in %s",
  (locale) => {
    const shared = START_AGAIN_PAGE_WORDS[locale];
    const draw = (kind: "passwordMissing" | "wrongPassword" | "notFinished") =>
      renderEnvironmentSection({ locale, secure: true, message: { kind } });
    for (const [kind, sentence] of [
      ["passwordMissing", WAITING_PAGE_WORDS[locale].carryOn.passwordMissing],
      ["wrongPassword", ENVIRONMENT_RECOVERY_WORDS[locale].wrong],
    ] as const) {
      const html = draw(kind);
      expect(html).toContain(`<p id="environment-password-error">${escapeHtml(sentence)}</p>`);
      expect(html).toMatch(
        /<input type="password"[^>]* aria-invalid="true" aria-describedby="environment-password-error">/,
      );
      expect(html).not.toContain('role="alert"');
    }
    const failed = draw("notFinished");
    expect(failed).toContain(
      `${formLine(shared.notFinished)}\n<p class="recovery-actions"><button`,
    );
    expect(failed).not.toContain("aria-invalid");
  },
);
