import { seedModuleSettings } from "../test/module-settings.js";
import { eq } from "drizzle-orm";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { loadKeyRing, nodeSigningPublicKey } from "@waitron/credentials";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  deviceProfiles,
  devices,
  invoiceSeries,
  nodes,
  openVenueDatabase,
  stampDeployment,
  taxpayer,
  writeNodeMembership,
  type Database,
  type VenueDatabase,
} from "@waitron/db";
import { setNodeMode, setSingletonRole, writeMirrorLink } from "@waitron/node-db";
import { hashPin, hashDeviceToken, persons } from "@waitron/identity";
import { applyMigrations, manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { StartedServer } from "./boot.js";
import {
  seedBusinessDay,
  seedDeviceProfiles,
  seedVenueSettings,
  seedWorkingOrder,
} from "@waitron/db/testing/seed.js";
import { serverFixture } from "./testing/server-fixture.js";
import { DEVICE_COOKIE } from "./device-session.js";
import { mintSelfSignedServerCert } from "./self-signed-cert.js";
import { establishNodeIdentity, readNodeIdentityKey } from "./node-identity.js";
import { signedMembershipDoc } from "./testing/membership-doc-fixture.js";
import { retainHttpListener } from "./testing/retained-http-listener.js";
import { adoptRetainedListeners } from "./testing/retained-http-adoption.mjs";
import { fakeMdnsSocket } from "./testing/fake-mdns-socket.js";
import { peerCertificate, writeTlsSet } from "./testing/box-tls.js";
import { boxHostnameFor } from "./box-name.js";
import { X509Certificate } from "node:crypto";
import { Agent } from "undici";

const { beforeServerStarts, startServer } = serverFixture();

const serverStores = vi.hoisted((): VenueDatabase[] => []);
vi.mock("@waitron/db", async (original) => {
  const actual = await original<typeof import("@waitron/db")>();
  return {
    ...actual,
    openVenueDatabase: async (...args: Parameters<typeof actual.openVenueDatabase>) => {
      const store = await actual.openVenueDatabase(...args);
      serverStores.push(store);
      return store;
    },
  };
});

// The promoted spare must hold a chart before its primary start can use the retained spare link.
vi.mock("./handover-activation.js", async (original) => {
  const actual = await original<typeof import("./handover-activation.js")>();
  return {
    ...actual,
    mountHandoverActivationApi: (...args: Parameters<typeof actual.mountHandoverActivationApi>) => {
      const [app, deps] = args;
      app.post("/api/node/handover/reroute/activate", async (c) => {
        const server = serverStores.find((s) => s.venue === deps.appDb);
        if (server === undefined) throw new Error("the promoted server's store was not captured");
        const privateKey = await readNodeIdentityKey(server.node, loadKeyRing(KEY_ENV), NODE_B);
        await writeNodeMembership(
          deps.appDb,
          signedMembershipDoc(1, {
            signerNodeId: NODE_B,
            nodes: [{ nodeId: NODE_B, contactUrl: "", standing: "serving-primary" }],
            keyPair: { privateKey, publicKey: nodeSigningPublicKey(privateKey) },
          }),
        );
        await setNodeMode({ venue: deps.appDb, node: server.node }, NODE_B, "primary", "promote");
        await setSingletonRole(
          { venue: deps.appDb, node: server.node },
          NODE_B,
          "primary",
          "fenced",
        );
        return c.body(null, 204);
      });
    },
  };
});

// The till-reroute HEADLINE proof (S6, #265): TWO booted `apps/server` instances
// (two `startServer` boots, in ONE test process — not two OS processes), each on its OWN venue
// DIRECTORY of SQLite files. One venue, two nodes: A (primary, box) and B (mirror, cloud), with the
// SAME identity seeded directly into each directory, because nothing copies rows between the two
// nodes today.
//
// There is no role on this engine, and every call below runs on the one handle each directory
// has. Nothing now checks that the deployment role may take the venue-wide read. What the case still
// proves is the reroute itself — the three `/api/node` bodies, the standby's refusals, and a
// promoted node inheriting the dead node's tab.
//
// The arc:
//
//   1. A answers `acceptingSales:true`, B `:false` — the truth a till's `ServerRouter` routes on, taken
//      from the REAL boot posture, not a stub.
//   2. B (a standby) refuses a till login (read-only gate → `node.read_only`) and refuses private device reads.
//   3. The seeded device cookie authenticates on A (the selling node); A logs a till in.
//   4. A goes down (its listener closes; a till sees an unreachable box). B is promoted (the deployment
//      flip a human's promote performs) and RESTARTED — `acceptingSales` is boot-captured, so an
//      un-restarted B still answers false, and only the fresh boot flips it true.
//   5. The SAME device cookie authenticates on the promoted B, the till re-logs-in, and the venue's open
//      tab — tagged with the DEAD node's id — is inherited by the now venue-wide read.
//
// The three distinct `/api/node` bodies this observes are pinned to
// `apps/till/src/api/__fixtures__/node-probe.json`, the contract file the till-side
// `server-router.contract.test.ts` replays through the router — both sides read the one JSON, so a
// wire-shape drift fails a `toEqual` here before the router contract runs.

// Fixed ids keep `/api/node.nodeId` deterministic and matching the committed fixture.
const NODE_A = "33333333-3333-4333-8333-333333333333";
const NODE_B = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SERIES_A = "44444444-4444-4444-8444-444444444444";
const SERIES_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PERSON = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const DEVICE_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const DEVICE_PROFILE = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const DEVICE_TOKEN = "reroute-e2e-device-token";
// The venue's one open tab, tagged with A's node id, seeded straight into B's database because
// nothing copies it there today. Only B carries it: the proof is that a promoted B inherits it.
const TAB_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

const DEVICE_COOKIE_HEADER = `${DEVICE_COOKIE}=${DEVICE_ID}.${DEVICE_TOKEN}`;

// The venue's authority and its leaf naming `waitron.local`: B's mirror link pins this authority,
// and B's `tls/` holds it from its promotion restart on.
const VENUE_TLS = mintSelfSignedServerCert({
  hostnames: ["waitron.local"],
  ipAddresses: [],
  now: new Date(),
});

interface NodeProbeBody {
  nodeId: string;
  term: number | null;
  standing: string | null;
  acceptingSales: boolean;
  environment: string;
}

// The shared contract file, read from disk (not imported) so this suite and the till-side router
// contract test consume the exact same bytes.
const FIXTURE = JSON.parse(
  readFileSync(new URL("../../till/src/api/__fixtures__/node-probe.json", import.meta.url), "utf8"),
) as { aPrimary: NodeProbeBody; bStandby: NodeProbeBody; bPrimary: NodeProbeBody };

// The credentials key + media/state dirs a trading boot requires, and a the module settings row resolving the
// two-member fiscal slot to Veri*Factu (else the default-on both-enabled set refuses
// `module.fiscal_slot_ambiguous`), under this suite's own temp root.
const STATE_ROOT = mkdtempSync(join(tmpdir(), "waitron-reroute-e2e-state-"));

const KEY_ENV = {
  // Keep the plain-HTTP landing listener (default port 80) OUT of every boot test — 80 is
  // privileged, and a root CI container would otherwise stand up a live service on it.
  WAITRON_HTTP_LANDING_PORT: "0",
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 9).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
  WAITRON_STATE_DIR: STATE_ROOT,
  WAITRON_ENV: "preproduction",
};

