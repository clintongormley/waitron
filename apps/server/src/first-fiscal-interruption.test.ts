import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import * as invoiceFont from "./invoice-font.js";
import { allocationRows } from "@waitron/fiscal-verifactu/test/allocation-rows.js";
import { seriesWithNextNumber } from "@waitron/db/testing/seed.js";
import * as keys from "./master-key-record.js";
import { readModuleConfig } from "./module-config.js";
import { dirname, join } from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { establishNodeIdentity } from "./node-identity.js";
import { seedTermZeroMembership } from "./membership-seed.js";
import { afterEach, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { invoiceSeries, taxpayer, nodes, readCurrentMasterKey } from "@waitron/db";
import { ALL_MODULES } from "@waitron/composition";
import { parseModuleConfig, type ModuleConfig } from "@waitron/module";
import { BACKUP_ENV_FILE } from "@waitron/store";
import { parseEnvFile } from "./env-file.js";
import { backupKey, loadKeyRing } from "@waitron/credentials";
import { TEST_MIGRATIONS } from "@waitron/fiscal-verifactu/test/migrations.js";
import { publicFirstSetupState } from "./first-setup-owner.js";
import { hourFirstFiscalFixture, secureSetupPost } from "../test/hour-first-fiscal.js";
import { keepHourRecoveryDocument } from "../test/hour-recovery-delivery.js";
import { provisionVenue, recoverProvisionedVenue, venueModuleConfig } from "./provision.js";
import { mountSetup } from "./setup-api.js";
import { type SetupDeps } from "./setup-api-deps.js";
import { PASSWORD, MODULE } from "../test/first-fiscal.js";
import { createFakeTimersHourClock } from "./testing/hour-test-clock.js";
import { AppError, decodeMasterKeyCode } from "@waitron/shared";

vi.mock("./module-config.js", { spy: true });
const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
vi.mock("@waitron/fiscal-verifactu/src/hour-clock-time-service.js", () => ({
  observeTimeServiceHourClock: async () => ({
    source: "internet",
    result: "usable",
    instantMs: Date.now(),
    uncertaintyMs: 500,
    wallStartedMs: Date.now(),
    wallFinishedMs: Date.now(),
    monotonicStartedMs: performance.now(),
    monotonicFinishedMs: performance.now(),
  }),
}));
vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "performance"] });
  vi.setSystemTime("2026-10-16T11:40:00Z");
});
const fixtures: { dispose(): Promise<void> }[] = [];
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await Promise.all(fixtures.splice(0).map((f) => f.dispose()));
});
async function fixture(
  fault?: string,
  moduleConfig?: ModuleConfig,
  extra: Partial<SetupDeps> = {},
) {
  // The fiscal schema is real; unrelated optional product seeds are disabled in this focused venue.
  const installed =
    moduleConfig === undefined
      ? ALL_MODULES.filter((m) => ["core", MODULE, "fiscal-none"].includes(m.name))
      : ALL_MODULES;
  const available = installed.map((m) =>
    m.name !== MODULE
      ? m
      : {
          ...m,
          fiscal: {
            ...m.fiscal!,
            provisioningSecret: {
              required: () => true,
              // Stands in for reading the type from the file.
              validate: (raw: unknown) => ({ ...(raw as object), certKind: "sello" }),
              seal: async () => {},
            },
          },
        },
  );
  const f = await hourFirstFiscalFixture({
    clock: createFakeTimersHourClock(),
    database: () => suite.db,
    modules: available,
    ...(moduleConfig === undefined ? {} : { moduleConfig }),
  });
  fixtures.push(f);
  const { host, stateDir } = f;
  let applied = 0,
    publication = 0,
    throwOnce = fault;
  const crash = (point: string) => {
    if (throwOnce === point) {
      throwOnce = undefined;
      throw new Error(`injected ${point}`);
    }
  };
  const deps: SetupDeps = {
    environment: "production",
    db: suite.db,
    node: suite.node,
    ring: loadKeyRing({ WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 8).toString("base64") }),
    firstFiscal: host,
    provision: async (req, beforeTransaction) => {
      applied++;
      return provisionVenue(
        {
          ownerDb: suite.db,
          stateDir,
          database: "synthetic",
          moduleConfig: venueModuleConfig(
            moduleConfig ?? parseModuleConfig({}, ALL_MODULES),
            req.venue.fiscalTerritory,
          ),
          beforeTransaction,
          beforeCommit: async () => {
            crash("rollback");
          },
        },
        req,
        host.modules,
      );
    },
    recoverProvision: (req) => recoverProvisionedVenue(suite.db, req, host.modules),
    seedDemo: async () => {},
    establishIdentity: async (nodeId) => {
      await establishNodeIdentity(
        { ownerDb: suite.db, node: suite.node, ring: deps.ring! },
        nodeId,
      );
      crash("identity");
    },
    seedMembership: async (nodeId) => {
      await seedTermZeroMembership(
        { db: suite.db, node: suite.node, ring: deps.ring! },
        nodeId,
        "https://test.example",
      );
    },
    persistTrading: async () => {
      publication++;
      crash("publication");
    },
    requestRestart: () => {},
    assertFiscalReady: async () => {},
    ...extra,
  };
  const app = new Hono();
  mountSetup(app, deps, () => {});
  const outgoing = new ServerResponse(new IncomingMessage(new Socket()));
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    secureSetupPost(
      app,
      path,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
      },
      outgoing,
    );
  const initial = (await host.store.read())!;
  const claim = { state: publicFirstSetupState(initial), capability: f.ownerAttempt.capability };
  let state = claim.state;
  const headers = () => ({
    "X-Waitron-Setup-Owner": claim.capability,
    "X-Waitron-Setup-Attempt": state.attemptId,
    "X-Waitron-Setup-Revision": String(state.revision),
    "X-Waitron-Setup-Generation": String(state.ownerGeneration),
  });
  const owner = () => ({ ...state, capability: claim.capability });
  const refresh = async () => {
    state = publicFirstSetupState((await host.store.read())!);
  };
  const confirm = () => keepHourRecoveryDocument(host, owner(), PASSWORD);
  const activate = async (overrides: Record<string, unknown> = {}) => {
    const publication = {
      mode: "live",
      aeatCert: { synthetic: true },
      email: {
        server: "smtp.example.test",
        port: 465,
        encryption: "tls",
        user: "test",
        password: "test",
        from: "owner@example.test",
      },
      ...overrides,
    };
    return post("/setup-api/provision", publication, headers());
  };
  return {
    host,
    outgoing,
    current: { priorActivation: "none" },
    stateDir,
    claim,
    headers,
    post,
    confirm,
    refresh,
    activate,
    counts: () => ({ applied, publication }),
    db: suite.db,
  };
}
it("retries publication after a busy disk host without activating again", async () => {
  const writes: [boolean, Uint8Array][] = [];
  let busy = true;
  const f = await fixture(undefined, undefined, {
    writeDiskMasterKey: async (_, bytes, retire) => {
      if (busy) throw new AppError("box_host.busy", {});
      writes.push([retire, new Uint8Array(bytes)]);
    },
  });
  const response = await f.activate();
  expect((await response.json()).error.code).toBe("box_host.busy");
  expect(response.status).toBe(409);
  busy = false;
  await f.refresh();
  const retry = await f.activate();
  expect(retry.status).toBe(200);
  const key = decodeMasterKeyCode((await retry.json()).masterKey);
  expect(writes).toEqual([false, true].map((retire) => [retire, key]));
  expect(f.counts().applied).toBe(1);
});

