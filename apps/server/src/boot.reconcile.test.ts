import { getRequestListener } from "@hono/node-server";
import { loadKeyRing, nodeSigningPublicKey } from "@waitron/credentials";
import {
  invoiceSeries,
  nodes,
  readNodeMembership,
  setNodePublicKey,
  stampDeployment,
  withNodeTransaction,
  writeNodeMembership,
} from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { endorseKey, type NodeStanding } from "@waitron/membership";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { pinPrimaryKeyTx, readHandoverRestriction, writeMirrorLink } from "@waitron/node-db";
import { Hono } from "hono";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Agent } from "undici";
import { expect, it, onTestFinished, vi } from "vitest";
import { seedModuleSettings } from "../test/module-settings.js";
import { ensureBoxSecrets } from "./box-secrets.js";
import { mountManagementMembershipRoutes } from "./management-membership-routes.js";
import { establishNodeIdentity, readNodeIdentityKey } from "./node-identity.js";
import { mountPeerStatusApi } from "./peer-status-api.js";
import { mintSelfSignedServerCert } from "./self-signed-cert.js";
import {
  copyMigrationsRoot,
  tradingBootEnv,
  TRADING_BOOT_KEY_ENV,
} from "./testing/boot-trading-fixture.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { signedMembershipDoc } from "./testing/membership-doc-fixture.js";
import { retainHttpListener } from "./testing/retained-http-listener.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { beforeServerStarts, startServer, httpPort } = ephemeralServerFixture();
const migrations = migrationOptionsFor(manifestSets(), null);
const returning = useVenueDb({ migrations });
const original = useVenueDb({ migrations });
const RETURNING = "33333333-3333-4333-8333-333333333333";
const ORIGINAL = "66666666-6666-4666-8666-666666666666";
const RETURNING_URL = "https://returning.example.test";
const STALE_LINK = "http://127.0.0.1:1/";
const SIGNED_REQUEST = { method: "POST", path: "/api/node/peer-status", status: 200 };
const ring = loadKeyRing(TRADING_BOOT_KEY_ENV);
const boxCaPem = mintSelfSignedServerCert({
  hostnames: ["original.example.test"],
  ipAddresses: [],
  now: new Date(),
}).caCertPem;

async function linkedBoxes(held: boolean, takeover = false) {
  beforeServerStarts();
  await seedVenue(returning.db, { name: "Returning box venue", invoiceLocales: ["en"] });
  await seedModuleSettings(returning.db, { "fiscal-none": false });
  await stampDeployment(returning.db, "preproduction");
  const boxRows = [
    { id: RETURNING, name: "Returning box" },
    { id: ORIGINAL, name: "Original box" },
  ];
  await returning.db.insert(nodes).values(boxRows);
  await original.db.insert(nodes).values(boxRows);
  await returning.db.insert(invoiceSeries).values({ nodeId: RETURNING, code: "A" });
  await establishNodeIdentity({ ownerDb: returning.db, node: returning.node, ring }, RETURNING);
  await establishNodeIdentity({ ownerDb: original.db, node: original.node, ring }, ORIGINAL);

  const returningPrivate = await readNodeIdentityKey(returning.node, ring, RETURNING);
  const originalPrivate = await readNodeIdentityKey(original.node, ring, ORIGINAL);
  const originalPublic = nodeSigningPublicKey(originalPrivate);
  const returningPublic = nodeSigningPublicKey(returningPrivate);
  await setNodePublicKey(returning.db, ORIGINAL, originalPublic);
  await withNodeTransaction(returning.node, (tx) =>
    pinPrimaryKeyTx(tx, RETURNING, { primaryNodeId: ORIGINAL, publicKey: originalPublic }),
  );
  const endorsement = endorseKey(RETURNING, returningPublic, ORIGINAL, originalPrivate);

  const app = new Hono();
  const requests: { method: string; path: string; status: number; body?: unknown }[] = [];
  app.use("*", async (c, next) => {
    await next();
    const { method, path } = c.req;
    if (path !== SIGNED_REQUEST.path && path !== "/management-api/membership") return;
    requests.push({
      method,
      path,
      status: c.res.status,
      ...(method === "GET" ? { body: await c.res.clone().json() } : {}),
    });
  });
  const listener = await retainHttpListener(
    "127.0.0.1",
    createServer(getRequestListener(app.fetch)),
  );
  onTestFinished(() => listener.close());
  const peerUrl = `http://${listener.host}:${listener.port}`;
  const log = () => {};
  mountPeerStatusApi(app, { db: original.db, node: original.node, nodeId: ORIGINAL, ring }, log);
  mountManagementMembershipRoutes(
    app,
    {
      db: original.db,
      cfg: { nodeId: ORIGINAL },
      rpId: "localhost",
      origin: peerUrl,
      secureCookies: false,
      credentialKeyRing: ring,
    },
    log,
    ring,
  );

  const chart = (term: number, serving: string) => {
    const standing = (id: string): NodeStanding =>
      id === serving ? "serving-primary" : "sell-only";
    const privateKey = serving === RETURNING ? returningPrivate : originalPrivate;
    const publicKey = serving === RETURNING ? returningPublic : originalPublic;
    return {
      ...signedMembershipDoc(term, {
        signerNodeId: serving,
        keyPair: { privateKey, publicKey },
        nodes: [
          { nodeId: RETURNING, contactUrl: RETURNING_URL, standing: standing(RETURNING) },
          { nodeId: ORIGINAL, contactUrl: peerUrl, standing: standing(ORIGINAL) },
        ],
      }),
      endorsements: [endorsement],
    };
  };
  if (held) await writeNodeMembership(returning.db, chart(1, RETURNING));
  await writeNodeMembership(original.db, takeover ? chart(2, ORIGINAL) : chart(1, RETURNING));
  await writeMirrorLink(returning.node, RETURNING, {
    originUrl: takeover ? STALE_LINK : peerUrl,
    boxHostname: "original.example.test",
    boxCaPem,
    originNodeId: ORIGINAL,
  });

  const stateDir = await mkdtemp(join(tmpdir(), "waitron-reconcile-"));
  onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
  return { requests, stateDir };
}

