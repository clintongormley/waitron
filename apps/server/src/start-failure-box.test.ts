import { mountRecoveryBackup } from "./recovery-backup.js";
import { backupRequest } from "./testing/recovery-backup.js";
import { randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { dirname, join } from "node:path";
import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import { withNodeTransaction, writeNodeMembership } from "@waitron/db";
import {
  beginHandoverOperationTx,
  box,
  nodePairLink,
  recordHandoverRestrictionTx,
  type HandoverOperationState,
} from "@waitron/node-db";
import { loadKeyRing } from "@waitron/credentials";
import { establishNodeIdentity } from "./node-identity.js";
import { KEY_ENV } from "./testing/boot-harness.js";
import { hashPassword } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import {
  START_AGAIN_SET_ASIDE_DIR,
  setAsideDestinations,
  startAgainMarkerFor,
  writeStartAgainMarker,
} from "@waitron/provisioning";
import { TLS_JOINED_FILE } from "@waitron/store";
import { loadBoxEnv } from "./box-env.js";
import { runEntry, startServerOrFirstSetupResolution } from "./node-entry.js";
import { FRESH, readRecoveryState, writeRecoveryState } from "./recovery-state.js";
import { mountSetupChoice, movePath } from "./recovery-setup.js";
import { mayOpenSetup } from "./start-failure-box.js";
import { requireSuccessorGone } from "./restore-handover.js";
import { START_FAILURE_CAUSES } from "./start-failure-cause.js";
import { writeRelinquishmentMark } from "./stop-mark.js";
import { holdChartNamingMainBox, signedMembershipDoc } from "./testing/membership-doc-fixture.js";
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
  (name: string): Arrange =>
  async (_databases, stateDir) => {
    await mkdir(dirname(join(stateDir, name)), { recursive: true });
    await writeFile(join(stateDir, name), "{}");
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
    ...{ displayName: "Robin", role: "admin", status: "active" },
    passwordHash: hashPassword("right"),
  });
const typed = new URLSearchParams({ choice: "move", password: "right" });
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
  const plain = html.replace(/<\/?strong>/g, "");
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
async function openSetup(app: Hono, body = typed) {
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
  expect(setup).toContain("Administrator password");
  expect(setup).toContain("<h1>Open setup</h1>");
  expect(setup).toContain(">Open setup</button>");
  expect(setup).toContain(
    "The box does not send invoices to the tax agency from the data it sets aside.",
  );
  const http = await app.request("/recovery-api/setup", {
    method: "POST",
    body: typed,
    headers: { "Accept-Language": "en-GB" },
  });
  expect(await http.text()).toContain("The choice was sent over an insecure connection.");
  const wrong = new URLSearchParams({ choice: "move", password: "bad" });
  expect((await secureRequest(app, "/recovery-api/setup", "", wrong)).status).toBe(403);
  const accepted = await secureRequest(app, "/recovery-api/setup?box-language=es-ES", "", typed);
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

it("a readable restaurant without an administrator password has no setup row", async () => {
  const app = await failedApp(await failedBox("production", true), "server.config_invalid");
  expect((await reportAndPage(app)).page.body).not.toContain("setup=");
  expect((await secureRequest(app, "/recovery-api/setup", "", typed)).status).toBe(409);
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
    expect((await secureRequest(app, "/recovery-api/setup", "", typed)).status).toBe(404);
    expect((await app.request("/recovery-api/status")).status).toBe(200);
  }
});