// One venue directory per node, migrated through the product's own `applyMigrations` — the same
// entry point boot calls, so each directory carries the append-only triggers a box carries.
let venueDirA: string;
let venueDirB: string;
let storeA: VenueDatabase;
let storeB: VenueDatabase;
let a: Database;
let b: Database;

let migrationsRoot: string;

async function seedVenueWithNodesAndTill(db: Database): Promise<void> {
  await seedModuleSettings(db, { "fiscal-none": false });
  beforeServerStarts();
  // Every conflict target is the primary key: each row here is keyed by the id it supplies, and an
  // untargeted form absorbs EVERY unique conflict rather than the one the caller means.
  await db
    .insert(taxpayer)
    .values({ id: 1, country: "ES", taxId: "90444444A", legalName: "Reroute E2E SL" })
    .onConflictDoNothing({ target: taxpayer.id });
  await seedVenueSettings(db, {
    name: "Loc",
    invoiceLocales: ["en"],
  });
  await seedBusinessDay(db, {});
  for (const node of [NODE_A, NODE_B]) {
    await db
      .insert(nodes)
      .values({ id: node, name: "Node" })
      .onConflictDoNothing({ target: nodes.id });
  }
  await db
    .insert(invoiceSeries)
    .values({ id: SERIES_A, nodeId: NODE_A, code: "A" })
    .onConflictDoNothing({ target: invoiceSeries.id });
  await db
    .insert(invoiceSeries)
    .values({ id: SERIES_B, nodeId: NODE_B, code: "B" })
    .onConflictDoNothing({ target: invoiceSeries.id });
  if (!(await db.select({ id: persons.id }).from(persons).where(eq(persons.id, PERSON)))[0]) {
    await seedPersons(db, {
      id: PERSON,
      displayName: "Cashier",
      pinHash: hashPin("5555"),
      role: "staff",
    });
  }
  if (
    !(
      await db
        .select({ id: deviceProfiles.id })
        .from(deviceProfiles)
        .where(eq(deviceProfiles.id, DEVICE_PROFILE))
    )[0]
  ) {
    await seedDeviceProfiles(db, {
      id: DEVICE_PROFILE,
      name: "Counter",
      formFactor: "till",
      capabilities: [],
    });
  }
  await db
    .insert(devices)
    .values({
      id: DEVICE_ID,
      deviceProfileId: DEVICE_PROFILE,
      label: "Counter till",
      tokenHash: hashDeviceToken(DEVICE_TOKEN),
    })
    .onConflictDoNothing({ target: devices.id });
}

