import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import type { ModuleClockSetRequest } from "@waitron/module";
import { authorityKey } from "@waitron/credentials";
import { decodeMasterKeyCode, encodeMasterKeyCode, SUPPORTED_LOCALES } from "@waitron/shared";
import { START_CLOCK_WAITING_WORDS } from "./i18n/start-clock-waiting.js";
import { attachmentPath } from "./restore-flow.js";
import { createStartClockWaiting } from "./start-clock-waiting.js";

const regionalLocales = ["ca-ES", "ca-ES-valencia"] as const;

vi.mock("./login-locale.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./login-locale.js")>();
  return {
    ...actual,
    resolveLoginLocale: (...args: Parameters<typeof actual.resolveLoginLocale>) => {
      const [tag] = args;
      return regionalLocales.find((locale) => locale === tag) ?? actual.resolveLoginLocale(...args);
    },
  };
});

const KEY = encodeMasterKeyCode(Uint8Array.from({ length: 16 }, (_, i) => i * 13 + 5));
let browser: Browser | undefined;
let stateDir: string;
beforeAll(async () => {
  stateDir = await mkdtemp(join(tmpdir(), "waitron-start-clock-page-"));
  const path = attachmentPath(stateDir, "node-key");
  await mkdir(dirname(path), { recursive: true });
  // What the restore page stages: the master key's authority key, as hex.
  await writeFile(path, authorityKey(decodeMasterKeyCode(KEY)).toString("hex"));
  browser = await chromium.launch({ headless: true });
});
afterAll(async () => {
  await browser?.close();
  await rm(stateDir, { recursive: true, force: true });
});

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
    if (control.stallLooks && !request.isNavigationRequest() && request.method() === "GET") {
      control.stalled += 1;
      return;
    }
    const res = await subject.app.request(request.url(), {
      method: request.method(),
      headers: request.headers(),
      ...(request.method() === "POST" ? { body: request.postData() ?? "" } : {}),
    });
    await route.fulfill({
      status: res.status,
      headers: Object.fromEntries(res.headers),
      body: await res.text(),
    });
  });
  // What the key field held as the page was left, kept across the navigation.
  await page.addInitScript(() =>
    addEventListener("pagehide", () => {
      const field = document.getElementById("clock-key-field") as HTMLInputElement | null;
      if (field !== null) sessionStorage.setItem("key-at-leaving", field.value);
    }),
  );
  await page.clock.install({ time: NOON_MS });
  if (options.paused) {
    const installedTime = await page.evaluate(() => Date.now());
    // Hold the reading before pausing so the clock cannot advance past it between calls.
    await page.clock.setFixedTime(installedTime);
    await page.clock.pauseAt(installedTime);
    await page.clock.setSystemTime(NOON_MS);
  }
  // Counts the page's looks, set and started, so a test moves the clock only between looks.
  await page.addInitScript(() => {
    const looks = { armed: 0, ran: 0 };
    Object.assign(window, { looks });
    const set = window.setTimeout;
    window.setTimeout = ((run: TimerHandler, ms?: number) => {
      if (typeof run !== "function" || run.name !== "look") return set(run, ms);
      looks.armed += 1;
      return set(() => {
        looks.ran += 1;
        run();
      }, ms);
    }) as typeof setTimeout;
  });
  const response = await page.goto("http://waitron.local:8080/pos/");
  // The look counter must see the page's first look, or every wait on it passes at once.
  if (options.paused)
    expect(
      await page.evaluate(() => (window as unknown as { looks: { armed: number } }).looks.armed),
    ).toBe(1);
  return { ...subject, sets, control, response };
}

async function enterKey(page: Page, key: string) {
  await page.getByLabel(words.keyLabel).fill(key);
  await page.getByRole("button", { name: words.keyContinue }).click();
}

const words = START_CLOCK_WAITING_WORDS["en-GB"];

/** Holds until no look is under way: the page sets its next look only when the last one ends. */
async function lookEnded(page: Page) {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const { looks } = window as unknown as { looks: { armed: number; ran: number } };
          // None set: the page has left for the server.
          return looks.armed === 0 || looks.armed > looks.ran;
        }),
      // The clock is paused, so a longer real wait moves no page time.
      { timeout: 5_000 },
    )
    .toBe(true);
}

/** Moves the paused page clock on a second at a time, never while a look is under way, until
 * `done` holds; fails once `maxMs` of page time has gone by. */
