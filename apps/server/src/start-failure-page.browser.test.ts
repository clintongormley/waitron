import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { chromium, type BrowserContextOptions, type Locator } from "playwright";
import { expect, it, onTestFinished, vi } from "vitest";
import { AppError } from "@waitron/shared";
import { BOX_LANGUAGES } from "./guide-pages.js";
import { RECOVERY_PAGE_WORDS } from "./i18n/recovery-page.js";
import { START_AGAIN_PAGE_WORDS } from "./i18n/start-again-page.js";
import { START_FAILURE_CAUSE_WORDS, START_FAILURE_FRAME_WORDS } from "./i18n/start-failure-page.js";
import { FRESH, refusedAtStart } from "./recovery-state.js";
import { recoveryApp, type RecoveryDeps } from "./recovery-surface.js";
import { REPORT_ASK_MS } from "./start-failure-page.js";
import { NO_SECRETS } from "./testing/no-secrets.js";

const roots = { stateDir: "/nonexistent/state", venueDir: "/nonexistent/venue" };
const onFinished = async () => {};
const nameOf = (locale: string) => BOX_LANGUAGES.find(({ code }) => code === locale)!.label;
const unit = { root: "venue" as const, path: "venue.db", why: "not-created" as const };
const entry = { path: "venue.db", type: "file" as const, ino: "1", size: "10", mtimeNs: "1" };
const survey = {
  ...{ kind: "choice" as const, attemptId: "a", frozenDigest: "f", markerSha256: "m" },
  ...{ digest: "d".repeat(64), units: [{ ...unit, pieces: ["venue.db"], entries: [entry] }] },
};

const styleOf = (part: Locator, property: string) =>
  part.evaluate((el, name) => getComputedStyle(el).getPropertyValue(name), property);

async function open(path = "/", deps: Partial<RecoveryDeps> = {}, more?: BrowserContextOptions) {
  const app = recoveryApp({
    state: { ...FRESH, level: "recovery", failures: 3 },
    logDir: "/nonexistent",
    knownSecrets: NO_SECRETS,
    onRetry: onFinished,
    ...deps,
  });
  const browser = await chromium.launch();
  onTestFinished(() => browser.close());
  const page = await browser.newPage({ locale: "en-GB", ...more });
  page.setDefaultTimeout(3000);
  await page.route("https://box.example/**", async (route) => {
    const request = route.request();
    const socket = new TLSSocket(new Socket());
    const init = { method: request.method(), headers: request.headers(), body: request.postData() };
    const answer = await app.request(request.url(), init, { incoming: { socket } });
    socket.destroy();
    const answered = Object.fromEntries(answer.headers);
    await route.fulfill({ status: answer.status, headers: answered, body: await answer.text() });
  });
  await page.goto(`https://box.example${path}`);
  const language = () => page.locator(".box-languages summary");
  const theme = () => page.locator(".theme-menu summary");
  const root = page.locator("html");
  return { page, language, theme, root };
}

/** The card, the chosen row, the row under the pointer and the tick. */
const COLOURS = {
  light: ["rgb(255, 255, 255)", "rgb(210, 239, 251)", "rgb(237, 245, 248)", "rgb(0, 115, 146)"],
  dark: ["rgb(34, 38, 46)", "rgb(30, 61, 70)", "rgb(36, 49, 58)", "rgb(113, 207, 235)"],
};