/** The env for a PRIMARY boot of `nodeId` on `venueDir` at `port`. */
function primaryEnv(venueDir: string, port: number, nodeId: string): Record<string, string> {
  return {
    ...KEY_ENV,
    WAITRON_NODE_ID: nodeId,
    WAITRON_VENUE_DIR: venueDir,
    WAITRON_HTTP_PORT: String(port),
    WAITRON_MIGRATIONS_DIR: migrationsRoot,
  };
}

/** The env for B's MIRROR boot: no mirror config rides in env. A mirror boot REQUIRES a
 * `box` mirror-link group in node.db (seeded in beforeAll) and reads its DATA SCOPE from it —
 * `origin_node_id`, the primary whose rows its node-scoped reads display; an absent row is a loud
 * `server.config_invalid` (boot.ts). */
function mirrorEnv(venueDir: string, port: number): Record<string, string> {
  return {
    ...KEY_ENV,
    WAITRON_NODE_ID: NODE_B,
    WAITRON_VENUE_DIR: venueDir,
    WAITRON_HTTP_PORT: String(port),
    WAITRON_MIGRATIONS_DIR: migrationsRoot,
  };
}

async function probe(port: number): Promise<NodeProbeBody> {
  return (await fetch(`http://127.0.0.1:${port}/api/node`)).json() as Promise<NodeProbeBody>;
}

function get(port: number, path: string, cookie: string): Promise<Response> {
  return fetch(`http://127.0.0.1:${port}${path}`, { headers: { cookie } });
}

