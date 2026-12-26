import { BACKUP_ENV_FILE, CLOUD_ERROR_REPORTS_FILE, STATE_LAYOUT } from "@waitron/store";
import { dirname, join } from "node:path";
import { mkdtemp, stat, readFile, rm, writeFile, mkdir, readdir, cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { Agent } from "undici";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { readBusinessDayScheduleRevision, saveSpecialDay } from "@waitron/venue-service";
import {
  departments,
  readSettings,
  VENUE_SETTINGS,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { ALL_MODULES } from "@waitron/composition";
import { emptyDrainResult } from "@waitron/fiscal";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { applyHistoricalTestVenue } from "@waitron/provisioning/testing/allocated-venue";
import {
  firstSetupPublicationDigest,
  planVenue,
  parseEmailSettings,
  saveBankAccount,
  savePrivacyContact,
  venueFiscalSelection,
  type FirstSetupState,
} from "@waitron/provisioning";
import { hashPassword, hashPin, persons } from "@waitron/identity";
import { enabledModules } from "@waitron/module";
import { createProduct } from "@waitron/menu";
import { startServer, type StartedServer } from "./boot.js";
import { runEntry } from "./node-entry.js";
import { loadBoxEnv } from "./box-env.js";
import { readRecoveryState, writeRecoveryState } from "./recovery-state.js";
import { copyMigrationsRoot } from "./testing/boot-harness.js";
import { freePorts } from "./testing/free-ports.js";
import { readRecoveryPackPdf } from "@waitron/recovery-pack/src/read-pack-pdf.js";
import { backupKey, masterKeyId, sealingPublicKey } from "@waitron/credentials";
import { decodeMasterKeyCode, encodeMasterKeyCode } from "@waitron/shared";
import { parseEnvFile } from "./env-file.js";
import { schemaVersionsByModule } from "./backup-manifest.js";
import {
  buildConfigurationBundle,
  encodeConfigurationBundle,
  decodeConfigurationBundle,
} from "./configuration-transfer.js";
import { request, PASSWORD, MODULE } from "../test/first-fiscal.js";
import {
  createHourTestClock,
  selectPastWaits,
  type HourTestClock,
} from "./testing/hour-test-clock.js";
import { useTestProducer } from "./testing/test-producer.js";
import { ownedHourSetup } from "../test/owned-hour-setup.js";

useTestProducer();

const drain = vi.hoisted(() => vi.fn());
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
                required: () => true,
                inspect: async () => ({ taxId: request.taxId }),
                // Stands in for reading the type from the file.
                validate: (raw: unknown) => ({ ...(raw as object), certKind: "sello" }),
                seal: async () => {},
              },
              drain,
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
beforeEach(() => {
  drain.mockResolvedValue({ ...emptyDrainResult(), recordsAccepted: 1 });
  vi.useFakeTimers({ toFake: ["Date"] });
  const instant = Date.parse("2026-10-16T11:40:00Z"),
    monotonic = performance.now();
  vi.setSystemTime(instant);
  time.clock = createHourTestClock(instant);
  vi.spyOn(Date, "now").mockImplementation(
    () => instant + Math.trunc(performance.now() - monotonic),
  );
});
const selected = enabledModules(ALL_MODULES, venueFiscalSelection(ALL_MODULES, "ES-common").config);
const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const dirs: string[] = [];
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
async function configurationArtifact(
  alsoSave?: (tx: Transaction, personId: string) => Promise<unknown>,
) {
  const { password: _password, pin: _pin, ...admin } = request.admin;
  void _password;
  void _pin;
  const created = await applyHistoricalTestVenue(
    planVenue(
      {
        ...request,
        admin: { ...admin, passwordHash: hashPassword(PASSWORD), pinHash: hashPin("4826") },
      },
      selected,
    ),
    { db: source.db, modules: selected },
  );
  await withTransaction(source.db, async (tx) => {
    await createProduct(tx, {
      categoryId: null,
      name: "Prepared gazpacho",
      pricingUnit: "each",
      unitPrice: "7.25",
    });
    await savePrivacyContact(
      tx,
      {
        privacyNoticeUrl: "https://example.com/privacy",
        privacyEmail: "privacy@example.com",
      },
      null,
    );
    await alsoSave?.(tx, (await tx.select().from(persons))[0]!.id);
  });
  const bundle = await buildConfigurationBundle(
    source.db,
    { ...created, sourceOperatorId: (await source.db.select().from(persons))[0]!.id },
    selected,
    new Date("2026-10-15T12:00:00Z"),
    await schemaVersionsByModule({ venue: source.db, node: source.node }, selected),
  );
  return encodeConfigurationBundle(bundle, "synthetic import passphrase");
}

it("carries a saved bank account in the configuration export, in its own field only", async () => {
  const iban = "ES9121000418450200051332";
  const artifact = await configurationArtifact((tx, personId) =>
    saveBankAccount(tx, {
      expected: { iban: "", bankName: "" },
      iban,
      bankName: "Openbank",
      personId,
    }),
  );
  expect((await readSettings(source.db, VENUE_SETTINGS)).doc.bankAccount).toEqual({
    iban,
    bankName: "Openbank",
  });
  const { bankAccount, ...rest } = decodeConfigurationBundle(
    artifact,
    "synthetic import passphrase",
  );
  expect(bankAccount).toEqual({ iban, bankName: "Openbank" });
  const exported = JSON.stringify(rest);
  expect(exported).toContain("privacy@example.com");
  expect(exported).not.toContain(iban);
  expect(exported).not.toContain("Openbank");
});

it.each([
  { newTaxpayer: false, change: "none", launch: "direct", staffLanguage: "en" },
  { newTaxpayer: false, change: "none", launch: "supervised", staffLanguage: "es" },
  { newTaxpayer: true, change: "none", launch: "direct" },
  { newTaxpayer: true, change: "none", launch: "supervised" },
  { newTaxpayer: false, change: "replacement", launch: "direct" },
  { newTaxpayer: false, change: "missing", launch: "direct" },
  { newTaxpayer: false, change: "none", launch: "direct", readinessAfterImport: true },
  { newTaxpayer: false, change: "none", launch: "direct", claimFrom: "preview" },
  { newTaxpayer: true, change: "none", launch: "direct", provisionAfterMs: 31_000 },
])(
  "$launch owned Live setup binds staged menu: new taxpayer $newTaxpayer, $change, readiness after import $readinessAfterImport, claim from $claimFrom, provision after $provisionAfterMs ms",
  async ({
    newTaxpayer,
    change,
    launch,
    readinessAfterImport,
    claimFrom,
    staffLanguage,
    provisionAfterMs,
  }) => {
    const date = "2030-12-20";
    const artifact = await configurationArtifact(async (tx) => {
      if (staffLanguage !== "en") return;
      const [department] = await tx.select().from(departments);
      const departmentId = department!.id;
      const ranges = [{ periodId: null, startsAt: "10:00", endsAt: "11:00" }];
      const closure = {
        name: "Morning closure",
        repeatsYearly: false,
        dates: [{ date, closedAllDay: false }],
        paint: [{ date, departmentId, ranges }],
      };
      const revision = await readBusinessDayScheduleRevision(tx);
      await saveSpecialDay(tx, null, closure, new Date("2026-10-15T12:00Z"), revision);
    });
    const root = await mkdtemp(join(tmpdir(), "first-fiscal-joint-"));
    dirs.push(root);
    const stateDir = join(root, "state"),
      venueDir = join(root, "venue"),
      migrations = join(root, "migrations");
    await copyMigrationsRoot(migrations);
    await mkdir(stateDir);
    const [port] = await freePorts(1);
    const env = {
      WAITRON_ENV: "production",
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
    const seams = { testClock: time.clock, restart: () => {} };
    try {
      if (launch === "direct") server = await startServer(env, {}, seams);
      else
        await runEntry({
          args: [],
          baseEnv: env,
          stateDir,
          venueDir,
          migrationsRoot: migrations,
          loadBoxEnv,
          readRecoveryState,
          writeRecoveryState,
          startServer: async (merged, base) => (server = await startServer(merged, base, seams)),
          serveStartClockWaiting: () => Promise.reject(new Error("no restore waits here")),
          serveRecovery: async () => {
            throw new Error("unexpected recovery mode");
          },
          installShutdownHandlers: () => {},
          scheduleStayedUp: () => {},
          log: () => {},
        });
      expect(server).toBeDefined();
      agent = new Agent({ connect: { ca: await readFile(join(stateDir, "tls/ca.crt")) } });
      const url = `https://127.0.0.1:${port}`;
      let capability = "",
        state: { attemptId: string; revision: number; ownerGeneration: number };
      const headers = () =>
        capability
          ? {
              "X-Waitron-Setup-Owner": capability,
              "X-Waitron-Setup-Attempt": state.attemptId,
              "X-Waitron-Setup-Revision": String(state.revision),
              "X-Waitron-Setup-Generation": String(state.ownerGeneration),
            }
          : {};
      const post = async (path: string, body: unknown) => {
        const response = await fetch(url + path, {
          dispatcher: agent,
          method: "POST",
          headers: { "Content-Type": "application/json", ...headers() },
          body: JSON.stringify(body),
        } as RequestInit);
        return { status: response.status, body: await response.json() };
      };
      if (launch === "direct" && !newTaxpayer && change === "none") {
        const absent = await post("/setup-api/first-setup/claim", {
          venue: request,
          configurationImport: true,
        });
        expect(absent).toMatchObject({
          status: 400,
          body: {
            error: { code: "setup.request_invalid", params: { field: "configurationImport" } },
          },
        });
        await expect(readFile(join(stateDir, "flows/setup/record.json"))).rejects.toMatchObject({
          code: "ENOENT",
        });
      }
      const staged = await fetch(url + "/setup-api/configuration", {
        dispatcher: agent,
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "x-waitron-export-passphrase": "synthetic import passphrase",
        },
        body: new Uint8Array(artifact).buffer,
      } as RequestInit);
      const stagedBody = await staged.json();
      expect(
        decodeConfigurationBundle(artifact, "synthetic import passphrase").tables.products,
      ).toHaveLength(1);
      expect({ status: staged.status, body: stagedBody }).toMatchObject({
        status: 200,
        body: { modules: expect.arrayContaining(["core"]) },
      });
      let venue: typeof request = {
        ...request,
        ...(newTaxpayer ? { taxId: "B12345674", legalName: "New Olivo SL" } : {}),
      };
      if (claimFrom === "preview") {
        const preview = stagedBody.venue;
        expect(Object.keys(request)).toEqual(expect.arrayContaining(Object.keys(preview)));
        venue = { ...preview, admin: request.admin };
      }
      if (launch === "direct" && !newTaxpayer && change === "none") {
        for (const [candidate, newTaxpayer, field] of [
          [request, true, "taxId"],
          [{ ...request, taxId: "B12345674" }, false, "configurationImport"],
        ] as const) {
          const refused = await post("/setup-api/first-setup/claim", {
            venue: candidate,
            configurationImport: true,
            newTaxpayer,
          });
          expect(refused).toMatchObject({
            status: 400,
            body: { error: { code: "setup.request_invalid", params: { field } } },
          });
          await expect(readFile(join(stateDir, "flows/setup/record.json"))).rejects.toMatchObject({
            code: "ENOENT",
          });
        }
      }
      if (staffLanguage === "en") {
        const refused = await post("/setup-api/first-setup/claim", {
          venue: { ...venue, dayCutover: "12:00" },
          configurationImport: true,
          newTaxpayer,
        });
        expect(refused).toMatchObject({
          status: 400,
          body: { error: { code: "setup.import_hours", params: { date } } },
        });
      }
      const claim = await post("/setup-api/first-setup/claim", {
        venue: { ...venue, ...(staffLanguage === undefined ? {} : { staffLanguage }) },
        configurationImport: true,
        newTaxpayer,
      });
      expect(claim).toMatchObject({
        status: 200,
        body: { state: { venue: { taxId: venue.taxId } } },
      });
      state = claim.body.state;
      capability = claim.body.capability;
      const live = {
        mode: "live",
        aeatCert: { pfxBase64: "c3ludGhldGlj", passphrase: "synthetic" },
        email: {
          server: "smtp.example.test",
          port: 465,
          encryption: "tls",
          user: "test",
          password: "test",
          from: "owner@example.test",
        },
      };
      if (staffLanguage === "en") {
        const route = "/setup-api/first-setup/claim";
        const edit = {
          venue: { ...venue, staffLanguage, name: "Corrected shop" },
          configurationImport: true,
          newTaxpayer,
        };
        expect(
          await post("/setup-api/certificate/inspect", {
            fiscalTerritory: venue.fiscalTerritory,
            aeatCert: live.aeatCert,
          }),
        ).toEqual({ status: 200, body: { taxId: request.taxId } });
        drain.mockResolvedValueOnce({ ...emptyDrainResult(), recordsHalted: 1 });
        expect(await post("/setup-api/fiscal-test", live)).toMatchObject({
          status: 200,
          body: { status: "rejected" },
        });
        expect(
          await post(route, { ...edit, venue: { ...venue, taxId: "B12345674" } }),
        ).toMatchObject({
          status: 400,
          body: { error: { params: { field: "configurationImport" } } },
        });
        expect((await post(route, { venue })).status).toBe(409);
        expect(
          (
            await post(route, {
              ...edit,
              newTaxpayer: true,
              venue: { ...venue, taxId: "B12345674" },
            })
          ).status,
        ).toBe(409);
        const file = join(stateDir, "flows/setup/import/artifact");
        const replacement = decodeConfigurationBundle(artifact, "synthetic import passphrase");
        replacement.createdAt = "2026-10-16T12:00:00.000Z";
        await writeFile(
          file,
          encodeConfigurationBundle(replacement, "synthetic import passphrase"),
        );
        expect((await post(route, edit)).status).toBe(409);
        await writeFile(file, artifact);
        const updated = await post(route, edit);
        expect(updated).toMatchObject({
          status: 200,
          body: {
            state: {
              attemptId: state.attemptId,
              revision: state.revision + 1,
              venue: { name: edit.venue.name },
            },
          },
        });
        state = updated.body.state;
        venue = edit.venue;
      }
      const resumed = await fetch(url + "/setup-api/first-setup/status", {
        dispatcher: agent,
        headers: headers(),
      } as RequestInit);
      const saved = await resumed.json();
      expect(saved.state).toMatchObject({ configurationImport: true, newTaxpayer });
      expect(JSON.stringify(saved)).not.toContain("digest");
      if (!readinessAfterImport) {
        const readiness = await post("/setup-api/fiscal-test", live);
        expect(readiness).toEqual({
          status: 200,
          body: { status: "accepted", testedAt: expect.any(String) },
        });
      }
      const reconfirm = async (purpose: string) => {
        const response = await post("/setup-api/first-setup/reconfirm", {
          password: PASSWORD,
          purpose,
        });
        expect(response.status).toBe(200);
        return response.body;
      };
      const candidates = await selectPastWaits(time.clock, async () => {
        const challenge = await post("/setup-api/first-setup/preparation", {
          module: MODULE,
          proposal: { action: "clock-challenge" },
        });
        expect(challenge.status).toBe(200);
        const comparison = await post("/setup-api/first-setup/preparation", {
          module: MODULE,
          proposal: {
            action: "compare-clocks",
            browser: {
              challengeId: challenge.body.preparation.id,
              instantMs: time.clock.wall(),
            },
          },
        });
        expect(comparison.status).toBe(200);
        const answer = await post("/setup-api/first-setup/candidates", {
          module: MODULE,
          proposal: { comparisonId: comparison.body.preparation.id },
          ...(await reconfirm("block-use")),
        });
        return { ...answer, preparation: answer.body.preparation };
      });
      expect(candidates.status).toBe(200);
      expect(candidates.preparation).toBeUndefined();
      state = candidates.body.state;
      if (staffLanguage === "en") {
        expect(
          await post("/setup-api/certificate/inspect", {
            fiscalTerritory: venue.fiscalTerritory,
            aeatCert: live.aeatCert,
          }),
        ).toMatchObject({ status: 409, body: { error: { code: "setup.attempt_conflict" } } });
      }
      const exported = await fetch(url + "/setup-api/first-setup/request", {
        dispatcher: agent,
        headers: headers(),
      } as RequestInit);
      expect(exported.status).toBe(200);
      const prepared = (await exported.json()).modules[0].request;
      expect(prepared).toMatchObject({
        kind: "waitron-hour-setup",
        status: "selected",
        identity: "0CNNY",
      });
      const imported = await post("/setup-api/first-setup/input", {
        module: MODULE,
        input: prepared.input,
      });
      expect(imported.status).toBe(200);
      state = imported.body.state;
      if (readinessAfterImport) {
        expect(await post("/setup-api/fiscal-test", live)).toEqual({
          status: 200,
          body: { status: "accepted", testedAt: expect.any(String) },
        });
      }
      if (change === "replacement") {
        const replacement = decodeConfigurationBundle(artifact, "synthetic import passphrase");
        replacement.createdAt = "2026-10-16T12:00:00.000Z";
        await mkdir(dirname(join(stateDir, "flows/setup/import/artifact")), { recursive: true });
        await writeFile(
          join(stateDir, "flows/setup/import/artifact"),
          encodeConfigurationBundle(replacement, "synthetic import passphrase"),
        );
      } else if (change === "missing") {
        await rm(join(stateDir, "flows/setup/import/marker.json"));
      }
      if (change === "none" && launch === "direct" && !newTaxpayer) {
        const { email: _email, ...beforeEmail } = live;
        void _email;
        expect(await post("/setup-api/provision", beforeEmail)).toMatchObject({
          status: 400,
          body: { error: { code: "setup.email_required", params: { field: "email" } } },
        });
      }
      time.clock.advance(provisionAfterMs ?? 0);
      const optedIn = staffLanguage === "en";
      if (optedIn) {
        expect(await post("/setup-api/provision", { ...live, errorReportsEnabled: null })).toEqual({
          status: 400,
          body: {
            error: { code: "setup.request_invalid", params: { field: "errorReportsEnabled" } },
          },
        });
      }
      const activated = await post("/setup-api/provision", {
        ...live,
        ...(staffLanguage ? { errorReportsEnabled: optedIn } : {}),
      });
      if (change !== "none") {
        expect(activated).toMatchObject({
          status: change === "replacement" ? 409 : 400,
          body: {
            error: {
              code: change === "replacement" ? "setup.attempt_conflict" : "setup.request_invalid",
            },
          },
        });
        const disk = JSON.parse(await readFile(join(stateDir, "flows/setup/record.json"), "utf8"));
        expect(disk.attempt.status).toBe("consumption-intent");
        expect(disk.attempt.consumptionIntent).toBe(true);
        expect(await readFile(join(stateDir, "flows/setup/import/artifact"))).not.toHaveLength(0);
        await server!.close();
        server = undefined;
        const untouched = new DatabaseSync(join(venueDir, "venue.db"), { readOnly: true });
        try {
          expect(untouched.prepare("select count(*) as n from taxpayer").get()?.n).toBe(0);
          expect(
            untouched
              .prepare("select count(*) as n from verifactu_identities where event_key is not null")
              .get()?.n,
          ).toBe(0);
        } finally {
          untouched.close();
        }
        return;
      }
      expect(activated).toMatchObject({ status: 200, body: { provisioned: true } });
      const { masterKey, recoveryPackPdf } = activated.body;
      const held = parseEnvFile(await readFile(join(stateDir, BACKUP_ENV_FILE), "utf8"));
      const bytes = decodeMasterKeyCode(masterKey);
      expect(masterKey).toBe(encodeMasterKeyCode(bytes));
      expect(activated.body.masterKeyName).toMatch(/^\d{4}-\d\d-\d\d · [2-9A-HJKMNP-Z]{4}$/);
      expect(held).toEqual({
        WAITRON_BACKUP_RECOVERY_KEY: backupKey(bytes, 1).toString("base64url"),
        WAITRON_BACKUP_KEY_NUMBER: "1",
        WAITRON_BACKUP_MASTER_KEY_ID: masterKeyId(sealingPublicKey(bytes)).toString("hex"),
        WAITRON_BACKUP_MASTER_KEY_DAY: activated.body.masterKeyName.slice(0, 10),
      });
      expect((await stat(join(stateDir, BACKUP_ENV_FILE))).mode & 0o777).toBe(0o600);
      expect(await readRecoveryPackPdf(Buffer.from(recoveryPackPdf, "base64"))).toMatchObject({
        masterKey,
        masterKeyName: activated.body.masterKeyName,
      });
      if (optedIn) {
        const localChoice = JSON.parse(
          await readFile(join(stateDir, CLOUD_ERROR_REPORTS_FILE), "utf8"),
        );
        expect(localChoice).toMatchObject({ cursor: null });
        expect(localChoice).not.toHaveProperty("enabled");
        const { attempt } = JSON.parse(
          await readFile(join(stateDir, "flows/setup/record.json"), "utf8"),
        ) as { attempt: FirstSetupState };
        expect(attempt.inputs.$publication).toEqual({
          digest: firstSetupPublicationDigest(attempt, {
            // The checked secret the stand-in validator answers, which the digest binds.
            aeatCert: { ...live.aeatCert, certKind: "sello" },
            email: parseEmailSettings(live.email),
            errorReportsEnabled: true,
          }),
        });
      }
      await server!.close();
      server = undefined;
      const db = new DatabaseSync(join(venueDir, "venue.db"), { readOnly: true });
      try {
        const choice = db
          .prepare("select doc from settings where module = 'cloud_error_reports'")
          .get();
        expect(JSON.parse(String(choice?.doc ?? "null"))).toEqual({
          enabled: staffLanguage !== "es",
        });
        expect(
          db
            .prepare(
              "select json_extract(doc, '$.pending') as pending from settings where module = 'recovery_pack'",
            )
            .get(),
        ).toEqual({ pending: 1 });
        const mail = db
          .prepare("select doc, updated_by as actor from settings where module = 'mail'")
          .get();
        expect(mail).toEqual({ doc: JSON.stringify({ from: "owner@example.test" }), actor: null });
        expect(db.prepare("select name from products").all()).toEqual([
          { name: "Prepared gazpacho" },
        ]);
        expect(db.prepare("select tax_id as taxId from taxpayer").all()).toEqual([
          { taxId: venue.taxId },
        ]);
        expect(
          db
            .prepare(
              "select json_extract(doc, '$.privacyNoticeUrl') as privacyNoticeUrl, json_extract(doc, '$.privacyEmail') as privacyEmail from settings where module = 'venue'",
            )
            .all(),
        ).toEqual([
          { privacyNoticeUrl: "https://example.com/privacy", privacyEmail: "privacy@example.com" },
        ]);
        expect(
          db
            .prepare("select count(*) as n from verifactu_identities where event_key is not null")
            .get()?.n,
        ).toBe(1);
        expect(db.prepare("select count(*) as n from verifactu_records").get()?.n).toBe(0);
      } finally {
        db.close();
      }
      const readinessDirs = (await readdir(stateDir, { withFileTypes: true })).filter(
        (entry) => entry.isDirectory() && entry.name.startsWith("fiscal-readiness-db-"),
      );
      expect(readinessDirs).toHaveLength(1);
      const isolated = new DatabaseSync(join(stateDir, readinessDirs[0]!.name, "venue.db"), {
        readOnly: true,
      });
      try {
        expect(isolated.prepare("select environment from deployment").all()).toEqual([
          { environment: "preproduction" },
        ]);
        expect(isolated.prepare("select id from nodes").all()).not.toContainEqual({
          id: claim.body.state.nodeId,
        });
        expect(
          isolated
            .prepare(
              "select id from persons where id in (select person_roles.person_id from person_roles join roles on roles.id = person_roles.role_id where roles.built_in_key = 'admin')",
            )
            .all(),
        ).not.toContainEqual({ id: claim.body.state.administratorId });
        expect(
          isolated
            .prepare("select environment from verifactu_identities where event_key is not null")
            .all(),
        ).toEqual([{ environment: "preproduction" }]);
        expect(isolated.prepare("select count(*) as n from verifactu_records").get()?.n).toBe(1);
        expect(
          isolated
            .prepare("select count(*) as n from products where name = 'Prepared gazpacho'")
            .get()?.n,
        ).toBe(0);
      } finally {
        isolated.close();
      }
      const persisted = JSON.parse(
        await readFile(join(stateDir, "flows/setup/record.json"), "utf8"),
      );
      expect(persisted.attempt.status).toBe("complete");
      expect(persisted.attempt.frozen.configurationImport).toEqual({
        digest: expect.stringMatching(/^[a-f0-9]{64}$/),
        newTaxpayer,
      });
      await expect(
        readFile(join(stateDir, "flows/setup/import/marker.json")),
      ).rejects.toMatchObject({
        code: "ENOENT",
      });
      const merged = await loadBoxEnv(env, stateDir);
      server = await startServer(merged, env, seams);
      const health = await fetch(url + "/health", { dispatcher: agent } as RequestInit);
      expect(health.status).toBe(200);
      const undeclared = async (directory: string) =>
        (await readdir(directory)).filter(
          (name) =>
            !STATE_LAYOUT.some((entry) =>
              entry.kind === "prefix" ? name.startsWith(entry.name) : name === entry.name,
            ),
        );
      expect(await undeclared(stateDir)).toEqual([]);
      if (launch === "direct" && !newTaxpayer && change === "none") {
        const copy = await mkdtemp(join(tmpdir(), "setup-layout-control-"));
        try {
          await cp(stateDir, copy, { recursive: true });
          await writeFile(join(copy, "stray.json"), "{}");
          expect(await undeclared(copy)).toEqual(["stray.json"]);
        } finally {
          await rm(copy, { recursive: true, force: true });
        }
      }
      const setup = await fetch(url + "/setup-api/first-setup/status", {
        dispatcher: agent,
      } as RequestInit);
      expect(setup.status).toBe(404);
      const abandon = await fetch(url + "/setup-api/first-setup/abandon", {
        dispatcher: agent,
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers() },
        body: "{}",
      } as RequestInit);
      expect(abandon.status).toBe(404);
      await server.close();
      server = undefined;
      const restarted = JSON.parse(
        await readFile(join(stateDir, "flows/setup/record.json"), "utf8"),
      );
      expect(restarted.attempt.status).toBe("complete");
      expect(restarted.attempt.frozen).toEqual(persisted.attempt.frozen);
      expect(restarted.attempt.result).toEqual(persisted.attempt.result);
    } finally {
      await server?.close();
      await agent?.close();
    }
  },
);

