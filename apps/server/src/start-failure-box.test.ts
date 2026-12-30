import {
  seedBusinessDay,
  seedCashSale,
  seedWorkingOrder,
  seedCompletedCashRefund,
  seedActivityActor,
} from "@waitron/db/testing/seed.js";
import { mountRecoveryBackup } from "./recovery-backup.js";
import { backupRequest } from "./testing/recovery-backup.js";
import { migratedTemplate } from "../test/migrated-template.js";
import { TEST_MIGRATIONS } from "@waitron/fiscal-verifactu/test/migrations.js";
import { copyFile } from "node:fs/promises";
import { openVenueDatabase, stampDeployment } from "@waitron/db";
import { startAgainAttempt } from "@waitron/provisioning/testing/start-again-attempt";
import { randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { dirname, join } from "node:path";
import { Hono } from "hono";
import { expect, it, onTestFinished, vi } from "vitest";
import { PACK_ARCHIVES } from "./testing/recovery-pack-make.js";
import { BACKUP_SETTINGS, type BackupDocument } from "./backup-settings-document.js";
import {
  billPayments,
  ensureStreamId,
  createVenueSettings,
  VENUE_SETTINGS,
  saveSettings,
  withTransaction,
  withNodeTransaction,
  writeNodeMembership,
} from "@waitron/db";
import {
  beginHandoverOperationTx,
  box,
  nodePairLink,
  recordHandoverRestrictionTx,
  type HandoverOperationState,
} from "@waitron/node-db";
import { loadKeyRing, makeMasterKey } from "@waitron/credentials";
import { establishNodeIdentity } from "./node-identity.js";
import { KEY_ENV } from "./testing/boot-harness.js";
import { hashPassword } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import {
  START_AGAIN_MARKER_FILE,
  START_AGAIN_SET_ASIDE_DIR,
  setAsideDestinations,
  startAgainMarkerFor,
  writeStartAgainMarker,
} from "@waitron/provisioning";
import { GO_LIVE_SWAP_FILE, TLS_JOINED_FILE } from "@waitron/store";
import { loadBoxEnv } from "./box-env.js";
import { runEntry, startServerOrFirstSetupResolution } from "./node-entry.js";
import { FRESH, readRecoveryState, writeRecoveryState } from "./recovery-state.js";
import { mountSetupChoice, movePath } from "./recovery-setup.js";
import { recoveryApp } from "./recovery-surface.js";
import { mayOpenSetup } from "./start-failure-box.js";
import { requireSuccessorGone } from "./restore-handover.js";
import { START_FAILURE_CAUSES } from "./start-failure-cause.js";
import { writeRelinquishmentMark } from "./stop-mark.js";
import { holdChartNamingMainBox, signedMembershipDoc } from "./testing/membership-doc-fixture.js";
import { NO_SECRETS } from "./testing/no-secrets.js";
import { confirmReset, nodeId, useFailedBox } from "./testing/recovery-reset.js";
import { reportAndPage } from "./testing/start-failure-report.js";

const failedBox = useFailedBox();
type Arrange = NonNullable<Parameters<typeof failedBox>[2]>;
type Roots = Awaited<ReturnType<typeof failedBox>>;

const other = randomUUID();
const inNode =
  (write: (tx: Parameters<Parameters<typeof withNodeTransaction>[1]>[0]) => Promise<unknown>) =>
  ({ node }: Parameters<Arrange>[0]) =>
    withNodeTransaction(node, write);
const role = (mode: "primary" | "mirror", singletonRole: "primary" | "secondary") =>
  inNode((tx) => tx.update(box).set({ mode, singletonRole }));
const link = (kind: "streams" | "serves", state: "pending" | "streaming" | "copied") =>
  inNode((tx) =>
    tx.insert(nodePairLink).values({
      ...{ nodeId, role: kind, state, peerNodeId: other, peerPublicKey: "pub", venueId: "venue" },
      ...{ storeUrl: "https://spare.test:7443", accessKeyId: "key", keyVersion: 1, ringVersion: 1 },
      secretCiphertext: new Uint8Array(1),
      secretIv: new Uint8Array(12),
      secretAuthTag: new Uint8Array(16),
    }),
  );
const spare = role("mirror", "secondary");
const paired = link("streams", "streaming");
const all =
  (...steps: Arrange[]): Arrange =>
  async (...given) => {
    for (const step of steps) await step(...given);
  };
const mark =
  (name: string, content: object = {}): Arrange =>
  async (_databases, stateDir) => {
    await mkdir(dirname(join(stateDir, name)), { recursive: true });
    await writeFile(join(stateDir, name), JSON.stringify(content));
  };
const move = (from: string, to: string, state: HandoverOperationState = "prepared") =>
  inNode((tx) =>
    beginHandoverOperationTx(tx, {
      ...{ nodeId, operationId: randomUUID(), sourceNodeId: from, destinationNodeId: to },
      ...{ role: from === nodeId ? "source" : "destination", scenario: "controlled" },
      ...{ binding: {}, fingerprint: "f", state, waitingReason: null },
    }),
  );
const withIdentity: Arrange = ({ db, node }) =>
  establishNodeIdentity({ ownerDb: db, node, ring: loadKeyRing(KEY_ENV) }, nodeId);
const withAdmin: Arrange = ({ db }) =>
  seedPersons(db, {
    ...{ displayName: "Robin", email: "robin@example.test", role: "admin", status: "active" },
    passwordHash: hashPassword("right"),
  });
const typed = new URLSearchParams({ choice: "move", password: "right" });
const safe = new URLSearchParams(typed);
safe.set("email", "robin@example.test");
const superseded = inNode((tx) =>
  recordHandoverRestrictionTx(tx, {
    ...{ nodeId, operationId: null, kind: "superseded", successorNodeId: other, membershipTerm: 1 },
  }),
);

const entryDeps = ({ stateDir, venueDir }: Roots) => ({
  args: [],
  stateDir,
  venueDir,
  baseEnv: { WAITRON_HTTP_LANDING_PORT: "0" },
  loadBoxEnv,
  readRecoveryState,
  writeRecoveryState,
  startServer: vi.fn(),
  serveRecovery: vi.fn<(app: Hono) => Promise<void>>().mockResolvedValue(),
  serveStartClockWaiting: () => Promise.reject(new Error("no restore waits here")),
  installShutdownHandlers: vi.fn(),
  scheduleStayedUp: vi.fn(),
  log: vi.fn(),
  exit: vi.fn(),
  spareBytes: 0,
});

/** The page's lines, each heading with its steps, and its rows. */
async function shown(app: Hono | undefined) {
  const html = (await reportAndPage(app!)).page.body.replaceAll("&#39;", "'");
  const plain = html.split('<article id="guide"')[0]!.replace(/<\/?strong>/g, "");
  const texts = (pattern: RegExp) => [...plain.matchAll(pattern)].map((match) => match[1]!);
  return {
    // The report's line stands empty until Waitron has the report.
    lines: texts(/<p class="line"[^>]*>(.*?)<\/p>/g).filter((line) => line !== ""),
    ways: texts(
      /(?:<(?:h2|li)>|value="move">|class="row" href="[^"]+&amp;(?:recover|set-up)="><span>)(.*?)</g,
    ),
  };
}

async function failedApp(roots: Roots, lastErrorCode: string, environment = {}, log = vi.fn()) {
  const refusedTriggers = { missing: ["a"], altered: [] };
  const why = lastErrorCode === MISSING ? { refused: true as const, refusedTriggers } : {};
  await writeRecoveryState(roots.stateDir, { ...roots.state, lastErrorCode, ...why });
  const deps = entryDeps(roots);
  await runEntry({ ...deps, log, baseEnv: { ...deps.baseEnv, ...environment } });
  return deps.serveRecovery.mock.calls[0]![0];
}
const failedPage = async (roots: Roots, code: string) => shown(await failedApp(roots, code));

const setupStatus = "/setup-api/first-setup/status";
async function secureRequest(
  app: Hono,
  path: string,
  cookie = "",
  body?: URLSearchParams | string,
) {
  const socket = new TLSSocket(new Socket());
  try {
    return await app.request(
      "https://box.test" + path,
      {
        headers: {
          Cookie: cookie,
          "Accept-Language": "en-GB",
          Origin: "https://box.test",
          ...(typeof body === "string" && { "Content-Type": "application/json" }),
        },
        ...(body && { method: "POST", body }),
      },
      { incoming: { socket } },
    );
  } finally {
    socket.destroy();
  }
}
async function openSetup(app: Hono, body = safe) {
  const response = await secureRequest(app, "/recovery-api/setup", "", body);
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe("/?recover");
  const field = response.headers.get("set-cookie")!;
  expect(field).toContain("HttpOnly");
  expect(field).toContain("Secure");
  return field.split(";")[0]!;
}

it("only the browser that last opened setup can use it, until Back", async () => {
  const roots = await failedBox("production", true, withAdmin);
  await writeFile(join(roots.root, "index.html"), "setup entry");
  const log = vi.fn();
  const app = await failedApp(
    roots,
    "server.config_invalid",
    {
      WAITRON_SETUP_APP_DIR: roots.root,
    },
    log,
  );
  expect((await secureRequest(app, setupStatus)).status).toBe(404);
  expect(await (await app.request("/")).text()).not.toContain("setup=");
  const firstPage = (await reportAndPage(app)).page.body;
  expect(firstPage).toContain("setup=");
  expect(firstPage).toContain("<strong>Open setup</strong>");
  const setup = await (await secureRequest(app, "/?setup")).text();
  expect(setup).toContain('name="email"');
  expect(setup).toContain("Administrator password");
  expect(setup).toContain("Use the master key");
  const otherEmail = new URLSearchParams(safe);
  otherEmail.set("email", "other@example.test");
  expect((await secureRequest(app, "/recovery-api/setup", "", otherEmail)).status).toBe(403);
  expect((await secureRequest(app, "/recovery-api/setup", "", typed)).status).toBe(400);
  expect(setup).toContain("<h1>Open setup</h1>");
  expect(setup).toContain(">Open setup</button>");
  expect(setup).toContain(
    "The box does not send invoices to the tax agency from the data it sets aside.",
  );
  const http = await app.request("/recovery-api/setup", {
    method: "POST",
    body: safe,
    headers: { "Accept-Language": "en-GB" },
  });
  expect(await http.text()).toContain("The choice was sent over an insecure connection.");
  const wrong = new URLSearchParams({
    choice: "move",
    email: "robin@example.test",
    password: "bad",
  });
  expect((await secureRequest(app, "/recovery-api/setup", "", wrong)).status).toBe(403);
  const accepted = await secureRequest(app, "/recovery-api/setup?box-language=es-ES", "", safe);
  expect(log).toHaveBeenCalledWith("info", "recovery.setup_opened", { password: true });
  expect(accepted.headers.get("location")).toBe("/?recover&box-language=es-ES");
  const stop = await secureRequest(
    app,
    "/recovery-api/setup?box-language=es-ES",
    "",
    new URLSearchParams({ choice: "keep" }),
  );
  expect(stop.headers.get("location")).toBe("/?box-language=es-ES");
  const first = await openSetup(app);
  expect(await (await secureRequest(app, "/?recover", first)).text()).toBe("setup entry");
  expect((await secureRequest(app, setupStatus, first)).status).toBe(200);
  expect((await secureRequest(app, setupStatus)).status).toBe(404);
  const details = await secureRequest(app, "/?report&from-setup&box-language=es-ES", first);
  const html = (await details.text()).replaceAll("<wbr>", "");
  expect(html).toContain("server.config_invalid");
  expect(html).toContain('href="/?box-language=es-ES&amp;recover="');
  const second = await openSetup(app);
  expect((await secureRequest(app, setupStatus, first)).status).toBe(404);
  expect((await secureRequest(app, setupStatus, second)).status).toBe(200);
  expect(
    (
      await secureRequest(
        app,
        "/setup-api/first-setup/resolution/stop",
        second,
        new URLSearchParams(),
      )
    ).status,
  ).toBe(404);
  const back = await secureRequest(
    app,
    "/recovery-api/setup",
    second,
    new URLSearchParams({ choice: "keep" }),
  );
  expect(back.headers.get("location")).toBe("/");
  expect((await secureRequest(app, setupStatus, second)).status).toBe(404);
  expect(existsSync(join(roots.venueDir, "venue.db"))).toBe(true);
});

it("opens setup with this restaurant's master key and refuses another", async () => {
  const roots = await failedBox("production", true, withBackupKey);
  const app = await failedApp(roots, "server.config_invalid");
  const page = await (await secureRequest(app, "/?setup&key")).text();
  expect(page).toContain('name="masterKey"');
  expect(page).not.toContain('name="email"');
  const wrong = new URLSearchParams({ choice: "move", masterKey: WRONG_MASTER_KEY });
  const denied = await secureRequest(app, "/recovery-api/setup", "", wrong);
  expect(denied.status).toBe(403);
  expect(await denied.text()).toContain('name="masterKey"');
  await openSetup(app, backupKey);
});

it("asks again when administrators become readable after the form opens", async () => {
  const roots = await failedBox("production", true, all(withAdmin, withIdentity));
  const file = join(roots.venueDir, "venue.db");
  const original = await readFile(file);
  await garbage(file);
  const app = await failedApp(roots, "provisioning.database_unreachable");
  const page = await (await secureRequest(app, "/?setup")).text();
  expect(page).toContain("/recovery-api/setup");
  expect(page).not.toContain('name="password"');
  const empty = new URLSearchParams({ choice: "move" });
  await openSetup(app, empty);
  await writeFile(file, original);
  const refused = await secureRequest(app, "/recovery-api/setup", "", empty);
  expect(refused.status).toBe(400);
  expect(await refused.text()).toContain('autofocus aria-invalid="true"');
});

it("ends a password-free hold if the administrator password can be checked before the move", async () => {
  const roots = await failedBox("production", true, all(withAdmin, withIdentity));
  const file = join(roots.venueDir, "venue.db");
  const original = await readFile(file);
  await garbage(file);
  const app = await failedApp(roots, "provisioning.database_unreachable");
  const cookie = await openSetup(app, new URLSearchParams({ choice: "move" }));
  await writeFile(file, original);
  const url = "/setup-api/first-setup/resolution";
  const { inspectionId, revision, ownerGeneration } = await (
    await secureRequest(app, url, cookie)
  ).json();
  const attempt = await secureRequest(
    app,
    url + "/recover",
    cookie,
    JSON.stringify({
      inspectionId,
      revision,
      ownerGeneration,
      mayHaveSales: true,
      confirmed: true,
    }),
  );
  expect(attempt.status).toBe(404);
  expect((await secureRequest(app, setupStatus, cookie)).status).toBe(404);
  expect(await readFile(file)).toEqual(original);
});

const emptyVenue = migratedTemplate("setup-logs-", TEST_MIGRATIONS);

it("shows a counted failure’s log before opening setup when there are no sales or keys", async () => {
  const roots = await failedBox("production");
  await rm(join(roots.stateDir, "trading.env"));
  roots.venueDir = (await startAgainAttempt(roots.root)).roots.venueDir;
  await rm(join(roots.venueDir, START_AGAIN_MARKER_FILE));
  await copyFile(join(await emptyVenue(), "venue.db"), join(roots.venueDir, "venue.db"));
  const db = await openVenueDatabase(roots.venueDir);
  try {
    await stampDeployment(db.venue, "production");
  } finally {
    await db.close();
  }
  await mkdir(join(roots.stateDir, "logs"), { recursive: true });
  await writeFile(join(roots.stateDir, "logs", "waitron.log"), "unconfigured-marker\n");
  const app = await failedApp(roots, "server.config_invalid");
  const report = await (await app.request("/recovery-api/report")).text();
  expect((await app.request("/recovery-api/status")).status).toBe(200);
  expect(report).toContain("Failed 3 times");
  expect(report).toContain("unconfigured-marker");
});

it("a readable restaurant without an administrator password has no setup row", async () => {
  const app = await failedApp(await failedBox("production", true), "server.config_invalid");
  expect((await reportAndPage(app)).page.body).not.toContain("setup=");
  expect((await secureRequest(app, "/recovery-api/setup", "", safe)).status).toBe(409);
});

it.each([
  "provisioning.database_unreachable",
  "server.config_missing",
  "server.config_invalid",
  "node.state_missing",
  "node.membership_missing",
  "restore.membership_invalid",
])("a main box opens setup when a later start reports %s", async (code) => {
  const app = await failedApp(await failedBox("production", true, withAdmin), code);
  expect((await app.request("/recovery-api/status")).status).toBe(200);
  expect(await (await app.request("/")).text()).toContain("/recovery-api/retry");
  const reply = await secureRequest(app, setupStatus, await openSetup(app));
  expect(reply.status).toBe(200);
  expect(await reply.json()).toMatchObject({ resolution: true, failedStart: true });
});

it("a main box with a spare can recover its data here", async () => {
  const app = await failedApp(
    await failedBox("production", true, all(paired, withAdmin)),
    "provisioning.database_unreachable",
  );
  expect((await shown(app)).ways).toEqual([...SWITCH, "If the spare box does not work"]);
  expect(await (await secureRequest(app, setupStatus, await openSetup(app))).json()).toMatchObject({
    resolution: true,
    mayHaveSales: true,
  });
});

it.each<[string, Arrange]>([
  ["a spare", spare],
  ["a spare taking over", all(spare, move(other, nodeId))],
  ["a replaced box", superseded],
  ["an unfinished source", move(nodeId, other)],
  ["a source that stepped down", all(superseded, move(nodeId, other, "source_stepped_down"))],
])("%s stays on the failed-start page without setup", async (_, arrange) => {
  const roots = await failedBox("production", true, all(arrange, withAdmin));
  for (const lostId of [false, true]) {
    if (lostId) await writeFile(join(roots.stateDir, "trading.env"), "WAITRON_ENV=production\n");
    const app = await failedApp(roots, "server.config_invalid");
    expect((await secureRequest(app, "/recovery-api/setup", "", safe)).status).toBe(404);
    expect((await app.request("/recovery-api/status")).status).toBe(200);
  }
});

it("a handover mark closes setup only while its box ID is known", async () => {
  const roots = await failedBox("production", true, all(handedOver, withAdmin));
  await garbage(join(roots.venueDir, "node.db"));
  const known = await failedApp(roots, "server.config_invalid");
  expect((await secureRequest(known, "/recovery-api/setup", "", safe)).status).toBe(404);
  await writeFile(join(roots.stateDir, "trading.env"), "WAITRON_ENV=production\n");
  const unknown = await failedApp(roots, "server.config_invalid");
  expect((await shown(unknown)).ways).toEqual([...IF_OTHER, IF_NONE]);
  await openSetup(unknown);
  await rm(join(roots.venueDir, "venue.db"));
  await rm(join(roots.venueDir, "node.db"));
  expect(await mayOpenSetup({ roots, baseEnv: {} })).toBe(true);
});

it("refuses a second browser opening setup while the first moves files", async () => {
  const roots = await failedBox("production", true, withAdmin);
  const app = new Hono();
  const events = new EventEmitter();
  const started = once(events, "started");
  const setup = new Hono();
  setup.post(movePath, async (c) => {
    events.emit("started");
    await once(events, "finish");
    return c.body(null, 204);
  });
  mountSetupChoice(
    app,
    { roots, baseEnv: {} },
    { app: setup, canMove: async () => true },
    async () => "",
  );
  const cookie = await openSetup(app);
  const moving = secureRequest(app, movePath, cookie, "{}");
  await started;
  try {
    expect((await secureRequest(app, "/recovery-api/setup", "", safe)).status).toBe(409);
  } finally {
    events.emit("finish");
    await moving;
  }
  await openSetup(app);
});

it.each([
  ["spare", false, 404],
  ["promoted", true, 303],
  ["solo", false, 303],
  ["unknown", true, 303],
] as const)(
  "a damaged node database with %s membership and joined=%s",
  async (place, joined, expected) => {
    const roots = await failedBox("production", true, async (databases, stateDir) => {
      await withAdmin(databases, stateDir);
      if (joined) await mark(TLS_JOINED_FILE)(databases, stateDir);
      const self = { nodeId, contactUrl: "https://self.test" };
      const peer = { nodeId: other, contactUrl: "https://peer.test" };
      if (place === "solo")
        await writeNodeMembership(databases.db, signedMembershipDoc(1, { signerNodeId: nodeId }));
      if (place === "spare") await holdChartNamingMainBox(databases.db, peer, self);
      if (place === "promoted") await holdChartNamingMainBox(databases.db, self, peer);
    });
    await garbage(join(roots.venueDir, "node.db"));
    // Operator TLS keeps a lone join mark from opening connection repair first.
    const app = await failedApp(roots, "provisioning.database_unreachable", {
      WAITRON_TLS_CERT_FILE: "/cert",
      WAITRON_TLS_KEY_FILE: "/key",
    });
    if (place === "solo") expect((await shown(app)).ways).toEqual([]);
    if (place === "promoted")
      expect((await shown(app)).ways).toEqual([
        SWITCH[0],
        OFF,
        "The spare box is peer.test.",
        "If the spare box does not work",
      ]);
    if (place === "spare")
      expect((await shown(app)).lines).toContain(
        "This is the spare box, self.test. The main box can keep working without it.",
      );
    expect((await secureRequest(app, "/recovery-api/setup", "", safe)).status).toBe(expected);
    expect((await app.request("/recovery-api/status")).status).toBe(200);
  },
);

it.each(["missing role", "damaged node database", "spare readable again"])(
  "a %s requires the other-box answer before the shared recovery request moves the files",
  async (scenario) => {
    const recovered = scenario === "spare readable again";
    const roots = await failedBox(
      "production",
      recovered,
      recovered ? all(spare, withAdmin) : withAdmin,
    );
    const nodeFile = join(roots.venueDir, "node.db");
    const intact = await readFile(nodeFile);
    if (scenario !== "missing role") await garbage(nodeFile);
    if (recovered) await writeFile(join(roots.stateDir, "trading.env"), "WAITRON_ENV=production\n");
    const original = await readFile(nodeFile);
    const app = await failedApp(roots, "node.state_missing");
    const url = "https://box.test/setup-api/first-setup/resolution";
    const cookie = await openSetup(app);
    const inspection = await secureRequest(app, new URL(url).pathname, cookie);
    expect(inspection.status).toBe(200);
    const { inspectionId, revision, ownerGeneration } = await inspection.json();
    const socket = new TLSSocket(new Socket());
    try {
      const send = (confirmed: boolean) =>
        app.request(
          url + "/recover",
          {
            method: "POST",
            headers: {
              Cookie: cookie,
              "Sec-Fetch-Site": "same-origin",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              inspectionId,
              revision,
              ownerGeneration,
              mayHaveSales: true,
              confirmed,
            }),
          },
          { incoming: { socket } },
        );
      expect(await (await send(false)).json()).toMatchObject({
        error: { code: "restore.successor_unconfirmed", params: { successorNodeId: null } },
      });
      const file = join(roots.venueDir, "venue.db");
      expect(existsSync(file)).toBe(true);
      if (recovered) {
        await writeFile(nodeFile, intact);
        expect(await (await secureRequest(app, "/recovery-api/setup", "", safe)).text()).toContain(
          "Request unsuccessful, please try again.",
        );
        expect(await (await send(true)).json()).toMatchObject({
          error: { code: "setup.attempt_conflict" },
        });
        expect(await readFile(nodeFile)).toEqual(intact);
        expect(existsSync(file)).toBe(true);
        return;
      }
      expect(await (await send(true)).json()).toEqual({ restarting: true });
      expect(existsSync(file)).toBe(false);
      const [folder] = await readdir(join(roots.stateDir, START_AGAIN_SET_ASIDE_DIR));
      const saved = join(roots.stateDir, setAsideDestinations(folder!).venue, "node.db");
      expect((await readFile(saved)).equals(original)).toBe(true);
    } finally {
      socket.destroy();
    }
  },
);

