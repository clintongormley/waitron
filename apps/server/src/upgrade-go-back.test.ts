import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { sql } from "drizzle-orm";
import { expect, it, onTestFinished, vi } from "vitest";
import {
  openVenueDatabase,
  printJobs,
  recordActivity,
  withTransaction,
  type Database,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { changeSinceCopy, copyStoppedTree } from "../../../scripts/box/upgrades/copy.mjs";
import { seedModuleSettings } from "../test/module-settings.js";
import { provisionBillVenue, type BillVenue } from "./testing/bill-venue.js";
import { copyMigrationsRoot, tradingBootEnv } from "./testing/boot-trading-fixture.js";
import { TEST_RELEASE, writeDeclarationFolder } from "./testing/declaration-folder.js";
import { ephemeralServerFixture, untilBoxAnswers } from "./testing/ephemeral-server-fixture.js";
import { freePorts } from "./testing/free-ports.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import { TORTE } from "./testing/venue-dessert.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { startServer, httpPort } = ephemeralServerFixture();
let venue: BillVenue;
let counter: ZoneOffers;
let managementCookie: string;
const suite = useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    counter = await offerProducts(db, { zone: "counter", orderStart: "counter" });
    const [owner] = db.all<{ id: string }>(
      sql`select id from persons where email = 'owner@example.test'`,
    );
    const { token } = await withTransaction(db, (tx) =>
      startManagementSession(tx, { method: "password", personId: owner!.id }),
    );
    managementCookie = `${MANAGEMENT_COOKIE}=${token}`;
    await seedModuleSettings(db, { "fiscal-none": false });
  },
});

async function sell() {
  const productId = venue.db.all<{ id: string }>(
    sql`select id from products where name = ${TORTE}`,
  )[0]!.id;
  const answer = await fetch(
    `http://127.0.0.1:${httpPort()}/api/working-orders/${randomUUID()}/payments`,
    {
      method: "POST",
      headers: { "content-type": "application/json", cookie: venue.cookie },
      body: JSON.stringify({
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "20.00",
        dining: "eat_in",
        basket: {
          zoneId: counter.zoneId,
          lines: [{ menuItemId: counter.offerFor(productId), quantity: "1" }],
        },
      }),
    },
  );
  expect(answer.status, await answer.text()).toBe(200);
}

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);

/** What the daily tidy-up removes from a venue that has traded for over a month. */
async function seedOldRows(db: Database) {
  const [printer] = db.all<{ id: string }>(sql`select id from printers`);
  await db.insert(printJobs).values({
    printerId: printer!.id,
    payload: new Uint8Array([27, 64, 1]),
    status: "done",
    createdAt: daysAgo(8).toISOString(),
  });
  await withTransaction(db, (tx) =>
    recordActivity(tx, {
      kind: "settings.saved",
      subjectId: "venue",
      personId: null,
      data: { revision: 1 },
      at: daysAgo(31),
    }),
  );
}

/** A venue that has opened and sold before, copied as an upgrade copies it, and opened again. */
async function openedAgain(during: (state: string) => Promise<void>, declarationRoot?: string) {
  const root = await mkdtemp(join(tmpdir(), "waitron-upgrade-go-back-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const [state, copy, migrations] = ["state", "copy", "migrations"].map((name) => join(root, name));
  const directory = join(state!, "venue");
  await mkdir(directory, { recursive: true });
  suite.db.run(sql`vacuum into ${join(directory, "venue.db")}`);
  await copyMigrationsRoot(migrations!);
  const [port] = await freePorts(1);
  const env = {
    ...tradingBootEnv(suite.db, state!, venue.cfg.nodeId, migrations!),
    WAITRON_VENUE_DIR: directory,
    WAITRON_HTTP_PORT: String(port),
  };
  const serving = async (use: (state: string) => Promise<void>, release = {}) => {
    const server = await startServer(env, env, { boxHost: synchronisedBoxHost(), ...release });
    try {
      await untilBoxAnswers(async () => {
        const base = `http://127.0.0.1:${httpPort()}`;
        expect((await fetch(`${base}/health`)).status).toBe(200);
        const [dashboard, till] = await Promise.all([
          fetch(`${base}/management-api/alerts`, { headers: { cookie: managementCookie } }),
          fetch(`${base}/api/device/zones`, { headers: { cookie: venue.cookie } }),
        ]);
        expect([dashboard.status, till.status]).toEqual([200, 200]);
      });
      await use(state!);
    } finally {
      await server.close();
    }
  };
  await serving(sell);
  const store = await openVenueDatabase(directory);
  await seedOldRows(store.venue).finally(() => store.close());
  await copyStoppedTree(state!, copy!);
  await serving(during, declarationRoot === undefined ? {} : { declarationRoot });
  return changeSinceCopy(state!, copy!);
}

it("opening a venue again changes nothing going back would lose", async () => {
  // Work a start puts off by a few seconds has to happen before the comparison.
  expect(await openedAgain(() => delay(5_000))).toBeNull();
}, 120_000);

it("a sale does", async () => {
  expect(await openedAgain(sell)).toMatch(/^table \w+ in venue\.db$/);
}, 120_000);

it("a new release keeping its own declaration does not", async () => {
  const declaration = await mkdtemp(join(tmpdir(), "waitron-upgrade-declaration-"));
  onTestFinished(() => rm(declaration, { recursive: true, force: true }));
  await writeDeclarationFolder(declaration);
  const change = await openedAgain(async (state) => {
    const db = new DatabaseSync(join(state, "venue", "venue.db"), { readOnly: true });
    const kept = db.prepare("select version from declaraciones_responsables").all();
    db.close();
    expect(kept).toEqual([{ version: TEST_RELEASE.version }]);
  }, declaration);
  expect(change).toBeNull();
}, 120_000);
