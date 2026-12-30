import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { chromium } from "playwright";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { mkdtemp, mkdir, rm, readFile, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { afterEach, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import {
  CORE_MIGRATIONS,
  openVenueDatabase,
  readSettings,
  saveSettings,
  saveCloudVenueId,
  stampDeployment,
  withTransaction,
  withNodeTransaction,
} from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPassword } from "@waitron/identity";
import { formLine } from "./guide-pages.js";
import { recoveryApp } from "./recovery-surface.js";
import { NO_SECRETS } from "./testing/no-secrets.js";
import {
  FRESH,
  readRecoveryState,
  writeRecoveryState,
  type RecoveryState,
} from "./recovery-state.js";

import { recoveryFailureExpectedTextEs } from "./i18n/recovery-failure-expected-words.js";
import * as recoveryState from "./recovery-state.js";
import { mintMasterKey } from "./testing/master-key.js";
import { MODULES_SETTINGS } from "./modules.js";

import { NODE_MIGRATIONS, box } from "@waitron/node-db";

const NODE_ID = "99999999-9999-4999-8999-999999999999";
const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, NODE_MIGRATIONS] });
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
async function fixture(
  modules: Record<string, boolean> = {},
  state: RecoveryState = {
    ...FRESH,
    failures: 3,
    level: "recovery",
    lastErrorCode: "server.internal",
  },
  role: "sole" | "primary" | "mirror" | "fenced" = "sole",
  baseEnv: NodeJS.ProcessEnv = {},
) {
  await stampDeployment(suite.db, "preproduction");
  await seedPersons(suite.db, {
    displayName: "Administrator",
    role: "admin",
    email: "admin@example.test",
    passwordHash: hashPassword("administrator password"),
  });
  await withTransaction(suite.db, (tx) =>
    saveSettings(tx, MODULES_SETTINGS, { doc: { modules }, expectedRevision: 0, personId: null }),
  );
  const stateDir = await mkdtemp(join(tmpdir(), "recovery-safe-mode-"));
  dirs.push(stateDir);
  const venueDir = join(stateDir, "venue");
  await mkdir(venueDir);
  await suite.db.archiveTo(join(venueDir, "venue.db"));
  if (role !== "sole")
    await withNodeTransaction(suite.node, (tx) =>
      tx.insert(box).values({
        nodeId: NODE_ID,
        mode: role === "mirror" ? "mirror" : "primary",
        singletonRole: role === "primary" ? "primary" : "secondary",
        roleChangedAt: new Date("2026-10-31T00:00:00.000Z"),
      }),
    );
  await suite.node.archiveTo(join(venueDir, "node.db"));
  await writeFile(join(stateDir, "trading.env"), `WAITRON_NODE_ID=${NODE_ID}\n`);
  await writeRecoveryState(stateDir, state);
  await writeFile(join(stateDir, "waitron.log"), '{"event":"a line of the log"}\n');
  const restart = vi.fn();
  const pageFor = (state: RecoveryState) =>
    recoveryApp({
      knownSecrets: NO_SECRETS,
      state,
      logDir: stateDir,
      onRetry: async () => {},
      box: { roots: { stateDir, venueDir }, baseEnv: {} },
      failedStart: { roots: { stateDir, venueDir }, baseEnv, onFinished: restart },
      environment: { roots: { stateDir, venueDir }, baseEnv: {}, onFinished: async () => {} },
    });
  let app = pageFor(state);
  const request = async (
    body?: string,
    secure = true,
    locale = "en-GB",
    path = body === undefined ? "/?safe" : "/recovery-api/safe-mode",
  ) => {
    const socket = secure ? new TLSSocket(new Socket()) : new Socket();
    try {
      const answer = await app.request(
        `https://box.test${path}`,
        {
          headers: { Origin: "https://box.test", "Accept-Language": locale },
          ...(body === undefined ? {} : { method: "POST", body: new URLSearchParams(body) }),
        },
        { incoming: { socket } },
      );
      const html = await answer.text();
      return new Response(html.replaceAll(/\?box-language=[\w-]+(?=")/g, ""), answer);
    } finally {
      socket.destroy();
    }
  };
  return {
    stateDir,
    venueDir,
    app,
    request,
    restart,
    state,
    reopen(next: RecoveryState) {
      app = pageFor(next);
    },
  };
}
const adminForm = "choice=move&email=+ADMIN@example.test+&password=administrator+password";

it("requires the password of the active administrator named by email", async () => {
  await seedPersons(suite.db, [
    {
      displayName: "Staff",
      email: "staff@example.test",
      passwordHash: hashPassword("staff password"),
    },
    {
      displayName: "Other",
      email: "other@example.test",
      role: "admin",
      passwordHash: hashPassword("other password"),
    },
  ]);
  const f = await fixture();
  expect((await f.request("choice=move&password=administrator+password")).status).toBe(400);
  const wrong = await f.request(
    "choice=move&email=other@example.test&password=administrator+password",
  );
  expect(wrong.status).toBe(403);
  const staff = await f.request("choice=move&email=staff@example.test&password=staff+password");
  expect(staff.status).toBe(403);
  expect((await staff.text()).replaceAll("staff@example.test", "other@example.test")).toEqual(
    await wrong.text(),
  );
  expect(f.restart).not.toHaveBeenCalled();
  expect((await f.request(adminForm)).status).toBe(200);
});

it("accepts only the current venue master key on its own", async () => {
  const old = await mintMasterKey(suite.db);
  const current = await mintMasterKey(suite.db);
  const f = await fixture();
  const keyForm = (key: string) => "choice=move&masterKey=" + encodeURIComponent(key);
  expect((await f.request(keyForm(old.secret))).status).toBe(403);
  expect((await f.request(keyForm("invalid"))).status).toBe(403);
  expect(
    (await f.request(adminForm + "&masterKey=" + encodeURIComponent(current.secret))).status,
  ).toBe(400);
  expect(f.restart).not.toHaveBeenCalled();
  expect((await f.request(keyForm(current.secret))).status).toBe(200);
  expect(await readRecoveryState(f.stateDir)).toMatchObject({ level: "normal", failures: 0 });
  expect(f.restart).toHaveBeenCalledTimes(1);
});

it("switches to the key without scripts and stays there after a refusal", async () => {
  const f = await fixture();
  const first = await (await f.request()).text();
  const link = first.match(/href="([^"]+)">Use the master key</)?.[1];
  expect(link).toBeDefined();
  const page = await (
    await f.request(undefined, true, "en-GB", link!.replaceAll("&amp;", "&"))
  ).text();
  expect(page).toContain('name="masterKey"');
  expect(page).not.toContain('name="password"');
  expect(page).toContain('href="/?box-language=en-GB&amp;safe=">Use email and password');
  const refused = await (await f.request("choice=move&masterKey=bad-secret")).text();
  expect(refused).toContain('name="masterKey"');
  expect(refused).toContain("Wrong master key.");
  expect(refused).not.toContain("bad-secret");
  expect(refused).not.toContain('name="email"');
});

it("submits only a whole key from the recovery pack field", async () => {
  const ui = await mkdtemp(join(tmpdir(), "safe-ui-"));
  dirs.push(ui);
  await promisify(execFile)("pnpm", [
    "--filter",
    "@waitron/setup",
    "exec",
    "vite",
    "build",
    "--outDir",
    ui,
  ]);
  const current = await mintMasterKey(suite.db);
  const f = await fixture({}, undefined, "sole", { WAITRON_SETUP_APP_DIR: ui });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ locale: "en-GB" });
    page.setDefaultTimeout(4000);
    await page.route("https://box.test/**", async (route) => {
      const req = route.request();
      const socket = new TLSSocket(new Socket());
      try {
        const res = await f.app.request(
          req.url(),
          {
            method: req.method(),
            headers: req.headers(),
            ...(req.method() === "POST" ? { body: req.postData() ?? "" } : {}),
          },
          { incoming: { socket } },
        );
        await route.fulfill({
          status: res.status,
          headers: Object.fromEntries(res.headers),
          body: Buffer.from(await res.arrayBuffer()),
        });
      } finally {
        socket.destroy();
      }
    });
    await page.goto("https://box.test/?safe");
    await page.getByText("Use the master key").click();
    const field = page.locator("wt-master-key-input").getByLabel("Master key");
    await field.fill(current.secret);
    const hint = page.locator(".hint");
    expect(await hint.evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(
      await page
        .locator("wt-master-key-input .controls")
        .evaluate((el) => el.getBoundingClientRect().top),
    );
    const submitted = () =>
      page
        .locator("form.box-form")
        .evaluate((form) => new FormData(form as HTMLFormElement).getAll("masterKey"));
    expect(await submitted()).toEqual([current.secret]);
    await field.fill("");
    expect(await submitted()).toEqual([""]);
    await field.fill(current.secret);
    await page.getByRole("button", { name: "Start in safe mode" }).click();
    await page.getByRole("heading", { name: "The box is restarting" }).waitFor();
    expect(f.restart).toHaveBeenCalledOnce();
  } finally {
    await browser.close();
  }
}, 60000);

