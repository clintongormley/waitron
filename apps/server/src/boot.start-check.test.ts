import * as restoreRequest from "./restore-request.js";
import { AppError } from "@waitron/shared";
import { TEST_MASTER_KEY } from "../test/bucket-restore-command.js";
import { readNodeModeRow } from "@waitron/node-db";
import { failedTradingPage, reportAndPage } from "./testing/start-failure-report.js";
import { seedModuleSettings } from "../test/module-settings.js";
import { seedVenueSettings } from "@waitron/db/testing/seed.js";
import { saveVenueFields } from "@waitron/db";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import {
  copyMigrationsRoot,
  TRADING_BOOT_KEY_ENV as KEY_ENV,
  tradingBootEnv,
} from "./testing/boot-trading-fixture.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { eq, sql } from "drizzle-orm";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  nodes,
  readNodeMembership,
  stampDeployment,
  writeNodeMembership,
  withTransaction,
  withNodeTransaction,
} from "@waitron/db";
import { useVenueDb, type VenueDb } from "@waitron/db/testing/venue-db.js";
import { loadKeyRing, sealNodeSigningKeyTx } from "@waitron/credentials";
import { Hono } from "hono";
import { persons, startManagementSession, webauthnCredentials } from "@waitron/identity";
import { signingPasskey } from "@waitron/identity/test/passkey-signer.js";
import type { WaitronModule } from "@waitron/module";
import { FakeLitestream } from "@waitron/stream/testing/fake-litestream.js";
import { SwitchableStore } from "@waitron/stream/testing/switchable-store.js";
import { readPointer } from "@waitron/stream";
import { mountStreamApi } from "./stream-api.js";
import { mintNextMembershipDocument } from "./membership-mint.js";
import { createTurns } from "./backup-turns.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { StreamHost, writeStreamSettings } from "./stream-host.js";
import { HELD_BACKUP_KEY, holdRecoveryKey, USABLE_RECOVERY_KEY } from "./testing/recovery-key.js";
import { rememberCheckedAddressesIn } from "./mirror-bundle-fetch.js";
import { mintSelfSignedServerCert } from "./self-signed-cert.js";
import { ALL_MODULES } from "./modules.js";
import { standbyContract, allocatedStandbyModules } from "./testing/allocated-contract.js";
import {
  joinAsBundleAnswer,
  joiningBox,
  mountBoxJoin,
  signedInCookie,
} from "./testing/box-join.js";
import { signEnvelope } from "@waitron/handover";
import {
  generateNodeKeyPair,
  buildNextMembershipDocument,
  signDocumentBody,
  type MembershipDocumentBody,
  type NodeStanding,
  type SignedMembershipDocument,
} from "@waitron/membership";
import { emptyDrainResult } from "@waitron/fiscal";
import { changeSinceCopy } from "../../../scripts/box/upgrades/copy.mjs";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  nodeHandoverEvents,
  readHandoverRestriction,
  recordHandoverRestrictionTx,
  writeMirrorLink,
} from "@waitron/node-db";
import { mintBoxAuthority, startBoxServer } from "./testing/box-authority.js";
import type { StartedServer, StartServerSeams } from "./boot.js";
import { boxHostnameFor } from "./box-name.js";
import { establishNodeIdentity, readNodeIdentityKey } from "./node-identity.js";
import { removeStandby } from "./membership-removal.js";
import type { PeerStatusBody } from "./peer-status-api.js";
import type { StartPeerCheckOutcome } from "./start-peer-check.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { fakeMdnsSocket } from "./testing/fake-mdns-socket.js";
import { adoptRetainedListeners } from "./testing/retained-http-adoption.mjs";
import { retainHttpListener } from "./testing/retained-http-listener.js";
import { listener } from "./testing/ephemeral-listener.js";
import { pinMainBoxKey } from "./testing/pinned-main-box.js";
import { distinctBoxNodeId } from "./testing/distinct-box-name.js";
import { setupVenue } from "./testing/venue-fixtures.js";
import { saveSmtpForTest } from "./testing/saved-smtp.js";
import { smtpRig } from "./testing/smtp-settings-fixture.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { beforeServerStarts, startServer, startConfiguredServer, httpPort } =
  ephemeralServerFixture();

// The fiscal drain files nothing; these cases look only at how the box starts.
vi.mock("@waitron/module", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@waitron/module")>();
  return {
    ...actual,
    fiscalSlot: (...args: Parameters<typeof actual.fiscalSlot>) => ({
      ...actual.fiscalSlot(...args),
      drain: () => Promise.resolve(emptyDrainResult()),
    }),
  };
});

vi.mock("./mirror-bundle-fetch.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./mirror-bundle-fetch.js")>();
  return { ...actual, rememberCheckedAddressesIn: vi.fn(actual.rememberCheckedAddressesIn) };
});

vi.mock("./modules.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./modules.js")>();
  return { ...actual, ALL_MODULES: [...actual.ALL_MODULES] };
});

const migrations = migrationOptionsFor(manifestSets(), null);
const OWN_URL = "https://box.example";
const SPARE = { nodeId: "00000000-0000-4000-8000-0000000000cc", ...generateNodeKeyPair() };

let server: StartedServer | undefined;
let peer: Server | undefined;
const scratch: string[] = [];
const suite = useVenueDb({ migrations });
const spareSuite = useVenueDb({ migrations });

afterEach(async () => {
  listener.configured = false;
  try {
    if (server !== undefined) await server.close();
    if (peer !== undefined) await new Promise((done) => peer!.close(done));
  } finally {
    server = undefined;
    peer = undefined;
    for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
  }
});

/** SPARE's side: a status signed with its key, echoing the box's nonce; `box` is the asker's id. */
async function startPeer(answer: (box: string) => Partial<PeerStatusBody>) {
  peer = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const query = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
        signerNodeId: string;
        body: { nonce: string };
      };
      const body = {
        nonce: query.body.nonce,
        heldMembership: null,
        restriction: null,
        openOperation: null,
        requestedOperation: null,
        ...answer(query.signerNodeId),
      };
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(signEnvelope("status", body as never, SPARE)));
    });
  });
  return listenPeer(peer);
}

async function listenPeer(peer: ReturnType<typeof createServer>) {
  peer.listen(0, "127.0.0.1");
  await once(peer, "listening");
  const address = peer.address();
  if (address === null || typeof address === "string") throw new Error("no peer address");
  return `http://127.0.0.1:${address.port}`;
}

interface Booted {
  nodeId: string;
  /** The environment the box started with, to start the same box again. */
  env: Record<string, string>;
  lines: Record<string, unknown>[];
  acceptingSales: unknown;
}

/**
 * Sets up a main box whose held chart lists SPARE at `spareUrl`, with SPARE's `nodes` row only when
 * `joined`, then starts it. `chart` signs a further chart with SPARE's key.
 */