async function runUntil(page: Page, maxMs: number, done: () => boolean | Promise<boolean>) {
  for (let stepped = 0; ; stepped += 1_000) {
    await lookEnded(page);
    if (await done()) return;
    if (stepped >= maxMs) throw new Error(`not done after ${maxMs} ms of the page's time`);
    await page.clock.runFor(1_000);
  }
}

async function withPage(locale: string, run: (page: Page) => Promise<void>) {
  const page = await browser!.newPage({ locale, timezoneId: "America/New_York" });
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

it.each(["en-GB", "es-ES"] as const)(
  "the page labels the field Master key with no hint, says 'type the master key below' and offers no PDF (%s)",
  (locale) =>
    withPage(locale, async (page) => {
      await open(page, 0);
      const field = page.getByLabel(START_CLOCK_WAITING_WORDS[locale].keyLabel);
      expect(await field.getAttribute("type")).toBe("password");
      expect(await field.getAttribute("placeholder")).toBeNull();
      expect(await page.locator('input[type="file"]').count()).toBe(0);
      expect(
        await page.locator("p", { hasText: START_CLOCK_WAITING_WORDS[locale].why }).count(),
      ).toBe(1);
      if (locale === "en-GB") {
        expect(await page.getByLabel("Master key").count()).toBe(1);
        expect(
          await page
            .locator("p", {
              hasText:
                "If that page is closed, type the master key below to confirm the time from this device.",
            })
            .count(),
        ).toBe(1);
      }
    }),
);

it("switches the restore clock card in both directions without a master key", () =>
  withPage("es-ES", async (page) => {
    const box = await open(page, 0, { paused: true });
    await page.goto("http://waitron.local:8080/pos/?table=4");
    const spanish = START_CLOCK_WAITING_WORDS["es-ES"];
    expect(await page.getByLabel(spanish.keyLabel).isVisible()).toBe(true);
    await page.getByRole("link", { name: "English" }).click({ timeout: 1_000 });
    expect(await page.locator("html").getAttribute("lang")).toBe("en-GB");
    expect(await page.getByLabel(words.keyLabel).isVisible()).toBe(true);
    expect(new URL(page.url()).searchParams.get("table")).toBe("4");
    const spanishName = SUPPORTED_LOCALES.find(({ code }) => code === "es-ES")!.label;
    await page.getByRole("link", { name: spanishName }).click({ timeout: 1_000 });
    expect(await page.locator("html").getAttribute("lang")).toBe("es-ES");
    expect(await page.getByLabel(spanish.keyLabel).isVisible()).toBe(true);
    box.control.finished = true;
    await runUntil(page, 5_000, async () => (await page.locator("h1").innerText()) === "Trading");
    expect(page.url()).toBe("http://waitron.local:8080/pos/?table=4");
  }));

it("shows nothing of the clock until the key is entered, and refuses a wrong key beside its field", () =>
  withPage("en-GB", async (page) => {
    await open(page, 0);
    expect(await page.locator("#clock-step").isVisible()).toBe(false);
    expect(await page.locator("#clock-key-error").isVisible()).toBe(false);
    const field = page.getByLabel(words.keyLabel);
    expect(await field.getAttribute("aria-invalid")).toBe("false");
    expect(await field.getAttribute("aria-describedby")).toBeNull();
    await enterKey(page, "not-the-key");
    await expect.poll(() => page.locator("#clock-key-error").isVisible()).toBe(true);
    expect(await page.locator("#clock-key-error").innerText()).toBe(words.keyRefused);
    expect(await page.getByRole("alert").count()).toBe(0);
    expect(await field.getAttribute("aria-invalid")).toBe("true");
    expect(await field.getAttribute("aria-describedby")).toBe("clock-key-error");
    expect(await field.evaluate((input) => input === document.activeElement)).toBe(true);
    expect(await page.locator("#clock-step").isVisible()).toBe(false);
  }));

it("shows a form refusal without marking a valid key wrong when the request's origin is refused", () =>
  withPage("en-GB", async (page) => {
    await open(page, 0);
    await page.route("**/restore-clock/challenge", (route) =>
      route.fallback({
        headers: { ...route.request().headers(), origin: "https://elsewhere.example" },
      }),
    );
    const challenge = page.waitForResponse("**/restore-clock/challenge", { timeout: 2_000 });
    await enterKey(page, KEY);
    expect((await challenge).status()).toBe(403);
    await expect.poll(() => page.getByRole("alert").allTextContents()).toEqual([words.setRefused]);
    expect(await page.locator("#clock-key-error").isVisible()).toBe(false);
    expect(await page.getByLabel(words.keyLabel).getAttribute("aria-invalid")).toBe("false");
    expect(await page.locator("#clock-step").isVisible()).toBe(false);
  }));

it("shows a refusal beside the clock choices when setting the clock returns an unreadable answer", () =>
  withPage("en-GB", async (page) => {
    await open(page, DAY_MS);
    await enterKey(page, KEY);
    await expect.poll(() => page.locator("#clock-step").isVisible()).toBe(true);
    await page.route("**/restore-clock/set", (route) =>
      route.fulfill({ status: 500, contentType: "text/plain", body: "Internal Server Error" }),
    );
    await page.getByRole("button", { name: words.thisDevice }).click();
    await expect
      .poll(() => page.locator("#clock-step").getByRole("alert").allTextContents())
      .toEqual([words.setRefused]);
    expect(await page.locator("#clock-key-error").isVisible()).toBe(false);
    expect(await page.getByLabel(words.keyLabel).getAttribute("aria-invalid")).toBe("false");
    expect(await page.getByRole("status").innerText()).toBe("");
  }));

it("shows a form refusal when the connection drops after Continue", () =>
  withPage("en-GB", async (page) => {
    await open(page, 0);
    await page.route("**/restore-clock/challenge", (route) => route.abort());
    await enterKey(page, KEY);
    await expect
      .poll(() => page.locator("#clock-key").getByRole("alert").allTextContents())
      .toEqual([words.setRefused]);
    expect(await page.getByRole("alert").count()).toBe(1);
    expect(await page.getByLabel(words.keyLabel).getAttribute("aria-invalid")).toBe("false");
    expect(await page.locator("#clock-step").isVisible()).toBe(false);
  }));

it("with no readings, explains a slow comparison and disables both clock choices", () =>
  withPage("en-GB", async (page) => {
    await open(page, 0);
    await page.route("**/restore-clock/compare*", (route) =>
      route.fulfill({ json: { result: "challenge" } }),
    );
    await enterKey(page, KEY);
    await expect
      .poll(() => page.getByRole("button", { name: words.confirm }).isDisabled())
      .toBe(true);
    expect(await page.getByRole("button", { name: words.thisDevice }).isDisabled()).toBe(true);
    expect(await page.getByRole("alert").innerText()).toBe(words.setReasons.challenge);
    expect(await page.getByText(words.deviceTime, { exact: true }).isVisible()).toBe(false);
    expect(await page.getByText(words.serverTime, { exact: true }).isVisible()).toBe(false);
    expect(await page.getByText(words.waitingForClock).isVisible()).toBe(false);
  }));

it("keeps newer readings when an earlier comparison arrives last", () =>
  withPage("en-GB", async (page) => {
    await open(page, 0);
    const release = deferred();
    await page.route(
      "**/restore-clock/compare*",
      async (route) => {
        await release.promise;
        await route.fulfill({ json: { result: "challenge" } });
      },
      { times: 1 },
    );
    const first = page.waitForRequest("**/restore-clock/compare*", { timeout: 2_000 });
    await enterKey(page, KEY);
    await first;
    await enterKey(page, KEY);
    const confirm = page.getByRole("button", { name: words.confirm });
    await expect.poll(() => confirm.isEnabled()).toBe(true);
    const readings = await page.locator("#clock-step strong").allTextContents();
    expect(readings).toEqual([
      expect.stringContaining("13 Nov"),
      expect.stringContaining("13 Nov"),
    ]);

    const late = page.waitForResponse("**/restore-clock/compare*", { timeout: 2_000 });
    release.resolve();
    await (await late).finished();
    await page.evaluate(
      () =>
        new Promise<void>((done) => {
          requestAnimationFrame(() => requestAnimationFrame(() => done()));
        }),
    );
    expect(await page.locator("#clock-step strong").allTextContents()).toEqual(readings);
    expect(await confirm.isEnabled()).toBe(true);
    expect(await page.getByRole("alert").count()).toBe(0);
  }));

it.each(regionalLocales)("opens and uses the restore clock form in %s", (locale) =>
  withPage(locale, async (page) => {
    await page.setExtraHTTPHeaders({ "Accept-Language": locale });
    const { response } = await open(page, DAY_MS, { setRefusal: "synchronised" });
    expect(response?.status()).toBe(503);
    expect(await page.locator("html").getAttribute("lang")).toBe(locale);
    expect(await page.getByRole("navigation", { name: "Idioma" }).isVisible()).toBe(true);
    const copy = START_CLOCK_WAITING_WORDS[locale];
    const field = page.getByLabel(copy.keyLabel);
    const submit = page.getByRole("button", { name: copy.keyContinue });
    await field.fill("not-the-key", { timeout: 1_000 });
    await submit.click({ timeout: 1_000 });
    await expect.poll(() => page.locator("#clock-key-error").isVisible()).toBe(true);
    expect(await page.locator("#clock-key-error").innerText()).toBe(copy.keyRefused);
    await field.fill(KEY);
    await submit.click();
    await expect
      .poll(() => page.locator("#clock-device").innerText())
      .toMatch(/^13 de nov\. 2026 07:00:\d{2}$/u);
    await page
      .getByRole("button", { name: copy.thisDevice, exact: true })
      .click({ timeout: 1_000 });
    await expect
      .poll(() => page.getByRole("alert").allTextContents())
      .toEqual([copy.setReasons.synchronised]);
  }),
);

it.each(["en-GB", "es-ES"] as const)(
  "a wrong master key on the restore waiting page names the key expected for this backup (%s)",
  (locale) =>
    withPage(locale, async (page) => {
      const named = await mkdtemp(join(tmpdir(), "waitron-start-clock-page-named-"));
      try {
        const keyPath = attachmentPath(named, "node-key");
        await mkdir(dirname(keyPath), { recursive: true });
        await writeFile(keyPath, authorityKey(decodeMasterKeyCode(KEY)).toString("hex"));
        // What staging records beside the key: the backup's current master key's name.
        await writeFile(
          join(dirname(keyPath), "record.json"),
          JSON.stringify({
            version: 1,
            phase: "placing",
            request: { version: 1, nodeRecoveryKey: true, masterKeyName: "2026-11-23 · QZJV" },
          }),
        );
        await open(page, 0, { stateDir: named });
        const other = encodeMasterKeyCode(Uint8Array.from({ length: 16 }, (_, i) => 250 - i));
        const words = START_CLOCK_WAITING_WORDS[locale];
        await page.getByLabel(words.keyLabel).fill(other);
        await page.getByRole("button", { name: words.keyContinue }).click();
        const wrongLine =
          locale === "en-GB"
            ? "Wrong master key. The expected key is dated 2026-11-23 · QZJV."
            : "Clave maestra incorrecta. La clave esperada es la del 2026-11-23 · QZJV.";
        const line = page.locator("#clock-key-error");
        await expect.poll(() => line.isVisible()).toBe(true);
        expect(await line.innerText()).toBe(wrongLine);
        expect(await page.locator("#clock-step").isVisible()).toBe(false);
        // The right key clears the line, and a wrong key typed after it names the key again.
        await page.getByLabel(words.keyLabel).fill(KEY);
        await page.getByRole("button", { name: words.keyContinue }).click();
        await expect.poll(() => page.locator("#clock-step").isVisible()).toBe(true);
        expect(await line.isVisible()).toBe(false);
        expect(await page.getByLabel(words.keyLabel).getAttribute("aria-invalid")).toBe("false");
        expect(await page.getByLabel(words.keyLabel).getAttribute("aria-describedby")).toBeNull();
        await page.getByLabel(words.keyLabel).fill(other);
        await page.getByRole("button", { name: words.keyContinue }).click();
        await expect.poll(() => line.isVisible()).toBe(true);
        expect(await line.innerText()).toBe(wrongLine);
      } finally {
        await rm(named, { recursive: true, force: true });
      }
    }),
);

it("with the key, shows the done screen's step with both times and their dates", () =>
  withPage("en-GB", async (page) => {
    await open(page, 0);
    await enterKey(page, "not-the-key");
    await expect.poll(() => page.locator("#clock-key-error").isVisible()).toBe(true);
    await enterKey(page, KEY);
    await expect.poll(() => page.locator("#clock-step").isVisible()).toBe(true);
    expect(await page.locator("#clock-key-error").isVisible()).toBe(false);
    expect(await page.getByLabel(words.keyLabel).getAttribute("aria-invalid")).toBe("false");
    expect(await page.locator("#clock-step").innerText()).toContain(words.waitingForClock);
    await expect
      .poll(() => page.locator("#clock-device").innerText())
      .toMatch(/^13 Nov 2026 07:00:\d{2}$/u);
    expect(await page.locator("#clock-server").innerText()).toMatch(/^13 Nov 2026 07:00:\d{2}$/u);
    expect(
      await page.locator("#clock-step strong").evaluateAll((times) => times.map((time) => time.id)),
    ).toEqual(["clock-server", "clock-device"]);
    for (const id of ["clock-server", "clock-device"]) {
      const time = page.locator(`#${id}`);
      const label = page.getByText(id === "clock-server" ? words.serverTime : words.deviceTime);
      const { y, height } = (await label.boundingBox())!;
      expect((await time.boundingBox())!.y).toBeGreaterThanOrEqual(y + height);
    }
    expect(await page.locator("button.secondary").allTextContents()).toEqual([
      words.keyContinue,
      words.thisDevice,
    ]);
    expect(await page.getByRole("button", { name: words.confirm }).isEnabled()).toBe(true);
    expect(await page.getByRole("button", { name: words.thisDevice }).isEnabled()).toBe(true);
  }));

it("takes the master key as printed on the recovery pack, typed in lower case without spaces", () =>
  withPage("en-GB", async (page) => {
    await open(page, 0);
    await enterKey(page, KEY.replaceAll(" ", "").toLowerCase());
    await expect.poll(() => page.locator("#clock-step").isVisible()).toBe(true);
    expect(await page.locator("#clock-key-error").isVisible()).toBe(false);
  }));

it("shows the dates with the times, so a box a day out shows a day apart, in Spanish", () =>
  withPage("en-GB", async (page) => {
    await open(page, DAY_MS);
    const spanishName = SUPPORTED_LOCALES.find(({ code }) => code === "es-ES")!.label;
    await page.getByRole("link", { name: spanishName }).click();
    await page.getByLabel(START_CLOCK_WAITING_WORDS["es-ES"].keyLabel).fill(KEY);
    await page
      .getByRole("button", { name: START_CLOCK_WAITING_WORDS["es-ES"].keyContinue })
      .click();
    await expect
      .poll(() => page.locator("#clock-server").innerText())
      .toMatch(/^14 nov 2026 07:00:\d{2}$/u);
    expect(await page.locator("#clock-device").innerText()).toMatch(/^13 nov 2026 07:00:\d{2}$/u);
  }));

it("keeps local readings and both actions when the box cannot format the device's zone", () =>
  withPage("en-GB", async (page) => {
    await open(page, DAY_MS);
    await page.route("**/restore-clock/compare*", (route) =>
      route.fallback({
        postData: { ...route.request().postDataJSON(), displayZone: "Unknown/Zone" },
      }),
    );
    await enterKey(page, KEY);
    await expect
      .poll(() => page.locator("#clock-server").innerText())
      .toMatch(/^14 November 2026.*07:00:\d{2}$/u);
    expect(await page.locator("#clock-device").innerText()).toMatch(
      /^13 November 2026.*07:00:\d{2}$/u,
    );
    expect(await page.getByRole("button", { name: words.confirm }).isEnabled()).toBe(true);
    expect(await page.getByRole("button", { name: words.thisDevice }).isEnabled()).toBe(true);
  }));

it("can confirm after a refused clock change while its follow-up comparison is pending", () =>
  withPage("en-GB", async (page) => {
    const box = await open(page, 0, { setRefusal: "synchronised" });
    await enterKey(page, KEY);
    const choose = page.getByRole("button", { name: words.thisDevice });
    await expect.poll(() => choose.isEnabled()).toBe(true);
    const release = deferred();
    await page.route("**/restore-clock/compare*", async (route) => {
      await release.promise;
      await route.fulfill({ json: { result: "challenge" } });
    });
    try {
      await choose.click();
      await expect
        .poll(() => page.getByRole("alert").allTextContents())
        .toEqual([words.setReasons.synchronised]);
      await page.getByRole("button", { name: words.confirm }).click();
      await expect.poll(() => page.getByRole("status").innerText()).toBe(words.confirmed);
      expect(await page.getByRole("alert").count()).toBe(0);
      expect(box.confirmation()?.boot.bootId).toBe("boot-1");
    } finally {
      release.resolve();
    }
  }));

it("Confirm the time keeps an agreeing time and says so", () =>
  withPage("en-GB", async (page) => {
    const box = await open(page, 0);
    await enterKey(page, KEY);
    await expect.poll(() => page.locator("#clock-step").isVisible()).toBe(true);
    await page.getByRole("button", { name: words.confirm }).click();
    await expect.poll(() => page.locator("#clock-confirmed").isVisible()).toBe(true);
    expect(await page.locator('[role="status"] #clock-confirmed').count()).toBe(1);
    expect(await page.locator('[role="status"] #clock-device').count()).toBe(0);
    expect(box.confirmation()?.boot.bootId).toBe("boot-1");
  }));

it("asks again once the server no longer holds the confirmation, as after a refused try", () =>
  withPage("en-GB", async (page) => {
    const box = await open(page, 0, { paused: true });
    await enterKey(page, KEY);
    await expect.poll(() => page.locator("#clock-step").isVisible()).toBe(true);
    await page.getByRole("button", { name: words.confirm }).click();
    await expect.poll(() => page.locator("#clock-confirmed").isVisible()).toBe(true);
    const retried = page.waitForResponse("**/restore-clock/compare*", { timeout: 2_000 });
    await enterKey(page, KEY);
    await (await retried).finished();
    expect(await page.getByRole("status").innerText()).toBe(words.confirmed);
    const requests: string[] = [];
    page.on("request", (request) => requests.push(new URL(request.url()).pathname));
    for (const look of [1, 2])
      await runUntil(
        page,
        5_000,
        () => requests.filter((path) => path === "/pos/").length === look,
      );
    expect(await page.locator("#clock-step").innerText()).toBe(words.confirmed);
    expect(requests.filter((path) => path.endsWith("/compare"))).toEqual([]);
    box.dropConfirmation(box.confirmation()!);
    await runUntil(page, 5_000, async () => !(await page.locator("#clock-confirmed").isVisible()));
    await expect.poll(() => requests.filter((path) => path.endsWith("/compare")).length).toBe(1);
    await expect
      .poll(() => page.getByRole("button", { name: words.confirm }).isVisible())
      .toBe(true);
  }));

it("shows a refusal beside Continue if the comparison connection fails after confirmation is dropped", () =>
  withPage("en-GB", async (page) => {
    const box = await open(page, 0, { paused: true });
    await enterKey(page, KEY);
    const confirm = page.getByRole("button", { name: words.confirm });
    await confirm.click();
    await expect.poll(() => page.getByRole("status").innerText()).toBe(words.confirmed);
    await page.route("**/restore-clock/compare*", (route) => route.abort(), { times: 1 });
    box.dropConfirmation(box.confirmation()!);
    await runUntil(page, 5_000, async () => !(await page.locator("#clock-confirmed").isVisible()));
    await expect
      .poll(() => page.locator("#clock-key").getByRole("alert").allTextContents())
      .toEqual([words.setRefused]);
    expect(await page.locator("#clock-step").getByRole("alert").count()).toBe(0);
    expect(await confirm.isDisabled()).toBe(true);
    expect(await page.getByRole("button", { name: words.thisDevice }).isDisabled()).toBe(true);
    await enterKey(page, KEY);
    await expect.poll(() => confirm.isEnabled()).toBe(true);
  }));

it("Confirm the time keeps nothing while the times differ (control)", () =>
  withPage("en-GB", async (page) => {
    const box = await open(page, DAY_MS);
    await enterKey(page, KEY);
    await expect.poll(() => page.locator("#clock-step").isVisible()).toBe(true);
    const confirm = page.getByRole("button", { name: words.confirm });
    const mismatch = "The box's time and this device's time do not match.";
    expect(await page.getByRole("alert").allTextContents()).toEqual([mismatch]);
    expect(await confirm.getAttribute("class")).toBe("secondary");
    expect(
      await page.getByText("If this device's time is wrong, correct it first.").isVisible(),
    ).toBe(true);
    const requests: string[] = [];
    page.on("request", (request) => requests.push(new URL(request.url()).pathname));
    await confirm.click();
    await expect.poll(() => requests.filter((path) => path.endsWith("/compare")).length).toBe(1);
    await expect.poll(() => page.getByRole("alert").allTextContents()).toEqual([mismatch]);
    expect(await page.locator("#clock-confirmed").isVisible()).toBe(false);
    expect(box.confirmation()).toBeNull();
  }));

it("This device sends this device's time to the setter, then confirms the time it set", () =>
  withPage("en-GB", async (page) => {
    const box = await open(page, DAY_MS);
    await enterKey(page, KEY);
    await expect.poll(() => page.locator("#clock-step").isVisible()).toBe(true);
    const requests: string[] = [];
    page.on("request", (request) => requests.push(new URL(request.url()).pathname));
    await page
      .getByRole("button", { name: words.thisDevice })
      .evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });
    await expect.poll(() => page.locator("#clock-confirmed").isVisible()).toBe(true);
    expect(box.sets).toHaveLength(1);
    expect(Math.abs(box.sets[0]!.offsetMs + DAY_MS)).toBeLessThan(5_000);
    expect(requests.filter((path) => path.startsWith("/restore-clock/"))).toEqual([
      "/restore-clock/challenge",
      "/restore-clock/set",
      "/restore-clock/challenge",
      "/restore-clock/confirm",
    ]);
    expect(box.confirmation()?.boot.bootId).toBe("boot-1");
    expect(await page.getByRole("status").innerText()).toBe(words.confirmed);
    expect(await page.locator("#clock-step").innerText()).toBe(words.confirmed);
  }));

