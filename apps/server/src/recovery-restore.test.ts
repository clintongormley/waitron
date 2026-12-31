import { authorityKey, makeMasterKey } from "@waitron/credentials";
import { encodeMasterKeyCode } from "@waitron/shared";
import { chromium } from "playwright";
import { dirname, join } from "node:path";
import { BOX_LEAF_HOSTNAMES } from "./box-name.js";
import { runEntry } from "./node-entry.js";
import { loadBoxEnv } from "./box-env.js";
import { withRecoveryLock } from "./recovery-lock.js";
import { startServer } from "./boot.js";
import { ensureBoxSecrets } from "./box-secrets.js";
import { copyMigrationsRoot } from "./testing/boot-harness.js";
import { retainHttpListener } from "./testing/retained-http-listener.js";
import { adoptRetainedListeners } from "./testing/retained-http-adoption.mjs";
import { Agent } from "undici";
import { Hono } from "hono";
import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { afterEach, expect, it, vi } from "vitest";
import { hashPassword } from "@waitron/identity";
import { formLine } from "./guide-pages.js";
import { recoveryApp } from "./recovery-surface.js";
import { NO_SECRETS } from "./testing/no-secrets.js";
import { FRESH, readRecoveryState, writeRecoveryState } from "./recovery-state.js";
import { publishRestoreFlow } from "./restore-flow.js";
import { START_FAILURE_CAUSE_WORDS, START_FAILURE_FRAME_WORDS } from "./i18n/start-failure-page.js";
import { RESTORE_DISCARD_WORDS } from "./i18n/recovery-actions.js";
import { recoveryFailureExpectedTextEs } from "./i18n/recovery-failure-expected-words.js";
import type { Logger } from "./logger.js";

const files = vi.hoisted(() => ({ lstat: vi.fn() }));
vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  files.lstat.mockImplementation(real.lstat);
  return { ...real, lstat: files.lstat };
});