it.each([
  [{ is: "paired" }, true],
  [{ is: "main", backupDestination: { kind: "storage" } }, true],
  [{ is: "main", backupDestination: { kind: "cloud" } }, false],
  [{ is: "main", backupDestination: { kind: "scheduled" } }, false],
] as const)("names the live backup only when it can keep running on %j", async (place, live) => {
  const { renderSafeModeRecovery } = await import("./recovery-safe-mode.js");
  const drawn = await renderSafeModeRecovery({ locale: "en-GB", secure: true }, async () => true, {
    ...place,
    practice: false,
  });
  expect("form" in drawn && drawn.form.includes("and the live backup")).toBe(live);
});

it("opens Start in safe mode from its row, in both languages, with Cancel", async () => {
  const f = await fixture();
  for (const [locale, name, cancel] of [
    ["en-GB", "Start in safe mode", "Cancel"],
    ["es-ES", "Arrancar en modo seguro", "Cancelar"],
  ] as const) {
    const first = await (await f.request(undefined, true, locale, "/")).text();
    const row = `href="/?box-language=${locale}&amp;safe="><span><strong>${name}</strong>`;
    expect(first.indexOf(row)).toBeGreaterThan(first.indexOf('action="/recovery-api/retry"'));
    expect(first).not.toContain('action="/recovery-api/safe-mode"');
    expect(first).toContain("&amp;recover=");
    expect(first).toContain("&amp;set-up=");
    expect(first).not.toContain('name="password"');
    const body = await (await f.request(undefined, true, locale)).text();
    expect(body).toContain(`<h1>${name}</h1>`);
    expect(body).toContain(`value="move">${name}</button>`);
    expect(body).toContain("Waitron Cloud");
    expect(body).toContain('name="email"');
    expect(body).toContain('name="password"');
    expect(body).not.toContain('name="masterKey"');
    expect(body).not.toMatch(/a line of the log|server\.internal/);
    expect(body).toContain('action="/recovery-api/safe-mode"');
    expect(body).not.toContain('action="/recovery-api/retry"');
    expect(body).not.toContain('action="/recovery-api/environment/start-again"');
    const ids = [...body.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(body).toContain(`class="quiet" href="/">${cancel}</a>`);
  }
  expect(await (await f.request(adminForm, false)).text()).toContain(
    "Request unsuccessful, please try again.",
  );
  expect(f.restart).not.toHaveBeenCalled();
  const refused = await f.request("choice=move&email=admin@example.test&password=wrong");
  expect(refused.status).toBe(403);
  const refusedPage = await refused.text();
  expect(refusedPage).toContain("<h1>Start in safe mode</h1>");
  expect(refusedPage).toContain('value="admin@example.test"');
  expect(refusedPage).toContain("That email and password are not an administrator");
  expect(refusedPage).not.toMatch(/<input[^>]*aria-invalid/);
  expect(refusedPage).not.toContain('value="wrong"');
  expect(refusedPage).toMatch(/id="safe-mode-password"[^>]*autofocus/);
  expect(refusedPage).toContain('class="quiet" href="/">Cancel</a>');
  await expect(stat(join(f.stateDir, "safe-mode.json"))).rejects.toMatchObject({ code: "ENOENT" });
  expect(refusedPage).not.toContain("Some fields are not valid.");
  const environmentRefused = await f.request(
    "choice=move&email=admin@example.test&password=wrong",
    true,
    "en-GB",
    "/recovery-api/environment/start-again",
  );
  expect(environmentRefused.status).toBe(409);
  expect(await environmentRefused.text()).toContain('safe="');
  const stopped = await (await f.request("choice=keep")).text();
  expect(stopped).toContain("<h1>Waitron did not start</h1>");
  expect(stopped).toContain('safe="');
  expect(stopped).not.toContain("Nothing was changed");
  expect((await readRecoveryState(f.stateDir)).failures).toBe(3);
});
it("draws no row, and no page behind one, over HTTP", async () => {
  const f = await fixture();
  expect(await (await f.request(undefined, true)).text()).toContain(
    "Orders, kitchen, printing, cash and invoices",
  );
  const body = await (await f.request(undefined, false)).text();
  expect(body).toContain("<h1>Waitron did not start</h1>");
  expect(body).not.toContain('class="row"');
  expect(body).not.toContain('id="safe-mode-password"');
});

it.each([
  [null, true],
  ["server.boot_incomplete", true],
  ["sif.allocation_invalid", true],
  ["provisioning.schema_mismatch", false],
  ["sif.producer_changed", false],
  ["append_only.triggers_changed", false],
  ["server.config_missing", false],
  [null, false, "replaced.json"],
])("after %s, draws the row and opens its page: %s %s", async (lastErrorCode, drawn, mark = "") => {
  const f = await fixture({}, { ...FRESH, failures: 3, level: "recovery", lastErrorCode });
  if (mark) await writeFile(join(f.stateDir, mark), "{}");
  const first = await (await f.request(undefined, true, "en-GB", "/")).text();
  expect(first.includes("<strong>Start in safe mode</strong>")).toBe(drawn);
  const asked = await (await f.request()).text();
  expect(asked.includes('action="/recovery-api/safe-mode')).toBe(drawn);
  if (!drawn) {
    expect((await f.request(adminForm)).status).toBe(409);
    expect(f.restart).not.toHaveBeenCalled();
  }
});
it("neither offers nor starts safe mode when nothing can be paused", async () => {
  await seedVenue(suite.db, { name: "Main" });
  const f = await fixture({ payments: false, bookings: false });
  expect(await (await f.request()).text()).not.toContain('action="/recovery-api/safe-mode"');
  expect((await f.request(adminForm)).status).toBe(409);
  expect(f.restart).not.toHaveBeenCalled();
});

it("offers safe mode for Cloud alone without an online menu", async () => {
  await seedVenue(suite.db, { name: "Main" });
  await withTransaction(suite.db, (tx) =>
    saveCloudVenueId(tx, "0193b4cc-984a-7f73-8cab-b5373af6720f"),
  );
  const f = await fixture({ payments: false, bookings: false });
  expect(await (await f.request()).text()).toContain('action="/recovery-api/safe-mode"');
});

it("can pause everything again after a partial start fails", async () => {
  const f = await fixture();
  const file = join(f.stateDir, "safe-mode.json");
  await writeFile(file, JSON.stringify({ nodeId: NODE_ID, off: ["bookings", "orders", "cloud"] }));
  expect(await (await f.request()).text()).toContain('action="/recovery-api/safe-mode"');
  expect((await f.request(adminForm)).status).toBe(200);
  expect(JSON.parse(await readFile(file, "utf8"))).not.toHaveProperty("off");
});

it("offers safe mode even when bookings are already off", async () => {
  const f = await fixture({ bookings: false });
  expect(await (await f.request()).text()).toContain('action="/recovery-api/safe-mode"');
  expect((await f.request(adminForm)).status).toBe(200);
});
it("does not offer or run recovery on a stopped server", async () => {
  const f = await fixture(
    {},
    { ...FRESH, failures: 3, level: "recovery", refused: true, lastErrorCode: "server.internal" },
  );
  expect(await (await f.request()).text()).not.toContain('action="/recovery-api/safe-mode"');
  expect((await f.request(adminForm)).status).toBe(404);
  expect(f.restart).not.toHaveBeenCalled();
});
it.each(["sole", "primary"] as const)(
  "records a safe retry without changing settings, and restarts on a %s primary",
  async (role) => {
    const f = await fixture({ "fiscal-none": false, payments: false }, undefined, role);
    const response = await f.request(adminForm);
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).toContain("<h1>The box is restarting</h1>");
    expect(body).toContain('history.replaceState(null, "", "/")');
    expect(body).not.toContain("set aside");
    const opened = await openVenueDatabase(f.venueDir);
    try {
      expect(await readSettings(opened.venue, MODULES_SETTINGS)).toMatchObject({
        doc: { modules: { "fiscal-none": false, payments: false } },
        revision: 1,
      });
      expect(opened.venue.all(sql`select display_name from persons`)).toEqual([
        { display_name: "Administrator" },
      ]);
    } finally {
      await opened.close();
    }
    expect(await readRecoveryState(f.stateDir)).toMatchObject({
      level: "normal",
      failures: 0,
      triedAgain: true,
    });
    expect(JSON.parse(await readFile(join(f.stateDir, "safe-mode.json"), "utf8"))).toEqual({
      nodeId: NODE_ID,
      startedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    });
    expect(await (await f.request()).text()).not.toContain('action="/recovery-api/safe-mode"');
    expect(f.restart).toHaveBeenCalledTimes(1);
  },
);
it("names the failed safe start until someone presses Try again", async () => {
  const f = await fixture();
  await f.request(adminForm);
  const failedPage = async (attempt: RecoveryState) => {
    await writeRecoveryState(
      f.stateDir,
      recoveryState.afterFailure(attempt, "server.internal", new Date()),
    );
    const state = await readRecoveryState(f.stateDir);
    expect(state.level).toBe("recovery");
    f.reopen(state);
    return (await f.request(undefined, true, "en-GB", "/")).text();
  };
  const page = await failedPage(await readRecoveryState(f.stateDir));
  expect(page).toContain(formLine("Waitron did not start in safe mode either."));
  expect(page).toContain('<button type="submit">Try again</button>');
  const retry = await failedPage(
    recoveryState.retryStart("pressed")(await readRecoveryState(f.stateDir)),
  );
  expect(retry).toContain(formLine("Waitron tried again and did not start."));
  expect(retry).not.toContain("in safe mode either");
});