it("marks only the pressed clock button busy and disables the other two until the reply", () =>
  withPage("en-GB", async (page) => {
    await open(page, DAY_MS, { setRefusal: "synchronised" });
    await enterKey(page, KEY);
    const pressed = page.getByRole("button", { name: words.thisDevice });
    const otherButtons = [words.keyContinue, words.confirm].map((name) =>
      page.getByRole("button", { name }),
    );
    const release = deferred();
    await page.route("**/restore-clock/set", async (route) => {
      await release.promise;
      await route.fallback();
    });
    const started = page.waitForRequest("**/restore-clock/set", { timeout: 2_000 });
    try {
      await pressed.click();
      await started;
      expect(await pressed.getAttribute("aria-busy")).toBe("true");
      expect(await pressed.isDisabled()).toBe(true);
      expect(await pressed.evaluate((button) => button === document.activeElement)).toBe(true);
      const ringWidth = (button: Element) =>
        parseFloat(getComputedStyle(button, "::before").borderTopWidth);
      expect(await pressed.evaluate(ringWidth)).toBeGreaterThan(0);
      for (const button of otherButtons) {
        expect(await button.getAttribute("aria-busy")).not.toBe("true");
        expect(await button.evaluate((element: HTMLButtonElement) => element.disabled)).toBe(true);
        expect(await button.evaluate(ringWidth)).toBe(0);
      }
    } finally {
      release.resolve();
    }
    await expect
      .poll(() => page.getByRole("alert").innerText())
      .toBe(words.setReasons.synchronised);
    for (const button of [pressed, ...otherButtons]) {
      expect(await button.getAttribute("aria-busy")).not.toBe("true");
      expect(await button.isEnabled()).toBe(true);
    }
  }));