const password = "the backup administrator password";
const hashes = [hashPassword(password)];
const dirs: string[] = [];
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
async function fixture(
  phase: "staged" | "placing" | "first-start" | "unreadable",
  log?: Logger,
  lastErrorCode = "restore.flow_unreadable",
  emergencyRestore = false,
  version?: string,
) {
  const stateDir = await mkdtemp(join(tmpdir(), "restore-discard-"));
  dirs.push(stateDir);
  const venueDir = join(stateDir, "venue");
  await mkdir(venueDir);
  await mkdir(join(stateDir, "tls"));
  await writeFile(join(stateDir, "tls/ca.crt"), "trusted CA");
  await writeFile(join(venueDir, "venue.db"), "destination database");
  await writeFile(join(stateDir, "trading.env"), "destination identity");
  await writeFile(join(stateDir, "secrets.env"), "destination secrets");
  await publishRestoreFlow(
    stateDir,
    {
      version: 1,
      phase: phase === "unreadable" ? "staged" : phase,
      request: {
        version: 1,
        environment: "preproduction",
        ...(emergencyRestore && { kind: "stream", emergencyRestore }),
      },
    },
    async (dir) => {
      await writeFile(
        join(dir, "admin-verifiers"),
        JSON.stringify(emergencyRestore ? [] : hashes),
        { mode: 0o600 },
      );
    },
  );
  if (phase === "unreadable")
    await writeFile(join(stateDir, "flows/restore/record.json"), "broken");
  const state = {
    ...FRESH,
    level: "recovery" as const,
    lastErrorCode,
    ...(version && { version }),
  };
  await writeRecoveryState(stateDir, state);
  const onRetry = vi.fn(() => Promise.resolve());
  const app = recoveryApp({
    knownSecrets: NO_SECRETS,
    state,
    logDir: stateDir,
    ...(emergencyRestore || lastErrorCode === "storage.disk_full"
      ? { box: { roots: { stateDir, venueDir }, baseEnv: {} } }
      : {}),
    onRetry,
    ...(log === undefined ? {} : { log }),
    restore: {
      roots: { stateDir, venueDir },
      onFinished: async () => {},
    },
  });
  const request = async (
    path: string,
    body?: string,
    locale = "en-GB",
    secure = true,
    target: Hono = app,
    accept = "*/*",
  ) => {
    const socket = secure ? new TLSSocket(new Socket()) : new Socket();
    try {
      return await target.request(
        `https://box.test${path}`,
        {
          headers: { Origin: "https://box.test", "Accept-Language": locale, Accept: accept },
          ...(body === undefined ? {} : { method: "POST", body: new URLSearchParams(body) }),
        },
        { incoming: { socket } },
      );
    } finally {
      socket.destroy();
    }
  };
  const discard = () =>
    request(
      "/recovery-api/restore/discard",
      new URLSearchParams({ choice: "move", password }).toString(),
    );
  return { stateDir, venueDir, request, discard, onRetry, app };
}
it.each(["provisioning.database_ahead", "server.unreleased_build"])(
  "shows another box without retrying a saved emergency restore held by %s",
  async (code) => {
    vi.stubGlobal("__WAITRON_RELEASE_VERSION__", { version: "1.2.2" });
    try {
      const f = await fixture("placing", undefined, code, true, "1.2.2");
      const stop = f.app.startRetry();
      try {
        const html = await (await f.request("/")).text();
        expect.soft(html).toContain("<h2>Recover the restaurant on another box</h2>");
        expect(html).not.toContain("This restaurant now sells on another box");
        expect(html).not.toContain(">Try again</button>");
        expect((await f.request("/recovery-api/retry", "")).status).toBe(409);
        expect((await f.discard()).status).toBe(409);
      } finally {
        stop();
      }
    } finally {
      vi.unstubAllGlobals();
    }
  },
);
it.each([
  ["staged", "storage.disk_full"],
  ["placing", "storage.disk_full"],
  ["placing", "restore.archive_resource_limit"],
  ["placing", "unknown.failure"],
] as const)("keeps a saved emergency restore retrying during %s after %s", async (phase, code) => {
  const f = await fixture(phase, undefined, code, true);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const stop = f.app.startRetry();
  try {
    vi.advanceTimersByTime(299_000);
    expect((await f.request("/recovery-api/status")).status).toBe(200);
    const html = await (await f.request("/?setup")).text();
    if (code === "unknown.failure") {
      expect.soft(html).toContain("<h1>Recovering from backup did not finish</h1>");
    } else {
      expect.soft(html).toContain("disk is full</h1>");
      expect.soft(html).toContain("Recovering from backup did not finish.");
      expect.soft(html).toContain("Other files");
    }
    expect(html).toContain("Technical details");
    expect(html).toContain(">Try again</button>");
    expect.soft(html).toContain("How to set up Waitron");
    expect
      .soft(html)
      .toMatch(/Try again<\/button>[^]*<h2>Recover the restaurant on another box<\/h2>/);
    expect(html).not.toContain("Save a backup");
    expect(html.match(/<form /g)).toHaveLength(1);
    expect(await (await f.request("/?report")).text()).toContain("/recovery-api/report");
    expect((await f.request("/recovery-api/report")).status).toBe(200);
    expect((await f.discard()).status).toBe(409);
    if (phase === "placing") {
      expect((await f.request("/recovery-api/retry", "")).status).toBe(200);
    }
    vi.advanceTimersByTime(1000);
    expect(f.onRetry).toHaveBeenCalledExactlyOnceWith(
      phase === "placing" ? "pressed" : "automatic",
    );
  } finally {
    stop();
  }
});

it("keeps the stopped page for an ordinary restore with unreadable credentials", async () => {
  const f = await fixture("staged");
  await writeFile(join(f.stateDir, "flows/restore/admin-verifiers"), "broken");
  const stop = f.app.startRetry();
  try {
    expect(await (await f.request("/")).text()).toContain(
      "<h1>Recovering from backup did not finish</h1>",
    );
  } finally {
    stop();
  }
});