async function withReturningBox(stateDir: string, visit: () => Promise<void>): Promise<void> {
  const migrationsRoot = join(stateDir, "migrations");
  await copyMigrationsRoot(migrationsRoot);
  const server = await startServer(
    tradingBootEnv(returning.db, stateDir, RETURNING, migrationsRoot),
  );
  try {
    await visit();
  } finally {
    await server.close();
  }
}

it("a promoted spare with an unchanged chart starts after the signed check alone", async () => {
  const { requests, stateDir } = await linkedBoxes(true);
  await withReturningBox(stateDir, async () => {
    const response = await fetch(`http://127.0.0.1:${httpPort()}/api/node`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ acceptingSales: true });
  });
  expect((await readNodeMembership(returning.db))?.body.term).toBe(1);
  expect(requests).toEqual([SIGNED_REQUEST]);
}, 60_000);

it("a box with a saved link and no chart starts without a membership request", async () => {
  const { requests, stateDir } = await linkedBoxes(false);
  await withReturningBox(stateDir, async () => {
    const response = await fetch(`http://127.0.0.1:${httpPort()}/api/node`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ acceptingSales: true });
  });
  expect(await readNodeMembership(returning.db)).toBeNull();
  expect(requests).toEqual([]);
}, 60_000);

it("a restored box asks the address in its chart and records a takeover before it can sell", async () => {
  const { requests, stateDir } = await linkedBoxes(true, true);
  await ensureBoxSecrets({
    stateDir,
    hostnames: ["waitron.local", "localhost"],
    now: () => new Date(),
    listIpv4: () => [],
  });
  const restore = join(stateDir, "flows", "restore", "record.json");
  const record = JSON.stringify({
    version: 1,
    phase: "first-start",
    firstStart: { source: "archive" },
  });
  await mkdir(join(stateDir, "flows", "restore"), { recursive: true });
  await writeFile(restore, record);
  const certificate = join(stateDir, "tls", "server.pem");
  const before = await readFile(certificate);
  const dispatcher = new Agent({
    connect: { ca: await readFile(join(stateDir, "tls", "ca.crt")) },
  });
  try {
    await withReturningBox(stateDir, async () => {
      const base = `https://127.0.0.1:${httpPort()}`;
      const response = await fetch(`${base}/api/node`, { dispatcher } as RequestInit);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ acceptingSales: false });
    });
  } finally {
    await dispatcher.close();
  }
  expect(requests).toEqual([SIGNED_REQUEST]);
  expect((await readNodeMembership(returning.db))?.body.term).toBe(2);
  expect(await readHandoverRestriction(returning.node, RETURNING)).toMatchObject({
    kind: "superseded",
    successorNodeId: ORIGINAL,
    membershipTerm: 2,
  });
  expect(await readFile(restore, "utf8")).toBe(record);
  expect(await readFile(certificate)).toEqual(before);
}, 60_000);