const UNUSABLE = "This box cannot be used.";
const SPARE = "This is the spare box. The main box can keep working without it.";
const ELSEWHERE = "This restaurant now sells on another box.";
const NOT_SELLING = "This box does not sell, even if Waitron starts.";
const LOST = "Sales made after the last backup may be lost.";
const OFF = "Shut down this box.";
const SCAN = "Scan the QR code on the spare box with a till or phone on the restaurant's network.";
const STEPS = [
  "Set up Waitron on another box.",
  "Shut down this box and leave it off.",
  "On the other box, choose Join or recover, then the live backup or, if there is none, the latest backup.",
];
const page = (lines: string[], ...ways: string[]) => ({ lines, ways });
const withSpace = ({ lines, ways }: ReturnType<typeof page>) =>
  page(lines, ...ways, "What is using the space");
const NOTHING = page([]);
const STOPPED = page([UNUSABLE]);
const RECOVER = page(
  [UNUSABLE, LOST, "You need the master key. It is on the first page of the recovery pack."],
  "Recover the restaurant on another box",
  ...STEPS,
);
const SWITCH = ["Switch to the spare box", OFF, SCAN];
const IF_OTHER = [
  "If another box is already set up for this restaurant",
  OFF,
  "Scan the QR code on the other box with a till or phone on the restaurant's network.",
];
const IF_NONE = "If no other box is set up for this restaurant";
const BOTH = page(
  [UNUSABLE, LOST, "You need the master key. It is on the first page of the recovery pack."],
  ...IF_OTHER,
  IF_NONE,
  ...STEPS,
);
const IS_SPARE = page([SPARE]);
const REPLACED = page([ELSEWHERE, NOT_SELLING, UNUSABLE]);