it("starts five fresh minutes after Stop cancels a discard", async () => {
  const f = await fixture("staged");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  f.app.startRetry();
  vi.advanceTimersByTime(299_999);
  expect((await f.request("/recovery-api/restore/discard", "choice=keep")).status).toBe(200);
  vi.advanceTimersByTime(299_999);
  expect(f.onRetry).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(f.onRetry).toHaveBeenCalledOnce();
});
it("offers the discard form for unreadable state in both languages, with a safe Stop", async () => {
  const f = await fixture("unreadable");
  for (const locale of ["en-GB", "es-ES"] as const) {
    const { move: action, stop } = RESTORE_DISCARD_WORDS[locale];
    const first = await (await f.request("/", undefined, locale)).text();
    expect(first).toContain(`&amp;discard="><span><strong>${action}</strong>`);
    expect(first).not.toContain('name="password"');
    const body = await (await f.request("/?discard", undefined, locale)).text();
    expect(body).toContain(`<h1>${action}</h1>`);
    expect(body).toContain(`>${action}</button>`);
    expect(body).toContain(`formnovalidate autofocus>${stop}</button>`);
    expect(body).toContain('name="password"');
    expect(body).toContain(`action="/recovery-api/restore/discard?box-language=${locale}"`);
    const plain = await (await f.request("/?discard", undefined, locale, false)).text();
    expect(plain).not.toMatch(/name="password"|class="row"/);
  }
});
it.each([
  ["staged", "dataKept", START_FAILURE_FRAME_WORDS["es-ES"].dataKept],
  ["placing", "dataLost", RESTORE_DISCARD_WORDS["es-ES"].after],
] as const)(
  "never calls the box a till on the Spanish %s discard page and answer",
  async (phase, row, detail) => {
    const f = await fixture(phase);
    expect(await (await f.request("/", undefined, "es-ES")).text()).toContain(
      START_FAILURE_FRAME_WORDS["es-ES"][row],
    );
    const page = await (await f.request("/?discard", undefined, "es-ES")).text();
    expect(page).toContain(`<p>${detail}</p>`);
    expect(page).not.toMatch(/\bcaja\b/i);
    const answer = await (
      await f.request(
        "/recovery-api/restore/discard",
        new URLSearchParams({ choice: "move", password }).toString(),
        "es-ES",
      )
    ).text();
    expect(answer).toContain(START_FAILURE_CAUSE_WORDS["es-ES"].restartTitle);
    expect(answer).not.toMatch(/\bcaja\b/i);
  },
);
it("preserves destination data before copying, puts its identity back and ends the request", async () => {
  const f = await fixture("staged");
  await rm(join(f.stateDir, "trading.env"));
  await writeFile(join(f.stateDir, "trading.env.replaced"), "destination identity");
  expect((await f.discard()).status).toBe(200);
  expect(await readFile(join(f.venueDir, "venue.db"), "utf8")).toBe("destination database");
  expect(await readFile(join(f.stateDir, "trading.env"), "utf8")).toBe("destination identity");
  expect(await readFile(join(f.stateDir, "secrets.env"), "utf8")).toBe("destination secrets");
  await expect(stat(join(f.stateDir, "flows/restore"))).rejects.toMatchObject({ code: "ENOENT" });
});
it("keeps the restore waiting when the identity check fails for a reason other than a missing file", async () => {
  const log = vi.fn();
  const f = await fixture("staged", log);
  const identity = join(f.stateDir, "trading.env");
  await rm(identity);
  await writeFile(join(f.stateDir, "trading.env.replaced"), "destination identity");
  const real = files.lstat.getMockImplementation()!;
  files.lstat.mockImplementation(async (...args: unknown[]) => {
    if (args[0] === identity)
      throw Object.assign(new Error("permission denied"), { code: "EACCES" });
    return real(...args);
  });
  let answer: Response;
  try {
    answer = await f.discard();
  } finally {
    files.lstat.mockImplementation(real);
  }
  expect(answer.status).toBe(409);
  const html = await answer.text();
  expect(html).toContain(
    formLine("The recovery could not be discarded completely. The box remains stopped."),
  );
  expect(html).toContain(formLine(recoveryFailureExpectedTextEs.restoreDiscard));
  expect(log).toHaveBeenCalledWith("warn", "recovery.restore_discard_move_failed", {
    errorCode: null,
    errno: "EACCES",
    reason: null,
  });
  expect(await readFile(join(f.stateDir, "trading.env.replaced"), "utf8")).toBe(
    "destination identity",
  );
  expect(await readFile(join(f.stateDir, "flows/restore/admin-verifiers"), "utf8")).toBe(
    JSON.stringify(hashes),
  );
  expect((await f.discard()).status).toBe(200);
  expect(await readFile(identity, "utf8")).toBe("destination identity");
});
it.each(["placing", "first-start", "unreadable"] as const)(
  "removes partial databases and configuration at %s, keeping trusted TLS",
  async (phase) => {
    const f = await fixture(phase);
    await mkdir(join(f.stateDir, "flows/setup"), { recursive: true });
    for (const name of [
      "trading.env.replaced",
      "backup.env",
      "backup-room-note.json",
      "flows/setup/operation.json",
    ]) {
      await mkdir(dirname(join(f.stateDir, name)), { recursive: true });
      await writeFile(join(f.stateDir, name), "partial");
    }
    for (const name of ["node.db", "venue.db.incoming", "venue.db-wal", "node.db-shm"])
      await writeFile(join(f.venueDir, name), "partial");
    await mkdir(join(f.venueDir, ".venue.db-litestream"));
    const page = await (await f.request("/?discard")).text();
    expect(page).toContain("All data on this box will be lost. The box then opens setup");
    const answer = await f.discard();
    expect(answer.status).toBe(200);
    expect(await answer.text()).toContain("<h1>The box is restarting</h1>");
    expect(await readdir(f.venueDir)).toEqual(["venue.lock"]);
    for (const name of [
      "trading.env",
      "trading.env.replaced",
      "secrets.env",
      "backup.env",
      "backup-room-note.json",
      "flows/setup/operation.json",
      "flows/restore",
    ])
      await expect(stat(join(f.stateDir, name)), name).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(join(f.stateDir, "tls/ca.crt"), "utf8")).toBe("trusted CA");
    expect((await readRecoveryState(f.stateDir)).level).toBe("normal");
  },
);
it("keeps a failed cleanup blocking and can try the same discard again", async () => {
  const f = await fixture("placing");
  await rm(join(f.venueDir, "venue.db"));
  await mkdir(join(f.venueDir, "venue.db"));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  f.app.startRetry();
  expect((await f.discard()).status).toBe(409);
  await f.request("/");
  vi.advanceTimersByTime(300_000);
  expect(f.onRetry).not.toHaveBeenCalled();
  expect(await readFile(join(f.stateDir, "flows/restore/admin-verifiers"), "utf8")).toBe(
    JSON.stringify(hashes),
  );
  await rm(join(f.venueDir, "venue.db"), { recursive: true });
  expect((await f.discard()).status).toBe(200);
});

