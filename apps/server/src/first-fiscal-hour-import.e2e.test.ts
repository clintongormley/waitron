import { seriesWithNextNumber, advanceSeriesTo } from "@waitron/db/testing/seed.js";
import { dirname, join } from "node:path";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { Agent } from "undici";
import { Hono } from "hono";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ALL_MODULES } from "@waitron/composition";
import { openVenueDatabase, invoiceSeries, stampDeployment, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { randomUUID } from "node:crypto";
import {
  addProductToMenu,
  publishMenu,
  previewMenu,
  createMenu,
  createProduct,
} from "@waitron/menu";
import { emptyDrainResult } from "@waitron/fiscal";
import { allocationInstallations } from "@waitron/fiscal-verifactu/test/allocation-rows.js";
import { persons } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { enabledModules } from "@waitron/module";
import {
  applyVenue,
  initialVenueApplyInput,
  planVenue,
  venueFiscalSelection,
} from "@waitron/provisioning";
import { request, PASSWORD } from "../test/first-fiscal.js";
import { ownedHourSetup } from "../test/owned-hour-setup.js";
import { schemaVersionsByModule } from "./backup-manifest.js";
import { startServer, type StartedServer } from "./boot.js";
import { loadBoxEnv } from "./box-env.js";
import {
  buildConfigurationBundle,
  decodeConfigurationBundle,
  encodeConfigurationBundle,
} from "./configuration-transfer.js";
import { copyMigrationsRoot } from "./testing/boot-harness.js";
import { freePorts } from "./testing/free-ports.js";
import { mountSetup } from "./setup-api.js";
import { createFirstSetupModuleHost } from "./module-operation-host.js";
import { createHourTestClock, type HourTestClock } from "./testing/hour-test-clock.js";
import { useTestProducer } from "./testing/test-producer.js";

useTestProducer();

vi.mock("@waitron/composition", async (original) => {
  const actual = await original<typeof import("@waitron/composition")>();
  return {
    ...actual,
    ALL_MODULES: actual.ALL_MODULES.map((module) =>
      module.name !== "fiscal-verifactu"
        ? module
        : {
            ...module,
            fiscal: {
              ...module.fiscal!,
              provisioningSecret: {
                required: (environment: string) => environment === "production",
                // Stands in for reading the type from the file.
                validate: (raw: unknown) => ({ ...(raw as object), certKind: "sello" }),
                seal: async () => {},
              },
              drain: async () => ({ ...emptyDrainResult(), recordsAccepted: 1 }),
            },
          },
    ),
  };
});
const time = vi.hoisted(() => ({ clock: undefined as unknown as HourTestClock }));
vi.mock("@waitron/fiscal-verifactu/src/hour-clock-time-service.js", () => ({
  observeTimeServiceHourClock: async () => ({
    source: "internet",
    result: "usable",
    instantMs: time.clock.wall(),
    uncertaintyMs: 500,
    wallStartedMs: time.clock.wall(),
    wallFinishedMs: time.clock.wall(),
    monotonicStartedMs: time.clock.monotonic(),
    monotonicFinishedMs: time.clock.monotonic(),
  }),
}));
vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));
const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const roots: string[] = [];
let clockInstant = 0;
let clockMonotonic = 0;
/** The fiscal module's clock: whichever test clock the last `setClock` started. */
const testClock: HourTestClock = {
  wall: () => time.clock.wall(),
  monotonic: () => time.clock.monotonic(),
  advance: (ms) => time.clock.advance(ms),
  set: (ms) => time.clock.set(ms),
};
function setClock(instant: string) {
  clockInstant = Date.parse(instant);
  time.clock = createHourTestClock(clockInstant);
  clockMonotonic = performance.now();
  vi.setSystemTime(clockInstant);
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  setClock("2026-10-16T11:40:00Z");
  vi.spyOn(Date, "now").mockImplementation(
    () => clockInstant + Math.trunc(performance.now() - clockMonotonic),
  );
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

/** The longest base a code may have, so the export's codes must carry no installation suffix. */
const LONGEST_BASE = "ABCDEFGHIJKLMNOPQRSTU";
const sourceRequest = { ...request, fullCorrectiveSeriesCode: LONGEST_BASE };

async function configurationArtifact() {
  setClock("2026-10-16T10:40:00Z");
  const root = await mkdtemp(join(tmpdir(), "hour-import-source-"));
  roots.push(root);
  const host = createFirstSetupModuleHost({
    stateDir: join(root, "state"),
    venueDir: join(root, "venue"),
    modules: ALL_MODULES,
    environment: {},
    database: () => source.db,
    testClock,
  });
  const app = new Hono();
  mountSetup(app, { environment: "preproduction", devMode: true, firstFiscal: host }, () => {});
  const owned = await ownedHourSetup(
    async (input, init) => app.request(String(input), init),
    "https://source.test",
    sourceRequest,
    PASSWORD,
    undefined,
    testClock,
  );
  const state = (await host.store.read())!;
  const selected = enabledModules(
    host.modules,
    venueFiscalSelection(host.modules, "ES-common").config,
  );
  await stampDeployment(source.db, "preproduction");
  const created = await host.coordinator.run(() =>
    applyVenue(planVenue(state.frozen.request, selected), {
      db: source.db,
      modules: selected,
      ...initialVenueApplyInput(owned.initialOperations),
    }),
  );
  await withTransaction(source.db, async (tx) => {
    await advanceSeriesTo(tx, created.nodeId, 42);
    const menu = await createMenu(tx, { name: "Lunch" });
    const product = await createProduct(tx, {
      categoryId: null,
      name: "Imported gazpacho",
      pricingUnit: "each",
      unitPrice: "7.25",
    });
    await addProductToMenu(tx, { menuId: menu.id, productId: product.id });
    const [person] = await tx.select().from(persons);
    await publishMenu(tx, menu.id, (await previewMenu(tx, menu.id)).hash, person!.id);
  });
  expect(
    (await source.db.select(seriesWithNextNumber).from(invoiceSeries)).map(
      ({ code, nextNumber }) => ({
        code,
        nextNumber,
      }),
    ),
  ).toEqual([
    { code: "A-0CNM2", nextNumber: 42 },
    { code: `${LONGEST_BASE}-0CNM2`, nextNumber: 42 },
    { code: "FF-0CNM2", nextNumber: 42 },
    { code: "R-0CNM2", nextNumber: 42 },
  ]);
  setClock("2026-10-16T11:40:00Z");
  const bundle = await buildConfigurationBundle(
    source.db,
    {
      ...created,
      sourceOperatorId: (await source.db.select().from(persons))[0]!.id,
    },
    selected,
    new Date("2026-10-15T12:00:00Z"),
    await schemaVersionsByModule({ venue: source.db, node: source.node }, selected),
  );
  for (const name of ["invoice_series", "verifactu_records", "verifactu_identities"])
    expect(bundle.tables).not.toHaveProperty(name);
  bundle.preparation = {
    origin: "https://cloud.example.test",
    venueId: randomUUID(),
    installationId: randomUUID(),
    remoteAccess: false,
    cloudBackups: true,
    menus: [
      {
        id: String(bundle.tables.menus!.find((row) => row.name === "Lunch")!.id),
        address: "printed",
        online: true,
        published: true,
      },
    ],
  };
  return {
    artifact: encodeConfigurationBundle(bundle, "import passphrase"),
    sourceNodeId: created.nodeId,
    sourceAdministratorId: state.frozen.administratorId,
  };
}

it.each([
  { environment: "preproduction", newTaxpayer: false, change: "none" },
  { environment: "preproduction", newTaxpayer: true, change: "none" },
  { environment: "production", newTaxpayer: false, change: "none" },
  { environment: "production", newTaxpayer: true, change: "none" },
  { environment: "preproduction", newTaxpayer: false, change: "replacement" },
  { environment: "preproduction", newTaxpayer: false, change: "missing" },
] as const)(
  "$environment hour setup imports configuration with fresh counters ($newTaxpayer, $change)",
  async ({ environment, newTaxpayer, change }) => {
    const { artifact, sourceNodeId, sourceAdministratorId } = await configurationArtifact();
    const root = await mkdtemp(join(tmpdir(), "hour-import-"));
    roots.push(root);
    const stateDir = join(root, "state"),
      venueDir = join(root, "venue"),
      migrations = join(root, "migrations");
    await mkdir(stateDir);
    await copyMigrationsRoot(migrations);
    const [port] = await freePorts(1);
    const env = {
      WAITRON_ENV: environment === "preproduction" ? "dev" : "production",
      WAITRON_STATE_DIR: stateDir,
      WAITRON_VENUE_DIR: venueDir,
      WAITRON_MIGRATIONS_DIR: migrations,
      WAITRON_HTTP_HOST: "127.0.0.1",
      WAITRON_HTTP_PORT: String(port),
      WAITRON_HTTP_LANDING_PORT: "0",
      WAITRON_MANAGEMENT_RP_ID: "localhost",
      WAITRON_MANAGEMENT_ORIGIN: "https://localhost",
    };
    let server: StartedServer | undefined, agent: Agent | undefined;
    vi.spyOn(process, "kill").mockReturnValue(true);
    try {
      server = await startServer(env, {}, { testClock });
      agent = new Agent({ connect: { ca: await readFile(join(stateDir, "tls/ca.crt")) } });
      const base = `https://127.0.0.1:${port}`;
      const transport: typeof fetch = (input, init) =>
        fetch(input, { ...init, dispatcher: agent } as RequestInit);
      const staged = await transport(`${base}/setup-api/configuration`, {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "x-waitron-export-passphrase": "import passphrase",
        },
        body: new Uint8Array(artifact).buffer,
      });
      const exported = decodeConfigurationBundle(artifact, "import passphrase");
      expect(exported.tables.products).toHaveLength(1);
      expect({ status: staged.status, body: await staged.json() }).toMatchObject({
        status: 200,
        body: { modules: expect.arrayContaining(["core"]) },
      });
      expect(exported.venue).toMatchObject({
        seriesCode: "A",
        fullSeriesCode: "FF",
        correctiveSeriesCode: "R",
        fullCorrectiveSeriesCode: LONGEST_BASE,
      });
      const target = {
        ...request,
        seriesCode: exported.venue.seriesCode,
        fullSeriesCode: exported.venue.fullSeriesCode,
        correctiveSeriesCode: exported.venue.correctiveSeriesCode,
        fullCorrectiveSeriesCode: exported.venue.fullCorrectiveSeriesCode,
        ...(newTaxpayer ? { taxId: "B12345674", legalName: "New Olivo SL" } : {}),
      };
      const owned = await ownedHourSetup(
        transport,
        base,
        target,
        PASSWORD,
        { configurationImport: true, newTaxpayer },
        testClock,
      );
      const preparation = await readFile(
        join(stateDir, "module-records/fiscal-verifactu.json"),
        "utf8",
      );
      const live = {
        mode: "live",
        ...(environment !== "production"
          ? {}
          : {
              aeatCert: { pfxBase64: "c3ludGhldGlj", passphrase: "synthetic" },
              email: {
                server: "smtp.example.test",
                port: 465,
                encryption: "tls",
                user: "test",
                password: "test",
                from: "owner@example.test",
              },
            }),
      };
      if (environment === "production") {
        const readiness = await transport(`${base}/setup-api/fiscal-test`, {
          method: "POST",
          headers: owned.headers,
          body: JSON.stringify(live),
        });
        expect({ status: readiness.status, body: await readiness.json() }).toMatchObject({
          status: 200,
          body: { status: "accepted" },
        });
      }
      if (change === "replacement") {
        const replaced = decodeConfigurationBundle(artifact, "import passphrase");
        replaced.createdAt = "2026-10-16T12:00:00.000Z";
        await mkdir(dirname(join(stateDir, "flows/setup/import/artifact")), { recursive: true });
        await writeFile(
          join(stateDir, "flows/setup/import/artifact"),
          encodeConfigurationBundle(replaced, "import passphrase"),
        );
      } else if (change === "missing") await rm(join(stateDir, "flows/setup/import/marker.json"));
      const response = await transport(`${base}/setup-api/provision`, {
        method: "POST",
        headers: owned.headers,
        body: JSON.stringify(live),
      });
      const result = { status: response.status, body: await response.json() };
      if (change === "none")
        expect(result).toMatchObject({
          status: 200,
          body: { provisioned: true, restarting: true },
        });
      else
        expect(result).toMatchObject({
          status: change === "replacement" ? 409 : 400,
          body: {
            error: {
              code: change === "replacement" ? "setup.attempt_conflict" : "setup.request_invalid",
            },
          },
        });
      expect(await readFile(join(stateDir, "module-records/fiscal-verifactu.json"), "utf8")).toBe(
        preparation,
      );
      await server.close();
      server = undefined;
      const disk = new DatabaseSync(join(venueDir, "venue.db"), { readOnly: true });
      try {
        if (change !== "none") {
          expect(disk.prepare("select count(*) as n from taxpayer").get()?.n).toBe(0);
          expect(allocationInstallations(disk)).toEqual([]);
          expect(disk.prepare("select count(*) as n from products").get()?.n).toBe(0);
        } else {
          expect(disk.prepare("select name from products").all()).toEqual([
            { name: "Imported gazpacho" },
          ]);
          expect(disk.prepare("select tax_id as taxId from taxpayer").all()).toEqual([
            { taxId: target.taxId },
          ]);
          expect(
            disk
              .prepare(
                "select code, purpose, (select coalesce(max(sales.invoice_number), 0) + 1 from sales where sales.series_id = invoice_series.id) as nextNumber from invoice_series order by purpose",
              )
              .all(),
          ).toEqual([
            { code: "R-0CNNY", purpose: "corrective", nextNumber: 1 },
            { code: "FF-0CNNY", purpose: "full", nextNumber: 1 },
            { code: `${LONGEST_BASE}-0CNNY`, purpose: "full_corrective", nextNumber: 1 },
            { code: "A-0CNNY", purpose: "standard", nextNumber: 1 },
          ]);
          expect(allocationInstallations(disk)).toEqual([{ environment, identity: "0CNNY" }]);
          expect(disk.prepare("select count(*) as n from verifactu_records").get()?.n).toBe(0);
          expect(disk.prepare("select id from nodes").all()).not.toContainEqual({
            id: sourceNodeId,
          });
          expect(disk.prepare("select id from persons").all()).not.toContainEqual({
            id: sourceAdministratorId,
          });
        }
      } finally {
        disk.close();
      }
      const saved = JSON.parse(await readFile(join(stateDir, "flows/setup/record.json"), "utf8"));
      expect(saved.attempt.status).toBe(change === "none" ? "complete" : "consumption-intent");
      expect(saved.attempt.frozen.configurationImport).toEqual({
        digest: expect.stringMatching(/^[a-f0-9]{64}$/),
        newTaxpayer,
      });
      if (change === "none") {
        await expect(
          readFile(join(stateDir, "flows/setup/import/marker.json")),
        ).rejects.toMatchObject({
          code: "ENOENT",
        });
        server = await startServer(await loadBoxEnv(env, stateDir), env, { testClock });
        expect((await transport(`${base}/health`)).status).toBe(200);
        expect((await transport(`${base}/setup-api/first-setup/status`)).status).toBe(404);
        await server.close();
        server = undefined;
        const reopened = new DatabaseSync(join(venueDir, "venue.db"), { readOnly: true });
        try {
          const carry = environment === "production" && !newTaxpayer;
          const menu = reopened
            .prepare("select id, online_enabled, online_address from menus where name = 'Lunch'")
            .get()!;
          const { doc } = reopened
            .prepare("select doc from settings where module = 'venue'")
            .get()!;
          const settings = JSON.parse(String(doc));
          const source = exported.preparation!;
          expect(menu.id).not.toBe(source.menus[0]!.id);
          expect(menu.online_enabled).toBe(0);
          expect(menu.online_address).toBe(carry ? "printed" : null);
          expect(settings.cloudVenueId).toBeNull();
          if (carry) {
            const store = await openVenueDatabase(venueDir);
            try {
              const preview = await previewMenu(store.venue, String(menu.id));
              expect(Object.values(preview.document.offers)).toMatchObject([{ unitPrice: "7.25" }]);
              expect(settings.preparation.menus[0].hash).toBe(preview.hash);
            } finally {
              await store.close();
            }
          }
          expect(settings.preparation).toEqual(
            carry
              ? {
                  ...source,
                  nodeId: reopened.prepare("select id from nodes").get()!.id,
                  menus: [
                    {
                      ...source.menus[0],
                      id: menu.id,
                      hash: expect.stringMatching(/^[a-f0-9]{64}$/),
                    },
                  ],
                }
              : undefined,
          );
        } finally {
          reopened.close();
        }
        const restarted = JSON.parse(
          await readFile(join(stateDir, "flows/setup/record.json"), "utf8"),
        );
        expect(restarted.attempt.frozen).toEqual(saved.attempt.frozen);
        expect(restarted.attempt.result).toEqual(saved.attempt.result);
      }
    } finally {
      await server?.close();
      await agent?.close();
    }
  },
);