it("hides unreadable settings without hiding recovery or altering the database", async () => {
  const f = await fixture();
  await writeFile(join(f.venueDir, "venue.db"), "not a database");
  expect(await (await f.request()).text()).toContain("Waitron did not start");
  expect(await (await f.request()).text()).not.toContain('action="/recovery-api/safe-mode"');
  expect(await readFile(join(f.venueDir, "venue.db"), "utf8")).toBe("not a database");
});
it("does not clear failures or restart when the marker cannot be saved", async () => {
  const f = await fixture();
  await mkdir(join(f.stateDir, "safe-mode.json"));
  expect((await f.request(adminForm)).status).toBe(409);
  expect((await readRecoveryState(f.stateDir)).failures).toBe(3);
  expect(f.restart).not.toHaveBeenCalled();
});

it("keeps safe mode unavailable after a full-disk start failure", async () => {
  const f = await fixture(
    {},
    { ...FRESH, failures: 3, level: "recovery", lastErrorCode: "storage.disk_full" },
  );
  expect(await (await f.request()).text()).not.toContain('action="/recovery-api/safe-mode"');
  expect((await f.request(adminForm)).status).toBe(409);
  expect((await readRecoveryState(f.stateDir)).failures).toBe(3);
  expect(f.restart).not.toHaveBeenCalled();
});