function post(port: number, path: string, body: unknown, cookie?: string): Promise<Response> {
  return fetch(`http://127.0.0.1:${port}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(cookie === undefined ? {} : { cookie }) },
    body: JSON.stringify(body),
  });
}

/** The `name=value` of the first Set-Cookie on a response — the session cookie a login hands back. */
function cookieOf(res: Response): string {
  return res.headers.get("set-cookie")!.split(";")[0]!;
}

beforeAll(async () => {
  // The migrations root: boot's from-source default does not exist, so WAITRON_MIGRATIONS_DIR must
  // point applyMigrations at the journal content copied out per manifest set.
  const fromSource = migrationOptionsFor(manifestSets(), null);
  migrationsRoot = await mkdtemp(join(tmpdir(), "waitron-reroute-e2e-migrations-"));
  for (const [index, set] of manifestSets().entries()) {
    await cp(fromSource[index]!.migrationsFolder, join(migrationsRoot, set.name), {
      recursive: true,
    });
  }

  // Each directory is migrated through `applyMigrations` — the product's own entry point, which
  // installs each set's append-only triggers as well as its tables — before either handle is
  // opened. Boot re-runs it over the same directory, which drizzle makes a no-op.
  venueDirA = await mkdtemp(join(tmpdir(), "waitron-reroute-e2e-venue-a-"));
  venueDirB = await mkdtemp(join(tmpdir(), "waitron-reroute-e2e-venue-b-"));
  await applyMigrations(venueDirA, fromSource);
  await applyMigrations(venueDirB, fromSource);
  storeA = await openVenueDatabase(venueDirA);
  storeB = await openVenueDatabase(venueDirB);
  a = storeA.venue;
  b = storeB.venue;

  await seedVenueWithNodesAndTill(a);
  await seedVenueWithNodesAndTill(b);
  await establishNodeIdentity(
    { ownerDb: b, node: storeB.node, ring: loadKeyRing(KEY_ENV) },
    NODE_B,
  );

  // B is the mirror: stamp it, flip mode='mirror' (co-sets singleton_role='secondary'), and seed the
  // node.db `box` mirror-link group a mirror boot requires. A gets no recorded role group, so it reads
  // 'primary'/'primary' through `readNodeMode`'s missing-row fallback; a stamp is all it needs.
  await stampDeployment(a, "preproduction");
  await stampDeployment(b, "preproduction");
  await setNodeMode({ venue: b, node: storeB.node }, NODE_B, "mirror", "adopt");
  await writeMirrorLink(storeB.node, NODE_B, {
    originUrl: "http://127.0.0.1:1/",
    boxHostname: "reroute-box.local",
    boxCaPem: VENUE_TLS.caCertPem,
    originNodeId: NODE_A,
  });

  // The inherited tab: an open working order in B's database tagged with the DEAD node's id (A's).
  await seedWorkingOrder(b, {
    id: TAB_ID,
    source: "dashboard",
    deviceId: null,
    nodeId: NODE_A,
    orderNumber: 1,
    status: "open",
  });
}, 180_000);

afterAll(async () => {
  // Closed before their directories are removed, and each guarded on its own so a store that never
  // opened does not stop the rest of the teardown.
  if (storeA !== undefined) await storeA.close();
  if (storeB !== undefined) await storeB.close();
  for (const dir of [venueDirA, venueDirB, migrationsRoot])
    if (dir !== undefined) await rm(dir, { recursive: true, force: true });
  rmSync(STATE_ROOT, { recursive: true, force: true });
});

describe("till reroute — two instances, one venue", () => {
  it("A primary, B standby; A goes down; B promoted+restarted; the device cookie follows and the venue's tab is inherited", async () => {
    const heldA = await retainHttpListener();
    const heldB = await retainHttpListener();
    const portA = heldA.port,
      portB = heldB.port;
    const adoption = adoptRetainedListeners([heldA, heldB]);
    let serverA: StartedServer | undefined;
    let serverB: StartedServer | undefined;
    try {
      serverA = await startServer(primaryEnv(venueDirA, portA, NODE_A));
      serverB = await startServer(mirrorEnv(venueDirB, portB));
      await adoption.bound;
      adoption.restore();
      // 1. The probes the router routes on, from the REAL boot posture — pinned to the shared contract
      // fixture. FAILING CASE: a wire-shape drift (a renamed field, a missing one) fails this `toEqual`
      // before the router contract test ever runs.
      expect(await probe(portA)).toEqual(FIXTURE.aPrimary);
      expect(await probe(portB)).toEqual(FIXTURE.bStandby);

      // A spare refuses till writes and private reads even with a device cookie.
      const refused = await post(portB, "/api/session", { personId: PERSON, pin: "5555" });
      expect(refused.status).toBe(403);
      expect((await refused.json()).error.code).toBe("node.read_only");
      const meOnB = await get(portB, "/api/device/me", DEVICE_COOKIE_HEADER);
      expect(meOnB.status).toBe(403);
      expect((await meOnB.json()).error.code).toBe("node.spare");

      // 3. The seeded device cookie authenticates on A (the selling node), and A logs the till in.
      const meOnA = await get(portA, "/api/device/me", DEVICE_COOKIE_HEADER);
      expect(meOnA.status).toBe(200);
      expect((await meOnA.json()).deviceId).toBe(DEVICE_ID);
      const loginA = await post(
        portA,
        "/api/session",
        { personId: PERSON, pin: "5555" },
        DEVICE_COOKIE_HEADER,
      );
      expect(loginA.status).toBe(200);

      // 4. A goes down — its listener closes, which a till sees as an unreachable box. FAILING CASE: a
      // probe of a live A resolves; a closed listener rejects.
      await serverA.close();
      await expect(fetch(`http://127.0.0.1:${portA}/api/node`)).rejects.toThrow();

      // 5. Promote B at the DB level — the deployment flip a human's promote performs.
      const promoted = await post(portB, "/api/node/handover/reroute/activate", {});
      expect(promoted.status).toBe(204);

      // The boot-captured control: the STILL-RUNNING mirror keeps answering `acceptingSales:false`
      // even though the DB now says primary, because the flag is read ONCE at boot, never live. A live
      // read would already be true here, and a till would move to a node that has not completed its
      // promotion reboot. Only the restart below flips it true.
      expect((await probe(portB)).acceptingSales).toBe(false);
      await serverB.close();
      serverB = undefined;

      // A and B are both down, so B's `tls/` can be written in the state folder they share.
      await writeTlsSet(STATE_ROOT, VENUE_TLS);
      const mdns = fakeMdnsSocket();
      const serverB2 = await startServer(
        { ...primaryEnv(venueDirB, portB, NODE_B), WAITRON_HTTP_HOST: "0.0.0.0" },
        {},
        { mdnsSocket: () => mdns.socket },
      );
      const venueTls = new Agent({
        connect: { ca: VENUE_TLS.caCertPem, servername: "waitron.local" },
      });
      const onB = (path: string, init: RequestInit = {}) =>
        fetch(`https://127.0.0.1:${portB}${path}`, {
          ...init,
          dispatcher: venueTls,
        } as RequestInit);
      try {
        // A till looks the venue's name up and checks the certificate it is served (§6.3 step 4).
        // FAILING CASE: a box still a mirror answers only its own name.
        for (const name of ["waitron.local", boxHostnameFor(NODE_B)]) mdns.query(name);
        expect(mdns.answered()).toContain("waitron.local");
        const served = await peerCertificate({
          port: portB,
          ca: VENUE_TLS.caCertPem,
          servername: "waitron.local",
        });
        expect(served?.subjectAltName).toContain("DNS:waitron.local");
        const intermediate = served?.issuerCertificate;
        const root = new X509Certificate(VENUE_TLS.caCertPem);
        expect(intermediate?.checkIssued(root)).toBe(true);
        expect(intermediate?.verify(root.publicKey)).toBe(true);
        expect(served?.checkIssued(intermediate!)).toBe(true);
        expect(served?.verify(intermediate!.publicKey)).toBe(true);

        // The promoted, restarted B now accepts sales — pinned to the fixture's `bPrimary` body.
        expect(await (await onB("/api/node")).json()).toEqual(FIXTURE.bPrimary);

        // 6. The SAME device cookie authenticates on the promoted B, the till re-logs-in, and the venue's
        // open tab — tagged with the DEAD node's id — is returned by the now venue-wide read. FAILING
        // CASE: the pre-reroute own-node filter would hide NODE_A's tab from B (whose own node is NODE_B).
        const me = await onB("/api/device/me", { headers: { cookie: DEVICE_COOKIE_HEADER } });
        expect(me.status).toBe(200);
        const loginB = await onB("/api/session", {
          method: "POST",
          headers: { "content-type": "application/json", cookie: DEVICE_COOKIE_HEADER },
          body: JSON.stringify({ personId: PERSON, pin: "5555" }),
        });
        expect(loginB.status).toBe(200);
        const held = await onB("/api/working-orders", { headers: { cookie: cookieOf(loginB) } });
        expect(held.status).toBe(200);
        expect(((await held.json()) as { id: string }[]).map((o) => o.id)).toContain(TAB_ID);
      } finally {
        await serverB2.close();
        await venueTls.close();
      }
    } finally {
      adoption.restore();
      if (serverB !== undefined) await serverB.close().catch(() => undefined);
      await serverA?.close().catch(() => undefined);
      if (heldA.server.listening) await heldA.close();
      if (heldB.server.listening) await heldB.close();
    }
  }, 120_000);
});