const UNKNOWN = "server.internal";
const FULL = "storage.disk_full";
const MISSING = "append_only.triggers_changed";
const VERSION = "sif.producer_changed";
const BROKEN = "provisioning.schema_mismatch";
const DATA = "The restaurant's data is still on this box.";
const CLOSED = "No till can sell for now. " + DATA;
const SPARE_SAME = "If the spare box has this same version, it may not work there either.";
const WAITING = "handover.placement_failed";
const COPY = "The emergency copy on this box has not been activated yet.";
const STUCK = "Part of Waitron is stuck. Turning the box off and on again frees it.";
const handovers = Object.fromEntries(
  Object.keys(START_FAILURE_CAUSES)
    .filter((code) => code.startsWith("handover."))
    .map((code) => [code, code === WAITING ? NOTHING : RECOVER]),
);
const handedOver: Arrange = (_databases, stateDir) => writeRelinquishmentMark(stateDir, nodeId);
const chart: Arrange = ({ db }) => {
  const nodes = [{ nodeId, contactUrl: "https://box.test", standing: "sell-only" as const }];
  return writeNodeMembership(db, signedMembershipDoc(2, { nodes }));
};
const elsewhere = {
  [UNKNOWN]: page([ELSEWHERE, NOT_SELLING]),
  [VERSION]: REPLACED,
  [BROKEN]: page([ELSEWHERE, NOT_SELLING]),
  [FULL]: withSpace(REPLACED),
};
const WRONG = "deployment.environment_mismatch";
const NOT_MAIN = "This is not the main box, and it cannot use its data";
const ORDINARY = "This box cannot use this restaurant&#39;s data";
const REAL = "The data is from real sales, and this box is set up for practice.";
const replaced = { ...elsewhere, [WRONG]: page([ELSEWHERE, NOT_SELLING, REAL]) };
const silent = {
  [UNKNOWN]: NOTHING,
  [VERSION]: STOPPED,
  [BROKEN]: NOTHING,
  [FULL]: withSpace(STOPPED),
};
const alone = {
  [UNKNOWN]: NOTHING,
  [VERSION]: RECOVER,
  [BROKEN]: page([CLOSED]),
  [FULL]: withSpace(RECOVER),
};

