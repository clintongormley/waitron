import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import type { ModuleClockSetRequest } from "@waitron/module";
import { authorityKey } from "@waitron/credentials";
import { decodeMasterKeyCode, encodeMasterKeyCode, SUPPORTED_LOCALES } from "@waitron/shared";
import { boxTimeWord } from "@waitron/ui/src/i18n/box-time.js";
import { START_CLOCK_WAITING_WORDS } from "./i18n/start-clock-waiting.js";
import { attachmentPath } from "./restore-flow.js";
import { createStartClockWaiting } from "./start-clock-waiting.js";

const regionalLocales = ["ca-ES", "ca-ES-valencia"] as const;

vi.mock("@waitron/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@waitron/shared")>();
  return {
    ...actual,
    isSupportedLocale: (tag: string | null | undefined) =>
      regionalLocales.some((locale) => locale === tag) || actual.isSupportedLocale(tag),
  };
});

const KEY = encodeMasterKeyCode(Uint8Array.from({ length: 16 }, (_, i) => i * 13 + 5));
let browser: Browser | undefined;
let stateDir: string;
let setupAppDir: string;
beforeAll(async () => {
  stateDir = await mkdtemp(join(tmpdir(), "waitron-start-clock-page-"));
  const path = attachmentPath(stateDir, "node-key");
  await mkdir(dirname(path), { recursive: true });
  // What the restore page stages: the master key's authority key, as hex.
  await writeFile(path, authorityKey(decodeMasterKeyCode(KEY)).toString("hex"));
  setupAppDir = join(stateDir, "setup");
  await promisify(execFile)(
    "pnpm",
    ["--filter", "@waitron/setup", "exec", "vite", "build", "--outDir", setupAppDir],
    {
      cwd: fileURLToPath(new URL("../../../", import.meta.url)),
    },
  );
  browser = await chromium.launch({ headless: true });
}, 60_000);
afterAll(async () => {
  await browser?.close();
  await rm(stateDir, { recursive: true, force: true });
});

const WRONG_KEY = encodeMasterKeyCode(Uint8Array.from({ length: 16 }, (_, i) => 250 - i));
const DAY_MS = 86_400_000;
// Both clocks start from noon on a fixed day, so a run that crosses midnight shows the same dates.
const NOON_MS = Date.parse("2026-11-13T12:00:00.000Z");

/** Opens the waiting page, every request answered by the app; the box runs `aheadMs` fast. */
async function open(
  page: Page,
  aheadMs: number,
  options: {
    fromBox?: boolean;
    earliestMs?: number;
    setMovesClock?: boolean;
    setRefusal?: string;
    /** The page's clock moves only when the test moves it. */
    paused?: boolean;
    /** Absent, the suite's state folder, which names no key. */
    stateDir?: string;
    destination?: string;
    missingAssets?: boolean;
    delaySetupMs?: number;
  } = {},
) {
  const started = Date.now();
  const sets: ModuleClockSetRequest[] = [];
  /** `finished`: the wait has ended and the full server answers. `stallLooks`: the page's looks at
   * `/` are never answered. */
  const control = { finished: false, stallLooks: false, stalled: 0 };
  let ahead = aheadMs;
  const subject = createStartClockWaiting({
    stateDir: options.stateDir ?? stateDir,
    setupAppDir: options.missingAssets ? undefined : setupAppDir,
    clock: {
      wall: () => NOON_MS + ahead + (Date.now() - started),
      monotonic: () => performance.now(),
    },
    requestFromBox: () => options.fromBox ?? false,
    readBoot: () => ({ id: "boot-1", ms: 1_000 }),
    earliestMs: () => options.earliestMs,
    setBoxClock: (request) => {
      sets.push(request);
      if (options.setRefusal !== undefined)
        return Promise.resolve({ status: "refused", reason: options.setRefusal });
      // As the host's clock service does: a set step moves the box's clock by the offset.
      if (options.setMovesClock !== false) ahead += request.offsetMs;
      return Promise.resolve({ status: "set" });
    },
  });
  await page.route("http://waitron.local:8080/**", async (route) => {
    const request = route.request();
    if (control.finished)
      return route.fulfill({ status: 200, contentType: "text/html", body: "<h1>Trading</h1>" });
    if (request.headers().accept === "application/json") {
      if (control.stallLooks) {
        control.stalled += 1;
        return;
      }
    }
    const res = await subject.app.request(request.url(), {
      method: request.method(),
      headers: request.headers(),
      ...(request.method() === "POST" ? { body: request.postData() ?? "" } : {}),
    });
    await route.fulfill({
      status: res.status,
      headers: Object.fromEntries(res.headers),
      body: Buffer.from(await res.arrayBuffer()),
    });
  });
  if (options.delaySetupMs !== undefined) {
    await page.route(/\/restore-clock-ui\/assets\/index-[^/]+\.js$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, options.delaySetupMs));
      await route.fallback();
    });
  }
  await page.clock.install({ time: NOON_MS });
  if (options.paused) {
    const installedTime = await page.evaluate(() => Date.now());
    // Hold the reading before pausing so the clock cannot advance past it between calls.
    await page.clock.setFixedTime(installedTime);
    await page.clock.pauseAt(installedTime);
    await page.clock.setSystemTime(NOON_MS);
  }
  const response = await page.goto(options.destination ?? "http://waitron.local:8080/app/", {
    timeout: 2500 + (options.delaySetupMs ?? 0),
  });
  return { ...subject, sets, control, response };
}