it("returns the master key even if the PDF cannot be drawn", async () => {
  const f = await fixture();
  vi.spyOn(invoiceFont, "loadRecoveryPackFonts").mockRejectedValueOnce(
    new Error("fonts unavailable"),
  );
  const response = await f.activate();
  expect(response.status).toBe(200);
  const reply = await response.json();
  expect(reply.masterKey).toEqual(expect.any(String));
  expect(reply).not.toHaveProperty("recoveryPackPdf");
});

it("activates the frozen assignment once and completes only after host publication", async () => {
  const f = await fixture();
  await f.confirm();
  const response = await f.activate();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toMatchObject({ provisioned: true, restarting: true });
  const state = (await f.host.store.read())!;
  expect(state.status).toBe("complete");
  expect(state.frozen.nodeId).toBe(f.claim.state.nodeId);
  expect((await f.db.select().from(nodes)).map((n) => n.id)).toEqual([f.claim.state.nodeId]);
  expect(await allocationRows(f.db)).toHaveLength(1);
  expect(
    (await f.db.select(seriesWithNextNumber).from(invoiceSeries)).map((s) => s.nextNumber),
  ).toEqual([1, 1, 1, 1]);
  expect(f.counts()).toEqual({ applied: 1, publication: 1 });
  const disk = await readFile(join(f.stateDir, "flows/setup/record.json"), "utf8");
  expect(disk).not.toContain('"password":"test"');
});
it("refuses activation while the This device clock-step note cannot be written, then activates once it can", async () => {
  const writeClockSteps = vi
    .fn<() => Promise<void>>()
    .mockRejectedValueOnce(new AppError("setup.clock_step_unsaved", {}))
    .mockResolvedValueOnce(undefined);
  const requestRestart = vi.fn();
  const f = await fixture(undefined, undefined, { writeClockSteps, requestRestart });
  await f.confirm();
  const refused = await f.activate();
  expect(refused.status).toBe(500);
  expect((await refused.json()).error.code).toBe("setup.clock_step_unsaved");
  expect(f.counts()).toEqual({ applied: 0, publication: 0 });
  // The route schedules its restart on a timer; let one that the refusal set fire first.
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(requestRestart).not.toHaveBeenCalled();
  expect(await f.db.select().from(nodes)).toEqual([]);
  expect((await f.host.store.read())?.status).toBe("consumption-intent");
  const response = await f.activate();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ provisioned: true, restarting: true });
  expect((await f.host.store.read())!.status).toBe("complete");
  expect(f.counts()).toEqual({ applied: 1, publication: 1 });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(requestRestart).not.toHaveBeenCalled();
  f.outgoing.emit("finish");
  await vi.waitFor(() => expect(requestRestart).toHaveBeenCalledOnce());
  expect(writeClockSteps).toHaveBeenCalledTimes(2);
});
it("retains a consumed uncertain assignment after rollback and refuses blind activation", async () => {
  const f = await fixture("rollback");
  await f.confirm();
  expect((await f.activate()).status).toBe(500);
  expect(await f.db.select().from(taxpayer)).toEqual([]);
  expect(await f.db.select().from(nodes)).toEqual([]);
  expect(await allocationRows(f.db)).toEqual([]);
  const state = (await f.host.store.read())!;
  expect(state.status).toBe("uncertain");
  expect(state.consumptionIntent).toBe(true);
  await f.refresh();
  expect((await f.activate()).status).toBe(409);
  expect(f.counts().applied).toBe(1);
});