it("lists every handover cause", () => {
  expect(Object.keys(handovers)).toContain(WAITING);
  expect(Object.keys(handovers).length).toBeGreaterThan(1);
});

it.each<[string, Arrange, Record<string, object>, ("production" | "preproduction")?]>([
  ["a main box alone", all(), alone],
  ["a practice box", all(), { ...silent, [BROKEN]: page([CLOSED]) }, "preproduction"],
  [
    "a main box with a spare",
    paired,
    {
      [UNKNOWN]: page([], ...SWITCH),
      [WRONG]: page(
        [
          REAL,
          "This data stays on the box, but only invoice records in the backup you recover can still be sent to the tax agency.",
        ],
        "Recover from backup",
        "Set up again",
      ),
      [FULL]: withSpace(page([UNUSABLE], ...SWITCH)),
      [MISSING]: page([], ...SWITCH),
      [BROKEN]: page(
        [CLOSED, "With a spare box, the repaired version is not installed by itself.", SPARE_SAME],
        ...SWITCH,
      ),
      "go_live.swap_unfinished": NOTHING,
    },
  ],
  ["a main box whose invitation nobody used", link("streams", "pending"), alone],
  ["a spare that became the main box", link("serves", "copied"), alone],
  [
    "the spare",
    all(spare, link("serves", "copied")),
    {
      [UNKNOWN]: IS_SPARE,
      [WRONG]: page([SPARE, REAL]),
      [VERSION]: page([SPARE, UNUSABLE]),
      [BROKEN]: IS_SPARE,
      "node.emergency_copy_unactivated": page([COPY, UNUSABLE]),
      "provisioning.database_holder_stalled": page([STUCK]),
      ...handovers,
    },
  ],
  ["a spare taking over", all(spare, move(other, nodeId)), { ...silent, ...handovers }],
  ["a box with a replacement mark", all(paired, mark("replaced.json")), replaced],
  ["a box with a handover mark", all(paired, handedOver), elsewhere],
  ["a box with a restriction", all(paired, superseded), elsewhere],
  ["a main box made secondary", all(paired, role("primary", "secondary")), elsewhere],
  ["a box its chart shuts out", all(paired, chart), elsewhere],
  [
    "a box whose move to another box is open",
    all(paired, handedOver, superseded, move(nodeId, other)),
    silent,
  ],
  [
    "a box that stopped selling and has not given up filing",
    all(paired, superseded, move(nodeId, other, "source_stepped_down")),
    silent,
  ],
  [
    "a box that gave up filing to another box",
    all(paired, handedOver, superseded, move(nodeId, other, "filing_relinquished")),
    elsewhere,
  ],
  ["a box being reset", all(paired, mark("reset-request.json")), silent],
  ["a box joining another", all(mark("pending-adoption.json")), silent],
  [
    "a box without a recorded role",
    inNode((tx) => tx.delete(box)),
    { [UNKNOWN]: page([], ...IF_OTHER), [VERSION]: BOTH, [BROKEN]: page([DATA], ...IF_OTHER) },
  ],
])("%s: the lines and the ways out", async (_, arrange, pages, stamp = "production") => {
  const roots = await failedBox(stamp, true, arrange);
  const drawn: Record<string, object> = {};
  for (const code of Object.keys(pages)) drawn[code] = await failedPage(roots, code);
  expect(drawn).toEqual(pages);
});

const withSpareAddress =
  (contactUrl: string, id = other): Arrange =>
  ({ db }) =>
    holdChartNamingMainBox(
      db,
      { nodeId, contactUrl: "https://main.test" },
      { nodeId: id, contactUrl },
    );

it("opens the spare label’s emergency page in a new tab and keeps the scan option", async () => {
  const roots = await failedBox(
    "production",
    true,
    all(paired, withSpareAddress("https://box-b801.waitron.local:8443/old?x=1")),
  );
  const { body } = (await reportAndPage(await failedApp(roots, BROKEN))).page;
  expect(body).toContain('href="https://box-b801.waitron.local:8443/handover/emergency"');
  expect(body).toContain("The spare box is <strong>box-b801.waitron.local</strong>.");
  expect(body).toContain('target="_blank"');
  expect(body.replaceAll("&#39;", "'")).toContain("Open the spare box's page (opens in a new tab)");
  expect(body).toContain("If it does not open, scan the QR code on the spare box");
});

it("keeps the scan step when the chart names a different spare from the joined one", async () => {
  const roots = await failedBox(
    "production",
    true,
    all(paired, withSpareAddress("https://old.test", randomUUID())),
  );
  expect((await shown(await failedApp(roots, BROKEN))).ways).toEqual(SWITCH);
});

it.each([
  "https://127.0.0.1:8080",
  "bad address",
  "http://other.test",
  "https://user:secret@other.test",
])("keeps only the scan step for %s", async (address) => {
  const roots = await failedBox("production", true, all(paired, withSpareAddress(address)));
  const app = await failedApp(roots, BROKEN);
  expect((await shown(app)).ways).toEqual(SWITCH);
  expect((await reportAndPage(app)).page.body).not.toContain("/handover/emergency");
});

it("warns about the spare's version between its heading and its steps", async () => {
  const app = await failedApp(await failedBox("production", true, paired), BROKEN);
  const { body } = (await reportAndPage(app)).page;
  const [heading] = SWITCH;
  expect(body).toContain(`<h2>${heading}</h2>\n<p class="line">${SPARE_SAME}</p>\n<ol`);
});