it.each([
  [words.thisDevice, "The box is already keeping time over the internet."],
  [words.confirm, "The box's time and this device's time do not match."],
])("keeps the reason for a refused %s when the next comparison has no readings", (action, reason) =>
  withPage("en-GB", async (page) => {
    await open(page, DAY_MS, { setRefusal: "synchronised" });
    await enterKey(page, KEY);
    const choose = page.getByRole("button", { name: action });
    await expect.poll(() => choose.isEnabled()).toBe(true);
    await page.route("**/restore-clock/compare*", (route) =>
      route.fulfill({ json: { result: "challenge" } }),
    );
    await choose.click();
    await expect.poll(() => page.locator("#clock-readings").isVisible()).toBe(false);
    expect(await choose.isDisabled()).toBe(true);
    expect(await page.getByRole("alert").allTextContents()).toEqual([reason]);
  }),
);

it("This device keeps nothing when the clock it set still differs (control)", () =>
  withPage("en-GB", async (page) => {
    const box = await open(page, DAY_MS, { setMovesClock: false });
    await enterKey(page, KEY);
    await expect.poll(() => page.locator("#clock-step").isVisible()).toBe(true);
    const requests: string[] = [];
    page.on("request", (request) => requests.push(new URL(request.url()).pathname));
    await page.getByRole("button", { name: words.thisDevice }).click();
    await expect.poll(() => requests.filter((path) => path.endsWith("/compare")).length).toBe(1);
    expect(requests).toContain("/restore-clock/confirm");
    expect(await page.locator("#clock-confirmed").isVisible()).toBe(false);
    expect(await page.getByRole("status").innerText()).toBe("");
    expect(box.confirmation()).toBeNull();
  }));