async function boot(
  suite: VenueDb,
  options: {
    spareUrl: string;
    joined: boolean;
    safeMode?: boolean;
    pinned?: boolean;
    enrolled?: boolean;
    beforeStart?: (nodeId: string) => Promise<void>;
    seams?: StartServerSeams;
    /** A fixed HTTP port, bound as given rather than replaced by an ephemeral one. */
    port?: number;
    httpHost?: string;
  },
): Promise<Booted> {
  beforeServerStarts();
  // The enrolled case's join refuses a main box whose name is SPARE's.
  const venue = await setupVenue(suite.db, {
    nodeId: distinctBoxNodeId([SPARE.nodeId], randomUUID()),
  });
  const nodeId = venue.cfg.nodeId;
  const ring = loadKeyRing(KEY_ENV);
  await establishNodeIdentity({ ownerDb: suite.db, node: suite.node, ring }, nodeId);
  await stampDeployment(suite.db, "preproduction");
  if (options.joined) {
    await suite.db.insert(nodes).values({
      id: SPARE.nodeId,
      name: "Spare",
      publicKey: SPARE.publicKey,
    });
    // Stands in for A947 3b's join step, which must make the chart vouch for a joined box's key.
    if (options.pinned !== false) await pinMainBoxKey(suite.node, nodeId, SPARE);
  }
  const body: MembershipDocumentBody = {
    term: 1,
    nodes: [
      { nodeId, contactUrl: OWN_URL, standing: "serving-primary" },
      { nodeId: SPARE.nodeId, contactUrl: options.spareUrl, standing: "serving-secondary" },
    ],
  };
  await writeNodeMembership(suite.db, {
    body,
    signerNodeId: nodeId,
    signature: signDocumentBody(body, await readNodeIdentityKey(suite.node, ring, nodeId)),
    endorsements: [],
  });
  const dir = await mkdtemp(join(tmpdir(), "waitron-boot-start-check-"));
  scratch.push(dir);
  const migrationsRoot = join(dir, "migrations");
  await copyMigrationsRoot(migrationsRoot);
  await seedModuleSettings(suite.db, { "fiscal-none": false });
  const env: Record<string, string> = {
    ...tradingBootEnv(suite.db, dir, nodeId, migrationsRoot),
    WAITRON_MANAGEMENT_ORIGIN: "https://dashboard.example",
    WAITRON_MANAGEMENT_RP_ID: "dashboard.example",
    WAITRON_CLOUD_ORIGIN: "https://cloud.example",
    WAITRON_FISCAL_TEST_SUBMISSIONS: "enabled",
    ...(options.port === undefined ? {} : { WAITRON_HTTP_PORT: String(options.port) }),
    ...(options.httpHost === undefined ? {} : { WAITRON_HTTP_HOST: options.httpHost }),
  };
  if (options.enrolled) {
    await mkdir(join(dir, "tls"), { recursive: true });
    const ca = mintSelfSignedServerCert({
      hostnames: ["waitron.local"],
      ipAddresses: [],
      now: new Date(),
    });
    await writeFile(join(dir, "tls", "ca.crt"), ca.caCertPem);
    await writeFile(join(dir, "tls", "ca.key"), ca.caKeyPem);
    await holdRecoveryKey(dir);
    const [admin] = await suite.db
      .select({ id: persons.id })
      .from(persons)
      .where(eq(persons.email, "owner@example.test"));
    const fixture = standbyContract(nodeId, SPARE.nodeId, admin!.id);
    const held = fixture.request("reserve");
    const app = new Hono();
    mountBoxJoin(app, {
      appDb: suite.db,
      node: suite.node,
      ring,
      stateDir: dir,
      boxHostname: "waitron.local",
      advertisedOrigin: OWN_URL,
      designated: { nodeId },
      wakeSpareJoin: () => {},
    });
    const original = [...ALL_MODULES];
    (ALL_MODULES as WaitronModule[]).splice(
      0,
      ALL_MODULES.length,
      ...allocatedStandbyModules(original, fixture),
    );
    try {
      const response = await joinAsBundleAnswer(app, {
        box: joiningBox("10.40.0.1", {
          identity: SPARE,
          contactUrl: options.spareUrl,
          storeUrl: `https://${new URL(options.spareUrl).hostname}:7443`,
        }),
        sent: { cookie: await signedInCookie(suite.db, admin!.id) },
        moduleOperation: { binding: held.binding, input: held.input },
      });
      expect(response.status, JSON.stringify(await response.json())).toBe(200);
    } finally {
      (ALL_MODULES as WaitronModule[]).splice(0, ALL_MODULES.length, ...original);
    }
  }
  if (options.safeMode) {
    expect(await readNodeModeRow(suite.node, nodeId)).toBeNull();
    const app = await failedTradingPage({ stateDir: dir, venueDir: env.WAITRON_VENUE_DIR! }, env);
    expect((await reportAndPage(app)).page.body).toContain("&amp;safe=");
    await writeFile(join(dir, "safe-mode.json"), JSON.stringify({ nodeId }));
  }
  await options.beforeStart?.(nodeId);
  const lines: Record<string, unknown>[] = [];
  const original = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: unknown, ...rest: unknown[]) => {
    for (const line of String(chunk).split("\n").filter(Boolean)) {
      try {
        lines.push(JSON.parse(line) as Record<string, unknown>);
      } catch {
        // Not a log line.
      }
    }
    return (original as (...args: unknown[]) => boolean)(chunk, ...rest);
  }) as typeof process.stdout.write;
  try {
    server =
      options.port === undefined
        ? await startServer(env, env, { ...options.seams, timings: { maxTickMs: 600000 } })
        : await startConfiguredServer(env, env, {
            ...options.seams,
            timings: { maxTickMs: 600000 },
          });
    // The fixture honours a fixed port only during the call; the normal start after a wait binds
    // later, so the case keeps it honoured until its own end.
    if (options.port !== undefined) listener.configured = true;
  } finally {
    process.stdout.write = original;
  }
  // A configured listener may still be binding when the start returns.
  const { acceptingSales } = await vi.waitFor(async () => {
    const answer = await fetch(`http://127.0.0.1:${options.port ?? httpPort()}/api/node`);
    return (await answer.json()) as { acceptingSales: unknown };
  });
  return { nodeId, env, lines, acceptingSales };
}

const WAIT_ON_SPARE: StartPeerCheckOutcome = {
  result: "wait",
  successorNodeId: null,
  waitingOn: [SPARE.nodeId],
};

function startChecks(lines: Record<string, unknown>[]) {
  return lines
    .filter((l) => l.event === "handover.start_check")
    .map(({ result, peers }) => ({ result, peers }));
}

function spareChart(
  term: number,
  entries: [string, NodeStanding, string][],
): SignedMembershipDocument {
  const body: MembershipDocumentBody = {
    term,
    nodes: entries.map(([nodeId, standing, contactUrl]) => ({ nodeId, standing, contactUrl })),
  };
  return {
    body,
    signerNodeId: SPARE.nodeId,
    signature: signDocumentBody(body, SPARE.privateKey),
    endorsements: [],
  };
}