it.each([
  ["en", "Mains"],
  ["ca-ES-valencia", "Plats principals"],
] as const)(
  "keeps %s working names through fresh Live publication with Spanish receipts",
  checkFreshWorkingLanguage,
);

async function checkFreshWorkingLanguage(
  staffLanguage: "en" | "ca-ES-valencia",
  courseName: string,
) {
  const root = await mkdtemp(join(tmpdir(), "first-live-language-"));
  dirs.push(root);
  const stateDir = join(root, "state"),
    venueDir = join(root, "venue"),
    migrations = join(root, "migrations");
  await copyMigrationsRoot(migrations);
  const [port] = await freePorts(1);
  const restart = vi.fn();
  const server = await startServer(
    {
      WAITRON_ENV: "production",
      WAITRON_STATE_DIR: stateDir,
      WAITRON_VENUE_DIR: venueDir,
      WAITRON_MIGRATIONS_DIR: migrations,
      WAITRON_HTTP_HOST: "127.0.0.1",
      WAITRON_HTTP_PORT: String(port),
      WAITRON_HTTP_LANDING_PORT: "0",
      WAITRON_MANAGEMENT_RP_ID: "localhost",
      WAITRON_MANAGEMENT_ORIGIN: "https://localhost",
    },
    {},
    { testClock: time.clock, restart },
  );
  const agent = new Agent({ connect: { ca: await readFile(join(stateDir, "tls/ca.crt")) } });
  try {
    const transport: typeof fetch = (input, options) =>
      fetch(input, { ...options, dispatcher: agent } as RequestInit);
    const url = `https://127.0.0.1:${port}`;
    const owner = await ownedHourSetup(
      transport,
      url,
      { ...request, staffLanguage },
      PASSWORD,
      undefined,
      time.clock,
    );
    const body = {
      mode: "live",
      aeatCert: { pfxBase64: "c3ludGhldGlj", passphrase: "synthetic" },
      email: {
        server: "smtp.example.test",
        port: 465,
        encryption: "tls",
        user: "test",
        password: "test",
        from: "owner@example.test",
      },
    };
    const post = (path: string) =>
      transport(url + path, {
        method: "POST",
        headers: owner.headers,
        body: JSON.stringify(body),
      });
    const readiness = await post("/setup-api/fiscal-test");
    expect({ status: readiness.status, body: await readiness.json() }).toMatchObject({
      status: 200,
      body: { status: "accepted" },
    });
    const activated = await post("/setup-api/provision");
    expect({ status: activated.status, body: await activated.json() }).toMatchObject({
      status: 200,
      body: { provisioned: true },
    });
    await vi.waitFor(() => expect(restart).toHaveBeenCalledWith("signal"));
  } finally {
    await server.close();
    await agent.close();
  }
  const db = new DatabaseSync(join(venueDir, "venue.db"), { readOnly: true });
  try {
    expect(
      db.prepare("select name from kitchen_courses where starter_key = 'mains'").all(),
    ).toEqual([{ name: courseName }]);
    expect(
      db
        .prepare(
          "select json_extract(doc, '$.invoiceLocales') as invoice_locales from settings where module = 'venue'",
        )
        .all(),
    ).toEqual([{ invoice_locales: '["es-ES"]' }]);
  } finally {
    db.close();
  }
}