it("lets the original owner read completed outcome after a lost response without reopening activation", async () => {
  const app = new Hono();
  const route = "/setup-api/first-setup/status";
  let during, publicRead;
  const f = await fixture(undefined, undefined, {
    persistTrading: async () => {
      during = await (await app.request(route, { headers: f.headers() })).json();
      publicRead = await (await app.request(route)).json();
    },
  });
  mountSetup(app, { environment: "production", firstFiscal: f.host }, () => {});
  await f.confirm();
  expect((await f.activate()).status).toBe(200);
  expect(during).toMatchObject({ busy: true });
  expect(publicRead).toEqual({ claimed: true });
  const actual = await app.request(route, { headers: f.headers() });
  expect(await actual.clone().json()).toMatchObject({ busy: false });
  expect(actual.status).toBe(200);
  expect((await actual.json()).state.status).toBe("complete");
  expect((await f.activate()).status).toBe(403);
  expect(f.counts().applied).toBe(1);
});

it.each([null, [], "smtp.example.test"])(
  "refuses malformed publication email %j without starting activation",
  async (email) => {
    const f = await fixture();
    await f.confirm();
    expect((await f.activate({ email })).status).toBe(400);
    expect(f.counts().applied).toBe(0);
    expect((await f.host.store.read())?.status).toBe("consumption-intent");
  },
);
it("accepts the wizard's exact attempt/revision reference and refuses an edited one", async () => {
  const f = await fixture();
  await f.confirm();
  const state = (await f.host.store.read())!;
  expect(
    (
      await f.activate({
        firstSetup: { attemptId: state.frozen.attemptId, revision: state.revision + 1 },
      })
    ).status,
  ).toBe(403);
  expect(f.counts().applied).toBe(0);
  expect(
    (
      await f.activate({
        firstSetup: { attemptId: state.frozen.attemptId, revision: state.revision },
      })
    ).status,
  ).toBe(200);
  expect(f.counts().applied).toBe(1);
});
it("retires an attempt whose saved committed result no longer matches the actual module result", async () => {
  const f = await fixture("publication");
  await f.confirm();
  expect((await f.activate()).status).toBe(500);
  const path = join(f.stateDir, "flows/setup/record.json"),
    disk = JSON.parse(await readFile(path, "utf8"));
  disk.attempt.result.modules[MODULE].sifId = "wrong-sif";
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(disk));
  await f.refresh();
  const reconfirm = await f.post(
    "/setup-api/first-setup/reconfirm",
    { password: PASSWORD, purpose: "activation" },
    f.headers(),
  );
  expect(reconfirm.status).toBe(200);
  const result = await f.post(
    "/setup-api/first-setup/current-master",
    {
      module: MODULE,
      statement: { ...f.current, priorActivation: "committed" },
      ...(await reconfirm.json()),
    },
    f.headers(),
  );
  expect(result.status).toBe(409);
  expect((await f.host.store.read())?.status).toBe("uncertain");
  expect(f.counts().applied).toBe(1);
});