describe("the start check on a real start", () => {
  it.each(["before", "after", "interrupted with backup", "interrupted without backup"])(
    "a returning enrolled main checks the spare’s backup at carry-on (%s)",
    async (when) => {
      const bucket = new SwitchableStore(() => new Date());
      const litestream = new FakeLitestream();
      let publisher: StreamHost | undefined;
      let publishCopy!: () => Promise<void>;
      const restarted = vi.fn();
      let answering = false;
      const seams: StartServerSeams = {
        peerCheck: async () => ({
          ...(answering && {
            peerAnswered: true as const,
            reply: { urls: ["https://spare.example"] },
          }),
          result: "wait",
          successorNodeId: null,
          waitingOn: [SPARE.nodeId],
        }),
        waitingStart: { intervalMs: 60_000, secure: () => true },
        stream: { store: bucket, mainCheckIntervalMs: 5 },
        restart: restarted,
      };
      try {
        const booted = await boot(suite, {
          spareUrl: "https://spare.example",
          joined: true,
          pinned: false,
          enrolled: true,
          seams,
          beforeStart: async (nodeId) => {
            const settings = {
              region: "eu-west-1",
              bucket: "copies",
              prefix: "",
              accessKeyId: "test",
              secretAccessKey: "test-secret",
            };
            await withTransaction(suite.db, (tx) =>
              saveVenueFields(tx, { streamId: "c0000000-0000-4000-8000-000000000002" }, null),
            );
            await withTransaction(suite.db, (tx) =>
              writeStreamSettings(tx, loadKeyRing(KEY_ENV), settings, null),
            );
            const held = (await readNodeMembership(suite.db))!;
            await seedVenueSettings(spareSuite.db, {
              name: "Standby venue",
              invoiceLocales: ["es"],
            });
            await withTransaction(spareSuite.db, (tx) =>
              saveVenueFields(tx, { streamId: "c0000000-0000-4000-8000-000000000002" }, null),
            );
            await writeNodeMembership(
              spareSuite.db,
              buildNextMembershipDocument({
                heldDocument: held,
                endorsements: held.endorsements,
                nodes: [
                  { nodeId, contactUrl: OWN_URL, standing: "sell-only" },
                  {
                    nodeId: SPARE.nodeId,
                    contactUrl: "https://spare.example",
                    standing: "serving-primary",
                  },
                ],
                signerNodeId: SPARE.nodeId,
                signerPrivateKey: SPARE.privateKey,
              }),
            );
            await withNodeTransaction(spareSuite.node, (tx) =>
              sealNodeSigningKeyTx(tx, loadKeyRing(KEY_ENV), SPARE.nodeId, SPARE.privateKey),
            );
            // Setup writes backup key 1 before any Save.
            const recoveryKey = USABLE_RECOVERY_KEY;
            publisher = new StreamHost({
              db: spareSuite.db,
              node: spareSuite.node,
              ring: loadKeyRing(KEY_ENV),
              nodeId: SPARE.nodeId,
              venueDir: dirname(
                spareSuite.db.all<{ file: string }>(sql`pragma database_list`)[0]!.file,
              ),
              stateDir: scratch[0]!,
              litestreamBin: "litestream",
              log: () => {},
              now: () => new Date(),
              isPrimary: () => true,
              readRecoveryKey: async () => ({ key: recoveryKey, numbered: HELD_BACKUP_KEY }),
              refreshSealedState: async () => "sealed",
              store: bucket,
              spawn: litestream.spawn,
            });
            const [admin] = await suite.db
              .select()
              .from(persons)
              .where(eq(persons.email, "owner@example.test"));
            await seedPersons(spareSuite.db, { ...admin!, role: "admin" });
            const session = await withTransaction(spareSuite.db, async (tx) => {
              const session = await startManagementSession(tx, {
                method: "password",
                personId: admin!.id,
              });
              await setFreshManagementSignIn(tx, session.token);
              return session;
            });
            const streamApp = new Hono();
            mountStreamApi(
              streamApp,
              {
                db: spareSuite.db,
                node: spareSuite.node,
                nodeId: SPARE.nodeId,
                ring: loadKeyRing(KEY_ENV),
                stream: publisher,
                isPrimary: () => true,

                readRecoveryKey: async () => recoveryKey,
                sealedState: { refresh: async () => "sealed" },
                probe: async () => ({ ok: true }),
                prepareEncryption: async () => ({ ok: true }),
                turns: createTurns(),
              },
              () => {},
            );
            // Stream Save stands in for A947 3b-5's backup.env provisioning, not promotion itself.
            const saved = await streamApp.request("/api/backup/stream", {
              method: "PUT",
              headers: {
                "content-type": "application/json",
                cookie: `${MANAGEMENT_COOKIE}=${session.token}`,
              },
              body: JSON.stringify({
                endpoint: "",
                region: settings.region,
                bucket: settings.bucket,
                prefix: "",
                accessKeyId: settings.accessKeyId,
                secretAccessKey: settings.secretAccessKey,
              }),
            });
            expect(saved.status, await saved.text()).toBe(200);
            await vi.waitFor(() => expect(litestream.running()).toBeDefined());
            publishCopy = async () => {
              const generation = (publisher!.status() as { generation: string }).generation;
              bucket.upload(`${generation}/0000/0000000000000001-0000000000000001.ltx`);
              await vi.waitFor(
                async () =>
                  expect(
                    (await readPointer(bucket, "c0000000-0000-4000-8000-000000000002"))?.pointer
                      .body,
                  ).toMatchObject({ nodeId: SPARE.nodeId, term: 3 }),
                { timeout: 10_000 },
              );
            };
            if (when.startsWith("interrupted")) {
              const replacement = (await readNodeMembership(spareSuite.db))!;
              await withNodeTransaction(suite.node, (tx) =>
                recordHandoverRestrictionTx(tx, {
                  nodeId,
                  kind: "superseded",
                  operationId: null,
                  successorNodeId: SPARE.nodeId,
                  membershipTerm: 3,
                }),
              );
              await writeNodeMembership(
                suite.db,
                await mintNextMembershipDocument(
                  { db: suite.db, node: suite.node, ring: loadKeyRing(KEY_ENV) },
                  {
                    heldDocument: replacement,
                    nodes: held.body.nodes,
                    signerNodeId: nodeId,
                    verifyHeld: "stored-keys",
                  },
                ),
              );
            }
            if (when === "before" || when === "interrupted with backup") await publishCopy();
          },
        });
        expect(booted.acceptingSales).toBe(false);
        const carried = await fetch(`http://127.0.0.1:${httpPort()}/carry-on`, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            email: "owner@example.test",
            password: "dashPass123",
            switchedOff: "yes",
            noOtherRecovery: "yes",
          }),
        });
        if (when.startsWith("interrupted")) {
          const refused = when === "interrupted with backup";
          expect(carried.status).toBe(refused ? 409 : 200);
          expect((await readNodeMembership(suite.db))!.body.term).toBe(4);
          const stop = await readHandoverRestriction(suite.node, booted.nodeId);
          if (refused) {
            expect(stop).toMatchObject({ successorNodeId: SPARE.nodeId, membershipTerm: 3 });
            expect(await suite.node.select().from(nodeHandoverEvents)).toEqual([]);
            const refusal = await carried.text();
            expect(refusal).toContain("https://spare.example");
            expect(refusal).toContain('value="restore"');
            const base = `http://127.0.0.1:${httpPort()}`;
            const restore = (password = "dashPass123") =>
              fetch(base + "/carry-on", {
                method: "POST",
                redirect: "manual",
                body: new URLSearchParams({
                  email: "owner@example.test",
                  password,
                  switchedOff: "yes",
                  noOtherRecovery: "yes",
                  decision: "restore",
                }),
              });
            const wrong = await restore("wrong");
            expect(wrong.status).toBe(401);
            for (const html of [refusal, await wrong.text()]) {
              expect.soft(html).toContain('class="form-message" role="alert"');
              expect.soft(html).toContain("<h2>Use the other box</h2>");
              expect.soft(html).toContain("https://spare.example");
              expect.soft(html).toContain("<h2>Recover from backup</h2>");
              expect.soft(html).toContain("Sales made after the last backup may be lost.");
              expect.soft(html).toContain("Another box has published a newer signed backup");
              expect.soft(html).toContain('value="restore"');
              expect.soft(html).not.toContain("is off, this box can take over");
            }
            answering = true;
            const live = await restore();
            expect(live.status).toBe(409);
            expect(live.headers.has("set-cookie")).toBe(false);
            const answer = await live.text();
            expect(answer).toContain("The other box answered");
            expect(answer).toContain("This box is not taking sales.");
            answering = false;
            bucket.down = true;
            const unavailable = await restore();
            expect(unavailable.status).toBe(409);
            const retry = await unavailable.text();
            expect(retry).toContain("Request unsuccessful, please try again.");
            expect(retry).toContain('value="restore"');
            expect(retry).toContain("Open the other box");
            bucket.down = false;
            const opened = await restore();
            expect(opened.status).toBe(303);
            expect(opened.headers.get("location")).toBe("/?recover=live");
            const cookie = opened.headers.get("set-cookie")!.split(";")[0]!;
            const stoppedPage = async (after: string) => {
              const home = await fetch(`http://127.0.0.1:${httpPort()}/`, {
                headers: { cookie, accept: "text/html", "accept-language": "en-GB" },
              });
              const html = await home.text();
              expect.soft(html, after).toContain('value="restore"');
              expect.soft(html, after).toContain("Open the other box");
              expect(await readHandoverRestriction(suite.node, booted.nodeId)).toEqual(stop);
            };
            await stoppedPage("Back");
            const session = await fetch(base + "/setup-api/status", { headers: { cookie } });
            const settings = await session.json();
            expect(settings).toMatchObject({
              liveRestoreOnly: true,
              savedBucket: {
                bucket: "copies",
                region: "eu-west-1",
                accessKeyId: "test",
                prefix: "",
              },
            });
            expect(JSON.stringify(settings)).not.toContain("test-secret");
            expect(settings.savedBucket).not.toHaveProperty("secretAccessKey");
            const post = (route: string, auth = cookie) =>
              fetch(base + route, {
                method: "POST",
                headers: { cookie: auth, "content-type": "application/json" },
                body: "{}",
              });
            const preview = "/setup-api/restore-bucket/preview";
            expect((await post(preview, "")).status).toBe(404);
            expect((await post(preview)).status).toBe(400);
            answering = true;
            expect((await post("/setup-api/restore-bucket")).status).toBe(409);
            answering = false;
            expect((await post("/setup-api/restore-bucket")).status).toBe(400);
            const lastCheck = vi.fn();
            const stage = vi
              .spyOn(restoreRequest, "stageStreamRestore")
              .mockImplementationOnce(async (input) => {
                answering = true;
                lastCheck(await input.emergencyRestore?.());
                throw new AppError("setup.not_ready", {});
              });
            try {
              await fetch(base + "/setup-api/restore-bucket", {
                method: "POST",
                headers: { cookie, "content-type": "application/json" },
                body: JSON.stringify({
                  bucket: { ...settings.savedBucket, secretAccessKey: "" },
                  masterKey: TEST_MASTER_KEY,
                  selectedSourceId: "stream:reviewed-copy",
                  recoveryOperation: {
                    binding: {
                      module: "test-regime",
                      action: "restore",
                      eventId: randomUUID(),
                      sourceId: "stream:reviewed-copy",
                      targetNodeId: SPARE.nodeId,
                    },
                    input: {},
                  },
                  nodeRecoverySecret: "node-paper-key",
                }),
              });
              expect(lastCheck).toHaveBeenCalledExactlyOnceWith(false);
            } finally {
              stage.mockRestore();
              answering = false;
            }
            await stoppedPage("failed restore");
            for (const route of [
              "/setup-api/provision",
              "/setup-api/reset-incomplete-adopt",
              "/api/box/go-live",
              "/setup-api/restore",
            ]) {
              expect((await post(route)).status, route).toBe(404);
            }
            await server!.close();
            beforeServerStarts();
            server = await startServer(booted.env, booted.env, seams);
            const again = `http://127.0.0.1:${httpPort()}`;
            const home = await fetch(again, {
              headers: { accept: "text/html", "accept-language": "en-GB" },
            });
            const initial = await home.text();
            expect(initial).toContain(">Take over as the main box</button>");
            expect(initial).not.toContain('value="restore"');
            const refusedAgain = await fetch(again + "/carry-on", {
              method: "POST",
              body: new URLSearchParams({
                email: "owner@example.test",
                password: "dashPass123",
                switchedOff: "yes",
                noOtherRecovery: "yes",
              }),
            });
            expect(refusedAgain.status).toBe(409);
            await stoppedPage("signed in after restart");
            expect(await suite.node.select().from(nodeHandoverEvents)).toEqual([]);
          } else {
            expect(stop).toBeNull();
            expect(await suite.node.select().from(nodeHandoverEvents)).toHaveLength(1);
          }
        } else if (when === "before") {
          expect(carried.status).toBe(409);
          const refusal = await carried.text();
          expect(refusal).toContain("https://spare.example");
          expect.soft(refusal).toContain('value="restore"');
          expect(await suite.node.select().from(nodeHandoverEvents)).toEqual([]);
          expect(await readHandoverRestriction(suite.node, booted.nodeId)).toBeNull();
        } else {
          expect(carried.status).toBe(200);
          await carried.text();
          await vi.waitFor(
            async () => {
              const node = await fetch(`http://127.0.0.1:${httpPort()}/api/node`);
              expect(await node.json()).toMatchObject({ acceptingSales: true });
            },
            { timeout: 30_000 },
          );
          await publishCopy();
          await vi.waitFor(async () =>
            expect(await readHandoverRestriction(suite.node, booted.nodeId)).toMatchObject({
              kind: "superseded",
              successorNodeId: SPARE.nodeId,
              membershipTerm: 3,
            }),
          );
          await vi.waitFor(() => expect(restarted).toHaveBeenCalledOnce(), { timeout: 30_000 });
          await server!.close();
          server = undefined;
          beforeServerStarts();
          server = await startServer(booted.env, booted.env, {
            ...seams,
            timings: { maxTickMs: 600_000 },
          });
          const node = await fetch(`http://127.0.0.1:${httpPort()}/api/node`);
          expect(await node.json()).toMatchObject({ acceptingSales: false });
          const home = await (
            await fetch(`http://127.0.0.1:${httpPort()}/`, { headers: { accept: "text/html" } })
          ).text();
          expect.soft(home).toContain('value="restore"');
          expect(home).not.toContain(">Take over as the main box</button>");
        }
        if (when === "before" || when === "after") {
          const saved = await readHandoverRestriction(suite.node, booted.nodeId);
          const submit = (decision: string) =>
            fetch(`http://127.0.0.1:${httpPort()}/carry-on`, {
              method: "POST",
              redirect: "manual",
              body: new URLSearchParams({
                email: "owner@example.test",
                password: "dashPass123",
                switchedOff: "yes",
                noOtherRecovery: "yes",
                decision,
              }),
            });
          expect.soft((await submit("carry")).status).toBe(409);
          answering = true;
          expect.soft((await submit("restore")).status).toBe(409);
          answering = false;
          expect.soft((await submit("restore")).headers.get("location")).toBe("/?recover=live");
          expect(await readHandoverRestriction(suite.node, booted.nodeId)).toEqual(saved);
          const current = await fetch(`http://127.0.0.1:${httpPort()}/api/node`);
          expect(await current.json()).toMatchObject({ acceptingSales: false });
        }
      } finally {
        await publisher?.stop();
      }
    },
    60_000,
  );

  it("a seeded main box whose chart lists an adopted, unfinished spare starts selling", async () => {
    const observer = vi.spyOn(StreamHost.prototype, "observeNewerMain");
    const booted = await boot(suite, { spareUrl: OWN_URL, joined: false });
    expect(booted.acceptingSales).toBe(true);
    expect(startChecks(booted.lines)).toEqual([{ result: "proceed", peers: [] }]);
    expect(observer).not.toHaveBeenCalled();
    observer.mockRestore();
  }, 60_000);

  it("a peer certificate failure leaves the real boot waiting and unable to sell", async () => {
    const presented = await mintBoxAuthority();
    const pinned = await mintBoxAuthority();
    const tlsPeer = await startBoxServer(presented, () => ({ status: 200, body: "unused" }));
    try {
      const booted = await boot(suite, {
        spareUrl: tlsPeer.url,
        joined: true,
        beforeStart: async (nodeId) =>
          writeMirrorLink(suite.node, nodeId, {
            originUrl: "https://relay.example",
            boxHostname: "localhost",
            boxCaPem: pinned.caPem,
            originNodeId: SPARE.nodeId,
          }),
      });
      expect(booted.acceptingSales).toBe(false);
      expect(startChecks(booted.lines)).toEqual([
        {
          result: "wait",
          peers: [{ nodeId: SPARE.nodeId, answer: "S", counted: true, why: "certificate" }],
        },
      ]);
      expect(tlsPeer.requests).toHaveLength(0);
    } finally {
      await tlsPeer.close();
    }
  }, 60_000);

  it.each([false, true])(
    "control (safe mode %s): with the spare's nodes row the box counts it; at this box's own address it is never asked, so it counts as silent",
    async (safeMode) => {
      const booted = await boot(suite, { spareUrl: OWN_URL, joined: true, safeMode });
      expect(booted.acceptingSales).toBe(false);
      expect(startChecks(booted.lines)).toEqual([
        {
          result: "wait",
          peers: [{ nodeId: SPARE.nodeId, answer: "S", counted: true, why: "own_address" }],
        },
      ]);
    },
    60_000,
  );

  it("after Remove retires the silent joined spare, the next start sells without waiting for it", async () => {
    const booted = await boot(suite, { spareUrl: OWN_URL, joined: true });
    expect(booted.acceptingSales).toBe(false);
    await server!.close();
    server = undefined;
    const [admin] = await suite.db
      .select({ id: persons.id })
      .from(persons)
      .where(eq(persons.email, "owner@example.test"));
    await removeStandby(
      {
        db: suite.db,
        node: suite.node,
        ring: loadKeyRing(KEY_ENV),
        nodeId: booted.nodeId,
        log: () => {},
      },
      { targetNodeId: SPARE.nodeId, personId: admin!.id, declared: true },
    );

    beforeServerStarts();
    server = await startServer(booted.env, booted.env, { timings: { maxTickMs: 600_000 } });
    const node = await fetch(`http://127.0.0.1:${httpPort()}/api/node`);
    expect(await node.json()).toMatchObject({ acceptingSales: true });
  }, 60_000);

  it("a joined peer that has taken over this box's work: the box records the restriction and starts restricted", async () => {
    const url = await startPeer((box) => ({
      openOperation: {
        operationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        role: "destination",
        scenario: "controlled",
        state: "copy_accepted",
        sourceNodeId: box,
        destinationNodeId: SPARE.nodeId,
      },
    }));
    const booted = await boot(suite, { spareUrl: url, joined: true });
    expect(booted.acceptingSales).toBe(false);
    expect(startChecks(booted.lines)).toEqual([
      { result: "superseded", peers: [{ nodeId: SPARE.nodeId, answer: "F", counted: true }] },
    ]);
    expect(await readHandoverRestriction(suite.node, booted.nodeId)).toMatchObject({
      kind: "superseded",
      successorNodeId: SPARE.nodeId,
      operationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      membershipTerm: 1,
    });
    const health = await fetch(`http://127.0.0.1:${httpPort()}/health`);
    expect(await health.json()).toEqual({ ok: true, tradingAvailable: false });
  }, 60_000);

  it.each(["emergency", "controlled"] as const)(
    "after a signed %s operation and silence, only an emergency allows Take over",
    async (scenario) => {
      const url = await startPeer((box) => ({
        openOperation: {
          operationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          role: "destination",
          scenario,
          state: scenario === "emergency" ? "emergency_declared" : "filing_assumed",
          sourceNodeId: box,
          destinationNodeId: SPARE.nodeId,
        },
        ...(scenario === "controlled" && {
          heldMembership: spareChart(2, [
            [box, "sell-only", OWN_URL],
            [SPARE.nodeId, "serving-primary", "https://spare.example"],
          ]),
        }),
      }));
      const booted = await boot(suite, { spareUrl: url, joined: true });
      expect(booted.acceptingSales).toBe(false);
      expect((await readNodeMembership(suite.db))?.body.term).toBe(
        scenario === "emergency" ? 1 : 2,
      );
      expect(await readHandoverRestriction(suite.node, booted.nodeId)).toMatchObject({
        successorNodeId: SPARE.nodeId,
      });
      await server!.close();
      server = undefined;
      await new Promise<void>((done) => peer!.close(() => done()));
      peer = undefined;
      const rig = await smtpRig("accepted", false);
      onTestFinished(() => rig.close().finally(vi.useRealTimers));
      await saveSmtpForTest(suite.db, loadKeyRing(KEY_ENV), rig.config);
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      beforeServerStarts();
      server = await startServer(booted.env, booted.env, {
        waitingStart: { intervalMs: 60_000, secure: () => true },
        timings: { maxTickMs: 600_000 },
      });
      const base = `http://127.0.0.1:${httpPort()}`;
      const home = await (await fetch(base + "/", { headers: { accept: "text/html" } })).text();
      expect(home.includes('action="/carry-on"')).toBe(scenario === "emergency");
      expect(await (await fetch(base + "/api/node")).json()).toMatchObject({
        acceptingSales: false,
      });
      if (scenario === "emergency") {
        await vi.advanceTimersByTimeAsync(10 * 60_000);
        await vi.waitFor(() => expect(rig.messages).toHaveLength(1), { timeout: 5000 });
        const response = await fetch(base + "/carry-on", {
          method: "POST",
          body: new URLSearchParams({
            email: "owner@example.test",
            password: "dashPass123",
            switchedOff: "yes",
            noOtherRecovery: "yes",
          }),
        });
        expect(response.status).toBe(200);
        expect(await readHandoverRestriction(suite.node, booted.nodeId)).toBeNull();
        expect((await readNodeMembership(suite.db))?.body.term).toBe(101);
      }
    },
    60_000,
  );

  it("a joined peer holding a newer chart that fences this box: the chart is held and the box starts restricted", async () => {
    const url = await startPeer((box) => ({
      heldMembership: spareChart(2, [
        [box, "sell-only", OWN_URL],
        [SPARE.nodeId, "serving-primary", "https://spare.example"],
      ]),
    }));
    const booted = await boot(suite, { spareUrl: url, joined: true });
    expect(booted.acceptingSales).toBe(false);
    expect((await readNodeMembership(suite.db))?.body.term).toBe(2);
    expect(await readHandoverRestriction(suite.node, booted.nodeId)).toMatchObject({
      kind: "superseded",
      successorNodeId: SPARE.nodeId,
      membershipTerm: 2,
    });
  }, 60_000);

  it("a stopped box remembers removal reported by its replacement after the replacement goes silent", async () => {
    let removal: SignedMembershipDocument | undefined;
    peer = createServer((req, res) => {
      if (!removal) {
        req.socket.destroy();
        return;
      }
      if (req.url === "/api/till") {
        res.end(JSON.stringify({ membership: removal }));
        return;
      }
      res.writeHead(401);
      res.end(JSON.stringify({ error: { code: "handover.peer_unknown" } }));
    });
    const url = await listenPeer(peer);
    const booted = await boot(suite, {
      spareUrl: url,
      joined: true,
      seams: { waitingStart: { intervalMs: 50, secure: () => true } },
      beforeStart: async (nodeId) => {
        await writeNodeMembership(
          suite.db,
          spareChart(2, [
            [nodeId, "sell-only", OWN_URL],
            [SPARE.nodeId, "serving-primary", url],
          ]),
        );
        await withNodeTransaction(suite.node, (tx) =>
          recordHandoverRestrictionTx(tx, {
            nodeId,
            kind: "superseded",
            operationId: null,
            successorNodeId: SPARE.nodeId,
            membershipTerm: 2,
          }),
        );
      },
    });
    expect(booted.acceptingSales).toBe(false);
    const page = async () => (await fetch(`http://127.0.0.1:${httpPort()}/`)).text();
    expect(await page()).toContain('action="/carry-on"');
    removal = spareChart(3, [
      [booted.nodeId, "evicted", OWN_URL],
      [SPARE.nodeId, "serving-primary", url],
    ]);
    await vi.waitFor(async () => expect(await readNodeMembership(suite.db)).toEqual(removal));
    removal = undefined;
    await vi.waitFor(
      async () => expect(await page()).toContain("This box no longer runs the venue"),
      { timeout: 5000 },
    );
    expect(
      (await fetch(`http://127.0.0.1:${httpPort()}/carry-on`, { method: "POST" })).status,
    ).toBe(404);
    expect(await page()).not.toContain('action="/carry-on"');
    await server!.close();
    server = undefined;
    await new Promise<void>((done) => peer!.close(() => done()));
    peer = undefined;
    beforeServerStarts();
    server = await startServer(booted.env, booted.env, {
      waitingStart: { intervalMs: 60_000, secure: () => true },
    });
    const base = `http://127.0.0.1:${httpPort()}`;
    const home = await (await fetch(base)).text();
    expect(home).not.toContain('action="/carry-on"');
    expect(home).toContain("Download this box&#39;s data");
    expect((await fetch(base + "/carry-on", { method: "POST" })).status).toBe(404);
    expect(await (await fetch(base + "/api/node")).json()).toMatchObject({ acceptingSales: false });
  }, 60_000);

  it("a newer fencing chart naming no main box: no restriction, and the start goes on fenced by it (Ruling R7)", async () => {
    const url = await startPeer((box) => ({
      heldMembership: spareChart(2, [
        [box, "sell-only", OWN_URL],
        [SPARE.nodeId, "serving-secondary", "https://spare.example"],
      ]),
    }));
    const booted = await boot(suite, { spareUrl: url, joined: true });
    expect(startChecks(booted.lines)).toEqual([
      { result: "superseded", peers: [{ nodeId: SPARE.nodeId, answer: "F", counted: true }] },
    ]);
    expect(booted.acceptingSales).toBe(false);
    expect((await readNodeMembership(suite.db))?.body.term).toBe(2);
    expect(await readHandoverRestriction(suite.node, booted.nodeId)).toBeNull();
    expect(
      suite.node
        .all<{ detail: string }>(
          sql`select detail from node_handover_events
      where node_id = ${booted.nodeId} and kind = 'box.role_changed'`,
        )
        .map(({ detail }) => JSON.parse(detail)),
    ).toEqual([{ mode: "primary", singletonRole: "secondary", cause: "fenced" }]);
  }, 60_000);

  it("a joined spare whose key the main box does not hold: its answer cannot be checked, so the box waits", async () => {
    let asked = 0;
    const url = await startPeer(() => {
      asked += 1;
      return {};
    });
    const booted = await boot(suite, { spareUrl: url, joined: true, pinned: false });
    expect(asked).toBe(1);
    expect(startChecks(booted.lines)).toEqual([
      {
        result: "wait",
        peers: [{ nodeId: SPARE.nodeId, answer: "S", counted: true, why: "not_verified" }],
      },
    ]);
    expect(booted.acceptingSales).toBe(false);
    const page = await fetch(`http://127.0.0.1:${httpPort()}/`, {
      headers: { "accept-language": "en-GB" },
    });
    const html = await page.text();
    expect(html).toContain("<h1>This box cannot reach the spare box</h1>");
    expect(html).toContain(`<strong>${new URL(url).host}</strong>`);
  }, 60_000);

  it("says it waits for its spare, with nothing written, until an administrator carries on", async () => {
    const off = await startPeer(() => ({}));
    await new Promise((done) => peer!.close(done));
    peer = undefined;
    const state = await mkdtemp(join(tmpdir(), "waitron-boot-silent-spare-"));
    scratch.push(state);
    const copy = join(state, "attempt", "copy");
    const booted = await boot(suite, {
      spareUrl: off,
      joined: true,
      seams: { waitingStart: { intervalMs: 50, secure: () => true } },
      beforeStart: async () => {
        await mkdir(join(copy, "venue"), { recursive: true });
        suite.db.run(sql`vacuum into ${join(copy, "venue", "venue.db")}`);
        suite.node.run(sql`vacuum into ${join(copy, "venue", "node.db")}`);
      },
    });
    await symlink(booted.env.WAITRON_VENUE_DIR!, join(state, "venue"));
    const base = () => `http://127.0.0.1:${httpPort()}`;
    const node = async () => (await fetch(`${base()}/api/node`)).json();
    await new Promise((done) => setTimeout(done, 1_000));
    expect(await node()).toMatchObject({ acceptingSales: false, waitingFor: "spare" });
    expect(await changeSinceCopy(state, copy)).toBeNull();

    const carried = await fetch(`${base()}/carry-on`, {
      method: "POST",
      body: new URLSearchParams(
        "email=owner@example.test&password=dashPass123&switchedOff=yes&noOtherRecovery=yes",
      ),
    });
    expect(carried.status).toBe(200);
    await expect.poll(node, { timeout: 30_000 }).toMatchObject({ acceptingSales: true });
    expect(await node()).not.toHaveProperty("waitingFor");
    expect(await changeSinceCopy(state, copy)).not.toBeNull();
  }, 60_000);

  it("emails the managers once after two failed tries while the counted spare is silent", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const rig = await smtpRig("accepted", false, { dropFirst: 2 });
    onTestFinished(() => rig.close().finally(vi.useRealTimers));
    await boot(suite, {
      spareUrl: "http://127.0.0.1:1",
      joined: true,
      beforeStart: () => saveSmtpForTest(suite.db, loadKeyRing(KEY_ENV), rig.config),
    });
    for (let minute = 1; minute <= 15; minute++)
      await vi.advanceTimersByTimeAsync(60_000).then(() => sleep(200));
    expect([rig.connections, rig.messages.length]).toEqual([3, 1]);
  }, 60_000);

  describe("while it waits", () => {
    const restart = vi.fn();
    afterEach(() => restart.mockReset());
    const waitThen = (...later: StartPeerCheckOutcome[]) => {
      const peerCheck = vi.fn<() => Promise<StartPeerCheckOutcome>>().mockResolvedValueOnce({
        result: "wait",
        successorNodeId: null,
        waitingOn: [SPARE.nodeId],
      });
      for (const outcome of later) peerCheck.mockResolvedValueOnce(outcome);
      // Nothing further: a re-ask after the last answer the case gave would be a fault.
      peerCheck.mockRejectedValue(new Error("asked after the wait ended"));
      return peerCheck;
    };
    const seams = (peerCheck: () => Promise<StartPeerCheckOutcome>): StartServerSeams => ({
      peerCheck,
      waitingStart: { intervalMs: 5 },
      restart,
    });
    const acceptingSales = async () =>
      (
        (await (await fetch(`http://127.0.0.1:${httpPort()}/api/node`)).json()) as {
          acceptingSales: unknown;
        }
      ).acceptingSales;

    it("a saved takeover list shows the replaced page even before the restriction is written", async () => {
      const url = "https://successor.example";
      const booted = await boot(suite, {
        spareUrl: url,
        joined: true,
        seams: { waitingStart: { intervalMs: 60_000, secure: () => true } },
        beforeStart: async (id) => {
          await writeNodeMembership(
            suite.db,
            spareChart(2, [
              [id, "sell-only", OWN_URL],
              [SPARE.nodeId, "serving-primary", url],
            ]),
          );
        },
      });
      const base = `http://127.0.0.1:${httpPort()}`;
      const html = await (await fetch(base)).text();
      expect(html).toContain("This box no longer runs the venue");
      expect(html).toContain(`href="${url}"`);
      expect(html).toContain('action="/old-box-data"');
      expect(html).not.toContain("still sending");
      expect(html).not.toContain('action="/carry-on"');
      expect((await fetch(`${base}/carry-on`, { method: "POST" })).status).toBe(404);
      expect(await acceptingSales()).toBe(false);
      expect(await readHandoverRestriction(suite.node, booted.nodeId)).toBeNull();
    }, 60_000);

    it("serves the public emergency guide while waiting for a peer", async () => {
      await boot(suite, {
        spareUrl: OWN_URL,
        joined: true,
        seams: { ...seams(waitThen()), waitingStart: { intervalMs: 60_000 } },
      });
      const guide = await fetch(`http://127.0.0.1:${httpPort()}/help/en/servers`);
      expect(guide.status).toBe(200);
      expect(await guide.text()).toContain('id="emergency"');
    }, 60_000);

    it("restarts when a peer answers: the start goes on to sell, and the waiting page and timer are gone", async () => {
      const peerCheck = waitThen(
        { result: "wait", successorNodeId: null },
        { result: "proceed", successorNodeId: null },
      );
      const booted = await boot(suite, {
        spareUrl: OWN_URL,
        joined: true,
        seams: seams(peerCheck),
      });
      expect(booted.acceptingSales).toBe(false);
      await vi.waitFor(async () => expect(await acceptingSales()).toBe(true), { timeout: 30_000 });
      const page = await fetch(`http://127.0.0.1:${httpPort()}/`);
      expect(page.headers.has("x-waitron-waiting")).toBe(false);
      expect(await page.text()).not.toContain("This box cannot reach the spare box");
      const health = (await (
        await fetch(`http://127.0.0.1:${httpPort()}/health`)
      ).json()) as Record<string, unknown>;
      expect(health.tradingAvailable).toBeUndefined();
      await new Promise((done) => setTimeout(done, 50));
      expect(peerCheck).toHaveBeenCalledTimes(3);
    }, 60_000);

    it("the next start asks the peers again", async () => {
      const wait: StartPeerCheckOutcome = {
        result: "wait",
        successorNodeId: null,
        waitingOn: [SPARE.nodeId],
      };
      const first = vi.fn(() => Promise.resolve(wait));
      const booted = await boot(suite, {
        spareUrl: OWN_URL,
        joined: true,
        seams: { ...seams(first), waitingStart: { intervalMs: 60_000, secure: () => true } },
      });
      expect(booted.acceptingSales).toBe(false);
      const carried = await fetch(`http://127.0.0.1:${httpPort()}/carry-on`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          email: "owner@example.test",
          password: "dashPass123",
          switchedOff: "yes",
          noOtherRecovery: "yes",
        }),
      });
      expect(carried.status).toBe(200);
      await vi.waitFor(async () => expect(await acceptingSales()).toBe(true), { timeout: 30_000 });
      expect(first).toHaveBeenCalledTimes(2);
      expect(await suite.node.select().from(nodeHandoverEvents)).toMatchObject([
        { kind: "carried_on_without_peer", detail: { peerNodeIds: [SPARE.nodeId], chartTerm: 1 } },
      ]);

      await server!.close();
      server = undefined;
      const second = vi.fn(() => Promise.resolve(wait));
      beforeServerStarts();
      server = await startServer(booted.env, booted.env, {
        timings: { maxTickMs: 600_000 },
        ...seams(second),
        waitingStart: { intervalMs: 60_000 },
      });
      expect(second).toHaveBeenCalledTimes(1);
      expect(await acceptingSales()).toBe(false);
      const page = await fetch(`http://127.0.0.1:${httpPort()}/`);
      const waitingHtml = await page.text();
      expect(waitingHtml).toContain("<h1>This box cannot reach the spare box</h1>");
      expect(waitingHtml).toContain("<strong>box.example</strong>");
    }, 60_000);

    it("closed while it waits, lets go of the state folder it kept checked addresses in before the waiting server closes", async () => {
      // The waiting server closes its listeners before the venue store, so a listener still
      // answering at the let-go means the store is still open too.
      const answered: unknown[] = [];
      const real = vi.mocked(rememberCheckedAddressesIn).getMockImplementation()!;
      vi.mocked(rememberCheckedAddressesIn).mockImplementationOnce(async (...args) => {
        const letGo = await real(...args);
        return async () => {
          answered.push(
            await fetch(`http://127.0.0.1:${httpPort()}/api/node`).then(
              (response) => response.status,
              () => "refused",
            ),
          );
          return letGo();
        };
      });
      const booted = await boot(suite, {
        spareUrl: OWN_URL,
        joined: true,
        seams: { ...seams(waitThen()), waitingStart: { intervalMs: 60_000 } },
      });
      expect(booted.acceptingSales).toBe(false);

      await server!.close();
      server = undefined;
      expect(answered[0]).toBe(200);
    }, 60_000);

    it("the waiting start refuses a carry-on from another port of the box's address, and takes its own pages'", async () => {
      const booted = await boot(suite, {
        spareUrl: OWN_URL,
        joined: true,
        seams: { ...seams(waitThen()), waitingStart: { intervalMs: 60_000, secure: () => true } },
      });
      expect(booted.acceptingSales).toBe(false);
      const carryOnFrom = async (origin: string, site: string) => {
        const response = await fetch(`http://127.0.0.1:${httpPort()}/carry-on`, {
          method: "POST",
          headers: {
            cookie: `waitron_management_session=${randomUUID()}`,
            origin,
            "sec-fetch-site": site,
            "content-type": "application/x-www-form-urlencoded",
          },
          body: "",
        });
        const text = await response.text();
        return { status: response.status, refused: text.includes("management.origin_refused") };
      };
      expect(await carryOnFrom(`http://127.0.0.1:${httpPort() + 1}`, "same-site")).toEqual({
        status: 403,
        refused: true,
      });
      expect(await carryOnFrom(`http://127.0.0.1:${httpPort()}`, "same-origin")).toMatchObject({
        refused: false,
      });
      expect(await carryOnFrom("https://dashboard.example", "cross-site")).toMatchObject({
        refused: false,
      });
      expect(await acceptingSales()).toBe(false);
    }, 60_000);

    it("the waiting page's download takes a passkey made at the dashboard's name", async () => {
      const passkey = signingPasskey("dashboard.example");
      await boot(suite, {
        spareUrl: OWN_URL,
        joined: true,
        seams: { ...seams(waitThen()), waitingStart: { intervalMs: 60_000, secure: () => true } },
        beforeStart: async () => {
          const [admin] = await suite.db
            .select({ id: persons.id })
            .from(persons)
            .where(eq(persons.email, "owner@example.test"));
          await withTransaction(suite.db, (tx) =>
            tx.insert(webauthnCredentials).values({
              personId: admin!.id,
              credentialId: passkey.credentialId,
              publicKey: passkey.publicKey,
              counter: 0,
            }),
          );
        },
      });
      const options = await fetch(`http://127.0.0.1:${httpPort()}/old-box-data/passkey-options`, {
        method: "POST",
      });
      expect(options.status).toBe(200);
      const { challenge, rpId } = (await options.json()) as { challenge: string; rpId: string };
      expect(rpId).toBe("dashboard.example");
      const answer = passkey.assert(challenge, "https://dashboard.example");
      const response = await fetch(`http://127.0.0.1:${httpPort()}/old-box-data`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ passkey: JSON.stringify(answer) }),
      });
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      expect(
        Buffer.from(await response.arrayBuffer())
          .subarray(0, 2)
          .toString(),
      ).toBe("PK");
      expect(await acceptingSales()).toBe(false);
    }, 60_000);

    it("on a fixed port, the normal start binds the port the waiting start released", async () => {
      const held = await retainHttpListener();
      const { port } = held;
      try {
        const competitor = createServer();
        try {
          const bound = once(competitor, "listening");
          competitor.listen(port, held.host);
          await expect(bound).rejects.toMatchObject({ code: "EADDRINUSE" });
        } finally {
          if (competitor.listening) await new Promise((done) => competitor.close(done));
        }

        let answer!: (outcome: StartPeerCheckOutcome) => void;
        const reply = new Promise<StartPeerCheckOutcome>((resolve) => (answer = resolve));
        const peerCheck = waitThen().mockReturnValueOnce(reply);
        const adoption = adoptRetainedListeners([held]);
        try {
          const waiting = await boot(suite, {
            spareUrl: OWN_URL,
            joined: true,
            port,
            seams: seams(peerCheck),
          });
          await adoption.bound;
          expect(waiting.acceptingSales).toBe(false);
          const page = await fetch(`http://127.0.0.1:${port}/`);
          const waitingHtml = await page.text();
          expect(waitingHtml).toContain("<h1>This box cannot reach the spare box</h1>");
          expect(waitingHtml).toContain("<strong>box.example</strong>");

          answer({ result: "proceed", successorNodeId: null });
          await vi.waitFor(
            async () => {
              const node = await fetch(`http://127.0.0.1:${port}/api/node`);
              expect(((await node.json()) as { acceptingSales: unknown }).acceptingSales).toBe(
                true,
              );
            },
            { timeout: 30_000 },
          );
        } finally {
          adoption.restore();
          answer({ result: "wait", successorNodeId: null, waitingOn: [SPARE.nodeId] });
        }
      } finally {
        if (server !== undefined) {
          await server.close();
          server = undefined;
        }
        if (held.server.listening) await held.close();
      }
    }, 60_000);

    it("a step after the wait that fails rejects fullyStarted with its error", async () => {
      let answer: () => void = () => {};
      const peerCheck = waitThen();
      peerCheck.mockReturnValueOnce(
        new Promise((done) => (answer = () => done({ result: "proceed", successorNodeId: null }))),
      );
      await boot(suite, { spareUrl: OWN_URL, joined: true, seams: seams(peerCheck) });
      expect(server!.fullyStarted).toBeDefined();
      suite.node.run(sql`alter table box rename to box_aside`);
      try {
        answer();
        await expect(server!.fullyStarted).rejects.toThrow(/no such table: box/);
      } finally {
        suite.node.run(sql`alter table box_aside rename to box`);
      }
    }, 60_000);

    it("a re-ask that answers superseded with a successor records the restriction and starts restricted", async () => {
      const booted = await boot(suite, {
        spareUrl: OWN_URL,
        joined: true,
        seams: seams(waitThen({ result: "superseded", successorNodeId: SPARE.nodeId })),
      });
      await vi.waitFor(
        async () =>
          expect(await readHandoverRestriction(suite.node, booted.nodeId)).toMatchObject({
            kind: "superseded",
            successorNodeId: SPARE.nodeId,
          }),
        { timeout: 30_000 },
      );
      await vi.waitFor(async () => {
        const page = await fetch(`http://127.0.0.1:${httpPort()}/`);
        expect(await page.text()).toContain("This box no longer runs the venue");
      });
      expect(await acceptingSales()).toBe(false);
    }, 60_000);

    it("a peer's newer chart that fences it, sent to the waiting start, records the restriction and restarts", async () => {
      const booted = await boot(suite, {
        spareUrl: OWN_URL,
        joined: true,
        seams: { ...seams(waitThen()), waitingStart: { intervalMs: 60_000 } },
      });
      expect(booted.acceptingSales).toBe(false);
      const sent = await fetch(`http://127.0.0.1:${httpPort()}/api/node/membership`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          document: spareChart(2, [
            [booted.nodeId, "sell-only", OWN_URL],
            [SPARE.nodeId, "serving-primary", "https://spare.example"],
          ]),
        }),
      });
      expect(await sent.json()).toEqual({ accepted: true });
      expect(await readHandoverRestriction(suite.node, booted.nodeId)).toMatchObject({
        kind: "superseded",
        successorNodeId: SPARE.nodeId,
        membershipTerm: 2,
      });
      await vi.waitFor(() => expect(restart).toHaveBeenCalledTimes(1), { timeout: 30_000 });
    }, 60_000);

    it("a waiting box that steps down stops answering the venue's name at once, while an admitted request is still held, and keeps its own", async () => {
      const mdns = fakeMdnsSocket();
      let answerReask!: () => void;
      const peerCheck = vi
        .fn<() => Promise<StartPeerCheckOutcome>>()
        .mockResolvedValueOnce(WAIT_ON_SPARE)
        .mockReturnValueOnce(new Promise((done) => (answerReask = () => done(WAIT_ON_SPARE))))
        .mockRejectedValue(new Error("asked after the wait ended"));
      let entered!: () => void;
      const inside = new Promise<void>((resolve) => (entered = resolve));
      const booted = await boot(suite, {
        spareUrl: OWN_URL,
        joined: true,
        httpHost: "0.0.0.0",
        seams: {
          ...seams(peerCheck),
          mdnsSocket: () => mdns.socket,
          waitingStart: {
            intervalMs: 5,
            secure: () => {
              entered();
              return true;
            },
          },
        },
      });
      expect(booted.acceptingSales).toBe(false);
      const own = boxHostnameFor(booted.nodeId);
      const base = `http://127.0.0.1:${httpPort()}`;
      mdns.query("waitron.local");
      expect(mdns.answered()).toEqual(["waitron.local"]);
      // A carry-on waits for the re-ask in flight, so it stays inside the gate until that answers.
      await vi.waitFor(() => expect(peerCheck).toHaveBeenCalledTimes(2));
      const holding = fetch(`${base}/carry-on`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          email: "owner@example.test",
          password: "dashPass123",
          switchedOff: "yes",
          noOtherRecovery: "yes",
        }),
      });
      try {
        await inside;
        const sent = await fetch(`${base}/api/node/membership`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            document: spareChart(2, [
              [booted.nodeId, "sell-only", OWN_URL],
              [SPARE.nodeId, "serving-primary", "https://spare.example"],
            ]),
          }),
        });
        expect(await sent.json()).toEqual({ accepted: true });
        mdns.clear();
        mdns.query("waitron.local");
        mdns.query(own);
        expect(mdns.answered()).toEqual([own]);
        expect(restart).not.toHaveBeenCalled();
      } finally {
        answerReask();
        await (await holding).text();
      }
      await vi.waitFor(() => expect(restart).toHaveBeenCalledTimes(1), { timeout: 30_000 });
    }, 60_000);
  });

  it("a waiting box answers the venue's name and its own", async () => {
    const mdns = fakeMdnsSocket();
    const booted = await boot(suite, {
      spareUrl: OWN_URL,
      joined: false,
      httpHost: "0.0.0.0",
      seams: {
        peerCheck: () => Promise.resolve(WAIT_ON_SPARE),
        waitingStart: { intervalMs: 60_000 },
        mdnsSocket: () => mdns.socket,
      },
    });
    expect(booted.acceptingSales).toBe(false);
    const own = boxHostnameFor(booted.nodeId);
    for (const name of [own, "waitron.local", "box-ffff.waitron.local"]) mdns.query(name);
    expect(mdns.answered()).toEqual([own, "waitron.local"]);
  }, 60_000);

  it("a restricted start answers only its own name", async () => {
    const mdns = fakeMdnsSocket();
    const booted = await boot(suite, {
      spareUrl: OWN_URL,
      joined: false,
      httpHost: "0.0.0.0",
      seams: {
        peerCheck: () => Promise.resolve({ result: "superseded", successorNodeId: SPARE.nodeId }),
        mdnsSocket: () => mdns.socket,
      },
    });
    expect(booted.acceptingSales).toBe(false);
    const own = boxHostnameFor(booted.nodeId);
    for (const name of [own, "waitron.local"]) mdns.query(name);
    expect(mdns.answered()).toEqual([own]);
  }, 60_000);

  it("a stepped-down box stops answering the venue's name at once, while an admitted request is still held, and keeps its own", async () => {
    const mdns = fakeMdnsSocket();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let entered!: () => void;
    const inside = new Promise<void>((resolve) => (entered = resolve));
    const restart = vi.fn();
    const booted = await boot(suite, {
      spareUrl: OWN_URL,
      joined: false,
      httpHost: "0.0.0.0",
      seams: {
        peerCheck: () => Promise.resolve({ result: "proceed", successorNodeId: null }),
        mdnsSocket: () => mdns.socket,
        restart,
        stepdown: {
          mount: (app, stepDown) => {
            app.get("/test/held", async (c) => {
              entered();
              await held;
              return c.text("done");
            });
            app.post("/test/stepdown", async (c) =>
              c.json(
                await stepDown({
                  kind: "superseded",
                  successorNodeId: null,
                  membershipTerm: 1,
                  self: c,
                }),
              ),
            );
          },
        },
      },
    });
    expect(booted.acceptingSales).toBe(true);
    const own = boxHostnameFor(booted.nodeId);
    const base = `http://127.0.0.1:${httpPort()}`;
    mdns.query("waitron.local");
    expect(mdns.answered()).toEqual(["waitron.local"]);
    const holding = fetch(`${base}/test/held`);
    try {
      await inside;
      const asked = await fetch(`${base}/test/stepdown`, { method: "POST" });
      expect(await asked.json()).toEqual({ restarting: true, replayed: false });
      const refused = await fetch(`${base}/api/working-orders/${randomUUID()}/payments`, {
        method: "POST",
      });
      expect(refused.status).toBe(503);
      await refused.text();
      mdns.clear();
      mdns.query("waitron.local");
      mdns.query(own);
      expect(mdns.answered()).toEqual([own]);
      expect(restart).not.toHaveBeenCalled();
    } finally {
      release();
      await (await holding).text();
    }
    await vi.waitFor(() => expect(restart).toHaveBeenCalledTimes(1), { timeout: 30_000 });
  }, 60_000);

  it("the seam's superseded with a successor takes the restricted start", async () => {
    const booted = await boot(suite, {
      spareUrl: OWN_URL,
      joined: false,
      seams: {
        peerCheck: () => Promise.resolve({ result: "superseded", successorNodeId: SPARE.nodeId }),
      },
    });
    expect(booted.acceptingSales).toBe(false);
    expect(await readHandoverRestriction(suite.node, booted.nodeId)).toMatchObject({
      kind: "superseded",
      successorNodeId: SPARE.nodeId,
    });
  }, 60_000);
});
