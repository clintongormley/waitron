import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import { REMOVED_SPARE_WORDS } from "./i18n/removed-spare.js";
import { mountRemovedSparePage } from "./removed-spare-page.js";

vi.mock("@waitron/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@waitron/shared")>();
  return {
    ...actual,
    isSupportedLocale: (locale: Parameters<typeof actual.isSupportedLocale>[0]) =>
      locale === "ca-ES" || locale === "ca-ES-valencia" || actual.isSupportedLocale(locale),
  };
});

it("links the whole Servers instruction when the main box has an HTTPS address", async () => {
  const app = new Hono();
  mountRemovedSparePage(app, {
    removed: () => true,
    mainOrigin: "https://waitron.local/",
    stage: async () => false,
    restart: () => {},
    log: () => {},
  });
  const page = await app.request("/");
  expect(page.status).toBe(200);
  expect(page.headers.get("Cache-Control")).toBe("no-store");
  expect(page.headers.get("Vary")).toBe("Accept-Language");
  expect(await page.text()).toContain(
    '<p><a href="https://waitron.local/servers" target="_blank" rel="noopener noreferrer">Open the Servers page on the main box.</a></p>',
  );
});

it("offers the box's secure address and keeps the selected language on a connection refusal", async () => {
  const app = new Hono();
  mountRemovedSparePage(app, {
    removed: () => true,
    ownOrigin: "https://spare.waitron.local:8443",
    stage: async () => false,
    restart: () => {},
    log: () => {},
  });
  const page = await app.request("http://spare.waitron.local/join-ended/start-again?lang=en-GB", {
    headers: { "Accept-Language": "es-ES" },
  });
  expect(page.status).toBe(403);
  const body = await page.text();
  expect(body).toContain(
    '<a href="https://spare.waitron.local:8443/?lang=en-GB">Open this box&#39;s secure address.</a>',
  );
});

it.each([
  ["es-ES", "en-GB", "es", "Parar", "Empezar de nuevo", "Este servidor se está reiniciando."],
  ["ca-ES", "es-ES", "ca-ES", "Atura", "Torna a començar", "Aquest servidor s’està reiniciant."],
  [
    "ca-ES-valencia",
    "es-ES",
    "ca-ES-valencia",
    "Para",
    "Torna a començar",
    "Este servidor s’està reiniciant.",
  ],
] as const)(
  "keeps the %s language chosen in setup through the notice, confirmation and restart",
  async (locale, browser, lang, stop, startAgain, restarting) => {
    const app = new Hono();
    const stage = vi.fn(async () => true);
    mountRemovedSparePage(app, { removed: () => true, stage, restart: () => {}, log: () => {} });
    const origin = "https://spare.waitron.local";
    const action = `/join-ended/start-again?lang=${locale}`;
    const url = `${origin}${action}`;
    const socket = new TLSSocket(new Socket());
    const env = { incoming: { socket } };
    const headers = { "Accept-Language": browser, Origin: origin };
    try {
      const notice = await app.request(`${origin}/?lang=${locale}`, { headers }, env);
      expect(notice.status).toBe(200);
      const noticeHtml = await notice.text();
      expect(noticeHtml).toContain(`<html lang="${lang}">`);
      expect(noticeHtml).toContain(`<a href="${action}">${startAgain}</a>`);
      const confirm = await app.request(url, { headers }, env);
      expect(confirm.status).toBe(200);
      const body = await confirm.text();
      expect(body).toContain(`<html lang="${lang}">`);
      expect(body).toContain(`action="${action}"`);
      expect(body).toContain(`name="lang" value="${locale}"`);
      expect(body).toContain(REMOVED_SPARE_WORDS[locale].confirm);
      expect(body).toContain(`formaction="/" formmethod="get">${stop}</button>`);
      expect(body).toContain(`value="reset">${startAgain}</button>`);
      expect(body).toMatch(
        /<button[^>]+formmethod="get"[^>]*>[^<]+<\/button>\s*<button[^>]+value="reset"/,
      );
      expect(stage).not.toHaveBeenCalled();
      const answer = await app.request(
        url,
        { method: "POST", headers, body: new URLSearchParams({ choice: "reset" }) },
        env,
      );
      expect(answer.status).toBe(200);
      const answerHtml = await answer.text();
      expect(answerHtml).toContain(`<html lang="${lang}">`);
      expect(answerHtml).toContain(restarting);
      expect(stage).toHaveBeenCalledOnce();
    } finally {
      socket.destroy();
    }
  },
);

it.each([
  [
    "the box holds files",
    async () => false,
    409,
    "Nothing changed. Start again here is only for a removed box before its first copy arrives.",
  ],
  [
    "the request cannot be saved",
    async () => {
      throw new Error("request could not be saved");
    },
    503,
    "This box could not start again. Nothing changed.",
  ],
])("shows a way to stop when %s", async (_condition, stage, status, message) => {
  const app = new Hono();
  const restart = vi.fn();
  mountRemovedSparePage(app, { removed: () => true, stage, restart, log: () => {} });
  const origin = "https://spare.waitron.local";
  const socket = new TLSSocket(new Socket());
  try {
    const page = await app.request(
      `${origin}/join-ended/start-again`,
      {
        method: "POST",
        headers: { Origin: origin },
        body: new URLSearchParams({ choice: "reset" }),
      },
      { incoming: { socket } },
    );
    expect(page.status).toBe(status);
    const body = await page.text();
    expect(body).toContain(message);
    expect(body).toContain('<a href="/?lang=en-GB">Stop</a>');
    const tryAgain = '<a href="/join-ended/start-again?lang=en-GB">Start again</a>';
    if (status === 503) expect(body).toContain(tryAgain);
    else expect(body).not.toContain(tryAgain);
    expect(restart).not.toHaveBeenCalled();
  } finally {
    socket.destroy();
  }
});