it.each(["mirror", "fenced"] as const)(
  "hides and refuses the recovery write on a %s box",
  async (role) => {
    const f = await fixture({}, undefined, role);
    expect(await (await f.request()).text()).not.toContain('action="/recovery-api/safe-mode"');
    expect((await f.request(adminForm)).status).toBe(409);
    expect((await readRecoveryState(f.stateDir)).failures).toBe(3);
    expect(f.restart).not.toHaveBeenCalled();
  },
);
it("does not create a missing node database while checking or refusing recovery", async () => {
  const f = await fixture();
  await rm(join(f.venueDir, "node.db"));
  expect(await (await f.request()).text()).not.toContain('action="/recovery-api/safe-mode"');
  const response = await f.request(adminForm);
  expect(response.status).toBe(409);
  expect(await response.text()).toContain("This choice is no longer offered. Nothing was changed.");
  await expect(stat(join(f.venueDir, "node.db"))).rejects.toMatchObject({ code: "ENOENT" });
  expect(f.restart).not.toHaveBeenCalled();
});

it("undoes safe mode and explains the failure when the failed-start count cannot clear", async () => {
  const f = await fixture();
  const write = vi
    .spyOn(recoveryState, "writeRecoveryState")
    .mockRejectedValueOnce(new Error("counter write failed"));
  try {
    const response = await f.request(adminForm);
    expect(response.status).toBe(409);
    const html = await response.text();
    // The line sits 12 px above Try again only while the button is the form's own child.
    const tryAgain = '<form method="post" action="/recovery-api/retry" class="box-form">\n<button';
    for (const words of [
      "Request unsuccessful, please try again.",
      recoveryFailureExpectedTextEs.safeMode,
    ])
      expect(html).toContain(`${formLine(words)}${tryAgain}`);
    const opened = await openVenueDatabase(f.venueDir);
    try {
      expect((await readSettings(opened.venue, MODULES_SETTINGS)).doc.modules).toEqual({});
      await expect(stat(join(f.stateDir, "safe-mode.json"))).rejects.toMatchObject({
        code: "ENOENT",
      });
    } finally {
      await opened.close();
    }
    expect((await readRecoveryState(f.stateDir)).failures).toBe(3);
    expect(f.restart).not.toHaveBeenCalled();
  } finally {
    write.mockRestore();
  }
});
it("keeps the previous paused parts if the counter write fails", async () => {
  const f = await fixture();
  const file = join(f.stateDir, "safe-mode.json");
  const saved = { nodeId: NODE_ID, off: ["bookings"] };
  await writeFile(file, JSON.stringify(saved));
  using write = vi
    .spyOn(recoveryState, "writeRecoveryState")
    .mockRejectedValueOnce(new Error("counter write failed"));
  expect((await f.request(adminForm)).status).toBe(409);
  expect(write).toHaveBeenCalledOnce();
  expect(JSON.parse(await readFile(file, "utf8"))).toEqual(saved);
  expect(f.restart).not.toHaveBeenCalled();
});
it("only reads the marker when showing the choice", async () => {
  const f = await fixture();
  const file = join(f.stateDir, "safe-mode.json");
  const marker = JSON.stringify({ nodeId: "another-box" });
  await writeFile(file, marker);
  expect(await (await f.request()).text()).toContain('action="/recovery-api/safe-mode"');
  expect(await readFile(file, "utf8")).toBe(marker);
});
