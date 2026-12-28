import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { chromium, type BrowserContextOptions, type Page } from "playwright";
import { expect, it, onTestFinished, vi, type Mock } from "vitest";
import { AppError } from "@waitron/shared";
import { BOX_LANGUAGES } from "./guide-pages.js";
import { RECOVERY_PAGE_WORDS } from "./i18n/recovery-page.js";
import { START_AGAIN_PAGE_WORDS } from "./i18n/start-again-page.js";
import { START_FAILURE_FRAME_WORDS } from "./i18n/start-failure-page.js";
import { FRESH, refusedAtStart } from "./recovery-state.js";
import { recoveryApp, type RecoveryDeps } from "./recovery-surface.js";
import { NO_SECRETS } from "./testing/no-secrets.js";

const roots = { stateDir: "/nonexistent/state", venueDir: "/nonexistent/venue" };
const onFinished = async () => {};
const failedStart = { roots, baseEnv: {}, onFinished };
const nameOf = (locale: string) => BOX_LANGUAGES.find(({ code }) => code === locale)!.label;
const MOVED = { state: "records/set-aside/s1/state", venue: "records/set-aside/s1/venue" };
const unit = { root: "venue" as const, path: "venue.db", why: "not-created" as const };
const entry = { path: "venue.db", type: "file" as const, ino: "1", size: "10", mtimeNs: "1" };
const survey = {
  ...{ kind: "choice" as const, attemptId: "a", frozenDigest: "f", markerSha256: "m" },
  ...{ digest: "d".repeat(64), units: [{ ...unit, pieces: ["venue.db"], entries: [entry] }] },
};
const filesFound = (choose: Mock) => ({
  state: refusedAtStart(FRESH, "setup.start_again_files_found", new Date()),
  refusedAtStart: true as const,
  startAgain: { roots, survey, environmentKeys: {}, onFinished, choose },
});
const send = async (page: Page, words: (typeof START_AGAIN_PAGE_WORDS)["en-GB"]) => {
  await page.getByRole("radio", { name: words.moveTitle }).check();
  await page.getByLabel(words.password).fill("pw");
  await page.getByRole("button", { name: words.continue }).click();
};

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
  const background = page.locator("main").evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await background).toBe(scheme === "light" ? "rgb(255, 255, 255)" : "rgb(34, 38, 46)");
  await language().click();
  const offered = ["ca-ES", "ca-ES-valencia", "en-GB", "es-ES", "gl-ES"].map(nameOf);
  expect(await page.locator(".box-languages details > div > *").allInnerTexts()).toEqual(offered);
  await fits();
  await theme().click();
  expect(await page.getByRole("link", { name: nameOf("gl-ES") }).isVisible()).toBe(false);
  await fits();
  await page.keyboard.press("Escape");
  expect(await page.getByRole("button", { name: "Dark" }).isVisible()).toBe(false);
  const about = page.getByRole("link", { name: "About Waitron" });
  expect(await about.getAttribute("href")).toBe("/legal/declaration");
});

it("keeps the open address when a language is chosen, and through the report", async () => {
  const { page, language } = await open("/?go-back&other=x", { failedStart });
  await language().click();
  await page.getByRole("link", { name: nameOf("es-ES") }).click();
  const asked = () => [...new URL(page.url()).searchParams.keys()].sort();
  expect(asked()).toEqual(["box-language", "go-back"]);
  await page.getByRole("link", { name: START_FAILURE_FRAME_WORDS["es-ES"].report }).click();
  await language().click();
  await page.getByRole("link", { name: nameOf("gl-ES") }).click();
  expect(asked()).toEqual(["box-language", "go-back", "report"]);
  await page.getByRole("link", { name: START_FAILURE_FRAME_WORDS["gl-ES"].back }).click();
  expect(asked()).toEqual(["box-language", "go-back"]);
});

it("saves the report from its own page, in the language of the page it was opened from", async () => {
  const words = START_FAILURE_FRAME_WORDS["es-ES"];
  const phone = { viewport: { width: 390, height: 844 } };
  const { page, root } = await open("/?box-language=es-ES", {}, phone);
  const report = page.getByRole("link", { name: words.report });
  await report.click();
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

it("keeps Dark after a reload, until Follow device", async () => {
  const { page, theme, root } = await open();
  const choose = async (name: string) => {
    await theme().click();
    await page.getByRole("button", { name }).click();
    expect(await page.getByRole("button", { name }).isVisible()).toBe(false);
  };
  const scheme = () => root.evaluate((el) => getComputedStyle(el).colorScheme);
  const saved = () => page.evaluate(() => localStorage.getItem("waitron-theme"));
  await choose("Dark");
  expect(await scheme()).toBe("dark");
  await page.reload();
  expect([await scheme(), await saved()]).toEqual(["dark", "dark"]);
  await theme().click();
  expect(await page.locator(".theme-menu [aria-pressed=true]").innerText()).toBe("Dark");
  await theme().click();
  await choose("Follow device");
  expect([await scheme(), await saved()]).toEqual(["light dark", null]);
});

it("keeps the chosen language without scripts, and offers no menu that needs them", async () => {
  const choose = vi.fn().mockRejectedValue(new AppError("setup.owner_required", {}));
  const noScripts = { javaScriptEnabled: false };
  const { page, language, theme, root } = await open("/", filesFound(choose), noScripts);
  await language().click();
  await page.getByRole("link", { name: nameOf("gl-ES") }).click();
  for (const sent of [0, 1, 2]) {
    expect([await root.getAttribute("lang"), choose.mock.calls.length]).toEqual(["gl-ES", sent]);
    expect([await language().isVisible(), await theme().isVisible()]).toEqual([sent === 0, false]);
    await send(page, START_AGAIN_PAGE_WORDS["gl-ES"]);
  }
});

it("changes language after a wrong password and after the choice is done", async () => {
  const choose = vi
    .fn()
    .mockRejectedValueOnce(new AppError("setup.owner_required", {}))
    .mockResolvedValue({ choice: "move", setAside: MOVED });
  const { page, language, theme, root } = await open("/", filesFound(choose));
  const [en, es] = [START_AGAIN_PAGE_WORDS["en-GB"], START_AGAIN_PAGE_WORDS["es-ES"]];
  const pick = async (name: string) => {
    await language().click();
    await page.getByRole("button", { name }).click();
    expect(await page.getByRole("button", { name }).isVisible()).toBe(false);
  };
  await send(page, en);
  expect(await page.getByText(en.wrongPassword, { exact: true }).isVisible()).toBe(true);
  await theme().click();
  await page.getByRole("button", { name: "Dark" }).click();
  await pick(nameOf("es-ES"));
  expect(await root.getAttribute("lang")).toBe("es-ES");
  expect(await page.getByText(es.wrongPassword, { exact: true }).isVisible()).toBe(true);
  expect(await language().innerText()).toBe(nameOf("es-ES"));
  const { report, dark } = START_FAILURE_FRAME_WORDS["es-ES"];
  expect(await page.getByRole("link", { name: report }).count()).toBe(1);
  expect(await language().evaluate((el) => el === document.activeElement)).toBe(true);
  await theme().click();
  expect(await page.locator(".theme-menu [aria-pressed=true]").innerText()).toBe(dark);
  await send(page, es);
  const folder = "state/records/set-aside/s1";
  expect(await page.getByText(es.moved(folder), { exact: true }).isVisible()).toBe(true);
  await pick(nameOf("en-GB"));
  expect(await page.getByText(en.moved(folder), { exact: true }).isVisible()).toBe(true);
  expect(choose).toHaveBeenCalledTimes(2);
});
