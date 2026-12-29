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
import { BOOKINGS_RECOVERY_WORDS } from "./i18n/recovery-actions.js";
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
  const stateDir = await mkdtemp(join(tmpdir(), "recovery-bookings-"));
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
  const app = recoveryApp({
    knownSecrets: NO_SECRETS,
    state,
    logDir: stateDir,
    onRetry: async () => {},
    box: { roots: { stateDir, venueDir }, baseEnv: {} },
    failedStart: { roots: { stateDir, venueDir }, baseEnv: {}, onFinished: restart },
    environment: { roots: { stateDir, venueDir }, baseEnv: {}, onFinished: async () => {} },
  });
  const request = async (
    body?: string,
    secure = true,
    locale = "en-GB",
    path = body === undefined ? "/?bookings" : "/recovery-api/bookings/off",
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
  return { stateDir, venueDir, request, restart, state };
}
it("opens Start without bookings from its row, in both languages, with Stop", async () => {
  const f = await fixture();
  for (const [locale, name, action] of [
    ["en-GB", "Start without bookings", "Switch Bookings off and start again"],
    ["es-ES", "Arrancar sin reservas", BOOKINGS_RECOVERY_WORDS["es-ES"].move],
  ] as const) {
    const first = await (await f.request(undefined, true, locale, "/")).text();
    const row = `href="/?box-language=${locale}&amp;bookings="><span><strong>${name}</strong>`;
    expect(first.indexOf(row)).toBeGreaterThan(first.indexOf('action="/recovery-api/retry"'));
    expect(first).not.toContain('action="/recovery-api/bookings/off"');
    expect(first).toContain("&amp;recover=");
    expect(first).toContain("&amp;set-up=");
    expect(first).not.toContain('name="password"');
    const body = await (await f.request(undefined, true, locale)).text();
    expect(body).toContain(`<h1>${name}</h1>`);
    expect(body).toContain(action);
    expect(body).not.toMatch(/a line of the log|server\.internal/);
    expect(body).toContain('action="/recovery-api/bookings/off"');
    expect(body).not.toContain('action="/recovery-api/retry"');
    expect(body).not.toContain('action="/recovery-api/environment/start-again"');
    const ids = [...body.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(body).toContain('value="keep" formnovalidate');
  }
  expect(
    await (await f.request("choice=move&password=administrator+password", false)).text(),
  ).toContain("Request unsuccessful, please try again.");
  expect(f.restart).not.toHaveBeenCalled();
  const refused = await f.request("choice=move&password=wrong");
  expect(refused.status).toBe(403);
  const refusedPage = await refused.text();
  expect(refusedPage).toContain("<h1>Start without bookings</h1>");
  expect(refusedPage).toContain('id="bookings-password-error"');
  expect(refusedPage).toMatch(/id="bookings-password"[^>]*autofocus/);
  expect(refusedPage).toContain('value="keep" formnovalidate');
  expect(refusedPage).not.toContain("Some fields are not valid.");
  const environmentRefused = await f.request(
    "choice=move&password=wrong",
    true,
    "en-GB",
    "/recovery-api/environment/start-again",
  );
  expect(environmentRefused.status).toBe(409);
  expect(await environmentRefused.text()).toContain('bookings="');
  const stopped = await (await f.request("choice=keep")).text();
  expect(stopped).toContain("<h1>Waitron did not start</h1>");
  expect(stopped).toContain('bookings="');
  expect(stopped).not.toContain("Nothing was changed");
  expect((await readRecoveryState(f.stateDir)).failures).toBe(3);
});
it("draws no row, and no page behind one, over HTTP", async () => {
  const f = await fixture();
  expect(await (await f.request(undefined, true)).text()).toContain("Use an active administrator");
  const body = await (await f.request(undefined, false)).text();
  expect(body).toContain("<h1>Waitron did not start</h1>");
  expect(body).not.toContain('class="row"');
  expect(body).not.toContain('id="bookings-password"');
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
  expect(first.includes("<strong>Start without bookings</strong>")).toBe(drawn);
  const asked = await (await f.request()).text();
  expect(asked.includes('action="/recovery-api/bookings/off')).toBe(drawn);
  if (!drawn) {
    expect((await f.request("choice=move&password=administrator+password")).status).toBe(409);
    expect(f.restart).not.toHaveBeenCalled();
  }
});
it.each([false, true])(
  "does not offer or run recovery with Bookings off=%s or a stopped server",
  async (off) => {
    const f = await fixture(off ? { bookings: false } : {}, {
      ...FRESH,
      failures: 3,
      level: "recovery",
      lastErrorCode: "server.internal",
      ...(!off ? { refused: true as const } : {}),
    });
    expect(await (await f.request()).text()).not.toContain('action="/recovery-api/bookings/off"');
    expect((await f.request("choice=move&password=administrator+password")).status).toBe(
      off ? 409 : 404,
    );
    expect(f.restart).not.toHaveBeenCalled();
  },
);
it.each(["sole", "primary"] as const)(
  "saves only Bookings Off, clears failed starts, and restarts on a %s primary",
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
        doc: { modules: { "fiscal-none": false, payments: false, bookings: false } },
        revision: 2,
      });
      expect(opened.venue.all(sql`select display_name from persons`)).toEqual([
        { display_name: "Administrator" },
      ]);
    } finally {
      await opened.close();
    }
    expect(await readRecoveryState(f.stateDir)).toMatchObject({ level: "normal", failures: 0 });
    expect(f.restart).toHaveBeenCalledTimes(1);
  },
);
it("hides unreadable settings without hiding recovery or altering the database", async () => {
  const f = await fixture();
  await writeFile(join(f.venueDir, "venue.db"), "not a database");
  expect(await (await f.request()).text()).toContain("Waitron did not start");
  expect(await (await f.request()).text()).not.toContain('action="/recovery-api/bookings/off"');
  expect(await readFile(join(f.venueDir, "venue.db"), "utf8")).toBe("not a database");
});
it("does not clear failures or restart when the settings save fails", async () => {
  const f = await fixture();
  const opened = await openVenueDatabase(f.venueDir);
  try {
    await opened.venue.execute(
      sql`create trigger refuse_settings before update on settings begin select raise(abort, 'save refused'); end`,
    );
  } finally {
    await opened.close();
  }
  expect((await f.request("choice=move&password=administrator+password")).status).toBe(409);
  expect((await readRecoveryState(f.stateDir)).failures).toBe(3);
  expect(f.restart).not.toHaveBeenCalled();
});

