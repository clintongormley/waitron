import { ENVIRONMENT_RECOVERY_WORDS } from "./i18n/recovery-actions.js";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as disk from "./disk-usage.js";
import { writeBackupRoomNote } from "./backup-room-note.js";
import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { Hono } from "hono";
import { chromium, type BrowserContextOptions, type Locator } from "playwright";
import { expect, it, onTestFinished, vi } from "vitest";
import { formatAbsoluteTime, AppError } from "@waitron/shared";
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

const startOf = (deps: Partial<RecoveryDeps> = {}): Pick<Hono, "request"> =>
  recoveryApp({
    state: { ...FRESH, level: "recovery", failures: 3 },
    logDir: "/nonexistent",
    knownSecrets: NO_SECRETS,
    onRetry: onFinished,
    ...deps,
  });

async function open(path = "/", deps: Partial<RecoveryDeps> = {}, more?: BrowserContextOptions) {
  let app = startOf(deps);
  const browser = await chromium.launch();
  onTestFinished(() => browser.close());
  const page = await browser.newPage({ locale: "en-GB", ...more });
  page.setDefaultTimeout(9000);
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
  return { page, language, theme, root, serve: (next: typeof app) => void (app = next) };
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

it.each([
  ["gl-ES", "America/New_York", "2026-10-10T02:30:00Z"],
  ["ca-ES", "America/New_York", "2026-10-10T02:30:00Z"],
  ["ca-ES-valencia", "America/New_York", "2026-10-10T02:30:00Z"],
  ["es-ES", "Europe/Madrid", "2026-01-10T23:30:00Z"],
])(
  "uses the shared date in %s even across midnight in %s",
  async (locale, timeZone, lastFailureAt) => {
    const { page } = await open(
      "/?report&box-language=" + locale,
      { state: { ...FRESH, lastFailureAt } },
      { timezoneId: timeZone },
    );
    expect(await page.locator("time").innerText()).toBe(
      formatAbsoluteTime(lastFailureAt, locale, { timeZone }),
    );
  },
);
it("dates log lines by local day and lets long codes wrap at separators", async () => {
  const logDir = await mkdtemp(join(tmpdir(), "wt-report-"));
  onTestFinished(() => rm(logDir, { recursive: true, force: true }));
  const lines = ["2025-12-27", "2026-03-26", "2026-03-29", "2026-03-30"].map((day) =>
    JSON.stringify({ at: day + "T21:10:05Z", event: "server.boot_started" }),
  );
  await writeFile(join(logDir, "waitron.log"), lines.join("\n"));
  const code = "server.start_failed.enter_write_ahead_mode";
  const { page } = await open(
    "/?report",
    { logDir, state: { ...FRESH, lastErrorCode: code } },
    { timezoneId: "Europe/Madrid" },
  );
  await page.clock.setFixedTime(new Date("2026-03-29T22:30:00Z"));
  await page.reload();
  expect(await page.locator(".facts code").textContent()).toBe(code);
  expect.soft(await page.locator(".facts code wbr").count()).toBe(6);
  expect(await page.locator(".log time").allTextContents()).toEqual([
    "23:10:05",
    "Yesterday 23:10:05",
    "26 Mar 22:10:05",
    "27 Dec 2025 22:10:05",
  ]);
});

it("replaces the unsent line on acceptance and reopens details only on a failed restart", async () => {
  let sent = false;
  const state = { ...FRESH, lastErrorCode: "unknown", lastFailureAt: "2026-01-10T09:30:00Z" };
  const { page, serve } = await open(
    "/?report",
    {
      state,
      reports: {
        acceptedFor: async () => sent,
        detailsFor: async () => ({ code: "server.start_failed", unsent: true }),
      },
    },
    { timezoneId: "America/New_York" },
  );
  expect(await page.locator("time").innerText()).toContain("04:30");
  const line = page.getByRole("status");
  expect(await line.innerText()).toContain("Nothing about");
  sent = true;
  await line.filter({ hasText: "but not the log" }).waitFor();
  expect(await line.innerText()).not.toContain("Nothing about");
  serve(startOf({ state: { ...state, lastErrorCode: "storage.disk_full" } }));
  await page.getByText("storage.disk_full", { exact: true }).waitFor();
  serve(waitingForClock);
  await page.waitForURL((url) => !url.searchParams.has("report"));
});
it("saves the report from its own page, in the language of the page it was opened from", async () => {
  const words = START_FAILURE_FRAME_WORDS["es-ES"];
  const phone = { viewport: { width: 390, height: 844 } };
  const logDir = await mkdtemp(join(tmpdir(), "wt-report-"));
  onTestFinished(() => rm(logDir, { recursive: true, force: true }));
  await writeFile(join(logDir, "waitron.log"), "a long line of text\n".repeat(200));
  const { page, root } = await open("/?box-language=es-ES", { logDir }, phone);
  await page.getByRole("link", { name: words.report }).click();
  expect(await page.getByRole("heading", { level: 1 }).innerText()).toBe(words.report);
  expect(await root.getAttribute("lang")).toBe("es-ES");
  expect(await page.locator("form").count()).toBe(0);
  expect(await root.evaluate((el) => el.scrollWidth)).toBe(390);
  const download = page.getByRole("link", { name: words.download });
  const top = async () => (await download.boundingBox())!.y;
  const before = await top();
  expect(before).toBeLessThan(844);
  await page.evaluate(() => window.scrollBy(0, 200));
  expect(await page.evaluate(() => scrollY)).toBe(200);
  expect(await top()).toBe(before);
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
  const empty = await bottom();
  await vi.waitFor(() => expect(acceptedFor.mock.calls.length).toBeGreaterThan(1), 10_000);
  expect(await line.textContent()).toBe(before);
  if (!before) {
    await line.evaluate((el) => el.remove());
    expect(await bottom()).toBe(empty);
    await page.reload();
    await page.evaluate(() => (document.title = "not reloaded"));
  }
  accepted = true;
  const sent = `${before} ${RECOVERY_PAGE_WORDS["es-ES"].reportSent}`.trim();
  await line.and(page.getByText(sent, { exact: true })).waitFor();
  expect(await page.title()).toBe("not reloaded");
  const times: number[] = [];
  await page.route("**/report-sent*", () => void times.push(performance.now()));
  await vi.waitFor(() => expect(times).toHaveLength(2), 15_000);
  expect(times[1]! - times[0]!).toBeGreaterThan(REPORT_ASK_MS + 4500);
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

it("returns the box to its QR screen when setup answers after a restart", async () => {
  const { page, serve } = await open();
  serve(
    new Hono()
      .get("/recovery-api/report-sent", (c) =>
        c.body(null, 204, { "X-Waitron-Recovery": "setup-new" }),
      )
      .get("/box-screen", (c) => c.html("<h1>QR</h1>"))
      .get("/", (c) => c.html("<h1>Setup</h1>")),
  );
  await page.waitForEvent("framenavigated");
  expect(new URL(page.url()).pathname).toBe("/box-screen");
});

const waitingForClock = new Hono().all("*", (c) =>
  c.html("<h1>OK</h1>", 503, c.req.header("accept") === "*/*" ? {} : { "X-Waitron-Waiting": "1" }),
);
const RESETTING = "<setup-recovery-reset><p role=status>";

it("keeps the setup guide on the device while the box is off or starts again", async () => {
  const { page, serve } = await open("/", {
    box: { roots, baseEnv: { WAITRON_NODE_ID: "main" } },
    state: { ...FRESH, lastErrorCode: "sif.producer_changed" },
  });
  const how = page.getByRole("button", { name: "How to set up Waitron" });
  expect(await how.count()).toBe(1);
  await page.context().setOffline(true);
  await how.click();
  const back = page.getByRole("button", { name: "Back", exact: true });
  expect(await page.locator("ol:visible > li").count()).toBe(12);
  await back.click();
  expect(await how.isVisible()).toBe(true);
  await how.click();
  serve(waitingForClock);
  await page.context().setOffline(false);
  await page.waitForRequest("**/report-sent*");
  await page.waitForRequest("**/report-sent*");
  expect(await back.isVisible()).toBe(true);
  await back.click();
  await page.getByRole("heading", { name: "OK" }).waitFor();
}, 30000);

it("goes on by itself after Try again, but not while somebody types", async () => {
  const { page, serve } = await open("/", {}, { locale: "es-ES", reducedMotion: "reduce" });
  const words = { ...RECOVERY_PAGE_WORDS["es-ES"], ...START_FAILURE_CAUSE_WORDS["es-ES"] };
  const titled = (name: string) => page.getByRole("heading", { name, exact: true }).waitFor();
  await page.clock.install();
  await page.getByRole("button", { name: words.retry }).click();
  await titled(words.restartTitle);
  await page.reload();
  const left = page.locator("header :is(a, summary):visible");
  expect(await left.getAttribute("data-name")).toBe(START_FAILURE_FRAME_WORDS["es-ES"].theme);
  expect(await styleOf(page.locator(".spinner"), "animation-name")).toBe("none");
  await page.waitForResponse("**/report-sent*");
  serve(new Hono().all("*", (c) => c.body(null, 503)));
  await page.waitForResponse("**/report-sent*");
  expect(await page.getByRole("status").innerText()).toBe("");
  await page.clock.fastForward(60_000);
  await page.getByRole("status").filter({ hasText: words.restartSlow }).waitFor();
  const state = { ...FRESH, lastErrorCode: "storage.disk_full" };
  serve(startOf({ state, reports: { acceptedFor: async () => false } }));
  await titled(words.diskFull);
  serve(startOf({ reports: { acceptedFor: async () => true } }));
  await titled(words.heading);
  for (const held of ["<input type=password>", "<wt-input>", RESETTING]) {
    // Drawn and filled in one step: the page can leave while a field is empty.
    await page.locator("main").evaluate((el, html) => {
      el.innerHTML = html;
      Object.assign(el.firstElementChild!, { value: "typed" });
    }, held);
    serve(waitingForClock);
    await page.waitForRequest("**/report-sent*");
    await page.waitForRequest("**/report-sent*");
    expect(await page.title(), held).toBe(words.heading);
  }
  await page.locator("main").evaluate((el) => (el.innerHTML = ""));
  await titled("OK");
  expect(page.url()).toBe("https://box.example/?box-language=es-ES");
}, 90_000);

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
    if (!sent) await page.locator('a.row[href*="set-up"]').click();
    if (!sent) await page.locator("#recovery-email").fill("admin@example.test");
    expect(await page.locator("#recovery-email").inputValue()).toBe("admin@example.test");
    await page.getByLabel(words.password).fill("pw");
    await page.getByRole("button", { name: ENVIRONMENT_RECOVERY_WORDS["gl-ES"].move }).click();
  }
});