const inList =
  (standing: "evicted" | "sell-only", namesThisBox = true): Arrange =>
  ({ db }) => {
    const nodes = [
      { nodeId, contactUrl: "https://box.test", standing: "serving-primary" as const },
      { nodeId: other, contactUrl: "https://other.test", standing },
    ];
    return writeNodeMembership(
      db,
      signedMembershipDoc(2, { nodes: namesThisBox ? nodes : nodes.slice(1) }),
    );
  };
const goLive = (opened: object) =>
  mark(GO_LIVE_SWAP_FILE, {
    ...{ version: 1, to: "live", practiceNodeId: other, liveNodeId: nodeId, ...opened },
    incoming: [
      { root: "venue", path: "venue.db" },
      { root: "venue", path: "node.db" },
      { root: "state", path: "trading.env" },
    ],
  });
/** A main box of release 1.2.2 whose version does not work, with a stand-in for its host. */
async function brokenVersion(
  arrange: Arrange = all(),
  { settings = {}, status = {}, version = "1.2.2" as string | null, code = BROKEN } = {},
) {
  vi.stubGlobal("__WAITRON_RELEASE_VERSION__", { version });
  onTestFinished(() => void vi.unstubAllGlobals());
  const roots = await failedBox("production", true, arrange);
  const saved = { version: 1 as const, revision: 1, automatic: true, start: "03:00", end: "05:00" };
  const host = {
    readUpgradeSettings: vi.fn(async () => ({
      ok: true as const,
      settings: { ...saved, ...settings },
    })),
    upgradeStatus: vi.fn(async () => ({ result: null, waiting: null, ...status })),
  };
  const files = { roots, baseEnv: {} };
  const onFinished = async () => {};
  const app = recoveryApp({
    ...{ state: { ...roots.state, lastErrorCode: code }, logDir: roots.root, host, box: files },
    ...{ knownSecrets: NO_SECRETS, onRetry: onFinished, failedStart: { ...files, onFinished } },
    reports: { acceptedFor: async () => true },
  });
  return { app, host };
}
const TONIGHT =
  "This box installs the repaired version by itself tonight, if it is ready, and then Waitron opens. Leave this box on and connected to the internet.";
const NOT_ITSELF =
  "This box does not install the repaired version by itself: automatic installation is off.";
const UNREAD = { status: { unread: true } };

it.each<[string, string[], ...Parameters<typeof brokenVersion>]>([
  ["at 03:00", [TONIGHT], inList("evicted")],
  ["after a Go live that has opened", [TONIGHT], goLive({ opened: true })],
  ["switched off", [NOT_ITSELF], all(), { settings: { automatic: false } }],
  ["with its hours cleared", [NOT_ITSELF], all(), { settings: { start: null, end: null } }],
  ["at 13:00", [], all(), { settings: { start: "13:00", end: "15:00" } }],
  ["while an upgrade is open", [], all(), { status: { installing: true } }],
  ["when the host does not say whether an upgrade is open", [], all(), UNREAD],
  ["switched off, unread", [NOT_ITSELF], all(), { settings: { automatic: false }, ...UNREAD }],
  ["during a Go live", [], goLive({})],
  ["with an unreadable Go live file", [], mark(GO_LIVE_SWAP_FILE)],
  ["with another box in its list", [], inList("sell-only")],
  ["with only a removed box in its list", [], inList("evicted", false)],
  ["with only another box in its list", [], inList("sell-only", false)],
  ["without a release number", [], all(), { version: null }],
])("a broken version %s says when the repaired one installs", async (_, line, ...given) => {
  const { app } = await brokenVersion(...given);
  const sent = "A report has been sent to Waitron.";
  expect((await shown(app)).lines).toEqual([sent, CLOSED, ...line]);
});

it.each([
  ["a main box with a spare", paired, BROKEN],
  ["a main box alone that is not installed correctly", all(), VERSION],
])("asks the host nothing on %s", async (_, arrange, code) => {
  const { app, host } = await brokenVersion(arrange, { code });
  await shown(app);
  expect(host.readUpgradeSettings).not.toHaveBeenCalled();
  expect(host.upgradeStatus).not.toHaveBeenCalled();
});

it("asks the host once for a refused form, which is drawn in every language", async () => {
  const { app, host } = await brokenVersion();
  const answer = await confirmReset(app, safe, true, undefined, "go-live/back");
  expect(await answer.text()).toContain(TONIGHT);
  expect(host.readUpgradeSettings).toHaveBeenCalledTimes(1);
  expect(host.upgradeStatus).toHaveBeenCalledTimes(1);
});

it.each([
  ["the spare", spare, NOT_MAIN],
  ["a replaced box", all(paired, mark("replaced.json")), NOT_MAIN],
  ["a spare taking over", all(spare, move(other, nodeId)), ORDINARY],
])(
  "%s with data of the wrong kind has only Try again, and refuses every form",
  async (_, given, title) => {
    const app = await failedApp(await failedBox("production", true, all(withAdmin, given)), WRONG);
    const { body } = (await reportAndPage(app)).page;
    const shows = body.match(/(?<=<h1>).*?(?=<)|class="row"|(?<=action=").*?(?=[?"])/g);
    expect(shows).toEqual([title, "/recovery-api/retry"]);
    expect((await confirmReset(app)).status).toBe(409);
    for (const to of ["safe-mode", "go-live/back", "restore/discard", "environment/start-again"])
      expect([
        to,
        (await confirmReset(app, to === "restore/discard" ? typed : safe, true, undefined, to))
          .status,
      ]).toEqual([to, 409]);
  },
);

const noRole = inNode((tx) => tx.delete(box));
const mainWithoutRole = all(noRole, ({ db }) =>
  writeNodeMembership(db, signedMembershipDoc(1, { signerNodeId: nodeId })),
);
it.each([
  ["a move from this box", move(nodeId, other)],
  ["a move to this box", move(other, nodeId)],
  ["a handover restriction", superseded],
  ["a chart excluding this box", chart],
  [
    "a missing role when the other box is main",
    all(noRole, ({ db }) =>
      holdChartNamingMainBox(
        db,
        { nodeId: other, contactUrl: "https://other.test" },
        { nodeId, contactUrl: "https://box.test" },
      ),
    ),
  ],
  ["replacement without a role", all(mainWithoutRole, mark("replaced.json"))],
  ["handover without a role", all(mainWithoutRole, handedOver)],
  ["restriction without a role", all(mainWithoutRole, superseded)],
  ["a replacement", mark("replaced.json")],
])("refuses a failed-start override during %s", async (_, arrange) => {
  const roots = await failedBox("preproduction", true, all(withAdmin, arrange));
  const app = await failedApp(roots, UNKNOWN);
  expect((await reportAndPage(app)).page.body).not.toContain("&amp;safe=");
  expect((await confirmReset(app, safe, true, undefined, "safe-mode")).status).toBe(409);
  expect((await readRecoveryState(roots.stateDir)).failures).toBe(3);
});

it("checks again if the main box handed over after the page opened", async () => {
  const roots = await failedBox("preproduction", true, all(withAdmin, paired));
  const app = await failedApp(roots, UNKNOWN);
  expect((await reportAndPage(app)).page.body).toContain("&amp;safe=");
  await writeRelinquishmentMark(roots.stateDir, nodeId);
  expect((await confirmReset(app, safe, true, undefined, "safe-mode")).status).toBe(409);
  expect((await readRecoveryState(roots.stateDir)).failures).toBe(3);
});

const garbage = (file: string) => writeFile(file, "x".repeat(4096));
const folder = (file: string) => rm(file).then(() => mkdir(file));
it.each<[string, Arrange, ((file: string) => Promise<unknown>) | null, boolean]>([
  ["a main box", all(), null, false],
  [
    "a box that has not given up filing",
    all(superseded, move(nodeId, other, "source_stepped_down")),
    null,
    true,
  ],
  ["a box whose move is open", move(nodeId, other), null, true],
  ["a spare whose node.db is damaged", spare, garbage, true],
  ["a main box whose node.db is damaged", all(), garbage, true],
  ["a main box whose node.db is a folder", all(), folder, true],
])("after setting data aside on %s, a restore asks about the other box", async (...given) => {
  const [, arrange, damage, asks] = given;
  const roots = await failedBox("production", true, all(withAdmin, arrange));
  await damage?.(join(roots.venueDir, "node.db"));
  const app = await failedApp(roots, WRONG);
  const answer = await confirmReset(app, safe, true, undefined, "environment/start-again");
  expect(answer.status).toBe(200);
  expect(existsSync(join(roots.venueDir, "venue.db"))).toBe(false);
  const refusal = await requireSuccessorGone(roots, nodeId, false).catch(({ code }) => code);
  expect(refusal).toBe(asks ? "restore.successor_unconfirmed" : undefined);
});