it("shows the reason the restore's time could not be set when known", async () => {
  for (const [options, message, sets] of [
    [
      { earliestMs: NOON_MS + DAY_MS },
      "This device's time is earlier than the time this restore chose for the new invoice series.",
      0,
    ],
    [{ setRefusal: "synchronised" }, "The box is already keeping time over the internet.", 1],
    [
      { setRefusal: "unverified" },
      "The box changed its clock but could not verify the new time.",
      1,
    ],
    [{ setRefusal: "refused" }, "The box could not set its clock from this device.", 1],
    [{ setRefusal: "other" }, "Request unsuccessful, please try again.", 1],
  ] as const) {
    await withPage("en-GB", async (page) => {
      const box = await open(page, DAY_MS, options);
      await enterKey(page, KEY);
      await expect.poll(() => page.locator("#clock-step").isVisible()).toBe(true);
      await page.getByRole("button", { name: words.thisDevice }).click();
      await expect.poll(() => page.getByRole("alert").allTextContents()).toEqual([message]);
      expect(box.sets).toHaveLength(sets);
      expect(box.confirmation()).toBeNull();
    });
  }
});

it("on the box's own screen says its time does not count", () =>
  withPage("es-ES", async (page) => {
    const box = await open(page, 0, { fromBox: true });
    const es = START_CLOCK_WAITING_WORDS["es-ES"];
    await page.getByLabel(es.keyLabel).fill(KEY);
    await page.getByRole("button", { name: es.keyContinue }).click();
    await expect.poll(() => page.getByRole("alert").isVisible()).toBe(true);
    const refusal = await page.getByRole("alert").innerText();
    expect(refusal).toBe(es.onBox);
    expect(refusal).toMatch(/^[^.]+\.$/u);
    expect(await page.locator("#clock-device").innerText()).toBe("");
    expect(await page.getByRole("button", { name: es.confirm }).isDisabled()).toBe(true);
    expect(await page.getByRole("button", { name: es.thisDevice }).isDisabled()).toBe(true);
    expect(box.sets).toEqual([]);
    expect(box.confirmation()).toBeNull();
  }));