it("refuses a never-activated outside statement while a committed result awaits publication", async () => {
  const f = await fixture("publication");
  await f.confirm();
  expect((await f.activate()).status).toBe(500);
  await f.refresh();
  const proof = await f.post(
    "/setup-api/first-setup/reconfirm",
    { password: PASSWORD, purpose: "activation" },
    f.headers(),
  );
  expect(proof.status).toBe(200);
  const response = await f.post(
    "/setup-api/first-setup/current-master",
    {
      module: MODULE,
      statement: { ...f.current, priorActivation: "none" },
      ...(await proof.json()),
    },
    f.headers(),
  );
  expect({ status: response.status, body: await response.json() }).toMatchObject({
    status: 400,
    body: {
      error: { code: "sif.allocation_invalid", params: { reason: "outside_confirmation_missing" } },
    },
  });
  expect((await f.host.store.read())?.status).toBe("committed");
  expect(f.counts()).toEqual({ applied: 1, publication: 1 });
});

it("refuses replay when the independently read current statement says never activated", async () => {
  const f = await fixture("publication");
  await f.confirm();
  expect((await f.activate()).status).toBe(500);
  await f.refresh();
  const setup = f.host.modules.find((m) => m.name === MODULE)!.provisioning!.initialSetup!;
  Reflect.deleteProperty(setup, "browserPublicationFromLocalCommit");
  vi.spyOn(f.host.evidence, "read").mockResolvedValue({
    current: { priorActivation: "none" },
  } as never);
  const response = await f.activate();
  expect({ status: response.status, body: await response.json() }).toMatchObject({
    status: 400,
    body: {
      error: { code: "sif.allocation_invalid", params: { reason: "outside_confirmation_missing" } },
    },
  });
  expect((await f.host.store.read())?.status).toBe("committed");
  expect(f.counts()).toEqual({ applied: 1, publication: 1 });
});

it("an uncertain attempt with a retained fiscal commit publishes nothing even with a committed statement", async () => {
  const f = await fixture("publication");
  await f.confirm();
  expect((await f.activate()).status).toBe(500);
  const state = (await f.host.store.read())!;
  await f.host.store.update(state.frozen.attemptId, state.revision, { kind: "uncertain" });
  await f.refresh();
  vi.spyOn(f.host.evidence, "read").mockResolvedValue({
    current: { priorActivation: "committed" },
  } as never);
  const before = await f.db.select(seriesWithNextNumber).from(invoiceSeries);
  const response = await f.activate();
  expect({ status: response.status, body: await response.json() }).toMatchObject({
    status: 409,
    body: { error: { code: "setup.attempt_uncertain" } },
  });
  expect(f.counts()).toEqual({ applied: 1, publication: 1 });
  expect((await f.host.store.read())?.status).toBe("uncertain");
  expect(await f.db.select(seriesWithNextNumber).from(invoiceSeries)).toEqual(before);
  expect(await allocationRows(f.db)).toHaveLength(1);
});