it.each([
  [390, "light", "EN"],
  [390, "dark", "EN"],
  [1280, "light", nameOf("en-GB")],
  [1280, "dark", nameOf("en-GB")],
] as const)("fits a window %i wide in %s, menus open or closed", async (width, scheme, shown) => {
  const shape = { viewport: { width, height: 844 }, colorScheme: scheme };
  const { page, language, theme, root } = await open("/", {}, shape);
  const fits = async () => {
    expect(await root.evaluate((el) => el.scrollWidth)).toBe(width);
    const outside = page
      .locator("header :is(a, summary, button):visible")
      .evaluateAll((all) =>
        all
          .map((el) => el.getBoundingClientRect())
          .filter(({ left, right }) => left < 0 || right > innerWidth),
      );
    expect(await outside).toEqual([]);
  };
  await fits();
  expect(await language().innerText()).toBe(shown);
  const [card, lifted, field, tick] = COLOURS[scheme];
  expect(await styleOf(page.locator("main"), "background-color")).toBe(card);
  await language().click();
  const offered = ["ca-ES", "ca-ES-valencia", "en-GB", "es-ES", "gl-ES"].map(nameOf);
  const rows = page.locator(".box-languages details > div > *");
  expect(await rows.allInnerTexts()).toEqual(offered);
  await fits();
  const lines = await rows.evaluateAll((all) =>
    all.map((el) => getComputedStyle(el).borderTopWidth),
  );
  expect(lines).toEqual(["0px", "1px", "1px", "1px", "1px"]);
  const chosen = rows.nth(2);
  expect(await styleOf(chosen, "background-color")).toBe(lifted);
  expect(await chosen.evaluate((el) => getComputedStyle(el, "::before").backgroundColor)).toBe(
    tick,
  );
  expect(await styleOf(rows.locator(".."), "box-shadow")).toContain("24px");
  await rows.first().hover();
  expect(await styleOf(rows.first(), "background-color")).toBe(field);
  await theme().click();
  expect(await page.getByRole("link", { name: nameOf("gl-ES") }).isVisible()).toBe(false);
  await fits();
  await page.keyboard.press("Escape");
  expect(await page.getByRole("button", { name: "Dark" }).isVisible()).toBe(false);
  const about = page.getByRole("link", { name: "About Waitron" });
  expect(await about.getAttribute("href")).toBe("/legal/declaration");
});

it("keeps the open address when a language is chosen, and through the report", async () => {
  const failed = { failedStart: { roots, baseEnv: {}, onFinished } };
  const { page, language } = await open("/?go-back&other=x", failed);
  await language().click();
  await page.getByRole("link", { name: nameOf("es-ES") }).click();
  const asked = () => [...new URL(page.url()).searchParams.keys()].sort();
  expect(asked()).toEqual(["box-language", "go-back"]);
  await page.getByRole("link", { name: START_FAILURE_FRAME_WORDS["es-ES"].report }).click();
  await language().click();
  await page.getByRole("link", { name: nameOf("ca-ES-valencia") }).click();
  expect(await language().getAttribute("aria-label")).toBe(`VA ${nameOf("ca-ES-valencia")}`);
  expect(asked()).toEqual(["box-language", "go-back", "report"]);
  await page.getByRole("link", { name: START_FAILURE_FRAME_WORDS["ca-ES-valencia"].back }).click();
  expect(asked()).toEqual(["box-language", "go-back"]);
});

it("saves the report from its own page, in the language of the page it was opened from", async () => {
  const words = START_FAILURE_FRAME_WORDS["es-ES"];
  const phone = { viewport: { width: 390, height: 844 } };
  const { page, root } = await open("/?box-language=es-ES", {}, phone);
  await page.getByRole("link", { name: words.report }).click();
  expect(await page.getByRole("heading", { level: 1 }).innerText()).toBe(words.report);
  expect(await root.getAttribute("lang")).toBe("es-ES");
  expect(await page.locator("form").count()).toBe(0);
  expect(await root.evaluate((el) => el.scrollWidth)).toBe(390);
  const saved = page.waitForEvent("download");
  await page.getByRole("link", { name: words.download }).click();
  expect((await saved).suggestedFilename()).toBe("waitron-report.txt");
  await page.getByRole("link", { name: words.back }).click();
  expect(await page.title()).toBe(RECOVERY_PAGE_WORDS["es-ES"].heading);
  expect(await root.getAttribute("lang")).toBe("es-ES");
});