/** The page has left for the server's `/`, its key field emptied first. */
async function leftWithKeyCleared(page: Page) {
  await expect.poll(() => page.locator("h1").innerText()).toBe("Trading");
  expect(new URL(page.url()).pathname).toBe("/pos/");
  expect(await page.evaluate(() => sessionStorage.getItem("key-at-leaving"))).toBe("");
}

it("leaves for the server once the wait ends without a confirmation, as when its time service synchronises", () =>
  withPage("en-GB", async (page) => {
    const box = await open(page, 0, { paused: true });
    await enterKey(page, KEY);
    await expect.poll(() => page.locator("#clock-step").isVisible()).toBe(true);
    const looks: string[] = [];
    page.on("request", (request) => looks.push(new URL(request.url()).pathname));
    await runUntil(page, 5_000, () => looks.filter((path) => path === "/pos/").length === 1);
    expect(await page.locator("#clock-step").isVisible()).toBe(true);
    box.control.finished = true;
    await runUntil(page, 5_000, async () => (await page.locator("h1").innerText()) === "Trading");
    await leftWithKeyCleared(page);
  }));

it("leaves for the server once the wait ends after a confirmation", () =>
  withPage("en-GB", async (page) => {
    const box = await open(page, 0, { paused: true });
    await enterKey(page, KEY);
    await expect.poll(() => page.locator("#clock-step").isVisible()).toBe(true);
    await page.getByRole("button", { name: words.confirm }).click();
    await expect.poll(() => page.locator("#clock-confirmed").isVisible()).toBe(true);
    box.control.finished = true;
    await page.clock.runFor(5_000);
    await leftWithKeyCleared(page);
  }));

it("gives up on a look that stalls and looks again, so a request hung across the restart ends nothing", () =>
  withPage("en-GB", async (page) => {
    const box = await open(page, 0, { paused: true });
    box.control.stallLooks = true;
    await page.clock.runFor(5_000);
    await expect.poll(() => box.control.stalled).toBe(1);
    box.control.stallLooks = false;
    box.control.finished = true;
    // The stalled look's deadline, then the next look.
    await page.clock.runFor(5_000);
    await runUntil(page, 5_000, async () => (await page.locator("h1").innerText()) === "Trading");
  }));