it("sets up again after a box with its own identity throws away a placed restore", async () => {
  const f = await fixture("placing");
  await writeFile(join(f.stateDir, "trading.env.replaced"), "WAITRON_NODE_ID=old-box\n");
  await rm(join(f.stateDir, "tls"), { recursive: true });
  await rm(join(f.stateDir, "secrets.env"));
  await ensureBoxSecrets({
    stateDir: f.stateDir,
    hostnames: BOX_LEAF_HOSTNAMES,
    listIpv4: () => [],
    now: () => new Date(),
  });
  const ca = await readFile(join(f.stateDir, "tls/ca.crt"));
  await mkdir(join(f.venueDir, ".venue.db-replaced-failed-move"));
  await writeFile(
    join(f.venueDir, ".venue.db-replaced-failed-move/venue.db"),
    "old database left by failed move",
  );
  expect((await f.discard()).status).toBe(200);
  const migrationsRoot = join(f.stateDir, "test-migrations");
  await copyMigrationsRoot(migrationsRoot);
  const held = await retainHttpListener();
  const adoption = adoptRetainedListeners([held]);
  const agent = new Agent({ connect: { ca } });
  let server: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    const baseEnv = {
      WAITRON_STATE_DIR: f.stateDir,
      WAITRON_VENUE_DIR: f.venueDir,
      WAITRON_HTTP_HOST: "127.0.0.1",
      WAITRON_HTTP_PORT: String(held.port),
      WAITRON_HTTP_LANDING_PORT: "0",
      WAITRON_MIGRATIONS_DIR: migrationsRoot,
      WAITRON_MANAGEMENT_RP_ID: "localhost",
      WAITRON_MANAGEMENT_ORIGIN: "https://localhost",
    };
    await runEntry({
      stateDir: f.stateDir,
      venueDir: f.venueDir,
      args: [],
      spareBytes: 0,
      baseEnv,
      loadBoxEnv,
      readRecoveryState,
      writeRecoveryState,
      withRecoveryLock,
      startServer: async (env, base) => {
        server = await startServer(env, base);
        return server;
      },
      serveStartClockWaiting: () => Promise.reject(new Error("no restore waits here")),
      serveRecovery: async () => {
        throw new Error("discarded restore still blocks setup");
      },
      scheduleStayedUp: () => {},
      installShutdownHandlers: () => {},
      log: () => {},
    });
    await adoption.bound;
    const answer = await fetch(`https://127.0.0.1:${held.port}/setup-api/status`, {
      dispatcher: agent,
    } as RequestInit);
    expect(answer.status).toBe(200);
    expect(await answer.json()).toMatchObject({ provisioned: false, needs: ["venue"] });
    expect(await readFile(join(f.stateDir, "tls/ca.crt"))).toEqual(ca);
  } finally {
    adoption.restore();
    await agent.close();
    await server?.close();
    if (held.server.listening) await held.close();
  }
}, 60_000);