const words = START_CLOCK_WAITING_WORDS["en-GB"];
const clock = (page: Page) => page.locator("wt-box-time-dialog");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const keyField = (page: Page, label = words.keyLabel) =>
  page.locator("wt-master-key-input").getByLabel(label);
const confirmed = (page: Page) =>
  clock(page).getByText("The box's time is confirmed.", { exact: true });

async function enterKey(page: Page, key: string, copy = words) {
  await keyField(page, copy.keyLabel).fill(key);
  await button(page, copy.keyContinue).click();
}

async function withPage(locale: string, run: (page: Page) => Promise<void>) {
  const page = await browser!.newPage({ locale, timezoneId: "America/New_York" });
  page.setDefaultTimeout(2500);
  try {
    await run(page);
  } finally {
    await page.close();
  }
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

it("shows both times and Yes or No before asking for the master key", () =>
  withPage("en-GB", async (page) => {
    await open(page, 0);
    const dialog = page.getByRole("dialog", { name: "Check the time" });
    await dialog.waitFor({ timeout: 2_000 });
    expect(await page.locator("wt-box-time-dialog [data-box-time-words]:focus").count()).toBe(1);
    const linksAt = (await page.getByRole("navigation", { name: "Language" }).boundingBox())!;
    const dialogAt = (await dialog.boundingBox())!;
    expect(dialogAt.x + dialogAt.width - linksAt.x - linksAt.width).toBeLessThan(40);
    const readings = page.locator("wt-box-time-dialog dd");
    await expect.poll(() => readings.count()).toBe(2);
    expect(await readings.allTextContents()).toEqual([
      expect.stringContaining("07:00:"),
      expect.stringContaining("07:00:"),
    ]);
    expect(await page.getByRole("button", { name: "No", exact: true }).isVisible()).toBe(true);
    expect(await page.getByLabel("Master key").count()).toBe(0);
    await page.getByRole("button", { name: "Yes", exact: true }).click();
    expect(await page.locator("wt-master-key-input").getByLabel("Master key").isVisible()).toBe(
      true,
    );
  }));

it("shows the waiting page in Spanish with the shared choices when the browser prefers English", () =>
  withPage("en-GB", async (page) => {
    await open(page, 45_000);
    await page.goto("http://waitron.local:8080/app/?box-language=es-ES");
    const dialog = page.getByRole("dialog", { name: boxTimeWord("es-ES", "box_time.title") });
    await dialog.waitFor({ timeout: 2_000 });
    for (const key of ["box_time.server", "box_time.device", "box_time.both_wrong"] as const) {
      expect(await button(page, boxTimeWord("es-ES", key)).isVisible()).toBe(true);
    }
    expect(await page.getByLabel("Clave maestra").count()).toBe(0);
  }));

it("keeps the approved waiting address and query when switching the page language and leaving", () =>
  withPage("es-ES", async (page) => {
    const destination = "http://waitron.local:8080/app/?table=4";
    const box = await open(page, 0, { paused: true, destination });
    expect(await button(page, boxTimeWord("es-ES", "box_time.yes")).isVisible()).toBe(true);
    await page.getByRole("link", { name: "English" }).click();
    expect(await page.locator("html").getAttribute("lang")).toBe("en-GB");
    await button(page, "Yes").waitFor();
    const spanishName = SUPPORTED_LOCALES.find(({ code }) => code === "es-ES")!.label;
    await page.getByRole("link", { name: spanishName }).click();
    await button(page, boxTimeWord("es-ES", "box_time.yes")).waitFor();
    box.control.finished = true;
    await page.clock.runFor(5000);
    await page.getByRole("heading", { name: "Trading" }).waitFor({ timeout: 2000 });
    expect(page.url()).toBe(destination);
  }));

it("corrects this device without asking for the key or sending a clock request", () =>
  withPage("en-GB", async (page) => {
    const requests: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST") requests.push(request.url());
    });
    const box = await open(page, DAY_MS);
    await page.keyboard.press("Escape");
    await button(page, "The box").click();
    expect(
      await clock(page).getByText("Correct the time on this device", { exact: false }).isVisible(),
    ).toBe(true);
    await button(page, "Check again").click();
    await button(page, "Both times are wrong").click();
    expect(await button(page, "Check again").isVisible()).toBe(true);
    expect(await keyField(page).count()).toBe(0);
    expect(requests).toEqual([]);
    expect(box.confirmation()).toBeNull();
    expect(box.sets).toEqual([]);
  }));

