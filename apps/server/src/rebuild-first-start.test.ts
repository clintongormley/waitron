import { certChain } from "./testing/box-tls.js";
import { saveVenueFields } from "@waitron/db";
import { seedVenueSettings, seedBusinessDay } from "@waitron/db/testing/seed.js";
import { createHook } from "node:async_hooks";
import { X509Certificate, createPrivateKey } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { deleteCredential, loadKeyRing, type KeyRing } from "@waitron/credentials";
import {
  nodes,
  readMembershipTrustSet,
  readNodeMembership,
  taxpayer,
  withTransaction,
  writeNodeMembership,
  type Database,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { AppError } from "@waitron/shared";
import {
  buildNextMembershipDocument,
  endorseKey,
  generateNodeKeyPair,
  verifyMembershipDocument,
  type MembershipNode,
} from "@waitron/membership";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  claimGeneration,
  generationName,
  pointerKey,
  signPointer,
  writePointer,
  type S3ObjectStore,
} from "@waitron/stream";
import { createMemoryObjectStore } from "@waitron/stream/testing/memory-store.js";
import { ensureBoxSecrets } from "./box-secrets.js";
import { mintNextMembershipDocument } from "./membership-mint.js";
import { seedTermZeroMembership } from "./membership-seed.js";
import { establishNodeIdentity } from "./node-identity.js";
import { STREAM_PURPOSE, writeStreamSettings, type StreamSettings } from "./stream-host.js";
import { omitStoredStreamField } from "./testing/old-stream-credential.js";
import {
  assertHeldMembershipReadable,
  completeRebuild,
  deferFirstStart,
  readBucketTerm,
  runFirstStart,
  type RebuildDeps,
  type RebuildSource,
} from "./rebuild-first-start.js";

const RESTORE_RECORD = "flows/restore/record.json";

function memoryRestoreBucket(): S3ObjectStore {
  const store = createMemoryObjectStore();
  return {
    ...store,
    async listFolders(prefix, call) {
      const folders = new Set<string>();
      for (const { key } of await store.list(prefix, call)) {
        const slash = key.indexOf("/");
        if (slash > 0) folders.add(key.slice(0, slash));
      }
      return [...folders];
    },
  };
}

const RING: KeyRing = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});
/** A key ring that cannot open this node's membership key, so signing the next term fails. */
const OTHER_RING: KeyRing = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 9).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 120_000,
});
const NODE = "c0000000-0000-4000-8000-000000000008";
const OTHER_NODE = "c0000000-0000-4000-8000-000000000009";
const LOCATION = "c0000000-0000-4000-8000-000000000002";
const OLD_ADDRESS = "192.168.1.10";
const NEW_ADDRESS = "192.168.1.77";
const NOW = new Date("2026-09-23T10:00:00Z");

beforeAll(async () => {
  await suite.db
    .insert(taxpayer)
    .values({ id: 1, country: "ES", taxId: "89890001K", legalName: "Waitron SL" });
  await seedVenueSettings(suite.db, {
    name: "Local",
    invoiceLocales: ["es"],
  });
  await withTransaction(suite.db, (tx) => saveVenueFields(tx, { streamId: LOCATION }, null));
  await seedBusinessDay(suite.db, {});
  await suite.db.insert(nodes).values({ id: NODE, name: "Node 1" });
  await establishNodeIdentity({ ownerDb: suite.db, node: suite.node, ring: RING }, NODE);
});

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

/** A state folder as a restore leaves it: the dead box's certificate files, naming its old
 * address, the marker the restore wrote (none for an ordinary start), and the dead box's term-0
 * membership document. */
async function rebuiltStateDir(marker: RebuildSource | false): Promise<string> {
  const stateDir = await mkdtemp(join(tmpdir(), "waitron-rebuild-"));
  dirs.push(stateDir);
  await ensureBoxSecrets({
    stateDir,
    hostnames: ["waitron.local", "localhost"],
    now: () => NOW,
    listIpv4: () => [OLD_ADDRESS],
  });
  await mkdir(join(stateDir, "flows/restore"), { recursive: true });
  if (marker !== false) {
    await writeFile(
      join(stateDir, RESTORE_RECORD),
      JSON.stringify({ version: 1, phase: "first-start", firstStart: { source: marker } }),
    );
    await writeFile(join(stateDir, "trading.env.replaced"), "old identity");
  }
  await seedTermZeroMembership(
    { db: suite.db, node: suite.node, ring: RING },
    NODE,
    "https://old-box.example",
  );
  return stateDir;
}

function deps(stateDir: string, overrides: Partial<RebuildDeps> = {}): RebuildDeps {
  return {
    stateDir,
    db: suite.db,
    node: suite.node,
    ring: RING,
    nodeId: NODE,
    advertisedOrigin: "https://waitron.local",
    hostnames: ["waitron.local", "localhost"],
    listIpv4: () => [NEW_ADDRESS],
    now: () => NOW,
    log: () => {},
    ...overrides,
  };
}

async function leafOf(stateDir: string): Promise<X509Certificate> {
  return new X509Certificate(await readFile(join(stateDir, "tls", "server.pem"), "utf8"));
}

const INTRUDER: MembershipNode = {
  nodeId: "c0000000-0000-4000-8000-00000000000f",
  contactUrl: "https://intruder.example",
  standing: "serving-secondary",
};