it("keeps the recovery page usable when the restore folder cannot be read", async () => {
  const f = await fixture("unreadable");
  await rm(join(f.stateDir, "flows/restore"), { recursive: true });
  await writeFile(join(f.stateDir, "flows/restore"), "not a folder");
  const answer = await f.request("/");
  expect(answer.status).toBe(200);
  const body = await answer.text();
  expect(await (await f.request("/recovery-api/report")).text()).toContain(
    "restore.flow_unreadable",
  );
  expect(body).toContain("<h1>Recovering from backup did not finish</h1>");
  expect(body).toContain("This box cannot be used.");
  expect(body).not.toContain("<form");
});

it("Discard accepts only the staged master key as an alternative to a backup administrator password", async () => {
  const f = await fixture("staged");
  const post = (key: Uint8Array, extra = "") =>
    f.request(
      "/recovery-api/restore/discard",
      new URLSearchParams({ choice: "move", masterKey: encodeMasterKeyCode(key) }).toString() +
        extra,
    );
  const key = makeMasterKey();
  const form = async (suffix = "") => (await f.request("/?discard" + suffix)).text();
  expect(await form()).not.toContain("Use the master key");
  expect((await post(key)).status).toBe(403);
  const file = join(f.stateDir, "flows/restore/node-key");
  await writeFile(file, authorityKey(key).toString("hex"));
  expect(await form()).toContain("Administrator password from the backup");
  expect(await form()).toContain("Use the master key");
  expect(await form("&key")).toContain('name="masterKey"');
  expect(await form("&key")).toContain("Use an administrator password from the backup");
  expect(await form("&key")).not.toContain('name="password"');
  expect((await post(key, "&password=other")).status).toBe(400);
  const wrong = await post(makeMasterKey());
  expect(wrong.status).toBe(403);
  expect(await wrong.text()).toContain('name="masterKey"');
  expect(await readFile(file, "utf8")).toBe(authorityKey(key).toString("hex"));
  expect((await post(key)).status).toBe(200);
  await expect(stat(file)).rejects.toMatchObject({ code: "ENOENT" });
});
it("refuses to discard with a wrong password and keeps the database and request", async () => {
  const f = await fixture("placing");
  const record = await readFile(join(f.stateDir, "flows/restore/record.json"));
  const answer = await f.request("/recovery-api/restore/discard", "choice=move&password=wrong");
  expect(answer.status).toBe(403);
  const html = await answer.text();
  expect(html).toContain(
    'id="environment-password-error">This is not an administrator password from the backup.</p>',
  );
  expect(html).toContain('value="keep" formnovalidate');
  expect(html).not.toContain("Some fields are not valid.");
  expect(await readFile(join(f.venueDir, "venue.db"), "utf8")).toBe("destination database");
  expect(await readFile(join(f.stateDir, "flows/restore/record.json"))).toEqual(record);
});