it("an ordinary retry with a changed certificate is refused before anything is written", async () => {
  const f = await fixture("publication");
  await f.confirm();
  expect((await f.activate()).status).toBe(500);
  await f.refresh();
  const before = await f.host.store.read();
  const response = await f.activate({ aeatCert: { synthetic: "changed" } });
  expect({ status: response.status, body: await response.json() }).toMatchObject({
    status: 409,
    body: { error: { code: "setup.attempt_conflict" } },
  });
  expect(await f.host.store.read()).toEqual(before);
  expect(f.counts()).toEqual({ applied: 1, publication: 1 });
});

it("an ordinary retry with a changed email is refused before anything is written", async () => {
  const f = await fixture("publication");
  await f.confirm();
  expect((await f.activate()).status).toBe(500);
  await f.refresh();
  const before = await f.host.store.read();
  const response = await f.activate({
    email: {
      server: "smtp.changed.example.test",
      port: 465,
      encryption: "tls",
      user: "test",
      password: "test",
      from: "owner@example.test",
    },
  });
  expect({ status: response.status, body: await response.json() }).toMatchObject({
    status: 409,
    body: { error: { code: "setup.attempt_conflict" } },
  });
  expect(await f.host.store.read()).toEqual(before);
  expect(f.counts()).toEqual({ applied: 1, publication: 1 });
});

it("an ordinary activation keeps a module switched off in the saved database settings off", async () => {
  const f = await fixture(
    undefined,
    parseModuleConfig({ modules: { bookings: false } }, ALL_MODULES),
  );
  await f.confirm();
  expect((await f.activate()).status).toBe(200);
  expect((await readModuleConfig(suite.db)).overrides.get("bookings")).toBe(false);
});

it("an ordinary retry from the publication step finishes without another activation", async () => {
  const f = await fixture();
  const update = f.host.store.update.bind(f.host.store);
  let failed = false;
  vi.spyOn(f.host.store, "update").mockImplementation(async (...args) => {
    if (!failed && args[2].kind === "complete") {
      failed = true;
      throw new Error("before complete file");
    }
    return update(...args);
  });
  expect((await f.activate()).status).toBe(500);
  expect((await f.host.store.read())?.status).toBe("publication");
  const first = await readCurrentMasterKey(f.db);
  expect(first?.number).toBe(1);
  const assignments = await allocationRows(f.db);
  expect(assignments).toHaveLength(1);
  await f.refresh();
  const other = await f.post(
    "/setup-api/provision",
    { mode: "live" },
    {
      ...f.headers(),
      "X-Waitron-Setup-Owner": "x".repeat(f.claim.capability.length),
    },
  );
  expect(other.status).toBe(403);
  expect(await readCurrentMasterKey(f.db)).toEqual(first);
  const backup = join(f.stateDir, BACKUP_ENV_FILE);
  const original = await readFile(backup, "utf8");
  const staged = JSON.parse(await readFile(join(f.stateDir, "flows/setup/record.json"), "utf8"));
  expect(staged).toMatchObject({
    browserBackupIds: [parseEnvFile(original).WAITRON_BACKUP_MASTER_KEY_ID],
  });
  vi.spyOn(keys, "saveNewMasterKey").mockRejectedValueOnce(new Error("save failed"));
  expect((await f.activate()).status).toBe(500);
  expect(await readFile(backup, "utf8")).not.toBe(original);
  expect(await readCurrentMasterKey(f.db)).toEqual(first);
  await f.refresh();
  const retry = await f.activate();
  expect(retry.status).toBe(200);
  const { masterKey } = await retry.json();
  const { current } = await keys.checkTypedMasterKey(f.db, masterKey);
  const held = parseEnvFile(await readFile(backup, "utf8"));
  expect(held.WAITRON_BACKUP_RECOVERY_KEY).toBe(
    backupKey(decodeMasterKeyCode(masterKey), 1).toString("base64url"),
  );
  expect(current.number).toBe(2);
  expect(current.checkValue).not.toBe(first?.checkValue);
  expect(await allocationRows(f.db)).toEqual(assignments);
  expect(f.counts().applied).toBe(1);
  expect((await f.host.store.read())?.status).toBe("complete");
});