it.each([
  ["that was never set up", null, STOPPED],
  ["that lost its settings", "production" as const, BOTH],
])("a box %s", async (_, stamp, expected) => {
  const roots = await failedBox(stamp, false);
  await writeFile(join(roots.stateDir, "trading.env"), "");
  expect(await failedPage(roots, FULL)).toEqual(withSpace(expected));
});

it.each([
  ["node.db", spare],
  ["venue.db", all(chart, withIdentity)],
])("asks about any other box, and changes nothing, when %s cannot be read", async (file, given) => {
  const roots = await failedBox("production", true, given);
  await writeFile(join(roots.venueDir, file), "x".repeat(4096));
  const settings = `WAITRON_ENV=production\nWAITRON_NODE_ID=${nodeId}\n`;
  await writeFile(join(roots.stateDir, "trading.env"), settings);
  await writeRecoveryState(roots.stateDir, FRESH);
  const deps = entryDeps(roots);
  const full = Object.assign(new Error("no space left"), { code: "ENOSPC" });
  await runEntry({
    ...deps,
    statfs: async () => ({ bavail: 0, frsize: 1 }),
    writeRecoveryState: () => Promise.reject(full),
  });
  await writeRecoveryState(roots.stateDir, roots.state);
  await runEntry(deps);
  const [onFullDisk, app] = deps.serveRecovery.mock.calls.map(([served]) => served);
  expect(await shown(onFullDisk)).toEqual(withSpace(BOTH));
  const ways = async (served: Hono) =>
    (await reportAndPage(served)).both.match(/class="row"|(?<=action=").*?(?=[?"])/g);
  expect(await ways(onFullDisk!)).toBeNull();
  expect(new Set(await ways(app!))).toEqual(new Set(["/recovery-api/retry"]));
  expect((await confirmReset(app!)).status).toBe(409);
  const form = new URLSearchParams({ choice: "move", password: "x" });
  for (const to of ["safe-mode", "go-live/back", "restore/discard"])
    expect(
      (await confirmReset(app!, to === "restore/discard" ? form : safe, true, undefined, to))
        .status,
    ).toBe(409);
});

it.each(["supervised", "direct"])("a start refused on the spare says so (%s)", async (mode) => {
  const roots = await failedBox("production", true, spare);
  await writeRecoveryState(roots.stateDir, FRESH);
  const record = join(roots.stateDir, "flows/setup/record.json");
  await mkdir(dirname(record), { recursive: true });
  await writeFile(record, "{}");
  const attempt = { attemptId: randomUUID(), frozenDigest: "a".repeat(64) };
  await writeStartAgainMarker(roots, await startAgainMarkerFor(roots, attempt));
  await writeFile(record, '{"changed":"after the marker"}');
  const deps = entryDeps(roots);
  if (mode === "supervised") await runEntry(deps);
  else
    await startServerOrFirstSetupResolution(
      {
        ...deps.baseEnv,
        WAITRON_STATE_DIR: roots.stateDir,
        WAITRON_VENUE_DIR: roots.venueDir,
      },
      {},
      {
        startServer: deps.startServer,
        requestRestart: deps.exit,
        serveResolution: async (app) => {
          await deps.serveRecovery(app);
          return { close: async () => {} };
        },
      },
    );
  expect(await shown(deps.serveRecovery.mock.calls[0]?.[0])).toEqual(IS_SPARE);
});

import { mintMasterKey, WRONG_MASTER_KEY } from "./testing/master-key.js";
import { encodeMasterKeyCode } from "@waitron/shared";

const bytes = makeMasterKey();
const backupKey = new URLSearchParams({ choice: "move", masterKey: encodeMasterKeyCode(bytes) });
const withBackupKey = all(withAdmin, ({ db }) => mintMasterKey(db, { bytes }));

it.each([
  ["a joined spare", paired],
  ["a spare", spare],
  ["a handover", move(nodeId, other, "filing_relinquished")],
  ["a replacement", superseded],
] as const)("refuses a stopped backup after %s even with the master key", async (_, arrange) => {
  const roots = await failedBox("production", true, all(withBackupKey, arrange));
  const app = new Hono();
  mountRecoveryBackup(
    app,
    { roots, baseEnv: {} },
    () => true,
    async () => "",
    () => {},
    () => {},
  );
  expect((await backupRequest(app, backupKey)).status).toBe(409);
});

it("requires the offer, another device and a master key before making a backup", async () => {
  const roots = await failedBox("production", true, withBackupKey);
  const app = new Hono();
  let offered = false;
  mountRecoveryBackup(
    app,
    { roots, baseEnv: {} },
    () => offered,
    async () => "",
    () => {},
    () => {},
  );
  expect((await backupRequest(app, backupKey)).status).toBe(409);
  offered = true;
  expect((await backupRequest(app, backupKey, { address: "127.0.0.1" })).status).toBe(403);
  expect((await backupRequest(app, backupKey, { secure: false })).status).toBe(403);
  expect((await backupRequest(app, new URLSearchParams("choice=move"))).status).toBe(400);
  expect((await backupRequest(app, typed)).status).toBe(400);
  const another = new URLSearchParams({ choice: "move", masterKey: WRONG_MASTER_KEY });
  expect((await backupRequest(app, another)).status).toBe(403);
  const wrong = new URLSearchParams("choice=move&masterKey=right");
  expect((await backupRequest(app, wrong)).status).toBe(403);
  const started = await backupRequest(app, backupKey);
  expect(started.status).toBe(303);
  expect(started.headers.get("location")).toBe("/?preparing");
  const cookie = started.headers.get("set-cookie")!.split(";")[0]!;
  expect((await backupRequest(app, "progress")).status).toBe(403);
  await vi.waitFor(async () => {
    const progress = await backupRequest(app, "progress", { cookie });
    expect(await progress.json()).toMatchObject({ status: "refused", cause: "no_key" });
  });
});

it.each([
  [VERSION, 303],
  ["migrations.incomplete", 303],
  [FULL, 409],
  [UNKNOWN, 409],
] as const)("checks the backup offer on the first page for %s", async (code, expected) => {
  const roots = await failedBox("production", true, withBackupKey);
  const app = await failedApp(roots, code);
  const page = await (await backupRequest(app, "")).text();
  const visible = page.split('<article id="guide" hidden')[0]!;
  expect(visible.indexOf(">Technical details<")).toBeGreaterThan(
    Math.max(visible.indexOf("Save a backup"), visible.lastIndexOf("</ol>")),
  );
  expect(page.includes("&amp;backup=")).toBe(expected === 303);
  if (code === VERSION) {
    expect(page).toContain(UNUSABLE);
    expect(page).toContain("then the backup you saved");
    expect(page).not.toContain(LOST);
    for (const options of [{ secure: false }, { address: "127.0.0.1" }])
      expect(await (await backupRequest(app, "", options)).text()).not.toContain("Save a backup");
  } else if (code === "migrations.incomplete") {
    expect(page).toMatch(
      /class="row" href="[^"]*&amp;backup="><span><strong>Save a backup<\/strong><small>Includes every sale made on this box\.<\/small>/,
    );
    expect(await (await backupRequest(app, "?backup")).text()).toContain('name="masterKey"');
    expect(page).not.toContain("then the backup you saved");
    expect(page).toContain("The restaurant&#39;s data is still on this box.");
  }
  await checkBackupRequest(app, expected);
});