it("shows the largest disk uses first on full-disk starts and resets only", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "start-space-")));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const venueDir = join(root, "venue");
  const stateDir = join(root, "state");
  const dir = join(root, "local");
  const old = join(stateDir, "records", "set-aside", "old");
  await mkdir(old, { recursive: true });
  await mkdir(venueDir);
  await mkdir(dir);
  await writeFile(join(venueDir, "venue.db"), "");
  await writeFile(join(venueDir, "photo"), Buffer.alloc(20000));
  await writeFile(join(old, "old-data"), Buffer.alloc(30000));
  await writeFile(join(dir, "copy"), Buffer.alloc(10000));
  const nodeId = "node-1";
  await writeBackupRoomNote({
    stateDir,
    venueDir,
    nodeId,
    installationStartedAt: new Date(),
    folders: [{ destination: "local", dir, configuredDir: dir }],
    now: () => new Date(),
    log: vi.fn(),
  });
  const logDir = join(root, "logs");
  await mkdir(logDir);
  await writeFile(join(logDir, "box.log"), Buffer.alloc(8000));
  const read = disk.readDiskUsage;
  const measured = vi
    .spyOn(disk, "readDiskUsage")
    .mockImplementation((args) =>
      read({ ...args, statfs: async () => ({ blocks: 100000, bfree: 0, bavail: 0, frsize: 1 }) }),
    );
  onTestFinished(() => {
    measured.mockRestore();
  });
  const deps = {
    logDir,
    box: { roots: { stateDir, venueDir }, baseEnv: { WAITRON_NODE_ID: nodeId } },
    state: { ...FRESH, level: "recovery" as const, lastErrorCode: "storage.disk_full" },
  };
  const app = startOf(deps);
  const responses = await Promise.all(Array.from({ length: 10 }, () => app.request("/")));
  for (const response of responses) expect(await response.text()).toContain("40 kB");
  expect.soft(measured).toHaveBeenCalledTimes(1);
  await writeFile(join(dir, "copy"), Buffer.alloc(15000));
  expect.soft(await (await app.request("/?box-language=es-ES")).text()).toContain("10 kB");
  await writeFile(join(dir, "copy"), Buffer.alloc(10000));
  const { page, serve } = await open("/", deps, { viewport: { width: 390, height: 844 } });
  expect(await page.getByRole("heading", { name: "What is using the space" }).count()).toBe(1);
  expect(await page.locator("dl dt").allTextContents()).toEqual([
    "Other files",
    "Data from before the last setup",
    "This restaurant's data and photos",
    "Backups on this box",
  ]);
  expect(await page.locator("dl dd").allTextContents()).toEqual([
    "40 kB",
    "30 kB",
    "20 kB",
    "10 kB",
  ]);
  expect(await page.locator("html").evaluate((el) => el.scrollWidth)).toBe(390);
  serve(startOf({ ...deps, state: { ...deps.state, lastErrorCode: "reset.space" } }));
  await page.reload();
  expect(await page.locator("dl dd").last().textContent()).toBe("10 kB");
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("https://box.example/?box-language=es-ES");
  expect(await page.locator("html").evaluate((el) => el.scrollWidth)).toBe(320);
  const lines = await page.locator("dl dd").evaluateAll((cells) =>
    cells.map((cell) => {
      const range = document.createRange();
      range.selectNodeContents(cell);
      return range.getClientRects().length;
    }),
  );
  expect(lines).toEqual([1, 1, 1, 1]);
  await page.goto("https://box.example/?box-language=ca-ES-valencia");
  const labels = await page.locator("dl dt").allTextContents();
  for (const key of ["restaurant", "backups"] as const) {
    expect.soft(labels).not.toContain(START_FAILURE_FRAME_WORDS["ca-ES"][key]);
    expect.soft(labels).toContain(START_FAILURE_FRAME_WORDS["ca-ES-valencia"][key]);
  }
  const box = { roots: deps.box.roots, baseEnv: { WAITRON_LOCAL_BACKUPS_DIR: dir } };
  serve(startOf({ ...deps, box }));
  await page.goto("https://box.example/");
  expect(await page.locator("dl dd").last().textContent()).toBe("10 kB");
  serve(startOf({ ...deps, box: { ...box, baseEnv: {} } }));
  await page.reload();
  expect(await page.locator("dl dd").allTextContents()).toEqual(["50 kB", "30 kB", "20 kB"]);
  await writeBackupRoomNote({
    stateDir,
    venueDir,
    nodeId,
    installationStartedAt: new Date(),
    folders: [],
    now: () => new Date(),
    log: vi.fn(),
  });
  serve(startOf(deps));
  await page.reload();
  expect(await page.locator("dl dd").allTextContents()).toEqual(["50 kB", "30 kB", "20 kB"]);
  serve(startOf({ ...deps, box: { roots, baseEnv: {} } }));
  await page.reload();
  expect(await page.locator("dl").count()).toBe(0);
  serve(startOf({ box: deps.box }));
  await page.reload();
  expect(await page.locator("dl").count()).toBe(0);
});