it.each([
  [null, ""],
  ["storage.disk_full", START_FAILURE_CAUSE_WORDS["es-ES"].unusable],
])("adds the report's line by itself once Waitron has it (%s)", async (lastErrorCode, before) => {
  let accepted = false;
  const acceptedFor = vi.fn(async (code: string | null) => accepted && code === lastErrorCode);
  const state = { ...FRESH, level: "recovery" as const, failures: 3, lastErrorCode };
  const { page } = await open("/?box-language=es-ES", { state, reports: { acceptedFor } });
  await page.evaluate(() => (document.title = "not reloaded"));
  const line = page.getByRole("status");
  const bottom = () => page.locator("main").evaluate((el) => el.getBoundingClientRect().bottom);
  const asked = (times: number) =>
    vi.waitFor(() => expect(acceptedFor.mock.calls.length).toBeGreaterThan(times), 10_000);
  const empty = await bottom();
  await asked(1);
  expect(await line.textContent()).toBe(before);
  if (!before) {
    await line.evaluate((el) => el.remove());
    expect(await bottom()).toBe(empty);
    await page.reload();
    await page.evaluate(() => (document.title = "not reloaded"));
  }
  accepted = true;
  const sent = RECOVERY_PAGE_WORDS["es-ES"].reportSent;
  await vi.waitFor(
    async () => expect(await line.textContent()).toBe(`${before} ${sent}`.trim()),
    10_000,
  );
  expect(await page.title()).toBe("not reloaded");
  const calls = acceptedFor.mock.calls.length;
  await page.waitForTimeout(REPORT_ASK_MS * 1.5);
  expect(acceptedFor.mock.calls.length).toBe(calls);
});

it("stands the lines and Try again as far apart as drawn", async () => {
  const state = { ...FRESH, lastErrorCode: "provisioning.database_holder_stalled" };
  const { page } = await open("/", { state, reports: { acceptedFor: async () => true } });
  const parts = page.locator("h1, .line, main button:not(header *)");
  const gaps = await parts.evaluateAll((all) =>
    all
      .map((el) => el.getBoundingClientRect())
      .flatMap(({ top }, at, boxes) => (at ? [Math.round(top - boxes[at - 1]!.bottom)] : [])),
  );
  expect(gaps).toEqual([15, 12, 16]);
});

it("asks for no report's line where nothing sends reports", async () => {
  const { page } = await open();
  const asked = vi.fn();
  page.on("request", asked);
  await page.waitForTimeout(REPORT_ASK_MS * 1.5);
  expect([await page.getByRole("status").count(), asked.mock.calls]).toEqual([0, []]);
});

it("keeps Dark after a reload, until Follow device", async () => {
  const { page, theme, root } = await open();
  const choose = async (name: string) => {
    await theme().click();
    await page.getByRole("button", { name }).click();
    expect(await page.getByRole("button", { name }).isVisible()).toBe(false);
  };
  const scheme = () => styleOf(root, "color-scheme");
  const saved = () => page.evaluate(() => localStorage.getItem("waitron-theme"));
  const icon = (part: Locator) => styleOf(part.locator(".icon"), "mask-image");
  const icons = new Set<string>();
  const shown = async (name: string) => {
    expect(await theme().getAttribute("aria-label")).toBe(`Theme: ${name}`);
    const pressed = page.locator(".theme-menu [aria-pressed=true]");
    expect(await pressed.textContent()).toBe(name);
    expect(await icon(theme())).toBe(await icon(pressed));
    icons.add(await icon(theme()));
  };
  await shown("Follow device");
  await choose("Dark");
  expect(await scheme()).toBe("dark");
  await page.reload();
  expect([await scheme(), await saved()]).toEqual(["dark", "dark"]);
  await shown("Dark");
  await choose("Light");
  await shown("Light");
  expect(icons.size).toBe(3);
  await choose("Follow device");
  expect([await scheme(), await saved()]).toEqual(["light dark", null]);
});

it("keeps the chosen language without scripts, and offers no menu that needs them", async () => {
  const choose = vi.fn().mockRejectedValue(new AppError("setup.owner_required", {}));
  const filesFound = {
    state: refusedAtStart(FRESH, "setup.start_again_files_found", new Date()),
    refusedAtStart: true as const,
    startAgain: { roots, survey, environmentKeys: {}, onFinished, choose },
  };
  const { page, language, theme, root } = await open("/", filesFound, { javaScriptEnabled: false });
  const words = START_AGAIN_PAGE_WORDS["gl-ES"];
  await language().click();
  await page.getByRole("link", { name: nameOf("gl-ES") }).click();
  for (const sent of [0, 1, 2]) {
    expect([await root.getAttribute("lang"), choose.mock.calls.length]).toEqual(["gl-ES", sent]);
    expect([await language().isVisible(), await theme().isVisible()]).toEqual([sent === 0, false]);
    await page.getByRole("radio", { name: words.moveTitle }).check();
    await page.getByLabel(words.password).fill("pw");
    await page.getByRole("button", { name: words.continue }).click();
  }
});
