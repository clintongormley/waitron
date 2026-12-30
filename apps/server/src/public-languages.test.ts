import { START_CLOCK_WAITING_WORDS } from "./i18n/start-clock-waiting.js";
import { WAITING_PAGE_WORDS } from "./i18n/waiting-page.js";
import { waitingPageRoute } from "./waiting-page.js";
import { escapeHtml } from "./html-page.js";
import { renderRestrictedPage } from "./restricted-page.js";
import { resolveLoginLocale } from "./login-locale.js";
import {
  RESTRICTED_PAGE_WORDS,
  RESTRICTED_RETURN_WORDS,
  RESTRICTED_RESET_WORDS,
  RESTRICTED_DOWNLOAD_WORDS,
} from "./i18n/restricted-page.js";
import { mountRemovedSparePage } from "./removed-spare-page.js";
import { spareReadGate } from "./spare-read-gate.js";
import { REMOVED_SPARE_WORDS } from "./i18n/removed-spare.js";
import { SPARE_WORDS } from "./i18n/spare.js";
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
  const extra = ["eu-ES"];
  return {
    ...shared,
    SUPPORTED_LOCALE_CODES: [...shared.SUPPORTED_LOCALE_CODES, ...extra],
    SUPPORTED_LOCALES: [
      ...shared.SUPPORTED_LOCALES,
      ...extra.map((code) => ({ code, label: code })),
    ],
  };
});

it.each([...previewLocales, "en", "gl-ES", "gl", "eu-ES"] as const)(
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
    const useBrowser = locale === "en" || locale === "gl" || locale === "eu-ES";
    const response = await app.request(
      "http://waitron.local:8080/" + (useBrowser ? "" : "?lang=" + locale),
      {
        headers: { "Accept-Language": useBrowser ? locale : locale === "gl-ES" ? "en" : "es" },
      },
    );
    expect(response.status).toBe(200);
    const html = await response.text();
    if (locale === "en") {
      expect(html).toContain('<html lang="en">');
      expect(html).toContain('href="?lang=gl-ES" lang="gl-ES">Galego</a>');
      expect(html).toContain(CONNECTION_TEXT.en.title);
      return;
    }
    const tag = locale === "gl" ? "gl-ES" : locale;
    expect(html).toContain(`<html lang="${tag}">`);
    expect(html).toContain(`href="?lang=${tag}" lang="${tag}" aria-current="page"`);
    expect(html).toContain(CONNECTION_TEXT[tag].spaceRetry);
    expect(html).toContain(FREE_SPACE[tag]("400 kB")[0]);
  },
);

it.each([...previewLocales, "gl-ES", "eu-ES"] as const)(
  "renders both Cloud returns for %s",
  async (locale) => {
    const headers = { "Accept-Language": locale };
    for (const setup of [true, false]) {
      const app = new Hono();
      mountCloudSignInCallback(app, () => true, setup);
      const response = await app.request("/cloud/pairing/callback", { headers });
      expect(response.status).toBe(200);
      const html = await response.text();
      expect(html).toContain(`<html lang="${locale}">`);
      expect(html).toContain(cloudSignInCallbackCopy[locale][setup ? "setup" : "installed"]);
    }
  },
);
it.each([...previewLocales, "gl-ES", "eu-ES"] as const)(
  "renders a missing declaration for %s",
  async (locale) => {
    const headers = { "Accept-Language": locale };
    const legal = new Hono();
    mountDeclarationPages(legal, { root: join(empty, "absent"), build: "preview" }, vi.fn());
    const response = await legal.request("/legal/declaration", { headers });
    const html = await response.text();
    expect(html).toContain('<html lang="' + locale + '">');
    expect(html).toContain(DECLARATION_PAGE_WORDS[locale].noneTitle);
  },
);

it.each(["gl-ES", "eu-ES"] as const)("shows the spare pages for %s", async (locale) => {
  const headers = { "Accept-Language": locale };
  expect(REMOVED_SPARE_WORDS).toHaveProperty(locale);
  const removed = new Hono();
  mountRemovedSparePage(removed, {
    removed: () => true,
    stage: async () => false,
    restart: vi.fn(),
    log: vi.fn(),
  });
  const spare = new Hono();
  spare.use(spareReadGate({ main: () => undefined, mainUrl: async () => null, log: vi.fn() }));
  const notice = await removed.request("/", { headers });
  const current = await spare.request("/app/", { headers });
  expect([notice.status, current.status]).toEqual([200, 200]);
  expect(await notice.text()).toContain(REMOVED_SPARE_WORDS[locale].title);
  expect(await current.text()).toContain(SPARE_WORDS[locale].title);
});

it.each([...previewLocales, "gl-ES", "eu-ES"] as const)(
  "renders a restricted box's return, download and reset in %s",
  (language) => {
    const locale = resolveLoginLocale(language, "en-GB");
    expect(locale).toBe(language);
    expect(RESTRICTED_PAGE_WORDS).toHaveProperty(language);
    const view = { planned: false, returnState: "hours-refused" } as const;
    const page = renderRestrictedPage(view, locale, true);
    expect(page).toContain(RESTRICTED_PAGE_WORDS[locale].title);
    expect(page).toContain(escapeHtml(RESTRICTED_RETURN_WORDS[locale]["hours-refused"]));
    expect(page).toContain(RESTRICTED_DOWNLOAD_WORDS[locale].action);
    expect(renderRestrictedPage({ ...view, reset: "ordered" }, locale, true)).toContain(
      RESTRICTED_RESET_WORDS[locale].ordered,
    );
  },
);

it.each(["gl-ES", "eu-ES"] as const)("renders the waiting page for %s", async (locale) => {
  const app = new Hono();
  waitingPageRoute(async () => ["North"], vi.fn())(app);
  const response = await app.request("/", { headers: { "Accept-Language": locale } });
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain(`<html lang="${locale}">`);
  const { title, body } = WAITING_PAGE_WORDS[locale];
  expect(html).toContain(`<h1>${escapeHtml(title)}</h1>`);
  const peer = '<span class="box-name">(<strong>North</strong>)</span>';
  expect(html).toContain(`<p>${escapeHtml(body).replace("({a})", peer)}</p>`);
});

it("keeps the key date and outage duration in Basque preview messages", () => {
  expect(START_CLOCK_WAITING_WORDS["eu-ES"].wrongKey).toContain("{keyName}");
  expect(SPARE_WORDS["eu-ES"].mainSilent).toContain("{duration}");
});