it("keeps the start identifier when Try again restarts an emergency restore", async () => {
  const f = await fixture("placing", undefined, "storage.disk_full", true);
  const stop = f.app.startRetry();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.route("https://box.test/**", async (route) => {
      const request = route.request();
      const response = await f.request(
        new URL(request.url()).pathname,
        request.method() === "POST" ? (request.postData() ?? "") : undefined,
        "en-GB",
        true,
        f.app,
        request.headers().accept,
      );
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
      });
    });
    await page.goto("https://box.test/");
    const mark = page.locator('meta[name="waitron-start"]');
    const before = await mark.getAttribute("content");
    expect(before).toBeTruthy();
    await page.getByRole("button", { name: "Try again" }).click();
    await page.getByRole("heading", { name: "The box is restarting" }).waitFor();
    await vi.waitFor(() => expect(f.onRetry).toHaveBeenCalledWith("pressed"));
    expect(await mark.count()).toBe(1);
    expect(await mark.getAttribute("content")).toBe(before);
  } finally {
    stop();
    await browser.close();
  }
});

it("shows a destructive restore discard in red with an outlined Stop", async () => {
  const f = await fixture("placing");
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      colorScheme: "light",
    });
    await page.setContent(await (await f.request("/?discard")).text());
    await page.evaluate(() =>
      document.addEventListener("submit", (event) => {
        event.preventDefault();
        document.title = (event.submitter as HTMLButtonElement).value;
      }),
    );
    const passwordField = page.getByLabel("Administrator password");
    const spacing = await passwordField.evaluate((element: HTMLInputElement) => {
      const field = element.getBoundingClientRect();
      const label = element.labels![0]!.getBoundingClientRect();
      const stop = element.form!.querySelector('button[value="keep"]')!.getBoundingClientRect();
      return { labelInset: label.top - field.top, toStop: stop.top - field.bottom };
    });
    expect.soft(spacing).toEqual({ labelInset: 8, toStop: 25 });
    await passwordField.press("Enter");
    expect.soft(await page.title()).toBe("keep");
    expect
      .soft(
        await page
          .locator('button[value="keep"]')
          .evaluate((node) => getComputedStyle(node.parentElement!).gap),
      )
      .toBe("12px");
    const discard = page.getByRole("button", { name: "Discard this recovery" });
    const stop = page.getByRole("button", { name: "Stop" });
    expect
      .soft(await discard.evaluate((node) => getComputedStyle(node).backgroundColor))
      .toBe("rgb(179, 38, 30)");
    expect(
      await discard.evaluate((node) => {
        let submitted = false;
        node.closest("form")!.onsubmit = () => {
          submitted = true;
          return false;
        };
        (node as HTMLButtonElement).click();
        return submitted;
      }),
    ).toBe(true);
    expect(await discard.isDisabled()).toBe(true);
    expect(await stop.isEnabled()).toBe(true);
    expect(await page.locator('input[type="password"]:focus[aria-invalid=true]').count()).toBe(1);
    await page.locator('input[type="password"]').fill("pw");
    expect(await discard.isEnabled()).toBe(true);
    const wrong = await f.request("/recovery-api/restore/discard", "choice=move&password=wrong");
    await page.setContent(await wrong.text());
    expect(await page.locator("#environment-password-error").count()).toBe(1);
    await discard.click();
    expect(await page.locator("#environment-password-error, input[aria-describedby]").count()).toBe(
      0,
    );
    expect(
      await page
        .locator("label[for]")
        .first()
        .evaluate((node) => getComputedStyle(node).color),
    ).toBe("rgb(179, 38, 30)");
    expect(await stop.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe(
      "rgb(255, 255, 255)",
    );
  } finally {
    await browser.close();
  }
});

it("refreshes disk sizes after a partial discard removes the database", async () => {
  const f = await fixture("placing", undefined, "storage.disk_full");
  const db = join(f.venueDir, "venue.db");
  await writeFile(db, Buffer.alloc(25000));
  await mkdir(join(f.stateDir, "flows/setup/operation.json"), { recursive: true });
  const sizes = async () => (await (await f.request("/")).text()).split("data and photos</dt>")[1];
  expect(await sizes()).toMatch(/^<dd>25 kB/);
  expect((await f.discard()).status).toBe(409);
  await expect(stat(db)).rejects.toMatchObject({ code: "ENOENT" });
  expect(await sizes()).toBeUndefined();
});