it.each(regionalLocales)("opens and uses the restore clock and key controls in %s", (locale) =>
  withPage("en-GB", async (page) => {
    const copy = START_CLOCK_WAITING_WORDS[locale];
    const { response } = await open(page, DAY_MS, {
      setRefusal: "synchronised",
      destination: `http://waitron.local:8080/app/?box-language=${locale}`,
    });
    expect(response?.status()).toBe(503);
    expect(await page.locator("html").getAttribute("lang")).toBe(locale);
    expect(await page.getByRole("navigation", { name: "Idioma" }).isVisible()).toBe(true);
    await button(page, boxTimeWord(locale, "box_time.device")).click();
    await enterKey(page, WRONG_KEY, copy);
    await expect
      .poll(() => keyField(page, copy.keyLabel).getAttribute("aria-invalid"))
      .toBe("true");
    expect(await keyField(page, copy.keyLabel).inputValue()).toBe("");
    await enterKey(page, KEY, copy);
    await expect
      .poll(() => clock(page).getByRole("alert").innerText({ timeout: 500 }))
      .toBe(copy.setReasons.synchronised);
  }),
);

it.each(["en-GB", "es-ES"] as const)("names the expected key after a wrong key in %s", (locale) =>
  withPage(locale, async (page) => {
    const named = await mkdtemp(join(tmpdir(), "waitron-start-clock-page-named-"));
    try {
      const keyPath = attachmentPath(named, "node-key");
      await mkdir(dirname(keyPath), { recursive: true });
      await writeFile(keyPath, authorityKey(decodeMasterKeyCode(KEY)).toString("hex"));
      await writeFile(
        join(dirname(keyPath), "record.json"),
        JSON.stringify({
          version: 1,
          phase: "placing",
          request: { version: 1, nodeRecoveryKey: true, masterKeyName: "2026-11-23 · QZJV" },
        }),
      );
      const box = await open(page, 0, { stateDir: named });
      const copy = START_CLOCK_WAITING_WORDS[locale];
      await button(page, boxTimeWord(locale, "box_time.yes")).click();
      const field = keyField(page, copy.keyLabel);
      expect(await field.getAttribute("type")).toBe("password");
      expect(await page.locator('wt-master-key-input input[type="file"]').count()).toBe(1);
      await enterKey(page, WRONG_KEY, copy);
      const wrongLine =
        locale === "en-GB"
          ? "Wrong master key. The expected key is dated 2026-11-23 · QZJV."
          : "Clave maestra incorrecta. La clave esperada es la del 2026-11-23 · QZJV.";
      await page.getByText(wrongLine, { exact: true }).waitFor({ timeout: 2000 });
      expect(await field.getAttribute("aria-invalid")).toBe("true");
      expect(
        await field.evaluate(
          (input) => input === (input.getRootNode() as ShadowRoot).activeElement,
        ),
      ).toBe(true);
      expect(await field.inputValue()).toBe("");
      expect(box.confirmation()).toBeNull();
      await field.fill(KEY.replaceAll(/\s/g, "").toLowerCase());
      await field.press("Enter");
      await expect.poll(() => box.confirmation()?.boot.bootId).toBe("boot-1");
      await expect.poll(() => field.count()).toBe(0);
    } finally {
      await rm(named, { recursive: true, force: true });
    }
  }),
);