it.each([
  ["cloud", "2026-10-16T09:00:00.001Z", true],
  ["payment", "2026-10-16T09:00:00.001Z", false],
  ["pending", "2026-10-16T09:00:00.001Z", false],
  ["refund", "2026-10-16T09:00:00.001Z", false],
  ["broken", "2026-10-16T09:00:00.001Z", false],
  ["storage", "2026-10-16T09:00:00.000Z", false],
  ["future", "2026-10-16T15:00:00.001Z", false],
  ["no sales", "2026-10-16T09:00:00.001Z", false],
  ["other box", "2026-10-16T09:00:00.001Z", false],
  ["other folder", "2026-10-16T09:01:00.000Z", false],
  ["other venue", "2026-10-16T09:01:00.000Z", false],
] as const)("orders recovery by the confirmed copy for %s", async (destination, at, first) => {
  vi.setSystemTime(new Date("2026-10-16T15:00:00Z"));
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const cloud = destination === "cloud" || destination === "other venue";
  const stream = { endpoint: null, region: "eu", bucket: "copies", prefix: "venue" };
  const app = await backupApp(
    cloud
      ? {
          stream: null,
          archive: {
            ...PACK_ARCHIVES,
            cloud: true,
            destinations: [],
            revision: randomUUID(),
            writtenAt: at,
          },
        }
      : { stream, archive: null },
    async ({ db }, stateDir) => {
      if (destination !== "no sales") {
        const sale = await seedCashSale(db);
        if (destination === "refund")
          await seedCompletedCashRefund(db, { ...sale, ...(await seedActivityActor(db)) });
        if (destination === "payment" || destination === "pending") {
          const pending = destination === "pending";
          await db.insert(billPayments).values({
            workingOrderId: (await seedWorkingOrder(db)).id,
            submissionId: randomUUID(),
            fingerprint: "open bill",
            kind: "contribution",
            method: "card",
            applied: 6000,
            source: "dashboard",
            requestedBy: (await seedActivityActor(db)).personId,
            state: pending ? "pending" : "received",
            createdAt: pending ? "2026-10-16T09:30:00.000Z" : "2026-10-16T08:55:00.000Z",
            receivedAt: pending ? null : "2026-10-16T09:30:00.000Z",
          });
        }
      }
      await seedBusinessDay(db, { timeZone: "Atlantic/Canary", dayCutover: "06:00:00" });
      const venue = randomUUID();
      await withTransaction(db, (tx) =>
        createVenueSettings(
          tx,
          { ...VENUE_SETTINGS.defaults(), name: "Restaurant", cloudVenueId: venue },
          null,
        ),
      );
      const id = cloud
        ? destination === "other venue"
          ? randomUUID()
          : venue
        : await withTransaction(db, ensureStreamId);
      const place = [
        destination === "other box" ? randomUUID() : nodeId,
        id,
        ...(cloud
          ? ["cloud"]
          : ["storage", null, "eu", "copies", destination === "other folder" ? "old" : "venue"]),
      ];
      await mkdir(join(stateDir, "stream"), { recursive: true });
      await writeFile(
        join(stateDir, "stream", cloud ? "cloud-upload.json" : "live-copy.json"),
        JSON.stringify({ place, at }),
      );
    },
    destination === "broken" ? BROKEN : UNKNOWN,
  );
  const page = await (await backupRequest(app, "")).text();
  if (destination === "broken") {
    expect(page).toContain("Save a backup");
    expect(page).not.toContain("How to set up Waitron");
    return;
  }
  if (destination.startsWith("other") || destination === "future") {
    expect(page).toContain("does not know if the live backup has the latest sales");
    expect(page).not.toContain("last confirmed copy");
    return;
  }
  expect(page).toContain("Live backup: last confirmed copy");
  expect(page).toMatch(/Try again[^]*Live backup: last confirmed copy/);
  expect(page).toContain("Today 10:00");
  expect(page).toContain("The live backup may not have the latest sales.");
  expect(page.indexOf("Save a backup")).toBeGreaterThan(0);
  expect(page.indexOf("How to set up Waitron")).toBeGreaterThan(0);
  expect(page.indexOf("Save a backup") > page.indexOf("How to set up Waitron")).toBe(first);
  expect(page).toContain(first ? "then the live backup." : "then the backup you saved");
  if (first)
    expect(await refusedBackup(app)).toMatch(
      /could not be prepared[^]*last confirmed copy[^]*Today 10:00[^]*may not have the latest sales/,
    );
});

async function backupApp(doc: BackupDocument, arrange?: Arrange, code = UNKNOWN) {
  const roots = await failedBox(
    "production",
    true,
    all(
      withBackupKey,
      mark("safe-mode.json", { nodeId }),
      ...(arrange ? [arrange] : []),
      ({ db }) =>
        withTransaction(db, (tx) =>
          saveSettings(tx, BACKUP_SETTINGS, {
            personId: null,
            expectedRevision: 0,
            doc,
          }),
        ),
    ),
  );
  return failedApp({ ...roots, state: { ...roots.state, triedAgain: true } }, code);
}

async function refusedBackup(app: Hono) {
  const answer = await backupRequest(app, backupKey);
  const cookie = answer.headers.get("set-cookie")!.split(";")[0]!;
  await vi.waitFor(async () =>
    expect(await (await backupRequest(app, "progress", { cookie })).json()).toMatchObject({
      status: "refused",
      cause: "no_key",
    }),
  );
  return await (await backupRequest(app, "?preparing", { cookie })).text();
}

it.each([false, true])(
  "warns about starting empty only without another destination (scheduled %s)",
  async (scheduled) => {
    const app = await backupApp({
      stream: null,
      archive: scheduled
        ? { ...PACK_ARCHIVES, revision: randomUUID(), writtenAt: new Date().toISOString() }
        : null,
    });
    const fallback = await refusedBackup(app);
    if (scheduled) {
      expect(fallback).toContain(LOST);
      expect(fallback).not.toContain("starts empty");
    } else {
      expect(fallback).toMatch(
        /could not be prepared[^]*was not sending backups anywhere else[^]*the other box starts empty[^]*<strong>Join or recover<\/strong>, then your backup file/,
      );
      expect(fallback).not.toContain(LOST);
    }
  },
);

it.each([
  { archive: null, stream: { endpoint: null, region: "eu", bucket: "copies", prefix: "venue" } },
  {
    archive: {
      ...PACK_ARCHIVES,
      cloud: true,
      destinations: [],
      revision: randomUUID(),
      writtenAt: new Date().toISOString(),
    },
    stream: null,
  },
])("leaves the last sale unconfirmed with live backup %#", async (doc) => {
  const app = await backupApp(doc);
  const page = await (await backupRequest(app, "")).text();
  expect(page).toMatch(/does not know if the live backup has the latest sales[^]*Save a backup/);
  expect(page).not.toContain("This box has no live backup.");

  const fallback = await refusedBackup(app);
  expect(fallback).toMatch(
    /could not be prepared[^]*does not know if the live backup has the latest sales[^]*You need the master key/,
  );
  expect(fallback.includes("access keys from your storage provider")).toBe(doc.stream !== null);
  expect(fallback.includes("sign in to Waitron Cloud")).toBe(doc.stream === null);
  expect(fallback).toContain("then the live backup.");
  expect(fallback).not.toContain("&amp;backup=");
});

it("keeps backup off the page and refuses a direct request while safe mode is offered", async () => {
  const roots = await failedBox("production", true, withBackupKey);
  const app = await failedApp({ ...roots, state: { ...roots.state, triedAgain: true } }, UNKNOWN);
  const page = await (await backupRequest(app, "")).text();
  expect(page).toContain("&amp;safe=");
  expect(page).not.toContain("&amp;backup=");
  await checkBackupRequest(app, 409);
});
it("shows only the specific settings failure on retry", async () => {
  const roots = await failedBox("production", true, withAdmin);
  const app = await failedApp(
    { ...roots, state: { ...roots.state, triedAgain: true } },
    "server.config_invalid",
  );
  const page = await (await backupRequest(app, "")).text();
  expect(page).toContain("settings are damaged or missing.");
  expect(page).not.toContain("Waitron tried again and did not start.");
});
it("outlines Try again on a replaced box", async () => {
  const app = await failedApp(await failedBox("production", true, superseded), UNKNOWN);
  expect(await (await backupRequest(app, "")).text()).toContain(
    '<button type="submit" class="secondary">Try again</button>',
  );
});
it.each([UNKNOWN, MISSING])("offers a backup after a failed press for %s", async (code) => {
  const roots = await failedBox(
    "production",
    true,
    all(withBackupKey, mark("safe-mode.json", { nodeId })),
  );
  const app = await failedApp({ ...roots, state: { ...roots.state, triedAgain: true } }, code);
  const page = await (await backupRequest(app, "")).text();
  expect(page).toContain("Waitron tried again and did not start.");
  expect(page).toContain('<button type="submit" class="secondary">Try again</button>');
  expect(page).toMatch(/This box has no live backup[^]*You need the master key[^]*Save a backup/);
  expect(page).toMatch(
    /Set up Waitron on another box\.[^]*Shut down this box and leave it off\.[^]*On this device, open the other box/,
  );
  expect(page).toContain("then the backup you saved");
  expect(page).not.toContain("Another box cannot start from this backup");
  await checkBackupRequest(app, 303);
});

const beforeStop = "then a backup made before Waitron stopped, not the live backup.";