/** The held document with a node added after it was signed, so its signature no longer matches. */
async function tamperHeldRow(): Promise<void> {
  const held = (await readNodeMembership(suite.db))!;
  await writeNodeMembership(suite.db, {
    ...held,
    body: { ...held.body, nodes: [...held.body.nodes, INTRUDER] },
  });
}

/** The raw row, so "unchanged" means the stored bytes and not a parsed equivalent. */
async function storedRow(): Promise<unknown> {
  const result = await suite.db.execute(
    sql`select document, updated_at from node_membership where id = 1`,
  );
  return result.rows;
}

describe("completeRebuild", () => {
  it("finishes a first start while preserving a placing request for its Cloud retry", async () => {
    const stateDir = await rebuiltStateDir("archive");
    const record = { version: 1, phase: "placing", request: { managedCloud: { pointId: "kept" } } };
    await writeFile(
      join(stateDir, RESTORE_RECORD),
      JSON.stringify({ ...record, firstStart: { source: "archive" } }),
    );
    await writeFile(join(stateDir, "flows/restore/key"), "retained key");
    expect(await completeRebuild(deps(stateDir))).toBe(true);
    expect((await readNodeMembership(suite.db))!.body.term).toBe(1);
    expect(JSON.parse(await readFile(join(stateDir, RESTORE_RECORD), "utf8"))).toEqual(record);
    expect(await readFile(join(stateDir, "flows/restore/key"), "utf8")).toBe("retained key");
    expect(await completeRebuild(deps(stateDir))).toBe(false);
    expect((await readNodeMembership(suite.db))!.body.term).toBe(1);
  });

  it.each(["archive", "stream"] as const)(
    "after a %s restore, presents a certificate naming THIS machine's addresses, from the same authority",
    async (source) => {
      const stateDir = await rebuiltStateDir(source);
      const caBefore = await readFile(join(stateDir, "tls", "ca.crt"), "utf8");
      expect(await completeRebuild(deps(stateDir))).toBe(true);
      const leaf = await leafOf(stateDir);
      expect(leaf.subjectAltName).toContain(`IP Address:${NEW_ADDRESS}`);
      expect(leaf.subjectAltName).not.toContain(OLD_ADDRESS);
      const ca = await readFile(join(stateDir, "tls", "ca.crt"), "utf8");
      expect(ca).toBe(caBefore);
      const served = await readFile(join(stateDir, "tls", "server.pem"), "utf8");
      const signer = new X509Certificate(certChain(served)[1]!);
      expect(signer.verify(new X509Certificate(ca).publicKey)).toBe(true);
      expect(leaf.verify(signer.publicKey)).toBe(true);
      const key = await readFile(join(stateDir, "tls", "server.pem"), "utf8");
      expect(leaf.checkPrivateKey(createPrivateKey(key))).toBe(true);
      expect((await stat(join(stateDir, "tls", "server.pem"))).mode & 0o777).toBe(0o600);
    },
  );

  it.each(["archive", "stream"] as const)(
    "after a %s restore, signs the membership document one term higher, carrying this machine's contact address",
    async (source) => {
      const stateDir = await rebuiltStateDir(source);
      await completeRebuild(deps(stateDir));
      const held = await readNodeMembership(suite.db);
      expect(held!.body.term).toBe(1);
      expect(held!.body.nodes).toEqual([
        { nodeId: NODE, contactUrl: "https://box-c000.waitron.local", standing: "serving-primary" },
      ]);
      expect(verifyMembershipDocument(held!, await readMembershipTrustSet(suite.db))).toMatchObject(
        { valid: true },
      );
      await expect(stat(join(stateDir, "trading.env.replaced"))).rejects.toMatchObject({
        code: "ENOENT",
      });
      await expect(stat(join(stateDir, RESTORE_RECORD))).rejects.toMatchObject({
        code: "ENOENT",
      });
    },
  );

  it("removes the marker last: a step that fails leaves it, so the next start runs the routine again", async () => {
    const stateDir = await rebuiltStateDir("stream");
    await expect(completeRebuild(deps(stateDir, { ring: OTHER_RING }))).rejects.toMatchObject({
      code: "credentials.decrypt_failed",
    });
    await stat(join(stateDir, RESTORE_RECORD));
    expect((await readNodeMembership(suite.db))!.body.term).toBe(0);
    // The other direction: the same folder with the right ring completes and removes it.
    expect(await completeRebuild(deps(stateDir))).toBe(true);
    await expect(stat(join(stateDir, RESTORE_RECORD))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("does nothing on an ordinary start — the leaf stays byte-for-byte and the term does not move", async () => {
    const stateDir = await rebuiltStateDir(false);
    const leafBefore = await readFile(join(stateDir, "tls", "server.pem"));
    expect(await completeRebuild(deps(stateDir))).toBe(false);
    expect(await readFile(join(stateDir, "tls", "server.pem"))).toEqual(leafBefore);
    expect((await readNodeMembership(suite.db))!.body.term).toBe(0);
  });

  it.each(["{ torn", "{}"])(
    "refuses unreadable restore state on both first-start paths (%s)",
    async (markerBody) => {
      const stateDir = await rebuiltStateDir(false);
      const leafBefore = await readFile(join(stateDir, "tls", "server.pem"));
      await writeFile(join(stateDir, "flows/restore/admin-verifiers"), "[]");
      await writeFile(join(stateDir, RESTORE_RECORD), markerBody);
      await expect(runFirstStart(deps(stateDir))).rejects.toMatchObject({
        code: "restore.flow_unreadable",
      });
      await expect(deferFirstStart(stateDir, () => {})).rejects.toMatchObject({
        code: "restore.flow_unreadable",
      });
      expect((await readNodeMembership(suite.db))!.body.term).toBe(0);
      expect(await readFile(join(stateDir, "tls", "server.pem"))).toEqual(leafBefore);
      expect(await readFile(join(stateDir, RESTORE_RECORD), "utf8")).toBe(markerBody);
    },
  );

  it("names the source the marker recorded in its log line", async () => {
    const stateDir = await rebuiltStateDir("stream");
    const logged: Array<[string, Record<string, unknown> | undefined]> = [];
    await completeRebuild(
      deps(stateDir, { log: (_level, event, fields) => logged.push([event, fields]) }),
    );
    expect(logged).toContainEqual(["restore.first_start_done", { term: 1, source: "stream" }]);
  });

  it("refuses first start when the restore record cannot be read", async () => {
    const stateDir = await rebuiltStateDir(false);
    await writeFile(join(stateDir, "flows/restore/admin-verifiers"), "[]");
    await mkdir(join(stateDir, RESTORE_RECORD));
    await expect(completeRebuild(deps(stateDir))).rejects.toMatchObject({
      code: "restore.flow_unreadable",
    });
    expect((await readNodeMembership(suite.db))!.body.term).toBe(0);
  });

  it("repairs a PEM whose certificate and key do not match", async () => {
    const stateDir = await rebuiltStateDir("archive");
    const other = await mkdtemp(join(tmpdir(), "waitron-rebuild-other-"));
    dirs.push(other);
    await ensureBoxSecrets({ stateDir: other, hostnames: ["waitron.local"], now: () => NOW });
    await writeFile(
      join(stateDir, "tls", "server.pem"),
      new X509Certificate(await readFile(join(stateDir, "tls", "server.pem"))).toString() +
        createPrivateKey(await readFile(join(other, "tls", "server.pem"))).export({
          type: "pkcs8",
          format: "pem",
        }),
    );
    const key = () => readFile(join(stateDir, "tls", "server.pem"), "utf8");
    expect((await leafOf(stateDir)).checkPrivateKey(createPrivateKey(await key()))).toBe(false);
    await completeRebuild(deps(stateDir));
    expect((await leafOf(stateDir)).checkPrivateKey(createPrivateKey(await key()))).toBe(true);
  });

  it("drops an address the authority cannot vouch for, as first minting does", async () => {
    const stateDir = await rebuiltStateDir("archive");
    await completeRebuild(deps(stateDir, { listIpv4: () => [NEW_ADDRESS, "100.64.0.9"] }));
    const leaf = await leafOf(stateDir);
    expect(leaf.subjectAltName).not.toContain("100.64.0.9");
    expect(leaf.subjectAltName).toContain(NEW_ADDRESS);
    expect(leaf.subjectAltName).toContain("IP Address:127.0.0.1");
  });

  it("changes only this node's contact address, leaving every other node as it was", async () => {
    const stateDir = await rebuiltStateDir("archive");
    const other: MembershipNode = {
      nodeId: OTHER_NODE,
      contactUrl: "https://other.example",
      standing: "sell-only",
    };
    const held = await readNodeMembership(suite.db);
    await writeNodeMembership(
      suite.db,
      await mintNextMembershipDocument(
        { db: suite.db, node: suite.node, ring: RING },
        {
          heldDocument: null,
          nodes: [...held!.body.nodes, other],
          signerNodeId: NODE,
          verifyHeld: "none",
        },
      ),
    );
    await completeRebuild(deps(stateDir));
    expect((await readNodeMembership(suite.db))!.body.nodes).toEqual([
      { nodeId: NODE, contactUrl: "https://box-c000.waitron.local", standing: "serving-primary" },
      other,
    ]);
  });

  // Whether a restored box absent from its own document should add itself, and at which standing,
  // is not settled by the plan or the spec; this pins today's answer so a change is deliberate.
  it("leaves the node list as it is when this node is absent from the restored document", async () => {
    const stateDir = await rebuiltStateDir("archive");
    const other: MembershipNode = {
      nodeId: OTHER_NODE,
      contactUrl: "https://other.example",
      standing: "serving-primary",
    };
    await writeNodeMembership(
      suite.db,
      await mintNextMembershipDocument(
        { db: suite.db, node: suite.node, ring: RING },
        { heldDocument: null, nodes: [other], signerNodeId: NODE, verifyHeld: "none" },
      ),
    );
    await completeRebuild(deps(stateDir));
    expect((await readNodeMembership(suite.db))!.body.nodes).toEqual([other]);
  });

  // A node promoted from a mirror is trusted by a peer that holds only the endorser's key through the
  // endorsement of its key by the primary that adopted it, which adopt stored on its node row and
  // promotion put on its document.
  it("carries this node's endorsement forward, so a peer trusting only the endorser accepts the new term", async () => {
    const stateDir = await rebuiltStateDir("archive");
    const endorser = generateNodeKeyPair();
    const ownKey = (await readMembershipTrustSet(suite.db))[NODE]!;
    const endorsement = endorseKey(NODE, ownKey, OTHER_NODE, endorser.privateKey);
    await suite.db.update(nodes).set({ endorsement }).where(eq(nodes.id, NODE));
    try {
      const held = await readNodeMembership(suite.db);
      const promoted = await mintNextMembershipDocument(
        { db: suite.db, node: suite.node, ring: RING },
        {
          heldDocument: held,
          nodes: held!.body.nodes,
          signerNodeId: NODE,
          verifyHeld: "none",
        },
      );
      await writeNodeMembership(suite.db, promoted);
      const peerTrust = { [OTHER_NODE]: endorser.publicKey };
      expect(verifyMembershipDocument(promoted, peerTrust)).toMatchObject({ valid: true });
      await completeRebuild(deps(stateDir));
      const after = (await readNodeMembership(suite.db))!;
      expect(after.body.term).toBe(promoted.body.term + 1);
      const verdict = verifyMembershipDocument(after, peerTrust);
      expect(verdict.valid ? "valid" : verdict.reason).toBe("valid");
    } finally {
      await suite.db.update(nodes).set({ endorsement: null }).where(eq(nodes.id, NODE));
    }
  });

  it.each(["archive", "stream"] as const)(
    "after a %s restore, refuses a held document whose signature does not match, changing nothing",
    async (source) => {
      const stateDir = await rebuiltStateDir(source);
      await tamperHeldRow();
      const before = await storedRow();
      const leafBefore = await readFile(join(stateDir, "tls", "server.pem"));
      const bucketTerm = vi.fn(async () => null);
      await expect(completeRebuild(deps(stateDir, { bucketTerm }))).rejects.toMatchObject({
        code: "restore.membership_invalid",
        params: { reason: "bad_signature" },
      });
      expect(await storedRow()).toEqual(before);
      expect(await readFile(join(stateDir, "tls", "server.pem"))).toEqual(leafBefore);
      expect(bucketTerm).not.toHaveBeenCalled();
      await stat(join(stateDir, RESTORE_RECORD));
    },
  );

  it("refuses a held document signed by a key the restored copy does not trust", async () => {
    const stateDir = await rebuiltStateDir("archive");
    const stranger = generateNodeKeyPair();
    await writeNodeMembership(
      suite.db,
      buildNextMembershipDocument({
        heldDocument: null,
        nodes: [
          { nodeId: NODE, contactUrl: "https://old-box.example", standing: "serving-primary" },
          INTRUDER,
        ],
        signerNodeId: INTRUDER.nodeId,
        signerPrivateKey: stranger.privateKey,
      }),
    );
    const before = await storedRow();
    await expect(completeRebuild(deps(stateDir))).rejects.toMatchObject({
      code: "restore.membership_invalid",
      params: { reason: "untrusted_signer" },
    });
    expect(await storedRow()).toEqual(before);
    await stat(join(stateDir, RESTORE_RECORD));
  });

  // The limit of the check: the keys it trusts come from the same restored copy.
  it("passes a document re-signed with a key the copy's own node row was changed to name", async () => {
    const stateDir = await rebuiltStateDir("archive");
    const ownKey = (await readMembershipTrustSet(suite.db))[NODE]!;
    const forger = generateNodeKeyPair();
    await suite.db.update(nodes).set({ publicKey: forger.publicKey }).where(eq(nodes.id, NODE));
    try {
      await writeNodeMembership(
        suite.db,
        buildNextMembershipDocument({
          heldDocument: null,
          nodes: [
            { nodeId: NODE, contactUrl: "https://old-box.example", standing: "serving-primary" },
            INTRUDER,
          ],
          signerNodeId: NODE,
          signerPrivateKey: forger.privateKey,
        }),
      );
      expect(await completeRebuild(deps(stateDir))).toBe(true);
      expect((await readNodeMembership(suite.db))!.body.nodes).toContainEqual(INTRUDER);
    } finally {
      await suite.db.update(nodes).set({ publicKey: ownKey }).where(eq(nodes.id, NODE));
    }
  });

  it("does not check the held document on an ordinary start", async () => {
    const stateDir = await rebuiltStateDir(false);
    await tamperHeldRow();
    expect(await completeRebuild(deps(stateDir))).toBe(false);
  });

  it("a rebuilt box's chart row names its own address", async () => {
    const stateDir = await rebuiltStateDir("archive");
    await completeRebuild(deps(stateDir, { advertisedOrigin: "https://waitron.local:8443" }));
    expect((await readNodeMembership(suite.db))!.body.nodes).toEqual([
      {
        nodeId: NODE,
        contactUrl: "https://box-c000.waitron.local:8443",
        standing: "serving-primary",
      },
    ]);
  });

  it("signs term 0 naming this node alone when the restored database holds no document", async () => {
    const stateDir = await rebuiltStateDir("archive");
    await suite.db.execute(sql`delete from node_membership`);
    await completeRebuild(deps(stateDir));
    const held = await readNodeMembership(suite.db);
    expect(held!.body.term).toBe(0);
    expect(held!.body.nodes).toEqual([
      { nodeId: NODE, contactUrl: "https://box-c000.waitron.local", standing: "serving-primary" },
    ]);
  });
});

describe("the term after a restore", () => {
  it("signs one term above the bucket's pointer when the restored copy is older than it", async () => {
    const stateDir = await rebuiltStateDir("archive");
    await completeRebuild(deps(stateDir, { bucketTerm: async () => 2 }));
    expect((await readNodeMembership(suite.db))!.body.term).toBe(3);
  });

  it("moves one term up from the restored document when no bucket is set up or it holds no pointer", async () => {
    const stateDir = await rebuiltStateDir("stream");
    await completeRebuild(deps(stateDir, { bucketTerm: async () => null }));
    expect((await readNodeMembership(suite.db))!.body.term).toBe(1);
  });

  it("fails when a bucket is set up but its pointer cannot be read: the term stays and the marker stays", async () => {
    const stateDir = await rebuiltStateDir("archive");
    const unreadable = new AppError("restore.pointer_unreadable", {});
    await expect(
      completeRebuild(deps(stateDir, { bucketTerm: async () => Promise.reject(unreadable) })),
    ).rejects.toBe(unreadable);
    expect((await readNodeMembership(suite.db))!.body.term).toBe(0);
    await stat(join(stateDir, RESTORE_RECORD));
  });

  it("reports the re-issue's failure without asking the bucket", async () => {
    const stateDir = await rebuiltStateDir("archive");
    await rm(join(stateDir, "tls", "ca.key"));
    const bucketTerm = vi.fn(async () => null);
    await expect(completeRebuild(deps(stateDir, { bucketTerm }))).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(bucketTerm).not.toHaveBeenCalled();
  });

  it("does not ask the bucket on an ordinary start", async () => {
    const stateDir = await rebuiltStateDir(false);
    const bucketTerm = vi.fn(async () => 5);
    await completeRebuild(deps(stateDir, { bucketTerm }));
    expect(bucketTerm).not.toHaveBeenCalled();
    expect((await readNodeMembership(suite.db))!.body.term).toBe(0);
  });
});

describe("readBucketTerm", () => {
  const SETTINGS: StreamSettings = {
    streamId: LOCATION,
    bucket: {
      region: "eu-west-1",
      bucket: "venue-copy",
      prefix: "",
      accessKeyId: "AKIA",
      secretAccessKey: "secret-0123456789",
    },
  };
  const storeSettings = (settings: StreamSettings) =>
    withTransaction(suite.db, (tx) => writeStreamSettings(tx, RING, settings.bucket, null));
  afterEach(async () => {
    await withTransaction(suite.db, (tx) =>
      deleteCredential(tx, { personId: null, purpose: STREAM_PURPOSE }),
    );
  });

  it("answers null when the box has no bucket settings, without opening a bucket", async () => {
    const openStore = vi.fn();
    expect(await readBucketTerm(suite.db, RING, { openStore })).toBeNull();
    expect(openStore).not.toHaveBeenCalled();
  });

  it("uses the pointer's term above older generations and returns null when the bucket is empty", async () => {
    await storeSettings(SETTINGS);
    const store = memoryRestoreBucket();
    expect(await readBucketTerm(suite.db, RING, { openStore: () => store })).toBeNull();
    const signer = generateNodeKeyPair();
    await writePointer(
      store,
      LOCATION,
      signPointer(
        {
          streamId: LOCATION,
          term: 2,
          nodeId: NODE,
          generation: generationName(2, NODE, NOW),
          writtenAt: NOW.toISOString(),
        },
        signer.privateKey,
      ),
      null,
    );
    expect(await readBucketTerm(suite.db, RING, { openStore: () => store })).toBe(2);
    await claimGeneration(store, LOCATION, generationName(1, NODE, NOW));
    expect(await readBucketTerm(suite.db, RING, { openStore: () => store })).toBe(2);
  });

  it("restores above a generation opened after the pointer was published", async () => {
    const stateDir = await rebuiltStateDir("archive");
    await storeSettings(SETTINGS);
    const store = memoryRestoreBucket();
    const signer = generateNodeKeyPair();
    await writePointer(
      store,
      LOCATION,
      signPointer(
        {
          streamId: LOCATION,
          term: 5,
          nodeId: NODE,
          generation: generationName(5, NODE, NOW),
          writtenAt: NOW.toISOString(),
        },
        signer.privateKey,
      ),
      null,
    );
    await claimGeneration(store, LOCATION, generationName(7, NODE, NOW));
    await completeRebuild(
      deps(stateDir, {
        bucketTerm: () => readBucketTerm(suite.db, RING, { openStore: () => store }),
      }),
    );
    expect((await readNodeMembership(suite.db))!.body.term).toBe(8);
  });

  it("uses the highest valid generation with no pointer", async () => {
    await storeSettings(SETTINGS);
    const store = memoryRestoreBucket();
    await store.put(`gen-99-${NODE}-20261131T101112Z/opened.json`, new Uint8Array());
    await claimGeneration(store, LOCATION, generationName(10, NODE, NOW));
    await claimGeneration(store, LOCATION, generationName(7, NODE, NOW));
    expect(await readBucketTerm(suite.db, RING, { openStore: () => store })).toBe(10);
  });

  it("cancels a generation listing that does not answer before the deadline", async () => {
    await storeSettings(SETTINGS);
    const store = memoryRestoreBucket();
    let listingSignal: AbortSignal | undefined;
    const silent: S3ObjectStore = {
      ...store,
      listFolders: (_prefix, call) => {
        listingSignal = call?.signal;
        return new Promise<never>((_, reject) => {
          listingSignal?.addEventListener("abort", () => reject(new Error("cancelled")), {
            once: true,
          });
        });
      },
    };
    await expect(
      readBucketTerm(suite.db, RING, { openStore: () => silent, timeoutMs: 50 }),
    ).rejects.toMatchObject({ code: "restore.pointer_unreadable" });
    expect(listingSignal?.aborted).toBe(true);
  });

  it.each(["refused listing", "generation at the term cap"] as const)(
    "keeps the restore pending and streaming off after a %s",
    async (failure) => {
      const stateDir = await rebuiltStateDir("stream");
      await storeSettings(SETTINGS);
      const store = memoryRestoreBucket();
      const refused = new AppError("backup.stream_request_failed", {
        operation: "list",
        key: "gen-",
        status: 403,
        name: "AccessDenied",
      });
      const listing: S3ObjectStore =
        failure === "refused listing"
          ? { ...store, listFolders: () => Promise.reject(refused) }
          : store;
      if (failure === "generation at the term cap")
        await claimGeneration(
          store,
          LOCATION,
          generationName(Number.MAX_SAFE_INTEGER - 1, NODE, NOW),
        );
      const log = vi.fn();
      const recordPath = join(stateDir, RESTORE_RECORD);
      const record = await readFile(recordPath, "utf8");
      await expect(
        runFirstStart(
          deps(stateDir, {
            log,
            bucketTerm: () => readBucketTerm(suite.db, RING, { openStore: () => listing }),
          }),
        ),
      ).resolves.toEqual({ mayStream: false, failedSince: NOW.toISOString() });
      expect(log).toHaveBeenCalledWith("error", "restore.first_start_failed", {
        errorCode: failure === "refused listing" ? refused.code : "restore.bucket_term_invalid",
      });
      expect((await readNodeMembership(suite.db))!.body.term).toBe(0);
      expect(await readFile(recordPath, "utf8")).toBe(record);
    },
  );

  it("refuses, rather than answering null, when the bucket does not answer in time", async () => {
    await storeSettings(SETTINGS);
    const silent = {
      ...memoryRestoreBucket(),
      get: () => new Promise<never>(() => {}),
    };
    await expect(
      readBucketTerm(suite.db, RING, { openStore: () => silent, timeoutMs: 50 }),
    ).rejects.toMatchObject({ code: "restore.pointer_unreadable" });
  });

  it("cancels a pointer read the bucket has not answered in time, and not one answered in time", async () => {
    await storeSettings(SETTINGS);
    const store = memoryRestoreBucket();
    const signals: (AbortSignal | undefined)[] = [];
    let answers = false;
    const recording: S3ObjectStore = {
      ...store,
      get: (key, call) => {
        signals.push(call?.signal);
        if (answers) return store.get(key, call);
        return new Promise<never>((_, reject) => {
          call?.signal?.addEventListener("abort", () => reject(new Error("cancelled")), {
            once: true,
          });
        });
      },
    };
    await expect(
      readBucketTerm(suite.db, RING, { openStore: () => recording, timeoutMs: 50 }),
    ).rejects.toMatchObject({ code: "restore.pointer_unreadable" });
    answers = true;
    expect(
      await readBucketTerm(suite.db, RING, { openStore: () => recording, timeoutMs: 50 }),
    ).toBeNull();
    await delay(100);
    expect(signals.map((signal) => signal?.aborted)).toEqual([true, false]);
  });

  it("leaves no timer waiting once the bucket has answered in time", async () => {
    await storeSettings(SETTINGS);
    const store = memoryRestoreBucket();
    const bound = 123_457;
    const live = new Set<number>();
    let created = 0;
    const timers = createHook({
      init(id, type, _trigger, resource) {
        if (type === "Timeout" && (resource as { _idleTimeout?: number })._idleTimeout === bound) {
          created += 1;
          live.add(id);
        }
      },
      destroy(id) {
        live.delete(id);
      },
    }).enable();
    try {
      expect(
        await readBucketTerm(suite.db, RING, { openStore: () => store, timeoutMs: bound }),
      ).toBeNull();
      await new Promise((resolve) => setImmediate(resolve));
      expect(created).toBe(1);
      expect(live.size).toBe(0);
    } finally {
      timers.disable();
    }
  });

  it("refuses when the pointer in the bucket cannot be read", async () => {
    await storeSettings(SETTINGS);
    const store = memoryRestoreBucket();
    await store.put(pointerKey(), new TextEncoder().encode("not json"), undefined);
    await expect(readBucketTerm(suite.db, RING, { openStore: () => store })).rejects.toMatchObject({
      code: "backup.stream_pointer_invalid",
    });
  });

  it("refuses when the stored settings cannot be read, without opening a bucket", async () => {
    await storeSettings(SETTINGS);
    const openStore = vi.fn();
    await expect(readBucketTerm(suite.db, OTHER_RING, { openStore })).rejects.toMatchObject({
      code: "credentials.decrypt_failed",
    });
    expect(openStore).not.toHaveBeenCalled();
  });

  it("refuses with restore.pointer_unreadable when reading the settings fails with no code", async () => {
    const closed = {
      withWriteLock: () => Promise.reject(new Error("database is closed")),
    } as unknown as Database;
    const openStore = vi.fn();
    await expect(readBucketTerm(closed, RING, { openStore })).rejects.toMatchObject({
      code: "restore.pointer_unreadable",
    });
    expect(openStore).not.toHaveBeenCalled();
  });

  it("refuses when the bucket cannot be opened", async () => {
    await storeSettings(SETTINGS);
    const openStore = () => {
      throw new Error("no client");
    };
    await expect(readBucketTerm(suite.db, RING, { openStore })).rejects.toMatchObject({
      code: "restore.pointer_unreadable",
    });
  });

  it("opens the stored bucket itself when no store is given", async () => {
    // Nothing listens on port 1, so the real client's request fails with the client's own code.
    await storeSettings({
      ...SETTINGS,
      bucket: { ...SETTINGS.bucket, endpoint: "http://127.0.0.1:1" },
    });
    await expect(readBucketTerm(suite.db, RING, { timeoutMs: 5_000 })).rejects.toMatchObject({
      code: "backup.stream_request_failed",
    });
  });
});

describe("runFirstStart", () => {
  it("keeps the restore marker until missing bucket settings are repaired", async () => {
    const stateDir = await rebuiltStateDir("archive");
    await withTransaction(suite.db, (tx) =>
      writeStreamSettings(
        tx,
        RING,
        {
          region: "eu-west-1",
          bucket: "venue-copy",
          prefix: "",
          accessKeyId: "AKIA",
          secretAccessKey: "secret-0123456789",
        },
        null,
      ),
    );
    try {
      await omitStoredStreamField(suite.db, RING, "endpoint");
      const openStore = vi.fn(() => memoryRestoreBucket());
      const log = vi.fn();
      const firstStart = deps(stateDir, {
        log,
        bucketTerm: () => readBucketTerm(suite.db, RING, { openStore }),
      });
      await expect(runFirstStart(firstStart)).resolves.toEqual({
        mayStream: false,
        failedSince: NOW.toISOString(),
      });
      expect(log).toHaveBeenCalledWith("error", "restore.first_start_failed", {
        errorCode: "credentials.unusable",
      });
      expect(openStore).not.toHaveBeenCalled();
      await stat(join(stateDir, RESTORE_RECORD));
      expect((await readNodeMembership(suite.db))!.body.term).toBe(0);

      await withTransaction(suite.db, (tx) =>
        writeStreamSettings(
          tx,
          RING,
          {
            region: "eu-west-1",
            bucket: "venue-copy",
            prefix: "",
            accessKeyId: "AKIA",
            secretAccessKey: "secret-0123456789",
          },
          null,
        ),
      );
      await expect(runFirstStart(firstStart)).resolves.toEqual({
        mayStream: true,
        failedSince: null,
      });
      expect(openStore).toHaveBeenCalledTimes(1);
      await expect(stat(join(stateDir, RESTORE_RECORD))).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      await withTransaction(suite.db, (tx) =>
        deleteCredential(tx, { personId: null, purpose: STREAM_PURPOSE }),
      );
    }
  });

  it("opens for sales without streaming, logs restore.first_start_failed, and keeps the marker for the next start", async () => {
    const stateDir = await rebuiltStateDir("stream");
    const log = vi.fn();
    await expect(runFirstStart(deps(stateDir, { ring: OTHER_RING, log }))).resolves.toEqual({
      mayStream: false,
      failedSince: NOW.toISOString(),
    });
    expect(log).toHaveBeenCalledWith("error", "restore.first_start_failed", {
      errorCode: "credentials.decrypt_failed",
    });
    await stat(join(stateDir, RESTORE_RECORD));
    await expect(runFirstStart(deps(stateDir))).resolves.toEqual({
      mayStream: true,
      failedSince: null,
    });
    await expect(stat(join(stateDir, RESTORE_RECORD))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("fails, keeps the marker and does not stream, when a bucket is set up but does not answer", async () => {
    const stateDir = await rebuiltStateDir("archive");
    await withTransaction(suite.db, (tx) =>
      writeStreamSettings(
        tx,
        RING,
        {
          region: "eu-west-1",
          bucket: "venue-copy",
          prefix: "",
          accessKeyId: "AKIA",
          secretAccessKey: "secret-0123456789",
        },
        null,
      ),
    );
    try {
      const silent = { ...memoryRestoreBucket(), get: () => new Promise<never>(() => {}) };
      const log = vi.fn();
      await expect(
        runFirstStart(
          deps(stateDir, {
            log,
            bucketTerm: () =>
              readBucketTerm(suite.db, RING, { openStore: () => silent, timeoutMs: 50 }),
          }),
        ),
      ).resolves.toEqual({ mayStream: false, failedSince: NOW.toISOString() });
      expect(log).toHaveBeenCalledWith("error", "restore.first_start_failed", {
        errorCode: "restore.pointer_unreadable",
      });
      await stat(join(stateDir, RESTORE_RECORD));
      expect((await readNodeMembership(suite.db))!.body.term).toBe(0);
    } finally {
      await withTransaction(suite.db, (tx) =>
        deleteCredential(tx, { personId: null, purpose: STREAM_PURPOSE }),
      );
    }
  });

  it("stops the start, rather than selling, when the restored membership document fails its check", async () => {
    const stateDir = await rebuiltStateDir("stream");
    await tamperHeldRow();
    const log = vi.fn();
    await expect(runFirstStart(deps(stateDir, { log }))).rejects.toMatchObject({
      code: "restore.membership_invalid",
    });
    expect(log).not.toHaveBeenCalledWith("error", "restore.first_start_failed", expect.anything());
    await stat(join(stateDir, RESTORE_RECORD));
  });

  it("streams on an ordinary start", async () => {
    const stateDir = await rebuiltStateDir(false);
    await expect(runFirstStart(deps(stateDir))).resolves.toEqual({
      mayStream: true,
      failedSince: null,
    });
  });
});

describe("assertHeldMembershipReadable", () => {
  async function storeDocumentText(text: string): Promise<void> {
    await suite.db.execute(sql`update node_membership set document = ${text} where id = 1`);
  }

  async function notAListText(): Promise<string> {
    const held = (await readNodeMembership(suite.db))!;
    return JSON.stringify({
      ...held,
      body: { ...held.body, nodes: { first: held.body.nodes[0] } },
    });
  }

  it("refuses a restored document whose stored text is not JSON", async () => {
    const stateDir = await rebuiltStateDir("stream");
    await storeDocumentText("{not json");
    await expect(assertHeldMembershipReadable(stateDir, suite.db)).rejects.toMatchObject({
      code: "restore.membership_invalid",
      params: { reason: "malformed" },
    });
  });

  it("refuses a restored document whose list of machines is not a list", async () => {
    const stateDir = await rebuiltStateDir("archive");
    await storeDocumentText(await notAListText());
    await expect(assertHeldMembershipReadable(stateDir, suite.db)).rejects.toMatchObject({
      code: "restore.membership_invalid",
      params: { reason: "malformed" },
    });
  });

  it.each(["null", "42", '"a document"'])(
    "refuses a restored row whose stored document is the JSON value %s",
    async (text) => {
      const stateDir = await rebuiltStateDir("stream");
      await storeDocumentText(text);
      await expect(assertHeldMembershipReadable(stateDir, suite.db)).rejects.toMatchObject({
        code: "restore.membership_invalid",
        params: { reason: "malformed" },
      });
    },
  );

  it.each(["{not json", '{"body":{"nodes":{}}}', "{}"])(
    "refuses an ordinary start with malformed membership text %s",
    async (stored) => {
      const stateDir = await rebuiltStateDir(false);
      await storeDocumentText(stored);
      await expect(assertHeldMembershipReadable(stateDir, suite.db)).rejects.toMatchObject({
        code: "restore.membership_invalid",
        params: { reason: "malformed" },
      });
    },
  );

  it("refuses an ordinary start when the membership list contains a null entry", async () => {
    const stateDir = await rebuiltStateDir(false);
    const held = (await readNodeMembership(suite.db))!;
    await storeDocumentText(JSON.stringify({ ...held, body: { ...held.body, nodes: [null] } }));
    await expect(assertHeldMembershipReadable(stateDir, suite.db)).rejects.toMatchObject({
      code: "restore.membership_invalid",
      params: { reason: "malformed" },
    });
  });

  it("passes an ordinary start with stored JSON null", async () => {
    const stateDir = await rebuiltStateDir(false);
    await storeDocumentText("null");
    await expect(assertHeldMembershipReadable(stateDir, suite.db)).resolves.toBeUndefined();
  });

  it("passes an ordinary start with no membership row", async () => {
    const stateDir = await rebuiltStateDir(false);
    await suite.db.execute(sql`delete from node_membership`);
    await expect(assertHeldMembershipReadable(stateDir, suite.db)).resolves.toBeUndefined();
  });

  it("passes a well-formed restored document, even one whose signature no longer matches", async () => {
    const stateDir = await rebuiltStateDir("stream");
    await tamperHeldRow();
    await expect(assertHeldMembershipReadable(stateDir, suite.db)).resolves.toBeUndefined();
  });

  it("passes a restored database holding no document", async () => {
    const stateDir = await rebuiltStateDir("stream");
    await suite.db.execute(sql`delete from node_membership`);
    await expect(assertHeldMembershipReadable(stateDir, suite.db)).resolves.toBeUndefined();
  });

  it("throws on, uncoded, a read that fails for another reason than unreadable text", async () => {
    const stateDir = await rebuiltStateDir("stream");
    const failure = new Error("disk gone");
    const db = { execute: () => Promise.reject(failure) } as unknown as Database;
    await expect(assertHeldMembershipReadable(stateDir, db)).rejects.toBe(failure);
  });

  it("refuses membership admission when restore state cannot be reached", async () => {
    const dir = await mkdtemp(join(tmpdir(), "waitron-rebuild-"));
    dirs.push(dir);
    const notADirectory = join(dir, "state");
    await writeFile(notADirectory, "");
    await expect(assertHeldMembershipReadable(notADirectory, suite.db)).rejects.toMatchObject({
      code: "restore.flow_unreadable",
    });
  });
});

describe("deferFirstStart", () => {
  it("leaves the marker, the certificate and the term alone, and holds the stream", async () => {
    const stateDir = await rebuiltStateDir("archive");
    const leafBefore = await readFile(join(stateDir, "tls", "server.pem"));
    const log = vi.fn();
    await expect(deferFirstStart(stateDir, log)).resolves.toEqual({
      mayStream: false,
      failedSince: null,
    });
    expect(log).toHaveBeenCalledWith("warn", "restore.first_start_deferred", {});
    await stat(join(stateDir, RESTORE_RECORD));
    expect(await readFile(join(stateDir, "tls", "server.pem"))).toEqual(leafBefore);
    expect((await readNodeMembership(suite.db))!.body.term).toBe(0);
  });

  it("changes nothing on an ordinary start", async () => {
    const stateDir = await rebuiltStateDir(false);
    const log = vi.fn();
    await expect(deferFirstStart(stateDir, log)).resolves.toEqual({
      mayStream: true,
      failedSince: null,
    });
    expect(log).not.toHaveBeenCalled();
  });

  it("refuses deferred startup when restore state cannot be read", async () => {
    // The state folder is a file, so looking inside it fails with ENOTDIR rather than ENOENT.
    const dir = await mkdtemp(join(tmpdir(), "waitron-rebuild-"));
    dirs.push(dir);
    const notADirectory = join(dir, "state");
    await writeFile(notADirectory, "");
    await expect(deferFirstStart(notADirectory, () => {})).rejects.toMatchObject({
      code: "restore.flow_unreadable",
    });
  });
});