it.each(["foreign origin", "connection drops"])("shows a form refusal when the %s", (problem) =>
  withPage("en-GB", async (page) => {
    await open(page, 0);
    await page.route("**/restore-clock/challenge", (route) =>
      problem === "foreign origin"
        ? route.fallback({
            headers: { ...route.request().headers(), origin: "https://elsewhere.example" },
          })
        : route.abort(),
    );
    await button(page, "Yes").click();
    await enterKey(page, KEY);
    await page
      .getByRole("alert")
      .getByText(words.setRefused, { exact: true })
      .waitFor({ timeout: 2000 });
    expect(await keyField(page).getAttribute("aria-invalid")).toBe("false");
  }),
);

it("only sends once on a double press and confirms against a fresh challenge after a set", () =>
  withPage("en-GB", async (page) => {
    const box = await open(page, DAY_MS);
    const paths: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST") paths.push(new URL(request.url()).pathname);
    });
    await button(page, "This device").click();
    await keyField(page).fill(KEY);
    await button(page, words.keyContinue).evaluate((element: HTMLButtonElement) => {
      element.click();
      element.click();
    });
    await confirmed(page).waitFor({ timeout: 2000 });
    expect(box.sets).toHaveLength(1);
    expect(Math.abs(box.sets[0]!.offsetMs + DAY_MS)).toBeLessThan(5000);
    expect(paths).toEqual([
      "/restore-clock/challenge",
      "/restore-clock/set",
      "/restore-clock/challenge",
      "/restore-clock/confirm",
    ]);
    expect(box.confirmation()?.boot.bootId).toBe("boot-1");
  }));

it("keeps the key after a refused change and only spins the pressed choice on retry", () =>
  withPage("en-GB", async (page) => {
    await open(page, DAY_MS, { setRefusal: "synchronised" });
    const pressed = button(page, "This device");
    await pressed.click();
    await enterKey(page, KEY);
    const refusal = clock(page).getByText(words.setReasons.synchronised, { exact: true });
    await refusal.waitFor({ timeout: 2000 });
    const release = deferred();
    await page.route("**/restore-clock/set", async (route) => {
      await release.promise;
      await route.fallback();
    });
    const started = page.waitForRequest("**/restore-clock/set", { timeout: 2000 });
    try {
      await pressed.click();
      await started;
      expect(await keyField(page).count()).toBe(0);
      expect(await pressed.getAttribute("aria-busy")).toBe("true");
      expect(await pressed.isDisabled()).toBe(true);
      for (const other of [button(page, "The box"), button(page, "Both times are wrong")]) {
        expect(await other.getAttribute("aria-busy")).not.toBe("true");
        expect(await other.isDisabled()).toBe(true);
      }
    } finally {
      release.resolve();
    }
    await refusal.waitFor({ timeout: 2000 });
    expect(await pressed.isEnabled()).toBe(true);
  }));

it("keeps the clock refusal if its comparison fails and retries with the held key", () =>
  withPage("en-GB", async (page) => {
    const box = await open(page, DAY_MS, { setMovesClock: false });
    await page.route(
      "**/restore-clock/compare",
      (route) => route.fulfill({ json: { result: "challenge" } }),
      { times: 1 },
    );
    await button(page, "This device").click();
    await enterKey(page, KEY);
    await button(page, "Check again").waitFor({ timeout: 2000 });
    await expect.poll(() => button(page, "This device").count()).toBe(0);
    expect(await clock(page).getByRole("alert").innerText()).toBe(words.setReasons.differs);
    expect(box.confirmation()).toBeNull();
    await button(page, "Check again").click();
    await button(page, "This device").waitFor({ timeout: 2000 });
    expect(await keyField(page).count()).toBe(0);
  }));

it("ignores a late refused comparison after a newer action confirmed the clock", () =>
  withPage("en-GB", async (page) => {
    const box = await open(page, 0);
    const release = deferred();
    await page.route(
      "**/restore-clock/confirm",
      (route) => route.fulfill({ json: { result: "differs" } }),
      { times: 1 },
    );
    await page.route("**/restore-clock/compare", async (route) => {
      await release.promise;
      await route.fulfill({ json: { result: "challenge" } });
    });
    const started = page.waitForRequest("**/restore-clock/compare", { timeout: 2000 });
    try {
      await button(page, "Yes").click();
      await enterKey(page, KEY);
      await started;
      await button(page, "Yes").click();
      await confirmed(page).waitFor({ timeout: 2000 });
      const late = page.waitForResponse("**/restore-clock/compare", { timeout: 2000 });
      release.resolve();
      await (await late).finished();
      await page.evaluate(
        () =>
          new Promise<void>((done) => {
            requestAnimationFrame(() => requestAnimationFrame(() => done()));
          }),
      );
      expect(await confirmed(page).isVisible()).toBe(true);
      expect(box.confirmation()?.boot.bootId).toBe("boot-1");
    } finally {
      release.resolve();
    }
  }));