it("does not send a restaurant to its spare after a protection was altered", async () => {
  const roots = await failedBox(
    "production",
    true,
    all(paired, withSpareAddress("https://peer.test")),
  );
  await writeRecoveryState(roots.stateDir, {
    ...roots.state,
    lastErrorCode: MISSING,
    refused: true,
    refusedTriggers: { missing: ["a"], altered: ["b"] },
  });
  const deps = entryDeps(roots);
  await runEntry(deps);
  const first = await (await backupRequest(deps.serveRecovery.mock.calls[0]![0], "")).text();
  expect(first).not.toContain("Switch to the spare box");
  expect(first).not.toContain("/handover/emergency");
  expect(first).toContain(beforeStop);
  expect(first).not.toContain("Save a backup");
});

it("allows a backup after an altered invoice protection stopped trading, without reopening other choices", async () => {
  const roots = await failedBox("production", true, withBackupKey);
  await writeRecoveryState(roots.stateDir, {
    ...roots.state,
    lastErrorCode: "append_only.triggers_changed",
    refused: true,
    refusedTriggers: { missing: [], altered: ["sales_append_only_delete"] },
  });
  const deps = entryDeps(roots);
  await runEntry(deps);
  const app = deps.serveRecovery.mock.calls[0]![0];
  for (const action of ["reset", "go-live/back", "bookings/off", "safe-mode"]) {
    expect((await app.request("/recovery-api/" + action, { method: "POST" })).status).toBe(404);
  }
  const first = await (await backupRequest(app, "")).text();
  expect(first).toContain("Save a backup");
  expect(first).toContain(LOST);
  expect(first).toContain(
    "the protection that stops saved sales and invoices from being changed was altered.",
  );
  expect(first).toContain("You need the master key. It is on the first page of the recovery pack.");
  expect(first).toContain(beforeStop);
  expect(first.indexOf(beforeStop)).toBeLessThan(first.indexOf("Save a backup"));
  expect(first).toContain("but another box cannot start from it.");
  expect(first).not.toContain("then the backup you saved");
  const form = await (await backupRequest(app, "?backup")).text();
  expect(form).toContain("Another box cannot start from this backup");
  expect(form).toContain("It is on the first page of the recovery pack.");
  expect(form).not.toContain("To restore it, you need the master key");
  await checkBackupRequest(app, 303);
});

import * as reset from "./recovery-reset.js";
import * as restore from "./recovery-restore.js";

it.each([
  ["reset", "Reset this box"],
  ["discard", "Discard this recovery"],
])("withholds backups while offering %s", async (choice, label) => {
  using offerReset = vi.spyOn(reset, "mountRecoveryReset");
  using offerDiscard = vi.spyOn(restore, "discardOffered");
  if (choice === "reset") offerReset.mockReturnValue(async () => "assets/setup.js");
  else offerDiscard.mockResolvedValue("before");
  const app = await failedApp(await failedBox("production", true, withBackupKey), VERSION);
  const first = await (await backupRequest(app, "")).text();
  expect(first).toContain(label);
  expect.soft(first.includes("Save a backup")).toBe(false);
  expect
    .soft((await (await backupRequest(app, "?backup")).text()).includes("Save a backup"))
    .toBe(false);
  await checkBackupRequest(app, 409);
});

import * as swap from "./recovery-go-live.js";
it.each(["practice", "go back"])("withholds backups for %s", async (why) => {
  using back = vi.spyOn(swap, "goBackOffered");
  back.mockResolvedValue(why === "go back");
  const stamp = why === "practice" ? "preproduction" : "production";
  const roots = await failedBox(stamp, true, withBackupKey);
  const app = await failedApp(roots, VERSION);
  for (const query of ["", "?backup"] as const)
    expect.soft(await (await backupRequest(app, query)).text()).not.toContain("Save a backup");
  await checkBackupRequest(app, 409);
});

async function checkBackupRequest(app: Hono, expected: number) {
  const response = await backupRequest(app, backupKey);
  if (response.status === 303) {
    const cookie = response.headers.get("set-cookie")!.split(";")[0]!;
    expect((await backupRequest(app, "cancel", { cookie })).status).toBe(303);
  }
  expect(response.status).toBe(expected);
}

import * as downloads from "./backup-download.js";

it.each([
  ["no_key", VERSION, "The backup file could not be prepared."],
  ["older_key", VERSION, "The backup file could not be prepared."],
  ["over_limit", VERSION, "The backup is over 4\u00a0GB"],
  ["no_room", "migrations.incomplete", "The box does not have enough free space"],
  ["unknown", VERSION, "The backup file could not be prepared."],
] as const)("shows the recovery choices after a %s backup refusal", async (cause, code, words) => {
  const app = await failedApp(await failedBox("production", true, withBackupKey), code);
  const create = downloads.createBackupDownload;
  using spy = vi.spyOn(downloads, "createBackupDownload");
  spy.mockImplementation(async (deps) => {
    const download = await create(deps);
    if (cause !== "no_key")
      download.view = () => ({ status: "refused", id: "file", askedBy: "recovery", cause });
    return download;
  });
  const answer = await backupRequest(app, backupKey);
  const cookie = answer.headers.get("set-cookie")!.split(";")[0]!;
  await vi.waitFor(async () =>
    expect(await (await backupRequest(app, "progress", { cookie })).json()).toMatchObject({
      status: "refused",
      cause,
    }),
  );
  const page = await (await backupRequest(app, "?preparing", { cookie })).text();
  expect(page).toContain('role="alert"');
  expect(page).toContain(words);
  if (code === VERSION && cause !== "unknown") {
    expect(page).toContain("<h2>Recover the restaurant on another box</h2>");
    expect(page.indexOf("Recover the restaurant on another box")).toBeLessThan(page.indexOf(words));
    expect(page).not.toContain("backup key");
  }
  expect(page.includes('id="backup-password"')).toBe(cause === "unknown");
  expect(page).not.toContain(LOST);
  expect(page.includes("Without such a file, the other box starts empty.")).toBe(
    code === VERSION && cause !== "unknown",
  );
  expect(page.includes("The restaurant&#39;s data is still on this box.")).toBe(
    cause === "no_room",
  );
  if (cause === "no_key") expect(page).toContain("<strong>Join or recover</strong>");
  expect(page).not.toContain("&amp;backup=");
  expect(await (await backupRequest(app, "")).text()).toContain("&amp;backup=");
});

it("keeps the backup form open for a wrong master key on another device", async () => {
  const roots = await failedBox("production", true, withBackupKey);
  await mkdir(join(roots.root, ".vite"));
  await mkdir(join(roots.root, "assets"));
  await writeFile(join(roots.root, "assets/setup.js"), "export {}");
  await writeFile(
    join(roots.root, ".vite/manifest.json"),
    JSON.stringify({ "index.html": { file: "assets/setup.js" } }),
  );
  const app = await failedApp(roots, VERSION, { WAITRON_SETUP_APP_DIR: roots.root });
  const form = await (await backupRequest(app, "?backup")).text();
  expect(form).toMatch(/<setup-recovery-key [^]*name="masterKey"[^]*<\/setup-recovery-key>/);
  expect(form).toContain('src="/recovery-ui/assets/setup.js"');
  expect(form).not.toMatch(/name="email"|Use email and password/);
  expect(form).toContain('name="masterKey"');
  expect(form).toContain("Master key");
  expect(form).toContain("The file goes to Downloads on this device.");
  expect(form).not.toContain("Keep it safe");
  expect(form).not.toContain("To restore it, you need");
  expect(form).toMatch(/name="masterKey"[^]*It is on the first page of the recovery pack\./);
  expect(form).toContain('action="/recovery-api/backup?box-language=en-GB"');
  for (const options of [{ secure: false }, { address: "127.0.0.1" }]) {
    expect(await (await backupRequest(app, "?backup", options)).text()).not.toContain(
      'action="/recovery-api/backup',
    );
  }
  const answer = await backupRequest(app, new URLSearchParams("choice=move&masterKey=incorrect"));
  expect(answer.status).toBe(403);
  const page = await answer.text();
  expect(page).toContain('src="/recovery-ui/assets/setup.js"');
  expect(page).not.toMatch(/name="email"|Use email and password/);
  expect(page).toContain('aria-describedby="backup-password-error"');
  expect(page).toContain('id="backup-password-error">Wrong master key.</p>');
  expect(page).toContain("It is on the first page of the recovery pack.");
  expect(page).not.toContain('value="incorrect"');
});
