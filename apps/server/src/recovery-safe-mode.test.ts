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
  stampDeployment,
  withTransaction,
  withNodeTransaction,
} from "@waitron/db";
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
) {
  await stampDeployment(suite.db, "preproduction");
  await seedPersons(suite.db, {
    displayName: "Administrator",
    role: "admin",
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
      failedStart: { roots: { stateDir, venueDir }, baseEnv: {}, onFinished: restart },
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
    request,
    restart,
    state,
    reopen(next: RecoveryState) {
      app = pageFor(next);
    },
  };
}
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
    expect(body).not.toMatch(/a line of the log|server\.internal/);
    expect(body).toContain('action="/recovery-api/safe-mode"');
    expect(body).not.toContain('action="/recovery-api/retry"');
    expect(body).not.toContain('action="/recovery-api/environment/start-again"');
    const ids = [...body.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(body).toContain(`class="quiet" href="/">${cancel}</a>`);
  }
  expect(
    await (await f.request("choice=move&password=administrator+password", false)).text(),
  ).toContain("Request unsuccessful, please try again.");
  expect(f.restart).not.toHaveBeenCalled();
  const refused = await f.request("choice=move&password=wrong");
  expect(refused.status).toBe(403);
  const refusedPage = await refused.text();
  expect(refusedPage).toContain("<h1>Start in safe mode</h1>");
  expect(refusedPage).toContain('id="safe-mode-password-error"');
  expect(refusedPage).toMatch(/id="safe-mode-password"[^>]*autofocus/);
  expect(refusedPage).toContain('class="quiet" href="/">Cancel</a>');
  await expect(stat(join(f.stateDir, "safe-mode.json"))).rejects.toMatchObject({ code: "ENOENT" });
  expect(refusedPage).not.toContain("Some fields are not valid.");
  const environmentRefused = await f.request(
    "choice=move&password=wrong",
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
    expect((await f.request("choice=move&password=administrator+password")).status).toBe(409);
    expect(f.restart).not.toHaveBeenCalled();
  }
});
it("offers safe mode even when bookings are already off", async () => {
  const f = await fixture({ bookings: false });
  expect(await (await f.request()).text()).toContain('action="/recovery-api/safe-mode"');
  expect((await f.request("choice=move&password=administrator+password")).status).toBe(200);
});
it("does not offer or run recovery on a stopped server", async () => {
  const f = await fixture(
    {},
    { ...FRESH, failures: 3, level: "recovery", refused: true, lastErrorCode: "server.internal" },
  );
  expect(await (await f.request()).text()).not.toContain('action="/recovery-api/safe-mode"');
  expect((await f.request("choice=move&password=administrator+password")).status).toBe(404);
  expect(f.restart).not.toHaveBeenCalled();
});
it.each(["sole", "primary"] as const)(
  "records a safe retry without changing settings, and restarts on a %s primary",
  async (role) => {
    const f = await fixture({ "fiscal-none": false, payments: false }, undefined, role);
    const response = await f.request("choice=move&password=administrator+password");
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
  await f.request("choice=move&password=administrator+password");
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
  expect(page).toContain('class="secondary">Try again');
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
  expect((await f.request("choice=move&password=administrator+password")).status).toBe(409);
  expect((await readRecoveryState(f.stateDir)).failures).toBe(3);
  expect(f.restart).not.toHaveBeenCalled();
});

it("keeps safe mode unavailable after a full-disk start failure", async () => {
  const f = await fixture(
    {},
    { ...FRESH, failures: 3, level: "recovery", lastErrorCode: "storage.disk_full" },
  );
  expect(await (await f.request()).text()).not.toContain('action="/recovery-api/safe-mode"');
  expect((await f.request("choice=move&password=administrator+password")).status).toBe(409);
  expect((await readRecoveryState(f.stateDir)).failures).toBe(3);
  expect(f.restart).not.toHaveBeenCalled();
});

it.each(["mirror", "fenced"] as const)(
  "hides and refuses the recovery write on a %s box",
  async (role) => {
    const f = await fixture({}, undefined, role);
    expect(await (await f.request()).text()).not.toContain('action="/recovery-api/safe-mode"');
    expect((await f.request("choice=move&password=administrator+password")).status).toBe(409);
    expect((await readRecoveryState(f.stateDir)).failures).toBe(3);
    expect(f.restart).not.toHaveBeenCalled();
  },
);
it("does not create a missing node database while checking or refusing recovery", async () => {
  const f = await fixture();
  await rm(join(f.venueDir, "node.db"));
  expect(await (await f.request()).text()).not.toContain('action="/recovery-api/safe-mode"');
  const response = await f.request("choice=move&password=administrator+password");
  expect(response.status).toBe(409);
  expect(await response.text()).toContain("This recovery action is not available.");
  await expect(stat(join(f.venueDir, "node.db"))).rejects.toMatchObject({ code: "ENOENT" });
  expect(f.restart).not.toHaveBeenCalled();
});

it("explains an incomplete recovery when safe mode is saved but the failed-start count cannot clear", async () => {
  const f = await fixture();
  const write = vi
    .spyOn(recoveryState, "writeRecoveryState")
    .mockRejectedValueOnce(new Error("counter write failed"));
  try {
    const response = await f.request("choice=move&password=administrator+password");
    expect(response.status).toBe(409);
    const html = await response.text();
    // The line sits 12 px above Try again only while the button is the form's own child.
    const tryAgain = '<form method="post" action="/recovery-api/retry" class="box-form">\n<button';
    for (const words of [
      "Safe mode could not start. Waitron has not restarted.",
      recoveryFailureExpectedTextEs.safeMode,
    ])
      expect(html).toContain(`${formLine(words)}${tryAgain}`);
    const opened = await openVenueDatabase(f.venueDir);
    try {
      expect((await readSettings(opened.venue, MODULES_SETTINGS)).doc.modules).toEqual({});
      expect(JSON.parse(await readFile(join(f.stateDir, "safe-mode.json"), "utf8")).nodeId).toBe(
        NODE_ID,
      );
    } finally {
      await opened.close();
    }
    expect((await readRecoveryState(f.stateDir)).failures).toBe(3);
    expect(f.restart).not.toHaveBeenCalled();
  } finally {
    write.mockRestore();
  }
});
it("only reads the marker when showing the choice", async () => {
  const f = await fixture();
  const file = join(f.stateDir, "safe-mode.json");
  const marker = JSON.stringify({ nodeId: "another-box" });
  await writeFile(file, marker);
  expect(await (await f.request()).text()).toContain('action="/recovery-api/safe-mode"');
  expect(await readFile(file, "utf8")).toBe(marker);
});