it("reopens the clock if the box withdraws a confirmation", () =>
  withPage("en-GB", async (page) => {
    const box = await open(page, 0, { paused: true });
    await button(page, "Yes").click();
    await enterKey(page, KEY);
    await confirmed(page).waitFor({ timeout: 2000 });
    box.dropConfirmation(box.confirmation()!);
    await page.clock.runFor(5000);
    await button(page, "Yes").click();
    await confirmed(page).waitFor({ timeout: 2000 });
    expect(box.confirmation()?.boot.bootId).toBe("boot-1");
  }));

it("on the box's own screen says its time does not count", () =>
  withPage("es-ES", async (page) => {
    const box = await open(page, 0, { fromBox: true });
    const es = START_CLOCK_WAITING_WORDS["es-ES"];
    await button(page, boxTimeWord("es-ES", "box_time.yes")).click();
    await enterKey(page, KEY, es);
    await clock(page).getByText(es.onBox, { exact: true }).waitFor({ timeout: 2000 });
    expect(await clock(page).locator("dd").count()).toBe(0);
    expect(await button(page, boxTimeWord("es-ES", "box_time.yes")).count()).toBe(0);
    expect(box.sets).toEqual([]);
    expect(box.confirmation()).toBeNull();
  }));

it("looks again after a stalled reply and returns when the box starts", () =>
  withPage("en-GB", async (page) => {
    const box = await open(page, 0, { paused: true });
    box.control.stallLooks = true;
    await page.clock.runFor(5000);
    await expect.poll(() => box.control.stalled).toBe(1);
    box.control.stallLooks = false;
    box.control.finished = true;
    await page.clock.runFor(10000);
    await page.getByRole("heading", { name: "Trading" }).waitFor({ timeout: 2000 });
  }));

it("can leave the waiting page when the box starts even if the Setup build is unavailable", () =>
  withPage("en-GB", async (page) => {
    const box = await open(page, 0, { paused: true, missingAssets: true });
    expect(box.response?.status()).toBe(503);
    expect(await page.getByRole("alert").innerText()).toBe("The time check could not open.");
    expect(await keyField(page).count()).toBe(0);
    box.control.finished = true;
    await page.clock.runFor(5000);
    await page.getByRole("heading", { name: "Trading" }).waitFor({ timeout: 2000 });
  }));

it("stops the master-key spinner when the box does not answer a confirmation", () =>
  withPage("en-GB", async (page) => {
    await open(page, 0);
    await page.route("**/restore-clock/confirm", () => {});
    const request = page.waitForRequest("**/restore-clock/confirm", { timeout: 5000 });
    await button(page, "Yes").click();
    await enterKey(page, KEY);
    await request;
    await page.getByText(words.setRefused, { exact: true }).waitFor({ timeout: 7500 });
    expect(await button(page, words.keyContinue).getAttribute("aria-busy")).not.toBe("true");
    expect(await clock(page).locator("dialog").isVisible()).toBe(false);
    await button(page, "Close").click();
    expect(await button(page, "Yes").isVisible()).toBe(true);
    expect(await keyField(page).count()).toBe(0);
  }));

it("compares the readings from the page response even if the Setup entry loads slowly", () =>
  withPage("en-GB", async (page) => {
    await open(page, 0, { delaySetupMs: 3500 });
    await button(page, "Yes").waitFor();
    const readings = await clock(page).locator("dd").allTextContents();
    const seconds = readings.map((text) => Number(text.slice(-2)));
    expect(seconds).toHaveLength(2);
    expect(Math.abs(seconds[0]! - seconds[1]!)).toBeLessThanOrEqual(1);
  }));

it("explains the restore time limit without naming an invoice series", () => {
  expect(words.setReasons.later).toBe(
    "This device's time is earlier than the time chosen for this restore.",
  );
  for (const copy of Object.values(START_CLOCK_WAITING_WORDS)) {
    expect(copy.setReasons.later).not.toMatch(/s[e\u00e8\u00e9]rie/i);
  }
});