it("a handover mark closes setup only while its box ID is known", async () => {
  const roots = await failedBox("production", true, all(handedOver, withAdmin));
  await garbage(join(roots.venueDir, "node.db"));
  const known = await failedApp(roots, "server.config_invalid");
  expect((await secureRequest(known, "/recovery-api/setup", "", typed)).status).toBe(404);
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
    expect((await secureRequest(app, "/recovery-api/setup", "", typed)).status).toBe(409);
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
      expect((await shown(app)).ways).toEqual([...SWITCH, "If the spare box does not work"]);
    expect((await secureRequest(app, "/recovery-api/setup", "", typed)).status).toBe(expected);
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
        expect(await (await secureRequest(app, "/recovery-api/setup", "", typed)).text()).toContain(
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
const LOST = "Sales made after the last backup may be lost.";
const OFF = "Shut down this box.";
const SCAN = "Scan the QR code on the spare box with a till or phone on the restaurant's network.";
const STEPS = [
  OFF,
  "Open the setup page of a Waitron box that is not set up yet.",
  "Choose Join or recover a restaurant, then choose a backup that is not kept on this box.",
];
const page = (lines: string[], ...ways: string[]) => ({ lines, ways });
const withSpace = ({ lines, ways }: ReturnType<typeof page>) =>
  page(lines, ...ways, "What is using the space");
const NOTHING = page([]);
const STOPPED = page([UNUSABLE]);
const RECOVER = page([UNUSABLE, LOST], "Recover the restaurant on another box", ...STEPS);
const SWITCH = ["Switch to the spare box", OFF, SCAN];
const IF_OTHER = [
  "If another box is already set up for this restaurant",
  OFF,
  "Scan the QR code on the other box with a till or phone on the restaurant's network.",
];
const IF_NONE = "If no other box is set up for this restaurant";
const BOTH = page([UNUSABLE, LOST], ...IF_OTHER, IF_NONE, ...STEPS);
const IS_SPARE = page([SPARE]);
const REPLACED = page([ELSEWHERE, UNUSABLE]);

const UNKNOWN = "server.internal";
const FULL = "storage.disk_full";
const MISSING = "append_only.triggers_changed";
const VERSION = "provisioning.schema_mismatch";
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
  [UNKNOWN]: page([ELSEWHERE]),
  [VERSION]: REPLACED,
  [FULL]: withSpace(REPLACED),
};
const WRONG = "deployment.environment_mismatch";
const NOT_MAIN = "This is not the main box, and it cannot use its data";
const ORDINARY = "This box cannot use this restaurant&#39;s data";
const REAL = "The data is from real sales, and this box is set up for practice.";
const replaced = { ...elsewhere, [WRONG]: page([ELSEWHERE, REAL]) };
const silent = { [UNKNOWN]: NOTHING, [VERSION]: STOPPED, [FULL]: withSpace(STOPPED) };
const alone = { [UNKNOWN]: NOTHING, [VERSION]: RECOVER, [FULL]: withSpace(RECOVER) };

it("lists every handover cause", () => {
  expect(Object.keys(handovers)).toContain(WAITING);
  expect(Object.keys(handovers).length).toBeGreaterThan(1);
});

it.each<[string, Arrange, Record<string, object>, ("production" | "preproduction")?]>([
  ["a main box alone", all(), alone],
  ["a practice box", all(), silent, "preproduction"],
  [
    "a main box with a spare",
    paired,
    {
      [UNKNOWN]: page([], ...SWITCH),
      [WRONG]: page(
        [
          REAL,
          "The box does not send invoice records to the tax agency from the data it sets aside.",
        ],
        "Recover from backup",
        "Set up again",
      ),
      [FULL]: withSpace(page([UNUSABLE], ...SWITCH)),
      [MISSING]: page([], ...SWITCH),
      "migrations.incomplete": page(["The restaurant's data is still on this box."], ...SWITCH),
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
    { [UNKNOWN]: page([], ...IF_OTHER), [VERSION]: BOTH },
  ],
])("%s: the lines and the ways out", async (_, arrange, pages, stamp = "production") => {
  const roots = await failedBox(stamp, true, arrange);
  const drawn: Record<string, object> = {};
  for (const code of Object.keys(pages)) drawn[code] = await failedPage(roots, code);
  expect(drawn).toEqual(pages);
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
    for (const to of ["bookings/off", "go-live/back", "restore/discard", "environment/start-again"])
      expect([to, (await confirmReset(app, typed, true, undefined, to)).status]).toEqual([to, 409]);
  },
);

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
  const answer = await confirmReset(app, typed, true, undefined, "environment/start-again");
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
  for (const to of ["bookings/off", "go-live/back", "restore/discard"])
    expect((await confirmReset(app!, form, true, undefined, to)).status).toBe(409);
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

it.each([
  ["a joined spare", paired],
  ["a spare", spare],
  ["a handover", move(nodeId, other, "filing_relinquished")],
  ["a replacement", superseded],
] as const)(
  "refuses a stopped backup after %s even with the administrator password",
  async (_, arrange) => {
    const roots = await failedBox("production", true, all(withAdmin, arrange));
    const app = new Hono();
    mountRecoveryBackup(
      app,
      { roots, baseEnv: {} },
      () => true,
      async () => "",
      () => {},
      () => {},
    );
    expect((await backupRequest(app, typed)).status).toBe(409);
  },
);

it("requires the offer, another device and an administrator password before making a backup", async () => {
  const roots = await failedBox("production", true, withAdmin);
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
  expect((await backupRequest(app, typed)).status).toBe(409);
  offered = true;
  expect((await backupRequest(app, typed, { address: "127.0.0.1" })).status).toBe(403);
  expect((await backupRequest(app, typed, { secure: false })).status).toBe(403);
  expect((await backupRequest(app, new URLSearchParams("choice=move"))).status).toBe(400);
  const wrong = new URLSearchParams("choice=move&password=incorrect");
  expect((await backupRequest(app, wrong)).status).toBe(403);
  const started = await backupRequest(app, typed);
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
  const roots = await failedBox("production", true, withAdmin);
  const app = await failedApp(roots, code);
  const page = await (await backupRequest(app, "")).text();
  expect(page.includes("&amp;backup=")).toBe(expected === 303);
  if (code === VERSION) {
    expect(page).toContain(UNUSABLE);
    expect(page).toContain("then the backup you saved");
    expect(page).not.toContain(LOST);
    for (const options of [{ secure: false }, { address: "127.0.0.1" }])
      expect(await (await backupRequest(app, "", options)).text()).not.toContain("Save a backup");
  } else if (code === "migrations.incomplete") {
    expect(page).not.toContain("then the backup you saved");
    expect(page).toContain("The restaurant&#39;s data is still on this box.");
  }
  await checkBackupRequest(app, expected);
});

it.each([UNKNOWN, MISSING])("offers a backup after a failed press for %s", async (code) => {
  const roots = await failedBox("production", true, withAdmin);
  const app = await failedApp({ ...roots, state: { ...roots.state, triedAgain: true } }, code);
  const page = await (await backupRequest(app, "")).text();
  expect(page).toContain("Waitron tried again and did not start.");
  expect(page).toContain('<button type="submit" class="secondary">Try again</button>');
  expect(page).toContain("Save a backup");
  expect(page).toContain("then the backup you saved");
  expect(page).not.toContain("Another box cannot start from this backup");
  await checkBackupRequest(app, 303);
});

it("allows a backup after an altered invoice protection stopped trading, without reopening other choices", async () => {
  const roots = await failedBox("production", true, withAdmin);
  await writeRecoveryState(roots.stateDir, {
    ...roots.state,
    lastErrorCode: "append_only.triggers_changed",
    refused: true,
    refusedTriggers: { missing: [], altered: ["sales_append_only_delete"] },
  });
  const deps = entryDeps(roots);
  await runEntry(deps);
  const app = deps.serveRecovery.mock.calls[0]![0];
  for (const action of ["reset", "go-live/back", "bookings/off"]) {
    expect((await app.request("/recovery-api/" + action, { method: "POST" })).status).toBe(404);
  }
  const first = await (await backupRequest(app, "")).text();
  expect(first).toContain("Save a backup");
  expect(first).toContain(LOST);
  expect(first).not.toContain("then the backup you saved");
  const form = await (await backupRequest(app, "?backup")).text();
  expect(form).toContain("Another box cannot start from this backup");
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
  const app = await failedApp(await failedBox("production", true, withAdmin), VERSION);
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
  const roots = await failedBox(stamp, true, withAdmin);
  const app = await failedApp(roots, VERSION);
  for (const query of ["", "?backup"] as const)
    expect.soft(await (await backupRequest(app, query)).text()).not.toContain("Save a backup");
  await checkBackupRequest(app, 409);
});

async function checkBackupRequest(app: Hono, expected: number) {
  const response = await backupRequest(app, typed);
  if (response.status === 303) {
    const cookie = response.headers.get("set-cookie")!.split(";")[0]!;
    expect((await backupRequest(app, "cancel", { cookie })).status).toBe(303);
  }
  expect(response.status).toBe(expected);
}

import * as downloads from "./backup-download.js";

it.each([
  ["no_key", VERSION, "this box holds no backup key."],
  ["older_key", VERSION, "backups still use the previous backup key."],
  ["over_limit", VERSION, "The backup is over 4\u00a0GB"],
  ["no_room", "migrations.incomplete", "The box does not have enough free space"],
  ["unknown", VERSION, "The backup file could not be prepared."],
] as const)("shows the recovery choices after a %s backup refusal", async (cause, code, words) => {
  const app = await failedApp(await failedBox("production", true, withAdmin), code);
  const create = downloads.createBackupDownload;
  using spy = vi.spyOn(downloads, "createBackupDownload");
  spy.mockImplementation(async (deps) => {
    const download = await create(deps);
    if (cause !== "no_key")
      download.view = () => ({ status: "refused", id: "file", askedBy: "recovery", cause });
    return download;
  });
  const answer = await backupRequest(app, typed);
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
  expect(page.includes('id="backup-password"')).toBe(cause === "unknown");
  expect(page.includes(LOST)).toBe(code === VERSION && cause !== "unknown");
  expect(page).not.toContain("The restaurant&#39;s data is still on this box.");
  expect(page).not.toContain("&amp;backup=");
  expect(await (await backupRequest(app, "")).text()).toContain("&amp;backup=");
});

it("keeps the backup form open for a wrong administrator password on another device", async () => {
  const app = await failedApp(await failedBox("production", true, withAdmin), VERSION);
  const form = await (await backupRequest(app, "?backup")).text();
  expect(form).toContain("To restore it, you need the master key");
  expect(form).toContain('action="/recovery-api/backup?box-language=en-GB"');
  for (const options of [{ secure: false }, { address: "127.0.0.1" }]) {
    expect(await (await backupRequest(app, "?backup", options)).text()).not.toContain(
      'action="/recovery-api/backup',
    );
  }
  const answer = await backupRequest(app, new URLSearchParams("choice=move&password=incorrect"));
  expect(answer.status).toBe(403);
  const page = await answer.text();
  expect(page).toContain('aria-describedby="backup-password-error"');
  expect(page).toContain(
    'id="backup-password-error">This is not an administrator&#39;s password.</p>',
  );
  expect(page).not.toContain('value="incorrect"');
});