it("accepts real retained readiness before the wizard collects email settings", async () => {
  const root = await mkdtemp(join(tmpdir(), "first-fiscal-before-email-"));
  dirs.push(root);
  const stateDir = join(root, "state"),
    venueDir = join(root, "venue"),
    migrations = join(root, "migrations");
  await copyMigrationsRoot(migrations);
  const [port] = await freePorts(1);
  const server = await startServer({
    WAITRON_ENV: "production",
    WAITRON_STATE_DIR: stateDir,
    WAITRON_VENUE_DIR: venueDir,
    WAITRON_MIGRATIONS_DIR: migrations,
    WAITRON_HTTP_HOST: "127.0.0.1",
    WAITRON_HTTP_PORT: String(port),
    WAITRON_HTTP_LANDING_PORT: "0",
    WAITRON_MANAGEMENT_RP_ID: "localhost",
    WAITRON_MANAGEMENT_ORIGIN: "https://localhost",
  });
  const agent = new Agent({ connect: { ca: await readFile(join(stateDir, "tls/ca.crt")) } });
  try {
    const url = `https://127.0.0.1:${port}`;
    const claimed = await fetch(url + "/setup-api/first-setup/claim", {
      dispatcher: agent,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        venue: request,
      }),
    } as RequestInit);
    expect(claimed.status).toBe(200);
    const claim = await claimed.json();
    const response = await fetch(url + "/setup-api/fiscal-test", {
      dispatcher: agent,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Waitron-Setup-Owner": claim.capability,
        "X-Waitron-Setup-Attempt": claim.state.attemptId,
        "X-Waitron-Setup-Revision": String(claim.state.revision),
        "X-Waitron-Setup-Generation": String(claim.state.ownerGeneration),
      },
      body: JSON.stringify({
        mode: "live",
        firstSetup: { attemptId: claim.state.attemptId, revision: claim.state.revision },
        aeatCert: { pfxBase64: "c3ludGhldGlj", passphrase: "synthetic" },
      }),
    } as RequestInit);
    expect({ status: response.status, body: await response.json() }).toEqual({
      status: 200,
      body: { status: "accepted", testedAt: expect.any(String) },
    });
    const retained = JSON.parse(await readFile(join(stateDir, "flows/setup/record.json"), "utf8"));
    expect(retained.attempt.status).toBe("claimed");
    expect(retained.attempt.consumptionIntent).toBe(false);
  } finally {
    await server.close();
    await agent.close();
  }
});
