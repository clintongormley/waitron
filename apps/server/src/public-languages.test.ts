import { mkdtemp, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, afterAll, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { mountConnectionBootstrap } from "./connection-bootstrap.js";
import { CONNECTION_TEXT } from "./i18n/connection-bootstrap-page.js";
import { mountDeclarationPages } from "./declaration-pages.js";
import { FREE_SPACE } from "./i18n/recovery-page.js";
import { DECLARATION_PAGE_WORDS } from "./i18n/declaration-page.js";
import { mountCloudSignInCallback } from "./cloud-sign-in-callback.js";
import { cloudSignInCallbackCopy } from "./i18n/cloud-sign-in-callback.js";
let empty: string;
beforeAll(async () => {
  empty = await mkdtemp(join(tmpdir(), "public-languages-"));
});
afterAll(() => rmdir(empty));
const previewLocales = ["ca-ES", "ca-ES-valencia"] as const;

vi.mock("@waitron/shared", async (original) => {
  const shared = await original<typeof import("@waitron/shared")>();
  const extra = ["ca-ES", "ca-ES-valencia"];
  return {
    ...shared,
    SUPPORTED_LOCALE_CODES: [...shared.SUPPORTED_LOCALE_CODES, ...extra],
    SUPPORTED_LOCALES: [...shared.SUPPORTED_LOCALES, ...extra.map((code) => ({ code }))],
  };
});

it.each(previewLocales)(
  "prefers the %s connection link and localizes low storage",
  async (locale) => {
    const app = new Hono();
    mountConnectionBootstrap(app, {
      stateDir: empty,
      hostnames: ["waitron.local"],
      listIpv4: () => [],
      now: () => new Date(),
      origins: ["http://waitron.local:8080"],
      reachUrls: ["https://waitron.local"],
      onRepaired: async () => {},
      log: vi.fn(),
      freeSpace: async () => 400_000,
    });
    const html = await (
      await app.request("http://waitron.local:8080/?lang=" + locale, {
        headers: { "Accept-Language": "es" },
      })
    ).text();
    expect(html).toContain(`<html lang="${locale}">`);
    expect(html).toContain(`href="?lang=${locale}" lang="${locale}" aria-current="page"`);
    expect(html).toContain(CONNECTION_TEXT[locale].spaceRetry);
    expect(html).toContain(FREE_SPACE[locale]("400 kB")[0]);
  },
);

it.each(previewLocales)(
  "keeps %s on both Cloud returns and missing declarations",
  async (locale) => {
    const headers = { "Accept-Language": locale };
    for (const setup of [true, false]) {
      const app = new Hono();
      mountCloudSignInCallback(app, () => true, setup);
      const html = await (await app.request("/cloud/pairing/callback", { headers })).text();
      expect(html).toContain(`<html lang="${locale}">`);
      expect(html).toContain(cloudSignInCallbackCopy[locale][setup ? "setup" : "installed"]);
    }
    const legal = new Hono();
    mountDeclarationPages(legal, { root: join(empty, "absent"), build: "preview" }, vi.fn());
    const response = await legal.request("/legal/declaration", { headers });
    expect(await response.text()).toContain(DECLARATION_PAGE_WORDS[locale].noneTitle);
  },
);