it("keeps Bookings recovery unavailable after a full-disk start failure", async () => {
  const f = await fixture(
    {},
    { ...FRESH, failures: 3, level: "recovery", lastErrorCode: "storage.disk_full" },
  );
  expect(await (await f.request()).text()).not.toContain('action="/recovery-api/bookings/off"');
  expect((await f.request("choice=move&password=administrator+password")).status).toBe(409);
  expect((await readRecoveryState(f.stateDir)).failures).toBe(3);
  expect(f.restart).not.toHaveBeenCalled();
});

it.each(["mirror", "fenced"] as const)(
  "hides and refuses the recovery write on a %s box",
  async (role) => {
    const f = await fixture({}, undefined, role);
    expect(await (await f.request()).text()).not.toContain('action="/recovery-api/bookings/off"');
    expect((await f.request("choice=move&password=administrator+password")).status).toBe(409);
    expect((await readRecoveryState(f.stateDir)).failures).toBe(3);
    expect(f.restart).not.toHaveBeenCalled();
  },
);
it("does not create a missing node database while checking or refusing recovery", async () => {
  const f = await fixture();
  await rm(join(f.venueDir, "node.db"));
  expect(await (await f.request()).text()).not.toContain('action="/recovery-api/bookings/off"');
  const response = await f.request("choice=move&password=administrator+password");
  expect(response.status).toBe(409);
  expect(await response.text()).toContain("This recovery action is not available.");
  await expect(stat(join(f.venueDir, "node.db"))).rejects.toMatchObject({ code: "ENOENT" });
  expect(f.restart).not.toHaveBeenCalled();
});

it("explains an incomplete recovery when Off is saved but the failed-start count cannot clear", async () => {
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
      "Bookings recovery did not finish. Waitron has not restarted.",
      recoveryFailureExpectedTextEs.bookings,
    ])
      expect(html).toContain(`${formLine(words)}${tryAgain}`);
    const opened = await openVenueDatabase(f.venueDir);
    try {
      expect((await readSettings(opened.venue, MODULES_SETTINGS)).doc.modules.bookings).toBe(false);
    } finally {
      await opened.close();
    }
    expect((await readRecoveryState(f.stateDir)).failures).toBe(3);
    expect(f.restart).not.toHaveBeenCalled();
  } finally {
    write.mockRestore();
  }
});
